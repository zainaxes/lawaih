/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Extensible Plug-and-Play Language Registry
 * (`src/modules/language/registry/languageRegistry.ts`)
 *
 * Adding a future language (e.g., enabling Arabic `'ar'` content or adding Turkish/Malay)
 * requires registering its descriptor here without modifying downstream store or UI contracts.
 */

import type {
  AppLanguageCode,
  ContentLanguageCode,
  LanguageDescriptor,
  ScriptProfile,
} from '../types/language.types';

export const DEFAULT_APP_LANGUAGE: AppLanguageCode = 'en';
export const DEFAULT_CONTENT_LANGUAGE: ContentLanguageCode = 'en';

export const APP_LANGUAGES: Readonly<
  Record<AppLanguageCode, LanguageDescriptor<AppLanguageCode>>
> = Object.freeze({
  en: Object.freeze({
    code: 'en',
    nativeName: 'English',
    englishName: 'English',
    dir: 'ltr',
    scriptProfile: 'latin_ui',
    isEnabled: true,
    bcp47: 'en',
    samplePreview: 'Calm, focused interface in English',
  }),
  ur: Object.freeze({
    code: 'ur',
    nativeName: 'اردو',
    englishName: 'Urdu',
    dir: 'rtl',
    scriptProfile: 'urdu_nastaleeq',
    isEnabled: true,
    bcp47: 'ur-PK',
    samplePreview: 'تفرس کا پُرسکون اردو انٹرفیس',
  }),
});

export const CONTENT_LANGUAGES: Readonly<
  Record<ContentLanguageCode, LanguageDescriptor<ContentLanguageCode>>
> = Object.freeze({
  ur: Object.freeze({
    code: 'ur',
    nativeName: 'اردو',
    englishName: 'Urdu',
    dir: 'rtl',
    scriptProfile: 'urdu_nastaleeq',
    isEnabled: true,
    bcp47: 'ur-PK',
    samplePreview: 'قرآن، حدیث، مسائل اور عبادات کے مستند اردو تراجم',
  }),
  en: Object.freeze({
    code: 'en',
    nativeName: 'English',
    englishName: 'English',
    dir: 'ltr',
    scriptProfile: 'latin_ui',
    isEnabled: true,
    bcp47: 'en',
    samplePreview: 'Verified English translations, Hadith, Masail & guides',
  }),
  ar: Object.freeze({
    code: 'ar',
    nativeName: 'العربية',
    englishName: 'Arabic',
    dir: 'rtl',
    scriptProfile: 'quran_arabic',
    isEnabled: false, // Ready for 1-flag activation in a future release
    bcp47: 'ar',
    samplePreview: 'النصوص العربية الموثقة والتفسير والحديث',
  }),
});

const APP_LANGUAGE_LIST: readonly LanguageDescriptor<AppLanguageCode>[] = Object.freeze([
  APP_LANGUAGES.en,
  APP_LANGUAGES.ur,
]);

const CONTENT_LANGUAGE_LIST: readonly LanguageDescriptor<ContentLanguageCode>[] = Object.freeze([
  CONTENT_LANGUAGES.ur,
  CONTENT_LANGUAGES.en,
  CONTENT_LANGUAGES.ar,
]);

export function isValidAppLanguage(code: unknown): code is AppLanguageCode {
  return (
    typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(APP_LANGUAGES, code) &&
    APP_LANGUAGES[code as AppLanguageCode].isEnabled
  );
}

export function isValidContentLanguage(code: unknown): code is ContentLanguageCode {
  return (
    typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(CONTENT_LANGUAGES, code) &&
    CONTENT_LANGUAGES[code as ContentLanguageCode].isEnabled
  );
}

export function isKnownContentLanguage(code: unknown): code is ContentLanguageCode {
  return (
    typeof code === 'string' &&
    Object.prototype.hasOwnProperty.call(CONTENT_LANGUAGES, code)
  );
}

export function getAppLanguageMeta(
  code: AppLanguageCode | string | null | undefined
): LanguageDescriptor<AppLanguageCode> {
  if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(APP_LANGUAGES, code)) {
    return APP_LANGUAGES[code as AppLanguageCode];
  }
  return APP_LANGUAGES[DEFAULT_APP_LANGUAGE];
}

export function getContentLanguageMeta(
  code: ContentLanguageCode | string | null | undefined
): LanguageDescriptor<ContentLanguageCode> {
  if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(CONTENT_LANGUAGES, code)) {
    return CONTENT_LANGUAGES[code as ContentLanguageCode];
  }
  return CONTENT_LANGUAGES[DEFAULT_CONTENT_LANGUAGE];
}

export function getEnabledAppLanguages(): readonly LanguageDescriptor<AppLanguageCode>[] {
  return APP_LANGUAGE_LIST.filter((lang) => lang.isEnabled);
}

export function getEnabledContentLanguages(): readonly LanguageDescriptor<ContentLanguageCode>[] {
  return CONTENT_LANGUAGE_LIST.filter((lang) => lang.isEnabled);
}

export function getScriptProfileForLanguage(
  code: AppLanguageCode | ContentLanguageCode
): ScriptProfile {
  if (code === 'ur') return 'urdu_nastaleeq';
  if (code === 'ar') return 'quran_arabic';
  return 'latin_ui';
}
