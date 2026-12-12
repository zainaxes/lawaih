/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Deterministic Content & Cloudflare R2 Video Priority Resolver
 * (`src/modules/language/resolvers/resolveLocalizedContent.ts`)
 *
 * Resolution Priority Chain:
 *  1. `screenOverride` (explicit ephemeral per-screen toggle)
 *  2. `contentLanguage` (user's independent Islamic library language)
 *  3. `fallbackChain` (default `['ur', 'en', 'ar']`)
 *  4. First non-empty key available in the record
 *
 * Whitespace-only strings (`""`, `"   \n\t"`) are strictly treated as missing.
 */

import {
  getContentLanguageMeta,
  getScriptProfileForLanguage,
  isKnownContentLanguage,
} from '../registry/languageRegistry';
import { getTypographyToken } from '../registry/typographyTokens';
import type {
  AppLanguageCode,
  ContentLanguageCode,
  LocalizedRecord,
  LocalizedVideoCandidate,
  ResolvedContent,
  TypographyRole,
} from '../types/language.types';

export const DEFAULT_CONTENT_FALLBACK_CHAIN: readonly ContentLanguageCode[] = Object.freeze([
  'ur',
  'en',
  'ar',
]);

export interface ResolveLocalizedContentOptions {
  contentLanguage: ContentLanguageCode;
  screenOverride?: ContentLanguageCode | null;
  fallbackChain?: readonly ContentLanguageCode[];
  typographyRole?: TypographyRole;
  /** Optional UI language used to format `fallbackBadge` cleanly. */
  badgeLanguage?: AppLanguageCode;
}

function isNonEmptyValue<T>(value: T | null | undefined): value is T {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') {
    return value.trim().length > 0;
  }
  return true;
}

function formatFallbackBadge(
  resolvedLang: ContentLanguageCode,
  badgeLanguage: AppLanguageCode = 'en'
): string {
  const meta = getContentLanguageMeta(resolvedLang);
  if (badgeLanguage === 'ur') {
    return `${meta.nativeName} میں دستیاب`;
  }
  return `Shown in ${meta.englishName}`;
}

function buildPriorityOrder(
  requestedLang: ContentLanguageCode,
  contentLanguage: ContentLanguageCode,
  fallbackChain: readonly ContentLanguageCode[]
): ContentLanguageCode[] {
  const order: ContentLanguageCode[] = [];
  const pushUnique = (code: ContentLanguageCode) => {
    if (!order.includes(code)) {
      order.push(code);
    }
  };

  pushUnique(requestedLang);
  pushUnique(contentLanguage);
  for (const fallback of fallbackChain) {
    pushUnique(fallback);
  }
  return order;
}

/**
 * Resolves a localized content record deterministically with full typography, direction,
 * override, and fallback metadata.
 */
export function resolveLocalizedContent<T = string>(
  record: LocalizedRecord<T> | null | undefined,
  options: ResolveLocalizedContentOptions
): ResolvedContent<T> {
  const {
    contentLanguage,
    screenOverride = null,
    fallbackChain = DEFAULT_CONTENT_FALLBACK_CHAIN,
    typographyRole = 'body',
    badgeLanguage = 'en',
  } = options;

  const isOverridden = Boolean(screenOverride && screenOverride !== contentLanguage);
  const requestedLang: ContentLanguageCode = screenOverride ?? contentLanguage;
  const priorityOrder = buildPriorityOrder(requestedLang, contentLanguage, fallbackChain);

  if (record && typeof record === 'object') {
    // Pass 1: Check priority chain (screenOverride -> contentLanguage -> fallbackChain)
    for (const candidateLang of priorityOrder) {
      const candidateValue = record[candidateLang];
      if (isNonEmptyValue(candidateValue)) {
        const isFallback = candidateLang !== requestedLang;
        const scriptProfile = getScriptProfileForLanguage(candidateLang);
        const typography = getTypographyToken(scriptProfile, typographyRole);

        return {
          value: candidateValue,
          resolvedLang: candidateLang,
          requestedLang,
          isFallback,
          isOverridden,
          fallbackBadge: isFallback ? formatFallbackBadge(candidateLang, badgeLanguage) : null,
          dir: typography.dir,
          typography,
        };
      }
    }

    // Pass 2: First non-empty key present in the record (future language compatibility)
    for (const [rawKey, rawVal] of Object.entries(record)) {
      if (isNonEmptyValue(rawVal)) {
        const resolvedLang: ContentLanguageCode | null = isKnownContentLanguage(rawKey)
          ? rawKey
          : null;
        const scriptProfile = resolvedLang
          ? getScriptProfileForLanguage(resolvedLang)
          : 'latin_ui';
        const typography = getTypographyToken(scriptProfile, typographyRole);
        const isFallback = resolvedLang !== requestedLang;

        return {
          value: rawVal,
          resolvedLang,
          requestedLang,
          isFallback,
          isOverridden,
          fallbackBadge:
            isFallback && resolvedLang
              ? formatFallbackBadge(resolvedLang, badgeLanguage)
              : isFallback
                ? `Shown in ${rawKey.toUpperCase()}`
                : null,
          dir: typography.dir,
          typography,
        };
      }
    }
  }

  // Empty record: return safe null resolution with requested language typography
  const requestedScript = getScriptProfileForLanguage(requestedLang);
  const typography = getTypographyToken(requestedScript, typographyRole);

  return {
    value: null,
    resolvedLang: null,
    requestedLang,
    isFallback: false,
    isOverridden,
    fallbackBadge: null,
    dir: typography.dir,
    typography,
  };
}

export interface ResolvedVideoSelection {
  video: LocalizedVideoCandidate | null;
  resolvedLang: ContentLanguageCode | null;
  requestedLang: ContentLanguageCode;
  isFallback: boolean;
  isOverridden: boolean;
  fallbackBadge: string | null;
}

/**
 * Selects the highest-priority self-hosted Cloudflare R2 scholar video matching
 * `screenOverride -> contentLanguage -> fallbackChain -> first valid r2Key`.
 */
export function resolveLocalizedVideo(
  videos: readonly LocalizedVideoCandidate[] | null | undefined,
  options: Omit<ResolveLocalizedContentOptions, 'typographyRole'>
): ResolvedVideoSelection {
  const {
    contentLanguage,
    screenOverride = null,
    fallbackChain = DEFAULT_CONTENT_FALLBACK_CHAIN,
    badgeLanguage = 'en',
  } = options;

  const isOverridden = Boolean(screenOverride && screenOverride !== contentLanguage);
  const requestedLang: ContentLanguageCode = screenOverride ?? contentLanguage;

  if (!videos || videos.length === 0) {
    return {
      video: null,
      resolvedLang: null,
      requestedLang,
      isFallback: false,
      isOverridden,
      fallbackBadge: null,
    };
  }

  const validVideos = videos.filter(
    (v) => v && typeof v.r2Key === 'string' && v.r2Key.trim().length > 0
  );

  if (validVideos.length === 0) {
    return {
      video: null,
      resolvedLang: null,
      requestedLang,
      isFallback: false,
      isOverridden,
      fallbackBadge: null,
    };
  }

  const priorityOrder = buildPriorityOrder(requestedLang, contentLanguage, fallbackChain);
  for (const lang of priorityOrder) {
    const match = validVideos.find((v) => v.lang === lang);
    if (match) {
      const isFallback = match.lang !== requestedLang;
      return {
        video: match,
        resolvedLang: match.lang,
        requestedLang,
        isFallback,
        isOverridden,
        fallbackBadge: isFallback ? formatFallbackBadge(match.lang, badgeLanguage) : null,
      };
    }
  }

  const first = validVideos[0];
  const isFallback = first.lang !== requestedLang;
  return {
    video: first,
    resolvedLang: first.lang,
    requestedLang,
    isFallback,
    isOverridden,
    fallbackBadge: isFallback ? formatFallbackBadge(first.lang, badgeLanguage) : null,
  };
}
