/**
 * Taffarus Tadabbur — Feature #4: Massive Baby Names Library (Phase 1)
 *
 * Strictly typed, standalone data contracts for the hybrid offline-first + Cloudflare D1
 * Islamic Baby Names library (Hanafi / Ahl-us-Sunnah wal-Jama'ah curated).
 *
 * Phase 1 Scope: Data contracts, D1 schema, Worker API, Hanafi Audit Lock,
 * IndexedDB storage, offline search engine, hybrid query service, Ahkam/Aqiqah R2 registry,
 * and verified golden seed starter pack. (UI components belong to Phases 2 & 3.)
 */

export type NameGender = 'boy' | 'girl';

export type NameHistoricalTier =
  | 'anbiya'                 // Tier 1: Prophets (AS) & Prophet Muhammad (SAW) names
  | 'righteous_pre_islam'    // Tier 2: Maryam, Asiya, Zulqarnain, Luqman, Khizr, etc.
  | 'ashab'                  // Tier 3: Sahaba, Sahabiyat, Ahl al-Bayt, Asharah Mubasharah
  | 'awliya'                 // Tier 4: Classical Imams, Awliya, Tabi'un, Scholars, Commanders
  | 'general_dictionary';    // Tier 5: Verified Islamic Arabic/Urdu/Turkish/Persian/World dictionary

export const NAME_HISTORICAL_TIERS: readonly NameHistoricalTier[] = [
  'anbiya',
  'righteous_pre_islam',
  'ashab',
  'awliya',
  'general_dictionary',
] as const;

export type NameRoleTag =
  | 'scholar_muhaddith'      // Imams, Jurists, Muhaddithun
  | 'commander_leader'       // Khalid, Tariq, Salahuddin, Ertugrul, etc.
  | 'pious_trader'           // Abdur Rahman bin Awf, Uthman (RA), etc.
  | 'none';

export const NAME_ROLE_TAGS: readonly NameRoleTag[] = [
  'scholar_muhaddith',
  'commander_leader',
  'pious_trader',
  'none',
] as const;

export type NameOrigin =
  | 'arabic'
  | 'turkish'
  | 'persian_urdu'
  | 'kurdish_central_asian'
  | 'malay_bosnian_other';

export const NAME_ORIGINS: readonly NameOrigin[] = [
  'arabic',
  'turkish',
  'persian_urdu',
  'kurdish_central_asian',
  'malay_bosnian_other',
] as const;

export interface NameLocalizedText {
  en: string;
  ur: string;
}

export type NamesLang = 'en' | 'ur';

export type NamesShellTab = 'browse' | 'alphabet' | 'ahkam';

export type NamesOriginFilter = NameOrigin | 'central_asian_global';

export interface NameSourceCitation {
  bookOrAuthority: string;
  url?: string;
}

export interface NameEntry {
  id: string;                     // Canonical slug e.g., "boy_abdur_rahman"
  gender: NameGender;
  arabic: string;                 // Exact diacritized Arabic script
  urdu: string;                   // Exact Urdu script
  english: string;                // Canonical English spelling
  phonetic: string;               // Clean pronunciation guide e.g., "Ab-dur Rah-maan"
  meaning: NameLocalizedText;     // Concise, verified meaning
  firstLetterEn: string;          // A-Z
  firstLetterUr: string;          // ا-ے
  tier: NameHistoricalTier;
  roleTag: NameRoleTag;
  origin: NameOrigin;
  isQuranic: boolean;
  quranReference?: string;        // e.g., "Surah Maryam 19:16"
  historicalNote?: NameLocalizedText; // Max 1 concise sentence for Tiers 1-4
  darulIftaVerified: boolean;
  citationLabel?: string;         // e.g., "Naam Rakhne ke Ahkam · Maktaba-tul-Madina"
  sourceCitation?: NameSourceCitation;
  /** Optional metadata tags checked by Hanafi Audit Lock (e.g., to catch astrology/star tags). */
  metadataTags?: string[];
}

export interface NamesFilterOptions {
  gender?: NameGender;
  tier?: NameHistoricalTier;
  roleTag?: NameRoleTag;
  origin?: NamesOriginFilter;
  isQuranic?: boolean;
  darulIftaVerified?: boolean;
  /** Filter for short/concise names (checks `entry.english.replace(/\s+/g, '').length <= maxLength`). */
  maxLength?: number;
  /** Filter for blessed compound prefixes (`Muhammad` / `Abdul` / `Abdur` / `Abdus`). */
  compoundPrefix?: boolean;
  firstLetterEn?: string;
  firstLetterUr?: string;
}

export interface NamesQueryParams extends NamesFilterOptions {
  query?: string;
  cursor?: string | null;
  limit?: number;
}

export interface NamesPageResult {
  items: NameEntry[];
  nextCursor: string | null;
  hasMore: boolean;
  totalEstimated: number;
  source: 'offline_core' | 'offline_letter_cache' | 'd1_edge' | 'hybrid_merged';
  elapsedMs: number;
  degraded?: boolean;
  error?: string | null;
  corePackSource?: 'r2_synced' | 'golden_seed';
}

export interface NamesCorePackV1 {
  schemaVersion: '1.0';
  version: string;
  generatedAtIso: string;
  entries: NameEntry[];
}

export interface NamesCorePackMeta {
  packVersion: string;
  sha256: string;
  source: 'golden_seed' | 'r2_synced';
  storedAtIso: string;
  count: number;
}

export interface CachedNamesCorePack {
  pack: NamesCorePackV1;
  meta: NamesCorePackMeta;
}

export interface CachedLetterBucket {
  cacheKey: string;               // e.g., "boy:en:A" or "girl:ur:م"
  gender: NameGender;
  script: 'en' | 'ur';
  letter: string;
  items: NameEntry[];
  nextCursor: string | null;
  storedAtIso: string;
}

export interface NamesShortlistState {
  boy: string[];
  girl: string[];
  updatedAtIso: string;
}

export interface AhkamR2VideoItem {
  id: string;
  title: NameLocalizedText;
  scholar: string;
  durationSec: number;
  /** Strictly canonical Cloudflare R2 fast-start MP4 key (`videos/baby-names/<slug>.mp4`). */
  r2Key: string;
  posterR2Key?: string;
}

export interface AhkamAqiqahGuideCard {
  id: string;
  title: NameLocalizedText;
  subtitle: NameLocalizedText;
  summary: NameLocalizedText;
  bullets: NameLocalizedText[];
  citationLabel: string;
  citationUrl: string;
  /** Strictly canonical Cloudflare R2 fast-start MP4 key (`videos/baby-names/<slug>.mp4`). */
  r2Key: string;
  posterR2Key?: string;
  scholarName: string;
  /** Verified R2 fast-start MP4 videos surfaced via R2OfficialVideoDrawer. */
  videos?: readonly AhkamR2VideoItem[];
  orderIndex: number;
}
