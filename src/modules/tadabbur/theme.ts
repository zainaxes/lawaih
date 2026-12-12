/**
 * Taffarus Tadabbur — Design Tokens (Exact EXPERIENCE.md specification)
 *
 * Quiet reading surface:
 * - Zero marketing hero, fake status badges, glass overlays, or ambient animations
 * - 4px spacing rhythm, 760px max reading column, 44px minimum touch targets
 * - WCAG 2.2 AA contrast (>= 4.5:1 for primary & muted text)
 * - Zero letter-spacing on Arabic (lh 2.1, 24–56px, default 32px) and Urdu (lh 2.5, 16–36px, default 20px)
 */

import type { TadabburThemeMode } from './types';

export interface TadabburPalette {
  mode: TadabburThemeMode;
  surface: string;
  elevated: string;
  text: string;
  muted: string;
  accent: string;
  selection: string;
  border: string;
  focusRing: string;
  dangerBg: string;
  dangerBorder: string;
  dangerText: string;
}

export const TADABBUR_THEMES: Record<TadabburThemeMode, TadabburPalette> = {
  dark: {
    mode: 'dark',
    surface: '#0A0B0C',
    elevated: '#141416',
    text: '#E5E5E7',
    muted: '#AAB4B4',
    accent: '#72D1CC',
    selection: '#163C3B',
    border: '#25282C',
    focusRing: '#72D1CC',
    dangerBg: '#271716',
    dangerBorder: '#8B4A3C',
    dangerText: '#F0B6A8',
  },
  paper: {
    mode: 'paper',
    surface: '#F7F2E7',
    elevated: '#FFFCF5',
    text: '#1E1B18',
    muted: '#575149',
    accent: '#155C59',
    selection: '#D6EAE4',
    border: '#DDD3C1',
    focusRing: '#155C59',
    dangerBg: '#F9EAE6',
    dangerBorder: '#A94B3A',
    dangerText: '#6F261A',
  },
};

export const READER_LAYOUT = {
  maxColumnWidth: 760,
  minTouchTarget: 44,
  rhythmUnit: 4,
  arabicSizeMin: 24,
  arabicSizeMax: 56,
  arabicSizeDefault: 32,
  arabicLineHeightRatio: 2.1,
  urduSizeMin: 16,
  urduSizeMax: 36,
  urduSizeDefault: 20,
  urduLineHeightRatio: 2.5,
} as const;

export function clampArabicSize(size: number): number {
  return Math.max(READER_LAYOUT.arabicSizeMin, Math.min(READER_LAYOUT.arabicSizeMax, Math.round(size)));
}

export function clampUrduSize(size: number): number {
  return Math.max(READER_LAYOUT.urduSizeMin, Math.min(READER_LAYOUT.urduSizeMax, Math.round(size)));
}

export const WAQF_LEGEND: ReadonlyArray<{ symbol: string; name: string; guidance: string }> = [
  { symbol: 'مـ', name: 'Waqf Lazim', guidance: 'Mandatory pause to preserve meaning.' },
  { symbol: 'لا', name: 'La Waqf', guidance: 'Do not stop unless out of breath; continue reading.' },
  { symbol: 'ج', name: 'Waqf Jaiz', guidance: 'Permissible to pause or continue.' },
  { symbol: 'ط', name: 'Waqf Mutlaq', guidance: 'Preferred pause at a complete thought.' },
  { symbol: 'صلى', name: 'Al-Wasl Awla', guidance: 'Continuing is better, though pausing is allowed.' },
  { symbol: 'قلى', name: 'Al-Waqf Awla', guidance: 'Pausing is better, though continuing is allowed.' },
];
