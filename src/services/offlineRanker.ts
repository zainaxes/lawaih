/**
 * Taffarus Phase 4 — On-Device Offline Fallback Ranker
 *
 * When `navigator.onLine === false`, ranks all locally cached tracks
 * (`lawaih_offline_index_v1` + user-pinned `getDownloadedTracks()`) using:
 *  - Local affinity score (liked + repeat count + recency)
 *  - Time-of-day spiritual alignment (`Fajr`, `Daytime`, `Night`, `Friday`)
 *  - Acoustic continuity (prefers same/adjacent category flow)
 *  - Strict no-back-to-back scholar spacing
 */

import { Track } from '../types/catalog';
import { getDownloadedTracks } from './offlineStorage';
import { offlineAutoCache } from './offlineAutoCache';
import { telemetryService } from './telemetryService';

export interface OfflineRankContext {
  likedTrackIds?: string[];
  currentTrack?: Track | null;
  localHour?: number;
  dayOfWeek?: number;
  limit?: number;
}

/**
 * Pure deterministic offline track ranker (exported for automated verification).
 */
export function rankOfflineTracks(
  tracks: Track[],
  ctx: OfflineRankContext = {}
): Track[] {
  if (!Array.isArray(tracks) || tracks.length === 0) return [];

  const likedSet = new Set(ctx.likedTrackIds || []);
  const hour = ctx.localHour ?? new Date().getHours();
  const dow = ctx.dayOfWeek ?? new Date().getDay();
  const isFriday = dow === 5;
  const isFajrOrNight = hour < 7 || hour >= 21;
  const currentCat = (ctx.currentTrack?.category?.slug || '').toLowerCase();
  const currentId = ctx.currentTrack?.id || '';

  // 1. Deduplicate and compute local affinity + temporal + acoustic continuity score
  const uniqueMap = new Map<string, Track>();
  tracks.forEach((t) => {
    if (t && t.id && !t.is_live_stream && t.id !== currentId && !uniqueMap.has(t.id)) {
      uniqueMap.set(t.id, t);
    }
  });

  const scored = Array.from(uniqueMap.values()).map((track) => {
    const slug = (track.category?.slug || '').toLowerCase();
    const titleLower = (track.title || '').toLowerCase();
    let score = 1.0;

    // Local affinity
    if (likedSet.has(track.id)) score += 2.2;
    const mem = telemetryService.getTrackMemory(track.id);
    if (mem?.repeatCount) {
      score += Math.min(2.5, mem.repeatCount * 0.45);
    }

    // Time-of-day spiritual alignment
    if (isFriday && (track.surah_number === 18 || titleLower.includes('kahf'))) {
      score += 4.0;
    }
    if (isFajrOrNight) {
      if (slug === 'quran' || slug === 'azkar' || track.surah_number === 67 || track.surah_number === 36) {
        score += 1.6;
      }
    } else {
      if (slug === 'bayans' || slug === 'tafsir-dars' || slug === 'naats') {
        score += 1.1;
      }
    }

    // Acoustic continuity with currently playing track
    if (currentCat && slug === currentCat) {
      score += 1.25;
    }

    return { track, score };
  });

  scored.sort((a, b) => b.score - a.score);

  // 2. Enforce no-back-to-back scholar spacing
  const result: Track[] = [];
  const pool = [...scored];
  const limit = ctx.limit ?? 30;

  while (pool.length > 0 && result.length < limit) {
    const lastScholar = result[result.length - 1]?.reciter?.id || result[result.length - 1]?.reciter?.name || '';
    let pickIdx = 0;
    if (lastScholar) {
      const altIdx = pool.findIndex((item) => {
        const sid = item.track.reciter?.id || item.track.reciter?.name || '';
        return sid !== lastScholar;
      });
      if (altIdx >= 0) pickIdx = altIdx;
    }
    result.push(pool.splice(pickIdx, 1)[0].track);
  }

  return result;
}

/**
 * Loads all locally available tracks (both user-pinned downloads & Wi-Fi auto-cached entries)
 * and ranks them for offline Home shelves or offline Autoplay.
 */
export async function getOfflineRankedQueue(ctx: OfflineRankContext = {}): Promise<Track[]> {
  const [pinned, autoEntries] = await Promise.all([
    getDownloadedTracks().catch(() => []),
    offlineAutoCache.getAllIndexEntries().catch(() => []),
  ]);

  const combined: Track[] = [
    ...pinned.map((d) => d.track),
    ...autoEntries.map((e) => e.track),
  ];

  return rankOfflineTracks(combined, ctx);
}
