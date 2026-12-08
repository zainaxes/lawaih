/**
 * Lawaih Design System — Single Source of Truth Tokens
 * Mirrored 1-to-1 with CSS custom properties in public/index.html, web/index.html,
 * and src/styles/injectEncoreStyles.ts.
 *
 * Surface Elevation Ladder (5 steps only):
 *   bgVoid (#0F1112) -> bgBase (#121212) -> bgEditorial (#162424)
 *   -> bgElevated (#1F3333) -> bgCharcoal (#242528)
 *
 * Text Hierarchy (All WCAG AA >= 4.5:1 on #121212, #162424, and #1F3333):
 *   textPrimary (#E5E5E7), textSecondary (#B3BABA), textSubdued (#8E9696)
 */

export const LAWAIH_TOKENS = {
  // 5-Step Surface Elevation Ladder + Dull Matte Black Home Canvas + TIDAL Sidebar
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
  accentPrimaryActive: '#2A6F6F',
  accentWarm: '#C8A97E',
  accentLive: '#E91429',
  accentVerified: '#348888',
  accentRing: 'rgba(111, 179, 179, 0.28)',

  // Text Hierarchy (WCAG AA compliant)
  textPrimary: '#E5E5E7',
  textHeading: '#F4F4F5',
  textEmphasis: '#FFFFFF',
  textSecondary: '#B3BABA',
  textSubdued: '#8E9696',

  // Borders
  borderSubtle: 'rgba(229, 229, 231, 0.08)',
  borderHover: 'rgba(229, 229, 231, 0.16)',
  borderStrong: 'rgba(111, 179, 179, 0.24)',

  // Radii (px)
  radiusThumbSm: 4,
  radiusCard: 8,
  radiusPanel: 12,
  radiusPill: 9999,

  // 4px Base Spacing Scale
  spacing: {
    1: 4,
    2: 8,
    3: 12,
    4: 16,
    5: 20,
    6: 24,
    8: 32,
    12: 48,
  },

  // Multilingual Font Stacks
  fontSans:
    "'Plus Jakarta Sans', 'Noto Sans Devanagari', 'Noto Naskh Arabic', 'Noto Nastaliq Urdu', sans-serif",
  fontArabic: "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif",
  fontUrdu: "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif",
} as const;

export const LAWAIH_CSS_VARS_DECLARATION = `
  --bg-void: ${LAWAIH_TOKENS.bgVoid};
  --bg-sidebar: ${LAWAIH_TOKENS.bgSidebar};
  --bg-base: ${LAWAIH_TOKENS.bgBase};
  --bg-canvas: ${LAWAIH_TOKENS.bgCanvas};
  --bg-flyout: ${LAWAIH_TOKENS.bgFlyout};
  --bg-surface: ${LAWAIH_TOKENS.bgSurface};
  --bg-surface-hover: ${LAWAIH_TOKENS.bgSurfaceHover};
  --bg-editorial: ${LAWAIH_TOKENS.bgEditorial};
  --bg-elevated: ${LAWAIH_TOKENS.bgElevated};
  --bg-charcoal: ${LAWAIH_TOKENS.bgCharcoal};
  --accent-primary: ${LAWAIH_TOKENS.accentPrimary};
  --accent-primary-hover: ${LAWAIH_TOKENS.accentPrimaryHover};
  --accent-warm: ${LAWAIH_TOKENS.accentWarm};
  --accent-live: ${LAWAIH_TOKENS.accentLive};
  --accent-verified: ${LAWAIH_TOKENS.accentVerified};
  --text-primary: ${LAWAIH_TOKENS.textPrimary};
  --text-heading: ${LAWAIH_TOKENS.textHeading};
  --text-secondary: ${LAWAIH_TOKENS.textSecondary};
  --text-subdued: ${LAWAIH_TOKENS.textSubdued};
  --border-subtle: ${LAWAIH_TOKENS.borderSubtle};
  --border-hover: ${LAWAIH_TOKENS.borderHover};
  --border-strong: ${LAWAIH_TOKENS.borderStrong};
  --radius-thumb-sm: ${LAWAIH_TOKENS.radiusThumbSm}px;
  --radius-card: ${LAWAIH_TOKENS.radiusCard}px;
  --radius-panel: ${LAWAIH_TOKENS.radiusPanel}px;
  --radius-pill: ${LAWAIH_TOKENS.radiusPill}px;
  --space-1: ${LAWAIH_TOKENS.spacing[1]}px;
  --space-2: ${LAWAIH_TOKENS.spacing[2]}px;
  --space-3: ${LAWAIH_TOKENS.spacing[3]}px;
  --space-4: ${LAWAIH_TOKENS.spacing[4]}px;
  --space-5: ${LAWAIH_TOKENS.spacing[5]}px;
  --space-6: ${LAWAIH_TOKENS.spacing[6]}px;
  --space-8: ${LAWAIH_TOKENS.spacing[8]}px;
  --space-12: ${LAWAIH_TOKENS.spacing[12]}px;
  --player-bar-height: 88px;
  --sat: env(safe-area-inset-top, 0px);
  --sab: env(safe-area-inset-bottom, 0px);
  --font-sans: ${LAWAIH_TOKENS.fontSans};
  --font-arabic: ${LAWAIH_TOKENS.fontArabic};
  --font-urdu: ${LAWAIH_TOKENS.fontUrdu};
`;

/** Reusable web style for BiDi-safe titles & labels mixing English + Arabic/Urdu */
export const BIDI_TEXT_STYLE = {
  unicodeBidi: 'plaintext' as const,
};

/** Reusable web style for tabular numeric timers, prayer times, and counters */
export const TABULAR_NUMS_STYLE = {
  fontVariantNumeric: 'tabular-nums' as const,
};

export type LawaihTokens = typeof LAWAIH_TOKENS;
