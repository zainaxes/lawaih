/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Bandwidth-Saving Cloudflare R2 Language Pack Filter
 * (`src/modules/language/resolvers/r2LanguagePackFilter.ts`)
 *
 * Bandwidth Invariant:
 *  - Default offline R2 sync downloads ONLY `'universal'` packs (e.g., Mushaf Arabic text,
 *    canonical barcode/E-code structures) plus packs matching the user's active `contentLanguage`.
 *  - Secondary language packs (e.g., English Tafseer when `contentLanguage === 'ur'`) are
 *    strictly excluded from default sync and lazy-loaded ONLY on explicit per-screen override.
 */

import type {
  ContentLanguageCode,
  R2ManifestPackEntry,
} from '../types/language.types';

/**
 * Selects ONLY `'universal'` packs and packs matching `contentLanguage`.
 * Optionally scopes to a specific module (e.g., `'quran'`, `'hadith'`, `'ibadah'`, `'names'`).
 */
export function selectDefaultR2Packs(
  entries: readonly R2ManifestPackEntry[],
  contentLanguage: ContentLanguageCode,
  moduleFilter?: string
): R2ManifestPackEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  const normalizedModule = moduleFilter?.trim().toLowerCase();

  return entries.filter((entry) => {
    if (!entry || typeof entry.key !== 'string' || entry.key.trim().length === 0) {
      return false;
    }
    if (normalizedModule && entry.module.toLowerCase() !== normalizedModule) {
      return false;
    }
    return entry.lang === 'universal' || entry.lang === contentLanguage;
  });
}

/**
 * Selects ONLY secondary language packs for lazy on-demand download when a user explicitly
 * toggles a per-screen override language (excludes `'universal'` packs already synced).
 */
export function selectOnDemandOverridePack(
  entries: readonly R2ManifestPackEntry[],
  overrideLang: ContentLanguageCode,
  moduleFilter?: string
): R2ManifestPackEntry[] {
  if (!Array.isArray(entries) || entries.length === 0) {
    return [];
  }

  const normalizedModule = moduleFilter?.trim().toLowerCase();

  return entries.filter((entry) => {
    if (!entry || typeof entry.key !== 'string' || entry.key.trim().length === 0) {
      return false;
    }
    if (normalizedModule && entry.module.toLowerCase() !== normalizedModule) {
      return false;
    }
    return entry.lang === overrideLang;
  });
}

/**
 * Calculates total byte payload for a selected subset of R2 manifest packs.
 */
export function estimateR2PackBytes(entries: readonly R2ManifestPackEntry[]): number {
  let total = 0;
  for (const entry of entries) {
    if (typeof entry.bytes === 'number' && Number.isFinite(entry.bytes) && entry.bytes > 0) {
      total += entry.bytes;
    }
  }
  return total;
}
