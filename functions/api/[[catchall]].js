/**
 * Cloudflare Pages Catch-All for /api/* paths not handled by dedicated Pages Functions.
 * - Forwards Worker-backed API routes (/api/explore/*, /api/playlists*, /api/releases/*,
 *   /api/mix/*, /api/reports, /api/v1/*) to the deployed Taffarus Worker.
 * - Returns HTTP 404 application/json for all other unmatched /api/* routes.
 */
import { handleCorsPreflight, withCors } from '../_cors.js';
import { getDomainConfig } from '../../shared/domains.js';

const WORKER_API_PREFIXES = [
  '/api/explore',
  '/api/categories',
  '/api/playlists',
  '/api/releases',
  '/api/mix',
  '/api/reports',
  '/api/v1',
  '/api/collection',
  '/api/profiles',
  '/api/feed',
  '/api/clips',
  '/api/lamhat',
  '/api/import',
  '/api/queue',
  '/api/search',
  '/api/events',
  '/api/halqah',
  '/api/blend',
  '/api/recap',
  '/api/studio',
  '/api/profile',
  '/api/uploads',
  '/api/webhooks',
  '/api/connect',
  '/api/stream',
  '/api/radio-proxy',
  '/api/onboarding',
  '/api/embed',
  '/api/remote-config',
  '/api/r2-manifest',
  '/api/lyrics',
  '/api/health',
];

const HOP_BY_HOP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
  'cf-connecting-ip',
  'cf-ipcountry',
  'cf-ray',
  'cf-visitor',
  'cf-ew-via',
  'x-forwarded-for',
  'x-forwarded-host',
  'x-forwarded-proto',
  'x-real-ip',
]);

const HOP_BY_HOP_RESPONSE_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

function shouldProxyToWorker(pathname) {
  return WORKER_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );
}

export async function onRequest({ request, env }) {
  if (request.method === 'OPTIONS') {
    return handleCorsPreflight(request);
  }

  const incomingUrl = new URL(request.url);
  const { workerOrigin } = getDomainConfig(env);

  if (shouldProxyToWorker(incomingUrl.pathname)) {
    const upstreamUrl = `${workerOrigin}${incomingUrl.pathname}${incomingUrl.search}`;
    const upstreamHeaders = new Headers();
    for (const [key, value] of request.headers.entries()) {
      if (!HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) {
        upstreamHeaders.set(key, value);
      }
    }
    const clientIp = request.headers.get('CF-Connecting-IP');
    if (clientIp) {
      upstreamHeaders.set('X-Lawaih-Client-IP', clientIp);
    }

    const hasBody = !['GET', 'HEAD'].includes(request.method.toUpperCase());
    let upstreamRes;
    try {
      upstreamRes = await fetch(upstreamUrl, {
        method: request.method,
        headers: upstreamHeaders,
        body: hasBody ? request.body : undefined,
        redirect: 'manual',
        ...(hasBody ? { duplex: 'half' } : {}),
      });
    } catch (err) {
      return withCors(
        request,
        new Response(
          JSON.stringify({
            ok: false,
            error: 'Upstream API temporarily unavailable. Please retry.',
            detail: err?.message || 'fetch_failed',
          }),
          {
            status: 502,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              'X-Content-Type-Options': 'nosniff',
            },
          }
        )
      );
    }

    const upstreamCt = (upstreamRes.headers.get('content-type') || '').toLowerCase();
    if (upstreamCt.includes('text/html')) {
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

    const responseHeaders = new Headers();
    for (const [key, value] of upstreamRes.headers.entries()) {
      if (!HOP_BY_HOP_RESPONSE_HEADERS.has(key.toLowerCase())) {
        responseHeaders.set(key, value);
      }
    }

    return withCors(
      request,
      new Response(upstreamRes.body, {
        status: upstreamRes.status,
        statusText: upstreamRes.statusText,
        headers: responseHeaders,
      })
    );
  }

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
