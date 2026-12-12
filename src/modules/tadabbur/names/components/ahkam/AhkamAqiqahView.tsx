/**
 * Taffarus Tadabbur — Feature #4: 4-Card Hanafi Ahkam & Aqiqah Hub (`AhkamAqiqahView.tsx`)
 *
 * Powers the 4 verified Ahl-us-Sunnah wal-Jama'ah (Hanafi) naming & newborn guidance cards:
 *  1. Hanafi Naming Sunnahs & Myths (Preferred names, debunking "bhari/heavy naam", astrology ban)
 *  2. Forbidden & Makruh Names (Abdul- prefix rule, negative meanings, stillborn, adopted lineage)
 *  3. Azan & Iqamah in Newborn's Ear (Step-by-step method + Mufti Hassan Attari R2 video)
 *  4. Aqiqah Sunnah Method & Distribution (Boy = 2, Girl = 1, 7th day + Maulana Ilyas Qadri & Mufti Akmal R2 videos)
 *
 * Strictly enforces single-active native Cloudflare R2 `<video>` playback across the entire tab,
 * 100% offline readability of all written rulings/citations, and `dir="rtl" lang="ur"` bidi isolation.
 */

import React, { useEffect, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { AHKAM_AQIQAH_GUIDE_REGISTRY } from '../../data/ahkamAqiqahRegistry';
import type {
  AhkamAqiqahGuideCard,
  AhkamR2VideoItem,
  NamesLang,
} from '../../types/names.types';
import {
  R2OfficialVideoDrawer,
  type NativeVideoAdapterProps,
} from './R2OfficialVideoDrawer';

export interface AhkamAqiqahViewProps {
  guides?: readonly AhkamAqiqahGuideCard[];
  lang: NamesLang;
  isOnline?: boolean;
  r2BaseUrl?: string;
  /** Optional controlled/initial active video ID (supports deep links & deterministic testing). */
  initialActiveVideoId?: string | null;
  activeVideoId?: string | null;
  onActiveVideoChange?: (videoId: string | null) => void;
  renderNativeVideo?: (props: NativeVideoAdapterProps) => React.ReactNode;
}

function getGuideVideos(guide: AhkamAqiqahGuideCard): readonly AhkamR2VideoItem[] {
  if (guide.videos && guide.videos.length > 0) {
    return guide.videos;
  }
  return [
    {
      id: `${guide.id}_primary_video`,
      title: guide.title,
      scholar: guide.scholarName,
      durationSec: 240,
      r2Key: guide.r2Key,
      posterR2Key: guide.posterR2Key,
    },
  ];
}

export const AhkamAqiqahView: React.FC<AhkamAqiqahViewProps> = ({
  guides = AHKAM_AQIQAH_GUIDE_REGISTRY,
  lang,
  isOnline,
  r2BaseUrl,
  initialActiveVideoId = null,
  activeVideoId: controlledActiveVideoId,
  onActiveVideoChange,
  renderNativeVideo,
}) => {
  const [internalActiveVideoId, setInternalActiveVideoId] = useState<string | null>(
    initialActiveVideoId
  );

  const effectiveOnline =
    typeof isOnline === 'boolean'
      ? isOnline
      : typeof navigator === 'undefined'
        ? true
        : navigator.onLine !== false;

  const activeVideoId =
    controlledActiveVideoId !== undefined ? controlledActiveVideoId : internalActiveVideoId;

  const handleSelectVideo = (nextId: string | null) => {
    if (controlledActiveVideoId === undefined) {
      setInternalActiveVideoId(nextId);
    }
    onActiveVideoChange?.(nextId);
  };

  // Automatically close any open R2 video drawer if connectivity drops offline
  useEffect(() => {
    if (!effectiveOnline && activeVideoId !== null) {
      handleSelectVideo(null);
    }
  }, [effectiveOnline]); // eslint-disable-line react-hooks/exhaustive-deps

  const isUrdu = lang === 'ur';
  const sortedGuides = [...guides].sort((a, b) => a.orderIndex - b.orderIndex);

  return (
    <div
      className="nm-ahkam-view"
      data-testid="ahkam-aqiqah-view"
      data-lang={lang}
      data-online={effectiveOnline ? 'true' : 'false'}
    >
      <div className="nm-ahkam-list">
        {sortedGuides.map((guide, index) => {
          const cardVideos = getGuideVideos(guide);
          const numberLabel = String(index + 1).padStart(2, '0');

          return (
            <article
              key={guide.id}
              className="nm-ahkam-card"
              data-testid={`ahkam-card-${guide.id}`}
            >
              <header className="nm-ahkam-card-head">
                <span className="nm-tier-index" aria-hidden="true">
                  {numberLabel}
                </span>
                <div className="nm-ahkam-card-titles">
                  <h2
                    className="nm-ahkam-title"
                    dir={isUrdu ? 'rtl' : 'ltr'}
                    lang={lang}
                  >
                    {isUrdu ? guide.title.ur : guide.title.en}
                  </h2>
                  <p
                    className="nm-ahkam-subtitle"
                    dir={isUrdu ? 'rtl' : 'ltr'}
                    lang={lang}
                  >
                    {isUrdu ? guide.subtitle.ur : guide.subtitle.en}
                  </p>
                </div>
              </header>

              <p
                className="nm-ahkam-summary"
                dir={isUrdu ? 'rtl' : 'ltr'}
                lang={lang}
              >
                {isUrdu ? guide.summary.ur : guide.summary.en}
              </p>

              <ul
                className="nm-ahkam-bullets"
                dir={isUrdu ? 'rtl' : 'ltr'}
                lang={lang}
              >
                {guide.bullets.map((bullet, idx) => (
                  <li key={`${guide.id}_b_${idx}`} className="nm-ahkam-bullet-item">
                    {isUrdu ? bullet.ur : bullet.en}
                  </li>
                ))}
              </ul>

              <div className="nm-ahkam-citation-row" dir="ltr">
                <a
                  href={guide.citationUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="nm-ahkam-citation-link"
                  data-testid={`ahkam-citation-${guide.id}`}
                >
                  <span>{guide.citationLabel}</span>
                  <ExternalLink size={12} aria-hidden="true" />
                </a>
              </div>

              <R2OfficialVideoDrawer
                videos={cardVideos}
                activeVideoId={activeVideoId}
                onSelectVideo={handleSelectVideo}
                lang={lang}
                isOnline={effectiveOnline}
                r2BaseUrl={r2BaseUrl}
                renderNativeVideo={renderNativeVideo}
              />
            </article>
          );
        })}
      </div>
    </div>
  );
};
