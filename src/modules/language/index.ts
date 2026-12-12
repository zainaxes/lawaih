/**
 * Taffarus Internationalization & Script Isolation Engine — Public Barrel (Phases 1–5)
 * (`src/modules/language/index.ts`)
 */

// Phase 1: Contracts, 3-Script Typography Matrix, Language Registry, Offline/Cloud Persistence,
// Decoupled Dual Store, Compile-Time Typed Dictionaries & Hook, Resolvers, and Safety Primitives
export * from './types/language.types';
export * from './registry/typographyTokens';
export * from './registry/languageRegistry';
export * from './storage/languagePersistence';
export * from './store/languageStore';
export * from './i18n/dictionaries/en';
export * from './i18n/dictionaries/ur';
export * from './i18n/useAppT';
export * from './resolvers/resolveLocalizedContent';
export * from './resolvers/r2LanguagePackFilter';
export * from './components/SafetyPrimitives';

// Phase 2: Offline-First Nastaleeq Font Loader & Root Document Language/Direction Bridge
export * from './fonts/fontLoader';
export * from './components/DocumentLanguageSync';

// Phase 3: First-Launch Onboarding Language Gate & Settings Language Panel
export * from './components/LanguageOptionPill';
export * from './components/LanguageOnboardingGate';
export * from './components/SettingsLanguagePanel';

// Phase 4: Universal Module Content Hook, Quiet Override Pill & 6 Module Adapters
export * from './hooks/useModuleContentLanguage';
export * from './components/ContentLanguageOverridePill';
export * from './adapters/moduleLanguageAdapters';

// Phase 5: Vault-Safe Error Boundary
export * from './components/LanguageErrorBoundary';
