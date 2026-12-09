import { Platform } from 'react-native';
import type { Track } from '../types/catalog';

const USER_ID_KEY = 'lawaih_anon_user_id_v1';
const MEMORY_KEY = 'lawaih_track_memory_v1';
const MOOD_KEY = 'lawaih_active_mood_v1';

export interface TrackMemoryEntry {
  repeatCount: number;
  lastPlayedAt: number;
  totalListenedSec?: number;
}

export interface TelemetryEventInput {
  event_type: string;
  item_id?: string | null;
  item_type?: string;
  duration_listened_sec?: number;
  total_duration_sec?: number;
  completion_ratio?: number;
  rewind_timestamp_sec?: number;
  playback_rate?: number;
  volume_level?: number;
  is_background?: boolean;
  source_surface?: string;
  shelf_id?: string;
  position?: number;
  metadata?: Record<string, any>;
  [key: string]: any;
}

export interface ImpressionPayload {
  item_id: string;
  surface?: string;
  shelf_id?: string;
  position?: number;
  was_clicked?: boolean;
}

function safeStorageGet(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // ignore
  }
  return null;
}

function safeStorageSet(key: string, val: string): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, val);
    }
  } catch {
    // ignore
  }
}

function generateAnonId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `lw_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

class TelemetryService {
  private userId: string | null = null;
  private activeMood: string = 'all';
  private trackMemory: Record<string, TrackMemoryEntry> = {};
  private ignoredImpressions = new Map<string, number>();
  private recentSessionTrackIds: string[] = [];
  private clipBoostedTrackIds = new Set<string>();
  private consecutiveSkips = 0;
  private skipGuardRemaining = 0;
  private memoryLoaded = false;

  private ensureLoaded(): void {
    if (this.memoryLoaded) return;
    this.memoryLoaded = true;
    const savedMood = safeStorageGet(MOOD_KEY);
    if (savedMood) this.activeMood = savedMood;
    const savedMem = safeStorageGet(MEMORY_KEY);
    if (savedMem) {
      try {
        const parsed = JSON.parse(savedMem);
        if (parsed && typeof parsed === 'object') {
          this.trackMemory = parsed;
        }
      } catch {
        // ignore
      }
    }
  }

  private persistMemory(): void {
    const keys = Object.keys(this.trackMemory);
    if (keys.length > 500) {
      keys
        .sort((a, b) => (this.trackMemory[a]?.lastPlayedAt || 0) - (this.trackMemory[b]?.lastPlayedAt || 0))
        .slice(0, keys.length - 500)
        .forEach((k) => {
          delete this.trackMemory[k];
        });
    }
    safeStorageSet(MEMORY_KEY, JSON.stringify(this.trackMemory));
  }

  public getUserId(): string {
    if (this.userId) return this.userId;
    const stored = safeStorageGet(USER_ID_KEY);
    if (stored) {
      this.userId = stored;
      return stored;
    }
    const created = generateAnonId();
    this.userId = created;
    safeStorageSet(USER_ID_KEY, created);
    return created;
  }

  public getActiveMood(): string {
    this.ensureLoaded();
    return this.activeMood || 'all';
  }

  public setActiveMood(mood: string): void {
    this.ensureLoaded();
    this.activeMood = mood || 'all';
    safeStorageSet(MOOD_KEY, this.activeMood);
  }

  public getTrackMemory(trackId: string): TrackMemoryEntry | null {
    this.ensureLoaded();
    if (!trackId) return null;
    return this.trackMemory[trackId] || null;
  }

  public getIgnoredImpressionCount(trackId: string): number {
    if (!trackId) return 0;
    return this.ignoredImpressions.get(trackId) || 0;
  }

  public getRecentSessionTrackIds(): string[] {
    return [...this.recentSessionTrackIds];
  }

  public getClipBoostedTrackIds(): string[] {
    return Array.from(this.clipBoostedTrackIds);
  }

  public getSkipGuardRemaining(): number {
    return this.skipGuardRemaining;
  }

  public isExitRescueActive(): boolean {
    return this.consecutiveSkips >= 3;
  }

  public trackImpression(
    trackIdOrPayload: string | ImpressionPayload,
    shelfId?: string,
    position?: number
  ): void {
    const trackId =
      typeof trackIdOrPayload === 'string'
        ? trackIdOrPayload
        : trackIdOrPayload?.item_id;
    const wasClicked =
      typeof trackIdOrPayload === 'object' ? Boolean(trackIdOrPayload?.was_clicked) : false;
    if (!trackId) return;
    if (wasClicked) {
      this.ignoredImpressions.delete(trackId);
      return;
    }
    const prev = this.ignoredImpressions.get(trackId) || 0;
    this.ignoredImpressions.set(trackId, Math.min(20, prev + 1));
    void shelfId;
    void position;
  }

  public trackEvent(
    event: TelemetryEventInput,
    _flushImmediately?: boolean
  ): void {
    this.ensureLoaded();
    if (!event || !event.event_type) return;
    const itemId = event.item_id || '';
    const type = event.event_type;

    if (itemId) {
      if (type === 'play_start' || type === 'play_complete' || type === 'heartbeat_30s') {
        this.ignoredImpressions.delete(itemId);
        if (!this.recentSessionTrackIds.includes(itemId)) {
          this.recentSessionTrackIds = [itemId, ...this.recentSessionTrackIds].slice(0, 60);
        }
        const current = this.trackMemory[itemId] || { repeatCount: 0, lastPlayedAt: 0, totalListenedSec: 0 };
        if (type === 'play_start') {
          current.repeatCount += 1;
          current.lastPlayedAt = Date.now();
        }
        if (typeof event.duration_listened_sec === 'number' && event.duration_listened_sec > 0) {
          current.totalListenedSec = (current.totalListenedSec || 0) + event.duration_listened_sec;
        }
        this.trackMemory[itemId] = current;
        this.persistMemory();
      }

      if (type === 'clip_like' || type === 'clip_full_listen' || type === 'clip_open_full' || type === 'lamhat_play') {
        this.clipBoostedTrackIds.add(itemId);
      }
    }

    if (type === 'skip_early' || type === 'skip_fast') {
      this.consecutiveSkips += 1;
      if (this.consecutiveSkips >= 2) {
        this.skipGuardRemaining = Math.max(this.skipGuardRemaining, 3);
      }
    } else if (type === 'play_complete' || type === 'heartbeat_30s' || type === 'like') {
      this.consecutiveSkips = 0;
      if (this.skipGuardRemaining > 0) {
        this.skipGuardRemaining -= 1;
      }
    }
  }
}

export const telemetryService = new TelemetryService();

export function observeShelfImpression(
  element: HTMLElement | null,
  track: Track | null | undefined,
  shelfId: string,
  position: number
): () => void {
  if (
    Platform.OS !== 'web' ||
    !element ||
    !track?.id ||
    typeof IntersectionObserver === 'undefined'
  ) {
    return () => {};
  }

  let fired = false;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const observer = new IntersectionObserver(
    (entries) => {
      const entry = entries[0];
      if (!entry) return;
      if (entry.isIntersecting && !fired) {
        timer = setTimeout(() => {
          if (!fired) {
            fired = true;
            telemetryService.trackImpression(track.id, shelfId, position);
            observer.disconnect();
          }
        }, 700);
      } else if (!entry.isIntersecting && timer) {
        clearTimeout(timer);
        timer = null;
      }
    },
    { threshold: 0.6 }
  );

  observer.observe(element);

  return () => {
    if (timer) clearTimeout(timer);
    observer.disconnect();
  };
}
