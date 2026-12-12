/**
 * Taffarus Tadabbur — Feature #4: 60fps Windowed Virtualized Name List (`VirtualizedNameList.tsx`)
 *
 * Lightweight, dependency-minimal windowed renderer for large letter buckets (1,000+ names):
 *  - Fixed row height (`72px`) for zero layout thrash
 *  - Windowed mounting with `overscan: 4`, strictly capping mounted `NameRowCard` nodes <= 18
 *    at any scroll position
 *  - Triggers `onEndReached()` cleanly when scrolling within 5 rows of the bottom to load
 *    the next Cloudflare D1 cursor page online
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { NameEntry, NamesLang } from '../../types/names.types';
import { NameRowCard } from '../browse/NameRowCard';

export const VIRTUAL_NAME_ROW_HEIGHT_PX = 72;
export const VIRTUAL_DEFAULT_VIEWPORT_HEIGHT_PX = 504; // 7 visible rows
export const VIRTUAL_DEFAULT_OVERSCAN = 4;
export const VIRTUAL_MAX_MOUNTED_ROWS = 18;
export const VIRTUAL_END_REACHED_THRESHOLD_ROWS = 5;

export interface VirtualizedWindowParams {
  totalCount: number;
  scrollTop: number;
  viewportHeight?: number;
  rowHeight?: number;
  overscan?: number;
  maxMountedRows?: number;
}

export interface VirtualizedWindowResult {
  startIndex: number;
  endIndex: number; // exclusive
  mountedCount: number;
  totalHeightPx: number;
  offsetTopPx: number;
  isNearEnd: boolean;
}

/**
 * Pure deterministic window calculation for `VirtualizedNameList` (60fps, zero layout thrash).
 */
export function computeVirtualizedWindow(
  params: VirtualizedWindowParams
): VirtualizedWindowResult {
  const totalCount = Math.max(0, Math.floor(params.totalCount));
  const rowHeight = params.rowHeight ?? VIRTUAL_NAME_ROW_HEIGHT_PX;
  const viewportHeight = params.viewportHeight ?? VIRTUAL_DEFAULT_VIEWPORT_HEIGHT_PX;
  const overscan = params.overscan ?? VIRTUAL_DEFAULT_OVERSCAN;
  const maxMountedRows = params.maxMountedRows ?? VIRTUAL_MAX_MOUNTED_ROWS;

  if (totalCount === 0) {
    return {
      startIndex: 0,
      endIndex: 0,
      mountedCount: 0,
      totalHeightPx: 0,
      offsetTopPx: 0,
      isNearEnd: false,
    };
  }

  const clampedScrollTop = Math.max(0, params.scrollTop);
  const visibleRows = Math.max(1, Math.ceil(viewportHeight / rowHeight));
  const firstVisible = Math.min(
    totalCount - 1,
    Math.max(0, Math.floor(clampedScrollTop / rowHeight))
  );

  let startIndex = Math.max(0, firstVisible - overscan);
  let endIndex = Math.min(totalCount, firstVisible + visibleRows + overscan);

  // Hard cap mounted row nodes <= maxMountedRows (18) to guarantee 60fps on budget Android devices
  if (endIndex - startIndex > maxMountedRows) {
    endIndex = Math.min(totalCount, startIndex + maxMountedRows);
  }

  const isNearEnd =
    totalCount > 0 && endIndex >= Math.max(1, totalCount - VIRTUAL_END_REACHED_THRESHOLD_ROWS);

  return {
    startIndex,
    endIndex,
    mountedCount: Math.max(0, endIndex - startIndex),
    totalHeightPx: totalCount * rowHeight,
    offsetTopPx: startIndex * rowHeight,
    isNearEnd,
  };
}

export interface VirtualizedNameListProps {
  entries: readonly NameEntry[];
  lang: NamesLang;
  isShortlisted: (entryId: string) => boolean;
  onSelectEntry: (entry: NameEntry) => void;
  onToggleShortlist: (entry: NameEntry) => void;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  onEndReached?: () => void;
  viewportHeightPx?: number;
  /** Optional initial scroll offset (useful for deterministic virtualization tests & restoration). */
  initialScrollTop?: number;
}

export const VirtualizedNameList: React.FC<VirtualizedNameListProps> = ({
  entries,
  lang,
  isShortlisted,
  onSelectEntry,
  onToggleShortlist,
  hasMore = false,
  isLoadingMore = false,
  onEndReached,
  viewportHeightPx = VIRTUAL_DEFAULT_VIEWPORT_HEIGHT_PX,
  initialScrollTop = 0,
}) => {
  const [scrollTop, setScrollTop] = useState<number>(initialScrollTop);
  const rafRef = useRef<number | null>(null);
  const pendingScrollTopRef = useRef<number>(initialScrollTop);
  const lastTriggeredLengthRef = useRef<number>(-1);

  useEffect(() => {
    setScrollTop(initialScrollTop);
    pendingScrollTopRef.current = initialScrollTop;
  }, [initialScrollTop]);

  // Reset pagination deduplication key whenever the dataset changes length
  useEffect(() => {
    if (entries.length !== lastTriggeredLengthRef.current) {
      lastTriggeredLengthRef.current = -1;
    }
  }, [entries.length]);

  const windowSlice = useMemo(
    () =>
      computeVirtualizedWindow({
        totalCount: entries.length,
        scrollTop,
        viewportHeight: viewportHeightPx,
        rowHeight: VIRTUAL_NAME_ROW_HEIGHT_PX,
        overscan: VIRTUAL_DEFAULT_OVERSCAN,
        maxMountedRows: VIRTUAL_MAX_MOUNTED_ROWS,
      }),
    [entries.length, scrollTop, viewportHeightPx]
  );

  // Fire `onEndReached` when scrolling within 5 rows of bottom
  useEffect(() => {
    if (!onEndReached || !hasMore || isLoadingMore) return;
    if (windowSlice.isNearEnd && lastTriggeredLengthRef.current !== entries.length) {
      lastTriggeredLengthRef.current = entries.length;
      onEndReached();
    }
  }, [windowSlice.isNearEnd, hasMore, isLoadingMore, entries.length, onEndReached]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const handleScroll = useCallback((event: React.UIEvent<HTMLDivElement>) => {
    const nextTop = event.currentTarget.scrollTop;
    pendingScrollTopRef.current = nextTop;

    if (typeof requestAnimationFrame !== 'function') {
      setScrollTop(nextTop);
      return;
    }

    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        setScrollTop(pendingScrollTopRef.current);
      });
    }
  }, []);

  const visibleItems = useMemo(
    () => entries.slice(windowSlice.startIndex, windowSlice.endIndex),
    [entries, windowSlice.startIndex, windowSlice.endIndex]
  );

  if (entries.length === 0) {
    return (
      <div className="nm-empty-state" data-testid="alphabet-empty-state">
        <p className="nm-empty-title">No names found for this letter</p>
        <p className="nm-empty-desc">
          Try selecting another letter, switching All / Boys / Girls, or clearing the origin filter.
        </p>
      </div>
    );
  }

  return (
    <div
      className="nm-virtual-viewport"
      style={{ height: `${viewportHeightPx}px` }}
      onScroll={handleScroll}
      role="list"
      aria-label="Alphabetical names list"
      data-testid="virtualized-name-list"
      data-total-count={entries.length}
      data-mounted-count={visibleItems.length}
      data-start-index={windowSlice.startIndex}
      data-end-index={windowSlice.endIndex}
    >
      <div
        className="nm-virtual-spacer"
        style={{ height: `${windowSlice.totalHeightPx}px` }}
      >
        <div
          className="nm-virtual-window"
          style={{ transform: `translate3d(0, ${windowSlice.offsetTopPx}px, 0)` }}
        >
          {visibleItems.map((entry) => (
            <div
              key={entry.id}
              role="listitem"
              className="nm-virtual-row-slot"
              style={{ height: `${VIRTUAL_NAME_ROW_HEIGHT_PX}px` }}
              data-testid="virtual-name-row"
            >
              <NameRowCard
                entry={entry}
                lang={lang}
                isShortlisted={isShortlisted(entry.id)}
                onSelect={onSelectEntry}
                onToggleShortlist={onToggleShortlist}
              />
            </div>
          ))}
        </div>
      </div>

      {hasMore && (
        <div className="nm-virtual-footer">
          <button
            type="button"
            className="nm-secondary-btn"
            disabled={isLoadingMore}
            onClick={onEndReached}
            data-testid="virtual-load-more-btn"
          >
            {isLoadingMore ? 'Loading more...' : 'Load More'}
          </button>
        </div>
      )}
    </div>
  );
};
