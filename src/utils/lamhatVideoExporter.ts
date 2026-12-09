import type { LyricsPayload } from '../services/lyricsService';
import type { LamhatClip } from '../services/phase2Service';
import {
  drawClipFrame,
  ensureClipFontsLoaded,
  toImageCorsUrl,
  toSameOriginOrCorsUrl,
} from '../lib/clipFrameRenderer';

export interface LamhatExportOptions {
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

export interface LamhatExportResult {
  blob: Blob;
  filename: string;
  mimeType: string;
  isWebmFallback?: boolean;
  isImageFallback?: boolean;
}

function sanitizeFilename(title: string, ext: string): string {
  const base = String(title || 'lawaih-clip')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return `${base || 'lawaih-clip'}.${ext}`;
}

export function createUnlockedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    const ctx = new Ctor();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  } catch {
    return null;
  }
}

export function triggerVideoDownload(blob: Blob, filename: string): void {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || 'lawaih-clip.mp4';
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

export async function tryNativeVideoShare(opts: {
  blob: Blob;
  filename: string;
  title?: string;
  text?: string;
  url?: string;
}): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  try {
    const file = new File([opts.blob], opts.filename, {
      type: opts.blob.type || 'video/mp4',
    });
    const shareData: ShareData = {
      title: opts.title || 'Lawaih Reflection Clip',
      text: opts.text || opts.title || 'Listen on Lawaih',
      files: [file],
    };
    if (opts.url) shareData.url = opts.url;
    if (typeof navigator.canShare === 'function' && !navigator.canShare(shareData)) {
      return false;
    }
    await navigator.share(shareData);
    return true;
  } catch {
    return false;
  }
}

async function loadImageSafe(url?: string | null): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return null;
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      clearTimeout(timer);
      resolve(null);
    };
    img.src = toImageCorsUrl(url);
  });
}

export async function exportQuoteCardPng(opts: {
  clip: LamhatClip;
  backdropPosterUrl?: string | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation?: boolean;
  translationLang?: string;
}): Promise<LamhatExportResult> {
  if (typeof document === 'undefined') {
    throw new Error('Quote card export requires browser canvas support');
  }
  await ensureClipFontsLoaded(opts);
  const W = 1080;
  const H = 1920;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not acquire 2D canvas context');

  const [posterImg, coverImg] = await Promise.all([
    loadImageSafe(opts.backdropPosterUrl),
    loadImageSafe(opts.clip.artwork_url),
  ]);

  const startSec = Number(opts.clip.clip_start_sec || 0);
  const endSec = Number(opts.clip.clip_end_sec || startSec + 15);
  const durSec = Math.max(5, endSec - startSec);

  drawClipFrame({
    ctx,
    W,
    H,
    clip: opts.clip,
    clipTimeSec: startSec,
    elapsedSec: 0,
    renderDurationSec: durSec,
    backdropPosterImg: posterImg,
    coverImg,
    lyrics: opts.lyrics,
    activeCaption: opts.activeCaption,
    showTranslation: opts.showTranslation ?? true,
    translationLang: opts.translationLang,
  });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Failed to encode PNG'))),
      'image/png',
      0.95
    );
  });

  return {
    blob,
    filename: sanitizeFilename(opts.clip.title, 'png'),
    mimeType: 'image/png',
    isImageFallback: true,
  };
}

export async function exportLamhatClipVideo(
  opts: LamhatExportOptions
): Promise<LamhatExportResult> {
  if (
    typeof document === 'undefined' ||
    typeof MediaRecorder === 'undefined'
  ) {
    return exportQuoteCardPng(opts);
  }

  await ensureClipFontsLoaded(opts);
  const W = 720;
  const H = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    return exportQuoteCardPng(opts);
  }

  const [posterImg, coverImg] = await Promise.all([
    loadImageSafe(opts.backdropPosterUrl),
    loadImageSafe(opts.clip.artwork_url),
  ]);

  const startSec = Number(opts.clip.clip_start_sec || 0);
  const endSec = Number(opts.clip.clip_end_sec || startSec + 15);
  const durationSec = Math.max(3, Math.min(30, endSec - startSec));

  const preferredMimes = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  const mimeType =
    preferredMimes.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  if (!mimeType) {
    return exportQuoteCardPng(opts);
  }

  const stream = canvas.captureStream(24);
  const audioEl = new Audio();
  audioEl.crossOrigin = 'anonymous';
  audioEl.src = toSameOriginOrCorsUrl(opts.audioUrl);
  audioEl.currentTime = startSec;

  const audioCtx = opts.audioCtx || createUnlockedAudioContext();
  if (audioCtx) {
    try {
      const source = audioCtx.createMediaElementSource(audioEl);
      const dest = audioCtx.createMediaStreamDestination();
      source.connect(dest);
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch {
      // proceed with video-only stream if audio capture fails
    }
  }

  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, { mimeType });
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  return new Promise<LamhatExportResult>((resolve, reject) => {
    let rafId = 0;
    let finished = false;
    const startedAt = performance.now();

    const cleanup = () => {
      if (rafId) cancelAnimationFrame(rafId);
      audioEl.pause();
      stream.getTracks().forEach((t) => t.stop());
    };

    const onAbort = () => {
      if (finished) return;
      finished = true;
      cleanup();
      if (recorder.state !== 'inactive') recorder.stop();
      reject(new DOMException('Aborted', 'AbortError'));
    };

    opts.signal?.addEventListener('abort', onAbort, { once: true });

    recorder.onstop = () => {
      if (finished) return;
      finished = true;
      cleanup();
      const isWebm = mimeType.includes('webm');
      const blob = new Blob(chunks, { type: mimeType });
      resolve({
        blob,
        filename: sanitizeFilename(opts.clip.title, isWebm ? 'webm' : 'mp4'),
        mimeType,
        isWebmFallback: isWebm,
      });
    };

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new Error('MediaRecorder export failed'));
    };

    recorder.start(250);
    audioEl.play().catch(() => {});

    const tick = () => {
      if (finished) return;
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const ratio = Math.min(1, elapsedSec / durationSec);
      opts.onProgress?.(ratio);

      drawClipFrame({
        ctx,
        W,
        H,
        clip: opts.clip,
        clipTimeSec: startSec + elapsedSec,
        elapsedSec,
        renderDurationSec: durationSec,
        backdropPosterImg: posterImg,
        coverImg,
        lyrics: opts.lyrics,
        activeCaption: opts.activeCaption,
        showTranslation: opts.showTranslation ?? true,
        translationLang: opts.translationLang,
      });

      if (elapsedSec >= durationSec) {
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
  });
}
