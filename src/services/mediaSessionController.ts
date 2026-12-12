/**
 * Taffarus Phase 4 — OS-Level MediaSession, Lock-Screen & Headphone Focus Controller
 *
 * - Sets rich `MediaMetadata` (Title, Scholar/Qari, Collection/Surah, multi-size SmartArtwork)
 * - Syncs lock-screen scrubber via `navigator.mediaSession.setPositionState`
 * - Wires hardware/lock-screen controls: `play`, `pause`, `previoustrack`, `nexttrack`,
 *   `seekto`, `seekforward (+15s)`, and `seekbackward (-10s)` -> fires Phase 1 `rewind_10s`
 *   micro-signal into `telemetryService` (`track_rewind_heatmaps`)!
 * - Auto-pauses safely when Bluetooth/wired headphones disconnect (`devicechange`)
 * - Persists exact millisecond cursor on `pagehide` / `visibilitychange`
 */

import { Platform } from 'react-native';
import { Track } from '../types/catalog';
import { getApiOrigin, isCapacitorNative, isTauriDesktop } from '../platform/detect';
import { platformMediaAdapter } from '../platform/mediaAdapter';
import { telemetryService } from './telemetryService';

export interface MediaSessionCallbacks {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeekTo: (positionMillis: number) => void;
  getCurrentTrack: () => Track | null;
  getCurrentPositionMillis: () => number;
  getCurrentDurationMillis: () => number;
  persistCursorNow?: (track: Track, positionMillis: number) => void;
}

const CURSOR_STORAGE_KEY = 'lawaih_last_cursor_v1';

function toArtworkSources(rawUrl?: string | null): MediaImage[] {
  const apiOrigin = getApiOrigin();
  const fallback =
    apiOrigin
      ? `${apiOrigin}/logo-mark.png`
      : typeof window !== 'undefined' && window.location?.origin
      ? `${window.location.origin}/logo-mark.png`
      : '/logo-mark.png';
  const src =
    rawUrl && (rawUrl.startsWith('http://') || rawUrl.startsWith('https://'))
      ? `${apiOrigin}/api/img?url=${encodeURIComponent(rawUrl)}`
      : rawUrl || fallback;
  const mime = 'image/png';
  return [
    { src, sizes: '96x96', type: mime },
    { src, sizes: '256x256', type: mime },
    { src, sizes: '512x512', type: mime },
  ];
}

class MediaSessionController {
  private callbacks: MediaSessionCallbacks | null = null;
  private bound = false;
  private lastAudioOutputCount: number | null = null;

  public bind(callbacks: MediaSessionCallbacks): () => void {
    this.callbacks = callbacks;
    if (Platform.OS !== 'web' || typeof window === 'undefined') return () => {};

    const ms = typeof navigator !== 'undefined' ? navigator.mediaSession : null;
    if (ms) {
      const safeHandler = (action: MediaSessionAction, fn: MediaSessionActionHandler | null) => {
        try {
          ms.setActionHandler(action, fn);
        } catch {
          // Action unsupported on this browser
        }
      };

      safeHandler('play', () => this.callbacks?.onPlay());
      safeHandler('pause', () => this.callbacks?.onPause());
      safeHandler('previoustrack', () => this.callbacks?.onPrevious());
      safeHandler('nexttrack', () => this.callbacks?.onNext());
      safeHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number' && Number.isFinite(details.seekTime)) {
          this.callbacks?.onSeekTo(Math.max(0, details.seekTime * 1000));
        }
      });
      safeHandler('seekforward', (details) => {
        const offsetSec = details.seekOffset || 15;
        const pos = this.callbacks?.getCurrentPositionMillis() || 0;
        const dur = this.callbacks?.getCurrentDurationMillis() || 0;
        const target = dur > 0 ? Math.min(dur, pos + offsetSec * 1000) : pos + offsetSec * 1000;
        this.callbacks?.onSeekTo(target);
      });
      safeHandler('seekbackward', (details) => {
        const offsetSec = details.seekOffset || 15;
        const posMs = this.callbacks?.getCurrentPositionMillis() || 0;
        const targetMs = Math.max(0, posMs - offsetSec * 1000);
        const track = this.callbacks?.getCurrentTrack();
        // Lock-screen / steering-wheel rewind logs a rewind micro-signal
        if (track) {
          this.logLockScreenRewind(track, Math.floor(posMs / 1000));
        }
        this.callbacks?.onSeekTo(targetMs);
      });
    }

    // Auto-pause on Bluetooth / wired headphone disconnect
    const onDeviceChange = async () => {
      if (!navigator.mediaDevices?.enumerateDevices) return;
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput').length;
        if (this.lastAudioOutputCount !== null && outputs < this.lastAudioOutputCount) {
          this.callbacks?.onPause();
        }
        this.lastAudioOutputCount = outputs;
      } catch {
        // Permission not granted — ignore safely
      }
    };

    const persistCursor = () => {
      const tr = this.callbacks?.getCurrentTrack();
      const posMs = this.callbacks?.getCurrentPositionMillis() || 0;
      if (!tr) return;
      try {
        localStorage.setItem(
          CURSOR_STORAGE_KEY,
          JSON.stringify({ trackId: tr.id, positionMs: Math.round(posMs), savedAt: Date.now() })
        );
      } catch {}
      this.callbacks?.persistCursorNow?.(tr, posMs);
    };

    const onVisChange = () => {
      if (document.visibilityState === 'hidden') persistCursor();
    };

    let unbindPlatform: (() => void) | undefined;
    let cancelled = false;
    if (isCapacitorNative() || isTauriDesktop()) {
      platformMediaAdapter
        .bindHandlers({
          onPlay: () => this.callbacks?.onPlay(),
          onPause: () => this.callbacks?.onPause(),
          onNext: () => this.callbacks?.onNext(),
          onPrevious: () => this.callbacks?.onPrevious(),
          onSeekTo: (ms) => this.callbacks?.onSeekTo(ms),
        })
        .then((fn) => {
          if (cancelled) fn();
          else unbindPlatform = fn;
        })
        .catch(() => {});
    }

    if (!this.bound) {
      this.bound = true;
      navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);
      window.addEventListener('pagehide', persistCursor);
      document.addEventListener('visibilitychange', onVisChange);
    }

    return () => {
      cancelled = true;
      this.bound = false;
      unbindPlatform?.();
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
      window.removeEventListener('pagehide', persistCursor);
      document.removeEventListener('visibilitychange', onVisChange);
    };
  }

  /**
   * Fires Phase 1 `rewind_10s` micro-signal so lock-screen/car -10s rewinds
   * populate `track_rewind_heatmaps` identically to in-app rewinds.
   */
  public logLockScreenRewind(track: Track, timestampSec: number) {
    telemetryService.trackEvent({
      event_type: 'rewind_10s',
      item_id: track.id,
      item_type: (track.category?.slug || '').includes('quran') ? 'quran' : 'lecture',
      duration_listened_sec: timestampSec,
      rewind_timestamp_sec: Math.max(0, Math.floor(timestampSec)),
      source_surface: 'lock_screen_mediasession',
      metadata: { source: 'media_session_seekbackward' },
    });
  }

  public updateMetadata(track: Track | null) {
    if (Platform.OS !== 'web' || !track) return;
    if (isCapacitorNative() || isTauriDesktop()) {
      void platformMediaAdapter.syncMetadata(track);
    }
    if (typeof navigator === 'undefined' || !navigator.mediaSession) return;
    if (typeof MediaMetadata === 'undefined') return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.reciter?.name || 'Taffarus',
        album: track.album_or_collection || track.category?.name || 'Taffarus',
        artwork: toArtworkSources(track.cover_url || track.reciter?.avatar_url),
      });
    } catch {
      // ignore unsupported browser metadata
    }
  }

  public updatePlaybackState(isPlaying: boolean, positionMillis: number, durationMillis: number, playbackRate = 1.0) {
    if (Platform.OS !== 'web') return;
    if (isCapacitorNative() || isTauriDesktop()) {
      void platformMediaAdapter.syncPlaybackState(isPlaying, positionMillis, durationMillis, playbackRate);
    }
    if (typeof navigator === 'undefined' || !navigator.mediaSession) return;
    try {
      navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
      if (
        typeof navigator.mediaSession.setPositionState === 'function' &&
        Number.isFinite(durationMillis) &&
        durationMillis > 0
      ) {
        const duration = Math.max(1, durationMillis / 1000);
        const position = Math.max(
          0,
          Math.min(duration, Number.isFinite(positionMillis) ? positionMillis / 1000 : 0)
        );
        navigator.mediaSession.setPositionState({
          duration,
          playbackRate: Math.max(0.5, Math.min(2.5, Number.isFinite(playbackRate) ? playbackRate : 1.0)),
          position,
        });
      }
    } catch {
      // ignore invalid position state
    }
  }
}

export const mediaSessionController = new MediaSessionController();
