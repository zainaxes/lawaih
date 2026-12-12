/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 4
 * Typed Non-Breaking Module Language Adapters (`src/modules/language/adapters/moduleLanguageAdapters.ts`)
 *
 * Pure, zero-side-effect adapters bridging global/screen `activeLang` into all 6 existing
 * Taffarus knowledge modules without mutating existing module data contracts or layouts:
 *  1. Quran Mushaf (`adaptQuranAyahForLanguage`)
 *  2. Hadith Sanctuary (`adaptHadithForLanguage`)
 *  3. Masail Lookup Desk (`adaptMasailForLanguage`)
 *  4. Worship Guides, Duas & Ruqyah (`adaptWorshipStepForLanguage`)
 *  5. Halal & Boycott Dual-Mode Scanner (`adaptScannerResultForLanguage`)
 *  6. Baby Names Library (`adaptBabyNameForLanguage`)
 *
 * Script Safety Invariants:
 *  - Quranic Arabic (`arabicUthmani`, `duaArabic`) ALWAYS locks to `script: 'quran_arabic'`.
 *  - Scanner barcodes (`729...`) and E-codes (`E471`) ALWAYS lock to `ltrLocked: true`, `dir: 'ltr'`, `script: 'latin_ui'`.
 *  - Fallback badges display crisp native script labels (e.g., `'اردو'` for Urdu-only classical Fatawa).
 */

import { getContentLanguageMeta } from '../registry/languageRegistry';
import { getTypographyToken } from '../registry/typographyTokens';
import {
  DEFAULT_CONTENT_FALLBACK_CHAIN,
  resolveLocalizedContent,
  resolveLocalizedVideo,
  type ResolvedVideoSelection,
} from '../resolvers/resolveLocalizedContent';
import type {
  ContentLanguageCode,
  LocalizedRecord,
  LocalizedVideoCandidate,
  ScriptProfile,
  TextDirection,
  TypographyRole,
  TypographyStyleToken,
} from '../types/language.types';

export interface ModuleAdapterOptions {
  /** Active effective content language (`screenOverride ?? globalContentLang`). */
  activeLang: ContentLanguageCode;
  /** Optional global `contentLanguage` so adapters can report `isOverridden` accurately. */
  globalContentLang?: ContentLanguageCode;
  /** Optional fallback chain override (defaults to `['ur', 'en', 'ar']`). */
  fallbackChain?: readonly ContentLanguageCode[];
}

export interface AdaptedTextField {
  readonly text: string | null;
  readonly resolvedLang: ContentLanguageCode | null;
  readonly requestedLang: ContentLanguageCode;
  readonly isFallback: boolean;
  readonly isOverridden: boolean;
  /** Native-script fallback badge (e.g. `'اردو'`, `'English'`, `'العربية'`) or `null`. */
  readonly fallbackBadge: string | null;
  readonly dir: TextDirection;
  readonly script: ScriptProfile;
  readonly typography: TypographyStyleToken;
}

export interface LockedArabicField {
  readonly text: string;
  readonly script: 'quran_arabic';
  readonly dir: 'rtl';
  readonly typography: TypographyStyleToken;
}

export interface LtrLockedToken {
  readonly value: string;
  readonly ltrLocked: true;
  readonly dir: 'ltr';
  readonly script: 'latin_ui';
  readonly typography: TypographyStyleToken;
}

function getNativeFallbackBadge(
  isFallback: boolean,
  resolvedLang: ContentLanguageCode | null
): string | null {
  if (!isFallback || !resolvedLang) return null;
  return getContentLanguageMeta(resolvedLang).nativeName;
}

function resolveField(
  record: LocalizedRecord<string> | null | undefined,
  options: ModuleAdapterOptions,
  role: TypographyRole = 'body'
): AdaptedTextField {
  const globalLang = options.globalContentLang ?? options.activeLang;
  const screenOverride = options.activeLang !== globalLang ? options.activeLang : null;

  const resolved = resolveLocalizedContent<string>(record, {
    contentLanguage: globalLang,
    screenOverride,
    fallbackChain: options.fallbackChain ?? DEFAULT_CONTENT_FALLBACK_CHAIN,
    typographyRole: role,
  });

  return {
    text: resolved.value,
    resolvedLang: resolved.resolvedLang,
    requestedLang: resolved.requestedLang,
    isFallback: resolved.isFallback,
    isOverridden: resolved.isOverridden,
    fallbackBadge: getNativeFallbackBadge(resolved.isFallback, resolved.resolvedLang),
    dir: resolved.dir,
    script: resolved.typography.scriptProfile,
    typography: resolved.typography,
  };
}

function resolveOptionalField(
  record: LocalizedRecord<string> | null | undefined,
  options: ModuleAdapterOptions,
  role: TypographyRole = 'body'
): AdaptedTextField | null {
  if (!record) return null;
  const field = resolveField(record, options, role);
  return field.text === null ? null : field;
}

function resolveModuleVideo(
  videos: readonly LocalizedVideoCandidate[] | null | undefined,
  options: ModuleAdapterOptions
): ResolvedVideoSelection {
  const globalLang = options.globalContentLang ?? options.activeLang;
  const screenOverride = options.activeLang !== globalLang ? options.activeLang : null;

  const selected = resolveLocalizedVideo(videos, {
    contentLanguage: globalLang,
    screenOverride,
    fallbackChain: options.fallbackChain ?? DEFAULT_CONTENT_FALLBACK_CHAIN,
  });

  return {
    ...selected,
    fallbackBadge: getNativeFallbackBadge(selected.isFallback, selected.resolvedLang),
  };
}

function lockArabicText(text: string, role: TypographyRole = 'heading'): LockedArabicField {
  return {
    text,
    script: 'quran_arabic',
    dir: 'rtl',
    typography: getTypographyToken('quran_arabic', role),
  };
}

// ============================================================================
// MODULE 1: Quran Mushaf Adapter
// ============================================================================

export interface QuranAyahSourceInput {
  surahNumber: number;
  ayahNumber: number;
  arabicUthmani: string;
  translation: LocalizedRecord<string>;
  tafseer?: LocalizedRecord<string> | null;
  translatorName?: LocalizedRecord<string> | null;
}

export interface AdaptedQuranAyah {
  readonly surahNumber: number;
  readonly ayahNumber: number;
  readonly arabicUthmani: LockedArabicField;
  readonly translation: AdaptedTextField;
  readonly tafseer: AdaptedTextField | null;
  readonly translatorName: AdaptedTextField | null;
  readonly activeLang: ContentLanguageCode;
  readonly isOverridden: boolean;
}

/**
 * Adapts a Quran Ayah while permanently locking `arabicUthmani` to `quran_arabic`
 * (immune to Urdu Nastaleeq bleed) and resolving translation/tafseer in `activeLang`.
 */
export function adaptQuranAyahForLanguage(
  input: QuranAyahSourceInput,
  options: ModuleAdapterOptions
): AdaptedQuranAyah {
  const globalLang = options.globalContentLang ?? options.activeLang;
  return {
    surahNumber: input.surahNumber,
    ayahNumber: input.ayahNumber,
    arabicUthmani: lockArabicText(input.arabicUthmani, 'heading'),
    translation: resolveField(input.translation, options, 'body'),
    tafseer: resolveOptionalField(input.tafseer, options, 'body'),
    translatorName: resolveOptionalField(input.translatorName, options, 'badge'),
    activeLang: options.activeLang,
    isOverridden: options.activeLang !== globalLang,
  };
}

// ============================================================================
// MODULE 2: Hadith Sanctuary Adapter
// ============================================================================

export interface HadithSourceInput {
  id: string;
  referenceNumber?: string;
  arabicText: string;
  translation: LocalizedRecord<string>;
  chapterTitle?: LocalizedRecord<string> | null;
  bookTitle?: LocalizedRecord<string> | null;
  gradingNote?: LocalizedRecord<string> | null;
}

export interface AdaptedHadith {
  readonly id: string;
  readonly referenceNumber?: string;
  readonly arabicText: LockedArabicField;
  readonly translation: AdaptedTextField;
  readonly chapterTitle: AdaptedTextField | null;
  readonly bookTitle: AdaptedTextField | null;
  readonly gradingNote: AdaptedTextField | null;
  readonly isFallback: boolean;
  readonly fallbackBadge: string | null;
  readonly activeLang: ContentLanguageCode;
  readonly isOverridden: boolean;
}

/**
 * Adapts a Hadith record, locking Arabic Matn/Sanad to `dir: 'rtl'` Arabic typography
 * while resolving translation, chapter, book, and grading metadata in `activeLang`.
 */
export function adaptHadithForLanguage(
  input: HadithSourceInput,
  options: ModuleAdapterOptions
): AdaptedHadith {
  const globalLang = options.globalContentLang ?? options.activeLang;
  const translation = resolveField(input.translation, options, 'body');
  return {
    id: input.id,
    referenceNumber: input.referenceNumber,
    arabicText: lockArabicText(input.arabicText, 'body'),
    translation,
    chapterTitle: resolveOptionalField(input.chapterTitle, options, 'heading'),
    bookTitle: resolveOptionalField(input.bookTitle, options, 'badge'),
    gradingNote: resolveOptionalField(input.gradingNote, options, 'badge'),
    isFallback: translation.isFallback,
    fallbackBadge: translation.fallbackBadge,
    activeLang: options.activeLang,
    isOverridden: options.activeLang !== globalLang,
  };
}

// ============================================================================
// MODULE 3: Masail Lookup Desk Adapter
// ============================================================================

export interface MasailSourceInput {
  id: string;
  fatwaReference?: string;
  questionTitle: LocalizedRecord<string>;
  summary: LocalizedRecord<string>;
  categoryLabel?: LocalizedRecord<string> | null;
  bookEdition?: LocalizedRecord<string> | null;
}

export interface AdaptedMasail {
  readonly id: string;
  readonly fatwaReference?: string;
  readonly questionTitle: AdaptedTextField;
  readonly summary: AdaptedTextField;
  readonly categoryLabel: AdaptedTextField | null;
  readonly bookEdition: AdaptedTextField | null;
  readonly isFallback: boolean;
  readonly fallbackBadge: string | null;
  readonly activeLang: ContentLanguageCode;
  readonly isOverridden: boolean;
}

/**
 * Adapts a Hanafi Masail / Fatwa entry in `activeLang`, cleanly emitting
 * `isFallback: true` and `fallbackBadge: 'اردو'` when a classical Urdu Fatwa has no English edition yet.
 */
export function adaptMasailForLanguage(
  input: MasailSourceInput,
  options: ModuleAdapterOptions
): AdaptedMasail {
  const globalLang = options.globalContentLang ?? options.activeLang;
  const questionTitle = resolveField(input.questionTitle, options, 'heading');
  const summary = resolveField(input.summary, options, 'body');
  const isFallback = questionTitle.isFallback || summary.isFallback;
  const fallbackBadge = questionTitle.fallbackBadge ?? summary.fallbackBadge ?? null;

  return {
    id: input.id,
    fatwaReference: input.fatwaReference,
    questionTitle,
    summary,
    categoryLabel: resolveOptionalField(input.categoryLabel, options, 'badge'),
    bookEdition: resolveOptionalField(input.bookEdition, options, 'badge'),
    isFallback,
    fallbackBadge,
    activeLang: options.activeLang,
    isOverridden: options.activeLang !== globalLang,
  };
}

// ============================================================================
// MODULE 4: Worship Guides, Duas & Ruqyah Adapter
// ============================================================================

export interface WorshipStepSourceInput {
  stepId: string;
  stepNumber?: number;
  duaArabic?: string | null;
  transliteration?: string | null;
  stepTitle: LocalizedRecord<string>;
  stepInstructions: LocalizedRecord<string>;
  duaMeaning?: LocalizedRecord<string> | null;
  videos?: readonly LocalizedVideoCandidate[] | null;
}

export interface AdaptedWorshipStep {
  readonly stepId: string;
  readonly stepNumber?: number;
  readonly duaArabic: LockedArabicField | null;
  readonly stepTitle: AdaptedTextField;
  readonly stepInstructions: AdaptedTextField;
  readonly duaMeaning: AdaptedTextField | null;
  readonly video: ResolvedVideoSelection;
  /** Transliteration is shown for English readers and suppressed for native Urdu script readers. */
  readonly showTransliteration: boolean;
  readonly transliteration: string | null;
  readonly activeLang: ContentLanguageCode;
  readonly isOverridden: boolean;
}

/**
 * Adapts an Ibadah Guide / Dua / Ruqyah step, preserving locked Arabic supplications,
 * picking the active-language Cloudflare R2 video stream, and toggling Latin transliteration.
 */
export function adaptWorshipStepForLanguage(
  input: WorshipStepSourceInput,
  options: ModuleAdapterOptions
): AdaptedWorshipStep {
  const globalLang = options.globalContentLang ?? options.activeLang;
  const showTransliteration = options.activeLang === 'en';
  const cleanTranslit =
    typeof input.transliteration === 'string' && input.transliteration.trim().length > 0
      ? input.transliteration.trim()
      : null;

  const cleanDuaArabic =
    typeof input.duaArabic === 'string' && input.duaArabic.trim().length > 0
      ? lockArabicText(input.duaArabic, 'heading')
      : null;

  return {
    stepId: input.stepId,
    stepNumber: input.stepNumber,
    duaArabic: cleanDuaArabic,
    stepTitle: resolveField(input.stepTitle, options, 'heading'),
    stepInstructions: resolveField(input.stepInstructions, options, 'body'),
    duaMeaning: resolveOptionalField(input.duaMeaning, options, 'body'),
    video: resolveModuleVideo(input.videos, options),
    showTransliteration,
    transliteration: showTransliteration ? cleanTranslit : null,
    activeLang: options.activeLang,
    isOverridden: options.activeLang !== globalLang,
  };
}

// ============================================================================
// MODULE 5: Halal & Boycott Dual-Mode Scanner Adapter
// ============================================================================

export interface ScannerResultSourceInput {
  barcode: string;
  eCodes?: readonly string[];
  verdictLabel: LocalizedRecord<string>;
  fiqhSummary: LocalizedRecord<string>;
  boycottReason?: LocalizedRecord<string> | null;
  alternativesNote?: LocalizedRecord<string> | null;
}

export interface AdaptedScannerECode {
  readonly code: string;
  readonly ltrLocked: true;
  readonly dir: 'ltr';
  readonly script: 'latin_ui';
  readonly typography: TypographyStyleToken;
}

export interface AdaptedScannerResult {
  readonly barcode: LtrLockedToken;
  readonly eCodes: readonly AdaptedScannerECode[];
  readonly verdictLabel: AdaptedTextField;
  readonly fiqhSummary: AdaptedTextField;
  readonly boycottReason: AdaptedTextField | null;
  readonly alternativesNote: AdaptedTextField | null;
  readonly activeLang: ContentLanguageCode;
  readonly isOverridden: boolean;
}

/**
 * Adapts Halal & Boycott scan results while permanently locking barcodes (`729...`) and
 * E-codes (`E471`) to LTR Latin UI tokens (`ltrLocked: true`) and rendering explanations in `activeLang`.
 */
export function adaptScannerResultForLanguage(
  input: ScannerResultSourceInput,
  options: ModuleAdapterOptions
): AdaptedScannerResult {
  const globalLang = options.globalContentLang ?? options.activeLang;
  const controlLatin = getTypographyToken('latin_ui', 'control');
  const badgeLatin = getTypographyToken('latin_ui', 'badge');

  const eCodes: AdaptedScannerECode[] = (input.eCodes ?? []).map((rawCode) => ({
    code: rawCode.trim(),
    ltrLocked: true,
    dir: 'ltr',
    script: 'latin_ui',
    typography: badgeLatin,
  }));

  return {
    barcode: {
      value: input.barcode.trim(),
      ltrLocked: true,
      dir: 'ltr',
      script: 'latin_ui',
      typography: controlLatin,
    },
    eCodes,
    verdictLabel: resolveField(input.verdictLabel, options, 'control'),
    fiqhSummary: resolveField(input.fiqhSummary, options, 'body'),
    boycottReason: resolveOptionalField(input.boycottReason, options, 'body'),
    alternativesNote: resolveOptionalField(input.alternativesNote, options, 'body'),
    activeLang: options.activeLang,
    isOverridden: options.activeLang !== globalLang,
  };
}

// ============================================================================
// MODULE 6: Baby Names Library Adapter
// ============================================================================

export type BabyNameJumpRailMode = 'urdu_alif_yeh' | 'latin_az';

export interface BabyNameSourceInput {
  id: string;
  arabicName: string;
  displayName: LocalizedRecord<string>;
  meaning: LocalizedRecord<string>;
  originLabel?: LocalizedRecord<string> | null;
  tierLabel?: LocalizedRecord<string> | null;
  shortBio?: LocalizedRecord<string> | null;
  ahkamVideos?: readonly LocalizedVideoCandidate[] | null;
}

export interface AdaptedBabyName {
  readonly id: string;
  readonly arabicName: LockedArabicField;
  readonly displayName: AdaptedTextField;
  readonly meaning: AdaptedTextField;
  readonly originLabel: AdaptedTextField | null;
  readonly tierLabel: AdaptedTextField | null;
  readonly shortBio: AdaptedTextField | null;
  readonly ahkamVideo: ResolvedVideoSelection;
  /** Defaults Urdu readers directly to `ا–ی` and English readers directly to `A–Z`. */
  readonly defaultJumpRail: BabyNameJumpRailMode;
  readonly activeLang: ContentLanguageCode;
  readonly isOverridden: boolean;
}

/**
 * Adapts an Islamic Baby Name entry in `activeLang`, locking Arabic orthography to RTL,
 * picking the active-language Ahkam/Aqiqah R2 video, and selecting the default alphabet rail.
 */
export function adaptBabyNameForLanguage(
  input: BabyNameSourceInput,
  options: ModuleAdapterOptions
): AdaptedBabyName {
  const globalLang = options.globalContentLang ?? options.activeLang;
  return {
    id: input.id,
    arabicName: lockArabicText(input.arabicName, 'heading'),
    displayName: resolveField(input.displayName, options, 'heading'),
    meaning: resolveField(input.meaning, options, 'body'),
    originLabel: resolveOptionalField(input.originLabel, options, 'badge'),
    tierLabel: resolveOptionalField(input.tierLabel, options, 'badge'),
    shortBio: resolveOptionalField(input.shortBio, options, 'body'),
    ahkamVideo: resolveModuleVideo(input.ahkamVideos, options),
    defaultJumpRail: options.activeLang === 'ur' ? 'urdu_alif_yeh' : 'latin_az',
    activeLang: options.activeLang,
    isOverridden: options.activeLang !== globalLang,
  };
}
