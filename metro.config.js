const { getDefaultConfig } = require('expo/metro-config');
const { Readable } = require('stream');
const fs = require('fs');
const path = require('path');
const {
  handleDevLyricsRequest,
  handleDevPatchDuration,
} = require('./scripts/lyricsEngine');
const {
  handleDevOnboardingScholars,
  handleDevOnboardingLanguages,
  handleDevPersonalizedFeed,
} = require('./scripts/onboardingEngine');
const { handleDevBookCover } = require('./scripts/bookCoverProxy');

const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;

const ALLOWED_IMAGE_HOST_SUFFIXES = [
  'archive.org',
  'huggingface.co',
  'hf.co',
  'xethub.hf.co',
  'supabase.co',
  'r2.dev',
  'taffarus.com',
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

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  ...ALLOWED_IMAGE_HOST_SUFFIXES,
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
];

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

function parseAllowlistedUrl(rawUrl, allowlist) {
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
  const allowed = allowlist.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  if (!allowed) return null;
  if (parsed.pathname.startsWith('/api/art/')) return null;
  return parsed;
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(body));
}

async function fetchSafeRedirects(initialUrl, allowlist, fetchInit, timeoutMs) {
  let currentUrl = initialUrl;
  let upstream = null;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      upstream = await fetch(currentUrl.toString(), {
        ...fetchInit,
        redirect: 'manual',
        signal: controller.signal,
      });
    } catch {
      clearTimeout(timer);
      return { errorStatus: 502, errorMessage: 'Upstream fetch failed' };
    } finally {
      clearTimeout(timer);
    }

    if (upstream.status >= 300 && upstream.status < 400) {
      const loc = upstream.headers.get('location');
      if (!loc || hop === MAX_REDIRECTS) {
        return { errorStatus: 502, errorMessage: 'Too many redirects' };
      }
      let nextTarget;
      try {
        nextTarget = new URL(loc, currentUrl).toString();
      } catch {
        return { errorStatus: 502, errorMessage: 'Invalid redirect URL' };
      }
      currentUrl = parseAllowlistedUrl(nextTarget, allowlist);
      if (!currentUrl) {
        return { errorStatus: 403, errorMessage: 'Disallowed redirect target' };
      }
      continue;
    }
    break;
  }
  return { upstream };
}

async function handleDevImageProxy(req, res) {
  const reqUrl = new URL(req.url, 'http://localhost:3000');
  const initialUrl = parseAllowlistedUrl(
    reqUrl.searchParams.get('url'),
    ALLOWED_IMAGE_HOST_SUFFIXES
  );
  if (!initialUrl) {
    return sendJson(res, 400, { error: 'Invalid or disallowed image URL' });
  }

  const { upstream, errorStatus, errorMessage } = await fetchSafeRedirects(
    initialUrl,
    ALLOWED_IMAGE_HOST_SUFFIXES,
    {
      method: 'GET',
      headers: {
        'User-Agent': 'TaffarusMediaProxy/1.0 (+https://taffarus.com)',
        Accept: 'image/avif,image/webp,image/apng,image/jpeg,image/png,*/*;q=0.8',
      },
    },
    8000
  );

  if (errorStatus) return sendJson(res, errorStatus, { error: errorMessage });
  if (!upstream || !upstream.ok) {
    return sendJson(res, upstream && upstream.status === 404 ? 404 : 502, {
      error: `Upstream returned HTTP ${upstream ? upstream.status : 502}`,
    });
  }

  const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('image/') || contentType.includes('svg')) {
    return sendJson(res, 415, { error: 'Upstream response is not a safe raster image' });
  }

  const declaredLen = Number(upstream.headers.get('content-length') || 0);
  if (declaredLen > MAX_IMAGE_BYTES) {
    return sendJson(res, 413, { error: 'Image exceeds maximum size limit' });
  }

  const buf = Buffer.from(await upstream.arrayBuffer());
  if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) {
    return sendJson(res, 413, { error: 'Invalid image payload size' });
  }

  res.writeHead(200, {
    'Content-Type': contentType.split(';')[0].trim(),
    'Content-Length': String(buf.length),
    'Cache-Control': 'public, max-age=2592000, stale-while-revalidate=86400',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(buf);
}

async function handleDevMediaProxy(req, res) {
  const reqUrl = new URL(req.url, 'http://localhost:3000');
  const initialUrl = parseAllowlistedUrl(
    reqUrl.searchParams.get('url'),
    ALLOWED_MEDIA_HOST_SUFFIXES
  );
  if (!initialUrl) {
    return sendJson(res, 400, { error: 'Invalid or disallowed media URL' });
  }

  const headers = {
    'User-Agent': 'TaffarusAudioStream/1.0 (+https://taffarus.com)',
  };
  if (req.headers.range && /^bytes=\d*-\d*$/i.test(String(req.headers.range).trim())) {
    headers.Range = String(req.headers.range).trim();
  }

  const { upstream, errorStatus, errorMessage } = await fetchSafeRedirects(
    initialUrl,
    ALLOWED_MEDIA_HOST_SUFFIXES,
    {
      method: req.method === 'HEAD' ? 'HEAD' : 'GET',
      headers,
    },
    15000
  );

  if (errorStatus) return sendJson(res, errorStatus, { error: errorMessage });
  if (!upstream || (!upstream.ok && upstream.status !== 206)) {
    return sendJson(res, upstream && upstream.status === 404 ? 404 : 502, {
      error: `Upstream media returned HTTP ${upstream ? upstream.status : 502}`,
    });
  }

  const ct = (upstream.headers.get('content-type') || 'application/octet-stream').toLowerCase();
  const isSafeMedia =
    ct.startsWith('audio/') ||
    ct.startsWith('video/') ||
    ct.startsWith('application/pdf') ||
    ct.startsWith('application/octet-stream') ||
    ct.startsWith('binary/octet-stream') ||
    ct.includes('mpegurl') ||
    ct.includes('ogg');

  if (!isSafeMedia) {
    return sendJson(res, 415, { error: 'Unsupported media content type' });
  }

  const outHeaders = {
    'Content-Type': ct.split(';')[0].trim(),
    'Cache-Control': 'public, max-age=86400',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    'Accept-Ranges': upstream.headers.get('accept-ranges') || 'bytes',
  };
  if (upstream.headers.get('content-length')) {
    outHeaders['Content-Length'] = upstream.headers.get('content-length');
  }
  if (upstream.headers.get('content-range')) {
    outHeaders['Content-Range'] = upstream.headers.get('content-range');
  }
  if (reqUrl.searchParams.get('download') === '1') {
    const rawName = String(reqUrl.searchParams.get('filename') || 'taffarus-audio.mp3')
      .replace(/[\r\n"\\/]+/g, '')
      .trim()
      .slice(0, 120) || 'taffarus-audio.mp3';
    outHeaders['Content-Disposition'] = `attachment; filename="${rawName}"`;
  }

  res.writeHead(upstream.status, outHeaders);
  if (req.method === 'HEAD' || !upstream.body) {
    res.end();
    return;
  }

  const nodeStream = Readable.fromWeb(upstream.body);
  nodeStream.on('error', () => {
    if (!res.writableEnded) res.end();
  });
  nodeStream.pipe(res);
}

const config = getDefaultConfig(__dirname);

const PUBLIC_DIR = path.resolve(__dirname, 'public');

const STATIC_MIME_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.ttf': 'font/ttf',
  '.wasm': 'application/wasm',
};

function tryServePublicFile(cleanPath, res) {
  let decodedPath;
  try {
    decodedPath = decodeURIComponent(cleanPath || '');
  } catch {
    return false;
  }
  if (!decodedPath || decodedPath === '/' || decodedPath.includes('\0')) {
    return false;
  }
  const rel = decodedPath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, rel);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep)) {
    return false;
  }
  try {
    const stat = fs.statSync(resolved);
    if (!stat.isFile()) return false;
    const ext = path.extname(resolved).toLowerCase();
    const contentType =
      cleanPath === '/manifest.json'
        ? 'application/manifest+json; charset=utf-8'
        : STATIC_MIME_TYPES[ext] || 'application/octet-stream';
    const data = fs.readFileSync(resolved);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': String(data.length),
      'Cache-Control':
        cleanPath === '/sw.js' ? 'no-cache' : 'public, max-age=86400',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(data);
    return true;
  } catch {
    return false;
  }
}

const LIVE_API_ORIGIN = 'https://taffarus.com';

async function readReqBodyBuffer(req) {
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  return chunks.length > 0 ? Buffer.concat(chunks) : undefined;
}

async function handleDevLiveApiProxy(req, res) {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, HEAD, POST, PUT, PATCH, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Lawaih-User, Range, If-Range',
    });
    res.end();
    return true;
  }

  const targetUrl = `${LIVE_API_ORIGIN}${req.url}`;
  const fwdHeaders = {};
  for (const key of ['range', 'if-range', 'authorization', 'x-lawaih-user', 'accept', 'content-type']) {
    if (req.headers[key]) fwdHeaders[key] = req.headers[key];
  }
  fwdHeaders['user-agent'] = 'TaffarusDevProxy/1.0';

  const method = (req.method || 'GET').toUpperCase();
  const body = method !== 'GET' && method !== 'HEAD' ? await readReqBodyBuffer(req) : undefined;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const upstream = await fetch(targetUrl, {
      method,
      headers: fwdHeaders,
      body,
      redirect: 'follow',
      signal: controller.signal,
    });
    clearTimeout(timer);

    const outHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
    };
    for (const h of [
      'content-type',
      'content-length',
      'content-range',
      'accept-ranges',
      'cache-control',
      'etag',
      'last-modified',
    ]) {
      const val = upstream.headers.get(h);
      if (val) outHeaders[h] = val;
    }

    res.writeHead(upstream.status, outHeaders);
    if (method === 'HEAD' || upstream.status === 204 || !upstream.body) {
      res.end();
      return true;
    }

    const nodeStream = Readable.fromWeb(upstream.body);
    nodeStream.on('error', () => {
      if (!res.writableEnded) res.end();
    });
    res.on('close', () => {
      nodeStream.destroy();
    });
    nodeStream.pipe(res);
    return true;
  } catch {
    clearTimeout(timer);
    return false;
  }
}

config.server = {
  ...config.server,
  enhanceMiddleware: (metroMiddleware) => {
    return (req, res, next) => {
      const cleanPath = (req.url || '').split('?')[0];
      if (
        (req.method === 'GET' || req.method === 'HEAD') &&
        tryServePublicFile(cleanPath, res)
      ) {
        return;
      }
      if (
        (req.method === 'GET' || req.method === 'HEAD') &&
        req.url &&
        req.url.startsWith('/assets/') &&
        /\.(?:ttf|woff2?)(?:[&#]|$)/i.test(req.url)
      ) {
        const fontMatch = req.url.match(/\/([A-Za-z0-9_-]+\.(?:ttf|woff2?))(?:[&#]|$)/i);
        if (fontMatch && tryServePublicFile(`/fonts/${fontMatch[1]}`, res)) {
          return;
        }
      }
      if (req.url && (req.url === '/api/img' || req.url.startsWith('/api/img?'))) {
        handleDevImageProxy(req, res).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { error: 'Image proxy error' });
        });
        return;
      }
      if (req.url && (req.url === '/api/book-cover' || req.url.startsWith('/api/book-cover?'))) {
        handleDevBookCover(req, res).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { error: 'Book cover proxy error' });
        });
        return;
      }
      if (req.url && (req.url === '/api/media' || req.url.startsWith('/api/media?'))) {
        handleDevMediaProxy(req, res).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { error: 'Media proxy error' });
        });
        return;
      }
      if (
        req.url &&
        (req.url.startsWith('/api/clips/') ||
          req.url.startsWith('/api/lamhat/') ||
          req.url.startsWith('/api/stream/') ||
          req.url.startsWith('/api/search/voice') ||
          req.url.startsWith('/api/identify/') ||
          req.url.startsWith('/api/categories/') ||
          req.url.startsWith('/api/uploads/') ||
          req.url.startsWith('/api/profile/') ||
          req.url === '/api/check-update' ||
          req.url.startsWith('/api/check-update?') ||
          req.url === '/releases/latest.json' ||
          req.url.startsWith('/releases/latest.json?') ||
          req.url === '/ota/manifest.json' ||
          req.url.startsWith('/ota/manifest.json?'))
      ) {
        handleDevLiveApiProxy(req, res)
          .then((ok) => {
            if (!ok && !res.headersSent) {
              sendJson(res, 502, { error: 'Live API proxy unavailable' });
            }
          })
          .catch(() => {
            if (!res.headersSent) sendJson(res, 502, { error: 'Live API proxy error' });
          });
        return;
      }
      if (req.url && req.url.startsWith('/api/lyrics/')) {
        handleDevLiveApiProxy(req, res)
          .then((ok) => {
            if (ok) return;
            const parsedReqUrl = new URL(req.url, 'http://localhost:3000');
            const trackId = decodeURIComponent(
              parsedReqUrl.pathname.replace(/^\/api\/lyrics\//, '').split('/')[0] || ''
            );
            return handleDevLyricsRequest(
              req,
              res,
              trackId,
              parsedReqUrl,
              (url) => Boolean(parseAllowlistedUrl(url, ALLOWED_MEDIA_HOST_SUFFIXES))
            );
          })
          .catch(() => {
            if (!res.headersSent) sendJson(res, 500, { error: 'Lyrics engine error' });
          });
        return;
      }
      if (
        req.method === 'PATCH' &&
        req.url &&
        /^\/api\/tracks\/[^/?#]+\/duration(?:\?|$)/.test(req.url)
      ) {
        const parsedReqUrl = new URL(req.url, 'http://localhost:3000');
        const parts = parsedReqUrl.pathname.split('/').filter(Boolean);
        const trackId = decodeURIComponent(parts[2] || '');
        handleDevPatchDuration(req, res, trackId).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { error: 'Duration update error' });
        });
        return;
      }
      if (req.url && (req.url === '/api/onboarding/scholars' || req.url.startsWith('/api/onboarding/scholars?'))) {
        handleDevOnboardingScholars(req, res).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { error: 'Onboarding scholars error' });
        });
        return;
      }
      if (req.url && (req.url === '/api/onboarding/languages' || req.url.startsWith('/api/onboarding/languages?'))) {
        handleDevOnboardingLanguages(req, res).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { error: 'Onboarding languages error' });
        });
        return;
      }
      if (req.url && (req.url === '/api/feed/personalized' || req.url.startsWith('/api/feed/personalized?'))) {
        handleDevPersonalizedFeed(req, res).catch(() => {
          if (!res.headersSent) sendJson(res, 500, { error: 'Personalized feed error' });
        });
        return;
      }
      if (req.url && (req.url === '/api/search/trending' || req.url.startsWith('/api/search/trending?'))) {
        sendJson(res, 200, {
          top_searches: [
            { term: 'Surah Al-Kahf', velocity_score: 98, source: 'global_trending' },
            { term: 'Surah Ar-Rahman', velocity_score: 95, source: 'global_trending' },
            { term: 'Surah Yaseen', velocity_score: 93, source: 'global_trending' },
            { term: 'Owais Raza Qadri', velocity_score: 90, source: 'global_trending' },
            { term: 'Mufti Akmal', velocity_score: 88, source: 'global_trending' },
            { term: 'Durood Shareef', velocity_score: 86, source: 'global_trending' },
            { term: 'Bahar-e-Shariat', velocity_score: 84, source: 'global_trending' },
            { term: 'Subah Sham Azkar', velocity_score: 82, source: 'global_trending' },
          ],
          recommended_for_you: [],
          source: 'global_fallback',
        });
        return;
      }
      if (req.url === '/api/health') {
        sendJson(res, 200, { ok: true, app: 'Taffarus', mode: 'dev-metro' });
        return;
      }
      if (req.url && (req.url === '/api/check-update' || req.url.startsWith('/api/check-update?'))) {
        sendJson(res, 200, {
          id: 'com.zainaxes.lawaih',
          latestVersionCode: 1,
          latestVersionName: '1.0.0',
          updateAvailable: false,
          releaseNotes: 'Taffarus production web & Android build.',
        });
        return;
      }
      return metroMiddleware(req, res, next);
    };
  },
};

const escapeRegex = (str) => str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const projectRootPattern = escapeRegex(path.resolve(__dirname));
const extraBlockList = [
  '.cache',
  '.playwright-cli',
  'android',
  'src-tauri',
  'backups',
  'dist',
  'worker',
  'functions',
  'ml',
].map((dir) => new RegExp(`^${projectRootPattern}[/\\\\]${escapeRegex(dir)}(?:[/\\\\].*)?$`));

const existingBlockList = config.resolver?.blockList;
const normalizedExisting = Array.isArray(existingBlockList)
  ? existingBlockList
  : existingBlockList
    ? [existingBlockList]
    : [];

config.resolver = {
  ...config.resolver,
  blockList: [...normalizedExisting, ...extraBlockList],
};

module.exports = config;
