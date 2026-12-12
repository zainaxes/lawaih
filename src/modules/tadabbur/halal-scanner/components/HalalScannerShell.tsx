/**
 * Taffarus Tadabbur — Feature #3: Halal Scanner & Boycott Check Shell (Phase 3 Wired)
 *
 * 4-Tab Navigation: `Scan` | `E-Codes` | `Brands` | `Fiqh Guide`
 * Header Language Toggle: `EN | اردو` shared cleanly across all 4 tabs.
 * Zero passive network calls on offline directories (`E-Codes`, `Brands`, `Fiqh Guide`).
 */

import React, { useEffect, useState } from 'react';
import { BookOpen, Building2, ListFilter, ScanBarcode } from 'lucide-react';
import { useIngredientOcr } from '../camera/useIngredientOcr';
import { GOLDEN_SCANNER_SEED_PACK } from '../data/goldenSeedPack';
import type { OpenFoodFactsClientOptions } from '../services/openFoodFactsClient';
import { loadScannerPackOfflineFirst } from '../services/scannerPackSync';
import { useScanFlow } from '../state/useScanFlow';
import type { ScannerStorageAdapter } from '../storage/scannerDb';
import type {
  ScannerLang,
  ScannerMode,
  ScannerPackV1,
  ScannerShellTab,
} from '../types/scanner.types';
import { BoycottBrandSearchView } from './boycott/BoycottBrandSearchView';
import { ECodesDirectoryView } from './ecodes/ECodesDirectoryView';
import { FiqhHalalGuideView } from './fiqh/FiqhHalalGuideView';
import { DualResultSheet } from './scan/DualResultSheet';
import { ManualEntryModal } from './scan/ManualEntryModal';
import { ScanHistorySheet } from './scan/ScanHistorySheet';
import { ScanViewfinder } from './scan/ScanViewfinder';
import { ScannerErrorBoundary } from './ScannerErrorBoundary';

export interface HalalScannerShellProps {
  initialTab?: ScannerShellTab;
  initialMode?: ScannerMode;
  initialLang?: ScannerLang;
  storage?: ScannerStorageAdapter;
  pack?: ScannerPackV1;
  offOptions?: OpenFoodFactsClientOptions;
  /** Optional deterministic online override for video drawer testing. */
  isOnline?: boolean;
}

const SHELL_TABS: ReadonlyArray<{
  id: ScannerShellTab;
  labelEn: string;
  labelUr: string;
  Icon: React.FC<{ size?: number; 'aria-hidden'?: boolean }>;
}> = [
  { id: 'scan', labelEn: 'Scan', labelUr: 'اسکین', Icon: ScanBarcode },
  { id: 'ecodes', labelEn: 'E-Codes', labelUr: 'ای کوڈز', Icon: ListFilter },
  { id: 'brands', labelEn: 'Brands', labelUr: 'برانڈز', Icon: Building2 },
  { id: 'fiqh_guide', labelEn: 'Fiqh Guide', labelUr: 'فقہی رہنمائی', Icon: BookOpen },
];

export const HalalScannerShellInner: React.FC<HalalScannerShellProps> = ({
  initialTab = 'scan',
  initialMode = 'halal',
  initialLang = 'en',
  storage,
  pack: packProp,
  offOptions,
  isOnline,
}) => {
  const [activeTab, setActiveTab] = useState<ScannerShellTab>(initialTab);
  const [resultMode, setResultMode] = useState<ScannerMode>(initialMode);
  const [lang, setLang] = useState<ScannerLang>(initialLang);
  const [activePack, setActivePack] = useState<ScannerPackV1>(
    packProp ?? GOLDEN_SCANNER_SEED_PACK
  );

  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualInitialTab, setManualInitialTab] = useState<'barcode' | 'ingredients'>('barcode');
  const [historyOpen, setHistoryOpen] = useState(false);

  // Hydrate offline-first pack from IndexedDB if not explicitly injected (zero network calls)
  useEffect(() => {
    if (packProp) {
      setActivePack(packProp);
      return;
    }
    let mounted = true;
    void loadScannerPackOfflineFirst(storage).then((boot) => {
      if (mounted) setActivePack(boot.pack);
    });
    return () => {
      mounted = false;
    };
  }, [packProp, storage]);

  const scanFlow = useScanFlow({
    pack: activePack,
    storage,
    offOptions,
  });

  const ocr = useIngredientOcr();

  // Open fallback modal cleanly whenever barcode lookup returns NOT_FOUND_FALLBACK
  useEffect(() => {
    if (scanFlow.flowState === 'NOT_FOUND_FALLBACK') {
      setManualInitialTab('ingredients');
      setManualModalOpen(true);
    }
  }, [scanFlow.flowState]);

  const isUrdu = lang === 'ur';
  const cameraEnabled =
    activeTab === 'scan' &&
    scanFlow.flowState === 'SCANNING' &&
    !manualModalOpen &&
    !historyOpen;

  return (
    <div className="hs-shell" data-testid="halal-scanner-shell" data-lang={lang}>
      <style>{HALAL_SCANNER_STYLES}</style>

      {/* Top Header: Compact Title + Shared EN | اردو Reading Toggle */}
      <header className="hs-header">
        <div className="hs-header-left">
          <h1
            className="hs-header-title"
            dir={isUrdu ? 'rtl' : 'ltr'}
            lang={lang}
          >
            {isUrdu ? 'حلال اسکینر اور بائیکاٹ چیک' : 'Halal & Boycott'}
          </h1>
        </div>

        <div
          className="hs-lang-toggle"
          role="group"
          aria-label="Reading Language"
          data-testid="scanner-lang-toggle"
        >
          <button
            type="button"
            className={`hs-lang-btn ${lang === 'en' ? 'is-active' : ''}`}
            aria-pressed={lang === 'en'}
            onClick={() => setLang('en')}
            data-testid="lang-btn-en"
          >
            EN
          </button>
          <button
            type="button"
            className={`hs-lang-btn hs-lang-ur ${lang === 'ur' ? 'is-active' : ''}`}
            aria-pressed={lang === 'ur'}
            onClick={() => setLang('ur')}
            data-testid="lang-btn-ur"
            lang="ur"
            dir="rtl"
          >
            اردو
          </button>
        </div>
      </header>

      {/* Clean 4-Tab Navigation Bar */}
      <nav
        className="hs-nav-tabs"
        role="tablist"
        aria-label="Halal Scanner Sections"
      >
        {SHELL_TABS.map(({ id, labelEn, labelUr, Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={isActive}
              className={`hs-nav-tab ${isActive ? 'is-active' : ''}`}
              onClick={() => setActiveTab(id)}
              data-testid={`scanner-tab-${id}`}
            >
              <Icon size={15} aria-hidden={true} />
              <span dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
                {isUrdu ? labelUr : labelEn}
              </span>
            </button>
          );
        })}
      </nav>

      {/* Active Workspace */}
      <main className="hs-body">
        {activeTab === 'scan' && (
          <div className="hs-scan-container" data-testid="scanner-scan-pane">
            {scanFlow.flowState === 'RESULT_READY' && scanFlow.activeResult ? (
              <DualResultSheet
                evaluation={scanFlow.activeResult}
                activeMode={resultMode}
                onModeChange={setResultMode}
                onScanNext={scanFlow.resetToScanner}
                lang={lang}
              />
            ) : (
              <ScanViewfinder
                active={cameraEnabled}
                isLookingUp={scanFlow.flowState === 'LOOKING_UP'}
                historyCount={scanFlow.history.length}
                lang={lang}
                onBarcodeDetected={(code) => {
                  void scanFlow.handleBarcodeScanned(code);
                }}
                onOpenManualBarcode={() => {
                  setManualInitialTab('barcode');
                  setManualModalOpen(true);
                }}
                onOpenManualIngredients={() => {
                  setManualInitialTab('ingredients');
                  setManualModalOpen(true);
                }}
                onOpenHistory={() => setHistoryOpen(true)}
              />
            )}
          </div>
        )}

        {activeTab === 'ecodes' && (
          <ECodesDirectoryView
            eCodes={activePack.eCodes}
            lang={lang}
            isOnline={isOnline}
          />
        )}

        {activeTab === 'brands' && (
          <BoycottBrandSearchView
            companies={activePack.boycottBrands}
            lang={lang}
          />
        )}

        {activeTab === 'fiqh_guide' && (
          <FiqhHalalGuideView
            guides={activePack.fiqhGuides}
            lang={lang}
            isOnline={isOnline}
          />
        )}
      </main>

      {/* Manual Barcode & Local-Product Camera OCR / Paste Modal */}
      <ManualEntryModal
        isOpen={manualModalOpen}
        initialBarcode={scanFlow.fallbackBarcode}
        initialTab={manualInitialTab}
        bannerMessage={
          scanFlow.flowState === 'NOT_FOUND_FALLBACK'
            ? scanFlow.fallbackMessage
            : undefined
        }
        ocrRunning={ocr.isRunning}
        ocrProgress={ocr.progressPercent}
        ocrError={ocr.errorMessage}
        lang={lang}
        onClose={() => {
          setManualModalOpen(false);
          if (scanFlow.flowState === 'NOT_FOUND_FALLBACK') {
            scanFlow.resetToScanner();
          }
        }}
        onSubmitBarcode={(barcode) => {
          setManualModalOpen(false);
          void scanFlow.handleBarcodeScanned(barcode);
        }}
        onSubmitIngredients={(payload) => {
          setManualModalOpen(false);
          void scanFlow.handleManualOrOcrSubmit(payload);
        }}
        onRunOcrFile={(file) => ocr.runOcrOnImage(file)}
      />

      {/* 50-Item Offline Scan History Sheet */}
      <ScanHistorySheet
        isOpen={historyOpen}
        items={scanFlow.history}
        lang={lang}
        onClose={() => setHistoryOpen(false)}
        onSelect={(item) => scanFlow.openHistoryItem(item)}
        onClearAll={() => void scanFlow.clearHistory()}
      />
    </div>
  );
};

export const HalalScannerShell: React.FC<HalalScannerShellProps> = (props) => (
  <ScannerErrorBoundary storage={props.storage}>
    <HalalScannerShellInner {...props} />
  </ScannerErrorBoundary>
);

const HALAL_SCANNER_STYLES = `
.hs-shell {
  --hs-bg: var(--bg-surface, #0D0E0E);
  --hs-surface: var(--bg-elevated, #141515);
  --hs-text: var(--text-primary, #F4F4F5);
  --hs-muted: var(--text-secondary, #9A9EA4);
  --hs-border: var(--border-subtle, rgba(255, 255, 255, 0.08));
  --hs-accent: var(--brand-accent, #14B8A6);
  --hs-halal: #10B981;
  --hs-mashbooh: #D97706;
  --hs-haram: #E11D48;
  --hs-boycott: #EA580C;
  background: var(--hs-bg);
  color: var(--hs-text);
  min-height: 100%;
  display: flex;
  flex-direction: column;
  font-family: inherit;
  -webkit-font-smoothing: antialiased;
}

.hs-shell [dir="rtl"] {
  unicode-bidi: isolate;
  line-height: 1.75;
}

.hs-shell [dir="ltr"] {
  unicode-bidi: isolate;
}

.hs-tap-target {
  min-height: 44px;
  min-width: 44px;
}

.hs-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px 10px;
  border-bottom: 1px solid var(--hs-border);
}

.hs-header-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
  letter-spacing: -0.01em;
}

.hs-lang-toggle {
  display: inline-flex;
  align-items: center;
  background: var(--hs-surface);
  border: 1px solid var(--hs-border);
  border-radius: 8px;
  padding: 2px;
}

.hs-lang-btn {
  background: transparent;
  color: var(--hs-muted);
  border: none;
  border-radius: 6px;
  padding: 6px 10px;
  min-height: 36px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: color 120ms ease, background 120ms ease;
}

.hs-lang-btn.is-active {
  color: var(--hs-text);
  background: rgba(20, 184, 166, 0.14);
  box-shadow: inset 0 0 0 1px rgba(20, 184, 166, 0.35);
}

.hs-nav-tabs {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  border-bottom: 1px solid var(--hs-border);
  background: var(--hs-bg);
}

.hs-nav-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 46px;
  padding: 8px 6px;
  background: transparent;
  border: none;
  color: var(--hs-muted);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.hs-nav-tab.is-active {
  color: var(--hs-text);
  font-weight: 600;
}

.hs-nav-tab.is-active::after {
  content: '';
  position: absolute;
  left: 14px;
  right: 14px;
  bottom: 0;
  height: 2px;
  background: var(--hs-accent);
  border-radius: 2px 2px 0 0;
}

.hs-body {
  flex: 1;
  width: 100%;
  max-width: 780px;
  margin: 0 auto;
  padding: 16px;
  box-sizing: border-box;
}

.hs-directory {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hs-search-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.hs-search-icon {
  position: absolute;
  left: 13px;
  color: var(--hs-muted);
  pointer-events: none;
}

.hs-search-input {
  width: 100%;
  min-height: 44px;
  padding: 10px 40px 10px 38px;
  background: var(--hs-surface);
  color: var(--hs-text);
  border: 1px solid var(--hs-border);
  border-radius: 10px;
  font-size: 14px;
  box-sizing: border-box;
}

.hs-search-input:focus {
  outline: none;
  border-color: var(--hs-accent);
}

.hs-search-clear {
  position: absolute;
  right: 6px;
  width: 34px;
  height: 34px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: transparent;
  color: var(--hs-muted);
  border: none;
  border-radius: 8px;
  cursor: pointer;
}

.hs-filter-strip {
  display: flex;
  flex-wrap: nowrap;
  overflow-x: auto;
  gap: 8px;
  padding-bottom: 2px;
  scrollbar-width: none;
}

.hs-filter-strip::-webkit-scrollbar {
  display: none;
}

.hs-filter-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 38px;
  padding: 6px 12px;
  border-radius: 8px;
  background: var(--hs-surface);
  color: var(--hs-muted);
  border: 1px solid var(--hs-border);
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  flex-shrink: 0;
}

.hs-filter-pill.is-active {
  color: var(--hs-text);
  border-color: var(--hs-accent);
  background: rgba(20, 184, 166, 0.12);
}

.hs-filter-count {
  font-size: 11px;
  opacity: 0.8;
  font-variant-numeric: tabular-nums;
}

.hs-list-stack,
.hs-guide-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.hs-ecode-row,
.hs-brand-card,
.hs-guide-card {
  background: var(--hs-surface);
  border: 1px solid var(--hs-border);
  border-radius: 10px;
  overflow: hidden;
}

.hs-ecode-trigger {
  width: 100%;
  display: grid;
  grid-template-columns: auto 1fr auto;
  align-items: center;
  gap: 12px;
  min-height: 54px;
  padding: 12px 14px;
  background: transparent;
  border: none;
  color: var(--hs-text);
  text-align: start;
  cursor: pointer;
}

.hs-ecode-codes {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 68px;
}

.hs-code-pill {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  font-weight: 700;
  color: var(--hs-text);
}

.hs-ins-tag {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 11px;
  color: var(--hs-muted);
}

.hs-ecode-name {
  font-size: 14px;
  font-weight: 500;
  min-width: 0;
}

.hs-ecode-right {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  color: var(--hs-muted);
}

.hs-ecode-detail {
  padding: 0 14px 14px;
  border-top: 1px solid var(--hs-border);
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 12px;
}

.hs-tier-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.03em;
  text-transform: uppercase;
  white-space: nowrap;
}

.hs-tier-halal {
  color: var(--hs-halal);
  background: rgba(16, 185, 129, 0.14);
}

.hs-tier-mashbooh {
  color: var(--hs-mashbooh);
  background: rgba(217, 119, 6, 0.15);
}

.hs-tier-haram {
  color: var(--hs-haram);
  background: rgba(225, 29, 72, 0.15);
}

.hs-tier-boycott {
  color: var(--hs-boycott);
  background: rgba(234, 88, 12, 0.15);
}

.hs-tier-insufficient_data {
  color: var(--hs-muted);
  background: rgba(148, 163, 184, 0.14);
}

.hs-ruling-text {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.6;
  color: var(--hs-text);
}

.hs-action-note {
  margin: 0;
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(217, 119, 6, 0.1);
  border: 1px solid rgba(217, 119, 6, 0.25);
  color: var(--hs-text);
  font-size: 12.5px;
}

.hs-citation-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 12px;
  color: var(--hs-muted);
}

.hs-link-inline {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  color: var(--hs-accent);
  text-decoration: none;
  font-size: 12px;
  font-weight: 500;
}

.hs-link-inline:hover {
  text-decoration: underline;
}

.hs-brand-card,
.hs-guide-card {
  padding: 14px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.hs-brand-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-wrap: wrap;
}

.hs-brand-identity {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.hs-brand-matched {
  font-size: 15px;
  font-weight: 600;
}

.hs-brand-arrow {
  color: var(--hs-muted);
}

.hs-brand-parent {
  font-size: 13px;
  color: var(--hs-muted);
  font-weight: 500;
}

.hs-brand-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--hs-muted);
}

.hs-tie-badge {
  display: inline-flex;
  align-items: center;
  padding: 3px 8px;
  border-radius: 6px;
  font-size: 11px;
  font-weight: 600;
  color: var(--hs-boycott);
  background: rgba(234, 88, 12, 0.14);
}

.hs-proof-list {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
}

.hs-alt-wrap {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid var(--hs-border);
}

.hs-alt-group {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.hs-alt-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--hs-muted);
  text-transform: uppercase;
  letter-spacing: 0.04em;
}

.hs-chip-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.hs-alt-chip {
  display: inline-flex;
  align-items: center;
  padding: 4px 10px;
  border-radius: 7px;
  font-size: 12.5px;
  font-weight: 500;
  border: 1px solid var(--hs-border);
}

.hs-alt-chip-pk {
  background: rgba(16, 185, 129, 0.1);
  border-color: rgba(16, 185, 129, 0.28);
  color: var(--hs-text);
}

.hs-alt-chip-global {
  background: transparent;
  color: var(--hs-muted);
}

.hs-guide-head {
  display: flex;
  align-items: flex-start;
  gap: 10px;
}

.hs-guide-index {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 12px;
  font-weight: 700;
  color: var(--hs-accent);
  padding-top: 3px;
}

.hs-guide-titles {
  flex: 1;
  min-width: 0;
}

.hs-guide-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.hs-guide-subtitle {
  margin: 2px 0 0;
  font-size: 12.5px;
  color: var(--hs-muted);
}

.hs-guide-summary {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.6;
}

.hs-guide-bullets {
  margin: 0;
  padding-inline-start: 18px;
  display: flex;
  flex-direction: column;
  gap: 6px;
  font-size: 13px;
  color: var(--hs-text);
}

.hs-guide-bullets.is-grid-checklist {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
  gap: 6px 18px;
}

.hs-checklist-toggle {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 12px;
  border-radius: 8px;
  background: transparent;
  border: 1px solid var(--hs-border);
  color: var(--hs-accent);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

.hs-clip-block {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hs-clip-pills {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.hs-clip-pill {
  padding: 6px 10px;
  min-height: 34px;
  border-radius: 7px;
  background: transparent;
  color: var(--hs-muted);
  border: 1px solid var(--hs-border);
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.hs-clip-pill.is-active {
  color: var(--hs-text);
  border-color: var(--hs-accent);
  background: rgba(20, 184, 166, 0.12);
}

.hs-video-wrap {
  margin-top: 2px;
}

.hs-video-trigger {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  border-radius: 8px;
  background: transparent;
  border: 1px solid var(--hs-border);
  color: var(--hs-text);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

.hs-video-trigger:hover {
  border-color: var(--hs-accent);
}

.hs-video-offline-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 8px 12px;
  border-radius: 8px;
  background: rgba(148, 163, 184, 0.08);
  border: 1px solid var(--hs-border);
  color: var(--hs-muted);
  font-size: 12px;
  cursor: not-allowed;
}

.hs-video-drawer {
  border: 1px solid var(--hs-border);
  border-radius: 10px;
  overflow: hidden;
  background: #000;
}

.hs-video-drawer-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
  background: var(--hs-bg);
  border-bottom: 1px solid var(--hs-border);
}

.hs-video-scholar {
  font-size: 12px;
  color: var(--hs-muted);
}

.hs-video-close-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  background: transparent;
  border: none;
  color: var(--hs-text);
  font-size: 12px;
  cursor: pointer;
  padding: 4px 8px;
  min-height: 32px;
  min-width: 32px;
}

.hs-video-frame-16x9 {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  max-height: 360px;
  background: #000;
}

.hs-video-native {
  width: 100%;
  height: 100%;
  border: 0;
  display: block;
  object-fit: contain;
  background: #000;
}

.hs-empty-box {
  padding: 28px 16px;
  text-align: center;
  border: 1px dashed var(--hs-border);
  border-radius: 10px;
  color: var(--hs-muted);
}

.hs-empty-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--hs-text);
  margin-bottom: 4px;
}

.hs-empty-sub {
  margin: 0;
  font-size: 13px;
}

/* Scan Viewfinder & Dual Result Sheet */
.hs-scan-stage {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hs-viewfinder-frame {
  position: relative;
  width: 100%;
  aspect-ratio: 4 / 3;
  max-height: 420px;
  background: #090A0A;
  border: 1px solid var(--hs-border);
  border-radius: 12px;
  overflow: hidden;
}

.hs-video-el {
  width: 100%;
  height: 100%;
  object-fit: cover;
  display: block;
}

.hs-reticle-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.hs-reticle-box {
  position: relative;
  width: 72%;
  max-width: 280px;
  height: 140px;
}

.hs-corner {
  position: absolute;
  width: 20px;
  height: 20px;
  border-color: var(--hs-accent);
  border-style: solid;
  border-width: 0;
}

.hs-tl { top: 0; left: 0; border-top-width: 2px; border-left-width: 2px; }
.hs-tr { top: 0; right: 0; border-top-width: 2px; border-right-width: 2px; }
.hs-bl { bottom: 0; left: 0; border-bottom-width: 2px; border-left-width: 2px; }
.hs-br { bottom: 0; right: 0; border-bottom-width: 2px; border-right-width: 2px; }

.hs-scan-line {
  position: absolute;
  left: 8px;
  right: 8px;
  top: 50%;
  height: 1px;
  background: var(--hs-accent);
  opacity: 0.7;
}

.hs-camera-fallback {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  padding: 20px;
  text-align: center;
  color: var(--hs-muted);
}

.hs-fallback-copy {
  margin: 0;
  max-width: 300px;
  font-size: 13px;
}

.hs-vf-top-actions {
  position: absolute;
  top: 10px;
  right: 10px;
  display: flex;
  gap: 8px;
}

.hs-fab-btn {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: rgba(13, 14, 14, 0.78);
  color: #fff;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 10px;
  cursor: pointer;
}

.hs-fab-count {
  position: absolute;
  top: -5px;
  right: -5px;
  min-width: 18px;
  height: 18px;
  border-radius: 999px;
  background: var(--hs-accent);
  color: #090A0A;
  font-size: 10px;
  font-weight: 700;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0 4px;
}

.hs-lookup-pill {
  position: absolute;
  bottom: 12px;
  left: 50%;
  transform: translateX(-50%);
  padding: 6px 14px;
  border-radius: 999px;
  background: rgba(13, 14, 14, 0.85);
  border: 1px solid var(--hs-border);
  font-size: 12.5px;
}

.hs-action-dock {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.hs-dock-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--hs-surface);
  color: var(--hs-text);
  border: 1px solid var(--hs-border);
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
}

.hs-result-sheet {
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.hs-result-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.hs-result-title {
  margin: 0;
  font-size: 17px;
  font-weight: 600;
}

.hs-result-sub {
  display: flex;
  gap: 8px;
  font-size: 12.5px;
  color: var(--hs-muted);
  margin-top: 2px;
}

.hs-mono {
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
}

.hs-segmented {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
  padding: 4px;
  background: var(--hs-surface);
  border: 1px solid var(--hs-border);
  border-radius: 10px;
}

.hs-seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  min-height: 40px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: var(--hs-muted);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.hs-seg-btn.is-active {
  background: var(--hs-bg);
  color: var(--hs-text);
  box-shadow: inset 0 0 0 1px var(--hs-border);
}

.hs-dot {
  width: 8px;
  height: 8px;
  border-radius: 999px;
}

.hs-dot-halal { background: var(--hs-halal); }
.hs-dot-mashbooh { background: var(--hs-mashbooh); }
.hs-dot-haram { background: var(--hs-haram); }
.hs-dot-boycott { background: var(--hs-boycott); }
.hs-dot-neutral { background: var(--hs-muted); }

.hs-panel {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hs-verdict-banner {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px;
  border-radius: 10px;
  border: 1px solid var(--hs-border);
  background: var(--hs-surface);
}

.hs-tone-halal { border-color: rgba(16, 185, 129, 0.35); color: var(--hs-halal); }
.hs-tone-mashbooh { border-color: rgba(217, 119, 6, 0.35); color: var(--hs-mashbooh); }
.hs-tone-haram { border-color: rgba(225, 29, 72, 0.38); color: var(--hs-haram); }
.hs-tone-boycott { border-color: rgba(234, 88, 12, 0.38); color: var(--hs-boycott); }
.hs-tone-neutral { color: var(--hs-muted); }

.hs-verdict-eyebrow {
  font-size: 11px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--hs-muted);
}

.hs-verdict-title {
  font-size: 16px;
  font-weight: 700;
}

.hs-summary-text {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
}

.hs-section-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--hs-muted);
  margin-bottom: 8px;
}

.hs-flagged-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hs-flagged-card {
  border: 1px solid var(--hs-border);
  border-radius: 9px;
  background: var(--hs-surface);
}

.hs-flagged-trigger {
  width: 100%;
  display: grid;
  grid-template-columns: auto 1fr auto auto;
  align-items: center;
  gap: 10px;
  min-height: 46px;
  padding: 10px 12px;
  background: transparent;
  border: none;
  color: var(--hs-text);
  text-align: start;
  cursor: pointer;
}

.hs-flagged-name {
  font-size: 13.5px;
  font-weight: 500;
}

.hs-flagged-detail {
  padding: 10px 12px 12px;
  border-top: 1px solid var(--hs-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hs-parent-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--hs-surface);
  border: 1px solid var(--hs-border);
}

.hs-parent-label {
  font-size: 12px;
  color: var(--hs-muted);
}

.hs-parent-value {
  font-size: 13.5px;
  font-weight: 600;
}

.hs-btn-ghost,
.hs-btn-outline,
.hs-btn-primary,
.hs-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 9px;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.hs-btn-ghost,
.hs-icon-btn {
  background: transparent;
  border: 1px solid var(--hs-border);
  color: var(--hs-text);
  padding: 6px 12px;
}

.hs-btn-outline {
  background: var(--hs-surface);
  border: 1px solid var(--hs-border);
  color: var(--hs-text);
  padding: 8px 14px;
}

.hs-btn-primary {
  background: var(--hs-text);
  color: var(--hs-bg);
  border: none;
  padding: 10px 16px;
}

.hs-btn-primary:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.hs-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  background: rgba(0, 0, 0, 0.72);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 16px;
}

.hs-modal-card {
  width: 100%;
  max-width: 520px;
  max-height: 88vh;
  overflow-y: auto;
  background: var(--hs-bg);
  border: 1px solid var(--hs-border);
  border-radius: 12px;
  padding: 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.hs-modal-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.hs-modal-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.hs-modal-actions,
.hs-history-heading {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.hs-form {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.hs-two-col {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 10px;
}

.hs-field-label {
  display: block;
  font-size: 12px;
  color: var(--hs-muted);
  margin-bottom: 4px;
}

.hs-input,
.hs-textarea {
  width: 100%;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--hs-surface);
  color: var(--hs-text);
  border: 1px solid var(--hs-border);
  font-size: 14px;
  box-sizing: border-box;
  font-family: inherit;
}

.hs-inline-notice {
  padding: 8px 10px;
  border-radius: 8px;
  background: rgba(217, 119, 6, 0.12);
  border: 1px solid rgba(217, 119, 6, 0.3);
  font-size: 12.5px;
}

.hs-error-text {
  margin: 4px 0 0;
  font-size: 12px;
  color: var(--hs-haram);
}

.hs-sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}

.hs-history-list {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.hs-history-row {
  width: 100%;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--hs-surface);
  border: 1px solid var(--hs-border);
  color: var(--hs-text);
  text-align: start;
  cursor: pointer;
}

.hs-history-name {
  font-size: 13.5px;
  font-weight: 600;
}

.hs-history-sub {
  font-size: 12px;
  color: var(--hs-muted);
}

.hs-history-badges {
  display: flex;
  gap: 6px;
}

.hs-virtual-viewport {
  max-height: 68vh;
  overflow-y: auto;
  contain: layout style;
  -webkit-overflow-scrolling: touch;
}

.hs-boundary-card {
  margin: 20px auto;
  max-width: 440px;
  padding: 24px 20px;
  border-radius: 12px;
  background: var(--bg-elevated, #141515);
  border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.08));
  color: var(--text-primary, #F4F4F5);
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 10px;
}

.hs-boundary-icon {
  color: #D97706;
}

.hs-boundary-title {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.hs-boundary-copy {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--text-secondary, #9A9EA4);
}

.hs-boundary-btn {
  margin-top: 4px;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  min-height: 44px;
  padding: 8px 16px;
  border-radius: 9px;
  border: 1px solid var(--border-subtle, rgba(255, 255, 255, 0.12));
  background: var(--text-primary, #F4F4F5);
  color: var(--bg-surface, #0D0E0E);
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}
`;
