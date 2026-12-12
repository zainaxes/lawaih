/**
 * Taffarus Unified Audio Identifier — Worker Text Normalization & Token Utilities
 *
 * Pure functions shared by Path A (Noisy Quran Corpus Matcher) and Path B
 * (Taffarus Ecosystem Catalog Matcher).
 */

const ARABIC_DIACRITICS_RE =
  /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u08D3-\u08FF\u0640]/g;

const NON_WORD_RE = /[^\p{L}\p{N}\s]+/gu;

const FILLER_TOKENS = new Set([
  'um',
  'uh',
  'umm',
  'ah',
  'hmm',
  'oh',
  'ya',
  'the',
  'and',
  'or',
  'a',
  'an',
  'to',
  'of',
  'in',
  'is',
  'it',
  'ke',
  'ki',
  'ka',
  'ko',
  'se',
  'pe',
  'par',
  'hai',
  'hain',
  'ho',
  'mein',
  'me',
  'aur',
  'bhi',
  'ye',
  'yeh',
  'wo',
  'woh',
  'نے',
  'کو',
  'سے',
  'کا',
  'کی',
  'کے',
  'میں',
  'ہے',
  'ہیں',
  'ہو',
  'پہ',
  'پر',
  'اور',
  'بھی',
  'یہ',
  'وہ',
]);

/**
 * Normalizes Arabic Quranic scripture & noisy Whisper Arabic output into a uniform
 * diacritic-stripped, Alef/Ya/Ta-Marbuta canonical form for 3-gram + Levenshtein matching.
 */
export function normalizeQuranArabic(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىيئ]/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ة/g, 'ه')
    .replace(/[^\u0621-\u064A\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Normalizes Urdu / Arabic / English / Roman-Urdu transcripts & catalog metadata.
 */
export function normalizeEcosystemText(input: string): string {
  if (!input) return '';
  return input
    .normalize('NFKC')
    .toLowerCase()
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىيئېے]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[ۀةہ]/g, 'ہ')
    .replace(NON_WORD_RE, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extracts meaningful content words (strips noise, 1-char artifacts, and filler tokens).
 */
export function extractMeaningfulTokens(input: string): string[] {
  const norm = normalizeEcosystemText(input);
  if (!norm) return [];
  const raw = norm.split(' ').filter(Boolean);
  const meaningful = raw.filter((w) => w.length >= 2 && !FILLER_TOKENS.has(w));
  return meaningful.length > 0 ? meaningful : raw.filter((w) => w.length >= 2);
}

/**
 * Counts meaningful words for the early `< 3` words no_speech guard.
 */
export function countMeaningfulWords(input: string): number {
  const norm = normalizeEcosystemText(input);
  if (!norm) return 0;
  const words = norm.split(' ').filter((w) => w.length >= 2 && !FILLER_TOKENS.has(w));
  return words.length;
}

/**
 * Produces a clean, concise query string (`cleaned_query`) for downstream Phase 3 handoff.
 */
export function cleanTranscriptQuery(input: string): string {
  const tokens = extractMeaningfulTokens(input);
  const deduped: string[] = [];
  for (const tok of tokens) {
    if (deduped[deduped.length - 1] !== tok) {
      deduped.push(tok);
    }
    if (deduped.length >= 12) break;
  }
  return deduped.join(' ').trim();
}

/**
 * Heuristic detector: true when transcript is predominantly Arabic script or detected as `ar`.
 */
export function isArabicScriptTranscript(transcript: string, detectedLang?: string): boolean {
  const lang = String(detectedLang || '').toLowerCase();
  if (lang === 'ar' || lang === 'arabic') return true;
  if (!transcript) return false;

  const urduSpecific = /[پچژڈڑگںھٹہئے]/u.test(transcript);
  if (urduSpecific) return false;

  const arabicChars = (transcript.match(/[\u0621-\u064A]/g) || []).length;
  const nonSpaceChars = transcript.replace(/\s+/g, '').length;
  return nonSpaceChars > 0 && arabicChars / nonSpaceChars >= 0.6;
}

/**
 * Strictly sanitizes a search token before embedding into a PostgREST `ilike` filter.
 */
export function sanitizePostgrestToken(raw: string): string {
  return String(raw || '')
    .replace(/[,().*%\\'"`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
}

/**
 * Builds a Set of character N-grams (default 3-grams) from a normalized string.
 */
export function buildCharNgrams(text: string, n = 3): Set<string> {
  const clean = text.replace(/\s+/g, ' ').trim();
  const grams = new Set<string>();
  if (clean.length < n) {
    if (clean.length > 0) grams.add(clean);
    return grams;
  }
  for (let i = 0; i <= clean.length - n; i += 1) {
    grams.add(clean.slice(i, i + n));
  }
  return grams;
}

/**
 * Sorensen-Dice coefficient between two character N-gram sets (0..1).
 */
export function diceSimilarity(a: Set<string>, b: Set<string>): number {
  if (a.size === 0 || b.size === 0) return 0;
  let intersect = 0;
  const [small, big] = a.size <= b.size ? [a, b] : [b, a];
  for (const gram of small) {
    if (big.has(gram)) intersect += 1;
  }
  return (2 * intersect) / (a.size + b.size);
}
