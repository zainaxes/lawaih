/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Decoupled Dual-Language Store & React Context
 * (`src/modules/language/store/languageStore.tsx`)
 *
 * CRITICAL DECOUPLING INVARIANT:
 *  - `setAppLanguage(lang)` mutates ONLY `appLanguage` (+ `updatedAt`). It NEVER touches `contentLanguage`.
 *  - `setContentLanguage(lang)` mutates ONLY `contentLanguage` (+ `updatedAt`). It NEVER touches `appLanguage`.
 *  - Supports all 4 active matrix combinations (`EN/EN`, `EN/UR`, `UR/UR`, `UR/EN`) plus any future registered languages.
 */

import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from 'react';
import {
  isValidAppLanguage,
  isValidContentLanguage,
} from '../registry/languageRegistry';
import {
  readLanguagePrefsAsync,
  readLanguagePrefsSync,
  sanitizeLanguagePrefs,
  syncLanguagePrefsWithCloud,
  writeLanguagePrefs,
} from '../storage/languagePersistence';
import type {
  AppLanguageCode,
  AsyncLanguageStorageAdapter,
  CloudLanguageSyncAdapter,
  CloudSyncMergeResult,
  ContentLanguageCode,
  LanguagePreferencesState,
} from '../types/language.types';

export type LanguageStoreListener = () => void;

export interface LanguageStoreOptions {
  initialState?: Partial<LanguagePreferencesState>;
  storageAdapter?: AsyncLanguageStorageAdapter | null;
  webStorage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  cloudAdapter?: CloudLanguageSyncAdapter | null;
  now?: () => string;
}

export interface LanguageStoreInstance {
  getState(): LanguagePreferencesState;
  subscribe(listener: LanguageStoreListener): () => void;
  setAppLanguage(lang: AppLanguageCode): LanguagePreferencesState;
  setContentLanguage(lang: ContentLanguageCode): LanguagePreferencesState;
  completeLanguageOnboarding(
    appLang: AppLanguageCode,
    contentLang: ContentLanguageCode
  ): LanguagePreferencesState;
  hydrateFromAsyncStorage(): Promise<LanguagePreferencesState>;
  syncWithCloud(cloudAdapter?: CloudLanguageSyncAdapter | null): Promise<CloudSyncMergeResult>;
}

/**
 * Creates an isolated, subscribable dual-language store usable both inside React and
 * in non-React services (R2 pack sync, background tasks, unit tests).
 */
export function createLanguageStore(
  options: LanguageStoreOptions = {}
): LanguageStoreInstance {
  const nowIso = options.now ?? (() => new Date().toISOString());
  const listeners = new Set<LanguageStoreListener>();

  const hydrated = options.initialState
    ? sanitizeLanguagePrefs({
        ...readLanguagePrefsSync(options.webStorage),
        ...options.initialState,
      })
    : readLanguagePrefsSync(options.webStorage);

  let state: LanguagePreferencesState = hydrated;

  const notify = () => {
    for (const listener of listeners) {
      listener();
    }
  };

  const commit = (next: LanguagePreferencesState, persist = true): LanguagePreferencesState => {
    state = next;
    notify();
    if (persist) {
      void writeLanguagePrefs(next, options.storageAdapter, options.webStorage);
    }
    return state;
  };

  return {
    getState() {
      return state;
    },

    subscribe(listener: LanguageStoreListener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    setAppLanguage(lang: AppLanguageCode) {
      if (!isValidAppLanguage(lang)) {
        return state;
      }
      if (state.appLanguage === lang) {
        return state;
      }
      // Strictly preserves `contentLanguage` untouched
      return commit({
        appLanguage: lang,
        contentLanguage: state.contentLanguage,
        hasCompletedLanguageOnboarding: state.hasCompletedLanguageOnboarding,
        updatedAt: nowIso(),
      });
    },

    setContentLanguage(lang: ContentLanguageCode) {
      if (!isValidContentLanguage(lang)) {
        return state;
      }
      if (state.contentLanguage === lang) {
        return state;
      }
      // Strictly preserves `appLanguage` untouched
      return commit({
        appLanguage: state.appLanguage,
        contentLanguage: lang,
        hasCompletedLanguageOnboarding: state.hasCompletedLanguageOnboarding,
        updatedAt: nowIso(),
      });
    },

    completeLanguageOnboarding(
      appLang: AppLanguageCode,
      contentLang: ContentLanguageCode
    ) {
      const nextApp = isValidAppLanguage(appLang) ? appLang : state.appLanguage;
      const nextContent = isValidContentLanguage(contentLang)
        ? contentLang
        : state.contentLanguage;

      return commit({
        appLanguage: nextApp,
        contentLanguage: nextContent,
        hasCompletedLanguageOnboarding: true,
        updatedAt: nowIso(),
      });
    },

    async hydrateFromAsyncStorage() {
      if (!options.storageAdapter) {
        return state;
      }
      const loaded = await readLanguagePrefsAsync(options.storageAdapter);
      const loadedMs = Date.parse(loaded.updatedAt);
      const currentMs = Date.parse(state.updatedAt);
      if (Number.isFinite(loadedMs) && loadedMs > (Number.isFinite(currentMs) ? currentMs : 0)) {
        return commit(loaded, false);
      }
      return state;
    },

    async syncWithCloud(overrideCloudAdapter?: CloudLanguageSyncAdapter | null) {
      const adapter =
        overrideCloudAdapter === undefined ? options.cloudAdapter : overrideCloudAdapter;
      const result = await syncLanguagePrefsWithCloud(
        state,
        adapter,
        options.storageAdapter,
        options.webStorage
      );
      if (result.didUpdateLocal) {
        state = result.prefs;
        notify();
      }
      return result;
    },
  };
}

let defaultSingletonStore: LanguageStoreInstance | null = null;

export function getDefaultLanguageStore(): LanguageStoreInstance {
  if (!defaultSingletonStore) {
    defaultSingletonStore = createLanguageStore();
  }
  return defaultSingletonStore;
}

const LanguageStoreContext = createContext<LanguageStoreInstance | null>(null);

export interface LanguageProviderProps {
  children: React.ReactNode;
  store?: LanguageStoreInstance;
  initialState?: Partial<LanguagePreferencesState>;
  storageAdapter?: AsyncLanguageStorageAdapter | null;
  webStorage?: Pick<Storage, 'getItem' | 'setItem'> | null;
  cloudAdapter?: CloudLanguageSyncAdapter | null;
  enableAutoCloudSync?: boolean;
}

export const LanguageProvider: React.FC<LanguageProviderProps> = ({
  children,
  store: externalStore,
  initialState,
  storageAdapter,
  webStorage,
  cloudAdapter,
  enableAutoCloudSync = false,
}) => {
  const internalStoreRef = useRef<LanguageStoreInstance | null>(null);
  if (!externalStore && !internalStoreRef.current) {
    internalStoreRef.current = createLanguageStore({
      initialState,
      storageAdapter,
      webStorage,
      cloudAdapter,
    });
  }

  const activeStore = externalStore ?? internalStoreRef.current!;

  useEffect(() => {
    let active = true;
    void (async () => {
      await activeStore.hydrateFromAsyncStorage();
      if (active && enableAutoCloudSync && cloudAdapter) {
        await activeStore.syncWithCloud(cloudAdapter);
      }
    })();
    return () => {
      active = false;
    };
  }, [activeStore, enableAutoCloudSync, cloudAdapter]);

  return (
    <LanguageStoreContext.Provider value={activeStore}>
      {children}
    </LanguageStoreContext.Provider>
  );
};

export interface UseLanguageStoreResult extends LanguagePreferencesState {
  setAppLanguage: (lang: AppLanguageCode) => LanguagePreferencesState;
  setContentLanguage: (lang: ContentLanguageCode) => LanguagePreferencesState;
  completeLanguageOnboarding: (
    appLang: AppLanguageCode,
    contentLang: ContentLanguageCode
  ) => LanguagePreferencesState;
  syncWithCloud: (
    cloudAdapter?: CloudLanguageSyncAdapter | null
  ) => Promise<CloudSyncMergeResult>;
}

/**
 * React hook subscribing to the active `LanguageProvider` (falling back gracefully to the
 * default singleton store if rendered outside a provider — zero-breakage invariant).
 */
export function useLanguageStore(): UseLanguageStoreResult {
  const ctxStore = useContext(LanguageStoreContext);
  const store = ctxStore ?? getDefaultLanguageStore();

  const snapshot = useSyncExternalStore(
    store.subscribe,
    store.getState,
    store.getState
  );

  return useMemo(
    () => ({
      ...snapshot,
      setAppLanguage: store.setAppLanguage,
      setContentLanguage: store.setContentLanguage,
      completeLanguageOnboarding: store.completeLanguageOnboarding,
      syncWithCloud: store.syncWithCloud,
    }),
    [snapshot, store]
  );
}

export function useAppLanguage(): AppLanguageCode {
  return useLanguageStore().appLanguage;
}

export function useContentLanguage(): ContentLanguageCode {
  return useLanguageStore().contentLanguage;
}
