/**
 * Cloudflare Pages Edge Middleware:
 *  - 301 canonical redirects for duplicate legal & category aliases
 *  - Strict Security Headers on HTML responses (CSP, X-Frame-Options, Permissions-Policy, HSTS)
 *  - Hostname-aware Edge SEO + JSON-LD for lawaih.zainaxes.com & creator.lawaih.zainaxes.com
 *  - Real HTTP 404 + noindex (and no canonical) for unknown non-asset paths
 */

import { buildRouteSeo } from './middleware/seoSsr.js';
import { handleCorsPreflight, withCors } from './_cors.js';

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const CANONICAL_REDIRECTS = new Map([
  ['/privacy-policy', '/privacy'],
  ['/terms-and-conditions', '/terms'],
  ['/copyright', '/dmca'],
  ['/license', '/dmca'],
  ['/radio', '/radios'],
  ['/category/radio', '/radios'],
]);

const VALID_CATEGORY_SLUGS = new Set([
  'quran',
  'naats',
  'bayans',
  'books',
  'azkar',
  'nasheeds',
  'radios',
]);

const CREATOR_PUBLIC_META = {
  '/': {
    title: 'Lawaih for Creators — Publish Authentic Ahl-us-Sunnah Audio & Books',
    description:
      'Share Quran Tilawat, Naat Sharif, Bayans, and Islamic PDF Books with listeners worldwide. 100% free, zero ads, verified scholar profiles.',
    breadcrumbs: [{ name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' }],
  },
  '/about-us': {
    title: 'About Lawaih for Creators — ZainAxes',
    description: 'Preserving authentic Ahl-us-Sunnah voices and Islamic Books permanently without ads or paywalls.',
    breadcrumbs: [
      { name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' },
      { name: 'About Us', url: 'https://creator.lawaih.zainaxes.com/about-us' },
    ],
  },
  '/events': {
    title: 'Contributor Halqahs & Gatherings — Lawaih for Creators',
    description: 'Collaborate on structured Mushaf word syncing, Nastaliq kalam, and classical Sunni archive curation.',
    breadcrumbs: [
      { name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' },
      { name: 'Events', url: 'https://creator.lawaih.zainaxes.com/events' },
    ],
  },
  '/legal-notice': {
    title: 'Legal & Publishing Notice — Lawaih for Creators',
    description: 'Creator publishing terms, Ahl-us-Sunnah editorial standards, and copyright notice for Lawaih Creators.',
    breadcrumbs: [
      { name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' },
      { name: 'Legal Notice', url: 'https://creator.lawaih.zainaxes.com/legal-notice' },
    ],
  },
  '/get-started': {
    title: 'Get Started — Lawaih for Creators',
    description:
      'Step-by-step onboarding guide for Qaris, Naat Khawans, Sunni scholars, publishers, and archivists joining Lawaih.',
    breadcrumbs: [
      { name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' },
      { name: 'Get Started', url: 'https://creator.lawaih.zainaxes.com/get-started' },
    ],
  },
  '/access': {
    title: 'Get Access & Verification — Lawaih for Creators',
    description:
      'Claim your verified scholar URL on lawaih.zainaxes.com/scholar/your-name and receive the Verified Blue Tick.',
    breadcrumbs: [
      { name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' },
      { name: 'Get Access', url: 'https://creator.lawaih.zainaxes.com/access' },
    ],
  },
  '/publishing': {
    title: 'Publishing Guidelines & Formats — Lawaih for Creators',
    description:
      'Audio MP3/M4A, PDF Kutub specifications, Ahl-us-Sunnah doctrinal standards, and rights attribution rules.',
    breadcrumbs: [
      { name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' },
      { name: 'Publishing', url: 'https://creator.lawaih.zainaxes.com/publishing' },
    ],
  },
  '/guide': {
    title: 'Creator Handbook & Kalam Formatting — Lawaih for Creators',
    description:
      'Best practices for Surah syncing, Urdu Nastaliq Naat kalam formatting, metadata hygiene, and cover artwork.',
    breadcrumbs: [
      { name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' },
      { name: 'Creator Guide', url: 'https://creator.lawaih.zainaxes.com/guide' },
    ],
  },
  '/support': {
    title: 'Support & FAQ — Lawaih for Creators',
    description:
      'Answers on verification, Internet Archive storage, takedowns, and direct creator support from ZainAxes.',
    breadcrumbs: [
      { name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' },
      { name: 'Support', url: 'https://creator.lawaih.zainaxes.com/support' },
    ],
  },
};

const CREATOR_APP_PREFIXES = ['/login', '/onboarding', '/dashboard', '/upload', '/content', '/profile', '/admin'];

const MAIN_STATIC_META = {
  '/': {
    title: 'Lawaih — Ahl-us-Sunnah Audio, Quran & Kutub',
    description:
      "Free, zero-ads Ahl-us-Sunnah wal-Jama'ah Islamic Audio, Quran Tilawat, Bayans, Naats, and Islamic Books streaming platform.",
  },
  '/listen': {
    title: 'Web Player · Lawaih — Quran, Naat & Islamic Books',
    description:
      "Listen to free, zero-ads Ahl-us-Sunnah Quran Tilawat, Bayans, Naats, and Islamic Books in the Lawaih Web Player.",
  },
  '/player': {
    title: 'Web Player · Lawaih',
    description: 'Stream Quran Tilawat, Naats, Bayans, and Islamic Books.',
  },
  '/explore': {
    title: 'Explore · Lawaih',
    description: 'Browse curated Islamic audio, Quran recitation, and Islamic Books.',
  },
  '/explore/charts': {
    title: 'Charts · Lawaih',
    description: 'Explore top trending Quran recitations, Naat Sharif, Bayans, and scholars on Lawaih.',
  },
  '/explore/new-releases': {
    title: 'New Releases · Lawaih',
    description: 'Listen to newly added Quran Tilawat, Naats, Bayans, and Islamic Books on Lawaih.',
  },
  '/clips': {
    title: 'Clips — Short Islamic Reflections · Lawaih',
    description: 'Discover short Quran Tilawat, Naat, and scholarly reflection clips on Lawaih.',
  },
  '/about-us': {
    title: 'About Lawaih · ZainAxes',
    description: 'Lawaih by ZainAxes — free, ad-free Ahl-us-Sunnah Islamic audio and books.',
  },
  '/events': {
    title: 'Halqah & Gatherings · Lawaih',
    description: 'Join live synchronized Quran and remembrance circles on Lawaih.',
  },
  '/legal-notice': {
    title: 'Legal Notice · Lawaih',
    description: 'Terms, privacy, and content removal notice for Lawaih.',
  },
  '/search': {
    title: 'Search · Lawaih',
    description: 'Search authentic Sunni Quran Tilawat, Naat Sharif, Bayans, scholars, and classical PDF Kutub.',
  },
  '/books': {
    title: 'Books — Classical Islamic PDF Library · Lawaih',
    description: 'Read and save authentic classical Islamic PDF Books offline with byte-range PDF streaming on Lawaih.',
  },
  '/scholars': {
    title: 'Verified Ahl-us-Sunnah Scholars & Reciters · Lawaih',
    description: 'Browse verified Qaris, Naat Khawans, and classical Ahl-us-Sunnah scholars on Lawaih.',
  },
  '/quran': {
    title: 'Quran Tilawat with Synced Mushaf & Kanz-ul-Iman · Lawaih',
    description: 'Listen to Quran Tilawat with word-level Mushaf sync and Kanz-ul-Iman translation, 100% free and ad-free.',
  },
  '/naats': {
    title: 'Naat Sharif & Urdu Kalam · Lawaih',
    description: 'Listen to authentic Sunni Naat Sharif with Urdu Nastaliq kalam, zero instruments, and zero ads.',
  },
  '/bayans': {
    title: 'Sunni Bayans & Islamic Lectures · Lawaih',
    description: 'Stream Ahl-us-Sunnah wal-Jama’ah bayans, tafsir, and scholarly speeches free on Lawaih.',
  },
  '/azkar': {
    title: 'Dua & Azkar · Lawaih',
    description: 'Authentic daily Duas, Durood Shareef, and Azkar recordings free on Lawaih.',
  },
  '/nasheeds': {
    title: 'Halal Nasheeds (Vocal Only) · Lawaih',
    description: 'Vocal-only Islamic Nasheeds and Hamd recordings, 100% ad-free on Lawaih.',
  },
  '/radios': {
    title: '24/7 Haramain & Scholar Live Radios · Lawaih',
    description: 'Continuous live Makkah, Madinah, and Quran Tilawat radio streams on Lawaih.',
  },
  '/library': {
    title: 'Your Library · Lawaih',
    description: 'Your saved playlists, liked recordings, followed scholars, and reading bookmarks.',
  },
  '/offline': {
    title: 'Offline Downloads · Lawaih',
    description: 'Listen to saved recordings and read offline Islamic Books without internet.',
  },
  '/settings': {
    title: 'Settings · Lawaih',
    description: 'Manage Lawaih playback preferences, audio quality, account sync, and offline storage.',
  },
  '/tools': {
    title: 'Islamic Companion Tools · Lawaih',
    description: 'Accurate prayer times, Qibla compass, Digital Tasbih, and Hijri Calendar.',
  },
  '/tools/salah': {
    title: 'Salah Times & Qibla · Lawaih',
    description: 'Accurate Hanafi & Shafi’i daily prayer times and Qibla direction.',
  },
  '/tools/qibla': {
    title: 'Qibla Compass · Lawaih',
    description: 'Exact Great-Circle Qibla direction from anywhere worldwide.',
  },
  '/tools/tasbih': {
    title: 'Digital Tasbih · Lawaih',
    description: 'Distraction-free Zikr and Durood counter on Lawaih.',
  },
  '/tools/hijri': {
    title: 'Hijri Calendar & Islamic Events · Lawaih',
    description: 'Hijri dates and notable Ahl-us-Sunnah Islamic occasions.',
  },
  '/about': {
    title: 'About Lawaih · ZainAxes',
    description: 'Lawaih by ZainAxes (Zain Ul Abidin) — free, ad-free Ahl-us-Sunnah Islamic audio and books.',
  },
  '/privacy': {
    title: 'Privacy Policy · Lawaih',
    description: 'How Lawaih handles user data: zero ads, local device storage, transparent privacy practices.',
  },
  '/terms': {
    title: 'Terms & Conditions · Lawaih',
    description: 'Terms of use for Lawaih. All licenses belong to respective owners.',
  },
  '/dmca': {
    title: 'Copyright, Licensing & Removal · Lawaih',
    description: 'Rights-holder copyright notices and content removal requests via report@zainaxes.com.',
  },
  '/contact': {
    title: 'Contact · Lawaih',
    description: 'Contact ZainAxes at contact@zainaxes.com or report content to report@zainaxes.com.',
  },
  '/download': {
    title: 'Download Lawaih — Android, iOS, Windows, macOS & Linux',
    description:
      'Download Lawaih native desktop and mobile apps for Android, iPhone, iPadOS, Windows, macOS, and Linux.',
  },
  '/import': {
    title: 'Import from Spotify & YouTube · Lawaih',
    description:
      'Migrate your playlists and favorite Sunni Qaris, scholars, and Naat Khawans into Lawaih in 15 seconds — no login required.',
  },
  '/lamhat': {
    title: 'Lamhat — Reflection Clips · Lawaih',
    description: 'Short emotional Quran recitation and scholarly reflection clips on Lawaih.',
  },
  '/blend': {
    title: 'Lawaih Blend — Shared Spiritual Taste Mix',
    description: 'Fuse your favorite Sunni Qaris, scholars, and Naat Khawans into a shared Lawaih Blend.',
  },
  '/halqah': {
    title: 'Lawaih Halqah — Live Synced Listening Room',
    description: 'Join a live synchronized Quran, Bayan, or Naat listening circle on Lawaih.',
  },
  '/recap': {
    title: 'Lawaih Reflection Recap',
    description: 'Explore your listening journey across Quran Tilawat, Bayans, and Naats on Lawaih.',
  },
  '/studio': {
    title: 'Lawaih Creator Studio',
    description: 'Analytics and clip publishing for verified Ahl-us-Sunnah scholars on Lawaih.',
  },
  '/creator-guidelines': {
    title: 'Creator & Submission Guidelines · Lawaih',
    description:
      'Accepted audio and PDF formats, Ahl-us-Sunnah verification standards, metadata rules, and copyright guidelines for Lawaih Creators.',
  },
};

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSecurityHeaders(allowFrameEmbed = false) {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://static.cloudflareinsights.com https://challenges.cloudflare.com",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https://lawaihmedia.zainaxes.com https:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.quran.com https://api.alquran.cloud https://cdn.jsdelivr.net https://everyayah.com https://verses.quran.com https://lawaihmedia.zainaxes.com https://challenges.cloudflare.com https://archive.org https://*.archive.org https://lawaih.zainaxes.com https://creator.lawaih.zainaxes.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.google.com https://geocoding-api.open-meteo.com https://nominatim.openstreetmap.org",
    "worker-src 'self' blob:",
    "frame-src 'self' https://challenges.cloudflare.com",
    allowFrameEmbed ? 'frame-ancestors *' : "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');

  const headers = {
    'Content-Security-Policy': csp,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(self)',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  };
  if (!allowFrameEmbed) {
    headers['X-Frame-Options'] = 'SAMEORIGIN';
  }
  return headers;
}

function isKnownMainPath(normPath) {
  if (MAIN_STATIC_META[normPath]) return true;
  if (
    normPath === '/auth/mobile-return' ||
    normPath === '/profile' ||
    normPath === '/courses' ||
    normPath === '/upload' ||
    normPath === '/tadabbur' ||
    normPath.startsWith('/tadabbur/') ||
    normPath === '/masail' ||
    normPath.startsWith('/masail/') ||
    normPath.startsWith('/explore/') ||
    normPath.startsWith('/release/') ||
    normPath.startsWith('/books/') ||
    normPath.startsWith('/book/') ||
    normPath.startsWith('/scholar/') ||
    normPath.startsWith('/collection/') ||
    normPath.startsWith('/playlist/') ||
    normPath.startsWith('/track/') ||
    normPath.startsWith('/embed/track/') ||
    normPath.startsWith('/category/') ||
    normPath.startsWith('/blend/') ||
    normPath.startsWith('/halqah/') ||
    normPath.startsWith('/recap/') ||
    normPath === '/clips' ||
    normPath.startsWith('/clips/') ||
    normPath === '/upload' ||
    normPath === '/collection' ||
    normPath.startsWith('/u/') ||
    normPath === '/liked' ||
    normPath === '/offline' ||
    normPath === '/creators' ||
    normPath.startsWith('/creators/')
  ) {
    return true;
  }
  return false;
}

function resolvePageMeta(hostname, normPath) {
  const isCreators = hostname.startsWith('creator.') || hostname.startsWith('creators.');

  if (isCreators) {
    const origin = 'https://creator.lawaih.zainaxes.com';
    const pub = CREATOR_PUBLIC_META[normPath];
    if (pub) {
      const canonical = `${origin}${normPath === '/' ? '/' : normPath}`;
      const jsonLd = [
        {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: 'Lawaih for Creators',
          url: origin,
          logo: 'https://lawaih.zainaxes.com/pwa-512x512.png',
          sameAs: ['https://lawaih.zainaxes.com', 'https://zainaxes.com'],
        },
        {
          '@context': 'https://schema.org',
          '@type': 'WebSite',
          name: 'Lawaih for Creators',
          url: origin,
        },
        {
          '@context': 'https://schema.org',
          '@type': 'BreadcrumbList',
          itemListElement: pub.breadcrumbs.map((b, i) => ({
            '@type': 'ListItem',
            position: i + 1,
            name: b.name,
            item: b.url,
          })),
        },
      ];
      return {
        status: 200,
        title: pub.title,
        description: pub.description,
        canonical,
        noindex: false,
        ogImage: 'https://creator.lawaih.zainaxes.com/assets/og-lawaih.png',
        jsonLd,
      };
    }

    if (CREATOR_APP_PREFIXES.some((p) => normPath === p || normPath.startsWith(`${p}/`))) {
      return {
        status: 200,
        title: 'Creator Studio · Lawaih for Creators',
        description: 'Manage your Lawaih scholar profile, audio recordings, and Islamic Books uploads.',
        canonical: null,
        noindex: true,
        ogImage: 'https://creator.lawaih.zainaxes.com/assets/og-lawaih.png',
        jsonLd: null,
      };
    }

    return {
      status: 404,
      title: 'Page Not Found · Lawaih for Creators',
      description: 'The requested page could not be found on Lawaih for Creators.',
      canonical: null,
      noindex: true,
      ogImage: 'https://lawaih.zainaxes.com/og-image.png',
      jsonLd: null,
    };
  }

  const origin = 'https://lawaih.zainaxes.com';
  if (!isKnownMainPath(normPath)) {
    return {
      status: 404,
      title: 'Page Not Found · Lawaih',
      description: 'This page could not be found on Lawaih.',
      canonical: null,
      noindex: true,
      ogImage: `${origin}/og-image.png`,
      jsonLd: null,
    };
  }

  const staticMeta = MAIN_STATIC_META[normPath];
  const noindex =
    normPath === '/offline' ||
    normPath === '/search' ||
    normPath === '/settings' ||
    normPath === '/import' ||
    normPath.startsWith('/creators');
  const title = staticMeta
    ? staticMeta.title
    : normPath.startsWith('/book/')
    ? 'Book Reader · Lawaih Books'
    : normPath.startsWith('/scholar/')
    ? 'Scholar Profile · Lawaih'
    : normPath.startsWith('/track/')
    ? 'Audio Recording · Lawaih'
    : 'Lawaih — Ahl-us-Sunnah Audio, Quran & Books';
  const description = staticMeta
    ? staticMeta.description
    : "Free, zero-ads Ahl-us-Sunnah wal-Jama'ah Islamic Audio, Quran Tilawat, Bayans, Naats, and Islamic Books.";

  return {
    status: 200,
    title,
    description,
    canonical: noindex ? null : `${origin}${normPath === '/' ? '/' : normPath}`,
    noindex,
    ogType: 'website',
    ogImage: `${origin}/og-image.png`,
    jsonLd: null,
  };
}

function cleanSeoText(val) {
  return String(val || '').replace(/\s+/g, ' ').trim();
}

function formatReadableSlugTitle(rawTitle) {
  const s = cleanSeoText(rawTitle);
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

function truncateSeo(text, maxLen = 158) {
  const s = cleanSeoText(text);
  if (!s || s.length <= maxLen) return s;
  return `${s.slice(0, maxLen - 1).trimEnd()}…`;
}

function pickValidSeoImage(url, fallbackUrl) {
  const s = cleanSeoText(url);
  if (!s) return fallbackUrl;
  if (s.startsWith('https://') || s.startsWith('http://')) return s;
  if (s.startsWith('/')) return `https://lawaih.zainaxes.com${s}`;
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

async function querySupabaseEntity(env, restPath) {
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
    if (!res.ok) return { ok: false, rows: [] };
    const data = await res.json();
    return { ok: true, rows: Array.isArray(data) ? data : [] };
  } catch {
    return { ok: false, rows: [] };
  }
}

async function resolveDynamicEntityMeta(env, normPath, origin, ctx) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheReq = new Request(`${origin}/__edge_seo_cache/v2${normPath}`, { method: 'GET' });
  if (cache) {
    try {
      const hit = await cache.match(cacheReq);
      if (hit) {
        return await hit.json();
      }
    } catch {
      // ignore cache errors
    }
  }

  let resolved = null;
  const defaultOgImage = `${origin}/og-image.png`;

  if (normPath.startsWith('/book/')) {
    const rawId = decodeURIComponent(normPath.slice('/book/'.length)).trim();
    if (!rawId) {
      return {
        status: 404,
        title: 'Book Not Found · Lawaih',
        description: 'The requested book could not be found on Lawaih.',
        canonical: null,
        noindex: true,
        ogType: 'website',
        ogImage: defaultOgImage,
        jsonLd: null,
      };
    }
    const filterCol = UUID_REGEX.test(rawId) ? 'id' : 'external_id';
    const { ok, rows } = await querySupabaseEntity(
      env,
      `public_verified_books?select=id,title,author_name,category,language,cover_url,description&${filterCol}=eq.${encodeURIComponent(rawId)}&limit=1`
    );
    if (ok && rows.length === 0) {
      return {
        status: 404,
        title: 'Book Not Found · Lawaih',
        description: 'The requested book could not be found on Lawaih.',
        canonical: null,
        noindex: true,
        ogType: 'website',
        ogImage: defaultOgImage,
        jsonLd: null,
      };
    }
    if (rows[0]) {
      const b = rows[0];
      const bookTitle = formatReadableSlugTitle(b.title) || 'Islamic Book';
      const authorName = cleanSeoText(b.author_name) || 'Classical Scholar';
      const language = cleanSeoText(b.language) || 'Islamic';
      const category = cleanSeoText(b.category) || 'Islamic Books';
      const ogImage = pickValidSeoImage(b.cover_url, defaultOgImage);
      const canonical = `${origin}/book/${encodeURIComponent(b.id)}`;
      const description = truncateSeo(
        `Read or download ${bookTitle} by ${authorName} (${language}, ${category}) free and ad-free on Lawaih.`
      );
      resolved = {
        status: 200,
        title: `${bookTitle} by ${authorName} · Lawaih Books`,
        description,
        canonical,
        noindex: false,
        ogType: 'book',
        ogImage,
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
      };
    }
  } else if (normPath.startsWith('/scholar/')) {
    const rawSlug = decodeURIComponent(normPath.slice('/scholar/'.length)).trim();
    if (!rawSlug) {
      return {
        status: 404,
        title: 'Scholar Not Found · Lawaih',
        description: 'The requested scholar could not be found on Lawaih.',
        canonical: null,
        noindex: true,
        ogType: 'website',
        ogImage: defaultOgImage,
        jsonLd: null,
      };
    }
    let res = await querySupabaseEntity(
      env,
      `public_verified_reciters?select=id,name,slug,role,bio,avatar_url&slug=eq.${encodeURIComponent(rawSlug)}&limit=1`
    );
    if (res.ok && res.rows.length === 0 && UUID_REGEX.test(rawSlug)) {
      res = await querySupabaseEntity(
        env,
        `public_verified_reciters?select=id,name,slug,role,bio,avatar_url&id=eq.${encodeURIComponent(rawSlug)}&limit=1`
      );
    }
    if (res.ok && res.rows.length === 0) {
      const authRes = await querySupabaseEntity(
        env,
        `public_verified_authors?select=id,name,slug,bio,avatar_url&slug=eq.${encodeURIComponent(rawSlug)}&limit=1`
      );
      if (!authRes.ok || authRes.rows.length > 0) {
        res = authRes;
      }
    }
    if (res.ok && res.rows.length === 0) {
      return {
        status: 404,
        title: 'Scholar Not Found · Lawaih',
        description: 'The requested scholar could not be found on Lawaih.',
        canonical: null,
        noindex: true,
        ogType: 'website',
        ogImage: defaultOgImage,
        jsonLd: null,
      };
    }
    if (res.rows[0]) {
      const s = res.rows[0];
      const name = cleanSeoText(s.name) || 'Scholar';
      const slugVal = cleanSeoText(s.slug) || s.id;
      const ogImage = pickValidSeoImage(s.avatar_url, defaultOgImage);
      const canonical = `${origin}/scholar/${encodeURIComponent(slugVal)}`;
      const bioSnippet = truncateSeo(s.bio, 158);
      const description =
        bioSnippet ||
        `Listen to authentic Quran recitations, bayans, and naats by ${name} free and ad-free on Lawaih.`;
      resolved = {
        status: 200,
        title: `${name} — Recitations, Bayans & Naats · Lawaih`,
        description,
        canonical,
        noindex: false,
        ogType: 'profile',
        ogImage,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Person',
          name,
          url: canonical,
          image: ogImage,
          description,
        },
      };
    }
  } else if (normPath.startsWith('/track/') || normPath.startsWith('/clips/') || normPath.startsWith('/lamhat/')) {
    const isClipRoute = normPath.startsWith('/clips/') || normPath.startsWith('/lamhat/');
    const rawId = decodeURIComponent(
      normPath.replace(/^\/(?:track|clips|lamhat)\//, '')
    ).trim();
    if (!rawId || !UUID_REGEX.test(rawId)) {
      return {
        status: isClipRoute ? 200 : 404,
        title: isClipRoute ? 'Clips — Short Islamic Reflections · Lawaih' : 'Recording Not Found · Lawaih',
        description: isClipRoute
          ? 'Discover short Quran Tilawat, Naat, and scholarly reflection clips on Lawaih.'
          : 'The requested audio recording could not be found on Lawaih.',
        canonical: isClipRoute ? `${origin}/clips` : null,
        noindex: !isClipRoute,
        ogType: 'website',
        ogImage: defaultOgImage,
        jsonLd: null,
      };
    }
    let { ok, rows } = await querySupabaseEntity(
      env,
      `public_verified_tracks?select=id,title,reciter_name,category_name,duration_sec,cover_url,reciter_avatar_url,video_poster_url,clip_source,media_type&id=eq.${encodeURIComponent(rawId)}&limit=1`
    );
    if (!ok) {
      ({ ok, rows } = await querySupabaseEntity(
        env,
        `public_verified_tracks?select=id,title,reciter_name,category_name,duration_sec,cover_url,reciter_avatar_url&id=eq.${encodeURIComponent(rawId)}&limit=1`
      ));
    }
    if (ok && rows.length === 0) {
      return {
        status: isClipRoute ? 200 : 404,
        title: isClipRoute ? 'Clips — Short Islamic Reflections · Lawaih' : 'Recording Not Found · Lawaih',
        description: isClipRoute
          ? 'Discover short Quran Tilawat, Naat, and scholarly reflection clips on Lawaih.'
          : 'The requested audio recording could not be found on Lawaih.',
        canonical: isClipRoute ? `${origin}/clips` : null,
        noindex: !isClipRoute,
        ogType: 'website',
        ogImage: defaultOgImage,
        jsonLd: null,
      };
    }
    if (rows[0]) {
      const t = rows[0];
      const trackTitle = cleanSeoText(t.title) || 'Audio Recording';
      const scholarName = cleanSeoText(t.reciter_name) || 'Verified Scholar';
      const ogImage = pickValidSeoImage(t.video_poster_url || t.cover_url || t.reciter_avatar_url, defaultOgImage);
      const canonical = `${origin}/${isClipRoute ? 'clips' : 'track'}/${encodeURIComponent(t.id)}`;
      const isNativeVideo = t.clip_source === 'native_clip' || t.media_type === 'video';
      const description = truncateSeo(
        isClipRoute
          ? `Watch & listen to ${trackTitle} by ${scholarName} on Lawaih Clips — free and ad-free.`
          : `Listen to ${trackTitle} by ${scholarName} free and ad-free on Lawaih.`
      );
      const isoDuration = formatIsoDuration(t.duration_sec);
      resolved = {
        status: 200,
        title: isClipRoute ? `${trackTitle} — ${scholarName} · Lawaih Clips` : `${trackTitle} — ${scholarName} · Lawaih`,
        description,
        canonical,
        noindex: false,
        ogType: isNativeVideo ? 'video.other' : 'music.song',
        ogImage,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': isNativeVideo ? 'VideoObject' : 'AudioObject',
          name: trackTitle,
          byArtist: { '@type': 'Person', name: scholarName },
          creator: { '@type': 'Person', name: scholarName },
          ...(isoDuration ? { duration: isoDuration } : {}),
          url: canonical,
          image: ogImage,
          isAccessibleForFree: true,
        },
      };
    }
  }

  if (resolved && cache) {
    const cacheResp = new Response(JSON.stringify(resolved), {
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, max-age=3600',
      },
    });
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(cache.put(cacheReq, cacheResp));
    } else {
      cache.put(cacheReq, cacheResp).catch(() => {});
    }
  }
  return resolved;
}

function injectMeta(html, meta) {
  let out = html;
  out = out.replace(/<title>[^<]*<\/title>/i, `<title>${escHtml(meta.title)}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escHtml(meta.description)}" />`
  );
  if (meta.ogType) {
    out = out.replace(
      /<meta\s+property="og:type"\s+content="[^"]*"\s*\/?>/i,
      `<meta property="og:type" content="${escHtml(meta.ogType)}" />`
    );
  }
  out = out.replace(
    /<meta\s+property="og:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:title" content="${escHtml(meta.title)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:description" content="${escHtml(meta.description)}" />`
  );
  out = out.replace(
    /<meta\s+property="og:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta property="og:image" content="${escHtml(meta.ogImage)}" />`
  );
  if (meta.ogImage && !meta.ogImage.endsWith('/og-image.png')) {
    out = out
      .replace(/<meta\s+property="og:image:width"\s+content="[^"]*"\s*\/?>\s*/i, '')
      .replace(/<meta\s+property="og:image:height"\s+content="[^"]*"\s*\/?>\s*/i, '');
  }
  out = out.replace(
    /<meta\s+name="twitter:title"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:title" content="${escHtml(meta.title)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:description" content="${escHtml(meta.description)}" />`
  );
  out = out.replace(
    /<meta\s+name="twitter:image"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="twitter:image" content="${escHtml(meta.ogImage)}" />`
  );

  const extraTags = [];
  if (meta.canonical) {
    extraTags.push(`<link rel="canonical" href="${escHtml(meta.canonical)}" />`);
    extraTags.push(`<meta property="og:url" content="${escHtml(meta.canonical)}" />`);
  }
  if (meta.noindex) {
    extraTags.push('<meta name="robots" content="noindex, follow" />');
  }
  if (meta.jsonLd) {
    const schemas = Array.isArray(meta.jsonLd) ? meta.jsonLd : [meta.jsonLd];
    for (const schema of schemas) {
      extraTags.push(
        `<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>`
      );
    }
  }
  if (extraTags.length > 0) {
    out = out.replace('</head>', `    ${extraTags.join('\n    ')}\n  </head>`);
  }
  if (meta.bodyHtml) {
    out = out.replace(/<div id="root"><\/div>/i, `<div id="root">${meta.bodyHtml}</div>`);
  }
  return out;
}

function rewriteWithHtmlRewriter(response, meta, status, headers) {
  const extraTags = [];
  if (meta.canonical) {
    extraTags.push(`<link rel="canonical" href="${escHtml(meta.canonical)}" />`);
    extraTags.push(`<meta property="og:url" content="${escHtml(meta.canonical)}" />`);
  }
  if (meta.noindex) {
    extraTags.push('<meta name="robots" content="noindex, follow" />');
  }
  if (meta.jsonLd) {
    const schemas = Array.isArray(meta.jsonLd) ? meta.jsonLd : [meta.jsonLd];
    for (const schema of schemas) {
      extraTags.push(
        `<script type="application/ld+json">${JSON.stringify(schema).replace(/</g, '\\u003c')}</script>`
      );
    }
  }

  let rewriter = new HTMLRewriter()
    .on('title', {
      element(el) {
        el.setInnerContent(meta.title);
      },
    })
    .on('meta[name="description"]', {
      element(el) {
        el.setAttribute('content', meta.description);
      },
    })
    .on('meta[property="og:title"]', {
      element(el) {
        el.setAttribute('content', meta.title);
      },
    })
    .on('meta[property="og:description"]', {
      element(el) {
        el.setAttribute('content', meta.description);
      },
    })
    .on('meta[property="og:type"]', {
      element(el) {
        el.setAttribute('content', meta.ogType || 'website');
      },
    })
    .on('meta[property="og:image"]', {
      element(el) {
        el.setAttribute('content', meta.ogImage);
      },
    })
    .on('meta[name="twitter:title"]', {
      element(el) {
        el.setAttribute('content', meta.title);
      },
    })
    .on('meta[name="twitter:description"]', {
      element(el) {
        el.setAttribute('content', meta.description);
      },
    })
    .on('meta[name="twitter:image"]', {
      element(el) {
        el.setAttribute('content', meta.ogImage);
      },
    });

  if (extraTags.length > 0) {
    rewriter = rewriter.on('head', {
      element(el) {
        el.append(`\n    ${extraTags.join('\n    ')}\n  `, { html: true });
      },
    });
  }

  if (meta.bodyHtml) {
    rewriter = rewriter.on('div#root', {
      element(el) {
        el.setInnerContent(meta.bodyHtml, { html: true });
      },
    });
  }

  const transformed = rewriter.transform(new Response(response.body, { status, headers }));
  return transformed;
}

function buildMarketingNotFoundResponse(method) {
  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>404 — Page Not Found | Lawaih</title>
  <meta name="robots" content="noindex, follow" />
  <meta name="theme-color" content="#162424" />
  <link rel="icon" type="image/svg+xml" href="/favicon/favicon.svg" />
  <link rel="stylesheet" href="/marketing/assets/marketing.css" />
</head>
<body>
  <main class="page-hero" style="min-height: calc(100vh - 72px); display: flex; align-items: center;">
    <div class="container container--narrow">
      <p class="eyebrow">HTTP 404</p>
      <h1 class="page-hero__title">Page not found</h1>
      <p class="page-hero__lead" style="margin-bottom: 28px;">The page you requested does not exist on Lawaih. Visit the homepage, open the ad-free Web Player, or sign in to Creator Studio.</p>
      <div class="hero__actions">
        <a class="btn btn--primary" href="https://creator.lawaih.zainaxes.com/">Back to Home</a>
        <a class="btn btn--secondary" href="https://lawaih.zainaxes.com/">Open Web Player</a>
        <a class="btn btn--ghost" href="https://creator.lawaih.zainaxes.com/dashboard">Creator Studio</a>
      </div>
    </div>
  </main>
</body>
</html>`;
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, follow',
    ...buildSecurityHeaders(),
  };
  return new Response(method === 'HEAD' ? null : html, { status: 404, headers });
}

const CREATOR_EXACT_REDIRECTS = new Map([
  ['/privacy', 'https://lawaih.zainaxes.com/privacy'],
  ['/privacy-policy', 'https://lawaih.zainaxes.com/privacy'],
  ['/terms', 'https://lawaih.zainaxes.com/terms'],
  ['/terms-and-conditions', 'https://lawaih.zainaxes.com/terms'],
  ['/dmca', 'https://lawaih.zainaxes.com/dmca'],
  ['/copyright', 'https://lawaih.zainaxes.com/dmca'],
  ['/license', 'https://lawaih.zainaxes.com/dmca'],
  ['/events', 'https://creator.lawaih.zainaxes.com/marketing/events/'],
  ['/events/index.html', 'https://creator.lawaih.zainaxes.com/marketing/events/'],
  ['/listen', 'https://creator.lawaih.zainaxes.com/marketing/events/'],
  ['/about-us', 'https://creator.lawaih.zainaxes.com/marketing/about-us/'],
  ['/about-us/index.html', 'https://creator.lawaih.zainaxes.com/marketing/about-us/'],
  ['/legal-notice', 'https://creator.lawaih.zainaxes.com/marketing/legal-notice/'],
  ['/legal-notice/index.html', 'https://creator.lawaih.zainaxes.com/marketing/legal-notice/'],
  ['/index.html', 'https://creator.lawaih.zainaxes.com/'],
  ['/marketing', 'https://creator.lawaih.zainaxes.com/'],
]);

const VALID_MARKETING_PAGES = new Set([
  '/marketing/events/',
  '/marketing/about-us/',
  '/marketing/legal-notice/',
]);

export async function onRequest(context) {
  const { request, next, env } = context;
  const url = new URL(request.url);
  const hostname = url.hostname.toLowerCase();
  const isCreatorHost = hostname === 'creator.lawaih.zainaxes.com';

  // 0. Redirect legacy creators.lawaih.zainaxes.com -> creator.lawaih.zainaxes.com
  if (hostname === 'creators.lawaih.zainaxes.com') {
    return Response.redirect(`https://creator.lawaih.zainaxes.com${url.pathname}${url.search}`, 301);
  }

  // 0b. Marketing site helper endpoints
  if (url.pathname === '/api/cookie-consent') {
    return new Response(JSON.stringify({ success: true }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (url.pathname === '/api/noop') {
    return new Response(JSON.stringify({ ok: true }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const normPath = url.pathname.replace(/\/+$/, '') || '/';

  // 0c. Serve static marketing wp-content & wp-includes assets directly via Cloudflare Pages CDN
  if (
    url.pathname.startsWith('/wp-content/') ||
    url.pathname.startsWith('/wp-includes/') ||
    url.pathname.startsWith('/marketing/wp-content/') ||
    url.pathname.startsWith('/marketing/wp-includes/')
  ) {
    const assetRes = await next();
    const assetCt = (assetRes.headers.get('content-type') || '').toLowerCase();
    if (assetRes.status === 404 || assetCt.includes('text/html')) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    return assetRes;
  }

  // 0d. Permanent 301 redirect for legacy /marketing/listen -> /marketing/events/
  if (normPath === '/marketing/listen') {
    return Response.redirect(`https://creator.lawaih.zainaxes.com/marketing/events/${url.search}`, 301);
  }

  // 0e. Creator marketing canonical redirects & static serving on creator.lawaih.zainaxes.com
  // Never intercept OAuth callbacks (?code=... or ?error=...)
  if (
    isCreatorHost &&
    (request.method === 'GET' || request.method === 'HEAD') &&
    !url.searchParams.has('code') &&
    !url.searchParams.has('error')
  ) {
    if (CREATOR_EXACT_REDIRECTS.has(normPath)) {
      return Response.redirect(CREATOR_EXACT_REDIRECTS.get(normPath), 301);
    }

    // Enforce trailing slash on canonical /marketing/* subpages
    if (
      url.pathname === '/marketing/events' ||
      url.pathname === '/marketing/about-us' ||
      url.pathname === '/marketing/legal-notice'
    ) {
      return Response.redirect(`${url.origin}${url.pathname}/${url.search}`, 301);
    }

    // Serve canonical marketing home page on /
    if (url.pathname === '/') {
      const assetUrl = new URL('/marketing/', url.origin);
      const res = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
      const headers = new Headers(res.headers);
      Object.entries(buildSecurityHeaders()).forEach(([k, v]) => headers.set(k, v));
      headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
      return new Response(request.method === 'HEAD' ? null : res.body, {
        status: res.status,
        headers,
      });
    }
  }

  // 0f. Validate all /marketing/* routes strictly (valid pages, clean assets, or real HTTP 404)
  if (url.pathname === '/marketing' || url.pathname === '/marketing/' || url.pathname.startsWith('/marketing/')) {
    if (url.pathname === '/marketing/events/index.html') {
      return Response.redirect(`https://creator.lawaih.zainaxes.com/marketing/events/${url.search}`, 301);
    }
    if (url.pathname === '/marketing/about-us/index.html') {
      return Response.redirect(`https://creator.lawaih.zainaxes.com/marketing/about-us/${url.search}`, 301);
    }
    if (url.pathname === '/marketing/legal-notice/index.html') {
      return Response.redirect(`https://creator.lawaih.zainaxes.com/marketing/legal-notice/${url.search}`, 301);
    }
    if (url.pathname === '/marketing/events' || url.pathname === '/marketing/about-us' || url.pathname === '/marketing/legal-notice') {
      return Response.redirect(`https://creator.lawaih.zainaxes.com${url.pathname}/${url.search}`, 301);
    }
    if (url.pathname === '/marketing' || url.pathname === '/marketing/' || url.pathname === '/marketing/index.html') {
      return Response.redirect('https://creator.lawaih.zainaxes.com/', 301);
    }
    if (VALID_MARKETING_PAGES.has(url.pathname)) {
      const res = await next();
      const headers = new Headers(res.headers);
      Object.entries(buildSecurityHeaders()).forEach(([k, v]) => headers.set(k, v));
      headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
      return new Response(request.method === 'HEAD' ? null : res.body, {
        status: res.status,
        headers,
      });
    }
    if (url.pathname.startsWith('/marketing/assets/')) {
      const assetRes = await env.ASSETS.fetch(request);
      const assetCt = (assetRes.headers.get('content-type') || '').toLowerCase();
      if (!assetRes.ok || assetCt.includes('text/html')) {
        return buildMarketingNotFoundResponse(request.method);
      }
      return assetRes;
    }
    return buildMarketingNotFoundResponse(request.method);
  }

  // 1. Central CORS & strict JSON-only guard for /api/* + .well-known deep links
  if (normPath === '/api' || normPath.startsWith('/api/')) {
    if (request.method === 'OPTIONS') {
      return handleCorsPreflight(request);
    }
    try {
      const apiRes = await next();
      const apiCt = (apiRes.headers.get('content-type') || '').toLowerCase();
      if (apiCt.includes('text/html')) {
        return withCors(
          request,
          new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
            status: 404,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            },
          })
        );
      }
      return withCors(request, apiRes);
    } catch {
      return withCors(
        request,
        new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
          status: 500,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
          },
        })
      );
    }
  }

  if (normPath === '/.well-known/apple-app-site-association' || normPath === '/.well-known/assetlinks.json') {
    const wkRes = await env.ASSETS.fetch(new Request(new URL(normPath, url.origin).toString(), request));
    const wkCt = (wkRes.headers.get('content-type') || '').toLowerCase();
    if (!wkRes.ok || wkCt.includes('text/html')) {
      return new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
        status: 404,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const headers = new Headers(wkRes.headers);
    headers.set('Content-Type', 'application/json; charset=utf-8');
    headers.set('Cache-Control', 'public, max-age=3600');
    headers.set('X-Content-Type-Options', 'nosniff');
    return new Response(request.method === 'HEAD' ? null : wkRes.body, {
      status: 200,
      headers,
    });
  }

  if (
    normPath === '/robots.txt' ||
    normPath === '/llms.txt' ||
    normPath === '/sitemap.xml' ||
    normPath === '/sitemap-index.xml' ||
    normPath === '/rss/podcast.xml' ||
    normPath.startsWith('/sitemaps/') ||
    /\.(js|css|json|png|jpg|jpeg|webp|svg|ico|ttf|woff2?|map|txt|xml|webmanifest)$/i.test(normPath)
  ) {
    const assetRes = await next();
    const assetCt = (assetRes.headers.get('content-type') || '').toLowerCase();
    if (assetRes.status === 404 || assetCt.includes('text/html')) {
      return new Response('Not Found', {
        status: 404,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Robots-Tag': 'noindex, follow',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    return assetRes;
  }

  // 2. 301 Canonical Alias Redirects
  if (CANONICAL_REDIRECTS.has(normPath)) {
    const dest = new URL(CANONICAL_REDIRECTS.get(normPath), url.origin);
    return Response.redirect(dest.toString(), 301);
  }
  if (normPath.startsWith('/category/')) {
    const slug = normPath.slice('/category/'.length).toLowerCase();
    if (VALID_CATEGORY_SLUGS.has(slug)) {
      const dest = new URL(`/${slug}`, url.origin);
      return Response.redirect(dest.toString(), 301);
    }
  }

  const response = await next();
  const contentType = (response.headers.get('content-type') || '').toLowerCase();
  if (!contentType.includes('text/html')) {
    return response;
  }

  const lowerHost = url.hostname.toLowerCase();
  const isCreatorSub = lowerHost.startsWith('creator.') || lowerHost.startsWith('creators.');
  let meta = resolvePageMeta(lowerHost, normPath);
  if (!isCreatorSub) {
    const ssrSeo = await buildRouteSeo(url, env, context);
    if (ssrSeo) {
      meta = ssrSeo;
    } else if (
      normPath.startsWith('/book/') ||
      normPath.startsWith('/scholar/') ||
      normPath.startsWith('/track/') ||
      normPath.startsWith('/clips/') ||
      normPath.startsWith('/lamhat/')
    ) {
      const entityMeta = await resolveDynamicEntityMeta(
        env,
        normPath,
        'https://lawaih.zainaxes.com',
        context
      );
      if (entityMeta) {
        meta = entityMeta;
      }
    }
  }

  const headers = new Headers(response.headers);
  // Strip overly broad wildcard CORS on HTML documents
  headers.delete('access-control-allow-origin');
  const isEmbedRoute = !isCreatorSub && normPath.startsWith('/embed/');
  if (isEmbedRoute) {
    headers.delete('x-frame-options');
  }
  Object.entries(buildSecurityHeaders(isEmbedRoute)).forEach(([k, v]) => headers.set(k, v));
  headers.set('Cache-Control', meta.status === 404 ? 'no-store' : 'public, max-age=0, must-revalidate');

  if (request.method === 'HEAD') {
    return new Response(null, { status: meta.status, headers });
  }

  if (typeof HTMLRewriter !== 'undefined') {
    return rewriteWithHtmlRewriter(response, meta, meta.status, headers);
  }

  const html = await response.text();
  const enriched = injectMeta(html, meta);
  return new Response(enriched, {
    status: meta.status,
    headers,
  });
}
