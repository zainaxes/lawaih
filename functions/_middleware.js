/**
 * Cloudflare Pages Edge Middleware:
 *  - 301 canonical redirects for duplicate legal & category aliases
 *  - Strict Security Headers on HTML responses (CSP, X-Frame-Options, Permissions-Policy, HSTS)
 *  - Hostname-aware Edge SEO + JSON-LD for lawaih.zainaxes.com & creator.lawaih.zainaxes.com
 *  - Real HTTP 404 + noindex (and no canonical) for unknown non-asset paths
 */

const CANONICAL_REDIRECTS = new Map([
  ['/privacy-policy', '/privacy'],
  ['/terms-and-conditions', '/terms'],
  ['/copyright', '/dmca'],
  ['/license', '/dmca'],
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
    title: 'Lawaih for Creators — Publish Authentic Ahl-us-Sunnah Audio & Kutub',
    description:
      'Share Quran Tilawat, Naat Sharif, Bayans, and classical Sunni PDF Kutub with listeners worldwide. 100% free, zero ads, verified scholar profiles.',
    breadcrumbs: [{ name: 'Lawaih for Creators', url: 'https://creator.lawaih.zainaxes.com/' }],
  },
  '/about-us': {
    title: 'About Lawaih for Creators — ZainAxes',
    description: 'Preserving authentic Ahl-us-Sunnah voices and classical Sunni Kutub permanently without ads or paywalls.',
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
      "Free, zero-ads Ahl-us-Sunnah wal-Jama'ah Islamic Audio, Quran Tilawat, Bayans, Naats, and Classical Sunni Kutub streaming platform.",
  },
  '/listen': {
    title: 'Web Player · Lawaih — Quran, Naat & Sunni Kutub',
    description:
      "Listen to free, zero-ads Ahl-us-Sunnah Quran Tilawat, Bayans, Naats, and Classical Sunni Kutub in the Lawaih Web Player.",
  },
  '/player': {
    title: 'Web Player · Lawaih',
    description: 'Stream Quran Tilawat, Naats, Bayans, and Classical Sunni Kutub.',
  },
  '/explore': {
    title: 'Explore · Lawaih',
    description: 'Browse curated Islamic audio, Quran recitation, and classical Sunni Kutub.',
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
    title: 'Sunni Kutub — Classical Islamic PDF Library · Lawaih',
    description: 'Read and save authentic classical Sunni PDF books offline with byte-range PDF streaming on Lawaih.',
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
    description: 'Listen to saved recordings and read offline Sunni Kutub without internet.',
  },
  '/settings': {
    title: 'Settings · Lawaih',
    description: 'Manage Lawaih playback preferences, audio quality, account sync, and offline storage.',
  },
  '/tools/salah': {
    title: 'Salah Times & Qibla · Lawaih',
    description: 'Accurate Hanafi & Shafi’i daily prayer times and Qibla direction.',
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
};

function escHtml(s) {
  return String(s || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSecurityHeaders() {
  const csp = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://static.cloudflareinsights.com https://challenges.cloudflare.com https://unpkg.com https://cdn.jsdelivr.net",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob: https:",
    "media-src 'self' blob: https: http:",
    "connect-src 'self' https://*.supabase.co wss://*.supabase.co https://api.quran.com https://api.alquran.cloud https://lrclib.net https://formsubmit.co https://challenges.cloudflare.com https://archive.org https://*.archive.org https://lawaih.zainaxes.com https://creator.lawaih.zainaxes.com https://api.github.com https://unpkg.com https://cdn.jsdelivr.net https://www.google-analytics.com https://www.google.com",
    "worker-src 'self' blob: https://unpkg.com https://cdn.jsdelivr.net",
    "frame-src 'self' https://challenges.cloudflare.com",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "base-uri 'self'",
  ].join('; ');

  return {
    'Content-Security-Policy': csp,
    'X-Frame-Options': 'SAMEORIGIN',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(self)',
    'Strict-Transport-Security': 'max-age=31536000; includeSubDomains; preload',
  };
}

function isKnownMainPath(normPath) {
  if (MAIN_STATIC_META[normPath]) return true;
  if (
    normPath.startsWith('/explore/') ||
    normPath.startsWith('/release/') ||
    normPath.startsWith('/books/') ||
    normPath.startsWith('/book/') ||
    normPath.startsWith('/scholar/') ||
    normPath.startsWith('/collection/') ||
    normPath.startsWith('/playlist/') ||
    normPath.startsWith('/track/') ||
    normPath.startsWith('/category/') ||
    normPath.startsWith('/blend/') ||
    normPath.startsWith('/halqah/') ||
    normPath.startsWith('/recap/') ||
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
        description: 'Manage your Lawaih scholar profile, audio recordings, and Sunni Kutub uploads.',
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
    ? 'Sunni Kutub Reader · Lawaih'
    : normPath.startsWith('/scholar/')
    ? 'Scholar Profile · Lawaih'
    : normPath.startsWith('/track/')
    ? 'Audio Recording · Lawaih'
    : 'Lawaih — Ahl-us-Sunnah Audio, Quran & Kutub';
  const description = staticMeta
    ? staticMeta.description
    : "Free, zero-ads Ahl-us-Sunnah wal-Jama'ah Islamic Audio, Quran Tilawat, Bayans, Naats, and Classical Sunni Kutub.";

  return {
    status: 200,
    title,
    description,
    canonical: noindex ? null : `${origin}${normPath === '/' ? '/' : normPath}`,
    noindex,
    ogImage: `${origin}/og-image.png`,
    jsonLd: null,
  };
}

function injectMeta(html, meta) {
  let out = html;
  out = out.replace(/<title>[^<]*<\/title>/i, `<title>${escHtml(meta.title)}</title>`);
  out = out.replace(
    /<meta\s+name="description"\s+content="[^"]*"\s*\/?>/i,
    `<meta name="description" content="${escHtml(meta.description)}" />`
  );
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
    extraTags.push(
      `<script type="application/ld+json">${JSON.stringify(meta.jsonLd).replace(/</g, '\\u003c')}</script>`
    );
  }
  if (extraTags.length > 0) {
    out = out.replace('</head>', `    ${extraTags.join('\n    ')}\n  </head>`);
  }
  return out;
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
  ['/events', 'https://creator.lawaih.zainaxes.com/marketing/listen/'],
  ['/marketing/events', 'https://creator.lawaih.zainaxes.com/marketing/listen/'],
  ['/listen', 'https://creator.lawaih.zainaxes.com/marketing/listen/'],
  ['/about-us', 'https://creator.lawaih.zainaxes.com/marketing/about-us/'],
  ['/legal-notice', 'https://creator.lawaih.zainaxes.com/marketing/legal-notice/'],
  ['/marketing', 'https://creator.lawaih.zainaxes.com/'],
]);

const VALID_MARKETING_PAGES = new Map([
  ['/marketing/listen/', '/marketing/listen/index.html'],
  ['/marketing/about-us/', '/marketing/about-us/index.html'],
  ['/marketing/legal-notice/', '/marketing/legal-notice/index.html'],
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

  // 0c. Purge legacy WordPress asset paths with real HTTP 404 (zero soft-404s)
  if (
    url.pathname.startsWith('/wp-content/') ||
    url.pathname.startsWith('/wp-includes/') ||
    url.pathname.startsWith('/marketing/wp-content/') ||
    url.pathname.startsWith('/marketing/wp-includes/')
  ) {
    return buildMarketingNotFoundResponse(request.method);
  }

  // 0d. Permanent 301 redirects for /marketing/events -> /marketing/listen/ (any host)
  if (normPath === '/marketing/events') {
    return Response.redirect(`https://creator.lawaih.zainaxes.com/marketing/listen/${url.search}`, 301);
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
      url.pathname === '/marketing/listen' ||
      url.pathname === '/marketing/about-us' ||
      url.pathname === '/marketing/legal-notice'
    ) {
      return Response.redirect(`${url.origin}${url.pathname}/${url.search}`, 301);
    }

    // Serve canonical marketing home page on /
    if (url.pathname === '/') {
      const assetUrl = new URL('/marketing/index.html', url.origin);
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
    if (url.pathname === '/marketing/listen' || url.pathname === '/marketing/about-us' || url.pathname === '/marketing/legal-notice') {
      return Response.redirect(`https://creator.lawaih.zainaxes.com${url.pathname}/${url.search}`, 301);
    }
    if (url.pathname === '/marketing' || url.pathname === '/marketing/') {
      return Response.redirect('https://creator.lawaih.zainaxes.com/', 301);
    }
    if (VALID_MARKETING_PAGES.has(url.pathname)) {
      const assetUrl = new URL(VALID_MARKETING_PAGES.get(url.pathname), url.origin);
      const res = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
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

  // 1. Skip API & static files quickly
  if (
    normPath.startsWith('/api/') ||
    normPath === '/robots.txt' ||
    normPath === '/sitemap.xml' ||
    /\.(js|css|json|png|jpg|jpeg|webp|svg|ico|ttf|woff2?|map|txt|xml)$/i.test(normPath)
  ) {
    return next();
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

  const meta = resolvePageMeta(url.hostname.toLowerCase(), normPath);
  const headers = new Headers(response.headers);
  // Strip overly broad wildcard CORS on HTML documents
  headers.delete('access-control-allow-origin');
  Object.entries(buildSecurityHeaders()).forEach(([k, v]) => headers.set(k, v));
  headers.set('Cache-Control', meta.status === 404 ? 'no-store' : 'public, max-age=0, must-revalidate');

  if (request.method === 'HEAD') {
    return new Response(null, { status: meta.status, headers });
  }

  const html = await response.text();
  const enriched = injectMeta(html, meta);
  return new Response(enriched, {
    status: meta.status,
    headers,
  });
}
