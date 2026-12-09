/**
 * Lawaih Tadabbur — Core TypeScript Domain Contracts
 * Strictly isolated inside src/modules/tadabbur/ (zero host internals).
 */

export type TadabburThemeMode = 'dark' | 'paper';
export type TadabburViewMode = 'beginner' | 'deep';
export type QuranScriptMode = 'uthmani' | 'indopak';

export type ShanENuzulDisposition = 'verified_present' | 'confirmed_absent' | 'incomplete_review';

export interface WordToken {
  /** Stable canonical word ID (e.g. "1:5:2") — guarantees repeated words resolve uniquely */
  id: string;
  position: number;
  text_uthmani: string;
  text_indopak?: string;
  meaning_ur?: string;
  meaning_en?: string;
  transliteration?: string;
  audio_url?: string;
  root?: string;
  timing?: {
    start_ms: number;
    end_ms: number;
    word_playback_enabled: boolean;
    disabled_reason?: string | null;
  };
}

export interface TranslationLayerEntry {
  edition_id: string;
  language: 'ur' | 'en' | string;
  edition_label: string;
  translator: string;
  text: string;
  revision_id: string;
}

export interface CommentaryLayerEntry {
  edition_id: string;
  edition_label: string;
  author: string;
  language?: 'ar' | 'en' | 'ur' | string;
  text: string;
  revision_id: string;
  multi_verse_span?: string | null;
}

export interface ShanENuzulEntry {
  disposition: ShanENuzulDisposition;
  source_label?: string | null;
  text?: string | null;
  revision_id?: string | null;
}

export interface AyahRecord {
  key: string; // e.g. "1:5"
  surah: number;
  ayah: number;
  juz: number;
  sajdah_hanafi?: boolean;
  waqf_marks?: string[];
  text_uthmani: string;
  text_indopak?: string;
  words: WordToken[];
  translations: TranslationLayerEntry[];
  commentaries: CommentaryLayerEntry[];
  shan_e_nuzul: ShanENuzulEntry;
  revision_id: string;
  quarantined?: boolean;
  quarantine_reason?: string;
}

export interface SurahPackContent {
  surah: number;
  name_ar: string;
  name_en: string;
  name_ur?: string;
  ayah_count: number;
  revelation_place?: string;
  reviewed_brief?: string | null;
  trust_root: 'fixture' | 'release';
  release_sequence: number;
  revision_id: string;
  requires_bismillah_header: boolean;
  bismillah_counted_as_ayah_1: boolean;
  available_scripts: QuranScriptMode[];
  available_editions: Array<{
    edition_id: string;
    label: string;
    translator?: string | null;
    available: boolean;
    unavailable_reason?: string;
  }>;
  recitation?: {
    reciter_label: string;
    edition_id: string;
    stream_allowed: boolean;
    offline_allowed: boolean;
    word_repeat_allowed: boolean;
    audio_uri?: string;
  } | null;
  ayahs: AyahRecord[];
}

export interface StudyNote {
  id: string;
  owner_id: string; // 'guest' or authenticated user id
  ayah_key: string; // e.g. "1:5"
  word_ids?: string[];
  folder_id: string | null;
  body: string;
  version: number;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface StudyFolder {
  id: string;
  owner_id: string;
  name: string;
  created_at: string;
  updated_at: string;
  deleted_at: string | null;
}

export interface StudyBookmark {
  id: string;
  owner_id: string;
  ayah_key: string;
  label?: string;
  created_at: string;
  deleted_at: string | null;
}

export interface InstalledPackRecord {
  pack_id: string;
  surah_number: number;
  kind: 'core' | 'script' | 'language' | 'commentary' | 'recording' | 'masail';
  release_sequence: number;
  revision_id: string;
  wire_bytes: number;
  decoded_bytes: number;
  installed_bytes: number;
  installed_at: string;
  last_checked_at: string;
  stale_offline: boolean;
  quarantined: boolean;
  quarantine_reason?: string;
}

export interface MistakeReportPayload {
  id: string;
  ayah_key: string;
  revision_id: string;
  layer: string;
  category: 'script' | 'translation' | 'tafsir' | 'timing' | 'attribution' | 'other';
  details: string;
  created_at: string;
}

export interface ReaderPreferences {
  theme: TadabburThemeMode;
  view_mode: TadabburViewMode;
  script: QuranScriptMode;
  arabic_font_size: number; // 24..56, default 32
  urdu_font_size: number; // 16..36, default 20
  wifi_only_downloads: boolean;
  reminder_enabled: boolean;
  reminder_time_local: string; // "06:30"
  dismissed_selection_hint: boolean;
  locale: 'en' | 'ur' | 'roman_ur' | 'tr' | 'id' | 'bn' | 'fr' | 'hi';
}

export interface GuestMergePreview {
  guest_note_count: number;
  guest_bookmark_count: number;
  guest_folder_count: number;
  collisions: Array<{
    note_id: string;
    ayah_key: string;
    guest_body: string;
    account_body: string;
    guest_updated_at: string;
    account_updated_at: string;
  }>;
}
