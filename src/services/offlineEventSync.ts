/**
 * Taffarus Phase 4 — Offline Telemetry Queue & Idempotent Batch Sync
 *
 * Buffers all offline `user_events` (plays, skips, completions, -10s rewinds, saves)
 * in IndexedDB (`lawaih_offline_events_v1`) with client-generated `event_uuid`.
 * On `window.online`, flushes in compressed batches to `POST /api/events/batch`
 * where `ON CONFLICT (event_uuid) DO NOTHING` guarantees zero duplication.
 */

import { Platform } from 'react-native';
import localforage from 'localforage';
import { getApiOrigin } from '../platform/detect';

export interface QueuedOfflineEvent {
  event_uuid: string;
  event_type: string;
  item_id: string;
  item_type?: string;
  listen_sec?: number;
  duration_sec?: number;
  rewind_timestamp_sec?: number | null;
  local_hour?: number;
  day_of_week?: number;
  session_id?: string;
  metadata?: Record<string, unknown>;
  created_at: string;
}

const OFFLINE_EVENTS_STORE = localforage.createInstance({
  name: 'lawaih_offline_events_v1',
  storeName: 'events',
});

const API_BASE = getApiOrigin();

export function createEventUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Pure idempotent deduplicator (exported for automated verification).
 */
export function deduplicateOfflineEvents<T extends { event_uuid?: string }>(events: T[]): T[] {
  const seen = new Set<string>();
  const out: T[] = [];
  for (const ev of events) {
    const id = ev?.event_uuid;
    if (!id) {
      out.push(ev);
      continue;
    }
    if (!seen.has(id)) {
      seen.add(id);
      out.push(ev);
    }
  }
  return out;
}

class OfflineEventSyncService {
  private flushing = false;
  private initialized = false;

  public init(getUserId: () => string) {
    if (this.initialized || Platform.OS !== 'web' || typeof window === 'undefined') return;
    this.initialized = true;
    window.addEventListener('online', () => {
      void this.flushPendingEvents(getUserId());
    });
    if (navigator.onLine) {
      void this.flushPendingEvents(getUserId());
    }
  }

  public async enqueue(ev: Omit<QueuedOfflineEvent, 'event_uuid' | 'created_at'> & { event_uuid?: string; created_at?: string }): Promise<string> {
    const event_uuid = ev.event_uuid || createEventUuid();
    const record: QueuedOfflineEvent = {
      ...ev,
      event_uuid,
      created_at: ev.created_at || new Date().toISOString(),
    };
    if (Platform.OS === 'web') {
      await OFFLINE_EVENTS_STORE.setItem(event_uuid, record).catch(() => {});
    }
    return event_uuid;
  }

  public async getPendingCount(): Promise<number> {
    if (Platform.OS !== 'web') return 0;
    try {
      return await OFFLINE_EVENTS_STORE.length();
    } catch {
      return 0;
    }
  }

  public async flushPendingEvents(userId: string): Promise<{ flushed: number; remaining: number }> {
    if (Platform.OS !== 'web' || this.flushing) return { flushed: 0, remaining: 0 };
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return { flushed: 0, remaining: await this.getPendingCount() };
    }

    this.flushing = true;
    let flushed = 0;
    try {
      const items: QueuedOfflineEvent[] = [];
      await OFFLINE_EVENTS_STORE.iterate<QueuedOfflineEvent, void>((val) => {
        if (val && val.event_uuid) items.push(val);
      });

      const deduped = deduplicateOfflineEvents(items);
      if (deduped.length === 0) return { flushed: 0, remaining: 0 };

      // Flush in batches of 40
      for (let i = 0; i < deduped.length; i += 40) {
        const batch = deduped.slice(i, i + 40);
        const res = await fetch(`${API_BASE}/api/events/batch`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Lawaih-User': userId,
          },
          body: JSON.stringify({
            userId,
            user_id: userId,
            events: batch,
            impressions: [],
          }),
        });
        if (!res.ok) break;
        for (const ev of batch) {
          await OFFLINE_EVENTS_STORE.removeItem(ev.event_uuid).catch(() => {});
        }
        flushed += batch.length;
      }
    } catch {
      // Keep unsent items in IndexedDB for next reconnect
    } finally {
      this.flushing = false;
    }

    return { flushed, remaining: await this.getPendingCount() };
  }
}

export const offlineEventSync = new OfflineEventSyncService();
