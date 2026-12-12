/**
 * Taffarus Phase 4 — Smart Wi-Fi Background Auto-Cacher & Safe LRU Eviction
 *
 * Hard Preservation Rules:
 *  - Reuses existing `lawaih_offline_media` (`blob_<trackId>`) IndexedDB store
 *  - Pre-warms `lawaih_lyrics_cache_v3` word-by-word Mushaf alongside Surah Al-Kahf
 *  - Tracks `is_user_pinned` vs. `is_auto_cached` in `lawaih_offline_index_v1`
 *  - Safe LRU eviction ONLY evicts oldest `is_auto_cached` entries; NEVER evicts user-pinned downloads
 */

import { Platform } from 'react-native';
import localforage from 'localforage';
import { Track } from '../types/catalog';
import { adaptiveStreamService } from './adaptiveStreamService';
import { prefetchSyncedLyrics } from './lyricsService';

export type AutoCacheQuotaMB = 500 | 1024 | 2048;

export interface OfflineIndexEntry {
  trackId: string;
  track: Track;
  byteSize: number;
  is_user_pinned: boolean;
  is_auto_cached: boolean;
  reason?: 'jumuah_kahf' | 'continue_listening' | 'daily_mix' | 'user_download';
  cachedAt: number;
  lastAccessedAt: number;
}

const AUTO_CACHE_QUOTA_KEY = 'lawaih_autocache_quota_mb_v1';
const AUTO_CACHE_ENABLED_KEY = 'lawaih_autocache_enabled_v1';

const OFFLINE_INDEX_STORE = localforage.createInstance({
  name: 'lawaih_offline_index_v1',
  storeName: 'entries',
});

// Exact existing store & key convention (`blob_<trackId>`) preserved 100%
const WEB_BLOB_STORE = localforage.createInstance({
  name: 'lawaih_offline_media',
  storeName: 'media_blobs',
});

/**
 * Pure Safe LRU Eviction selector (exported for automated verification).
 * Evicts ONLY `is_auto_cached === true && is_user_pinned === false` entries sorted
 * oldest-first by `lastAccessedAt`, strictly preserving all user-pinned downloads.
 */
export function selectAutoCacheEvictions(
  entries: OfflineIndexEntry[],
  quotaBytes: number,
  incomingBytes = 0
): { evictIds: string[]; remainingBytes: number } {
  let totalBytes = entries.reduce((sum, e) => sum + Math.max(0, e.byteSize || 0), 0) + Math.max(0, incomingBytes);
  if (totalBytes <= quotaBytes) {
    return { evictIds: [], remainingBytes: totalBytes };
  }

  const evictable = entries
    .filter((e) => e.is_auto_cached && !e.is_user_pinned)
    .sort((a, b) => (a.lastAccessedAt || a.cachedAt) - (b.lastAccessedAt || b.cachedAt));

  const evictIds: string[] = [];
  for (const item of evictable) {
    if (totalBytes <= quotaBytes) break;
    evictIds.push(item.trackId);
    totalBytes = Math.max(0, totalBytes - Math.max(0, item.byteSize || 0));
  }

  return { evictIds, remainingBytes: totalBytes };
}

class OfflineAutoCacheService {
  private running = false;

  public getQuotaMB(): AutoCacheQuotaMB {
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      const val = Number(localStorage.getItem(AUTO_CACHE_QUOTA_KEY));
      if (val === 500 || val === 1024 || val === 2048) return val;
    }
    return 500;
  }

  public setQuotaMB(quota: AutoCacheQuotaMB) {
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_CACHE_QUOTA_KEY, String(quota));
    }
  }

  public isEnabled(): boolean {
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      return localStorage.getItem(AUTO_CACHE_ENABLED_KEY) !== 'false';
    }
    return true;
  }

  public setEnabled(enabled: boolean) {
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      localStorage.setItem(AUTO_CACHE_ENABLED_KEY, enabled ? 'true' : 'false');
    }
  }

  public async getAllIndexEntries(): Promise<OfflineIndexEntry[]> {
    if (Platform.OS !== 'web') return [];
    const entries: OfflineIndexEntry[] = [];
    try {
      await OFFLINE_INDEX_STORE.iterate<OfflineIndexEntry, void>((val) => {
        if (val && val.trackId) entries.push(val);
      });
    } catch {
      // ignore IndexedDB errors in private mode
    }
    return entries;
  }

  public async markUserPinned(track: Track, byteSize: number): Promise<void> {
    if (Platform.OS !== 'web') return;
    const now = Date.now();
    await OFFLINE_INDEX_STORE.setItem<OfflineIndexEntry>(track.id, {
      trackId: track.id,
      track,
      byteSize,
      is_user_pinned: true,
      is_auto_cached: false,
      reason: 'user_download',
      cachedAt: now,
      lastAccessedAt: now,
    }).catch(() => {});
  }

  public async touchTrackAccess(trackId: string): Promise<void> {
    if (Platform.OS !== 'web') return;
    try {
      const existing = await OFFLINE_INDEX_STORE.getItem<OfflineIndexEntry>(trackId);
      if (existing) {
        await OFFLINE_INDEX_STORE.setItem(trackId, { ...existing, lastAccessedAt: Date.now() });
      }
    } catch {
      // ignore
    }
  }

  private async cacheSingleTrack(
    track: Track,
    reason: OfflineIndexEntry['reason']
  ): Promise<boolean> {
    if (Platform.OS !== 'web') return false;
    const existingBlob = await WEB_BLOB_STORE.getItem<Blob>(`blob_${track.id}`).catch(() => null);
    if (existingBlob) return true;

    const url = adaptiveStreamService.resolveTrackStreamUrl(track, 'low');
    if (!url) return false;

    try {
      const res = await fetch(url);
      if (!res.ok) return false;
      const blob = await res.blob();
      const byteSize = blob.size || 0;
      if (byteSize <= 1024) return false;

      // Enforce safe LRU quota BEFORE writing new auto-cached blob
      const quotaBytes = this.getQuotaMB() * 1024 * 1024;
      const allEntries = await this.getAllIndexEntries();
      const { evictIds } = selectAutoCacheEvictions(allEntries, quotaBytes, byteSize);
      for (const evId of evictIds) {
        await WEB_BLOB_STORE.removeItem(`blob_${evId}`).catch(() => {});
        await OFFLINE_INDEX_STORE.removeItem(evId).catch(() => {});
      }

      // Preserve exact `blob_<trackId>` storage key
      await WEB_BLOB_STORE.setItem(`blob_${track.id}`, blob);
      const now = Date.now();
      await OFFLINE_INDEX_STORE.setItem<OfflineIndexEntry>(track.id, {
        trackId: track.id,
        track,
        byteSize,
        is_user_pinned: false,
        is_auto_cached: true,
        reason,
        cachedAt: now,
        lastAccessedAt: now,
      });

      // Pre-cache word-by-word Mushaf / verified transcript alongside audio
      try {
        prefetchSyncedLyrics(track);
      } catch {}

      return true;
    } catch {
      return false;
    }
  }

  /**
   * Quietly runs priority Wi-Fi background auto-caching:
   *  1. Thursday night / Friday Jumu'ah Prep -> preferred Qari's Surah Al-Kahf
   *  2. Continue Listening -> next 2 unfinished lecture/audiobook chapters
   *  3. Top Daily Mix / Comfort Anchors (up to 4 per idle cycle to stay gentle)
   */
  public async runWifiBackgroundCycle(params: {
    surahKahfTrack?: Track | null;
    continueListeningTracks?: Track[];
    dailyMixTracks?: Track[];
  }): Promise<number> {
    if (Platform.OS !== 'web' || this.running || !this.isEnabled()) return 0;
    if (typeof navigator === 'undefined' || navigator.onLine === false) return 0;

    const net = adaptiveStreamService.getNetworkMetrics();
    if (!net.isWifi || net.saveData) return 0;

    this.running = true;
    let cachedCount = 0;
    try {
      const queue: Array<{ track: Track; reason: OfflineIndexEntry['reason'] }> = [];
      const seen = new Set<string>();
      const pushUnique = (t: Track | null | undefined, reason: OfflineIndexEntry['reason']) => {
        if (!t || !t.id || t.is_live_stream || seen.has(t.id)) return;
        seen.add(t.id);
        queue.push({ track: t, reason });
      };

      const now = new Date();
      const day = now.getDay(); // 4 = Thursday, 5 = Friday
      const isJumuahWindow = (day === 4 && now.getHours() >= 16) || day === 5;
      if (isJumuahWindow && params.surahKahfTrack) {
        pushUnique(params.surahKahfTrack, 'jumuah_kahf');
      }

      (params.continueListeningTracks || []).slice(0, 3).forEach((t) =>
        pushUnique(t, 'continue_listening')
      );
      (params.dailyMixTracks || []).slice(0, 10).forEach((t) =>
        pushUnique(t, 'daily_mix')
      );

      // Gentle cap of 4 new downloads per background cycle
      for (const item of queue) {
        if (cachedCount >= 4) break;
        if (typeof globalThis.navigator !== 'undefined' && !globalThis.navigator.onLine) break;
        const already = await OFFLINE_INDEX_STORE.getItem<OfflineIndexEntry>(item.track.id).catch(() => null);
        if (already) continue;
        const ok = await this.cacheSingleTrack(item.track, item.reason);
        if (ok) cachedCount += 1;
      }
    } finally {
      this.running = false;
    }
    return cachedCount;
  }
}

export const offlineAutoCache = new OfflineAutoCacheService();
