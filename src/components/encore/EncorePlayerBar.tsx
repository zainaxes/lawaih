import React, { useRef, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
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
  Z_INDEX,
} from '../../constants/encoreTheme';
import { formatDuration, formatPosition } from '../../utils/formatDuration';
import { useLawaih } from '../../context/LawaihContext';
import { SmartArtwork } from '../SmartArtwork';

interface EncorePlayerBarProps {
  rightPanelOpen: boolean;
  rightPanelMode: 'now-playing' | 'queue';
  lyricsOpen: boolean;
  keyboardOpen: boolean;
  hideMobileMini?: boolean;
  onToggleRightPanel: (mode: 'now-playing' | 'queue') => void;
  onToggleLyrics: () => void;
  onOpenFullPlayer: () => void;
  onOpenMushaf: () => void;
  onNavigate: (path: string) => void;
  connectOpen?: boolean;
  onToggleConnect?: () => void;
  onOpenDriveMode?: () => void;
}

const SPEED_STEPS = [0.75, 1, 1.25, 1.5, 2];

export const EncorePlayerBar: React.FC<EncorePlayerBarProps> = ({
  rightPanelOpen,
  rightPanelMode,
  lyricsOpen,
  keyboardOpen,
  hideMobileMini = false,
  onToggleRightPanel,
  onToggleLyrics,
  onOpenFullPlayer,
  onNavigate,
  connectOpen = false,
  onToggleConnect,
  onOpenDriveMode,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const [scrubPreviewRatio, setScrubPreviewRatio] = useState<number | null>(null);
  const draggingSeekRef = useRef(false);
  const draggingVolRef = useRef(false);

  const {
    playback,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    toggleShuffle,
    cycleRepeatMode,
    setPlaybackRate,
    setVolume,
    toggleMute,
    setSleepTimer,
    setLoopPointA,
    setLoopPointB,
    clearABLoop,
    likedTrackIds,
    toggleLike,
    openDownloadSheet,
    downloads,
    downloadProgress,
    showToast,
  } = useLawaih();

  const track = playback.currentTrack;
  const upNextTrack =
    playback.queueIndex >= 0 && playback.queueIndex + 1 < playback.queue.length
      ? playback.queue[playback.queueIndex + 1]
      : null;

  const isLiked = track ? likedTrackIds.includes(track.id) : false;
  const isDownloaded = track ? downloads.some((d) => d.trackId === track.id) : false;
  const dlPct = track ? downloadProgress[track.id] : undefined;
  const isLive = Boolean(track?.is_live_stream);

  const durationSec =
    playback.durationMillis > 0
      ? playback.durationMillis / 1000
      : track?.duration_sec || 0;
  const positionSec = playback.positionMillis / 1000;
  const progressRatio =
    durationSec > 0 ? Math.max(0, Math.min(1, positionSec / durationSec)) : 0;

  const effectiveVolume = playback.isMuted ? 0 : playback.volume;

  const cycleSpeed = () => {
    if (!track) return;
    const idx = SPEED_STEPS.indexOf(playback.playbackRate);
    const next = SPEED_STEPS[(idx + 1) % SPEED_STEPS.length];
    setPlaybackRate(next);
    showToast(`Playback speed ${next}x`);
  };

  const cycleSleepTimer = () => {
    if (!track) return;
    if (!playback.sleepTimerEndsAt && !playback.sleepTimerEndOfTrack) {
      setSleepTimer(15);
      showToast('Sleep timer set for 15 minutes');
    } else if (playback.sleepTimerEndsAt) {
      setSleepTimer('end_of_track');
      showToast('Sleep timer: end of track');
    } else {
      setSleepTimer(null);
      showToast('Sleep timer off');
    }
  };

  const cycleABLoop = () => {
    if (!track || isLive) return;
    if (playback.abLoop.aMillis === null) {
      setLoopPointA();
      showToast('A–B Loop: Point A set');
    } else if (playback.abLoop.bMillis === null) {
      setLoopPointB();
      showToast('A–B Loop active');
    } else {
      clearABLoop();
      showToast('A–B Loop cleared');
    }
  };

  // MOBILE FLOATING MINI PLAYER (< 768px)
  if (!isDesktop) {
    if (!track || keyboardOpen || hideMobileMini) return null;
    const accent = getDominantAccent(track.title + (track.reciter?.name || ''));

    if (Platform.OS === 'web') {
      return (
        <div
          role="region"
          aria-label="Mini player"
          onClick={onOpenFullPlayer}
          style={{
            position: 'fixed',
            left: 8,
            right: 8,
            bottom: 'calc(60px + var(--sab) + 6px)',
            height: 56,
            borderRadius: 8,
            backgroundColor: accent.hex,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            overflow: 'hidden',
            cursor: 'pointer',
            zIndex: Z_INDEX.PLAYER_BAR,
            boxShadow: '0 8px 20px rgba(0, 0, 0, 0.45)',
          }}
        >
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              padding: '0 8px',
              gap: 10,
              minWidth: 0,
            }}
          >
            <SmartArtwork
              uri={track.cover_url}
              title={track.title}
              subtitle={track.reciter?.name}
              variant="track"
              seedId={track.id}
              scholarAvatarUri={track.reciter?.avatar_url}
              size={40}
              borderRadius={4}
            />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div
                dir="auto"
                style={{
                  color: ENCORE.textPrimary,
                  fontSize: 13.5,
                  fontWeight: 600,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {track.title}
              </div>
              <div
                style={{
                  color: 'rgba(255,255,255,0.78)',
                  fontSize: 12,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {isLive ? 'LIVE · ' : ''}
                {track.reciter?.name || 'Lawaih'}
                {!isLive && upNextTrack ? ` · Up Next: ${upNextTrack.title}` : ''}
              </div>
            </div>

            <button
              type="button"
              aria-label={isLiked ? 'Unlike' : 'Like'}
              onClick={(e) => {
                e.stopPropagation();
                toggleLike(track.id);
              }}
              style={{
                minWidth: 44,
                minHeight: 44,
                background: 'transparent',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Ionicons
                name={isLiked ? 'heart' : 'heart-outline'}
                size={21}
                color={isLiked ? ENCORE.accentGreen : ENCORE.textPrimary}
              />
            </button>

            <button
              type="button"
              aria-label={playback.isPlaying ? 'Pause' : 'Play'}
              onClick={(e) => {
                e.stopPropagation();
                togglePlayPause();
              }}
              style={{
                minWidth: 44,
                minHeight: 44,
                background: 'transparent',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {playback.isBuffering ? (
                <ActivityIndicator size="small" color={ENCORE.textPrimary} />
              ) : (
                <Ionicons
                  name={playback.isPlaying ? 'pause' : 'play'}
                  size={23}
                  color={ENCORE.textPrimary}
                />
              )}
            </button>
          </div>

          <div
            style={{
              height: 2,
              backgroundColor: 'rgba(255,255,255,0.22)',
              marginLeft: 8,
              marginRight: 8,
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${isLive ? 100 : Math.round(progressRatio * 100)}%`,
                backgroundColor: isLive ? ENCORE.accentLive : ENCORE.textPrimary,
              }}
            />
          </div>
        </div>
      );
    }

    return (
      <TouchableOpacity
        style={[styles.nativeMini, { backgroundColor: accent.hex }]}
        onPress={onOpenFullPlayer}
        activeOpacity={0.92}
      >
        <View style={styles.nativeMiniRow}>
          <SmartArtwork
            uri={track.cover_url}
            title={track.title}
            subtitle={track.reciter?.name}
            variant="track"
            seedId={track.id}
            scholarAvatarUri={track.reciter?.avatar_url}
            size={40}
            borderRadius={4}
          />
          <View style={{ flex: 1 }}>
            <Text style={styles.nativeMiniTitle} numberOfLines={1}>
              {track.title}
            </Text>
            <Text style={styles.nativeMiniSub} numberOfLines={1}>
              {track.reciter?.name || 'Lawaih'}
            </Text>
          </View>
          <TouchableOpacity
            style={styles.nativeTouchBtn}
            onPress={() => toggleLike(track.id)}
          >
            <Ionicons
              name={isLiked ? 'heart' : 'heart-outline'}
              size={20}
              color={isLiked ? ENCORE.accentGreen : '#FFF'}
            />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.nativeTouchBtn}
            onPress={togglePlayPause}
          >
            <Ionicons
              name={playback.isPlaying ? 'pause' : 'play'}
              size={22}
              color="#FFF"
            />
          </TouchableOpacity>
        </View>
        <View style={styles.nativeProgressBg}>
          <View
            style={[
              styles.nativeProgressFill,
              { width: `${Math.round(progressRatio * 100)}%` },
            ]}
          />
        </View>
      </TouchableOpacity>
    );
  }

  // DESKTOP PLAYBACK BAR (72px, 3-column grid: 30% 40% 30%)
  if (Platform.OS !== 'web') return null;

  const getRatioFromClientX = (el: HTMLElement, clientX: number) => {
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 0;
    return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  };

  const handleSeekPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!track || isLive || durationSec <= 0) return;
    draggingSeekRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    const ratio = getRatioFromClientX(e.currentTarget, e.clientX);
    setScrubPreviewRatio(ratio);
  };

  const handleSeekPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSeekRef.current || !track || isLive || durationSec <= 0) return;
    setScrubPreviewRatio(getRatioFromClientX(e.currentTarget, e.clientX));
  };

  const handleSeekPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingSeekRef.current) return;
    draggingSeekRef.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    const ratio = getRatioFromClientX(e.currentTarget, e.clientX);
    setScrubPreviewRatio(null);
    if (track && !isLive && durationSec > 0) {
      seekTo(ratio * durationSec * 1000);
    }
  };

  const handleVolumePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    draggingVolRef.current = true;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    setVolume(getRatioFromClientX(e.currentTarget, e.clientX));
  };

  const handleVolumePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingVolRef.current) return;
    setVolume(getRatioFromClientX(e.currentTarget, e.clientX));
  };

  const handleVolumePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingVolRef.current) return;
    draggingVolRef.current = false;
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setVolume(getRatioFromClientX(e.currentTarget, e.clientX));
  };

  const displayProgressRatio =
    scrubPreviewRatio !== null ? scrubPreviewRatio : progressRatio;
  const displayPositionSec =
    scrubPreviewRatio !== null && durationSec > 0
      ? scrubPreviewRatio * durationSec
      : positionSec;

  const hasLoop = playback.abLoop.aMillis !== null;
  const hasSleep = Boolean(playback.sleepTimerEndsAt || playback.sleepTimerEndOfTrack);

  const isCompactDesktop = width < 1120;
  const idleUtilityTooltip = 'Play a track to use this control';

  return (
    <footer
      aria-label="Audio player"
      style={{
        height: 72,
        padding: '0 16px',
        backgroundColor: ENCORE.bgBlack,
        display: 'grid',
        gridTemplateColumns: isCompactDesktop
          ? 'minmax(160px, 0.9fr) minmax(240px, 1.25fr) minmax(240px, 1.1fr)'
          : 'minmax(200px, 1fr) minmax(300px, 1.4fr) minmax(280px, 1fr)',
        columnGap: 16,
        alignItems: 'center',
        flexShrink: 0,
        overflow: 'hidden',
      }}
    >
      {/* Left: Active Track Meta */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, overflow: 'hidden' }}>
        {track ? (
          <>
            <div
              onClick={() => onToggleRightPanel('now-playing')}
              style={{ cursor: 'pointer', flexShrink: 0 }}
            >
              <SmartArtwork
                uri={track.cover_url}
                title={track.title}
                subtitle={track.reciter?.name}
                variant="track"
                seedId={track.id}
                scholarAvatarUri={track.reciter?.avatar_url}
                size={56}
                borderRadius={4}
              />
            </div>

            <div style={{ minWidth: 0, maxWidth: 210 }}>
              <div
                dir="auto"
                onClick={() => onNavigate(`/track/${encodeURIComponent(track.id)}`)}
                className="encore-link-hover"
                style={{
                  color: ENCORE.textPrimary,
                  fontSize: 14,
                  fontWeight: 500,
                  lineHeight: isRtlText(track.title) ? 1.5 : 1.3,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  cursor: 'pointer',
                }}
              >
                {track.title}
              </div>
              <div
                onClick={() =>
                  track.reciter?.slug &&
                  onNavigate(`/scholar/${encodeURIComponent(track.reciter.slug)}`)
                }
                className={track.reciter?.slug ? 'encore-link-hover' : undefined}
                style={{
                  color: ENCORE.textSecondary,
                  fontSize: 12,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  cursor: track.reciter?.slug ? 'pointer' : 'default',
                }}
              >
                {track.reciter?.name || 'Lawaih'}
              </div>
            </div>

            <button
              type="button"
              aria-label={isLiked ? 'Remove from Liked' : 'Save to Liked'}
              onClick={() => toggleLike(track.id)}
              className="encore-icon-hover"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                cursor: 'pointer',
                color: isLiked ? ENCORE.accentGreen : ENCORE.textSecondary,
                display: 'flex',
              }}
            >
              <Ionicons
                name={isLiked ? 'heart' : 'heart-outline'}
                size={16}
                color={isLiked ? ENCORE.accentGreen : 'currentColor'}
              />
            </button>

            <button
              type="button"
              aria-label="Download track"
              onClick={() => openDownloadSheet(track)}
              className="encore-icon-hover"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                cursor: 'pointer',
                color: isDownloaded ? ENCORE.accentGreen : ENCORE.textSecondary,
                display: 'flex',
              }}
            >
              {typeof dlPct === 'number' ? (
                <ActivityIndicator size="small" color={ENCORE.accentGreen} />
              ) : (
                <Ionicons
                  name={isDownloaded ? 'checkmark-circle' : 'arrow-down-circle-outline'}
                  size={16}
                  color={isDownloaded ? ENCORE.accentGreen : 'currentColor'}
                />
              )}
            </button>
          </>
        ) : (
          <div style={{ color: ENCORE.textSubdued, fontSize: 13 }}>
            Select a recitation or lecture to listen
          </div>
        )}
      </div>

      {/* Center: Playback Controls + Scrubber */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          minWidth: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
          <button
            type="button"
            aria-label="Toggle shuffle"
            disabled={!track || isLive}
            onClick={toggleShuffle}
            className="encore-icon-hover"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: track && !isLive ? 'pointer' : 'default',
              opacity: track && !isLive ? 1 : 0.35,
              color: playback.isShuffle ? ENCORE.accentGreen : ENCORE.textSecondary,
              display: 'flex',
            }}
          >
            <Ionicons name="shuffle" size={16} color="currentColor" />
          </button>

          <button
            type="button"
            aria-label="Previous track"
            disabled={!track || isLive}
            onClick={playPrevious}
            className="encore-icon-hover"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: track && !isLive ? 'pointer' : 'default',
              opacity: track && !isLive ? 1 : 0.35,
              color: ENCORE.textSecondary,
              display: 'flex',
            }}
          >
            <Ionicons name="play-skip-back" size={16} color="currentColor" />
          </button>

          <button
            type="button"
            aria-label={playback.isPlaying ? 'Pause' : 'Play'}
            disabled={!track}
            onClick={togglePlayPause}
            className="encore-play-white"
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              backgroundColor: ENCORE.textPrimary,
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: track ? 'pointer' : 'default',
              opacity: track ? 1 : 0.4,
              transition: 'transform 120ms ease',
              padding: 0,
            }}
          >
            {playback.isBuffering ? (
              <ActivityIndicator size="small" color="#000000" />
            ) : (
              <Ionicons
                name={playback.isPlaying ? 'pause' : 'play'}
                size={16}
                color="#000000"
                style={playback.isPlaying ? undefined : { marginLeft: 2 }}
              />
            )}
          </button>

          <button
            type="button"
            aria-label="Next track"
            disabled={!track || isLive}
            onClick={playNext}
            className="encore-icon-hover"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: track && !isLive ? 'pointer' : 'default',
              opacity: track && !isLive ? 1 : 0.35,
              color: ENCORE.textSecondary,
              display: 'flex',
            }}
          >
            <Ionicons name="play-skip-forward" size={16} color="currentColor" />
          </button>

          <button
            type="button"
            aria-label="Cycle repeat mode"
            disabled={!track || isLive}
            onClick={cycleRepeatMode}
            className="encore-icon-hover"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: track && !isLive ? 'pointer' : 'default',
              opacity: track && !isLive ? 1 : 0.35,
              color:
                playback.repeatMode !== 'off'
                  ? ENCORE.accentGreen
                  : ENCORE.textSecondary,
              display: 'flex',
              position: 'relative',
            }}
          >
            <Ionicons name="repeat" size={16} color="currentColor" />
            {playback.repeatMode === 'one' ? (
              <span
                style={{
                  position: 'absolute',
                  top: 0,
                  right: 0,
                  fontSize: 8,
                  fontWeight: 800,
                  color: ENCORE.accentGreen,
                }}
              >
                1
              </span>
            ) : null}
          </button>
        </div>

        {/* Scrubber or Live Indicator */}
        {isLive ? (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              marginTop: 6,
            }}
          >
            <span
              className="encore-live-dot"
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                backgroundColor: ENCORE.accentLive,
              }}
            />
            <span
              style={{
                color: ENCORE.accentLive,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: 0.6,
              }}
            >
              LIVE
            </span>
          </div>
        ) : (
          <div
            style={{
              width: '100%',
              maxWidth: 560,
              marginTop: 6,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <span
              style={{
                color: ENCORE.textSecondary,
                fontSize: 11,
                fontVariantNumeric: 'tabular-nums',
                minWidth: 36,
                textAlign: 'right',
              }}
            >
              {track ? formatPosition(displayPositionSec) : '0:00'}
            </span>

            <div
              className="encore-range-wrap"
              role="slider"
              tabIndex={track && !isLive ? 0 : -1}
              aria-label="Seek audio position"
              aria-valuemin={0}
              aria-valuemax={Math.round(durationSec)}
              aria-valuenow={Math.round(displayPositionSec)}
              onPointerDown={handleSeekPointerDown}
              onPointerMove={handleSeekPointerMove}
              onPointerUp={handleSeekPointerUp}
              onPointerCancel={() => {
                draggingSeekRef.current = false;
                setScrubPreviewRatio(null);
              }}
              onKeyDown={(e) => {
                if (!track || isLive || durationSec <= 0) return;
                if (e.key === 'ArrowRight') {
                  e.preventDefault();
                  seekTo(Math.min(durationSec * 1000, playback.positionMillis + 5000));
                } else if (e.key === 'ArrowLeft') {
                  e.preventDefault();
                  seekTo(Math.max(0, playback.positionMillis - 5000));
                }
              }}
              style={{
                flex: 1,
                padding: '6px 0',
                cursor: track ? 'pointer' : 'default',
                touchAction: 'none',
              }}
            >
              <div className="encore-range-track">
                <div
                  className="encore-range-fill"
                  style={{ width: `${Math.round(displayProgressRatio * 1000) / 10}%` }}
                >
                  <span className="encore-range-thumb" />
                </div>
              </div>
            </div>

            <span
              style={{
                color: track && durationSec > 0 ? ENCORE.textSecondary : ENCORE.textSubdued,
                fontSize: 11,
                fontVariantNumeric: 'tabular-nums',
                minWidth: 36,
                textAlign: 'left',
              }}
            >
              {track ? formatDuration(durationSec, isLive) : '--:--'}
            </span>
          </div>
        )}
      </div>

      {/* Right: Zeigarnik Up Next Teaser + Utility Controls + Volume */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: isCompactDesktop ? 6 : 8,
          minWidth: 0,
          whiteSpace: 'nowrap',
        }}
      >
        {!isLive && upNextTrack && width >= 1320 ? (
          <button
            type="button"
            title={`Up Next: ${upNextTrack.title}`}
            onClick={() => onToggleRightPanel('queue')}
            style={{
              maxWidth: 185,
              height: 32,
              padding: '0 8px 0 4px',
              borderRadius: 6,
              border: 'none',
              backgroundColor: 'rgba(255,255,255,0.06)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
              overflow: 'hidden',
            }}
          >
            <SmartArtwork
              uri={upNextTrack.cover_url || upNextTrack.reciter?.avatar_url}
              title={upNextTrack.title}
              categoryHint={upNextTrack.category?.slug || 'quran'}
              size={22}
              borderRadius={3}
            />
            <div style={{ minWidth: 0, textAlign: 'left' }}>
              <div
                style={{
                  fontSize: 9.5,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  color: ENCORE.accentGreen,
                  lineHeight: 1.1,
                }}
              >
                Up Next
              </div>
              <div
                dir="auto"
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: ENCORE.textSecondary,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  lineHeight: 1.2,
                }}
              >
                {upNextTrack.title}
              </div>
            </div>
          </button>
        ) : null}

        <button
          type="button"
          title="Now Playing View"
          aria-label="Toggle Now Playing View"
          onClick={() => onToggleRightPanel('now-playing')}
          className="encore-icon-hover"
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: 'pointer',
            color:
              rightPanelOpen && rightPanelMode === 'now-playing'
                ? ENCORE.accentGreen
                : ENCORE.textSecondary,
            display: 'flex',
          }}
        >
          <Ionicons name="play-circle-outline" size={17} color="currentColor" />
        </button>

        <button
          type="button"
          title={track ? 'Lyrics & Synced Mushaf (L)' : idleUtilityTooltip}
          aria-label="Toggle Lyrics & Synced Mushaf"
          aria-pressed={lyricsOpen}
          aria-disabled={!track}
          onClick={() => {
            if (!track) return;
            onToggleLyrics();
          }}
          className={track ? 'encore-icon-hover' : undefined}
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: track ? 'pointer' : 'not-allowed',
            opacity: track ? 1 : 0.4,
            color: track && lyricsOpen ? ENCORE.accentGreen : ENCORE.textSecondary,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            position: 'relative',
            flexShrink: 0,
          }}
        >
          <Ionicons name="mic-outline" size={17} color="currentColor" />
          {track && lyricsOpen ? (
            <span
              aria-hidden="true"
              style={{
                position: 'absolute',
                bottom: -3,
                left: '50%',
                transform: 'translateX(-50%)',
                width: 4,
                height: 4,
                borderRadius: '50%',
                backgroundColor: ENCORE.accentGreen,
              }}
            />
          ) : null}
        </button>

        <button
          type="button"
          title="Queue"
          aria-label="Toggle Queue"
          onClick={() => onToggleRightPanel('queue')}
          className="encore-icon-hover"
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: 'pointer',
            color:
              rightPanelOpen && rightPanelMode === 'queue'
                ? ENCORE.accentGreen
                : ENCORE.textSecondary,
            display: 'flex',
            flexShrink: 0,
          }}
        >
          <Ionicons name="list" size={17} color="currentColor" />
        </button>

        <button
          type="button"
          title={track ? 'Playback Speed' : idleUtilityTooltip}
          aria-label={`Playback speed ${playback.playbackRate}x`}
          aria-disabled={!track}
          onClick={cycleSpeed}
          className={track ? 'encore-icon-hover' : undefined}
          style={{
            background: 'transparent',
            border: 'none',
            padding: '2px 4px',
            cursor: track ? 'pointer' : 'not-allowed',
            opacity: track ? 1 : 0.4,
            color:
              track && playback.playbackRate !== 1
                ? ENCORE.accentGreen
                : ENCORE.textSecondary,
            fontSize: 11,
            fontWeight: 700,
            fontVariantNumeric: 'tabular-nums',
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          {playback.playbackRate}x
        </button>

        <button
          type="button"
          title={track ? 'Sleep Timer' : idleUtilityTooltip}
          aria-label="Toggle Sleep Timer"
          aria-disabled={!track}
          onClick={cycleSleepTimer}
          className={track ? 'encore-icon-hover' : undefined}
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: track ? 'pointer' : 'not-allowed',
            opacity: track ? 1 : 0.4,
            color: track && hasSleep ? ENCORE.accentGreen : ENCORE.textSecondary,
            display: 'flex',
            flexShrink: 0,
          }}
        >
          <Ionicons name="moon-outline" size={15} color="currentColor" />
        </button>

        <button
          type="button"
          title={track && !isLive ? 'A–B Loop' : idleUtilityTooltip}
          aria-label="Toggle A–B Loop"
          aria-disabled={!track || isLive}
          onClick={cycleABLoop}
          className={track && !isLive ? 'encore-icon-hover' : undefined}
          style={{
            background: 'transparent',
            border: 'none',
            padding: '2px 4px',
            cursor: track && !isLive ? 'pointer' : 'not-allowed',
            opacity: track && !isLive ? 1 : 0.4,
            color: track && hasLoop ? ENCORE.accentGreen : ENCORE.textSecondary,
            fontSize: 10.5,
            fontWeight: 700,
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          A-B
        </button>

        <button
          type="button"
          title="Live Halqah · Synced Listening Room"
          aria-label="Open Live Halqah"
          onClick={() => onNavigate?.('/halqah')}
          className="encore-icon-hover"
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: 'pointer',
            color: ENCORE.textSecondary,
            display: 'flex',
          }}
        >
          <Ionicons name="radio-outline" size={16} color="currentColor" />
        </button>

        {onToggleConnect ? (
          <button
            type="button"
            title="Lawaih Connect · Switch Device & Quality"
            aria-label="Open Lawaih Connect device picker"
            onClick={onToggleConnect}
            className="encore-icon-hover"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: 'pointer',
              color: connectOpen ? ENCORE.accentGreen : ENCORE.textSecondary,
              display: 'flex',
            }}
          >
            <Ionicons name="phone-portrait-outline" size={16} color="currentColor" />
          </button>
        ) : null}

        {onOpenDriveMode ? (
          <button
            type="button"
            title="Car / Drive Mode"
            aria-label="Open Drive Mode"
            onClick={onOpenDriveMode}
            className="encore-icon-hover"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: 'pointer',
              color: ENCORE.textSecondary,
              display: 'flex',
            }}
          >
            <Ionicons name="car-outline" size={17} color="currentColor" />
          </button>
        ) : null}

        <button
          type="button"
          aria-label={playback.isMuted ? 'Unmute' : 'Mute'}
          onClick={toggleMute}
          className="encore-icon-hover"
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: 'pointer',
            color: ENCORE.textSecondary,
            display: 'flex',
          }}
        >
          <Ionicons
            name={
              effectiveVolume === 0
                ? 'volume-mute-outline'
                : effectiveVolume < 0.5
                ? 'volume-low-outline'
                : 'volume-medium-outline'
            }
            size={18}
            color="currentColor"
          />
        </button>

        <div
          className="encore-range-wrap"
          role="slider"
          tabIndex={0}
          aria-label="Volume"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(effectiveVolume * 100)}
          onPointerDown={handleVolumePointerDown}
          onPointerMove={handleVolumePointerMove}
          onPointerUp={handleVolumePointerUp}
          onPointerCancel={() => {
            draggingVolRef.current = false;
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
              e.preventDefault();
              setVolume(Math.min(1, effectiveVolume + 0.05));
            } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
              e.preventDefault();
              setVolume(Math.max(0, effectiveVolume - 0.05));
            }
          }}
          style={{
            width: isCompactDesktop ? 64 : 88,
            padding: '6px 0',
            cursor: 'pointer',
            flexShrink: 0,
            touchAction: 'none',
          }}
        >
          <div className="encore-range-track">
            <div
              className="encore-range-fill"
              style={{ width: `${Math.round(effectiveVolume * 100)}%` }}
            >
              <span className="encore-range-thumb" />
            </div>
          </div>
        </div>

        <button
          type="button"
          title="Fullscreen Now Playing"
          aria-label="Open Fullscreen Now Playing"
          onClick={onOpenFullPlayer}
          className="encore-icon-hover"
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: 'pointer',
            color: ENCORE.textSecondary,
            display: 'flex',
          }}
        >
          <Ionicons name="expand-outline" size={16} color="currentColor" />
        </button>
      </div>
    </footer>
  );
};

const styles = StyleSheet.create({
  nativeMini: {
    marginHorizontal: 8,
    marginBottom: 6,
    borderRadius: 8,
    overflow: 'hidden',
  },
  nativeMiniRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 8,
    paddingVertical: 7,
    gap: 10,
  },
  nativeMiniTitle: {
    color: ENCORE.textPrimary,
    fontSize: 13.5,
    fontWeight: '600',
  },
  nativeMiniSub: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 12,
  },
  nativeTouchBtn: {
    minWidth: 44,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeProgressBg: {
    height: 2,
    backgroundColor: 'rgba(255,255,255,0.2)',
    marginHorizontal: 8,
  },
  nativeProgressFill: {
    height: 2,
    backgroundColor: '#FFF',
  },
});
