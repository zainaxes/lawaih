import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Track } from '../types/catalog';
import { createEventUuid, offlineEventSync } from './offlineEventSync';

export type TelemetryEventType =
  | 'play_start'
  | 'heartbeat_30s'
  | 'complete'
  | 'skip_early'
  | 'save'
  | 'unsave'
  | 'playlist_add'
  | 'share'
  | 'clip_replay'
  | 'mood_tap'
  | 'not_interested'
  | 'rewind_10s'
  | 'mushaf_dwell'
  | 'volume_up'
  | 'volume_down'
  | 'background_survival'
  | 'search_click';

export interface TelemetryEventPayload {
  event_type: TelemetryEventType;
  item_id?: string | null;
  item_type?: 'track' | 'book' | 'article' | 'clip' | 'radio' | 'quran' | 'lecture' | 'naat';
  duration_listened_sec?: number;
  completion_ratio?: number;
  playback_rate?: number;
  volume_level?: number;
  volume_delta?: number;
  rewind_timestamp_sec?: number;
  mushaf_dwell_sec?: number;
  is_muted?: boolean;
  is_background?: boolean;
  is_taste_isolated?: boolean;
  local_hour?: number;
  day_of_week?: number;
  source_surface?: string;
  session_id?: string;
  metadata?: Record<string, unknown>;
  created_at?: string;
  event_uuid?: string;
}

export interface LocalTrackMemoryEntry {
  repeatCount: number;
  lastPlayedAt: number;
}

export interface ImpressionPayload {
  item_id: string;
  surface: 'home_shelf' | 'autoplay_queue' | 'reflection_clip' | 'search';
  shelf_id?: string;
  position?: number;
  logging_propensity?: number;
  is_exploration?: boolean;
  was_clicked?: boolean;
  session_id?: string;
}

const USER_ID_STORAGE_KEY = 'lawaih_rec_user_id_v1';
const SKIP_GUARD_STORAGE_KEY = 'lawaih_skip_guard_v1';
const IMPRESSION_FATIGUE_KEY = 'lawaih_impression_fatigue_v1';
const TRACK_MEMORY_STORAGE_KEY = 'lawaih_track_memory_v2';
const FLUSH_INTERVAL_MS = 15000;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function getApiBase(): string {
  return Platform.OS === 'web' ? '' : 'https://lawaih.zainaxes.com';
}

function generateUuidV4(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

class TelemetryService {
  private userId: string | null = null;
  private sessionId = `sess_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  private eventQueue: TelemetryEventPayload[] = [];
  private impressionQueue: ImpressionPayload[] = [];
  private flushTimer: ReturnType<typeof setInterval> | null = null;
  private isFlushing = false;
  private skipGuardRemaining = 0;
  private rapidSkipTimestamps: number[] = [];
  private exitRescueActive = false;
  private sessionMood: string | null = null;
  private tasteIsolatedSession = false;
  private recentSessionTrackIds: string[] = [];
  private clipBoostedTrackIds: string[] = [];
  private ignoredImpressions: Record<string, { count: number; clicked: boolean }> = {};
  private trackMemory: Record<string, LocalTrackMemoryEntry> = {};
  private seenImpressionKeys = new Set<string>();
  private initialized = false;

  constructor() {
    this.bootstrap();
  }

  private bootstrap() {
    if (this.initialized) return;
    this.initialized = true;

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const storedId = window.localStorage.getItem(USER_ID_STORAGE_KEY);
        if (storedId && UUID_RE.test(storedId)) {
          this.userId = storedId;
        } else {
          this.userId = generateUuidV4();
          window.localStorage.setItem(USER_ID_STORAGE_KEY, this.userId);
        }

        const storedGuard = Number(window.localStorage.getItem(SKIP_GUARD_STORAGE_KEY) || '0');
        if (Number.isFinite(storedGuard) && storedGuard > 0) {
          this.skipGuardRemaining = Math.min(3, Math.floor(storedGuard));
        }

        const rawFatigue = window.localStorage.getItem(IMPRESSION_FATIGUE_KEY);
        if (rawFatigue) {
          const parsed = JSON.parse(rawFatigue);
          if (parsed && typeof parsed === 'object') {
            this.ignoredImpressions = parsed;
          }
        }

        const rawMem = window.localStorage.getItem(TRACK_MEMORY_STORAGE_KEY);
        if (rawMem) {
          const parsedMem = JSON.parse(rawMem);
          if (parsedMem && typeof parsedMem === 'object') {
            this.trackMemory = parsedMem;
          }
        }
      } catch {
        this.userId = generateUuidV4();
      }

      const handleUnload = () => {
        this.flush(true);
      };
      const handleVis = () => {
        if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
          this.flush(true);
        }
      };
      window.addEventListener('pagehide', handleUnload);
      if (typeof document !== 'undefined') {
        document.addEventListener('visibilitychange', handleVis);
      }
      offlineEventSync.init(() => this.getUserId());
    } else {
      this.userId = generateUuidV4();
      AsyncStorage.getItem(USER_ID_STORAGE_KEY)
        .then((stored) => {
          if (stored && UUID_RE.test(stored)) {
            this.userId = stored;
          } else if (this.userId) {
            AsyncStorage.setItem(USER_ID_STORAGE_KEY, this.userId).catch(() => {});
          }
        })
        .catch(() => {});
    }

    this.flushTimer = setInterval(() => {
      this.flush(false);
    }, FLUSH_INTERVAL_MS);
  }

  public getUserId(): string {
    if (!this.userId || !UUID_RE.test(this.userId)) {
      this.userId = generateUuidV4();
    }
    return this.userId;
  }

  public getSessionId(): string {
    return this.sessionId;
  }

  public getSkipGuardRemaining(): number {
    return this.skipGuardRemaining;
  }

  public setSkipGuardRemaining(count: number) {
    this.skipGuardRemaining = Math.max(0, Math.min(3, Math.floor(count)));
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(SKIP_GUARD_STORAGE_KEY, String(this.skipGuardRemaining));
      } catch {
        // ignore
      }
    }
  }

  public getActiveMood(): string | null {
    return this.sessionMood;
  }

  public setActiveMood(mood: string | null) {
    this.sessionMood = mood && mood !== 'all' ? mood : null;
    this.tasteIsolatedSession = this.sessionMood === 'sleep';
  }

  public isTasteIsolated(): boolean {
    return this.tasteIsolatedSession || this.sessionMood === 'sleep';
  }

  public setTasteIsolated(isolated: boolean) {
    this.tasteIsolatedSession = isolated;
  }

  public isExitRescueActive(): boolean {
    return this.exitRescueActive;
  }

  public clearExitRescue() {
    this.exitRescueActive = false;
    this.rapidSkipTimestamps = [];
  }

  public getTrackMemory(itemId: string): LocalTrackMemoryEntry | null {
    return this.trackMemory[itemId] || null;
  }

  private recordTrackMemory(itemId: string) {
    if (!itemId) return;
    const prev = this.trackMemory[itemId];
    this.trackMemory[itemId] = {
      repeatCount: (prev?.repeatCount || 0) + 1,
      lastPlayedAt: Date.now(),
    };
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const entries = Object.entries(this.trackMemory).slice(-200);
        window.localStorage.setItem(
          TRACK_MEMORY_STORAGE_KEY,
          JSON.stringify(Object.fromEntries(entries))
        );
      } catch {
        // ignore
      }
    }
  }

  public getRecentSessionTrackIds(): string[] {
    return this.recentSessionTrackIds;
  }

  public getClipBoostedTrackIds(): string[] {
    return this.clipBoostedTrackIds;
  }

  public getIgnoredImpressionCount(itemId: string): number {
    const rec = this.ignoredImpressions[itemId];
    if (!rec || rec.clicked) return 0;
    return rec.count || 0;
  }

  private persistFatigue() {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const entries = Object.entries(this.ignoredImpressions).slice(-120);
        window.localStorage.setItem(
          IMPRESSION_FATIGUE_KEY,
          JSON.stringify(Object.fromEntries(entries))
        );
      } catch {
        // ignore
      }
    }
  }

  public trackEvent(event: TelemetryEventPayload, flushImmediately = false) {
    const now = new Date();
    const enriched: TelemetryEventPayload = {
      ...event,
      item_type: event.item_type || 'track',
      local_hour: event.local_hour ?? now.getHours(),
      day_of_week: event.day_of_week ?? now.getDay(),
      session_id: event.session_id || this.sessionId,
      created_at: event.created_at || now.toISOString(),
      event_uuid: event.event_uuid || createEventUuid(),
    };

    // Update local reactive signals immediately (0ms latency)
    if (enriched.item_id) {
      if (
        enriched.event_type === 'play_start' ||
        enriched.event_type === 'heartbeat_30s' ||
        enriched.event_type === 'complete'
      ) {
        this.recentSessionTrackIds = [
          enriched.item_id,
          ...this.recentSessionTrackIds.filter((id) => id !== enriched.item_id),
        ].slice(0, 30);
        if (this.ignoredImpressions[enriched.item_id]) {
          this.ignoredImpressions[enriched.item_id].clicked = true;
          this.persistFatigue();
        }
      }

      if (enriched.event_type === 'clip_replay') {
        this.clipBoostedTrackIds = [
          enriched.item_id,
          ...this.clipBoostedTrackIds.filter((id) => id !== enriched.item_id),
        ].slice(0, 20);
      }
    }

    if (enriched.event_type === 'complete' && enriched.item_id) {
      this.recordTrackMemory(enriched.item_id);
    }

    if (enriched.event_type === 'skip_early' || enriched.event_type === 'not_interested') {
      // Dynamic Skip Guard: immediately lock next 3 Autoplay slots to comfort tracks
      this.setSkipGuardRemaining(3);
      // Exit-Rescue detector: 2 rapid skips (<20s) within 90 seconds
      if ((enriched.duration_listened_sec ?? 0) < 20 || enriched.event_type === 'not_interested') {
        const nowMs = Date.now();
        this.rapidSkipTimestamps = [
          ...this.rapidSkipTimestamps.filter((ts) => nowMs - ts <= 90_000),
          nowMs,
        ];
        if (this.rapidSkipTimestamps.length >= 2) {
          this.exitRescueActive = true;
        }
      }
    } else if (
      (enriched.event_type === 'heartbeat_30s' || enriched.event_type === 'complete') &&
      (this.skipGuardRemaining > 0 || this.exitRescueActive)
    ) {
      this.setSkipGuardRemaining(this.skipGuardRemaining - 1);
      if (this.exitRescueActive) {
        this.clearExitRescue();
      }
    }

    this.eventQueue.push(enriched);
    if (this.eventQueue.length > 60) {
      this.eventQueue = this.eventQueue.slice(-60);
    }

    const immediateTypes: TelemetryEventType[] = [
      'skip_early',
      'not_interested',
      'complete',
      'save',
      'playlist_add',
      'clip_replay',
      'mood_tap',
      'rewind_10s',
      'share',
    ];
    if (flushImmediately || immediateTypes.includes(enriched.event_type) || this.eventQueue.length >= 12) {
      this.flush(false);
    }
  }

  public trackImpression(impression: ImpressionPayload) {
    if (!impression.item_id) return;
    const dedupeKey = `${impression.surface}:${impression.shelf_id || ''}:${impression.item_id}`;
    if (this.seenImpressionKeys.has(dedupeKey) && !impression.was_clicked) return;
    this.seenImpressionKeys.add(dedupeKey);

    if (!impression.was_clicked) {
      const prev = this.ignoredImpressions[impression.item_id] || { count: 0, clicked: false };
      this.ignoredImpressions[impression.item_id] = {
        count: prev.count + 1,
        clicked: prev.clicked,
      };
      this.persistFatigue();
    } else if (this.ignoredImpressions[impression.item_id]) {
      this.ignoredImpressions[impression.item_id].clicked = true;
      this.persistFatigue();
    }

    this.impressionQueue.push({
      ...impression,
      session_id: impression.session_id || this.sessionId,
      logging_propensity: impression.logging_propensity ?? 1.0,
      is_exploration: Boolean(impression.is_exploration),
      was_clicked: Boolean(impression.was_clicked),
    });

    if (this.impressionQueue.length > 80) {
      this.impressionQueue = this.impressionQueue.slice(-80);
    }
  }

  public flush(useBeacon = false) {
    if (this.eventQueue.length === 0 && this.impressionQueue.length === 0) return;
    if (this.isFlushing && !useBeacon) return;

    const eventsToSend = this.eventQueue.splice(0, 40).map((ev) => ({
      item_id: ev.item_id,
      item_type:
        ev.item_type === 'track' || !ev.item_type
          ? 'lecture'
          : ev.item_type === 'clip'
          ? 'lecture'
          : ev.item_type,
      event_type: ev.event_type === 'unsave' ? 'skip_early' : ev.event_type,
      listen_sec: Math.round(ev.duration_listened_sec ?? 0),
      duration_sec: Math.round(
        ev.completion_ratio && ev.completion_ratio > 0 && ev.duration_listened_sec
          ? ev.duration_listened_sec / ev.completion_ratio
          : 0
      ),
      volume_level: ev.is_muted ? 0 : ev.volume_level ?? 1.0,
      volume_delta: ev.volume_delta ?? 0,
      rewind_timestamp_sec: ev.rewind_timestamp_sec ?? null,
      mushaf_dwell_sec: ev.mushaf_dwell_sec ?? 0,
      is_background: Boolean(ev.is_background),
      is_ambient: ev.source_surface === 'sleep' || this.sessionMood === 'sleep',
      is_taste_isolated: Boolean(ev.is_taste_isolated) || this.isTasteIsolated(),
      playlist_title:
        typeof ev.metadata?.playlist_title === 'string'
          ? ev.metadata.playlist_title
          : null,
      local_hour: ev.local_hour,
      day_of_week: ev.day_of_week,
      session_id: ev.session_id || this.sessionId,
      metadata: ev.metadata || {},
      event_uuid: ev.event_uuid || createEventUuid(),
      created_at: ev.created_at || new Date().toISOString(),
    }));

    const impressionsToSend = this.impressionQueue.splice(0, 60).map((imp) => ({
      item_id: imp.item_id,
      item_type: 'lecture',
      surface:
        imp.surface === 'autoplay_queue'
          ? 'autoplay'
          : imp.surface === 'reflection_clip'
          ? 'reflection_clips'
          : imp.surface,
      shelf_id: imp.shelf_id,
      position: imp.position ?? 0,
      logging_propensity: imp.logging_propensity ?? 1.0,
      is_exploration: Boolean(imp.is_exploration),
      clicked: Boolean(imp.was_clicked),
    }));

    const userId = this.getUserId();
    const url = `${getApiBase()}/api/events/batch`;
    const bodyStr = JSON.stringify({
      userId,
      session_id: this.sessionId,
      events: eventsToSend,
      impressions: impressionsToSend,
    });

    const bufferEventsOffline = () => {
      for (const ev of eventsToSend) {
        if (!ev.item_id) continue;
        void offlineEventSync.enqueue({
          event_uuid: ev.event_uuid,
          event_type: ev.event_type,
          item_id: ev.item_id,
          item_type: ev.item_type,
          listen_sec: ev.listen_sec,
          duration_sec: ev.duration_sec,
          rewind_timestamp_sec: ev.rewind_timestamp_sec,
          local_hour: ev.local_hour,
          day_of_week: ev.day_of_week,
          session_id: ev.session_id,
          metadata: ev.metadata,
          created_at: ev.created_at,
        });
      }
    };

    if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false) {
      bufferEventsOffline();
      return;
    }

    if (
      useBeacon &&
      Platform.OS === 'web' &&
      typeof navigator !== 'undefined' &&
      typeof navigator.sendBeacon === 'function'
    ) {
      try {
        const blob = new Blob([bodyStr], { type: 'application/json' });
        navigator.sendBeacon(url, blob);
        return;
      } catch {
        // fall through to fetch
      }
    }

    this.isFlushing = true;
    fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lawaih-User': userId,
      },
      body: bodyStr,
      keepalive: useBeacon,
    })
      .then((res) => {
        if (!res.ok) {
          bufferEventsOffline();
          return null;
        }
        return res.json().catch(() => null);
      })
      .then((data) => {
        if (data && typeof data.skipGuardRemaining === 'number') {
          this.setSkipGuardRemaining(data.skipGuardRemaining);
        }
      })
      .catch(() => {
        // Persist into IndexedDB offline queue for idempotent replay on reconnect
        bufferEventsOffline();
      })
      .finally(() => {
        this.isFlushing = false;
      });
  }
}

export const telemetryService = new TelemetryService();

/**
 * Web IntersectionObserver helper for Home Shelf Impression Fatigue.
 * Logs an impression only if the card remains >= 50% visible for >= 1000ms.
 */
export function observeShelfImpression(
  element: HTMLElement | null,
  track: Track,
  shelfId: string,
  position: number
): () => void {
  if (
    Platform.OS !== 'web' ||
    !element ||
    typeof window === 'undefined' ||
    typeof IntersectionObserver === 'undefined'
  ) {
    return () => {};
  }

  let dwellTimer: ReturnType<typeof setTimeout> | null = null;
  let logged = false;

  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.5 && !logged) {
          if (!dwellTimer) {
            dwellTimer = setTimeout(() => {
              logged = true;
              telemetryService.trackImpression({
                item_id: track.id,
                surface: 'home_shelf',
                shelf_id: shelfId,
                position,
              });
              observer.disconnect();
            }, 1000);
          }
        } else if (dwellTimer) {
          clearTimeout(dwellTimer);
          dwellTimer = null;
        }
      }
    },
    { threshold: [0.5] }
  );

  observer.observe(element);
  return () => {
    if (dwellTimer) clearTimeout(dwellTimer);
    observer.disconnect();
  };
}
