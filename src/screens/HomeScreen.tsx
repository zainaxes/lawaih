import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  ENCORE,
  getDominantAccent,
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
import { SmartArtwork } from '../components/SmartArtwork';
import { EncoreCard } from '../components/encore/EncoreCard';
import { HorizontalShelf } from '../components/encore/HorizontalShelf';
import { RadioCircleItem, RadioMixCard } from '../components/encore/RadioMixCard';
import { ReflectionClipsModal } from '../components/encore/ReflectionClipsModal';
import {
  MOOD_CHIPS,
  buildReflectionClips,
  resolveLocalTemporalContext,
} from '../services/recommendationService';
import { observeShelfImpression } from '../services/telemetryService';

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

interface QuickPickItem {
  id: string;
  title: string;
  subtitle?: string;
  imageUri?: string | null;
  categoryHint?: string;
  accentSeed: string;
  targetPath: string;
  playTracks?: Track[];
  playLive?: LiveStream;
  isLikedTile?: boolean;
  isScholarTile?: boolean;
}

interface RadioShelfItem {
  id: string;
  title: string;
  subtitle: string;
  badge: 'RADIO' | 'MIX' | 'LIVE';
  imageUri?: string | null;
  circleItems: [RadioCircleItem, RadioCircleItem, RadioCircleItem];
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
  { key: 'books', label: 'Sunni Kutub', path: '/books' },
] as const;

function matchesCategoryHint(track: Track, keywords: string[]): boolean {
  const slug = (track.category?.slug || '').toLowerCase();
  const name = (track.category?.name || '').toLowerCase();
  const album = (track.album_or_collection || '').toLowerCase();
  return keywords.some((k) => slug.includes(k) || name.includes(k) || album.includes(k));
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onNavigate,
  onOpenMenu,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const isCompactGrid = width < 960;

  const {
    catalog,
    isCatalogLoading,
    playback,
    playTrack,
    playLiveStream,
    togglePlayPause,
    likedTrackIds,
    recentTrackIds,
    onboarding,
    personalizedFeed,
    activeMood,
    setActiveMood,
    homeRecFeed,
    setSleepTimer,
    showToast,
  } = useLawaih();

  const [activePill, setActivePill] = useState<string>('all');
  const [hoveredSeed, setHoveredSeed] = useState<string>('lawaih-home');
  const [clipsModalOpen, setClipsModalOpen] = useState(false);
  const [clipsInitialIdx, setClipsInitialIdx] = useState(0);

  const temporalContext = useMemo(
    () => homeRecFeed?.temporal || resolveLocalTemporalContext(),
    [homeRecFeed?.temporal]
  );

  // Filter out any garbage/test filenames ("n1", "Track 2", "Greentech", <= 3 chars) globally on Home
  const allTracks = useMemo(
    () => (catalog?.tracks || []).filter((t) => !isGarbageTrack(t)),
    [catalog?.tracks]
  );
  const allReciters = useMemo(
    () =>
      (catalog?.reciters || []).filter(
        (r) => r.name && r.name.trim().length > 3 && !/^(greentech|test|unknown|admin|demo)$/i.test(r.name.trim())
      ),
    [catalog?.reciters]
  );
  const allBooks = catalog?.books || [];
  const allStreams = catalog?.liveStreams || [];

  const reflectionClips = useMemo(
    () => buildReflectionClips(allTracks),
    [allTracks]
  );

  const primaryRecShelf = useMemo(
    () => homeRecFeed?.shelves?.[0] || null,
    [homeRecFeed]
  );

  const surahKahfTrack = useMemo(
    () =>
      homeRecFeed?.surahKahfTrack ||
      allTracks.find(
        (t) =>
          t.surah_number === 18 ||
          ((t.category?.slug || '').toLowerCase() === 'quran' && /kahf/i.test(t.title))
      ) ||
      null,
    [homeRecFeed?.surahKahfTrack, allTracks]
  );

  // Prioritize user's chosen onboarding scholars & verified scholars with real portraits
  const featuredReciters = useMemo(() => {
    const chosenSet = new Set(onboarding.scholarIds || []);
    const chosen = allReciters.filter((r) => chosenSet.has(r.id));
    const khr = allReciters.filter(
      (r) => r.slug === 'allama-khadim-hussain-rizvi' && !chosenSet.has(r.id)
    );
    const withPhoto = allReciters.filter(
      (r) =>
        Boolean(r.avatar_url) &&
        !chosenSet.has(r.id) &&
        r.slug !== 'allama-khadim-hussain-rizvi'
    );
    const withoutPhoto = allReciters.filter(
      (r) => !r.avatar_url && !chosenSet.has(r.id)
    );
    return [...chosen, ...khr, ...withPhoto, ...withoutPhoto];
  }, [allReciters, onboarding.scholarIds]);

  // "Picked For You" shelf powered by /api/feed/personalized + local chosen scholar tracks
  const pickedForYouTracks = useMemo<Track[]>(() => {
    const chosenScholars = new Set(onboarding.scholarIds || []);
    const chosenLangs = new Set((onboarding.languages || []).map((l) => l.toLowerCase()));
    if (
      chosenScholars.size === 0 &&
      chosenLangs.size === 0 &&
      !(personalizedFeed?.pickedForYouTracks?.length)
    ) {
      return [];
    }
    const apiTracks = (personalizedFeed?.pickedForYouTracks || []).filter(
      (t) => !isGarbageTrack(t)
    );
    const localMatched = allTracks.filter((t) => {
      if (chosenScholars.has(t.reciter_id)) return true;
      if (chosenLangs.size > 0 && Array.isArray(t.genre_tags)) {
        return t.genre_tags.some((g) => chosenLangs.has(g.toLowerCase()));
      }
      return false;
    });
    const combined: Track[] = [];
    const seen = new Set<string>();
    for (const t of [...apiTracks, ...localMatched]) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      combined.push(t);
    }
    return selectDiverseByScholar(
      combined,
      (t) => t.reciter_id || t.reciter?.slug || t.id,
      (t) => Boolean(t.cover_url || t.reciter?.avatar_url),
      10
    );
  }, [allTracks, onboarding.scholarIds, onboarding.languages, personalizedFeed]);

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

  const ambientAccent = useMemo(
    () => getDominantAccent(hoveredSeed),
    [hoveredSeed]
  );

  const likedTracks = useMemo(() => {
    const map = new Map(allTracks.map((t) => [t.id, t]));
    return likedTrackIds
      .map((id) => map.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [allTracks, likedTrackIds]);

  // Deduplicated, garbage-filtered Recently Played (max 1 per scholar; hidden if < 5 items)
  const recentTracks = useMemo(() => {
    const map = new Map(allTracks.map((t) => [t.id, t]));
    const raw = recentTrackIds
      .map((id) => map.get(id))
      .filter((t): t is Track => Boolean(t));
    return selectDiverseByScholar(
      raw,
      (t) => t.reciter_id || t.reciter?.slug || t.id,
      (t) => Boolean(t.cover_url || t.reciter?.avatar_url),
      10
    );
  }, [allTracks, recentTrackIds]);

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

  // Strict category isolation + 1-per-scholar diversity interleaver (NEVER duplicates Picked For You)
  const bayanAndTrending = useMemo(() => {
    const pickedIds = new Set(pickedForYouTracks.map((t) => t.id));
    const bayans = allTracks.filter(
      (t) =>
        !pickedIds.has(t.id) &&
        matchesCategoryHint(t, ['bayan', 'lecture', 'khutbah', 'sermon', 'fiqah']) &&
        !matchesCategoryHint(t, ['quran', 'tilawat', 'surah', 'naat', 'nasheed', 'kalam', 'tafsir', 'tadabbur']) &&
        !/\b(surah|tilawat|naat|kalam|sabz\s*gumbad|tadabbur|tafsir)\b/i.test(t.title || '')
    );
    const diverseBayans = selectDiverseByScholar(
      bayans,
      (t) => t.reciter_id || t.reciter?.slug || t.id,
      (t) => Boolean(t.cover_url || t.reciter?.avatar_url),
      10
    );
    if (diverseBayans.length < 10) {
      const usedScholars = new Set(
        diverseBayans.map((t) => t.reciter_id || t.reciter?.slug || t.id)
      );
      const extras = selectDiverseByScholar(
        allTracks.filter(
          (t) =>
            !pickedIds.has(t.id) &&
            !usedScholars.has(t.reciter_id || t.reciter?.slug || t.id)
        ),
        (t) => t.reciter_id || t.reciter?.slug || t.id,
        (t) => Boolean(t.cover_url || t.reciter?.avatar_url),
        10 - diverseBayans.length
      );
      return [...diverseBayans, ...extras];
    }
    return diverseBayans;
  }, [allTracks, pickedForYouTracks]);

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

  // 10 Colorful Spotify-Style Haramain & Scholar Radio Cards (each with 3 distinct circular portraits)
  const radioShelfItems = useMemo<RadioShelfItem[]>(() => {
    const items: RadioShelfItem[] = [];
    const photoReciters = featuredReciters.filter((r) => Boolean(r.avatar_url));

    // Helper: pick 2 distinct peer portraits (different from excludeUri and from each other)
    const pickFlankingPair = (
      seedIdx: number,
      excludeUri?: string | null,
      fallbackLeftHint = 'quran',
      fallbackRightHint = 'bayans'
    ): [RadioCircleItem, RadioCircleItem] => {
      const pool = photoReciters.filter(
        (r) => r.avatar_url && r.avatar_url !== excludeUri
      );
      if (pool.length >= 2) {
        const leftRec = pool[(seedIdx * 2) % pool.length];
        let rightIdx = (seedIdx * 2 + 1) % pool.length;
        if (pool[rightIdx].avatar_url === leftRec.avatar_url && pool.length > 2) {
          rightIdx = (rightIdx + 1) % pool.length;
        }
        const rightRec = pool[rightIdx];
        return [
          { uri: leftRec.avatar_url, title: leftRec.name, isPortrait: true },
          { uri: rightRec.avatar_url, title: rightRec.name, isPortrait: true },
        ];
      }
      return [
        {
          uri: getCategoryThumbnail(fallbackLeftHint),
          title: fallbackLeftHint,
          categoryHint: fallbackLeftHint,
          isPortrait: false,
        },
        {
          uri: getCategoryThumbnail(fallbackRightHint),
          title: fallbackRightHint,
          categoryHint: fallbackRightHint,
          isPortrait: false,
        },
      ];
    };

    // First include all live 24/7 Haramain & Islamic Radio streams
    allStreams.forEach((stream, idx) => {
      const lower = `${stream.title} ${stream.subtitle || ''}`.toLowerCase();
      const hint = lower.includes('madinah') || lower.includes('nabawi')
        ? 'naats'
        : lower.includes('quran')
        ? 'quran'
        : 'radios';
      const centerUri = stream.cover_url || getCategoryThumbnail(hint, stream.title);
      const leftHint = hint === 'naats' ? 'haramain-hajj' : 'madinah-courtyard';
      const rightHint = hint === 'quran' ? 'azan-minaret' : 'quran';
      const leftCircle: RadioCircleItem = {
        uri: getCategoryThumbnail(leftHint),
        title: leftHint,
        categoryHint: leftHint,
        isPortrait: false,
      };
      const rightCircle: RadioCircleItem = {
        uri: getCategoryThumbnail(rightHint),
        title: rightHint,
        categoryHint: rightHint,
        isPortrait: false,
      };
      items.push({
        id: `radio-live-${stream.id}`,
        title: stream.title,
        subtitle: stream.subtitle || '24/7 Live Broadcast',
        badge: 'LIVE',
        imageUri: centerUri,
        circleItems: [
          { uri: centerUri, title: stream.title, categoryHint: hint, isPortrait: false },
          leftCircle,
          rightCircle,
        ],
        categoryHint: hint,
        isLive: true,
        liveStream: stream,
        targetPath: '/radios',
      });
    });

    // Fill to 10 vibrant cards with distinct Scholar Radio Mixes (3 distinct circular portraits each)
    const usedIds = new Set<string>();
    const usedCenterUris = new Set<string>();
    let scholarCardIdx = 0;

    for (const rec of featuredReciters) {
      if (items.length >= 10) break;
      if (usedIds.has(rec.id)) continue;
      if (rec.avatar_url && usedCenterUris.has(rec.avatar_url)) continue;
      const recTracks = tracksByReciter.get(rec.id) || [];
      if (recTracks.length === 0 && !rec.avatar_url) continue;
      usedIds.add(rec.id);
      if (rec.avatar_url) usedCenterUris.add(rec.avatar_url);

      const isQari =
        recTracks.some((t) => matchesCategoryHint(t, ['quran', 'tilawat', 'surah'])) ||
        /\bqari\b|\bsheikh\b|\balafasy\b|\bminshawi\b|\bhussary\b|\bsudais\b|\bghamdi\b/i.test(rec.name);
      const [leftCircle, rightCircle] = pickFlankingPair(
        scholarCardIdx + allStreams.length + 1,
        rec.avatar_url,
        isQari ? 'quran' : 'bayans',
        isQari ? 'radios' : 'naats'
      );
      const peerNames = [leftCircle.title, rightCircle.title]
        .filter((n): n is string => Boolean(n) && n !== rec.name)
        .slice(0, 2);

      items.push({
        id: `radio-scholar-${rec.id}`,
        title: `${rec.name} Radio`,
        subtitle:
          peerNames.length >= 2
            ? `With ${peerNames[0]}, ${peerNames[1]} and more`
            : isQari
            ? `With ${rec.name} & renowned Sunni Qaris`
            : `With ${rec.name} & Ahl-us-Sunnah scholars`,
        badge: items.length % 2 === 0 ? 'RADIO' : 'MIX',
        imageUri: rec.avatar_url,
        circleItems: [
          {
            uri: rec.avatar_url,
            title: rec.name,
            categoryHint: isQari ? 'quran' : 'bayans',
            isPortrait: true,
          },
          leftCircle,
          rightCircle,
        ],
        categoryHint: isQari ? 'quran' : 'bayans',
        isLive: false,
        reciter: rec,
        tracks: recTracks.length > 0 ? recTracks : bayanAndTrending,
        targetPath: `/scholar/${encodeURIComponent(rec.slug)}`,
      });
      scholarCardIdx += 1;
    }

    return items.slice(0, 10);
  }, [allStreams, featuredReciters, tracksByReciter, bayanAndTrending]);

  // 8 Rich Quick-Pick Tiles (4x2 desktop, 2x4 < 960px — ZERO 2-letter monogram boxes!)
  const quickPicks = useMemo<QuickPickItem[]>(() => {
    const quranTracks = allTracks.filter((t) =>
      matchesCategoryHint(t, ['quran', 'tilawat', 'surah'])
    );
    const bayanTracks = allTracks.filter((t) =>
      matchesCategoryHint(t, ['bayan', 'lecture', 'dars'])
    );
    const naatTracks = allTracks.filter((t) =>
      matchesCategoryHint(t, ['naat', 'nasheed', 'hamd', 'manqabat'])
    );
    const azkarTracks = allTracks.filter((t) =>
      matchesCategoryHint(t, ['azkar', 'dua', 'ramzan', 'manajaat'])
    );
    const featuredScholar = featuredReciters.find((r) => Boolean(r.avatar_url)) || featuredReciters[0];
    const featuredScholarTracks = featuredScholar
      ? tracksByReciter.get(featuredScholar.id) || []
      : [];

    const chosenScholarSet = new Set(onboarding.scholarIds || []);
    const chosenScholarTiles: QuickPickItem[] = featuredReciters
      .filter((r) => chosenScholarSet.has(r.id))
      .slice(0, 3)
      .map((rec) => ({
        id: `qp-picked-${rec.id}`,
        title: rec.name,
        imageUri: rec.avatar_url || null,
        categoryHint: 'scholar',
        isScholarTile: true,
        accentSeed: rec.name,
        targetPath: `/scholar/${encodeURIComponent(rec.slug)}`,
        playTracks: (tracksByReciter.get(rec.id) || pickedForYouTracks).slice(0, 20),
      }));

    const baseItems: QuickPickItem[] = [
      {
        id: 'qp-liked',
        title: 'Liked Reflections',
        subtitle: `${likedTrackIds.length} saved`,
        accentSeed: 'liked-reflections-emerald',
        targetPath: '/library',
        playTracks: likedTracks.length > 0 ? likedTracks : allTracks.slice(0, 12),
        isLikedTile: true,
      },
      ...chosenScholarTiles,
      allStreams[0]
        ? {
            id: `qp-live-${allStreams[0].id}`,
            title: allStreams[0].title,
            imageUri: allStreams[0].cover_url || getCategoryThumbnail('radios'),
            categoryHint: 'radios',
            accentSeed: allStreams[0].title,
            targetPath: '/radios',
            playLive: allStreams[0],
          }
        : {
            id: 'qp-radios',
            title: 'Live Haramain Radio',
            imageUri: getCategoryThumbnail('radios'),
            categoryHint: 'radios',
            accentSeed: 'haramain-live-radio',
            targetPath: '/radios',
          },
      {
        id: 'qp-quran',
        title: 'Quran Tilawat',
        imageUri: getCategoryThumbnail('quran'),
        categoryHint: 'quran',
        accentSeed: 'quran-tilawat-emerald',
        targetPath: '/quran',
        playTracks: quranTracks.slice(0, 20),
      },
      {
        id: 'qp-bayans',
        title: 'Bayans & Lectures',
        imageUri: getCategoryThumbnail('bayans'),
        categoryHint: 'bayans',
        accentSeed: 'bayans-lectures-walnut',
        targetPath: '/bayans',
        playTracks: bayanTracks.slice(0, 20),
      },
      {
        id: 'qp-naats',
        title: 'Naat Sharif',
        imageUri: getCategoryThumbnail('naats'),
        categoryHint: 'naats',
        accentSeed: 'naat-sharif-madinah',
        targetPath: '/naats',
        playTracks: naatTracks.slice(0, 20),
      },
      {
        id: 'qp-books',
        title: 'Sunni Kutub',
        imageUri: getCategoryThumbnail('books'),
        categoryHint: 'books',
        accentSeed: 'sunni-kutub-library',
        targetPath: '/books',
      },
      {
        id: 'qp-azkar',
        title: 'Dua & Azkar',
        imageUri: getCategoryThumbnail('azkar'),
        categoryHint: 'azkar',
        accentSeed: 'dua-azkar-lantern',
        targetPath: '/azkar',
        playTracks: azkarTracks.length > 0 ? azkarTracks.slice(0, 20) : quranTracks.slice(0, 10),
      },
      featuredScholar
        ? {
            id: `qp-scholar-${featuredScholar.id}`,
            title: featuredScholar.name,
            imageUri: featuredScholar.avatar_url || null,
            categoryHint: 'scholar',
            isScholarTile: true,
            accentSeed: featuredScholar.name,
            targetPath: `/scholar/${encodeURIComponent(featuredScholar.slug)}`,
            playTracks: featuredScholarTracks.slice(0, 20),
          }
        : {
            id: 'qp-tafsir',
            title: 'Tafsir & Dars',
            imageUri: getCategoryThumbnail('tafsir-dars'),
            categoryHint: 'tafsir-dars',
            accentSeed: 'tafsir-dars-gold',
            targetPath: '/tafsir-dars',
            playTracks: bayanTracks.slice(0, 20),
          },
    ];

    return baseItems.slice(0, 8);
  }, [
    allTracks,
    allStreams,
    featuredReciters,
    tracksByReciter,
    likedTrackIds.length,
    likedTracks,
    onboarding.scholarIds,
    pickedForYouTracks,
  ]);

  const handleTrackPlay = (track: Track, queue: Track[]) => {
    if (playback.currentTrack?.id === track.id) {
      togglePlayPause();
    } else {
      playTrack(track, queue);
    }
  };

  const handleQuickPickPlay = (item: QuickPickItem) => {
    if (item.playLive) {
      playLiveStream(item.playLive);
      return;
    }
    if (item.playTracks && item.playTracks.length > 0) {
      const first = item.playTracks[0];
      if (playback.currentTrack?.id === first.id) {
        togglePlayPause();
      } else {
        playTrack(first, item.playTracks);
      }
    } else {
      onNavigate(item.targetPath);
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
    return (
      <div
        style={{
          position: 'relative',
          minHeight: '100%',
          backgroundColor: ENCORE.bgBase,
        }}
      >
        {/* Dynamic Top Ambient Wash (240px height, shifts on Quick-Pick hover) */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 240,
            pointerEvents: 'none',
            background: `linear-gradient(180deg, rgba(${ambientAccent.rgb}, 0.28) 0%, #121212 100%)`,
            transition: 'background 320ms ease',
            zIndex: 0,
          }}
        />

        {/* Desktop Calm 5-Pill Top Bar (56px) */}
        {isDesktop ? (
          <div
            className="encore-no-scrollbar"
            style={{
              position: 'sticky',
              top: 0,
              zIndex: 20,
              height: 56,
              padding: '0 24px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              overflowX: 'auto',
              backgroundColor: 'rgba(18, 18, 18, 0.85)',
              backdropFilter: 'blur(8px)',
            }}
          >
            {PRIMARY_CHIPS.map((chip) => {
              const active = activePill === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => {
                    setActivePill(chip.key);
                    if (chip.key !== 'all') {
                      onNavigate(chip.path);
                    }
                  }}
                  style={{
                    height: 32,
                    padding: '0 14px',
                    borderRadius: ENCORE.radiusPill,
                    border: 'none',
                    backgroundColor: active ? ENCORE.textPrimary : ENCORE.bgChip,
                    color: active ? ENCORE.bgBlack : ENCORE.textPrimary,
                    fontSize: 13,
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    cursor: 'pointer',
                    transition: 'background-color 150ms ease',
                  }}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Main Content Stack (Spotify Alternating Visual Rhythm) */}
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            padding: isDesktop ? '14px 24px 48px' : '12px 16px 144px',
            display: 'flex',
            flexDirection: 'column',
            gap: isDesktop ? 32 : 24,
          }}
        >
          {/* 0. Islamic Temporal Greeting Banner + Instant Mood Pivot Chips */}
          <section
            aria-label="Spiritual context and mood selector"
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
                padding: isDesktop ? '14px 18px' : '12px 14px',
                borderRadius: 10,
                background:
                  temporalContext.bucket === 'friday_jummah'
                    ? 'linear-gradient(135deg, rgba(20, 92, 58, 0.42) 0%, rgba(24, 24, 24, 0.92) 72%)'
                    : temporalContext.bucket === 'night_tahajjud'
                    ? 'linear-gradient(135deg, rgba(28, 42, 74, 0.45) 0%, rgba(24, 24, 24, 0.92) 72%)'
                    : 'rgba(255, 255, 255, 0.045)',
                border: '1px solid rgba(255, 255, 255, 0.08)',
              }}
            >
              <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 200, flex: 1 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                  <span
                    style={{
                      fontSize: isDesktop ? 22 : 18,
                      fontWeight: 800,
                      letterSpacing: '-0.02em',
                      color: ENCORE.textPrimary,
                    }}
                  >
                    {temporalContext.greeting}
                  </span>
                  <span
                    dir="rtl"
                    style={{
                      fontFamily: "'Noto Naskh Arabic', serif",
                      fontSize: isDesktop ? 16 : 14,
                      color: ENCORE.accentGreen,
                      fontWeight: 600,
                    }}
                  >
                    {temporalContext.arabicGreeting}
                  </span>
                </div>
                <span style={{ fontSize: 13, color: ENCORE.textSecondary, lineHeight: 1.4 }}>
                  {temporalContext.subtitle}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                {surahKahfTrack &&
                (temporalContext.isFriday || temporalContext.promptAction === 'surah_kahf') ? (
                  <button
                    type="button"
                    onClick={() => {
                      playTrack(surahKahfTrack, [surahKahfTrack]);
                      onNavigate(`/track/${encodeURIComponent(surahKahfTrack.id)}`);
                    }}
                    style={{
                      height: 36,
                      padding: '0 14px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: ENCORE.accentGreen,
                      color: '#000000',
                      fontSize: 12.5,
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons name="book-outline" size={14} color="#000000" />
                    <span>Play Surah Al-Kahf + Mushaf</span>
                  </button>
                ) : null}

                {temporalContext.bucket === 'night_tahajjud' || activeMood === 'sleep' ? (
                  <button
                    type="button"
                    onClick={() => {
                      setSleepTimer(30);
                      showToast('Sleep timer set for 30 minutes');
                    }}
                    style={{
                      height: 36,
                      padding: '0 14px',
                      borderRadius: 9999,
                      border: '1px solid rgba(255,255,255,0.18)',
                      backgroundColor: 'rgba(255,255,255,0.08)',
                      color: '#FFFFFF',
                      fontSize: 12.5,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons name="moon-outline" size={14} color={ENCORE.accentGreen} />
                    <span>30m Sleep Timer</span>
                  </button>
                ) : null}

                {reflectionClips.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => {
                      setClipsInitialIdx(0);
                      setClipsModalOpen(true);
                    }}
                    style={{
                      height: 36,
                      padding: '0 14px',
                      borderRadius: 9999,
                      border: '1px solid rgba(30, 215, 96, 0.35)',
                      backgroundColor: 'rgba(30, 215, 96, 0.12)',
                      color: ENCORE.accentGreen,
                      fontSize: 12.5,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons name="flash-outline" size={14} color={ENCORE.accentGreen} />
                    <span>30s Reflection Clips</span>
                  </button>
                ) : null}
              </div>
            </div>

            {/* Instant Mood Chips — immediately pivot session_vector without leaving Home */}
            <div
              className="encore-no-scrollbar"
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                overflowX: 'auto',
                paddingBottom: 2,
              }}
            >
              {MOOD_CHIPS.map((chip) => {
                const isSelected = activeMood === chip.id;
                return (
                  <button
                    key={chip.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => setActiveMood(chip.id)}
                    style={{
                      height: 32,
                      padding: '0 13px',
                      borderRadius: ENCORE.radiusPill,
                      border: isSelected
                        ? `1px solid ${ENCORE.accentGreen}`
                        : '1px solid rgba(255,255,255,0.1)',
                      backgroundColor: isSelected
                        ? 'rgba(30, 215, 96, 0.18)'
                        : ENCORE.bgCardSolid,
                      color: isSelected ? ENCORE.accentGreen : ENCORE.textSecondary,
                      fontSize: 12.5,
                      fontWeight: isSelected ? 700 : 600,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      whiteSpace: 'nowrap',
                      flexShrink: 0,
                      cursor: 'pointer',
                      transition: 'all 150ms ease',
                    }}
                  >
                    <Ionicons
                      name={chip.icon as any}
                      size={13}
                      color={isSelected ? ENCORE.accentGreen : ENCORE.textSecondary}
                    />
                    <span>{chip.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 1. Quick-Pick Grid (8 Compact 52px Tiles, Hover-Only Play Buttons) */}
          {isCatalogLoading && allTracks.length === 0 ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isCompactGrid
                  ? 'repeat(2, minmax(0, 1fr))'
                  : 'repeat(4, minmax(0, 1fr))',
                gap: isDesktop ? 10 : 8,
              }}
            >
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="encore-skeleton"
                  style={{ height: 52, borderRadius: 4 }}
                />
              ))}
            </div>
          ) : (
            <section aria-label="Quick picks">
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isCompactGrid
                    ? 'repeat(2, minmax(0, 1fr))'
                    : 'repeat(4, minmax(0, 1fr))',
                  gap: isDesktop ? 10 : 8,
                }}
              >
                {quickPicks.map((item) => {
                  const firstId = item.playLive
                    ? `live-${item.playLive.id}`
                    : item.playTracks?.[0]?.id;
                  const isPlayingThis =
                    Boolean(firstId) &&
                    playback.currentTrack?.id === firstId &&
                    playback.isPlaying;
                  const tileHeight = 52;

                  return (
                    <div
                      key={item.id}
                      role="button"
                      tabIndex={0}
                      className="encore-quick-tile"
                      onMouseEnter={() => setHoveredSeed(item.accentSeed)}
                      onFocus={() => setHoveredSeed(item.accentSeed)}
                      onClick={() => onNavigate(item.targetPath)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onNavigate(item.targetPath);
                        }
                      }}
                      style={{
                        height: tileHeight,
                        borderRadius: 4,
                        backgroundColor: 'rgba(255, 255, 255, 0.07)',
                        display: 'flex',
                        alignItems: 'center',
                        overflow: 'hidden',
                        cursor: 'pointer',
                        position: 'relative',
                        paddingRight: isDesktop ? 48 : 10,
                        transition: 'background-color 180ms ease',
                      }}
                    >
                      {item.isLikedTile ? (
                        <div
                          style={{
                            width: tileHeight,
                            height: tileHeight,
                            flexShrink: 0,
                            background: 'linear-gradient(135deg, #1E5A3E 0%, #0D291C 100%)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Ionicons name="heart" size={20} color="#FFFFFF" />
                        </div>
                      ) : (
                        <SmartArtwork
                          uri={item.imageUri}
                          title={item.title}
                          subtitle={item.subtitle}
                          categoryHint={item.categoryHint}
                          variant="category"
                          size={tileHeight}
                          borderRadius={0}
                        />
                      )}

                      <div
                        dir="auto"
                        style={{
                          flex: 1,
                          minWidth: 0,
                          paddingLeft: 12,
                          color: ENCORE.textPrimary,
                          fontSize: isDesktop ? 13.5 : 12.5,
                          fontWeight: 700,
                          lineHeight: isRtlText(item.title) ? 1.45 : 1.25,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                        }}
                      >
                        {item.title}
                      </div>

                      {isDesktop && (item.playLive || (item.playTracks && item.playTracks.length > 0)) ? (
                        <button
                          type="button"
                          aria-label={isPlayingThis ? `Pause ${item.title}` : `Play ${item.title}`}
                          className={`encore-quick-fab${isPlayingThis ? ' is-playing' : ''}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            handleQuickPickPlay(item);
                          }}
                          style={{
                            position: 'absolute',
                            right: 8,
                            width: 36,
                            height: 36,
                            borderRadius: '50%',
                            backgroundColor: ENCORE.accentGreen,
                            border: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            boxShadow: '0 6px 14px rgba(0, 0, 0, 0.35)',
                            padding: 0,
                          }}
                        >
                          <Ionicons
                            name={isPlayingThis ? 'pause' : 'play'}
                            size={16}
                            color="#000000"
                            style={isPlayingThis ? undefined : { marginLeft: 2 }}
                          />
                        </button>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Dynamic Temporal / Mood-Pivoted Shelf (with Impression Fatigue tracking) */}
          {primaryRecShelf && primaryRecShelf.tracks.length > 0 ? (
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

          {/* Reflection Clips Shelf — Cross-Surface 30s Discovery Flywheel */}
          {reflectionClips.length > 0 ? (
            <HorizontalShelf
              title="Reflection Clips · 30s Highlights"
              onShowAll={() => {
                setClipsInitialIdx(0);
                setClipsModalOpen(true);
              }}
            >
              {reflectionClips.slice(0, 10).map((clip, idx) => (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => {
                    setClipsInitialIdx(idx);
                    setClipsModalOpen(true);
                  }}
                  style={{
                    width: isDesktop ? 168 : 144,
                    flexShrink: 0,
                    padding: 10,
                    borderRadius: 8,
                    border: '1px solid rgba(255,255,255,0.06)',
                    backgroundColor: ENCORE.bgCardSolid,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                    cursor: 'pointer',
                    textAlign: 'left',
                    transition: 'background-color 150ms ease',
                  }}
                >
                  <div style={{ position: 'relative', borderRadius: 6, overflow: 'hidden' }}>
                    <SmartArtwork
                      uri={clip.track.cover_url || clip.track.reciter?.avatar_url}
                      title={clip.track.title}
                      categoryHint={clip.track.category?.slug || 'quran'}
                      size={isDesktop ? 148 : 124}
                      borderRadius={6}
                    />
                    <span
                      style={{
                        position: 'absolute',
                        top: 6,
                        left: 6,
                        fontSize: 10,
                        fontWeight: 800,
                        color: '#000000',
                        backgroundColor: ENCORE.accentGreen,
                        padding: '2px 7px',
                        borderRadius: 9999,
                      }}
                    >
                      30s
                    </span>
                  </div>
                  <div
                    dir="auto"
                    style={{
                      fontSize: 13,
                      fontWeight: 700,
                      color: ENCORE.textPrimary,
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      lineHeight: 1.3,
                    }}
                  >
                    {clip.track.title}
                  </div>
                  <div
                    style={{
                      fontSize: 11.5,
                      color: ENCORE.textSecondary,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {clip.track.reciter?.name || clip.categoryLabel}
                  </div>
                </button>
              ))}
            </HorizontalShelf>
          ) : null}

          {/* Personalized "Picked For You" shelf (populated immediately from onboarding picks) */}
          {pickedForYouTracks.length > 0 ? (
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

          {/* Optional Recently Played — ONLY shown when >= 5 clean items so Home never has empty black space */}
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

          {/* 2. Row 1: Trending Bayans & Recitations (10 Distinct Square Covers, Max 1 Per Scholar) */}
          {bayanAndTrending.length > 0 ? (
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

          {/* 3. Row 2: Popular Scholars & Qaris (10 CIRCULAR Portraits — Breaks Visual Monotony) */}
          {featuredReciters.length > 0 ? (
            <HorizontalShelf
              title="Popular Scholars & Qaris"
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
                    shape="circle"
                    title={reciter.name}
                    subtitle="Scholar"
                    imageUri={reciter.avatar_url}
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

          {/* 4. Row 3: Popular Series & Complete Quran (10 Distinct Square Covers) */}
          {quranAndSeries.length > 0 ? (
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

          {/* 5. Row 4: 24/7 Haramain & Scholar Radios (10 Colorful Spotify-Style Radio Cards) */}
          {radioShelfItems.length > 0 ? (
            <HorizontalShelf
              title="24/7 Haramain & Scholar Radios"
              onShowAll={() => onNavigate('/radios')}
            >
              {radioShelfItems.map((item, idx) => {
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
                    colorIndex={idx}
                    imageUri={item.imageUri}
                    circleItems={item.circleItems}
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

          {/* 6. Row 5: Sunni Kutub · Classical Books (2:3 Portrait Covers) */}
          {personalizedBooks.length > 0 ? (
            <HorizontalShelf
              title="Sunni Kutub · Classical Books"
              onShowAll={() => onNavigate('/books')}
            >
              {personalizedBooks.slice(0, 16).map((book) => (
                <EncoreCard
                  key={book.id}
                  seedId={book.id}
                  variant="book"
                  shape="portrait"
                  title={book.title}
                  subtitle={`${book.author?.name || 'Sunni Scholar'} · ${book.language}`}
                  subject={book.category}
                  imageUri={book.cover_url}
                  categoryHint="books"
                  compact={!isDesktop}
                  onPress={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
                />
              ))}
            </HorizontalShelf>
          ) : null}
        </div>

        <ReflectionClipsModal
          visible={clipsModalOpen}
          clips={reflectionClips}
          initialIndex={clipsInitialIdx}
          onClose={() => setClipsModalOpen(false)}
          onNavigate={onNavigate}
        />
      </div>
    );
  }

  // Native fallback
  return (
    <ScrollView
      style={styles.nativeContainer}
      contentContainerStyle={styles.nativeContent}
    >
      <View style={styles.nativeQuickGrid}>
        {quickPicks.slice(0, 6).map((item) => (
          <TouchableOpacity
            key={item.id}
            style={styles.nativeQuickTile}
            onPress={() => onNavigate(item.targetPath)}
          >
            <SmartArtwork
              uri={item.imageUri}
              title={item.title}
              categoryHint={item.categoryHint}
              size={52}
              borderRadius={0}
            />
            <Text style={styles.nativeQuickTitle} numberOfLines={2}>
              {item.title}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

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
              title={book.title}
              subtitle={book.author?.name || book.language}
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
    backgroundColor: ENCORE.bgBase,
  },
  nativeContent: {
    padding: 16,
    gap: 24,
    paddingBottom: 140,
  },
  nativeQuickGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  nativeQuickTile: {
    width: '48.5%',
    height: 52,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.08)',
    flexDirection: 'row',
    alignItems: 'center',
    overflow: 'hidden',
    paddingRight: 8,
  },
  nativeQuickTitle: {
    flex: 1,
    marginLeft: 8,
    color: ENCORE.textPrimary,
    fontSize: 12.5,
    fontWeight: '700',
  },
});
