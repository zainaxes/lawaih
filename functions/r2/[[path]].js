import { API_CORS_HEADERS } from '../../shared/edgeHelpers.js';

const MIME_BY_EXT = {
  pdf: 'application/pdf',
  mp3: 'audio/mpeg',
  m4a: 'audio/mp4',
  ogg: 'audio/ogg',
  opus: 'audio/opus',
  wav: 'audio/wav',
  flac: 'audio/flac',
  mp4: 'video/mp4',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  avif: 'image/avif',
  json: 'application/json; charset=utf-8',
};

function guessContentType(key, fallback) {
  if (fallback && fallback !== 'application/octet-stream') return fallback;
  const ext = String(key || '').split('.').pop().toLowerCase();
  return MIME_BY_EXT[ext] || fallback || 'application/octet-stream';
}

function parseRangeHeader(rawRange, size) {
  if (!rawRange || !Number.isFinite(size) || size <= 0) return null;
  const m = String(rawRange).trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!m) return { invalid: true };
  const startRaw = m[1];
  const endRaw = m[2];
  let start = 0;
  let end = size - 1;
  if (!startRaw && endRaw) {
    const suffix = Number(endRaw);
    if (!Number.isFinite(suffix) || suffix <= 0) return { invalid: true };
    start = Math.max(0, size - suffix);
  } else if (startRaw && !endRaw) {
    start = Number(startRaw);
  } else if (startRaw && endRaw) {
    start = Number(startRaw);
    end = Math.min(size - 1, Number(endRaw));
  } else {
    return { invalid: true };
  }
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || start >= size || end < start) {
    return { invalid: true };
  }
  return { offset: start, length: end - start + 1, start, end };
}

export async function onRequestOptions() {
  return new Response(null, {
    status: 204,
    headers: {
      ...API_CORS_HEADERS,
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    },
  });
}

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ error: 'Method not allowed' }), {
      status: 405,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...API_CORS_HEADERS },
    });
  }

  const rawSegments = Array.isArray(params?.path) ? params.path : [params?.path];
  const key = rawSegments
    .filter(Boolean)
    .map((s) => decodeURIComponent(String(s)))
    .join('/')
    .replace(/^\/+/, '');

  const buildFallbackManifest = () =>
    new Response(
      JSON.stringify(
        {
          version: 1,
          fallback: true,
          madinah: [
            { id: 'fb-madinah-1', url: '', posterUrl: 'https://lawaih.zainaxes.com/categories/naat-madinah.webp', durationSec: 18, width: 720, height: 1280 },
            { id: 'fb-madinah-2', url: '', posterUrl: 'https://lawaih.zainaxes.com/categories/madinah-courtyard.webp', durationSec: 18, width: 720, height: 1280 },
          ],
          makkah: [
            { id: 'fb-makkah-1', url: '', posterUrl: 'https://lawaih.zainaxes.com/categories/haramain-hajj.webp', durationSec: 18, width: 720, height: 1280 },
          ],
          mosque: [
            { id: 'fb-mosque-1', url: '', posterUrl: 'https://lawaih.zainaxes.com/categories/islamic-arch.webp', durationSec: 18, width: 720, height: 1280 },
            { id: 'fb-mosque-2', url: '', posterUrl: 'https://lawaih.zainaxes.com/categories/aulia-architecture.webp', durationSec: 18, width: 720, height: 1280 },
            { id: 'fb-mosque-3', url: '', posterUrl: 'https://lawaih.zainaxes.com/categories/azan-minaret.webp', durationSec: 18, width: 720, height: 1280 },
          ],
          nature: [
            { id: 'fb-nature-1', url: '', posterUrl: 'https://lawaih.zainaxes.com/categories/dua-ramzan.webp', durationSec: 18, width: 720, height: 1280 },
          ],
          rain: [
            { id: 'fb-rain-1', url: '', posterUrl: 'https://lawaih.zainaxes.com/categories/namaz-prayer.webp', durationSec: 18, width: 720, height: 1280 },
          ],
          night: [
            { id: 'fb-night-1', url: '', posterUrl: 'https://lawaih.zainaxes.com/categories/meraj-aqsa.webp', durationSec: 18, width: 720, height: 1280 },
          ],
          minimal: [],
        },
        null,
        2
      ),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'public, max-age=60',
          'Cross-Origin-Resource-Policy': 'cross-origin',
          ...API_CORS_HEADERS,
          'Access-Control-Allow-Origin': '*',
        },
      }
    );

  if (key === 'clips-bg/manifest.json' && !env?.LAWAIH_MEDIA) {
    return buildFallbackManifest();
  }

  if (!key || key.includes('..') || !env?.LAWAIH_MEDIA) {
    return new Response(JSON.stringify({ error: 'R2 object not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...API_CORS_HEADERS },
    });
  }

  const head = await env.LAWAIH_MEDIA.head(key);
  if (!head) {
    if (key === 'clips-bg/manifest.json') {
      return buildFallbackManifest();
    }
    return new Response(JSON.stringify({ error: 'Object not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...API_CORS_HEADERS },
    });
  }

  const totalSize = head.size;
  const contentType = guessContentType(key, head.httpMetadata?.contentType);
  const baseHeaders = {
    'Content-Type': contentType,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=31536000, immutable',
    'ETag': head.httpEtag,
    'X-Content-Type-Options': 'nosniff',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    ...API_CORS_HEADERS,
    'Access-Control-Allow-Origin': '*',
  };

  const rangeHeader = request.headers.get('range');
  const parsedRange = rangeHeader ? parseRangeHeader(rangeHeader, totalSize) : null;
  if (parsedRange?.invalid) {
    return new Response(null, {
      status: 416,
      headers: { 'Content-Range': `bytes */${totalSize}`, ...API_CORS_HEADERS },
    });
  }

  if (request.method === 'HEAD') {
    if (parsedRange) {
      return new Response(null, {
        status: 206,
        headers: {
          ...baseHeaders,
          'Content-Length': String(parsedRange.length),
          'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
        },
      });
    }
    return new Response(null, {
      status: 200,
      headers: { ...baseHeaders, 'Content-Length': String(totalSize) },
    });
  }

  const obj = parsedRange
    ? await env.LAWAIH_MEDIA.get(key, { range: { offset: parsedRange.offset, length: parsedRange.length } })
    : await env.LAWAIH_MEDIA.get(key);

  if (!obj) {
    return new Response(JSON.stringify({ error: 'Object not found' }), {
      status: 404,
      headers: { 'Content-Type': 'application/json; charset=utf-8', ...API_CORS_HEADERS },
    });
  }

  if (parsedRange) {
    return new Response(obj.body, {
      status: 206,
      headers: {
        ...baseHeaders,
        'Content-Length': String(parsedRange.length),
        'Content-Range': `bytes ${parsedRange.start}-${parsedRange.end}/${totalSize}`,
      },
    });
  }

  return new Response(obj.body, {
    status: 200,
    headers: { ...baseHeaders, 'Content-Length': String(totalSize) },
  });
}
