const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range',
};

function jsonResponse(data, status = 200, cacheSeconds = 60) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${cacheSeconds}`,
      ...CORS_HEADERS,
    },
  });
}

async function readR2Json(env, key, fallback) {
  if (!env.LAWAIH_R2) return fallback;
  try {
    const obj = await env.LAWAIH_R2.get(key);
    if (!obj) return fallback;
    return await obj.json();
  } catch {
    return fallback;
  }
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: CORS_HEADERS });
    }

    const url = new URL(request.url);
    const { pathname } = url;

    if (pathname === '/api/health') {
      return jsonResponse({ ok: true, app: 'Lawaih', r2Connected: Boolean(env.LAWAIH_R2) });
    }

    if (pathname === '/api/remote-config') {
      const cfg = await readR2Json(env, 'remote-config.json', {
        announcement_banner: '100% Free · Zero Ads · Verified Ahl-us-Sunnah & Halal Audio/Video',
        seasonal_theme: 'emerald',
        updatedAt: new Date().toISOString(),
      });
      return jsonResponse(cfg, 200, 60);
    }

    if (pathname === '/api/r2-manifest') {
      const manifest = await readR2Json(env, 'r2-manifest.json', []);
      return jsonResponse(manifest, 200, 60);
    }

    if (pathname === '/api/check-update') {
      const versionMeta = await readR2Json(env, 'version.json', {
        id: 'app.lawaih.streaming',
        latestVersionCode: 1,
        latestVersionName: '1.0.0',
        updateAvailable: false,
        releaseNotes: 'Initial Lawaih release.',
      });
      return jsonResponse(versionMeta, 200, 60);
    }

    if (pathname.startsWith('/r2/') && env.LAWAIH_R2) {
      const key = decodeURIComponent(pathname.slice('/r2/'.length));
      if (!key) return jsonResponse({ error: 'Missing R2 key' }, 400, 0);
      const obj = await env.LAWAIH_R2.get(key);
      if (!obj) return jsonResponse({ error: 'Object not found' }, 404, 15);
      const headers = new Headers(CORS_HEADERS);
      obj.writeHttpMetadata(headers);
      headers.set('etag', obj.httpEtag);
      headers.set('Cache-Control', 'public, max-age=3600');
      return new Response(obj.body, { headers });
    }

    return env.ASSETS.fetch(request);
  },
};
