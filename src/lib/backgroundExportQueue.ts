import type { LyricsPayload } from '../services/lyricsService';
import type { LamhatClip } from '../services/phase2Service';
import { isCapacitorNative, isTauriDesktop } from '../platform/detect';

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
  status: ExportJobStatus;
  progress: number;
  blob?: Blob;
  filename?: string;
  mimeType?: string;
  error?: string;
  savedNativePath?: string;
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
  if (!clipId || jobs.get(clipId)?.status === 'rendering') return;

  const ctrl = new AbortController();
  controllers.set(clipId, ctrl);

  const updateJob = (patch: Partial<ExportJob>) => {
    const prev = jobs.get(clipId) || {
      clipId,
      title: opts.clip.title,
      status: 'queued',
      progress: 0,
    };
    jobs.set(clipId, { ...prev, ...patch });
    notify();
  };

  updateJob({ status: 'fetching', progress: 0.04, error: undefined });

  const wakeLock = await acquireWakeLock();
  const capPlugins = (window as unknown as {
    Capacitor?: {
      Plugins?: {
        LawaihExport?: {
          startForeground?: (o: { title: string; progress: number }) => Promise<void>;
          updateProgress?: (o: { title: string; progress: number }) => Promise<void>;
          saveToMovies?: (o: { base64: string; filename: string; title: string }) => Promise<{ uri?: string }>;
          stopForeground?: () => Promise<void>;
        };
      };
    };
  }).Capacitor?.Plugins;

  if (isCapacitorNative() && capPlugins?.LawaihExport?.startForeground) {
    capPlugins.LawaihExport.startForeground({ title: opts.clip.title, progress: 5 }).catch(() => {});
  }

  try {
    const fastMod = await import('./clipExporter');
    const legacyMod = await import('../utils/lamhatVideoExporter');

    let result: { blob: Blob; filename: string; mimeType: string };
    const onProgress = (ratio: number) => {
      const pct = Math.round(ratio * 100);
      updateJob({ status: 'rendering', progress: ratio });
      if (isCapacitorNative() && capPlugins?.LawaihExport?.updateProgress) {
        capPlugins.LawaihExport.updateProgress({ title: opts.clip.title, progress: pct }).catch(() => {});
      }
    };

    if (fastMod.supportsWebCodecsMp4()) {
      try {
        result = await fastMod.exportFastWebCodecsMp4({
          ...opts,
          onProgress,
          signal: ctrl.signal,
        });
      } catch (fastErr) {
        if (ctrl.signal.aborted) throw fastErr;
        result = await legacyMod.exportLamhatClipVideo({
          ...opts,
          onProgress,
          signal: ctrl.signal,
        });
      }
    } else {
      result = await legacyMod.exportLamhatClipVideo({
        ...opts,
        onProgress,
        signal: ctrl.signal,
      });
    }

    updateJob({ status: 'saving', progress: 0.98 });

    // Platform-specific background save guarantees
    if (isCapacitorNative() && capPlugins?.LawaihExport?.saveToMovies) {
      const base64 = await blobToBase64(result.blob);
      const saved = await capPlugins.LawaihExport.saveToMovies({
        base64,
        filename: result.filename,
        title: opts.clip.title,
      });
      updateJob({
        status: 'ready',
        progress: 1,
        blob: result.blob,
        filename: result.filename,
        mimeType: result.mimeType,
        savedNativePath: saved?.uri || 'Movies/Lawaih',
      });
      return;
    }

    if (isTauriDesktop()) {
      try {
        const fsMod = await import('@tauri-apps/plugin-fs');
        const bytes = new Uint8Array(await result.blob.arrayBuffer());
        await fsMod.mkdir('Lawaih', { baseDir: fsMod.BaseDirectory.Download, recursive: true }).catch(() => {});
        await fsMod.writeFile(`Lawaih/${result.filename}`, bytes, {
          baseDir: fsMod.BaseDirectory.Download,
        });
        updateJob({
          status: 'ready',
          progress: 1,
          blob: result.blob,
          filename: result.filename,
          mimeType: result.mimeType,
          savedNativePath: `Downloads/Lawaih/${result.filename}`,
        });
        return;
      } catch {
        // Fallback to browser download below
      }
    }

    updateJob({
      status: 'ready',
      progress: 1,
      blob: result.blob,
      filename: result.filename,
      mimeType: result.mimeType,
    });

    if (opts.autoTriggerIfOnClips?.()) {
      if (opts.mode === 'share') {
        const shared = await legacyMod.tryNativeVideoShare({
          blob: result.blob,
          filename: result.filename,
          title: `${opts.clip.title} — ${opts.clip.reciter_name}`,
          text: `${opts.clip.title} on Lawaih`,
          url: opts.clip.deep_link || `https://lawaih.zainaxes.com/clips/${encodeURIComponent(opts.clip.track_id)}`,
        });
        if (!shared) legacyMod.triggerVideoDownload(result.blob, result.filename);
      } else {
        legacyMod.triggerVideoDownload(result.blob, result.filename);
      }
      window.setTimeout(() => dismissExportJob(clipId), 2500);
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
  }
}
