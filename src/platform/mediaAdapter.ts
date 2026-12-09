import { registerPlugin } from '@capacitor/core';
import { MediaSession as CapMediaSession } from '@capgo/capacitor-media-session';
import { invoke } from '@tauri-apps/api/core';
import { listen, UnlistenFn } from '@tauri-apps/api/event';
import { Track } from '../types/catalog';
import { getApiOrigin, isCapacitorNative, isTauriDesktop } from './detect';

export interface LawaihMediaBridgePluginApi {
  updateState(options: {
    title: string;
    creator: string;
    coverUrl?: string;
    isPlaying: boolean;
  }): Promise<void>;
  getPendingDeepLink(): Promise<{ path?: string }>;
  addListener(
    eventName: 'mediaCommand',
    listenerFunc: (data: { command?: string }) => void
  ): Promise<{ remove: () => Promise<void> }>;
  addListener(
    eventName: 'deepLink',
    listenerFunc: (data: { path?: string }) => void
  ): Promise<{ remove: () => Promise<void> }>;
}

export const LawaihMediaBridge = registerPlugin<LawaihMediaBridgePluginApi>('LawaihMediaBridge');

export interface PlatformMediaHandlers {
  onPlay: () => void;
  onPause: () => void;
  onNext: () => void;
  onPrevious: () => void;
  onSeekTo: (positionMs: number) => void;
}

function resolveHttpsArtwork(track: Track | null): string {
  const raw = track?.cover_url || track?.reciter?.avatar_url || '';
  if (!raw) return 'https://lawaih.zainaxes.com/logo-mark.png';
  if (raw.startsWith('https://')) return raw;
  if (raw.startsWith('/')) return `${getApiOrigin() || 'https://lawaih.zainaxes.com'}${raw}`;
  if (raw.startsWith('http://')) {
    return `${getApiOrigin() || 'https://lawaih.zainaxes.com'}/api/img?url=${encodeURIComponent(raw)}`;
  }
  return 'https://lawaih.zainaxes.com/logo-mark.png';
}

class PlatformMediaAdapter {
  private unlistenTauri: UnlistenFn | null = null;
  private bridgeListenerHandle: { remove: () => Promise<void> } | null = null;
  private boundMobile = false;

  private lastTitle = 'Lawaih Audio';
  private lastCreator = 'Lawaih';
  private lastCoverUrl = '';
  private lastIsPlaying = false;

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

      // Listen for direct native widget & notification media commands via LawaihMediaBridge
      try {
        this.bridgeListenerHandle = await LawaihMediaBridge.addListener('mediaCommand', (data) => {
          const cmd = String(data?.command || '').toLowerCase();
          if (cmd === 'play') {
            handlers.onPlay();
          } else if (cmd === 'pause') {
            handlers.onPause();
          } else if (cmd === 'toggle' || cmd === 'play_pause') {
            if (this.lastIsPlaying) {
              handlers.onPause();
            } else {
              handlers.onPlay();
            }
          } else if (cmd === 'next') {
            handlers.onNext();
          } else if (cmd === 'previous' || cmd === 'prev') {
            handlers.onPrevious();
          }
        });
      } catch {
        // Ignore if native bridge plugin is unavailable
      }

      return () => {
        this.boundMobile = false;
        void this.bridgeListenerHandle?.remove().catch(() => {});
        this.bridgeListenerHandle = null;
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
    const artwork = resolveHttpsArtwork(track);
    const artist = track.reciter?.name || track.album_or_collection || 'Lawaih';
    const album = track.album_or_collection || track.category?.name || 'Lawaih';

    this.lastTitle = track.title || 'Lawaih Audio';
    this.lastCreator = artist;
    this.lastCoverUrl = artwork;

    if (isCapacitorNative()) {
      try {
        await CapMediaSession.setMetadata({
          title: this.lastTitle,
          artist,
          album,
          artwork: [{ src: artwork, sizes: '512x512', type: 'image/png' }],
        });
      } catch {
        // Fallback silently
      }
      try {
        await LawaihMediaBridge.updateState({
          title: this.lastTitle,
          creator: this.lastCreator,
          coverUrl: this.lastCoverUrl,
          isPlaying: this.lastIsPlaying,
        });
      } catch {
        // Fallback silently
      }
      return;
    }

    if (isTauriDesktop()) {
      try {
        await invoke('update_media_metadata', {
          title: this.lastTitle,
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
    this.lastIsPlaying = isPlaying;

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
      try {
        await LawaihMediaBridge.updateState({
          title: this.lastTitle,
          creator: this.lastCreator,
          coverUrl: this.lastCoverUrl,
          isPlaying,
        });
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
