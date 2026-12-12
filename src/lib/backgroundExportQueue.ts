import type { LyricsPayload } from '../services/lyricsService';
import type { LamhatClip } from '../services/phase2Service';
import { isCapacitorNative, isTauriDesktop } from '../platform/detect';
import { buildShortShareMeta } from '../utils/clipTitleFormat';

export type ExportJobStatus =
  | 'queued'
  | 'fetching'
  | 'rendering'
  | 'saving'
  | 'ready'
  | 'error';

export interface ExportJob {
  clipId: string;
  title: string;
  mode: 'share' | 'download';
  status: ExportJobStatus;
  progress: number;
  blob?: Blob;
  filename?: string;
  mimeType?: string;
  isImageFallback?: boolean;
  isWebmFallback?: boolean;
  error?: string;
  savedNativePath?: string;
  shareTitle?: string;
  shareText?: string;
  shareUrl?: string;
}

export interface EnqueueExportOptions {
  clip: LamhatClip;
  audioUrl: string;
  backdropVideoUrl?: string | null;
  backdropPosterUrl?: string | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation?: boolean;
  translationLang?: string;
  audioCtx?: AudioContext | null;
  mode: 'share' | 'download';
  autoTriggerIfOnClips?: () => boolean;
}

const jobs = new Map<string, ExportJob>();
const controllers = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function notify() {
  for (const l of listeners) l();
}

export function subscribeExportJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getExportJobsSnapshot(): ExportJob[] {
  return Array.from(jobs.values());
}

export function cancelExportJob(clipId: string) {
  controllers.get(clipId)?.abort();
  controllers.delete(clipId);
  jobs.delete(clipId);
  notify();
}

export function dismissExportJob(clipId: string) {
  jobs.delete(clipId);
  notify();
}

async function acquireWakeLock(): Promise<{ release: () => Promise<void> } | null> {
  if (typeof navigator === 'undefined') return null;
  const wl = (navigator as unknown as {
    wakeLock?: { request: (type: 'screen') => Promise<{ release: () => Promise<void> }> };
  }).wakeLock;
  if (!wl?.request) return null;
  try {
    return await wl.request('screen');
  } catch {
    return null;
  }
}

function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const res = String(reader.result || '');
      resolve(res.includes(',') ? res.split(',')[1] : res);
    };
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

export async function enqueueBackgroundClipExport(opts: EnqueueExportOptions): Promise<void> {
  const clipId = opts.clip.clip_id || opts.clip.track_id;
  if (!clipId) return;
  const existingStatus = jobs.get(clipId)?.status;
  if (existingStatus === 'fetching' || existingStatus === 'rendering' || existingStatus === 'saving') {
    return;
  }

  const ctrl = new AbortController();
  controllers.set(clipId, ctrl);

  const shareUrl =
    opts.clip.deep_link || `https://taffarus.com/clips/${encodeURIComponent(opts.clip.track_id)}`;
  const { shortTitle, shareTitle, shareText } = buildShortShareMeta(
    opts.clip.title,
    opts.clip.reciter_name,
    shareUrl
  );

  const updateJob = (patch: Partial<ExportJob>) => {
    const prev = jobs.get(clipId) || {
      clipId,
      title: shortTitle,
      mode: opts.mode,
      status: 'queued' as ExportJobStatus,
      progress: 0,
      shareTitle,
      shareText,
      shareUrl,
    };
    jobs.set(clipId, { ...prev, ...patch });
    notify();
  };

  updateJob({ status: 'fetching', progress: 0.04, error: undefined, mode: opts.mode });

  const wakeLock = await acquireWakeLock();
  const capPlugins = (window as unknown as {
    Capacitor?: {
      Plugins?: {
        LawaihExport?: {
          startForeground?: (o: { title: string; progress: number }) => Promise<void>;
          updateProgress?: (o: { title: string; progress: number }) => Promise<void>;
          saveToMovies?: (o: { base64: string; filename: string; title: string }) => Promise<{ uri?: string }>;
          shareVideo?: (o: { uri: string; title?: string; text?: string }) => Promise<void>;
          stopForeground?: () => Promise<void>;
        };
      };
    };
  }).Capacitor?.Plugins;

  if (isCapacitorNative() && capPlugins?.LawaihExport?.startForeground) {
    capPlugins.LawaihExport.startForeground({ title: shortTitle, progress: 5 }).catch(() => {});
  }

  try {
    const fastMod = await import('./clipExporter');
    const legacyMod = await import('../utils/lamhatVideoExporter');

    let result: {
      blob: Blob;
      filename: string;
      mimeType: string;
      isWebmFallback?: boolean;
      isImageFallback?: boolean;
    };
    const onProgress = (ratio: number) => {
      const pct = Math.round(ratio * 100);
      updateJob({ status: 'rendering', progress: ratio });
      if (isCapacitorNative() && capPlugins?.LawaihExport?.updateProgress) {
        capPlugins.LawaihExport.updateProgress({ title: shortTitle, progress: pct }).catch(() => {});
      }
    };

    let primaryErr: unknown = null;
    if (fastMod.supportsWebCodecsMp4()) {
      try {
        result = await fastMod.exportFastWebCodecsMp4({
          ...opts,
          onProgress,
          signal: ctrl.signal,
        });
      } catch (err) {
        if (ctrl.signal.aborted) throw err;
        primaryErr = err;
        try {
          result = await legacyMod.exportLamhatClipVideo({
            ...opts,
            onProgress,
            signal: ctrl.signal,
          });
        } catch (fallbackErr) {
          if (ctrl.signal.aborted) throw fallbackErr;
          try {
            result = await legacyMod.exportQuoteCardPng({
              clip: opts.clip,
              backdropPosterUrl: opts.backdropPosterUrl,
              lyrics: opts.lyrics,
              activeCaption: opts.activeCaption,
              showTranslation: opts.showTranslation,
              translationLang: opts.translationLang,
            });
          } catch {
            throw fallbackErr || primaryErr;
          }
        }
      }
    } else {
      try {
        result = await legacyMod.exportLamhatClipVideo({
          ...opts,
          onProgress,
          signal: ctrl.signal,
        });
      } catch (fallbackErr) {
        if (ctrl.signal.aborted) throw fallbackErr;
        try {
          result = await legacyMod.exportQuoteCardPng({
            clip: opts.clip,
            backdropPosterUrl: opts.backdropPosterUrl,
            lyrics: opts.lyrics,
            activeCaption: opts.activeCaption,
            showTranslation: opts.showTranslation,
            translationLang: opts.translationLang,
          });
        } catch {
          throw fallbackErr;
        }
      }
    }

    updateJob({ status: 'saving', progress: 0.98 });

    const cleanMime = legacyMod.normalizeShareMimeType(
      result.mimeType || result.blob.type,
      result.isImageFallback ? 'image/png' : 'video/mp4'
    );
    const cleanBlob =
      result.blob.type === cleanMime ? result.blob : new Blob([result.blob], { type: cleanMime });

    // Platform-specific background save guarantees
    if (isCapacitorNative() && capPlugins?.LawaihExport?.saveToMovies && !result.isImageFallback) {
      const base64 = await blobToBase64(cleanBlob);
      const saved = await capPlugins.LawaihExport.saveToMovies({
        base64,
        filename: result.filename,
        title: shortTitle,
      });
      const savedUri = saved?.uri || 'Movies/Taffarus';
      updateJob({
        status: 'ready',
        progress: 1,
        blob: cleanBlob,
        filename: result.filename,
        mimeType: cleanMime,
        isImageFallback: result.isImageFallback,
        isWebmFallback: false,
        savedNativePath: savedUri,
      });
      if (opts.mode === 'share' && capPlugins.LawaihExport.shareVideo && saved?.uri) {
        await capPlugins.LawaihExport.shareVideo({
          uri: saved.uri,
          title: shareTitle,
          text: shareText,
        }).catch(() => {});
      }
      return;
    }

    if (isTauriDesktop()) {
      try {
        const fsMod = await import('@tauri-apps/plugin-fs');
        const bytes = new Uint8Array(await cleanBlob.arrayBuffer());
        await fsMod.mkdir('Taffarus', { baseDir: fsMod.BaseDirectory.Download, recursive: true }).catch(() => {});
        await fsMod.writeFile(`Taffarus/${result.filename}`, bytes, {
          baseDir: fsMod.BaseDirectory.Download,
        });
        updateJob({
          status: 'ready',
          progress: 1,
          blob: cleanBlob,
          filename: result.filename,
          mimeType: cleanMime,
          isImageFallback: result.isImageFallback,
          isWebmFallback: false,
          savedNativePath: `Downloads/Taffarus/${result.filename}`,
        });
        return;
      } catch {
        // Fallback to browser download below
      }
    }

    updateJob({
      status: 'ready',
      progress: 1,
      blob: cleanBlob,
      filename: result.filename,
      mimeType: cleanMime,
      isImageFallback: result.isImageFallback,
      isWebmFallback: false,
    });

    // On Web: download mode can trigger <a download> immediately;
    // share mode intentionally waits for a fresh synchronous tap in the Ready pill
    // to avoid navigator.share() NotAllowedError after async video encoding.
    if (opts.mode === 'download' && opts.autoTriggerIfOnClips?.()) {
      legacyMod.triggerVideoDownload(cleanBlob, result.filename);
      window.setTimeout(() => dismissExportJob(clipId), 4000);
    }
  } catch (err: any) {
    if (ctrl.signal.aborted) {
      jobs.delete(clipId);
      notify();
    } else {
      updateJob({ status: 'error', error: err?.message || 'Clip export failed' });
    }
    if (isCapacitorNative() && capPlugins?.LawaihExport?.stopForeground) {
      capPlugins.LawaihExport.stopForeground().catch(() => {});
    }
  } finally {
    controllers.delete(clipId);
    wakeLock?.release().catch(() => {});
    if (
      opts.audioCtx &&
      opts.audioCtx.state !== 'closed'
    ) {
      opts.audioCtx.close().catch(() => {});
    }
  }
}
