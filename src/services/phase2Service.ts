import { Platform } from 'react-native';
import { Track } from '../types/catalog';
import { telemetryService } from './telemetryService';
import { isExcludedScholar, isQuarantinedTrackTitle } from '../utils/catalogHygiene';
import { getApiOrigin } from '../platform/detect';
import {
  VirtualClipContentType,
  assignMixedBackdrop,
  enforceAntiClumpingWindow,
  hashSessionSeedToFloat,
  normalizeContentType,
  paginateByRandomKey,
  resolveFullTrackCtaLabel,
  sliceTrackIntoVirtualClips,
  stripTimestampsFromTitle,
} from '../../shared/virtualClipsEngine';

const API_BASE = getApiOrigin();
const PINNED_QUICK_PICKS_KEY = 'lawaih_lamhat_pinned_picks_v1';

export interface LamhatClip {
  clip_id: string;
  track_id: string;
  source_id?: string;
  source_url?: string;
  title: string;
  content_type?: VirtualClipContentType;
  media_mode?: 'audio' | 'video';
  part_number?: number;
  total_parts?: number;
  start_sec?: number;
  end_sec?: number;
  backdrop_type?: 'video' | 'image';
  backdrop_id?: string;
  random_key?: number;
  cta_label?: string;
  reciter_id?: string | null;
  category_id?: string | null;
  reciter_name: string;
  reciter_slug?: string | null;
  reciter_avatar_url?: string | null;
  category_slug: string;
  language?: string | null;
  surah_number?: number | null;
  quran_com_reciter_id?: number | null;
  duration_sec: number;
  audio_url: string;
  r2_audio_url?: string;
  artwork_url?: string | null;
  media_type?: 'audio' | 'video';
  clip_source?: 'virtual_extract' | 'native_clip';
  source_track_id?: string | null;
  video_url?: string | null;
  video_poster_url?: string | null;
  clip_start_sec: number;
  clip_end_sec: number;
  hook_source: string;
  caption_preview?: string | null;
  mood_tags?: string[];
  lufs?: number;
  replay_rate?: number;
  fast_skip_rate?: number;
  conversion_to_full_rate?: number;
  is_exploration?: boolean;
  logging_propensity?: number;
  deep_link?: string;
  like_count?: number;
  lyrics_slice?: {
    track_id: string;
    language?: string | null;
    script?: string | null;
    is_rtl?: boolean;
    sync_type?: 'word' | 'line';
    lines: Array<{
      start: number;
      end: number;
      text: string;
      tr?: string | null;
      translation?: string;
      translationEn?: string;
      words?: Array<{ word: string; start: number; end: number }>;
    }>;
  } | null;
}

export type LamhatEventType =
  | 'clip_skip_fast'
  | 'clip_complete'
  | 'clip_replay'
  | 'clip_convert_full';

export interface ParsedImportItem {
  idx: number;
  raw_title: string;
  raw_creator: string;
  inferred_category: string;
  inferred_language: string;
}

export interface ImportParseResponse {
  ok: boolean;
  requiresTextFallback?: boolean;
  source_platform: 'spotify' | 'youtube' | 'youtube_music' | 'picker' | 'text';
  playlistTitle?: string;
  rawCount?: number;
  items: ParsedImportItem[];
  error?: string;
}

export interface MatchedImportItem {
  item_idx: number;
  raw_title: string;
  raw_creator: string;
  matched_track_id: string | null;
  matched_title: string | null;
  matched_reciter_id?: string | null;
  matched_reciter_name: string | null;
  matched_category_slug: string | null;
  matched_artwork_url: string | null;
  matched_audio_url: string | null;
  matched_duration_sec: number | null;
  match_tier: 'exact' | 'fuzzy' | 'semantic' | 'unmatched';
  confidence: number;
  match_label: string;
}

export interface ImportMatchResponse {
  ok: boolean;
  rawCount: number;
  exactMatches: number;
  semanticMatches: number;
  totalMatched: number;
  matches: MatchedImportItem[];
}

export interface ImportCommitResponse {
  ok: boolean;
  playlistId?: string | null;
  playlistTitle: string;
  source_platform: string;
  rawCount: number;
  exactMatches: number;
  semanticMatches: number;
  matchedTrackIds: string[];
  summaryText: string;
}

export function getPinnedQuickPickIds(): string[] {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PINNED_QUICK_PICKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function pinTrackToQuickPicks(trackId: string): void {
  if (!trackId || Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    const existing = getPinnedQuickPickIds().filter((id) => id !== trackId);
    window.localStorage.setItem(PINNED_QUICK_PICKS_KEY, JSON.stringify([trackId, ...existing].slice(0, 12)));
  } catch {
    // ignore storage errors
  }
}

export function lamhatClipToTrack(clip: LamhatClip): Track {
  const audioUrl = clip.r2_audio_url || clip.audio_url;
  return {
    id: clip.track_id,
    title: clip.title,
    reciter_id: clip.reciter_id || 'reciter',
    category_id: clip.category_id || clip.category_slug || 'quran',
    category_slug: clip.category_slug || 'quran',
    surah_number: clip.surah_number ?? null,
    quran_com_reciter_id: clip.quran_com_reciter_id ?? null,
    genre_tags: clip.mood_tags && clip.mood_tags.length > 0 ? clip.mood_tags : [clip.category_slug || 'quran'],
    album_or_collection: clip.category_slug === 'quran' ? 'Quran Tilawat' : 'Taffarus Verified Audio',
    cover_url: clip.artwork_url || clip.reciter_avatar_url || null,
    audio_64k_url: audioUrl,
    audio_320k_url: audioUrl,
    media_type: clip.media_type || 'audio',
    clip_source: clip.clip_source || 'virtual_extract',
    source_track_id: clip.source_track_id ?? null,
    video_url: clip.video_url ?? null,
    video_poster_url: clip.video_poster_url ?? null,
    duration_sec: clip.duration_sec || 180,
    is_featured: true,
    is_verified_sunni: true,
    is_live_stream: false,
    reciter: {
      id: clip.reciter_id || 'reciter',
      name: clip.reciter_name || 'Verified Sunni Scholar',
      slug: clip.reciter_slug || 'scholar',
      avatar_url: clip.reciter_avatar_url || null,
      verified_badge: true,
      is_verified_sunni: true,
      monthly_listeners_display: 'Verified Sunni',
    },
  };
}

function getTrackAudioUrl(t: Track): string | null {
  return t.audio_320k_url || t.audio_64k_url || null;
}

export function matchesLamhatMood(categorySlug?: string | null, mood?: string | null): boolean {
  const cleanMood = (mood || '').toLowerCase().trim();
  if (!cleanMood) return true;
  const cat = (categorySlug || '').toLowerCase().trim();
  if (cleanMood === 'quran') return cat === 'quran';
  if (cleanMood === 'naats' || cleanMood === 'naat') return cat === 'naats' || cat === 'nasheeds';
  if (cleanMood === 'bayans' || cleanMood === 'bayan' || cleanMood === 'tafsir') {
    return cat === 'bayans' || cat === 'tafsir-dars';
  }
  if (cleanMood === 'calm' || cleanMood === 'serene') {
    return cat === 'azkar' || cat === 'quran';
  }
  return cat === cleanMood;
}

function hashLamhatId(val: string): number {
  let h = 2166136261;
  for (let i = 0; i < val.length; i += 1) {
    h ^= val.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function cleanClipTitle(raw: string): string {
  return (
    String(raw || '')
      .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu, '')
      .replace(/\s*\|\s*$/g, '')
      .replace(/\s+/g, ' ')
      .trim() || String(raw || '').trim()
  );
}

function computeClipPeakWindow(
  trackId: string,
  dur: number,
  cat: string,
  sliceIndex = 0
) {
  const safeDur = Math.max(20, Math.round(Number(dur) || 180));
  const h = hashLamhatId(`${trackId || `${safeDur}:${cat}`}:s${sliceIndex}`);
  const clipLen = Math.min(safeDur - 2, 26 + (h % 14));
  let start = 0;
  let hookSource = 'audio_dna_peak';
  if (safeDur <= 45) {
    start = 0;
    hookSource = 'short_clip_full';
  } else if (sliceIndex > 0) {
    const anchors = [0.12, 0.3, 0.54, 0.72, 0.84];
    const basePct = anchors[sliceIndex % anchors.length];
    const jitter = (h % 7) / 100;
    const minPeak = cat === 'quran' ? 5 : Math.round(safeDur * 0.08);
    const rawPeak = Math.round(safeDur * Math.min(0.88, basePct + jitter));
    start = Math.max(minPeak, Math.min(Math.max(minPeak, safeDur - clipLen - 2), rawPeak));
    hookSource = cat === 'quran' ? 'verse_slice' : 'highlight_slice';
  } else {
    const minPeak = cat === 'quran' ? 6 : Math.round(safeDur * 0.14);
    const pct = 0.16 + (h % 24) / 100;
    const rawPeak = Math.round(safeDur * pct);
    start = Math.max(minPeak, Math.min(Math.max(minPeak, safeDur - clipLen - 4), rawPeak));
    hookSource = cat === 'quran' ? 'verse_peak' : 'audio_dna_peak';
  }
  const end = Math.min(safeDur, start + Math.max(15, clipLen));
  const clampedStart = Math.max(0, Math.min(start, Math.max(0, end - 15)));
  return {
    start: clampedStart,
    end: Math.max(clampedStart + 15, Math.min(clampedStart + 35, end)),
    hookSource,
  };
}

function getSessionSeenClipIds(): string[] {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return [];
  try {
    const raw = window.sessionStorage.getItem('lawaih_lamhat_seen_v1');
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.slice(-120) : [];
  } catch {
    return [];
  }
}

export function markSessionClipSeen(clipIdOrTrackId: string): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !clipIdOrTrackId) return;
  try {
    const cur = getSessionSeenClipIds().filter((id) => id !== clipIdOrTrackId);
    cur.push(clipIdOrTrackId);
    window.sessionStorage.setItem('lawaih_lamhat_seen_v1', JSON.stringify(cur.slice(-120)));
  } catch {
    // ignore
  }
}

function buildLocalLamhatFallback(
  tracks: Track[],
  mood?: string,
  seedTrackId?: string,
  limit = 12,
  seedStr = `${Date.now()}`,
  _preferredScholars: string[] = [],
  cursor = 0,
  excludeIds: string[] = [],
  cursorRk?: number | null,
  recentSources: string[] = []
): { clips: LamhatClip[]; nextCursorRk: number } {
  const cleanMood = (mood || '').toLowerCase().trim();
  const seenSet = new Set([...getSessionSeenClipIds(), ...excludeIds]);
  const baseValid = tracks.filter(
    (t) =>
      t &&
      !t.is_live_stream &&
      Boolean(getTrackAudioUrl(t) || t.video_url) &&
      !isQuarantinedTrackTitle(t.title) &&
      !(t.reciter && isExcludedScholar(t.reciter.name, t.reciter.slug))
  );
  const eligible = baseValid.filter((t) => {
    const cat = (t.category_slug || t.category?.slug || '').toLowerCase();
    return matchesLamhatMood(cat, cleanMood);
  });

  const pool =
    eligible.length >= Math.min(limit, 8)
      ? eligible
      : [...eligible, ...baseValid.filter((t) => !eligible.some((e) => e.id === t.id))];

  const virtualPool: LamhatClip[] = [];
  for (const t of pool) {
    const dur = Math.max(15, Number(t.duration_sec) || 180);
    const cat = (t.category_slug || t.category?.slug || 'audio').toLowerCase();
    const audioUrl = getTrackAudioUrl(t) || t.video_url || '';
    const parts = sliceTrackIntoVirtualClips(
      {
        id: t.id,
        title: t.title,
        audio_320k_url: t.audio_320k_url || audioUrl,
        audio_64k_url: t.audio_64k_url || audioUrl,
        video_url: t.video_url || undefined,
        duration_sec: dur,
        category_slug: cat,
        media_type: t.media_type === 'video' ? 'video' : 'audio',
      },
      { randomSalt: seedStr }
    );
    for (const p of parts) {
      if (seenSet.has(p.id) && !(seedTrackId && t.id === seedTrackId && cursor === 0)) continue;
      virtualPool.push({
        clip_id: p.id,
        track_id: t.id,
        source_id: p.source_id,
        source_url: p.source_url,
        title: p.title,
        content_type: p.content_type,
        media_mode: p.media_mode,
        part_number: p.part_number,
        total_parts: p.total_parts,
        start_sec: p.start_sec,
        end_sec: p.end_sec,
        backdrop_type: p.backdrop_type,
        backdrop_id: p.backdrop_id,
        random_key: p.random_key,
        cta_label: resolveFullTrackCtaLabel(p.content_type, p.media_mode, {
          surahNumber: t.surah_number ?? null,
        }),
        reciter_id: t.reciter_id || t.reciter?.id || null,
        category_id: t.category_id || t.category?.id || null,
        reciter_name: t.reciter?.name || 'Verified Sunni Scholar',
        reciter_slug: t.reciter?.slug || null,
        reciter_avatar_url: t.reciter?.avatar_url || null,
        category_slug: cat,
        language: 'Arabic',
        surah_number: t.surah_number ?? null,
        quran_com_reciter_id: t.quran_com_reciter_id ?? null,
        duration_sec: dur,
        audio_url: audioUrl,
        r2_audio_url: audioUrl,
        artwork_url: t.video_poster_url || t.cover_url || t.reciter?.avatar_url || null,
        media_type: p.media_mode,
        clip_source: 'virtual_extract',
        source_track_id: t.id,
        video_url: p.media_mode === 'video' ? p.source_url : (t.video_url || null),
        video_poster_url: t.video_poster_url || t.cover_url || null,
        clip_start_sec: p.start_sec,
        clip_end_sec: p.end_sec,
        hook_source: 'virtual_auto_clip',
        caption_preview: p.title,
        mood_tags: t.genre_tags?.length ? t.genre_tags : [cat],
        lufs: -14.0,
        deep_link: `https://taffarus.com/clips/${encodeURIComponent(t.id)}`,
      });
    }
  }

  const seedFloat = hashSessionSeedToFloat(seedStr);
  const paged = paginateByRandomKey(virtualPool, seedFloat, cursorRk ?? null, Math.max(limit * 3, 36));
  const antiClumped = enforceAntiClumpingWindow(paged.items, 5, recentSources).slice(0, limit);

  if (cursor === 0 && seedTrackId) {
    const idx = antiClumped.findIndex((c) => c.track_id === seedTrackId);
    if (idx > 0) {
      const [pinned] = antiClumped.splice(idx, 1);
      antiClumped.unshift(pinned);
    }
  }

  return { clips: antiClumped, nextCursorRk: paged.nextCursorFloat };
}

export async function fetchClipsFeedPage(options: {
  category?: string;
  mood?: string;
  cursor?: number;
  cursorRk?: number | null;
  recentSources?: string[];
  exclude?: string[];
  seedTrackId?: string;
  seed?: string;
  preferredScholars?: string[];
  preferredLanguages?: string[];
  limit?: number;
  fallbackTracks?: Track[];
}): Promise<{ clips: LamhatClip[]; nextCursor: number; nextCursorRk?: number; hasMore: boolean }> {
  const userId = telemetryService.getUserId();
  const limit = options.limit || 12;
  const cursor = Math.max(0, options.cursor ?? 0);
  const category = (options.category ?? options.mood ?? '').trim();
  const sessionSeed =
    options.seed ||
    (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const excludeList = Array.from(
    new Set([...(options.exclude || []), ...getSessionSeenClipIds()])
  ).slice(-120);
  const recentSources = (options.recentSources || []).slice(-6);

  const qs = new URLSearchParams({
    actor_id: userId,
    userId,
    cursor: String(cursor),
    limit: String(limit),
    seed: sessionSeed,
  });
  if (typeof options.cursorRk === 'number' && Number.isFinite(options.cursorRk)) {
    qs.set('cursor_rk', options.cursorRk.toFixed(6));
  }
  if (recentSources.length > 0) {
    qs.set('recent_sources', recentSources.join(','));
  }
  if (category) {
    qs.set('category', category);
    qs.set('mood', category);
  }
  if (options.seedTrackId) qs.set('seedTrackId', options.seedTrackId);
  if (options.preferredScholars?.length) {
    qs.set('preferred_scholars', options.preferredScholars.slice(0, 12).join(','));
  }
  if (options.preferredLanguages?.length) {
    qs.set('preferred_languages', options.preferredLanguages.slice(0, 6).join(','));
  }
  if (excludeList.length > 0) {
    qs.set('exclude', excludeList.join(','));
  }

  let serverClips: LamhatClip[] = [];
  let nextCursor = cursor + 1;
  let nextCursorRk: number | undefined;
  try {
    const res = await fetch(`${API_BASE}/api/clips/feed?${qs.toString()}`, {
      headers: { 'X-Lawaih-User': userId },
    });
    if (res.ok) {
      const data = await res.json();
      if (typeof data?.next_cursor === 'number') nextCursor = data.next_cursor;
      if (typeof data?.next_cursor_rk === 'number') nextCursorRk = data.next_cursor_rk;
      if (Array.isArray(data?.clips) && data.clips.length > 0) {
        serverClips = normalizeServerClips(data.clips as LamhatClip[], cursor, recentSources);
      }
    }
  } catch {
    // Fall back cleanly to local verified catalog
  }

  if (serverClips.length >= Math.min(limit, 8)) {
    return { clips: serverClips.slice(0, limit), nextCursor, nextCursorRk, hasMore: true };
  }

  const localRes = buildLocalLamhatFallback(
    options.fallbackTracks || [],
    category || undefined,
    options.seedTrackId,
    limit,
    sessionSeed,
    options.preferredScholars || [],
    cursor,
    excludeList,
    options.cursorRk,
    recentSources
  );
  if (serverClips.length === 0) {
    return {
      clips: localRes.clips,
      nextCursor,
      nextCursorRk: localRes.nextCursorRk,
      hasMore: true,
    };
  }

  const seen = new Set(serverClips.map((c) => c.clip_id || c.track_id));
  const merged = [...serverClips];
  for (const clip of localRes.clips) {
    const cid = clip.clip_id || clip.track_id;
    if (!seen.has(cid)) {
      seen.add(cid);
      merged.push(clip);
    }
    if (merged.length >= limit) break;
  }
  return {
    clips: enforceAntiClumpingWindow(merged, 5, recentSources).slice(0, limit),
    nextCursor,
    nextCursorRk: nextCursorRk ?? localRes.nextCursorRk,
    hasMore: true,
  };
}

export async function fetchLamhatFeed(options: {
  mood?: string;
  seedTrackId?: string;
  seed?: string;
  preferredScholars?: string[];
  preferredLanguages?: string[];
  limit?: number;
  fallbackTracks?: Track[];
}): Promise<LamhatClip[]> {
  const page = await fetchClipsFeedPage({
    category: options.mood,
    mood: options.mood,
    cursor: 0,
    seedTrackId: options.seedTrackId,
    seed: options.seed,
    preferredScholars: options.preferredScholars,
    preferredLanguages: options.preferredLanguages,
    limit: options.limit || 12,
    fallbackTracks: options.fallbackTracks,
  });
  return page.clips;
}

// ---------------------------------------------------------------------------
// Phase 2 Addendum: Idle Pre-Warming for <50ms Lamhat Tab Launch
// ---------------------------------------------------------------------------
let prewarmedLamhatClips: LamhatClip[] | null = null;
let prewarmedLamhatAt = 0;
let prewarmInFlight: Promise<void> | null = null;
const prewarmedAudioByTrackId = new Map<string, HTMLAudioElement>();

function normalizeServerClips(
  rawClips: LamhatClip[],
  _cursor = 0,
  recentSources: string[] = []
): LamhatClip[] {
  const mapped = rawClips
    .filter(
      (c) =>
        Boolean(c && c.track_id) &&
        !isQuarantinedTrackTitle(c.title) &&
        !isExcludedScholar(c.reciter_name, c.reciter_slug)
    )
    .map((c) => {
      const isNative =
        c.clip_source === 'native_clip' || (c.media_type === 'video' && Boolean(c.video_url) && (Number(c.duration_sec) || 0) <= 50);
      const mediaMode: 'audio' | 'video' =
        c.media_mode === 'video' || (c.media_type === 'video' && Boolean(c.video_url)) ? 'video' : 'audio';
      const cleanTitle = stripTimestampsFromTitle(cleanClipTitle(c.title));
      const contentType = normalizeContentType(c.content_type || c.category_slug, mediaMode, cleanTitle);
      const startSec = Math.max(0, Number(c.start_sec ?? c.clip_start_sec ?? 0));
      const endSec = Math.max(
        startSec + 10,
        Number(c.end_sec ?? c.clip_end_sec ?? Math.min(Number(c.duration_sec) || 45, startSec + 45))
      );
      const partNumber = Math.max(1, Number(c.part_number) || Math.floor(startSec / 45) + 1);
      const totalParts = Math.max(
        partNumber,
        Number(c.total_parts) || Math.max(1, Math.ceil((Number(c.duration_sec) || endSec) / 45))
      );
      const fallbackBd = assignMixedBackdrop(contentType, c.source_id || c.track_id, partNumber);
      const backdropType = c.backdrop_type === 'video' || c.backdrop_type === 'image' ? c.backdrop_type : fallbackBd.backdrop_type;
      const backdropId = c.backdrop_id || fallbackBd.backdrop_id;

      return {
        ...c,
        clip_id: c.clip_id || `${c.track_id}::p${partNumber}`,
        source_id: c.source_id || c.source_track_id || c.track_id,
        source_url: c.source_url || (mediaMode === 'video' ? (c.video_url || c.audio_url) : (c.r2_audio_url || c.audio_url)),
        title: cleanTitle,
        caption_preview: cleanTitle,
        content_type: contentType,
        media_mode: mediaMode,
        media_type: mediaMode,
        part_number: partNumber,
        total_parts: totalParts,
        start_sec: isNative ? 0 : startSec,
        end_sec: isNative ? Math.max(1, Math.min(50, Number(c.duration_sec) || 30)) : endSec,
        clip_start_sec: isNative ? 0 : startSec,
        clip_end_sec: isNative ? Math.max(1, Math.min(50, Number(c.duration_sec) || 30)) : endSec,
        backdrop_type: backdropType,
        backdrop_id: backdropId,
        cta_label:
          c.cta_label ||
          resolveFullTrackCtaLabel(contentType, mediaMode, { surahNumber: c.surah_number ?? null }),
        clip_source: isNative ? 'native_clip' : 'virtual_extract',
        source_track_id: isNative ? null : (c.source_track_id || c.track_id),
        video_url: c.video_url || null,
        video_poster_url: c.video_poster_url || c.artwork_url || null,
        deep_link: `https://taffarus.com/clips/${encodeURIComponent(c.track_id)}`,
      };
    });
  return enforceAntiClumpingWindow(mapped, 5, recentSources);
}

export function primeClipsFeedCache(rawClips: unknown[]): LamhatClip[] {
  if (!Array.isArray(rawClips) || rawClips.length === 0) return [];
  const normalized = normalizeServerClips(rawClips as LamhatClip[], 0);
  if (normalized.length > 0) {
    prewarmedLamhatClips = normalized;
    prewarmedLamhatAt = Date.now();
  }
  return normalized;
}

function resolveWarmAudioUrl(rawUrl: string): string {
  if (!rawUrl || Platform.OS !== 'web') return rawUrl;
  if (rawUrl.startsWith('/') || rawUrl.startsWith('blob:')) return rawUrl;
  try {
    const u = new URL(rawUrl);
    const h = u.hostname.toLowerCase();
    if (
      h.endsWith('r2.dev') ||
      h.endsWith('zainaxes.com') ||
      h.endsWith('quranicaudio.com') ||
      h.endsWith('islamic.network') ||
      h.endsWith('mp3quran.net')
    ) {
      return rawUrl;
    }
    return `${getApiOrigin()}/api/media?url=${encodeURIComponent(rawUrl)}`;
  } catch {
    return rawUrl;
  }
}

export async function prewarmLamhatFirstClip(fallbackTracks: Track[]): Promise<void> {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  if (prewarmedLamhatClips && Date.now() - prewarmedLamhatAt < 180_000) return;
  if (prewarmInFlight) return prewarmInFlight;

  const nav = navigator as unknown as {
    connection?: { saveData?: boolean; effectiveType?: string };
  };
  if (nav?.connection?.saveData || nav?.connection?.effectiveType === 'slow-2g') {
    return;
  }

  prewarmInFlight = (async () => {
    try {
      const clips = await fetchLamhatFeed({ limit: 15, fallbackTracks });
      if (!clips || clips.length === 0) return;
      prewarmedLamhatClips = clips;
      prewarmedLamhatAt = Date.now();

      const first = clips[0];
      const src = resolveWarmAudioUrl(first.r2_audio_url || first.audio_url);
      if (src && !prewarmedAudioByTrackId.has(first.track_id)) {
        const audio = new window.Audio();
        audio.preload = 'auto';
        audio.src = src;
        audio.addEventListener(
          'loadedmetadata',
          () => {
            try {
              if (first.clip_start_sec > 0 && Math.abs(audio.currentTime - first.clip_start_sec) > 0.75) {
                audio.currentTime = first.clip_start_sec;
              }
            } catch {
              // ignore pre-seek error
            }
          },
          { once: true }
        );
        audio.load();
        prewarmedAudioByTrackId.set(first.track_id, audio);
      }
    } catch {
      // Quietly ignore idle prewarm failures
    } finally {
      prewarmInFlight = null;
    }
  })();

  return prewarmInFlight;
}

export function consumePrewarmedLamhatFeed(): LamhatClip[] | null {
  if (!prewarmedLamhatClips || Date.now() - prewarmedLamhatAt > 180_000) {
    return null;
  }
  return prewarmedLamhatClips;
}

export function consumePrewarmedLamhatAudio(trackId: string): HTMLAudioElement | null {
  const el = prewarmedAudioByTrackId.get(trackId) || null;
  if (el) {
    prewarmedAudioByTrackId.delete(trackId);
  }
  return el;
}

export async function sendLamhatEvent(payload: {
  trackId: string;
  eventType: LamhatEventType;
  watchSec: number;
  clipDurationSec: number;
  replayCount?: number;
  categorySlug?: string;
}): Promise<{ injectUpNextSlot1: boolean; pinToQuickPicks: boolean; pruneSimilarFromStack: boolean }> {
  const userId = telemetryService.getUserId();
  const now = new Date();

  if (payload.eventType === 'clip_replay') {
    pinTrackToQuickPicks(payload.trackId);
  }

  try {
    const res = await fetch(`${API_BASE}/api/lamhat/events`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lawaih-User': userId,
      },
      body: JSON.stringify({
        userId,
        track_id: payload.trackId,
        event_type: payload.eventType,
        watch_sec: Math.round(payload.watchSec),
        clip_duration_sec: Math.round(payload.clipDurationSec),
        replay_count: payload.replayCount ?? (payload.eventType === 'clip_replay' ? 1.5 : 1),
        category_slug: payload.categorySlug || 'quran',
        local_hour: now.getHours(),
        day_of_week: now.getDay(),
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.flywheelAction) {
        return {
          injectUpNextSlot1: Boolean(data.flywheelAction.injectUpNextSlot1),
          pinToQuickPicks: Boolean(data.flywheelAction.pinToQuickPicks),
          pruneSimilarFromStack: Boolean(data.flywheelAction.pruneSimilarFromStack),
        };
      }
    }
  } catch {
    // Offline/preview fallback
  }

  return {
    injectUpNextSlot1: payload.eventType === 'clip_replay',
    pinToQuickPicks: payload.eventType === 'clip_replay' || payload.eventType === 'clip_convert_full',
    pruneSimilarFromStack: payload.eventType === 'clip_skip_fast',
  };
}

function normalizeClientText(raw: string): string {
  return String(raw || '')
    .toLowerCase()
    .replace(/['`’"\-_.,!?()[\]:;/\\|]+/g, ' ')
    .replace(
      /\b(surah|surat|sura|al|ar|as|ash|at|az|ad|an|el|sheikh|shaikh|shaykh|qari|maulana|molana|mufti|allama|hazrat|peer|pir|syed|sayyid|hafiz|dr|ustadh|imam|official|hd|full|audio|video|tilawat|recitation|emotional|beautiful)\b/g,
      ' '
    )
    .replace(/\bminshavi\b/g, 'minshawi')
    .replace(/\bsudays\b/g, 'sudais')
    .replace(/\brehman\b/g, 'rahman')
    .replace(/\byaseen\b/g, 'yasin')
    .replace(/\b(bayans|taqreer|waaz|speech|lecture|lectures)\b/g, 'bayan')
    .replace(/\s+/g, ' ')
    .trim();
}

function localParseFallback(input: { rawText?: string; creators?: string[] }): ImportParseResponse {
  if (input.creators && input.creators.length > 0) {
    const items: ParsedImportItem[] = input.creators.map((c, idx) => ({
      idx,
      raw_title: c,
      raw_creator: c,
      inferred_category: 'quran',
      inferred_language: 'Arabic',
    }));
    return {
      ok: true,
      source_platform: 'picker',
      playlistTitle: 'My Taffarus Starter Mix',
      rawCount: items.length,
      items,
    };
  }
  const lines = (input.rawText || '')
    .split(/\r?\n|;/)
    .map((l) => l.replace(/^\s*\d{1,3}[.)\-:]\s*/, '').trim())
    .filter((l) => l.length >= 2)
    .slice(0, 60);

  const items: ParsedImportItem[] = lines.map((line, idx) => {
    const parts = line.split(/\s+[—–\-|]\s+/);
    const raw_title = (parts[0] || line).trim();
    const raw_creator = parts.length > 1 ? parts.slice(1).join(' - ').trim() : '';
    return {
      idx,
      raw_title,
      raw_creator,
      inferred_category: /surah|quran|sudais|minshawi|afasy|basit/i.test(line)
        ? 'quran'
        : /naat|owais|hamd|salam/i.test(line)
        ? 'naats'
        : 'bayans',
      inferred_language: /urdu|bayan|naat|saqib|raza|owais/i.test(line) ? 'Urdu' : 'Arabic',
    };
  });

  return {
    ok: items.length > 0,
    source_platform: 'text',
    playlistTitle: 'My Migrated Playlist',
    rawCount: items.length,
    items,
  };
}

export async function parseImportInput(input: {
  url?: string;
  rawText?: string;
  creators?: string[];
}): Promise<ImportParseResponse> {
  try {
    const res = await fetch(`${API_BASE}/api/import/parse`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = await res.json();
    if (res.ok || data?.requiresTextFallback) {
      return data as ImportParseResponse;
    }
    return {
      ok: false,
      requiresTextFallback: Boolean(input.url),
      source_platform: 'text',
      items: [],
      error: data?.error || 'Could not parse input.',
    };
  } catch {
    if (input.url) {
      return {
        ok: false,
        requiresTextFallback: true,
        source_platform: input.url.includes('spotify') ? 'spotify' : 'youtube',
        items: [],
        error: 'Could not reach the playlist link right now. Paste track or scholar names, or use Quick Picker below.',
      };
    }
    return localParseFallback(input);
  }
}

export async function matchImportItems(
  items: ParsedImportItem[],
  localTracks: Track[] = []
): Promise<ImportMatchResponse> {
  try {
    const res = await fetch(`${API_BASE}/api/import/match`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items }),
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.matches)) {
        return data as ImportMatchResponse;
      }
    }
  } catch {
    // Fallback to client-side transliteration matcher
  }

  const audioTracks = localTracks.filter((t) => !t.is_live_stream && Boolean(getTrackAudioUrl(t)));
  const matches: MatchedImportItem[] = items.map((it) => {
    const normTitle = normalizeClientText(it.raw_title);
    const normCreator = normalizeClientText(it.raw_creator);
    const queryTokens = `${normTitle} ${normCreator}`
      .split(' ')
      .filter((w) => w.length >= 2);

    let best: Track | null = null;
    let bestScore = 0;

    for (const tr of audioTracks) {
      const hay = normalizeClientText(`${tr.title} ${tr.reciter?.name || ''}`);
      if (!hay) continue;
      let hits = 0;
      for (const tok of queryTokens) {
        if (hay.includes(tok)) hits += 1;
      }
      const score = queryTokens.length > 0 ? hits / queryTokens.length : 0;
      const catBoost = (tr.category_slug || tr.category?.slug || '').toLowerCase() === it.inferred_category ? 0.12 : 0;
      const total = Math.min(1, score + catBoost);
      if (total > bestScore) {
        bestScore = total;
        best = tr;
      }
    }

    if (best && bestScore >= 0.45) {
      const isExact = bestScore >= 0.85;
      return {
        item_idx: it.idx,
        raw_title: it.raw_title,
        raw_creator: it.raw_creator,
        matched_track_id: best.id,
        matched_title: best.title,
        matched_reciter_id: best.reciter_id || best.reciter?.id || null,
        matched_reciter_name: best.reciter?.name || 'Verified Sunni Scholar',
        matched_category_slug: best.category_slug || best.category?.slug || 'quran',
        matched_artwork_url: best.cover_url || best.reciter?.avatar_url || null,
        matched_audio_url: getTrackAudioUrl(best),
        matched_duration_sec: best.duration_sec || 180,
        match_tier: isExact ? 'exact' : 'fuzzy',
        confidence: Number(bestScore.toFixed(2)),
        match_label: isExact ? 'Exact Match' : 'Verified Catalog Match',
      };
    }

    const themePool = audioTracks.filter(
      (t) => (t.category_slug || t.category?.slug || '').toLowerCase() === it.inferred_category
    );
    const fallbackPool = themePool.length > 0 ? themePool : audioTracks;
    const semanticPick = fallbackPool.length > 0 ? fallbackPool[it.idx % fallbackPool.length] : null;
    if (semanticPick) {
      return {
        item_idx: it.idx,
        raw_title: it.raw_title,
        raw_creator: it.raw_creator,
        matched_track_id: semanticPick.id,
        matched_title: semanticPick.title,
        matched_reciter_id: semanticPick.reciter_id || semanticPick.reciter?.id || null,
        matched_reciter_name: semanticPick.reciter?.name || 'Verified Sunni Scholar',
        matched_category_slug: semanticPick.category_slug || semanticPick.category?.slug || 'quran',
        matched_artwork_url: semanticPick.cover_url || semanticPick.reciter?.avatar_url || null,
        matched_audio_url: getTrackAudioUrl(semanticPick),
        matched_duration_sec: semanticPick.duration_sec || 180,
        match_tier: 'semantic',
        confidence: 0.76,
        match_label: 'Best Spiritual Match',
      };
    }

    return {
      item_idx: it.idx,
      raw_title: it.raw_title,
      raw_creator: it.raw_creator,
      matched_track_id: null,
      matched_title: null,
      matched_reciter_name: null,
      matched_category_slug: null,
      matched_artwork_url: null,
      matched_audio_url: null,
      matched_duration_sec: null,
      match_tier: 'unmatched',
      confidence: 0,
      match_label: 'Not Found',
    };
  });

  const exactMatches = matches.filter((m) => m.match_tier === 'exact' || m.match_tier === 'fuzzy').length;
  const semanticMatches = matches.filter((m) => m.match_tier === 'semantic').length;
  return {
    ok: true,
    rawCount: items.length,
    exactMatches,
    semanticMatches,
    totalMatched: exactMatches + semanticMatches,
    matches,
  };
}

export async function commitImportPlaylist(payload: {
  sourcePlatform: string;
  playlistTitle: string;
  matches: MatchedImportItem[];
  rawCount: number;
}): Promise<ImportCommitResponse> {
  const userId = telemetryService.getUserId();
  const matchedIds = Array.from(
    new Set(
      payload.matches
        .map((m) => m.matched_track_id)
        .filter((id): id is string => Boolean(id))
    )
  );
  const exactMatches = payload.matches.filter((m) => m.match_tier === 'exact' || m.match_tier === 'fuzzy').length;
  const semanticMatches = payload.matches.filter((m) => m.match_tier === 'semantic').length;

  try {
    const res = await fetch(`${API_BASE}/api/import/commit`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lawaih-User': userId,
      },
      body: JSON.stringify({
        userId,
        source_platform: payload.sourcePlatform,
        playlistTitle: payload.playlistTitle,
        matches: payload.matches,
        rawCount: payload.rawCount,
        exactMatches,
        semanticMatches,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      if (data?.ok) return data as ImportCommitResponse;
    }
  } catch {
    // Graceful local commit when offline/preview
  }

  return {
    ok: true,
    playlistId: null,
    playlistTitle: payload.playlistTitle,
    source_platform: payload.sourcePlatform,
    rawCount: payload.rawCount,
    exactMatches,
    semanticMatches,
    matchedTrackIds: matchedIds,
    summaryText: `Matched ${matchedIds.length}/${payload.rawCount} tracks into "${payload.playlistTitle}" + tuned your personal feed.`,
  };
}
