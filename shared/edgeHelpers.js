/**
 * Shared Cloudflare Edge Routing, SEO, Turnstile & Security Helpers
 * Used by Cloudflare Pages Functions (`functions/**`) and `worker/index.js`.
 */

export const CANONICAL_ORIGIN = 'https://taffarus.com';
export const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
export const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

export const CANONICAL_CATEGORY_SLUGS = new Set([
  'quran',
  'naats',
  'bayans',
  'books',
  'azkar',
  'nasheeds',
  'radios',
]);

export const CATEGORY_ALIASES = {
  'quran-tilawat': 'quran',
  quran: 'quran',
  'naat-sharif': 'naats',
  naat: 'naats',
  naats: 'naats',
  hamd: 'naats',
  manqabat: 'naats',
  salam: 'naats',
  'bayan-lectures': 'bayans',
  bayan: 'bayans',
  bayans: 'bayans',
  lectures: 'bayans',
  'tafsir-dars': 'bayans',
  'vocals-only-nasheed': 'nasheeds',
  nasheed: 'nasheeds',
  nasheeds: 'nasheeds',
  'morning-evening-azkar': 'azkar',
  azkar: 'azkar',
  dua: 'azkar',
  'seerah-durood': 'azkar',
  kutub: 'books',
  'sunni-kutub': 'books',
  books: 'books',
  'sunni-audiobooks': 'bayans',
  radio: 'radios',
  radios: 'radios',
  'live-radios': 'radios',
  'dars-bahar-e-shariat': 'bayans',
  'dars-e-fiqah': 'bayans',
  'dars-e-hadees': 'bayans',
  'dars-e-taraveeh': 'bayans',
  'qasida-burda-shareef': 'naats',
  'qasida-meraj': 'naats',
  azan: 'azkar',
};

export const REDIRECT_ALIASES = {
  '/privacy-policy': '/privacy',
  '/terms-and-conditions': '/terms',
  '/copyright': '/dmca',
  '/license': '/dmca',
  '/offline-library': '/offline',
};

export const CATEGORY_SEO_META = {
  quran: {
    title: 'Quran Tilawat — Complete Verified Recitations | Taffarus',
    description:
      'Listen to complete Surah-by-Surah Quran recitations from renowned Ahl-us-Sunnah Qaris with word-by-word synced Ayah text and Kanz-ul-Iman translation.',
    image: `${CANONICAL_ORIGIN}/categories/quran-tilawat.jpg`,
  },
  naats: {
    title: 'Naat Sharif & Kalam — Ala Hazrat & Classical Poets | Taffarus',
    description:
      'Stream classical Naat Sharif, Hamd, Manqabat, and Salaam with verified Urdu and Arabic kalam lyrics on Taffarus.',
    image: `${CANONICAL_ORIGIN}/categories/naat-madinah.jpg`,
  },
  bayans: {
    title: 'Sunni Bayans & Islamic Lectures | Taffarus',
    description:
      'Explore thousands of verified Ahl-us-Sunnah bayans, Tafsir, Seerah, and Fiqh lectures in Urdu, Arabic, and English.',
    image: `${CANONICAL_ORIGIN}/categories/bayan-lectures.jpg`,
  },
  books: {
    title: 'Sunni Kutub — Classical Islamic PDF Library | Taffarus',
    description:
      'Read thousands of classical Ahl-us-Sunnah Arabic and Urdu books with fast byte-range streaming, search, bookmarks, and offline reading.',
    image: `${CANONICAL_ORIGIN}/categories/sunni-kutub.jpg`,
  },
  azkar: {
    title: 'Morning & Evening Azkar, Dua & Durood | Taffarus',
    description:
      'Listen to verified Masnoon Duas, Morning & Evening Azkar, and Durood Shareef recitations free with zero ads.',
    image: `${CANONICAL_ORIGIN}/categories/dua-ramzan.jpg`,
  },
  nasheeds: {
    title: 'Vocals-Only Islamic Nasheeds | Taffarus',
    description:
      'Stream pure vocals-only Islamic nasheeds and spiritual poetry free without musical instruments on Taffarus.',
    image: `${CANONICAL_ORIGIN}/categories/madinah-courtyard.jpg`,
  },
  radios: {
    title: 'Live Islamic Radio Streams — Makkah & Madinah | Taffarus',
    description:
      'Tune in 24/7 to live Makkah, Madinah, Quran Radio, and Ahl-us-Sunnah audio broadcasts on Taffarus.',
    image: `${CANONICAL_ORIGIN}/categories/haramain-hajj.jpg`,
  },
};

export const STATIC_PAGE_SEO = {
  '/': {
    title: 'Taffarus — Free Ahl-us-Sunnah Islamic Audio & Sunni Kutub Library',
    description:
      'Taffarus is a free, ad-free Ahl-us-Sunnah Islamic digital library for Quran Tilawat, Naat Sharif, Bayans, Live Islamic Radios, and Sunni Kutub.',
  },
  '/search': {
    title: 'Search Quran, Naats, Scholars & Sunni Kutub | Taffarus',
    description:
      'Search thousands of verified Quran recitations, Naat Sharif, bayans, scholars, and classical Sunni books across Arabic, Urdu, and English.',
  },
  '/library': {
    title: 'Your Library — Favorites, History & Saved Books | Taffarus',
    description:
      'Access your saved Sunni books, favorite tracks, offline downloads, playlists, and Islamic companion tools on Taffarus.',
  },
  '/offline': {
    title: 'Offline Downloads — Taffarus',
    description: 'Listen and read your saved offline Islamic audio tracks and books on Taffarus.',
  },
  '/scholars': {
    title: 'Verified Ahl-us-Sunnah Scholars & Qaris | Taffarus',
    description:
      'Browse verified Quran Qaris, Naat Khwans, and classical & contemporary Ahl-us-Sunnah scholars on Taffarus.',
  },
  '/tools/salah': {
    title: 'Salah Prayer Times & Qibla Compass | Taffarus',
    description:
      'Accurate Hanafi & standard Islamic prayer times, next-Salah countdown, and Qibla direction compass powered by Adhan.',
  },
  '/tools/tasbih': {
    title: 'Digital Tasbih Counter & Daily Azkar | Taffarus',
    description:
      'Track SubhanAllah, Alhamdulillah, Allahu Akbar, and Durood Shareef with preset dhikr targets and persistent counts.',
  },
  '/tools/hijri': {
    title: 'Hijri Islamic Calendar & Blessed Dates | Taffarus',
    description:
      'Convert Hijri and Gregorian dates and view upcoming blessed Islamic dates cleanly on Taffarus.',
  },
  '/about': {
    title: 'About Taffarus — Free Halal Islamic Media Library | ZainAxes',
    description:
      'Learn about Taffarus by ZainAxes — a 100% free, zero-ads Ahl-us-Sunnah platform preserving classical Islamic books, Quran, Naat, and bayans.',
  },
  '/privacy': {
    title: 'Privacy Policy | Taffarus',
    description:
      'Taffarus stores listening history, bookmarks, and preferences locally with zero ad trackers or invasive telemetry.',
  },
  '/terms': {
    title: 'Terms & Conditions | Taffarus',
    description:
      'Usage terms and religious content guidelines for Taffarus free Ahl-us-Sunnah audio and digital book library.',
  },
  '/dmca': {
    title: 'Copyright & Content Removal (DMCA) | Taffarus',
    description:
      'Submit copyright or scholarly content review requests to Taffarus at report@zainaxes.com.',
  },
  '/contact': {
    title: 'Contact & Feedback | Taffarus',
    description:
      'Contact the Taffarus team at ZainAxes for technical support, book submissions, or scholarly corrections.',
  },
};

export function normalizePath(rawPathname) {
  let p = String(rawPathname || '/').replace(/\/+$/, '') || '/';
  if (!p.startsWith('/')) p = `/${p}`;
  return p;
}

export function isAssetPath(pathname) {
  const p = String(pathname || '');
  if (
    p.startsWith('/_expo/') ||
    p.startsWith('/assets/') ||
    p.startsWith('/categories/') ||
    p.startsWith('/pdfjs/') ||
    p.startsWith('/ota/') ||
    p.startsWith('/r2/') ||
    p.startsWith('/api/') ||
    p.startsWith('/sitemap/')
  ) {
    return true;
  }
  return /\.[a-z0-9]{1,8}$/i.test(p.split('/').pop() || '');
}

export function checkRedirectTarget(pathname) {
  const norm = normalizePath(pathname);
  if (REDIRECT_ALIASES[norm]) {
    return REDIRECT_ALIASES[norm];
  }
  if (norm.startsWith('/category/')) {
    const rawSlug = decodeURIComponent(norm.slice('/category/'.length)).toLowerCase();
    const mapped = CATEGORY_ALIASES[rawSlug];
    if (mapped) return `/${mapped}`;
    if (CANONICAL_CATEGORY_SLUGS.has(rawSlug)) return `/${rawSlug}`;
  }
  const singleSeg = norm.slice(1);
  if (singleSeg && !singleSeg.includes('/')) {
    const lowerSeg = decodeURIComponent(singleSeg).toLowerCase();
    const mapped = CATEGORY_ALIASES[lowerSeg];
    if (mapped && mapped !== lowerSeg) return `/${mapped}`;
  }
  return null;
}

export function isValidSpaRoute(pathname) {
  const p = normalizePath(pathname);
  if (STATIC_PAGE_SEO[p]) return true;
  const seg = p.slice(1);
  if (!seg.includes('/') && CANONICAL_CATEGORY_SLUGS.has(seg.toLowerCase())) {
    return true;
  }
  if (
    p === '/clips' ||
    p === '/lamhat' ||
    /^\/clips\/[^/]+$/.test(p) ||
    /^\/lamhat\/[^/]+$/.test(p) ||
    /^\/books\/[^/]+$/.test(p) ||
    /^\/book\/[^/]+$/.test(p) ||
    /^\/scholar\/[^/]+$/.test(p) ||
    /^\/collection\/[^/]+$/.test(p) ||
    /^\/track\/[^/]+$/.test(p) ||
    /^\/playlist\/[^/]+$/.test(p)
  ) {
    return true;
  }
  return false;
}

export function getSupabaseConfig(env) {
  const url = String(env?.EXPO_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/+$/, '');
  const anonKey = String(env?.EXPO_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY);
  const serviceKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || '');
  return { url, anonKey, serviceKey };
}

export async function fetchSupabaseJson(env, restPath, prefer = '') {
  const { url, anonKey } = getSupabaseConfig(env);
  const headers = {
    apikey: anonKey,
    Authorization: `Bearer ${anonKey}`,
  };
  if (prefer) headers.Prefer = prefer;
  const res = await fetch(`${url}/rest/v1/${restPath}`, { headers });
  if (!res.ok) return { ok: false, status: res.status, data: null, contentRange: null };
  const data = await res.json();
  return { ok: true, status: res.status, data, contentRange: res.headers.get('content-range') };
}

export function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function escapeXml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function absolutizeCover(rawCover, origin = CANONICAL_ORIGIN) {
  const c = String(rawCover || '').trim();
  if (!c || c.includes('/api/art/')) return `${origin}/logo-mark.png`;
  if (c.startsWith(`${origin}/`) || c.startsWith('https://lawaihmedia.zainaxes.com/')) return c;
  if (/^https?:\/\//i.test(c)) {
    return `${origin}/api/img?url=${encodeURIComponent(c)}`;
  }
  return `${origin}/${c.replace(/^\/+/, '')}`;
}

export async function resolveRouteSeo(pathname, env, origin = CANONICAL_ORIGIN) {
  const norm = normalizePath(pathname);
  const defaultImg = `${origin}/logo-mark.png`;

  if (!isValidSpaRoute(norm)) {
    return {
      status: 404,
      title: 'Page Not Found (404) — Taffarus',
      description: 'The requested page could not be found on Taffarus. Search Quran, Naats, Scholars, or Sunni Kutub.',
      canonical: null,
      robots: 'noindex, nofollow',
      image: defaultImg,
      ogType: 'website',
      jsonLd: null,
    };
  }

  if (STATIC_PAGE_SEO[norm]) {
    const s = STATIC_PAGE_SEO[norm];
    const jsonLd =
      norm === '/'
        ? {
            '@context': 'https://schema.org',
            '@type': 'WebSite',
            name: 'Taffarus',
            url: origin,
            description: s.description,
            potentialAction: {
              '@type': 'SearchAction',
              target: `${origin}/search?q={search_term_string}`,
              'query-input': 'required name=search_term_string',
            },
          }
        : {
            '@context': 'https://schema.org',
            '@type': 'WebPage',
            name: s.title,
            url: `${origin}${norm === '/' ? '' : norm}`,
            description: s.description,
          };
    return {
      status: 200,
      title: s.title,
      description: s.description,
      canonical: `${origin}${norm === '/' ? '/' : norm}`,
      robots: norm === '/offline' || norm === '/search' ? 'noindex, follow' : 'index, follow',
      image: defaultImg,
      ogType: 'website',
      jsonLd,
    };
  }

  const catSlug = norm.slice(1).toLowerCase();
  if (!norm.slice(1).includes('/') && CATEGORY_SEO_META[catSlug]) {
    const cm = CATEGORY_SEO_META[catSlug];
    return {
      status: 200,
      title: cm.title,
      description: cm.description,
      canonical: `${origin}/${catSlug}`,
      robots: 'index, follow',
      image: cm.image,
      ogType: 'website',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'CollectionPage',
        name: cm.title,
        description: cm.description,
        url: `${origin}/${catSlug}`,
      },
    };
  }

  // Dynamic entities cached lightly from Supabase REST
  try {
    if (norm.startsWith('/book/')) {
      const id = decodeURIComponent(norm.slice(6));
      const { data } = await fetchSupabaseJson(
        env,
        `public_verified_books?select=id,title,author_name,category,language,description,cover_url&id=eq.${encodeURIComponent(id)}&limit=1`
      );
      const book = Array.isArray(data) && data[0];
      if (!book) {
        return {
          status: 404,
          title: 'Book Not Found — Taffarus',
          description: 'This book is unavailable or removed.',
          canonical: null,
          robots: 'noindex, nofollow',
          image: defaultImg,
          ogType: 'website',
          jsonLd: null,
        };
      }
      const desc = book.description || `Read ${book.title} by ${book.author_name} (${book.language}) free on Taffarus.`;
      const img = absolutizeCover(book.cover_url, origin);
      return {
        status: 200,
        title: `${book.title} — ${book.author_name} | Taffarus`,
        description: desc.slice(0, 158),
        canonical: `${origin}/book/${encodeURIComponent(book.id)}`,
        robots: 'index, follow',
        image: img,
        ogType: 'book',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Book',
          name: book.title,
          author: { '@type': 'Person', name: book.author_name },
          inLanguage: book.language,
          image: img,
          url: `${origin}/book/${encodeURIComponent(book.id)}`,
        },
      };
    }

    if (norm.startsWith('/track/')) {
      const id = decodeURIComponent(norm.slice(7));
      const { data } = await fetchSupabaseJson(
        env,
        `public_verified_tracks?select=id,title,reciter_name,album_or_collection,category_name,cover_url,duration_sec&id=eq.${encodeURIComponent(id)}&limit=1`
      );
      const track = Array.isArray(data) && data[0];
      if (!track) {
        return {
          status: 404,
          title: 'Track Not Found — Taffarus',
          description: 'This audio track is unavailable.',
          canonical: null,
          robots: 'noindex, nofollow',
          image: defaultImg,
          ogType: 'website',
          jsonLd: null,
        };
      }
      const desc = `Listen to ${track.title} by ${track.reciter_name} in ${track.category_name} on Taffarus.`;
      const img = absolutizeCover(track.cover_url, origin);
      return {
        status: 200,
        title: `${track.title} — ${track.reciter_name} | Taffarus`,
        description: desc.slice(0, 158),
        canonical: `${origin}/track/${encodeURIComponent(track.id)}`,
        robots: 'index, follow',
        image: img,
        ogType: 'music.song',
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'AudioObject',
          name: track.title,
          byArtist: { '@type': 'Person', name: track.reciter_name },
          duration: track.duration_sec > 0 ? `PT${track.duration_sec}S` : undefined,
          url: `${origin}/track/${encodeURIComponent(track.id)}`,
        },
      };
    }

    if (norm.startsWith('/scholar/')) {
      const slug = decodeURIComponent(norm.slice(9));
      const { data } = await fetchSupabaseJson(
        env,
        `public_verified_reciters?select=id,name,slug,bio,avatar_url&or=(slug.eq.${encodeURIComponent(slug)},id.eq.${encodeURIComponent(slug)})&limit=1`
      );
      const rec = Array.isArray(data) && data[0];
      if (rec) {
        const desc = rec.bio || `Stream verified audio and lectures by ${rec.name} on Taffarus.`;
        const img = absolutizeCover(rec.avatar_url, origin);
        return {
          status: 200,
          title: `${rec.name} — Verified Scholar & Reciter | Taffarus`,
          description: desc.slice(0, 158),
          canonical: `${origin}/scholar/${encodeURIComponent(rec.slug || rec.id)}`,
          robots: 'index, follow',
          image: img,
          ogType: 'profile',
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'Person',
            name: rec.name,
            description: desc.slice(0, 200),
            url: `${origin}/scholar/${encodeURIComponent(rec.slug || rec.id)}`,
          },
        };
      }
    }
  } catch {
    // Fall back to clean generic route metadata if Supabase lookup times out
  }

  return {
    status: 200,
    title: 'Taffarus — Free Ahl-us-Sunnah Islamic Audio & Sunni Kutub',
    description: 'Listen to Quran Tilawat, Naat Sharif, Bayans, and read classical Sunni books free on Taffarus.',
    canonical: `${origin}${norm}`,
    robots: norm.startsWith('/playlist/') ? 'noindex, follow' : 'index, follow',
    image: defaultImg,
    ogType: 'website',
    jsonLd: null,
  };
}

export function rewriteHtmlWithSeo(html, seo) {
  let out = String(html || '');
  out = out
    .replace(/<title>[\s\S]*?<\/title>/gi, '')
    .replace(/<meta\b[^>]*name=["'](?:description|robots|twitter:[^"']+)["'][^>]*>/gi, '')
    .replace(/<meta\b[^>]*property=["']og:[^"']+["'][^>]*>/gi, '')
    .replace(/<link\b[^>]*rel=["']canonical["'][^>]*>/gi, '')
    .replace(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi, '');

  const tags = [
    `<title>${escapeHtml(seo.title)}</title>`,
    `<meta name="description" content="${escapeHtml(seo.description)}" />`,
    `<meta name="robots" content="${escapeHtml(seo.robots || 'index, follow')}" />`,
    seo.canonical ? `<link rel="canonical" href="${escapeHtml(seo.canonical)}" />` : '',
    `<meta property="og:site_name" content="Taffarus" />`,
    `<meta property="og:type" content="${escapeHtml(seo.ogType || 'website')}" />`,
    `<meta property="og:title" content="${escapeHtml(seo.title)}" />`,
    `<meta property="og:description" content="${escapeHtml(seo.description)}" />`,
    seo.canonical ? `<meta property="og:url" content="${escapeHtml(seo.canonical)}" />` : '',
    `<meta property="og:image" content="${escapeHtml(seo.image)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${escapeHtml(seo.title)}" />`,
    `<meta name="twitter:description" content="${escapeHtml(seo.description)}" />`,
    `<meta name="twitter:image" content="${escapeHtml(seo.image)}" />`,
    seo.jsonLd
      ? `<script type="application/ld+json">${JSON.stringify(seo.jsonLd).replace(/</g, '\\u003c')}</script>`
      : '',
  ]
    .filter(Boolean)
    .join('\n    ');

  return out.replace(/<\/head>/i, `    ${tags}\n  </head>`);
}

export const HTML_SECURITY_HEADERS = {
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(), payment=(), usb=(), geolocation=(self)',
  'Content-Security-Policy': [
    "default-src 'self'",
    "script-src 'self' https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com data:",
    "img-src 'self' https: data: blob:",
    "media-src 'self' https://media.tafarrus.com https://media.taffarus.com https://lawaihmedia.zainaxes.com https: data: blob:",
    "connect-src 'self' https://*.supabase.co https://media.tafarrus.com https://media.taffarus.com https://lawaihmedia.zainaxes.com https://storage.tafarrus.com https://fonts.googleapis.com https://fonts.gstatic.com https://api.alquran.cloud https://api.quran.com https://cdn.islamic.network https://challenges.cloudflare.com https://lrclib.net https://archive.org https://*.archive.org https://huggingface.co https://*.hf.co",
    "worker-src 'self' blob:",
    "frame-src https://challenges.cloudflare.com",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; '),
};

export const API_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, POST, PATCH, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
};

const ALLOWED_TURNSTILE_HOSTS = new Set([
  'tafarrus.com',
  'www.tafarrus.com',
  'creator.tafarrus.com',
  'taffarus.com',
  'www.taffarus.com',
  'creator.taffarus.com',
  'tafarrus.pages.dev',
  'lawaih.pages.dev',
  'localhost',
  '127.0.0.1',
]);

export async function verifyTurnstileToken({ token, ip, secret, expectedAction }) {
  if (!secret) {
    return { ok: false, error: 'Turnstile secret not configured on edge runtime' };
  }
  if (!token || typeof token !== 'string' || token.length > 2048) {
    return { ok: false, error: 'Please complete the human verification challenge.' };
  }
  const body = new URLSearchParams();
  body.set('secret', secret);
  body.set('response', token);
  if (ip) body.set('remoteip', ip);

  const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!res.ok) {
    return { ok: false, error: 'Verification service temporarily unavailable.' };
  }
  const data = await res.json();
  if (!data || data.success !== true) {
    return {
      ok: false,
      error: 'Verification check failed. Please retry.',
      codes: data?.['error-codes'] || [],
    };
  }
  const host = String(data.hostname || '').toLowerCase();
  if (
    host &&
    !ALLOWED_TURNSTILE_HOSTS.has(host) &&
    !host.endsWith('.tafarrus.com') &&
    !host.endsWith('.taffarus.com') &&
    !host.endsWith('.tafarrus.pages.dev') &&
    !host.endsWith('.lawaih.pages.dev')
  ) {
    return { ok: false, error: 'Verification hostname mismatch.' };
  }
  if (expectedAction && data.action && data.action !== expectedAction) {
    return { ok: false, error: 'Verification action mismatch.' };
  }
  return { ok: true };
}
