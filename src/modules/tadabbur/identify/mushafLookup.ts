/**
 * Taffarus Unified Audio Identifier — Verified Mushaf Coordinate Lookup
 *
 * NON-NEGOTIABLE QURAN INTEGRITY LAW:
 *  - Every Arabic word, verse text, Surah name, and continuation preview shown in the
 *    Identify confirmation or Mutashabihat disambiguation UI MUST come strictly from
 *    Taffarus's verified Mushaf store (`quran-kanzuliman-all.json` + `surahs-meta.json`).
 *  - Zero raw ASR text is ever accepted or rendered.
 */

import { tokenizeArabicWordsClean } from '../mushafPagination';
import {
  loadFullQuranBundle,
  loadSurahsMeta,
  type FullQuranBundle,
  type SurahMeta,
} from '../realCorpusService';
import type { IdentifyCandidateCoordinate, VerifiedMushafCandidate } from './types';

const NEXT_WORDS_COUNT = 5;

/**
 * Pure, synchronous Mushaf hydrator (also unit-testable directly in Node with real JSON).
 * Extracts the verbatim Uthmani verse AND up to 5 verified continuation Arabic words
 * (crossing cleanly into the next Ayah if the matched Ayah has fewer remaining words).
 */
export function hydrateCandidateFromCorpus(
  candidate: IdentifyCandidateCoordinate,
  surahsMeta: ReadonlyArray<SurahMeta>,
  bundle: FullQuranBundle
): VerifiedMushafCandidate | null {
  const surahNum = Math.trunc(candidate.surah);
  const ayahNum = Math.trunc(candidate.ayah);
  if (surahNum < 1 || surahNum > 114 || ayahNum < 1) return null;

  const surahEntry = bundle.surahs.find((s) => s.surah === surahNum);
  if (!surahEntry) return null;

  const ayahIdx = surahEntry.ayahs.findIndex((a) => a.a === ayahNum);
  if (ayahIdx === -1) return null;

  const ayahRow = surahEntry.ayahs[ayahIdx];
  const meta = surahsMeta.find((m) => m.surah === surahNum);
  const ayahKey = `${surahNum}:${ayahNum}`;

  const currentTokens = tokenizeArabicWordsClean(ayahKey, ayahRow.ar);
  const wordPosOneBased = Math.max(1, Math.trunc(candidate.word || 1));

  // Collect up to 5 verified continuation words starting right after the matched word,
  // spilling smoothly into the next Ayah so short Mutashabihat (like Bismillah or Alif Lam Mim)
  // always display the exact distinctive next 5 words from the Mushaf.
  const collectedNextWords: string[] = [];

  for (let i = wordPosOneBased; i < currentTokens.length && collectedNextWords.length < NEXT_WORDS_COUNT; i += 1) {
    if (currentTokens[i].text_uthmani) {
      collectedNextWords.push(currentTokens[i].text_uthmani);
    }
  }

  let nextAyahCursor = ayahIdx + 1;
  while (collectedNextWords.length < NEXT_WORDS_COUNT && nextAyahCursor < surahEntry.ayahs.length) {
    const nextRow = surahEntry.ayahs[nextAyahCursor];
    const nextTokens = tokenizeArabicWordsClean(`${surahNum}:${nextRow.a}`, nextRow.ar);
    for (let i = 0; i < nextTokens.length && collectedNextWords.length < NEXT_WORDS_COUNT; i += 1) {
      if (nextTokens[i].text_uthmani) {
        collectedNextWords.push(nextTokens[i].text_uthmani);
      }
    }
    nextAyahCursor += 1;
  }

  return {
    surah: surahNum,
    ayah: ayahNum,
    word: wordPosOneBased,
    score: candidate.score,
    ...(candidate.span ? { span: candidate.span } : {}),
    ayahKey,
    surahNameEn: meta?.name_en ?? `Surah ${surahNum}`,
    surahNameAr: meta?.name_ar ?? '',
    arabicVerse: ayahRow.ar.trim(),
    nextWordsArabic: collectedNextWords.join(' '),
    translationEn: ayahRow.en?.trim() || undefined,
  };
}

/**
 * Hydrates an array of integer coordinate candidates into verified Mushaf cards
 * using Taffarus's cached `surahs-meta.json` and `quran-kanzuliman-all.json`.
 */
export async function resolveVerifiedMushafCandidates(
  candidates: ReadonlyArray<IdentifyCandidateCoordinate>
): Promise<VerifiedMushafCandidate[]> {
  if (!candidates || candidates.length === 0) return [];
  const [surahsMeta, bundle] = await Promise.all([loadSurahsMeta(), loadFullQuranBundle()]);
  const hydrated: VerifiedMushafCandidate[] = [];
  const seenKeys = new Set<string>();

  for (const candidate of candidates) {
    const item = hydrateCandidateFromCorpus(candidate, surahsMeta, bundle);
    if (!item || seenKeys.has(item.ayahKey)) continue;
    seenKeys.add(item.ayahKey);
    hydrated.push(item);
  }

  return hydrated;
}

/**
 * Pre-warms the verified Mushaf JSON store in the background once the user opens Identify
 * so locked/ambiguous verification cards resolve instantaneously with zero UI lag.
 */
export function prewarmVerifiedMushafStore(): void {
  void Promise.all([loadSurahsMeta(), loadFullQuranBundle()]).catch(() => {
    // Non-fatal: will retry on resolution
  });
}
