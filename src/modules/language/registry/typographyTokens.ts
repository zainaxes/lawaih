/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * 3-Script Font Lock & Nastaleeq Anti-Clipping Token Matrix
 * (`src/modules/language/registry/typographyTokens.ts`)
 *
 * HARD INVARIANTS:
 *  1. `urdu_nastaleeq`:
 *     - Uses `'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', serif`
 *     - `letterSpacing` MUST strictly equal `0` (any non-zero tracking shatters Nastaleeq cursive joins)
 *     - `overflow` MUST strictly equal `'visible'` (prevents diagonal ascender/descender slicing)
 *     - Never uses fixed rigid height — relies on `minHeight`, generous `lineHeight` (>= 2.0), and `paddingBlock`
 *  2. `quran_arabic`:
 *     - Strictly locked to `--lawaih-mushaf-font` (`KFGQPC Uthmanic Script HAFS` / `Amiri Quran`)
 *     - Immune to `appLanguage` or `contentLanguage` font overrides — NEVER inherits Nastaleeq
 *  3. `latin_ui`:
 *     - Clean LTR system/app UI stack with compact line-heights
 */

import type {
  ScriptProfile,
  TypographyRole,
  TypographyStyleToken,
} from '../types/language.types';

export const URDU_NASTALEEQ_FONT_FAMILY =
  "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', serif";

export const QURAN_ARABIC_FONT_FAMILY =
  'var(--lawaih-mushaf-font, "KFGQPC Uthmanic Script HAFS", "Amiri Quran", serif)';

export const LATIN_UI_FONT_FAMILY =
  'var(--lawaih-ui-font, system-ui, -apple-system, sans-serif)';

export const TYPOGRAPHY_TOKEN_MATRIX: Readonly<
  Record<ScriptProfile, Readonly<Record<TypographyRole, TypographyStyleToken>>>
> = Object.freeze({
  urdu_nastaleeq: Object.freeze({
    control: Object.freeze({
      scriptProfile: 'urdu_nastaleeq',
      role: 'control',
      fontFamily: URDU_NASTALEEQ_FONT_FAMILY,
      dir: 'rtl',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 13,
      lineHeight: 2.1,
      paddingBlock: 6,
      minHeight: 40,
    }),
    badge: Object.freeze({
      scriptProfile: 'urdu_nastaleeq',
      role: 'badge',
      fontFamily: URDU_NASTALEEQ_FONT_FAMILY,
      dir: 'rtl',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 11,
      lineHeight: 2.0,
      paddingBlock: 4,
      minHeight: 28,
    }),
    heading: Object.freeze({
      scriptProfile: 'urdu_nastaleeq',
      role: 'heading',
      fontFamily: URDU_NASTALEEQ_FONT_FAMILY,
      dir: 'rtl',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 18,
      lineHeight: 2.3,
      paddingBlock: 4,
    }),
    body: Object.freeze({
      scriptProfile: 'urdu_nastaleeq',
      role: 'body',
      fontFamily: URDU_NASTALEEQ_FONT_FAMILY,
      dir: 'rtl',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 16,
      lineHeight: 2.5,
      paddingBlock: 4,
    }),
  }),

  quran_arabic: Object.freeze({
    control: Object.freeze({
      scriptProfile: 'quran_arabic',
      role: 'control',
      fontFamily: QURAN_ARABIC_FONT_FAMILY,
      dir: 'rtl',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 16,
      lineHeight: 2.0,
      paddingBlock: 4,
      minHeight: 40,
    }),
    badge: Object.freeze({
      scriptProfile: 'quran_arabic',
      role: 'badge',
      fontFamily: QURAN_ARABIC_FONT_FAMILY,
      dir: 'rtl',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 13,
      lineHeight: 1.9,
      paddingBlock: 3,
      minHeight: 28,
    }),
    heading: Object.freeze({
      scriptProfile: 'quran_arabic',
      role: 'heading',
      fontFamily: QURAN_ARABIC_FONT_FAMILY,
      dir: 'rtl',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 22,
      lineHeight: 2.1,
      paddingBlock: 4,
    }),
    body: Object.freeze({
      scriptProfile: 'quran_arabic',
      role: 'body',
      fontFamily: QURAN_ARABIC_FONT_FAMILY,
      dir: 'rtl',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 24,
      lineHeight: 2.2,
      paddingBlock: 6,
    }),
  }),

  latin_ui: Object.freeze({
    control: Object.freeze({
      scriptProfile: 'latin_ui',
      role: 'control',
      fontFamily: LATIN_UI_FONT_FAMILY,
      dir: 'ltr',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 14,
      lineHeight: 1.4,
    }),
    badge: Object.freeze({
      scriptProfile: 'latin_ui',
      role: 'badge',
      fontFamily: LATIN_UI_FONT_FAMILY,
      dir: 'ltr',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 11,
      lineHeight: 1.3,
    }),
    heading: Object.freeze({
      scriptProfile: 'latin_ui',
      role: 'heading',
      fontFamily: LATIN_UI_FONT_FAMILY,
      dir: 'ltr',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 18,
      lineHeight: 1.35,
    }),
    body: Object.freeze({
      scriptProfile: 'latin_ui',
      role: 'body',
      fontFamily: LATIN_UI_FONT_FAMILY,
      dir: 'ltr',
      letterSpacing: 0,
      overflow: 'visible',
      fontSize: 15,
      lineHeight: 1.65,
    }),
  }),
});

/**
 * Pure deterministic lookup for the 3-Script Token Matrix.
 * Always returns an immutable `TypographyStyleToken`.
 */
export function getTypographyToken(
  script: ScriptProfile,
  role: TypographyRole
): TypographyStyleToken {
  const scriptTokens = TYPOGRAPHY_TOKEN_MATRIX[script] ?? TYPOGRAPHY_TOKEN_MATRIX.latin_ui;
  return scriptTokens[role] ?? scriptTokens.body;
}

export interface CssTypographyStyleObject {
  fontFamily: string;
  direction: 'ltr' | 'rtl';
  unicodeBidi: 'isolate';
  letterSpacing: number | string;
  overflow: 'visible';
  fontSize: number;
  lineHeight: number;
  paddingTop?: number;
  paddingBottom?: number;
  minHeight?: number;
}

/**
 * Converts a `TypographyStyleToken` into a cross-platform safe CSS inline style object
 * (never emits fixed `height` or `overflow: 'hidden'`).
 */
export function tokenToStyleObject(token: TypographyStyleToken): CssTypographyStyleObject {
  const style: CssTypographyStyleObject = {
    fontFamily: token.fontFamily,
    direction: token.dir,
    unicodeBidi: 'isolate',
    letterSpacing: token.letterSpacing === 0 ? 0 : `${token.letterSpacing}em`,
    overflow: 'visible',
    fontSize: token.fontSize,
    lineHeight: token.lineHeight,
  };

  if (typeof token.paddingBlock === 'number' && token.paddingBlock > 0) {
    style.paddingTop = token.paddingBlock;
    style.paddingBottom = token.paddingBlock;
  }

  if (typeof token.minHeight === 'number' && token.minHeight > 0) {
    style.minHeight = token.minHeight;
  }

  return style;
}
