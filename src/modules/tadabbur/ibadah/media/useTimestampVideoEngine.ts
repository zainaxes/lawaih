/**
 * Taffarus Tadabbur — Single-Video Timestamp-Pinned Stepper Media Engine (Cloudflare R2 Native)
 *
 * Drives a single native HTML5 `<video preload="metadata" playsInline>` element
 * (with an explicit `NativeVideoAdapter` boundary for Expo Native `expo-video`)
 * streaming fast-start MP4 assets directly from Cloudflare R2 (`R2_PUBLIC_BASE_URL`).
 *
 * Zero YouTube IFrame API dependencies, zero third-party cookies, frame-accurate
 * HTTP Range seeking, and precision `requestAnimationFrame` + `timeupdate` clip
 * boundary guarding (`currentTime >= clip.endSec - 0.04`).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GuideStep,
  GuideVariantKey,
  GuideVideoConfig,
} from '../types/ibadah.types';

export type VideoEngineState =
  | 'COLLAPSED'
  | 'LOADING_MEDIA'
  | 'PLAYING_CLIP'
  | 'PAUSED_MID_CLIP'
  | 'PAUSED_AT_CLIP_END'
  | 'PLAYING_FULL'
  | 'OFFLINE_UNAVAILABLE'
  | 'ERROR_FALLBACK';

export type VideoLanguageSelection = 'ur' | 'en';

export const DEFAULT_R2_PUBLIC_BASE_URL =
  'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev';

export const CLIP_END_EPSILON_SEC = 0.04;
export const FULL_PLAYBACK_POLL_MS = 250;

const SAFE_R2_MEDIA_KEY_RE = /^videos\/[a-z0-9/_-]+\.(?:mp4|webm|jpg|jpeg|webp|png)$/i;

export function isValidR2MediaKey(r2Key: string | undefined): r2Key is string {
  if (!r2Key) return false;
  const trimmed = r2Key.trim();
  if (!trimmed || trimmed.includes('..') || trimmed.startsWith('/')) return false;
  return SAFE_R2_MEDIA_KEY_RE.test(trimmed);
}

export function getConfiguredR2BaseUrl(override?: string): string {
  if (override && override.trim()) {
    return override.trim().replace(/\/+$/, '');
  }
  const viteBase = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env
    ?.VITE_R2_PUBLIC_BASE_URL;
  if (viteBase && viteBase.trim()) {
    return viteBase.trim().replace(/\/+$/, '');
  }
  if (typeof process !== 'undefined' && process.env?.R2_PUBLIC_BASE_URL) {
    return process.env.R2_PUBLIC_BASE_URL.trim().replace(/\/+$/, '');
  }
  return DEFAULT_R2_PUBLIC_BASE_URL;
}

export function resolveR2VideoUrl(r2Key: string, r2BaseUrl?: string): string {
  const trimmed = r2Key.trim().replace(/^\/+/, '');
  if (!isValidR2MediaKey(trimmed)) {
    return '';
  }
  return `${getConfiguredR2BaseUrl(r2BaseUrl)}/${trimmed}`;
}

export function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.round(Number.isFinite(totalSeconds) ? totalSeconds : 0));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatClipDuration(startSec: number, endSec: number): string {
  return formatSeconds(Math.max(1, endSec - startSec));
}

export function computeClipProgressPct(
  currentSec: number,
  startSec: number,
  endSec: number
): number {
  const span = endSec - startSec;
  if (!Number.isFinite(span) || span <= 0) return 0;
  const raw = ((currentSec - startSec) / span) * 100;
  return Math.max(0, Math.min(100, Math.round(raw)));
}

export function filterStepsForVariant(
  steps: readonly GuideStep[],
  variantKey: GuideVariantKey
): GuideStep[] {
  return steps.filter((step) => {
    if (!step.variantFilter || step.variantFilter.length === 0) {
      return true;
    }
    return step.variantFilter.includes(variantKey);
  });
}

export function findStepNoForTime(
  steps: readonly GuideStep[],
  currentSec: number
): number | null {
  if (!Number.isFinite(currentSec) || steps.length === 0) return null;
  for (const step of steps) {
    if (currentSec >= step.clip.startSec && currentSec < step.clip.endSec) {
      return step.stepNo;
    }
  }
  return null;
}

export function getPrimaryLanguageCode(video: GuideVideoConfig): VideoLanguageSelection {
  return video.lang === 'en' ? 'en' : 'ur';
}

export function resolveVideoForLanguage(
  video: GuideVideoConfig,
  selectedLang: VideoLanguageSelection,
  r2BaseUrl?: string
): {
  r2Key: string;
  posterR2Key?: string;
  videoUrl: string;
  posterUrl?: string;
  durationSec: number;
  lang: VideoLanguageSelection;
  channel: string;
  hasAltLanguage: boolean;
} {
  const primaryLang = getPrimaryLanguageCode(video);
  const alt = video.altLanguageVideo;
  if (alt && alt.lang === selectedLang) {
    const posterKey = alt.posterR2Key ?? video.posterR2Key;
    return {
      r2Key: alt.r2Key,
      posterR2Key: posterKey,
      videoUrl: resolveR2VideoUrl(alt.r2Key, r2BaseUrl),
      posterUrl: posterKey ? resolveR2VideoUrl(posterKey, r2BaseUrl) || undefined : undefined,
      durationSec: alt.durationSec,
      lang: alt.lang,
      channel: alt.channel,
      hasAltLanguage: true,
    };
  }
  return {
    r2Key: video.r2Key,
    posterR2Key: video.posterR2Key,
    videoUrl: resolveR2VideoUrl(video.r2Key, r2BaseUrl),
    posterUrl: video.posterR2Key
      ? resolveR2VideoUrl(video.posterR2Key, r2BaseUrl) || undefined
      : undefined,
    durationSec: video.durationSec,
    lang: primaryLang,
    channel: video.channel,
    hasAltLanguage: Boolean(alt),
  };
}

/**
 * Platform-safe video surface interface satisfied by both web `HTMLVideoElement`
 * and an Expo Native `expo-video` player adapter.
 */
export interface NativeVideoLike {
  src: string;
  currentTime: number;
  readonly paused: boolean;
  readonly readyState?: number;
  play(): Promise<void> | void;
  pause(): void;
  load?(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener(type: string, listener: () => void): void;
}

export interface VideoEngineSnapshot {
  state: VideoEngineState;
  activeStepNo: number | null;
  clipProgressPct: number;
  isOnline: boolean;
  activeLanguage: VideoLanguageSelection;
  activeR2Key: string;
  activeVideoUrl: string;
  activePosterUrl?: string;
  hasAltLanguage: boolean;
  errorMessage: string | null;
  currentTimeSec: number;
}

type PendingCommand =
  | { kind: 'clip'; step: GuideStep; resumeFromSec?: number }
  | { kind: 'full'; startSec?: number };

export interface TimestampVideoControllerOptions {
  video: GuideVideoConfig;
  steps: readonly GuideStep[];
  r2BaseUrl?: string;
  isOnline?: () => boolean;
  requestAnimationFrameImpl?: (cb: (time: number) => void) => number;
  cancelAnimationFrameImpl?: (id: number) => void;
  setIntervalImpl?: typeof setInterval;
  clearIntervalImpl?: typeof clearInterval;
  onSnapshot?: (snapshot: VideoEngineSnapshot) => void;
}

export class TimestampVideoController {
  private video: GuideVideoConfig;
  private steps: readonly GuideStep[];
  private readonly r2BaseUrl?: string;
  private readonly checkOnline: () => boolean;
  private readonly rafFn?: (cb: (time: number) => void) => number;
  private readonly cancelRafFn?: (id: number) => void;
  private readonly setIntervalFn: typeof setInterval;
  private readonly clearIntervalFn: typeof clearInterval;
  private readonly onSnapshot?: (snapshot: VideoEngineSnapshot) => void;

  private snapshot: VideoEngineSnapshot;
  private videoEl: NativeVideoLike | null = null;
  private loadedVideoUrl: string | null = null;
  private activeClipStep: GuideStep | null = null;
  private pendingCommand: PendingCommand | null = null;
  private rafId: number | null = null;
  private fallbackPollInterval: ReturnType<typeof setInterval> | null = null;
  private fullPollInterval: ReturnType<typeof setInterval> | null = null;
  private disposed = false;

  private readonly onTimeUpdate = (): void => {
    this.handleTimeTick();
  };

  private readonly onNativePause = (): void => {
    if (this.disposed) return;
    if (this.snapshot.state === 'PLAYING_CLIP' && this.activeClipStep) {
      const current = this.safeGetCurrentTime();
      if (current >= this.activeClipStep.clip.endSec - CLIP_END_EPSILON_SEC) {
        this.stopTrackers();
        this.emit({
          state: 'PAUSED_AT_CLIP_END',
          activeStepNo: this.activeClipStep.stepNo,
          clipProgressPct: 100,
          currentTimeSec: this.activeClipStep.clip.endSec,
        });
      } else {
        this.stopTrackers();
        this.emit({
          state: 'PAUSED_MID_CLIP',
          clipProgressPct: computeClipProgressPct(
            current,
            this.activeClipStep.clip.startSec,
            this.activeClipStep.clip.endSec
          ),
          currentTimeSec: current,
        });
      }
    } else if (this.snapshot.state === 'PLAYING_FULL') {
      this.stopTrackers();
      this.emit({
        state: 'PAUSED_MID_CLIP',
        currentTimeSec: this.safeGetCurrentTime(),
      });
    }
  };

  private readonly onNativePlay = (): void => {
    if (this.disposed) return;
    if (this.snapshot.state === 'PAUSED_MID_CLIP' && this.activeClipStep) {
      this.emit({ state: 'PLAYING_CLIP' });
      this.startClipBoundaryGuard(this.activeClipStep);
    }
  };

  private readonly onNativeEnded = (): void => {
    if (this.disposed) return;
    this.stopTrackers();
    if (this.snapshot.state === 'PLAYING_CLIP' || this.snapshot.state === 'PLAYING_FULL') {
      this.emit({
        state: 'PAUSED_AT_CLIP_END',
        clipProgressPct: 100,
      });
    }
  };

  private readonly onNativeError = (): void => {
    if (this.disposed) return;
    this.stopTrackers();
    this.pendingCommand = null;
    this.emit({
      state: 'ERROR_FALLBACK',
      errorMessage: 'Unable to stream demonstration video from R2.',
    });
  };

  constructor(options: TimestampVideoControllerOptions) {
    this.video = options.video;
    this.steps = options.steps;
    this.r2BaseUrl = options.r2BaseUrl;
    this.checkOnline =
      options.isOnline ??
      (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    this.rafFn =
      options.requestAnimationFrameImpl ??
      (typeof globalThis.requestAnimationFrame === 'function'
        ? globalThis.requestAnimationFrame.bind(globalThis)
        : undefined);
    this.cancelRafFn =
      options.cancelAnimationFrameImpl ??
      (typeof globalThis.cancelAnimationFrame === 'function'
        ? globalThis.cancelAnimationFrame.bind(globalThis)
        : undefined);
    this.setIntervalFn = options.setIntervalImpl ?? globalThis.setInterval.bind(globalThis);
    this.clearIntervalFn =
      options.clearIntervalImpl ?? globalThis.clearInterval.bind(globalThis);
    this.onSnapshot = options.onSnapshot;

    const initialLang = getPrimaryLanguageCode(options.video);
    const resolved = resolveVideoForLanguage(options.video, initialLang, this.r2BaseUrl);

    this.snapshot = {
      state: 'COLLAPSED',
      activeStepNo: null,
      clipProgressPct: 0,
      isOnline: this.checkOnline(),
      activeLanguage: resolved.lang,
      activeR2Key: resolved.r2Key,
      activeVideoUrl: resolved.videoUrl,
      activePosterUrl: resolved.posterUrl,
      hasAltLanguage: resolved.hasAltLanguage,
      errorMessage: null,
      currentTimeSec: 0,
    };
  }

  getSnapshot(): VideoEngineSnapshot {
    return this.snapshot;
  }

  private emit(partial: Partial<VideoEngineSnapshot>): void {
    if (this.disposed) return;
    this.snapshot = { ...this.snapshot, ...partial };
    this.onSnapshot?.(this.snapshot);
  }

  private stopTrackers(): void {
    if (this.rafId !== null && this.cancelRafFn) {
      this.cancelRafFn(this.rafId);
      this.rafId = null;
    }
    if (this.fallbackPollInterval !== null) {
      this.clearIntervalFn(this.fallbackPollInterval);
      this.fallbackPollInterval = null;
    }
    if (this.fullPollInterval !== null) {
      this.clearIntervalFn(this.fullPollInterval);
      this.fullPollInterval = null;
    }
  }

  private detachListeners(el: NativeVideoLike): void {
    el.removeEventListener('timeupdate', this.onTimeUpdate);
    el.removeEventListener('pause', this.onNativePause);
    el.removeEventListener('play', this.onNativePlay);
    el.removeEventListener('ended', this.onNativeEnded);
    el.removeEventListener('error', this.onNativeError);
  }

  private attachListeners(el: NativeVideoLike): void {
    el.addEventListener('timeupdate', this.onTimeUpdate);
    el.addEventListener('pause', this.onNativePause);
    el.addEventListener('play', this.onNativePlay);
    el.addEventListener('ended', this.onNativeEnded);
    el.addEventListener('error', this.onNativeError);
  }

  attachVideoElement(el: NativeVideoLike | null): void {
    if (this.videoEl === el) return;
    if (this.videoEl) {
      this.detachListeners(this.videoEl);
    }
    this.videoEl = el;
    this.loadedVideoUrl = el?.src || null;
    if (!el) {
      this.stopTrackers();
      return;
    }
    this.attachListeners(el);
    if (this.pendingCommand) {
      this.executePendingCommand();
    }
  }

  updateSource(video: GuideVideoConfig, steps: readonly GuideStep[]): void {
    const videoChanged =
      video.r2Key !== this.video.r2Key ||
      video.altLanguageVideo?.r2Key !== this.video.altLanguageVideo?.r2Key;

    this.video = video;
    this.steps = steps;

    if (videoChanged) {
      this.stopTrackers();
      if (this.videoEl) {
        try {
          this.videoEl.pause();
        } catch {
          // ignore
        }
      }
      this.loadedVideoUrl = null;
      this.activeClipStep = null;
      this.pendingCommand = null;
      const nextLang = getPrimaryLanguageCode(video);
      const resolved = resolveVideoForLanguage(video, nextLang, this.r2BaseUrl);
      this.emit({
        state: 'COLLAPSED',
        activeStepNo: null,
        clipProgressPct: 0,
        activeLanguage: resolved.lang,
        activeR2Key: resolved.r2Key,
        activeVideoUrl: resolved.videoUrl,
        activePosterUrl: resolved.posterUrl,
        hasAltLanguage: resolved.hasAltLanguage,
        errorMessage: null,
        currentTimeSec: 0,
      });
    }
  }

  setOnlineStatus(online: boolean): void {
    if (this.snapshot.isOnline === online) return;
    if (!online) {
      this.stopTrackers();
      if (this.videoEl) {
        try {
          this.videoEl.pause();
        } catch {
          // ignore
        }
      }
      const nextState: VideoEngineState =
        this.snapshot.state === 'COLLAPSED' ? 'COLLAPSED' : 'OFFLINE_UNAVAILABLE';
      this.emit({
        isOnline: false,
        state: nextState,
      });
    } else {
      const nextState: VideoEngineState =
        this.snapshot.state === 'OFFLINE_UNAVAILABLE' ? 'COLLAPSED' : this.snapshot.state;
      this.emit({
        isOnline: true,
        state: nextState,
        errorMessage: null,
      });
    }
  }

  private safeGetCurrentTime(): number {
    if (!this.videoEl) return this.snapshot.currentTimeSec;
    const t = this.videoEl.currentTime;
    return Number.isFinite(t) ? t : this.snapshot.currentTimeSec;
  }

  private scheduleOrExecute(command: PendingCommand): void {
    if (!this.checkOnline()) {
      this.pendingCommand = null;
      this.emit({
        isOnline: false,
        state: 'OFFLINE_UNAVAILABLE',
        activeStepNo: command.kind === 'clip' ? command.step.stepNo : this.snapshot.activeStepNo,
        errorMessage: 'Offline — step instructions remain available offline.',
      });
      return;
    }

    if (!this.snapshot.activeVideoUrl) {
      this.pendingCommand = null;
      this.emit({
        state: 'ERROR_FALLBACK',
        errorMessage: 'Invalid or missing R2 video key.',
      });
      return;
    }

    this.pendingCommand = command;

    if (this.videoEl) {
      this.executePendingCommand();
      return;
    }

    // Dock mounts `<video>` on transition out of COLLAPSED, then ref calls attachVideoElement()
    this.emit({
      state: 'LOADING_MEDIA',
      activeStepNo: command.kind === 'clip' ? command.step.stepNo : this.snapshot.activeStepNo,
      clipProgressPct: command.kind === 'clip' ? 0 : this.snapshot.clipProgressPct,
      errorMessage: null,
    });
  }

  private syncVideoSourceIfNeeded(): void {
    if (!this.videoEl) return;
    const targetUrl = this.snapshot.activeVideoUrl;
    if (this.loadedVideoUrl !== targetUrl && this.videoEl.src !== targetUrl) {
      this.videoEl.src = targetUrl;
      this.loadedVideoUrl = targetUrl;
      try {
        this.videoEl.load?.();
      } catch {
        // ignore in mock environments
      }
    } else {
      this.loadedVideoUrl = targetUrl;
    }
  }

  private safePlay(): void {
    if (!this.videoEl) return;
    try {
      const maybePromise = this.videoEl.play();
      if (maybePromise && typeof maybePromise.catch === 'function') {
        void maybePromise.catch(() => {
          if (this.disposed) return;
          this.stopTrackers();
          this.emit({
            state: 'ERROR_FALLBACK',
            errorMessage: 'Playback could not start. Tap Retry to play.',
          });
        });
      }
    } catch {
      this.stopTrackers();
      this.emit({
        state: 'ERROR_FALLBACK',
        errorMessage: 'Playback could not start. Tap Retry to play.',
      });
    }
  }

  private executePendingCommand(): void {
    const command = this.pendingCommand;
    if (!command || !this.videoEl) return;
    this.pendingCommand = null;
    this.stopTrackers();
    this.syncVideoSourceIfNeeded();

    if (command.kind === 'clip') {
      const { step, resumeFromSec } = command;
      const startAt =
        typeof resumeFromSec === 'number' && Number.isFinite(resumeFromSec)
          ? resumeFromSec
          : step.clip.startSec;

      this.activeClipStep = step;
      this.videoEl.currentTime = startAt;
      this.safePlay();

      const initialPct = computeClipProgressPct(
        startAt,
        step.clip.startSec,
        step.clip.endSec
      );
      this.emit({
        state: 'PLAYING_CLIP',
        activeStepNo: step.stepNo,
        clipProgressPct: initialPct,
        currentTimeSec: startAt,
        errorMessage: null,
      });

      this.startClipBoundaryGuard(step);
      return;
    }

    this.activeClipStep = null;
    if (typeof command.startSec === 'number' && Number.isFinite(command.startSec)) {
      this.videoEl.currentTime = command.startSec;
    }
    this.safePlay();

    const current =
      typeof command.startSec === 'number' ? command.startSec : this.safeGetCurrentTime();
    const detectedStep = findStepNoForTime(this.steps, current);

    this.emit({
      state: 'PLAYING_FULL',
      activeStepNo: detectedStep,
      clipProgressPct: 0,
      currentTimeSec: current,
      errorMessage: null,
    });

    this.startFullPlaybackTracker();
  }

  /**
   * Checks current playback position against clip boundary or full-playback step map.
   * Called by both `requestAnimationFrame` (60fps precision) and `timeupdate` events.
   */
  public handleTimeTick(): void {
    if (this.disposed || !this.videoEl) return;

    if (this.snapshot.state === 'PLAYING_CLIP' && this.activeClipStep) {
      const step = this.activeClipStep;
      const current = this.safeGetCurrentTime();
      if (current >= step.clip.endSec - CLIP_END_EPSILON_SEC) {
        this.stopTrackers();
        try {
          this.videoEl.pause();
        } catch {
          // ignore
        }
        this.emit({
          state: 'PAUSED_AT_CLIP_END',
          activeStepNo: step.stepNo,
          clipProgressPct: 100,
          currentTimeSec: step.clip.endSec,
        });
        return;
      }

      const pct = computeClipProgressPct(current, step.clip.startSec, step.clip.endSec);
      if (pct !== this.snapshot.clipProgressPct || current !== this.snapshot.currentTimeSec) {
        this.emit({
          clipProgressPct: pct,
          currentTimeSec: current,
        });
      }
      return;
    }

    if (this.snapshot.state === 'PLAYING_FULL') {
      const current = this.safeGetCurrentTime();
      const matchedStepNo = findStepNoForTime(this.steps, current);
      if (
        matchedStepNo !== this.snapshot.activeStepNo ||
        current !== this.snapshot.currentTimeSec
      ) {
        this.emit({
          activeStepNo: matchedStepNo,
          currentTimeSec: current,
        });
      }
    }
  }

  private startClipBoundaryGuard(step: GuideStep): void {
    this.stopTrackers();
    this.activeClipStep = step;

    if (this.rafFn) {
      const loop = () => {
        if (this.disposed || !this.videoEl || this.snapshot.state !== 'PLAYING_CLIP') {
          this.rafId = null;
          return;
        }
        this.handleTimeTick();
        if (this.snapshot.state === 'PLAYING_CLIP') {
          this.rafId = this.rafFn!(loop);
        } else {
          this.rafId = null;
        }
      };
      this.rafId = this.rafFn(loop);
      return;
    }

    // Fallback polling when RAF is unavailable (e.g. headless Node unit tests)
    this.fallbackPollInterval = this.setIntervalFn(() => {
      if (this.disposed || !this.videoEl || this.snapshot.state !== 'PLAYING_CLIP') {
        this.stopTrackers();
        return;
      }
      this.handleTimeTick();
    }, 32);
  }

  private startFullPlaybackTracker(): void {
    this.stopTrackers();
    this.fullPollInterval = this.setIntervalFn(() => {
      if (this.disposed || !this.videoEl || this.snapshot.state !== 'PLAYING_FULL') {
        this.stopTrackers();
        return;
      }
      this.handleTimeTick();
    }, FULL_PLAYBACK_POLL_MS);
  }

  toggleStepClip(step: GuideStep): void {
    const isSameStep = this.snapshot.activeStepNo === step.stepNo;

    if (isSameStep && this.snapshot.state === 'PLAYING_CLIP') {
      this.stopTrackers();
      const current = this.safeGetCurrentTime();
      if (this.videoEl) {
        try {
          this.videoEl.pause();
        } catch {
          // ignore
        }
      }
      this.emit({
        state: 'PAUSED_MID_CLIP',
        clipProgressPct: computeClipProgressPct(
          current,
          step.clip.startSec,
          step.clip.endSec
        ),
        currentTimeSec: current,
      });
      return;
    }

    if (isSameStep && this.snapshot.state === 'PAUSED_MID_CLIP' && this.videoEl) {
      if (!this.checkOnline()) {
        this.setOnlineStatus(false);
        return;
      }
      this.activeClipStep = step;
      this.safePlay();
      this.emit({ state: 'PLAYING_CLIP' });
      this.startClipBoundaryGuard(step);
      return;
    }

    this.scheduleOrExecute({ kind: 'clip', step });
  }

  toggleFullPlayback(): void {
    if (this.snapshot.state === 'PLAYING_FULL') {
      this.stopTrackers();
      const current = this.safeGetCurrentTime();
      if (this.videoEl) {
        try {
          this.videoEl.pause();
        } catch {
          // ignore
        }
      }
      this.emit({
        state: 'PAUSED_MID_CLIP',
        currentTimeSec: current,
      });
      return;
    }

    const startSec =
      this.snapshot.state === 'COLLAPSED' || this.snapshot.state === 'ERROR_FALLBACK'
        ? 0
        : undefined;
    this.scheduleOrExecute({ kind: 'full', startSec });
  }

  replayActiveStep(): void {
    const targetStep =
      this.activeClipStep ??
      this.steps.find((s) => s.stepNo === this.snapshot.activeStepNo) ??
      null;
    if (!targetStep) return;
    this.scheduleOrExecute({ kind: 'clip', step: targetStep });
  }

  retryLoad(): void {
    if (this.activeClipStep) {
      this.scheduleOrExecute({ kind: 'clip', step: this.activeClipStep });
    } else {
      this.scheduleOrExecute({ kind: 'full', startSec: 0 });
    }
  }

  switchVideoLanguage(lang: VideoLanguageSelection): void {
    if (!this.video.altLanguageVideo) return;
    const resolved = resolveVideoForLanguage(this.video, lang, this.r2BaseUrl);
    if (resolved.r2Key === this.snapshot.activeR2Key) return;

    this.emit({
      activeLanguage: resolved.lang,
      activeR2Key: resolved.r2Key,
      activeVideoUrl: resolved.videoUrl,
      activePosterUrl: resolved.posterUrl,
      errorMessage: null,
    });

    if (this.snapshot.state === 'COLLAPSED') {
      return;
    }

    if (this.activeClipStep && this.snapshot.state !== 'PLAYING_FULL') {
      this.scheduleOrExecute({ kind: 'clip', step: this.activeClipStep });
    } else {
      const current = this.safeGetCurrentTime();
      this.scheduleOrExecute({ kind: 'full', startSec: current });
    }
  }

  collapsePlayer(): void {
    this.stopTrackers();
    if (this.videoEl) {
      try {
        this.videoEl.pause();
      } catch {
        // ignore
      }
      this.detachListeners(this.videoEl);
      this.videoEl = null;
    }
    this.loadedVideoUrl = null;
    this.activeClipStep = null;
    this.pendingCommand = null;
    this.emit({
      state: 'COLLAPSED',
      activeStepNo: null,
      clipProgressPct: 0,
      errorMessage: null,
      currentTimeSec: 0,
    });
  }

  dispose(): void {
    this.disposed = true;
    this.stopTrackers();
    if (this.videoEl) {
      try {
        this.videoEl.pause();
      } catch {
        // ignore
      }
      this.detachListeners(this.videoEl);
      this.videoEl = null;
    }
    this.loadedVideoUrl = null;
    this.activeClipStep = null;
    this.pendingCommand = null;
  }
}

export interface UseTimestampVideoEngineOptions {
  video: GuideVideoConfig;
  steps: readonly GuideStep[];
  r2BaseUrl?: string;
  isOnline?: () => boolean;
}

export interface UseTimestampVideoEngineReturn extends VideoEngineSnapshot {
  videoElementRef: (node: HTMLVideoElement | null) => void;
  toggleStepClip: (step: GuideStep) => void;
  toggleFullPlayback: () => void;
  replayActiveStep: () => void;
  retryLoad: () => void;
  switchVideoLanguage: (lang: VideoLanguageSelection) => void;
  collapsePlayer: () => void;
}

export function useTimestampVideoEngine(
  options: UseTimestampVideoEngineOptions
): UseTimestampVideoEngineReturn {
  const { video, steps, r2BaseUrl, isOnline } = options;

  const controllerRef = useRef<TimestampVideoController | null>(null);
  const [, setVersion] = useState(0);

  if (!controllerRef.current) {
    controllerRef.current = new TimestampVideoController({
      video,
      steps,
      r2BaseUrl,
      isOnline,
      onSnapshot: () => {
        setVersion((v) => v + 1);
      },
    });
  }

  const controller = controllerRef.current;

  useEffect(() => {
    controller.updateSource(video, steps);
  }, [controller, video, steps]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handleOnline = () => controller.setOnlineStatus(true);
    const handleOffline = () => controller.setOnlineStatus(false);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [controller]);

  useEffect(() => {
    return () => {
      controller.dispose();
    };
  }, [controller]);

  const videoElementRef = useCallback(
    (node: HTMLVideoElement | null) => {
      controller.attachVideoElement(node);
    },
    [controller]
  );

  const toggleStepClip = useCallback(
    (step: GuideStep) => {
      controller.toggleStepClip(step);
    },
    [controller]
  );

  const toggleFullPlayback = useCallback(() => {
    controller.toggleFullPlayback();
  }, [controller]);

  const replayActiveStep = useCallback(() => {
    controller.replayActiveStep();
  }, [controller]);

  const retryLoad = useCallback(() => {
    controller.retryLoad();
  }, [controller]);

  const switchVideoLanguage = useCallback(
    (lang: VideoLanguageSelection) => {
      controller.switchVideoLanguage(lang);
    },
    [controller]
  );

  const collapsePlayer = useCallback(() => {
    controller.collapsePlayer();
  }, [controller]);

  const snapshot = controller.getSnapshot();

  return {
    ...snapshot,
    videoElementRef,
    toggleStepClip,
    toggleFullPlayback,
    replayActiveStep,
    retryLoad,
    switchVideoLanguage,
    collapsePlayer,
  };
}
