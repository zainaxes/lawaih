/**
 * Taffarus Tadabbur — Mushaf Pointer Resolver (Zero-Duplicate Quranic Text Engine)
 *
 * Dynamically resolves `QuranPointer[]` (e.g., Manzil's 33 Quranic passages,
 * Ayat-ul-Kursi, Quls, and Quranic duas) directly from Taffarus's verified Mushaf +
 * Kanz-ul-Iman corpus without duplicating Quranic Arabic scripture inside Ibadah packs.
 */

import {
  DuaItem,
  HydratedDuaItem,
  HydratedQuranPassage,
  HydratedQuranVerse,
  QuranPointer,
} from '../types/ibadah.types';
import {
  SunniValidationError,
  validateDuaItem,
  validateQuranPointer,
} from '../validators/sunniGradingLock';

export interface MushafStoreAdapter {
  /**
   * Returns ordered verses for [fromAyah..toAyah] (inclusive) of the given Surah (1..114).
   */
  getVerses(surah: number, fromAyah: number, toAyah: number): Promise<HydratedQuranVerse[]>;
}

export class MushafResolutionError extends Error {
  public readonly pointer: QuranPointer;

  constructor(pointer: QuranPointer, message: string) {
    super(
      `[MushafPointerResolver] Surah ${pointer.surah}:${pointer.fromAyah}-${pointer.toAyah}: ${message}`
    );
    this.name = 'MushafResolutionError';
    this.pointer = pointer;
  }
}

function pointerCacheKey(pointer: QuranPointer): string {
  return `${pointer.surah}:${pointer.fromAyah}-${pointer.toAyah}`;
}

export class MushafPointerResolver {
  private readonly adapter: MushafStoreAdapter;
  private readonly passageCache = new Map<string, HydratedQuranPassage>();

  constructor(adapter: MushafStoreAdapter) {
    this.adapter = adapter;
  }

  /**
   * Resolves a single Surah:AyahRange pointer into Arabic Uthmani + Kanz-ul-Iman UR + EN.
   */
  async resolvePointer(pointer: QuranPointer, itemId = '<pointer>'): Promise<HydratedQuranPassage> {
    validateQuranPointer(pointer, itemId, 'quranPointers');

    const key = pointerCacheKey(pointer);
    const cached = this.passageCache.get(key);
    if (cached) {
      return cached;
    }

    const expectedCount = pointer.toAyah - pointer.fromAyah + 1;
    const rawVerses = await this.adapter.getVerses(
      pointer.surah,
      pointer.fromAyah,
      pointer.toAyah
    );

    if (!Array.isArray(rawVerses) || rawVerses.length < expectedCount) {
      throw new MushafResolutionError(
        pointer,
        `Expected ${expectedCount} verse(s), resolved ${rawVerses?.length ?? 0} from Mushaf store.`
      );
    }

    // Sort and verify contiguous range [fromAyah..toAyah]
    const sorted = [...rawVerses]
      .filter(
        (v) =>
          v.surah === pointer.surah &&
          v.ayah >= pointer.fromAyah &&
          v.ayah <= pointer.toAyah
      )
      .sort((a, b) => a.ayah - b.ayah);

    if (sorted.length !== expectedCount) {
      throw new MushafResolutionError(
        pointer,
        `Contiguous range incomplete: expected ${expectedCount} verse(s), found ${sorted.length}.`
      );
    }

    for (let i = 0; i < sorted.length; i++) {
      const expectedAyah = pointer.fromAyah + i;
      if (sorted[i].ayah !== expectedAyah) {
        throw new MushafResolutionError(
          pointer,
          `Missing Ayah ${expectedAyah} inside range ${pointer.fromAyah}-${pointer.toAyah}.`
        );
      }
    }

    const combinedArabic = sorted.map((v) => v.arabic.trim()).join(' ۝ ');
    const combinedUr = sorted.map((v) => v.kanzulImanUr.trim()).join(' ');
    const combinedEn = sorted.map((v) => v.english.trim()).join(' ');

    const passage: HydratedQuranPassage = {
      pointer: { ...pointer },
      verses: sorted,
      combinedArabic,
      combinedUr,
      combinedEn,
    };

    this.passageCache.set(key, passage);
    return passage;
  }

  /**
   * Resolves an ordered array of QuranPointers (e.g., Manzil's 33 Quranic passages).
   */
  async resolvePointers(
    pointers: readonly QuranPointer[],
    itemId = '<pointers>'
  ): Promise<HydratedQuranPassage[]> {
    const resolved: HydratedQuranPassage[] = [];
    for (let i = 0; i < pointers.length; i++) {
      const passage = await this.resolvePointer(pointers[i], `${itemId}[${i}]`);
      resolved.push(passage);
    }
    return resolved;
  }

  /**
   * Hydrates any DuaItem into a render-ready HydratedDuaItem.
   * - Enforces Zero-Duplicate Quranic Text invariant via `validateDuaItem()`.
   * - If `quranPointers` is present, resolves live Mushaf Uthmani + Kanz-ul-Iman passages.
   * - Otherwise uses the non-Quranic prophetic/classical Arabic directly.
   */
  async hydrateDuaItem(item: DuaItem): Promise<HydratedDuaItem> {
    validateDuaItem(item);

    if (item.quranPointers && item.quranPointers.length > 0) {
      // Defensive guard reinforcing zero-duplicate scripture invariant
      if (item.arabic && item.arabic.trim().length > 0) {
        throw new SunniValidationError({
          code: 'DUPLICATE_QURANIC_TEXT',
          itemId: item.id,
          field: 'arabic',
          message: 'Cannot hydrate DuaItem containing both arabic and quranPointers.',
        });
      }

      const passages = await this.resolvePointers(item.quranPointers, item.id);
      return {
        item,
        resolvedArabic: passages.map((p) => p.combinedArabic).join('\n\n'),
        resolvedTranslation: {
          ur: passages.map((p) => p.combinedUr).join('\n\n'),
          en: passages.map((p) => p.combinedEn).join('\n\n'),
        },
        passages,
      };
    }

    return {
      item,
      resolvedArabic: item.arabic ?? '',
      resolvedTranslation: {
        ur: item.translation.ur,
        en: item.translation.en,
      },
      passages: [],
    };
  }

  clearCache(): void {
    this.passageCache.clear();
  }
}

/**
 * Deterministic in-memory MushafStoreAdapter for unit tests and standalone spin-off shells.
 */
export function createInMemoryMushafAdapter(
  verses: readonly HydratedQuranVerse[]
): MushafStoreAdapter {
  const bySurah = new Map<number, Map<number, HydratedQuranVerse>>();
  for (const v of verses) {
    let surahMap = bySurah.get(v.surah);
    if (!surahMap) {
      surahMap = new Map<number, HydratedQuranVerse>();
      bySurah.set(v.surah, surahMap);
    }
    surahMap.set(v.ayah, v);
  }

  return {
    async getVerses(surah: number, fromAyah: number, toAyah: number): Promise<HydratedQuranVerse[]> {
      const surahMap = bySurah.get(surah);
      if (!surahMap) return [];
      const out: HydratedQuranVerse[] = [];
      for (let ayah = fromAyah; ayah <= toAyah; ayah++) {
        const row = surahMap.get(ayah);
        if (row) out.push(row);
      }
      return out;
    },
  };
}

/**
 * Production adapter lazily wired to Taffarus's existing Mushaf + Kanz-ul-Iman bundle
 * (`src/modules/tadabbur/realCorpusService.ts`), keeping Ibadah decoupled at import time.
 */
export function createLawaihMushafAdapter(): MushafStoreAdapter {
  let indexPromise: Promise<Map<number, Map<number, HydratedQuranVerse>>> | null = null;

  async function ensureIndexed(): Promise<Map<number, Map<number, HydratedQuranVerse>>> {
    if (!indexPromise) {
      indexPromise = (async () => {
        const { loadFullQuranBundle } = await import('../../realCorpusService');
        const bundle = await loadFullQuranBundle();
        const surahIndex = new Map<number, Map<number, HydratedQuranVerse>>();

        for (const surahEntry of bundle.surahs) {
          const ayahMap = new Map<number, HydratedQuranVerse>();
          for (const row of surahEntry.ayahs) {
            ayahMap.set(row.a, {
              surah: surahEntry.surah,
              ayah: row.a,
              arabic: row.ar,
              kanzulImanUr: row.ur,
              english: row.en,
            });
          }
          surahIndex.set(surahEntry.surah, ayahMap);
        }

        return surahIndex;
      })();
    }
    return indexPromise;
  }

  return {
    async getVerses(surah: number, fromAyah: number, toAyah: number): Promise<HydratedQuranVerse[]> {
      const surahIndex = await ensureIndexed();
      const ayahMap = surahIndex.get(surah);
      if (!ayahMap) return [];
      const out: HydratedQuranVerse[] = [];
      for (let ayah = fromAyah; ayah <= toAyah; ayah++) {
        const verse = ayahMap.get(ayah);
        if (verse) out.push(verse);
      }
      return out;
    },
  };
}
