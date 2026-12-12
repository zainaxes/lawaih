/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 2
 * Offline-First Noto Nastaliq Urdu Font Pre-Warmer & Readiness Monitor
 * (`src/modules/language/fonts/fontLoader.ts`)
 *
 * Guarantees:
 *  - Pre-caches self-hosted `/fonts/NotoNastaliqUrdu-*.woff2` files into Cache Storage
 *    (`lawaih-fonts-v1`) when online so Airplane Mode never loses Nastaleeq typography.
 *  - Triggers font load checks via `document.fonts` when available.
 *  - 100% non-throwing across SSR, Node tests, React Native, Tauri, and Airplane Mode
 *    (even when `caches`, `document.fonts`, or `fetch` are unavailable or reject).
 */

export const LAWAIH_FONT_CACHE_NAME = 'lawaih-fonts-v1';
export const URDU_NASTALEEQ_FAMILY_NAME = 'Noto Nastaliq Urdu';

export const DEFAULT_URDU_FONT_URLS: readonly string[] = Object.freeze([
  '/fonts/NotoNastaliqUrdu-Regular.woff2',
  '/fonts/NotoNastaliqUrdu-Bold.woff2',
]);

export interface EnsureUrduFontReadyOptions {
  fontUrls?: readonly string[];
  cacheName?: string;
  fetchImpl?: typeof fetch;
  cachesImpl?: CacheStorage | null;
  fontFaceSet?: FontFaceSet | null;
}

export interface UrduFontReadinessResult {
  loaded: boolean;
  cachedOffline: boolean;
  cachedUrls: string[];
}

function getSafeCacheStorage(override?: CacheStorage | null): CacheStorage | null {
  if (override !== undefined) return override;
  try {
    if (typeof globalThis !== 'undefined' && 'caches' in globalThis && globalThis.caches) {
      return globalThis.caches;
    }
  } catch {
    // Restricted iframe / non-browser runtime
  }
  return null;
}

function getSafeFontFaceSet(override?: FontFaceSet | null): FontFaceSet | null {
  if (override !== undefined) return override;
  try {
    if (typeof document !== 'undefined' && document.fonts) {
      return document.fonts;
    }
  } catch {
    // SSR / non-DOM runtime
  }
  return null;
}

function getSafeFetch(override?: typeof fetch): typeof fetch | null {
  if (override) return override;
  try {
    if (typeof globalThis !== 'undefined' && typeof globalThis.fetch === 'function') {
      return globalThis.fetch;
    }
  } catch {
    // No fetch available
  }
  return null;
}

/**
 * Checks `document.fonts` readiness and pre-caches Nastaleeq `.woff2` files into
 * Cache Storage (`lawaih-fonts-v1`) for 100% Airplane-Mode resilience.
 *
 * Accepts either a list of font URLs or an options object. Never throws.
 */
export async function ensureUrduFontReady(
  fontUrlsOrOptions?: readonly string[] | EnsureUrduFontReadyOptions
): Promise<UrduFontReadinessResult> {
  const options: EnsureUrduFontReadyOptions = Array.isArray(fontUrlsOrOptions)
    ? { fontUrls: fontUrlsOrOptions }
    : (fontUrlsOrOptions as EnsureUrduFontReadyOptions | undefined) ?? {};

  const fontUrls =
    options.fontUrls && options.fontUrls.length > 0
      ? options.fontUrls
      : DEFAULT_URDU_FONT_URLS;
  const cacheName = options.cacheName ?? LAWAIH_FONT_CACHE_NAME;

  const cacheStorage = getSafeCacheStorage(options.cachesImpl);
  const fontFaceSet = getSafeFontFaceSet(options.fontFaceSet);
  const fetchFn = getSafeFetch(options.fetchImpl);

  const cachedUrls: string[] = [];
  let cachedOffline = false;
  let loaded = false;

  // 1. Pre-warm Cache Storage (`lawaih-fonts-v1`) without failing offline
  if (cacheStorage && typeof cacheStorage.open === 'function') {
    try {
      const cache = await cacheStorage.open(cacheName);
      for (const url of fontUrls) {
        if (!url || typeof url !== 'string') continue;
        try {
          const existing = await cache.match(url);
          if (existing) {
            cachedUrls.push(url);
            continue;
          }
          if (!fetchFn) continue;
          const response = await fetchFn(url, { mode: 'cors', credentials: 'same-origin' });
          if (response && response.ok) {
            await cache.put(url, response.clone());
            cachedUrls.push(url);
          }
        } catch {
          // Offline or individual font fetch failed — continue gracefully
        }
      }
      cachedOffline = cachedUrls.length > 0;
    } catch {
      // Cache Storage blocked or unavailable — continue gracefully
    }
  }

  // 2. Request browser FontFaceSet load for regular & bold weights
  if (fontFaceSet) {
    try {
      const regularSpec = `400 16px "${URDU_NASTALEEQ_FAMILY_NAME}"`;
      const boldSpec = `700 16px "${URDU_NASTALEEQ_FAMILY_NAME}"`;

      if (typeof fontFaceSet.check === 'function' && fontFaceSet.check(regularSpec, 'اردو')) {
        loaded = true;
      } else if (typeof fontFaceSet.load === 'function') {
        const results = await Promise.allSettled([
          fontFaceSet.load(regularSpec, 'اردو'),
          fontFaceSet.load(boldSpec, 'اردو'),
        ]);
        loaded = results.some(
          (res) => res.status === 'fulfilled' && Array.isArray(res.value) && res.value.length > 0
        );
      }
    } catch {
      loaded = false;
    }
  }

  return {
    loaded,
    cachedOffline,
    cachedUrls,
  };
}
