import { Platform } from 'react-native';
import { Track } from '../types/catalog';

export interface SyncedWord {
  start: number;
  end: number;
  word: string;
}

export interface SyncedLyricLine {
  ayahNumber?: number;
  start: number;
  end: number;
  text: string;
  translation?: string;
  translationEn?: string;
  words?: SyncedWord[];
}

export interface LyricsPayload {
  source: 'quran_api' | 'lrclib' | 'r2_whisper';
  status?: 'ready' | 'generating' | 'unavailable';
  is_rtl: boolean;
  surahNumber?: number;
  lines: SyncedLyricLine[];
}

const IDB_NAME = 'lawaih_lyrics_cache_v1';
const IDB_STORE = 'tracks';
const MEMORY_CACHE = new Map<string, LyricsPayload>();

function openLyricsDb(): Promise<IDBDatabase | null> {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !('indexedDB' in window)) {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE, { keyPath: 'trackId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readFromIdb(trackId: string): Promise<LyricsPayload | null> {
  const db = await openLyricsDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(trackId);
      req.onsuccess = () => {
        const row = req.result;
        if (row && row.payload && Array.isArray(row.payload.lines) && row.payload.lines.length > 0) {
          // 30-day TTL check
          if (Date.now() - (row.savedAt || 0) < 30 * 24 * 60 * 60 * 1000) {
            resolve(row.payload as LyricsPayload);
            return;
          }
        }
        resolve(null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function writeToIdb(trackId: string, payload: LyricsPayload): Promise<void> {
  if (!payload || !Array.isArray(payload.lines) || payload.lines.length === 0) return;
  const db = await openLyricsDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put({
        trackId,
        payload,
        savedAt: Date.now(),
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

/**
 * Fetches word/line-synced lyrics from `GET /api/lyrics/:trackId` with
 * zero-egress IndexedDB caching (repeat plays use 0 bytes of Supabase/network).
 */
export async function fetchSyncedLyrics(
  track: Track,
  durationSec = 0
): Promise<LyricsPayload> {
  const key = track.id;

  // 1. In-memory cache (0 bytes)
  const mem = MEMORY_CACHE.get(key);
  if (mem && mem.lines.length > 0) {
    return mem;
  }

  // 2. IndexedDB persistent browser cache (0 bytes Supabase egress)
  const idbCached = await readFromIdb(key);
  if (idbCached && idbCached.lines.length > 0) {
    MEMORY_CACHE.set(key, idbCached);
    return idbCached;
  }

  // 3. Edge API (`GET /api/lyrics/:trackId` with 30-day CDN/browser cache)
  const params = new URLSearchParams();
  if (track.title) params.set('title', track.title);
  if (track.reciter?.name) params.set('scholar', track.reciter.name);
  const catHint = track.category?.slug || track.category?.name || '';
  if (catHint) params.set('category', catHint);
  const dur = Math.round(durationSec || track.duration_sec || 0);
  if (dur > 0) params.set('duration', String(dur));
  const audioUrl = track.audio_320k_url || track.audio_64k_url || '';
  if (audioUrl) params.set('audioUrl', audioUrl);

  const apiUrl = `/api/lyrics/${encodeURIComponent(track.id)}?${params.toString()}`;
  const res = await fetch(apiUrl, { headers: { Accept: 'application/json' } });
  const data = (await res.json()) as LyricsPayload;

  if (data && Array.isArray(data.lines) && data.lines.length > 0) {
    const normalized: LyricsPayload = {
      source: data.source || 'quran_api',
      status: 'ready',
      is_rtl: Boolean(data.is_rtl),
      surahNumber: data.surahNumber,
      lines: data.lines,
    };
    MEMORY_CACHE.set(key, normalized);
    writeToIdb(key, normalized).catch(() => {});
    return normalized;
  }

  return {
    source: data?.source || 'r2_whisper',
    status: data?.status === 'generating' ? 'generating' : 'unavailable',
    is_rtl: Boolean(data?.is_rtl),
    lines: [],
  };
}
