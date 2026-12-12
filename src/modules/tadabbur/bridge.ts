/**
 * Taffarus Tadabbur & Guide — Host Isolation Contract (tadabbur-bridge/v1)
 *
 * CRITICAL ISOLATION RULE:
 * Files inside `src/modules/tadabbur/` MUST NEVER import Taffarus Home, Clips,
 * Creator Studio, LawaihContext, or global media engines directly.
 * All host capabilities flow exclusively through this typed bridge.
 */

export type TadabburPlatform = 'web' | 'android' | 'tauri';

export type TadabburErrorCode =
  | 'unavailable'
  | 'cancelled'
  | 'unauthorized'
  | 'storage_full'
  | 'stale_revision'
  | 'incompatible_pack'
  | 'integrity_failure'
  | 'network_timeout';

export class TadabburBridgeError extends Error {
  readonly code: TadabburErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(code: TadabburErrorCode, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'TadabburBridgeError';
    this.code = code;
    this.details = details;
  }
}

export interface TadabburUserSession {
  userId: string;
  displayName?: string;
  /** UI visibility hint only — server ALWAYS rechecks real grants on every privileged call */
  uiRoleHints?: ReadonlyArray<'editor' | 'reviewer' | 'mufti_reviewer' | 'publisher'>;
}

export interface TadabburReferenceTarget {
  type: 'ayah' | 'surah' | 'masail' | 'offline' | 'saved' | 'admin_verify' | 'admin_masail';
  surahId?: number;
  ayahNumber?: number;
  wordId?: string;
  slug?: string;
}

export interface TadabburConfig {
  platform: TadabburPlatform;
  environment: 'local' | 'staging' | 'production';
  routeBase: string;
  apiBaseUrl: string;
  packBaseUrl: string;
  shareBaseUrl: string;
  defaultLocale: 'en' | 'ur' | 'roman_ur' | 'tr' | 'id' | 'bn' | 'fr' | 'hi';
  defaultScript: 'uthmani' | 'indopak';
  /** Pinned Ed25519 public keys keyed by keyId (SPKI PEM or base64 DER) */
  publicSigningKeys: Record<string, string>;
  supportedPackSchemaVersions: readonly string[];
  allowFixtureTrustRoot?: boolean;
}

export interface MediaPlaybackLease {
  readonly leaseId: string;
  readonly active: boolean;
  release(): void;
}

export interface TadabburMediaAdapter {
  readonly supported: boolean;
  acquireFocus(signal?: AbortSignal): Promise<MediaPlaybackLease>;
  releaseFocus(leaseId: string): void;
  pauseExternalAudio(): Promise<void>;
  playExternalTrack(params: {
    trackId: string;
    startSec: number;
    endSec?: number;
    playbackRate?: 0.75 | 1;
    leaseId: string;
    signal?: AbortSignal;
  }): Promise<void>;
  onInterruption(listener: (reason: 'call' | 'headset' | 'external_play' | 'background') => void): () => void;
}

export interface StagedInstallHandle {
  readonly installId: string;
  readonly packId: string;
  readonly releaseSequence: number;
}

export interface InstalledPackRecord {
  packId: string;
  editionSlug: string;
  layerKind: string;
  releaseSequence: number;
  revisionId: string;
  manifestDigest: string;
  installedAt: string;
  bytesInstalled: number;
  quarantined?: boolean;
  quarantineReason?: string;
}

export interface TadabburStorageAdapter {
  beginInstall(packId: string, releaseSequence: number, estimatedBytes: number, signal?: AbortSignal): Promise<StagedInstallHandle>;
  stage(handle: StagedInstallHandle, objectKey: string, payload: Uint8Array, signal?: AbortSignal): Promise<void>;
  verify(handle: StagedInstallHandle, expectedDigests: Record<string, string>): Promise<boolean>;
  commit(handle: StagedInstallHandle, record: InstalledPackRecord): Promise<void>;
  abort(handle: StagedInstallHandle): Promise<void>;
  getActiveRelease(env: string): Promise<{ releaseSequence: number; manifestDigest: string; lastCheckedAt: string } | null>;
  setActiveRelease(env: string, info: { releaseSequence: number; manifestDigest: string; lastCheckedAt: string }): Promise<void>;
  listInstalled(): Promise<InstalledPackRecord[]>;
  read(objectKey: string): Promise<Uint8Array | null>;
  removeLayer(packId: string): Promise<{ freedBytes: number }>;
  quarantineRevision(revisionId: string, reason: string): Promise<number>;
  getUsageBytes(): Promise<{ usedBytes: number; quotaBytes: number }>;
  /** Scoped private study key-value persistence (strictly separated from content packs) */
  readUserStore(scopeKey: string): Promise<string | null>;
  writeUserStore(scopeKey: string, value: string): Promise<void>;
  clearUserStore(scopeKey: string): Promise<void>;
}

export interface TadabburCapabilities {
  canOpenClips: boolean;
  canShare: boolean;
  canNotify: boolean;
  canWakeLock: boolean;
  canDetectWifi: boolean;
  canUseVoiceInput: boolean;
  isWifiConnected?: () => boolean | null;
}

export interface TadabburBridge {
  readonly contractVersion: 'tadabbur-bridge/v1';
  readonly config: TadabburConfig;
  readonly capabilities: TadabburCapabilities;
  readonly media: TadabburMediaAdapter;
  readonly storage: TadabburStorageAdapter;
  getUser(): TadabburUserSession | null;
  onSessionChange(listener: (session: TadabburUserSession | null) => void): () => void;
  openReference(target: TadabburReferenceTarget): void;
  onNavigateBack(): void;
  openInClips?(params: { referenceId: string; revisionId: string }): Promise<void>;
  shareLink?(params: { title: string; url: string }): Promise<boolean>;
  requestWakeLock?(): Promise<() => void>;
}

const ALLOWED_SCHEMES = new Set(['https:', 'http:', 'capacitor:', 'tauri:']);

export function validateOriginUrl(rawUrl: string, allowHttpLocalhost = true): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new TadabburBridgeError('unavailable', `Invalid origin URL: ${rawUrl}`);
  }
  if (!ALLOWED_SCHEMES.has(parsed.protocol)) {
    throw new TadabburBridgeError('unauthorized', `Disallowed URL scheme: ${parsed.protocol}`);
  }
  if (parsed.protocol === 'http:') {
    const isLocal = parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
    if (!allowHttpLocalhost || !isLocal) {
      throw new TadabburBridgeError('unauthorized', `Insecure http origin rejected: ${parsed.origin}`);
    }
  }
  return parsed.origin;
}

export function validateRouteBase(routeBase: string): string {
  const trimmed = String(routeBase || '/').trim();
  if (!trimmed.startsWith('/') || trimmed.includes('..') || trimmed.includes('://')) {
    throw new TadabburBridgeError('unavailable', `Invalid routeBase: ${routeBase}`);
  }
  return trimmed === '/' ? '/' : trimmed.replace(/\/+$/, '');
}

/**
 * Global kill switch for Taffarus Tadabbur & Guide.
 * Public entry points stay OFF by default until explicitly enabled by the owner.
 */
export function isTadabburEnabled(): boolean {
  try {
    if (typeof process !== 'undefined' && process.env) {
      if (process.env.EXPO_PUBLIC_TADABBUR_ENABLED === '1' || process.env.VITE_TADABBUR_ENABLED === '1') {
        return true;
      }
      if (process.env.EXPO_PUBLIC_TADABBUR_ENABLED === '0' || process.env.VITE_TADABBUR_ENABLED === '0') {
        return false;
      }
    }
    if (typeof window !== 'undefined') {
      if (typeof window.localStorage !== 'undefined') {
        const override = window.localStorage.getItem('lawaih_tadabbur_staging_enabled');
        if (override === '1') return true;
        if (override === '0') return false;
      }
      return true;
    }
  } catch {
    // ignore storage/env access errors
  }
  return false;
}
