import React, { useEffect, useRef, useState } from 'react';
import { Image, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE, Z_INDEX } from '../../constants/encoreTheme';
import { getPlatform, isTauriDesktop } from '../../platform/detect';
import { LAWAIH_TOKENS } from '../../theme/tokens';

const LAWAIH_MARK_NATIVE = require('../../assets/images/lawaih-logo.png');

interface GlobalTopBarProps {
  isHome: boolean;
  isExplore?: boolean;
  isLamhat?: boolean;
  searchQuery: string;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoHome: () => void;
  onOpenExplore?: () => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onSearchChange: (q: string) => void;
  onOpenBrowse: () => void;
  onOpenSettings: () => void;
  onOpenCompanionTools?: () => void;
  onOpenLawaihPlus?: () => void;
  onNavigate?: (path: string) => void;
  onOpenLamhat?: () => void;
  onInstallApp: () => void;
  isInstalled?: boolean;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
  profileMenuOpen?: boolean;
  onToggleProfileMenu?: () => void;
  onClosePopover?: () => void;
}

export const LawaihMarkSvg: React.FC<{ size?: number }> = ({ size = 36 }) => {
  if (Platform.OS === 'web') {
    return (
      <img
        src="/logo-mark.png"
        alt="Lawaih"
        width={size}
        height={size}
        draggable={false}
        decoding="async"
        style={{
          width: size,
          height: size,
          objectFit: 'contain',
          display: 'block',
          userSelect: 'none',
          pointerEvents: 'none',
          flexShrink: 0,
        }}
      />
    );
  }
  return (
    <Image
      source={LAWAIH_MARK_NATIVE}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessibilityLabel="Lawaih"
    />
  );
};

export const GlobalTopBar: React.FC<GlobalTopBarProps> = ({
  isHome,
  isExplore = false,
  isLamhat = false,
  searchQuery,
  canGoBack,
  canGoForward,
  onGoHome,
  onOpenExplore,
  onGoBack,
  onGoForward,
  onSearchChange,
  onOpenBrowse,
  onOpenSettings,
  onOpenCompanionTools,
  onOpenLawaihPlus,
  onNavigate,
  onOpenLamhat,
  onInstallApp,
  isInstalled = false,
  searchInputRef,
  profileMenuOpen,
  onToggleProfileMenu,
  onClosePopover,
}) => {
  const [localProfileMenuOpen, setLocalProfileMenuOpen] = useState(false);
  const isProfileOpen = profileMenuOpen ?? localProfileMenuOpen;
  const toggleProfileMenu = () => {
    if (onToggleProfileMenu) {
      onToggleProfileMenu();
    } else {
      setLocalProfileMenuOpen((v) => !v);
    }
  };
  const closeProfileMenu = () => {
    if (onClosePopover) {
      onClosePopover();
    } else {
      setLocalProfileMenuOpen(false);
    }
  };

  const localRef = useRef<HTMLInputElement | null>(null);
  const inputRef = searchInputRef || localRef;
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (
        e.key === '/' &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA'
      ) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [inputRef]);

  if (Platform.OS !== 'web') return null;

  const isMacDesktop = isTauriDesktop() && getPlatform() === 'macos';
  const isProdMainHost =
    typeof window !== 'undefined' &&
    window.location.hostname.toLowerCase() === 'lawaih.zainaxes.com';

  return (
    <header
      data-tauri-drag-region={isTauriDesktop() ? '' : undefined}
      style={{
        minHeight: 'calc(64px + var(--sat))',
        paddingTop: 'max(8px, var(--sat))',
        paddingBottom: 8,
        paddingLeft: isMacDesktop
          ? 'max(80px, env(safe-area-inset-left))'
          : 'max(16px, env(safe-area-inset-left))',
        paddingRight: 'max(16px, env(safe-area-inset-right))',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: ENCORE.bgBlack,
        flexShrink: 0,
        gap: 12,
        position: 'relative',
        zIndex: Z_INDEX.STICKY_HEADER,
      }}
    >
      {/* Left: Logo + History Arrows (280px) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          width: 280,
          flexShrink: 0,
        }}
      >
        <a
          href="/"
          aria-label="Lawaih Home"
          title="Lawaih Home"
          data-tooltip="Lawaih Home"
          data-tooltip-align="left"
          onClick={(e) => {
            e.preventDefault();
            closeProfileMenu();
            onGoHome();
          }}
          className="encore-icon-hover lawaih-tooltip"
          style={{
            marginLeft: 6,
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            textDecoration: 'none',
            flexShrink: 0,
            transition: 'transform 160ms ease, opacity 160ms ease',
          }}
        >
          <LawaihMarkSvg size={38} />
        </a>

        <button
          type="button"
          aria-label="Back"
          title="Back"
          data-tooltip="Back"
          disabled={!canGoBack}
          onClick={() => {
            closeProfileMenu();
            onGoBack();
          }}
          className="encore-icon-hover lawaih-tooltip"
          style={{
            width: 32,
            height: 32,
            borderRadius: '50%',
            backgroundColor: ENCORE.bgBase,
            border: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: ENCORE.textSecondary,
            cursor: canGoBack ? 'pointer' : 'not-allowed',
            opacity: canGoBack ? 1 : 0.45,
            marginLeft: 8,
          }}
        >
          <Ionicons name="chevron-back" size={18} color="currentColor" />
        </button>

        <button
          type="button"
          aria-label="Forward"
          title="Forward"
          data-tooltip="Forward"
          disabled={!canGoForward}
          onClick={() => {
            closeProfileMenu();
            onGoForward();
          }}
          className="encore-icon-hover lawaih-tooltip"
          style={{
            width: 32,
            height: 32,
            borderRadius: '50%',
            backgroundColor: ENCORE.bgBase,
            border: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: ENCORE.textSecondary,
            cursor: canGoForward ? 'pointer' : 'not-allowed',
            opacity: canGoForward ? 1 : 0.45,
          }}
        >
          <Ionicons name="chevron-forward" size={18} color="currentColor" />
        </button>
      </div>

      {/* Center: Home Circle + Global Pill Search Bar (max-width 530px) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          flex: 1,
          maxWidth: 530,
          justifyContent: 'center',
          minWidth: 0,
        }}
      >
        <button
          type="button"
          aria-label="Home"
          title="Home"
          data-tooltip="Home"
          onClick={() => {
            closeProfileMenu();
            onGoHome();
          }}
          className="encore-home-btn lawaih-tooltip"
          style={{
            width: 48,
            height: 48,
            borderRadius: '50%',
            backgroundColor: ENCORE.bgElevated,
            border: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
            cursor: 'pointer',
            transition: 'background-color 150ms ease, transform 150ms ease',
          }}
        >
          <Ionicons
            name={isHome ? 'home' : 'home-outline'}
            size={23}
            color={isHome ? ENCORE.textPrimary : ENCORE.textSecondary}
          />
        </button>

        {onOpenExplore ? (
          <button
            type="button"
            aria-label="Explore · Charts, New Releases & Moods"
            title="Explore"
            data-tooltip="Explore"
            onClick={() => {
              closeProfileMenu();
              onOpenExplore();
            }}
            className="encore-home-btn lawaih-tooltip"
            style={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              backgroundColor: isExplore ? LAWAIH_TOKENS.bgCharcoal : ENCORE.bgElevated,
              border: isExplore ? '1px solid rgba(111, 179, 179, 0.35)' : 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              cursor: 'pointer',
              transition: 'background-color 150ms ease, transform 150ms ease',
            }}
          >
            <Ionicons
              name={isExplore ? 'compass' : 'compass-outline'}
              size={23}
              color={isExplore ? LAWAIH_TOKENS.accentPrimaryHover : ENCORE.textSecondary}
            />
          </button>
        ) : null}

        {onOpenLamhat ? (
          <button
            type="button"
            aria-label="Lamhat · Vertical Clips"
            title="Lamhat · Vertical Clips"
            data-tooltip="Lamhat · Vertical Clips"
            onClick={() => {
              closeProfileMenu();
              onOpenLamhat();
            }}
            className="encore-home-btn lawaih-tooltip"
            style={{
              width: 48,
              height: 48,
              borderRadius: '50%',
              backgroundColor: ENCORE.bgElevated,
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
              cursor: 'pointer',
              transition: 'background-color 150ms ease, transform 150ms ease',
            }}
          >
            <Ionicons
              name={isLamhat ? 'play-circle' : 'play-circle-outline'}
              size={24}
              color={isLamhat ? ENCORE.textPrimary : ENCORE.textSecondary}
            />
          </button>
        ) : null}

        <div
          className="encore-search-pill"
          style={{
            flex: 1,
            height: 48,
            borderRadius: 500,
            backgroundColor: ENCORE.bgElevated,
            padding: '0 14px',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            border: '2px solid transparent',
            transition: 'background-color 150ms ease, border-color 150ms ease',
            minWidth: 0,
          }}
        >
          <Ionicons
            name="search"
            size={20}
            color={focused ? ENCORE.textPrimary : ENCORE.textSecondary}
          />
          <input
            ref={inputRef as any}
            type="text"
            value={searchQuery}
            onFocus={() => {
              setFocused(true);
              closeProfileMenu();
            }}
            onBlur={() => setFocused(false)}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="What do you want to listen to?"
            aria-label="Search Quran, bayans, naats, scholars, and Sunni books"
            style={{
              flex: 1,
              minWidth: 0,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: ENCORE.textPrimary,
              fontSize: 15,
              fontWeight: 400,
            }}
          />
          <div
            style={{
              width: 1,
              height: 22,
              backgroundColor: '#7C7C7C',
              flexShrink: 0,
            }}
          />
          {searchQuery.trim().length > 0 ? (
            <button
              type="button"
              aria-label="Clear search"
              title="Clear search"
              data-tooltip="Clear search"
              onClick={() => onSearchChange('')}
              className="encore-icon-hover lawaih-tooltip"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: ENCORE.textSecondary,
              }}
            >
              <Ionicons name="close" size={20} color="currentColor" />
            </button>
          ) : (
            <button
              type="button"
              aria-label="Browse Categories"
              title="Browse Categories"
              data-tooltip="Browse Categories"
              onClick={() => {
                closeProfileMenu();
                onOpenBrowse();
              }}
              className="encore-icon-hover lawaih-tooltip"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                color: ENCORE.textSecondary,
              }}
            >
              <Ionicons name="albums-outline" size={20} color="currentColor" />
            </button>
          )}
        </div>
      </div>

      {/* Right: Prayer-Time Pill + Install App + Profile/Settings Menu */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 10,
          width: 320,
          flexShrink: 0,
        }}
      >
        {onOpenCompanionTools ? (
          <button
            type="button"
            aria-label="Salah & Tools"
            title="Salah & Tools"
            data-tooltip="Salah & Tools"
            onClick={() => {
              closeProfileMenu();
              onOpenCompanionTools();
            }}
            className="encore-icon-hover lawaih-tooltip"
            style={{
              height: 32,
              padding: '0 12px',
              borderRadius: 9999,
              border: '1px solid rgba(255,255,255,0.12)',
              backgroundColor: ENCORE.bgElevated,
              color: ENCORE.textSecondary,
              fontSize: 12,
              fontWeight: 700,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <Ionicons name="moon-outline" size={14} color="currentColor" />
            <span>Salah &amp; Tools</span>
          </button>
        ) : null}

        {!isInstalled ? (
          <button
            type="button"
            aria-label="Install App"
            title="Install App"
            data-tooltip="Install App"
            onClick={() => {
              closeProfileMenu();
              onInstallApp();
            }}
            className="encore-icon-hover lawaih-tooltip"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: 'transparent',
              border: 'none',
              color: ENCORE.textSecondary,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
              padding: '6px 8px',
              whiteSpace: 'nowrap',
              transition: 'color 150ms ease, transform 150ms ease',
            }}
          >
            <Ionicons name="arrow-down-circle-outline" size={16} color="currentColor" />
            <span>Install</span>
          </button>
        ) : null}

        <div data-lawaih-popover-root="profile" style={{ position: 'relative' }}>
          <button
            type="button"
            aria-label="Account"
            title="Account"
            data-tooltip="Account"
            data-tooltip-align="right"
            aria-haspopup="menu"
            aria-expanded={isProfileOpen}
            onClick={toggleProfileMenu}
            className="encore-home-btn lawaih-tooltip"
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              backgroundColor: isProfileOpen ? ENCORE.bgCharcoal : ENCORE.bgElevated,
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: isProfileOpen ? ENCORE.textPrimary : ENCORE.textSecondary,
              transition: 'background-color 150ms ease',
            }}
          >
            <Ionicons name="person-circle-outline" size={20} color="currentColor" />
          </button>

          {isProfileOpen ? (
            <div
              role="menu"
              aria-label="Account menu"
              style={{
                position: 'absolute',
                top: 44,
                right: 0,
                width: 244,
                backgroundColor: ENCORE.bgCharcoal,
                borderRadius: ENCORE.radiusCard,
                padding: 4,
                boxShadow: '0 16px 32px rgba(0,0,0,0.6)',
                border: `1px solid ${ENCORE.borderSubtle}`,
                zIndex: Z_INDEX.POPOVER_MENU,
              }}
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeProfileMenu();
                  onNavigate?.('/recap');
                }}
                className="encore-sidebar-row"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: 4,
                  border: 'none',
                  background: 'transparent',
                  color: ENCORE.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="bar-chart-outline" size={17} color="#B3B3B3" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>Reflection Recap</div>
                  <div style={{ fontSize: 11, color: ENCORE.textSecondary }}>
                    Your listening journey
                  </div>
                </div>
              </button>

              {isProdMainHost ? (
                <a
                  href="https://creator.lawaih.zainaxes.com/dashboard"
                  target="_blank"
                  rel="noopener noreferrer"
                  role="menuitem"
                  onClick={closeProfileMenu}
                  className="encore-sidebar-row"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 4,
                    border: 'none',
                    background: 'transparent',
                    color: ENCORE.textPrimary,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    textAlign: 'left',
                    textDecoration: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <Ionicons name="analytics-outline" size={17} color="#B3B3B3" />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>Lawaih for Creators</div>
                    <div style={{ fontSize: 11, color: ENCORE.textSecondary }}>
                      Creator portal &amp; uploads
                    </div>
                  </div>
                  <Ionicons name="open-outline" size={14} color={ENCORE.textSubdued} />
                </a>
              ) : (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeProfileMenu();
                    onNavigate?.('/creators/dashboard');
                  }}
                  className="encore-sidebar-row"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 4,
                    border: 'none',
                    background: 'transparent',
                    color: ENCORE.textPrimary,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <Ionicons name="analytics-outline" size={17} color="#B3B3B3" />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>Lawaih for Creators</div>
                    <div style={{ fontSize: 11, color: ENCORE.textSecondary }}>
                      Creator portal &amp; uploads
                    </div>
                  </div>
                </button>
              )}

              {onOpenLawaihPlus ? (
                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    closeProfileMenu();
                    onOpenLawaihPlus();
                  }}
                  className="encore-sidebar-row"
                  style={{
                    width: '100%',
                    padding: '10px 12px',
                    borderRadius: 4,
                    border: 'none',
                    background: 'transparent',
                    color: ENCORE.textPrimary,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    textAlign: 'left',
                    cursor: 'pointer',
                  }}
                >
                  <Ionicons name="sparkles-outline" size={17} color="#B3B3B3" />
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontSize: 13, fontWeight: 700 }}>Lawaih Plus</div>
                    <div style={{ fontSize: 11, color: ENCORE.textSecondary }}>Coming soon</div>
                  </div>
                </button>
              ) : null}

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  closeProfileMenu();
                  onOpenSettings();
                }}
                className="encore-sidebar-row"
                style={{
                  width: '100%',
                  padding: '10px 12px',
                  borderRadius: 4,
                  border: 'none',
                  background: 'transparent',
                  color: ENCORE.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  textAlign: 'left',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="settings-outline" size={17} color="#B3B3B3" />
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>Settings</div>
                  <div style={{ fontSize: 11, color: ENCORE.textSecondary }}>
                    Playback &amp; preferences
                  </div>
                </div>
              </button>
            </div>
          ) : null}
        </div>
      </div>
    </header>
  );
};
