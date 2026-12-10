/**
 * Lawaih Host Adapter for TadabburBridge.
 *
 * Lives OUTSIDE `src/modules/tadabbur/` so ONLY the host app imports both
 * Lawaih services and the Tadabbur bridge contract.
 */
import { Platform } from 'react-native';
import {
  InstalledPackRecord,
  MediaPlaybackLease,
  StagedInstallHandle,
  TadabburBridge,
  TadabburBridgeError,
  TadabburPlatform,
  TadabburReferenceTarget,
  TadabburUserSession,
  validateOriginUrl,
  validateRouteBase,
} from '../modules/tadabbur/bridge';
import { getApiOrigin, isCapacitorNative, isTauriDesktop } from '../platform/detect';
import { createIdbStore } from '../services/idbStore';

const tadabburIdb = createIdbStore('lawaih_tadabbur_db', 'tadabbur_kv');
const idbGet = <T = unknown>(key: string) => tadabburIdb.getItem<T>(key);
const idbSet = <T = unknown>(key: string, val: T) => tadabburIdb.setItem<T>(key, val);
const idbDel = (key: string) => tadabburIdb.removeItem(key);

export interface LawaihHostBridgeInputs {
  getSession: () => TadabburUserSession | null;
  subscribeSession: (listener: (session: TadabburUserSession | null) => void) => () => void;
  navigate: (path: string) => void;
  goBack: () => void;
  pauseHostPlayback: () => Promise<void>;
  playHostTrack?: (trackId: string, startSec: number) => Promise<void>;
  routeBase?: string;
}

const PACK_INDEX_KEY = 'lawaih_tadabbur_installed_packs_v1';
const ACTIVE_REL_PREFIX = 'lawaih_tadabbur_active_rel_v1::';
const OBJ_PREFIX = 'lawaih_tadabbur_obj_v1::';
const USER_PREFIX = 'lawaih_tadabbur_user_v1::';

function resolveHostPlatform(): TadabburPlatform {
  if (isTauriDesktop()) return 'tauri';
  if (isCapacitorNative() || Platform.OS === 'android') return 'android';
  return 'web';
}

function targetToPath(routeBase: string, target: TadabburReferenceTarget): string {
  const base = routeBase === '/' ? '' : routeBase;
  if (target.type === 'offline') return `${base}/offline`;
  if (target.type === 'saved') return `${base}/saved`;
  if (target.type === 'admin_verify') return `${base}/admin/verify/${target.surahId || 1}`;
  if (target.type === 'admin_masail') return `${base}/admin/masail`;
  if (target.type === 'masail' && target.slug) return `/masail/${encodeURIComponent(target.slug)}`;
  if (target.type === 'ayah' && target.surahId) {
    return `${base}/${target.surahId}${target.ayahNumber ? `/${target.ayahNumber}` : ''}`;
  }
  if (target.type === 'surah' && target.surahId) {
    return `${base}/${target.surahId}`;
  }
  return base || '/';
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function createLawaihTadabburBridge(inputs: LawaihHostBridgeInputs): TadabburBridge {
  const platform = resolveHostPlatform();
  const routeBase = validateRouteBase(inputs.routeBase ?? '/tadabbur');
  const origin = validateOriginUrl(
    getApiOrigin() || (typeof window !== 'undefined' ? window.location.origin : 'https://lawaih.zainaxes.com')
  );

  const configuredPackOrigin =
    (typeof process !== 'undefined' &&
      (process.env?.EXPO_PUBLIC_TADABBUR_PACK_BASE_URL ||
        process.env?.VITE_TADABBUR_PACK_BASE_URL)) ||
    '';
  const packBaseUrl = configuredPackOrigin
    ? validateOriginUrl(configuredPackOrigin)
    : origin;

  let leaseSeq = 0;
  let activeLeaseId: string | null = null;
  let installSeq = 0;
  const stagedMap = new Map<string, Map<string, Uint8Array>>();
  const interruptionListeners = new Set<(reason: 'call' | 'headset' | 'external_play' | 'background') => void>();

  return {
    contractVersion: 'tadabbur-bridge/v1',
    config: {
      platform,
      environment: origin.includes('localhost') || origin.includes('127.0.0.1') ? 'local' : 'staging',
      routeBase,
      apiBaseUrl: origin,
      packBaseUrl,
      shareBaseUrl: 'https://lawaih.zainaxes.com',
      defaultLocale: 'en',
      defaultScript: 'uthmani',
      publicSigningKeys: {},
      supportedPackSchemaVersions: ['tadabbur-pack/v1'],
      allowFixtureTrustRoot: false,
    },
    capabilities: {
      canOpenClips: true,
      canShare: typeof navigator !== 'undefined' && typeof navigator.share === 'function',
      canNotify: typeof Notification !== 'undefined',
      canWakeLock: typeof navigator !== 'undefined' && 'wakeLock' in navigator,
      canDetectWifi: typeof navigator !== 'undefined' && 'connection' in navigator,
      canUseVoiceInput:
        typeof window !== 'undefined' &&
        ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window),
      isWifiConnected: () => {
        try {
          const conn = (navigator as any)?.connection;
          if (!conn || !conn.type) return null;
          return conn.type === 'wifi' || conn.type === 'ethernet';
        } catch {
          return null;
        }
      },
    },
    getUser: inputs.getSession,
    onSessionChange: inputs.subscribeSession,
    openReference: (target) => {
      inputs.navigate(targetToPath(routeBase, target));
    },
    onNavigateBack: inputs.goBack,
    async openInClips({ referenceId, revisionId }) {
      if (!referenceId || !revisionId) {
        throw new TadabburBridgeError('unavailable', 'Approved reference and revision required for Clips');
      }
      inputs.navigate(`/clips?ref=${encodeURIComponent(referenceId)}&rev=${encodeURIComponent(revisionId)}`);
    },
    async shareLink({ title, url }) {
      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        await navigator.share({ title, url });
        return true;
      }
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        return true;
      }
      return false;
    },
    media: {
      supported: true,
      async acquireFocus(signal): Promise<MediaPlaybackLease> {
        if (signal?.aborted) throw new TadabburBridgeError('cancelled', 'Focus acquisition cancelled');
        await inputs.pauseHostPlayback();
        leaseSeq += 1;
        const leaseId = `lawaih-lease-${leaseSeq}`;
        activeLeaseId = leaseId;
        return {
          leaseId,
          get active() {
            return activeLeaseId === leaseId;
          },
          release() {
            if (activeLeaseId === leaseId) activeLeaseId = null;
          },
        };
      },
      releaseFocus(leaseId) {
        if (activeLeaseId === leaseId) activeLeaseId = null;
      },
      pauseExternalAudio: inputs.pauseHostPlayback,
      async playExternalTrack({ trackId, startSec, leaseId, signal }) {
        if (signal?.aborted) throw new TadabburBridgeError('cancelled', 'Track playback cancelled');
        if (activeLeaseId !== leaseId) {
          throw new TadabburBridgeError('stale_revision', 'Stale media focus lease');
        }
        if (inputs.playHostTrack) {
          await inputs.playHostTrack(trackId, Math.max(0, startSec));
        }
      },
      onInterruption(listener) {
        interruptionListeners.add(listener);
        const onVis = () => {
          if (typeof document !== 'undefined' && document.visibilityState === 'hidden') {
            listener('background');
          }
        };
        if (typeof document !== 'undefined') {
          document.addEventListener('visibilitychange', onVis);
        }
        return () => {
          interruptionListeners.delete(listener);
          if (typeof document !== 'undefined') {
            document.removeEventListener('visibilitychange', onVis);
          }
        };
      },
    },
    storage: {
      async beginInstall(packId, releaseSequence, _estimatedBytes, signal) {
        if (signal?.aborted) throw new TadabburBridgeError('cancelled', 'Install cancelled');
        installSeq += 1;
        const handle: StagedInstallHandle = {
          installId: `lawaih-inst-${installSeq}`,
          packId,
          releaseSequence,
        };
        stagedMap.set(handle.installId, new Map());
        return handle;
      },
      async stage(handle, objectKey, payload, signal) {
        if (signal?.aborted) {
          stagedMap.delete(handle.installId);
          throw new TadabburBridgeError('cancelled', 'Staging cancelled');
        }
        const bucket = stagedMap.get(handle.installId);
        if (!bucket) throw new TadabburBridgeError('stale_revision', 'Invalid install handle');
        bucket.set(objectKey, new Uint8Array(payload));
      },
      async verify(handle, expectedDigests) {
        const bucket = stagedMap.get(handle.installId);
        if (!bucket) return false;
        for (const [k, exp] of Object.entries(expectedDigests)) {
          const bytes = bucket.get(k);
          if (!bytes) return false;
          if ((await sha256Hex(bytes)) !== exp) return false;
        }
        return true;
      },
      async commit(handle, record) {
        const bucket = stagedMap.get(handle.installId);
        if (!bucket) throw new TadabburBridgeError('stale_revision', 'Install handle lost');
        for (const [k, bytes] of bucket.entries()) {
          await idbSet(`${OBJ_PREFIX}${k}`, Array.from(bytes));
        }
        const existing = ((await idbGet<InstalledPackRecord[]>(PACK_INDEX_KEY)) || []).filter(
          (r) => r.packId !== record.packId
        );
        existing.push(record);
        await idbSet(PACK_INDEX_KEY, existing);
        stagedMap.delete(handle.installId);
      },
      async abort(handle) {
        stagedMap.delete(handle.installId);
      },
      async getActiveRelease(env) {
        return (await idbGet(`${ACTIVE_REL_PREFIX}${env}`)) || null;
      },
      async setActiveRelease(env, info) {
        await idbSet(`${ACTIVE_REL_PREFIX}${env}`, info);
      },
      async listInstalled() {
        return (await idbGet<InstalledPackRecord[]>(PACK_INDEX_KEY)) || [];
      },
      async read(objectKey) {
        const arr = await idbGet<number[]>(`${OBJ_PREFIX}${objectKey}`);
        return arr ? new Uint8Array(arr) : null;
      },
      async removeLayer(packId) {
        const list = (await idbGet<InstalledPackRecord[]>(PACK_INDEX_KEY)) || [];
        const target = list.find((r) => r.packId === packId);
        await idbSet(
          PACK_INDEX_KEY,
          list.filter((r) => r.packId !== packId)
        );
        return { freedBytes: target?.bytesInstalled || 0 };
      },
      async quarantineRevision(revisionId, reason) {
        const list = (await idbGet<InstalledPackRecord[]>(PACK_INDEX_KEY)) || [];
        let n = 0;
        const next = list.map((r) => {
          if (r.revisionId === revisionId) {
            n += 1;
            return { ...r, quarantined: true, quarantineReason: reason };
          }
          return r;
        });
        await idbSet(PACK_INDEX_KEY, next);
        return n;
      },
      async getUsageBytes() {
        const list = (await idbGet<InstalledPackRecord[]>(PACK_INDEX_KEY)) || [];
        const usedBytes = list.reduce((acc, r) => acc + (r.bytesInstalled || 0), 0);
        let quotaBytes = 250 * 1024 * 1024;
        try {
          if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
            const est = await navigator.storage.estimate();
            if (est.quota) quotaBytes = est.quota;
          }
        } catch {
          // fallback quota
        }
        return { usedBytes, quotaBytes };
      },
      async readUserStore(scopeKey) {
        return (await idbGet<string>(`${USER_PREFIX}${scopeKey}`)) ?? null;
      },
      async writeUserStore(scopeKey, value) {
        await idbSet(`${USER_PREFIX}${scopeKey}`, value);
      },
      async clearUserStore(scopeKey) {
        await idbDel(`${USER_PREFIX}${scopeKey}`);
      },
    },
  };
}
