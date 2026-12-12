/**
 * Taffarus Tadabbur — Feature #3, Phase 3: 5-Card Hanafi Food & Product Reference Hub
 *
 * Powered directly by `FIQH_HALAL_GUIDE_REGISTRY`.
 * Zero YouTube iframes mounted on initial render; enforces AT MOST 1 mounted iframe
 * across all 5 cards and multi-clip switchers at any time.
 */

import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronUp, ExternalLink } from 'lucide-react';
import { FIQH_HALAL_GUIDE_REGISTRY } from '../../data/fiqhHalalGuideRegistry';
import type { FiqhHalalGuideCard, ScannerLang } from '../../types/scanner.types';
import { LazyOfficialVideoPlayer } from './LazyOfficialVideoPlayer';

export interface FiqhHalalGuideViewProps {
  guides?: readonly FiqhHalalGuideCard[];
  lang: ScannerLang;
  isOnline?: boolean;
}

function isSafeHttpsUrl(url?: string): boolean {
  return Boolean(url && /^https:\/\//i.test(url.trim()));
}

export const FiqhHalalGuideView: React.FC<FiqhHalalGuideViewProps> = ({
  guides = FIQH_HALAL_GUIDE_REGISTRY,
  lang,
  isOnline,
}) => {
  // Single active video key guarantees AT MOST 1 YouTube iframe across the entire view
  const [activeVideoKey, setActiveVideoKey] = useState<string | null>(null);
  // Selected clip index per multi-clip card (e.g. Alcohol: Perfumes | Medicines | Sanitizers)
  const [selectedClipByCard, setSelectedClipByCard] = useState<Record<string, string>>({});
  // Collapsible checklist toggle for long lists (e.g. 22 Forbidden Parts)
  const [expandedChecklistCards, setExpandedChecklistCards] = useState<Record<string, boolean>>({});

  const isUrdu = lang === 'ur';

  const orderedGuides = useMemo(
    () => [...guides].sort((a, b) => a.orderIndex - b.orderIndex),
    [guides]
  );

  return (
    <section
      className="hs-directory"
      aria-label="Hanafi Fiqh Halal Guide"
      data-testid="fiqh-halal-guide-view"
    >
      <div className="hs-guide-list">
        {orderedGuides.map((card) => {
          const isLongChecklist = card.bullets.length > 8;
          const isChecklistExpanded = Boolean(expandedChecklistCards[card.id]);
          const visibleBullets =
            isLongChecklist && !isChecklistExpanded
              ? card.bullets.slice(0, 6)
              : card.bullets;

          const hasClips = Array.isArray(card.videoClips) && card.videoClips.length > 0;
          const activeClip = hasClips
            ? card.videoClips!.find((c) => c.id === selectedClipByCard[card.id]) ||
              card.videoClips![0]
            : null;

          const videoKey = activeClip
            ? `${card.id}:${activeClip.id}`
            : card.r2Key
              ? `${card.id}:main`
              : null;

          return (
            <article
              key={card.id}
              className="hs-guide-card"
              data-testid={`fiqh-guide-card-${card.id}`}
            >
              <div className="hs-guide-head">
                <span className="hs-guide-index" dir="ltr">
                  0{card.orderIndex}
                </span>
                <div className="hs-guide-titles">
                  <h3
                    className="hs-guide-title"
                    dir={isUrdu ? 'rtl' : 'ltr'}
                    lang={lang}
                  >
                    {card.title[lang]}
                  </h3>
                  <p
                    className="hs-guide-subtitle"
                    dir={isUrdu ? 'rtl' : 'ltr'}
                    lang={lang}
                  >
                    {card.subtitle[lang]}
                  </p>
                </div>
              </div>

              <p
                className="hs-guide-summary"
                dir={isUrdu ? 'rtl' : 'ltr'}
                lang={lang}
              >
                {card.summary[lang]}
              </p>

              <ul
                className={`hs-guide-bullets ${isLongChecklist ? 'is-grid-checklist' : ''}`}
                dir={isUrdu ? 'rtl' : 'ltr'}
                lang={lang}
              >
                {visibleBullets.map((bullet, idx) => (
                  <li key={`${card.id}-b-${idx}`} className="hs-guide-bullet-item">
                    {bullet[lang]}
                  </li>
                ))}
              </ul>

              {isLongChecklist && (
                <button
                  type="button"
                  className="hs-checklist-toggle hs-tap-target"
                  aria-expanded={isChecklistExpanded}
                  onClick={() =>
                    setExpandedChecklistCards((prev) => ({
                      ...prev,
                      [card.id]: !prev[card.id],
                    }))
                  }
                  data-testid={`toggle-checklist-${card.id}`}
                >
                  {isChecklistExpanded ? (
                    <>
                      <ChevronUp size={15} aria-hidden="true" />
                      <span dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
                        {isUrdu ? 'فہرست مختصر کریں' : 'Show Fewer Parts'}
                      </span>
                    </>
                  ) : (
                    <>
                      <ChevronDown size={15} aria-hidden="true" />
                      <span dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
                        {isUrdu
                          ? `تمام ${card.bullets.length} حرام اجزاء دیکھیں`
                          : `Show All ${card.bullets.length} Forbidden Parts`}
                      </span>
                    </>
                  )}
                </button>
              )}

              <div className="hs-citation-row">
                <span className="hs-citation-text" dir="ltr">
                  {card.sourceCitation}
                </span>
                {isSafeHttpsUrl(card.sourceUrl) && (
                  <a
                    href={card.sourceUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="hs-link-inline"
                    dir="ltr"
                  >
                    <span>Source</span>
                    <ExternalLink size={12} aria-hidden="true" />
                  </a>
                )}
              </div>

              {/* Multi-clip switcher pills (e.g. Alcohol: Perfumes | Medicines | Sanitizers) */}
              {hasClips && activeClip && videoKey && (
                <div className="hs-clip-block">
                  <div
                    className="hs-clip-pills"
                    role="group"
                    aria-label="Select Topic Video"
                  >
                    {card.videoClips!.map((clip) => {
                      const isSelected = clip.id === activeClip.id;
                      return (
                        <button
                          key={clip.id}
                          type="button"
                          className={`hs-clip-pill ${isSelected ? 'is-active' : ''}`}
                          aria-pressed={isSelected}
                          onClick={() => {
                            setSelectedClipByCard((prev) => ({
                              ...prev,
                              [card.id]: clip.id,
                            }));
                            // If a video in this card is already open, swap smoothly to the new clip
                            if (activeVideoKey?.startsWith(`${card.id}:`)) {
                              setActiveVideoKey(`${card.id}:${clip.id}`);
                            }
                          }}
                          data-testid={`clip-pill-${clip.id}`}
                        >
                          <span dir={isUrdu ? 'rtl' : 'ltr'} lang={lang}>
                            {clip.label[lang]}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  <LazyOfficialVideoPlayer
                    r2Key={activeClip.r2Key}
                    posterR2Key={activeClip.posterR2Key}
                    scholarName={activeClip.scholarName}
                    clipLabel={activeClip.label[lang]}
                    lang={lang}
                    isOnline={isOnline}
                    isOpen={activeVideoKey === videoKey}
                    onToggle={(next) =>
                      setActiveVideoKey(next ? videoKey : null)
                    }
                  />
                </div>
              )}

              {/* Single official scholar video drawer */}
              {!hasClips && card.r2Key && videoKey && (
                <LazyOfficialVideoPlayer
                  r2Key={card.r2Key}
                  posterR2Key={card.posterR2Key}
                  scholarName={card.scholarName || 'Darul Ifta Ahlesunnat'}
                  lang={lang}
                  isOnline={isOnline}
                  isOpen={activeVideoKey === videoKey}
                  onToggle={(next) => setActiveVideoKey(next ? videoKey : null)}
                />
              )}
            </article>
          );
        })}
      </div>
    </section>
  );
};
