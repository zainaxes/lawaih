export const LAWAIH_TOKENS = {
  // 5-Step Surface Elevation Ladder + Matte Black Canvas
  bgVoid: '#0F1112',
  bgSidebar: '#0A0B0C',
  bgBase: '#121212',
  bgCanvas: '#141416',
  bgFlyout: '#1B1C20',
  bgSurface: '#1C1D20',
  bgSurfaceHover: '#242528',
  bgEditorial: '#162424',
  bgElevated: '#1F3333',
  bgCharcoal: '#242528',

  // Brand & Semantic Accents
  accentPrimary: '#348888',
  accentPrimaryHover: '#6FB3B3',
  accentPrimaryActive: '#2A7070',
  accentRing: 'rgba(111, 179, 179, 0.35)',
  accentWarm: '#C8A97E',
  accentLive: '#E91429',
  accentVerified: '#348888',

  // WCAG AA Text Hierarchy
  textPrimary: '#E5E5E7',
  textHeading: '#F4F4F5',
  textEmphasis: '#FFFFFF',
  textSecondary: '#B3BABA',
  textSubdued: '#8E9696',

  // Borders & Radii
  borderSubtle: 'rgba(229, 229, 231, 0.08)',
  borderHover: 'rgba(229, 229, 231, 0.16)',
  borderStrong: 'rgba(111, 179, 179, 0.24)',
  radiusThumbSm: 4,
  radiusCard: 8,
  radiusPanel: 12,
  radiusPill: 9999,

  // Typography
  fontSans:
    "'Plus Jakarta Sans', 'Noto Sans Devanagari', 'Noto Sans Bengali', 'Kohinoor Devanagari', 'Nirmala UI', 'Mangal', 'Noto Naskh Arabic', 'Noto Nastaliq Urdu', sans-serif",
  fontArabic: "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif",
  fontUrdu: "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif",
} as const;

export const BIDI_TEXT_STYLE = {
  unicodeBidi: 'plaintext' as const,
};

export const TABULAR_NUMS_STYLE = {
  fontVariantNumeric: 'tabular-nums' as const,
};
