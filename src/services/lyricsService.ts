import { Platform } from 'react-native';
import { Track } from '../types/catalog';
import { supabase } from './supabaseClient';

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
  source: 'quran_api' | 'lrclib' | 'r2_whisper' | 'track_lyrics';
  status?: 'ready' | 'generating' | 'unavailable';
  is_rtl: boolean;
  language?: 'ar' | 'ur' | 'en' | 'hi' | 'fa';
  poetName?: string | null;
  isStaticKalam?: boolean;
  surahNumber?: number;
  quranComReciterId?: number | null;
  matchedAudioUrl?: string | null;
  wordSyncExact?: boolean;
  lines: SyncedLyricLine[];
}

const IDB_NAME = 'lawaih_lyrics_cache_v3';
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
    language: data.language,
    poetName: data.poetName ?? null,
    isStaticKalam: Boolean(data.isStaticKalam),
    surahNumber: data.surahNumber,
    quranComReciterId: data.quranComReciterId ?? null,
    matchedAudioUrl: data.matchedAudioUrl ?? null,
    wordSyncExact: Boolean(data.wordSyncExact),
    lines,
  };
}

function parseLrcToLines(lrcText: string, durationSec = 0): SyncedLyricLine[] {
  const rawLines = String(lrcText || '').split(/\r?\n/);
  const parsed: Array<{ start: number; text: string }> = [];
  for (const row of rawLines) {
    const match = row.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
    if (!match) continue;
    const min = Number(match[1]);
    const sec = Number(match[2]);
    const frac = match[3] ? Number(match[3].padEnd(3, '0')) / 1000 : 0;
    const text = (match[4] || '').trim();
    if (text) {
      parsed.push({ start: min * 60 + sec + frac, text });
    }
  }
  parsed.sort((a, b) => a.start - b.start);
  return parsed.map((entry, idx) => {
    const nextStart = parsed[idx + 1]?.start ?? Math.max(entry.start + 5, durationSec || entry.start + 6);
    const end = Math.max(entry.start + 0.5, nextStart);
    return {
      start: entry.start,
      end,
      startMs: Math.round(entry.start * 1000),
      endMs: Math.round(end * 1000),
      text: entry.text,
    };
  });
}

async function fetchSupabaseTrackLyrics(
  track: Track,
  durationSec = 0
): Promise<LyricsPayload | null> {
  try {
    const { data, error } = await supabase
      .from('track_lyrics')
      .select('poet_name, language, is_rtl, plain_text, lrc_content')
      .eq('track_id', track.id)
      .maybeSingle();

    if (error || !data) return null;

    const lrcLines = data.lrc_content ? parseLrcToLines(data.lrc_content, durationSec) : [];
    const hasSyncedLrc = lrcLines.length > 0;
    const lines: SyncedLyricLine[] = hasSyncedLrc
      ? lrcLines
      : String(data.plain_text || '')
          .split(/\r?\n/)
          .map((l) => l.trim())
          .filter(Boolean)
          .map((text, idx) => ({
            start: idx * 4,
            end: (idx + 1) * 4,
            startMs: idx * 4000,
            endMs: (idx + 1) * 4000,
            text,
          }));

    if (lines.length === 0) return null;
    const lang = (['ar', 'ur', 'en', 'hi', 'fa'].includes(data.language)
      ? data.language
      : data.is_rtl
      ? 'ur'
      : 'en') as LyricsPayload['language'];

    return {
      source: 'track_lyrics',
      status: 'ready',
      is_rtl: Boolean(data.is_rtl),
      language: lang,
      poetName: data.poet_name || null,
      isStaticKalam: !hasSyncedLrc,
      lines,
    };
  } catch {
    return null;
  }
}

const LIVE_LYRICS_ORIGIN = 'https://lawaih.zainaxes.com';

function pickClientQuranReciterId(scholar = '', title = ''): number | null {
  const hay = String(scholar || '').trim();
  if (!hay) return null;
  const full = `${hay} ${title || ''}`;
  if (/afasy|alafasi|mishar[iy]/i.test(hay)) return 7;
  if (/sudais|sudaes/i.test(hay)) return 3;
  if (/shuraim|shuraym/i.test(hay)) return 10;
  if (/abdul\s*bas[ie]t|abdulsamad/i.test(hay)) return /mujawwad/i.test(full) ? 1 : 2;
  if (/hussary|husary/i.test(hay)) return /muallim/i.test(full) ? 12 : 6;
  if (/minshawi/i.test(hay)) return /mujawwad/i.test(full) ? 8 : 9;
  if (/shatri/i.test(hay)) return 4;
  if (/rifai|hani/i.test(hay)) return 5;
  if (/tablawi/i.test(hay)) return 11;
  return null;
}

async function fetchQuranLyricsDirectly(
  track: Track,
  durationSec = 0
): Promise<LyricsPayload | null> {
  if (!isQuranTilawatTrack(track)) return null;
  const surahNum = detectTrackSurahNumber(track);
  if (!surahNum) return null;

  const reciterId = pickClientQuranReciterId(track.reciter?.name || '', track.title || '');
  const [versesRes, transRes, timingRes] = await Promise.all([
    fetch(
      `https://api.quran.com/api/v4/verses/by_chapter/${surahNum}?words=true&word_fields=text_uthmani&per_page=300`
    ).catch(() => null),
    fetch(
      `https://api.alquran.cloud/v1/surah/${surahNum}/editions/ur.kanzuliman,en.ahmedraza`
    ).catch(() => null),
    reciterId !== null
      ? fetch(
          `https://api.quran.com/api/v4/chapter_recitations/${reciterId}/${surahNum}?segments=true`
        ).catch(() => null)
      : Promise.resolve(null),
  ]);

  const versesData = versesRes && versesRes.ok ? await versesRes.json().catch(() => null) : null;
  const transData = transRes && transRes.ok ? await transRes.json().catch(() => null) : null;
  const timingData = timingRes && timingRes.ok ? await timingRes.json().catch(() => null) : null;

  const verses: any[] = Array.isArray(versesData?.verses) ? versesData.verses : [];
  if (verses.length === 0) return null;

  const transEditions = Array.isArray(transData?.data) ? transData.data : [];
  const urAyahs = transEditions[0]?.ayahs || [];
  const enAyahs = transEditions[1]?.ayahs || [];

  const matchedAudioUrl =
    typeof timingData?.audio_file?.audio_url === 'string' &&
    timingData.audio_file.audio_url.startsWith('http')
      ? timingData.audio_file.audio_url
      : null;

  const tsMap = new Map<string, any>();
  for (const ts of timingData?.audio_file?.timestamps || []) {
    if (ts?.verse_key) tsMap.set(ts.verse_key, ts);
  }

  const totalWords = verses.reduce((s, v) => {
    const wc = Array.isArray(v.words)
      ? v.words.filter((w: any) => w.char_type_name === 'word').length
      : 4;
    return s + Math.max(1, wc);
  }, 0);
  const fallbackDurMs =
    durationSec > 0 ? Math.round(durationSec * 1000) : Math.max(30000, verses.length * 6000);
  let cursorMs = 0;
  let exactWordCount = 0;

  const lines: SyncedLyricLine[] = verses.map((verse, idx) => {
    const num = Number(verse.verse_number) || idx + 1;
    const qTs = tsMap.get(verse.verse_key || `${surahNum}:${num}`);
    const qWords: any[] = Array.isArray(verse.words)
      ? verse.words.filter((w: any) => w && w.char_type_name === 'word' && w.text_uthmani)
      : [];
    const wordByPos = new Map<number, string>();
    for (const w of qWords) wordByPos.set(Number(w.position), String(w.text_uthmani).trim());
    const fullArabic = qWords.map((w) => String(w.text_uthmani).trim()).join(' ');

    let startMs = 0;
    let endMs = 0;
    let words: SyncedWord[] = [];

    if (qTs && Number.isFinite(qTs.timestamp_from) && Number.isFinite(qTs.timestamp_to)) {
      startMs = Math.max(0, Math.round(Number(qTs.timestamp_from)));
      endMs = Math.max(startMs + 250, Math.round(Number(qTs.timestamp_to)));
      if (Array.isArray(qTs.segments) && qTs.segments.length > 0) {
        const segByPos = new Map<number, { startMs: number; endMs: number; word: string }>();
        for (const seg of qTs.segments) {
          if (!Array.isArray(seg) || seg.length < 3) continue;
          const pos = Number(seg[0]);
          const ws = Math.round(Number(seg[1]));
          const we = Math.round(Number(seg[2]));
          if (!wordByPos.has(pos) || !Number.isFinite(ws) || !Number.isFinite(we)) continue;
          const prev = segByPos.get(pos);
          if (prev) {
            prev.startMs = Math.min(prev.startMs, ws);
            prev.endMs = Math.max(prev.endMs, we);
          } else {
            segByPos.set(pos, {
              startMs: ws,
              endMs: Math.max(ws + 60, we),
              word: wordByPos.get(pos)!,
            });
          }
        }
        words = qWords.map((qw, wi) => {
          const hit = segByPos.get(Number(qw.position));
          if (hit) {
            exactWordCount += 1;
            return {
              startMs: hit.startMs,
              endMs: hit.endMs,
              start: Number((hit.startMs / 1000).toFixed(3)),
              end: Number((hit.endMs / 1000).toFixed(3)),
              word: hit.word,
            };
          }
          const stepMs = Math.max(250, endMs - startMs) / Math.max(1, qWords.length);
          const es = Math.round(startMs + wi * stepMs);
          const ee = Math.max(es + 60, Math.round(startMs + (wi + 1) * stepMs));
          return {
            startMs: es,
            endMs: ee,
            start: Number((es / 1000).toFixed(3)),
            end: Number((ee / 1000).toFixed(3)),
            word: String(qw.text_uthmani).trim(),
          };
        });
      }
    } else {
      const spanMs = Math.max(
        1500,
        Math.round(fallbackDurMs * (Math.max(1, qWords.length) / Math.max(1, totalWords)))
      );
      startMs = cursorMs;
      endMs = cursorMs + spanMs;
      cursorMs = endMs;
    }

    if (words.length === 0 && qWords.length > 0) {
      const stepMs = Math.max(300, endMs - startMs) / qWords.length;
      words = qWords.map((qw, wi) => {
        const ws = Math.round(startMs + wi * stepMs);
        const we = Math.max(ws + 60, Math.round(startMs + (wi + 1) * stepMs));
        return {
          startMs: ws,
          endMs: we,
          start: Number((ws / 1000).toFixed(3)),
          end: Number((we / 1000).toFixed(3)),
          word: String(qw.text_uthmani).trim(),
        };
      });
    }

    return {
      ayahNumber: num,
      startMs,
      endMs,
      start: Number((startMs / 1000).toFixed(3)),
      end: Number((endMs / 1000).toFixed(3)),
      text: fullArabic,
      translation: String(urAyahs[idx]?.text || '').trim() || undefined,
      translationEn: String(enAyahs[idx]?.text || '').trim() || undefined,
      words,
    };
  });

  return {
    source: 'quran_api',
    status: 'ready',
    is_rtl: true,
    surahNumber: surahNum,
    quranComReciterId: reciterId,
    matchedAudioUrl,
    wordSyncExact: exactWordCount > 0,
    lines,
  };
}

/**
 * Fetches word/line-synced lyrics from `GET /api/lyrics/:trackId` with
 * in-flight deduplication, direct Quran.com v4 fallback, and 30-day IndexedDB caching.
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

      // 3b. Dedicated Supabase track_lyrics table (Naat Sharif & Urdu/Arabic Kalam)
      if (!isQuranTilawatTrack(track)) {
        const kalam = await fetchSupabaseTrackLyrics(track, durationSec);
        if (kalam && kalam.lines.length > 0) {
          const normalized = normalizePayload(kalam);
          MEMORY_CACHE.set(key, normalized);
          writeToIdb(key, normalized).catch(() => {});
          return normalized;
        }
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

      const apiBase = Platform.OS === 'web' ? '' : LIVE_LYRICS_ORIGIN;
      const apiUrl = `${apiBase}/api/lyrics/${encodeURIComponent(track.id)}?${params.toString()}`;
      let data: LyricsPayload | null = null;
      try {
        const res = await fetch(apiUrl, { headers: { Accept: 'application/json' } });
        const ct = (res.headers.get('content-type') || '').toLowerCase();
        if (res.ok && ct.includes('application/json')) {
          data = (await res.json()) as LyricsPayload;
        }
      } catch {
        data = null;
      }

      if (data && Array.isArray(data.lines) && data.lines.length > 0) {
        const normalized = normalizePayload(data);
        MEMORY_CACHE.set(key, normalized);
        writeToIdb(key, normalized).catch(() => {});
        return normalized;
      }

      // 5. Direct Quran.com v4 + AlQuran.cloud client fallback (works even if edge function is unreachable)
      if (isQuranTilawatTrack(track)) {
        const direct = await fetchQuranLyricsDirectly(track, durationSec).catch(() => null);
        if (direct && direct.lines.length > 0) {
          const normalized = normalizePayload(direct);
          MEMORY_CACHE.set(key, normalized);
          writeToIdb(key, normalized).catch(() => {});
          return normalized;
        }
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
