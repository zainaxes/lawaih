/**
 * Taffarus Tadabbur — Ibadah Module Core Data Contracts (Phase 1)
 *
 * Strictly typed, standalone, subpath-agnostic data definitions for
 * Duas & Azkar, Manzil Quranic Pointers, and Hanafi Worship Guides.
 */

export type LocalizedText = {
  ur: string;
  en: string;
};

/** Branded canonical identifier types for compile-time safety across services. */
export type DuaId = string & { readonly __brand?: 'DuaId' };
export type GuideId = string & { readonly __brand?: 'GuideId' };
export type Sha256Hex = string & { readonly __brand?: 'Sha256Hex' };
export type R2VideoKey = string & { readonly __brand?: 'R2VideoKey' };

export type DuaCategoryId =
  | 'daily_routine'
  | 'salah_masjid'
  | 'morning_evening'
  | 'wazifah_karimah'
  | 'manzil_ruqyah'
  | 'rohani_ilaj'
  | 'durood_istighfar'
  | 'six_kalimas'
  | 'distress_travel';

export const DUA_CATEGORY_IDS: readonly DuaCategoryId[] = [
  'daily_routine',
  'salah_masjid',
  'morning_evening',
  'wazifah_karimah',
  'manzil_ruqyah',
  'rohani_ilaj',
  'durood_istighfar',
  'six_kalimas',
  'distress_travel',
] as const;

export type TimeSlotContext =
  | 'fajr_morning'
  | 'asr_evening'
  | 'post_isha_sleep'
  | 'anytime';

export type QuranPointer = {
  surah: number; // 1..114
  fromAyah: number;
  toAyah: number;
};

export type SunniGradingLabel =
  | 'Sahih'
  | 'Hasan'
  | 'Quran'
  | 'Classical_Sunni_Wazifah';

export type SunniCitation = {
  sourceBook: string; // e.g., "Al-Wazifah al-Karimah", "Khazina-e-Rahmat", "Al-Hisn al-Hasin"
  referenceDetail?: string; // e.g., "Page 14" or "Surah Al-Baqarah 2:255"
  grading?: SunniGradingLabel;
};

export interface DuaItem {
  id: string; // Canonical immutable slug, e.g., "dua_waking_up_01"
  categoryId: DuaCategoryId;
  timeContext: TimeSlotContext;
  title: LocalizedText;
  arabic?: string; // OMIT when quranPointers is present (Zero-Duplicate Rule)
  quranPointers?: QuranPointer[];
  transliteration: string; // Clean Roman phonetics
  translation: LocalizedText;
  romanUrduKeywords: string[]; // Search tokens e.g. ["subah", "uthne", "neend"]
  repetitions: number; // 1, 3, 7, 33, 100
  virtueNote?: LocalizedText; // Max 1 concise sentence; no bloated prose
  citation: SunniCitation;
  orderIndex: number;
}

export type GuideGroupId =
  | 'purification'
  | 'daily_salah'
  | 'special_salah'
  | 'haramain';

export type GuideVariantType = 'none' | 'gender' | 'janazah_deceased';

export type GuideVariantKey =
  | 'default'
  | 'men'
  | 'women'
  | 'adult_male'
  | 'adult_female'
  | 'minor_boy'
  | 'minor_girl';

export type StepRulingType = 'fard' | 'wajib' | 'sunnah' | 'mustahab' | 'note';

export interface TimestampClip {
  startSec: number; // Inclusive integer/float seconds >= 0
  endSec: number; // Exclusive boundary; strictly > startSec
}

export interface GuideStep {
  stepNo: number;
  rulingType: StepRulingType;
  heading: LocalizedText;
  instruction: LocalizedText; // Concise 1-2 line practical action
  arabic?: string; // Posture-specific dua/tasbih if applicable
  transliteration?: string;
  translation?: LocalizedText;
  clip: TimestampClip; // Maps 1-to-1 to the guide's single canonical video
  variantFilter?: GuideVariantKey[]; // Optional: e.g., Janazah 3rd Takbeer Dua per deceased type
}

export interface GuideAltVideoConfig {
  r2Key: string;
  posterR2Key?: string;
  durationSec: number;
  lang: 'en' | 'ur';
  channel: string;
}

export interface GuideVideoConfig {
  r2Key: string;
  posterR2Key?: string;
  durationSec: number;
  lang: 'ur' | 'en' | 'ur_en_sub';
  scholar: string;
  channel: string;
  altLanguageVideo?: GuideAltVideoConfig;
}

export interface GuideVariantPayload {
  summaryCounts: { fard?: number; wajib?: number; sunnah?: number };
  video: GuideVideoConfig;
  steps: GuideStep[];
}

export interface GuideRecord {
  id: string; // e.g., "wudu", "namaz", "janazah", "tayammum"
  group: GuideGroupId;
  title: LocalizedText;
  variantType: GuideVariantType;
  variants: Partial<Record<GuideVariantKey, GuideVariantPayload>> &
    Record<string, GuideVariantPayload>;
  quickMatrix?: Array<{ condition: LocalizedText; ruling: LocalizedText }>; // e.g., Sajdah Sahw matrix
  orderIndex: number;
}

/** Registry entry locking canonical official video IDs & Hanafi summary counts for all 17 guides. */
export interface CanonicalGuideRegistryEntry {
  id: string;
  group: GuideGroupId;
  title: LocalizedText;
  variantType: GuideVariantType;
  variants: Partial<
    Record<
      GuideVariantKey,
      {
        summaryCounts: { fard?: number; wajib?: number; sunnah?: number };
        video: GuideVideoConfig;
      }
    >
  >;
  orderIndex: number;
}

export interface IbadahPackManifest {
  packVersion: string; // SemVer e.g., "1.0.0"
  generatedAtIso: string;
  sha256: string;
  r2PackUrl: string;
  counts: { duas: number; guides: number };
}

export interface IbadahPackV1 {
  version: string;
  duas: DuaItem[];
  guides: GuideRecord[];
}

/* ============================================================================
 * Storage, Sync, Mushaf Resolution & Offline Search Auxiliary Contracts
 * ============================================================================ */

export interface IbadahPackMeta {
  packVersion: string;
  sha256: string;
  etag?: string;
  source: 'golden_seed' | 'r2_synced';
  storedAtIso: string;
  counts: { duas: number; guides: number };
}

export interface CachedIbadahPackRecord {
  pack: IbadahPackV1;
  meta: IbadahPackMeta;
}

export type PackSyncStatus =
  | 'booted_from_cache'
  | 'booted_from_seed'
  | 'updated'
  | 'up_to_date'
  | 'rejected_checksum'
  | 'rejected_validation'
  | 'network_error';

export interface PackSyncResult {
  status: PackSyncStatus;
  packVersion: string;
  sha256: string;
  source: 'golden_seed' | 'r2_synced';
  bootDurationMs?: number;
  errorMessage?: string;
}

export interface HydratedQuranVerse {
  surah: number;
  ayah: number;
  arabic: string;
  kanzulImanUr: string;
  english: string;
}

export interface HydratedQuranPassage {
  pointer: QuranPointer;
  verses: HydratedQuranVerse[];
  combinedArabic: string;
  combinedUr: string;
  combinedEn: string;
}

export interface HydratedDuaItem {
  item: DuaItem;
  resolvedArabic: string;
  resolvedTranslation: LocalizedText;
  passages: HydratedQuranPassage[];
}

export type IbadahSearchResultKind = 'dua' | 'guide';

export interface IbadahSearchHit {
  kind: IbadahSearchResultKind;
  id: string;
  score: number;
  matchedField:
    | 'title_exact'
    | 'title_prefix'
    | 'keyword_exact'
    | 'keyword_prefix'
    | 'title_substring'
    | 'translation'
    | 'arabic'
    | 'transliteration'
    | 'citation';
  dua?: DuaItem;
  guide?: GuideRecord;
}

export interface IbadahSearchOptions {
  categoryId?: DuaCategoryId;
  timeContext?: TimeSlotContext;
  kind?: 'all' | IbadahSearchResultKind;
  limit?: number;
}
