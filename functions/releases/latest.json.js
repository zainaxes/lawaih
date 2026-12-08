export async function onRequest(context) {
  const { env } = context;
  if (env.LAWAIH_R2) {
    const obj = await env.LAWAIH_R2.get('releases/latest.json');
    if (obj) {
      return new Response(obj.body, {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=120',
          'Access-Control-Allow-Origin': '*',
        },
      });
    }
  }
  const fallback = await fetch('https://lawaihassets.zainaxes.com/releases/latest.json').catch(() => null);
  if (fallback && fallback.ok) {
    return new Response(fallback.body, {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'public, max-age=120',
        'Access-Control-Allow-Origin': '*',
      },
    });
  }
  return new Response(JSON.stringify({ version: '1.0.0', android: { version_code: 100 }, platforms: {} }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'Access-Control-Allow-Origin': '*',
    },
  });
}
