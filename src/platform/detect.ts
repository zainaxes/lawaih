import { Capacitor } from '@capacitor/core';

export type LawaihPlatform =
  | 'web'
  | 'android'
  | 'ios'
  | 'ipados'
  | 'windows'
  | 'macos'
  | 'linux';

export function isCapacitorNative(): boolean {
  try {
    return typeof window !== 'undefined' && Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

export function isTauriDesktop(): boolean {
  return (
    typeof window !== 'undefined' &&
    Boolean((window as any).__TAURI_INTERNALS__ || (window as any).__TAURI__)
  );
}

export function getPlatform(): LawaihPlatform {
  if (typeof window === 'undefined') return 'web';

  if (isCapacitorNative()) {
    const capPlatform = Capacitor.getPlatform();
    if (capPlatform === 'android') return 'android';
    if (capPlatform === 'ios') {
      const ua = navigator.userAgent || '';
      const minSide = Math.min(window.screen?.width || 0, window.screen?.height || 0);
      const isTablet =
        /iPad/i.test(ua) ||
        (navigator.maxTouchPoints > 1 && minSide >= 768);
      return isTablet ? 'ipados' : 'ios';
    }
  }

  if (isTauriDesktop()) {
    const navPlatform = `${navigator.platform || ''} ${navigator.userAgent || ''}`.toLowerCase();
    if (navPlatform.includes('win')) return 'windows';
    if (navPlatform.includes('mac') || navPlatform.includes('darwin')) return 'macos';
    return 'linux';
  }

  return 'web';
}

export function isNativeMobile(): boolean {
  const p = getPlatform();
  return p === 'android' || p === 'ios' || p === 'ipados';
}

export function isDesktop(): boolean {
  const p = getPlatform();
  return p === 'windows' || p === 'macos' || p === 'linux';
}

export function isWeb(): boolean {
  return getPlatform() === 'web';
}

export const LIVE_API_ORIGIN = 'https://lawaih.zainaxes.com';

export function getApiOrigin(): string {
  if (typeof window === 'undefined') return LIVE_API_ORIGIN;
  if (isCapacitorNative() || isTauriDesktop()) return LIVE_API_ORIGIN;
  if (
    typeof window.location !== 'undefined' &&
    /^(capacitor|tauri|file):/i.test(window.location.protocol)
  ) {
    return LIVE_API_ORIGIN;
  }
  return '';
}

