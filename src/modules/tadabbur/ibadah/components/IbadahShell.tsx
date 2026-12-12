/**
 * Taffarus Tadabbur — Ibadah Shell (`IbadahShell`)
 *
 * Complete Feature #1 Entry Container (Phases 1–4):
 *  - Wrapped in `IbadahErrorBoundary` with 1-tap `Reset Offline Cache & Reload`
 *  - Top segmented tab bar (`Duas & Azkar` | `Ibadah Guides`)
 *  - Sub-route state inside `Duas & Azkar`: `home` | `category/:id` | `sequence/:packKey` | `saved`
 *  - Sub-route state inside `Ibadah Guides`: `hub` | `detail` + `VariantSelectorSheet`
 *  - Inherits Taffarus's CSS custom properties (`--bg-surface`, `--bg-elevated`,
 *    `--text-primary`, `--text-secondary`, `--brand-accent`, `--brand-accent-muted`,
 *    `--border-subtle`) with clean obsidian-dark / paper-light fallbacks
 */

import React, { useCallback, useMemo, useState } from 'react';
import { ArrowLeft, BookOpen } from 'lucide-react';
import type {
  DuaCategoryId,
  DuaItem,
  GuideRecord,
  GuideVariantKey,
  IbadahPackV1,
} from '../types/ibadah.types';
import {
  getPrimaryTimeSlotDescriptor,
  type SalahTimesInput,
  type SequencePackKey,
} from '../utils/timeSlotResolver';
import type { IbadahStorageAdapter } from '../storage/ibadahDb';
import type { MushafStoreAdapter } from '../services/mushafPointerResolver';
import { useIbadahStore } from '../state/useIbadahStore';
import { IbadahErrorBoundary } from './IbadahErrorBoundary';
import { TimeContextStrip } from './duas/TimeContextStrip';
import { IbadahSearchBar } from './duas/IbadahSearchBar';
import { DUA_CATEGORY_META, DuaCategoryGrid } from './duas/DuaCategoryGrid';
import { DuaCard } from './duas/DuaCard';
import { DuaListView } from './duas/DuaListView';
import { GuidesHubView, buildMergedGuideCatalog } from './guides/GuidesHubView';
import { VariantSelectorSheet } from './guides/VariantSelectorSheet';
import { GuideDetailView, resolveGuideVariantKey } from './guides/GuideDetailView';

export type IbadahTabId = 'duas' | 'guides';

export type IbadahSubRoute =
  | { view: 'home' }
  | { view: 'category'; categoryId: DuaCategoryId }
  | { view: 'sequence'; packKey: SequencePackKey }
  | { view: 'saved' };

export type IbadahGuideSubRoute =
  | { view: 'hub' }
  | { view: 'detail'; guideId: string; variantKey: GuideVariantKey };

export interface IbadahShellProps {
  theme?: 'dark' | 'light';
  initialTab?: IbadahTabId;
  initialSubRoute?: IbadahSubRoute;
  initialGuideSubRoute?: IbadahGuideSubRoute;
  initialPack?: IbadahPackV1;
  onBackToHub?: () => void;
  onToggleTheme?: () => void;
  storage?: IbadahStorageAdapter;
  mushafAdapter?: MushafStoreAdapter;
  fetchImpl?: typeof fetch;
  manifestUrl?: string;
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
 * Retained backward-compatible export from Phase 2.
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
      <p className="ibadah-placeholder-meta">17 Hanafi Worship Guides</p>
    </section>
  );
};

const IbadahShellContent: React.FC<IbadahShellProps> = ({
  theme = 'dark',
  initialTab = 'duas',
  initialSubRoute = { view: 'home' },
  initialGuideSubRoute = { view: 'hub' },
  initialPack,
  onBackToHub,
  onToggleTheme,
  storage,
  mushafAdapter,
  fetchImpl,
  manifestUrl,
  salahTimes,
  now,
  enableBackgroundSync = false,
  onSavedDuasSync,
}) => {
  const [activeTab, setActiveTab] = useState<IbadahTabId>(initialTab);
  const [subRoute, setSubRoute] = useState<IbadahSubRoute>(initialSubRoute);
  const [guideRoute, setGuideRoute] = useState<IbadahGuideSubRoute>(initialGuideSubRoute);
  const [pendingVariantGuide, setPendingVariantGuide] = useState<GuideRecord | null>(null);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const store = useIbadahStore({
    initialPack,
    storage,
    mushafAdapter,
    fetchImpl,
    manifestUrl,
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

  const mergedGuideCatalog = useMemo(
    () => buildMergedGuideCatalog(store.guides),
    [store.guides]
  );

  const activeGuide = useMemo<GuideRecord | null>(() => {
    if (guideRoute.view !== 'detail') return null;
    return mergedGuideCatalog.find((g) => g.id === guideRoute.guideId) ?? null;
  }, [guideRoute, mergedGuideCatalog]);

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

  const handleSelectGuideCard = useCallback((guide: GuideRecord) => {
    if (guide.variantType === 'gender' || guide.variantType === 'janazah_deceased') {
      setPendingVariantGuide(guide);
      return;
    }
    const resolvedKey = resolveGuideVariantKey(guide, 'default');
    setGuideRoute({ view: 'detail', guideId: guide.id, variantKey: resolvedKey });
  }, []);

  const handleSelectSheetVariant = useCallback(
    (variantKey: GuideVariantKey) => {
      if (!pendingVariantGuide) return;
      const targetId = pendingVariantGuide.id;
      setPendingVariantGuide(null);
      setGuideRoute({ view: 'detail', guideId: targetId, variantKey });
    },
    [pendingVariantGuide]
  );

  const handleCloseVariantSheet = useCallback(() => {
    setPendingVariantGuide(null);
  }, []);

  const handleSwitchDetailVariant = useCallback((variantKey: GuideVariantKey) => {
    setGuideRoute((prev) =>
      prev.view === 'detail' ? { ...prev, variantKey } : prev
    );
  }, []);

  const handleBackToGuidesHub = useCallback(() => {
    setGuideRoute({ view: 'hub' });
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
          <main
            id="ibadah-panel-guides"
            role="tabpanel"
            aria-labelledby="ibadah-tab-guides"
            className="ibadah-panel"
          >
            {guideRoute.view === 'detail' && activeGuide ? (
              <GuideDetailView
                guide={activeGuide}
                selectedVariant={guideRoute.variantKey}
                prefs={store.prefs}
                onBack={handleBackToGuidesHub}
                onSelectVariant={handleSwitchDetailVariant}
                onIncreaseFont={store.increaseFontSize}
                onDecreaseFont={store.decreaseFontSize}
                onToggleUrdu={store.toggleShowUrdu}
                onToggleEnglish={store.toggleShowEnglish}
                onTogglePhonetics={store.toggleShowPhonetics}
              />
            ) : (
              <GuidesHubView
                guides={store.guides}
                onSelectGuide={handleSelectGuideCard}
              />
            )}

            {pendingVariantGuide ? (
              <VariantSelectorSheet
                guide={pendingVariantGuide}
                onSelectVariant={handleSelectSheetVariant}
                onClose={handleCloseVariantSheet}
              />
            ) : null}
          </main>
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

export const IbadahShell: React.FC<IbadahShellProps> = (props) => {
  return (
    <IbadahErrorBoundary theme={props.theme ?? 'dark'} storage={props.storage}>
      <IbadahShellContent {...props} />
    </IbadahErrorBoundary>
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

  .ibadah-icon-btn,
  .ibadah-back-btn {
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

  .ibadah-icon-btn:hover,
  .ibadah-back-btn:hover {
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
  .ibadah-back-btn:focus-visible,
  .ibadah-theme-btn:focus-visible,
  .ibadah-seg-btn:focus-visible,
  .ibadah-chip:focus-visible,
  .ibadah-cat-card:focus-visible,
  .ibadah-tool-btn:focus-visible,
  .ibadah-pref-btn:focus-visible,
  .ibadah-tasbih-tap:focus-visible,
  .ibadah-tasbih-reset:focus-visible,
  .ibadah-reset-pack-btn:focus-visible,
  .ibadah-search-clear:focus-visible,
  .ibadah-guide-card:focus-visible,
  .ibadah-variant-card:focus-visible,
  .ibadah-variant-switch-btn:focus-visible,
  .ibadah-sheet-close:focus-visible,
  .ibadah-watch-full-btn:focus-visible,
  .ibadah-dock-btn:focus-visible,
  .ibadah-dock-lang-btn:focus-visible,
  .ibadah-step-clip-btn:focus-visible {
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

  /* DuaCategoryGrid */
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

  /* DuaListView & Sticky Header */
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

  .ibadah-tool-btn,
  .ibadah-pref-btn {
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

  .ibadah-pref-btn {
    min-height: 36px;
    min-width: 36px;
    padding: 0 10px;
    font-size: 12px;
  }

  .ibadah-tool-btn:hover:not(:disabled),
  .ibadah-pref-btn:hover:not(:disabled) {
    background-color: var(--bg-elevated-hover, #1C1D20);
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-tool-btn:disabled,
  .ibadah-pref-btn:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .ibadah-tool-btn-active,
  .ibadah-pref-btn-active {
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

  /* Empty State & Legacy Placeholder */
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

  /* ============================================================================
   * Phase 3 — Ibadah Guides Hub, Variant Selector Sheet, Sticky Video Dock & Stepper
   * ============================================================================ */

  .ibadah-guides-hub {
    display: flex;
    flex-direction: column;
    gap: 24px;
    min-width: 0;
  }

  .ibadah-guide-section {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ibadah-guide-section-header {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    padding-bottom: 6px;
    border-bottom: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  }

  .ibadah-guide-section-title {
    margin: 0;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-secondary, #9A9FA6);
  }

  .ibadah-guide-section-ur {
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 15px;
    color: var(--text-secondary, #9A9FA6);
    unicode-bidi: isolate;
  }

  .ibadah-guide-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 12px;
  }

  .ibadah-guide-card {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 12px;
    min-height: 124px;
    padding: 15px;
    border-radius: 12px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    color: var(--text-primary, #E5E5E7);
    text-align: left;
    cursor: pointer;
    min-width: 0;
    transition: background-color 140ms ease, border-color 140ms ease, transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
  }

  .ibadah-guide-card:hover {
    background-color: var(--bg-elevated-hover, #1C1D20);
    border-color: var(--brand-accent, #348888);
  }

  .ibadah-guide-card:active {
    transform: scale(0.99);
  }

  .ibadah-guide-card-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    width: 100%;
  }

  .ibadah-guide-card-icon {
    color: var(--brand-accent, #348888);
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }

  .ibadah-guide-card-top-right {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .ibadah-guide-variant-tag {
    font-size: 11px;
    font-weight: 600;
    color: var(--brand-accent, #348888);
    letter-spacing: 0.01em;
    white-space: nowrap;
  }

  .ibadah-guide-chevron {
    color: var(--text-secondary, #9A9FA6);
    flex-shrink: 0;
  }

  .ibadah-guide-card-body {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    width: 100%;
  }

  .ibadah-guide-card-title-en {
    font-size: 14.5px;
    font-weight: 600;
    color: var(--text-primary, #E5E5E7);
    line-height: 1.3;
  }

  .ibadah-guide-card-title-ur {
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 15px;
    line-height: 1.8;
    color: var(--text-secondary, #9A9FA6);
    unicode-bidi: isolate;
    text-align: right;
  }

  .ibadah-guide-card-meta {
    font-size: 12px;
    color: var(--text-secondary, #9A9FA6);
    font-variant-numeric: tabular-nums;
  }

  /* VariantSelectorSheet Modal */
  .ibadah-sheet-backdrop {
    position: fixed;
    inset: 0;
    z-index: 60;
    background-color: rgba(0, 0, 0, 0.62);
    display: flex;
    align-items: flex-end;
    justify-content: center;
    padding: 16px;
    box-sizing: border-box;
  }

  .ibadah-sheet-panel {
    width: 100%;
    max-width: 520px;
    border-radius: 16px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    color: var(--text-primary, #E5E5E7);
    padding: 14px 18px 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    box-sizing: border-box;
  }

  .ibadah-sheet-handle {
    width: 36px;
    height: 4px;
    border-radius: 99px;
    background-color: var(--border-subtle, rgba(255, 255, 255, 0.16));
    margin: 0 auto;
  }

  .ibadah-sheet-header {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 12px;
  }

  .ibadah-sheet-title-wrap {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .ibadah-sheet-eyebrow {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.05em;
    color: var(--brand-accent, #348888);
  }

  .ibadah-sheet-title {
    margin: 0;
    font-size: 17px;
    font-weight: 700;
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-sheet-title-ur {
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 16px;
    color: var(--text-secondary, #9A9FA6);
    unicode-bidi: isolate;
  }

  .ibadah-sheet-close {
    min-width: 44px;
    min-height: 44px;
    border-radius: 10px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background: transparent;
    color: var(--text-secondary, #9A9FA6);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
  }

  .ibadah-sheet-close:hover {
    color: var(--text-primary, #E5E5E7);
    background-color: var(--bg-elevated-hover, #1C1D20);
  }

  .ibadah-variant-grid {
    display: grid;
    gap: 10px;
  }

  .ibadah-variant-grid-2 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .ibadah-variant-grid-4 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .ibadah-variant-card {
    min-height: 64px;
    padding: 12px 14px;
    border-radius: 12px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-surface, #0A0B0C);
    color: var(--text-primary, #E5E5E7);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    cursor: pointer;
    text-align: left;
    transition: border-color 140ms ease, background-color 140ms ease;
  }

  .ibadah-variant-card:hover {
    border-color: var(--brand-accent, #348888);
    background-color: var(--bg-elevated-hover, #1C1D20);
  }

  .ibadah-variant-card-left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
  }

  .ibadah-variant-icon {
    color: var(--brand-accent, #348888);
    display: inline-flex;
    flex-shrink: 0;
  }

  .ibadah-variant-labels {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }

  .ibadah-variant-en {
    font-size: 14px;
    font-weight: 600;
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-variant-ur {
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 15px;
    color: var(--text-secondary, #9A9FA6);
    unicode-bidi: isolate;
  }

  /* GuideDetailView */
  .ibadah-guide-detail {
    display: flex;
    flex-direction: column;
    gap: 14px;
    min-width: 0;
  }

  .ibadah-guide-topbar {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-bottom: 10px;
    border-bottom: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  }

  .ibadah-guide-topbar-main {
    display: flex;
    align-items: center;
    gap: 12px;
    min-width: 0;
  }

  .ibadah-guide-title-group {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 10px;
    flex: 1;
    min-width: 0;
    flex-wrap: wrap;
  }

  .ibadah-guide-detail-title {
    margin: 0;
    font-size: 18px;
    font-weight: 700;
    color: var(--text-primary, #E5E5E7);
    line-height: 1.3;
  }

  .ibadah-guide-detail-title-ur {
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 18px;
    color: var(--text-secondary, #9A9FA6);
    unicode-bidi: isolate;
  }

  .ibadah-guide-topbar-controls {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
  }

  .ibadah-variant-switcher {
    display: inline-flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 4px;
    padding: 3px;
    border-radius: 9px;
    background-color: var(--bg-elevated, #141416);
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  }

  .ibadah-variant-switch-btn {
    min-height: 36px;
    padding: 0 11px;
    border-radius: 6px;
    border: none;
    background: transparent;
    color: var(--text-secondary, #9A9FA6);
    font-size: 12.5px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .ibadah-variant-switch-btn-active {
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-guide-prefs {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }

  .ibadah-summary-strip {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    flex-wrap: wrap;
    padding: 10px 14px;
    border-radius: 10px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
  }

  .ibadah-summary-counts {
    display: inline-flex;
    align-items: center;
    gap: 14px;
    flex-wrap: wrap;
  }

  .ibadah-summary-item {
    font-size: 12.5px;
    color: var(--text-secondary, #9A9FA6);
    font-variant-numeric: tabular-nums;
  }

  .ibadah-summary-fard {
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-summary-num {
    color: var(--brand-accent, #348888);
    font-weight: 700;
  }

  .ibadah-summary-right {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    flex-wrap: wrap;
  }

  .ibadah-summary-scholar {
    font-size: 12px;
    color: var(--text-secondary, #9A9FA6);
  }

  .ibadah-watch-full-btn {
    min-height: 36px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid var(--brand-accent, #348888);
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
    color: var(--text-primary, #E5E5E7);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    white-space: nowrap;
  }

  .ibadah-watch-full-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  /* Quick Decision Matrix */
  .ibadah-matrix-card {
    border-radius: 12px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    overflow: hidden;
  }

  .ibadah-matrix-header {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    padding: 10px 14px;
    border-bottom: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.08));
  }

  .ibadah-matrix-col-label {
    font-size: 11.5px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    color: var(--brand-accent, #348888);
  }

  .ibadah-matrix-rows {
    display: flex;
    flex-direction: column;
  }

  .ibadah-matrix-row {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 12px;
    padding: 12px 14px;
    border-bottom: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.06));
  }

  .ibadah-matrix-row:last-child {
    border-bottom: none;
  }

  .ibadah-matrix-cell {
    display: flex;
    flex-direction: column;
    gap: 4px;
    min-width: 0;
  }

  .ibadah-matrix-en {
    font-size: 13px;
    line-height: 1.5;
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-matrix-ur {
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 15px;
    line-height: 1.85;
    color: var(--text-secondary, #9A9FA6);
    text-align: right;
    unicode-bidi: isolate;
  }

  /* StickyVideoDock */
  .ibadah-video-dock {
    position: sticky;
    top: -16px;
    z-index: 20;
    background-color: var(--bg-surface, #0A0B0C);
    padding: 8px 0 4px;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ibadah-video-frame-shell {
    border-radius: 12px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    overflow: hidden;
  }

  .ibadah-video-aspect {
    position: relative;
    width: 100%;
    aspect-ratio: 16 / 9;
    max-height: 360px;
    background-color: #050607;
  }

  .ibadah-r2-video {
    width: 100%;
    height: 100%;
    border: 0;
    display: block;
    object-fit: contain;
    background-color: #050607;
  }

  .ibadah-video-overlay {
    position: absolute;
    inset: 0;
    background-color: rgba(10, 11, 12, 0.84);
    color: #E5E5E7;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 16px;
    text-align: center;
    font-size: 13px;
  }

  .ibadah-video-error-text {
    max-width: 340px;
    line-height: 1.45;
  }

  .ibadah-video-error-actions {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    justify-content: center;
  }

  .ibadah-dock-progress-track {
    width: 100%;
    height: 3px;
    background-color: var(--border-subtle, rgba(255, 255, 255, 0.08));
    overflow: hidden;
  }

  .ibadah-dock-progress-fill {
    width: 100%;
    height: 100%;
    background-color: var(--brand-accent, #348888);
    transform-origin: left center;
    transition: transform 120ms linear;
  }

  .ibadah-dock-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 8px 12px;
    border-radius: 10px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    flex-wrap: wrap;
  }

  .ibadah-dock-status {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
  }

  .ibadah-dock-step-label {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-primary, #E5E5E7);
    white-space: nowrap;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
  }

  .ibadah-dock-replay-inline {
    min-height: 30px;
    padding: 0 9px;
    border-radius: 7px;
    border: 1px solid var(--brand-accent, #348888);
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
    color: var(--text-primary, #E5E5E7);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }

  .ibadah-dock-controls {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
    flex-wrap: wrap;
  }

  .ibadah-dock-btn {
    min-height: 34px;
    padding: 0 10px;
    border-radius: 7px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background: transparent;
    color: var(--text-primary, #E5E5E7);
    font-size: 12px;
    font-weight: 500;
    cursor: pointer;
    text-decoration: none;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    white-space: nowrap;
  }

  .ibadah-dock-btn:hover:not(:disabled) {
    border-color: var(--brand-accent, #348888);
    background-color: var(--bg-elevated-hover, #1C1D20);
  }

  .ibadah-dock-btn-accent {
    border-color: var(--brand-accent, #348888);
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
  }

  .ibadah-dock-lang-group {
    display: inline-flex;
    align-items: center;
    padding: 2px;
    border-radius: 7px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-surface, #0A0B0C);
  }

  .ibadah-dock-lang-btn {
    min-height: 30px;
    padding: 0 8px;
    border-radius: 5px;
    border: none;
    background: transparent;
    color: var(--text-secondary, #9A9FA6);
    font-size: 11.5px;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
  }

  .ibadah-dock-lang-btn-active {
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-dock-close {
    min-width: 34px;
    min-height: 34px;
    border-radius: 7px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background: transparent;
    color: var(--text-secondary, #9A9FA6);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
  }

  .ibadah-dock-close:hover {
    color: var(--text-primary, #E5E5E7);
    background-color: var(--bg-elevated-hover, #1C1D20);
  }

  @keyframes ibadah-spin-kf {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
  }

  .ibadah-spin {
    animation: ibadah-spin-kf 0.9s linear infinite;
  }

  /* GuideStepCard */
  .ibadah-steps-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ibadah-step-card {
    display: flex;
    flex-direction: column;
    gap: 14px;
    padding: 18px 20px;
    border-radius: 12px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    transition: border-color 140ms ease, background-color 140ms ease;
  }

  .ibadah-step-card-active {
    border-color: var(--brand-accent, #348888);
  }

  .ibadah-step-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
  }

  .ibadah-step-badges {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
    min-width: 0;
  }

  .ibadah-step-no {
    min-width: 28px;
    height: 28px;
    padding: 0 7px;
    border-radius: 7px;
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
    color: var(--brand-accent, #348888);
    font-size: 12.5px;
    font-weight: 700;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
  }

  .ibadah-ruling-tag {
    font-size: 11px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.04em;
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.10));
    color: var(--text-secondary, #9A9FA6);
    white-space: nowrap;
  }

  .ibadah-ruling-fard {
    border-color: var(--brand-accent, #348888);
    color: var(--brand-accent, #348888);
  }

  .ibadah-ruling-wajib {
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-clip-btn {
    position: relative;
    overflow: hidden;
    min-height: 36px;
    padding: 0 12px;
    border-radius: 8px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.12));
    background-color: var(--bg-surface, #0A0B0C);
    color: var(--text-primary, #E5E5E7);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    white-space: nowrap;
    flex-shrink: 0;
    font-variant-numeric: tabular-nums;
    transition: border-color 140ms ease, background-color 140ms ease;
  }

  .ibadah-clip-btn:hover:not(:disabled) {
    border-color: var(--brand-accent, #348888);
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
  }

  .ibadah-clip-btn-active {
    border-color: var(--brand-accent, #348888);
    background-color: var(--brand-accent-muted, rgba(52, 136, 136, 0.16));
  }

  .ibadah-clip-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
  }

  .ibadah-clip-btn-content {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }

  .ibadah-clip-btn-label {
    font-variant-numeric: tabular-nums;
  }

  .ibadah-clip-progress-track {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    height: 2px;
    background-color: var(--border-subtle, rgba(255, 255, 255, 0.08));
  }

  .ibadah-clip-progress-fill {
    display: block;
    width: 100%;
    height: 100%;
    background-color: var(--brand-accent, #348888);
    transform-origin: left center;
    transition: transform 120ms linear;
  }

  .ibadah-step-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ibadah-step-text-block {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }

  .ibadah-step-heading-en {
    margin: 0;
    font-size: 16px;
    font-weight: 600;
    color: var(--text-primary, #E5E5E7);
    line-height: 1.35;
  }

  .ibadah-step-instruction-en {
    margin: 0;
    font-size: 14px;
    line-height: 1.6;
    color: var(--text-secondary, #9A9FA6);
  }

  .ibadah-step-ur-block {
    text-align: right;
    unicode-bidi: isolate;
  }

  .ibadah-step-heading-ur {
    margin: 0;
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 18px;
    font-weight: 600;
    line-height: 1.85;
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-step-instruction-ur {
    margin: 0;
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 17px;
    line-height: 1.95;
    color: var(--text-secondary, #9A9FA6);
  }

  .ibadah-step-recitation {
    display: flex;
    flex-direction: column;
    gap: 10px;
    padding-top: 12px;
    border-top: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  }

  .ibadah-step-arabic {
    margin: 0;
    font-family: var(--font-arabic-mushaf, 'KFGQPC Uthmanic Script HAFS', 'Amiri Quran', 'Scheherazade New', serif);
    line-height: 2.15;
    letter-spacing: 0;
    text-align: right;
    color: var(--text-primary, #E5E5E7);
    unicode-bidi: isolate;
    white-space: pre-line;
  }

  .ibadah-step-phonetics {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.6;
    font-style: italic;
    color: var(--text-secondary, #9A9FA6);
  }

  .ibadah-step-translations {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .ibadah-step-trans-ur {
    margin: 0;
    font-family: var(--font-urdu, 'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', serif);
    font-size: 17px;
    line-height: 1.9;
    text-align: right;
    color: var(--text-primary, #E5E5E7);
    unicode-bidi: isolate;
  }

  .ibadah-step-trans-en {
    margin: 0;
    font-size: 13.5px;
    line-height: 1.6;
    color: var(--text-secondary, #9A9FA6);
  }

  .ibadah-guide-pending-card {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 36px 20px;
    border-radius: 12px;
    border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
    background-color: var(--bg-elevated, #141416);
    text-align: center;
  }

  .ibadah-guide-pending-title {
    margin: 0;
    font-size: 15px;
    font-weight: 600;
    color: var(--text-primary, #E5E5E7);
  }

  .ibadah-guide-pending-meta {
    margin: 0;
    font-size: 13px;
    color: var(--text-secondary, #9A9FA6);
    max-width: 440px;
    line-height: 1.5;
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

    .ibadah-cat-grid,
    .ibadah-guide-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      gap: 10px;
    }

    .ibadah-cat-card,
    .ibadah-guide-card {
      padding: 14px 12px;
      min-height: 108px;
    }

    .ibadah-dua-card,
    .ibadah-step-card {
      padding: 16px;
    }

    .ibadah-list-title-ur {
      display: none;
    }

    .ibadah-reset-pack-btn span {
      display: none;
    }

    .ibadah-dock-bar {
      padding: 6px 8px;
      gap: 6px;
    }

    .ibadah-dock-step-label {
      font-size: 12px;
      flex-shrink: 0;
    }

    .ibadah-dock-scholar {
      display: none;
    }

    .ibadah-dock-btn {
      padding: 0 8px;
      font-size: 11.5px;
    }

    .ibadah-dock-lang-btn {
      padding: 0 7px;
      font-size: 11px;
    }
  }
`;

export default IbadahShell;
