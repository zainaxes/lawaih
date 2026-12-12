/**
 * Taffarus Tadabbur — Zero-Noise Dual-Mode Scan Result Sheet
 *
 * Strictly separates:
 * - Shariah Fiqh Verdict (`Halal / Haram`: HALAL, MASHBOOH, HARAM, INSUFFICIENT_DATA)
 * - Corporate Boycott Status (`Boycott Check`: BOYCOTT_LISTED, ISRAELI_BARCODE_729, NOT_LISTED)
 */

import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Flag,
  HelpCircle,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import type {
  BoycottVerdict,
  DualScanEvaluation,
  HalalVerdict,
  ScannerLang,
  ScannerMode,
} from '../../types/scanner.types';
import { AlternativesStrip } from './AlternativesStrip';

export interface DualResultSheetProps {
  evaluation: DualScanEvaluation;
  activeMode: ScannerMode;
  onModeChange: (mode: ScannerMode) => void;
  onScanNext: () => void;
  lang?: ScannerLang;
}

const HALAL_LABEL: Record<HalalVerdict, { en: string; ur: string; tone: string }> = {
  HALAL: { en: 'HALAL', ur: 'حلال', tone: 'halal' },
  MASHBOOH: { en: 'MASHBOOH (VERIFY)', ur: 'مشکوک — تصدیق کریں', tone: 'mashbooh' },
  HARAM: { en: 'HARAM (AVOID)', ur: 'حرام — اجتناب کریں', tone: 'haram' },
  INSUFFICIENT_DATA: {
    en: 'INGREDIENTS NEEDED',
    ur: 'اجزاء درکار ہیں',
    tone: 'neutral',
  },
};

const BOYCOTT_LABEL: Record<BoycottVerdict, { en: string; ur: string; tone: string }> = {
  BOYCOTT_LISTED: { en: 'BOYCOTT LISTED', ur: 'بائیکاٹ فہرست میں شامل', tone: 'boycott' },
  ISRAELI_BARCODE_729: {
    en: 'ISRAELI BARCODE (729)',
    ur: 'اسرائیلی بارکوڈ (729)',
    tone: 'boycott',
  },
  NOT_LISTED: { en: 'NOT LISTED', ur: 'فہرست میں شامل نہیں', tone: 'neutral' },
};

function isSafeHttpsUrl(url?: string): boolean {
  return Boolean(url && /^https:\/\//i.test(url.trim()));
}

export const DualResultSheet: React.FC<DualResultSheetProps> = ({
  evaluation,
  activeMode,
  onModeChange,
  onScanNext,
  lang = 'en',
}) => {
  const [expandedCode, setExpandedCode] = useState<string | null>(null);
  const { halal, boycott } = evaluation;

  const halalMeta = HALAL_LABEL[halal.verdict];
  const boycottMeta = BOYCOTT_LABEL[boycott.status];
  const isUrdu = lang === 'ur';

  return (
    <section className="hs-result-sheet" aria-label="Scan Result" data-testid="dual-result-sheet">
      <div className="hs-result-header">
        <div className="hs-result-product-meta">
          <h2 className="hs-result-title">{evaluation.productName}</h2>
          <div className="hs-result-sub" dir="ltr">
            {evaluation.brand ? <span>{evaluation.brand}</span> : null}
            {evaluation.barcode ? <span className="hs-mono">#{evaluation.barcode}</span> : null}
          </div>
        </div>
        <button
          type="button"
          className="hs-btn-ghost hs-tap-target"
          onClick={onScanNext}
          aria-label="Scan another product"
        >
          <RotateCcw size={16} aria-hidden="true" />
          <span>{isUrdu ? 'نیا اسکین' : 'Scan Next'}</span>
        </button>
      </div>

      {/* Dual-Mode Segmented Switch — Strict Shariah vs Corporate Boycott Separation */}
      <div className="hs-segmented" role="tablist" aria-label="Result Mode">
        <button
          type="button"
          role="tab"
          aria-selected={activeMode === 'halal'}
          className={`hs-seg-btn ${activeMode === 'halal' ? 'is-active' : ''}`}
          onClick={() => onModeChange('halal')}
          data-testid="mode-tab-halal"
        >
          <span className={`hs-dot hs-dot-${halalMeta.tone}`} aria-hidden="true" />
          <span>{isUrdu ? 'حلال / حرام (فقہ حنفی)' : 'Halal / Haram'}</span>
        </button>

        <button
          type="button"
          role="tab"
          aria-selected={activeMode === 'boycott'}
          className={`hs-seg-btn ${activeMode === 'boycott' ? 'is-active' : ''}`}
          onClick={() => onModeChange('boycott')}
          data-testid="mode-tab-boycott"
        >
          <span className={`hs-dot hs-dot-${boycottMeta.tone}`} aria-hidden="true" />
          <span>{isUrdu ? 'بائیکاٹ چیک' : 'Boycott Check'}</span>
        </button>
      </div>

      {activeMode === 'halal' ? (
        <div className="hs-panel" data-testid="halal-verdict-panel">
          <div className={`hs-verdict-banner hs-tone-${halalMeta.tone}`}>
            <div className="hs-verdict-icon" aria-hidden="true">
              {halal.verdict === 'HALAL' && <CheckCircle2 size={20} />}
              {halal.verdict === 'MASHBOOH' && <AlertTriangle size={20} />}
              {halal.verdict === 'HARAM' && <XCircle size={20} />}
              {halal.verdict === 'INSUFFICIENT_DATA' && <HelpCircle size={20} />}
            </div>
            <div className="hs-verdict-copy">
              <div className="hs-verdict-eyebrow">
                {isUrdu ? 'فقہ حنفی (سنی) حکم' : 'Hanafi Shariah Verdict'}
              </div>
              <div
                className="hs-verdict-title"
                dir={isUrdu ? 'rtl' : 'ltr'}
                lang={lang}
              >
                {halalMeta[lang]}
              </div>
            </div>
          </div>

          <p
            className="hs-summary-text"
            dir={isUrdu ? 'rtl' : 'ltr'}
            lang={lang}
          >
            {halal.summary[lang]}
          </p>

          {halal.flaggedIngredients.length > 0 && (
            <div className="hs-flagged-section">
              <div className="hs-section-label">
                {isUrdu ? 'نشان زد اجزاء' : 'Detected Additives & Ingredients'}
              </div>
              <div className="hs-flagged-list">
                {halal.flaggedIngredients.map((item) => {
                  const isOpen = expandedCode === item.code;
                  const tone = item.verdict.toLowerCase();
                  return (
                    <div
                      key={item.code}
                      className={`hs-flagged-card hs-border-${tone}`}
                    >
                      <button
                        type="button"
                        className="hs-flagged-trigger"
                        aria-expanded={isOpen}
                        onClick={() => setExpandedCode(isOpen ? null : item.code)}
                      >
                        <span className="hs-code-pill" dir="ltr">
                          {item.code}
                        </span>
                        <span
                          className="hs-flagged-name"
                          dir={isUrdu ? 'rtl' : 'ltr'}
                          lang={lang}
                        >
                          {item.name[lang]}
                        </span>
                        <span className={`hs-tier-badge hs-tier-${tone}`}>
                          {item.verdict}
                        </span>
                        {isOpen ? (
                          <ChevronUp size={16} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={16} aria-hidden="true" />
                        )}
                      </button>

                      {isOpen && (
                        <div className="hs-flagged-detail">
                          <p
                            className="hs-ruling-text"
                            dir={isUrdu ? 'rtl' : 'ltr'}
                            lang={lang}
                          >
                            {item.hanafiRuling[lang]}
                          </p>
                          {item.qualifierNote && (
                            <p
                              className="hs-action-note"
                              dir={isUrdu ? 'rtl' : 'ltr'}
                              lang={lang}
                            >
                              {item.qualifierNote[lang]}
                            </p>
                          )}
                          {item.actionNote && item.verdict === 'MASHBOOH' && (
                            <p
                              className="hs-action-note"
                              dir={isUrdu ? 'rtl' : 'ltr'}
                              lang={lang}
                            >
                              {item.actionNote[lang]}
                            </p>
                          )}
                          <div className="hs-citation-row">
                            <span className="hs-citation-text">{item.citationLabel}</span>
                            {isSafeHttpsUrl(item.citationUrl) && (
                              <a
                                href={item.citationUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="hs-link-inline"
                                dir="ltr"
                              >
                                <span>Source</span>
                                <ExternalLink size={12} aria-hidden="true" />
                              </a>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="hs-panel" data-testid="boycott-verdict-panel">
          <div className={`hs-verdict-banner hs-tone-${boycottMeta.tone}`}>
            <div className="hs-verdict-icon" aria-hidden="true">
              {boycott.status === 'NOT_LISTED' ? (
                <Flag size={20} />
              ) : (
                <ShieldAlert size={20} />
              )}
            </div>
            <div className="hs-verdict-copy">
              <div className="hs-verdict-eyebrow">
                {isUrdu ? 'کارپوریٹ بائیکاٹ اسٹیٹس' : 'Corporate Boycott Status'}
              </div>
              <div
                className="hs-verdict-title"
                dir={isUrdu ? 'rtl' : 'ltr'}
                lang={lang}
              >
                {boycottMeta[lang]}
              </div>
            </div>
          </div>

          {boycott.parentCompany && (
            <div className="hs-parent-row" dir="ltr">
              <span className="hs-parent-label">Parent Company</span>
              <span className="hs-parent-value">{boycott.parentCompany}</span>
              {boycott.tieType && (
                <span className="hs-tie-badge">{boycott.tieType}</span>
              )}
            </div>
          )}

          <p
            className="hs-summary-text"
            dir={isUrdu ? 'rtl' : 'ltr'}
            lang={lang}
          >
            {boycott.reason[lang]}
          </p>

          {boycott.proofSources.length > 0 && (
            <div className="hs-proof-list">
              {boycott.proofSources
                .filter((src) => isSafeHttpsUrl(src.url))
                .map((src) => (
                  <a
                    key={src.url + src.label}
                    href={src.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hs-link-inline"
                    dir="ltr"
                  >
                    <span>{src.label}</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                ))}
            </div>
          )}

          <AlternativesStrip
            localAlternativesPk={boycott.localAlternativesPk}
            globalAlternatives={boycott.globalAlternatives}
            lang={lang}
          />
        </div>
      )}
    </section>
  );
};
