import React, { useEffect, useRef, useState } from 'react';
import { Image, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../../constants/encoreTheme';

const LAWAIH_MARK_NATIVE = require('../../assets/images/lawaih-logo.png');

interface GlobalTopBarProps {
  isHome: boolean;
  isLamhat?: boolean;
  searchQuery: string;
  canGoBack: boolean;
  canGoForward: boolean;
  onGoHome: () => void;
  onGoBack: () => void;
  onGoForward: () => void;
  onSearchChange: (q: string) => void;
  onOpenBrowse: () => void;
  onOpenSettings: () => void;
  onOpenLamhat?: () => void;
  onInstallApp: () => void;
  isInstalled?: boolean;
  searchInputRef?: React.RefObject<HTMLInputElement | null>;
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
  isLamhat = false,
  searchQuery,
  canGoBack,
  canGoForward,
  onGoHome,
  onGoBack,
  onGoForward,
  onSearchChange,
  onOpenBrowse,
  onOpenSettings,
  onOpenLamhat,
  onInstallApp,
  isInstalled = false,
  searchInputRef,
}) => {
  const localRef = useRef<HTMLInputElement | null>(null);
  const inputRef = searchInputRef || localRef;
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKeyDown = (e: KeyboardEvent) => {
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

  return (
    <header
      style={{
        height: 64,
        padding: '8px 16px',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: ENCORE.bgBlack,
        flexShrink: 0,
        gap: 12,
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
          onClick={(e) => {
            e.preventDefault();
            onGoHome();
          }}
          className="encore-icon-hover"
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
          aria-label="Go back"
          disabled={!canGoBack}
          onClick={onGoBack}
          className="encore-icon-hover"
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
          aria-label="Go forward"
          disabled={!canGoForward}
          onClick={onGoForward}
          className="encore-icon-hover"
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
          onClick={onGoHome}
          className="encore-home-btn"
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

        {onOpenLamhat ? (
          <button
            type="button"
            aria-label="Lamhat Clips"
            title="Lamhat · Vertical Clips"
            onClick={onOpenLamhat}
            className="encore-home-btn"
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
            onFocus={() => setFocused(true)}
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
              onClick={() => onSearchChange('')}
              className="encore-icon-hover"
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
              aria-label="Browse categories"
              onClick={onOpenBrowse}
              className="encore-icon-hover"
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

      {/* Right: Install App + Settings Gear (280px) */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: 10,
          width: 280,
          flexShrink: 0,
        }}
      >
        {!isInstalled ? (
          <button
            type="button"
            onClick={onInstallApp}
            className="encore-icon-hover"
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
            <span>Install App</span>
          </button>
        ) : null}

        <button
          type="button"
          aria-label="Settings"
          onClick={onOpenSettings}
          className="encore-home-btn"
          style={{
            width: 36,
            height: 36,
            borderRadius: '50%',
            backgroundColor: ENCORE.bgElevated,
            border: 'none',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: ENCORE.textSecondary,
            transition: 'background-color 150ms ease',
          }}
        >
          <Ionicons name="settings-outline" size={18} color={ENCORE.textPrimary} />
        </button>
      </div>
    </header>
  );
};
