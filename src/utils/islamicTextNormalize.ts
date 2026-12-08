/**
 * Multilingual Islamic Text Normalization & Fuzzy Matching Utility
 * Handles Arabic tashkeel/diacritics, أ/إ/آ→ا, ة/ہ/ھ→ه, ی/ي/ى→ي,
 * optional ال prefix, Latin doubled vowels (Quraan→quran), Surah/topic aliases,
 * and pg_trgm-equivalent trigram fuzzy matching.
 */

const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;
const ARABIC_AL_PREFIX_RE = /(^|\s)ال(?=[\u0600-\u06FF]{2,})/g;

const SCRIPT_CHAR_MAP: Record<string, string> = {
  أ: 'ا',
  إ: 'ا',
  آ: 'ا',
  ٱ: 'ا',
  ة: 'ه',
  ہ: 'ه',
  ھ: 'ه',
  ۀ: 'ه',
  ی: 'ي',
  ى: 'ي',
  ئ: 'ي',
  ک: 'ك',
};

const SCRIPT_CHAR_RE = /[أإآٱةہھۀییىئک]/g;

const CANONICAL_ISLAMIC_SYNONYMS: string[][] = [
  ['فاتحه', 'fatiha', 'fateha', 'fatihah'],
  ['قران', 'quran', 'qoran', 'kuran', 'koran'],
  ['يس', 'ياسين', 'yasin', 'yaseen'],
  ['كهف', 'kahf', 'kahaf'],
  ['رحمن', 'rahman', 'rehman'],
  ['ملك', 'mulk'],
  ['بقره', 'baqara', 'baqarah'],
  ['اخلاص', 'ikhlas', 'ekhlas'],
  ['نعت', 'naat', 'nat'],
  ['نشيد', 'nasheed', 'nashid'],
  ['بيان', 'bayan', 'byan', 'lecture'],
  ['تفسير', 'tafsir', 'tafseer'],
  ['حديث', 'hadith', 'hadis', 'hadees'],
  ['درود', 'durood', 'durud', 'salawat', 'salat'],
  ['رمضان', 'ramadan', 'ramazan'],
  ['اذكار', 'azkar', 'adhkar', 'zikr', 'dhikr'],
];

const SYNONYM_LOOKUP = new Map<string, string[]>();
for (const group of CANONICAL_ISLAMIC_SYNONYMS) {
  for (const term of group) {
    SYNONYM_LOOKUP.set(term, group);
  }
}

export function normalizeIslamicText(input?: string | null): string {
  if (!input) return '';
  const stripped = String(input)
    .toLowerCase()
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(SCRIPT_CHAR_RE, (ch) => SCRIPT_CHAR_MAP[ch] || ch)
    .replace(ARABIC_AL_PREFIX_RE, '$1')
    .replace(/aa/g, 'a')
    .replace(/ee/g, 'i')
    .replace(/oo/g, 'u')
    .replace(/uu/g, 'u')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return stripped;
}

function buildTrigrams(str: string): Set<string> {
  const padded = `  ${str} `;
  const set = new Set<string>();
  for (let i = 0; i <= padded.length - 3; i += 1) {
    set.add(padded.slice(i, i + 3));
  }
  return set;
}

export function trigramSimilarity(a: string, b: string): number {
  const na = normalizeIslamicText(a);
  const nb = normalizeIslamicText(b);
  if (!na || !nb) return 0;
  if (na === nb) return 1;
  const ta = buildTrigrams(na);
  const tb = buildTrigrams(nb);
  let shared = 0;
  ta.forEach((gram) => {
    if (tb.has(gram)) shared += 1;
  });
  return (2 * shared) / (ta.size + tb.size);
}

function isWithinEditDistanceOne(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  if (a === b) return true;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1;
      j += 1;
    } else {
      edits += 1;
      if (edits > 1) return false;
      if (a.length > b.length) i += 1;
      else if (b.length > a.length) j += 1;
      else {
        i += 1;
        j += 1;
      }
    }
  }
  if (i < a.length || j < b.length) edits += 1;
  return edits <= 1;
}

export function expandIslamicQueryVariants(rawQuery: string): string[] {
  const clean = (rawQuery || '').trim();
  if (!clean) return [];
  const norm = normalizeIslamicText(clean);
  const out = new Set<string>([clean]);
  if (norm && norm !== clean.toLowerCase()) out.add(norm);

  const tokens = norm.split(' ').filter(Boolean);
  for (const tok of tokens) {
    const group = SYNONYM_LOOKUP.get(tok);
    if (group) {
      group.forEach((syn) => out.add(syn));
    }
    if (tok.startsWith('al') && tok.length > 3) {
      const bare = tok.slice(2);
      out.add(bare);
      SYNONYM_LOOKUP.get(bare)?.forEach((syn) => out.add(syn));
    }
  }

  return Array.from(out);
}

/**
 * Returns a relevance score >= 0 (0 = no match).
 * Supports normalized Arabic/Urdu scripts (diacritics + ال + ہ/ة/ي/ی),
 * bidirectional Surah/topic aliases (فاتحہ <-> fatiha, Quraan <-> quran),
 * and pg_trgm-style similarity (>= 0.3) / 1-edit typo tolerance.
 */
export function scoreIslamicMatch(haystack: string, rawQuery: string): number {
  const normQ = normalizeIslamicText(rawQuery);
  const normH = normalizeIslamicText(haystack);
  if (!normQ || !normH) return 0;

  const qTokens = normQ.split(' ').filter(Boolean);
  const hTokens = normH.split(' ').filter(Boolean);

  if (normH === normQ) return 1.0;

  // Strict whole-word & prefix matches strictly outrank mid-word substrings
  if (qTokens.length === 1) {
    if (hTokens.includes(normQ)) return 0.97;
    if (normH.startsWith(normQ) && hTokens[0]?.startsWith(normQ)) return 0.94;
    if (hTokens.some((ht) => ht.startsWith(normQ))) return 0.91;
  } else {
    if (normH.startsWith(normQ)) return 0.96;
    if (qTokens.every((qt) => hTokens.includes(qt))) return 0.95;
    if (qTokens.every((qt) => hTokens.some((ht) => ht.startsWith(qt)))) return 0.9;
    if (normH.includes(normQ)) return 0.88;
  }

  // Synonym / cross-script matching for Arabic <-> Latin queries (e.g. فاتحہ <-> Fatihah)
  const variants = expandIslamicQueryVariants(rawQuery)
    .map((v) => normalizeIslamicText(v))
    .filter((v) => v.length >= 2 && v !== normQ);

  for (const variant of variants) {
    const vTokens = variant.split(' ').filter(Boolean);
    if (vTokens.length === 1) {
      if (hTokens.includes(variant)) return 0.87;
      if (hTokens.some((ht) => ht.startsWith(variant))) return 0.84;
      if (variant.length >= 4 && hTokens.some((ht) => ht.includes(variant))) return 0.42;
    } else if (normH.includes(variant)) {
      return 0.85;
    }
  }

  // Only allow mid-word substring matches for >=4 char normalized queries so short roots
  // like "naat" ("nat") never falsely match "Sunnat" / "Jannat" at parity with exact words.
  if (normQ.length >= 4 && normH.includes(normQ)) {
    return 0.38;
  }

  if (qTokens.length > 1 && qTokens.every((qt) => hTokens.some((ht) => ht.startsWith(qt) || (qt.length >= 4 && ht.includes(qt))))) {
    return 0.8;
  }

  // Only apply fuzzy trigram / edit-distance tolerance for queries >= 3 chars
  if (normQ.length < 3) return 0;

  let bestFuzzy = 0;
  const simFull = trigramSimilarity(normQ, normH);
  if (simFull >= 0.42) bestFuzzy = Math.max(bestFuzzy, Math.min(0.68, simFull));

  for (const qt of qTokens) {
    if (qt.length < 3) continue;
    for (const ht of hTokens) {
      if (ht === qt) {
        bestFuzzy = Math.max(bestFuzzy, 0.96);
        continue;
      }
      if (ht.startsWith(qt)) {
        bestFuzzy = Math.max(bestFuzzy, 0.9);
        continue;
      }
      if (qt.length >= 4 && (ht.includes(qt) || (qt.includes(ht) && ht.length >= 4))) {
        bestFuzzy = Math.max(bestFuzzy, 0.36);
        continue;
      }
      if (qt.length >= 4 && ht.length >= 4 && isWithinEditDistanceOne(qt, ht)) {
        bestFuzzy = Math.max(bestFuzzy, 0.74);
        continue;
      }
      const tokenSim = trigramSimilarity(qt, ht);
      if (tokenSim >= 0.44) {
        bestFuzzy = Math.max(bestFuzzy, Math.min(0.65, tokenSim));
      }
    }
  }

  return bestFuzzy >= 0.35 ? bestFuzzy : 0;
}
