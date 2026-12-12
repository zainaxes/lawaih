/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 4
 * Universal Module Content-Language Hook (`src/modules/language/hooks/useModuleContentLanguage.ts`)
 *
 * Responsibilities:
 *  1. Subscribes to global `contentLanguage` from `useLanguageStore()`.
 *  2. Maintains strictly ephemeral per-screen `screenOverride` (NEVER mutates global `contentLanguage`).
 *  3. Automatically clears stale `screenOverride` whenever global `contentLanguage` changes in Settings.
 *  4. Exposes deterministic `resolveText` and generic `resolveVideo` helpers bound to `activeLang`.
 *  5. Enforces the Lazy R2 Secondary Pack Rule: `loadOverridePackIfNeeded` is a strict no-op on
 *     default mount and downloads a secondary language pack at most ONCE per language/module.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getContentLanguageMeta } from '../registry/languageRegistry';
import { selectOnDemandOverridePack } from '../resolvers/r2LanguagePackFilter';
import {
  DEFAULT_CONTENT_FALLBACK_CHAIN,
  resolveLocalizedContent,
} from '../resolvers/resolveLocalizedContent';
import { useLanguageStore } from '../store/languageStore';
import type {
  AppLanguageCode,
  ContentLanguageCode,
  LocalizedRecord,
  R2ManifestPackEntry,
  ResolvedContent,
  TypographyRole,
} from '../types/language.types';

export interface UseModuleContentLanguageOptions {
  /** Optional module identifier used to scope lazy R2 pack selection & deduping (e.g. `'quran'`). */
  moduleId?: string;
  /** Optional fallback priority order when a record lacks `activeLang`. */
  defaultFallbackOrder?: readonly ContentLanguageCode[];
}

export interface ResolvedModuleVideo<T extends { lang: ContentLanguageCode }> {
  video: T | null;
  resolvedLang: ContentLanguageCode | null;
  requestedLang: ContentLanguageCode;
  isFallback: boolean;
  isOverridden: boolean;
  fallbackBadge: string | null;
}

export interface LazyPackLoadResult {
  didFetch: boolean;
  packs: R2ManifestPackEntry[];
  lang: ContentLanguageCode | null;
}

export type OnFetchOverridePackFn = (
  packs: R2ManifestPackEntry[],
  overrideLang: ContentLanguageCode
) => Promise<void> | void;

export interface ModuleContentLanguageResult {
  globalContentLang: ContentLanguageCode;
  activeLang: ContentLanguageCode;
  screenOverride: ContentLanguageCode | null;
  isOverridden: boolean;
  setScreenOverride: (lang: ContentLanguageCode | null) => void;
  resetOverride: () => void;
  resolveText: <T = string>(
    record: LocalizedRecord<T> | null | undefined,
    fallbackOrder?: readonly ContentLanguageCode[],
    typographyRole?: TypographyRole
  ) => ResolvedContent<T>;
  resolveVideo: <T extends { lang: ContentLanguageCode }>(
    videos: readonly T[] | null | undefined,
    fallbackOrder?: readonly ContentLanguageCode[]
  ) => ResolvedModuleVideo<T>;
  loadOverridePackIfNeeded: (
    manifestEntries: readonly R2ManifestPackEntry[],
    onFetchPack: OnFetchOverridePackFn
  ) => Promise<LazyPackLoadResult>;
}

/**
 * Pure generic video selector supporting any candidate with `{ lang: ContentLanguageCode }`.
 * When `r2Key` is present on candidates, ignores empty `r2Key` entries cleanly.
 */
export function resolveGenericLocalizedVideo<T extends { lang: ContentLanguageCode }>(
  videos: readonly T[] | null | undefined,
  options: {
    contentLanguage: ContentLanguageCode;
    screenOverride?: ContentLanguageCode | null;
    fallbackOrder?: readonly ContentLanguageCode[];
  }
): ResolvedModuleVideo<T> {
  const {
    contentLanguage,
    screenOverride = null,
    fallbackOrder = DEFAULT_CONTENT_FALLBACK_CHAIN,
  } = options;

  const isOverridden = Boolean(screenOverride && screenOverride !== contentLanguage);
  const requestedLang: ContentLanguageCode = screenOverride ?? contentLanguage;

  if (!videos || videos.length === 0) {
    return {
      video: null,
      resolvedLang: null,
      requestedLang,
      isFallback: false,
      isOverridden,
      fallbackBadge: null,
    };
  }

  const validVideos = videos.filter((candidate) => {
    if (!candidate || typeof candidate !== 'object') return false;
    const maybeRecord = candidate as Record<string, unknown>;
    if ('r2Key' in maybeRecord) {
      return typeof maybeRecord.r2Key === 'string' && maybeRecord.r2Key.trim().length > 0;
    }
    return true;
  });

  if (validVideos.length === 0) {
    return {
      video: null,
      resolvedLang: null,
      requestedLang,
      isFallback: false,
      isOverridden,
      fallbackBadge: null,
    };
  }

  const priorityOrder: ContentLanguageCode[] = [];
  const pushUnique = (code: ContentLanguageCode) => {
    if (!priorityOrder.includes(code)) {
      priorityOrder.push(code);
    }
  };
  pushUnique(requestedLang);
  pushUnique(contentLanguage);
  for (const fb of fallbackOrder) {
    pushUnique(fb);
  }

  for (const lang of priorityOrder) {
    const match = validVideos.find((v) => v.lang === lang);
    if (match) {
      const isFallback = match.lang !== requestedLang;
      const fallbackBadge = isFallback ? getContentLanguageMeta(match.lang).nativeName : null;
      return {
        video: match,
        resolvedLang: match.lang,
        requestedLang,
        isFallback,
        isOverridden,
        fallbackBadge,
      };
    }
  }

  const first = validVideos[0];
  const isFallback = first.lang !== requestedLang;
  return {
    video: first,
    resolvedLang: first.lang,
    requestedLang,
    isFallback,
    isOverridden,
    fallbackBadge: isFallback ? getContentLanguageMeta(first.lang).nativeName : null,
  };
}

/**
 * Pure, React-agnostic session engine powering `useModuleContentLanguage`.
 * Useful for both React hooks and non-React services / deterministic tests.
 */
export interface ModuleContentLanguageController {
  getSnapshot: () => Omit<
    ModuleContentLanguageResult,
    'setScreenOverride' | 'resetOverride' | 'resolveText' | 'resolveVideo' | 'loadOverridePackIfNeeded'
  >;
  syncGlobalContentLang: (
    nextGlobal: ContentLanguageCode,
    nextAppLang?: AppLanguageCode
  ) => void;
  setScreenOverride: (lang: ContentLanguageCode | null) => void;
  resetOverride: () => void;
  resolveText: ModuleContentLanguageResult['resolveText'];
  resolveVideo: ModuleContentLanguageResult['resolveVideo'];
  loadOverridePackIfNeeded: ModuleContentLanguageResult['loadOverridePackIfNeeded'];
}

export function createModuleContentLanguageController(
  initialGlobalContentLang: ContentLanguageCode,
  options: UseModuleContentLanguageOptions & { badgeLanguage?: AppLanguageCode } = {}
): ModuleContentLanguageController {
  const { moduleId, defaultFallbackOrder = DEFAULT_CONTENT_FALLBACK_CHAIN } = options;

  let globalContentLang: ContentLanguageCode = initialGlobalContentLang;
  let badgeLanguage: AppLanguageCode = options.badgeLanguage ?? 'en';
  let screenOverride: ContentLanguageCode | null = null;
  const loadedOverrideKeys = new Set<string>();
  const inFlightKeys = new Set<string>();

  const getActiveState = () => {
    const effectiveOverride =
      screenOverride && screenOverride !== globalContentLang ? screenOverride : null;
    return {
      globalContentLang,
      screenOverride: effectiveOverride,
      activeLang: effectiveOverride ?? globalContentLang,
      isOverridden: effectiveOverride !== null,
    };
  };

  const syncGlobalContentLang = (
    nextGlobal: ContentLanguageCode,
    nextAppLang?: AppLanguageCode
  ) => {
    if (nextAppLang) {
      badgeLanguage = nextAppLang;
    }
    if (nextGlobal !== globalContentLang) {
      globalContentLang = nextGlobal;
      // Clear stale per-screen override whenever Settings changes global preference
      screenOverride = null;
    }
  };

  const setScreenOverride = (lang: ContentLanguageCode | null) => {
    if (lang === null || lang === globalContentLang) {
      screenOverride = null;
      return;
    }
    screenOverride = lang;
  };

  const resetOverride = () => {
    screenOverride = null;
  };

  const resolveText: ModuleContentLanguageResult['resolveText'] = (
    record,
    fallbackOrder,
    typographyRole = 'body'
  ) => {
    const snap = getActiveState();
    return resolveLocalizedContent(record, {
      contentLanguage: snap.globalContentLang,
      screenOverride: snap.screenOverride,
      fallbackChain: fallbackOrder ?? defaultFallbackOrder,
      typographyRole,
      badgeLanguage,
    });
  };

  const resolveVideo: ModuleContentLanguageResult['resolveVideo'] = (
    videos,
    fallbackOrder
  ) => {
    const snap = getActiveState();
    return resolveGenericLocalizedVideo(videos, {
      contentLanguage: snap.globalContentLang,
      screenOverride: snap.screenOverride,
      fallbackOrder: fallbackOrder ?? defaultFallbackOrder,
    });
  };

  const loadOverridePackIfNeeded: ModuleContentLanguageResult['loadOverridePackIfNeeded'] =
    async (manifestEntries, onFetchPack) => {
      const snap = getActiveState();
      if (!snap.isOverridden || !snap.screenOverride) {
        return { didFetch: false, packs: [], lang: null };
      }

      const targetLang = snap.screenOverride;
      const dedupeKey = `${moduleId?.trim().toLowerCase() ?? '*'}::${targetLang}`;

      if (loadedOverrideKeys.has(dedupeKey) || inFlightKeys.has(dedupeKey)) {
        return { didFetch: false, packs: [], lang: targetLang };
      }

      const packs = selectOnDemandOverridePack(manifestEntries, targetLang, moduleId);
      if (packs.length === 0) {
        loadedOverrideKeys.add(dedupeKey);
        return { didFetch: false, packs: [], lang: targetLang };
      }

      inFlightKeys.add(dedupeKey);
      try {
        await onFetchPack(packs, targetLang);
        loadedOverrideKeys.add(dedupeKey);
        return { didFetch: true, packs, lang: targetLang };
      } finally {
        inFlightKeys.delete(dedupeKey);
      }
    };

  return {
    getSnapshot: getActiveState,
    syncGlobalContentLang,
    setScreenOverride,
    resetOverride,
    resolveText,
    resolveVideo,
    loadOverridePackIfNeeded,
  };
}

/**
 * React hook giving every Taffarus knowledge screen instant access to global `contentLanguage`
 * with an ephemeral per-screen override and lazy, deduped R2 secondary pack loading.
 */
export function useModuleContentLanguage(
  options: UseModuleContentLanguageOptions = {}
): ModuleContentLanguageResult {
  const { moduleId, defaultFallbackOrder = DEFAULT_CONTENT_FALLBACK_CHAIN } = options;
  const { appLanguage, contentLanguage: globalContentLang } = useLanguageStore();

  const [overrideState, setOverrideState] = useState<{
    lang: ContentLanguageCode | null;
    baseGlobal: ContentLanguageCode;
  }>({
    lang: null,
    baseGlobal: globalContentLang,
  });

  // Synchronously invalidate stale override if globalContentLang changed in Settings
  const screenOverride: ContentLanguageCode | null =
    overrideState.baseGlobal === globalContentLang &&
    overrideState.lang !== globalContentLang
      ? overrideState.lang
      : null;

  // Keep internal state tidy after globalContentLang changes
  useEffect(() => {
    setOverrideState((prev) =>
      prev.baseGlobal === globalContentLang
        ? prev
        : { lang: null, baseGlobal: globalContentLang }
    );
  }, [globalContentLang]);

  const activeLang: ContentLanguageCode = screenOverride ?? globalContentLang;
  const isOverridden = screenOverride !== null;

  const loadedOverrideKeysRef = useRef<Set<string>>(new Set());
  const inFlightKeysRef = useRef<Set<string>>(new Set());

  const setScreenOverride = useCallback(
    (lang: ContentLanguageCode | null) => {
      if (lang === null || lang === globalContentLang) {
        setOverrideState({ lang: null, baseGlobal: globalContentLang });
        return;
      }
      setOverrideState({ lang, baseGlobal: globalContentLang });
    },
    [globalContentLang]
  );

  const resetOverride = useCallback(() => {
    setOverrideState({ lang: null, baseGlobal: globalContentLang });
  }, [globalContentLang]);

  const resolveText = useCallback(
    <T = string>(
      record: LocalizedRecord<T> | null | undefined,
      fallbackOrder?: readonly ContentLanguageCode[],
      typographyRole: TypographyRole = 'body'
    ): ResolvedContent<T> =>
      resolveLocalizedContent(record, {
        contentLanguage: globalContentLang,
        screenOverride,
        fallbackChain: fallbackOrder ?? defaultFallbackOrder,
        typographyRole,
        badgeLanguage: appLanguage,
      }),
    [appLanguage, defaultFallbackOrder, globalContentLang, screenOverride]
  );

  const resolveVideo = useCallback(
    <T extends { lang: ContentLanguageCode }>(
      videos: readonly T[] | null | undefined,
      fallbackOrder?: readonly ContentLanguageCode[]
    ): ResolvedModuleVideo<T> =>
      resolveGenericLocalizedVideo(videos, {
        contentLanguage: globalContentLang,
        screenOverride,
        fallbackOrder: fallbackOrder ?? defaultFallbackOrder,
      }),
    [defaultFallbackOrder, globalContentLang, screenOverride]
  );

  const loadOverridePackIfNeeded = useCallback(
    async (
      manifestEntries: readonly R2ManifestPackEntry[],
      onFetchPack: OnFetchOverridePackFn
    ): Promise<LazyPackLoadResult> => {
      if (!isOverridden || !screenOverride) {
        return { didFetch: false, packs: [], lang: null };
      }

      const targetLang = screenOverride;
      const dedupeKey = `${moduleId?.trim().toLowerCase() ?? '*'}::${targetLang}`;

      if (
        loadedOverrideKeysRef.current.has(dedupeKey) ||
        inFlightKeysRef.current.has(dedupeKey)
      ) {
        return { didFetch: false, packs: [], lang: targetLang };
      }

      const packs = selectOnDemandOverridePack(manifestEntries, targetLang, moduleId);
      if (packs.length === 0) {
        loadedOverrideKeysRef.current.add(dedupeKey);
        return { didFetch: false, packs: [], lang: targetLang };
      }

      inFlightKeysRef.current.add(dedupeKey);
      try {
        await onFetchPack(packs, targetLang);
        loadedOverrideKeysRef.current.add(dedupeKey);
        return { didFetch: true, packs, lang: targetLang };
      } finally {
        inFlightKeysRef.current.delete(dedupeKey);
      }
    },
    [isOverridden, moduleId, screenOverride]
  );

  return useMemo(
    () => ({
      globalContentLang,
      activeLang,
      screenOverride,
      isOverridden,
      setScreenOverride,
      resetOverride,
      resolveText,
      resolveVideo,
      loadOverridePackIfNeeded,
    }),
    [
      activeLang,
      globalContentLang,
      isOverridden,
      loadOverridePackIfNeeded,
      resetOverride,
      resolveText,
      resolveVideo,
      screenOverride,
      setScreenOverride,
    ]
  );
}
