import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import type { LyricsPayload, SyncedLyricLine } from '../services/lyricsService';
import type { LamhatClip } from '../services/phase2Service';

export interface FastExportInput {
  clip: LamhatClip;
  audioUrl: string;
  backdropVideoUrl?: string | null;
  backdropPosterUrl?: string | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation?: boolean;
  translationLang?: string;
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

function findLineAtSec(payload: LyricsPayload | null | undefined, sec: number): SyncedLyricLine | null {
  if (!payload?.lines?.length) return null;
  for (let i = payload.lines.length - 1; i >= 0; i -= 1) {
    if (sec >= payload.lines[i].start - 0.15) return payload.lines[i];
  }
  return payload.lines[0];
}

function wrapText(
  ctx: OffscreenCanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    const test = cur ? `${cur} ${w}` : w;
    if (ctx.measureText(test).width <= maxWidth) cur = test;
    else {
      if (cur) lines.push(cur);
      cur = w;
      if (lines.length >= maxLines) break;
    }
  }
  if (cur && lines.length < maxLines) lines.push(cur);
  return lines;
}

function drawClipCanvasFrame(opts: {
  ctx: OffscreenCanvasRenderingContext2D;
  W: number;
  H: number;
  clip: LamhatClip;
  clipTimeSec: number;
  elapsedSec: number;
  renderDurationSec: number;
  bgBitmap: ImageBitmap | HTMLVideoElement | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation: boolean;
  translationLang?: string;
}) {
  const {
    ctx,
    W,
    H,
    clip,
    clipTimeSec,
    elapsedSec,
    renderDurationSec,
    bgBitmap,
    lyrics,
    activeCaption,
    showTranslation,
    translationLang,
  } = opts;
  const scale = W / 1080;

  ctx.fillStyle = '#0A0B0C';
  ctx.fillRect(0, 0, W, H);

  if (bgBitmap) {
    try {
      const bw =
        bgBitmap instanceof HTMLVideoElement
          ? bgBitmap.videoWidth || W
          : bgBitmap.width || W;
      const bh =
        bgBitmap instanceof HTMLVideoElement
          ? bgBitmap.videoHeight || H
          : bgBitmap.height || H;
      const s = Math.max(W / bw, H / bh);
      ctx.drawImage(bgBitmap, (W - bw * s) / 2, (H - bh * s) / 2, bw * s, bh * s);
    } catch {
      // ignore frame draw glitch
    }
  }

  // Dark Cinema Vignette (rgba(10,11,12,0.46)) + bottom scrim
  ctx.fillStyle = 'rgba(10, 11, 12, 0.46)';
  ctx.fillRect(0, 0, W, H);
  const bottomGrad = ctx.createLinearGradient(0, H * 0.78, 0, H);
  bottomGrad.addColorStop(0, 'rgba(10,11,12,0)');
  bottomGrad.addColorStop(1, 'rgba(10,11,12,0.86)');
  ctx.fillStyle = bottomGrad;
  ctx.fillRect(0, H * 0.78, W, H * 0.22);

  // Top Safe-Zone [Lawaih Icon] Lawaih lockup
  ctx.save();
  const lockY = H * 0.112;
  const markSize = Math.round(30 * scale);
  const fontPx = Math.round(26 * scale);
  ctx.font = `500 ${fontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const textW = ctx.measureText('Lawaih').width;
  const gap = Math.round(12 * scale);
  const startX = (W - (markSize + gap + textW)) / 2;
  const cx = startX + markSize / 2;
  const r = markSize / 2;
  ctx.globalAlpha = 0.72;
  ctx.shadowColor = 'rgba(0,0,0,0.82)';
  ctx.shadowBlur = Math.round(14 * scale);
  ctx.shadowOffsetY = Math.round(2 * scale);
  ctx.fillStyle = '#141618';
  ctx.strokeStyle = 'rgba(229,229,231,0.55)';
  ctx.lineWidth = Math.max(1.2, 2 * scale);
  ctx.beginPath();
  ctx.arc(cx, lockY, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#348888';
  ctx.lineWidth = Math.max(1.6, 2.8 * scale);
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.25, lockY - r * 0.42);
  ctx.lineTo(cx - r * 0.25, lockY + r * 0.42);
  ctx.lineTo(cx + r * 0.32, lockY + r * 0.42);
  ctx.stroke();
  ctx.fillStyle = '#E5E5E7';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText('Lawaih', startX + markSize + gap, lockY);
  ctx.restore();

  // Universal Safe-Zone (1080x1920 reference)
  const safeTop = Math.round(215 * scale);
  const safeBottom = H - Math.round(415 * scale);
  const safeLeft = Math.round(60 * scale);
  const safeRight = W - Math.round(145 * scale);
  const safeWidth = safeRight - safeLeft;
  const safeCenterX = safeLeft + safeWidth / 2;
  const safeCenterY = safeTop + (safeBottom - safeTop) / 2;

  const mainFontPx = Math.round(42 * scale);
  const transFontPx = Math.round(30 * scale);
  const activeLine = findLineAtSec(lyrics, clipTimeSec);
  const primaryText = activeLine?.text || activeCaption || clip.title;
  const isUrdu = lyrics?.script === 'urdu_nastaliq' || /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2]/.test(primaryText);
  const isRtl = isUrdu || Boolean(lyrics?.is_rtl) || /[\u0600-\u06FF]/.test(primaryText);

  ctx.save();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.fillStyle = '#FFFFFF';
  ctx.shadowColor = 'rgba(0,0,0,0.82)';
  ctx.shadowBlur = Math.round(14 * scale);
  ctx.shadowOffsetY = Math.round(2 * scale);
  ctx.font = isUrdu
    ? `500 ${mainFontPx}px "Noto Nastaliq Urdu", "Noto Naskh Arabic", serif`
    : isRtl
    ? `500 ${mainFontPx}px "Noto Naskh Arabic", "Amiri", serif`
    : `500 ${mainFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const primaryGap = Math.round(mainFontPx * (isUrdu ? 2.5 : isRtl ? 2.1 : 1.45));
  const pLines = wrapText(ctx, primaryText, safeWidth, 3);

  const transText =
    showTranslation && translationLang !== 'off'
      ? activeLine?.translationEn || activeLine?.translation || ''
      : '';
  const transIsUrdu =
    Boolean(transText) &&
    (lyrics?.translation_script === 'urdu_nastaliq' || translationLang === 'ur');
  const transIsRtl = transIsUrdu || Boolean(lyrics?.translation_is_rtl);
  const transGapLine = Math.round(transFontPx * (transIsUrdu ? 2.5 : 1.5));
  let tLines: string[] = [];
  if (transText) {
    ctx.save();
    ctx.font = transIsUrdu
      ? `400 ${transFontPx}px "Noto Nastaliq Urdu", "Noto Naskh Arabic", serif`
      : `400 ${transFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
    tLines = wrapText(ctx, transText, safeWidth, 2);
    ctx.restore();
  }

  const pSpan = pLines.length > 0 ? (pLines.length - 1) * primaryGap + mainFontPx : 0;
  const gapBetween = tLines.length > 0 ? Math.round(27 * scale) : 0;
  const tSpan = tLines.length > 0 ? (tLines.length - 1) * transGapLine + transFontPx : 0;
  const blockTop = safeCenterY - (pSpan + gapBetween + tSpan) / 2;

  pLines.forEach((line, i) => {
    ctx.fillText(line, safeCenterX, blockTop + mainFontPx / 2 + i * primaryGap);
  });

  if (tLines.length > 0) {
    ctx.direction = transIsRtl ? 'rtl' : 'ltr';
    ctx.fillStyle = 'rgba(229, 229, 231, 0.84)';
    ctx.font = transIsUrdu
      ? `400 ${transFontPx}px "Noto Nastaliq Urdu", "Noto Naskh Arabic", serif`
      : `400 ${transFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const tStartY = blockTop + pSpan + gapBetween + transFontPx / 2;
    tLines.forEach((tl, ti) => {
      ctx.fillText(tl, safeCenterX, tStartY + ti * transGapLine);
    });
  }
  ctx.restore();

  // Bottom-left metadata + progress line
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(0,0,0,0.85)';
  ctx.shadowBlur = Math.round(14 * scale);
  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(33 * scale)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(wrapText(ctx, clip.title, safeWidth, 1)[0] || clip.title, safeLeft, H - Math.round(156 * scale));
  ctx.fillStyle = 'rgba(229,229,231,0.78)';
  ctx.font = `500 ${Math.round(25 * scale)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  ctx.fillText(clip.reciter_name || 'Lawaih', safeLeft, H - Math.round(111 * scale));
  ctx.restore();

  const ratio = Math.max(0, Math.min(1, elapsedSec / Math.max(1, renderDurationSec)));
  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.fillRect(0, H - 3, W, 3);
  ctx.fillStyle = '#348888';
  ctx.fillRect(0, H - 3, Math.max(4, W * ratio), 3);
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
    onProgress,
    signal,
  } = opts;

  const W = 720;
  const H = 1280;
  const FPS = 30;
  const clipStart = Math.max(0, Number(clip.clip_start_sec) || 0);
  const rawEnd = Math.max(clipStart + 15, Number(clip.clip_end_sec) || clipStart + 20);
  const durationSec = Math.min(20, Math.max(15, rawEnd - clipStart));
  const totalFrames = Math.round(durationSec * FPS);

  onProgress?.(0.05);
  const audioRes = await fetch(audioUrl, { signal });
  if (!audioRes.ok) throw new Error('Audio fetch failed');
  const audioBuf = await audioRes.arrayBuffer();

  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  const tmpCtx = new AudioCtx();
  const decoded = await tmpCtx.decodeAudioData(audioBuf.slice(0));
  await tmpCtx.close().catch(() => {});

  const sampleRate = decoded.sampleRate;
  const channels = Math.min(2, decoded.numberOfChannels || 1);
  const startSample = Math.min(decoded.length - 1, Math.floor(clipStart * sampleRate));
  const sliceSamples = Math.min(decoded.length - startSample, Math.floor(durationSec * sampleRate));

  let bgPosterBitmap: ImageBitmap | null = null;
  if (backdropPosterUrl) {
    try {
      const pRes = await fetch(backdropPosterUrl, { signal });
      if (pRes.ok) bgPosterBitmap = await createImageBitmap(await pRes.blob());
    } catch {
      bgPosterBitmap = null;
    }
  }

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
      v.src = backdropVideoUrl;
      v.load();
    });
  }

  const muxer = new Muxer({
    target: new ArrayBufferTarget(),
    video: { codec: 'avc', width: W, height: H },
    audio: { codec: 'aac', numberOfChannels: channels, sampleRate },
    fastStart: 'in-memory',
  });

  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (err) => {
      throw err;
    },
  });
  videoEncoder.configure({
    codec: 'avc1.42E01E',
    width: W,
    height: H,
    bitrate: 3_000_000,
    framerate: FPS,
  });

  const audioEncoder = new AudioEncoder({
    output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
    error: (err) => {
      throw err;
    },
  });
  audioEncoder.configure({
    codec: 'mp4a.40.2',
    numberOfChannels: channels,
    sampleRate,
    bitrate: 128_000,
  });

  // Encode audio slice in 1024-sample AudioData chunks
  const frameChunkSize = 1024;
  for (let offset = 0; offset < sliceSamples; offset += frameChunkSize) {
    if (signal?.aborted) throw new Error('Export cancelled');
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

  const bgDur = bgVideoEl && Number.isFinite(bgVideoEl.duration) && bgVideoEl.duration > 1 ? bgVideoEl.duration : 14;

  for (let f = 0; f < totalFrames; f += 1) {
    if (signal?.aborted) throw new Error('Export cancelled');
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

    drawClipCanvasFrame({
      ctx,
      W,
      H,
      clip,
      clipTimeSec: clipStart + elapsedSec,
      elapsedSec,
      renderDurationSec: durationSec,
      bgBitmap: bgVideoEl || bgPosterBitmap,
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

  await videoEncoder.flush();
  await audioEncoder.flush();
  muxer.finalize();

  if (bgVideoEl) {
    bgVideoEl.removeAttribute('src');
    bgVideoEl.load();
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
