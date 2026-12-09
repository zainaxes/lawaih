import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  BROWSE_TILE_COLORS,
  ENCORE,
  isRtlText,
} from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import {
  normalizeCategoryDedupKey,
  rankTrackForSearch,
  searchBooksPaginated,
  searchCatalogLocal,
  searchTracksPaginated,
} from '../services/catalogService';
import { searchQariMushafCatalog } from '../services/quranReciterCatalog';
import { getCategoryThumbnail } from '../data/categoryThumbnails';
import { Book, Reciter, Track } from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { EncoreCard } from '../components/encore/EncoreCard';
import { EncoreTrackRow } from '../components/encore/EncoreTrackRow';
import { HorizontalShelf } from '../components/encore/HorizontalShelf';
import {
  fetchTrendingSearchTopics,
  logSmartSearch,
  recommendationSdk,
} from '../services/recommendationSdk';
import { getCanonicalScholarAvatar, normalizeBookTitle } from '../utils/catalogHygiene';
import { normalizeIslamicText, scoreIslamicMatch } from '../utils/islamicTextNormalize';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { useVoiceSearch } from '../hooks/useVoiceSearch';

interface SearchScreenProps {
  query: string;
  onQueryChange: (q: string) => void;
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

type SearchFilter = 'all' | 'tracks' | 'scholars' | 'books';

const FALLBACK_BROWSE_TILES = [
  { slug: 'quran', name: 'Quran Tilawat' },
  { slug: 'bayans', name: 'Bayans & Lectures' },
  { slug: 'naats', name: 'Naat Sharif' },
  { slug: 'nasheeds', name: 'Nasheeds' },
  { slug: 'books', name: 'Books' },
  { slug: 'radios', name: '24/7 Live Radios' },
  { slug: 'azkar', name: 'Dua & Azkar' },
  { slug: 'offline', name: 'Offline Library' },
];

export const SearchScreen: React.FC<SearchScreenProps> = ({
  query,
  onQueryChange,
  onNavigate,
  onOpenMenu,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const { catalog, playback, playTrack, togglePlayPause } = useLawaih();

  const [filter, setFilter] = useState<SearchFilter>('all');
  const [tracks, setTracks] = useState<Track[]>([]);
  const [trendingTopics, setTrendingTopics] = useState<{
    top_searches: Array<{ term: string; velocity_score: number; source: string }>;
    recommended_for_you: Array<{ track_id: string; term: string; reason: string }>;
  }>({ top_searches: [], recommended_for_you: [] });

  useEffect(() => {
    fetchTrendingSearchTopics().then(setTrendingTopics).catch(() => {});
  }, []);
  const [tracksHasMore, setTracksHasMore] = useState(false);
  const [loadingMoreTracks, setLoadingMoreTracks] = useState(false);
  const [remoteBooks, setRemoteBooks] = useState<Book[]>([]);
  const [booksHasMore, setBooksHasMore] = useState(false);
  const [loadingMoreBooks, setLoadingMoreBooks] = useState(false);
  const [loading, setLoading] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('lawaih_recent_searches');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (Array.isArray(parsed)) {
            return parsed.filter((x): x is string => typeof x === 'string').slice(0, 8);
          }
        }
      } catch {
        // ignore
      }
    }
    return [];
  });
  const mobileInputRef = useRef<HTMLInputElement | null>(null);
  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const voiceAutoTriggeredRef = useRef(false);
  const voice = useVoiceSearch((transcript) => {
    if (transcript) {
      onQueryChange(transcript);
    }
  });
  const [containerWidth, setContainerWidth] = useState<number>(() =>
    isDesktop ? Math.max(560, width - 320) : width
  );

  // Handle deep-link query params: /search?focus=1 or /search?voice=1
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const shouldFocus = params.get('focus') === '1';
    const shouldVoice = params.get('voice') === '1';
    if (!shouldFocus && !shouldVoice) return;

    params.delete('focus');
    params.delete('voice');
    const cleanSearch = params.toString();
    const cleanUrl = `${window.location.pathname}${cleanSearch ? `?${cleanSearch}` : ''}`;
    try {
      window.history.replaceState(window.history.state, '', cleanUrl);
    } catch {
      // ignore
    }

    if (shouldVoice && !voiceAutoTriggeredRef.current) {
      voiceAutoTriggeredRef.current = true;
      void voice.startVoiceSearch();
    } else if (shouldFocus) {
      window.setTimeout(() => {
        mobileInputRef.current?.focus();
      }, 80);
    }
  }, [voice.startVoiceSearch]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const el = searchContainerRef.current;
    if (!el) return;
    const update = () => {
      const nextW = el.clientWidth;
      if (nextW > 0) setContainerWidth(nextW);
    };
    update();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => update());
      ro.observe(el);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', update);
    return () => window.removeEventListener('resize', update);
  }, [width]);

  const trimmed = query.trim();

  const saveRecentSearch = (term: string) => {
    const clean = term.trim();
    if (clean.length < 2) return;
    setRecentSearches((prev) => {
      const next = [clean, ...prev.filter((x) => x.toLowerCase() !== clean.toLowerCase())].slice(0, 8);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('lawaih_recent_searches', JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  const removeRecentSearch = (term: string) => {
    setRecentSearches((prev) => {
      const next = prev.filter((x) => x !== term);
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem('lawaih_recent_searches', JSON.stringify(next));
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  const clearRecentSearches = () => {
    setRecentSearches([]);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.removeItem('lawaih_recent_searches');
      } catch {
        // ignore
      }
    }
  };

  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;

  // Reset active tab when query changes so sticky empty tabs never blank out
  useEffect(() => {
    setFilter('all');
  }, [trimmed]);

  // Unified local + remote search so tab counts (Tracks, Scholars, Books) settle atomically
  useEffect(() => {
    if (!trimmed) {
      setTracks([]);
      setTracksHasMore(false);
      setRemoteBooks([]);
      setBooksHasMore(false);
      setLoading(false);
      return;
    }

    let cancelled = false;
    const snap = catalogRef.current;

    // Clear stale results from the previous query immediately while searching
    setTracks([]);
    setRemoteBooks([]);
    setTracksHasMore(false);
    setBooksHasMore(false);

    const localSearch = snap
      ? searchCatalogLocal(snap, trimmed)
      : { tracks: [] as Track[], reciters: [] as Reciter[] };
    const localTracks = Array.isArray(localSearch?.tracks) ? localSearch.tracks : [];
    const localBooks = (snap?.books || [])
      .map((b) => ({
        book: b,
        score: scoreIslamicMatch(
          `${b.title} ${b.author?.name || ''} ${b.category || ''} ${b.language || ''}`,
          trimmed
        ),
      }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.book);

    const isOffline =
      Platform.OS === 'web' && typeof navigator !== 'undefined' && !navigator.onLine;
    if (isOffline && snap) {
      setTracks(localTracks.slice(0, 40));
      setTracksHasMore(localTracks.length > 40);
      setRemoteBooks(localBooks.slice(0, 24));
      setBooksHasMore(localBooks.length > 24);
      setLoading(false);
      return;
    }

    setLoading(true);
    const timer = setTimeout(() => {
      const activeSnap = catalogRef.current;
      Promise.all([
        searchTracksPaginated({
          query: trimmed,
          limit: 40,
          offset: 0,
          snapshot: activeSnap,
        }).catch(() => ({ tracks: localTracks.slice(0, 40), hasMore: localTracks.length > 40 })),
        searchBooksPaginated({
          query: trimmed,
          limit: 24,
          offset: 0,
          snapshot: activeSnap,
        }).catch(() => ({
          books: localBooks.slice(0, 24),
          hasMore: localBooks.length > 24,
        })),
      ])
        .then(([trackRes, bookRes]) => {
          if (cancelled) return;
          const qariMushafMatches = searchQariMushafCatalog(
            trimmed,
            activeSnap?.reciters || [],
            32
          );
          const seenTracks = new Set<string>();
          const seenSurahPairs = new Set<string>();
          const mergedTracks: Track[] = [];
          for (const t of [...trackRes.tracks, ...localTracks, ...qariMushafMatches]) {
            if (!t?.id || seenTracks.has(t.id)) continue;
            if (t.reciter_id && t.surah_number != null) {
              const pairKey = `${t.reciter_id}::${t.surah_number}`;
              if (seenSurahPairs.has(pairKey)) continue;
              seenSurahPairs.add(pairKey);
            }
            seenTracks.add(t.id);
            mergedTracks.push(t);
          }

          mergedTracks.sort(
            (a, b) => rankTrackForSearch(b, trimmed) - rankTrackForSearch(a, trimmed)
          );

          const seenBooks = new Set<string>();
          const mergedBooks: Book[] = [];
          for (const b of [...bookRes.books, ...localBooks]) {
            if (!b?.id || seenBooks.has(b.id)) continue;
            seenBooks.add(b.id);
            mergedBooks.push(b);
          }

          setTracks(mergedTracks.slice(0, 40));
          setTracksHasMore(Boolean(trackRes.hasMore) || mergedTracks.length > 40);
          setRemoteBooks(mergedBooks.slice(0, 24));
          setBooksHasMore(Boolean(bookRes.hasMore) || mergedBooks.length > 24);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 120);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [trimmed]);

  const handleLoadMoreTracks = async () => {
    if (loadingMoreTracks || !tracksHasMore || !trimmed) return;
    setLoadingMoreTracks(true);
    try {
      const res = await searchTracksPaginated({
        query: trimmed,
        limit: 40,
        offset: tracks.length,
        snapshot: catalog,
      });
      setTracks((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        return [...prev, ...res.tracks.filter((t) => !seen.has(t.id))];
      });
      setTracksHasMore(Boolean(res.hasMore));
    } finally {
      setLoadingMoreTracks(false);
    }
  };

  const handleLoadMoreBooks = async () => {
    if (loadingMoreBooks || !booksHasMore || !trimmed) return;
    setLoadingMoreBooks(true);
    try {
      const res = await searchBooksPaginated({
        query: trimmed,
        limit: 24,
        offset: remoteBooks.length,
        snapshot: catalog,
      });
      setRemoteBooks((prev) => {
        const seen = new Set(prev.map((b) => b.id));
        return [...prev, ...res.books.filter((b) => !seen.has(b.id))];
      });
      setBooksHasMore(Boolean(res.hasMore));
    } finally {
      setLoadingMoreBooks(false);
    }
  };

  const matchedReciters = useMemo<Reciter[]>(() => {
    if (!trimmed) return [];
    const normAlias = (s: string) =>
      String(s || '')
        .toLowerCase()
        .replace(/\b(mishari|meshary)\b/g, 'mishary')
        .replace(/\b(alafasi|afasi|afasy)\b/g, 'alafasy')
        .replace(/\b(sudaes|assudais|alsudaes)\b/g, 'sudais')
        .replace(/\b(husary)\b/g, 'hussary')
        .replace(/\b(minshavi)\b/g, 'minshawi');
    const qAlias = normAlias(trimmed);
    const scored = new Map<string, { reciter: Reciter; score: number }>();

    const isDomainUploader = (name?: string | null) =>
      /\.(com|org|net|info|tv|pk|in|uk)\b/i.test(String(name || ''));

    const evaluateReciter = (r: Reciter) => {
      if (isDomainUploader(r.name)) return;
      const hay = `${r.name} ${(r.slug || '').replace(/-/g, ' ')} ${r.bio || ''}`;
      let score = scoreIslamicMatch(hay, trimmed);
      if (score === 0 && normAlias(hay).includes(qAlias)) {
        score = 60;
      }
      if (score > 0) {
        const existing = scored.get(r.id);
        if (!existing || score > existing.score) {
          scored.set(r.id, { reciter: r, score });
        }
      }
    };

    for (const r of catalog?.reciters || []) evaluateReciter(r);
    for (const t of tracks) {
      if (t.reciter && !isDomainUploader(t.reciter.name)) {
        if (!scored.has(t.reciter.id)) {
          const recHay = `${t.reciter.name} ${(t.reciter.slug || '').replace(/-/g, ' ')} ${t.title}`;
          const recScore = Math.max(
            scoreIslamicMatch(recHay, trimmed),
            normAlias(recHay).includes(qAlias) ? 55 : 0
          );
          if (recScore > 0) scored.set(t.reciter.id, { reciter: t.reciter, score: recScore });
        }
      }
    }

    // Deduplicate scholars sharing the same normalized display name (prefer one with a real avatar)
    const sorted = Array.from(scored.values()).sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      const aHasAvatar = getCanonicalScholarAvatar(a.reciter) ? 1 : 0;
      const bHasAvatar = getCanonicalScholarAvatar(b.reciter) ? 1 : 0;
      return bHasAvatar - aHasAvatar;
    });
    const dedupedByName = new Map<string, Reciter>();
    for (const entry of sorted) {
      const key = normalizeIslamicText(entry.reciter.name) || entry.reciter.id;
      const prev = dedupedByName.get(key);
      if (!prev) {
        dedupedByName.set(key, entry.reciter);
      } else if (!getCanonicalScholarAvatar(prev) && getCanonicalScholarAvatar(entry.reciter)) {
        dedupedByName.set(key, entry.reciter);
      }
    }
    return Array.from(dedupedByName.values());
  }, [trimmed, catalog, tracks]);

  const matchedBooks = useMemo<Book[]>(() => {
    if (!trimmed) return [];
    const byId = new Map<string, { book: Book; score: number }>();
    remoteBooks.forEach((b, idx) =>
      byId.set(b.id, { book: b, score: 1 - idx * 0.001 })
    );
    if (catalog) {
      catalog.books.forEach((b) => {
        const score = scoreIslamicMatch(
          `${b.title} ${b.author?.name || ''} ${b.category || ''} ${b.language || ''}`,
          trimmed
        );
        if (score > 0 && !byId.has(b.id)) {
          byId.set(b.id, { book: b, score });
        }
      });
    }
    return Array.from(byId.values())
      .sort((a, b) => b.score - a.score)
      .map((x) => x.book);
  }, [trimmed, catalog, remoteBooks]);

  const browseTiles = useMemo(() => {
    const rawCats = catalog?.categories || [];
    const seenKeys = new Set<string>();
    const dedupedCats = rawCats
      .filter((cat) => {
        const k = normalizeCategoryDedupKey(cat.slug, cat.name);
        if (k && seenKeys.has(k)) return false;
        if (k) seenKeys.add(k);
        return true;
      })
      .map((cat) => {
        const k = normalizeCategoryDedupKey(cat.slug, cat.name);
        if (k === 'radios') {
          return { ...cat, slug: 'radios', name: '24/7 Live Radios' };
        }
        if (cat.slug === 'books' || /kutub/i.test(cat.name)) {
          return { ...cat, name: 'Books' };
        }
        return cat;
      });

    const baseList =
      dedupedCats.length > 0
        ? [
            ...dedupedCats.map((cat, idx) => ({
              key: cat.id,
              slug: cat.slug,
              name: cat.name,
              path: `/${encodeURIComponent(cat.slug)}`,
              color: BROWSE_TILE_COLORS[idx % BROWSE_TILE_COLORS.length],
              candidateArt: getCategoryThumbnail(cat.slug, cat.name),
            })),
            ...FALLBACK_BROWSE_TILES.filter((f) => {
              if (!['books', 'radios', 'offline'].includes(f.slug)) return false;
              const k = normalizeCategoryDedupKey(f.slug, f.name);
              return !seenKeys.has(k);
            }).map((t, idx) => ({
              key: t.slug,
              slug: t.slug,
              name: t.name,
              path: `/${t.slug}`,
              color: BROWSE_TILE_COLORS[(dedupedCats.length + idx) % BROWSE_TILE_COLORS.length],
              candidateArt: getCategoryThumbnail(t.slug, t.name),
            })),
          ]
        : FALLBACK_BROWSE_TILES.map((t, idx) => ({
            key: t.slug,
            slug: t.slug,
            name: t.name,
            path: `/${t.slug}`,
            color: BROWSE_TILE_COLORS[idx % BROWSE_TILE_COLORS.length],
            candidateArt: getCategoryThumbnail(t.slug, t.name),
          }));

    // Guarantee ZERO repeated stock photos across Browse All tiles:
    // each local photo is assigned to at most one primary category; remaining categories
    // render a unique tilted thematic editorial badge via SmartArtwork (seedId=slug).
    const usedPhotos = new Set<string>();
    return baseList.map((tile) => {
      let uniqueArt: string | null = tile.candidateArt || null;
      if (uniqueArt) {
        if (usedPhotos.has(uniqueArt)) {
          uniqueArt = null;
        } else {
          usedPhotos.add(uniqueArt);
        }
      }
      return {
        key: tile.key,
        slug: tile.slug,
        name: tile.name,
        path: tile.path,
        color: tile.color,
        art: uniqueArt,
      };
    });
  }, [catalog]);

  // Determine Top Result (prefer normalized prefix scholar match, else first track, else first book)
  const topResult = useMemo(() => {
    if (!trimmed) return null;
    const qNorm = normalizeIslamicText(trimmed);
    const strongReciter = matchedReciters.find((r) =>
      normalizeIslamicText(r.name).startsWith(qNorm)
    );
    if (strongReciter) {
      return { kind: 'reciter' as const, item: strongReciter };
    }
    if (tracks[0]) {
      return { kind: 'track' as const, item: tracks[0] };
    }
    if (matchedReciters[0]) {
      return { kind: 'reciter' as const, item: matchedReciters[0] };
    }
    if (matchedBooks[0]) {
      return { kind: 'book' as const, item: matchedBooks[0] };
    }
    return null;
  }, [trimmed, matchedReciters, tracks, matchedBooks]);

  const totalResults = tracks.length + matchedReciters.length + matchedBooks.length;

  // Persist Recent Searches ONLY after confirming the query produced real results
  useEffect(() => {
    if (loading || trimmed.length < 2 || totalResults === 0) return;
    const t = setTimeout(() => {
      saveRecentSearch(trimmed);
    }, 800);
    return () => clearTimeout(t);
  }, [loading, trimmed, totalResults]);

  const handlePlayTopResult = () => {
    if (!topResult) return;
    if (topResult.kind === 'track') {
      const t = topResult.item;
      void logSmartSearch(trimmed, totalResults, t.id);
      void recommendationSdk.track({
        track_id: t.id,
        surface: 'search',
        event_type: 'search_click',
      });
      if (playback.currentTrack?.id === t.id) {
        togglePlayPause();
      } else {
        playTrack(t, tracks);
      }
    } else if (topResult.kind === 'reciter') {
      const recTracks = (catalog?.tracks || []).filter(
        (t) => t.reciter_id === topResult.item.id
      );
      if (recTracks.length > 0) {
        playTrack(recTracks[0], recTracks);
      } else {
        onNavigate(`/scholar/${encodeURIComponent(topResult.item.slug)}`);
      }
    } else if (topResult.kind === 'book') {
      onNavigate(`/book/${encodeURIComponent(topResult.item.id)}`);
    }
  };

  if (Platform.OS === 'web') {
    return (
      <div
        ref={searchContainerRef}
        onScroll={() => {
          if (!isDesktop && mobileInputRef.current) {
            mobileInputRef.current.blur();
          }
        }}
        style={{
          minHeight: '100%',
          minWidth: 0,
          backgroundColor: ENCORE.bgBase,
          padding: isDesktop ? '20px 24px 48px' : '12px 16px 144px',
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
        }}
      >
        {/* Mobile Search Bar (16px font size to prevent iOS zoom, blurs on scroll) */}
        {!isDesktop ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h1
              style={{
                margin: 0,
                color: ENCORE.textPrimary,
                fontSize: 24,
                fontWeight: 800,
              }}
            >
              Search
            </h1>
            <div
              style={{
                height: 44,
                borderRadius: 6,
                backgroundColor: '#FFFFFF',
                padding: '0 12px',
                display: 'flex',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <Ionicons name="search" size={20} color={LAWAIH_TOKENS.bgBase} />
              <input
                ref={mobileInputRef}
                type="text"
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                placeholder="What do you want to listen to?"
                style={{
                  flex: 1,
                  minWidth: 0,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: LAWAIH_TOKENS.bgBase,
                  fontSize: 16,
                  fontWeight: 500,
                }}
              />
              {query.length > 0 ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => onQueryChange('')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 4,
                    display: 'flex',
                    cursor: 'pointer',
                  }}
                >
                  <Ionicons name="close" size={20} color={LAWAIH_TOKENS.bgBase} />
                </button>
              ) : null}
              <button
                type="button"
                aria-label={voice.listening ? 'Stop voice search' : 'Voice search'}
                onClick={() => {
                  if (voice.listening) voice.stopVoiceSearch();
                  else void voice.startVoiceSearch();
                }}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: voice.listening ? '#E11D48' : 'rgba(20, 20, 22, 0.08)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <Ionicons
                  name={voice.listening ? 'stop' : voice.processing ? 'hourglass-outline' : 'mic'}
                  size={18}
                  color={voice.listening ? '#FFFFFF' : LAWAIH_TOKENS.bgBase}
                />
              </button>
            </div>
            {voice.listening || voice.processing || voice.error ? (
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 600,
                  color: voice.error ? '#FCA5A5' : '#5EC7C7',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <span>
                  {voice.error
                    ? voice.error
                    : voice.processing
                    ? 'Transcribing voice query…'
                    : 'Listening… speak a Surah, Naat, or scholar name'}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* Empty State: Smart Trending + Recent Searches + Browse All Grid */}
        {!trimmed ? (
          <>
            {trendingTopics.top_searches.length > 0 || trendingTopics.recommended_for_you.length > 0 ? (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                {trendingTopics.top_searches.length > 0 ? (
                  <div>
                    <h2 style={{ margin: '0 0 10px', color: ENCORE.textPrimary, fontSize: 18, fontWeight: 700 }}>
                      Popular Searches
                    </h2>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {trendingTopics.top_searches.map((t) => (
                        <button
                          key={t.term}
                          type="button"
                          onClick={() => onQueryChange(t.term)}
                          style={{
                            height: 34,
                            padding: '0 14px',
                            borderRadius: 9999,
                            border: '1px solid rgba(52, 136, 136, 0.28)',
                            backgroundColor: LAWAIH_TOKENS.bgEditorial,
                            color: LAWAIH_TOKENS.textPrimary,
                            fontSize: 13,
                            fontWeight: 600,
                            cursor: 'pointer',
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 6,
                          }}
                        >
                          <Ionicons name="trending-up" size={14} color={LAWAIH_TOKENS.accentPrimary} />
                          <span>{t.term}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}

                {trendingTopics.recommended_for_you.length > 0 ? (
                  <div>
                    <h2 style={{ margin: '0 0 10px', color: ENCORE.textPrimary, fontSize: 18, fontWeight: 700 }}>
                      Recommended For You
                    </h2>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {trendingTopics.recommended_for_you.map((r) => (
                        <button
                          key={r.track_id}
                          type="button"
                          onClick={() => onQueryChange(r.term)}
                          style={{
                            height: 34,
                            padding: '0 14px',
                            borderRadius: 9999,
                            border: '1px solid rgba(52, 136, 136, 0.28)',
                            backgroundColor: LAWAIH_TOKENS.bgVoid,
                            color: LAWAIH_TOKENS.accentPrimaryHover,
                            fontSize: 13,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          {r.term}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </section>
            ) : null}
            {recentSearches.length > 0 ? (
              <section>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    marginBottom: 12,
                  }}
                >
                  <h2
                    style={{
                      margin: 0,
                      color: ENCORE.textPrimary,
                      fontSize: 20,
                      fontWeight: 700,
                      letterSpacing: -0.3,
                    }}
                  >
                    Recent searches
                  </h2>
                  <button
                    type="button"
                    onClick={clearRecentSearches}
                    className="encore-link-hover"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: ENCORE.textSecondary,
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Clear all
                  </button>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                  {recentSearches.map((term) => (
                    <div
                      key={term}
                      style={{
                        height: 34,
                        borderRadius: 9999,
                        backgroundColor: ENCORE.bgChip,
                        display: 'inline-flex',
                        alignItems: 'center',
                        paddingLeft: 14,
                        paddingRight: 6,
                        gap: 6,
                      }}
                    >
                      <button
                        type="button"
                        onClick={() => onQueryChange(term)}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: ENCORE.textPrimary,
                          fontSize: 13,
                          fontWeight: 500,
                          cursor: 'pointer',
                          padding: 0,
                        }}
                      >
                        {term}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${term} from recent searches`}
                        onClick={() => removeRecentSearch(term)}
                        style={{
                          width: 22,
                          height: 22,
                          borderRadius: '50%',
                          background: 'transparent',
                          border: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          color: ENCORE.textSecondary,
                        }}
                      >
                        <Ionicons name="close" size={14} color={ENCORE.textSecondary} />
                      </button>
                    </div>
                  ))}
                </div>
              </section>
            ) : null}

            <section>
              <h2
                style={{
                  margin: '0 0 16px',
                  color: ENCORE.textPrimary,
                  fontSize: 24,
                  fontWeight: 700,
                  letterSpacing: -0.4,
                }}
              >
                Browse all
              </h2>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(4, minmax(0, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: isDesktop ? 16 : 12,
              }}
            >
              {browseTiles.map((tile) => (
                <button
                  key={tile.key}
                  type="button"
                  onClick={() => onNavigate(tile.path)}
                  style={{
                    position: 'relative',
                    height: isDesktop ? 124 : 108,
                    borderRadius: 8,
                    backgroundColor: tile.color,
                    border: 'none',
                    padding: 16,
                    overflow: 'hidden',
                    cursor: 'pointer',
                    textAlign: 'left',
                    display: 'flex',
                    alignItems: 'flex-start',
                    boxShadow: '0 4px 14px rgba(0, 0, 0, 0.28)',
                  }}
                >
                  {/* Subtle tonal gradient sheen for high contrast */}
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      inset: 0,
                      background:
                        'linear-gradient(135deg, rgba(0, 0, 0, 0.18) 0%, rgba(0, 0, 0, 0.04) 55%, rgba(0, 0, 0, 0.28) 100%)',
                      pointerEvents: 'none',
                    }}
                  />
                  <span
                    style={{
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: isDesktop ? 17.5 : 14.5,
                      fontWeight: 800,
                      lineHeight: 1.22,
                      maxWidth: '64%',
                      zIndex: 2,
                      textShadow: '0 1px 6px rgba(0,0,0,0.35)',
                    }}
                  >
                    {tile.name}
                  </span>
                  <div
                    style={{
                      position: 'absolute',
                      right: -10,
                      bottom: -8,
                      width: isDesktop ? 84 : 72,
                      height: isDesktop ? 84 : 72,
                      transform: 'rotate(22deg)',
                      boxShadow: '0 6px 18px rgba(0, 0, 0, 0.45)',
                      borderRadius: 6,
                      overflow: 'hidden',
                      zIndex: 1,
                    }}
                  >
                    <SmartArtwork
                      uri={tile.art}
                      seedId={`cat-${tile.slug}`}
                      title={tile.name}
                      categoryHint={tile.slug}
                      variant={tile.art ? 'category' : 'auto'}
                      size={isDesktop ? 84 : 72}
                      borderRadius={6}
                    />
                  </div>
                </button>
              ))}
            </div>
          </section>
          </>
        ) : loading ? (
          /* Loading State: 6 pulsing #242424 skeleton rows — NEVER "0 Results" */
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
              {Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="encore-skeleton"
                  style={{ width: 76, height: 32, borderRadius: 9999 }}
                />
              ))}
            </div>
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="encore-skeleton"
                style={{ height: 56, borderRadius: 6 }}
              />
            ))}
          </div>
        ) : totalResults === 0 ? (
          /* Genuine Empty Search Result */
          <div
            style={{
              padding: '56px 16px',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <div style={{ color: ENCORE.textPrimary, fontSize: 20, fontWeight: 700 }}>
              No results found for &ldquo;{trimmed}&rdquo;
            </div>
            <div style={{ color: ENCORE.textSecondary, fontSize: 14 }}>
              Check your spelling or try searching for a Surah, scholar name, bayan topic, or Sunni book.
            </div>
          </div>
        ) : (
          /* Results View */
          <>
            {/* Filter Pills */}
            <div
              className="encore-no-scrollbar"
              style={{ display: 'flex', gap: 8, overflowX: 'auto' }}
            >
              {(
                [
                  { key: 'all', label: 'All' },
                  { key: 'tracks', label: `Tracks (${tracks.length})` },
                  { key: 'scholars', label: `Scholars (${matchedReciters.length})` },
                  { key: 'books', label: `Books (${matchedBooks.length})` },
                ] as Array<{ key: SearchFilter; label: string }>
              ).map((pill) => {
                const active = filter === pill.key;
                return (
                  <button
                    key={pill.key}
                    type="button"
                    onClick={() => setFilter(pill.key)}
                    style={{
                      height: 32,
                      padding: '0 14px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: active ? ENCORE.textPrimary : ENCORE.bgChip,
                      color: active ? ENCORE.bgBlack : ENCORE.textPrimary,
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {pill.label}
                  </button>
                );
              })}
            </div>

            {/* Top Split: Responsive Top Result Card + Top 4 Tracks (stacks cleanly below 1024px) */}
            {filter === 'all' && topResult ? (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns:
                    width >= 1024 && containerWidth >= 760
                      ? 'minmax(280px, 380px) minmax(0, 1fr)'
                      : 'minmax(0, 1fr)',
                  gap: 24,
                  alignItems: 'start',
                  minWidth: 0,
                }}
              >
                {/* Left: Top Result Card */}
                <div style={{ minWidth: 0 }}>
                  <h2
                    style={{
                      margin: '0 0 12px',
                      color: ENCORE.textPrimary,
                      fontSize: 22,
                      fontWeight: 700,
                    }}
                  >
                    Top result
                  </h2>
                  <div
                    className="encore-card"
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      if (topResult.kind === 'reciter') {
                        onNavigate(
                          `/scholar/${encodeURIComponent(topResult.item.slug)}`
                        );
                      } else if (topResult.kind === 'track') {
                        onNavigate(
                          `/track/${encodeURIComponent(topResult.item.id)}`
                        );
                      } else {
                        onNavigate(
                          `/book/${encodeURIComponent(topResult.item.id)}`
                        );
                      }
                    }}
                    style={{
                      position: 'relative',
                      backgroundColor: ENCORE.bgCardSolid,
                      borderRadius: 8,
                      padding: 20,
                      cursor: 'pointer',
                      minHeight: 220,
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <SmartArtwork
                      uri={
                        topResult.kind === 'reciter'
                          ? getCanonicalScholarAvatar(topResult.item)
                          : topResult.item.cover_url
                      }
                      title={
                        topResult.kind === 'reciter'
                          ? topResult.item.name
                          : topResult.kind === 'book'
                          ? normalizeBookTitle(topResult.item.title)
                          : topResult.item.title
                      }
                      subtitle={
                        topResult.kind === 'track'
                          ? topResult.item.reciter?.name
                          : topResult.kind === 'book'
                          ? topResult.item.author?.name
                          : undefined
                      }
                      subject={topResult.kind === 'book' ? topResult.item.category : undefined}
                      seedId={topResult.item.id}
                      scholarAvatarUri={
                        topResult.kind === 'track' ? topResult.item.reciter?.avatar_url : undefined
                      }
                      variant={
                        topResult.kind === 'reciter'
                          ? 'scholar'
                          : topResult.kind === 'book'
                          ? 'book'
                          : 'track'
                      }
                      size={92}
                      height={topResult.kind === 'book' ? 132 : 92}
                      borderRadius={topResult.kind === 'reciter' ? 46 : 6}
                    />
                    <div
                      style={{
                        marginTop: 16,
                        paddingRight: topResult.kind !== 'book' ? 64 : 0,
                        minWidth: 0,
                      }}
                    >
                      <div
                        dir="auto"
                        style={{
                          color: ENCORE.textPrimary,
                          fontSize: 26,
                          fontWeight: 800,
                          lineHeight: isRtlText(
                            topResult.kind === 'reciter'
                              ? topResult.item.name
                              : topResult.item.title
                          )
                            ? 1.5
                            : 1.2,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          unicodeBidi: 'plaintext',
                        }}
                      >
                        {topResult.kind === 'reciter'
                          ? topResult.item.name
                          : topResult.kind === 'book'
                          ? normalizeBookTitle(topResult.item.title)
                          : topResult.item.title}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          flexWrap: 'wrap',
                          gap: 8,
                          marginTop: 6,
                          color: ENCORE.textSecondary,
                          fontSize: 13,
                        }}
                      >
                        <span
                          style={{
                            backgroundColor: 'rgba(0,0,0,0.45)',
                            color: ENCORE.textPrimary,
                            padding: '3px 10px',
                            borderRadius: 9999,
                            fontSize: 12,
                            fontWeight: 600,
                            flexShrink: 0,
                          }}
                        >
                          {topResult.kind === 'reciter'
                            ? 'Scholar'
                            : topResult.kind === 'book'
                            ? 'Book'
                            : topResult.item.category?.name || 'Audio'}
                        </span>
                        {topResult.kind === 'track' && topResult.item.reciter ? (
                          <span
                            style={{
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              minWidth: 0,
                            }}
                          >
                            {topResult.item.reciter.name}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {topResult.kind !== 'book' ? (
                      <button
                        type="button"
                        aria-label="Play top result"
                        className="encore-card-fab"
                        onClick={(e) => {
                          e.stopPropagation();
                          handlePlayTopResult();
                        }}
                        style={{
                          position: 'absolute',
                          right: 20,
                          bottom: 20,
                          width: 48,
                          height: 48,
                          borderRadius: '50%',
                          backgroundColor: ENCORE.accentGreen,
                          border: 'none',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          boxShadow: '0 8px 16px rgba(0, 0, 0, 0.35)',
                        }}
                      >
                        <Ionicons
                          name="play"
                          size={22}
                          color={LAWAIH_TOKENS.bgVoid}
                          style={{ marginLeft: 2 }}
                        />
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Right: Top 4 Tracks */}
                <div style={{ minWidth: 0 }}>
                  <h2
                    style={{
                      margin: '0 0 12px',
                      color: ENCORE.textPrimary,
                      fontSize: 22,
                      fontWeight: 700,
                    }}
                  >
                    Tracks
                  </h2>
                  {tracks.length === 0 ? (
                    <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>
                      No audio tracks matched this query.
                    </div>
                  ) : (
                    <div>
                      {tracks.slice(0, 4).map((track) => (
                        <EncoreTrackRow
                          key={track.id}
                          track={track}
                          queue={tracks}
                          compact
                          onScholarPress={(s) =>
                            onNavigate(`/scholar/${encodeURIComponent(s)}`)
                          }
                          onTrackLinkPress={(t) =>
                            onNavigate(`/track/${encodeURIComponent(t.id)}`)
                          }
                          onOpenMenu={onOpenMenu}
                        />
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : null}

            {/* Full Track List when filtered to Tracks */}
            {filter === 'tracks' ? (
              <div>
                {tracks.map((track, idx) => (
                  <EncoreTrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    queue={tracks}
                    showCategory={isDesktop}
                    compact={!isDesktop}
                    onScholarPress={(s) =>
                      onNavigate(`/scholar/${encodeURIComponent(s)}`)
                    }
                    onTrackLinkPress={(t) =>
                      onNavigate(`/track/${encodeURIComponent(t.id)}`)
                    }
                    onOpenMenu={onOpenMenu}
                  />
                ))}
                {tracksHasMore ? (
                  <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
                    <button
                      type="button"
                      onClick={handleLoadMoreTracks}
                      disabled={loadingMoreTracks}
                      style={{
                        height: 36,
                        padding: '0 20px',
                        borderRadius: 9999,
                        border: `1px solid ${ENCORE.borderSubtle}`,
                        backgroundColor: ENCORE.bgChip,
                        color: ENCORE.textPrimary,
                        fontSize: 13,
                        fontWeight: 700,
                        cursor: loadingMoreTracks ? 'default' : 'pointer',
                      }}
                    >
                      {loadingMoreTracks ? 'Loading...' : 'Load more tracks'}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* Empty Tab Guard (if a user clicks a 0-count tab manually) */}
            {filter !== 'all' &&
            ((filter === 'tracks' && tracks.length === 0) ||
              (filter === 'scholars' && matchedReciters.length === 0) ||
              (filter === 'books' && matchedBooks.length === 0)) ? (
              <div
                style={{
                  padding: '44px 20px',
                  borderRadius: 12,
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  textAlign: 'center',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 10,
                }}
              >
                <div style={{ color: LAWAIH_TOKENS.textHeading, fontSize: 17, fontWeight: 700 }}>
                  No {filter} match &ldquo;{trimmed}&rdquo;
                </div>
                <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 13.5 }}>
                  Try checking the All results tab or refining your query.
                </div>
                <button
                  type="button"
                  onClick={() => setFilter('all')}
                  style={{
                    marginTop: 4,
                    height: 34,
                    padding: '0 16px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: LAWAIH_TOKENS.accentPrimary,
                    color: '#FFFFFF',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  View all results
                </button>
              </div>
            ) : null}

            {/* Scholars Carousel (All tab) / Responsive Grid (Scholars tab) */}
            {filter === 'all' && matchedReciters.length > 0 ? (
              <HorizontalShelf title="Scholars & Qaris">
                {matchedReciters.slice(0, 16).map((rec) => (
                  <EncoreCard
                    key={rec.id}
                    seedId={rec.id}
                    variant="scholar"
                    shape="circle"
                    title={rec.name}
                    subtitle="Scholar"
                    imageUri={getCanonicalScholarAvatar(rec)}
                    compact={!isDesktop}
                    onPress={() =>
                      onNavigate(`/scholar/${encodeURIComponent(rec.slug)}`)
                    }
                  />
                ))}
              </HorizontalShelf>
            ) : null}

            {filter === 'scholars' && matchedReciters.length > 0 ? (
              <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
                <h2 style={{ margin: 0, color: LAWAIH_TOKENS.textHeading, fontSize: 20, fontWeight: 700 }}>
                  Scholars &amp; Qaris
                </h2>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isDesktop
                      ? 'repeat(auto-fill, minmax(170px, 1fr))'
                      : 'repeat(2, minmax(0, 1fr))',
                    gap: 20,
                  }}
                >
                  {matchedReciters.map((rec) => (
                    <EncoreCard
                      key={rec.id}
                      seedId={rec.id}
                      variant="scholar"
                      shape="circle"
                      title={rec.name}
                      subtitle="Scholar"
                      imageUri={getCanonicalScholarAvatar(rec)}
                      compact={!isDesktop}
                      onPress={() =>
                        onNavigate(`/scholar/${encodeURIComponent(rec.slug)}`)
                      }
                    />
                  ))}
                </div>
              </section>
            ) : null}

            {/* Books Carousel or Full Grid */}
            {filter === 'all' && matchedBooks.length > 0 ? (
              <HorizontalShelf title="Books">
                {matchedBooks.slice(0, 16).map((book) => (
                  <EncoreCard
                    key={book.id}
                    seedId={book.id}
                    variant="book"
                    shape="portrait"
                    title={normalizeBookTitle(book.title)}
                    subtitle={`${book.author?.name || 'Sunni Scholar'} · ${book.language}`}
                    subject={book.category}
                    imageUri={book.cover_url}
                    compact={!isDesktop}
                    onPress={() =>
                      onNavigate(`/book/${encodeURIComponent(book.id)}`)
                    }
                  />
                ))}
              </HorizontalShelf>
            ) : null}

            {filter === 'books' && matchedBooks.length > 0 ? (
              <div>
                <div
                  style={{
                    display: 'grid',
                    gridTemplateColumns: isDesktop
                      ? 'repeat(auto-fill, minmax(176px, 1fr))'
                      : 'repeat(2, minmax(0, 1fr))',
                    gap: 14,
                  }}
                >
                  {matchedBooks.map((book) => (
                    <EncoreCard
                      key={book.id}
                      seedId={book.id}
                      variant="book"
                      shape="portrait"
                      title={normalizeBookTitle(book.title)}
                      subtitle={`${book.author?.name || 'Sunni Scholar'} · ${book.language}`}
                      subject={book.category}
                      imageUri={book.cover_url}
                      compact={!isDesktop}
                      onPress={() =>
                        onNavigate(`/book/${encodeURIComponent(book.id)}`)
                      }
                    />
                  ))}
                </div>
                {booksHasMore ? (
                  <div style={{ display: 'flex', justifyContent: 'center', marginTop: 18 }}>
                    <button
                      type="button"
                      onClick={handleLoadMoreBooks}
                      disabled={loadingMoreBooks}
                      style={{
                        height: 36,
                        padding: '0 20px',
                        borderRadius: 9999,
                        border: `1px solid ${ENCORE.borderSubtle}`,
                        backgroundColor: ENCORE.bgChip,
                        color: ENCORE.textPrimary,
                        fontSize: 13,
                        fontWeight: 700,
                        cursor: loadingMoreBooks ? 'default' : 'pointer',
                      }}
                    >
                      {loadingMoreBooks ? 'Loading...' : 'Load more books'}
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </>
        )}
      </div>
    );
  }

  return (
    <ScrollView
      style={styles.nativeContainer}
      contentContainerStyle={{ padding: 16, gap: 16, paddingBottom: 140 }}
      keyboardDismissMode="on-drag"
    >
      <Text style={styles.nativeHeading}>Search</Text>
      <View style={styles.nativeInputWrap}>
        <Ionicons name="search" size={18} color={LAWAIH_TOKENS.bgBase} />
        <TextInput
          style={styles.nativeInput}
          value={query}
          onChangeText={onQueryChange}
          placeholder="What do you want to listen to?"
          placeholderTextColor="#555"
        />
      </View>
      {!trimmed ? (
        <View style={styles.nativeBrowseGrid}>
          {browseTiles.map((tile) => (
            <TouchableOpacity
              key={tile.key}
              style={[styles.nativeTile, { backgroundColor: tile.color }]}
              onPress={() => onNavigate(tile.path)}
            >
              <Text style={styles.nativeTileText}>{tile.name}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : (
        tracks.map((t, idx) => (
          <EncoreTrackRow
            key={t.id}
            track={t}
            index={idx}
            queue={tracks}
            onOpenMenu={onOpenMenu}
          />
        ))
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  nativeContainer: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
  },
  nativeHeading: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 24,
    fontWeight: '800',
  },
  nativeInputWrap: {
    height: 44,
    borderRadius: 6,
    backgroundColor: '#FFF',
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 12,
    gap: 8,
  },
  nativeInput: {
    flex: 1,
    color: LAWAIH_TOKENS.bgBase,
    fontSize: 16,
  },
  nativeBrowseGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  nativeTile: {
    width: '48%',
    height: 96,
    borderRadius: 8,
    padding: 12,
  },
  nativeTileText: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 15,
    fontWeight: '800',
  },
});
