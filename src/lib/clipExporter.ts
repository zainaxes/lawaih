import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { LyricsPayload } from '../services/lyricsService';
import type { LamhatClip } from '../services/phase2Service';
import {
  drawClipFrame,
  ensureClipFontsLoaded,
  toImageCorsUrl,
  toSameOriginOrCorsUrl,
} from './clipFrameRenderer';

export interface FastExportInput {
  clip: LamhatClip;
  audioUrl: string;
  backdropVideoUrl?: string | null;
  backdropPosterUrl?: string | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation?: boolean;
  translationLang?: string;
  audioCtx?: AudioContext | null;
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

export function supportsWebCodecsMp4(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof OffscreenCanvas !== 'undefined' &&
    'VideoEncoder' in window &&
    'AudioEncoder' in window &&
    'VideoFrame' in window &&
    'AudioData' in window
  );
}

const VIDEO_CODEC_CANDIDATES = [
  'avc1.640028', // H.264 High Level 4.0
  'avc1.4D0028', // H.264 Main Level 4.0
  'avc1.4D001F', // H.264 Main Level 3.1
  'avc1.42E01F', // H.264 Baseline Level 3.1
] as const;

async function selectSupportedVideoConfig(
  width: number,
  height: number,
  framerate: number,
  bitrate: number
): Promise<VideoEncoderConfig> {
  const hwModes: HardwareAcceleration[] = ['prefer-hardware', 'no-preference'];
  for (const hardwareAcceleration of hwModes) {
    for (const codec of VIDEO_CODEC_CANDIDATES) {
      const candidate: VideoEncoderConfig = {
        codec,
        width,
        height,
        bitrate,
        framerate,
        hardwareAcceleration,
      };
      try {
        const res = await VideoEncoder.isConfigSupported(candidate);
        if (res.supported && res.config) {
          return res.config;
        }
      } catch {
        // try next candidate
      }
    }
  }
  throw new Error('WebCodecs H.264 Level 3.1+ encoder is unsupported on this device');
}

async function selectSupportedAudioConfig(
  channels: number,
  sampleRate: number
): Promise<{ config: AudioEncoderConfig; muxerCodec: 'aac' | 'opus' }> {
  const candidates: Array<{ codec: string; muxerCodec: 'aac' | 'opus' }> = [
    { codec: 'mp4a.40.2', muxerCodec: 'aac' },
    { codec: 'opus', muxerCodec: 'opus' },
  ];
  for (const item of candidates) {
    const candidate: AudioEncoderConfig = {
      codec: item.codec,
      numberOfChannels: channels,
      sampleRate,
      bitrate: 128_000,
    };
    try {
      const res = await AudioEncoder.isConfigSupported(candidate);
      if (res.supported && res.config) {
        return { config: res.config, muxerCodec: item.muxerCodec };
      }
    } catch {
      // try next audio codec
    }
  }
  throw new Error('Neither AAC nor Opus is supported by WebCodecs AudioEncoder');
}

const MAX_FULL_AUDIO_BYTES = 40 * 1024 * 1024;
const RANGE_THRESHOLD_BYTES = 16 * 1024 * 1024;

async function decodeClipAudioSlice(opts: {
  audioUrl: string;
  clipStart: number;
  durationSec: number;
  trackDurationSec?: number | null;
  providedAudioCtx?: AudioContext | null;
  signal?: AbortSignal;
}): Promise<{ decoded: AudioBuffer; relativeStartSec: number }> {
  const { audioUrl, clipStart, durationSec, trackDurationSec, providedAudioCtx, signal } = opts;
  const proxiedUrl = toSameOriginOrCorsUrl(audioUrl);

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const ownsCtx = !(providedAudioCtx && providedAudioCtx.state !== 'closed');
  const decodeCtx = ownsCtx ? new AudioCtx() : providedAudioCtx!;

  try {
    let totalBytes = 0;
    try {
      const headRes = await fetch(proxiedUrl, { method: 'HEAD', signal });
      if (headRes.ok) {
        totalBytes = Number(headRes.headers.get('content-length') || 0) || 0;
      }
    } catch {
      // ignore HEAD probe errors; proceed with GET
    }

    const knownDur = Number(trackDurationSec) || 0;
    if (totalBytes > RANGE_THRESHOLD_BYTES && knownDur > 30 && clipStart + durationSec <= knownDur + 10) {
      const padBeforeSec = 10;
      const padAfterSec = 10;
      const sliceStartSec = Math.max(0, clipStart - padBeforeSec);
      const sliceEndSec = Math.min(knownDur, clipStart + durationSec + padAfterSec);
      const startByte = Math.max(0, Math.floor((sliceStartSec / knownDur) * totalBytes) - 65536);
      const endByte = Math.min(totalBytes - 1, Math.ceil((sliceEndSec / knownDur) * totalBytes) + 65536);

      if (endByte > startByte && endByte - startByte <= 14 * 1024 * 1024) {
        try {
          const rangeRes = await fetch(proxiedUrl, {
            headers: { Range: `bytes=${startByte}-${endByte}` },
            signal,
          });
          if (rangeRes.status === 206) {
            const partialBuf = await rangeRes.arrayBuffer();
            const decoded = await decodeCtx.decodeAudioData(partialBuf.slice(0));
            const actualStartSec = (startByte / totalBytes) * knownDur;
            const relativeStartSec = Math.max(0, clipStart - actualStartSec);
            return { decoded, relativeStartSec };
          }
        } catch {
          // fall through to full fetch guard
        }
      }
    }

    if (totalBytes > MAX_FULL_AUDIO_BYTES) {
      throw new Error('Audio track too large for full RAM decode; falling back to streaming exporter');
    }

    const audioRes = await fetch(proxiedUrl, { signal });
    if (!audioRes.ok) throw new Error(`Audio fetch failed (${audioRes.status})`);
    const contentLen = Number(audioRes.headers.get('content-length') || 0) || 0;
    if (contentLen > MAX_FULL_AUDIO_BYTES) {
      throw new Error('Audio track exceeds safe memory limit; falling back to streaming exporter');
    }
    const audioBuf = await audioRes.arrayBuffer();
    if (audioBuf.byteLength > MAX_FULL_AUDIO_BYTES) {
      throw new Error('Audio payload exceeds safe memory limit');
    }
    const decoded = await decodeCtx.decodeAudioData(audioBuf.slice(0));
    return { decoded, relativeStartSec: clipStart };
  } finally {
    if (ownsCtx) {
      await decodeCtx.close().catch(() => {});
    }
  }
}

async function fetchImageBitmap(rawUrl: string | null | undefined, signal?: AbortSignal): Promise<ImageBitmap | null> {
  if (!rawUrl || typeof createImageBitmap === 'undefined') return null;
  try {
    const res = await fetch(toImageCorsUrl(rawUrl), { signal });
    if (!res.ok) return null;
    return await createImageBitmap(await res.blob());
  } catch {
    return null;
  }
}

/**
 * Hardware-accelerated offline WebCodecs + mp4-muxer 9:16 MP4 export (~1.5-3s).
 */
export async function exportFastWebCodecsMp4(opts: FastExportInput): Promise<{
  blob: Blob;
  filename: string;
  mimeType: string;
}> {
  const {
    clip,
    audioUrl,
    backdropVideoUrl,
    backdropPosterUrl,
    lyrics,
    activeCaption,
    showTranslation = true,
    translationLang,
    audioCtx: providedAudioCtx,
    onProgress,
    signal,
  } = opts;

  const W = 720;
  const H = 1280;
  const FPS = 30;
  const clipStart = Math.max(0, Number(clip.clip_start_sec) || 0);
  const rawEnd = Math.max(clipStart + 15, Number(clip.clip_end_sec) || clipStart + 20);
  const durationSec = Math.min(25, Math.max(15, rawEnd - clipStart));
  const totalFrames = Math.round(durationSec * FPS);

  onProgress?.(0.05);

  const [videoConfig, audioResult, bgPosterBitmap, coverBitmap] = await Promise.all([
    selectSupportedVideoConfig(W, H, FPS, 3_000_000),
    decodeClipAudioSlice({
      audioUrl,
      clipStart,
      durationSec,
      trackDurationSec: clip.duration_sec,
      providedAudioCtx,
      signal,
    }),
    fetchImageBitmap(backdropPosterUrl, signal),
    fetchImageBitmap(clip.artwork_url || clip.reciter_avatar_url, signal),
    ensureClipFontsLoaded({ clip, lyrics, activeCaption, translationLang }),
  ]);

  if (signal?.aborted) throw new Error('Export cancelled');

  const { decoded, relativeStartSec } = audioResult;
  const sampleRate = decoded.sampleRate;
  const channels = Math.min(2, decoded.numberOfChannels || 1);
  const startSample = Math.min(Math.max(0, decoded.length - 1), Math.floor(relativeStartSec * sampleRate));
  const sliceSamples = Math.min(decoded.length - startSample, Math.floor(durationSec * sampleRate));

  const { config: audioConfig, muxerCodec } = await selectSupportedAudioConfig(channels, sampleRate);

  let bgVideoEl: HTMLVideoElement | null = null;
  if (backdropVideoUrl && typeof document !== 'undefined') {
    bgVideoEl = await new Promise<HTMLVideoElement | null>((resolve) => {
      const v = document.createElement('video');
      v.crossOrigin = 'anonymous';
      v.muted = true;
      v.playsInline = true;
      v.preload = 'auto';
      const t = window.setTimeout(() => resolve(null), 4500);
      v.oncanplay = () => {
        window.clearTimeout(t);
        resolve(v);
      };
      v.onerror = () => {
        window.clearTimeout(t);
        resolve(null);
      };
      v.src = toSameOriginOrCorsUrl(backdropVideoUrl);
      v.load();
    });
  }

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: W, height: H },
    audio: { codec: muxerCodec, numberOfChannels: channels, sampleRate },
    fastStart: 'in-memory',
  });

  let encoderError: Error | null = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  videoEncoder.configure(videoConfig);

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => {
      encoderError = err instanceof Error ? err : new Error(String(err));
    },
  });
  audioEncoder.configure(audioConfig);

  const frameChunkSize = 1024;
  for (let offset = 0; offset < sliceSamples; offset += frameChunkSize) {
    if (signal?.aborted) throw new Error('Export cancelled');
    if (encoderError) throw encoderError;
    const len = Math.min(frameChunkSize, sliceSamples - offset);
    const planar = new Float32Array(len * channels);
    for (let ch = 0; ch < channels; ch += 1) {
      const channelData = decoded.getChannelData(ch);
      planar.set(channelData.subarray(startSample + offset, startSample + offset + len), ch * len);
    }
    const audioData = new AudioData({
      format: 'f32-planar',
      sampleRate,
      numberOfFrames: len,
      numberOfChannels: channels,
      timestamp: Math.round((offset / sampleRate) * 1_000_000),
      data: planar,
    });
    audioEncoder.encode(audioData);
    audioData.close();
  }

  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('OffscreenCanvas 2D unavailable');

  const bgDur =
    bgVideoEl && Number.isFinite(bgVideoEl.duration) && bgVideoEl.duration > 1 ? bgVideoEl.duration : 14;

  try {
    for (let f = 0; f < totalFrames; f += 1) {
      if (signal?.aborted) throw new Error('Export cancelled');
      if (encoderError) throw encoderError;
      const elapsedSec = f / FPS;
      if (bgVideoEl) {
        const targetBgTime = elapsedSec % bgDur;
        if (Math.abs(bgVideoEl.currentTime - targetBgTime) > 0.04) {
          bgVideoEl.currentTime = targetBgTime;
          await new Promise<void>((r) => {
            const t = window.setTimeout(r, 40);
            bgVideoEl!.onseeked = () => {
              window.clearTimeout(t);
              r();
            };
          });
        }
      }

      drawClipFrame({
        ctx,
        W,
        H,
        clip,
        clipTimeSec: clipStart + elapsedSec,
        elapsedSec,
        renderDurationSec: durationSec,
        backdropVideo: bgVideoEl,
        backdropPosterImg: bgPosterBitmap,
        coverImg: coverBitmap,
        lyrics,
        activeCaption,
        showTranslation,
        translationLang,
      });

      const vf = new VideoFrame(canvas, { timestamp: Math.round(elapsedSec * 1_000_000) });
      videoEncoder.encode(vf, { keyFrame: f % 60 === 0 });
      vf.close();

      if (f % 15 === 0) {
        onProgress?.(0.15 + 0.8 * (f / totalFrames));
        await new Promise((r) => setTimeout(r, 0));
      }
    }

    if (encoderError) throw encoderError;
    await videoEncoder.flush();
    await audioEncoder.flush();
    if (encoderError) throw encoderError;
    muxer.finalize();
  } finally {
    try {
      if (videoEncoder.state !== 'closed') videoEncoder.close();
    } catch {
      // ignore
    }
    try {
      if (audioEncoder.state !== 'closed') audioEncoder.close();
    } catch {
      // ignore
    }
    if (bgVideoEl) {
      bgVideoEl.removeAttribute('src');
      bgVideoEl.load();
    }
    bgPosterBitmap?.close?.();
    coverBitmap?.close?.();
  }

  const { buffer } = muxer.target;
  const safeSlug = clip.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);

  onProgress?.(1);
  return {
    blob: new Blob([buffer], { type: 'video/mp4' }),
    filename: `lawaih-${safeSlug || 'clip'}.mp4`,
    mimeType: 'video/mp4',
  };
}
