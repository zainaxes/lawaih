import React, { useEffect, useMemo, useState } from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';
import { Book, Track } from '../types/catalog';
import { useLawaih } from '../context/LawaihContext';
import { CompactTrackGrid } from './CompactTrackGrid';
import { CategoryCreatorItem, CreatorCarousel } from './CreatorCarousel';
import { HorizontalShelf } from './encore/HorizontalShelf';
import { EncoreCard } from './encore/EncoreCard';
import { getApiOrigin } from '../platform/detect';
import { normalizeAuthorName, normalizeBookTitle } from '../utils/catalogHygiene';

interface CategoryFeedResponse {
  category: string;
  trending: Track[];
  new_releases: Track[];
  most_listened: Track[];
  creators: CategoryCreatorItem[];
}

interface CategoryBrowseViewProps {
  category: string;
  onNavigate: (path: string) => void;
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
  refreshNonce?: string;
}

const categoryFeedCache = new Map<string, { data: CategoryFeedResponse; ts: number }>();
const CACHE_TTL_MS = 3 * 60 * 1000;

export function clearCategoryFeedCache(): void {
  categoryFeedCache.clear();
}

function normalizeCategorySlug(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s === 'quran' || s === 'quran-tilawat' || s === 'tilawat') return 'quran';
  if (
    s === 'bayan' ||
    s === 'bayans' ||
    s === 'bayan-lectures' ||
    s === 'lecture' ||
    s === 'lectures' ||
    s === 'tafsir-dars'
  ) {
    return 'bayans';
  }
  if (
    s === 'naat' ||
    s === 'naats' ||
    s === 'naat_nasheed' ||
    s === 'naat-nasheed' ||
    s === 'naat-sharif' ||
    s === 'nasheed' ||
    s === 'nasheeds' ||
    s === 'naats_nasheeds' ||
    s === 'naats-nasheeds' ||
    s === 'vocals-only-nasheed' ||
    s === 'hamd' ||
    s === 'manqabat' ||
    s === 'salam'
  ) {
    return 'naats';
  }
  return s || 'quran';
}

const BAYAN_TAFSIR_RE = /\b(tafseer|tafsir|bayan|lecture|dars|khutbah|sermon|explanation|sharh|commentary|fazail|fazeelat|summary|lessons?)\b/i;
const PURE_SURAH_TITLE_RE = /^\s*(?:\d{1,3}[\s._-]+)?(?:surah|sura|surat|سورة)\b/i;
const SURAH_NAMES_RE = /\b(al[-\s]?fatiha|fatihah|fateha|al[-\s]?baqarah|al[-\s]?kahf|ar[-\s]?rahman|al[-\s]?mulk|al[-\s]?waqiah|yaseen|ya[-\s]?sin|al[-\s]?ikhlas|al[-\s]?falaq|an[-\s]?nas|ayatul\s*kursi)\b/i;

/**
 * True when a track is a pure Quran recitation (Tilawat) rather than a Bayan / Tafsir lecture.
 */
export function isPureQuranRecitation(t: Track): boolean {
  const slug = (t.category_slug || t.category?.slug || '').trim().toLowerCase();
  const title = String(t.title || '');
  const isLectureTitled = BAYAN_TAFSIR_RE.test(title);
  if (isLectureTitled) return false;
  if (slug === 'quran' || slug === 'quran-tilawat' || slug === 'tilawat') return true;
  if (t.surah_number != null && Number(t.surah_number) >= 1 && Number(t.surah_number) <= 114) {
    return true;
  }
  if (PURE_SURAH_TITLE_RE.test(title) || /\btilawat\b/i.test(title)) return true;
  if (SURAH_NAMES_RE.test(title) && (t.duration_sec || 0) < 900) return true;
  return false;
}

const NAAT_SLUGS = new Set([
  'naat',
  'naats',
  'naat_nasheed',
  'naat-nasheed',
  'naat-sharif',
  'nasheed',
  'nasheeds',
  'naats_nasheeds',
  'naats-nasheeds',
  'vocals-only-nasheed',
  'hamd',
  'manqabat',
  'salam',
]);

const BAYAN_SLUGS = new Set([
  'bayan',
  'bayans',
  'bayan-lectures',
  'lecture',
  'lectures',
  'tafsir-dars',
  'dars',
  'khutbah',
]);

function matchesNormalizedCategory(t: Track, normCat: string): boolean {
  const slug = (t.category_slug || t.category?.slug || '').trim().toLowerCase();
  const name = (t.category?.name || '').trim().toLowerCase();
  const title = String(t.title || '');

  if (normCat === 'quran') {
    return isPureQuranRecitation(t);
  }
  if (normCat === 'bayans') {
    if (isPureQuranRecitation(t)) return false;
    if (slug === 'quran' || slug === 'quran-tilawat' || slug === 'tilawat') return false;
    return BAYAN_SLUGS.has(slug) || /\b(bayan|lecture|dars|tafsir|tafseer|khutbah)\b/i.test(name);
  }
  if (normCat === 'naats') {
    if (isPureQuranRecitation(t)) return false;
    return (
      NAAT_SLUGS.has(slug) ||
      /\b(naat|nasheed|hamd|manqabat|salam|kalam)\b/i.test(name) ||
      /\b(naat|nasheed|hamd|manqabat|qasida|burdah)\b/i.test(title)
    );
  }
  return slug === normCat;
}

/**
 * Deduplicates tracks across Trending, New Releases, and Most Listened rails
 * so identical tracks don't repeat across all 3 rails when enough unique items exist.
 */
function buildDistinctRails(
  rawTrending: Track[],
  rawNew: Track[],
  rawMost: Track[],
  fallbackPool: Track[]
): { trending: Track[]; new_releases: Track[]; most_listened: Track[] } {
  const pool = [...rawTrending, ...rawNew, ...rawMost, ...fallbackPool];
  const uniqueById = new Map<string, Track>();
  for (const t of pool) {
    if (t && t.id && !uniqueById.has(t.id)) uniqueById.set(t.id, t);
  }
  const allUnique = Array.from(uniqueById.values());

  const takeUnique = (preferred: Track[], used: Set<string>, limit: number): Track[] => {
    const out: Track[] = [];
    for (const t of preferred) {
      if (!t?.id || used.has(t.id)) continue;
      used.add(t.id);
      out.push(t);
      if (out.length >= limit) break;
    }
    return out;
  };

  const usedGlobal = new Set<string>();
  const trending = takeUnique(rawTrending.length > 0 ? rawTrending : allUnique, usedGlobal, 18);

  const newSorted =
    rawNew.length > 0
      ? rawNew
      : [...allUnique].sort(
          (a, b) => Date.parse(b.created_at || '0') - Date.parse(a.created_at || '0')
        );
  let newReleases = takeUnique(newSorted, usedGlobal, 18);
  // If catalog pool is small (< 6 distinct items left), fill gracefully from remaining sorted items
  if (newReleases.length < 4 && newSorted.length > newReleases.length) {
    const localUsed = new Set(newReleases.map((t) => t.id));
    for (const t of newSorted) {
      if (localUsed.has(t.id)) continue;
      localUsed.add(t.id);
      newReleases.push(t);
      if (newReleases.length >= Math.min(12, newSorted.length)) break;
    }
  }

  const mostSorted =
    rawMost.length > 0
      ? rawMost
      : [...allUnique].sort((a, b) => (b.play_count || 0) - (a.play_count || 0));
  let mostListened = takeUnique(mostSorted, usedGlobal, 18);
  if (mostListened.length < 4 && mostSorted.length > mostListened.length) {
    const localUsed = new Set(mostListened.map((t) => t.id));
    for (const t of mostSorted) {
      if (localUsed.has(t.id)) continue;
      localUsed.add(t.id);
      mostListened.push(t);
      if (mostListened.length >= Math.min(12, mostSorted.length)) break;
    }
  }

  return { trending, new_releases: newReleases, most_listened: mostListened };
}

export const CategoryBrowseView: React.FC<CategoryBrowseViewProps> = ({
  category,
  onNavigate,
  onPlayTrack,
  onOpenMenu,
  refreshNonce,
}) => {
  const normCat = normalizeCategorySlug(category);
  const { catalog, playback } = useLawaih();

  const cached = categoryFeedCache.get(normCat);
  const isCacheValid = cached && Date.now() - cached.ts < CACHE_TTL_MS;

  const [feed, setFeed] = useState<CategoryFeedResponse | null>(() =>
    isCacheValid ? cached.data : null
  );
  const [loading, setLoading] = useState<boolean>(() => !isCacheValid);

  useEffect(() => {
    let cancelled = false;
    const hit = categoryFeedCache.get(normCat);
    if (hit && Date.now() - hit.ts < CACHE_TTL_MS) {
      setFeed(hit.data);
      setLoading(false);
      return;
    }

    setLoading(true);
    const apiBase = getApiOrigin();
    const qs = new URLSearchParams({ limit: '36' });
    if (refreshNonce) qs.set('seed', refreshNonce);

    fetch(`${apiBase}/api/categories/${encodeURIComponent(normCat)}/feed?${qs.toString()}`, {
      cache: 'no-store',
    })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then((json: CategoryFeedResponse) => {
        if (cancelled) return;
        categoryFeedCache.set(normCat, { data: json, ts: Date.now() });
        setFeed(json);
      })
      .catch(() => {
        if (!cancelled) setFeed(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [normCat, refreshNonce]);

  // Local snapshot fallback (always sanitized & deduplicated)
  const fallbackFeed = useMemo<CategoryFeedResponse>(() => {
    const allTracks = catalog?.tracks || [];
    const matched = allTracks.filter((t) => matchesNormalizedCategory(t, normCat));

    const creatorMap = new Map<string, CategoryCreatorItem>();
    for (const t of matched) {
      if (!t.reciter_id || !t.reciter) continue;
      const cur = creatorMap.get(t.reciter_id);
      if (cur) cur.category_track_count = (cur.category_track_count || 0) + 1;
      else {
        creatorMap.set(t.reciter_id, {
          id: t.reciter.id,
          name: t.reciter.name,
          slug: t.reciter.slug,
          avatar_url: t.reciter.avatar_url,
          verified_badge: t.reciter.verified_badge === true,
          category_track_count: 1,
        });
      }
    }

    const rails = buildDistinctRails(
      matched,
      [...matched].sort((a, b) => Date.parse(b.created_at || '0') - Date.parse(a.created_at || '0')),
      [...matched].sort((a, b) => (b.play_count || 0) - (a.play_count || 0)),
      matched
    );

    return {
      category: normCat,
      trending: rails.trending,
      new_releases: rails.new_releases,
      most_listened: rails.most_listened,
      creators: Array.from(creatorMap.values())
        .sort((a, b) => (b.category_track_count || 0) - (a.category_track_count || 0))
        .slice(0, 20),
    };
  }, [catalog, normCat]);

  // Sanitize API feed so Quran never leaks into Bayans, and Naat rails don't repeat identically
  const activeData = useMemo<CategoryFeedResponse>(() => {
    if (!feed) return fallbackFeed;

    const filterFn = (list: Track[] | undefined): Track[] => {
      if (!Array.isArray(list)) return [];
      if (normCat === 'bayans') {
        return list.filter((t) => !isPureQuranRecitation(t));
      }
      if (normCat === 'quran') {
        return list.filter((t) => isPureQuranRecitation(t));
      }
      return list.filter((t) => !isPureQuranRecitation(t));
    };

    const apiTrending = filterFn(feed.trending);
    const apiNew = filterFn(feed.new_releases);
    const apiMost = filterFn(feed.most_listened);

    const hasApiTracks = apiTrending.length > 0 || apiNew.length > 0 || apiMost.length > 0;
    if (!hasApiTracks) {
      return {
        ...fallbackFeed,
        creators:
          Array.isArray(feed.creators) && feed.creators.length > 0
            ? feed.creators
            : fallbackFeed.creators,
      };
    }

    const rails = buildDistinctRails(
      apiTrending,
      apiNew,
      apiMost,
      [...fallbackFeed.trending, ...fallbackFeed.new_releases, ...fallbackFeed.most_listened]
    );

    return {
      category: normCat,
      trending: rails.trending,
      new_releases: rails.new_releases,
      most_listened: rails.most_listened,
      creators:
        Array.isArray(feed.creators) && feed.creators.length > 0
          ? feed.creators
          : fallbackFeed.creators,
    };
  }, [feed, fallbackFeed, normCat]);

  if (Platform.OS !== 'web') {
    return <View />;
  }

  const isInitialLoading = loading && !feed && fallbackFeed.trending.length === 0;
  const trendingLabel = normCat === 'quran' ? 'Trending Surahs' : 'Trending Now';

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 32, minWidth: 0 }}>
      {/* Tracks ALWAYS render before Qaris/Creators across Quran, Bayans, and Naat & Nasheeds */}
      <CompactTrackGrid
        title={trendingLabel}
        tracks={activeData.trending}
        loading={isInitialLoading}
        categoryHint={normCat}
        currentTrackId={playback.currentTrack?.id}
        isPlaying={playback.isPlaying}
        onPlayTrack={onPlayTrack}
        onOpenMenu={onOpenMenu}
      />

      <CompactTrackGrid
        title="New Releases"
        tracks={activeData.new_releases}
        loading={isInitialLoading}
        categoryHint={normCat}
        currentTrackId={playback.currentTrack?.id}
        isPlaying={playback.isPlaying}
        onPlayTrack={onPlayTrack}
        onOpenMenu={onOpenMenu}
      />

      <CompactTrackGrid
        title="Most Listened of All Time"
        tracks={activeData.most_listened}
        loading={isInitialLoading}
        showRank
        categoryHint={normCat}
        currentTrackId={playback.currentTrack?.id}
        isPlaying={playback.isPlaying}
        onPlayTrack={onPlayTrack}
        onOpenMenu={onOpenMenu}
      />

      <CreatorCarousel
        category={normCat}
        creators={activeData.creators}
        loading={isInitialLoading}
        onNavigate={onNavigate}
      />
    </div>
  );
};

interface BooksCategoryBrowseViewProps {
  books: Book[];
  onNavigate: (path: string) => void;
}

const BOOK_SUBJECT_SECTIONS: Array<{
  key: string;
  title: string;
  slug: string;
  match: RegExp;
}> = [
  {
    key: 'seerah',
    title: 'History & Seerah',
    slug: 'seerah',
    match: /seerah|sirah|history|tarikh|tareekh|companions|sahaba|biography|khulafa/i,
  },
  {
    key: 'fiqh',
    title: 'Fiqh & Shariah',
    slug: 'fiqh',
    match: /fiqh|shariah|sharia|fatawa|fatwa|hanafi|law|jurisprudence|bahar/i,
  },
  {
    key: 'aqidah',
    title: 'Aqidah & Kalam',
    slug: 'aqidah',
    match: /aqidah|aqeedah|aqaid|kalam|theology|creed|belief|sunnah/i,
  },
  {
    key: 'tafsir',
    title: 'Tafsir & Quranic Sciences',
    slug: 'tafsir',
    match: /tafsir|tafseer|quran|uloom|kanz|khazain/i,
  },
  {
    key: 'hadith',
    title: 'Hadith & Sunnah',
    slug: 'hadith',
    match: /hadith|hadees|bukhari|muslim|tirmidhi|mishkat|riyad|sunan/i,
  },
  {
    key: 'tasawwuf',
    title: 'Tasawwuf & Akhlaq',
    slug: 'tasawwuf',
    match: /tasawwuf|spirituality|akhlaq|sulook|ihya|ghazali|sufism|heart/i,
  },
];

export const BooksCategoryBrowseView: React.FC<BooksCategoryBrowseViewProps> = ({
  books,
  onNavigate,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const sections = useMemo(() => {
    const cleanList = Array.isArray(books) ? books : [];
    const topBooks = [...cleanList]
      .sort((a, b) => {
        const aScore = (a.is_featured ? 3 : 0) + (a.cover_url ? 2 : 0) + (a.page_count ? 1 : 0);
        const bScore = (b.is_featured ? 3 : 0) + (b.cover_url ? 2 : 0) + (b.page_count ? 1 : 0);
        return bScore - aScore;
      })
      .slice(0, 14);

    const topIds = new Set(topBooks.map((b) => b.id));
    const newReleases = [...cleanList]
      .sort((a, b) => Date.parse(b.created_at || '0') - Date.parse(a.created_at || '0'))
      .filter((b) => !topIds.has(b.id))
      .slice(0, 14);

    const result: Array<{ key: string; title: string; showAllPath: string; items: Book[] }> = [];
    if (topBooks.length > 0) {
      result.push({ key: 'top-books', title: 'Top Books', showAllPath: '/books', items: topBooks });
    }
    if (newReleases.length > 0) {
      result.push({
        key: 'new-books',
        title: 'New Releases',
        showAllPath: '/books',
        items: newReleases,
      });
    }

    for (const sec of BOOK_SUBJECT_SECTIONS) {
      const matched = cleanList
        .filter((b) => sec.match.test(`${b.category || ''} ${b.title || ''} ${b.description || ''}`))
        .slice(0, 14);
      if (matched.length > 0) {
        result.push({
          key: sec.key,
          title: sec.title,
          showAllPath: `/books/${encodeURIComponent(sec.slug)}`,
          items: matched,
        });
      }
    }

    return result;
  }, [books]);

  if (Platform.OS !== 'web') {
    return <View />;
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 32, minWidth: 0 }}>
      {sections.map((sec) => (
        <HorizontalShelf
          key={sec.key}
          title={sec.title}
          onShowAll={() => onNavigate(sec.showAllPath)}
        >
          {sec.items.map((book) => {
            const cleanTitle = normalizeBookTitle(book.title);
            const cleanAuthor = normalizeAuthorName(book.author?.name, 'Scholar');
            return (
              <EncoreCard
                key={`${sec.key}-${book.id}`}
                seedId={book.id}
                variant="book"
                shape="portrait"
                title={cleanTitle}
                subtitle={`${cleanAuthor} · ${book.language}`}
                subject={book.category}
                imageUri={book.cover_url}
                categoryHint="books"
                compact={!isDesktop}
                onPress={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
              />
            );
          })}
        </HorizontalShelf>
      ))}
    </div>
  );
};
