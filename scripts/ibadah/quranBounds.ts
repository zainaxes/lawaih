/**
 * Lawaih Tadabbur — Quran Surah & Ayah Bounds Table (Hafs 'an 'Asim — 114 Surahs, 6,236 Ayahs)
 *
 * Build-time static lookup table used by `buildIbadahPack.ts` and release-gate tests
 * to guarantee every `QuranPointer` (including all 33 Manzil passages) points to a
 * real Surah (1..114) and valid Ayah range (1 <= fromAyah <= toAyah <= surahMaxAyah).
 */

import type { QuranPointer } from '../../src/modules/tadabbur/ibadah/types/ibadah.types';
import { SunniValidationError } from '../../src/modules/tadabbur/ibadah/validators/sunniGradingLock';

export const QURAN_SURAH_AYAH_COUNTS: Readonly<Record<number, number>> = {
  1: 7,
  2: 286,
  3: 200,
  4: 176,
  5: 120,
  6: 165,
  7: 206,
  8: 75,
  9: 129,
  10: 109,
  11: 123,
  12: 111,
  13: 43,
  14: 52,
  15: 99,
  16: 128,
  17: 111,
  18: 110,
  19: 98,
  20: 135,
  21: 112,
  22: 78,
  23: 118,
  24: 64,
  25: 77,
  26: 227,
  27: 93,
  28: 88,
  29: 69,
  30: 60,
  31: 34,
  32: 30,
  33: 73,
  34: 54,
  35: 45,
  36: 83,
  37: 182,
  38: 88,
  39: 75,
  40: 85,
  41: 54,
  42: 53,
  43: 89,
  44: 59,
  45: 37,
  46: 35,
  47: 38,
  48: 29,
  49: 18,
  50: 45,
  51: 60,
  52: 49,
  53: 62,
  54: 55,
  55: 78,
  56: 96,
  57: 29,
  58: 22,
  59: 24,
  60: 13,
  61: 14,
  62: 11,
  63: 11,
  64: 18,
  65: 12,
  66: 12,
  67: 30,
  68: 52,
  69: 52,
  70: 44,
  71: 28,
  72: 28,
  73: 20,
  74: 56,
  75: 40,
  76: 31,
  77: 50,
  78: 40,
  79: 46,
  80: 42,
  81: 29,
  82: 19,
  83: 36,
  84: 25,
  85: 22,
  86: 17,
  87: 19,
  88: 26,
  89: 30,
  90: 20,
  91: 15,
  92: 21,
  93: 11,
  94: 8,
  95: 8,
  96: 19,
  97: 5,
  98: 8,
  99: 8,
  100: 11,
  101: 11,
  102: 8,
  103: 3,
  104: 9,
  105: 5,
  106: 4,
  107: 7,
  108: 3,
  109: 6,
  110: 3,
  111: 5,
  112: 4,
  113: 5,
  114: 6,
};

export const TOTAL_QURAN_SURAHS = 114;

export const TOTAL_QURAN_AYAHS = Object.values(QURAN_SURAH_AYAH_COUNTS).reduce(
  (sum, count) => sum + count,
  0
);

export function getSurahAyahCount(surah: number): number | undefined {
  if (!Number.isInteger(surah)) return undefined;
  return QURAN_SURAH_AYAH_COUNTS[surah];
}

export function isValidQuranPointerBounds(pointer: QuranPointer): boolean {
  if (!pointer || typeof pointer !== 'object') return false;
  const maxAyah = getSurahAyahCount(pointer.surah);
  if (maxAyah === undefined) return false;
  if (!Number.isInteger(pointer.fromAyah) || !Number.isInteger(pointer.toAyah)) {
    return false;
  }
  return pointer.fromAyah >= 1 && pointer.toAyah >= pointer.fromAyah && pointer.toAyah <= maxAyah;
}

/**
 * Validates that a QuranPointer lies strictly within the 114-Surah canonical Ayah bounds.
 * Throws `SunniValidationError` (`INVALID_QURAN_POINTER`) if Surah or Ayah is out of bounds.
 */
export function validateQuranPointerBounds(
  pointer: QuranPointer,
  itemId: string,
  field: string
): void {
  if (!pointer || !Number.isInteger(pointer.surah)) {
    throw new SunniValidationError({
      code: 'INVALID_QURAN_POINTER',
      itemId,
      field: `${field}.surah`,
      message: `Surah must be an integer between 1 and 114, received ${String(pointer?.surah)}`,
    });
  }

  const maxAyah = getSurahAyahCount(pointer.surah);
  if (maxAyah === undefined) {
    throw new SunniValidationError({
      code: 'INVALID_QURAN_POINTER',
      itemId,
      field: `${field}.surah`,
      message: `Surah ${pointer.surah} is outside valid bounds (1..114)`,
    });
  }

  if (!Number.isInteger(pointer.fromAyah) || pointer.fromAyah < 1 || pointer.fromAyah > maxAyah) {
    throw new SunniValidationError({
      code: 'INVALID_QURAN_POINTER',
      itemId,
      field: `${field}.fromAyah`,
      message: `fromAyah ${String(pointer.fromAyah)} is outside Surah ${pointer.surah} bounds (1..${maxAyah})`,
    });
  }

  if (
    !Number.isInteger(pointer.toAyah) ||
    pointer.toAyah < pointer.fromAyah ||
    pointer.toAyah > maxAyah
  ) {
    throw new SunniValidationError({
      code: 'INVALID_QURAN_POINTER',
      itemId,
      field: `${field}.toAyah`,
      message: `toAyah ${String(pointer.toAyah)} is outside Surah ${pointer.surah} bounds (${pointer.fromAyah}..${maxAyah})`,
    });
  }
}
