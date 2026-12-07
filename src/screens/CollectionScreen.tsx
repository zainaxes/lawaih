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
  formatCollectionDuration,
  formatTrackDuration,
  getDominantAccent,
  isRtlText,
  slugifyLabel,
} from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { fetchTrackByIdOrSlug, searchTracksPaginated } from '../services/catalogService';
import { encodeSharedPlaylist } from '../services/playlistShare';
import { Track } from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { CoverMosaic } from '../components/encore/CoverMosaic';
import { EncoreTrackRow } from '../components/encore/EncoreTrackRow';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { Z_INDEX } from '../theme/zIndex';

interface CollectionScreenProps {
  mode: 'collection' | 'playlist' | 'track';
  slugOrId: string;
  startSec?: number;
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

export const CollectionScreen: React.FC<CollectionScreenProps> = ({
  mode,
  slugOrId,
  startSec,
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
    togglePlayPause,
    playlists,
    renamePlaylist,
    updatePlaylistMeta,
    deletePlaylist,
    startTrackMix,
    likedTrackIds,
    toggleLike,
    startDownload,
    downloads,
    showToast,
  } = useLawaih();

  const [filterQuery, setFilterQuery] = useState('');
  const [editingName, setEditingName] = useState(false);
  const [draftName, setDraftName] = useState('');
  const [hydratedTrack, setHydratedTrack] = useState<Track | null>(null);
  const [relatedRemoteTracks, setRelatedRemoteTracks] = useState<Track[]>([]);
  const [hydratingTrack, setHydratingTrack] = useState(false);

  const allTracks = catalog?.tracks || [];

  const cachedTrackMatch = useMemo(() => {
    if (mode !== 'track') return null;
    const fromAll =
      allTracks.find((t) => t.id === slugOrId) ||
      allTracks.find((t) => slugifyLabel(t.title) === slugOrId.toLowerCase());
    if (fromAll) return fromAll;
    const fromDl = downloads.find((d) => d.trackId === slugOrId);
    return fromDl?.track || null;
  }, [mode, slugOrId, allTracks, downloads]);

  useEffect(() => {
    let active = true;
    if (mode !== 'track' || cachedTrackMatch || !slugOrId.trim()) {
      setHydratedTrack(null);
      setRelatedRemoteTracks([]);
      setHydratingTrack(false);
      return;
    }

    setHydratingTrack(true);
    fetchTrackByIdOrSlug(slugOrId, catalog)
      .then(async (found) => {
        if (!active) return;
        setHydratedTrack(found);
        if (found?.reciter_id) {
          const rel = await searchTracksPaginated({
            reciterId: found.reciter_id,
            limit: 24,
            offset: 0,
            snapshot: catalog,
          }).catch(() => ({ tracks: [], hasMore: false }));
          if (active) setRelatedRemoteTracks(rel.tracks);
        } else if (active) {
          setRelatedRemoteTracks([]);
        }
      })
      .catch(() => {
        if (active) {
          setHydratedTrack(null);
          setRelatedRemoteTracks([]);
        }
      })
      .finally(() => {
        if (active) setHydratingTrack(false);
      });

    return () => {
      active = false;
    };
  }, [mode, slugOrId, cachedTrackMatch, catalog]);

  const resolved = useMemo(() => {
    const tracksById = new Map<string, Track>();
    allTracks.forEach((t) => tracksById.set(t.id, t));
    downloads.forEach((d) => tracksById.set(d.trackId, d.track));
    if (hydratedTrack) tracksById.set(hydratedTrack.id, hydratedTrack);
    relatedRemoteTracks.forEach((t) => tracksById.set(t.id, t));

    if (mode === 'playlist') {
      const pl = playlists.find((p) => p.id === slugOrId);
      if (!pl) return null;
      const items = pl.trackIds
        .map((id) => tracksById.get(id))
        .filter((t): t is Track => Boolean(t));
      return {
        kicker: 'Playlist',
        title: pl.name,
        subtitle: `Your Library · ${items.length} ${items.length === 1 ? 'track' : 'tracks'}`,
        tracks: items,
        cover: null as string | null,
        useMosaic: true,
        playlistId: pl.id,
        primaryTrack: items[0] || null,
      };
    }

    if (mode === 'track') {
      const target =
        cachedTrackMatch ||
        (hydratedTrack &&
        (hydratedTrack.id === slugOrId ||
          slugifyLabel(hydratedTrack.title) === slugOrId.toLowerCase())
          ? hydratedTrack
          : null);
      if (!target) return null;
      const pool = Array.from(tracksById.values());
      const related = pool.filter(
        (t) =>
          t.id !== target.id &&
          (t.reciter_id === target.reciter_id ||
            (t.album_or_collection && t.album_or_collection === target.album_or_collection))
      );
      const items = [target, ...related.slice(0, 24)];
      return {
        kicker: target.category?.name || 'Single Recording',
        title: target.title,
        subtitle: `${target.reciter?.name || 'Lawaih'} · ${target.album_or_collection || 'Verified Ahl-us-Sunnah'}`,
        tracks: items,
        cover: target.cover_url || target.reciter?.avatar_url || null,
        useMosaic: false,
        playlistId: null as string | null,
        primaryTrack: target,
      };
    }

    // Collection / Series mode
    const clean = slugOrId.toLowerCase();
    const matched = allTracks.filter(
      (t) => slugifyLabel(t.album_or_collection || '') === clean
    );
    const items =
      matched.length > 0
        ? matched
        : allTracks.filter(
            (t) => (t.category?.slug || '').toLowerCase() === clean
          );
    if (items.length === 0) return null;
    const title = items[0].album_or_collection || items[0].category?.name || slugOrId;
    return {
      kicker: 'Series & Collection',
      title,
      subtitle: `${items[0].reciter?.name || 'Lawaih'} · ${items.length} ${items.length === 1 ? 'track' : 'tracks'}`,
      tracks: items,
      cover: items[0].cover_url || items[0].reciter?.avatar_url || null,
      useMosaic: false,
      playlistId: null as string | null,
      primaryTrack: items[0],
    };
  }, [mode, slugOrId, allTracks, downloads, playlists, cachedTrackMatch, hydratedTrack, relatedRemoteTracks]);

  const filteredTracks = useMemo(() => {
    if (!resolved) return [];
    const q = filterQuery.trim().toLowerCase();
    if (!q) return resolved.tracks;
    return resolved.tracks.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        (t.reciter?.name || '').toLowerCase().includes(q) ||
        (t.category?.name || '').toLowerCase().includes(q)
    );
  }, [resolved, filterQuery]);

  if (!resolved) {
    if (hydratingTrack || isCatalogLoading) {
      if (Platform.OS === 'web') {
        return (
          <div style={{ minHeight: '100%', backgroundColor: ENCORE.bgBase, padding: isDesktop ? 24 : 16 }}>
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 20, marginBottom: 28 }}>
              <div className="encore-skeleton" style={{ width: isDesktop ? 192 : 120, height: isDesktop ? 192 : 120, borderRadius: 6 }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="encore-skeleton" style={{ width: 120, height: 14, borderRadius: 4 }} />
                <div className="encore-skeleton" style={{ width: '60%', height: 34, borderRadius: 6 }} />
                <div className="encore-skeleton" style={{ width: '35%', height: 14, borderRadius: 4 }} />
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="encore-skeleton" style={{ height: 56, borderRadius: 4 }} />
              ))}
            </div>
          </div>
        );
      }
      return (
        <View style={[styles.nativeContainer, { padding: 24 }]}>
          <Text style={{ color: ENCORE.textSecondary }}>Loading...</Text>
        </View>
      );
    }

    if (Platform.OS === 'web') {
      return (
        <div
          style={{
            minHeight: '100%',
            backgroundColor: ENCORE.bgBase,
            padding: 32,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 14,
          }}
        >
          <div style={{ color: ENCORE.textPrimary, fontSize: 20, fontWeight: 700 }}>
            {mode === 'track' ? 'Recording not found' : 'Collection not found'}
          </div>
          <div style={{ color: ENCORE.textSecondary, fontSize: 14 }}>
            This item may have been removed or the link is no longer valid.
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            style={{
              height: 36,
              padding: '0 18px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: ENCORE.textPrimary,
              color: ENCORE.bgBlack,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Back to Home
          </button>
        </div>
      );
    }

    return (
      <View style={[styles.nativeContainer, { padding: 24 }]}>
        <Text style={{ color: ENCORE.textSecondary }}>Collection not found.</Text>
      </View>
    );
  }

  const accent = getDominantAccent(resolved.title);
  const totalSec = resolved.tracks.reduce((sum, t) => sum + (t.duration_sec || 0), 0);
  const isPlayingHere =
    playback.isPlaying &&
    resolved.tracks.some((t) => t.id === playback.currentTrack?.id);

  const primaryLiked = resolved.primaryTrack
    ? likedTrackIds.includes(resolved.primaryTrack.id)
    : false;

  const handlePlayAll = () => {
    if (filteredTracks.length === 0) return;
    if (isPlayingHere) {
      togglePlayPause();
    } else {
      const startMs = mode === 'track' && startSec && startSec > 0 ? startSec * 1000 : 0;
      playTrack(filteredTracks[0], filteredTracks, startMs);
    }
  };

  const handleSharePlaylist = async () => {
    if (!resolved.playlistId || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const pl = playlists.find((p) => p.id === resolved.playlistId);
    if (!pl) return;
    if (pl.trackIds.length === 0) {
      showToast('Add at least one track before sharing');
      return;
    }
    const { encoded } = encodeSharedPlaylist(pl);
    const shareUrl = `${window.location.origin}/?playlist=${encoded}`;
    if (typeof navigator !== 'undefined' && typeof (navigator as any).share === 'function') {
      try {
        await (navigator as any).share({
          title: `${pl.name} — Lawaih Playlist`,
          text: `Listen to "${pl.name}" free on Lawaih`,
          url: shareUrl,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(shareUrl).catch(() => {});
      showToast('Shareable playlist link copied');
    }
  };

  const handleDownloadAll = async () => {
    const candidates = filteredTracks.slice(0, 10);
    if (candidates.length === 0) return;
    showToast(`Saving ${candidates.length} tracks offline...`);
    for (const t of candidates) {
      await startDownload(t, 'audio_64k').catch(() => {});
    }
    showToast('Saved tracks for offline listening');
  };

  if (Platform.OS === 'web') {
    return (
      <div style={{ minHeight: '100%', backgroundColor: ENCORE.bgBase }}>
        {/* 280px Hero */}
        <div
          style={{
            minHeight: isDesktop ? 280 : 220,
            padding: isDesktop ? '40px 24px 24px' : '20px 16px 18px',
            background: `linear-gradient(180deg, rgba(${accent.rgb}, 0.5) 0%, #121212 100%)`,
            display: 'flex',
            flexDirection: isDesktop ? 'row' : 'column',
            alignItems: isDesktop ? 'flex-end' : 'flex-start',
            gap: isDesktop ? 24 : 14,
          }}
        >
          <div
            style={{
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)',
              borderRadius: 6,
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            {resolved.useMosaic ? (
              <CoverMosaic
                tracks={resolved.tracks}
                title={resolved.title}
                size={isDesktop ? 232 : 148}
                borderRadius={6}
              />
            ) : (
              <SmartArtwork
                uri={resolved.cover}
                title={resolved.title}
                subtitle={resolved.subtitle}
                size={isDesktop ? 232 : 148}
                borderRadius={6}
              />
            )}
          </div>

          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                color: ENCORE.textPrimary,
                fontSize: 12,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: 0.8,
                marginBottom: 8,
              }}
            >
              {resolved.kicker}
            </div>

            {editingName && resolved.playlistId ? (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  await renamePlaylist(resolved.playlistId!, draftName);
                  setEditingName(false);
                }}
                style={{ display: 'flex', gap: 8, alignItems: 'center' }}
              >
                <input
                  type="text"
                  value={draftName}
                  onChange={(e) => setDraftName(e.target.value)}
                  autoFocus
                  style={{
                    backgroundColor: ENCORE.bgElevated,
                    color: ENCORE.textPrimary,
                    border: `1px solid ${ENCORE.textPrimary}`,
                    borderRadius: 6,
                    padding: '8px 12px',
                    fontSize: 22,
                    fontWeight: 700,
                    maxWidth: 420,
                  }}
                />
                <button
                  type="submit"
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 9999,
                    backgroundColor: ENCORE.accentGreen,
                    color: '#000',
                    border: 'none',
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Save
                </button>
              </form>
            ) : (
              <h1
                dir="auto"
                style={{
                  margin: 0,
                  color: ENCORE.textPrimary,
                  fontSize: isDesktop ? 'clamp(28px, 4.5vw, 56px)' : 26,
                  fontWeight: 800,
                  letterSpacing: -1,
                  lineHeight: isRtlText(resolved.title) ? 1.5 : 1.08,
                }}
              >
                {resolved.title}
              </h1>
            )}

            <div
              style={{
                marginTop: 12,
                color: 'rgba(255,255,255,0.8)',
                fontSize: 14,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {resolved.subtitle}
              {totalSec > 0
                ? ` · ${formatCollectionDuration(resolved.tracks.length, totalSec).split(' · ')[1] || ''}`
                : ''}
              {mode === 'track' && startSec && startSec > 0
                ? ` · Starts at ${formatTrackDuration(startSec)}`
                : ''}
            </div>
          </div>
        </div>

        {/* Action Row + In-list Search */}
        <div
          style={{
            padding: isDesktop ? '16px 24px' : '12px 16px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <button
              type="button"
              aria-label={isPlayingHere ? 'Pause' : 'Play'}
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
                name={isPlayingHere ? 'pause' : 'play'}
                size={24}
                color={LAWAIH_TOKENS.bgVoid}
                style={isPlayingHere ? undefined : { marginLeft: 3 }}
              />
            </button>

            {resolved.primaryTrack ? (
              <button
                type="button"
                aria-label="Save to Liked"
                onClick={() => toggleLike(resolved.primaryTrack!.id)}
                className="encore-icon-hover"
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 6,
                  cursor: 'pointer',
                  color: primaryLiked ? ENCORE.accentGreen : ENCORE.textSecondary,
                  display: 'flex',
                }}
              >
                <Ionicons
                  name={primaryLiked ? 'heart' : 'heart-outline'}
                  size={28}
                  color={primaryLiked ? ENCORE.accentGreen : 'currentColor'}
                />
              </button>
            ) : null}

            <button
              type="button"
              aria-label="Download all"
              title="Save Offline"
              onClick={handleDownloadAll}
              className="encore-icon-hover"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 6,
                cursor: 'pointer',
                color: ENCORE.textSecondary,
                display: 'flex',
              }}
            >
              <Ionicons name="arrow-down-circle-outline" size={28} color="currentColor" />
            </button>

            {resolved.primaryTrack ? (
              <button
                type="button"
                onClick={() => startTrackMix(resolved.primaryTrack!)}
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: '1px solid rgba(229, 229, 231, 0.14)',
                  backgroundColor: '#1C1D20',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Ionicons name="radio-outline" size={14} color={LAWAIH_TOKENS.accentPrimaryHover} />
                <span>Start mix</span>
              </button>
            ) : null}

            {resolved.playlistId ? (
              <>
                {(() => {
                  const activePl = playlists.find((p) => p.id === resolved.playlistId);
                  const isPublic = activePl?.visibility === 'public';
                  return (
                    <button
                      type="button"
                      onClick={() =>
                        updatePlaylistMeta(resolved.playlistId!, {
                          visibility: isPublic ? 'private' : 'public',
                        })
                      }
                      style={{
                        height: 32,
                        padding: '0 14px',
                        borderRadius: 9999,
                        border: `1px solid ${isPublic ? 'rgba(111,179,179,0.4)' : 'rgba(229,229,231,0.12)'}`,
                        backgroundColor: isPublic ? 'rgba(52,136,136,0.2)' : '#1C1D20',
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 12.5,
                        fontWeight: 600,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <Ionicons
                        name={isPublic ? 'globe-outline' : 'lock-closed-outline'}
                        size={14}
                        color={isPublic ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSubdued}
                      />
                      <span>{isPublic ? 'Public' : 'Private'}</span>
                    </button>
                  );
                })()}
                <button
                  type="button"
                  onClick={handleSharePlaylist}
                  style={{
                    height: 32,
                    padding: '0 14px',
                    borderRadius: 9999,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: ENCORE.bgChip,
                    color: ENCORE.textPrimary,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Ionicons name="share-outline" size={14} color={ENCORE.textPrimary} />
                  <span>Share</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDraftName(resolved.title);
                    setEditingName(true);
                  }}
                  style={{
                    height: 32,
                    padding: '0 14px',
                    borderRadius: 9999,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: ENCORE.bgChip,
                    color: ENCORE.textPrimary,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Rename
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    await deletePlaylist(resolved.playlistId!);
                    onNavigate('/library');
                  }}
                  style={{
                    height: 32,
                    padding: '0 14px',
                    borderRadius: 9999,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: 'transparent',
                    color: ENCORE.textSecondary,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Delete
                </button>
              </>
            ) : null}
          </div>

          <div
            style={{
              height: 34,
              borderRadius: 4,
              backgroundColor: ENCORE.bgElevated,
              padding: '0 10px',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              width: isDesktop ? 220 : '100%',
            }}
          >
            <Ionicons name="search" size={15} color={ENCORE.textSecondary} />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter tracks"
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
          </div>
        </div>

        {/* Sticky Table Header + Rows */}
        <div style={{ padding: isDesktop ? '0 24px 48px' : '0 16px 144px' }}>
          {isDesktop ? (
            <div
              style={{
                position: 'sticky',
                top: 0,
                zIndex: Z_INDEX.STICKY_HEADER,
                backgroundColor: ENCORE.bgBase,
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
              <span>Category</span>
              <div style={{ display: 'flex', justifyContent: 'flex-end', paddingRight: 36 }}>
                <Ionicons name="time-outline" size={15} color={ENCORE.textSecondary} />
              </div>
            </div>
          ) : null}

          {filteredTracks.length === 0 ? (
            <div style={{ padding: 32, textAlign: 'center', color: ENCORE.textSecondary }}>
              No tracks in this list yet.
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
        </div>
      </div>
    );
  }

  return (
    <ScrollView style={styles.nativeContainer} contentContainerStyle={{ paddingBottom: 140 }}>
      <View style={[styles.nativeHero, { backgroundColor: accent.hex }]}>
        <Text style={styles.nativeTitle}>{resolved.title}</Text>
        <Text style={styles.nativeSub}>{resolved.subtitle}</Text>
        <TouchableOpacity style={styles.nativePlay} onPress={handlePlayAll}>
          <Ionicons name={isPlayingHere ? 'pause' : 'play'} size={22} color="#000" />
        </TouchableOpacity>
      </View>
      <View style={{ padding: 12 }}>
        {filteredTracks.map((t, idx) => (
          <EncoreTrackRow
            key={t.id}
            track={t}
            index={idx}
            queue={filteredTracks}
            onOpenMenu={onOpenMenu}
          />
        ))}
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
    gap: 8,
  },
  nativeTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 24,
    fontWeight: '800',
  },
  nativeSub: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 13,
  },
  nativePlay: {
    marginTop: 8,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: ENCORE.accentGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
