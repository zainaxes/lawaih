/**
 * Taffarus Tadabbur — Feature #4: Sticky Zero-Debounce Universal Names Search Bar
 * (`NamesSearchBar.tsx`)
 *
 * Includes:
 *  - Zero-debounce search input matching English, diacritic-stripped Arabic, Urdu, Phonetics, and Meanings
 *  - Instant 44x44px Clear button
 *  - Persistent `All | Boys (لڑکے) | Girls (لڑکیاں)` segmented pill strip with strict RTL/LTR bidi isolation
 */

import React from 'react';
import { Search, X } from 'lucide-react';
import type { NamesGenderSelection } from '../../state/useNamesStore';
import type { NamesLang } from '../../types/names.types';

export interface NamesSearchBarProps {
  query: string;
  gender: NamesGenderSelection;
  lang: NamesLang;
  onQueryChange: (query: string) => void;
  onGenderChange: (gender: NamesGenderSelection) => void;
  onClearQuery: () => void;
}

export const NamesSearchBar: React.FC<NamesSearchBarProps> = ({
  query,
  gender,
  lang,
  onQueryChange,
  onGenderChange,
  onClearQuery,
}) => {
  const isUrdu = lang === 'ur';

  return (
    <div className="nm-search-sticky" data-testid="names-search-bar">
      <div className="nm-search-input-wrap">
        <Search size={16} className="nm-search-icon" aria-hidden="true" />
        <input
          type="search"
          value={query}
          onChange={(e) => onQueryChange(e.target.value)}
          placeholder={
            isUrdu
              ? 'نام، عربی، اردو یا معنی تلاش کریں...'
              : 'Search name, Arabic, Urdu, or meaning...'
          }
          aria-label="Search name, Arabic, Urdu, or meaning"
          className="nm-search-input"
          autoComplete="off"
          autoCorrect="off"
          spellCheck={false}
          data-testid="names-search-input"
        />
        {query.length > 0 && (
          <button
            type="button"
            onClick={onClearQuery}
            className="nm-search-clear-btn"
            aria-label="Clear search query"
            data-testid="names-search-clear"
          >
            <X size={15} aria-hidden="true" />
            <span>Clear</span>
          </button>
        )}
      </div>

      <div
        className="nm-gender-strip"
        role="group"
        aria-label="Filter names by gender"
        data-testid="names-gender-strip"
      >
        <button
          type="button"
          className={`nm-gender-pill ${gender === 'all' ? 'is-active' : ''}`}
          aria-pressed={gender === 'all'}
          onClick={() => onGenderChange('all')}
          data-testid="gender-pill-all"
        >
          <span dir="ltr">All</span>
        </button>

        <button
          type="button"
          className={`nm-gender-pill ${gender === 'boy' ? 'is-active' : ''}`}
          aria-pressed={gender === 'boy'}
          onClick={() => onGenderChange('boy')}
          data-testid="gender-pill-boy"
        >
          <span dir="ltr">Boys</span>
          <span className="nm-gender-ur" dir="rtl" lang="ur">
            (لڑکے)
          </span>
        </button>

        <button
          type="button"
          className={`nm-gender-pill ${gender === 'girl' ? 'is-active' : ''}`}
          aria-pressed={gender === 'girl'}
          onClick={() => onGenderChange('girl')}
          data-testid="gender-pill-girl"
        >
          <span dir="ltr">Girls</span>
          <span className="nm-gender-ur" dir="rtl" lang="ur">
            (لڑکیاں)
          </span>
        </button>
      </div>
    </div>
  );
};
