import React, { useCallback, useEffect, useState } from 'react';
import { Ionicons } from '@expo/vector-icons';
import type { Session } from '@supabase/supabase-js';
import { ENCORE } from '../../constants/encoreTheme';
import { LawaihMarkSvg } from '../../components/encore/GlobalTopBar';
import {
  CreatorProfile,
  creatorSupabase,
  fetchOrEnsureCreatorProfile,
  getCreatorSession,
  signOutCreator,
  verifyEmailOtp,
} from '../../services/creatorService';
import { CreatorAdminScreen } from './CreatorAdminScreen';

type VaultAuthView = 'password' | 'forgot-email' | 'forgot-otp' | 'forgot-newpass';

export const AdminVaultPortal: React.FC = () => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<CreatorProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);

  const [view, setView] = useState<VaultAuthView>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  const [otpCode, setOtpCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [needsPasswordReset, setNeedsPasswordReset] = useState(false);

  const hydrateAdminSession = useCallback(async (nextSession: Session | null) => {
    if (!nextSession) {
      setSession(null);
      setProfile(null);
      setAuthReady(true);
      return;
    }
    const p = await fetchOrEnsureCreatorProfile(nextSession);
    if (!p || p.role !== 'admin' || p.is_banned) {
      await signOutCreator();
      setSession(null);
      setProfile(null);
      setAuthReady(true);
      setError('Access denied: administrator privileges are required.');
      return;
    }
    setSession(nextSession);
    setProfile(p);
    setAuthReady(true);
  }, []);

  useEffect(() => {
    let active = true;
    if (typeof document !== 'undefined') {
      document.title = 'Restricted Vault · ZainAxes Operations';
    }
    getCreatorSession().then((s) => {
      if (active) hydrateAdminSession(s);
    });
    const { data: sub } = creatorSupabase.auth.onAuthStateChange((_ev, nextSession) => {
      if (active) hydrateAdminSession(nextSession);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, [hydrateAdminSession]);

  const handlePasswordLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!cleanEmail || !password) {
      setError('Enter administrator email and password.');
      return;
    }
    setBusy(true);
    const { data, error: signErr } = await creatorSupabase.auth.signInWithPassword({
      email: cleanEmail,
      password,
    });
    setBusy(false);
    if (signErr || !data.session) {
      setError(signErr?.message || 'Invalid email or password.');
      return;
    }
    await hydrateAdminSession(data.session);
  };

  const handleRequestRecoveryOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanEmail = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError('Enter a valid administrator email address.');
      return;
    }
    setBusy(true);
    const { error: otpErr } = await creatorSupabase.auth.signInWithOtp({
      email: cleanEmail,
      options: { shouldCreateUser: false },
    });
    setBusy(false);
    if (otpErr) {
      setError(otpErr.message);
      return;
    }
    setOtpCode('');
    setView('forgot-otp');
    setNotice(`6-digit verification code dispatched to ${cleanEmail}.`);
  };

  const handleVerifyRecoveryOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    const cleanEmail = email.trim().toLowerCase();
    const res = await verifyEmailOtp(cleanEmail, otpCode);
    if (res.error || !res.session) {
      setError(res.error || 'Verification failed.');
      return;
    }
    setNeedsPasswordReset(true);
    setView('forgot-newpass');
    await hydrateAdminSession(res.session);
  };

  const handleSaveNewPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);
    if (newPassword.length < 12) {
      setError('Choose a strong password of at least 12 characters.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }
    setBusy(true);
    const { error: updErr } = await creatorSupabase.auth.updateUser({
      password: newPassword,
    });
    setBusy(false);
    if (updErr) {
      setError(updErr.message);
      return;
    }
    setNeedsPasswordReset(false);
    setNewPassword('');
    setConfirmPassword('');
    setNotice('Administrator password updated.');
  };

  const handleSignOut = async () => {
    await signOutCreator();
    setSession(null);
    setProfile(null);
    setPassword('');
    setNeedsPasswordReset(false);
    setView('password');
    setNotice('Vault locked.');
  };

  if (!authReady) {
    return (
      <div
        style={{
          minHeight: '100dvh',
          backgroundColor: '#000000',
          color: ENCORE.textSecondary,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
          fontSize: 14,
          fontWeight: 600,
        }}
      >
        Verifying vault session...
      </div>
    );
  }

  if (session && profile && profile.role === 'admin' && !profile.is_banned && !needsPasswordReset) {
    return (
      <CreatorAdminScreen
        tab="accounts"
        session={session}
        adminProfile={profile}
        onNavigateCreator={() => {}}
        isVault
        onSignedOut={handleSignOut}
      />
    );
  }

  return (
    <div
      style={{
        minHeight: '100dvh',
        backgroundColor: '#000000',
        color: '#FFFFFF',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 24,
        fontFamily: "'Plus Jakarta Sans', system-ui, sans-serif",
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 420,
          backgroundColor: '#121212',
          borderRadius: 12,
          border: '1px solid rgba(255,255,255,0.1)',
          padding: '32px 28px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <LawaihMarkSvg size={28} />
          <div>
            <div style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-0.02em' }}>
              Operations Control Vault
            </div>
            <div style={{ fontSize: 12, color: ENCORE.accentVerified, fontWeight: 700 }}>
              Restricted Administrator Access
            </div>
          </div>
        </div>

        {error ? (
          <div
            role="alert"
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 8,
              backgroundColor: 'rgba(233,20,41,0.14)',
              border: '1px solid rgba(233,20,41,0.45)',
              color: '#FFB4BC',
              fontSize: 13,
              lineHeight: 1.5,
            }}
          >
            {error}
          </div>
        ) : null}

        {notice ? (
          <div
            style={{
              marginBottom: 16,
              padding: '10px 12px',
              borderRadius: 8,
              backgroundColor: 'rgba(30,215,96,0.12)',
              border: '1px solid rgba(30,215,96,0.35)',
              color: '#B8F7CC',
              fontSize: 13,
              lineHeight: 1.5,
            }}
          >
            {notice}
          </div>
        ) : null}

        {view === 'forgot-newpass' ? (
          <form onSubmit={handleSaveNewPassword} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 14, color: ENCORE.textSecondary }}>
              OTP verified. Set a new strong password (12+ characters).
            </div>
            <div>
              <label htmlFor="vault-new-pass" style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                New Password
              </label>
              <input
                id="vault-new-pass"
                type="password"
                required
                minLength={12}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 12 characters"
                style={{
                  width: '100%',
                  height: 44,
                  padding: '0 14px',
                  borderRadius: 8,
                  border: '1px solid #727272',
                  backgroundColor: '#181818',
                  color: '#FFFFFF',
                  fontSize: 14,
                  boxSizing: 'border-box',
                }}
              />
            </div>
            <div>
              <label htmlFor="vault-confirm-pass" style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                Confirm Password
              </label>
              <input
                id="vault-confirm-pass"
                type="password"
                required
                minLength={12}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Repeat new password"
                style={{
                  width: '100%',
                  height: 44,
                  padding: '0 14px',
                  borderRadius: 8,
                  border: '1px solid #727272',
                  backgroundColor: '#181818',
                  color: '#FFFFFF',
                  fontSize: 14,
                  boxSizing: 'border-box',
                }}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{
                height: 46,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: '#000000',
                fontSize: 14.5,
                fontWeight: 800,
                cursor: busy ? 'wait' : 'pointer',
              }}
            >
              {busy ? 'Saving...' : 'Update Password & Open Vault'}
            </button>
          </form>
        ) : view === 'forgot-otp' ? (
          <form onSubmit={handleVerifyRecoveryOtp} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 13.5, color: ENCORE.textSecondary, lineHeight: 1.5 }}>
              Enter the 6-digit verification code sent to <strong style={{ color: '#FFFFFF' }}>{email}</strong>.
            </div>
            <div>
              <label htmlFor="vault-otp" style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                6-Digit Email OTP
              </label>
              <input
                id="vault-otp"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder="000000"
                style={{
                  width: '100%',
                  height: 48,
                  padding: '0 14px',
                  borderRadius: 8,
                  border: '1px solid #727272',
                  backgroundColor: '#181818',
                  color: '#FFFFFF',
                  fontSize: 20,
                  fontWeight: 800,
                  letterSpacing: '0.3em',
                  textAlign: 'center',
                  boxSizing: 'border-box',
                }}
              />
            </div>
            <button
              type="submit"
              disabled={busy || otpCode.length !== 6}
              style={{
                height: 46,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: '#000000',
                fontSize: 14.5,
                fontWeight: 800,
                cursor: busy ? 'wait' : 'pointer',
                opacity: otpCode.length === 6 ? 1 : 0.6,
              }}
            >
              {busy ? 'Verifying...' : 'Verify OTP & Reset Password'}
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setView('password');
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: ENCORE.textSecondary,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Back to password sign-in
            </button>
          </form>
        ) : view === 'forgot-email' ? (
          <form onSubmit={handleRequestRecoveryOtp} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ fontSize: 13.5, color: ENCORE.textSecondary, lineHeight: 1.5 }}>
              Verify administrator email via 6-digit OTP to set a new password.
            </div>
            <div>
              <label htmlFor="vault-reset-email" style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                Administrator Email
              </label>
              <input
                id="vault-reset-email"
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@domain.com"
                style={{
                  width: '100%',
                  height: 44,
                  padding: '0 14px',
                  borderRadius: 8,
                  border: '1px solid #727272',
                  backgroundColor: '#181818',
                  color: '#FFFFFF',
                  fontSize: 14,
                  boxSizing: 'border-box',
                }}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              style={{
                height: 46,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: '#000000',
                fontSize: 14.5,
                fontWeight: 800,
                cursor: busy ? 'wait' : 'pointer',
              }}
            >
              {busy ? 'Sending code...' : 'Send 6-Digit OTP'}
            </button>
            <button
              type="button"
              onClick={() => {
                setError(null);
                setView('password');
              }}
              style={{
                background: 'transparent',
                border: 'none',
                color: ENCORE.textSecondary,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Back to password sign-in
            </button>
          </form>
        ) : (
          <form onSubmit={handlePasswordLogin} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <label htmlFor="vault-email" style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                Administrator Email
              </label>
              <input
                id="vault-email"
                type="email"
                autoComplete="username"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="admin@domain.com"
                style={{
                  width: '100%',
                  height: 44,
                  padding: '0 14px',
                  borderRadius: 8,
                  border: '1px solid #727272',
                  backgroundColor: '#181818',
                  color: '#FFFFFF',
                  fontSize: 14,
                  boxSizing: 'border-box',
                }}
              />
            </div>

            <div>
              <label htmlFor="vault-password" style={{ display: 'block', fontSize: 12.5, fontWeight: 700, marginBottom: 6 }}>
                Password
              </label>
              <div style={{ position: 'relative' }}>
                <input
                  id="vault-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter administrator password"
                  style={{
                    width: '100%',
                    height: 44,
                    padding: '0 44px 0 14px',
                    borderRadius: 8,
                    border: '1px solid #727272',
                    backgroundColor: '#181818',
                    color: '#FFFFFF',
                    fontSize: 14,
                    boxSizing: 'border-box',
                  }}
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'transparent',
                    border: 'none',
                    color: ENCORE.textSecondary,
                    cursor: 'pointer',
                    padding: 6,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name={showPassword ? 'eye-off-outline' : 'eye-outline'} size={18} />
                </button>
              </div>
            </div>

            <button
              type="submit"
              disabled={busy}
              style={{
                height: 46,
                marginTop: 4,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: '#000000',
                fontSize: 14.5,
                fontWeight: 800,
                cursor: busy ? 'wait' : 'pointer',
              }}
            >
              {busy ? 'Unlocking...' : 'Unlock Admin Vault'}
            </button>

            <button
              type="button"
              onClick={() => {
                setError(null);
                setNotice(null);
                setView('forgot-email');
              }}
              style={{
                marginTop: 4,
                background: 'transparent',
                border: 'none',
                color: ENCORE.textSecondary,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                textDecoration: 'underline',
              }}
            >
              Forgot password? Reset with 6-digit OTP
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
