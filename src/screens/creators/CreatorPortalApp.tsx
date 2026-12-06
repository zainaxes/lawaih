import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { ENCORE } from '../../constants/encoreTheme';
import {
  CreatorProfile,
  buildCreatorHref,
  creatorSupabase,
  fetchOrEnsureCreatorProfile,
  getCreatorSession,
  signOutCreator,
} from '../../services/creatorService';
import { CreatorLandingScreen } from './CreatorLandingScreen';
import { CreatorSitelinkPages, CreatorSitelinkSlug } from './CreatorSitelinkPages';
import { CreatorLoginScreen } from './CreatorLoginScreen';
import { CreatorOnboardingScreen } from './CreatorOnboardingScreen';
import { CreatorStudioScreen, StudioSection } from './CreatorStudioScreen';
import { CreatorAdminScreen } from './CreatorAdminScreen';
import { bindNativeOAuthListeners } from '../../platform/authAdapter';

interface CreatorPortalAppProps {
  subPath: string;
  onNavigateAppPath: (path: string) => void;
}

const SITELINK_SLUGS: Set<string> = new Set([
  'get-started',
  'access',
  'publishing',
  'guide',
  'support',
]);

const ROUTE_META: Record<string, { title: string; desc: string }> = {
  '/': {
    title: 'Lawaih for Creators — Publish Quran, Naat, Bayans & Sunni Kutub',
    desc: '100% free, zero-ads Ahl-us-Sunnah wal-Jama’ah creator portal. Claim your verified scholar profile and publish audio & PDF Kutub permanently.',
  },
  '/get-started': {
    title: 'Get Started — Lawaih for Creators',
    desc: 'Create your free Creator Studio account, claim your verified scholar URL, and publish your first release.',
  },
  '/access': {
    title: 'Get Access & Verification — Lawaih for Creators',
    desc: 'How scholar profile verification and the Lawaih Blue Tick work for Qaris, Naat Khawans, and Sunni publishers.',
  },
  '/publishing': {
    title: 'Publishing Guidelines & Formats — Lawaih for Creators',
    desc: 'Ahl-us-Sunnah wal-Jama’ah content standards, attribution rules, and Internet Archive preservation.',
  },
  '/guide': {
    title: 'Creator Handbook & Technical Specs — Lawaih for Creators',
    desc: 'Audio bitrates, PDF optimization, WebP artwork, Quran Surah sync, and Urdu Nastaliq Naat kalam formatting.',
  },
  '/support': {
    title: 'Creator Support & FAQ — Lawaih for Creators',
    desc: 'Answers to common Creator Studio questions and direct contact with the Lawaih moderation team.',
  },
  '/login': {
    title: 'Sign in — Lawaih for Creators',
    desc: 'Sign in with Google or a 6-digit email verification code to access Lawaih Creator Studio.',
  },
  '/onboarding': {
    title: 'Complete Your Profile — Lawaih for Creators',
    desc: 'Set up your public Lawaih scholar profile, portrait, and permanent URL.',
  },
  '/dashboard': {
    title: 'Studio Overview — Lawaih for Creators',
    desc: 'Manage your published Quran Tilawat, Naat Sharif, Bayans, and Sunni Kutub.',
  },
  '/upload': {
    title: 'Upload Audio or Book — Lawaih for Creators',
    desc: 'Stream MP3, M4A, or PDF releases directly to permanent archive storage.',
  },
  '/content': {
    title: 'My Content — Lawaih for Creators',
    desc: 'Edit metadata or remove your published Lawaih releases.',
  },
  '/profile': {
    title: 'Public Profile — Lawaih for Creators',
    desc: 'Customize your public Lawaih scholar profile, avatar, banner, and biography.',
  },
  '/admin': {
    title: 'Admin Console — Lawaih for Creators',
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
      setAuthReady(true);
      return;
    }
    const p = await fetchOrEnsureCreatorProfile(nextSession);
    setProfile(p);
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

  // Dynamic <title> and <meta name="description"> for Creator Portal routes
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const key = normalizedSub.startsWith('/admin') ? '/admin' : normalizedSub;
    const meta = ROUTE_META[key] || ROUTE_META['/'];
    document.title = meta.title;
    const descEl = document.querySelector('meta[name="description"]');
    if (descEl) descEl.setAttribute('content', meta.desc);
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

  const renderContent = () => {
    // Public landing & sitelink routes
    if (normalizedSub === '/') {
      return (
        <CreatorLandingScreen
          isSignedIn={Boolean(session)}
          onNavigateCreator={navigateCreator}
        />
      );
    }

    const stripped = normalizedSub.replace(/^\//, '');
    if (SITELINK_SLUGS.has(stripped)) {
      return (
        <CreatorSitelinkPages
          page={stripped as CreatorSitelinkSlug}
          isSignedIn={Boolean(session)}
          onNavigateCreator={navigateCreator}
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
              backgroundColor: '#121212',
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
        return (
          <div
            style={{
              minHeight: '100dvh',
              backgroundColor: '#121212',
              color: '#FFFFFF',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 24,
            }}
          >
            <div
              style={{
                maxWidth: 460,
                backgroundColor: '#181818',
                borderRadius: 12,
                border: '1px solid rgba(233,20,41,0.45)',
                padding: 28,
              }}
            >
              <h1 style={{ margin: '0 0 10px', fontSize: 24, fontWeight: 800 }}>
                Creator account suspended
              </h1>
              <p style={{ margin: '0 0 20px', color: ENCORE.textSecondary, fontSize: 14.5, lineHeight: 1.6 }}>
                Uploading and public creator visibility are currently disabled for this account. To request a review, contact <strong style={{ color: '#FFFFFF' }}>report@zainaxes.com</strong>.
              </p>
              <button
                type="button"
                onClick={async () => {
                  await signOutCreator();
                  handleSignedOut();
                }}
                style={{
                  height: 42,
                  padding: '0 22px',
                  borderRadius: 9999,
                  border: '1px solid #727272',
                  background: 'transparent',
                  color: '#FFFFFF',
                  fontSize: 14,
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
        onNavigateCreator={navigateCreator}
      />
    );
  };

  return (
    <div
      ref={scrollRef}
      style={{
        width: '100%',
        height: '100dvh',
        overflowY: 'auto',
        overflowX: 'hidden',
        backgroundColor: '#000000',
        fontFamily: "'Plus Jakarta Sans', 'Inter', system-ui, sans-serif",
      }}
    >
      {renderContent()}
    </div>
  );
};
