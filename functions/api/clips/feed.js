/**
 * Cloudflare Pages Function: GET /api/clips/feed
 *
 * Proxies the upstream Lawaih Clips recommendation feed and fixes two critical latency issues:
 *  1. Hydrates missing `lyrics_slice` directly from R2 v2 millisecond lyrics payloads
 *     (`{ s, e, t, words: [{ w, s, e }] }`) AND v1 second payloads (`{ start, end, text }`),
 *     edge-cached in `caches.default`, so LamhatPlayer paints word-by-word lyrics on frame 0
 *     without a second waterfall request to `/api/lyrics/:trackId`.
 *  2. Prioritizes clips with ready `lyrics_slice` toward the top of the feed (preserving any
 *     explicit `seedTrackId` at index 0).
 */

const WORKER_ORIGIN = 'https://lawaih.help-zyd.workers.dev';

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
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Lawaih-User, Range',
    'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges',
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

const DISALLOWED_HALLUCINATION_SCRIPT_RE =
  /[\u0A00-\u0A7F\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF\u0E00-\u0E7F\u0530-\u058F\u10A0-\u10FF]/g;

function sliceLyricsForWindow(rawDoc, clipStartSec, clipEndSec, trackId, trackDurationSec) {
  if (!rawDoc || !Array.isArray(rawDoc.lines) || rawDoc.lines.length === 0) return null;
  if (
    rawDoc.status === 'processing' ||
    rawDoc.status === 'generating' ||
    rawDoc.status === 'unavailable' ||
    rawDoc.status === 'error'
  ) {
    return null;
  }
  if (
    rawDoc.isStaticKalam ||
    rawDoc.isQuranFollowAlong ||
    rawDoc.syncType === 'static' ||
    rawDoc.sync_type === 'static' ||
    rawDoc.source === 'supabase_static' ||
    rawDoc.source === 'static'
  ) {
    return null;
  }

  const firstLine = rawDoc.lines[0];
  const isV2Ms =
    rawDoc.version === 2 ||
    (typeof firstLine?.s === 'number' && typeof firstLine?.start !== 'number');

  // Check total duration mismatch for Quran/API reciter alignments
  let maxEndSec = 0;
  for (const line of rawDoc.lines) {
    if (!line || typeof line !== 'object') continue;
    const en = isV2Ms
      ? Number(line.e ?? line.s ?? 0) / 1000
      : Number(line.end ?? line.endSec ?? line.start ?? 0);
    if (en > maxEndSec) maxEndSec = en;
  }
  if (
    (rawDoc.source === 'qdc_v4' || rawDoc.source === 'quran_api' || rawDoc.source === 'quran_text') &&
    trackDurationSec > 60 &&
    (maxEndSec < trackDurationSec * 0.45 || maxEndSec > trackDurationSec * 1.45)
  ) {
    return null;
  }

  const winStart = Math.max(0, Number(clipStartSec || 0) - 2);
  const winEnd = Math.max(winStart + 15, Number(clipEndSec || winStart + 30) + 4);

  const sliced = [];
  for (const line of rawDoc.lines) {
    if (!line || typeof line !== 'object') continue;
    const st = isV2Ms
      ? Number(line.s ?? 0) / 1000
      : Number(line.start ?? line.startSec ?? 0);
    const rawEn = isV2Ms
      ? Number(line.e ?? st * 1000 + 3500) / 1000
      : Number(line.end ?? line.endSec ?? st + 3.5);
    const en = Math.max(st + 0.2, rawEn);

    if (en >= winStart && st <= winEnd) {
      const text = String(line.t ?? line.text ?? '').trim();
      if (!text) continue;

      const tr =
        typeof line.tr === 'string' && line.tr.trim()
          ? line.tr.trim()
          : typeof line.translationEn === 'string' && line.translationEn.trim()
            ? line.translationEn.trim()
            : typeof line.translation === 'string' && line.translation.trim()
              ? line.translation.trim()
              : null;

      const rawWords = Array.isArray(line.words) ? line.words : [];
      const words = rawWords
        .map((w) => {
          const word = String(w?.w ?? w?.word ?? '').trim();
          const ws = isV2Ms
            ? Number(w?.s ?? st * 1000) / 1000
            : Number(w?.start ?? st);
          const we = isV2Ms
            ? Number(w?.e ?? en * 1000) / 1000
            : Number(w?.end ?? en);
          return { word, start: ws, end: Math.max(ws + 0.05, we) };
        })
        .filter((w) => w.word.length > 0);

      sliced.push({
        start: st,
        end: en,
        text,
        ...(tr ? { tr, translation: tr } : {}),
        ...(words.length > 0 ? { words } : {}),
      });
    }
  }

  if (sliced.length === 0) return null;
  sliced.sort((a, b) => a.start - b.start);

  // Reject wrong-script Whisper hallucinations (e.g. Gurmukhi/CJK/Cyrillic on Urdu/Arabic audio)
  const combinedText = sliced.map((l) => l.text).join(' ');
  const letterCount = (combinedText.match(/\p{L}/gu) || []).length;
  if (letterCount > 0) {
    const badMatches = combinedText.match(DISALLOWED_HALLUCINATION_SCRIPT_RE);
    if (badMatches && badMatches.length / letterCount >= 0.15) {
      return null;
    }
  }

  return {
    track_id: trackId,
    source: rawDoc.source || 'track_lyrics',
    language: rawDoc.language || rawDoc.lang || null,
    script: rawDoc.script || null,
    is_rtl: Boolean(rawDoc.is_rtl),
    sync_type: sliced.some((l) => Array.isArray(l.words) && l.words.length > 0) ? 'word' : 'line',
    lines: sliced,
  };
}

async function fetchWorkerLyricsDoc(clip, originUrl, cache, waitUntil) {
  const trackId = String(clip.track_id || '').trim();
  const safeId = encodeURIComponent(trackId);
  const cacheKey = new Request(`${originUrl}/__edge_cache/worker_lyrics_v3/${safeId}`, {
    method: 'GET',
  });

  if (cache) {
    try {
      const cached = await cache.match(cacheKey);
      if (cached) {
        if (cached.status === 204) return null;
        return await cached.json().catch(() => null);
      }
    } catch {
      // ignore cache errors
    }
  }

  const qs = new URLSearchParams({ lang: 'en' });
  if (clip.title) qs.set('title', String(clip.title));
  if (clip.reciter_name) qs.set('scholar', String(clip.reciter_name));
  if (clip.category_slug) qs.set('category', String(clip.category_slug));
  if (clip.duration_sec) qs.set('duration', String(Math.round(Number(clip.duration_sec))));

  try {
    const res = await fetchWithTimeout(
      `${WORKER_ORIGIN}/api/lyrics/${safeId}?${qs.toString()}`,
      { method: 'GET', headers: { Accept: 'application/json' } },
      1300
    );

    if (res.status === 200) {
      const text = await res.text();
      const parsed = JSON.parse(text);
      if (
        parsed &&
        parsed.status !== 'processing' &&
        parsed.status !== 'generating' &&
        parsed.status !== 'unavailable' &&
        Array.isArray(parsed.lines) &&
        parsed.lines.length > 0
      ) {
        if (cache && typeof waitUntil === 'function') {
          waitUntil(
            cache.put(
              cacheKey,
              new Response(text, {
                status: 200,
                headers: {
                  'Content-Type': 'application/json; charset=utf-8',
                  'Cache-Control': 'public, max-age=600',
                },
              })
            )
          );
        }
        return parsed;
      }
    }

    // Do NOT negative-cache 202 processing (so next request picks up finished Whisper output)
    if (res.status === 202) {
      return null;
    }
  } catch {
    return null;
  }

  // Short negative cache (45s) for unavailable/404 tracks
  if (cache && typeof waitUntil === 'function') {
    waitUntil(
      cache.put(
        cacheKey,
        new Response(null, {
          status: 204,
          headers: { 'Cache-Control': 'public, max-age=45' },
        })
      )
    );
  }
  return null;
}

export async function onRequestOptions({ request }) {
  return new Response(null, { status: 204, headers: buildCorsHeaders(request) });
}

export async function onRequestGet(context) {
  const { request, waitUntil } = context;
  const corsHeaders = buildCorsHeaders(request);
  const incomingUrl = new URL(request.url);
  const upstreamUrl = `${WORKER_ORIGIN}${incomingUrl.pathname}${incomingUrl.search}`;

  const upstreamHeaders = new Headers({ Accept: 'application/json' });
  const userHeader = request.headers.get('X-Lawaih-User');
  if (userHeader) upstreamHeaders.set('X-Lawaih-User', userHeader);
  const authHeader = request.headers.get('Authorization');
  if (authHeader) upstreamHeaders.set('Authorization', authHeader);
  const clientIp = request.headers.get('CF-Connecting-IP');
  if (clientIp) upstreamHeaders.set('X-Lawaih-Client-IP', clientIp);

  let upstreamRes;
  try {
    upstreamRes = await fetchWithTimeout(
      upstreamUrl,
      { method: 'GET', headers: upstreamHeaders },
      5500
    );
  } catch {
    return new Response(JSON.stringify({ ok: false, error: 'Upstream clips feed timeout', clips: [] }), {
      status: 502,
      headers: { ...corsHeaders, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' },
    });
  }

  if (!upstreamRes.ok) {
    return new Response(upstreamRes.body, {
      status: upstreamRes.status,
      headers: {
        ...corsHeaders,
        'Content-Type': upstreamRes.headers.get('content-type') || 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  const data = await upstreamRes.json().catch(() => null);
  if (!data || !Array.isArray(data.clips) || data.clips.length === 0) {
    return new Response(JSON.stringify(data || { clips: [] }), {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, max-age=15',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  }

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const seedTrackId = (incomingUrl.searchParams.get('seedTrackId') || '').trim();

  // Concurrently hydrate missing lyrics_slice from Worker lyrics API (v2 ms & v1 sec aware) for first 12 clips
  const hydratedClips = await Promise.all(
    data.clips.map(async (clip, index) => {
      if (!clip || typeof clip !== 'object') return clip;
      const trackId = String(clip.track_id || '').trim();
      if (!trackId) return clip;

      const clipStart = Number(clip.clip_start_sec || 0);
      const clipEnd = Number(clip.clip_end_sec || clipStart + 30);
      const trackDur = Number(clip.duration_sec || 0);

      if (clip.lyrics_slice && Array.isArray(clip.lyrics_slice.lines) && clip.lyrics_slice.lines.length > 0) {
        const validatedExisting = sliceLyricsForWindow(
          clip.lyrics_slice,
          clipStart,
          clipEnd,
          trackId,
          trackDur
        );
        return validatedExisting ? { ...clip, lyrics_slice: validatedExisting } : { ...clip, lyrics_slice: null };
      }

      const isNativeVideo = clip.clip_source === 'native_clip' && clip.media_type === 'video';
      if (isNativeVideo || index >= 12) {
        return clip;
      }

      const rawDoc = await fetchWorkerLyricsDoc(clip, incomingUrl.origin, cache, waitUntil);
      if (!rawDoc) return clip;

      const slice = sliceLyricsForWindow(rawDoc, clipStart, clipEnd, trackId, trackDur);
      if (!slice) return clip;

      return { ...clip, lyrics_slice: slice };
    })
  );

  // Boost clips that have ready lyrics_slice toward the top, preserving explicit seedTrackId at index 0
  const seedClips = [];
  const readyClips = [];
  const pendingClips = [];

  for (const clip of hydratedClips) {
    if (!clip) continue;
    if (seedTrackId && String(clip.track_id) === seedTrackId) {
      seedClips.push(clip);
    } else if (clip.lyrics_slice && Array.isArray(clip.lyrics_slice.lines) && clip.lyrics_slice.lines.length > 0) {
      readyClips.push(clip);
    } else {
      pendingClips.push(clip);
    }
  }

  const orderedClips = [...seedClips, ...readyClips, ...pendingClips];

  return new Response(
    JSON.stringify({
      ...data,
      clips: orderedClips,
    }),
    {
      status: 200,
      headers: {
        ...corsHeaders,
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'private, max-age=30',
        'X-Content-Type-Options': 'nosniff',
      },
    }
  );
}
