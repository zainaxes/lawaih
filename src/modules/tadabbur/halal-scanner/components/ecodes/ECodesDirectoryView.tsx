/**
 * Taffarus Tadabbur — Feature #3, Phase 3 + Phase 4 Virtualized Offline E-Codes Directory
 *
 * Instant zero-debounce (<16ms) search across SANHA & Darul Ifta Ahlesunnat E-Numbers / INS codes.
 * Phase 4 Upgrade: Lightweight spacer-based windowed virtualization activates automatically when
 * `visibleEntries.length > 40`, strictly capping mounted rows to `<= 18` at any scroll position
 * for locked 60fps scrolling on budget Android while preserving variable-height inline expansion.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink, Search, X } from 'lucide-react';
import {
  countECodesByTier,
  type ECodeTierFilter,
  searchECodes,
} from '../../search/scannerOfflineSearch';
import type { ECodeRecord, ScannerLang } from '../../types/scanner.types';
import { LazyOfficialVideoPlayer } from '../fiqh/LazyOfficialVideoPlayer';

export const ECODES_VIRTUALIZE_THRESHOLD = 40;
export const ECODES_MAX_MOUNTED_ROWS = 18;
const ECODE_ESTIMATED_ROW_PX = 66;
const ECODE_VIEWPORT_HEIGHT_PX = 560;
const ECODE_OVERSCAN = 3;

export interface ECodesDirectoryViewProps {
  eCodes: readonly ECodeRecord[];
  lang: ScannerLang;
  isOnline?: boolean;
}

const FILTER_TIERS: ReadonlyArray<{
  id: ECodeTierFilter;
  labelEn: string;
  labelUr: string;
}> = [
  { id: 'ALL', labelEn: 'All', labelUr: 'تمام' },
  { id: 'HALAL', labelEn: 'Halal', labelUr: 'حلال' },
  { id: 'MASHBOOH', labelEn: 'Mashbooh', labelUr: 'مشکوک' },
  { id: 'HARAM', labelEn: 'Haram', labelUr: 'حرام' },
];

function isSafeHttpsUrl(url?: string): boolean {
  return Boolean(url && /^https:\/\//i.test(url.trim()));
}

export function computeECodesWindow(
  totalCount: number,
  scrollTop: number,
  viewportHeight: number = ECODE_VIEWPORT_HEIGHT_PX
): {
  isVirtualized: boolean;
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
} {
  if (totalCount <= ECODES_VIRTUALIZE_THRESHOLD) {
    return {
      isVirtualized: false,
      startIndex: 0,
      endIndex: totalCount,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
    };
  }

  const visibleCount = Math.ceil(viewportHeight / ECODE_ESTIMATED_ROW_PX);
  const rawStart = Math.max(0, Math.floor(scrollTop / ECODE_ESTIMATED_ROW_PX) - ECODE_OVERSCAN);
  const maxSpan = Math.min(ECODES_MAX_MOUNTED_ROWS, visibleCount + ECODE_OVERSCAN * 2);
  const clampedStart = Math.min(rawStart, Math.max(0, totalCount - maxSpan));
  const endIndex = Math.min(totalCount, clampedStart + maxSpan);

  return {
    isVirtualized: true,
    startIndex: clampedStart,
    endIndex,
    topSpacerPx: clampedStart * ECODE_ESTIMATED_ROW_PX,
    bottomSpacerPx: Math.max(0, (totalCount - endIndex) * ECODE_ESTIMATED_ROW_PX),
  };
}

export const ECodesDirectoryView: React.FC<ECodesDirectoryViewProps> = ({
  eCodes,
  lang,
  isOnline,
}) => {
  const [query, setQuery] = useState('');
  const [tierFilter, setTierFilter] = useState<ECodeTierFilter>('ALL');
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const [activeVideoCode, setActiveVideoCode] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const isUrdu = lang === 'ur';

  const queryMatchesAllTiers = useMemo(
    () => searchECodes(eCodes, query, 'ALL'),
    [eCodes, query]
  );

  const tierCounts = useMemo(
    () => countECodesByTier(queryMatchesAllTiers),
    [queryMatchesAllTiers]
  );

  const visibleEntries = useMemo(
    () => searchECodes(eCodes, query, tierFilter),
    [eCodes, query, tierFilter]
  );

  // Reset scroll position smoothly when filter or search query changes
  useEffect(() => {
    setScrollTop(0);
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
    }
  }, [query, tierFilter]);

  useEffect(() => {
    return () => {
      if (rafIdRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafIdRef.current);
      }
    };
  }, []);

  const handleViewportScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    const nextTop = e.currentTarget.scrollTop;
    if (typeof requestAnimationFrame !== 'function') {
      setScrollTop(nextTop);
      return;
    }
    if (rafIdRef.current !== null) return;
    rafIdRef.current = requestAnimationFrame(() => {
      rafIdRef.current = null;
      setScrollTop(nextTop);
    });
  }, []);

  const windowSlice = useMemo(
    () => computeECodesWindow(visibleEntries.length, scrollTop),
    [visibleEntries.length, scrollTop]
  );

  const renderedEntries = useMemo(
    () => visibleEntries.slice(windowSlice.startIndex, windowSlice.endIndex),
    [visibleEntries, windowSlice.startIndex, windowSlice.endIndex]
  );

  const renderRow = (entry: ECodeRecord) => {
    const isOpen = expandedCode === entry.code;
    const tone = entry.verdict.toLowerCase();
    const insLabel = entry.insNumber ? `INS ${entry.insNumber}` : null;

    return (
      <article
        key={entry.code}
        role="listitem"
        className={`hs-ecode-row hs-border-${tone} ${isOpen ? 'is-open' : ''}`}
        data-testid={`ecode-row-${entry.code}`}
      >
        <button
          type="button"
          className="hs-ecode-trigger"
          aria-expanded={isOpen}
          onClick={() => {
            setExpandedCode(isOpen ? null : entry.code);
            if (isOpen && activeVideoCode === entry.code) {
              setActiveVideoCode(null);
            }
          }}
        >
          <div className="hs-ecode-codes" dir="ltr">
            <span className="hs-code-pill">{entry.code}</span>
            {insLabel && <span className="hs-ins-tag">{insLabel}</span>}
          </div>

          <div
            className="hs-ecode-name"
            dir={isUrdu ? 'rtl' : 'ltr'}
            lang={lang}
          >
            {entry.name[lang]}
          </div>

          <div className="hs-ecode-right">
            <span className={`hs-tier-badge hs-tier-${tone}`}>
              {entry.verdict}
            </span>
            {isOpen ? (
              <ChevronUp size={16} aria-hidden="true" />
            ) : (
              <ChevronDown size={16} aria-hidden="true" />
            )}
          </div>
        </button>

        {isOpen && (
          <div className="hs-ecode-detail" data-testid={`ecode-detail-${entry.code}`}>
            <p
              className="hs-ruling-text"
              dir={isUrdu ? 'rtl' : 'ltr'}
              lang={lang}
            >
              {entry.hanafiRuling[lang]}
            </p>

            {entry.verdict === 'MASHBOOH' && entry.actionNote && (
              <div
                className="hs-action-note"
                dir={isUrdu ? 'rtl' : 'ltr'}
                lang={lang}
              >
                {entry.actionNote[lang]}
              </div>
            )}

            <div className="hs-citation-row">
              <span className="hs-citation-text" dir="ltr">
                {entry.citationLabel}
              </span>
              {isSafeHttpsUrl(entry.citationUrl) && (
                <a
                  href={entry.citationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hs-link-inline"
                  dir="ltr"
                >
                  <span>Reference</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              )}
            </div>

            {entry.r2Key && (
              <LazyOfficialVideoPlayer
                r2Key={entry.r2Key}
                posterR2Key={entry.posterR2Key}
                scholarName={entry.scholarName || 'Darul Ifta Ahlesunnat'}
                lang={lang}
                isOnline={isOnline}
                isOpen={activeVideoCode === entry.code}
                onToggle={(next) =>
                  setActiveVideoCode(next ? entry.code : null)
                }
              />
            )}
          </div>
        )}
      </article>
    );
  };

  return (
    <section
      className="hs-directory"
      aria-label="E-Codes Directory"
      data-testid="ecodes-directory-view"
    >
      {/* Instant Zero-Debounce Search Bar */}
      <div className="hs-search-wrap">
        <Search size={16} className="hs-search-icon" aria-hidden="true" />
        <input
          type="search"
          className="hs-search-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={
            isUrdu
              ? 'تلاش کریں: E471, INS 120, Gelatin...'
              : 'Search E471, INS 120, Gelatin...'
          }
          aria-label="Search E-Codes and INS numbers"
          data-testid="ecodes-search-input"
          dir="ltr"
        />
        {query.length > 0 && (
          <button
            type="button"
            className="hs-search-clear"
            onClick={() => setQuery('')}
            aria-label="Clear search"
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 4 Filter Pills with Live Counts */}
      <div className="hs-filter-strip" role="group" aria-label="Filter E-Codes by Hanafi Ruling">
        {FILTER_TIERS.map((tier) => {
          const active = tierFilter === tier.id;
          return (
            <button
              key={tier.id}
              type="button"
              className={`hs-filter-pill hs-pill-${tier.id.toLowerCase()} ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              onClick={() => setTierFilter(tier.id)}
              data-testid={`ecode-filter-${tier.id.toLowerCase()}`}
            >
              <span dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
                {isUrdu ? tier.labelUr : tier.labelEn}
              </span>
              <span className="hs-filter-count" dir="ltr">
                {tierCounts[tier.id]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Scannable Expandable Rows (Windowed Virtualization when > 40 rows) */}
      {visibleEntries.length === 0 ? (
        <div className="hs-empty-box" data-testid="ecodes-empty-state">
          <div className="hs-empty-title" dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
            {isUrdu ? 'کوئی ای کوڈ نہیں ملا' : 'No Matching E-Codes Found'}
          </div>
          <p className="hs-empty-sub" dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
            {isUrdu
              ? 'نمبر (مثلاً 471 یا 120) یا جزو کا نام (مثلاً Gelatin) درج کر کے دیکھیں۔'
              : 'Try a numeric INS code (e.g. 471, 120) or ingredient name (e.g. Gelatin, Carmine).'}
          </p>
        </div>
      ) : windowSlice.isVirtualized ? (
        <div
          ref={viewportRef}
          className="hs-virtual-viewport"
          onScroll={handleViewportScroll}
          data-testid="ecodes-virtual-viewport"
          data-virtualized="true"
          data-mounted-count={renderedEntries.length}
        >
          {windowSlice.topSpacerPx > 0 && (
            <div style={{ height: `${windowSlice.topSpacerPx}px` }} aria-hidden="true" />
          )}
          <div className="hs-list-stack" role="list" aria-label="E-Codes List">
            {renderedEntries.map(renderRow)}
          </div>
          {windowSlice.bottomSpacerPx > 0 && (
            <div style={{ height: `${windowSlice.bottomSpacerPx}px` }} aria-hidden="true" />
          )}
        </div>
      ) : (
        <div
          className="hs-list-stack"
          role="list"
          aria-label="E-Codes List"
          data-virtualized="false"
          data-mounted-count={renderedEntries.length}
        >
          {renderedEntries.map(renderRow)}
        </div>
      )}
    </section>
  );
};
