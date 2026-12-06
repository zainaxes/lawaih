import { App as CapApp } from '@capacitor/app';
import { CapacitorUpdater } from '@capgo/capacitor-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import { check as checkTauriUpdate } from '@tauri-apps/plugin-updater';
import { isCapacitorNative, isTauriDesktop } from './detect';

const MOBILE_OTA_MANIFEST_URL = 'https://lawaih.zainaxes.com/ota/manifest.json';

interface SelfHostedOtaManifest {
  version: string;
  minNativeVersion?: string;
  url: string;
  sha256?: string;
}

export interface PendingUpdateState {
  ready: boolean;
  version?: string;
  applyNow: () => Promise<void>;
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0);
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return 1;
    if ((pa[i] || 0) < (pb[i] || 0)) return -1;
  }
  return 0;
}

export async function initPlatformUpdater(
  onUpdateReady?: (state: PendingUpdateState) => void
): Promise<() => void> {
  if (isCapacitorNative()) {
    try {
      await CapacitorUpdater.notifyAppReady();
    } catch {
      // Ignore if running outside updater native bridge
    }

    const checkMobileOta = async () => {
      try {
        const res = await fetch(`${MOBILE_OTA_MANIFEST_URL}?t=${Date.now()}`, { cache: 'no-store' });
        if (!res.ok) return;
        const manifest = (await res.json()) as SelfHostedOtaManifest;
        if (!manifest?.version || !manifest?.url) return;

        const current = await CapacitorUpdater.current();
        const currentVer = current?.bundle?.version || '0.0.0';
        const appInfo = await CapApp.getInfo().catch(() => ({ version: '1.0.0' }));
        if (
          manifest.minNativeVersion &&
          compareSemver(appInfo.version || '1.0.0', manifest.minNativeVersion) < 0
        ) {
          return;
        }
        if (manifest.version === currentVer) return;

        const bundle = await CapacitorUpdater.download({
          url: manifest.url,
          version: manifest.version,
          ...(manifest.sha256 ? { checksum: manifest.sha256 } : {}),
        });

        await CapacitorUpdater.set(bundle);
        onUpdateReady?.({
          ready: true,
          version: manifest.version,
          applyNow: async () => {
            await CapacitorUpdater.reload();
          },
        });
      } catch {
        // Silent offline fallback
      }
    };

    void checkMobileOta();
    const resumeSub = CapApp.addListener('appStateChange', ({ isActive }) => {
      if (isActive) void checkMobileOta();
    });
    return () => {
      resumeSub.then((s) => s.remove()).catch(() => {});
    };
  }

  if (isTauriDesktop()) {
    const checkDesktop = async () => {
      try {
        const update = await checkTauriUpdate();
        if (update?.available) {
          await update.downloadAndInstall();
          onUpdateReady?.({
            ready: true,
            version: update.version,
            applyNow: async () => {
              await relaunch();
            },
          });
        }
      } catch {
        // Silent fallback when offline or unsigned
      }
    };
    void checkDesktop();
  }

  return () => {};
}
