/**
 * Deterministic in-memory Fake Host Adapter for isolated Tadabbur tests
 * and standalone rehearsal. Zero external network or Lawaih host dependencies.
 */
import {
  InstalledPackRecord,
  MediaPlaybackLease,
  StagedInstallHandle,
  TadabburBridge,
  TadabburBridgeError,
  TadabburCapabilities,
  TadabburConfig,
  TadabburReferenceTarget,
  TadabburUserSession,
  validateOriginUrl,
  validateRouteBase,
} from './bridge';

async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const webCrypto = typeof globalThis !== 'undefined' ? (globalThis as { crypto?: Crypto }).crypto : undefined;
  if (webCrypto?.subtle) {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const buf = await webCrypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  throw new TadabburBridgeError('unavailable', 'WebCrypto SHA-256 subtle API unavailable');
}

export interface FakeHostController {
  bridge: TadabburBridge;
  setUser: (user: TadabburUserSession | null) => void;
  triggerInterruption: (reason: 'call' | 'headset' | 'external_play' | 'background') => void;
  setQuotaBytes: (quota: number) => void;
  getNavLog: () => TadabburReferenceTarget[];
  getBackCount: () => number;
  getActiveLeaseIds: () => string[];
  getPausedExternalCount: () => number;
  getUserStoreKeys: () => string[];
}

export function createFakeHostAdapter(opts?: {
  initialUser?: TadabburUserSession | null;
  quotaBytes?: number;
  config?: Partial<TadabburConfig>;
  capabilities?: Partial<TadabburCapabilities>;
}): FakeHostController {
  let currentUser: TadabburUserSession | null = opts?.initialUser ?? null;
  let quotaBytes = opts?.quotaBytes ?? 50 * 1024 * 1024;
  let backCount = 0;
  let pausedExternalCount = 0;
  let leaseCounter = 0;
  let installCounter = 0;

  const sessionListeners = new Set<(s: TadabburUserSession | null) => void>();
  const interruptionListeners = new Set<(r: 'call' | 'headset' | 'external_play' | 'background') => void>();
  const navLog: TadabburReferenceTarget[] = [];
  const activeLeases = new Set<string>();

  const objects = new Map<string, Uint8Array>();
  const staged = new Map<string, { handle: StagedInstallHandle; entries: Map<string, Uint8Array> }>();
  const installed = new Map<string, InstalledPackRecord>();
  const activeReleases = new Map<string, { releaseSequence: number; manifestDigest: string; lastCheckedAt: string }>();
  const userStores = new Map<string, string>();

  const config: TadabburConfig = {
    platform: opts?.config?.platform ?? 'web',
    environment: opts?.config?.environment ?? 'local',
    routeBase: validateRouteBase(opts?.config?.routeBase ?? '/tadabbur'),
    apiBaseUrl: validateOriginUrl(opts?.config?.apiBaseUrl ?? 'http://localhost:3000'),
    packBaseUrl: validateOriginUrl(opts?.config?.packBaseUrl ?? 'http://localhost:3000'),
    shareBaseUrl: validateOriginUrl(opts?.config?.shareBaseUrl ?? 'https://lawaih.zainaxes.com'),
    defaultLocale: opts?.config?.defaultLocale ?? 'en',
    defaultScript: opts?.config?.defaultScript ?? 'uthmani',
    publicSigningKeys: opts?.config?.publicSigningKeys ?? {},
    supportedPackSchemaVersions: opts?.config?.supportedPackSchemaVersions ?? ['tadabbur-pack/v1'],
    allowFixtureTrustRoot: opts?.config?.allowFixtureTrustRoot ?? true,
  };

  const capabilities: TadabburCapabilities = {
    canOpenClips: opts?.capabilities?.canOpenClips ?? false,
    canShare: opts?.capabilities?.canShare ?? false,
    canNotify: opts?.capabilities?.canNotify ?? false,
    canWakeLock: opts?.capabilities?.canWakeLock ?? false,
    canDetectWifi: opts?.capabilities?.canDetectWifi ?? false,
    canUseVoiceInput: opts?.capabilities?.canUseVoiceInput ?? false,
    isWifiConnected: opts?.capabilities?.isWifiConnected,
  };

  const computeUsedBytes = () => {
    let total = 0;
    for (const v of objects.values()) total += v.byteLength;
    return total;
  };

  const bridge: TadabburBridge = {
    contractVersion: 'tadabbur-bridge/v1',
    config,
    capabilities,
    getUser: () => currentUser,
    onSessionChange: (listener) => {
      sessionListeners.add(listener);
      return () => sessionListeners.delete(listener);
    },
    openReference: (target) => {
      navLog.push(target);
    },
    onNavigateBack: () => {
      backCount += 1;
    },
    media: {
      supported: true,
      async acquireFocus(signal?: AbortSignal): Promise<MediaPlaybackLease> {
        if (signal?.aborted) {
          throw new TadabburBridgeError('cancelled', 'Media focus acquisition aborted');
        }
        // Release prior lease so double playback is impossible
        activeLeases.clear();
        pausedExternalCount += 1;
        leaseCounter += 1;
        const leaseId = `lease-${leaseCounter}`;
        activeLeases.add(leaseId);
        const lease: MediaPlaybackLease = {
          leaseId,
          get active() {
            return activeLeases.has(leaseId);
          },
          release() {
            activeLeases.delete(leaseId);
          },
        };
        if (signal) {
          signal.addEventListener('abort', () => activeLeases.delete(leaseId), { once: true });
        }
        return lease;
      },
      releaseFocus(leaseId: string) {
        activeLeases.delete(leaseId);
      },
      async pauseExternalAudio() {
        pausedExternalCount += 1;
      },
      async playExternalTrack(params) {
        if (params.signal?.aborted) {
          throw new TadabburBridgeError('cancelled', 'Playback aborted');
        }
        if (!activeLeases.has(params.leaseId)) {
          throw new TadabburBridgeError('stale_revision', 'Playback attempted with released/stale lease');
        }
        if (!params.trackId || !Number.isFinite(params.startSec) || params.startSec < 0) {
          throw new TadabburBridgeError('unavailable', 'Invalid track parameters');
        }
      },
      onInterruption(listener) {
        interruptionListeners.add(listener);
        return () => interruptionListeners.delete(listener);
      },
    },
    storage: {
      async beginInstall(packId, releaseSequence, estimatedBytes, signal) {
        if (signal?.aborted) throw new TadabburBridgeError('cancelled', 'Install aborted');
        if (computeUsedBytes() + estimatedBytes > quotaBytes) {
          throw new TadabburBridgeError('storage_full', 'Insufficient local storage quota', {
            usedBytes: computeUsedBytes(),
            estimatedBytes,
            quotaBytes,
          });
        }
        installCounter += 1;
        const handle: StagedInstallHandle = {
          installId: `inst-${installCounter}`,
          packId,
          releaseSequence,
        };
        staged.set(handle.installId, { handle, entries: new Map() });
        return handle;
      },
      async stage(handle, objectKey, payload, signal) {
        if (signal?.aborted) {
          staged.delete(handle.installId);
          throw new TadabburBridgeError('cancelled', 'Staging aborted');
        }
        const entry = staged.get(handle.installId);
        if (!entry) throw new TadabburBridgeError('stale_revision', 'Unknown install handle');
        if (computeUsedBytes() + payload.byteLength > quotaBytes) {
          staged.delete(handle.installId);
          throw new TadabburBridgeError('storage_full', 'Quota exceeded during stage');
        }
        entry.entries.set(objectKey, new Uint8Array(payload));
      },
      async verify(handle, expectedDigests) {
        const entry = staged.get(handle.installId);
        if (!entry) return false;
        for (const [key, expectedHex] of Object.entries(expectedDigests)) {
          const bytes = entry.entries.get(key);
          if (!bytes) return false;
          const actual = await sha256HexBytes(bytes);
          if (actual !== expectedHex) return false;
        }
        return true;
      },
      async commit(handle, record) {
        const entry = staged.get(handle.installId);
        if (!entry) throw new TadabburBridgeError('stale_revision', 'Install handle missing at commit');
        for (const [key, bytes] of entry.entries.entries()) {
          objects.set(key, bytes);
        }
        installed.set(record.packId, { ...record });
        staged.delete(handle.installId);
      },
      async abort(handle) {
        staged.delete(handle.installId);
      },
      async getActiveRelease(env) {
        return activeReleases.get(env) ?? null;
      },
      async setActiveRelease(env, info) {
        activeReleases.set(env, { ...info });
      },
      async listInstalled() {
        return Array.from(installed.values()).map((r) => ({ ...r }));
      },
      async read(objectKey) {
        const b = objects.get(objectKey);
        return b ? new Uint8Array(b) : null;
      },
      async removeLayer(packId) {
        const existing = installed.get(packId);
        if (!existing) return { freedBytes: 0 };
        installed.delete(packId);
        return { freedBytes: existing.bytesInstalled };
      },
      async quarantineRevision(revisionId, reason) {
        let count = 0;
        for (const rec of installed.values()) {
          if (rec.revisionId === revisionId) {
            rec.quarantined = true;
            rec.quarantineReason = reason;
            count += 1;
          }
        }
        return count;
      },
      async getUsageBytes() {
        return { usedBytes: computeUsedBytes(), quotaBytes };
      },
      async readUserStore(scopeKey) {
        return userStores.get(scopeKey) ?? null;
      },
      async writeUserStore(scopeKey, value) {
        userStores.set(scopeKey, value);
      },
      async clearUserStore(scopeKey) {
        userStores.delete(scopeKey);
      },
    },
  };

  return {
    bridge,
    setUser(user) {
      currentUser = user;
      for (const fn of sessionListeners) fn(user);
    },
    triggerInterruption(reason) {
      activeLeases.clear();
      for (const fn of interruptionListeners) fn(reason);
    },
    setQuotaBytes(q) {
      quotaBytes = q;
    },
    getNavLog: () => [...navLog],
    getBackCount: () => backCount,
    getActiveLeaseIds: () => Array.from(activeLeases),
    getPausedExternalCount: () => pausedExternalCount,
    getUserStoreKeys: () => Array.from(userStores.keys()),
  };
}
