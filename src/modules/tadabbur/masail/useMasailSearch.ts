/**
 * Taffarus Tadabbur Phase 4 — Masail Search & Filter State Hook
 *
 * - Debounced hybrid search (300ms) + instant Enter submit
 * - AbortController to cancel stale in-flight API requests
 * - Bidirectional URL query sync (?q=&cat=&sub=) so pressing Back from
 *   MasailPdfDeepViewer restores exact filtered results and scroll position
 * - Pagination (20 per page) + single-entry deep-link lookup (/tadabbur/masail/:id)
 * - Always calls live `/api/tadabbur/masail/*` first, with graceful offline fallback
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  buildFallbackMasailCategories,
  findFallbackMasailById,
  searchFallbackMasail,
} from './masailFallbackCatalog';
import {
  DEFAULT_MASAIL_DISCLAIMER,
  type MasailCategoriesResponse,
  type MasailCategory,
  type MasailEntry,
  type MasailMatchConfidence,
  type MasailSearchResponse,
  type MasailSubcategory,
} from './types';

export interface UseMasailSearchOptions {
  apiBaseUrl?: string;
  initialMaslaId?: string;
}

export interface UseMasailSearchResult {
  categories: MasailCategory[];
  essentialCategories: MasailCategory[];
  categoriesLoading: boolean;
  query: string;
  debouncedQuery: string;
  categorySlug: string | null;
  subcategorySlug: string | null;
  activeCategory: MasailCategory | null;
  activeSubcategory: MasailSubcategory | null;
  activeFilterCount: number;
  results: MasailEntry[];
  matchConfidence: MasailMatchConfidence;
  disclaimer: string;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  error: string | null;
  usingFallback: boolean;
  degradedReason: string | null;
  retry: () => void;
  setQuery: (next: string) => void;
  submitQueryNow: (overrideQuery?: string) => void;
  selectFilter: (categorySlug: string | null, subcategorySlug: string | null) => void;
  clearFilter: () => void;
  clearAll: () => void;
  loadMore: () => void;
  currentSearchRelativeUrl: string;
}

const PAGE_SIZE = 20;
const DEBOUNCE_MS = 300;

function readInitialUrlParams(): { q: string; cat: string | null; sub: string | null } {
  if (typeof window === 'undefined') return { q: '', cat: null, sub: null };
  try {
    const sp = new URLSearchParams(window.location.search);
    return {
      q: (sp.get('q') || '').trim(),
      cat: sp.get('cat')?.trim() || null,
      sub: sp.get('sub')?.trim() || null,
    };
  } catch {
    return { q: '', cat: null, sub: null };
  }
}

export function buildMasailRelativeSearchUrl(params: {
  q?: string;
  cat?: string | null;
  sub?: string | null;
}): string {
  const sp = new URLSearchParams();
  const cleanQ = (params.q || '').trim();
  if (cleanQ) sp.set('q', cleanQ);
  if (params.cat) sp.set('cat', params.cat);
  if (params.sub) sp.set('sub', params.sub);
  const qs = sp.toString();
  return qs ? `/masail?${qs}` : '/masail';
}

function syncQueryParamsToBrowserUrl(q: string, cat: string | null, sub: string | null): void {
  if (typeof window === 'undefined' || !window.history?.replaceState) return;
  try {
    const url = new URL(window.location.href);
    const cleanQ = q.trim();
    if (cleanQ) url.searchParams.set('q', cleanQ);
    else url.searchParams.delete('q');

    if (cat) url.searchParams.set('cat', cat);
    else url.searchParams.delete('cat');

    if (sub) url.searchParams.set('sub', sub);
    else url.searchParams.delete('sub');

    const nextHref = `${url.pathname}${url.search}${url.hash}`;
    const currHref = `${window.location.pathname}${window.location.search}${window.location.hash}`;
    if (nextHref !== currHref) {
      window.history.replaceState(null, '', nextHref);
    }
  } catch {
    // ignore restricted history environments
  }
}

async function fetchJsonStrict<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok || !ct.includes('application/json')) {
    throw new Error(`HTTP ${res.status}`);
  }
  return (await res.json()) as T;
}

export function useMasailSearch(options: UseMasailSearchOptions = {}): UseMasailSearchResult {
  const apiPrefix = (options.apiBaseUrl || '').replace(/\/+$/, '');
  const initialParams = useMemo(() => readInitialUrlParams(), []);

  const [categories, setCategories] = useState<MasailCategory[]>(() =>
    buildFallbackMasailCategories()
  );
  const [categoriesLoading, setCategoriesLoading] = useState(true);

  const [query, setQueryState] = useState(initialParams.q);
  const [debouncedQuery, setDebouncedQuery] = useState(initialParams.q);
  const [categorySlug, setCategorySlug] = useState<string | null>(initialParams.cat);
  const [subcategorySlug, setSubcategorySlug] = useState<string | null>(initialParams.sub);

  const [results, setResults] = useState<MasailEntry[]>([]);
  const [matchConfidence, setMatchConfidence] = useState<MasailMatchConfidence>('EXACT');
  const [disclaimer, setDisclaimer] = useState(DEFAULT_MASAIL_DISCLAIMER);
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [usingFallback, setUsingFallback] = useState(false);
  const [degradedReason, setDegradedReason] = useState<string | null>(null);
  const [searchTick, setSearchTick] = useState(0);

  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  // 1. Load 30x5 Categories from Cloudflare Worker API (fallback to seeded 30x5 if offline)
  useEffect(() => {
    let active = true;
    const ctrl = new AbortController();

    (async () => {
      try {
        const data = await fetchJsonStrict<MasailCategoriesResponse>(
          `${apiPrefix}/api/tadabbur/masail/categories`,
          { signal: ctrl.signal }
        );
        if (active && data?.ok && Array.isArray(data.categories) && data.categories.length > 0) {
          setCategories(data.categories);
          setUsingFallback(false);
          setDegradedReason(null);
        }
      } catch (err) {
        if (active) {
          setCategories(buildFallbackMasailCategories());
          setUsingFallback(true);
          setDegradedReason(
            err instanceof Error ? `Live Masail API unreachable (${err.message}).` : 'Live Masail API unreachable.'
          );
        }
      } finally {
        if (active) setCategoriesLoading(false);
      }
    })();

    return () => {
      active = false;
      ctrl.abort();
    };
  }, [apiPrefix, searchTick]);

  // 2. Debounce query typing (300ms)
  const setQuery = useCallback((next: string) => {
    setQueryState(next);
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    debounceTimerRef.current = setTimeout(() => {
      setDebouncedQuery(next.trim());
    }, DEBOUNCE_MS);
  }, []);

  const submitQueryNow = useCallback(
    (overrideQuery?: string) => {
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
      const next = (overrideQuery !== undefined ? overrideQuery : query).trim();
      if (overrideQuery !== undefined) {
        setQueryState(overrideQuery);
      }
      setDebouncedQuery(next);
      setSearchTick((t) => t + 1);
    },
    [query]
  );

  const selectFilter = useCallback((nextCat: string | null, nextSub: string | null) => {
    setCategorySlug(nextCat);
    setSubcategorySlug(nextSub);
  }, []);

  const clearFilter = useCallback(() => {
    setCategorySlug(null);
    setSubcategorySlug(null);
  }, []);

  const clearAll = useCallback(() => {
    if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
    setQueryState('');
    setDebouncedQuery('');
    setCategorySlug(null);
    setSubcategorySlug(null);
  }, []);

  // 3. Sync ?q=&cat=&sub= to browser URL whenever active search/filter changes
  useEffect(() => {
    syncQueryParamsToBrowserUrl(debouncedQuery, categorySlug, subcategorySlug);
  }, [debouncedQuery, categorySlug, subcategorySlug]);

  // 4. Execute Search / Essential Feed / Direct Masla Lookup with AbortController
  const runSearch = useCallback(
    async (offset: number, append: boolean) => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
      const ctrl = new AbortController();
      abortRef.current = ctrl;

      if (append) setLoadingMore(true);
      else setLoading(true);
      setError(null);

      try {
        // Direct single Masla deep-link (/tadabbur/masail/:maslaId) when no query/filter is active
        if (
          options.initialMaslaId &&
          !debouncedQuery &&
          !categorySlug &&
          !subcategorySlug &&
          offset === 0
        ) {
          try {
            const single = await fetchJsonStrict<{
              ok: boolean;
              disclaimer?: string;
              entry?: MasailEntry;
            }>(
              `${apiPrefix}/api/tadabbur/masail/entry/${encodeURIComponent(options.initialMaslaId)}`,
              { signal: ctrl.signal }
            );
            if (single?.ok && single.entry) {
              setResults([single.entry]);
              setMatchConfidence('EXACT');
              setDisclaimer(single.disclaimer || DEFAULT_MASAIL_DISCLAIMER);
              setHasMore(false);
              setUsingFallback(false);
              return;
            }
          } catch (singleErr) {
            if ((singleErr as Error)?.name === 'AbortError') return;
            const localSingle = findFallbackMasailById(options.initialMaslaId);
            if (localSingle) {
              setResults([localSingle]);
              setMatchConfidence('EXACT');
              setDisclaimer(DEFAULT_MASAIL_DISCLAIMER);
              setHasMore(false);
              setUsingFallback(true);
              return;
            }
          }
        }

        const body: Record<string, unknown> = {
          limit: PAGE_SIZE,
          offset,
        };
        if (debouncedQuery) body.query = debouncedQuery;
        if (categorySlug) body.category_slug = categorySlug;
        if (subcategorySlug) body.subcategory_slug = subcategorySlug;

        const data = await fetchJsonStrict<MasailSearchResponse>(
          `${apiPrefix}/api/tadabbur/masail/search`,
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: ctrl.signal,
          }
        );

        const nextRows = Array.isArray(data.results) ? data.results : [];
        setResults((prev) => (append ? [...prev, ...nextRows] : nextRows));
        setMatchConfidence(data.match_confidence || (nextRows.length > 0 ? 'EXACT' : 'NO_MATCH'));
        setDisclaimer(data.disclaimer || DEFAULT_MASAIL_DISCLAIMER);
        setHasMore(nextRows.length >= PAGE_SIZE);
        setUsingFallback(false);
        setDegradedReason(null);
      } catch (err) {
        if ((err as Error)?.name === 'AbortError') return;

        // Graceful offline/local-preview fallback
        const local = searchFallbackMasail({
          query: debouncedQuery,
          category_slug: categorySlug ?? undefined,
          subcategory_slug: subcategorySlug ?? undefined,
          limit: PAGE_SIZE,
          offset,
        });
        setResults((prev) => (append ? [...prev, ...local.results] : local.results));
        setMatchConfidence(local.match_confidence);
        setDisclaimer(DEFAULT_MASAIL_DISCLAIMER);
        setHasMore(local.results.length >= PAGE_SIZE);
        setUsingFallback(true);
        setDegradedReason(
          err instanceof Error
            ? `Live Masail index unreachable (${err.message}).`
            : 'Live Masail index unreachable.'
        );
      } finally {
        if (!ctrl.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [apiPrefix, categorySlug, debouncedQuery, options.initialMaslaId, subcategorySlug]
  );

  useEffect(() => {
    runSearch(0, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [runSearch, searchTick]);

  useEffect(() => {
    return () => {
      if (debounceTimerRef.current) clearTimeout(debounceTimerRef.current);
      abortRef.current?.abort();
    };
  }, []);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    runSearch(results.length, true);
  }, [hasMore, loading, loadingMore, results.length, runSearch]);

  const activeCategory = useMemo(
    () => (categorySlug ? categories.find((c) => c.slug === categorySlug) ?? null : null),
    [categories, categorySlug]
  );

  const activeSubcategory = useMemo(() => {
    if (!subcategorySlug) return null;
    if (activeCategory) {
      return activeCategory.subcategories.find((s) => s.slug === subcategorySlug) ?? null;
    }
    for (const cat of categories) {
      const hit = cat.subcategories.find((s) => s.slug === subcategorySlug);
      if (hit) return hit;
    }
    return null;
  }, [activeCategory, categories, subcategorySlug]);

  const essentialCategories = useMemo(
    () => categories.filter((c) => c.is_essential_topic).slice(0, 8),
    [categories]
  );

  const activeFilterCount = (categorySlug ? 1 : 0) + (subcategorySlug ? 1 : 0);
  const currentSearchRelativeUrl = useMemo(
    () => buildMasailRelativeSearchUrl({ q: debouncedQuery, cat: categorySlug, sub: subcategorySlug }),
    [debouncedQuery, categorySlug, subcategorySlug]
  );

  const retry = useCallback(() => {
    setSearchTick((t) => t + 1);
  }, []);

  return {
    categories,
    essentialCategories,
    categoriesLoading,
    query,
    debouncedQuery,
    categorySlug,
    subcategorySlug,
    activeCategory,
    activeSubcategory,
    activeFilterCount,
    results,
    matchConfidence,
    disclaimer,
    loading,
    loadingMore,
    hasMore,
    error,
    usingFallback,
    degradedReason,
    retry,
    setQuery,
    submitQueryNow,
    selectFilter,
    clearFilter,
    clearAll,
    loadMore,
    currentSearchRelativeUrl,
  };
}
