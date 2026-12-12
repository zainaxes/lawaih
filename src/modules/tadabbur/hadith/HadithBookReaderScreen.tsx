/**
 * Taffarus Tadabbur Phase 5 — Sihah Sitta Book, Chapter & Direct Deep-Link Reader
 *
 * Handles three clean routes:
 *  1. `/tadabbur/hadith/book/:bookSlug`
 *     -> Clean book header, local chapter finder ("Find a chapter..."), numbered chapter list with counts
 *  2. `/tadabbur/hadith/book/:bookSlug/chapter/:chapterId`
 *     -> Paginated (25 per page) HadithCard list ordered by hadith_number_int ASC + Prev/Next Chapter navigation
 *  3. `/tadabbur/hadith/:bookSlug/:hadithNumber`
 *     -> Direct deep-link view used by Continue Hadith & Saved Hadith with 2.5s `.tadabbur-return-highlight` pulse
 */

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import type { TadabburColorScheme } from '../tadabburState';
import { useContinueStrip, useSavedHadiths } from '../vaults/useTadabburVaults';
import { HadithCard } from './HadithCard';
import {
  findFallbackHadithById,
  getFallbackBookChapters,
  getFallbackChapterEntries,
} from './hadithFallbackCatalog';
import {
  formatClassicalGradingLabel,
  type HadithBook,
  type HadithBookChaptersResponse,
  type HadithChapter,
  type HadithChapterEntriesResponse,
  type HadithEntry,
  type HadithEntryResponse,
} from './types';

export interface HadithBookReaderScreenProps {
  theme: TadabburColorScheme;
  mode: 'book_chapters' | 'chapter_entries' | 'single_hadith';
  bookSlug: string;
  chapterId?: string;
  hadithNumber?: string;
  returnTo?: string;
  onNavigateRelative: (relativePath: string) => void;
  onToggleTheme: () => void;
}

const CHAPTER_PAGE_SIZE = 25;
const ARABIC_FONT = "'Amiri', 'Scheherazade New', 'Noto Naskh Arabic', serif";

export const HadithBookReaderScreen: React.FC<HadithBookReaderScreenProps> = ({
  theme,
  mode,
  bookSlug,
  chapterId,
  hadithNumber,
  returnTo,
  onNavigateRelative,
  onToggleTheme,
}) => {
  const savedHadiths = useSavedHadiths();
  const { setContinueHadith } = useContinueStrip();

  const [book, setBook] = useState<HadithBook | null>(null);
  const [chapters, setChapters] = useState<HadithChapter[]>([]);
  const [chapterFinder, setChapterFinder] = useState<string>('');

  const [activeChapter, setActiveChapter] = useState<HadithChapter | null>(null);
  const [entries, setEntries] = useState<HadithEntry[]>([]);
  const [page, setPage] = useState<number>(1);
  const [totalPages, setTotalPages] = useState<number>(1);
  const [totalEntries, setTotalEntries] = useState<number>(0);

  const [singleEntry, setSingleEntry] = useState<HadithEntry | null>(null);
  const [pulseActive, setPulseActive] = useState<boolean>(mode === 'single_hadith');
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Reset pagination & pulse when route target changes
  useEffect(() => {
    setPage(1);
    setChapterFinder('');
    if (mode === 'single_hadith') {
      setPulseActive(true);
      const timer = window.setTimeout(() => setPulseActive(false), 2600);
      return () => window.clearTimeout(timer);
    }
    setPulseActive(false);
    return undefined;
  }, [mode, bookSlug, chapterId, hadithNumber]);

  // 1. Load book metadata & chapter list (used for book_chapters and chapter_entries Prev/Next navigation)
  useEffect(() => {
    if (mode === 'single_hadith') return;
    const controller = new AbortController();

    (async () => {
      if (mode === 'book_chapters') setLoading(true);
      setErrorMessage('');
      try {
        const resp = await fetch(
          `/api/tadabbur/hadith/book/${encodeURIComponent(bookSlug)}/chapters`,
          {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: controller.signal,
          }
        );
        const ct = resp.headers.get('content-type') || '';
        if (!resp.ok || !ct.includes('application/json')) {
          throw new Error('non-json chapters');
        }
        const data = (await resp.json()) as HadithBookChaptersResponse;
        if (!controller.signal.aborted && data?.ok) {
          setBook(data.book);
          setChapters(Array.isArray(data.chapters) ? data.chapters : []);
        }
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        const fallback = getFallbackBookChapters(bookSlug);
        if (fallback) {
          setBook(fallback.book);
          setChapters(fallback.chapters);
        } else {
          setErrorMessage('Book collection not found.');
        }
      } finally {
        if (!controller.signal.aborted && mode === 'book_chapters') {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [mode, bookSlug]);

  // 2. Load paginated chapter narrations (25 per page, ordered by hadith_number_int ASC)
  useEffect(() => {
    if (mode !== 'chapter_entries' || !chapterId) return;
    const controller = new AbortController();

    (async () => {
      setLoading(true);
      setErrorMessage('');
      try {
        const resp = await fetch(
          `/api/tadabbur/hadith/book/${encodeURIComponent(bookSlug)}/chapter/${encodeURIComponent(
            chapterId
          )}?page=${page}&limit=${CHAPTER_PAGE_SIZE}`,
          {
            method: 'GET',
            headers: { Accept: 'application/json' },
            signal: controller.signal,
          }
        );
        const ct = resp.headers.get('content-type') || '';
        if (!resp.ok || !ct.includes('application/json')) {
          throw new Error('non-json chapter entries');
        }
        const data = (await resp.json()) as HadithChapterEntriesResponse;
        if (!controller.signal.aborted && data?.ok) {
          setActiveChapter(data.chapter);
          setEntries(Array.isArray(data.results) ? data.results : []);
          setTotalEntries(data.total || 0);
          setTotalPages(Math.max(1, data.total_pages || 1));
          if (data.results?.[0]) {
            const first = data.results[0];
            setContinueHadith({
              bookSlug: first.book_slug,
              bookTitle: first.book_title_en || bookSlug,
              hadithNumber: first.hadith_number,
              chapterTitle: data.chapter?.title_en || first.chapter_title_en || undefined,
            });
          }
        }
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        const fallback = getFallbackChapterEntries(bookSlug, chapterId, page, CHAPTER_PAGE_SIZE);
        if (fallback) {
          setActiveChapter(fallback.chapter);
          setEntries(fallback.results);
          setTotalEntries(fallback.total);
          setTotalPages(Math.max(1, fallback.total_pages));
          if (fallback.results[0]) {
            const first = fallback.results[0];
            setContinueHadith({
              bookSlug: first.book_slug,
              bookTitle: first.book_title_en || bookSlug,
              hadithNumber: first.hadith_number,
              chapterTitle: fallback.chapter.title_en,
            });
          }
        } else {
          setErrorMessage('Chapter not found in this collection.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [mode, bookSlug, chapterId, page, setContinueHadith]);

  // 3. Load single Hadith for direct deep-link (/tadabbur/hadith/:bookSlug/:hadithNumber)
  useEffect(() => {
    if (mode !== 'single_hadith' || !hadithNumber) return;
    const controller = new AbortController();
    const canonicalId = `${bookSlug}:${hadithNumber}`;

    (async () => {
      setLoading(true);
      setErrorMessage('');
      try {
        const resp = await fetch(`/api/tadabbur/hadith/entry/${encodeURIComponent(canonicalId)}`, {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        const ct = resp.headers.get('content-type') || '';
        if (!resp.ok || !ct.includes('application/json')) {
          throw new Error('non-json entry');
        }
        const data = (await resp.json()) as HadithEntryResponse;
        if (!controller.signal.aborted && data?.ok && data.entry) {
          setSingleEntry(data.entry);
          setContinueHadith({
            bookSlug: data.entry.book_slug,
            bookTitle: data.entry.book_title_en || data.entry.book_slug,
            hadithNumber: data.entry.hadith_number,
            chapterTitle: data.entry.chapter_title_en || undefined,
          });
        }
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        const fallback = findFallbackHadithById(canonicalId);
        if (fallback) {
          setSingleEntry(fallback);
          setContinueHadith({
            bookSlug: fallback.book_slug,
            bookTitle: fallback.book_title_en || fallback.book_slug,
            hadithNumber: fallback.hadith_number,
            chapterTitle: fallback.chapter_title_en || undefined,
          });
        } else {
          setSingleEntry(null);
          setErrorMessage(`Hadith ${bookSlug} #${hadithNumber} could not be loaded.`);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, [mode, bookSlug, hadithNumber, setContinueHadith]);

  const filteredChapters = useMemo(() => {
    const q = chapterFinder.trim().toLowerCase();
    if (!q) return chapters;
    return chapters.filter((ch) => {
      return (
        String(ch.chapter_number).includes(q) ||
        ch.title_en.toLowerCase().includes(q) ||
        (ch.title_ur || '').toLowerCase().includes(q) ||
        (ch.title_ar || '').toLowerCase().includes(q)
      );
    });
  }, [chapters, chapterFinder]);

  const chapterNeighbors = useMemo(() => {
    if (mode !== 'chapter_entries' || !chapterId || chapters.length === 0) {
      return { prev: null as HadithChapter | null, next: null as HadithChapter | null };
    }
    const idx = chapters.findIndex((c) => c.id === chapterId);
    if (idx < 0) return { prev: null, next: null };
    return {
      prev: idx > 0 ? chapters[idx - 1] : null,
      next: idx < chapters.length - 1 ? chapters[idx + 1] : null,
    };
  }, [mode, chapterId, chapters]);

  const handleToggleSave = useCallback(
    (entry: HadithEntry) => {
      setContinueHadith({
        bookSlug: entry.book_slug,
        bookTitle: entry.book_title_en || entry.book_slug,
        hadithNumber: entry.hadith_number,
        chapterTitle: entry.chapter_title_en || undefined,
      });
      savedHadiths.toggleSave({
        id: entry.id,
        bookSlug: entry.book_slug,
        bookTitle: entry.book_title_en || entry.book_slug,
        chapterTitle: entry.chapter_title_en || undefined,
        hadithNumber: entry.hadith_number,
        arabicSnippet: entry.text_arabic.slice(0, 180),
        translationSnippet: (entry.text_english || entry.text_urdu || entry.text_arabic).slice(0, 220),
        grading: formatClassicalGradingLabel(entry) || undefined,
      });
    },
    [savedHadiths, setContinueHadith]
  );

  const handleBack = useCallback(() => {
    if (mode === 'chapter_entries') {
      onNavigateRelative(`/hadith/book/${encodeURIComponent(bookSlug)}`);
      return;
    }
    if (returnTo && (returnTo.startsWith('/hadith') || returnTo.startsWith('/saved'))) {
      onNavigateRelative(returnTo);
      return;
    }
    onNavigateRelative('/hadith');
  }, [bookSlug, mode, onNavigateRelative, returnTo]);

  const isLight = theme === 'light';
  const canvasBg = isLight ? '#FAF9F6' : '#0D0E0E';
  const surfaceBg = isLight ? '#FFFFFF' : '#18181B';
  const border = isLight ? 'rgba(17,18,18,0.08)' : 'rgba(255,255,255,0.08)';
  const textPrimary = isLight ? '#111212' : '#F4F4F5';
  const textSecondary = isLight ? '#4E5252' : '#A4A8A8';
  const textMuted = isLight ? '#727676' : '#7B8185';
  const accent = '#14B8A6';

  const headerTitle =
    mode === 'single_hadith'
      ? `${singleEntry?.book_title_en || bookSlug} · #${hadithNumber}`
      : mode === 'chapter_entries'
      ? activeChapter?.title_en || book?.title_en || bookSlug
      : book?.title_en || bookSlug;

  return (
    <div
      data-testid="hadith-book-reader-screen"
      data-reader-mode={mode}
      style={
        {
          flex: 1,
          minHeight: 0,
          width: '100%',
          backgroundColor: canvasBg,
          color: textPrimary,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          '--tadabbur-return-glow': isLight
            ? 'rgba(217, 165, 65, 0.22)'
            : 'rgba(217, 165, 65, 0.24)',
        } as React.CSSProperties
      }
    >
      {/* Shared 2.5s warm return highlight pulse for Continue Hadith / Saved Hadith deep-links */}
      <style>{`
        .tadabbur-return-highlight {
          animation: tadabbur-return-pulse 2.5s ease-out forwards;
        }
        @keyframes tadabbur-return-pulse {
          0%   { box-shadow: 0 0 0 2px rgba(217, 165, 65, 0.72); background-color: var(--tadabbur-return-glow, rgba(217, 165, 65, 0.24)); }
          35%  { box-shadow: 0 0 0 2px rgba(217, 165, 65, 0.42); background-color: rgba(217, 165, 65, 0.14); }
          100% { box-shadow: 0 0 0 0 transparent; }
        }
        @media (prefers-reduced-motion: reduce) {
          .tadabbur-return-highlight {
            animation: none;
            outline: 1.5px solid rgba(217, 165, 65, 0.65);
            outline-offset: 2px;
          }
        }
      `}</style>

      {/* Top Sticky Reader Header */}
      <header
        style={{
          height: 52,
          flexShrink: 0,
          padding: '0 clamp(14px, 3vw, 28px)',
          borderBottom: `1px solid ${border}`,
          backgroundColor: canvasBg,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          boxSizing: 'border-box',
        }}
      >
        <button
          type="button"
          data-testid="hadith-reader-back-btn"
          onClick={handleBack}
          style={{
            background: 'transparent',
            border: 'none',
            padding: '6px 4px',
            color: textSecondary,
            fontSize: 13,
            fontWeight: 500,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <span aria-hidden="true">←</span>
          <span>{mode === 'chapter_entries' ? 'Chapters' : 'Hadith'}</span>
        </button>

        <h1
          data-testid="hadith-reader-title"
          style={{
            margin: 0,
            fontSize: 14,
            fontWeight: 600,
            color: textPrimary,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            minWidth: 0,
            textAlign: 'center',
          }}
        >
          {headerTitle}
        </h1>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          <button
            type="button"
            data-testid="hadith-reader-saved-link"
            onClick={() => onNavigateRelative('/saved/hadith')}
            style={{
              height: 32,
              padding: '0 10px',
              borderRadius: 7,
              border: `1px solid ${border}`,
              backgroundColor: 'transparent',
              color: textSecondary,
              fontSize: 12.5,
              fontWeight: 500,
              cursor: 'pointer',
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
            }}
          >
            Saved ({savedHadiths.count})
          </button>

          <button
            type="button"
            onClick={onToggleTheme}
            style={{
              height: 32,
              padding: '0 10px',
              borderRadius: 7,
              border: `1px solid ${border}`,
              backgroundColor: surfaceBg,
              color: textSecondary,
              fontSize: 12.5,
              fontWeight: 500,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {theme === 'dark' ? 'Light' : 'Dark'}
          </button>
        </div>
      </header>

      {/* Main Scrollable Reader Body */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
        }}
      >
        <div
          style={{
            width: '100%',
            maxWidth: 880,
            margin: '0 auto',
            padding: '18px clamp(14px, 3vw, 24px) 52px',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              {[0, 1, 2].map((idx) => (
                <div
                  key={idx}
                  style={{
                    height: 110,
                    borderRadius: 12,
                    backgroundColor: surfaceBg,
                    border: `1px solid ${border}`,
                    opacity: 0.65,
                  }}
                />
              ))}
            </div>
          ) : errorMessage ? (
            <div
              data-testid="hadith-reader-error"
              style={{
                padding: '32px 20px',
                borderRadius: 12,
                backgroundColor: surfaceBg,
                border: `1px solid ${border}`,
                textAlign: 'center',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <div style={{ fontSize: 15, fontWeight: 600, color: textPrimary }}>{errorMessage}</div>
              <button
                type="button"
                onClick={() => onNavigateRelative('/hadith')}
                style={{
                  minHeight: 38,
                  padding: '0 14px',
                  borderRadius: 8,
                  border: `1px solid ${accent}`,
                  backgroundColor: isLight ? 'rgba(20,184,166,0.1)' : 'rgba(20,184,166,0.16)',
                  color: isLight ? '#0F766E' : '#5EEAD4',
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Return to Hadith Sanctuary
              </button>
            </div>
          ) : mode === 'book_chapters' && book ? (
            /* MODE 1: BOOK CHAPTER LIST */
            <>
              <section
                data-testid="hadith-book-hero"
                style={{
                  padding: '18px 20px',
                  borderRadius: 12,
                  backgroundColor: surfaceBg,
                  border: `1px solid ${border}`,
                  borderLeft: `4px solid ${book.cover_accent_color}`,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: textPrimary }}>
                      {book.title_en}
                    </h2>
                    <div style={{ marginTop: 4, fontSize: 13, color: textSecondary }}>
                      {book.compiler_en}
                    </div>
                  </div>
                  <div
                    dir="rtl"
                    lang="ar"
                    style={{
                      fontFamily: ARABIC_FONT,
                      fontSize: 24,
                      color: book.cover_accent_color,
                      unicodeBidi: 'isolate',
                    }}
                  >
                    {book.title_ar}
                  </div>
                </div>
                <div style={{ fontSize: 12, color: textMuted, fontVariantNumeric: 'tabular-nums' }}>
                  {chapters.length} chapters · {book.total_hadiths.toLocaleString()} classical narrations
                </div>
              </section>

              {/* Local Chapter Search ("Find a chapter...") */}
              <div
                style={{
                  height: 42,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '0 12px',
                  borderRadius: 10,
                  backgroundColor: surfaceBg,
                  border: `1px solid ${border}`,
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={textMuted}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>
                <input
                  type="text"
                  data-testid="hadith-chapter-finder"
                  value={chapterFinder}
                  onChange={(ev) => setChapterFinder(ev.target.value)}
                  placeholder="Find a chapter..."
                  aria-label="Find a chapter"
                  dir="auto"
                  style={{
                    flex: 1,
                    minWidth: 0,
                    height: '100%',
                    border: 'none',
                    outline: 'none',
                    background: 'transparent',
                    color: textPrimary,
                    fontSize: 13.5,
                    fontFamily: 'inherit',
                  }}
                />
                {chapterFinder && (
                  <button
                    type="button"
                    aria-label="Clear chapter search"
                    onClick={() => setChapterFinder('')}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: textMuted,
                      fontSize: 16,
                      cursor: 'pointer',
                      padding: '2px 6px',
                    }}
                  >
                    ×
                  </button>
                )}
              </div>

              {/* Numbered Chapter List */}
              <div
                data-testid="hadith-chapter-list"
                style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
              >
                {filteredChapters.map((ch) => (
                  <button
                    key={ch.id}
                    type="button"
                    data-testid={`hadith-chapter-row-${ch.id}`}
                    onClick={() =>
                      onNavigateRelative(
                        `/hadith/book/${encodeURIComponent(bookSlug)}/chapter/${encodeURIComponent(
                          ch.id
                        )}`
                      )
                    }
                    style={{
                      width: '100%',
                      padding: '13px 16px',
                      borderRadius: 10,
                      backgroundColor: surfaceBg,
                      border: `1px solid ${border}`,
                      color: textPrimary,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      textAlign: 'left',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                      <span
                        style={{
                          minWidth: 32,
                          height: 28,
                          padding: '0 6px',
                          borderRadius: 6,
                          backgroundColor: isLight
                            ? 'rgba(17,18,18,0.05)'
                            : 'rgba(255,255,255,0.06)',
                          color: textSecondary,
                          fontSize: 12,
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          fontVariantNumeric: 'tabular-nums',
                          flexShrink: 0,
                        }}
                      >
                        {ch.chapter_number}
                      </span>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontSize: 14, fontWeight: 600, color: textPrimary }}>
                          {ch.title_en}
                        </div>
                        {ch.title_ur && (
                          <div
                            dir="rtl"
                            lang="ur"
                            style={{
                              fontSize: 12.5,
                              color: textMuted,
                              marginTop: 2,
                              unicodeBidi: 'isolate',
                            }}
                          >
                            {ch.title_ur}
                          </div>
                        )}
                      </div>
                    </div>

                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        flexShrink: 0,
                        fontSize: 12,
                        color: textMuted,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      <span>{ch.hadith_count} Hadiths</span>
                      <span aria-hidden="true">›</span>
                    </div>
                  </button>
                ))}
              </div>
            </>
          ) : mode === 'chapter_entries' ? (
            /* MODE 2: PAGINATED CHAPTER NARRATIONS */
            <>
              {activeChapter && (
                <section
                  data-testid="hadith-chapter-header"
                  style={{
                    padding: '16px 18px',
                    borderRadius: 12,
                    backgroundColor: surfaceBg,
                    border: `1px solid ${border}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 4,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600, color: textMuted }}>
                    {book?.title_en || bookSlug} · Chapter {activeChapter.chapter_number}
                  </div>
                  <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: textPrimary }}>
                    {activeChapter.title_en}
                  </h2>
                  {activeChapter.title_ar && (
                    <div
                      dir="rtl"
                      lang="ar"
                      style={{
                        fontFamily: ARABIC_FONT,
                        fontSize: 18,
                        color: textSecondary,
                        unicodeBidi: 'isolate',
                      }}
                    >
                      {activeChapter.title_ar}
                    </div>
                  )}
                  <div style={{ fontSize: 12, color: textMuted, fontVariantNumeric: 'tabular-nums' }}>
                    {totalEntries} verified narrations · Page {page} of {totalPages}
                  </div>
                </section>
              )}

              <div
                data-testid="hadith-chapter-entries-list"
                style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
              >
                {entries.map((entry) => (
                  <HadithCard
                    key={entry.id}
                    entry={entry}
                    theme={theme}
                    isSaved={savedHadiths.isSaved(entry.id)}
                    onToggleSave={handleToggleSave}
                    onOpenHadith={(item) =>
                      onNavigateRelative(
                        `/hadith/${encodeURIComponent(item.book_slug)}/${encodeURIComponent(
                          item.hadith_number
                        )}?returnTo=${encodeURIComponent(
                          `/hadith/book/${encodeURIComponent(bookSlug)}/chapter/${encodeURIComponent(
                            chapterId || ''
                          )}`
                        )}`
                      )
                    }
                  />
                ))}
              </div>

              {/* Page Controls (25/page) */}
              {totalPages > 1 && (
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 10,
                    paddingTop: 6,
                  }}
                >
                  <button
                    type="button"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    style={{
                      minHeight: 36,
                      padding: '0 14px',
                      borderRadius: 8,
                      border: `1px solid ${border}`,
                      backgroundColor: surfaceBg,
                      color: textPrimary,
                      fontSize: 13,
                      cursor: page > 1 ? 'pointer' : 'default',
                      opacity: page > 1 ? 1 : 0.45,
                    }}
                  >
                    ← Prev Page
                  </button>
                  <span style={{ fontSize: 12.5, color: textMuted, fontVariantNumeric: 'tabular-nums' }}>
                    Page {page} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={page >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    style={{
                      minHeight: 36,
                      padding: '0 14px',
                      borderRadius: 8,
                      border: `1px solid ${border}`,
                      backgroundColor: surfaceBg,
                      color: textPrimary,
                      fontSize: 13,
                      cursor: page < totalPages ? 'pointer' : 'default',
                      opacity: page < totalPages ? 1 : 0.45,
                    }}
                  >
                    Next Page →
                  </button>
                </div>
              )}

              {/* Previous Chapter / Next Chapter Navigation */}
              <nav
                aria-label="Chapter navigation"
                style={{
                  marginTop: 8,
                  paddingTop: 14,
                  borderTop: `1px solid ${border}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                {chapterNeighbors.prev ? (
                  <button
                    type="button"
                    data-testid="hadith-prev-chapter-btn"
                    onClick={() =>
                      onNavigateRelative(
                        `/hadith/book/${encodeURIComponent(bookSlug)}/chapter/${encodeURIComponent(
                          chapterNeighbors.prev!.id
                        )}`
                      )
                    }
                    style={{
                      minHeight: 38,
                      padding: '0 14px',
                      borderRadius: 8,
                      border: `1px solid ${border}`,
                      backgroundColor: surfaceBg,
                      color: textPrimary,
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    ← Previous Chapter
                  </button>
                ) : (
                  <div />
                )}

                {chapterNeighbors.next ? (
                  <button
                    type="button"
                    data-testid="hadith-next-chapter-btn"
                    onClick={() =>
                      onNavigateRelative(
                        `/hadith/book/${encodeURIComponent(bookSlug)}/chapter/${encodeURIComponent(
                          chapterNeighbors.next!.id
                        )}`
                      )
                    }
                    style={{
                      minHeight: 38,
                      padding: '0 14px',
                      borderRadius: 8,
                      border: `1px solid ${border}`,
                      backgroundColor: surfaceBg,
                      color: textPrimary,
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Next Chapter →
                  </button>
                ) : (
                  <div />
                )}
              </nav>
            </>
          ) : singleEntry ? (
            /* MODE 3: DIRECT DEEP-LINK SINGLE HADITH WITH 2.5s WARM RETURN PULSE */
            <div data-testid="hadith-single-deeplink" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <HadithCard
                entry={singleEntry}
                theme={theme}
                isSaved={savedHadiths.isSaved(singleEntry.id)}
                highlightPulse={pulseActive}
                onToggleSave={handleToggleSave}
                onOpenChapter={(item) => {
                  if (item.chapter_id) {
                    onNavigateRelative(
                      `/hadith/book/${encodeURIComponent(item.book_slug)}/chapter/${encodeURIComponent(
                        item.chapter_id
                      )}`
                    );
                  } else {
                    onNavigateRelative(`/hadith/book/${encodeURIComponent(item.book_slug)}`);
                  }
                }}
              />

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <button
                  type="button"
                  data-testid="hadith-open-book-from-single"
                  onClick={() =>
                    singleEntry.chapter_id
                      ? onNavigateRelative(
                          `/hadith/book/${encodeURIComponent(
                            singleEntry.book_slug
                          )}/chapter/${encodeURIComponent(singleEntry.chapter_id)}`
                        )
                      : onNavigateRelative(`/hadith/book/${encodeURIComponent(singleEntry.book_slug)}`)
                  }
                  style={{
                    minHeight: 38,
                    padding: '0 14px',
                    borderRadius: 8,
                    border: `1px solid ${border}`,
                    backgroundColor: surfaceBg,
                    color: textPrimary,
                    fontSize: 13,
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  Open full chapter in {singleEntry.book_title_en || singleEntry.book_slug} →
                </button>
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};

export default HadithBookReaderScreen;
