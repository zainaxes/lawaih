/**
 * Taffarus Tadabbur — Feature #3, Phase 3: Lazy Zero-Bloat Official Scholar Video Player (Cloudflare R2)
 *
 * Strictly mounts ZERO `<video>` tags on initial render.
 * Only mounts a single native `<video controls playsInline preload="metadata">` pointing to
 * `${R2_PUBLIC_BASE_URL}/${r2Key}` when explicitly tapped while online.
 * In Airplane Mode / offline (`navigator.onLine === false`), displays a disabled offline pill
 * and mounts zero `<video>` tags.
 */

import React, { useEffect, useState } from 'react';
import { Play, WifiOff, X } from 'lucide-react';
import type { ScannerLang } from '../../types/scanner.types';

export const DEFAULT_SCANNER_R2_BASE_URL =
  'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev';

const SAFE_R2_MEDIA_KEY_RE = /^videos\/[a-z0-9/_-]+\.(?:mp4|webm|jpg|jpeg|webp|png)$/i;

export function getScannerR2BaseUrl(override?: string): string {
  if (override && override.trim()) {
    return override.trim().replace(/\/+$/, '');
  }
  const viteBase = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env
    ?.VITE_R2_PUBLIC_BASE_URL;
  if (viteBase && viteBase.trim()) {
    return viteBase.trim().replace(/\/+$/, '');
  }
  if (typeof process !== 'undefined' && process.env?.R2_PUBLIC_BASE_URL) {
    return process.env.R2_PUBLIC_BASE_URL.trim().replace(/\/+$/, '');
  }
  return DEFAULT_SCANNER_R2_BASE_URL;
}

export function resolveScannerR2MediaUrl(
  r2Key: string | undefined,
  r2BaseUrl?: string
): string | null {
  if (!r2Key) return null;
  const trimmed = r2Key.trim().replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('..') || !SAFE_R2_MEDIA_KEY_RE.test(trimmed)) {
    return null;
  }
  return `${getScannerR2BaseUrl(r2BaseUrl)}/${trimmed}`;
}

export interface LazyOfficialVideoPlayerProps {
  r2Key: string;
  posterR2Key?: string;
  r2BaseUrl?: string;
  scholarName?: string;
  clipLabel?: string;
  lang?: ScannerLang;
  /** Controlled open state (used to enforce AT MOST 1 mounted `<video>` across a screen). */
  isOpen?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  /** Optional deterministic online override (defaults to live navigator.onLine). */
  isOnline?: boolean;
}

export const LazyOfficialVideoPlayer: React.FC<LazyOfficialVideoPlayerProps> = ({
  r2Key,
  posterR2Key,
  r2BaseUrl,
  scholarName = 'Darul Ifta Ahlesunnat',
  clipLabel,
  lang = 'en',
  isOpen,
  onToggle,
  isOnline: isOnlineProp,
}) => {
  const [internalOpen, setInternalOpen] = useState(false);
  const [detectedOnline, setDetectedOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine !== false
  );

  useEffect(() => {
    if (typeof isOnlineProp === 'boolean') return;
    if (typeof window === 'undefined') return;
    const onOnline = () => setDetectedOnline(true);
    const onOffline = () => setDetectedOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [isOnlineProp]);

  const online = typeof isOnlineProp === 'boolean' ? isOnlineProp : detectedOnline;
  const open = typeof isOpen === 'boolean' ? isOpen : internalOpen;
  const videoUrl = resolveScannerR2MediaUrl(r2Key, r2BaseUrl);
  const posterUrl = resolveScannerR2MediaUrl(posterR2Key, r2BaseUrl) ?? undefined;
  const isUrdu = lang === 'ur';

  if (!videoUrl) return null;

  const safeTestSlug = r2Key.replace(/[^a-zA-Z0-9_-]+/g, '_');

  const setOpen = (next: boolean) => {
    if (onToggle) {
      onToggle(next);
    } else {
      setInternalOpen(next);
    }
  };

  if (!online) {
    return (
      <div className="hs-video-wrap" data-testid="lazy-video-offline">
        <button
          type="button"
          className="hs-video-offline-pill"
          disabled
          aria-disabled="true"
        >
          <WifiOff size={14} aria-hidden="true" />
          <span dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
            {isUrdu
              ? 'آف لائن — ویڈیو کے لیے انٹرنیٹ درکار ہے'
              : 'Offline — Video requires internet'}
          </span>
        </button>
      </div>
    );
  }

  return (
    <div className="hs-video-wrap" data-testid="lazy-video-player">
      {!open ? (
        <button
          type="button"
          className="hs-video-trigger hs-tap-target"
          onClick={() => setOpen(true)}
          data-testid={`watch-video-${safeTestSlug}`}
        >
          <Play size={14} aria-hidden="true" />
          <span dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
            {isUrdu
              ? `مستند شرعی ویڈیو دیکھیں · ${clipLabel || scholarName}`
              : `Watch Official Ruling · ${clipLabel ? `${clipLabel} · ${scholarName}` : scholarName}`}
          </span>
        </button>
      ) : (
        <div className="hs-video-drawer" data-testid={`video-drawer-${safeTestSlug}`}>
          <div className="hs-video-drawer-bar">
            <span className="hs-video-scholar" dir="ltr">
              {clipLabel ? `${clipLabel} · ${scholarName}` : scholarName}
            </span>
            <button
              type="button"
              className="hs-video-close-btn hs-tap-target"
              onClick={() => setOpen(false)}
              aria-label="Close official video"
            >
              <X size={14} aria-hidden="true" />
              <span>{isUrdu ? 'بند کریں' : 'Close'}</span>
            </button>
          </div>
          <div className="hs-video-frame-16x9">
            <video
              src={videoUrl}
              poster={posterUrl}
              controls
              playsInline
              preload="metadata"
              aria-label={`Official Hanafi Ruling — ${scholarName}`}
              className="hs-video-native"
            />
          </div>
        </div>
      )}
    </div>
  );
};
