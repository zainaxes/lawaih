/**
 * Taffarus Tadabbur — Quran Pillar Phase 4 (Final)
 * 100% Cloudflare R2-Only Runtime Surah Pack Loader (`tadabbur-storage`)
 * (`src/modules/tadabbur/quran/services/quranR2Loader.ts`)
 *
 * Security & Offline Guarantees:
 *  - ZERO third-party API calls (`quran.com`, `everyayah.com`, `jsdelivr.net`,
 *    `tarteel.ai`, `altafsir.com` are hard-rejected at URL resolution time).
 *  - Transparently inflates `.json.gz` via `DecompressionStream('gzip')` when raw gzip
 *    bytes are served, or parses plain JSON when CDN already inflated Content-Encoding.
 *  - Cache-first strategy backed by `quranOfflineDb` (`lawaih_tadabbur_quran_r2_v1`).
 *  - Seamless Airplane-Mode fallback to bundled `quran-kanzuliman-all.json` so all
 *    114 Surahs / 6,236 ayahs remain readable offline even before R2 caching.
 *  - Bandwidth-smart `downloadSurahForOffline` downloads ONLY the active `contentLanguage`
 *    primary Tafsir pack alongside Core + Qari audio segments.
 */

import type { ContentLanguageCode } from '../../../language/types/language.types';
import {
  quranOfflineDb,
  type QuranOfflineDb,
} from '../storage/quranOfflineDb';
import type {
  QuranAudioSegmentPack,
  QuranCoreAyah,
  QuranCoreSurahPack,
  QuranR2Manifest,
  QuranTafsirPdfRef,
  QuranTafsirRenderMode,
  QuranTafsirSurahPack,
  QuranWordToken,
} from '../types/r2QuranPack.types';

import { getSurahNameMetadata } from '../data/surahNamesTable';

export const DEFAULT_R2_PUBLIC_BASE_URL =
  'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev';

export const DEFAULT_QARI_SLUG = 'al-husary-murattal';

const FORBIDDEN_THIRD_PARTY_DOMAINS: readonly string[] = [
  'quran.com',
  'qurancdn.com',
  'everyayah.com',
  'jsdelivr.net',
  'tarteel.ai',
  'altafsir.com',
  'alquran.cloud',
];

const HANAFI_SAJDAH_KEYS: ReadonlySet<string> = new Set<string>([
  '7:206',
  '13:15',
  '16:50',
  '17:109',
  '19:58',
  '22:18',
  '25:60',
  '27:26',
  '32:15',
  '38:24',
  '41:38',
  '53:62',
  '84:21',
  '96:19',
]);

export const VERIFIED_RUNTIME_TAFSIR_SLUGS: ReadonlySet<string> = new Set<string>([
  'ur-khazain-ul-irfan',
  'ur-noor-ul-irfan',
  'ur-sirat-ul-jinan',
  'en-al-jalalayn',
  'ar-tafsir-al-jalalayn',
  'tafsir-al-nasafi',
  'ar-tafseer-al-qurtubi',
  'ar-asbab-wahidi',
  'en-asbab-wahidi',
]);

export interface BundledKanzulImanAyah {
  a: number;
  j: number;
  s: number;
  ar: string;
  ur: string;
  en: string;
}

export interface BundledKanzulImanSurah {
  surah: number;
  ayahs: BundledKanzulImanAyah[];
}

export interface BundledKanzulImanDataset {
  version?: string;
  editions?: Record<string, string>;
  surahs: BundledKanzulImanSurah[];
}

export type BundledCoreFallbackSource =
  | BundledKanzulImanDataset
  | QuranCoreSurahPack
  | (() =>
      | BundledKanzulImanDataset
      | QuranCoreSurahPack
      | null
      | Promise<BundledKanzulImanDataset | QuranCoreSurahPack | null>);

export interface QuranR2LoaderOptions {
  /** Override R2 public endpoint (still strictly validated against forbidden third-party domains). */
  baseUrl?: string;
  /** Override IndexedDB store (defaults to `quranOfflineDb`). */
  db?: QuranOfflineDb;
  /** Override `fetch` implementation for deterministic testing. */
  fetchImpl?: typeof fetch;
  /** Optional `AbortSignal` for cancelling superseded requests on rapid Surah switches. */
  signal?: AbortSignal;
  /** Bypass cache read and refresh from R2 (defaults to false). */
  forceRefresh?: boolean;
}

export interface ResolvedAyahTafsirEntry {
  verseKey: string;
  canonicalKey: string;
  renderMode: QuranTafsirRenderMode;
  textHtml: string;
  pdfRef?: QuranTafsirPdfRef;
  ayahKeys: string[];
  footnoteNumbers: string[];
  qualityScore?: number;
}

export interface DownloadSurahOfflineResult {
  surahNumber: number;
  qariSlug: string;
  downloadedTafsirSlug: string;
  corePack: QuranCoreSurahPack | null;
  tafsirPack: QuranTafsirSurahPack | null;
  audioSegments: QuranAudioSegmentPack | null;
}

function padSurah(surahNumber: number): string {
  if (!Number.isInteger(surahNumber) || surahNumber < 1 || surahNumber > 114) {
    throw new Error(`Invalid Surah number "${surahNumber}". Expected integer 1..114.`);
  }
  return String(surahNumber).padStart(3, '0');
}

function isRuntimeOffline(): boolean {
  if (
    typeof globalThis !== 'undefined' &&
    'navigator' in globalThis &&
    globalThis.navigator &&
    typeof globalThis.navigator.onLine === 'boolean'
  ) {
    return globalThis.navigator.onLine === false;
  }
  return false;
}

function readConfiguredBaseUrl(): string {
  const metaEnv = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  )?.env;
  if (metaEnv?.VITE_QURAN_R2_BASE_URL) return metaEnv.VITE_QURAN_R2_BASE_URL;
  if (metaEnv?.VITE_R2_PUBLIC_BASE_URL) return metaEnv.VITE_R2_PUBLIC_BASE_URL;
  if (metaEnv?.EXPO_PUBLIC_R2_PUBLIC_BASE_URL) return metaEnv.EXPO_PUBLIC_R2_PUBLIC_BASE_URL;
  if (metaEnv?.EXPO_PUBLIC_TADABBUR_R2_BASE_URL) return metaEnv.EXPO_PUBLIC_TADABBUR_R2_BASE_URL;
  if (typeof process !== 'undefined' && process.env) {
    if (process.env.VITE_QURAN_R2_BASE_URL) return process.env.VITE_QURAN_R2_BASE_URL;
    if (process.env.VITE_R2_PUBLIC_BASE_URL) return process.env.VITE_R2_PUBLIC_BASE_URL;
    if (process.env.EXPO_PUBLIC_R2_PUBLIC_BASE_URL) return process.env.EXPO_PUBLIC_R2_PUBLIC_BASE_URL;
    if (process.env.EXPO_PUBLIC_TADABBUR_R2_BASE_URL) return process.env.EXPO_PUBLIC_TADABBUR_R2_BASE_URL;
    if (process.env.R2_PUBLIC_BASE_URL) return process.env.R2_PUBLIC_BASE_URL;
  }
  return DEFAULT_R2_PUBLIC_BASE_URL;
}

function assertNotForbiddenHost(url: URL): void {
  const host = url.hostname.toLowerCase();
  for (const forbidden of FORBIDDEN_THIRD_PARTY_DOMAINS) {
    if (host === forbidden || host.endsWith(`.${forbidden}`)) {
      throw new Error(
        `R2-Only Policy Violation: forbidden third-party host "${host}" is blocked. Only tadabbur-storage R2 URLs are allowed.`
      );
    }
  }
}

/**
 * Returns the validated `R2_PUBLIC_BASE_URL` (stripped of trailing slash).
 * Hard-rejects any forbidden third-party Quran/CDN domain.
 */
export function getR2PublicBaseUrl(overrideBaseUrl?: string): string {
  const raw = (overrideBaseUrl ?? readConfiguredBaseUrl()).trim();
  const parsed = new URL(raw);
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Invalid R2 base URL protocol: "${parsed.protocol}".`);
  }
  assertNotForbiddenHost(parsed);
  return parsed.toString().replace(/\/+$/, '');
}

/**
 * Builds an absolute URL strictly scoped to `R2_PUBLIC_BASE_URL` for a relative R2 object key.
 * Rejects absolute URLs, path traversal (`..`), and forbidden third-party domains.
 */
export function buildSafeR2Url(r2Key: string, overrideBaseUrl?: string): string {
  const cleanedKey = String(r2Key ?? '').trim().replace(/^\/+/, '');
  if (!cleanedKey) {
    throw new Error('R2 key must be a non-empty relative path.');
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(cleanedKey) || cleanedKey.includes('..')) {
    throw new Error(`Unsafe R2 key "${r2Key}": external URLs and path traversal are forbidden.`);
  }

  const base = getR2PublicBaseUrl(overrideBaseUrl);
  const baseOrigin = new URL(base).origin;
  const finalUrl = new URL(`${base}/${cleanedKey}`);
  assertNotForbiddenHost(finalUrl);

  if (finalUrl.origin !== baseOrigin) {
    throw new Error(
      `R2-Only Origin Mismatch: resolved "${finalUrl.origin}" does not match "${baseOrigin}".`
    );
  }

  return finalUrl.toString();
}

/**
 * Maps active content language to its primary verified Ahl-us-Sunnah Tafsir edition.
 *  - `'ur'` -> `'ur-khazain-ul-irfan'`
 *  - `'en'` -> `'en-al-jalalayn'`
 *  - `'ar'` -> `'tafsir-al-nasafi'`
 */
export function getDefaultTafsirSlugForLanguage(
  lang: ContentLanguageCode | 'ar' | string
): string {
  const normalized = String(lang ?? 'en').trim().toLowerCase();
  if (normalized === 'ur') return 'ur-khazain-ul-irfan';
  if (normalized === 'ar') return 'tafsir-al-nasafi';
  return 'en-al-jalalayn';
}

function isGzipMagicBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function gunzipBytes(bytes: Uint8Array): Promise<string> {
  if (typeof DecompressionStream !== 'function') {
    throw new Error('DecompressionStream("gzip") is unavailable in this runtime.');
  }
  const stream = new DecompressionStream('gzip');
  const writer = stream.writable.getWriter();
  const writePromise = writer.write(bytes as unknown as BufferSource).then(() => writer.close());

  const reader = stream.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalLength = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      totalLength += value.byteLength;
    }
  }

  await writePromise;

  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }

  return new TextDecoder('utf-8').decode(merged);
}

/**
 * Transparently decodes either CDN-decompressed JSON or raw `.json.gz` bytes.
 */
export async function decodeJsonOrGzipResponse<T>(response: Response): Promise<T> {
  const buffer = await response.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  const jsonText = isGzipMagicBytes(bytes)
    ? await gunzipBytes(bytes)
    : new TextDecoder('utf-8').decode(bytes);

  return JSON.parse(jsonText) as T;
}

async function fetchR2JsonOrGzip<T>(
  r2Key: string,
  options: QuranR2LoaderOptions = {}
): Promise<T> {
  const url = buildSafeR2Url(r2Key, options.baseUrl);
  const fetchFn = options.fetchImpl ?? globalThis.fetch;
  if (typeof fetchFn !== 'function') {
    throw new Error('Global fetch implementation is unavailable.');
  }

  const response = await fetchFn(url, {
    method: 'GET',
    signal: options.signal,
    headers: {
      Accept: 'application/json',
    },
  });

  if (!response.ok) {
    throw new Error(`R2 fetch failed (${response.status}) for "${r2Key}".`);
  }

  return decodeJsonOrGzipResponse<T>(response);
}

function isCoreSurahPack(value: unknown): value is QuranCoreSurahPack {
  return (
    Boolean(value) &&
    typeof value === 'object' &&
    'schemaVersion' in (value as Record<string, unknown>) &&
    Array.isArray((value as { ayahs?: unknown }).ayahs)
  );
}

/**
 * Converts a Surah from the offline-bundled `quran-kanzuliman-all.json` into a valid
 * `QuranCoreSurahPack` so all 114 Surahs / 6,236 ayahs are ALWAYS readable in Airplane Mode.
 */
export function convertBundledSurahToCorePack(
  dataset: BundledKanzulImanDataset,
  surahNumber: number
): QuranCoreSurahPack | null {
  const surahRec = dataset.surahs?.find((s) => s.surah === surahNumber);
  if (!surahRec || !Array.isArray(surahRec.ayahs) || surahRec.ayahs.length === 0) {
    return null;
  }

  const juzSet = new Set<number>();
  const hanafiSajdahAyahs: number[] = [];

  const ayahs: QuranCoreAyah[] = surahRec.ayahs.map((row) => {
    const verseKey = `${surahNumber}:${row.a}`;
    const isSajdah = HANAFI_SAJDAH_KEYS.has(verseKey);
    if (isSajdah) hanafiSajdahAyahs.push(row.a);
    const juz = Number.isInteger(row.j) && row.j >= 1 ? row.j : 1;
    juzSet.add(juz);

    const rawWords = String(row.ar ?? '')
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const words: QuranWordToken[] = rawWords.map((w, idx) => ({
      position: idx + 1,
      location: `${surahNumber}:${row.a}:${idx + 1}`,
      textUthmani: w,
      textIndopak: w,
    }));

    return {
      ayahNumber: row.a,
      verseKey,
      textUthmani: row.ar,
      textIndopak: row.ar,
      translationUr: row.ur,
      translationEn: row.en,
      pageIndopak15: Math.min(610, Math.max(1, juz * 20)),
      pageMadani: Math.min(604, Math.max(1, juz * 20)),
      juzNumber: juz,
      hizbNumber: Math.min(60, Math.max(1, juz * 2 - 1)),
      isHanafiSajdah: isSajdah,
      words,
    };
  });

  const meta = getSurahNameMetadata(surahNumber);

  return {
    schemaVersion: '1.0',
    sourceMode: 'bundled_fallback',
    id: surahNumber,
    surahPadded: padSurah(surahNumber),
    nameArabic: meta.nameArabic,
    nameSimple: meta.nameSimple,
    revelationPlace: meta.revelationPlace,
    ayahCount: ayahs.length,
    juzNumbers: Array.from(juzSet).sort((a, b) => a - b),
    hanafiSajdahAyahs,
    editions: {
      uthmani: dataset.editions?.arabic ?? 'quran-uthmani',
      indopak: 'bundled-kanzuliman-fallback',
      translationUr: dataset.editions?.urdu ?? 'ur.kanzuliman',
      translationEn: dataset.editions?.english ?? 'en.ahmedraza',
    },
    ayahs,
  };
}

async function resolveBundledCoreFallback(
  surahNumber: number,
  bundledFallback?: BundledCoreFallbackSource
): Promise<QuranCoreSurahPack | null> {
  if (!bundledFallback) return null;
  try {
    const resolved =
      typeof bundledFallback === 'function' ? await bundledFallback() : bundledFallback;
    if (!resolved) return null;
    if (isCoreSurahPack(resolved)) {
      return resolved.id === surahNumber ? resolved : null;
    }
    return convertBundledSurahToCorePack(resolved, surahNumber);
  } catch {
    return null;
  }
}

/**
 * Loads the master Quran R2 manifest (`quran/manifest.json`) with cache-first behavior.
 */
export async function loadQuranManifest(
  options: QuranR2LoaderOptions = {}
): Promise<QuranR2Manifest | null> {
  const db = options.db ?? quranOfflineDb;

  if (!options.forceRefresh) {
    const cached = await db.getManifest();
    if (cached) return cached;
  }

  if (isRuntimeOffline()) {
    return db.getManifest();
  }

  try {
    const manifest = await fetchR2JsonOrGzip<QuranR2Manifest>('quran/manifest.json', options);
    await db.putManifest(manifest);
    return manifest;
  } catch {
    return db.getManifest();
  }
}

/**
 * Loads a Surah Core Pack (`quran/core/{001..114}.json.gz`) cache-first from `quranOfflineDb`.
 * In Airplane Mode or R2 failure, falls back cleanly to bundled `quran-kanzuliman-all.json`
 * so all 114 Surahs / 6,236 ayahs are ALWAYS readable offline.
 */
export async function loadSurahCorePack(
  surahNumber: number,
  bundledFallback?: BundledCoreFallbackSource,
  options: QuranR2LoaderOptions = {}
): Promise<QuranCoreSurahPack | null> {
  const padded = padSurah(surahNumber);
  const db = options.db ?? quranOfflineDb;

  if (!options.forceRefresh) {
    const cached = await db.getCorePack(surahNumber);
    if (cached) return cached;
  }

  if (isRuntimeOffline()) {
    return resolveBundledCoreFallback(surahNumber, bundledFallback);
  }

  try {
    const pack = await fetchR2JsonOrGzip<QuranCoreSurahPack>(
      `quran/core/${padded}.json.gz`,
      options
    );
    await db.putCorePack(pack);
    return pack;
  } catch {
    const fallback = await resolveBundledCoreFallback(surahNumber, bundledFallback);
    if (fallback) return fallback;
    return db.getCorePack(surahNumber);
  }
}

/**
 * Loads Qari word-level audio timing segments (`quran/audio/{qariSlug}/segments/{001..114}.json.gz`)
 * strictly from R2 with IndexedDB cache-first reuse.
 */
export async function loadSurahAudioSegments(
  qariSlug: string,
  surahNumber: number,
  options: QuranR2LoaderOptions = {}
): Promise<QuranAudioSegmentPack | null> {
  const padded = padSurah(surahNumber);
  const cleanQari = String(qariSlug ?? DEFAULT_QARI_SLUG).trim().toLowerCase();
  const db = options.db ?? quranOfflineDb;

  if (!options.forceRefresh) {
    const cached = await db.getAudioSegments(cleanQari, surahNumber);
    if (cached) return cached;
  }

  if (isRuntimeOffline()) {
    return null;
  }

  try {
    const pack = await fetchR2JsonOrGzip<QuranAudioSegmentPack>(
      `quran/audio/${cleanQari}/segments/${padded}.json.gz`,
      options
    );
    // Validate audioR2Key is relative and strictly free of third-party external URLs
    buildSafeR2Url(pack.audioR2Key, options.baseUrl);
    await db.putAudioSegments(pack);
    return pack;
  } catch {
    return null;
  }
}

/**
 * Loads a verified Ahl-us-Sunnah Tafsir or Imam al-Wahidi Asbab al-Nuzul Surah pack
 * (`quran/tafsir/{editionSlug}/{001..114}.json.gz`) strictly from R2 with IndexedDB caching.
 */
export async function loadSurahTafsirPack(
  editionSlug: string,
  surahNumber: number,
  options: QuranR2LoaderOptions = {}
): Promise<QuranTafsirSurahPack | null> {
  const padded = padSurah(surahNumber);
  const cleanSlug = String(editionSlug ?? '').trim().toLowerCase();

  if (!VERIFIED_RUNTIME_TAFSIR_SLUGS.has(cleanSlug)) {
    throw new Error(
      `Sunni Tafsir Runtime Allowlist Violation: edition "${editionSlug}" is not permitted.`
    );
  }

  const db = options.db ?? quranOfflineDb;

  if (!options.forceRefresh) {
    const cached = await db.getTafsirPack(cleanSlug, surahNumber);
    if (cached) return cached;
  }

  if (isRuntimeOffline()) {
    return null;
  }

  try {
    const pack = await fetchR2JsonOrGzip<QuranTafsirSurahPack>(
      `quran/tafsir/${cleanSlug}/${padded}.json.gz`,
      options
    );
    await db.putTafsirPack(pack);
    return pack;
  } catch {
    return null;
  }
}

/**
 * Transparently resolves an ayah's Tafsir entry, following group pointers (`pack.pointers[verseKey]`
 * -> `pack.entries[targetKey]`) and preserving `renderMode` (`verbatim_text` | `pdf_page_fallback`),
 * `pdfRef`, `ayahKeys`, and `footnoteNumbers`.
 */
export function resolveAyahTafsirEntry(
  pack: QuranTafsirSurahPack | null | undefined,
  verseKey: string
): ResolvedAyahTafsirEntry | null {
  if (!pack || !verseKey) return null;
  const trimmedKey = String(verseKey).trim();
  if (!trimmedKey) return null;

  const canonicalKey = pack.pointers?.[trimmedKey] ?? trimmedKey;
  const entry = pack.entries?.[canonicalKey];
  if (!entry) return null;

  return {
    verseKey: trimmedKey,
    canonicalKey,
    renderMode: entry.renderMode ?? 'verbatim_text',
    textHtml: entry.textHtml ?? '',
    ...(entry.pdfRef ? { pdfRef: entry.pdfRef } : {}),
    ayahKeys: Array.isArray(entry.ayahKeys) ? [...entry.ayahKeys] : [canonicalKey],
    footnoteNumbers: Array.isArray(entry.footnoteNumbers) ? [...entry.footnoteNumbers] : [],
    ...(typeof entry.qualityScore === 'number' ? { qualityScore: entry.qualityScore } : {}),
  };
}

/**
 * Bandwidth-Smart Offline Surah Download:
 * Downloads ONLY:
 *  1. Core Surah Pack (`quran/core/{001..114}.json.gz`)
 *  2. Qari Audio Segments (`quran/audio/{qariSlug}/segments/{001..114}.json.gz`)
 *  3. Active `contentLanguage` primary Tafsir pack (`ur` -> `ur-khazain-ul-irfan`,
 *     `en` -> `en-al-jalalayn`, `ar` -> `tafsir-al-nasafi`)
 * Never downloads secondary-language Tafsir packs unrequested.
 */
export async function downloadSurahForOffline(
  surahNumber: number,
  activeContentLang: ContentLanguageCode | 'ar',
  qariSlug: string = DEFAULT_QARI_SLUG,
  options: QuranR2LoaderOptions = {}
): Promise<DownloadSurahOfflineResult> {
  const downloadedTafsirSlug = getDefaultTafsirSlugForLanguage(activeContentLang);

  const [corePack, audioSegments, tafsirPack] = await Promise.all([
    loadSurahCorePack(surahNumber, undefined, options),
    loadSurahAudioSegments(qariSlug, surahNumber, options),
    loadSurahTafsirPack(downloadedTafsirSlug, surahNumber, options),
  ]);

  return {
    surahNumber,
    qariSlug,
    downloadedTafsirSlug,
    corePack,
    tafsirPack,
    audioSegments,
  };
}
