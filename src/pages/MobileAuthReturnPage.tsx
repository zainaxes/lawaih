import React, { useEffect, useMemo } from 'react';
import { LAWAIH_TOKENS } from '../theme/tokens';

export const MobileAuthReturnPage: React.FC = () => {
  const deepLinkUrl = useMemo(() => {
    if (typeof window === 'undefined') return 'com.zainaxes.lawaih://auth/callback';
    return `com.zainaxes.lawaih://auth/callback${window.location.search || ''}${window.location.hash || ''}`;
  }, []);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const timer = window.setTimeout(() => {
      try {
        window.location.href = deepLinkUrl;
      } catch {
        // Fallback handled by manual button below
      }
    }, 80);
    return () => window.clearTimeout(timer);
  }, [deepLinkUrl]);

  return (
    <div
      style={{
        minHeight: '100dvh',
        backgroundColor: LAWAIH_TOKENS.bgVoid,
        color: '#E5E5E7',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        fontFamily: 'var(--font-sans, "Plus Jakarta Sans", system-ui, sans-serif)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 400,
          backgroundColor: '#141416',
          border: '1px solid rgba(255,255,255,0.1)',
          borderRadius: 18,
          padding: '28px 24px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 16,
          boxShadow: '0 24px 64px rgba(0,0,0,0.6)',
        }}
      >
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: '50%',
            backgroundColor: 'rgba(52, 136, 136, 0.16)',
            border: '1px solid rgba(52, 136, 136, 0.45)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <path
              d="M9 6v12h6.5"
              stroke="#348888"
              strokeWidth="2.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <h1 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: '#FFFFFF' }}>
          Signed in to Taffarus
        </h1>
        <p style={{ margin: 0, fontSize: 13.5, lineHeight: 1.55, color: '#8E9696' }}>
          Returning you to the Taffarus app automatically. If your browser did not switch back, tap
          the button below.
        </p>

        <a
          href={deepLinkUrl}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: '100%',
            height: 46,
            borderRadius: 9999,
            backgroundColor: '#348888',
            color: '#FFFFFF',
            fontSize: 14,
            fontWeight: 700,
            textDecoration: 'none',
            letterSpacing: '0.02em',
          }}
        >
          Open Taffarus App
        </a>
      </div>
    </div>
  );
};
