export interface MediaSessionTrackInfo {
  title: string;
  artist: string;
  album?: string;
  artworkUrl?: string;
}

export interface MediaSessionHandlers {
  onPlay?: () => void;
  onPause?: () => void;
  onPrev?: () => void;
  onNext?: () => void;
  onSeekBackward?: (offset?: number) => void;
  onSeekForward?: (offset?: number) => void;
  onSeekTo?: (time: number) => void;
}

export function syncMediaSessionMetadata(info: MediaSessionTrackInfo): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const art = info.artworkUrl || '/logo-mark.png';
  navigator.mediaSession.metadata = new MediaMetadata({
    title: info.title || 'Taffarus',
    artist: info.artist || 'Taffarus',
    album: info.album || 'Taffarus',
    artwork: [
      { src: art, sizes: '96x96', type: 'image/webp' },
      { src: art, sizes: '192x192', type: 'image/webp' },
      { src: art, sizes: '512x512', type: 'image/webp' },
    ],
  });
}

export function syncMediaSessionPlaybackState(
  isPlaying: boolean,
  positionSec = 0,
  durationSec = 0
): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';
  if (durationSec > 0 && 'setPositionState' in navigator.mediaSession) {
    try {
      navigator.mediaSession.setPositionState({
        duration: durationSec,
        playbackRate: 1,
        position: Math.min(Math.max(0, positionSec), durationSec),
      });
    } catch {
      // Ignore invalid position state on live streams
    }
  }
}

export function bindMediaSessionHandlers(handlers: MediaSessionHandlers): void {
  if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
  const ms = navigator.mediaSession;
  const safeSet = (action: MediaSessionAction, fn?: MediaSessionActionHandler) => {
    try {
      ms.setActionHandler(action, fn || null);
    } catch {
      // Action unsupported on this browser
    }
  };

  safeSet('play', handlers.onPlay ? () => handlers.onPlay?.() : undefined);
  safeSet('pause', handlers.onPause ? () => handlers.onPause?.() : undefined);
  safeSet('previoustrack', handlers.onPrev ? () => handlers.onPrev?.() : undefined);
  safeSet('nexttrack', handlers.onNext ? () => handlers.onNext?.() : undefined);
  safeSet(
    'seekbackward',
    handlers.onSeekBackward ? (d) => handlers.onSeekBackward?.(d.seekOffset || 15) : undefined
  );
  safeSet(
    'seekforward',
    handlers.onSeekForward ? (d) => handlers.onSeekForward?.(d.seekOffset || 15) : undefined
  );
  safeSet(
    'seekto',
    handlers.onSeekTo ? (d) => (typeof d.seekTime === 'number' ? handlers.onSeekTo?.(d.seekTime) : undefined) : undefined
  );
}
