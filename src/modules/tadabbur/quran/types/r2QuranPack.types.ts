/**
 * Taffarus Tadabbur — Quran Pillar Phase 1
 * Shared Cloudflare R2 Pack & Manifest Contracts (`tadabbur-storage`)
 * (`src/modules/tadabbur/quran/types/r2QuranPack.types.ts`)
 *
 * Security & Integrity Rules:
 *  - Zero external CDN URLs anywhere in R2 pack payloads (relative R2 keys only).
 *  - Word tokens carry ONLY Arabic scripts (`textUthmani`, `textIndopak`), position,
 *    location, and optional 15-line IndoPak Mushaf line number—NEVER unattributed
 *    word-by-word translations or glosses.
 *  - Ayah translations remain strictly on verified Kanz-ul-Iman (`ur.kanzuliman` & `en.ahmedraza`).
 */

export type QuranRevelationPlace = 'makkah' | 'madinah';

export type QuranCoreSourceMode = 'qul_verified' | 'fixture_test' | 'bundled_fallback';

/**
 * Single Arabic Quranic word token inside a Surah Core Pack.
 * Strictly prohibits unattributed WBW `meaning` / `translation` / `gloss` fields.
 */
export interface QuranWordToken {
  /** 1-based word position within the ayah. */
  position: number;
  /** Canonical location key: `"surah:ayah:word"` (e.g., `"1:1:1"`). */
  location: string;
  /** Uthmani script word token. */
  textUthmani: string;
  /** IndoPak (QUL / South Asian) script word token. */
  textIndopak: string;
  /** Optional 15-line Qudratullah IndoPak Mushaf line number (1..15). */
  lineIndopak15?: number;
}

export interface QuranCoreAyah {
  ayahNumber: number;
  /** Canonical verse key: `"surah:ayah"` (e.g., `"2:255"`). */
  verseKey: string;
  textUthmani: string;
  textIndopak: string;
  /** Verified Urdu translation: Imam Ahmad Raza Khan's Kanz-ul-Iman (`ur.kanzuliman`). */
  translationUr: string;
  /** Verified English translation: Kanz-ul-Iman (`en.ahmedraza`). */
  translationEn: string;
  /** 15-line Qudratullah IndoPak Mushaf page (1..610). */
  pageIndopak15: number;
  /** Standard 15-line Madani Mushaf page (1..604). */
  pageMadani: number;
  /** Juz number (1..30). */
  juzNumber: number;
  /** Hizb number (1..60). */
  hizbNumber: number;
  /** Strictly follows Hanafi fiqh (14 Sajdah markers: includes 38:24, excludes 22:77). */
  isHanafiSajdah: boolean;
  /** Ordered 1..N Arabic word tokens (zero unattributed WBW glosses). */
  words: QuranWordToken[];
}

export interface QuranCoreSurahEditions {
  uthmani: string;
  indopak: string;
  translationUr: string;
  translationEn: string;
}

/**
 * Emitted to R2 at `quran/core/{001..114}.json.gz`.
 * Individual gzipped Surah core pack budget: strictly <= 250 KB (256,000 bytes).
 */
export interface QuranCoreSurahPack {
  schemaVersion: '1.0';
  sourceMode: QuranCoreSourceMode;
  id: number;
  surahPadded: string;
  nameArabic: string;
  nameSimple: string;
  revelationPlace: QuranRevelationPlace;
  ayahCount: number;
  juzNumbers: number[];
  hanafiSajdahAyahs: number[];
  editions: QuranCoreSurahEditions;
  ayahs: QuranCoreAyah[];
}

/** Monotonic millisecond word timing tuple: `[wordPos (>=1), startMs (>=0), endMs (>startMs)]`. */
export type QuranWordSegmentTuple = readonly [
  wordPos: number,
  startMs: number,
  endMs: number,
];

export interface QuranAyahAudioTiming {
  timestampFromMs: number;
  timestampToMs: number;
  segments: QuranWordSegmentTuple[];
}

/**
 * Emitted to R2 at `quran/audio/{qariSlug}/segments/{001..114}.json.gz`.
 * Audio reference MUST be a relative Cloudflare R2 key (`quran/audio/{qariSlug}/{001..114}.mp3`).
 */
export interface QuranAudioSegmentPack {
  schemaVersion: '1.0';
  sourceMode: QuranCoreSourceMode;
  surahNumber: number;
  qariSlug: string;
  audioR2Key: string;
  durationSec: number;
  ayahs: Record<string, QuranAyahAudioTiming>;
}

export interface QuranManifestPackRef {
  surahNumber: number;
  r2Key: string;
  sha256: string;
  gzipBytes: number;
  rawBytes: number;
  ayahCount: number;
}

export interface QuranQariSegmentRef {
  surahNumber: number;
  segmentsR2Key: string;
  audioR2Key: string;
  sha256: string;
  gzipBytes: number;
  durationSec: number;
}

export interface QuranQariRegistryEntry {
  qariSlug: string;
  displayNameEn: string;
  displayNameUr: string;
  displayNameAr: string;
  style: 'Murattal' | 'Mujawwad';
  bitrateKbps: number;
  sourceMode: QuranCoreSourceMode;
  surahCount: number;
  segments: Record<string, QuranQariSegmentRef>;
}

export type QuranTafsirLang = 'en' | 'ar' | 'ur';

export type QuranTafsirScriptProfile =
  | 'latin_ui'
  | 'quran_arabic'
  | 'urdu_nastaleeq';

export type QuranTafsirCategory = 'tafsir' | 'asbab_nuzul';

export type QuranTafsirRenderMode = 'verbatim_text' | 'pdf_page_fallback';

export interface QuranTafsirPdfRef {
  /** Strictly relative Cloudflare R2 key under `quran/pdfs/...` (zero external URLs). */
  pdfR2Key: string;
  /** 1-based PDF page index for exact scholar page pinning. */
  pageIndex: number;
  /** Optional printed book page label (e.g., `"ص 14"`). */
  pageLabel?: string;
}

export interface QuranTafsirEditionMeta {
  slug: string;
  title: string;
  authors: string;
  translator?: string;
  aqeedahSchool: string;
  lang: QuranTafsirLang;
  scriptProfile: QuranTafsirScriptProfile;
  category: QuranTafsirCategory;
  upstreamRef: string;
  /** Optional relative R2 PDF reference template/key for Urdu Ahl-us-Sunnah editions. */
  pdfR2Key?: string;
}

export interface QuranTafsirEntry {
  /**
   * XSS-sanitized semantic HTML containing only <p>, <b>, <strong>, <i>, <em>, <br>.
   * Strictly `""` when `renderMode === 'pdf_page_fallback'`.
   */
  textHtml: string;
  /** Ordered list of verseKeys ("surah:ayah") sharing this exact commentary passage. */
  ayahKeys: string[];
  /** Defaults to `'verbatim_text'`. Falls back to `'pdf_page_fallback'` if OCR score < 0.90. */
  renderMode?: QuranTafsirRenderMode;
  /** Page-pinned R2 PDF reference (mandatory for `pdf_page_fallback`, optional for `verbatim_text`). */
  pdfRef?: QuranTafsirPdfRef;
  /** Original scholar footnote markers (e.g., `["ف1", "ف2"]`) for Khazain-ul-Irfan / Noor-ul-Irfan. */
  footnoteNumbers?: string[];
  /** Deterministic Urdu OCR/script integrity score (`0..1`). */
  qualityScore?: number;
}

/**
 * Emitted to R2 at `quran/tafsir/{editionSlug}/{001..114}.json.gz`.
 * Consecutive/grouped ayahs sharing identical commentary are deduplicated via `pointers`.
 */
export interface QuranTafsirSurahPack {
  schemaVersion: '1.0';
  sourceMode: QuranCoreSourceMode;
  editionSlug: string;
  surahNumber: number;
  surahPadded: string;
  lang: QuranTafsirLang;
  scriptProfile: QuranTafsirScriptProfile;
  category: QuranTafsirCategory;
  coveredAyahCount: number;
  entries: Record<string, QuranTafsirEntry>;
  pointers: Record<string, string>;
}

export interface QuranTafsirSurahPackRef {
  surahNumber: number;
  r2Key: string;
  sha256: string;
  gzipBytes: number;
  rawBytes: number;
  coveredAyahCount: number;
  /** Number of covered ayahs rendered as verified verbatim text (Phase 3 Urdu coverage metric). */
  verbatimCount?: number;
  /** Number of covered ayahs routed to page-pinned R2 PDF fallback (Phase 3 OCR safety metric). */
  pdfFallbackCount?: number;
}

export interface QuranTafsirManifestEntry {
  edition: QuranTafsirEditionMeta;
  sourceMode: QuranCoreSourceMode;
  surahCount: number;
  totalCoveredAyahs: number;
  /** Total ayahs passing verbatim Urdu OCR gate (`score >= 0.90`). */
  verbatimCount?: number;
  /** Total ayahs safely routed to page-pinned R2 PDF fallback. */
  pdfFallbackCount?: number;
  surahs: Record<string, QuranTafsirSurahPackRef>;
}

export interface UrduTafsirReviewQueueItem {
  editionSlug: string;
  surahNumber: number;
  verseKey: string;
  ayahKeys: string[];
  qualityScore: number;
  reasons: string[];
  pdfRef: QuranTafsirPdfRef;
  rawSnippet: string;
}

export interface UrduTafsirReviewQueue {
  schemaVersion: '1.0';
  generatedAtIso: string;
  totalQueued: number;
  items: UrduTafsirReviewQueueItem[];
}

/**
 * Master R2 Manifest emitted at `quran/manifest.json`.
 */
export interface QuranR2Manifest {
  schemaVersion: '1.0';
  version: string;
  generatedAtIso: string;
  sourceMode: QuranCoreSourceMode;
  totalSurahs: number;
  totalAyahs: number;
  hanafiSajdahCount: number;
  maxCorePackGzipBytes: number;
  core: Record<string, QuranManifestPackRef>;
  qaris: Record<string, QuranQariRegistryEntry>;
  tafsirs?: Record<string, QuranTafsirManifestEntry>;
}
