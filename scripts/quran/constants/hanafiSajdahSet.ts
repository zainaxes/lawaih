/**
 * Lawaih Tadabbur — Quran Pillar Phase 1
 * Canonical Hanafi Sajdah Markers (14) & Exact 114-Surah Ayah Count Table (6,236)
 * (`scripts/quran/constants/hanafiSajdahSet.ts`)
 *
 * Per Hanafi Fiqh (Ahl-us-Sunnah wal-Jama'ah):
 *  - There are strictly 14 Wajib Sajdah-e-Tilawah places in the Holy Quran.
 *  - Includes Surah Sad 38:24 (`38:24`).
 *  - Does NOT include the second prostration verse of Surah Al-Hajj (`22:77`).
 */

export const EXPECTED_SURAH_COUNT = 114;
export const EXPECTED_TOTAL_AYAHS = 6236;
export const EXPECTED_HANAFI_SAJDAH_COUNT = 14;
export const MAX_CORE_SURAH_GZIP_BYTES = 250 * 1024; // 256,000 bytes (250 KB)

export const HANAFI_SAJDAH_VERSE_KEYS: readonly string[] = [
  '7:206',
  '13:15',
  '16:50',
  '17:109',
  '19:58',
  '22:18',
  '25:60',
  '27:26',
  '32:15',
  '38:24',
  '41:38',
  '53:62',
  '84:21',
  '96:19',
] as const;

export const HANAFI_SAJDAH_KEYS: ReadonlySet<string> = new Set<string>(
  HANAFI_SAJDAH_VERSE_KEYS
);

/** Explicitly non-Hanafi Sajdah key checked during QA audit (Shafi'i marks 22:77, Hanafi does not). */
export const NON_HANAFI_EXCLUDED_SAJDAH_KEYS: ReadonlySet<string> = new Set<string>([
  '22:77',
]);

/**
 * Exact canonical Hafs 'an 'Asim ayah counts for all 114 Surahs (sum === 6,236).
 */
export const EXPECTED_SURAH_AYAH_COUNTS: Readonly<Record<number, number>> = {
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

export function padSurahNumber(surahNumber: number): string {
  if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > EXPECTED_SURAH_COUNT) {
    throw new Error(`Invalid Surah number: ${surahNumber}. Expected integer in 1..114.`);
  }
  return String(surahNumber).padStart(3, '0');
}

export function isHanafiSajdahVerse(verseKey: string): boolean {
  return HANAFI_SAJDAH_KEYS.has(String(verseKey).trim());
}

export function getExpectedSurahAyahCount(surahNumber: number): number {
  const count = EXPECTED_SURAH_AYAH_COUNTS[surahNumber];
  if (!count) {
    throw new Error(`No canonical ayah count defined for Surah ${surahNumber}.`);
  }
  return count;
}
