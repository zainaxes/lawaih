/**
 * Taffarus Phase 2 — "Lamhat" Vertical Clips Flywheel & Zero-Friction Spotify/YouTube Importer
 * Cloudflare Worker Module (`worker/lamhatAndImport.js`)
 *
 * Endpoints:
 *  - GET  /api/lamhat/feed       : Ranked 15-clip vertical feed with [clip_start_sec, clip_end_sec],
 *                                  10-15% cold-start exploration, propensity logging & R2 audio URLs
 *  - POST /api/lamhat/events     : Processes clip_skip_fast, clip_complete, clip_replay, clip_convert_full;
 *                                  triggers Rocchio repulsion on fast-skip & Up Next #1 + Quick Pick pin on replay
 *  - POST /api/import/parse      : Zero-OAuth parser for public Spotify / YouTube / YTM playlist URLs,
 *                                  raw pasted tracklists, or scholar picker tuples (strict SSRF-safe allowlist)
 *  - POST /api/import/match      : Triple-Hybrid Catalog Matcher (transliteration pg_trgm + @cf/baai/bge-m3 pgvector)
 *  - POST /api/import/commit     : Creates Taffarus playlist, records import_jobs, synthesizes long_term_vector
 */

import {
  enforceAntiClumpingWindow,
  filterWordsToClipWindow,
  hashSessionSeedToFloat,
  normalizeContentType,
  paginateByRandomKey,
  sliceTrackIntoVirtualClips,
  stripTimestampsFromTitle,
} from '../shared/virtualClipsEngine.js';

const DEFAULT_SUPABASE_URL = 'https://nnfziizfwyicqfddckyk.supabase.co';
const DEFAULT_SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SAFE_USER_ID_RE = /^[a-zA-Z0-9_-]{4,80}$/;

const ALLOWED_LAMHAT_EVENTS = new Set([
  'clip_skip_fast',
  'clip_complete',
  'clip_replay',
  'clip_convert_full',
]);

// Strict public playlist hostname allowlist for zero-OAuth SSRF-safe metadata fetching
const ALLOWED_IMPORT_HOSTS = new Set([
  'open.spotify.com',
  'play.spotify.com',
  'spotify.com',
  'www.youtube.com',
  'youtube.com',
  'music.youtube.com',
  'm.youtube.com',
  'youtu.be',
]);

const MAX_IMPORT_FETCH_BYTES = 1_500_000; // 1.5 MB cap
const MAX_IMPORT_ITEMS = 60;
const MAX_REDIRECT_HOPS = 3;

// Per-isolate lightweight rate limiter for external URL parsing (15 req / 60s per client IP)
const parseRateWindow = new Map();

const PHASE2_CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Lawaih-User',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function p2Json(data, status = 200, cacheSec = 0) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheSec > 0 ? `public, max-age=${cacheSec}` : 'no-store',
      ...PHASE2_CORS_HEADERS,
    },
  });
}

function getSupabaseConfig(env) {
  return {
    url: (env?.SUPABASE_URL || env?.EXPO_PUBLIC_SUPABASE_URL || DEFAULT_SUPABASE_URL).replace(/\/$/, ''),
    anonKey: env?.SUPABASE_ANON_KEY || env?.EXPO_PUBLIC_SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY,
    serviceKey: env?.SUPABASE_SERVICE_ROLE_KEY || '',
  };
}

async function sbFetch(env, pathAndQuery, { method = 'GET', body = null, useService = false, prefer = '' } = {}) {
  const { url, anonKey, serviceKey } = getSupabaseConfig(env);
  const key = useService && serviceKey ? serviceKey : anonKey;
  if (useService && !serviceKey) {
    return { ok: false, status: 503, data: null, error: 'SUPABASE_SERVICE_ROLE_KEY not configured' };
  }
  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
  };
  if (prefer) headers.Prefer = prefer;
  try {
    const res = await fetch(`${url}/rest/v1/${pathAndQuery}`, {
      method,
      headers,
      body: body !== null ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    return { ok: res.ok, status: res.status, data, error: res.ok ? null : text.slice(0, 300) };
  } catch (err) {
    return { ok: false, status: 502, data: null, error: err?.message || 'Supabase fetch failed' };
  }
}

function sanitizeUserId(raw) {
  const s = String(raw || '').trim();
  if (!s || !SAFE_USER_ID_RE.test(s)) return null;
  return s;
}

function clampInt(val, min, max, fallback) {
  const n = Number.parseInt(String(val ?? ''), 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampFloat(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function checkRateLimit(clientKey, limit = 15, windowMs = 60_000) {
  const now = Date.now();
  const entry = parseRateWindow.get(clientKey);
  if (!entry || now - entry.windowStart > windowMs) {
    parseRateWindow.set(clientKey, { windowStart: now, count: 1 });
    if (parseRateWindow.size > 500) {
      const oldestKey = parseRateWindow.keys().next().value;
      if (oldestKey) parseRateWindow.delete(oldestKey);
    }
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

// ============================================================================
// 1. PURE HELPERS (EXPORTED FOR AUTOMATED TESTING)
// ============================================================================

function hashStr(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function cleanLamhatTitle(raw) {
  return String(raw || '')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
    .replace(/\s*\|\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim() || String(raw || '').trim();
}

/**
 * Derive a clean [clip_start_sec, clip_end_sec] metadata window (15-45s) without
 * re-encoding audio: prefers rewind heatmap peak -> hook_start_sec -> deterministic per-track peak.
 */
export function computeLamhatClipWindow({
  trackId = '',
  durationSec = 180,
  heatmapPeakSec = null,
  hookStartSec = null,
  categorySlug = 'quran',
  targetClipSec = null,
  sliceIndex = 0,
} = {}) {
  const dur = Math.max(20, Math.round(Number(durationSec) || 180));
  const h = hashStr(`${trackId || `${dur}:${categorySlug}`}:s${sliceIndex}`);
  const clipLen =
    targetClipSec != null && Number.isFinite(Number(targetClipSec))
      ? Math.max(15, Math.min(35, Math.round(Number(targetClipSec))))
      : Math.min(dur - 2, 18 + (h % 18)); // 18..35s varied clip length
  let start = 0;
  let hookSource = 'audio_dna_peak';

  if (dur <= 45) {
    start = 0;
    hookSource = 'short_clip_full';
  } else if (sliceIndex > 0) {
    const anchors = [0.12, 0.3, 0.54, 0.72, 0.84];
    const basePct = anchors[sliceIndex % anchors.length];
    const jitter = (h % 7) / 100;
    const minPeak = String(categorySlug).toLowerCase() === 'quran' ? 5 : Math.round(dur * 0.08);
    const rawPeak = Math.round(dur * Math.min(0.88, basePct + jitter));
    start = Math.max(minPeak, Math.min(Math.max(minPeak, dur - clipLen - 2), rawPeak));
    hookSource = String(categorySlug).toLowerCase() === 'quran' ? 'verse_slice' : 'highlight_slice';
  } else if (heatmapPeakSec != null && Number.isFinite(Number(heatmapPeakSec)) && Number(heatmapPeakSec) >= 0) {
    start = Math.max(0, Math.min(dur - 15, Math.round(Number(heatmapPeakSec)) - 3));
    hookSource = 'track_moment_heatmap';
  } else if (hookStartSec != null && Number.isFinite(Number(hookStartSec)) && Number(hookStartSec) > 0) {
    start = Math.max(0, Math.min(dur - 15, Math.round(Number(hookStartSec))));
    hookSource = 'hook_start_sec';
  } else {
    const minPeak = String(categorySlug).toLowerCase() === 'quran' ? 6 : Math.round(dur * 0.14);
    const pct = 0.16 + (h % 24) / 100; // 16%..39% into track
    const rawPeak = Math.round(dur * pct);
    start = Math.max(minPeak, Math.min(Math.max(minPeak, dur - clipLen - 4), rawPeak));
    hookSource = String(categorySlug).toLowerCase() === 'quran' ? 'verse_peak' : 'audio_dna_peak';
  }

  const end = Math.min(dur, start + Math.max(15, clipLen));
  const clampedStart = Math.max(0, Math.min(start, Math.max(0, end - 15)));
  return {
    clip_start_sec: clampedStart,
    clip_end_sec: Math.max(clampedStart + 15, Math.min(clampedStart + 35, end)),
    hook_source: hookSource,
  };
}

/**
 * Normalize Arabic / Urdu transliteration variants for deterministic matching.
 */
export function normalizeIslamicText(raw) {
  return String(raw || '')
    .toLowerCase()
    .replace(/['`’"\-_.,!?()[\]:;/\\|]+/g, ' ')
    .replace(
      /\b(surah|surat|sura|al|ar|as|ash|at|az|ad|an|el|sheikh|shaikh|shaykh|qari|maulana|molana|mufti|allama|hazrat|peer|pir|syed|sayyid|hafiz|dr|ustadh|imam|official|hd|full|audio|video|tilawat|recitation|emotional|beautiful|heart\s*touching)\b/g,
      ' '
    )
    .replace(/\bminshavi\b/g, 'minshawi')
    .replace(/\bsudays\b/g, 'sudais')
    .replace(/\brehman\b/g, 'rahman')
    .replace(/\byaseen\b/g, 'yasin')
    .replace(/\b(bayans|taqreer|waaz|speech|lecture|lectures)\b/g, 'bayan')
    .replace(/\s+/g, ' ')
    .trim();
}

export function inferCategoryAndLanguage(title = '', creator = '') {
  const combined = `${title} ${creator}`.toLowerCase();
  let inferred_category = 'bayans';
  if (
    /\b(surah|sura|quran|qur'an|tilawat|recitation|ayah|ayat|juz|para|fatiha|baqarah|yasin|yaseen|rahman|rehman|mulk|kahf|waqiah|murattal|mujawwad|sudais|minshawi|minshavi|husary|afasy|mishary|abdul\s*basit|shuraim|dosari|ghamdi)\b/.test(
      combined
    )
  ) {
    inferred_category = 'quran';
  } else if (/\b(naat|hamd|manqabat|salam|durood|nasheed|qasida|qasidah|owais|qadri|attari|razvi|madina|mustafa)\b/.test(combined)) {
    inferred_category = 'naats';
  } else if (/\b(azkar|adhkar|dua|duaa|supplication|morning|evening|ruqyah|tasbih)\b/.test(combined)) {
    inferred_category = 'azkar';
  } else if (/\b(tafsir|tafseer|dars|fiqh|hadith|seerah|sirah|bukhari)\b/.test(combined)) {
    inferred_category = 'tafsir-dars';
  }

  let inferred_language = 'Arabic';
  if (/[\u0600-\u06FF]/.test(combined) && /[ٹڈڑںےہپچژگ]/.test(combined)) {
    inferred_language = 'Urdu';
  } else if (/\b(urdu|bayan|naat|maulana|molana|mufti|saqib|raza|owais|attari|qadri|taqreer|waaz|kalam|khutba)\b/.test(combined)) {
    inferred_language = 'Urdu';
  } else if (/\b(english|reminder|anxiety|sadness|depression|healing|lecture|series|podcast)\b/.test(combined)) {
    inferred_language = 'English';
  }

  return { inferred_category, inferred_language };
}

/**
 * Validate external playlist URL strictly against public Spotify/YouTube hosts (SSRF-safe).
 */
export function validateImportPlaylistUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 1024) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return null;
  if (parsed.username || parsed.password) return null;

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_IMPORT_HOSTS.has(host)) return null;

  // Upgrade to HTTPS for outbound metadata requests
  parsed.protocol = 'https:';

  let platform = 'youtube';
  if (host.includes('spotify.com')) platform = 'spotify';
  else if (host === 'music.youtube.com') platform = 'youtube_music';
  else platform = 'youtube';

  return { url: parsed, platform };
}

function decodeHtmlEntities(str) {
  return String(str || '')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x27;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\\u0026/g, '&')
    .replace(/\\"/g, '"')
    .trim();
}

/**
 * Parse raw tracklist text (one item per line: "Title - Creator", "1. Title | Creator", or "Title by Creator").
 */
export function parseRawTracklistText(rawText) {
  if (!rawText || typeof rawText !== 'string') return [];
  const lines = rawText
    .split(/\r?\n|;/)
    .map((l) => l.replace(/^\s*\d{1,3}[.)\-:]\s*/, '').trim())
    .filter((l) => l.length >= 2)
    .slice(0, MAX_IMPORT_ITEMS);

  const items = [];
  const seen = new Set();

  for (const line of lines) {
    let raw_title = line;
    let raw_creator = '';

    const dashParts = line.split(/\s+[—–\-|]\s+/);
    if (dashParts.length >= 2) {
      raw_title = dashParts[0].trim();
      raw_creator = dashParts.slice(1).join(' - ').trim();
    } else {
      const byMatch = line.match(/^(.+?)\s+by\s+(.+)$/i);
      if (byMatch) {
        raw_title = byMatch[1].trim();
        raw_creator = byMatch[2].trim();
      }
    }

    raw_title = raw_title.slice(0, 160);
    raw_creator = raw_creator.slice(0, 120);
    const key = `${raw_title.toLowerCase()}|${raw_creator.toLowerCase()}`;
    if (!raw_title || seen.has(key)) continue;
    seen.add(key);

    const { inferred_category, inferred_language } = inferCategoryAndLanguage(raw_title, raw_creator);
    items.push({
      idx: items.length,
      raw_title,
      raw_creator,
      inferred_category,
      inferred_language,
    });
  }

  return items;
}

/**
 * Safely extract track titles & creators from public Spotify / YouTube HTML or oEmbed payloads.
 */
export function extractItemsFromPublicHtml(html, platform) {
  const safeHtml = String(html || '').slice(0, MAX_IMPORT_FETCH_BYTES);
  const items = [];
  const seen = new Set();

  const pushTuple = (title, creator = '') => {
    const cleanTitle = decodeHtmlEntities(String(title || '').replace(/<[^>]+>/g, '')).slice(0, 160);
    const cleanCreator = decodeHtmlEntities(String(creator || '').replace(/<[^>]+>/g, '')).slice(0, 120);
    if (!cleanTitle || cleanTitle.length < 2) return;
    const key = `${cleanTitle.toLowerCase()}|${cleanCreator.toLowerCase()}`;
    if (seen.has(key) || items.length >= MAX_IMPORT_ITEMS) return;
    seen.add(key);
    const { inferred_category, inferred_language } = inferCategoryAndLanguage(cleanTitle, cleanCreator);
    items.push({
      idx: items.length,
      raw_title: cleanTitle,
      raw_creator: cleanCreator,
      inferred_category,
      inferred_language,
    });
  };

  let playlistTitle = '';
  const ogTitleMatch = safeHtml.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i);
  if (ogTitleMatch) playlistTitle = decodeHtmlEntities(ogTitleMatch[1]).slice(0, 120);

  if (platform === 'spotify') {
    // Extract Spotify embed/public playlist JSON state or meta music:song tags
    const nextDataMatch = safeHtml.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
    if (nextDataMatch) {
      try {
        const parsed = JSON.parse(nextDataMatch[1]);
        const trackList =
          parsed?.props?.pageProps?.state?.data?.entity?.trackList ||
          parsed?.props?.pageProps?.state?.data?.entity?.tracks?.items ||
          [];
        for (const t of trackList) {
          const title = t?.title || t?.track?.name || t?.name || '';
          const creator =
            t?.subtitle ||
            (Array.isArray(t?.artists) ? t.artists.map((a) => a?.name).filter(Boolean).join(', ') : '') ||
            (Array.isArray(t?.track?.artists) ? t.track.artists.map((a) => a?.name).filter(Boolean).join(', ') : '');
          if (title) pushTuple(title, creator);
        }
      } catch {
        // fall through to regex extractors
      }
    }

    // Fallback: Spotify meta song descriptions & aria labels
    const songTitleRe = /"title"\s*:\s*"([^"]{2,140})"\s*,\s*"subtitle"\s*:\s*"([^"]{1,120})"/g;
    let m;
    while ((m = songTitleRe.exec(safeHtml)) !== null && items.length < MAX_IMPORT_ITEMS) {
      pushTuple(m[1], m[2]);
    }
  } else {
    // YouTube / YouTube Music public playlist HTML contains playlistVideoRenderer / musicResponsiveListItemRenderer
    const ytTrackRe =
      /"playlistVideoRenderer"\s*:\s*\{[\s\S]{0,600}?"title"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"([^"]{2,160})"[\s\S]{0,600}?"shortBylineText"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"([^"]{1,120})"/g;
    let m;
    while ((m = ytTrackRe.exec(safeHtml)) !== null && items.length < MAX_IMPORT_ITEMS) {
      pushTuple(m[1], m[2]);
    }

    if (items.length === 0) {
      const genericTitleRe = /"title"\s*:\s*\{\s*"runs"\s*:\s*\[\s*\{\s*"text"\s*:\s*"([^"]{3,140})"/g;
      while ((m = genericTitleRe.exec(safeHtml)) !== null && items.length < MAX_IMPORT_ITEMS) {
        const candidate = m[1];
        if (!/^(home|shorts|subscriptions|library|history|playlist|videos|all)$/i.test(candidate)) {
          const parsedLine = parseRawTracklistText(candidate)[0];
          if (parsedLine) pushTuple(parsedLine.raw_title, parsedLine.raw_creator);
        }
      }
    }
  }

  return { playlistTitle: playlistTitle || 'Imported Spiritual Playlist', items };
}

/**
 * Pure clip-event flywheel decision helper (unit-tested directly).
 */
export function evaluateLamhatEventAction({ event_type, watch_sec = 0, clip_duration_sec = 30, replay_count = 1 }) {
  const type = String(event_type || '');
  const dur = Math.max(15, Number(clip_duration_sec) || 30);
  const watch = Math.max(0, Number(watch_sec) || 0);
  const replays = Math.max(0, Number(replay_count) || 0);

  if (type === 'clip_skip_fast' || (watch > 0 && watch < 3 && type !== 'clip_convert_full' && type !== 'clip_replay')) {
    return {
      normalizedEvent: 'clip_skip_fast',
      updateSessionNegVector: true,
      pruneSimilarFromStack: true,
      injectUpNextSlot1: false,
      pinToQuickPicks: false,
      boostSessionVector: false,
    };
  }
  if (type === 'clip_replay' || replays >= 1.5) {
    return {
      normalizedEvent: 'clip_replay',
      updateSessionNegVector: false,
      pruneSimilarFromStack: false,
      injectUpNextSlot1: true,
      pinToQuickPicks: true,
      boostSessionVector: true,
    };
  }
  if (type === 'clip_convert_full') {
    return {
      normalizedEvent: 'clip_convert_full',
      updateSessionNegVector: false,
      pruneSimilarFromStack: false,
      injectUpNextSlot1: false,
      pinToQuickPicks: true,
      boostSessionVector: true,
    };
  }
  if (type === 'clip_complete' || watch / dur >= 0.8) {
    return {
      normalizedEvent: 'clip_complete',
      updateSessionNegVector: false,
      pruneSimilarFromStack: false,
      injectUpNextSlot1: false,
      pinToQuickPicks: false,
      boostSessionVector: true,
    };
  }
  return {
    normalizedEvent: 'clip_complete',
    updateSessionNegVector: false,
    pruneSimilarFromStack: false,
    injectUpNextSlot1: false,
    pinToQuickPicks: false,
    boostSessionVector: false,
  };
}

/**
 * Re-order / interleave Lamhat clips so exploration slots land cleanly at 10-15% (every ~7th clip)
 * and no two consecutive clips share the same reciter.
 */
export function interleaveLamhatFeed(clips, limit = 12) {
  if (!Array.isArray(clips) || clips.length === 0) return [];
  const exploit = clips.filter((c) => !c.is_exploration);
  const explore = clips.filter((c) => Boolean(c.is_exploration));
  const out = [];
  const used = new Set();
  let lastReciter = null;

  const takeFrom = (arr) => {
    const keyOf = (c) => String(c.clip_id || c.track_id);
    const idx = arr.findIndex(
      (c) => !used.has(keyOf(c)) && (!lastReciter || !c.reciter_id || String(c.reciter_id) !== String(lastReciter))
    );
    const chosenIdx = idx >= 0 ? idx : arr.findIndex((c) => !used.has(keyOf(c)));
    if (chosenIdx < 0) return null;
    const item = arr[chosenIdx];
    used.add(keyOf(item));
    lastReciter = item.reciter_id || null;
    return item;
  };

  for (let pos = 0; pos < limit; pos += 1) {
    // Inject exploration slots at positions 3 and 10 (~13% exploration quota)
    const shouldExplore = (pos === 3 || pos === 10) && explore.length > 0;
    const picked = shouldExplore ? takeFrom(explore) || takeFrom(exploit) : takeFrom(exploit) || takeFrom(explore);
    if (!picked) break;
    out.push({
      ...picked,
      _position: pos,
    });
  }
  return out;
}

// ============================================================================
// 2. SAFE OUTBOUND FETCH FOR SPOTIFY / YOUTUBE PUBLIC PLAYLIST METADATA
// ============================================================================
async function fetchSafePublicPlaylistHtml(validatedUrl, timeoutMs = 6000) {
  let current = validatedUrl;
  let targetFetchUrl = current;

  // For Spotify playlists, the public embed page exposes structured trackList JSON without OAuth
  if (current.hostname.includes('spotify.com')) {
    const m = current.pathname.match(/\/(playlist|album|track)\/([a-zA-Z0-9]+)/);
    if (m) {
      targetFetchUrl = new URL(`https://open.spotify.com/embed/${m[1]}/${m[2]}`);
    }
  }

  for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res;
    try {
      res = await fetch(targetFetchUrl.toString(), {
        method: 'GET',
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; TaffarusImporter/2.0; +https://taffarus.com)',
          Accept: 'text/html,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
      });
    } catch {
      clearTimeout(timer);
      return { ok: false, error: 'Timed out fetching public playlist' };
    } finally {
      clearTimeout(timer);
    }

    if (res.status >= 300 && res.status < 400) {
      const loc = res.headers.get('location');
      if (!loc || hop === MAX_REDIRECT_HOPS) return { ok: false, error: 'Too many redirects' };
      const nextValidated = validateImportPlaylistUrl(new URL(loc, targetFetchUrl).toString());
      if (!nextValidated) return { ok: false, error: 'Disallowed redirect host' };
      targetFetchUrl = nextValidated.url;
      continue;
    }

    if (!res.ok) {
      return { ok: false, error: `Playlist returned HTTP ${res.status} (it may be private)` };
    }

    const text = (await res.text()).slice(0, MAX_IMPORT_FETCH_BYTES);
    return { ok: true, html: text };
  }

  return { ok: false, error: 'Could not read public playlist' };
}

// ============================================================================
// 3. ROUTE 1: GET /api/lamhat/feed
// ============================================================================
const EXCLUDED_LAMHAT_SPEAKER_RE =
  /aamir\s*liaquat|amir\s*liaquat|abida\s*parveen|rahat\s*fateh\s*ali|nusrat\s*fateh\s*ali/i;
const QUARANTINED_LAMHAT_TITLE_RE =
  /watan\s+ki\s+mitti\s+gawah\s+rehna|top\s+\d+\s+poetry\s+you\s+must\s+read|milli\s+naghma|dj\s+remix/i;

function isExcludedLamhatItem(item) {
  if (!item) return true;
  const speaker = `${item.reciter_name || ''} ${item.reciter_slug || ''}`;
  if (EXCLUDED_LAMHAT_SPEAKER_RE.test(speaker)) return true;
  if (QUARANTINED_LAMHAT_TITLE_RE.test(String(item.title || ''))) return true;
  return false;
}

function matchesLamhatMood(categorySlug, mood) {
  const cleanMood = String(mood || '').toLowerCase().trim();
  if (!cleanMood) return true;
  const cat = String(categorySlug || '').toLowerCase().trim();
  if (cleanMood === 'quran') return cat === 'quran';
  if (cleanMood === 'naats' || cleanMood === 'naat') return cat === 'naats' || cat === 'nasheeds';
  if (cleanMood === 'bayans' || cleanMood === 'bayan' || cleanMood === 'tafsir') {
    return cat === 'bayans' || cat === 'tafsir-dars';
  }
  if (cleanMood === 'calm' || cleanMood === 'serene') {
    return cat === 'azkar' || cat === 'quran';
  }
  return cat === cleanMood;
}

function buildLamhatCategoryQueryFilter(mood) {
  const cleanMood = String(mood || '').toLowerCase().trim();
  if (cleanMood === 'quran') return '&category_slug=eq.quran';
  if (cleanMood === 'naats' || cleanMood === 'naat') return '&category_slug=in.(naats,nasheeds)';
  if (cleanMood === 'bayans' || cleanMood === 'bayan' || cleanMood === 'tafsir') {
    return '&category_slug=in.(bayans,tafsir-dars)';
  }
  if (cleanMood === 'calm' || cleanMood === 'serene') return '&category_slug=in.(azkar,quran)';
  return '';
}

const LEGACY_CLIP_SELECT =
  'id,title,reciter_id,category_id,reciter_name,reciter_slug,reciter_avatar_url,category_slug,surah_number,quran_com_reciter_id,duration_sec,audio_320k_url,audio_64k_url,cover_url,is_featured';
const V2_CLIP_SELECT =
  `${LEGACY_CLIP_SELECT},media_type,clip_source,source_track_id,video_url,video_poster_url`;

async function fetchClipViewRows(env, queryBody) {
  const res = await sbFetch(env, `${queryBody}&select=${V2_CLIP_SELECT}`).catch(() => ({ ok: false, data: null }));
  if (res.ok) return res;
  return sbFetch(env, `${queryBody}&select=${LEGACY_CLIP_SELECT}`).catch(() => ({ ok: false, data: null }));
}

function trackRowToLamhatClip(t, idx, scoreOverride = null, sliceIndex = 0) {
  const audioUrl = t.audio_320k_url || t.audio_64k_url || '';
  const isNativeClip = t.clip_source === 'native_clip' || (t.media_type === 'video' && Boolean(t.video_url));
  const durSec = isNativeClip
    ? Math.max(1, Math.min(45, Number(t.duration_sec) || 30))
    : Math.max(30, Number(t.duration_sec) || 180);
  const catSlug = String(t.category_slug || 'quran').toLowerCase();
  const win = isNativeClip
    ? { clip_start_sec: 0, clip_end_sec: durSec, hook_source: 'native_clip' }
    : computeLamhatClipWindow({
        trackId: t.id,
        durationSec: durSec,
        categorySlug: catSlug,
        sliceIndex,
      });
  const isExploration = idx === 3 || idx === 10;
  const cleanTitle = cleanLamhatTitle(t.title);
  const clipId = !isNativeClip && sliceIndex > 0 ? `${t.id}::w${sliceIndex}` : t.id;
  return {
    clip_id: clipId,
    track_id: t.id,
    title: cleanTitle,
    reciter_id: t.reciter_id,
    category_id: t.category_id,
    reciter_name: t.reciter_name || 'Verified Sunni Scholar',
    reciter_slug: t.reciter_slug,
    reciter_avatar_url: t.reciter_avatar_url,
    category_slug: catSlug,
    language: 'Arabic',
    surah_number: t.surah_number,
    quran_com_reciter_id: t.quran_com_reciter_id,
    duration_sec: durSec,
    audio_url: audioUrl,
    artwork_url: t.video_poster_url || t.cover_url || t.reciter_avatar_url,
    media_type: isNativeClip ? 'video' : (t.media_type || 'audio'),
    clip_source: isNativeClip ? 'native_clip' : 'virtual_extract',
    source_track_id: isNativeClip ? null : (t.source_track_id || t.id),
    video_url: t.video_url || null,
    video_poster_url: t.video_poster_url || t.cover_url || null,
    clip_start_sec: win.clip_start_sec,
    clip_end_sec: win.clip_end_sec,
    hook_source: win.hook_source,
    caption_preview: cleanTitle,
    mood_tags: [catSlug],
    lufs: -14.0,
    replay_rate: 0.12,
    fast_skip_rate: 0.08,
    conversion_to_full_rate: 0.15,
    cosine_sim: 0.72,
    cold_start_stage: isExploration ? 1 : 3,
    is_exploration: isExploration,
    logging_propensity: isExploration ? 0.14 : 0.85,
    rank_score: scoreOverride !== null ? scoreOverride : 2.5 - idx * 0.04,
  };
}

export async function handleLamhatFeedApi(request, env, ctx) {
  if (request.method !== 'GET') return p2Json({ error: 'Method not allowed' }, 405);

  const reqUrl = new URL(request.url);
  const userId =
    sanitizeUserId(
      reqUrl.searchParams.get('actor_id') ||
        reqUrl.searchParams.get('userId') ||
        request.headers.get('X-Lawaih-User')
    ) || 'anon_guest';
  const limit = clampInt(reqUrl.searchParams.get('limit'), 1, 30, 12);
  const cursor = clampInt(reqUrl.searchParams.get('cursor'), 0, 1000, 0);
  const mood =
    (
      reqUrl.searchParams.get('category') ||
      reqUrl.searchParams.get('tab') ||
      reqUrl.searchParams.get('mood') ||
      ''
    )
      .toLowerCase()
      .trim()
      .slice(0, 32) || null;
  const rawSeed = reqUrl.searchParams.get('seedTrackId') || '';
  const seedTrackId = UUID_RE.test(rawSeed) ? rawSeed : null;
  const sessionSeed =
    String(reqUrl.searchParams.get('seed') || '').trim().slice(0, 64) ||
    `${Date.now()}-${Math.random()}`;
  const seedFloat = hashSessionSeedToFloat(sessionSeed);
  const rawCursorRk = reqUrl.searchParams.get('cursor_rk');
  const cursorRk =
    rawCursorRk !== null && rawCursorRk !== '' && Number.isFinite(Number(rawCursorRk))
      ? Math.min(0.999999, Math.max(0, Number(rawCursorRk)))
      : seedFloat;

  const recentSources = String(reqUrl.searchParams.get('recent_sources') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(-10);

  const excludeIds = new Set(
    String(reqUrl.searchParams.get('exclude') || reqUrl.searchParams.get('exclude_ids') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
  );

  // Map requested tab/mood to canonical clips.content_type filter when applicable
  const contentTypeFilter = (() => {
    if (!mood) return '';
    if (mood === 'quran') return '&content_type=eq.quran';
    if (mood === 'naats' || mood === 'naat') return '&content_type=in.(naat,nasheed)';
    if (mood === 'bayans' || mood === 'bayan' || mood === 'tafsir') return '&content_type=in.(bayan,lecture,podcast)';
    if (mood === 'calm' || mood === 'serene') return '&content_type=in.(quran,audio)';
    return '';
  })();

  const fetchBatchSize = Math.min(80, Math.max(limit * 3, 36));
  const catFilter = buildLamhatCategoryQueryFilter(mood);

  // 1. Primary path: O(log N) indexed `random_key` range scan on `public.clips` (upper + wrap-around lower)
  const [upperClipsRes, lowerClipsRes, seedRowRes] = await Promise.all([
    sbFetch(
      env,
      `clips?random_key=gte.${cursorRk.toFixed(6)}${contentTypeFilter}&order=random_key.asc&limit=${fetchBatchSize}`
    ).catch(() => ({ ok: false, data: null })),
    sbFetch(
      env,
      `clips?random_key=lt.${cursorRk.toFixed(6)}${contentTypeFilter}&order=random_key.asc&limit=${fetchBatchSize}`
    ).catch(() => ({ ok: false, data: null })),
    cursor === 0 && seedTrackId
      ? fetchClipViewRows(env, `public_verified_tracks?id=eq.${encodeURIComponent(seedTrackId)}&limit=1`)
      : Promise.resolve({ ok: false, data: null }),
  ]);

  const rawTableClips = [
    ...(Array.isArray(upperClipsRes?.data) ? upperClipsRes.data : []),
    ...(Array.isArray(lowerClipsRes?.data) ? lowerClipsRes.data : []),
  ];

  let candidateClips = [];
  let nextCursorRk = cursorRk;
  const seenClipIds = new Set();

  const seedRow = Array.isArray(seedRowRes?.data) ? seedRowRes.data[0] : null;
  if (
    seedRow &&
    seedRow.id &&
    !isExcludedLamhatItem(seedRow) &&
    (seedRow.audio_320k_url || seedRow.audio_64k_url || seedRow.video_url)
  ) {
    const seedParts = sliceTrackIntoVirtualClips(seedRow, { randomSalt: sessionSeed });
    const firstPart = seedParts[0];
    if (firstPart) {
      seenClipIds.add(firstPart.id);
      candidateClips.push({
        clip_id: firstPart.id,
        id: firstPart.id,
        track_id: seedRow.id,
        source_id: firstPart.source_id,
        source_url: firstPart.source_url,
        title: firstPart.title,
        content_type: firstPart.content_type,
        media_mode: firstPart.media_mode,
        media_type: firstPart.media_mode,
        part_number: firstPart.part_number,
        total_parts: firstPart.total_parts,
        start_sec: firstPart.start_sec,
        end_sec: firstPart.end_sec,
        clip_start_sec: firstPart.start_sec,
        clip_end_sec: firstPart.end_sec,
        backdrop_type: firstPart.backdrop_type,
        backdrop_id: firstPart.backdrop_id,
        random_key: firstPart.random_key,
        reciter_id: seedRow.reciter_id || null,
        reciter_name: seedRow.reciter_name || 'Verified Sunni Scholar',
        reciter_slug: seedRow.reciter_slug || null,
        reciter_avatar_url: seedRow.reciter_avatar_url || null,
        category_slug: seedRow.category_slug || firstPart.content_type,
        duration_sec: Number(seedRow.duration_sec) || 180,
        audio_url: seedRow.audio_320k_url || seedRow.audio_64k_url || firstPart.source_url,
        r2_audio_url: seedRow.audio_320k_url || seedRow.audio_64k_url || firstPart.source_url,
        video_url: firstPart.media_mode === 'video' ? firstPart.source_url : (seedRow.video_url || null),
        artwork_url: seedRow.cover_url || seedRow.reciter_avatar_url || null,
        clip_source: firstPart.media_mode === 'video' && (Number(seedRow.duration_sec) || 0) <= 45 ? 'native_clip' : 'virtual_extract',
        source_track_id: seedRow.id,
        hook_source: 'virtual_auto_clip',
        deep_link: `https://taffarus.com/clips/${encodeURIComponent(seedRow.id)}`,
      });
    }
  }

  if (rawTableClips.length > 0) {
    // Hydrate reciter/artwork metadata for the returned clips' source_ids in a single batch query
    const sourceIds = Array.from(
      new Set(rawTableClips.map((c) => String(c?.source_id || '')).filter((id) => UUID_RE.test(id)))
    ).slice(0, 60);
    const trackMetaMap = new Map();
    if (sourceIds.length > 0) {
      const inList = sourceIds.map((id) => encodeURIComponent(id)).join(',');
      const metaRes = await fetchClipViewRows(
        env,
        `public_verified_tracks?id=in.(${inList})&limit=${sourceIds.length}`
      ).catch(() => ({ ok: false, data: null }));
      if (metaRes.ok && Array.isArray(metaRes.data)) {
        for (const t of metaRes.data) {
          if (t?.id) trackMetaMap.set(String(t.id), t);
        }
      }
    }

    for (const row of rawTableClips) {
      if (!row?.id || !row?.source_id || !row?.source_url) continue;
      if (seenClipIds.has(row.id) || excludeIds.has(row.id)) continue;
      const meta = trackMetaMap.get(String(row.source_id));
      if (meta && isExcludedLamhatItem(meta)) continue;
      seenClipIds.add(row.id);

      const mediaMode = row.media_mode === 'video' ? 'video' : 'audio';
      const cleanTitle = stripTimestampsFromTitle(row.title);
      candidateClips.push({
        clip_id: row.id,
        id: row.id,
        track_id: row.source_id,
        source_id: row.source_id,
        source_url: row.source_url,
        title: cleanTitle,
        content_type: normalizeContentType(row.content_type, mediaMode, cleanTitle),
        media_mode: mediaMode,
        media_type: mediaMode,
        part_number: Math.max(1, Number(row.part_number) || 1),
        total_parts: Math.max(1, Number(row.total_parts) || 1),
        start_sec: Math.max(0, Number(row.start_sec) || 0),
        end_sec: Math.max(12, Number(row.end_sec) || 45),
        clip_start_sec: Math.max(0, Number(row.start_sec) || 0),
        clip_end_sec: Math.max(12, Number(row.end_sec) || 45),
        backdrop_type: row.backdrop_type === 'video' ? 'video' : 'image',
        backdrop_id: String(row.backdrop_id || 'img_madinah_1'),
        random_key: Number(row.random_key) || 0.5,
        reciter_id: meta?.reciter_id || null,
        reciter_name: meta?.reciter_name || 'Verified Sunni Scholar',
        reciter_slug: meta?.reciter_slug || null,
        reciter_avatar_url: meta?.reciter_avatar_url || null,
        category_slug: meta?.category_slug || row.content_type || 'audio',
        surah_number: meta?.surah_number ?? null,
        duration_sec: Number(meta?.duration_sec) || Math.max(45, Number(row.end_sec) || 180),
        audio_url: mediaMode === 'audio' ? row.source_url : (meta?.audio_320k_url || row.source_url),
        r2_audio_url: mediaMode === 'audio' ? row.source_url : (meta?.audio_320k_url || row.source_url),
        video_url: mediaMode === 'video' ? row.source_url : (meta?.video_url || null),
        artwork_url: meta?.cover_url || meta?.reciter_avatar_url || null,
        clip_source: 'virtual_extract',
        source_track_id: row.source_id,
        hook_source: 'virtual_auto_clip',
        deep_link: `https://taffarus.com/clips/${encodeURIComponent(row.source_id)}`,
      });
    }
  }

  // 2. Fallback path when `public.clips` table hasn't been backfilled yet:
  //    Slice verified catalog tracks on the fly into virtual ~45s parts and paginate by `random_key`
  if (candidateClips.length < limit) {
    const offset = (cursor * 24) % 240;
    const [tracksRes, relatedRes] = await Promise.all([
      fetchClipViewRows(
        env,
        `public_verified_tracks?is_live_stream=eq.false${catFilter}&order=is_featured.desc,created_at.desc&limit=120&offset=${offset}`
      ),
      mood
        ? fetchClipViewRows(
            env,
            `public_verified_tracks?is_live_stream=eq.false&order=is_featured.desc,created_at.desc&limit=60`
          )
        : Promise.resolve({ ok: false, data: null }),
    ]);

    const poolRows = [
      ...(Array.isArray(tracksRes?.data) ? tracksRes.data : []),
      ...(Array.isArray(relatedRes?.data) ? relatedRes.data : []),
    ];

    const onTheFly = [];
    for (const t of poolRows) {
      const hasMedia = Boolean(t?.audio_320k_url || t?.audio_64k_url || t?.video_url);
      if (!t?.id || !hasMedia || isExcludedLamhatItem(t)) continue;
      const parts = sliceTrackIntoVirtualClips(t, { randomSalt: sessionSeed });
      for (const p of parts) {
        if (seenClipIds.has(p.id) || excludeIds.has(p.id)) continue;
        seenClipIds.add(p.id);
        onTheFly.push({
          clip_id: p.id,
          id: p.id,
          track_id: t.id,
          source_id: p.source_id,
          source_url: p.source_url,
          title: p.title,
          content_type: p.content_type,
          media_mode: p.media_mode,
          media_type: p.media_mode,
          part_number: p.part_number,
          total_parts: p.total_parts,
          start_sec: p.start_sec,
          end_sec: p.end_sec,
          clip_start_sec: p.start_sec,
          clip_end_sec: p.end_sec,
          backdrop_type: p.backdrop_type,
          backdrop_id: p.backdrop_id,
          random_key: p.random_key,
          reciter_id: t.reciter_id || null,
          reciter_name: t.reciter_name || 'Verified Sunni Scholar',
          reciter_slug: t.reciter_slug || null,
          reciter_avatar_url: t.reciter_avatar_url || null,
          category_slug: t.category_slug || p.content_type,
          surah_number: t.surah_number ?? null,
          duration_sec: Number(t.duration_sec) || 180,
          audio_url: t.audio_320k_url || t.audio_64k_url || p.source_url,
          r2_audio_url: t.audio_320k_url || t.audio_64k_url || p.source_url,
          video_url: p.media_mode === 'video' ? p.source_url : (t.video_url || null),
          artwork_url: t.cover_url || t.reciter_avatar_url || null,
          clip_source: 'virtual_extract',
          source_track_id: t.id,
          hook_source: 'virtual_auto_clip',
          deep_link: `https://taffarus.com/clips/${encodeURIComponent(t.id)}`,
        });
      }
    }

    const pagedFallback = paginateByRandomKey(onTheFly, seedFloat, cursorRk, Math.max(limit * 3, 36));
    candidateClips.push(...pagedFallback.items);
    nextCursorRk = pagedFallback.nextCursorFloat;
  }

  // 3. Enforce strict 5-swipe Anti-Clumping rule across the batch & cross-page boundary
  const antiClumped = enforceAntiClumpingWindow(candidateClips, 5, recentSources);
  const ordered = antiClumped.slice(0, limit);

  if (ordered.length > 0 && rawTableClips.length > 0) {
    const lastRk = Number(ordered[ordered.length - 1].random_key);
    if (Number.isFinite(lastRk)) {
      nextCursorRk = Number(((lastRk + 0.000001) % 1).toFixed(6));
    }
  }

  // Guarantee explicit seedTrackId is slide 0 on initial load
  if (cursor === 0 && seedTrackId) {
    const idx = ordered.findIndex((c) => c.track_id === seedTrackId);
    if (idx > 0) {
      const [pinned] = ordered.splice(idx, 1);
      ordered.unshift(pinned);
    }
  }

  // 4. Hydrate like_count + strictly windowed lyrics_slice ([start_sec, end_sec])
  if (ordered.length > 0) {
    const uniqueTrackIds = Array.from(
      new Set(ordered.map((c) => c.track_id).filter((id) => UUID_RE.test(String(id || ''))))
    );
    if (uniqueTrackIds.length > 0) {
      const inList = uniqueTrackIds.map((id) => encodeURIComponent(id)).join(',');
      const [likesRes, lyricsMetaRes] = await Promise.all([
        sbFetch(env, `tracks?id=in.(${inList})&select=id,like_count`).catch(() => ({
          ok: false,
          data: null,
        })),
        sbFetch(
          env,
          `track_lyrics?track_id=in.(${inList})&status=eq.ready&select=track_id,r2_original_key,language,script,is_rtl`,
          { useService: Boolean(env.SUPABASE_SERVICE_ROLE_KEY) }
        ).catch(() => ({ ok: false, data: null })),
      ]);

      const likeCountMap = new Map();
      if (likesRes.ok && Array.isArray(likesRes.data)) {
        for (const r of likesRes.data) {
          if (r?.id) likeCountMap.set(r.id, Number(r.like_count) || 0);
        }
      }

      const lyricsPayloadByTrackId = new Map();
      if (lyricsMetaRes.ok && Array.isArray(lyricsMetaRes.data) && env.LAWAIH_R2) {
        const readyRows = lyricsMetaRes.data.filter((r) => r?.track_id && r?.r2_original_key);
        await Promise.allSettled(
          readyRows.map(async (row) => {
            try {
              const obj = await env.LAWAIH_R2.get(row.r2_original_key);
              if (!obj) return;
              const parsed = await obj.json();
              if (parsed && Array.isArray(parsed.lines)) {
                lyricsPayloadByTrackId.set(row.track_id, {
                  ...parsed,
                  track_id: row.track_id,
                  language: parsed.language || row.language || 'en',
                  script: parsed.script || row.script || null,
                  is_rtl: parsed.is_rtl !== undefined ? Boolean(parsed.is_rtl) : Boolean(row.is_rtl),
                });
              }
            } catch {
              // ignore individual R2 read error
            }
          })
        );
      }

      for (const clip of ordered) {
        if (likeCountMap.has(clip.track_id)) {
          clip.like_count = likeCountMap.get(clip.track_id);
        }
        const fullLyrics = lyricsPayloadByTrackId.get(clip.track_id);
        if (fullLyrics && Array.isArray(fullLyrics.lines)) {
          const normalizedLines = fullLyrics.lines.map((line) => ({
            ...line,
            start_sec: Number(line?.start_sec ?? line?.start ?? 0),
            end_sec: Number(line?.end_sec ?? line?.end ?? Number(line?.start ?? 0) + 3.5),
          }));
          const strictLines = filterWordsToClipWindow(
            normalizedLines,
            clip.start_sec,
            clip.end_sec
          ).map((line) => ({
            ...line,
            start: line.start_sec,
            end: line.end_sec,
          }));
          if (strictLines.length > 0) {
            clip.lyrics_slice = {
              track_id: clip.track_id,
              language: fullLyrics.language || 'en',
              script: fullLyrics.script || null,
              is_rtl: Boolean(fullLyrics.is_rtl),
              sync_type: strictLines.some((l) => Array.isArray(l.words) && l.words.length > 0) ? 'word' : 'line',
              lines: strictLines,
            };
          }
        }
      }
    }
  }

  // Log served clip impressions asynchronously
  if (env.SUPABASE_SERVICE_ROLE_KEY && ordered.length > 0 && userId !== 'anon_guest') {
    const impRows = ordered.slice(0, 15).map((c, idx) => ({
      user_id: userId,
      item_id: c.track_id,
      item_type: c.content_type === 'quran' ? 'quran' : c.content_type === 'naat' ? 'naat' : 'lecture',
      surface: 'reflection_clips',
      shelf_id: 'clips_vertical',
      position: idx,
      logging_propensity: clampFloat(c.logging_propensity, 0.01, 1.0, 0.85),
      is_exploration: Boolean(c.is_exploration),
      clicked: false,
    }));
    const logTask = sbFetch(env, 'impression_logs', {
      method: 'POST',
      body: impRows,
      useService: true,
      prefer: 'return=minimal',
    });
    if (ctx?.waitUntil) ctx.waitUntil(logTask);
    else await logTask;
  }

  return p2Json({
    ok: true,
    cursor,
    next_cursor: cursor + 1,
    cursor_rk: cursorRk,
    next_cursor_rk: nextCursorRk,
    session_seed: sessionSeed,
    has_more: true,
    count: ordered.length,
    clips: ordered,
    items: ordered,
  });
}

// ============================================================================
// 4. ROUTE 2: POST /api/lamhat/events
// ============================================================================
export async function handleLamhatEventsApi(request, env, ctx) {
  if (request.method !== 'POST') return p2Json({ error: 'Method not allowed' }, 405);

  let body;
  try {
    body = await request.json();
  } catch {
    return p2Json({ error: 'Invalid JSON body' }, 400);
  }

  const userId = sanitizeUserId(body?.userId || body?.user_id || request.headers.get('X-Lawaih-User'));
  if (!userId) return p2Json({ error: 'Valid userId is required' }, 400);

  const trackId = String(body?.track_id || body?.item_id || '').trim();
  if (!UUID_RE.test(trackId)) return p2Json({ error: 'Valid UUID track_id is required' }, 400);

  const rawEventType = String(body?.event_type || '').trim();
  if (!ALLOWED_LAMHAT_EVENTS.has(rawEventType)) {
    return p2Json({ error: 'Invalid Lamhat event_type' }, 400);
  }

  const watchSec = clampInt(body?.watch_sec, 0, 600, 0);
  const clipDurationSec = clampInt(body?.clip_duration_sec, 15, 45, 30);
  const replayCount = clampFloat(body?.replay_count, 0, 20, rawEventType === 'clip_replay' ? 1.5 : 1.0);
  const categorySlug = String(body?.category_slug || 'quran').toLowerCase();
  const itemType = categorySlug === 'quran' ? 'quran' : categorySlug === 'naats' || categorySlug === 'nasheeds' ? 'naat' : 'lecture';

  const action = evaluateLamhatEventAction({
    event_type: rawEventType,
    watch_sec: watchSec,
    clip_duration_sec: clipDurationSec,
    replay_count: replayCount,
  });

  const persistTask = async () => {
    if (!env.SUPABASE_SERVICE_ROLE_KEY) return;

    // Map clip_skip_fast also into skip_early semantics so update_user_vectors_v2 immediately applies Rocchio repulsion
    const persistedEventType = action.normalizedEvent === 'clip_skip_fast' ? 'skip_early' : action.normalizedEvent;

    await sbFetch(env, 'user_events', {
      method: 'POST',
      body: [
        {
          user_id: userId,
          item_id: trackId,
          item_type: itemType,
          event_type: persistedEventType,
          listen_sec: action.normalizedEvent === 'clip_skip_fast' ? Math.min(2, watchSec) : watchSec,
          duration_sec: clipDurationSec,
          volume_level: clampFloat(body?.volume_level, 0, 1, 0.85),
          local_hour: clampInt(body?.local_hour, 0, 23, 12),
          day_of_week: clampInt(body?.day_of_week, 0, 6, 1),
          entropy_weight: 1.0,
          metadata: {
            surface: 'reflection_clips',
            lamhat_event: action.normalizedEvent,
            replay_count: replayCount,
          },
        },
      ],
      useService: true,
      prefer: 'return=minimal',
    });

    await sbFetch(env, 'rpc/record_lamhat_clip_metric', {
      method: 'POST',
      body: {
        p_user_id: userId,
        p_track_id: trackId,
        p_event_type: action.normalizedEvent,
      },
      useService: true,
    });

    await sbFetch(env, 'rpc/update_user_vectors_v2', {
      method: 'POST',
      body: { p_user_id: userId },
      useService: true,
    });
  };

  if (ctx?.waitUntil) ctx.waitUntil(persistTask());
  else await persistTask();

  return p2Json({
    ok: true,
    track_id: trackId,
    event_type: action.normalizedEvent,
    flywheelAction: action,
  });
}

// ============================================================================
// 5. ROUTE 3: POST /api/import/parse (Zero-OAuth Spotify / YouTube / Text / Picker)
// ============================================================================
export async function handleImportParseApi(request) {
  if (request.method !== 'POST') return p2Json({ error: 'Method not allowed' }, 405);

  const clientIp = request.headers.get('CF-Connecting-IP') || 'unknown';
  if (!checkRateLimit(`parse:${clientIp}`, 15, 60_000)) {
    return p2Json({ error: 'Too many import requests. Please wait a minute and try again.' }, 429);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return p2Json({ error: 'Invalid JSON body' }, 400);
  }

  const rawUrl = typeof body?.url === 'string' ? body.url.trim() : '';
  const rawText = typeof body?.rawText === 'string' ? body.rawText.trim() : '';
  const selectedCreators = Array.isArray(body?.creators)
    ? body.creators.map((c) => String(c || '').trim()).filter(Boolean).slice(0, 30)
    : [];

  // Mode 1: Public Spotify / YouTube / YouTube Music Playlist URL
  if (rawUrl) {
    const validated = validateImportPlaylistUrl(rawUrl);
    if (!validated) {
      return p2Json(
        {
          error: 'Only public Spotify, YouTube, or YouTube Music playlist links are supported. You can also paste track names directly.',
        },
        400
      );
    }

    const fetched = await fetchSafePublicPlaylistHtml(validated.url, 6000);
    if (!fetched.ok) {
      return p2Json({
        ok: false,
        requiresTextFallback: true,
        source_platform: validated.platform,
        error: fetched.error || 'Could not read that playlist (it may be private). Paste track or scholar names below instead.',
        items: [],
      }, 200);
    }

    const extracted = extractItemsFromPublicHtml(fetched.html, validated.platform);
    if (extracted.items.length === 0) {
      return p2Json({
        ok: false,
        requiresTextFallback: true,
        source_platform: validated.platform,
        playlistTitle: extracted.playlistTitle,
        error: 'No public tracks were exposed by that link (it may be private or dynamic). Paste your tracklist or tap favorite reciters instead.',
        items: [],
      }, 200);
    }

    return p2Json({
      ok: true,
      source_platform: validated.platform,
      playlistTitle: extracted.playlistTitle,
      rawCount: extracted.items.length,
      items: extracted.items,
    });
  }

  // Mode 2: Quick Artist / Qari / Scholar Picker
  if (selectedCreators.length > 0) {
    const items = selectedCreators.map((name, idx) => {
      const { inferred_category, inferred_language } = inferCategoryAndLanguage(name, name);
      return {
        idx,
        raw_title: name,
        raw_creator: name,
        inferred_category,
        inferred_language,
      };
    });
    return p2Json({
      ok: true,
      source_platform: 'picker',
      playlistTitle: 'My Taffarus Starter Mix',
      rawCount: items.length,
      items,
    });
  }

  // Mode 3: Raw Text / Tracklist Paste
  if (rawText) {
    const items = parseRawTracklistText(rawText);
    if (items.length === 0) {
      return p2Json({ error: 'Please paste at least one track, Surah, or scholar name.' }, 400);
    }
    return p2Json({
      ok: true,
      source_platform: 'text',
      playlistTitle: 'My Migrated Playlist',
      rawCount: items.length,
      items,
    });
  }

  return p2Json({ error: 'Provide a public playlist URL, pasted tracklist, or selected scholars.' }, 400);
}

// ============================================================================
// 6. ROUTE 4: POST /api/import/match (Triple-Hybrid Catalog Matcher)
// ============================================================================
async function runTripleHybridMatching(rawItems, env) {
  const sanitized = (Array.isArray(rawItems) ? rawItems : [])
    .slice(0, MAX_IMPORT_ITEMS)
    .map((it, idx) => ({
      idx,
      raw_title: String(it?.raw_title || '').trim().slice(0, 160),
      raw_creator: String(it?.raw_creator || '').trim().slice(0, 120),
      inferred_category: String(it?.inferred_category || '').toLowerCase().trim().slice(0, 32),
      inferred_language: String(it?.inferred_language || 'Arabic').trim().slice(0, 32),
    }))
    .filter((it) => it.raw_title.length >= 2 || it.raw_creator.length >= 2);

  if (sanitized.length === 0) return [];

  // Pre-compute @cf/baai/bge-m3 semantic vectors in a single batch for Tier 2 semantic fallback
  const embeddings = new Array(sanitized.length).fill(null);
  if (env.AI) {
    try {
      const docs = sanitized.map((it) =>
        [it.raw_title, it.raw_creator, it.inferred_category, it.inferred_language].filter(Boolean).join(' — ')
      );
      const aiRes = await env.AI.run('@cf/baai/bge-m3', { text: docs });
      if (Array.isArray(aiRes?.data)) {
        for (let i = 0; i < Math.min(aiRes.data.length, sanitized.length); i += 1) {
          const vec = aiRes.data[i];
          if (Array.isArray(vec) && vec.length === 1024) {
            embeddings[i] = `[${vec.join(',')}]`;
          }
        }
      }
    } catch {
      // Fallback cleanly to pg_trgm + catalog matching
    }
  }

  const rpcItems = sanitized.map((it, i) => ({
    idx: it.idx,
    raw_title: it.raw_title,
    raw_creator: it.raw_creator,
    inferred_category: it.inferred_category,
    query_embedding: embeddings[i],
  }));

  const rpcRes = await sbFetch(env, 'rpc/match_imported_items', {
    method: 'POST',
    body: { p_items: rpcItems },
    useService: Boolean(env.SUPABASE_SERVICE_ROLE_KEY),
  });

  if (rpcRes.ok && Array.isArray(rpcRes.data)) {
    return rpcRes.data;
  }

  // Fallback when Phase 2 RPC isn't yet deployed: lightweight PostgREST ilike matching
  const fallbackResults = [];
  for (const it of sanitized.slice(0, 25)) {
    const q = normalizeIslamicText(it.raw_title || it.raw_creator);
    const token = q.split(' ').find((w) => w.length >= 3) || q;
    let matched = null;
    if (token) {
      const safeToken = encodeURIComponent(`*${token}*`);
      const res = await sbFetch(
        env,
        `public_verified_tracks?is_live_stream=eq.false&or=(title.ilike.${safeToken},reciter_name.ilike.${safeToken})&select=id,title,reciter_id,reciter_name,category_slug,cover_url,reciter_avatar_url,audio_320k_url,audio_64k_url,duration_sec&limit=1`
      );
      if (res.ok && Array.isArray(res.data) && res.data[0]) {
        matched = res.data[0];
      }
    }
    fallbackResults.push({
      item_idx: it.idx,
      raw_title: it.raw_title,
      raw_creator: it.raw_creator,
      matched_track_id: matched?.id || null,
      matched_title: matched?.title || null,
      matched_reciter_id: matched?.reciter_id || null,
      matched_reciter_name: matched?.reciter_name || null,
      matched_category_slug: matched?.category_slug || null,
      matched_artwork_url: matched?.cover_url || matched?.reciter_avatar_url || null,
      matched_audio_url: matched?.audio_320k_url || matched?.audio_64k_url || null,
      matched_duration_sec: matched?.duration_sec || null,
      match_tier: matched ? 'fuzzy' : 'unmatched',
      confidence: matched ? 0.78 : 0.0,
      match_label: matched ? 'Verified Catalog Match' : 'Not Found',
    });
  }
  return fallbackResults;
}

export async function handleImportMatchApi(request, env) {
  if (request.method !== 'POST') return p2Json({ error: 'Method not allowed' }, 405);

  let body;
  try {
    body = await request.json();
  } catch {
    return p2Json({ error: 'Invalid JSON body' }, 400);
  }

  const items = Array.isArray(body?.items) ? body.items : [];
  if (items.length === 0) return p2Json({ error: 'items array is required' }, 400);

  const matches = await runTripleHybridMatching(items, env);
  const exactMatches = matches.filter((m) => m.match_tier === 'exact' || m.match_tier === 'fuzzy').length;
  const semanticMatches = matches.filter((m) => m.match_tier === 'semantic').length;

  return p2Json({
    ok: true,
    rawCount: items.length,
    exactMatches,
    semanticMatches,
    totalMatched: exactMatches + semanticMatches,
    matches,
  });
}

// ============================================================================
// 7. ROUTE 5: POST /api/import/commit
//    Creates Taffarus playlist, logs import_jobs, synthesizes long_term_vector!
// ============================================================================
export async function handleImportCommitApi(request, env, ctx) {
  if (request.method !== 'POST') return p2Json({ error: 'Method not allowed' }, 405);

  let body;
  try {
    body = await request.json();
  } catch {
    return p2Json({ error: 'Invalid JSON body' }, 400);
  }

  const userId = sanitizeUserId(body?.userId || body?.user_id || request.headers.get('X-Lawaih-User'));
  if (!userId) return p2Json({ error: 'Valid userId is required' }, 400);

  const allowedPlatforms = new Set(['spotify', 'youtube', 'youtube_music', 'picker', 'text']);
  const sourcePlatform = allowedPlatforms.has(String(body?.source_platform || ''))
    ? String(body.source_platform)
    : 'text';
  const playlistTitle = String(body?.playlistTitle || 'Imported on Taffarus').trim().slice(0, 120) || 'Imported on Taffarus';

  // Accept either pre-matched track_ids OR raw items to match & commit in one round-trip
  let matches = Array.isArray(body?.matches) ? body.matches : null;
  if (!matches && Array.isArray(body?.items) && body.items.length > 0) {
    matches = await runTripleHybridMatching(body.items, env);
  }

  const matchedTrackIds = Array.from(
    new Set(
      (matches || [])
        .map((m) => String(m?.matched_track_id || m?.track_id || '').trim())
        .filter((id) => UUID_RE.test(id))
    )
  ).slice(0, MAX_IMPORT_ITEMS);

  const explicitIds = Array.isArray(body?.trackIds)
    ? body.trackIds.map((id) => String(id).trim()).filter((id) => UUID_RE.test(id))
    : [];

  const finalTrackIds = Array.from(new Set([...matchedTrackIds, ...explicitIds])).slice(0, MAX_IMPORT_ITEMS);
  if (finalTrackIds.length === 0) {
    return p2Json({ error: 'No verified Taffarus tracks were matched to commit.' }, 400);
  }

  const rawCount = clampInt(body?.rawCount ?? matches?.length ?? finalTrackIds.length, 1, 200, finalTrackIds.length);
  const exactMatches = clampInt(
    body?.exactMatches ?? (matches ? matches.filter((m) => m.match_tier === 'exact' || m.match_tier === 'fuzzy').length : finalTrackIds.length),
    0,
    200,
    finalTrackIds.length
  );
  const semanticMatches = clampInt(
    body?.semanticMatches ?? (matches ? matches.filter((m) => m.match_tier === 'semantic').length : 0),
    0,
    200,
    0
  );

  let createdPlaylistId = null;
  let tasteSynthesis = null;

  if (env.SUPABASE_SERVICE_ROLE_KEY) {
    // 1. Create public playlist record so the migrated collection is immediately shareable
    const plRes = await sbFetch(env, 'public_playlists', {
      method: 'POST',
      body: [
        {
          user_id: userId,
          title: playlistTitle,
          item_ids: finalTrackIds,
          is_public: false,
        },
      ],
      useService: true,
      prefer: 'return=representation',
    });
    if (plRes.ok && Array.isArray(plRes.data) && plRes.data[0]?.id) {
      createdPlaylistId = plRes.data[0].id;
    }

    // 2. Instant Taste-Vector Synthesis into user_taste_profiles.long_term_vector + format_calibration_ratios
    const synthRes = await sbFetch(env, 'rpc/synthesize_imported_taste_vector', {
      method: 'POST',
      body: {
        p_user_id: userId,
        p_track_ids: finalTrackIds,
      },
      useService: true,
    });
    if (synthRes.ok) {
      tasteSynthesis = synthRes.data;
    }

    // 3. Record import_jobs analytics asynchronously
    const jobTask = sbFetch(env, 'import_jobs', {
      method: 'POST',
      body: [
        {
          user_id: userId,
          source_platform: sourcePlatform,
          source_label: playlistTitle,
          raw_count: rawCount,
          exact_matches: exactMatches,
          semantic_matches: semanticMatches,
          created_playlist_id: createdPlaylistId,
        },
      ],
      useService: true,
      prefer: 'return=minimal',
    });
    if (ctx?.waitUntil) ctx.waitUntil(jobTask);
    else await jobTask;
  }

  return p2Json({
    ok: true,
    playlistId: createdPlaylistId,
    playlistTitle,
    source_platform: sourcePlatform,
    rawCount,
    exactMatches,
    semanticMatches,
    matchedTrackIds: finalTrackIds,
    tasteSynthesis,
    summaryText: `Matched ${finalTrackIds.length}/${rawCount} tracks into "${playlistTitle}" + tuned your personal feed.`,
  });
}
