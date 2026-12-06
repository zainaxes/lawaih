import React, { useEffect, useRef, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../../constants/encoreTheme';
import { LawaihMarkSvg } from '../../components/encore/GlobalTopBar';
import { buildMainSiteHref } from '../../services/creatorService';

interface CreatorMastheadProps {
  currentSubPath: string;
  isSignedIn: boolean;
  onNavigateCreator: (subPath: string) => void;
}

const FEATURES_MENU = [
  {
    label: 'Verified Profiles',
    desc: 'Claim lawaih.zainaxes.com/scholar/your-name with Blue Tick verification.',
    path: '/access',
  },
  {
    label: 'Audio & Naat Publishing',
    desc: 'Stream MP3 & M4A recordings permanently via Internet Archive.',
    path: '/publishing',
  },
  {
    label: 'Sunni Kutub Library',
    desc: 'Upload classical PDF books for byte-range mobile & desktop reading.',
    path: '/publishing',
  },
  {
    label: 'Quran Sync & Kalam',
    desc: 'Attach Urdu Nastaliq Naat kalam or Surah numbers for live sync.',
    path: '/guide',
  },
];

const RESOURCES_MENU = [
  { label: 'Get Started', desc: 'From account creation to your first live release.', path: '/get-started' },
  { label: 'Publishing Guide', desc: 'Doctrinal standards, attribution & rights rules.', path: '/publishing' },
  { label: 'Audio & PDF Specs', desc: 'Bitrate, WebP covers, RTL metadata & kalam formatting.', path: '/guide' },
];

export const CreatorMasthead: React.FC<CreatorMastheadProps> = ({
  currentSubPath,
  isSignedIn,
  onNavigateCreator,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const [scrolled, setScrolled] = useState(false);
  const [openMenu, setOpenMenu] = useState<'features' | 'resources' | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const headerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    const onClickAway = (e: MouseEvent) => {
      if (headerRef.current && !headerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
        setMobileDrawerOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickAway);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onClickAway);
      document.removeEventListener('keydown', onKey);
    };
  }, []);

  const go = (path: string) => {
    setOpenMenu(null);
    setMobileDrawerOpen(false);
    onNavigateCreator(path);
  };

  return (
    <>
      <header
        ref={headerRef}
        style={{
          position: 'sticky',
          top: 0,
          zIndex: 80,
          height: isDesktop ? 76 : 64,
          backgroundColor: '#000000',
          borderBottom: scrolled
            ? '1px solid rgba(255, 255, 255, 0.08)'
            : '1px solid transparent',
          transition: 'border-color 160ms ease',
        }}
      >
        <div
          style={{
            maxWidth: 1240,
            height: '100%',
            margin: '0 auto',
            padding: isDesktop ? '0 32px' : '0 16px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 20,
          }}
        >
          {/* Left: Lawaih Logo Mark (28px) + Wordmark */}
          <button
            type="button"
            onClick={() => go('/')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 10,
              background: 'transparent',
              border: 'none',
              padding: 0,
              cursor: 'pointer',
              color: '#FFFFFF',
              flexShrink: 0,
            }}
          >
            <LawaihMarkSvg size={28} />
            <span
              style={{
                fontSize: 18,
                fontWeight: 800,
                letterSpacing: '-0.03em',
                color: '#FFFFFF',
                whiteSpace: 'nowrap',
              }}
            >
              Lawaih for Creators
            </span>
          </button>

          {/* Center Navigation (Desktop) */}
          {isDesktop ? (
            <nav aria-label="Creator portal navigation" style={{ display: 'flex', alignItems: 'center', gap: 28 }}>
              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  aria-expanded={openMenu === 'features'}
                  onClick={() => setOpenMenu((m) => (m === 'features' ? null : 'features'))}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: openMenu === 'features' ? '#FFFFFF' : ENCORE.textSecondary,
                    fontSize: 14.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '8px 0',
                  }}
                >
                  <span>Features</span>
                  <Ionicons
                    name={openMenu === 'features' ? 'chevron-up' : 'chevron-down'}
                    size={15}
                    color="currentColor"
                  />
                </button>
                {openMenu === 'features' ? (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 10px)',
                      left: -16,
                      width: 340,
                      backgroundColor: '#181818',
                      border: '1px solid rgba(255,255,255,0.1)',
                      borderRadius: 10,
                      padding: 10,
                      boxShadow: '0 20px 48px rgba(0,0,0,0.72)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {FEATURES_MENU.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => go(item.path)}
                        className="encore-sidebar-row"
                        style={{
                          textAlign: 'left',
                          background: 'transparent',
                          border: 'none',
                          borderRadius: 6,
                          padding: '10px 12px',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ color: '#FFFFFF', fontSize: 14, fontWeight: 700 }}>
                          {item.label}
                        </div>
                        <div style={{ color: ENCORE.textSecondary, fontSize: 12.5, marginTop: 2, lineHeight: 1.45 }}>
                          {item.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div style={{ position: 'relative' }}>
                <button
                  type="button"
                  aria-expanded={openMenu === 'resources'}
                  onClick={() => setOpenMenu((m) => (m === 'resources' ? null : 'resources'))}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: openMenu === 'resources' ? '#FFFFFF' : ENCORE.textSecondary,
                    fontSize: 14.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 5,
                    padding: '8px 0',
                  }}
                >
                  <span>Resources</span>
                  <Ionicons
                    name={openMenu === 'resources' ? 'chevron-up' : 'chevron-down'}
                    size={15}
                    color="currentColor"
                  />
                </button>
                {openMenu === 'resources' ? (
                  <div
                    style={{
                      position: 'absolute',
                      top: 'calc(100% + 10px)',
                      left: -16,
                      width: 310,
                      backgroundColor: '#181818',
                      border: '1px solid rgba(255,255,255,0.1)',
                      borderRadius: 10,
                      padding: 10,
                      boxShadow: '0 20px 48px rgba(0,0,0,0.72)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    {RESOURCES_MENU.map((item) => (
                      <button
                        key={item.label}
                        type="button"
                        onClick={() => go(item.path)}
                        className="encore-sidebar-row"
                        style={{
                          textAlign: 'left',
                          background: 'transparent',
                          border: 'none',
                          borderRadius: 6,
                          padding: '10px 12px',
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ color: '#FFFFFF', fontSize: 14, fontWeight: 700 }}>
                          {item.label}
                        </div>
                        <div style={{ color: ENCORE.textSecondary, fontSize: 12.5, marginTop: 2, lineHeight: 1.45 }}>
                          {item.desc}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <button
                type="button"
                onClick={() => go('/support')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: currentSubPath === '/support' ? '#FFFFFF' : ENCORE.textSecondary,
                  fontSize: 14.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: '8px 0',
                }}
              >
                Support
              </button>
            </nav>
          ) : null}

          {/* Right Utility Actions */}
          {isDesktop ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 18, flexShrink: 0 }}>
              {isSignedIn ? (
                <button
                  type="button"
                  onClick={() => go('/dashboard')}
                  style={{
                    height: 40,
                    padding: '0 22px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: ENCORE.accentGreen,
                    color: '#000000',
                    fontSize: 14,
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  Open Studio
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => go('/login')}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: '#FFFFFF',
                      fontSize: 14.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      padding: '8px 4px',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Log in
                  </button>
                  <button
                    type="button"
                    onClick={() => go('/login')}
                    style={{
                      height: 40,
                      padding: '0 22px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: '#FFFFFF',
                      color: '#000000',
                      fontSize: 14,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Get access
                  </button>
                </>
              )}
            </div>
          ) : (
            <button
              type="button"
              aria-label={mobileDrawerOpen ? 'Close navigation menu' : 'Open navigation menu'}
              onClick={() => setMobileDrawerOpen((v) => !v)}
              style={{
                width: 44,
                height: 44,
                borderRadius: 9999,
                border: 'none',
                background: 'transparent',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Ionicons name={mobileDrawerOpen ? 'close' : 'menu'} size={24} color="#FFFFFF" />
            </button>
          )}
        </div>
      </header>

      {/* Mobile Full-Screen Dark Slide Drawer */}
      {!isDesktop && mobileDrawerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Creator portal menu"
          style={{
            position: 'fixed',
            inset: 0,
            top: 64,
            zIndex: 79,
            backgroundColor: '#000000',
            padding: '24px 20px 40px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 24,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ color: ENCORE.textSubdued, fontSize: 11.5, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' }}>
              Explore
            </div>
            {[
              { label: 'Overview', path: '/' },
              { label: 'Get Started', path: '/get-started' },
              { label: 'Get Access & Verification', path: '/access' },
              { label: 'Publishing & Formats', path: '/publishing' },
              { label: 'Creator Handbook', path: '/guide' },
              { label: 'Support & FAQ', path: '/support' },
            ].map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => go(item.path)}
                style={{
                  textAlign: 'left',
                  background: 'transparent',
                  border: 'none',
                  padding: '6px 0',
                  color: currentSubPath === item.path ? ENCORE.accentGreen : '#FFFFFF',
                  fontSize: 22,
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                  cursor: 'pointer',
                }}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div
            style={{
              marginTop: 'auto',
              paddingTop: 20,
              borderTop: '1px solid rgba(255,255,255,0.08)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <button
              type="button"
              onClick={() => go(isSignedIn ? '/dashboard' : '/login')}
              style={{
                height: 48,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: '#000000',
                fontSize: 15,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {isSignedIn ? 'Open Creator Studio' : 'Get access'}
            </button>
            {!isSignedIn ? (
              <button
                type="button"
                onClick={() => go('/login')}
                style={{
                  height: 46,
                  borderRadius: 9999,
                  border: '1px solid #727272',
                  backgroundColor: 'transparent',
                  color: '#FFFFFF',
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Log in
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
};

export const CreatorFooter: React.FC<{
  onNavigateCreator: (subPath: string) => void;
}> = ({ onNavigateCreator }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 820;

  return (
    <footer
      style={{
        backgroundColor: '#000000',
        borderTop: '1px solid rgba(255,255,255,0.08)',
        padding: isDesktop ? '64px 32px 48px' : '48px 20px 36px',
      }}
    >
      <div style={{ maxWidth: 1240, margin: '0 auto' }}>
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isDesktop ? '1.4fr 1fr 1fr 1fr' : '1fr 1fr',
            gap: isDesktop ? 40 : 28,
            paddingBottom: 48,
            borderBottom: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <div style={{ gridColumn: isDesktop ? 'auto' : '1 / -1' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <LawaihMarkSvg size={28} />
              <span style={{ color: '#FFFFFF', fontSize: 18, fontWeight: 800, letterSpacing: '-0.03em' }}>
                Lawaih for Creators
              </span>
            </div>
            <p
              style={{
                margin: '14px 0 0',
                color: ENCORE.textSecondary,
                fontSize: 13.5,
                lineHeight: 1.65,
                maxWidth: 300,
              }}
            >
              100% free, zero-ads Ahl-us-Sunnah wal-Jama&apos;ah publishing portal for Qaris, Naat Khawans, scholars, and Sunni Kutub archivists.
            </p>
          </div>

          <div>
            <div style={{ color: ENCORE.textSubdued, fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 14 }}>
              Creators
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                { label: 'Get Started', path: '/get-started' },
                { label: 'Get Access', path: '/access' },
                { label: 'Publishing Rules', path: '/publishing' },
                { label: 'Creator Guide', path: '/guide' },
              ].map((item) => (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => onNavigateCreator(item.path)}
                  className="encore-link-hover"
                  style={{
                    textAlign: 'left',
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    color: ENCORE.textSecondary,
                    fontSize: 14,
                    fontWeight: 500,
                    cursor: 'pointer',
                  }}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div>
            <div style={{ color: ENCORE.textSubdued, fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 14 }}>
              Platform
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {[
                { label: 'Lawaih Web Player', href: buildMainSiteHref('/') },
                { label: 'Sunni Kutub Library', href: buildMainSiteHref('/books') },
                { label: 'Verified Scholars', href: buildMainSiteHref('/scholars') },
                { label: 'Quran Tilawat', href: buildMainSiteHref('/quran') },
              ].map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  className="encore-link-hover"
                  style={{
                    color: ENCORE.textSecondary,
                    fontSize: 14,
                    fontWeight: 500,
                    textDecoration: 'none',
                  }}
                >
                  {item.label}
                </a>
              ))}
            </div>
          </div>

          <div>
            <div style={{ color: ENCORE.textSubdued, fontSize: 12, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', marginBottom: 14 }}>
              Support & Legal
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <button
                type="button"
                onClick={() => onNavigateCreator('/support')}
                className="encore-link-hover"
                style={{
                  textAlign: 'left',
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  color: ENCORE.textSecondary,
                  fontSize: 14,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Creator Support & FAQ
              </button>
              {[
                { label: 'Privacy Policy', href: buildMainSiteHref('/privacy') },
                { label: 'Terms & Conditions', href: buildMainSiteHref('/terms') },
                { label: 'Copyright / DMCA', href: buildMainSiteHref('/dmca') },
              ].map((item) => (
                <a
                  key={item.label}
                  href={item.href}
                  className="encore-link-hover"
                  style={{
                    color: ENCORE.textSecondary,
                    fontSize: 14,
                    fontWeight: 500,
                    textDecoration: 'none',
                  }}
                >
                  {item.label}
                </a>
              ))}
            </div>
          </div>
        </div>

        <div
          style={{
            paddingTop: 24,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            color: ENCORE.textSubdued,
            fontSize: 12.5,
          }}
        >
          <span>© {new Date().getFullYear()} Lawaih · Built by ZainAxes (Zain Ul Abidin)</span>
          <span>contact@zainaxes.com · report@zainaxes.com</span>
        </div>
      </div>
    </footer>
  );
};
