/**
 * Taffarus Tadabbur — Feature #3: Multilingual Offline Halal Search Index (<16ms Engine)
 *
 * Pre-indexes inverted prefix buckets across:
 *  - E-codes & INS codes ("E471", "e-471", "471", "INS 471", "e472e")
 *  - English canonical names & commercial label aliases
 *  - Urdu & Arabic script (diacritic & Alef/Ya/Heh folded)
 *  - Roman Urdu keywords & phonetic aliases ("charbi", "suar", "keeda", "sharab", "sirka", "haldi")
 *  - Global Halal certification bodies ("HMC", "SANHA", "HMA", "JAKIM", "IFANCA")
 */

import {
  AdditiveRecord,
  HalalCertifierRecord,
  HalalPackV1,
  HalalSearchHit,
  HalalSearchOptions,
  HalalSearchResultKind,
} from '../types/halal.types';

const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const NON_WORD_SPLIT_REGEX = /[^a-z0-9\u0600-\u06FF]+/g;

const ROMAN_URDU_HALAL_ALIASES: Readonly<Record<string, readonly string[]>> = {
  charbi: ['fat', 'tallow', 'lard', 'e471', 'glycerin', 'stearate', 'چربی'],
  suar: ['pork', 'porcine', 'lard', 'gelatin', 'خنزیر'],
  suwar: ['pork', 'porcine', 'lard', 'gelatin', 'خنزیر'],
  khinzeer: ['pork', 'porcine', 'lard', 'خنزیر'],
  khinzir: ['pork', 'porcine', 'lard', 'خنزیر'],
  keeda: ['carmine', 'cochineal', 'e120', 'shellac', 'e904', 'insect'],
  kida: ['carmine', 'cochineal', 'e120', 'shellac', 'e904', 'insect'],
  sharab: ['alcohol', 'wine', 'khamr', 'ethanol', 'e1510', 'شراب'],
  sirka: ['vinegar', 'acetic', 'e260', 'سرکہ'],
  haldi: ['curcumin', 'turmeric', 'e100', 'ہلدی'],
  haddi: ['bone', 'gelatin', 'e542', 'e441', 'ہڈی'],
  baal: ['cysteine', 'cystine', 'e920', 'e921', 'بال'],
  paneer: ['rennet', 'whey', 'cheese', 'پنیر'],
  tatri: ['citric', 'e330', 'ٹاٹری'],
  jelly: ['gelatin', 'e441', 'agar', 'e406', 'pectin', 'e440'],
  gummy: ['gelatin', 'e441', 'carmine', 'e120'],
  chips: ['e631', 'e627', 'e635', 'e621'],
  crisps: ['e631', 'e627', 'e635', 'e621'],
  chocolate: ['e476', 'e322', 'lecithin', 'whey', 'vanilla'],
  bread: ['e471', 'e472e', 'e481', 'e482', 'e920'],
};

export function normalizeHalalScriptText(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_REGEX, '')
    .replace(/[أإآٱٲٳٵ]/g, 'ا')
    .replace(/[ىیےئې]/g, 'ي')
    .replace(/[ةہھۃ]/g, 'ه')
    .replace(/ک/g, 'ك')
    .replace(/ؤ/g, 'و')
    .replace(/ں/g, 'ن')
    .replace(/['’`]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes E-code queries like "e-471", "E 471", "INS 471", "471" -> "e471"
 */
export function normalizeECodeQuery(raw: string): string | null {
  const cleaned = raw.trim().toLowerCase();
  const match = /^(?:e|ins)?[\s-]*(\d{3,4}[a-z]?)$/i.exec(cleaned);
  if (!match) return null;
  return `e${match[1].toLowerCase()}`;
}

function tokenize(normalized: string): string[] {
  if (!normalized) return [];
  return normalized.split(NON_WORD_SPLIT_REGEX).filter((t) => t.length > 0);
}

interface IndexedHalalDoc {
  docIndex: number;
  kind: HalalSearchResultKind;
  id: string;
  orderIndex: number;
  additive?: AdditiveRecord;
  certifier?: HalalCertifierRecord;
  eCodeNorm: string;
  insCodeNorm: string;
  nameEn: string;
  nameUr: string;
  nameAr: string;
  aliases: string[];
  keywords: string[];
  rulingText: string;
  allTokens: Set<string>;
}

const SCORE_WEIGHTS = {
  ecode_exact: 1200,
  ecode_prefix: 960,
  name_exact: 920,
  alias_exact: 860,
  name_prefix: 780,
  keyword_exact: 720,
  keyword_prefix: 600,
  name_substring: 480,
  ruling_text: 280,
} as const;

export class OfflineHalalSearchIndex {
  private docs: IndexedHalalDoc[] = [];
  private prefixBuckets = new Map<string, number[]>();

  constructor(pack?: Pick<HalalPackV1, 'additives' | 'certifiers'>) {
    if (pack) {
      this.build(pack.additives, pack.certifiers);
    }
  }

  build(
    additives: readonly AdditiveRecord[],
    certifiers: readonly HalalCertifierRecord[] = []
  ): void {
    this.docs = [];
    this.prefixBuckets.clear();

    const tempBuckets = new Map<string, Set<number>>();

    const addBucketToken = (token: string, docIdx: number) => {
      if (!token) return;
      const maxLen = Math.min(token.length, 4);
      for (let len = 1; len <= maxLen; len++) {
        const prefix = token.slice(0, len);
        let set = tempBuckets.get(prefix);
        if (!set) {
          set = new Set<number>();
          tempBuckets.set(prefix, set);
        }
        set.add(docIdx);
      }
    };

    const pushDoc = (doc: IndexedHalalDoc) => {
      const idx = this.docs.length;
      doc.docIndex = idx;
      this.docs.push(doc);
      for (const tok of doc.allTokens) {
        addBucketToken(tok, idx);
      }
    };

    for (const item of additives) {
      const eCodeNorm = item.eCode ? item.eCode.toLowerCase() : '';
      const insCodeNorm = item.insCode ? item.insCode.toLowerCase() : '';
      const nameEn = normalizeHalalScriptText(item.names.en);
      const nameUr = normalizeHalalScriptText(item.names.ur);
      const nameAr = normalizeHalalScriptText(item.names.ar ?? '');
      const aliases = item.names.aliases.map(normalizeHalalScriptText).filter(Boolean);
      const keywords = item.romanUrduKeywords.map(normalizeHalalScriptText).filter(Boolean);
      const rulingText = normalizeHalalScriptText(
        `${item.hanafiRuling.summary.en} ${item.hanafiRuling.summary.ur} ${item.hanafiRuling.sourceBook}`
      );

      const allTokens = new Set<string>([
        ...(eCodeNorm ? [eCodeNorm] : []),
        ...(insCodeNorm ? [insCodeNorm] : []),
        ...tokenize(nameEn),
        ...tokenize(nameUr),
        ...tokenize(nameAr),
        ...aliases.flatMap(tokenize),
        ...keywords.flatMap(tokenize),
        ...tokenize(rulingText),
        ...tokenize(item.category.replace(/_/g, ' ')),
      ]);

      pushDoc({
        docIndex: 0,
        kind: 'additive',
        id: item.id,
        orderIndex: item.orderIndex,
        additive: item,
        eCodeNorm,
        insCodeNorm,
        nameEn,
        nameUr,
        nameAr,
        aliases,
        keywords,
        rulingText,
        allTokens,
      });
    }

    for (const cert of certifiers) {
      const codeNorm = normalizeHalalScriptText(cert.code);
      const nameEn = normalizeHalalScriptText(cert.name.en);
      const nameUr = normalizeHalalScriptText(cert.name.ur);
      const aliases = [codeNorm, ...cert.labelAliases.map(normalizeHalalScriptText)].filter(
        Boolean
      );
      const keywords = [normalizeHalalScriptText(cert.countryOrRegion), codeNorm].filter(Boolean);
      const rulingText = normalizeHalalScriptText(
        `${cert.hanafiAlignmentNote.en} ${cert.hanafiAlignmentNote.ur} ${cert.stunningPolicy.en}`
      );

      const allTokens = new Set<string>([
        ...tokenize(codeNorm),
        ...tokenize(nameEn),
        ...tokenize(nameUr),
        ...aliases.flatMap(tokenize),
        ...keywords.flatMap(tokenize),
        ...tokenize(rulingText),
      ]);

      pushDoc({
        docIndex: 0,
        kind: 'certifier',
        id: cert.id,
        orderIndex: cert.orderIndex,
        certifier: cert,
        eCodeNorm: codeNorm,
        insCodeNorm: '',
        nameEn,
        nameUr,
        nameAr: '',
        aliases,
        keywords,
        rulingText,
        allTokens,
      });
    }

    for (const [prefix, set] of tempBuckets.entries()) {
      this.prefixBuckets.set(prefix, Array.from(set));
    }
  }

  get size(): number {
    return this.docs.length;
  }

  search(rawQuery: string, options: HalalSearchOptions = {}): HalalSearchHit[] {
    const normalizedQuery = normalizeHalalScriptText(rawQuery);
    if (!normalizedQuery) return [];

    const limit = options.limit ?? 50;
    const kindFilter = options.kind ?? 'all';
    const eCodeQuery = normalizeECodeQuery(rawQuery);
    const queryTokens = tokenize(normalizedQuery);

    const expandedAliases = new Set<string>();
    for (const tok of queryTokens) {
      const mapped = ROMAN_URDU_HALAL_ALIASES[tok];
      if (mapped) {
        for (const a of mapped) {
          expandedAliases.add(normalizeHalalScriptText(a));
        }
      }
    }

    const lookupTokens = new Set<string>([
      ...queryTokens,
      ...expandedAliases,
      ...(eCodeQuery ? [eCodeQuery, eCodeQuery.slice(1)] : []),
    ]);

    const candidateIndices = new Set<number>();
    for (const tok of lookupTokens) {
      const key = tok.slice(0, Math.min(tok.length, 4));
      const bucket = this.prefixBuckets.get(key);
      if (bucket) {
        for (let i = 0; i < bucket.length; i++) {
          candidateIndices.add(bucket[i]);
        }
      }
    }

    const hits: HalalSearchHit[] = [];

    for (const idx of candidateIndices) {
      const doc = this.docs[idx];
      if (kindFilter !== 'all' && doc.kind !== kindFilter) continue;
      if (options.status && doc.additive?.defaultStatus !== options.status) continue;
      if (options.category && doc.additive?.category !== options.category) continue;

      const hit = this.scoreDocument(doc, normalizedQuery, eCodeQuery, queryTokens, expandedAliases);
      if (hit) {
        hits.push(hit);
      }
    }

    hits.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const orderA = a.additive?.orderIndex ?? a.certifier?.orderIndex ?? 0;
      const orderB = b.additive?.orderIndex ?? b.certifier?.orderIndex ?? 0;
      return orderA - orderB;
    });

    return hits.slice(0, limit);
  }

  private scoreDocument(
    doc: IndexedHalalDoc,
    normQuery: string,
    eCodeQuery: string | null,
    queryTokens: string[],
    expandedAliases: Set<string>
  ): HalalSearchHit | null {
    let bestScore = 0;
    let bestField: HalalSearchHit['matchedField'] | null = null;

    const consider = (field: HalalSearchHit['matchedField'], score: number) => {
      if (score > bestScore) {
        bestScore = score;
        bestField = field;
      }
    };

    // 1. E-code / INS exact & prefix match
    if (eCodeQuery && doc.eCodeNorm) {
      const numericPart = eCodeQuery.slice(1);
      if (doc.eCodeNorm === eCodeQuery || doc.insCodeNorm === numericPart) {
        consider('ecode_exact', SCORE_WEIGHTS.ecode_exact);
      } else if (doc.eCodeNorm.startsWith(eCodeQuery) || doc.insCodeNorm.startsWith(numericPart)) {
        consider('ecode_prefix', SCORE_WEIGHTS.ecode_prefix);
      }
    } else if (doc.eCodeNorm && doc.eCodeNorm === normQuery) {
      consider('ecode_exact', SCORE_WEIGHTS.ecode_exact);
    }

    // 2. Name exact / prefix / substring
    if (doc.nameEn === normQuery || doc.nameUr === normQuery || (doc.nameAr && doc.nameAr === normQuery)) {
      consider('name_exact', SCORE_WEIGHTS.name_exact);
    } else if (
      doc.nameEn.startsWith(normQuery) ||
      doc.nameUr.startsWith(normQuery) ||
      (doc.nameAr && doc.nameAr.startsWith(normQuery))
    ) {
      consider('name_prefix', SCORE_WEIGHTS.name_prefix);
    } else if (
      doc.nameEn.includes(normQuery) ||
      doc.nameUr.includes(normQuery) ||
      (doc.nameAr && doc.nameAr.includes(normQuery))
    ) {
      consider('name_substring', SCORE_WEIGHTS.name_substring);
    }

    // 3. Aliases
    for (const alias of doc.aliases) {
      if (alias === normQuery) {
        consider('alias_exact', SCORE_WEIGHTS.alias_exact);
        break;
      }
      if (alias.startsWith(normQuery)) {
        consider('name_prefix', SCORE_WEIGHTS.name_prefix - 20);
      } else if (alias.includes(normQuery)) {
        consider('name_substring', SCORE_WEIGHTS.name_substring - 10);
      }
    }

    // 4. Roman Urdu keywords
    for (const kw of doc.keywords) {
      if (kw === normQuery) {
        consider('keyword_exact', SCORE_WEIGHTS.keyword_exact);
        break;
      }
      if (kw.startsWith(normQuery)) {
        consider('keyword_prefix', SCORE_WEIGHTS.keyword_prefix);
      }
    }

    // 5. Ruling text match
    if (doc.rulingText.includes(normQuery)) {
      consider('ruling_text', SCORE_WEIGHTS.ruling_text);
    }

    // 6. Multi-token & Roman Urdu semantic alias scoring
    let directHits = 0;
    for (const tok of queryTokens) {
      if (
        doc.allTokens.has(tok) ||
        doc.nameEn.includes(tok) ||
        doc.nameUr.includes(tok) ||
        doc.aliases.some((a) => a.includes(tok))
      ) {
        directHits++;
      }
    }
    if (queryTokens.length > 1 && directHits === queryTokens.length) {
      consider('name_substring', SCORE_WEIGHTS.name_substring);
    }

    if (expandedAliases.size > 0) {
      let aliasHits = 0;
      for (const alias of expandedAliases) {
        if (
          doc.eCodeNorm === alias ||
          doc.nameEn.includes(alias) ||
          doc.nameUr.includes(alias) ||
          doc.aliases.some((a) => a.includes(alias)) ||
          doc.keywords.some((k) => k === alias || k.startsWith(alias))
        ) {
          aliasHits++;
        }
      }
      if (aliasHits > 0) {
        consider('keyword_prefix', Math.min(710, 560 + aliasHits * 35));
      }
    }

    if (bestScore <= 0 || !bestField) {
      return null;
    }

    return {
      kind: doc.kind,
      id: doc.id,
      score: bestScore + directHits * 10,
      matchedField: bestField,
      additive: doc.additive,
      certifier: doc.certifier,
    };
  }
}
