/**
 * Taffarus Tadabbur Phase 5 — Hadith Sanctuary & Sihah Sitta Book Reader Types
 *
 * Mirrors Phase 3 `/api/tadabbur/hadith/*` Worker responses plus pure citation,
 * classical Sunni grading guard, and persisted script preference helpers.
 */

export type HadithPortion = 'aqeedah_foundations' | 'everyday_sunnah';
export type HadithClassicalGrade = 'Sahih' | 'Hasan' | 'Daif';
export type HadithMatchConfidence = 'EXACT' | 'RELATED' | 'NO_MATCH';
export type HadithScriptMode = 'ar_en' | 'ar_ur' | 'all';

export interface HadithBook {
  slug: string;
  title_en: string;
  title_ur: string;
  title_ar: string;
  compiler_en: string;
  compiler_ur: string;
  collection_tier: 1 | 2;
  total_hadiths: number;
  cover_accent_color: string;
  display_order: number;
  is_published: boolean;
}

export interface HadithTopic {
  slug: string;
  portion: HadithPortion;
  label_en: string;
  label_ur: string;
  subtitle_en: string;
  accent_color: string;
  display_order: number;
}

export interface HadithChapter {
  id: string;
  book_slug: string;
  chapter_number: number;
  title_en: string;
  title_ur: string | null;
  title_ar: string | null;
  hadith_count: number;
  published_count?: number;
}

export interface HadithEntry {
  id: string;
  book_slug: string;
  book_title_en: string | null;
  book_title_ur: string | null;
  book_title_ar: string | null;
  chapter_id: string | null;
  chapter_number: number | null;
  chapter_title_en: string | null;
  chapter_title_ur: string | null;
  chapter_title_ar: string | null;
  hadith_number: string;
  hadith_number_int: number;
  narrator_en: string | null;
  narrator_ur: string | null;
  text_arabic: string;
  text_urdu: string | null;
  text_english: string | null;
  classical_grade: HadithClassicalGrade | null;
  classical_grader: string | null;
  portion_tag: HadithPortion | null;
  topic_slug: string | null;
  is_featured: boolean;
  arabic_sha256: string | null;
  verification_status: 'draft' | 'verified' | 'published';
  updated_at: number;
  user_queries_text?: string;
}

export interface HadithMetaResponse {
  ok: boolean;
  corpus_version: string;
  cache_hit?: boolean;
  books: HadithBook[];
  portion1_topics: HadithTopic[];
  portion2_topics: HadithTopic[];
  featured_foundations: HadithEntry[];
}

export interface HadithSearchResponse {
  ok: boolean;
  corpus_version?: string;
  cache_hit?: boolean;
  exact_citation_matched: boolean;
  match_confidence: HadithMatchConfidence;
  results: HadithEntry[];
}

export interface HadithBookChaptersResponse {
  ok: boolean;
  book: HadithBook;
  chapters: HadithChapter[];
}

export interface HadithChapterEntriesResponse {
  ok: boolean;
  book_slug: string;
  chapter: HadithChapter;
  page: number;
  limit: number;
  total: number;
  total_pages: number;
  results: HadithEntry[];
}

export interface HadithEntryResponse {
  ok: boolean;
  entry: HadithEntry;
}

const SCRIPT_STORAGE_KEY = 'lawaih_tadabbur_hadith_script_v1';
const SCRIPT_CHANGE_EVENT = 'lawaih-hadith-script-change';

const DENYLISTED_GRADER_RE =
  /albani|albānī|zubair|darussalam|shuaib|arnaut|arna'ut|salafi|wahhabi/i;

/**
 * Defense-in-depth UI guard: strictly renders classical Sunni grading only when
 * `classical_grade` is non-null AND neither grade nor grader contains any
 * denylisted modern grader string.
 */
export function formatClassicalGradingLabel(
  entry: Pick<HadithEntry, 'classical_grade' | 'classical_grader'>
): string | null {
  if (!entry.classical_grade) return null;
  if (DENYLISTED_GRADER_RE.test(entry.classical_grade)) return null;
  const grader = (entry.classical_grader || '').trim();
  if (grader && DENYLISTED_GRADER_RE.test(grader)) return null;
  return grader ? `${entry.classical_grade} · ${grader}` : entry.classical_grade;
}

export function formatHadithCitation(
  entry: Pick<HadithEntry, 'book_title_en' | 'book_slug' | 'hadith_number'>
): string {
  const title = entry.book_title_en || entry.book_slug;
  return `${title} · Hadith #${entry.hadith_number}`;
}

export function formatHadithCopyText(entry: HadithEntry): string {
  const lines: string[] = [formatHadithCitation(entry)];
  const grade = formatClassicalGradingLabel(entry);
  if (grade) lines.push(`Grading: ${grade}`);
  if (entry.narrator_en) lines.push(entry.narrator_en);
  if (entry.text_arabic) lines.push(entry.text_arabic);
  if (entry.text_english) lines.push(entry.text_english);
  if (entry.text_urdu) lines.push(entry.text_urdu);
  return lines.join('\n\n');
}

const BOOK_CITATION_ALIASES: ReadonlyArray<[RegExp, string]> = [
  [/\b(?:sahih\s+al[\s-]?)?bukhari\b/i, 'sahih-bukhari'],
  [/\b(?:sahih\s+)?muslim\b/i, 'sahih-muslim'],
  [/\b(?:sunan\s+)?(?:abi|abu)\s*dawud\b/i, 'sunan-abi-dawud'],
  [/\b(?:jami['’]?\s+at[\s-]?)?tirmidhi\b/i, 'jami-tirmidhi'],
  [/\b(?:sunan\s+an[\s-]?)?nasa['’]?i\b/i, 'sunan-nasai'],
  [/\b(?:sunan\s+)?ibn\s*majah\b/i, 'sunan-ibn-majah'],
];

/**
 * Mirrors Worker's `detectHadithCitation` for local-dev/offline parity:
 * e.g. "bukhari 1", "Sahih Muslim #2564", "tirmidhi 2167".
 */
export function detectClientHadithCitation(
  query: string
): { book_slug: string; hadith_number_int: number } | null {
  const clean = (query || '').trim();
  if (!clean) return null;
  const numMatch = clean.match(/#?\s*(\d{1,5})\b/);
  if (!numMatch) return null;
  const num = Number.parseInt(numMatch[1], 10);
  if (!Number.isInteger(num) || num < 1) return null;

  for (const [re, slug] of BOOK_CITATION_ALIASES) {
    if (re.test(clean)) {
      return { book_slug: slug, hadith_number_int: num };
    }
  }
  return null;
}

export function readPersistedHadithScriptMode(): HadithScriptMode {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'ar_en';
    const raw = window.localStorage.getItem(SCRIPT_STORAGE_KEY);
    if (raw === 'ar_en' || raw === 'ar_ur' || raw === 'all') return raw;
  } catch {
    // ignore storage errors
  }
  return 'ar_en';
}

export function writePersistedHadithScriptMode(mode: HadithScriptMode): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(SCRIPT_STORAGE_KEY, mode);
      window.dispatchEvent(new CustomEvent(SCRIPT_CHANGE_EVENT, { detail: mode }));
    }
  } catch {
    // ignore storage errors
  }
}

export function subscribeHadithScriptMode(listener: (mode: HadithScriptMode) => void): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<HadithScriptMode>;
    if (custom.detail === 'ar_en' || custom.detail === 'ar_ur' || custom.detail === 'all') {
      listener(custom.detail);
    }
  };
  window.addEventListener(SCRIPT_CHANGE_EVENT, handler);
  return () => window.removeEventListener(SCRIPT_CHANGE_EVENT, handler);
}
