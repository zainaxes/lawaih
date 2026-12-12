/**
 * Taffarus Tadabbur — Quran Pillar Phase 4 (Final)
 * Dual-Language Priority & Offline-First R2 Surah Hook
 * (`src/modules/tadabbur/quran/hooks/useQuranSurahR2.ts`)
 *
 * Bridges Taffarus's Dual Language Foundation (`useModuleContentLanguage`) with the
 * 100% R2-Only Runtime Surah Loader (`quranR2Loader`):
 *  - Auto-prioritizes `ur-khazain-ul-irfan` for Urdu, `en-al-jalalayn` for English,
 *    and `tafsir-al-nasafi` for Arabic unless the user explicitly selects another
 *    verified Ahl-us-Sunnah classical edition.
 *  - Cancels stale in-flight fetches (`AbortController` + sequence ID) on rapid Surah switches.
 *  - Zero unhandled rejections and zero `console.error` noise in Airplane Mode.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useModuleContentLanguage } from '../../../language/hooks/useModuleContentLanguage';
import type { ContentLanguageCode } from '../../../language/types/language.types';
import {
  DEFAULT_QARI_SLUG,
  downloadSurahForOffline,
  getDefaultTafsirSlugForLanguage,
  loadSurahAudioSegments,
  loadSurahCorePack,
  loadSurahTafsirPack,
  resolveAyahTafsirEntry,
  VERIFIED_RUNTIME_TAFSIR_SLUGS,
  type BundledCoreFallbackSource,
  type DownloadSurahOfflineResult,
  type ResolvedAyahTafsirEntry,
} from '../services/quranR2Loader';
import { quranOfflineDb, type QuranOfflineDb } from '../storage/quranOfflineDb';
import type {
  QuranAudioSegmentPack,
  QuranCoreSurahPack,
  QuranTafsirSurahPack,
} from '../types/r2QuranPack.types';

export interface UseQuranSurahR2Params {
  surahNumber: number;
  qariSlug?: string;
  /** Optional explicit verified classical Tafsir / Asbab al-Nuzul edition override. */
  selectedTafsirSlug?: string | null;
  /** Optional offline fallback source (e.g. bundled `quran-kanzuliman-all.json`). */
  bundledFallback?: BundledCoreFallbackSource;
  /** Optional IndexedDB override (defaults to `quranOfflineDb`). */
  db?: QuranOfflineDb;
  /** Optional fetch implementation override (for deterministic testing). */
  fetchImpl?: typeof fetch;
  /** Optional R2 base URL override. */
  baseUrl?: string;
}

export interface UseQuranSurahR2Result {
  corePack: QuranCoreSurahPack | null;
  tafsirPack: QuranTafsirSurahPack | null;
  audioSegments: QuranAudioSegmentPack | null;
  isLoading: boolean;
  isOfflineCached: boolean;
  activeTafsirSlug: string;
  activeLang: ContentLanguageCode;
  getAyahTafsir: (verseKey: string) => ResolvedAyahTafsirEntry | null;
  saveSurahOffline: () => Promise<DownloadSurahOfflineResult>;
}

/**
 * Pure deterministic resolver mapping `activeLang` + optional user `selectedTafsirSlug`
 * to a verified Ahl-us-Sunnah edition slug.
 */
export function resolveActiveTafsirSlug(
  activeLang: ContentLanguageCode | 'ar',
  selectedTafsirSlug?: string | null
): string {
  const candidate = String(selectedTafsirSlug ?? '').trim().toLowerCase();
  if (candidate && VERIFIED_RUNTIME_TAFSIR_SLUGS.has(candidate)) {
    return candidate;
  }
  return getDefaultTafsirSlugForLanguage(activeLang);
}

export interface QuranSurahR2LoadedPayload {
  corePack: QuranCoreSurahPack | null;
  tafsirPack: QuranTafsirSurahPack | null;
  audioSegments: QuranAudioSegmentPack | null;
  isOfflineCached: boolean;
}

/**
 * Shared async loader invoked directly by `useQuranSurahR2`'s effect.
 * Never throws unhandled rejections in Airplane Mode.
 */
export async function executeQuranSurahR2Load(args: {
  surahNumber: number;
  activeTafsirSlug: string;
  qariSlug: string;
  bundledFallback?: BundledCoreFallbackSource;
  db?: QuranOfflineDb;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  signal?: AbortSignal;
}): Promise<QuranSurahR2LoadedPayload> {
  const db = args.db ?? quranOfflineDb;
  const loaderOpts = {
    db,
    fetchImpl: args.fetchImpl,
    baseUrl: args.baseUrl,
    signal: args.signal,
  };

  const [corePack, tafsirPack, audioSegments] = await Promise.all([
    loadSurahCorePack(args.surahNumber, args.bundledFallback, loaderOpts),
    loadSurahTafsirPack(args.activeTafsirSlug, args.surahNumber, loaderOpts),
    loadSurahAudioSegments(args.qariSlug, args.surahNumber, loaderOpts),
  ]);

  const isOfflineCached = await db.isSurahCached(args.surahNumber);

  return {
    corePack,
    tafsirPack,
    audioSegments,
    isOfflineCached,
  };
}

/**
 * Non-breaking React hook loading Surah Core + Active-Language Tafsir + Qari Audio Segments
 * from Cloudflare R2 (`tadabbur-storage`) with instant IndexedDB caching and Airplane-Mode fallback.
 */
export function useQuranSurahR2(
  params: UseQuranSurahR2Params
): UseQuranSurahR2Result {
  const {
    surahNumber,
    qariSlug = DEFAULT_QARI_SLUG,
    selectedTafsirSlug = null,
    bundledFallback,
    db = quranOfflineDb,
    fetchImpl,
    baseUrl,
  } = params;

  const { activeLang } = useModuleContentLanguage({ moduleId: 'quran' });
  const activeTafsirSlug = useMemo(
    () => resolveActiveTafsirSlug(activeLang, selectedTafsirSlug),
    [activeLang, selectedTafsirSlug]
  );

  const [corePack, setCorePack] = useState<QuranCoreSurahPack | null>(null);
  const [tafsirPack, setTafsirPack] = useState<QuranTafsirSurahPack | null>(null);
  const [audioSegments, setAudioSegments] = useState<QuranAudioSegmentPack | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [isOfflineCached, setIsOfflineCached] = useState<boolean>(false);

  const requestSeqRef = useRef<number>(0);

  useEffect(() => {
    const seqId = requestSeqRef.current + 1;
    requestSeqRef.current = seqId;

    const controller =
      typeof AbortController === 'function' ? new AbortController() : null;
    const signal = controller?.signal;

    let cancelled = false;
    setIsLoading(true);

    const run = async () => {
      try {
        const payload = await executeQuranSurahR2Load({
          surahNumber,
          activeTafsirSlug,
          qariSlug,
          bundledFallback,
          db,
          fetchImpl,
          baseUrl,
          signal,
        });

        if (cancelled || requestSeqRef.current !== seqId) return;

        setCorePack(payload.corePack);
        setTafsirPack(payload.tafsirPack);
        setAudioSegments(payload.audioSegments);
        setIsOfflineCached(payload.isOfflineCached);
        setIsLoading(false);
      } catch {
        if (cancelled || requestSeqRef.current !== seqId) return;
        setIsLoading(false);
      }
    };

    void run();

    return () => {
      cancelled = true;
      controller?.abort();
    };
  }, [surahNumber, qariSlug, activeTafsirSlug, bundledFallback, db, fetchImpl, baseUrl]);

  const getAyahTafsir = useCallback(
    (verseKey: string): ResolvedAyahTafsirEntry | null =>
      resolveAyahTafsirEntry(tafsirPack, verseKey),
    [tafsirPack]
  );

  const saveSurahOffline = useCallback(async (): Promise<DownloadSurahOfflineResult> => {
    const result = await downloadSurahForOffline(surahNumber, activeLang, qariSlug, {
      db,
      fetchImpl,
      baseUrl,
    });
    if (result.corePack) {
      setCorePack(result.corePack);
      setIsOfflineCached(true);
    }
    if (result.tafsirPack && result.downloadedTafsirSlug === activeTafsirSlug) {
      setTafsirPack(result.tafsirPack);
    }
    if (result.audioSegments) {
      setAudioSegments(result.audioSegments);
    }
    return result;
  }, [surahNumber, activeLang, qariSlug, activeTafsirSlug, db, fetchImpl, baseUrl]);

  return useMemo(
    () => ({
      corePack,
      tafsirPack,
      audioSegments,
      isLoading,
      isOfflineCached,
      activeTafsirSlug,
      activeLang,
      getAyahTafsir,
      saveSurahOffline,
    }),
    [
      corePack,
      tafsirPack,
      audioSegments,
      isLoading,
      isOfflineCached,
      activeTafsirSlug,
      activeLang,
      getAyahTafsir,
      saveSurahOffline,
    ]
  );
}
