/**
 * Taffarus Tadabbur — Sample-Accurate Scoped Word Audio Player
 *
 * Eliminates the 4 classic Quran word-audio bleed bugs:
 *  1. Never relies on `audio.ontimeupdate` (200–500ms lag).
 *  2. Primary engine: Web Audio API (`AudioContext.decodeAudioData`) + LRU AudioBuffer cache (max 10 Ayahs)
 *     + hardware-timed `AudioBufferSourceNode.start(now, startSec, durationSec)` with smooth 10ms fade-in
 *     and 25ms fade-out ending exact at `durationSec`.
 *  3. Fallback engine (if CORS or decodeAudioData fails): waits strictly for `seeked` before calling
 *     `audio.play()`, tracks elapsed playback inside `requestAnimationFrame` (~16ms), AND arms a
 *     hard `setTimeout` failsafe at `clipDurationMs` to pause strictly before the next word starts.
 *  4. Completely isolated from continuous Tilawah `onended` / auto-advance handlers, with instant
 *     cancellation on new word tap, clear selection, or Stop.
 */

import type { WordTimingWindow } from './mushafPagination';

export type ScopedPlaybackEngine = 'webaudio' | 'htmlaudio_fallback';

export interface ScopedSlicePlaybackParams {
  /** Stable cache key, e.g. `${reciterId}:${ayahKey}` */
  cacheKey: string;
  /** CORS-enabled Ayah MP3 URL (e.g. `https://verses.quran.com/Alafasy/mp3/001002.mp3`) */
  audioUrl: string;
  /** Exact clamped start time in ms */
  clipStartMs: number;
  /** Exact clamped stop time in ms, or null to play naturally to the end of the Ayah */
  clipEndMs: number | null;
  /** Precomputed clamped duration in ms (used for Web Audio duration + fallback timeout) */
  clipDurationMs: number | null;
  /** Optional fallback URL if primary audioUrl fails */
  fallbackAudioUrl?: string;
  /** Word timing windows for active-word karaoke highlighting inside the selected range */
  windows: ReadonlyArray<WordTimingWindow>;
  /** Inclusive 0-based start word index in this Ayah */
  startWordIndex: number;
  /** Inclusive 0-based end word index in this Ayah */
  endWordIndex: number;
  /** Fires whenever the active spoken word index changes inside the slice */
  onWordChange?: (wordIndex: number) => void;
  /** Fires once when playback begins, reporting which engine was used and exact effective bounds */
  onPlaybackStart?: (info: {
    engine: ScopedPlaybackEngine;
    effectiveStartMs: number;
    effectiveEndMs: number | null;
    effectiveDurationMs: number;
  }) => void;
  /** Fires when the bounded slice completes naturally */
  onEnded: () => void;
  /** Fires on unrecoverable playback failure */
  onError?: (err: unknown) => void;
}

const MAX_CACHED_AYAHS = 10;
const FADE_IN_SEC = 0.01; // 10ms linear fade-in
const MAX_FADE_OUT_SEC = 0.025; // 25ms linear fade-out
const MIN_CLIP_SEC = 0.025; // 25ms safety floor so short Idgham words never overshoot clipEndMs

export class ScopedWordAudioPlayer {
  private audioCtx: AudioContext | null = null;
  private bufferCache = new Map<string, AudioBuffer>();
  private pendingDecodes = new Map<string, Promise<AudioBuffer>>();

  // Active playback resources (strictly isolated from continuous recitation)
  private runId = 0;
  private activeSource: AudioBufferSourceNode | null = null;
  private activeGain: GainNode | null = null;
  private activeFallbackAudio: HTMLAudioElement | null = null;
  private activeRafId: number | null = null;
  private activeFailsafeTimer: ReturnType<typeof setTimeout> | null = null;
  private activeFetchController: AbortController | null = null;

  private getAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const Ctor =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    if (!this.audioCtx || this.audioCtx.state === 'closed') {
      this.audioCtx = new Ctor();
    }
    return this.audioCtx;
  }

  /**
   * LRU get/set helper keeping at most `MAX_CACHED_AYAHS` (10) decoded PCM AudioBuffers in memory.
   */
  private getCachedBuffer(cacheKey: string): AudioBuffer | null {
    const existing = this.bufferCache.get(cacheKey);
    if (!existing) return null;
    // Refresh recency (move to tail of Map iteration order)
    this.bufferCache.delete(cacheKey);
    this.bufferCache.set(cacheKey, existing);
    return existing;
  }

  private putCachedBuffer(cacheKey: string, buffer: AudioBuffer): void {
    if (this.bufferCache.has(cacheKey)) {
      this.bufferCache.delete(cacheKey);
    }
    this.bufferCache.set(cacheKey, buffer);
    while (this.bufferCache.size > MAX_CACHED_AYAHS) {
      const oldestKey = this.bufferCache.keys().next().value;
      if (oldestKey !== undefined) {
        this.bufferCache.delete(oldestKey);
      } else {
        break;
      }
    }
  }

  public getCachedAyahCount(): number {
    return this.bufferCache.size;
  }

  /**
   * Fetches and decodes an Ayah MP3 into a sample-accurate PCM `AudioBuffer`,
   * cached in the 10-Ayah LRU Map.
   */
  public async loadAudioBuffer(
    cacheKey: string,
    audioUrl: string,
    signal?: AbortSignal
  ): Promise<AudioBuffer> {
    const hit = this.getCachedBuffer(cacheKey);
    if (hit) return hit;

    const existingPromise = this.pendingDecodes.get(cacheKey);
    if (existingPromise) return existingPromise;

    const ctx = this.getAudioContext();
    if (!ctx) {
      throw new Error('Web Audio API unavailable in this environment');
    }

    const decodePromise = (async () => {
      const res = await fetch(audioUrl, { mode: 'cors', signal });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} fetching Ayah audio`);
      }
      const arrayBuf = await res.arrayBuffer();
      // decodeAudioData detaches the buffer, so pass directly
      const decoded = await ctx.decodeAudioData(arrayBuf);
      this.putCachedBuffer(cacheKey, decoded);
      return decoded;
    })();

    this.pendingDecodes.set(cacheKey, decodePromise);
    try {
      return await decodePromise;
    } finally {
      this.pendingDecodes.delete(cacheKey);
    }
  }

  /**
   * Cancels any active Web Audio source, rAF loop, setTimeout failsafe, pending fetch,
   * or fallback HTMLAudioElement immediately.
   */
  public stop(): void {
    this.runId += 1;

    if (this.activeFetchController) {
      try {
        this.activeFetchController.abort();
      } catch {
        // ignore
      }
      this.activeFetchController = null;
    }

    if (this.activeRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
      cancelAnimationFrame(this.activeRafId);
      this.activeRafId = null;
    }

    if (this.activeFailsafeTimer !== null) {
      clearTimeout(this.activeFailsafeTimer);
      this.activeFailsafeTimer = null;
    }

    if (this.activeSource) {
      try {
        this.activeSource.onended = null;
        this.activeSource.stop();
      } catch {
        // already stopped
      }
      try {
        this.activeSource.disconnect();
      } catch {
        // ignore
      }
      this.activeSource = null;
    }

    if (this.activeGain) {
      try {
        this.activeGain.disconnect();
      } catch {
        // ignore
      }
      this.activeGain = null;
    }

    if (this.activeFallbackAudio) {
      try {
        this.activeFallbackAudio.onended = null;
        this.activeFallbackAudio.onerror = null;
        this.activeFallbackAudio.onseeked = null;
        this.activeFallbackAudio.pause();
        this.activeFallbackAudio.removeAttribute('src');
      } catch {
        // ignore
      }
      this.activeFallbackAudio = null;
    }
  }

  /**
   * Plays an exact bounded word/phrase/Ayah slice using sample-accurate Web Audio API
   * (`AudioBufferSourceNode` + `GainNode` fades), with automatic fallback to `seeked`-gated
   * rAF + `setTimeout` failsafe HTMLAudioElement if Web Audio decode/CORS fails.
   */
  public async playBoundedSlice(params: ScopedSlicePlaybackParams): Promise<void> {
    // Always cancel any prior scoped clip before starting a new one
    this.stop();
    const myRunId = this.runId;
    const abortCtrl = new AbortController();
    this.activeFetchController = abortCtrl;

    // Emit initial word highlight immediately
    params.onWordChange?.(params.startWordIndex);

    // Primary path: Web Audio API sample-accurate PCM slicing
    const ctx = this.getAudioContext();
    if (ctx) {
      try {
        if (ctx.state === 'suspended') {
          await ctx.resume();
        }
        if (myRunId !== this.runId) return;

        let buffer: AudioBuffer;
        try {
          buffer = await this.loadAudioBuffer(params.cacheKey, params.audioUrl, abortCtrl.signal);
        } catch (primaryErr) {
          if (myRunId !== this.runId) return;
          if (params.fallbackAudioUrl && params.fallbackAudioUrl !== params.audioUrl) {
            buffer = await this.loadAudioBuffer(
              `${params.cacheKey}:fb`,
              params.fallbackAudioUrl,
              abortCtrl.signal
            );
          } else {
            throw primaryErr;
          }
        }

        if (myRunId !== this.runId) return;
        this.activeFetchController = null;

        this.startWebAudioSlice(ctx, buffer, params, myRunId);
        return;
      } catch (webAudioErr) {
        if (myRunId !== this.runId) return;
        // Fall through to seeked-gated HTMLAudio fallback
        console.warn('[ScopedWordAudioPlayer] Web Audio decode failed, using seeked rAF fallback:', webAudioErr);
      }
    }

    if (myRunId !== this.runId) return;
    this.activeFetchController = null;
    this.startHtmlAudioFallback(params, myRunId);
  }

  private startWebAudioSlice(
    ctx: AudioContext,
    buffer: AudioBuffer,
    params: ScopedSlicePlaybackParams,
    myRunId: number
  ): void {
    const bufferDurationSec = Math.max(0.05, buffer.duration);
    const startSec = Math.max(0, Math.min(params.clipStartMs / 1000, bufferDurationSec - 0.02));
    const remainingSec = Math.max(0.02, bufferDurationSec - startSec);

    const requestedDurationSec =
      params.clipEndMs !== null
        ? Math.max(MIN_CLIP_SEC, (params.clipEndMs - params.clipStartMs) / 1000)
        : remainingSec;

    const durationSec = Math.min(requestedDurationSec, remainingSec);
    const effectiveEndMs =
      params.clipEndMs !== null
        ? Math.round((startSec + durationSec) * 1000)
        : Math.round(bufferDurationSec * 1000);

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    const gain = ctx.createGain();
    const now = ctx.currentTime;
    const fadeIn = Math.min(FADE_IN_SEC, durationSec * 0.2);
    const fadeOut = Math.min(MAX_FADE_OUT_SEC, durationSec * 0.2);

    // Smooth 10ms fade-in and 25ms fade-out ending exact at durationSec (zero clicks, zero bleed)
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(1.0, now + fadeIn);
    gain.gain.setValueAtTime(1.0, Math.max(now + fadeIn, now + durationSec - fadeOut));
    gain.gain.linearRampToValueAtTime(0.001, now + durationSec);

    source.connect(gain);
    gain.connect(ctx.destination);

    this.activeSource = source;
    this.activeGain = gain;

    let completed = false;
    const finishOnce = () => {
      if (completed || myRunId !== this.runId) return;
      completed = true;
      if (this.activeRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(this.activeRafId);
        this.activeRafId = null;
      }
      if (this.activeFailsafeTimer !== null) {
        clearTimeout(this.activeFailsafeTimer);
        this.activeFailsafeTimer = null;
      }
      this.activeSource = null;
      this.activeGain = null;
      params.onEnded();
    };

    source.onended = finishOnce;

    // Hardware-timed exact start & duration on the audio thread
    source.start(now, startSec, durationSec);

    params.onPlaybackStart?.({
      engine: 'webaudio',
      effectiveStartMs: Math.round(startSec * 1000),
      effectiveEndMs,
      effectiveDurationMs: Math.round(durationSec * 1000),
    });

    // Hard failsafe in case a headless/suspended AudioContext fails to fire onended
    this.activeFailsafeTimer = setTimeout(() => {
      if (myRunId !== this.runId || completed) return;
      try {
        source.stop();
      } catch {
        // already ended
      }
      finishOnce();
    }, Math.ceil(durationSec * 1000) + 80);

    // Track active spoken word within the selected slice via rAF
    let lastWordIdx = params.startWordIndex;
    const tick = () => {
      if (myRunId !== this.runId || completed) return;
      const elapsedSec = Math.max(0, ctx.currentTime - now);
      const currentMs = (startSec + elapsedSec) * 1000;
      const activeIdx = this.resolveActiveWordIndex(
        params.windows,
        currentMs,
        params.startWordIndex,
        params.endWordIndex
      );
      if (activeIdx !== lastWordIdx) {
        lastWordIdx = activeIdx;
        params.onWordChange?.(activeIdx);
      }
      if (elapsedSec < durationSec) {
        this.activeRafId = requestAnimationFrame(tick);
      }
    };
    if (typeof requestAnimationFrame !== 'undefined') {
      this.activeRafId = requestAnimationFrame(tick);
    }
  }

  /**
   * Fallback when Web Audio decode/CORS is unavailable:
   *  - Sets `audio.currentTime = clipStartMs / 1000`
   *  - Waits for `seeked` BEFORE calling `audio.play()` (eliminates VBR MP3 seek drift!)
   *  - Monitors `audio.currentTime * 1000` inside `requestAnimationFrame` (~16ms)
   *  - Arms a `setTimeout` failsafe at `clipDurationMs`
   *  - Calls `audio.pause()` immediately when `currentMs >= clipEndMs - 10`
   */
  private startHtmlAudioFallback(
    params: ScopedSlicePlaybackParams,
    myRunId: number
  ): void {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.src = params.audioUrl;
    this.activeFallbackAudio = audio;

    let completed = false;
    const finishOnce = () => {
      if (completed || myRunId !== this.runId) return;
      completed = true;
      if (this.activeRafId !== null && typeof cancelAnimationFrame !== 'undefined') {
        cancelAnimationFrame(this.activeRafId);
        this.activeRafId = null;
      }
      if (this.activeFailsafeTimer !== null) {
        clearTimeout(this.activeFailsafeTimer);
        this.activeFailsafeTimer = null;
      }
      try {
        audio.pause();
      } catch {
        // ignore
      }
      if (this.activeFallbackAudio === audio) {
        this.activeFallbackAudio = null;
      }
      params.onEnded();
    };

    const startAfterSeek = () => {
      if (myRunId !== this.runId || completed) return;

      const durationMs =
        params.clipDurationMs ??
        (params.clipEndMs !== null ? Math.max(80, params.clipEndMs - params.clipStartMs) : 0);

      audio
        .play()
        .then(() => {
          if (myRunId !== this.runId || completed) {
            audio.pause();
            return;
          }

          params.onPlaybackStart?.({
            engine: 'htmlaudio_fallback',
            effectiveStartMs: params.clipStartMs,
            effectiveEndMs: params.clipEndMs,
            effectiveDurationMs: durationMs,
          });

          // Hard setTimeout failsafe at exact clipDurationMs for bounded clips
          if (params.clipEndMs !== null && durationMs > 0) {
            this.activeFailsafeTimer = setTimeout(() => {
              if (myRunId !== this.runId || completed) return;
              audio.pause();
              finishOnce();
            }, durationMs);
          }

          // ~16ms rAF monitor (never 300ms timeupdate!)
          let lastWordIdx = params.startWordIndex;
          const poll = () => {
            if (myRunId !== this.runId || completed) return;
            const currentMs = audio.currentTime * 1000;
            if (params.clipEndMs !== null && currentMs >= params.clipEndMs - 10) {
              audio.pause();
              finishOnce();
              return;
            }
            const activeIdx = this.resolveActiveWordIndex(
              params.windows,
              currentMs,
              params.startWordIndex,
              params.endWordIndex
            );
            if (activeIdx !== lastWordIdx) {
              lastWordIdx = activeIdx;
              params.onWordChange?.(activeIdx);
            }
            if (!audio.paused && !audio.ended) {
              this.activeRafId = requestAnimationFrame(poll);
            }
          };
          if (typeof requestAnimationFrame !== 'undefined') {
            this.activeRafId = requestAnimationFrame(poll);
          }
        })
        .catch((err) => {
          if (myRunId !== this.runId || completed) return;
          params.onError?.(err);
          finishOnce();
        });
    };

    audio.onended = finishOnce;
    audio.onerror = () => {
      if (myRunId !== this.runId || completed) return;
      params.onError?.(new Error('Fallback HTMLAudio playback error'));
      finishOnce();
    };

    const seekAndPlay = () => {
      if (myRunId !== this.runId || completed) return;
      const targetSec = Math.max(0, params.clipStartMs / 1000);
      if (targetSec <= 0.005) {
        startAfterSeek();
        return;
      }

      let seekHandled = false;
      const onSeekReady = () => {
        if (seekHandled || myRunId !== this.runId || completed) return;
        seekHandled = true;
        audio.onseeked = null;
        startAfterSeek();
      };

      audio.onseeked = onSeekReady;
      try {
        audio.currentTime = targetSec;
      } catch {
        onSeekReady();
        return;
      }
      // Safety net if browser doesn't emit `seeked` when already at targetSec
      setTimeout(onSeekReady, 220);
    };

    if (audio.readyState >= 1) {
      seekAndPlay();
    } else {
      audio.addEventListener('loadedmetadata', seekAndPlay, { once: true });
      audio.load();
    }
  }

  private resolveActiveWordIndex(
    windows: ReadonlyArray<WordTimingWindow>,
    currentMs: number,
    startWordIndex: number,
    endWordIndex: number
  ): number {
    for (let i = startWordIndex; i <= endWordIndex; i += 1) {
      const w = windows[i];
      if (!w) continue;
      if (currentMs >= w.startMs && currentMs <= w.endMs) {
        return i;
      }
    }
    return startWordIndex;
  }

  public dispose(): void {
    this.stop();
    this.bufferCache.clear();
    this.pendingDecodes.clear();
    if (this.audioCtx && this.audioCtx.state !== 'closed') {
      void this.audioCtx.close().catch(() => {});
    }
    this.audioCtx = null;
  }
}
