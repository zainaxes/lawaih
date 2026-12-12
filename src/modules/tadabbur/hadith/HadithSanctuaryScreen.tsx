/**
 * Taffarus Tadabbur Phase 5 — 3-Portion Classical Sunni Hadith Sanctuary (/tadabbur/hadith)
 *
 * - Sticky Header: Back to /tadabbur + Hadith + Saved (N) + Theme toggle
 * - Sticky Search Bar + Filter Drawer button (Filter · N) + `/` or `Ctrl+K` shortcut
 * - Active Filter Chip Bar ([Sahih-ul-Aqeedah › Azmat-e-Mustafa ﷺ ×] / [Sahih al-Bukhari ×]) + Clear filter
 * - Default Landing (Exact 3-Portion Architecture):
 *   1. Portion 1 — Sahih-ul-Aqeedah & Classical Foundations (4 cards + 3 featured previews + View all)
 *   2. Portion 2 — Everyday Sunnah, Worship & Character (8 cards)
 *   3. Portion 3 — Browse Classical Collections (Sihah Sitta vertical covers; Wave 2 shows subtle Soon pill)
 * - Active Search/Filter State: paginated verbatim AR/UR/EN HadithCard list with exact citation fast-path
 */

import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { TadabburColorScheme } from '../tadabburState';
import { useContinueStrip, useSavedHadiths } from '../vaults/useTadabburVaults';
import { HadithCard } from './HadithCard';
import { HadithFilterDrawer } from './HadithFilterDrawer';
import {
  HADITH_LANGUAGE_OPTIONS,
  toPackBookSlug,
  VERIFIED_TRANSLATION_PENDING_NOTE,
} from './hadithI18nService';
import { formatClassicalGradingLabel, type HadithEntry } from './types';
import { useHadithSearch } from './useHadithSearch';

export interface HadithSanctuaryScreenProps {
  theme: TadabburColorScheme;
  onBackToHub: () => void;
  onNavigateRelative: (relativePath: string) => void;
  onToggleTheme: () => void;
}

const ARABIC_FONT = "'Amiri', 'Scheherazade New', 'Noto Naskh Arabic', serif";

export const HadithSanctuaryScreen: React.FC<HadithSanctuaryScreenProps> = ({
  theme,
  onBackToHub,
  onNavigateRelative,
  onToggleTheme,
}) => {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  const savedHadiths = useSavedHadiths();
  const { setContinueHadith } = useContinueStrip();
  const search = useHadithSearch();

  useEffect(() => {
    const onResize = () => setIsMobile(window.innerWidth < 640);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Desktop `/` or `Ctrl+K` / `Cmd+K` focuses Search Bar
  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const inInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        searchInputRef.current?.focus();
      } else if (ev.key === '/' && !inInput && !ev.metaKey && !ev.ctrlKey && !ev.altKey) {
        ev.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const isLight = theme === 'light';
  const canvasBg = isLight ? '#FAF9F6' : '#0D0E0E';
  const surfaceBg = isLight ? '#FFFFFF' : '#18181B';
  const border = isLight ? 'rgba(17,18,18,0.08)' : 'rgba(255,255,255,0.08)';
  const textPrimary = isLight ? '#111212' : '#F4F4F5';
  const textSecondary = isLight ? '#4E5252' : '#A4A8A8';
  const textMuted = isLight ? '#727676' : '#7B8185';
  const accent = '#14B8A6';

  const recordContinueHadith = useCallback(
    (entry: HadithEntry) => {
      setContinueHadith({
        bookSlug: entry.book_slug,
        bookTitle: entry.book_title_en || entry.book_slug,
        hadithNumber: entry.hadith_number,
        chapterTitle: entry.chapter_title_en || undefined,
      });
    },
    [setContinueHadith]
  );

  const handleToggleSave = useCallback(
    (entry: HadithEntry) => {
      recordContinueHadith(entry);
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
    [recordContinueHadith, savedHadiths]
  );

  const handleOpenHadith = useCallback(
    (entry: HadithEntry) => {
      recordContinueHadith(entry);
      const returnParam = encodeURIComponent(search.currentSearchRelativeUrl);
      onNavigateRelative(
        `/hadith/${encodeURIComponent(entry.book_slug)}/${encodeURIComponent(entry.hadith_number)}?returnTo=${returnParam}`
      );
    },
    [onNavigateRelative, recordContinueHadith, search.currentSearchRelativeUrl]
  );

  const handleOpenChapter = useCallback(
    (entry: HadithEntry) => {
      recordContinueHadith(entry);
      if (entry.chapter_id) {
        onNavigateRelative(
          `/hadith/book/${encodeURIComponent(entry.book_slug)}/chapter/${encodeURIComponent(entry.chapter_id)}`
        );
      } else {
        onNavigateRelative(`/hadith/book/${encodeURIComponent(entry.book_slug)}`);
      }
    },
    [onNavigateRelative, recordContinueHadith]
  );

  const portionLabel =
    search.portionTag === 'aqeedah_foundations'
      ? 'Sahih-ul-Aqeedah'
      : search.portionTag === 'everyday_sunnah'
      ? 'Everyday Sunnah'
      : null;

  return (
    <div
      data-testid="hadith-sanctuary-screen"
      style={{
        flex: 1,
        minHeight: 0,
        width: '100%',
        backgroundColor: canvasBg,
        color: textPrimary,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Top Sticky Header */}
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
          gap: 12,
          boxSizing: 'border-box',
        }}
      >
        <button
          type="button"
          data-testid="hadith-back-hub"
          aria-label="Back to Tadabbur Hub"
          onClick={onBackToHub}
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
          }}
        >
          <span aria-hidden="true">←</span>
          <span>Tadabbur</span>
        </button>

        <h1
          style={{
            margin: 0,
            fontSize: 14.5,
            fontWeight: 600,
            color: textPrimary,
            letterSpacing: '-0.01em',
            whiteSpace: 'nowrap',
          }}
        >
          Hadith
        </h1>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            data-testid="hadith-header-saved-link"
            aria-label={`Open Saved Hadith (${savedHadiths.count} saved)`}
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
            data-testid="hadith-theme-toggle"
            aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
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

      {/* Main Scrollable Content */}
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
            maxWidth: 960,
            margin: '0 auto',
            padding: '16px clamp(14px, 3vw, 24px) 52px',
            boxSizing: 'border-box',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
          }}
        >
          {/* Explicit Degraded / Offline Banner */}
          {search.usingFallback && (
            <div
              role="status"
              data-testid="hadith-degraded-banner"
              style={{
                padding: '10px 14px',
                borderRadius: 10,
                border: `1px solid ${isLight ? 'rgba(217,119,6,0.3)' : 'rgba(245,158,11,0.34)'}`,
                backgroundColor: isLight ? 'rgba(254,243,199,0.7)' : 'rgba(245,158,11,0.12)',
                color: isLight ? '#92400E' : '#FDE68A',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                flexWrap: 'wrap',
                fontSize: 12.5,
              }}
            >
              <span>
                {search.degradedReason ||
                  'Offline preview catalog active — live Hadith server unavailable.'}
              </span>
              <button
                type="button"
                data-testid="hadith-degraded-retry"
                onClick={search.retry}
                style={{
                  height: 30,
                  padding: '0 12px',
                  borderRadius: 7,
                  border: `1px solid ${isLight ? 'rgba(146,64,14,0.35)' : 'rgba(253,230,138,0.4)'}`,
                  backgroundColor: 'transparent',
                  color: 'inherit',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Retry
              </button>
            </div>
          )}

          {/* Multilingual Hadith Selector (AR / EN / UR / TR / BN) */}
          <div
            role="group"
            aria-label="Hadith language"
            data-testid="hadith-language-bar"
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {HADITH_LANGUAGE_OPTIONS.map((opt) => {
                const active = search.activeLang === opt.code;
                return (
                  <button
                    key={opt.code}
                    type="button"
                    data-testid={`hadith-lang-${opt.code}`}
                    aria-pressed={active}
                    onClick={() => search.setActiveLang(opt.code)}
                    style={{
                      height: 30,
                      padding: '0 10px',
                      borderRadius: 7,
                      border: `1px solid ${active ? accent : border}`,
                      backgroundColor: active
                        ? isLight
                          ? 'rgba(20,184,166,0.12)'
                          : 'rgba(20,184,166,0.2)'
                        : surfaceBg,
                      color: active ? (isLight ? '#0F766E' : '#5EEAD4') : textSecondary,
                      fontSize: 12,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {opt.nativeLabel}
                  </button>
                );
              })}
            </div>
            {search.editionsLoaded && search.activeLang !== 'ar' && (
              <span style={{ fontSize: 11.5, color: textMuted }}>
                {search.availableEditions.length > 0
                  ? `${search.availableEditions.length} verified ${search.activeLang.toUpperCase()} editions live`
                  : `${VERIFIED_TRANSLATION_PENDING_NOTE} for ${search.activeLang.toUpperCase()}`}
              </span>
            )}
          </div>

          {/* Sticky Search Bar + Filter Button */}
          <div
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 20,
              backgroundColor: canvasBg,
              paddingTop: 4,
              paddingBottom: 8,
            }}
          >
            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                search.submitQueryNow();
              }}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                width: '100%',
              }}
            >
              <div
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: 44,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '0 12px',
                  borderRadius: 10,
                  backgroundColor: surfaceBg,
                  border: `1px solid ${border}`,
                  boxSizing: 'border-box',
                }}
              >
                <svg
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke={textMuted}
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                  style={{ flexShrink: 0 }}
                >
                  <circle cx="11" cy="11" r="8" />
                  <path d="m21 21-4.3-4.3" />
                </svg>

                <input
                  ref={searchInputRef}
                  type="text"
                  data-testid="hadith-search-input"
                  value={search.query}
                  onChange={(ev) => search.setQuery(ev.target.value)}
                  placeholder="Search Hadith by topic, words, or number (e.g., Bukhari 1)..."
                  aria-label="Search Hadith"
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

                {search.query ? (
                  <button
                    type="button"
                    data-testid="hadith-search-clear"
                    aria-label="Clear search query"
                    onClick={() => search.submitQueryNow('')}
                    style={{
                      border: 'none',
                      background: 'transparent',
                      color: textMuted,
                      fontSize: 17,
                      lineHeight: 1,
                      cursor: 'pointer',
                      padding: '4px 6px',
                    }}
                  >
                    ×
                  </button>
                ) : (
                  !isMobile && (
                    <kbd
                      aria-hidden="true"
                      style={{
                        fontSize: 11,
                        padding: '2px 6px',
                        borderRadius: 5,
                        border: `1px solid ${border}`,
                        color: textMuted,
                        fontFamily: 'inherit',
                      }}
                    >
                      /
                    </kbd>
                  )
                )}
              </div>

              <button
                type="button"
                data-testid="hadith-filter-open-btn"
                aria-label="Filter Hadith collections and topics"
                onClick={() => setDrawerOpen(true)}
                style={{
                  height: 44,
                  padding: '0 14px',
                  borderRadius: 10,
                  border: `1px solid ${search.activeFilterCount > 0 ? accent : border}`,
                  backgroundColor:
                    search.activeFilterCount > 0
                      ? isLight
                        ? 'rgba(20,184,166,0.1)'
                        : 'rgba(20,184,166,0.16)'
                      : surfaceBg,
                  color:
                    search.activeFilterCount > 0
                      ? isLight
                        ? '#0F766E'
                        : '#5EEAD4'
                      : textPrimary,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  flexShrink: 0,
                  whiteSpace: 'nowrap',
                }}
              >
                <svg
                  width="14"
                  height="14"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <line x1="4" y1="6" x2="20" y2="6" />
                  <line x1="7" y1="12" x2="17" y2="12" />
                  <line x1="10" y1="18" x2="14" y2="18" />
                </svg>
                <span>
                  {search.activeFilterCount > 0 ? `Filter · ${search.activeFilterCount}` : 'Filter'}
                </span>
              </button>
            </form>
          </div>

          {/* Active Filter Chip Bar */}
          {(search.activeBook || search.activeTopic || search.portionTag) && (
            <div
              data-testid="hadith-active-filter-bar"
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {(search.activeTopic || portionLabel) && (
                  <button
                    type="button"
                    data-testid="hadith-active-topic-chip"
                    onClick={() => search.selectFilter({ portionTag: null, topicSlug: null })}
                    style={{
                      minHeight: 34,
                      padding: '5px 12px 5px 10px',
                      borderRadius: 8,
                      border: `1px solid ${border}`,
                      borderLeft: `3px solid ${search.activeTopic?.accent_color || accent}`,
                      backgroundColor: surfaceBg,
                      color: textPrimary,
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <span>
                      {portionLabel || 'Topic'}
                      {search.activeTopic ? ` › ${search.activeTopic.label_en}` : ''}
                    </span>
                    <span aria-hidden="true" style={{ color: textMuted, fontSize: 15 }}>
                      ×
                    </span>
                  </button>
                )}

                {search.activeBook && (
                  <button
                    type="button"
                    data-testid="hadith-active-book-chip"
                    onClick={() => search.selectFilter({ bookSlug: null })}
                    style={{
                      minHeight: 34,
                      padding: '5px 12px 5px 10px',
                      borderRadius: 8,
                      border: `1px solid ${border}`,
                      borderLeft: `3px solid ${search.activeBook.cover_accent_color}`,
                      backgroundColor: surfaceBg,
                      color: textPrimary,
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <span>{search.activeBook.title_en}</span>
                    <span aria-hidden="true" style={{ color: textMuted, fontSize: 15 }}>
                      ×
                    </span>
                  </button>
                )}
              </div>

              <button
                type="button"
                data-testid="hadith-clear-filter-btn"
                onClick={search.clearFilter}
                style={{
                  minHeight: 32,
                  padding: '0 8px',
                  border: 'none',
                  background: 'transparent',
                  color: isLight ? '#0F766E' : '#5EEAD4',
                  fontSize: 12.5,
                  fontWeight: 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Clear filter
              </button>
            </div>
          )}

          {/* DEFAULT LANDING: Exact 3-Portion Classical Ahl-us-Sunnah Architecture */}
          {search.isDefaultLanding ? (
            <div
              data-testid="hadith-three-portions"
              style={{ display: 'flex', flexDirection: 'column', gap: 30 }}
            >
              {/* PORTION 1 — Sahih-ul-Aqeedah & Classical Foundations */}
              <section data-testid="hadith-portion-1" aria-label="Sahih-ul-Aqeedah and Classical Foundations">
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'flex-end',
                    justifyContent: 'space-between',
                    gap: 12,
                    marginBottom: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <h2
                      style={{
                        margin: 0,
                        fontSize: 16.5,
                        fontWeight: 650,
                        color: textPrimary,
                        letterSpacing: '-0.015em',
                      }}
                    >
                      Sahih-ul-Aqeedah &amp; Classical Foundations
                    </h2>
                    <p style={{ margin: '4px 0 0', fontSize: 13, color: textMuted }}>
                      Authentic Prophetic narrations anchoring classical Ahl-us-Sunnah devotion and belief.
                    </p>
                  </div>
                  <button
                    type="button"
                    data-testid="hadith-portion1-view-all"
                    onClick={() =>
                      search.selectFilter({ portionTag: 'aqeedah_foundations', topicSlug: null })
                    }
                    style={{
                      border: 'none',
                      background: 'transparent',
                      padding: '4px 2px',
                      color: isLight ? '#0F766E' : '#5EEAD4',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    View all →
                  </button>
                </div>

                {/* 4 Sleek Left-Accent-Bar Cards (2-col mobile / 4-col desktop) */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile
                      ? 'repeat(2, minmax(0, 1fr))'
                      : 'repeat(4, minmax(0, 1fr))',
                    gap: 10,
                  }}
                >
                  {search.portion1Topics.map((topic) => (
                    <button
                      key={topic.slug}
                      type="button"
                      data-testid={`hadith-p1-card-${topic.slug}`}
                      onClick={() =>
                        search.selectFilter({
                          portionTag: 'aqeedah_foundations',
                          topicSlug: topic.slug,
                        })
                      }
                      style={{
                        minHeight: 82,
                        padding: '12px 12px 12px 13px',
                        borderRadius: 10,
                        border: `1px solid ${border}`,
                        borderLeft: `3px solid ${topic.accent_color}`,
                        backgroundColor: surfaceBg,
                        color: textPrimary,
                        cursor: 'pointer',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 13.5,
                          fontWeight: 600,
                          lineHeight: 1.32,
                          color: textPrimary,
                        }}
                      >
                        {topic.label_en}
                      </span>
                      <span
                        dir="rtl"
                        lang="ur"
                        style={{
                          fontSize: 12.5,
                          color: textMuted,
                          unicodeBidi: 'isolate',
                          alignSelf: 'flex-end',
                        }}
                      >
                        {topic.label_ur}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Compact Featured Foundation Narrations Strip (3 previews) */}
                {search.featuredFoundations.length > 0 && (
                  <div style={{ marginTop: 16 }}>
                    <div
                      style={{
                        fontSize: 12.5,
                        fontWeight: 600,
                        color: textMuted,
                        marginBottom: 10,
                      }}
                    >
                      Featured Foundation Narrations
                    </div>
                    <div
                      data-testid="hadith-featured-strip"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      {search.featuredFoundations.slice(0, 3).map((entry) => (
                        <HadithCard
                          key={entry.id}
                          entry={entry}
                          theme={theme}
                          compact
                          isSaved={savedHadiths.isSaved(entry.id)}
                          onToggleSave={handleToggleSave}
                          onOpenHadith={handleOpenHadith}
                          onOpenChapter={handleOpenChapter}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </section>

              {/* PORTION 2 — Everyday Sunnah, Worship & Character */}
              <section data-testid="hadith-portion-2" aria-label="Everyday Sunnah, Worship and Character">
                <div style={{ marginBottom: 12 }}>
                  <h2
                    style={{
                      margin: 0,
                      fontSize: 16.5,
                      fontWeight: 650,
                      color: textPrimary,
                      letterSpacing: '-0.015em',
                    }}
                  >
                    Everyday Sunnah, Worship &amp; Character
                  </h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: textMuted }}>
                    Practical Prophetic guidance for daily devotion, family, livelihood, and character.
                  </p>
                </div>

                {/* 8 Sleek Left-Accent-Bar Cards (2-col mobile / 4-col desktop) */}
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile
                      ? 'repeat(2, minmax(0, 1fr))'
                      : 'repeat(4, minmax(0, 1fr))',
                    gap: 10,
                  }}
                >
                  {search.portion2Topics.map((topic) => (
                    <button
                      key={topic.slug}
                      type="button"
                      data-testid={`hadith-p2-card-${topic.slug}`}
                      onClick={() =>
                        search.selectFilter({
                          portionTag: 'everyday_sunnah',
                          topicSlug: topic.slug,
                        })
                      }
                      style={{
                        minHeight: 78,
                        padding: '12px 12px 12px 13px',
                        borderRadius: 10,
                        border: `1px solid ${border}`,
                        borderLeft: `3px solid ${topic.accent_color}`,
                        backgroundColor: surfaceBg,
                        color: textPrimary,
                        cursor: 'pointer',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        gap: 6,
                      }}
                    >
                      <span
                        style={{
                          fontSize: 13.5,
                          fontWeight: 600,
                          lineHeight: 1.32,
                          color: textPrimary,
                        }}
                      >
                        {topic.label_en}
                      </span>
                      <span
                        dir="rtl"
                        lang="ur"
                        style={{
                          fontSize: 12.5,
                          color: textMuted,
                          unicodeBidi: 'isolate',
                          alignSelf: 'flex-end',
                        }}
                      >
                        {topic.label_ur}
                      </span>
                    </button>
                  ))}
                </div>
              </section>

              {/* PORTION 3 — Browse Classical Collections (Sihah Sitta) */}
              <section data-testid="hadith-portion-3" aria-label="Browse Classical Collections Sihah Sitta">
                <div style={{ marginBottom: 12 }}>
                  <h2
                    style={{
                      margin: 0,
                      fontSize: 16.5,
                      fontWeight: 650,
                      color: textPrimary,
                      letterSpacing: '-0.015em',
                    }}
                  >
                    Browse Classical Collections (Sihah Sitta)
                  </h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13, color: textMuted }}>
                    Browse the six canonical books chapter by chapter with classical Sunni verification.
                  </p>
                </div>

                {/* Vertical Classical Book Covers Shelf */}
                <div
                  data-testid="hadith-sihah-sitta-shelf"
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isMobile
                      ? 'repeat(2, minmax(0, 1fr))'
                      : 'repeat(3, minmax(0, 1fr))',
                    gap: 12,
                  }}
                >
                  {search.books.map((book) => {
                    const locked = !book.is_published;
                    return (
                      <button
                        key={book.slug}
                        type="button"
                        data-testid={`hadith-book-cover-${book.slug}`}
                        data-published={book.is_published ? 'true' : 'false'}
                        disabled={locked}
                        onClick={() =>
                          onNavigateRelative(`/hadith/book/${encodeURIComponent(book.slug)}`)
                        }
                        style={{
                          position: 'relative',
                          minHeight: 164,
                          padding: '16px 14px 14px 18px',
                          borderRadius: 12,
                          border: `1px solid ${border}`,
                          borderLeft: `4px solid ${book.cover_accent_color}`,
                          backgroundColor: surfaceBg,
                          color: textPrimary,
                          cursor: locked ? 'default' : 'pointer',
                          opacity: locked ? 0.68 : 1,
                          textAlign: 'left',
                          display: 'flex',
                          flexDirection: 'column',
                          justifyContent: 'space-between',
                          gap: 12,
                          boxSizing: 'border-box',
                        }}
                      >
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            justifyContent: 'space-between',
                            gap: 8,
                          }}
                        >
                          <div
                            dir="rtl"
                            lang="ar"
                            style={{
                              fontFamily: ARABIC_FONT,
                              fontSize: 19,
                              lineHeight: 1.4,
                              color: book.cover_accent_color,
                              unicodeBidi: 'isolate',
                            }}
                          >
                            {book.title_ar}
                          </div>

                          {locked && (
                            <span
                              data-testid={`hadith-book-soon-${book.slug}`}
                              style={{
                                fontSize: 10.5,
                                fontWeight: 600,
                                padding: '2px 7px',
                                borderRadius: 5,
                                border: `1px solid ${border}`,
                                backgroundColor: isLight
                                  ? 'rgba(17,18,18,0.04)'
                                  : 'rgba(255,255,255,0.06)',
                                color: textMuted,
                                whiteSpace: 'nowrap',
                                flexShrink: 0,
                              }}
                            >
                              Soon
                            </span>
                          )}
                        </div>

                        <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                          <div
                            style={{
                              fontSize: 14.5,
                              fontWeight: 650,
                              color: textPrimary,
                              lineHeight: 1.3,
                            }}
                          >
                            {book.title_en}
                          </div>
                          <div
                            style={{
                              fontSize: 12,
                              color: textMuted,
                              lineHeight: 1.35,
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {book.compiler_en}
                          </div>
                          <div
                            style={{
                              marginTop: 4,
                              fontSize: 11.5,
                              color: locked ? textMuted : isLight ? '#0F766E' : '#5EEAD4',
                              fontWeight: 500,
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {(() => {
                              const packSlug = toPackBookSlug(book.slug);
                              const matchingEdition = search.availableEditions.find(
                                (ed) => ed.book_slug === packSlug
                              );
                              const countToDisplay =
                                matchingEdition && matchingEdition.hadith_count > 0
                                  ? matchingEdition.hadith_count
                                  : book.total_hadiths;
                              const langPending =
                                search.editionsLoaded &&
                                search.activeLang !== 'ar' &&
                                search.activeLang !== 'en' &&
                                search.activeLang !== 'ur' &&
                                !matchingEdition;
                              if (locked) {
                                return `${countToDisplay.toLocaleString()} narrations · Wave 2`;
                              }
                              if (langPending) {
                                return `${countToDisplay.toLocaleString()} narrations · ${VERIFIED_TRANSLATION_PENDING_NOTE}`;
                              }
                              return `${countToDisplay.toLocaleString()} narrations · Browse chapters →`;
                            })()}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>
          ) : (
            /* ACTIVE SEARCH / FILTER RESULTS STATE */
            <section
              data-testid="hadith-results-section"
              style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                  flexWrap: 'wrap',
                }}
              >
                <h2
                  style={{
                    margin: 0,
                    fontSize: 14,
                    fontWeight: 600,
                    color: textSecondary,
                  }}
                >
                  {search.debouncedQuery
                    ? `Results for “${search.debouncedQuery}”`
                    : search.activeTopic?.label_en ||
                      search.activeBook?.title_en ||
                      portionLabel ||
                      'Filtered Narrations'}
                </h2>

                {!search.loading && search.exactCitationMatched && (
                  <span
                    data-testid="hadith-exact-citation-badge"
                    style={{
                      fontSize: 11.5,
                      fontWeight: 600,
                      padding: '2px 9px',
                      borderRadius: 6,
                      color: isLight ? '#047857' : '#6EE7B7',
                      backgroundColor: isLight
                        ? 'rgba(16, 185, 129, 0.09)'
                        : 'rgba(16, 185, 129, 0.14)',
                      border: `1px solid ${
                        isLight ? 'rgba(16, 185, 129, 0.22)' : 'rgba(16, 185, 129, 0.28)'
                      }`,
                    }}
                  >
                    Exact Hadith citation matched
                  </span>
                )}
              </div>

              {search.loading ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {[0, 1, 2].map((idx) => (
                    <div
                      key={idx}
                      style={{
                        height: 170,
                        borderRadius: 12,
                        backgroundColor: surfaceBg,
                        border: `1px solid ${border}`,
                        opacity: 0.65,
                      }}
                    />
                  ))}
                </div>
              ) : search.results.length === 0 ? (
                <div
                  data-testid="hadith-empty-state"
                  style={{
                    padding: '36px 20px',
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
                  <div style={{ fontSize: 15.5, fontWeight: 600, color: textPrimary }}>
                    No verified narration matched your search
                  </div>
                  <p
                    style={{
                      margin: 0,
                      maxWidth: 460,
                      fontSize: 13.5,
                      color: textSecondary,
                      lineHeight: 1.6,
                    }}
                  >
                    Try searching by book and number (such as “Bukhari 1”), simpler English, Urdu, or
                    Roman Urdu keywords, or clearing active filters.
                  </p>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      data-testid="hadith-empty-clear-btn"
                      onClick={search.clearAll}
                      style={{
                        minHeight: 38,
                        padding: '0 14px',
                        borderRadius: 8,
                        border: `1px solid ${border}`,
                        backgroundColor: 'transparent',
                        color: textPrimary,
                        fontSize: 13,
                        fontWeight: 500,
                        cursor: 'pointer',
                      }}
                    >
                      Clear filter
                    </button>
                    <button
                      type="button"
                      onClick={() => setDrawerOpen(true)}
                      style={{
                        minHeight: 38,
                        padding: '0 14px',
                        borderRadius: 8,
                        border: `1px solid ${accent}`,
                        backgroundColor: isLight
                          ? 'rgba(20,184,166,0.1)'
                          : 'rgba(20,184,166,0.16)',
                        color: isLight ? '#0F766E' : '#5EEAD4',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Browse Collections &amp; Topics
                    </button>
                  </div>
                </div>
              ) : (
                <div
                  data-testid="hadith-results-list"
                  style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
                >
                  {search.results.map((entry) => (
                    <HadithCard
                      key={entry.id}
                      entry={entry}
                      theme={theme}
                      isSaved={savedHadiths.isSaved(entry.id)}
                      onToggleSave={handleToggleSave}
                      onOpenHadith={handleOpenHadith}
                      onOpenChapter={handleOpenChapter}
                    />
                  ))}

                  {search.hasMore && (
                    <div style={{ display: 'flex', justifyContent: 'center', paddingTop: 6 }}>
                      <button
                        type="button"
                        data-testid="hadith-load-more-btn"
                        disabled={search.loadingMore}
                        onClick={search.loadMore}
                        style={{
                          minHeight: 40,
                          padding: '0 18px',
                          borderRadius: 9,
                          border: `1px solid ${border}`,
                          backgroundColor: surfaceBg,
                          color: textPrimary,
                          fontSize: 13.5,
                          fontWeight: 500,
                          cursor: search.loadingMore ? 'default' : 'pointer',
                          opacity: search.loadingMore ? 0.6 : 1,
                        }}
                      >
                        {search.loadingMore ? 'Loading more…' : 'Load more narrations'}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Filter Drawer */}
      <HadithFilterDrawer
        open={drawerOpen}
        theme={theme}
        books={search.books}
        portion1Topics={search.portion1Topics}
        portion2Topics={search.portion2Topics}
        selectedBookSlug={search.bookSlug}
        selectedPortionTag={search.portionTag}
        selectedTopicSlug={search.topicSlug}
        onSelectFilter={search.selectFilter}
        onClearFilter={search.clearFilter}
        onClose={() => setDrawerOpen(false)}
      />
    </div>
  );
};

export default HadithSanctuaryScreen;
