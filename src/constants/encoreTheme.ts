import {
  formatCollectionDuration,
  formatDuration,
  formatPosition,
} from '../utils/formatDuration';

export { formatCollectionDuration, formatDuration, formatPosition };

export const ENCORE = {
  bgBlack: '#000000',
  bgBase: '#121212',
  bgElevated: '#1F1F1F',
  bgElevatedHover: '#2A2A2A',
  bgCardSolid: '#181818',
  bgCardSolidHover: '#282828',
  bgChip: '#232323',
  accentGreen: '#348888',
  accentGreenHover: '#3E9C9C',
  accentTeal: '#348888',
  accentTealHover: '#3E9C9C',
  accentTealActive: '#2A6F6F',
  accentTealSurface: '#162424',
  accentTealRing: 'rgba(52, 136, 136, 0.28)',
  accentLive: '#E91429',
  accentVerified: '#3D91F4',
  textPrimary: '#FFFFFF',
  textSecondary: '#B3B3B3',
  textSubdued: '#6A6A6A',
  borderSubtle: 'rgba(255, 255, 255, 0.08)',
  radiusPanel: 8,
  radiusCard: 6,
  radiusThumbSm: 4,
  radiusPill: 9999,
  fontSans:
    "'Plus Jakarta Sans', 'Noto Naskh Arabic', 'Noto Nastaliq Urdu', sans-serif",
} as const;

const DOMINANT_PALETTE = [
  { rgb: '30, 215, 96', hex: '#185437' },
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
  '#006450',
  '#8400E7',
  '#1E3264',
  '#E8115B',
  '#BC5900',
  '#148A08',
  '#503750',
  '#0D73EC',
  '#B02897',
  '#477D95',
  '#AF2896',
  '#777777',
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
