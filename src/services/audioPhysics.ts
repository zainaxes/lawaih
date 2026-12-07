import { Platform } from 'react-native';
import { Track } from '../types/catalog';
import { prefetchSyncedLyrics } from './lyricsService';
import { adaptiveStreamService } from './adaptiveStreamService';

export const TARGET_LUFS = -14.0;
export const LIMITER_THRESHOLD_DB = -1.0;
export const GAIN_CLAMP_MIN_DB = -12.0;
export const GAIN_CLAMP_MAX_DB = 9.0;

/**
 * Computes linear gain compensation to normalize any track to -14 LUFS
 * (clamped to [-12 dB, +9 dB] so quiet recitations never distort).
 */
export function computeLufsGainLinear(trackLufs?: number | null, targetLufs = TARGET_LUFS): number {
  const measured = Number.isFinite(Number(trackLufs)) ? Number(trackLufs) : TARGET_LUFS;
  const deltaDb = Math.max(GAIN_CLAMP_MIN_DB, Math.min(GAIN_CLAMP_MAX_DB, targetLufs - measured));
  return Number(Math.pow(10, deltaDb / 20).toFixed(4));
}

/**
 * Resolves broadcast loudness gain linear multiplier from `track.audio_dna?.gain_db`
 * (clamped [-12, +9] dB) first, falling back to measured `track.lufs` relative to -14 LUFS.
 */
export function computeTrackGainLinear(track?: Track | null, targetLufs = TARGET_LUFS): number {
  if (!track) return 1.0;
  const dnaGainDb = (track as any)?.audio_dna?.gain_db ?? (track as any)?.gain_db;
  if (dnaGainDb !== null && dnaGainDb !== undefined && Number.isFinite(Number(dnaGainDb))) {
    const clampedDb = Math.max(GAIN_CLAMP_MIN_DB, Math.min(GAIN_CLAMP_MAX_DB, Number(dnaGainDb)));
    return Number(Math.pow(10, clampedDb / 20).toFixed(4));
  }
  const trackLufs = (track as any)?.lufs ?? (track as any)?._recMeta?.lufs;
  return computeLufsGainLinear(trackLufs, targetLufs);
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
  if (cSlug === 'quran' || cSlug === 'quran_tilawat' || nSlug === 'quran' || nSlug === 'quran_tilawat') {
    return false;
  }
  return true;
}

class AudioPhysicsEngine {
  private audioCtx: AudioContext | null = null;
  private connectedEl: WeakSet<HTMLAudioElement> = new WeakSet();
  private gainNodes: WeakMap<HTMLAudioElement, GainNode> = new WeakMap();
  private prefetchedAudioPool = new Map<string, HTMLAudioElement>();
  private prefetchedOrder: string[] = [];
  private crossfadeEnabled = true;

  public isConnectedToWebAudio(audioEl: HTMLAudioElement | null): boolean {
    if (!audioEl) return false;
    return this.connectedEl.has(audioEl);
  }

  /**
   * Attaches ITU-R BS.1770 (-14 LUFS) gain compensation (`track.audio_dna.gain_db` clamped
   * [-12, +9] dB or `track.lufs`) + soft `DynamicsCompressorNode` limiter safely to a web
   * HTMLAudioElement when CORS permits, or gracefully falls back to scalar volume leveling
   * so cross-origin streams or mobile background audio never silence.
   */
  public applyLoudnessNormalization(
    audioEl: HTMLAudioElement | null,
    track: Track | null | undefined,
    userVolume = 1.0,
    isMuted = false
  ) {
    if (Platform.OS !== 'web' || !audioEl || !track) return;

    const linearGain = computeTrackGainLinear(track, TARGET_LUFS);
    const effectiveScalar = isMuted ? 0 : Math.max(0, Math.min(1, userVolume));

    // Only route through Web Audio graph if element has anonymous crossOrigin
    // (connecting an opaque cross-origin stream to MediaElementSource silences it in browsers)
    const isHiddenMobileBg =
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden' &&
      typeof navigator !== 'undefined' &&
      /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || '');

    if (audioEl.crossOrigin === 'anonymous' && typeof window !== 'undefined' && !isHiddenMobileBg) {
      try {
        const AudioCtx = window.AudioContext || (window as any).webkitAudioContext;
        if (AudioCtx) {
          if (!this.audioCtx) {
            this.audioCtx = new AudioCtx();
          }
          if (this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
          }
          let gainNode = this.gainNodes.get(audioEl);
          if (!this.connectedEl.has(audioEl)) {
            const source = this.audioCtx.createMediaElementSource(audioEl);
            gainNode = this.audioCtx.createGain();
            const limiterNode = this.audioCtx.createDynamicsCompressor();
            // -1 dB soft broadcast limiter preventing clipping when boosting quiet lectures
            limiterNode.threshold.value = LIMITER_THRESHOLD_DB;
            limiterNode.knee.value = 6;
            limiterNode.ratio.value = 12;
            limiterNode.attack.value = 0.003;
            limiterNode.release.value = 0.1;

            source.connect(gainNode);
            gainNode.connect(limiterNode);
            limiterNode.connect(this.audioCtx.destination);
            this.connectedEl.add(audioEl);
            this.gainNodes.set(audioEl, gainNode);
          }

          if (gainNode && this.audioCtx) {
            const targetGain = Math.min(2.82, linearGain * effectiveScalar);
            gainNode.gain.setTargetAtTime(targetGain, this.audioCtx.currentTime, 0.06);
            audioEl.volume = 1.0;
            audioEl.muted = isMuted;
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
   * Subtle 1.6s fade-in for non-Quran Naat/Ambient transitions (zero acoustic shock).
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
      this.connectedEl.has(audioEl) ||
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
   * Returns and detaches a pre-warmed audio element if one has buffered data for `trackId`,
   * allowing near-zero-latency gapless transitions between queued tracks.
   */
  public consumePrefetchedAudio(trackId: string): HTMLAudioElement | null {
    const el = this.prefetchedAudioPool.get(trackId) || null;
    if (!el) return null;
    this.prefetchedAudioPool.delete(trackId);
    this.prefetchedOrder = this.prefetchedOrder.filter((id) => id !== trackId);
    return el;
  }

  public getPrefetchedUrl(trackId: string): string | null {
    const el = this.prefetchedAudioPool.get(trackId);
    return el?.src || null;
  }

  /**
   * Multi-Track Speculative Prefetching:
   * While Track A plays (or within <= 12s of end), pre-buffers opening chunks & synced
   * Mushaf/lyrics of Track B AND Track C so Next/Autoplay transitions seamlessly.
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
          if (url.startsWith('/api/')) {
            warmAudio.crossOrigin = 'anonymous';
          }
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
