/**
 * Lawaih Tadabbur — Single-Video Timestamp-Pinned Stepper Media Engine
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  GuideStep,
  GuideVariantKey,
  GuideVideoConfig,
} from '../types/ibadah.types';
import {
  loadYouTubeIframeAPI,
  YOUTUBE_NOCOOKIE_HOST,
  YouTubeApiLoadError,
  type LoadYouTubeApiOptions,
  type YTNamespace,
  type YTPlayerInstance,
} from './youtubeApiLoader';

export type VideoEngineState =
  | 'COLLAPSED'
  | 'LOADING_API'
  | 'PLAYING_CLIP'
  | 'PAUSED_MID_CLIP'
  | 'PAUSED_AT_CLIP_END'
  | 'PLAYING_FULL'
  | 'OFFLINE_UNAVAILABLE'
  | 'ERROR_FALLBACK';

export type VideoLanguageSelection = 'ur' | 'en';

export const CLIP_BOUNDARY_POLL_MS = 100;
export const CLIP_END_EPSILON_SEC = 0.08;
export const FULL_PLAYBACK_POLL_MS = 250;

const YT_STATE_ENDED = 0;
const YT_STATE_PLAYING = 1;
const YT_STATE_PAUSED = 2;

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

export function buildYouTubeWatchUrl(youtubeId: string, startSec?: number): string {
  const base = `https://www.youtube.com/watch?v=${encodeURIComponent(youtubeId)}`;
  if (typeof startSec === 'number' && Number.isFinite(startSec) && startSec > 0) {
    return `${base}&t=${Math.floor(startSec)}s`;
  }
  return base;
}

export function getPrimaryLanguageCode(video: GuideVideoConfig): VideoLanguageSelection {
  return video.lang === 'en' ? 'en' : 'ur';
}

export function resolveVideoForLanguage(
  video: GuideVideoConfig,
  selectedLang: VideoLanguageSelection
): {
  youtubeId: string;
  durationSec: number;
  lang: VideoLanguageSelection;
  channel: string;
  hasAltLanguage: boolean;
} {
  const primaryLang = getPrimaryLanguageCode(video);
  const alt = video.altLanguageVideo;
  if (alt && alt.lang === selectedLang) {
    return {
      youtubeId: alt.youtubeId,
      durationSec: alt.durationSec,
      lang: alt.lang,
      channel: alt.channel,
      hasAltLanguage: true,
    };
  }
  return {
    youtubeId: video.youtubeId,
    durationSec: video.durationSec,
    lang: primaryLang,
    channel: video.channel,
    hasAltLanguage: Boolean(alt),
  };
}

export interface VideoEngineSnapshot {
  state: VideoEngineState;
  activeStepNo: number | null;
  clipProgressPct: number;
  isOnline: boolean;
  activeLanguage: VideoLanguageSelection;
  activeYoutubeId: string;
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
  loadApi?: (opts?: LoadYouTubeApiOptions) => Promise<YTNamespace>;
  isOnline?: () => boolean;
  setIntervalImpl?: typeof setInterval;
  clearIntervalImpl?: typeof clearInterval;
  onSnapshot?: (snapshot: VideoEngineSnapshot) => void;
}

export class TimestampVideoController {
  private video: GuideVideoConfig;
  private steps: readonly GuideStep[];
  private readonly loadApi: (opts?: LoadYouTubeApiOptions) => Promise<YTNamespace>;
  private readonly checkOnline: () => boolean;
  private readonly setIntervalFn: typeof setInterval;
  private readonly clearIntervalFn: typeof clearInterval;
  private readonly onSnapshot?: (snapshot: VideoEngineSnapshot) => void;

  private snapshot: VideoEngineSnapshot;
  private containerEl: HTMLElement | null = null;
  private ytNamespace: YTNamespace | null = null;
  private player: YTPlayerInstance | null = null;
  private playerReady = false;
  private playerVideoId: string | null = null;
  private activeClipStep: GuideStep | null = null;
  private pendingCommand: PendingCommand | null = null;
  private boundaryInterval: ReturnType<typeof setInterval> | null = null;
  private fullPollInterval: ReturnType<typeof setInterval> | null = null;
  private disposed = false;
  private mountGeneration = 0;

  constructor(options: TimestampVideoControllerOptions) {
    this.video = options.video;
    this.steps = options.steps;
    this.loadApi = options.loadApi ?? loadYouTubeIframeAPI;
    this.checkOnline =
      options.isOnline ??
      (() => (typeof navigator === 'undefined' ? true : navigator.onLine !== false));
    this.setIntervalFn = options.setIntervalImpl ?? globalThis.setInterval.bind(globalThis);
    this.clearIntervalFn =
      options.clearIntervalImpl ?? globalThis.clearInterval.bind(globalThis);
    this.onSnapshot = options.onSnapshot;

    const initialLang = getPrimaryLanguageCode(options.video);
    const resolved = resolveVideoForLanguage(options.video, initialLang);

    this.snapshot = {
      state: 'COLLAPSED',
      activeStepNo: null,
      clipProgressPct: 0,
      isOnline: this.checkOnline(),
      activeLanguage: resolved.lang,
      activeYoutubeId: resolved.youtubeId,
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

  private clearAllIntervals(): void {
    if (this.boundaryInterval !== null) {
      this.clearIntervalFn(this.boundaryInterval);
      this.boundaryInterval = null;
    }
    if (this.fullPollInterval !== null) {
      this.clearIntervalFn(this.fullPollInterval);
      this.fullPollInterval = null;
    }
  }

  private destroyPlayerInstance(): void {
    this.clearAllIntervals();
    this.playerReady = false;
    this.playerVideoId = null;
    if (this.player) {
      try {
        this.player.destroy();
      } catch {
        // Safe teardown
      }
      this.player = null;
    }
  }

  updateSource(video: GuideVideoConfig, steps: readonly GuideStep[]): void {
    const videoChanged =
      video.youtubeId !== this.video.youtubeId ||
      video.altLanguageVideo?.youtubeId !== this.video.altLanguageVideo?.youtubeId;

    this.video = video;
    this.steps = steps;

    if (videoChanged) {
      this.mountGeneration += 1;
      this.destroyPlayerInstance();
      this.activeClipStep = null;
      this.pendingCommand = null;
      const nextLang = getPrimaryLanguageCode(video);
      const resolved = resolveVideoForLanguage(video, nextLang);
      this.emit({
        state: 'COLLAPSED',
        activeStepNo: null,
        clipProgressPct: 0,
        activeLanguage: resolved.lang,
        activeYoutubeId: resolved.youtubeId,
        hasAltLanguage: resolved.hasAltLanguage,
        errorMessage: null,
        currentTimeSec: 0,
      });
    }
  }

  setOnlineStatus(online: boolean): void {
    if (this.snapshot.isOnline === online) return;
    if (!online) {
      this.clearAllIntervals();
      if (this.player && this.playerReady) {
        try {
          this.player.pauseVideo();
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

  attachContainer(el: HTMLElement | null): void {
    if (this.containerEl === el) return;
    this.containerEl = el;
    if (!el) {
      this.destroyPlayerInstance();
      return;
    }
    this.tryInstantiatePlayer();
  }

  private ensureApiAndExecute(command: PendingCommand): void {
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

    this.pendingCommand = command;

    if (this.player && this.playerReady) {
      this.executePendingCommand();
      return;
    }

    this.emit({
      state: 'LOADING_API',
      activeStepNo: command.kind === 'clip' ? command.step.stepNo : this.snapshot.activeStepNo,
      clipProgressPct: command.kind === 'clip' ? 0 : this.snapshot.clipProgressPct,
      errorMessage: null,
    });

    if (this.ytNamespace) {
      this.tryInstantiatePlayer();
      return;
    }

    const gen = this.mountGeneration;
    void this.loadApi({ isOnline: this.checkOnline })
      .then((yt) => {
        if (this.disposed || gen !== this.mountGeneration) return;
        this.ytNamespace = yt;
        this.tryInstantiatePlayer();
      })
      .catch((err: unknown) => {
        if (this.disposed || gen !== this.mountGeneration) return;
        this.pendingCommand = null;
        if (err instanceof YouTubeApiLoadError && err.code === 'OFFLINE') {
          this.emit({
            isOnline: false,
            state: 'OFFLINE_UNAVAILABLE',
            errorMessage: err.message,
          });
        } else {
          this.emit({
            state: 'ERROR_FALLBACK',
            errorMessage:
              err instanceof Error ? err.message : 'Unable to load video player.',
          });
        }
      });
  }

  private tryInstantiatePlayer(): void {
    if (this.disposed || !this.ytNamespace || !this.containerEl) return;
    if (this.player) return;
    if (!this.pendingCommand && this.snapshot.state === 'COLLAPSED') return;

    const gen = this.mountGeneration;
    const targetVideoId = this.snapshot.activeYoutubeId;
    const initialStartSec =
      this.pendingCommand?.kind === 'clip'
        ? Math.floor(this.pendingCommand.resumeFromSec ?? this.pendingCommand.step.clip.startSec)
        : Math.floor(this.pendingCommand?.startSec ?? 0);

    try {
      this.playerVideoId = targetVideoId;
      this.player = new this.ytNamespace.Player(this.containerEl, {
        host: YOUTUBE_NOCOOKIE_HOST,
        videoId: targetVideoId,
        width: '100%',
        height: '100%',
        playerVars: {
          rel: 0,
          modestbranding: 1,
          playsinline: 1,
          enablejsapi: 1,
          controls: 1,
          start: initialStartSec,
        },
        events: {
          onReady: () => {
            if (this.disposed || gen !== this.mountGeneration) return;
            this.playerReady = true;
            this.executePendingCommand();
          },
          onStateChange: (event) => {
            if (this.disposed || gen !== this.mountGeneration) return;
            this.handleNativePlayerStateChange(event.data);
          },
          onError: () => {
            if (this.disposed || gen !== this.mountGeneration) return;
            this.clearAllIntervals();
            this.pendingCommand = null;
            this.emit({
              state: 'ERROR_FALLBACK',
              errorMessage: 'Video playback could not be initialized.',
            });
          },
        },
      });
    } catch (err: unknown) {
      this.player = null;
      this.playerReady = false;
      this.emit({
        state: 'ERROR_FALLBACK',
        errorMessage:
          err instanceof Error ? err.message : 'Unable to initialize embedded player.',
      });
    }
  }

  private handleNativePlayerStateChange(playerState?: number): void {
    if (playerState === YT_STATE_PAUSED) {
      if (this.snapshot.state === 'PLAYING_CLIP' && this.activeClipStep) {
        const current = this.safeGetCurrentTime();
        if (current >= this.activeClipStep.clip.endSec - CLIP_END_EPSILON_SEC) {
          this.clearAllIntervals();
          this.emit({
            state: 'PAUSED_AT_CLIP_END',
            clipProgressPct: 100,
            currentTimeSec: this.activeClipStep.clip.endSec,
          });
        } else {
          this.clearAllIntervals();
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
      }
    } else if (playerState === YT_STATE_PLAYING) {
      if (this.snapshot.state === 'PAUSED_MID_CLIP' && this.activeClipStep) {
        this.startClipBoundaryGuard(this.activeClipStep);
        this.emit({ state: 'PLAYING_CLIP' });
      }
    } else if (playerState === YT_STATE_ENDED) {
      this.clearAllIntervals();
      if (this.activeClipStep && this.snapshot.state === 'PLAYING_CLIP') {
        this.emit({ state: 'PAUSED_AT_CLIP_END', clipProgressPct: 100 });
      } else if (this.snapshot.state === 'PLAYING_FULL') {
        this.emit({ state: 'PAUSED_AT_CLIP_END', clipProgressPct: 100 });
      }
    }
  }

  private safeGetCurrentTime(): number {
    if (!this.player) return this.snapshot.currentTimeSec;
    try {
      const t = this.player.getCurrentTime();
      return Number.isFinite(t) ? t : this.snapshot.currentTimeSec;
    } catch {
      return this.snapshot.currentTimeSec;
    }
  }

  private executePendingCommand(): void {
    const command = this.pendingCommand;
    if (!command || !this.player || !this.playerReady) return;
    this.pendingCommand = null;

    this.clearAllIntervals();

    const targetVideoId = this.snapshot.activeYoutubeId;
    const needsVideoLoad =
      this.playerVideoId !== targetVideoId && typeof this.player.loadVideoById === 'function';

    if (command.kind === 'clip') {
      const { step, resumeFromSec } = command;
      const startAt =
        typeof resumeFromSec === 'number' && Number.isFinite(resumeFromSec)
          ? resumeFromSec
          : step.clip.startSec;

      this.activeClipStep = step;

      if (needsVideoLoad) {
        this.playerVideoId = targetVideoId;
        this.player.loadVideoById!({ videoId: targetVideoId, startSeconds: startAt });
      } else {
        this.player.seekTo(startAt, true);
        this.player.playVideo();
      }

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
    const startAt = command.startSec;
    if (needsVideoLoad) {
      this.playerVideoId = targetVideoId;
      this.player.loadVideoById!({
        videoId: targetVideoId,
        startSeconds: startAt ?? 0,
      });
    } else {
      if (typeof startAt === 'number' && Number.isFinite(startAt)) {
        this.player.seekTo(startAt, true);
      }
      this.player.playVideo();
    }

    const current = typeof startAt === 'number' ? startAt : this.safeGetCurrentTime();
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

  private startClipBoundaryGuard(step: GuideStep): void {
    this.clearAllIntervals();
    this.boundaryInterval = this.setIntervalFn(() => {
      if (this.disposed || !this.player || this.snapshot.state !== 'PLAYING_CLIP') {
        this.clearAllIntervals();
        return;
      }

      const current = this.safeGetCurrentTime();
      if (current >= step.clip.endSec - CLIP_END_EPSILON_SEC) {
        this.clearAllIntervals();
        try {
          this.player.pauseVideo();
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
    }, CLIP_BOUNDARY_POLL_MS);
  }

  private startFullPlaybackTracker(): void {
    this.clearAllIntervals();
    this.fullPollInterval = this.setIntervalFn(() => {
      if (this.disposed || !this.player || this.snapshot.state !== 'PLAYING_FULL') {
        this.clearAllIntervals();
        return;
      }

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
    }, FULL_PLAYBACK_POLL_MS);
  }

  toggleStepClip(step: GuideStep): void {
    const isSameStep = this.snapshot.activeStepNo === step.stepNo;

    if (isSameStep && this.snapshot.state === 'PLAYING_CLIP') {
      this.clearAllIntervals();
      const current = this.safeGetCurrentTime();
      if (this.player && this.playerReady) {
        try {
          this.player.pauseVideo();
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

    if (isSameStep && this.snapshot.state === 'PAUSED_MID_CLIP' && this.player && this.playerReady) {
      if (!this.checkOnline()) {
        this.setOnlineStatus(false);
        return;
      }
      this.activeClipStep = step;
      this.player.playVideo();
      this.emit({ state: 'PLAYING_CLIP' });
      this.startClipBoundaryGuard(step);
      return;
    }

    this.ensureApiAndExecute({ kind: 'clip', step });
  }

  toggleFullPlayback(): void {
    if (this.snapshot.state === 'PLAYING_FULL') {
      this.clearAllIntervals();
      const current = this.safeGetCurrentTime();
      if (this.player && this.playerReady) {
        try {
          this.player.pauseVideo();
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
    this.ensureApiAndExecute({ kind: 'full', startSec });
  }

  replayActiveStep(): void {
    const targetStep =
      this.activeClipStep ??
      this.steps.find((s) => s.stepNo === this.snapshot.activeStepNo) ??
      null;
    if (!targetStep) return;
    this.ensureApiAndExecute({ kind: 'clip', step: targetStep });
  }

  retryLoad(): void {
    if (this.activeClipStep) {
      this.ensureApiAndExecute({ kind: 'clip', step: this.activeClipStep });
    } else {
      this.ensureApiAndExecute({ kind: 'full', startSec: 0 });
    }
  }

  switchVideoLanguage(lang: VideoLanguageSelection): void {
    if (!this.video.altLanguageVideo) return;
    const resolved = resolveVideoForLanguage(this.video, lang);
    if (resolved.youtubeId === this.snapshot.activeYoutubeId) return;

    this.emit({
      activeLanguage: resolved.lang,
      activeYoutubeId: resolved.youtubeId,
      errorMessage: null,
    });

    if (this.snapshot.state === 'COLLAPSED') {
      return;
    }

    if (this.activeClipStep && this.snapshot.state !== 'PLAYING_FULL') {
      this.ensureApiAndExecute({ kind: 'clip', step: this.activeClipStep });
    } else {
      const current = this.safeGetCurrentTime();
      this.ensureApiAndExecute({ kind: 'full', startSec: current });
    }
  }

  collapsePlayer(): void {
    this.mountGeneration += 1;
    this.destroyPlayerInstance();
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
    this.mountGeneration += 1;
    this.destroyPlayerInstance();
    this.containerEl = null;
    this.activeClipStep = null;
    this.pendingCommand = null;
  }
}

export interface UseTimestampVideoEngineOptions {
  video: GuideVideoConfig;
  steps: readonly GuideStep[];
  loadApi?: (opts?: LoadYouTubeApiOptions) => Promise<YTNamespace>;
  isOnline?: () => boolean;
}

export interface UseTimestampVideoEngineReturn extends VideoEngineSnapshot {
  playerContainerRef: (node: HTMLElement | null) => void;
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
  const { video, steps, loadApi, isOnline } = options;

  const controllerRef = useRef<TimestampVideoController | null>(null);
  const [, setVersion] = useState(0);

  if (!controllerRef.current) {
    controllerRef.current = new TimestampVideoController({
      video,
      steps,
      loadApi,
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

  const playerContainerRef = useCallback(
    (node: HTMLElement | null) => {
      controller.attachContainer(node);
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
    playerContainerRef,
    toggleStepClip,
    toggleFullPlayback,
    replayActiveStep,
    retryLoad,
    switchVideoLanguage,
    collapsePlayer,
  };
}
