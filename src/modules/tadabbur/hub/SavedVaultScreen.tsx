/**
 * Taffarus Tadabbur — Dedicated Saved Vault Screen (/tadabbur/saved/:vaultType)
 *
 * Adapts strictly to `vaultType` ('quran' | 'hadith' | 'masail'):
 *  - Header: Back button to Tadabbur Hub, clear vault title, live item count
 *  - Automatic in-vault quick search when `items.length >= 6`
 *  - `quran`: Pins active `explicitStop` (Mark Stop) card at top with 1-tap Resume,
 *    followed by SavedAyahItem cards (RTL Amiri Quran with unicode-bidi: isolate)
 *  - `hadith`: SavedHadithItem cards (Book + Hadith #, grading, snippet, Open, Remove)
 *  - `masail`: SavedMaslaItem cards (Category › Sub-Category, ruling, citation, Open, Remove)
 *  - Safe Delete with 4-second Undo toast calling `restoreSaved(item)`
 *  - Calm empty states with single CTA
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TadabburColorScheme } from '../tadabburState';
import type {
  SavedAyahItem,
  SavedHadithItem,
  SavedMaslaItem,
  VaultType,
} from '../vaults/types';
import {
  useContinueStrip,
  useSavedAyahs,
  useSavedHadiths,
  useSavedMasail,
} from '../vaults/useTadabburVaults';

export interface SavedVaultScreenProps {
  vaultType: VaultType;
  theme: TadabburColorScheme;
  onBackToHub: () => void;
  onNavigateRelative: (relativePath: string) => void;
}

const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";
const ARABIC_FONT = "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif";

const VAULT_META: Record<
  VaultType,
  {
    title: string;
    emptyHeading: string;
    emptyBody: string;
    emptyCta: string;
    emptyPath: string;
    searchPlaceholder: string;
  }
> = {
  quran: {
    title: 'Saved Quran',
    emptyHeading: 'No saved Ayahs yet',
    emptyBody: 'Tap any Ayah number in the Mushaf and select Save to keep verses here for study.',
    emptyCta: 'Open Quran',
    emptyPath: '/quran',
    searchPlaceholder: 'Filter saved Ayahs by Surah or text…',
  },
  hadith: {
    title: 'Saved Hadith',
    emptyHeading: 'No saved Hadiths yet',
    emptyBody: 'Save narrations while reading Prophetic Traditions to revisit them anytime.',
    emptyCta: 'Browse Hadith',
    emptyPath: '/hadith',
    searchPlaceholder: 'Filter saved Hadiths by book, number, or text…',
  },
  masail: {
    title: 'Saved Masail',
    emptyHeading: 'No saved Masail yet',
    emptyBody: 'Bookmark verified Hanafi rulings to build your personal reference list.',
    emptyCta: 'Search Masail',
    emptyPath: '/masail',
    searchPlaceholder: 'Filter saved Masail by topic, ruling, or citation…',
  },
};

function getVaultTokens(theme: TadabburColorScheme) {
  if (theme === 'light') {
    return {
      canvas: '#FAF9F6',
      surface: '#FFFFFF',
      surfaceHover: '#F3F1EC',
      border: 'rgba(17, 18, 18, 0.08)',
      borderHover: 'rgba(17, 18, 18, 0.18)',
      heading: '#111212',
      textPrimary: '#1A1C1C',
      textSecondary: '#4E5252',
      textMuted: '#727676',
      accent: '#14B8A6',
      accentText: '#0F766E',
      gold: '#C9932E',
      goldBorder: 'rgba(201, 147, 46, 0.35)',
      goldBg: 'rgba(201, 147, 46, 0.07)',
      danger: '#B91C1C',
      toastBg: '#181A1A',
      toastText: '#F4F4F5',
    };
  }
  return {
    canvas: '#141416',
    surface: '#1C1D20',
    surfaceHover: '#242528',
    border: 'rgba(255, 255, 255, 0.08)',
    borderHover: 'rgba(255, 255, 255, 0.16)',
    heading: '#F4F4F5',
    textPrimary: '#E5E5E7',
    textSecondary: '#B3BABA',
    textMuted: '#8E9696',
    accent: '#14B8A6',
    accentText: '#6FB3B3',
    gold: '#D9A541',
    goldBorder: 'rgba(217, 165, 65, 0.32)',
    goldBg: 'rgba(217, 165, 65, 0.07)',
    danger: '#F4A39B',
    toastBg: '#242528',
    toastText: '#F4F4F5',
  };
}

function formatSavedDate(ts: number): string {
  try {
    return new Intl.DateTimeFormat(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(new Date(ts));
  } catch {
    return '';
  }
}

type UndoPayload =
  | { vaultType: 'quran'; item: SavedAyahItem; label: string }
  | { vaultType: 'hadith'; item: SavedHadithItem; label: string }
  | { vaultType: 'masail'; item: SavedMaslaItem; label: string };

export const SavedVaultScreen: React.FC<SavedVaultScreenProps> = ({
  vaultType,
  theme,
  onBackToHub,
  onNavigateRelative,
}) => {
  const t = getVaultTokens(theme);
  const meta = VAULT_META[vaultType];

  const savedAyahs = useSavedAyahs();
  const savedHadiths = useSavedHadiths();
  const savedMasail = useSavedMasail();
  const { snapshot } = useContinueStrip();

  const [query, setQuery] = useState('');
  const [undoState, setUndoState] = useState<UndoPayload | null>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setQuery('');
    setUndoState(null);
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
  }, [vaultType]);

  useEffect(() => {
    return () => {
      if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    };
  }, []);

  const scheduleUndoToast = useCallback((payload: UndoPayload) => {
    setUndoState(payload);
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      setUndoState(null);
      undoTimerRef.current = null;
    }, 4000);
  }, []);

  const handleRemoveAyah = useCallback(
    (id: string) => {
      const removed = savedAyahs.removeSaved(id);
      if (removed) {
        scheduleUndoToast({
          vaultType: 'quran',
          item: removed,
          label: `Removed Surah ${removed.surahName}, Ayah ${removed.ayahNumber}`,
        });
      }
    },
    [savedAyahs, scheduleUndoToast]
  );

  const handleRemoveHadith = useCallback(
    (id: string) => {
      const removed = savedHadiths.removeSaved(id);
      if (removed) {
        scheduleUndoToast({
          vaultType: 'hadith',
          item: removed,
          label: `Removed ${removed.bookTitle} #${removed.hadithNumber}`,
        });
      }
    },
    [savedHadiths, scheduleUndoToast]
  );

  const handleRemoveMasla = useCallback(
    (id: string) => {
      const removed = savedMasail.removeSaved(id);
      if (removed) {
        scheduleUndoToast({
          vaultType: 'masail',
          item: removed,
          label: `Removed ${removed.title}`,
        });
      }
    },
    [savedMasail, scheduleUndoToast]
  );

  const handleUndo = useCallback(() => {
    if (!undoState) return;
    if (undoState.vaultType === 'quran') {
      savedAyahs.restoreSaved(undoState.item);
    } else if (undoState.vaultType === 'hadith') {
      savedHadiths.restoreSaved(undoState.item);
    } else {
      savedMasail.restoreSaved(undoState.item);
    }
    if (undoTimerRef.current) {
      clearTimeout(undoTimerRef.current);
      undoTimerRef.current = null;
    }
    setUndoState(null);
  }, [undoState, savedAyahs, savedHadiths, savedMasail]);

  const totalCount =
    vaultType === 'quran'
      ? savedAyahs.count
      : vaultType === 'hadith'
        ? savedHadiths.count
        : savedMasail.count;

  const showSearch = totalCount >= 6;
  const normalizedQuery = query.trim().toLowerCase();

  const filteredAyahs = useMemo(() => {
    if (vaultType !== 'quran') return [];
    if (!normalizedQuery) return savedAyahs.items;
    return savedAyahs.items.filter(
      (item) =>
        item.surahName.toLowerCase().includes(normalizedQuery) ||
        item.id.toLowerCase().includes(normalizedQuery) ||
        item.arabicSnippet.includes(query.trim()) ||
        (item.translationSnippet || '').toLowerCase().includes(normalizedQuery) ||
        (item.note || '').toLowerCase().includes(normalizedQuery)
    );
  }, [vaultType, savedAyahs.items, normalizedQuery, query]);

  const filteredHadiths = useMemo(() => {
    if (vaultType !== 'hadith') return [];
    if (!normalizedQuery) return savedHadiths.items;
    return savedHadiths.items.filter(
      (item) =>
        item.bookTitle.toLowerCase().includes(normalizedQuery) ||
        item.hadithNumber.toLowerCase().includes(normalizedQuery) ||
        (item.chapterTitle || '').toLowerCase().includes(normalizedQuery) ||
        item.translationSnippet.toLowerCase().includes(normalizedQuery) ||
        (item.grading || '').toLowerCase().includes(normalizedQuery)
    );
  }, [vaultType, savedHadiths.items, normalizedQuery]);

  const filteredMasail = useMemo(() => {
    if (vaultType !== 'masail') return [];
    if (!normalizedQuery) return savedMasail.items;
    return savedMasail.items.filter(
      (item) =>
        item.title.toLowerCase().includes(normalizedQuery) ||
        item.shortAnswer.toLowerCase().includes(normalizedQuery) ||
        item.categoryLabel.toLowerCase().includes(normalizedQuery) ||
        item.subcategoryLabel.toLowerCase().includes(normalizedQuery) ||
        item.citationLabel.toLowerCase().includes(normalizedQuery) ||
        (item.rulingTag || '').toLowerCase().includes(normalizedQuery)
    );
  }, [vaultType, savedMasail.items, normalizedQuery]);

  const explicitStop = vaultType === 'quran' ? snapshot.quran.explicitStop : null;

  const displayedCount =
    vaultType === 'quran'
      ? filteredAyahs.length
      : vaultType === 'hadith'
        ? filteredHadiths.length
        : filteredMasail.length;

  return (
    <div
      data-testid={`saved-vault-screen-${vaultType}`}
      data-vault-type={vaultType}
      className="tadabbur-vault-root"
      style={
        {
          '--vault-canvas': t.canvas,
          '--vault-surface': t.surface,
          '--vault-surface-hover': t.surfaceHover,
          '--vault-border': t.border,
          '--vault-border-hover': t.borderHover,
          '--vault-heading': t.heading,
          '--vault-text-primary': t.textPrimary,
          '--vault-text-secondary': t.textSecondary,
          '--vault-text-muted': t.textMuted,
          '--vault-accent': t.accent,
          '--vault-accent-text': t.accentText,
          '--vault-gold': t.gold,
          '--vault-gold-border': t.goldBorder,
          '--vault-gold-bg': t.goldBg,
          '--vault-danger': t.danger,
          '--vault-toast-bg': t.toastBg,
          '--vault-toast-text': t.toastText,
          fontFamily: SANS_FONT,
        } as React.CSSProperties
      }
    >
      <style>{`
        .tadabbur-vault-root {
          position: relative;
          flex: 1;
          min-height: 0;
          width: 100%;
          overflow-y: auto;
          overflow-x: hidden;
          background-color: var(--vault-canvas);
          color: var(--vault-text-primary);
          box-sizing: border-box;
          padding: 20px clamp(16px, 4vw, 32px) calc(24px + env(safe-area-inset-bottom, 0px));
        }
        .tadabbur-vault-inner {
          width: 100%;
          max-width: 880px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 18px;
          box-sizing: border-box;
        }
        .tadabbur-vault-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .tadabbur-vault-header-left {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 0;
        }
        .tadabbur-vault-back-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 36px;
          padding: 0 10px 0 6px;
          border-radius: 8px;
          border: 1px solid var(--vault-border);
          background: transparent;
          color: var(--vault-text-secondary);
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          flex-shrink: 0;
          transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
        }
        .tadabbur-vault-back-btn:hover {
          background-color: var(--vault-surface);
          border-color: var(--vault-border-hover);
          color: var(--vault-heading);
        }
        .tadabbur-vault-title {
          margin: 0;
          font-size: clamp(20px, 2.6vw, 24px);
          font-weight: 700;
          letter-spacing: -0.02em;
          color: var(--vault-heading);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .tadabbur-vault-count {
          font-size: 12.5px;
          color: var(--vault-text-muted);
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
          flex-shrink: 0;
        }
        .tadabbur-vault-search {
          width: 100%;
          height: 40px;
          padding: 0 14px;
          border-radius: 10px;
          border: 1px solid var(--vault-border);
          background-color: var(--vault-surface);
          color: var(--vault-text-primary);
          font-size: 13.5px;
          outline: none;
          box-sizing: border-box;
          transition: border-color 140ms ease;
        }
        .tadabbur-vault-search:focus {
          border-color: var(--vault-accent);
        }
        .tadabbur-vault-stop-card {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 14px;
          padding: 14px 16px;
          border-radius: 11px;
          border: 1px solid var(--vault-gold-border);
          background-color: var(--vault-gold-bg);
        }
        .tadabbur-vault-list {
          display: flex;
          flex-direction: column;
          gap: 12px;
        }
        .tadabbur-vault-item {
          display: flex;
          flex-direction: column;
          gap: 12px;
          padding: 16px 18px;
          border-radius: 11px;
          border: 1px solid var(--vault-border);
          background-color: var(--vault-surface);
          transition: border-color 140ms ease;
        }
        .tadabbur-vault-item:hover {
          border-color: var(--vault-border-hover);
        }
        .tadabbur-vault-item-meta {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 10px;
          flex-wrap: wrap;
          font-size: 12.5px;
          color: var(--vault-text-muted);
        }
        .tadabbur-vault-item-actions {
          display: flex;
          align-items: center;
          justify-content: flex-end;
          gap: 8px;
          flex-wrap: wrap;
        }
        .tadabbur-vault-action-btn {
          height: 34px;
          padding: 0 12px;
          border-radius: 8px;
          border: 1px solid var(--vault-border);
          background: transparent;
          color: var(--vault-text-primary);
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          transition: background-color 140ms ease, border-color 140ms ease;
        }
        .tadabbur-vault-action-btn:hover {
          background-color: var(--vault-surface-hover);
          border-color: var(--vault-border-hover);
        }
        .tadabbur-vault-remove-btn {
          height: 34px;
          padding: 0 10px;
          border-radius: 8px;
          border: none;
          background: transparent;
          color: var(--vault-text-muted);
          font-size: 12.5px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          transition: color 140ms ease;
        }
        .tadabbur-vault-remove-btn:hover {
          color: var(--vault-danger);
        }
        .tadabbur-vault-empty {
          margin: 40px auto 0;
          max-width: 380px;
          text-align: center;
          display: flex;
          flex-direction: column;
          align-items: center;
          gap: 10px;
        }
        .tadabbur-vault-cta {
          margin-top: 8px;
          height: 38px;
          padding: 0 16px;
          border-radius: 9px;
          border: 1px solid var(--vault-border-hover);
          background-color: var(--vault-surface);
          color: var(--vault-heading);
          font-size: 13px;
          font-weight: 600;
          cursor: pointer;
          transition: background-color 140ms ease, border-color 140ms ease;
        }
        .tadabbur-vault-cta:hover {
          background-color: var(--vault-surface-hover);
          border-color: var(--vault-accent);
        }
        .tadabbur-vault-toast {
          position: fixed;
          left: 50%;
          bottom: calc(20px + env(safe-area-inset-bottom, 0px));
          transform: translateX(-50%);
          z-index: 80;
          display: inline-flex;
          align-items: center;
          gap: 14px;
          padding: 10px 14px 10px 16px;
          border-radius: 10px;
          background-color: var(--vault-toast-bg);
          border: 1px solid var(--vault-border-hover);
          color: var(--vault-toast-text);
          font-size: 13px;
          box-shadow: 0 12px 32px rgba(0, 0, 0, 0.38);
          max-width: calc(100vw - 28px);
        }
        .tadabbur-vault-undo-btn {
          border: none;
          background: transparent;
          color: var(--vault-accent-text);
          font-size: 13px;
          font-weight: 700;
          cursor: pointer;
          padding: 4px 6px;
          white-space: nowrap;
        }
        .tadabbur-vault-root button:focus-visible {
          outline: 2px solid var(--vault-accent);
          outline-offset: 2px;
        }
      `}</style>

      <div className="tadabbur-vault-inner">
        {/* Header */}
        <header className="tadabbur-vault-header">
          <div className="tadabbur-vault-header-left">
            <button
              type="button"
              data-testid="saved-vault-back-hub"
              aria-label="Back to Tadabbur Hub"
              onClick={onBackToHub}
              className="tadabbur-vault-back-btn"
            >
              <span aria-hidden="true">←</span>
              <span>Tadabbur</span>
            </button>
            <h1 className="tadabbur-vault-title">{meta.title}</h1>
          </div>
          <span data-testid="saved-vault-count" className="tadabbur-vault-count">
            {totalCount} saved
          </span>
        </header>

        {/* Pinned Active Daily Stop (Quran Vault Only) */}
        {explicitStop ? (
          <div data-testid="saved-quran-active-stop" className="tadabbur-vault-stop-card">
            <div style={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 3 }}>
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  color: t.gold,
                  letterSpacing: '0.01em',
                }}
              >
                Active Daily Stop (Mark Stop)
              </span>
              <span
                style={{
                  fontSize: 14,
                  fontWeight: 600,
                  color: t.heading,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                Surah {explicitStop.surahName} · Ayah {explicitStop.ayahNumber}
              </span>
            </div>
            <button
              type="button"
              data-testid="saved-quran-resume-stop"
              aria-label={`Resume daily stop at Surah ${explicitStop.surahName}, Ayah ${explicitStop.ayahNumber}`}
              onClick={() =>
                onNavigateRelative(`/quran/${explicitStop.surahId}/${explicitStop.ayahNumber}`)
              }
              className="tadabbur-vault-action-btn"
              style={{ borderColor: t.goldBorder, color: t.gold, flexShrink: 0 }}
            >
              Resume
            </button>
          </div>
        ) : null}

        {/* Automatic In-Vault Quick Search (shown whenever items.length >= 6) */}
        {showSearch ? (
          <input
            type="search"
            data-testid="saved-vault-search-input"
            aria-label={`Search ${meta.title}`}
            placeholder={meta.searchPlaceholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="tadabbur-vault-search"
          />
        ) : null}

        {/* Vault Contents or Calm Empty State */}
        {totalCount === 0 ? (
          <div data-testid="saved-vault-empty" className="tadabbur-vault-empty">
            <h2
              style={{
                margin: 0,
                fontSize: 16,
                fontWeight: 600,
                color: t.heading,
              }}
            >
              {meta.emptyHeading}
            </h2>
            <p
              style={{
                margin: 0,
                fontSize: 13.5,
                lineHeight: 1.55,
                color: t.textMuted,
              }}
            >
              {meta.emptyBody}
            </p>
            <button
              type="button"
              data-testid="saved-vault-empty-cta"
              onClick={() => onNavigateRelative(meta.emptyPath)}
              className="tadabbur-vault-cta"
            >
              {meta.emptyCta}
            </button>
          </div>
        ) : displayedCount === 0 ? (
          <div className="tadabbur-vault-empty">
            <p style={{ margin: 0, fontSize: 13.5, color: t.textMuted }}>
              No saved items match “{query.trim()}”.
            </p>
          </div>
        ) : (
          <div className="tadabbur-vault-list">
            {vaultType === 'quran'
              ? filteredAyahs.map((item) => (
                  <article
                    key={item.id}
                    data-testid={`saved-ayah-card-${item.id}`}
                    className="tadabbur-vault-item"
                  >
                    <div className="tadabbur-vault-item-meta">
                      <span style={{ color: t.heading, fontWeight: 600 }}>
                        Surah {item.surahName} · Ayah {item.ayahNumber}
                        <span style={{ color: t.textMuted, fontWeight: 400 }}>
                          {' '}
                          · {item.id}
                        </span>
                      </span>
                      <span>{formatSavedDate(item.savedAt)}</span>
                    </div>

                    <div
                      dir="rtl"
                      style={{
                        fontFamily: ARABIC_FONT,
                        fontSize: 'clamp(22px, 3vw, 27px)',
                        lineHeight: 2.05,
                        color: t.heading,
                        textAlign: 'right',
                        unicodeBidi: 'isolate',
                      }}
                    >
                      {item.arabicSnippet}
                    </div>

                    {item.translationSnippet ? (
                      <p
                        style={{
                          margin: 0,
                          fontSize: 13.5,
                          lineHeight: 1.55,
                          color: t.textSecondary,
                        }}
                      >
                        {item.translationSnippet}
                      </p>
                    ) : null}

                    <div className="tadabbur-vault-item-actions">
                      <button
                        type="button"
                        data-testid={`saved-ayah-remove-${item.id}`}
                        aria-label={`Remove Surah ${item.surahName}, Ayah ${item.ayahNumber} from Saved Quran`}
                        onClick={() => handleRemoveAyah(item.id)}
                        className="tadabbur-vault-remove-btn"
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        data-testid={`saved-ayah-open-${item.id}`}
                        aria-label={`Open Surah ${item.surahName}, Ayah ${item.ayahNumber} in Mushaf`}
                        onClick={() =>
                          onNavigateRelative(`/quran/${item.surahId}/${item.ayahNumber}`)
                        }
                        className="tadabbur-vault-action-btn"
                      >
                        Open in Mushaf
                      </button>
                    </div>
                  </article>
                ))
              : null}

            {vaultType === 'hadith'
              ? filteredHadiths.map((item) => (
                  <article
                    key={item.id}
                    data-testid={`saved-hadith-card-${item.id}`}
                    className="tadabbur-vault-item"
                  >
                    <div className="tadabbur-vault-item-meta">
                      <span style={{ color: t.heading, fontWeight: 600 }}>
                        {item.bookTitle} · Hadith #{item.hadithNumber}
                        {item.grading ? (
                          <span style={{ color: t.accentText, fontWeight: 500 }}>
                            {' '}
                            · {item.grading}
                          </span>
                        ) : null}
                      </span>
                      <span>{formatSavedDate(item.savedAt)}</span>
                    </div>

                    {item.arabicSnippet ? (
                      <div
                        dir="rtl"
                        style={{
                          fontFamily: ARABIC_FONT,
                          fontSize: 21,
                          lineHeight: 1.95,
                          color: t.heading,
                          textAlign: 'right',
                          unicodeBidi: 'isolate',
                        }}
                      >
                        {item.arabicSnippet}
                      </div>
                    ) : null}

                    <p
                      style={{
                        margin: 0,
                        fontSize: 13.5,
                        lineHeight: 1.6,
                        color: t.textSecondary,
                      }}
                    >
                      {item.translationSnippet}
                    </p>

                    <div className="tadabbur-vault-item-actions">
                      <button
                        type="button"
                        data-testid={`saved-hadith-remove-${item.id}`}
                        aria-label={`Remove ${item.bookTitle} Hadith ${item.hadithNumber}`}
                        onClick={() => handleRemoveHadith(item.id)}
                        className="tadabbur-vault-remove-btn"
                      >
                        Remove
                      </button>
                      <button
                        type="button"
                        data-testid={`saved-hadith-open-${item.id}`}
                        aria-label={`Open ${item.bookTitle} Hadith ${item.hadithNumber}`}
                        onClick={() =>
                          onNavigateRelative(
                            `/hadith/${encodeURIComponent(item.bookSlug)}/${encodeURIComponent(item.hadithNumber)}`
                          )
                        }
                        className="tadabbur-vault-action-btn"
                      >
                        Open
                      </button>
                    </div>
                  </article>
                ))
              : null}

            {vaultType === 'masail'
              ? filteredMasail.map((item) => (
                  <article
                    key={item.id}
                    data-testid={`saved-masla-card-${item.id}`}
                    className="tadabbur-vault-item"
                  >
                    <div className="tadabbur-vault-item-meta">
                      <span>
                        <span>{item.categoryLabel}</span>
                        <span aria-hidden="true"> › </span>
                        <span>{item.subcategoryLabel}</span>
                        {item.rulingTag ? (
                          <span style={{ color: t.accentText, fontWeight: 600 }}>
                            {' '}
                            · {item.rulingTag}
                          </span>
                        ) : null}
                      </span>
                      <span>{formatSavedDate(item.savedAt)}</span>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <h2
                        style={{
                          margin: 0,
                          fontSize: 15.5,
                          fontWeight: 600,
                          color: t.heading,
                          lineHeight: 1.35,
                        }}
                      >
                        {item.title}
                      </h2>
                      <p
                        style={{
                          margin: 0,
                          fontSize: 13.5,
                          lineHeight: 1.55,
                          color: t.textSecondary,
                        }}
                      >
                        {item.shortAnswer}
                      </p>
                    </div>

                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 10,
                        flexWrap: 'wrap',
                      }}
                    >
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateRelative(`/masail/${encodeURIComponent(item.id)}`)
                        }
                        style={{
                          border: 'none',
                          background: 'transparent',
                          padding: 0,
                          color: t.textMuted,
                          fontSize: 12.5,
                          cursor: 'pointer',
                          textAlign: 'left',
                        }}
                      >
                        {item.citationLabel}
                      </button>

                      <div className="tadabbur-vault-item-actions">
                        <button
                          type="button"
                          data-testid={`saved-masla-remove-${item.id}`}
                          aria-label={`Remove ${item.title} from Saved Masail`}
                          onClick={() => handleRemoveMasla(item.id)}
                          className="tadabbur-vault-remove-btn"
                        >
                          Remove
                        </button>
                        <button
                          type="button"
                          data-testid={`saved-masla-open-${item.id}`}
                          aria-label={`Open ${item.title}`}
                          onClick={() =>
                            onNavigateRelative(`/masail/${encodeURIComponent(item.id)}`)
                          }
                          className="tadabbur-vault-action-btn"
                        >
                          Open
                        </button>
                      </div>
                    </div>
                  </article>
                ))
              : null}
          </div>
        )}
      </div>

      {/* 4-Second Undo Toast */}
      {undoState ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="saved-vault-undo-toast"
          className="tadabbur-vault-toast"
        >
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {undoState.label}
          </span>
          <button
            type="button"
            data-testid="saved-vault-undo-btn"
            onClick={handleUndo}
            className="tadabbur-vault-undo-btn"
          >
            Undo
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default SavedVaultScreen;
