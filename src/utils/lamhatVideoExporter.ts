import type { LyricsPayload } from '../services/lyricsService';
import type { LamhatClip } from '../services/phase2Service';
import {
  drawClipFrame,
  ensureClipFontsLoaded,
  toImageCorsUrl,
  toSameOriginOrCorsUrl,
} from '../lib/clipFrameRenderer';

export interface ExportLamhatVideoOptions {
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

export interface ExportedLamhatVideo {
  blob: Blob;
  filename: string;
  mimeType: string;
  isWebmFallback?: boolean;
  isImageFallback?: boolean;
}

function loadCorsImage(url?: string | null, isImageUrl = true): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = isImageUrl ? toImageCorsUrl(url) : toSameOriginOrCorsUrl(url);
  });
}

function loadCorsBackdropVideo(url?: string | null): Promise<HTMLVideoElement | null> {
  if (!url || typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';

    let settled = false;
    const finish = (res: HTMLVideoElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('error', onErr);
      resolve(res);
    };

    const timer = window.setTimeout(() => finish(null), 6000);
    const onCanPlay = () => finish(video);
    const onErr = () => finish(null);

    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('error', onErr);
    video.src = toSameOriginOrCorsUrl(url);
    video.load();
  });
}

export function createUnlockedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  } catch {
    return null;
  }
}

export function pickSocialExportMime(): {
  mimeType: string;
  isMp4: boolean;
  isWebmFallback: boolean;
} {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', isMp4: false, isWebmFallback: true };
  }
  const mp4Candidates = [
    'video/mp4;codecs=avc1.4D001F,mp4a.40.2',
    'video/mp4;codecs=avc1.42E01F,mp4a.40.2',
    'video/mp4',
  ];
  for (const m of mp4Candidates) {
    if (MediaRecorder.isTypeSupported(m)) {
      return { mimeType: m, isMp4: true, isWebmFallback: false };
    }
  }
  const webmCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  for (const m of webmCandidates) {
    if (MediaRecorder.isTypeSupported(m)) {
      return { mimeType: m, isMp4: false, isWebmFallback: true };
    }
  }
  return { mimeType: 'video/webm', isMp4: false, isWebmFallback: true };
}

export function isMobileWebMOnlyDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobile = /iPhone|iPad|iPod|Android/i.test(ua);
  if (!isMobile) return false;
  const picked = pickSocialExportMime();
  return !picked.isMp4;
}

export async function exportQuoteCardPng(opts: {
  clip: LamhatClip;
  backdropPosterUrl?: string | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation?: boolean;
  translationLang?: string;
}): Promise<ExportedLamhatVideo> {
  const W = 720;
  const H = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize image canvas');

  const [backdropPosterImg, coverImg] = await Promise.all([
    loadCorsImage(opts.backdropPosterUrl, true),
    loadCorsImage(opts.clip.artwork_url || opts.clip.reciter_avatar_url, true),
    ensureClipFontsLoaded({
      clip: opts.clip,
      lyrics: opts.lyrics,
      activeCaption: opts.activeCaption,
      translationLang: opts.translationLang,
    }),
  ]);

  const clipStart = Math.max(0, Number(opts.clip.clip_start_sec) || 0);
  drawClipFrame({
    ctx,
    W,
    H,
    clip: opts.clip,
    clipTimeSec: clipStart + 2,
    elapsedSec: 2,
    renderDurationSec: 25,
    backdropVideo: null,
    backdropPosterImg,
    coverImg,
    lyrics: opts.lyrics,
    activeCaption: opts.activeCaption,
    showTranslation: opts.showTranslation,
    translationLang: opts.translationLang,
  });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to render PNG quote card'));
    }, 'image/png');
  });

  const safeSlug = opts.clip.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);

  return {
    blob,
    filename: `lawaih-${safeSlug || 'clip'}.png`,
    mimeType: 'image/png',
    isImageFallback: true,
  };
}

export async function exportLamhatClipVideo({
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
}: ExportLamhatVideoOptions): Promise<ExportedLamhatVideo> {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Video export is unavailable in this environment');
  }

  const W = 720;
  const H = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize video renderer');

  const [backdropVideo, backdropPosterImg, coverImg] = await Promise.all([
    loadCorsBackdropVideo(backdropVideoUrl),
    loadCorsImage(backdropPosterUrl, true),
    loadCorsImage(clip.artwork_url || clip.reciter_avatar_url, true),
    ensureClipFontsLoaded({ clip, lyrics, activeCaption, translationLang }),
  ]);

  if (signal?.aborted) {
    throw new Error('Export cancelled');
  }

  const clipStart = Math.max(0, Number(clip.clip_start_sec) || 0);
  const clipEnd = Math.max(clipStart + 15, Number(clip.clip_end_sec) || clipStart + 25);
  const renderDurationSec = Math.min(25, Math.max(15, clipEnd - clipStart));

  const srcUrl = toSameOriginOrCorsUrl(audioUrl);
  const audio = new window.Audio();
  audio.crossOrigin = 'anonymous';
  audio.preload = 'auto';
  audio.src = srcUrl;

  // Wait for loadedmetadata -> seek to clipStart -> canplay + seeked
  await new Promise<void>((resolve, reject) => {
    let settled = false;
    let canPlayReady = false;
    let seekedReady = clipStart <= 0.05;

    const cleanup = () => {
      window.clearTimeout(timer);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('seeked', onSeeked);
      audio.removeEventListener('error', onErr);
    };

    const tryResolve = () => {
      if (!settled && canPlayReady && seekedReady) {
        settled = true;
        cleanup();
        resolve();
      }
    };

    const timer = window.setTimeout(() => {
      if (settled) return;
      settled = true;
      cleanup();
      if (audio.readyState >= 2) {
        resolve();
      } else {
        reject(new Error('Audio stream timed out'));
      }
    }, 18000);

    const onMeta = () => {
      if (clipStart > 0.05) {
        try {
          audio.currentTime = clipStart;
        } catch {
          seekedReady = true;
        }
      } else {
        seekedReady = true;
      }
      tryResolve();
    };

    const onCanPlay = () => {
      canPlayReady = true;
      tryResolve();
    };

    const onSeeked = () => {
      seekedReady = true;
      tryResolve();
    };

    const onErr = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(new Error('Could not load clip audio stream'));
    };

    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('seeked', onSeeked);
    audio.addEventListener('error', onErr);
    audio.load();
  });

  if (signal?.aborted) {
    throw new Error('Export cancelled');
  }

  const audioCtx =
    providedAudioCtx && providedAudioCtx.state !== 'closed'
      ? providedAudioCtx
      : createUnlockedAudioContext();
  if (!audioCtx) {
    throw new Error('AudioContext is unavailable in this browser');
  }

  const sourceNode = audioCtx.createMediaElementSource(audio);
  const gainNode = audioCtx.createGain();
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 64;
  const dest = audioCtx.createMediaStreamDestination();

  sourceNode.connect(gainNode);
  gainNode.connect(analyser);
  gainNode.connect(dest);

  // Smooth Web Audio gain ramps: 250ms linear fade-in, 400ms linear fade-out
  const nowAudioTime = audioCtx.currentTime;
  gainNode.gain.setValueAtTime(0.001, nowAudioTime);
  gainNode.gain.linearRampToValueAtTime(1.0, nowAudioTime + 0.25);
  const fadeOutStart = Math.max(nowAudioTime + 0.3, nowAudioTime + renderDurationSec - 0.4);
  gainNode.gain.setValueAtTime(1.0, fadeOutStart);
  gainNode.gain.linearRampToValueAtTime(0.001, nowAudioTime + renderDurationSec);

  const canvasStream = canvas.captureStream(30);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const { mimeType, isWebmFallback } = pickSocialExportMime();
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 3_200_000,
    audioBitsPerSecond: 128_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const freqData = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let stopped = false;

  return new Promise<ExportedLamhatVideo>((resolve, reject) => {
    const cleanup = () => {
      stopped = true;
      window.cancelAnimationFrame(rafId);
      audio.pause();
      audio.removeAttribute('src');
      if (backdropVideo) {
        backdropVideo.pause();
        backdropVideo.removeAttribute('src');
        backdropVideo.load();
      }
      combinedStream.getTracks().forEach((t) => t.stop());
      if (!providedAudioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
    };

    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          if (recorder.state !== 'inactive') recorder.stop();
          cleanup();
          reject(new Error('Export cancelled'));
        },
        { once: true }
      );
    }

    recorder.onstop = () => {
      cleanup();
      const outMime = recorder.mimeType || mimeType;
      const ext = outMime.includes('mp4') ? 'mp4' : 'webm';
      const safeSlug = clip.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 48);
      const filename = `lawaih-${safeSlug || 'clip'}.${ext}`;
      const blob = new Blob(chunks, { type: outMime });
      onProgress?.(1);
      resolve({
        blob,
        filename,
        mimeType: outMime,
        isWebmFallback: isWebmFallback && !outMime.includes('mp4'),
      });
    };

    recorder.onerror = () => {
      cleanup();
      reject(new Error('MediaRecorder encoding error'));
    };

    if (backdropVideo) {
      backdropVideo.currentTime = 0;
      backdropVideo.play().catch(() => {});
    }
    recorder.start(250);
    audioCtx.resume().catch(() => {});
    audio.play().catch(() => {});

    const startedAt = performance.now();
    const tick = () => {
      if (stopped) return;
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const ratio = Math.min(1, elapsedSec / renderDurationSec);
      onProgress?.(ratio);

      analyser.getByteFrequencyData(freqData);
      const clipTimeSec = audio.currentTime > 0 ? audio.currentTime : clipStart + elapsedSec;
      drawClipFrame({
        ctx,
        W,
        H,
        clip,
        clipTimeSec,
        elapsedSec,
        renderDurationSec,
        backdropVideo,
        backdropPosterImg,
        coverImg,
        lyrics,
        activeCaption,
        showTranslation,
        translationLang,
        freqData,
      });

      if (elapsedSec >= renderDurationSec) {
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
  });
}

export function triggerVideoDownload(blob: Blob, filename: string) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function tryNativeVideoShare(opts: {
  blob: Blob;
  filename: string;
  title: string;
  text: string;
  url?: string;
}): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  const file = new File([opts.blob], opts.filename, {
    type: opts.blob.type || 'video/mp4',
  });
  const canShareFiles =
    typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  if (!canShareFiles) return false;
  try {
    await navigator.share({
      files: [file],
      title: opts.title,
      text: opts.text,
      ...(opts.url ? { url: opts.url } : {}),
    });
    return true;
  } catch (err: any) {
    if (err?.name === 'AbortError') return true;
    return false;
  }
}

export function buildSocialShareUrls(shareUrl: string, title: string) {
  const text = encodeURIComponent(`${title} — Listen on Lawaih`);
  const url = encodeURIComponent(shareUrl);
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${title}\n${shareUrl}`)}`,
    telegram: `https://t.me/share/url?url=${url}&text=${text}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
    x: `https://twitter.com/intent/tweet?text=${text}&url=${url}`,
  };
}
