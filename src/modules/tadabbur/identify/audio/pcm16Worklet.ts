/**
 * Taffarus Unified Audio Identifier — 16 kHz Mono PCM16 Resampling Worklet
 *
 * Runs off the main UI thread inside an AudioWorkletProcessor:
 *  - Linear-interpolation downsamples from hardware rate (44.1k / 48k / etc.) to exact 16,000 Hz mono.
 *  - Packs signed 16-bit PCM frames (~128 ms = 2048 samples @ 16 kHz) and transfers the
 *    ArrayBuffer zero-copy via `postMessage(payload, [pcm16.buffer])`.
 *  - Computes normalized RMS energy scalar (0..1) per frame for the calm acoustic ring.
 *
 * Also exports pure TypeScript resampling & RMS helpers (`LinearPcm16Resampler`,
 * `downsampleToPcm16`, `computeRmsEnergy`) for unit testing and for the ScriptProcessorNode
 * fallback when AudioWorklet is unavailable.
 */

import { TARGET_SAMPLE_RATE, WORKLET_FRAME_SAMPLES_16K } from '../config';

export const PCM16_WORKLET_PROCESSOR_NAME = 'lawaih-pcm16-16k-processor';

export interface Pcm16WorkletFrameMessage {
  pcm16: ArrayBuffer;
  rms: number;
  sampleRate: 16000;
}

/**
 * Computes normalized root-mean-square energy in [0, 1] for Float32 audio samples in [-1, 1].
 */
export function computeRmsEnergy(samples: ArrayLike<number>): number {
  const len = samples.length;
  if (len === 0) return 0;
  let sumSq = 0;
  for (let i = 0; i < len; i += 1) {
    const s = samples[i];
    sumSq += s * s;
  }
  const rms = Math.sqrt(sumSq / len);
  if (!Number.isFinite(rms) || rms < 0) return 0;
  return rms > 1 ? 1 : rms;
}

/**
 * Clamps a float sample in [-1, 1] and quantizes to signed 16-bit integer PCM.
 */
export function floatToInt16Sample(sample: number): number {
  const clamped = sample < -1 ? -1 : sample > 1 ? 1 : sample;
  return clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);
}

/**
 * Pure one-shot linear-interpolation resampler to 16 kHz mono signed Int16Array.
 */
export function downsampleToPcm16(
  input: Float32Array,
  inputSampleRate: number,
  targetSampleRate: number = TARGET_SAMPLE_RATE
): Int16Array {
  if (input.length === 0 || inputSampleRate <= 0 || targetSampleRate <= 0) {
    return new Int16Array(0);
  }
  if (inputSampleRate === targetSampleRate) {
    const direct = new Int16Array(input.length);
    for (let i = 0; i < input.length; i += 1) {
      direct[i] = floatToInt16Sample(input[i]);
    }
    return direct;
  }

  const ratio = inputSampleRate / targetSampleRate;
  const outLen = Math.max(0, Math.floor(input.length / ratio));
  const out = new Int16Array(outLen);

  for (let i = 0; i < outLen; i += 1) {
    const srcPos = i * ratio;
    const idx0 = Math.floor(srcPos);
    const idx1 = idx0 + 1 < input.length ? idx0 + 1 : idx0;
    const frac = srcPos - idx0;
    const interp = input[idx0] + (input[idx1] - input[idx0]) * frac;
    out[i] = floatToInt16Sample(interp);
  }
  return out;
}

/**
 * Stateful streaming linear-interpolation downsampler that preserves fractional phase
 * across contiguous audio blocks and emits fixed-size 16 kHz Int16Array chunks + RMS.
 * Used by both unit tests and the ScriptProcessorNode fallback.
 */
export class LinearPcm16Resampler {
  private readonly ratio: number;
  private readonly frameSize: number;
  private carry: Float32Array = new Float32Array(0);
  private phase = 0;
  private outBuffer: Int16Array;
  private outFill = 0;
  private rmsSumSq = 0;
  private rmsCount = 0;

  constructor(
    inputSampleRate: number,
    targetSampleRate: number = TARGET_SAMPLE_RATE,
    frameSize: number = WORKLET_FRAME_SAMPLES_16K
  ) {
    if (inputSampleRate <= 0 || targetSampleRate <= 0) {
      throw new RangeError('Sample rates must be positive');
    }
    this.ratio = inputSampleRate / targetSampleRate;
    this.frameSize = Math.max(160, frameSize);
    this.outBuffer = new Int16Array(this.frameSize);
  }

  push(block: Float32Array): Array<{ pcm16: Int16Array; rms: number }> {
    const emitted: Array<{ pcm16: Int16Array; rms: number }> = [];
    if (block.length === 0) return emitted;

    // Combine leftover tail sample(s) from previous block for seamless linear interpolation
    let src: Float32Array;
    if (this.carry.length > 0) {
      src = new Float32Array(this.carry.length + block.length);
      src.set(this.carry, 0);
      src.set(block, this.carry.length);
    } else {
      src = block;
    }

    let pos = this.phase;
    const maxPos = src.length - 1;

    while (pos < maxPos) {
      const idx0 = Math.floor(pos);
      const frac = pos - idx0;
      const sample = src[idx0] + (src[idx0 + 1] - src[idx0]) * frac;

      this.rmsSumSq += sample * sample;
      this.rmsCount += 1;
      this.outBuffer[this.outFill] = floatToInt16Sample(sample);
      this.outFill += 1;

      if (this.outFill >= this.frameSize) {
        const rms = this.rmsCount > 0 ? Math.min(1, Math.sqrt(this.rmsSumSq / this.rmsCount)) : 0;
        emitted.push({ pcm16: this.outBuffer, rms });
        this.outBuffer = new Int16Array(this.frameSize);
        this.outFill = 0;
        this.rmsSumSq = 0;
        this.rmsCount = 0;
      }

      pos += this.ratio;
    }

    const keepFrom = Math.min(src.length - 1, Math.floor(pos));
    this.carry = src.slice(keepFrom);
    this.phase = pos - keepFrom;

    return emitted;
  }

  flush(): { pcm16: Int16Array; rms: number } | null {
    if (this.outFill === 0) return null;
    const slice = this.outBuffer.slice(0, this.outFill);
    const rms = this.rmsCount > 0 ? Math.min(1, Math.sqrt(this.rmsSumSq / this.rmsCount)) : 0;
    this.outFill = 0;
    this.rmsSumSq = 0;
    this.rmsCount = 0;
    return { pcm16: slice, rms };
  }
}

/**
 * Self-contained AudioWorkletProcessor JavaScript source registered via Blob URL.
 * Performs linear-interpolation resampling from `sampleRate` -> 16,000 Hz mono Int16
 * entirely on the audio rendering thread and transfers each frame's ArrayBuffer zero-copy.
 */
export const PCM16_WORKLET_SOURCE = `
class LawaihPcm16Processor extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const opts = (options && options.processorOptions) || {};
    this.targetRate = opts.targetSampleRate || ${TARGET_SAMPLE_RATE};
    this.frameSize = opts.frameSize || ${WORKLET_FRAME_SAMPLES_16K};
    this.ratio = sampleRate / this.targetRate;
    this.carry = null;
    this.phase = 0;
    this.outBuffer = new Int16Array(this.frameSize);
    this.outFill = 0;
    this.rmsSumSq = 0;
    this.rmsCount = 0;
    this.stopped = false;

    this.port.onmessage = (event) => {
      if (event.data && event.data.type === 'STOP') {
        this.stopped = true;
      }
    };
  }

  process(inputs) {
    if (this.stopped) return false;
    const input = inputs && inputs[0];
    const channel = input && input[0];
    if (!channel || channel.length === 0) return true;

    let src;
    if (this.carry && this.carry.length > 0) {
      src = new Float32Array(this.carry.length + channel.length);
      src.set(this.carry, 0);
      src.set(channel, this.carry.length);
    } else {
      src = channel;
    }

    let pos = this.phase;
    const maxPos = src.length - 1;

    while (pos < maxPos) {
      const idx0 = pos | 0;
      const frac = pos - idx0;
      const s = src[idx0] + (src[idx0 + 1] - src[idx0]) * frac;
      const clamped = s < -1 ? -1 : s > 1 ? 1 : s;

      this.rmsSumSq += clamped * clamped;
      this.rmsCount += 1;
      this.outBuffer[this.outFill++] =
        clamped < 0 ? Math.round(clamped * 32768) : Math.round(clamped * 32767);

      if (this.outFill >= this.frameSize) {
        const rms = this.rmsCount > 0 ? Math.min(1, Math.sqrt(this.rmsSumSq / this.rmsCount)) : 0;
        const frame = this.outBuffer;
        this.port.postMessage(
          { pcm16: frame.buffer, rms, sampleRate: this.targetRate },
          [frame.buffer]
        );
        this.outBuffer = new Int16Array(this.frameSize);
        this.outFill = 0;
        this.rmsSumSq = 0;
        this.rmsCount = 0;
      }

      pos += this.ratio;
    }

    const keepFrom = Math.min(src.length - 1, pos | 0);
    this.carry = src.slice(keepFrom);
    this.phase = pos - keepFrom;
    return true;
  }
}
registerProcessor('${PCM16_WORKLET_PROCESSOR_NAME}', LawaihPcm16Processor);
`;

export function createPcm16WorkletBlobUrl(): string {
  const blob = new Blob([PCM16_WORKLET_SOURCE], { type: 'application/javascript' });
  return URL.createObjectURL(blob);
}
