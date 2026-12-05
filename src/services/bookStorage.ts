import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as FileSystem from 'expo-file-system';
import localforage from 'localforage';
import { Book, BookProgress, OfflineBookRecord } from '../types/catalog';

const BOOK_INDEX_KEY = 'lawaih_offline_books_v1';
const BOOK_PROGRESS_KEY = 'lawaih_book_progress_v1';

const WEB_BOOK_STORE = localforage.createInstance({
  name: 'lawaih_offline_books',
  storeName: 'pdf_blobs',
});

const webBookUrlCache = new Map<string, string>();

export async function getAllBookProgress(): Promise<Record<string, BookProgress>> {
  try {
    const raw = await AsyncStorage.getItem(BOOK_PROGRESS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, BookProgress>) : {};
  } catch {
    return {};
  }
}

export async function saveBookProgress(progress: BookProgress): Promise<void> {
  const all = await getAllBookProgress();
  all[progress.bookId] = progress;
  await AsyncStorage.setItem(BOOK_PROGRESS_KEY, JSON.stringify(all));
}

export async function getDownloadedBooks(): Promise<OfflineBookRecord[]> {
  try {
    const raw = await AsyncStorage.getItem(BOOK_INDEX_KEY);
    if (!raw) return [];
    const list = JSON.parse(raw) as OfflineBookRecord[];
    return list.sort((a, b) => b.downloadedAt - a.downloadedAt);
  } catch {
    return [];
  }
}

export async function getOfflineBook(bookId: string): Promise<OfflineBookRecord | null> {
  const all = await getDownloadedBooks();
  const found = all.find((b) => b.bookId === bookId);
  if (!found) return null;

  if (Platform.OS === 'web') {
    const cached = webBookUrlCache.get(bookId);
    if (cached) return { ...found, localUri: cached };
    const blob = await WEB_BOOK_STORE.getItem<Blob>(`pdf_${bookId}`);
    if (!blob) return null;
    const objUrl = URL.createObjectURL(blob);
    webBookUrlCache.set(bookId, objUrl);
    return { ...found, localUri: objUrl };
  }

  return found;
}

async function fetchPdfWithProxyFallback(pdfUrl: string): Promise<Response> {
  const isHttpsPage =
    typeof window !== 'undefined' && window.location?.protocol === 'https:';
  const proxyUrl = `/api/media?url=${encodeURIComponent(pdfUrl)}`;

  if (isHttpsPage && pdfUrl.startsWith('http://')) {
    const proxied = await fetch(proxyUrl);
    if (!proxied.ok) throw new Error(`Book download failed (${proxied.status})`);
    return proxied;
  }

  try {
    const direct = await fetch(pdfUrl);
    if (direct.ok) return direct;
  } catch {
    // Retry via same-origin proxy when upstream blocks CORS
  }

  const proxied = await fetch(proxyUrl);
  if (!proxied.ok) throw new Error(`Book download failed (${proxied.status})`);
  return proxied;
}

export async function downloadBookOffline(
  book: Book,
  onProgress?: (pct: number) => void
): Promise<OfflineBookRecord> {
  if (!book.pdf_url) throw new Error('PDF stream unavailable.');

  if (Platform.OS === 'web') {
    const resp = await fetchPdfWithProxyFallback(book.pdf_url);
    const total = Number(resp.headers.get('content-length') || 0);
    const reader = resp.body?.getReader();
    const chunks: Uint8Array[] = [];
    let received = 0;

    if (reader) {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          chunks.push(value);
          received += value.length;
          if (total > 0 && onProgress) {
            onProgress(Math.min(0.99, received / total));
          }
        }
      }
    }

    const blob = new Blob(chunks as unknown as BlobPart[], { type: 'application/pdf' });
    await WEB_BOOK_STORE.setItem(`pdf_${book.id}`, blob);
    const objUrl = URL.createObjectURL(blob);
    webBookUrlCache.set(book.id, objUrl);
    onProgress?.(1);

    const rec: OfflineBookRecord = {
      bookId: book.id,
      localUri: objUrl,
      fileSizeBytes: blob.size,
      downloadedAt: Date.now(),
      book,
    };
    const current = (await getDownloadedBooks()).filter((b) => b.bookId !== book.id);
    current.unshift(rec);
    await AsyncStorage.setItem(BOOK_INDEX_KEY, JSON.stringify(current));
    return rec;
  }

  const baseDir =
    (FileSystem as any).documentDirectory ||
    (FileSystem as any).cacheDirectory ||
    '';
  const dir = `${baseDir}lawaih_books/`;
  const dirInfo = await FileSystem.getInfoAsync(dir);
  if (!dirInfo.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  const localUri = `${dir}${book.id}.pdf`;

  const dl = FileSystem.createDownloadResumable(
    book.pdf_url,
    localUri,
    {},
    (p) => {
      if (p.totalBytesExpectedToWrite > 0 && onProgress) {
        onProgress(p.totalBytesWritten / p.totalBytesExpectedToWrite);
      }
    }
  );
  const res = await dl.downloadAsync();
  if (!res?.uri) throw new Error('Could not save book locally.');

  const info = await FileSystem.getInfoAsync(res.uri);
  const fileSizeBytes = info.exists && 'size' in info ? Number(info.size) || 0 : 0;
  onProgress?.(1);

  const rec: OfflineBookRecord = {
    bookId: book.id,
    localUri: res.uri,
    fileSizeBytes,
    downloadedAt: Date.now(),
    book,
  };
  const current = (await getDownloadedBooks()).filter((b) => b.bookId !== book.id);
  current.unshift(rec);
  await AsyncStorage.setItem(BOOK_INDEX_KEY, JSON.stringify(current));
  return rec;
}

export async function removeOfflineBook(bookId: string): Promise<void> {
  const existing = await getOfflineBook(bookId);
  if (Platform.OS === 'web') {
    await WEB_BOOK_STORE.removeItem(`pdf_${bookId}`);
    const objUrl = webBookUrlCache.get(bookId);
    if (objUrl) {
      URL.revokeObjectURL(objUrl);
      webBookUrlCache.delete(bookId);
    }
  } else if (existing?.localUri) {
    try {
      await FileSystem.deleteAsync(existing.localUri, { idempotent: true });
    } catch {
      // ignore
    }
  }
  const next = (await getDownloadedBooks()).filter((b) => b.bookId !== bookId);
  await AsyncStorage.setItem(BOOK_INDEX_KEY, JSON.stringify(next));
}
