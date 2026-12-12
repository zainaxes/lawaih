/**
 * Taffarus Tadabbur — Feature #4: Filtered & Searched Names Results List (`NamesResultsList.tsx`)
 *
 * Features:
 *  - Active filter chip strip with 1-tap remove per filter + `Clear All`
 *  - Exact result count header (`tabular-nums`) + clean offline-scoped indicator when offline
 *  - Scannable `NameRowCard` list
 *  - Cursor-based `Load More` button + IntersectionObserver sentinel when online D1 has `nextCursor`
 */

import React, { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import type { NamesFilterKey, NamesFilterState } from '../../state/useNamesStore';
import type {
  NameEntry,
  NameHistoricalTier,
  NameRoleTag,
  NamesLang,
  NamesOriginFilter,
} from '../../types/names.types';
import { NameRowCard } from './NameRowCard';

export interface NamesResultsListProps {
  entries: readonly NameEntry[];
  filters: NamesFilterState;
  lang: NamesLang;
  isOfflineScoped: boolean;
  isRemoteLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  isShortlisted: (entryId: string) => boolean;
  onSelectEntry: (entry: NameEntry) => void;
  onToggleShortlist: (entry: NameEntry) => void;
  onClearFilter: (key: NamesFilterKey) => void;
  onClearAllFilters: () => void;
  onLoadMore: () => void;
}

const TIER_LABELS: Record<NameHistoricalTier, string> = {
  anbiya: 'Anbiya',
  righteous_pre_islam: 'Righteous Before Prophet ﷺ',
  ashab: 'Ashab',
  awliya: 'Awliya Allah',
  general_dictionary: 'Dictionary',
};

const ROLE_LABELS: Record<NameRoleTag, string> = {
  scholar_muhaddith: 'Scholars & Muhaddithin',
  commander_leader: 'Commanders & Leaders',
  pious_trader: 'Pious Traders',
  none: '',
};

const ORIGIN_LABELS: Record<NamesOriginFilter, string> = {
  arabic: 'Arabic',
  turkish: 'Turkish',
  persian_urdu: 'Persian / Urdu',
  kurdish_central_asian: 'Central Asian',
  malay_bosnian_other: 'Global',
  central_asian_global: 'Central Asian & Global',
};

interface ActiveFilterChip {
  key: NamesFilterKey;
  label: string;
}

function buildActiveChips(filters: NamesFilterState): ActiveFilterChip[] {
  const chips: ActiveFilterChip[] = [];
  if (filters.query.trim()) {
    chips.push({ key: 'query', label: `"${filters.query.trim()}"` });
  }
  if (filters.tier) {
    chips.push({ key: 'tier', label: TIER_LABELS[filters.tier] });
  }
  if (filters.roleTag && filters.roleTag !== 'none') {
    chips.push({ key: 'roleTag', label: ROLE_LABELS[filters.roleTag] });
  }
  if (filters.origin) {
    chips.push({ key: 'origin', label: ORIGIN_LABELS[filters.origin] });
  }
  if (filters.isQuranic) {
    chips.push({ key: 'isQuranic', label: 'Quranic' });
  }
  if (filters.darulIftaVerified) {
    chips.push({ key: 'darulIftaVerified', label: 'Darul Ifta Verified' });
  }
  if (typeof filters.maxLength === 'number') {
    chips.push({ key: 'maxLength', label: `Short (≤${filters.maxLength})` });
  }
  if (filters.compoundPrefix) {
    chips.push({ key: 'compoundPrefix', label: 'Muhammad / Abdul' });
  }
  return chips;
}

export const NamesResultsList: React.FC<NamesResultsListProps> = ({
  entries,
  filters,
  lang,
  isOfflineScoped,
  isRemoteLoading,
  isLoadingMore,
  hasMore,
  isShortlisted,
  onSelectEntry,
  onToggleShortlist,
  onClearFilter,
  onClearAllFilters,
  onLoadMore,
}) => {
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const activeChips = buildActiveChips(filters);

  useEffect(() => {
    if (!hasMore || isLoadingMore || isOfflineScoped) return;
    if (typeof IntersectionObserver === 'undefined' || !sentinelRef.current) return;

    const observer = new IntersectionObserver(
      (observed) => {
        if (observed.some((item) => item.isIntersecting)) {
          onLoadMore();
        }
      },
      { rootMargin: '160px' }
    );

    observer.observe(sentinelRef.current);
    return () => observer.disconnect();
  }, [hasMore, isLoadingMore, isOfflineScoped, onLoadMore]);

  return (
    <div className="nm-results-container" data-testid="names-results-list">
      {/* Active Filter Chip Strip */}
      {activeChips.length > 0 && (
        <div className="nm-active-chips-bar" data-testid="active-filters-strip">
          <div className="nm-active-chips-list">
            {activeChips.map((chip) => (
              <button
                key={chip.key}
                type="button"
                className="nm-active-chip"
                onClick={() => onClearFilter(chip.key)}
                aria-label={`Remove filter ${chip.label}`}
                data-testid={`remove-filter-${chip.key}`}
              >
                <span>{chip.label}</span>
                <X size={13} aria-hidden="true" />
              </button>
            ))}
          </div>

          <button
            type="button"
            className="nm-clear-all-btn"
            onClick={onClearAllFilters}
            data-testid="clear-all-filters-btn"
          >
            Clear All
          </button>
        </div>
      )}

      {/* Exact Result Count Header + Offline Scoped Indicator */}
      <div className="nm-results-header">
        <span className="nm-results-count" data-testid="results-count-label">
          {entries.length} {entries.length === 1 ? 'name' : 'names'}
          {isRemoteLoading ? ' · Updating...' : ''}
        </span>

        {isOfflineScoped && (
          <span className="nm-offline-scope-note" data-testid="offline-scope-note">
            Showing offline core matches
          </span>
        )}
      </div>

      {/* Results List or Empty State */}
      {entries.length === 0 ? (
        <div className="nm-empty-state" data-testid="names-empty-state">
          <p className="nm-empty-title">No matching names found</p>
          <p className="nm-empty-desc">
            Try clearing a filter or searching by English spelling, Arabic, Urdu, or meaning.
          </p>
          <button
            type="button"
            className="nm-secondary-btn"
            onClick={onClearAllFilters}
            data-testid="empty-clear-filters-btn"
          >
            Clear All Filters
          </button>
        </div>
      ) : (
        <div className="nm-rows-list" role="list">
          {entries.map((entry) => (
            <div key={entry.id} role="listitem">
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
      )}

      {/* Online D1 Cursor Pagination */}
      {hasMore && !isOfflineScoped && (
        <div className="nm-load-more-wrap">
          <div ref={sentinelRef} className="nm-load-more-sentinel" aria-hidden="true" />
          <button
            type="button"
            className="nm-secondary-btn"
            disabled={isLoadingMore}
            onClick={onLoadMore}
            data-testid="names-load-more-btn"
          >
            {isLoadingMore ? 'Loading more...' : 'Load More'}
          </button>
        </div>
      )}
    </div>
  );
};
