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
  TABULAR_NUMS_STYLE,
  Z_INDEX,
  isRtlText,
  slugifyLabel,
} from '../../constants/encoreTheme';
import { formatDuration, formatPosition } from '../../utils/formatDuration';
import { useLawaih } from '../../context/LawaihContext';
import { SmartArtwork } from '../SmartArtwork';
import { ContextMenuModal } from './ContextMenuModal';
import { getScholarRoleLabel, resolveScholarRole } from '../../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../../theme/tokens';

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
const SLEEP_PRESETS: Array<{ label: string; value: number | 'end_of_track' }> = [
  { label: '15 min', value: 15 },
  { label: '30 min', value: 30 },
  { label: '45 min', value: 45 },
  { label: '60 min', value: 60 },
  { label: 'End of track', value: 'end_of_track' },
];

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
  const showVolumeSlider = width >= 1040;
  const isWideBar = width >= 1360;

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
    dislikedTrackIds,
    toggleLike,
    toggleDislike,
    showToast,
  } = useLawaih();

  const track = playback.currentTrack;
  const isLive = Boolean(track?.is_live_stream);
  const nextTrack =
    playback.queueIndex >= 0 && playback.queueIndex + 1 < playback.queue.length
      ? playback.queue[playback.queueIndex + 1]
      : null;
  const durationMillis =
    playback.durationMillis > 0
      ? playback.durationMillis
      : (track?.duration_sec || 0) * 1000;
  const durationSec = Math.round(durationMillis / 1000);
  const positionMillis = playback.positionMillis || 0;

  const catSlug = String(track?.category?.slug || track?.category_slug || '').toLowerCase();
  const isSpokenMode = Boolean(
    track &&
      !isLive &&
      (catSlug === 'bayans' || catSlug === 'seerah' || durationSec >= 600)
  );

  const isLiked = Boolean(track && likedTrackIds.includes(track.id));
  const isDisliked = Boolean(track && dislikedTrackIds.includes(track.id));
  const hasLoopA = Boolean(track && !isLive && playback.abLoop.aMillis !== null);
  const hasLoopB = Boolean(track && !isLive && playback.abLoop.bMillis !== null);
  const isABActive = hasLoopA || hasLoopB;
  const hasActiveSleep = Boolean(
    track && (playback.sleepTimerEndsAt || playback.sleepTimerEndOfTrack)
  );
  const hasSecondaryActive = Boolean(hasActiveSleep || isABActive || playback.playbackRate !== 1);

  const [scrubberHovering, setScrubberHovering] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [scrubPreviewRatio, setScrubPreviewRatio] = useState<number | null>(null);
  const [openBarPopover, setOpenBarPopover] = useState<
    'speed' | 'sleep' | 'study' | 'idle-more' | null
  >(null);
  const [playerMenuCoords, setPlayerMenuCoords] = useState<{ x: number; y: number } | null>(null);
  const [volumeHovering, setVolumeHovering] = useState(false);
  const [draggingVol, setDraggingVol] = useState(false);
  const [sleepRemainingSec, setSleepRemainingSec] = useState<number | null>(null);

  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const volRef = useRef<HTMLDivElement | null>(null);
  const draggingSeekRef = useRef(false);
  const draggingVolRef = useRef(false);

  // Live 1s Sleep Timer countdown (tabular-nums)
  useEffect(() => {
    const endsAt = playback.sleepTimerEndsAt;
    if (!endsAt || !track) {
      setSleepRemainingSec(null);
      return;
    }
    const updateRemaining = () => {
      setSleepRemainingSec(Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)));
    };
    updateRemaining();
    const id = setInterval(updateRemaining, 1000);
    return () => clearInterval(id);
  }, [playback.sleepTimerEndsAt, track]);

  // Close track-bound popovers immediately when returning to idle state
  useEffect(() => {
    if (!track && openBarPopover && openBarPopover !== 'idle-more') {
      setOpenBarPopover(null);
    }
  }, [track, openBarPopover]);

  // Close player bar popovers on outside click or Escape
  useEffect(() => {
    if (!openBarPopover || Platform.OS !== 'web') return;
    const onDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-lawaih-bar-popover="1"]')) return;
      setOpenBarPopover(null);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenBarPopover(null);
    };
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('keydown', onKey);
    };
  }, [openBarPopover]);

  // Global keyboard shortcuts on web (when not typing in an input)
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const el = document.activeElement as HTMLElement | null;
      const tag = (el?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || el?.isContentEditable) {
        return;
      }
      if (!track) return;
      if (e.code === 'Space' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        togglePlayPause();
      } else if ((e.key === 'm' || e.key === 'M') && !e.metaKey && !e.ctrlKey) {
        toggleMute();
      } else if (e.key === 'ArrowRight' && !isLive && durationMillis > 0 && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        seekTo(Math.min(durationMillis, positionMillis + 10_000));
      } else if (e.key === 'ArrowLeft' && !isLive && durationMillis > 0 && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        seekTo(Math.max(0, positionMillis - 10_000));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [track, isLive, durationMillis, positionMillis, togglePlayPause, toggleMute, seekTo]);

  // Global mouse move/up for smooth scrubber & volume drag
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const calcRatio = (el: HTMLDivElement | null, clientX: number) => {
      if (!el) return 0;
      const rect = el.getBoundingClientRect();
      if (rect.width <= 0) return 0;
      return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    };
    const onMove = (e: MouseEvent) => {
      if (draggingSeekRef.current && scrubberRef.current && durationMillis > 0) {
        setScrubPreviewRatio(calcRatio(scrubberRef.current, e.clientX));
      }
      if (draggingVolRef.current && volRef.current) {
        setVolume(calcRatio(volRef.current, e.clientX));
      }
    };
    const onUp = (e: MouseEvent) => {
      if (draggingSeekRef.current && scrubberRef.current && durationMillis > 0) {
        const r = calcRatio(scrubberRef.current, e.clientX);
        draggingSeekRef.current = false;
        setScrubPreviewRatio(null);
        seekTo(Math.round(r * durationMillis));
      }
      if (draggingVolRef.current) {
        draggingVolRef.current = false;
        setDraggingVol(false);
      }
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [durationMillis, seekTo, setVolume]);

  const progressRatio =
    scrubPreviewRatio !== null
      ? scrubPreviewRatio
      : isLive
      ? 1
      : durationMillis > 0
      ? Math.max(0, Math.min(1, positionMillis / durationMillis))
      : 0;

  const displayPosMillis =
    scrubPreviewRatio !== null && durationMillis > 0
      ? Math.round(scrubPreviewRatio * durationMillis)
      : positionMillis;

  const effectiveVolume = playback.isMuted ? 0 : playback.volume;
  const volumeIcon: keyof typeof Ionicons.glyphMap =
    effectiveVolume === 0
      ? 'volume-mute-outline'
      : effectiveVolume < 0.5
      ? 'volume-low-outline'
      : 'volume-medium-outline';

  // Mobile Native / Compact Web Mini-Player (< 768px)
  if (!isDesktop) {
    if (keyboardOpen || hideMobileMini || !track) return null;
    if (Platform.OS === 'web') {
      return (
        <>
          <div
            role="region"
            aria-label="Mini audio player"
            style={{
              position: 'fixed',
              left: 8,
              right: 8,
              bottom: 'calc(64px + env(safe-area-inset-bottom, 0px))',
              height: 58,
              backgroundColor: '#141416',
              border: '1px solid rgba(229, 229, 231, 0.08)',
              borderRadius: 10,
              boxShadow: '0 10px 28px rgba(0, 0, 0, 0.55)',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '0 10px',
              zIndex: Z_INDEX.PLAYER_BAR,
              overflow: 'hidden',
            }}
          >
            {/* Flush 2px top progress bar */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: 0,
                right: 0,
                height: 2,
                backgroundColor: 'rgba(229, 229, 231, 0.14)',
              }}
            >
              <div
                style={{
                  width: `${Math.round(progressRatio * 1000) / 10}%`,
                  height: '100%',
                  backgroundColor: isLive ? '#E91429' : LAWAIH_TOKENS.accentPrimary,
                }}
              />
            </div>

            <button
              type="button"
              onClick={onOpenFullPlayer}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                flex: 1,
                minWidth: 0,
                background: 'transparent',
                border: 'none',
                padding: 0,
                cursor: 'pointer',
                textAlign: 'left',
              }}
            >
              <div style={{ width: 40, height: 40, borderRadius: 6, overflow: 'hidden', flexShrink: 0 }}>
                <SmartArtwork
                  uri={track.cover_url || track.reciter?.avatar_url}
                  title={track.title}
                  subtitle={track.reciter?.name}
                  categoryHint={catSlug}
                  size={40}
                  borderRadius={6}
                />
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  dir="auto"
                  style={{
                    color: LAWAIH_TOKENS.textPrimary,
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
                    color: LAWAIH_TOKENS.textSubdued,
                    fontSize: 11.5,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {track.reciter?.name || 'Lawaih'}
                </div>
              </div>
            </button>

            <button
              type="button"
              onClick={() => toggleLike(track.id)}
              aria-label={isLiked ? 'Unlike' : 'Like'}
              style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                border: 'none',
                background: 'transparent',
                color: isLiked ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSubdued,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Ionicons name={isLiked ? 'thumbs-up' : 'thumbs-up-outline'} size={18} color="currentColor" />
            </button>

            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={playback.isPlaying ? 'Pause' : 'Play'}
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                border: 'none',
                backgroundColor: LAWAIH_TOKENS.textPrimary,
                color: LAWAIH_TOKENS.bgVoid,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              {playback.isBuffering ? (
                <ActivityIndicator size="small" color={LAWAIH_TOKENS.bgVoid} />
              ) : (
                <Ionicons name={playback.isPlaying ? 'pause' : 'play'} size={18} color={LAWAIH_TOKENS.bgVoid} />
              )}
            </button>

            <button
              type="button"
              onClick={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                setPlayerMenuCoords({ x: rect.right, y: rect.top });
              }}
              aria-label="More track options"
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
              <Ionicons name="ellipsis-vertical" size={18} color="currentColor" />
            </button>
          </div>

          <ContextMenuModal
            track={playerMenuCoords ? track : null}
            coords={playerMenuCoords}
            source="player"
            onClose={() => setPlayerMenuCoords(null)}
            onNavigate={onNavigate}
            onToggleQueue={() => onToggleRightPanel('queue')}
            onOpenCarMode={onOpenDriveMode}
            onOpenConnect={onToggleConnect}
          />
        </>
      );
    }

    // Native mobile mini-player fallback
    return (
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={onOpenFullPlayer}
        style={nativeStyles.miniBar}
      >
        <View style={nativeStyles.miniProgressTrack}>
          <View
            style={[
              nativeStyles.miniProgressFill,
              { width: `${Math.round(progressRatio * 100)}%` },
            ]}
          />
        </View>
        <SmartArtwork
          uri={track.cover_url || track.reciter?.avatar_url}
          title={track.title}
          subtitle={track.reciter?.name}
          categoryHint={catSlug}
          size={40}
          borderRadius={6}
        />
        <View style={nativeStyles.miniMeta}>
          <Text
            style={[nativeStyles.miniTitle, isRtlText(track.title) && { textAlign: 'right' }]}
            numberOfLines={1}
          >
            {track.title}
          </Text>
          <Text style={nativeStyles.miniSub} numberOfLines={1}>
            {track.reciter?.name || 'Lawaih'}
          </Text>
        </View>
        <TouchableOpacity onPress={togglePlayPause} style={nativeStyles.miniPlayBtn}>
          {playback.isBuffering ? (
            <ActivityIndicator size="small" color={LAWAIH_TOKENS.bgVoid} />
          ) : (
            <Ionicons name={playback.isPlaying ? 'pause' : 'play'} size={18} color={LAWAIH_TOKENS.bgVoid} />
          )}
        </TouchableOpacity>
      </TouchableOpacity>
    );
  }

  if (Platform.OS !== 'web') return null;

  const creatorName = track?.reciter?.name || 'Lawaih';
  const creatorSlug = track?.reciter?.slug || slugifyLabel(creatorName);
  const creatorRoleLabel = track ? getScholarRoleLabel(resolveScholarRole(track.reciter)) : '';

  const abStartPct =
    track && !isLive && durationMillis > 0 && playback.abLoop.aMillis !== null
      ? Math.max(0, Math.min(100, (playback.abLoop.aMillis / durationMillis) * 100))
      : null;
  const abEndPct =
    track && !isLive && durationMillis > 0 && playback.abLoop.bMillis !== null
      ? Math.max(0, Math.min(100, (playback.abLoop.bMillis / durationMillis) * 100))
      : null;

  const canUseTrackControl = Boolean(track && !isLive);

  const handleABClick = () => {
    if (!canUseTrackControl) return;
    if (playback.abLoop.aMillis === null) {
      setLoopPointA();
      showToast('A-B Loop: Point A set');
    } else if (playback.abLoop.bMillis === null) {
      setLoopPointB();
      showToast('A-B Loop active');
    } else {
      clearABLoop();
      showToast('A-B Loop cleared');
    }
  };

  const handleSelectSpeed = (rate: number) => {
    if (!canUseTrackControl) return;
    setPlaybackRate(rate);
    setOpenBarPopover(null);
    showToast(`Playback speed ${rate}×`);
  };

  const handleSelectSleep = (option: number | 'end_of_track' | null) => {
    if (option !== null && !track) return;
    setSleepTimer(option);
    showToast(
      option === null
        ? 'Sleep timer off'
        : option === 'end_of_track'
        ? 'Sleep timer: End of track'
        : `Sleep timer set for ${option} min`
    );
    setOpenBarPopover(null);
  };

  const abButtonLabel = hasLoopA && !hasLoopB ? 'A' : 'A-B';
  const sleepBadgeText = playback.sleepTimerEndOfTrack
    ? 'End'
    : sleepRemainingSec !== null
    ? formatPosition(sleepRemainingSec)
    : null;

  const renderSpeedMenu = (inlineInStudy = false) => (
    <div
      role={inlineInStudy ? 'group' : 'menu'}
      aria-label="Select playback speed"
      style={
        inlineInStudy
          ? { display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 4 }
          : {
              position: 'absolute',
              bottom: 42,
              left: '50%',
              transform: 'translateX(-50%)',
              minWidth: 112,
              backgroundColor: LAWAIH_TOKENS.bgSurface,
              border: '1px solid rgba(229, 229, 231, 0.12)',
              borderRadius: 10,
              padding: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              boxShadow: '0 14px 32px rgba(0, 0, 0, 0.65)',
              zIndex: Z_INDEX.POPOVER_MENU,
            }
      }
    >
      {SPEED_OPTIONS.map((rate) => {
        const active = playback.playbackRate === rate;
        return (
          <button
            key={rate}
            type="button"
            onClick={() => handleSelectSpeed(rate)}
            style={{
              ...TABULAR_NUMS_STYLE,
              display: 'flex',
              alignItems: 'center',
              justifyContent: inlineInStudy ? 'center' : 'space-between',
              gap: 6,
              padding: inlineInStudy ? '6px 8px' : '6px 10px',
              borderRadius: 6,
              border: inlineInStudy
                ? `1px solid ${active ? '#6FB3B3' : 'rgba(229,229,231,0.10)'}`
                : 'none',
              backgroundColor: active ? 'rgba(52, 136, 136, 0.24)' : 'transparent',
              color: active ? '#6FB3B3' : LAWAIH_TOKENS.textPrimary,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            <span>{rate}x</span>
            {!inlineInStudy && active ? (
              <Ionicons name="checkmark" size={14} color="#6FB3B3" />
            ) : null}
          </button>
        );
      })}
    </div>
  );

  const renderSleepMenu = (inlineInStudy = false) => (
    <div
      role={inlineInStudy ? 'group' : 'menu'}
      aria-label="Sleep timer options"
      style={
        inlineInStudy
          ? { display: 'flex', flexDirection: 'column', gap: 4 }
          : {
              position: 'absolute',
              bottom: 42,
              right: 0,
              minWidth: 184,
              backgroundColor: LAWAIH_TOKENS.bgSurface,
              border: '1px solid rgba(229, 229, 231, 0.12)',
              borderRadius: 10,
              padding: 6,
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
              boxShadow: '0 14px 32px rgba(0, 0, 0, 0.65)',
              zIndex: Z_INDEX.POPOVER_MENU,
            }
      }
    >
      <div
        style={{
          ...TABULAR_NUMS_STYLE,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: inlineInStudy ? '2px 2px 4px' : '5px 8px 6px',
          borderBottom: inlineInStudy ? 'none' : '1px solid rgba(229, 229, 231, 0.08)',
          marginBottom: inlineInStudy ? 0 : 2,
          fontSize: 11.5,
          fontWeight: 700,
          color: LAWAIH_TOKENS.textSubdued,
        }}
      >
        <span>Sleep timer</span>
        {sleepBadgeText ? (
          <span style={{ color: '#6FB3B3' }}>{sleepBadgeText}</span>
        ) : null}
      </div>
      <div
        style={
          inlineInStudy
            ? { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 4 }
            : { display: 'flex', flexDirection: 'column', gap: 2 }
        }
      >
        {SLEEP_PRESETS.map((opt) => {
          const isSelected = opt.value === 'end_of_track' && playback.sleepTimerEndOfTrack;
          return (
            <button
              key={opt.label}
              type="button"
              onClick={() => handleSelectSleep(opt.value)}
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                padding: inlineInStudy ? '6px 8px' : '6px 10px',
                borderRadius: 6,
                border: inlineInStudy
                  ? `1px solid ${isSelected ? '#6FB3B3' : 'rgba(229,229,231,0.10)'}`
                  : 'none',
                backgroundColor: isSelected ? 'rgba(52, 136, 136, 0.24)' : 'transparent',
                color: isSelected ? '#6FB3B3' : LAWAIH_TOKENS.textPrimary,
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              <span>{opt.label}</span>
              {isSelected ? <Ionicons name="checkmark" size={14} color="#6FB3B3" /> : null}
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => handleSelectSleep(null)}
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: inlineInStudy ? '6px 8px' : '6px 10px',
            borderRadius: 6,
            border: inlineInStudy ? '1px solid rgba(229,229,231,0.10)' : 'none',
            backgroundColor: 'transparent',
            color: hasActiveSleep ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.textSubdued,
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          <span>Turn off timer</span>
        </button>
      </div>
    </div>
  );

  return (
    <>
      <footer
        aria-label="Audio Player Bar"
        style={{
          position: 'relative',
          height: 76,
          backgroundColor: LAWAIH_TOKENS.bgCanvas,
          borderTop: '1px solid rgba(229, 229, 231, 0.08)',
          display: 'grid',
          gridTemplateColumns: showVolumeSlider
            ? 'minmax(180px, 1fr) auto minmax(max-content, 1fr)'
            : 'minmax(140px, 1fr) auto auto',
          alignItems: 'center',
          gap: showVolumeSlider ? 16 : 10,
          padding: showVolumeSlider ? '0 20px' : '0 14px',
          flexShrink: 0,
          zIndex: Z_INDEX.PLAYER_BAR,
          userSelect: 'none',
        }}
      >
        {/* 1. FLUSH TOP-EDGE SCRUBBER (2px resting -> 4px hover/drag with #6FB3B3 thumb) */}
        <div
          ref={scrubberRef}
          role="slider"
          aria-label="Seek audio position"
          aria-valuemin={0}
          aria-valuemax={Math.round(durationMillis / 1000)}
          aria-valuenow={Math.round(displayPosMillis / 1000)}
          tabIndex={track && !isLive ? 0 : -1}
          onMouseEnter={() => setScrubberHovering(true)}
          onMouseLeave={() => {
            setScrubberHovering(false);
            setHoverRatio(null);
          }}
          onMouseMove={(e) => {
            if (!scrubberRef.current || !track || isLive) return;
            const rect = scrubberRef.current.getBoundingClientRect();
            const r = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            setHoverRatio(r);
          }}
          onMouseDown={(e) => {
            if (!track || isLive || durationMillis <= 0 || !scrubberRef.current) return;
            e.preventDefault();
            draggingSeekRef.current = true;
            const rect = scrubberRef.current.getBoundingClientRect();
            const r = Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width)));
            setScrubPreviewRatio(r);
          }}
          style={{
            position: 'absolute',
            top: -7,
            left: 0,
            right: 0,
            height: 14,
            cursor: track && !isLive ? 'pointer' : 'default',
            display: 'flex',
            alignItems: 'center',
            zIndex: 4,
          }}
        >
          {/* Hover Timestamp Pill */}
          {track && !isLive && durationMillis > 0 && (hoverRatio !== null || scrubPreviewRatio !== null) ? (
            <div
              style={{
                ...TABULAR_NUMS_STYLE,
                position: 'absolute',
                bottom: 14,
                left: `clamp(28px, ${Math.round((scrubPreviewRatio ?? hoverRatio ?? 0) * 1000) / 10}%, calc(100% - 28px))`,
                transform: 'translateX(-50%)',
                backgroundColor: '#1C1D20',
                color: LAWAIH_TOKENS.textPrimary,
                border: '1px solid rgba(229, 229, 231, 0.12)',
                borderRadius: 6,
                padding: '2px 7px',
                fontSize: 11,
                fontWeight: 600,
                pointerEvents: 'none',
                boxShadow: '0 4px 12px rgba(0,0,0,0.45)',
              }}
            >
              {formatPosition(Math.floor(((scrubPreviewRatio ?? hoverRatio ?? 0) * durationMillis) / 1000))}
            </div>
          ) : null}

          {/* Scrubber Track Rail */}
          <div
            style={{
              position: 'relative',
              width: '100%',
              height: scrubberHovering || scrubPreviewRatio !== null ? 4 : 2,
              backgroundColor: 'rgba(229, 229, 231, 0.14)',
              transition: 'height 120ms ease',
            }}
          >
            {/* A-B Loop Highlight Span + Point A / Point B Tick Markers */}
            {abStartPct !== null && abEndPct !== null && abEndPct > abStartPct ? (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${abStartPct}%`,
                  width: `${abEndPct - abStartPct}%`,
                  backgroundColor: 'rgba(52, 136, 136, 0.50)',
                  zIndex: 1,
                }}
              />
            ) : null}
            {abStartPct !== null ? (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: `${abStartPct}%`,
                  transform: 'translate(-50%, -50%)',
                  width: 2,
                  height: 10,
                  borderRadius: 1,
                  backgroundColor: '#6FB3B3',
                  zIndex: 2,
                }}
              />
            ) : null}
            {abEndPct !== null ? (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: `${abEndPct}%`,
                  transform: 'translate(-50%, -50%)',
                  width: 2,
                  height: 10,
                  borderRadius: 1,
                  backgroundColor: '#6FB3B3',
                  zIndex: 2,
                }}
              />
            ) : null}

            {/* Active Progress Fill */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: 0,
                width: `${Math.round(progressRatio * 1000) / 10}%`,
                backgroundColor: isLive ? '#E91429' : LAWAIH_TOKENS.accentPrimary,
              }}
            />

            {/* Draggable Thumb */}
            {track && !isLive && (scrubberHovering || scrubPreviewRatio !== null) ? (
              <div
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: `${Math.round(progressRatio * 1000) / 10}%`,
                  transform: 'translate(-50%, -50%)',
                  width: 12,
                  height: 12,
                  borderRadius: '50%',
                  backgroundColor: LAWAIH_TOKENS.accentPrimaryHover,
                  boxShadow: '0 0 0 3px rgba(52, 136, 136, 0.25)',
                }}
              />
            ) : null}
          </div>
        </div>

        {/* 2. LEFT ZONE — 44×44 Artwork + Title + Subtle Metadata */}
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
              <button
                type="button"
                onClick={() => onToggleRightPanel('now-playing')}
                title={rightPanelOpen ? 'Close Now Playing' : 'Open Now Playing'}
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 6,
                  overflow: 'hidden',
                  border: '1px solid rgba(229, 229, 231, 0.08)',
                  padding: 0,
                  background: '#1C1D20',
                  cursor: 'pointer',
                  flexShrink: 0,
                }}
              >
                <SmartArtwork
                  uri={track.cover_url || track.reciter?.avatar_url}
                  title={track.title}
                  subtitle={creatorName}
                  categoryHint={catSlug}
                  size={44}
                  borderRadius={6}
                />
              </button>

              <div style={{ minWidth: 0, flex: 1 }}>
                <button
                  type="button"
                  onClick={() => onToggleRightPanel('now-playing')}
                  style={{
                    display: 'block',
                    width: '100%',
                    textAlign: 'left',
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    cursor: 'pointer',
                  }}
                >
                  <div
                    dir="auto"
                    style={{
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 14,
                      fontWeight: 600,
                      lineHeight: 1.3,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {track.title}
                  </div>
                </button>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    color: LAWAIH_TOKENS.textSubdued,
                    fontSize: 12,
                    marginTop: 2,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => onNavigate(`/scholar/${encodeURIComponent(creatorSlug)}`)}
                    style={{
                      background: 'transparent',
                      border: 'none',
                      padding: 0,
                      color: LAWAIH_TOKENS.textSubdued,
                      fontSize: 12,
                      cursor: 'pointer',
                      maxWidth: '65%',
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.color = LAWAIH_TOKENS.textPrimary;
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.color = LAWAIH_TOKENS.textSubdued;
                    }}
                  >
                    {creatorName}
                  </button>
                  {creatorRoleLabel ? (
                    <>
                      <span>·</span>
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {creatorRoleLabel}
                      </span>
                    </>
                  ) : null}
                </div>
              </div>
            </>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <div
                style={{
                  width: 44,
                  height: 44,
                  borderRadius: 6,
                  backgroundColor: '#1C1D20',
                  border: '1px solid rgba(229, 229, 231, 0.08)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: LAWAIH_TOKENS.textSubdued,
                  flexShrink: 0,
                }}
              >
                <Ionicons name="musical-notes-outline" size={18} color="currentColor" />
              </div>
              <div>
                <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 13.5, fontWeight: 600 }}>
                  Select a recording
                </div>
                <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 12 }}>
                  Quran · Naat · Bayan · Azkar
                </div>
              </div>
            </div>
          )}
        </div>

        {/* 3. CENTER ZONE — Strictly 5 Adaptive Controls */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            flexShrink: 0,
          }}
        >
          {isSpokenMode ? (
            <>
              {/* Control 1: Previous */}
              <button
                type="button"
                onClick={playPrevious}
                disabled={!track}
                title="Previous"
                aria-label="Previous track"
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'transparent',
                  color: track ? LAWAIH_TOKENS.textPrimary : '#5E6666',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: track ? 'pointer' : 'default',
                }}
              >
                <Ionicons name="play-skip-back" size={18} color="currentColor" />
              </button>

              {/* Control 2: -10s */}
              <button
                type="button"
                onClick={() => seekTo(Math.max(0, positionMillis - 10_000))}
                title="Rewind 10 seconds"
                aria-label="Rewind 10 seconds"
                style={{
                  ...TABULAR_NUMS_STYLE,
                  height: 34,
                  padding: '0 8px',
                  borderRadius: 9999,
                  border: 'none',
                  background: 'transparent',
                  color: LAWAIH_TOKENS.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <Ionicons name="play-back-outline" size={16} color="currentColor" />
                <span>10s</span>
              </button>

              {/* Control 3: Primary Play / Pause */}
              <button
                type="button"
                onClick={togglePlayPause}
                disabled={!track}
                aria-label={playback.isPlaying ? 'Pause' : 'Play'}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: track ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.bgCharcoal,
                  color: track ? LAWAIH_TOKENS.bgVoid : LAWAIH_TOKENS.textSubdued,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: track ? 'pointer' : 'default',
                  flexShrink: 0,
                }}
              >
                {playback.isBuffering ? (
                  <ActivityIndicator size="small" color={LAWAIH_TOKENS.bgVoid} />
                ) : (
                  <Ionicons
                    name={playback.isPlaying ? 'pause' : 'play'}
                    size={20}
                    color={track ? LAWAIH_TOKENS.bgVoid : LAWAIH_TOKENS.textSubdued}
                    style={playback.isPlaying ? undefined : { marginLeft: 2 }}
                  />
                )}
              </button>

              {/* Control 4: +30s */}
              <button
                type="button"
                onClick={() => seekTo(Math.min(durationMillis, positionMillis + 30_000))}
                title="Skip forward 30 seconds"
                aria-label="Skip forward 30 seconds"
                style={{
                  ...TABULAR_NUMS_STYLE,
                  height: 34,
                  padding: '0 8px',
                  borderRadius: 9999,
                  border: 'none',
                  background: 'transparent',
                  color: LAWAIH_TOKENS.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 3,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                <span>30s</span>
                <Ionicons name="play-forward-outline" size={16} color="currentColor" />
              </button>

              {/* Control 5: Next */}
              <button
                type="button"
                onClick={playNext}
                disabled={!track}
                title="Next track"
                aria-label="Next track"
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'transparent',
                  color: track ? LAWAIH_TOKENS.textPrimary : '#5E6666',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: track ? 'pointer' : 'default',
                }}
              >
                <Ionicons name="play-skip-forward" size={18} color="currentColor" />
              </button>
            </>
          ) : (
            <>
              {/* Control 1: Shuffle */}
              <button
                type="button"
                onClick={toggleShuffle}
                title="Shuffle"
                aria-label="Toggle shuffle"
                aria-pressed={playback.isShuffle}
                style={{
                  position: 'relative',
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'transparent',
                  color: playback.isShuffle ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSubdued,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="shuffle" size={18} color="currentColor" />
                {playback.isShuffle ? (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: 2,
                      width: 4,
                      height: 4,
                      borderRadius: '50%',
                      backgroundColor: LAWAIH_TOKENS.accentPrimaryHover,
                    }}
                  />
                ) : null}
              </button>

              {/* Control 2: Previous */}
              <button
                type="button"
                onClick={playPrevious}
                disabled={!track}
                title="Previous"
                aria-label="Previous track"
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'transparent',
                  color: track ? LAWAIH_TOKENS.textPrimary : '#5E6666',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: track ? 'pointer' : 'default',
                }}
              >
                <Ionicons name="play-skip-back" size={18} color="currentColor" />
              </button>

              {/* Control 3: Primary Play / Pause */}
              <button
                type="button"
                onClick={togglePlayPause}
                disabled={!track}
                aria-label={playback.isPlaying ? 'Pause' : 'Play'}
                style={{
                  width: 40,
                  height: 40,
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: track ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.bgCharcoal,
                  color: track ? LAWAIH_TOKENS.bgVoid : LAWAIH_TOKENS.textSubdued,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: track ? 'pointer' : 'default',
                  flexShrink: 0,
                }}
              >
                {playback.isBuffering ? (
                  <ActivityIndicator size="small" color={LAWAIH_TOKENS.bgVoid} />
                ) : (
                  <Ionicons
                    name={playback.isPlaying ? 'pause' : 'play'}
                    size={20}
                    color={track ? LAWAIH_TOKENS.bgVoid : LAWAIH_TOKENS.textSubdued}
                    style={playback.isPlaying ? undefined : { marginLeft: 2 }}
                  />
                )}
              </button>

              {/* Control 4: Next */}
              <button
                type="button"
                onClick={playNext}
                disabled={!track}
                title="Next"
                aria-label="Next track"
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'transparent',
                  color: track ? LAWAIH_TOKENS.textPrimary : '#5E6666',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: track ? 'pointer' : 'default',
                }}
              >
                <Ionicons name="play-skip-forward" size={18} color="currentColor" />
              </button>

              {/* Control 5: Repeat */}
              <button
                type="button"
                onClick={cycleRepeatMode}
                title={`Repeat: ${playback.repeatMode}`}
                aria-label={`Repeat mode ${playback.repeatMode}`}
                style={{
                  position: 'relative',
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  background: 'transparent',
                  color: playback.repeatMode !== 'off' ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSubdued,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="repeat" size={18} color="currentColor" />
                {playback.repeatMode === 'one' ? (
                  <span
                    style={{
                      position: 'absolute',
                      top: 3,
                      right: 3,
                      fontSize: 9,
                      fontWeight: 800,
                      color: LAWAIH_TOKENS.accentPrimaryHover,
                    }}
                  >
                    1
                  </span>
                ) : null}
                {playback.repeatMode !== 'off' ? (
                  <span
                    style={{
                      position: 'absolute',
                      bottom: 2,
                      width: 4,
                      height: 4,
                      borderRadius: '50%',
                      backgroundColor: LAWAIH_TOKENS.accentPrimaryHover,
                    }}
                  />
                ) : null}
              </button>
            </>
          )}
        </div>

        {/* 4. RIGHT ZONE — Utility Cluster (Non-cramped, Idle-guarded, Compact Study Popover < 1360px) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: isWideBar ? 8 : 6,
            flexShrink: 0,
            whiteSpace: 'nowrap',
          }}
        >
          {/* Item 1: Tabular Timestamp or LIVE indicator */}
          {isLive ? (
            <span
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                color: '#E91429',
                fontSize: 11.5,
                fontWeight: 800,
                letterSpacing: 0.5,
              }}
            >
              <span
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  backgroundColor: '#E91429',
                }}
              />
              LIVE
            </span>
          ) : (
            <span
              style={{
                ...TABULAR_NUMS_STYLE,
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 12,
                fontWeight: 500,
              }}
            >
              {track
                ? `${formatPosition(Math.floor(displayPosMillis / 1000))} / ${formatDuration(durationSec, false)}`
                : '0:00 / --:--'}
            </span>
          )}

          {/* Item 2: Up Next Thumbnail Button (never shrinks or clips) */}
          {nextTrack ? (
            <button
              type="button"
              onClick={() => onToggleRightPanel('queue')}
              className="lawaih-tooltip"
              data-tooltip={`Up Next: ${nextTrack.title}`}
              data-tooltip-pos="top"
              aria-label={`Up Next: ${nextTrack.title}`}
              style={{
                width: 28,
                height: 28,
                minWidth: 28,
                flexShrink: 0,
                borderRadius: 4,
                overflow: 'hidden',
                padding: 0,
                border: '1px solid rgba(229, 229, 231, 0.14)',
                backgroundColor: LAWAIH_TOKENS.bgSurface,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <SmartArtwork
                uri={nextTrack.cover_url || nextTrack.reciter?.avatar_url}
                title={nextTrack.title}
                subtitle={nextTrack.reciter?.name}
                categoryHint={nextTrack.category?.slug || nextTrack.category_slug}
                size={28}
                borderRadius={4}
              />
            </button>
          ) : null}

          {/* Item 3: Compact Like | Dislike Pill */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              height: 30,
              backgroundColor: LAWAIH_TOKENS.bgSurface,
              border: '1px solid rgba(229, 229, 231, 0.08)',
              borderRadius: 9999,
              overflow: 'visible',
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              aria-disabled={!track}
              onClick={() => {
                if (!track) return;
                toggleLike(track.id);
              }}
              className="lawaih-tooltip"
              data-tooltip={!track ? 'Play a track to use this control' : isLiked ? 'Remove like' : 'Like recording'}
              data-tooltip-pos="top"
              aria-label={isLiked ? 'Remove like' : 'Like recording'}
              aria-pressed={isLiked}
              style={{
                width: 30,
                height: '100%',
                border: 'none',
                borderTopLeftRadius: 9999,
                borderBottomLeftRadius: 9999,
                background: 'transparent',
                color: isLiked ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSecondary,
                opacity: track ? 1 : 0.38,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: track ? 'pointer' : 'not-allowed',
              }}
            >
              <Ionicons name={isLiked ? 'thumbs-up' : 'thumbs-up-outline'} size={14} color="currentColor" />
            </button>
            <div style={{ width: 1, height: 14, backgroundColor: 'rgba(229, 229, 231, 0.1)' }} />
            <button
              type="button"
              aria-disabled={!track}
              onClick={() => {
                if (!track) return;
                toggleDislike(track.id);
              }}
              className="lawaih-tooltip"
              data-tooltip={!track ? 'Play a track to use this control' : isDisliked ? 'Remove dislike' : 'Dislike recording'}
              data-tooltip-pos="top"
              aria-label={isDisliked ? 'Remove dislike' : 'Dislike recording'}
              aria-pressed={isDisliked}
              style={{
                width: 30,
                height: '100%',
                border: 'none',
                borderTopRightRadius: 9999,
                borderBottomRightRadius: 9999,
                background: 'transparent',
                color: isDisliked ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.textSubdued,
                opacity: track ? 1 : 0.38,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: track ? 'pointer' : 'not-allowed',
              }}
            >
              <Ionicons
                name={isDisliked ? 'thumbs-down' : 'thumbs-down-outline'}
                size={14}
                color="currentColor"
              />
            </button>
          </div>

          {/* Item 4: Lyrics / Synced Mushaf */}
          <button
            type="button"
            aria-disabled={!track}
            onClick={() => {
              if (!track) return;
              onToggleLyrics();
            }}
            className="lawaih-tooltip"
            data-tooltip={
              !track
                ? 'Play a track to use this control'
                : catSlug === 'quran'
                ? 'Synced Mushaf & Translation'
                : 'Synced Lyrics'
            }
            data-tooltip-pos="top"
            aria-label="Toggle Synced Mushaf or Lyrics"
            aria-pressed={lyricsOpen}
            style={{
              width: 30,
              height: 30,
              borderRadius: '50%',
              border: 'none',
              backgroundColor: lyricsOpen ? 'rgba(52, 136, 136, 0.2)' : 'transparent',
              color: lyricsOpen ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSecondary,
              opacity: track ? 1 : 0.38,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: track ? 'pointer' : 'not-allowed',
              flexShrink: 0,
            }}
          >
            <Ionicons
              name={catSlug === 'quran' ? 'book-outline' : 'chatbox-ellipses-outline'}
              size={16}
              color="currentColor"
            />
          </button>

          {/* Item 5: Study Tools (Inline A-B, 1x, Sleep Timer >= 1360px; compact popover < 1360px) */}
          {isWideBar ? (
            <>
              {/* A-B Loop */}
              <button
                type="button"
                aria-disabled={!canUseTrackControl}
                onClick={handleABClick}
                className="lawaih-tooltip"
                data-tooltip={
                  !track
                    ? 'Play a track to use this control'
                    : isLive
                    ? 'Unavailable on live radio'
                    : hasLoopB
                    ? 'Clear A-B Loop'
                    : hasLoopA
                    ? 'Set Loop Point B'
                    : 'Set Loop Point A'
                }
                data-tooltip-pos="top"
                aria-label="Toggle A-B loop"
                aria-pressed={isABActive}
                style={{
                  ...TABULAR_NUMS_STYLE,
                  height: 28,
                  padding: '0 8px',
                  borderRadius: 9999,
                  border: `1px solid ${isABActive ? '#6FB3B3' : 'rgba(229, 229, 231, 0.10)'}`,
                  backgroundColor: isABActive ? 'rgba(52, 136, 136, 0.24)' : 'transparent',
                  color: isABActive ? '#6FB3B3' : LAWAIH_TOKENS.textSecondary,
                  opacity: canUseTrackControl ? 1 : 0.38,
                  fontSize: 11.5,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  cursor: canUseTrackControl ? 'pointer' : 'not-allowed',
                }}
              >
                {isABActive ? (
                  <span
                    style={{
                      width: 5,
                      height: 5,
                      borderRadius: '50%',
                      backgroundColor: '#6FB3B3',
                      flexShrink: 0,
                    }}
                  />
                ) : null}
                <span>{abButtonLabel}</span>
              </button>

              {/* Playback Speed (1x) */}
              <div data-lawaih-bar-popover="1" style={{ position: 'relative', flexShrink: 0 }}>
                <button
                  type="button"
                  aria-disabled={!canUseTrackControl}
                  onClick={() => {
                    if (!canUseTrackControl) return;
                    setOpenBarPopover((p) => (p === 'speed' ? null : 'speed'));
                  }}
                  className="lawaih-tooltip"
                  data-tooltip={
                    !track
                      ? 'Play a track to use this control'
                      : isLive
                      ? 'Unavailable on live radio'
                      : `Playback speed (${playback.playbackRate}x)`
                  }
                  data-tooltip-pos="top"
                  aria-label={`Playback speed ${playback.playbackRate}x`}
                  aria-expanded={openBarPopover === 'speed'}
                  style={{
                    ...TABULAR_NUMS_STYLE,
                    minWidth: 34,
                    textAlign: 'center',
                    height: 28,
                    padding: '0 6px',
                    borderRadius: 9999,
                    border: `1px solid ${
                      canUseTrackControl && playback.playbackRate !== 1
                        ? '#6FB3B3'
                        : 'rgba(229, 229, 231, 0.10)'
                    }`,
                    backgroundColor:
                      canUseTrackControl && playback.playbackRate !== 1
                        ? 'rgba(52, 136, 136, 0.24)'
                        : 'transparent',
                    color:
                      canUseTrackControl && playback.playbackRate !== 1
                        ? '#6FB3B3'
                        : LAWAIH_TOKENS.textSecondary,
                    opacity: canUseTrackControl ? 1 : 0.38,
                    fontSize: 11.5,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    cursor: canUseTrackControl ? 'pointer' : 'not-allowed',
                  }}
                >
                  {playback.playbackRate}x
                </button>
                {openBarPopover === 'speed' && canUseTrackControl ? renderSpeedMenu(false) : null}
              </div>

              {/* Sleep Timer (Moon + live tabular-nums countdown) */}
              <div data-lawaih-bar-popover="1" style={{ position: 'relative', flexShrink: 0 }}>
                <button
                  type="button"
                  aria-disabled={!track}
                  onClick={() => {
                    if (!track) return;
                    setOpenBarPopover((p) => (p === 'sleep' ? null : 'sleep'));
                  }}
                  className="lawaih-tooltip"
                  data-tooltip={
                    !track
                      ? 'Play a track to use this control'
                      : sleepBadgeText
                      ? `Sleep timer · ${sleepBadgeText}`
                      : 'Sleep timer'
                  }
                  data-tooltip-pos="top"
                  aria-label="Sleep timer"
                  aria-expanded={openBarPopover === 'sleep'}
                  style={{
                    ...TABULAR_NUMS_STYLE,
                    height: 28,
                    minWidth: 28,
                    padding: sleepBadgeText ? '0 8px' : '0 6px',
                    borderRadius: 9999,
                    border: hasActiveSleep ? '1px solid #6FB3B3' : 'none',
                    backgroundColor: hasActiveSleep ? 'rgba(52, 136, 136, 0.24)' : 'transparent',
                    color: hasActiveSleep ? '#6FB3B3' : LAWAIH_TOKENS.textSecondary,
                    opacity: track ? 1 : 0.38,
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 4,
                    fontSize: 11,
                    fontWeight: 700,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    cursor: track ? 'pointer' : 'not-allowed',
                  }}
                >
                  <Ionicons
                    name={hasActiveSleep ? 'moon' : 'moon-outline'}
                    size={15}
                    color="currentColor"
                  />
                  {sleepBadgeText ? <span>{sleepBadgeText}</span> : null}
                </button>
                {openBarPopover === 'sleep' && track ? renderSleepMenu(false) : null}
              </div>
            </>
          ) : (
            <div data-lawaih-bar-popover="1" style={{ position: 'relative', flexShrink: 0 }}>
              <button
                type="button"
                aria-disabled={!track}
                onClick={() => {
                  if (!track) return;
                  setOpenBarPopover((p) => (p === 'study' ? null : 'study'));
                }}
                className="lawaih-tooltip"
                data-tooltip={!track ? 'Play a track to use this control' : 'Study tools (A-B, Speed, Sleep)'}
                data-tooltip-pos="top"
                aria-label="Study tools (A-B loop, playback speed, sleep timer)"
                aria-expanded={openBarPopover === 'study'}
                style={{
                  position: 'relative',
                  width: 30,
                  height: 30,
                  borderRadius: '50%',
                  border: hasSecondaryActive ? '1px solid #6FB3B3' : 'none',
                  backgroundColor: hasSecondaryActive ? 'rgba(52, 136, 136, 0.22)' : 'transparent',
                  color: hasSecondaryActive ? '#6FB3B3' : LAWAIH_TOKENS.textSecondary,
                  opacity: track ? 1 : 0.38,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: track ? 'pointer' : 'not-allowed',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="options-outline" size={16} color="currentColor" />
              </button>
              {openBarPopover === 'study' && track ? (
                <div
                  role="dialog"
                  aria-label="Study tools"
                  style={{
                    position: 'absolute',
                    bottom: 42,
                    right: 0,
                    width: 248,
                    backgroundColor: LAWAIH_TOKENS.bgSurface,
                    border: '1px solid rgba(229, 229, 231, 0.12)',
                    borderRadius: 10,
                    padding: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 10,
                    boxShadow: '0 14px 32px rgba(0, 0, 0, 0.65)',
                    zIndex: Z_INDEX.POPOVER_MENU,
                  }}
                >
                  {!isLive ? (
                    <>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: LAWAIH_TOKENS.textSubdued }}>
                          A-B Loop
                        </span>
                        <button
                          type="button"
                          onClick={handleABClick}
                          style={{
                            ...TABULAR_NUMS_STYLE,
                            height: 26,
                            padding: '0 10px',
                            borderRadius: 9999,
                            border: `1px solid ${isABActive ? '#6FB3B3' : 'rgba(229,229,231,0.12)'}`,
                            backgroundColor: isABActive ? 'rgba(52, 136, 136, 0.24)' : 'transparent',
                            color: isABActive ? '#6FB3B3' : LAWAIH_TOKENS.textPrimary,
                            fontSize: 11.5,
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            cursor: 'pointer',
                          }}
                        >
                          {hasLoopB ? 'Clear A-B' : hasLoopA ? 'Set Point B' : 'Set Point A'}
                        </button>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                        <span style={{ fontSize: 11.5, fontWeight: 700, color: LAWAIH_TOKENS.textSubdued }}>
                          Speed
                        </span>
                        {renderSpeedMenu(true)}
                      </div>
                    </>
                  ) : null}
                  {renderSleepMenu(true)}
                </div>
              ) : null}
            </div>
          )}

          {/* Item 6: Queue (Always enabled global utility) */}
          <button
            type="button"
            onClick={() => onToggleRightPanel('queue')}
            className="lawaih-tooltip"
            data-tooltip="Queue"
            data-tooltip-pos="top"
            aria-label="Toggle Queue"
            aria-pressed={rightPanelOpen && rightPanelMode === 'queue'}
            style={{
              width: 30,
              height: 30,
              borderRadius: '50%',
              border: 'none',
              backgroundColor:
                rightPanelOpen && rightPanelMode === 'queue'
                  ? 'rgba(52, 136, 136, 0.2)'
                  : 'transparent',
              color:
                rightPanelOpen && rightPanelMode === 'queue'
                  ? LAWAIH_TOKENS.accentPrimaryHover
                  : LAWAIH_TOKENS.textSecondary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <Ionicons name="list-outline" size={17} color="currentColor" />
          </button>

          {/* Item 7: Volume (Mute + Clean Slider + Live tabular-nums Percentage Tooltip) */}
          <div
            onMouseEnter={() => setVolumeHovering(true)}
            onMouseLeave={() => setVolumeHovering(false)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 4,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onClick={toggleMute}
              className="lawaih-tooltip"
              data-tooltip={playback.isMuted ? 'Unmute' : 'Mute'}
              data-tooltip-pos="top"
              aria-label={playback.isMuted ? 'Unmute' : 'Mute'}
              style={{
                width: 28,
                height: 28,
                borderRadius: '50%',
                border: 'none',
                background: 'transparent',
                color: LAWAIH_TOKENS.textSecondary,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Ionicons name={volumeIcon} size={17} color="currentColor" />
            </button>

            {showVolumeSlider ? (
              <div
                ref={volRef}
                role="slider"
                aria-label="Volume"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(effectiveVolume * 100)}
                tabIndex={0}
                onMouseDown={(e) => {
                  if (!volRef.current) return;
                  e.preventDefault();
                  draggingVolRef.current = true;
                  setDraggingVol(true);
                  const rect = volRef.current.getBoundingClientRect();
                  setVolume(Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))));
                }}
                style={{
                  position: 'relative',
                  width: 74,
                  height: 18,
                  display: 'flex',
                  alignItems: 'center',
                  cursor: 'pointer',
                }}
              >
                {volumeHovering || draggingVol ? (
                  <div
                    style={{
                      ...TABULAR_NUMS_STYLE,
                      position: 'absolute',
                      bottom: 22,
                      left: `${Math.round(effectiveVolume * 100)}%`,
                      transform: 'translateX(-50%)',
                      backgroundColor: LAWAIH_TOKENS.bgSurface,
                      border: '1px solid rgba(229, 229, 231, 0.12)',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 11,
                      fontWeight: 600,
                      padding: '2px 6px',
                      borderRadius: 6,
                      pointerEvents: 'none',
                      boxShadow: '0 4px 12px rgba(0,0,0,0.45)',
                      zIndex: Z_INDEX.POPOVER_MENU,
                    }}
                  >
                    {Math.round(effectiveVolume * 100)}%
                  </div>
                ) : null}
                <div
                  style={{
                    position: 'relative',
                    width: '100%',
                    height: 3,
                    borderRadius: 9999,
                    backgroundColor: 'rgba(229, 229, 231, 0.16)',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      top: 0,
                      bottom: 0,
                      width: `${Math.round(effectiveVolume * 100)}%`,
                      borderRadius: 9999,
                      backgroundColor:
                        volumeHovering || draggingVol
                          ? LAWAIH_TOKENS.accentPrimaryHover
                          : LAWAIH_TOKENS.accentPrimary,
                    }}
                  />
                  {volumeHovering || draggingVol ? (
                    <div
                      style={{
                        position: 'absolute',
                        top: '50%',
                        left: `${Math.round(effectiveVolume * 100)}%`,
                        transform: 'translate(-50%, -50%)',
                        width: 10,
                        height: 10,
                        borderRadius: '50%',
                        backgroundColor: LAWAIH_TOKENS.textPrimary,
                      }}
                    />
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>

          {/* Item 8: Fullscreen / Expand Button */}
          <button
            type="button"
            aria-disabled={!track}
            onClick={() => {
              if (!track) return;
              onOpenFullPlayer();
            }}
            className="lawaih-tooltip"
            data-tooltip={!track ? 'Play a track to use this control' : 'Expand full player'}
            data-tooltip-pos="top"
            aria-label="Expand full player"
            style={{
              width: 30,
              height: 30,
              borderRadius: '50%',
              border: 'none',
              background: 'transparent',
              color: LAWAIH_TOKENS.textSecondary,
              opacity: track ? 1 : 0.38,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: track ? 'pointer' : 'not-allowed',
              flexShrink: 0,
            }}
          >
            <Ionicons name="expand-outline" size={16} color="currentColor" />
          </button>

          {/* Item 9: Unified ⋮ Three-Dot Menu (Global utilities even when idle) */}
          <div data-lawaih-bar-popover="1" style={{ position: 'relative', flexShrink: 0 }}>
            <button
              type="button"
              onClick={(e) => {
                if (track) {
                  setOpenBarPopover(null);
                  const rect = e.currentTarget.getBoundingClientRect();
                  setPlayerMenuCoords({ x: rect.right, y: rect.top });
                } else {
                  setOpenBarPopover((p) => (p === 'idle-more' ? null : 'idle-more'));
                }
              }}
              className="lawaih-tooltip"
              data-tooltip="More options"
              data-tooltip-pos="top"
              data-tooltip-align="right"
              aria-label="More playback options"
              aria-haspopup="menu"
              aria-expanded={Boolean(playerMenuCoords || openBarPopover === 'idle-more')}
              style={{
                position: 'relative',
                width: 30,
                height: 30,
                borderRadius: '50%',
                border: 'none',
                backgroundColor:
                  playerMenuCoords || openBarPopover === 'idle-more'
                    ? LAWAIH_TOKENS.bgCharcoal
                    : 'transparent',
                color: LAWAIH_TOKENS.textPrimary,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Ionicons name="ellipsis-vertical" size={17} color="currentColor" />
              {hasSecondaryActive ? (
                <span
                  style={{
                    position: 'absolute',
                    top: 4,
                    right: 5,
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    backgroundColor: LAWAIH_TOKENS.accentPrimaryHover,
                  }}
                />
              ) : null}
            </button>

            {!track && openBarPopover === 'idle-more' ? (
              <div
                role="menu"
                aria-label="Global player utilities"
                style={{
                  position: 'absolute',
                  bottom: 42,
                  right: 0,
                  minWidth: 210,
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                  border: '1px solid rgba(229, 229, 231, 0.12)',
                  borderRadius: 10,
                  padding: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                  boxShadow: '0 14px 32px rgba(0, 0, 0, 0.65)',
                  zIndex: Z_INDEX.POPOVER_MENU,
                }}
              >
                {[
                  {
                    icon: 'musical-notes-outline' as const,
                    label: 'Now Playing',
                    active: rightPanelOpen && rightPanelMode === 'now-playing',
                    onPress: () => onToggleRightPanel('now-playing'),
                  },
                  {
                    icon: 'list-outline' as const,
                    label: 'Queue',
                    active: rightPanelOpen && rightPanelMode === 'queue',
                    onPress: () => onToggleRightPanel('queue'),
                  },
                  {
                    icon: 'radio-outline' as const,
                    label: 'Broadcast · Halqah',
                    active: false,
                    onPress: () => onNavigate('/halqah'),
                  },
                  ...(onToggleConnect
                    ? [
                        {
                          icon: 'hardware-chip-outline' as const,
                          label: 'Connect',
                          active: connectOpen,
                          onPress: onToggleConnect,
                        },
                      ]
                    : []),
                  ...(onOpenDriveMode
                    ? [
                        {
                          icon: 'car-outline' as const,
                          label: 'Car Mode',
                          active: false,
                          onPress: onOpenDriveMode,
                        },
                      ]
                    : []),
                ].map((item) => (
                  <button
                    key={item.label}
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setOpenBarPopover(null);
                      item.onPress();
                    }}
                    style={{
                      width: '100%',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      padding: '8px 10px',
                      borderRadius: 6,
                      border: 'none',
                      backgroundColor: item.active ? 'rgba(52, 136, 136, 0.2)' : 'transparent',
                      color: item.active ? '#6FB3B3' : LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    <Ionicons
                      name={item.icon}
                      size={16}
                      color={item.active ? '#6FB3B3' : LAWAIH_TOKENS.textSecondary}
                    />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      </footer>

      {/* Unified Track & Player Action Menu */}
      <ContextMenuModal
        track={playerMenuCoords && track ? track : null}
        coords={playerMenuCoords}
        source="player"
        onClose={() => setPlayerMenuCoords(null)}
        onNavigate={onNavigate}
        onToggleQueue={() => onToggleRightPanel('queue')}
        onOpenCarMode={onOpenDriveMode}
        onOpenConnect={onToggleConnect}
      />
    </>
  );
};

const nativeStyles = StyleSheet.create({
  miniBar: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#141416',
    marginHorizontal: 8,
    marginBottom: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: 'rgba(229,229,231,0.08)',
    gap: 10,
    overflow: 'hidden',
  },
  miniProgressTrack: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: 2,
    backgroundColor: 'rgba(229,229,231,0.14)',
  },
  miniProgressFill: {
    height: 2,
    backgroundColor: ENCORE.accentPrimary,
  },
  miniMeta: {
    flex: 1,
    minWidth: 0,
  },
  miniTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 13.5,
    fontWeight: '600',
  },
  miniSub: {
    color: LAWAIH_TOKENS.textSubdued,
    fontSize: 11.5,
    marginTop: 1,
  },
  miniPlayBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: LAWAIH_TOKENS.textPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
