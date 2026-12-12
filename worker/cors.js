/**
 * Central CORS middleware for Taffarus Cloudflare Worker & Pages Functions.
 * Ensures explicit mobile/web allowlist + Access-Control-Allow-Credentials on auth routes,
 * wildcard `*` on public read-only catalog/media routes, and populated headers on 200/204/4xx/5xx.
 */

const EXACT_ALLOWED_ORIGINS = new Set([
  'https://tafarrus.com',
  'https://www.tafarrus.com',
  'https://creator.tafarrus.com',
  'https://creators.tafarrus.com',
  'https://taffarus.com',
  'https://www.taffarus.com',
  'https://creator.taffarus.com',
  'https://creators.taffarus.com',
  'https://lawaih.help-zyd.workers.dev',
  'capacitor://localhost',
  'ionic://localhost',
  'tauri://localhost',
  'http://localhost',
  'https://localhost',
]);

const PUBLIC_READ_PREFIXES = [
  '/api/stream',
  '/api/health',
  '/api/search',
  '/api/lyrics',
  '/api/media',
  '/api/img',
  '/api/book-cover',
  '/api/radio-proxy',
  '/api/explore',
  '/api/categories',
  '/api/releases',
  '/api/onboarding',
  '/api/remote-config',
  '/api/check-update',
  '/api/r2-manifest',
  '/api/ota',
  '/api/feed',
  '/api/clips',
  '/api/lamhat',
  '/api/mix',
  '/api/queue',
  '/api/events/batch',
];

export const CORS_ALLOW_METHODS = 'GET, POST, PUT, PATCH, DELETE, OPTIONS';
export const CORS_ALLOW_HEADERS =
  'Authorization, Content-Type, X-Client-Platform, X-App-Version, Range, X-Lawaih-User, X-Lawaih-Actor, apikey, x-client-info';
export const CORS_EXPOSE_HEADERS =
  'Content-Length, Content-Range, Accept-Ranges, Content-Type';

export function isAllowedOrigin(origin) {
  const s = String(origin || '').trim();
  if (!s) return false;
  if (EXACT_ALLOWED_ORIGINS.has(s)) return true;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i.test(s)) return true;
  if (/^https:\/\/[a-z0-9-]+\.(tafarrus|taffarus)\.com$/i.test(s)) return true;
  if (/^https:\/\/[a-z0-9-]+\.(tafarrus|lawaih)(-creators)?\.pages\.dev$/i.test(s)) return true;
  if (/^https:\/\/ais-(dev|pre)-[a-z0-9-]+\.[a-z0-9.-]+\.run\.app$/i.test(s)) return true;
  return false;
}

export function isPublicReadPath(pathname) {
  const p = String(pathname || '');
  return PUBLIC_READ_PREFIXES.some((prefix) => p === prefix || p.startsWith(`${prefix}/`));
}

function appendVary(headers, token) {
  const existing = headers.get('Vary') || '';
  const parts = existing
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (!parts.some((s) => s.toLowerCase() === token.toLowerCase())) {
    parts.push(token);
  }
  headers.set('Vary', parts.join(', '));
}

export function applyCorsHeaders(request, headers, pathname = null) {
  const origin = request?.headers?.get?.('Origin') || '';
  const path = pathname || new URL(request.url).pathname;

  headers.set('Access-Control-Allow-Methods', CORS_ALLOW_METHODS);
  headers.set('Access-Control-Allow-Headers', CORS_ALLOW_HEADERS);
  headers.set('Access-Control-Expose-Headers', CORS_EXPOSE_HEADERS);
  headers.set('Access-Control-Max-Age', '86400');

  if (isAllowedOrigin(origin)) {
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Credentials', 'true');
    appendVary(headers, 'Origin');
  } else if (isPublicReadPath(path)) {
    headers.set('Access-Control-Allow-Origin', '*');
    headers.delete('Access-Control-Allow-Credentials');
  } else if (origin) {
    headers.delete('Access-Control-Allow-Origin');
    headers.delete('Access-Control-Allow-Credentials');
  } else {
    headers.set('Access-Control-Allow-Origin', '*');
    headers.delete('Access-Control-Allow-Credentials');
  }
}

export function handleCorsPreflight(request) {
  const headers = new Headers({
    'X-Content-Type-Options': 'nosniff',
  });
  applyCorsHeaders(request, headers);
  return new Response(null, { status: 204, headers });
}

export function withCors(request, response) {
  if (!response || response.status === 101 || response.webSocket) {
    return response;
  }
  const headers = new Headers(response.headers);
  applyCorsHeaders(request, headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
