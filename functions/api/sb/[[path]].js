const SUPABASE_ORIGIN = 'https://nnfziizfwyicqfddckyk.supabase.co';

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

/**
 * Same-origin reverse proxy to Supabase for web clients whose local ISP or
 * DNS resolver drops direct TLS connections to *.supabase.co.
 */
export async function onRequest(context) {
  const { request, params } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers':
          request.headers.get('Access-Control-Request-Headers') ||
          'authorization, x-client-info, apikey, content-type, accept-profile, content-profile, prefer, x-upsert, range',
        'Access-Control-Max-Age': '86400',
      },
    });
  }

  const incomingUrl = new URL(request.url);
  const pathSegments = Array.isArray(params?.path)
    ? params.path.join('/')
    : typeof params?.path === 'string'
      ? params.path
      : incomingUrl.pathname.replace(/^\/api\/sb\/?/, '');

  const upstreamUrl = new URL(`${SUPABASE_ORIGIN}/${pathSegments}`);
  upstreamUrl.search = incomingUrl.search;

  const upstreamHeaders = new Headers();
  for (const [key, value] of request.headers.entries()) {
    if (!HOP_BY_HOP_REQUEST_HEADERS.has(key.toLowerCase())) {
      upstreamHeaders.set(key, value);
    }
  }

  const hasBody = !['GET', 'HEAD'].includes(request.method.toUpperCase());
  const upstreamResponse = await fetch(upstreamUrl.toString(), {
    method: request.method,
    headers: upstreamHeaders,
    body: hasBody ? request.body : undefined,
    redirect: 'manual',
    ...(hasBody ? { duplex: 'half' } : {}),
  });

  const responseHeaders = new Headers();
  for (const [key, value] of upstreamResponse.headers.entries()) {
    if (!HOP_BY_HOP_RESPONSE_HEADERS.has(key.toLowerCase())) {
      responseHeaders.set(key, value);
    }
  }
  responseHeaders.set('Cache-Control', 'no-store');

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    statusText: upstreamResponse.statusText,
    headers: responseHeaders,
  });
}
