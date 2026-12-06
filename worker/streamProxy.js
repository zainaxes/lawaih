/**
 * Lawaih Phase 0 — Hot-Tier LAWAIH_R2 + Cold-Tier Internet Archive Stream Proxy
 * Route: GET /api/v1/stream/:trackId?tier=auto|low|high
 *
 * NEVER exposes raw archive.org URLs to Web or Android clients.
 *
 * 3-Tier Resolution Waterfall:
 *  - Tier 1 (Hot-Tier LAWAIH_R2, <50ms): Streams `r2_hot_key` (or `hot/<tier>/<trackId>`)
 *    with full HTTP 206 Byte-Range, Accept-Ranges, Content-Range & 24h Cache-Control.
 *  - Tier 2 (Cached Direct IA Node): Reads resolved direct storage host (`ia80xxxx.us.archive.org/...`)
 *    from Cloudflare Edge Cache (6-hour TTL) to bypass Archive.org's slow 302 redirect hop.
 *  - Tier 3 (Cold-Tier Archive.org Resolve & Proxy): Resolves `https://archive.org/download/<id>/<file>`
 *    (choosing `ia_file_low` when `tier=low`, else `ia_file_master`), caches the direct node URL,
 *    and proxies the client's exact `Range` header cleanly with Web Audio API CORS headers.
 *  - Async Hot-Tier Promotion (`promoteToHotR2` via `ctx.waitUntil`): Copies hot/featured/Al-Kahf
 *    tracks once into `LAWAIH_R2` (`hot/<tier>/<trackId>`) with a 30-day TTL.
 */

import { UUID_RE, supabaseServiceFetch } from './authMiddleware.js';
import { checkStreamRateLimit, verifySignedStreamToken } from './streamGuard.js';

const STREAM_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Range, Content-Type',
  'Access-Control-Expose-Headers': 'Content-Range, Accept-Ranges, Content-Length, Content-Type',
  'X-Content-Type-Options': 'nosniff',
};

const IA_IDENTIFIER_RE = /^[a-zA-Z0-9._-]{3,120}$/;
const HOT_PROMOTE_THRESHOLD = 25;
const HOT_TTL_DAYS = 30;
const IA_NODE_CACHE_TTL_SEC = 6 * 3600;
const MAX_PROMOTE_BYTES = 120 * 1024 * 1024; // 120 MB safety cap

const ALLOWED_STREAM_HOSTS = [
  'archive.org',
  'r2.dev',
  'zainaxes.com',
  'quranicaudio.com',
  'mp3quran.net',
  'islamic.network',
  'qurancdn.com',
  'everyayah.com',
  'dawateislami.net',
  'alahazrat.net',
  'naataudio.com',
];

export function isValidIaIdentifier(id) {
  return typeof id === 'string' && IA_IDENTIFIER_RE.test(id) && !id.includes('..');
}

export function isSafeIaFilename(file) {
  if (typeof file !== 'string' || file.length < 1 || file.length > 260) return false;
  if (file.includes('..') || file.includes('\\') || file.startsWith('/') || /[\u0000-\u001F\u007F]/.test(file)) {
    return false;
  }
  return true;
}

/**
 * Pure SSRF-safe upstream host checker (exported for automated tests).
 */
export function isAllowedStreamUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) return false;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
  if (parsed.username || parsed.password) return false;
  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host === '::1' ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('fe80:')
  ) {
    return false;
  }
  return ALLOWED_STREAM_HOSTS.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

/**
 * Parses a single HTTP `Range: bytes=start-end` header cleanly (exported for testing).
 */
export function parseSingleByteRange(rangeHeader, totalSize = null) {
  if (!rangeHeader || typeof rangeHeader !== 'string') return null;
  const m = rangeHeader.trim().match(/^bytes=(\d*)-(\d*)$/i);
  if (!m) return null;
  const startRaw = m[1];
  const endRaw = m[2];
  if (!startRaw && !endRaw) return null;

  if (!startRaw && endRaw && totalSize) {
    const suffix = Number.parseInt(endRaw, 10);
    if (!Number.isFinite(suffix) || suffix <= 0) return null;
    const start = Math.max(0, totalSize - suffix);
    return { offset: start, length: totalSize - start, start, end: totalSize - 1 };
  }

  const start = Number.parseInt(startRaw, 10);
  if (!Number.isFinite(start) || start < 0) return null;
  if (totalSize !== null && start >= totalSize) return null;
  const end = endRaw ? Number.parseInt(endRaw, 10) : totalSize ? totalSize - 1 : undefined;
  if (end !== undefined && (!Number.isFinite(end) || end < start)) return null;

  const clampedEnd = totalSize && end !== undefined ? Math.min(totalSize - 1, end) : end;
  const length = clampedEnd !== undefined ? clampedEnd - start + 1 : undefined;
  return { offset: start, length, start, end: clampedEnd };
}

/**
 * Pure tier & source selection planner (exported for automated verification).
 */
export function selectStreamSource(track, requestedTier = 'auto', nowMs = Date.now()) {
  const tier = requestedTier === 'low' || requestedTier === 'high' ? requestedTier : 'high';
  const r2ExpiryMs = track?.r2_hot_expires_at ? Date.parse(track.r2_hot_expires_at) : 0;
  if (track?.r2_hot_key && (!r2ExpiryMs || r2ExpiryMs > nowMs)) {
    return { mode: 'r2_hot', tier, r2Key: track.r2_hot_key };
  }

  if (isValidIaIdentifier(track?.ia_identifier)) {
    const chosenFile =
      tier === 'low' && isSafeIaFilename(track.ia_file_low)
        ? track.ia_file_low
        : isSafeIaFilename(track.ia_file_master)
          ? track.ia_file_master
          : isSafeIaFilename(track.ia_file_low)
            ? track.ia_file_low
            : null;
    if (chosenFile) {
      const encodedFile = chosenFile.split('/').map(encodeURIComponent).join('/');
      return {
        mode: 'internet_archive',
        tier,
        iaIdentifier: track.ia_identifier,
        iaFile: chosenFile,
        archiveDownloadUrl: `https://archive.org/download/${encodeURIComponent(track.ia_identifier)}/${encodedFile}`,
      };
    }
  }

  const fallbackUrl =
    tier === 'low'
      ? track?.audio_64k_url || track?.audio_320k_url
      : track?.audio_320k_url || track?.audio_64k_url;
  if (fallbackUrl && isAllowedStreamUrl(fallbackUrl)) {
    return { mode: 'canonical_proxy', tier, upstreamUrl: fallbackUrl };
  }

  return { mode: 'none', tier };
}

function guessAudioContentType(keyOrUrl) {
  const s = String(keyOrUrl || '').toLowerCase();
  if (s.endsWith('.opus') || s.endsWith('.ogg')) return 'audio/ogg; codecs=opus';
  if (s.endsWith('.m4a') || s.endsWith('.mp4')) return 'audio/mp4';
  if (s.endsWith('.flac')) return 'audio/flac';
  if (s.endsWith('.pdf')) return 'application/pdf';
  return 'audio/mpeg';
}

async function resolveCachedDirectIaNode(archiveDownloadUrl) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(`https://ia-node-cache.lawaih.internal/${encodeURIComponent(archiveDownloadUrl)}`);

  if (cache) {
    const hit = await cache.match(cacheKey).catch(() => null);
    if (hit) {
      const resolved = (await hit.text()).trim();
      if (isAllowedStreamUrl(resolved)) {
        return { url: resolved, fromCache: true };
      }
    }
  }

  // Follow Archive.org 302 hop once with HEAD/GET manual redirect to learn direct node (`ia80xxxx.us.archive.org/...`)
  let current = archiveDownloadUrl;
  for (let hop = 0; hop < 4; hop += 1) {
    if (!isAllowedStreamUrl(current)) break;
    const probe = await fetch(current, {
      method: 'HEAD',
      redirect: 'manual',
      headers: { 'User-Agent': 'LawaihAudioProxy/1.0 (+https://lawaih.zainaxes.com)' },
    }).catch(() => null);
    if (!probe) break;

    if (probe.status >= 300 && probe.status < 400) {
      const loc = probe.headers.get('location');
      if (!loc) break;
      try {
        const nextUrl = new URL(loc, current).toString();
        if (!isAllowedStreamUrl(nextUrl)) break;
        current = nextUrl;
        continue;
      } catch {
        break;
      }
    }
    break;
  }

  if (cache && isAllowedStreamUrl(current)) {
    await cache
      .put(
        cacheKey,
        new Response(current, {
          headers: { 'Cache-Control': `public, max-age=${IA_NODE_CACHE_TTL_SEC}` },
        })
      )
      .catch(() => {});
  }

  return { url: current, fromCache: false };
}

/**
 * Asynchronous Hot-Tier R2 Promotion (invoked inside `ctx.waitUntil`).
 * Copies hot / featured / Surah Al-Kahf tracks once into `LAWAIH_R2` (`hot/<tier>/<trackId>`)
 * with a 30-day TTL so viral traffic never rate-limits Archive.org.
 */
export async function promoteToHotR2(env, track, tier, sourceUrl) {
  if (!env?.LAWAIH_R2 || !track?.id || !isAllowedStreamUrl(sourceUrl)) return false;

  const r2Key = `hot/${tier}/${track.id}`;
  try {
    const existing = await env.LAWAIH_R2.head(r2Key);
    if (!existing) {
      const upstream = await fetch(sourceUrl, {
        headers: { 'User-Agent': 'LawaihHotPromoter/1.0 (+https://lawaih.zainaxes.com)' },
      });
      if (!upstream.ok || !upstream.body) return false;
      const contentLen = Number(upstream.headers.get('content-length') || 0);
      if (contentLen > MAX_PROMOTE_BYTES) return false;

      await env.LAWAIH_R2.put(r2Key, upstream.body, {
        httpMetadata: {
          contentType: upstream.headers.get('content-type') || guessAudioContentType(sourceUrl),
          cacheControl: 'public, max-age=86400',
        },
        customMetadata: {
          trackId: track.id,
          tier,
          promotedAt: new Date().toISOString(),
        },
      });
    }

    const expiresAt = new Date(Date.now() + HOT_TTL_DAYS * 86_400_000).toISOString();
    await supabaseServiceFetch(env, `tracks?id=eq.${encodeURIComponent(track.id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        storage_provider: track.ia_identifier ? 'hybrid' : 'r2',
        r2_hot_key: r2Key,
        r2_hot_expires_at: expiresAt,
      }),
    }).catch(() => {});

    return true;
  } catch {
    return false;
  }
}

function shouldPromoteTrack(track) {
  if (!track) return false;
  if (track.is_featured) return true;
  if (track.surah_number === 18 || /al[-\s]?kahf/i.test(track.title || '')) return true;
  if (Number(track.hot_play_count || 0) >= HOT_PROMOTE_THRESHOLD) return true;
  return false;
}

async function streamFromR2(env, r2Key, rangeHeader, tierLabel) {
  if (!env?.LAWAIH_R2 || !r2Key) return null;

  const parsedRange = parseSingleByteRange(rangeHeader);
  const r2Opts = parsedRange
    ? {
        range:
          parsedRange.length !== undefined
            ? { offset: parsedRange.offset, length: parsedRange.length }
            : { offset: parsedRange.offset },
      }
    : undefined;

  const obj = await env.LAWAIH_R2.get(r2Key, r2Opts).catch(() => null);
  if (!obj) return null;

  const headers = new Headers({
    ...STREAM_CORS_HEADERS,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'public, max-age=86400',
    'X-Lawaih-Stream-Source': 'r2-hot',
    'X-Lawaih-Stream-Tier': tierLabel,
  });
  obj.writeHttpMetadata(headers);
  if (!headers.get('Content-Type')) {
    headers.set('Content-Type', guessAudioContentType(r2Key));
  }

  if (parsedRange && obj.size) {
    const start = parsedRange.offset;
    const end =
      parsedRange.length !== undefined
        ? Math.min(obj.size - 1, start + parsedRange.length - 1)
        : obj.size - 1;
    headers.set('Content-Range', `bytes ${start}-${end}/${obj.size}`);
    headers.set('Content-Length', String(Math.max(0, end - start + 1)));
    return new Response(obj.body, { status: 206, headers });
  }

  if (obj.size) {
    headers.set('Content-Length', String(obj.size));
  }
  return new Response(obj.body, { status: 200, headers });
}

async function fetchTrackForStream(env, trackId) {
  // Query base `tracks` via service role so we see hybrid R2/IA metadata cleanly
  try {
    const res = await supabaseServiceFetch(
      env,
      `tracks?id=eq.${encodeURIComponent(trackId)}&select=id,title,surah_number,storage_provider,ia_identifier,ia_file_master,ia_file_low,r2_hot_key,r2_hot_expires_at,audio_64k_url,audio_320k_url,hot_play_count,is_featured,moderation_status&limit=1`
    );
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows[0]) return rows[0];
    }
  } catch {
    // Fallback to public_verified_tracks below
  }

  try {
    const res = await supabaseServiceFetch(
      env,
      `public_verified_tracks?id=eq.${encodeURIComponent(trackId)}&select=id,title,surah_number,audio_64k_url,audio_320k_url&limit=1`
    );
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows[0]) return rows[0];
    }
  } catch {
    // ignore
  }
  return null;
}

export async function handleV1StreamProxy(request, env, ctx, trackId) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: STREAM_CORS_HEADERS });
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(JSON.stringify({ ok: false, error: 'Method not allowed' }), {
      status: 405,
      headers: { ...STREAM_CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }
  if (!UUID_RE.test(trackId)) {
    return new Response(JSON.stringify({ ok: false, error: 'Valid UUID trackId is required' }), {
      status: 400,
      headers: { ...STREAM_CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const url = new URL(request.url);

  // Phase 6 Cost Shield: Per-IP token-bucket rate limit
  const clientIp =
    request.headers.get('CF-Connecting-IP') ||
    request.headers.get('X-Forwarded-For')?.split(',')[0]?.trim() ||
    'edge-client';
  const rl = checkStreamRateLimit(`stream:${clientIp}`, { capacity: 90, refillPerSec: 3 });
  if (!rl.allowed) {
    return new Response(JSON.stringify({ ok: false, error: 'Stream rate limit exceeded' }), {
      status: 429,
      headers: {
        ...STREAM_CORS_HEADERS,
        'Content-Type': 'application/json',
        'Retry-After': String(rl.retryAfterSec),
      },
    });
  }

  // Phase 6 Cost Shield: Short-lived HMAC-SHA256 signed stream token guard (enforced when STREAM_SIGNING_SECRET is set)
  const signingSecret = String(env?.STREAM_SIGNING_SECRET || '').trim();
  if (signingSecret) {
    const token =
      url.searchParams.get('st') ||
      request.headers.get('X-Lawaih-Stream-Token') ||
      '';
    const check = await verifySignedStreamToken(token, trackId, signingSecret);
    if (!check.valid) {
      return new Response(
        JSON.stringify({ ok: false, error: `Stream token ${check.reason || 'invalid'}` }),
        {
          status: 403,
          headers: { ...STREAM_CORS_HEADERS, 'Content-Type': 'application/json' },
        }
      );
    }
  }

  const rawTier = (url.searchParams.get('tier') || 'auto').toLowerCase();
  const tier = rawTier === 'low' || rawTier === 'high' ? rawTier : 'auto';
  const effectiveTier = tier === 'low' ? 'low' : 'high';
  const rangeHeader = request.headers.get('range');

  // Tier 1 fast-path: check deterministic R2 hot key before even hitting Supabase if present
  const directHotResp = await streamFromR2(env, `hot/${effectiveTier}/${trackId}`, rangeHeader, effectiveTier);
  if (directHotResp) return directHotResp;

  const track = await fetchTrackForStream(env, trackId);
  if (!track || track.moderation_status === 'rejected') {
    return new Response(JSON.stringify({ ok: false, error: 'Track audio not found' }), {
      status: 404,
      headers: { ...STREAM_CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const plan = selectStreamSource(track, tier);

  // Tier 1: Hot-Tier LAWAIH_R2 (explicit r2_hot_key from DB)
  if (plan.mode === 'r2_hot' && plan.r2Key) {
    const r2Resp = await streamFromR2(env, plan.r2Key, rangeHeader, plan.tier);
    if (r2Resp) return r2Resp;
  }

  // Tier 2 + Tier 3: Internet Archive Direct Node Cache + Range Proxy (or canonical catalog URL)
  let upstreamUrl = '';
  let sourceHeader = 'ia-cold';

  if (plan.mode === 'internet_archive' && plan.archiveDownloadUrl) {
    const resolved = await resolveCachedDirectIaNode(plan.archiveDownloadUrl);
    upstreamUrl = resolved.url;
    sourceHeader = resolved.fromCache ? 'ia-node-cached' : 'ia-cold-resolved';
  } else if (plan.mode === 'canonical_proxy' && plan.upstreamUrl) {
    upstreamUrl = plan.upstreamUrl;
    sourceHeader = 'canonical-proxy';
  }

  if (!upstreamUrl || !isAllowedStreamUrl(upstreamUrl)) {
    return new Response(JSON.stringify({ ok: false, error: 'Stream source unavailable' }), {
      status: 404,
      headers: { ...STREAM_CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  const upstreamHeaders = new Headers({
    'User-Agent': 'LawaihAudioProxy/1.0 (+https://lawaih.zainaxes.com)',
  });
  if (rangeHeader) {
    upstreamHeaders.set('Range', rangeHeader);
  }

  const upstreamRes = await fetch(upstreamUrl, {
    method: request.method,
    headers: upstreamHeaders,
    redirect: 'follow',
  }).catch(() => null);

  if (!upstreamRes || (!upstreamRes.ok && upstreamRes.status !== 206)) {
    return new Response(JSON.stringify({ ok: false, error: 'Upstream stream error' }), {
      status: 502,
      headers: { ...STREAM_CORS_HEADERS, 'Content-Type': 'application/json' },
    });
  }

  // Async Hot-Tier Promotion for featured / Surah Al-Kahf / viral tracks (zero latency impact)
  if (ctx?.waitUntil && shouldPromoteTrack(track) && env?.LAWAIH_R2) {
    ctx.waitUntil(promoteToHotR2(env, track, plan.tier, upstreamUrl));
  }

  const outHeaders = new Headers({
    ...STREAM_CORS_HEADERS,
    'Content-Type': upstreamRes.headers.get('content-type') || guessAudioContentType(upstreamUrl),
    'Accept-Ranges': upstreamRes.headers.get('accept-ranges') || 'bytes',
    'Cache-Control': 'public, max-age=3600',
    'X-Lawaih-Stream-Source': sourceHeader,
    'X-Lawaih-Stream-Tier': plan.tier,
  });

  const contentRange = upstreamRes.headers.get('content-range');
  const contentLength = upstreamRes.headers.get('content-length');
  if (contentRange) outHeaders.set('Content-Range', contentRange);
  if (contentLength) outHeaders.set('Content-Length', contentLength);

  return new Response(request.method === 'HEAD' ? null : upstreamRes.body, {
    status: upstreamRes.status === 206 ? 206 : 200,
    headers: outHeaders,
  });
}

export const handleStreamV1 = handleV1StreamProxy;
