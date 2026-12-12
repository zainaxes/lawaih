/**
 * Taffarus Tadabbur — Phase C Hadith Mount Shell (/tadabbur/hadith/*)
 *
 * Clean, minimal mount point with header, back navigation to Tadabbur Hub,
 * and direct access to Saved Hadith so Phase C (3-portion Hadith library)
 * drops straight in without refactoring Phase A.
 */

import React from 'react';
import type { TadabburColorScheme } from '../tadabburState';
import { useContinueStrip, useSavedHadiths } from '../vaults/useTadabburVaults';

export interface HadithPlaceholderShellProps {
  theme: TadabburColorScheme;
  bookSlug?: string;
  hadithNumber?: string;
  onBackToHub: () => void;
  onNavigateRelative: (relativePath: string) => void;
}

const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";

export const HadithPlaceholderShell: React.FC<HadithPlaceholderShellProps> = ({
  theme,
  bookSlug,
  hadithNumber,
  onBackToHub,
  onNavigateRelative,
}) => {
  const isLight = theme === 'light';
  const bg = isLight ? '#FAF9F6' : '#141416';
  const surface = isLight ? '#FFFFFF' : '#1C1D20';
  const border = isLight ? 'rgba(17, 18, 18, 0.08)' : 'rgba(255, 255, 255, 0.08)';
  const heading = isLight ? '#111212' : '#F4F4F5';
  const secondary = isLight ? '#4E5252' : '#B3BABA';
  const muted = isLight ? '#727676' : '#8E9696';

  const savedHadiths = useSavedHadiths();
  const { snapshot } = useContinueStrip();

  return (
    <div
      data-testid="hadith-placeholder-shell"
      style={{
        flex: 1,
        minHeight: 0,
        width: '100%',
        overflowY: 'auto',
        backgroundColor: bg,
        color: heading,
        fontFamily: SANS_FONT,
        padding: '20px clamp(16px, 4vw, 32px) calc(24px + env(safe-area-inset-bottom, 0px))',
        boxSizing: 'border-box',
      }}
    >
      <div style={{ maxWidth: 880, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 24 }}>
        <header
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <button
              type="button"
              data-testid="hadith-shell-back-hub"
              aria-label="Back to Tadabbur Hub"
              onClick={onBackToHub}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                height: 36,
                padding: '0 10px 0 6px',
                borderRadius: 8,
                border: `1px solid ${border}`,
                background: 'transparent',
                color: secondary,
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <span aria-hidden="true">←</span>
              <span>Tadabbur</span>
            </button>
            <h1 style={{ margin: 0, fontSize: 22, fontWeight: 700, letterSpacing: '-0.02em', color: heading }}>
              Hadith
            </h1>
          </div>

          <button
            type="button"
            data-testid="hadith-shell-open-saved"
            onClick={() => onNavigateRelative('/saved/hadith')}
            style={{
              height: 34,
              padding: '0 12px',
              borderRadius: 8,
              border: `1px solid ${border}`,
              backgroundColor: surface,
              color: secondary,
              fontSize: 12.5,
              fontWeight: 500,
              cursor: 'pointer',
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
            }}
          >
            Saved ({savedHadiths.count})
          </button>
        </header>

        <section
          style={{
            padding: '28px 24px',
            borderRadius: 12,
            border: `1px solid ${border}`,
            backgroundColor: surface,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <h2 style={{ margin: 0, fontSize: 17, fontWeight: 600, color: heading }}>
            Prophetic Traditions Library
          </h2>
          <p style={{ margin: 0, fontSize: 14, lineHeight: 1.6, color: secondary, maxWidth: 580 }}>
            Verified Sihah Sitta collections, chapter browsing, and classical Sunni gradings mount cleanly here in the next release.
          </p>
          {bookSlug && hadithNumber ? (
            <p style={{ margin: '4px 0 0', fontSize: 13, color: muted }}>
              Requested deep link: {bookSlug} · Hadith #{hadithNumber}
            </p>
          ) : snapshot.hadith.hasProgress ? (
            <p style={{ margin: '4px 0 0', fontSize: 13, color: muted }}>
              Last location: {snapshot.hadith.label}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
};

export default HadithPlaceholderShell;
