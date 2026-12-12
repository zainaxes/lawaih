import {
  formatCollectionDuration,
  formatDuration,
  formatPosition,
} from '../utils/formatDuration';
import { LAWAIH_TOKENS, BIDI_TEXT_STYLE, TABULAR_NUMS_STYLE } from '../theme/tokens';
import { Z_INDEX } from '../theme/zIndex';

export {
  formatCollectionDuration,
  formatDuration,
  formatPosition,
  LAWAIH_TOKENS,
  BIDI_TEXT_STYLE,
  TABULAR_NUMS_STYLE,
  Z_INDEX,
};

/**
 * ENCORE aliases mapped 1-to-1 to Taffarus's 5-step elevation ladder and WCAG AA text tokens.
 * Preserves existing import names across components while eliminating legacy Spotify tokens.
 */
export const ENCORE = {
  // 5-Step Surface Elevation Ladder + Matte Black Canvas
  bgVoid: LAWAIH_TOKENS.bgVoid,
  bgBlack: LAWAIH_TOKENS.bgVoid,
  bgBase: LAWAIH_TOKENS.bgBase,
  bgCanvas: LAWAIH_TOKENS.bgCanvas,
  bgSurface: LAWAIH_TOKENS.bgSurface,
  bgSurfaceHover: LAWAIH_TOKENS.bgSurfaceHover,
  bgEditorial: LAWAIH_TOKENS.bgEditorial,
  bgElevated: LAWAIH_TOKENS.bgElevated,
  bgElevatedHover: LAWAIH_TOKENS.bgCharcoal,
  bgCardSolid: LAWAIH_TOKENS.bgCharcoal,
  bgCardSolidHover: LAWAIH_TOKENS.bgElevated,
  bgCharcoal: LAWAIH_TOKENS.bgCharcoal,
  bgChip: LAWAIH_TOKENS.bgCharcoal,

  // Brand & Semantic Accents
  accentPrimary: LAWAIH_TOKENS.accentPrimary,
  accentPrimaryHover: LAWAIH_TOKENS.accentPrimaryHover,
  accentGreen: LAWAIH_TOKENS.accentPrimary,
  accentGreenHover: LAWAIH_TOKENS.accentPrimaryHover,
  accentTeal: LAWAIH_TOKENS.accentPrimary,
  accentTealHover: LAWAIH_TOKENS.accentPrimaryHover,
  accentTealActive: LAWAIH_TOKENS.accentPrimaryActive,
  accentTealSurface: LAWAIH_TOKENS.bgEditorial,
  accentTealRing: LAWAIH_TOKENS.accentRing,
  accentWarm: LAWAIH_TOKENS.accentWarm,
  accentLive: LAWAIH_TOKENS.accentLive,
  accentVerified: LAWAIH_TOKENS.accentVerified,

  // WCAG AA Text Hierarchy
  textPrimary: LAWAIH_TOKENS.textPrimary,
  textHeading: LAWAIH_TOKENS.textHeading,
  textEmphasis: LAWAIH_TOKENS.textEmphasis,
  textSecondary: LAWAIH_TOKENS.textSecondary,
  textSubdued: LAWAIH_TOKENS.textSubdued,

  // Borders & Radii
  borderSubtle: LAWAIH_TOKENS.borderSubtle,
  borderHover: LAWAIH_TOKENS.borderHover,
  borderStrong: LAWAIH_TOKENS.borderStrong,
  radiusPanel: LAWAIH_TOKENS.radiusPanel,
  radiusCard: LAWAIH_TOKENS.radiusCard,
  radiusThumbSm: LAWAIH_TOKENS.radiusThumbSm,
  radiusPill: LAWAIH_TOKENS.radiusPill,

  // Typography
  fontSans: LAWAIH_TOKENS.fontSans,
  fontArabic: LAWAIH_TOKENS.fontArabic,
  fontUrdu: LAWAIH_TOKENS.fontUrdu,
} as const;

const DOMINANT_PALETTE = [
  { rgb: '52, 136, 136', hex: '#1F3333' },
  { rgb: '32, 118, 150', hex: '#1B495B' },
  { rgb: '158, 108, 36', hex: '#5C3F17' },
  { rgb: '92, 62, 148', hex: '#3B285C' },
  { rgb: '156, 62, 62', hex: '#592424' },
  { rgb: '42, 130, 106', hex: '#1C5243' },
  { rgb: '64, 98, 160', hex: '#263B63' },
  { rgb: '126, 84, 52', hex: '#4B3321' },
];

export function getDominantAccent(seed = 'lawaih'): { rgb: string; hex: string } {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return DOMINANT_PALETTE[h % DOMINANT_PALETTE.length];
}

export const BROWSE_TILE_COLORS = [
  '#1F3333',
  '#263B63',
  '#1B495B',
  '#4A2545',
  '#5C3F17',
  '#1C5243',
  '#3B285C',
  '#24455A',
  '#592424',
  '#2E5766',
  '#4B3321',
  '#242528',
];

export function isRtlText(value?: string | null): boolean {
  if (!value) return false;
  return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(value);
}

export function formatTrackDuration(
  seconds?: number | null,
  isLive = false
): string {
  return formatDuration(seconds, isLive);
}

export function slugifyLabel(val: string): string {
  return val
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}
