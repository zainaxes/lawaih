/**
 * Taffarus Unified Audio Identifier — Dedicated Tilawa Web Worker
 *
 * Architecture:
 *  - Runs `@tilawa/core/web` (`createTilawa`) + `onnxruntime-web` strictly off the React UI thread.
 *  - Lazy-initializes on the first user tap (`INIT_AND_START`) — zero download on page load.
 *  - Permanently caches SHA-256-verified v2 model + reference in browser Cache API (`tilawa-models`).
 *  - Enforces the Strict Lock Gate (`evaluateLockGate`) so Mutashabihat never auto-lock falsely.
 *  - Extensible for future Hifz memorization mode while Phase 1 exposes free-recitation identify.
 */

import { cacheStorage, createTilawa, type LoadProgress, type Tilawa } from '@tilawa/core/web';
import type { EngineEvent, TilawaSession } from '@tilawa/core';
import type {
  IdentifyCandidateCoordinate,
  IdentifyErrorCode,
  IdentifyWorkerInMessage,
  IdentifyWorkerOutMessage,
} from '../types';
import { combineLoadProgress, evaluateLockGate, int16ToFloat32 } from './lockGate';

interface WorkerScopeLike {
  postMessage(message: IdentifyWorkerOutMessage): void;
  onmessage: ((event: MessageEvent<IdentifyWorkerInMessage>) => void) | null;
}

const workerSelf = globalThis as unknown as WorkerScopeLike;

let tilawaInstance: Tilawa | null = null;
let loadedAssetKey: string | null = null;
let initAbortController: AbortController | null = null;

let activeSession: TilawaSession | null = null;
let activeSessionId: string | null = null;
let activeSessionUnsub: (() => void) | null = null;
let activeThresholds = { minLockConfidence: 0.78, minRunnerUpMargin: 0.30 };
let latestCandidates: IdentifyCandidateCoordinate[] = [];
let hasLockedActiveSession = false;
let audioChain: Promise<void> = Promise.resolve();

function post(msg: IdentifyWorkerOutMessage): void {
  workerSelf.postMessage(msg);
}

function classifyError(err: unknown, fallbackCode: IdentifyErrorCode): { code: IdentifyErrorCode; message: string } {
  const name = err instanceof Error ? err.name : '';
  const message = err instanceof Error ? err.message : String(err);
  if (name === 'AbortError') {
    return { code: 'cancelled', message: 'Download cancelled.' };
  }
  return { code: fallbackCode, message: message || 'Audio identification failed.' };
}

function handleEngineEvents(sessionId: string, events: EngineEvent[]): void {
  if (sessionId !== activeSessionId || hasLockedActiveSession) return;

  for (const ev of events) {
    if (ev.type !== 'position') continue;
    const evaluated = evaluateLockGate(ev, activeThresholds);
    if (evaluated.candidates.length > 0) {
      latestCandidates = evaluated.candidates;
    }

    if (evaluated.state === 'locked') {
      hasLockedActiveSession = true;
      post({
        type: 'CANDIDATES_UPDATE',
        sessionId,
        state: 'locked',
        candidates: evaluated.candidates,
      });
      return;
    }

    post({
      type: 'CANDIDATES_UPDATE',
      sessionId,
      state: evaluated.state,
      candidates: evaluated.candidates,
    });
  }
}

async function teardownActiveSession(drain: boolean): Promise<IdentifyCandidateCoordinate[]> {
  const session = activeSession;
  const sessionId = activeSessionId;
  const unsub = activeSessionUnsub;

  activeSession = null;
  activeSessionUnsub = null;

  if (!session) {
    return latestCandidates;
  }

  try {
    // Wait for queued audio pushes to settle before draining
    await audioChain.catch(() => {});
    if (drain && session.state === 'active') {
      const finalEvents = await session.end();
      if (sessionId) {
        handleEngineEvents(sessionId, finalEvents);
      }
    } else {
      session.dispose();
    }
  } catch {
    try {
      session.dispose();
    } catch {
      // ignore
    }
  } finally {
    try {
      unsub?.();
    } catch {
      // ignore
    }
  }

  return latestCandidates;
}

async function ensureTilawaReady(
  config: Extract<IdentifyWorkerInMessage, { type: 'INIT_AND_START' }>['config']
): Promise<{ tilawa: Tilawa; fromCache: boolean }> {
  const assetKey = `${config.models}|${config.tier}|${config.assetBaseUrl ?? 'default'}|${config.wasmPaths ?? 'default'}|${config.cacheName}`;

  if (tilawaInstance && loadedAssetKey === assetKey) {
    return { tilawa: tilawaInstance, fromCache: true };
  }

  if (tilawaInstance) {
    try {
      await tilawaInstance.dispose();
    } catch {
      // ignore
    }
    tilawaInstance = null;
    loadedAssetKey = null;
  }

  initAbortController?.abort();
  const controller = new AbortController();
  initAbortController = controller;

  let modelWasCached = true;
  let maxFraction = 0;

  const storage =
    typeof caches !== 'undefined' ? cacheStorage(config.cacheName || 'tilawa-models') : undefined;

  const instance = await createTilawa({
    models: config.models,
    tier: config.tier,
    ...(config.assetBaseUrl ? { assetBase: config.assetBaseUrl } : {}),
    ...(config.wasmPaths ? { wasmPaths: config.wasmPaths } : {}),
    ...(storage ? { storage } : {}),
    providers: ['wasm'],
    threads: 1,
    telemetry: false,
    signal: controller.signal,
    onProgress: (p: LoadProgress) => {
      if (!p.fromCache && p.stage === 'model') {
        modelWasCached = false;
      }
      const combined = Math.max(maxFraction, combineLoadProgress(p.stage, p.fraction));
      maxFraction = combined;
      post({
        type: 'MODEL_PROGRESS',
        fraction: combined,
        phase: p.stage,
        loadedBytes: p.loaded,
        totalBytes: p.total,
        fromCache: p.fromCache,
      });
    },
  });

  if (initAbortController === controller) {
    initAbortController = null;
  }

  tilawaInstance = instance;
  loadedAssetKey = assetKey;
  return { tilawa: instance, fromCache: modelWasCached };
}

async function handleMessage(msg: IdentifyWorkerInMessage): Promise<void> {
  if (msg.type === 'ABORT_DOWNLOAD') {
    initAbortController?.abort();
    initAbortController = null;
    await teardownActiveSession(false);
    activeSessionId = null;
    latestCandidates = [];
    return;
  }

  if (msg.type === 'DISPOSE') {
    initAbortController?.abort();
    initAbortController = null;
    await teardownActiveSession(false);
    activeSessionId = null;
    latestCandidates = [];
    if (tilawaInstance) {
      try {
        await tilawaInstance.dispose();
      } catch {
        // ignore
      }
      tilawaInstance = null;
      loadedAssetKey = null;
    }
    return;
  }

  if (msg.type === 'INIT_AND_START') {
    // Cleanly close any prior session before starting a fresh one
    await teardownActiveSession(false);
    activeSessionId = msg.sessionId;
    activeThresholds = {
      minLockConfidence: msg.config.minLockConfidence,
      minRunnerUpMargin: msg.config.minRunnerUpMargin,
    };
    latestCandidates = [];
    hasLockedActiveSession = false;
    audioChain = Promise.resolve();

    try {
      const { tilawa, fromCache } = await ensureTilawaReady(msg.config);
      if (activeSessionId !== msg.sessionId) {
        // Session was cancelled or replaced while downloading
        return;
      }

      const session = tilawa.startFreeRecitation({
        minConfidence: Math.min(0.6, msg.config.minLockConfidence),
      });
      activeSession = session;
      activeSessionUnsub = session.subscribe((event) => {
        if (event.type === 'position') {
          handleEngineEvents(msg.sessionId, [event]);
        }
      });

      post({
        type: 'READY',
        sessionId: msg.sessionId,
        tier: tilawa.model.tier ?? msg.config.tier,
        fromCache,
      });
    } catch (err) {
      const classified = classifyError(err, 'model_load_failed');
      post({
        type: 'ERROR',
        sessionId: msg.sessionId,
        code: classified.code,
        message: classified.message,
      });
    }
    return;
  }

  if (msg.type === 'AUDIO_FRAME') {
    if (!activeSession || activeSessionId !== msg.sessionId || hasLockedActiveSession) {
      return;
    }
    const sessionRef = activeSession;
    const sessionId = msg.sessionId;
    const pcm16 = new Int16Array(msg.pcm16);
    if (pcm16.length === 0) return;

    const float32 = int16ToFloat32(pcm16);
    audioChain = audioChain.then(async () => {
      if (activeSession !== sessionRef || activeSessionId !== sessionId || hasLockedActiveSession) {
        return;
      }
      if (sessionRef.state !== 'active') return;
      try {
        await sessionRef.pushAudio(float32, msg.sampleRate);
      } catch (err) {
        if (activeSessionId !== sessionId) return;
        const classified = classifyError(err, 'inference_failed');
        post({
          type: 'ERROR',
          sessionId,
          code: classified.code,
          message: classified.message,
        });
      }
    });
    return;
  }

  if (msg.type === 'STOP_SESSION') {
    if (activeSessionId !== msg.sessionId) {
      post({
        type: 'SESSION_ENDED',
        sessionId: msg.sessionId,
        candidates: [],
      });
      return;
    }
    const finalCandidates = await teardownActiveSession(true);
    activeSessionId = null;
    post({
      type: 'SESSION_ENDED',
      sessionId: msg.sessionId,
      candidates: finalCandidates,
    });
  }
}

workerSelf.onmessage = (event: MessageEvent<IdentifyWorkerInMessage>) => {
  if (!event || !event.data) return;
  void handleMessage(event.data);
};
