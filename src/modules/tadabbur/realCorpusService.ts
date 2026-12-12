/**
 * Taffarus Tadabbur & Guide — Real Verbatim Corpus Service
 *
 * Strictly isolated inside `src/modules/tadabbur/` (zero host internals).
 * Serves ONLY real, verbatim religious texts from verified open-access sources
 * documented in RESOURCES.md & sources.csv:
 *  - Tanzil Uthmani Script (`quran-uthmani`)
 *  - Kanzul Iman Urdu (`ur.kanzuliman` — Imam Ahmad Raza Khan Barelvi)
 *  - Kanzul Iman English (`en.ahmedraza` — Imam Ahmad Raza Khan)
 *  - Word-by-Word Uthmani/IndoPak + EN/UR lexical glosses & audio (`api.quran.com/api/v4`)
 *  - Classical Sunni Tafsirs (`spa5k/tafsir_api`: Tafsir al-Jalalayn EN & AR,
 *    Tafsir al-Nasafi AR [Hanafi/Maturidi], Tafsir al-Qurtubi AR, Tafsir al-Baydawi AR)
 *  - EveryAyah Per-Ayah Recitation Audio (Alafasy, Al-Husary, Abdul Basit)
 *  - Six Authentic Sunni Hadith Collections (Sihah Sittah, pinned `hadith-json` v1.2.0)
 *
 * Zero synthetic fixtures, zero fabricated translations, zero invented fatwas.
 */

import type { TadabburBridge } from './bridge';
import type {
  AyahAudioTimingTrack,
  AyahRecord,
  CommentaryLayerEntry,
  ReciterWordSegment,
  SurahPackContent,
  WordToken,
} from './types';
import { isNonWordQuranMarker, tokenizeArabicWordsClean } from './mushafPagination';
import {
  DEFAULT_MANIFEST_LANGUAGES,
  buildManifestCandidateUrls,
  interpolatePackTemplate,
  resolveAvailableLanguages,
  resolveAvailableReciters,
  resolveAvailableTafsirs,
  resolveReciterAudioUrl,
  resolveSurahEnrichmentUrl,
  resolveSurahTimingUrl,
  type ResolvedLanguageOption,
  type ResolvedReciterOption,
  type ResolvedTafsirOption,
  type TadabburPackManifest,
} from './manifestPackLoader';
import {
  normalizeDigits,
  normalizeRomanUrdu,
  parseAyahReference,
  type GuideCorpusSnapshot,
  type GuideEvidenceRecord,
} from './guideEngine';

export interface SurahMeta {
  surah: number;
  name_ar: string;
  name_en: string;
  meaning_en: string;
  revelation_type: string;
  ayah_count: number;
  juz_start: number;
  juz_end: number;
  sajdah_ayahs: number[];
  requires_bismillah_header: boolean;
  bismillah_counted_as_ayah_1: boolean;
}

export interface CompactAyahRow {
  a: number;
  j: number;
  s: number;
  ar: string;
  ur: string;
  en: string;
}

export interface FullQuranBundle {
  version: string;
  surahs: Array<{
    surah: number;
    ayahs: CompactAyahRow[];
  }>;
}

export interface SurahEnrichment {
  surah: number;
  words_by_ayah: Record<string, WordToken[]>;
  indopak_by_ayah: Record<string, string>;
  tafsirs: Record<string, Record<string, string>>;
}

export interface ReciterOption {
  id: string;
  label: string;
  style: string;
  baseUrl: string;
  quranComReciterId: number;
}

export const EVERYAYAH_RECITERS: ReadonlyArray<ReciterOption> = [
  {
    id: 'Alafasy_128kbps',
    label: 'Mishary Rashid Alafasy',
    style: 'Murattal (128 kbps)',
    baseUrl: 'https://everyayah.com/data/Alafasy_128kbps',
    quranComReciterId: 7,
  },
  {
    id: 'Husary_128kbps',
    label: 'Mahmoud Khalil Al-Husary',
    style: 'Murattal (128 kbps)',
    baseUrl: 'https://everyayah.com/data/Husary_128kbps',
    quranComReciterId: 6,
  },
  {
    id: 'Abdul_Basit_Murattal_192kbps',
    label: 'Abdul Basit Abdus Samad',
    style: 'Murattal (192 kbps)',
    baseUrl: 'https://everyayah.com/data/Abdul_Basit_Murattal_192kbps',
    quranComReciterId: 2,
  },
];

export interface ClassicalTafsirMeta {
  slug: string;
  label: string;
  author: string;
  language: 'en' | 'ar';
}

/**
 * Strictly pre-modern classical Sunni (Ash'ari / Maturidi / Hanafi) authorities
 * listed in sources.csv.
 */
export const CLASSICAL_SUNNI_TAFSIRS: ReadonlyArray<ClassicalTafsirMeta> = [
  {
    slug: 'tafsir-al-jalalayn',
    label: 'Tafsir al-Jalalayn (English)',
    author: 'Imam Jalal al-Din al-Mahalli & Imam Jalal al-Din al-Suyuti',
    language: 'en',
  },
  {
    slug: 'ar-tafsir-al-jalalayn',
    label: 'تفسير الجلالين (Arabic)',
    author: 'الإمام جلال الدين المحلي والإمام جلال الدين السيوطي',
    language: 'ar',
  },
  {
    slug: 'tafsir-al-nasafi',
    label: 'تفسير النسفي — مدارك التنزيل (Hanafi/Maturidi)',
    author: 'الإمام أبو البركات حافظ الدين النسفي الحنفي',
    language: 'ar',
  },
  {
    slug: 'ar-tafseer-al-qurtubi',
    label: 'الجامع لأحكام القرآن — تفسير القرطبي (Arabic)',
    author: 'الإمام أبو عبد الله شمس الدين القرطبي',
    language: 'ar',
  },
];

export interface HadithBookMeta {
  slug: 'bukhari' | 'muslim' | 'abudawud' | 'tirmidhi' | 'nasai' | 'ibnmajah';
  title_en: string;
  title_ar: string;
  author_en: string;
  tier: 'Sahihayn' | 'Sunan Arbaah';
}

export const SIHAH_SITTAH_BOOKS: ReadonlyArray<HadithBookMeta> = [
  {
    slug: 'bukhari',
    title_en: 'Sahih al-Bukhari',
    title_ar: 'صحيح البخاري',
    author_en: 'Imam Muhammad ibn Ismail al-Bukhari',
    tier: 'Sahihayn',
  },
  {
    slug: 'muslim',
    title_en: 'Sahih Muslim',
    title_ar: 'صحيح مسلم',
    author_en: 'Imam Muslim ibn al-Hajjaj al-Naysaburi',
    tier: 'Sahihayn',
  },
  {
    slug: 'abudawud',
    title_en: 'Sunan Abi Dawud',
    title_ar: 'سنن أبي داود',
    author_en: 'Imam Abu Dawud al-Sijistani',
    tier: 'Sunan Arbaah',
  },
  {
    slug: 'tirmidhi',
    title_en: "Jami' at-Tirmidhi",
    title_ar: 'جامع الترمذي',
    author_en: 'Imam Abu Isa al-Tirmidhi',
    tier: 'Sunan Arbaah',
  },
  {
    slug: 'nasai',
    title_en: "Sunan an-Nasa'i",
    title_ar: 'سنن النسائي',
    author_en: "Imam Ahmad ibn Shu'ayb an-Nasa'i",
    tier: 'Sunan Arbaah',
  },
  {
    slug: 'ibnmajah',
    title_en: 'Sunan Ibn Majah',
    title_ar: 'سنن ابن ماجه',
    author_en: 'Imam Muhammad ibn Yazid Ibn Majah',
    tier: 'Sunan Arbaah',
  },
];

export interface HadithChapter {
  id: number;
  arabic: string;
  english: string;
}

export interface HadithEntry {
  id: number;
  idInBook: number;
  chapterId: number;
  arabic: string;
  englishNarrator?: string;
  englishText?: string;
}

export interface LoadedHadithBook {
  meta: HadithBookMeta;
  totalHadiths: number;
  chapters: HadithChapter[];
  hadiths: HadithEntry[];
}

export const BISMILLAH_UTHMANI = 'بِسْمِ ٱللَّهِ ٱلرَّحْمَٰنِ ٱلرَّحِيمِ';
export const BISMILLAH_INDOPAK = 'بِسۡمِ اللهِ الرَّحۡمٰنِ الرَّحِيۡمِ';

let cachedSurahsMeta: SurahMeta[] | null = null;
let cachedFullQuran: FullQuranBundle | null = null;
let fullQuranPromise: Promise<FullQuranBundle> | null = null;
let cachedPackManifest: TadabburPackManifest | null = null;
let activePackBaseUrl: string | undefined;
let packManifestPromise: Promise<TadabburPackManifest | null> | null = null;
const enrichmentCache = new Map<number, SurahEnrichment>();
const hadithBookCache = new Map<string, LoadedHadithBook>();
const surahTimingsCache = new Map<string, Map<string, AyahAudioTimingTrack>>();
const ayahTimingsCache = new Map<string, AyahAudioTimingTrack>();

/**
 * Loads the active `tadabbur/packs/manifest.json` from configured R2/CDN `packBaseUrl`
 * (falling back to local `/tadabbur-data/manifest.json`). Adding Surahs 2–114, Qaris,
 * Tafseers, or languages in the manifest surfaces automatically with zero UI code changes.
 */
export async function loadTadabburPackManifest(
  packBaseUrl?: string
): Promise<TadabburPackManifest | null> {
  if (packBaseUrl && packBaseUrl !== activePackBaseUrl) {
    activePackBaseUrl = packBaseUrl;
    cachedPackManifest = null;
    packManifestPromise = null;
  }
  if (cachedPackManifest) return cachedPackManifest;
  if (!packManifestPromise) {
    packManifestPromise = (async () => {
      const candidates = buildManifestCandidateUrls(activePackBaseUrl);
      for (const url of candidates) {
        try {
          const parsed = await fetchJsonSafe<TadabburPackManifest>(url);
          if (parsed && typeof parsed === 'object') {
            cachedPackManifest = parsed;
            return parsed;
          }
        } catch {
          // Try next manifest candidate gracefully
        }
      }
      return null;
    })();
  }
  return packManifestPromise;
}

export function getActivePackManifest(): TadabburPackManifest | null {
  return cachedPackManifest;
}

export function getResolvedReciters(
  manifest: TadabburPackManifest | null = cachedPackManifest
): ResolvedReciterOption[] {
  return resolveAvailableReciters(manifest, EVERYAYAH_RECITERS);
}

export function getResolvedTafsirs(
  manifest: TadabburPackManifest | null = cachedPackManifest
): ResolvedTafsirOption[] {
  return resolveAvailableTafsirs(manifest, CLASSICAL_SUNNI_TAFSIRS);
}

export function getResolvedLanguages(
  manifest: TadabburPackManifest | null = cachedPackManifest
): ResolvedLanguageOption[] {
  return resolveAvailableLanguages(manifest, DEFAULT_MANIFEST_LANGUAGES);
}

/**
 * Pre-verified Alafasy word-level segments for Surah Al-Fatihah (1:1..1:7) from Quran.com v4
 * so Surah 1 scoped word playback has 0ms latency and works even before network hydration.
 */
const SURAH_1_ALAFASY_VERIFIED_TIMINGS: Record<string, AyahAudioTimingTrack> = {
  '1:1': {
    verse_key: '1:1',
    audio_url: 'https://verses.quran.com/Alafasy/mp3/001001.mp3',
    segments: [
      { word_position: 1, start_ms: 60, end_ms: 610 },
      { word_position: 2, start_ms: 620, end_ms: 1310 },
      { word_position: 3, start_ms: 1320, end_ms: 2450 },
      { word_position: 4, start_ms: 2460, end_ms: 5970 },
    ],
  },
  '1:2': {
    verse_key: '1:2',
    audio_url: 'https://verses.quran.com/Alafasy/mp3/001002.mp3',
    segments: [
      { word_position: 1, start_ms: 80, end_ms: 960 },
      { word_position: 2, start_ms: 970, end_ms: 1800 },
      { word_position: 3, start_ms: 1810, end_ms: 2460 },
      { word_position: 4, start_ms: 2470, end_ms: 5140 },
    ],
  },
  '1:3': {
    verse_key: '1:3',
    audio_url: 'https://verses.quran.com/Alafasy/mp3/001003.mp3',
    segments: [
      { word_position: 1, start_ms: 40, end_ms: 1230 },
      { word_position: 2, start_ms: 1240, end_ms: 4160 },
    ],
  },
  '1:4': {
    verse_key: '1:4',
    audio_url: 'https://verses.quran.com/Alafasy/mp3/001004.mp3',
    segments: [
      { word_position: 1, start_ms: 60, end_ms: 840 },
      { word_position: 2, start_ms: 850, end_ms: 1400 },
      { word_position: 3, start_ms: 1410, end_ms: 4280 },
    ],
  },
  '1:5': {
    verse_key: '1:5',
    audio_url: 'https://verses.quran.com/Alafasy/mp3/001005.mp3',
    segments: [
      { word_position: 1, start_ms: 30, end_ms: 970 },
      { word_position: 2, start_ms: 980, end_ms: 1710 },
      { word_position: 3, start_ms: 1720, end_ms: 2870 },
      { word_position: 4, start_ms: 2880, end_ms: 6290 },
    ],
  },
  '1:6': {
    verse_key: '1:6',
    audio_url: 'https://verses.quran.com/Alafasy/mp3/001006.mp3',
    segments: [
      { word_position: 1, start_ms: 30, end_ms: 670 },
      { word_position: 2, start_ms: 680, end_ms: 1630 },
      { word_position: 3, start_ms: 1640, end_ms: 5120 },
    ],
  },
  '1:7': {
    verse_key: '1:7',
    audio_url: 'https://verses.quran.com/Alafasy/mp3/001007.mp3',
    segments: [
      { word_position: 1, start_ms: 30, end_ms: 740 },
      { word_position: 2, start_ms: 750, end_ms: 1700 },
      { word_position: 3, start_ms: 1710, end_ms: 2620 },
      { word_position: 4, start_ms: 2630, end_ms: 3590 },
      { word_position: 5, start_ms: 3600, end_ms: 4210 },
      { word_position: 6, start_ms: 4220, end_ms: 5290 },
      { word_position: 7, start_ms: 5300, end_ms: 6320 },
      { word_position: 8, start_ms: 6330, end_ms: 6630 },
      { word_position: 9, start_ms: 6640, end_ms: 12320 },
    ],
  },
};

export function parseQuranComSegments(rawSegments: unknown): ReciterWordSegment[] {
  if (!Array.isArray(rawSegments)) return [];
  const byPos = new Map<number, ReciterWordSegment>();

  for (const row of rawSegments) {
    if (!Array.isArray(row)) continue;
    let wordPos = 0;
    let startMs = 0;
    let endMs = 0;

    if (row.length >= 4) {
      // Format from /recitations/{id}/by_chapter & /by_ayah: [idx0, wordPosition1Based, startMs, endMs]
      wordPos = Number(row[1]);
      startMs = Number(row[2]);
      endMs = Number(row[3]);
    } else if (row.length === 3) {
      // Format from /chapter_recitations: [wordPosition1Based, startMs, endMs]
      wordPos = Number(row[0]);
      startMs = Number(row[1]);
      endMs = Number(row[2]);
    } else {
      continue;
    }

    if (
      Number.isInteger(wordPos) &&
      wordPos >= 1 &&
      Number.isFinite(startMs) &&
      Number.isFinite(endMs) &&
      endMs > startMs
    ) {
      const existing = byPos.get(wordPos);
      if (!existing) {
        byPos.set(wordPos, { word_position: wordPos, start_ms: startMs, end_ms: endMs });
      } else {
        byPos.set(wordPos, {
          word_position: wordPos,
          start_ms: Math.min(existing.start_ms, startMs),
          end_ms: Math.max(existing.end_ms, endMs),
        });
      }
    }
  }

  return Array.from(byPos.values()).sort((a, b) => a.word_position - b.word_position);
}

function resolveTimingAudioUrl(rawUrl: string | undefined, reciterId: string, surah: number, ayah: number): string {
  if (rawUrl && rawUrl.trim()) {
    const trimmed = rawUrl.trim();
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return `https://verses.quran.com/${trimmed.replace(/^\/+/, '')}`;
  }
  return getAyahAudioUrl(reciterId, surah, ayah);
}

export function getCachedAyahTimingTrack(
  reciterId: string,
  ayahKey: string
): AyahAudioTimingTrack | null {
  const direct = ayahTimingsCache.get(`${reciterId}:${ayahKey}`);
  if (direct) return direct;
  if (reciterId === 'Alafasy_128kbps' && SURAH_1_ALAFASY_VERIFIED_TIMINGS[ayahKey]) {
    return SURAH_1_ALAFASY_VERIFIED_TIMINGS[ayahKey];
  }
  return null;
}

/**
 * Loads exact reciter word-level timestamp segments for a single Ayah.
 * Uses memory cache + Surah 1 verified bundle first, then Quran.com v4 `/recitations/{id}/by_ayah/{key}`.
 */
export async function loadAyahWordTimings(
  reciterId: string,
  surah: number,
  ayah: number
): Promise<AyahAudioTimingTrack | null> {
  const ayahKey = `${surah}:${ayah}`;
  const cached = getCachedAyahTimingTrack(reciterId, ayahKey);
  if (cached) return cached;

  const reciters = getResolvedReciters();
  const reciter = reciters.find((r) => r.id === reciterId) || reciters[0];
  try {
    const data = await fetchJsonSafe<any>(
      `https://api.quran.com/api/v4/recitations/${reciter.quranComReciterId}/by_ayah/${ayahKey}?fields=segments`
    );
    const file = Array.isArray(data?.audio_files) ? data.audio_files[0] : null;
    if (!file) return null;
    const segments = parseQuranComSegments(file.segments);
    if (segments.length === 0) return null;
    const track: AyahAudioTimingTrack = {
      verse_key: ayahKey,
      audio_url: resolveTimingAudioUrl(file.url, reciterId, surah, ayah),
      segments,
    };
    ayahTimingsCache.set(`${reciterId}:${ayahKey}`, track);
    return track;
  } catch {
    return null;
  }
}

/**
 * Prefetches exact reciter word-level timestamp segments for an entire Surah.
 * Checks R2 manifest timing pack first, then verified Surah 1 cache, then Quran.com v4.
 */
export async function loadSurahWordTimings(
  reciterId: string,
  surah: number,
  ayahCount?: number,
  packBaseUrl?: string
): Promise<Map<string, AyahAudioTimingTrack>> {
  const cacheKey = `${reciterId}:${surah}`;
  const existing = surahTimingsCache.get(cacheKey);
  if (existing) return existing;

  const manifest = await loadTadabburPackManifest(packBaseUrl);
  const reciters = getResolvedReciters(manifest);
  const reciter = reciters.find((r) => r.id === reciterId) || reciters[0];
  const map = new Map<string, AyahAudioTimingTrack>();

  // 1. Check manifest-declared R2 timing pack first (zero-code-change new Qaris / Surahs)
  const manifestTimingUrl = resolveSurahTimingUrl(manifest, reciter, surah, packBaseUrl ?? activePackBaseUrl);
  if (manifestTimingUrl) {
    try {
      const r2Data = await fetchJsonSafe<any>(manifestTimingUrl);
      const ayahsObj = r2Data?.ayahs || r2Data?.tracks || r2Data;
      if (ayahsObj && typeof ayahsObj === 'object') {
        for (const [k, rawTrack] of Object.entries(ayahsObj as Record<string, any>)) {
          if (!k.includes(':') || !rawTrack) continue;
          const segments: ReciterWordSegment[] = Array.isArray(rawTrack.segments)
            ? rawTrack.segments
                .map((s: any) =>
                  Array.isArray(s)
                    ? parseQuranComSegments([s])[0]
                    : {
                        word_position: Number(s.word_position ?? s.pos),
                        start_ms: Number(s.start_ms ?? s.startMs),
                        end_ms: Number(s.end_ms ?? s.endMs),
                      }
                )
                .filter(
                  (s: ReciterWordSegment | undefined): s is ReciterWordSegment =>
                    Boolean(s && Number.isInteger(s.word_position) && s.word_position >= 1 && s.end_ms > s.start_ms)
                )
            : [];
          if (segments.length === 0) continue;
          const [, aStr] = k.split(':');
          const track: AyahAudioTimingTrack = {
            verse_key: k,
            audio_url: resolveTimingAudioUrl(rawTrack.audio_url, reciter.id, surah, Number(aStr) || 1),
            segments,
          };
          map.set(k, track);
          ayahTimingsCache.set(`${reciter.id}:${k}`, track);
        }
      }
      if (map.size > 0) {
        surahTimingsCache.set(cacheKey, map);
        return map;
      }
    } catch {
      // Fall through cleanly to bundled / Quran.com timings
    }
  }

  if (surah === 1 && reciterId === 'Alafasy_128kbps') {
    const preverified = new Map<string, AyahAudioTimingTrack>(
      Object.entries(SURAH_1_ALAFASY_VERIFIED_TIMINGS)
    );
    for (const [k, v] of preverified.entries()) {
      ayahTimingsCache.set(`${reciterId}:${k}`, v);
    }
    surahTimingsCache.set(cacheKey, preverified);
    return preverified;
  }

  const totalPages = Math.max(1, Math.ceil((ayahCount || 50) / 50));

  try {
    const pages = await Promise.all(
      Array.from({ length: totalPages }, (_, idx) =>
        fetchJsonSafe<any>(
          `https://api.quran.com/api/v4/recitations/${reciter.quranComReciterId}/by_chapter/${surah}?fields=segments&per_page=50&page=${idx + 1}`
        ).catch(() => null)
      )
    );

    for (const res of pages) {
      const files = Array.isArray(res?.audio_files) ? res.audio_files : [];
      for (const file of files) {
        const key = String(file?.verse_key || '');
        if (!key) continue;
        const segments = parseQuranComSegments(file.segments);
        if (segments.length === 0) continue;
        const [, aStr] = key.split(':');
        const track: AyahAudioTimingTrack = {
          verse_key: key,
          audio_url: resolveTimingAudioUrl(file.url, reciterId, surah, Number(aStr) || 1),
          segments,
        };
        map.set(key, track);
        ayahTimingsCache.set(`${reciterId}:${key}`, track);
      }
    }

    if (map.size > 0) {
      surahTimingsCache.set(cacheKey, map);
    }
  } catch {
    // Graceful fallback if offline
  }

  return map;
}

export function getAyahAudioUrl(
  reciterId: string,
  surah: number,
  ayah: number,
  packBaseUrl?: string
): string {
  const cached = getCachedAyahTimingTrack(reciterId, `${surah}:${ayah}`);
  if (cached?.audio_url) return cached.audio_url;
  const reciters = getResolvedReciters();
  const reciter = reciters.find((r) => r.id === reciterId) || reciters[0];
  return resolveReciterAudioUrl(reciter, surah, ayah, packBaseUrl ?? activePackBaseUrl);
}

async function fetchJsonSafe<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} loading ${url}`);
  }
  return (await res.json()) as T;
}

export async function loadSurahsMeta(): Promise<SurahMeta[]> {
  if (cachedSurahsMeta) return cachedSurahsMeta;
  const data = await fetchJsonSafe<{ surahs: SurahMeta[] }>('/tadabbur-data/surahs-meta.json');
  cachedSurahsMeta = data.surahs;
  return cachedSurahsMeta;
}

export async function loadFullQuranBundle(): Promise<FullQuranBundle> {
  if (cachedFullQuran) return cachedFullQuran;
  if (!fullQuranPromise) {
    fullQuranPromise = fetchJsonSafe<FullQuranBundle>('/tadabbur-data/quran-kanzuliman-all.json')
      .then((bundle) => {
        cachedFullQuran = bundle;
        return bundle;
      })
      .catch((err) => {
        fullQuranPromise = null;
        throw err;
      });
  }
  return fullQuranPromise;
}

function tokenizeArabicFallback(ayahKey: string, arabicText: string): WordToken[] {
  return tokenizeArabicWordsClean(ayahKey, arabicText);
}

function buildCommentariesForAyah(
  ayahKey: string,
  tafsirs?: Record<string, Record<string, string>>
): CommentaryLayerEntry[] {
  if (!tafsirs) return [];
  const entries: CommentaryLayerEntry[] = [];
  const resolvedTafsirs = getResolvedTafsirs();
  const seenSlugs = new Set<string>();

  for (const meta of resolvedTafsirs) {
    const text = tafsirs[meta.slug]?.[ayahKey];
    if (text && text.trim()) {
      seenSlugs.add(meta.slug);
      entries.push({
        edition_id: meta.slug,
        edition_label: meta.label,
        author: meta.author,
        language: meta.language,
        text: text.trim(),
        revision_id: `manifest-${meta.slug}-v1`,
      });
    }
  }

  // Include any additional Tafsir slugs present inside an R2 Surah pack automatically
  for (const [slug, map] of Object.entries(tafsirs)) {
    if (seenSlugs.has(slug)) continue;
    const text = map?.[ayahKey];
    if (text && text.trim()) {
      entries.push({
        edition_id: slug,
        edition_label: slug.replace(/[-_]+/g, ' '),
        author: 'Verified Tafseer Pack',
        language: /[\u0600-\u06FF]/.test(text) ? 'ar' : 'en',
        text: text.trim(),
        revision_id: `pack-${slug}-v1`,
      });
    }
  }

  return entries;
}

export function composeSurahPack(
  meta: SurahMeta,
  rows: CompactAyahRow[],
  enrichment: SurahEnrichment | null,
  reciterId = EVERYAYAH_RECITERS[0].id
): SurahPackContent {
  const reciters = getResolvedReciters();
  const reciter = reciters.find((r) => r.id === reciterId) || reciters[0];
  const hasIndopak = Boolean(enrichment && Object.keys(enrichment.indopak_by_ayah || {}).length > 0);
  const hasTafsir = Boolean(enrichment && Object.keys(enrichment.tafsirs || {}).length > 0);

  const ayahs: AyahRecord[] = rows.map((row) => {
    const key = `${meta.surah}:${row.a}`;
    const fallbackWords = tokenizeArabicFallback(key, row.ar);
    const enrichedWords = enrichment?.words_by_ayah?.[key];
    const words: WordToken[] =
      enrichedWords && enrichedWords.length > 0
        ? enrichedWords
            .filter((w) => !isNonWordQuranMarker(w.text_uthmani))
            .map((w, idx) => {
              const trimmed = w.text_uthmani.trim();
              const fbBefore = fallbackWords[idx]?.waqf_before;
              const fbAfter = fallbackWords[idx]?.waqf_after;
              const hasLeadingMarker = /^[\u06D6-\u06DC\u06DE\u06E9]/.test(trimmed);
              const hasTrailingMarker = /[\u06D6-\u06DC\u06DE\u06E9]$/.test(trimmed);
              return {
                ...w,
                position: idx + 1,
                id: `${key}:${idx + 1}`,
                // Preserve authentic Tanzil Waqf/Rub-el-Hizb annotations only when not already embedded
                waqf_before:
                  w.waqf_before ??
                  (fbBefore && !hasLeadingMarker && !trimmed.includes(fbBefore)
                    ? fbBefore
                    : undefined),
                waqf_after:
                  w.waqf_after ??
                  (fbAfter && !hasTrailingMarker && !trimmed.includes(fbAfter)
                    ? fbAfter
                    : undefined),
              };
            })
        : fallbackWords;

    return {
      key,
      surah: meta.surah,
      ayah: row.a,
      juz: row.j,
      sajdah_hanafi: row.s === 1,
      text_uthmani: row.ar,
      text_indopak: enrichment?.indopak_by_ayah?.[key],
      words,
      translations: [
        {
          edition_id: 'ur.kanzuliman',
          language: 'ur',
          edition_label: 'Kanzul Iman (Urdu)',
          translator: 'Imam Ahmad Raza Khan Barelvi (Ala Hazrat)',
          text: row.ur,
          revision_id: 'tanzil-ur.kanzuliman-v1',
        },
        {
          edition_id: 'en.ahmedraza',
          language: 'en',
          edition_label: 'Kanzul Iman (English)',
          translator: 'Imam Ahmad Raza Khan (en.ahmedraza)',
          text: row.en,
          revision_id: 'tanzil-en.ahmedraza-v1',
        },
      ],
      commentaries: buildCommentariesForAyah(key, enrichment?.tafsirs),
      shan_e_nuzul: {
        disposition: 'incomplete_review',
      },
      revision_id: `lawaih-quran-s${String(meta.surah).padStart(3, '0')}-v1`,
    };
  });

  return {
    surah: meta.surah,
    name_ar: meta.name_ar,
    name_en: meta.name_en,
    ayah_count: meta.ayah_count,
    revelation_place: meta.revelation_type,
    reviewed_brief: `${meta.name_en} (${meta.meaning_en}) · ${meta.revelation_type} · ${meta.ayah_count} Ayahs · Juz ${
      meta.juz_start === meta.juz_end ? meta.juz_start : `${meta.juz_start}–${meta.juz_end}`
    }. Script: Tanzil Uthmani${hasIndopak ? ' & IndoPak' : ''}. Translation: Kanzul Iman (Imam Ahmad Raza Khan Barelvi).`,
    trust_root: 'release',
    release_sequence: 1,
    revision_id: `lawaih-quran-s${String(meta.surah).padStart(3, '0')}-v1`,
    requires_bismillah_header: meta.requires_bismillah_header,
    bismillah_counted_as_ayah_1: meta.bismillah_counted_as_ayah_1,
    available_scripts: hasIndopak ? ['uthmani', 'indopak'] : ['uthmani'],
    available_editions: [
      {
        edition_id: 'quran-uthmani',
        label: 'Tanzil Uthmani Mushaf (114 Surahs / 6,236 Ayahs)',
        translator: 'Tanzil Project (verbatim license)',
        available: true,
      },
      {
        edition_id: 'ur.kanzuliman',
        label: 'Kanzul Iman (Urdu)',
        translator: 'Imam Ahmad Raza Khan Barelvi (Ala Hazrat)',
        available: true,
      },
      {
        edition_id: 'en.ahmedraza',
        label: 'Kanzul Iman (English)',
        translator: 'Imam Ahmad Raza Khan (en.ahmedraza)',
        available: true,
      },
      {
        edition_id: 'classical-sunni-tafsir',
        label: 'Classical Sunni Tafsir (Jalalayn EN/AR, Nasafi Hanafi, Qurtubi)',
        translator: 'Classical Sunni Authorities (spa5k/tafsir_api)',
        available: hasTafsir,
        unavailable_reason: hasTafsir ? undefined : 'Loading on demand for this Surah',
      },
      {
        edition_id: 'everyayah-recitation',
        label: `Per-Ayah Recitation (${reciter.label})`,
        translator: 'EveryAyah.com',
        available: true,
      },
      {
        edition_id: 'dawateislami-en-2022',
        label: 'Kanzul Iman (Dawat-e-Islami 2022 English PDF) & Khazain-ul-Irfan',
        translator: 'Maktaba-tul-Madina',
        available: false,
        unavailable_reason: 'Requires prior written publisher permission (not auto-scraped)',
      },
    ],
    recitation: {
      reciter_label: reciter.label,
      edition_id: reciter.id,
      stream_allowed: true,
      offline_allowed: false,
      word_repeat_allowed: true,
    },
    ayahs,
  };
}

/**
 * Instant base Surah loader — consults `manifest.json` (R2 or local `/tadabbur-data/`)
 * generically for ANY Surah 1..114 with zero hard-coded Surah #1 assumptions.
 */
export async function loadRealSurahBase(
  surahNumber: number,
  reciterId = EVERYAYAH_RECITERS[0].id,
  packBaseUrl?: string
): Promise<SurahPackContent> {
  const safeNum = Math.max(1, Math.min(114, Math.floor(surahNumber || 1)));
  const [metas, bundle, manifest] = await Promise.all([
    loadSurahsMeta(),
    loadFullQuranBundle(),
    loadTadabburPackManifest(packBaseUrl),
  ]);
  const meta = metas.find((m) => m.surah === safeNum);
  const surahRows = bundle.surahs.find((s) => s.surah === safeNum);
  if (!meta || !surahRows) {
    throw new Error(`Surah ${safeNum} missing from verified Quran bundle`);
  }

  let enrichment = enrichmentCache.get(safeNum) ?? null;
  if (!enrichment) {
    const manifestEnrichmentUrl = resolveSurahEnrichmentUrl(
      manifest,
      safeNum,
      packBaseUrl ?? activePackBaseUrl
    );
    if (manifestEnrichmentUrl) {
      try {
        const fetched = await fetchJsonSafe<SurahEnrichment | SurahPackContent>(
          manifestEnrichmentUrl
        );
        if (fetched && Array.isArray((fetched as SurahPackContent).ayahs)) {
          return fetched as SurahPackContent;
        }
        if (fetched && typeof (fetched as SurahEnrichment).words_by_ayah === 'object') {
          enrichment = fetched as SurahEnrichment;
          enrichmentCache.set(safeNum, enrichment);
        }
      } catch {
        enrichment = null;
      }
    }
  }

  return composeSurahPack(meta, surahRows.ayahs, enrichment, reciterId);
}

function extractTafsirMap(raw: unknown, surahNumber: number): Record<string, string> {
  const out: Record<string, string> = {};
  const list = Array.isArray(raw)
    ? raw
    : Array.isArray((raw as any)?.ayahs)
      ? (raw as any).ayahs
      : [];
  for (const item of list) {
    const ayahNum = Number(item?.ayah ?? item?.ayah_number ?? item?.numberInSurah);
    const txt = String(item?.text || '').trim();
    if (Number.isInteger(ayahNum) && ayahNum >= 1 && txt) {
      out[`${surahNumber}:${ayahNum}`] = txt;
    }
  }
  return out;
}

/**
 * Enriches any Surah 1..114 with word-by-word meanings and classical Sunni Tafsirs.
 * Checks R2 manifest packs first (for zero-code-change Surahs, Tafseers & languages),
 * then falls back to Quran.com v4 + spa5k/tafsir_api for un-cached Surahs.
 */
export async function enrichRealSurah(
  surahNumber: number,
  reciterId = EVERYAYAH_RECITERS[0].id,
  packBaseUrl?: string
): Promise<SurahPackContent> {
  const safeNum = Math.max(1, Math.min(114, Math.floor(surahNumber || 1)));
  if (enrichmentCache.has(safeNum)) {
    return loadRealSurahBase(safeNum, reciterId, packBaseUrl);
  }

  const [metas, bundle, manifest] = await Promise.all([
    loadSurahsMeta(),
    loadFullQuranBundle(),
    loadTadabburPackManifest(packBaseUrl),
  ]);
  const meta = metas.find((m) => m.surah === safeNum);
  const surahRows = bundle.surahs.find((s) => s.surah === safeNum);
  if (!meta || !surahRows) {
    throw new Error(`Surah ${safeNum} not found`);
  }

  // 1. Check manifest-declared Surah enrichment/pack first (works for any Surah 1..114)
  const manifestEnrichmentUrl = resolveSurahEnrichmentUrl(
    manifest,
    safeNum,
    packBaseUrl ?? activePackBaseUrl
  );
  if (manifestEnrichmentUrl) {
    try {
      const fetched = await fetchJsonSafe<SurahEnrichment | SurahPackContent>(
        manifestEnrichmentUrl
      );
      if (fetched && Array.isArray((fetched as SurahPackContent).ayahs)) {
        return fetched as SurahPackContent;
      }
      if (fetched && typeof (fetched as SurahEnrichment).words_by_ayah === 'object') {
        enrichmentCache.set(safeNum, fetched as SurahEnrichment);
        return composeSurahPack(meta, surahRows.ayahs, fetched as SurahEnrichment, reciterId);
      }
    } catch {
      // Fall through cleanly to live enrichment
    }
  }

  const wordsByAyah: Record<string, WordToken[]> = {};
  const indopakByAyah: Record<string, string> = {};
  const tafsirs: Record<string, Record<string, string>> = {};

  // Paginate Quran.com v4 word-by-word (50 verses per page max)
  const totalPages = Math.ceil(meta.ayah_count / 50);
  const wbwTasks = [];
  for (let page = 1; page <= totalPages; page += 1) {
    wbwTasks.push(
      Promise.all([
        fetchJsonSafe<any>(
          `https://api.quran.com/api/v4/verses/by_chapter/${safeNum}?language=en&words=true&word_fields=text_uthmani,text_indopak&per_page=50&page=${page}`
        ),
        fetchJsonSafe<any>(
          `https://api.quran.com/api/v4/verses/by_chapter/${safeNum}?language=ur&words=true&word_fields=text_uthmani,text_indopak&per_page=50&page=${page}`
        ),
      ]).catch(() => null)
    );
  }

  const activeTafsirs = getResolvedTafsirs(manifest);
  const effectiveBase = manifest?.packs_base_url || packBaseUrl || activePackBaseUrl;
  const tafsirTasks = activeTafsirs.map((t) => {
    const url = t.urlTemplate
      ? interpolatePackTemplate(t.urlTemplate, {
          baseUrl: effectiveBase,
          surah: safeNum,
          slug: t.slug,
        })
      : `https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@main/tafsir/${t.slug}/${safeNum}.json`;
    return fetchJsonSafe<unknown>(url)
      .then((raw) => ({ slug: t.slug, map: extractTafsirMap(raw, safeNum) }))
      .catch(() => ({ slug: t.slug, map: {} as Record<string, string> }));
  });

  const [wbwPages, tafsirResults] = await Promise.all([
    Promise.all(wbwTasks),
    Promise.all(tafsirTasks),
  ]);

  for (const pagePair of wbwPages) {
    if (!pagePair) continue;
    const [enRes, urRes] = pagePair;
    const enVerses = enRes?.verses || [];
    const urVerses = urRes?.verses || [];
    for (let i = 0; i < enVerses.length; i += 1) {
      const vEn = enVerses[i];
      const vUr = urVerses[i];
      const key = String(vEn.verse_key || '');
      if (!key) continue;
      const wEn = (vEn.words || []).filter(
        (w: any) =>
          w.char_type_name === 'word' && !isNonWordQuranMarker(String(w.text_uthmani || w.text || ''))
      );
      const wUr = (vUr?.words || []).filter(
        (w: any) =>
          w.char_type_name === 'word' && !isNonWordQuranMarker(String(w.text_uthmani || w.text || ''))
      );
      wordsByAyah[key] = wEn.map((w: any, idx: number) => ({
        id: `${key}:${idx + 1}`,
        position: idx + 1,
        text_uthmani: String(w.text_uthmani || w.text || '').trim(),
        text_indopak: String(w.text_indopak || w.text_uthmani || w.text || '').trim(),
        meaning_en: String(w.translation?.text || '').trim() || undefined,
        meaning_ur: String(wUr[idx]?.translation?.text || '').trim() || undefined,
        transliteration: String(w.transliteration?.text || '').trim() || undefined,
        audio_url: w.audio_url ? `https://verses.quran.com/${w.audio_url}` : undefined,
      }));
      indopakByAyah[key] = wEn
        .map((w: any) => String(w.text_indopak || w.text_uthmani || w.text || '').trim())
        .join(' ');
    }
  }

  for (const res of tafsirResults) {
    if (Object.keys(res.map).length > 0) {
      tafsirs[res.slug] = res.map;
    }
  }

  const enrichment: SurahEnrichment = {
    surah: safeNum,
    words_by_ayah: wordsByAyah,
    indopak_by_ayah: indopakByAyah,
    tafsirs,
  };
  enrichmentCache.set(safeNum, enrichment);
  return composeSurahPack(meta, surahRows.ayahs, enrichment, reciterId);
}

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Stages, SHA-256 verifies, and commits a real Surah pack to offline IndexedDB via TadabburBridge.
 */
export async function installRealSurahOffline(
  bridge: TadabburBridge,
  surahNumber: number,
  reciterId = EVERYAYAH_RECITERS[0].id
): Promise<{ packId: string; bytes: number; pack: SurahPackContent }> {
  const pack = await enrichRealSurah(surahNumber, reciterId);
  const packId = `surah-${String(pack.surah).padStart(3, '0')}-core`;
  const objectKey = `packs/${packId}/v1.json`;
  const encoded = new TextEncoder().encode(JSON.stringify(pack));
  const digest = await sha256HexBytes(encoded);

  const handle = await bridge.storage.beginInstall(packId, 1, encoded.byteLength);
  try {
    await bridge.storage.stage(handle, objectKey, encoded);
    const verified = await bridge.storage.verify(handle, { [objectKey]: digest });
    if (!verified) {
      await bridge.storage.abort(handle);
      throw new Error(`SHA-256 verification failed for ${packId}`);
    }
    await bridge.storage.commit(handle, {
      packId,
      editionSlug: 'kanzul-iman-uthmani-tafsir',
      layerKind: 'core',
      releaseSequence: 1,
      revisionId: pack.revision_id,
      manifestDigest: digest,
      installedAt: new Date().toISOString(),
      bytesInstalled: encoded.byteLength,
    });
    return { packId, bytes: encoded.byteLength, pack };
  } catch (err) {
    await bridge.storage.abort(handle);
    throw err;
  }
}

export async function readOfflineSurahPack(
  bridge: TadabburBridge,
  surahNumber: number
): Promise<SurahPackContent | null> {
  const packId = `surah-${String(surahNumber).padStart(3, '0')}-core`;
  const objectKey = `packs/${packId}/v1.json`;
  const bytes = await bridge.storage.read(objectKey);
  if (!bytes) return null;
  try {
    return JSON.parse(new TextDecoder().decode(bytes)) as SurahPackContent;
  } catch {
    return null;
  }
}

/**
 * Loads an authentic Sunni Hadith collection (Sihah Sittah) from pinned v1.2.0.
 * Strictly strips unverified third-party grade overlays; Arabic Matn & Isnad are primary.
 */
export async function loadHadithBook(
  slug: HadithBookMeta['slug']
): Promise<LoadedHadithBook> {
  const cached = hadithBookCache.get(slug);
  if (cached) return cached;

  const meta = SIHAH_SITTAH_BOOKS.find((b) => b.slug === slug);
  if (!meta) throw new Error(`Unsupported Hadith collection: ${slug}`);

  const url = `https://cdn.jsdelivr.net/gh/AhmedBaset/hadith-json@v1.2.0/db/by_book/the_9_books/${slug}.json`;
  const raw = await fetchJsonSafe<any>(url);

  const chapters: HadithChapter[] = (raw.chapters || []).map((c: any) => ({
    id: Number(c.id),
    arabic: String(c.arabic || '').trim(),
    english: String(c.english || '').trim(),
  }));

  const hadiths: HadithEntry[] = (raw.hadiths || []).map((h: any) => ({
    id: Number(h.id),
    idInBook: Number(h.idInBook ?? h.id),
    chapterId: Number(h.chapterId ?? 0),
    arabic: String(h.arabic || '').trim(),
    englishNarrator: h.english?.narrator ? String(h.english.narrator).trim() : undefined,
    englishText: h.english?.text ? String(h.english.text).trim() : undefined,
  }));

  const loaded: LoadedHadithBook = {
    meta,
    totalHadiths: hadiths.length,
    chapters,
    hadiths,
  };
  hadithBookCache.set(slug, loaded);
  return loaded;
}

/**
 * Builds a live closed-book GuideCorpusSnapshot from ALL 6,236 real Quran ayahs
 * (Tanzil Uthmani + Kanzul Iman Urdu + Kanzul Iman English) plus loaded Classical Sunni Tafsir
 * for the queried reference or keywords.
 */
export async function buildLiveGuideSnapshotForQuery(
  query: string,
  selectedAnchor?: string | null
): Promise<GuideCorpusSnapshot> {
  const [metas, bundle] = await Promise.all([loadSurahsMeta(), loadFullQuranBundle()]);
  const evidence: GuideEvidenceRecord[] = [];
  const metaBySurah = new Map(metas.map((m) => [m.surah, m]));

  const pushAyahEvidence = (surahNum: number, row: CompactAyahRow, tags: string[]) => {
    const key = `${surahNum}:${row.a}`;
    const meta = metaBySurah.get(surahNum);
    const surahTitle = meta ? `${meta.name_en} (${meta.name_ar})` : `Surah ${surahNum}`;
    evidence.push(
      {
        id: `ev_quran_ar_${surahNum}_${row.a}`,
        kind: 'quran',
        locator: key,
        edition_id: 'quran-uthmani',
        edition_label: `Tanzil Uthmani · ${surahTitle}`,
        revision_id: 'tanzil-uthmani-v1',
        status: 'published',
        language: 'ar',
        text: row.ar,
        topic_tags: tags,
      },
      {
        id: `ev_quran_ur_${surahNum}_${row.a}`,
        kind: 'quran',
        locator: key,
        edition_id: 'ur.kanzuliman',
        edition_label: 'Kanzul Iman (Urdu — Imam Ahmad Raza Khan)',
        revision_id: 'tanzil-ur.kanzuliman-v1',
        status: 'published',
        language: 'ur',
        text: row.ur,
        topic_tags: tags,
      },
      {
        id: `ev_quran_en_${surahNum}_${row.a}`,
        kind: 'quran',
        locator: key,
        edition_id: 'en.ahmedraza',
        edition_label: 'Kanzul Iman (English — en.ahmedraza)',
        revision_id: 'tanzil-en.ahmedraza-v1',
        status: 'published',
        language: 'en',
        text: row.en,
        topic_tags: tags,
      }
    );

    const enr = enrichmentCache.get(surahNum);
    if (enr?.tafsirs) {
      const jalEn = enr.tafsirs['tafsir-al-jalalayn']?.[key];
      if (jalEn) {
        evidence.push({
          id: `ev_tafsir_jalalayn_en_${surahNum}_${row.a}`,
          kind: 'tafsir',
          locator: key,
          edition_id: 'tafsir-al-jalalayn',
          edition_label: 'Tafsir al-Jalalayn (Classical Sunni — EN)',
          revision_id: 'spa5k-jalalayn-v1',
          status: 'published',
          language: 'en',
          text: jalEn,
          topic_tags: tags,
        });
      }
      const nasafiAr = enr.tafsirs['tafsir-al-nasafi']?.[key];
      if (nasafiAr) {
        evidence.push({
          id: `ev_tafsir_nasafi_ar_${surahNum}_${row.a}`,
          kind: 'tafsir',
          locator: key,
          edition_id: 'tafsir-al-nasafi',
          edition_label: 'Tafsir al-Nasafi (Classical Hanafi/Maturidi — AR)',
          revision_id: 'spa5k-nasafi-v1',
          status: 'published',
          language: 'ar',
          text: nasafiAr.slice(0, 700),
          topic_tags: tags,
        });
      }
    }
  };

  // 1. Exact reference in query (e.g. "2:255" or "۱:۵" or "36:1")
  const parsed = parseAyahReference(query);
  if (parsed && parsed.valid) {
    const s = bundle.surahs.find((x) => x.surah === parsed.surah);
    const row = s?.ayahs.find((a) => a.a === parsed.ayah);
    if (row) {
      // Load classical Sunni tafsir for that surah if not cached yet (best-effort)
      if (!enrichmentCache.has(parsed.surah)) {
        try {
          await enrichRealSurah(parsed.surah);
        } catch {
          // keep base verified Quran even if offline
        }
      }
      pushAyahEvidence(parsed.surah, row, ['exact']);
    }
  }

  // 2. Also include currently selected anchor if present
  if (selectedAnchor) {
    const anc = parseAyahReference(selectedAnchor);
    if (anc && anc.valid && (!parsed || anc.canonical !== parsed.canonical)) {
      const s = bundle.surahs.find((x) => x.surah === anc.surah);
      const row = s?.ayahs.find((a) => a.a === anc.ayah);
      if (row) pushAyahEvidence(anc.surah, row, ['anchor']);
    }
  }

  // 3. Full-text lexical search across all 6,236 verified ayahs (EN, UR, AR)
  const norm = normalizeRomanUrdu(query);
  const rawTokens = normalizeDigits(query)
    .toLowerCase()
    .split(/[^a-z0-9\u0600-\u06FF]+/u)
    .filter((t) => t.length >= 3 && !['the', 'and', 'what', 'does', 'quran', 'say', 'about', 'surah', 'ayah', 'verse', 'explain', 'meaning'].includes(t));

  const searchTokens = Array.from(
    new Set([
      ...rawTokens,
      ...norm
        .split(/[^a-z0-9\u0600-\u06FF]+/u)
        .filter((t) => t.length >= 3 && !['the', 'and', 'what', 'does', 'quran', 'say', 'about', 'surah', 'ayah', 'verse', 'explain', 'meaning'].includes(t)),
    ])
  );

  if (searchTokens.length > 0) {
    const scored: Array<{ surah: number; row: CompactAyahRow; score: number; matchedTokens: string[] }> = [];
    for (const s of bundle.surahs) {
      for (const row of s.ayahs) {
        const hayEn = row.en.toLowerCase();
        const hayUr = row.ur;
        const hayAr = row.ar;
        let score = 0;
        const matched: string[] = [];
        for (const tok of searchTokens) {
          if (hayEn.includes(tok) || hayUr.includes(tok) || hayAr.includes(tok)) {
            score += 1;
            matched.push(tok);
          }
        }
        if (score > 0) {
          scored.push({ surah: s.surah, row, score, matchedTokens: matched });
        }
      }
    }
    scored.sort((a, b) => b.score - a.score);
    const topMatches = scored.slice(0, 4);
    for (const m of topMatches) {
      const already = evidence.some((e) => e.locator === `${m.surah}:${m.row.a}`);
      if (!already) {
        pushAyahEvidence(m.surah, m.row, m.matchedTokens);
      }
    }
  }

  return {
    corpus_version: 'lawaih-real-quran-v1 (114 Surahs · 6,236 Ayahs)',
    coverage_summary:
      'Complete Quran (114 Surahs / 6,236 Ayahs): Tanzil Uthmani + Kanzul Iman Urdu & English + Classical Sunni Tafsir (Jalalayn, Nasafi, Qurtubi). Personal Fiqh Masail require a qualified Sunni Hanafi Mufti.',
    offline_freshness_label: 'Verified local 114-Surah Quran bundle',
    fiqh_enabled: false,
    hadith_enabled: false,
    evidence,
    approved_answers: [],
    queued_topics: ['masail:fasting', 'masail:zakat', 'masail:prayer'],
  };
}
