/**
 * Taffarus Tadabbur — Hanafi Halal E-Code & Ingredient Evaluation Engine
 *
 * Pure, synchronous, zero-network (<5ms) analyzer adhering strictly to Sunni Hanafi Fiqh
 * (Darul Ifta Ahlesunnat, Bahar-e-Shariat, SANHA, HMC).
 */

import { GOLDEN_ECODE_ENTRIES } from '../data/goldenSeedPack';
import type {
  AdditiveVerdict,
  ECodeEntry,
  FlaggedIngredient,
  HanafiHalalEvaluation,
} from '../types/scanner.types';

export interface HanafiHalalInput {
  ingredientsText: string;
  additivesTags?: readonly string[];
  labelsTags?: readonly string[];
}

const PLANT_QUALIFIER_RE =
  /\b(plant[-\s]?based|vegetable|veg\b|vegetarian|vegan|soy|soya|sunflower|rapeseed|canola|palm|coconut|microbial|synthetic|fungal|non[-\s]?animal)\b/i;

const HALAL_QUALIFIER_RE =
  /\b(halal|zabihah|zabiha|fish\s+gelatin|marine\s+gelatin|kosher\s+fish)\b/i;

const PORCINE_QUALIFIER_RE =
  /\b(pork|porcine|pig|swine|lard|bacon|ham)\b/i;

const SAFE_VINEGAR_RE =
  /\b(wine\s+vinegar|red\s+wine\s+vinegar|white\s+wine\s+vinegar|balsamic\s+vinegar|spirit\s+vinegar|cider\s+vinegar|malt\s+vinegar)\b/gi;

const VERDICT_RANK: Record<AdditiveVerdict, number> = {
  HALAL: 1,
  MASHBOOH: 2,
  HARAM: 3,
};

function normalizeECodeToken(raw: string): string {
  const cleaned = raw.trim().replace(/^[a-z]{2}:/i, '');
  const match = cleaned.match(/^(?:e|ins)?[\s-]?(\d{3,4}[a-z]?)$/i);
  if (!match) return cleaned.toUpperCase();
  return `E${match[1].toLowerCase()}`.replace(/^E(\d+[a-z]?)$/i, (_, num: string) => {
    const digits = num.replace(/[a-z]+$/i, '');
    const suffix = num.slice(digits.length).toLowerCase();
    return `E${digits}${suffix}`;
  });
}

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractContextWindow(text: string, index: number, length: number): string {
  // Walk backwards until a top-level ingredient separator (comma, semicolon, newline)
  let start = index;
  let parenDepth = 0;
  while (start > 0 && index - start < 48) {
    const ch = text[start - 1];
    if (ch === ')') parenDepth++;
    else if (ch === '(') parenDepth = Math.max(0, parenDepth - 1);
    else if (parenDepth === 0 && (ch === ',' || ch === ';' || ch === '\n')) {
      break;
    }
    start--;
  }

  // Walk forwards until a top-level ingredient separator
  let end = index + length;
  parenDepth = 0;
  while (end < text.length && end - (index + length) < 48) {
    const ch = text[end];
    if (ch === '(') parenDepth++;
    else if (ch === ')') parenDepth = Math.max(0, parenDepth - 1);
    else if (parenDepth === 0 && (ch === ',' || ch === ';' || ch === '\n')) {
      break;
    }
    end++;
  }

  return text.slice(start, end);
}

interface CompiledAliasRule {
  entry: ECodeEntry;
  aliasRegexes: RegExp[];
}

interface CompiledHalalCorpus {
  byCode: Map<string, ECodeEntry>;
  aliasRules: CompiledAliasRule[];
}

const halalCorpusCache = new WeakMap<readonly ECodeEntry[], CompiledHalalCorpus>();

function getCompiledHalalCorpus(entries: readonly ECodeEntry[]): CompiledHalalCorpus {
  const cached = halalCorpusCache.get(entries);
  if (cached) return cached;

  const byCode = new Map<string, ECodeEntry>();
  const aliasRules: CompiledAliasRule[] = [];
  const seenAliases = new Set<string>();

  for (let i = 0; i < entries.length; i++) {
    const entry = entries[i];
    const key = entry.code.toUpperCase();
    byCode.set(key, entry);
    if (entry.insNumber) {
      byCode.set(`E${entry.insNumber.toUpperCase()}`, entry);
    }

    const regexes: RegExp[] = [];
    for (let j = 0; j < entry.aliases.length; j++) {
      const alias = entry.aliases[j];
      if (!alias || alias.length < 3) continue;
      const dedupeKey = `${entry.code}:${alias.toLowerCase()}`;
      if (seenAliases.has(dedupeKey)) continue;
      seenAliases.add(dedupeKey);
      regexes.push(new RegExp(`\\b${escapeRegExp(alias)}\\b`, 'i'));
    }
    if (regexes.length > 0) {
      aliasRules.push({ entry, aliasRegexes: regexes });
    }
  }

  const compiled: CompiledHalalCorpus = { byCode, aliasRules };
  halalCorpusCache.set(entries, compiled);
  return compiled;
}

function extractExplicitCodes(
  rawText: string,
  additivesTags: readonly string[] = []
): Array<{ codeKey: string; matchedText: string; index: number }> {
  const hits: Array<{ codeKey: string; matchedText: string; index: number }> = [];

  // 1. E-codes and INS codes: "E120", "E-471", "E 472e", "INS 471", "INS-631"
  const eOrInsRe = /\b(?:e|ins)[\s-]?(\d{3,4}[a-z]?)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = eOrInsRe.exec(rawText)) !== null) {
    hits.push({
      codeKey: normalizeECodeToken(m[0]).toUpperCase(),
      matchedText: m[0],
      index: m.index,
    });
  }

  // 2. Parenthetical numeric additive lists e.g. "Emulsifiers (471, 472e, 322)" or "(120)"
  const parenRe = /\(([^()]{2,80})\)/g;
  while ((m = parenRe.exec(rawText)) !== null) {
    const inner = m[1];
    const numRe = /\b(\d{3,4}[a-z]?)\b/gi;
    let nm: RegExpExecArray | null;
    while ((nm = numRe.exec(inner)) !== null) {
      hits.push({
        codeKey: `E${nm[1].toUpperCase()}`,
        matchedText: nm[0],
        index: m.index + nm.index,
      });
    }
  }

  // 3. Open Food Facts additives_tags e.g. ["en:e471", "en:e120"]
  for (const tag of additivesTags) {
    const norm = normalizeECodeToken(tag).toUpperCase();
    if (/^E\d{3,4}[A-Z]?$/.test(norm)) {
      hits.push({
        codeKey: norm,
        matchedText: tag.replace(/^[a-z]{2}:/i, '').toUpperCase(),
        index: -1,
      });
    }
  }

  return hits;
}

function resolveVerdictWithQualifiers(
  entry: ECodeEntry,
  context: string,
  hasProductHalalLabel: boolean,
  hasProductVegLabel: boolean
): { verdict: AdditiveVerdict; qualifierNote?: { en: string; ur: string } } {
  // Porcine qualifier always overrides to HARAM
  if (PORCINE_QUALIFIER_RE.test(context)) {
    return {
      verdict: 'HARAM',
      qualifierNote: {
        en: 'Explicitly lists porcine/pork source — categorically Haram.',
        ur: 'خنزیر کے ذریعے کی صراحت موجود ہے — قطعی حرام۔',
      },
    };
  }

  // Halal/Zabihah/Fish qualifier for Gelatin or eligible Mashbooh additives
  if (entry.allowsHalalQualifier && (HALAL_QUALIFIER_RE.test(context) || hasProductHalalLabel)) {
    return {
      verdict: 'HALAL',
      qualifierNote: {
        en: 'Upgraded to Halal based on explicit Halal/Zabihah or fish source declaration.',
        ur: 'صریح حلال/ذبیحہ یا مچھلی کے ذریعے کی تصدیق پر حلال قرار دیا گیا۔',
      },
    };
  }

  // Plant/Soy/Microbial/Vegetarian qualifier for Mashbooh emulsifiers/enzymes
  if (entry.allowsPlantQualifier && (PLANT_QUALIFIER_RE.test(context) || hasProductVegLabel)) {
    return {
      verdict: 'HALAL',
      qualifierNote: {
        en: 'Upgraded to Halal based on plant, soy, microbial, or vegetarian declaration.',
        ur: 'نباتاتی، سویا، مائیکروبیل یا ویجیٹیرین تصدیق کی بنیاد پر حلال۔',
      },
    };
  }

  return { verdict: entry.verdict };
}

export function evaluateHanafiHalal(
  input: HanafiHalalInput,
  eCodeCorpus: readonly ECodeEntry[] = GOLDEN_ECODE_ENTRIES
): HanafiHalalEvaluation {
  const rawText = (input.ingredientsText || '').trim();
  const additivesTags = input.additivesTags ?? [];
  const labelsTags = input.labelsTags ?? [];

  if (!rawText && additivesTags.length === 0) {
    return {
      verdict: 'INSUFFICIENT_DATA',
      summary: {
        en: 'No ingredients listed. Scan the back label or paste ingredients to check Hanafi status.',
        ur: 'اجزاء دستیاب نہیں۔ فقہ حنفی کے مطابق جانچ کے لیے پیکٹ کی پچھلی فہرست اسکین کریں۔',
      },
      flaggedIngredients: [],
      rawIngredientsText: '',
      evaluatedTokenCount: 0,
    };
  }

  const normalizedLabels = labelsTags.map((t) => t.toLowerCase()).join(' ');
  const hasProductHalalLabel = /\bhalal\b/.test(normalizedLabels);
  const hasProductVegLabel = /\b(vegetarian|vegan)\b/.test(normalizedLabels);

  // Neutralize fully transformed Hanafi-permissible wine/spirit vinegar before matching "wine"
  const sanitizedForAlcohol = rawText.replace(SAFE_VINEGAR_RE, ' __SAFE_VINEGAR__ ');

  const { byCode, aliasRules } = getCompiledHalalCorpus(eCodeCorpus);
  const flaggedByCode = new Map<string, FlaggedIngredient>();

  // Pass 1: Explicit E-codes, INS numbers, and OFF additives tags
  const codeHits = extractExplicitCodes(rawText, additivesTags);
  for (const hit of codeHits) {
    const entry = byCode.get(hit.codeKey);
    if (!entry) continue;

    const context =
      hit.index >= 0
        ? extractContextWindow(rawText, hit.index, hit.matchedText.length)
        : rawText;

    const resolved = resolveVerdictWithQualifiers(
      entry,
      context,
      hasProductHalalLabel,
      hasProductVegLabel
    );

    const existing = flaggedByCode.get(entry.code);
    if (!existing || VERDICT_RANK[resolved.verdict] > VERDICT_RANK[existing.verdict]) {
      flaggedByCode.set(entry.code, {
        code: entry.code,
        matchedText: hit.matchedText,
        name: entry.name,
        verdict: resolved.verdict,
        baseVerdict: entry.verdict,
        hanafiRuling: entry.hanafiRuling,
        actionNote: entry.actionNote,
        citationLabel: entry.citationLabel,
        citationUrl: entry.citationUrl,
        r2Key: entry.r2Key,
        posterR2Key: entry.posterR2Key,
        scholarName: entry.scholarName,
        qualifierNote: resolved.qualifierNote,
      });
    }
  }

  // Pass 2: Precompiled named ingredient aliases (e.g. "gelatin", "carmine", "mono and diglycerides", "pork")
  for (let i = 0; i < aliasRules.length; i++) {
    const { entry, aliasRegexes } = aliasRules[i];
    const searchText = entry.code === 'ALCOHOL' ? sanitizedForAlcohol : rawText;

    for (let j = 0; j < aliasRegexes.length; j++) {
      const match = aliasRegexes[j].exec(searchText);
      if (!match) continue;

      const context = extractContextWindow(searchText, match.index, match[0].length);
      const resolved = resolveVerdictWithQualifiers(
        entry,
        context,
        hasProductHalalLabel,
        hasProductVegLabel
      );

      const existing = flaggedByCode.get(entry.code);
      if (!existing || VERDICT_RANK[resolved.verdict] > VERDICT_RANK[existing.verdict]) {
        flaggedByCode.set(entry.code, {
          code: entry.code,
          matchedText: match[0],
          name: entry.name,
          verdict: resolved.verdict,
          baseVerdict: entry.verdict,
          hanafiRuling: entry.hanafiRuling,
          actionNote: entry.actionNote,
          citationLabel: entry.citationLabel,
          citationUrl: entry.citationUrl,
          r2Key: entry.r2Key,
          posterR2Key: entry.posterR2Key,
          scholarName: entry.scholarName,
          qualifierNote: resolved.qualifierNote,
        });
      }
      break;
    }
  }

  const flagged = Array.from(flaggedByCode.values()).sort(
    (a, b) => VERDICT_RANK[b.verdict] - VERDICT_RANK[a.verdict]
  );

  const hasHaram = flagged.some((item) => item.verdict === 'HARAM');
  const hasMashbooh = flagged.some((item) => item.verdict === 'MASHBOOH');

  const tokenCount = rawText
    ? rawText.split(/[,;.\n]+/).filter((part) => part.trim().length > 0).length
    : additivesTags.length;

  if (hasHaram) {
    const haramCodes = flagged
      .filter((f) => f.verdict === 'HARAM')
      .map((f) => f.code)
      .join(', ');
    return {
      verdict: 'HARAM',
      summary: {
        en: `Haram ingredient(s) detected under Hanafi Fiqh: ${haramCodes}. Avoid consumption.`,
        ur: `فقہ حنفی کے مطابق حرام اجزاء پائے گئے: ${haramCodes}۔ استعمال سے اجتناب کریں۔`,
      },
      flaggedIngredients: flagged,
      rawIngredientsText: rawText,
      evaluatedTokenCount: tokenCount,
    };
  }

  if (hasMashbooh) {
    const mashboohCodes = flagged
      .filter((f) => f.verdict === 'MASHBOOH')
      .map((f) => f.code)
      .join(', ');
    return {
      verdict: 'MASHBOOH',
      summary: {
        en: `Doubtful (Mashbooh) additive(s) found: ${mashboohCodes}. Verify plant-based or Halal certification on packaging.`,
        ur: `مشکوک (مشتبہ) اجزاء پائے گئے: ${mashboohCodes}۔ پیکٹ پر نباتاتی یا حلال تصدیق چیک کریں۔`,
      },
      flaggedIngredients: flagged,
      rawIngredientsText: rawText,
      evaluatedTokenCount: tokenCount,
    };
  }

  return {
    verdict: 'HALAL',
    summary: {
      en: 'No Haram or Mashbooh additives detected in the scanned ingredient list.',
      ur: 'اسکین شدہ اجزاء کی فہرست میں کوئی حرام یا مشکوک جزو نہیں پایا گیا۔',
    },
    flaggedIngredients: flagged,
    rawIngredientsText: rawText,
    evaluatedTokenCount: tokenCount,
  };
}
