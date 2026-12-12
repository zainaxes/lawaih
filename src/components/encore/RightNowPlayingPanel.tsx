import React, { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, isRtlText } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { detectSurahNumber, loadSyncedSurahAyahs } from '../../services/quranSyncService';
import { fetchSyncedLyrics, getCachedLyricsSync, SyncedLyricLine } from '../../services/lyricsService';
import { mediaEngine, RecentlyPlayedEntry } from '../../services/mediaEngine';
import { AyahSegment } from '../../types/catalog';
import { SmartArtwork } from '../SmartArtwork';
import { getCanonicalScholarAvatar } from '../../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface RightNowPlayingPanelProps {
  mode: 'now-playing' | 'queue';
  isOverlay?: boolean;
  onChangeMode: (mode: 'now-playing' | 'queue') => void;
  onClose: () => void;
  onNavigate: (path: string) => void;
  onOpenMushaf: () => void;
}

function formatRelativePlayedAt(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export const RightNowPlayingPanel: React.FC<RightNowPlayingPanelProps> = ({
  mode,
  isOverlay = false,
  onChangeMode,
  onClose,
  onNavigate,
  onOpenMushaf,
}) => {
  const {
    playback,
    likedTrackIds,
    toggleLike,
    followedScholarIds,
    toggleFollowScholar,
    playTrack,
    seekTo,
    reorderQueue,
    removeFromQueue,
    clearUpcomingQueue,
    playFromQueueIndex,
    createPlaylist,
    showToast,
  } = useLawaih();

  const [queueTab, setQueueTab] = useState<'queue' | 'recent'>('queue');
  const [recentHistory, setRecentHistory] = useState<RecentlyPlayedEntry[]>(() =>
    mediaEngine.getRecentlyPlayedHistory()
  );
  const [draggedQueueIdx, setDraggedQueueIdx] = useState<number | null>(null);
  const [dragOverQueueIdx, setDragOverQueueIdx] = useState<number | null>(null);

  const [ayahs, setAyahs] = useState<AyahSegment[]>([]);
  const [syncedLines, setSyncedLines] = useState<SyncedLyricLine[]>([]);
  const [mushafLang, setMushafLang] = useState<'ur' | 'en'>('ur');
  const track = playback.currentTrack;
  const surahNum = track ? detectSurahNumber(track) : null;
  const effectiveDurationMs =
    playback.durationMillis > 0
      ? playback.durationMillis
      : track && track.duration_sec > 0
      ? track.duration_sec * 1000
      : 0;

  useEffect(() => {
    return mediaEngine.subscribeRecentlyPlayed(setRecentHistory);
  }, []);

  useEffect(() => {
    let active = true;
    if (!track || !surahNum) {
      setAyahs([]);
      setSyncedLines([]);
      return;
    }
    const cached = getCachedLyricsSync(track.id);
    if (cached && cached.lines.length > 0) {
      setSyncedLines(cached.lines);
    } else {
      setSyncedLines([]);
    }
    fetchSyncedLyrics(track, effectiveDurationMs)
      .then((payload) => {
        if (active && payload?.lines?.length > 0) {
          setSyncedLines(payload.lines);
        }
      })
      .catch(() => {});

    loadSyncedSurahAyahs(surahNum, effectiveDurationMs)
      .then((list) => {
        if (active) setAyahs(list);
      })
      .catch(() => {
        if (active) setAyahs([]);
      });
    return () => {
      active = false;
    };
  }, [track?.id, surahNum, effectiveDurationMs]);

  if (Platform.OS !== 'web') return null;

  const isLiked = track ? likedTrackIds.includes(track.id) : false;
  const isFollowing = track?.reciter?.id
    ? followedScholarIds.includes(track.reciter.id)
    : false;

  const upcomingQueue = playback.queue
    .map((item, idx) => ({ item, idx }))
    .filter(({ idx }) => idx > playback.queueIndex);

  const nextFromSource =
    track?.album_or_collection || track?.reciter?.name || track?.category?.name || null;

  const activeSyncedLine = (() => {
    if (syncedLines.length === 0) return null;
    const pos = playback.positionMillis || 0;
    let candidate = syncedLines[0];
    for (let i = 0; i < syncedLines.length; i += 1) {
      const line = syncedLines[i];
      const s = line.startMs ?? Math.round(line.start * 1000);
      const e = line.endMs ?? Math.round(line.end * 1000);
      if (pos >= s && pos <= e) return line;
      if (pos >= s) candidate = line;
    }
    return candidate;
  })();

  const activeAyah = (() => {
    if (ayahs.length === 0) return undefined;
    const pos = playback.positionMillis || 0;
    const exact = ayahs.find((a) => pos >= a.startMillis && pos <= a.endMillis);
    if (exact) return exact;
    let last = ayahs[0];
    for (let i = 0; i < ayahs.length; i += 1) {
      if (pos >= ayahs[i].startMillis) last = ayahs[i];
    }
    return last;
  })();

  const handleCopyLink = async () => {
    if (!track || typeof window === 'undefined' || !navigator.clipboard) return;
    const secs = Math.floor((playback.positionMillis || 0) / 1000);
    const url = `${window.location.origin}/track/${encodeURIComponent(track.id)}${
      secs > 0 && !track.is_live_stream ? `?t=${secs}` : ''
    }`;
    await navigator.clipboard.writeText(url).catch(() => {});
    showToast('Track link copied');
  };

  const scholarPath = track?.reciter
    ? `/scholar/${encodeURIComponent(track.reciter.slug || track.reciter.id)}`
    : null;

  return (
    <aside
      aria-label="Now Playing View"
      style={{
        width: 320,
        maxWidth: 'calc(100vw - 24px)',
        height: isOverlay ? '100%' : undefined,
        backgroundColor: ENCORE.bgBase,
        borderRadius: ENCORE.radiusPanel,
        border: isOverlay ? `1px solid ${ENCORE.borderSubtle}` : undefined,
        boxShadow: isOverlay ? '-12px 0 32px rgba(0, 0, 0, 0.55)' : undefined,
        padding: '16px 16px 24px',
        overflowY: 'auto',
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Header */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          marginBottom: 8,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
          <button
            type="button"
            onClick={() => onChangeMode('now-playing')}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              color:
                mode === 'now-playing' ? ENCORE.textPrimary : ENCORE.textSecondary,
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {track?.album_or_collection && mode === 'now-playing'
              ? track.category?.name || 'Now Playing'
              : 'Now Playing'}
          </button>
          <button
            type="button"
            onClick={() => onChangeMode('queue')}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 0,
              color: mode === 'queue' ? ENCORE.textPrimary : ENCORE.textSecondary,
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            Queue ({upcomingQueue.length})
          </button>
        </div>

        <button
          type="button"
          aria-label="Close Now Playing panel"
          onClick={onClose}
          className="encore-sidebar-row"
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            border: 'none',
            background: 'transparent',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: ENCORE.textSecondary,
          }}
        >
          <Ionicons name="close" size={18} color={ENCORE.textSecondary} />
        </button>
      </div>

      {mode === 'queue' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 14, marginTop: 4, flex: 1 }}>
          {/* Segmented Tab Bar: Queue | Recently Played */}
          <div
            role="tablist"
            aria-label="Queue and Recently Played"
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 4,
              padding: 3,
              borderRadius: 8,
              backgroundColor: LAWAIH_TOKENS.bgEditorial,
              border: '1px solid rgba(255,255,255,0.06)',
            }}
          >
            <button
              type="button"
              role="tab"
              aria-selected={queueTab === 'queue'}
              onClick={() => setQueueTab('queue')}
              style={{
                height: 30,
                borderRadius: 6,
                border: 'none',
                backgroundColor: queueTab === 'queue' ? LAWAIH_TOKENS.bgCharcoal : 'transparent',
                color: queueTab === 'queue' ? '#FFFFFF' : ENCORE.textSecondary,
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Queue
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={queueTab === 'recent'}
              onClick={() => setQueueTab('recent')}
              style={{
                height: 30,
                borderRadius: 6,
                border: 'none',
                backgroundColor: queueTab === 'recent' ? LAWAIH_TOKENS.bgCharcoal : 'transparent',
                color: queueTab === 'recent' ? '#FFFFFF' : ENCORE.textSecondary,
                fontSize: 12.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Recently Played
            </button>
          </div>

          {queueTab === 'recent' ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <div
                style={{
                  color: ENCORE.textSecondary,
                  fontSize: 12,
                  fontWeight: 700,
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                }}
              >
                <span>Recently played</span>
                <span style={{ fontVariantNumeric: 'tabular-nums', color: ENCORE.textSubdued }}>
                  {recentHistory.length}/50
                </span>
              </div>
              {recentHistory.length === 0 ? (
                <div style={{ color: ENCORE.textSubdued, fontSize: 13, paddingTop: 12 }}>
                  Tracks you listen to will appear here for one-click replay.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {recentHistory.map((entry) => {
                    const isCurrent = track?.id === entry.track.id;
                    return (
                      <div
                        key={`${entry.track.id}-${entry.playedAt}`}
                        className="encore-sidebar-row"
                        onClick={() =>
                          playTrack(
                            entry.track,
                            recentHistory.map((h) => h.track)
                          )
                        }
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 10,
                          padding: 6,
                          borderRadius: 6,
                          cursor: 'pointer',
                          backgroundColor: isCurrent ? 'rgba(52, 136, 136, 0.14)' : undefined,
                        }}
                      >
                        <SmartArtwork
                          uri={entry.track.cover_url}
                          title={entry.track.title}
                          subtitle={entry.track.reciter?.name}
                          categoryHint={entry.track.category?.slug || entry.track.category?.name}
                          variant="track"
                          seedId={entry.track.id}
                          scholarAvatarUri={entry.track.reciter?.avatar_url}
                          size={40}
                          borderRadius={4}
                        />
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div
                            dir="auto"
                            style={{
                              color: isCurrent ? LAWAIH_TOKENS.accentPrimaryHover : ENCORE.textPrimary,
                              fontSize: 13.5,
                              fontWeight: 600,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              unicodeBidi: 'plaintext',
                            }}
                          >
                            {entry.track.title}
                          </div>
                          <div
                            style={{
                              color: ENCORE.textSecondary,
                              fontSize: 11.5,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {entry.track.reciter?.name || 'Taffarus'} · {formatRelativePlayedAt(entry.playedAt)}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : !track ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: ENCORE.textSecondary,
                fontSize: 13,
                textAlign: 'center',
                padding: 20,
              }}
            >
              Nothing playing right now. Start a recitation or lecture to populate your queue.
            </div>
          ) : (
            <>
              <div>
                <div
                  style={{
                    color: ENCORE.textSecondary,
                    fontSize: 12,
                    fontWeight: 700,
                    marginBottom: 8,
                  }}
                >
                  Now playing
                </div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: 8,
                    borderRadius: 6,
                    backgroundColor: ENCORE.bgElevated,
                  }}
                >
                  <SmartArtwork
                    uri={track.cover_url}
                    title={track.title}
                    subtitle={track.reciter?.name}
                    categoryHint={track.category?.slug || track.category?.name}
                    variant="track"
                    seedId={track.id}
                    scholarAvatarUri={track.reciter?.avatar_url}
                    size={44}
                    borderRadius={4}
                  />
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      dir="auto"
                      style={{
                        color: LAWAIH_TOKENS.accentPrimaryHover,
                        fontSize: 14,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        unicodeBidi: 'plaintext',
                      }}
                    >
                      {track.title}
                    </div>
                    <div
                      style={{
                        color: ENCORE.textSecondary,
                        fontSize: 12,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {track.reciter?.name || 'Taffarus'}
                    </div>
                  </div>
                </div>
              </div>

              <div>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    marginBottom: 8,
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        color: ENCORE.textSecondary,
                        fontSize: 12,
                        fontWeight: 700,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {nextFromSource ? `Next from: ${nextFromSource}` : 'Next in queue'}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }}>
                    {upcomingQueue.length > 0 ? (
                      <button
                        type="button"
                        onClick={async () => {
                          const ids = Array.from(
                            new Set(
                              [track?.id, ...upcomingQueue.map(({ item }) => item.id)].filter(
                                (id): id is string => Boolean(id)
                              )
                            )
                          );
                          if (ids.length === 0) return;
                          const label = `Queue Mix · ${new Date().toLocaleDateString(undefined, {
                            month: 'short',
                            day: 'numeric',
                          })}`;
                          const created = await createPlaylist(label, undefined, ids);
                          showToast(`Saved "${label}"`);
                          onNavigate(`/playlist/${encodeURIComponent(created.id)}`);
                        }}
                        className="encore-link-hover"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          color: LAWAIH_TOKENS.accentPrimaryHover,
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Save Queue as Playlist
                      </button>
                    ) : null}
                    {upcomingQueue.length > 0 ? (
                      <button
                        type="button"
                        onClick={clearUpcomingQueue}
                        className="encore-link-hover"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          color: ENCORE.textSecondary,
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Clear queue
                      </button>
                    ) : null}
                  </div>
                </div>
                {upcomingQueue.length === 0 ? (
                  <div style={{ color: ENCORE.textSubdued, fontSize: 13 }}>
                    Queue is empty. Use Play Next or Add to Queue from any track menu.
                  </div>
                ) : (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                    {upcomingQueue.slice(0, 40).map(({ item, idx }, posInUpcoming) => {
                      const isDragOver = dragOverQueueIdx === idx && draggedQueueIdx !== idx;
                      const canMoveUp = posInUpcoming > 0;
                      const canMoveDown = posInUpcoming < upcomingQueue.length - 1;
                      return (
                        <div
                          key={`${item.id}-${idx}`}
                          draggable
                          onDragStart={() => {
                            setDraggedQueueIdx(idx);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            if (dragOverQueueIdx !== idx) setDragOverQueueIdx(idx);
                          }}
                          onDragLeave={() => {
                            if (dragOverQueueIdx === idx) setDragOverQueueIdx(null);
                          }}
                          onDrop={(e) => {
                            e.preventDefault();
                            if (draggedQueueIdx !== null && draggedQueueIdx !== idx) {
                              reorderQueue(draggedQueueIdx, idx);
                            }
                            setDraggedQueueIdx(null);
                            setDragOverQueueIdx(null);
                          }}
                          onDragEnd={() => {
                            setDraggedQueueIdx(null);
                            setDragOverQueueIdx(null);
                          }}
                          className="encore-sidebar-row"
                          onClick={() => playFromQueueIndex(idx)}
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 8,
                            padding: 6,
                            borderRadius: 6,
                            cursor: 'pointer',
                            borderTop: isDragOver
                              ? '2px solid #348888'
                              : '2px solid transparent',
                            opacity: draggedQueueIdx === idx ? 0.5 : 1,
                          }}
                        >
                          <SmartArtwork
                            uri={item.cover_url}
                            title={item.title}
                            subtitle={item.reciter?.name}
                            categoryHint={item.category?.slug || item.category?.name}
                            variant="track"
                            seedId={item.id}
                            scholarAvatarUri={item.reciter?.avatar_url}
                            size={38}
                            borderRadius={4}
                          />
                          <div style={{ minWidth: 0, flex: 1 }}>
                            <div
                              dir="auto"
                              style={{
                                color: ENCORE.textPrimary,
                                fontSize: 13,
                                fontWeight: 500,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                unicodeBidi: 'plaintext',
                              }}
                            >
                              {item.title}
                            </div>
                            <div
                              style={{
                                color: ENCORE.textSecondary,
                                fontSize: 11.5,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                              }}
                            >
                              {item.reciter?.name || 'Taffarus'}
                            </div>
                          </div>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'center',
                              gap: 1,
                              flexShrink: 0,
                            }}
                          >
                            <button
                              type="button"
                              aria-label={`Move ${item.title} up in queue`}
                              disabled={!canMoveUp}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (canMoveUp) reorderQueue(idx, upcomingQueue[posInUpcoming - 1].idx);
                              }}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                padding: 3,
                                cursor: canMoveUp ? 'pointer' : 'default',
                                opacity: canMoveUp ? 0.85 : 0.25,
                                color: ENCORE.textSecondary,
                                display: 'flex',
                                alignItems: 'center',
                              }}
                            >
                              <Ionicons name="chevron-up" size={14} color={ENCORE.textSecondary} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Move ${item.title} down in queue`}
                              disabled={!canMoveDown}
                              onClick={(e) => {
                                e.stopPropagation();
                                if (canMoveDown) reorderQueue(idx, upcomingQueue[posInUpcoming + 1].idx);
                              }}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                padding: 3,
                                cursor: canMoveDown ? 'pointer' : 'default',
                                opacity: canMoveDown ? 0.85 : 0.25,
                                color: ENCORE.textSecondary,
                                display: 'flex',
                                alignItems: 'center',
                              }}
                            >
                              <Ionicons name="chevron-down" size={14} color={ENCORE.textSecondary} />
                            </button>
                            <button
                              type="button"
                              aria-label={`Remove ${item.title} from queue`}
                              onClick={(e) => {
                                e.stopPropagation();
                                removeFromQueue(idx);
                              }}
                              style={{
                                background: 'transparent',
                                border: 'none',
                                padding: 3,
                                cursor: 'pointer',
                                color: ENCORE.textSecondary,
                                display: 'flex',
                                alignItems: 'center',
                              }}
                            >
                              <Ionicons name="close" size={15} color={ENCORE.textSecondary} />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </>
          )}
        </div>
      ) : !track ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            color: ENCORE.textSecondary,
            fontSize: 13,
            textAlign: 'center',
            padding: 24,
          }}
        >
          Select any Quran recitation, bayan, naat, or live radio stream to see details here.
        </div>
      ) : (
        <>
          {/* High-Res 1:1 Editorial Cover Art */}
          <div style={{ margin: '12px 0' }}>
            <SmartArtwork
              uri={track.cover_url}
              title={track.title}
              subtitle={track.reciter?.name}
              categoryHint={track.category?.slug || track.category?.name}
              variant="track"
              seedId={track.id}
              scholarAvatarUri={track.reciter?.avatar_url}
              size={288}
              borderRadius={8}
            />
          </div>

          {/* Track Title + Scholar + Heart + Copy Link */}
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 10,
            }}
          >
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                dir="auto"
                onClick={() => onNavigate(`/track/${encodeURIComponent(track.id)}`)}
                className="encore-link-hover"
                style={{
                  color: ENCORE.textPrimary,
                  fontSize: 20,
                  fontWeight: 700,
                  lineHeight: isRtlText(track.title) ? 1.55 : 1.3,
                  cursor: 'pointer',
                  unicodeBidi: 'plaintext',
                }}
              >
                {track.title}
              </div>
              <div
                onClick={() => scholarPath && onNavigate(scholarPath)}
                className={scholarPath ? 'encore-link-hover' : undefined}
                style={{
                  color: ENCORE.textSecondary,
                  fontSize: 14,
                  marginTop: 4,
                  cursor: scholarPath ? 'pointer' : 'default',
                }}
              >
                {track.reciter?.name || track.album_or_collection || 'Taffarus'}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
              <button
                type="button"
                aria-label="Copy track link"
                onClick={handleCopyLink}
                className="encore-icon-hover"
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 6,
                  cursor: 'pointer',
                  color: ENCORE.textSecondary,
                }}
              >
                <Ionicons name="link-outline" size={18} color="currentColor" />
              </button>
              <button
                type="button"
                aria-label={isLiked ? 'Remove from Liked' : 'Save to Liked'}
                onClick={() => toggleLike(track.id)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 6,
                  cursor: 'pointer',
                }}
              >
                <Ionicons
                  name={isLiked ? 'heart' : 'heart-outline'}
                  size={20}
                  color={isLiked ? ENCORE.accentGreen : ENCORE.textSecondary}
                />
              </button>
            </div>
          </div>

          {/* Synced Mushaf Card (for Quran tracks) */}
          {surahNum ? (
            <div
              style={{
                backgroundColor: ENCORE.bgElevated,
                borderRadius: 8,
                padding: 16,
                marginTop: 16,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 10,
                }}
              >
                <span style={{ color: ENCORE.textPrimary, fontSize: 14, fontWeight: 700 }}>
                  Synced Mushaf
                </span>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setMushafLang((m) => (m === 'ur' ? 'en' : 'ur'))}
                    style={{
                      backgroundColor: 'rgba(52, 136, 136, 0.16)',
                      border: '1px solid rgba(52, 136, 136, 0.35)',
                      color: LAWAIH_TOKENS.accentPrimaryHover,
                      fontSize: 11,
                      fontWeight: 700,
                      borderRadius: 9999,
                      padding: '2px 8px',
                      cursor: 'pointer',
                    }}
                  >
                    {mushafLang === 'ur' ? 'اردو' : 'EN'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenMushaf}
                    className="encore-link-hover"
                    style={{
                      background: 'transparent',
                      border: 'none',
                      color: ENCORE.textSecondary,
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Expand
                  </button>
                </div>
              </div>
              {activeSyncedLine ? (
                <>
                  {activeSyncedLine.ayahNumber ? (
                    <div
                      style={{
                        color: LAWAIH_TOKENS.accentPrimaryHover,
                        fontSize: 11,
                        fontWeight: 700,
                        marginBottom: 4,
                      }}
                    >
                      Ayah {activeSyncedLine.ayahNumber}
                    </div>
                  ) : null}
                  <div
                    dir="rtl"
                    style={{
                      fontFamily: "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif",
                      fontSize: 22,
                      lineHeight: 2.05,
                      color: ENCORE.textPrimary,
                      textAlign: 'right',
                    }}
                  >
                    {activeSyncedLine.words && activeSyncedLine.words.length > 0
                      ? activeSyncedLine.words.map((w, wi) => {
                          const ws = w.startMs ?? Math.round(w.start * 1000);
                          const we = w.endMs ?? Math.round(w.end * 1000);
                          const isWordActive =
                            playback.positionMillis >= ws && playback.positionMillis <= we;
                          return (
                            <span
                              key={`${wi}-${w.word}`}
                              onClick={() => seekTo(ws)}
                              style={{
                                color: isWordActive ? LAWAIH_TOKENS.accentPrimaryHover : ENCORE.textPrimary,
                                cursor: 'pointer',
                                transition: 'color 120ms ease',
                              }}
                            >
                              {w.word}{' '}
                            </span>
                          );
                        })
                      : activeSyncedLine.text}
                  </div>
                  {(mushafLang === 'ur'
                    ? activeSyncedLine.translation || activeSyncedLine.translationEn
                    : activeSyncedLine.translationEn || activeSyncedLine.translation) ? (
                    <div
                      dir={mushafLang === 'ur' ? 'rtl' : 'ltr'}
                      style={{
                        color: ENCORE.textSecondary,
                        fontSize: mushafLang === 'ur' ? 14 : 12.5,
                        lineHeight: mushafLang === 'ur' ? 1.9 : 1.5,
                        marginTop: 8,
                        textAlign: mushafLang === 'ur' ? 'right' : 'left',
                        fontFamily:
                          mushafLang === 'ur'
                            ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                            : 'inherit',
                      }}
                    >
                      {mushafLang === 'ur'
                        ? activeSyncedLine.translation || activeSyncedLine.translationEn
                        : activeSyncedLine.translationEn || activeSyncedLine.translation}
                    </div>
                  ) : null}
                </>
              ) : activeAyah ? (
                <>
                  <div
                    style={{
                      color: LAWAIH_TOKENS.accentPrimaryHover,
                      fontSize: 11,
                      fontWeight: 700,
                      marginBottom: 4,
                    }}
                  >
                    Ayah {activeAyah.numberInSurah}
                  </div>
                  <div
                    dir="rtl"
                    onClick={() => seekTo(activeAyah.startMillis)}
                    style={{
                      fontFamily: "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif",
                      fontSize: 22,
                      lineHeight: 2.05,
                      color: ENCORE.textPrimary,
                      textAlign: 'right',
                      cursor: 'pointer',
                    }}
                  >
                    {activeAyah.arabic}
                  </div>
                  <div
                    dir={mushafLang === 'ur' ? 'rtl' : 'ltr'}
                    style={{
                      color: ENCORE.textSecondary,
                      fontSize: mushafLang === 'ur' ? 14 : 12.5,
                      lineHeight: mushafLang === 'ur' ? 1.9 : 1.5,
                      marginTop: 8,
                      textAlign: mushafLang === 'ur' ? 'right' : 'left',
                      fontFamily:
                        mushafLang === 'ur'
                          ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                          : 'inherit',
                    }}
                  >
                    {mushafLang === 'ur'
                      ? activeAyah.urduKanz || activeAyah.englishKanz
                      : activeAyah.englishKanz || activeAyah.urduKanz}
                  </div>
                </>
              ) : (
                <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>
                  Tap Expand to view full Uthmani script and Kanz-ul-Iman translation.
                </div>
              )}
            </div>
          ) : null}

          {/* About the Scholar Card */}
          {track.reciter ? (
            <div
              style={{
                backgroundColor: ENCORE.bgElevated,
                borderRadius: 8,
                padding: 16,
                marginTop: 16,
              }}
            >
              <div
                style={{
                  color: ENCORE.textPrimary,
                  fontSize: 14,
                  fontWeight: 700,
                  marginBottom: 12,
                }}
              >
                About the Scholar
              </div>
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
              >
                <div
                  onClick={() => scholarPath && onNavigate(scholarPath)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    minWidth: 0,
                    cursor: 'pointer',
                  }}
                >
                  <SmartArtwork
                    uri={getCanonicalScholarAvatar(track.reciter)}
                    title={track.reciter.name}
                    seedId={track.reciter.id}
                    variant="scholar"
                    size={48}
                    borderRadius={24}
                  />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 5,
                        minWidth: 0,
                      }}
                    >
                      <span
                        className="encore-link-hover"
                        style={{
                          color: ENCORE.textPrimary,
                          fontSize: 15,
                          fontWeight: 700,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {track.reciter.name}
                      </span>
                      {track.reciter.verified_badge === true ? (
                        <Ionicons
                          name="checkmark-circle"
                          size={15}
                          color={ENCORE.accentVerified}
                          style={{ flexShrink: 0 }}
                        />
                      ) : null}
                    </div>
                    <div style={{ color: ENCORE.textSecondary, fontSize: 12 }}>
                      {track.reciter.monthly_listeners_display ||
                        (track.reciter.is_verified_sunni === true
                          ? 'Verified Ahl-us-Sunnah'
                          : 'Creator on Taffarus')}
                    </div>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => toggleFollowScholar(track.reciter!.id)}
                  style={{
                    height: 30,
                    padding: '0 14px',
                    borderRadius: 9999,
                    border: `1px solid ${isFollowing ? ENCORE.textPrimary : 'rgba(255,255,255,0.35)'}`,
                    backgroundColor: 'transparent',
                    color: ENCORE.textPrimary,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  {isFollowing ? 'Following' : 'Follow'}
                </button>
              </div>
              {track.reciter.bio ? (
                <p
                  style={{
                    margin: '12px 0 0',
                    color: ENCORE.textSecondary,
                    fontSize: 13,
                    lineHeight: 1.5,
                  }}
                >
                  {track.reciter.bio}
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Next in Queue Card */}
          <div
            style={{
              backgroundColor: ENCORE.bgElevated,
              borderRadius: 8,
              padding: 12,
              marginTop: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <span style={{ color: ENCORE.textPrimary, fontSize: 14, fontWeight: 700 }}>
                Next in queue
              </span>
              <button
                type="button"
                onClick={() => {
                  setQueueTab('queue');
                  onChangeMode('queue');
                }}
                className="encore-link-hover"
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: ENCORE.textSecondary,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Open queue
              </button>
            </div>
            {upcomingQueue[0] ? (
              <div
                onClick={() => playFromQueueIndex(upcomingQueue[0].idx)}
                className="encore-sidebar-row"
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  padding: 6,
                  borderRadius: 6,
                  cursor: 'pointer',
                }}
              >
                <SmartArtwork
                  uri={upcomingQueue[0].item.cover_url}
                  title={upcomingQueue[0].item.title}
                  subtitle={upcomingQueue[0].item.reciter?.name}
                  categoryHint={
                    upcomingQueue[0].item.category?.slug ||
                    upcomingQueue[0].item.category?.name
                  }
                  variant="track"
                  seedId={upcomingQueue[0].item.id}
                  scholarAvatarUri={upcomingQueue[0].item.reciter?.avatar_url}
                  size={44}
                  borderRadius={4}
                />
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div
                    dir="auto"
                    style={{
                      color: ENCORE.textPrimary,
                      fontSize: 14,
                      fontWeight: 500,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      unicodeBidi: 'plaintext',
                    }}
                  >
                    {upcomingQueue[0].item.title}
                  </div>
                  <div
                    style={{
                      color: ENCORE.textSecondary,
                      fontSize: 12,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {upcomingQueue[0].item.reciter?.name || 'Taffarus'}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ color: ENCORE.textSecondary, fontSize: 12.5 }}>
                Nothing queued next.
              </div>
            )}
          </div>
        </>
      )}
    </aside>
  );
};
