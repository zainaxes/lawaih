/**
 * Lawaih Tadabbur — Feature #3, Phase 3: Lazy Zero-Bloat Official Scholar Video Player
 *
 * Strictly mounts ZERO YouTube iframes on initial render.
 * Only mounts a single `youtube-nocookie.com` iframe when explicitly tapped while online.
 * In Airplane Mode / offline (`navigator.onLine === false`), displays a disabled offline pill
 * and mounts zero iframes.
 */

import React, { useEffect, useState } from 'react';
import { Play, WifiOff, X } from 'lucide-react';
import type { ScannerLang } from '../../types/scanner.types';

const SAFE_YOUTUBE_ID_RE = /^[a-zA-Z0-9_-]{6,20}$/;

export function buildNoCookieEmbedUrl(videoId: string): string | null {
  const trimmed = (videoId || '').trim();
  if (!SAFE_YOUTUBE_ID_RE.test(trimmed)) return null;
  return `https://www.youtube-nocookie.com/embed/${trimmed}?rel=0&modestbranding=1&playsinline=1`;
}

export interface LazyOfficialVideoPlayerProps {
  videoId: string;
  scholarName?: string;
  clipLabel?: string;
  lang?: ScannerLang;
  /** Controlled open state (used to enforce AT MOST 1 mounted iframe across a screen). */
  isOpen?: boolean;
  onToggle?: (nextOpen: boolean) => void;
  /** Optional deterministic online override (defaults to live navigator.onLine). */
  isOnline?: boolean;
}

export const LazyOfficialVideoPlayer: React.FC<LazyOfficialVideoPlayerProps> = ({
  videoId,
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
  const embedUrl = buildNoCookieEmbedUrl(videoId);
  const isUrdu = lang === 'ur';

  if (!embedUrl) return null;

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
          data-testid={`watch-video-${videoId}`}
        >
          <Play size={14} aria-hidden="true" />
          <span dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
            {isUrdu
              ? `مستند شرعی ویڈیو دیکھیں · ${clipLabel || scholarName}`
              : `Watch Official Ruling · ${clipLabel ? `${clipLabel} · ${scholarName}` : scholarName}`}
          </span>
        </button>
      ) : (
        <div className="hs-video-drawer" data-testid={`video-drawer-${videoId}`}>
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
            <iframe
              src={embedUrl}
              title={`Official Hanafi Ruling — ${scholarName}`}
              loading="lazy"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
              className="hs-video-iframe"
            />
          </div>
        </div>
      )}
    </div>
  );
};
