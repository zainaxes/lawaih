/**
 * Taffarus Tadabbur — Deterministic Hadith Navigation & Pagination Helpers
 * (`src/modules/tadabbur/hadith/hadithNavigation.ts`)
 *
 * Handles canonical ordering of Hadith numbers including alphanumeric sub-hadiths
 * (e.g., "1", "1a", "1b", "2", "10") and chapter-boundary stepping for
 * single-Hadith reading mode (`← Previous Hadith` / `Next Hadith →`).
 */

import type { HadithEntry } from './types';

export interface HadithNeighborRef {
  id: string;
  book_slug: string;
  hadith_number: string;
  chapter_id: string | null;
  chapter_number: number | null;
}

export interface HadithNeighbors {
  prev: HadithNeighborRef | null;
  next: HadithNeighborRef | null;
}

export interface ChapterPageRange {
  start: number;
  end: number;
  total: number;
  label: string;
}

/**
 * Parses a canonical Hadith number such as "1", "1a", "2564b", or "12-13"
 * into sortable numeric and suffix parts.
 */
export function parseHadithNumberParts(raw: string): { num: number; suffix: string } {
  const clean = String(raw || '').trim();
  const match = clean.match(/^(\d+)(.*)$/);
  if (!match) {
    return { num: Number.MAX_SAFE_INTEGER, suffix: clean.toLowerCase() };
  }
  return {
    num: Number.parseInt(match[1], 10),
    suffix: (match[2] || '').trim().toLowerCase(),
  };
}

/**
 * Deterministic comparator for Hadith entries within a book or chapter.
 * Orders by integer hadith number first, then sub-hadith suffix ("1" < "1a" < "1b" < "2").
 */
export function compareHadithEntries(
  a: Pick<HadithEntry, 'hadith_number' | 'hadith_number_int'>,
  b: Pick<HadithEntry, 'hadith_number' | 'hadith_number_int'>
): number {
  const pa = parseHadithNumberParts(a.hadith_number);
  const pb = parseHadithNumberParts(b.hadith_number);
  const numA = Number.isFinite(a.hadith_number_int) && a.hadith_number_int > 0 ? a.hadith_number_int : pa.num;
  const numB = Number.isFinite(b.hadith_number_int) && b.hadith_number_int > 0 ? b.hadith_number_int : pb.num;
  if (numA !== numB) return numA - numB;
  if (pa.suffix !== pb.suffix) return pa.suffix.localeCompare(pb.suffix);
  return String(a.hadith_number).localeCompare(String(b.hadith_number));
}

/**
 * Resolves exact previous and next Hadith neighbors from an ordered (or unsorted)
 * list of entries in the same book, gracefully supporting sub-hadiths (`1a`/`1b`)
 * and chapter boundaries.
 */
export function resolveHadithNeighbors(
  entries: ReadonlyArray<
    Pick<HadithEntry, 'id' | 'book_slug' | 'hadith_number' | 'hadith_number_int' | 'chapter_id' | 'chapter_number'>
  >,
  currentHadithNumber: string
): HadithNeighbors {
  if (!entries.length || !currentHadithNumber) {
    return { prev: null, next: null };
  }

  const ordered = [...entries].sort(compareHadithEntries);
  const needle = String(currentHadithNumber).trim().toLowerCase();
  const idx = ordered.findIndex(
    (item) => String(item.hadith_number).trim().toLowerCase() === needle
  );

  if (idx < 0) {
    return { prev: null, next: null };
  }

  const toRef = (
    item: Pick<HadithEntry, 'id' | 'book_slug' | 'hadith_number' | 'chapter_id' | 'chapter_number'>
  ): HadithNeighborRef => ({
    id: item.id,
    book_slug: item.book_slug,
    hadith_number: item.hadith_number,
    chapter_id: item.chapter_id ?? null,
    chapter_number: item.chapter_number ?? null,
  });

  return {
    prev: idx > 0 ? toRef(ordered[idx - 1]) : null,
    next: idx < ordered.length - 1 ? toRef(ordered[idx + 1]) : null,
  };
}

/**
 * Computes human-readable "Showing X–Y of N Hadiths" range for chapter pagination.
 */
export function computeChapterPageRange(
  page: number,
  pageSize: number,
  currentPageCount: number,
  totalEntries: number
): ChapterPageRange {
  const safeTotal = Math.max(0, totalEntries);
  if (safeTotal === 0 || currentPageCount <= 0) {
    return {
      start: 0,
      end: 0,
      total: safeTotal,
      label: `Showing 0 of ${safeTotal.toLocaleString()} Hadiths`,
    };
  }
  const safePage = Math.max(1, page);
  const start = (safePage - 1) * pageSize + 1;
  const end = Math.min(safeTotal, start + currentPageCount - 1);
  return {
    start,
    end,
    total: safeTotal,
    label: `Showing ${start.toLocaleString()}–${end.toLocaleString()} of ${safeTotal.toLocaleString()} Hadiths`,
  };
}
