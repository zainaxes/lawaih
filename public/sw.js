const SHELL_CACHE = 'lawaih-shell-v5';
const FONT_CACHE = 'lawaih-fonts-v2';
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
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((k) => k !== SHELL_CACHE && k !== FONT_CACHE)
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

  // Network-first with offline app-shell fallback for page navigations
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((resp) => {
          if (resp && resp.ok) {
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

  // Stale-while-revalidate for same-origin static assets (JS, CSS, fonts, icons)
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
