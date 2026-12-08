/**
 * Cloudflare Pages Function: GET /api/media?url=<encoded_media_url>
 *
 * SSRF-safe Range-supporting audio & PDF streaming proxy for Cloudflare Pages.
 */

const MAX_REDIRECTS = 5;
const REDIRECT_CACHE_TTL_MS = 10 * 60 * 1000;
const resolvedRedirectCache = new Map();

function getCachedRedirectTarget(rawSourceUrl) {
  const entry = resolvedRedirectCache.get(rawSourceUrl);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    resolvedRedirectCache.delete(rawSourceUrl);
    return null;
  }
  return entry.target;
}

function setCachedRedirectTarget(rawSourceUrl, targetUrl) {
  if (!targetUrl || rawSourceUrl === targetUrl.toString()) return;
  if (resolvedRedirectCache.size >= 200) {
    const firstKey = resolvedRedirectCache.keys().next().value;
    if (firstKey) resolvedRedirectCache.delete(firstKey);
  }
  resolvedRedirectCache.set(rawSourceUrl, {
    target: targetUrl,
    expiresAt: Date.now() + REDIRECT_CACHE_TTL_MS,
  });
}

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  'archive.org',
  'huggingface.co',
  'hf.co',
  'xethub.hf.co',
  'supabase.co',
  'r2.dev',
  'zainaxes.com',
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
  'qurango.net',
  'radiojar.com',
  'everyayah.com',
  'quran.com',
  'qurancdn.com',
  'alquran.cloud',
  'nooremadinah.net',
  'faizaneraza.org',
  'sunniport.com',
  'rehmani.net',
  'ghazali.org',
  'banglakitab.com',
];

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
};

function isPrivateOrBlockedHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true;
  if (host === '::1' || host === '0.0.0.0' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) return true;
  if (/^\d+(\.\d+)*$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) return true;
  if (host.startsWith('127.') || host.startsWith('10.') || host.startsWith('192.168.') || host.startsWith('169.254.') || /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)) return true;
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
  const allowed = ALLOWED_MEDIA_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  return allowed ? parsed : null;
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequest(context) {
  const { request } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), { status: 405, headers: CORS_HEADERS });
  }

  const reqUrl = new URL(request.url);
  const initialParsed = parseAllowlistedUrl(reqUrl.searchParams.get('url'));
  if (!initialParsed) {
    return new Response(JSON.stringify({ error: 'Invalid or disallowed media URL' }), {
      status: 400,
      headers: { 'Content-Type': 'application/json', ...CORS_HEADERS },
    });
  }
  const sourceKey = initialParsed.toString();
  let currentUrl = getCachedRedirectTarget(sourceKey) || initialParsed;

  const fwdHeaders = { 'User-Agent': 'LawaihAudioStream/1.0 (+https://lawaih.zainaxes.com)' };
  const rangeHeader = request.headers.get('range');
  if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
    fwdHeaders.Range = rangeHeader.trim();
  }

  let upstream = null;
  let usedCachedRedirect = currentUrl !== initialParsed;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    try {
      upstream = await fetch(currentUrl.toString(), {
        method: request.method,
        headers: fwdHeaders,
        redirect: 'manual',
      });
    } catch {
      if (usedCachedRedirect) {
        resolvedRedirectCache.delete(sourceKey);
        currentUrl = initialParsed;
        usedCachedRedirect = false;
        continue;
      }
      return new Response(JSON.stringify({ error: 'Upstream media fetch failed' }), { status: 502, headers: CORS_HEADERS });
    }
    if (upstream.status >= 300 && upstream.status < 400) {
      const loc = upstream.headers.get('location');
      if (!loc || hop === MAX_REDIRECTS) {
        return new Response(JSON.stringify({ error: 'Too many redirects' }), { status: 502, headers: CORS_HEADERS });
      }
      const nextUrl = parseAllowlistedUrl(new URL(loc, currentUrl).toString());
      if (!nextUrl) {
        return new Response(JSON.stringify({ error: 'Disallowed redirect target' }), { status: 403, headers: CORS_HEADERS });
      }
      currentUrl = nextUrl;
      continue;
    }
    if (upstream.ok || upstream.status === 206) {
      setCachedRedirectTarget(sourceKey, currentUrl);
    }
    break;
  }

  if (!upstream || (!upstream.ok && upstream.status !== 206)) {
    return new Response(JSON.stringify({ error: 'Media unavailable' }), {
      status: upstream && upstream.status === 404 ? 404 : 502,
      headers: CORS_HEADERS,
    });
  }

  const headers = new Headers({
    'Content-Type': (upstream.headers.get('content-type') || 'application/octet-stream').split(';')[0].trim(),
    'Cache-Control': 'public, max-age=86400',
    'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    'X-Content-Type-Options': 'nosniff',
    ...CORS_HEADERS,
  });
  if (upstream.headers.get('content-length')) headers.set('Content-Length', upstream.headers.get('content-length'));
  if (upstream.headers.get('content-range')) headers.set('Content-Range', upstream.headers.get('content-range'));
  if (reqUrl.searchParams.get('download') === '1') {
    const cleanName = (reqUrl.searchParams.get('filename') || 'lawaih-file')
      .replace(/[\r\n"\\/]+/g, '')
      .trim()
      .slice(0, 120) || 'lawaih-file';
    headers.set('Content-Disposition', `attachment; filename="${cleanName}"`);
  }

  return new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers,
  });
}
