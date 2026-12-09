import type { LyricsPayload } from '../services/lyricsService';
import type { LamhatClip } from '../services/phase2Service';
import {
  drawClipFrame,
  ensureClipFontsLoaded,
  toImageCorsUrl,
  toSameOriginOrCorsUrl,
} from '../lib/clipFrameRenderer';
import { buildShortClipFilename, formatShortClipTitle } from './clipTitleFormat';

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

export type NativeShareOutcome = 'shared' | 'aborted' | 'unsupported';

/**
 * Strips `;codecs=...` parameters so Android Web Share API, intent resolvers,
 * Gallery, WhatsApp, and Instagram always receive a bare standard MIME type.
 */
export function normalizeShareMimeType(
  mime?: string | null,
  fallback: 'video/mp4' | 'image/png' = 'video/mp4'
): 'video/mp4' | 'image/png' {
  const base = String(mime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
  if (base === 'image/png') return 'image/png';
  if (base === 'video/mp4') return 'video/mp4';
  return fallback;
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
  const isPng = filename.toLowerCase().endsWith('.png') || blob.type.toLowerCase().includes('png');
  const cleanMime = normalizeShareMimeType(blob.type, isPng ? 'image/png' : 'video/mp4');
  const cleanBlob = blob.type === cleanMime ? blob : new Blob([blob], { type: cleanMime });
  const url = URL.createObjectURL(cleanBlob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename || (isPng ? 'lawaih-clip.png' : 'lawaih-clip.mp4');
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 1500);
}

/**
 * Shares a rendered MP4 video or PNG quote card via the OS share sheet.
 * Always passes a bare MIME type (`video/mp4` or `image/png`) and omits `url`
 * alongside `files` so Android Chrome / WhatsApp / Instagram accept the file share cleanly.
 */
export async function tryNativeVideoShareDetailed(opts: {
  blob: Blob;
  filename: string;
  title?: string;
}): Promise<NativeShareOutcome> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return 'unsupported';
  }
  try {
    const isPng =
      opts.filename.toLowerCase().endsWith('.png') ||
      opts.blob.type.toLowerCase().includes('png');
    const cleanMime = normalizeShareMimeType(
      opts.blob.type,
      isPng ? 'image/png' : 'video/mp4'
    );
    const file = new File([opts.blob], opts.filename, { type: cleanMime });
    const shareTitle = formatShortClipTitle(opts.title || 'Lawaih Clip', null, 50);
    // Deliberately omit `url` when sharing `files` for maximum Android & iOS Web Share compatibility
    const shareData: ShareData = {
      files: [file],
      title: shareTitle,
    };
    if (typeof navigator.canShare === 'function' && !navigator.canShare(shareData)) {
      return 'unsupported';
    }
    await navigator.share(shareData);
    return 'shared';
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      return 'aborted';
    }
    return 'unsupported';
  }
}

export async function tryNativeVideoShare(opts: {
  blob: Blob;
  filename: string;
  title?: string;
  text?: string;
  url?: string;
}): Promise<boolean> {
  const outcome = await tryNativeVideoShareDetailed({
    blob: opts.blob,
    filename: opts.filename,
    title: opts.title,
  });
  return outcome === 'shared' || outcome === 'aborted';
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
    filename: buildShortClipFilename(opts.clip.title, 'png', opts.clip.reciter_name),
    mimeType: 'image/png',
    isImageFallback: true,
    isWebmFallback: false,
  };
}

/**
 * Fallback streaming exporter.
 * Strictly requires native MediaRecorder H.264 + AAC (`mp4a.40.2`) inside `.mp4`.
 * NEVER outputs `.webm` or MP4+Opus; if the browser cannot natively record H.264+AAC MP4,
 * cleanly falls back to the 1080x1920 PNG Quote Card (`image/png`).
 */
export async function exportLamhatClipVideo(
  opts: LamhatExportOptions
): Promise<LamhatExportResult> {
  if (typeof document === 'undefined' || typeof MediaRecorder === 'undefined') {
    return exportQuoteCardPng(opts);
  }

  // Only accept true H.264 + AAC-LC MP4 MIME strings (never WebM or Opus-in-MP4)
  const strictMp4Mimes = [
    'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4;codecs=avc1.4D001F,mp4a.40.2',
    'video/mp4;codecs=avc1,mp4a.40.2',
  ];
  const recorderMime =
    strictMp4Mimes.find((m) => {
      try {
        return MediaRecorder.isTypeSupported(m);
      } catch {
        return false;
      }
    }) || '';

  if (!recorderMime) {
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

  const startSec = Math.max(0, Number(opts.clip.clip_start_sec || 0));
  const endSec = Number(opts.clip.clip_end_sec || startSec + 15);
  const durationSec = Math.max(3, Math.min(25, endSec - startSec));

  const stream = canvas.captureStream(30);
  const audioEl = new Audio();
  audioEl.crossOrigin = 'anonymous';
  audioEl.preload = 'auto';
  audioEl.src = toSameOriginOrCorsUrl(opts.audioUrl);

  // Wait for metadata & seek to startSec before recording so audio stays synced with burned-in lyrics
  await new Promise<void>((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, 4500);
    audioEl.addEventListener(
      'loadedmetadata',
      () => {
        if (startSec > 0.25) {
          audioEl.addEventListener('seeked', done, { once: true });
          try {
            audioEl.currentTime = startSec;
          } catch {
            done();
          }
        } else {
          done();
        }
      },
      { once: true }
    );
    audioEl.addEventListener('error', done, { once: true });
    audioEl.load();
  });

  if (opts.signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const audioCtx = opts.audioCtx || createUnlockedAudioContext();
  if (audioCtx) {
    try {
      const source = audioCtx.createMediaElementSource(audioEl);
      const dest = audioCtx.createMediaStreamDestination();
      source.connect(dest);
      dest.stream.getAudioTracks().forEach((t) => stream.addTrack(t));
    } catch {
      // proceed with video track if audio capture fails
    }
  }

  const chunks: BlobPart[] = [];
  const recorder = new MediaRecorder(stream, { mimeType: recorderMime });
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
      audioEl.removeAttribute('src');
      audioEl.load();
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
      // Always strip `;codecs=...` parameters from the final Blob MIME type
      const blob = new Blob(chunks, { type: 'video/mp4' });
      resolve({
        blob,
        filename: buildShortClipFilename(opts.clip.title, 'mp4', opts.clip.reciter_name),
        mimeType: 'video/mp4',
        isWebmFallback: false,
      });
    };

    recorder.onerror = () => {
      if (finished) return;
      finished = true;
      cleanup();
      reject(new Error('MediaRecorder MP4 export failed'));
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
