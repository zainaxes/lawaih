/**
 * Lawaih Tadabbur — Subpath-Agnostic Hub Router
 *
 * Supports running both:
 *  - Embedded inside Lawaih Explore at `/tadabbur/*` (default `basePath = '/tadabbur'`)
 *  - Spun off standalone at root `/*` (`basePath = '/'`)
 *
 * Routes:
 *  - `/`                         -> TadabburHubScreen (3-row minimal dashboard)
 *  - `/quran`                    -> Existing TadabburQuranReader (restores via resolveStartupTarget)
 *  - `/quran/:surah/:ayah?`      -> Existing TadabburQuranReader at exact Surah/Ayah
 *  - `/:surah/:ayah?`            -> Legacy / 20-hour reminder deep-link straight to Mushaf
 *  - `/hadith` & `/hadith/*`     -> HadithPlaceholderShell (Phase C mount point)
 *  - `/masail` & `/masail/*`     -> MasailPlaceholderShell (Phase B mount point)
 *  - `/saved/:vaultType`         -> SavedVaultScreen ('quran' | 'hadith' | 'masail')
 *
 * Zero Mushaf Layout Regression:
 *  - Never wraps `<TadabburQuranReader />` in an extra `overflow-y: auto` container.
 */

import React, { useCallback, useMemo } from 'react';
import { TADABBUR_PALETTE, type TadabburColorScheme } from '../tadabburState';
import { useSavedAyahs } from '../vaults/useTadabburVaults';
import { TadabburHubScreen } from './TadabburHubScreen';
import { SavedVaultScreen } from './SavedVaultScreen';
import { HadithPlaceholderShell } from './HadithPlaceholderShell';
import { MasailPlaceholderShell } from './MasailPlaceholderShell';
import { TadabburQuranReader } from '../TadabburQuranReader';
import { TadabburGuideSpace } from '../TadabburGuideSpace';
import type { GuideAttachedContext } from '../guideStreamClient';
import {
  joinTadabburPath,
  parseTadabburHubRoute,
  type TadabburHubRoute,
} from './routeParser';

export { joinTadabburPath, parseTadabburHubRoute, type TadabburHubRoute };

export interface TadabburRouterProps {
  basePath?: string;
  subPath?: string;
  theme: TadabburColorScheme;
  onToggleTheme: () => void;
  onNavigateApp?: (path: string) => void;
  onExitToHost: () => void;
  onAskGuide: (ctx: GuideAttachedContext) => void;
  onPauseHostAudio?: () => Promise<void> | void;
}

const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";

export const TadabburRouter: React.FC<TadabburRouterProps> = ({
  basePath = '/tadabbur',
  subPath = '/',
  theme,
  onToggleTheme,
  onNavigateApp,
  onExitToHost,
  onAskGuide,
  onPauseHostAudio,
}) => {
  const palette = TADABBUR_PALETTE[theme];
  const savedAyahs = useSavedAyahs();
  const isEmbedded = basePath !== '/' && Boolean(basePath);

  const route = useMemo(() => {
    const search = typeof window !== 'undefined' ? window.location.search : '';
    return parseTadabburHubRoute(subPath, search);
  }, [subPath]);

  const navigateRelative = useCallback(
    (relativePath: string) => {
      const target = joinTadabburPath(basePath, relativePath);
      if (onNavigateApp) {
        onNavigateApp(target);
      } else if (typeof window !== 'undefined') {
        window.history.pushState(null, '', target);
        window.dispatchEvent(new PopStateEvent('popstate'));
      }
    },
    [basePath, onNavigateApp]
  );

  const handleBackToHub = useCallback(() => {
    navigateRelative('/');
  }, [navigateRelative]);

  const handleBackToExplore = useCallback(() => {
    if (onNavigateApp && isEmbedded) {
      onNavigateApp('/explore');
    } else {
      onExitToHost();
    }
  }, [onNavigateApp, isEmbedded, onExitToHost]);

  return (
    <div
      data-testid="tadabbur-shell"
      data-theme={theme}
      data-route-kind={route.kind}
      style={{
        height: isEmbedded ? '100%' : '100dvh',
        flex: 1,
        minHeight: 0,
        width: '100%',
        backgroundColor: palette.bg,
        color: palette.text,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        fontFamily: SANS_FONT,
        transition: 'background-color 180ms ease, color 180ms ease',
      }}
    >
      {route.kind === 'hub' ? (
        <TadabburHubScreen
          theme={theme}
          isEmbedded={isEmbedded}
          onBackToExplore={handleBackToExplore}
          onNavigateRelative={navigateRelative}
          onToggleTheme={onToggleTheme}
        />
      ) : route.kind === 'saved' ? (
        <SavedVaultScreen
          vaultType={route.vaultType}
          theme={theme}
          onBackToHub={handleBackToHub}
          onNavigateRelative={navigateRelative}
        />
      ) : route.kind === 'hadith' ? (
        <HadithPlaceholderShell
          theme={theme}
          bookSlug={route.bookSlug}
          hadithNumber={route.hadithNumber}
          onBackToHub={handleBackToHub}
          onNavigateRelative={navigateRelative}
        />
      ) : route.kind === 'masail' ? (
        <MasailPlaceholderShell
          theme={theme}
          maslaId={route.maslaId}
          onBackToHub={handleBackToHub}
          onNavigateRelative={navigateRelative}
        />
      ) : route.kind === 'guide' ? (
        <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <TadabburGuideSpace theme={theme} />
        </div>
      ) : (
        /* Quran Mushaf Route — Zero extra overflow-y wrapper! */
        <>
          <header
            style={{
              height: 50,
              flexShrink: 0,
              padding: '0 clamp(14px, 3vw, 28px)',
              borderBottom: `1px solid ${palette.border}`,
              backgroundColor: palette.bg,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              boxSizing: 'border-box',
            }}
          >
            <button
              type="button"
              data-testid="tadabbur-back-hub"
              aria-label="Back to Tadabbur Hub"
              onClick={handleBackToHub}
              style={{
                background: 'transparent',
                border: 'none',
                padding: '6px 4px',
                color: palette.textSecondary,
                fontSize: 13,
                fontWeight: 500,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                whiteSpace: 'nowrap',
              }}
            >
              <span aria-hidden="true">←</span>
              <span>Tadabbur</span>
            </button>

            <span
              style={{
                fontSize: 13.5,
                fontWeight: 600,
                color: palette.text,
                letterSpacing: '-0.01em',
                whiteSpace: 'nowrap',
              }}
            >
              Quran
            </span>

            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                data-testid="mushaf-header-saved-link"
                aria-label={`Open Saved Quran (${savedAyahs.count} saved)`}
                onClick={() => navigateRelative('/saved/quran')}
                style={{
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: `1px solid ${palette.border}`,
                  backgroundColor: 'transparent',
                  color: palette.textSecondary,
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: 'pointer',
                  fontVariantNumeric: 'tabular-nums',
                  whiteSpace: 'nowrap',
                }}
              >
                Saved ({savedAyahs.count})
              </button>

              <button
                type="button"
                data-testid="tadabbur-theme-toggle"
                aria-label={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
                onClick={onToggleTheme}
                style={{
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: `1px solid ${palette.border}`,
                  backgroundColor: palette.surface,
                  color: palette.textSecondary,
                  fontSize: 12,
                  fontWeight: 500,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  whiteSpace: 'nowrap',
                }}
              >
                <span
                  aria-hidden="true"
                  style={{
                    width: 8,
                    height: 8,
                    borderRadius: 99,
                    border: `1.5px solid ${palette.textSecondary}`,
                    backgroundColor: theme === 'dark' ? 'transparent' : palette.text,
                  }}
                />
                <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>
            </div>
          </header>

          {/* Direct flex child with overflow: hidden — zero outer scroll trap */}
          <main
            style={{
              flex: 1,
              minHeight: 0,
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              overflow: 'hidden',
            }}
          >
            <TadabburQuranReader
              theme={theme}
              initialSurah={route.surah}
              initialAyah={route.ayah}
              initialPage={route.page}
              fromReminder={route.fromReminder}
              onAskGuide={onAskGuide}
              onPauseHostAudio={onPauseHostAudio}
            />
          </main>
        </>
      )}
    </div>
  );
};

export default TadabburRouter;
