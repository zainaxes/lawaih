/**
 * Universal SSR Middleware for Taffarus (https://taffarus.com & https://creator.taffarus.com).
 *
 * Serves rich, unique, crawler-readable semantic HTML inside <div id="root"> before React mounts,
 * eliminates thin/duplicate boilerplate across /track/:id, /book/:id, /scholar/:slug, category hubs,
 * utility/legal pages, and creator portal guides, and emits connected Schema.org JSON-LD.
 */

const SITE_URL = 'https://taffarus.com';
const CREATOR_URL = 'https://creator.taffarus.com';
const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const CANONICAL_DESCRIPTION =
  'Taffarus is an Islamic knowledge and media platform founded in 2026 by Zain Ul Abidin under ZainAxes, headquartered in Layyah, Pakistan. Built to serve as a single reliable reference for Muslims worldwide, Taffarus brings together authentic Islamic audio, Quran, books, and scholarly media in one ad-free place.';

export const META_DESCRIPTION =
  'Taffarus is an ad-free Islamic knowledge and media platform founded by Zain Ul Abidin under ZainAxes. Access authentic Quran, lectures, books, and media.';

export const SITELINK_TARGETS = [
  { name: 'Taffarus Web Player', url: `${SITE_URL}/`, href: '/' },
  { name: 'Quran', url: `${SITE_URL}/quran`, href: '/quran' },
  { name: 'Bayans & Lectures', url: `${SITE_URL}/bayans`, href: '/bayans' },
  { name: 'Naats & Nasheeds', url: `${SITE_URL}/naats`, href: '/naats' },
  { name: 'Download Taffarus App', url: `${SITE_URL}/download`, href: '/download' },
  { name: 'Taffarus for Creators', url: `${CREATOR_URL}/`, href: `${CREATOR_URL}/`, external: true },
];

const MAIN_WRAPPER_STYLE =
  'max-width:920px;margin:0 auto;padding:24px;height:100%;overflow-y:auto;box-sizing:border-box;color:#E5E5E7;background:#0A0B0C;font-family:system-ui,sans-serif;line-height:1.6';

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

function formatHumanDuration(seconds) {
  const total = Math.floor(Number(seconds) || 0);
  if (total <= 0) return '';
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}h ${m}m ${s}s`;
  }
  if (m > 0) {
    return `${m} min ${s} sec`;
  }
  return `${s} sec`;
}

export function isCleanScholarSlug(slug) {
  if (!slug || slug === 'unknown') return false;
  const s = String(slug).trim().toLowerCase();
  if (!s || s.length < 2) return false;
  if (s.startsWith('www-') || s.startsWith('www.') || s.startsWith('http')) return false;
  if (/\.(com|net|org|info|pk|io)$/i.test(s) || /-(com|net|org|info|pk)$/.test(s)) return false;
  return true;
}

/**
 * Maps any raw Supabase `category_slug` to a guaranteed HTTP 200 canonical hub path
 * so SSR breadcrumbs never emit broken 404 internal links.
 */
export function mapCategoryToCanonicalPath(rawSlug) {
  const s = cleanText(rawSlug).toLowerCase();
  if (!s) return { path: '/explore', label: 'Islamic Audio' };
  if (s === 'quran' || s === 'quran-tilawat' || s === 'tilawat' || s.includes('quran')) {
    return { path: '/quran', label: 'Quran Recitations' };
  }
  if (
    s === 'bayans' ||
    s === 'bayan' ||
    s === 'bayan-lectures' ||
    s === 'tafsir-dars' ||
    s === 'tafsir' ||
    s === 'tafseer' ||
    s === 'dars' ||
    s === 'lectures' ||
    s === 'seerah' ||
    s === 'fiqh' ||
    s === 'hadith'
  ) {
    return { path: '/bayans', label: 'Bayans & Lectures' };
  }
  if (s === 'nasheeds' || s === 'nasheed' || s === 'vocals-only-nasheed') {
    return { path: '/nasheeds', label: 'Nasheeds' };
  }
  if (s === 'naats' || s === 'naat' || s === 'naat-sharif' || s === 'hamd' || s === 'manqabat') {
    return { path: '/naats', label: 'Naat Sharif' };
  }
  if (s === 'radios' || s === 'radio' || s === 'live' || s === 'live-radio' || s === 'live-radios') {
    return { path: '/radios', label: 'Live Radios' };
  }
  if (s === 'azkar' || s === 'dua' || s === 'duas' || s === 'dua-azkar' || s === 'azkar-dua' || s === 'durood') {
    return { path: '/azkar', label: 'Dua & Azkar' };
  }
  if (s === 'books' || s === 'kutub' || s === 'sunni-kutub') {
    return { path: '/books', label: 'Islamic Books' };
  }
  return { path: '/explore', label: 'Explore Audio' };
}

function buildBreadcrumbSchema(items) {
  return {
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, idx) => ({
      '@type': 'ListItem',
      position: idx + 1,
      name: item.name,
      item: item.url,
    })),
  };
}

function buildSameAs(env) {
  const base = [`${CREATOR_URL}/`, 'https://zainaxes.com/'];
  const extraRaw = env && typeof env.LAWAIH_SAME_AS === 'string' ? env.LAWAIH_SAME_AS : '';
  const extras = extraRaw
    .split(',')
    .map((u) => u.trim())
    .filter((u) => u && !/github\.com/i.test(u));
  return Array.from(new Set([...base, ...extras]));
}

export function buildConnectedEntityGraph(env) {
  const sameAs = buildSameAs(env);
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'Organization',
        '@id': `${SITE_URL}/#organization`,
        name: 'Taffarus',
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
        name: 'Taffarus',
        alternateName: ['Taffarus Web Player', 'Taffarus App'],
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
        name: 'Taffarus',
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
  return `<header><nav aria-label="Primary"><a href="/">Taffarus</a> · <a href="/quran">Quran</a> · <a href="/bayans">Bayans</a> · <a href="/naats">Naats</a> · <a href="/nasheeds">Nasheeds</a> · <a href="/radios">Radios</a> · <a href="/books">Books</a> · <a href="/scholars">Scholars</a></nav></header>`;
}

function renderSsrFooterNav() {
  return `<footer><nav aria-label="Directory"><a href="/explore">Explore</a> · <a href="/azkar">Azkar</a> · <a href="/clips">Clips</a> · <a href="/download">Download App</a> · <a href="/about">About</a> · <a href="/contact">Contact</a> · <a href="/privacy">Privacy</a> · <a href="/terms">Terms</a> · <a href="/dmca">Copyright</a></nav></footer>`;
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
  const req = new Request(`${SITE_URL}/__seo_ssr_v4/${cacheKey}`, { method: 'GET' });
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
    title: 'Quran Recitations — Complete 114 Surahs · Taffarus',
    description:
      'Stream complete 114-Surah Quran recitations with synchronized Mushaf text and Kanz-ul-Iman translation free and ad-free on Taffarus.',
    h1: 'Quran Recitations',
    intro:
      'Listen to complete 114-Surah Murattal and Mujawwad Quran recitations by verified Sunni Qaris with synchronized word-by-word Mushaf text on Taffarus. Every Surah streams free with zero advertisements and offline PWA support.',
    highlights: [
      'Complete 114-Surah recitations by renowned Haramain and international Qaris',
      'Word-by-word synchronized Mushaf with Urdu Kanz-ul-Iman and English translations',
      'Continuous playback, sleep timer, and offline downloads with zero interruptions',
    ],
    filter: 'category_slug=in.(quran,quran-tilawat,tilawat)',
  },
  '/bayans': {
    title: 'Bayans & Lectures — Authentic Islamic Audio · Taffarus',
    description:
      'Stream authentic Ahl-us-Sunnah bayans, tafsir series, seerah discourses, and scholarly lectures ad-free on Taffarus.',
    h1: 'Bayans & Lectures',
    intro:
      'Explore structured Islamic bayans, Quran tafsir series, fiqh lessons, aqeedah courses, and spiritual discourses from verified Ahl-us-Sunnah scholars worldwide. Free and ad-free on Web, Android, and desktop.',
    highlights: [
      'Tafsir, Seerah, Aqeedah, and Fiqh lecture series in Urdu, Arabic, and English',
      'Curated from verified Sunni scholars and established Islamic academies',
      'Resume playback across sessions with chapter bookmarks and offline listening',
    ],
    filter: 'category_slug=in.(bayan,bayans,bayan-lectures,tafsir-dars,dars,tafsir,seerah,fiqh)',
  },
  '/naats': {
    title: 'Naat Sharif & Urdu Kalam — Vocals-Only · Taffarus',
    description:
      'Listen to vocals-only Naat Sharif, Hamd, and Manqabat with Urdu Nastaliq kalam and zero musical instruments on Taffarus.',
    h1: 'Naat Sharif & Vocals-Only Kalam',
    intro:
      'Stream authentic vocals-only Hamd, Naat Sharif, Salaam, and Manqabat recited by verified Naat Khawans in Urdu, Arabic, Punjabi, and English. Strictly instrument-free and completely ad-free.',
    highlights: [
      '100% vocals-only Naat Sharif, Hamd, and Manqabat with zero musical instruments',
      'Synchronized Urdu Nastaliq kalam lyrics where available',
      'Curated classical and contemporary recitations by verified Naat Khawans',
    ],
    filter: 'category_slug=in.(naat,naats,naat-sharif,hamd,manqabat)',
  },
  '/nasheeds': {
    title: 'Vocals-Only Islamic Nasheeds & Qasidah · Taffarus',
    description:
      'Listen to pure vocal Islamic Nasheeds, Qasidah Burdah, and Arabic, Urdu, and English devotional poetry without instruments on Taffarus.',
    h1: 'Vocals-Only Islamic Nasheeds',
    intro:
      'Discover pure vocal Islamic Nasheeds, classical Arabic Qasidah, and spiritual anthems performed without musical instruments. Curated for distraction-free reflection, family listening, and daily remembrance.',
    highlights: [
      'Pure acapella and vocals-only Islamic Nasheeds across Arabic, Urdu, and English',
      'Classical Qasidah Burdah, Prophetic praise, and Ramadan devotional collections',
      'Zero ads, zero background music, and instant streaming in the web player',
    ],
    filter: 'category_slug=in.(nasheed,nasheeds,vocals-only-nasheed,naat,naats)',
  },
  '/radios': {
    title: '24/7 Haramain & Islamic Live Radios · Taffarus',
    description:
      'Listen to 24/7 Makkah Haram, Madinah Tilawat, and verified Ahl-us-Sunnah Quran live audio radio streams free and ad-free on Taffarus.',
    h1: '24/7 Haramain & Islamic Live Radios',
    intro:
      'Tune in continuously to live 24/7 Quran Tilawat from Makkah al-Mukarramah, Madinah al-Munawwarah, and dedicated Ahl-us-Sunnah recitation and lecture channels. Low-latency audio streaming with zero ads.',
    highlights: [
      'Continuous 24/7 Makkah Haram and Madinah live Quran recitation broadcasts',
      'Dedicated Tafsir, Durood Sharif, and soothing Tilawat radio channels',
      'Instant background playback on desktop browsers, mobile PWA, and native apps',
    ],
    isRadios: true,
  },
  '/azkar': {
    title: 'Morning & Evening Dua, Durood & Azkar · Taffarus',
    description:
      'Listen to authentic Prophetic morning and evening Azkar, Masnoon Duas, Ruqyah, and Durood Sharif free and ad-free on Taffarus.',
    h1: 'Morning & Evening Dua & Azkar',
    intro:
      'Strengthen daily remembrance with authentic morning and evening Azkar, Masnoon Duas, Durood Sharif, and Quranic Ruqyah recitations. Stream cleanly without interruptions or pair with the Taffarus Digital Tasbih.',
    highlights: [
      'Morning and evening prophetic Adhkar and daily Masnoon supplications',
      'Authentic Durood Sharif, Istighfar, and Quranic Ruqyah audio recitations',
      'Companion tools for Salah times, Hijri calendar, and Digital Tasbih',
    ],
    filter: 'category_slug=in.(azkar,dua,duas,durood)',
  },
  '/books': {
    title: 'Islamic Books — Classical & Contemporary PDF Library · Taffarus',
    description:
      'Read and save over 10,000 verified classical Islamic books in Arabic, Urdu, and English free in the Taffarus PDF reader.',
    h1: 'Islamic Books Library',
    intro:
      'Read and save classical and contemporary Ahl-us-Sunnah Islamic books across Tafsir, Hadith, Fiqh, Aqeedah, Seerah, and Tasawwuf free on Taffarus. Powered by fast byte-range PDF streaming and offline reading bookmarks.',
    highlights: [
      'Over 10,000 verified classical and contemporary Islamic PDF books',
      'Full library coverage in Arabic, Urdu, English, and Persian',
      'Instant browser PDF reader with page bookmarks and offline caching',
    ],
    isBooks: true,
  },
  '/scholars': {
    title: 'Verified Qaris, Scholars & Naat Khawans · Taffarus',
    description:
      'Browse verified Quran reciters, classical and contemporary Ahl-us-Sunnah scholars, authors, and Naat Khawans on Taffarus.',
    h1: 'Verified Qaris, Scholars & Authors',
    intro:
      'Explore dedicated archive pages for verified Quran reciters (Qaris), Ahl-us-Sunnah scholars, classical Islamic book authors, and vocals-only Naat Khawans published on Taffarus.',
    highlights: [
      'Dedicated profiles linking each scholar to their verified audio recordings and books',
      'International Haramain Qaris, Urdu and English speakers, and classical authors',
      'Direct access to full Surah recitations, lecture series, and downloadable PDFs',
    ],
    isScholars: true,
  },
};

const TOOL_SSR_INFO = {
  '/tools': {
    title: 'Islamic Companion Tools — Salah, Qibla, Tasbih & Hijri · Taffarus',
    description:
      'Access accurate Hanafi and Shafi’i Salah times, Great-Circle Qibla compass, Digital Tasbih counter, and Hijri calendar free on Taffarus.',
    h1: 'Islamic Companion Tools',
    intro:
      'Taffarus includes built-in, privacy-first Islamic utility tools designed for daily worship with zero ads or tracking. All calculations run locally on your device.',
    sections: [
      {
        heading: 'Salah Times Calculator',
        body: 'Compute accurate Fajr, Sunrise, Dhuhr, Asr (Hanafi and Shafi’i), Maghrib, and Isha prayer times for any city worldwide using standard astronomical calculation methods.',
        href: '/tools/salah',
        linkText: 'Open Salah Times',
      },
      {
        heading: 'Qibla Direction Compass',
        body: 'Determine the exact Great-Circle bearing toward the Kaaba in Makkah al-Mukarramah from your location using geolocation and device compass sensors.',
        href: '/tools/qibla',
        linkText: 'Open Qibla Compass',
      },
      {
        heading: 'Digital Tasbih Counter',
        body: 'Track SubhanAllah, Alhamdulillah, Allahu Akbar, Istighfar, and Durood Sharif with customizable targets and local session persistence.',
        href: '/tools/tasbih',
        linkText: 'Open Digital Tasbih',
      },
      {
        heading: 'Hijri Calendar & Islamic Occasions',
        body: 'View the current Hijri date alongside Gregorian equivalents and upcoming blessed Islamic months and nights including Ramadan, Rabi al-Awwal, and Dhul Hijjah.',
        href: '/tools/hijri',
        linkText: 'Open Hijri Calendar',
      },
    ],
  },
  '/tools/salah': {
    title: 'Salah Times & Prayer Schedule (Hanafi & Shafi’i) · Taffarus',
    description:
      'Check accurate daily Fajr, Dhuhr, Asr, Maghrib, and Isha prayer times with Hanafi and Shafi’i juristic settings free and ad-free on Taffarus.',
    h1: 'Salah Times & Daily Prayer Schedule',
    intro:
      'Calculate accurate daily Islamic prayer times for your location including Fajr, Sunrise, Dhuhr, Asr, Maghrib, and Isha. Supports Hanafi and Shafi’i Asr jurisprudence as well as Karachi, MWL, ISNA, Umm al-Qura, and Egyptian calculation conventions.',
    sections: [
      {
        heading: 'Privacy-First Local Calculation',
        body: 'Prayer schedules are computed directly on your device using astronomical coordinates without selling location data or displaying advertisements.',
      },
      {
        heading: 'Related Companion Tools',
        body: 'Pair your daily prayer schedule with the Qibla direction finder, Digital Tasbih, and Hijri calendar.',
        href: '/tools/qibla',
        linkText: 'Find Qibla Direction',
      },
    ],
  },
  '/tools/qibla': {
    title: 'Qibla Compass — Exact Direction to Makkah · Taffarus',
    description:
      'Find the exact Great-Circle Qibla direction toward the Kaaba in Makkah from anywhere in the world free on Taffarus.',
    h1: 'Qibla Direction Compass',
    intro:
      'Find the precise Great-Circle Qibla bearing toward Masjid al-Haram in Makkah al-Mukarramah from any city worldwide. Works smoothly on mobile browsers with magnetometer support and displays numeric compass degrees on desktop.',
    sections: [
      {
        heading: 'Spherical Trigonometry Precision',
        body: 'Calculates the true shortest path across the Earth’s surface to 21.4225° N, 39.8262° E for accurate prayer alignment.',
      },
      {
        heading: 'Pair With Daily Salah Times',
        body: 'Check today’s Fajr through Isha prayer times alongside your Qibla heading.',
        href: '/tools/salah',
        linkText: 'View Salah Times',
      },
    ],
  },
  '/tools/tasbih': {
    title: 'Digital Tasbih Counter — Ad-Free Zikr & Durood · Taffarus',
    description:
      'Count daily Zikr, Tasbih Fatimah, Istighfar, and Durood Sharif with a distraction-free Digital Tasbih counter on Taffarus.',
    h1: 'Digital Tasbih Counter',
    intro:
      'Maintain daily Zikr and Durood Sharif with Taffarus’s calm, distraction-free Digital Tasbih. Choose preset dhikr counts (33, 99, 100, or custom goals), enable optional haptic feedback, and keep progress stored locally on your device.',
    sections: [
      {
        heading: 'Recommended Daily Adhkar',
        body: 'Includes quick presets for SubhanAllah, Alhamdulillah, Allahu Akbar, Astaghfirullah, and Durood Sharif, plus direct links to audio Azkar.',
        href: '/azkar',
        linkText: 'Listen to Audio Azkar',
      },
    ],
  },
  '/tools/hijri': {
    title: 'Hijri Calendar & Islamic Dates · Taffarus',
    description:
      'View today’s Islamic Hijri date, lunar months, and upcoming blessed Islamic occasions free on Taffarus.',
    h1: 'Hijri Calendar & Islamic Occasions',
    intro:
      'Track today’s Hijri date, browse the twelve Islamic lunar months from Muharram to Dhul Hijjah, and stay prepared for Ramadan, Eid al-Fitr, Eid al-Adha, Ashura, and Rabi al-Awwal with curated audio collections.',
    sections: [
      {
        heading: 'Curated Seasonal Audio',
        body: 'Explore Quran recitations, Naat Sharif, and scholarly reminders connected to each blessed month on Taffarus.',
        href: '/quran',
        linkText: 'Listen to Quran Recitations',
      },
    ],
  },
};

export function injectSeoHtml(html, seo) {
  const safeTitle = escapeHtml(seo.title || 'Taffarus');
  const safeDesc = escapeHtml(seo.description || META_DESCRIPTION);
  const safeImage = escapeHtml(seo.ogImage || seo.image || `${SITE_URL}/og-image.png`);
  const safeOgType = escapeHtml(seo.ogType || 'website');
  const canonicalUrl = seo.canonical ? escapeHtml(seo.canonical) : null;

  // Strip any pre-existing canonical, og:url, robots, or base JSON-LD so ZERO duplicate tags can ever occur
  let out = html
    .replace(/<link\s+[^>]*rel=["']canonical["'][^>]*>\s*/gi, '')
    .replace(/<meta\s+[^>]*property=["']og:url["'][^>]*>\s*/gi, '')
    .replace(/<meta\s+[^>]*name=["']robots["'][^>]*>\s*/gi, '');

  if (seo.jsonLd) {
    out = out.replace(
      /<script\s+type=["']application\/ld\+json["'][^>]*id=["']lawaih-base-jsonld["'][^>]*>[\s\S]*?<\/script>\s*/gi,
      ''
    );
  }

  out = out
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(
      /<meta\s+name=["']description["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta name="description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+property=["']og:type["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:type" content="${safeOgType}" />`
    )
    .replace(
      /<meta\s+property=["']og:title["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta\s+property=["']og:description["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+property=["']og:image["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta property="og:image" content="${safeImage}" />`
    )
    .replace(
      /<meta\s+name=["']twitter:title["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta name="twitter:title" content="${safeTitle}" />`
    )
    .replace(
      /<meta\s+name=["']twitter:description["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta name="twitter:description" content="${safeDesc}" />`
    )
    .replace(
      /<meta\s+name=["']twitter:image["']\s+content=["'][^"']*["']\s*\/?>/i,
      `<meta name="twitter:image" content="${safeImage}" />`
    );

  if (safeImage && !safeImage.endsWith('/og-image.png')) {
    out = out
      .replace(/<meta\s+property=["']og:image:width["']\s+content=["'][^"']*["']\s*\/?>\s*/i, '')
      .replace(/<meta\s+property=["']og:image:height["']\s+content=["'][^"']*["']\s*\/?>\s*/i, '');
  }

  const extraTags = [];
  if (canonicalUrl && !seo.noindex) {
    extraTags.push(`<link rel="canonical" href="${canonicalUrl}" />`);
    extraTags.push(`<meta property="og:url" content="${canonicalUrl}" />`);
  }
  extraTags.push(
    seo.noindex
      ? '<meta name="robots" content="noindex, follow" />'
      : '<meta name="robots" content="index, follow" />'
  );
  if (seo.jsonLd) {
    const schemas = Array.isArray(seo.jsonLd) ? seo.jsonLd : [seo.jsonLd];
    for (const schema of schemas) {
      extraTags.push(
        `<script type="application/ld+json">${JSON.stringify(schema)
          .replace(/</g, '\\u003c')
          .replace(/>/g, '\\u003e')
          .replace(/&/g, '\\u0026')}</script>`
      );
    }
  }

  if (extraTags.length > 0) {
    out = out.replace(/<\/head>/i, `    ${extraTags.join('\n    ')}\n  </head>`);
  }

  if (seo.bodyHtml) {
    out = out.replace(/<div\s+id=["']root["']\s*><\/div>/i, `<div id="root">${seo.bodyHtml}</div>`);
  }

  return out;
}

const CREATOR_SSR_PAGES = {
  '/get-started': {
    title: 'Get Started — Taffarus for Creators',
    description:
      'Step-by-step onboarding guide for Qaris, Naat Khawans, Ahl-us-Sunnah scholars, publishers, and archivists publishing on Taffarus.',
    h1: 'Get Started With Taffarus for Creators',
    lead: 'Publish authentic Quran recitations, Ahl-us-Sunnah bayans, vocals-only Naat Sharif, and classical Islamic PDF books permanently with zero ads and full attribution.',
    sections: [
      {
        heading: '1. Create Your Verified Creator Account',
        body: 'Sign in through Taffarus for Creators to request your official scholar or publisher workspace. Once verified, you receive a permanent canonical URL at taffarus.com/scholar/your-name.',
      },
      {
        heading: '2. Prepare High-Quality Audio or PDF Releases',
        body: 'Upload clean MP3, M4A, or WAV audio recordings (without musical instruments) and searchable PDF books. Include accurate titles, language tags, category classification, and optional Nastaliq or Arabic transcripts.',
      },
      {
        heading: '3. Permanent Ad-Free Distribution',
        body: 'Approved uploads are distributed globally across Taffarus Web, Android, iOS, and desktop apps with synced Mushaf/kalam support and zero commercial interruptions.',
      },
    ],
  },
  '/access': {
    title: 'Get Access & Scholar Verification — Taffarus for Creators',
    description:
      'Claim your verified scholar profile on taffarus.com/scholar/your-name and receive the Taffarus Verified badge.',
    h1: 'Creator Access & Scholar Verification',
    lead: 'Taffarus verifies Qaris, Islamic scholars, Naat Khawans, madrasa media teams, and classical Islamic publishers to protect authenticity across the catalog.',
    sections: [
      {
        heading: 'Who Can Apply for Verification',
        body: 'Independent Quran reciters, Ahl-us-Sunnah speakers, vocals-only Naat Khawans, Dar-ul-Ifta academies, and Islamic book publishers holding distribution rights to their recordings or texts.',
      },
      {
        heading: 'What Verification Unlocks',
        body: 'Verified creators receive a dedicated scholar archive page, blue verification badge, direct audio and book submission tools, and transparent listener analytics.',
      },
      {
        heading: 'Direct Onboarding Support',
        body: 'For institutional archives or bulk catalog onboarding, contact ZainAxes at contact@zainaxes.com.',
      },
    ],
  },
  '/publishing': {
    title: 'Publishing Guidelines & Audio/PDF Formats — Taffarus for Creators',
    description:
      'Audio MP3/M4A, PDF book specifications, Ahl-us-Sunnah editorial standards, and rights attribution rules for Taffarus Creators.',
    h1: 'Publishing Guidelines & Technical Specifications',
    lead: 'Every recording and book submitted to Taffarus follows clear doctrinal, editorial, and technical quality standards so listeners experience reliable, respectful Islamic media.',
    sections: [
      {
        heading: 'Audio & Vocal Standards',
        body: 'Submit clear MP3, M4A, or WAV recordings at 128 kbps or higher. All Naat Sharif and Nasheed submissions must be strictly vocals-only with zero musical instruments.',
      },
      {
        heading: 'Islamic PDF Book Standards',
        body: 'Books should be clean, readable PDF files with accurate title, author name, language (Arabic, Urdu, English, or Persian), subject category, and legible cover imagery.',
      },
      {
        heading: 'Rights & Attribution Policy',
        body: 'Creators retain full ownership of their works. Submissions must either be original works, licensed for free distribution, or verified public-domain classical Islamic archives.',
      },
    ],
  },
  '/guide': {
    title: 'Creator Handbook & Kalam Formatting — Taffarus for Creators',
    description:
      'Best practices for Surah syncing, Urdu Nastaliq Naat kalam formatting, metadata hygiene, and cover artwork on Taffarus.',
    h1: 'Taffarus Creator Handbook & Formatting Guide',
    lead: 'Follow this practical handbook to format Quran Tilawat metadata, Urdu Nastaliq Naat kalam, Bayan lecture series, and Islamic PDF books so your releases look clear and rank reliably across Taffarus.',
    sections: [
      {
        heading: 'Metadata & Title Hygiene',
        body: 'Use clear human-readable titles without website URLs, spam keywords, or all-caps strings. For Quran recitations, include the Surah name and number (for example, Surah Al-Mulk 067) so synchronized Mushaf alignment activates automatically.',
      },
      {
        heading: 'Urdu Nastaliq & Arabic Kalam Formatting',
        body: 'Enter Urdu Naat kalam in standard Unicode Nastaliq script with one couplet per line and blank lines between stanzas. Avoid Roman-only or image-only transcripts when Unicode text is available.',
      },
      {
        heading: 'Series Organization & Cover Artwork',
        body: 'Group multi-part Tafsir or Fiqh lectures under a consistent collection title and sequential episode numbering. Provide crisp square cover art (at least 800×800 px) free of watermarks or third-party promotional banners.',
      },
      {
        heading: 'Doctrinal & Copyright Compliance',
        body: 'All audio and books on Taffarus align with mainstream Ahl-us-Sunnah wal-Jama’ah scholarship, remain 100% free and ad-free, and respect creator and publisher rights.',
      },
    ],
  },
  '/support': {
    title: 'Creator Support & FAQ — Taffarus for Creators',
    description:
      'Answers on scholar verification, archive storage, copyright takedowns, and direct creator support from ZainAxes.',
    h1: 'Creator Support & Frequently Asked Questions',
    lead: 'Get help with Taffarus for Creators accounts, profile verification, audio and PDF uploads, catalog corrections, and rights-holder inquiries.',
    sections: [
      {
        heading: 'General Creator Assistance',
        body: 'Email contact@zainaxes.com for account verification, scholar slug updates, metadata corrections, or institutional archive imports.',
      },
      {
        heading: 'Copyright & Content Removal',
        body: 'Rights holders requesting removal or attribution updates can write directly to report@zainaxes.com with the specific Taffarus URL and ownership details for prompt review.',
      },
      {
        heading: 'Zero Ads & Free Hosting',
        body: 'Taffarus never charges creators to publish and never places advertisements before or during Quran recitations, bayans, naats, or books.',
      },
    ],
  },
};

export function buildCreatorRouteSeo(url) {
  const normPath = url.pathname.replace(/\/+$/, '') || '/';
  const page = CREATOR_SSR_PAGES[normPath];
  if (!page) return null;

  const canonical = `${CREATOR_URL}${normPath}`;
  const creatorNav = `<header><nav aria-label="Creator Portal"><a href="/">Taffarus for Creators</a> · <a href="/get-started">Get Started</a> · <a href="/access">Get Access</a> · <a href="/publishing">Publishing</a> · <a href="/guide">Creator Guide</a> · <a href="/support">Support</a> · <a href="${SITE_URL}/">Open Web Player</a></nav></header>`;
  const sectionsHtml = page.sections
    .map((s) => `<section><h2>${escapeHtml(s.heading)}</h2><p>${escapeHtml(s.body)}</p></section>`)
    .join('\n  ');

  return {
    status: 200,
    title: page.title,
    description: page.description,
    canonical,
    ogType: 'website',
    ogImage: `${SITE_URL}/og-image.png`,
    noindex: false,
    jsonLd: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: page.h1,
        description: page.description,
        url: canonical,
        isPartOf: {
          '@type': 'WebSite',
          name: 'Taffarus for Creators',
          url: `${CREATOR_URL}/`,
        },
        publisher: {
          '@type': 'Organization',
          name: 'Taffarus',
          url: `${SITE_URL}/`,
        },
      },
      {
        '@context': 'https://schema.org',
        ...buildBreadcrumbSchema([
          { name: 'Taffarus for Creators', url: `${CREATOR_URL}/` },
          { name: page.h1, url: canonical },
        ]),
      },
    ],
    bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${creatorNav}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus for Creators</a> / ${escapeHtml(page.h1)}</nav>
  <h1>${escapeHtml(page.h1)}</h1>
  <p>${escapeHtml(page.lead)}</p>
  ${sectionsHtml}
  <footer><p>Operated by <a href="${SITE_URL}/about">ZainAxes</a> · <a href="${SITE_URL}/privacy">Privacy Policy</a> · <a href="${SITE_URL}/terms">Terms of Service</a> · <a href="${SITE_URL}/contact">Contact</a></p></footer>
</main>`,
  };
}

export async function buildRouteSeo(url, env, ctx = null) {
  const pathname = url.pathname.replace(/\/+$/, '') || '/';
  const defaultImage = `${SITE_URL}/og-image.png`;
  const navHtml = renderSsrHeaderNav();
  const footerHtml = renderSsrFooterNav();

  // 1) HOMEPAGE: / (and aliases /listen, /player canonicalized to /)
  if (pathname === '/' || pathname === '/listen' || pathname === '/player') {
    const data = await getCachedPayload(
      'home-seo-v4',
      async () => {
        const [tracksRes, recitersRes, booksRes] = await Promise.all([
          fetchSupabase(
            env,
            'public_verified_tracks?select=id,title,category_slug,reciter_name&is_live_stream=is.false&order=is_featured.desc,created_at.desc&limit=15'
          ),
          fetchSupabase(
            env,
            'public_verified_reciters?select=slug,name,monthly_listeners&order=monthly_listeners.desc.nullslast&limit=25'
          ),
          fetchSupabase(
            env,
            'public_verified_books?select=id,title,author_name,language&order=is_featured.desc,created_at.desc&limit=12'
          ),
        ]);
        return {
          tracks: Array.isArray(tracksRes.data) ? tracksRes.data : [],
          scholars: Array.isArray(recitersRes.data) ? recitersRes.data : [],
          books: Array.isArray(booksRes.data) ? booksRes.data : [],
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

    const bookLinks = (data?.books || [])
      .map(
        (b) =>
          `<li><a href="/book/${encodeURIComponent(b.id)}">${escapeHtml(formatReadableTitle(b.title))}</a>${
            b.author_name ? ` — ${escapeHtml(b.author_name)}` : ''
          }</li>`
      )
      .join('');

    return {
      status: 200,
      title: 'Taffarus — The Unified Islamic Knowledge and Media Platform',
      description: META_DESCRIPTION,
      canonical: `${SITE_URL}/`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: buildConnectedEntityGraph(env),
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <h1>Taffarus — Ad-Free Islamic Audio, Quran &amp; Books</h1>
  <p>${escapeHtml(CANONICAL_DESCRIPTION)}</p>
  <section><h2>Top Verified Audio Recordings</h2><ul>${trackLinks}</ul></section>
  <section><h2>Featured Verified Scholars &amp; Qaris</h2><ul>${scholarLinks}</ul></section>
  ${bookLinks ? `<section><h2>Featured Classical Islamic Books</h2><ul>${bookLinks}</ul></section>` : ''}
  ${footerHtml}
</main>`,
    };
  }

  // 2) ENTITY HOME: /about
  if (pathname === '/about') {
    return {
      status: 200,
      title: 'About Taffarus — Founded by Zain Ul Abidin (ZainAxes)',
      description: META_DESCRIPTION,
      canonical: `${SITE_URL}/about`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: [
        buildConnectedEntityGraph(env),
        {
          '@context': 'https://schema.org',
          '@type': 'AboutPage',
          name: 'About Taffarus',
          url: `${SITE_URL}/about`,
          description: CANONICAL_DESCRIPTION,
          mainEntity: { '@id': `${SITE_URL}/#organization` },
        },
      ],
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / About Taffarus</nav>
  <h1>About Taffarus</h1>
  <p>${escapeHtml(CANONICAL_DESCRIPTION)}</p>
  <section>
    <h2>Our Mission &amp; Editorial Principles</h2>
    <p>Taffarus curates verified Ahl-us-Sunnah wal-Jama’ah Quran Tilawat, scholarly Bayans, vocals-only Naat Sharif and Nasheeds without musical instruments, 24/7 Haramain live radios, and over 10,000 classical Islamic PDF books. Everything is 100% free forever with zero advertisements.</p>
  </section>
  <section>
    <h2>Platform Facts</h2>
    <dl>
      <dt>Founded</dt><dd>2026</dd>
      <dt>Founder</dt><dd>Zain Ul Abidin</dd>
      <dt>Parent Organization</dt><dd>ZainAxes</dd>
      <dt>Headquarters</dt><dd>Layyah, Punjab, Pakistan</dd>
      <dt>Platforms</dt><dd>Web PWA, Android, iOS, Windows, macOS, Linux</dd>
      <dt>Official Website</dt><dd><a href="${SITE_URL}/">${SITE_URL}/</a></dd>
      <dt>Creator Portal</dt><dd><a href="${CREATOR_URL}/">${CREATOR_URL}/</a></dd>
    </dl>
  </section>
  ${footerHtml}
</main>`,
    };
  }

  // 2b) CONTACT PAGE: /contact
  if (pathname === '/contact') {
    return {
      status: 200,
      title: 'Contact Taffarus (ZainAxes) — Support & Content Reporting',
      description:
        'Reach the Taffarus and ZainAxes team at contact@zainaxes.com for general inquiries, scholar verification, or report@zainaxes.com for rights and content issues.',
      canonical: `${SITE_URL}/contact`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'ContactPage',
            name: 'Contact Taffarus',
            url: `${SITE_URL}/contact`,
            description:
              'Official contact channels for Taffarus by ZainAxes including general support, creator verification, and copyright reporting.',
            mainEntity: {
              '@type': 'Organization',
              '@id': `${SITE_URL}/#organization`,
              name: 'Taffarus (ZainAxes)',
              email: 'contact@zainaxes.com',
              url: `${SITE_URL}/`,
            },
          },
          buildBreadcrumbSchema([
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: 'Contact', url: `${SITE_URL}/contact` },
          ]),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / Contact</nav>
  <h1>Contact Taffarus &amp; ZainAxes</h1>
  <p>We welcome inquiries from listeners, Qaris, Islamic scholars, publishers, and rights holders worldwide. Taffarus is operated by ZainAxes in Layyah, Punjab, Pakistan.</p>
  <section>
    <h2>Official Contact Channels</h2>
    <dl>
      <dt>General Support &amp; Partnerships</dt><dd><a href="mailto:contact@zainaxes.com">contact@zainaxes.com</a></dd>
      <dt>Copyright, DMCA &amp; Content Removal</dt><dd><a href="mailto:report@zainaxes.com">report@zainaxes.com</a></dd>
      <dt>Scholar &amp; Creator Onboarding</dt><dd><a href="${CREATOR_URL}/access">Taffarus for Creators Verification</a></dd>
      <dt>Organization</dt><dd>ZainAxes — Layyah, Punjab, Pakistan</dd>
    </dl>
  </section>
  <section>
    <h2>How to Report an Audio Track or Book</h2>
    <p>If you are a rights holder or notice inaccurate metadata, broken audio, or a doctrinal concern, please email <a href="mailto:report@zainaxes.com">report@zainaxes.com</a> with the exact Taffarus page URL and a brief description so our moderation team can act promptly.</p>
  </section>
  ${footerHtml}
</main>`,
    };
  }

  // 2c) DMCA / COPYRIGHT PAGE: /dmca
  if (pathname === '/dmca') {
    return {
      status: 200,
      title: 'Copyright, Licensing & Content Removal (DMCA) · Taffarus',
      description:
        'Rights-holder copyright notices, licensing attribution, and content removal procedure for Taffarus via report@zainaxes.com.',
      canonical: `${SITE_URL}/dmca`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebPage',
            name: 'Copyright, Licensing & Removal Policy',
            url: `${SITE_URL}/dmca`,
            description:
              'Procedure for rights holders to submit attribution updates or copyright takedown notices on Taffarus.',
          },
          buildBreadcrumbSchema([
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: 'Copyright & DMCA', url: `${SITE_URL}/dmca` },
          ]),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / Copyright &amp; Removal</nav>
  <h1>Copyright, Licensing &amp; Content Removal</h1>
  <p>Taffarus respects the intellectual property rights of Qaris, Islamic scholars, Naat Khawans, authors, and publishers. All licenses and copyrights belong to their respective owners.</p>
  <section>
    <h2>Submitting a Removal or Attribution Request</h2>
    <p>If you believe any audio recording, book PDF, or artwork linked on Taffarus infringes your copyright or requires updated attribution, send a notice to <a href="mailto:report@zainaxes.com">report@zainaxes.com</a> including:</p>
    <ul>
      <li>Your full name, organization, and contact email</li>
      <li>The exact Taffarus URL(s) of the content in question</li>
      <li>Proof or statement of rights ownership or authorization</li>
    </ul>
    <p>Verified removal requests are processed promptly across our web catalog and sitemaps.</p>
  </section>
  ${footerHtml}
</main>`,
    };
  }

  // 2d) CREATOR GUIDELINES ON MAIN SITE: /creator-guidelines
  if (pathname === '/creator-guidelines') {
    return {
      status: 200,
      title: 'Creator & Submission Guidelines · Taffarus',
      description:
        'Accepted audio and PDF formats, Ahl-us-Sunnah verification standards, metadata rules, and copyright guidelines for Taffarus Creators.',
      canonical: `${SITE_URL}/creator-guidelines`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebPage',
            name: 'Creator & Submission Guidelines',
            url: `${SITE_URL}/creator-guidelines`,
            description:
              'Editorial, technical, and doctrinal submission guidelines for Qaris, scholars, and Islamic book publishers on Taffarus.',
          },
          buildBreadcrumbSchema([
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: 'Creator Guidelines', url: `${SITE_URL}/creator-guidelines` },
          ]),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / Creator Guidelines</nav>
  <h1>Creator &amp; Submission Guidelines</h1>
  <p>Taffarus partners with verified Ahl-us-Sunnah Qaris, scholars, Naat Khawans, and classical Islamic publishers to make authentic audio and books freely accessible without ads.</p>
  <section><h2>Audio &amp; Book Requirements</h2><p>Audio uploads must be clean MP3, M4A, or WAV files without musical instruments. Books must be legible PDF documents with accurate author, language, and category metadata.</p></section>
  <section><h2>Apply via Taffarus for Creators</h2><p>Visit <a href="${CREATOR_URL}/guide">Taffarus for Creators Handbook</a> to start publishing and claim your verified scholar profile.</p></section>
  ${footerHtml}
</main>`,
    };
  }

  // 3) APP DOWNLOAD HUB: /download
  if (pathname === '/download') {
    return {
      status: 200,
      title: 'Download Taffarus App — Web, Android, iOS & Desktop',
      description:
        'Install the Taffarus Web PWA or native apps for Android, iOS, Windows, macOS, and Linux — 100% free and ad-free Islamic audio and books.',
      canonical: `${SITE_URL}/download`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'SoftwareApplication',
            name: 'Taffarus',
            applicationCategory: 'MultimediaApplication',
            operatingSystem: 'Web, Android, iOS, Windows, macOS, Linux',
            url: `${SITE_URL}/`,
            downloadUrl: `${SITE_URL}/download`,
            author: { '@id': `${SITE_URL}/#organization` },
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          },
          buildBreadcrumbSchema([
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: 'Download App', url: `${SITE_URL}/download` },
          ]),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / Download</nav>
  <h1>Download Taffarus App</h1>
  <p>Install the Taffarus Progressive Web App (PWA) directly in your browser on desktop or mobile for offline listening, background Quran playback, and rapid access to over 10,000 classical Islamic books. Native Android, iOS, Windows, macOS, and Linux builds by ZainAxes keep your listening completely ad-free.</p>
  <section>
    <h2>Key App Features</h2>
    <ul>
      <li>Synced word-by-word Quran Mushaf with Kanz-ul-Iman and English translations</li>
      <li>Offline downloads for Surahs, Bayans, vocals-only Naat Sharif, and PDF Kutub</li>
      <li>24/7 Makkah and Madinah live radio streams plus Salah times and Qibla compass</li>
    </ul>
  </section>
  <p><a href="/">Open Taffarus Web Player</a></p>
  ${footerHtml}
</main>`,
    };
  }

  // 3b) ISLAMIC COMPANION TOOLS: /tools, /tools/salah, /tools/qibla, /tools/tasbih, /tools/hijri
  const toolInfo = TOOL_SSR_INFO[pathname];
  if (toolInfo) {
    const sectionsHtml = toolInfo.sections
      .map(
        (s) =>
          `<section><h2>${escapeHtml(s.heading)}</h2><p>${escapeHtml(s.body)}</p>${
            s.href ? `<p><a href="${escapeHtml(s.href)}">${escapeHtml(s.linkText || s.heading)}</a></p>` : ''
          }</section>`
      )
      .join('\n  ');
    const crumbs =
      pathname === '/tools'
        ? [
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: 'Islamic Tools', url: `${SITE_URL}/tools` },
          ]
        : [
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: 'Islamic Tools', url: `${SITE_URL}/tools` },
            { name: toolInfo.h1, url: `${SITE_URL}${pathname}` },
          ];
    return {
      status: 200,
      title: toolInfo.title,
      description: toolInfo.description,
      canonical: `${SITE_URL}${pathname}`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'WebApplication',
            name: toolInfo.h1,
            url: `${SITE_URL}${pathname}`,
            applicationCategory: 'UtilitiesApplication',
            operatingSystem: 'All',
            description: toolInfo.description,
            isAccessibleForFree: true,
            offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
          },
          buildBreadcrumbSchema(crumbs),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / <a href="/tools">Tools</a>${
    pathname === '/tools' ? '' : ` / ${escapeHtml(toolInfo.h1)}`
  }</nav>
  <h1>${escapeHtml(toolInfo.h1)}</h1>
  <p>${escapeHtml(toolInfo.intro)}</p>
  ${sectionsHtml}
  ${footerHtml}
</main>`,
    };
  }

  // 3c) EXPLORE HUBS: /explore, /explore/charts, /explore/new-releases, /explore/moods
  if (
    pathname === '/explore' ||
    pathname === '/explore/charts' ||
    pathname === '/explore/new-releases' ||
    pathname === '/explore/moods' ||
    pathname.startsWith('/explore/moods/')
  ) {
    const isCharts = pathname === '/explore/charts';
    const isNewReleases = pathname === '/explore/new-releases';
    const isMoods = pathname === '/explore/moods' || pathname.startsWith('/explore/moods/');
    const moodSlug = pathname.startsWith('/explore/moods/')
      ? decodeURIComponent(pathname.slice('/explore/moods/'.length)).trim()
      : '';
    const moodLabel = moodSlug ? formatReadableTitle(moodSlug) : 'Spiritual Moods & Occasions';

    const explorePayload = await getCachedPayload(
      `explore-ssr-v4-${pathname.replace(/[^a-z0-9]+/gi, '_')}`,
      async () => {
        const orderParam = isNewReleases
          ? 'created_at.desc'
          : isCharts
          ? 'is_featured.desc,created_at.desc'
          : 'is_featured.desc,created_at.desc';
        const [tracksRes, booksRes] = await Promise.all([
          fetchSupabase(
            env,
            `public_verified_tracks?select=id,title,reciter_name,reciter_slug,category_name&is_live_stream=is.false&order=${orderParam}&limit=20`
          ),
          fetchSupabase(
            env,
            'public_verified_books?select=id,title,author_name,language&order=created_at.desc&limit=10'
          ),
        ]);
        return {
          tracks: Array.isArray(tracksRes.data) ? tracksRes.data : [],
          books: Array.isArray(booksRes.data) ? booksRes.data : [],
        };
      },
      900,
      ctx
    );

    const h1 = isCharts
      ? 'Top Charts — Trending Quran, Naats & Bayans'
      : isNewReleases
      ? 'New Releases — Latest Islamic Audio & Books'
      : isMoods
      ? `${moodLabel} — Curated Islamic Audio`
      : 'Explore Taffarus — Charts, New Releases & Categories';
    const title = isCharts
      ? 'Charts — Top Quran, Naat & Bayan Recordings · Taffarus'
      : isNewReleases
      ? 'New Releases — Latest Audio & Islamic Books · Taffarus'
      : isMoods
      ? `${moodLabel} — Explore · Taffarus`
      : 'Explore — Quran, Bayans, Naats, Charts & Books · Taffarus';
    const description = isCharts
      ? 'Explore top trending Quran recitations, Naat Sharif, Bayans, and verified Sunni scholars on Taffarus — 100% free and ad-free.'
      : isNewReleases
      ? 'Discover the newest verified Quran recitations, scholarly lectures, vocals-only Naats, and classical Islamic PDF books added to Taffarus.'
      : isMoods
      ? `Listen to curated Ahl-us-Sunnah Quran recitations, Naat Sharif, and Bayans for ${moodLabel} free on Taffarus.`
      : 'Browse curated Islamic audio, top listening charts, newly added recordings, and classical PDF books free and ad-free on Taffarus.';

    const trackListHtml = (explorePayload?.tracks || [])
      .map(
        (t) =>
          `<li><a href="/track/${encodeURIComponent(t.id)}">${escapeHtml(t.title)}</a>${
            t.reciter_name ? ` — ${escapeHtml(t.reciter_name)}` : ''
          }${t.category_name ? ` (${escapeHtml(t.category_name)})` : ''}</li>`
      )
      .join('');
    const bookListHtml = (explorePayload?.books || [])
      .map(
        (b) =>
          `<li><a href="/book/${encodeURIComponent(b.id)}">${escapeHtml(formatReadableTitle(b.title))}</a>${
            b.author_name ? ` — ${escapeHtml(b.author_name)}` : ''
          }</li>`
      )
      .join('');

    return {
      status: 200,
      title,
      description,
      canonical: `${SITE_URL}${pathname}`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: h1,
            description,
            url: `${SITE_URL}${pathname}`,
            isPartOf: { '@id': `${SITE_URL}/#website` },
          },
          buildBreadcrumbSchema(
            pathname === '/explore'
              ? [
                  { name: 'Taffarus', url: `${SITE_URL}/` },
                  { name: 'Explore', url: `${SITE_URL}/explore` },
                ]
              : [
                  { name: 'Taffarus', url: `${SITE_URL}/` },
                  { name: 'Explore', url: `${SITE_URL}/explore` },
                  { name: h1, url: `${SITE_URL}${pathname}` },
                ]
          ),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / <a href="/explore">Explore</a>${
    pathname === '/explore' ? '' : ` / ${escapeHtml(h1)}`
  }</nav>
  <h1>${escapeHtml(h1)}</h1>
  <p>${escapeHtml(description)}</p>
  <nav aria-label="Explore sections"><a href="/explore/charts">Top Charts</a> · <a href="/explore/new-releases">New Releases</a> · <a href="/quran">Quran</a> · <a href="/bayans">Bayans</a> · <a href="/naats">Naats</a> · <a href="/nasheeds">Nasheeds</a> · <a href="/radios">Radios</a> · <a href="/books">Books</a></nav>
  ${trackListHtml ? `<section><h2>Featured Verified Recordings</h2><ul>${trackListHtml}</ul></section>` : ''}
  ${bookListHtml ? `<section><h2>Recent Islamic Books</h2><ul>${bookListHtml}</ul></section>` : ''}
  ${footerHtml}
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
        title: 'Recording Not Found · Taffarus',
        description: 'The requested audio recording could not be found on Taffarus.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">${navHtml}<h1>Recording Not Found</h1><p>This audio recording link is invalid or no longer available. <a href="/">Return to Taffarus</a>.</p></main>`,
      };
    }

    const res = await getCachedPayload(
      `track-seo-v4-${trackId}`,
      async () => {
        const r = await fetchSupabase(
          env,
          `public_verified_tracks?select=id,title,reciter_id,category_slug,category_name,duration_sec,reciter_name,reciter_slug,reciter_role,album_or_collection,surah_number,genre_tags,mood_tags,lyrics_or_translation,cover_url,reciter_avatar_url,is_live_stream,created_at&id=eq.${encodeURIComponent(trackId)}&limit=1`
        );
        if (!r.ok) return { error: true };
        const row = r.data?.[0] || null;
        if (!row) return { row: null, related: [] };

        let related = [];
        if (row.reciter_id) {
          const relRes = await fetchSupabase(
            env,
            `public_verified_tracks?select=id,title,duration_sec,category_name&reciter_id=eq.${encodeURIComponent(row.reciter_id)}&id=neq.${encodeURIComponent(row.id)}&is_live_stream=is.false&order=is_featured.desc,created_at.desc&limit=8`
          );
          if (relRes.ok && Array.isArray(relRes.data)) {
            related = relRes.data;
          }
        }
        if (related.length < 4 && row.category_slug) {
          const catRelRes = await fetchSupabase(
            env,
            `public_verified_tracks?select=id,title,reciter_name,duration_sec,category_name&category_slug=eq.${encodeURIComponent(row.category_slug)}&id=neq.${encodeURIComponent(row.id)}&is_live_stream=is.false&order=is_featured.desc,created_at.desc&limit=8`
          );
          if (catRelRes.ok && Array.isArray(catRelRes.data)) {
            const seenIds = new Set(related.map((x) => x.id));
            for (const item of catRelRes.data) {
              if (!seenIds.has(item.id) && related.length < 8) {
                seenIds.add(item.id);
                related.push(item);
              }
            }
          }
        }
        return { row, related };
      },
      1800,
      ctx
    );

    if (res && !res.error && !res.row) {
      return {
        status: 404,
        title: 'Recording Not Found · Taffarus',
        description: 'The requested audio recording could not be found on Taffarus.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">${navHtml}<h1>Recording Not Found</h1><p>The requested recording is no longer in the verified Taffarus archive. <a href="/">Return to Taffarus</a>.</p></main>`,
      };
    }

    const track = res?.row;
    if (!track) return null;

    const canonical = `${SITE_URL}/track/${encodeURIComponent(track.id)}`;
    const trackTitle = formatReadableTitle(track.title) || 'Islamic Audio Recording';
    const creatorName = cleanText(track.reciter_name) || 'Verified Scholar';
    const creatorSlug = cleanText(track.reciter_slug);
    const hasCleanCreator = Boolean(creatorSlug && isCleanScholarSlug(creatorSlug));
    const catHub = mapCategoryToCanonicalPath(track.category_slug);
    const catName = cleanText(track.category_name) || catHub.label;
    const albumName = cleanText(track.album_or_collection);
    const ogImage = pickValidImage(track.cover_url || track.reciter_avatar_url, defaultImage);
    const isoDuration = formatIsoDuration(track.duration_sec);
    const humanDuration = formatHumanDuration(track.duration_sec);
    const surahNum = Number(track.surah_number) > 0 ? Number(track.surah_number) : null;
    const tags = [
      ...(Array.isArray(track.genre_tags) ? track.genre_tags : []),
      ...(Array.isArray(track.mood_tags) ? track.mood_tags : []),
    ]
      .map((x) => cleanText(x))
      .filter(Boolean);
    const uniqueTags = Array.from(new Set(tags)).slice(0, 6);
    const transcriptSnippet = truncateText(track.lyrics_or_translation, 4000);

    const description = truncateText(
      `Listen to "${trackTitle}" by ${creatorName} in ${catName}${
        humanDuration ? ` (${humanDuration})` : ''
      }${albumName ? ` from ${albumName}` : ''} — stream free and ad-free on Taffarus.`
    );

    const detailsRows = [
      `<dt>Title</dt><dd>${escapeHtml(trackTitle)}</dd>`,
      `<dt>Reciter / Scholar</dt><dd>${
        hasCleanCreator
          ? `<a href="/scholar/${encodeURIComponent(creatorSlug)}">${escapeHtml(creatorName)}</a>`
          : escapeHtml(creatorName)
      }</dd>`,
      `<dt>Category</dt><dd><a href="${escapeHtml(catHub.path)}">${escapeHtml(catName)}</a></dd>`,
      albumName ? `<dt>Collection / Series</dt><dd>${escapeHtml(albumName)}</dd>` : '',
      surahNum ? `<dt>Surah Number</dt><dd>Surah ${surahNum}</dd>` : '',
      humanDuration ? `<dt>Duration</dt><dd>${escapeHtml(humanDuration)}</dd>` : '',
      uniqueTags.length > 0 ? `<dt>Topics</dt><dd>${escapeHtml(uniqueTags.join(', '))}</dd>` : '',
      `<dt>Access</dt><dd>Free, ad-free streaming &amp; offline playback on Taffarus</dd>`,
    ]
      .filter(Boolean)
      .join('\n      ');

    const relatedListHtml = (res?.related || [])
      .map(
        (rel) =>
          `<li><a href="/track/${encodeURIComponent(rel.id)}">${escapeHtml(formatReadableTitle(rel.title))}</a>${
            rel.reciter_name ? ` — ${escapeHtml(rel.reciter_name)}` : ''
          }${rel.duration_sec ? ` (${escapeHtml(formatHumanDuration(rel.duration_sec))})` : ''}</li>`
      )
      .join('');

    const artistSchema = {
      '@type': 'Person',
      name: creatorName,
      ...(hasCleanCreator ? { url: `${SITE_URL}/scholar/${encodeURIComponent(creatorSlug)}` } : {}),
    };

    return {
      status: 200,
      title: `${trackTitle} — ${creatorName} · Taffarus`,
      description,
      canonical,
      ogType: 'music.song',
      ogImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'AudioObject',
            name: trackTitle,
            description,
            url: canonical,
            image: ogImage,
            thumbnailUrl: ogImage,
            byArtist: artistSchema,
            creator: artistSchema,
            publisher: { '@id': `${SITE_URL}/#organization` },
            ...(isoDuration ? { duration: isoDuration } : {}),
            ...(albumName ? { isPartOf: { '@type': 'MusicAlbum', name: albumName } } : {}),
            genre: catName,
            isAccessibleForFree: true,
          },
          buildBreadcrumbSchema([
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: catName, url: `${SITE_URL}${catHub.path}` },
            { name: trackTitle, url: canonical },
          ]),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / <a href="${escapeHtml(catHub.path)}">${escapeHtml(catName)}</a> / ${escapeHtml(trackTitle)}</nav>
  <article>
    <h1>${escapeHtml(trackTitle)}</h1>
    <p><strong>${escapeHtml(trackTitle)}</strong> is a verified ${escapeHtml(catName)} audio recording by ${
        hasCleanCreator
          ? `<a href="/scholar/${encodeURIComponent(creatorSlug)}">${escapeHtml(creatorName)}</a>`
          : escapeHtml(creatorName)
      }${albumName ? ` featured in <em>${escapeHtml(albumName)}</em>` : ''}${
        humanDuration ? ` with a runtime of ${escapeHtml(humanDuration)}` : ''
      }. Listen online or save for offline playback free and ad-free in the Taffarus player.</p>
    <section>
      <h2>Recording Details</h2>
      <dl>
      ${detailsRows}
      </dl>
    </section>
    ${
      transcriptSnippet
        ? `<section><h2>Kalam, Transcript &amp; Translation</h2><p>${escapeHtml(transcriptSnippet)}</p></section>`
        : ''
    }
    ${
      relatedListHtml
        ? `<section><h2>More Verified Recordings from ${escapeHtml(creatorName)} &amp; ${escapeHtml(catName)}</h2><ul>${relatedListHtml}</ul></section>`
        : ''
    }
  </article>
  ${footerHtml}
</main>`,
    };
  }

  // 4b) CLIPS DEEP-LINK PAGE: /clips/:clipId or /clips?clip=:clipId (and /lamhat canonicalized to /clips)
  const clipPathMatch = pathname.match(/^\/(?:clips|lamhat)(?:\/([^/]+))?$/);
  if (clipPathMatch) {
    const queryClipId = url.searchParams ? url.searchParams.get('clip') : '';
    const rawClipId = decodeURIComponent(clipPathMatch[1] || queryClipId || '').trim();
    if (rawClipId && UUID_REGEX.test(rawClipId)) {
      const clipRes = await getCachedPayload(
        `clip-seo-v4-${rawClipId}`,
        async () => {
          const r = await fetchSupabase(
            env,
            `public_verified_tracks?select=id,title,category_slug,category_name,duration_sec,reciter_name,reciter_slug,cover_url,reciter_avatar_url,video_poster_url,clip_source,media_type&id=eq.${encodeURIComponent(rawClipId)}&limit=1`
          );
          if (!r.ok) return { error: true };
          return { row: r.data?.[0] || null };
        },
        1800,
        ctx
      );
      const tr = clipRes?.row;
      if (tr) {
        const canonical = `${SITE_URL}/clips/${encodeURIComponent(tr.id)}`;
        const clipTitle = formatReadableTitle(tr.title) || 'Islamic Reflection Clip';
        const creatorName = cleanText(tr.reciter_name) || 'Taffarus';
        const catName = cleanText(tr.category_name) || 'Taffarus Clips';
        const ogImage = pickValidImage(
          tr.video_poster_url || tr.cover_url || tr.reciter_avatar_url,
          defaultImage
        );
        const isoDuration = formatIsoDuration(tr.duration_sec);
        const humanDuration = formatHumanDuration(tr.duration_sec);
        const isNativeVideo = tr.clip_source === 'native_clip' || tr.media_type === 'video';
        const description = truncateText(
          `Watch and listen to "${clipTitle}" by ${creatorName} (${catName}) on Taffarus Clips — free and ad-free.`
        );
        return {
          status: 200,
          title: `${clipTitle} — ${creatorName} · Taffarus Clips`,
          description,
          canonical,
          ogType: isNativeVideo ? 'video.other' : 'music.song',
          ogImage,
          noindex: false,
          jsonLd: {
            '@context': 'https://schema.org',
            '@graph': [
              {
                '@type': isNativeVideo ? 'VideoObject' : 'AudioObject',
                name: clipTitle,
                description,
                url: canonical,
                thumbnailUrl: ogImage,
                image: ogImage,
                ...(isoDuration ? { duration: isoDuration } : {}),
                byArtist: { '@type': 'Person', name: creatorName },
                publisher: { '@id': `${SITE_URL}/#organization` },
                isAccessibleForFree: true,
              },
              buildBreadcrumbSchema([
                { name: 'Taffarus', url: `${SITE_URL}/` },
                { name: 'Clips', url: `${SITE_URL}/clips` },
                { name: clipTitle, url: canonical },
              ]),
            ],
          },
          bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / <a href="/clips">Clips</a> / ${escapeHtml(clipTitle)}</nav>
  <h1>${escapeHtml(clipTitle)}</h1>
  <p>By ${escapeHtml(creatorName)} · ${escapeHtml(catName)}${humanDuration ? ` · ${escapeHtml(humanDuration)}` : ''}</p>
  <p>${escapeHtml(description)}</p>
  <p><a href="/track/${encodeURIComponent(tr.id)}">Open Full Recording Page</a></p>
  ${footerHtml}
</main>`,
        };
      }
    }
    return {
      status: 200,
      title: 'Taffarus Clips — Short Islamic Reflections · Taffarus',
      description:
        'Watch and share vertical 9:16 Quran Tilawat, Naat Sharif, and Bayan reflection clips on Taffarus — free and ad-free.',
      canonical: `${SITE_URL}/clips`,
      ogType: 'website',
      ogImage: defaultImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: 'Taffarus Clips',
            url: `${SITE_URL}/clips`,
            description:
              'Short Quran Tilawat, vocals-only Naat Sharif, and scholarly reflection clips free and ad-free on Taffarus.',
          },
          buildBreadcrumbSchema([
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: 'Clips', url: `${SITE_URL}/clips` },
          ]),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / Clips</nav>
  <h1>Taffarus Clips — Short Islamic Reflections</h1>
  <p>Watch and share vertical 9:16 Quran Tilawat highlights, vocals-only Naat Sharif couplets, and scholarly reminders from verified Ahl-us-Sunnah creators on Taffarus — completely free and ad-free.</p>
  <section><h2>Explore Full Collections</h2><ul><li><a href="/quran">Complete 114-Surah Quran Recitations</a></li><li><a href="/bayans">Full Bayans &amp; Tafsir Series</a></li><li><a href="/naats">Vocals-Only Naat Sharif</a></li></ul></section>
  ${footerHtml}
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
        title: 'Scholar Not Found · Taffarus',
        description: 'The requested scholar could not be found on Taffarus.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">${navHtml}<h1>Scholar Not Found</h1><p><a href="/scholars">Browse Verified Scholars</a></p></main>`,
      };
    }

    const res = await getCachedPayload(
      `scholar-seo-v4-${slug}`,
      async () => {
        let recRes = await fetchSupabase(
          env,
          `public_verified_reciters?select=id,slug,name,bio,avatar_url,role,creator_role,country_code,monthly_listeners_display&slug=eq.${encodeURIComponent(slug)}&limit=1`
        );
        if (recRes.ok && (!recRes.data || recRes.data.length === 0) && UUID_REGEX.test(slug)) {
          recRes = await fetchSupabase(
            env,
            `public_verified_reciters?select=id,slug,name,bio,avatar_url,role,creator_role,country_code,monthly_listeners_display&id=eq.${encodeURIComponent(slug)}&limit=1`
          );
        }
        let scholar = recRes.data?.[0] || null;
        let isAuthor = false;
        if (recRes.ok && !scholar) {
          const authRes = await fetchSupabase(
            env,
            `public_verified_authors?select=id,slug,name,era,bio,avatar_url&slug=eq.${encodeURIComponent(slug)}&limit=1`
          );
          if (!authRes.ok) return { error: true };
          scholar = authRes.data?.[0] || null;
          isAuthor = Boolean(scholar);
        } else if (!recRes.ok) {
          return { error: true };
        }
        if (!scholar) return { scholar: null, tracks: [], books: [] };

        const [tracksRes, booksRes] = await Promise.all([
          !isAuthor
            ? fetchSupabase(
                env,
                `public_verified_tracks?select=id,title,category_slug,category_name,album_or_collection,duration_sec&reciter_id=eq.${encodeURIComponent(scholar.id)}&is_live_stream=is.false&order=is_featured.desc,created_at.desc&limit=30`
              )
            : Promise.resolve({ data: [] }),
          isAuthor
            ? fetchSupabase(
                env,
                `public_verified_books?select=id,title,language,category,page_count&author_id=eq.${encodeURIComponent(scholar.id)}&order=is_featured.desc,created_at.desc&limit=30`
              )
            : fetchSupabase(
                env,
                `public_verified_books?select=id,title,language,category,page_count&author_slug=eq.${encodeURIComponent(scholar.slug || slug)}&order=is_featured.desc,created_at.desc&limit=15`
              ),
        ]);
        return {
          scholar,
          isAuthor,
          tracks: Array.isArray(tracksRes.data) ? tracksRes.data : [],
          books: Array.isArray(booksRes.data) ? booksRes.data : [],
        };
      },
      1800,
      ctx
    );

    if (res && !res.error && !res.scholar) {
      return {
        status: 404,
        title: 'Scholar Not Found · Taffarus',
        description: 'The requested scholar could not be found on Taffarus.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">${navHtml}<h1>Scholar Not Found</h1><p><a href="/scholars">Browse Verified Scholars</a></p></main>`,
      };
    }

    if (!res?.scholar) return null;

    const s = res.scholar;
    const scholarSlug = cleanText(s.slug || s.id);
    const isDirtySlug = !isCleanScholarSlug(scholarSlug);
    const scholarName = cleanText(s.name) || 'Verified Scholar';
    const canonical = isDirtySlug ? null : `${SITE_URL}/scholar/${encodeURIComponent(scholarSlug)}`;
    const ogImage = pickValidImage(s.avatar_url, defaultImage);
    const tracks = Array.isArray(res.tracks) ? res.tracks : [];
    const books = Array.isArray(res.books) ? res.books : [];
    const roleLabel =
      cleanText(s.role || s.creator_role) ||
      (res.isAuthor ? `${cleanText(s.era) || 'Classical'} Islamic Author` : 'Verified Ahl-us-Sunnah Reciter & Scholar');

    const categoriesSet = new Set();
    const collectionsSet = new Set();
    for (const t of tracks) {
      if (t.category_name) categoriesSet.add(cleanText(t.category_name));
      if (t.album_or_collection) collectionsSet.add(cleanText(t.album_or_collection));
    }
    for (const b of books) {
      if (b.category) categoriesSet.add(cleanText(b.category));
    }
    const categoriesList = Array.from(categoriesSet).slice(0, 6);
    const collectionsList = Array.from(collectionsSet).slice(0, 8);

    const bioText = cleanText(s.bio);
    const isGenericBio =
      !bioText ||
      /^official (?:taffarus|lawaih) archive profile for /i.test(bioText) ||
      /^verified contributor of /i.test(bioText);

    const summarySentence =
      tracks.length > 0 && books.length > 0
        ? `Explore ${tracks.length} verified audio recordings and ${books.length} Islamic books by ${scholarName} (${roleLabel})${
            categoriesList.length > 0 ? ` across ${categoriesList.join(', ')}` : ''
          }, free and ad-free on Taffarus.`
        : tracks.length > 0
        ? `Listen to ${tracks.length} verified ${
            categoriesList.length > 0 ? categoriesList.join(', ') : 'Islamic audio'
          } recordings by ${scholarName} (${roleLabel}) free and ad-free on Taffarus.`
        : books.length > 0
        ? `Read ${books.length} verified Islamic PDF books authored by ${scholarName} (${roleLabel})${
            categoriesList.length > 0 ? ` in ${categoriesList.join(', ')}` : ''
          } free and ad-free on Taffarus.`
        : `Official Taffarus archive profile for ${scholarName} (${roleLabel}) featuring verified Ahl-us-Sunnah Islamic media free and ad-free.`;

    const description = truncateText(!isGenericBio ? `${bioText} ${summarySentence}` : summarySentence, 158);

    const trackListHtml = tracks
      .map(
        (t) =>
          `<li><a href="/track/${encodeURIComponent(t.id)}">${escapeHtml(formatReadableTitle(t.title))}</a>${
            t.category_name ? ` · ${escapeHtml(t.category_name)}` : ''
          }${t.duration_sec ? ` (${escapeHtml(formatHumanDuration(t.duration_sec))})` : ''}</li>`
      )
      .join('');

    const bookListHtml = books
      .map(
        (b) =>
          `<li><a href="/book/${encodeURIComponent(b.id)}">${escapeHtml(formatReadableTitle(b.title))}</a>${
            b.language ? ` · ${escapeHtml(b.language)}` : ''
          }${b.category ? ` · ${escapeHtml(b.category)}` : ''}</li>`
      )
      .join('');

    const profileFacts = [
      `<dt>Name</dt><dd>${escapeHtml(scholarName)}</dd>`,
      `<dt>Role</dt><dd>${escapeHtml(roleLabel)}</dd>`,
      s.era ? `<dt>Era</dt><dd>${escapeHtml(s.era)}</dd>` : '',
      categoriesList.length > 0 ? `<dt>Categories</dt><dd>${escapeHtml(categoriesList.join(', '))}</dd>` : '',
      tracks.length > 0 ? `<dt>Featured Audio Recordings</dt><dd>${tracks.length}+ verified tracks</dd>` : '',
      books.length > 0 ? `<dt>Featured Islamic Books</dt><dd>${books.length}+ verified PDF titles</dd>` : '',
      collectionsList.length > 0 ? `<dt>Collections &amp; Series</dt><dd>${escapeHtml(collectionsList.join(' · '))}</dd>` : '',
    ]
      .filter(Boolean)
      .join('\n      ');

    return {
      status: 200,
      title: `${scholarName} — ${categoriesList[0] || 'Recitations, Bayans & Books'} · Taffarus`,
      description,
      canonical,
      ogType: 'profile',
      ogImage,
      noindex: isDirtySlug,
      jsonLd: isDirtySlug
        ? null
        : {
            '@context': 'https://schema.org',
            '@graph': [
              {
                '@type': 'ProfilePage',
                url: canonical,
                name: `${scholarName} — Taffarus Profile`,
                mainEntity: {
                  '@type': 'Person',
                  name: scholarName,
                  url: canonical,
                  image: ogImage,
                  jobTitle: roleLabel,
                  description,
                },
              },
              buildBreadcrumbSchema([
                { name: 'Taffarus', url: `${SITE_URL}/` },
                { name: 'Scholars', url: `${SITE_URL}/scholars` },
                { name: scholarName, url: canonical },
              ]),
            ],
          },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / <a href="/scholars">Scholars</a> / ${escapeHtml(scholarName)}</nav>
  <article>
    <h1>${escapeHtml(scholarName)}</h1>
    <p>${escapeHtml(summarySentence)}</p>
    ${!isGenericBio ? `<p>${escapeHtml(bioText)}</p>` : ''}
    <section>
      <h2>Scholar Profile Overview</h2>
      <dl>
      ${profileFacts}
      </dl>
    </section>
    ${trackListHtml ? `<section><h2>Verified Audio Recordings by ${escapeHtml(scholarName)}</h2><ul>${trackListHtml}</ul></section>` : ''}
    ${bookListHtml ? `<section><h2>Verified Islamic Books by ${escapeHtml(scholarName)}</h2><ul>${bookListHtml}</ul></section>` : ''}
  </article>
  ${footerHtml}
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
        title: 'Book Not Found · Taffarus',
        description: 'The requested book could not be found on Taffarus.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">${navHtml}<h1>Book Not Found</h1><p><a href="/books">Browse Islamic Books</a></p></main>`,
      };
    }

    const res = await getCachedPayload(
      `book-seo-v4-${rawId}`,
      async () => {
        const col = UUID_REGEX.test(rawId) ? 'id' : 'external_id';
        const r = await fetchSupabase(
          env,
          `public_verified_books?select=id,title,native_title,author_id,author_name,author_slug,author_era,category,language,publisher,page_count,file_size_mb,cover_url,description,created_at&${col}=eq.${encodeURIComponent(rawId)}&limit=1`
        );
        if (!r.ok) return { error: true };
        const row = r.data?.[0] || null;
        if (!row) return { row: null, related: [] };

        let related = [];
        if (row.author_id) {
          const authBooks = await fetchSupabase(
            env,
            `public_verified_books?select=id,title,author_name,language,category&author_id=eq.${encodeURIComponent(row.author_id)}&id=neq.${encodeURIComponent(row.id)}&limit=6`
          );
          if (authBooks.ok && Array.isArray(authBooks.data)) {
            related = authBooks.data;
          }
        }
        if (related.length < 6 && row.category) {
          const catBooks = await fetchSupabase(
            env,
            `public_verified_books?select=id,title,author_name,language,category&category=eq.${encodeURIComponent(row.category)}&id=neq.${encodeURIComponent(row.id)}&limit=8`
          );
          if (catBooks.ok && Array.isArray(catBooks.data)) {
            const seenIds = new Set(related.map((x) => x.id));
            for (const item of catBooks.data) {
              if (!seenIds.has(item.id) && related.length < 8) {
                seenIds.add(item.id);
                related.push(item);
              }
            }
          }
        }
        return { row, related };
      },
      1800,
      ctx
    );

    if (res && !res.error && !res.row) {
      return {
        status: 404,
        title: 'Book Not Found · Taffarus',
        description: 'The requested book could not be found on Taffarus.',
        canonical: null,
        ogType: 'website',
        ogImage: defaultImage,
        noindex: true,
        jsonLd: null,
        bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">${navHtml}<h1>Book Not Found</h1><p><a href="/books">Browse Islamic Books</a></p></main>`,
      };
    }

    const b = res?.row;
    if (!b) return null;

    const bookTitle = formatReadableTitle(b.title) || 'Islamic Book';
    const nativeTitle = cleanText(b.native_title);
    const authorName = cleanText(b.author_name) || 'Classical Scholar';
    const authorSlug = cleanText(b.author_slug);
    const hasCleanAuthorSlug = Boolean(authorSlug && isCleanScholarSlug(authorSlug));
    const authorEra = cleanText(b.author_era);
    const language = cleanText(b.language) || 'Islamic';
    const category = cleanText(b.category) || 'Islamic Books';
    const publisher = cleanText(b.publisher);
    const pageCount = Number(b.page_count) > 0 ? Number(b.page_count) : null;
    const fileSizeMb = Number(b.file_size_mb) > 0 ? Number(b.file_size_mb).toFixed(1) : null;
    const ogImage = pickValidImage(b.cover_url, defaultImage);
    const canonical = `${SITE_URL}/book/${encodeURIComponent(b.id)}`;
    const rawDesc = cleanText(b.description);

    const uniqueSummary =
      `Read or download "${bookTitle}"${nativeTitle && nativeTitle !== bookTitle ? ` (${nativeTitle})` : ''} by ${authorName} in ${language} under ${category}${
        pageCount ? ` (${pageCount} pages)` : ''
      }${publisher ? `, published by ${publisher}` : ''}. Available free and ad-free in the Taffarus browser PDF reader with offline bookmarking.`;

    const description = truncateText(rawDesc || uniqueSummary, 158);

    const detailsRows = [
      `<dt>Title</dt><dd>${escapeHtml(bookTitle)}</dd>`,
      nativeTitle && nativeTitle !== bookTitle ? `<dt>Original Script Title</dt><dd>${escapeHtml(nativeTitle)}</dd>` : '',
      `<dt>Author</dt><dd>${
        hasCleanAuthorSlug
          ? `<a href="/scholar/${encodeURIComponent(authorSlug)}">${escapeHtml(authorName)}</a>`
          : escapeHtml(authorName)
      }</dd>`,
      authorEra ? `<dt>Scholarly Era</dt><dd>${escapeHtml(authorEra)}</dd>` : '',
      `<dt>Language</dt><dd>${escapeHtml(language)}</dd>`,
      `<dt>Subject / Category</dt><dd>${escapeHtml(category)}</dd>`,
      publisher ? `<dt>Publisher / Archive</dt><dd>${escapeHtml(publisher)}</dd>` : '',
      pageCount ? `<dt>Pages</dt><dd>${pageCount} pages</dd>` : '',
      fileSizeMb ? `<dt>PDF File Size</dt><dd>${fileSizeMb} MB</dd>` : '',
      `<dt>Reading Format</dt><dd>Free Online PDF Reader &amp; Offline Save on Taffarus</dd>`,
    ]
      .filter(Boolean)
      .join('\n      ');

    const relatedHtml = (res?.related || [])
      .map(
        (rel) =>
          `<li><a href="/book/${encodeURIComponent(rel.id)}">${escapeHtml(formatReadableTitle(rel.title))}</a>${
            rel.author_name ? ` — ${escapeHtml(rel.author_name)}` : ''
          }${rel.language ? ` (${escapeHtml(rel.language)})` : ''}</li>`
      )
      .join('');

    return {
      status: 200,
      title: `${bookTitle} by ${authorName} (${language} PDF) · Taffarus Books`,
      description,
      canonical,
      ogType: 'book',
      ogImage,
      noindex: false,
      jsonLd: {
        '@context': 'https://schema.org',
        '@graph': [
          {
            '@type': 'Book',
            name: bookTitle,
            ...(nativeTitle && nativeTitle !== bookTitle ? { alternateName: nativeTitle } : {}),
            author: {
              '@type': 'Person',
              name: authorName,
              ...(hasCleanAuthorSlug ? { url: `${SITE_URL}/scholar/${encodeURIComponent(authorSlug)}` } : {}),
            },
            inLanguage: language,
            genre: category,
            ...(pageCount ? { numberOfPages: pageCount } : {}),
            ...(publisher ? { publisher: { '@type': 'Organization', name: publisher } } : {}),
            url: canonical,
            image: ogImage,
            description,
            bookFormat: 'https://schema.org/EBook',
            isAccessibleForFree: true,
          },
          buildBreadcrumbSchema([
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: 'Islamic Books', url: `${SITE_URL}/books` },
            { name: bookTitle, url: canonical },
          ]),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / <a href="/books">Islamic Books</a> / ${escapeHtml(bookTitle)}</nav>
  <article>
    <h1>${escapeHtml(bookTitle)}</h1>
    ${nativeTitle && nativeTitle !== bookTitle ? `<p lang="auto">${escapeHtml(nativeTitle)}</p>` : ''}
    <p>${escapeHtml(uniqueSummary)}</p>
    ${rawDesc ? `<section><h2>Book Synopsis</h2><p>${escapeHtml(truncateText(rawDesc, 1500))}</p></section>` : ''}
    <section>
      <h2>Book Details &amp; Bibliographic Metadata</h2>
      <dl>
      ${detailsRows}
      </dl>
    </section>
    ${
      relatedHtml
        ? `<section><h2>Related ${escapeHtml(category)} Books on Taffarus</h2><ul>${relatedHtml}</ul></section>`
        : ''
    }
  </article>
  ${footerHtml}
</main>`,
    };
  }

  // 7) CATEGORY / DIRECTORY HUBS (/quran, /bayans, /naats, /nasheeds, /radios, /azkar, /books, /scholars)
  const catInfo = CATEGORY_SSR_INFO[pathname];
  if (catInfo) {
    const payload = await getCachedPayload(
      `cat-ssr-v4-${pathname.slice(1)}`,
      async () => {
        if (catInfo.isBooks) {
          const r = await fetchSupabase(
            env,
            'public_verified_books?select=id,title,author_name,language,category&order=is_featured.desc,created_at.desc&limit=24'
          );
          return { items: Array.isArray(r.data) ? r.data : [], creators: [] };
        }
        if (catInfo.isScholars) {
          const [recRes, authRes] = await Promise.all([
            fetchSupabase(
              env,
              'public_verified_reciters?select=slug,name,role&order=monthly_listeners.desc.nullslast&limit=30'
            ),
            fetchSupabase(
              env,
              'public_verified_authors?select=slug,name,era&order=created_at.desc&limit=15'
            ),
          ]);
          const seen = new Set();
          const combined = [];
          for (const s of [
            ...(Array.isArray(recRes.data) ? recRes.data : []),
            ...(Array.isArray(authRes.data) ? authRes.data : []),
          ]) {
            if (isCleanScholarSlug(s.slug) && !seen.has(s.slug)) {
              seen.add(s.slug);
              combined.push(s);
            }
          }
          return { items: combined.slice(0, 30), creators: [] };
        }
        if (catInfo.isRadios) {
          const r = await fetchSupabase(
            env,
            'public_verified_tracks?select=id,title,reciter_name,reciter_slug,album_or_collection&or=(is_live_stream.is.true,category_slug.in.(radios,radio,live))&order=is_featured.desc,created_at.desc&limit=24'
          );
          const rows = Array.isArray(r.data) ? r.data : [];
          return { items: rows, creators: [] };
        }
        const r = await fetchSupabase(
          env,
          `public_verified_tracks?select=id,title,reciter_name,reciter_slug,duration_sec&${catInfo.filter}&is_live_stream=is.false&order=is_featured.desc,created_at.desc&limit=24`
        );
        const rows = Array.isArray(r.data) ? r.data : [];
        const creatorMap = new Map();
        for (const t of rows) {
          if (t.reciter_slug && isCleanScholarSlug(t.reciter_slug) && !creatorMap.has(t.reciter_slug)) {
            creatorMap.set(t.reciter_slug, { slug: t.reciter_slug, name: t.reciter_name || t.reciter_slug });
          }
        }
        return { items: rows, creators: Array.from(creatorMap.values()).slice(0, 10) };
      },
      900,
      ctx
    );

    const listHtml = (payload?.items || [])
      .map((item) => {
        if (catInfo.isBooks) {
          return `<li><a href="/book/${encodeURIComponent(item.id)}">${escapeHtml(formatReadableTitle(item.title))}</a>${
            item.author_name ? ` — ${escapeHtml(item.author_name)}` : ''
          }${item.language ? ` (${escapeHtml(item.language)})` : ''}</li>`;
        }
        if (catInfo.isScholars) {
          return `<li><a href="/scholar/${encodeURIComponent(item.slug)}">${escapeHtml(item.name)}</a>${
            item.role || item.era ? ` — ${escapeHtml(item.role || item.era)}` : ''
          }</li>`;
        }
        return `<li><a href="/track/${encodeURIComponent(item.id)}">${escapeHtml(formatReadableTitle(item.title))}</a>${
          item.reciter_name ? ` — ${escapeHtml(item.reciter_name)}` : ''
        }${item.duration_sec ? ` (${escapeHtml(formatHumanDuration(item.duration_sec))})` : ''}</li>`;
      })
      .join('');

    const creatorsHtml = (payload?.creators || [])
      .map(
        (c) => `<li><a href="/scholar/${encodeURIComponent(c.slug)}">${escapeHtml(c.name)}</a></li>`
      )
      .join('');

    const highlightsHtml = Array.isArray(catInfo.highlights)
      ? `<section><h2>Highlights</h2><ul>${catInfo.highlights
          .map((h) => `<li>${escapeHtml(h)}</li>`)
          .join('')}</ul></section>`
      : '';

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
        '@graph': [
          {
            '@type': 'CollectionPage',
            name: catInfo.h1,
            description: catInfo.description,
            url: `${SITE_URL}${pathname}`,
            isPartOf: { '@id': `${SITE_URL}/#website` },
          },
          buildBreadcrumbSchema([
            { name: 'Taffarus', url: `${SITE_URL}/` },
            { name: catInfo.h1, url: `${SITE_URL}${pathname}` },
          ]),
        ],
      },
      bodyHtml: `<main style="${MAIN_WRAPPER_STYLE}">
  ${navHtml}
  <nav aria-label="Breadcrumb"><a href="/">Taffarus Home</a> / ${escapeHtml(catInfo.h1)}</nav>
  <h1>${escapeHtml(catInfo.h1)}</h1>
  <p>${escapeHtml(catInfo.intro)}</p>
  ${highlightsHtml}
  ${listHtml ? `<section><h2>Featured ${escapeHtml(catInfo.h1)}</h2><ul>${listHtml}</ul></section>` : ''}
  ${creatorsHtml ? `<section><h2>Featured Verified Creators</h2><ul>${creatorsHtml}</ul></section>` : ''}
  ${footerHtml}
</main>`,
    };
  }

  return null;
}
