export interface Category {
  id: string;
  name: string;
  slug: string;
  gradient_colors: string[];
  cover_icon_url?: string | null;
  sort_order: number;
  is_active: boolean;
}

export interface BadgeTier {
  id: string;
  slug: string;
  name: string;
  color_hex: string;
  label_text?: string | null;
  tooltip_text: string;
  is_admin_only?: boolean;
  is_active?: boolean;
  sort_priority?: number;
}

export type ScholarRole = 'scholar' | 'qari' | 'naat_khwan' | 'author' | 'institution';

export interface Reciter {
  id: string;
  name: string;
  slug: string;
  role?: ScholarRole | null;
  creator_role?: ScholarRole | null;
  country_code?: string | null;
  monthly_listeners?: number | null;
  bio?: string | null;
  avatar_url?: string | null;
  banner_url?: string | null;
  verified_badge: boolean;
  is_verified_sunni?: boolean;
  is_creator?: boolean;
  is_official?: boolean;
  badge_tier_id?: string | null;
  badge_tier?: BadgeTier | null;
  monthly_listeners_display: string;
}

export interface Track {
  id: string;
  title: string;
  reciter_id: string;
  category_id: string;
  category_slug?: string | null;
  surah_number?: number | null;
  release_id?: string | null;
  track_number?: number | null;
  mood_tags?: string[];
  quran_com_reciter_id?: number | null;
  ayah_timestamps?: any;
  status?: string | null;
  genre_tags: string[];
  album_or_collection: string;
  cover_url?: string | null;
  audio_64k_url?: string | null;
  audio_320k_url?: string | null;
  video_480p_url?: string | null;
  video_720p_url?: string | null;
  media_type?: 'audio' | 'video' | null;
  clip_source?: 'virtual_extract' | 'native_clip' | null;
  source_track_id?: string | null;
  video_url?: string | null;
  video_poster_url?: string | null;
  duration_sec: number;
  lyrics_or_translation?: string | null;
  is_featured: boolean;
  play_count?: number | null;
  is_verified_sunni?: boolean;
  is_verified_partner?: boolean;
  related_book_id?: string | null;
  is_live_stream?: boolean;
  published_at?: string | null;
  created_at?: string;
  reciter?: Reciter | null;
  category?: Category | null;
}

export interface Author {
  id: string;
  name: string;
  slug: string;
  era: 'Classical' | 'Modern';
  bio?: string | null;
  avatar_url?: string | null;
  is_verified_sunni: boolean;
}

export interface Book {
  id: string;
  title: string;
  author_id: string;
  language: string;
  category: string;
  cover_url?: string | null;
  pdf_url: string;
  epub_or_text_url?: string | null;
  page_count: number;
  file_size_mb: number;
  description?: string | null;
  is_featured: boolean;
  is_verified_sunni: boolean;
  is_verified_partner?: boolean;
  related_track_id?: string | null;
  author?: Author | null;
}

export interface LiveStream {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  stream_url: string;
  cover_url?: string | null;
  category: string;
  is_verified_sunni: boolean;
  sort_order: number;
}

export interface HomeSectionFilterQuery {
  featured?: boolean;
  category_slug?: string;
  category_slugs?: string[];
  limit?: number;
}

export interface HomeSection {
  id: string;
  title: string;
  subtitle?: string | null;
  section_type: 'carousel' | 'grid' | 'hero_banner';
  filter_query: HomeSectionFilterQuery;
  sort_order: number;
  is_active: boolean;
}

export interface ResolvedHomeSection extends HomeSection {
  tracks: Track[];
}

export interface ModerationRule {
  id?: string;
  rule_type: 'BLOCK_SPEAKER' | 'BLOCK_KEYWORD' | 'BLOCK_SOURCE_TAG' | 'ALLOW_SPEAKER';
  pattern: string;
  notes?: string | null;
}

export interface RemoteAppConfig {
  id: string;
  announcement_banner?: string | null;
  seasonal_theme: string;
  featured_collection_id?: string | null;
  contact_email: string;
  r2_manifest_url?: string | null;
  store_update_url?: string | null;
}

export type PlaylistVisibility = 'private' | 'public' | 'unlisted';

export interface CustomPlaylist {
  id: string;
  name: string;
  description?: string;
  visibility?: PlaylistVisibility;
  coverUrl?: string | null;
  artworkUrls?: string[];
  isSynced?: boolean;
  trackIds: string[];
  createdAt: number;
  updatedAt?: number;
}

export type ReleaseType = 'album' | 'series' | 'mushaf' | 'kitab_audio';

export interface Release {
  id: string;
  slug: string;
  creator_id?: string | null;
  release_type: ReleaseType;
  title: string;
  description?: string | null;
  cover_url?: string | null;
  release_year?: number | null;
  language?: string | null;
  published_at?: string | null;
  track_count?: number;
  creator?: Reciter | null;
}

export interface ExploreTag {
  slug: string;
  label: string;
  group_type: 'mood' | 'occasion' | 'genre' | 'language';
  accent_hex: string;
  sort_order: number;
}

export interface ChartCountryOption {
  code: string;
  label: string;
}

export interface ChartTrackEntry {
  rank: number;
  prev_rank?: number | null;
  rank_delta: number;
  plays_count: number;
  score: number;
  track: Track;
}

export interface ChartCreatorEntry {
  rank: number;
  prev_rank?: number | null;
  rank_delta: number;
  plays_count: number;
  score: number;
  creator: Reciter;
}

export interface BookProgress {
  bookId: string;
  lastPage: number;
  totalPages: number;
  bookmarks: number[];
  updatedAt: number;
}

export interface OfflineBookRecord {
  bookId: string;
  localUri: string;
  fileSizeBytes: number;
  downloadedAt: number;
  book: Book;
}

export interface TasbihState {
  zikr: string;
  count: number;
  target: number; // 0 = Unlimited
  dailyTotal: number;
  dailyDate: string;
}

export type PrayerCalculationMethod =
  | 'karachi'
  | 'mwl'
  | 'isna'
  | 'umm_al_qura'
  | 'egyptian';

export type HijriOffsetDays = -2 | -1 | 0 | 1 | 2;

export interface SalahSettings {
  madhab: 'hanafi' | 'shafii';
  autoPauseOnAdhan: boolean;
  hijriOffsetDays: HijriOffsetDays;
  calculationMethod?: PrayerCalculationMethod;
  latitude?: number;
  longitude?: number;
  cityLabel?: string;
}

export interface UserBackupPayload {
  version: number;
  exportedAt: string;
  likedTrackIds: string[];
  playlists: CustomPlaylist[];
  queueTrackIds: string[];
  resumeTrackId: string | null;
  resumePositionMillis: number;
  bookProgress?: Record<string, BookProgress>;
  tasbih?: TasbihState;
}

export type DownloadQuality =
  | 'audio_64k'
  | 'audio_320k'
  | 'video_480p'
  | 'video_720p';

export interface OfflineTrackRecord {
  trackId: string;
  quality: DownloadQuality;
  localUri: string;
  isVideo: boolean;
  fileSizeBytes: number;
  downloadedAt: number;
  track: Track;
}

export type PlaybackMode = 'audio' | 'video';

export interface ABLoopState {
  aMillis: number | null;
  bMillis: number | null;
}

export interface PlaybackState {
  currentTrack: Track | null;
  queue: Track[];
  queueIndex: number;
  isPlaying: boolean;
  isBuffering: boolean;
  positionMillis: number;
  durationMillis: number;
  mode: PlaybackMode;
  playbackRate: number;
  volume: number;
  isMuted: boolean;
  isShuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  isOfflinePlayback: boolean;
  sleepTimerEndsAt: number | null;
  sleepTimerEndOfTrack: boolean;
  abLoop: ABLoopState;
  sourceLabel?: string;
  error?: string | null;
}

export interface AyahSegment {
  numberInSurah: number;
  arabic: string;
  urduKanz: string;
  englishKanz: string;
  startMillis: number;
  endMillis: number;
}

export interface ArticleCategory {
  id: string;
  slug: string;
  name: string;
  sort_order?: number;
}

export interface Article {
  id: string;
  slug?: string;
  title: string;
  excerpt?: string | null;
  content?: string | null;
  author_name?: string | null;
  source_url?: string | null;
  category_slugs: string[];
  category_names: string[];
  published_at?: string | null;
}

