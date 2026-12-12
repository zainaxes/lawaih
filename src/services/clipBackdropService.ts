import { Platform } from 'react-native';
import { adaptiveStreamService } from './adaptiveStreamService';
import type { SyncedLyricLine } from './lyricsService';
import { getApiOrigin } from '../platform/detect';

export type BackdropSceneKey =
  | 'madinah'
  | 'makkah'
  | 'mosque'
  | 'nature'
  | 'rain'
  | 'night'
  | 'minimal';

export type BackdropSelection = 'auto' | BackdropSceneKey;
export type BackdropQualityTier = 'high' | 'medium' | 'low' | 'poster';

export interface BackdropLoopItem {
  id: string;
  url: string;
  urls?: {
    low?: string;
    medium?: string;
    high?: string;
  };
  posterUrl: string;
  durationSec: number;
  width: number;
  height: number;
}

export interface BackdropManifest {
  version: number;
  generatedAt?: string;
  madinah: BackdropLoopItem[];
  makkah: BackdropLoopItem[];
  mosque: BackdropLoopItem[];
  nature: BackdropLoopItem[];
  rain: BackdropLoopItem[];
  night: BackdropLoopItem[];
  minimal: BackdropLoopItem[];
}

export const BACKDROP_SCENE_OPTIONS: ReadonlyArray<{
  key: BackdropSelection;
  label: string;
}> = [
  { key: 'auto', label: 'Auto' },
  { key: 'minimal', label: 'Minimal Dark' },
  { key: 'madinah', label: 'Madinah' },
  { key: 'makkah', label: 'Makkah' },
  { key: 'mosque', label: 'Mosque' },
  { key: 'nature', label: 'Nature' },
  { key: 'rain', label: 'Rain' },
  { key: 'night', label: 'Night' },
];

export const CLIPS_BG_MANIFEST_PRIMARY =
  'https://lawaihmedia.zainaxes.com/clips-bg/manifest.json';
export const CLIPS_BG_MANIFEST_FALLBACK = '/r2/clips-bg/manifest.json';

const FALLBACK_POSTER_MANIFEST: BackdropManifest = {
  version: 1,
  madinah: [
    {
      id: 'fb-madinah-1',
      url: '',
      posterUrl: '/categories/naat-madinah.webp',
      durationSec: 18,
      width: 720,
      height: 1280,
    },
    {
      id: 'fb-madinah-2',
      url: '',
      posterUrl: '/categories/madinah-courtyard.webp',
      durationSec: 18,
      width: 720,
      height: 1280,
    },
  ],
  makkah: [
    {
      id: 'fb-makkah-1',
      url: '',
      posterUrl: '/categories/haramain-hajj.webp',
      durationSec: 18,
      width: 720,
      height: 1280,
    },
  ],
  mosque: [
    {
      id: 'fb-mosque-1',
      url: '',
      posterUrl: '/categories/islamic-arch.webp',
      durationSec: 18,
      width: 720,
      height: 1280,
    },
    {
      id: 'fb-mosque-2',
      url: '',
      posterUrl: '/categories/aulia-architecture.webp',
      durationSec: 18,
      width: 720,
      height: 1280,
    },
    {
      id: 'fb-mosque-3',
      url: '',
      posterUrl: '/categories/azan-minaret.webp',
      durationSec: 18,
      width: 720,
      height: 1280,
    },
  ],
  nature: [
    {
      id: 'fb-nature-1',
      url: '',
      posterUrl: '/categories/dua-ramzan.webp',
      durationSec: 18,
      width: 720,
      height: 1280,
    },
  ],
  rain: [
    {
      id: 'fb-rain-1',
      url: '',
      posterUrl: '/categories/namaz-prayer.webp',
      durationSec: 18,
      width: 720,
      height: 1280,
    },
  ],
  night: [
    {
      id: 'fb-night-1',
      url: '',
      posterUrl: '/categories/meraj-aqsa.webp',
      durationSec: 18,
      width: 720,
      height: 1280,
    },
  ],
  minimal: [],
};

let cachedManifest: BackdropManifest | null = null;
let manifestInFlight: Promise<BackdropManifest> | null = null;

function normalizeSceneList(raw: unknown): BackdropLoopItem[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === 'object'))
    .map((item, idx) => {
      const rawUrls =
        item.urls && typeof item.urls === 'object'
          ? (item.urls as Record<string, unknown>)
          : null;
      const urls = rawUrls
        ? {
            low: typeof rawUrls.low === 'string' && rawUrls.low ? rawUrls.low : undefined,
            medium:
              typeof rawUrls.medium === 'string' && rawUrls.medium ? rawUrls.medium : undefined,
            high: typeof rawUrls.high === 'string' && rawUrls.high ? rawUrls.high : undefined,
          }
        : undefined;
      const primaryUrl = String(item.url || urls?.high || urls?.medium || urls?.low || '');
      return {
        id: String(item.id || `bg-${idx}`),
        url: primaryUrl,
        urls,
        posterUrl: String(item.posterUrl || item.poster_url || ''),
        durationSec: Math.max(5, Number(item.durationSec || item.duration_sec || 18)),
        width: Number(item.width || 720),
        height: Number(item.height || 1280),
      };
    })
    .filter((item) => Boolean(item.url || item.urls?.low || item.urls?.medium || item.urls?.high || item.posterUrl));
}

function normalizeManifest(raw: unknown): BackdropManifest {
  if (!raw || typeof raw !== 'object') return FALLBACK_POSTER_MANIFEST;
  const obj = raw as Record<string, unknown>;
  const madinah = normalizeSceneList(obj.madinah);
  const makkah = normalizeSceneList(obj.makkah);
  const mosque = normalizeSceneList(obj.mosque);
  const nature = normalizeSceneList(obj.nature);
  const rain = normalizeSceneList(obj.rain);
  const night = normalizeSceneList(obj.night);
  return {
    version: Number(obj.version || 1),
    generatedAt: typeof obj.generatedAt === 'string' ? obj.generatedAt : undefined,
    madinah: madinah.length > 0 ? madinah : FALLBACK_POSTER_MANIFEST.madinah,
    makkah: makkah.length > 0 ? makkah : FALLBACK_POSTER_MANIFEST.makkah,
    mosque: mosque.length > 0 ? mosque : FALLBACK_POSTER_MANIFEST.mosque,
    nature: nature.length > 0 ? nature : FALLBACK_POSTER_MANIFEST.nature,
    rain: rain.length > 0 ? rain : FALLBACK_POSTER_MANIFEST.rain,
    night: night.length > 0 ? night : FALLBACK_POSTER_MANIFEST.night,
    minimal: [],
  };
}

export function primeBackdropManifest(rawJson: unknown): BackdropManifest {
  const parsed = normalizeManifest(rawJson);
  cachedManifest = parsed;
  return parsed;
}

export function getCachedBackdropManifest(): BackdropManifest | null {
  return cachedManifest;
}

export function selectInitialBackdropTier(): BackdropQualityTier {
  if (prefersReducedMotion() || isBackdropDataSaverActive()) return 'poster';
  const net = adaptiveStreamService.getNetworkMetrics();
  const et = (net.effectiveType || '').toLowerCase();
  if (net.saveData || et === 'slow-2g' || et === '2g') return 'poster';
  if (net.stallCountRecent >= 2 || et === '3g' || net.downlinkMbps < 2) return 'low';
  if (net.stallCountRecent >= 1 || net.downlinkMbps < 5 || !net.isWifi) return 'medium';
  return 'high';
}

export function stepDownBackdropTier(tier: BackdropQualityTier): BackdropQualityTier {
  if (tier === 'high') return 'medium';
  if (tier === 'medium') return 'low';
  return 'poster';
}

export function resolveBackdropVideoUrl(
  item: BackdropLoopItem | null | undefined,
  tier: BackdropQualityTier
): string {
  if (!item || tier === 'poster') return '';
  const urls = item.urls;
  if (tier === 'low') {
    return urls?.low || urls?.medium || item.url || urls?.high || '';
  }
  if (tier === 'medium') {
    return urls?.medium || urls?.low || item.url || urls?.high || '';
  }
  return urls?.high || item.url || urls?.medium || urls?.low || '';
}

export async function fetchBackdropManifest(): Promise<BackdropManifest> {
  if (cachedManifest) return cachedManifest;
  if (manifestInFlight) return manifestInFlight;

  manifestInFlight = (async () => {
    const fallbackUrl = `${getApiOrigin()}${CLIPS_BG_MANIFEST_FALLBACK}`;
    const urls =
      Platform.OS === 'web'
        ? [CLIPS_BG_MANIFEST_PRIMARY, fallbackUrl]
        : [CLIPS_BG_MANIFEST_PRIMARY];
    for (const url of urls) {
      try {
        const res = await fetch(url, { mode: 'cors' });
        if (res.ok) {
          const json = await res.json();
          const parsed = normalizeManifest(json);
          cachedManifest = parsed;
          return parsed;
        }
      } catch {
        // try next fallback URL
      }
    }
    cachedManifest = FALLBACK_POSTER_MANIFEST;
    return FALLBACK_POSTER_MANIFEST;
  })().finally(() => {
    manifestInFlight = null;
  });

  return manifestInFlight;
}

function hashClipKey(str: string): number {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export function getAutoScenePoolForCategory(categorySlug?: string | null): BackdropSceneKey[] {
  const cat = String(categorySlug || '').toLowerCase().trim();
  if (
    cat === 'naats' ||
    cat === 'nasheeds' ||
    cat === 'naat' ||
    cat === 'naat-sharif' ||
    cat === 'nasheed'
  ) {
    return ['madinah', 'mosque'];
  }
  if (cat === 'quran' || cat === 'quran-tilawat' || cat === 'tilawat') {
    return ['makkah', 'night'];
  }
  if (
    cat === 'bayans' ||
    cat === 'bayan' ||
    cat === 'tafsir-dars' ||
    cat === 'serene' ||
    cat === 'calm' ||
    cat === 'azkar'
  ) {
    return ['rain', 'nature'];
  }
  return ['rain', 'nature', 'night'];
}

export function prefersReducedMotion(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  try {
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

export function isBackdropDataSaverActive(): boolean {
  if (Platform.OS !== 'web') return false;
  const pref = adaptiveStreamService.getPreference();
  if (pref === 'low') return true;
  const net = adaptiveStreamService.getNetworkMetrics();
  const et = (net.effectiveType || '').toLowerCase();
  return Boolean(net.saveData || et === 'slow-2g' || et === '2g');
}

export interface ResolvedBackdrop {
  scene: BackdropSceneKey;
  item: BackdropLoopItem | null;
  backdropType: 'video' | 'image';
  posterOnly: boolean;
  isMinimal: boolean;
}

const prefetchedBackdropUrls = new Set<string>();

/**
 * Silently preloads the backdrop asset (poster image or video metadata) for upcoming clips (N+1 / N+2).
 */
export function prefetchClipBackdropAsset(
  resolved: ResolvedBackdrop | null | undefined,
  tier: BackdropQualityTier = 'medium'
): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined' || !resolved || !resolved.item) return;
  const posterUrl = resolved.item.posterUrl;
  if (posterUrl && !prefetchedBackdropUrls.has(posterUrl)) {
    prefetchedBackdropUrls.add(posterUrl);
    try {
      const img = new window.Image();
      img.decoding = 'async';
      img.src = posterUrl;
    } catch {
      // ignore prefetch error
    }
  }
  if (!resolved.posterOnly && resolved.backdropType === 'video') {
    const videoUrl = resolveBackdropVideoUrl(resolved.item, tier);
    if (videoUrl && !prefetchedBackdropUrls.has(videoUrl)) {
      prefetchedBackdropUrls.add(videoUrl);
      try {
        const link = document.createElement('link');
        link.rel = 'prefetch';
        link.as = 'video';
        link.href = videoUrl;
        document.head.appendChild(link);
      } catch {
        // ignore prefetch error
      }
    }
  }
}

function sceneFromBackdropId(backdropId?: string | null): BackdropSceneKey | null {
  const id = String(backdropId || '').toLowerCase();
  if (!id) return null;
  if (id.includes('madinah')) return 'madinah';
  if (id.includes('makkah')) return 'makkah';
  if (id.includes('mosque')) return 'mosque';
  if (id.includes('nature')) return 'nature';
  if (id.includes('rain')) return 'rain';
  if (id.includes('night')) return 'night';
  return null;
}

export function resolveClipBackdrop(params: {
  clipId: string;
  categorySlug?: string | null;
  selection: BackdropSelection;
  manifest: BackdropManifest | null;
  prevLoopUrl?: string | null;
  backdropType?: 'video' | 'image' | null;
  backdropId?: string | null;
}): ResolvedBackdrop {
  const { clipId, categorySlug, selection, manifest, prevLoopUrl, backdropType, backdropId } = params;
  const reducedMotion = prefersReducedMotion();
  const dataSaver = isBackdropDataSaverActive();
  const forcePoster = reducedMotion || dataSaver || backdropType === 'image';

  if (selection === 'minimal') {
    return { scene: 'minimal', item: null, backdropType: 'image', posterOnly: true, isMinimal: true };
  }

  const m = manifest || FALLBACK_POSTER_MANIFEST;
  const hintedScene = selection === 'auto' ? sceneFromBackdropId(backdropId) : null;
  const targetKeys: BackdropSceneKey[] =
    selection !== 'auto'
      ? [selection]
      : hintedScene
        ? [hintedScene, ...getAutoScenePoolForCategory(categorySlug).filter((s) => s !== hintedScene)]
        : getAutoScenePoolForCategory(categorySlug);

  const poolWithScene: Array<{ scene: BackdropSceneKey; item: BackdropLoopItem }> = [];
  for (const key of targetKeys) {
    if (key === 'minimal') continue;
    const list = m[key] || [];
    for (const item of list) {
      poolWithScene.push({ scene: key, item });
    }
  }

  if (poolWithScene.length === 0) {
    const fallbackOrder: BackdropSceneKey[] = ['madinah', 'makkah', 'mosque', 'nature', 'rain', 'night'];
    for (const key of fallbackOrder) {
      for (const item of m[key] || []) {
        poolWithScene.push({ scene: key, item });
      }
      if (poolWithScene.length > 0 && selection !== 'auto') break;
    }
  }

  if (poolWithScene.length === 0) {
    return {
      scene: targetKeys[0] || 'minimal',
      item: null,
      backdropType: 'image',
      posterOnly: true,
      isMinimal: true,
    };
  }

  const seed = backdropId ? `${clipId}:${backdropId}` : clipId || 'lawaih';
  const idx = hashClipKey(seed) % poolWithScene.length;
  let picked = poolWithScene[idx];
  const getItemKey = (item: BackdropLoopItem) => item.url || item.posterUrl;
  if (poolWithScene.length > 1 && prevLoopUrl && getItemKey(picked.item) === prevLoopUrl) {
    picked = poolWithScene[(idx + 1) % poolWithScene.length];
  }

  const hasVideoUrl = Boolean(
    picked.item.url || picked.item.urls?.low || picked.item.urls?.medium || picked.item.urls?.high
  );
  const resolvedType: 'video' | 'image' =
    !forcePoster && hasVideoUrl && backdropType !== 'image' ? 'video' : 'image';

  return {
    scene: picked.scene,
    item: picked.item,
    backdropType: resolvedType,
    posterOnly: resolvedType === 'image',
    isMinimal: false,
  };
}

/**
 * Snap [clipStartSec, clipEndSec] to nearest complete lyric line boundaries
 * (never cutting mid-word), preserving the ~45s (38s–50s) virtual clip window.
 */
export function snapClipWindowToLyricLines(
  rawStartSec: number,
  rawEndSec: number,
  lines?: SyncedLyricLine[] | null
): { startSec: number; endSec: number } {
  const baseStart = Math.max(0, Number(rawStartSec) || 0);
  const rawSpan = (Number(rawEndSec) || baseStart + 45) - baseStart;
  const baseDur = Math.max(12, Math.min(57, rawSpan));
  const baseEnd = baseStart + baseDur;

  if (!lines || lines.length === 0) {
    return { startSec: baseStart, endSec: baseEnd };
  }

  let startIdx = 0;
  let bestStartDist = Infinity;
  for (let i = 0; i < lines.length; i += 1) {
    const lineStart = Math.max(0, Number(lines[i].start) || 0);
    const dist = Math.abs(lineStart - baseStart);
    if (dist < bestStartDist) {
      bestStartDist = dist;
      startIdx = i;
    }
  }

  if (bestStartDist > 5) {
    return { startSec: baseStart, endSec: baseEnd };
  }

  const snappedStart = Math.max(0, Number(lines[startIdx].start) || 0);
  const minEnd = snappedStart + 38;
  const maxEnd = snappedStart + 50;

  let chosenEnd = Math.max(minEnd, Math.min(maxEnd, baseEnd));
  for (let j = startIdx; j < lines.length; j += 1) {
    const lineEnd = Math.max(
      Number(lines[j].end) || (Number(lines[j].start) || 0) + 3,
      Number(lines[j].start) || 0
    );
    if (lineEnd >= minEnd && lineEnd <= maxEnd) {
      chosenEnd = lineEnd;
    } else if (lineEnd > maxEnd) {
      if (j === startIdx) {
        chosenEnd = maxEnd;
      }
      break;
    }
  }

  return {
    startSec: snappedStart,
    endSec: Math.max(snappedStart + 12, Math.min(snappedStart + 57, chosenEnd)),
  };
}
