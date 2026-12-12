/**
 * Taffarus Tadabbur — Ibadah Offline-First State Hook (`useIbadahStore`)
 *
 * Wires Phase 1's data engines directly into React with zero blocking spinners:
 *  - Instant boot from `GOLDEN_SEED_PACK` + async IndexedDB hydration + silent R2 refresh
 *  - Phase 4 Idle-Deferred `OfflineIbadahSearchIndex` build via `requestIdleCallback`
 *    when pack size > 200 items (with synchronous on-demand fallback if user searches early)
 *  - `MushafPointerResolver` for zero-duplicate Quranic / Manzil hydration
 *  - Reading preferences (`fontSizePx` 20..38, `showUrdu`, `showEnglish`, `showPhonetics`)
 *  - Daily Azkar Tasbih progress keyed by local `YYYY-MM-DD` (resets cleanly on new day)
 *  - Saved Duas persisted in IndexedDB `saved_duas` store + optional Tadabbur Vault callback
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GOLDEN_SEED_PACK } from '../data/goldenSeedPack';
import { OfflineIbadahSearchIndex } from '../search/offlineSearchIndex';
import {
  createLawaihMushafAdapter,
  MushafPointerResolver,
  type MushafStoreAdapter,
} from '../services/mushafPointerResolver';
import { IbadahPackSyncService } from '../services/packSyncService';
import {
  createDefaultIbadahStorage,
  DEFAULT_IBADAH_READER_PREFS,
  type DailyProgressMap,
  type IbadahReaderPrefs,
  type IbadahStorageAdapter,
} from '../storage/ibadahDb';
import type {
  DuaCategoryId,
  DuaItem,
  GuideRecord,
  IbadahPackV1,
  IbadahSearchHit,
  IbadahSearchOptions,
  TimeSlotContext,
} from '../types/ibadah.types';
import {
  formatLocalDateKey,
  resolveActiveTimeSlot,
  type SalahTimesInput,
  type SequencePackKey,
} from '../utils/timeSlotResolver';

export const MIN_DUA_FONT_PX = 20;
export const MAX_DUA_FONT_PX = 38;
export const IDLE_INDEX_ITEM_THRESHOLD = 200;

export function clampDuaFontSize(px: number): number {
  return Math.max(MIN_DUA_FONT_PX, Math.min(MAX_DUA_FONT_PX, Math.round(px)));
}

export type IdleCancelHandle = () => void;

export interface IdleSchedulerEnv {
  requestIdleCallback?: (cb: () => void, opts?: { timeout?: number }) => number;
  cancelIdleCallback?: (id: number) => void;
  setTimeoutFn?: typeof setTimeout;
  clearTimeoutFn?: typeof clearTimeout;
}

/**
 * Schedules a non-urgent task via `requestIdleCallback` (with `setTimeout(0)` fallback),
 * returning a cancel handle so unmounted/stale builds never leak work.
 */
export function scheduleIdleTask(
  callback: () => void,
  env?: IdleSchedulerEnv
): IdleCancelHandle {
  const g = typeof globalThis !== 'undefined' ? (globalThis as unknown as Record<string, unknown>) : {};
  const ric =
    env?.requestIdleCallback ??
    (typeof g.requestIdleCallback === 'function'
      ? (g.requestIdleCallback as (cb: () => void, opts?: { timeout?: number }) => number)
      : undefined);
  const cic =
    env?.cancelIdleCallback ??
    (typeof g.cancelIdleCallback === 'function'
      ? (g.cancelIdleCallback as (id: number) => void)
      : undefined);

  if (ric) {
    const id = ric(callback, { timeout: 500 });
    return () => {
      if (cic) cic(id);
    };
  }

  const setTimer = env?.setTimeoutFn ?? setTimeout;
  const clearTimer = env?.clearTimeoutFn ?? clearTimeout;
  const timerId = setTimer(callback, 0);
  return () => clearTimer(timerId);
}

export interface DeferredSearchIndexController {
  isBuilt: () => boolean;
  wasDeferred: boolean;
  getIndex: () => OfflineIbadahSearchIndex;
  search: (query: string, opts?: IbadahSearchOptions) => IbadahSearchHit[];
  dispose: () => void;
}

/**
 * Defers building `OfflineIbadahSearchIndex` to an idle slice when pack size exceeds
 * `IDLE_INDEX_ITEM_THRESHOLD` (200), keeping TTI < 50ms. If `search()` or `getIndex()`
 * is called before idle fires, transparently builds synchronously on-demand!
 */
export function createDeferredSearchIndexController(
  pack: IbadahPackV1,
  options?: {
    threshold?: number;
    idleEnv?: IdleSchedulerEnv;
    onBuilt?: (index: OfflineIbadahSearchIndex) => void;
  }
): DeferredSearchIndexController {
  const threshold = options?.threshold ?? IDLE_INDEX_ITEM_THRESHOLD;
  const totalItems = (pack.duas?.length ?? 0) + (pack.guides?.length ?? 0);
  const shouldDefer = totalItems > threshold;

  let instance: OfflineIbadahSearchIndex | null = null;
  let cancelIdle: IdleCancelHandle | null = null;
  let disposed = false;

  const ensureBuilt = (): OfflineIbadahSearchIndex => {
    if (instance) return instance;
    if (cancelIdle) {
      cancelIdle();
      cancelIdle = null;
    }
    instance = new OfflineIbadahSearchIndex(pack);
    if (!disposed) {
      options?.onBuilt?.(instance);
    }
    return instance;
  };

  if (shouldDefer) {
    cancelIdle = scheduleIdleTask(() => {
      if (!disposed && !instance) {
        ensureBuilt();
      }
    }, options?.idleEnv);
  } else {
    ensureBuilt();
  }

  return {
    isBuilt: () => instance !== null,
    wasDeferred: shouldDefer,
    getIndex: ensureBuilt,
    search: (query: string, opts?: IbadahSearchOptions) => ensureBuilt().search(query, opts),
    dispose: () => {
      disposed = true;
      if (cancelIdle) {
        cancelIdle();
        cancelIdle = null;
      }
    },
  };
}

export interface UseIbadahStoreOptions {
  initialPack?: IbadahPackV1;
  storage?: IbadahStorageAdapter;
  mushafAdapter?: MushafStoreAdapter;
  fetchImpl?: typeof fetch;
  manifestUrl?: string;
  enableBackgroundSync?: boolean;
  salahTimes?: SalahTimesInput | null;
  now?: Date;
  onSavedDuasSync?: (savedIds: string[], toggledId: string, isNowSaved: boolean) => void;
}

export interface SequenceCompletionSummary {
  completed: number;
  total: number;
}

export interface UseIbadahStoreReturn {
  pack: IbadahPackV1;
  duas: DuaItem[];
  guides: GuideRecord[];
  packVersion: string;
  dateKey: string;
  activeTimeSlot: TimeSlotContext;
  searchIndex: OfflineIbadahSearchIndex;
  mushafResolver: MushafPointerResolver;
  search: (query: string, options?: IbadahSearchOptions) => IbadahSearchHit[];
  getDuasByCategory: (categoryId: DuaCategoryId) => DuaItem[];
  getSequenceDuas: (packKey: SequencePackKey) => DuaItem[];
  getSequenceProgress: (packKey: SequencePackKey) => SequenceCompletionSummary;
  categoryCounts: Record<DuaCategoryId, number>;

  // Reading preferences
  prefs: IbadahReaderPrefs;
  increaseFontSize: () => void;
  decreaseFontSize: () => void;
  toggleShowUrdu: () => void;
  toggleShowEnglish: () => void;
  toggleShowPhonetics: () => void;

  // Daily Tasbih progress
  dailyProgress: DailyProgressMap;
  getRemainingCount: (dua: DuaItem) => number;
  decrementDuaCount: (dua: DuaItem) => number;
  resetDuaCount: (dua: DuaItem) => void;
  resetPackProgress: (duasInPack: readonly DuaItem[]) => void;

  // Saved Duas Vault
  savedDuaIds: string[];
  savedDuas: DuaItem[];
  isDuaSaved: (duaId: string) => boolean;
  toggleSaveDua: (duaId: string) => boolean;
}

const PREFS_LOCAL_FALLBACK_KEY = 'lawaih_tadabbur_ibadah_prefs_v1';
const SAVED_LOCAL_FALLBACK_KEY = 'lawaih_tadabbur_ibadah_saved_v1';
const PROGRESS_LOCAL_FALLBACK_PREFIX = 'lawaih_tadabbur_ibadah_progress_v1_';

function safeLocalRead<T>(key: string): T | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeLocalWrite(key: string, value: unknown): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore quota / private mode
  }
}

export function selectSequenceDuas(duas: readonly DuaItem[], packKey: SequencePackKey): DuaItem[] {
  const sorted = [...duas].sort((a, b) => a.orderIndex - b.orderIndex);
  switch (packKey) {
    case 'subah_azkar':
      return sorted.filter(
        (d) =>
          d.timeContext === 'fajr_morning' ||
          d.categoryId === 'morning_evening' ||
          d.id === 'dua_waking_up_01'
      );
    case 'shaam_azkar':
      return sorted.filter(
        (d) =>
          d.timeContext === 'asr_evening' ||
          d.categoryId === 'morning_evening'
      );
    case 'sone_ki_duain':
      return sorted.filter(
        (d) =>
          d.timeContext === 'post_isha_sleep' ||
          d.id === 'dua_before_sleep_01' ||
          d.id === 'ruqyah_ayat_ul_kursi_01'
      );
    case 'manzil':
      return sorted.filter((d) => d.categoryId === 'manzil_ruqyah');
    case 'wazifah_karimah':
      return sorted.filter((d) => d.categoryId === 'wazifah_karimah');
    case 'six_kalimas':
      return sorted.filter((d) => d.categoryId === 'six_kalimas');
    default:
      return [];
  }
}

export function useIbadahStore(options: UseIbadahStoreOptions = {}): UseIbadahStoreReturn {
  const {
    initialPack = GOLDEN_SEED_PACK,
    storage: providedStorage,
    mushafAdapter,
    fetchImpl,
    manifestUrl,
    enableBackgroundSync = false,
    salahTimes,
    now,
    onSavedDuasSync,
  } = options;

  const isCustomStorage = Boolean(providedStorage);
  const storageRef = useRef<IbadahStorageAdapter | null>(null);
  if (!storageRef.current) {
    storageRef.current = providedStorage ?? createDefaultIbadahStorage();
  }
  const storage = storageRef.current;

  const mushafResolver = useMemo(
    () => new MushafPointerResolver(mushafAdapter ?? createLawaihMushafAdapter()),
    [mushafAdapter]
  );

  // Instant zero-spinner initial state from bundled GOLDEN_SEED_PACK (or injected initialPack)
  const [pack, setPack] = useState<IbadahPackV1>(initialPack);
  const [dateKey, setDateKey] = useState<string>(() => formatLocalDateKey(now ?? new Date()));

  const [prefs, setPrefs] = useState<IbadahReaderPrefs>(() => {
    if (!isCustomStorage) {
      const local = safeLocalRead<IbadahReaderPrefs>(PREFS_LOCAL_FALLBACK_KEY);
      if (local && typeof local.fontSizePx === 'number') {
        return {
          fontSizePx: clampDuaFontSize(local.fontSizePx),
          showUrdu: Boolean(local.showUrdu),
          showEnglish: Boolean(local.showEnglish),
          showPhonetics: Boolean(local.showPhonetics),
        };
      }
    }
    return DEFAULT_IBADAH_READER_PREFS;
  });

  const [savedDuaIds, setSavedDuaIds] = useState<string[]>(() => {
    if (!isCustomStorage) {
      const local = safeLocalRead<string[]>(SAVED_LOCAL_FALLBACK_KEY);
      if (Array.isArray(local)) return local.filter((x): x is string => typeof x === 'string');
    }
    return [];
  });

  const [dailyProgress, setDailyProgress] = useState<DailyProgressMap>(() => {
    if (!isCustomStorage) {
      const local = safeLocalRead<DailyProgressMap>(
        `${PROGRESS_LOCAL_FALLBACK_PREFIX}${formatLocalDateKey(now ?? new Date())}`
      );
      if (local && typeof local === 'object') return local;
    }
    return {};
  });

  // Update local calendar date key cleanly when `now` prop changes or midnight rolls over
  useEffect(() => {
    if (now) {
      const nextKey = formatLocalDateKey(now);
      if (nextKey !== dateKey) {
        setDateKey(nextKey);
      }
      return;
    }
    const timer = setInterval(() => {
      const currentKey = formatLocalDateKey(new Date());
      setDateKey((prev) => (prev === currentKey ? prev : currentKey));
    }, 60_000);
    return () => clearInterval(timer);
  }, [now, dateKey]);

  // Hydrate pack from IndexedDB immediately + optional silent background R2 sync
  useEffect(() => {
    let cancelled = false;
    const syncService = new IbadahPackSyncService({
      storage,
      fetchImpl,
      manifestUrl,
    });

    (async () => {
      try {
        const booted = await syncService.bootOffline();
        if (!cancelled && booted.pack) {
          setPack(booted.pack);
        }
      } catch {
        // Golden seed pack already active
      }

      if (enableBackgroundSync && !cancelled) {
        try {
          const synced = await syncService.syncFromR2();
          if (!cancelled && synced.result.status === 'updated') {
            setPack(synced.pack);
          }
        } catch {
          // Silent stale-while-revalidate failure never interrupts UI
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [storage, fetchImpl, manifestUrl, enableBackgroundSync]);

  // Hydrate savedDuaIds & reader prefs from IndexedDB once on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (storage.readSavedDuaIds) {
          const ids = await storage.readSavedDuaIds();
          if (!cancelled && ids.length > 0) {
            setSavedDuaIds(ids);
          }
        }
      } catch {
        // ignore storage read error
      }
      try {
        if (storage.readReaderPrefs) {
          const storedPrefs = await storage.readReaderPrefs();
          if (!cancelled && storedPrefs) {
            setPrefs({
              fontSizePx: clampDuaFontSize(storedPrefs.fontSizePx),
              showUrdu: Boolean(storedPrefs.showUrdu),
              showEnglish: Boolean(storedPrefs.showEnglish),
              showPhonetics: Boolean(storedPrefs.showPhonetics),
            });
          }
        }
      } catch {
        // ignore storage read error
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [storage]);

  // Hydrate daily progress whenever calendar dateKey changes (resets cleanly on new day)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        if (storage.readDailyProgress) {
          const map = await storage.readDailyProgress(dateKey);
          if (!cancelled) {
            setDailyProgress(map ?? {});
          }
          return;
        }
      } catch {
        // fallback below
      }
      if (!cancelled) {
        const fallback = !isCustomStorage
          ? safeLocalRead<DailyProgressMap>(`${PROGRESS_LOCAL_FALLBACK_PREFIX}${dateKey}`)
          : null;
        setDailyProgress(fallback ?? {});
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [storage, dateKey, isCustomStorage]);

  const activeTimeSlot = useMemo(
    () => resolveActiveTimeSlot(now ?? new Date(), salahTimes),
    [now, salahTimes]
  );

  // Idle-deferred search index controller (> 200 items deferred via requestIdleCallback;
  // eager on-demand build if user searches before idle callback fires)
  const searchController = useMemo(
    () => createDeferredSearchIndexController(pack),
    [pack]
  );

  useEffect(() => {
    return () => {
      searchController.dispose();
    };
  }, [searchController]);

  const search = useCallback(
    (query: string, opts?: IbadahSearchOptions) => searchController.search(query, opts),
    [searchController]
  );

  const categoryCounts = useMemo(() => {
    const counts: Record<DuaCategoryId, number> = {
      daily_routine: 0,
      salah_masjid: 0,
      morning_evening: 0,
      wazifah_karimah: 0,
      manzil_ruqyah: 0,
      rohani_ilaj: 0,
      durood_istighfar: 0,
      six_kalimas: 0,
      distress_travel: 0,
    };
    for (const dua of pack.duas) {
      if (counts[dua.categoryId] !== undefined) {
        counts[dua.categoryId] += 1;
      }
    }
    return counts;
  }, [pack.duas]);

  const getDuasByCategory = useCallback(
    (categoryId: DuaCategoryId) =>
      pack.duas
        .filter((d) => d.categoryId === categoryId)
        .sort((a, b) => a.orderIndex - b.orderIndex),
    [pack.duas]
  );

  const getSequenceDuas = useCallback(
    (packKey: SequencePackKey) => selectSequenceDuas(pack.duas, packKey),
    [pack.duas]
  );

  const persistPrefs = useCallback(
    (next: IbadahReaderPrefs) => {
      if (!isCustomStorage) {
        safeLocalWrite(PREFS_LOCAL_FALLBACK_KEY, next);
      }
      void storage.writeReaderPrefs?.(next).catch(() => {});
    },
    [storage, isCustomStorage]
  );

  const updatePrefs = useCallback(
    (updater: (prev: IbadahReaderPrefs) => IbadahReaderPrefs) => {
      setPrefs((prev) => {
        const next = updater(prev);
        persistPrefs(next);
        return next;
      });
    },
    [persistPrefs]
  );

  const increaseFontSize = useCallback(() => {
    updatePrefs((p) => ({ ...p, fontSizePx: clampDuaFontSize(p.fontSizePx + 2) }));
  }, [updatePrefs]);

  const decreaseFontSize = useCallback(() => {
    updatePrefs((p) => ({ ...p, fontSizePx: clampDuaFontSize(p.fontSizePx - 2) }));
  }, [updatePrefs]);

  const toggleShowUrdu = useCallback(() => {
    updatePrefs((p) => ({ ...p, showUrdu: !p.showUrdu }));
  }, [updatePrefs]);

  const toggleShowEnglish = useCallback(() => {
    updatePrefs((p) => ({ ...p, showEnglish: !p.showEnglish }));
  }, [updatePrefs]);

  const toggleShowPhonetics = useCallback(() => {
    updatePrefs((p) => ({ ...p, showPhonetics: !p.showPhonetics }));
  }, [updatePrefs]);

  const persistDailyProgress = useCallback(
    (targetDateKey: string, next: DailyProgressMap) => {
      if (!isCustomStorage) {
        safeLocalWrite(`${PROGRESS_LOCAL_FALLBACK_PREFIX}${targetDateKey}`, next);
      }
      void storage.writeDailyProgress?.(targetDateKey, next).catch(() => {});
    },
    [storage, isCustomStorage]
  );

  const getRemainingCount = useCallback(
    (dua: DuaItem): number => {
      const stored = dailyProgress[dua.id];
      if (typeof stored === 'number' && Number.isFinite(stored)) {
        return Math.max(0, Math.min(dua.repetitions, stored));
      }
      return dua.repetitions;
    },
    [dailyProgress]
  );

  const decrementDuaCount = useCallback(
    (dua: DuaItem): number => {
      let computedNext = 0;
      setDailyProgress((prev) => {
        const current =
          typeof prev[dua.id] === 'number' ? prev[dua.id] : dua.repetitions;
        computedNext = Math.max(0, current - 1);
        const nextMap: DailyProgressMap = { ...prev, [dua.id]: computedNext };
        persistDailyProgress(dateKey, nextMap);
        return nextMap;
      });
      return computedNext;
    },
    [dateKey, persistDailyProgress]
  );

  const resetDuaCount = useCallback(
    (dua: DuaItem) => {
      setDailyProgress((prev) => {
        const nextMap: DailyProgressMap = { ...prev, [dua.id]: dua.repetitions };
        persistDailyProgress(dateKey, nextMap);
        return nextMap;
      });
    },
    [dateKey, persistDailyProgress]
  );

  const resetPackProgress = useCallback(
    (duasInPack: readonly DuaItem[]) => {
      setDailyProgress((prev) => {
        const nextMap: DailyProgressMap = { ...prev };
        for (const dua of duasInPack) {
          nextMap[dua.id] = dua.repetitions;
        }
        persistDailyProgress(dateKey, nextMap);
        return nextMap;
      });
    },
    [dateKey, persistDailyProgress]
  );

  const getSequenceProgress = useCallback(
    (packKey: SequencePackKey): SequenceCompletionSummary => {
      const items = selectSequenceDuas(pack.duas, packKey);
      let completed = 0;
      for (const item of items) {
        const rem =
          typeof dailyProgress[item.id] === 'number'
            ? dailyProgress[item.id]
            : item.repetitions;
        if (rem === 0) completed += 1;
      }
      return { completed, total: items.length };
    },
    [pack.duas, dailyProgress]
  );

  const savedSet = useMemo(() => new Set(savedDuaIds), [savedDuaIds]);

  const isDuaSaved = useCallback((duaId: string) => savedSet.has(duaId), [savedSet]);

  const toggleSaveDua = useCallback(
    (duaId: string): boolean => {
      let isNowSaved = false;
      setSavedDuaIds((prev) => {
        const exists = prev.includes(duaId);
        const next = exists ? prev.filter((id) => id !== duaId) : [duaId, ...prev];
        isNowSaved = !exists;
        if (!isCustomStorage) {
          safeLocalWrite(SAVED_LOCAL_FALLBACK_KEY, next);
        }
        void storage.writeSavedDuaIds?.(next).catch(() => {});
        onSavedDuasSync?.(next, duaId, isNowSaved);
        return next;
      });
      return isNowSaved;
    },
    [storage, isCustomStorage, onSavedDuasSync]
  );

  const savedDuas = useMemo(() => {
    const byId = new Map(pack.duas.map((d) => [d.id, d]));
    const out: DuaItem[] = [];
    for (const id of savedDuaIds) {
      const found = byId.get(id);
      if (found) out.push(found);
    }
    return out;
  }, [pack.duas, savedDuaIds]);

  return {
    pack,
    duas: pack.duas,
    guides: pack.guides,
    packVersion: pack.version,
    dateKey,
    activeTimeSlot,
    get searchIndex() {
      return searchController.getIndex();
    },
    mushafResolver,
    search,
    getDuasByCategory,
    getSequenceDuas,
    getSequenceProgress,
    categoryCounts,
    prefs,
    increaseFontSize,
    decreaseFontSize,
    toggleShowUrdu,
    toggleShowEnglish,
    toggleShowPhonetics,
    dailyProgress,
    getRemainingCount,
    decrementDuaCount,
    resetDuaCount,
    resetPackProgress,
    savedDuaIds,
    savedDuas,
    isDuaSaved,
    toggleSaveDua,
  };
}
