export interface BadgeTier {
  id: string;
  slug: string;
  name: string;
  color_hex: string;
  label_text?: string | null;
  tooltip_text?: string | null;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  gradient_colors: string[];
  cover_icon_url?: string | null;
  sort_order?: number;
  is_active?: boolean;
}

export interface Reciter {
  id: string;
  name: string;
  slug: string;
  bio?: string | null;
  avatar_url?: string | null;
  banner_url?: string | null;
  role?: string | null;
  creator_role?: string | null;
  language?: string | null;
  country?: string | null;
  is_verified_sunni?: boolean;
  is_verified_partner?: boolean;
  is_verified?: boolean;
  verified_badge?: boolean;
  badge_tier?: BadgeTier | null;
  badge_tier_id?: string | null;
  followers_count?: number;
  monthly_listeners?: number;
  monthly_listeners_display?: string | null;
  track_count?: number;
  created_at?: string;
}

export interface Author {
  id: string;
  name: string;
  slug: string;
  era?: 'Classical' | 'Modern' | string;
  bio?: string | null;
  avatar_url?: string | null;
  is_verified_sunni?: boolean;
}

export interface AyahSegment {
  numberInSurah: number;
  startMillis: number;
  endMillis: number;
  arabic?: string;
  urduKanz?: string;
  englishKanz?: string;
  ayah_number?: number;
  verse_key?: string;
  start_sec?: number;
  end_sec?: number;
  start_ms?: number;
  end_ms?: number;
  timestamp_from?: number;
  timestamp_to?: number;
  text?: string;
  words?: Array<{
    text: string;
    start_ms?: number;
    end_ms?: number;
    start_sec?: number;
    end_sec?: number;
  }>;
}

export interface Track {
  id: string;
  title: string;
  native_title?: string | null;
  reciter_id: string;
  category_id: string;
  category_slug?: string | null;
  surah_number?: number | null;
  track_number?: number | null;
  quran_com_reciter_id?: number | null;
  ayah_timestamps?: AyahSegment[] | Record<string, any> | null;
  status?: string;
  genre_tags?: string[];
  album_or_collection: string;
  cover_url?: string | null;
  audio_64k_url?: string | null;
  audio_320k_url?: string | null;
  video_480p_url?: string | null;
  video_720p_url?: string | null;
  media_type?: 'audio' | 'video';
  clip_source?: 'native_clip' | 'virtual_extract' | string;
  source_track_id?: string | null;
  video_url?: string | null;
  video_poster_url?: string | null;
  duration_sec: number;
  lyrics_or_translation?: string | null;
  is_featured?: boolean;
  is_verified_sunni?: boolean;
  is_verified_partner?: boolean;
  related_book_id?: string | null;
  is_live_stream?: boolean;
  language?: string | null;
  play_count?: number;
  plays_count?: number;
  published_at?: string;
  created_at?: string;
  reciter?: Reciter | null;
  category?: Category | null;
}

export interface Book {
  id: string;
  title: string;
  native_title?: string | null;
  author_id?: string | null;
  language: 'Arabic' | 'Urdu' | 'English' | string;
  category?: string;
  cover_url?: string | null;
  pdf_url: string;
  epub_or_text_url?: string | null;
  page_count: number;
  file_size_mb: number;
  description?: string | null;
  publisher?: string | null;
  is_featured?: boolean;
  is_verified_sunni?: boolean;
  is_verified_partner?: boolean;
  related_track_id?: string | null;
  created_at?: string;
  author?: Author | null;
}

export interface LiveStream {
  id: string;
  slug: string;
  title: string;
  subtitle?: string | null;
  stream_url: string;
  backup_stream_url?: string | null;
  cover_url?: string | null;
  location?: string | null;
  language?: string | null;
  category: string;
  category_slug?: string | null;
  is_active?: boolean;
  is_live?: boolean;
  sort_order?: number;
}

export interface HomeSection {
  id: string;
  title: string;
  subtitle?: string | null;
  section_type: string;
  filter_query?: Record<string, any> | null;
  sort_order?: number;
  is_active?: boolean;
}

export interface ResolvedHomeSection extends HomeSection {
  tracks?: Track[];
  books?: Book[];
  reciters?: Reciter[];
  liveStreams?: LiveStream[];
}

export interface ModerationRule {
  id: string;
  rule_type: string;
  pattern: string;
  notes?: string | null;
  is_active?: boolean;
}

export interface RemoteAppConfig {
  id: string;
  announcement_banner?: string | null;
  seasonal_theme?: string | null;
  featured_collection_id?: string | null;
  contact_email?: string | null;
  r2_manifest_url?: string | null;
  store_update_url?: string | null;
}

export interface ArticleCategory {
  id?: string;
  slug: string;
  name: string;
  count?: number;
}

export interface Article {
  id: string;
  slug?: string;
  title: string;
  excerpt?: string | null;
  content?: string | null;
  content_html?: string | null;
  body_markdown?: string | null;
  cover_url?: string | null;
  author_name?: string | null;
  author_slug?: string | null;
  language?: string | null;
  reading_time_min?: number | null;
  category_slugs: string[];
  category_names: string[];
  published_at?: string | null;
  created_at?: string | null;
  source_url?: string | null;
}

export type PlaybackMode = 'audio' | 'video';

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
  abLoop: {
    aMillis: number | null;
    bMillis: number | null;
  };
  sourceLabel?: string;
  error?: string | null;
}

export type DownloadQuality = 'audio_64k' | 'audio_320k' | 'video_480p' | 'video_720p';

export interface OfflineTrackRecord {
  trackId: string;
  quality: DownloadQuality;
  localUri: string;
  isVideo: boolean;
  fileSizeBytes: number;
  downloadedAt: number;
  track: Track;
}

export interface OfflineBookRecord {
  bookId: string;
  localUri: string;
  fileSizeBytes: number;
  downloadedAt: number;
  book: Book;
}

export interface BookProgress {
  bookId: string;
  lastPage: number;
  currentPage?: number;
  totalPages?: number;
  bookmarks?: number[];
  updatedAt: number;
}

export type PlaylistVisibility = 'private' | 'unlisted' | 'public';

export interface CustomPlaylist {
  id: string;
  name: string;
  description?: string;
  visibility?: PlaylistVisibility;
  coverUrl?: string | null;
  artworkUrls?: string[];
  trackIds: string[];
  isSynced?: boolean;
  createdAt: number;
  updatedAt?: number;
}

export interface TasbihState {
  zikr: string;
  count: number;
  target: number;
  dailyTotal: number;
  dailyDate: string;
}

export type PrayerCalculationMethod =
  | 'karachi'
  | 'mwl'
  | 'isna'
  | 'umm_al_qura'
  | 'egyptian';

export type HijriOffsetDays = -2 | -1 | 0 | 1 | 2 | number;

export interface SalahSettings {
  madhab: 'hanafi' | 'shafi' | 'shafii';
  calculationMethod?: PrayerCalculationMethod;
  autoPauseOnAdhan: boolean;
  hijriOffsetDays?: HijriOffsetDays;
  cityLabel?: string;
  cityName?: string;
  countryName?: string;
  latitude?: number;
  longitude?: number;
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

export interface ExploreTag {
  slug: string;
  label: string;
  group_type: 'mood' | 'occasion' | 'genre' | 'language' | string;
  accent_hex: string;
  sort_order: number;
  description?: string | null;
}

export interface Release {
  id: string;
  slug: string;
  creator_id: string;
  release_type: 'album' | 'mushaf' | 'series' | 'single' | 'ep' | string;
  title: string;
  description?: string | null;
  cover_url?: string | null;
  release_year?: number | null;
  language?: string | null;
  published_at?: string | null;
  track_count?: number;
  creator?: Reciter | null;
}

export interface ChartCountryOption {
  code: string;
  label: string;
}

export interface ChartTrackEntry {
  rank: number;
  prev_rank: number;
  rank_delta: number;
  plays_count: number;
  score: number;
  track: Track;
}

export interface ChartCreatorEntry {
  rank: number;
  prev_rank: number;
  rank_delta: number;
  plays_count: number;
  score: number;
  creator: Reciter;
}
