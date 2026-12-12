/**
 * Taffarus Tadabbur — Feature #4: Islamic Names Shell (`NamesShell.tsx`)
 *
 * Phase 2 Scope:
 *  - Compact header: Title + `EN | اردو` display toggle + `Shortlist` badge button with live saved count
 *  - Top 3-tab segmented switcher: `Browse` | `A–Z / ا–ی` | `Ahkam & Aqiqah`
 *    (Phase 3 clean mount placeholders for Tabs 2 & 3)
 *  - Full `Browse` discovery experience: `NamesSearchBar`, `TierDiscoverySection`, `NamesResultsList`
 *  - `NameDetailSheet` & `ShortlistSheet` drawers
 *
 * Design tokens strictly inherit Taffarus CSS custom properties (`--bg-surface`, `--bg-elevated`,
 * `--text-primary`, `--text-secondary`, `--brand-accent`, `--border-subtle`).
 */

import React, { useState } from 'react';
import { BookOpen, Bookmark, Compass, ListOrdered } from 'lucide-react';
import type { AlphabetScript } from '../constants/alphabets';
import {
  useNamesStore,
  type NamesFilterState,
  type UseNamesStoreOptions,
} from '../state/useNamesStore';
import type {
  NameEntry,
  NamesLang,
  NamesShellTab,
} from '../types/names.types';
import { AhkamAqiqahView } from './ahkam/AhkamAqiqahView';
import { AlphabetDirectoryView } from './alphabet/AlphabetDirectoryView';
import { NamesResultsList } from './browse/NamesResultsList';
import { NamesSearchBar } from './browse/NamesSearchBar';
import { TierDiscoverySection } from './browse/TierDiscoverySection';
import { NameDetailSheet } from './detail/NameDetailSheet';
import { ShortlistSheet } from './shortlist/ShortlistSheet';
import { NamesErrorBoundary } from './NamesErrorBoundary';

export interface NamesShellProps extends UseNamesStoreOptions {
  initialTab?: NamesShellTab;
  initialLang?: NamesLang;
  /** Optional initial selected entry (useful for deep links & SSR testing). */
  initialSelectedEntry?: NameEntry | null;
  /** Optional initial shortlist drawer visibility (useful for deep links & SSR testing). */
  initialShortlistOpen?: boolean;
  /** Optional initial filter overrides (useful for deep links & deterministic testing). */
  initialFilters?: Partial<NamesFilterState>;
  /** Optional Alphabet tab initial script & letter overrides. */
  initialAlphabetScript?: AlphabetScript;
  initialAlphabetLetter?: string;
  /** Optional R2 base URL override for Ahkam & Aqiqah native `<video>` streams. */
  r2BaseUrl?: string;
  /** Optional initial active R2 video ID inside Ahkam & Aqiqah tab. */
  initialActiveVideoId?: string | null;
  /** Optional callback fired whenever the active top-level tab changes. */
  onTabChange?: (tab: NamesShellTab) => void;
  /** Optional callback fired after NamesErrorBoundary resets cache (preserving shortlist). */
  onCacheReset?: (clearedStores: string[]) => void;
}

const SHELL_TABS: ReadonlyArray<{
  id: NamesShellTab;
  labelEn: string;
  labelUr: string;
  Icon: React.FC<{ size?: number; 'aria-hidden'?: boolean }>;
}> = [
  { id: 'browse', labelEn: 'Browse', labelUr: 'تلاش و درجات', Icon: Compass },
  { id: 'alphabet', labelEn: 'A–Z / ا–ی', labelUr: 'حروفِ تہجی', Icon: ListOrdered },
  { id: 'ahkam', labelEn: 'Ahkam & Aqiqah', labelUr: 'احکام و عقیقہ', Icon: BookOpen },
];

export const NamesShellInner: React.FC<NamesShellProps> = ({
  initialTab = 'browse',
  initialLang = 'en',
  initialSelectedEntry = null,
  initialShortlistOpen = false,
  initialAlphabetScript = 'en',
  initialAlphabetLetter,
  r2BaseUrl,
  initialActiveVideoId = null,
  onTabChange,
  onCacheReset: _onCacheReset,
  ...storeOptions
}) => {
  const [activeTab, setActiveTab] = useState<NamesShellTab>(initialTab);
  const [lang, setLang] = useState<NamesLang>(initialLang);
  const [selectedEntry, setSelectedEntry] = useState<NameEntry | null>(initialSelectedEntry);
  const [shortlistOpen, setShortlistOpen] = useState<boolean>(initialShortlistOpen);

  const store = useNamesStore({ ...storeOptions, r2BaseUrl });
  const isUrdu = lang === 'ur';

  const switchTab = (nextTab: NamesShellTab) => {
    setActiveTab(nextTab);
    onTabChange?.(nextTab);
  };

  return (
    <div className="nm-shell" data-testid="names-shell" data-lang={lang} data-tab={activeTab}>
      <style>{NAMES_SHELL_STYLES}</style>

      {/* Compact Top Header: Title + EN|اردو Toggle + Shortlist Vault Button */}
      <header className="nm-header">
        <h1 className="nm-header-title" dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
          {isUrdu ? 'اسلامی نام' : 'Islamic Names'}
        </h1>

        <div className="nm-header-actions">
          <div
            className="nm-lang-toggle"
            role="group"
            aria-label="Display language"
            data-testid="names-lang-toggle"
          >
            <button
              type="button"
              className={`nm-lang-btn ${lang === 'en' ? 'is-active' : ''}`}
              aria-pressed={lang === 'en'}
              onClick={() => setLang('en')}
              data-testid="names-lang-en"
            >
              EN
            </button>
            <button
              type="button"
              className={`nm-lang-btn nm-lang-ur ${lang === 'ur' ? 'is-active' : ''}`}
              aria-pressed={lang === 'ur'}
              onClick={() => setLang('ur')}
              dir="rtl"
              lang="ur"
              data-testid="names-lang-ur"
            >
              اردو
            </button>
          </div>

          <button
            type="button"
            className={`nm-shortlist-trigger ${store.shortlistTotalCount > 0 ? 'has-saved' : ''}`}
            onClick={() => setShortlistOpen(true)}
            aria-label={`Open shortlist (${store.shortlistTotalCount} saved)`}
            data-testid="names-shortlist-btn"
          >
            <Bookmark
              size={16}
              fill={store.shortlistTotalCount > 0 ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
            <span className="nm-shortlist-label">Shortlist</span>
            <span className="nm-shortlist-count" data-testid="names-shortlist-count">
              {store.shortlistTotalCount}
            </span>
          </button>
        </div>
      </header>

      {/* Top 3-Tab Segmented Switcher: Browse | A–Z / ا–ی | Ahkam & Aqiqah */}
      <nav
        className="nm-nav-tabs"
        role="tablist"
        aria-label="Islamic Names sections"
        data-testid="names-nav-tabs"
      >
        {SHELL_TABS.map(({ id, labelEn, labelUr, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`nm-nav-tab ${isActive ? 'is-active' : ''}`}
              onClick={() => switchTab(id)}
              data-testid={`names-tab-${id}`}
            >
              <Icon size={15} aria-hidden={true} />
              <span dir={isUrdu && id !== 'alphabet' ? 'rtl' : 'ltr'} lang={isUrdu ? 'ur' : 'en'}>
                {id === 'alphabet' ? labelEn : isUrdu ? labelUr : labelEn}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Explicit Degraded / Offline Notice with Retry */}
      {store.isDegraded && (
        <div
          role="status"
          data-testid="names-degraded-banner"
          style={{
            margin: '10px 16px 0',
            padding: '10px 14px',
            borderRadius: 10,
            border: '1px solid rgba(245, 158, 11, 0.35)',
            backgroundColor: 'rgba(245, 158, 11, 0.12)',
            color: '#FDE68A',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
            fontSize: 12.5,
          }}
        >
          <span>
            {store.degradedMessage} — Showing {store.coreEntries.length.toLocaleString()} cached{' '}
            {store.corePackSource === 'r2_synced' ? 'R2 core' : 'offline preview'} names.
          </span>
          <button
            type="button"
            data-testid="names-degraded-retry"
            onClick={store.retrySync}
            style={{
              height: 30,
              padding: '0 12px',
              borderRadius: 7,
              border: '1px solid rgba(253, 230, 138, 0.45)',
              backgroundColor: 'transparent',
              color: 'inherit',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Retry
          </button>
        </div>
      )}

      {/* Main Active Workspace */}
      <main className="nm-body">
        {activeTab === 'browse' && (
          <div className="nm-browse-pane" data-testid="names-browse-pane">
            <NamesSearchBar
              query={store.filters.query}
              gender={store.filters.gender}
              lang={lang}
              onQueryChange={store.setQuery}
              onGenderChange={store.setGender}
              onClearQuery={() => store.setQuery('')}
            />

            {store.isFiltering ? (
              <NamesResultsList
                entries={store.results}
                filters={store.filters}
                lang={lang}
                isOfflineScoped={store.isOfflineScoped}
                isRemoteLoading={store.isRemoteLoading}
                isLoadingMore={store.isLoadingMore}
                hasMore={store.hasMore}
                isShortlisted={store.isShortlisted}
                onSelectEntry={(entry) => setSelectedEntry(entry)}
                onToggleShortlist={(entry) => void store.toggleShortlist(entry)}
                onClearFilter={store.clearFilter}
                onClearAllFilters={store.clearAllFilters}
                onLoadMore={() => void store.loadMore()}
              />
            ) : (
              <TierDiscoverySection
                lang={lang}
                totalLibraryCount={store.coreEntries.length}
                countForTier={store.countForTier}
                onSelectTier={(tier) => store.setTier(tier)}
                onJumpToAlphabet={() => switchTab('alphabet')}
                onSelectRole={(role) => store.setRoleTag(role)}
                onSelectOrigin={(origin) => store.setOrigin(origin)}
                onToggleQuranic={store.toggleQuranic}
                onToggleDarulIftaVerified={store.toggleDarulIftaVerified}
                onToggleShortNames={store.toggleShortNames}
                onToggleCompoundPrefix={store.toggleCompoundPrefix}
              />
            )}
          </div>
        )}

        {activeTab === 'alphabet' && (
          <AlphabetDirectoryView
            coreEntries={store.coreEntries}
            service={store.service}
            lang={lang}
            isOnline={store.isOnline}
            isOfflineScoped={store.isOfflineScoped}
            isShortlisted={store.isShortlisted}
            onSelectEntry={(entry) => setSelectedEntry(entry)}
            onToggleShortlist={(entry) => void store.toggleShortlist(entry)}
            initialScript={initialAlphabetScript}
            initialLetter={initialAlphabetLetter}
          />
        )}

        {activeTab === 'ahkam' && (
          <AhkamAqiqahView
            lang={lang}
            isOnline={store.isOnline}
            r2BaseUrl={r2BaseUrl}
            initialActiveVideoId={initialActiveVideoId}
          />
        )}
      </main>

      {/* Name Detail Bottom Sheet */}
      <NameDetailSheet
        entry={selectedEntry}
        isShortlisted={selectedEntry ? store.isShortlisted(selectedEntry.id) : false}
        onClose={() => setSelectedEntry(null)}
        onToggleShortlist={(entry) => void store.toggleShortlist(entry)}
      />

      {/* Expecting-Parents Shortlist Drawer */}
      <ShortlistSheet
        isOpen={shortlistOpen}
        boyEntries={store.shortlistBoyEntries}
        girlEntries={store.shortlistGirlEntries}
        lang={lang}
        onClose={() => setShortlistOpen(false)}
        onSelectEntry={(entry) => {
          setShortlistOpen(false);
          setSelectedEntry(entry);
        }}
        onRemoveEntry={(entry) => void store.toggleShortlist(entry)}
      />
    </div>
  );
};

export const NamesShell: React.FC<NamesShellProps> = (props) => (
  <NamesErrorBoundary storage={props.storage} onResetComplete={props.onCacheReset}>
    <NamesShellInner {...props} />
  </NamesErrorBoundary>
);

const NAMES_SHELL_STYLES = `
.nm-shell {
  --nm-bg: var(--bg-surface, #0D0E0E);
  --nm-elevated: var(--bg-elevated, #141515);
  --nm-text: var(--text-primary, #F4F4F5);
  --nm-muted: var(--text-secondary, #9A9EA4);
  --nm-accent: var(--brand-accent, #14B8A6);
  --nm-border: var(--border-subtle, rgba(255, 255, 255, 0.08));
  background: var(--nm-bg);
  color: var(--nm-text);
  min-height: 100%;
  display: flex;
  flex-direction: column;
  font-family: inherit;
  -webkit-font-smoothing: antialiased;
}

.nm-shell *,
.nm-shell *::before,
.nm-shell *::after {
  box-sizing: border-box;
}

.nm-shell [dir="rtl"] {
  unicode-bidi: isolate;
  line-height: 1.75;
}

.nm-shell [dir="ltr"] {
  unicode-bidi: isolate;
}

.nm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 10px;
  border-bottom: 1px solid var(--nm-border);
  max-width: 960px;
  width: 100%;
  margin: 0 auto;
}

.nm-header-title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
  letter-spacing: -0.015em;
  white-space: nowrap;
}

.nm-header-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
}

.nm-lang-toggle {
  display: inline-flex;
  align-items: center;
  background: var(--nm-elevated);
  border: 1px solid var(--nm-border);
  border-radius: 8px;
  padding: 2px;
}

.nm-lang-btn {
  background: transparent;
  color: var(--nm-muted);
  border: none;
  border-radius: 6px;
  padding: 6px 10px;
  min-height: 36px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: color 150ms ease, background 150ms ease;
}

.nm-lang-btn.is-active {
  color: var(--nm-text);
  background: rgba(255, 255, 255, 0.08);
  box-shadow: inset 0 -2px 0 var(--nm-accent);
}

.nm-shortlist-trigger {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 0 12px;
  border-radius: 8px;
  border: 1px solid var(--nm-border);
  background: var(--nm-elevated);
  color: var(--nm-text);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 150ms ease, color 150ms ease;
}

.nm-shortlist-trigger.has-saved {
  border-color: rgba(20, 184, 166, 0.45);
}

.nm-shortlist-trigger.has-saved svg {
  color: var(--nm-accent);
}

.nm-shortlist-count {
  font-variant-numeric: tabular-nums;
  color: var(--nm-muted);
  font-size: 12px;
  font-weight: 600;
}

.nm-nav-tabs {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 4px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--nm-border);
  max-width: 960px;
  width: 100%;
  margin: 0 auto;
}

.nm-nav-tab {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 42px;
  padding: 8px 10px;
  border: none;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--nm-muted);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: color 150ms ease, border-color 150ms ease;
}

.nm-nav-tab.is-active {
  color: var(--nm-text);
  border-bottom-color: var(--nm-accent);
  font-weight: 600;
}

.nm-body {
  flex: 1;
  width: 100%;
  max-width: 960px;
  margin: 0 auto;
  padding: 0 16px 32px;
}

.nm-search-sticky {
  position: sticky;
  top: 0;
  z-index: 15;
  background: var(--nm-bg);
  padding: 12px 0 10px;
  border-bottom: 1px solid var(--nm-border);
}

.nm-search-input-wrap {
  display: flex;
  align-items: center;
  gap: 8px;
  background: var(--nm-elevated);
  border: 1px solid var(--nm-border);
  border-radius: 10px;
  padding: 0 8px 0 12px;
  min-height: 46px;
}

.nm-search-input-wrap:focus-within {
  border-color: var(--nm-accent);
}

.nm-search-icon {
  color: var(--nm-muted);
  flex-shrink: 0;
}

.nm-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--nm-text);
  font-size: 15px;
  line-height: 1.4;
  outline: none;
  padding: 10px 0;
}

.nm-search-input::placeholder {
  color: var(--nm-muted);
}

.nm-search-clear-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 40px;
  min-width: 44px;
  padding: 0 8px;
  border: none;
  background: transparent;
  color: var(--nm-muted);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.nm-search-clear-btn:hover {
  color: var(--nm-text);
}

.nm-gender-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
  margin-top: 8px;
  padding: 3px;
  background: var(--nm-elevated);
  border: 1px solid var(--nm-border);
  border-radius: 9px;
}

.nm-gender-pill {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-height: 38px;
  padding: 6px 8px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--nm-muted);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition: color 150ms ease, background 150ms ease, border-color 150ms ease;
}

.nm-gender-pill.is-active {
  color: var(--nm-text);
  background: var(--nm-bg);
  border-color: var(--nm-accent);
  font-weight: 600;
}

.nm-gender-ur {
  font-size: 12px;
  color: var(--nm-muted);
}

.nm-discovery-stack {
  display: flex;
  flex-direction: column;
  gap: 28px;
  padding-top: 20px;
}

.nm-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.nm-section-heading {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--nm-muted);
  letter-spacing: 0.01em;
}

.nm-tier-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--nm-border);
  border-radius: 12px;
  background: var(--nm-elevated);
  overflow: hidden;
}

.nm-tier-row {
  display: flex;
  align-items: center;
  gap: 14px;
  width: 100%;
  min-height: 64px;
  padding: 14px 16px;
  border: none;
  border-bottom: 1px solid var(--nm-border);
  background: transparent;
  color: var(--nm-text);
  text-align: left;
  cursor: pointer;
  transition: background 150ms ease;
}

.nm-tier-row:last-child {
  border-bottom: none;
}

.nm-tier-row:hover {
  background: rgba(255, 255, 255, 0.03);
}

.nm-tier-index {
  font-size: 12px;
  font-weight: 600;
  color: var(--nm-accent);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
  width: 22px;
}

.nm-tier-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.nm-tier-title {
  display: flex;
  align-items: baseline;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 15px;
  font-weight: 600;
  color: var(--nm-text);
}

.nm-tier-honorific {
  font-size: 13px;
  font-weight: 400;
  color: var(--nm-muted);
}

.nm-tier-subtitle {
  font-size: 13px;
  color: var(--nm-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nm-tier-trailing {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--nm-muted);
  flex-shrink: 0;
}

.nm-tier-count {
  font-size: 12px;
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.nm-chip-wrap {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.nm-chip-rail {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
  padding-bottom: 4px;
  scrollbar-width: none;
}

.nm-chip-rail::-webkit-scrollbar {
  display: none;
}

.nm-filter-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 40px;
  padding: 8px 14px;
  border-radius: 9px;
  border: 1px solid var(--nm-border);
  background: var(--nm-elevated);
  color: var(--nm-text);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition: border-color 150ms ease, color 150ms ease;
}

.nm-filter-chip:hover {
  border-color: var(--nm-accent);
}

.nm-chip-ur {
  color: var(--nm-muted);
  font-size: 12px;
}

.nm-results-container {
  padding-top: 12px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.nm-active-chips-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.nm-active-chips-list {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.nm-active-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 34px;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid var(--nm-accent);
  background: var(--nm-elevated);
  color: var(--nm-text);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.nm-clear-all-btn {
  border: none;
  background: transparent;
  color: var(--nm-muted);
  font-size: 12px;
  font-weight: 600;
  min-height: 34px;
  padding: 4px 8px;
  cursor: pointer;
  white-space: nowrap;
}

.nm-clear-all-btn:hover {
  color: var(--nm-text);
}

.nm-results-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
  color: var(--nm-muted);
}

.nm-results-count {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}

.nm-offline-scope-note {
  font-size: 12px;
  color: var(--nm-muted);
}

.nm-rows-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--nm-border);
  border-radius: 12px;
  background: var(--nm-elevated);
  overflow: hidden;
}

.nm-row-card {
  display: flex;
  align-items: stretch;
  min-height: 68px;
  border-bottom: 1px solid var(--nm-border);
}

.nm-rows-list > [role="listitem"]:last-child .nm-row-card {
  border-bottom: none;
}

.nm-row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 8px 12px 16px;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.nm-row-main:hover {
  background: rgba(255, 255, 255, 0.025);
}

.nm-row-left {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.nm-row-title-line {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.nm-row-english {
  font-size: 15px;
  font-weight: 600;
  color: var(--nm-text);
}

.nm-row-phonetic {
  font-size: 12px;
  color: var(--nm-muted);
}

.nm-row-meaning {
  margin: 0;
  font-size: 13px;
  color: var(--nm-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.nm-row-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px;
  font-size: 12px;
  color: var(--nm-muted);
}

.nm-meta-gender {
  color: var(--nm-text);
  font-weight: 500;
}

.nm-meta-sep {
  opacity: 0.45;
}

.nm-meta-verified {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  color: var(--nm-accent);
  font-weight: 500;
}

.nm-row-right {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: center;
  flex-shrink: 0;
  gap: 1px;
}

.nm-row-arabic {
  font-size: 19px;
  font-weight: 500;
  color: var(--nm-text);
}

.nm-row-urdu {
  font-size: 12px;
  color: var(--nm-muted);
}

.nm-row-save-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 48px;
  min-height: 48px;
  padding: 0 12px;
  border: none;
  border-left: 1px solid var(--nm-border);
  background: transparent;
  color: var(--nm-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: color 150ms ease, background 150ms ease;
}

.nm-row-save-btn:hover {
  color: var(--nm-text);
  background: rgba(255, 255, 255, 0.03);
}

.nm-row-save-btn.is-saved {
  color: var(--nm-accent);
}

.nm-empty-state,
.nm-phase-stub {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  padding: 40px 20px;
  border: 1px solid var(--nm-border);
  border-radius: 12px;
  background: var(--nm-elevated);
  margin-top: 16px;
}

.nm-empty-title,
.nm-stub-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
  color: var(--nm-text);
}

.nm-empty-desc,
.nm-stub-copy {
  margin: 0;
  font-size: 13px;
  color: var(--nm-muted);
  max-width: 40ch;
}

.nm-secondary-btn {
  min-height: 40px;
  padding: 8px 16px;
  border-radius: 8px;
  border: 1px solid var(--nm-border);
  background: var(--nm-bg);
  color: var(--nm-text);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.nm-secondary-btn:hover {
  border-color: var(--nm-accent);
}

.nm-load-more-wrap {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 12px 0;
}

.nm-load-more-sentinel {
  width: 1px;
  height: 1px;
}

/* Slide-up Bottom Sheet & Shortlist Drawer */
.nm-sheet-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(0, 0, 0, 0.62);
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

@media (min-width: 680px) {
  .nm-sheet-backdrop {
    align-items: center;
    padding: 24px;
  }
}

.nm-sheet {
  width: 100%;
  max-width: 560px;
  max-height: 88vh;
  background: var(--nm-bg);
  color: var(--nm-text);
  border: 1px solid var(--nm-border);
  border-radius: 20px 20px 0 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

@media (min-width: 680px) {
  .nm-sheet {
    border-radius: 16px;
  }
}

.nm-sheet-handle {
  width: 40px;
  height: 4px;
  border-radius: 999px;
  background: var(--nm-border);
  margin: 10px auto 2px;
}

.nm-sheet-topbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 6px 16px 12px;
  border-bottom: 1px solid var(--nm-border);
}

.nm-sheet-eyebrow,
.nm-shortlist-heading {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--nm-text);
}

.nm-icon-close-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--nm-muted);
  cursor: pointer;
}

.nm-icon-close-btn:hover {
  color: var(--nm-text);
  background: var(--nm-elevated);
}

.nm-sheet-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 20px 18px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.nm-detail-header {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 4px;
}

.nm-detail-scripts {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 2px;
  margin-bottom: 6px;
}

.nm-detail-arabic {
  font-size: 34px;
  font-weight: 500;
  color: var(--nm-text);
}

.nm-detail-urdu {
  font-size: 19px;
  color: var(--nm-muted);
}

.nm-detail-english {
  margin: 0;
  font-size: 22px;
  font-weight: 600;
  letter-spacing: -0.02em;
}

.nm-detail-phonetic {
  margin: 0;
  font-size: 14px;
  color: var(--nm-muted);
}

.nm-detail-meta-row {
  display: flex;
  align-items: center;
  justify-content: center;
  flex-wrap: wrap;
  gap: 6px;
  font-size: 12px;
  color: var(--nm-muted);
  padding: 10px 12px;
  border-top: 1px solid var(--nm-border);
  border-bottom: 1px solid var(--nm-border);
}

.nm-detail-quranic {
  color: var(--nm-text);
  font-weight: 500;
}

.nm-detail-verified-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--nm-accent);
  font-weight: 600;
  text-decoration: none;
}

.nm-detail-verified-link:hover {
  text-decoration: underline;
}

.nm-detail-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.nm-detail-label {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--nm-muted);
}

.nm-detail-meaning-en,
.nm-detail-history-en {
  margin: 0;
  font-size: 15px;
  line-height: 1.55;
  color: var(--nm-text);
}

.nm-detail-meaning-ur,
.nm-detail-history-ur {
  margin: 0;
  font-size: 16px;
  color: var(--nm-text);
  text-align: right;
}

.nm-detail-citation {
  margin: 2px 0 0;
  font-size: 12px;
  color: var(--nm-muted);
}

.nm-sheet-footer {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 14px 16px;
  border-top: 1px solid var(--nm-border);
  background: var(--nm-elevated);
}

.nm-action-btn {
  flex: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 14px;
  border-radius: 10px;
  border: 1px solid var(--nm-border);
  background: var(--nm-bg);
  color: var(--nm-text);
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 150ms ease, color 150ms ease;
}

.nm-action-btn:hover:not(:disabled) {
  border-color: var(--nm-accent);
}

.nm-action-btn.is-saved {
  border-color: var(--nm-accent);
  color: var(--nm-accent);
}

.nm-action-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.nm-shortlist-tabs {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  padding: 10px 16px;
  border-bottom: 1px solid var(--nm-border);
}

.nm-shortlist-tab {
  min-height: 40px;
  border-radius: 8px;
  border: 1px solid var(--nm-border);
  background: var(--nm-elevated);
  color: var(--nm-muted);
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
}

.nm-shortlist-tab.is-active {
  color: var(--nm-text);
  border-color: var(--nm-accent);
  font-weight: 600;
}

.nm-shortlist-items {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--nm-border);
  border-radius: 12px;
  background: var(--nm-elevated);
  overflow: hidden;
}

.nm-shortlist-row {
  display: flex;
  align-items: stretch;
  min-height: 60px;
  border-bottom: 1px solid var(--nm-border);
}

.nm-shortlist-row:last-child {
  border-bottom: none;
}

.nm-shortlist-row-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border: none;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}

.nm-shortlist-row-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.nm-shortlist-remove-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  border: none;
  border-left: 1px solid var(--nm-border);
  background: transparent;
  color: var(--nm-muted);
  cursor: pointer;
}

.nm-shortlist-remove-btn:hover {
  color: var(--nm-text);
}

/* ==========================================================================
 * Phase 3: Dual-Script Alphabet Jump Rail & 60fps Virtualized Directory
 * ========================================================================== */

.nm-alphabet-view {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.nm-alpha-sticky-header {
  position: sticky;
  top: 0;
  z-index: 15;
  background: var(--nm-bg);
  padding: 12px 0 10px;
  border-bottom: 1px solid var(--nm-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.nm-alpha-rail-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.nm-script-switcher {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
  padding: 3px;
  background: var(--nm-elevated);
  border: 1px solid var(--nm-border);
  border-radius: 9px;
}

.nm-script-pill {
  min-height: 38px;
  border-radius: 7px;
  border: 1px solid transparent;
  background: transparent;
  color: var(--nm-muted);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: color 150ms ease, background 150ms ease, border-color 150ms ease;
}

.nm-script-pill.is-active {
  color: var(--nm-text);
  background: var(--nm-bg);
  border-color: var(--nm-accent);
}

.nm-letter-rail {
  display: flex;
  align-items: center;
  gap: 6px;
  overflow-x: auto;
  padding: 2px 0;
  scrollbar-width: none;
}

.nm-letter-rail::-webkit-scrollbar {
  display: none;
}

.nm-letter-chip {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 40px;
  min-height: 40px;
  padding: 0 8px;
  border-radius: 9px;
  border: 1px solid var(--nm-border);
  background: var(--nm-elevated);
  color: var(--nm-text);
  font-size: 14px;
  font-weight: 600;
  flex-shrink: 0;
  cursor: pointer;
  transition: border-color 150ms ease, color 150ms ease, background 150ms ease;
}

.nm-letter-chip.is-ur {
  font-size: 16px;
}

.nm-letter-chip:hover {
  border-color: var(--nm-accent);
}

.nm-letter-chip.is-active {
  border-color: var(--nm-accent);
  color: var(--nm-accent);
  background: var(--nm-bg);
}

.nm-alpha-origin-rail {
  padding-top: 2px;
}

.nm-origin-mini-chip {
  min-height: 34px;
  padding: 4px 12px;
  border-radius: 7px;
  border: 1px solid var(--nm-border);
  background: var(--nm-elevated);
  color: var(--nm-muted);
  font-size: 12px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
}

.nm-origin-mini-chip.is-active {
  color: var(--nm-text);
  border-color: var(--nm-accent);
}

.nm-alpha-count-bar {
  padding-top: 2px;
}

.nm-virtual-viewport {
  position: relative;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  border: 1px solid var(--nm-border);
  border-radius: 12px;
  background: var(--nm-elevated);
}

.nm-virtual-spacer {
  position: relative;
  width: 100%;
}

.nm-virtual-window {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  will-change: transform;
}

.nm-virtual-row-slot {
  overflow: hidden;
}

.nm-virtual-row-slot .nm-row-card {
  height: 100%;
  min-height: 100%;
}

.nm-virtual-footer {
  display: flex;
  justify-content: center;
  padding: 12px;
  border-top: 1px solid var(--nm-border);
}

/* ==========================================================================
 * Phase 3: Ahkam & Aqiqah 4-Card Hub & Native Cloudflare R2 Video Drawer
 * ========================================================================== */

.nm-ahkam-view {
  padding-top: 18px;
}

.nm-ahkam-list {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.nm-ahkam-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 18px 18px 16px;
  border: 1px solid var(--nm-border);
  border-radius: 12px;
  background: var(--nm-elevated);
}

.nm-ahkam-card-head {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.nm-ahkam-card-titles {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.nm-ahkam-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  color: var(--nm-text);
  letter-spacing: -0.01em;
}

.nm-ahkam-subtitle {
  margin: 0;
  font-size: 12px;
  color: var(--nm-muted);
}

.nm-ahkam-summary {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--nm-text);
}

.nm-ahkam-bullets {
  margin: 0;
  padding-inline-start: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  line-height: 1.6;
  color: var(--nm-muted);
}

.nm-ahkam-bullet-item {
  color: var(--nm-text);
}

.nm-ahkam-citation-row {
  padding-top: 6px;
  border-top: 1px solid var(--nm-border);
}

.nm-ahkam-citation-link {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--nm-muted);
  text-decoration: none;
}

.nm-ahkam-citation-link:hover {
  color: var(--nm-accent);
  text-decoration: underline;
}

.nm-r2-drawer {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.nm-r2-pills-row {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.nm-r2-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  min-height: 40px;
  padding: 6px 12px;
  border-radius: 8px;
  border: 1px solid var(--nm-border);
  background: var(--nm-bg);
  color: var(--nm-text);
  font-size: 12px;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 150ms ease, color 150ms ease;
}

.nm-r2-pill:hover:not(:disabled) {
  border-color: var(--nm-accent);
}

.nm-r2-pill.is-active {
  border-color: var(--nm-accent);
  color: var(--nm-accent);
}

.nm-r2-pill.is-offline {
  color: var(--nm-muted);
  opacity: 0.7;
  cursor: not-allowed;
}

.nm-r2-drawer-panel {
  border: 1px solid var(--nm-border);
  border-radius: 10px;
  background: var(--nm-bg);
  overflow: hidden;
}

.nm-r2-drawer-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--nm-border);
}

.nm-r2-drawer-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.nm-r2-drawer-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--nm-text);
}

.nm-r2-drawer-scholar {
  font-size: 12px;
  color: var(--nm-muted);
  font-variant-numeric: tabular-nums;
}

.nm-r2-close-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  min-height: 36px;
  min-width: 44px;
  padding: 0 8px;
  border: 1px solid var(--nm-border);
  border-radius: 7px;
  background: var(--nm-elevated);
  color: var(--nm-text);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
}

.nm-r2-video-frame {
  width: 100%;
  background: #000000;
  display: flex;
  align-items: center;
  justify-content: center;
}

.nm-r2-video {
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: 240px;
  display: block;
  background: #000000;
}

@media (min-width: 680px) {
  .nm-r2-video {
    max-height: 360px;
  }
}
`;
