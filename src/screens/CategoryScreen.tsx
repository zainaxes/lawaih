import React, { useEffect, useMemo, useState } from 'react';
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
  slugifyLabel,
} from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { searchTracksPaginated } from '../services/catalogService';
import { getCategoryThumbnail } from '../data/categoryThumbnails';
import { Category, Track } from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { EncoreTrackRow } from '../components/encore/EncoreTrackRow';
import { RadioMixCard } from '../components/encore/RadioMixCard';

interface CategoryScreenProps {
  slug: string;
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

const FRIENDLY_CATEGORY_META: Record<
  string,
  { title: string; subtitle: string; matchSlugs: string[] }
> = {
  quran: {
    title: 'Quran Tilawat',
    subtitle: 'Complete Surah recitations by renowned Sunni Qaris',
    matchSlugs: ['quran', 'tilawat', 'quran-tilawat', 'quran_tilawat'],
  },
  bayans: {
    title: 'Bayans & Lectures',
    subtitle: 'Authentic Ahl-us-Sunnah wal-Jama’ah discourses and dars',
    matchSlugs: ['bayan', 'bayans', 'bayan-lectures', 'lecture', 'dars'],
  },
  naats: {
    title: 'Naat & Nasheed',
    subtitle: 'Pure vocal Naat Sharif, Hamd, and Manqabat without instruments',
    matchSlugs: ['naat', 'naats', 'naat-sharif', 'nasheed', 'nasheeds', 'nasheed_naat', 'hamd', 'manqabat'],
  },
  nasheeds: {
    title: 'Nasheeds & Qasidah',
    subtitle: 'Classical Arabic, Urdu, and English vocal nasheeds',
    matchSlugs: ['nasheed', 'nasheeds', 'nasheed_naat', 'qasidah', 'naat'],
  },
  azkar: {
    title: 'Dua & Azkar',
    subtitle: 'Morning, evening, and prophetic supplications',
    matchSlugs: ['azkar', 'dua', 'dua-azkar', 'wazaif', 'durood'],
  },
  radios: {
    title: '24/7 Haramain & Islamic Radios',
    subtitle: 'Continuous live Makkah, Madinah, and Ahl-us-Sunnah broadcasts',
    matchSlugs: ['radio', 'radios', 'live', 'live-radios'],
  },
};

export function resolveCategoryForSlug(
  slug: string,
  categories: Category[]
): { category: Category | null; title: string; subtitle: string; isRadio: boolean } {
  const clean = slug.toLowerCase().trim();
  const exact = categories.find(
    (c) => c.slug.toLowerCase() === clean || slugifyLabel(c.name) === clean
  );
  if (exact) {
    return {
      category: exact,
      title: exact.name,
      subtitle: `Verified Ahl-us-Sunnah ${exact.name} collection`,
      isRadio: clean.includes('radio') || exact.slug.toLowerCase().includes('radio'),
    };
  }

  const meta = FRIENDLY_CATEGORY_META[clean];
  if (meta) {
    const matched = categories.find((c) =>
      meta.matchSlugs.some((m) => c.slug.toLowerCase().includes(m) || c.name.toLowerCase().includes(m))
    );
    return {
      category: matched || null,
      title: meta.title,
      subtitle: meta.subtitle,
      isRadio: clean === 'radios' || clean === 'radio',
    };
  }

  return {
    category: null,
    title: clean
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' '),
    subtitle: 'Verified Ahl-us-Sunnah Audio Category',
    isRadio: false,
  };
}

export const CategoryScreen: React.FC<CategoryScreenProps> = ({
  slug,
  onNavigate,
  onOpenMenu,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const {
    catalog,
    playback,
    playTrack,
    playLiveStream,
    togglePlayPause,
  } = useLawaih();

  const PAGE_SIZE = 60;
  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [filterQuery, setFilterQuery] = useState('');

  useEffect(() => {
    setFilterQuery('');
  }, [slug]);

  const categories = catalog?.categories || [];
  const resolved = useMemo(
    () => resolveCategoryForSlug(slug, categories),
    [slug, categories]
  );

  const localTracks = useMemo(() => {
    const all = catalog?.tracks || [];
    if (resolved.category) {
      return all.filter((t) => t.category_id === resolved.category!.id);
    }
    const clean = slug.toLowerCase();
    const meta = FRIENDLY_CATEGORY_META[clean];
    const hints = meta ? meta.matchSlugs : [clean];
    return all.filter((t) => {
      const cSlug = (t.category?.slug || '').toLowerCase();
      const cName = (t.category?.name || '').toLowerCase();
      return hints.some((h) => cSlug.includes(h) || cName.includes(h));
    });
  }, [catalog, resolved.category, slug]);

  useEffect(() => {
    let active = true;
    if (resolved.isRadio) {
      setRemoteTracks([]);
      setHasMore(false);
      setOffset(0);
      setLoading(false);
      return;
    }
    const querySlug = resolved.category?.slug;
    if (!querySlug) {
      setRemoteTracks([]);
      setHasMore(false);
      setOffset(0);
      setLoading(false);
      return;
    }
    setLoading(true);
    searchTracksPaginated({
      categorySlug: querySlug,
      limit: PAGE_SIZE,
      offset: 0,
      snapshot: catalog,
    })
      .then((res) => {
        if (!active) return;
        setRemoteTracks(res.tracks);
        setHasMore(res.hasMore);
        setOffset(res.tracks.length);
      })
      .catch(() => {
        if (active) {
          setRemoteTracks([]);
          setHasMore(false);
          setOffset(0);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [resolved.category?.slug, resolved.isRadio, catalog]);

  const handleLoadMore = async () => {
    const querySlug = resolved.category?.slug;
    if (!querySlug || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await searchTracksPaginated({
        categorySlug: querySlug,
        limit: PAGE_SIZE,
        offset,
        snapshot: catalog,
      });
      setRemoteTracks((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const extra = res.tracks.filter((t) => !seen.has(t.id));
        return [...prev, ...extra];
      });
      setHasMore(res.hasMore);
      setOffset((prev) => prev + res.tracks.length);
    } finally {
      setLoadingMore(false);
    }
  };

  const tracks = useMemo(() => {
    const map = new Map<string, Track>();
    localTracks.forEach((t) => map.set(t.id, t));
    remoteTracks.forEach((t) => map.set(t.id, t));
    return Array.from(map.values());
  }, [localTracks, remoteTracks]);

  const trimmedFilter = filterQuery.trim().toLowerCase();
  const filteredTracks = useMemo(() => {
    if (!trimmedFilter) return tracks;
    return tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(trimmedFilter) ||
        (t.reciter?.name || '').toLowerCase().includes(trimmedFilter) ||
        (t.album_or_collection || '').toLowerCase().includes(trimmedFilter)
    );
  }, [tracks, trimmedFilter]);

  const streams = catalog?.liveStreams || [];
  const accent = getDominantAccent(resolved.title);
  const categoryArtUri = getCategoryThumbnail(
    resolved.category?.slug || slug,
    resolved.title
  );

  const isPlayingFromList =
    playback.isPlaying &&
    tracks.some((t) => t.id === playback.currentTrack?.id);

  const handlePlayAll = () => {
    if (resolved.isRadio && streams[0]) {
      playLiveStream(streams[0]);
      return;
    }
    if (tracks.length === 0) return;
    if (isPlayingFromList) {
      togglePlayPause();
    } else {
      playTrack(tracks[0], tracks);
    }
  };

  if (Platform.OS === 'web') {
    return (
      <div style={{ minHeight: '100%', backgroundColor: ENCORE.bgBase }}>
        {/* Hero Header with Matched High-Res Stock Category Artwork */}
        <div
          style={{
            padding: isDesktop ? '40px 24px 28px' : '22px 16px 20px',
            background: `linear-gradient(180deg, rgba(${accent.rgb}, 0.44) 0%, #121212 100%)`,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: isDesktop ? 'flex-end' : 'center',
              gap: isDesktop ? 24 : 16,
            }}
          >
            <div
              style={{
                borderRadius: 8,
                overflow: 'hidden',
                boxShadow: '0 14px 36px rgba(0, 0, 0, 0.55)',
                flexShrink: 0,
              }}
            >
              <SmartArtwork
                uri={categoryArtUri}
                title={resolved.title}
                categoryHint={resolved.category?.slug || slug}
                variant="category"
                size={isDesktop ? 168 : 96}
                borderRadius={8}
              />
            </div>

            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  color: ENCORE.textSecondary,
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: 0.8,
                  textTransform: 'uppercase',
                  marginBottom: 6,
                }}
              >
                Category
              </div>
              <h1
                style={{
                  margin: 0,
                  color: ENCORE.textPrimary,
                  fontSize: isDesktop ? 'clamp(30px, 4.2vw, 56px)' : 26,
                  fontWeight: 800,
                  letterSpacing: -1,
                  lineHeight: 1.08,
                }}
              >
                {resolved.title}
              </h1>
              <p
                style={{
                  margin: '8px 0 0',
                  color: ENCORE.textSecondary,
                  fontSize: 14,
                  maxWidth: 640,
                }}
              >
                {resolved.subtitle}
              </p>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 14,
              marginTop: 22,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <button
                type="button"
                aria-label={`Play ${resolved.title}`}
                onClick={handlePlayAll}
                className="encore-play-white"
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: '50%',
                  backgroundColor: ENCORE.accentGreen,
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons
                  name={isPlayingFromList ? 'pause' : 'play'}
                  size={24}
                  color="#000000"
                  style={isPlayingFromList ? undefined : { marginLeft: 3 }}
                />
              </button>
              <span style={{ color: ENCORE.textSecondary, fontSize: 13, fontWeight: 600 }}>
                {resolved.isRadio
                  ? `${streams.length} live channels`
                  : `${tracks.length}${hasMore ? '+' : ''} verified tracks`}
              </span>
            </div>

            {!resolved.isRadio && tracks.length > 8 ? (
              <div
                style={{
                  height: 36,
                  borderRadius: 9999,
                  backgroundColor: ENCORE.bgElevated,
                  padding: '0 12px',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  width: isDesktop ? 260 : '100%',
                }}
              >
                <Ionicons name="search" size={15} color={ENCORE.textSecondary} />
                <input
                  type="text"
                  value={filterQuery}
                  onChange={(e) => setFilterQuery(e.target.value)}
                  placeholder={`Filter ${resolved.title.toLowerCase()}...`}
                  aria-label={`Filter tracks in ${resolved.title}`}
                  style={{
                    flex: 1,
                    minWidth: 0,
                    background: 'transparent',
                    border: 'none',
                    outline: 'none',
                    color: ENCORE.textPrimary,
                    fontSize: isDesktop ? 13 : 16,
                  }}
                />
                {filterQuery.length > 0 ? (
                  <button
                    type="button"
                    aria-label="Clear filter"
                    onClick={() => setFilterQuery('')}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      display: 'flex',
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons name="close" size={15} color={ENCORE.textSecondary} />
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>

        {/* Body */}
        <div
          style={{
            padding: isDesktop ? '16px 24px 48px' : '12px 16px 144px',
            display: 'flex',
            flexDirection: 'column',
            gap: 24,
          }}
        >
          {resolved.isRadio ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(auto-fill, minmax(184px, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 12,
              }}
            >
              {streams.map((stream, idx) => {
                const isLivePlaying =
                  playback.isPlaying &&
                  playback.currentTrack?.id === `live-${stream.id}`;
                const lower = `${stream.title} ${stream.subtitle || ''}`.toLowerCase();
                const hint = lower.includes('madinah') || lower.includes('nabawi')
                  ? 'naats'
                  : lower.includes('quran')
                  ? 'quran'
                  : 'radios';
                const centerUri = stream.cover_url || getCategoryThumbnail(hint, stream.title);
                const photoReciters = (catalog?.reciters || []).filter((r) => Boolean(r.avatar_url));
                const leftRec = photoReciters.length > 0 ? photoReciters[(idx * 2) % photoReciters.length] : null;
                const rightRec = photoReciters.length > 1 ? photoReciters[(idx * 2 + 1) % photoReciters.length] : null;
                return (
                  <RadioMixCard
                    key={stream.id}
                    title={stream.title}
                    subtitle={stream.subtitle || '24/7 Live Stream'}
                    badge="LIVE"
                    colorIndex={idx}
                    imageUri={centerUri}
                    circleItems={[
                      { uri: centerUri, title: stream.title, categoryHint: hint, isPortrait: false },
                      leftRec
                        ? { uri: leftRec.avatar_url, title: leftRec.name, isPortrait: true }
                        : { uri: getCategoryThumbnail('quran'), title: 'Quran', categoryHint: 'quran', isPortrait: false },
                      rightRec
                        ? { uri: rightRec.avatar_url, title: rightRec.name, isPortrait: true }
                        : { uri: getCategoryThumbnail('naats'), title: 'Madinah', categoryHint: 'naats', isPortrait: false },
                    ]}
                    categoryHint={hint}
                    isLive
                    compact={!isDesktop}
                    isPlaying={isLivePlaying}
                    onPress={() => playLiveStream(stream)}
                    onPlayPress={() =>
                      isLivePlaying ? togglePlayPause() : playLiveStream(stream)
                    }
                  />
                );
              })}
            </div>
          ) : loading && tracks.length === 0 ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="encore-skeleton"
                  style={{ height: 56, borderRadius: 4 }}
                />
              ))}
            </div>
          ) : tracks.length === 0 ? (
            <div
              style={{
                padding: '48px 16px',
                textAlign: 'center',
                color: ENCORE.textSecondary,
                fontSize: 14,
              }}
            >
              No tracks are currently available in this category.
            </div>
          ) : (
            <div>
              {/* Sticky Column Header */}
              {isDesktop ? (
                <div
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderBottom: `1px solid ${ENCORE.borderSubtle}`,
                    marginBottom: 8,
                    display: 'grid',
                    gridTemplateColumns: '32px minmax(0, 1.8fr) minmax(0, 1fr) 128px',
                    alignItems: 'center',
                    gap: 12,
                    color: ENCORE.textSecondary,
                    fontSize: 12,
                    fontWeight: 600,
                    letterSpacing: 0.6,
                    textTransform: 'uppercase',
                  }}
                >
                  <span style={{ textAlign: 'center' }}>#</span>
                  <span>Title</span>
                  <span>Collection</span>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', paddingRight: 36 }}>
                    <Ionicons name="time-outline" size={15} color={ENCORE.textSecondary} />
                  </div>
                </div>
              ) : null}

              {filteredTracks.length === 0 ? (
                <div
                  style={{
                    padding: '32px 16px',
                    textAlign: 'center',
                    color: ENCORE.textSecondary,
                    fontSize: 14,
                  }}
                >
                  No tracks match &ldquo;{filterQuery.trim()}&rdquo;.
                </div>
              ) : (
                filteredTracks.map((track, idx) => (
                  <EncoreTrackRow
                    key={track.id}
                    track={track}
                    index={idx}
                    queue={filteredTracks}
                    showCategory={isDesktop}
                    compact={!isDesktop}
                    onScholarPress={(s) => onNavigate(`/scholar/${encodeURIComponent(s)}`)}
                    onTrackLinkPress={(t) => onNavigate(`/track/${encodeURIComponent(t.id)}`)}
                    onOpenMenu={onOpenMenu}
                  />
                ))
              )}
              {hasMore ? (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 24 }}>
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={handleLoadMore}
                    style={{
                      height: 40,
                      padding: '0 24px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: ENCORE.bgElevated,
                      color: ENCORE.textPrimary,
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: loadingMore ? 'wait' : 'pointer',
                      opacity: loadingMore ? 0.65 : 1,
                    }}
                  >
                    {loadingMore ? 'Loading more tracks...' : 'Load more tracks'}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <ScrollView
      style={styles.nativeContainer}
      contentContainerStyle={{ paddingBottom: 140 }}
    >
      <View style={[styles.nativeHero, { backgroundColor: accent.hex }]}>
        <Text style={styles.nativeKicker}>CATEGORY</Text>
        <Text style={styles.nativeTitle}>{resolved.title}</Text>
        <Text style={styles.nativeSub}>{resolved.subtitle}</Text>
        <TouchableOpacity style={styles.nativePlayBtn} onPress={handlePlayAll}>
          <Ionicons name="play" size={22} color="#000" />
        </TouchableOpacity>
      </View>
      <View style={{ padding: 12 }}>
        {tracks.map((t, idx) => (
          <EncoreTrackRow
            key={t.id}
            track={t}
            index={idx}
            queue={tracks}
            onOpenMenu={onOpenMenu}
          />
        ))}
        {hasMore ? (
          <TouchableOpacity
            style={{
              alignSelf: 'center',
              marginTop: 16,
              paddingHorizontal: 22,
              paddingVertical: 10,
              borderRadius: 9999,
              backgroundColor: ENCORE.bgElevated,
            }}
            onPress={handleLoadMore}
            disabled={loadingMore}
          >
            <Text style={{ color: '#FFF', fontWeight: '700', fontSize: 13 }}>
              {loadingMore ? 'Loading...' : 'Load more tracks'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  nativeContainer: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
  },
  nativeHero: {
    padding: 20,
    paddingTop: 28,
  },
  nativeKicker: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  nativeTitle: {
    color: '#FFF',
    fontSize: 28,
    fontWeight: '800',
    marginTop: 6,
  },
  nativeSub: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 13,
    marginTop: 6,
  },
  nativePlayBtn: {
    marginTop: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: ENCORE.accentGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
