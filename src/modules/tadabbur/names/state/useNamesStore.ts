/**
 * Taffarus Tadabbur — Feature #4: Unified Hybrid Browse & Shortlist Store (`useNamesStore.ts`)
 *
 * Architecture:
 *  - Zero-lag local-first UX: computes `searchNamesOffline` synchronously (<16ms) from the
 *    loaded Core Pack BEFORE any online Cloudflare D1 edge fetch resolves.
 *  - Smooth hybrid edge merge: when online with `apiBaseUrl`, appends & deduplicates D1
 *    results by canonical `NameEntry.id` with zero flicker and supports cursor `loadMore()`.
 *  - Persisted Shortlist: syncs independent Boys & Girls shortlists via `namesDb`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { GOLDEN_NAMES_CORE_PACK } from '../data/goldenSeedNames';
import { matchesNameFilters, searchNamesOffline } from '../search/namesOfflineSearch';
import {
  NamesHybridService,
  type NamesHybridServiceOptions,
} from '../services/namesHybridService';
import {
  createEmptyShortlistState,
  type NamesStorageAdapter,
} from '../storage/namesDb';
import type {
  NameEntry,
  NameGender,
  NameHistoricalTier,
  NameRoleTag,
  NameSourceCitation,
  NamesCorePackV1,
  NamesFilterOptions,
  NamesOriginFilter,
  NamesShortlistState,
} from '../types/names.types';

export type NamesGenderSelection = 'all' | NameGender;

export interface NamesFilterState {
  query: string;
  gender: NamesGenderSelection;
  tier?: NameHistoricalTier;
  roleTag?: NameRoleTag;
  origin?: NamesOriginFilter;
  isQuranic: boolean;
  darulIftaVerified: boolean;
  maxLength?: number;
  compoundPrefix: boolean;
}

export type NamesFilterKey =
  | 'query'
  | 'gender'
  | 'tier'
  | 'roleTag'
  | 'origin'
  | 'isQuranic'
  | 'darulIftaVerified'
  | 'maxLength'
  | 'compoundPrefix';

export function createInitialNamesFilterState(
  overrides: Partial<NamesFilterState> = {}
): NamesFilterState {
  return {
    query: '',
    gender: 'all',
    tier: undefined,
    roleTag: undefined,
    origin: undefined,
    isQuranic: false,
    darulIftaVerified: false,
    maxLength: undefined,
    compoundPrefix: false,
    ...overrides,
  };
}

/**
 * Returns `true` when any search query or structured discovery filter (beyond top-level gender)
 * is active, switching the Browse tab cleanly from Discovery Rails into `NamesResultsList`.
 */
export function hasActiveNamesFilter(state: NamesFilterState): boolean {
  return Boolean(
    state.query.trim().length > 0 ||
      state.tier ||
      state.roleTag ||
      state.origin ||
      state.isQuranic ||
      state.darulIftaVerified ||
      typeof state.maxLength === 'number' ||
      state.compoundPrefix
  );
}

export function toNamesFilterOptions(state: NamesFilterState): NamesFilterOptions {
  return {
    gender: state.gender === 'all' ? undefined : state.gender,
    tier: state.tier,
    roleTag: state.roleTag,
    origin: state.origin,
    isQuranic: state.isQuranic ? true : undefined,
    darulIftaVerified: state.darulIftaVerified ? true : undefined,
    maxLength: state.maxLength,
    compoundPrefix: state.compoundPrefix ? true : undefined,
  };
}

export function clearSingleNamesFilter(
  state: NamesFilterState,
  key: NamesFilterKey
): NamesFilterState {
  switch (key) {
    case 'query':
      return { ...state, query: '' };
    case 'gender':
      return { ...state, gender: 'all' };
    case 'tier':
      return { ...state, tier: undefined };
    case 'roleTag':
      return { ...state, roleTag: undefined };
    case 'origin':
      return { ...state, origin: undefined };
    case 'isQuranic':
      return { ...state, isQuranic: false };
    case 'darulIftaVerified':
      return { ...state, darulIftaVerified: false };
    case 'maxLength':
      return { ...state, maxLength: undefined };
    case 'compoundPrefix':
      return { ...state, compoundPrefix: false };
  }
}

export function computeOfflineBrowseResults(
  entries: readonly NameEntry[],
  state: NamesFilterState
): { items: NameEntry[]; elapsedMs: number } {
  const t0 =
    typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now();
  const options = toNamesFilterOptions(state);
  const items = searchNamesOffline(entries, state.query, options);
  const elapsedMs =
    (typeof performance !== 'undefined' && typeof performance.now === 'function'
      ? performance.now()
      : Date.now()) - t0;
  return { items, elapsedMs };
}

export function mergeRemoteNameEntries(
  local: readonly NameEntry[],
  remote: readonly NameEntry[],
  state: NamesFilterState
): NameEntry[] {
  const options = toNamesFilterOptions(state);
  const seen = new Set<string>();
  const out: NameEntry[] = [];

  for (const entry of local) {
    if (!seen.has(entry.id)) {
      seen.add(entry.id);
      out.push(entry);
    }
  }
  for (const entry of remote) {
    if (seen.has(entry.id)) continue;
    const compactLength = entry.english.replace(/[^a-zA-Z]/g, '').length;
    if (!matchesNameFilters(entry, compactLength, options)) continue;
    seen.add(entry.id);
    out.push(entry);
  }
  return out;
}

export function resolveNameCitation(entry: NameEntry): NameSourceCitation {
  if (entry.sourceCitation?.bookOrAuthority) {
    return entry.sourceCitation;
  }
  return {
    bookOrAuthority: entry.citationLabel ?? 'Naam Rakhne ke Ahkam · Maktaba-tul-Madina',
    url: entry.sourceCitation?.url,
  };
}

export function buildShareNameText(entry: NameEntry): string {
  const lines = [
    `${entry.arabic} | ${entry.urdu}`,
    `${entry.english} (${entry.phonetic})`,
    `Meaning (EN): ${entry.meaning.en}`,
    `معنی (اردو): ${entry.meaning.ur}`,
  ];
  if (entry.quranReference) {
    lines.push(`Quranic Reference: ${entry.quranReference}`);
  }
  lines.push('— Taffarus');
  return lines.join('\n');
}

export function buildShareShortlistText(
  entries: readonly NameEntry[],
  gender: NameGender
): string {
  const heading =
    gender === 'boy' ? 'Islamic Baby Boy Names Shortlist' : 'Islamic Baby Girl Names Shortlist';
  if (entries.length === 0) {
    return `${heading}\n(No names saved yet)\n— Taffarus`;
  }
  const rows = entries.map(
    (entry, idx) =>
      `${idx + 1}. ${entry.english} (${entry.arabic} / ${entry.urdu}) — ${entry.meaning.en}`
  );
  return [heading, '', ...rows, '', '— Taffarus'].join('\n');
}

export async function shareOrCopyText(
  title: string,
  text: string
): Promise<'shared' | 'copied' | 'fallback'> {
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text });
      return 'shared';
    } catch {
      // Fall through to clipboard copy if user dismissed share sheet or share unsupported
    }
  }
  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.writeText === 'function'
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return 'copied';
    } catch {
      return 'fallback';
    }
  }
  return 'fallback';
}

export interface UseNamesStoreOptions {
  service?: NamesHybridService;
  storage?: NamesStorageAdapter;
  seedPack?: NamesCorePackV1;
  apiBaseUrl?: string;
  r2BaseUrl?: string;
  fetchImpl?: typeof fetch;
  /** Deterministic online override for tests / offline preview. */
  isOnline?: boolean;
  initialFilters?: Partial<NamesFilterState>;
  initialShortlist?: NamesShortlistState;
}

export interface UseNamesStoreReturn {
  service: NamesHybridService;
  coreEntries: readonly NameEntry[];
  corePackSource: 'r2_synced' | 'golden_seed';
  isDegraded: boolean;
  degradedMessage: string | null;
  retrySync: () => void;
  filters: NamesFilterState;
  isFiltering: boolean;
  results: NameEntry[];
  offlineElapsedMs: number;
  isOnline: boolean;
  isRemoteLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  nextCursor: string | null;
  isOfflineScoped: boolean;
  shortlistState: NamesShortlistState;
  shortlistIds: ReadonlySet<string>;
  shortlistTotalCount: number;
  shortlistBoyEntries: NameEntry[];
  shortlistGirlEntries: NameEntry[];
  isShortlisted: (entryId: string) => boolean;
  toggleShortlist: (entry: NameEntry) => Promise<boolean>;
  setQuery: (query: string) => void;
  setGender: (gender: NamesGenderSelection) => void;
  setTier: (tier?: NameHistoricalTier) => void;
  setRoleTag: (roleTag?: NameRoleTag) => void;
  setOrigin: (origin?: NamesOriginFilter) => void;
  toggleQuranic: () => void;
  toggleDarulIftaVerified: () => void;
  toggleShortNames: () => void;
  toggleCompoundPrefix: () => void;
  clearFilter: (key: NamesFilterKey) => void;
  clearAllFilters: () => void;
  loadMore: () => Promise<void>;
  countForTier: (tier: NameHistoricalTier) => number;
}

export function useNamesStore(options: UseNamesStoreOptions = {}): UseNamesStoreReturn {
  const seedPack = options.seedPack ?? GOLDEN_NAMES_CORE_PACK;
  const [browserOnline, setBrowserOnline] = useState<boolean>(() => {
    if (typeof options.isOnline === 'boolean') return options.isOnline;
    return typeof navigator === 'undefined' ? true : navigator.onLine !== false;
  });

  const effectiveOnline =
    typeof options.isOnline === 'boolean' ? options.isOnline : browserOnline;

  useEffect(() => {
    if (typeof options.isOnline === 'boolean' || typeof window === 'undefined') return;
    const handleOnline = () => setBrowserOnline(true);
    const handleOffline = () => setBrowserOnline(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [options.isOnline]);

  const serviceRef = useRef<NamesHybridService | null>(options.service ?? null);
  if (!serviceRef.current) {
    const svcOptions: NamesHybridServiceOptions = {
      storage: options.storage,
      apiBaseUrl: options.apiBaseUrl,
      r2BaseUrl: options.r2BaseUrl,
      fetchImpl: options.fetchImpl,
      seedPack,
      isOnline: () => effectiveOnline,
    };
    serviceRef.current = new NamesHybridService(svcOptions);
  }
  const service = serviceRef.current;

  const [coreEntries, setCoreEntries] = useState<NameEntry[]>(() => [...seedPack.entries]);
  const [corePackSource, setCorePackSource] = useState<'r2_synced' | 'golden_seed'>('golden_seed');
  const [coreDegradedError, setCoreDegradedError] = useState<string | null>(null);
  const [edgeDegradedError, setEdgeDegradedError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState<number>(0);

  const [filters, setFilters] = useState<NamesFilterState>(() =>
    createInitialNamesFilterState(options.initialFilters)
  );
  const [shortlistState, setShortlistState] = useState<NamesShortlistState>(
    () => options.initialShortlist ?? createEmptyShortlistState()
  );

  // Remote D1 overlay state (strictly additive on top of synchronous local hits)
  const [remoteEntries, setRemoteEntries] = useState<NameEntry[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [isRemoteLoading, setIsRemoteLoading] = useState<boolean>(false);
  const [isLoadingMore, setIsLoadingMore] = useState<boolean>(false);

  // Keep a lookup index of every seen entry (core + remote) so shortlisted remote names resolve cleanly
  const knownEntriesMapRef = useRef<Map<string, NameEntry>>(
    new Map(seedPack.entries.map((entry) => [entry.id, entry]))
  );

  // Hydrate IndexedDB core pack + shortlist instantly on mount, then upgrade from R2 when online
  useEffect(() => {
    let mounted = true;
    void (async () => {
      const [boot, savedShortlist] = await Promise.all([
        service.bootOffline(),
        service.getShortlist(),
      ]);
      if (!mounted) return;
      for (const entry of boot.entries) {
        knownEntriesMapRef.current.set(entry.id, entry);
      }
      setCoreEntries(boot.entries);
      setCorePackSource(boot.source);
      if (!options.initialShortlist) {
        setShortlistState(savedShortlist);
      }

      if (effectiveOnline) {
        const hydration = await service.hydrateCorePackFromR2({ force: retryNonce > 0 });
        if (!mounted) return;
        for (const entry of hydration.entries) {
          knownEntriesMapRef.current.set(entry.id, entry);
        }
        setCoreEntries(hydration.entries);
        setCorePackSource(hydration.source);
        setCoreDegradedError(
          hydration.error && hydration.source === 'golden_seed' ? hydration.error : null
        );
      }
    })();
    return () => {
      mounted = false;
    };
  }, [service, options.initialShortlist, effectiveOnline, retryNonce]);

  // Synchronous <16ms local Core Pack results — ALWAYS renders before any edge query resolves
  const localComputation = useMemo(
    () => computeOfflineBrowseResults(coreEntries, filters),
    [coreEntries, filters]
  );

  const isFiltering = useMemo(() => hasActiveNamesFilter(filters), [filters]);

  // Background online D1 query merge when actively searching/filtering & apiBaseUrl is configured
  useEffect(() => {
    setRemoteEntries([]);
    setNextCursor(null);
    setHasMore(false);

    if (!isFiltering || !effectiveOnline || !options.apiBaseUrl) {
      setIsRemoteLoading(false);
      return;
    }

    let cancelled = false;
    setIsRemoteLoading(true);
    const filterOpts = toNamesFilterOptions(filters);

    const requestPromise =
      filters.tier && !filters.query.trim()
        ? service.getNamesByTier({
            tier: filters.tier,
            gender: filterOpts.gender,
            limit: 30,
            filters: {
              roleTag: filterOpts.roleTag,
              origin: filterOpts.origin,
              isQuranic: filterOpts.isQuranic,
              darulIftaVerified: filterOpts.darulIftaVerified,
              maxLength: filterOpts.maxLength,
              compoundPrefix: filterOpts.compoundPrefix,
            },
          })
        : service.searchNames({
            ...filterOpts,
            query: filters.query,
            limit: 30,
          });

    void requestPromise
      .then((page) => {
        if (cancelled) return;
        for (const item of page.items) {
          knownEntriesMapRef.current.set(item.id, item);
        }
        if (page.degraded && page.error) {
          setEdgeDegradedError(page.error);
        } else {
          setEdgeDegradedError(null);
        }
        if (page.source === 'hybrid_merged' || page.source === 'd1_edge') {
          setRemoteEntries(page.items);
          setNextCursor(page.nextCursor);
          setHasMore(page.hasMore);
        }
      })
      .finally(() => {
        if (!cancelled) setIsRemoteLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [filters, isFiltering, effectiveOnline, options.apiBaseUrl, service, retryNonce]);

  const results = useMemo(() => {
    if (remoteEntries.length === 0) return localComputation.items;
    return mergeRemoteNameEntries(localComputation.items, remoteEntries, filters);
  }, [localComputation.items, remoteEntries, filters]);

  const loadMore = useCallback(async () => {
    if (!effectiveOnline || !nextCursor || isLoadingMore) return;
    setIsLoadingMore(true);
    try {
      const filterOpts = toNamesFilterOptions(filters);
      const page =
        filters.tier && !filters.query.trim()
          ? await service.getNamesByTier({
              tier: filters.tier,
              gender: filterOpts.gender,
              cursor: nextCursor,
              limit: 30,
              filters: {
                roleTag: filterOpts.roleTag,
                origin: filterOpts.origin,
                isQuranic: filterOpts.isQuranic,
                darulIftaVerified: filterOpts.darulIftaVerified,
                maxLength: filterOpts.maxLength,
                compoundPrefix: filterOpts.compoundPrefix,
              },
            })
          : await service.searchNames({
              ...filterOpts,
              query: filters.query,
              cursor: nextCursor,
              limit: 30,
            });

      for (const item of page.items) {
        knownEntriesMapRef.current.set(item.id, item);
      }
      setRemoteEntries((prev) => [...prev, ...page.items]);
      setNextCursor(page.nextCursor);
      setHasMore(page.hasMore);
    } finally {
      setIsLoadingMore(false);
    }
  }, [effectiveOnline, nextCursor, isLoadingMore, filters, service]);

  // Shortlist helpers
  const shortlistIds = useMemo(() => {
    const set = new Set<string>();
    for (const id of shortlistState.boy) set.add(id);
    for (const id of shortlistState.girl) set.add(id);
    return set;
  }, [shortlistState]);

  const isShortlisted = useCallback(
    (entryId: string) => shortlistIds.has(entryId),
    [shortlistIds]
  );

  const toggleShortlist = useCallback(
    async (entry: NameEntry): Promise<boolean> => {
      knownEntriesMapRef.current.set(entry.id, entry);
      const { state, isSaved } = await service.toggleShortlist(entry.gender, entry.id);
      setShortlistState(state);
      return isSaved;
    },
    [service]
  );

  const shortlistBoyEntries = useMemo(() => {
    const out: NameEntry[] = [];
    for (const id of shortlistState.boy) {
      const found =
        knownEntriesMapRef.current.get(id) ?? coreEntries.find((entry) => entry.id === id);
      if (found) out.push(found);
    }
    return out;
  }, [shortlistState.boy, coreEntries]);

  const shortlistGirlEntries = useMemo(() => {
    const out: NameEntry[] = [];
    for (const id of shortlistState.girl) {
      const found =
        knownEntriesMapRef.current.get(id) ?? coreEntries.find((entry) => entry.id === id);
      if (found) out.push(found);
    }
    return out;
  }, [shortlistState.girl, coreEntries]);

  // Filter actions
  const setQuery = useCallback((query: string) => {
    setFilters((prev) => ({ ...prev, query }));
  }, []);

  const setGender = useCallback((gender: NamesGenderSelection) => {
    setFilters((prev) => ({ ...prev, gender }));
  }, []);

  const setTier = useCallback((tier?: NameHistoricalTier) => {
    setFilters((prev) => ({ ...prev, tier: prev.tier === tier ? undefined : tier }));
  }, []);

  const setRoleTag = useCallback((roleTag?: NameRoleTag) => {
    setFilters((prev) => ({ ...prev, roleTag: prev.roleTag === roleTag ? undefined : roleTag }));
  }, []);

  const setOrigin = useCallback((origin?: NamesOriginFilter) => {
    setFilters((prev) => ({ ...prev, origin: prev.origin === origin ? undefined : origin }));
  }, []);

  const toggleQuranic = useCallback(() => {
    setFilters((prev) => ({ ...prev, isQuranic: !prev.isQuranic }));
  }, []);

  const toggleDarulIftaVerified = useCallback(() => {
    setFilters((prev) => ({ ...prev, darulIftaVerified: !prev.darulIftaVerified }));
  }, []);

  const toggleShortNames = useCallback(() => {
    setFilters((prev) => ({ ...prev, maxLength: prev.maxLength === 5 ? undefined : 5 }));
  }, []);

  const toggleCompoundPrefix = useCallback(() => {
    setFilters((prev) => ({ ...prev, compoundPrefix: !prev.compoundPrefix }));
  }, []);

  const clearFilter = useCallback((key: NamesFilterKey) => {
    setFilters((prev) => clearSingleNamesFilter(prev, key));
  }, []);

  const clearAllFilters = useCallback(() => {
    setFilters(createInitialNamesFilterState());
  }, []);

  const countForTier = useCallback(
    (tier: NameHistoricalTier) => {
      let count = 0;
      for (const entry of coreEntries) {
        if (entry.tier !== tier) continue;
        if (filters.gender !== 'all' && entry.gender !== filters.gender) continue;
        count += 1;
      }
      return count;
    },
    [coreEntries, filters.gender]
  );

  const retrySync = useCallback(() => {
    setCoreDegradedError(null);
    setEdgeDegradedError(null);
    setRetryNonce((n) => n + 1);
  }, []);

  const degradedMessage = edgeDegradedError || coreDegradedError;
  const isDegraded = Boolean(degradedMessage);

  return {
    service,
    coreEntries,
    corePackSource,
    isDegraded,
    degradedMessage,
    retrySync,
    filters,
    isFiltering,
    results,
    offlineElapsedMs: localComputation.elapsedMs,
    isOnline: effectiveOnline,
    isRemoteLoading,
    isLoadingMore,
    hasMore,
    nextCursor,
    isOfflineScoped: !effectiveOnline || !options.apiBaseUrl,
    shortlistState,
    shortlistIds,
    shortlistTotalCount: shortlistState.boy.length + shortlistState.girl.length,
    shortlistBoyEntries,
    shortlistGirlEntries,
    isShortlisted,
    toggleShortlist,
    setQuery,
    setGender,
    setTier,
    setRoleTag,
    setOrigin,
    toggleQuranic,
    toggleDarulIftaVerified,
    toggleShortNames,
    toggleCompoundPrefix,
    clearFilter,
    clearAllFilters,
    loadMore,
    countForTier,
  };
}
