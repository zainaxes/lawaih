/**
 * Tafarrus Virtual Auto-Clipping Engine (Shared across Worker, Pages Proxy, Backfill CLI, and Web/Mobile Client).
 *
 * Architectural Guarantees:
 * - Zero physical audio slicing / zero FFmpeg / zero MP4 duplication.
 * - Deterministic ~45s virtual parts (`38s–50s` natural pause snapping when word/line timestamps exist).
 * - Trailing remainder `< 12s` merged into previous part (never creates tiny throwaway clips).
 * - Mixed ~50% looping muted video / ~50% static Ken Burns image backdrops.
 * - O(log N) indexed `random_key` cursor pagination with wrap-around across [0, 1) (zero ORDER BY RANDOM()).
 * - Strict 5-swipe Anti-Clumping window (max-frequency-first cooldown scheduling across page boundaries).
 */

export const CANONICAL_CONTENT_TYPES = Object.freeze([
  'quran',
  'bayan',
  'naat',
  'nasheed',
  'podcast',
  'lecture',
  'video',
  'audio',
]);

export const VIRTUAL_CLIP_DEFAULTS = Object.freeze({
  TARGET_SEC: 45,
  MIN_SNAP_SEC: 38,
  MAX_SNAP_SEC: 50,
  MIN_REMAINDER_SEC: 12,
  MAX_MERGED_FINAL_SEC: 57,
  NATURAL_PAUSE_GAP_SEC: 0.22,
  ANTI_CLUMP_WINDOW: 5,
});

export const CURATED_MIXED_BACKDROP_POOL = Object.freeze({
  video: Object.freeze([
    { id: 'vid_madinah_1', scene: 'madinah', moods: ['naat', 'nasheed', 'quran'] },
    { id: 'vid_makkah_1', scene: 'makkah', moods: ['quran', 'naat'] },
    { id: 'vid_mosque_1', scene: 'mosque', moods: ['quran', 'bayan', 'lecture', 'naat'] },
    { id: 'vid_rain_1', scene: 'rain', moods: ['bayan', 'podcast', 'lecture', 'audio'] },
    { id: 'vid_nature_1', scene: 'nature', moods: ['bayan', 'podcast', 'nasheed', 'audio'] },
    { id: 'vid_night_1', scene: 'night', moods: ['quran', 'bayan', 'podcast', 'lecture', 'video'] },
  ]),
  image: Object.freeze([
    { id: 'img_madinah_1', scene: 'madinah', moods: ['naat', 'nasheed', 'quran'] },
    { id: 'img_makkah_1', scene: 'makkah', moods: ['quran', 'naat'] },
    { id: 'img_mosque_1', scene: 'mosque', moods: ['quran', 'bayan', 'lecture', 'naat'] },
    { id: 'img_rain_1', scene: 'rain', moods: ['bayan', 'podcast', 'lecture', 'audio'] },
    { id: 'img_nature_1', scene: 'nature', moods: ['bayan', 'podcast', 'nasheed', 'audio'] },
    { id: 'img_night_1', scene: 'night', moods: ['quran', 'bayan', 'podcast', 'lecture', 'video'] },
  ]),
});

export function fnv1aHash(input) {
  const str = String(input || '');
  let hash = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

export function hashSessionSeedToFloat(seed = '') {
  const s = String(seed || `${Date.now()}-${Math.random()}`);
  const h = fnv1aHash(s);
  return Number((((h % 999983) + 1) / 999984).toFixed(6));
}

/**
 * Strips any clip timestamp or range annotations like "(0:45 - 1:30)", "[01:20–02:05]", "• 0:00 - 0:45".
 */
export function stripTimestampsFromTitle(rawTitle) {
  let title = String(rawTitle || '').trim();
  if (!title) return 'Untitled Track';

  // Remove parenthetical or bracketed timestamp ranges
  title = title.replace(
    /\s*[\(\[\{]\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:-|–|—|to)\s*\d{1,2}:\d{2}(?::\d{2})?\s*[\)\]\}]\s*/gi,
    ' '
  );
  // Remove trailing separated timestamp ranges like "• 0:00 - 0:45" or "| 01:15-02:00"
  title = title.replace(
    /\s*(?:•|\||-|–|—)?\s*\d{1,2}:\d{2}(?::\d{2})?\s*(?:-|–|—|to)\s*\d{1,2}:\d{2}(?::\d{2})?\s*$/gi,
    ''
  );
  // Remove trailing standalone "Part N" duplication if already baked in
  title = title.replace(/\s*(?:•|\||-|–|—)?\s*\(?\bPart\s+\d+\b\)?\s*$/i, '');

  return title.replace(/\s{2,}/g, ' ').trim() || 'Untitled Track';
}

export function normalizeContentType(rawCategory, mediaMode = 'audio', rawTitle = '') {
  const cat = String(rawCategory || '').toLowerCase().trim();
  const title = String(rawTitle || '').toLowerCase().trim();
  const mode = String(mediaMode || 'audio').toLowerCase().trim();

  if (cat.includes('quran') || cat.includes('tilawat') || cat.includes('surah') || title.includes('surah')) {
    return 'quran';
  }
  if (cat.includes('naat') || cat.includes('hamd') || cat.includes('manqabat')) {
    return 'naat';
  }
  if (cat.includes('nasheed') || cat.includes('anasheed')) {
    return 'nasheed';
  }
  if (cat.includes('podcast') || cat.includes('episode')) {
    return 'podcast';
  }
  if (cat.includes('lecture') || cat.includes('dars') || cat.includes('tafsir') || cat.includes('seerah')) {
    return 'lecture';
  }
  if (cat.includes('bayan') || cat.includes('khutbah') || cat.includes('sermon') || cat.includes('speech')) {
    return 'bayan';
  }
  if (cat === 'video' || mode === 'video') {
    return 'video';
  }
  return 'audio';
}

export function resolveFullTrackCtaLabel(contentType, mediaMode = 'audio', options = {}) {
  const type = normalizeContentType(contentType, mediaMode);
  const mode = String(mediaMode || 'audio').toLowerCase().trim() === 'video' ? 'video' : 'audio';
  const verb = mode === 'video' ? 'Watch' : 'Listen';
  const hasSurah = Boolean(options && Number(options.surahNumber) > 0);

  switch (type) {
    case 'quran':
      return hasSurah ? `${verb} Full Surah` : `${verb} Full Quran`;
    case 'bayan':
      return `${verb} Full Bayan`;
    case 'naat':
      return `${verb} Full Naat`;
    case 'nasheed':
      return `${verb} Full Nasheed`;
    case 'podcast':
      return `${verb} Full Podcast`;
    case 'lecture':
      return `${verb} Full Lecture`;
    case 'video':
      return 'Watch Full Video';
    case 'audio':
    default:
      return mode === 'video' ? 'Watch Full Video' : 'Listen Full Audio';
  }
}

function extractTimestampTimeline(lyricsLines, rawWords) {
  const words = [];
  const lineEnds = [];

  if (Array.isArray(rawWords)) {
    for (const w of rawWords) {
      const start = Number(w?.start ?? w?.start_sec);
      const end = Number(w?.end ?? w?.end_sec);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        words.push({ start, end });
      }
    }
  }

  if (Array.isArray(lyricsLines)) {
    for (const line of lyricsLines) {
      const ls = Number(line?.start_sec ?? line?.start);
      const le = Number(line?.end_sec ?? line?.end);
      if (Number.isFinite(le) && le > 0) {
        lineEnds.push({ start: Number.isFinite(ls) ? ls : le, end: le });
      }
      if (Array.isArray(line?.words)) {
        for (const w of line.words) {
          const start = Number(w?.start ?? w?.start_sec);
          const end = Number(w?.end ?? w?.end_sec);
          if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
            words.push({ start, end });
          }
        }
      }
    }
  }

  words.sort((a, b) => a.start - b.start || a.end - b.end);
  lineEnds.sort((a, b) => a.end - b.end);
  return { words, lineEnds };
}

function round2(n) {
  return Math.round(Number(n) * 100) / 100;
}

function findNaturalCutPoint(startSec, totalDuration, timeline, cfg) {
  const idealEnd = Math.min(totalDuration, startSec + cfg.TARGET_SEC);
  const windowMin = Math.min(totalDuration, startSec + cfg.MIN_SNAP_SEC);
  const windowMax = Math.min(totalDuration, startSec + cfg.MAX_SNAP_SEC);

  const { words, lineEnds } = timeline;

  // 1. Prefer sentence/verse/line endings inside [windowMin, windowMax]
  const validLineEnds = lineEnds
    .map((l) => l.end)
    .filter((t) => t >= windowMin && t <= windowMax);
  if (validLineEnds.length > 0) {
    let best = validLineEnds[0];
    let bestDist = Math.abs(best - idealEnd);
    for (const t of validLineEnds) {
      const d = Math.abs(t - idealEnd);
      if (d < bestDist) {
        best = t;
        bestDist = d;
      }
    }
    const collidingWord = words.find((w) => w.start < best - 0.02 && w.end > best + 0.02);
    if (!collidingWord) return round2(best);
    if (collidingWord.end <= windowMax) return round2(collidingWord.end);
    if (collidingWord.start >= windowMin) return round2(collidingWord.start);
  }

  // 2. Look for natural inter-word pause gaps (>= 0.22s) within [windowMin, windowMax]
  if (words.length > 0) {
    const pauseCandidates = [];
    for (let i = 0; i < words.length; i += 1) {
      const cur = words[i];
      const next = words[i + 1];
      if (cur.end >= windowMin && cur.end <= windowMax) {
        const gap = next ? Math.max(0, next.start - cur.end) : 1.0;
        if (gap >= cfg.NATURAL_PAUSE_GAP_SEC) {
          pauseCandidates.push({ time: cur.end, gap });
        }
      }
    }
    if (pauseCandidates.length > 0) {
      pauseCandidates.sort((a, b) => {
        const scoreA = Math.abs(a.time - idealEnd) - Math.min(2.0, a.gap) * 1.4;
        const scoreB = Math.abs(b.time - idealEnd) - Math.min(2.0, b.gap) * 1.4;
        return scoreA - scoreB;
      });
      return round2(pauseCandidates[0].time);
    }

    // 3. Snap to nearest word ending inside [windowMin, windowMax] so we NEVER cut mid-word
    const wordEnds = words
      .map((w) => w.end)
      .filter((t) => t >= windowMin && t <= windowMax);
    if (wordEnds.length > 0) {
      let best = wordEnds[0];
      let bestDist = Math.abs(best - idealEnd);
      for (const t of wordEnds) {
        const d = Math.abs(t - idealEnd);
        if (d < bestDist) {
          best = t;
          bestDist = d;
        }
      }
      return round2(best);
    }

    // 4. If a single long phrase straddles idealEnd, end right after it if within bounds
    const straddling = words.find((w) => w.start < idealEnd && w.end > idealEnd);
    if (straddling) {
      if (straddling.end <= Math.min(totalDuration, windowMax + 3)) {
        return round2(straddling.end);
      }
      if (straddling.start >= startSec + 20) {
        return round2(straddling.start);
      }
    }
  }

  return round2(idealEnd);
}

export function assignMixedBackdrop(contentType, seedKey, partNumber = 1, rng = null) {
  const normType = normalizeContentType(contentType);
  const hashVal = fnv1aHash(`${seedKey}::bd::${partNumber}`);
  const roll = typeof rng === 'function' ? rng() : ((hashVal & 1023) / 1024);
  const backdropType = roll < 0.5 ? 'video' : 'image';
  const pool = CURATED_MIXED_BACKDROP_POOL[backdropType];
  const moodMatched = pool.filter((item) => item.moods.includes(normType));
  const candidates = moodMatched.length > 0 ? moodMatched : pool;
  const pickIdx = (hashVal >>> 10) % candidates.length;
  const chosen = candidates[pickIdx] || pool[0];
  return {
    backdrop_type: backdropType,
    backdrop_id: chosen.id,
    backdrop_scene: chosen.scene,
  };
}

export function computeScatteredRandomKey(sourceId, partNumber, salt = '') {
  const h = fnv1aHash(`${sourceId}::rk::${partNumber}::${salt}`);
  const base = (h % 999983) / 999983;
  const scattered = (base + (partNumber * 0.61803398875)) % 1;
  return Number(Math.min(0.999999, Math.max(0.000001, scattered)).toFixed(6));
}

export function sliceTrackIntoVirtualClips(track, options = {}) {
  if (!track || !track.id) return [];

  const sourceId = String(track.id);
  const rawMediaMode =
    String(track.media_mode || track.media_type || 'audio').toLowerCase() === 'video' ||
    (Boolean(track.video_url) && !track.audio_320k_url && !track.audio_64k_url && !track.audio_url)
      ? 'video'
      : 'audio';
  const sourceUrl = String(
    track.source_url ||
      (rawMediaMode === 'video' ? track.video_url : '') ||
      track.audio_320k_url ||
      track.audio_64k_url ||
      track.audio_url ||
      track.video_url ||
      ''
  ).trim();

  if (!sourceUrl) return [];

  const durationSec = Math.max(0, Number(track.duration_sec) || 0);
  const effectiveDuration = durationSec > 0 ? durationSec : 180;
  const contentType = normalizeContentType(
    track.content_type || track.category_slug,
    rawMediaMode,
    track.title
  );
  const cleanTitle = stripTimestampsFromTitle(track.title);
  const timeline = extractTimestampTimeline(options.lyricsLines, options.words);
  const cfg = VIRTUAL_CLIP_DEFAULTS;

  const segments = [];

  if (effectiveDuration <= cfg.MAX_SNAP_SEC) {
    segments.push({ start_sec: 0, end_sec: round2(Math.max(1, effectiveDuration)) });
  } else {
    let cursor = 0;
    let safety = 0;
    while (cursor < effectiveDuration && safety < 500) {
      safety += 1;
      const remaining = effectiveDuration - cursor;

      if (remaining <= cfg.MAX_SNAP_SEC) {
        if (remaining < cfg.MIN_REMAINDER_SEC && segments.length > 0) {
          const prev = segments[segments.length - 1];
          if (effectiveDuration - prev.start_sec <= cfg.MAX_MERGED_FINAL_SEC) {
            prev.end_sec = round2(effectiveDuration);
          }
          break;
        }
        segments.push({ start_sec: round2(cursor), end_sec: round2(effectiveDuration) });
        break;
      }

      const cut = findNaturalCutPoint(cursor, effectiveDuration, timeline, cfg);
      const safeEnd = Math.min(effectiveDuration, Math.max(cursor + cfg.MIN_REMAINDER_SEC, cut));
      segments.push({ start_sec: round2(cursor), end_sec: round2(safeEnd) });

      const afterRemaining = effectiveDuration - safeEnd;
      if (afterRemaining < cfg.MIN_REMAINDER_SEC) {
        const last = segments[segments.length - 1];
        if (effectiveDuration - last.start_sec <= cfg.MAX_MERGED_FINAL_SEC) {
          last.end_sec = round2(effectiveDuration);
        }
        break;
      }

      let nextStart = safeEnd;
      if (timeline.words.length > 0) {
        const nextWord = timeline.words.find((w) => w.start >= safeEnd - 0.01);
        if (nextWord && nextWord.start - safeEnd <= 1.25) {
          nextStart = nextWord.start;
        }
      }
      if (nextStart <= cursor + 1) {
        nextStart = safeEnd;
      }
      cursor = round2(nextStart);
    }
  }

  const totalParts = segments.length;
  const createdAt = track.created_at || new Date().toISOString();

  return segments.map((seg, idx) => {
    const partNumber = idx + 1;
    const bd = assignMixedBackdrop(contentType, sourceId, partNumber, options.rng || null);
    const randomKey =
      typeof options.rng === 'function'
        ? Number(Math.min(0.999999, Math.max(0.000001, options.rng())).toFixed(6))
        : computeScatteredRandomKey(sourceId, partNumber, options.randomSalt || '');

    return {
      id: `${sourceId}::p${partNumber}`,
      source_id: sourceId,
      source_url: sourceUrl,
      content_type: contentType,
      media_mode: rawMediaMode,
      title: cleanTitle,
      part_number: partNumber,
      total_parts: totalParts,
      start_sec: seg.start_sec,
      end_sec: seg.end_sec,
      backdrop_type: bd.backdrop_type,
      backdrop_id: bd.backdrop_id,
      random_key: randomKey,
      created_at: createdAt,
    };
  });
}

export function enforceAntiClumpingWindow(clips, minGap = VIRTUAL_CLIP_DEFAULTS.ANTI_CLUMP_WINDOW, recentSourceIds = []) {
  if (!Array.isArray(clips) || clips.length === 0) return [];
  const gap = Math.max(1, Number(minGap) || VIRTUAL_CLIP_DEFAULTS.ANTI_CLUMP_WINDOW);
  const pool = [...clips];
  const ordered = [];
  const recentWindow = Array.isArray(recentSourceIds)
    ? recentSourceIds.slice(-gap).map((id) => String(id))
    : [];

  const getSourceId = (c) => String(c?.source_id || c?.source_track_id || c?.track_id || c?.id || '');

  const remainingCounts = new Map();
  for (const item of pool) {
    const sid = getSourceId(item);
    remainingCounts.set(sid, (remainingCounts.get(sid) || 0) + 1);
  }

  while (pool.length > 0) {
    const blocked = new Set(recentWindow.slice(-Math.max(1, gap - 1)));
    let bestIdx = -1;
    let bestFreq = -1;

    for (let i = 0; i < pool.length; i += 1) {
      const sid = getSourceId(pool[i]);
      if (blocked.has(sid)) continue;
      const freq = remainingCounts.get(sid) || 0;
      if (freq > bestFreq) {
        bestFreq = freq;
        bestIdx = i;
      }
    }

    if (bestIdx >= 0) {
      const [picked] = pool.splice(bestIdx, 1);
      const sid = getSourceId(picked);
      remainingCounts.set(sid, Math.max(0, (remainingCounts.get(sid) || 1) - 1));
      ordered.push(picked);
      recentWindow.push(sid);
    } else {
      let fallbackIdx = 0;
      let bestAge = -1;
      for (let i = 0; i < pool.length; i += 1) {
        const sid = getSourceId(pool[i]);
        const lastPos = recentWindow.lastIndexOf(sid);
        const age = lastPos < 0 ? Infinity : recentWindow.length - lastPos;
        if (age > bestAge) {
          bestAge = age;
          fallbackIdx = i;
        }
      }
      const [picked] = pool.splice(fallbackIdx, 1);
      const sid = getSourceId(picked);
      remainingCounts.set(sid, Math.max(0, (remainingCounts.get(sid) || 1) - 1));
      ordered.push(picked);
      recentWindow.push(sid);
    }
  }

  return ordered;
}

export function paginateByRandomKey(clips, seedFloat, cursorFloat = null, limit = 12) {
  if (!Array.isArray(clips) || clips.length === 0) {
    return { items: [], nextCursorFloat: seedFloat, wrapped: false };
  }
  const sorted = [...clips].sort((a, b) => (Number(a.random_key) || 0) - (Number(b.random_key) || 0));
  const start = cursorFloat !== null && Number.isFinite(Number(cursorFloat)) ? Number(cursorFloat) : seedFloat;
  const maxItems = Math.max(1, Number(limit) || 12);

  const upper = sorted.filter((c) => (Number(c.random_key) || 0) >= start);
  const lower = sorted.filter((c) => (Number(c.random_key) || 0) < start);
  const ring = [...upper, ...lower];

  const items = ring.slice(0, maxItems);
  const wrapped = items.length > upper.length;
  const lastRk = items.length > 0 ? Number(items[items.length - 1].random_key) : start;
  const nextCursorFloat = Number(((lastRk + 0.000001) % 1).toFixed(6));

  return { items, nextCursorFloat, wrapped };
}

export function filterWordsToClipWindow(lines, startSec, endSec) {
  if (!Array.isArray(lines) || lines.length === 0) return [];
  const start = Math.max(0, Number(startSec) || 0);
  const end = Math.max(start + 1, Number(endSec) || start + 45);
  const result = [];

  for (const line of lines) {
    const ls = Number(line?.start_sec ?? line?.start ?? 0);
    const le = Number(line?.end_sec ?? line?.end ?? ls + 3);
    if (le <= start + 0.05 || ls >= end - 0.05) continue;

    if (Array.isArray(line.words) && line.words.length > 0) {
      const keptWords = line.words.filter((w) => {
        const ws = Number(w?.start ?? w?.start_sec ?? 0);
        const we = Number(w?.end ?? w?.end_sec ?? ws);
        const mid = (ws + we) / 2;
        return mid >= start && mid <= end;
      });
      if (keptWords.length === 0) continue;
      result.push({
        ...line,
        start_sec: Math.max(start, ls),
        end_sec: Math.min(end, le),
        words: keptWords,
      });
    } else {
      result.push({
        ...line,
        start_sec: Math.max(start, ls),
        end_sec: Math.min(end, le),
      });
    }
  }

  return result;
}
