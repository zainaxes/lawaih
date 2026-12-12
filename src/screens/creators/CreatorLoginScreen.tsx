import React, { useEffect, useRef, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../../constants/encoreTheme';
import { LawaihMarkSvg } from '../../components/encore/GlobalTopBar';
import {
  buildMainSiteHref,
  requestEmailOtp,
  signInWithGoogleOAuth,
  verifyEmailOtp,
} from '../../services/creatorService';
import type { Session } from '@supabase/supabase-js';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface CreatorLoginScreenProps {
  onNavigateCreator: (subPath: string) => void;
  onAuthenticated: (session: Session) => void;
}

const GoogleGIcon: React.FC = () => (
  <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3c-1.07.72-2.45 1.14-4.06 1.14-3.12 0-5.77-2.11-6.72-4.95H1.28v3.1A12 12 0 0 0 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.28 14.28A7.22 7.22 0 0 1 4.9 12c0-.79.14-1.56.38-2.28v-3.1H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.1z"
    />
    <path
      fill="#EA4335"
      d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.28 6.62l4 3.1C6.23 6.88 8.88 4.77 12 4.77z"
    />
  </svg>
);

export const CreatorLoginScreen: React.FC<CreatorLoginScreenProps> = ({
  onNavigateCreator,
  onAuthenticated,
}) => {
  const [step, setStep] = useState<'email' | 'otp'>('email');
  const [email, setEmail] = useState('');
  const [otpDigits, setOtpDigits] = useState<string[]>(['', '', '', '', '', '']);
  const [loading, setLoading] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [resendCooldown, setResendCooldown] = useState(0);

  const otpInputRefs = useRef<Array<HTMLInputElement | null>>([]);

  useEffect(() => {
    if (resendCooldown <= 0) return;
    const id = window.setInterval(() => {
      setResendCooldown((c) => (c <= 1 ? 0 : c - 1));
    }, 1000);
    return () => window.clearInterval(id);
  }, [resendCooldown]);

  const handleGoogleSignIn = async () => {
    setError(null);
    setGoogleLoading(true);
    const res = await signInWithGoogleOAuth();
    if (res.error) {
      setError(res.error);
      setGoogleLoading(false);
    }
  };

  const handleRequestOtp = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setError(null);
    setInfo(null);
    setLoading(true);
    const res = await requestEmailOtp(email);
    setLoading(false);
    if (res.error) {
      setError(res.error);
      return;
    }
    setStep('otp');
    setOtpDigits(['', '', '', '', '', '']);
    setResendCooldown(60);
    setInfo(`We sent a 6-digit verification code to ${email.trim().toLowerCase()}.`);
    window.setTimeout(() => otpInputRefs.current[0]?.focus(), 60);
  };

  const submitOtpCode = async (code: string) => {
    setError(null);
    setLoading(true);
    const res = await verifyEmailOtp(email, code);
    setLoading(false);
    if (res.error || !res.session) {
      setError(res.error || 'Invalid or expired verification code.');
      return;
    }
    onAuthenticated(res.session);
  };

  const handleOtpChange = (index: number, raw: string) => {
    const clean = raw.replace(/\D/g, '');
    if (!clean) {
      const next = [...otpDigits];
      next[index] = '';
      setOtpDigits(next);
      return;
    }

    if (clean.length > 1) {
      const pasted = clean.slice(0, 6).split('');
      const next = ['', '', '', '', '', ''];
      pasted.forEach((ch, idx) => {
        next[idx] = ch;
      });
      setOtpDigits(next);
      const focusIdx = Math.min(5, pasted.length);
      otpInputRefs.current[focusIdx]?.focus();
      if (pasted.length === 6) {
        submitOtpCode(next.join(''));
      }
      return;
    }

    const next = [...otpDigits];
    next[index] = clean[0];
    setOtpDigits(next);
    if (index < 5) {
      otpInputRefs.current[index + 1]?.focus();
    } else if (next.every((d) => d.length === 1)) {
      submitOtpCode(next.join(''));
    }
  };

  const handleOtpKeyDown = (index: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !otpDigits[index] && index > 0) {
      otpInputRefs.current[index - 1]?.focus();
    }
  };

  const handleVerifyForm = (e: React.FormEvent) => {
    e.preventDefault();
    submitOtpCode(otpDigits.join(''));
  };

  return (
    <div
      style={{
        minHeight: '100dvh',
        backgroundColor: LAWAIH_TOKENS.bgBase,
        color: LAWAIH_TOKENS.textPrimary,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Minimal Top Bar */}
      <header
        style={{
          height: 72,
          padding: '0 24px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          backgroundColor: LAWAIH_TOKENS.bgVoid,
          borderBottom: '1px solid rgba(255,255,255,0.08)',
        }}
      >
        <button
          type="button"
          onClick={() => onNavigateCreator('/')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 10,
            background: 'transparent',
            border: 'none',
            padding: 0,
            color: LAWAIH_TOKENS.textPrimary,
            cursor: 'pointer',
          }}
        >
          <LawaihMarkSvg size={28} />
          <span style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-0.03em' }}>
            Taffarus for Creators
          </span>
        </button>

        <button
          type="button"
          onClick={() => onNavigateCreator('/')}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: 'transparent',
            border: 'none',
            color: ENCORE.textSecondary,
            fontSize: 13.5,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <Ionicons name="arrow-back" size={16} color={ENCORE.textSecondary} />
          <span>Back to portal</span>
        </button>
      </header>

      {/* Centered Spotify Accounts Auth Column */}
      <main
        style={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '48px 20px 64px',
        }}
      >
        <div style={{ width: '100%', maxWidth: 360 }}>
          <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 22 }}>
            <LawaihMarkSvg size={44} />
          </div>

          <h1
            style={{
              margin: '0 0 8px',
              textAlign: 'center',
              fontSize: 32,
              lineHeight: 1.15,
              fontWeight: 800,
              letterSpacing: '-0.04em',
              color: LAWAIH_TOKENS.textPrimary,
            }}
          >
            {step === 'email' ? 'Welcome back' : 'Check your email'}
          </h1>

          <p
            style={{
              margin: '0 0 28px',
              textAlign: 'center',
              fontSize: 14.5,
              lineHeight: 1.55,
              color: ENCORE.textSecondary,
            }}
          >
            {step === 'email'
              ? 'Sign in or claim your free Creator Studio profile on Taffarus.'
              : info || 'Enter the 6-digit code sent to your inbox.'}
          </p>

          {error ? (
            <div
              role="alert"
              style={{
                marginBottom: 18,
                padding: '12px 14px',
                borderRadius: 6,
                backgroundColor: 'rgba(233, 20, 41, 0.14)',
                border: '1px solid rgba(233, 20, 41, 0.5)',
                color: '#FFD2D6',
                fontSize: 13.5,
                lineHeight: 1.45,
                display: 'flex',
                alignItems: 'flex-start',
                gap: 8,
              }}
            >
              <Ionicons name="alert-circle" size={18} color={ENCORE.accentLive} style={{ flexShrink: 0, marginTop: 1 }} />
              <span>{error}</span>
            </div>
          ) : null}

          {step === 'email' ? (
            <>
              <button
                type="button"
                disabled={googleLoading || loading}
                onClick={handleGoogleSignIn}
                style={{
                  width: '100%',
                  height: 48,
                  borderRadius: 9999,
                  border: '1px solid rgba(111, 179, 179, 0.42)',
                  backgroundColor: LAWAIH_TOKENS.bgElevated,
                  backgroundImage: 'none',
                  appearance: 'none',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: googleLoading ? 'wait' : 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 12,
                  transition: 'background-color 0.15s ease, border-color 0.15s ease',
                }}
              >
                <GoogleGIcon />
                <span>{googleLoading ? 'Connecting to Google...' : 'Continue with Google'}</span>
              </button>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  margin: '24px 0',
                }}
              >
                <div style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.12)' }} />
                <span style={{ color: ENCORE.textSubdued, fontSize: 12.5, fontWeight: 600 }}>or</span>
                <div style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.12)' }} />
              </div>

              <form onSubmit={handleRequestOtp} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <div>
                  <label
                    htmlFor="creator-login-email"
                    style={{
                      display: 'block',
                      marginBottom: 8,
                      fontSize: 13.5,
                      fontWeight: 700,
                      color: LAWAIH_TOKENS.textPrimary,
                    }}
                  >
                    Email address
                  </label>
                  <input
                    id="creator-login-email"
                    type="email"
                    autoComplete="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="name@domain.com"
                    style={{
                      width: '100%',
                      height: 48,
                      padding: '0 14px',
                      borderRadius: 4,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 15,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>

                <button
                  type="submit"
                  disabled={loading || !email.trim()}
                  style={{
                    width: '100%',
                    height: 48,
                    borderRadius: 9999,
                    border: loading || !email.trim()
                      ? '1px solid rgba(229, 229, 231, 0.18)'
                      : '1px solid #6FB3B3',
                    backgroundColor: loading || !email.trim() ? LAWAIH_TOKENS.bgCharcoal : LAWAIH_TOKENS.accentPrimaryHover,
                    backgroundImage: 'none',
                    appearance: 'none',
                    color: loading || !email.trim() ? '#B8C2C2' : LAWAIH_TOKENS.bgEditorial,
                    fontSize: 15,
                    fontWeight: 700,
                    cursor: loading ? 'wait' : !email.trim() ? 'not-allowed' : 'pointer',
                    opacity: 1,
                    transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease',
                  }}
                >
                  {loading ? 'Sending 6-digit code...' : 'Continue'}
                </button>
              </form>
            </>
          ) : (
            <form onSubmit={handleVerifyForm} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div>
                <label
                  htmlFor="otp-box-0"
                  style={{
                    display: 'block',
                    marginBottom: 10,
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: LAWAIH_TOKENS.textPrimary,
                    textAlign: 'center',
                  }}
                >
                  6-digit verification code
                </label>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(6, 1fr)', gap: 8 }}>
                  {otpDigits.map((digit, idx) => (
                    <input
                      key={idx}
                      id={`otp-box-${idx}`}
                      ref={(el) => {
                        otpInputRefs.current[idx] = el;
                      }}
                      type="text"
                      inputMode="numeric"
                      autoComplete={idx === 0 ? 'one-time-code' : 'off'}
                      maxLength={6}
                      value={digit}
                      onChange={(e) => handleOtpChange(idx, e.target.value)}
                      onKeyDown={(e) => handleOtpKeyDown(idx, e)}
                      aria-label={`Digit ${idx + 1}`}
                      style={{
                        width: '100%',
                        height: 54,
                        borderRadius: 6,
                        border: digit ? '1.5px solid #FFFFFF' : `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 22,
                        fontWeight: 800,
                        textAlign: 'center',
                        boxSizing: 'border-box',
                      }}
                    />
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={loading || otpDigits.join('').length !== 6}
                style={{
                  width: '100%',
                  height: 48,
                  borderRadius: 9999,
                  border: loading || otpDigits.join('').length !== 6
                    ? '1px solid rgba(229, 229, 231, 0.18)'
                    : '1px solid #6FB3B3',
                  backgroundColor: loading || otpDigits.join('').length !== 6 ? LAWAIH_TOKENS.bgCharcoal : LAWAIH_TOKENS.accentPrimaryHover,
                  backgroundImage: 'none',
                  appearance: 'none',
                  color: loading || otpDigits.join('').length !== 6 ? '#B8C2C2' : LAWAIH_TOKENS.bgEditorial,
                  fontSize: 15,
                  fontWeight: 700,
                  cursor: loading ? 'wait' : otpDigits.join('').length !== 6 ? 'not-allowed' : 'pointer',
                  opacity: 1,
                  transition: 'background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease',
                }}
              >
                {loading ? 'Verifying...' : 'Verify & continue'}
              </button>

              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                  paddingTop: 4,
                }}
              >
                <button
                  type="button"
                  disabled={resendCooldown > 0 || loading}
                  onClick={() => handleRequestOtp()}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    color: resendCooldown > 0 ? ENCORE.textSubdued : '#FFFFFF',
                    fontSize: 13.5,
                    fontWeight: 600,
                    cursor: resendCooldown > 0 ? 'default' : 'pointer',
                    textDecoration: resendCooldown > 0 ? 'none' : 'underline',
                  }}
                >
                  {resendCooldown > 0 ? `Resend code in ${resendCooldown}s` : 'Resend code'}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setStep('email');
                    setError(null);
                    setInfo(null);
                  }}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    color: ENCORE.textSecondary,
                    fontSize: 13.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Change email
                </button>
              </div>
            </form>
          )}

          <p
            style={{
              margin: '32px 0 0',
              textAlign: 'center',
              fontSize: 12,
              lineHeight: 1.6,
              color: ENCORE.textSubdued,
            }}
          >
            By continuing, you agree to Taffarus&apos;s{' '}
            <a href={buildMainSiteHref('/terms')} style={{ color: ENCORE.textSecondary }}>
              Terms
            </a>
            ,{' '}
            <a href={buildMainSiteHref('/privacy')} style={{ color: ENCORE.textSecondary }}>
              Privacy Policy
            </a>
            , and Ahl-us-Sunnah wal-Jama&apos;ah publishing standards.
          </p>
        </div>
      </main>
    </div>
  );
};
