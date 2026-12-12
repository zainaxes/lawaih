/**
 * Taffarus Tadabbur — Multilingual Synchronous Offline Search Index (<16ms Engine)
 *
 * Supports Arabic (with full Harakat/Tashkeel & Alef/Ta-Marbuta/Ya folding),
 * Urdu script normalization, English, and Roman Urdu phonetic aliases
 * ("safar", "neend", "nazar", "wuzu", "namaz", "shifa", etc.).
 *
 * Pre-indexes tokens & 2-3 char prefix buckets so queries across 500–2000+ items
 * execute synchronously well inside a single 16ms budget-Android frame.
 */

import {
  DuaItem,
  GuideRecord,
  IbadahPackV1,
  IbadahSearchHit,
  IbadahSearchOptions,
  IbadahSearchResultKind,
} from '../types/ibadah.types';

/** Arabic & Urdu diacritics, Quranic annotation marks, and tatweel. */
const ARABIC_DIACRITICS_REGEX = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const NON_WORD_SPLIT_REGEX = /[^a-z0-9\u0600-\u06FF]+/g;

/**
 * Phonetic & conceptual Roman Urdu -> Multilingual search expansion map.
 * Allows users typing common Roman Urdu terms to hit exact Duas and Guides instantly.
 */
const ROMAN_URDU_ALIAS_MAP: Readonly<Record<string, readonly string[]>> = {
  safar: ['travel', 'journey', 'ride', 'vehicle', 'sawari', 'سفر'],
  sawari: ['safar', 'travel', 'vehicle', 'ride'],
  neend: ['sleep', 'sleeping', 'bed', 'wake', 'waking', 'sone', 'uthne', 'نیند'],
  nind: ['neend', 'sleep', 'sleeping', 'bed', 'نیند'],
  sone: ['neend', 'sleep', 'bed', 'night', 'سونے'],
  sona: ['neend', 'sleep', 'bed', 'سونے'],
  uthne: ['wake', 'waking', 'morning', 'neend', 'اٹھنے'],
  nazar: ['evil', 'eye', 'ruqyah', 'manzil', 'protection', 'hasad', 'نظر'],
  nazrebad: ['nazar', 'evil', 'eye', 'ruqyah', 'manzil'],
  hasad: ['envy', 'nazar', 'protection', 'ruqyah', 'حسد'],
  jadu: ['magic', 'sihr', 'manzil', 'ruqyah', 'جادو'],
  wuzu: ['wudu', 'ablution', 'purification', 'وضو'],
  wazu: ['wudu', 'wuzu', 'ablution', 'purification', 'وضو'],
  wudu: ['wuzu', 'ablution', 'purification', 'وضو'],
  namaz: ['salah', 'salat', 'prayer', 'نماز'],
  namaaz: ['namaz', 'salah', 'prayer', 'نماز'],
  salah: ['namaz', 'salat', 'prayer', 'نماز'],
  salat: ['namaz', 'salah', 'prayer', 'نماز'],
  ghusl: ['ghusal', 'bath', 'purification', 'غسل'],
  ghusal: ['ghusl', 'bath', 'purification', 'غسل'],
  tayammum: ['tayamum', 'dry', 'ablution', 'تیمم'],
  tayamum: ['tayammum', 'dry', 'ablution', 'تیمم'],
  janazah: ['janaza', 'funeral', 'deceased', 'mayyat', 'جنازہ'],
  janaza: ['janazah', 'funeral', 'deceased', 'mayyat', 'جنازہ'],
  mayyat: ['janazah', 'funeral', 'deceased', 'میت'],
  shifa: ['cure', 'healing', 'illness', 'sick', 'pain', 'dard', 'bimari', 'شفا'],
  bimari: ['shifa', 'illness', 'sick', 'cure', 'healing', 'بیماری'],
  bemari: ['shifa', 'illness', 'sick', 'cure', 'healing', 'بیماری'],
  dard: ['pain', 'shifa', 'cure', 'rohani', 'درد'],
  durood: ['darood', 'salawat', 'ibrahimi', 'blessings', 'درود'],
  darood: ['durood', 'salawat', 'ibrahimi', 'blessings', 'درود'],
  istighfar: ['forgiveness', 'repentance', 'tauba', 'toba', 'maafi', 'استغفار'],
  tauba: ['istighfar', 'forgiveness', 'repentance', 'توبہ'],
  toba: ['istighfar', 'forgiveness', 'repentance', 'توبہ'],
  subah: ['morning', 'fajr', 'azkar', 'صبح'],
  suba: ['subah', 'morning', 'fajr', 'صبح'],
  shaam: ['evening', 'asr', 'maghrib', 'azkar', 'شام'],
  sham: ['shaam', 'evening', 'asr', 'maghrib', 'شام'],
  kalima: ['kalma', 'shahadah', 'iman', 'creed', 'کلمہ'],
  kalma: ['kalima', 'shahadah', 'iman', 'creed', 'کلمہ'],
  iman: ['kalima', 'mujmal', 'mufassal', 'faith', 'ایمان'],
  masjid: ['mosque', 'entering', 'leaving', 'مسجد'],
  khana: ['eating', 'food', 'meal', 'کھانا'],
  khane: ['khana', 'eating', 'food', 'meal', 'کھانے'],
  ghar: ['home', 'house', 'entering', 'leaving', 'گھر'],
  pareshani: ['distress', 'anxiety', 'grief', 'relief', 'musibat', 'پریشانی'],
  musibat: ['distress', 'calamity', 'relief', 'pareshani', 'مصیبت'],
  qarz: ['debt', 'rizq', 'sustenance', 'distress', 'قرض'],
  rizq: ['sustenance', 'provision', 'barakah', 'رزق'],
  manzil: ['ruqyah', 'protection', 'quran', '33', 'منزل'],
  kursi: ['ayatul', 'ayat', 'baqarah', '255', 'کرسی'],
  istikhara: ['guidance', 'decision', 'استخارہ'],
  witr: ['qunoot', 'isha', 'وتر'],
  tarawih: ['ramadan', 'ramazan', 'تراویح'],
  tahajjud: ['night', 'qiyam', 'تہجد'],
  umrah: ['umra', 'haramain', 'tawaf', 'sai', 'عمرہ'],
  hajj: ['haramain', 'pilgrimage', 'arafat', 'حج'],
};

/**
 * Normalizes Arabic & Urdu scripts for diacritic-insensitive and orthography-tolerant matching.
 * Strips Harakat/Tashkeel & Tatweel; folds Alef, Ta-Marbuta/Urdu Heh, Ya/Urdu Yeh, Kaf, Noon Ghunna.
 */
export function normalizeArabicUrduText(input: string): string {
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
    .replace(/['’`\-_]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes Latin / Roman Urdu text, collapsing apostrophes/hyphens and softening
 * common Roman Urdu vowel doublings (e.g., "namaaz" -> "namaz", "shaam" -> "sham").
 */
export function normalizeLatinPhonetic(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`\-_]/g, '')
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/uu+/g, 'u')
    .replace(/\s+/g, ' ')
    .trim();
}

function tokenizeNormalized(normalized: string): string[] {
  if (!normalized) return [];
  return normalized
    .split(NON_WORD_SPLIT_REGEX)
    .filter((tok) => tok.length > 0);
}

interface IndexedDocument {
  docIndex: number;
  kind: IbadahSearchResultKind;
  id: string;
  orderIndex: number;
  dua?: DuaItem;
  guide?: GuideRecord;
  titleEn: string;
  titleUr: string;
  titlePhonetic: string;
  keywords: string[];
  keywordsPhonetic: string[];
  arabic: string;
  translationUr: string;
  translationEn: string;
  transliteration: string;
  transliterationPhonetic: string;
  citation: string;
  allTokens: Set<string>;
}

const MATCH_SCORE_WEIGHTS = {
  title_exact: 1000,
  title_prefix: 820,
  keyword_exact: 760,
  keyword_prefix: 640,
  title_substring: 520,
  translation: 380,
  arabic: 340,
  transliteration: 260,
  citation: 180,
} as const;

export class OfflineIbadahSearchIndex {
  private docs: IndexedDocument[] = [];
  private prefixBuckets = new Map<string, number[]>();

  constructor(pack?: Pick<IbadahPackV1, 'duas' | 'guides'>) {
    if (pack) {
      this.build(pack.duas, pack.guides);
    }
  }

  /**
   * Synchronously builds the in-memory inverted prefix index for all Duas and Guides.
   */
  build(duas: readonly DuaItem[], guides: readonly GuideRecord[] = []): void {
    this.docs = [];
    this.prefixBuckets.clear();

    const tempBuckets = new Map<string, Set<number>>();

    const addBucketToken = (token: string, docIdx: number) => {
      if (!token) return;
      const maxPrefixLen = Math.min(token.length, 4);
      for (let len = 1; len <= maxPrefixLen; len++) {
        const prefix = token.slice(0, len);
        let set = tempBuckets.get(prefix);
        if (!set) {
          set = new Set<number>();
          tempBuckets.set(prefix, set);
        }
        set.add(docIdx);
      }
    };

    const pushDoc = (doc: IndexedDocument) => {
      const idx = this.docs.length;
      doc.docIndex = idx;
      this.docs.push(doc);

      for (const tok of doc.allTokens) {
        addBucketToken(tok, idx);
      }
    };

    for (const dua of duas) {
      const titleEn = normalizeArabicUrduText(dua.title.en);
      const titleUr = normalizeArabicUrduText(dua.title.ur);
      const titlePhonetic = normalizeLatinPhonetic(dua.title.en);
      const keywords = (dua.romanUrduKeywords || []).map(normalizeArabicUrduText).filter(Boolean);
      const keywordsPhonetic = (dua.romanUrduKeywords || [])
        .map(normalizeLatinPhonetic)
        .filter(Boolean);
      const arabic = normalizeArabicUrduText(dua.arabic ?? '');
      const translationUr = normalizeArabicUrduText(dua.translation.ur);
      const translationEn = normalizeArabicUrduText(dua.translation.en);
      const transliteration = normalizeArabicUrduText(dua.transliteration);
      const transliterationPhonetic = normalizeLatinPhonetic(dua.transliteration);
      const citation = normalizeArabicUrduText(
        `${dua.citation.sourceBook} ${dua.citation.referenceDetail ?? ''}`
      );

      const allTokens = new Set<string>([
        ...tokenizeNormalized(titleEn),
        ...tokenizeNormalized(titleUr),
        ...tokenizeNormalized(titlePhonetic),
        ...keywords.flatMap(tokenizeNormalized),
        ...keywordsPhonetic.flatMap(tokenizeNormalized),
        ...tokenizeNormalized(arabic),
        ...tokenizeNormalized(translationUr),
        ...tokenizeNormalized(translationEn),
        ...tokenizeNormalized(transliteration),
        ...tokenizeNormalized(transliterationPhonetic),
        ...tokenizeNormalized(citation),
        ...tokenizeNormalized(normalizeArabicUrduText(dua.categoryId.replace(/_/g, ' '))),
      ]);

      pushDoc({
        docIndex: 0,
        kind: 'dua',
        id: dua.id,
        orderIndex: dua.orderIndex,
        dua,
        titleEn,
        titleUr,
        titlePhonetic,
        keywords,
        keywordsPhonetic,
        arabic,
        translationUr,
        translationEn,
        transliteration,
        transliterationPhonetic,
        citation,
        allTokens,
      });
    }

    for (const guide of guides) {
      const titleEn = normalizeArabicUrduText(guide.title.en);
      const titleUr = normalizeArabicUrduText(guide.title.ur);
      const titlePhonetic = normalizeLatinPhonetic(guide.title.en);

      const stepHeadingsUr: string[] = [];
      const stepHeadingsEn: string[] = [];
      const stepArabic: string[] = [];
      const stepTranslit: string[] = [];

      for (const variant of Object.values(guide.variants || {})) {
        if (!variant) continue;
        for (const step of variant.steps || []) {
          stepHeadingsEn.push(step.heading.en, step.instruction.en);
          stepHeadingsUr.push(step.heading.ur, step.instruction.ur);
          if (step.arabic) stepArabic.push(step.arabic);
          if (step.transliteration) stepTranslit.push(step.transliteration);
        }
      }

      const idSlug = normalizeArabicUrduText(guide.id.replace(/_/g, ' '));
      const keywords = [
        idSlug,
        normalizeArabicUrduText(guide.group.replace(/_/g, ' ')),
        ...(ROMAN_URDU_ALIAS_MAP[guide.id] ?? []).map(normalizeArabicUrduText),
      ].filter(Boolean);
      const keywordsPhonetic = keywords.map(normalizeLatinPhonetic).filter(Boolean);

      const arabic = normalizeArabicUrduText(stepArabic.join(' '));
      const translationUr = normalizeArabicUrduText(stepHeadingsUr.join(' '));
      const translationEn = normalizeArabicUrduText(stepHeadingsEn.join(' '));
      const transliteration = normalizeArabicUrduText(stepTranslit.join(' '));
      const transliterationPhonetic = normalizeLatinPhonetic(stepTranslit.join(' '));

      const allTokens = new Set<string>([
        ...tokenizeNormalized(titleEn),
        ...tokenizeNormalized(titleUr),
        ...tokenizeNormalized(titlePhonetic),
        ...keywords.flatMap(tokenizeNormalized),
        ...keywordsPhonetic.flatMap(tokenizeNormalized),
        ...tokenizeNormalized(arabic),
        ...tokenizeNormalized(translationUr),
        ...tokenizeNormalized(translationEn),
        ...tokenizeNormalized(transliteration),
        ...tokenizeNormalized(transliterationPhonetic),
      ]);

      pushDoc({
        docIndex: 0,
        kind: 'guide',
        id: guide.id,
        orderIndex: guide.orderIndex,
        guide,
        titleEn,
        titleUr,
        titlePhonetic,
        keywords,
        keywordsPhonetic,
        arabic,
        translationUr,
        translationEn,
        transliteration,
        transliterationPhonetic,
        citation: '',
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

  /**
   * Executes synchronous multilingual search across all indexed Duas and Guides.
   * Designed to complete in < 16ms even across 500–2000+ entries.
   */
  search(rawQuery: string, options: IbadahSearchOptions = {}): IbadahSearchHit[] {
    const normalizedQuery = normalizeArabicUrduText(rawQuery);
    const phoneticQuery = normalizeLatinPhonetic(rawQuery);
    const limit = options.limit ?? 50;
    const kindFilter = options.kind ?? 'all';

    if (!normalizedQuery) {
      return [];
    }

    const queryTokens = tokenizeNormalized(normalizedQuery);
    const phoneticTokens = tokenizeNormalized(phoneticQuery);

    // Gather expanded phonetic aliases for Roman Urdu queries
    const expandedAliases = new Set<string>();
    for (const tok of [...queryTokens, ...phoneticTokens]) {
      const mapped = ROMAN_URDU_ALIAS_MAP[tok];
      if (mapped) {
        for (const alias of mapped) {
          expandedAliases.add(normalizeArabicUrduText(alias));
        }
      }
    }

    // Fast candidate lookup via inverted prefix buckets
    const candidateIndices = new Set<number>();
    const lookupTokens = new Set<string>([
      ...queryTokens,
      ...phoneticTokens,
      ...expandedAliases,
    ]);

    for (const tok of lookupTokens) {
      const key = tok.slice(0, Math.min(tok.length, 4));
      const bucket = this.prefixBuckets.get(key);
      if (bucket) {
        for (let i = 0; i < bucket.length; i++) {
          candidateIndices.add(bucket[i]);
        }
      }
    }

    const hits: IbadahSearchHit[] = [];

    for (const idx of candidateIndices) {
      const doc = this.docs[idx];
      if (kindFilter !== 'all' && doc.kind !== kindFilter) continue;
      if (options.categoryId && doc.dua?.categoryId !== options.categoryId) continue;
      if (options.timeContext && doc.dua?.timeContext !== options.timeContext) continue;

      const evaluated = this.scoreDocument(
        doc,
        normalizedQuery,
        phoneticQuery,
        queryTokens,
        phoneticTokens,
        expandedAliases
      );
      if (evaluated) {
        hits.push(evaluated);
      }
    }

    hits.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const orderA = a.dua?.orderIndex ?? a.guide?.orderIndex ?? 0;
      const orderB = b.dua?.orderIndex ?? b.guide?.orderIndex ?? 0;
      return orderA - orderB;
    });

    return hits.slice(0, limit);
  }

  private scoreDocument(
    doc: IndexedDocument,
    normQuery: string,
    phoneticQuery: string,
    queryTokens: string[],
    phoneticTokens: string[],
    expandedAliases: Set<string>
  ): IbadahSearchHit | null {
    let bestScore = 0;
    let bestField: IbadahSearchHit['matchedField'] | null = null;

    const consider = (field: IbadahSearchHit['matchedField'], score: number) => {
      if (score > bestScore) {
        bestScore = score;
        bestField = field;
      }
    };

    // 1. Exact title match (EN or UR or phonetic)
    if (
      doc.titleEn === normQuery ||
      doc.titleUr === normQuery ||
      (phoneticQuery.length > 0 && doc.titlePhonetic === phoneticQuery)
    ) {
      consider('title_exact', MATCH_SCORE_WEIGHTS.title_exact);
    }

    // 2. Prefix title match
    if (
      doc.titleEn.startsWith(normQuery) ||
      doc.titleUr.startsWith(normQuery) ||
      (phoneticQuery.length > 0 && doc.titlePhonetic.startsWith(phoneticQuery))
    ) {
      consider('title_prefix', MATCH_SCORE_WEIGHTS.title_prefix);
    }

    // 3. Roman Urdu keyword exact / prefix match
    for (let i = 0; i < doc.keywords.length; i++) {
      const kw = doc.keywords[i];
      const kwPhon = doc.keywordsPhonetic[i] ?? '';
      if (kw === normQuery || (phoneticQuery && kwPhon === phoneticQuery)) {
        consider('keyword_exact', MATCH_SCORE_WEIGHTS.keyword_exact);
        break;
      }
      if (kw.startsWith(normQuery) || (phoneticQuery && kwPhon.startsWith(phoneticQuery))) {
        consider('keyword_prefix', MATCH_SCORE_WEIGHTS.keyword_prefix);
      }
    }

    // 4. Title substring match
    if (
      doc.titleEn.includes(normQuery) ||
      doc.titleUr.includes(normQuery) ||
      (phoneticQuery.length > 0 && doc.titlePhonetic.includes(phoneticQuery))
    ) {
      consider('title_substring', MATCH_SCORE_WEIGHTS.title_substring);
    }

    // 5. Translation match (Urdu or English)
    if (doc.translationUr.includes(normQuery) || doc.translationEn.includes(normQuery)) {
      consider('translation', MATCH_SCORE_WEIGHTS.translation);
    }

    // 6. Arabic normalized match (diacritic-insensitive)
    if (doc.arabic && doc.arabic.includes(normQuery)) {
      consider('arabic', MATCH_SCORE_WEIGHTS.arabic);
    }

    // 7. Transliteration match
    if (
      doc.transliteration.includes(normQuery) ||
      (phoneticQuery.length > 0 && doc.transliterationPhonetic.includes(phoneticQuery))
    ) {
      consider('transliteration', MATCH_SCORE_WEIGHTS.transliteration);
    }

    // 8. Citation match
    if (doc.citation && doc.citation.includes(normQuery)) {
      consider('citation', MATCH_SCORE_WEIGHTS.citation);
    }

    // 9. Multi-token & Roman Urdu phonetic alias scoring
    let matchedDirectTokens = 0;
    for (let i = 0; i < queryTokens.length; i++) {
      const qTok = queryTokens[i];
      const pTok = phoneticTokens[i] ?? qTok;
      if (
        doc.allTokens.has(qTok) ||
        doc.allTokens.has(pTok) ||
        doc.titleEn.includes(qTok) ||
        doc.titleUr.includes(qTok) ||
        doc.arabic.includes(qTok) ||
        doc.translationUr.includes(qTok) ||
        doc.translationEn.includes(qTok) ||
        doc.keywords.some((k) => k.startsWith(qTok)) ||
        doc.keywordsPhonetic.some((k) => k.startsWith(pTok))
      ) {
        matchedDirectTokens++;
      }
    }

    if (queryTokens.length > 1 && matchedDirectTokens === queryTokens.length) {
      consider('title_substring', MATCH_SCORE_WEIGHTS.title_substring - 20);
    } else if (matchedDirectTokens > 0 && bestScore === 0) {
      const ratio = matchedDirectTokens / queryTokens.length;
      consider('translation', Math.round(MATCH_SCORE_WEIGHTS.translation * ratio));
    }

    if (expandedAliases.size > 0) {
      let aliasHits = 0;
      for (const alias of expandedAliases) {
        if (
          doc.titleEn.includes(alias) ||
          doc.titleUr.includes(alias) ||
          doc.keywords.some((k) => k === alias || k.startsWith(alias)) ||
          doc.translationEn.includes(alias) ||
          doc.translationUr.includes(alias)
        ) {
          aliasHits++;
        }
      }
      if (aliasHits > 0) {
        // Alias match ranks just under direct keyword exact but cleanly surfaces Roman Urdu queries
        const aliasScore = Math.min(700, 560 + aliasHits * 35);
        consider('keyword_prefix', aliasScore);
      }
    }

    if (bestScore <= 0 || !bestField) {
      return null;
    }

    // Slight boost for full multi-token coverage
    const coverageBonus = matchedDirectTokens * 15;

    return {
      kind: doc.kind,
      id: doc.id,
      score: bestScore + coverageBonus,
      matchedField: bestField,
      dua: doc.dua,
      guide: doc.guide,
    };
  }
}
