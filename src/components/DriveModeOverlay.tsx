/**
 * Lawaih Phase 4 — Distraction-Free Car / Commute Drive Mode Overlay
 *
 * High-contrast dark minimalist UI with oversized thumb targets (>= 64px):
 *  - Giant Play/Pause, Next, -10s Rewind (logs rewind micro-signal), Save/Heart
 *  - 3 quick-switch presets: Quran, Lectures, Daily Mix
 */

import React from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { SmartArtwork } from './SmartArtwork';
import { mediaSessionController } from '../services/mediaSessionController';

interface DriveModeOverlayProps {
  visible: boolean;
  onClose: () => void;
}

export const DriveModeOverlay: React.FC<DriveModeOverlayProps> = ({ visible, onClose }) => {
  const {
    catalog,
    playback,
    togglePlayPause,
    playNext,
    seekTo,
    likedTrackIds,
    toggleLike,
    playTrack,
    showToast,
  } = useLawaih();

  if (!visible || Platform.OS !== 'web') return null;

  const track = playback.currentTrack;
  const isLiked = Boolean(track && likedTrackIds.includes(track.id));

  const handleRewind10 = () => {
    if (!track) return;
    const posMs = playback.positionMillis || 0;
    mediaSessionController.logLockScreenRewind(track, Math.floor(posMs / 1000));
    seekTo(Math.max(0, posMs - 10000));
  };

  const playPreset = (mode: 'quran' | 'lectures' | 'daily') => {
    const all = (catalog?.tracks || []).filter((t) => !t.is_live_stream);
    if (all.length === 0) return;
    let pool = all;
    if (mode === 'quran') {
      pool = all.filter((t) => (t.category?.slug || '').toLowerCase() === 'quran');
    } else if (mode === 'lectures') {
      pool = all.filter((t) => {
        const s = (t.category?.slug || '').toLowerCase();
        return s === 'bayans' || s === 'tafsir-dars';
      });
    }
    const chosen = pool.length > 0 ? pool : all;
    playTrack(chosen[0], chosen.slice(0, 25));
    showToast(
      mode === 'quran'
        ? 'Drive Mode · Quran Tilawat'
        : mode === 'lectures'
          ? 'Drive Mode · Sunni Bayans'
          : 'Drive Mode · Daily Mix'
    );
  };

  return (
    <div
      role="dialog"
      aria-label="Drive Mode"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 990,
        backgroundColor: '#000000',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        padding: '24px 24px calc(28px + var(--sab, 0px))',
      }}
    >
      {/* Top Bar */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Ionicons name="car-sport" size={22} color={ENCORE.accentGreen} />
          <span style={{ color: '#FFFFFF', fontSize: 16, fontWeight: 800 }}>Drive Mode</span>
        </div>
        <button
          type="button"
          onClick={onClose}
          style={{
            height: 44,
            padding: '0 20px',
            borderRadius: 9999,
            border: 'none',
            backgroundColor: '#242424',
            color: '#FFFFFF',
            fontSize: 14,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Exit Drive Mode
        </button>
      </div>

      {/* Center Track Info */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          textAlign: 'center',
          gap: 18,
          maxWidth: 520,
          margin: '0 auto',
        }}
      >
        <SmartArtwork
          uri={track?.cover_url || track?.reciter?.avatar_url}
          title={track?.title || 'Lawaih'}
          categoryHint={track?.category?.slug || 'quran'}
          size={168}
          borderRadius={16}
        />
        <div>
          <div style={{ color: '#FFFFFF', fontSize: 28, fontWeight: 800, lineHeight: 1.2 }}>
            {track?.title || 'Tap a preset below to start'}
          </div>
          <div style={{ color: ENCORE.textSecondary, fontSize: 18, fontWeight: 600, marginTop: 6 }}>
            {track?.reciter?.name || 'Lawaih Ahl-us-Sunnah Audio'}
          </div>
        </div>
      </div>

      {/* Oversized High-Contrast Controls */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 22, maxWidth: 520, width: '100%', margin: '0 auto' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 14, alignItems: 'center' }}>
          <button
            type="button"
            aria-label="Rewind 10 seconds"
            onClick={handleRewind10}
            style={{
              height: 76,
              borderRadius: 20,
              border: 'none',
              backgroundColor: '#1C1C1C',
              color: '#FFFFFF',
              fontSize: 17,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
            }}
          >
            <Ionicons name="play-back" size={24} color="#FFF" />
            <span>-10s</span>
          </button>

          <button
            type="button"
            aria-label={playback.isPlaying ? 'Pause' : 'Play'}
            onClick={togglePlayPause}
            style={{
              gridColumn: 'span 2',
              height: 88,
              borderRadius: 9999,
              border: 'none',
              backgroundColor: ENCORE.accentGreen,
              color: '#000000',
              fontSize: 22,
              fontWeight: 900,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
            }}
          >
            <Ionicons name={playback.isPlaying ? 'pause' : 'play'} size={34} color="#000" />
            <span>{playback.isPlaying ? 'Pause' : 'Play'}</span>
          </button>

          <button
            type="button"
            aria-label="Next track"
            onClick={playNext}
            style={{
              height: 76,
              borderRadius: 20,
              border: 'none',
              backgroundColor: '#1C1C1C',
              color: '#FFFFFF',
              fontSize: 15,
              fontWeight: 800,
              cursor: 'pointer',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
            }}
          >
            <Ionicons name="play-skip-forward" size={24} color="#FFF" />
            <span>Next</span>
          </button>
        </div>

        {/* Save + 3 Quick-Switch Presets */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 10 }}>
          <button
            type="button"
            onClick={() => track && toggleLike(track.id)}
            style={{
              height: 54,
              borderRadius: 9999,
              border: 'none',
              backgroundColor: isLiked ? 'rgba(30,215,96,0.2)' : '#1C1C1C',
              color: isLiked ? ENCORE.accentGreen : '#FFFFFF',
              fontSize: 14,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 6,
            }}
          >
            <Ionicons name={isLiked ? 'heart' : 'heart-outline'} size={20} color={isLiked ? ENCORE.accentGreen : '#FFF'} />
            <span>Save</span>
          </button>

          {(
            [
              { id: 'quran', label: 'Quran' },
              { id: 'lectures', label: 'Lectures' },
              { id: 'daily', label: 'Daily Mix' },
            ] as const
          ).map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => playPreset(preset.id)}
              style={{
                height: 54,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: '#1C1C1C',
                color: '#FFFFFF',
                fontSize: 14.5,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
