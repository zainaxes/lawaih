/**
 * Strict CORS utility for Lawaih Cloudflare Pages Functions.
 * Explicitly allows the main app, Creator Studio subdomains, Capacitor WebView,
 * Tauri desktop, and local development origins — never wildcarding authenticated routes.
 */

const ALLOWED_EXACT_ORIGINS = new Set([
  'https://lawaih.zainaxes.com',
  'https://www.lawaih.zainaxes.com',
  'https://creator.lawaih.zainaxes.com',
  'https://creators.lawaih.zainaxes.com',
  'https://localhost',
  'http://localhost',
  'http://localhost:3000',
  'http://localhost:8081',
  'http://127.0.0.1:3000',
  'capacitor://localhost',
  'tauri://localhost',
  'https://tauri.localhost',
]);

export function resolveAllowedOrigin(request) {
  const origin = request?.headers?.get?.('Origin') || '';
  if (!origin) return 'https://lawaih.zainaxes.com';
  const normalized = origin.trim();
  if (ALLOWED_EXACT_ORIGINS.has(normalized)) {
    return normalized;
  }
  try {
    const parsed = new URL(normalized);
    const host = parsed.hostname.toLowerCase();
    if (
      parsed.protocol === 'https:' &&
      (host.endsWith('.lawaih.zainaxes.com') ||
        host.endsWith('.zainaxes.com') ||
        host.endsWith('.pages.dev') ||
        host.endsWith('.run.app'))
    ) {
      return normalized;
    }
    if (
      (parsed.protocol === 'http:' || parsed.protocol === 'https:') &&
      (host === 'localhost' || host === '127.0.0.1')
    ) {
      return normalized;
    }
  } catch {
    // Invalid Origin header
  }
  return null;
}

export function buildCorsHeaders(request, extraHeaders = {}) {
  const allowedOrigin = resolveAllowedOrigin(request);
  const headers = new Headers(extraHeaders);
  if (allowedOrigin) {
    headers.set('Access-Control-Allow-Origin', allowedOrigin);
    headers.set('Access-Control-Allow-Credentials', 'true');
  }
  headers.set(
    'Access-Control-Allow-Methods',
    'GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS'
  );
  headers.set(
    'Access-Control-Allow-Headers',
    'Authorization, Content-Type, Accept, apikey, x-client-info, X-Lawaih-User, X-Requested-With, Range, If-Range'
  );
  headers.set(
    'Access-Control-Expose-Headers',
    'Content-Length, Content-Range, Accept-Ranges, Content-Type, ETag'
  );
  headers.set('Access-Control-Max-Age', '86400');

  const existingVary = headers.get('Vary');
  if (!existingVary) {
    headers.set('Vary', 'Origin');
  } else if (!existingVary.toLowerCase().includes('origin')) {
    headers.set('Vary', `${existingVary}, Origin`);
  }
  return headers;
}

export function handleCorsPreflight(request) {
  const allowedOrigin = resolveAllowedOrigin(request);
  if (!allowedOrigin) {
    return new Response(JSON.stringify({ ok: false, error: 'Origin not allowed' }), {
      status: 403,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Vary: 'Origin',
      },
    });
  }
  return new Response(null, {
    status: 204,
    headers: buildCorsHeaders(request),
  });
}

export function withCors(request, response) {
  const nextHeaders = buildCorsHeaders(request, response.headers);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers: nextHeaders,
  });
}
