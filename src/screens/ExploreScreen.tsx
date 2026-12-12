import React, { useEffect, useMemo, useState } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  TABULAR_NUMS_STYLE,
  formatDuration,
  slugifyLabel,
} from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import {
  DEFAULT_CHART_COUNTRIES,
  DEFAULT_EXPLORE_TAGS,
  ExploreHomePayload,
  fetchCharts,
  fetchExploreHome,
  fetchMoodDetail,
  fetchNewReleases,
} from '../services/exploreAndPlaylistService';
import {
  Book,
  ChartCountryOption,
  ChartCreatorEntry,
  ChartTrackEntry,
  ExploreTag,
  Release,
  Track,
} from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { EncoreTrackRow } from '../components/encore/EncoreTrackRow';
import {
  getCanonicalScholarAvatar,
  getScholarRoleLabel,
  resolveScholarRole,
} from '../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { isTadabburEnabled } from '../modules/tadabbur/bridge';

export type ExploreMode = 'home' | 'new-releases' | 'charts' | 'moods' | 'mood-detail';

interface ExploreScreenProps {
  mode: ExploreMode;
  moodSlug?: string;
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

const RELEASE_TYPE_LABELS: Record<string, string> = {
  mushaf: 'Complete Mushaf',
  series: 'Lecture Series',
  album: 'Album',
  kitab_audio: 'Audio Kitab',
};

export const ExploreScreen: React.FC<ExploreScreenProps> = ({
  mode,
  moodSlug,
  onNavigate,
  onOpenMenu,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const isWide = width >= 1120;

  const { catalog, playback, playTrack, startTrackMix } = useLawaih();

  // Home state
  const [homeData, setHomeData] = useState<ExploreHomePayload | null>(null);
  const [homeLoading, setHomeLoading] = useState(false);

  // New Releases state
  const [releaseFilter, setReleaseFilter] = useState<
    'all' | 'album' | 'series' | 'mushaf' | 'single' | 'book'
  >('all');
  const [newReleasesData, setNewReleasesData] = useState<{
    releases: Release[];
    singles: Track[];
    books: Book[];
  }>({ releases: [], singles: [], books: [] });
  const [releasesLoading, setReleasesLoading] = useState(false);

  // Charts state
  const [chartPeriod, setChartPeriod] = useState<'daily' | 'weekly' | 'monthly'>('weekly');
  const [chartCountry, setChartCountry] = useState<string>('GLOBAL');
  const [chartType, setChartType] = useState<'tracks' | 'creators'>('tracks');
  const [chartCountries, setChartCountries] = useState<ChartCountryOption[]>(DEFAULT_CHART_COUNTRIES);
  const [chartTrackItems, setChartTrackItems] = useState<ChartTrackEntry[]>([]);
  const [chartCreatorItems, setChartCreatorItems] = useState<ChartCreatorEntry[]>([]);
  const [chartIsGlobalFallback, setChartIsGlobalFallback] = useState(false);
  const [chartsLoading, setChartsLoading] = useState(false);

  // Mood detail state
  const [moodDetail, setMoodDetail] = useState<{ tag: ExploreTag; tracks: Track[] } | null>(null);
  const [moodLoading, setMoodLoading] = useState(false);

  useEffect(() => {
    let active = true;
    if (mode === 'home' || mode === 'moods') {
      setHomeLoading(true);
      fetchExploreHome(catalog)
        .then((res) => {
          if (active) setHomeData(res);
        })
        .finally(() => {
          if (active) setHomeLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [mode, catalog]);

  useEffect(() => {
    let active = true;
    if (mode === 'new-releases') {
      setReleasesLoading(true);
      fetchNewReleases(releaseFilter, catalog, 36)
        .then((res) => {
          if (active) setNewReleasesData(res);
        })
        .finally(() => {
          if (active) setReleasesLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [mode, releaseFilter, catalog]);

  useEffect(() => {
    let active = true;
    if (mode === 'charts') {
      setChartsLoading(true);
      fetchCharts({ period: chartPeriod, country: chartCountry, type: chartType }, catalog)
        .then((res) => {
          if (!active) return;
          setChartCountries(res.countries);
          setChartTrackItems(res.trackItems);
          setChartCreatorItems(res.creatorItems);
          setChartIsGlobalFallback(Boolean(res.is_global_fallback));
        })
        .finally(() => {
          if (active) setChartsLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [mode, chartPeriod, chartCountry, chartType, catalog]);

  useEffect(() => {
    let active = true;
    if (mode === 'mood-detail' && moodSlug) {
      setMoodLoading(true);
      fetchMoodDetail(moodSlug, catalog)
        .then((res) => {
          if (active) setMoodDetail(res);
        })
        .finally(() => {
          if (active) setMoodLoading(false);
        });
    }
    return () => {
      active = false;
    };
  }, [mode, moodSlug, catalog]);

  const tags = homeData?.tags || DEFAULT_EXPLORE_TAGS;
  const groupedTags = useMemo(() => {
    return {
      mood: tags.filter((t) => t.group_type === 'mood'),
      occasion: tags.filter((t) => t.group_type === 'occasion'),
      genre: tags.filter((t) => t.group_type === 'genre'),
      language: tags.filter((t) => t.group_type === 'language'),
    };
  }, [tags]);

  if (Platform.OS !== 'web') return null;

  const pagePadding = isDesktop ? '24px 28px 64px' : '18px 16px 120px';

  const renderBreadcrumb = (currentLabel: string) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 14 }}>
      <button
        type="button"
        onClick={() => onNavigate('/explore')}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          background: 'transparent',
          border: 'none',
          padding: 0,
          color: LAWAIH_TOKENS.textSubdued,
          fontSize: 13,
          fontWeight: 600,
          cursor: 'pointer',
        }}
      >
        <Ionicons name="compass-outline" size={15} color={LAWAIH_TOKENS.accentPrimaryHover} />
        <span>Explore</span>
      </button>
      <Ionicons name="chevron-forward" size={14} color="#5E6666" />
      <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 13, fontWeight: 600 }}>{currentLabel}</span>
    </div>
  );

  const renderMoodTile = (tag: ExploreTag) => (
    <button
      key={tag.slug}
      type="button"
      onClick={() => onNavigate(`/explore/moods/${encodeURIComponent(tag.slug)}`)}
      style={{
        display: 'flex',
        alignItems: 'center',
        height: 48,
        backgroundColor: '#1C1D20',
        border: '1px solid rgba(229, 229, 231, 0.08)',
        borderRadius: 8,
        overflow: 'hidden',
        padding: 0,
        cursor: 'pointer',
        textAlign: 'left',
        transition: 'background-color 140ms ease',
      }}
      onMouseEnter={(e) => {
        e.currentTarget.style.backgroundColor = LAWAIH_TOKENS.bgCharcoal;
      }}
      onMouseLeave={(e) => {
        e.currentTarget.style.backgroundColor = '#1C1D20';
      }}
    >
      <div
        style={{
          width: 4,
          height: '100%',
          backgroundColor: tag.accent_hex || LAWAIH_TOKENS.accentPrimary,
          flexShrink: 0,
        }}
      />
      <span
        dir="auto"
        style={{
          padding: '0 12px',
          color: LAWAIH_TOKENS.textPrimary,
          fontSize: 13.5,
          fontWeight: 600,
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {tag.label}
      </span>
    </button>
  );

  const renderReleaseCard = (rel: Release) => (
    <button
      key={rel.id || rel.slug}
      type="button"
      className="lawaih-borderless-card"
      onClick={() => onNavigate(`/release/${encodeURIComponent(rel.slug)}`)}
      style={{
        display: 'flex',
        flexDirection: 'column',
        backgroundColor: 'transparent',
        border: 'none',
        padding: 0,
        textAlign: 'left',
        cursor: 'pointer',
        minWidth: 0,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          aspectRatio: '1 / 1',
          borderRadius: 8,
          overflow: 'hidden',
          marginBottom: 10,
          backgroundColor: LAWAIH_TOKENS.bgSurface,
        }}
      >
        <SmartArtwork
          uri={rel.cover_url || rel.creator?.avatar_url}
          title={rel.title}
          subtitle={rel.creator?.name}
          categoryHint={
            rel.release_type === 'mushaf'
              ? 'quran'
              : rel.release_type === 'series'
              ? 'bayans'
              : 'naats'
          }
          size={180}
          fill
          borderRadius={8}
        />
        <div
          className="lawaih-art-scrim"
          style={{
            position: 'absolute',
            inset: 0,
            backgroundColor: 'rgba(10, 11, 12, 0.36)',
            opacity: 0,
            transition: 'opacity 160ms ease',
            pointerEvents: 'none',
          }}
        />
        <div
          className="encore-card-fab"
          style={{
            position: 'absolute',
            right: 10,
            bottom: 10,
            width: 36,
            height: 36,
            borderRadius: '50%',
            backgroundColor: LAWAIH_TOKENS.accentPrimary,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 8px 20px rgba(0, 0, 0, 0.45)',
          }}
        >
          <Ionicons name="play" size={16} color="#FFFFFF" style={{ marginLeft: 2 }} />
        </div>
      </div>
      <div
        dir="auto"
        style={{
          color: LAWAIH_TOKENS.textHeading,
          fontSize: 13.5,
          fontWeight: 700,
          lineHeight: 1.3,
          unicodeBidi: 'plaintext',
          display: '-webkit-box',
          WebkitLineClamp: 2,
          WebkitBoxOrient: 'vertical',
          overflow: 'hidden',
        }}
      >
        {rel.title}
      </div>
      <div
        dir="auto"
        style={{
          color: LAWAIH_TOKENS.textSubdued,
          fontSize: 12,
          marginTop: 4,
          unicodeBidi: 'plaintext',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }}
      >
        {RELEASE_TYPE_LABELS[rel.release_type] || 'Release'}
        {rel.creator?.name ? ` · ${rel.creator.name}` : ''}
      </div>
    </button>
  );

  // ==========================================================================
  // VIEW 1: EXPLORE HOME (/explore)
  // ==========================================================================
  if (mode === 'home') {
    const quickMoods = [...groupedTags.mood, ...groupedTags.occasion].slice(0, 12);
    const releases = homeData?.new_releases || [];
    const trending = homeData?.trending_tracks || [];
    const books = homeData?.new_books || [];

    return (
      <div style={{ minHeight: '100%', backgroundColor: LAWAIH_TOKENS.bgCanvas, padding: pagePadding }}>
        <div style={{ maxWidth: 1280, margin: '0 auto' }}>
          <h1
            style={{
              margin: '0 0 20px',
              color: LAWAIH_TOKENS.textHeading,
              fontSize: isDesktop ? 30 : 24,
              fontWeight: 800,
              letterSpacing: -0.5,
            }}
          >
            Explore
          </h1>

          {/* Clean Unboxed Top Entry Cards */}
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isDesktop
                ? `repeat(${isTadabburEnabled() ? 5 : 4}, minmax(0, 1fr))`
                : '1fr',
              gap: 14,
              marginBottom: 32,
            }}
          >
            {[
              ...(isTadabburEnabled()
                ? [
                    {
                      icon: 'book-outline' as const,
                      title: 'Tadabbur & Guide',
                      path: '/tadabbur',
                      soon: false,
                    },
                  ]
                : []),
              {
                icon: 'disc-outline' as const,
                title: 'New releases',
                path: '/explore/new-releases',
                soon: false,
              },
              {
                icon: 'trending-up-outline' as const,
                title: 'Charts',
                path: '/explore/charts',
                soon: false,
              },
              {
                icon: 'compass-outline' as const,
                title: 'Moods & genres',
                path: '/explore/moods',
                soon: false,
              },
              {
                icon: 'school-outline' as const,
                title: 'Courses',
                path: '/courses',
                soon: true,
              },
            ].map((card) => (
              <button
                key={card.path}
                type="button"
                onClick={() => onNavigate(card.path)}
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 12,
                  padding: '18px 20px',
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  borderRadius: 10,
                  cursor: 'pointer',
                  textAlign: 'left',
                  transition: 'background-color 140ms ease, border-color 140ms ease',
                }}
                onMouseEnter={(e) => {
                  e.currentTarget.style.backgroundColor = LAWAIH_TOKENS.bgSurfaceHover;
                  e.currentTarget.style.borderColor = LAWAIH_TOKENS.borderHover;
                }}
                onMouseLeave={(e) => {
                  e.currentTarget.style.backgroundColor = LAWAIH_TOKENS.bgSurface;
                  e.currentTarget.style.borderColor = LAWAIH_TOKENS.borderSubtle;
                }}
              >
                <div style={{ width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                  <Ionicons name={card.icon} size={22} color={LAWAIH_TOKENS.textPrimary} />
                  {card.soon ? (
                    <span
                      style={{
                        padding: '2px 8px',
                        borderRadius: 9999,
                        backgroundColor: 'rgba(52, 136, 136, 0.2)',
                        border: '1px solid rgba(52, 136, 136, 0.45)',
                        color: '#6FB3B3',
                        fontSize: 10.5,
                        fontWeight: 700,
                      }}
                    >
                      Soon
                    </span>
                  ) : null}
                </div>
                <div style={{ color: '#F4F4F5', fontSize: 18, fontWeight: 700, letterSpacing: '-0.015em' }}>
                  {card.title}
                </div>
              </button>
            ))}
          </div>

          {/* Section: New Albums, Mushafs & Lecture Series */}
          <section style={{ marginBottom: 34 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <h2 style={{ margin: 0, color: LAWAIH_TOKENS.textPrimary, fontSize: 20, fontWeight: 800 }}>
                New releases
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/explore/new-releases')}
                style={{
                  background: 'transparent',
                  border: '1px solid rgba(229, 229, 231, 0.14)',
                  borderRadius: 9999,
                  padding: '5px 14px',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                More
              </button>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isWide
                  ? 'repeat(6, minmax(0, 1fr))'
                  : isDesktop
                  ? 'repeat(4, minmax(0, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 14,
              }}
            >
              {releases.slice(0, isWide ? 6 : 4).map(renderReleaseCard)}
            </div>
          </section>

          {/* Section: Moods & Occasions */}
          <section style={{ marginBottom: 34 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <h2 style={{ margin: 0, color: LAWAIH_TOKENS.textPrimary, fontSize: 20, fontWeight: 800 }}>
                Moods & occasions
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/explore/moods')}
                style={{
                  background: 'transparent',
                  border: '1px solid rgba(229, 229, 231, 0.14)',
                  borderRadius: 9999,
                  padding: '5px 14px',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                All 24
              </button>
            </div>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isWide
                  ? 'repeat(4, minmax(0, 1fr))'
                  : isDesktop
                  ? 'repeat(3, minmax(0, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 10,
              }}
            >
              {quickMoods.map(renderMoodTile)}
            </div>
          </section>

          {/* Section: Trending Worldwide */}
          <section style={{ marginBottom: 34 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 14,
              }}
            >
              <h2 style={{ margin: 0, color: LAWAIH_TOKENS.textPrimary, fontSize: 20, fontWeight: 800 }}>
                Trending on Taffarus
              </h2>
              <button
                type="button"
                onClick={() => onNavigate('/explore/charts')}
                style={{
                  background: 'transparent',
                  border: '1px solid rgba(229, 229, 231, 0.14)',
                  borderRadius: 9999,
                  padding: '5px 14px',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Charts
              </button>
            </div>
            <div
              style={{
                backgroundColor: '#141416',
                border: '1px solid rgba(229, 229, 231, 0.08)',
                borderRadius: 10,
                padding: '6px 8px',
              }}
            >
              {trending.slice(0, 8).map((track, idx) => (
                <EncoreTrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queue={trending}
                  showCategory={isDesktop}
                  compact={!isDesktop}
                  onScholarPress={(slug) => onNavigate(`/scholar/${encodeURIComponent(slug)}`)}
                  onTrackLinkPress={(tr) => onNavigate(`/track/${encodeURIComponent(tr.id)}`)}
                  onOpenMenu={onOpenMenu}
                />
              ))}
              {homeLoading && trending.length === 0 ? (
                <div style={{ padding: 24, textAlign: 'center', color: LAWAIH_TOKENS.textSubdued, fontSize: 13 }}>
                  Loading verified trending recordings...
                </div>
              ) : null}
            </div>
          </section>

          {/* Section: Books */}
          {books.length > 0 ? (
            <section>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 14,
                }}
              >
                <h2 style={{ margin: 0, color: LAWAIH_TOKENS.textHeading, fontSize: 20, fontWeight: 800 }}>
                  Books highlights
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('/books')}
                  style={{
                    background: 'transparent',
                    border: '1px solid rgba(229, 229, 231, 0.14)',
                    borderRadius: 9999,
                    padding: '5px 14px',
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Browse library
                </button>
              </div>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isWide
                    ? 'repeat(5, minmax(0, 1fr))'
                    : isDesktop
                    ? 'repeat(4, minmax(0, 1fr))'
                    : 'repeat(2, minmax(0, 1fr))',
                  gap: 20,
                }}
              >
                {books.slice(0, isWide ? 5 : 4).map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    className="lawaih-borderless-card"
                    onClick={() => onNavigate(`/book/${encodeURIComponent(b.id)}`)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      backgroundColor: 'transparent',
                      border: 'none',
                      padding: 0,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        position: 'relative',
                        width: '100%',
                        aspectRatio: '3 / 4',
                        borderRadius: 8,
                        overflow: 'hidden',
                        marginBottom: 10,
                        backgroundColor: LAWAIH_TOKENS.bgSurface,
                      }}
                    >
                      <SmartArtwork
                        uri={b.cover_url}
                        title={b.title}
                        subtitle={b.author?.name}
                        categoryHint="books"
                        variant="book"
                        size={180}
                        fill
                        borderRadius={8}
                      />
                      <div
                        className="lawaih-art-scrim"
                        style={{
                          position: 'absolute',
                          inset: 0,
                          backgroundColor: 'rgba(10, 11, 12, 0.36)',
                          opacity: 0,
                          transition: 'opacity 160ms ease',
                          pointerEvents: 'none',
                        }}
                      />
                    </div>
                    <div
                      dir="auto"
                      style={{
                        color: LAWAIH_TOKENS.textHeading,
                        fontSize: 13.5,
                        fontWeight: 700,
                        lineHeight: 1.35,
                        unicodeBidi: 'plaintext',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {b.title}
                    </div>
                    <div
                      dir="auto"
                      style={{
                        color: LAWAIH_TOKENS.textSubdued,
                        fontSize: 12,
                        marginTop: 4,
                        unicodeBidi: 'plaintext',
                      }}
                    >
                      {b.language || 'Urdu'} · {b.author?.name || 'Classical Library'}
                    </div>
                  </button>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>
    );
  }

  // ==========================================================================
  // VIEW 2: NEW RELEASES (/explore/new-releases)
  // ==========================================================================
  if (mode === 'new-releases') {
    const filters: { id: typeof releaseFilter; label: string }[] = [
      { id: 'all', label: 'All' },
      { id: 'mushaf', label: 'Mushafs' },
      { id: 'series', label: 'Lecture Series' },
      { id: 'album', label: 'Albums' },
      { id: 'single', label: 'Singles' },
      { id: 'book', label: 'Books' },
    ];

    return (
      <div style={{ minHeight: '100%', backgroundColor: LAWAIH_TOKENS.bgCanvas, padding: pagePadding }}>
        <div style={{ maxWidth: 1280, margin: '0 auto' }}>
          {renderBreadcrumb('New releases')}
          <h1 style={{ margin: '0 0 16px', color: LAWAIH_TOKENS.textPrimary, fontSize: 28, fontWeight: 800 }}>
            New releases
          </h1>

          {/* Filter Chips */}
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 24 }}>
            {filters.map((f) => {
              const active = releaseFilter === f.id;
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setReleaseFilter(f.id)}
                  style={{
                    padding: '7px 14px',
                    borderRadius: 9999,
                    border: `1px solid ${active ? LAWAIH_TOKENS.accentPrimary : 'rgba(229, 229, 231, 0.1)'}`,
                    backgroundColor: active ? LAWAIH_TOKENS.accentPrimary : '#1C1D20',
                    color: active ? '#FFFFFF' : LAWAIH_TOKENS.textPrimary,
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {releasesLoading ? (
            <div style={{ padding: 40, textAlign: 'center', color: LAWAIH_TOKENS.textSubdued }}>
              Loading latest releases...
            </div>
          ) : (
            <>
              {newReleasesData.releases.length > 0 ? (
                <section style={{ marginBottom: 32 }}>
                  <h2 style={{ margin: '0 0 14px', color: LAWAIH_TOKENS.textPrimary, fontSize: 18, fontWeight: 700 }}>
                    Albums, Mushafs & Series
                  </h2>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isWide
                        ? 'repeat(6, minmax(0, 1fr))'
                        : isDesktop
                        ? 'repeat(4, minmax(0, 1fr))'
                        : 'repeat(2, minmax(0, 1fr))',
                      gap: 14,
                    }}
                  >
                    {newReleasesData.releases.map(renderReleaseCard)}
                  </div>
                </section>
              ) : null}

              {newReleasesData.singles.length > 0 ? (
                <section style={{ marginBottom: 32 }}>
                  <h2 style={{ margin: '0 0 14px', color: LAWAIH_TOKENS.textPrimary, fontSize: 18, fontWeight: 700 }}>
                    Recent Recordings
                  </h2>
                  <div
                    style={{
                      backgroundColor: '#141416',
                      border: '1px solid rgba(229, 229, 231, 0.08)',
                      borderRadius: 10,
                      padding: '6px 8px',
                    }}
                  >
                    {newReleasesData.singles.map((t, idx) => (
                      <EncoreTrackRow
                        key={t.id}
                        track={t}
                        index={idx}
                        queue={newReleasesData.singles}
                        showCategory={isDesktop}
                        compact={!isDesktop}
                        onScholarPress={(slug) => onNavigate(`/scholar/${encodeURIComponent(slug)}`)}
                        onTrackLinkPress={(tr) => onNavigate(`/track/${encodeURIComponent(tr.id)}`)}
                        onOpenMenu={onOpenMenu}
                      />
                    ))}
                  </div>
                </section>
              ) : null}

              {newReleasesData.books.length > 0 ? (
                <section>
                  <h2 style={{ margin: '0 0 14px', color: LAWAIH_TOKENS.textHeading, fontSize: 18, fontWeight: 700 }}>
                    Newly Added Books
                  </h2>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isWide
                        ? 'repeat(5, minmax(0, 1fr))'
                        : isDesktop
                        ? 'repeat(4, minmax(0, 1fr))'
                        : 'repeat(2, minmax(0, 1fr))',
                      gap: 20,
                    }}
                  >
                    {newReleasesData.books.map((b) => (
                      <button
                        key={b.id}
                        type="button"
                        className="lawaih-borderless-card"
                        onClick={() => onNavigate(`/book/${encodeURIComponent(b.id)}`)}
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          backgroundColor: 'transparent',
                          border: 'none',
                          padding: 0,
                          textAlign: 'left',
                          cursor: 'pointer',
                        }}
                      >
                        <div
                          style={{
                            position: 'relative',
                            width: '100%',
                            aspectRatio: '3 / 4',
                            borderRadius: 8,
                            overflow: 'hidden',
                            marginBottom: 10,
                            backgroundColor: LAWAIH_TOKENS.bgSurface,
                          }}
                        >
                          <SmartArtwork
                            uri={b.cover_url}
                            title={b.title}
                            subtitle={b.author?.name}
                            categoryHint="books"
                            variant="book"
                            size={180}
                            fill
                            borderRadius={8}
                          />
                          <div
                            className="lawaih-art-scrim"
                            style={{
                              position: 'absolute',
                              inset: 0,
                              backgroundColor: 'rgba(10, 11, 12, 0.36)',
                              opacity: 0,
                              transition: 'opacity 160ms ease',
                              pointerEvents: 'none',
                            }}
                          />
                        </div>
                        <div
                          dir="auto"
                          style={{
                            color: LAWAIH_TOKENS.textHeading,
                            fontSize: 13.5,
                            fontWeight: 700,
                            unicodeBidi: 'plaintext',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                          }}
                        >
                          {b.title}
                        </div>
                        <div
                          dir="auto"
                          style={{
                            color: LAWAIH_TOKENS.textSubdued,
                            fontSize: 12,
                            marginTop: 4,
                            unicodeBidi: 'plaintext',
                          }}
                        >
                          {b.language || 'Urdu'} · {b.author?.name || 'Classical Library'}
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              ) : null}
            </>
          )}
        </div>
      </div>
    );
  }

  // ==========================================================================
  // VIEW 3: CHARTS (/explore/charts)
  // ==========================================================================
  if (mode === 'charts') {
    const playAllChartTracks = () => {
      if (chartTrackItems.length === 0) return;
      const list = chartTrackItems.map((c) => c.track);
      playTrack(list[0], list);
    };

    return (
      <div style={{ minHeight: '100%', backgroundColor: LAWAIH_TOKENS.bgCanvas, padding: pagePadding }}>
        <div style={{ maxWidth: 1120, margin: '0 auto' }}>
          {renderBreadcrumb('Charts')}

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 16,
              marginBottom: 20,
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                <h1 style={{ margin: 0, color: LAWAIH_TOKENS.textPrimary, fontSize: 28, fontWeight: 800 }}>
                  Charts
                </h1>
                {chartCountry !== 'GLOBAL' && chartIsGlobalFallback ? (
                  <span
                    style={{
                      padding: '3px 10px',
                      borderRadius: 9999,
                      border: '1px solid rgba(111, 179, 179, 0.28)',
                      backgroundColor: 'rgba(52, 136, 136, 0.14)',
                      color: LAWAIH_TOKENS.accentPrimaryHover,
                      fontSize: 11.5,
                      fontWeight: 700,
                    }}
                  >
                    Showing Global fallback
                  </span>
                ) : null}
              </div>
              <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 13, marginTop: 4 }}>
                Automated Ahl-us-Sunnah listening rankings updated every 6 hours
              </div>
            </div>

            {/* Country Selector + Play Top Chart */}
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <select
                aria-label="Select chart region"
                value={chartCountry}
                onChange={(e) => setChartCountry(e.target.value)}
                style={{
                  height: 36,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: '1px solid rgba(229, 229, 231, 0.14)',
                  backgroundColor: '#1C1D20',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  outline: 'none',
                }}
              >
                {chartCountries.map((c) => (
                  <option key={c.code} value={c.code} style={{ backgroundColor: '#1C1D20', color: LAWAIH_TOKENS.textPrimary }}>
                    {c.label}
                  </option>
                ))}
              </select>

              {chartType === 'tracks' && chartTrackItems.length > 0 ? (
                <button
                  type="button"
                  onClick={playAllChartTracks}
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: LAWAIH_TOKENS.accentPrimary,
                    color: '#FFFFFF',
                    fontSize: 13,
                    fontWeight: 700,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    cursor: 'pointer',
                  }}
                >
                  <Ionicons name="play" size={14} color="#FFFFFF" />
                  <span>Play chart</span>
                </button>
              ) : null}
            </div>
          </div>

          {/* Controls Bar: Period (Daily|Weekly|Monthly) + Entity (Top Tracks | Top Creators) */}
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              marginBottom: 20,
            }}
          >
            <div
              style={{
                display: 'inline-flex',
                backgroundColor: '#1C1D20',
                border: '1px solid rgba(229, 229, 231, 0.08)',
                borderRadius: 9999,
                padding: 3,
                gap: 2,
              }}
            >
              {(['daily', 'weekly', 'monthly'] as const).map((p) => {
                const active = chartPeriod === p;
                return (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setChartPeriod(p)}
                    style={{
                      padding: '6px 14px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: active ? LAWAIH_TOKENS.accentPrimary : 'transparent',
                      color: active ? '#FFFFFF' : LAWAIH_TOKENS.textSecondary,
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      textTransform: 'capitalize',
                    }}
                  >
                    {p}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'inline-flex', gap: 8 }}>
              {[
                { id: 'tracks' as const, label: 'Top 100 Tracks' },
                { id: 'creators' as const, label: 'Top Creators' },
              ].map((t) => {
                const active = chartType === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setChartType(t.id)}
                    style={{
                      padding: '6px 14px',
                      borderRadius: 9999,
                      border: `1px solid ${active ? LAWAIH_TOKENS.accentPrimaryHover : 'rgba(229, 229, 231, 0.1)'}`,
                      backgroundColor: active ? 'rgba(52, 136, 136, 0.2)' : '#1C1D20',
                      color: active ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.textSubdued,
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Chart Body */}
          <div
            style={{
              backgroundColor: '#141416',
              border: '1px solid rgba(229, 229, 231, 0.08)',
              borderRadius: 12,
              overflow: 'hidden',
            }}
          >
            {chartsLoading ? (
              <div style={{ padding: 40, textAlign: 'center', color: LAWAIH_TOKENS.textSubdued, fontSize: 13 }}>
                Loading {chartPeriod} charts...
              </div>
            ) : chartType === 'tracks' ? (
              chartTrackItems.length === 0 ? (
                <div style={{ padding: 48, textAlign: 'center', color: LAWAIH_TOKENS.textSubdued, fontSize: 13.5 }}>
                  No ranked tracks available for this window yet. Try switching region to Global.
                </div>
              ) : (
                chartTrackItems.map((entry) => {
                  const t = entry.track;
                  const isActive = playback.currentTrack?.id === t.id;
                  const deltaColor =
                    entry.rank_delta > 0 ? LAWAIH_TOKENS.accentPrimaryHover : entry.rank_delta < 0 ? LAWAIH_TOKENS.textSubdued : '#5E6666';
                  const deltaGlyph =
                    entry.rank_delta > 0 ? `▲ ${entry.rank_delta}` : entry.rank_delta < 0 ? `▼ ${Math.abs(entry.rank_delta)}` : '•';

                  return (
                    <div
                      key={`${entry.rank}-${t.id}`}
                      onClick={() => playTrack(t, chartTrackItems.map((x) => x.track))}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                        padding: '10px 14px',
                        borderBottom: '1px solid rgba(229, 229, 231, 0.06)',
                        backgroundColor: isActive ? 'rgba(52, 136, 136, 0.12)' : 'transparent',
                        cursor: 'pointer',
                      }}
                      onMouseEnter={(e) => {
                        if (!isActive) e.currentTarget.style.backgroundColor = '#1C1D20';
                      }}
                      onMouseLeave={(e) => {
                        if (!isActive) e.currentTarget.style.backgroundColor = 'transparent';
                      }}
                    >
                      {/* Rank + Delta */}
                      <div
                        style={{
                          ...TABULAR_NUMS_STYLE,
                          width: 46,
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <span
                          style={{
                            color: isActive ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textPrimary,
                            fontSize: 14,
                            fontWeight: 800,
                          }}
                        >
                          {entry.rank}
                        </span>
                        <span style={{ color: deltaColor, fontSize: 10.5, fontWeight: 700 }}>
                          {deltaGlyph}
                        </span>
                      </div>

                      {/* Artwork */}
                      <div style={{ width: 44, height: 44, borderRadius: 6, overflow: 'hidden', flexShrink: 0 }}>
                        <SmartArtwork
                          uri={t.cover_url || t.reciter?.avatar_url}
                          title={t.title}
                          subtitle={t.reciter?.name}
                          categoryHint={t.category?.slug || t.category_slug}
                          size={44}
                          borderRadius={6}
                        />
                      </div>

                      {/* Track Title & Creator */}
                      <div style={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
                        <div
                          dir="auto"
                          style={{
                            color: isActive ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textPrimary,
                            fontSize: 14,
                            fontWeight: 600,
                            textAlign: 'left',
                            unicodeBidi: 'plaintext',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {t.title}
                        </div>
                        <div
                          style={{
                            color: LAWAIH_TOKENS.textSubdued,
                            fontSize: 12,
                            marginTop: 2,
                            textAlign: 'left',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {t.reciter?.name || 'Taffarus'}
                          {t.category?.name ? ` · ${t.category.name}` : ''}
                        </div>
                      </div>

                      {/* Duration */}
                      {isDesktop ? (
                        <span
                          style={{
                            ...TABULAR_NUMS_STYLE,
                            color: LAWAIH_TOKENS.textSubdued,
                            fontSize: 12.5,
                            flexShrink: 0,
                          }}
                        >
                          {formatDuration(t.duration_sec, Boolean(t.is_live_stream))}
                        </span>
                      ) : null}

                      {/* Unified ⋮ Menu */}
                      <button
                        type="button"
                        aria-label={`More options for ${t.title}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          onOpenMenu(t, { x: rect.right, y: rect.bottom });
                        }}
                        style={{
                          width: 32,
                          height: 32,
                          borderRadius: '50%',
                          border: 'none',
                          background: 'transparent',
                          color: LAWAIH_TOKENS.textSubdued,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          flexShrink: 0,
                        }}
                      >
                        <Ionicons name="ellipsis-vertical" size={16} color="currentColor" />
                      </button>
                    </div>
                  );
                })
              )
            ) : chartCreatorItems.length === 0 ? (
              <div style={{ padding: 48, textAlign: 'center', color: LAWAIH_TOKENS.textSubdued, fontSize: 13.5 }}>
                No ranked scholars available for this region yet. Try switching region to Global.
              </div>
            ) : (
              chartCreatorItems.map((entry) => {
                const c = entry.creator;
                const roleLabel = getScholarRoleLabel(resolveScholarRole(c));
                const avatar = getCanonicalScholarAvatar(c);
                return (
                  <button
                    key={`${entry.rank}-${c.id}`}
                    type="button"
                    onClick={() => onNavigate(`/scholar/${encodeURIComponent(c.slug || slugifyLabel(c.name))}`)}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 14,
                      padding: '12px 16px',
                      border: 'none',
                      borderBottom: '1px solid rgba(229, 229, 231, 0.06)',
                      backgroundColor: 'transparent',
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.backgroundColor = '#1C1D20';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.backgroundColor = 'transparent';
                    }}
                  >
                    <span
                      style={{
                        ...TABULAR_NUMS_STYLE,
                        width: 34,
                        textAlign: 'center',
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 14,
                        fontWeight: 800,
                        flexShrink: 0,
                      }}
                    >
                      {entry.rank}
                    </span>
                    <div style={{ width: 46, height: 46, borderRadius: '50%', overflow: 'hidden', flexShrink: 0 }}>
                      <SmartArtwork
                        uri={avatar}
                        title={c.name}
                        categoryHint={c.slug}
                        variant="scholar"
                        isPortrait
                        size={46}
                        borderRadius={23}
                      />
                    </div>
                    <div style={{ minWidth: 0, flex: 1 }}>
                      <div
                        style={{
                          color: LAWAIH_TOKENS.textPrimary,
                          fontSize: 14.5,
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {c.name}
                      </div>
                      <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 12, marginTop: 2 }}>
                        {roleLabel}
                        {c.monthly_listeners_display ? ` · ${c.monthly_listeners_display}` : ''}
                      </div>
                    </div>
                    <Ionicons name="chevron-forward" size={17} color={LAWAIH_TOKENS.textSubdued} />
                  </button>
                );
              })
            )}
          </div>
        </div>
      </div>
    );
  }

  // ==========================================================================
  // VIEW 4: ALL MOODS & GENRES (/explore/moods)
  // ==========================================================================
  if (mode === 'moods') {
    const groups: { title: string; items: ExploreTag[] }[] = [
      { title: 'Moods & Spiritual States', items: groupedTags.mood },
      { title: 'Islamic Occasions', items: groupedTags.occasion },
      { title: 'Genres & Categories', items: groupedTags.genre },
      { title: 'Languages', items: groupedTags.language },
    ];

    return (
      <div style={{ minHeight: '100%', backgroundColor: LAWAIH_TOKENS.bgCanvas, padding: pagePadding }}>
        <div style={{ maxWidth: 1200, margin: '0 auto' }}>
          {renderBreadcrumb('Moods & genres')}
          <h1 style={{ margin: '0 0 24px', color: LAWAIH_TOKENS.textPrimary, fontSize: 28, fontWeight: 800 }}>
            Moods & genres
          </h1>

          {groups.map((grp) => (
            <section key={grp.title} style={{ marginBottom: 28 }}>
              <h2 style={{ margin: '0 0 12px', color: LAWAIH_TOKENS.textPrimary, fontSize: 17, fontWeight: 700 }}>
                {grp.title}
              </h2>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isWide
                    ? 'repeat(4, minmax(0, 1fr))'
                    : isDesktop
                    ? 'repeat(3, minmax(0, 1fr))'
                    : 'repeat(2, minmax(0, 1fr))',
                  gap: 10,
                }}
              >
                {grp.items.map(renderMoodTile)}
              </div>
            </section>
          ))}
        </div>
      </div>
    );
  }

  // ==========================================================================
  // VIEW 5: MOOD DETAIL (/explore/moods/:slug)
  // ==========================================================================
  const tag = moodDetail?.tag || DEFAULT_EXPLORE_TAGS.find((t) => t.slug === moodSlug);
  const moodTracks = moodDetail?.tracks || [];

  return (
    <div style={{ minHeight: '100%', backgroundColor: LAWAIH_TOKENS.bgCanvas, padding: pagePadding }}>
      <div style={{ maxWidth: 1120, margin: '0 auto' }}>
        {renderBreadcrumb(tag?.label || moodSlug || 'Mood')}

        {/* Minimal Editorial Mood Header */}
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 16,
            padding: '20px 22px',
            backgroundColor: '#141416',
            border: '1px solid rgba(229, 229, 231, 0.08)',
            borderLeft: `4px solid ${tag?.accent_hex || LAWAIH_TOKENS.accentPrimary}`,
            borderRadius: 12,
            marginBottom: 22,
          }}
        >
          <div>
            <div
              style={{
                color: LAWAIH_TOKENS.accentPrimaryHover,
                fontSize: 11.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: 0.9,
              }}
            >
              {tag?.group_type || 'Curated'}
            </div>
            <h1 style={{ margin: '4px 0 4px', color: LAWAIH_TOKENS.textPrimary, fontSize: 26, fontWeight: 800 }}>
              {tag?.label || moodSlug}
            </h1>
            <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 13 }}>
              {moodTracks.length} verified Ahl-us-Sunnah recordings
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <button
              type="button"
              disabled={moodTracks.length === 0}
              onClick={() => moodTracks[0] && playTrack(moodTracks[0], moodTracks)}
              style={{
                height: 38,
                padding: '0 18px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: LAWAIH_TOKENS.accentPrimary,
                color: '#FFFFFF',
                fontSize: 13.5,
                fontWeight: 700,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                cursor: moodTracks.length > 0 ? 'pointer' : 'default',
              }}
            >
              <Ionicons name="play" size={15} color="#FFFFFF" />
              <span>Play all</span>
            </button>
            <button
              type="button"
              disabled={moodTracks.length === 0}
              onClick={() => moodTracks[0] && startTrackMix(moodTracks[0])}
              style={{
                height: 38,
                padding: '0 16px',
                borderRadius: 9999,
                border: '1px solid rgba(229, 229, 231, 0.14)',
                backgroundColor: '#1C1D20',
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 13,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                cursor: moodTracks.length > 0 ? 'pointer' : 'default',
              }}
            >
              <Ionicons name="radio-outline" size={15} color={LAWAIH_TOKENS.accentPrimaryHover} />
              <span>Start mix</span>
            </button>
          </div>
        </div>

        <div
          style={{
            backgroundColor: '#141416',
            border: '1px solid rgba(229, 229, 231, 0.08)',
            borderRadius: 12,
            padding: '6px 8px',
          }}
        >
          {moodLoading ? (
            <div style={{ padding: 36, textAlign: 'center', color: LAWAIH_TOKENS.textSubdued, fontSize: 13 }}>
              Loading curated tracks...
            </div>
          ) : moodTracks.length === 0 ? (
            <div style={{ padding: 36, textAlign: 'center', color: LAWAIH_TOKENS.textSubdued, fontSize: 13 }}>
              No verified tracks tagged for this collection yet.
            </div>
          ) : (
            moodTracks.map((track, idx) => (
              <EncoreTrackRow
                key={track.id}
                track={track}
                index={idx}
                queue={moodTracks}
                showCategory={isDesktop}
                compact={!isDesktop}
                onScholarPress={(slug) => onNavigate(`/scholar/${encodeURIComponent(slug)}`)}
                onTrackLinkPress={(tr) => onNavigate(`/track/${encodeURIComponent(tr.id)}`)}
                onOpenMenu={onOpenMenu}
              />
            ))
          )}
        </div>
      </div>
    </div>
  );
};
