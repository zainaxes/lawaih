export async function handlePhaseUpgradeRoutes(request, env, url, corsHeaders) {
  // 1. Serve R2 thumbnails cleanly
  if (request.method === 'GET' && url.pathname.startsWith('/api/r2/')) {
    const key = url.pathname.slice('/api/r2/'.length);
    if (!key || !env.LAWAIH_R2) {
      return new Response('Not found', { status: 404, headers: corsHeaders });
    }
    const obj = await env.LAWAIH_R2.get(key);
    if (!obj) {
      return new Response('Not found', { status: 404, headers: corsHeaders });
    }
    const headers = new Headers(corsHeaders);
    headers.set('Content-Type', obj.httpMetadata?.contentType || 'image/webp');
    headers.set('Cache-Control', 'public, max-age=31536000, immutable');
    return new Response(obj.body, { status: 200, headers });
  }

  // 2. Mandatory WebP Thumbnail Upload (< 150 KB) -> LAWAIH_R2
  if (request.method === 'POST' && url.pathname === '/api/upload/thumbnail') {
    if (!env.LAWAIH_R2) {
      return new Response(JSON.stringify({ error: 'LAWAIH_R2 binding missing' }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const buf = await request.arrayBuffer();
    if (!buf || buf.byteLength === 0 || buf.byteLength > 150 * 1024) {
      return new Response(JSON.stringify({ error: 'Thumbnail must be between 1B and 150KB WebP' }), {
        status: 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
    const key = `thumbnails/${crypto.randomUUID()}.webp`;
    await env.LAWAIH_R2.put(key, buf, {
      httpMetadata: { contentType: 'image/webp' },
    });
    return new Response(
      JSON.stringify({
        ok: true,
        key,
        url: `${url.origin}/api/r2/${key}`,
      }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }

  // 3. Real Play / View & Geo Event Tracking -> Supabase play_events
  if (request.method === 'POST' && url.pathname === '/api/analytics/play') {
    try {
      const body = await request.json();
      const { track_id, creator_id, user_id, session_id, listen_seconds = 0, completed = false } = body || {};
      if (!track_id || !creator_id || !session_id) {
        return new Response(JSON.stringify({ error: 'track_id, creator_id, session_id required' }), {
          status: 400,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' },
        });
      }
      const country = request.cf?.country || null;
      const city = request.cf?.city || null;

      if (env.SUPABASE_URL && env.SUPABASE_SERVICE_ROLE_KEY) {
        await fetch(`${env.SUPABASE_URL}/rest/v1/play_events`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            apikey: env.SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
            Prefer: 'return=minimal',
          },
          body: JSON.stringify({
            track_id,
            creator_id,
            user_id: user_id || null,
            session_id,
            listen_seconds: Math.max(0, Math.round(Number(listen_seconds) || 0)),
            completed: Boolean(completed),
            country,
            city,
          }),
        });
      }
      return new Response(JSON.stringify({ ok: true, country, city }), {
        status: 200,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    } catch (err) {
      return new Response(JSON.stringify({ error: String(err) }), {
        status: 500,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }
  }

  return null;
}
