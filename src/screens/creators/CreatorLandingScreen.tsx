import React, { useState } from 'react';
import { useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../../constants/encoreTheme';
import { CreatorFooter, CreatorMasthead } from './CreatorChrome';

interface CreatorLandingScreenProps {
  isSignedIn: boolean;
  onNavigateCreator: (subPath: string) => void;
}

const SHOWCASE_TABS = [
  {
    id: 'voice',
    label: 'Amplify your voice',
    headline: 'Stream Quran Tilawat, Naat Sharif, and Bayans with zero ads.',
    copy: 'Upload high-clarity MP3 or M4A recordings up to 50 MB directly into permanent Internet Archive storage. Listeners stream instantly on web and mobile with lockscreen playback and offline saving.',
    badge: 'Audio Publishing',
    previewTitle: 'Surah Ar-Rahman · Tilawat',
    previewSub: 'Qari Abdul Rahman Al-Qadri · 14:22',
    previewDetail: '320 kbps MP3 · Archive CDN · Byte-range seeking enabled',
    arabicSample: 'الرَّحْمَٰنُ ۝ عَلَّمَ الْقُرْآنَ',
    lang: 'ar',
  },
  {
    id: 'kutub',
    label: 'Publish classical Kutub',
    headline: 'Preserve authentic Sunni manuscripts for fast mobile reading.',
    copy: 'Every uploaded PDF is served over HTTP 206 byte-range streaming inside Lawaih’s native PDF.js reader—so even 60 MB volumes open Page 1 in seconds with RTL spreads and bookmarks.',
    badge: 'Sunni Kutub',
    previewTitle: 'Bahar-e-Shariat (Volume 1)',
    previewSub: 'Sadr-ush-Shari’ah Mufti Amjad Ali Aazmi · 482 pages',
    previewDetail: 'PDF.js Canvas · RTL 2-Page Spread · Warm Sepia & Dark Themes',
    arabicSample: 'بہارِ شریعت — جلد اول',
    lang: 'ur',
  },
  {
    id: 'profile',
    label: 'Own your verified profile',
    headline: 'One permanent URL on lawaih.zainaxes.com/scholar/your-name.',
    copy: 'Customize your portrait, banner, and bio once. Every recording and book you publish appears live on your public scholar page alongside the Verified Blue Tick once reviewed by Lawaih.',
    badge: 'Verified Identity',
    previewTitle: 'lawaih.zainaxes.com/scholar/your-name',
    previewSub: 'Verified Ahl-us-Sunnah Scholar · Direct Share & Follow',
    previewDetail: 'Impersonation-protected slugs · Unified with Lawaih search',
    arabicSample: 'اہلِ سنت و جماعت — تصدیق شدہ پروفائل',
    lang: 'ur',
  },
  {
    id: 'kalam',
    label: 'Pair audio with Kalam & Quran',
    headline: 'Attach Urdu Nastaliq Naat kalam or Surah numbers directly on upload.',
    copy: 'Tag Surah numbers (1–114) for automatic Quran.com word-level Mushaf sync with Kanz-ul-Iman translation, or paste Urdu and Arabic Naat kalam with poet credit for full-screen reading.',
    badge: 'Synced Kalam',
    previewTitle: 'Mustafa Jaan-e-Rehmat Pe Lakhon Salam',
    previewSub: 'Kalam: Imam Ahmad Raza Khan (رحمۃ اللہ علیہ)',
    previewDetail: 'Noto Nastaliq Urdu · Line-height 2.3 · Optional LRC sync',
    arabicSample: 'مصطفیٰ جانِ رحمت پہ لاکھوں سلام',
    lang: 'ur',
  },
] as const;

export const CreatorLandingScreen: React.FC<CreatorLandingScreenProps> = ({
  isSignedIn,
  onNavigateCreator,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 960;
  const isTablet = width >= 680;
  const [activeTabId, setActiveTabId] = useState<string>(SHOWCASE_TABS[0].id);

  const activeTab = SHOWCASE_TABS.find((t) => t.id === activeTabId) || SHOWCASE_TABS[0];

  return (
    <div style={{ minHeight: '100dvh', backgroundColor: '#000000', color: '#FFFFFF' }}>
      <CreatorMasthead
        currentSubPath="/"
        isSignedIn={isSignedIn}
        onNavigateCreator={onNavigateCreator}
      />

      <main>
        {/* BAND 1: Asymmetric 12-Col Editorial Hero + 3-Layer Real Lawaih UI Collage */}
        <section
          style={{
            backgroundColor: '#000000',
            padding: isDesktop ? '76px 32px 96px' : '44px 20px 64px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <div
            style={{
              maxWidth: 1240,
              margin: '0 auto',
              display: 'grid',
              gridTemplateColumns: isDesktop ? 'minmax(0, 7fr) minmax(0, 5fr)' : '1fr',
              gap: isDesktop ? 56 : 44,
              alignItems: 'center',
            }}
          >
            <div>
              <h1
                style={{
                  margin: 0,
                  fontSize: 'clamp(2.4rem, 5vw, 4.25rem)',
                  fontWeight: 800,
                  lineHeight: 1.03,
                  letterSpacing: '-0.04em',
                  color: '#FFFFFF',
                }}
              >
                Your voice and Kutub, preserved forever.
              </h1>

              <p
                style={{
                  margin: '24px 0 0',
                  fontSize: isDesktop ? 19 : 16.5,
                  lineHeight: 1.6,
                  color: ENCORE.textSecondary,
                  maxWidth: 560,
                }}
              >
                Publish authentic Ahl-us-Sunnah Quran Tilawat, Naat Sharif, Bayans, and classical Sunni PDF books to listeners everywhere. Always free, permanently archived, and completely free of advertisements.
              </p>

              <div
                style={{
                  marginTop: 34,
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 14,
                }}
              >
                <button
                  type="button"
                  onClick={() => onNavigateCreator(isSignedIn ? '/dashboard' : '/login')}
                  style={{
                    height: 50,
                    padding: '0 30px',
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
                <button
                  type="button"
                  onClick={() => onNavigateCreator('/get-started')}
                  style={{
                    height: 50,
                    padding: '0 26px',
                    borderRadius: 9999,
                    border: '1px solid #727272',
                    backgroundColor: 'transparent',
                    color: '#FFFFFF',
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  How it works
                </button>
              </div>
            </div>

            {/* 3-Layer Real Lawaih ENCORE UI Collage */}
            <div style={{ position: 'relative', minHeight: isDesktop ? 420 : 340 }}>
              {/* Layer 1: Verified Scholar Profile Card */}
              <div
                style={{
                  backgroundColor: '#121212',
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: 12,
                  overflow: 'hidden',
                  boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
                }}
              >
                <div
                  style={{
                    padding: '22px 22px 18px',
                    background: 'linear-gradient(180deg, rgba(20, 69, 47, 0.72) 0%, #121212 100%)',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 16,
                  }}
                >
                  <div
                    style={{
                      width: 68,
                      height: 68,
                      borderRadius: '50%',
                      backgroundColor: '#1F1F1F',
                      border: '2px solid rgba(255,255,255,0.14)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <Ionicons name="mic-outline" size={28} color="#FFFFFF" />
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <Ionicons name="checkmark-circle" size={16} color={ENCORE.accentVerified} />
                      <span style={{ fontSize: 12, fontWeight: 700, color: '#FFFFFF' }}>
                        Verified Ahl-us-Sunnah Scholar
                      </span>
                    </div>
                    <div
                      style={{
                        marginTop: 4,
                        fontSize: 22,
                        fontWeight: 800,
                        letterSpacing: '-0.03em',
                        color: '#FFFFFF',
                      }}
                    >
                      Qari Muhammad Siddiq
                    </div>
                    <div style={{ fontSize: 12.5, color: ENCORE.textSecondary, marginTop: 2 }}>
                      lawaih.zainaxes.com/scholar/qari-siddiq
                    </div>
                  </div>
                </div>

                <div style={{ padding: '0 22px 20px', display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {[
                    { idx: '1', title: 'Surah Yaseen · Murattal', dur: '16:48' },
                    { idx: '2', title: 'Surah Al-Mulk · Tajweed', dur: '08:14' },
                    { idx: '3', title: 'Qasida Burda Shareef (Vocal)', dur: '11:32' },
                  ].map((row) => (
                    <div
                      key={row.idx}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        padding: '8px 10px',
                        borderRadius: 6,
                        backgroundColor: '#181818',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                        <span style={{ color: ENCORE.textSubdued, fontSize: 12.5, fontVariantNumeric: 'tabular-nums' }}>
                          {row.idx}
                        </span>
                        <span style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: 600 }}>
                          {row.title}
                        </span>
                      </div>
                      <span style={{ color: ENCORE.textSecondary, fontSize: 12, fontVariantNumeric: 'tabular-nums' }}>
                        {row.dur}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* Layer 2: Floating Book Cover Card (bottom-right) */}
              <div
                style={{
                  marginTop: 14,
                  display: 'grid',
                  gridTemplateColumns: '1.2fr 1fr',
                  gap: 12,
                }}
              >
                {/* Now Playing RTL Kalam Mini-Bar */}
                <div
                  style={{
                    backgroundColor: '#181818',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: 10,
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 10,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: ENCORE.accentGreen }}>
                      NOW PLAYING · KALAM
                    </span>
                    <Ionicons name="play-circle" size={22} color={ENCORE.accentGreen} />
                  </div>
                  <div
                    dir="rtl"
                    lang="ur"
                    style={{
                      fontFamily: "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif",
                      fontSize: 16,
                      lineHeight: 2.2,
                      color: '#FFFFFF',
                      textAlign: 'right',
                    }}
                  >
                    مصطفیٰ جانِ رحمت پہ لاکھوں سلام
                  </div>
                </div>

                {/* Classical Sunni Book Card */}
                <div
                  style={{
                    backgroundColor: '#181818',
                    border: '1px solid rgba(255,255,255,0.1)',
                    borderRadius: 10,
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    <Ionicons name="book-outline" size={15} color="#FFFFFF" />
                    <span style={{ fontSize: 11.5, fontWeight: 700, color: ENCORE.textSecondary }}>
                      SUNNI KUTUB PDF
                    </span>
                  </div>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700, color: '#FFFFFF' }}>
                      Fatawa Razawiyyah
                    </div>
                    <div style={{ fontSize: 12, color: ENCORE.textSecondary, marginTop: 2 }}>
                      Byte-range PDF.js · Offline ready
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* BAND 2: Interactive 4-Tab Platform Showcase */}
        <section
          style={{
            backgroundColor: '#121212',
            padding: isDesktop ? '92px 32px' : '60px 20px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <div style={{ maxWidth: 1240, margin: '0 auto' }}>
            <div style={{ maxWidth: 680, marginBottom: 40 }}>
              <h2
                style={{
                  margin: 0,
                  fontSize: 'clamp(1.9rem, 3.4vw, 2.8rem)',
                  fontWeight: 800,
                  letterSpacing: '-0.03em',
                  lineHeight: 1.1,
                }}
              >
                Built for Qaris, scholars, and libraries
              </h2>
              <p style={{ margin: '14px 0 0', color: ENCORE.textSecondary, fontSize: 16, lineHeight: 1.6 }}>
                Every tool inside Lawaih Studio maps directly to the listening and reading experience on lawaih.zainaxes.com.
              </p>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop ? 'minmax(0, 5fr) minmax(0, 7fr)' : '1fr',
                gap: isDesktop ? 40 : 28,
                alignItems: 'start',
              }}
            >
              <div role="tablist" aria-label="Creator capabilities" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {SHOWCASE_TABS.map((tab, idx) => {
                  const selected = tab.id === activeTab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      aria-selected={selected}
                      type="button"
                      onClick={() => setActiveTabId(tab.id)}
                      style={{
                        textAlign: 'left',
                        padding: '18px 20px',
                        borderRadius: 10,
                        border: selected
                          ? '1px solid rgba(255,255,255,0.18)'
                          : '1px solid rgba(255,255,255,0.06)',
                        backgroundColor: selected ? '#1F1F1F' : '#181818',
                        cursor: 'pointer',
                        transition: 'background-color 140ms ease, border-color 140ms ease',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                        <span
                          style={{
                            fontSize: 17,
                            fontWeight: 700,
                            color: selected ? '#FFFFFF' : ENCORE.textSecondary,
                            letterSpacing: '-0.02em',
                          }}
                        >
                          0{idx + 1}. {tab.label}
                        </span>
                        <Ionicons
                          name="arrow-forward"
                          size={16}
                          color={selected ? ENCORE.accentGreen : ENCORE.textSubdued}
                        />
                      </div>
                      {selected ? (
                        <p style={{ margin: '10px 0 0', color: ENCORE.textSecondary, fontSize: 14, lineHeight: 1.6 }}>
                          {tab.copy}
                        </p>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {/* Live Preview Frame */}
              <div
                role="tabpanel"
                style={{
                  backgroundColor: '#000000',
                  border: '1px solid rgba(255,255,255,0.1)',
                  borderRadius: 12,
                  padding: isDesktop ? 36 : 24,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 24,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                  <span style={{ color: ENCORE.accentGreen, fontSize: 12.5, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                    {activeTab.badge}
                  </span>
                  <span style={{ color: ENCORE.textSubdued, fontSize: 12.5 }}>
                    Live Lawaih Preview
                  </span>
                </div>

                <h3
                  style={{
                    margin: 0,
                    fontSize: isDesktop ? 28 : 22,
                    fontWeight: 800,
                    letterSpacing: '-0.03em',
                    lineHeight: 1.18,
                  }}
                >
                  {activeTab.headline}
                </h3>

                <div
                  style={{
                    backgroundColor: '#181818',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 10,
                    padding: 22,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                  }}
                >
                  <div
                    dir="rtl"
                    lang={activeTab.lang}
                    style={{
                      fontFamily:
                        activeTab.lang === 'ar'
                          ? "'Amiri Quran', 'Noto Naskh Arabic', serif"
                          : "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif",
                      fontSize: activeTab.lang === 'ar' ? 28 : 22,
                      fontWeight: 400,
                      lineHeight: activeTab.lang === 'ar' ? 1.9 : 2.3,
                      color: '#FFFFFF',
                      textAlign: 'right',
                    }}
                  >
                    {activeTab.arabicSample}
                  </div>
                  <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 14 }}>
                    <div style={{ color: '#FFFFFF', fontSize: 15.5, fontWeight: 700 }}>
                      {activeTab.previewTitle}
                    </div>
                    <div style={{ color: ENCORE.textSecondary, fontSize: 13.5, marginTop: 4 }}>
                      {activeTab.previewSub}
                    </div>
                    <div style={{ color: ENCORE.textSubdued, fontSize: 12.5, marginTop: 8 }}>
                      {activeTab.previewDetail}
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* BAND 3: High-Contrast Light Editorial Band (#FFFFFF bg, #000000 ink) */}
        <section
          style={{
            backgroundColor: '#FFFFFF',
            color: '#000000',
            padding: isDesktop ? '96px 32px' : '64px 20px',
          }}
        >
          <div
            style={{
              maxWidth: 1240,
              margin: '0 auto',
              display: 'grid',
              gridTemplateColumns: isDesktop ? 'minmax(0, 5fr) minmax(0, 7fr)' : '1fr',
              gap: isDesktop ? 56 : 32,
              alignItems: 'start',
            }}
          >
            <div>
              <h2
                style={{
                  margin: 0,
                  fontSize: 'clamp(2rem, 3.8vw, 3.2rem)',
                  fontWeight: 800,
                  letterSpacing: '-0.04em',
                  lineHeight: 1.06,
                  color: '#000000',
                }}
              >
                Zero ads. Zero distractions. Built for preservation.
              </h2>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column' }}>
              {[
                {
                  num: '01',
                  title: '100% Free Forever for Scholars & Listeners',
                  body: 'No subscription paywalls, no pre-roll advertisements before Quran Tilawat, and no algorithmic distractions pulling listeners away from sacred knowledge.',
                },
                {
                  num: '02',
                  title: 'Permanent Internet Archive Preservation',
                  body: 'Every audio recording and Sunni PDF manuscript uploaded through Lawaih Studio is stored on the Internet Archive with clean ASCII archival identifiers and instant takedown control.',
                },
                {
                  num: '03',
                  title: 'Strictly Mainstream Ahl-us-Sunnah Standards',
                  body: 'Dedicated exclusively to classical Sunni scholarship (Hanafi, Maliki, Shafi’i, Hanbali, Ash’ari, Maturidi) with vocal-only audio and zero musical instruments.',
                },
              ].map((item, idx) => (
                <div
                  key={item.num}
                  style={{
                    padding: '24px 0',
                    borderTop: idx === 0 ? '1px solid rgba(0,0,0,0.14)' : '1px solid rgba(0,0,0,0.14)',
                    borderBottom: idx === 2 ? '1px solid rgba(0,0,0,0.14)' : 'none',
                    display: 'grid',
                    gridTemplateColumns: '48px minmax(0, 1fr)',
                    gap: 16,
                  }}
                >
                  <span style={{ fontSize: 14, fontWeight: 800, fontVariantNumeric: 'tabular-nums', color: '#555555' }}>
                    {item.num}
                  </span>
                  <div>
                    <h3 style={{ margin: 0, fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em', color: '#000000' }}>
                      {item.title}
                    </h3>
                    <p style={{ margin: '8px 0 0', fontSize: 15, lineHeight: 1.65, color: '#333333' }}>
                      {item.body}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* BAND 4: Guides & Resources Editorial Strip (4 Sitelink Cards) */}
        <section
          style={{
            backgroundColor: '#121212',
            padding: isDesktop ? '88px 32px' : '60px 20px',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <div style={{ maxWidth: 1240, margin: '0 auto' }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16, marginBottom: 32 }}>
              <h2 style={{ margin: 0, fontSize: 'clamp(1.75rem, 3vw, 2.4rem)', fontWeight: 800, letterSpacing: '-0.03em' }}>
                Guides & resources
              </h2>
              <button
                type="button"
                onClick={() => onNavigateCreator('/support')}
                className="encore-link-hover"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: ENCORE.textSecondary,
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Visit Creator Support →
              </button>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(4, minmax(0, 1fr))'
                  : isTablet
                  ? 'repeat(2, minmax(0, 1fr))'
                  : '1fr',
                gap: 16,
              }}
            >
              {[
                {
                  eyebrow: 'Onboarding',
                  title: 'Get Started on Lawaih',
                  desc: 'Create your account with Google or a 6-digit email code and claim your scholar handle in two minutes.',
                  path: '/get-started',
                },
                {
                  eyebrow: 'Standards',
                  title: 'Publishing & Formats',
                  desc: 'Accepted MP3, M4A, and PDF specifications, rights confirmation, and Ahl-us-Sunnah review guidelines.',
                  path: '/publishing',
                },
                {
                  eyebrow: 'Verification',
                  title: 'Claim Your Blue Tick',
                  desc: 'Learn how Lawaih verifies authentic scholars, Qaris, Naat Khawans, and institutional Sunni libraries.',
                  path: '/access',
                },
                {
                  eyebrow: 'Handbook',
                  title: 'Quran Sync & Urdu Kalam',
                  desc: 'Format Surah numbers and Noto Nastaliq Urdu stanzas so listeners read along word-for-word.',
                  path: '/guide',
                },
              ].map((card) => (
                <button
                  key={card.path}
                  type="button"
                  onClick={() => onNavigateCreator(card.path)}
                  className="encore-card"
                  style={{
                    textAlign: 'left',
                    backgroundColor: '#181818',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 10,
                    padding: 24,
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    gap: 18,
                    minHeight: 224,
                  }}
                >
                  <div>
                    <div style={{ color: ENCORE.accentGreen, fontSize: 12, fontWeight: 700, letterSpacing: '0.06em', textTransform: 'uppercase' }}>
                      {card.eyebrow}
                    </div>
                    <div style={{ color: '#FFFFFF', fontSize: 19, fontWeight: 800, letterSpacing: '-0.02em', marginTop: 10 }}>
                      {card.title}
                    </div>
                    <p style={{ margin: '10px 0 0', color: ENCORE.textSecondary, fontSize: 14, lineHeight: 1.55 }}>
                      {card.desc}
                    </p>
                  </div>
                  <div style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: 700 }}>
                    Read guide →
                  </div>
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* BAND 5: How It Works 3-Step Band (01, 02, 03) */}
        <section
          style={{
            backgroundColor: '#000000',
            padding: isDesktop ? '92px 32px' : '60px 20px',
          }}
        >
          <div style={{ maxWidth: 1240, margin: '0 auto' }}>
            <h2
              style={{
                margin: '0 0 40px',
                fontSize: 'clamp(1.85rem, 3.2vw, 2.6rem)',
                fontWeight: 800,
                letterSpacing: '-0.03em',
              }}
            >
              From recording to live catalog in three steps
            </h2>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop ? 'repeat(3, minmax(0, 1fr))' : '1fr',
                gap: 24,
              }}
            >
              {[
                {
                  step: '01',
                  title: 'Sign in & claim your handle',
                  desc: 'Continue with Google or a 6-digit email verification code. Choose your public scholar URL at lawaih.zainaxes.com/scholar/your-name.',
                },
                {
                  step: '02',
                  title: 'Upload audio or classical PDFs',
                  desc: 'Drop MP3/M4A recordings or Sunni Kutub PDFs up to 50 MB. Duration, WebP cover art, Surah sync, and Urdu Kalam are handled directly in Studio.',
                },
                {
                  step: '03',
                  title: 'Live worldwide with full control',
                  desc: 'Your releases publish straight to Lawaih’s search and scholar pages. Edit metadata or remove an upload permanently at any time.',
                },
              ].map((item) => (
                <div
                  key={item.step}
                  style={{
                    backgroundColor: '#121212',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 10,
                    padding: 28,
                  }}
                >
                  <div
                    style={{
                      color: ENCORE.accentGreen,
                      fontSize: 36,
                      fontWeight: 800,
                      letterSpacing: '-0.04em',
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {item.step}
                  </div>
                  <h3 style={{ margin: '14px 0 8px', fontSize: 20, fontWeight: 800, letterSpacing: '-0.02em' }}>
                    {item.title}
                  </h3>
                  <p style={{ margin: 0, color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.65 }}>
                    {item.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* BAND 6: Bold Closing CTA Band (#14452F Deep Emerald) */}
        <section
          style={{
            backgroundColor: '#14452F',
            padding: isDesktop ? '88px 32px' : '64px 20px',
            textAlign: 'center',
          }}
        >
          <div style={{ maxWidth: 720, margin: '0 auto' }}>
            <h2
              style={{
                margin: 0,
                color: '#FFFFFF',
                fontSize: 'clamp(2rem, 4vw, 3.25rem)',
                fontWeight: 800,
                letterSpacing: '-0.04em',
                lineHeight: 1.08,
              }}
            >
              Ready to share authentic knowledge?
            </h2>
            <p
              style={{
                margin: '18px auto 0',
                color: 'rgba(255,255,255,0.88)',
                fontSize: 16.5,
                lineHeight: 1.6,
                maxWidth: 540,
              }}
            >
              Create your free Creator Studio account today and publish directly to lawaih.zainaxes.com.
            </p>
            <div style={{ marginTop: 32, display: 'flex', justifyContent: 'center', gap: 14, flexWrap: 'wrap' }}>
              <button
                type="button"
                onClick={() => onNavigateCreator(isSignedIn ? '/dashboard' : '/login')}
                style={{
                  height: 50,
                  padding: '0 32px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: '#FFFFFF',
                  color: '#000000',
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                {isSignedIn ? 'Go to Studio' : 'Get access now'}
              </button>
              <button
                type="button"
                onClick={() => onNavigateCreator('/publishing')}
                style={{
                  height: 50,
                  padding: '0 26px',
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.5)',
                  backgroundColor: 'transparent',
                  color: '#FFFFFF',
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Read publishing specs
              </button>
            </div>
          </div>
        </section>
      </main>

      {/* BAND 7: Unified 4-Column Masthead Footer */}
      <CreatorFooter onNavigateCreator={onNavigateCreator} />
    </div>
  );
};
