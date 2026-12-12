/**
 * Cloudflare Pages Function: GET /releases/latest.json
 *
 * Serves a Tauri v2 + Android + Apple iOS/iPadOS unified signed release manifest.
 * Dynamically reads the latest GitHub Release (and its Minisign `.sig` assets)
 * with 120s edge caching so macOS (Apple Silicon & Intel), Windows, Linux,
 * Android, and iOS clients ALWAYS receive the newest verified release instead of
 * stale static files. Falls back to R2 `releases/latest.json` if GitHub is unavailable.
 */

import { getDomainConfig } from '../../shared/domains.js';

const GITHUB_LATEST_API = 'https://api.github.com/repos/zainaxes/lawaih/releases/latest';

const CORS_HEADERS = {
  'Content-Type': 'application/json; charset=utf-8',
  'Access-Control-Allow-Origin': '*',
  'X-Content-Type-Options': 'nosniff',
};

async function fetchTextSafe(url, timeoutMs = 4500) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'TaffarusUpdaterEdge/1.0' },
      signal: controller.signal,
    });
    if (!res.ok) return '';
    return (await res.text()).trim();
  } catch {
    return '';
  } finally {
    clearTimeout(timer);
  }
}

function parseVersionCode(version, fallbackId) {
  const parts = String(version || '1.0.0')
    .replace(/^v/i, '')
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  if (parts.length >= 3) {
    return parts[0] * 10000 + parts[1] * 100 + parts[2];
  }
  return Number(fallbackId) || 100;
}

async function buildLiveGithubManifest(env) {
  const ghHeaders = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'TaffarusUpdaterEdge/1.0',
  };
  if (env && env.GITHUB_TOKEN) {
    ghHeaders.Authorization = `Bearer ${env.GITHUB_TOKEN}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  let release;
  try {
    const res = await fetch(GITHUB_LATEST_API, { headers: ghHeaders, signal: controller.signal });
    if (!res.ok) return null;
    release = await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }

  if (!release || !release.tag_name) return null;

  const tag = String(release.tag_name);
  const version = tag.replace(/^v/i, '');
  const assets = Array.isArray(release.assets) ? release.assets : [];

  const findAsset = (re) => assets.find((a) => a && typeof a.name === 'string' && re.test(a.name));

  const macTar = findAsset(/universal\.app\.tar\.gz$/i) || findAsset(/\.app\.tar\.gz$/i);
  const macTarSig = macTar
    ? assets.find((a) => a.name === `${macTar.name}.sig`)
    : findAsset(/\.app\.tar\.gz\.sig$/i);
  const macDmg = findAsset(/\.dmg$/i);

  const winExe = findAsset(/setup\.exe$/i) || findAsset(/\.nsis\.zip$/i);
  const winSig = winExe
    ? assets.find((a) => a.name === `${winExe.name}.sig`)
    : findAsset(/(?:setup\.exe|\.nsis\.zip)\.sig$/i);

  const linuxAppImage = findAsset(/\.AppImage\.tar\.gz$/i) || findAsset(/\.AppImage$/i);
  const linuxSig = linuxAppImage
    ? assets.find((a) => a.name === `${linuxAppImage.name}.sig`)
    : findAsset(/\.AppImage(?:\.tar\.gz)?\.sig$/i);

  const androidApk = findAsset(/\.apk$/i);
  const iosIpa = findAsset(/\.ipa$/i);

  const [macSigText, winSigText, linuxSigText] = await Promise.all([
    macTarSig?.browser_download_url ? fetchTextSafe(macTarSig.browser_download_url) : Promise.resolve(''),
    winSig?.browser_download_url ? fetchTextSafe(winSig.browser_download_url) : Promise.resolve(''),
    linuxSig?.browser_download_url ? fetchTextSafe(linuxSig.browser_download_url) : Promise.resolve(''),
  ]);

  const platforms = {};

  if (macTar?.browser_download_url) {
    const macEntry = {
      url: macTar.browser_download_url,
      ...(macSigText ? { signature: macSigText } : {}),
      ...(macDmg?.browser_download_url ? { installer_url: macDmg.browser_download_url } : {}),
    };
    platforms['darwin-universal'] = macEntry;
    platforms['darwin-aarch64'] = macEntry;
    platforms['darwin-x86_64'] = macEntry;
  } else if (macDmg?.browser_download_url) {
    platforms['darwin-universal'] = {
      url: macDmg.browser_download_url,
      installer_url: macDmg.browser_download_url,
    };
  }

  if (winExe?.browser_download_url) {
    platforms['windows-x86_64'] = {
      url: winExe.browser_download_url,
      ...(winSigText ? { signature: winSigText } : {}),
      installer_url: winExe.browser_download_url,
    };
  }

  if (linuxAppImage?.browser_download_url) {
    platforms['linux-x86_64'] = {
      url: linuxAppImage.browser_download_url,
      ...(linuxSigText ? { signature: linuxSigText } : {}),
      installer_url: linuxAppImage.browser_download_url,
    };
  }

  return {
    version,
    notes: String(release.body || `Taffarus ${tag} multi-platform release`).trim(),
    pub_date: release.published_at || new Date().toISOString(),
    android: {
      version_code: parseVersionCode(version, release.id),
      version_name: version,
      apk_url:
        androidApk?.browser_download_url ||
        `https://github.com/zainaxes/lawaih/releases/download/${tag}/Lawaih-Android.apk`,
    },
    ios: {
      version,
      ...(iosIpa?.browser_download_url ? { ipa_url: iosIpa.browser_download_url } : {}),
      download_url: `${getDomainConfig(env).siteOrigin}/download`,
    },
    platforms,
  };
}

export async function onRequest(context) {
  const { request, env, waitUntil } = context;
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const reqUrl = new URL(request.url);
  const cacheKey = new Request(`${reqUrl.origin}/__edge_cache/releases_latest_v2`, { method: 'GET' });

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) return cached;
    } catch {
      // ignore cache errors
    }
  }

  const liveManifest = await buildLiveGithubManifest(env);
  if (liveManifest) {
    const body = JSON.stringify(liveManifest);
    const resp = new Response(body, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': 'public, max-age=120',
      },
    });
    if (cache && typeof waitUntil === 'function') {
      waitUntil(cache.put(cacheKey, resp.clone()));
    }
    return resp;
  }

  // Fallback to R2 object if GitHub API is unreachable
  if (env && env.LAWAIH_R2) {
    const obj = await env.LAWAIH_R2.get('releases/latest.json').catch(() => null);
    if (obj) {
      return new Response(obj.body, {
        status: 200,
        headers: {
          ...CORS_HEADERS,
          'Cache-Control': 'public, max-age=60',
        },
      });
    }
  }

  const { assetsOrigin } = getDomainConfig(env);
  const fallback = await fetch(`${assetsOrigin}/releases/latest.json`).catch(
    () => null
  );
  if (fallback && fallback.ok) {
    return new Response(fallback.body, {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': 'public, max-age=60',
      },
    });
  }

  return new Response(
    JSON.stringify({
      version: '1.0.32',
      notes: 'Taffarus multi-platform release',
      android: { version_code: 10032, apk_url: 'https://github.com/zainaxes/lawaih/releases/latest/download/Lawaih-Android.apk' },
      platforms: {},
    }),
    {
      status: 200,
      headers: {
        ...CORS_HEADERS,
        'Cache-Control': 'no-store',
      },
    }
  );
}
