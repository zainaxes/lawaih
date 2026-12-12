/**
 * Taffarus Unified Audio Identifier — Tier 1 + Tier 2 Seamless Waterfall Orchestrator
 *
 * State Machine:
 *   idle -> downloading_model -> listening -> narrowing -> checking_catalog | cloud_boost
 *        -> locked | ambiguous | lawaih_track | not_in_ecosystem | no_match | error
 *
 * Strict Guarantees:
 *  - Zero-Network Clean Quran: If Tier 1 (offline Tilawa 2.0) locks onto a verse, the
 *    parallel 8s PCM16 ring buffer is IMMEDIATELY zeroed in RAM with 0 network requests.
 *  - Seamless 6.5s Waterfall: If Tier 1 has not locked (and has no strong Quran narrowing
 *    candidate) after 6.5s of active listening — OR if the user taps Stop after >= 3.5s
 *    of captured speech — the rolling WAV clip (`<= 260 KB`) is sent to `POST /api/identify/audio`.
 *  - 1-Tap Noisy-Quran Cloud Boost: On `no_match` with buffered audio, users can tap
 *    `Try Cloud Boost` to re-run `mode: 'quran_cloud_boost'` returning ONLY integer
 *    `(surah, ayah)` coordinates hydrated strictly from Taffarus's verified Mushaf store.
 *  - Instant Cleanup: Mic tracks + AudioWorklet + active fetch `AbortController` + RAM ring
 *    buffer are torn down on Close, Backdrop click, Esc, Back, or unmount.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HARD_TIMEOUT_MS,
  LAWAIH_TRACK_HANDOFF_DELAY_MS,
  LOCK_NAVIGATE_DELAY_MS,
  MIN_LOCK_CONFIDENCE,
  MIN_RUNNER_UP_MARGIN,
  RING_BUFFER_MAX_SAMPLES,
  SILENCE_RMS_THRESHOLD,
  SILENCE_WARN_AFTER_MS,
  SOFT_TIMEOUT_MS,
  TARGET_SAMPLE_RATE,
  TIER2_MIN_CLOUD_BOOST_AUDIO_MS,
  TIER2_MIN_MANUAL_STOP_SPEECH_MS,
  TIER2_WATERFALL_TRIGGER_MS,
  TILAWA_CACHE_NAME,
  TILAWA_MODEL_SET,
  TILAWA_MODEL_TIER,
  resolveIdentifyWorkerUrl,
  resolveOrtWasmPaths,
  resolveTilawaAssetBaseUrl,
} from './config';
import {
  MicCaptureError,
  startMicCapture,
  type ActiveMicCapture,
} from './audio/micCapture';
import { Pcm16RingBuffer } from './audio/pcmRingBuffer';
import {
  prewarmVerifiedMushafStore,
  resolveVerifiedMushafCandidates,
} from './mushafLookup';
import { runTier2LawaihMatch, runTier3InternetFallback } from './tierStubs';
import type {
  IdentifyCandidateCoordinate,
  IdentifyErrorInfo,
  IdentifyOrchestratorSnapshot,
  IdentifySessionState,
  IdentifyWorkerInMessage,
  IdentifyWorkerOutMessage,
  LawaihMatchedTrack,
  ModelDownloadProgress,
  NotInEcosystemInfo,
  Tier2IdentifyMode,
  VerifiedMushafCandidate,
} from './types';

export interface UseIdentifyOrchestratorOptions {
  /** Base API origin (from TadabburBridge config) for POST /api/identify/audio */
  apiBaseUrl?: string;
  /** Called BEFORE opening the microphone so host / Mushaf audio pauses */
  onPauseExternalAudio?: () => Promise<void> | void;
  /** Optional wake-lock hook from TadabburBridge */
  requestWakeLock?: () => Promise<() => void>;
  /** Called when a verified Ayah is locked (after 450ms) or tapped in disambiguation */
  onNavigateToAyah: (target: { surah: number; ayah: number; word?: number }) => void;
  /** Called to hand off a matched Taffarus Naat/Bayan/Nasheed track to the host player */
  onPlayExternalTrack?: (trackId: string, startSec: number) => Promise<void> | void;
}

export interface UseIdentifyOrchestratorReturn extends IdentifyOrchestratorSnapshot {
  /** Ref-backed live RMS getter for smooth 60fps ring animation without React re-renders */
  rmsRef: React.MutableRefObject<number>;
  /** Starts (or retries) a Tier 1 + Tier 2 identification session */
  start: () => Promise<void>;
  /** Stops listening early; triggers Tier 2 if >= 3.5s speech captured, else resolves */
  stopListening: () => Promise<void>;
  /** Runs 1-tap Noisy-Quran Cloud Boost using the buffered 8s WAV clip */
  tryCloudBoost: () => Promise<void>;
  /** Immediately cancels download/listening/Tier 2 fetch, releases mic, wipes RAM */
  cancel: () => Promise<void>;
  /** Immediately navigates to a chosen verified Mushaf candidate (locked or disambiguated) */
  selectCandidate: (candidate: VerifiedMushafCandidate) => void;
  /** Cancels the 600ms auto-handoff countdown on a matched Taffarus track */
  cancelTrackHandoff: () => void;
  /** Immediately plays a matched Taffarus track in the host player at matched_ms */
  playMatchedTrackNow: (track?: LawaihMatchedTrack) => void;
}

function createSessionId(): string {
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

async function checkModelCacheHint(): Promise<boolean> {
  try {
    if (typeof caches === 'undefined') return false;
    const cache = await caches.open(TILAWA_CACHE_NAME);
    const keys = await cache.keys();
    return keys.some((req) => req.url.includes('model.onnx'));
  } catch {
    return false;
  }
}

export function useIdentifyOrchestrator(
  options: UseIdentifyOrchestratorOptions
): UseIdentifyOrchestratorReturn {
  const {
    apiBaseUrl,
    onPauseExternalAudio,
    requestWakeLock,
    onNavigateToAyah,
    onPlayExternalTrack,
  } = options;

  const [state, setState] = useState<IdentifySessionState>('idle');
  const [rmsLevel, setRmsLevel] = useState<number>(0);
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [silenceWarning, setSilenceWarning] = useState<boolean>(false);
  const [softTimeoutReached, setSoftTimeoutReached] = useState<boolean>(false);
  const [downloadProgress, setDownloadProgress] = useState<ModelDownloadProgress | null>(null);
  const [lockedMatch, setLockedMatch] = useState<VerifiedMushafCandidate | null>(null);
  const [candidates, setCandidates] = useState<VerifiedMushafCandidate[]>([]);
  const [matchedTrack, setMatchedTrack] = useState<LawaihMatchedTrack | null>(null);
  const [trackHandoffPending, setTrackHandoffPending] = useState<boolean>(false);
  const [notInEcosystem, setNotInEcosystem] = useState<NotInEcosystemInfo | null>(null);
  const [canTryCloudBoost, setCanTryCloudBoost] = useState<boolean>(false);
  const [error, setError] = useState<IdentifyErrorInfo | null>(null);
  const [modelCachedHint, setModelCachedHint] = useState<boolean>(false);

  const workerRef = useRef<Worker | null>(null);
  const micRef = useRef<ActiveMicCapture | null>(null);
  const ringBufferRef = useRef<Pcm16RingBuffer>(
    new Pcm16RingBuffer(RING_BUFFER_MAX_SAMPLES, TARGET_SAMPLE_RATE)
  );
  const tier2AbortRef = useRef<AbortController | null>(null);
  const tier2InFlightRef = useRef<boolean>(false);
  const activeSessionIdRef = useRef<string | null>(null);
  const stateRef = useRef<IdentifySessionState>('idle');
  stateRef.current = state;

  const rmsRef = useRef<number>(0);
  const latestCoordsRef = useRef<IdentifyCandidateCoordinate[]>([]);
  const lastNonSilentAtRef = useRef<number>(0);
  const listeningStartedAtRef = useRef<number>(0);

  const tickIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const waterfallTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const softTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hardTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const navTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const trackHandoffTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastRmsUiUpdateRef = useRef<number>(0);

  const apiBaseUrlRef = useRef(apiBaseUrl);
  apiBaseUrlRef.current = apiBaseUrl;
  const onPauseRef = useRef(onPauseExternalAudio);
  onPauseRef.current = onPauseExternalAudio;
  const wakeLockRef = useRef(requestWakeLock);
  wakeLockRef.current = requestWakeLock;
  const onNavigateRef = useRef(onNavigateToAyah);
  onNavigateRef.current = onNavigateToAyah;
  const onPlayTrackRef = useRef(onPlayExternalTrack);
  onPlayTrackRef.current = onPlayExternalTrack;

  const abortTier2Request = useCallback(() => {
    if (tier2AbortRef.current) {
      try {
        tier2AbortRef.current.abort();
      } catch {
        // ignore
      }
      tier2AbortRef.current = null;
    }
    tier2InFlightRef.current = false;
  }, []);

  const clearTimers = useCallback(() => {
    if (tickIntervalRef.current) {
      clearInterval(tickIntervalRef.current);
      tickIntervalRef.current = null;
    }
    if (waterfallTimerRef.current) {
      clearTimeout(waterfallTimerRef.current);
      waterfallTimerRef.current = null;
    }
    if (softTimerRef.current) {
      clearTimeout(softTimerRef.current);
      softTimerRef.current = null;
    }
    if (hardTimerRef.current) {
      clearTimeout(hardTimerRef.current);
      hardTimerRef.current = null;
    }
    if (navTimerRef.current) {
      clearTimeout(navTimerRef.current);
      navTimerRef.current = null;
    }
    if (trackHandoffTimerRef.current) {
      clearTimeout(trackHandoffTimerRef.current);
      trackHandoffTimerRef.current = null;
    }
  }, []);

  const releaseMicImmediate = useCallback(async () => {
    const activeMic = micRef.current;
    micRef.current = null;
    rmsRef.current = 0;
    setRmsLevel(0);
    if (activeMic) {
      try {
        await activeMic.stop();
      } catch {
        // ignore cleanup errors
      }
    }
  }, []);

  const postToWorker = useCallback(
    (msg: IdentifyWorkerInMessage, transfer?: Transferable[]) => {
      const worker = workerRef.current;
      if (!worker) return;
      if (transfer && transfer.length > 0) {
        worker.postMessage(msg, transfer);
      } else {
        worker.postMessage(msg);
      }
    },
    []
  );

  const handleLockedCoordinates = useCallback(
    async (sessionId: string, rawCoords: IdentifyCandidateCoordinate[]) => {
      if (activeSessionIdRef.current !== sessionId) return;
      clearTimers();
      abortTier2Request();
      // Zero-Network Clean Quran Guarantee: wipe RAM ring buffer IMMEDIATELY
      ringBufferRef.current.clear();
      setCanTryCloudBoost(false);
      await releaseMicImmediate();
      postToWorker({ type: 'STOP_SESSION', sessionId });

      try {
        const verified = await resolveVerifiedMushafCandidates(rawCoords);
        if (activeSessionIdRef.current !== sessionId) return;
        const primary = verified[0];
        if (!primary) {
          setState('no_match');
          return;
        }

        setLockedMatch(primary);
        setCandidates(verified);
        setState('locked');

        navTimerRef.current = setTimeout(() => {
          if (activeSessionIdRef.current !== sessionId) return;
          onNavigateRef.current({
            surah: primary.surah,
            ayah: primary.ayah,
            word: primary.word,
          });
        }, LOCK_NAVIGATE_DELAY_MS);
      } catch {
        if (activeSessionIdRef.current !== sessionId) return;
        setState('no_match');
      }
    },
    [abortTier2Request, clearTimers, postToWorker, releaseMicImmediate]
  );

  const runTier2Waterfall = useCallback(
    async (sessionId: string, mode: Tier2IdentifyMode) => {
      if (activeSessionIdRef.current !== sessionId) return;
      if (tier2InFlightRef.current) return;

      clearTimers();
      await releaseMicImmediate();
      postToWorker({ type: 'STOP_SESSION', sessionId });

      const bufferedMs = ringBufferRef.current.durationMs;
      if (bufferedMs < TIER2_MIN_CLOUD_BOOST_AUDIO_MS) {
        setCanTryCloudBoost(false);
        setState('no_match');
        return;
      }

      const wavBlob = ringBufferRef.current.toWavBlob({ applyVoiceBandpass: true });
      if (mode === 'quran_cloud_boost') {
        // After cloud boost consumes the clip, wipe RAM immediately
        ringBufferRef.current.clear();
        setCanTryCloudBoost(false);
      }

      const controller = new AbortController();
      tier2AbortRef.current = controller;
      tier2InFlightRef.current = true;
      setState(mode === 'quran_cloud_boost' ? 'cloud_boost' : 'checking_catalog');

      const result = await runTier2LawaihMatch(wavBlob, mode, {
        apiBaseUrl: apiBaseUrlRef.current,
        signal: controller.signal,
      });

      tier2InFlightRef.current = false;
      if (tier2AbortRef.current === controller) {
        tier2AbortRef.current = null;
      }
      if (activeSessionIdRef.current !== sessionId) return;

      if (result.kind === 'quran_locked') {
        await handleLockedCoordinates(sessionId, [result.coordinate]);
        return;
      }

      if (result.kind === 'quran_ambiguous') {
        ringBufferRef.current.clear();
        setCanTryCloudBoost(false);
        try {
          const verified = await resolveVerifiedMushafCandidates(result.candidates);
          if (activeSessionIdRef.current !== sessionId) return;
          if (verified.length > 0) {
            setCandidates(verified);
            setState('ambiguous');
            return;
          }
        } catch {
          // fall through to no_match
        }
        setState('no_match');
        return;
      }

      if (result.kind === 'lawaih_track') {
        ringBufferRef.current.clear();
        setCanTryCloudBoost(false);
        setMatchedTrack(result.track);
        setTrackHandoffPending(true);
        setState('lawaih_track');

        trackHandoffTimerRef.current = setTimeout(() => {
          if (activeSessionIdRef.current !== sessionId) return;
          setTrackHandoffPending(false);
          if (onPlayTrackRef.current) {
            void onPlayTrackRef.current(
              result.track.id,
              Math.max(0, Math.floor(result.track.matched_ms / 1000))
            );
          }
        }, LAWAIH_TRACK_HANDOFF_DELAY_MS);
        return;
      }

      if (result.kind === 'not_in_ecosystem') {
        ringBufferRef.current.clear();
        setCanTryCloudBoost(false);
        const info: NotInEcosystemInfo = {
          transcript: result.transcript,
          detected_language: result.detected_language,
          cleaned_query: result.cleaned_query,
        };
        // Clean typed handoff to Phase 3 no-op stub (returns not_implemented_phase_3)
        await runTier3InternetFallback(info);
        if (activeSessionIdRef.current !== sessionId) return;
        setNotInEcosystem(info);
        setState('not_in_ecosystem');
        return;
      }

      if (result.kind === 'error') {
        if (result.code === 'aborted') return;
        setCanTryCloudBoost(
          mode === 'ecosystem' &&
            ringBufferRef.current.durationMs >= TIER2_MIN_CLOUD_BOOST_AUDIO_MS
        );
        setError({ code: result.code, message: result.message });
        setState('error');
        return;
      }

      // `no_speech` -> clean `no_match` with 1-tap `Try Cloud Boost` if audio still buffered
      setCanTryCloudBoost(
        mode === 'ecosystem' &&
          ringBufferRef.current.durationMs >= TIER2_MIN_CLOUD_BOOST_AUDIO_MS
      );
      setCandidates([]);
      setState('no_match');
    },
    [clearTimers, handleLockedCoordinates, postToWorker, releaseMicImmediate]
  );

  const finalizeUnmatchedOrAmbiguous = useCallback(
    async (sessionId: string, rawCoords: IdentifyCandidateCoordinate[]) => {
      if (activeSessionIdRef.current !== sessionId) return;
      if (tier2InFlightRef.current) return;
      clearTimers();
      await releaseMicImmediate();

      const coordsToResolve = rawCoords.length > 0 ? rawCoords : latestCoordsRef.current;
      if (coordsToResolve.length > 0) {
        try {
          const verified = await resolveVerifiedMushafCandidates(coordsToResolve);
          if (activeSessionIdRef.current !== sessionId) return;
          if (verified.length > 0) {
            ringBufferRef.current.clear();
            setCanTryCloudBoost(false);
            setCandidates(verified);
            setState('ambiguous');
            return;
          }
        } catch {
          // fall through
        }
      }

      // Escalate to Tier 2 automatically if sufficient speech was captured
      if (ringBufferRef.current.speechDurationMs >= TIER2_MIN_MANUAL_STOP_SPEECH_MS) {
        await runTier2Waterfall(sessionId, 'ecosystem');
        return;
      }

      if (activeSessionIdRef.current !== sessionId) return;
      setCanTryCloudBoost(ringBufferRef.current.durationMs >= TIER2_MIN_CLOUD_BOOST_AUDIO_MS);
      setCandidates([]);
      setState('no_match');
    },
    [clearTimers, releaseMicImmediate, runTier2Waterfall]
  );

  const beginAudioListening = useCallback(
    async (sessionId: string) => {
      if (activeSessionIdRef.current !== sessionId) return;

      try {
        const capture = await startMicCapture({
          pauseExternalAudio: onPauseRef.current,
          requestWakeLock: wakeLockRef.current,
          onFrame: (pcm16Buffer, rms) => {
            if (activeSessionIdRef.current !== sessionId) return;
            rmsRef.current = rms;
            const now = Date.now();
            if (rms >= SILENCE_RMS_THRESHOLD) {
              lastNonSilentAtRef.current = now;
            }
            if (now - lastRmsUiUpdateRef.current >= 90) {
              lastRmsUiUpdateRef.current = now;
              setRmsLevel(rms);
            }

            // Copy into rolling 8s PCM16 ring buffer BEFORE transferring ArrayBuffer to Worker
            ringBufferRef.current.push(new Int16Array(pcm16Buffer), rms);

            postToWorker(
              {
                type: 'AUDIO_FRAME',
                sessionId,
                pcm16: pcm16Buffer,
                sampleRate: 16000,
              },
              [pcm16Buffer]
            );
          },
          onVisibilityInterrupt: () => {
            if (activeSessionIdRef.current === sessionId) {
              clearTimers();
              abortTier2Request();
              ringBufferRef.current.clear();
              postToWorker({ type: 'STOP_SESSION', sessionId });
              activeSessionIdRef.current = null;
              setState('idle');
            }
          },
        });

        if (activeSessionIdRef.current !== sessionId) {
          await capture.stop();
          return;
        }

        micRef.current = capture;
        const now = Date.now();
        listeningStartedAtRef.current = now;
        lastNonSilentAtRef.current = now;
        setElapsedMs(0);
        setSilenceWarning(false);
        setSoftTimeoutReached(false);
        setState('listening');

        tickIntervalRef.current = setInterval(() => {
          if (activeSessionIdRef.current !== sessionId) return;
          const currentNow = Date.now();
          setElapsedMs(currentNow - listeningStartedAtRef.current);
          const silentFor = currentNow - lastNonSilentAtRef.current;
          setSilenceWarning(silentFor >= SILENCE_WARN_AFTER_MS);
        }, 250);

        // Seamless Phase 2 Waterfall: at 6.5s, if Tier 1 hasn't locked and has no strong Quran
        // narrowing candidates, seamlessly escalate buffered 6.5s audio to Tier 2
        waterfallTimerRef.current = setTimeout(() => {
          if (activeSessionIdRef.current !== sessionId) return;
          if (stateRef.current !== 'listening' && stateRef.current !== 'narrowing') return;

          const topScore = latestCoordsRef.current[0]?.score ?? 0;
          const hasStrongQuranNarrowing = stateRef.current === 'narrowing' && topScore >= 0.55;
          if (!hasStrongQuranNarrowing && ringBufferRef.current.speechDurationMs >= 2000) {
            void runTier2Waterfall(sessionId, 'ecosystem');
          }
        }, TIER2_WATERFALL_TRIGGER_MS);

        softTimerRef.current = setTimeout(() => {
          if (activeSessionIdRef.current !== sessionId) return;
          if (stateRef.current !== 'listening' && stateRef.current !== 'narrowing') return;
          setSoftTimeoutReached(true);
          setState((prev) => (prev === 'listening' ? 'narrowing' : prev));
        }, SOFT_TIMEOUT_MS);

        hardTimerRef.current = setTimeout(() => {
          if (activeSessionIdRef.current !== sessionId) return;
          if (stateRef.current !== 'listening' && stateRef.current !== 'narrowing') return;
          void releaseMicImmediate();
          postToWorker({ type: 'STOP_SESSION', sessionId });
          setTimeout(() => {
            if (
              activeSessionIdRef.current === sessionId &&
              (stateRef.current === 'listening' || stateRef.current === 'narrowing')
            ) {
              void finalizeUnmatchedOrAmbiguous(sessionId, latestCoordsRef.current);
            }
          }, 900);
        }, HARD_TIMEOUT_MS);
      } catch (err) {
        if (activeSessionIdRef.current !== sessionId) return;
        clearTimers();
        ringBufferRef.current.clear();
        postToWorker({ type: 'STOP_SESSION', sessionId });
        const info: IdentifyErrorInfo =
          err instanceof MicCaptureError
            ? { code: err.code, message: err.message }
            : {
                code: 'mic_unavailable',
                message: 'Could not access the microphone. Check browser permissions and try again.',
              };
        setError(info);
        setState('error');
      }
    },
    [
      abortTier2Request,
      clearTimers,
      finalizeUnmatchedOrAmbiguous,
      postToWorker,
      releaseMicImmediate,
      runTier2Waterfall,
    ]
  );

  const ensureWorker = useCallback((): Worker => {
    if (workerRef.current) return workerRef.current;

    if (typeof Worker === 'undefined') {
      throw new Error('Web Workers are not supported in this browser.');
    }

    const workerUrl = resolveIdentifyWorkerUrl();
    const worker = new Worker(workerUrl, { type: 'module' });

    worker.onmessage = (event: MessageEvent<IdentifyWorkerOutMessage>) => {
      const msg = event.data;
      if (!msg) return;

      if (msg.type === 'MODEL_PROGRESS') {
        setDownloadProgress({
          fraction: msg.fraction,
          phase: msg.phase,
          loadedBytes: msg.loadedBytes,
          totalBytes: msg.totalBytes,
          fromCache: msg.fromCache,
        });
        if (!msg.fromCache && stateRef.current !== 'downloading_model') {
          setState('downloading_model');
        }
        return;
      }

      if (msg.type === 'READY') {
        if (msg.sessionId !== activeSessionIdRef.current) return;
        setModelCachedHint(true);
        setDownloadProgress(null);
        void beginAudioListening(msg.sessionId);
        return;
      }

      if (msg.type === 'CANDIDATES_UPDATE') {
        if (msg.sessionId !== activeSessionIdRef.current) return;
        if (stateRef.current !== 'listening' && stateRef.current !== 'narrowing') return;
        if (msg.candidates.length > 0) {
          latestCoordsRef.current = msg.candidates;
        }
        if (msg.state === 'locked' && msg.candidates.length > 0) {
          void handleLockedCoordinates(msg.sessionId, msg.candidates);
          return;
        }
        if (msg.state === 'narrowing' && stateRef.current === 'listening') {
          setState('narrowing');
        }
        return;
      }

      if (msg.type === 'SESSION_ENDED') {
        if (msg.sessionId !== activeSessionIdRef.current) return;
        if (stateRef.current === 'listening' || stateRef.current === 'narrowing') {
          void finalizeUnmatchedOrAmbiguous(msg.sessionId, msg.candidates);
        }
        return;
      }

      if (msg.type === 'ERROR') {
        if (msg.sessionId && msg.sessionId !== activeSessionIdRef.current) return;
        if (msg.code === 'cancelled') return;
        clearTimers();
        abortTier2Request();
        ringBufferRef.current.clear();
        void releaseMicImmediate();
        setError({
          code: msg.code,
          message:
            msg.code === 'model_load_failed'
              ? 'Could not prepare the offline Quran recognizer. Check your internet connection for the one-time download and try again.'
              : msg.message,
        });
        setState('error');
      }
    };

    worker.onerror = () => {
      clearTimers();
      abortTier2Request();
      ringBufferRef.current.clear();
      void releaseMicImmediate();
      setError({
        code: 'worker_unavailable',
        message: 'The offline Quran recognizer worker could not start. Please reload and try again.',
      });
      setState('error');
    };

    workerRef.current = worker;
    return worker;
  }, [
    abortTier2Request,
    beginAudioListening,
    clearTimers,
    finalizeUnmatchedOrAmbiguous,
    handleLockedCoordinates,
    releaseMicImmediate,
  ]);

  const start = useCallback(async () => {
    clearTimers();
    abortTier2Request();
    ringBufferRef.current.clear();
    await releaseMicImmediate();

    const sessionId = createSessionId();
    activeSessionIdRef.current = sessionId;
    latestCoordsRef.current = [];
    setError(null);
    setLockedMatch(null);
    setCandidates([]);
    setMatchedTrack(null);
    setTrackHandoffPending(false);
    setNotInEcosystem(null);
    setCanTryCloudBoost(false);
    setSilenceWarning(false);
    setSoftTimeoutReached(false);
    setElapsedMs(0);

    if (onPauseRef.current) {
      try {
        await onPauseRef.current();
      } catch {
        // ignore
      }
    }

    prewarmVerifiedMushafStore();

    const cached = await checkModelCacheHint();
    if (activeSessionIdRef.current !== sessionId) return;
    setModelCachedHint(cached);

    if (!cached) {
      setDownloadProgress({
        fraction: 0,
        phase: 'reference',
        loadedBytes: 0,
        totalBytes: 0,
        fromCache: false,
      });
      setState('downloading_model');
    }

    try {
      ensureWorker();
    } catch (err) {
      setError({
        code: 'worker_unavailable',
        message:
          err instanceof Error ? err.message : 'Web Workers are not available in this browser.',
      });
      setState('error');
      return;
    }

    const configuredBase = resolveTilawaAssetBaseUrl();
    const wasmPaths = resolveOrtWasmPaths();

    postToWorker({
      type: 'INIT_AND_START',
      sessionId,
      config: {
        assetBaseUrl: configuredBase,
        wasmPaths,
        tier: TILAWA_MODEL_TIER,
        models: TILAWA_MODEL_SET,
        cacheName: TILAWA_CACHE_NAME,
        minLockConfidence: MIN_LOCK_CONFIDENCE,
        minRunnerUpMargin: MIN_RUNNER_UP_MARGIN,
      },
    });
  }, [abortTier2Request, clearTimers, ensureWorker, postToWorker, releaseMicImmediate]);

  const stopListening = useCallback(async () => {
    const sessionId = activeSessionIdRef.current;
    if (!sessionId) return;
    clearTimers();
    await releaseMicImmediate();

    if (stateRef.current === 'downloading_model') {
      postToWorker({ type: 'ABORT_DOWNLOAD' });
      ringBufferRef.current.clear();
      activeSessionIdRef.current = null;
      setDownloadProgress(null);
      setState('idle');
      return;
    }

    if (stateRef.current === 'listening' || stateRef.current === 'narrowing') {
      postToWorker({ type: 'STOP_SESSION', sessionId });

      // Manual Stop before 6.5s triggers Tier 2 immediately if >= 3.5s speech was captured
      // and Tier 1 has no strong Quran candidates
      if (
        latestCoordsRef.current.length === 0 &&
        ringBufferRef.current.speechDurationMs >= TIER2_MIN_MANUAL_STOP_SPEECH_MS
      ) {
        await runTier2Waterfall(sessionId, 'ecosystem');
        return;
      }

      setTimeout(() => {
        if (
          activeSessionIdRef.current === sessionId &&
          (stateRef.current === 'listening' || stateRef.current === 'narrowing')
        ) {
          void finalizeUnmatchedOrAmbiguous(sessionId, latestCoordsRef.current);
        }
      }, 650);
    }
  }, [clearTimers, finalizeUnmatchedOrAmbiguous, postToWorker, releaseMicImmediate, runTier2Waterfall]);

  const tryCloudBoost = useCallback(async () => {
    const sessionId = activeSessionIdRef.current ?? createSessionId();
    activeSessionIdRef.current = sessionId;
    if (ringBufferRef.current.durationMs < TIER2_MIN_CLOUD_BOOST_AUDIO_MS) {
      setCanTryCloudBoost(false);
      return;
    }
    setError(null);
    await runTier2Waterfall(sessionId, 'quran_cloud_boost');
  }, [runTier2Waterfall]);

  const cancelTrackHandoff = useCallback(() => {
    if (trackHandoffTimerRef.current) {
      clearTimeout(trackHandoffTimerRef.current);
      trackHandoffTimerRef.current = null;
    }
    setTrackHandoffPending(false);
  }, []);

  const playMatchedTrackNow = useCallback(
    (track?: LawaihMatchedTrack) => {
      const target = track ?? matchedTrack;
      if (!target) return;
      cancelTrackHandoff();
      if (onPlayTrackRef.current) {
        void onPlayTrackRef.current(
          target.id,
          Math.max(0, Math.floor(target.matched_ms / 1000))
        );
      }
    },
    [cancelTrackHandoff, matchedTrack]
  );

  const cancel = useCallback(async () => {
    const sessionId = activeSessionIdRef.current;
    activeSessionIdRef.current = null;
    clearTimers();
    abortTier2Request();
    ringBufferRef.current.clear();
    await releaseMicImmediate();

    if (stateRef.current === 'downloading_model') {
      postToWorker({ type: 'ABORT_DOWNLOAD' });
    } else if (sessionId) {
      postToWorker({ type: 'STOP_SESSION', sessionId });
    }

    latestCoordsRef.current = [];
    setDownloadProgress(null);
    setLockedMatch(null);
    setCandidates([]);
    setMatchedTrack(null);
    setTrackHandoffPending(false);
    setNotInEcosystem(null);
    setCanTryCloudBoost(false);
    setError(null);
    setSilenceWarning(false);
    setSoftTimeoutReached(false);
    setElapsedMs(0);
    setState('idle');
  }, [abortTier2Request, clearTimers, postToWorker, releaseMicImmediate]);

  const selectCandidate = useCallback(
    (candidate: VerifiedMushafCandidate) => {
      clearTimers();
      abortTier2Request();
      ringBufferRef.current.clear();
      activeSessionIdRef.current = null;
      void releaseMicImmediate();
      onNavigateRef.current({
        surah: candidate.surah,
        ayah: candidate.ayah,
        word: candidate.word,
      });
    },
    [abortTier2Request, clearTimers, releaseMicImmediate]
  );

  useEffect(() => {
    return () => {
      activeSessionIdRef.current = null;
      clearTimers();
      abortTier2Request();
      ringBufferRef.current.clear();
      void releaseMicImmediate();
      if (workerRef.current) {
        try {
          workerRef.current.postMessage({ type: 'DISPOSE' } satisfies IdentifyWorkerInMessage);
          workerRef.current.terminate();
        } catch {
          // ignore
        }
        workerRef.current = null;
      }
    };
  }, [abortTier2Request, clearTimers, releaseMicImmediate]);

  return {
    state,
    rmsLevel,
    rmsRef,
    elapsedMs,
    silenceWarning,
    softTimeoutReached,
    downloadProgress,
    lockedMatch,
    candidates,
    matchedTrack,
    trackHandoffPending,
    notInEcosystem,
    canTryCloudBoost,
    error,
    modelCachedHint,
    start,
    stopListening,
    tryCloudBoost,
    cancel,
    selectCandidate,
    cancelTrackHandoff,
    playMatchedTrackNow,
  };
}
