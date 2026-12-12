/**
 * Taffarus Tadabbur — Quran R2-First Reader Adapter
 * (`src/modules/tadabbur/quran/services/quranR2Adapter.ts`)
 *
 * Bridges `quranR2Loader.ts` (`QuranCoreSurahPack` + `QuranAudioSegmentPack` from
 * Cloudflare R2 + IndexedDB offline cache) into the `SurahPackContent` model consumed
 * by `TadabburQuranReader.tsx`, while tracking honest fallback state (`usingFallback`)
 * so the UI NEVER silently pretends bundled fallback data came from live R2.
 */

import { tokenizeArabicWordsClean } from '../../mushafPagination';
import {
  EVERYAYAH_RECITERS,
  loadRealSurahBase,
} from '../../realCorpusService';
import type { AyahRecord, SurahPackContent, WordToken } from '../../types';
import { getSurahNameMetadata } from '../data/surahNamesTable';
import type {
  QuranAudioSegmentPack,
  QuranCoreSourceMode,
  QuranCoreSurahPack,
} from '../types/r2QuranPack.types';
import {
  DEFAULT_QARI_SLUG,
  buildSafeR2Url,
  getR2PublicBaseUrl,
  loadSurahAudioSegments,
  loadSurahCorePack,
  type BundledKanzulImanDataset,
  type QuranR2LoaderOptions,
} from './quranR2Loader';

export interface LoadQuranSurahR2FirstOptions {
  /** Optional R2 base URL override (only absolute http/https URLs are forwarded to R2 loader). */
  packBaseUrl?: string;
  /** Force a fresh R2 network attempt (used by Retry button). */
  forceRefresh?: boolean;
  /** Optional loader overrides for unit tests. */
  loaderOptions?: QuranR2LoaderOptions;
  /** Optional custom bundled dataset loader override for tests. */
  loadBundledDataset?: () => Promise<BundledKanzulImanDataset | null>;
  /** Optional fallback loader when both R2 and bundled dataset are unavailable. */
  fallbackLegacyLoader?: typeof loadRealSurahBase;
}

export interface LoadQuranSurahR2FirstResult {
  pack: SurahPackContent;
  sourceMode: QuranCoreSourceMode;
  usingFallback: boolean;
  fallbackReason: string | null;
}

const RECITER_TO_QARI_SLUG: Readonly<Record<string, string>> = {
  Husary_128kbps: 'al-husary-murattal',
  Alafasy_128kbps: 'mishary-alafasy',
  Abdul_Basit_Murattal_192kbps: 'abdul-basit-murattal',
};

let cachedBundledDatasetPromise: Promise<BundledKanzulImanDataset | null> | null = null;

function mapReciterIdToQariSlug(reciterId: string): string {
  return RECITER_TO_QARI_SLUG[reciterId] ?? DEFAULT_QARI_SLUG;
}

function resolveR2OverrideBaseUrl(packBaseUrl?: string): string | undefined {
  const trimmed = String(packBaseUrl ?? '').trim();
  if (!trimmed) return undefined;
  if (!/^https?:\/\//i.test(trimmed)) return undefined;
  try {
    const parsed = new URL(trimmed);
    // Avoid routing R2 fetches to localhost dev origin where `/quran/core/*.json.gz` does not live
    if (
      parsed.hostname === 'localhost' ||
      parsed.hostname === '127.0.0.1' ||
      parsed.hostname === '0.0.0.0'
    ) {
      return undefined;
    }
    return getR2PublicBaseUrl(trimmed);
  } catch {
    return undefined;
  }
}

async function fetchDefaultBundledDataset(): Promise<BundledKanzulImanDataset | null> {
  if (cachedBundledDatasetPromise) return cachedBundledDatasetPromise;
  if (typeof globalThis.fetch !== 'function') return null;

  cachedBundledDatasetPromise = (async () => {
    try {
      const res = await globalThis.fetch('/tadabbur-data/quran-kanzuliman-all.json');
      if (!res.ok) return null;
      const contentType = (res.headers.get('content-type') || '').toLowerCase();
      if (!contentType.includes('application/json') && !contentType.includes('text/plain')) {
        return null;
      }
      return (await res.json()) as BundledKanzulImanDataset;
    } catch {
      return null;
    }
  })();

  const result = await cachedBundledDatasetPromise;
  if (!result) {
    cachedBundledDatasetPromise = null;
  }
  return result;
}

/**
 * Converts a `QuranCoreSurahPack` (from R2 or bundled fallback) into `SurahPackContent`
 * expected by `TadabburQuranReader.tsx`, preserving clean word positions, Hanafi Sajdah
 * metadata, and optional R2 word-level Qari audio timings.
 */
export function convertR2CorePackToSurahPackContent(
  corePack: QuranCoreSurahPack,
  reciterId: string,
  audioSegments?: QuranAudioSegmentPack | null,
  r2BaseUrl?: string
): SurahPackContent {
  const meta = getSurahNameMetadata(corePack.id);
  const reciter = EVERYAYAH_RECITERS.find((r) => r.id === reciterId) ?? EVERYAYAH_RECITERS[0];

  let r2AudioUrl: string | undefined;
  if (audioSegments?.audioR2Key) {
    try {
      r2AudioUrl = buildSafeR2Url(audioSegments.audioR2Key, r2BaseUrl);
    } catch {
      r2AudioUrl = undefined;
    }
  }

  const ayahs: AyahRecord[] = corePack.ayahs.map((row) => {
    const cleanWords = tokenizeArabicWordsClean(row.verseKey, row.textUthmani);
    const segmentMap = new Map<number, readonly [number, number]>();
    const ayahTiming = audioSegments?.ayahs?.[row.verseKey];
    if (ayahTiming && Array.isArray(ayahTiming.segments)) {
      for (const [pos, startMs, endMs] of ayahTiming.segments) {
        segmentMap.set(pos, [startMs, endMs]);
      }
    }

    const words: WordToken[] = cleanWords.map((w, idx) => {
      const r2Word = row.words?.[idx];
      const seg = segmentMap.get(w.position);
      return {
        ...w,
        text_indopak: r2Word?.textIndopak ?? w.text_indopak,
        ...(seg
          ? {
              timing: {
                start_ms: seg[0],
                end_ms: seg[1],
                word_playback_enabled: true,
              },
            }
          : {}),
      };
    });

    const revisionId = `r2-core-v${corePack.schemaVersion}-${corePack.sourceMode}`;

    return {
      key: row.verseKey,
      surah: corePack.id,
      ayah: row.ayahNumber,
      juz: row.juzNumber,
      sajdah_hanafi: row.isHanafiSajdah,
      text_uthmani: row.textUthmani,
      text_indopak: row.textIndopak,
      words,
      translations: [
        {
          edition_id: corePack.editions?.translationUr || 'ur.kanzuliman',
          language: 'ur',
          edition_label: 'کنز الایمان (Kanz-ul-Iman)',
          translator: 'Imam Ahmad Raza Khan',
          text: row.translationUr,
          revision_id: revisionId,
        },
        {
          edition_id: corePack.editions?.translationEn || 'en.ahmedraza',
          language: 'en',
          edition_label: 'Kanz-ul-Iman (English)',
          translator: 'Imam Ahmad Raza Khan (trans. Prof. Shah Faridul Haque)',
          text: row.translationEn,
          revision_id: revisionId,
        },
      ],
      commentaries: [],
      shan_e_nuzul: {
        disposition: 'incomplete_review',
      },
      revision_id: revisionId,
    };
  });

  const hasDistinctIndopak = corePack.ayahs.some(
    (a) => Boolean(a.textIndopak) && a.textIndopak !== a.textUthmani
  );

  return {
    surah: corePack.id,
    name_ar:
      corePack.nameArabic && !corePack.nameArabic.startsWith('سورة ')
        ? corePack.nameArabic
        : meta.nameArabic,
    name_en:
      corePack.nameSimple && !corePack.nameSimple.startsWith('Surah ')
        ? corePack.nameSimple
        : meta.nameSimple,
    ayah_count: corePack.ayahCount || ayahs.length,
    revelation_place:
      (corePack.revelationPlace ?? meta.revelationPlace) === 'madinah' ? 'Medinan' : 'Meccan',
    trust_root: corePack.sourceMode === 'qul_verified' ? 'release' : 'fixture',
    release_sequence: 1,
    revision_id: `r2-core-${corePack.surahPadded}-${corePack.sourceMode}`,
    requires_bismillah_header: meta.requiresBismillahHeader,
    bismillah_counted_as_ayah_1: meta.bismillahCountedAsAyah1,
    available_scripts: hasDistinctIndopak ? ['uthmani', 'indopak'] : ['uthmani'],
    available_editions: [
      {
        edition_id: corePack.editions?.translationUr || 'ur.kanzuliman',
        label: 'Kanz-ul-Iman (Urdu)',
        translator: 'Imam Ahmad Raza Khan',
        available: true,
      },
      {
        edition_id: corePack.editions?.translationEn || 'en.ahmedraza',
        label: 'Kanz-ul-Iman (English)',
        translator: 'Imam Ahmad Raza Khan',
        available: true,
      },
    ],
    recitation: {
      reciter_label: reciter.label,
      edition_id: reciter.id,
      stream_allowed: true,
      offline_allowed: true,
      word_repeat_allowed: Boolean(audioSegments),
      audio_uri: r2AudioUrl,
    },
    ayahs,
  };
}

/**
 * Loads a Surah strictly R2-first (`quran/core/{001..114}.json.gz` + IndexedDB offline cache),
 * falling back cleanly to the bundled `quran-kanzuliman-all.json` dataset when offline or
 * when R2 is unreachable, and always reporting `usingFallback` honestly.
 */
export async function loadQuranSurahR2First(
  surahNumber: number,
  reciterId: string,
  options: LoadQuranSurahR2FirstOptions = {}
): Promise<LoadQuranSurahR2FirstResult> {
  const r2BaseUrl =
    options.loaderOptions?.baseUrl ?? resolveR2OverrideBaseUrl(options.packBaseUrl);
  const loaderOpts: QuranR2LoaderOptions = {
    ...options.loaderOptions,
    ...(r2BaseUrl ? { baseUrl: r2BaseUrl } : {}),
    forceRefresh: options.forceRefresh ?? options.loaderOptions?.forceRefresh ?? false,
  };

  const qariSlug = mapReciterIdToQariSlug(reciterId);
  const bundledLoader = options.loadBundledDataset ?? fetchDefaultBundledDataset;

  const [corePack, audioSegments] = await Promise.all([
    loadSurahCorePack(surahNumber, bundledLoader, loaderOpts),
    loadSurahAudioSegments(qariSlug, surahNumber, loaderOpts).catch(() => null),
  ]);

  if (corePack) {
    const usingFallback = corePack.sourceMode === 'bundled_fallback';
    return {
      pack: convertR2CorePackToSurahPackContent(corePack, reciterId, audioSegments, r2BaseUrl),
      sourceMode: corePack.sourceMode,
      usingFallback,
      fallbackReason: usingFallback
        ? 'Cloudflare R2 Surah pack could not be reached; showing verified offline bundled copy.'
        : null,
    };
  }

  // Emergency last-resort fallback to legacy local corpus service
  const legacyLoader = options.fallbackLegacyLoader ?? loadRealSurahBase;
  const legacyPack = await legacyLoader(surahNumber, reciterId, options.packBaseUrl);
  return {
    pack: legacyPack,
    sourceMode: 'bundled_fallback',
    usingFallback: true,
    fallbackReason:
      'Cloudflare R2 Surah pack could not be reached; showing verified offline bundled copy.',
  };
}
