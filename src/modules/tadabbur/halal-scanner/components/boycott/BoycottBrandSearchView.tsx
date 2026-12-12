/**
 * Taffarus Tadabbur — Feature #3, Phase 3 + Phase 4 Virtualized Offline Boycott Brand Search
 *
 * Strictly decoupled from Shariah Fiqh rulings.
 * Phase 4 Upgrade: Lightweight spacer-based windowed virtualization activates automatically when
 * `matches.length > 40`, capping mounted cards cleanly at `<= 18` for locked 60fps scrolling
 * across 1,500+ brands while keeping `<AlternativesStrip />` crisp inside each visible card.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, ExternalLink, Search, X } from 'lucide-react';
import {
  type BoycottCategoryFilter,
  type BoycottSearchMatch,
  searchBoycottBrands,
} from '../../search/scannerOfflineSearch';
import {
  BOYCOTT_MACRO_CATEGORIES,
  type BoycottCompanyRecord,
  type ScannerLang,
} from '../../types/scanner.types';
import { AlternativesStrip } from '../scan/AlternativesStrip';

export const BRANDS_VIRTUALIZE_THRESHOLD = 40;
export const BRANDS_MAX_MOUNTED_CARDS = 18;
const BRAND_ESTIMATED_CARD_PX = 210;
const BRAND_VIEWPORT_HEIGHT_PX = 620;
const BRAND_OVERSCAN = 3;

export interface BoycottBrandSearchViewProps {
  companies: readonly BoycottCompanyRecord[];
  lang: ScannerLang;
}

function isSafeHttpsUrl(url?: string): boolean {
  return Boolean(url && /^https:\/\//i.test(url.trim()));
}

export function computeBrandsWindow(
  totalCount: number,
  scrollTop: number,
  viewportHeight: number = BRAND_VIEWPORT_HEIGHT_PX
): {
  isVirtualized: boolean;
  startIndex: number;
  endIndex: number;
  topSpacerPx: number;
  bottomSpacerPx: number;
} {
  if (totalCount <= BRANDS_VIRTUALIZE_THRESHOLD) {
    return {
      isVirtualized: false,
      startIndex: 0,
      endIndex: totalCount,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
    };
  }

  const visibleCount = Math.ceil(viewportHeight / BRAND_ESTIMATED_CARD_PX);
  const rawStart = Math.max(0, Math.floor(scrollTop / BRAND_ESTIMATED_CARD_PX) - BRAND_OVERSCAN);
  const maxSpan = Math.min(BRANDS_MAX_MOUNTED_CARDS, visibleCount + BRAND_OVERSCAN * 2);
  const clampedStart = Math.min(rawStart, Math.max(0, totalCount - maxSpan));
  const endIndex = Math.min(totalCount, clampedStart + maxSpan);

  return {
    isVirtualized: true,
    startIndex: clampedStart,
    endIndex,
    topSpacerPx: clampedStart * BRAND_ESTIMATED_CARD_PX,
    bottomSpacerPx: Math.max(0, (totalCount - endIndex) * BRAND_ESTIMATED_CARD_PX),
  };
}

export const BoycottBrandSearchView: React.FC<BoycottBrandSearchViewProps> = ({
  companies,
  lang,
}) => {
  const [query, setQuery] = useState('');
  const [macroCategory, setMacroCategory] = useState<BoycottCategoryFilter>('ALL');
  const [scrollTop, setScrollTop] = useState(0);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const rafIdRef = useRef<number | null>(null);

  const isUrdu = lang === 'ur';

  const matches = useMemo(
    () => searchBoycottBrands(companies, query, macroCategory),
    [companies, query, macroCategory]
  );

  useEffect(() => {
    setScrollTop(0);
    if (viewportRef.current) {
      viewportRef.current.scrollTop = 0;
    }
  }, [query, macroCategory]);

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
    () => computeBrandsWindow(matches.length, scrollTop),
    [matches.length, scrollTop]
  );

  const renderedMatches = useMemo(
    () => matches.slice(windowSlice.startIndex, windowSlice.endIndex),
    [matches, windowSlice.startIndex, windowSlice.endIndex]
  );

  const renderBrandCard = (match: BoycottSearchMatch) => {
    const { company, matchedAlias, localAlternativesPk, globalAlternatives } = match;
    const showBrandArrow =
      matchedAlias.toLowerCase() !== company.parentName.toLowerCase();

    return (
      <article
        key={`${company.id}-${match.categoryId}`}
        role="listitem"
        className="hs-brand-card"
        data-testid={`brand-card-${company.id}`}
      >
        <div className="hs-brand-head">
          <div className="hs-brand-identity" dir="ltr">
            <span className="hs-brand-matched">{matchedAlias}</span>
            {showBrandArrow && (
              <>
                <ArrowRight size={13} className="hs-brand-arrow" aria-hidden="true" />
                <span className="hs-brand-parent">{company.parentName}</span>
              </>
            )}
          </div>
          <span className="hs-tie-badge" dir="ltr">
            {company.tieType}
          </span>
        </div>

        <div className="hs-brand-meta" dir="ltr">
          <span>{company.macroCategory}</span>
          <span aria-hidden="true">·</span>
          <span>{company.category}</span>
        </div>

        <p
          className="hs-ruling-text"
          dir={isUrdu ? 'rtl' : 'ltr'}
          lang={lang}
        >
          {company.reason[lang]}
        </p>

        {company.proofSources.length > 0 && (
          <div className="hs-proof-list">
            {company.proofSources
              .filter((src) => isSafeHttpsUrl(src.url))
              .map((src) => (
                <a
                  key={src.url + src.label}
                  href={src.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hs-link-inline"
                  dir="ltr"
                >
                  <span>Proof Source · {src.label}</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              ))}
          </div>
        )}

        <AlternativesStrip
          localAlternativesPk={localAlternativesPk}
          globalAlternatives={globalAlternatives}
          lang={lang}
        />
      </article>
    );
  };

  return (
    <section
      className="hs-directory"
      aria-label="Boycott Brand Search"
      data-testid="boycott-brand-search-view"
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
              ? 'برانڈ تلاش کریں: Nestle, Lays, Unilever, Apple...'
              : 'Search Nestle, Lays, Unilever, Apple...'
          }
          aria-label="Search brands and parent companies"
          data-testid="brands-search-input"
          dir="ltr"
        />
        {query.length > 0 && (
          <button
            type="button"
            className="hs-search-clear"
            onClick={() => setQuery('')}
            aria-label="Clear brand search"
          >
            <X size={15} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* 6 Quick Category Filter Chips (+ All) */}
      <div className="hs-filter-strip" role="group" aria-label="Filter by Industry Category">
        <button
          type="button"
          className={`hs-filter-pill ${macroCategory === 'ALL' ? 'is-active' : ''}`}
          aria-pressed={macroCategory === 'ALL'}
          onClick={() => setMacroCategory('ALL')}
          data-testid="brand-category-all"
        >
          <span>{isUrdu ? 'تمام' : 'All'}</span>
        </button>

        {BOYCOTT_MACRO_CATEGORIES.map((cat) => {
          const active = macroCategory === cat;
          return (
            <button
              key={cat}
              type="button"
              className={`hs-filter-pill ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              onClick={() => setMacroCategory(active ? 'ALL' : cat)}
              data-testid={`brand-category-${cat.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}
            >
              <span dir="ltr">{cat}</span>
            </button>
          );
        })}
      </div>

      {/* Results or Clean "Not Listed in Database" Empty State (Virtualized when > 40 items) */}
      {matches.length === 0 ? (
        <div className="hs-empty-box" data-testid="brands-not-listed-state">
          <div className="hs-empty-title" dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
            {isUrdu ? 'ڈیٹابیس میں شامل نہیں' : 'Not Listed in Database'}
          </div>
          <p className="hs-empty-sub" dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
            {isUrdu
              ? 'یہ برانڈ تفرس کے مصدقہ کارپوریٹ بائیکاٹ ڈیٹابیس میں درج نہیں ہے۔'
              : 'This brand is not listed in Taffarus’s verified corporate boycott database.'}
          </p>
        </div>
      ) : windowSlice.isVirtualized ? (
        <div
          ref={viewportRef}
          className="hs-virtual-viewport"
          onScroll={handleViewportScroll}
          data-testid="brands-virtual-viewport"
          data-virtualized="true"
          data-mounted-count={renderedMatches.length}
        >
          {windowSlice.topSpacerPx > 0 && (
            <div style={{ height: `${windowSlice.topSpacerPx}px` }} aria-hidden="true" />
          )}
          <div className="hs-list-stack" role="list" aria-label="Boycott Brand Results">
            {renderedMatches.map(renderBrandCard)}
          </div>
          {windowSlice.bottomSpacerPx > 0 && (
            <div style={{ height: `${windowSlice.bottomSpacerPx}px` }} aria-hidden="true" />
          )}
        </div>
      ) : (
        <div
          className="hs-list-stack"
          role="list"
          aria-label="Boycott Brand Results"
          data-virtualized="false"
          data-mounted-count={renderedMatches.length}
        >
          {renderedMatches.map(renderBrandCard)}
        </div>
      )}
    </section>
  );
};
