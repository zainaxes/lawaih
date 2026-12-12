/**
 * Pure client-side SEO helpers shared by AppShell and CreatorPortalApp.
 * Keeps client hydration aligned with Cloudflare Edge SSR so React never
 * overwrites server-rendered entity metadata, canonical URLs, or noindex tags.
 */

const CANONICAL_ORIGIN = 'https://taffarus.com';
const CREATOR_ORIGIN = 'https://creator.taffarus.com';

const VALID_CATEGORY_HUBS = new Set([
  'quran',
  'naats',
  'bayans',
  'books',
  'azkar',
  'nasheeds',
  'radios',
]);

const NOINDEX_ROUTE_NAMES = new Set([
  'notfound',
  'settings',
  'import',
  'search',
  'library',
  'offline',
  'user_collection',
  'halqah',
  'blend',
  'recap',
  'studio',
  'upload',
  'profile',
  'user_profile',
  'mobile_auth_return',
  'admin_mlops',
  'embed_track',
]);

const CREATOR_PUBLIC_PATHS = new Set([
  '/',
  '/get-started',
  '/access',
  '/publishing',
  '/guide',
  '/support',
]);

const CATEGORY_SEO: Record<string, { title: string; desc: string }> = {
  quran: {
    title: 'Quran Tilawat with Synced Mushaf & Kanz-ul-Iman · Taffarus',
    desc: 'Listen to Quran Tilawat by verified Ahl-us-Sunnah Qaris with synced Mushaf and Kanz-ul-Iman translation, 100% free and ad-free.',
  },
  bayans: {
    title: 'Sunni Bayans & Islamic Lectures · Taffarus',
    desc: 'Stream authentic Ahl-us-Sunnah wal-Jama’ah bayans, tafsir, seerah, and scholarly lectures free and ad-free on Taffarus.',
  },
  naats: {
    title: 'Naat Sharif & Urdu Kalam (Vocals Only) · Taffarus',
    desc: 'Listen to authentic vocals-only Sunni Naat Sharif, Hamd, and Manqabat with Urdu Nastaliq kalam, zero instruments, and zero ads.',
  },
  nasheeds: {
    title: 'Halal Nasheeds & Qasidah (Vocals Only) · Taffarus',
    desc: 'Stream vocals-only Islamic Nasheeds, Qasidah Burdah, and Hamd recordings without musical instruments, 100% free on Taffarus.',
  },
  azkar: {
    title: 'Dua, Durood Shareef & Daily Azkar · Taffarus',
    desc: 'Listen to authentic morning and evening Azkar, Masnoon Duas, and Durood Shareef recitations free and ad-free on Taffarus.',
  },
  radios: {
    title: '24/7 Haramain & Scholar Live Radios · Taffarus',
    desc: 'Stream live 24/7 Masjid al-Haram Makkah, Masjid an-Nabawi Madinah, and continuous Quran Tilawat radio channels free on Taffarus.',
  },
};

export function normalizeCanonicalPath(rawPathname: string): string {
  const pathOnly = String(rawPathname || '/').split('?')[0].split('#')[0];
  const norm = pathOnly.replace(/\/+$/, '') || '/';
  const lower = norm.toLowerCase();

  if (lower === '/listen' || lower === '/player') return '/';
  if (lower === '/lamhat') return '/clips';
  if (lower === '/radio' || lower === '/category/radio') return '/radios';
  if (lower === '/privacy-policy') return '/privacy';
  if (lower === '/terms-and-conditions') return '/terms';
  if (lower === '/copyright' || lower === '/license') return '/dmca';
  if (lower.startsWith('/t/')) {
    const id = norm.slice('/t/'.length);
    return id ? `/track/${id}` : '/';
  }
  if (lower.startsWith('/category/')) {
    const slug = lower.slice('/category/'.length);
    if (VALID_CATEGORY_HUBS.has(slug)) return `/${slug}`;
  }
  return norm;
}

export function isCleanClientScholarSlug(slug: string): boolean {
  const s = String(slug || '').trim().toLowerCase();
  if (!s || s === 'unknown') return false;
  if (
    s.startsWith('www-') ||
    s.startsWith('www.') ||
    s.startsWith('http') ||
    /\.(com|net|org|info|pk|in|co)$/i.test(s) ||
    /-(com|net|org|info)$/.test(s)
  ) {
    return false;
  }
  return true;
}

export function isNoIndexRouteName(routeName: string, rawPathname = ''): boolean {
  if (NOINDEX_ROUTE_NAMES.has(routeName)) return true;
  const lower = String(rawPathname || '').toLowerCase();
  if (lower.startsWith('/t/') || lower === '/creators' || lower.startsWith('/creators/')) {
    return true;
  }
  return false;
}

export function shouldDeferClientHeadUpdate(routeName: string, hasEntityData: boolean): boolean {
  if (routeName === 'book' || routeName === 'track' || routeName === 'scholar') {
    return !hasEntityData;
  }
  return false;
}

export function getCategoryClientSeo(slug: string): { title: string; desc: string } {
  const key = String(slug || '').trim().toLowerCase();
  if (CATEGORY_SEO[key]) return CATEGORY_SEO[key];
  const label = key
    .split(/[-_]+/)
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ''))
    .join(' ') || 'Islamic Audio';
  return {
    title: `${label} · Taffarus`,
    desc: `Listen to verified Ahl-us-Sunnah ${label} recordings free and ad-free on Taffarus.`,
  };
}

export function buildMainCanonicalUrl(rawPathname: string, origin = CANONICAL_ORIGIN): string {
  const normalized = normalizeCanonicalPath(rawPathname);
  const baseOrigin =
    origin && /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(origin)
      ? origin
      : CANONICAL_ORIGIN;
  return `${baseOrigin}${normalized === '/' ? '/' : normalized}`;
}

export function getCreatorPortalSeoState(
  subPath: string,
  origin = CREATOR_ORIGIN
): { canonical: string | null; noindex: boolean } {
  const norm = String(subPath || '/').replace(/\/+$/, '') || '/';
  const baseOrigin =
    origin && /^https?:\/\/(localhost|127\.0\.0\.1)/i.test(origin)
      ? origin
      : CREATOR_ORIGIN;
  if (CREATOR_PUBLIC_PATHS.has(norm)) {
    return {
      canonical: `${baseOrigin}${norm === '/' ? '/' : norm}`,
      noindex: false,
    };
  }
  return {
    canonical: null,
    noindex: true,
  };
}

const CRAWLER_UA_RE =
  /googlebot|bingbot|yandex|duckduckbot|slurp|baiduspider|facebookexternalhit|twitterbot|whatsapp|telegrambot|applebot|semrushbot|ahrefsbot|headlesschrome|chrome-lighthouse|lighthouse|adsbot-google|inspectiontool/i;

/**
 * Suppress automatic full-screen onboarding interstitials on all direct content/hub/legal
 * routes and for search engine crawlers so every URL renders its unique content immediately
 * without a duplicate full-screen modal covering the viewport.
 */
export function shouldSuppressAutoOnboarding(routeName: string, userAgent = ''): boolean {
  if (CRAWLER_UA_RE.test(String(userAgent || ''))) {
    return true;
  }
  return routeName !== 'home';
}
