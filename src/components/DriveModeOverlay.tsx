import React, { useEffect } from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLawaih } from '../context/LawaihContext';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { Z_INDEX } from '../theme/zIndex';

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
  const posMs = playback.positionMillis || 0;
  const durMs = playback.durationMillis || 0;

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
      {/* Top Bar: Single Exit Button */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 14px',
            borderRadius: 9999,
            backgroundColor: LAWAIH_TOKENS.bgEditorial,
            border: `1px solid ${LAWAIH_TOKENS.borderStrong}`,
            color: LAWAIH_TOKENS.accentPrimaryHover,
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          <Ionicons name="car-sport-outline" size={18} color="#348888" />
          <span>Car Mode</span>
        </div>

        <button
          type="button"
          onClick={onClose}
          style={{
            minHeight: 52,
            padding: '0 22px',
            borderRadius: 9999,
            border: '1px solid rgba(52, 136, 136, 0.28)',
            backgroundColor: '#162424',
            color: '#FFFFFF',
            fontSize: 16,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Exit Car Mode
        </button>
      </div>

      {/* Center: Huge High-Contrast Track Title + Scholar Name */}
      <div style={{ textAlign: 'center', padding: '0 12px', maxWidth: 760, margin: '0 auto' }}>
        <h1
          style={{
            margin: 0,
            fontSize: 'clamp(1.75rem, 5vw, 3rem)',
            fontWeight: 800,
            lineHeight: 1.15,
            color: '#FFFFFF',
            letterSpacing: '-0.02em',
          }}
        >
          {track?.title || 'Nothing Playing'}
        </h1>
        <p
          style={{
            margin: '14px 0 0',
            fontSize: 'clamp(1.1rem, 3vw, 1.5rem)',
            fontWeight: 600,
            color: '#B3B3B3',
          }}
        >
          {(track as unknown as { reciter_name?: string; scholar_name?: string; artist?: string })?.reciter_name ||
            (track as unknown as { scholar_name?: string })?.scholar_name ||
            (track as unknown as { artist?: string })?.artist ||
            'Select a recitation or lecture'}
        </p>
      </div>

      {/* Bottom: Oversized Thumb Targets */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 'clamp(14px, 3vw, 28px)',
          flexWrap: 'wrap',
        }}
      >
        <button
          type="button"
          aria-label="Previous track"
          onClick={() => playPrevious?.()}
          style={{
            width: 72,
            height: 72,
            borderRadius: 9999,
            border: '1px solid rgba(52, 136, 136, 0.28)',
            backgroundColor: '#162424',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Ionicons name="play-skip-back" size={30} color="#FFFFFF" />
        </button>

        <button
          type="button"
          aria-label="Rewind 15 seconds"
          onClick={() => seekTo(Math.max(0, posMs - 15000))}
          style={{
            width: 76,
            height: 76,
            borderRadius: 9999,
            border: '1px solid rgba(52, 136, 136, 0.28)',
            backgroundColor: '#162424',
            color: '#FFFFFF',
            fontSize: 18,
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          -15s
        </button>

        <button
          type="button"
          aria-label={playback.isPlaying ? 'Pause' : 'Play'}
          onClick={togglePlayPause}
          style={{
            width: 108,
            height: 108,
            borderRadius: 9999,
            border: 'none',
            backgroundColor: '#348888',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Ionicons
            name={playback.isPlaying ? 'pause' : 'play'}
            size={48}
            color="#FFFFFF"
            style={playback.isPlaying ? undefined : { marginLeft: 4 }}
          />
        </button>

        <button
          type="button"
          aria-label="Forward 15 seconds"
          onClick={() => seekTo(durMs > 0 ? Math.min(durMs, posMs + 15000) : posMs + 15000)}
          style={{
            width: 76,
            height: 76,
            borderRadius: 9999,
            border: '1px solid rgba(52, 136, 136, 0.28)',
            backgroundColor: '#162424',
            color: '#FFFFFF',
            fontSize: 18,
            fontWeight: 800,
            cursor: 'pointer',
          }}
        >
          +15s
        </button>

        <button
          type="button"
          aria-label="Next track"
          onClick={() => playNext?.()}
          style={{
            width: 72,
            height: 72,
            borderRadius: 9999,
            border: '1px solid rgba(52, 136, 136, 0.28)',
            backgroundColor: '#162424',
            color: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
          }}
        >
          <Ionicons name="play-skip-forward" size={30} color="#FFFFFF" />
        </button>
      </div>
    </div>
  );
};
