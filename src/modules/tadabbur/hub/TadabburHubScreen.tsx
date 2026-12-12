/**
 * Taffarus Tadabbur — Minimal 3-Row Hub Dashboard ("App Inside an App")
 *
 * Visual parity with Explore:
 *  - Dark obsidian canvas (#141416), elevated card surface (#1C1D20), hover (#242528),
 *    1px hairline border rgba(255,255,255,0.08) -> hover rgba(255,255,255,0.16),
 *    10px–12px corners, crisp white titles, muted gray subtitles, zero visual clutter.
 *  - Supports crisp Light Mode switch consistently across all surfaces.
 *
 * Exact 3-Row Layout:
 *  - Row 1: Primary Pillars (Quran · Hadith · Masail)
 *  - Row 2: Continue (Continue Quran · Continue Hadith · Continue Masail)
 *  - Row 3: Saved Vaults (Saved Quran · Saved Hadith · Saved Masail)
 */

import React from 'react';
import type { TadabburColorScheme } from '../tadabburState';
import {
  useContinueStrip,
  useSavedAyahs,
  useSavedHadiths,
  useSavedMasail,
} from '../vaults/useTadabburVaults';
import { IdentifyTriggerButton } from '../identify/IdentifyQuranModal';

export interface TadabburHubScreenProps {
  theme: TadabburColorScheme;
  isEmbedded: boolean;
  onBackToExplore: () => void;
  onNavigateRelative: (relativePath: string) => void;
  onToggleTheme: () => void;
  onOpenIdentify?: () => void;
}

const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";

function getHubTokens(theme: TadabburColorScheme) {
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
  };
}

function MushafIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M2 5.5A2.5 2.5 0 0 1 4.5 3H10a3 3 0 0 1 2 1 3 3 0 0 1 2-1h5.5A2.5 2.5 0 0 1 22 5.5V19a1.5 1.5 0 0 1-1.5 1.5H14a2.5 2.5 0 0 0-2 1 2.5 2.5 0 0 0-2-1H3.5A1.5 1.5 0 0 1 2 19V5.5Z" />
      <path d="M12 4v17.5" />
    </svg>
  );
}

function ScrollIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M8 21h12a2 2 0 0 0 2-2v-2H10v2a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v3h4" />
      <path d="M19 17V5a2 2 0 0 0-2-2H4" />
      <path d="M10 8h6" />
      <path d="M10 12h5" />
    </svg>
  );
}

function ScaleCheckIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3v18" />
      <path d="M7 21h10" />
      <path d="M4 7h16" />
      <path d="m5 7-2 6h4l-2-6Z" />
      <path d="m19 7-2 6h4l-2-6Z" />
    </svg>
  );
}

function IbadahBeadsIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <circle cx="12" cy="9" r="5" />
      <path d="M12 14v7" />
      <path d="M9 18h6" />
    </svg>
  );
}

function HalalScannerIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 7V5a2 2 0 0 1 2-2h2" />
      <path d="M17 3h2a2 2 0 0 1 2 2v2" />
      <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
      <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
      <path d="M8 7v10" />
      <path d="M12 7v10" />
      <path d="M16 7v10" />
    </svg>
  );
}

function IslamicNamesIcon({ color }: { color: string }) {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H6.5a1 1 0 0 1 0-5H20" />
      <path d="M9 8h6" />
      <path d="M9 12h4" />
    </svg>
  );
}

function BookmarkOutlineIcon({ color }: { color: string }) {
  return (
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

function ArrowRightIcon({ color }: { color: string }) {
  return (
    <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12h14" />
      <path d="m13 6 6 6-6 6" />
    </svg>
  );
}

export const TadabburHubScreen: React.FC<TadabburHubScreenProps> = ({
  theme,
  isEmbedded,
  onBackToExplore,
  onNavigateRelative,
  onToggleTheme,
  onOpenIdentify,
}) => {
  const t = getHubTokens(theme);
  const { snapshot } = useContinueStrip();
  const savedAyahs = useSavedAyahs();
  const savedHadiths = useSavedHadiths();
  const savedMasail = useSavedMasail();

  const hasActiveMarkStop = Boolean(snapshot.quran.explicitStop);

  return (
    <div
      data-testid="tadabbur-hub-screen"
      data-theme={theme}
      className="tadabbur-hub-root"
      style={
        {
          '--hub-canvas': t.canvas,
          '--hub-surface': t.surface,
          '--hub-surface-hover': t.surfaceHover,
          '--hub-border': t.border,
          '--hub-border-hover': t.borderHover,
          '--hub-heading': t.heading,
          '--hub-text-primary': t.textPrimary,
          '--hub-text-secondary': t.textSecondary,
          '--hub-text-muted': t.textMuted,
          '--hub-accent': t.accent,
          '--hub-accent-text': t.accentText,
          '--hub-gold': t.gold,
          fontFamily: SANS_FONT,
        } as React.CSSProperties
      }
    >
      <style>{`
        .tadabbur-hub-root {
          flex: 1;
          min-height: 0;
          width: 100%;
          overflow-y: auto;
          overflow-x: hidden;
          background-color: var(--hub-canvas);
          color: var(--hub-text-primary);
          box-sizing: border-box;
          padding: 20px clamp(16px, 4vw, 32px) calc(24px + env(safe-area-inset-bottom, 0px));
          transition: background-color 180ms ease, color 180ms ease;
        }
        .tadabbur-hub-inner {
          width: 100%;
          max-width: 1080px;
          margin: 0 auto;
          display: flex;
          flex-direction: column;
          gap: 28px;
          box-sizing: border-box;
        }
        .tadabbur-hub-header {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
        }
        .tadabbur-hub-header-left {
          display: flex;
          align-items: center;
          gap: 12px;
          min-width: 0;
        }
        .tadabbur-hub-back-btn {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          height: 36px;
          padding: 0 10px 0 6px;
          border-radius: 8px;
          border: 1px solid var(--hub-border);
          background: transparent;
          color: var(--hub-text-secondary);
          font-size: 13px;
          font-weight: 500;
          cursor: pointer;
          white-space: nowrap;
          flex-shrink: 0;
          transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
        }
        .tadabbur-hub-back-btn:hover {
          background-color: var(--hub-surface);
          border-color: var(--hub-border-hover);
          color: var(--hub-heading);
        }
        .tadabbur-hub-back-btn:focus-visible,
        .tadabbur-hub-theme-btn:focus-visible,
        .tadabbur-hub-card:focus-visible {
          outline: 2px solid var(--hub-accent);
          outline-offset: 2px;
        }
        .tadabbur-hub-title {
          margin: 0;
          font-size: clamp(24px, 3vw, 30px);
          font-weight: 800;
          letter-spacing: -0.02em;
          color: var(--hub-heading);
          line-height: 1.15;
        }
        .tadabbur-hub-theme-btn {
          height: 34px;
          padding: 0 11px;
          border-radius: 8px;
          border: 1px solid var(--hub-border);
          background-color: var(--hub-surface);
          color: var(--hub-text-secondary);
          font-size: 12px;
          font-weight: 500;
          cursor: pointer;
          display: inline-flex;
          align-items: center;
          gap: 6px;
          white-space: nowrap;
          flex-shrink: 0;
          transition: background-color 140ms ease, border-color 140ms ease, color 140ms ease;
        }
        .tadabbur-hub-theme-btn:hover {
          background-color: var(--hub-surface-hover);
          border-color: var(--hub-border-hover);
          color: var(--hub-heading);
        }
        .tadabbur-hub-section {
          display: flex;
          flex-direction: column;
          gap: 12px;
          min-width: 0;
        }
        .tadabbur-hub-section-label {
          margin: 0;
          font-size: 13px;
          font-weight: 600;
          letter-spacing: 0.01em;
          color: var(--hub-text-muted);
        }
        .tadabbur-hub-card {
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          text-align: left;
          background-color: var(--hub-surface);
          border: 1px solid var(--hub-border);
          border-radius: 11px;
          cursor: pointer;
          min-width: 0;
          width: 100%;
          box-sizing: border-box;
          transition: background-color 140ms ease, border-color 140ms ease, transform 140ms cubic-bezier(0.16, 1, 0.3, 1);
        }
        .tadabbur-hub-card:hover {
          background-color: var(--hub-surface-hover);
          border-color: var(--hub-border-hover);
        }
        .tadabbur-hub-card:active {
          transform: scale(0.99);
        }

        /* Row 1: Primary Pillars — balanced 3x2 on desktop/tablet, 2x3 on mobile */
        .tadabbur-pillars-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 14px;
        }
        .tadabbur-pillar-card {
          padding: 20px 20px 18px;
          gap: 14px;
          min-height: 122px;
          justify-content: space-between;
        }
        .tadabbur-pillar-copy {
          display: flex;
          flex-direction: column;
          gap: 4px;
          min-width: 0;
          width: 100%;
        }
        .tadabbur-pillar-title {
          font-size: 17px;
          font-weight: 700;
          letter-spacing: -0.01em;
          color: var(--hub-heading);
          line-height: 1.2;
        }
        .tadabbur-pillar-sub {
          font-size: 13px;
          color: var(--hub-text-muted);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          line-height: 1.35;
        }

        /* Row 2: Continue — 3-column on desktop (>= 768px), clean 1-column stack on mobile */
        .tadabbur-continue-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }
        .tadabbur-continue-card {
          padding: 14px 16px;
          gap: 6px;
        }
        .tadabbur-continue-top {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 8px;
          min-width: 0;
        }
        .tadabbur-continue-heading {
          font-size: 13.5px;
          font-weight: 600;
          color: var(--hub-heading);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .tadabbur-continue-meta {
          width: 100%;
          font-size: 12.5px;
          color: var(--hub-text-secondary);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
          line-height: 1.4;
        }
        .tadabbur-continue-meta-muted {
          color: var(--hub-text-muted);
        }

        /* Row 3: Saved Vaults — 3-column on desktop AND compact 3-column on mobile */
        .tadabbur-saved-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 12px;
        }
        .tadabbur-saved-card {
          padding: 16px;
          gap: 12px;
          justify-content: space-between;
        }
        .tadabbur-saved-icon-row {
          width: 100%;
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 6px;
        }
        .tadabbur-saved-gold-dot {
          width: 7px;
          height: 7px;
          border-radius: 9999px;
          background-color: var(--hub-gold);
          box-shadow: 0 0 0 2px rgba(217, 165, 65, 0.22);
          flex-shrink: 0;
        }
        .tadabbur-saved-copy {
          display: flex;
          flex-direction: column;
          gap: 3px;
          min-width: 0;
          width: 100%;
        }
        .tadabbur-saved-title {
          font-size: 14px;
          font-weight: 600;
          color: var(--hub-heading);
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }
        .tadabbur-saved-count {
          font-size: 12px;
          color: var(--hub-text-muted);
          font-variant-numeric: tabular-nums;
          white-space: nowrap;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        @media (max-width: 767px) {
          .tadabbur-hub-root {
            padding: 16px 14px calc(24px + env(safe-area-inset-bottom, 0px));
          }
          .tadabbur-hub-inner {
            gap: 22px;
          }
          .tadabbur-pillars-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
            gap: 8px;
          }
          .tadabbur-pillar-card {
            padding: 14px 10px;
            gap: 10px;
            min-height: 92px;
            align-items: center;
            text-align: center;
          }
          .tadabbur-pillar-copy {
            align-items: center;
          }
          .tadabbur-pillar-title {
            font-size: 14.5px;
          }
          .tadabbur-pillar-sub {
            font-size: 11px;
            max-width: 100%;
          }
          .tadabbur-continue-grid {
            grid-template-columns: 1fr;
            gap: 8px;
          }
          .tadabbur-continue-card {
            padding: 12px 14px;
          }
          .tadabbur-saved-grid {
            gap: 8px;
          }
          .tadabbur-saved-card {
            padding: 12px 10px;
            gap: 10px;
          }
          .tadabbur-saved-title {
            font-size: 12.5px;
          }
          .tadabbur-saved-count {
            font-size: 11.5px;
          }
        }
      `}</style>

      <div className="tadabbur-hub-inner">
        {/* Header */}
        <header className="tadabbur-hub-header">
          <div className="tadabbur-hub-header-left">
            {isEmbedded ? (
              <button
                type="button"
                data-testid="tadabbur-hub-back-explore"
                aria-label="Back to Explore"
                onClick={onBackToExplore}
                className="tadabbur-hub-back-btn"
              >
                <span aria-hidden="true">←</span>
                <span>Explore</span>
              </button>
            ) : null}
            <h1 className="tadabbur-hub-title">Tadabbur</h1>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            {onOpenIdentify ? (
              <IdentifyTriggerButton
                variant="hub"
                testId="hub-identify-trigger"
                onClick={onOpenIdentify}
              />
            ) : null}

            <button
              type="button"
              data-testid="tadabbur-theme-toggle"
              aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
              onClick={onToggleTheme}
              className="tadabbur-hub-theme-btn"
            >
              <span
                aria-hidden="true"
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 99,
                  border: `1.5px solid ${t.textSecondary}`,
                  backgroundColor: theme === 'dark' ? 'transparent' : t.heading,
                }}
              />
              <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
            </button>
          </div>
        </header>

        {/* Row 1 — Primary Pillars (3 Large Minimal Cards) */}
        <section aria-label="Study Pillars" className="tadabbur-hub-section">
          <div className="tadabbur-pillars-grid">
            <button
              type="button"
              data-testid="hub-pillar-quran"
              aria-label="Open Quran — Mushaf and Study"
              onClick={() => onNavigateRelative('/quran')}
              className="tadabbur-hub-card tadabbur-pillar-card"
            >
              <MushafIcon color={t.textPrimary} />
              <div className="tadabbur-pillar-copy">
                <span className="tadabbur-pillar-title">Quran</span>
                <span className="tadabbur-pillar-sub">Mushaf &amp; Study</span>
              </div>
            </button>

            <button
              type="button"
              data-testid="hub-pillar-hadith"
              aria-label="Open Hadith — Prophetic Traditions"
              onClick={() => onNavigateRelative('/hadith')}
              className="tadabbur-hub-card tadabbur-pillar-card"
            >
              <ScrollIcon color={t.textPrimary} />
              <div className="tadabbur-pillar-copy">
                <span className="tadabbur-pillar-title">Hadith</span>
                <span className="tadabbur-pillar-sub">Prophetic Traditions</span>
              </div>
            </button>

            <button
              type="button"
              data-testid="hub-pillar-masail"
              aria-label="Open Masail — Verified Hanafi Rulings"
              onClick={() => onNavigateRelative('/masail')}
              className="tadabbur-hub-card tadabbur-pillar-card"
            >
              <ScaleCheckIcon color={t.textPrimary} />
              <div className="tadabbur-pillar-copy">
                <span className="tadabbur-pillar-title">Masail</span>
                <span className="tadabbur-pillar-sub">Verified Hanafi Rulings</span>
              </div>
            </button>

            <button
              type="button"
              data-testid="hub-pillar-ibadah"
              aria-label="Open Ibadah — Duas, Azkar and Worship Guides"
              onClick={() => onNavigateRelative('/ibadah')}
              className="tadabbur-hub-card tadabbur-pillar-card"
            >
              <IbadahBeadsIcon color={t.textPrimary} />
              <div className="tadabbur-pillar-copy">
                <span className="tadabbur-pillar-title">Ibadah</span>
                <span className="tadabbur-pillar-sub">Duas, Azkar &amp; Guides</span>
              </div>
            </button>

            <button
              type="button"
              data-testid="hub-pillar-halal-scanner"
              aria-label="Open Halal Scanner — Halal and Boycott Check"
              onClick={() => onNavigateRelative('/halal-scanner')}
              className="tadabbur-hub-card tadabbur-pillar-card"
            >
              <HalalScannerIcon color={t.textPrimary} />
              <div className="tadabbur-pillar-copy">
                <span className="tadabbur-pillar-title">Halal Scanner</span>
                <span className="tadabbur-pillar-sub">Halal &amp; Boycott Check</span>
              </div>
            </button>

            <button
              type="button"
              data-testid="hub-pillar-names"
              aria-label="Open Islamic Names — Verified Muslim Names"
              onClick={() => onNavigateRelative('/names')}
              className="tadabbur-hub-card tadabbur-pillar-card"
            >
              <IslamicNamesIcon color={t.textPrimary} />
              <div className="tadabbur-pillar-copy">
                <span className="tadabbur-pillar-title">Islamic Names</span>
                <span className="tadabbur-pillar-sub">Verified Muslim Names</span>
              </div>
            </button>
          </div>
        </section>

        {/* Row 2 — Continue Section (3 Compact Resume Cards) */}
        <section aria-labelledby="tadabbur-continue-heading" className="tadabbur-hub-section">
          <h2 id="tadabbur-continue-heading" className="tadabbur-hub-section-label">
            Continue
          </h2>
          <div className="tadabbur-continue-grid">
            <button
              type="button"
              data-testid="hub-continue-quran"
              aria-label={`Continue Quran: ${snapshot.quran.label}`}
              onClick={() => onNavigateRelative(snapshot.quran.relativePath)}
              className="tadabbur-hub-card tadabbur-continue-card"
            >
              <div className="tadabbur-continue-top">
                <span className="tadabbur-continue-heading">Continue Quran</span>
                <ArrowRightIcon color={t.textMuted} />
              </div>
              <span
                className={
                  snapshot.quran.hasProgress
                    ? 'tadabbur-continue-meta'
                    : 'tadabbur-continue-meta tadabbur-continue-meta-muted'
                }
              >
                {snapshot.quran.label}
              </span>
            </button>

            <button
              type="button"
              data-testid="hub-continue-hadith"
              aria-label={`Continue Hadith: ${snapshot.hadith.label}`}
              onClick={() => onNavigateRelative(snapshot.hadith.relativePath)}
              className="tadabbur-hub-card tadabbur-continue-card"
            >
              <div className="tadabbur-continue-top">
                <span className="tadabbur-continue-heading">Continue Hadith</span>
                <ArrowRightIcon color={t.textMuted} />
              </div>
              <span
                className={
                  snapshot.hadith.hasProgress
                    ? 'tadabbur-continue-meta'
                    : 'tadabbur-continue-meta tadabbur-continue-meta-muted'
                }
              >
                {snapshot.hadith.label}
              </span>
            </button>

            <button
              type="button"
              data-testid="hub-continue-masail"
              aria-label={`Continue Masail: ${snapshot.masail.label}`}
              onClick={() => onNavigateRelative(snapshot.masail.relativePath)}
              className="tadabbur-hub-card tadabbur-continue-card"
            >
              <div className="tadabbur-continue-top">
                <span className="tadabbur-continue-heading">Continue Masail</span>
                <ArrowRightIcon color={t.textMuted} />
              </div>
              <span
                className={
                  snapshot.masail.hasProgress
                    ? 'tadabbur-continue-meta'
                    : 'tadabbur-continue-meta tadabbur-continue-meta-muted'
                }
              >
                {snapshot.masail.label}
              </span>
            </button>
          </div>
        </section>

        {/* Row 3 — Saved Vaults Section (3 Separate Saved Cards) */}
        <section aria-labelledby="tadabbur-saved-heading" className="tadabbur-hub-section">
          <h2 id="tadabbur-saved-heading" className="tadabbur-hub-section-label">
            Saved
          </h2>
          <div className="tadabbur-saved-grid">
            <button
              type="button"
              data-testid="hub-saved-quran"
              aria-label={`Saved Quran, ${savedAyahs.count} saved${hasActiveMarkStop ? ', active daily stop set' : ''}`}
              onClick={() => onNavigateRelative('/saved/quran')}
              className="tadabbur-hub-card tadabbur-saved-card"
            >
              <div className="tadabbur-saved-icon-row">
                <BookmarkOutlineIcon color={t.textSecondary} />
                {hasActiveMarkStop ? (
                  <span
                    data-testid="hub-saved-quran-stop-dot"
                    title="Active daily stop set"
                    aria-hidden="true"
                    className="tadabbur-saved-gold-dot"
                  />
                ) : null}
              </div>
              <div className="tadabbur-saved-copy">
                <span className="tadabbur-saved-title">Saved Quran</span>
                <span data-testid="hub-saved-quran-count" className="tadabbur-saved-count">
                  {savedAyahs.count} saved
                </span>
              </div>
            </button>

            <button
              type="button"
              data-testid="hub-saved-hadith"
              aria-label={`Saved Hadith, ${savedHadiths.count} saved`}
              onClick={() => onNavigateRelative('/saved/hadith')}
              className="tadabbur-hub-card tadabbur-saved-card"
            >
              <div className="tadabbur-saved-icon-row">
                <BookmarkOutlineIcon color={t.textSecondary} />
              </div>
              <div className="tadabbur-saved-copy">
                <span className="tadabbur-saved-title">Saved Hadith</span>
                <span data-testid="hub-saved-hadith-count" className="tadabbur-saved-count">
                  {savedHadiths.count} saved
                </span>
              </div>
            </button>

            <button
              type="button"
              data-testid="hub-saved-masail"
              aria-label={`Saved Masail, ${savedMasail.count} saved`}
              onClick={() => onNavigateRelative('/saved/masail')}
              className="tadabbur-hub-card tadabbur-saved-card"
            >
              <div className="tadabbur-saved-icon-row">
                <BookmarkOutlineIcon color={t.textSecondary} />
              </div>
              <div className="tadabbur-saved-copy">
                <span className="tadabbur-saved-title">Saved Masail</span>
                <span data-testid="hub-saved-masail-count" className="tadabbur-saved-count">
                  {savedMasail.count} saved
                </span>
              </div>
            </button>
          </div>
        </section>
      </div>
    </div>
  );
};

export default TadabburHubScreen;
