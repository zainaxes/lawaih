/**
 * Smart Progressive Buffering State Machine & React Hook for Tafarrus Clips.
 *
 * Design Guarantees:
 *  - ZERO artificial wait: playback starts the millisecond media is ready.
 *  - 0.0s – 1.0s Grace Window: renders NOTHING (no flash, no spinner, no status text).
 *  - > 1.0s Progressive Stages:
 *      1.0s  -> "Finding the full clip for you..."
 *      3.5s  -> "Bringing it into the Tafarrus ecosystem..."
 *      6.5s  -> "Syncing audio, lyrics, and visuals..."
 *      10.0s -> "Optimizing playback for your connection..."
 *      14.0s -> Quiet non-intrusive "Retry" and "Next Clip" actions.
 *  - Instant Dismissal: clears all timers immediately on `canplaythrough`/`playing` with a 150ms fade-out.
 *  - Swipe Reset: immediately cancels all timers when `clipKey` changes.
 */

import { useEffect, useRef, useState } from 'react';

export const SMART_BUFFER_GRACE_MS = 1000;
export const SMART_BUFFER_RECOVERY_MS = 14000;
export const SMART_BUFFER_DISMISS_FADE_MS = 150;

export interface SmartBufferStage {
  readonly afterMs: number;
  readonly message: string;
}

export const SMART_BUFFER_STAGES: readonly SmartBufferStage[] = Object.freeze([
  { afterMs: 1000, message: 'Finding the full clip for you...' },
  { afterMs: 3500, message: 'Bringing it into the Tafarrus ecosystem...' },
  { afterMs: 6500, message: 'Syncing audio, lyrics, and visuals...' },
  { afterMs: 10000, message: 'Optimizing playback for your connection...' },
]);

export interface SmartBufferSnapshot {
  visible: boolean;
  fadingOut: boolean;
  message: string | null;
  stageIndex: number;
  showRecoveryActions: boolean;
}

export function resolveSmartBufferStage(elapsedMs: number): SmartBufferSnapshot {
  const ms = Math.max(0, Number(elapsedMs) || 0);
  if (ms < SMART_BUFFER_GRACE_MS) {
    return {
      visible: false,
      fadingOut: false,
      message: null,
      stageIndex: 0,
      showRecoveryActions: false,
    };
  }

  let stageIndex = 1;
  let message = SMART_BUFFER_STAGES[0].message;
  for (let i = 0; i < SMART_BUFFER_STAGES.length; i += 1) {
    if (ms >= SMART_BUFFER_STAGES[i].afterMs) {
      stageIndex = i + 1;
      message = SMART_BUFFER_STAGES[i].message;
    }
  }

  return {
    visible: true,
    fadingOut: false,
    message,
    stageIndex,
    showRecoveryActions: ms >= SMART_BUFFER_RECOVERY_MS,
  };
}

export function createSmartBufferController(
  onChange: (snapshot: SmartBufferSnapshot) => void,
  timers: {
    setTimeout: typeof setTimeout;
    clearTimeout: typeof clearTimeout;
  } = { setTimeout, clearTimeout }
) {
  let pendingTimers: Array<ReturnType<typeof setTimeout>> = [];
  let fadeTimer: ReturnType<typeof setTimeout> | null = null;
  let active = false;
  let current: SmartBufferSnapshot = resolveSmartBufferStage(0);

  const clearStageTimers = () => {
    for (const id of pendingTimers) {
      timers.clearTimeout(id);
    }
    pendingTimers = [];
  };

  const clearAllTimers = () => {
    clearStageTimers();
    if (fadeTimer !== null) {
      timers.clearTimeout(fadeTimer);
      fadeTimer = null;
    }
  };

  const emit = (next: SmartBufferSnapshot) => {
    current = next;
    onChange(next);
  };

  return {
    startBuffering() {
      if (active) return;
      clearAllTimers();
      active = true;
      emit(resolveSmartBufferStage(0));

      for (const stage of SMART_BUFFER_STAGES) {
        const id = timers.setTimeout(() => {
          if (!active) return;
          emit(resolveSmartBufferStage(stage.afterMs));
        }, stage.afterMs);
        pendingTimers.push(id);
      }

      const recoveryId = timers.setTimeout(() => {
        if (!active) return;
        emit(resolveSmartBufferStage(SMART_BUFFER_RECOVERY_MS));
      }, SMART_BUFFER_RECOVERY_MS);
      pendingTimers.push(recoveryId);
    },

    markReady() {
      clearStageTimers();
      active = false;
      if (!current.visible) {
        if (fadeTimer !== null) {
          timers.clearTimeout(fadeTimer);
          fadeTimer = null;
        }
        return;
      }
      emit({ ...current, fadingOut: true });
      if (fadeTimer !== null) timers.clearTimeout(fadeTimer);
      fadeTimer = timers.setTimeout(() => {
        fadeTimer = null;
        emit(resolveSmartBufferStage(0));
      }, SMART_BUFFER_DISMISS_FADE_MS);
    },

    reset() {
      clearAllTimers();
      active = false;
      emit(resolveSmartBufferStage(0));
    },

    getSnapshot(): SmartBufferSnapshot {
      return current;
    },
  };
}

const SILENT_STATE: SmartBufferSnapshot = Object.freeze({
  visible: false,
  fadingOut: false,
  message: null,
  stageIndex: 0,
  showRecoveryActions: false,
});

export function useSmartClipBuffering(
  clipKey: string | null | undefined,
  isBuffering: boolean,
  isPaused: boolean,
  streamFailed = false
): SmartBufferSnapshot {
  const [snapshot, setSnapshot] = useState<SmartBufferSnapshot>(SILENT_STATE);
  const controllerRef = useRef<ReturnType<typeof createSmartBufferController> | null>(null);
  const lastClipKeyRef = useRef<string | null | undefined>(clipKey);

  if (!controllerRef.current) {
    controllerRef.current = createSmartBufferController(setSnapshot);
  }

  useEffect(() => {
    if (lastClipKeyRef.current !== clipKey) {
      lastClipKeyRef.current = clipKey;
      controllerRef.current?.reset();
    }
  }, [clipKey]);

  useEffect(() => {
    const ctrl = controllerRef.current;
    if (!ctrl) return;

    if (!clipKey || isPaused) {
      ctrl.reset();
      return;
    }

    if (streamFailed) {
      ctrl.reset();
      setSnapshot({
        visible: true,
        fadingOut: false,
        message: 'Optimizing playback for your connection...',
        stageIndex: 4,
        showRecoveryActions: true,
      });
      return;
    }

    if (isBuffering) {
      ctrl.startBuffering();
    } else {
      ctrl.markReady();
    }
  }, [clipKey, isBuffering, isPaused, streamFailed]);

  useEffect(() => {
    return () => {
      controllerRef.current?.reset();
    };
  }, []);

  return snapshot;
}
