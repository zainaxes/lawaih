/**
 * Taffarus Tadabbur Phase 5 — Hybrid Hadith Search, Meta & URL Sync Hook
 *
 * - Queries live Cloudflare Edge `/api/tadabbur/hadith/meta` & `/api/tadabbur/hadith/search` first.
 * - Falls back cleanly to `hadithFallbackCatalog.ts` when offline or in local Expo preview without Wrangler.
 * - 300ms debounce, instant submit on Enter, AbortController cancellation, URL sync (`?q=&portion=&topic=&book=`),
 *   and pagination (20 per page).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { buildFallbackHadithMeta, searchFallbackHadith } from './hadithFallbackCatalog';
import type {
  HadithBook,
  HadithEntry,
  HadithMatchConfidence,
  HadithMetaResponse,
  HadithPortion,
  HadithSearchResponse,
  HadithTopic,
} from './types';

const PAGE_SIZE = 20;
const DEBOUNCE_MS = 300;

interface InitialUrlState {
  q: string;
  portion: HadithPortion | null;
  topic: string | null;
  book: string | null;
}

function readInitialUrlState(): InitialUrlState {
  if (typeof window === 'undefined') {
    return { q: '', portion: null, topic: null, book: null };
  }
  try {
    const params = new URLSearchParams(window.location.search);
    const rawPortion = params.get('portion');
    const portion: HadithPortion | null =
      rawPortion === 'aqeedah_foundations' || rawPortion === 'everyday_sunnah' ? rawPortion : null;
    return {
      q: (params.get('q') || '').trim(),
      portion,
      topic: params.get('topic')?.trim() || null,
      book: params.get('book')?.trim() || null,
    };
  } catch {
    return { q: '', portion: null, topic: null, book: null };
  }
}

function buildRelativeHadithUrl(state: InitialUrlState): string {
  const params = new URLSearchParams();
  if (state.q.trim()) params.set('q', state.q.trim());
  if (state.portion) params.set('portion', state.portion);
  if (state.topic) params.set('topic', state.topic);
  if (state.book) params.set('book', state.book);
  const qs = params.toString();
  return qs ? `/hadith?${qs}` : '/hadith';
}

function syncBrowserUrl(state: InitialUrlState): void {
  if (typeof window === 'undefined') return;
  try {
    const currentPath = window.location.pathname;
    if (!currentPath.endsWith('/hadith') && currentPath !== '/hadith') return;
    const params = new URLSearchParams();
    if (state.q.trim()) params.set('q', state.q.trim());
    if (state.portion) params.set('portion', state.portion);
    if (state.topic) params.set('topic', state.topic);
    if (state.book) params.set('book', state.book);
    const qs = params.toString();
    const nextUrl = qs ? `${currentPath}?${qs}` : currentPath;
    if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
      window.history.replaceState(null, '', nextUrl);
    }
  } catch {
    // ignore history errors in sandboxed frames
  }
}

export interface UseHadithSearchResult {
  books: HadithBook[];
  portion1Topics: HadithTopic[];
  portion2Topics: HadithTopic[];
  featuredFoundations: HadithEntry[];
  metaLoading: boolean;
  query: string;
  debouncedQuery: string;
  portionTag: HadithPortion | null;
  topicSlug: string | null;
  bookSlug: string | null;
  activeBook: HadithBook | null;
  activeTopic: HadithTopic | null;
  activeFilterCount: number;
  isDefaultLanding: boolean;
  results: HadithEntry[];
  exactCitationMatched: boolean;
  matchConfidence: HadithMatchConfidence;
  loading: boolean;
  loadingMore: boolean;
  hasMore: boolean;
  currentSearchRelativeUrl: string;
  setQuery: (next: string) => void;
  submitQueryNow: (overrideQuery?: string) => void;
  selectFilter: (next: {
    bookSlug?: string | null;
    portionTag?: HadithPortion | null;
    topicSlug?: string | null;
  }) => void;
  clearFilter: () => void;
  clearAll: () => void;
  loadMore: () => void;
}

export function useHadithSearch(): UseHadithSearchResult {
  const initial = useMemo(() => readInitialUrlState(), []);
  const fallbackMeta = useMemo(() => buildFallbackHadithMeta(), []);

  const [books, setBooks] = useState<HadithBook[]>(fallbackMeta.books);
  const [portion1Topics, setPortion1Topics] = useState<HadithTopic[]>(fallbackMeta.portion1_topics);
  const [portion2Topics, setPortion2Topics] = useState<HadithTopic[]>(fallbackMeta.portion2_topics);
  const [featuredFoundations, setFeaturedFoundations] = useState<HadithEntry[]>(
    fallbackMeta.featured_foundations
  );
  const [metaLoading, setMetaLoading] = useState<boolean>(true);

  const [query, setQuery] = useState<string>(initial.q);
  const [debouncedQuery, setDebouncedQuery] = useState<string>(initial.q);
  const [portionTag, setPortionTag] = useState<HadithPortion | null>(initial.portion);
  const [topicSlug, setTopicSlug] = useState<string | null>(initial.topic);
  const [bookSlug, setBookSlug] = useState<string | null>(initial.book);

  const [results, setResults] = useState<HadithEntry[]>([]);
  const [exactCitationMatched, setExactCitationMatched] = useState<boolean>(false);
  const [matchConfidence, setMatchConfidence] = useState<HadithMatchConfidence>('EXACT');
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingMore, setLoadingMore] = useState<boolean>(false);
  const [hasMore, setHasMore] = useState<boolean>(false);
  const [offset, setOffset] = useState<number>(0);

  const abortRef = useRef<AbortController | null>(null);
  const debounceTimerRef = useRef<number | null>(null);

  // 1. Load /api/tadabbur/hadith/meta (3 portions + 6 Sihah Sitta books)
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      try {
        const resp = await fetch('/api/tadabbur/hadith/meta', {
          method: 'GET',
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        const ct = resp.headers.get('content-type') || '';
        if (!resp.ok || !ct.includes('application/json')) {
          throw new Error('non-json meta');
        }
        const data = (await resp.json()) as HadithMetaResponse;
        if (data?.ok && Array.isArray(data.books) && data.books.length > 0) {
          setBooks(data.books);
          if (Array.isArray(data.portion1_topics) && data.portion1_topics.length > 0) {
            setPortion1Topics(data.portion1_topics);
          }
          if (Array.isArray(data.portion2_topics) && data.portion2_topics.length > 0) {
            setPortion2Topics(data.portion2_topics);
          }
          if (Array.isArray(data.featured_foundations) && data.featured_foundations.length > 0) {
            setFeaturedFoundations(data.featured_foundations);
          }
        }
      } catch {
        // Offline or local Expo dev preview without Wrangler -> verified fallback catalog stays active
      } finally {
        if (!controller.signal.aborted) {
          setMetaLoading(false);
        }
      }
    })();

    return () => controller.abort();
  }, []);

  // 2. Debounce query updates (300ms)
  useEffect(() => {
    if (debounceTimerRef.current) {
      window.clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = window.setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, DEBOUNCE_MS);
    return () => {
      if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    };
  }, [query]);

  // 3. Keep browser URL synchronized with active query & filters
  useEffect(() => {
    syncBrowserUrl({
      q: debouncedQuery,
      portion: portionTag,
      topic: topicSlug,
      book: bookSlug,
    });
  }, [debouncedQuery, portionTag, topicSlug, bookSlug]);

  const isDefaultLanding = !debouncedQuery && !portionTag && !topicSlug && !bookSlug;

  // 4. Execute hybrid search whenever query or filters are active
  const runSearch = useCallback(
    async (nextOffset: number, append: boolean) => {
      if (!debouncedQuery && !portionTag && !topicSlug && !bookSlug) {
        abortRef.current?.abort();
        setResults([]);
        setExactCitationMatched(false);
        setMatchConfidence('EXACT');
        setHasMore(false);
        setLoading(false);
        setLoadingMore(false);
        return;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (append) {
        setLoadingMore(true);
      } else {
        setLoading(true);
      }

      try {
        const resp = await fetch('/api/tadabbur/hadith/search', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
          body: JSON.stringify({
            query: debouncedQuery,
            book_slug: bookSlug || undefined,
            portion_tag: portionTag || undefined,
            topic_slug: topicSlug || undefined,
            limit: PAGE_SIZE,
            offset: nextOffset,
          }),
          signal: controller.signal,
        });
        const ct = resp.headers.get('content-type') || '';
        if (!resp.ok || !ct.includes('application/json')) {
          throw new Error('non-json search');
        }
        const data = (await resp.json()) as HadithSearchResponse;
        if (controller.signal.aborted) return;

        const batch = Array.isArray(data.results) ? data.results : [];
        setResults((prev) => (append ? [...prev, ...batch] : batch));
        setExactCitationMatched(Boolean(data.exact_citation_matched));
        setMatchConfidence(data.match_confidence || (batch.length > 0 ? 'EXACT' : 'NO_MATCH'));
        setHasMore(batch.length === PAGE_SIZE);
        setOffset(nextOffset);
      } catch (err: any) {
        if (controller.signal.aborted || err?.name === 'AbortError') return;
        // Graceful fallback when Worker API is unreachable
        const fallback = searchFallbackHadith({
          query: debouncedQuery,
          book_slug: bookSlug || undefined,
          portion_tag: portionTag || undefined,
          topic_slug: topicSlug || undefined,
          limit: PAGE_SIZE,
          offset: nextOffset,
        });
        setResults((prev) => (append ? [...prev, ...fallback.results] : fallback.results));
        setExactCitationMatched(fallback.exact_citation_matched);
        setMatchConfidence(fallback.match_confidence);
        setHasMore(fallback.results.length === PAGE_SIZE);
        setOffset(nextOffset);
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [debouncedQuery, bookSlug, portionTag, topicSlug]
  );

  useEffect(() => {
    runSearch(0, false);
    return () => {
      abortRef.current?.abort();
    };
  }, [runSearch]);

  const submitQueryNow = useCallback(
    (overrideQuery?: string) => {
      if (debounceTimerRef.current) {
        window.clearTimeout(debounceTimerRef.current);
      }
      const next = (overrideQuery !== undefined ? overrideQuery : query).trim();
      if (overrideQuery !== undefined) setQuery(overrideQuery);
      setDebouncedQuery(next);
    },
    [query]
  );

  const selectFilter = useCallback(
    (next: {
      bookSlug?: string | null;
      portionTag?: HadithPortion | null;
      topicSlug?: string | null;
    }) => {
      if (next.bookSlug !== undefined) setBookSlug(next.bookSlug);
      if (next.portionTag !== undefined) setPortionTag(next.portionTag);
      if (next.topicSlug !== undefined) setTopicSlug(next.topicSlug);
    },
    []
  );

  const clearFilter = useCallback(() => {
    setBookSlug(null);
    setPortionTag(null);
    setTopicSlug(null);
  }, []);

  const clearAll = useCallback(() => {
    if (debounceTimerRef.current) window.clearTimeout(debounceTimerRef.current);
    setQuery('');
    setDebouncedQuery('');
    setBookSlug(null);
    setPortionTag(null);
    setTopicSlug(null);
  }, []);

  const loadMore = useCallback(() => {
    if (loading || loadingMore || !hasMore) return;
    runSearch(offset + PAGE_SIZE, true);
  }, [hasMore, loading, loadingMore, offset, runSearch]);

  const activeBook = useMemo(
    () => (bookSlug ? books.find((b) => b.slug === bookSlug) ?? null : null),
    [bookSlug, books]
  );

  const activeTopic = useMemo(() => {
    if (!topicSlug) return null;
    return (
      portion1Topics.find((t) => t.slug === topicSlug) ??
      portion2Topics.find((t) => t.slug === topicSlug) ??
      null
    );
  }, [topicSlug, portion1Topics, portion2Topics]);

  const activeFilterCount = (bookSlug ? 1 : 0) + (topicSlug || portionTag ? 1 : 0);

  const currentSearchRelativeUrl = useMemo(
    () =>
      buildRelativeHadithUrl({
        q: debouncedQuery,
        portion: portionTag,
        topic: topicSlug,
        book: bookSlug,
      }),
    [debouncedQuery, portionTag, topicSlug, bookSlug]
  );

  return {
    books,
    portion1Topics,
    portion2Topics,
    featuredFoundations,
    metaLoading,
    query,
    debouncedQuery,
    portionTag,
    topicSlug,
    bookSlug,
    activeBook,
    activeTopic,
    activeFilterCount,
    isDefaultLanding,
    results,
    exactCitationMatched,
    matchConfidence,
    loading,
    loadingMore,
    hasMore,
    currentSearchRelativeUrl,
    setQuery,
    submitQueryNow,
    selectFilter,
    clearFilter,
    clearAll,
    loadMore,
  };
}
