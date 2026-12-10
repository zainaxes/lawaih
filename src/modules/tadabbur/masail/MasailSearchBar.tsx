import React, { useEffect, useRef } from 'react';
import type { TadabburColorScheme } from '../tadabburState';

export interface MasailSearchBarProps {
  theme: TadabburColorScheme;
  query: string;
  activeFilterCount: number;
  onChangeQuery: (next: string) => void;
  onSubmitQuery: () => void;
  onClearQuery: () => void;
  onOpenFilter: () => void;
}

export const MasailSearchBar: React.FC<MasailSearchBarProps> = ({
  theme,
  query,
  activeFilterCount,
  onChangeQuery,
  onSubmitQuery,
  onClearQuery,
  onOpenFilter,
}) => {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const isLight = theme === 'light';

  // Global Ctrl+K / Cmd+K / "/" keyboard shortcut (ignoring editable elements)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onKeyDown = (ev: KeyboardEvent) => {
      const target = ev.target as HTMLElement | null;
      const isEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') {
        ev.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
        return;
      }
      if (!isEditable && ev.key === '/' && !ev.ctrlKey && !ev.metaKey && !ev.altKey) {
        ev.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const surface = isLight ? '#FFFFFF' : '#18181B';
  const border = isLight ? 'rgba(17,18,18,0.12)' : 'rgba(255,255,255,0.09)';
  const text = isLight ? '#111212' : '#F4F4F5';
  const muted = isLight ? '#6B7070' : '#8E9696';
  const accent = '#14B8A6';

  return (
    <form
      role="search"
      aria-label="Search verified Hanafi Masail"
      onSubmit={(ev) => {
        ev.preventDefault();
        onSubmitQuery();
      }}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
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
          gap: 10,
          padding: '0 12px',
          borderRadius: 10,
          backgroundColor: surface,
          border: `1px solid ${border}`,
          boxSizing: 'border-box',
        }}
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke={muted}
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
          ref={inputRef}
          type="search"
          data-testid="masail-search-input"
          value={query}
          onChange={(ev) => onChangeQuery(ev.target.value)}
          placeholder="Ask a Masla in English, Urdu, or Roman Urdu..."
          aria-label="Ask a Masla in English, Urdu, or Roman Urdu"
          autoComplete="off"
          spellCheck={false}
          dir="auto"
          style={{
            flex: 1,
            minWidth: 0,
            height: '100%',
            border: 'none',
            outline: 'none',
            background: 'transparent',
            color: text,
            fontSize: 14,
            fontFamily: 'inherit',
          }}
        />

        {query ? (
          <button
            type="button"
            data-testid="masail-search-clear"
            aria-label="Clear search query"
            onClick={() => {
              onClearQuery();
              inputRef.current?.focus();
            }}
            style={{
              width: 28,
              height: 28,
              borderRadius: 6,
              border: 'none',
              backgroundColor: 'transparent',
              color: muted,
              fontSize: 16,
              lineHeight: 1,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            ×
          </button>
        ) : (
          <kbd
            aria-hidden="true"
            style={{
              fontSize: 11,
              color: muted,
              padding: '2px 6px',
              borderRadius: 5,
              border: `1px solid ${border}`,
              fontFamily: 'inherit',
              flexShrink: 0,
              whiteSpace: 'nowrap',
            }}
          >
            /
          </kbd>
        )}
      </div>

      <button
        type="button"
        data-testid="masail-filter-open-btn"
        aria-label={
          activeFilterCount > 0
            ? `Filter categories (${activeFilterCount} active)`
            : 'Filter categories'
        }
        onClick={onOpenFilter}
        style={{
          height: 44,
          padding: '0 14px',
          borderRadius: 10,
          border: `1px solid ${activeFilterCount > 0 ? accent : border}`,
          backgroundColor: surface,
          color: activeFilterCount > 0 ? (isLight ? '#0F766E' : '#5EEAD4') : text,
          fontSize: 13.5,
          fontWeight: 500,
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 7,
          whiteSpace: 'nowrap',
          flexShrink: 0,
          fontVariantNumeric: 'tabular-nums',
        }}
      >
        <svg
          width="15"
          height="15"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M3 6h18" />
          <path d="M7 12h10" />
          <path d="M10 18h4" />
        </svg>
        <span>
          {activeFilterCount > 0 ? `Filter · ${activeFilterCount}` : 'Filter'}
        </span>
      </button>
    </form>
  );
};
