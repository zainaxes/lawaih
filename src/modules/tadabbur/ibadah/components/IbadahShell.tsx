/**
 * Lawaih Tadabbur — Ibadah Shell (`IbadahShell`)
 *
 * Phase 2 Entry Container:
 *  - Top segmented tab bar (`Duas & Azkar` | `Ibadah Guides`)
 *  - Sub-route state inside `Duas & Azkar`: `home` | `category/:id` | `sequence/:packKey` | `saved`
 *  - Minimal Phase 3 mount point (`<GuidesTabPlaceholder />`) on `Ibadah Guides` tab
 *  - Inherits Lawaih's CSS custom properties (`--bg-surface`, `--bg-elevated`,
 *    `--text-primary`, `--text-secondary`, `--brand-accent`, `--brand-accent-muted`,
 *    `--border-subtle`) with clean obsidian-dark / paper-light fallbacks
 */

import React, { useCallback, useMemo, useState } from 'react';
import { ArrowLeft, BookOpen } from 'lucide-react';
import type { DuaCategoryId, DuaItem } from '../types/ibadah.types';
import {
  getPrimaryTimeSlotDescriptor,
  type SalahTimesInput,
  type SequencePackKey,
} from '../utils/timeSlotResolver';
import type { IbadahStorageAdapter } from '../storage/ibadahDb';
import type { MushafStoreAdapter } from '../services/mushafPointerResolver';
import { useIbadahStore } from '../state/useIbadahStore';
import { TimeContextStrip } from './duas/TimeContextStrip';
import { IbadahSearchBar } from './duas/IbadahSearchBar';
import { DUA_CATEGORY_META, DuaCategoryGrid } from './duas/DuaCategoryGrid';
import { DuaCard } from './duas/DuaCard';
import { DuaListView } from './duas/DuaListView';

export type IbadahTabId = 'duas' | 'guides';

export type IbadahSubRoute =
  | { view: 'home' }
  | { view: 'category'; categoryId: DuaCategoryId }
  | { view: 'sequence'; packKey: SequencePackKey }
  | { view: 'saved' };

export interface IbadahShellProps {
  theme?: 'dark' | 'light';
  initialTab?: IbadahTabId;
  initialSubRoute?: IbadahSubRoute;
  onBackToHub?: () => void;
  onToggleTheme?: () => void;
  storage?: IbadahStorageAdapter;
  mushafAdapter?: MushafStoreAdapter;
  salahTimes?: SalahTimesInput | null;
  now?: Date;
  enableBackgroundSync?: boolean;
  onSavedDuasSync?: (savedIds: string[], toggledId: string, isNowSaved: boolean) => void;
}

const SEQUENCE_LABELS: Record<SequencePackKey, { en: string; ur: string }> = {
  subah_azkar: { en: 'Subah Azkar', ur: 'صبح کے اذکار' },
  shaam_azkar: { en: 'Shaam Azkar', ur: 'شام کے اذکار' },
  sone_ki_duain: { en: 'Sone Ki Duain', ur: 'سونے کی دعائیں' },
  manzil: { en: 'Manzil & Ruqyah', ur: 'منزل و رقیہ' },
  wazifah_karimah: { en: 'Al-Wazifah al-Karimah', ur: 'الوظیفۃ الکریمہ' },
  six_kalimas: { en: '6 Kalimas & Iman', ur: '۶ کلمے اور ایمان' },
};

/**
 * Minimal Phase 3 mount point inside the `Ibadah Guides` tab.
 * Contains zero YouTube player code, gender/Janazah modals, or guide stepper chrome.
 */
export const GuidesTabPlaceholder: React.FC = () => {
  return (
    <section
      aria-label="Ibadah Guides"
      data-testid="ibadah-guides-placeholder"
      className="ibadah-guides-placeholder"
    >
      <BookOpen size={24} strokeWidth={1.5} aria-hidden="true" className="ibadah-placeholder-icon" />
      <h2 className="ibadah-placeholder-title">Ibadah Guides</h2>
      <p className="ibadah-placeholder-meta">17 Hanafi Worship Guides · Phase 3</p>
    </section>
  );
};

export const IbadahShell: React.FC<IbadahShellProps> = ({
  theme = 'dark',
  initialTab = 'duas',
  initialSubRoute = { view: 'home' },
  onBackToHub,
  onToggleTheme,
  storage,
  mushafAdapter,
  salahTimes,
  now,
  enableBackgroundSync = false,
  onSavedDuasSync,
}) => {
  const [activeTab, setActiveTab] = useState<IbadahTabId>(initialTab);
  const [subRoute, setSubRoute] = useState<IbadahSubRoute>(initialSubRoute);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const store = useIbadahStore({
    storage,
    mushafAdapter,
    salahTimes,
    now,
    enableBackgroundSync,
    onSavedDuasSync,
  });

  const primarySlot = useMemo(
    () => getPrimaryTimeSlotDescriptor(store.activeTimeSlot),
    [store.activeTimeSlot]
  );

  const primaryProgress = useMemo(
    () => store.getSequenceProgress(primarySlot.sequenceKey),
    [store, primarySlot.sequenceKey]
  );

  const searchHits = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed) return [];
    return store.search(trimmed, { kind: 'dua', limit: 40 });
  }, [searchQuery, store]);

  const matchedDuas = useMemo<DuaItem[]>(() => {
    const out: DuaItem[] = [];
    for (const hit of searchHits) {
      if (hit.dua) out.push(hit.dua);
    }
    return out;
  }, [searchHits]);

  const handleOpenCategory = useCallback((categoryId: DuaCategoryId) => {
    setSubRoute({ view: 'category', categoryId });
  }, []);

  const handleOpenSequence = useCallback((packKey: SequencePackKey) => {
    setSubRoute({ view: 'sequence', packKey });
  }, []);

  const handleOpenSaved = useCallback(() => {
    setSubRoute({ view: 'saved' });
  }, []);

  const handleBackHome = useCallback(() => {
    setSubRoute({ view: 'home' });
  }, []);

  const handleClearSearch = useCallback(() => {
    setSearchQuery('');
  }, []);

  const themeVars = useMemo<React.CSSProperties>(() => {
    if (theme === 'light') {
      return {
        '--bg-surface': '#FAF9F6',
        '--bg-elevated': '#FFFFFF',
        '--bg-elevated-hover': '#F3F1EC',
        '--text-primary': '#1A1C1C',
        '--text-secondary': '#575B5E',
        '--brand-accent': '#155C59',
        '--brand-accent-muted': 'rgba(21, 92, 89, 0.10)',
        '--border-subtle': 'rgba(17, 18, 18, 0.10)',
      } as React.CSSProperties;
    }
    return {
      '--bg-surface': '#0A0B0C',
      '--bg-elevated': '#141416',
      '--bg-elevated-hover': '#1C1D20',
      '--text-primary': '#E5E5E7',
      '--text-secondary': '#9A9FA6',
      '--brand-accent': '#348888',
      '--brand-accent-muted': 'rgba(52, 136, 136, 0.16)',
      '--border-subtle': 'rgba(255, 255, 255, 0.08)',
    } as React.CSSProperties;
  }, [theme]);

  const activeListView = useMemo(() => {
    if (subRoute.view === 'category') {
      const meta = DUA_CATEGORY_META[subRoute.categoryId];
      return {
        mode: 'category' as const,
        title: meta.title.en,
        urduTitle: meta.title.ur,
        duas: store.getDuasByCategory(subRoute.categoryId),
      };
    }
    if (subRoute.view === 'sequence') {
      const label = SEQUENCE_LABELS[subRoute.packKey];
      return {
        mode: 'sequence' as const,
        title: label.en,
        urduTitle: label.ur,
        duas: store.getSequenceDuas(subRoute.packKey),
      };
    }
    if (subRoute.view === 'saved') {
      return {
        mode: 'saved' as const,
        title: 'Saved Duas',
        urduTitle: 'محفوظ دعائیں',
        duas: store.savedDuas,
      };
    }
    return null;
  }, [subRoute, store]);

  const isSearching = searchQuery.trim().length > 0;

  return (
    <div
      data-testid="ibadah-shell"
      data-theme={theme}
      data-active-tab={activeTab}
      className="ibadah-root"
      style={themeVars}
    >
      <style>{IBADAH_STYLES}</style>

      <div className="ibadah-container">
        {/* Top Bar + Segmented Tab Control */}
        <header className="ibadah-topbar">
          <div className="ibadah-topbar-row">
            <div className="ibadah-topbar-left">
              {onBackToHub ? (
                <button
                  type="button"
                  data-testid="ibadah-back-hub"
                  aria-label="Back to Tadabbur"
                  onClick={onBackToHub}
                  className="ibadah-icon-btn"
                >
                  <ArrowLeft size={16} strokeWidth={1.5} aria-hidden="true" />
                  <span>Tadabbur</span>
                </button>
              ) : null}
              <h1 className="ibadah-heading">Ibadah</h1>
            </div>

            {onToggleTheme ? (
              <button
                type="button"
                data-testid="ibadah-theme-toggle"
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={onToggleTheme}
                className="ibadah-theme-btn ibadah-theme-mobile-only"
              >
                {theme === 'dark' ? 'Light' : 'Dark'}
              </button>
            ) : null}
          </div>

          <div className="ibadah-topbar-right">
            <div
              role="tablist"
              aria-label="Ibadah Sections"
              className="ibadah-segmented"
            >
              <button
                type="button"
                role="tab"
                id="ibadah-tab-duas"
                aria-selected={activeTab === 'duas'}
                aria-controls="ibadah-panel-duas"
                data-testid="ibadah-tab-duas"
                onClick={() => setActiveTab('duas')}
                className={
                  activeTab === 'duas'
                    ? 'ibadah-seg-btn ibadah-seg-btn-active'
                    : 'ibadah-seg-btn'
                }
              >
                Duas &amp; Azkar
              </button>

              <button
                type="button"
                role="tab"
                id="ibadah-tab-guides"
                aria-selected={activeTab === 'guides'}
                aria-controls="ibadah-panel-guides"
                data-testid="ibadah-tab-guides"
                onClick={() => setActiveTab('guides')}
                className={
                  activeTab === 'guides'
                    ? 'ibadah-seg-btn ibadah-seg-btn-active'
                    : 'ibadah-seg-btn'
                }
              >
                Ibadah Guides
              </button>
            </div>

            {onToggleTheme ? (
              <button
                type="button"
                data-testid="ibadah-theme-toggle-desktop"
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={onToggleTheme}
                className="ibadah-theme-btn ibadah-theme-desktop-only"
              >
                {theme === 'dark' ? 'Light' : 'Dark'}
              </button>
            ) : null}
          </div>
        </header>

        {/* Tab Panels */}
        {activeTab === 'guides' ? (
          <div
            id="ibadah-panel-guides"
            role="tabpanel"
            aria-labelledby="ibadah-tab-guides"
            className="ibadah-panel"
          >
            <GuidesTabPlaceholder />
          </div>
        ) : (
          <main
            id="ibadah-panel-duas"
            role="tabpanel"
            aria-labelledby="ibadah-tab-duas"
            className="ibadah-panel"
          >
            {activeListView ? (
              <DuaListView
                title={activeListView.title}
                urduTitle={activeListView.urduTitle}
                mode={activeListView.mode}
                duas={activeListView.duas}
                prefs={store.prefs}
                mushafResolver={store.mushafResolver}
                getRemainingCount={store.getRemainingCount}
                isDuaSaved={store.isDuaSaved}
                onBack={handleBackHome}
                onIncreaseFont={store.increaseFontSize}
                onDecreaseFont={store.decreaseFontSize}
                onToggleUrdu={store.toggleShowUrdu}
                onToggleEnglish={store.toggleShowEnglish}
                onTogglePhonetics={store.toggleShowPhonetics}
                onToggleSave={store.toggleSaveDua}
                onTapCount={store.decrementDuaCount}
                onResetCount={store.resetDuaCount}
                onResetPackProgress={store.resetPackProgress}
              />
            ) : (
              <div className="ibadah-home-stack">
                <TimeContextStrip
                  activeTimeSlot={store.activeTimeSlot}
                  primaryProgress={primaryProgress}
                  savedCount={store.savedDuaIds.length}
                  onOpenSequence={handleOpenSequence}
                  onOpenSaved={handleOpenSaved}
                />

                <IbadahSearchBar
                  query={searchQuery}
                  resultCount={matchedDuas.length}
                  onQueryChange={setSearchQuery}
                  onClear={handleClearSearch}
                />

                {isSearching ? (
                  <section
                    aria-label="Search Results"
                    data-testid="ibadah-search-results"
                    className="ibadah-card-stack"
                  >
                    {matchedDuas.length === 0 ? (
                      <div
                        data-testid="ibadah-search-empty"
                        className="ibadah-empty-state"
                      >
                        No matching duas.
                      </div>
                    ) : (
                      matchedDuas.map((dua) => (
                        <DuaCard
                          key={dua.id}
                          dua={dua}
                          prefs={store.prefs}
                          mushafResolver={store.mushafResolver}
                          remainingCount={store.getRemainingCount(dua)}
                          isSaved={store.isDuaSaved(dua.id)}
                          onIncreaseFont={store.increaseFontSize}
                          onDecreaseFont={store.decreaseFontSize}
                          onToggleUrdu={store.toggleShowUrdu}
                          onToggleEnglish={store.toggleShowEnglish}
                          onTogglePhonetics={store.toggleShowPhonetics}
                          onToggleSave={store.toggleSaveDua}
                          onTapCount={store.decrementDuaCount}
                          onResetCount={store.resetDuaCount}
                        />
                      ))
                    )}
                  </section>
                ) : (
                  <DuaCategoryGrid
                    counts={store.categoryCounts}
                    onSelectCategory={handleOpenCategory}
                  />
                )}
              </div>
            )}
          </main>
        )}
      </div>
    </div>
  );
};

const IBADAH_STYLES = `
  .ibadah-root {
    flex: 1;
    min-height: 0;
    width: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    background-color: var(--bg-surface, #0A0B0C);
    color: var(--text-primary, #E5E5E7);
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif;
    box-sizing: border-box;
    padding: 16px clamp(14px, 3vw, 28px) calc(28px + env(safe-area-inset-bottom, 0px));
    transition: background-color 160ms ease, color 160ms ease;
  }

  .ibadah-container {
    width: 100%;
    max-width: 960px;
    margin: 0 auto;
    display: flex;
    flex-direction: column;
    gap: 18px;
    box-sizing: border-box;
  }

  .ibadah-sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    padding: 0;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
    border: 0;
  }

  /* Top Bar & Segmented Tabs */
  .ibadah-topbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  }

  .ibadah-topbar-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-width: 0;
  }

  .ibadah-topbar-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .ibadah-topbar-right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .ibadah-theme-mobile-only {
    display: none;
  }

  .ibadah-theme-desktop-only {
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .ibadah-heading {
    margin: 0;
    font-size: 20px;
    font-weight: 700;
    letter-spacing: -0.02em;
    color: var(--text-primary, #E5E5E7);
    white-space: nowrap;
  }

  .ibadah-icon-btn {
    min-height: 44px;
    min-width: 44px;
    padding: 0 12px 0 8px;
    border-radius: 9px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background: transparent;
    color: var(--text-secondary, #9A9FA6);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .ibadah-icon-btn:hover {
    background-color: var(--bg-elevated, #141416);
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-theme-btn {
    min-height: 44px;
    padding: 0 12px;
    border-radius: 9px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    color: var(--text-secondary, #9A9FA6);
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .ibadah-theme-btn:hover {
    background-color: var(--bg-elevated-hover, #1C1D20);
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-segmented {
    display: inline-flex;
    align-items: center;
    padding: 3px;
    border-radius: 10px;
    background-color: var(--bg-elevated, #141416);
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    gap: 3px;
  }

  .ibadah-seg-btn {
    min-height: 38px;
    padding: 0 14px;
    border-radius: 7px;
    border: none;
    background: transparent;
    color: var(--text-secondary, #9A9FA6);
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 140ms ease, color 140ms ease;
  }

  .ibadah-seg-btn-active {
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-icon-btn:focus-visible,
  .ibadah-theme-btn:focus-visible,
  .ibadah-seg-btn:focus-visible,
  .ibadah-chip:focus-visible,
  .ibadah-cat-card:focus-visible,
  .ibadah-tool-btn:focus-visible,
  .ibadah-tasbih-tap:focus-visible,
  .ibadah-tasbih-reset:focus-visible,
  .ibadah-reset-pack-btn:focus-visible,
  .ibadah-search-clear:focus-visible {
    outline: 2px solid var(--brand-accent, #348888);
    outline-offset: 2px;
  }

  .ibadah-panel {
    display: flex;
    flex-direction: column;
    min-width: 0;
  }

  .ibadah-home-stack {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }

  /* TimeContextStrip */
  .ibadah-time-strip {
    display: flex;
    align-items: center;
    gap: 8px;
    overflow-x: auto;
    overflow-y: hidden;
    flex-wrap: nowrap;
    padding-bottom: 2px;
    scrollbar-width: none;
    -webkit-overflow-scrolling: touch;
  }
  .ibadah-time-strip::-webkit-scrollbar {
    display: none;
  }

  .ibadah-chip {
    min-height: 44px;
    padding: 0 14px;
    border-radius: 10px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    color: var(--text-primary, #E5E5E7);
    font-size: 13px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    white-space: nowrap;
    flex-shrink: 0;
    transition: background-color 140ms ease, border-color 140ms ease;
  }

  .ibadah-chip:hover {
    background-color: var(--bg-elevated-hover, #1C1D20);
  }

  .ibadah-chip-primary {
    border-color: var(--brand-accent, #348888);
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
  }

  .ibadah-chip-metric {
    font-size: 12px;
    font-weight: 600;
    color: var(--brand-accent, #348888);
    font-variant-numeric: tabular-nums;
  }

  /* IbadahSearchBar */
  .ibadah-search-wrap {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ibadah-search-box {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 46px;
    padding: 0 6px 0 14px;
    border-radius: 11px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    transition: border-color 140ms ease;
  }

  .ibadah-search-box:focus-within {
    border-color: var(--brand-accent, #348888);
  }

  .ibadah-search-icon {
    color: var(--text-secondary, #9A9FA6);
    flex-shrink: 0;
  }

  .ibadah-search-input {
    flex: 1;
    min-width: 0;
    height: 44px;
    border: none;
    background: transparent;
    color: var(--text-primary, #E5E5E7);
    font-size: 14px;
    font-family: inherit;
    outline: none;
  }

  .ibadah-search-input::placeholder {
    color: var(--text-secondary, #9A9FA6);
  }

  .ibadah-search-clear {
    min-width: 44px;
    min-height: 44px;
    border: none;
    border-radius: 8px;
    background: transparent;
    color: var(--text-secondary, #9A9FA6);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
  }

  .ibadah-search-clear:hover {
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-search-status {
    font-size: 12px;
    color: var(--text-secondary, #9A9FA6);
    font-variant-numeric: tabular-nums;
    padding-left: 2px;
  }

  /* DuaCategoryGrid: 3-col tablet/desktop, 2-col mobile */
  .ibadah-cat-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }

  .ibadah-cat-card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 14px;
    min-height: 112px;
    padding: 16px;
    border-radius: 12px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    color: var(--text-primary, #E5E5E7);
    text-align: left;
    cursor: pointer;
    min-width: 0;
    transition: background-color 140ms ease, border-color 140ms ease, transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  .ibadah-cat-card:hover {
    background-color: var(--bg-elevated-hover, #1C1D20);
    border-color: var(--brand-accent, #348888);
  }

  .ibadah-cat-card:active {
    transform: scale(0.99);
  }

  .ibadah-cat-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
  }

  .ibadah-cat-icon {
    color: var(--brand-accent, #348888);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .ibadah-cat-count {
    font-size: 12px;
    font-weight: 600;
    color: var(--text-secondary, #9A9FA6);
    font-variant-numeric: tabular-nums;
  }

  .ibadah-cat-copy {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
    width: 100%;
  }

  .ibadah-cat-title-en {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--text-primary, #E5E5E7);
    line-height: 1.3;
  }

  .ibadah-cat-title-ur {
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 15px;
    line-height: 1.8;
    color: var(--text-secondary, #9A9FA6);
    unicode-bidi: isolate;
    text-align: right;
  }

  /* DuaListView & Sticky Header (flush with scroll container top — zero text bleed) */
  .ibadah-list-view {
    display: flex;
    flex-direction: column;
    gap: 16px;
    min-width: 0;
  }

  .ibadah-list-header {
    position: sticky;
    top: -16px;
    z-index: 15;
    margin-top: -10px;
    background-color: var(--bg-surface, #0A0B0C);
    border-bottom: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    padding: 16px 0 8px;
  }

  .ibadah-list-header-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    min-height: 44px;
  }

  .ibadah-list-heading-group {
    display: flex;
    align-items: baseline;
    gap: 10px;
    min-width: 0;
    flex: 1;
    overflow: hidden;
  }

  .ibadah-list-title {
    margin: 0;
    font-size: 16px;
    font-weight: 700;
    color: var(--text-primary, #E5E5E7);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .ibadah-list-title-ur {
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 16px;
    color: var(--text-secondary, #9A9FA6);
    unicode-bidi: isolate;
    white-space: nowrap;
  }

  .ibadah-list-header-right {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
  }

  .ibadah-list-fraction {
    font-size: 13px;
    font-weight: 600;
    color: var(--brand-accent, #348888);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }

  .ibadah-reset-pack-btn {
    min-height: 44px;
    padding: 0 12px;
    border-radius: 9px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    color: var(--text-secondary, #9A9FA6);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }

  .ibadah-reset-pack-btn:hover {
    color: var(--text-primary, #E5E5E7);
    border-color: var(--brand-accent, #348888);
  }

  .ibadah-list-progress-track {
    width: 100%;
    height: 2px;
    margin-top: 6px;
    background-color: var(--border-subtle, rgba(255, 255, 255, 0.08));
    overflow: hidden;
  }

  .ibadah-list-progress-fill {
    width: 100%;
    height: 100%;
    background-color: var(--brand-accent, #348888);
    transform-origin: left center;
    transition: transform 200ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  /* Dua Cards */
  .ibadah-card-stack {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .ibadah-card-anchor {
    scroll-margin-top: 84px;
  }

  .ibadah-dua-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 20px;
    border-radius: 12px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    box-sizing: border-box;
  }

  .ibadah-dua-header {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ibadah-dua-meta {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    color: var(--text-secondary, #9A9FA6);
  }

  .ibadah-dua-title-row {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 12px;
    flex-wrap: wrap;
  }

  .ibadah-dua-title-en {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--text-primary, #E5E5E7);
    line-height: 1.35;
  }

  .ibadah-dua-title-ur {
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 17px;
    line-height: 1.9;
    color: var(--text-secondary, #9A9FA6);
    unicode-bidi: isolate;
  }

  .ibadah-dua-arabic-box {
    padding: 12px 0 8px;
    border-top: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    border-bottom: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  }

  .ibadah-dua-arabic {
    margin: 0;
    font-family: var(--font-arabic-mushaf, 'KFGQPC Uthmanic Script HAFS', 'Amiri Quran', 'Scheherazade New', serif);
    line-height: 2.15;
    letter-spacing: 0;
    text-align: right;
    color: var(--text-primary, #E5E5E7);
    unicode-bidi: isolate;
    white-space: pre-line;
  }

  .ibadah-arabic-fallback {
    font-size: 13px;
    color: var(--text-secondary, #9A9FA6);
    padding: 8px 0;
  }

  .ibadah-dua-toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }

  .ibadah-dua-toolbar-group {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .ibadah-tool-btn {
    min-height: 44px;
    min-width: 44px;
    padding: 0 11px;
    border-radius: 8px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background: transparent;
    color: var(--text-secondary, #9A9FA6);
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    white-space: nowrap;
    transition: background-color 140ms ease, color 140ms ease, border-color 140ms ease;
  }

  .ibadah-tool-btn:hover:not(:disabled) {
    background-color: var(--bg-elevated-hover, #1C1D20);
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-tool-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .ibadah-tool-btn-active {
    border-color: var(--brand-accent, #348888);
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-dua-phonetics {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--text-secondary, #9A9FA6);
    font-style: italic;
    unicode-bidi: isolate;
  }

  .ibadah-dua-urdu {
    margin: 0;
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 18px;
    line-height: 1.95;
    text-align: right;
    color: var(--text-primary, #E5E5E7);
    unicode-bidi: isolate;
    white-space: pre-line;
  }

  .ibadah-dua-english {
    margin: 0;
    font-size: 14.5px;
    line-height: 1.65;
    color: var(--text-secondary, #9A9FA6);
    unicode-bidi: isolate;
    white-space: pre-line;
  }

  .ibadah-dua-virtue {
    margin: 0;
    font-size: 12.5px;
    line-height: 1.5;
    color: var(--text-secondary, #9A9FA6);
    padding-top: 6px;
    border-top: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  }

  /* TasbihCounterBar */
  .ibadah-tasbih-wrap {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 6px;
    user-select: none;
    -webkit-user-select: none;
    touch-action: manipulation;
  }

  .ibadah-tasbih-track {
    width: 100%;
    height: 3px;
    border-radius: 99px;
    background-color: var(--border-subtle, rgba(255, 255, 255, 0.08));
    overflow: hidden;
  }

  .ibadah-tasbih-fill {
    width: 100%;
    height: 100%;
    background-color: var(--brand-accent, #348888);
    transform-origin: left center;
    transition: transform 160ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  .ibadah-tasbih-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .ibadah-tasbih-tap {
    flex: 1;
    min-height: 48px;
    padding: 0 16px;
    border-radius: 10px;
    border: 1px solid var(--brand-accent, #348888);
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
    color: var(--text-primary, #E5E5E7);
    font-size: 14px;
    font-weight: 600;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: space-between;
    user-select: none;
    -webkit-user-select: none;
    touch-action: manipulation;
    transition: transform 120ms ease, background-color 140ms ease;
  }

  .ibadah-tasbih-tap:active:not(:disabled) {
    transform: scale(0.99);
  }

  .ibadah-tasbih-tap-done {
    opacity: 0.72;
    cursor: default;
  }

  .ibadah-tasbih-label {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .ibadah-tasbih-count {
    font-variant-numeric: tabular-nums;
    font-weight: 700;
  }

  .ibadah-tasbih-reset {
    min-width: 48px;
    min-height: 48px;
    border-radius: 10px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background: transparent;
    color: var(--text-secondary, #9A9FA6);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    touch-action: manipulation;
  }

  .ibadah-tasbih-reset:hover:not(:disabled) {
    color: var(--text-primary, #E5E5E7);
    border-color: var(--brand-accent, #348888);
  }

  .ibadah-tasbih-reset:disabled {
    opacity: 0.35;
    cursor: not-allowed;
  }

  /* Empty State & Phase 3 Placeholder */
  .ibadah-empty-state,
  .ibadah-guides-placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 48px 20px;
    border-radius: 12px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    color: var(--text-secondary, #9A9FA6);
    font-size: 14px;
    text-align: center;
  }

  .ibadah-placeholder-icon {
    color: var(--brand-accent, #348888);
  }

  .ibadah-placeholder-title {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-placeholder-meta {
    margin: 0;
    font-size: 13px;
    color: var(--text-secondary, #9A9FA6);
  }

  @media (max-width: 767px) {
    .ibadah-topbar {
      flex-direction: column;
      align-items: stretch;
      gap: 10px;
    }

    .ibadah-topbar-row {
      width: 100%;
    }

    .ibadah-theme-mobile-only {
      display: inline-flex;
      align-items: center;
      justify-content: center;
    }

    .ibadah-theme-desktop-only {
      display: none;
    }

    .ibadah-topbar-right {
      width: 100%;
    }

    .ibadah-segmented {
      width: 100%;
      display: grid;
      grid-template-columns: repeat(2, minmax(0, 1fr));
    }

    .ibadah-seg-btn {
      width: 100%;
      text-align: center;
    }

    .ibadah-cat-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }

    .ibadah-cat-card {
      padding: 14px 12px;
      min-height: 104px;
    }

    .ibadah-dua-card {
      padding: 16px;
    }

    .ibadah-list-title-ur {
      display: none;
    }

    .ibadah-reset-pack-btn span {
      display: none;
    }
  }
`;

export default IbadahShell;
