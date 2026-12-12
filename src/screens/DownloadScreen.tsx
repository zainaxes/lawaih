import React, { useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../constants/encoreTheme';
import { LawaihMarkSvg } from '../components/encore/GlobalTopBar';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface ReleaseAsset {
  name: string;
  browser_download_url: string;
  size: number;
}

interface GithubReleaseData {
  tag_name?: string;
  html_url?: string;
  published_at?: string;
  assets?: ReleaseAsset[];
}

type PlatformKey = 'android' | 'ios' | 'windows' | 'macos' | 'linux' | 'ipados';

interface PlatformDownloadCard {
  key: PlatformKey;
  name: string;
  subtitle: string;
  icon: keyof typeof Ionicons.glyphMap;
  primaryPattern: RegExp;
  secondaryPattern?: RegExp;
  fallbackLabel: string;
  altLabel?: string;
  instructions: string;
}

const PLATFORMS: PlatformDownloadCard[] = [
  {
    key: 'android',
    name: 'Android',
    subtitle: 'Android 7.0+ · Phones & Tablets',
    icon: 'logo-android',
    primaryPattern: /\.apk$/i,
    secondaryPattern: /\.aab$/i,
    fallbackLabel: 'Download APK',
    altLabel: 'Play Store AAB',
    instructions: 'Supports background audio, Lock Screen controls, and local offline storage.',
  },
  {
    key: 'ios',
    name: 'iPhone (iOS)',
    subtitle: 'iOS 15.0+ · Background Audio & CarPlay',
    icon: 'logo-apple',
    primaryPattern: /\.ipa$/i,
    fallbackLabel: 'Download iOS IPA',
    instructions: 'Signed IPA for TestFlight / App Store or AltStore / SideStore installation.',
  },
  {
    key: 'ipados',
    name: 'iPadOS',
    subtitle: 'Adaptive 3-Column & Split View UI',
    icon: 'tablet-landscape-outline',
    primaryPattern: /\.ipa$/i,
    fallbackLabel: 'Download iPadOS IPA',
    instructions: 'Full Stage Manager, Apple Magic Keyboard shortcuts, and trackpad support.',
  },
  {
    key: 'windows',
    name: 'Windows',
    subtitle: 'Windows 10 & 11 (x64)',
    icon: 'logo-windows',
    primaryPattern: /setup.*\.exe$|\.exe$/i,
    secondaryPattern: /\.msi$/i,
    fallbackLabel: 'Download Installer (.exe)',
    altLabel: 'Enterprise (.msi)',
    instructions: 'System Tray background playback, Windows Media Controls, and auto-updates.',
  },
  {
    key: 'macos',
    name: 'macOS',
    subtitle: 'Apple Silicon (M1–M4) & Intel Universal',
    icon: 'laptop-outline',
    primaryPattern: /\.dmg$/i,
    fallbackLabel: 'Download Universal .dmg',
    instructions: 'macOS 11+ Universal binary with Now Playing integration and Menu Bar controls.',
  },
  {
    key: 'linux',
    name: 'Linux',
    subtitle: 'Ubuntu, Mint, Debian, Fedora (x86_64)',
    icon: 'terminal-outline',
    primaryPattern: /\.AppImage$/i,
    secondaryPattern: /\.deb$/i,
    fallbackLabel: 'Download AppImage',
    altLabel: 'Debian / Ubuntu (.deb)',
    instructions: 'MPRIS D-Bus lock-screen controls, Tray icon, and local library downloads.',
  },
];

function detectVisitorPlatform(): PlatformKey {
  if (typeof navigator === 'undefined') return 'android';
  const ua = (navigator.userAgent || '').toLowerCase();
  const maxTouch = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

  if (/ipad/.test(ua) || (/macintosh/.test(ua) && maxTouch > 1)) return 'ipados';
  if (/iphone|ipod/.test(ua)) return 'ios';
  if (/android/.test(ua)) return 'android';
  if (/win/.test(ua)) return 'windows';
  if (/mac/.test(ua)) return 'macos';
  if (/linux|x11/.test(ua)) return 'linux';
  return 'android';
}

function formatSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export const DownloadScreen: React.FC<{ onNavigate?: (path: string) => void }> = ({
  onNavigate,
}) => {
  const [release, setRelease] = useState<GithubReleaseData | null>(null);
  const [loading, setLoading] = useState(true);
  const detectedKey = useMemo(() => detectVisitorPlatform(), []);

  useEffect(() => {
    let active = true;
    fetch('https://api.github.com/repos/zainaxes/lawaih/releases/latest')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (active && data) setRelease(data);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (Platform.OS !== 'web') {
    return null;
  }

  const assets = release?.assets || [];
  const releasesFallbackUrl =
    release?.html_url || 'https://github.com/zainaxes/lawaih/releases/latest';

  const findAsset = (re?: RegExp) => (re ? assets.find((a) => re.test(a.name)) : undefined);
  const heroCard = PLATFORMS.find((p) => p.key === detectedKey) || PLATFORMS[0];
  const heroAsset = findAsset(heroCard.primaryPattern);

  return (
    <div
      style={{
        minHeight: '100%',
        backgroundColor: ENCORE.bgBase,
        color: ENCORE.textPrimary,
        padding: '32px 24px 72px',
        maxWidth: 1120,
        margin: '0 auto',
      }}
    >
      {/* Hero Banner */}
      <div
        style={{
          background: 'linear-gradient(135deg, #1E1F23 0%, #121212 100%)',
          border: '1px solid rgba(255,255,255,0.08)',
          borderRadius: 16,
          padding: '32px 28px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 24,
          marginBottom: 32,
        }}
      >
        <div style={{ maxWidth: 620 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <LawaihMarkSvg size={44} />
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: LAWAIH_TOKENS.accentPrimary,
                backgroundColor: 'rgba(52, 136, 136,0.12)',
                padding: '4px 10px',
                borderRadius: 9999,
              }}
            >
              Native Apps · {release?.tag_name || 'Latest Release'}
            </span>
          </div>
          <h1 style={{ fontSize: 32, fontWeight: 800, margin: '0 0 10px', lineHeight: 1.15 }}>
            Get Taffarus for {heroCard.name}
          </h1>
          <p style={{ color: ENCORE.textSecondary, fontSize: 15, margin: '0 0 22px', lineHeight: 1.55 }}>
            Listen to Quran Tilawat, Naat Sharif, Bayans, and read classical Sunni Kutub with true
            background playback, Lock Screen controls, offline device storage, and instant OTA
            updates. 100% free, zero ads.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 12 }}>
            <a
              href={heroAsset?.browser_download_url || releasesFallbackUrl}
              target={heroAsset ? undefined : '_blank'}
              rel="noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
                backgroundColor: LAWAIH_TOKENS.accentPrimary,
                color: LAWAIH_TOKENS.bgVoid,
                fontWeight: 800,
                fontSize: 14.5,
                padding: '12px 24px',
                borderRadius: 9999,
                textDecoration: 'none',
              }}
            >
              <Ionicons name="download-outline" size={18} color={LAWAIH_TOKENS.bgVoid} />
              <span>
                {heroCard.fallbackLabel}
                {heroAsset?.size ? ` (${formatSize(heroAsset.size)})` : ''}
              </span>
            </a>

            <a
              href={releasesFallbackUrl}
              target="_blank"
              rel="noreferrer"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                backgroundColor: 'rgba(255,255,255,0.08)',
                color: ENCORE.textPrimary,
                fontWeight: 600,
                fontSize: 13.5,
                padding: '11px 18px',
                borderRadius: 9999,
                textDecoration: 'none',
              }}
            >
              <span>All Releases & Checksums</span>
              <Ionicons name="open-outline" size={15} color="currentColor" />
            </a>
          </div>
        </div>

        <div
          style={{
            minWidth: 220,
            padding: 18,
            borderRadius: 12,
            backgroundColor: 'rgba(0,0,0,0.35)',
            border: '1px solid rgba(255,255,255,0.07)',
            fontSize: 13,
            color: ENCORE.textSecondary,
            lineHeight: 1.6,
          }}
        >
          <div style={{ color: ENCORE.textPrimary, fontWeight: 700, marginBottom: 6 }}>
            Detected Platform
          </div>
          <div>{heroCard.name}</div>
          <div style={{ fontSize: 12, opacity: 0.85, marginTop: 4 }}>{heroCard.instructions}</div>
        </div>
      </div>

      {/* All 6 Platforms Grid */}
      <h2 style={{ fontSize: 20, fontWeight: 800, margin: '0 0 16px' }}>All Supported Platforms</h2>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))',
          gap: 16,
        }}
      >
        {PLATFORMS.map((p) => {
          const primary = findAsset(p.primaryPattern);
          const secondary = findAsset(p.secondaryPattern);
          const isCurrent = p.key === detectedKey;

          return (
            <div
              key={p.key}
              style={{
                backgroundColor: ENCORE.bgElevated || LAWAIH_TOKENS.bgEditorial,
                border: isCurrent
                  ? '1px solid rgba(52, 136, 136,0.45)'
                  : '1px solid rgba(255,255,255,0.08)',
                borderRadius: 12,
                padding: 20,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 14,
              }}
            >
              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <Ionicons name={p.icon} size={22} color="#FFFFFF" />
                    <span style={{ fontSize: 17, fontWeight: 700 }}>{p.name}</span>
                  </div>
                  {isCurrent ? (
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: LAWAIH_TOKENS.accentPrimary,
                        backgroundColor: 'rgba(52, 136, 136,0.12)',
                        padding: '2px 8px',
                        borderRadius: 9999,
                      }}
                    >
                      Your Device
                    </span>
                  ) : null}
                </div>
                <div style={{ fontSize: 12.5, color: ENCORE.textSecondary, marginBottom: 8 }}>
                  {p.subtitle}
                </div>
                <div style={{ fontSize: 13, color: ENCORE.textSecondary, lineHeight: 1.45 }}>
                  {p.instructions}
                </div>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, paddingTop: 4 }}>
                <a
                  href={primary?.browser_download_url || releasesFallbackUrl}
                  target={primary ? undefined : '_blank'}
                  rel="noreferrer"
                  style={{
                    flex: 1,
                    minWidth: 150,
                    textAlign: 'center',
                    backgroundColor: isCurrent ? '#FFFFFF' : 'rgba(255,255,255,0.1)',
                    color: isCurrent ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                    fontWeight: 700,
                    fontSize: 13,
                    padding: '9px 14px',
                    borderRadius: 9999,
                    textDecoration: 'none',
                  }}
                >
                  {loading
                    ? p.fallbackLabel
                    : primary
                    ? `${p.fallbackLabel} · ${formatSize(primary.size)}`
                    : `${p.fallbackLabel} (GitHub)`}
                </a>

                {p.altLabel ? (
                  <a
                    href={secondary?.browser_download_url || releasesFallbackUrl}
                    target={secondary ? undefined : '_blank'}
                    rel="noreferrer"
                    style={{
                      textAlign: 'center',
                      backgroundColor: 'rgba(255,255,255,0.06)',
                      color: ENCORE.textSecondary,
                      fontWeight: 600,
                      fontSize: 12.5,
                      padding: '9px 12px',
                      borderRadius: 9999,
                      textDecoration: 'none',
                    }}
                  >
                    {p.altLabel}
                  </a>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>

      {onNavigate ? (
        <div style={{ marginTop: 28, textAlign: 'center' }}>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            style={{
              background: 'transparent',
              border: 'none',
              color: ENCORE.textSecondary,
              fontSize: 13.5,
              fontWeight: 600,
              cursor: 'pointer',
              textDecoration: 'underline',
            }}
          >
            Continue using Taffarus Web Player
          </button>
        </div>
      ) : null}
    </div>
  );
};
