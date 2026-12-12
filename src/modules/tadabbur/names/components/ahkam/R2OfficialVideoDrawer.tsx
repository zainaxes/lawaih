/**
 * Taffarus Tadabbur — Feature #4: Lazy Native Cloudflare R2 Video Drawer (`R2OfficialVideoDrawer.tsx`)
 *
 * Media invariants:
 *  - 100% self-hosted Cloudflare R2 fast-start MP4 playback (`${R2_PUBLIC_BASE_URL}/videos/baby-names/*.mp4`)
 *  - ZERO YouTube URLs, ZERO iframes, ZERO external player scripts
 *  - Lazy single-player mounting: zero `<video>` tags mounted on initial tab open; parent controls
 *    `activeVideoId` so opening a second video automatically pauses and unmounts the first
 *  - Clean Expo Native (`expo-video`) adapter boundary via optional `renderNativeVideo` prop
 *  - Offline graceful fallback: displays disabled `Offline — Video requires internet` pill and
 *    mounts zero `<video>` tags when `isOnline === false`
 */

import React, { useEffect, useRef } from 'react';
import { Play, WifiOff, X } from 'lucide-react';
import { resolveBabyNamesR2VideoUrl } from '../../data/ahkamAqiqahRegistry';
import type { AhkamR2VideoItem, NamesLang } from '../../types/names.types';

export interface NativeVideoAdapterProps {
  src: string;
  poster?: string;
  title: string;
}

export interface R2OfficialVideoDrawerProps {
  videos: readonly AhkamR2VideoItem[];
  activeVideoId: string | null;
  onSelectVideo: (videoId: string | null) => void;
  lang: NamesLang;
  isOnline?: boolean;
  r2BaseUrl?: string;
  /** Optional Expo Native (`expo-video`) adapter slot; defaults to native HTML5 `<video>`. */
  renderNativeVideo?: (props: NativeVideoAdapterProps) => React.ReactNode;
}

export function formatVideoDurationMmSs(durationSec: number): string {
  const safeSec = Math.max(0, Math.floor(durationSec));
  const mins = Math.floor(safeSec / 60);
  const secs = safeSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

/**
 * Pure single-active video transition: clicking an already active video closes it;
 * clicking any other video atomically replaces the active ID (unmounting the previous `<video>`).
 */
export function reduceActiveR2VideoId(
  currentId: string | null,
  requestedId: string | null
): string | null {
  if (!requestedId) return null;
  return currentId === requestedId ? null : requestedId;
}

const NativeR2VideoPlayer: React.FC<{
  video: AhkamR2VideoItem;
  src: string;
  poster?: string;
  lang: NamesLang;
  onClose: () => void;
  renderNativeVideo?: (props: NativeVideoAdapterProps) => React.ReactNode;
}> = ({ video, src, poster, lang, onClose, renderNativeVideo }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const isUrdu = lang === 'ur';
  const titleText = isUrdu ? video.title.ur : video.title.en;

  // Pause cleanly when unmounting or swapping to another video
  useEffect(() => {
    return () => {
      const node = videoRef.current;
      if (node && typeof node.pause === 'function') {
        try {
          node.pause();
        } catch {
          // Ignore pause errors in headless/non-media runtimes
        }
      }
    };
  }, [src]);

  return (
    <div
      className="nm-r2-drawer-panel"
      data-testid={`r2-video-panel-${video.id}`}
      data-video-id={video.id}
    >
      <div className="nm-r2-drawer-header">
        <div className="nm-r2-drawer-meta">
          <span
            className="nm-r2-drawer-title"
            dir={isUrdu ? 'rtl' : 'ltr'}
            lang={lang}
          >
            {titleText}
          </span>
          <span className="nm-r2-drawer-scholar" dir="ltr">
            {video.scholar} · {formatVideoDurationMmSs(video.durationSec)}
          </span>
        </div>

        <button
          type="button"
          className="nm-r2-close-btn"
          onClick={onClose}
          aria-label={`Close video ${video.title.en}`}
          data-testid={`r2-video-close-${video.id}`}
        >
          <X size={15} aria-hidden="true" />
          <span>Close</span>
        </button>
      </div>

      <div className="nm-r2-video-frame">
        {renderNativeVideo ? (
          renderNativeVideo({ src, poster, title: titleText })
        ) : (
          <video
            ref={videoRef}
            src={src}
            poster={poster}
            controls
            playsInline
            preload="metadata"
            className="nm-r2-video"
            aria-label={`${video.title.en} by ${video.scholar}`}
            data-testid={`r2-video-element-${video.id}`}
          />
        )}
      </div>
    </div>
  );
};

export const R2OfficialVideoDrawer: React.FC<R2OfficialVideoDrawerProps> = ({
  videos,
  activeVideoId,
  onSelectVideo,
  lang,
  isOnline,
  r2BaseUrl,
  renderNativeVideo,
}) => {
  const effectiveOnline =
    typeof isOnline === 'boolean'
      ? isOnline
      : typeof navigator === 'undefined'
        ? true
        : navigator.onLine !== false;

  if (!videos || videos.length === 0) return null;

  const activeVideo = effectiveOnline
    ? videos.find((item) => item.id === activeVideoId) ?? null
    : null;
  const activeVideoSrc = activeVideo
    ? resolveBabyNamesR2VideoUrl(activeVideo.r2Key, r2BaseUrl)
    : null;
  const activePosterSrc = activeVideo?.posterR2Key
    ? resolveBabyNamesR2VideoUrl(activeVideo.posterR2Key, r2BaseUrl) ?? undefined
    : undefined;

  return (
    <div className="nm-r2-drawer" data-testid="r2-official-video-drawer">
      <div className="nm-r2-pills-row">
        {videos.map((video) => {
          const isOpen = effectiveOnline && activeVideoId === video.id;
          const duration = formatVideoDurationMmSs(video.durationSec);

          if (!effectiveOnline) {
            return (
              <button
                key={video.id}
                type="button"
                disabled
                className="nm-r2-pill is-offline"
                aria-disabled="true"
                data-testid={`r2-video-pill-${video.id}`}
                data-offline="true"
              >
                <WifiOff size={14} aria-hidden="true" />
                <span>Offline — Video requires internet</span>
              </button>
            );
          }

          return (
            <button
              key={video.id}
              type="button"
              className={`nm-r2-pill ${isOpen ? 'is-active' : ''}`}
              aria-expanded={isOpen}
              onClick={() => onSelectVideo(reduceActiveR2VideoId(activeVideoId, video.id))}
              data-testid={`r2-video-pill-${video.id}`}
            >
              <Play size={13} aria-hidden="true" />
              <span>
                Watch · {video.scholar} ({duration})
              </span>
            </button>
          );
        })}
      </div>

      {activeVideo && activeVideoSrc && (
        <NativeR2VideoPlayer
          key={activeVideo.id}
          video={activeVideo}
          src={activeVideoSrc}
          poster={activePosterSrc}
          lang={lang}
          onClose={() => onSelectVideo(null)}
          renderNativeVideo={renderNativeVideo}
        />
      )}
    </div>
  );
};
