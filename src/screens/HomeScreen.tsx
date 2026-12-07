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
  DISTINCT_QUICK_PICK_IMAGES,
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
import { observeShelfImpression } from '../services/telemetryService';
import { getPinnedQuickPickIds } from '../services/phase2Service';
import {
  isExcludedScholar,
  normalizeAuthorName,
  normalizeBookTitle,
  resolveScholarAvatar,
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
  scholarId?: string;
  scholarSlug?: string;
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
    homeRecFeed,
  } = useLawaih();

  const [activePill, setActivePill] = useState<string>('all');
  const [hoveredSeed, setHoveredSeed] = useState<string>('lawaih-home');
  const [isScrolled, setIsScrolled] = useState<boolean>(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Smooth scroll-triggered sticky header background when parent <main> scrolls > 32px
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const scroller = containerRef.current?.closest('main') || null;
    if (!scroller) return;
    const onScroll = () => {
      setIsScrolled(scroller.scrollTop > 32);
    };
    onScroll();
    scroller.addEventListener('scroll', onScroll, { passive: true });
    return () => scroller.removeEventListener('scroll', onScroll);
  }, []);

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

  // Single cross-shelf deduplication pass (renderedTrackIds + renderedTitleKeys)
  // guarantees zero duplicate tracks across Maghrib/Evening, Picked For You,
  // Recently Played, and Trending Bayans & Recitations.
  const { primaryRecShelf, pickedForYouTracks, recentTracks, bayanAndTrending } = useMemo(() => {
    const renderedTrackIds = new Set<string>();
    const renderedTitleKeys = new Set<string>();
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
    // If primary shelf won't be shown, release its claimed IDs
    if (!resolvedPrimary) {
      renderedTrackIds.clear();
      renderedTitleKeys.clear();
    }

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
  ]);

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

  // 10 Dark Editorial Haramain & Scholar Radio Cards (each with 3 distinct circular portraits)
  const radioShelfItems = useMemo<RadioShelfItem[]>(() => {
    const items: RadioShelfItem[] = [];
    const photoReciters = featuredReciters.filter((r) => Boolean(resolveScholarAvatar(r)));

    // Helper: pick 2 distinct peer portraits (different from excludeUri and from each other)
    const pickFlankingPair = (
      seedIdx: number,
      excludeUri?: string | null,
      fallbackLeftHint = 'quran',
      fallbackRightHint = 'bayans'
    ): [RadioCircleItem, RadioCircleItem] => {
      const pool = photoReciters.filter((r) => {
        const av = resolveScholarAvatar(r);
        return Boolean(av) && av !== excludeUri;
      });
      if (pool.length >= 2) {
        const leftRec = pool[(seedIdx * 2) % pool.length];
        let rightIdx = (seedIdx * 2 + 1) % pool.length;
        if (resolveScholarAvatar(pool[rightIdx]) === resolveScholarAvatar(leftRec) && pool.length > 2) {
          rightIdx = (rightIdx + 1) % pool.length;
        }
        const rightRec = pool[rightIdx];
        return [
          { uri: resolveScholarAvatar(leftRec), title: leftRec.name, isPortrait: true },
          { uri: resolveScholarAvatar(rightRec), title: rightRec.name, isPortrait: true },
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
      const canonicalAv = resolveScholarAvatar(rec);
      if (canonicalAv && usedCenterUris.has(canonicalAv)) continue;
      const recTracks = tracksByReciter.get(rec.id) || [];
      if (recTracks.length === 0 && !canonicalAv) continue;
      usedIds.add(rec.id);
      if (canonicalAv) usedCenterUris.add(canonicalAv);

      const isQari =
        recTracks.some((t) => matchesCategoryHint(t, ['quran', 'tilawat', 'surah'])) ||
        /\bqari\b|\bsheikh\b|\balafasy\b|\bminshawi\b|\bhussary\b|\bsudais\b|\bghamdi\b/i.test(rec.name);
      const [leftCircle, rightCircle] = pickFlankingPair(
        scholarCardIdx + allStreams.length + 1,
        canonicalAv,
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
        imageUri: canonicalAv,
        circleItems: [
          {
            uri: canonicalAv,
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
    const featuredScholar =
      featuredReciters.find((r) => Boolean(resolveScholarAvatar(r))) || featuredReciters[0];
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
        imageUri: resolveScholarAvatar(rec),
        categoryHint: rec.slug || 'scholar',
        isScholarTile: true,
        scholarId: rec.id,
        scholarSlug: rec.slug,
        accentSeed: rec.name,
        targetPath: `/scholar/${encodeURIComponent(rec.slug)}`,
        playTracks: (tracksByReciter.get(rec.id) || pickedForYouTracks).slice(0, 20),
      }));

    const pinnedIds = getPinnedQuickPickIds();
    const lamhatPinnedTiles: QuickPickItem[] = pinnedIds
      .map((id) => allTracks.find((t) => t.id === id))
      .filter((t): t is Track => Boolean(t))
      .slice(0, 2)
      .map((track) => ({
        id: `qp-lamhat-pin-${track.id}`,
        title: track.title,
        subtitle: 'Replayed on Lamhat',
        imageUri: track.cover_url || resolveScholarAvatar(track.reciter) || null,
        categoryHint: track.category_slug || 'quran',
        accentSeed: track.title,
        targetPath: `/track/${encodeURIComponent(track.id)}`,
        playTracks: [track, ...allTracks.filter((x) => x.id !== track.id).slice(0, 12)],
      }));

    const firstLive = allStreams[0];
    const firstLiveImg =
      firstLive && /makkah|haram/i.test(firstLive.title)
        ? getCategoryThumbnail('radios')
        : firstLive?.cover_url || getCategoryThumbnail('radios');

    const baseItems: QuickPickItem[] = [
      {
        id: 'qp-liked',
        title: 'Liked Reflections',
        subtitle: `${likedTrackIds.length} saved`,
        accentSeed: 'liked-reflections-teal',
        targetPath: '/library',
        playTracks: likedTracks.length > 0 ? likedTracks : allTracks.slice(0, 12),
        isLikedTile: true,
      },
      ...lamhatPinnedTiles,
      ...chosenScholarTiles,
      firstLive
        ? {
            id: `qp-live-${firstLive.id}`,
            title: firstLive.title,
            imageUri: firstLiveImg,
            categoryHint: 'radios',
            accentSeed: firstLive.title,
            targetPath: '/radios',
            playLive: firstLive,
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
        accentSeed: 'quran-tilawat-teal',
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
            imageUri: resolveScholarAvatar(featuredScholar),
            categoryHint: featuredScholar.slug || 'scholar',
            isScholarTile: true,
            scholarId: featuredScholar.id,
            scholarSlug: featuredScholar.slug,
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

    // Guarantee 100% unique visual across all 8 tiles (zero duplicate photos)
    const usedQuickUris = new Set<string>();
    return baseItems.slice(0, 8).map((item) => {
      if (item.isLikedTile || item.isScholarTile) {
        if (item.imageUri) usedQuickUris.add(item.imageUri.trim().toLowerCase());
        return item;
      }
      const key = (item.imageUri || '').trim().toLowerCase();
      if (!key || usedQuickUris.has(key)) {
        const fresh = DISTINCT_QUICK_PICK_IMAGES.find(
          (candidate) => !usedQuickUris.has(candidate.toLowerCase())
        );
        if (fresh) {
          usedQuickUris.add(fresh.toLowerCase());
          return { ...item, imageUri: fresh };
        }
      } else {
        usedQuickUris.add(key);
      }
      return item;
    });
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
    const minShelfItems = isDesktop ? 5 : 1;

    return (
      <div
        ref={containerRef}
        style={{
          position: 'relative',
          minHeight: '100%',
          backgroundColor: ENCORE.bgBase,
        }}
      >
        {/* Dynamic Top Ambient Wash (300px height, smoothly shifts on 2x4 tile hover) */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 300,
            pointerEvents: 'none',
            background: `linear-gradient(180deg, rgba(${ambientAccent.rgb}, 0.32) 0%, #121212 300px)`,
            transition: 'background 320ms ease',
            zIndex: 0,
          }}
        />

        {/* Single Borderless Spotify Pill Row (Sticky + Scroll-Solid #121212) */}
        {isDesktop ? (
          <div
            className="encore-no-scrollbar"
            style={{
              position: 'sticky',
              top: 0,
              zIndex: Z_INDEX.STICKY_HEADER,
              height: 56,
              padding: '0 24px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              overflowX: 'auto',
              backgroundColor: isScrolled ? 'rgba(18, 18, 18, 0.95)' : 'transparent',
              backdropFilter: isScrolled ? 'blur(12px)' : 'none',
              WebkitBackdropFilter: isScrolled ? 'blur(12px)' : 'none',
              transition: 'background-color 200ms ease',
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
                    backgroundColor: active ? '#FFFFFF' : 'rgba(255, 255, 255, 0.08)',
                    color: active ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                    fontSize: 13,
                    fontWeight: active ? 700 : 500,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    cursor: 'pointer',
                    transition: 'background-color 150ms ease, color 150ms ease',
                  }}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
        ) : null}

        {/* Main Content Stack — 2x4 Quick-Access Shortcut Grid immediately below top pills */}
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            padding: isDesktop ? '12px 24px 48px' : '12px 16px 144px',
            display: 'flex',
            flexDirection: 'column',
            gap: isDesktop ? 32 : 24,
          }}
        >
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
                            background: 'linear-gradient(135deg, #348888 0%, #162424 100%)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          <Ionicons name="heart" size={20} color={LAWAIH_TOKENS.textPrimary} />
                        </div>
                      ) : (
                        <SmartArtwork
                          uri={item.imageUri}
                          seedId={item.scholarId || item.id}
                          title={item.title}
                          subtitle={item.subtitle}
                          categoryHint={item.isScholarTile ? item.scholarSlug || 'scholar' : item.categoryHint}
                          variant={item.isScholarTile ? 'scholar' : 'category'}
                          isPortrait={Boolean(item.isScholarTile)}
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
                          unicodeBidi: 'plaintext',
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
                            backgroundColor: LAWAIH_TOKENS.accentPrimary,
                            border: 'none',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                            boxShadow: '0 8px 18px rgba(0, 0, 0, 0.45)',
                            padding: 0,
                          }}
                        >
                          <Ionicons
                            name={isPlayingThis ? 'pause' : 'play'}
                            size={16}
                            color="#FFFFFF"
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

          {/* Dynamic Temporal / Personalized Shelf (strictly >=5 items on desktop, 1 per scholar/artwork) */}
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

          {/* Personalized "Picked For You" shelf (hidden if < 5 items on desktop) */}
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

          {/* 3. Row 2: Popular Scholars & Qaris (10 CIRCULAR Portraits — Breaks Visual Monotony) */}
          {featuredReciters.length >= minShelfItems ? (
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

          {/* 4. Row 3: Popular Series & Complete Quran (10 Distinct Square Covers) */}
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

          {/* 5. Row 4: 24/7 Haramain & Scholar Radios (10 Colorful Spotify-Style Radio Cards) */}
          {radioShelfItems.length >= minShelfItems ? (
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
          {personalizedBooks.length >= minShelfItems ? (
            <HorizontalShelf
              title="Sunni Kutub · Classical Books"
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
        </div>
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
