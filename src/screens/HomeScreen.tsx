import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  ENCORE,
  isRtlText,
  slugifyLabel,
} from '../constants/encoreTheme';
import {
  getCategoryThumbnail,
  isGarbageTrack,
  selectDiverseByScholar,
} from '../data/categoryThumbnails';
import { useLawaih } from '../context/LawaihContext';
import { LiveStream, Reciter, Track } from '../types/catalog';
import { EncoreCard } from '../components/encore/EncoreCard';
import { HorizontalShelf } from '../components/encore/HorizontalShelf';
import { RadioMixCard } from '../components/encore/RadioMixCard';
import { TrendingNowShelf } from '../components/encore/TrendingNowShelf';
import { BooksCategoryBrowseView, CategoryBrowseView } from '../components/CategoryBrowseView';
import { observeShelfImpression, telemetryService } from '../services/telemetryService';
import {
  buildLocalTrendingNowFeed,
  fetchTrendingNowFeed,
} from '../services/recommendationService';
import {
  isExcludedScholar,
  normalizeAuthorName,
  normalizeBookTitle,
  resolveScholarAvatar,
  resolveScholarRole,
} from '../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { Z_INDEX } from '../theme/zIndex';

const ObservedShelfSlot: React.FC<{
  track: Track;
  shelfId: string;
  position: number;
  children: React.ReactNode;
}> = ({ track, shelfId, position, children }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    return observeShelfImpression(ref.current, track, shelfId, position);
  }, [track, shelfId, position]);
  return <div ref={ref}>{children}</div>;
};

interface HomeScreenProps {
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

interface RadioShelfItem {
  id: string;
  title: string;
  subtitle: string;
  badge: 'RADIO' | 'MIX' | 'LIVE';
  imageUri?: string | null;
  isPortrait: boolean;
  categoryHint?: string;
  isLive: boolean;
  liveStream?: LiveStream;
  reciter?: Reciter;
  tracks?: Track[];
  targetPath: string;
}

/**
 * Calm 5-pill Spotify-style top bar (sub-categories live in /search Browse All).
 */
const PRIMARY_CHIPS = [
  { key: 'all', label: 'All', path: '/' },
  { key: 'quran', label: 'Quran', path: '/quran' },
  { key: 'bayans', label: 'Bayans', path: '/bayans' },
  { key: 'naats', label: 'Naat & Nasheed', path: '/naats' },
  { key: 'books', label: 'Books', path: '/books' },
] as const;

function matchesCategoryHint(track: Track, keywords: string[]): boolean {
  const slug = (track.category?.slug || '').toLowerCase();
  const name = (track.category?.name || '').toLowerCase();
  const album = (track.album_or_collection || '').toLowerCase();
  return keywords.some((k) => slug.includes(k) || name.includes(k) || album.includes(k));
}

function normalizeTrackDedupeKey(t: Track): string {
  const normTitle = (t.title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 48);
  const scholarKey = (t.reciter_id || t.reciter?.slug || t.reciter?.name || '').toLowerCase().trim();
  return `${normTitle}::${scholarKey}`;
}

/**
 * Strict Per-Shelf + Cross-Shelf Visual Diversity:
 * - Never repeats a track ID or normalized title+scholar already rendered in an earlier Home shelf
 * - Max 1 card per scholar AND max 1 card per artwork/portrait URI in any horizontal Home row
 */
function dedupeShelfTracks(
  tracks: Track[],
  max = 10,
  renderedTrackIds?: Set<string>,
  renderedTitleKeys?: Set<string>
): Track[] {
  const seenScholars = new Set<string>();
  const seenCovers = new Set<string>();
  const localTitleKeys = new Set<string>();
  const out: Track[] = [];
  for (const t of tracks) {
    if (!t || !t.id) continue;
    if (renderedTrackIds?.has(t.id)) continue;
    const titleKey = normalizeTrackDedupeKey(t);
    if (renderedTitleKeys?.has(titleKey) || localTitleKeys.has(titleKey)) continue;
    const scholarKey = (
      t.reciter_id ||
      t.reciter?.slug ||
      t.reciter?.name ||
      t.id
    )
      .toLowerCase()
      .trim();
    const resolvedPortrait = resolveScholarAvatar(t.reciter);
    const coverKey = (t.cover_url || resolvedPortrait || '').trim().toLowerCase();
    if (seenScholars.has(scholarKey)) continue;
    if (coverKey && seenCovers.has(coverKey)) continue;
    seenScholars.add(scholarKey);
    localTitleKeys.add(titleKey);
    if (coverKey) seenCovers.add(coverKey);
    out.push(t);
    if (out.length >= max) break;
  }
  if (renderedTrackIds && renderedTitleKeys) {
    for (const t of out) {
      renderedTrackIds.add(t.id);
      renderedTitleKeys.add(normalizeTrackDedupeKey(t));
    }
  }
  return out;
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onNavigate,
  onOpenMenu,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const {
    catalog,
    isCatalogLoading,
    playback,
    playTrack,
    playLiveStream,
    togglePlayPause,
    recentTrackIds,
    onboarding,
    personalizedFeed,
    homeRecFeed,
    feedSeed,
    recordSeenHomeTracks,
    refreshHomeFeed,
  } = useLawaih();

  const [activePill, setActivePill] = useState<string>('all');
  const [refreshing, setRefreshing] = useState(false);
  const [pullDistance, setPullDistance] = useState(0);
  const pullStartYRef = useRef<number | null>(null);
  const homeRootRef = useRef<HTMLDivElement | null>(null);
  const [apiTrendingTracks, setApiTrendingTracks] = useState<Track[] | null>(null);

  const handlePullRefresh = useCallback(async () => {
    if (refreshing) return;
    setRefreshing(true);
    setPullDistance(0);
    setApiTrendingTracks(null);
    try {
      await refreshHomeFeed();
    } finally {
      setRefreshing(false);
    }
  }, [refreshing, refreshHomeFeed]);

  // Filter out any garbage/test filenames ("n1", "Track 2", "Greentech", <= 3 chars) globally on Home
  const allTracks = useMemo(
    () => (catalog?.tracks || []).filter((t) => !isGarbageTrack(t)),
    [catalog?.tracks]
  );
  const allReciters = useMemo(
    () => (catalog?.reciters || []).filter((r) => !isExcludedScholar(r.name, r.slug)),
    [catalog?.reciters]
  );
  const allBooks = catalog?.books || [];
  const allStreams = catalog?.liveStreams || [];

  const localTrendingTracks = useMemo(
    () =>
      buildLocalTrendingNowFeed({
        seed: feedSeed,
        catalog,
        preferredScholarIds: onboarding.scholarIds,
        preferredLanguages: onboarding.languages,
        limit: 36,
      }),
    [feedSeed, catalog, onboarding.scholarIds, onboarding.languages]
  );

  useEffect(() => {
    let active = true;
    if (allTracks.length === 0) return;
    fetchTrendingNowFeed({
      actorId: telemetryService.getUserId(),
      seed: feedSeed,
      catalog,
      preferredScholarIds: onboarding.scholarIds,
      preferredLanguages: onboarding.languages,
      limit: 36,
    })
      .then((res) => {
        if (active && res.length >= 12) {
          setApiTrendingTracks(res);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [allTracks.length, feedSeed, catalog, onboarding.scholarIds, onboarding.languages]);

  const trendingNowTracks = useMemo(
    () =>
      apiTrendingTracks && apiTrendingTracks.length >= 12
        ? apiTrendingTracks
        : localTrendingTracks,
    [apiTrendingTracks, localTrendingTracks]
  );

  useEffect(() => {
    if (trendingNowTracks.length > 0) {
      recordSeenHomeTracks(trendingNowTracks.slice(0, 12).map((t) => t.id));
    }
  }, [trendingNowTracks, recordSeenHomeTracks]);

  // Prioritize user's chosen onboarding scholars & verified scholars with real portraits
  const featuredReciters = useMemo(() => {
    const chosenSet = new Set(onboarding.scholarIds || []);
    const chosen = allReciters.filter((r) => chosenSet.has(r.id));
    const khr = allReciters.filter(
      (r) => r.slug === 'allama-khadim-hussain-rizvi' && !chosenSet.has(r.id)
    );
    const withPhoto = allReciters.filter(
      (r) =>
        Boolean(resolveScholarAvatar(r)) &&
        !chosenSet.has(r.id) &&
        r.slug !== 'allama-khadim-hussain-rizvi'
    );
    const withoutPhoto = allReciters.filter(
      (r) => !resolveScholarAvatar(r) && !chosenSet.has(r.id) && r.slug !== 'allama-khadim-hussain-rizvi'
    );
    return [...chosen, ...khr, ...withPhoto, ...withoutPhoto];
  }, [allReciters, onboarding.scholarIds]);

  // Prioritize books matching user's chosen languages
  const personalizedBooks = useMemo(() => {
    const apiBooks = personalizedFeed?.pickedForYouBooks || [];
    const chosenLangs = new Set((onboarding.languages || []).map((l) => l.toLowerCase()));
    const combined = [...apiBooks, ...allBooks];
    const seen = new Set<string>();
    const deduped = combined.filter((b) => {
      if (seen.has(b.id)) return false;
      seen.add(b.id);
      return true;
    });
    return [...deduped].sort((a, b) => {
      const aLang = chosenLangs.size > 0 && chosenLangs.has((a.language || '').toLowerCase()) ? 2 : 0;
      const bLang = chosenLangs.size > 0 && chosenLangs.has((b.language || '').toLowerCase()) ? 2 : 0;
      const aCover = a.cover_url ? 1 : 0;
      const bCover = b.cover_url ? 1 : 0;
      const aAuthor = a.author?.name ? 1 : 0;
      const bAuthor = b.author?.name ? 1 : 0;
      return (bLang + bCover * 2 + bAuthor) - (aLang + aCover * 2 + aAuthor);
    });
  }, [allBooks, onboarding.languages, personalizedFeed]);

  const tracksByReciter = useMemo(() => {
    const map = new Map<string, Track[]>();
    for (const t of allTracks) {
      if (!t.reciter_id) continue;
      const list = map.get(t.reciter_id);
      if (list) list.push(t);
      else map.set(t.reciter_id, [t]);
    }
    return map;
  }, [allTracks]);

  // Single cross-shelf deduplication pass (renderedTrackIds + renderedTitleKeys)
  // seeded with Trending Now tracks so zero tracks repeat across shelves.
  const { primaryRecShelf, pickedForYouTracks, recentTracks, bayanAndTrending } = useMemo(() => {
    const renderedTrackIds = new Set<string>();
    const renderedTitleKeys = new Set<string>();

    for (const tr of trendingNowTracks) {
      renderedTrackIds.add(tr.id);
      renderedTitleKeys.add(normalizeTrackDedupeKey(tr));
    }

    const minVisible = isDesktop ? 5 : 1;

    // 1. Primary temporal/recommendation shelf (e.g. Maghrib & Evening Reflections)
    const rawPrimary = homeRecFeed?.shelves?.[0] || null;
    const primaryCandidates = (rawPrimary?.tracks || []).filter((t) => !isGarbageTrack(t));
    const primaryTracks = dedupeShelfTracks(
      primaryCandidates,
      10,
      renderedTrackIds,
      renderedTitleKeys
    );
    const resolvedPrimary =
      rawPrimary && primaryTracks.length >= minVisible
        ? { ...rawPrimary, tracks: primaryTracks }
        : null;

    // 2. Picked For You
    const chosenScholars = new Set(onboarding.scholarIds || []);
    const chosenLangs = new Set((onboarding.languages || []).map((l) => l.toLowerCase()));
    let resolvedPicked: Track[] = [];
    if (
      chosenScholars.size > 0 ||
      chosenLangs.size > 0 ||
      Boolean(personalizedFeed?.pickedForYouTracks?.length)
    ) {
      const apiTracks = (personalizedFeed?.pickedForYouTracks || []).filter(
        (t) => !isGarbageTrack(t) && !renderedTrackIds.has(t.id)
      );
      const localMatched = allTracks.filter((t) => {
        if (renderedTrackIds.has(t.id)) return false;
        if (chosenScholars.has(t.reciter_id)) return true;
        if (chosenLangs.size > 0 && Array.isArray(t.genre_tags)) {
          return t.genre_tags.some((g) => chosenLangs.has(g.toLowerCase()));
        }
        return false;
      });
      const candidatePool = selectDiverseByScholar(
        [...apiTracks, ...localMatched],
        (t) => t.reciter_id || t.reciter?.slug || t.id,
        (t) => Boolean(t.cover_url || resolveScholarAvatar(t.reciter)),
        20
      );
      const candidateSet = dedupeShelfTracks(candidatePool, 10, renderedTrackIds, renderedTitleKeys);
      if (candidateSet.length >= minVisible) {
        resolvedPicked = candidateSet;
      } else {
        candidateSet.forEach((t) => {
          renderedTrackIds.delete(t.id);
          renderedTitleKeys.delete(normalizeTrackDedupeKey(t));
        });
      }
    }

    // 3. Recently Played (only shown when >= 5 clean unique items)
    const trackMap = new Map(allTracks.map((t) => [t.id, t]));
    const rawRecent = recentTrackIds
      .map((id) => trackMap.get(id))
      .filter((t): t is Track => Boolean(t && !renderedTrackIds.has(t.id)));
    const recentCandidates = dedupeShelfTracks(
      selectDiverseByScholar(
        rawRecent,
        (t) => t.reciter_id || t.reciter?.slug || t.id,
        (t) => Boolean(t.cover_url || resolveScholarAvatar(t.reciter)),
        16
      ),
      10,
      renderedTrackIds,
      renderedTitleKeys
    );
    let resolvedRecent: Track[] = [];
    if (recentCandidates.length >= 5) {
      resolvedRecent = recentCandidates;
    } else {
      recentCandidates.forEach((t) => {
        renderedTrackIds.delete(t.id);
        renderedTitleKeys.delete(normalizeTrackDedupeKey(t));
      });
    }

    // 4. Trending Bayans & Recitations (strict category isolation + zero repeats from earlier shelves)
    const bayans = allTracks.filter(
      (t) =>
        !renderedTrackIds.has(t.id) &&
        !renderedTitleKeys.has(normalizeTrackDedupeKey(t)) &&
        matchesCategoryHint(t, ['bayan', 'lecture', 'khutbah', 'sermon', 'fiqah']) &&
        !matchesCategoryHint(t, ['quran', 'tilawat', 'surah', 'naat', 'nasheed', 'kalam', 'tafsir', 'tadabbur']) &&
        !/\b(surah|tilawat|naat|kalam|sabz\s*gumbad|tadabbur|tafsir)\b/i.test(t.title || '')
    );
    const diverseBayans = selectDiverseByScholar(
      bayans,
      (t) => t.reciter_id || t.reciter?.slug || t.id,
      (t) => Boolean(t.cover_url || resolveScholarAvatar(t.reciter)),
      16
    );
    const mergedBayans =
      diverseBayans.length < 10
        ? [
            ...diverseBayans,
            ...selectDiverseByScholar(
              allTracks.filter(
                (t) =>
                  !renderedTrackIds.has(t.id) &&
                  !renderedTitleKeys.has(normalizeTrackDedupeKey(t)) &&
                  !diverseBayans.some(
                    (d) =>
                      (d.reciter_id || d.reciter?.slug || d.id) ===
                      (t.reciter_id || t.reciter?.slug || t.id)
                  )
              ),
              (t) => t.reciter_id || t.reciter?.slug || t.id,
              (t) => Boolean(t.cover_url || resolveScholarAvatar(t.reciter)),
              16
            ),
          ]
        : diverseBayans;
    const resolvedBayans = dedupeShelfTracks(
      mergedBayans,
      10,
      renderedTrackIds,
      renderedTitleKeys
    );

    return {
      primaryRecShelf: resolvedPrimary,
      pickedForYouTracks: resolvedPicked,
      recentTracks: resolvedRecent,
      bayanAndTrending: resolvedBayans,
    };
  }, [
    allTracks,
    homeRecFeed,
    isDesktop,
    onboarding.languages,
    onboarding.scholarIds,
    personalizedFeed,
    recentTrackIds,
    trendingNowTracks,
  ]);

  // Popular Series & Complete Quran (strict 1 per scholar/collection, diverse covers)
  const quranAndSeries = useMemo(() => {
    const map = new Map<
      string,
      {
        title: string;
        slug: string;
        scholarKey: string;
        tracks: Track[];
        cover?: string | null;
        subtitle: string;
      }
    >();
    const quranOnly = allTracks.filter(
      (t) =>
        matchesCategoryHint(t, ['quran', 'tilawat', 'surah']) &&
        !matchesCategoryHint(t, ['bayan', 'lecture', 'naat', 'nasheed'])
    );
    for (const t of quranOnly) {
      const col = (t.album_or_collection || t.reciter?.name || t.title).trim();
      const slug = slugifyLabel(col) || t.id;
      const scholarKey = t.reciter_id || t.reciter?.slug || slug;
      if (!map.has(slug)) {
        map.set(slug, {
          title: col,
          slug,
          scholarKey,
          tracks: [t],
          cover: t.cover_url || t.reciter?.avatar_url || null,
          subtitle: t.reciter?.name || 'Quran Tilawat',
        });
      } else {
        map.get(slug)!.tracks.push(t);
      }
    }
    return selectDiverseByScholar(
      Array.from(map.values()),
      (c) => c.scholarKey,
      (c) => Boolean(c.cover),
      10
    );
  }, [allTracks]);

  // 10 Dull Matte Black Haramain & Scholar Radio Cards (single clean centered visual, zero flanking portraits)
  const radioShelfItems = useMemo<RadioShelfItem[]>(() => {
    const items: RadioShelfItem[] = [];

    // First include all live 24/7 Haramain & Islamic Radio streams
    allStreams.forEach((stream) => {
      const lower = `${stream.title} ${stream.subtitle || ''}`.toLowerCase();
      const hint = lower.includes('madinah') || lower.includes('nabawi')
        ? 'naats'
        : lower.includes('quran')
        ? 'quran'
        : 'radios';
      const centerUri = stream.cover_url || getCategoryThumbnail(hint, stream.title);
      items.push({
        id: `radio-live-${stream.id}`,
        title: stream.title,
        subtitle: stream.subtitle || '24/7 Live Broadcast',
        badge: 'LIVE',
        imageUri: centerUri,
        isPortrait: false,
        categoryHint: hint,
        isLive: true,
        liveStream: stream,
        targetPath: '/radios',
      });
    });

    // Fill to 10 cards with distinct Scholar Radio Mixes (single centered portrait)
    const usedIds = new Set<string>();
    const usedCenterUris = new Set<string>();

    for (const rec of featuredReciters) {
      if (items.length >= 10) break;
      if (usedIds.has(rec.id)) continue;
      const canonicalAv = resolveScholarAvatar(rec);
      if (canonicalAv && usedCenterUris.has(canonicalAv)) continue;
      const recTracks = tracksByReciter.get(rec.id) || [];
      if (recTracks.length === 0 && !canonicalAv) continue;
      usedIds.add(rec.id);
      if (canonicalAv) usedCenterUris.add(canonicalAv);

      const role = resolveScholarRole(rec);
      const isQari =
        role === 'qari' ||
        recTracks.some((t) => matchesCategoryHint(t, ['quran', 'tilawat', 'surah']));

      items.push({
        id: `radio-scholar-${rec.id}`,
        title: `${rec.name} Radio`,
        subtitle: isQari ? '24/7 Quran Tilawat Mix' : 'Ahl-us-Sunnah Radio Mix',
        badge: items.length % 2 === 0 ? 'RADIO' : 'MIX',
        imageUri: canonicalAv,
        isPortrait: true,
        categoryHint: isQari ? 'quran' : 'bayans',
        isLive: false,
        reciter: rec,
        tracks: recTracks.length > 0 ? recTracks : bayanAndTrending,
        targetPath: `/scholar/${encodeURIComponent(rec.slug)}`,
      });
    }

    return items.slice(0, 10);
  }, [allStreams, featuredReciters, tracksByReciter, bayanAndTrending]);

  // Tab-filtered Home shelves (render cleanly on the exact same #141416 matte canvas)
  const filteredTabShelves = useMemo(() => {
    const quranTracks = dedupeShelfTracks(
      allTracks.filter((t) => matchesCategoryHint(t, ['quran', 'tilawat', 'surah'])),
      12
    );
    const bayanTracks = dedupeShelfTracks(
      allTracks.filter((t) =>
        matchesCategoryHint(t, ['bayan', 'lecture', 'khutbah', 'sermon', 'tafsir', 'dars', 'fiqah'])
      ),
      12
    );
    const naatTracks = dedupeShelfTracks(
      allTracks.filter((t) =>
        matchesCategoryHint(t, ['naat', 'nasheed', 'hamd', 'manqabat', 'salam'])
      ),
      12
    );
    const qaris = featuredReciters
      .filter((r) => resolveScholarRole(r) === 'qari')
      .slice(0, 10);
    const scholars = featuredReciters
      .filter((r) => resolveScholarRole(r) === 'scholar')
      .slice(0, 10);
    const naatKhwans = featuredReciters
      .filter((r) => resolveScholarRole(r) === 'naat_khwan')
      .slice(0, 10);

    return {
      quranTracks,
      bayanTracks,
      naatTracks,
      qaris: qaris.length > 0 ? qaris : featuredReciters.slice(0, 10),
      scholars: scholars.length > 0 ? scholars : featuredReciters.slice(0, 10),
      naatKhwans: naatKhwans.length > 0 ? naatKhwans : featuredReciters.slice(0, 10),
    };
  }, [allTracks, featuredReciters]);

  const handleTrackPlay = (track: Track, queue: Track[]) => {
    if (playback.currentTrack?.id === track.id) {
      togglePlayPause();
    } else {
      playTrack(track, queue);
    }
  };

  const handleRadioPlay = (item: RadioShelfItem) => {
    if (item.isLive && item.liveStream) {
      const isPlayingLive =
        playback.isPlaying && playback.currentTrack?.id === `live-${item.liveStream.id}`;
      if (isPlayingLive) togglePlayPause();
      else playLiveStream(item.liveStream);
      return;
    }
    if (item.tracks && item.tracks.length > 0) {
      const first = item.tracks[0];
      const isPlayingThis =
        playback.isPlaying &&
        (playback.currentTrack?.id === first.id ||
          (item.reciter && playback.currentTrack?.reciter_id === item.reciter.id));
      if (isPlayingThis) togglePlayPause();
      else playTrack(first, item.tracks);
    } else {
      onNavigate(item.targetPath);
    }
  };

  if (Platform.OS === 'web') {
    const minShelfItems = isDesktop ? 5 : 1;
    const hPad = width >= 1024 ? 24 : width >= 768 ? 20 : 16;
    const bottomPad = width >= 768 ? 120 : 112;

    const getScrollTop = (): number => {
      const el = homeRootRef.current;
      let parent = el?.parentElement || null;
      while (parent) {
        if (parent.scrollHeight > parent.clientHeight && parent.scrollTop > 0) {
          return parent.scrollTop;
        }
        parent = parent.parentElement;
      }
      return typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    };

    const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
      if (refreshing || e.touches.length !== 1) return;
      if (getScrollTop() <= 2) {
        pullStartYRef.current = e.touches[0].clientY;
      } else {
        pullStartYRef.current = null;
      }
    };

    const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
      if (pullStartYRef.current == null || refreshing) return;
      if (getScrollTop() > 2) {
        pullStartYRef.current = null;
        setPullDistance(0);
        return;
      }
      const dy = e.touches[0].clientY - pullStartYRef.current;
      if (dy > 6) {
        setPullDistance(Math.min(84, Math.round(dy * 0.55)));
      } else {
        setPullDistance(0);
      }
    };

    const handleTouchEnd = () => {
      if (pullStartYRef.current == null) return;
      pullStartYRef.current = null;
      if (pullDistance >= 54 && !refreshing) {
        void handlePullRefresh();
      } else {
        setPullDistance(0);
      }
    };

    return (
      <div
        ref={homeRootRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          position: 'relative',
          minHeight: '100%',
          backgroundColor: LAWAIH_TOKENS.bgCanvas,
          overscrollBehaviorY: 'contain',
        }}
      >
        {/* Whisper-subtle top editorial depth ONLY */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 140,
            pointerEvents: 'none',
            background: 'linear-gradient(180deg, rgba(22, 36, 36, 0.22) 0%, #141416 140px)',
            zIndex: 0,
          }}
        />

        {/* Smooth Pull-to-Refresh Indicator */}
        {pullDistance > 0 || refreshing ? (
          <div
            style={{
              height: refreshing ? 40 : Math.min(48, pullDistance),
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              color: '#5EC7C7',
              fontSize: 12.5,
              fontWeight: 600,
              overflow: 'hidden',
              transition: pullDistance === 0 ? 'height 180ms ease' : undefined,
            }}
          >
            <Ionicons
              name={refreshing ? 'sync' : pullDistance >= 54 ? 'arrow-up-circle-outline' : 'arrow-down-circle-outline'}
              size={16}
              color="#5EC7C7"
            />
            <span>
              {refreshing
                ? 'Refreshing feed…'
                : pullDistance >= 54
                ? 'Release to refresh'
                : 'Pull to refresh'}
            </span>
          </div>
        ) : null}

        {/* Sticky Top Category Strip (edge-to-edge on mobile, single row, never wraps) */}
        <div
          className="encore-no-scrollbar"
          role="tablist"
          aria-label="Home category filters"
          style={{
            position: 'sticky',
            top: 0,
            zIndex: Z_INDEX.STICKY_HEADER,
            backgroundColor: 'rgba(20, 20, 22, 0.92)',
            backdropFilter: 'blur(12px)',
            WebkitBackdropFilter: 'blur(12px)',
            paddingTop: isDesktop ? 12 : 8,
            paddingBottom: isDesktop ? 12 : 10,
            paddingLeft: hPad,
            paddingRight: hPad,
            marginBottom: isDesktop ? 16 : 12,
            display: 'flex',
            flexWrap: 'nowrap',
            alignItems: 'center',
            gap: 8,
            overflowX: 'auto',
          }}
        >
          {PRIMARY_CHIPS.map((chip) => {
            const active = activePill === chip.key;
            return (
              <button
                key={chip.key}
                type="button"
                role="tab"
                aria-selected={active}
                data-active={active ? 'true' : 'false'}
                className="lawaih-home-pill"
                onClick={() => setActivePill(chip.key)}
                style={{
                  height: 36,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: active
                    ? '1px solid #E5E5E7'
                    : '1px solid rgba(229, 229, 231, 0.12)',
                  backgroundColor: active ? '#E5E5E7' : LAWAIH_TOKENS.bgSurface,
                  color: active ? LAWAIH_TOKENS.bgVoid : LAWAIH_TOKENS.textPrimary,
                  fontSize: 13,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  cursor: 'pointer',
                  transition: 'background-color 150ms ease, color 150ms ease, border-color 150ms ease',
                }}
              >
                {chip.label}
              </button>
            );
          })}
        </div>

        {/* Main Content Stack (fixed valid per-side padding) */}
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            paddingTop: 0,
            paddingRight: hPad,
            paddingBottom: bottomPad,
            paddingLeft: hPad,
            display: 'flex',
            flexDirection: 'column',
            gap: isDesktop ? 36 : 28,
          }}
        >
          {activePill === 'all' ? (
            <>
              {/* 1. High-Density Weighted 3x4 Trending Now Shelf (Naats / Bayans / Quran) */}
              {isCatalogLoading && allTracks.length === 0 ? (
                <>
                  <TrendingNowShelf
                    tracks={[]}
                    loading
                    currentTrackId={playback.currentTrack?.id}
                    isPlaying={playback.isPlaying}
                    onPlayTrack={handleTrackPlay}
                    onOpenMenu={onOpenMenu}
                  />
                  <div style={{ display: 'flex', gap: 12, overflow: 'hidden' }}>
                    {Array.from({ length: 6 }).map((_, idx) => (
                      <div
                        key={idx}
                        className="encore-skeleton"
                        style={{
                          width: isDesktop ? 184 : 152,
                          height: isDesktop ? 236 : 204,
                          borderRadius: 8,
                          flexShrink: 0,
                        }}
                      />
                    ))}
                  </div>
                </>
              ) : trendingNowTracks.length > 0 ? (
                <TrendingNowShelf
                  tracks={trendingNowTracks}
                  loading={isCatalogLoading && trendingNowTracks.length === 0}
                  currentTrackId={playback.currentTrack?.id}
                  isPlaying={playback.isPlaying}
                  onPlayTrack={handleTrackPlay}
                  onOpenMenu={onOpenMenu}
                />
              ) : null}

              {/* 3. Dynamic Temporal / Personalized Shelf */}
              {primaryRecShelf && primaryRecShelf.tracks.length >= minShelfItems ? (
                <HorizontalShelf
                  title={primaryRecShelf.title}
                  onShowAll={() => onNavigate('/search')}
                >
                  {primaryRecShelf.tracks.map((track, idx) => (
                    <ObservedShelfSlot
                      key={`rec-${primaryRecShelf.id}-${track.id}`}
                      track={track}
                      shelfId={primaryRecShelf.id}
                      position={idx}
                    >
                      <EncoreCard
                        seedId={track.id}
                        variant="track"
                        title={track.title}
                        subtitle={track.reciter?.name || track.category?.name}
                        imageUri={track.cover_url}
                        scholarAvatarUri={track.reciter?.avatar_url}
                        categoryHint={track.category?.slug || track.category?.name}
                        compact={!isDesktop}
                        isPlaying={
                          playback.currentTrack?.id === track.id && playback.isPlaying
                        }
                        onPress={() => onNavigate(`/track/${encodeURIComponent(track.id)}`)}
                        onPlayPress={() => handleTrackPlay(track, primaryRecShelf.tracks)}
                        onContextMenu={(e) =>
                          onOpenMenu(track, { x: e.clientX, y: e.clientY })
                        }
                      />
                    </ObservedShelfSlot>
                  ))}
                </HorizontalShelf>
              ) : null}

              {/* 4. Personalized "Picked For You" shelf */}
              {pickedForYouTracks.length >= minShelfItems ? (
                <HorizontalShelf
                  title="Picked For You"
                  onShowAll={() => onNavigate('/library')}
                >
                  {pickedForYouTracks.map((track, idx) => (
                    <ObservedShelfSlot
                      key={`picked-${track.id}`}
                      track={track}
                      shelfId="picked-for-you"
                      position={idx}
                    >
                      <EncoreCard
                        seedId={track.id}
                        variant="track"
                        title={track.title}
                        subtitle={track.reciter?.name || track.category?.name}
                        imageUri={track.cover_url}
                        scholarAvatarUri={track.reciter?.avatar_url}
                        categoryHint={track.category?.slug || track.category?.name}
                        compact={!isDesktop}
                        isPlaying={
                          playback.currentTrack?.id === track.id && playback.isPlaying
                        }
                        onPress={() => onNavigate(`/track/${encodeURIComponent(track.id)}`)}
                        onPlayPress={() => handleTrackPlay(track, pickedForYouTracks)}
                        onContextMenu={(e) =>
                          onOpenMenu(track, { x: e.clientX, y: e.clientY })
                        }
                      />
                    </ObservedShelfSlot>
                  ))}
                </HorizontalShelf>
              ) : null}

              {/* 5. Recently Played */}
              {recentTracks.length >= 5 ? (
                <HorizontalShelf
                  title="Recently Played"
                  onShowAll={() => onNavigate('/library')}
                >
                  {recentTracks.map((track) => (
                    <EncoreCard
                      key={`recent-${track.id}`}
                      seedId={track.id}
                      variant="track"
                      title={track.title}
                      subtitle={track.reciter?.name || track.category?.name}
                      imageUri={track.cover_url}
                      scholarAvatarUri={track.reciter?.avatar_url}
                      categoryHint={track.category?.slug || track.category?.name}
                      compact={!isDesktop}
                      isPlaying={
                        playback.currentTrack?.id === track.id && playback.isPlaying
                      }
                      onPress={() => onNavigate(`/track/${encodeURIComponent(track.id)}`)}
                      onPlayPress={() => handleTrackPlay(track, recentTracks)}
                      onContextMenu={(e) =>
                        onOpenMenu(track, { x: e.clientX, y: e.clientY })
                      }
                    />
                  ))}
                </HorizontalShelf>
              ) : null}

              {/* 6. Trending Bayans & Recitations */}
              {bayanAndTrending.length >= minShelfItems ? (
                <HorizontalShelf
                  title="Trending Bayans & Recitations"
                  onShowAll={() => onNavigate('/bayans')}
                >
                  {bayanAndTrending.map((track) => (
                    <EncoreCard
                      key={track.id}
                      seedId={track.id}
                      variant="track"
                      title={track.title}
                      subtitle={track.reciter?.name || track.album_or_collection}
                      imageUri={track.cover_url}
                      scholarAvatarUri={track.reciter?.avatar_url}
                      categoryHint={track.category?.slug || 'bayans'}
                      compact={!isDesktop}
                      isPlaying={
                        playback.currentTrack?.id === track.id && playback.isPlaying
                      }
                      onPress={() => onNavigate(`/track/${encodeURIComponent(track.id)}`)}
                      onPlayPress={() => handleTrackPlay(track, bayanAndTrending)}
                      onContextMenu={(e) =>
                        onOpenMenu(track, { x: e.clientX, y: e.clientY })
                      }
                    />
                  ))}
                </HorizontalShelf>
              ) : null}

              {/* 7. Popular Creators (Scholars & Qaris) */}
              {featuredReciters.length >= minShelfItems ? (
                <HorizontalShelf
                  title="Popular Creators"
                  onShowAll={() => onNavigate('/scholars')}
                >
                  {featuredReciters.slice(0, 10).map((reciter) => {
                    const recTracks = tracksByReciter.get(reciter.id) || [];
                    const isPlayingReciter =
                      playback.isPlaying &&
                      playback.currentTrack?.reciter_id === reciter.id;
                    return (
                      <EncoreCard
                        key={reciter.id}
                        seedId={reciter.id}
                        variant="scholar"
                        categoryHint={reciter.slug}
                        shape="circle"
                        title={reciter.name}
                        subtitle="Scholar"
                        imageUri={resolveScholarAvatar(reciter)}
                        compact={!isDesktop}
                        isPlaying={isPlayingReciter}
                        onPress={() =>
                          onNavigate(`/scholar/${encodeURIComponent(reciter.slug)}`)
                        }
                        onPlayPress={
                          recTracks.length > 0
                            ? () => handleTrackPlay(recTracks[0], recTracks)
                            : undefined
                        }
                      />
                    );
                  })}
                </HorizontalShelf>
              ) : null}

              {/* 8. Popular Series & Complete Quran */}
              {quranAndSeries.length >= minShelfItems ? (
                <HorizontalShelf
                  title="Popular Series & Complete Quran"
                  onShowAll={() => onNavigate('/quran')}
                >
                  {quranAndSeries.map((col) => {
                    const isPlayingCol =
                      playback.isPlaying &&
                      col.tracks.some((t) => t.id === playback.currentTrack?.id);
                    return (
                      <EncoreCard
                        key={col.slug}
                        seedId={col.slug}
                        variant="track"
                        title={col.title}
                        subtitle={`${col.subtitle} · ${col.tracks.length} ${col.tracks.length === 1 ? 'track' : 'tracks'}`}
                        imageUri={col.tracks[0]?.cover_url || null}
                        scholarAvatarUri={col.tracks[0]?.reciter?.avatar_url || col.cover}
                        categoryHint="quran"
                        compact={!isDesktop}
                        isPlaying={isPlayingCol}
                        onPress={() =>
                          onNavigate(`/collection/${encodeURIComponent(col.slug)}`)
                        }
                        onPlayPress={() => handleTrackPlay(col.tracks[0], col.tracks)}
                      />
                    );
                  })}
                </HorizontalShelf>
              ) : null}

              {/* 9. 24/7 Haramain & Scholar Radios (Dull Matte Black, zero pastels) */}
              {radioShelfItems.length >= minShelfItems ? (
                <HorizontalShelf
                  title="24/7 Haramain & Scholar Radios"
                  onShowAll={() => onNavigate('/radios')}
                >
                  {radioShelfItems.map((item) => {
                    const isPlayingThis = item.isLive && item.liveStream
                      ? playback.isPlaying &&
                        playback.currentTrack?.id === `live-${item.liveStream.id}`
                      : Boolean(
                          item.reciter &&
                            playback.isPlaying &&
                            playback.currentTrack?.reciter_id === item.reciter.id
                        );

                    return (
                      <RadioMixCard
                        key={item.id}
                        title={item.title}
                        subtitle={item.subtitle}
                        badge={item.badge}
                        imageUri={item.imageUri}
                        circleItems={[
                          {
                            uri: item.imageUri,
                            title: item.title,
                            categoryHint: item.categoryHint,
                            isPortrait: item.isPortrait,
                          },
                        ]}
                        categoryHint={item.categoryHint}
                        isLive={item.isLive}
                        isPlaying={isPlayingThis}
                        compact={!isDesktop}
                        onPress={() =>
                          item.isLive ? handleRadioPlay(item) : onNavigate(item.targetPath)
                        }
                        onPlayPress={() => handleRadioPlay(item)}
                      />
                    );
                  })}
                </HorizontalShelf>
              ) : null}

              {/* 10. Books */}
              {personalizedBooks.length >= minShelfItems ? (
                <HorizontalShelf
                  title="Books"
                  onShowAll={() => onNavigate('/books')}
                >
                  {personalizedBooks.slice(0, 16).map((book) => {
                    const cleanTitle = normalizeBookTitle(book.title);
                    const cleanAuthor = normalizeAuthorName(book.author?.name, 'Sunni Scholar');
                    return (
                      <EncoreCard
                        key={book.id}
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
              ) : null}
            </>
          ) : activePill === 'quran' || activePill === 'bayans' || activePill === 'naats' ? (
            <CategoryBrowseView
              category={activePill}
              refreshNonce={feedSeed}
              onNavigate={onNavigate}
              onPlayTrack={handleTrackPlay}
              onOpenMenu={onOpenMenu}
            />
          ) : (
            <BooksCategoryBrowseView
              books={personalizedBooks}
              onNavigate={onNavigate}
            />
          )}
        </div>
      </div>
    );
  }

  // Native fallback
  return (
    <ScrollView
      style={styles.nativeContainer}
      contentContainerStyle={styles.nativeContent}
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          onRefresh={() => {
            void handlePullRefresh();
          }}
          tintColor="#5EC7C7"
        />
      }
    >
      {trendingNowTracks.length > 0 ? (
        <TrendingNowShelf
          tracks={trendingNowTracks}
          loading={isCatalogLoading && trendingNowTracks.length === 0}
          currentTrackId={playback.currentTrack?.id}
          isPlaying={playback.isPlaying}
          onPlayTrack={handleTrackPlay}
          onOpenMenu={onOpenMenu}
        />
      ) : null}

      {bayanAndTrending.length > 0 ? (
        <HorizontalShelf
          title="Trending Bayans & Recitations"
          onShowAll={() => onNavigate('/bayans')}
        >
          {bayanAndTrending.map((t) => (
            <EncoreCard
              key={t.id}
              compact
              title={t.title}
              subtitle={t.reciter?.name}
              imageUri={t.cover_url || t.reciter?.avatar_url}
              categoryHint={t.category?.slug || 'bayans'}
              isPlaying={playback.currentTrack?.id === t.id && playback.isPlaying}
              onPress={() => handleTrackPlay(t, bayanAndTrending)}
              onPlayPress={() => handleTrackPlay(t, bayanAndTrending)}
            />
          ))}
        </HorizontalShelf>
      ) : null}

      {featuredReciters.length > 0 ? (
        <HorizontalShelf title="Popular Scholars & Qaris">
          {featuredReciters.slice(0, 10).map((rec) => (
            <EncoreCard
              key={rec.id}
              compact
              shape="circle"
              title={rec.name}
              subtitle="Scholar"
              imageUri={rec.avatar_url}
              onPress={() => onNavigate(`/scholar/${encodeURIComponent(rec.slug)}`)}
            />
          ))}
        </HorizontalShelf>
      ) : null}

      {allBooks.length > 0 ? (
        <HorizontalShelf
          title="Sunni Kutub · Classical Books"
          onShowAll={() => onNavigate('/books')}
        >
          {allBooks.slice(0, 10).map((book) => (
            <EncoreCard
              key={book.id}
              compact
              shape="portrait"
              title={normalizeBookTitle(book.title)}
              subtitle={normalizeAuthorName(book.author?.name, book.language)}
              imageUri={book.cover_url}
              categoryHint="books"
              onPress={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
            />
          ))}
        </HorizontalShelf>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  nativeContainer: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgCanvas,
  },
  nativeContent: {
    padding: 16,
    gap: 24,
    paddingBottom: 140,
  },
});
