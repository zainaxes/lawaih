/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Compile-Time Typed Translation Hook & Bidi-Safe Interpolation Engine
 * (`src/modules/language/i18n/useAppT.ts`)
 *
 * Guarantees:
 *  - Compile-time typed `AppTranslationKey` (invalid keys fail TypeScript compilation)
 *  - Zero raw dot-key leakage: falls back cleanly to English (`enDictionary`) if a localized
 *    entry is empty or whitespace-only
 *  - Unicode Bidi Isolation: in RTL (`ur`), wraps interpolated `{{param}}` values (numbers,
 *    timestamps, surah:ayah refs, handles) in LRI/PDI markers (`\u2066...\u2069`) so digits
 *    and punctuation never scramble inside Urdu sentences
 */

import { useCallback, useMemo } from 'react';
import { getAppLanguageMeta } from '../registry/languageRegistry';
import { useAppLanguage } from '../store/languageStore';
import type { AppLanguageCode, TextDirection } from '../types/language.types';
import {
  enDictionary,
  type AppDictionarySchema,
  type AppTranslationKey,
} from './dictionaries/en';
import { urDictionary } from './dictionaries/ur';

export const BIDI_LRI = '\u2066'; // Left-to-Right Isolate
export const BIDI_PDI = '\u2069'; // Pop Directional Isolate

export type TranslationParams = Record<string, string | number | boolean | null | undefined>;

export const APP_DICTIONARIES: Readonly<Record<AppLanguageCode, AppDictionarySchema>> =
  Object.freeze({
    en: enDictionary,
    ur: urDictionary,
  });

function lookupDotPath(
  dictionary: AppDictionarySchema | undefined,
  key: string
): string | undefined {
  if (!dictionary) return undefined;
  const segments = key.split('.');
  let cursor: unknown = dictionary;

  for (let i = 0; i < segments.length; i++) {
    if (!cursor || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[segments[i]];
  }

  return typeof cursor === 'string' && cursor.trim().length > 0 ? cursor : undefined;
}

/**
 * Interpolates `{{param}}` placeholders safely.
 * When `isRtl` is true, wraps every interpolated value in Unicode Bidi Isolate markers
 * (`\u2066...\u2069`) to prevent digit, colon, or slash reordering inside Urdu text.
 */
export function interpolateTranslation(
  template: string,
  params?: TranslationParams,
  isRtl = false
): string {
  if (!params) return template;

  return template.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_match, token: string) => {
    const rawValue = params[token];
    if (rawValue === null || rawValue === undefined) {
      return '';
    }
    const str = String(rawValue);
    if (!isRtl || str.length === 0) {
      return str;
    }
    return `${BIDI_LRI}${str}${BIDI_PDI}`;
  });
}

/**
 * Pure translation helper usable in services, notifications, and unit tests.
 * Never throws and never returns raw dot-keys when a valid English fallback exists.
 */
export function translateAppKey(
  appLanguage: AppLanguageCode,
  key: AppTranslationKey,
  params?: TranslationParams,
  dictionariesOverride?: Partial<Record<AppLanguageCode, AppDictionarySchema>>
): string {
  const dicts = dictionariesOverride
    ? { ...APP_DICTIONARIES, ...dictionariesOverride }
    : APP_DICTIONARIES;

  const primary = lookupDotPath(dicts[appLanguage], key);
  const resolvedTemplate = primary ?? lookupDotPath(dicts.en, key) ?? lookupDotPath(enDictionary, key) ?? '';

  const effectiveLang: AppLanguageCode = primary ? appLanguage : 'en';
  const isRtl = getAppLanguageMeta(effectiveLang).dir === 'rtl';

  return interpolateTranslation(resolvedTemplate, params, isRtl);
}

/**
 * Flattens all leaf dot-keys from a dictionary object (used by key-parity tests and audits).
 */
export function collectDictionaryKeys(
  obj: Record<string, unknown>,
  prefix = ''
): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (typeof v === 'string') {
      keys.push(path);
    } else if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectDictionaryKeys(v as Record<string, unknown>, path));
    }
  }
  return keys;
}

export interface UseAppTResult {
  t: (key: AppTranslationKey, params?: TranslationParams) => string;
  appLanguage: AppLanguageCode;
  dir: TextDirection;
  isRtl: boolean;
}

/**
 * React hook returning a memoized, compile-time typed `t()` translator bound strictly
 * to `appLanguage` (completely decoupled from `contentLanguage`).
 */
export function useAppT(): UseAppTResult {
  const appLanguage = useAppLanguage();
  const meta = getAppLanguageMeta(appLanguage);

  const t = useCallback(
    (key: AppTranslationKey, params?: TranslationParams) =>
      translateAppKey(appLanguage, key, params),
    [appLanguage]
  );

  return useMemo(
    () => ({
      t,
      appLanguage,
      dir: meta.dir,
      isRtl: meta.dir === 'rtl',
    }),
    [t, appLanguage, meta.dir]
  );
}
