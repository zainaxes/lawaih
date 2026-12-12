/**
 * Taffarus Tadabbur — Instant Synchronous Offline Search Bar (`IbadahSearchBar`)
 *
 * Queries Phase 1's `<16ms` multilingual `OfflineIbadahSearchIndex`
 * across Arabic, Urdu, English, and Roman Urdu with zero debounce lag,
 * 44x44px clear button, and polite screen-reader result announcements.
 */

import React, { useRef } from 'react';
import { Search, X } from 'lucide-react';

export interface IbadahSearchBarProps {
  query: string;
  resultCount: number;
  onQueryChange: (nextQuery: string) => void;
  onClear: () => void;
}

export const IbadahSearchBar: React.FC<IbadahSearchBarProps> = ({
  query,
  resultCount,
  onQueryChange,
  onClear,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const hasQuery = query.trim().length > 0;

  const handleClear = () => {
    onClear();
    inputRef.current?.focus();
  };

  return (
    <div className="ibadah-search-wrap" data-testid="ibadah-search-bar">
      <div className="ibadah-search-box">
        <Search
          size={17}
          strokeWidth={1.5}
          aria-hidden="true"
          className="ibadah-search-icon"
        />
        <input
          ref={inputRef}
          type="search"
          role="searchbox"
          aria-label="Search Duas and Azkar"
          data-testid="ibadah-search-input"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder="Search Arabic, Urdu, English, Roman Urdu..."
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          className="ibadah-search-input"
        />
        {hasQuery ? (
          <button
            type="button"
            data-testid="ibadah-search-clear"
            aria-label="Clear search"
            onClick={handleClear}
            className="ibadah-search-clear"
          >
            <X size={16} strokeWidth={1.5} aria-hidden="true" />
          </button>
        ) : null}
      </div>

      <div
        aria-live="polite"
        data-testid="ibadah-search-status"
        className={hasQuery ? 'ibadah-search-status' : 'ibadah-sr-only'}
      >
        {hasQuery
          ? resultCount === 1
            ? '1 match'
            : `${resultCount} matches`
          : ''}
      </div>
    </div>
  );
};

export default IbadahSearchBar;
