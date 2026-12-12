/**
 * Taffarus Tadabbur — 3-Layer Corporate Boycott & Multi-Alternative Engine
 *
 * Strictly decoupled from Shariah Fiqh Halal/Haram rulings.
 * Layer 1: <1ms offline GS1 Israel barcode prefix `729` check.
 * Layer 2: Normalized brand & sub-brand alias lookup against Parent Company corpus.
 * Layer 3: Category-specific Pakistan (PK) + Global alternative resolution.
 */

import { GOLDEN_BOYCOTT_BRANDS } from '../data/goldenSeedPack';
import type {
  BoycottAlternative,
  BoycottBrandRecord,
  BoycottEvaluation,
} from '../types/scanner.types';

export interface BoycottCheckInput {
  barcode?: string | null;
  brand?: string;
  productName?: string;
  categoriesTags?: readonly string[];
}

export function normalizeBrandToken(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`\-._&/]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeBrandSlug(raw: string): string {
  return normalizeBrandToken(raw).replace(/\s+/g, '');
}

/**
 * Layer 1: Deterministic <1ms GS1 Israel barcode prefix `729` check.
 */
export function isIsraeliBarcode729(barcode?: string | null): boolean {
  if (!barcode) return false;
  const digits = barcode.replace(/\D+/g, '');
  return digits.length >= 8 && digits.startsWith('729');
}

export function resolveCategoryAlternatives(
  company: BoycottBrandRecord,
  matchedAliasRaw?: string,
  hintCategories?: readonly string[]
): {
  categoryId: string;
  localAlternativesPk: BoycottAlternative[];
  globalAlternatives: BoycottAlternative[];
} {
  let categoryId = company.defaultCategory;

  // Resolve sub-brand category override first (e.g. "Lay's" -> "potato_chips" instead of PepsiCo's "cola_soda")
  if (matchedAliasRaw && company.subBrandCategories) {
    const normSpace = normalizeBrandToken(matchedAliasRaw);
    const normSlug = normalizeBrandSlug(matchedAliasRaw);
    for (const [aliasKey, catSlug] of Object.entries(company.subBrandCategories)) {
      if (
        normalizeBrandToken(aliasKey) === normSpace ||
        normalizeBrandSlug(aliasKey) === normSlug
      ) {
        categoryId = catSlug;
        break;
      }
    }
  } else if (hintCategories && hintCategories.length > 0 && company.alternativesByCategory) {
    const joinedHints = hintCategories.join(' ').toLowerCase();
    for (const catKey of Object.keys(company.alternativesByCategory)) {
      if (joinedHints.includes(catKey.replace(/_/g, ' ')) || joinedHints.includes(catKey)) {
        categoryId = catKey;
        break;
      }
    }
  }

  const list =
    (company.alternativesByCategory && company.alternativesByCategory[categoryId]) ||
    company.alternatives;

  return {
    categoryId,
    localAlternativesPk: list.filter((a) => a.region === 'PK'),
    globalAlternatives: list.filter((a) => a.region === 'GLOBAL'),
  };
}

interface CompiledBoycottTerm {
  raw: string;
  space: string;
  slug: string;
  shortRe: RegExp | null;
}

interface CompiledBoycottEntry {
  company: BoycottBrandRecord;
  terms: CompiledBoycottTerm[];
}

const boycottEvalCorpusCache = new WeakMap<
  readonly BoycottBrandRecord[],
  CompiledBoycottEntry[]
>();

function getCompiledBoycottEntries(
  corpus: readonly BoycottBrandRecord[]
): CompiledBoycottEntry[] {
  const cached = boycottEvalCorpusCache.get(corpus);
  if (cached) return cached;

  const built: CompiledBoycottEntry[] = new Array(corpus.length);
  for (let i = 0; i < corpus.length; i++) {
    const company = corpus[i];
    const allTerms = [company.brandName, company.parentName, ...company.aliases];
    const terms: CompiledBoycottTerm[] = [];
    for (let j = 0; j < allTerms.length; j++) {
      const raw = allTerms[j];
      const space = normalizeBrandToken(raw);
      const slug = normalizeBrandSlug(raw);
      if (!slug || slug.length < 2) continue;
      terms.push({
        raw,
        space,
        slug,
        shortRe:
          slug.length <= 3
            ? new RegExp(
                `(?:^|\\s)${space.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:$|\\s)`,
                'i'
              )
            : null,
      });
    }
    built[i] = { company, terms };
  }

  boycottEvalCorpusCache.set(corpus, built);
  return built;
}

export function evaluateBoycott(
  input: BoycottCheckInput,
  corpus: readonly BoycottBrandRecord[] = GOLDEN_BOYCOTT_BRANDS
): BoycottEvaluation {
  const is729 = isIsraeliBarcode729(input.barcode);

  // Layer 1: GS1 Israel prefix 729 immediate offline detection
  if (is729) {
    return {
      status: 'ISRAELI_BARCODE_729',
      matchedBrand: input.brand?.trim() || 'GS1 729 Origin',
      parentCompany: 'GS1 Israel (Prefix 729)',
      category: 'Israeli Registered Barcode',
      categoryId: 'gs1_729',
      tieType: 'Israeli HQ',
      reason: {
        en: 'Barcode prefix 729 is assigned by GS1 Israel. Identified offline with zero network calls.',
        ur: 'بارکوڈ کا ابتدائی نمبر 729 اسرائیل (GS1 Israel) کے لیے مختص ہے۔ یہ آف لائن فوری شناخت ہوا ہے۔',
      },
      proofSources: [
        { label: 'GS1 Global Prefix Registry (729)', url: 'https://www.gs1.org/standards/id-keys/company-prefix' },
      ],
      localAlternativesPk: [],
      globalAlternatives: [],
      isIsraeliPrefix729: true,
    };
  }

  const candidates = [input.brand || '', input.productName || '']
    .map((s) => s.trim())
    .filter(Boolean);

  if (candidates.length > 0) {
    const combinedSpace = normalizeBrandToken(candidates.join(' '));
    const combinedSlug = normalizeBrandSlug(candidates.join(' '));
    const compiled = getCompiledBoycottEntries(corpus);

    for (let i = 0; i < compiled.length; i++) {
      const { company, terms } = compiled[i];
      for (let j = 0; j < terms.length; j++) {
        const term = terms[j];
        const matched = term.shortRe
          ? term.shortRe.test(combinedSpace)
          : combinedSpace.includes(term.space) || combinedSlug.includes(term.slug);

        if (matched) {
          const resolved = resolveCategoryAlternatives(
            company,
            term.raw,
            input.categoriesTags
          );
          return {
            status: 'BOYCOTT_LISTED',
            matchedBrand: term.raw,
            parentCompany: company.parentName || company.parentCompany,
            category: company.category,
            categoryId: resolved.categoryId,
            tieType: company.tieType,
            reason: company.reason,
            proofSources: company.proofSources,
            localAlternativesPk: resolved.localAlternativesPk,
            globalAlternatives: resolved.globalAlternatives,
            isIsraeliPrefix729: false,
          };
        }
      }
    }
  }

  return {
    status: 'NOT_LISTED',
    reason: {
      en: 'Not listed in Taffarus’s verified corporate boycott database.',
      ur: 'تفرس کے مصدقہ کارپوریٹ بائیکاٹ ڈیٹابیس میں شامل نہیں ہے۔',
    },
    proofSources: [],
    localAlternativesPk: [],
    globalAlternatives: [],
    isIsraeliPrefix729: false,
  };
}
