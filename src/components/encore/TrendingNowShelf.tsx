import React, { useEffect, useMemo, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Track } from '../../types/catalog';
import { LAWAIH_TOKENS, TABULAR_NUMS_STYLE } from '../../theme/tokens';
import { useLawaih } from '../../context/LawaihContext';
import { formatDuration } from '../../utils/formatDuration';
import { isRtlText } from '../../constants/encoreTheme';
import { SmartArtwork } from '../SmartArtwork';
import { EqualizerBars } from './EqualizerBars';

interface TrendingNowShelfProps {
  tracks: Track[];
  loading?: boolean;
  currentTrackId?: string | null;
  isPlaying: boolean;
  onPlayTrack: (track: Track, queue: Track[]) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

function formatPlaysLabel(playCount?: number | null): string | null {
  const n = Number(playCount);
  if (!Number.isFinite(n) || n <= 0) return null;
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M plays`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, '')}K plays`;
  return `${Math.round(n)} plays`;
}

export const TrendingNowShelf: React.FC<TrendingNowShelfProps> = ({
  tracks,
  loading = false,
  currentTrackId,
  isPlaying,
  onPlayTrack,
  onOpenMenu,
}) => {
  const { width } = useWindowDimensions();
  const { showToast } = useLawaih();
  const isMobile = width < 768;
  const cols = width >= 1200 ? 3 : width >= 768 ? 2 : 1;
  const rows = 4;
  const perPage = cols * rows;

  const [page, setPage] = useState(0);

  const pages = useMemo(() => {
    const out: Track[][] = [];
    for (let i = 0; i < tracks.length; i += perPage) {
      out.push(tracks.slice(i, i + perPage));
    }
    return out;
  }, [tracks, perPage]);

  const totalPages = pages.length;

  useEffect(() => {
    if (page >= totalPages && totalPages > 0) {
      setPage(0);
    }
  }, [page, totalPages]);

  const visibleTracks = pages[page] || [];

  const renderRow = (track: Track) => {
    const isActive = currentTrackId === track.id;
    const isActivePlaying = isActive && isPlaying;
    const creatorName = track.reciter?.name || 'Taffarus';
    const playsOrDur =
      formatPlaysLabel(track.play_count) ||
      (track.duration_sec > 0 ? formatDuration(track.duration_sec, false) : null);
    const catLabel = track.category?.name || null;
    const metaLine = [creatorName, playsOrDur, catLabel].filter(Boolean).join(' · ');
    const rtl = isRtlText(track.title);

    return (
      <div
        key={track.id}
        role="button"
        tabIndex={0}
        className="lawaih-trending-row"
        onClick={() => onPlayTrack(track, tracks)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPlayTrack(track, tracks);
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          onOpenMenu(track, { x: e.clientX, y: e.clientY });
        }}
        style={{
          height: 60,
          padding: '6px 8px',
          borderRadius: 6,
          display: 'flex',
          alignItems: 'center',
          cursor: 'pointer',
          boxSizing: 'border-box',
          minWidth: 0,
          backgroundColor: isActive ? LAWAIH_TOKENS.bgSurfaceHover : 'transparent',
          transition: 'background-color 140ms ease',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: 48,
            height: 48,
            borderRadius: 6,
            overflow: 'hidden',
            flexShrink: 0,
            backgroundColor: LAWAIH_TOKENS.bgSurface,
          }}
        >
          <SmartArtwork
            uri={track.cover_url}
            scholarAvatarUri={track.reciter?.avatar_url}
            seedId={track.id}
            variant="track"
            title={track.title}
            subtitle={creatorName}
            categoryHint={track.category?.slug || track.category_slug}
            size={48}
            borderRadius={6}
          />
          <div
            className="lawaih-trending-scrim"
            style={{
              position: 'absolute',
              inset: 0,
              backgroundColor: 'rgba(0, 0, 0, 0.58)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              opacity: isActive ? 1 : 0,
              transition: 'opacity 140ms ease',
              zIndex: 2,
            }}
          >
            {isActivePlaying ? (
              <EqualizerBars color={LAWAIH_TOKENS.accentPrimaryHover} />
            ) : (
              <Ionicons
                name="play"
                size={20}
                color={LAWAIH_TOKENS.accentPrimary}
                style={{ marginLeft: 2 }}
              />
            )}
          </div>
        </div>

        <div style={{ minWidth: 0, flex: 1, marginLeft: 12 }}>
          <div
            dir="auto"
            title={track.title}
            style={{
              fontSize: 14,
              fontWeight: 600,
              lineHeight: rtl ? 1.4 : 1.25,
              color: isActive ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textPrimary,
              unicodeBidi: 'plaintext',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              textAlign: rtl ? 'right' : 'left',
            }}
          >
            {track.title}
          </div>
          <div
            dir="auto"
            style={{
              ...TABULAR_NUMS_STYLE,
              fontSize: 12.5,
              lineHeight: 1.35,
              color: LAWAIH_TOKENS.textSubdued,
              unicodeBidi: 'plaintext',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              marginTop: 2,
            }}
          >
            {metaLine}
          </div>
        </div>

        <button
          type="button"
          className="lawaih-trending-more"
          aria-label={`More options for ${track.title}`}
          onClick={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            onOpenMenu(track, { x: rect.right, y: rect.bottom });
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
            marginLeft: 4,
            opacity: 0,
            transition: 'opacity 140ms ease, color 140ms ease',
          }}
        >
          <Ionicons name="ellipsis-vertical" size={16} color="currentColor" />
        </button>
      </div>
    );
  };

  if (Platform.OS === 'web') {
    if (!loading && tracks.length === 0) return null;

    return (
      <section aria-label="Trending Now" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ minWidth: 0 }}>
            <h2
              style={{
                margin: 0,
                fontSize: 22,
                fontWeight: 700,
                letterSpacing: '-0.02em',
                lineHeight: 1.25,
                color: LAWAIH_TOKENS.textHeading,
              }}
            >
              Trending Now
            </h2>
            <div
              style={{
                fontSize: 13,
                color: LAWAIH_TOKENS.textSubdued,
                marginTop: 2,
              }}
            >
              Most played &amp; searched across Taffarus
            </div>
          </div>

          {tracks.length > 0 ? (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
              <button
                type="button"
                className="lawaih-play-all-btn"
                onClick={() => {
                  onPlayTrack(tracks[0], tracks);
                  showToast(`Playing Trending Mix · ${tracks.length} tracks queued`);
                }}
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 9999,
                  background: 'transparent',
                  border: '1px solid rgba(229, 229, 231, 0.18)',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  cursor: 'pointer',
                  transition: 'background-color 150ms ease',
                }}
              >
                Play all
              </button>

              {!isMobile && totalPages > 1 ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <button
                    type="button"
                    aria-label="Previous Trending Now page"
                    disabled={page <= 0}
                    onClick={() => setPage((p) => Math.max(0, p - 1))}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      backgroundColor: LAWAIH_TOKENS.bgSurface,
                      border: '1px solid rgba(229, 229, 231, 0.08)',
                      color: LAWAIH_TOKENS.textPrimary,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: page <= 0 ? 'default' : 'pointer',
                    }}
                  >
                    <Ionicons name="chevron-back" size={16} color="currentColor" />
                  </button>
                  <button
                    type="button"
                    aria-label="Next Trending Now page"
                    disabled={page >= totalPages - 1}
                    onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
                    style={{
                      width: 32,
                      height: 32,
                      borderRadius: '50%',
                      backgroundColor: LAWAIH_TOKENS.bgSurface,
                      border: '1px solid rgba(229, 229, 231, 0.08)',
                      color: LAWAIH_TOKENS.textPrimary,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: page >= totalPages - 1 ? 'default' : 'pointer',
                    }}
                  >
                    <Ionicons name="chevron-forward" size={16} color="currentColor" />
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>

        {loading && tracks.length === 0 ? (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              columnGap: cols === 3 ? 20 : 16,
              rowGap: 4,
            }}
          >
            {Array.from({ length: perPage }).map((_, idx) => (
              <div
                key={idx}
                className="encore-skeleton"
                style={{ height: 60, borderRadius: 6 }}
              />
            ))}
          </div>
        ) : isMobile ? (
          <div
            className="encore-no-scrollbar"
            style={{
              display: 'flex',
              flexDirection: 'row',
              overflowX: 'auto',
              scrollSnapType: 'x mandatory',
              gap: 12,
            }}
          >
            {pages.map((pg, idx) => (
              <div
                key={`page-${idx}`}
                style={{
                  flex: '0 0 100%',
                  scrollSnapAlign: 'start',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                  minWidth: 0,
                }}
              >
                {pg.map(renderRow)}
              </div>
            ))}
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
              gridTemplateRows: 'repeat(4, 60px)',
              gridAutoFlow: 'column',
              columnGap: cols === 3 ? 20 : 16,
              rowGap: 4,
            }}
          >
            {visibleTracks.map(renderRow)}
          </div>
        )}
      </section>
    );
  }

  // Native fallback
  if (tracks.length === 0) return null;
  return (
    <View style={nativeStyles.section}>
      <Text style={nativeStyles.heading}>Trending Now</Text>
      {tracks.slice(0, 6).map((track) => (
        <TouchableOpacity
          key={track.id}
          style={nativeStyles.row}
          onPress={() => onPlayTrack(track, tracks)}
        >
          <SmartArtwork
            uri={track.cover_url || track.reciter?.avatar_url}
            title={track.title}
            size={48}
            borderRadius={4}
          />
          <View style={nativeStyles.meta}>
            <Text style={nativeStyles.title} numberOfLines={1}>
              {track.title}
            </Text>
            <Text style={nativeStyles.sub} numberOfLines={1}>
              {track.reciter?.name || 'Taffarus'}
            </Text>
          </View>
        </TouchableOpacity>
      ))}
    </View>
  );
};

const nativeStyles = StyleSheet.create({
  section: { gap: 8 },
  heading: {
    color: LAWAIH_TOKENS.textHeading,
    fontSize: 20,
    fontWeight: '700',
  },
  row: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  meta: { flex: 1, minWidth: 0 },
  title: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  sub: {
    color: LAWAIH_TOKENS.textSubdued,
    fontSize: 12.5,
  },
});
