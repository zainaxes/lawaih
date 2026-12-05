import React, { useMemo, useState } from 'react';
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
import { useLawaih } from '../context/LawaihContext';
import { Category, LiveStream, Track } from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { EncoreCard } from '../components/encore/EncoreCard';
import { HorizontalShelf } from '../components/encore/HorizontalShelf';

interface HomeScreenProps {
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

interface QuickPickItem {
  id: string;
  title: string;
  subtitle?: string;
  imageUri?: string | null;
  accentSeed: string;
  targetPath: string;
  playTracks?: Track[];
  playLive?: LiveStream;
  isLikedTile?: boolean;
}

const PRIMARY_CHIPS = [
  { key: 'all', label: 'All', path: '/' },
  { key: 'quran', label: 'Quran', path: '/quran' },
  { key: 'bayans', label: 'Bayans', path: '/bayans' },
  { key: 'naats', label: 'Naat & Nasheed', path: '/naats' },
  { key: 'books', label: 'Sunni Kutub', path: '/books' },
  { key: 'azkar', label: 'Azkar', path: '/azkar' },
  { key: 'radios', label: 'Live Radios', path: '/radios' },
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
  } = useLawaih();

  const [activePill, setActivePill] = useState<string>('all');
  const [hoveredSeed, setHoveredSeed] = useState<string>('lawaih-home');

  const allTracks = catalog?.tracks || [];
  const allReciters = catalog?.reciters || [];
  const featuredReciters = useMemo(() => {
    const khr = allReciters.filter((r) => r.slug === 'allama-khadim-hussain-rizvi');
    const withPhoto = allReciters.filter(
      (r) => Boolean(r.avatar_url) && r.slug !== 'allama-khadim-hussain-rizvi'
    );
    const withoutPhoto = allReciters.filter((r) => !r.avatar_url);
    return [...khr, ...withPhoto, ...withoutPhoto];
  }, [allReciters]);
  const allBooks = catalog?.books || [];
  const allStreams = catalog?.liveStreams || [];
  const allCategories = catalog?.categories || [];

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

  const recentTracks = useMemo(() => {
    const map = new Map(allTracks.map((t) => [t.id, t]));
    return recentTrackIds
      .map((id) => map.get(id))
      .filter((t): t is Track => Boolean(t));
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

  // Strict canonical category isolation for home shelves (never leak Quran into Bayans or vice versa)
  const bayanAndTrending = useMemo(() => {
    const bayans = allTracks.filter(
      (t) =>
        matchesCategoryHint(t, ['bayan', 'lecture', 'dars', 'khutbah', 'sermon']) &&
        !matchesCategoryHint(t, ['quran', 'tilawat', 'surah'])
    );
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const t of bayans) {
      if (seen.has(t.id)) continue;
      seen.add(t.id);
      out.push(t);
      if (out.length >= 16) break;
    }
    return out;
  }, [allTracks]);

  const quranAndSeries = useMemo(() => {
    const map = new Map<string, { title: string; slug: string; tracks: Track[]; cover?: string | null; subtitle: string }>();
    const quranOnly = allTracks.filter(
      (t) =>
        matchesCategoryHint(t, ['quran', 'tilawat', 'surah']) &&
        !matchesCategoryHint(t, ['bayan', 'lecture', 'naat', 'nasheed'])
    );
    for (const t of quranOnly) {
      const col = (t.album_or_collection || t.category?.name || 'Complete Quran').trim();
      const slug = slugifyLabel(col) || t.id;
      if (!map.has(slug)) {
        map.set(slug, {
          title: col,
          slug,
          tracks: [t],
          cover: t.cover_url || t.reciter?.avatar_url,
          subtitle: t.reciter?.name || t.category?.name || 'Quran Tilawat',
        });
      } else {
        map.get(slug)!.tracks.push(t);
      }
      if (map.size >= 14) break;
    }
    return Array.from(map.values());
  }, [allTracks]);

  const chartTracks = useMemo(() => {
    const naatAndAzkar = allTracks.filter(
      (t) =>
        matchesCategoryHint(t, ['naat', 'nasheed', 'hamd', 'manqabat', 'dua', 'azkar']) &&
        !matchesCategoryHint(t, ['quran', 'tilawat', 'bayan', 'lecture'])
    );
    return naatAndAzkar.slice(0, 14);
  }, [allTracks]);

  // 8 Quick-Pick Tiles (4x2 desktop, 2x4 < 960px)
  const quickPicks = useMemo<QuickPickItem[]>(() => {
    const items: QuickPickItem[] = [
      {
        id: 'qp-liked',
        title: 'Liked Reflections',
        subtitle: `${likedTrackIds.length} saved`,
        accentSeed: 'liked-reflections-emerald',
        targetPath: '/library',
        playTracks: likedTracks.length > 0 ? likedTracks : allTracks.slice(0, 10),
        isLikedTile: true,
      },
    ];

    if (allStreams[0]) {
      items.push({
        id: `qp-live-${allStreams[0].id}`,
        title: allStreams[0].title,
        imageUri: allStreams[0].cover_url,
        accentSeed: allStreams[0].title,
        targetPath: '/radios',
        playLive: allStreams[0],
      });
    }

    for (const t of recentTracks.slice(0, 2)) {
      if (items.length >= 8) break;
      items.push({
        id: `qp-rec-${t.id}`,
        title: t.title,
        imageUri: t.cover_url || t.reciter?.avatar_url,
        accentSeed: t.title,
        targetPath: `/track/${encodeURIComponent(t.id)}`,
        playTracks: [t, ...allTracks.filter((x) => x.category_id === t.category_id && x.id !== t.id).slice(0, 12)],
      });
    }

    for (const series of quranAndSeries) {
      if (items.length >= 8) break;
      if (items.some((x) => x.title === series.title)) continue;
      items.push({
        id: `qp-col-${series.slug}`,
        title: series.title,
        imageUri: series.cover,
        accentSeed: series.title,
        targetPath: `/collection/${encodeURIComponent(series.slug)}`,
        playTracks: series.tracks,
      });
    }

    for (const cat of allCategories) {
      if (items.length >= 8) break;
      const catTracks = allTracks.filter((t) => t.category_id === cat.id);
      if (catTracks.length === 0) continue;
      items.push({
        id: `qp-cat-${cat.id}`,
        title: cat.name,
        imageUri: catTracks[0]?.cover_url || cat.cover_icon_url,
        accentSeed: cat.name,
        targetPath: `/${encodeURIComponent(cat.slug)}`,
        playTracks: catTracks.slice(0, 20),
      });
    }

    return items.slice(0, 8);
  }, [likedTrackIds.length, likedTracks, allStreams, recentTracks, quranAndSeries, allCategories, allTracks]);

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

  const extraCategories = useMemo<Category[]>(() => {
    const primaryKeywords = ['quran', 'bayan', 'naat', 'nasheed', 'azkar', 'dua', 'radio'];
    return allCategories
      .filter((c) => !primaryKeywords.some((k) => c.slug.toLowerCase().includes(k)))
      .slice(0, 4);
  }, [allCategories]);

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

        {/* Desktop Sticky Category Pill Bar (56px) */}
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
            {extraCategories.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => onNavigate(`/${encodeURIComponent(cat.slug)}`)}
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: ENCORE.radiusPill,
                  border: 'none',
                  backgroundColor: ENCORE.bgChip,
                  color: ENCORE.textPrimary,
                  fontSize: 13,
                  fontWeight: 500,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  cursor: 'pointer',
                }}
              >
                {cat.name}
              </button>
            ))}
          </div>
        ) : null}

        {/* Main Content Stack */}
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            padding: isDesktop ? '16px 24px 48px' : '12px 16px 144px',
            display: 'flex',
            flexDirection: 'column',
            gap: isDesktop ? 32 : 24,
          }}
        >
          {/* 1. Quick-Pick Grid (8 Tiles) */}
          {isCatalogLoading && allTracks.length === 0 ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isCompactGrid ? 'repeat(2, minmax(0, 1fr))' : 'repeat(4, minmax(0, 1fr))',
                gap: isDesktop ? 12 : 8,
              }}
            >
              {Array.from({ length: 8 }).map((_, idx) => (
                <div
                  key={idx}
                  className="encore-skeleton"
                  style={{ height: isDesktop ? 56 : 52, borderRadius: 4 }}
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
                  gap: isDesktop ? 12 : 8,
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
                  const tileHeight = isDesktop ? 56 : 52;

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
                        paddingRight: isDesktop ? 52 : 10,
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
                          fontSize: isDesktop ? 14 : 13,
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

                      {isDesktop ? (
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
                            width: 40,
                            height: 40,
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
                            size={18}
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

          {/* 1b. Recently Played Shelf (when user has listening history) */}
          {recentTracks.length > 0 ? (
            <HorizontalShelf
              title="Recently Played"
              onShowAll={() => onNavigate('/library')}
            >
              {recentTracks.slice(0, 14).map((track) => (
                <EncoreCard
                  key={`recent-${track.id}`}
                  title={track.title}
                  subtitle={track.reciter?.name || track.category?.name}
                  imageUri={track.cover_url || track.reciter?.avatar_url}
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

          {/* 2. Carousel 1: Trending Bayans & Recitations */}
          {bayanAndTrending.length > 0 ? (
            <HorizontalShelf
              title="Trending Bayans & Recitations"
              onShowAll={() => onNavigate('/bayans')}
            >
              {bayanAndTrending.map((track) => (
                <EncoreCard
                  key={track.id}
                  title={track.title}
                  subtitle={track.reciter?.name || track.album_or_collection}
                  imageUri={track.cover_url || track.reciter?.avatar_url}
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

          {/* 3. Carousel 2: Popular Scholars & Qaris (Circular Avatars) */}
          {featuredReciters.length > 0 ? (
            <HorizontalShelf
              title="Popular Scholars & Qaris"
              onShowAll={() => onNavigate('/search')}
            >
              {featuredReciters.slice(0, 16).map((reciter) => {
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

          {/* 4. Carousel 3: Popular Series & Complete Quran */}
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
                    title={col.title}
                    subtitle={`${col.subtitle} · ${col.tracks.length} tracks`}
                    imageUri={col.cover}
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

          {/* 5. Carousel 4: 24/7 Haramain & Islamic Radios */}
          {allStreams.length > 0 ? (
            <HorizontalShelf
              title="24/7 Haramain & Islamic Radios"
              onShowAll={() => onNavigate('/radios')}
            >
              {allStreams.map((stream) => {
                const isPlayingLive =
                  playback.isPlaying &&
                  playback.currentTrack?.id === `live-${stream.id}`;
                return (
                  <EncoreCard
                    key={stream.id}
                    title={stream.title}
                    subtitle={stream.subtitle || '24/7 Live Audio Stream'}
                    imageUri={stream.cover_url}
                    isLive
                    compact={!isDesktop}
                    isPlaying={isPlayingLive}
                    onPress={() => playLiveStream(stream)}
                    onPlayPress={() => {
                      if (isPlayingLive) {
                        togglePlayPause();
                      } else {
                        playLiveStream(stream);
                      }
                    }}
                  />
                );
              })}
            </HorizontalShelf>
          ) : null}

          {/* 6. Carousel 5: Featured Charts */}
          {chartTracks.length > 0 ? (
            <HorizontalShelf
              title="Featured Charts"
              onShowAll={() => onNavigate('/naats')}
            >
              {chartTracks.map((track) => (
                <EncoreCard
                  key={track.id}
                  title={track.title}
                  subtitle={track.reciter?.name || track.category?.name}
                  imageUri={track.cover_url || track.reciter?.avatar_url}
                  compact={!isDesktop}
                  isPlaying={
                    playback.currentTrack?.id === track.id && playback.isPlaying
                  }
                  onPress={() => onNavigate(`/track/${encodeURIComponent(track.id)}`)}
                  onPlayPress={() => handleTrackPlay(track, chartTracks)}
                  onContextMenu={(e) =>
                    onOpenMenu(track, { x: e.clientX, y: e.clientY })
                  }
                />
              ))}
            </HorizontalShelf>
          ) : null}

          {/* 7. Carousel 6: Sunni Kutub · Classical Books (2:3 Portrait Covers) */}
          {allBooks.length > 0 ? (
            <HorizontalShelf
              title="Sunni Kutub · Classical Books"
              onShowAll={() => onNavigate('/books')}
            >
              {allBooks.slice(0, 16).map((book) => (
                <EncoreCard
                  key={book.id}
                  shape="portrait"
                  title={book.title}
                  subtitle={`${book.author?.name || 'Sunni Scholar'} · ${book.language}`}
                  imageUri={book.cover_url}
                  compact={!isDesktop}
                  onPress={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
                />
              ))}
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
          {bayanAndTrending.slice(0, 10).map((t) => (
            <EncoreCard
              key={t.id}
              compact
              title={t.title}
              subtitle={t.reciter?.name}
              imageUri={t.cover_url}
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
