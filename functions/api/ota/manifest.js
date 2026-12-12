/**
 * Cloudflare Pages Function: GET /api/ota/manifest
 *
 * Self-hosted Expo Updates Protocol v1 server for silent Android OTA auto-updates.
 * Reads `/ota/android-manifest.json` generated automatically by GitHub Actions
 * on every push to `main` and serves a standards-compliant Expo Updates v1
 * multipart/mixed manifest so installed Taffarus Android APKs update silently
 * in the background with ZERO prompt and ZERO APK reinstall.
 */

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, expo-platform, expo-runtime-version, expo-protocol-version, expo-current-update-id, expo-embedded-update-id',
};

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const reqUrl = new URL(request.url);
  const platform = (request.headers.get('expo-platform') || reqUrl.searchParams.get('platform') || 'android').toLowerCase();
  const runtimeVersion =
    request.headers.get('expo-runtime-version') ||
    reqUrl.searchParams.get('runtime-version') ||
    '1.0.0';
  const currentUpdateId = request.headers.get('expo-current-update-id') || '';

  if (platform !== 'android' && platform !== 'ios') {
    return new Response(JSON.stringify({ error: 'Unsupported platform' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }

  const manifestAssetUrl = new URL(`/ota/${platform}-manifest.json`, reqUrl.origin);
  let assetRes = null;
  try {
    if (env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      assetRes = await env.ASSETS.fetch(new Request(manifestAssetUrl.toString()));
    } else {
      assetRes = await fetch(manifestAssetUrl.toString());
    }
  } catch {
    assetRes = null;
  }

  if (!assetRes || !assetRes.ok) {
    return new Response(null, {
      status: 204,
      headers: {
        'expo-protocol-version': '1',
        'expo-sfv-version': '0',
        'cache-control': 'no-cache, no-store, must-revalidate',
        ...CORS_HEADERS,
      },
    });
  }

  const manifest = await assetRes.json();
  if (!manifest || !manifest.id || manifest.runtimeVersion !== runtimeVersion) {
    return new Response(null, {
      status: 204,
      headers: {
        'expo-protocol-version': '1',
        'expo-sfv-version': '0',
        'cache-control': 'no-cache, no-store, must-revalidate',
        ...CORS_HEADERS,
      },
    });
  }

  // Rewrite relative /ota/... URLs to absolute origin URLs so expo-updates fetches from live host
  const origin = reqUrl.origin;
  const absolutize = (u) => (typeof u === 'string' && u.startsWith('/') ? `${origin}${u}` : u);
  const resolvedManifest = {
    ...manifest,
    launchAsset: manifest.launchAsset
      ? { ...manifest.launchAsset, url: absolutize(manifest.launchAsset.url) }
      : manifest.launchAsset,
    assets: Array.isArray(manifest.assets)
      ? manifest.assets.map((a) => ({ ...a, url: absolutize(a.url) }))
      : [],
  };

  // If client already runs this exact update ID, return noUpdateAvailable directive
  const accept = (request.headers.get('accept') || '').toLowerCase();
  if (currentUpdateId && currentUpdateId === resolvedManifest.id) {
    const boundary = 'lawaih-ota-boundary';
    if (accept.includes('multipart/mixed')) {
      const directive = JSON.stringify({ type: 'noUpdateAvailable' });
      const body =
        `--${boundary}\r\n` +
        `Content-Disposition: form-data; name="directive"\r\n` +
        `Content-Type: application/json; charset=utf-8\r\n\r\n` +
        `${directive}\r\n` +
        `--${boundary}--\r\n`;
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': `multipart/mixed; boundary=${boundary}`,
          'expo-protocol-version': '1',
          'expo-sfv-version': '0',
          'cache-control': 'no-cache, no-store, must-revalidate',
          ...CORS_HEADERS,
        },
      });
    }
    return new Response(null, {
      status: 204,
      headers: {
        'expo-protocol-version': '1',
        'expo-sfv-version': '0',
        'cache-control': 'no-cache, no-store, must-revalidate',
        ...CORS_HEADERS,
      },
    });
  }

  const manifestJson = JSON.stringify(resolvedManifest);
  if (accept.includes('multipart/mixed')) {
    const boundary = 'lawaih-ota-boundary';
    const body =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="manifest"\r\n` +
      `Content-Type: application/json; charset=utf-8\r\n\r\n` +
      `${manifestJson}\r\n` +
      `--${boundary}--\r\n`;
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': `multipart/mixed; boundary=${boundary}`,
        'expo-protocol-version': '1',
        'expo-sfv-version': '0',
        'cache-control': 'no-cache, no-store, must-revalidate',
        ...CORS_HEADERS,
      },
    });
  }

  return new Response(manifestJson, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'expo-protocol-version': '1',
      'expo-sfv-version': '0',
      'cache-control': 'no-cache, no-store, must-revalidate',
      ...CORS_HEADERS,
    },
  });
}
