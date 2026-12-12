/**
 * Taffarus Unified Audio Identifier — Tier 1 Configuration & Lock Thresholds
 *
 * Asset Hosting:
 *  - Optional `VITE_TILAWA_ASSET_BASE_URL` (or `EXPO_PUBLIC_TILAWA_ASSET_BASE_URL`)
 *    allows serving immutable Tilawa v2 models/reference/WASM from Taffarus's Cloudflare R2 CDN.
 *  - When unset, falls back cleanly to `@tilawa/core`'s default `https://tilawa.dev/v2/`.
 *
 * Model Tiering:
 *  - `'auto'` automatically downloads Lite (~25 MB) on phones / < 4 GB RAM devices and
 *    Full (~68 MB) on desktop / high-RAM devices, cached permanently in Cache API.
 */

export const DEFAULT_TILAWA_V2_ASSET_BASE_URL = 'https://tilawa.dev/v2/';

export const TILAWA_MODEL_SET = 'v2' as const;
export const TILAWA_MODEL_TIER = 'auto' as const;
export const TILAWA_CACHE_NAME = 'tilawa-models';
export const TILAWA_WORKER_SCRIPT_PATH = '/tadabbur-workers/tilawa-identify-worker.js';
export const TILAWA_ORT_WASM_PATH = '/tadabbur-workers/ort/';

/** Minimum top-candidate confidence (0..1) required to auto-lock onto a single Ayah */
export const MIN_LOCK_CONFIDENCE = 0.78;

/** Top candidate must beat runner-up (#2) by at least 0.30 (30%) to auto-lock (prevents Mutashabihat guesses) */
export const MIN_RUNNER_UP_MARGIN = 0.30;

/** After 10s without a confident lock, inform the user we are narrowing down the Surah */
export const SOFT_TIMEOUT_MS = 10_000;

/** After 16s without a confident lock, cleanly stop mic and present disambiguation cards or clean retry */
export const HARD_TIMEOUT_MS = 16_000;

/** Below this normalized RMS threshold, audio is treated as silence */
export const SILENCE_RMS_THRESHOLD = 0.008;

/** Warn the user after 4 seconds of continuous silence */
export const SILENCE_WARN_AFTER_MS = 4_000;

/** Brief confirmation hold before auto-navigating to the verified Mushaf Ayah */
export const LOCK_NAVIGATE_DELAY_MS = 450;

/** Target sample rate expected by Tilawa v2 acoustic models */
export const TARGET_SAMPLE_RATE = 16_000 as const;

/** Frame emission interval (~128 ms = 2048 samples at 16 kHz) for smooth streaming & low overhead */
export const WORKLET_FRAME_SAMPLES_16K = 2048;

/** Maximum disambiguation cards shown when Mutashabihat remains ambiguous */
export const MAX_DISAMBIGUATION_CANDIDATES = 4;

/** Phase 2 rolling audio ring buffer capacity: 8 seconds @ 16 kHz mono Int16 (256 KB RAM) */
export const RING_BUFFER_MAX_SECONDS = 8;
export const RING_BUFFER_MAX_SAMPLES = TARGET_SAMPLE_RATE * RING_BUFFER_MAX_SECONDS;

/** Waterfall trigger: if Tier 1 has no Quran lock/strong narrowing after 6.5s, escalate to Tier 2 */
export const TIER2_WATERFALL_TRIGGER_MS = 6_500;

/** Manual Stop before 6.5s triggers Tier 2 if at least 3.5s of non-silent speech was captured */
export const TIER2_MIN_MANUAL_STOP_SPEECH_MS = 3_500;

/** Minimum buffered audio required to offer 1-tap Try Cloud Boost on no_match */
export const TIER2_MIN_CLOUD_BOOST_AUDIO_MS = 1_500;

/** Brief preview delay (600ms) before handing off a matched Taffarus track to the host audio player */
export const LAWAIH_TRACK_HANDOFF_DELAY_MS = 600;

/** Cloudflare Worker endpoint path for Tier 2 Catalog Match & Noisy-Quran Cloud Boost */
export const IDENTIFY_AUDIO_API_PATH = '/api/identify/audio';

/**
 * Normalizes a configured base URL to always end with a trailing slash.
 * Returns `undefined` for empty/invalid values so `@tilawa/core` uses its built-in default.
 */
export function normalizeAssetBaseUrl(raw?: string | null): string | undefined {
  if (!raw || typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (!/^https?:\/\//i.test(trimmed)) return undefined;
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

/**
 * Resolves the active Tilawa v2 asset base URL from environment overrides,
 * defaulting to `https://tilawa.dev/v2/` when unset.
 */
export function resolveTilawaAssetBaseUrl(
  envOverride?: Record<string, string | undefined>
): string {
  const candidates: Array<string | undefined> = [];

  if (envOverride) {
    candidates.push(
      envOverride.VITE_TILAWA_ASSET_BASE_URL,
      envOverride.EXPO_PUBLIC_TILAWA_ASSET_BASE_URL
    );
  }

  try {
    if (typeof process !== 'undefined' && process.env) {
      candidates.push(
        process.env.VITE_TILAWA_ASSET_BASE_URL,
        process.env.EXPO_PUBLIC_TILAWA_ASSET_BASE_URL
      );
    }
  } catch {
    // ignore process access errors in sandboxed browsers
  }

  try {
    const metaEnv = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env;
    if (metaEnv) {
      candidates.push(metaEnv.VITE_TILAWA_ASSET_BASE_URL);
    }
  } catch {
    // ignore import.meta.env unavailability under CJS/Metro
  }

  for (const candidate of candidates) {
    const normalized = normalizeAssetBaseUrl(candidate);
    if (normalized) return normalized;
  }

  return DEFAULT_TILAWA_V2_ASSET_BASE_URL;
}

/**
 * Resolves the self-hosted onnxruntime-web WASM path on the current origin so
 * WASM loads deterministically and works offline without CDN version mismatches.
 */
export function resolveOrtWasmPaths(origin?: string): string | undefined {
  const baseOrigin =
    origin ?? (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : undefined);
  if (!baseOrigin || baseOrigin === 'null') return undefined;
  return `${baseOrigin.replace(/\/+$/, '')}${TILAWA_ORT_WASM_PATH}`;
}

/**
 * Resolves the dedicated Web Worker bundle URL.
 */
export function resolveIdentifyWorkerUrl(origin?: string): string {
  const baseOrigin =
    origin ?? (typeof window !== 'undefined' && window.location?.origin ? window.location.origin : '');
  if (!baseOrigin || baseOrigin === 'null') return TILAWA_WORKER_SCRIPT_PATH;
  return `${baseOrigin.replace(/\/+$/, '')}${TILAWA_WORKER_SCRIPT_PATH}`;
}
