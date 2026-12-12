import React, { useEffect, useMemo, useState } from 'react';
import { Platform, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../constants/encoreTheme';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface DownloadPageProps {
  onNavigate: (path: string) => void;
}

interface ReleaseManifest {
  version?: string;
  android?: { apk_url?: string; version_code?: number };
  platforms?: {
    'windows-x86_64'?: { url?: string };
    'darwin-universal'?: { url?: string };
    'linux-x86_64'?: { url?: string; deb_url?: string };
  };
}

type DetectedOS = 'android' | 'windows' | 'macos' | 'linux' | 'ios' | 'other';

function detectVisitorOS(): DetectedOS {
  if (typeof navigator === 'undefined') return 'other';
  const ua = navigator.userAgent || '';
  if (/Android/i.test(ua)) return 'android';
  if (/iPhone|iPad|iPod/i.test(ua)) return 'ios';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macos';
  if (/Linux/i.test(ua)) return 'linux';
  return 'other';
}

export const DownloadPage: React.FC<DownloadPageProps> = ({ onNavigate }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const pwa = usePWAInstall();
  const [installFeedback, setInstallFeedback] = useState<string | null>(null);
  const [manifest, setManifest] = useState<ReleaseManifest | null>(null);

  const detectedOS = useMemo(() => detectVisitorOS(), []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    fetch('https://taffarus.com/releases/latest.json')
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setManifest(data);
      })
      .catch(() => {});
  }, []);

  const handleInstallClick = async () => {
    const result = await pwa.install();
    if (result === 'accepted') {
      setInstallFeedback('Taffarus has been installed to your device.');
    } else if (result === 'dismissed') {
      setInstallFeedback('Installation dismissed. You can install anytime from your browser menu.');
    } else {
      setInstallFeedback('Use your browser menu ("Install app" or "Add to Home Screen") to install Taffarus.');
    }
  };

  if (Platform.OS !== 'web') {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: LAWAIH_TOKENS.bgVoid }}
        contentContainerStyle={{ padding: 20, gap: 14 }}
      >
        <Text style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 24, fontWeight: '800' }}>
          Download Taffarus App
        </Text>
        <Text style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 14 }}>
          You are using the native Taffarus mobile experience.
        </Text>
      </ScrollView>
    );
  }

  const androidUrl =
    manifest?.android?.apk_url ||
    'https://github.com/zainaxes/lawaih/releases/latest/download/Lawaih-Android.apk';
  const windowsUrl =
    manifest?.platforms?.['windows-x86_64']?.url ||
    'https://github.com/zainaxes/lawaih/releases/latest';
  const macUrl =
    manifest?.platforms?.['darwin-universal']?.url ||
    'https://github.com/zainaxes/lawaih/releases/latest';
  const linuxUrl =
    manifest?.platforms?.['linux-x86_64']?.url ||
    'https://github.com/zainaxes/lawaih/releases/latest';

  const platformCards = [
    {
      id: 'android' as const,
      icon: 'logo-android' as const,
      title: 'Android APK',
      subtitle: 'Android 7.0+ · Lock-screen controls & 2 Home Widgets',
      url: androidUrl,
      cta: 'Download Signed APK',
    },
    {
      id: 'windows' as const,
      icon: 'logo-windows' as const,
      title: 'Windows Desktop',
      subtitle: 'Windows 10/11 (x64 Installer) · 1-Click Auto-Update',
      url: windowsUrl,
      cta: 'Download for Windows',
    },
    {
      id: 'macos' as const,
      icon: 'logo-apple' as const,
      title: 'macOS Universal',
      subtitle: 'Apple Silicon & Intel (.dmg) · 1-Click Auto-Update',
      url: macUrl,
      cta: 'Download for macOS',
    },
    {
      id: 'linux' as const,
      icon: 'terminal-outline' as const,
      title: 'Linux Desktop',
      subtitle: 'AppImage & .deb · 1-Click Auto-Update',
      url: linuxUrl,
      cta: 'Download for Linux',
    },
  ];

  const primaryCard = platformCards.find((c) => c.id === detectedOS);

  return (
    <div
      style={{
        minHeight: '100%',
        backgroundColor: LAWAIH_TOKENS.bgVoid,
        padding: isDesktop ? '48px 32px 84px' : '28px 16px 132px',
        boxSizing: 'border-box',
      }}
    >
      <div
        style={{
          maxWidth: 860,
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
        }}
      >
        <header style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <h1
            style={{
              margin: 0,
              color: LAWAIH_TOKENS.textHeading,
              fontSize: isDesktop ? 36 : 26,
              fontWeight: 800,
              letterSpacing: -0.7,
            }}
          >
            Download Taffarus {manifest?.version ? `v${manifest.version}` : ''}
          </h1>
          <p
            style={{
              margin: 0,
              color: ENCORE.textPrimary,
              fontSize: 15,
              lineHeight: 1.65,
              maxWidth: 660,
            }}
          >
            Free, ad-free Ahl-us-Sunnah Quran, Bayans, Naats, Clips, and Sunni Kutub across Android,
            Windows, macOS, Linux, and Web.
          </p>
        </header>

        {primaryCard ? (
          <section
            style={{
              backgroundColor: '#141416',
              border: '1px solid rgba(52, 136, 136, 0.55)',
              borderRadius: 16,
              padding: '22px 24px',
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <Ionicons name={primaryCard.icon} size={28} color="#348888" />
              <div>
                <div style={{ fontSize: 12, fontWeight: 700, color: '#6FB3B3', textTransform: 'uppercase' }}>
                  Recommended for your device
                </div>
                <div style={{ fontSize: 18, fontWeight: 800, color: '#FFFFFF' }}>{primaryCard.title}</div>
                <div style={{ fontSize: 13, color: '#8E9696' }}>{primaryCard.subtitle}</div>
              </div>
            </div>
            <a
              href={primaryCard.url}
              target="_blank"
              rel="noopener noreferrer"
              style={{
                height: 44,
                padding: '0 22px',
                borderRadius: 9999,
                backgroundColor: '#348888',
                color: '#FFFFFF',
                fontSize: 14,
                fontWeight: 700,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Ionicons name="download-outline" size={17} color="#FFFFFF" />
              <span>{primaryCard.cta}</span>
            </a>
          </section>
        ) : null}

        {/* All Platforms Grid */}
        <section
          style={{
            display: 'grid',
            gridTemplateColumns: isDesktop ? 'repeat(2, minmax(0, 1fr))' : '1fr',
            gap: 14,
          }}
        >
          {platformCards.map((card) => (
            <div
              key={card.id}
              style={{
                backgroundColor: LAWAIH_TOKENS.bgSurface,
                border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                borderRadius: 12,
                padding: 18,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-between',
                gap: 14,
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <Ionicons name={card.icon} size={20} color={LAWAIH_TOKENS.accentPrimaryHover} />
                  <h2 style={{ margin: 0, color: LAWAIH_TOKENS.textHeading, fontSize: 16, fontWeight: 700 }}>
                    {card.title}
                  </h2>
                </div>
                <p style={{ margin: 0, color: LAWAIH_TOKENS.textSubdued, fontSize: 13, lineHeight: 1.5 }}>
                  {card.subtitle}
                </p>
              </div>
              <a
                href={card.url}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  alignSelf: 'flex-start',
                  height: 36,
                  padding: '0 16px',
                  borderRadius: 9999,
                  border: '1px solid rgba(52,136,136,0.45)',
                  backgroundColor: '#1C1D20',
                  color: '#E5E5E7',
                  fontSize: 13,
                  fontWeight: 700,
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Ionicons name="download-outline" size={14} color="#6FB3B3" />
                <span>{card.cta}</span>
              </a>
            </div>
          ))}
        </section>

        {/* Web PWA Card */}
        <section
          style={{
            backgroundColor: LAWAIH_TOKENS.bgCanvas,
            border: '1px solid rgba(52, 136, 136, 0.28)',
            borderRadius: 14,
            padding: isDesktop ? '22px 24px' : '18px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Ionicons name="globe-outline" size={20} color={LAWAIH_TOKENS.accentPrimaryHover} />
            <h2 style={{ margin: 0, color: LAWAIH_TOKENS.textHeading, fontSize: 17, fontWeight: 700 }}>
              Install Web App (PWA)
            </h2>
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            {pwa.isInstalled ? (
              <span style={{ color: LAWAIH_TOKENS.accentPrimaryHover, fontSize: 13.5, fontWeight: 700 }}>
                Installed on this device
              </span>
            ) : pwa.isInstallable ? (
              <button
                type="button"
                onClick={handleInstallClick}
                style={{
                  height: 40,
                  padding: '0 20px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: LAWAIH_TOKENS.accentPrimary,
                  color: '#FFFFFF',
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Install Web App
              </button>
            ) : (
              <div style={{ fontSize: 13, color: LAWAIH_TOKENS.textSubdued }}>
                {pwa.isIOS
                  ? 'iOS Safari: Tap Share -> Add to Home Screen to install Taffarus.'
                  : 'Open your browser menu and choose "Install Taffarus" anytime.'}
              </div>
            )}
          </div>
          {installFeedback ? (
            <div style={{ color: LAWAIH_TOKENS.accentPrimaryHover, fontSize: 13 }}>{installFeedback}</div>
          ) : null}
        </section>

        <div>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            style={{
              height: 40,
              padding: '0 20px',
              borderRadius: 9999,
              border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
              backgroundColor: LAWAIH_TOKENS.bgSurface,
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 13.5,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Ionicons name="arrow-back" size={15} color="currentColor" />
            <span>Back to Taffarus Web Player</span>
          </button>
        </div>
      </div>
    </div>
  );
};
