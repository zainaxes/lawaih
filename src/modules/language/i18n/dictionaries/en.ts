/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Canonical English UI Dictionary (`src/modules/language/i18n/dictionaries/en.ts`)
 *
 * Defines the compile-time schema (`AppDictionarySchema`) and typed dot-key union
 * (`AppTranslationKey`) enforced across all enabled app UI languages.
 */

export const enDictionary = {
  common: {
    appName: 'Taffarus',
    save: 'Save',
    saved: 'Saved',
    cancel: 'Cancel',
    close: 'Close',
    back: 'Back',
    continue: 'Continue',
    done: 'Done',
    reset: 'Reset',
    retry: 'Try Again',
    search: 'Search',
    clear: 'Clear',
    clearAll: 'Clear All',
    share: 'Share',
    copy: 'Copy',
    copied: 'Copied',
    loading: 'Loading…',
    offline: 'Offline',
    online: 'Online',
    verified: 'Verified',
    all: 'All',
    seeAll: 'See All',
    itemCount: '{{count}} items',
    fallbackNotice: 'Shown in {{lang}}',
  },
  nav: {
    home: 'Home',
    explore: 'Explore',
    clips: 'Clips',
    tadabbur: 'Tadabbur',
    collection: 'Collection',
    library: 'Library',
    liked: 'Liked',
    playlists: 'Playlists',
    settings: 'Settings',
    account: 'Account',
  },
  onboarding: {
    title: 'Choose Your Languages',
    subtitle: 'Set your app menu language and Islamic library reading language separately.',
    appLanguageLabel: 'App Interface Language',
    appLanguageHint: 'Menus, buttons, tabs, and system labels',
    contentLanguageLabel: 'Islamic Library Language',
    contentLanguageHint: 'Quran translations, Hadith, Masail, guides, and scholar videos',
    previewLabel: 'Live Preview',
    getStarted: 'Continue to Taffarus',
    skip: 'Skip for Now',
  },
  settings: {
    languageSectionTitle: 'Language & Reading',
    appLanguageTitle: 'App Language',
    appLanguageDescription: 'Changes only buttons, navigation, and menus.',
    contentLanguageTitle: 'Islamic Content Language',
    contentLanguageDescription: 'Prioritizes translations, Hadith, Masail, guides, and R2 videos.',
    independentNote: 'App menus and library reading languages work independently.',
    offlinePacksNote: 'Offline downloads sync {{lang}} packs by default to save storage.',
    themeLight: 'Light',
    themeDark: 'Dark',
    resetCache: 'Reset Offline Cache',
  },
  tadabbur: {
    hubTitle: 'Tadabbur',
    quranTitle: 'Quran',
    quranSubtitle: 'Mushaf & Study',
    hadithTitle: 'Hadith',
    hadithSubtitle: 'Prophetic Traditions',
    masailTitle: 'Masail',
    masailSubtitle: 'Verified Hanafi Rulings',
    ibadahTitle: 'Ibadah',
    ibadahSubtitle: 'Duas, Azkar & Guides',
    halalScannerTitle: 'Halal Scanner',
    halalScannerSubtitle: 'Halal & Boycott Check',
    namesTitle: 'Islamic Names',
    namesSubtitle: 'Verified Muslim Names',
    continueSection: 'Continue',
    savedSection: 'Saved',
    shortlist: 'Shortlist',
    savedCount: '{{count}} saved',
    ayahReference: 'Surah {{surah}}, Ayah {{ayah}}',
    screenOverrideToggle: 'Read in {{lang}}',
  },
  player: {
    play: 'Play',
    pause: 'Pause',
    next: 'Next',
    previous: 'Previous',
    mute: 'Mute',
    unmute: 'Unmute',
    playbackSpeed: 'Speed {{rate}}x',
    durationLabel: '{{current}} / {{total}}',
    selectRecording: 'Select a recording',
    offlineAudioUnavailable: 'Connect to stream this recording',
    offlineVideoUnavailable: 'Connect to watch scholar video',
  },
  errors: {
    genericTitle: 'Something went wrong',
    genericBody: 'An unexpected issue occurred. Your saved items remain safe.',
    offlineTitle: 'You are offline',
    offlineBody: 'Showing verified offline content saved on this device.',
    networkTimeout: 'Connection timed out. Please try again.',
    storageCorrupted: 'Local cache needs a quick reset. Your bookmarks will be kept.',
    notFound: 'No matching results found for "{{query}}".',
  },
} as const;

type DeepStringRecord<T> = {
  readonly [K in keyof T]: T[K] extends string ? string : DeepStringRecord<T[K]>;
};

export type AppDictionarySchema = DeepStringRecord<typeof enDictionary>;

type DotKeyUnion<T, Prefix extends string = ''> = {
  [K in keyof T & string]: T[K] extends string
    ? `${Prefix}${K}`
    : DotKeyUnion<T[K], `${Prefix}${K}.`>;
}[keyof T & string];

export type AppTranslationKey = DotKeyUnion<typeof enDictionary>;
