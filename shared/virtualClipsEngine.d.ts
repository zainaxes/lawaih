export type VirtualClipContentType =
  | 'quran'
  | 'bayan'
  | 'naat'
  | 'nasheed'
  | 'podcast'
  | 'lecture'
  | 'video'
  | 'audio';

export type VirtualClipMediaMode = 'audio' | 'video';
export type VirtualClipBackdropType = 'video' | 'image';

export interface VirtualClipRecord {
  id: string;
  source_id: string;
  source_url: string;
  content_type: VirtualClipContentType;
  media_mode: VirtualClipMediaMode;
  title: string;
  part_number: number;
  total_parts: number;
  start_sec: number;
  end_sec: number;
  backdrop_type: VirtualClipBackdropType;
  backdrop_id: string;
  random_key: number;
  created_at: string;
}

export interface VirtualClipWordTimestamp {
  word?: string;
  start: number;
  end: number;
}

export interface VirtualClipLyricLine {
  start_sec: number;
  end_sec: number;
  text: string;
  translation?: string | null;
  words?: Array<{ word: string; start: number; end: number }>;
}

export interface SliceTrackOptions {
  lyricsLines?: VirtualClipLyricLine[];
  words?: VirtualClipWordTimestamp[];
  randomSalt?: string;
  rng?: () => number;
}

export const CANONICAL_CONTENT_TYPES: readonly VirtualClipContentType[];

export const VIRTUAL_CLIP_DEFAULTS: Readonly<{
  TARGET_SEC: number;
  MIN_SNAP_SEC: number;
  MAX_SNAP_SEC: number;
  MIN_REMAINDER_SEC: number;
  MAX_MERGED_FINAL_SEC: number;
  NATURAL_PAUSE_GAP_SEC: number;
  ANTI_CLUMP_WINDOW: number;
}>;

export const CURATED_MIXED_BACKDROP_POOL: Readonly<{
  video: ReadonlyArray<{ id: string; scene: string; moods: readonly string[] }>;
  image: ReadonlyArray<{ id: string; scene: string; moods: readonly string[] }>;
}>;

export function fnv1aHash(input: string): number;
export function hashSessionSeedToFloat(seed?: string): number;
export function stripTimestampsFromTitle(rawTitle?: string | null): string;
export function normalizeContentType(
  rawCategory?: string | null,
  mediaMode?: string | null,
  rawTitle?: string | null
): VirtualClipContentType;
export function resolveFullTrackCtaLabel(
  contentType?: string | null,
  mediaMode?: string | null,
  options?: { surahNumber?: number | null }
): string;
export function assignMixedBackdrop(
  contentType?: string | null,
  seedKey?: string,
  partNumber?: number,
  rng?: (() => number) | null
): {
  backdrop_type: VirtualClipBackdropType;
  backdrop_id: string;
  backdrop_scene: string;
};
export function computeScatteredRandomKey(
  sourceId: string,
  partNumber: number,
  salt?: string
): number;
export function sliceTrackIntoVirtualClips(
  track: {
    id: string;
    title?: string | null;
    source_url?: string | null;
    audio_320k_url?: string | null;
    audio_64k_url?: string | null;
    audio_url?: string | null;
    video_url?: string | null;
    duration_sec?: number | null;
    category_slug?: string | null;
    content_type?: string | null;
    media_type?: string | null;
    media_mode?: string | null;
    created_at?: string | null;
  },
  options?: SliceTrackOptions
): VirtualClipRecord[];
export function enforceAntiClumpingWindow<T extends { source_id?: string; source_track_id?: string | null; track_id?: string; id?: string }>(
  clips: T[],
  minGap?: number,
  recentSourceIds?: string[]
): T[];
export function paginateByRandomKey<T extends { random_key?: number }>(
  clips: T[],
  seedFloat: number,
  cursorFloat?: number | null,
  limit?: number
): { items: T[]; nextCursorFloat: number; wrapped: boolean };
export function filterWordsToClipWindow<T extends VirtualClipLyricLine>(
  lines: T[],
  startSec: number,
  endSec: number
): T[];
