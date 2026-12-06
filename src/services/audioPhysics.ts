import { Platform } from 'react-native';
import { Track } from '../types/catalog';
import { prefetchSyncedLyrics } from './lyricsService';
import { adaptiveStreamService } from './adaptiveStreamService';

export const TARGET_LUFS = -14.0;
export const LIMITER_THRESHOLD_DB = -1.0;

/**
 * Computes linear gain compensation to normalize any track to -14 LUFS
 * (clamped to [-10 dB, +8 dB] so quiet recitations never distort).
 */
export function computeLufsGainLinear(trackLufs?: number | null, targetLufs = TARGET_LUFS): number {
  const measured = Number.isFinite(Number(trackLufs)) ? Number(trackLufs) : TARGET_LUFS;
  const deltaDb = Math.max(-10, Math.min(8, targetLufs - measured));
  return Number(Math.pow(10, deltaDb / 20).toFixed(4));
}

/**
 * Strictly disables crossfade on sequential Quran Surahs & live radio streams
 * to preserve respectful recitation pauses.
 */
export function shouldAllowCrossfade(current: Track | null | undefined, next: Track | null | undefined): boolean {
  if (!current || !next) return false;
  if (current.is_live_stream || next.is_live_stream) return false;
  const cSlug = (current.category?.slug || '').toLowerCase();
  const nSlug = (next.category?.slug || '').toLowerCase();
  if (cSlug === 'quran' || nSlug === 'quran') return false;
  return true;
}

class AudioPhysicsEngine {
  private audioCtx: AudioContext | null = null;
  private connectedEl: WeakSet<HTMLAudioElement> = new WeakSet();
  private gainNode: GainNode | null = null;
  private limiterNode: DynamicsCompressorNode | null = null;
  private prefetchedAudioPool = new Map<string, HTMLAudioElement>();
  private prefetchedOrder: string[] = [];
  private crossfadeEnabled = true;

  /**
   * Attaches ITU-R BS.1770 (-14 LUFS) gain compensation + -1 dB true-peak limiter
   * safely to a web HTMLAudioElement when CORS permits, or gracefully falls back
   * to scalar volume leveling so cross-origin streams never silence.
   */
  public applyLoudnessNormalization(
    audioEl: HTMLAudioElement | null,
    track: Track | null | undefined,
    userVolume = 1.0,
    isMuted = false
  ) {
    if (Platform.OS !== 'web' || !audioEl || !track) return;

    const trackLufs = (track as any)?.lufs ?? (track as any)?._recMeta?.lufs ?? TARGET_LUFS;
    const linearGain = computeLufsGainLinear(trackLufs, TARGET_LUFS);
    const effectiveScalar = isMuted ? 0 : Math.max(0, Math.min(1, userVolume));

    // Only route through Web Audio graph if element has anonymous crossOrigin
    // (connecting an opaque cross-origin stream to MediaElementSource silences it in browsers)
    if (audioEl.crossOrigin === 'anonymous' && typeof window !== 'undefined') {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          if (!this.audioCtx) {
            this.audioCtx = new AudioCtx();
          }
          if (this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
          }
          if (!this.connectedEl.has(audioEl)) {
            const source = this.audioCtx.createMediaElementSource(audioEl);
            this.gainNode = this.audioCtx.createGain();
            this.limiterNode = this.audioCtx.createDynamicsCompressor();
            // -1 dB True-Peak brickwall limiter
            this.limiterNode.threshold.value = LIMITER_THRESHOLD_DB;
            this.limiterNode.knee.value = 0;
            this.limiterNode.ratio.value = 20;
            this.limiterNode.attack.value = 0.002;
            this.limiterNode.release.value = 0.08;

            source.connect(this.gainNode);
            this.gainNode.connect(this.limiterNode);
            this.limiterNode.connect(this.audioCtx.destination);
            this.connectedEl.add(audioEl);
          }

          if (this.gainNode && this.audioCtx) {
            const targetGain = Math.min(2.2, linearGain * effectiveScalar);
            this.gainNode.gain.setTargetAtTime(targetGain, this.audioCtx.currentTime, 0.08);
            return;
          }
        }
      } catch {
        // Fallback to direct scalar attenuation below
      }
    }

    // Safe scalar attenuation fallback (never amplifies > 1.0, smoothly tames loud tracks)
    const damped = Math.max(0, Math.min(1, effectiveScalar * Math.min(1.0, linearGain)));
    audioEl.volume = damped;
    audioEl.muted = isMuted;
  }

  /**
   * Subtle 2.2s fade-in for non-Quran Naat/Ambient transitions (zero acoustic shock).
   */
  public applySmoothTransitionFadeIn(
    audioEl: HTMLAudioElement | null,
    prevTrack: Track | null | undefined,
    nextTrack: Track | null | undefined,
    targetVolume = 1.0,
    isMuted = false
  ) {
    if (
      Platform.OS !== 'web' ||
      !audioEl ||
      isMuted ||
      !this.crossfadeEnabled ||
      !shouldAllowCrossfade(prevTrack, nextTrack)
    ) {
      return;
    }

    const startVol = Math.min(targetVolume, 0.15);
    audioEl.volume = startVol;
    const steps = 10;
    const stepMs = 160;
    let current = 0;
    const timer = setInterval(() => {
      current += 1;
      const ratio = Math.min(1, current / steps);
      // Equal-power sin curve
      const eased = Math.sin(ratio * (Math.PI / 2));
      try {
        audioEl.volume = Math.max(0, Math.min(1, startVol + (targetVolume - startVol) * eased));
      } catch {
        clearInterval(timer);
      }
      if (current >= steps) clearInterval(timer);
    }, stepMs);
  }

  /**
   * Multi-Track Speculative Prefetching:
   * While Track A plays, pre-buffers opening chunks & synced Mushaf/lyrics
   * of Track B AND Track C so Next/Autoplay starts in < 50ms with zero spinner.
   */
  public speculativePrefetchUpcoming(queue: Track[], currentIndex: number) {
    if (!Array.isArray(queue) || queue.length === 0) return;

    const upcoming = [queue[currentIndex + 1], queue[currentIndex + 2]].filter(
      (t): t is Track => Boolean(t && !t.is_live_stream)
    );
    if (upcoming.length === 0) return;

    for (const track of upcoming) {
      // 1. Pre-warm synced word-by-word Mushaf / verified r2_whisper lyrics cache
      try {
        prefetchSyncedLyrics(track);
      } catch {
        // ignore
      }

      // 2. Speculatively pre-buffer opening audio chunks on web (network-aware adaptive tier)
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const conn = (navigator as any)?.connection;
        if (conn?.saveData) continue;

        if (this.prefetchedAudioPool.has(track.id)) continue;
        const prefetchTier = adaptiveStreamService.getPrefetchTier();
        const url =
          adaptiveStreamService.resolveTrackStreamUrl(track, prefetchTier) ||
          track.audio_64k_url ||
          track.audio_320k_url;
        if (!url || !(/^(https?:\/\/|\/api\/)/i.test(url))) continue;

        try {
          const warmAudio = new window.Audio();
          warmAudio.preload = 'auto';
          warmAudio.src = url;
          warmAudio.load();
          this.prefetchedAudioPool.set(track.id, warmAudio);
          this.prefetchedOrder.push(track.id);

          // Cap warm pool at 4 tracks to keep memory footprint tiny
          while (this.prefetchedOrder.length > 4) {
            const oldestId = this.prefetchedOrder.shift();
            if (oldestId) {
              const oldEl = this.prefetchedAudioPool.get(oldestId);
              if (oldEl) {
                oldEl.src = '';
                this.prefetchedAudioPool.delete(oldestId);
              }
            }
          }
        } catch {
          // ignore
        }
      }
    }
  }
}

export const audioPhysics = new AudioPhysicsEngine();
