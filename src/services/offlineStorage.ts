import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import * as FileSystem from 'expo-file-system';
import localforage from 'localforage';
import { DownloadQuality, OfflineTrackRecord, Track } from '../types/catalog';
import { cleanTrackTitle } from './artworkResolver';
import { isCapacitorNative, isTauriDesktop } from '../platform/detect';
import {
  removeOfflineMedia,
  resolveOfflineMediaUri,
  saveOfflineMedia,
} from '../platform/storageAdapter';

const INDEX_KEY = 'lawaih_offline_tracks_v1';
const WEB_BLOB_STORE = localforage.createInstance({
  name: 'lawaih_offline_media',
  storeName: 'media_blobs',
});

const webObjectUrlCache = new Map<string, string>();
let sqliteDbPromise: Promise<any> | null = null;

import { openLawaihSqlite } from './sqliteAdapter';

async function getSqliteDb() {
  if (Platform.OS === 'web') return null;
  if (!sqliteDbPromise) {
    sqliteDbPromise = (async () => {
      try {
        const db = await openLawaihSqlite('lawaih_offline.db');
        if (!db) return null;
        await db.execAsync(`
          CREATE TABLE IF NOT EXISTS offline_tracks (
            track_id TEXT PRIMARY KEY NOT NULL,
            quality TEXT NOT NULL,
            local_uri TEXT NOT NULL,
            is_video INTEGER NOT NULL DEFAULT 0,
            file_size_bytes INTEGER NOT NULL DEFAULT 0,
            downloaded_at INTEGER NOT NULL,
            track_json TEXT NOT NULL
          );
        `);
        return db;
      } catch {
        return null;
      }
    })();
  }
  return sqliteDbPromise;
}

export function getQualityUrl(track: Track, quality: DownloadQuality): string | null {
  switch (quality) {
    case 'audio_64k':
      return track.audio_64k_url || track.audio_320k_url || null;
    case 'audio_320k':
      return track.audio_320k_url || track.audio_64k_url || null;
    case 'video_480p':
      return track.video_480p_url || track.video_720p_url || null;
    case 'video_720p':
      return track.video_720p_url || track.video_480p_url || null;
    default:
      return null;
  }
}

export function getAvailableQualities(track: Track): Array<{
  quality: DownloadQuality;
  label: string;
  subtitle: string;
  isVideo: boolean;
}> {
  const options: Array<{
    quality: DownloadQuality;
    label: string;
    subtitle: string;
    isVideo: boolean;
  }> = [];

  if (track.audio_64k_url || track.audio_320k_url) {
    options.push({
      quality: 'audio_64k',
      label: 'Audio — Data Saver',
      subtitle: '64 kbps MP3 · Compact size',
      isVideo: false,
    });
    options.push({
      quality: 'audio_320k',
      label: 'Audio — High Quality',
      subtitle: '320 kbps MP3 · Crystal clear',
      isVideo: false,
    });
  }

  if (track.video_480p_url) {
    options.push({
      quality: 'video_480p',
      label: 'Video — Standard',
      subtitle: '480p MP4 · Balanced offline video',
      isVideo: true,
    });
  }

  if (track.video_720p_url) {
    options.push({
      quality: 'video_720p',
      label: 'Video — HD',
      subtitle: '720p MP4 · High definition',
      isVideo: true,
    });
  }

  return options;
}

export async function getDownloadedTracks(): Promise<OfflineTrackRecord[]> {
  if (Platform.OS !== 'web') {
    const db = await getSqliteDb();
    if (db) {
      const rows = await db.getAllAsync(
        'SELECT * FROM offline_tracks ORDER BY downloaded_at DESC'
      );
      return rows.map((r: any) => {
        const parsedTrack = JSON.parse(r.track_json) as Track;
        return {
          trackId: r.track_id,
          quality: r.quality as DownloadQuality,
          localUri: r.local_uri,
          isVideo: Boolean(r.is_video),
          fileSizeBytes: Number(r.file_size_bytes) || 0,
          downloadedAt: Number(r.downloaded_at),
          track: {
            ...parsedTrack,
            title: cleanTrackTitle(parsedTrack.title, 'Untitled Recitation'),
          },
        };
      });
    }
  }

  try {
    const raw = await AsyncStorage.getItem(INDEX_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as OfflineTrackRecord[];
    return list
      .map((item) => ({
        ...item,
        track: item.track
          ? {
              ...item.track,
              title: cleanTrackTitle(item.track.title, 'Untitled Recitation'),
            }
          : item.track,
      }))
      .sort((a, b) => b.downloadedAt - a.downloadedAt);
  } catch {
    return [];
  }
}

export async function getOfflineTrack(
  trackId: string
): Promise<OfflineTrackRecord | null> {
  const all = await getDownloadedTracks();
  const found = all.find((item) => item.trackId === trackId);
  if (!found) return null;

  if (Platform.OS === 'web') {
    if (isCapacitorNative() || isTauriDesktop()) {
      const nativeUri = await resolveOfflineMediaUri(
        trackId,
        found.isVideo ? 'mp4' : 'mp3'
      );
      if (nativeUri) {
        return { ...found, localUri: nativeUri };
      }
      return null;
    }
    const cachedUrl = webObjectUrlCache.get(trackId);
    if (cachedUrl) {
      return { ...found, localUri: cachedUrl };
    }
    const blob = await WEB_BLOB_STORE.getItem<Blob>(`blob_${trackId}`);
    if (!blob) return null;
    const objUrl = URL.createObjectURL(blob);
    webObjectUrlCache.set(trackId, objUrl);
    return { ...found, localUri: objUrl };
  }

  return found;
}

async function saveOfflineRecord(record: OfflineTrackRecord): Promise<void> {
  if (Platform.OS !== 'web') {
    const db = await getSqliteDb();
    if (db) {
      await db.runAsync(
        `INSERT OR REPLACE INTO offline_tracks
         (track_id, quality, local_uri, is_video, file_size_bytes, downloaded_at, track_json)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          record.trackId,
          record.quality,
          record.localUri,
          record.isVideo ? 1 : 0,
          record.fileSizeBytes,
          record.downloadedAt,
          JSON.stringify(record.track),
        ]
      );
      return;
    }
  }

  const current = await getDownloadedTracks();
  const filtered = current.filter((item) => item.trackId !== record.trackId);
  filtered.unshift(record);
  await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(filtered));
}

async function fetchWithMediaProxyFallback(remoteUrl: string): Promise<Response> {
  const isHttpsPage =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const proxyOrigin =
    isCapacitorNative() || isTauriDesktop() ? 'https://lawaih.zainaxes.com' : '';
  const proxyUrl = `${proxyOrigin}/api/media?url=${encodeURIComponent(remoteUrl)}`;

  if (isHttpsPage && remoteUrl.startsWith('http://')) {
    const proxied = await fetch(proxyUrl);
    if (!proxied.ok) {
      throw new Error(`Download failed (${proxied.status})`);
    }
    return proxied;
  }

  try {
    const direct = await fetch(remoteUrl);
    if (direct.ok) return direct;
  } catch {
    // Fall through to same-origin media proxy for CORS-restricted hosts
  }

  const proxied = await fetch(proxyUrl);
  if (!proxied.ok) {
    throw new Error(`Download failed (${proxied.status})`);
  }
  return proxied;
}

export async function downloadTrack(
  track: Track,
  quality: DownloadQuality,
  onProgress?: (progress: number) => void
): Promise<OfflineTrackRecord> {
  const remoteUrl = getQualityUrl(track, quality);
  if (!remoteUrl) {
    throw new Error('Selected quality stream is unavailable for this item.');
  }

  const isVideo = quality === 'video_480p' || quality === 'video_720p';

  if (Platform.OS === 'web' && (isCapacitorNative() || isTauriDesktop())) {
    const saved = await saveOfflineMedia({
      trackId: track.id,
      url: remoteUrl,
      extension: isVideo ? 'mp4' : 'mp3',
      metadata: {
        title: track.title,
        reciter: track.reciter?.name,
        quality,
      },
      onProgress,
    });
    const record: OfflineTrackRecord = {
      trackId: track.id,
      quality,
      localUri: saved.localUri,
      isVideo,
      fileSizeBytes: saved.sizeBytes,
      downloadedAt: Date.now(),
      track,
    };
    await saveOfflineRecord(record);
    return record;
  }

  if (Platform.OS === 'web') {
    const response = await fetchWithMediaProxyFallback(remoteUrl);
    const contentLength = Number(response.headers.get('content-length') || 0);
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          if (contentLength > 0 && onProgress) {
            onProgress(Math.min(0.99, received / contentLength));
          }
        }
      }
    }

    const blob = new Blob(chunks as unknown as BlobPart[], {
      type: isVideo ? 'video/mp4' : 'audio/mpeg',
    });
    await WEB_BLOB_STORE.setItem(`blob_${track.id}`, blob);
    const objUrl = URL.createObjectURL(blob);
    webObjectUrlCache.set(track.id, objUrl);
    onProgress?.(1);

    const record: OfflineTrackRecord = {
      trackId: track.id,
      quality,
      localUri: objUrl,
      isVideo,
      fileSizeBytes: blob.size,
      downloadedAt: Date.now(),
      track,
    };
    await saveOfflineRecord(record);
    return record;
  }

  // Native (Android / iOS) via expo-file-system
  const baseDir =
    (FileSystem as any).documentDirectory ||
    (FileSystem as any).cacheDirectory ||
    '';
  const dir = `${baseDir}lawaih_downloads/`;
  const dirInfo = await FileSystem.getInfoAsync(dir);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }

  const ext = isVideo ? 'mp4' : 'mp3';
  const localUri = `${dir}${track.id}_${quality}.${ext}`;

  const downloadResumable = FileSystem.createDownloadResumable(
    remoteUrl,
    localUri,
    {},
    (downloadProgress) => {
      if (
        downloadProgress.totalBytesExpectedToWrite > 0 &&
        onProgress
      ) {
        onProgress(
          downloadProgress.totalBytesWritten /
            downloadProgress.totalBytesExpectedToWrite
        );
      }
    }
  );

  const result = await downloadResumable.downloadAsync();
  if (!result || !result.uri) {
    throw new Error('Failed to save media file locally.');
  }

  const info = await FileSystem.getInfoAsync(result.uri);
  const fileSizeBytes = info.exists && 'size' in info ? Number(info.size) || 0 : 0;
  onProgress?.(1);

  const record: OfflineTrackRecord = {
    trackId: track.id,
    quality,
    localUri: result.uri,
    isVideo,
    fileSizeBytes,
    downloadedAt: Date.now(),
    track,
  };
  await saveOfflineRecord(record);
  return record;
}

export async function removeDownload(trackId: string): Promise<void> {
  const existing = await getOfflineTrack(trackId);

  if (Platform.OS === 'web') {
    if (isCapacitorNative() || isTauriDesktop()) {
      await removeOfflineMedia(trackId, existing?.isVideo ? 'mp4' : 'mp3');
    }
    await WEB_BLOB_STORE.removeItem(`blob_${trackId}`);
    const objUrl = webObjectUrlCache.get(trackId);
    if (objUrl) {
      URL.revokeObjectURL(objUrl);
      webObjectUrlCache.delete(trackId);
    }
  } else {
    if (existing?.localUri) {
      try {
        await FileSystem.deleteAsync(existing.localUri, { idempotent: true });
      } catch {
        // ignore missing file
      }
    }
    const db = await getSqliteDb();
    if (db) {
      await db.runAsync('DELETE FROM offline_tracks WHERE track_id = ?', [trackId]);
      return;
    }
  }

  const current = await getDownloadedTracks();
  const next = current.filter((item) => item.trackId !== trackId);
  await AsyncStorage.setItem(INDEX_KEY, JSON.stringify(next));
}

export async function checkIsOnline(): Promise<boolean> {
  if (Platform.OS === 'web') {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return true;
  }
  try {
    const state = await NetInfo.fetch();
    return Boolean(state.isConnected && state.isInternetReachable !== false);
  } catch {
    return true;
  }
}

export function subscribeNetworkStatus(
  callback: (isConnected: boolean) => void
): () => void {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const onOnline = () => callback(true);
    const onOffline = () => callback(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    callback(typeof navigator !== 'undefined' ? navigator.onLine !== false : true);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }
  return NetInfo.addEventListener((state) => {
    callback(Boolean(state.isConnected && state.isInternetReachable !== false));
  });
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 MB';
  const mb = bytes / (1024 * 1024);
  if (mb < 1) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${mb.toFixed(1)} MB`;
}
