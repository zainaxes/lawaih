import { MediaSession as CapMediaSession } from '@capgo/capacitor-media-session';
import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { Track } from '../types/catalog';
import { isCapacitorNative, isTauriDesktop } from './detect';

export interface PlatformMediaHandlers {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeekTo: (positionMs: number) => void;
}

class PlatformMediaAdapter {
  private unlistenTauri: UnlistenFn | null = null;
  private boundMobile = false;

  public async bindHandlers(handlers: PlatformMediaHandlers): Promise<() => void> {
    if (isCapacitorNative() && !this.boundMobile) {
      this.boundMobile = true;
      const safeCap = async (
        action: 'play' | 'pause' | 'nexttrack' | 'previoustrack' | 'seekto',
        cb: (details?: { seekTime?: number }) => void
      ) => {
        try {
          await CapMediaSession.setActionHandler({ action }, (details: any) => cb(details));
        } catch {
          // Ignore unsupported action
        }
      };

      await safeCap('play', () => handlers.onPlay());
      await safeCap('pause', () => handlers.onPause());
      await safeCap('nexttrack', () => handlers.onNext());
      await safeCap('previoustrack', () => handlers.onPrevious());
      await safeCap('seekto', (d) => {
        if (typeof d?.seekTime === 'number' && Number.isFinite(d.seekTime)) {
          handlers.onSeekTo(Math.max(0, d.seekTime * 1000));
        }
      });

      return () => {
        this.boundMobile = false;
      };
    }

    if (isTauriDesktop()) {
      try {
        this.unlistenTauri = await listen<{ command: string; positionSec?: number }>(
          'lawaih://media-command',
          (event) => {
            const payload = event.payload;
            if (!payload) return;
            switch (payload.command) {
              case 'play':
                handlers.onPlay();
                break;
              case 'pause':
                handlers.onPause();
                break;
              case 'next':
                handlers.onNext();
                break;
              case 'previous':
                handlers.onPrevious();
                break;
              case 'seek':
                if (typeof payload.positionSec === 'number') {
                  handlers.onSeekTo(Math.max(0, payload.positionSec * 1000));
                }
                break;
            }
          }
        );
      } catch {
        // Running outside Tauri event loop
      }

      return () => {
        this.unlistenTauri?.();
        this.unlistenTauri = null;
      };
    }

    return () => {};
  }

  public async syncMetadata(track: Track | null): Promise<void> {
    if (!track) return;
    const artwork = track.cover_url || 'https://lawaih.zainaxes.com/logo-mark.png';
    const artist = track.reciter?.name || track.album_or_collection || 'Lawaih';
    const album = track.album_or_collection || track.category?.name || 'Lawaih';

    if (isCapacitorNative()) {
      try {
        await CapMediaSession.setMetadata({
          title: track.title,
          artist,
          album,
          artwork: [{ src: artwork, sizes: '512x512', type: 'image/png' }],
        });
      } catch {
        // Fallback silently
      }
      return;
    }

    if (isTauriDesktop()) {
      try {
        await invoke('update_media_metadata', {
          title: track.title,
          artist,
          album,
          coverUrl: artwork,
          durationSec: Math.max(0, Math.round(track.duration_sec || 0)),
        });
      } catch {
        // Fallback silently
      }
    }
  }

  public async syncPlaybackState(
    isPlaying: boolean,
    positionMs: number,
    durationMs: number,
    playbackRate: number
  ): Promise<void> {
    if (isCapacitorNative()) {
      try {
        await CapMediaSession.setPlaybackState({
          playbackState: isPlaying ? 'playing' : 'paused',
        });
        if (durationMs > 0) {
          await CapMediaSession.setPositionState({
            duration: durationMs / 1000,
            playbackRate: playbackRate || 1,
            position: Math.min(durationMs / 1000, Math.max(0, positionMs / 1000)),
          });
        }
      } catch {
        // Ignore
      }
      return;
    }

    if (isTauriDesktop()) {
      try {
        await invoke('update_playback_state', {
          isPlaying,
          positionSec: Math.max(0, positionMs / 1000),
          durationSec: Math.max(0, durationMs / 1000),
        });
      } catch {
        // Ignore
      }
    }
  }
}

export const platformMediaAdapter = new PlatformMediaAdapter();
