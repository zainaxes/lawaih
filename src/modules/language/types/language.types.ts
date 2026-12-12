/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Strict TypeScript Contracts (`src/modules/language/types/language.types.ts`)
 *
 * Enforces complete decoupling between:
 *  - `appLanguage`     : Interface chrome ONLY (navigation, buttons, tabs, settings, errors)
 *  - `contentLanguage` : Islamic library reading & media priority ONLY (Quran translations/tafseer,
 *                        Hadith, Masail, Ibadah Guides/Duas, Halal/Boycott notes, Baby Names, R2 videos)
 */

export type AppLanguageCode = 'en' | 'ur';

export type ContentLanguageCode = 'ur' | 'en' | 'ar';

export type TextDirection = 'ltr' | 'rtl';

export type ScriptProfile = 'urdu_nastaleeq' | 'quran_arabic' | 'latin_ui';

export type TypographyRole = 'control' | 'badge' | 'heading' | 'body';

export type LocalizationDomain = 'ui' | 'content' | 'quran';

export interface TypographyStyleToken {
  readonly scriptProfile: ScriptProfile;
  readonly role: TypographyRole;
  readonly fontFamily: string;
  readonly dir: TextDirection;
  readonly letterSpacing: number;
  readonly overflow: 'visible';
  readonly fontSize: number;
  readonly lineHeight: number;
  readonly paddingBlock?: number;
  readonly minHeight?: number;
}

export interface LanguageDescriptor<TCode extends string = string> {
  readonly code: TCode;
  readonly nativeName: string;
  readonly englishName: string;
  readonly dir: TextDirection;
  readonly scriptProfile: ScriptProfile;
  readonly isEnabled: boolean;
  readonly bcp47: string;
  readonly samplePreview: string;
}

export interface LanguagePreferencesState {
  appLanguage: AppLanguageCode;
  contentLanguage: ContentLanguageCode;
  hasCompletedLanguageOnboarding: boolean;
  /** ISO-8601 timestamp used for deterministic last-write-wins cloud reconciliation. */
  updatedAt: string;
}

export interface AsyncLanguageStorageAdapter {
  getItem(key: string): Promise<string | null> | string | null;
  setItem(key: string, value: string): Promise<void> | void;
  removeItem?(key: string): Promise<void> | void;
}

export interface CloudLanguageSyncAdapter {
  fetchRemotePrefs(): Promise<Partial<LanguagePreferencesState> | null>;
  pushRemotePrefs(prefs: LanguagePreferencesState): Promise<void>;
}

export interface CloudSyncMergeResult {
  prefs: LanguagePreferencesState;
  source: 'local' | 'remote' | 'offline_local';
  didPushRemote: boolean;
  didUpdateLocal: boolean;
}

export type LocalizedRecord<T = string> = Partial<
  Record<ContentLanguageCode, T | null | undefined>
> & {
  [key: string]: T | null | undefined;
};

export interface ResolvedContent<T = string> {
  value: T | null;
  resolvedLang: ContentLanguageCode | null;
  requestedLang: ContentLanguageCode;
  isFallback: boolean;
  isOverridden: boolean;
  fallbackBadge: string | null;
  dir: TextDirection;
  typography: TypographyStyleToken;
}

export interface LocalizedVideoCandidate {
  lang: ContentLanguageCode;
  r2Key: string;
  title?: string;
  scholar?: string;
  durationSec?: number;
  posterR2Key?: string;
}

export type R2PackLanguageScope = 'universal' | ContentLanguageCode;

export interface R2ManifestPackEntry {
  id: string;
  key: string;
  module: string;
  lang: R2PackLanguageScope;
  version: string;
  bytes?: number;
  sha256?: string;
  required?: boolean;
}
