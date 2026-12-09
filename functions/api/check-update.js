/**
 * Cloudflare Pages Function: GET /api/check-update
 *
 * Returns live multi-platform version & OTA status by reading both `/ota/manifest.json`
 * (instant web/Capacitor OTA updates for Android, iOS, iPadOS, and PWA) and
 * `/releases/latest.json` (signed native updates for macOS, Windows, Linux, and Android APK).
 */
const HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-cache, no-store, must-revalidate',
  'X-Content-Type-Options': 'nosniff',
  'Access-Control-Allow-Origin': '*',
};

function compareSemver(a, b) {
  const cleanA = String(a || '0.0.0').replace(/^v/i, '').split('-')[0];
  const cleanB = String(b || '0.0.0').replace(/^v/i, '').split('-')[0];
  const pa = cleanA.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = cleanB.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

async function fetchOriginJson(reqUrl, env, path) {
  try {
    const target = new URL(path, reqUrl.origin).toString();
    let res = null;
    if (path.startsWith('/ota/') && env && env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      res = await env.ASSETS.fetch(new Request(target));
    } else {
      res = await fetch(target, { headers: { Accept: 'application/json' } });
    }
    if (!res || !res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

export async function onRequestGet(context) {
  const { request, env } = context;
  const reqUrl = new URL(request.url);
  const currentVersion = (reqUrl.searchParams.get('currentVersion') || '').trim();
  const currentOta = (reqUrl.searchParams.get('otaVersion') || '').trim();
  const platform = (reqUrl.searchParams.get('platform') || 'web').toLowerCase();

  const [otaManifest, releaseManifest] = await Promise.all([
    fetchOriginJson(reqUrl, env, '/ota/manifest.json'),
    fetchOriginJson(reqUrl, env, '/releases/latest.json'),
  ]);

  const latestVersionName = String(releaseManifest?.version || '1.0.32').replace(/^v/i, '');
  const latestVersionCode = Number(releaseManifest?.android?.version_code || 10032);
  const latestOtaVersion = otaManifest?.version ? String(otaManifest.version) : null;

  const nativeUpdateAvailable = Boolean(
    currentVersion && compareSemver(latestVersionName, currentVersion) > 0
  );
  const otaAvailable = Boolean(
    currentOta && latestOtaVersion && currentOta !== latestOtaVersion
  );

  let downloadUrl = 'https://lawaih.zainaxes.com/download';
  if (platform === 'android' && releaseManifest?.android?.apk_url) {
    downloadUrl = releaseManifest.android.apk_url;
  } else if (platform === 'macos' && releaseManifest?.platforms?.['darwin-universal']) {
    downloadUrl =
      releaseManifest.platforms['darwin-universal'].installer_url ||
      releaseManifest.platforms['darwin-universal'].url ||
      downloadUrl;
  } else if (platform === 'windows' && releaseManifest?.platforms?.['windows-x86_64']) {
    downloadUrl =
      releaseManifest.platforms['windows-x86_64'].installer_url ||
      releaseManifest.platforms['windows-x86_64'].url ||
      downloadUrl;
  } else if (platform === 'linux' && releaseManifest?.platforms?.['linux-x86_64']) {
    downloadUrl =
      releaseManifest.platforms['linux-x86_64'].installer_url ||
      releaseManifest.platforms['linux-x86_64'].url ||
      downloadUrl;
  }

  const body = JSON.stringify({
    id: 'com.zainaxes.lawaih',
    latestVersionCode,
    latestVersionName,
    latestOtaVersion,
    otaUrl: otaManifest?.url || null,
    otaBuiltAt: otaManifest?.builtAt || null,
    updateAvailable: nativeUpdateAvailable || otaAvailable,
    nativeUpdateAvailable,
    otaAvailable,
    downloadUrl,
    releaseNotes:
      releaseManifest?.notes ||
      'Lawaih — Latest audio, synced lyrics, and cross-platform updates.',
    pubDate: releaseManifest?.pub_date || otaManifest?.builtAt || null,
  });

  return new Response(body, { status: 200, headers: HEADERS });
}

export async function onRequestHead() {
  return new Response(null, { status: 200, headers: HEADERS });
}
