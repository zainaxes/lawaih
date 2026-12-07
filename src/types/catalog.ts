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

export interface Reciter {
  id: string;
  name: string;
  slug: string;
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
  duration_sec: number;
  lyrics_or_translation?: string | null;
  is_featured: boolean;
  is_verified_sunni?: boolean;
  is_verified_partner?: boolean;
  related_book_id?: string | null;
  is_live_stream?: boolean;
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

export interface CustomPlaylist {
  id: string;
  name: string;
  trackIds: string[];
  createdAt: number;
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

export interface SalahSettings {
  madhab: 'hanafi' | 'shafii';
  autoPauseOnAdhan: boolean;
  hijriOffsetDays: -1 | 0 | 1;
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

