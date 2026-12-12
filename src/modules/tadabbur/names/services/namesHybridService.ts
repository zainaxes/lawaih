/**
 * Taffarus Tadabbur — Feature #4: Hybrid Offline-First + Cloudflare D1 Edge Query Service
 * (`namesHybridService.ts`)
 *
 * Architecture:
 *  - Boots instantaneously (`<16ms`) from IndexedDB `core_pack` or bundled `GOLDEN_NAMES_CORE_PACK`
 *    with ZERO network dependency (100% Airplane-Mode ready).
 *  - Merges online Cloudflare D1 edge pages (`/api/tadabbur/names/search`, `/by-letter`, `/by-tier`)
 *    seamlessly when online, deduplicating by canonical `NameEntry.id`.
 *  - Automatically caches fetched letter buckets into IndexedDB `letter_cache` so revisiting
 *    any letter while offline returns the cached edge entries without hitting the network.
 */

import { GOLDEN_NAMES_CORE_PACK } from '../data/goldenSeedNames';
import { searchNamesOffline } from '../search/namesOfflineSearch';
import {
  buildLetterCacheKey,
  createIndexedDbNamesStorage,
  type NamesStorageAdapter,
} from '../storage/namesDb';
import type {
  NameEntry,
  NameGender,
  NameHistoricalTier,
  NamesCorePackV1,
  NamesFilterOptions,
  NamesPageResult,
  NamesQueryParams,
  NamesShortlistState,
} from '../types/names.types';
import { validateNamesCorePack } from '../validators/hanafiNameAuditLock';

export interface NamesHybridServiceOptions {
  storage?: NamesStorageAdapter;
  apiBaseUrl?: string;
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
  seedPack?: NamesCorePackV1;
}

interface WorkerNamesApiPayload {
  items?: NameEntry[];
  nextCursor?: string | null;
  hasMore?: boolean;
}

const DEFAULT_PAGE_LIMIT = 30;
const MAX_PAGE_LIMIT = 50;

function nowMs(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

function clampLimit(limit?: number): number {
  if (!limit || !Number.isFinite(limit) || limit < 1) return DEFAULT_PAGE_LIMIT;
  return Math.min(MAX_PAGE_LIMIT, Math.floor(limit));
}

function mergeUniqueEntries(primary: readonly NameEntry[], secondary: readonly NameEntry[]): NameEntry[] {
  const seen = new Set<string>();
  const out: NameEntry[] = [];
  for (const item of primary) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  for (const item of secondary) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

function appendFilterParams(searchParams: URLSearchParams, filters: NamesFilterOptions): void {
  if (filters.gender) searchParams.set('gender', filters.gender);
  if (filters.tier) searchParams.set('tier', filters.tier);
  if (filters.roleTag) searchParams.set('roleTag', filters.roleTag);
  if (filters.origin && filters.origin !== 'central_asian_global') {
    searchParams.set('origin', filters.origin);
  }
  if (typeof filters.isQuranic === 'boolean') {
    searchParams.set('isQuranic', filters.isQuranic ? '1' : '0');
  }
  if (typeof filters.darulIftaVerified === 'boolean') {
    searchParams.set('darulIftaVerified', filters.darulIftaVerified ? '1' : '0');
  }
  if (typeof filters.maxLength === 'number') {
    searchParams.set('maxLength', String(filters.maxLength));
  }
}

export class NamesHybridService {
  private readonly storage: NamesStorageAdapter;
  private readonly apiBaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly checkOnline: () => boolean;
  private readonly seedPack: NamesCorePackV1;
  private coreEntries: NameEntry[];
  private booted = false;

  constructor(options: NamesHybridServiceOptions = {}) {
    this.storage = options.storage ?? createIndexedDbNamesStorage();
    this.apiBaseUrl = (options.apiBaseUrl ?? '').replace(/\/+$/, '');
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.checkOnline =
      options.isOnline ??
      (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    this.seedPack = options.seedPack ?? GOLDEN_NAMES_CORE_PACK;
    this.coreEntries = [...this.seedPack.entries];
  }

  /**
   * Boots the local offline core pack from IndexedDB (falling back immediately to bundled seed).
   * Zero network calls — guaranteed instant Airplane-Mode readiness.
   */
  async bootOffline(): Promise<{ entries: NameEntry[]; elapsedMs: number }> {
    const t0 = nowMs();
    try {
      const cached = await this.storage.readCorePack();
      if (cached && cached.pack.entries.length > 0) {
        this.coreEntries = [...cached.pack.entries];
      } else {
        validateNamesCorePack(this.seedPack);
        this.coreEntries = [...this.seedPack.entries];
        await this.storage.writeCorePack(this.seedPack, {
          packVersion: this.seedPack.version,
          sha256: 'golden-seed',
          source: 'golden_seed',
          storedAtIso: new Date().toISOString(),
          count: this.seedPack.entries.length,
        });
      }
    } catch {
      this.coreEntries = [...this.seedPack.entries];
    }
    this.booted = true;
    return {
      entries: this.coreEntries,
      elapsedMs: nowMs() - t0,
    };
  }

  getCoreEntriesSync(): readonly NameEntry[] {
    return this.coreEntries;
  }

  /**
   * Instant synchronous local search (`<16ms`) directly over the loaded core pack.
   */
  searchLocalSync(params: NamesQueryParams): NamesPageResult {
    const t0 = nowMs();
    const limit = clampLimit(params.limit);
    const allMatches = searchNamesOffline(this.coreEntries, params.query ?? '', params);
    const items = allMatches.slice(0, limit);
    return {
      items,
      nextCursor: null,
      hasMore: allMatches.length > limit,
      totalEstimated: allMatches.length,
      source: 'offline_core',
      elapsedMs: nowMs() - t0,
    };
  }

  private canQueryEdge(): boolean {
    return Boolean(this.apiBaseUrl && this.checkOnline() && typeof this.fetchImpl === 'function');
  }

  private async fetchEdgePage(pathAndQuery: string): Promise<WorkerNamesApiPayload | null> {
    if (!this.canQueryEdge()) return null;
    try {
      const res = await this.fetchImpl(`${this.apiBaseUrl}${pathAndQuery}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const data = (await res.json()) as WorkerNamesApiPayload;
      if (!Array.isArray(data.items)) return null;
      return data;
    } catch {
      return null;
    }
  }

  /**
   * Unified search: returns local matches immediately offline, or merges with D1 FTS5 edge page online.
   */
  async searchNames(params: NamesQueryParams): Promise<NamesPageResult> {
    const t0 = nowMs();
    if (!this.booted) {
      await this.bootOffline();
    }

    const limit = clampLimit(params.limit);
    const localPool = await this.storage.readAllCachedEntries();
    const basePool = localPool.length > 0 ? localPool : this.coreEntries;
    const localHits = searchNamesOffline(basePool, params.query ?? '', params);

    if (!this.canQueryEdge()) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: 'offline_core',
        elapsedMs: nowMs() - t0,
      };
    }

    const sp = new URLSearchParams();
    if (params.query?.trim()) sp.set('q', params.query.trim());
    if (params.cursor) sp.set('cursor', params.cursor);
    sp.set('limit', String(limit));
    appendFilterParams(sp, params);

    const edge = await this.fetchEdgePage(`/api/tadabbur/names/search?${sp.toString()}`);
    if (!edge) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: 'offline_core',
        elapsedMs: nowMs() - t0,
      };
    }

    // If paginating beyond page 1, return exact D1 edge page; on page 1 merge with local hits
    const items = params.cursor
      ? edge.items ?? []
      : mergeUniqueEntries(edge.items ?? [], localHits).slice(0, limit);

    return {
      items,
      nextCursor: edge.nextCursor ?? null,
      hasMore: Boolean(edge.hasMore),
      totalEstimated: Math.max(items.length, localHits.length),
      source: params.cursor ? 'd1_edge' : 'hybrid_merged',
      elapsedMs: nowMs() - t0,
    };
  }

  /**
   * Letter-rail query (`A-Z` or `ا-ے`): serves cached letter buckets + core pack offline,
   * and fetches + caches D1 pages online for zero-latency offline revisits.
   */
  async getNamesByLetter(params: {
    gender: NameGender;
    script: 'en' | 'ur';
    letter: string;
    cursor?: string | null;
    limit?: number;
    filters?: Omit<NamesFilterOptions, 'gender' | 'firstLetterEn' | 'firstLetterUr'>;
  }): Promise<NamesPageResult> {
    const t0 = nowMs();
    if (!this.booted) {
      await this.bootOffline();
    }

    const limit = clampLimit(params.limit);
    const letterFilter: NamesFilterOptions = {
      ...(params.filters ?? {}),
      gender: params.gender,
      ...(params.script === 'en'
        ? { firstLetterEn: params.letter.trim().toUpperCase() }
        : { firstLetterUr: params.letter.trim() }),
    };

    const cachedBucket = await this.storage.readLetterBucket(
      params.gender,
      params.script,
      params.letter
    );
    const combinedOfflinePool = cachedBucket
      ? mergeUniqueEntries(cachedBucket.items, this.coreEntries)
      : this.coreEntries;
    const localHits = searchNamesOffline(combinedOfflinePool, '', letterFilter);

    if (!this.canQueryEdge()) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: cachedBucket ? 'offline_letter_cache' : 'offline_core',
        elapsedMs: nowMs() - t0,
      };
    }

    const sp = new URLSearchParams({
      gender: params.gender,
      script: params.script,
      letter: params.script === 'en' ? params.letter.trim().toUpperCase() : params.letter.trim(),
      limit: String(limit),
    });
    if (params.cursor) sp.set('cursor', params.cursor);
    if (params.filters) appendFilterParams(sp, params.filters);

    const edge = await this.fetchEdgePage(`/api/tadabbur/names/by-letter?${sp.toString()}`);
    if (!edge) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: cachedBucket ? 'offline_letter_cache' : 'offline_core',
        elapsedMs: nowMs() - t0,
      };
    }

    const edgeItems = edge.items ?? [];
    const mergedForCache = mergeUniqueEntries(cachedBucket?.items ?? [], edgeItems);
    await this.storage.writeLetterBucket({
      cacheKey: buildLetterCacheKey(params.gender, params.script, params.letter),
      gender: params.gender,
      script: params.script,
      letter: params.script === 'en' ? params.letter.trim().toUpperCase() : params.letter.trim(),
      items: mergedForCache,
      nextCursor: edge.nextCursor ?? null,
      storedAtIso: new Date().toISOString(),
    });

    const items = params.cursor
      ? edgeItems
      : mergeUniqueEntries(edgeItems, localHits).slice(0, limit);

    return {
      items,
      nextCursor: edge.nextCursor ?? null,
      hasMore: Boolean(edge.hasMore),
      totalEstimated: Math.max(items.length, mergedForCache.length),
      source: params.cursor ? 'd1_edge' : 'hybrid_merged',
      elapsedMs: nowMs() - t0,
    };
  }

  /**
   * Unified A–Z / ا–ی letter-rail query supporting `gender: 'all' | 'boy' | 'girl'` and `origin`
   * filtering, backed by IndexedDB `letter_cache` + Core Pack offline and D1 cursor paging online.
   */
  async getByLetter(params: {
    script: 'en' | 'ur';
    letter: string;
    gender?: 'all' | NameGender;
    origin?: NamesFilterOptions['origin'];
    cursor?: string | null;
    limit?: number;
  }): Promise<NamesPageResult> {
    if (params.gender === 'boy' || params.gender === 'girl') {
      return this.getNamesByLetter({
        gender: params.gender,
        script: params.script,
        letter: params.letter,
        cursor: params.cursor,
        limit: params.limit,
        filters: params.origin ? { origin: params.origin } : undefined,
      });
    }

    const t0 = nowMs();
    if (!this.booted) {
      await this.bootOffline();
    }

    const limit = clampLimit(params.limit);
    const normalizedLetter =
      params.script === 'en' ? params.letter.trim().toUpperCase() : params.letter.trim();
    const letterFilter: NamesFilterOptions = {
      origin: params.origin,
      ...(params.script === 'en'
        ? { firstLetterEn: normalizedLetter }
        : { firstLetterUr: normalizedLetter }),
    };

    const [boyBucket, girlBucket] = await Promise.all([
      this.storage.readLetterBucket('boy', params.script, normalizedLetter),
      this.storage.readLetterBucket('girl', params.script, normalizedLetter),
    ]);
    const cachedItems = mergeUniqueEntries(boyBucket?.items ?? [], girlBucket?.items ?? []);
    const combinedOfflinePool =
      cachedItems.length > 0
        ? mergeUniqueEntries(cachedItems, this.coreEntries)
        : this.coreEntries;
    const localHits = searchNamesOffline(combinedOfflinePool, '', letterFilter);

    if (!this.canQueryEdge()) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: cachedItems.length > 0 ? 'offline_letter_cache' : 'offline_core',
        elapsedMs: nowMs() - t0,
      };
    }

    const sp = new URLSearchParams({
      script: params.script,
      letter: normalizedLetter,
      limit: String(limit),
    });
    if (params.cursor) sp.set('cursor', params.cursor);
    if (params.origin && params.origin !== 'central_asian_global') {
      sp.set('origin', params.origin);
    }

    const edge = await this.fetchEdgePage(`/api/tadabbur/names/by-letter?${sp.toString()}`);
    if (!edge) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: cachedItems.length > 0 ? 'offline_letter_cache' : 'offline_core',
        elapsedMs: nowMs() - t0,
      };
    }

    const edgeItems = edge.items ?? [];
    const edgeBoys = edgeItems.filter((item) => item.gender === 'boy');
    const edgeGirls = edgeItems.filter((item) => item.gender === 'girl');
    const nowIso = new Date().toISOString();

    await Promise.all([
      edgeBoys.length > 0
        ? this.storage.writeLetterBucket({
            cacheKey: buildLetterCacheKey('boy', params.script, normalizedLetter),
            gender: 'boy',
            script: params.script,
            letter: normalizedLetter,
            items: mergeUniqueEntries(boyBucket?.items ?? [], edgeBoys),
            nextCursor: edge.nextCursor ?? null,
            storedAtIso: nowIso,
          })
        : Promise.resolve(),
      edgeGirls.length > 0
        ? this.storage.writeLetterBucket({
            cacheKey: buildLetterCacheKey('girl', params.script, normalizedLetter),
            gender: 'girl',
            script: params.script,
            letter: normalizedLetter,
            items: mergeUniqueEntries(girlBucket?.items ?? [], edgeGirls),
            nextCursor: edge.nextCursor ?? null,
            storedAtIso: nowIso,
          })
        : Promise.resolve(),
    ]);

    const filteredEdge = params.origin === 'central_asian_global'
      ? searchNamesOffline(edgeItems, '', letterFilter)
      : edgeItems;

    const items = params.cursor
      ? filteredEdge
      : mergeUniqueEntries(filteredEdge, localHits).slice(0, limit);

    return {
      items,
      nextCursor: edge.nextCursor ?? null,
      hasMore: Boolean(edge.hasMore),
      totalEstimated: Math.max(items.length, localHits.length),
      source: params.cursor ? 'd1_edge' : 'hybrid_merged',
      elapsedMs: nowMs() - t0,
    };
  }

  /**
   * 5-Tier Historical Catalog query (`anbiya`, `righteous_pre_islam`, `ashab`, `awliya`, `general_dictionary`).
   */
  async getNamesByTier(params: {
    tier: NameHistoricalTier;
    gender?: NameGender;
    cursor?: string | null;
    limit?: number;
    filters?: Omit<NamesFilterOptions, 'tier' | 'gender'>;
  }): Promise<NamesPageResult> {
    const t0 = nowMs();
    if (!this.booted) {
      await this.bootOffline();
    }

    const limit = clampLimit(params.limit);
    const tierFilter: NamesFilterOptions = {
      ...(params.filters ?? {}),
      tier: params.tier,
      gender: params.gender,
    };
    const localHits = searchNamesOffline(this.coreEntries, '', tierFilter);

    if (!this.canQueryEdge()) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: 'offline_core',
        elapsedMs: nowMs() - t0,
      };
    }

    const sp = new URLSearchParams({
      tier: params.tier,
      limit: String(limit),
    });
    if (params.gender) sp.set('gender', params.gender);
    if (params.cursor) sp.set('cursor', params.cursor);
    if (params.filters) appendFilterParams(sp, params.filters);

    const edge = await this.fetchEdgePage(`/api/tadabbur/names/by-tier?${sp.toString()}`);
    if (!edge) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: 'offline_core',
        elapsedMs: nowMs() - t0,
      };
    }

    const items = params.cursor
      ? edge.items ?? []
      : mergeUniqueEntries(edge.items ?? [], localHits).slice(0, limit);

    return {
      items,
      nextCursor: edge.nextCursor ?? null,
      hasMore: Boolean(edge.hasMore),
      totalEstimated: Math.max(items.length, localHits.length),
      source: params.cursor ? 'd1_edge' : 'hybrid_merged',
      elapsedMs: nowMs() - t0,
    };
  }

  /* ==========================================================================
   * Shortlist Persistence (Independent Boys & Girls Lists)
   * ========================================================================== */

  async getShortlist(): Promise<NamesShortlistState> {
    return this.storage.readShortlist();
  }

  async toggleShortlist(
    gender: NameGender,
    nameId: string
  ): Promise<{ state: NamesShortlistState; isSaved: boolean }> {
    return this.storage.toggleShortlistName(gender, nameId);
  }

  async getShortlistedEntries(gender: NameGender): Promise<NameEntry[]> {
    const [shortlist, pool] = await Promise.all([
      this.storage.readShortlist(),
      this.storage.readAllCachedEntries(),
    ]);
    const idSet = new Set(shortlist[gender]);
    const source = pool.length > 0 ? pool : this.coreEntries;
    return source.filter((entry) => entry.gender === gender && idSet.has(entry.id));
  }
}
