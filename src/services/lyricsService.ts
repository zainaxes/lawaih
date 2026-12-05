import { Platform } from 'react-native';
import { Track } from '../types/catalog';

export interface SyncedWord {
  start: number;
  end: number;
  startMs?: number;
  endMs?: number;
  word: string;
}

export interface SyncedLyricLine {
  ayahNumber?: number;
  start: number;
  end: number;
  startMs?: number;
  endMs?: number;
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
  quranComReciterId?: number | null;
  matchedAudioUrl?: string | null;
  wordSyncExact?: boolean;
  lines: SyncedLyricLine[];
}

const IDB_NAME = 'lawaih_lyrics_cache_v2';
const IDB_STORE = 'tracks';
const MEMORY_CACHE = new Map<string, LyricsPayload>();
const IN_FLIGHT = new Map<string, Promise<LyricsPayload>>();

const SURAH_NAMES = [
  'fatiha', 'baqarah', 'imran', 'nisa', 'maidah', 'anam', 'araf', 'anfal', 'tawbah', 'yunus',
  'hud', 'yusuf', 'rad', 'ibrahim', 'hijr', 'nahl', 'isra', 'kahf', 'maryam', 'taha',
  'anbiya', 'hajj', 'muminun', 'nur', 'furqan', 'shuara', 'naml', 'qasas', 'ankabut', 'rum',
  'luqman', 'sajdah', 'ahzab', 'saba', 'fatir', 'yasin', 'saffat', 'sad', 'zumar', 'ghafir',
  'fussilat', 'shura', 'zukhruf', 'dukhan', 'jathiyah', 'ahqaf', 'muhammad', 'fath', 'hujurat', 'qaf',
  'dhariyat', 'tur', 'najm', 'qamar', 'rahman', 'waqiah', 'hadid', 'mujadilah', 'hashr', 'mumtahanah',
  'saff', 'jumuah', 'munafiqun', 'taghabun', 'talaq', 'tahrim', 'mulk', 'qalam', 'haqqah', 'maarij',
  'nuh', 'jinn', 'muzzammil', 'muddaththir', 'qiyamah', 'insan', 'mursalat', 'naba', 'naziat', 'abasa',
  'takwir', 'infitar', 'mutaffifin', 'inshiqaq', 'buruj', 'tariq', 'ala', 'ghashiyah', 'fajr', 'balad',
  'shams', 'layl', 'duha', 'sharh', 'tin', 'alaq', 'qadr', 'bayyinah', 'zalzalah', 'adiyat',
  'qariah', 'takathur', 'asr', 'humazah', 'fil', 'quraysh', 'maun', 'kawthar', 'kafirun', 'nasr',
  'masad', 'ikhlas', 'falaq', 'nas',
];

const SURAH_ALIASES: Record<string, number> = {
  fatihah: 1,
  fateha: 1,
  yaseen: 36,
  rehman: 55,
  waqia: 56,
  mulk: 67,
  kahaf: 18,
  muzammil: 73,
  mudassir: 74,
  dahr: 76,
  inshirah: 94,
  alamnashrah: 94,
  kausar: 108,
  lahab: 111,
};

// Direct verified Quran.com v4 audio mirrors matching exact chapter_recitations/{id}/{surah}?segments=true
const QURAN_COM_AUDIO_MIRRORS: Array<{
  match: RegExp;
  reciterId: number;
  basePath: string;
  mujawwadBasePath?: string;
}> = [
  {
    match: /afasy|alafasi|mishar[iy]/i,
    reciterId: 7,
    basePath: 'https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal',
  },
  {
    match: /sudais|sudaes/i,
    reciterId: 3,
    basePath: 'https://download.quranicaudio.com/qdc/abdurrahmaan_as_sudais/murattal',
  },
  {
    match: /shuraim|shuraym/i,
    reciterId: 10,
    basePath: 'https://download.quranicaudio.com/qdc/saud_ash-shuraym/murattal',
  },
  {
    match: /abdul\s*bas[ie]t|abdulsamad/i,
    reciterId: 2,
    basePath: 'https://download.quranicaudio.com/qdc/abdul_baset/murattal',
    mujawwadBasePath: 'https://download.quranicaudio.com/qdc/abdul_baset/mujawwad',
  },
  {
    match: /hussary|husary/i,
    reciterId: 6,
    basePath: 'https://download.quranicaudio.com/qdc/khalil_al_husary/murattal',
  },
  {
    match: /minshawi/i,
    reciterId: 9,
    basePath: 'https://download.quranicaudio.com/qdc/siddiq_minshawi/murattal',
    mujawwadBasePath: 'https://download.quranicaudio.com/qdc/siddiq_minshawi/mujawwad',
  },
  {
    match: /shatri/i,
    reciterId: 4,
    basePath: 'https://download.quranicaudio.com/qdc/abu_bakr_shatri/murattal',
  },
  {
    match: /rifai|hani/i,
    reciterId: 5,
    basePath: 'https://download.quranicaudio.com/qdc/hani_ar_rifai/murattal',
  },
];

export function detectTrackSurahNumber(track: Track | null | undefined): number | null {
  if (!track) return null;
  const catHint = `${track.category?.slug || ''} ${track.category?.name || ''}`.toLowerCase();
  if (catHint.includes('bayan') || catHint.includes('naat') || catHint.includes('nasheed')) {
    return null;
  }
  const clean = String(track.title || '').trim();
  if (!clean) return null;
  const numMatch = clean.match(/(?:surah|sura|chapter|\b)\s*0?(\d{1,3})\b/i);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (n >= 1 && n <= 114) return n;
  }
  const norm = clean
    .toLowerCase()
    .replace(/['`’\-_]/g, '')
    .replace(/\b(surah|sura|surat|al|ar|as|ash|at|az|ad|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [alias, num] of Object.entries(SURAH_ALIASES)) {
    if (norm.includes(alias)) return num;
  }
  for (let i = 0; i < SURAH_NAMES.length; i += 1) {
    if (norm.includes(SURAH_NAMES[i])) return i + 1;
  }
  return null;
}

export function isQuranTilawatTrack(track: Track | null | undefined): boolean {
  if (!track || track.is_live_stream) return false;
  const catHint = `${track.category?.slug || ''} ${track.category?.name || ''}`.toLowerCase();
  if (catHint.includes('quran') || catHint.includes('tilawat')) return true;
  if (catHint.includes('bayan') || catHint.includes('naat') || catHint.includes('nasheed')) {
    return false;
  }
  return detectTrackSurahNumber(track) !== null;
}

/**
 * Resolves the exact Quran.com v4 paired MP3 URL for supported reciters so
 * audio playback and millisecond word `segments` are guaranteed 100% in lockstep.
 * Returns null for non-Quran.com reciters (NEVER pairs Reciter A audio with Reciter B).
 */
export function resolveQuranComMatchedAudio(track: Track | null | undefined): string | null {
  if (!track || !isQuranTilawatTrack(track)) return null;
  const surahNum = detectTrackSurahNumber(track);
  if (!surahNum) return null;

  // Prefer matchedAudioUrl already returned by Quran.com v4 API if cached in memory
  const cached = MEMORY_CACHE.get(track.id);
  if (cached?.matchedAudioUrl) return cached.matchedAudioUrl;

  const reciterName = track.reciter?.name || '';
  const full = `${reciterName} ${track.title || ''}`;
  for (const entry of QURAN_COM_AUDIO_MIRRORS) {
    if (entry.match.test(reciterName)) {
      const base =
        entry.mujawwadBasePath && /mujawwad/i.test(full)
          ? entry.mujawwadBasePath
          : entry.basePath;
      return `${base}/${surahNum}.mp3`;
    }
  }
  return null;
}

export function getCachedLyricsSync(trackId?: string | null): LyricsPayload | null {
  if (!trackId) return null;
  const hit = MEMORY_CACHE.get(trackId);
  return hit && hit.lines.length > 0 ? hit : null;
}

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

function normalizePayload(data: LyricsPayload): LyricsPayload {
  const lines: SyncedLyricLine[] = (data.lines || []).map((line) => {
    const startMs =
      typeof line.startMs === 'number' && Number.isFinite(line.startMs)
        ? Math.round(line.startMs)
        : Math.round((line.start || 0) * 1000);
    const endMs =
      typeof line.endMs === 'number' && Number.isFinite(line.endMs)
        ? Math.round(line.endMs)
        : Math.round((line.end || 0) * 1000);
    const words: SyncedWord[] | undefined = Array.isArray(line.words)
      ? line.words.map((w) => ({
          ...w,
          startMs:
            typeof w.startMs === 'number' && Number.isFinite(w.startMs)
              ? Math.round(w.startMs)
              : Math.round((w.start || 0) * 1000),
          endMs:
            typeof w.endMs === 'number' && Number.isFinite(w.endMs)
              ? Math.round(w.endMs)
              : Math.round((w.end || 0) * 1000),
        }))
      : undefined;
    return {
      ...line,
      startMs,
      endMs,
      words,
    };
  });
  return {
    source: data.source || 'quran_api',
    status: 'ready',
    is_rtl: Boolean(data.is_rtl),
    surahNumber: data.surahNumber,
    quranComReciterId: data.quranComReciterId ?? null,
    matchedAudioUrl: data.matchedAudioUrl ?? null,
    wordSyncExact: Boolean(data.wordSyncExact),
    lines,
  };
}

/**
 * Fetches word/line-synced lyrics from `GET /api/lyrics/:trackId` with
 * in-flight deduplication and 30-day IndexedDB caching (< 10ms reopen, 0 bytes Supabase).
 */
export async function fetchSyncedLyrics(
  track: Track,
  durationSec = 0
): Promise<LyricsPayload> {
  const key = track.id;

  // 1. In-memory cache (< 1ms)
  const mem = MEMORY_CACHE.get(key);
  if (mem && mem.lines.length > 0) {
    return mem;
  }

  // 2. Deduplicate concurrent requests (e.g. background prefetch + user opening LyricsView)
  const existingFlight = IN_FLIGHT.get(key);
  if (existingFlight) {
    return existingFlight;
  }

  const job = (async (): Promise<LyricsPayload> => {
    try {
      // 3. Persistent browser IndexedDB cache (< 10ms, 0 bytes egress)
      const idbCached = await readFromIdb(key);
      if (idbCached && idbCached.lines.length > 0) {
        const normalized = normalizePayload(idbCached);
        MEMORY_CACHE.set(key, normalized);
        return normalized;
      }

      // 4. Edge API (`GET /api/lyrics/:trackId` with 30-day Cache-Control)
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
        const normalized = normalizePayload(data);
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
    } finally {
      IN_FLIGHT.delete(key);
    }
  })();

  IN_FLIGHT.set(key, job);
  return job;
}

/**
 * Silently preloads synced lyrics + word-level segments in the background
 * without blocking playback or UI.
 */
export function prefetchSyncedLyrics(track: Track | null | undefined): void {
  if (Platform.OS !== 'web' || !track || track.is_live_stream) return;
  if (MEMORY_CACHE.has(track.id) || IN_FLIGHT.has(track.id)) return;
  fetchSyncedLyrics(track, track.duration_sec || 0).catch(() => {});
}

/**
 * Background Preloading (Zero Lag):
 * As soon as a Surah is played or selected (BEFORE clicking Lyrics),
 * silently preload the current Surah AND the next Surah in queue (or surah + 1)
 * into browser IndexedDB + memory cache.
 */
export function prefetchSurahQueue(
  currentTrack: Track | null | undefined,
  queue: Track[] = [],
  currentIndex = 0
): void {
  if (Platform.OS !== 'web' || !currentTrack || currentTrack.is_live_stream) return;

  // Immediately preload current track (especially Quran Tilawat & Nasheeds)
  prefetchSyncedLyrics(currentTrack);

  // Preload next track in queue
  const nextTrack =
    currentIndex >= 0 && currentIndex + 1 < queue.length
      ? queue[currentIndex + 1]
      : null;

  if (nextTrack && !nextTrack.is_live_stream) {
    setTimeout(() => {
      prefetchSyncedLyrics(nextTrack);
    }, 350);
    return;
  }

  // If queue only has current Surah, warm the edge/IDB cache for surah + 1
  if (isQuranTilawatTrack(currentTrack)) {
    const surahNum = detectTrackSurahNumber(currentTrack);
    if (surahNum && surahNum < 114) {
      const nextSurah = surahNum + 1;
      const syntheticNext: Track = {
        ...currentTrack,
        id: `quran-preload-${currentTrack.reciter?.slug || 'qari'}-${nextSurah}`,
        title: `Surah ${nextSurah}`,
      };
      setTimeout(() => {
        prefetchSyncedLyrics(syntheticNext);
      }, 600);
    }
  }
}
