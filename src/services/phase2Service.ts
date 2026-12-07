import { Platform } from 'react-native';
import { Track } from '../types/catalog';
import { telemetryService } from './telemetryService';
import { isExcludedScholar, isQuarantinedTrackTitle } from '../utils/catalogHygiene';

const API_BASE = Platform.OS === 'web' ? '' : 'https://lawaih.zainaxes.com';
const PINNED_QUICK_PICKS_KEY = 'lawaih_lamhat_pinned_picks_v1';

export interface LamhatClip {
  clip_id: string;
  track_id: string;
  title: string;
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
    album_or_collection: clip.category_slug === 'quran' ? 'Quran Tilawat' : 'Lawaih Verified Audio',
    cover_url: clip.artwork_url || clip.reciter_avatar_url || null,
    audio_64k_url: audioUrl,
    audio_320k_url: audioUrl,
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

function buildLocalLamhatFallback(tracks: Track[], mood?: string, seedTrackId?: string, limit = 15): LamhatClip[] {
  const cleanMood = (mood || '').toLowerCase().trim();
  const eligible = tracks.filter((t) => {
    if (!t || t.is_live_stream || !getTrackAudioUrl(t)) return false;
    if (isQuarantinedTrackTitle(t.title)) return false;
    if (t.reciter && isExcludedScholar(t.reciter.name, t.reciter.slug)) return false;
    const cat = (t.category_slug || t.category?.slug || '').toLowerCase();
    return matchesLamhatMood(cat, cleanMood);
  });

  // Never leak unrelated categories into an active category tab (e.g. Quran into Naat Sharif)
  const pool =
    eligible.length > 0 || cleanMood
      ? eligible
      : tracks.filter(
          (t) =>
            !t.is_live_stream &&
            Boolean(getTrackAudioUrl(t)) &&
            !isQuarantinedTrackTitle(t.title) &&
            !(t.reciter && isExcludedScholar(t.reciter.name, t.reciter.slug))
        );
  const ordered = [...pool];
  if (seedTrackId) {
    const idx = ordered.findIndex((t) => t.id === seedTrackId);
    if (idx > 0) {
      const [seeded] = ordered.splice(idx, 1);
      ordered.unshift(seeded);
    }
  }

  return ordered.slice(0, limit).map((t, idx) => {
    const dur = Math.max(30, Number(t.duration_sec) || 180);
    const cat = (t.category_slug || t.category?.slug || 'quran').toLowerCase();
    const audioUrl = getTrackAudioUrl(t) || '';
    const start = cat === 'quran' ? (dur > 45 ? 6 : 0) : dur >= 120 ? 24 : 0;
    const end = Math.min(dur, start + 30);
    const isExp = idx === 3 || idx === 10;
    return {
      clip_id: t.id,
      track_id: t.id,
      title: t.title,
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
      artwork_url: t.cover_url || t.reciter?.avatar_url || null,
      clip_start_sec: start,
      clip_end_sec: Math.max(start + 15, end),
      hook_source: cat === 'quran' ? 'verse_boundary' : 'auto_verse_boundary',
      caption_preview: t.title,
      mood_tags: t.genre_tags?.length ? t.genre_tags : [cat],
      lufs: -14.0,
      is_exploration: isExp,
      logging_propensity: isExp ? 0.14 : 0.85,
      deep_link: `https://lawaih.zainaxes.com/lamhat?clip=${encodeURIComponent(t.id)}`,
    };
  });
}

export async function fetchLamhatFeed(options: {
  mood?: string;
  seedTrackId?: string;
  limit?: number;
  fallbackTracks?: Track[];
}): Promise<LamhatClip[]> {
  const userId = telemetryService.getUserId();
  const limit = options.limit || 15;
  const qs = new URLSearchParams({
    userId,
    limit: String(limit),
  });
  if (options.mood) qs.set('mood', options.mood);
  if (options.seedTrackId) qs.set('seedTrackId', options.seedTrackId);

  let serverClips: LamhatClip[] = [];
  try {
    const res = await fetch(`${API_BASE}/api/lamhat/feed?${qs.toString()}`, {
      headers: { 'X-Lawaih-User': userId },
    });
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.clips) && data.clips.length > 0) {
        serverClips = (data.clips as LamhatClip[]).filter(
          (c) =>
            matchesLamhatMood(c.category_slug, options.mood) &&
            !isQuarantinedTrackTitle(c.title) &&
            !isExcludedScholar(c.reciter_name, c.reciter_slug)
        );
      }
    }
  } catch {
    // Fall back cleanly to local verified catalog
  }

  if (serverClips.length >= Math.min(limit, 4)) {
    return serverClips.slice(0, limit);
  }

  const localClips = buildLocalLamhatFallback(
    options.fallbackTracks || [],
    options.mood,
    options.seedTrackId,
    limit
  );
  if (serverClips.length === 0) return localClips;

  const seen = new Set(serverClips.map((c) => c.track_id));
  const merged = [...serverClips];
  for (const clip of localClips) {
    if (!seen.has(clip.track_id)) {
      seen.add(clip.track_id);
      merged.push(clip);
    }
    if (merged.length >= limit) break;
  }
  return merged;
}

// ---------------------------------------------------------------------------
// Phase 2 Addendum: Idle Pre-Warming for <50ms Lamhat Tab Launch
// ---------------------------------------------------------------------------
let prewarmedLamhatClips: LamhatClip[] | null = null;
let prewarmedLamhatAt = 0;
let prewarmInFlight: Promise<void> | null = null;
const prewarmedAudioByTrackId = new Map<string, HTMLAudioElement>();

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
    return `/api/media?url=${encodeURIComponent(rawUrl)}`;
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
      playlistTitle: 'My Lawaih Starter Mix',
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
