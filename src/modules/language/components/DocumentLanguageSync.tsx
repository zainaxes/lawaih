/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 2
 * Root Document Language & Direction Bridge (`src/modules/language/components/DocumentLanguageSync.tsx`)
 *
 * Mounted once inside `<LanguageProvider>`:
 *  - Synchronously sets `document.documentElement.dir` and `lang` STRICTLY from `appLanguage`
 *    (NEVER from `contentLanguage`, guaranteeing `EN app + UR content` keeps LTR app chrome).
 *  - Exposes `data-app-lang`, `data-app-dir`, `data-content-lang`, and `data-content-dir` on `<html>`.
 *  - Automatically invokes `ensureUrduFontReady()` whenever EITHER `appLanguage === 'ur'` OR
 *    `contentLanguage === 'ur'` so Nastaleeq is cached offline immediately for Urdu readers.
 *  - 100% SSR & React Native safe.
 */

import React, { useEffect, useLayoutEffect } from 'react';
import {
  ensureUrduFontReady,
  type EnsureUrduFontReadyOptions,
  type UrduFontReadinessResult,
} from '../fonts/fontLoader';
import {
  getAppLanguageMeta,
  getContentLanguageMeta,
} from '../registry/languageRegistry';
import { useLanguageStore } from '../store/languageStore';
import type {
  AppLanguageCode,
  ContentLanguageCode,
  TextDirection,
} from '../types/language.types';

export interface DocumentRootLike {
  dir: string;
  lang: string;
  dataset: Record<string, string | undefined>;
}

export interface SyncDocumentLanguageResult {
  appLanguage: AppLanguageCode;
  appDir: TextDirection;
  contentLanguage: ContentLanguageCode;
  contentDir: TextDirection;
  shouldPrewarmUrduFont: boolean;
}

/**
 * Pure, testable root DOM synchronization helper.
 * Applies decoupled `appLanguage` (`dir` / `lang` / `data-app-*`) and `contentLanguage`
 * (`data-content-*`) attributes onto `<html>` (or an injected mock root for tests).
 */
export function applyDocumentLanguageAttributes(
  appLanguage: AppLanguageCode,
  contentLanguage: ContentLanguageCode,
  rootOverride?: DocumentRootLike | null
): SyncDocumentLanguageResult {
  const appMeta = getAppLanguageMeta(appLanguage);
  const contentMeta = getContentLanguageMeta(contentLanguage);

  const root: DocumentRootLike | null =
    rootOverride !== undefined
      ? rootOverride
      : typeof document !== 'undefined' && document.documentElement
        ? (document.documentElement as unknown as DocumentRootLike)
        : null;

  if (root) {
    // CRITICAL INVARIANT: `dir` and `lang` follow `appLanguage` ONLY, never `contentLanguage`
    root.dir = appMeta.dir;
    root.lang = appMeta.code;
    root.dataset.appLang = appMeta.code;
    root.dataset.appDir = appMeta.dir;
    root.dataset.contentLang = contentMeta.code;
    root.dataset.contentDir = contentMeta.dir;
  }

  return {
    appLanguage: appMeta.code,
    appDir: appMeta.dir,
    contentLanguage: contentMeta.code,
    contentDir: contentMeta.dir,
    shouldPrewarmUrduFont: appMeta.code === 'ur' || contentMeta.code === 'ur',
  };
}

/**
 * Synchronously updates document root attributes AND triggers offline Urdu font pre-warming
 * whenever either `appLanguage === 'ur'` or `contentLanguage === 'ur'`.
 */
export function syncDocumentLanguageAndFonts(
  appLanguage: AppLanguageCode,
  contentLanguage: ContentLanguageCode,
  options: {
    documentRoot?: DocumentRootLike | null;
    fontLoader?: (
      opts?: EnsureUrduFontReadyOptions
    ) => Promise<UrduFontReadinessResult> | void;
    fontLoaderOptions?: EnsureUrduFontReadyOptions;
  } = {}
): SyncDocumentLanguageResult {
  const result = applyDocumentLanguageAttributes(
    appLanguage,
    contentLanguage,
    options.documentRoot
  );

  if (result.shouldPrewarmUrduFont) {
    const loader = options.fontLoader ?? ensureUrduFontReady;
    try {
      void loader(options.fontLoaderOptions);
    } catch {
      // Non-fatal in restricted runtimes
    }
  }

  return result;
}

const useIsomorphicLayoutEffect =
  typeof window !== 'undefined' && typeof document !== 'undefined'
    ? useLayoutEffect
    : useEffect;

export interface DocumentLanguageSyncProps {
  /** Optional root element override (primarily for testing / embedded portals). */
  documentRoot?: DocumentRootLike | null;
  /** Optional custom font loader override (primarily for deterministic testing). */
  fontLoader?: (
    opts?: EnsureUrduFontReadyOptions
  ) => Promise<UrduFontReadinessResult> | void;
  fontLoaderOptions?: EnsureUrduFontReadyOptions;
}

/**
 * Zero-render root bridge mounted once inside `<LanguageProvider>`.
 */
export const DocumentLanguageSync: React.FC<DocumentLanguageSyncProps> = ({
  documentRoot,
  fontLoader,
  fontLoaderOptions,
}) => {
  const { appLanguage, contentLanguage } = useLanguageStore();

  useIsomorphicLayoutEffect(() => {
    syncDocumentLanguageAndFonts(appLanguage, contentLanguage, {
      documentRoot,
      fontLoader,
      fontLoaderOptions,
    });
  }, [appLanguage, contentLanguage, documentRoot, fontLoader, fontLoaderOptions]);

  return null;
};
