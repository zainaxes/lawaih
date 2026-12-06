const SUPABASE_ME_FN = 'https://nnfziizfwyicqfddckyk.supabase.co/functions/v1/auth-password/me';

export async function onRequest(context) {
  const { request } = context;
  const headers = new Headers();
  const auth = request.headers.get('authorization');
  const apikey = request.headers.get('apikey');
  if (auth) headers.set('authorization', auth);
  if (apikey) headers.set('apikey', apikey);

  const res = await fetch(SUPABASE_ME_FN, {
    method: 'GET',
    headers,
  });

  return new Response(res.body, {
    status: res.status,
    headers: {
      'Content-Type': res.headers.get('content-type') || 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}
