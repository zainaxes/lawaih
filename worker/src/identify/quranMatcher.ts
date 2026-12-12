/**
 * Taffarus Unified Audio Identifier — Worker Path A: Noisy Quran Corpus Matcher
 *
 * Runs a pure TypeScript normalized 3-gram inverted index + Levenshtein sequence matcher
 * over Taffarus's verified 6,236-Ayah corpus (`quran-kanzuliman-all.json`).
 *
 * Non-Negotiable Quran Integrity Law:
 *  - Outputs ONLY integer coordinates `(surah, ayah)` + confidence score.
 *  - Never outputs raw Whisper text as Quranic scripture.
 *  - Enforces the exact same Strict Lock Gate as Phase 1:
 *      `MIN_QURAN_LOCK_SCORE = 0.78` and `MIN_QURAN_RUNNER_UP_MARGIN = 0.30`.
 */

import { buildCharNgrams, normalizeQuranArabic } from './normalize';

export const MIN_QURAN_LOCK_SCORE = 0.78;
export const MIN_QURAN_RUNNER_UP_MARGIN = 0.30;
export const MIN_QURAN_AMBIGUOUS_SCORE = 0.52;
export const MAX_QURAN_AMBIGUOUS_CANDIDATES = 4;

export interface QuranCorpusAyahInput {
  a?: number;
  ayah?: number;
  ar: string;
}

export interface QuranCorpusSurahInput {
  surah: number;
  ayahs: QuranCorpusAyahInput[];
}

export interface QuranCorpusFile {
  surahs: QuranCorpusSurahInput[];
}

export interface IndexedAyah {
  id: number;
  surah: number;
  ayah: number;
  norm: string;
  words: string[];
  trigramCount: number;
}

export interface QuranCorpusIndex {
  ayahs: IndexedAyah[];
  trigramPostings: Map<string, number[]>;
  wordPostings: Map<string, number[]>;
}

export type QuranTextMatchResult =
  | {
      status: 'quran_locked';
      surah: number;
      ayah: number;
      confidence: number;
    }
  | {
      status: 'quran_ambiguous';
      candidates: Array<{ surah: number; ayah: number; confidence: number }>;
    }
  | {
      status: 'no_match';
    };

/**
 * Builds an in-memory normalized 3-gram + word inverted index over the 6,236-Ayah corpus.
 * Runs once per Worker isolate and stays cached in module memory.
 */
export function buildQuranCorpusIndex(corpus: QuranCorpusFile): QuranCorpusIndex {
  const ayahs: IndexedAyah[] = [];
  const trigramPostings = new Map<string, number[]>();
  const wordPostings = new Map<string, number[]>();

  let nextId = 0;
  for (const s of corpus.surahs || []) {
    const surahNum = Number(s.surah);
    if (!Number.isInteger(surahNum) || surahNum < 1 || surahNum > 114) continue;
    for (const a of s.ayahs || []) {
      const ayahNum = Number(a.a ?? a.ayah);
      if (!Number.isInteger(ayahNum) || ayahNum < 1) continue;
      const norm = normalizeQuranArabic(a.ar);
      if (!norm) continue;

      const words = norm.split(' ').filter(Boolean);
      const trigrams = buildCharNgrams(norm, 3);
      const id = nextId++;

      ayahs.push({
        id,
        surah: surahNum,
        ayah: ayahNum,
        norm,
        words,
        trigramCount: trigrams.size,
      });

      for (const tg of trigrams) {
        let bucket = trigramPostings.get(tg);
        if (!bucket) {
          bucket = [];
          trigramPostings.set(tg, bucket);
        }
        bucket.push(id);
      }

      const uniqueWords = new Set(words);
      for (const w of uniqueWords) {
        if (w.length < 2) continue;
        let bucket = wordPostings.get(w);
        if (!bucket) {
          bucket = [];
          wordPostings.set(w, bucket);
        }
        bucket.push(id);
      }
    }
  }

  return { ayahs, trigramPostings, wordPostings };
}

/**
 * Bounded O(min(a,b)) space Levenshtein edit distance between two strings.
 */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  const la = a.length;
  const lb = b.length;
  if (la === 0) return lb;
  if (lb === 0) return la;

  const [shortStr, longStr] = la <= lb ? [a, b] : [b, a];
  const m = shortStr.length;
  const n = longStr.length;

  let prev = new Int32Array(m + 1);
  let curr = new Int32Array(m + 1);
  for (let j = 0; j <= m; j += 1) prev[j] = j;

  for (let i = 1; i <= n; i += 1) {
    curr[0] = i;
    const chLong = longStr.charCodeAt(i - 1);
    for (let j = 1; j <= m; j += 1) {
      const cost = chLong === shortStr.charCodeAt(j - 1) ? 0 : 1;
      const del = prev[j] + 1;
      const ins = curr[j - 1] + 1;
      const sub = prev[j - 1] + cost;
      curr[j] = del < ins ? (del < sub ? del : sub) : ins < sub ? ins : sub;
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }

  return prev[m];
}

/**
 * Computes normalized sequence similarity (0..1) between a query and an indexed Ayah.
 * Supports full-Ayah match, partial word-window match inside long Ayahs (e.g. Ayat al-Kursi),
 * and contiguous multi-Ayah span match for short consecutive Juz Amma verses.
 */
export function scoreQuranSequenceMatch(
  queryNorm: string,
  ayah: IndexedAyah,
  allAyahs?: IndexedAyah[]
): number {
  if (!queryNorm || !ayah.norm) return 0;

  const maxLen = Math.max(queryNorm.length, ayah.norm.length);
  const fullDist = levenshteinDistance(queryNorm, ayah.norm);
  const fullSim = maxLen > 0 ? Math.max(0, 1 - fullDist / maxLen) : 0;

  if (fullSim >= 0.96) return fullSim;

  const queryWords = queryNorm.split(' ').filter(Boolean);
  const ayahWords = ayah.words;

  let bestSim = fullSim;
  if (queryWords.length >= 3 && ayahWords.length > queryWords.length) {
    const winLens = [queryWords.length, Math.min(ayahWords.length, queryWords.length + 1)];
    for (const wLen of winLens) {
      for (let start = 0; start <= ayahWords.length - wLen; start += 1) {
        const slice = ayahWords.slice(start, start + wLen).join(' ');
        const lenDiff = Math.abs(slice.length - queryNorm.length);
        if (lenDiff > Math.max(12, queryNorm.length * 0.45)) continue;
        const d = levenshteinDistance(queryNorm, slice);
        const sim = 1 - d / Math.max(queryNorm.length, slice.length);
        const coverageBonus = Math.min(
          1,
          0.92 + (queryNorm.length / Math.max(1, ayah.norm.length)) * 0.08
        );
        const weighted = sim * coverageBonus;
        if (weighted > bestSim) bestSim = weighted;
      }
    }
  }

  if (allAyahs && queryWords.length > ayahWords.length) {
    let combinedNorm = ayah.norm;
    let combinedWords = ayahWords.length;
    for (let step = 1; step <= 3; step += 1) {
      const nextAyah = allAyahs[ayah.id + step];
      if (!nextAyah || nextAyah.surah !== ayah.surah) break;
      combinedNorm = `${combinedNorm} ${nextAyah.norm}`;
      combinedWords += nextAyah.words.length;
      const d = levenshteinDistance(queryNorm, combinedNorm);
      const sim = 1 - d / Math.max(queryNorm.length, combinedNorm.length);
      if (sim > bestSim) bestSim = sim;
      if (combinedWords >= queryWords.length + 2) break;
    }
  }

  return bestSim;
}

/**
 * Matches a noisy Arabic Whisper transcript against Taffarus's verified 6,236-Ayah index
 * and enforces the Strict Lock Gate (`>= 0.78` confidence, `>= 0.30` runner-up margin).
 */
export function matchQuranTranscript(
  rawTranscript: string,
  index: QuranCorpusIndex,
  options?: {
    minLockScore?: number;
    minRunnerUpMargin?: number;
  }
): QuranTextMatchResult {
  const minLockScore = options?.minLockScore ?? MIN_QURAN_LOCK_SCORE;
  const minRunnerUpMargin = options?.minRunnerUpMargin ?? MIN_QURAN_RUNNER_UP_MARGIN;

  const queryNorm = normalizeQuranArabic(rawTranscript);
  const queryWords = queryNorm.split(' ').filter(Boolean);
  if (queryNorm.length < 6 || queryWords.length < 2) {
    return { status: 'no_match' };
  }

  const queryTrigrams = buildCharNgrams(queryNorm, 3);
  if (queryTrigrams.size === 0) {
    return { status: 'no_match' };
  }

  const hitCounts = new Map<number, number>();

  for (const tg of queryTrigrams) {
    const posting = index.trigramPostings.get(tg);
    if (!posting || posting.length > 1800) continue;
    for (let i = 0; i < posting.length; i += 1) {
      const id = posting[i];
      hitCounts.set(id, (hitCounts.get(id) ?? 0) + 1);
    }
  }

  for (const w of queryWords) {
    if (w.length < 3) continue;
    const posting = index.wordPostings.get(w);
    if (!posting || posting.length > 600) continue;
    for (let i = 0; i < posting.length; i += 1) {
      const id = posting[i];
      hitCounts.set(id, (hitCounts.get(id) ?? 0) + 3);
    }
  }

  if (hitCounts.size === 0) {
    return { status: 'no_match' };
  }

  const shortlist = Array.from(hitCounts.entries())
    .map(([id, hits]) => {
      const ayah = index.ayahs[id];
      const denom = Math.max(1, Math.min(queryTrigrams.size, ayah.trigramCount));
      return { id, rough: hits / denom };
    })
    .sort((a, b) => b.rough - a.rough)
    .slice(0, 45);

  const scored: Array<{ surah: number; ayah: number; confidence: number }> = [];
  for (const item of shortlist) {
    const ayah = index.ayahs[item.id];
    const score = scoreQuranSequenceMatch(queryNorm, ayah, index.ayahs);
    if (score >= MIN_QURAN_AMBIGUOUS_SCORE) {
      scored.push({
        surah: ayah.surah,
        ayah: ayah.ayah,
        confidence: Math.round(score * 10000) / 10000,
      });
    }
  }

  if (scored.length === 0) {
    return { status: 'no_match' };
  }

  scored.sort((a, b) => b.confidence - a.confidence || a.surah - b.surah || a.ayah - b.ayah);

  const unique: Array<{ surah: number; ayah: number; confidence: number }> = [];
  const seen = new Set<string>();
  for (const c of scored) {
    const key = `${c.surah}:${c.ayah}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(c);
    if (unique.length >= MAX_QURAN_AMBIGUOUS_CANDIDATES + 2) break;
  }

  const top = unique[0];
  const second = unique[1];
  const margin = second ? top.confidence - second.confidence : 1;

  if (top.confidence >= minLockScore && margin >= minRunnerUpMargin) {
    return {
      status: 'quran_locked',
      surah: top.surah,
      ayah: top.ayah,
      confidence: top.confidence,
    };
  }

  return {
    status: 'quran_ambiguous',
    candidates: unique.slice(0, MAX_QURAN_AMBIGUOUS_CANDIDATES),
  };
}
