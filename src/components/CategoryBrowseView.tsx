import React, { useEffect, useMemo, useState } from 'react';
import { Platform, View } from 'react-native';
import { Track } from '../types/catalog';
import { useLawaih } from '../context/LawaihContext';
import { CompactTrackGrid } from './CompactTrackGrid';
import { CategoryCreatorItem, CreatorCarousel } from './CreatorCarousel';

const API_BASE = Platform.OS === 'web' ? '' : 'https://lawaih.zainaxes.com';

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
}

const categoryFeedCache = new Map<string, { data: CategoryFeedResponse; ts: number }>();
const CACHE_TTL_MS = 3 * 60 * 1000;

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
    s === 'naat-sharif' ||
    s === 'nasheed' ||
    s === 'nasheeds' ||
    s === 'naats_nasheeds' ||
    s === 'naats-nasheeds' ||
    s === 'vocals-only-nasheed'
  ) {
    return 'naats';
  }
  return s || 'quran';
}

export const CategoryBrowseView: React.FC<CategoryBrowseViewProps> = ({
  category,
  onNavigate,
  onPlayTrack,
  onOpenMenu,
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
    fetch(`${API_BASE}/api/categories/${encodeURIComponent(normCat)}/feed?limit=24`)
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
  }, [normCat]);

  // Graceful offline/snapshot fallback if network fails
  const fallbackFeed = useMemo<CategoryFeedResponse>(() => {
    const allTracks = catalog?.tracks || [];
    const matched = allTracks.filter((t) => {
      const slug = (t.category_slug || t.category?.slug || '').toLowerCase();
      if (normCat === 'quran') {
        return (slug === 'quran' || t.surah_number != null) && !/\b(tafseer|tafsir|bayan|lecture|dars)\b/i.test(t.title);
      }
      if (normCat === 'bayans') {
        return ['bayan', 'bayans', 'bayan-lectures', 'tafsir-dars'].includes(slug) && slug !== 'quran';
      }
      if (normCat === 'naats') {
        return ['naat', 'naats', 'naat-sharif', 'nasheed', 'nasheeds', 'vocals-only-nasheed', 'hamd', 'manqabat'].includes(slug);
      }
      return slug === normCat;
    });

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
          verified_badge: t.reciter.verified_badge,
          category_track_count: 1,
        });
      }
    }

    return {
      category: normCat,
      trending: matched.slice(0, 24),
      new_releases: [...matched]
        .sort((a, b) => Date.parse(b.created_at || '0') - Date.parse(a.created_at || '0'))
        .slice(0, 24),
      most_listened: [...matched]
        .sort((a, b) => (b.play_count || 0) - (a.play_count || 0))
        .slice(0, 24),
      creators: Array.from(creatorMap.values()).slice(0, 20),
    };
  }, [catalog, normCat]);

  if (Platform.OS !== 'web') {
    return <View />;
  }

  const activeData = feed || fallbackFeed;
  const isInitialLoading = loading && !feed;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 32, minWidth: 0 }}>
      <CompactTrackGrid
        title="Trending Now"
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
