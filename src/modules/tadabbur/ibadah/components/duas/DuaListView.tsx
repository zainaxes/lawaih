/**
 * Taffarus Tadabbur — Category, Sequence & Saved Dua List View (`DuaListView`)
 *
 * Features:
 *  - Compact sticky header (Back button, title, sequence progress fraction + thin fill bar,
 *    and `Reset Today's Progress` action)
 *  - Phase 4 60fps Virtualized Windowing for long lists (> 25 items) with dynamic item
 *    height measurement, strictly capping rendered DOM nodes at <= 15 at any scroll position
 *  - Smooth auto-scroll to the next uncompleted Dua after a 280ms beat when a counted Dua hits 0
 *  - Clean 1-line empty state for Saved Vault
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, RotateCcw } from 'lucide-react';
import type { DuaItem } from '../../types/ibadah.types';
import type { MushafPointerResolver } from '../../services/mushafPointerResolver';
import type { IbadahReaderPrefs } from '../../storage/ibadahDb';
import { DuaCard } from './DuaCard';

export const VIRTUALIZATION_THRESHOLD = 25;
export const MAX_VIRTUAL_WINDOW_NODES = 15;
export const DEFAULT_ESTIMATED_CARD_HEIGHT = 280;
export const VIRTUAL_CARD_GAP_PX = 16;

export interface VirtualWindowInput {
  itemCount: number;
  scrollTop: number;
  viewportHeight: number;
  heights?: ReadonlyMap<number, number>;
  defaultHeight?: number;
  gapPx?: number;
  overscan?: number;
  maxRenderedNodes?: number;
}

export interface VirtualWindowResult {
  startIndex: number;
  endIndex: number; // inclusive; -1 when itemCount === 0
  topSpacerPx: number;
  bottomSpacerPx: number;
  totalHeightPx: number;
  visibleCount: number;
}

/**
 * Pure, deterministic dynamic-height window calculator for 60fps list virtualization.
 * Guarantees `visibleCount <= maxRenderedNodes` (default 15) for any scroll position.
 */
export function computeVirtualWindow(input: VirtualWindowInput): VirtualWindowResult {
  const {
    itemCount,
    scrollTop,
    viewportHeight,
    heights,
    defaultHeight = DEFAULT_ESTIMATED_CARD_HEIGHT,
    gapPx = VIRTUAL_CARD_GAP_PX,
    overscan = 2,
    maxRenderedNodes = MAX_VIRTUAL_WINDOW_NODES,
  } = input;

  if (itemCount <= 0) {
    return {
      startIndex: 0,
      endIndex: -1,
      topSpacerPx: 0,
      bottomSpacerPx: 0,
      totalHeightPx: 0,
      visibleCount: 0,
    };
  }

  const offsets = new Array<number>(itemCount + 1);
  offsets[0] = 0;
  for (let i = 0; i < itemCount; i++) {
    const h = heights?.get(i) ?? defaultHeight;
    const stride = h + (i < itemCount - 1 ? gapPx : 0);
    offsets[i + 1] = offsets[i] + Math.max(40, stride);
  }

  const totalHeightPx = offsets[itemCount];
  const clampedScrollTop = Math.max(0, Math.min(scrollTop, totalHeightPx));
  const viewBottom = clampedScrollTop + Math.max(200, viewportHeight);

  // Binary search for first item whose bottom exceeds clampedScrollTop
  let lo = 0;
  let hi = itemCount - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (offsets[mid + 1] <= clampedScrollTop) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  const firstVisible = lo;

  // Scan forward for last item whose top is inside viewport
  let lastVisible = firstVisible;
  while (lastVisible + 1 < itemCount && offsets[lastVisible + 1] < viewBottom) {
    lastVisible += 1;
  }

  let startIndex = Math.max(0, firstVisible - overscan);
  let endIndex = Math.min(itemCount - 1, lastVisible + overscan);

  // Enforce strict upper bound on rendered DOM nodes (<= 15)
  const cap = Math.max(1, maxRenderedNodes);
  if (endIndex - startIndex + 1 > cap) {
    const center = Math.floor((firstVisible + lastVisible) / 2);
    startIndex = Math.max(0, Math.min(center - Math.floor(cap / 2), itemCount - cap));
    endIndex = Math.min(itemCount - 1, startIndex + cap - 1);
  }

  const topSpacerPx = offsets[startIndex];
  const bottomSpacerPx = Math.max(0, totalHeightPx - offsets[endIndex + 1]);

  return {
    startIndex,
    endIndex,
    topSpacerPx,
    bottomSpacerPx,
    totalHeightPx,
    visibleCount: endIndex - startIndex + 1,
  };
}

export interface DuaListViewProps {
  title: string;
  urduTitle?: string;
  mode: 'category' | 'sequence' | 'saved';
  duas: DuaItem[];
  prefs: IbadahReaderPrefs;
  mushafResolver: MushafPointerResolver;
  getRemainingCount: (dua: DuaItem) => number;
  isDuaSaved: (duaId: string) => boolean;
  onBack: () => void;
  onIncreaseFont: () => void;
  onDecreaseFont: () => void;
  onToggleUrdu: () => void;
  onToggleEnglish: () => void;
  onTogglePhonetics: () => void;
  onToggleSave: (duaId: string) => void;
  onTapCount: (dua: DuaItem) => void;
  onResetCount: (dua: DuaItem) => void;
  onResetPackProgress: (duasInPack: readonly DuaItem[]) => void;
}

function findScrollAncestor(el: HTMLElement | null): HTMLElement | Window | null {
  if (typeof window === 'undefined' || !el) return null;
  let current: HTMLElement | null = el.parentElement;
  while (current) {
    const style = window.getComputedStyle(current);
    const overflowY = style.overflowY;
    if (overflowY === 'auto' || overflowY === 'scroll') {
      return current;
    }
    current = current.parentElement;
  }
  return window;
}

export const DuaListView: React.FC<DuaListViewProps> = ({
  title,
  urduTitle,
  mode,
  duas,
  prefs,
  mushafResolver,
  getRemainingCount,
  isDuaSaved,
  onBack,
  onIncreaseFont,
  onDecreaseFont,
  onToggleUrdu,
  onToggleEnglish,
  onTogglePhonetics,
  onToggleSave,
  onTapCount,
  onResetCount,
  onResetPackProgress,
}) => {
  const listStackRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const measuredHeightsRef = useRef<Map<number, number>>(new Map());
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const isVirtualized = duas.length > VIRTUALIZATION_THRESHOLD;

  const [scrollState, setScrollState] = useState<{ scrollTop: number; viewportHeight: number }>({
    scrollTop: 0,
    viewportHeight: 800,
  });
  const [measureVersion, setMeasureVersion] = useState(0);

  // Reset measured heights when list identity/length changes
  useEffect(() => {
    measuredHeightsRef.current.clear();
    setMeasureVersion((v) => v + 1);
  }, [duas]);

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
    };
  }, []);

  // Track scroll position relative to list top using rAF for 60fps window updates
  useEffect(() => {
    if (!isVirtualized || typeof window === 'undefined') return;
    const container = listStackRef.current;
    if (!container) return;

    const scroller = findScrollAncestor(container) ?? window;
    let rafId: number | null = null;

    const updateMetrics = () => {
      rafId = null;
      const listEl = listStackRef.current;
      if (!listEl) return;

      let relativeScrollTop = 0;
      let viewportHeight = window.innerHeight || 800;

      if (scroller === window) {
        const rect = listEl.getBoundingClientRect();
        relativeScrollTop = Math.max(0, -rect.top);
      } else {
        const scrollerEl = scroller as HTMLElement;
        const scrollerRect = scrollerEl.getBoundingClientRect();
        const listRect = listEl.getBoundingClientRect();
        relativeScrollTop = Math.max(0, scrollerRect.top - listRect.top);
        viewportHeight = scrollerEl.clientHeight || viewportHeight;
      }

      setScrollState((prev) => {
        if (
          Math.abs(prev.scrollTop - relativeScrollTop) < 8 &&
          Math.abs(prev.viewportHeight - viewportHeight) < 8
        ) {
          return prev;
        }
        return { scrollTop: relativeScrollTop, viewportHeight };
      });
    };

    const onScrollOrResize = () => {
      if (rafId !== null) return;
      rafId = window.requestAnimationFrame(updateMetrics);
    };

    updateMetrics();
    scroller.addEventListener('scroll', onScrollOrResize, { passive: true });
    window.addEventListener('resize', onScrollOrResize, { passive: true });

    return () => {
      if (rafId !== null) window.cancelAnimationFrame(rafId);
      scroller.removeEventListener('scroll', onScrollOrResize);
      window.removeEventListener('resize', onScrollOrResize);
    };
  }, [isVirtualized]);

  const virtualWindow = useMemo(() => {
    if (!isVirtualized) {
      return {
        startIndex: 0,
        endIndex: duas.length - 1,
        topSpacerPx: 0,
        bottomSpacerPx: 0,
        totalHeightPx: 0,
        visibleCount: duas.length,
      };
    }
    // `measureVersion` triggers recomputation after ResizeObserver updates measured heights
    void measureVersion;
    return computeVirtualWindow({
      itemCount: duas.length,
      scrollTop: scrollState.scrollTop,
      viewportHeight: scrollState.viewportHeight,
      heights: measuredHeightsRef.current,
      maxRenderedNodes: MAX_VIRTUAL_WINDOW_NODES,
    });
  }, [isVirtualized, duas.length, scrollState.scrollTop, scrollState.viewportHeight, measureVersion]);

  const visibleDuas = useMemo(() => {
    if (!isVirtualized) return duas.map((dua, index) => ({ dua, index }));
    if (virtualWindow.endIndex < virtualWindow.startIndex) return [];
    const slice: Array<{ dua: DuaItem; index: number }> = [];
    for (let i = virtualWindow.startIndex; i <= virtualWindow.endIndex; i++) {
      if (duas[i]) slice.push({ dua: duas[i], index: i });
    }
    return slice;
  }, [isVirtualized, duas, virtualWindow.startIndex, virtualWindow.endIndex]);

  // Measure rendered cards dynamically when virtualized
  const measureCardHeight = useCallback((index: number, el: HTMLDivElement | null) => {
    if (!el) return;
    const h = el.getBoundingClientRect().height;
    if (h > 0) {
      const prev = measuredHeightsRef.current.get(index);
      if (prev === undefined || Math.abs(prev - h) >= 2) {
        measuredHeightsRef.current.set(index, h);
        setMeasureVersion((v) => v + 1);
      }
    }
  }, []);

  const progress = useMemo(() => {
    const total = duas.length;
    let completed = 0;
    let anyStarted = false;
    for (const d of duas) {
      const rem = getRemainingCount(d);
      if (rem === 0) completed += 1;
      if (rem < d.repetitions) anyStarted = true;
    }
    return {
      completed,
      total,
      ratio: total > 0 ? completed / total : 0,
      anyStarted,
    };
  }, [duas, getRemainingCount]);

  const handleCountComplete = useCallback(
    (completedDua: DuaItem) => {
      const idx = duas.findIndex((d) => d.id === completedDua.id);
      if (idx === -1) return;

      // Find next uncompleted dua after current index
      const nextIdx = duas.findIndex((d, i) => i > idx && getRemainingCount(d) > 0);
      if (nextIdx === -1) return;
      const nextDua = duas[nextIdx];

      if (scrollTimerRef.current) clearTimeout(scrollTimerRef.current);
      scrollTimerRef.current = setTimeout(() => {
        const prefersReducedMotion =
          typeof window !== 'undefined' &&
          typeof window.matchMedia === 'function' &&
          window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth';

        const node = cardRefs.current.get(nextDua.id);
        if (node && typeof node.scrollIntoView === 'function') {
          node.scrollIntoView({ behavior, block: 'start' });
          return;
        }

        // Virtualized offscreen target: scroll ancestor to measured offset
        if (isVirtualized && listStackRef.current && typeof window !== 'undefined') {
          let targetOffset = 0;
          for (let i = 0; i < nextIdx; i++) {
            targetOffset +=
              (measuredHeightsRef.current.get(i) ?? DEFAULT_ESTIMATED_CARD_HEIGHT) +
              VIRTUAL_CARD_GAP_PX;
          }
          const scroller = findScrollAncestor(listStackRef.current);
          if (scroller && scroller !== window) {
            const scrollerEl = scroller as HTMLElement;
            const scrollerRect = scrollerEl.getBoundingClientRect();
            const listRect = listStackRef.current.getBoundingClientRect();
            const listTopInScroller = scrollerEl.scrollTop + (listRect.top - scrollerRect.top);
            scrollerEl.scrollTo({
              top: Math.max(0, listTopInScroller + targetOffset - 76),
              behavior,
            });
          } else {
            const listTopInPage =
              window.scrollY + listStackRef.current.getBoundingClientRect().top;
            window.scrollTo({
              top: Math.max(0, listTopInPage + targetOffset - 76),
              behavior,
            });
          }
        }
      }, 280);
    },
    [duas, getRemainingCount, isVirtualized]
  );

  const showResetProgress = mode === 'sequence' || progress.anyStarted;

  return (
    <section
      aria-label={title}
      data-testid={`ibadah-list-view-${mode}`}
      className="ibadah-list-view"
    >
      <header className="ibadah-list-header">
        <div className="ibadah-list-header-row">
          <button
            type="button"
            data-testid="ibadah-list-back"
            aria-label="Back to Duas & Azkar"
            onClick={onBack}
            className="ibadah-icon-btn"
          >
            <ArrowLeft size={18} strokeWidth={1.5} aria-hidden="true" />
            <span>Back</span>
          </button>

          <div className="ibadah-list-heading-group">
            <h2 className="ibadah-list-title">{title}</h2>
            {urduTitle ? (
              <span dir="rtl" lang="ur" className="ibadah-list-title-ur">
                {urduTitle}
              </span>
            ) : null}
          </div>

          <div className="ibadah-list-header-right">
            {mode === 'sequence' && progress.total > 0 ? (
              <span
                data-testid="ibadah-sequence-progress"
                className="ibadah-list-fraction"
              >
                {progress.completed}/{progress.total}
              </span>
            ) : null}

            {showResetProgress && duas.length > 0 ? (
              <button
                type="button"
                data-testid="ibadah-reset-pack-progress"
                aria-label="Reset Today's Progress"
                onClick={() => onResetPackProgress(duas)}
                className="ibadah-reset-pack-btn"
              >
                <RotateCcw size={14} strokeWidth={1.5} aria-hidden="true" />
                <span>Reset Today&apos;s Progress</span>
              </button>
            ) : null}
          </div>
        </div>

        {mode === 'sequence' ? (
          <div className="ibadah-list-progress-track" aria-hidden="true">
            <div
              className="ibadah-list-progress-fill"
              style={{ transform: `scaleX(${progress.ratio})` }}
            />
          </div>
        ) : null}
      </header>

      {duas.length === 0 ? (
        <div
          data-testid="ibadah-list-empty"
          className="ibadah-empty-state"
        >
          {mode === 'saved' ? 'No saved duas yet.' : 'No duas in this list.'}
        </div>
      ) : (
        <div
          ref={listStackRef}
          data-testid={isVirtualized ? 'ibadah-virtual-list' : 'ibadah-card-stack'}
          data-virtualized={isVirtualized ? 'true' : 'false'}
          data-total-count={duas.length}
          data-rendered-count={visibleDuas.length}
          className="ibadah-card-stack"
        >
          {isVirtualized && virtualWindow.topSpacerPx > 0 ? (
            <div
              aria-hidden="true"
              data-testid="ibadah-virtual-spacer-top"
              style={{ height: `${virtualWindow.topSpacerPx}px`, flexShrink: 0 }}
            />
          ) : null}

          {visibleDuas.map(({ dua, index }) => (
            <div
              key={dua.id}
              ref={(el) => {
                if (el) {
                  cardRefs.current.set(dua.id, el);
                  if (isVirtualized) {
                    measureCardHeight(index, el);
                  }
                } else {
                  cardRefs.current.delete(dua.id);
                }
              }}
              className="ibadah-card-anchor"
            >
              <DuaCard
                dua={dua}
                prefs={prefs}
                mushafResolver={mushafResolver}
                remainingCount={getRemainingCount(dua)}
                isSaved={isDuaSaved(dua.id)}
                onIncreaseFont={onIncreaseFont}
                onDecreaseFont={onDecreaseFont}
                onToggleUrdu={onToggleUrdu}
                onToggleEnglish={onToggleEnglish}
                onTogglePhonetics={onTogglePhonetics}
                onToggleSave={onToggleSave}
                onTapCount={onTapCount}
                onResetCount={onResetCount}
                onCountComplete={handleCountComplete}
              />
            </div>
          ))}

          {isVirtualized && virtualWindow.bottomSpacerPx > 0 ? (
            <div
              aria-hidden="true"
              data-testid="ibadah-virtual-spacer-bottom"
              style={{ height: `${virtualWindow.bottomSpacerPx}px`, flexShrink: 0 }}
            />
          ) : null}
        </div>
      )}
    </section>
  );
};

export default DuaListView;
