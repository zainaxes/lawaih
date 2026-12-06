/**
 * Cloudflare Pages Function: GET /api/img?url=<encoded_https_url>
 *
 * SSRF-safe image proxy with 30-day Cloudflare Edge caching so scholar portraits,
 * book covers (Archive.org, HuggingFace waqfeya-library, Wikimedia, YouTube, etc.)
 * load with zero CORS, mixed-content, or hotlink 403 failures on Cloudflare Pages.
 */

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

const ALLOWED_IMAGE_HOST_SUFFIXES = [
  'archive.org',
  'huggingface.co',
  'hf.co',
  'xethub.hf.co',
  'supabase.co',
  'r2.dev',
  'zainaxes.com',
  'wikimedia.org',
  'wikipedia.org',
  'alahazrat.net',
  'alahazrat.info',
  'dawateislami.net',
  'mp3quran.net',
  'quranicaudio.com',
  'islamic.network',
  'naataudio.com',
  'marfat.com',
  'online-home.ca',
  'razaacademy.com',
  'al-islam.org',
  'islamweb.net',
  'sunnah.com',
  'ytimg.com',
  'googleusercontent.com',
  'ggpht.com',
  'unsplash.com',
  'rehmani.net',
  'ghazali.org',
  'banglakitab.com',
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function isPrivateOrBlockedHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (
    host === '::1' ||
    host === '0.0.0.0' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }
  if (/^\d+(\.\d+)*$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  if (
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return true;
  }
  return false;
}

function parseAllowlistedUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrBlockedHost(host)) return null;
  const allowed = ALLOWED_IMAGE_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  if (!allowed) return null;
  if (parsed.pathname.startsWith('/api/art/')) return null;
  return parsed;
}

function jsonErr(status, msg) {
  return new Response(JSON.stringify({ error: msg }), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...CORS_HEADERS,
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const { request } = context;
  const reqUrl = new URL(request.url);
  const initialUrl = parseAllowlistedUrl(reqUrl.searchParams.get('url'));
  if (!initialUrl) {
    return jsonErr(400, 'Invalid or disallowed image URL');
  }

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(reqUrl.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  let currentUrl = initialUrl;
  let upstream = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    try {
      upstream = await fetch(currentUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'LawaihMediaProxy/1.0 (+https://lawaih.zainaxes.com)',
          Accept: 'image/avif,image/webp,image/apng,image/jpeg,image/png,*/*;q=0.8',
        },
      });
    } catch {
      return jsonErr(502, 'Upstream image fetch failed');
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      const loc = upstream.headers.get('location');
      if (!loc || hop === MAX_REDIRECTS) {
        return jsonErr(502, 'Too many redirects');
      }
      let nextTarget;
      try {
        nextTarget = new URL(loc, currentUrl).toString();
      } catch {
        return jsonErr(502, 'Invalid redirect URL');
      }
      currentUrl = parseAllowlistedUrl(nextTarget);
      if (!currentUrl) {
        return jsonErr(403, 'Disallowed redirect target');
      }
      continue;
    }
    break;
  }

  if (!upstream || !upstream.ok) {
    return jsonErr(upstream && upstream.status === 404 ? 404 : 502, 'Upstream image unavailable');
  }

  const ct = (upstream.headers.get('content-type') || '').toLowerCase();
  if (!ct.startsWith('image/') || ct.includes('svg')) {
    return jsonErr(415, 'Upstream response is not a safe raster image');
  }

  const declaredLen = Number(upstream.headers.get('content-length') || 0);
  if (declaredLen > MAX_IMAGE_BYTES) {
    return jsonErr(413, 'Image exceeds size limit');
  }

  const bytes = await upstream.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    return jsonErr(413, 'Invalid image size');
  }

  const response = new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': ct.split(';')[0].trim(),
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=2592000, stale-while-revalidate=86400',
      'X-Content-Type-Options': 'nosniff',
      ...CORS_HEADERS,
    },
  });

  if (cache && context.waitUntil) {
    context.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

export async function onRequestHead(context) {
  const res = await onRequestGet(context);
  return new Response(null, {
    status: res.status,
    headers: res.headers,
  });
}

