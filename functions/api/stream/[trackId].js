/**
 * Cloudflare Pages Function: GET/HEAD /api/stream/:trackId
 *
 * Eliminates the upstream Worker's 5-miss sequential R2 key loop:
 *  1. Edge-caches track audio metadata (`audio_64k_url`, `audio_320k_url`, `r2_audio_url`,
 *     `r2_hot_key`) from Supabase `public_verified_tracks` for 10 minutes in `caches.default`.
 *  2. Resolves the optimal URL for the requested `tier` (`low` -> 64k, default -> 320k,
 *     preferring `r2_hot_key` / `r2_audio_url` when available) and streams directly with full
 *     HTTP `Range` / `206 Partial Content` forwarding.
 *  3. Falls back cleanly to `${WORKER_ORIGIN}/api/stream/:trackId` only if Supabase lookup
 *     yields no playable URL or the direct origin fails.
 */

const WORKER_ORIGIN = 'https://lawaih.help-zyd.workers.dev';
const MEDIA_ORIGIN = 'https://lawaihmedia.zainaxes.com';
const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const ALLOWED_ORIGINS = new Set([
  'https://lawaih.zainaxes.com',
  'https://creator.lawaih.zainaxes.com',
  'https://localhost',
  'http://localhost',
  'http://localhost:3000',
  'http://localhost:8081',
  'capacitor://localhost',
  'tauri://localhost',
  'http://tauri.localhost',
  'https://tauri.localhost',
]);

function buildCorsHeaders(request) {
  const origin = request.headers.get('Origin') || '';
  const allowOrigin =
    ALLOWED_ORIGINS.has(origin) || origin.endsWith('.zainaxes.com')
      ? origin
      : 'https://lawaih.zainaxes.com';
  return {
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
    'Access-Control-Allow-Headers': 'Range, If-Range, Accept, Authorization, X-Lawaih-User',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
    Vary: 'Origin',
  };
}

async function fetchWithTimeout(url, init, timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

async function resolveTrackAudioMeta(trackId, env, originUrl, cache, waitUntil) {
  const safeId = encodeURIComponent(trackId);
  const metaCacheKey = new Request(`${originUrl}/__edge_cache/stream_meta_v1/${safeId}`, {
    method: 'GET',
  });

  if (cache) {
    try {
      const hit = await cache.match(metaCacheKey);
      if (hit) {
        if (hit.status === 204) return null;
        return await hit.json().catch(() => null);
      }
    } catch {
      // ignore cache errors
    }
  }

  const base = (env && env.SUPABASE_URL) || DEFAULT_SUPABASE_URL;
  const key = (env && env.SUPABASE_ANON_KEY) || DEFAULT_SUPABASE_ANON_KEY;
  const sbHeaders = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    Accept: 'application/json',
  };

  let row = null;
  const queries = [
    `${base}/rest/v1/public_verified_tracks?id=eq.${safeId}&select=id,audio_64k_url,audio_320k_url,r2_audio_url,r2_hot_key&limit=1`,
    `${base}/rest/v1/public_verified_tracks?id=eq.${safeId}&select=id,audio_64k_url,audio_320k_url&limit=1`,
  ];

  for (const queryUrl of queries) {
    try {
      const res = await fetchWithTimeout(queryUrl, { headers: sbHeaders }, 2500);
      if (res.ok) {
        const rows = await res.json().catch(() => []);
        if (Array.isArray(rows) && rows.length > 0) {
          row = rows[0];
        }
        break;
      }
      // 400 indicates unknown column on the view -> retry narrower select
      if (res.status !== 400) break;
    } catch {
      break;
    }
  }

  if (row && cache && typeof waitUntil === 'function') {
    waitUntil(
      cache.put(
        metaCacheKey,
        new Response(JSON.stringify(row), {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=600',
          },
        })
      )
    );
  } else if (!row && cache && typeof waitUntil === 'function') {
    waitUntil(
      cache.put(
        metaCacheKey,
        new Response(null, {
          status: 204,
          headers: { 'Cache-Control': 'public, max-age=60' },
        })
      )
    );
  }

  return row;
}

function pickAudioCandidateUrls(meta, tier) {
  if (!meta) return [];
  const candidates = [];
  if (typeof meta.r2_hot_key === 'string' && meta.r2_hot_key.trim()) {
    const cleanKey = meta.r2_hot_key.trim().replace(/^\/+/, '');
    candidates.push(`${MEDIA_ORIGIN}/${cleanKey}`);
  }
  if (typeof meta.r2_audio_url === 'string' && meta.r2_audio_url.startsWith('http')) {
    candidates.push(meta.r2_audio_url.trim());
  }
  const lowUrl = typeof meta.audio_64k_url === 'string' && meta.audio_64k_url.startsWith('http')
    ? meta.audio_64k_url.trim()
    : '';
  const highUrl = typeof meta.audio_320k_url === 'string' && meta.audio_320k_url.startsWith('http')
    ? meta.audio_320k_url.trim()
    : '';

  if (tier === 'low') {
    if (lowUrl) candidates.push(lowUrl);
    if (highUrl) candidates.push(highUrl);
  } else {
    if (highUrl) candidates.push(highUrl);
    if (lowUrl) candidates.push(lowUrl);
  }

  return Array.from(new Set(candidates));
}

function buildStreamResponse(request, upstreamRes) {
  const corsHeaders = buildCorsHeaders(request);
  const headers = new Headers(corsHeaders);
  const passthrough = [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
    'etag',
    'last-modified',
  ];
  for (const name of passthrough) {
    const val = upstreamRes.headers.get(name);
    if (val) headers.set(name, val);
  }
  if (!headers.has('accept-ranges')) {
    headers.set('Accept-Ranges', 'bytes');
  }
  if (!headers.has('content-type')) {
    headers.set('Content-Type', 'audio/mpeg');
  }
  headers.set('Cache-Control', 'public, max-age=86400');
  headers.set('X-Content-Type-Options', 'nosniff');

  return new Response(request.method === 'HEAD' ? null : upstreamRes.body, {
    status: upstreamRes.status,
    statusText: upstreamRes.statusText,
    headers,
  });
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
}

async function handleStreamRequest(context) {
  const { request, params, env, waitUntil } = context;
  const corsHeaders = buildCorsHeaders(request);
  const trackId = String(params?.trackId || '').trim();
  if (!trackId) {
    return new Response(JSON.stringify({ ok: false, error: 'Missing trackId' }), {
      status: 400,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8' },
    });
  }

  const incomingUrl = new URL(request.url);
  const tier = (incomingUrl.searchParams.get('tier') || 'high').toLowerCase();
  const rangeHeader = request.headers.get('Range');
  const ifRangeHeader = request.headers.get('If-Range');
  const forwardHeaders = new Headers();
  if (rangeHeader) forwardHeaders.set('Range', rangeHeader);
  if (ifRangeHeader) forwardHeaders.set('If-Range', ifRangeHeader);

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const meta = await resolveTrackAudioMeta(trackId, env, incomingUrl.origin, cache, waitUntil);
  const candidates = pickAudioCandidateUrls(meta, tier);

  for (const targetUrl of candidates) {
    try {
      const upstreamRes = await fetchWithTimeout(
        targetUrl,
        {
          method: request.method === 'HEAD' ? 'HEAD' : 'GET',
          headers: forwardHeaders,
          redirect: 'follow',
        },
        8000
      );
      if (upstreamRes.ok || upstreamRes.status === 206) {
        return buildStreamResponse(request, upstreamRes);
      }
    } catch {
      // try next candidate URL
    }
  }

  // Fallback to upstream Worker stream endpoint if direct resolution failed
  try {
    const workerUrl = `${WORKER_ORIGIN}/api/stream/${encodeURIComponent(trackId)}${incomingUrl.search}`;
    const workerRes = await fetchWithTimeout(
      workerUrl,
      {
        method: request.method === 'HEAD' ? 'HEAD' : 'GET',
        headers: forwardHeaders,
        redirect: 'follow',
      },
      10000
    );
    if (workerRes.ok || workerRes.status === 206) {
      return buildStreamResponse(request, workerRes);
    }
    return new Response(workerRes.body, {
      status: workerRes.status,
      headers: { ...corsHeaders, 'Content-Type': workerRes.headers.get('content-type') || 'application/json' },
    });
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Audio stream unavailable' }), {
      status: 502,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }
}

export async function onRequestGet(context) {
  return handleStreamRequest(context);
}

export async function onRequestHead(context) {
  return handleStreamRequest(context);
}
