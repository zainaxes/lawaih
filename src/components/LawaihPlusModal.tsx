/**
 * Lawaih Phase 6 — Ethical Monetization Modal ("Lawaih Plus & Scholar Patronage")
 *
 * Design principles:
 *  - Authentic Spotify Encore dark surface system (#121212, #181818, #1ED760, zero cluttered borders)
 *  - Explicitly guarantees 100% Free, Zero-Ads Quran Playback Forever
 *  - Transparent User-Centric Payout model: 70% of membership goes strictly to the
 *    verified Ahl-us-Sunnah scholars the member organically listens to
 */

import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../constants/encoreTheme';
import { creatorSupabase } from '../services/creatorService';

interface LawaihPlusModalProps {
  visible: boolean;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

interface BillingStatus {
  tier: 'free' | 'plus' | 'patron';
}

export const LawaihPlusModal: React.FC<LawaihPlusModalProps> = ({
  visible,
  onClose,
  onShowToast,
}) => {
  const [selectedPlan, setSelectedPlan] = useState<'plus_monthly' | 'patron_monthly'>('plus_monthly');
  const [currentTier, setCurrentTier] = useState<'free' | 'plus' | 'patron'>('free');
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return;
    let active = true;
    setStatusMessage(null);
    creatorSupabase.auth
      .getSession()
      .then(async ({ data }) => {
        const token = data.session?.access_token;
        if (!token || !active) return;
        const res = await fetch('/api/v1/billing/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok && active) {
          const json = await res.json();
          const st = json?.data as BillingStatus | undefined;
          if (st?.tier) setCurrentTier(st.tier);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [visible]);

  if (!visible || Platform.OS !== 'web') return null;

  const handleCheckout = async () => {
    setSubmitting(true);
    setStatusMessage(null);
    try {
      const { data } = await creatorSupabase.auth.getSession();
      const token = data.session?.access_token;
      if (!token) {
        setStatusMessage('Sign in via Lawaih for Creators / Account to activate Lawaih Plus.');
        setSubmitting(false);
        return;
      }

      const res = await fetch('/api/v1/billing/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ plan: selectedPlan }),
      });
      const json = await res.json();
      if (res.ok && json?.data?.checkout_url) {
        window.location.assign(json.data.checkout_url);
        return;
      }
      const msg = json?.error || 'Checkout is temporarily unavailable.';
      setStatusMessage(msg);
      onShowToast?.(msg);
    } catch {
      setStatusMessage('Unable to connect to billing service right now.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Lawaih Plus Ethical Membership"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 960,
        backgroundColor: 'rgba(0, 0, 0, 0.78)',
        backdropFilter: 'blur(6px)',
        WebkitBackdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 540,
          backgroundColor: ENCORE.bgBase,
          borderRadius: 12,
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.65)',
        }}
      >
        {/* Top Ambient Header */}
        <div
          style={{
            padding: '24px 24px 18px',
            background: 'linear-gradient(180deg, rgba(30,215,96,0.22) 0%, #121212 100%)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div>
            <div
              style={{
                color: ENCORE.accentGreen,
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
              }}
            >
              100% Free, Zero-Ads Quran Forever
            </div>
            <h2
              style={{
                margin: '6px 0 4px',
                color: ENCORE.textPrimary,
                fontSize: 24,
                fontWeight: 800,
                letterSpacing: '-0.02em',
              }}
            >
              Support Scholars with Lawaih Plus
            </h2>
            <p style={{ margin: 0, color: ENCORE.textSecondary, fontSize: 13.5, lineHeight: 1.5 }}>
              70% of your monthly membership goes directly to the verified Ahl-us-Sunnah scholars
              and Qaris you organically listen to — never pooled into viral spam.
            </p>
          </div>
          <button
            type="button"
            aria-label="Close Lawaih Plus"
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: 'none',
              backgroundColor: 'rgba(255,255,255,0.08)',
              color: ENCORE.textPrimary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Ionicons name="close" size={18} color={ENCORE.textPrimary} />
          </button>
        </div>

        {/* Plan Selector */}
        <div style={{ padding: '4px 24px 24px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {currentTier !== 'free' ? (
            <div
              style={{
                padding: '10px 14px',
                borderRadius: 8,
                backgroundColor: 'rgba(30,215,96,0.14)',
                color: ENCORE.accentGreen,
                fontSize: 13,
                fontWeight: 700,
              }}
            >
              Active Membership: Lawaih {currentTier === 'patron' ? 'Patron' : 'Plus'} — JazakAllahu Khayran!
            </div>
          ) : null}

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {[
              {
                key: 'plus_monthly' as const,
                title: 'Lawaih Plus',
                price: '$4.99 / mo',
                desc: 'Lossless master audio, smart offline packs & user-centric scholar payouts',
              },
              {
                key: 'patron_monthly' as const,
                title: 'Lawaih Patron',
                price: '$9.99 / mo',
                desc: '2x monthly scholar payout pool + Patron support for Archive & Sunni Kutub',
              },
            ].map((plan) => {
              const active = selectedPlan === plan.key;
              return (
                <button
                  key={plan.key}
                  type="button"
                  onClick={() => setSelectedPlan(plan.key)}
                  style={{
                    textAlign: 'left',
                    padding: 14,
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: active ? '#242424' : '#181818',
                    boxShadow: active ? `inset 0 0 0 2px ${ENCORE.accentGreen}` : 'none',
                    cursor: 'pointer',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ color: ENCORE.textPrimary, fontSize: 15, fontWeight: 700 }}>
                    {plan.title}
                  </div>
                  <div style={{ color: ENCORE.accentGreen, fontSize: 17, fontWeight: 800 }}>
                    {plan.price}
                  </div>
                  <div style={{ color: ENCORE.textSecondary, fontSize: 12, lineHeight: 1.4 }}>
                    {plan.desc}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Feature Checklist */}
          <div
            style={{
              backgroundColor: '#181818',
              borderRadius: 8,
              padding: 14,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
            }}
          >
            {[
              'Quran Tilawat stays 100% free & ad-free for everyone',
              'User-centric split: your contribution funds ONLY the scholars you listen to',
              'Uncompressed master audio & expanded Wi-Fi Jumu’ah + Kutub auto-caching',
              'Cancel anytime — zero dark patterns, zero lock-in',
            ].map((item) => (
              <div
                key={item}
                style={{ display: 'flex', alignItems: 'center', gap: 8, color: ENCORE.textPrimary, fontSize: 12.5 }}
              >
                <Ionicons name="checkmark-circle" size={16} color={ENCORE.accentGreen} />
                <span>{item}</span>
              </div>
            ))}
          </div>

          {statusMessage ? (
            <div style={{ color: '#FBBF24', fontSize: 12.5, lineHeight: 1.4 }}>{statusMessage}</div>
          ) : null}

          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10 }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                height: 40,
                padding: '0 18px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: 'rgba(255,255,255,0.08)',
                color: ENCORE.textPrimary,
                fontSize: 13.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Keep Listening Free
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={handleCheckout}
              style={{
                height: 40,
                padding: '0 22px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: '#000000',
                fontSize: 13.5,
                fontWeight: 800,
                cursor: submitting ? 'wait' : 'pointer',
                opacity: submitting ? 0.7 : 1,
              }}
            >
              {submitting
                ? 'Opening Checkout...'
                : selectedPlan === 'patron_monthly'
                  ? 'Continue as Patron'
                  : 'Continue with Plus'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
