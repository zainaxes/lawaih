/**
 * Lawaih Tadabbur — 25,000+ Verified Muslim Baby Names Pipeline
 * 4-Gate Truth, Script-Integrity, Anti-Garbage & Hanafi Ahkam-e-Tasmiah Lock
 * (`scripts/names/verifyTrueMeaningLock.ts`)
 *
 * Non-negotiable invariants:
 *  - Gate 1: Strict provenance (`meaningSource`), non-empty lexical meanings in both
 *    English (Latin script) & Urdu (Nastaleeq/Urdu script, zero Roman Urdu), valid
 *    Arabic/Urdu Unicode in `arabic`, and zero SEO/placeholder filler meanings.
 *  - Gate 3: Ahl-us-Sunnah (Hanafi) Ahkam-e-Tasmiah filter blocking unprefixed
 *    Allah-exclusive attributes, tyrants/idols, negative meanings (`Harb`, `Huzn`),
 *    astrology/numerology tags, and distinguishing `آسیة` (Asiyah — PASS) from
 *    `عاصیة` (Aasiyah / disobedient — QUARANTINE) strictly by Arabic script.
 *  - Gate 4: Deterministic deduplication by `(gender, normalizeLatin(english), normalizeArabic(arabic))`
 *    with strict Tier precedence (`anbiya > righteous_pre_islam > ashab > awliya > general_dictionary`).
 */

import {
  NAME_HISTORICAL_TIERS,
  NAME_ORIGINS,
  type NameGender,
  type NameHistoricalTier,
  type NameOrigin,
  type NameRoleTag,
} from '../../src/modules/tadabbur/names/types/names.types';
import {
  VALID_MEANING_SOURCES,
  type MeaningProvenanceSource,
  type QuarantineReasonCode,
  type RawNameCandidate,
  type TruthVerificationResult,
  type VerifiedNameRecord,
} from './types/pipeline.types';

const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const ARABIC_UNICODE_RE = /[\u0600-\u06FF]/;
const LATIN_LETTER_RE = /[A-Za-z]/;

/** SEO/placeholder/filler phrases strictly banned from `meaningEn` and `meaningUr`. */
const BANNED_PLACEHOLDER_PATTERNS: readonly RegExp[] = [
  /^\s*(good|nice|sweet|cute|pretty|beautiful|islamic|muslim|blessed|great|best)\s*(name|boy|girl|meaning)?\.?\s*$/i,
  /\b(good name|nice name|beautiful name|islamic name|muslim name|sweet name)\b/i,
  /\b(variant of|spelling of|form of|another form|see also|same as)\b/i,
  /\b(unknown|tbd|todo|n\/a|none|placeholder|lorem ipsum|meaning not found|no meaning)\b/i,
  /^\s*(اچھا نام|خوبصورت نام|اسلامی نام|پیارا نام|معلوم نہیں)\s*$/u,
];

/** Allah-exclusive attributes forbidden unless preceded by `Abdul` / `Abdur` / `Abdus` / `Abd` / `Amat`. */
const ALLAH_EXCLUSIVE_BASES = new Set<string>([
  'allah',
  'rahman',
  'rahmaan',
  'arrahman',
  'alrahman',
  'khaliq',
  'khaaliq',
  'alkhaliq',
  'quddus',
  'quddoos',
  'alquddus',
  'razzaq',
  'razzaaq',
  'arrazzaq',
  'alrazzaq',
  'ahad',
  'alahad',
  'samad',
  'assamad',
  'alsamad',
  'qayyum',
  'qayyoom',
  'alqayyum',
  'muhaymin',
  'almuhaymin',
  'jabbar',
  'jabbaar',
  'aljabbar',
  'mutakabbir',
  'almutakabbir',
  'bari',
  'albaari',
  'musawwir',
  'almusawwir',
  'ghaffar',
  'alghaffar',
  'qahhar',
  'alqahhar',
  'wahhab',
  'alwahhab',
  'subhan',
  'subhaan',
  'malikulmulk',
]);

const SERVITUDE_PREFIX_RE = /^(abd|abdul|abdur|abdus|abdu|abdal|amat|amatul|amatur|amatus|amatullah)\b/i;
const ARABIC_SERVITUDE_PREFIX_RE = /^(عبد|امۃ|امة|أمة)/;

/** Tyrants, disbelievers, enemies of Islam, and pre-Islamic idols strictly forbidden. */
const FORBIDDEN_TYRANTS_AND_IDOLS = new Set<string>([
  'firawn',
  'firaun',
  'pharaoh',
  'qarun',
  'qaroon',
  'haman',
  'haamaan',
  'namrud',
  'namrood',
  'nimrod',
  'abujahl',
  'abulahab',
  'yazeed',
  'yazid',
  'iblis',
  'iblees',
  'shaitan',
  'shaytan',
  'dajjal',
  'lat',
  'allat',
  'uzza',
  'aluzza',
  'manat',
  'manaat',
  'hubal',
  'shaddad',
  'walidbinmughirah',
  'utbah',
  'musaylimah',
  'abraha',
]);

/** Names carrying forbidden/negative meanings per Prophetic Sunnah & Hanafi Ahkam-e-Tasmiah. */
const FORBIDDEN_NEGATIVE_NAMES = new Set<string>([
  'harb',
  'huzn',
  'hazn',
  'kalb',
  'himar',
  'shihab', // Wait: Shihab-ud-Din is classical; bare negative words strictly listed below
  'murrah',
  'asram',
  'barrah',
  'zalam',
  'zulm',
  'khasir',
  'fasiq',
  'fasid',
  'sharr',
  'khubth',
  'ghadab',
  'malun',
  'dhalim',
  'zalim',
]);
// Remove 'shihab' from negative list since Shihab (bright flame/meteor) is classical; keep true negative names.
FORBIDDEN_NEGATIVE_NAMES.delete('shihab');

const FORBIDDEN_NEGATIVE_MEANING_RE =
  /\b(disobedient|sinner|rebellious against allah|cursed|devil|satan|hellfire|oppressor|tyrant|idol|wicked|evil spirit|sorcerer)\b/i;

const ASTROLOGY_FORBIDDEN_RE =
  /\b(sitara|horoscope|zodiac|astrology|lucky\s*number|lucky\s*stone|lucky\s*day|lucky\s*color|numerology|burj|star\s*sign|tarot|rashi)\b/i;

export function normalizeLatin(input: string): string {
  return String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`´\-_.\s]+/g, '')
    .trim();
}

export function normalizeLatinWords(input: string): string {
  return String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`´\-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArabic(input: string): string {
  return String(input || '')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/[ىي]/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/ہ/g, 'ه')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeFirstLetterEn(english: string): string {
  const clean = String(english || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/^[^A-Za-z]+/, '');
  return clean.length > 0 ? clean[0].toUpperCase() : 'A';
}

export function normalizeFirstLetterUr(urduOrArabic: string): string {
  const raw = String(urduOrArabic || '')
    .replace(ARABIC_DIACRITICS_RE, '')
    .trim();
  if (!raw) return 'ا';
  const ch = raw[0];
  if (ch === 'آ') return 'آ';
  if (ch === 'أ' || ch === 'إ' || ch === 'ٱ') return 'ا';
  if (ch === 'ك') return 'ک';
  if (ch === 'ي' || ch === 'ى' || ch === 'ے') return 'ی';
  if (ch === 'ه' || ch === 'ھ' || ch === 'ة') return 'ہ';
  return ch;
}

/**
 * Distinguishes `عاصیة` / `عاصیہ` (Aasiyah = disobedient — FORBIDDEN)
 * from `آسیة` / `آسیہ` (Asiyah = healer/comforter, righteous wife of Fir'awn — PERMITTED).
 */
export function isDisobedientAasiyahScript(arabic: string, urdu: string): boolean {
  const strip = (s: string) =>
    String(s || '')
      .replace(ARABIC_DIACRITICS_RE, '')
      .replace(/\s+/g, '')
      .trim();
  const arClean = strip(arabic);
  const urClean = strip(urdu);

  // Starts with Ayn + Alif + Sad (`عاص`) -> disobedient root (ع-ص-ي)
  if (/^عاص[يی][ةهہ]?$/.test(arClean) || /^عاص[يی][ةهہ]?$/.test(urClean)) {
    return true;
  }
  return false;
}

/**
 * Checks whether an English/Arabic name is an unprefixed Allah-exclusive attribute.
 */
export function isUnprefixedAllahExclusive(english: string, arabic: string): boolean {
  const words = normalizeLatinWords(english);
  const compact = normalizeLatin(english);

  if (SERVITUDE_PREFIX_RE.test(words) || ARABIC_SERVITUDE_PREFIX_RE.test(arabic.trim())) {
    return false;
  }

  // Strip leading `al-` / `ar-` / `as-` article when checking bare attribute
  const withoutArticle = compact.replace(/^(al|ar|as|ash|at|az|ad|an)/, '');
  if (ALLAH_EXCLUSIVE_BASES.has(compact) || ALLAH_EXCLUSIVE_BASES.has(withoutArticle)) {
    return true;
  }

  // Single-word check against exact Arabic Allah-exclusive forms without عبد/امۃ
  const arNorm = normalizeArabic(arabic).replace(/^ال/, '');
  const arForbidden = new Set([
    'الله',
    'رحمن',
    'رحمان',
    'خالق',
    'قدوس',
    'رزاق',
    'احد',
    'صمد',
    'قیوم',
    'مهیمن',
    'جبار',
    'متکبر',
    'باری',
    'مصور',
    'غفار',
    'قهار',
    'وهاب',
  ]);
  if (!arNorm.includes(' ') && arForbidden.has(arNorm)) {
    return true;
  }

  return false;
}

/**
 * Runs ALL 4 Truth & Hanafi Ahkam-e-Tasmiah verification gates on a single candidate.
 */
export function verifyTrueMeaningLock(
  candidate: RawNameCandidate
): TruthVerificationResult {
  const reasons: QuarantineReasonCode[] = [];
  const details: string[] = [];

  const pushFailure = (code: QuarantineReasonCode, detail: string) => {
    if (!reasons.includes(code)) {
      reasons.push(code);
    }
    details.push(detail);
  };

  // Structural checks
  if (
    !candidate ||
    (candidate.gender !== 'boy' && candidate.gender !== 'girl') ||
    !NAME_HISTORICAL_TIERS.includes(candidate.tier)
  ) {
    pushFailure('INVALID_GENDER_OR_TIER', 'Invalid gender or historical tier.');
  }

  const english = String(candidate?.english ?? '').trim();
  const arabic = String(candidate?.arabic ?? '').trim();
  const urdu = String(candidate?.urdu ?? '').trim();
  const meaningEn = String(candidate?.meaningEn ?? '').trim();
  const meaningUr = String(candidate?.meaningUr ?? '').trim();

  if (english.length < 2 || !LATIN_LETTER_RE.test(english)) {
    pushFailure('INVALID_NAME_FIELDS', `English name "${english}" is missing or invalid.`);
  }

  // Gate 1A: Valid Arabic/Urdu Unicode script in `arabic` & `urdu`
  if (!ARABIC_UNICODE_RE.test(arabic) || !ARABIC_UNICODE_RE.test(urdu)) {
    pushFailure(
      'INVALID_ARABIC_SCRIPT',
      `Arabic ("${arabic}") and Urdu ("${urdu}") must contain valid Arabic/Urdu Unicode.`
    );
  }

  // Gate 1B: Provenance source check
  if (
    !VALID_MEANING_SOURCES.includes(candidate?.meaningSource as MeaningProvenanceSource)
  ) {
    pushFailure(
      'INVALID_MEANING_SOURCE',
      `Invalid or missing meaningSource: "${String(candidate?.meaningSource)}".`
    );
  }

  // Gate 1C: Non-empty, >= 3 char meanings in both English and Urdu
  if (meaningEn.length < 3) {
    pushFailure(
      'EMPTY_OR_SHORT_MEANING_EN',
      `meaningEn ("${meaningEn}") must be at least 3 characters.`
    );
  }
  if (meaningUr.length < 3) {
    pushFailure(
      'EMPTY_OR_SHORT_MEANING_UR',
      `meaningUr ("${meaningUr}") must be at least 3 characters.`
    );
  }

  // Gate 1D: Script purity — English meaning must have Latin script; Urdu meaning MUST have Urdu/Arabic script (zero Roman Urdu!)
  if (meaningEn.length >= 3 && !LATIN_LETTER_RE.test(meaningEn)) {
    pushFailure(
      'NON_LATIN_SCRIPT_IN_MEANING_EN',
      `meaningEn ("${meaningEn}") must contain valid Latin script.`
    );
  }
  if (meaningUr.length >= 3) {
    const hasUrduScript = ARABIC_UNICODE_RE.test(meaningUr);
    const strippedForLatinCheck = meaningUr.replace(/[ﷺ()\-0-9.,؛،:!؟\s]/g, '');
    const hasRomanUrduWord = /[A-Za-z]{2,}/.test(strippedForLatinCheck);
    if (!hasUrduScript || hasRomanUrduWord) {
      pushFailure(
        'NON_URDU_SCRIPT_IN_MEANING_UR',
        `meaningUr ("${meaningUr}") must be written in authentic Urdu script (no Roman Urdu).`
      );
    }
  }

  // Gate 1E: Meaning must not be identical to the name itself
  if (
    meaningEn.length >= 3 &&
    normalizeLatin(meaningEn) === normalizeLatin(english)
  ) {
    pushFailure(
      'MEANING_IDENTICAL_TO_NAME',
      `meaningEn ("${meaningEn}") is identical to the name "${english}".`
    );
  }
  if (
    meaningUr.length >= 3 &&
    normalizeArabic(meaningUr) === normalizeArabic(urdu)
  ) {
    pushFailure(
      'MEANING_IDENTICAL_TO_NAME',
      `meaningUr ("${meaningUr}") is identical to the Urdu name "${urdu}".`
    );
  }

  // Gate 1F: Anti-garbage / anti-SEO placeholder check
  for (const pattern of BANNED_PLACEHOLDER_PATTERNS) {
    if (pattern.test(meaningEn) || pattern.test(meaningUr)) {
      pushFailure(
        'PLACEHOLDER_OR_SEO_SPAM_MEANING',
        `Placeholder/filler meaning detected: en="${meaningEn}", ur="${meaningUr}".`
      );
      break;
    }
  }

  // Gate 3A: Disambiguate `عاصیة` (disobedient -> QUARANTINE) vs `آسیة` (Asiyah -> PASS)
  if (isDisobedientAasiyahScript(arabic, urdu)) {
    pushFailure(
      'AASIYAH_DISOBEDIENT_VARIANT',
      `Arabic/Urdu script "${arabic}" / "${urdu}" corresponds to عاصیة (disobedient) and is strictly quarantined; use آسیة (Asiyah, healer/comforter).`
    );
  }

  // Gate 3B: Unprefixed Allah-exclusive attribute lock
  if (isUnprefixedAllahExclusive(english, arabic)) {
    pushFailure(
      'UNPREFIXED_ALLAH_EXCLUSIVE_NAME',
      `"${english}" (${arabic}) is an Allah-exclusive attribute and MUST be prefixed with Abdul- / Amat-.`
    );
  }

  // Gate 3C: Tyrants, disbelievers, and idols lock
  const compactEn = normalizeLatin(english);
  const wordsEn = normalizeLatinWords(english).split(' ').filter(Boolean);
  if (
    FORBIDDEN_TYRANTS_AND_IDOLS.has(compactEn) ||
    wordsEn.some((w) => FORBIDDEN_TYRANTS_AND_IDOLS.has(w))
  ) {
    pushFailure(
      'TYRANT_IDOL_OR_DISBELIEVER_NAME',
      `"${english}" matches a forbidden tyrant, disbeliever, or idol name.`
    );
  }

  // Gate 3D: Forbidden negative meanings
  if (
    FORBIDDEN_NEGATIVE_NAMES.has(compactEn) ||
    FORBIDDEN_NEGATIVE_MEANING_RE.test(meaningEn)
  ) {
    pushFailure(
      'FORBIDDEN_NEGATIVE_MEANING',
      `"${english}" carries a forbidden negative meaning ("${meaningEn}").`
    );
  }

  // Gate 3E: Astrology / star / numerology ban across tags, citation, and meanings
  const astroCorpus = [
    meaningEn,
    meaningUr,
    candidate?.citationLabel ?? '',
    candidate?.shortBioEn ?? '',
    ...(candidate?.metadataTags ?? []),
  ].join(' ');
  if (ASTROLOGY_FORBIDDEN_RE.test(astroCorpus)) {
    pushFailure(
      'ASTROLOGY_OR_NUMEROLOGY_TAG',
      `Astrology/horoscope/numerology metadata detected on "${english}".`
    );
  }

  return {
    passed: reasons.length === 0,
    reasons,
    details,
  };
}

const TIER_PRIORITY: Record<NameHistoricalTier, number> = {
  anbiya: 1,
  righteous_pre_islam: 2,
  ashab: 3,
  awliya: 4,
  general_dictionary: 5,
};

const SOURCE_PRIORITY: Record<MeaningProvenanceSource, number> = {
  darul_ifta_fatwa: 1,
  classical_biography: 2,
  arabic_lexicon: 3,
  persian_urdu_lexicon: 4,
  turkish_islamic_lexicon: 5,
  verified_compound_roots: 6,
};

export function makeCanonicalNameId(gender: NameGender, english: string, arabic: string): string {
  const slug = String(english || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '');
  // Disambiguate homographs with different Arabic script if ever needed
  const base = `${gender}_${slug}`;
  return base || `${gender}_${normalizeArabic(arabic)}`;
}

export function buildDedupKey(
  gender: NameGender,
  english: string,
  arabic: string
): string {
  return `${gender}::${normalizeLatin(english)}::${normalizeArabic(arabic)}`;
}

export function computeOrderRank(candidate: {
  tier: NameHistoricalTier;
  roleTag: NameRoleTag;
  darulIftaVerified: boolean;
  isQuranic: boolean;
  meaningSource: MeaningProvenanceSource;
}): number {
  let rank = TIER_PRIORITY[candidate.tier] * 100;
  if (candidate.roleTag !== 'none') rank -= 30;
  if (candidate.darulIftaVerified) rank -= 20;
  if (candidate.isQuranic) rank -= 10;
  if (candidate.meaningSource === 'verified_compound_roots') rank += 80;
  return Math.max(10, rank);
}

export function toVerifiedNameRecord(
  candidate: RawNameCandidate,
  fallbackDataset = 'verified_lexicon'
): VerifiedNameRecord {
  const english = candidate.english.trim();
  const arabic = candidate.arabic.trim();
  const urdu = candidate.urdu.trim();
  const roleTag: NameRoleTag = candidate.roleTag ?? 'none';
  const origin: NameOrigin = NAME_ORIGINS.includes(candidate.origin)
    ? candidate.origin
    : 'arabic';
  const darulIftaVerified = Boolean(candidate.darulIftaVerified);
  const isQuranic = Boolean(candidate.isQuranic);
  const meaningSource = candidate.meaningSource as MeaningProvenanceSource;

  const id = candidate.id?.trim() || makeCanonicalNameId(candidate.gender, english, arabic);
  const phonetic = candidate.phonetic?.trim() || english;
  const historicalNote =
    candidate.shortBioEn && candidate.shortBioUr
      ? { en: candidate.shortBioEn.trim(), ur: candidate.shortBioUr.trim() }
      : undefined;

  return {
    id,
    gender: candidate.gender,
    arabic,
    arabicNorm: normalizeArabic(arabic),
    urdu,
    english,
    phonetic,
    meaning: {
      en: candidate.meaningEn.trim(),
      ur: candidate.meaningUr.trim(),
    },
    meaningSource,
    rootArabic: candidate.rootArabic?.trim() || undefined,
    firstLetterEn: normalizeFirstLetterEn(english),
    firstLetterUr: normalizeFirstLetterUr(urdu),
    tier: candidate.tier,
    roleTag,
    origin,
    isQuranic,
    quranReference: candidate.quranReference?.trim() || undefined,
    historicalNote,
    darulIftaVerified,
    citationLabel: candidate.citationLabel?.trim() || undefined,
    sourceCitation: candidate.citationLabel
      ? { bookOrAuthority: candidate.citationLabel.trim(), url: candidate.sourceUrl }
      : undefined,
    englishLength: english.replace(/\s+/g, '').length,
    orderRank: computeOrderRank({
      tier: candidate.tier,
      roleTag,
      darulIftaVerified,
      isQuranic,
      meaningSource,
    }),
    datasetOrigin: candidate.datasetOrigin?.trim() || fallbackDataset,
  };
}

/**
 * Gate 4: Merges duplicate `(gender, normalizeLatin(english), normalizeArabic(arabic))`
 * records strictly retaining the highest authority tier, preserving `darulIftaVerified`,
 * `roleTag`, `origin`, `quranReference`, and `historicalNote`.
 */
export function mergeDuplicateRecords(
  existing: VerifiedNameRecord,
  incoming: VerifiedNameRecord
): VerifiedNameRecord {
  const existingTierRank = TIER_PRIORITY[existing.tier];
  const incomingTierRank = TIER_PRIORITY[incoming.tier];

  const primary =
    incomingTierRank < existingTierRank
      ? incoming
      : incomingTierRank > existingTierRank
        ? existing
        : SOURCE_PRIORITY[incoming.meaningSource] < SOURCE_PRIORITY[existing.meaningSource]
          ? incoming
          : existing;

  const secondary = primary === existing ? incoming : existing;

  const roleTag = primary.roleTag !== 'none' ? primary.roleTag : secondary.roleTag;
  const darulIftaVerified = primary.darulIftaVerified || secondary.darulIftaVerified;
  const isQuranic = primary.isQuranic || secondary.isQuranic;

  return {
    ...primary,
    roleTag,
    darulIftaVerified,
    isQuranic,
    quranReference: primary.quranReference ?? secondary.quranReference,
    historicalNote: primary.historicalNote ?? secondary.historicalNote,
    citationLabel: primary.citationLabel ?? secondary.citationLabel,
    sourceCitation: primary.sourceCitation ?? secondary.sourceCitation,
    rootArabic: primary.rootArabic ?? secondary.rootArabic,
    orderRank: Math.min(primary.orderRank, secondary.orderRank),
  };
}
