import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import localforage from 'localforage';
import {
  CustomPlaylist,
  SalahSettings,
  TasbihState,
  UserBackupPayload,
} from '../types/catalog';
import { getAllBookProgress } from './bookStorage';

const WEB_USER_STORE = localforage.createInstance({
  name: 'lawaih_user_data',
  storeName: 'library_state',
});

const KV_KEYS = {
  liked: 'liked_track_ids',
  playlists: 'custom_playlists',
  resume: 'playback_resume',
  tasbih: 'tasbih_state',
  salah: 'salah_settings',
  history: 'playback_history_ids',
};

let sqlitePromise: Promise<any> | null = null;

import { openLawaihSqlite } from './sqliteAdapter';

async function getUserSqliteDb() {
  if (Platform.OS === 'web') return null;
  if (!sqlitePromise) {
    sqlitePromise = (async () => {
      try {
        const db = await openLawaihSqlite('lawaih_user.db');
        if (!db) return null;
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS user_kv (
            key TEXT PRIMARY KEY NOT NULL,
            value TEXT NOT NULL
          );
        `);
        return db;
      } catch {
        return null;
      }
    })();
  }
  return sqlitePromise;
}

async function kvGet<T>(key: string, fallback: T): Promise<T> {
  try {
    if (Platform.OS === 'web') {
      const val = await WEB_USER_STORE.getItem<T>(key);
      return val ?? fallback;
    }
    const db = await getUserSqliteDb();
    if (db) {
      const row = await db.getFirstAsync(
        'SELECT value FROM user_kv WHERE key = ?',
        [key]
      );
      return row?.value ? (JSON.parse(row.value) as T) : fallback;
    }
    const raw = await AsyncStorage.getItem(`lawaih_${key}`);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

async function kvSet<T>(key: string, value: T): Promise<void> {
  try {
    if (Platform.OS === 'web') {
      await WEB_USER_STORE.setItem(key, value);
      return;
    }
    const db = await getUserSqliteDb();
    if (db) {
      await db.runAsync(
        'INSERT OR REPLACE INTO user_kv (key, value) VALUES (?, ?)',
        [key, JSON.stringify(value)]
      );
      return;
    }
    await AsyncStorage.setItem(`lawaih_${key}`, JSON.stringify(value));
  } catch {
    // ignore storage errors
  }
}

export async function getLikedTrackIds(): Promise<string[]> {
  return kvGet<string[]>(KV_KEYS.liked, []);
}

export async function saveLikedTrackIds(ids: string[]): Promise<void> {
  await kvSet(KV_KEYS.liked, ids);
}

export async function getCustomPlaylists(): Promise<CustomPlaylist[]> {
  return kvGet<CustomPlaylist[]>(KV_KEYS.playlists, []);
}

export async function saveCustomPlaylists(
  playlists: CustomPlaylist[]
): Promise<void> {
  await kvSet(KV_KEYS.playlists, playlists);
}

export interface ResumeState {
  trackId: string | null;
  positionMillis: number;
  queueTrackIds: string[];
}

export async function getPlaybackResumeState(): Promise<ResumeState> {
  return kvGet<ResumeState>(KV_KEYS.resume, {
    trackId: null,
    positionMillis: 0,
    queueTrackIds: [],
  });
}

export async function savePlaybackResumeState(state: ResumeState): Promise<void> {
  await kvSet(KV_KEYS.resume, state);
}

export async function getTasbihState(): Promise<TasbihState> {
  const today = new Date().toISOString().slice(0, 10);
  const saved = await kvGet<TasbihState>(KV_KEYS.tasbih, {
    zikr: 'Durood-e-Ibrahim',
    count: 0,
    target: 100,
    dailyTotal: 0,
    dailyDate: today,
  });
  if (saved.dailyDate !== today) {
    return { ...saved, dailyTotal: 0, dailyDate: today };
  }
  return saved;
}

export async function saveTasbihState(state: TasbihState): Promise<void> {
  await kvSet(KV_KEYS.tasbih, state);
}

export async function getSalahSettings(): Promise<SalahSettings> {
  return kvGet<SalahSettings>(KV_KEYS.salah, {
    madhab: 'hanafi',
    autoPauseOnAdhan: false,
    hijriOffsetDays: 0,
  });
}

export async function saveSalahSettings(settings: SalahSettings): Promise<void> {
  await kvSet(KV_KEYS.salah, settings);
}

export async function getPlaybackHistory(): Promise<string[]> {
  return kvGet<string[]>(KV_KEYS.history, []);
}

export async function recordTrackPlayed(trackId: string): Promise<void> {
  const hist = await getPlaybackHistory();
  const next = [trackId, ...hist.filter((id) => id !== trackId)].slice(0, 40);
  await kvSet(KV_KEYS.history, next);
}

export async function exportLibraryBackup(): Promise<UserBackupPayload> {
  const [likedTrackIds, playlists, resume, bookProgress, tasbih] =
    await Promise.all([
      getLikedTrackIds(),
      getCustomPlaylists(),
      getPlaybackResumeState(),
      getAllBookProgress(),
      getTasbihState(),
    ]);

  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    likedTrackIds,
    playlists,
    queueTrackIds: resume.queueTrackIds || [],
    resumeTrackId: resume.trackId,
    resumePositionMillis: resume.positionMillis || 0,
    bookProgress,
    tasbih,
  };
}

export async function importLibraryBackup(
  jsonString: string
): Promise<UserBackupPayload> {
  const parsed = JSON.parse(jsonString) as Partial<UserBackupPayload>;
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid Taffarus backup JSON.');
  }

  const likedTrackIds = Array.isArray(parsed.likedTrackIds)
    ? parsed.likedTrackIds.filter((x): x is string => typeof x === 'string')
    : [];

  const playlists: CustomPlaylist[] = Array.isArray(parsed.playlists)
    ? parsed.playlists
        .filter((p) => p && typeof p.id === 'string' && typeof p.name === 'string')
        .map((p) => ({
          id: p.id,
          name: p.name,
          trackIds: Array.isArray(p.trackIds) ? p.trackIds : [],
          createdAt: Number(p.createdAt) || Date.now(),
        }))
    : [];

  const queueTrackIds = Array.isArray(parsed.queueTrackIds)
    ? parsed.queueTrackIds.filter((x): x is string => typeof x === 'string')
    : [];

  await Promise.all([
    saveLikedTrackIds(likedTrackIds),
    saveCustomPlaylists(playlists),
    savePlaybackResumeState({
      trackId: parsed.resumeTrackId || null,
      positionMillis: Number(parsed.resumePositionMillis) || 0,
      queueTrackIds,
    }),
  ]);

  if (parsed.tasbih) {
    await saveTasbihState(parsed.tasbih);
  }

  return {
    version: 2,
    exportedAt: parsed.exportedAt || new Date().toISOString(),
    likedTrackIds,
    playlists,
    queueTrackIds,
    resumeTrackId: parsed.resumeTrackId || null,
    resumePositionMillis: Number(parsed.resumePositionMillis) || 0,
    bookProgress: parsed.bookProgress,
    tasbih: parsed.tasbih,
  };
}
