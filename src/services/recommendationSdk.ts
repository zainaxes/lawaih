import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState, Platform } from 'react-native';
import { supabase } from './supabaseClient';

export type TelemetrySurface =
  | 'lamhat'
  | 'home'
  | 'search'
  | 'autoplay'
  | 'full_player'
  | 'scholar'
  | 'collection';

export type TelemetryEventType =
  | 'impression'
  | 'play_start'
  | 'skip_fast'
  | 'watch_mid'
  | 'complete'
  | 'replay'
  | 'like'
  | 'dislike'
  | 'share'
  | 'download'
  | 'jump_to_full'
  | 'seek_to'
  | 'search_click';

export interface TelemetryEventPayload {
  track_id: string;
  surface: TelemetrySurface;
  event_type: TelemetryEventType;
  position_sec?: number;
  duration_sec?: number;
  completion_ratio?: number;
  replay_count?: number;
  context_bucket?: string;
}

export interface RecommendedFeedItem {
  track_id: string;
  title: string;
  cover_url?: string | null;
  audio_url?: string | null;
  video_url?: string | null;
  media_type?: 'audio' | 'video';
  category: string;
  scholar_id?: string | null;
  duration_seconds: number;
  is_lamhat: boolean;
  highlight_start_sec: number;
  highlight_end_sec: number;
  clip_start_sec: number;
  clip_end_sec: number;
  is_virtual_highlight: boolean;
  reason_label: string;
  trend_score: number;
}

const DEVICE_ID_KEY = 'lawaih_rec_device_id_v1';
const IMMEDIATE_FLUSH_TYPES = new Set<TelemetryEventType>([
  'like',
  'dislike',
  'share',
  'jump_to_full',
]);

function generateUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

export function getContextBucket(now = new Date()): string {
  const hour = now.getHours();
  const day = now.getDay();
  if ((day === 4 && hour >= 17) || day === 5) return 'jumuah';
  if (hour >= 4 && hour < 7) return 'fajr';
  if (hour >= 7 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 21) return 'evening';
  return 'night';
}

class RecommendationSdk {
  private deviceActorId: string | null = null;
  private userActorId: string | null = null;
  private userId: string | null = null;
  private queue: Array<TelemetryEventPayload & { actor_id: string; user_id: string | null }> = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private initialized = false;

  async getActorId(): Promise<string> {
    if (this.userActorId) return this.userActorId;
    if (this.deviceActorId) return this.deviceActorId;

    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      let existing = localStorage.getItem(DEVICE_ID_KEY);
      if (!existing) {
        existing = generateUuid();
        localStorage.setItem(DEVICE_ID_KEY, existing);
      }
      this.deviceActorId = `device:${existing}`;
      return this.deviceActorId;
    }

    let stored = await AsyncStorage.getItem(DEVICE_ID_KEY).catch(() => null);
    if (!stored) {
      stored = generateUuid();
      await AsyncStorage.setItem(DEVICE_ID_KEY, stored).catch(() => {});
    }
    this.deviceActorId = `device:${stored}`;
    return this.deviceActorId;
  }

  init(): void {
    if (this.initialized) return;
    this.initialized = true;
    void this.getActorId();

    this.timer = setInterval(() => {
      void this.flush();
    }, 10_000);

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('pagehide', () => this.flush(true));
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') this.flush(true);
      });
    } else {
      AppState.addEventListener('change', (state) => {
        if (state === 'background' || state === 'inactive') {
          this.flush(true);
        }
      });
    }
  }

  async mergeAnonymousActorToUser(userId: string | null): Promise<void> {
    if (!userId) {
      this.userId = null;
      this.userActorId = null;
      return;
    }
    const deviceActor = await this.getActorId();
    this.userId = userId;
    this.userActorId = `user:${userId}`;
    if (deviceActor && deviceActor !== this.userActorId) {
      try {
        await supabase.rpc('merge_anonymous_actor_to_user', {
          p_device_actor_id: deviceActor,
          p_user_id: userId,
        });
      } catch {
        // Ignore merge RPC failure gracefully
      }
    }
  }

  async track(payload: TelemetryEventPayload): Promise<void> {
    this.init();
    const actorId = await this.getActorId();
    this.queue.push({
      ...payload,
      actor_id: actorId,
      user_id: this.userId,
      context_bucket: payload.context_bucket || getContextBucket(),
    });

    if (IMMEDIATE_FLUSH_TYPES.has(payload.event_type) || this.queue.length >= 20) {
      void this.flush(payload.event_type === 'jump_to_full');
    }
  }

  flush(useBeacon = false): void {
    if (!this.queue.length) return;
    const batch = this.queue.splice(0, 50);
    const body = JSON.stringify({ events: batch });

    if (
      useBeacon &&
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      navigator.sendBeacon
    ) {
      const ok = navigator.sendBeacon(
        '/api/telemetry/batch',
        new Blob([body], { type: 'application/json' })
      );
      if (ok) return;
    }

    fetch('/api/telemetry/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body,
      keepalive: true,
    }).catch(() => {});
  }
}

export const recommendationSdk = new RecommendationSdk();

export async function fetchRecommendedLamhat(opts: {
  limit?: number;
  seed?: number;
  refresh?: boolean;
  category?: string;
} = {}): Promise<RecommendedFeedItem[]> {
  const actorId = await recommendationSdk.getActorId();
  const qs = new URLSearchParams({
    actor_id: actorId,
    limit: String(opts.limit || 15),
    seed: String(opts.seed ?? Math.random()),
  });
  if (opts.refresh) qs.set('refresh', '1');
  if (opts.category) qs.set('category', opts.category);
  const res = await fetch(`/api/feed/lamhat?${qs.toString()}`);
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  return Array.isArray(data?.items) ? data.items : [];
}

export async function fetchPersonalizedHomeShelves(): Promise<
  Array<{ id: string; title: string; items: RecommendedFeedItem[] }>
> {
  const actorId = await recommendationSdk.getActorId();
  const tzOffset = -new Date().getTimezoneOffset();
  const res = await fetch(
    `/api/feed/home?actor_id=${encodeURIComponent(actorId)}&tz_offset=${tzOffset}`
  );
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  return Array.isArray(data?.shelves) ? data.shelves : [];
}

export async function fetchAutoplayUpNext(
  currentTrackId: string,
  limit = 10
): Promise<RecommendedFeedItem[]> {
  const actorId = await recommendationSdk.getActorId();
  const res = await fetch(
    `/api/feed/autoplay?actor_id=${encodeURIComponent(actorId)}&current_track_id=${encodeURIComponent(currentTrackId)}&limit=${limit}`
  );
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  return Array.isArray(data?.items) ? data.items : [];
}

export async function logSmartSearch(
  query: string,
  resultsCount: number,
  clickedTrackId?: string | null
): Promise<void> {
  const actorId = await recommendationSdk.getActorId();
  fetch('/api/search/log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      actor_id: actorId,
      query,
      results_count: resultsCount,
      clicked_track_id: clickedTrackId || null,
    }),
    keepalive: true,
  }).catch(() => {});
}

const FALLBACK_TRENDING_SEARCHES = [
  { term: 'Surah Al-Kahf', velocity_score: 98, source: 'global_trending' },
  { term: 'Surah Ar-Rahman', velocity_score: 95, source: 'global_trending' },
  { term: 'Surah Yaseen', velocity_score: 93, source: 'global_trending' },
  { term: 'Owais Raza Qadri', velocity_score: 90, source: 'global_trending' },
  { term: 'Mufti Akmal', velocity_score: 88, source: 'global_trending' },
  { term: 'Durood Shareef', velocity_score: 86, source: 'global_trending' },
  { term: 'Bahar-e-Shariat', velocity_score: 84, source: 'global_trending' },
  { term: 'Subah Sham Azkar', velocity_score: 82, source: 'global_trending' },
];

export async function fetchTrendingSearchTopics(): Promise<{
  top_searches: Array<{ term: string; velocity_score: number; source: string }>;
  recommended_for_you: Array<{ track_id: string; term: string; reason: string }>;
}> {
  try {
    const actorId = await recommendationSdk.getActorId();
    const res = await fetch(`/api/search/trending?actor_id=${encodeURIComponent(actorId)}`);
    if (!res.ok) {
      return { top_searches: FALLBACK_TRENDING_SEARCHES, recommended_for_you: [] };
    }
    const data = await res.json().catch(() => null);
    const topSearches =
      Array.isArray(data?.top_searches) && data.top_searches.length > 0
        ? data.top_searches
        : FALLBACK_TRENDING_SEARCHES;
    const recommendedForYou = Array.isArray(data?.recommended_for_you)
      ? data.recommended_for_you
      : [];
    return {
      top_searches: topSearches,
      recommended_for_you: recommendedForYou,
    };
  } catch {
    return { top_searches: FALLBACK_TRENDING_SEARCHES, recommended_for_you: [] };
  }
}

export async function fetchTrackHeatmap(trackId: string): Promise<number[]> {
  const res = await fetch(`/api/tracks/${encodeURIComponent(trackId)}/heatmap`);
  if (!res.ok) return [];
  const data = await res.json().catch(() => null);
  return Array.isArray(data?.heatmap) ? data.heatmap : [];
}
