import React, { useEffect, useRef, useState } from 'react';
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

const SPEED_OPTIONS = [0.75, 1, 1.25, 1.5, 1.75, 2] as const;
const SLEEP_MINUTE_OPTIONS = [15, 30, 45, 60] as const;
const MIST_TEAL = '#6FB3B3';

type PlayerPopoverKey = 'sleep' | 'speed' | 'more' | null;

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
  const [activePopover, setActivePopover] = useState<PlayerPopoverKey>(null);
  const [selectedSleepMinutes, setSelectedSleepMinutes] = useState<number | null>(null);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const [volumeHovering, setVolumeHovering] = useState(false);
  const [volumeDragging, setVolumeDragging] = useState(false);
  const [volumeFocused, setVolumeFocused] = useState(false);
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
  const volumePercent = Math.round(effectiveVolume * 100);

  // Live 1s countdown ticker ONLY while a timed sleep timer is active
  useEffect(() => {
    if (!playback.sleepTimerEndsAt) {
      setSelectedSleepMinutes(null);
      return;
    }
    setNowTs(Date.now());
    const id = setInterval(() => {
      setNowTs(Date.now());
    }, 1000);
    return () => clearInterval(id);
  }, [playback.sleepTimerEndsAt]);

  // Close track-dependent popovers if track becomes idle
  useEffect(() => {
    if (!track && (activePopover === 'sleep' || activePopover === 'speed')) {
      setActivePopover(null);
    }
  }, [track, activePopover]);

  // Global outside-click & Escape auto-close for player popovers
  useEffect(() => {
    if (Platform.OS !== 'web' || !activePopover) return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-player-popover-root]')) return;
      setActivePopover(null);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActivePopover(null);
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [activePopover]);

  const handleSelectSpeed = (rate: number) => {
    if (!track) return;
    setPlaybackRate(rate);
    setActivePopover(null);
    showToast(`Playback speed ${rate}×`);
  };

  const handleSelectSleepTimer = (opt: number | 'end_of_track' | null) => {
    if (opt !== null && !track) return;
    setSleepTimer(opt);
    setActivePopover(null);
    if (opt === null) {
      setSelectedSleepMinutes(null);
      showToast('Sleep timer off');
    } else if (opt === 'end_of_track') {
      setSelectedSleepMinutes(null);
      showToast('Sleep timer: end of track');
    } else {
      setSelectedSleepMinutes(opt);
      showToast(`Sleep timer set for ${opt} minutes`);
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

  // DESKTOP PLAYBACK BAR (72px, 3-column grid)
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
    setVolumeDragging(true);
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
    setVolumeDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
    setVolume(getRatioFromClientX(e.currentTarget, e.clientX));
  };

  const displayProgressRatio =
    scrubPreviewRatio !== null ? scrubPreviewRatio : progressRatio;
  const displayPositionSec =
    scrubPreviewRatio !== null && durationSec > 0
      ? scrubPreviewRatio * durationSec
      : positionSec;

  const hasLoopA = Boolean(track && !isLive && playback.abLoop.aMillis !== null);
  const hasLoopAB = Boolean(hasLoopA && playback.abLoop.bMillis !== null);
  const loopARatio =
    hasLoopA && durationSec > 0
      ? Math.max(0, Math.min(1, (playback.abLoop.aMillis || 0) / 1000 / durationSec))
      : null;
  const loopBRatio =
    hasLoopAB && durationSec > 0
      ? Math.max(
          loopARatio ?? 0,
          Math.min(1, (playback.abLoop.bMillis || 0) / 1000 / durationSec)
        )
      : null;

  const sleepRemainingSec = playback.sleepTimerEndsAt
    ? Math.max(0, Math.ceil((playback.sleepTimerEndsAt - nowTs) / 1000))
    : null;
  const sleepRemainingLabel =
    sleepRemainingSec !== null ? formatPosition(sleepRemainingSec) : null;
  const hasSleep = Boolean(
    track && (playback.sleepTimerEndsAt || playback.sleepTimerEndOfTrack)
  );
  const hasCustomSpeed = Boolean(track && playback.playbackRate !== 1);

  const showStudyToolsInline = width >= 1060;
  const showSecondaryInline = width >= 1360;
  const showFullUpNextPill = width >= 1520;
  const showUpNextCompact = width >= 1180 && width < 1520;
  const isCompactDesktop = width < 1180;
  const idleUtilityTooltip = 'Play a track to use this control';
  const showVolumeTooltip = volumeHovering || volumeDragging || volumeFocused;

  const sleepTooltip = !track
    ? idleUtilityTooltip
    : sleepRemainingLabel
    ? `Sleep Timer · ${sleepRemainingLabel} left`
    : playback.sleepTimerEndOfTrack
    ? 'Sleep Timer · End of track'
    : 'Sleep Timer';

  const abLoopTooltip = !track
    ? idleUtilityTooltip
    : isLive
    ? 'A–B Loop unavailable on live streams'
    : hasLoopAB
    ? `A–B Loop active (${formatPosition((playback.abLoop.aMillis || 0) / 1000)}–${formatPosition((playback.abLoop.bMillis || 0) / 1000)}) · Click to clear`
    : hasLoopA
    ? `Point A set at ${formatPosition((playback.abLoop.aMillis || 0) / 1000)} · Click to set Point B`
    : 'A–B Loop · Click to set Point A';

  const moreBadgeActive =
    (!showStudyToolsInline && (hasCustomSpeed || hasSleep || hasLoopA)) ||
    (!showSecondaryInline && connectOpen);

  return (
    <footer
      aria-label="Audio player"
      style={{
        height: 72,
        padding: '0 16px',
        backgroundColor: ENCORE.bgBlack,
        display: 'grid',
        gridTemplateColumns: isCompactDesktop
          ? 'minmax(160px, 0.9fr) minmax(240px, 1.2fr) minmax(240px, 1.15fr)'
          : 'minmax(190px, 0.92fr) minmax(280px, 1.15fr) minmax(380px, 1.28fr)',
        columnGap: 14,
        alignItems: 'center',
        flexShrink: 0,
        position: 'relative',
        zIndex: Z_INDEX.PLAYER_BAR,
        overflow: 'visible',
      }}
    >
      {/* Left: Active Track Meta */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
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
                size={54}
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
              title={isLiked ? 'Remove from Liked' : 'Save to Liked'}
              onClick={() => toggleLike(track.id)}
              className={`encore-icon-hover${isLiked ? ' is-active' : ''}`}
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                cursor: 'pointer',
                color: isLiked ? MIST_TEAL : ENCORE.textSecondary,
                display: 'flex',
                flexShrink: 0,
              }}
            >
              <Ionicons
                name={isLiked ? 'heart' : 'heart-outline'}
                size={16}
                color={isLiked ? MIST_TEAL : 'currentColor'}
              />
            </button>

            <button
              type="button"
              aria-label="Download track"
              title={isDownloaded ? 'Saved for offline' : 'Download track'}
              onClick={() => openDownloadSheet(track)}
              className={`encore-icon-hover${isDownloaded ? ' is-active' : ''}`}
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                cursor: 'pointer',
                color: isDownloaded ? MIST_TEAL : ENCORE.textSecondary,
                display: 'flex',
                flexShrink: 0,
              }}
            >
              {typeof dlPct === 'number' ? (
                <ActivityIndicator size="small" color={MIST_TEAL} />
              ) : (
                <Ionicons
                  name={isDownloaded ? 'checkmark-circle' : 'arrow-down-circle-outline'}
                  size={16}
                  color={isDownloaded ? MIST_TEAL : 'currentColor'}
                />
              )}
            </button>
          </>
        ) : (
          <div
            style={{
              color: ENCORE.textSubdued,
              fontSize: 13,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            Select a recitation or lecture to listen
          </div>
        )}
      </div>

      {/* Center: Playback Controls + Scrubber (with A-B markers) */}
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
            title={track && !isLive ? 'Shuffle' : idleUtilityTooltip}
            disabled={!track || isLive}
            onClick={toggleShuffle}
            className={`encore-icon-hover${playback.isShuffle ? ' is-active' : ''}`}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: track && !isLive ? 'pointer' : 'default',
              opacity: track && !isLive ? 1 : 0.38,
              color: playback.isShuffle ? MIST_TEAL : ENCORE.textSecondary,
              display: 'flex',
              position: 'relative',
            }}
          >
            <Ionicons name="shuffle" size={16} color="currentColor" />
            {track && !isLive && playback.isShuffle ? (
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  bottom: -2,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: 4,
                  height: 4,
                  borderRadius: '50%',
                  backgroundColor: MIST_TEAL,
                }}
              />
            ) : null}
          </button>

          <button
            type="button"
            aria-label="Previous track"
            title={track && !isLive ? 'Previous' : idleUtilityTooltip}
            disabled={!track || isLive}
            onClick={playPrevious}
            className="encore-icon-hover"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: track && !isLive ? 'pointer' : 'default',
              opacity: track && !isLive ? 1 : 0.38,
              color: ENCORE.textSecondary,
              display: 'flex',
            }}
          >
            <Ionicons name="play-skip-back" size={16} color="currentColor" />
          </button>

          <button
            type="button"
            aria-label={playback.isPlaying ? 'Pause' : 'Play'}
            title={track ? (playback.isPlaying ? 'Pause' : 'Play') : idleUtilityTooltip}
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
              opacity: track ? 1 : 0.38,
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
            title={track && !isLive ? 'Next' : idleUtilityTooltip}
            disabled={!track || isLive}
            onClick={playNext}
            className="encore-icon-hover"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: track && !isLive ? 'pointer' : 'default',
              opacity: track && !isLive ? 1 : 0.38,
              color: ENCORE.textSecondary,
              display: 'flex',
            }}
          >
            <Ionicons name="play-skip-forward" size={16} color="currentColor" />
          </button>

          <button
            type="button"
            aria-label="Cycle repeat mode"
            title={
              track && !isLive
                ? playback.repeatMode === 'one'
                  ? 'Repeat One'
                  : playback.repeatMode === 'all'
                  ? 'Repeat All'
                  : 'Repeat Off'
                : idleUtilityTooltip
            }
            disabled={!track || isLive}
            onClick={cycleRepeatMode}
            className={`encore-icon-hover${playback.repeatMode !== 'off' ? ' is-active' : ''}`}
            style={{
              background: 'transparent',
              border: 'none',
              padding: 4,
              cursor: track && !isLive ? 'pointer' : 'default',
              opacity: track && !isLive ? 1 : 0.38,
              color: playback.repeatMode !== 'off' ? MIST_TEAL : ENCORE.textSecondary,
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
                  color: MIST_TEAL,
                }}
              >
                1
              </span>
            ) : null}
            {track && !isLive && playback.repeatMode !== 'off' ? (
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  bottom: -2,
                  left: '50%',
                  transform: 'translateX(-50%)',
                  width: 4,
                  height: 4,
                  borderRadius: '50%',
                  backgroundColor: MIST_TEAL,
                }}
              />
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
              className="tabular-nums"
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
                {/* Highlighted A-B Loop Range Segment */}
                {loopARatio !== null && loopBRatio !== null ? (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      top: 0,
                      bottom: 0,
                      left: `${(loopARatio * 100).toFixed(2)}%`,
                      width: `${Math.max(0.5, (loopBRatio - loopARatio) * 100).toFixed(2)}%`,
                      backgroundColor: 'rgba(111, 179, 179, 0.5)',
                      borderRadius: 9999,
                      pointerEvents: 'none',
                      zIndex: 1,
                    }}
                  />
                ) : null}

                <div
                  className="encore-range-fill"
                  style={{
                    width: `${Math.round(displayProgressRatio * 1000) / 10}%`,
                    zIndex: 2,
                  }}
                >
                  <span className="encore-range-thumb" />
                </div>

                {/* Vertical Teal Tick Marker for Point A */}
                {loopARatio !== null ? (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: `${(loopARatio * 100).toFixed(2)}%`,
                      top: -4,
                      width: 2,
                      height: 12,
                      borderRadius: 1,
                      transform: 'translateX(-1px)',
                      backgroundColor: MIST_TEAL,
                      boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.65)',
                      pointerEvents: 'none',
                      zIndex: 3,
                    }}
                  />
                ) : null}

                {/* Vertical Teal Tick Marker for Point B */}
                {loopBRatio !== null ? (
                  <div
                    aria-hidden="true"
                    style={{
                      position: 'absolute',
                      left: `${(loopBRatio * 100).toFixed(2)}%`,
                      top: -4,
                      width: 2,
                      height: 12,
                      borderRadius: 1,
                      transform: 'translateX(-1px)',
                      backgroundColor: MIST_TEAL,
                      boxShadow: '0 0 0 1px rgba(0, 0, 0, 0.65)',
                      pointerEvents: 'none',
                      zIndex: 3,
                    }}
                  />
                ) : null}
              </div>
            </div>

            <span
              className="tabular-nums"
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

      {/* Right: Up Next + Utility Controls + Study Popovers + Volume */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: showSecondaryInline ? 6 : 4,
          minWidth: 0,
          whiteSpace: 'nowrap',
        }}
      >
        {/* Up Next Preview — strictly flexShrink: 0 so it NEVER squishes into a sliver */}
        {!isLive && upNextTrack && showFullUpNextPill ? (
          <button
            type="button"
            aria-label={`Up Next: ${upNextTrack.title}`}
            title={`Up Next: ${upNextTrack.title}`}
            data-tooltip={`Up Next: ${upNextTrack.title}`}
            data-tooltip-pos="top"
            onClick={() => onToggleRightPanel('queue')}
            className="lawaih-tooltip"
            style={{
              minWidth: 112,
              maxWidth: 164,
              height: 32,
              padding: '0 8px 0 4px',
              borderRadius: 6,
              border: `1px solid ${ENCORE.borderSubtle}`,
              backgroundColor: 'rgba(255,255,255,0.05)',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <div style={{ flexShrink: 0, borderRadius: 3, overflow: 'hidden' }}>
              <SmartArtwork
                uri={upNextTrack.cover_url || upNextTrack.reciter?.avatar_url}
                title={upNextTrack.title}
                categoryHint={upNextTrack.category?.slug || 'quran'}
                size={22}
                borderRadius={3}
              />
            </div>
            <div style={{ minWidth: 0, textAlign: 'left', overflow: 'hidden' }}>
              <div
                style={{
                  fontSize: 9.5,
                  fontWeight: 700,
                  textTransform: 'uppercase',
                  letterSpacing: '0.04em',
                  color: MIST_TEAL,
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
        ) : !isLive && upNextTrack && showUpNextCompact ? (
          <button
            type="button"
            aria-label={`Up Next: ${upNextTrack.title}`}
            title={`Up Next: ${upNextTrack.title}`}
            data-tooltip={`Up Next: ${upNextTrack.title}`}
            data-tooltip-pos="top"
            onClick={() => onToggleRightPanel('queue')}
            className="lawaih-tooltip"
            style={{
              width: 30,
              minWidth: 30,
              height: 30,
              padding: 3,
              borderRadius: 6,
              border: `1px solid ${ENCORE.borderSubtle}`,
              backgroundColor: 'rgba(255,255,255,0.06)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <SmartArtwork
              uri={upNextTrack.cover_url || upNextTrack.reciter?.avatar_url}
              title={upNextTrack.title}
              categoryHint={upNextTrack.category?.slug || 'quran'}
              size={22}
              borderRadius={3}
            />
          </button>
        ) : null}

        {/* Now Playing View (global utility) */}
        <button
          type="button"
          title="Now Playing View"
          aria-label="Toggle Now Playing View"
          data-tooltip="Now Playing"
          data-tooltip-pos="top"
          onClick={() => onToggleRightPanel('now-playing')}
          className={`encore-icon-hover lawaih-tooltip${
            rightPanelOpen && rightPanelMode === 'now-playing' ? ' is-active' : ''
          }`}
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: 'pointer',
            color:
              rightPanelOpen && rightPanelMode === 'now-playing'
                ? MIST_TEAL
                : ENCORE.textSecondary,
            display: 'flex',
            flexShrink: 0,
            position: 'relative',
          }}
        >
          <Ionicons name="play-circle-outline" size={17} color="currentColor" />
        </button>

        {/* Lyrics / Synced Mushaf (disabled in idle state) */}
        <button
          type="button"
          title={track ? 'Lyrics & Synced Mushaf (L)' : idleUtilityTooltip}
          aria-label="Toggle Lyrics & Synced Mushaf"
          aria-pressed={Boolean(track && lyricsOpen)}
          aria-disabled={!track}
          data-tooltip={track ? 'Synced Mushaf & Lyrics' : idleUtilityTooltip}
          data-tooltip-pos="top"
          onClick={() => {
            if (!track) return;
            onToggleLyrics();
          }}
          className={`${track ? 'encore-icon-hover ' : ''}${
            track && lyricsOpen ? 'is-active ' : ''
          }lawaih-tooltip`}
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: track ? 'pointer' : 'not-allowed',
            opacity: track ? 1 : 0.38,
            color: track && lyricsOpen ? MIST_TEAL : ENCORE.textSecondary,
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
                backgroundColor: MIST_TEAL,
              }}
            />
          ) : null}
        </button>

        {/* Queue (global utility) */}
        <button
          type="button"
          title="Queue"
          aria-label="Toggle Queue"
          data-tooltip="Queue"
          data-tooltip-pos="top"
          onClick={() => onToggleRightPanel('queue')}
          className={`encore-icon-hover lawaih-tooltip${
            rightPanelOpen && rightPanelMode === 'queue' ? ' is-active' : ''
          }`}
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: 'pointer',
            color:
              rightPanelOpen && rightPanelMode === 'queue'
                ? MIST_TEAL
                : ENCORE.textSecondary,
            display: 'flex',
            flexShrink: 0,
          }}
        >
          <Ionicons name="list" size={17} color="currentColor" />
        </button>

        {/* Inline Study Tools (Playback Speed, Sleep Timer, A-B Loop) at >= 1060px */}
        {showStudyToolsInline ? (
          <>
            {/* Playback Speed Popover */}
            <div data-player-popover-root="speed" style={{ position: 'relative', flexShrink: 0 }}>
              <button
                type="button"
                title={track ? `Playback Speed (${playback.playbackRate}×)` : idleUtilityTooltip}
                aria-label={`Playback speed ${playback.playbackRate}x`}
                aria-haspopup="menu"
                aria-expanded={activePopover === 'speed'}
                aria-disabled={!track}
                data-tooltip={track ? 'Playback Speed' : idleUtilityTooltip}
                data-tooltip-pos="top"
                onClick={() => {
                  if (!track) return;
                  setActivePopover((prev) => (prev === 'speed' ? null : 'speed'));
                }}
                className={`${track ? 'encore-icon-hover ' : ''}${
                  hasCustomSpeed ? 'is-active ' : ''
                }lawaih-tooltip tabular-nums`}
                style={{
                  minWidth: 36,
                  height: 24,
                  padding: '0 5px',
                  borderRadius: 6,
                  background: hasCustomSpeed ? 'rgba(52, 136, 136, 0.2)' : 'transparent',
                  border: hasCustomSpeed
                    ? '1px solid rgba(111, 179, 179, 0.5)'
                    : '1px solid transparent',
                  cursor: track ? 'pointer' : 'not-allowed',
                  opacity: track ? 1 : 0.38,
                  color: hasCustomSpeed ? MIST_TEAL : ENCORE.textSecondary,
                  fontSize: 11,
                  fontWeight: 700,
                  fontVariantNumeric: 'tabular-nums',
                  textAlign: 'center',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {playback.playbackRate}x
              </button>

              {track && activePopover === 'speed' ? (
                <div
                  role="menu"
                  aria-label="Playback speed"
                  style={{
                    position: 'absolute',
                    bottom: 36,
                    right: 0,
                    width: 156,
                    backgroundColor: ENCORE.bgCharcoal,
                    borderRadius: ENCORE.radiusCard,
                    padding: 4,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    boxShadow: '0 16px 32px rgba(0, 0, 0, 0.65)',
                    zIndex: Z_INDEX.POPOVER_MENU,
                  }}
                >
                  <div
                    style={{
                      padding: '6px 10px 4px',
                      fontSize: 10.5,
                      fontWeight: 700,
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                      color: ENCORE.textSubdued,
                    }}
                  >
                    Playback Speed
                  </div>
                  {SPEED_OPTIONS.map((rate) => {
                    const selected = playback.playbackRate === rate;
                    return (
                      <button
                        key={rate}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        onClick={() => handleSelectSpeed(rate)}
                        className="encore-sidebar-row tabular-nums"
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          borderRadius: 4,
                          border: 'none',
                          background: selected ? 'rgba(52, 136, 136, 0.16)' : 'transparent',
                          color: selected ? MIST_TEAL : ENCORE.textPrimary,
                          fontSize: 12.5,
                          fontWeight: selected ? 700 : 500,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                        }}
                      >
                        <span>{rate === 1 ? '1x · Normal' : `${rate}x`}</span>
                        {selected ? (
                          <Ionicons name="checkmark" size={15} color={MIST_TEAL} />
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>

            {/* Sleep Timer Popover with Live Countdown */}
            <div data-player-popover-root="sleep" style={{ position: 'relative', flexShrink: 0 }}>
              <button
                type="button"
                title={sleepTooltip}
                aria-label={sleepTooltip}
                aria-haspopup="menu"
                aria-expanded={activePopover === 'sleep'}
                aria-disabled={!track}
                data-tooltip={sleepTooltip}
                data-tooltip-pos="top"
                onClick={() => {
                  if (!track) return;
                  setActivePopover((prev) => (prev === 'sleep' ? null : 'sleep'));
                }}
                className={`${track ? 'encore-icon-hover ' : ''}${
                  hasSleep ? 'is-active ' : ''
                }lawaih-tooltip`}
                style={{
                  height: 24,
                  padding: hasSleep ? '0 6px' : '0 4px',
                  borderRadius: 6,
                  background: hasSleep ? 'rgba(52, 136, 136, 0.2)' : 'transparent',
                  border: hasSleep
                    ? '1px solid rgba(111, 179, 179, 0.5)'
                    : '1px solid transparent',
                  cursor: track ? 'pointer' : 'not-allowed',
                  opacity: track ? 1 : 0.38,
                  color: hasSleep ? MIST_TEAL : ENCORE.textSecondary,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  flexShrink: 0,
                  whiteSpace: 'nowrap',
                }}
              >
                <Ionicons
                  name={hasSleep ? 'moon' : 'moon-outline'}
                  size={14}
                  color="currentColor"
                />
                {hasSleep ? (
                  <span
                    className="tabular-nums"
                    style={{
                      fontSize: 10.5,
                      fontWeight: 700,
                      fontVariantNumeric: 'tabular-nums',
                      color: MIST_TEAL,
                    }}
                  >
                    {sleepRemainingLabel ?? 'End'}
                  </span>
                ) : null}
              </button>

              {track && activePopover === 'sleep' ? (
                <div
                  role="menu"
                  aria-label="Sleep Timer"
                  style={{
                    position: 'absolute',
                    bottom: 36,
                    right: 0,
                    width: 196,
                    backgroundColor: ENCORE.bgCharcoal,
                    borderRadius: ENCORE.radiusCard,
                    padding: 4,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    boxShadow: '0 16px 32px rgba(0, 0, 0, 0.65)',
                    zIndex: Z_INDEX.POPOVER_MENU,
                  }}
                >
                  <div
                    style={{
                      padding: '6px 10px 5px',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        letterSpacing: '0.05em',
                        textTransform: 'uppercase',
                        color: ENCORE.textSubdued,
                      }}
                    >
                      Sleep Timer
                    </span>
                    {sleepRemainingLabel ? (
                      <span
                        className="tabular-nums"
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: MIST_TEAL,
                          fontVariantNumeric: 'tabular-nums',
                        }}
                      >
                        {sleepRemainingLabel}
                      </span>
                    ) : playback.sleepTimerEndOfTrack ? (
                      <span style={{ fontSize: 10.5, fontWeight: 700, color: MIST_TEAL }}>
                        End of track
                      </span>
                    ) : null}
                  </div>

                  {SLEEP_MINUTE_OPTIONS.map((mins) => {
                    const selected =
                      Boolean(playback.sleepTimerEndsAt) && selectedSleepMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        role="menuitemradio"
                        aria-checked={selected}
                        onClick={() => handleSelectSleepTimer(mins)}
                        className="encore-sidebar-row"
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          borderRadius: 4,
                          border: 'none',
                          background: selected ? 'rgba(52, 136, 136, 0.16)' : 'transparent',
                          color: selected ? MIST_TEAL : ENCORE.textPrimary,
                          fontSize: 12.5,
                          fontWeight: selected ? 700 : 500,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: 'pointer',
                        }}
                      >
                        <span>{mins} min</span>
                        {selected ? (
                          <Ionicons name="checkmark" size={15} color={MIST_TEAL} />
                        ) : null}
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={playback.sleepTimerEndOfTrack}
                    onClick={() => handleSelectSleepTimer('end_of_track')}
                    className="encore-sidebar-row"
                    style={{
                      width: '100%',
                      padding: '7px 10px',
                      borderRadius: 4,
                      border: 'none',
                      background: playback.sleepTimerEndOfTrack
                        ? 'rgba(52, 136, 136, 0.16)'
                        : 'transparent',
                      color: playback.sleepTimerEndOfTrack ? MIST_TEAL : ENCORE.textPrimary,
                      fontSize: 12.5,
                      fontWeight: playback.sleepTimerEndOfTrack ? 700 : 500,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      cursor: 'pointer',
                    }}
                  >
                    <span>End of track</span>
                    {playback.sleepTimerEndOfTrack ? (
                      <Ionicons name="checkmark" size={15} color={MIST_TEAL} />
                    ) : null}
                  </button>

                  {hasSleep ? (
                    <div
                      style={{
                        borderTop: `1px solid ${ENCORE.borderSubtle}`,
                        marginTop: 4,
                        paddingTop: 4,
                      }}
                    >
                      <button
                        type="button"
                        role="menuitem"
                        onClick={() => handleSelectSleepTimer(null)}
                        className="encore-sidebar-row"
                        style={{
                          width: '100%',
                          padding: '7px 10px',
                          borderRadius: 4,
                          border: 'none',
                          background: 'transparent',
                          color: ENCORE.textSecondary,
                          fontSize: 12.5,
                          fontWeight: 600,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          cursor: 'pointer',
                        }}
                      >
                        <Ionicons name="close-circle-outline" size={15} color="currentColor" />
                        <span>Turn off timer</span>
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>

            {/* A-B Loop — strictly single-line nowrap, active Mist Teal highlight + dot */}
            <button
              type="button"
              title={abLoopTooltip}
              aria-label="Toggle A–B Loop"
              aria-pressed={hasLoopA}
              aria-disabled={!track || isLive}
              data-tooltip={abLoopTooltip}
              data-tooltip-pos="top"
              onClick={cycleABLoop}
              className={`${track && !isLive ? 'encore-icon-hover ' : ''}${
                hasLoopA ? 'is-active ' : ''
              }lawaih-tooltip`}
              style={{
                minWidth: 36,
                height: 24,
                padding: '0 6px',
                borderRadius: 6,
                background: hasLoopAB
                  ? 'rgba(52, 136, 136, 0.28)'
                  : hasLoopA
                  ? 'rgba(52, 136, 136, 0.16)'
                  : 'transparent',
                border: hasLoopA
                  ? '1px solid rgba(111, 179, 179, 0.58)'
                  : '1px solid transparent',
                cursor: track && !isLive ? 'pointer' : 'not-allowed',
                opacity: track && !isLive ? 1 : 0.38,
                color: hasLoopA ? MIST_TEAL : ENCORE.textSecondary,
                fontSize: 10.5,
                fontWeight: 700,
                lineHeight: 1,
                letterSpacing: '0.02em',
                whiteSpace: 'nowrap',
                flexShrink: 0,
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
              }}
            >
              <span>{hasLoopA && !hasLoopAB ? 'A·' : 'A-B'}</span>
              {hasLoopA ? (
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    bottom: -5,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 4,
                    height: 4,
                    borderRadius: '50%',
                    backgroundColor: MIST_TEAL,
                  }}
                />
              ) : null}
            </button>
          </>
        ) : null}

        {/* Secondary Global Utilities: Inline >= 1360px, grouped into More popover < 1360px */}
        {showSecondaryInline ? (
          <>
            <button
              type="button"
              title="Live Halqah · Synced Listening Room"
              aria-label="Open Live Halqah"
              data-tooltip="Live Halqah"
              data-tooltip-pos="top"
              onClick={() => onNavigate?.('/halqah')}
              className="encore-icon-hover lawaih-tooltip"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                cursor: 'pointer',
                color: ENCORE.textSecondary,
                display: 'flex',
                flexShrink: 0,
              }}
            >
              <Ionicons name="radio-outline" size={16} color="currentColor" />
            </button>

            {onToggleConnect ? (
              <button
                type="button"
                title="Lawaih Connect · Switch Device & Quality"
                aria-label="Open Lawaih Connect device picker"
                data-tooltip="Lawaih Connect"
                data-tooltip-pos="top"
                onClick={onToggleConnect}
                className={`encore-icon-hover lawaih-tooltip${connectOpen ? ' is-active' : ''}`}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 4,
                  cursor: 'pointer',
                  color: connectOpen ? MIST_TEAL : ENCORE.textSecondary,
                  display: 'flex',
                  flexShrink: 0,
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
                data-tooltip="Car Mode"
                data-tooltip-pos="top"
                onClick={onOpenDriveMode}
                className="encore-icon-hover lawaih-tooltip"
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 4,
                  cursor: 'pointer',
                  color: ENCORE.textSecondary,
                  display: 'flex',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="car-outline" size={17} color="currentColor" />
              </button>
            ) : null}
          </>
        ) : (
          <div data-player-popover-root="more" style={{ position: 'relative', flexShrink: 0 }}>
            <button
              type="button"
              title="More Player Tools"
              aria-label="More player tools"
              aria-haspopup="menu"
              aria-expanded={activePopover === 'more'}
              data-tooltip="More Tools"
              data-tooltip-pos="top"
              onClick={() => setActivePopover((prev) => (prev === 'more' ? null : 'more'))}
              className={`encore-icon-hover lawaih-tooltip${
                activePopover === 'more' || moreBadgeActive ? ' is-active' : ''
              }`}
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                cursor: 'pointer',
                color:
                  activePopover === 'more' || moreBadgeActive
                    ? MIST_TEAL
                    : ENCORE.textSecondary,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                position: 'relative',
                flexShrink: 0,
              }}
            >
              <Ionicons name="ellipsis-horizontal" size={17} color="currentColor" />
              {moreBadgeActive ? (
                <span
                  aria-hidden="true"
                  style={{
                    position: 'absolute',
                    bottom: -2,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 4,
                    height: 4,
                    borderRadius: '50%',
                    backgroundColor: MIST_TEAL,
                  }}
                />
              ) : null}
            </button>

            {activePopover === 'more' ? (
              <div
                role="menu"
                aria-label="More player tools"
                style={{
                  position: 'absolute',
                  bottom: 36,
                  right: 0,
                  width: 224,
                  backgroundColor: ENCORE.bgCharcoal,
                  borderRadius: ENCORE.radiusCard,
                  padding: 6,
                  border: `1px solid ${ENCORE.borderStrong}`,
                  boxShadow: '0 16px 32px rgba(0, 0, 0, 0.65)',
                  zIndex: Z_INDEX.POPOVER_MENU,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                {!showStudyToolsInline ? (
                  <>
                    <div
                      style={{
                        padding: '4px 8px',
                        fontSize: 10.5,
                        fontWeight: 700,
                        letterSpacing: '0.05em',
                        textTransform: 'uppercase',
                        color: ENCORE.textSubdued,
                      }}
                    >
                      Study Controls
                    </div>
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        gap: 4,
                        padding: '2px 6px 6px',
                      }}
                    >
                      {SPEED_OPTIONS.map((rate) => {
                        const selected = Boolean(track && playback.playbackRate === rate);
                        return (
                          <button
                            key={rate}
                            type="button"
                            aria-disabled={!track}
                            onClick={() => handleSelectSpeed(rate)}
                            className="tabular-nums"
                            style={{
                              height: 26,
                              padding: '0 8px',
                              borderRadius: 6,
                              border: selected
                                ? '1px solid rgba(111, 179, 179, 0.55)'
                                : `1px solid ${ENCORE.borderSubtle}`,
                              background: selected
                                ? 'rgba(52, 136, 136, 0.24)'
                                : ENCORE.bgElevated,
                              color: selected ? MIST_TEAL : ENCORE.textPrimary,
                              fontSize: 11.5,
                              fontWeight: 700,
                              cursor: track ? 'pointer' : 'not-allowed',
                              opacity: track ? 1 : 0.38,
                            }}
                          >
                            {rate}x
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      role="menuitem"
                      aria-disabled={!track || isLive}
                      onClick={() => {
                        if (!track || isLive) return;
                        cycleABLoop();
                      }}
                      className="encore-sidebar-row"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: 4,
                        border: 'none',
                        background: 'transparent',
                        color: hasLoopA ? MIST_TEAL : ENCORE.textPrimary,
                        fontSize: 12.5,
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: track && !isLive ? 'pointer' : 'not-allowed',
                        opacity: track && !isLive ? 1 : 0.38,
                      }}
                    >
                      <span>A–B Loop</span>
                      <span style={{ fontSize: 11, color: hasLoopA ? MIST_TEAL : ENCORE.textSecondary }}>
                        {hasLoopAB ? 'Active' : hasLoopA ? 'Point A' : 'Off'}
                      </span>
                    </button>

                    <button
                      type="button"
                      role="menuitem"
                      aria-disabled={!track}
                      onClick={() => {
                        if (!track) return;
                        handleSelectSleepTimer(hasSleep ? null : 15);
                      }}
                      className="encore-sidebar-row"
                      style={{
                        width: '100%',
                        padding: '8px 10px',
                        borderRadius: 4,
                        border: 'none',
                        background: 'transparent',
                        color: hasSleep ? MIST_TEAL : ENCORE.textPrimary,
                        fontSize: 12.5,
                        fontWeight: 600,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        cursor: track ? 'pointer' : 'not-allowed',
                        opacity: track ? 1 : 0.38,
                      }}
                    >
                      <span>Sleep Timer</span>
                      <span className="tabular-nums" style={{ fontSize: 11, color: hasSleep ? MIST_TEAL : ENCORE.textSecondary }}>
                        {sleepRemainingLabel ?? (playback.sleepTimerEndOfTrack ? 'End' : '15 min')}
                      </span>
                    </button>

                    <div
                      style={{
                        height: 1,
                        backgroundColor: ENCORE.borderSubtle,
                        margin: '4px 0',
                      }}
                    />
                  </>
                ) : null}

                <button
                  type="button"
                  role="menuitem"
                  onClick={() => {
                    setActivePopover(null);
                    onNavigate?.('/halqah');
                  }}
                  className="encore-sidebar-row"
                  style={{
                    width: '100%',
                    padding: '8px 10px',
                    borderRadius: 4,
                    border: 'none',
                    background: 'transparent',
                    color: ENCORE.textPrimary,
                    fontSize: 12.5,
                    fontWeight: 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    cursor: 'pointer',
                  }}
                >
                  <Ionicons name="radio-outline" size={16} color={ENCORE.textSecondary} />
                  <span>Live Halqah</span>
                </button>

                {onToggleConnect ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActivePopover(null);
                      onToggleConnect();
                    }}
                    className="encore-sidebar-row"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: 4,
                      border: 'none',
                      background: 'transparent',
                      color: connectOpen ? MIST_TEAL : ENCORE.textPrimary,
                      fontSize: 12.5,
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons
                      name="phone-portrait-outline"
                      size={16}
                      color={connectOpen ? MIST_TEAL : ENCORE.textSecondary}
                    />
                    <span>Lawaih Connect</span>
                  </button>
                ) : null}

                {onOpenDriveMode ? (
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setActivePopover(null);
                      onOpenDriveMode();
                    }}
                    className="encore-sidebar-row"
                    style={{
                      width: '100%',
                      padding: '8px 10px',
                      borderRadius: 4,
                      border: 'none',
                      background: 'transparent',
                      color: ENCORE.textPrimary,
                      fontSize: 12.5,
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons name="car-outline" size={16} color={ENCORE.textSecondary} />
                    <span>Car / Drive Mode</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        )}

        {/* Volume Mute Button (global utility) */}
        <button
          type="button"
          aria-label={playback.isMuted ? 'Unmute' : 'Mute'}
          title={playback.isMuted ? 'Unmute' : 'Mute'}
          data-tooltip={playback.isMuted ? 'Unmute' : 'Mute'}
          data-tooltip-pos="top"
          onClick={toggleMute}
          className="encore-icon-hover lawaih-tooltip"
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: 'pointer',
            color: ENCORE.textSecondary,
            display: 'flex',
            flexShrink: 0,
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

        {/* Volume Slider with Numeric Percentage Tooltip */}
        <div
          className="encore-range-wrap"
          role="slider"
          tabIndex={0}
          aria-label="Volume"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={volumePercent}
          aria-valuetext={`${volumePercent}%`}
          onPointerEnter={() => setVolumeHovering(true)}
          onPointerLeave={() => setVolumeHovering(false)}
          onFocus={() => setVolumeFocused(true)}
          onBlur={() => setVolumeFocused(false)}
          onPointerDown={handleVolumePointerDown}
          onPointerMove={handleVolumePointerMove}
          onPointerUp={handleVolumePointerUp}
          onPointerCancel={() => {
            draggingVolRef.current = false;
            setVolumeDragging(false);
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
            width: showSecondaryInline ? 84 : 68,
            padding: '6px 0',
            cursor: 'pointer',
            flexShrink: 0,
            touchAction: 'none',
            position: 'relative',
          }}
        >
          {showVolumeTooltip ? (
            <div
              aria-hidden="true"
              className="tabular-nums"
              style={{
                position: 'absolute',
                bottom: 'calc(100% + 6px)',
                left: `${Math.max(10, Math.min(90, volumePercent))}%`,
                transform: 'translateX(-50%)',
                padding: '3px 7px',
                borderRadius: 5,
                backgroundColor: ENCORE.bgCharcoal,
                border: `1px solid ${ENCORE.borderStrong}`,
                color: ENCORE.textPrimary,
                fontSize: 11,
                fontWeight: 700,
                fontVariantNumeric: 'tabular-nums',
                lineHeight: 1.2,
                whiteSpace: 'nowrap',
                pointerEvents: 'none',
                boxShadow: '0 8px 18px rgba(0, 0, 0, 0.55)',
                zIndex: Z_INDEX.POPOVER_MENU,
              }}
            >
              {volumePercent}%
            </div>
          ) : null}

          <div className="encore-range-track">
            <div
              className="encore-range-fill"
              style={{ width: `${volumePercent}%` }}
            >
              <span className="encore-range-thumb" />
            </div>
          </div>
        </div>

        {/* Fullscreen / Expand (strictly disabled in idle state) */}
        <button
          type="button"
          title={track ? 'Fullscreen Now Playing' : idleUtilityTooltip}
          aria-label="Open Fullscreen Now Playing"
          aria-disabled={!track}
          data-tooltip={track ? 'Fullscreen Now Playing' : idleUtilityTooltip}
          data-tooltip-pos="top"
          data-tooltip-align="right"
          onClick={() => {
            if (!track) return;
            onOpenFullPlayer();
          }}
          className={`${track ? 'encore-icon-hover ' : ''}lawaih-tooltip`}
          style={{
            background: 'transparent',
            border: 'none',
            padding: 4,
            cursor: track ? 'pointer' : 'not-allowed',
            opacity: track ? 1 : 0.38,
            color: ENCORE.textSecondary,
            display: 'flex',
            flexShrink: 0,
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
