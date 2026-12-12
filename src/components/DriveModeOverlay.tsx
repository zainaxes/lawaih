import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLawaih } from '../context/LawaihContext';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { Z_INDEX } from '../theme/zIndex';
import { SmartArtwork } from './SmartArtwork';
import { formatDuration, formatPosition } from '../utils/formatDuration';

interface DriveModeOverlayProps {
  visible: boolean;
  onClose: () => void;
}

export const DriveModeOverlay: React.FC<DriveModeOverlayProps> = ({ visible, onClose }) => {
  const {
    playback,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
  } = useLawaih();

  // Acquire Screen Wake Lock while Car Mode is open
  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof navigator === 'undefined') return;
    let sentinel: { release?: () => Promise<void> } | null = null;
    let active = true;

    const requestLock = async () => {
      try {
        const wl = (navigator as unknown as { wakeLock?: { request: (t: string) => Promise<{ release?: () => Promise<void> }> } }).wakeLock;
        if (wl && active) {
          sentinel = await wl.request('screen');
        }
      } catch {
        // Wake Lock unsupported or denied
      }
    };

    requestLock();

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        requestLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      active = false;
      document.removeEventListener('visibilitychange', onVisibility);
      if (sentinel?.release) {
        sentinel.release().catch(() => {});
      }
    };
  }, [visible]);

  if (!visible || Platform.OS !== 'web') return null;

  const track = playback.currentTrack;
  const isLive = Boolean(track?.is_live_stream);
  const posMs = playback.positionMillis || 0;
  const durMs = playback.durationMillis || (track?.duration_sec ? track.duration_sec * 1000 : 0);
  const posSec = posMs / 1000;
  const durSec = durMs / 1000;
  const progressPct = !isLive && durMs > 0 ? Math.max(0, Math.min(100, (posMs / durMs) * 100)) : 0;

  const scholarLabel = track
    ? track.reciter?.name ||
      (track as unknown as { scholarName?: string })?.scholarName ||
      (track as unknown as { reciter_name?: string })?.reciter_name ||
      (track as unknown as { scholar_name?: string })?.scholar_name ||
      (track as unknown as { artist?: string })?.artist ||
      track.category?.name ||
      'Taffarus'
    : 'Select a recitation or lecture';

  const canSeek = Boolean(track && !isLive && durMs > 0);

  const handleBarSeek = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!canSeek) return;
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    seekTo(Math.round(ratio * durMs));
  };

  return (
    <div
      role="dialog"
      aria-label="Car Mode"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: Z_INDEX.FULLSCREEN_OVERLAY,
        backgroundColor: LAWAIH_TOKENS.bgVoid,
        color: LAWAIH_TOKENS.textPrimary,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '28px 24px 36px',
        userSelect: 'none',
      }}
    >
      {/* Top Bar: High-Contrast Car Mode Pill + Single Exit Button */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            borderRadius: 9999,
            backgroundColor: LAWAIH_TOKENS.bgElevated,
            border: '1px solid rgba(111, 179, 179, 0.45)',
            color: LAWAIH_TOKENS.textPrimary,
            fontSize: 13.5,
            fontWeight: 700,
          }}
        >
          <Ionicons name="car-sport-outline" size={18} color={LAWAIH_TOKENS.accentPrimaryHover} />
          <span>Car Mode</span>
        </div>

        <button
          type="button"
          onClick={onClose}
          style={{
            minHeight: 52,
            padding: '0 22px',
            borderRadius: 9999,
            border: '1px solid rgba(111, 179, 179, 0.35)',
            backgroundColor: LAWAIH_TOKENS.bgElevated,
            color: LAWAIH_TOKENS.textPrimary,
            fontSize: 16,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Exit Car Mode
        </button>
      </div>

      {/* Center: Compact Artwork + Huge High-Contrast Track Title + Scholar Name + Progress Bar */}
      <div
        style={{
          textAlign: 'center',
          padding: '0 12px',
          width: '100%',
          maxWidth: 720,
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
        }}
      >
        {track ? (
          <div
            style={{
              marginBottom: 20,
              borderRadius: 12,
              overflow: 'hidden',
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)',
              border: '1px solid rgba(255, 255, 255, 0.1)',
            }}
          >
            <SmartArtwork
              uri={track.cover_url || track.reciter?.avatar_url}
              title={track.title}
              subtitle={scholarLabel}
              categoryHint={track.category?.slug || track.category?.name}
              seedId={track.id}
              scholarAvatarUri={track.reciter?.avatar_url}
              variant="track"
              size={84}
              borderRadius={12}
            />
          </div>
        ) : null}

        <h1
          style={{
            margin: 0,
            fontSize: 'clamp(1.75rem, 5vw, 3rem)',
            fontWeight: 800,
            lineHeight: 1.15,
            color: LAWAIH_TOKENS.textPrimary,
            letterSpacing: '-0.02em',
          }}
        >
          {track?.title || 'Nothing Playing'}
        </h1>
        <p
          style={{
            margin: '12px 0 0',
            fontSize: 'clamp(1.1rem, 3vw, 1.5rem)',
            fontWeight: 600,
            color: track ? '#B8C4C4' : LAWAIH_TOKENS.textSubdued,
          }}
        >
          {scholarLabel}
        </p>

        {/* Tappable High-Contrast Progress Bar + tabular-nums Elapsed / Duration */}
        {track ? (
          <div style={{ width: '100%', maxWidth: 560, marginTop: 28 }}>
            <div
              role="slider"
              aria-label="Seek audio position"
              aria-valuemin={0}
              aria-valuemax={Math.round(durSec)}
              aria-valuenow={Math.round(posSec)}
              tabIndex={canSeek ? 0 : -1}
              onClick={handleBarSeek}
              onKeyDown={(e) => {
                if (!canSeek) return;
                if (e.key === 'ArrowRight') {
                  seekTo(Math.min(durMs, posMs + 15000));
                } else if (e.key === 'ArrowLeft') {
                  seekTo(Math.max(0, posMs - 15000));
                }
              }}
              style={{
                width: '100%',
                padding: '12px 0',
                cursor: canSeek ? 'pointer' : 'default',
              }}
            >
              <div
                style={{
                  width: '100%',
                  height: 8,
                  borderRadius: 9999,
                  backgroundColor: 'rgba(255, 255, 255, 0.16)',
                  overflow: 'hidden',
                  position: 'relative',
                }}
              >
                <div
                  style={{
                    width: isLive ? '100%' : `${progressPct}%`,
                    height: '100%',
                    borderRadius: 9999,
                    backgroundColor: isLive ? '#E91429' : LAWAIH_TOKENS.accentPrimaryHover,
                    transition: 'width 150ms linear',
                  }}
                />
              </div>
            </div>
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                fontSize: 15,
                fontWeight: 700,
                color: LAWAIH_TOKENS.textPrimary,
                fontVariantNumeric: 'tabular-nums',
                letterSpacing: '0.01em',
              }}
            >
              <span>{isLive ? 'LIVE' : formatPosition(posSec)}</span>
              <span style={{ color: LAWAIH_TOKENS.textSubdued }}>
                {isLive ? '24/7 Stream' : formatDuration(durSec, isLive)}
              </span>
            </div>
          </div>
        ) : null}
      </div>

      {/* Bottom: Single Non-Wrapping Row of Thumb Targets (Prev · -15s · Play/Pause · +15s · Next) */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'nowrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          width: '100%',
          maxWidth: 420,
          margin: '0 auto',
          gap: 'clamp(6px, 2vw, 14px)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
      >
        <button
          type="button"
          aria-label="Previous track"
          disabled={!track || isLive}
          onClick={() => playPrevious?.()}
          style={{
            width: 'clamp(46px, 12vw, 60px)',
            height: 'clamp(46px, 12vw, 60px)',
            flexShrink: 0,
            borderRadius: 9999,
            border: '1px solid rgba(111, 179, 179, 0.3)',
            backgroundColor: LAWAIH_TOKENS.bgEditorial,
            color: LAWAIH_TOKENS.textPrimary,
            opacity: !track || isLive ? 0.4 : 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: !track || isLive ? 'not-allowed' : 'pointer',
          }}
        >
          <Ionicons name="play-skip-back" size={24} color="#FFFFFF" />
        </button>

        <button
          type="button"
          aria-label="Rewind 15 seconds"
          disabled={!track || isLive}
          onClick={() => seekTo(Math.max(0, posMs - 15000))}
          style={{
            width: 'clamp(48px, 13vw, 62px)',
            height: 'clamp(48px, 13vw, 62px)',
            flexShrink: 0,
            borderRadius: 9999,
            border: '1px solid rgba(111, 179, 179, 0.3)',
            backgroundColor: LAWAIH_TOKENS.bgEditorial,
            color: LAWAIH_TOKENS.textPrimary,
            opacity: !track || isLive ? 0.4 : 1,
            fontSize: 'clamp(13px, 3.4vw, 16px)',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: !track || isLive ? 'not-allowed' : 'pointer',
          }}
        >
          -15s
        </button>

        <button
          type="button"
          aria-label={playback.isPlaying ? 'Pause' : 'Play'}
          disabled={!track}
          onClick={togglePlayPause}
          style={{
            width: 'clamp(68px, 19vw, 88px)',
            height: 'clamp(68px, 19vw, 88px)',
            flexShrink: 0,
            borderRadius: 9999,
            border: 'none',
            backgroundColor: LAWAIH_TOKENS.accentPrimary,
            color: '#FFFFFF',
            opacity: !track ? 0.45 : 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: !track ? 'not-allowed' : 'pointer',
          }}
        >
          <Ionicons
            name={playback.isPlaying ? 'pause' : 'play'}
            size={38}
            color="#FFFFFF"
            style={playback.isPlaying ? undefined : { marginLeft: 4 }}
          />
        </button>

        <button
          type="button"
          aria-label="Forward 15 seconds"
          disabled={!track || isLive}
          onClick={() => seekTo(durMs > 0 ? Math.min(durMs, posMs + 15000) : posMs + 15000)}
          style={{
            width: 'clamp(48px, 13vw, 62px)',
            height: 'clamp(48px, 13vw, 62px)',
            flexShrink: 0,
            borderRadius: 9999,
            border: '1px solid rgba(111, 179, 179, 0.3)',
            backgroundColor: LAWAIH_TOKENS.bgEditorial,
            color: LAWAIH_TOKENS.textPrimary,
            opacity: !track || isLive ? 0.4 : 1,
            fontSize: 'clamp(13px, 3.4vw, 16px)',
            fontWeight: 800,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: !track || isLive ? 'not-allowed' : 'pointer',
          }}
        >
          +15s
        </button>

        <button
          type="button"
          aria-label="Next track"
          disabled={!track}
          onClick={() => playNext?.()}
          style={{
            width: 'clamp(46px, 12vw, 60px)',
            height: 'clamp(46px, 12vw, 60px)',
            flexShrink: 0,
            borderRadius: 9999,
            border: '1px solid rgba(111, 179, 179, 0.3)',
            backgroundColor: LAWAIH_TOKENS.bgEditorial,
            color: LAWAIH_TOKENS.textPrimary,
            opacity: !track ? 0.4 : 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: !track ? 'not-allowed' : 'pointer',
          }}
        >
          <Ionicons name="play-skip-forward" size={24} color="#FFFFFF" />
        </button>
      </div>
    </div>
  );
};
