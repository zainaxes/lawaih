import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getCreatorPortalSeoState } from '../../utils/clientSeo';
import type { Session } from '@supabase/supabase-js';
import { ENCORE } from '../../constants/encoreTheme';
import {
  CreatorProfile,
  UserModerationNotification,
  buildCreatorHref,
  creatorSupabase,
  fetchOrEnsureCreatorProfile,
  fetchUserModerationAlerts,
  getCreatorSession,
  signOutCreator,
  submitModerationReport,
} from '../../services/creatorService';
import { CreatorLandingScreen, MarketingPageKey } from './CreatorLandingScreen';
import { CreatorGuidelinesScreen } from '../CreatorGuidelinesScreen';
import { CreatorLoginScreen } from './CreatorLoginScreen';
import { CreatorOnboardingScreen } from './CreatorOnboardingScreen';
import { CreatorStudioScreen, StudioSection } from './CreatorStudioScreen';
import { CreatorAdminScreen } from './CreatorAdminScreen';
import { bindNativeOAuthListeners } from '../../platform/authAdapter';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface CreatorPortalAppProps {
  subPath: string;
  onNavigateAppPath: (path: string) => void;
}

const EDITORIAL_PAGE_MAP: Record<string, MarketingPageKey> = {
  '/': 'home',
  '/about-us': 'about',
  '/events': 'events',
  '/legal-notice': 'legal',
  '/get-started': 'get-started',
  '/access': 'access',
  '/publishing': 'publishing',
  '/guide': 'guide',
  '/support': 'support',
};

const ROUTE_META: Record<string, { title: string; desc: string }> = {
  '/': {
    title: 'Taffarus for Creators — Publish Quran, Naat, Bayans & Sunni Kutub',
    desc: '100% free, zero-ads Ahl-us-Sunnah wal-Jama’ah creator portal. Claim your verified scholar profile and publish audio & PDF Kutub permanently.',
  },
  '/about-us': {
    title: 'About Taffarus for Creators — ZainAxes',
    desc: 'Preserving authentic Ahl-us-Sunnah voices and classical Sunni Kutub permanently without ads or paywalls.',
  },
  '/events': {
    title: 'Contributor Halqahs & Gatherings — Taffarus for Creators',
    desc: 'Collaborate on structured Mushaf word syncing, Nastaliq kalam, and classical Sunni archive curation.',
  },
  '/legal-notice': {
    title: 'Legal & Publishing Notice — Taffarus for Creators',
    desc: 'Creator publishing terms, Ahl-us-Sunnah editorial standards, and copyright notice for Taffarus Creators.',
  },
  '/get-started': {
    title: 'Get Started — Taffarus for Creators',
    desc: 'Create your free Creator Studio account, claim your verified scholar URL, and publish your first release.',
  },
  '/access': {
    title: 'Get Access & Verification — Taffarus for Creators',
    desc: 'How scholar profile verification and the Taffarus Blue Tick work for Qaris, Naat Khawans, and Sunni publishers.',
  },
  '/publishing': {
    title: 'Publishing Guidelines & Formats — Taffarus for Creators',
    desc: 'Ahl-us-Sunnah wal-Jama’ah content standards, attribution rules, and Internet Archive preservation.',
  },
  '/guide': {
    title: 'Creator Handbook & Technical Specs — Taffarus for Creators',
    desc: 'Audio bitrates, PDF optimization, WebP artwork, Quran Surah sync, and Urdu Nastaliq Naat kalam formatting.',
  },
  '/support': {
    title: 'Creator Support & FAQ — Taffarus for Creators',
    desc: 'Answers to common Creator Studio questions and direct contact with the Taffarus moderation team.',
  },
  '/login': {
    title: 'Sign in — Taffarus for Creators',
    desc: 'Sign in with Google or a 6-digit email verification code to access Taffarus Creator Studio.',
  },
  '/onboarding': {
    title: 'Complete Your Profile — Taffarus for Creators',
    desc: 'Set up your public Taffarus scholar profile, portrait, and permanent URL.',
  },
  '/dashboard': {
    title: 'Studio Overview — Taffarus for Creators',
    desc: 'Manage your published Quran Tilawat, Naat Sharif, Bayans, and Sunni Kutub.',
  },
  '/upload': {
    title: 'Upload Audio or Book — Taffarus for Creators',
    desc: 'Stream MP3, M4A, or PDF releases directly to permanent archive storage.',
  },
  '/content': {
    title: 'My Content — Taffarus for Creators',
    desc: 'Edit metadata or remove your published Taffarus releases.',
  },
  '/profile': {
    title: 'Public Profile — Taffarus for Creators',
    desc: 'Customize your public Taffarus scholar profile, avatar, banner, and biography.',
  },
  '/admin': {
    title: 'Admin Console — Taffarus for Creators',
    desc: 'Creator verification, moderation, and Internet Archive deletion management.',
  },
};

export const CreatorPortalApp: React.FC<CreatorPortalAppProps> = ({
  subPath,
  onNavigateAppPath,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const normalizedSub =
    !subPath || subPath === '/' ? '/' : subPath.replace(/\/+$/, '');

  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<CreatorProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [banAlerts, setBanAlerts] = useState<UserModerationNotification[]>([]);
  const [appealDetails, setAppealDetails] = useState('');
  const [appealEmail, setAppealEmail] = useState('');
  const [appealSending, setAppealSending] = useState(false);
  const [appealSent, setAppealSent] = useState(false);
  const [appealError, setAppealError] = useState<string | null>(null);

  const navigateCreator = useCallback(
    (targetSubPath: string) => {
      onNavigateAppPath(buildCreatorHref(targetSubPath));
      scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
    },
    [onNavigateAppPath]
  );

  const hydrateSession = useCallback(async (nextSession: Session | null) => {
    setSession(nextSession);
    if (!nextSession) {
      setProfile(null);
      setBanAlerts([]);
      setAuthReady(true);
      return;
    }
    const p = await fetchOrEnsureCreatorProfile(nextSession);
    setProfile(p);
    if (p) {
      setAppealEmail(p.email || nextSession.user.email || '');
      if (p.is_banned) {
        const alerts = await fetchUserModerationAlerts(p.id);
        setBanAlerts(alerts);
      }
    }
    setAuthReady(true);
  }, []);

  useEffect(() => {
    let active = true;
    getCreatorSession().then((s) => {
      if (active) hydrateSession(s);
    });

    const { data: listener } = creatorSupabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) hydrateSession(nextSession);
    });

    const unbindNativeOAuth = bindNativeOAuthListeners(creatorSupabase, () => {
      if (active) navigateCreator('/dashboard');
    });

    return () => {
      active = false;
      listener.subscription.unsubscribe();
      unbindNativeOAuth();
    };
  }, [hydrateSession, navigateCreator]);

  // Dynamic <title>, <meta name="description">, canonical, OG & robots for Creator Portal routes
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const key = normalizedSub.startsWith('/admin') ? '/admin' : normalizedSub;
    const meta = ROUTE_META[key] || ROUTE_META['/'];
    document.title = meta.title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) descEl.setAttribute('content', meta.desc);
    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', meta.title);
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', meta.desc);

    const seoState = getCreatorPortalSeoState(
      normalizedSub,
      typeof window !== 'undefined' ? window.location.origin : undefined
    );

    let robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    if (!robotsMeta) {
      robotsMeta = document.createElement('meta');
      robotsMeta.setAttribute('name', 'robots');
      document.head.appendChild(robotsMeta);
    }
    robotsMeta.setAttribute('content', seoState.noindex ? 'noindex, follow' : 'index, follow');

    const existingCanonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;
    if (seoState.canonical && !seoState.noindex) {
      let canonicalLink = existingCanonical;
      if (!canonicalLink) {
        canonicalLink = document.createElement('link');
        canonicalLink.setAttribute('rel', 'canonical');
        document.head.appendChild(canonicalLink);
      }
      canonicalLink.setAttribute('href', seoState.canonical);
      let ogUrl = document.querySelector('meta[property="og:url"]');
      if (!ogUrl) {
        ogUrl = document.createElement('meta');
        ogUrl.setAttribute('property', 'og:url');
        document.head.appendChild(ogUrl);
      }
      ogUrl.setAttribute('content', seoState.canonical);
    } else if (existingCanonical) {
      existingCanonical.remove();
    }
  }, [normalizedSub]);

  // Scroll to top when subPath changes
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0, behavior: 'auto' });
  }, [normalizedSub]);

  const handleAuthenticated = async (newSession: Session) => {
    setSession(newSession);
    const p = await fetchOrEnsureCreatorProfile(newSession);
    setProfile(p);
    setAuthReady(true);
    if (p && !p.onboarding_completed) {
      navigateCreator('/onboarding');
    } else {
      navigateCreator('/dashboard');
    }
  };

  const handleSignedOut = () => {
    setSession(null);
    setProfile(null);
    navigateCreator('/');
  };

  const isStudioRoute =
    normalizedSub === '/onboarding' ||
    normalizedSub === '/dashboard' ||
    normalizedSub === '/upload' ||
    normalizedSub === '/content' ||
    normalizedSub === '/profile';

  const isAdminRoute =
    normalizedSub === '/admin' ||
    normalizedSub === '/admin/accounts' ||
    normalizedSub === '/admin/uploads';

  const isEditorialPage =
    normalizedSub !== '/guide' &&
    (Boolean(EDITORIAL_PAGE_MAP[normalizedSub]) ||
      (!isStudioRoute && !isAdminRoute && normalizedSub !== '/login'));

  const renderContent = () => {
    const isOAuthCallback =
      typeof window !== 'undefined' &&
      (window.location.search.includes('code=') ||
        window.location.hash.includes('access_token='));

    if (normalizedSub === '/guide') {
      return (
        <CreatorGuidelinesScreen
          onNavigate={(path) => {
            if (path === '/upload') {
              navigateCreator('/upload');
            } else if (path === '/dmca') {
              if (typeof window !== 'undefined') {
                window.open('https://taffarus.com/dmca', '_blank', 'noopener,noreferrer');
              }
            } else {
              onNavigateAppPath(path);
            }
          }}
        />
      );
    }

    // Public editorial landing, about, events, legal, and creator doc pages
    const editorialPageKey = EDITORIAL_PAGE_MAP[normalizedSub];
    if (editorialPageKey && !(normalizedSub === '/' && isOAuthCallback)) {
      return (
        <CreatorLandingScreen
          isSignedIn={Boolean(session)}
          page={editorialPageKey}
          onNavigateCreator={onNavigateAppPath}
        />
      );
    }

    if (normalizedSub === '/login') {
      if (authReady && session && profile) {
        if (!profile.onboarding_completed) {
          return (
            <CreatorOnboardingScreen
              profile={profile}
              onCompleted={(updated) => {
                setProfile(updated);
                navigateCreator('/dashboard');
              }}
              onSignedOut={handleSignedOut}
            />
          );
        }
        return (
          <CreatorStudioScreen
            section="dashboard"
            session={session}
            profile={profile}
            onProfileUpdated={setProfile}
            onNavigateCreator={navigateCreator}
            onSignedOut={handleSignedOut}
          />
        );
      }
      return (
        <CreatorLoginScreen
          onNavigateCreator={navigateCreator}
          onAuthenticated={handleAuthenticated}
        />
      );
    }

    // Authenticated Studio & Admin Guards
    if (isStudioRoute || isAdminRoute) {
      if (!authReady) {
        return (
          <div
            style={{
              minHeight: '100dvh',
              backgroundColor: LAWAIH_TOKENS.bgBase,
              color: ENCORE.textSecondary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 15,
              fontWeight: 600,
            }}
          >
            Loading Creator Studio...
          </div>
        );
      }

      if (!session || !profile) {
        return (
          <CreatorLoginScreen
            onNavigateCreator={navigateCreator}
            onAuthenticated={handleAuthenticated}
          />
        );
      }

      if (profile.is_banned) {
        const handleAppealSubmit = async (e: React.FormEvent) => {
          e.preventDefault();
          if (appealSending) return;
          setAppealSending(true);
          setAppealError(null);
          const res = await submitModerationReport({
            reason: 'Banned Profile Appeal / Report',
            details: appealDetails.trim() || 'Requesting review of banned account status.',
            reporterEmail: appealEmail.trim() || profile.email,
            profileSlug: profile.slug || undefined,
            profileName: profile.display_name,
          });
          setAppealSending(false);
          if (!res.ok) {
            setAppealError(res.error || 'Unable to submit report right now.');
            return;
          }
          setAppealSent(true);
          setAppealDetails('');
        };

        return (
          <div
            style={{
              minHeight: '100dvh',
              backgroundColor: LAWAIH_TOKENS.bgBase,
              color: LAWAIH_TOKENS.textPrimary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 24,
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: 520,
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                borderRadius: 14,
                border: '1px solid rgba(233,20,41,0.45)',
                padding: 28,
              }}
            >
              <span
                style={{
                  display: 'inline-block',
                  backgroundColor: 'rgba(233,20,41,0.16)',
                  color: '#FF5A65',
                  fontSize: 11,
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  padding: '4px 10px',
                  borderRadius: 9999,
                  marginBottom: 12,
                }}
              >
                Account Banned
              </span>

              <h1 style={{ margin: '0 0 8px', fontSize: 24, fontWeight: 800 }}>
                Profile banned due to violations
              </h1>
              <p style={{ margin: '0 0 16px', color: ENCORE.textSecondary, fontSize: 14, lineHeight: 1.55 }}>
                Your profile has been banned due to policy violations. Uploads and public profile visibility are disabled.
              </p>

              {profile.ban_reason ? (
                <div
                  style={{
                    backgroundColor: 'rgba(233,20,41,0.1)',
                    borderRadius: 8,
                    padding: '10px 14px',
                    marginBottom: 16,
                    fontSize: 13,
                    color: '#FFB4B9',
                  }}
                >
                  <strong>Violation Reason:</strong> {profile.ban_reason}
                </div>
              ) : null}

              {banAlerts.length > 0 ? (
                <div style={{ marginBottom: 18, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {banAlerts.slice(0, 3).map((al) => (
                    <div
                      key={al.id}
                      style={{
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        borderRadius: 8,
                        padding: '10px 12px',
                        fontSize: 12.5,
                        color: ENCORE.textSecondary,
                      }}
                    >
                      <div style={{ color: LAWAIH_TOKENS.textPrimary, fontWeight: 700, marginBottom: 2 }}>
                        {al.title}
                      </div>
                      <div>{al.message}</div>
                    </div>
                  ))}
                </div>
              ) : null}

              {appealSent ? (
                <div
                  style={{
                    backgroundColor: 'rgba(52, 136, 136,0.12)',
                    color: ENCORE.accentGreen,
                    borderRadius: 10,
                    padding: '14px 16px',
                    fontSize: 13.5,
                    fontWeight: 700,
                    marginBottom: 18,
                  }}
                >
                  Report submitted. A community member will contact you soon.
                </div>
              ) : (
                <form
                  onSubmit={handleAppealSubmit}
                  style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 18 }}
                >
                  <div style={{ fontSize: 13, fontWeight: 700, color: LAWAIH_TOKENS.textPrimary }}>
                    Report or Request Review
                  </div>
                  <input
                    type="text"
                    value={appealEmail}
                    onChange={(e) => setAppealEmail(e.target.value)}
                    placeholder="Contact address for follow-up"
                    style={{
                      height: 38,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.12)',
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                    }}
                  />
                  <textarea
                    value={appealDetails}
                    onChange={(e) => setAppealDetails(e.target.value)}
                    placeholder="Describe why this action should be reviewed..."
                    rows={3}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.12)',
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      resize: 'vertical',
                    }}
                  />
                  {appealError ? (
                    <div style={{ color: '#FF5A65', fontSize: 12.5 }}>{appealError}</div>
                  ) : null}
                  <button
                    type="submit"
                    disabled={appealSending}
                    style={{
                      height: 40,
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: '#FFFFFF',
                      color: LAWAIH_TOKENS.bgVoid,
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: appealSending ? 'wait' : 'pointer',
                    }}
                  >
                    {appealSending ? 'Submitting...' : 'Submit Report'}
                  </button>
                </form>
              )}

              <button
                type="button"
                onClick={async () => {
                  await signOutCreator();
                  handleSignedOut();
                }}
                style={{
                  height: 38,
                  padding: '0 20px',
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.2)',
                  background: 'transparent',
                  color: ENCORE.textSecondary,
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Sign out
              </button>
            </div>
          </div>
        );
      }

      if (!profile.onboarding_completed || normalizedSub === '/onboarding') {
        return (
          <CreatorOnboardingScreen
            profile={profile}
            onCompleted={(updated) => {
              setProfile(updated);
              navigateCreator('/dashboard');
            }}
            onSignedOut={handleSignedOut}
          />
        );
      }

      if (isAdminRoute) {
        if (profile.role !== 'admin') {
          return (
            <CreatorStudioScreen
              section="dashboard"
              session={session}
              profile={profile}
              onProfileUpdated={setProfile}
              onNavigateCreator={navigateCreator}
              onSignedOut={handleSignedOut}
            />
          );
        }
        return (
          <CreatorAdminScreen
            tab={normalizedSub === '/admin/uploads' ? 'uploads' : 'accounts'}
            session={session}
            adminProfile={profile}
            onNavigateCreator={navigateCreator}
          />
        );
      }

      const sectionMap: Record<string, StudioSection> = {
        '/dashboard': 'dashboard',
        '/upload': 'upload',
        '/content': 'content',
        '/profile': 'profile',
      };
      return (
        <CreatorStudioScreen
          section={sectionMap[normalizedSub] || 'dashboard'}
          session={session}
          profile={profile}
          onProfileUpdated={setProfile}
          onNavigateCreator={navigateCreator}
          onSignedOut={handleSignedOut}
        />
      );
    }

    // Unknown creator subpath falls back cleanly to portal home
    return (
      <CreatorLandingScreen
        isSignedIn={Boolean(session)}
        onNavigateCreator={onNavigateAppPath}
      />
    );
  };

  if (isEditorialPage) {
    return <>{renderContent()}</>;
  }

  return (
    <div
      ref={scrollRef}
      style={{
        width: '100%',
        height: '100dvh',
        overflowY: 'auto',
        overflowX: 'hidden',
        backgroundColor: LAWAIH_TOKENS.bgVoid,
        fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif",
      }}
    >
      {renderContent()}
    </div>
  );
};
