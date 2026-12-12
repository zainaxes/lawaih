/**
 * Strict CORS utility for Taffarus Cloudflare Pages Functions.
 * Explicitly allows the main app, Creator Studio subdomains, Capacitor WebView,
 * Tauri desktop, and local development origins — never wildcarding authenticated routes.
 */

import { DEFAULT_SITE_ORIGIN, isAllowedDomainOrigin } from '../shared/domains.js';

export function resolveAllowedOrigin(request, env) {
  const origin = request?.headers?.get?.('Origin') || '';
  if (!origin) return DEFAULT_SITE_ORIGIN;
  const normalized = origin.trim();
  if (isAllowedDomainOrigin(normalized, env)) {
    return normalized;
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
