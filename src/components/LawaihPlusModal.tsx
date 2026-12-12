import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, Z_INDEX } from '../constants/encoreTheme';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface LawaihPlusModalProps {
  visible: boolean;
  onClose: () => void;
  onShowToast?: (msg: string) => void;
}

const UPCOMING_FEATURES = [
  {
    icon: 'musical-notes-outline' as const,
    label: 'Lossless master audio streaming',
  },
  {
    icon: 'cloud-download-outline' as const,
    label: 'Smart offline archive packs',
  },
  {
    icon: 'heart-outline' as const,
    label: 'Direct support for verified scholars',
  },
];

export const LawaihPlusModal: React.FC<LawaihPlusModalProps> = ({
  visible,
  onClose,
}) => {
  useEffect(() => {
    if (!visible || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [visible, onClose]);

  if (!visible || Platform.OS !== 'web') return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Taffarus Plus"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: Z_INDEX.MODAL_CONTENT,
        backgroundColor: 'rgba(15, 17, 18, 0.78)',
        backdropFilter: 'blur(8px)',
        WebkitBackdropFilter: 'blur(8px)',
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
          maxWidth: 420,
          backgroundColor: LAWAIH_TOKENS.bgBase,
          borderRadius: 14,
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.7)',
        }}
      >
        <div
          style={{
            padding: '24px 24px 16px',
            background: 'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, #121212 100%)',
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div>
            <span
              style={{
                display: 'inline-block',
                fontSize: 10.5,
                fontWeight: 700,
                letterSpacing: '0.08em',
                textTransform: 'uppercase',
                color: ENCORE.accentGreen,
                backgroundColor: 'rgba(52, 136, 136,0.12)',
                padding: '4px 10px',
                borderRadius: 9999,
              }}
            >
              Coming Soon
            </span>
            <h2
              style={{
                margin: '10px 0 4px',
                color: ENCORE.textPrimary,
                fontSize: 22,
                fontWeight: 800,
                letterSpacing: '-0.02em',
              }}
            >
              Taffarus Plus
            </h2>
            <p style={{ margin: 0, color: ENCORE.textSecondary, fontSize: 13.5, lineHeight: 1.45 }}>
              Higher-fidelity audio and direct scholar patronage, built without ads.
            </p>
          </div>

          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              border: 'none',
              backgroundColor: 'rgba(255,255,255,0.08)',
              color: ENCORE.textSecondary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Ionicons name="close" size={18} color="currentColor" />
          </button>
        </div>

        <div style={{ padding: '4px 24px 24px', display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            style={{
              backgroundColor: LAWAIH_TOKENS.bgEditorial,
              borderRadius: 10,
              padding: '6px 14px',
              display: 'flex',
              flexDirection: 'column',
            }}
          >
            {UPCOMING_FEATURES.map((item, idx) => (
              <div
                key={item.label}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 12,
                  padding: '11px 0',
                  borderBottom:
                    idx < UPCOMING_FEATURES.length - 1
                      ? '1px solid rgba(255,255,255,0.06)'
                      : 'none',
                  color: ENCORE.textPrimary,
                  fontSize: 13.5,
                  fontWeight: 500,
                }}
              >
                <Ionicons name={item.icon} size={18} color="#B3B3B3" />
                <span>{item.label}</span>
              </div>
            ))}
          </div>

          <button
            type="button"
            onClick={onClose}
            style={{
              width: '100%',
              height: 40,
              borderRadius: 9999,
              border: 'none',
              backgroundColor: '#FFFFFF',
              color: LAWAIH_TOKENS.bgVoid,
              fontSize: 13.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
