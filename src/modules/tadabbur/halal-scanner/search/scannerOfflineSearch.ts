/**
 * Taffarus Tadabbur — Feature #3, Phase 3 + Phase 4 High-Speed (<16ms) Offline Search Helpers
 *
 * Pure synchronous lookup across the locally cached E-Code (400+) and Boycott Brand (1,500+)
 * directories using WeakMap-memoized normalized indices so per-keystroke latency stays ~1ms
 * with zero network calls and zero GC churn.
 */

import {
  normalizeBrandSlug,
  normalizeBrandToken,
  resolveCategoryAlternatives,
} from '../engines/boycottEngine';
import type {
  BoycottAlternative,
  BoycottCompanyRecord,
  BoycottMacroCategory,
  ECodeRecord,
  HalalTier,
} from '../types/scanner.types';

export type ECodeTierFilter = 'ALL' | HalalTier;
export type BoycottCategoryFilter = 'ALL' | BoycottMacroCategory;

export interface BoycottSearchMatch {
  company: BoycottCompanyRecord;
  /** The exact brand/alias that matched (e.g. "Lay's" or "Coca-Cola"). */
  matchedAlias: string;
  /** Resolved category slug for the matched sub-brand (e.g. "potato_chips" for Lay's). */
  categoryId: string;
  localAlternativesPk: BoycottAlternative[];
  globalAlternatives: BoycottAlternative[];
  score: number;
}

interface IndexedECode {
  entry: ECodeRecord;
  codeLower: string;
  insLower: string;
  insAliasesCompact: string[];
  nameEnLower: string;
  nameUrLower: string;
  aliasesLower: string[];
  rulingEnLower: string;
  rulingUrLower: string;
  citationLower: string;
}

interface IndexedBoycottTerm {
  displayLabel: string;
  token: string;
  slug: string;
  isAlias: boolean;
}

interface IndexedBoycottCompany {
  company: BoycottCompanyRecord;
  terms: IndexedBoycottTerm[];
  categoryNorm: string;
  reasonEnNorm: string;
  defaultResolved: {
    categoryId: string;
    localAlternativesPk: BoycottAlternative[];
    globalAlternatives: BoycottAlternative[];
  };
}

const TIER_SORT_ORDER: Record<HalalTier, number> = {
  HARAM: 0,
  MASHBOOH: 1,
  HALAL: 2,
};

const eCodeIndexCache = new WeakMap<readonly ECodeRecord[], IndexedECode[]>();
const boycottIndexCache = new WeakMap<readonly BoycottCompanyRecord[], IndexedBoycottCompany[]>();

function getIndexedECodes(eCodes: readonly ECodeRecord[]): IndexedECode[] {
  const cached = eCodeIndexCache.get(eCodes);
  if (cached) return cached;

  const built: IndexedECode[] = new Array(eCodes.length);
  for (let i = 0; i < eCodes.length; i++) {
    const entry = eCodes[i];
    built[i] = {
      entry,
      codeLower: entry.code.toLowerCase(),
      insLower: (entry.insNumber || '').toLowerCase(),
      insAliasesCompact: (entry.insAliases || []).map((a) =>
        a.toLowerCase().replace(/[\s\-_]+/g, '')
      ),
      nameEnLower: entry.name.en.toLowerCase(),
      nameUrLower: entry.name.ur.toLowerCase(),
      aliasesLower: entry.aliases.map((a) => a.toLowerCase()),
      rulingEnLower: entry.hanafiRuling.en.toLowerCase(),
      rulingUrLower: entry.hanafiRuling.ur.toLowerCase(),
      citationLower: entry.citationLabel.toLowerCase(),
    };
  }
  eCodeIndexCache.set(eCodes, built);
  return built;
}

function formatAliasDisplay(alias: string): string {
  if (!alias) return alias;
  if (/[A-Z]/.test(alias)) return alias;
  return alias
    .split(/\s+/)
    .map((word) => (word.length > 0 ? word[0].toUpperCase() + word.slice(1) : word))
    .join(' ');
}

function getIndexedBoycottCompanies(
  companies: readonly BoycottCompanyRecord[]
): IndexedBoycottCompany[] {
  const cached = boycottIndexCache.get(companies);
  if (cached) return cached;

  const built: IndexedBoycottCompany[] = new Array(companies.length);
  for (let i = 0; i < companies.length; i++) {
    const company = companies[i];
    const terms: IndexedBoycottTerm[] = [];

    const pushTerm = (raw: string, isAlias: boolean) => {
      const slug = normalizeBrandSlug(raw);
      if (!slug) return;
      terms.push({
        displayLabel: isAlias ? formatAliasDisplay(raw) : raw,
        token: normalizeBrandToken(raw),
        slug,
        isAlias,
      });
    };

    pushTerm(company.brandName, false);
    if (company.parentName && company.parentName !== company.brandName) {
      pushTerm(company.parentName, false);
    }
    for (let j = 0; j < company.aliases.length; j++) {
      pushTerm(company.aliases[j], true);
    }

    built[i] = {
      company,
      terms,
      categoryNorm: normalizeBrandToken(company.category),
      reasonEnNorm: normalizeBrandToken(company.reason.en),
      defaultResolved: resolveCategoryAlternatives(company, company.brandName),
    };
  }

  boycottIndexCache.set(companies, built);
  return built;
}

/**
 * Normalizes any user E-code or INS input ("471", "e471", "E-471", "INS 471", "ins-472e")
 * into canonical searchable tokens.
 */
export function normalizeECodeQuery(raw: string): {
  rawLower: string;
  compact: string;
  canonicalECode: string | null;
  numericPart: string | null;
} {
  const rawLower = (raw || '').trim().toLowerCase();
  const compact = rawLower.replace(/[\s\-_]+/g, '');
  const codeMatch = rawLower.match(/^(?:e|ins)?[\s\-_]*(\d{2,4}[a-z]?)$/i);

  if (codeMatch) {
    const numericPart = codeMatch[1].toLowerCase();
    return {
      rawLower,
      compact,
      canonicalECode: `e${numericPart}`,
      numericPart,
    };
  }

  return {
    rawLower,
    compact,
    canonicalECode: null,
    numericPart: null,
  };
}

/**
 * Synchronous <16ms search across E-codes, INS aliases, chemical names (EN/UR), and rulings.
 */
export function searchECodes(
  eCodes: readonly ECodeRecord[],
  query: string,
  tierFilter: ECodeTierFilter = 'ALL'
): ECodeRecord[] {
  const indexed = getIndexedECodes(eCodes);
  const trimmed = (query || '').trim();

  if (!trimmed) {
    const filtered: ECodeRecord[] = [];
    for (let i = 0; i < indexed.length; i++) {
      const entry = indexed[i].entry;
      if (tierFilter === 'ALL' || entry.verdict === tierFilter) {
        filtered.push(entry);
      }
    }
    filtered.sort((a, b) => {
      const tierDiff = TIER_SORT_ORDER[a.verdict] - TIER_SORT_ORDER[b.verdict];
      if (tierDiff !== 0) return tierDiff;
      return a.code.localeCompare(b.code, undefined, { numeric: true });
    });
    return filtered;
  }

  const q = normalizeECodeQuery(trimmed);
  const scored: Array<{ entry: ECodeRecord; score: number }> = [];

  for (let i = 0; i < indexed.length; i++) {
    const item = indexed[i];
    if (tierFilter !== 'ALL' && item.entry.verdict !== tierFilter) continue;

    let score = 0;

    if (
      (q.canonicalECode && item.codeLower === q.canonicalECode) ||
      (q.numericPart && item.insLower === q.numericPart) ||
      item.codeLower === q.compact ||
      item.insAliasesCompact.includes(q.compact)
    ) {
      score = 100;
    } else if (
      (q.canonicalECode && item.codeLower.startsWith(q.canonicalECode)) ||
      (q.numericPart && item.insLower.startsWith(q.numericPart)) ||
      item.codeLower.startsWith(q.compact)
    ) {
      score = 80;
    } else if (
      item.nameEnLower.startsWith(q.rawLower) ||
      item.aliasesLower.some((a) => a === q.rawLower || a.startsWith(q.rawLower))
    ) {
      score = 65;
    } else if (
      item.nameEnLower.includes(q.rawLower) ||
      item.nameUrLower.includes(q.rawLower) ||
      item.aliasesLower.some((a) => a.includes(q.rawLower)) ||
      item.insAliasesCompact.some((a) => a.includes(q.compact))
    ) {
      score = 45;
    } else if (
      item.rulingEnLower.includes(q.rawLower) ||
      item.rulingUrLower.includes(q.rawLower) ||
      item.citationLower.includes(q.rawLower)
    ) {
      score = 20;
    }

    if (score > 0) {
      scored.push({ entry: item.entry, score });
    }
  }

  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const tierDiff = TIER_SORT_ORDER[a.entry.verdict] - TIER_SORT_ORDER[b.entry.verdict];
    if (tierDiff !== 0) return tierDiff;
    return a.entry.code.localeCompare(b.entry.code, undefined, { numeric: true });
  });

  return scored.map((s) => s.entry);
}

/**
 * Counts E-codes per tier for live filter pill badges.
 */
export function countECodesByTier(
  eCodes: readonly ECodeRecord[]
): Record<ECodeTierFilter, number> {
  let halal = 0;
  let mashbooh = 0;
  let haram = 0;
  for (let i = 0; i < eCodes.length; i++) {
    const verdict = eCodes[i].verdict;
    if (verdict === 'HALAL') halal++;
    else if (verdict === 'MASHBOOH') mashbooh++;
    else if (verdict === 'HARAM') haram++;
  }
  return {
    ALL: eCodes.length,
    HALAL: halal,
    MASHBOOH: mashbooh,
    HARAM: haram,
  };
}

/**
 * Normalizes brand search strings across accents, apostrophes, hyphens, and punctuation:
 * "Nestlé" -> "nestle", "L'Oréal" -> "loreal", "Lay's" -> "lays", "7-Up" -> "7up".
 */
export function normalizeBoycottQuery(raw: string): {
  token: string;
  slug: string;
} {
  return {
    token: normalizeBrandToken(raw),
    slug: normalizeBrandSlug(raw),
  };
}

/**
 * Synchronous <16ms search across Parent Companies and every sub-brand alias (1,500+ brands).
 * Resolves exact sub-brand category (`subBrandCategories[alias] ?? defaultCategory`)
 * and returns category-specific Pakistan (PK) + Global alternatives.
 */
export function searchBoycottBrands(
  companies: readonly BoycottCompanyRecord[],
  query: string,
  macroCategory: BoycottCategoryFilter = 'ALL'
): BoycottSearchMatch[] {
  const indexed = getIndexedBoycottCompanies(companies);
  const trimmed = (query || '').trim();

  if (!trimmed) {
    const all: BoycottSearchMatch[] = [];
    for (let i = 0; i < indexed.length; i++) {
      const item = indexed[i];
      if (macroCategory !== 'ALL' && item.company.macroCategory !== macroCategory) {
        continue;
      }
      all.push({
        company: item.company,
        matchedAlias: item.company.brandName,
        categoryId: item.defaultResolved.categoryId,
        localAlternativesPk: item.defaultResolved.localAlternativesPk,
        globalAlternatives: item.defaultResolved.globalAlternatives,
        score: 10,
      });
    }
    return all;
  }

  const q = normalizeBoycottQuery(trimmed);
  if (!q.slug) return [];

  const matches: BoycottSearchMatch[] = [];

  for (let i = 0; i < indexed.length; i++) {
    const item = indexed[i];
    if (macroCategory !== 'ALL' && item.company.macroCategory !== macroCategory) {
      continue;
    }

    let bestScore = 0;
    let bestAlias = item.company.brandName;
    const terms = item.terms;

    for (let j = 0; j < terms.length; j++) {
      const term = terms[j];
      let score = 0;

      if (term.slug === q.slug || term.token === q.token) {
        score = term.isAlias ? 105 : 100;
      } else if (term.slug.startsWith(q.slug) || term.token.startsWith(q.token)) {
        score = 80;
      } else if (term.slug.includes(q.slug) || term.token.includes(q.token)) {
        score = 60;
      } else if (q.slug.length >= 3 && term.slug.length >= 3 && q.slug.includes(term.slug)) {
        score = 50;
      }

      if (score > bestScore) {
        bestScore = score;
        bestAlias = term.displayLabel;
        if (score >= 105) break;
      }
    }

    if (bestScore === 0) {
      if (item.categoryNorm.includes(q.token) || item.reasonEnNorm.includes(q.token)) {
        bestScore = 25;
        bestAlias = item.company.brandName;
      }
    }

    if (bestScore > 0) {
      const resolved = item.company.subBrandCategories
        ? resolveCategoryAlternatives(item.company, bestAlias)
        : item.defaultResolved;
      matches.push({
        company: item.company,
        matchedAlias: bestAlias,
        categoryId: resolved.categoryId,
        localAlternativesPk: resolved.localAlternativesPk,
        globalAlternatives: resolved.globalAlternatives,
        score: bestScore,
      });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.company.parentName.localeCompare(b.company.parentName);
  });

  return matches;
}
