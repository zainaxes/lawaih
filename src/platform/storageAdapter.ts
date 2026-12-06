import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { convertFileSrc } from '@tauri-apps/api/core';
import { appDataDir, join } from '@tauri-apps/api/path';
import { BaseDirectory, exists, mkdir, readDir, remove, writeFile } from '@tauri-apps/plugin-fs';
import localforage from 'localforage';
import { isCapacitorNative, isTauriDesktop } from './detect';

const DOWNLOADS_SUBDIR = 'lawaih_downloads';
const WEB_BLOB_STORE = localforage.createInstance({
  name: 'lawaih_offline_media',
  storeName: 'media_blobs',
});

export interface StorageSaveOptions {
  trackId: string;
  url: string;
  extension?: 'mp3' | 'm4a' | 'mp4' | 'pdf';
  metadata?: Record<string, unknown>;
  onProgress?: (ratio: number) => void;
}

export interface StorageSaveResult {
  localUri: string;
  sizeBytes: number;
}

async function fetchBytesWithProgress(
  url: string,
  onProgress?: (ratio: number) => void
): Promise<Uint8Array> {
  const isHttpsPage =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const proxyOrigin =
    isCapacitorNative() || isTauriDesktop() ? 'https://lawaih.zainaxes.com' : '';
  const proxyUrl = `${proxyOrigin}/api/media?url=${encodeURIComponent(url)}`;

  let res: Response;
  if (isHttpsPage && url.startsWith('http://')) {
    res = await fetch(proxyUrl);
  } else {
    try {
      const direct = await fetch(url);
      if (direct.ok) {
        res = direct;
      } else {
        res = await fetch(proxyUrl);
      }
    } catch {
      res = await fetch(proxyUrl);
    }
  }
  if (!res.ok) {
    throw new Error(`Download failed (HTTP ${res.status})`);
  }

  const total = Number(res.headers.get('content-length') || 0);
  if (!res.body) {
    const buf = new Uint8Array(await res.arrayBuffer());
    onProgress?.(1);
    return buf;
  }

  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      received += value.byteLength;
      if (total > 0 && onProgress) {
        onProgress(Math.min(0.99, received / total));
      }
    }
  }

  const merged = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  onProgress?.(1);
  return merged;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export async function checkAvailableStorageBytes(): Promise<number | null> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
      const est = await navigator.storage.estimate();
      if (typeof est.quota === 'number' && typeof est.usage === 'number') {
        return Math.max(0, est.quota - est.usage);
      }
    }
  } catch {
    // Ignore unsupported storage estimate
  }
  return null;
}

export async function saveOfflineMedia(opts: StorageSaveOptions): Promise<StorageSaveResult> {
  const ext = opts.extension || 'mp3';
  const relMediaPath = `${DOWNLOADS_SUBDIR}/${opts.trackId}.${ext}`;
  const relMetaPath = `${DOWNLOADS_SUBDIR}/${opts.trackId}.meta.json`;

  if (isCapacitorNative()) {
    await Filesystem.mkdir({
      path: DOWNLOADS_SUBDIR,
      directory: Directory.Data,
      recursive: true,
    }).catch(() => {});

    const bytes = await fetchBytesWithProgress(opts.url, opts.onProgress);
    await Filesystem.writeFile({
      path: relMediaPath,
      directory: Directory.Data,
      data: uint8ToBase64(bytes),
      recursive: true,
    });

    if (opts.metadata) {
      await Filesystem.writeFile({
        path: relMetaPath,
        directory: Directory.Data,
        data: JSON.stringify(opts.metadata),
        recursive: true,
      }).catch(() => {});
    }

    const uriRes = await Filesystem.getUri({
      path: relMediaPath,
      directory: Directory.Data,
    });

    return {
      localUri: Capacitor.convertFileSrc(uriRes.uri),
      sizeBytes: bytes.byteLength,
    };
  }

  if (isTauriDesktop()) {
    const dirExists = await exists(DOWNLOADS_SUBDIR, { baseDir: BaseDirectory.AppData }).catch(
      () => false
    );
    if (!dirExists) {
      await mkdir(DOWNLOADS_SUBDIR, { baseDir: BaseDirectory.AppData, recursive: true });
    }

    const bytes = await fetchBytesWithProgress(opts.url, opts.onProgress);
    await writeFile(relMediaPath, bytes, { baseDir: BaseDirectory.AppData });
    if (opts.metadata) {
      const metaBytes = new TextEncoder().encode(JSON.stringify(opts.metadata));
      await writeFile(relMetaPath, metaBytes, { baseDir: BaseDirectory.AppData }).catch(() => {});
    }

    const baseDirPath = await appDataDir();
    const fullPath = await join(baseDirPath, relMediaPath);
    return {
      localUri: convertFileSrc(fullPath),
      sizeBytes: bytes.byteLength,
    };
  }

  // Web IndexedDB fallback
  const bytes = await fetchBytesWithProgress(opts.url, opts.onProgress);
  const blob = new Blob([bytes.buffer as ArrayBuffer], {
    type: ext === 'mp4' ? 'video/mp4' : ext === 'pdf' ? 'application/pdf' : 'audio/mpeg',
  });
  await WEB_BLOB_STORE.setItem(`blob_${opts.trackId}`, blob);
  return {
    localUri: URL.createObjectURL(blob),
    sizeBytes: bytes.byteLength,
  };
}

export async function removeOfflineMedia(
  trackId: string,
  extension: 'mp3' | 'm4a' | 'mp4' | 'pdf' = 'mp3'
): Promise<void> {
  const relMediaPath = `${DOWNLOADS_SUBDIR}/${trackId}.${extension}`;
  const relMetaPath = `${DOWNLOADS_SUBDIR}/${trackId}.meta.json`;

  if (isCapacitorNative()) {
    await Filesystem.deleteFile({ path: relMediaPath, directory: Directory.Data }).catch(() => {});
    await Filesystem.deleteFile({ path: relMetaPath, directory: Directory.Data }).catch(() => {});
    return;
  }

  if (isTauriDesktop()) {
    await remove(relMediaPath, { baseDir: BaseDirectory.AppData }).catch(() => {});
    await remove(relMetaPath, { baseDir: BaseDirectory.AppData }).catch(() => {});
    return;
  }

  await WEB_BLOB_STORE.removeItem(`blob_${trackId}`).catch(() => {});
}

export async function cleanupOrphanDownloads(validTrackIds: Set<string>): Promise<number> {
  let removedCount = 0;

  if (isCapacitorNative()) {
    try {
      const res = await Filesystem.readdir({ path: DOWNLOADS_SUBDIR, directory: Directory.Data });
      for (const entry of res.files || []) {
        const name = typeof entry === 'string' ? entry : entry.name;
        const baseId = name.replace(/\.meta\.json$|\.(mp3|m4a|mp4|pdf)$/i, '');
        if (baseId && !validTrackIds.has(baseId)) {
          await Filesystem.deleteFile({
            path: `${DOWNLOADS_SUBDIR}/${name}`,
            directory: Directory.Data,
          }).catch(() => {});
          removedCount++;
        }
      }
    } catch {
      // Directory not created yet
    }
    return removedCount;
  }

  if (isTauriDesktop()) {
    try {
      const entries = await readDir(DOWNLOADS_SUBDIR, { baseDir: BaseDirectory.AppData });
      for (const entry of entries) {
        if (!entry.name) continue;
        const baseId = entry.name.replace(/\.meta\.json$|\.(mp3|m4a|mp4|pdf)$/i, '');
        if (baseId && !validTrackIds.has(baseId)) {
          await remove(`${DOWNLOADS_SUBDIR}/${entry.name}`, {
            baseDir: BaseDirectory.AppData,
          }).catch(() => {});
          removedCount++;
        }
      }
    } catch {
      // Directory not created yet
    }
    return removedCount;
  }

  try {
    const keys = await WEB_BLOB_STORE.keys();
    for (const k of keys) {
      const id = String(k).replace(/^blob_/, '');
      if (!validTrackIds.has(id)) {
        await WEB_BLOB_STORE.removeItem(k).catch(() => {});
        removedCount++;
      }
    }
  } catch {
    // Ignore
  }

  return removedCount;
}

export async function resolveOfflineMediaUri(
  trackId: string,
  extension: 'mp3' | 'm4a' | 'mp4' | 'pdf' = 'mp3'
): Promise<string | null> {
  const relMediaPath = `${DOWNLOADS_SUBDIR}/${trackId}.${extension}`;

  if (isCapacitorNative()) {
    try {
      await Filesystem.stat({ path: relMediaPath, directory: Directory.Data });
      const uriRes = await Filesystem.getUri({
        path: relMediaPath,
        directory: Directory.Data,
      });
      return Capacitor.convertFileSrc(uriRes.uri);
    } catch {
      return null;
    }
  }

  if (isTauriDesktop()) {
    try {
      const ok = await exists(relMediaPath, { baseDir: BaseDirectory.AppData });
      if (!ok) return null;
      const baseDirPath = await appDataDir();
      const fullPath = await join(baseDirPath, relMediaPath);
      return convertFileSrc(fullPath);
    } catch {
      return null;
    }
  }

  return null;
}
