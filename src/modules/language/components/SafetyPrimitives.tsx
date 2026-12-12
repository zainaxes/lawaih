/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Zero-Breakage Cross-Platform React Safety Primitives
 * (`src/modules/language/components/SafetyPrimitives.tsx`)
 *
 * Exports:
 *  1. `<LocalizedText>`         — Enforces the 3-Script Font Lock (`urdu_nastaleeq`, `quran_arabic`,
 *                                 `latin_ui`), Nastaleeq anti-clipping metrics, `letterSpacing: 0`
 *                                 on Urdu/Arabic, `overflow: 'visible'`, and `unicodeBidi: 'isolate'`.
 *  2. `<ContentDirectionIsland>` — Isolates reading/card blocks in `contentLanguage` direction so
 *                                 mixed-direction matrices (`EN app + UR content`, `UR app + EN content`)
 *                                 never distort surrounding chrome.
 *  3. `<LtrLockedIsland>`       — Permanently locks `dir="ltr"` + `unicodeBidi: 'isolate'` for
 *                                 audio seekbars, video players, timestamps, Clips 2.0 9:16 stage,
 *                                 Mushaf geometry, and barcode viewfinders.
 */

import React from 'react';
import {
  getAppLanguageMeta,
  getContentLanguageMeta,
  getScriptProfileForLanguage,
} from '../registry/languageRegistry';
import {
  getTypographyToken,
  tokenToStyleObject,
} from '../registry/typographyTokens';
import {
  useAppLanguage,
  useContentLanguage,
} from '../store/languageStore';
import type {
  AppLanguageCode,
  ContentLanguageCode,
  LocalizationDomain,
  ScriptProfile,
  TypographyRole,
} from '../types/language.types';

type AllowedTextTag = 'span' | 'p' | 'div' | 'h1' | 'h2' | 'h3' | 'h4' | 'label';
type AllowedContainerTag = 'div' | 'section' | 'article' | 'aside' | 'span' | 'main';

export interface LocalizedTextProps
  extends Omit<React.HTMLAttributes<HTMLElement>, 'dir' | 'lang'> {
  role?: TypographyRole;
  domain?: LocalizationDomain;
  langOverride?: AppLanguageCode | ContentLanguageCode;
  as?: AllowedTextTag;
  children?: React.ReactNode;
}

function resolveDefaultTextTag(role: TypographyRole): AllowedTextTag {
  switch (role) {
    case 'heading':
      return 'div';
    case 'body':
      return 'p';
    case 'control':
    case 'badge':
    default:
      return 'span';
  }
}

/**
 * Resolves script profile and BCP-47 tag strictly by domain:
 *  - `quran`   -> ALWAYS `quran_arabic` (100% immune to `appLanguage` & `contentLanguage`)
 *  - `ui`      -> `langOverride ?? appLanguage`
 *  - `content` -> `langOverride ?? contentLanguage`
 */
function resolveDomainScript(
  domain: LocalizationDomain,
  appLanguage: AppLanguageCode,
  contentLanguage: ContentLanguageCode,
  langOverride?: AppLanguageCode | ContentLanguageCode
): { scriptProfile: ScriptProfile; bcp47: string } {
  if (domain === 'quran') {
    return {
      scriptProfile: 'quran_arabic',
      bcp47: 'ar',
    };
  }

  if (domain === 'ui') {
    const lang = langOverride ?? appLanguage;
    const scriptProfile = getScriptProfileForLanguage(lang);
    const bcp47 =
      lang === 'ar'
        ? 'ar'
        : getAppLanguageMeta(lang as AppLanguageCode).bcp47;
    return { scriptProfile, bcp47 };
  }

  const lang = (langOverride ?? contentLanguage) as ContentLanguageCode;
  const meta = getContentLanguageMeta(lang);
  return {
    scriptProfile: meta.scriptProfile,
    bcp47: meta.bcp47,
  };
}

export const LocalizedText: React.FC<LocalizedTextProps> = ({
  role = 'body',
  domain = 'content',
  langOverride,
  as,
  style,
  children,
  ...rest
}) => {
  const appLanguage = useAppLanguage();
  const contentLanguage = useContentLanguage();

  const { scriptProfile, bcp47 } = resolveDomainScript(
    domain,
    appLanguage,
    contentLanguage,
    langOverride
  );
  const token = getTypographyToken(scriptProfile, role);
  const baseStyle = tokenToStyleObject(token);
  const isCursiveScript = scriptProfile === 'urdu_nastaleeq' || scriptProfile === 'quran_arabic';

  // Hard invariant enforcement: caller `style` can NEVER break cursive joins (`letterSpacing: 0`),
  // clip Nastaleeq ascenders (`overflow: 'visible'`), or override locked Quran/Nastaleeq font stacks.
  const mergedStyle: React.CSSProperties = {
    ...baseStyle,
    ...style,
    fontFamily: baseStyle.fontFamily,
    direction: baseStyle.direction,
    unicodeBidi: 'isolate',
    overflow: 'visible',
    ...(isCursiveScript ? { letterSpacing: 0 } : {}),
  };

  const Tag = as ?? resolveDefaultTextTag(role);

  return React.createElement(
    Tag,
    {
      ...rest,
      dir: token.dir,
      lang: bcp47,
      'data-script-profile': scriptProfile,
      'data-typography-role': role,
      'data-localization-domain': domain,
      style: mergedStyle,
    },
    children
  );
};

export interface ContentDirectionIslandProps
  extends Omit<React.HTMLAttributes<HTMLElement>, 'dir' | 'lang'> {
  lang?: ContentLanguageCode;
  as?: AllowedContainerTag;
  children?: React.ReactNode;
}

/**
 * Wraps any Islamic reading/card block in an isolated `contentLanguage` direction island.
 * Prevents RTL Urdu cards from scrambling LTR English chrome (and vice versa).
 */
export const ContentDirectionIsland: React.FC<ContentDirectionIslandProps> = ({
  lang,
  as = 'div',
  style,
  children,
  ...rest
}) => {
  const activeContentLang = useContentLanguage();
  const resolvedLang = lang ?? activeContentLang;
  const meta = getContentLanguageMeta(resolvedLang);

  const mergedStyle: React.CSSProperties = {
    ...style,
    direction: meta.dir,
    unicodeBidi: 'isolate',
  };

  return React.createElement(
    as,
    {
      ...rest,
      dir: meta.dir,
      lang: meta.bcp47,
      'data-content-island': 'true',
      'data-content-lang': meta.code,
      'data-content-dir': meta.dir,
      style: mergedStyle,
    },
    children
  );
};

export interface LtrLockedIslandProps
  extends Omit<React.HTMLAttributes<HTMLElement>, 'dir'> {
  as?: AllowedContainerTag;
  children?: React.ReactNode;
}

/**
 * Permanently locks `dir="ltr"` + `unicodeBidi: 'isolate'` even when nested inside an
 * `appLanguage === 'ur'` RTL tree. Mandatory for audio seekbars, video players, timestamps,
 * Clips 2.0 9:16 stage, Mushaf geometry, and barcode viewfinders.
 */
export const LtrLockedIsland: React.FC<LtrLockedIslandProps> = ({
  as = 'div',
  style,
  children,
  ...rest
}) => {
  const mergedStyle: React.CSSProperties = {
    ...style,
    direction: 'ltr',
    unicodeBidi: 'isolate',
  };

  return React.createElement(
    as,
    {
      ...rest,
      dir: 'ltr',
      'data-ltr-locked': 'true',
      style: mergedStyle,
    },
    children
  );
};
