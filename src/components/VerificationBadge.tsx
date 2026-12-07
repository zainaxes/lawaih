import React, { useState } from 'react';
import { Platform } from 'react-native';
import type { BadgeTier } from '../types/catalog';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { Z_INDEX } from '../theme/zIndex';

interface VerificationBadgeProps {
  tier?: BadgeTier | null;
  fallbackVerified?: boolean;
  size?: 'sm' | 'md' | 'lg';
  showLabel?: boolean;
}

const DEFAULT_VERIFIED_TIER: BadgeTier = {
  id: 'default-verified',
  slug: 'verified',
  name: 'Verified',
  color_hex: LAWAIH_TOKENS.accentVerified,
  label_text: null,
  tooltip_text: 'Verified creator or scholar account',
};

function getCheckStrokeColor(hex: string): string {
  const clean = String(hex || '').replace('#', '');
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return '#FFFFFF';
  const r = parseInt(clean.slice(0, 2), 16) / 255;
  const g = parseInt(clean.slice(2, 4), 16) / 255;
  const b = parseInt(clean.slice(4, 6), 16) / 255;
  const toLinear = (c: number) => (c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
  const luminance = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
  return luminance > 0.48 ? '#111827' : '#FFFFFF';
}

export const VerificationBadge: React.FC<VerificationBadgeProps> = ({
  tier,
  fallbackVerified = false,
  size = 'md',
  showLabel = false,
}) => {
  const [tooltipOpen, setTooltipOpen] = useState(false);

  const effectiveTier = tier || (fallbackVerified ? DEFAULT_VERIFIED_TIER : null);
  if (!effectiveTier) return null;

  const px = size === 'sm' ? 14 : size === 'lg' ? 20 : 16;
  const fillHex = effectiveTier.color_hex || '#3B82F6';
  const checkHex = getCheckStrokeColor(fillHex);

  if (Platform.OS !== 'web') {
    return null;
  }

  return (
    <span
      style={{
        position: 'relative',
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        flexShrink: 0,
      }}
      onMouseEnter={() => setTooltipOpen(true)}
      onMouseLeave={() => setTooltipOpen(false)}
    >
      <span
        role="img"
        aria-label={effectiveTier.tooltip_text || effectiveTier.name}
        title={effectiveTier.tooltip_text || effectiveTier.name}
        onClick={(e) => {
          e.stopPropagation();
          setTooltipOpen((v) => !v);
        }}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          cursor: 'help',
        }}
      >
        <svg width={px} height={px} viewBox="0 0 24 24" aria-hidden="true">
          <path
            fill={fillHex}
            d="M12 2l2.39 1.72 2.94-.32 1.18 2.71 2.71 1.18-.32 2.94L22 12l-1.1 1.77.32 2.94-2.71 1.18-1.18 2.71-2.94-.32L12 22l-2.39-1.72-2.94.32-1.18-2.71-2.71-1.18.32-2.94L2 12l1.1-1.77-.32-2.94 2.71-1.18 1.18-2.71 2.94.32L12 2z"
          />
          <path
            fill="none"
            stroke={checkHex}
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            d="M8.5 12.2l2.3 2.3 4.8-5.1"
          />
        </svg>
      </span>

      {showLabel && effectiveTier.label_text ? (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            padding: size === 'sm' ? '1px 6px' : '2px 8px',
            borderRadius: 9999,
            backgroundColor: `${fillHex}24`,
            border: `1px solid ${fillHex}66`,
            color: fillHex,
            fontSize: size === 'sm' ? 10.5 : 11.5,
            fontWeight: 700,
            letterSpacing: '0.02em',
            lineHeight: 1.4,
          }}
        >
          {effectiveTier.label_text}
        </span>
      ) : null}

      {tooltipOpen && effectiveTier.tooltip_text ? (
        <span
          role="tooltip"
          style={{
            position: 'absolute',
            bottom: 'calc(100% + 6px)',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: Z_INDEX.POPOVER_MENU,
            whiteSpace: 'nowrap',
            padding: '5px 9px',
            borderRadius: LAWAIH_TOKENS.radiusCard,
            backgroundColor: LAWAIH_TOKENS.bgCharcoal,
            border: `1px solid ${LAWAIH_TOKENS.borderStrong}`,
            color: LAWAIH_TOKENS.textPrimary,
            fontSize: 11.5,
            fontWeight: 600,
            boxShadow: '0 8px 20px rgba(0,0,0,0.55)',
            pointerEvents: 'none',
          }}
        >
          {effectiveTier.tooltip_text}
        </span>
      ) : null}
    </span>
  );
};
