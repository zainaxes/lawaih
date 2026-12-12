/**
 * Taffarus Tadabbur — Feature #3: Pure Deterministic Ingredient Analyzer & Barcode Validator
 *
 * Zero side effects, zero network calls, zero UI dependencies.
 * Designed for <5ms synchronous execution on budget Android devices and deterministic `node:test` verification.
 */

import {
  AdditiveRecord,
  BarcodeFormat,
  BarcodeValidationResult,
  HalalCertifierRecord,
  HalalStatus,
  IngredientAnalysisReport,
  IngredientScanMatch,
  LocalizedText,
} from '../types/halal.types';

const STATUS_SEVERITY: Readonly<Record<HalalStatus, number>> = {
  halal: 0,
  conditional_halal: 1,
  mashbooh: 2,
  haram: 3,
};

const PLANT_SYNTHETIC_QUALIFIERS = [
  'plant-based',
  'plant based',
  'plant-derived',
  'plant derived',
  'plant origin',
  'from plant',
  'vegetable',
  'veg ',
  'vegan',
  'vegetarian',
  'soy',
  'soya',
  'sunflower',
  'rapeseed',
  'canola',
  'palm',
  'coconut',
  'corn',
  'microbial',
  'non-animal',
  'non animal',
  'synthetic',
  'yeast',
  'fermentation',
  'fermented',
  'botanical',
  'nabatati',
  'نباتاتی',
];

const HALAL_ANIMAL_QUALIFIERS = [
  'halal beef',
  'halal bovine',
  'halal gelatin',
  'halal gelatine',
  'zabihah',
  'zabiha',
  'fish gelatin',
  'fish gelatine',
  'marine collagen',
  'halal certified',
  'halal-certified',
  'حلال ذبیحہ',
  'حلال جیلاٹن',
];

const EXPLICIT_HARAM_QUALIFIERS = [
  'pork',
  'porcine',
  'pig',
  'swine',
  'lard',
  'bacon',
  'ham',
  'suar',
  'suwar',
  'khinzir',
  'خنزیر',
];

/**
 * Phrases that legitimately contain the word "wine" or "cider" or "alcohol"
 * but are NOT intoxicant khamr under Hanafi Fiqh (e.g., wine vinegar, alcohol-free).
 */
const SAFE_VINEGAR_OR_ZERO_ALCOHOL_PHRASES = [
  /\b(?:red|white|apple|balsamic|malt|spirit|rice|sherry|champagne|cider)?\s*wine\s+vinegar\b/gi,
  /\bcider\s+vinegar\b/gi,
  /\bapple\s+cider\s+vinegar\b/gi,
  /\balcohol[\s-]*free\b/gi,
  /\bnon[\s-]*alcoholic\b/gi,
  /\b0(?:\.0)?%\s*alcohol\b/gi,
];

function escapeRegex(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeForMatching(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[’'`]/g, "'")
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Splits a product ingredient list into logical clauses while preserving parenthetical
 * context (e.g. "Emulsifiers (Soy Lecithin (E322), E476), Sugar" -> clean tokens).
 */
export function tokenizeIngredientList(rawInput: string): string[] {
  if (!rawInput || !rawInput.trim()) return [];

  // Strip percentage annotations like "(12%)" or "2.5%" and bracket noise
  const cleaned = rawInput
    .replace(/\(\s*\d+(?:\.\d+)?\s*%\s*\)/g, ' ')
    .replace(/\b\d+(?:\.\d+)?\s*%/g, ' ')
    .replace(/^ingredients\s*[:\-]\s*/i, '');

  const segments: string[] = [];
  let current = '';
  let depth = 0;

  for (let i = 0; i < cleaned.length; i++) {
    const ch = cleaned[i];
    if (ch === '(' || ch === '[') {
      depth++;
      current += ch;
    } else if (ch === ')' || ch === ']') {
      depth = Math.max(0, depth - 1);
      current += ch;
    } else if ((ch === ',' || ch === ';' || ch === '•' || ch === '\n') && depth === 0) {
      const trimmed = current.trim();
      if (trimmed) segments.push(trimmed);
      current = '';
    } else {
      current += ch;
    }
  }
  if (current.trim()) {
    segments.push(current.trim());
  }

  // Also flatten sub-ingredients inside parenthetical blocks so e.g.
  // "Emulsifiers (E471, Soy Lecithin (E322))" yields both contextual phrase & sub-items.
  const expanded: string[] = [];
  for (const seg of segments) {
    const parenMatch = /^([^(]+)\((.+)\)$/.exec(seg);
    if (parenMatch) {
      const prefix = parenMatch[1].trim();
      const inner = parenMatch[2].trim();
      // Split inner by comma at inner-depth 0
      const innerParts: string[] = [];
      let buf = '';
      let innerDepth = 0;
      for (let i = 0; i < inner.length; i++) {
        const c = inner[i];
        if (c === '(') innerDepth++;
        else if (c === ')') innerDepth = Math.max(0, innerDepth - 1);
        if ((c === ',' || c === ';') && innerDepth === 0) {
          if (buf.trim()) innerParts.push(buf.trim());
          buf = '';
        } else {
          buf += c;
        }
      }
      if (buf.trim()) innerParts.push(buf.trim());

      if (innerParts.length > 1) {
        for (const part of innerParts) {
          expanded.push(`${prefix} ${part}`.trim());
        }
      } else {
        expanded.push(seg);
      }
    } else {
      expanded.push(seg);
    }
  }

  return expanded
    .map((s) => s.replace(/\.+$/, '').trim())
    .filter((s) => s.length > 0);
}

/**
 * Extracts normalized canonical E-codes from a single ingredient clause.
 * Handles: "E471", "E-471", "E 471", "INS 471", "INS-472e", and bare 3-4 digit INS codes
 * when preceded by functional words ("Emulsifier 471", "Flavour Enhancers (621, 631, 635)").
 */
export function extractECodesFromClause(clause: string, validECodes: ReadonlySet<string>): string[] {
  const found = new Set<string>();
  const text = normalizeForMatching(clause);

  // 1. Explicit E-xxx or INS xxx
  const explicitRegex = /\b(?:e|ins)[\s-]*(\d{3,4}[a-z]?)\b/gi;
  let match: RegExpExecArray | null;
  while ((match = explicitRegex.exec(text)) !== null) {
    const code = `E${match[1].toLowerCase()}`;
    if (validECodes.has(code)) {
      found.add(code);
    }
  }

  // 2. Bare numeric INS codes inside additive/functional clauses
  // e.g., "Emulsifier (471)", "Flavour Enhancers (621, 631, 635)", "Colours: 100, 120"
  const hasAdditiveContext =
    /\b(?:emulsifier|emulsifiers|colour|colours|color|colors|preservative|preservatives|stabiliser|stabilisers|stabilizer|stabilizers|thickener|thickeners|flavour enhancer|flavor enhancer|flavour enhancers|flavor enhancers|antioxidant|acidity regulator|glazing agent|raising agent|sweetener|additive|ins)\b/i.test(
      text
    ) || /^\(?\d{3,4}[a-z]?\)?$/.test(text);

  if (hasAdditiveContext) {
    const bareRegex = /\b(\d{3,4}[a-z]?)\b/gi;
    while ((match = bareRegex.exec(text)) !== null) {
      const candidate = `E${match[1].toLowerCase()}`;
      if (validECodes.has(candidate)) {
        found.add(candidate);
      }
    }
  }

  return Array.from(found);
}

function findMatchingQualifier(
  normalizedClause: string,
  list: readonly string[]
): string | null {
  for (const phrase of list) {
    if (normalizedClause.includes(phrase)) {
      return phrase;
    }
  }
  return null;
}

function resolveEffectiveMatch(
  record: AdditiveRecord,
  rawClause: string,
  normalizedClause: string
): IngredientScanMatch {
  let effectiveStatus: HalalStatus = record.defaultStatus;
  let qualifierApplied: IngredientScanMatch['qualifierApplied'];

  // 1. Explicit porcine/haram qualifier ALWAYS forces Haram
  const haramQual = findMatchingQualifier(normalizedClause, EXPLICIT_HARAM_QUALIFIERS);
  if (haramQual && record.defaultStatus !== 'halal') {
    effectiveStatus = 'haram';
    qualifierApplied = {
      type: 'porcine_or_haram_explicit',
      matchedPhrase: haramQual,
      note: {
        en: `Explicitly specifies "${haramQual}", which is categorically Haram in Hanafi Fiqh.`,
        ur: `لیبل پر واضح طور پر "${haramQual}" درج ہے جو فقہ حنفی میں قطعی حرام ہے۔`,
      },
    };
  } else if (
    record.allowsPlantQualifierUpgrade &&
    (record.defaultStatus === 'mashbooh' ||
      record.defaultStatus === 'conditional_halal' ||
      record.defaultStatus === 'haram')
  ) {
    // 2. Explicit plant / microbial / synthetic qualifier (only on records permitting it — NEVER E120/Pork/Khamr)
    const plantQual = findMatchingQualifier(normalizedClause, PLANT_SYNTHETIC_QUALIFIERS);
    if (plantQual) {
      effectiveStatus = 'halal';
      qualifierApplied = {
        type: 'plant_or_synthetic',
        matchedPhrase: plantQual,
        note: {
          en: `Label specifies "${plantQual}" origin, elevating this ingredient to Halal.`,
          ur: `لیبل پر "${plantQual}" (نباتاتی/مائیکروبیل) ذریعہ واضح ہونے کی وجہ سے حلال شمار ہوا۔`,
        },
      };
    }
  }

  // 3. Explicit Halal Zabihah / Fish qualifier (e.g., "Halal Beef Gelatin" / "Fish Gelatin")
  if (!qualifierApplied && record.allowsHalalAnimalQualifier) {
    const halalAnimalQual = findMatchingQualifier(normalizedClause, HALAL_ANIMAL_QUALIFIERS);
    if (halalAnimalQual) {
      effectiveStatus = 'conditional_halal';
      qualifierApplied = {
        type: 'halal_zabihah',
        matchedPhrase: halalAnimalQual,
        note: {
          en: `Label states "${halalAnimalQual}". Permissible provided the Halal certification body is trustworthy.`,
          ur: `لیبل پر "${halalAnimalQual}" درج ہے۔ مستند حلال سرٹیفیکیشن کی صورت میں جائز ہے۔`,
        },
      };
    }
  }

  return {
    additiveId: record.id,
    eCode: record.eCode,
    matchedText: rawClause,
    canonicalNameEn: record.names.en,
    canonicalNameUr: record.names.ur,
    category: record.category,
    baseStatus: record.defaultStatus,
    effectiveStatus,
    qualifierApplied,
    hanafiRuling: record.hanafiRuling,
  };
}

function matchesAliasInClause(normalizedClause: string, alias: string): boolean {
  const normAlias = normalizeForMatching(alias);
  if (!normAlias || normAlias.length < 3) return false;

  // Use word-boundary matching for Latin text to avoid substring false positives
  // (e.g., "ham" inside "chamomile" or "ale" inside "kale").
  const isLatin = /^[a-z0-9\s\-'.]+$/i.test(normAlias);
  if (isLatin) {
    const regex = new RegExp(`(?:^|[^a-z0-9])${escapeRegex(normAlias)}(?:$|[^a-z0-9])`, 'i');
    return regex.test(normalizedClause);
  }
  return normalizedClause.includes(normAlias);
}

/**
 * Analyzes a raw product ingredient string against a Hanafi AdditiveRecord corpus.
 * Returns a deterministic worst-case Hanafi verdict (`haram` > `mashbooh` > `conditional_halal` > `halal`).
 */
export function analyzeIngredientsText(
  rawInput: string,
  additives: readonly AdditiveRecord[]
): IngredientAnalysisReport {
  const tokens = tokenizeIngredientList(rawInput);

  const byECode = new Map<string, AdditiveRecord>();
  const validECodes = new Set<string>();
  for (const record of additives) {
    if (record.eCode) {
      byECode.set(record.eCode, record);
      validECodes.add(record.eCode);
    }
  }

  const matchedMap = new Map<string, IngredientScanMatch>();
  const unmatchedTokens: string[] = [];

  const registerMatch = (match: IngredientScanMatch) => {
    const existing = matchedMap.get(match.additiveId);
    if (!existing) {
      matchedMap.set(match.additiveId, match);
      return;
    }
    // Keep the stricter Hanafi verdict if an ingredient appears twice with conflicting clarity
    if (STATUS_SEVERITY[match.effectiveStatus] > STATUS_SEVERITY[existing.effectiveStatus]) {
      matchedMap.set(match.additiveId, match);
    }
  };

  for (const rawClause of tokens) {
    const normalizedClause = normalizeForMatching(rawClause);
    let clauseMatchedAny = false;

    // Mask Hanafi-permissible vinegar / alcohol-free phrases before scanning for khamr keywords
    let clauseForNameMatching = normalizedClause;
    let hasSafeVinegarPhrase = false;
    for (const safeRegex of SAFE_VINEGAR_OR_ZERO_ALCOHOL_PHRASES) {
      if (safeRegex.test(clauseForNameMatching)) {
        if (/vinegar/i.test(safeRegex.source)) {
          hasSafeVinegarPhrase = true;
        }
        clauseForNameMatching = clauseForNameMatching.replace(safeRegex, ' vinegar_safe_token ');
      }
      safeRegex.lastIndex = 0;
    }

    // 1. E-code & INS-code extraction
    const extractedCodes = extractECodesFromClause(rawClause, validECodes);
    for (const code of extractedCodes) {
      const record = byECode.get(code);
      if (record) {
        registerMatch(resolveEffectiveMatch(record, rawClause, normalizedClause));
        clauseMatchedAny = true;
      }
    }

    // 2. If safe vinegar phrase detected, ensure E260 Acetic Acid / Vinegar matches cleanly
    if (hasSafeVinegarPhrase) {
      const vinegarRec = byECode.get('E260');
      if (vinegarRec) {
        registerMatch(resolveEffectiveMatch(vinegarRec, rawClause, normalizedClause));
        clauseMatchedAny = true;
      }
    }

    // 3. Name, alias, Urdu/Arabic name matching
    for (const record of additives) {
      const candidates = [
        record.names.en,
        record.names.ur,
        ...(record.names.ar ? [record.names.ar] : []),
        ...record.names.aliases,
      ];

      let matched = false;
      for (const candidate of candidates) {
        if (matchesAliasInClause(clauseForNameMatching, candidate)) {
          matched = true;
          break;
        }
      }

      if (matched) {
        registerMatch(resolveEffectiveMatch(record, rawClause, normalizedClause));
        clauseMatchedAny = true;
      }
    }

    if (!clauseMatchedAny) {
      unmatchedTokens.push(rawClause);
    }
  }

  const matches = Array.from(matchedMap.values()).sort((a, b) => {
    const sevDiff = STATUS_SEVERITY[b.effectiveStatus] - STATUS_SEVERITY[a.effectiveStatus];
    if (sevDiff !== 0) return sevDiff;
    return a.canonicalNameEn.localeCompare(b.canonicalNameEn);
  });

  const counts = {
    haram: 0,
    mashbooh: 0,
    conditionalHalal: 0,
    halal: 0,
    totalMatched: matches.length,
  };

  let overallStatus: HalalStatus = 'halal';
  for (const m of matches) {
    if (m.effectiveStatus === 'haram') counts.haram++;
    else if (m.effectiveStatus === 'mashbooh') counts.mashbooh++;
    else if (m.effectiveStatus === 'conditional_halal') counts.conditionalHalal++;
    else counts.halal++;

    if (STATUS_SEVERITY[m.effectiveStatus] > STATUS_SEVERITY[overallStatus]) {
      overallStatus = m.effectiveStatus;
    }
  }

  const verificationTips: LocalizedText[] = [];
  const seenTips = new Set<string>();
  for (const m of matches) {
    const tip = m.hanafiRuling.verificationGuidance;
    if (tip && m.effectiveStatus !== 'halal' && !seenTips.has(tip.en)) {
      seenTips.add(tip.en);
      verificationTips.push(tip);
    }
  }

  const summary = buildReportSummary(overallStatus, counts, tokens.length);

  // Confidence score: deterministic heuristic based on detected items & input completeness
  let confidenceScore = 100;
  if (tokens.length === 0) {
    confidenceScore = 0;
  } else if (counts.haram > 0) {
    confidenceScore = 98;
  } else if (counts.mashbooh > 0) {
    confidenceScore = 88;
  } else if (counts.totalMatched === 0) {
    confidenceScore = 72; // Common basic ingredients (sugar, water, flour) without flagged additives
  } else {
    confidenceScore = 94;
  }

  return {
    overallStatus,
    rawInput,
    normalizedTokens: tokens,
    matches,
    counts,
    unmatchedTokens,
    confidenceScore,
    summary,
    verificationTips,
    analyzedAtIso: new Date().toISOString(),
  };
}

function buildReportSummary(
  status: HalalStatus,
  counts: IngredientAnalysisReport['counts'],
  tokenCount: number
): LocalizedText {
  if (tokenCount === 0) {
    return {
      en: 'No ingredients provided for Hanafi Halal analysis.',
      ur: 'تجزیہ کے لیے کوئی اجزاء فراہم نہیں کیے گئے۔',
    };
  }
  if (status === 'haram') {
    return {
      en: `Haram — ${counts.haram} impermissible ingredient(s) detected under Hanafi Fiqh. Do not consume.`,
      ur: `حرام — فقہ حنفی کے مطابق ${counts.haram} ناجائز و حرام جزو پایا گیا ہے۔ استعمال سے مکمل اجتناب کریں۔`,
    };
  }
  if (status === 'mashbooh') {
    return {
      en: `Mashbooh (Doubtful) — ${counts.mashbooh} ingredient(s) require plant/vegetarian or trusted Halal verification.`,
      ur: `مشکوک (مشتبہ) — ${counts.mashbooh} جزو کی نباتاتی یا مستند حلال تصدیق ضروری ہے۔`,
    };
  }
  if (status === 'conditional_halal') {
    return {
      en: `Conditional Halal — ${counts.conditionalHalal} item(s) depend on valid Halal certification on the package.`,
      ur: `مشروط حلال — ${counts.conditionalHalal} جزو کے لیے پیکٹ پر مستند حلال سرٹیفیکیشن کی تصدیق ضروری ہے۔`,
    };
  }
  if (counts.totalMatched === 0) {
    return {
      en: 'No Haram or Mashbooh additives detected in the scanned ingredient list.',
      ur: 'اجزاء کی فہرست میں کوئی حرام یا مشکوک ای نمبر یا جزو نہیں پایا گیا۔',
    };
  }
  return {
    en: `Halal — All ${counts.totalMatched} recognized additive(s) are permissible under Hanafi Fiqh.`,
    ur: `حلال — تمام ${counts.totalMatched} شناخت شدہ اجزاء فقہ حنفی کے مطابق جائز و حلال ہیں۔`,
  };
}

/**
 * Matches packaging text or OpenFoodFacts `labels_tags` against the Hanafi Certifier registry.
 */
export function detectCertifiersFromLabels(
  labels: readonly string[],
  certifiers: readonly HalalCertifierRecord[]
): HalalCertifierRecord[] {
  if (!labels.length || !certifiers.length) return [];

  const haystack = labels.map((l) => normalizeForMatching(l.replace(/^en:/i, '').replace(/-/g, ' ')));
  const found: HalalCertifierRecord[] = [];
  const seen = new Set<string>();

  for (const cert of certifiers) {
    if (seen.has(cert.id)) continue;
    const aliases = [cert.code, cert.name.en, ...cert.labelAliases];
    const hit = haystack.some((label) =>
      aliases.some((alias) => matchesAliasInClause(label, alias))
    );
    if (hit) {
      seen.add(cert.id);
      found.push(cert);
    }
  }

  return found;
}

/**
 * Validates standard GS1 retail barcodes (EAN-8, UPC-A / GTIN-12, EAN-13, GTIN-14)
 * using the official Modulo-10 check digit algorithm.
 */
export function validateBarcode(rawBarcode: string): BarcodeValidationResult {
  const normalized = (rawBarcode || '').replace(/[\s-]+/g, '').trim();

  if (!normalized || !/^\d+$/.test(normalized)) {
    return {
      valid: false,
      normalized,
      format: 'UNKNOWN',
      errorReason: 'Barcode must contain digits only.',
    };
  }

  let format: BarcodeFormat = 'UNKNOWN';
  if (normalized.length === 8) format = 'EAN-8';
  else if (normalized.length === 12) format = 'UPC-A';
  else if (normalized.length === 13) format = 'EAN-13';
  else if (normalized.length === 14) format = 'GTIN-14';
  else {
    return {
      valid: false,
      normalized,
      format: 'UNKNOWN',
      errorReason: `Unsupported barcode length (${normalized.length}); expected 8, 12, 13, or 14 digits.`,
    };
  }

  // Standard GS1 Mod-10 check digit calculation (reading right-to-left excluding check digit: weights alternate 3, 1, 3, 1...)
  const body = normalized.slice(0, -1);
  const expectedCheck = Number(normalized[normalized.length - 1]);

  let sum = 0;
  for (let i = body.length - 1, pos = 0; i >= 0; i--, pos++) {
    const digit = Number(body[i]);
    const weight = pos % 2 === 0 ? 3 : 1;
    sum += digit * weight;
  }
  const computedCheck = (10 - (sum % 10)) % 10;

  if (computedCheck !== expectedCheck) {
    return {
      valid: false,
      normalized,
      format,
      errorReason: `Invalid ${format} check digit (expected ${computedCheck}, received ${expectedCheck}).`,
    };
  }

  return {
    valid: true,
    normalized,
    format,
  };
}
