/**
 * Lawaih Global 13-Language Script, Direction & Typography Matrix
 * (`src/modules/quran/scriptTokens.ts`)
 *
 * Guarantees anti-clipping typography across Arabic, Urdu Nastaleeq,
 * Dhivehi Thaana (R2-hosted webfont), Cyrillic (ru/uz/tt), and Latin (en/tr/id/ms/bs/sq/sw).
 */

import type { CSSProperties } from 'react';
import type {
  GlobalQuranDirection,
  GlobalQuranLanguageCode,
  GlobalQuranScript,
} from './verifiedRegistryShared';

const runtimeEnv = (
  globalThis as { process?: { env?: Record<string, string | undefined> } }
).process?.env;

export const R2_QURAN_PUBLIC_BASE_URL =
  runtimeEnv?.EXPO_PUBLIC_TADABBUR_R2_BASE_URL ||
  runtimeEnv?.VITE_TADABBUR_R2_BASE_URL ||
  runtimeEnv?.TADABBUR_R2_BASE_URL ||
  'https://ltadabbur-storage.lawaih.zainaxes.com';

export interface ScriptTypographyToken {
  readonly lang: GlobalQuranLanguageCode;
  readonly dir: GlobalQuranDirection;
  readonly script: GlobalQuranScript;
  readonly fontFamily: string;
  readonly fontSize: number;
  readonly secondaryFontSize: number;
  readonly lineHeight: number;
  readonly letterSpacing: number | string;
  readonly textAlign: 'left' | 'right';
  readonly paddingTop: number;
  readonly paddingBottom: number;
  readonly overflow: 'visible';
  readonly webfontR2Path?: string;
}

const ARABIC_STACK = "'Amiri Quran', 'KFGQPC Uthmanic Script HAFS', 'Scheherazade New', 'Noto Naskh Arabic', serif";
const NASTALEEQ_STACK = "'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', 'Mehr Nastaliq Web', 'Noto Naskh Arabic', serif";
const THAANA_STACK = "'Noto Sans Thaana', 'MV Boli', 'Faruma', sans-serif";
const CYRILLIC_STACK = "'Plus Jakarta Sans', 'Inter', 'Noto Sans', -apple-system, BlinkMacSystemFont, sans-serif";
const LATIN_STACK = "'Plus Jakarta Sans', 'Inter', -apple-system, BlinkMacSystemFont, sans-serif";

export const SCRIPT_TYPOGRAPHY_MATRIX: Readonly<
  Record<GlobalQuranLanguageCode, ScriptTypographyToken>
> = Object.freeze({
  ar: {
    lang: 'ar',
    dir: 'rtl',
    script: 'arabic',
    fontFamily: ARABIC_STACK,
    fontSize: 24,
    secondaryFontSize: 20,
    lineHeight: 2.15,
    letterSpacing: 0,
    textAlign: 'right',
    paddingTop: 4,
    paddingBottom: 6,
    overflow: 'visible',
  },
  ur: {
    lang: 'ur',
    dir: 'rtl',
    script: 'nastaleeq',
    fontFamily: NASTALEEQ_STACK,
    fontSize: 19,
    secondaryFontSize: 17,
    lineHeight: 2.4,
    letterSpacing: 0,
    textAlign: 'right',
    paddingTop: 6,
    paddingBottom: 8,
    overflow: 'visible',
  },
  dv: {
    lang: 'dv',
    dir: 'rtl',
    script: 'thaana',
    fontFamily: THAANA_STACK,
    fontSize: 16.5,
    secondaryFontSize: 15,
    lineHeight: 2.0,
    letterSpacing: 0,
    textAlign: 'right',
    paddingTop: 4,
    paddingBottom: 6,
    overflow: 'visible',
    webfontR2Path: 'fonts/noto-sans-thaana.woff2',
  },
  ru: {
    lang: 'ru',
    dir: 'ltr',
    script: 'cyrillic',
    fontFamily: CYRILLIC_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.72,
    letterSpacing: '-0.004em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
  uz: {
    lang: 'uz',
    dir: 'ltr',
    script: 'cyrillic',
    fontFamily: CYRILLIC_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.72,
    letterSpacing: '-0.004em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
  tt: {
    lang: 'tt',
    dir: 'ltr',
    script: 'cyrillic',
    fontFamily: CYRILLIC_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.72,
    letterSpacing: '-0.004em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
  en: {
    lang: 'en',
    dir: 'ltr',
    script: 'latin',
    fontFamily: LATIN_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.7,
    letterSpacing: '-0.005em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
  tr: {
    lang: 'tr',
    dir: 'ltr',
    script: 'latin',
    fontFamily: LATIN_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.7,
    letterSpacing: '-0.005em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
  id: {
    lang: 'id',
    dir: 'ltr',
    script: 'latin',
    fontFamily: LATIN_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.7,
    letterSpacing: '-0.005em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
  ms: {
    lang: 'ms',
    dir: 'ltr',
    script: 'latin',
    fontFamily: LATIN_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.7,
    letterSpacing: '-0.005em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
  bs: {
    lang: 'bs',
    dir: 'ltr',
    script: 'latin',
    fontFamily: LATIN_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.7,
    letterSpacing: '-0.005em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
  sq: {
    lang: 'sq',
    dir: 'ltr',
    script: 'latin',
    fontFamily: LATIN_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.7,
    letterSpacing: '-0.005em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
  sw: {
    lang: 'sw',
    dir: 'ltr',
    script: 'latin',
    fontFamily: LATIN_STACK,
    fontSize: 14.5,
    secondaryFontSize: 13.5,
    lineHeight: 1.7,
    letterSpacing: '-0.005em',
    textAlign: 'left',
    paddingTop: 2,
    paddingBottom: 2,
    overflow: 'visible',
  },
});

export function getScriptTypography(lang: string): ScriptTypographyToken {
  const key = (lang || 'en').toLowerCase() as GlobalQuranLanguageCode;
  return SCRIPT_TYPOGRAPHY_MATRIX[key] ?? SCRIPT_TYPOGRAPHY_MATRIX.en;
}

export function getScriptTextStyle(
  lang: string,
  options?: { secondary?: boolean; fontScale?: number }
): CSSProperties {
  const token = getScriptTypography(lang);
  const scale = options?.fontScale ?? 1;
  const baseSize = options?.secondary ? token.secondaryFontSize : token.fontSize;
  return {
    fontFamily: token.fontFamily,
    fontSize: Math.round(baseSize * scale * 10) / 10,
    lineHeight: token.lineHeight,
    letterSpacing: token.letterSpacing,
    textAlign: token.textAlign,
    paddingTop: token.paddingTop,
    paddingBottom: token.paddingBottom,
    overflow: token.overflow,
    direction: token.dir,
    unicodeBidi: 'isolate',
  };
}

export function getScriptContainerProps(lang: string): {
  dir: GlobalQuranDirection;
  lang: GlobalQuranLanguageCode;
  'data-script': GlobalQuranScript;
} {
  const token = getScriptTypography(lang);
  return {
    dir: token.dir,
    lang: token.lang,
    'data-script': token.script,
  };
}

let thaanaFontInjected = false;

/**
 * Lazily injects an R2-only `@font-face` for Dhivehi Thaana (`Noto Sans Thaana`)
 * on web when a Dhivehi edition is rendered. Zero third-party Google Fonts calls.
 */
export function ensureThaanaFontLoaded(r2BaseUrl = R2_QURAN_PUBLIC_BASE_URL): void {
  if (thaanaFontInjected || typeof document === 'undefined') return;
  const styleId = 'lawaih-r2-thaana-font';
  if (document.getElementById(styleId)) {
    thaanaFontInjected = true;
    return;
  }
  const cleanBase = r2BaseUrl.replace(/\/+$/, '');
  const fontUrl = `${cleanBase}/fonts/noto-sans-thaana.woff2`;
  const style = document.createElement('style');
  style.id = styleId;
  style.textContent = `@font-face {
  font-family: 'Noto Sans Thaana';
  src: url('${fontUrl}') format('woff2');
  font-weight: 400 700;
  font-style: normal;
  font-display: swap;
}`;
  document.head.appendChild(style);
  thaanaFontInjected = true;
}
