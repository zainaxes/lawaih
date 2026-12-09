/**
 * Pure Mushaf Book-Like Pagination, Word-Range Selection & Spoken-Word Timing Engine
 */

import type { AyahRecord, ReciterWordSegment, WordToken } from './types';
import type { GuideAttachedContext } from './guideStreamClient';

export interface MushafPage {
  pageIndex: number;
  ayahs: AyahRecord[];
  startAyah: number;
  endAyah: number;
  juz: number;
}

export interface WordSelectionState {
  ayahKey: string;
  surah: number;
  ayahNumber: number;
  startWordIdx: number;
  endWordIdx: number;
  isFullAyah: boolean;
}

export interface WordTimingWindow {
  wordIndex: number;
  /** Canonical 1-based word position matching reciter_audio_timings.word_position */
  wordPosition: number;
  startMs: number;
  endMs: number;
}

const TASHKEEL_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;
const STANDALONE_QURAN_MARKER_RE = /^[\u06D6-\u06ED\u06DE\u06E9\u06DD\uFD3E\uFD3F\u0660-\u0669\u06F0-\u06F9\u200C-\u200F\s]+$/u;

/**
 * Returns true if a token is strictly a non-word Quranic annotation marker:
 * Waqf / pause signs (ۖ ۗ ۘ ۙ ۚ ۛ ۜ), Rub-el-Hizb (۞), Sajdah (۩), or Ayah-end markers (۝ / ﴿١﴾).
 * Such markers MUST NEVER be assigned a `wordPosition` or counted in `ayah.words`.
 */
export function isNonWordQuranMarker(token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return true;
  return STANDALONE_QURAN_MARKER_RE.test(trimmed);
}

/**
 * Tokenizes Arabic Uthmani text into strictly clickable Quranic words with canonical
 * 1-based `position` values that align 1-to-1 with reciter word-level timing segments.
 * Standalone Waqf signs (ۖ ۗ ۘ ۙ ۚ ۛ ۜ), Sajdah (۩), and Rub-el-Hizb (۞) are preserved
 * visually via `waqf_before` / `waqf_after` without shifting any word's `position`.
 */
export function tokenizeArabicWordsClean(ayahKey: string, arabicText: string): WordToken[] {
  const rawTokens = arabicText.trim().split(/\s+/).filter(Boolean);
  const words: WordToken[] = [];
  let pendingLeadingMarkers: string[] = [];

  for (const tok of rawTokens) {
    if (isNonWordQuranMarker(tok)) {
      if (words.length === 0) {
        pendingLeadingMarkers.push(tok);
      } else {
        const prev = words[words.length - 1];
        prev.waqf_after = prev.waqf_after ? `${prev.waqf_after} ${tok}` : tok;
      }
      continue;
    }

    const pos = words.length + 1;
    const entry: WordToken = {
      id: `${ayahKey}:${pos}`,
      position: pos,
      text_uthmani: tok,
    };
    if (pendingLeadingMarkers.length > 0) {
      entry.waqf_before = pendingLeadingMarkers.join(' ');
      pendingLeadingMarkers = [];
    }
    words.push(entry);
  }

  return words;
}

/**
 * Splits a Surah's Ayahs into calm, readable, book-like single pages.
 * Guarantees every page has at least 1 Ayah and balances text weight for one-screen reading.
 */
export function paginateSurahAyahs(
  ayahs: ReadonlyArray<AyahRecord>,
  maxCharsPerPage = 540,
  maxAyahsPerPage = 9
): MushafPage[] {
  if (!ayahs || ayahs.length === 0) return [];

  const pages: MushafPage[] = [];
  let current: AyahRecord[] = [];
  let charWeight = 0;

  for (const ayah of ayahs) {
    const cleanLen = ayah.text_uthmani.replace(TASHKEEL_RE, '').trim().length;
    const ayahWeight = Math.max(36, cleanLen + 14);

    if (
      current.length > 0 &&
      (charWeight + ayahWeight > maxCharsPerPage || current.length >= maxAyahsPerPage)
    ) {
      pages.push({
        pageIndex: pages.length,
        ayahs: current,
        startAyah: current[0].ayah,
        endAyah: current[current.length - 1].ayah,
        juz: current[0].juz,
      });
      current = [];
      charWeight = 0;
    }

    current.push(ayah);
    charWeight += ayahWeight;
  }

  if (current.length > 0) {
    pages.push({
      pageIndex: pages.length,
      ayahs: current,
      startAyah: current[0].ayah,
      endAyah: current[current.length - 1].ayah,
      juz: current[0].juz,
    });
  }

  return pages;
}

export function findPageIndexForAyah(
  pages: ReadonlyArray<MushafPage>,
  ayahNumber: number
): number {
  if (pages.length === 0) return 0;
  const idx = pages.findIndex((p) => ayahNumber >= p.startAyah && ayahNumber <= p.endAyah);
  return idx >= 0 ? idx : 0;
}

export function getNextMushafLocation(
  surah: number,
  pageIndex: number,
  totalPagesInSurah: number
): { surah: number; pageIndex: number } | null {
  if (pageIndex + 1 < totalPagesInSurah) {
    return { surah, pageIndex: pageIndex + 1 };
  }
  if (surah < 114) {
    return { surah: surah + 1, pageIndex: 0 };
  }
  return null;
}

export function getPrevMushafLocation(
  surah: number,
  pageIndex: number
): { surah: number; pageIndex: number | 'last' } | null {
  if (pageIndex > 0) {
    return { surah, pageIndex: pageIndex - 1 };
  }
  if (surah > 1) {
    return { surah: surah - 1, pageIndex: 'last' };
  }
  return null;
}

/**
 * Creates a normalized inclusive word range selection (single word, phrase, or full Ayah).
 */
export function normalizeWordSelection(
  ayah: AyahRecord,
  anchorWordIdx: number,
  focusWordIdx: number
): WordSelectionState {
  const maxIdx = Math.max(0, ayah.words.length - 1);
  const clampedA = Math.max(0, Math.min(maxIdx, anchorWordIdx));
  const clampedB = Math.max(0, Math.min(maxIdx, focusWordIdx));
  const startWordIdx = Math.min(clampedA, clampedB);
  const endWordIdx = Math.max(clampedA, clampedB);
  const isFullAyah = ayah.words.length > 0 && startWordIdx === 0 && endWordIdx === maxIdx;

  return {
    ayahKey: ayah.key,
    surah: ayah.surah,
    ayahNumber: ayah.ayah,
    startWordIdx,
    endWordIdx,
    isFullAyah,
  };
}

export function buildSelectionGuideContext(
  surahNameEn: string,
  ayah: AyahRecord,
  selection: WordSelectionState,
  translationLang: 'ur' | 'en'
): GuideAttachedContext {
  const selectedWords = ayah.words.slice(selection.startWordIdx, selection.endWordIdx + 1);
  const arabicText = selection.isFullAyah
    ? ayah.text_uthmani
    : selectedWords.map((w) => w.text_uthmani).join(' ');

  const kanzEntry =
    ayah.translations.find((t) => t.language === translationLang) || ayah.translations[0];

  const wordCount = selectedWords.length;
  const kind: GuideAttachedContext['kind'] = selection.isFullAyah
    ? 'quran_ayah'
    : wordCount === 1
      ? 'quran_word'
      : 'quran_phrase';

  const reference = selection.isFullAyah
    ? `Surah ${surahNameEn} ${ayah.key}`
    : `Surah ${surahNameEn} ${ayah.key} (${arabicText})`;

  const wordGlosses = selectedWords
    .map((w) => (translationLang === 'ur' ? w.meaning_ur || w.meaning_en : w.meaning_en || w.meaning_ur))
    .filter(Boolean)
    .join(' · ');

  return {
    kind,
    label: selection.isFullAyah
      ? `${surahNameEn} ${ayah.key}`
      : `${surahNameEn} ${ayah.key} · ${arabicText}`,
    reference,
    arabic: arabicText,
    translation: selection.isFullAyah
      ? kanzEntry?.text
      : wordGlosses
        ? `${wordGlosses} — Ayah (${kanzEntry?.edition_label || 'Kanzul Iman'}): ${kanzEntry?.text || ''}`
        : kanzEntry?.text,
  };
}

/**
 * Computes spoken-word timing windows across an Ayah's duration (ms).
 * Priority:
 *  1. Verified reciter word segments (`reciterSegments`), matched STRICTLY by `segment.word_position === word.position`.
 *  2. Explicit per-word `word.timing` timestamps when present on all words.
 *  3. Deterministic letter-weight pacing fallback.
 */
export function computeWordTimingWindows(
  words: ReadonlyArray<WordToken>,
  durationMs: number,
  reciterSegments?: ReadonlyArray<ReciterWordSegment> | null
): WordTimingWindow[] {
  if (!words || words.length === 0) return [];
  const safeDuration = Math.max(500, durationMs);

  // 1. Canonical reciter segments matched STRICTLY by 1-based word.position (zero off-by-one / Waqf drift)
  if (reciterSegments && reciterSegments.length > 0) {
    const byPos = new Map<number, ReciterWordSegment>();
    for (const seg of reciterSegments) {
      if (
        Number.isInteger(seg.word_position) &&
        seg.word_position >= 1 &&
        Number.isFinite(seg.start_ms) &&
        Number.isFinite(seg.end_ms) &&
        seg.end_ms > seg.start_ms
      ) {
        const existing = byPos.get(seg.word_position);
        if (!existing) {
          byPos.set(seg.word_position, seg);
        } else {
          // If a word spans repeated sub-segments, cover its full [min start, max end]
          byPos.set(seg.word_position, {
            word_position: seg.word_position,
            start_ms: Math.min(existing.start_ms, seg.start_ms),
            end_ms: Math.max(existing.end_ms, seg.end_ms),
          });
        }
      }
    }

    const matchedCount = words.filter((w) => byPos.has(w.position)).length;
    if (matchedCount > 0 && matchedCount === words.length) {
      return words.map((w, idx) => {
        const seg = byPos.get(w.position)!;
        return {
          wordIndex: idx,
          wordPosition: w.position,
          startMs: seg.start_ms,
          endMs: seg.end_ms,
        };
      });
    }
  }

  // 2. Explicit timing metadata attached directly to WordToken[]
  const hasExplicit = words.every(
    (w) =>
      w.timing &&
      typeof w.timing.start_ms === 'number' &&
      typeof w.timing.end_ms === 'number' &&
      w.timing.end_ms > w.timing.start_ms
  );
  if (hasExplicit) {
    return words.map((w, idx) => ({
      wordIndex: idx,
      wordPosition: w.position,
      startMs: w.timing!.start_ms,
      endMs: w.timing!.end_ms,
    }));
  }

  // 3. Deterministic letter-weight fallback
  const weights = words.map((w) => {
    const base = w.text_uthmani.replace(TASHKEEL_RE, '').trim().length;
    const maddBonus = /[اوىٰٓ]/.test(w.text_uthmani) ? 1.5 : 0;
    return Math.max(2, base + maddBonus);
  });
  const totalWeight = weights.reduce((acc, v) => acc + v, 0) || 1;

  let cursor = 0;
  return weights.map((weight, idx) => {
    const startMs = Math.round(cursor);
    cursor += (weight / totalWeight) * safeDuration;
    const endMs = idx === weights.length - 1 ? Math.round(safeDuration) : Math.round(cursor);
    return {
      wordIndex: idx,
      wordPosition: words[idx].position,
      startMs,
      endMs: Math.max(startMs + 40, endMs),
    };
  });
}

export function resolveActiveWordIndex(
  windows: ReadonlyArray<WordTimingWindow>,
  currentTimeMs: number
): number {
  if (windows.length === 0) return -1;
  if (currentTimeMs <= windows[0].startMs) return 0;
  for (let i = 0; i < windows.length; i += 1) {
    if (currentTimeMs >= windows[i].startMs && currentTimeMs < windows[i].endMs) {
      return i;
    }
  }
  return windows.length - 1;
}

export function resolveSeekTimeForWord(
  windows: ReadonlyArray<WordTimingWindow>,
  wordIndex: number
): number {
  if (windows.length === 0) return 0;
  const clamped = Math.max(0, Math.min(windows.length - 1, wordIndex));
  return windows[clamped].startMs;
}

export function toArabicIndicDigits(value: number): string {
  const map = ['٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩'];
  return String(value).replace(/\d/g, (d) => map[Number(d)] || d);
}
