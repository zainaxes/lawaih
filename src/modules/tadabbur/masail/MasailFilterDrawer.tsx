import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { TadabburColorScheme } from '../tadabburState';
import type { MasailCategory } from './types';

export interface MasailFilterDrawerProps {
  open: boolean;
  theme: TadabburColorScheme;
  categories: MasailCategory[];
  selectedCategorySlug: string | null;
  selectedSubcategorySlug: string | null;
  onSelect: (categorySlug: string, subcategorySlug: string | null) => void;
  onClearFilter: () => void;
  onClose: () => void;
}

const URDU_FONT = "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', 'Amiri', serif";

export const MasailFilterDrawer: React.FC<MasailFilterDrawerProps> = ({
  open,
  theme,
  categories,
  selectedCategorySlug,
  selectedSubcategorySlug,
  onSelect,
  onClearFilter,
  onClose,
}) => {
  const [expandedSlug, setExpandedSlug] = useState<string | null>(null);
  const [finderQuery, setFinderQuery] = useState('');
  const [isMobile, setIsMobile] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  const finderRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onResize = () => setIsMobile(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Reset to all 30 collapsed whenever drawer opens cleanly
  useEffect(() => {
    if (!open) return;
    setExpandedSlug(null);
    setFinderQuery('');
  }, [open]);

  // Escape key & Android Hardware Back close handling
  useEffect(() => {
    if (!open || typeof window === 'undefined') return;

    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === 'Escape') {
        ev.preventDefault();
        onClose();
      }
    };
    const onPopState = () => {
      onClose();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('popstate', onPopState);
    };
  }, [open, onClose]);

  const filteredCategories = useMemo(() => {
    const q = finderQuery.trim().toLowerCase();
    if (!q) return categories;
    return categories.filter((cat) => {
      if (
        cat.label_en.toLowerCase().includes(q) ||
        cat.label_ur.toLowerCase().includes(q) ||
        cat.slug.includes(q)
      ) {
        return true;
      }
      return cat.subcategories.some(
        (sub) =>
          sub.label_en.toLowerCase().includes(q) ||
          sub.label_ur.toLowerCase().includes(q) ||
          sub.slug.includes(q)
      );
    });
  }, [categories, finderQuery]);

  if (!open) return null;

  const isLight = theme === 'light';
  const sheetBg = isLight ? '#FAF9F6' : '#111214';
  const cardBg = isLight ? '#FFFFFF' : '#18181B';
  const subSurface = isLight ? '#F3F1EC' : '#141517';
  const border = isLight ? 'rgba(17,18,18,0.09)' : 'rgba(255,255,255,0.08)';
  const textPrimary = isLight ? '#111212' : '#F4F4F5';
  const textSecondary = isLight ? '#525757' : '#A1A6A8';
  const textMuted = isLight ? '#7A8080' : '#7C8285';
  const accent = '#14B8A6';

  const handleToggleParent = (slug: string) => {
    // Strict Single-Accordion: opening one auto-collapses any previous; tapping open collapses it.
    setExpandedSlug((prev) => (prev === slug ? null : slug));
  };

  const hasFinder = finderQuery.trim().length > 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Filter Masail by category"
      data-testid="masail-filter-drawer"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        backgroundColor: isLight ? 'rgba(17,18,18,0.45)' : 'rgba(0,0,0,0.72)',
        display: 'flex',
        alignItems: isMobile ? 'flex-end' : 'center',
        justifyContent: 'center',
        padding: isMobile ? 0 : 20,
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: isMobile ? '100%' : 896,
          height: isMobile ? '85vh' : '80vh',
          maxHeight: isMobile ? '85vh' : '80vh',
          backgroundColor: sheetBg,
          border: `1px solid ${border}`,
          borderRadius: isMobile ? '16px 16px 0 0' : 14,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          paddingBottom: isMobile ? 'env(safe-area-inset-bottom, 0px)' : 0,
          boxSizing: 'border-box',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '14px 18px',
            borderBottom: `1px solid ${border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              display: 'flex',
              flexDirection: isMobile ? 'column' : 'row',
              alignItems: isMobile ? 'flex-start' : 'baseline',
              gap: isMobile ? 2 : 10,
              minWidth: 0,
            }}
          >
            <h2
              style={{
                margin: 0,
                fontSize: 16,
                fontWeight: 600,
                color: textPrimary,
                letterSpacing: '-0.01em',
                whiteSpace: 'nowrap',
              }}
            >
              Masail Categories
            </h2>
            <span
              style={{
                fontSize: 12,
                color: textMuted,
                fontVariantNumeric: 'tabular-nums',
                whiteSpace: 'nowrap',
              }}
            >
              {categories.length} topics · {categories.reduce((acc, c) => acc + c.subcategories.length, 0)} sub-topics
            </span>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {(selectedCategorySlug || selectedSubcategorySlug) && (
              <button
                type="button"
                data-testid="masail-drawer-clear-filter"
                onClick={() => {
                  onClearFilter();
                  onClose();
                }}
                style={{
                  height: 34,
                  padding: '0 10px',
                  borderRadius: 7,
                  border: `1px solid ${border}`,
                  backgroundColor: 'transparent',
                  color: textSecondary,
                  fontSize: 12.5,
                  fontWeight: 500,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Clear filter
              </button>
            )}

            <button
              type="button"
              data-testid="masail-drawer-close"
              aria-label="Close category filter"
              onClick={onClose}
              style={{
                width: 36,
                height: 36,
                borderRadius: 8,
                border: `1px solid ${border}`,
                backgroundColor: cardBg,
                color: textPrimary,
                fontSize: 18,
                lineHeight: 1,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              ×
            </button>
          </div>
        </div>

        {/* Local Category Finder */}
        <div
          style={{
            padding: '12px 18px',
            borderBottom: `1px solid ${border}`,
            flexShrink: 0,
          }}
        >
          <div
            style={{
              height: 40,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '0 12px',
              borderRadius: 9,
              backgroundColor: cardBg,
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
              ref={finderRef}
              type="text"
              data-testid="masail-drawer-finder"
              value={finderQuery}
              onChange={(ev) => setFinderQuery(ev.target.value)}
              placeholder="Find a category..."
              aria-label="Find a category"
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
            {finderQuery && (
              <button
                type="button"
                aria-label="Clear category search"
                onClick={() => setFinderQuery('')}
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: textMuted,
                  fontSize: 15,
                  cursor: 'pointer',
                  padding: '2px 6px',
                }}
              >
                ×
              </button>
            )}
          </div>
        </div>

        {/* 30 Moods-style Parent Cards with Strict Single-Accordion */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            overflowY: 'auto',
            padding: '14px 18px 22px',
          }}
        >
          {filteredCategories.length === 0 ? (
            <div
              style={{
                padding: '36px 16px',
                textAlign: 'center',
                color: textMuted,
                fontSize: 13.5,
              }}
            >
              No categories match “{finderQuery}”.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isMobile ? '1fr' : 'repeat(2, minmax(0, 1fr))',
                gap: 10,
                alignItems: 'start',
              }}
            >
              {filteredCategories.map((cat) => {
                const isExpanded = hasFinder ? true : expandedSlug === cat.slug;
                const isActiveParent = selectedCategorySlug === cat.slug;

                return (
                  <div
                    key={cat.slug}
                    data-testid={`masail-cat-card-${cat.slug}`}
                    data-expanded={isExpanded ? 'true' : 'false'}
                    style={{
                      backgroundColor: cardBg,
                      border: `1px solid ${isActiveParent ? accent : border}`,
                      borderRadius: 10,
                      overflow: 'hidden',
                      gridColumn: isExpanded && !isMobile ? '1 / -1' : undefined,
                    }}
                  >
                    <button
                      type="button"
                      data-testid={`masail-cat-toggle-${cat.slug}`}
                      aria-expanded={isExpanded}
                      onClick={() => handleToggleParent(cat.slug)}
                      style={{
                        width: '100%',
                        minHeight: 54,
                        padding: '10px 14px 10px 15px',
                        border: 'none',
                        borderLeft: `3px solid ${cat.accent_color}`,
                        backgroundColor: 'transparent',
                        color: textPrimary,
                        cursor: 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        textAlign: 'left',
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontSize: 14,
                            fontWeight: 600,
                            color: textPrimary,
                            lineHeight: 1.3,
                          }}
                        >
                          {cat.label_en}
                        </div>
                        <div
                          dir="rtl"
                          style={{
                            fontSize: 12.5,
                            color: textSecondary,
                            fontFamily: URDU_FONT,
                            lineHeight: 1.5,
                            marginTop: 2,
                            unicodeBidi: 'isolate',
                          }}
                        >
                          {cat.label_ur}
                        </div>
                      </div>

                      <div
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          flexShrink: 0,
                        }}
                      >
                        {cat.published_count > 0 && (
                          <span
                            style={{
                              fontSize: 11.5,
                              color: textMuted,
                              fontVariantNumeric: 'tabular-nums',
                            }}
                          >
                            {cat.published_count}
                          </span>
                        )}
                        <span
                          aria-hidden="true"
                          style={{
                            fontSize: 16,
                            color: textMuted,
                            transform: isExpanded ? 'rotate(90deg)' : 'rotate(0deg)',
                            transition: 'transform 160ms cubic-bezier(0.16, 1, 0.3, 1)',
                            display: 'inline-block',
                          }}
                        >
                          ›
                        </span>
                      </div>
                    </button>

                    {isExpanded && (
                      <div
                        data-testid={`masail-cat-panel-${cat.slug}`}
                        style={{
                          padding: '10px 14px 14px',
                          borderTop: `1px solid ${border}`,
                          backgroundColor: subSurface,
                          display: 'flex',
                          flexWrap: 'wrap',
                          gap: 8,
                        }}
                      >
                        <button
                          type="button"
                          data-testid={`masail-sub-all-${cat.slug}`}
                          onClick={() => {
                            onSelect(cat.slug, null);
                            onClose();
                          }}
                          style={{
                            minHeight: 36,
                            padding: '6px 12px',
                            borderRadius: 8,
                            border: `1px solid ${
                              isActiveParent && !selectedSubcategorySlug ? accent : border
                            }`,
                            backgroundColor:
                              isActiveParent && !selectedSubcategorySlug
                                ? isLight
                                  ? 'rgba(20,184,166,0.12)'
                                  : 'rgba(20,184,166,0.16)'
                                : cardBg,
                            color:
                              isActiveParent && !selectedSubcategorySlug
                                ? isLight
                                  ? '#0F766E'
                                  : '#5EEAD4'
                                : textPrimary,
                            fontSize: 12.5,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          All in {cat.label_en}
                        </button>

                        {cat.subcategories.map((sub) => {
                          const isSelectedSub = selectedSubcategorySlug === sub.slug;
                          return (
                            <button
                              key={sub.slug}
                              type="button"
                              data-testid={`masail-sub-btn-${sub.slug}`}
                              onClick={() => {
                                onSelect(cat.slug, sub.slug);
                                onClose();
                              }}
                              style={{
                                minHeight: 36,
                                padding: '6px 12px',
                                borderRadius: 8,
                                border: `1px solid ${isSelectedSub ? accent : border}`,
                                backgroundColor: isSelectedSub
                                  ? isLight
                                    ? 'rgba(20,184,166,0.12)'
                                    : 'rgba(20,184,166,0.16)'
                                  : cardBg,
                                color: isSelectedSub
                                  ? isLight
                                    ? '#0F766E'
                                    : '#5EEAD4'
                                  : textSecondary,
                                fontSize: 12.5,
                                fontWeight: isSelectedSub ? 600 : 500,
                                cursor: 'pointer',
                                textAlign: 'left',
                              }}
                            >
                              {sub.label_en}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
