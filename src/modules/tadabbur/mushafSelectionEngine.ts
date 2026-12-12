/**
 * Taffarus Tadabbur — Interactive Mushaf Selection, Scope-Gated Study Tabs & Audio State Machine
 *
 * Pure, deterministic, zero-DOM-dependency core logic (unit-tested via node:test).
 */

import type { AyahRecord, ReciterWordSegment, WordToken } from './types';
import type { WordTimingWindow } from './mushafPagination';

// ---------------------------------------------------------------------------
// 1. Unified Authoritative Audio & Recitation State Machine
// ---------------------------------------------------------------------------

export type AudioState =
  | 'IDLE'
  | 'PLAYING_CONTINUOUS'
  | 'PAUSED_MANUAL'
  | 'PAUSED_BY_SELECTION'
  | 'PLAYING_SCOPED_CLIP';

export interface RecitationCursor {
  surahId: number;
  ayahId: number;
  wordIndex: number;
  timestampMs: number;
  pageNumber: number;
  updatedAt: number;
}

export interface SelectionResumeSnapshot {
  wasPlayingContinuous: boolean;
  cursor: RecitationCursor | null;
}

export interface AudioMachineState {
  audioState: AudioState;
  recitationCursor: RecitationCursor | null;
  resumeSnapshot: SelectionResumeSnapshot | null;
}

const KEY_RECITATION_CURSOR = 'lawaih_tadabbur_recitation_cursor_v1';

function safeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

export function loadRecitationCursor(): RecitationCursor | null {
  const raw = safeStorage()?.getItem(KEY_RECITATION_CURSOR);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    if (
      Number.isInteger(p?.surahId) &&
      p.surahId >= 1 &&
      p.surahId <= 114 &&
      Number.isInteger(p?.ayahId) &&
      p.ayahId >= 1 &&
      Number.isInteger(p?.wordIndex) &&
      p.wordIndex >= 0 &&
      typeof p?.timestampMs === 'number' &&
      p.timestampMs >= 0 &&
      Number.isInteger(p?.pageNumber) &&
      p.pageNumber >= 0
    ) {
      return {
        surahId: p.surahId,
        ayahId: p.ayahId,
        wordIndex: p.wordIndex,
        timestampMs: p.timestampMs,
        pageNumber: p.pageNumber,
        updatedAt: typeof p.updatedAt === 'number' ? p.updatedAt : Date.now(),
      };
    }
  } catch {
    // ignore malformed storage
  }
  return null;
}

export function saveRecitationCursor(cursor: RecitationCursor | null): void {
  const st = safeStorage();
  if (!st) return;
  if (!cursor) {
    st.removeItem(KEY_RECITATION_CURSOR);
    return;
  }
  st.setItem(KEY_RECITATION_CURSOR, JSON.stringify(cursor));
}

export function createInitialAudioMachineState(
  savedCursor: RecitationCursor | null = null
): AudioMachineState {
  return {
    audioState: savedCursor ? 'PAUSED_MANUAL' : 'IDLE',
    recitationCursor: savedCursor,
    resumeSnapshot: null,
  };
}

export function transitionToContinuousPlay(
  state: AudioMachineState,
  cursor: RecitationCursor
): AudioMachineState {
  return {
    audioState: 'PLAYING_CONTINUOUS',
    recitationCursor: cursor,
    resumeSnapshot: null,
  };
}

/**
 * Manual Pause freezes exact playback coordinates so pressing Recite later
 * resumes seamlessly from `recitationCursor.timestampMs` rather than resetting.
 */
export function transitionManualPause(
  state: AudioMachineState,
  exactCursor: RecitationCursor | null
): AudioMachineState {
  return {
    audioState: 'PAUSED_MANUAL',
    recitationCursor: exactCursor ?? state.recitationCursor,
    resumeSnapshot: null,
  };
}

/**
 * Auto-Pause on Text Selection.
 * Captures `wasPlayingContinuous = true` if continuous recitation was active.
 * If already in `PAUSED_BY_SELECTION` (user switched selection to another word),
 * preserves the existing `resumeSnapshot` so dismissing later still auto-resumes!
 */
export function transitionOnSelectionStart(
  state: AudioMachineState,
  exactCursor: RecitationCursor | null
): AudioMachineState {
  if (state.audioState === 'PLAYING_CONTINUOUS') {
    const frozen = exactCursor ?? state.recitationCursor;
    return {
      audioState: 'PAUSED_BY_SELECTION',
      recitationCursor: frozen,
      resumeSnapshot: {
        wasPlayingContinuous: true,
        cursor: frozen,
      },
    };
  }

  if (
    state.audioState === 'PAUSED_BY_SELECTION' ||
    state.audioState === 'PLAYING_SCOPED_CLIP'
  ) {
    return {
      audioState: 'PAUSED_BY_SELECTION',
      recitationCursor: state.recitationCursor,
      resumeSnapshot: state.resumeSnapshot ?? {
        wasPlayingContinuous: false,
        cursor: state.recitationCursor,
      },
    };
  }

  return {
    audioState: 'PAUSED_BY_SELECTION',
    recitationCursor: state.recitationCursor,
    resumeSnapshot: {
      wasPlayingContinuous: false,
      cursor: state.recitationCursor,
    },
  };
}

/**
 * Enters `PLAYING_SCOPED_CLIP` without overwriting `recitationCursor` or `resumeSnapshot`.
 */
export function transitionToScopedClip(state: AudioMachineState): AudioMachineState {
  return {
    ...state,
    audioState: 'PLAYING_SCOPED_CLIP',
  };
}

/**
 * Exits `PLAYING_SCOPED_CLIP` back to selection-paused state without mutating
 * `recitationCursor` or `resumeSnapshot`.
 */
export function transitionScopedClipEnded(
  state: AudioMachineState,
  selectionStillOpen: boolean
): AudioMachineState {
  if (selectionStillOpen) {
    return {
      ...state,
      audioState: 'PAUSED_BY_SELECTION',
    };
  }
  return {
    audioState: state.recitationCursor ? 'PAUSED_MANUAL' : 'IDLE',
    recitationCursor: state.recitationCursor,
    resumeSnapshot: null,
  };
}

/**
 * Blank-Space / Escape dismissal:
 * - If `resumeSnapshot?.wasPlayingContinuous === true`, auto-resumes continuous playback
 *   from `resumeSnapshot.cursor`.
 * - Otherwise remains cleanly paused / idle.
 */
export function transitionOnBlankSpaceDismiss(state: AudioMachineState): {
  next: AudioMachineState;
  shouldAutoResume: boolean;
  resumeCursor: RecitationCursor | null;
} {
  if (state.resumeSnapshot?.wasPlayingContinuous && state.resumeSnapshot.cursor) {
    const resumeCursor = state.resumeSnapshot.cursor;
    return {
      next: {
        audioState: 'PLAYING_CONTINUOUS',
        recitationCursor: resumeCursor,
        resumeSnapshot: null,
      },
      shouldAutoResume: true,
      resumeCursor,
    };
  }

  return {
    next: {
      audioState: state.recitationCursor ? 'PAUSED_MANUAL' : 'IDLE',
      recitationCursor: state.recitationCursor,
      resumeSnapshot: null,
    },
    shouldAutoResume: false,
    resumeCursor: null,
  };
}

/**
 * Explicit Reset (Restart action or switching Surah/Page manually).
 */
export function transitionExplicitReset(): AudioMachineState {
  return {
    audioState: 'IDLE',
    recitationCursor: null,
    resumeSnapshot: null,
  };
}

// ---------------------------------------------------------------------------
// 2. Flat Page-Word Indexing, Cross-Ayah Selection & Scope Classification
// ---------------------------------------------------------------------------

export type SelectionScope =
  | 'NONE'
  | 'SINGLE_WORD'
  | 'PARTIAL_MULTI_WORD'
  | 'COMPLETE_AYAH'
  | 'COMPLETE_MULTI_AYAH';

export type SelectionAudioAction = 'Listen Loud' | 'Recite';
export type StudyTabId = 'translation' | 'tafseer' | 'shan_e_nuzul';

export interface PageWordRef {
  flatIndex: number;
  ayahKey: string;
  surah: number;
  ayah: number;
  ayahIndexInPage: number;
  wordIndex: number;
  wordCountInAyah: number;
  word: WordToken;
}

export interface MushafSelectionRange {
  startFlatIndex: number;
  endFlatIndex: number;
  scope: SelectionScope;
  wordCount: number;
  selectedWordRefs: PageWordRef[];
  ayahKeys: string[];
  selectedAyahs: AyahRecord[];
  primaryAyah: AyahRecord;
  triggeredByAyahSymbol: boolean;
}

export function buildPageWordIndex(ayahs: ReadonlyArray<AyahRecord>): PageWordRef[] {
  const refs: PageWordRef[] = [];
  for (let aIdx = 0; aIdx < ayahs.length; aIdx += 1) {
    const ayah = ayahs[aIdx];
    const total = ayah.words.length;
    for (let wIdx = 0; wIdx < total; wIdx += 1) {
      refs.push({
        flatIndex: refs.length,
        ayahKey: ayah.key,
        surah: ayah.surah,
        ayah: ayah.ayah,
        ayahIndexInPage: aIdx,
        wordIndex: wIdx,
        wordCountInAyah: total,
        word: ayah.words[wIdx],
      });
    }
  }
  return refs;
}

/**
 * Classifies any contiguous range across single or multiple Ayahs on the page.
 * Enforces auto-promotion:
 *  - Dragging from first word to last word of one Ayah -> COMPLETE_AYAH
 *  - Selecting a 1-word complete Ayah (e.g., الم) -> COMPLETE_AYAH
 *  - Dragging across all words of 2+ complete Ayahs -> COMPLETE_MULTI_AYAH
 *  - Starting or ending mid-Ayah across 1+ Ayahs -> SINGLE_WORD (if 1 word) or PARTIAL_MULTI_WORD
 */
export function classifySelectionScope(
  pageWords: ReadonlyArray<PageWordRef>,
  anchorFlatIndex: number,
  focusFlatIndex: number
): SelectionScope {
  if (pageWords.length === 0) return 'NONE';
  const start = Math.max(0, Math.min(anchorFlatIndex, focusFlatIndex));
  const end = Math.min(pageWords.length - 1, Math.max(anchorFlatIndex, focusFlatIndex));
  if (start > end) return 'NONE';

  const firstRef = pageWords[start];
  const lastRef = pageWords[end];
  const wordCount = end - start + 1;
  const spansMultipleAyahs = firstRef.ayahKey !== lastRef.ayahKey;
  const startsAtAyahStart = firstRef.wordIndex === 0;
  const endsAtAyahEnd = lastRef.wordIndex === lastRef.wordCountInAyah - 1;

  if (!spansMultipleAyahs) {
    if (startsAtAyahStart && endsAtAyahEnd) {
      return 'COMPLETE_AYAH';
    }
    return wordCount === 1 ? 'SINGLE_WORD' : 'PARTIAL_MULTI_WORD';
  }

  if (startsAtAyahStart && endsAtAyahEnd) {
    return 'COMPLETE_MULTI_AYAH';
  }
  return 'PARTIAL_MULTI_WORD';
}

export function buildSelectionRange(
  ayahs: ReadonlyArray<AyahRecord>,
  pageWords: ReadonlyArray<PageWordRef>,
  anchorFlatIndex: number,
  focusFlatIndex: number,
  triggeredByAyahSymbol = false
): MushafSelectionRange | null {
  if (pageWords.length === 0) return null;
  const startFlatIndex = Math.max(0, Math.min(anchorFlatIndex, focusFlatIndex));
  const endFlatIndex = Math.min(pageWords.length - 1, Math.max(anchorFlatIndex, focusFlatIndex));
  if (startFlatIndex > endFlatIndex) return null;

  const selectedWordRefs = pageWords.slice(startFlatIndex, endFlatIndex + 1);
  const scope = classifySelectionScope(pageWords, startFlatIndex, endFlatIndex);
  const ayahKeySet = new Set<string>();
  const ayahKeys: string[] = [];
  for (const ref of selectedWordRefs) {
    if (!ayahKeySet.has(ref.ayahKey)) {
      ayahKeySet.add(ref.ayahKey);
      ayahKeys.push(ref.ayahKey);
    }
  }

  const ayahByKey = new Map(ayahs.map((a) => [a.key, a]));
  const selectedAyahs = ayahKeys
    .map((k) => ayahByKey.get(k))
    .filter((a): a is AyahRecord => Boolean(a));

  if (selectedAyahs.length === 0) return null;

  return {
    startFlatIndex,
    endFlatIndex,
    scope,
    wordCount: selectedWordRefs.length,
    selectedWordRefs,
    ayahKeys,
    selectedAyahs,
    primaryAyah: selectedAyahs[0],
    triggeredByAyahSymbol,
  };
}

/**
 * Dynamic Audio Action Label:
 * - Complete Ayah / Complete Multi-Ayah -> "Recite"
 * - 1..3 partial/single words -> "Listen Loud"
 * - 4+ partial words -> "Recite"
 */
export function getSelectionAudioAction(
  scope: SelectionScope,
  wordCount: number
): SelectionAudioAction {
  if (scope === 'COMPLETE_AYAH' || scope === 'COMPLETE_MULTI_AYAH') {
    return 'Recite';
  }
  if (wordCount >= 1 && wordCount <= 3) {
    return 'Listen Loud';
  }
  return 'Recite';
}

/**
 * Strict Scope-Gated Study Tabs:
 * - SINGLE_WORD & PARTIAL_MULTI_WORD: ONLY Translation (Tafseer & Shan-e-Nuzul hidden)
 * - COMPLETE_AYAH & COMPLETE_MULTI_AYAH: Translation + Tafseer + conditional Shan-e-Nuzul
 */
export function getVisibleStudyTabs(
  scope: SelectionScope,
  hasVerifiedShanENuzul: boolean
): StudyTabId[] {
  if (scope === 'NONE') return [];
  if (scope === 'SINGLE_WORD' || scope === 'PARTIAL_MULTI_WORD') {
    return ['translation'];
  }
  return hasVerifiedShanENuzul
    ? ['translation', 'tafseer', 'shan_e_nuzul']
    : ['translation', 'tafseer'];
}

// ---------------------------------------------------------------------------
// 3. Phrase-Level Override Map & Scoped Translation Composer
// ---------------------------------------------------------------------------

export interface PhraseMeaningOverride {
  en: string;
  ur: string;
}

/**
 * Verified idiomatic phrase overrides (e.g., Idafah / compound constructs)
 * keyed by `${ayahKey}:${startWordIdx}-${endWordIdx}`.
 */
export const PHRASE_MEANINGS_OVERRIDES: Record<string, PhraseMeaningOverride> = {
  '1:1:0-1': { en: 'In the name of Allah', ur: 'اللہ کے نام سے' },
  '1:1:2-3': { en: 'the Most Gracious, the Most Merciful', ur: 'نہایت مہربان، رحم والا' },
  '1:2:0-1': { en: 'All praise is due to Allah', ur: 'سب خوبیاں اللہ کے لیے ہیں' },
  '1:2:2-3': { en: 'Lord of all the worlds', ur: 'تمام جہانوں کا رب' },
  '1:4:1-2': { en: 'the Day of Recompense', ur: 'جزا کے دن' },
  '1:5:0-1': { en: 'You alone we worship', ur: 'ہم تیری ہی عبادت کرتے ہیں' },
  '1:5:2-3': { en: 'and You alone we ask for help', ur: 'اور تجھی سے مدد چاہتے ہیں' },
  '1:6:1-2': { en: 'the Straight Path', ur: 'سیدھا راستہ' },
  '1:7:0-1': { en: 'the path of those', ur: 'ان لوگوں کا راستہ' },
  '1:7:4-6': { en: 'not of those who earned wrath', ur: 'نہ کہ جن پر غضب ہوا' },
};

export interface WordChipGloss {
  id: string;
  arabic: string;
  en: string | null;
  ur: string | null;
  transliteration: string | null;
}

export interface ScopedPhraseTranslationResult {
  phraseEn: string | null;
  phraseUr: string | null;
  isOverride: boolean;
  wordChips: WordChipGloss[];
  missingMeaningsCount: number;
}

/**
 * Composes strictly scoped word / partial-phrase translation.
 * NEVER falls back to full Ayah translation.
 */
export function composeSelectedPhraseTranslation(
  selectedRefs: ReadonlyArray<PageWordRef>,
  phraseOverrides: Readonly<Record<string, PhraseMeaningOverride>> = PHRASE_MEANINGS_OVERRIDES
): ScopedPhraseTranslationResult {
  if (selectedRefs.length === 0) {
    return {
      phraseEn: null,
      phraseUr: null,
      isOverride: false,
      wordChips: [],
      missingMeaningsCount: 0,
    };
  }

  const wordChips: WordChipGloss[] = selectedRefs.map((ref) => ({
    id: ref.word.id,
    arabic: ref.word.text_uthmani,
    en: ref.word.meaning_en?.trim() || null,
    ur: ref.word.meaning_ur?.trim() || null,
    transliteration: ref.word.transliteration?.trim() || null,
  }));

  const missingMeaningsCount = wordChips.filter((c) => !c.en && !c.ur).length;

  // Check span override for single-Ayah multi-word spans
  const first = selectedRefs[0];
  const last = selectedRefs[selectedRefs.length - 1];
  if (first.ayahKey === last.ayahKey && selectedRefs.length >= 2) {
    const spanKey = `${first.ayahKey}:${first.wordIndex}-${last.wordIndex}`;
    const hit = phraseOverrides[spanKey];
    if (hit) {
      return {
        phraseEn: hit.en,
        phraseUr: hit.ur,
        isOverride: true,
        wordChips,
        missingMeaningsCount,
      };
    }
  }

  const enParts = wordChips.map((c) => c.en).filter((v): v is string => Boolean(v));
  const urParts = wordChips.map((c) => c.ur).filter((v): v is string => Boolean(v));

  return {
    phraseEn: enParts.length > 0 ? enParts.join(' ') : null,
    phraseUr: urParts.length > 0 ? urParts.join(' ') : null,
    isOverride: false,
    wordChips,
    missingMeaningsCount,
  };
}

// ---------------------------------------------------------------------------
// 4. Scoped Audio Clip Segment Planner (Single-Word, Phrase & Multi-Ayah)
// ---------------------------------------------------------------------------

export interface ClampedWordSlice {
  startWordPos: number;
  endWordPos: number;
  clipStartMs: number;
  clipEndMs: number;
  clipDurationMs: number;
  nextWordStartMs: number | null;
}

export interface ScopedAudioSegment {
  ayahKey: string;
  surah: number;
  ayah: number;
  /** Milliseconds into this Ayah's MP3 where playback starts (0 for full/continuation) */
  clipStartMs: number;
  /** Exact clamped stop boundary in ms, or null to play naturally to end of Ayah MP3 */
  clipEndMs: number | null;
  /** Exact clamped slice duration in ms (null only when playing full Ayah naturally) */
  clipDurationMs: number | null;
  /** Start timestamp of the next unselected word (for anti-bleed assertions), or null if final word */
  nextWordStartMs: number | null;
  startWordIndex: number;
  endWordIndex: number;
  /** Canonical 1-based Quran word position (excludes standalone Waqf/Ayah markers) */
  startWordPos: number;
  /** Canonical 1-based Quran word position (excludes standalone Waqf/Ayah markers) */
  endWordPos: number;
  isCompleteAyah: boolean;
}

export const CLIP_LEAD_IN_MS = 15;
export const CLIP_TAIL_PAD_MS = 20;
export const CLIP_NEXT_WORD_GUARD_MS = 12;
export const CLIP_FINAL_WORD_PAD_MS = 30;
export const CLIP_MIN_DURATION_MS = 80;

/**
 * Strictly resolves a reciter word timing segment by canonical 1-based `word_position`.
 * Never uses DOM child index or Waqf-polluted array indices.
 */
export function getSegmentByPosition(
  ayahTimings: ReadonlyArray<ReciterWordSegment>,
  wordPosition: number
): ReciterWordSegment | null {
  if (!Number.isInteger(wordPosition) || wordPosition < 1) return null;
  for (let i = 0; i < ayahTimings.length; i += 1) {
    if (ayahTimings[i].word_position === wordPosition) {
      return ayahTimings[i];
    }
  }
  return null;
}

/**
 * Computes sample-accurate, anti-bleed start/end boundaries for a 1-based word span
 * `[startWordPos..endWordPos]` within a single Ayah's reciter timing segments.
 *
 * Guarantees:
 *  - `clipStartMs >= prevSeg.end_ms` (never starts inside the previous word)
 *  - `clipEndMs <= nextSeg.start_ms` whenever a next unselected word exists (zero bleed!)
 */
export function computeClampedWordSlice(
  ayahTimings: ReadonlyArray<ReciterWordSegment>,
  startWordPos: number,
  endWordPos: number
): ClampedWordSlice | null {
  const firstPos = Math.min(startWordPos, endWordPos);
  const lastPos = Math.max(startWordPos, endWordPos);

  const prevSeg = getSegmentByPosition(ayahTimings, firstPos - 1);
  const firstSeg = getSegmentByPosition(ayahTimings, firstPos);
  const lastSeg = getSegmentByPosition(ayahTimings, lastPos);
  const nextSeg = getSegmentByPosition(ayahTimings, lastPos + 1);

  if (!firstSeg || !lastSeg) return null;

  // Never start before the previous word ended
  const minSafeStart = prevSeg ? prevSeg.end_ms : 0;
  const clipStartMs = Math.max(minSafeStart, firstSeg.start_ms - CLIP_LEAD_IN_MS);

  // CRITICAL: Never bleed into the next unselected word!
  // If `nextSeg` exists, cap `maxSafeEnd` strictly at `<= nextSeg.start_ms`
  // while applying the 12ms pre-next-word guard whenever gap permits.
  const rawMaxSafeEnd = nextSeg
    ? Math.max(lastSeg.end_ms, nextSeg.start_ms - CLIP_NEXT_WORD_GUARD_MS)
    : lastSeg.end_ms + CLIP_FINAL_WORD_PAD_MS;
  const maxSafeEnd = nextSeg ? Math.min(nextSeg.start_ms, rawMaxSafeEnd) : rawMaxSafeEnd;
  const clipEndMs = Math.min(lastSeg.end_ms + CLIP_TAIL_PAD_MS, maxSafeEnd);
  const clipDurationMs = Math.max(CLIP_MIN_DURATION_MS, clipEndMs - clipStartMs);

  return {
    startWordPos: firstPos,
    endWordPos: lastPos,
    clipStartMs,
    clipEndMs,
    clipDurationMs,
    nextWordStartMs: nextSeg ? nextSeg.start_ms : null,
  };
}

/**
 * Builds the exact playback queue for `PLAYING_SCOPED_CLIP`:
 *   [firstAyah: clamped slice] -> [middleAyahs: 0..end] -> [lastAyah: clamped slice]
 *
 * Uses canonical 1-based `word.position` and `computeClampedWordSlice` so partial
 * 1-, 2-, or 3-word selections NEVER bleed into the next unselected word.
 */
export function computeScopedClipPlan(
  selectedRefs: ReadonlyArray<PageWordRef>,
  timingByAyahKey: ReadonlyMap<string, ReadonlyArray<WordTimingWindow>>
): ScopedAudioSegment[] {
  if (selectedRefs.length === 0) return [];

  // Group contiguous refs by ayahKey preserving order
  const groups: Array<{
    ayahKey: string;
    surah: number;
    ayah: number;
    wordCountInAyah: number;
    refs: PageWordRef[];
  }> = [];

  for (const ref of selectedRefs) {
    const prev = groups[groups.length - 1];
    if (prev && prev.ayahKey === ref.ayahKey) {
      prev.refs.push(ref);
    } else {
      groups.push({
        ayahKey: ref.ayahKey,
        surah: ref.surah,
        ayah: ref.ayah,
        wordCountInAyah: ref.wordCountInAyah,
        refs: [ref],
      });
    }
  }

  return groups.map((g, idx) => {
    const firstRef = g.refs[0];
    const lastRef = g.refs[g.refs.length - 1];
    const firstWordIdx = firstRef.wordIndex;
    const lastWordIdx = lastRef.wordIndex;
    const startWordPos = firstRef.word.position;
    const endWordPos = lastRef.word.position;

    const startsAtBeginning = firstWordIdx === 0;
    const endsAtFinalWord = lastWordIdx === g.wordCountInAyah - 1;
    const isCompleteAyah = startsAtBeginning && endsAtFinalWord;
    const isMiddle = idx > 0 && idx < groups.length - 1;

    const windows = timingByAyahKey.get(g.ayahKey) || [];
    const reciterSegments: ReciterWordSegment[] = windows.map((w) => ({
      word_position: w.wordPosition,
      start_ms: w.startMs,
      end_ms: w.endMs,
    }));

    // Complete Ayah (or middle Ayah in a multi-Ayah span) plays naturally from 0 to MP3 end
    if (isCompleteAyah || isMiddle) {
      return {
        ayahKey: g.ayahKey,
        surah: g.surah,
        ayah: g.ayah,
        clipStartMs: 0,
        clipEndMs: null,
        clipDurationMs: null,
        nextWordStartMs: null,
        startWordIndex: firstWordIdx,
        endWordIndex: lastWordIdx,
        startWordPos,
        endWordPos,
        isCompleteAyah: true,
      };
    }

    const clamped = computeClampedWordSlice(reciterSegments, startWordPos, endWordPos);
    if (clamped) {
      return {
        ayahKey: g.ayahKey,
        surah: g.surah,
        ayah: g.ayah,
        clipStartMs: startsAtBeginning ? 0 : clamped.clipStartMs,
        clipEndMs: clamped.clipEndMs,
        clipDurationMs: Math.max(
          CLIP_MIN_DURATION_MS,
          clamped.clipEndMs - (startsAtBeginning ? 0 : clamped.clipStartMs)
        ),
        nextWordStartMs: clamped.nextWordStartMs,
        startWordIndex: firstWordIdx,
        endWordIndex: lastWordIdx,
        startWordPos,
        endWordPos,
        isCompleteAyah: false,
      };
    }

    // Fallback if timing map was empty for this Ayah
    const firstWin = windows[firstWordIdx];
    const lastWin = windows[lastWordIdx];
    const fallbackStart = startsAtBeginning
      ? 0
      : firstWin
        ? Math.max(0, firstWin.startMs - CLIP_LEAD_IN_MS)
        : 0;
    const fallbackEnd = endsAtFinalWord
      ? lastWin
        ? lastWin.endMs + CLIP_TAIL_PAD_MS
        : null
      : lastWin
        ? lastWin.endMs
        : null;

    return {
      ayahKey: g.ayahKey,
      surah: g.surah,
      ayah: g.ayah,
      clipStartMs: fallbackStart,
      clipEndMs: fallbackEnd,
      clipDurationMs:
        fallbackEnd !== null ? Math.max(CLIP_MIN_DURATION_MS, fallbackEnd - fallbackStart) : null,
      nextWordStartMs: null,
      startWordIndex: firstWordIdx,
      endWordIndex: lastWordIdx,
      startWordPos,
      endWordPos,
      isCompleteAyah: false,
    };
  });
}

