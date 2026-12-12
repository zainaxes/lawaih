/**
 * Taffarus Tadabbur — sunni_grading_lock Deterministic Validator & Sanitizer
 *
 * Strictly enforces Ahl-us-Sunnah wal-Jama'ah (Hanafi) doctrinal integrity,
 * Zero-Duplicate Quranic Text invariants, and valid video timestamp ranges.
 */

import {
  DUA_CATEGORY_IDS,
  DuaCategoryId,
  DuaItem,
  GuideRecord,
  GuideStep,
  GuideVariantKey,
  GuideVariantPayload,
  IbadahPackManifest,
  IbadahPackV1,
  QuranPointer,
  StepRulingType,
  SunniGradingLabel,
  TimeSlotContext,
} from '../types/ibadah.types';

export type SunniValidationErrorCode =
  | 'DENYLISTED_NON_SUNNI_ANNOTATION'
  | 'DUPLICATE_QURANIC_TEXT'
  | 'MISSING_DUA_TEXT_OR_POINTER'
  | 'INVALID_QURAN_POINTER'
  | 'INVALID_TIMESTAMP_CLIP'
  | 'INVALID_SCHEMA'
  | 'INVALID_GUIDE_VARIANT';

export class SunniValidationError extends Error {
  public readonly code: SunniValidationErrorCode;
  public readonly itemId: string;
  public readonly field: string;
  public readonly matchedToken?: string;

  constructor(params: {
    code: SunniValidationErrorCode;
    itemId: string;
    field: string;
    message: string;
    matchedToken?: string;
  }) {
    super(`[sunni_grading_lock:${params.code}] (${params.itemId}.${params.field}): ${params.message}`);
    this.name = 'SunniValidationError';
    this.code = params.code;
    this.itemId = params.itemId;
    this.field = params.field;
    this.matchedToken = params.matchedToken;
  }
}

/**
 * Deterministic denylist patterns catching non-Sunni / Salafi / Albani grader annotations
 * and non-Hanafi Shafi'i-only rulings in English, Roman Urdu, Arabic, and Urdu scripts.
 */
const DENYLIST_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'Albani grader tag', regex: /\b(?:al[\s-]?)?alba+ni\b/i },
  { label: 'Albani Arabic/Urdu tag', regex: /(?:الألباني|الالباني|البانی|ناصر\s*الدین\s*البانی)/u },
  { label: 'Salafi / Wahhabi attribution', regex: /\b(?:salafi|wahhabi|wahabi|ahl[\s-]?e[\s-]?hadith|ghair[\s-]?muqallid)\b/i },
  { label: 'Salafi Arabic/Urdu tag', regex: /(?:سلفی|وہابی|غیر\s*مقلد)/u },
  { label: 'Ibn Baz / Ibn Uthaymeen grader', regex: /\b(?:ibn[\s-]?ba+z|bin[\s-]?ba+z|ibn[\s-]?uthaym(?:ee|i)n|al[\s-]?uthaym(?:ee|i)n)\b/i },
  { label: 'Shafi-only ruling marker', regex: /\bshafi(?:['’]?i)?[\s-]?only\b/i },
  { label: 'Non-Hanafi Rafa Yadain obligation', regex: /\braf['’`]?a[\s-]?yadain\s+(?:is\s+)?(?:wajib|fard|obligatory|mandatory)\b/i },
  { label: 'Non-Hanafi loud Ameen obligation', regex: /\bameen\s+bil[\s-]?jahr\s+(?:is\s+)?(?:wajib|fard|obligatory)\b/i },
  { label: 'Non-Hanafi Fajr Qunoot obligation', regex: /\bqunoot\s+in\s+fajr\s+(?:is\s+)?(?:wajib|fard|sunnah\s+muakkadah)\b/i },
];

const VALID_CATEGORIES = new Set<string>(DUA_CATEGORY_IDS);
const VALID_TIME_CONTEXTS = new Set<TimeSlotContext>([
  'fajr_morning',
  'asr_evening',
  'post_isha_sleep',
  'anytime',
]);
const VALID_GRADINGS = new Set<SunniGradingLabel>([
  'Sahih',
  'Hasan',
  'Quran',
  'Classical_Sunni_Wazifah',
]);
const VALID_RULING_TYPES = new Set<StepRulingType>([
  'fard',
  'wajib',
  'sunnah',
  'mustahab',
  'note',
]);
const VALID_VARIANT_KEYS = new Set<GuideVariantKey>([
  'default',
  'men',
  'women',
  'adult_male',
  'adult_female',
  'minor_boy',
  'minor_girl',
]);

/**
 * Verifies a string contains zero denylisted non-Sunni grader annotations or Shafi'i-only rulings.
 * Throws structured SunniValidationError with exact itemId and field path.
 */
export function assertCleanSunniText(
  text: string | undefined,
  itemId: string,
  field: string
): void {
  if (!text) return;
  for (const entry of DENYLIST_PATTERNS) {
    const match = entry.regex.exec(text);
    if (match) {
      throw new SunniValidationError({
        code: 'DENYLISTED_NON_SUNNI_ANNOTATION',
        itemId,
        field,
        matchedToken: match[0],
        message: `Blocked ${entry.label} ("${match[0]}")`,
      });
    }
  }
}

/**
 * Strips known inline parenthetical grader tags (e.g., "(Sahih - Al-Albani)") when
 * preprocessing external ingestion text. Any remaining denylisted term will still be
 * caught and rejected by assertCleanSunniText().
 */
export function stripGraderParentheticals(raw: string): string {
  return raw
    .replace(/\((?:[^()]*?(?:al[\s-]?albani|albani|salafi|ibn[\s-]?baz|uthaymeen)[^()]*?)\)/gi, '')
    .replace(/\[(?:[^[\]]*?(?:al[\s-]?albani|albani|salafi|ibn[\s-]?baz|uthaymeen)[^[\]]*?)\]/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function validateQuranPointer(
  pointer: QuranPointer,
  itemId: string,
  field: string
): void {
  if (
    !pointer ||
    !Number.isInteger(pointer.surah) ||
    pointer.surah < 1 ||
    pointer.surah > 114
  ) {
    throw new SunniValidationError({
      code: 'INVALID_QURAN_POINTER',
      itemId,
      field: `${field}.surah`,
      message: `Surah must be an integer between 1 and 114, received ${String(pointer?.surah)}`,
    });
  }
  if (!Number.isInteger(pointer.fromAyah) || pointer.fromAyah < 1) {
    throw new SunniValidationError({
      code: 'INVALID_QURAN_POINTER',
      itemId,
      field: `${field}.fromAyah`,
      message: `fromAyah must be an integer >= 1, received ${String(pointer?.fromAyah)}`,
    });
  }
  if (!Number.isInteger(pointer.toAyah) || pointer.toAyah < pointer.fromAyah) {
    throw new SunniValidationError({
      code: 'INVALID_QURAN_POINTER',
      itemId,
      field: `${field}.toAyah`,
      message: `toAyah (${String(pointer?.toAyah)}) must be an integer >= fromAyah (${String(pointer?.fromAyah)})`,
    });
  }
}

/**
 * Strictly validates a single DuaItem against sunni_grading_lock and Zero-Duplicate Quranic rules.
 */
export function validateDuaItem(item: DuaItem): DuaItem {
  const itemId = typeof item?.id === 'string' && item.id.trim() ? item.id.trim() : '<unknown_dua>';

  if (!item || typeof item !== 'object') {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'root',
      message: 'DuaItem must be a non-null object',
    });
  }
  if (!item.id || typeof item.id !== 'string' || !item.id.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'id',
      message: 'DuaItem.id must be a non-empty canonical slug',
    });
  }
  if (!VALID_CATEGORIES.has(item.categoryId as DuaCategoryId)) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'categoryId',
      message: `Unknown DuaCategoryId "${String(item.categoryId)}"`,
    });
  }
  if (!VALID_TIME_CONTEXTS.has(item.timeContext)) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'timeContext',
      message: `Invalid timeContext "${String(item.timeContext)}"`,
    });
  }

  // Non-Negotiable Zero-Duplicate Quranic Text Invariant
  const hasArabic = typeof item.arabic === 'string' && item.arabic.trim().length > 0;
  const hasPointers = Array.isArray(item.quranPointers) && item.quranPointers.length > 0;

  if (hasArabic && hasPointers) {
    throw new SunniValidationError({
      code: 'DUPLICATE_QURANIC_TEXT',
      itemId,
      field: 'arabic',
      message:
        'DuaItem MUST NOT store both arabic and quranPointers (Zero-Duplicate Quranic Text invariant)',
    });
  }
  if (!hasArabic && !hasPointers) {
    throw new SunniValidationError({
      code: 'MISSING_DUA_TEXT_OR_POINTER',
      itemId,
      field: 'arabic',
      message: 'DuaItem must provide either arabic text or non-empty quranPointers',
    });
  }
  if (hasPointers && item.quranPointers) {
    item.quranPointers.forEach((ptr, idx) => {
      validateQuranPointer(ptr, itemId, `quranPointers[${idx}]`);
    });
  }

  if (!item.title?.ur?.trim() || !item.title?.en?.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'title',
      message: 'DuaItem.title must include non-empty ur and en strings',
    });
  }
  if (!item.translation?.ur?.trim() || !item.translation?.en?.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'translation',
      message: 'DuaItem.translation must include non-empty ur and en strings',
    });
  }
  if (!item.citation?.sourceBook?.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'citation.sourceBook',
      message: 'DuaItem.citation.sourceBook is required',
    });
  }
  if (item.citation.grading && !VALID_GRADINGS.has(item.citation.grading)) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'citation.grading',
      message: `Invalid SunniCitation.grading "${String(item.citation.grading)}"`,
    });
  }
  if (!Number.isInteger(item.repetitions) || item.repetitions < 1) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'repetitions',
      message: 'DuaItem.repetitions must be a positive integer',
    });
  }

  // Doctrinal & Grader Denylist Checks across every user-visible & citation field
  assertCleanSunniText(item.title.ur, itemId, 'title.ur');
  assertCleanSunniText(item.title.en, itemId, 'title.en');
  assertCleanSunniText(item.arabic, itemId, 'arabic');
  assertCleanSunniText(item.transliteration, itemId, 'transliteration');
  assertCleanSunniText(item.translation.ur, itemId, 'translation.ur');
  assertCleanSunniText(item.translation.en, itemId, 'translation.en');
  assertCleanSunniText(item.virtueNote?.ur, itemId, 'virtueNote.ur');
  assertCleanSunniText(item.virtueNote?.en, itemId, 'virtueNote.en');
  assertCleanSunniText(item.citation.sourceBook, itemId, 'citation.sourceBook');
  assertCleanSunniText(item.citation.referenceDetail, itemId, 'citation.referenceDetail');
  if (Array.isArray(item.romanUrduKeywords)) {
    item.romanUrduKeywords.forEach((kw, idx) => {
      assertCleanSunniText(kw, itemId, `romanUrduKeywords[${idx}]`);
    });
  }

  return item;
}

function validateGuideStep(
  step: GuideStep,
  guideId: string,
  variantKey: string,
  videoDurationSec: number
): void {
  const prefix = `variants.${variantKey}.steps[${step?.stepNo ?? '?'}]`;

  if (!Number.isInteger(step.stepNo) || step.stepNo < 1) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: guideId,
      field: `${prefix}.stepNo`,
      message: 'GuideStep.stepNo must be a positive integer',
    });
  }
  if (!VALID_RULING_TYPES.has(step.rulingType)) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: guideId,
      field: `${prefix}.rulingType`,
      message: `Invalid StepRulingType "${String(step.rulingType)}"`,
    });
  }
  if (!step.heading?.ur?.trim() || !step.heading?.en?.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: guideId,
      field: `${prefix}.heading`,
      message: 'GuideStep.heading must contain non-empty ur and en strings',
    });
  }
  if (!step.instruction?.ur?.trim() || !step.instruction?.en?.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: guideId,
      field: `${prefix}.instruction`,
      message: 'GuideStep.instruction must contain non-empty ur and en strings',
    });
  }

  // TimestampClip Strict Boundary Invariants
  const clip = step.clip;
  if (
    !clip ||
    typeof clip.startSec !== 'number' ||
    !Number.isFinite(clip.startSec) ||
    clip.startSec < 0
  ) {
    throw new SunniValidationError({
      code: 'INVALID_TIMESTAMP_CLIP',
      itemId: guideId,
      field: `${prefix}.clip.startSec`,
      message: `clip.startSec must be a finite number >= 0, received ${String(clip?.startSec)}`,
    });
  }
  if (
    typeof clip.endSec !== 'number' ||
    !Number.isFinite(clip.endSec) ||
    clip.endSec <= clip.startSec
  ) {
    throw new SunniValidationError({
      code: 'INVALID_TIMESTAMP_CLIP',
      itemId: guideId,
      field: `${prefix}.clip.endSec`,
      message: `clip.endSec (${String(clip?.endSec)}) must be strictly > clip.startSec (${clip.startSec})`,
    });
  }
  if (videoDurationSec > 0 && clip.endSec > videoDurationSec) {
    throw new SunniValidationError({
      code: 'INVALID_TIMESTAMP_CLIP',
      itemId: guideId,
      field: `${prefix}.clip.endSec`,
      message: `clip.endSec (${clip.endSec}) exceeds video.durationSec (${videoDurationSec})`,
    });
  }

  assertCleanSunniText(step.heading.ur, guideId, `${prefix}.heading.ur`);
  assertCleanSunniText(step.heading.en, guideId, `${prefix}.heading.en`);
  assertCleanSunniText(step.instruction.ur, guideId, `${prefix}.instruction.ur`);
  assertCleanSunniText(step.instruction.en, guideId, `${prefix}.instruction.en`);
  assertCleanSunniText(step.arabic, guideId, `${prefix}.arabic`);
  assertCleanSunniText(step.transliteration, guideId, `${prefix}.transliteration`);
  assertCleanSunniText(step.translation?.ur, guideId, `${prefix}.translation.ur`);
  assertCleanSunniText(step.translation?.en, guideId, `${prefix}.translation.en`);
}

/**
 * Strictly validates a GuideRecord, all its variants, video configs, timestamp clips, and Sunni copy.
 */
export function validateGuideRecord(guide: GuideRecord): GuideRecord {
  const guideId =
    typeof guide?.id === 'string' && guide.id.trim() ? guide.id.trim() : '<unknown_guide>';

  if (!guide || typeof guide !== 'object') {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: guideId,
      field: 'root',
      message: 'GuideRecord must be a non-null object',
    });
  }
  if (!guide.title?.ur?.trim() || !guide.title?.en?.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: guideId,
      field: 'title',
      message: 'GuideRecord.title must include non-empty ur and en strings',
    });
  }

  assertCleanSunniText(guide.title.ur, guideId, 'title.ur');
  assertCleanSunniText(guide.title.en, guideId, 'title.en');

  const variantEntries = Object.entries(guide.variants || {}) as Array<
    [string, GuideVariantPayload | undefined]
  >;
  if (variantEntries.length === 0) {
    throw new SunniValidationError({
      code: 'INVALID_GUIDE_VARIANT',
      itemId: guideId,
      field: 'variants',
      message: 'GuideRecord must contain at least one variant payload',
    });
  }

  if (guide.variantType === 'gender') {
    if (!guide.variants.men || !guide.variants.women) {
      throw new SunniValidationError({
        code: 'INVALID_GUIDE_VARIANT',
        itemId: guideId,
        field: 'variants',
        message: 'Gender guide must define both "men" and "women" variants',
      });
    }
  } else if (guide.variantType === 'none') {
    if (!guide.variants.default) {
      throw new SunniValidationError({
        code: 'INVALID_GUIDE_VARIANT',
        itemId: guideId,
        field: 'variants',
        message: 'Standard guide (variantType: "none") must define a "default" variant',
      });
    }
  }

  for (const [vKey, payload] of variantEntries) {
    if (!payload) continue;
    if (!VALID_VARIANT_KEYS.has(vKey as GuideVariantKey)) {
      throw new SunniValidationError({
        code: 'INVALID_GUIDE_VARIANT',
        itemId: guideId,
        field: `variants.${vKey}`,
        message: `Unknown GuideVariantKey "${vKey}"`,
      });
    }
    const r2KeyPattern = /^videos\/[a-z0-9/_-]+\.mp4$/i;
    if (
      !payload.video?.r2Key?.trim() ||
      payload.video.r2Key.includes('..') ||
      !r2KeyPattern.test(payload.video.r2Key.trim())
    ) {
      throw new SunniValidationError({
        code: 'INVALID_SCHEMA',
        itemId: guideId,
        field: `variants.${vKey}.video.r2Key`,
        message: 'GuideVideoConfig.r2Key must be a canonical R2 MP4 key (videos/.../*.mp4)',
      });
    }
    if (
      payload.video.altLanguageVideo &&
      (!payload.video.altLanguageVideo.r2Key?.trim() ||
        payload.video.altLanguageVideo.r2Key.includes('..') ||
        !r2KeyPattern.test(payload.video.altLanguageVideo.r2Key.trim()))
    ) {
      throw new SunniValidationError({
        code: 'INVALID_SCHEMA',
        itemId: guideId,
        field: `variants.${vKey}.video.altLanguageVideo.r2Key`,
        message: 'GuideAltVideoConfig.r2Key must be a canonical R2 MP4 key (videos/.../*.mp4)',
      });
    }
    if (typeof payload.video.durationSec !== 'number' || payload.video.durationSec < 0) {
      throw new SunniValidationError({
        code: 'INVALID_SCHEMA',
        itemId: guideId,
        field: `variants.${vKey}.video.durationSec`,
        message: 'GuideVideoConfig.durationSec must be a number >= 0',
      });
    }
    assertCleanSunniText(payload.video.scholar, guideId, `variants.${vKey}.video.scholar`);
    assertCleanSunniText(payload.video.channel, guideId, `variants.${vKey}.video.channel`);

    if (!Array.isArray(payload.steps) || payload.steps.length === 0) {
      throw new SunniValidationError({
        code: 'INVALID_SCHEMA',
        itemId: guideId,
        field: `variants.${vKey}.steps`,
        message: 'Guide variant must contain at least one step',
      });
    }
    for (const step of payload.steps) {
      validateGuideStep(step, guideId, vKey, payload.video.durationSec);
    }
  }

  if (Array.isArray(guide.quickMatrix)) {
    guide.quickMatrix.forEach((row, idx) => {
      assertCleanSunniText(row.condition?.ur, guideId, `quickMatrix[${idx}].condition.ur`);
      assertCleanSunniText(row.condition?.en, guideId, `quickMatrix[${idx}].condition.en`);
      assertCleanSunniText(row.ruling?.ur, guideId, `quickMatrix[${idx}].ruling.ur`);
      assertCleanSunniText(row.ruling?.en, guideId, `quickMatrix[${idx}].ruling.en`);
    });
  }

  return guide;
}

/**
 * Validates an entire IbadahPackV1 payload before writing to IndexedDB.
 * Guarantees unique IDs, valid schema, Zero-Duplicate Quranic text, valid clips, and Sunni lock.
 */
export function validateIbadahPack(pack: IbadahPackV1): IbadahPackV1 {
  if (!pack || typeof pack !== 'object') {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: '<pack>',
      field: 'root',
      message: 'IbadahPackV1 must be a non-null object',
    });
  }
  if (typeof pack.version !== 'string' || !pack.version.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: '<pack>',
      field: 'version',
      message: 'IbadahPackV1.version must be a non-empty SemVer string',
    });
  }
  if (!Array.isArray(pack.duas)) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: '<pack>',
      field: 'duas',
      message: 'IbadahPackV1.duas must be an array',
    });
  }
  if (!Array.isArray(pack.guides)) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId: '<pack>',
      field: 'guides',
      message: 'IbadahPackV1.guides must be an array',
    });
  }

  const seenDuaIds = new Set<string>();
  for (const dua of pack.duas) {
    validateDuaItem(dua);
    if (seenDuaIds.has(dua.id)) {
      throw new SunniValidationError({
        code: 'INVALID_SCHEMA',
        itemId: dua.id,
        field: 'id',
        message: `Duplicate DuaItem.id "${dua.id}"`,
      });
    }
    seenDuaIds.add(dua.id);
  }

  const seenGuideIds = new Set<string>();
  for (const guide of pack.guides) {
    validateGuideRecord(guide);
    if (seenGuideIds.has(guide.id)) {
      throw new SunniValidationError({
        code: 'INVALID_SCHEMA',
        itemId: guide.id,
        field: 'id',
        message: `Duplicate GuideRecord.id "${guide.id}"`,
      });
    }
    seenGuideIds.add(guide.id);
  }

  return pack;
}

/** Validates an R2 IbadahPackManifest before triggering remote download. */
export function validateIbadahPackManifest(manifest: IbadahPackManifest): IbadahPackManifest {
  const itemId = '<manifest>';
  if (!manifest || typeof manifest !== 'object') {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'root',
      message: 'Manifest must be a non-null object',
    });
  }
  if (!manifest.packVersion?.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'packVersion',
      message: 'Manifest.packVersion is required',
    });
  }
  if (!/^[a-f0-9]{64}$/i.test(manifest.sha256 || '')) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'sha256',
      message: 'Manifest.sha256 must be a 64-character hex SHA-256 digest',
    });
  }
  if (!manifest.r2PackUrl?.trim()) {
    throw new SunniValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'r2PackUrl',
      message: 'Manifest.r2PackUrl is required',
    });
  }
  return manifest;
}
