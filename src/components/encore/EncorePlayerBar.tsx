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

export const EncorePlayerBar: React.FC<EncorePlayerBarProps> = ({
  rightPanelOpen,
  lyricsOpen,
  keyboardOpen,
  hideMobileMini = false,
  onToggleRightPanel,
  onToggleLyrics,
  onOpenFullPlayer,
  onNavigate,
  onToggleConnect,
  onOpenDriveMode,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const showVolumeSlider = width >= 1040;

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
    likedTrackIds,
    dislikedTrackIds,
    toggleLike,
    toggleDislike,
    showToast,
  } = useLawaih();

  const track = playback.currentTrack;
  const isLive = Boolean(track?.is_live_stream);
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
  const hasSecondaryActive = Boolean(
    playback.sleepTimerEndsAt ||
      playback.sleepTimerEndOfTrack ||
      playback.abLoop.aMillis !== null ||
      playback.abLoop.bMillis !== null
  );

  const [scrubberHovering, setScrubberHovering] = useState(false);
  const [hoverRatio, setHoverRatio] = useState<number | null>(null);
  const [scrubPreviewRatio, setScrubPreviewRatio] = useState<number | null>(null);
  const [speedPopoverOpen, setSpeedPopoverOpen] = useState(false);
  const [playerMenuCoords, setPlayerMenuCoords] = useState<{ x: number; y: number } | null>(null);
  const [volumeHovering, setVolumeHovering] = useState(false);

  const scrubberRef = useRef<HTMLDivElement | null>(null);
  const volRef = useRef<HTMLDivElement | null>(null);
  const draggingSeekRef = useRef(false);
  const draggingVolRef = useRef(false);

  // Close speed popover on outside click or Escape
  useEffect(() => {
    if (!speedPopoverOpen || Platform.OS !== 'web') return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-lawaih-speed-root="1"]')) return;
      setSpeedPopoverOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSpeedPopoverOpen(false);
    };
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [speedPopoverOpen]);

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
    !isLive && durationMillis > 0 && playback.abLoop.aMillis !== null
      ? Math.max(0, Math.min(100, (playback.abLoop.aMillis / durationMillis) * 100))
      : null;
  const abEndPct =
    !isLive && durationMillis > 0 && playback.abLoop.bMillis !== null
      ? Math.max(0, Math.min(100, (playback.abLoop.bMillis / durationMillis) * 100))
      : null;

  return (
    <>
      <footer
        aria-label="Audio Player Bar"
        style={{
          position: 'relative',
          height: 76,
          backgroundColor: '#141416',
          borderTop: '1px solid rgba(229, 229, 231, 0.08)',
          display: 'grid',
          gridTemplateColumns: 'minmax(200px, 1fr) auto minmax(260px, 1fr)',
          alignItems: 'center',
          gap: 16,
          padding: '0 20px',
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
            {/* A-B Loop Highlight Span */}
            {abStartPct !== null && abEndPct !== null && abEndPct > abStartPct ? (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  bottom: 0,
                  left: `${abStartPct}%`,
                  width: `${abEndPct - abStartPct}%`,
                  backgroundColor: 'rgba(200, 169, 126, 0.45)',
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
              {/* Control 1: Playback Speed (1x) */}
              <div data-lawaih-speed-root="1" style={{ position: 'relative' }}>
                <button
                  type="button"
                  onClick={() => setSpeedPopoverOpen((v) => !v)}
                  title="Playback speed"
                  aria-label={`Playback speed ${playback.playbackRate}x`}
                  style={{
                    ...TABULAR_NUMS_STYLE,
                    minWidth: 38,
                    height: 32,
                    padding: '0 8px',
                    borderRadius: 9999,
                    border: `1px solid ${
                      playback.playbackRate !== 1
                        ? 'rgba(111, 179, 179, 0.35)'
                        : 'rgba(229, 229, 231, 0.08)'
                    }`,
                    backgroundColor:
                      playback.playbackRate !== 1 ? 'rgba(52, 136, 136, 0.18)' : 'transparent',
                    color: playback.playbackRate !== 1 ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSecondary,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {playback.playbackRate}×
                </button>
                {speedPopoverOpen ? (
                  <div
                    role="menu"
                    aria-label="Select playback speed"
                    style={{
                      position: 'absolute',
                      bottom: 44,
                      left: '50%',
                      transform: 'translateX(-50%)',
                      backgroundColor: '#1C1D20',
                      border: '1px solid rgba(229, 229, 231, 0.1)',
                      borderRadius: 10,
                      padding: 6,
                      display: 'flex',
                      gap: 4,
                      boxShadow: '0 14px 32px rgba(0, 0, 0, 0.65)',
                      zIndex: Z_INDEX.POPOVER_MENU,
                    }}
                  >
                    {SPEED_OPTIONS.map((rate) => {
                      const active = playback.playbackRate === rate;
                      return (
                        <button
                          key={rate}
                          type="button"
                          onClick={() => {
                            setPlaybackRate(rate);
                            setSpeedPopoverOpen(false);
                            showToast(`Playback speed ${rate}×`);
                          }}
                          style={{
                            ...TABULAR_NUMS_STYLE,
                            padding: '5px 9px',
                            borderRadius: 6,
                            border: 'none',
                            backgroundColor: active ? LAWAIH_TOKENS.accentPrimary : 'transparent',
                            color: active ? '#FFFFFF' : LAWAIH_TOKENS.textPrimary,
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {rate}×
                        </button>
                      );
                    })}
                  </div>
                ) : null}
              </div>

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

        {/* 4. RIGHT ZONE — Strictly 5 Items Max (Timestamp, Like|Dislike, CC/Mushaf, Volume, ⋮) */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'flex-end',
            gap: 12,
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
                : '--:-- / --:--'}
            </span>
          )}

          {/* Item 2: Compact Like | Dislike Pill */}
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              height: 32,
              backgroundColor: '#1C1D20',
              border: '1px solid rgba(229, 229, 231, 0.08)',
              borderRadius: 9999,
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              disabled={!track}
              onClick={() => track && toggleLike(track.id)}
              title={isLiked ? 'Remove like' : 'Like recording'}
              aria-label={isLiked ? 'Remove like' : 'Like recording'}
              aria-pressed={isLiked}
              style={{
                width: 34,
                height: '100%',
                border: 'none',
                background: 'transparent',
                color: isLiked ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSecondary,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: track ? 'pointer' : 'default',
              }}
            >
              <Ionicons name={isLiked ? 'thumbs-up' : 'thumbs-up-outline'} size={15} color="currentColor" />
            </button>
            <div style={{ width: 1, height: 14, backgroundColor: 'rgba(229, 229, 231, 0.1)' }} />
            <button
              type="button"
              disabled={!track}
              onClick={() => track && toggleDislike(track.id)}
              title={isDisliked ? 'Remove dislike' : 'Dislike recording'}
              aria-label={isDisliked ? 'Remove dislike' : 'Dislike recording'}
              aria-pressed={isDisliked}
              style={{
                width: 34,
                height: '100%',
                border: 'none',
                background: 'transparent',
                color: isDisliked ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.textSubdued,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: track ? 'pointer' : 'default',
              }}
            >
              <Ionicons
                name={isDisliked ? 'thumbs-down' : 'thumbs-down-outline'}
                size={15}
                color="currentColor"
              />
            </button>
          </div>

          {/* Item 3: CC / Synced Mushaf */}
          <button
            type="button"
            disabled={!track}
            onClick={onToggleLyrics}
            title={catSlug === 'quran' ? 'Synced Mushaf & Translation' : 'Synced Lyrics'}
            aria-label="Toggle Synced Mushaf or Lyrics"
            aria-pressed={lyricsOpen}
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              border: 'none',
              backgroundColor: lyricsOpen ? 'rgba(52, 136, 136, 0.2)' : 'transparent',
              color: lyricsOpen ? LAWAIH_TOKENS.accentPrimaryHover : track ? LAWAIH_TOKENS.textSecondary : '#5E6666',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: track ? 'pointer' : 'default',
              flexShrink: 0,
            }}
          >
            <Ionicons
              name={catSlug === 'quran' ? 'book-outline' : 'chatbox-ellipses-outline'}
              size={17}
              color="currentColor"
            />
          </button>

          {/* Item 4: Volume (Mute + Clean Slider) */}
          <div
            onMouseEnter={() => setVolumeHovering(true)}
            onMouseLeave={() => setVolumeHovering(false)}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              flexShrink: 0,
            }}
          >
            <button
              type="button"
              onClick={toggleMute}
              title={playback.isMuted ? 'Unmute' : 'Mute'}
              aria-label={playback.isMuted ? 'Unmute' : 'Mute'}
              style={{
                width: 30,
                height: 30,
                borderRadius: '50%',
                border: 'none',
                background: 'transparent',
                color: LAWAIH_TOKENS.textSecondary,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Ionicons name={volumeIcon} size={18} color="currentColor" />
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
                  const rect = volRef.current.getBoundingClientRect();
                  setVolume(Math.max(0, Math.min(1, (e.clientX - rect.left) / Math.max(1, rect.width))));
                }}
                style={{
                  width: 82,
                  height: 18,
                  display: 'flex',
                  alignItems: 'center',
                  cursor: 'pointer',
                }}
              >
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
                      backgroundColor: volumeHovering ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.accentPrimary,
                    }}
                  />
                  {volumeHovering ? (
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

          {/* Item 5: Unified ⋮ Three-Dot Menu */}
          <button
            type="button"
            disabled={!track}
            onClick={(e) => {
              if (!track) return;
              const rect = e.currentTarget.getBoundingClientRect();
              setPlayerMenuCoords({ x: rect.right, y: rect.top });
            }}
            title="More options (Mix, Playlist, Sleep timer, A-B Loop, Queue, Car Mode)"
            aria-label="More playback options"
            aria-haspopup="menu"
            aria-expanded={Boolean(playerMenuCoords)}
            style={{
              position: 'relative',
              width: 32,
              height: 32,
              borderRadius: '50%',
              border: 'none',
              backgroundColor: playerMenuCoords ? LAWAIH_TOKENS.bgCharcoal : 'transparent',
              color: track ? LAWAIH_TOKENS.textPrimary : '#5E6666',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: track ? 'pointer' : 'default',
              flexShrink: 0,
            }}
          >
            <Ionicons name="ellipsis-vertical" size={18} color="currentColor" />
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
