/**
 * Taffarus Unified Audio Identifier — Zero-Conflict Rolling PCM16 Audio Ring Buffer
 *
 * Reuses the exact 16 kHz mono Int16Array frames emitted by Phase 1's `pcm16Worklet.ts`
 * without opening a second microphone stream or MediaRecorder (which breaks on Android/iOS
 * WebViews while AudioWorklet holds the microphone).
 *
 * Memory & Privacy Guarantees:
 *  - Fixed 8-second circular buffer: 128,000 Int16 samples = 256 KB RAM.
 *  - Encodes to a clean 16 kHz mono 16-bit PCM WAV Blob (<= 256,044 bytes < 260 KB) in < 5ms.
 *  - Optional lightweight 2nd-order Butterworth 300 Hz - 3400 Hz voice band-pass filter
 *    improves Whisper transcription accuracy on noisy car / Masjid speaker recordings.
 *  - Strict Memory Wipe: `clear()` immediately zeros all samples in RAM.
 */

import { RING_BUFFER_MAX_SAMPLES, SILENCE_RMS_THRESHOLD, TARGET_SAMPLE_RATE } from '../config';

export interface EncodeWavOptions {
  /** Apply lightweight 300 Hz - 3400 Hz voice band-pass filter before WAV encoding (default: true) */
  applyVoiceBandpass?: boolean;
  /** Sample rate in Hz (default: 16000) */
  sampleRate?: number;
}

interface BiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function designHighPassBiquad(sampleRate: number, cutoffHz: number): BiquadCoeffs {
  const omega = (2 * Math.PI * cutoffHz) / sampleRate;
  const cosW = Math.cos(omega);
  const sinW = Math.sin(omega);
  const q = Math.SQRT1_2;
  const alpha = sinW / (2 * q);

  const a0 = 1 + alpha;
  return {
    b0: (1 + cosW) / (2 * a0),
    b1: -(1 + cosW) / a0,
    b2: (1 + cosW) / (2 * a0),
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha) / a0,
  };
}

function designLowPassBiquad(sampleRate: number, cutoffHz: number): BiquadCoeffs {
  const omega = (2 * Math.PI * cutoffHz) / sampleRate;
  const cosW = Math.cos(omega);
  const sinW = Math.sin(omega);
  const q = Math.SQRT1_2;
  const alpha = sinW / (2 * q);

  const a0 = 1 + alpha;
  return {
    b0: (1 - cosW) / (2 * a0),
    b1: (1 - cosW) / a0,
    b2: (1 - cosW) / (2 * a0),
    a1: (-2 * cosW) / a0,
    a2: (1 - alpha) / a0,
  };
}

function applyBiquadInPlace(samples: Float32Array, c: BiquadCoeffs): void {
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  const { b0, b1, b2, a1, a2 } = c;
  for (let i = 0; i < samples.length; i += 1) {
    const x0 = samples[i];
    const y0 = b0 * x0 + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x0;
    y2 = y1;
    y1 = y0;
    samples[i] = y0;
  }
}

/**
 * Applies a fast 300 Hz - 3400 Hz voice band-pass filter to PCM16 samples and returns
 * a freshly allocated filtered `Int16Array`.
 */
export function applyVoiceBandpassFilter(
  pcm16: Int16Array,
  sampleRate: number = TARGET_SAMPLE_RATE
): Int16Array {
  if (pcm16.length === 0) return new Int16Array(0);

  const floatBuf = new Float32Array(pcm16.length);
  for (let i = 0; i < pcm16.length; i += 1) {
    floatBuf[i] = pcm16[i] / 32768;
  }

  const nyquist = sampleRate * 0.5;
  const hpHz = Math.min(300, nyquist * 0.4);
  const lpHz = Math.min(3400, nyquist * 0.9);

  if (hpHz > 0 && hpHz < lpHz) {
    applyBiquadInPlace(floatBuf, designHighPassBiquad(sampleRate, hpHz));
    applyBiquadInPlace(floatBuf, designLowPassBiquad(sampleRate, lpHz));
  }

  const out = new Int16Array(pcm16.length);
  for (let i = 0; i < floatBuf.length; i += 1) {
    const s = Math.max(-1, Math.min(1, floatBuf[i]));
    out[i] = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
  }
  return out;
}

/**
 * Pure encoder: converts 16 kHz mono signed Int16 PCM into a standards-compliant
 * 44-byte RIFF/WAVE header + PCM16 byte array (`<= 256,044` bytes for 8s at 16 kHz).
 */
export function encodePcm16ToWavBytes(
  pcm16: Int16Array,
  options: EncodeWavOptions = {}
): Uint8Array {
  const sampleRate = options.sampleRate ?? TARGET_SAMPLE_RATE;
  const processed =
    options.applyVoiceBandpass !== false
      ? applyVoiceBandpassFilter(pcm16, sampleRate)
      : pcm16;

  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = sampleRate * numChannels * (bitsPerSample / 8);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const dataByteLength = processed.length * 2;
  const wavBytes = new Uint8Array(44 + dataByteLength);
  const view = new DataView(wavBytes.buffer);

  // "RIFF"
  view.setUint8(0, 0x52);
  view.setUint8(1, 0x49);
  view.setUint8(2, 0x46);
  view.setUint8(3, 0x46);
  view.setUint32(4, 36 + dataByteLength, true);

  // "WAVE"
  view.setUint8(8, 0x57);
  view.setUint8(9, 0x41);
  view.setUint8(10, 0x56);
  view.setUint8(11, 0x45);

  // "fmt "
  view.setUint8(12, 0x66);
  view.setUint8(13, 0x6d);
  view.setUint8(14, 0x74);
  view.setUint8(15, 0x20);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);

  // "data"
  view.setUint8(36, 0x64);
  view.setUint8(37, 0x61);
  view.setUint8(38, 0x74);
  view.setUint8(39, 0x61);
  view.setUint32(40, dataByteLength, true);

  let offset = 44;
  for (let i = 0; i < processed.length; i += 1) {
    view.setInt16(offset, processed[i], true);
    offset += 2;
  }

  return wavBytes;
}

/**
 * In-memory fixed-capacity circular ring buffer holding up to 8 seconds (128,000 samples)
 * of 16 kHz mono Int16 audio (`256 KB` RAM).
 */
export class Pcm16RingBuffer {
  private readonly capacity: number;
  private readonly sampleRate: number;
  private readonly ring: Int16Array;
  private writeIndex = 0;
  private filled = 0;
  private nonSilentSamples = 0;

  constructor(
    maxSamples: number = RING_BUFFER_MAX_SAMPLES,
    sampleRate: number = TARGET_SAMPLE_RATE
  ) {
    this.capacity = Math.max(1600, Math.floor(maxSamples));
    this.sampleRate = sampleRate;
    this.ring = new Int16Array(this.capacity);
  }

  push(frame: Int16Array, frameRms?: number): void {
    const len = frame.length;
    if (len === 0) return;

    if (frameRms === undefined || frameRms >= SILENCE_RMS_THRESHOLD) {
      this.nonSilentSamples += len;
    }

    if (len >= this.capacity) {
      this.ring.set(frame.subarray(len - this.capacity), 0);
      this.writeIndex = 0;
      this.filled = this.capacity;
      return;
    }

    const firstChunk = Math.min(len, this.capacity - this.writeIndex);
    this.ring.set(frame.subarray(0, firstChunk), this.writeIndex);
    const remaining = len - firstChunk;
    if (remaining > 0) {
      this.ring.set(frame.subarray(firstChunk), 0);
    }

    this.writeIndex = (this.writeIndex + len) % this.capacity;
    this.filled = Math.min(this.capacity, this.filled + len);
  }

  get length(): number {
    return this.filled;
  }

  get durationMs(): number {
    return Math.round((this.filled / this.sampleRate) * 1000);
  }

  get speechDurationMs(): number {
    return Math.round((this.nonSilentSamples / this.sampleRate) * 1000);
  }

  snapshotPcm16(): Int16Array {
    if (this.filled === 0) return new Int16Array(0);
    const out = new Int16Array(this.filled);
    if (this.filled < this.capacity) {
      out.set(this.ring.subarray(0, this.filled), 0);
      return out;
    }
    const tailLen = this.capacity - this.writeIndex;
    out.set(this.ring.subarray(this.writeIndex), 0);
    if (this.writeIndex > 0) {
      out.set(this.ring.subarray(0, this.writeIndex), tailLen);
    }
    return out;
  }

  toWavBytes(options: EncodeWavOptions = {}): Uint8Array {
    const pcm = this.snapshotPcm16();
    return encodePcm16ToWavBytes(pcm, {
      sampleRate: this.sampleRate,
      applyVoiceBandpass: options.applyVoiceBandpass ?? true,
    });
  }

  toWavBlob(options: EncodeWavOptions = {}): Blob {
    const bytes = this.toWavBytes(options);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    return new Blob([copy.buffer], { type: 'audio/wav' });
  }

  /** Strict Memory Wipe: zeros every sample in RAM and resets counters immediately. */
  clear(): void {
    this.ring.fill(0);
    this.writeIndex = 0;
    this.filled = 0;
    this.nonSilentSamples = 0;
  }
}
