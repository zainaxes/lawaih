/**
 * Taffarus Tadabbur — Feature #3: Hanafi Halal Doctrinal & Schema Validator (`hanafi_halal_lock`)
 *
 * Strictly enforces:
 * 1. Ahl-us-Sunnah wal-Jama'ah (Hanafi) doctrinal integrity (blocks non-Sunni / Salafi / Albani
 *    attributions and blocks unsafe relaxed rulings such as claiming porcine gelatin is Halal
 *    via Istihala or marking E120 Carmine / Khamr as Halal).
 * 2. Strict E-code & INS code normalization invariants and zero duplicate canonical IDs or E-codes.
 * 3. Bilingual (Urdu + English) requirement across every ruling, name, and certifier policy.
 */

import {
  AdditiveRecord,
  CertifierTrustTier,
  HALAL_STATUSES,
  HalalCertifierRecord,
  HalalPackManifest,
  HalalPackV1,
  HalalStatus,
  INGREDIENT_CATEGORIES,
  IngredientCategory,
} from '../types/halal.types';

export type HanafiHalalValidationErrorCode =
  | 'DENYLISTED_NON_SUNNI_OR_RELAXED_RULING'
  | 'INVALID_ECODE_FORMAT'
  | 'DUPLICATE_ID'
  | 'DUPLICATE_ECODE'
  | 'DOCTRINAL_STATUS_VIOLATION'
  | 'INVALID_SCHEMA';

export class HanafiHalalValidationError extends Error {
  public readonly code: HanafiHalalValidationErrorCode;
  public readonly itemId: string;
  public readonly field: string;
  public readonly matchedToken?: string;

  constructor(params: {
    code: HanafiHalalValidationErrorCode;
    itemId: string;
    field: string;
    message: string;
    matchedToken?: string;
  }) {
    super(`[hanafi_halal_lock:${params.code}] (${params.itemId}.${params.field}): ${params.message}`);
    this.name = 'HanafiHalalValidationError';
    this.code = params.code;
    this.itemId = params.itemId;
    this.field = params.field;
    this.matchedToken = params.matchedToken;
  }
}

const VALID_STATUSES = new Set<HalalStatus>(HALAL_STATUSES);
const VALID_CATEGORIES = new Set<IngredientCategory>(INGREDIENT_CATEGORIES);
const VALID_TRUST_TIERS = new Set<CertifierTrustTier>([
  'hanafi_strict_hand_slaughter',
  'trusted_halal_verify_stunning',
  'caution_verify_stunning_mechanical',
]);

const ECODE_FORMAT_REGEX = /^E\d{3,4}[a-z]?$/;
const INSCODE_FORMAT_REGEX = /^\d{3,4}[a-z]?$/;

/**
 * Blocks non-Sunni / Salafi / Albani grader attributions AND unsafe non-Hanafi
 * permissive food-fiqh statements (e.g., claiming porcine gelatin is halal via istihala).
 */
const DENYLIST_PATTERNS: ReadonlyArray<{ label: string; regex: RegExp }> = [
  { label: 'Albani attribution', regex: /\b(?:al[\s-]?)?alba+ni\b/i },
  { label: 'Albani Arabic/Urdu tag', regex: /(?:الألباني|الالباني|البانی)/u },
  { label: 'Salafi / Wahhabi attribution', regex: /\b(?:salafi|wahhabi|wahabi|ahl[\s-]?e[\s-]?hadith|ghair[\s-]?muqallid)\b/i },
  { label: 'Salafi Arabic/Urdu tag', regex: /(?:سلفی|وہابی|غیر\s*مقلد)/u },
  { label: 'Ibn Baz / Ibn Uthaymeen attribution', regex: /\b(?:ibn[\s-]?ba+z|bin[\s-]?ba+z|ibn[\s-]?uthaym(?:ee|i)n|al[\s-]?uthaym(?:ee|i)n)\b/i },
  {
    label: 'Non-Hanafi permissive pork gelatin claim',
    regex: /\b(?:pork|porcine)\s+gelat(?:in|ine)\s+is\s+(?:halal|permissible|lawful)\b/i,
  },
  {
    label: 'Non-Hanafi permissive E120 carmine claim',
    regex: /\b(?:e[\s-]?120|carmine|cochineal)\s+is\s+(?:halal|permissible)\b/i,
  },
];

/**
 * E-codes that are strictly Haram in verified Hanafi Fiqh and must NEVER be
 * downgraded to `halal` or allow plant-qualifier auto-upgrade.
 */
const STRICTLY_HARAM_ECODES = new Set<string>(['E120', 'E542']);

export function assertCleanHanafiHalalText(
  text: string | undefined,
  itemId: string,
  field: string
): void {
  if (!text) return;
  for (const rule of DENYLIST_PATTERNS) {
    const match = rule.regex.exec(text);
    if (match) {
      throw new HanafiHalalValidationError({
        code: 'DENYLISTED_NON_SUNNI_OR_RELAXED_RULING',
        itemId,
        field,
        matchedToken: match[0],
        message: `Blocked ${rule.label} ("${match[0]}")`,
      });
    }
  }
}

export function normalizeECode(raw: string): string {
  const cleaned = raw.trim().replace(/^ins[\s-]*/i, 'E').replace(/^e[\s-]*/i, 'E');
  const match = /^E(\d{3,4})([a-z])?$/i.exec(cleaned);
  if (!match) return raw.trim();
  return `E${match[1]}${match[2] ? match[2].toLowerCase() : ''}`;
}

export function validateAdditiveRecord(record: AdditiveRecord): AdditiveRecord {
  const itemId =
    typeof record?.id === 'string' && record.id.trim() ? record.id.trim() : '<unknown_additive>';

  if (!record || typeof record !== 'object') {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'root',
      message: 'AdditiveRecord must be a non-null object',
    });
  }
  if (!record.id || typeof record.id !== 'string' || !record.id.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'id',
      message: 'AdditiveRecord.id must be a non-empty canonical slug',
    });
  }

  if (record.eCode !== null) {
    if (typeof record.eCode !== 'string' || !ECODE_FORMAT_REGEX.test(record.eCode)) {
      throw new HanafiHalalValidationError({
        code: 'INVALID_ECODE_FORMAT',
        itemId,
        field: 'eCode',
        message: `eCode must match ^E\\d{3,4}[a-z]?$ or be null, received "${String(record.eCode)}"`,
      });
    }
    const expectedIns = record.eCode.slice(1);
    if (record.insCode !== expectedIns) {
      throw new HanafiHalalValidationError({
        code: 'INVALID_ECODE_FORMAT',
        itemId,
        field: 'insCode',
        message: `insCode ("${String(record.insCode)}") must match eCode numeric suffix ("${expectedIns}")`,
      });
    }
  } else if (record.insCode !== null && !INSCODE_FORMAT_REGEX.test(record.insCode)) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_ECODE_FORMAT',
      itemId,
      field: 'insCode',
      message: `insCode must match ^\\d{3,4}[a-z]?$ or be null, received "${String(record.insCode)}"`,
    });
  }

  if (!record.names?.en?.trim() || !record.names?.ur?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'names',
      message: 'AdditiveRecord.names must include non-empty en and ur strings',
    });
  }
  if (!Array.isArray(record.names.aliases)) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'names.aliases',
      message: 'AdditiveRecord.names.aliases must be an array',
    });
  }
  if (!Array.isArray(record.romanUrduKeywords)) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'romanUrduKeywords',
      message: 'AdditiveRecord.romanUrduKeywords must be an array',
    });
  }
  if (!VALID_CATEGORIES.has(record.category)) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'category',
      message: `Invalid IngredientCategory "${String(record.category)}"`,
    });
  }
  if (!VALID_STATUSES.has(record.defaultStatus)) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'defaultStatus',
      message: `Invalid HalalStatus "${String(record.defaultStatus)}"`,
    });
  }
  if (!Array.isArray(record.possibleOrigins) || record.possibleOrigins.length === 0) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'possibleOrigins',
      message: 'AdditiveRecord.possibleOrigins must be a non-empty array',
    });
  }
  if (!record.hanafiRuling?.summary?.en?.trim() || !record.hanafiRuling?.summary?.ur?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'hanafiRuling.summary',
      message: 'AdditiveRecord.hanafiRuling.summary must include non-empty en and ur strings',
    });
  }
  if (!record.hanafiRuling.sourceBook?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'hanafiRuling.sourceBook',
      message: 'AdditiveRecord.hanafiRuling.sourceBook is required',
    });
  }

  // Doctrinal invariants for strictly Haram substances
  if (record.eCode && STRICTLY_HARAM_ECODES.has(record.eCode)) {
    if (record.defaultStatus !== 'haram') {
      throw new HanafiHalalValidationError({
        code: 'DOCTRINAL_STATUS_VIOLATION',
        itemId,
        field: 'defaultStatus',
        message: `${record.eCode} must have defaultStatus "haram" under Hanafi Fiqh`,
      });
    }
    if (record.allowsPlantQualifierUpgrade) {
      throw new HanafiHalalValidationError({
        code: 'DOCTRINAL_STATUS_VIOLATION',
        itemId,
        field: 'allowsPlantQualifierUpgrade',
        message: `${record.eCode} must not allow plant-qualifier auto-upgrade`,
      });
    }
  }

  if (
    record.possibleOrigins.length === 1 &&
    record.possibleOrigins[0] === 'animal_haram_porcine' &&
    record.defaultStatus !== 'haram'
  ) {
    throw new HanafiHalalValidationError({
      code: 'DOCTRINAL_STATUS_VIOLATION',
      itemId,
      field: 'defaultStatus',
      message: 'Porcine-only substances must have defaultStatus "haram"',
    });
  }

  // Doctrinal text checks across all visible strings
  assertCleanHanafiHalalText(record.names.en, itemId, 'names.en');
  assertCleanHanafiHalalText(record.names.ur, itemId, 'names.ur');
  assertCleanHanafiHalalText(record.names.ar, itemId, 'names.ar');
  record.names.aliases.forEach((alias, idx) =>
    assertCleanHanafiHalalText(alias, itemId, `names.aliases[${idx}]`)
  );
  record.romanUrduKeywords.forEach((kw, idx) =>
    assertCleanHanafiHalalText(kw, itemId, `romanUrduKeywords[${idx}]`)
  );
  assertCleanHanafiHalalText(record.hanafiRuling.summary.en, itemId, 'hanafiRuling.summary.en');
  assertCleanHanafiHalalText(record.hanafiRuling.summary.ur, itemId, 'hanafiRuling.summary.ur');
  assertCleanHanafiHalalText(record.hanafiRuling.sourceBook, itemId, 'hanafiRuling.sourceBook');
  assertCleanHanafiHalalText(
    record.hanafiRuling.referenceDetail,
    itemId,
    'hanafiRuling.referenceDetail'
  );
  assertCleanHanafiHalalText(
    record.hanafiRuling.istihalaNote?.en,
    itemId,
    'hanafiRuling.istihalaNote.en'
  );
  assertCleanHanafiHalalText(
    record.hanafiRuling.istihalaNote?.ur,
    itemId,
    'hanafiRuling.istihalaNote.ur'
  );
  assertCleanHanafiHalalText(
    record.hanafiRuling.verificationGuidance?.en,
    itemId,
    'hanafiRuling.verificationGuidance.en'
  );
  assertCleanHanafiHalalText(
    record.hanafiRuling.verificationGuidance?.ur,
    itemId,
    'hanafiRuling.verificationGuidance.ur'
  );

  return record;
}

export function validateCertifierRecord(cert: HalalCertifierRecord): HalalCertifierRecord {
  const itemId =
    typeof cert?.id === 'string' && cert.id.trim() ? cert.id.trim() : '<unknown_certifier>';

  if (!cert || typeof cert !== 'object') {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'root',
      message: 'HalalCertifierRecord must be a non-null object',
    });
  }
  if (!cert.id?.trim() || !cert.code?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'id',
      message: 'HalalCertifierRecord requires non-empty id and code',
    });
  }
  if (!cert.name?.en?.trim() || !cert.name?.ur?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'name',
      message: 'HalalCertifierRecord.name requires non-empty en and ur strings',
    });
  }
  if (!VALID_TRUST_TIERS.has(cert.trustTier)) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'trustTier',
      message: `Invalid CertifierTrustTier "${String(cert.trustTier)}"`,
    });
  }
  if (!cert.stunningPolicy?.en?.trim() || !cert.stunningPolicy?.ur?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'stunningPolicy',
      message: 'HalalCertifierRecord.stunningPolicy requires en and ur',
    });
  }
  if (!cert.mechanicalSlaughterPolicy?.en?.trim() || !cert.mechanicalSlaughterPolicy?.ur?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'mechanicalSlaughterPolicy',
      message: 'HalalCertifierRecord.mechanicalSlaughterPolicy requires en and ur',
    });
  }
  if (!cert.hanafiAlignmentNote?.en?.trim() || !cert.hanafiAlignmentNote?.ur?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'hanafiAlignmentNote',
      message: 'HalalCertifierRecord.hanafiAlignmentNote requires en and ur',
    });
  }

  assertCleanHanafiHalalText(cert.name.en, itemId, 'name.en');
  assertCleanHanafiHalalText(cert.name.ur, itemId, 'name.ur');
  assertCleanHanafiHalalText(cert.stunningPolicy.en, itemId, 'stunningPolicy.en');
  assertCleanHanafiHalalText(cert.stunningPolicy.ur, itemId, 'stunningPolicy.ur');
  assertCleanHanafiHalalText(
    cert.mechanicalSlaughterPolicy.en,
    itemId,
    'mechanicalSlaughterPolicy.en'
  );
  assertCleanHanafiHalalText(
    cert.mechanicalSlaughterPolicy.ur,
    itemId,
    'mechanicalSlaughterPolicy.ur'
  );
  assertCleanHanafiHalalText(cert.hanafiAlignmentNote.en, itemId, 'hanafiAlignmentNote.en');
  assertCleanHanafiHalalText(cert.hanafiAlignmentNote.ur, itemId, 'hanafiAlignmentNote.ur');

  return cert;
}

export function validateHalalPack(pack: HalalPackV1): HalalPackV1 {
  if (!pack || typeof pack !== 'object') {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId: '<halal_pack>',
      field: 'root',
      message: 'HalalPackV1 must be a non-null object',
    });
  }
  if (pack.schemaVersion !== '1.0') {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId: '<halal_pack>',
      field: 'schemaVersion',
      message: `Expected schemaVersion "1.0", received "${String(pack.schemaVersion)}"`,
    });
  }
  if (!pack.version?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId: '<halal_pack>',
      field: 'version',
      message: 'HalalPackV1.version must be a non-empty SemVer string',
    });
  }
  if (!Array.isArray(pack.additives) || pack.additives.length === 0) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId: '<halal_pack>',
      field: 'additives',
      message: 'HalalPackV1.additives must be a non-empty array',
    });
  }
  if (!Array.isArray(pack.certifiers)) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId: '<halal_pack>',
      field: 'certifiers',
      message: 'HalalPackV1.certifiers must be an array',
    });
  }

  const seenAdditiveIds = new Set<string>();
  const seenECodes = new Set<string>();

  for (const additive of pack.additives) {
    validateAdditiveRecord(additive);
    if (seenAdditiveIds.has(additive.id)) {
      throw new HanafiHalalValidationError({
        code: 'DUPLICATE_ID',
        itemId: additive.id,
        field: 'id',
        message: `Duplicate AdditiveRecord.id "${additive.id}"`,
      });
    }
    seenAdditiveIds.add(additive.id);

    if (additive.eCode) {
      const normalized = additive.eCode.toLowerCase();
      if (seenECodes.has(normalized)) {
        throw new HanafiHalalValidationError({
          code: 'DUPLICATE_ECODE',
          itemId: additive.id,
          field: 'eCode',
          message: `Duplicate eCode "${additive.eCode}"`,
        });
      }
      seenECodes.add(normalized);
    }
  }

  const seenCertifierIds = new Set<string>();
  for (const cert of pack.certifiers) {
    validateCertifierRecord(cert);
    if (seenCertifierIds.has(cert.id)) {
      throw new HanafiHalalValidationError({
        code: 'DUPLICATE_ID',
        itemId: cert.id,
        field: 'id',
        message: `Duplicate HalalCertifierRecord.id "${cert.id}"`,
      });
    }
    seenCertifierIds.add(cert.id);
  }

  return pack;
}

export function validateHalalPackManifest(manifest: HalalPackManifest): HalalPackManifest {
  const itemId = '<halal_manifest>';
  if (!manifest || typeof manifest !== 'object') {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'root',
      message: 'HalalPackManifest must be a non-null object',
    });
  }
  if (!manifest.packVersion?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'packVersion',
      message: 'Manifest.packVersion is required',
    });
  }
  if (!/^[a-f0-9]{64}$/i.test(manifest.sha256 || '')) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'sha256',
      message: 'Manifest.sha256 must be a 64-character hex SHA-256 digest',
    });
  }
  if (!manifest.r2PackUrl?.trim()) {
    throw new HanafiHalalValidationError({
      code: 'INVALID_SCHEMA',
      itemId,
      field: 'r2PackUrl',
      message: 'Manifest.r2PackUrl is required',
    });
  }
  return manifest;
}
