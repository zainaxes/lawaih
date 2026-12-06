const SUPABASE_ADMIN_FN = 'https://nnfziizfwyicqfddckyk.supabase.co/functions/v1/admin-ops';

export async function onRequest(context) {
  const { request, params } = context;

  if (request.method === 'OPTIONS') {
    return new Response(null, {
      status: 204,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PATCH, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
      },
    });
  }

  const incomingUrl = new URL(request.url);
  const subPath = Array.isArray(params?.path)
    ? params.path.join('/')
    : typeof params?.path === 'string'
      ? params.path
      : incomingUrl.pathname.replace(/^\/api\/admin\/?/, '');

  const upstream = new URL(`${SUPABASE_ADMIN_FN}/${subPath}`);
  upstream.search = incomingUrl.search;

  const headers = new Headers();
  const auth = request.headers.get('authorization');
  const ct = request.headers.get('content-type');
  const apikey = request.headers.get('apikey');
  const cfIp = request.headers.get('cf-connecting-ip');
  if (auth) headers.set('authorization', auth);
  if (ct) headers.set('content-type', ct);
  if (apikey) headers.set('apikey', apikey);
  if (cfIp) headers.set('x-forwarded-for', cfIp);

  const hasBody = !['GET', 'HEAD'].includes(request.method.toUpperCase());
  const res = await fetch(upstream.toString(), {
    method: request.method,
    headers,
    body: hasBody ? request.body : undefined,
    ...(hasBody ? { duplex: 'half' } : {}),
  });

  return new Response(res.body, {
    status: res.status,
    headers: {
      'Content-Type': res.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
