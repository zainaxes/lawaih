/**
 * Universal SSR Middleware for Lawaih Web Player (https://lawaih.zainaxes.com).
 * Serves identical semantic HTML inside <div id="root"> to crawlers and users before React mounts,
 * connected Schema.org @graph (Organization, Founder, WebSite, SoftwareApplication, SiteNavigationElement),
 * and entity JSON-LD for /about, /download, /quran, /bayans, /naats, /books, /track/:id, /scholar/:slug, /book/:id.
 */

const SITE_URL = 'https://lawaih.zainaxes.com';
const CREATOR_URL = 'https://creator.lawaih.zainaxes.com/';
const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CANONICAL_DESCRIPTION =
  'Lawaih is an Islamic knowledge and media platform founded in 2026 by Zain Ul Abidin under ZainAxes, headquartered in Layyah, Pakistan. Built to serve as a single reliable reference for Muslims worldwide, Lawaih brings together authentic Islamic audio, Quran, books, and scholarly media in one ad-free place.';

export const META_DESCRIPTION =
  'Lawaih is an ad-free Islamic knowledge and media platform founded by Zain Ul Abidin under ZainAxes. Access authentic Quran, lectures, books, and media.';

export const SITELINK_TARGETS = [
  { name: 'Lawaih Web Player', url: `${SITE_URL}/`, href: '/' },
  { name: 'Quran', url: `${SITE_URL}/quran`, href: '/quran' },
  { name: 'Bayans & Lectures', url: `${SITE_URL}/bayans`, href: '/bayans' },
  { name: 'Naats & Nasheeds', url: `${SITE_URL}/naats`, href: '/naats' },
  { name: 'Download Lawaih App', url: `${SITE_URL}/download`, href: '/download' },
  { name: 'Lawaih for Creators', url: CREATOR_URL, href: CREATOR_URL, external: true },
];

export function escapeHtml(str = '') {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanText(val) {
  return String(val || '').replace(/\s+/g, ' ').trim();
}

function truncateText(val, maxLen = 158) {
  const s = cleanText(val);
  if (!s || s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1).trimEnd()}…`;
}

function formatReadableTitle(rawTitle) {
  const s = cleanText(rawTitle);
  if (!s) return '';
  if (!s.includes(' ') && /-/.test(s)) {
    return s
      .split('-')
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
  }
  return s;
}

function pickValidImage(url, fallbackUrl) {
  const s = cleanText(url);
  if (!s) return fallbackUrl;
  if (s.startsWith('https://') || s.startsWith('http://')) return s;
  if (s.startsWith('/')) return `${SITE_URL}${s}`;
  return fallbackUrl;
}

function formatIsoDuration(seconds) {
  const total = Math.floor(Number(seconds) || 0);
  if (total <= 0) return null;
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  let out = 'PT';
  if (h > 0) out += `${h}H`;
  if (m > 0 || h > 0) out += `${m}M`;
  out += `${s}S`;
  return out;
}

export function isCleanScholarSlug(slug) {
  if (!slug || slug === 'unknown') return false;
  const s = String(slug).toLowerCase();
  if (s.startsWith('www-') || s.startsWith('www.') || s.startsWith('http')) return false;
  if (/\.(com|net|org|info)$/i.test(s) || /-(com|net|org)$/.test(s)) return false;
  return true;
}

function buildSameAs(env) {
  const base = [CREATOR_URL, 'https://zainaxes.com/'];
  const extraRaw = env && typeof env.LAWAIH_SAME_AS === 'string' ? env.LAWAIH_SAME_AS : '';
  const extras = extraRaw
    .split(',')
    .map((u) => u.trim())
    .filter((u) => u && !/github\.com/i.test(u));
  return Array.from(new Set([...base, ...extras]));
}

function buildConnectedEntityGraph(env) {
  const sameAs = buildSameAs(env);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: 'Lawaih',
        url: `${SITE_URL}/`,
        logo: {
          '@type': 'ImageObject',
          url: `${SITE_URL}/pwa-192x192.png`,
          width: 192,
          height: 192,
        },
        foundingDate: '2026',
        founder: { '@id': `${SITE_URL}/#founder` },
        parentOrganization: {
          '@type': 'Organization',
          name: 'ZainAxes',
          url: 'https://zainaxes.com/',
        },
        address: {
          '@type': 'PostalAddress',
          addressLocality: 'Layyah',
          addressRegion: 'Punjab',
          addressCountry: 'PK',
        },
        description: CANONICAL_DESCRIPTION,
        sameAs,
      },
      {
        '@type': 'Person',
        '@id': `${SITE_URL}/#founder`,
        name: 'Zain Ul Abidin',
        jobTitle: 'Founder',
        worksFor: { '@id': `${SITE_URL}/#organization` },
      },
      {
        '@type': 'WebSite',
        '@id': `${SITE_URL}/#website`,
        name: 'Lawaih',
        alternateName: ['Lawaih Web Player', 'Lawaih App'],
        url: `${SITE_URL}/`,
        publisher: { '@id': `${SITE_URL}/#organization` },
        potentialAction: {
          '@type': 'SearchAction',
          target: `${SITE_URL}/search?q={search_term_string}`,
          'query-input': 'required name=search_term_string',
        },
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${SITE_URL}/#app`,
        name: 'Lawaih',
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web, Android, iOS',
        url: `${SITE_URL}/`,
        author: { '@id': `${SITE_URL}/#organization` },
        offers: {
          '@type': 'Offer',
          price: '0',
          priceCurrency: 'USD',
        },
      },
      ...SITELINK_TARGETS.map((item) => ({
        '@type': 'SiteNavigationElement',
        name: item.name,
        url: item.url,
      })),
    ],
  };
}

function renderSsrHeaderNav() {
  const navLinks = [
    ...SITELINK_TARGETS.map((item) =>
      item.external
        ? `<a href="${escapeHtml(item.href)}">${escapeHtml(item.name)}</a>`
        : `<a href="${escapeHtml(item.href)}">${escapeHtml(item.name)}</a>`
    ),
    `<a href="/books">Islamic Books</a>`,
    `<a href="/about">About Lawaih</a>`,
  ].join(' · ');
  return `<header><nav aria-label="Primary">${navLinks}</nav></header>`;
}

async function fetchSupabase(env, restPath) {
  const base = (env && env.SUPABASE_URL) || DEFAULT_SUPABASE_URL;
  const key = (env && env.SUPABASE_ANON_KEY) || DEFAULT_SUPABASE_ANON_KEY;
  try {
    const res = await fetch(`${base}/rest/v1/${restPath}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
        Accept: 'application/json',
      },
    });
    if (!res.ok) return { ok: false, data: null };
    const data = await res.json();
    return { ok: true, data };
  } catch {
    return { ok: false, data: null };
  }
}

async function getCachedPayload(cacheKey, fetcher, ttlSeconds = 600, ctx = null) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const req = new Request(`${SITE_URL}/__seo_ssr_v2/${cacheKey}`, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(req);
      if (hit) return await hit.json();
    } catch {
      // ignore cache errors
    }
  }

  const data = await fetcher();
  if (data && cache) {
    const resp = new Response(JSON.stringify(data), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': `public, max-age=${ttlSeconds}`,
      },
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(cache.put(req, resp));
    } else {
      cache.put(req, resp).catch(() => {});
    }
  }
  return data;
}

const CATEGORY_SSR_INFO = {
  '/quran': {
    title: 'Quran Recitations — Complete 114 Surahs · Lawaih',
    description:
      'Stream complete 114-Surah Quran recitations with synchronized Mushaf text and translations free and ad-free on Lawaih.',
    h1: 'Quran Recitations',
    intro:
      'Listen to complete 114-Surah Murattal and Mujawwad Quran recitations by verified Qaris with synchronized word-by-word text on Lawaih. Built for focused study and ad-free listening across Web and mobile.',
    filter: 'category_slug=in.(quran,quran-tilawat,tilawat)',
  },
  '/bayans': {
    title: 'Bayans & Lectures — Islamic Audio · Lawaih',
    description:
      'Stream authentic Islamic bayans, tafsir series, seerah discourses, and scholarly lectures ad-free on Lawaih.',
    h1: 'Bayans & Lectures',
    intro:
      'Explore structured Islamic bayans, tafsir, fiqh lessons, and spiritual lectures from verified scholars worldwide on Lawaih. Completely free and ad-free on every device.',
    filter: 'category_slug=in.(bayan,bayans,bayan-lectures,tafsir-dars)',
  },
  '/naats': {
    title: 'Naats & Nasheeds — Vocals-Only Islamic Audio · Lawaih',
    description:
      'Listen to vocals-only Naat Sharif, Hamd, Manqabat, and Nasheeds without musical instruments on Lawaih.',
    h1: 'Naats & Nasheeds',
    intro:
      'Stream authentic vocals-only Hamd, Naat Sharif, Manqabat, and Nasheeds by verified Naat Khawans and Munshids. Zero musical instruments and zero advertisements.',
    filter: 'category_slug=in.(naat,naats,naat-sharif,nasheed,nasheeds,vocals-only-nasheed)',
  },
  '/books': {
    title: 'Islamic Books — Classical & Contemporary PDF Library · Lawaih',
    description:
      'Read and save over 10,700 verified Islamic books in Arabic, Urdu, and English free in the Lawaih PDF reader.',
    h1: 'Islamic Books',
    intro:
      'Read and save classical and contemporary Islamic books across Tafsir, Hadith, Fiqh, Aqeedah, Seerah, and Tasawwuf free on Lawaih. Supports byte-range PDF streaming and offline reading.',
    isBooks: true,
  },
  '/scholars': {
    title: 'Verified Qaris, Scholars & Naat Khawans · Lawaih',
    description: 'Browse verified Qaris, Islamic scholars, and Naat Khawans publishing authentic media on Lawaih.',
    h1: 'Verified Qaris & Scholars',
    intro: 'Discover verified Quran reciters, scholars, and Naat Khawans featured on Lawaih.',
    isScholars: true,
  },
};

export async function buildRouteSeo(url, env, ctx = null) {
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const defaultImage = `${SITE_URL}/og-image.png`;
  const navHtml = renderSsrHeaderNav();

  // 1) HOMEPAGE: /
  if (pathname === '/') {
    const data = await getCachedPayload(
      'home-seo-v2',
      async () => {
        const [tracksRes, recitersRes] = await Promise.all([
          fetchSupabase(
            env,
            'public_verified_tracks?select=id,title,category_slug,reciter_name&is_live_stream=is.false&order=is_featured.desc,created_at.desc&limit=15'
          ),
          fetchSupabase(
            env,
            'public_verified_reciters?select=slug,name,monthly_listeners&order=monthly_listeners.desc.nullslast&limit=25'
          ),
        ]);
        return {
          tracks: Array.isArray(tracksRes.data) ? tracksRes.data : [],
          scholars: Array.isArray(recitersRes.data) ? recitersRes.data : [],
        };
      },
      900,
      ctx
    );

    const trackLinks = (data?.tracks || [])
      .map(
        (t) =>
          `<li><a href="/track/${encodeURIComponent(t.id)}">${escapeHtml(t.title)}</a>${
            t.reciter_name ? ` — ${escapeHtml(t.reciter_name)}` : ''
          }</li>`
      )
      .join('');

    const scholarLinks = (data?.scholars || [])
      .filter((s) => isCleanScholarSlug(s.slug))
      .slice(0, 15)
      .map(
        (s) =>
          `<li><a href="/scholar/${encodeURIComponent(s.slug)}">${escapeHtml(s.name)}</a></li>`
      )
      .join('');

    return {
      status: 200,
      title: 'Lawaih — The Unified Islamic Knowledge and Media Platform',
      description: META_DESCRIPTION,
      canonical: `${SITE_URL}/`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: buildConnectedEntityGraph(env),
      bodyHtml: `<main style="max-width:900px;margin:0 auto;padding:24px;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif">
  ${navHtml}
  <h1>Lawaih</h1>
  <p>${escapeHtml(CANONICAL_DESCRIPTION)}</p>
  <section><h2>Top Verified Audio</h2><ul>${trackLinks}</ul></section>
  <section><h2>Featured Verified Creators</h2><ul>${scholarLinks}</ul></section>
</main>`,
    };
  }

  // 2) ENTITY HOME: /about
  if (pathname === '/about') {
    return {
      status: 200,
      title: 'About Lawaih — Founded by Zain Ul Abidin (ZainAxes)',
      description: META_DESCRIPTION,
      canonical: `${SITE_URL}/about`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: buildConnectedEntityGraph(env),
      bodyHtml: `<main style="max-width:900px;margin:0 auto;padding:24px;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif">
  ${navHtml}
  <h1>About Lawaih</h1>
  <p>${escapeHtml(CANONICAL_DESCRIPTION)}</p>
  <section>
    <h2>Platform Facts</h2>
    <dl>
      <dt>Founded</dt><dd>2026</dd>
      <dt>Founder</dt><dd>Zain Ul Abidin</dd>
      <dt>Parent Organization</dt><dd>ZainAxes</dd>
      <dt>Headquarters</dt><dd>Layyah, Punjab, Pakistan</dd>
      <dt>Platforms</dt><dd>Web, Android, iOS</dd>
      <dt>Official Website</dt><dd><a href="${SITE_URL}">${SITE_URL}</a></dd>
    </dl>
  </section>
</main>`,
    };
  }

  // 3) APP DOWNLOAD HUB: /download
  if (pathname === '/download') {
    return {
      status: 200,
      title: 'Download Lawaih App — Web, Android & iOS',
      description:
        'Install the Lawaih Web PWA today or check upcoming native Android and iOS app releases from ZainAxes.',
      canonical: `${SITE_URL}/download`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'SoftwareApplication',
        name: 'Lawaih',
        applicationCategory: 'MultimediaApplication',
        operatingSystem: 'Web, Android, iOS',
        url: `${SITE_URL}/`,
        downloadUrl: `${SITE_URL}/download`,
        author: { '@id': `${SITE_URL}/#organization` },
        offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
      },
      bodyHtml: `<main style="max-width:900px;margin:0 auto;padding:24px;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif">
  ${navHtml}
  <h1>Download Lawaih App</h1>
  <p>Install the Lawaih Progressive Web App (PWA) directly in your browser on desktop or mobile for offline listening, background audio, and rapid access. Native Android and iOS releases by ZainAxes are actively in rollout.</p>
  <p><a href="/">Open Lawaih Web Player</a></p>
</main>`,
    };
  }

  // 4) TRACK PAGE: /track/:id
  const trackMatch = pathname.match(/^\/track\/([^/]+)$/);
  if (trackMatch) {
    const trackId = decodeURIComponent(trackMatch[1]).trim();
    if (!UUID_REGEX.test(trackId)) {
      return {
        status: 404,
        title: 'Recording Not Found · Lawaih',
        description: 'The requested audio recording could not be found on Lawaih.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main>${navHtml}<h1>Recording Not Found</h1><p><a href="/">Return to Lawaih</a></p></main>`,
      };
    }

    const res = await getCachedPayload(
      `track-seo-v3-${trackId}`,
      async () => {
        let r = await fetchSupabase(
          env,
          `public_seo_tracks?select=id,title,category_slug,category_name,duration_sec,scholar_name,scholar_slug,transcript_text,cover_url&id=eq.${encodeURIComponent(trackId)}&limit=1`
        );
        if (!r.ok) {
          r = await fetchSupabase(
            env,
            `public_verified_tracks?select=id,title,category_slug,category_name,duration_sec,reciter_name,reciter_slug,lyrics_or_translation,cover_url,reciter_avatar_url&id=eq.${encodeURIComponent(trackId)}&limit=1`
          );
        }
        if (!r.ok) return { error: true };
        return { row: r.data?.[0] || null };
      },
      1800,
      ctx
    );

    if (res && !res.error && !res.row) {
      return {
        status: 404,
        title: 'Recording Not Found · Lawaih',
        description: 'The requested audio recording could not be found on Lawaih.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main>${navHtml}<h1>Recording Not Found</h1><p><a href="/">Return to Lawaih</a></p></main>`,
      };
    }

    const track = res?.row;
    if (!track) return null;

    const canonical = `${SITE_URL}/track/${encodeURIComponent(track.id)}`;
    const creatorName = cleanText(track.scholar_name || track.reciter_name) || 'Lawaih';
    const creatorSlug = cleanText(track.scholar_slug || track.reciter_slug);
    const catSlug = cleanText(track.category_slug) || 'explore';
    const catName = cleanText(track.category_name) || 'Islamic Audio';
    const ogImage = pickValidImage(track.cover_url || track.reciter_avatar_url, defaultImage);
    const isoDuration = formatIsoDuration(track.duration_sec);
    const transcriptSnippet = truncateText(
      track.transcript_text || track.lyrics_or_translation,
      4000
    );
    const description = truncateText(
      `Listen to ${track.title} by ${creatorName} free and ad-free on Lawaih.`
    );

    return {
      status: 200,
      title: `${track.title} — ${creatorName} · Lawaih`,
      description,
      canonical,
      ogType: 'music.song',
      ogImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'AudioObject',
        name: track.title,
        url: canonical,
        image: ogImage,
        byArtist: { '@type': 'Person', name: creatorName },
        creator: { '@type': 'Person', name: creatorName },
        publisher: { '@id': `${SITE_URL}/#organization` },
        ...(isoDuration ? { duration: isoDuration } : {}),
        genre: catName,
        isAccessibleForFree: true,
      },
      bodyHtml: `<main style="max-width:900px;margin:0 auto;padding:24px;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Lawaih Home</a> / <a href="/${encodeURIComponent(catSlug)}">${escapeHtml(catName)}</a></nav>
  <h1>${escapeHtml(track.title)}</h1>
  <p>By ${
    creatorSlug && isCleanScholarSlug(creatorSlug)
      ? `<a href="/scholar/${encodeURIComponent(creatorSlug)}">${escapeHtml(creatorName)}</a>`
      : escapeHtml(creatorName)
  } · ${escapeHtml(catName)}</p>
  <p>Stream ${escapeHtml(track.title)} by ${escapeHtml(creatorName)} in ${escapeHtml(catName)} completely free and ad-free on Lawaih — ${escapeHtml(CANONICAL_DESCRIPTION)}</p>
  ${transcriptSnippet ? `<article><h2>Transcript &amp; Translation</h2><p>${escapeHtml(transcriptSnippet)}</p></article>` : ''}
</main>`,
    };
  }

  // 4b) CLIPS DEEP-LINK PAGE: /clips/:clipId or /clips?clip=:clipId
  const clipPathMatch = pathname.match(/^\/(?:clips|lamhat)(?:\/([^/]+))?$/);
  if (clipPathMatch) {
    const queryClipId = url.searchParams ? url.searchParams.get('clip') : '';
    const rawClipId = decodeURIComponent(clipPathMatch[1] || queryClipId || '').trim();
    if (rawClipId && UUID_REGEX.test(rawClipId)) {
      const clipRes = await getCachedPayload(
        `clip-seo-v2-${rawClipId}`,
        async () => {
          let r = await fetchSupabase(
            env,
            `public_verified_tracks?select=id,title,category_slug,category_name,duration_sec,reciter_name,reciter_slug,cover_url,reciter_avatar_url,video_poster_url,clip_source,media_type&id=eq.${encodeURIComponent(rawClipId)}&limit=1`
          );
          if (!r.ok) {
            r = await fetchSupabase(
              env,
              `public_verified_tracks?select=id,title,category_slug,category_name,duration_sec,reciter_name,reciter_slug,cover_url,reciter_avatar_url&id=eq.${encodeURIComponent(rawClipId)}&limit=1`
            );
          }
          if (!r.ok) return { error: true };
          return { row: r.data?.[0] || null };
        },
        1800,
        ctx
      );
      const tr = clipRes?.row;
      if (tr) {
        const canonical = `${SITE_URL}/clips/${encodeURIComponent(tr.id)}`;
        const creatorName = cleanText(tr.reciter_name) || 'Lawaih';
        const catName = cleanText(tr.category_name) || 'Lawaih Clips';
        const ogImage = pickValidImage(
          tr.video_poster_url || tr.cover_url || tr.reciter_avatar_url,
          defaultImage
        );
        const isoDuration = formatIsoDuration(tr.duration_sec);
        const isNativeVideo = tr.clip_source === 'native_clip' || tr.media_type === 'video';
        const description = truncateText(
          `Watch & listen to ${tr.title} by ${creatorName} (${catName}) on Lawaih Clips — free and ad-free.`
        );
        return {
          status: 200,
          title: `${tr.title} — ${creatorName} · Lawaih Clips`,
          description,
          canonical,
          ogType: isNativeVideo ? 'video.other' : 'music.song',
          ogImage,
          noindex: false,
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': isNativeVideo ? 'VideoObject' : 'AudioObject',
            name: tr.title,
            description,
            url: canonical,
            thumbnailUrl: ogImage,
            image: ogImage,
            ...(isoDuration ? { duration: isoDuration } : {}),
            byArtist: { '@type': 'Person', name: creatorName },
            publisher: { '@id': `${SITE_URL}/#organization` },
            isAccessibleForFree: true,
          },
          bodyHtml: `<main style="max-width:900px;margin:0 auto;padding:24px;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif">
  ${navHtml}
  <h1>${escapeHtml(tr.title)}</h1>
  <p>By ${escapeHtml(creatorName)} · ${escapeHtml(catName)} · Lawaih Clips</p>
  <p>${escapeHtml(description)}</p>
</main>`,
        };
      }
    }
    return {
      status: 200,
      title: 'Lawaih Clips — Short Islamic Reflections · Lawaih',
      description:
        'Watch and share vertical 9:16 Quran Tilawat, Naat Sharif, and Bayan reflection clips on Lawaih — free and ad-free.',
      canonical: `${SITE_URL}/clips`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: buildConnectedEntityGraph(env),
      bodyHtml: `<main style="max-width:900px;margin:0 auto;padding:24px;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif">
  ${navHtml}
  <h1>Lawaih Clips</h1>
  <p>Watch and share vertical 9:16 Quran Tilawat, Naat Sharif, and Bayan reflection clips on Lawaih.</p>
</main>`,
    };
  }

  // 5) SCHOLAR PAGE: /scholar/:slug
  const scholarMatch = pathname.match(/^\/scholar\/([^/]+)$/);
  if (scholarMatch) {
    const slug = decodeURIComponent(scholarMatch[1]).trim();
    if (!slug) {
      return {
        status: 404,
        title: 'Scholar Not Found · Lawaih',
        description: 'The requested scholar could not be found on Lawaih.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main>${navHtml}<h1>Scholar Not Found</h1><p><a href="/scholars">Browse Scholars</a></p></main>`,
      };
    }

    const res = await getCachedPayload(
      `scholar-seo-v3-${slug}`,
      async () => {
        let recRes = await fetchSupabase(
          env,
          `public_verified_reciters?select=id,slug,name,bio,avatar_url&slug=eq.${encodeURIComponent(slug)}&limit=1`
        );
        if (recRes.ok && (!recRes.data || recRes.data.length === 0) && UUID_REGEX.test(slug)) {
          recRes = await fetchSupabase(
            env,
            `public_verified_reciters?select=id,slug,name,bio,avatar_url&id=eq.${encodeURIComponent(slug)}&limit=1`
          );
        }
        let scholar = recRes.data?.[0] || null;
        let isAuthor = false;
        if (recRes.ok && !scholar) {
          const authRes = await fetchSupabase(
            env,
            `public_verified_authors?select=id,slug,name,bio,avatar_url&slug=eq.${encodeURIComponent(slug)}&limit=1`
          );
          if (!authRes.ok) return { error: true };
          scholar = authRes.data?.[0] || null;
          isAuthor = Boolean(scholar);
        } else if (!recRes.ok) {
          return { error: true };
        }
        if (!scholar) return { scholar: null, tracks: [] };

        const tracksRes = !isAuthor
          ? await fetchSupabase(
              env,
              `public_verified_tracks?select=id,title,category_slug&reciter_id=eq.${encodeURIComponent(scholar.id)}&order=is_featured.desc,created_at.desc&limit=30`
            )
          : { data: [] };
        return {
          scholar,
          tracks: Array.isArray(tracksRes.data) ? tracksRes.data : [],
        };
      },
      1800,
      ctx
    );

    if (res && !res.error && !res.scholar) {
      return {
        status: 404,
        title: 'Scholar Not Found · Lawaih',
        description: 'The requested scholar could not be found on Lawaih.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main>${navHtml}<h1>Scholar Not Found</h1><p><a href="/scholars">Browse Scholars</a></p></main>`,
      };
    }

    if (!res?.scholar) return null;

    const s = res.scholar;
    const canonical = `${SITE_URL}/scholar/${encodeURIComponent(s.slug || s.id)}`;
    const ogImage = pickValidImage(s.avatar_url, defaultImage);
    const bioSnippet = truncateText(s.bio, 158);
    const description =
      bioSnippet ||
      `Listen to authentic Quran recitations, bayans, and naats by ${s.name} free and ad-free on Lawaih.`;
    const listHtml = (res.tracks || [])
      .map((t) => `<li><a href="/track/${encodeURIComponent(t.id)}">${escapeHtml(t.title)}</a></li>`)
      .join('');

    return {
      status: 200,
      title: `${s.name} — Recitations, Bayans & Naats · Lawaih`,
      description,
      canonical,
      ogType: 'profile',
      ogImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Person',
        name: s.name,
        url: canonical,
        image: ogImage,
        description,
      },
      bodyHtml: `<main style="max-width:900px;margin:0 auto;padding:24px;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif">
  ${navHtml}
  <h1>${escapeHtml(s.name)}</h1>
  ${s.bio ? `<p>${escapeHtml(s.bio)}</p>` : ''}
  <p>Stream authentic Quran recitations, bayans, and naats by ${escapeHtml(s.name)} free and ad-free on Lawaih — ${escapeHtml(CANONICAL_DESCRIPTION)}</p>
  ${listHtml ? `<section><h2>Top Verified Tracks</h2><ul>${listHtml}</ul></section>` : ''}
</main>`,
    };
  }

  // 6) BOOK PAGE: /book/:id
  const bookMatch = pathname.match(/^\/book\/([^/]+)$/);
  if (bookMatch) {
    const rawId = decodeURIComponent(bookMatch[1]).trim();
    if (!rawId) {
      return {
        status: 404,
        title: 'Book Not Found · Lawaih',
        description: 'The requested book could not be found on Lawaih.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main>${navHtml}<h1>Book Not Found</h1><p><a href="/books">Browse Books</a></p></main>`,
      };
    }

    const res = await getCachedPayload(
      `book-seo-v3-${rawId}`,
      async () => {
        const col = UUID_REGEX.test(rawId) ? 'id' : 'external_id';
        const r = await fetchSupabase(
          env,
          `public_verified_books?select=id,title,author_name,category,language,cover_url,description&${col}=eq.${encodeURIComponent(rawId)}&limit=1`
        );
        if (!r.ok) return { error: true };
        return { row: r.data?.[0] || null };
      },
      1800,
      ctx
    );

    if (res && !res.error && !res.row) {
      return {
        status: 404,
        title: 'Book Not Found · Lawaih',
        description: 'The requested book could not be found on Lawaih.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main>${navHtml}<h1>Book Not Found</h1><p><a href="/books">Browse Books</a></p></main>`,
      };
    }

    const b = res?.row;
    if (!b) return null;

    const bookTitle = formatReadableTitle(b.title) || 'Islamic Book';
    const authorName = cleanText(b.author_name) || 'Classical Scholar';
    const language = cleanText(b.language) || 'Islamic';
    const category = cleanText(b.category) || 'Islamic Books';
    const ogImage = pickValidImage(b.cover_url, defaultImage);
    const canonical = `${SITE_URL}/book/${encodeURIComponent(b.id)}`;
    const description = truncateText(
      `Read or download ${bookTitle} by ${authorName} (${language}, ${category}) free and ad-free on Lawaih.`
    );

    return {
      status: 200,
      title: `${bookTitle} by ${authorName} · Lawaih Books`,
      description,
      canonical,
      ogType: 'book',
      ogImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'Book',
        name: bookTitle,
        author: { '@type': 'Person', name: authorName },
        inLanguage: language,
        genre: category,
        url: canonical,
        image: ogImage,
        description,
        isAccessibleForFree: true,
      },
      bodyHtml: `<main style="max-width:900px;margin:0 auto;padding:24px;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Lawaih Home</a> / <a href="/books">Books</a></nav>
  <h1>${escapeHtml(bookTitle)}</h1>
  <p>By ${escapeHtml(authorName)} · ${escapeHtml(language)} · ${escapeHtml(category)}</p>
  ${b.description ? `<p>${escapeHtml(truncateText(b.description, 1000))}</p>` : ''}
</main>`,
    };
  }

  // 7) CATEGORY / DIRECTORY HUBS (/quran, /bayans, /naats, /books, /scholars)
  const catInfo = CATEGORY_SSR_INFO[pathname];
  if (catInfo) {
    const payload = await getCachedPayload(
      `cat-ssr-v2-${pathname.slice(1)}`,
      async () => {
        if (catInfo.isBooks) {
          const r = await fetchSupabase(
            env,
            'public_verified_books?select=id,title,author_name&order=is_featured.desc,created_at.desc&limit=20'
          );
          return { items: Array.isArray(r.data) ? r.data : [], creators: [] };
        }
        if (catInfo.isScholars) {
          const r = await fetchSupabase(
            env,
            'public_verified_reciters?select=slug,name&order=monthly_listeners.desc.nullslast&limit=30'
          );
          return {
            items: (Array.isArray(r.data) ? r.data : [])
              .filter((s) => isCleanScholarSlug(s.slug))
              .slice(0, 20),
            creators: [],
          };
        }
        const r = await fetchSupabase(
          env,
          `public_verified_tracks?select=id,title,reciter_name,reciter_slug&${catInfo.filter}&is_live_stream=is.false&order=is_featured.desc,created_at.desc&limit=20`
        );
        const rows = Array.isArray(r.data) ? r.data : [];
        const creatorMap = new Map();
        for (const t of rows) {
          if (t.reciter_slug && isCleanScholarSlug(t.reciter_slug) && !creatorMap.has(t.reciter_slug)) {
            creatorMap.set(t.reciter_slug, { slug: t.reciter_slug, name: t.reciter_name || t.reciter_slug });
          }
        }
        return { items: rows, creators: Array.from(creatorMap.values()).slice(0, 8) };
      },
      900,
      ctx
    );

    const listHtml = (payload?.items || [])
      .map((item) => {
        if (catInfo.isBooks) {
          return `<li><a href="/book/${encodeURIComponent(item.id)}">${escapeHtml(formatReadableTitle(item.title))}</a>${
            item.author_name ? ` — ${escapeHtml(item.author_name)}` : ''
          }</li>`;
        }
        if (catInfo.isScholars) {
          return `<li><a href="/scholar/${encodeURIComponent(item.slug)}">${escapeHtml(item.name)}</a></li>`;
        }
        return `<li><a href="/track/${encodeURIComponent(item.id)}">${escapeHtml(item.title)}</a>${
          item.reciter_name ? ` — ${escapeHtml(item.reciter_name)}` : ''
        }</li>`;
      })
      .join('');

    const creatorsHtml = (payload?.creators || [])
      .map(
        (c) => `<li><a href="/scholar/${encodeURIComponent(c.slug)}">${escapeHtml(c.name)}</a></li>`
      )
      .join('');

    return {
      status: 200,
      title: catInfo.title,
      description: catInfo.description,
      canonical: `${SITE_URL}${pathname}`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: catInfo.h1,
        description: catInfo.description,
        url: `${SITE_URL}${pathname}`,
        isPartOf: { '@id': `${SITE_URL}/#website` },
      },
      bodyHtml: `<main style="max-width:900px;margin:0 auto;padding:24px;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif">
  ${navHtml}
  <h1>${escapeHtml(catInfo.h1)}</h1>
  <p>${escapeHtml(catInfo.intro)}</p>
  ${listHtml ? `<ul>${listHtml}</ul>` : ''}
  ${creatorsHtml ? `<section><h2>Featured Creators</h2><ul>${creatorsHtml}</ul></section>` : ''}
</main>`,
    };
  }

  return null;
}
