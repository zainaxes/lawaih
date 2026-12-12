/**
 * Taffarus Tadabbur — Feature #4: Hanafi Name Audit Lock (`hanafiNameAuditLock.ts`)
 *
 * Deterministic Ahl-us-Sunnah wal-Jama'ah (Hanafi) Shariah validation gate for Baby Names:
 *  1. Hard-rejects unprefixed Allah-exclusive names (`Rahman`, `Khaliq`, `Quddus`, `Razzaq`,
 *     `Ahad`, `Samad`, `Qayyum`, `Subhan`, `Malik-ul-Mulk`) as standalone names unless
 *     explicitly prefixed with `Abdul` / `Abdur` / `Abdus` / `Abd al-` / `عبد ال`.
 *  2. Hard-rejects astrology / star-based naming metadata ("sitare ke hisab se", zodiac,
 *     horoscope, lucky star, burj, علمِ نجوم).
 *  3. Hard-rejects denylisted negative-meaning, polytheistic, or non-Islamic names.
 *  4. Enforces non-empty `arabic`, `urdu`, `english`, `phonetic`, `meaning.en`, `meaning.ur`,
 *     `firstLetterEn`, and `firstLetterUr` plus valid taxonomy enums.
 */

import {
  NAME_HISTORICAL_TIERS,
  NAME_ORIGINS,
  NAME_ROLE_TAGS,
  type NameEntry,
  type NamesCorePackV1,
} from '../types/names.types';

export type HanafiNameAuditErrorCode =
  | 'UNPREFIXED_ALLAH_EXCLUSIVE_NAME'
  | 'ASTROLOGY_TAG_REJECTED'
  | 'DENYLISTED_UNISLAMIC_NAME'
  | 'INVALID_SCHEMA';

export class HanafiNameAuditError extends Error {
  public readonly code: HanafiNameAuditErrorCode;
  public readonly entryId: string;
  public readonly field: string;
  public readonly matchedToken?: string;

  constructor(params: {
    code: HanafiNameAuditErrorCode;
    entryId: string;
    field: string;
    message: string;
    matchedToken?: string;
  }) {
    super(
      `[hanafi_name_audit_lock:${params.code}] (${params.entryId}.${params.field}): ${params.message}`
    );
    this.name = 'HanafiNameAuditError';
    this.code = params.code;
    this.entryId = params.entryId;
    this.field = params.field;
    this.matchedToken = params.matchedToken;
  }
}

const VALID_TIERS = new Set<string>(NAME_HISTORICAL_TIERS);
const VALID_ROLES = new Set<string>(NAME_ROLE_TAGS);
const VALID_ORIGINS = new Set<string>(NAME_ORIGINS);

const DIACRITICS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/gu;

function stripArabicDiacritics(raw: string): string {
  return raw
    .normalize('NFKC')
    .replace(DIACRITICS_RE, '')
    .replace(/[أإآٱ]/gu, 'ا')
    .replace(/ی/gu, 'ي')
    .replace(/ک/gu, 'ك')
    .trim();
}

/**
 * Valid servitude prefixes permitting Allah-exclusive attributes in Hanafi Fiqh
 * (e.g., `Abdul Rahman`, `Abdur Rahman`, `Abdus Samad`, `Abd al-Khaliq`, `عبد الرحمن`).
 */
const LATIN_ABD_PREFIX_RE = /^(?:abd(?:ul|ur|us|al|el|u)|abd[\s-]+(?:al|ul|ur|us|el))[\s-]+/i;
const ARABIC_URDU_ABD_PREFIX_RE = /^(?:عبد\s*ال|عبدال|امة\s*ال|امۃ\s*ال)/u;

/**
 * Allah-exclusive attributes strictly forbidden as standalone human names without `Abdul`/`Abdur`/`Abdus`/`عبد ال`.
 */
const ALLAH_EXCLUSIVE_LATIN_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'Rahman', regex: /^(?:(?:al|ar)[\s-]?)?rahm(?:a|aa)n(?:\b|$)/i },
  { label: 'Khaliq', regex: /^(?:(?:al)[\s-]?)?kh(?:a|aa)liq(?:\b|$)/i },
  { label: 'Quddus', regex: /^(?:(?:al)[\s-]?)?qudd(?:u|oo)s(?:\b|$)/i },
  { label: 'Razzaq', regex: /^(?:(?:al|ar)[\s-]?)?razz(?:a|aa)q(?:\b|$)/i },
  { label: 'Ahad', regex: /^(?:(?:al)[\s-]?)?ahad(?:\b|$)/i },
  { label: 'Samad', regex: /^(?:(?:al|as)[\s-]?)?samad(?:\b|$)/i },
  { label: 'Qayyum', regex: /^(?:(?:al)[\s-]?)?qayy(?:u|oo)m(?:\b|$)/i },
  { label: 'Subhan', regex: /^(?:(?:al|as)[\s-]?)?subh(?:a|aa)n(?:\b|$)/i },
  { label: 'Malik-ul-Mulk', regex: /^(?:malik|maalik)[\s-]*(?:ul|al)[\s-]*(?:mulk|amlak)(?:\b|$)/i },
];

const ALLAH_EXCLUSIVE_ARABIC_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'الرحمن / رحمان', regex: /^(?:ال)?رحم(?:ن|ان)(?:\s|$)/u },
  { label: 'الخالق / خالق', regex: /^(?:ال)?خالق(?:\s|$)/u },
  { label: 'القدوس / قدوس', regex: /^(?:ال)?قدوس(?:\s|$)/u },
  { label: 'الرزاق / رزاق', regex: /^(?:ال)?رزاق(?:\s|$)/u },
  { label: 'الاحد / احد', regex: /^(?:ال)?احد(?:\s|$)/u },
  { label: 'الصمد / صمد', regex: /^(?:ال)?صمد(?:\s|$)/u },
  { label: 'القيوم / قیوم', regex: /^(?:ال)?قيوم(?:\s|$)/u },
  { label: 'سبحان', regex: /^سبحان(?:\s|$)/u },
  { label: 'ملک الملک', regex: /^مالك\s*الملك|^ملك\s*الملك|^ملک\s*الملک/u },
];

/**
 * Astrology / star-based naming metadata patterns rejected in Hanafi Fiqh.
 */
const ASTROLOGY_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'Sitare ke hisab se', regex: /\bsitar(?:a|e|on)\s+ke\s+hisab\s+se\b/i },
  { label: 'Astrology / Horoscope / Zodiac', regex: /\b(?:astrolog(?:y|ical)|horoscope|zodiac|lucky\s*star|star\s*sign|birth\s*star|numerolog(?:y|ical)|abjad\s*fortune)\b/i },
  { label: 'Urdu/Arabic astrology tag', regex: /(?:ستارے\s*کے\s*حساب\s*سے|ستاروں\s*کے\s*حساب|علم\s*نجوم|برج\s*کے\s*حساب|طالع\s*نامہ|ستارہ\s*شناسي|ستارہ\s*شناسی)/u },
];

/**
 * Denylisted negative-meaning, tyrannical, shirk-linked, or impermissible names.
 */
const DENYLISTED_NAMES_LATIN_RE =
  /^(?:shaitan|shaytan|iblis|iblees|firawn|firaun|pharaoh|qarun|qaroon|haman|namrud|namrood|nimrod|abu\s*lahab|abu\s*jahl|harb|sanam|taghut|shahanshah|aasi|zalim|zaalim|kafir|mushrik|dajjal)$/i;

const DENYLISTED_NAMES_ARABIC_RE =
  /^(?:شيطان|ابليس|فرعون|قارون|هامان|نمرود|ابو\s*لهب|ابو\s*جهل|صنم|طاغوت|شهنشاه|شہنشاہ|ظالم|دجال)$/u;

function checkUnprefixedAllahExclusive(entry: NameEntry, entryId: string): void {
  const enTrimmed = entry.english.trim();
  const hasLatinAbdPrefix = LATIN_ABD_PREFIX_RE.test(enTrimmed);

  if (!hasLatinAbdPrefix) {
    for (const pattern of ALLAH_EXCLUSIVE_LATIN_PATTERNS) {
      const match = pattern.regex.exec(enTrimmed);
      if (match) {
        throw new HanafiNameAuditError({
          code: 'UNPREFIXED_ALLAH_EXCLUSIVE_NAME',
          entryId,
          field: 'english',
          matchedToken: match[0],
          message: `Allah-exclusive attribute "${pattern.label}" cannot be used standalone; must be prefixed with Abdul/Abdur/Abdus`,
        });
      }
    }
  }

  const arNorm = stripArabicDiacritics(entry.arabic);
  if (!ARABIC_URDU_ABD_PREFIX_RE.test(arNorm)) {
    for (const pattern of ALLAH_EXCLUSIVE_ARABIC_PATTERNS) {
      const match = pattern.regex.exec(arNorm);
      if (match) {
        throw new HanafiNameAuditError({
          code: 'UNPREFIXED_ALLAH_EXCLUSIVE_NAME',
          entryId,
          field: 'arabic',
          matchedToken: match[0],
          message: `Arabic Allah-exclusive attribute "${pattern.label}" requires "عبد ال" prefix`,
        });
      }
    }
  }

  const urNorm = stripArabicDiacritics(entry.urdu);
  if (!ARABIC_URDU_ABD_PREFIX_RE.test(urNorm)) {
    for (const pattern of ALLAH_EXCLUSIVE_ARABIC_PATTERNS) {
      const match = pattern.regex.exec(urNorm);
      if (match) {
        throw new HanafiNameAuditError({
          code: 'UNPREFIXED_ALLAH_EXCLUSIVE_NAME',
          entryId,
          field: 'urdu',
          matchedToken: match[0],
          message: `Urdu Allah-exclusive attribute "${pattern.label}" requires "عبد ال" prefix`,
        });
      }
    }
  }
}

function assertNoAstrologyText(text: string | undefined, entryId: string, field: string): void {
  if (!text) return;
  for (const pattern of ASTROLOGY_PATTERNS) {
    const match = pattern.regex.exec(text);
    if (match) {
      throw new HanafiNameAuditError({
        code: 'ASTROLOGY_TAG_REJECTED',
        entryId,
        field,
        matchedToken: match[0],
        message: `Astrology/star-based naming metadata ("${pattern.label}") is strictly forbidden`,
      });
    }
  }
}

/**
 * Strictly validates a single `NameEntry` against Hanafi naming Fiqh and schema contracts.
 */
export function validateNameEntry(entry: NameEntry): NameEntry {
  const entryId =
    typeof entry?.id === 'string' && entry.id.trim() ? entry.id.trim() : '<unknown_name>';

  if (!entry || typeof entry !== 'object') {
    throw new HanafiNameAuditError({
      code: 'INVALID_SCHEMA',
      entryId,
      field: 'root',
      message: 'NameEntry must be a non-null object',
    });
  }

  if (!entry.id || typeof entry.id !== 'string' || !entry.id.trim()) {
    throw new HanafiNameAuditError({
      code: 'INVALID_SCHEMA',
      entryId,
      field: 'id',
      message: 'NameEntry.id must be a non-empty canonical slug',
    });
  }

  if (entry.gender !== 'boy' && entry.gender !== 'girl') {
    throw new HanafiNameAuditError({
      code: 'INVALID_SCHEMA',
      entryId,
      field: 'gender',
      message: `Invalid gender "${String(entry.gender)}"`,
    });
  }

  const requiredStringFields: Array<['arabic' | 'urdu' | 'english' | 'phonetic' | 'firstLetterEn' | 'firstLetterUr', string]> = [
    ['arabic', entry.arabic],
    ['urdu', entry.urdu],
    ['english', entry.english],
    ['phonetic', entry.phonetic],
    ['firstLetterEn', entry.firstLetterEn],
    ['firstLetterUr', entry.firstLetterUr],
  ];

  for (const [field, value] of requiredStringFields) {
    if (typeof value !== 'string' || !value.trim()) {
      throw new HanafiNameAuditError({
        code: 'INVALID_SCHEMA',
        entryId,
        field,
        message: `NameEntry.${field} must be a non-empty string`,
      });
    }
  }

  if (!/^[A-Z]$/.test(entry.firstLetterEn.trim())) {
    throw new HanafiNameAuditError({
      code: 'INVALID_SCHEMA',
      entryId,
      field: 'firstLetterEn',
      message: `NameEntry.firstLetterEn must be a single uppercase letter A-Z, received "${entry.firstLetterEn}"`,
    });
  }

  if (!entry.meaning || !entry.meaning.en?.trim() || !entry.meaning.ur?.trim()) {
    throw new HanafiNameAuditError({
      code: 'INVALID_SCHEMA',
      entryId,
      field: 'meaning',
      message: 'NameEntry.meaning must contain non-empty en and ur strings',
    });
  }

  if (!VALID_TIERS.has(entry.tier)) {
    throw new HanafiNameAuditError({
      code: 'INVALID_SCHEMA',
      entryId,
      field: 'tier',
      message: `Invalid NameHistoricalTier "${String(entry.tier)}"`,
    });
  }

  if (!VALID_ROLES.has(entry.roleTag)) {
    throw new HanafiNameAuditError({
      code: 'INVALID_SCHEMA',
      entryId,
      field: 'roleTag',
      message: `Invalid NameRoleTag "${String(entry.roleTag)}"`,
    });
  }

  if (!VALID_ORIGINS.has(entry.origin)) {
    throw new HanafiNameAuditError({
      code: 'INVALID_SCHEMA',
      entryId,
      field: 'origin',
      message: `Invalid NameOrigin "${String(entry.origin)}"`,
    });
  }

  // 1. Reject unprefixed Allah-exclusive names
  checkUnprefixedAllahExclusive(entry, entryId);

  // 2. Reject denylisted negative-meaning / non-Islamic / polytheistic names
  const enLower = entry.english.trim().toLowerCase();
  if (DENYLISTED_NAMES_LATIN_RE.test(enLower)) {
    throw new HanafiNameAuditError({
      code: 'DENYLISTED_UNISLAMIC_NAME',
      entryId,
      field: 'english',
      matchedToken: entry.english.trim(),
      message: `Name "${entry.english}" is blocked by the Hanafi denylist`,
    });
  }
  const arNorm = stripArabicDiacritics(entry.arabic);
  if (DENYLISTED_NAMES_ARABIC_RE.test(arNorm)) {
    throw new HanafiNameAuditError({
      code: 'DENYLISTED_UNISLAMIC_NAME',
      entryId,
      field: 'arabic',
      matchedToken: entry.arabic.trim(),
      message: `Arabic name "${entry.arabic}" is blocked by the Hanafi denylist`,
    });
  }

  // 3. Reject astrology / star-based naming metadata across all text fields & tags
  assertNoAstrologyText(entry.english, entryId, 'english');
  assertNoAstrologyText(entry.urdu, entryId, 'urdu');
  assertNoAstrologyText(entry.arabic, entryId, 'arabic');
  assertNoAstrologyText(entry.phonetic, entryId, 'phonetic');
  assertNoAstrologyText(entry.meaning.en, entryId, 'meaning.en');
  assertNoAstrologyText(entry.meaning.ur, entryId, 'meaning.ur');
  assertNoAstrologyText(entry.historicalNote?.en, entryId, 'historicalNote.en');
  assertNoAstrologyText(entry.historicalNote?.ur, entryId, 'historicalNote.ur');
  assertNoAstrologyText(entry.citationLabel, entryId, 'citationLabel');
  if (Array.isArray(entry.metadataTags)) {
    entry.metadataTags.forEach((tag, idx) => {
      assertNoAstrologyText(tag, entryId, `metadataTags[${idx}]`);
    });
  }

  return entry;
}

/**
 * Audits an entire `NamesCorePackV1` payload, guaranteeing zero duplicate IDs
 * and 100% Hanafi Name Audit Lock compliance.
 */
export function validateNamesCorePack(pack: NamesCorePackV1): NamesCorePackV1 {
  if (!pack || typeof pack !== 'object' || !Array.isArray(pack.entries)) {
    throw new HanafiNameAuditError({
      code: 'INVALID_SCHEMA',
      entryId: '<core_pack>',
      field: 'entries',
      message: 'NamesCorePackV1 must contain an entries array',
    });
  }

  const seenIds = new Set<string>();
  for (const entry of pack.entries) {
    validateNameEntry(entry);
    if (seenIds.has(entry.id)) {
      throw new HanafiNameAuditError({
        code: 'INVALID_SCHEMA',
        entryId: entry.id,
        field: 'id',
        message: `Duplicate NameEntry.id "${entry.id}"`,
      });
    }
    seenIds.add(entry.id);
  }

  return pack;
}
