const SHELL_CACHE = 'taffarus-shell-v1';
const FONT_CACHE = 'taffarus-fonts-v1';
const ASSETS_CACHE = 'taffarus-assets-v1';
const MAX_ASSET_ENTRIES = 40;

const STATIC_ASSETS = [
  '/',
  '/manifest.json',
  '/fonts/Ionicons.ttf',
  '/logo-mark.png',
  '/favicon.png',
  '/apple-touch-icon.png',
  '/pwa-192x192.png',
  '/pwa-512x512.png',
];

async function trimCache(cacheName, maxEntries) {
  try {
    const cache = await caches.open(cacheName);
    const keys = await cache.keys();
    if (keys.length <= maxEntries) return;
    const excess = keys.length - maxEntries;
    await Promise.all(keys.slice(0, excess).map((key) => cache.delete(key)));
  } catch {
    // ignore storage eviction errors
  }
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(SHELL_CACHE)
      .then((cache) => cache.addAll(STATIC_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  const activeCaches = new Set([SHELL_CACHE, FONT_CACHE, ASSETS_CACHE]);
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => !activeCaches.has(k))
            .map((k) => caches.delete(k))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);

  // Never intercept Range media streams, image/media proxy, R2 objects, or Supabase API calls
  if (
    url.pathname.startsWith('/api/') ||
    url.pathname.startsWith('/r2/') ||
    url.hostname.endsWith('.supabase.co') ||
    request.headers.has('range')
  ) {
    return;
  }

  // Cache-first for Google Fonts
  if (
    url.hostname === 'fonts.googleapis.com' ||
    url.hostname === 'fonts.gstatic.com'
  ) {
    event.respondWith(
      caches.open(FONT_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        if (fresh && (fresh.ok || fresh.type === 'opaque')) {
          cache.put(request, fresh.clone()).catch(() => {});
        }
        return fresh;
      })
    );
    return;
  }

  // Network-first with offline app-shell fallback for page navigations.
  // Only update the cached '/' entry when the user navigates to '/' itself
  // so route-specific SSR HTML (/about, /clips, /track/...) never poisons '/'.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          const ct = (resp.headers.get('content-type') || '').toLowerCase();
          if (resp && resp.ok && url.pathname === '/' && ct.includes('text/html')) {
            const copy = resp.clone();
            caches.open(SHELL_CACHE).then((c) => c.put('/', copy)).catch(() => {});
          }
          return resp;
        })
        .catch(async () => {
          const cached = await caches.match('/');
          return cached || Response.error();
        })
    );
    return;
  }

  // Cache-first with bounded pruning for immutable hashed build chunks (/_expo/static/)
  if (
    url.origin === self.location.origin &&
    url.pathname.startsWith('/_expo/static/')
  ) {
    event.respondWith(
      caches.open(ASSETS_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        if (cached) return cached;
        const fresh = await fetch(request);
        const ct = (fresh.headers.get('content-type') || '').toLowerCase();
        if (fresh && fresh.ok && !ct.includes('text/html')) {
          cache
            .put(request, fresh.clone())
            .then(() => trimCache(ASSETS_CACHE, MAX_ASSET_ENTRIES))
            .catch(() => {});
        }
        return fresh;
      })
    );
    return;
  }

  // Stale-while-revalidate for remaining same-origin static assets (fonts, icons, images)
  if (
    url.origin === self.location.origin &&
    /\.(?:js|css|png|ico|woff2?|ttf|svg)$/i.test(url.pathname)
  ) {
    event.respondWith(
      caches.open(SHELL_CACHE).then(async (cache) => {
        const cached = await cache.match(request);
        const networkPromise = fetch(request)
          .then((fresh) => {
            const ct = (fresh.headers.get('content-type') || '').toLowerCase();
            if (fresh && fresh.ok && !ct.includes('text/html')) {
              cache.put(request, fresh.clone()).catch(() => {});
            }
            return fresh;
          })
          .catch(() => cached);
        return cached || networkPromise;
      })
    );
  }
});
