/**
 * Taffarus Unified Audio Identifier — Zero-Lag Microphone Capture Manager
 *
 * Guarantees:
 *  1. Calls `pauseExternalAudio()` BEFORE opening the microphone so Taffarus's player
 *     never feeds back into the microphone.
 *  2. Requests mono audio with `echoCancellation: false` and `noiseSuppression: false`
 *     (browser speech filters distort melodic Quranic Madd and Tajweed harmonics!) and
 *     `autoGainControl: true`.
 *  3. Runs resampling inside `AudioWorkletProcessor` (60fps main thread), with a clean
 *     `ScriptProcessorNode` fallback ONLY if `audioWorklet` is unavailable.
 *  4. Acquires optional Wake Lock while listening and releases it on stop.
 *  5. Strict Cleanup Guarantee: `stop()` is idempotent, synchronous for MediaStreamTrack
 *     release (OS mic indicator turns off instantaneously), disconnects all audio nodes,
 *     closes AudioContext, and removes `visibilitychange` listeners.
 */

import { TARGET_SAMPLE_RATE, WORKLET_FRAME_SAMPLES_16K } from '../config';
import type { IdentifyErrorCode } from '../types';
import {
  LinearPcm16Resampler,
  PCM16_WORKLET_PROCESSOR_NAME,
  createPcm16WorkletBlobUrl,
  type Pcm16WorkletFrameMessage,
} from './pcm16Worklet';

export class MicCaptureError extends Error {
  readonly code: IdentifyErrorCode;

  constructor(code: IdentifyErrorCode, message: string) {
    super(message);
    this.name = 'MicCaptureError';
    this.code = code;
  }
}

export interface StartMicCaptureOptions {
  /** Called BEFORE getUserMedia so host media players pause cleanly */
  pauseExternalAudio?: () => Promise<void> | void;
  /** Optional wake-lock hook from TadabburBridge */
  requestWakeLock?: () => Promise<() => void>;
  /** Receives each zero-copy 16 kHz mono Int16Array ArrayBuffer + normalized RMS (0..1) */
  onFrame: (pcm16Buffer: ArrayBuffer, rms: number) => void;
  /** Called if the user switches tabs/backgrounds the app and mic auto-stops */
  onVisibilityInterrupt?: () => void;
}

export interface ActiveMicCapture {
  readonly sampleRate: number;
  readonly usingWorklet: boolean;
  stop(): Promise<void>;
}

/**
 * Exact MediaTrackConstraints preserving melodic Quranic Madd & Tajweed harmonics.
 */
export const QURAN_MIC_CONSTRAINTS: MediaStreamConstraints = {
  audio: {
    channelCount: 1,
    echoCancellation: false,
    noiseSuppression: false,
    autoGainControl: true,
  },
  video: false,
};

function mapGetUserMediaError(err: unknown): MicCaptureError {
  const name = err instanceof Error ? err.name : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (typeof window !== 'undefined' && window.isSecureContext === false) {
    return new MicCaptureError(
      'insecure_context',
      'Microphone access requires a secure HTTPS connection.'
    );
  }
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError' || name === 'SecurityError') {
    return new MicCaptureError(
      'mic_denied',
      'Microphone permission was denied. Allow microphone access in your browser settings to identify recitations.'
    );
  }
  return new MicCaptureError(
    'mic_unavailable',
    msg || 'No working microphone was found on this device.'
  );
}

/**
 * Opens the microphone, wires the 16 kHz mono PCM16 AudioWorklet (or ScriptProcessor fallback),
 * and returns an `ActiveMicCapture` handle with guaranteed instant track release on `stop()`.
 */
export async function startMicCapture(options: StartMicCaptureOptions): Promise<ActiveMicCapture> {
  const { pauseExternalAudio, requestWakeLock, onFrame, onVisibilityInterrupt } = options;

  // 1. Always pause any active Taffarus / Mushaf audio before activating the mic
  if (pauseExternalAudio) {
    try {
      await pauseExternalAudio();
    } catch {
      // Proceed even if external audio was already idle
    }
  }

  if (typeof window === 'undefined' || typeof navigator === 'undefined') {
    throw new MicCaptureError('mic_unavailable', 'Microphone capture is unavailable in this environment.');
  }
  if (window.isSecureContext === false) {
    throw new MicCaptureError(
      'insecure_context',
      'Microphone access requires a secure HTTPS connection.'
    );
  }
  if (!navigator.mediaDevices || typeof navigator.mediaDevices.getUserMedia !== 'function') {
    throw new MicCaptureError(
      'mic_unavailable',
      'This browser does not support microphone capture.'
    );
  }

  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getUserMedia(QURAN_MIC_CONSTRAINTS);
  } catch (err) {
    throw mapGetUserMediaError(err);
  }

  const AudioCtxCtor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;

  if (!AudioCtxCtor) {
    stream.getTracks().forEach((t) => t.stop());
    throw new MicCaptureError('mic_unavailable', 'Web Audio API is unavailable in this browser.');
  }

  const ctx = new AudioCtxCtor();
  let stopped = false;
  let releaseWakeLock: (() => void) | null = null;
  let sourceNode: MediaStreamAudioSourceNode | null = null;
  let workletNode: AudioWorkletNode | null = null;
  let scriptNode: ScriptProcessorNode | null = null;
  let muteGain: GainNode | null = null;
  let usingWorklet = false;

  const releaseAllResources = async (): Promise<void> => {
    if (stopped) return;
    stopped = true;

    // 1. Immediately stop every MediaStreamTrack synchronously so OS mic indicator disappears < 100ms
    try {
      stream.getTracks().forEach((track) => {
        try {
          track.stop();
        } catch {
          // ignore
        }
      });
    } catch {
      // ignore
    }

    // 2. Detach visibility listener
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    }

    // 3. Disconnect AudioWorklet / ScriptProcessor / Gain / Source
    if (workletNode) {
      try {
        workletNode.port.onmessage = null;
        workletNode.port.postMessage({ type: 'STOP' });
        workletNode.disconnect();
      } catch {
        // ignore
      }
      workletNode = null;
    }

    if (scriptNode) {
      try {
        scriptNode.onaudioprocess = null;
        scriptNode.disconnect();
      } catch {
        // ignore
      }
      scriptNode = null;
    }

    if (sourceNode) {
      try {
        sourceNode.disconnect();
      } catch {
        // ignore
      }
      sourceNode = null;
    }

    if (muteGain) {
      try {
        muteGain.disconnect();
      } catch {
        // ignore
      }
      muteGain = null;
    }

    // 4. Release Wake Lock if acquired
    if (releaseWakeLock) {
      const fn = releaseWakeLock;
      releaseWakeLock = null;
      try {
        fn();
      } catch {
        // ignore
      }
    }

    // 5. Close AudioContext
    try {
      if (ctx.state !== 'closed') {
        await ctx.close();
      }
    } catch {
      // ignore
    }
  };

  const handleVisibilityChange = () => {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
      void releaseAllResources();
      onVisibilityInterrupt?.();
    }
  };

  try {
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }

    sourceNode = ctx.createMediaStreamSource(stream);
    muteGain = ctx.createGain();
    muteGain.gain.value = 0;

    const canUseWorklet =
      typeof AudioWorkletNode !== 'undefined' &&
      Boolean(ctx.audioWorklet) &&
      typeof ctx.audioWorklet.addModule === 'function';

    if (canUseWorklet) {
      let blobUrl: string | null = null;
      try {
        blobUrl = createPcm16WorkletBlobUrl();
        await ctx.audioWorklet.addModule(blobUrl);
        workletNode = new AudioWorkletNode(ctx, PCM16_WORKLET_PROCESSOR_NAME, {
          numberOfInputs: 1,
          numberOfOutputs: 1,
          channelCount: 1,
          processorOptions: {
            targetSampleRate: TARGET_SAMPLE_RATE,
            frameSize: WORKLET_FRAME_SAMPLES_16K,
          },
        });
        workletNode.port.onmessage = (event: MessageEvent<Pcm16WorkletFrameMessage>) => {
          if (stopped) return;
          const payload = event.data;
          if (payload && payload.pcm16 instanceof ArrayBuffer) {
            onFrame(payload.pcm16, payload.rms);
          }
        };
        sourceNode.connect(workletNode);
        workletNode.connect(muteGain);
        muteGain.connect(ctx.destination);
        usingWorklet = true;
      } catch {
        // Fall back cleanly to ScriptProcessorNode below if AudioWorklet registration fails
        workletNode = null;
        usingWorklet = false;
      } finally {
        if (blobUrl) {
          try {
            URL.revokeObjectURL(blobUrl);
          } catch {
            // ignore
          }
        }
      }
    }

    if (!usingWorklet) {
      // ScriptProcessorNode fallback ONLY when AudioWorklet is unavailable
      const fallbackResampler = new LinearPcm16Resampler(
        ctx.sampleRate,
        TARGET_SAMPLE_RATE,
        WORKLET_FRAME_SAMPLES_16K
      );
      scriptNode = ctx.createScriptProcessor(4096, 1, 1);
      scriptNode.onaudioprocess = (ev: AudioProcessingEvent) => {
        if (stopped) return;
        const input = ev.inputBuffer.getChannelData(0);
        const frames = fallbackResampler.push(input);
        for (const frame of frames) {
          onFrame(frame.pcm16.buffer as ArrayBuffer, frame.rms);
        }
      };
      sourceNode.connect(scriptNode);
      scriptNode.connect(muteGain);
      muteGain.connect(ctx.destination);
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    // Optional screen wake-lock while listening (non-fatal if unsupported)
    if (requestWakeLock) {
      try {
        releaseWakeLock = await requestWakeLock();
      } catch {
        releaseWakeLock = null;
      }
    } else if (
      typeof navigator !== 'undefined' &&
      'wakeLock' in navigator &&
      typeof (navigator as unknown as { wakeLock?: { request?: (t: string) => Promise<{ release: () => Promise<void> }> } }).wakeLock?.request === 'function'
    ) {
      try {
        const sentinel = await (
          navigator as unknown as { wakeLock: { request: (t: string) => Promise<{ release: () => Promise<void> }> } }
        ).wakeLock.request('screen');
        releaseWakeLock = () => {
          void sentinel.release().catch(() => {});
        };
      } catch {
        releaseWakeLock = null;
      }
    }
  } catch (err) {
    await releaseAllResources();
    throw mapGetUserMediaError(err);
  }

  return {
    sampleRate: ctx.sampleRate,
    usingWorklet,
    stop: releaseAllResources,
  };
}
