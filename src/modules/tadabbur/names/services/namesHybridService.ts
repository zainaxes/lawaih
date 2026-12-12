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
  r2BaseUrl?: string;
  fetchImpl?: typeof fetch;
  isOnline?: () => boolean;
  seedPack?: NamesCorePackV1;
}

export interface NamesCoreHydrationResult {
  entries: NameEntry[];
  hydratedFromR2: boolean;
  source: 'r2_synced' | 'golden_seed';
  packVersion: string;
  error: string | null;
}

interface WorkerNamesApiPayload {
  items?: NameEntry[];
  nextCursor?: string | null;
  hasMore?: boolean;
}

interface EdgeFetchResult {
  payload: WorkerNamesApiPayload | null;
  error: string | null;
}

interface NamesCoreManifestPayload {
  version?: string;
  sha256?: string;
  count?: number;
}

export const DEFAULT_NAMES_R2_PUBLIC_BASE_URL =
  'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev';
export const NAMES_CORE_PACK_R2_KEY = 'names/names_core_v1.json.gz';
export const NAMES_CORE_MANIFEST_R2_KEY = 'names/names_core_manifest.json';

const DEFAULT_PAGE_LIMIT = 30;
const MAX_PAGE_LIMIT = 50;

export function resolveNamesR2BaseUrl(override?: string): string {
  if (override && override.trim()) {
    return override.trim().replace(/\/+$/, '');
  }
  const metaEnv = (
    import.meta as unknown as { env?: Record<string, string | undefined> }
  )?.env;
  const procEnv =
    typeof process !== 'undefined' && process.env ? process.env : undefined;

  const configured =
    metaEnv?.VITE_R2_PUBLIC_BASE_URL ||
    metaEnv?.VITE_TADABBUR_R2_BASE_URL ||
    procEnv?.EXPO_PUBLIC_R2_PUBLIC_BASE_URL ||
    procEnv?.EXPO_PUBLIC_TADABBUR_R2_BASE_URL ||
    procEnv?.VITE_R2_PUBLIC_BASE_URL ||
    procEnv?.R2_PUBLIC_BASE_URL ||
    DEFAULT_NAMES_R2_PUBLIC_BASE_URL;

  return configured.trim().replace(/\/+$/, '');
}

function isGzipMagicBytes(bytes: Uint8Array): boolean {
  return bytes.byteLength >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
}

async function decodeJsonOrGzipPayload<T>(response: Response): Promise<T> {
  const buf = await response.arrayBuffer();
  const bytes = new Uint8Array(buf);
  if (isGzipMagicBytes(bytes)) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error('DecompressionStream("gzip") is unavailable in this runtime.');
    }
    const stream = new DecompressionStream('gzip');
    const writer = stream.writable.getWriter();
    const writeDone = writer.write(bytes as unknown as BufferSource).then(() => writer.close());
    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        total += value.byteLength;
      }
    }
    await writeDone;
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return JSON.parse(new TextDecoder('utf-8').decode(merged)) as T;
  }
  return JSON.parse(new TextDecoder('utf-8').decode(bytes)) as T;
}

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
  private readonly r2BaseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly checkOnline: () => boolean;
  private readonly seedPack: NamesCorePackV1;
  private coreEntries: NameEntry[];
  private corePackSource: 'r2_synced' | 'golden_seed' = 'golden_seed';
  private corePackVersion: string;
  private booted = false;

  constructor(options: NamesHybridServiceOptions = {}) {
    this.storage = options.storage ?? createIndexedDbNamesStorage();
    this.apiBaseUrl = (options.apiBaseUrl ?? '').replace(/\/+$/, '');
    this.r2BaseUrl = resolveNamesR2BaseUrl(options.r2BaseUrl);
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch;
    this.checkOnline =
      options.isOnline ??
      (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    this.seedPack = options.seedPack ?? GOLDEN_NAMES_CORE_PACK;
    this.coreEntries = [...this.seedPack.entries];
    this.corePackVersion = this.seedPack.version;
  }

  /**
   * Boots the local offline core pack from IndexedDB (falling back immediately to bundled seed).
   * Zero network calls — guaranteed instant Airplane-Mode readiness.
   */
  async bootOffline(): Promise<{
    entries: NameEntry[];
    elapsedMs: number;
    source: 'r2_synced' | 'golden_seed';
  }> {
    const t0 = nowMs();
    try {
      const cached = await this.storage.readCorePack();
      if (cached && cached.pack.entries.length > 0) {
        this.coreEntries = [...cached.pack.entries];
        this.corePackSource = cached.meta?.source === 'r2_synced' ? 'r2_synced' : 'golden_seed';
        this.corePackVersion = cached.meta?.packVersion || cached.pack.version || this.seedPack.version;
      } else {
        validateNamesCorePack(this.seedPack);
        this.coreEntries = [...this.seedPack.entries];
        this.corePackSource = 'golden_seed';
        this.corePackVersion = this.seedPack.version;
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
      this.corePackSource = 'golden_seed';
      this.corePackVersion = this.seedPack.version;
    }
    this.booted = true;
    return {
      entries: this.coreEntries,
      elapsedMs: nowMs() - t0,
      source: this.corePackSource,
    };
  }

  /**
   * Hydrates the full R2 core pack (`names/names_core_v1.json.gz`) into IndexedDB when online
   * so local search/filtering queries the full 2,500+ verified catalog instead of only the
   * 32-name emergency golden seed.
   */
  async hydrateCorePackFromR2(
    options: { force?: boolean } = {}
  ): Promise<NamesCoreHydrationResult> {
    if (!this.booted) {
      await this.bootOffline();
    }

    if (!this.checkOnline() || typeof this.fetchImpl !== 'function') {
      return {
        entries: this.coreEntries,
        hydratedFromR2: false,
        source: this.corePackSource,
        packVersion: this.corePackVersion,
        error: null,
      };
    }

    let remoteManifest: NamesCoreManifestPayload | null = null;
    try {
      const cached = await this.storage.readCorePack();
      const hasR2Synced = cached?.meta?.source === 'r2_synced' && cached.pack.entries.length > 0;

      if (!options.force && hasR2Synced) {
        // Check lightweight manifest for version upgrades when already R2-synced
        try {
          const manifestRes = await this.fetchImpl(
            `${this.r2BaseUrl}/${NAMES_CORE_MANIFEST_R2_KEY}`,
            { method: 'GET', headers: { Accept: 'application/json' } }
          );
          if (manifestRes.ok) {
            remoteManifest = (await manifestRes.json()) as NamesCoreManifestPayload;
            if (
              remoteManifest?.version &&
              cached.meta.packVersion === remoteManifest.version
            ) {
              return {
                entries: this.coreEntries,
                hydratedFromR2: false,
                source: 'r2_synced',
                packVersion: cached.meta.packVersion,
                error: null,
              };
            }
          } else {
            return {
              entries: this.coreEntries,
              hydratedFromR2: false,
              source: 'r2_synced',
              packVersion: cached.meta.packVersion,
              error: null,
            };
          }
        } catch {
          return {
            entries: this.coreEntries,
            hydratedFromR2: false,
            source: 'r2_synced',
            packVersion: cached.meta.packVersion,
            error: null,
          };
        }
      }

      const packUrl = `${this.r2BaseUrl}/${NAMES_CORE_PACK_R2_KEY}`;
      const res = await this.fetchImpl(packUrl, {
        method: 'GET',
        headers: { Accept: 'application/json, application/gzip' },
      });
      if (!res.ok) {
        throw new Error(`Names R2 core pack fetch failed (HTTP ${res.status})`);
      }

      const decoded = await decodeJsonOrGzipPayload<
        NamesCorePackV1 | { entries?: NameEntry[]; version?: string; generatedAtIso?: string }
      >(res);

      const entries = Array.isArray(decoded?.entries) ? decoded.entries : [];
      if (entries.length === 0) {
        throw new Error('Names R2 core pack contained 0 entries.');
      }

      const normalizedPack: NamesCorePackV1 = {
        schemaVersion: '1.0',
        version: decoded.version || remoteManifest?.version || 'r2-core-v1',
        generatedAtIso: decoded.generatedAtIso || new Date().toISOString(),
        entries,
      };

      await this.storage.writeCorePack(normalizedPack, {
        packVersion: normalizedPack.version,
        sha256: remoteManifest?.sha256 || 'r2-synced',
        source: 'r2_synced',
        storedAtIso: new Date().toISOString(),
        count: normalizedPack.entries.length,
      });

      this.coreEntries = [...normalizedPack.entries];
      this.corePackSource = 'r2_synced';
      this.corePackVersion = normalizedPack.version;

      return {
        entries: this.coreEntries,
        hydratedFromR2: true,
        source: 'r2_synced',
        packVersion: this.corePackVersion,
        error: null,
      };
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Unable to hydrate full Names R2 core pack.';
      return {
        entries: this.coreEntries,
        hydratedFromR2: false,
        source: this.corePackSource,
        packVersion: this.corePackVersion,
        error: msg,
      };
    }
  }

  getCoreEntriesSync(): readonly NameEntry[] {
    return this.coreEntries;
  }

  getCorePackSource(): 'r2_synced' | 'golden_seed' {
    return this.corePackSource;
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
      corePackSource: this.corePackSource,
    };
  }

  private canQueryEdge(): boolean {
    return Boolean(this.apiBaseUrl && this.checkOnline() && typeof this.fetchImpl === 'function');
  }

  private async fetchEdgePage(pathAndQuery: string): Promise<EdgeFetchResult> {
    if (!this.canQueryEdge()) {
      return { payload: null, error: null };
    }
    try {
      const res = await this.fetchImpl(`${this.apiBaseUrl}${pathAndQuery}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) {
        return {
          payload: null,
          error: `Live Names API returned HTTP ${res.status}`,
        };
      }
      const data = (await res.json()) as WorkerNamesApiPayload;
      if (!Array.isArray(data.items)) {
        return {
          payload: null,
          error: 'Live Names API returned an unexpected payload.',
        };
      }
      return { payload: data, error: null };
    } catch (err) {
      return {
        payload: null,
        error:
          err instanceof Error
            ? `Live Names API unreachable: ${err.message}`
            : 'Live Names API unreachable.',
      };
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
        degraded: false,
        error: null,
        corePackSource: this.corePackSource,
      };
    }

    const sp = new URLSearchParams();
    if (params.query?.trim()) sp.set('q', params.query.trim());
    if (params.cursor) sp.set('cursor', params.cursor);
    sp.set('limit', String(limit));
    appendFilterParams(sp, params);

    const edgeRes = await this.fetchEdgePage(`/api/tadabbur/names/search?${sp.toString()}`);
    if (!edgeRes.payload) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: 'offline_core',
        elapsedMs: nowMs() - t0,
        degraded: Boolean(edgeRes.error),
        error: edgeRes.error,
        corePackSource: this.corePackSource,
      };
    }

    const edge = edgeRes.payload;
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
      degraded: false,
      error: null,
      corePackSource: this.corePackSource,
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
        degraded: false,
        error: null,
        corePackSource: this.corePackSource,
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

    const edgeRes = await this.fetchEdgePage(`/api/tadabbur/names/by-letter?${sp.toString()}`);
    if (!edgeRes.payload) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: cachedBucket ? 'offline_letter_cache' : 'offline_core',
        elapsedMs: nowMs() - t0,
        degraded: Boolean(edgeRes.error),
        error: edgeRes.error,
        corePackSource: this.corePackSource,
      };
    }

    const edge = edgeRes.payload;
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
      degraded: false,
      error: null,
      corePackSource: this.corePackSource,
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
        degraded: false,
        error: null,
        corePackSource: this.corePackSource,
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

    const edgeRes = await this.fetchEdgePage(`/api/tadabbur/names/by-letter?${sp.toString()}`);
    if (!edgeRes.payload) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: cachedItems.length > 0 ? 'offline_letter_cache' : 'offline_core',
        elapsedMs: nowMs() - t0,
        degraded: Boolean(edgeRes.error),
        error: edgeRes.error,
        corePackSource: this.corePackSource,
      };
    }

    const edge = edgeRes.payload;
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
      degraded: false,
      error: null,
      corePackSource: this.corePackSource,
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
        degraded: false,
        error: null,
        corePackSource: this.corePackSource,
      };
    }

    const sp = new URLSearchParams({
      tier: params.tier,
      limit: String(limit),
    });
    if (params.gender) sp.set('gender', params.gender);
    if (params.cursor) sp.set('cursor', params.cursor);
    if (params.filters) appendFilterParams(sp, params.filters);

    const edgeRes = await this.fetchEdgePage(`/api/tadabbur/names/by-tier?${sp.toString()}`);
    if (!edgeRes.payload) {
      return {
        items: localHits.slice(0, limit),
        nextCursor: null,
        hasMore: localHits.length > limit,
        totalEstimated: localHits.length,
        source: 'offline_core',
        elapsedMs: nowMs() - t0,
        degraded: Boolean(edgeRes.error),
        error: edgeRes.error,
        corePackSource: this.corePackSource,
      };
    }

    const edge = edgeRes.payload;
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
      degraded: false,
      error: null,
      corePackSource: this.corePackSource,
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
