/**
 * Taffarus Tadabbur — Feature #4: Sub-16ms Offline Multilingual Names Search Engine
 * (`namesOfflineSearch.ts`)
 *
 * WeakMap-memoized offline search across:
 *  - Arabic (Harakat / Tashkeel stripped & Alef/Yeh/Ta-Marbuta normalized)
 *  - Urdu script
 *  - English canonical spelling
 *  - Roman phonetics
 *  - Bilingual meanings (`meaning.en` and `meaning.ur`)
 *
 * Supports structured filtering by `gender`, `tier`, `roleTag`, `origin`,
 * `isQuranic`, `darulIftaVerified`, `maxLength`, `firstLetterEn`, and `firstLetterUr`.
 */

import type { NameEntry, NamesFilterOptions } from '../types/names.types';

const ARABIC_TASHKEEL_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu;
const LATIN_COMBINING_RE = /[\u0300-\u036f]/g;

/**
 * Strips Arabic diacritics/Harakat and normalizes Alef, Yeh, Kaf, Ta-Marbuta, and Latin diacritics
 * so e.g. `"محمد"` matches `"مُحَمَّد"` and `"abdur rahman"` matches `"Abdur-Rahmān"`.
 */
export function normalizeNamesSearchText(raw: string): string {
  if (!raw) return '';
  return raw
    .normalize('NFKD')
    .replace(ARABIC_TASHKEEL_RE, '')
    .replace(LATIN_COMBINING_RE, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/[ىی]/gu, 'ي')
    .replace(/ة/gu, 'ه')
    .replace(/ک/gu, 'ك')
    .replace(/[ﷺ]/gu, '')
    .replace(/['’`\-_.,()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

interface IndexedNameRecord {
  entry: NameEntry;
  englishNorm: string;
  arabicNorm: string;
  urduNorm: string;
  phoneticNorm: string;
  meaningEnNorm: string;
  meaningUrNorm: string;
  combinedNorm: string;
  compactLength: number;
}

const INDEX_CACHE = new WeakMap<readonly NameEntry[], IndexedNameRecord[]>();

function getOrBuildIndex(entries: readonly NameEntry[]): IndexedNameRecord[] {
  const cached = INDEX_CACHE.get(entries);
  if (cached) return cached;

  const built: IndexedNameRecord[] = new Array(entries.length);
  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const englishNorm = normalizeNamesSearchText(entry.english);
    const arabicNorm = normalizeNamesSearchText(entry.arabic);
    const urduNorm = normalizeNamesSearchText(entry.urdu);
    const phoneticNorm = normalizeNamesSearchText(entry.phonetic);
    const meaningEnNorm = normalizeNamesSearchText(entry.meaning.en);
    const meaningUrNorm = normalizeNamesSearchText(entry.meaning.ur);
    const compactLength = entry.english.replace(/[^a-zA-Z]/g, '').length;

    built[i] = {
      entry,
      englishNorm,
      arabicNorm,
      urduNorm,
      phoneticNorm,
      meaningEnNorm,
      meaningUrNorm,
      combinedNorm: `${englishNorm} ${arabicNorm} ${urduNorm} ${phoneticNorm} ${meaningEnNorm} ${meaningUrNorm}`,
      compactLength,
    };
  }

  INDEX_CACHE.set(entries, built);
  return built;
}

const COMPOUND_PREFIX_EN_RE = /^(?:muhammad|mohammad|ahmad|abd(?:ul|ur|us|al|el|u)\b|abd[\s-]+(?:al|ul|ur|us|el)\b)/i;
const COMPOUND_PREFIX_UR_RE = /^(?:محمد|احمد|عبد\s*ال|عبدال)/u;

export function matchesNameFilters(
  entry: NameEntry,
  compactLength: number,
  filters: NamesFilterOptions
): boolean {
  if (filters.gender && entry.gender !== filters.gender) return false;
  if (filters.tier && entry.tier !== filters.tier) return false;
  if (filters.roleTag && entry.roleTag !== filters.roleTag) return false;
  if (filters.origin) {
    if (filters.origin === 'central_asian_global') {
      if (entry.origin !== 'kurdish_central_asian' && entry.origin !== 'malay_bosnian_other') {
        return false;
      }
    } else if (entry.origin !== filters.origin) {
      return false;
    }
  }
  if (typeof filters.isQuranic === 'boolean' && entry.isQuranic !== filters.isQuranic) {
    return false;
  }
  if (
    typeof filters.darulIftaVerified === 'boolean' &&
    entry.darulIftaVerified !== filters.darulIftaVerified
  ) {
    return false;
  }
  if (typeof filters.maxLength === 'number' && compactLength > filters.maxLength) {
    return false;
  }
  if (filters.compoundPrefix) {
    const enMatch = COMPOUND_PREFIX_EN_RE.test(entry.english.trim());
    const urMatch = COMPOUND_PREFIX_UR_RE.test(entry.urdu.trim());
    if (!enMatch && !urMatch) {
      return false;
    }
  }
  if (filters.firstLetterEn) {
    if (entry.firstLetterEn.toUpperCase() !== filters.firstLetterEn.trim().toUpperCase()) {
      return false;
    }
  }
  if (filters.firstLetterUr) {
    const normalizeUrLetter = (ch: string) =>
      ch.trim().replace(/ك/gu, 'ک').replace(/[يیى]/gu, 'ی').replace(/[هہة]/gu, 'ہ');
    if (normalizeUrLetter(entry.firstLetterUr) !== normalizeUrLetter(filters.firstLetterUr)) {
      return false;
    }
  }
  return true;
}

function scoreRecord(rec: IndexedNameRecord, qNorm: string, tokens: readonly string[]): number {
  if (!qNorm) return 1;

  // Exact match on primary scripts
  if (
    rec.englishNorm === qNorm ||
    rec.arabicNorm === qNorm ||
    rec.urduNorm === qNorm ||
    rec.phoneticNorm === qNorm
  ) {
    return 1000;
  }

  // Prefix match on primary scripts
  if (
    rec.englishNorm.startsWith(qNorm) ||
    rec.arabicNorm.startsWith(qNorm) ||
    rec.urduNorm.startsWith(qNorm) ||
    rec.phoneticNorm.startsWith(qNorm)
  ) {
    return 750;
  }

  // Substring match on primary scripts
  if (
    rec.englishNorm.includes(qNorm) ||
    rec.arabicNorm.includes(qNorm) ||
    rec.urduNorm.includes(qNorm) ||
    rec.phoneticNorm.includes(qNorm)
  ) {
    return 500;
  }

  // Meaning match (e.g., searching "patience" or "صبر")
  if (rec.meaningEnNorm.includes(qNorm) || rec.meaningUrNorm.includes(qNorm)) {
    return 350;
  }

  // Multi-token match across all indexed fields
  if (tokens.length > 1) {
    for (let i = 0; i < tokens.length; i++) {
      if (!rec.combinedNorm.includes(tokens[i])) {
        return 0;
      }
    }
    return 250;
  }

  return 0;
}

export interface SearchNamesOfflineOptions extends NamesFilterOptions {
  limit?: number;
}

/**
 * Executes instant `<16ms` synchronous offline search + filter over an in-memory `NameEntry[]` corpus.
 */
export function searchNamesOffline(
  entries: readonly NameEntry[],
  query = '',
  options: SearchNamesOfflineOptions = {}
): NameEntry[] {
  const indexed = getOrBuildIndex(entries);
  const qNorm = normalizeNamesSearchText(query);
  const tokens = qNorm ? qNorm.split(' ').filter(Boolean) : [];
  const limit = options.limit && options.limit > 0 ? options.limit : indexed.length;

  const scored: Array<{ entry: NameEntry; score: number }> = [];

  for (let i = 0; i < indexed.length; i++) {
    const rec = indexed[i];
    if (!matchesNameFilters(rec.entry, rec.compactLength, options)) {
      continue;
    }
    const score = scoreRecord(rec, qNorm, tokens);
    if (score > 0) {
      scored.push({ entry: rec.entry, score });
    }
  }

  if (qNorm) {
    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.entry.english.localeCompare(b.entry.english);
    });
  } else {
    scored.sort((a, b) => a.entry.english.localeCompare(b.entry.english));
  }

  const out: NameEntry[] = new Array(Math.min(limit, scored.length));
  for (let i = 0; i < out.length; i++) {
    out[i] = scored[i].entry;
  }
  return out;
}
