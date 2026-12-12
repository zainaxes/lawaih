/**
 * Taffarus Tadabbur — Feature #4: Name Detail Bottom Sheet (`NameDetailSheet.tsx`)
 *
 * Slide-up sheet displaying:
 *  - Script Header: Large Arabic (`dir="rtl" lang="ar"`), Urdu (`dir="rtl" lang="ur"`),
 *    English, and Phonetics with strict `unicode-bidi: isolate`
 *  - Compact Metadata Row: Gender, Historical Tier, Role (if not 'none'), Regional Origin,
 *    Quranic indicator, and clickable `Darul Ifta Verified` citation link when `sourceCitation.url` exists
 *  - Meaning Block: Both English and Urdu meanings clearly separated
 *  - Historical Context Block: concise note + `sourceCitation.bookOrAuthority`
 *  - Footer Actions: `Add to Shortlist` / `Shortlisted` toggle + `Share Name` (Web Share / clipboard)
 */

import React, { useEffect, useState } from 'react';
import { Bookmark, Check, ExternalLink, Share2, X } from 'lucide-react';
import {
  buildShareNameText,
  resolveNameCitation,
  shareOrCopyText,
} from '../../state/useNamesStore';
import type {
  NameEntry,
  NameHistoricalTier,
  NameOrigin,
  NameRoleTag,
} from '../../types/names.types';

export interface NameDetailSheetProps {
  entry: NameEntry | null;
  isShortlisted: boolean;
  onClose: () => void;
  onToggleShortlist: (entry: NameEntry) => void;
  /** Optional share handler override for deterministic testing or native share bridges. */
  onShareName?: (entry: NameEntry, formattedText: string) => void | Promise<void>;
}

const TIER_FULL_LABELS: Record<NameHistoricalTier, string> = {
  anbiya: 'Anbiya',
  righteous_pre_islam: 'Righteous Before Prophet ﷺ',
  ashab: 'Ashab',
  awliya: 'Awliya Allah',
  general_dictionary: 'Islamic Dictionary',
};

const ROLE_FULL_LABELS: Record<NameRoleTag, string> = {
  scholar_muhaddith: 'Scholars & Muhaddithin',
  commander_leader: 'Commanders & Leaders',
  pious_trader: 'Pious Traders',
  none: '',
};

const ORIGIN_FULL_LABELS: Record<NameOrigin, string> = {
  arabic: 'Arabic',
  turkish: 'Turkish',
  persian_urdu: 'Persian / Urdu',
  kurdish_central_asian: 'Central Asian',
  malay_bosnian_other: 'Global Sunni',
};

function isSafeHttpsUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

export const NameDetailSheet: React.FC<NameDetailSheetProps> = ({
  entry,
  isShortlisted,
  onClose,
  onToggleShortlist,
  onShareName,
}) => {
  const [shareFeedback, setShareFeedback] = useState<'idle' | 'shared' | 'copied'>('idle');

  useEffect(() => {
    setShareFeedback('idle');
  }, [entry?.id]);

  useEffect(() => {
    if (!entry || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [entry, onClose]);

  if (!entry) return null;

  const citation = resolveNameCitation(entry);
  const safeCitationUrl = isSafeHttpsUrl(citation.url) ? citation.url : undefined;
  const roleLabel = ROLE_FULL_LABELS[entry.roleTag];

  const handleShare = async () => {
    const formatted = buildShareNameText(entry);
    if (onShareName) {
      await onShareName(entry, formatted);
      setShareFeedback('shared');
      return;
    }
    const result = await shareOrCopyText(entry.english, formatted);
    setShareFeedback(result === 'shared' ? 'shared' : 'copied');
  };

  return (
    <div
      className="nm-sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="name-detail-backdrop"
    >
      <div
        className="nm-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nm-detail-title"
        data-testid="name-detail-sheet"
        data-entry-id={entry.id}
      >
        <div className="nm-sheet-handle" aria-hidden="true" />

        <div className="nm-sheet-topbar">
          <span className="nm-sheet-eyebrow">Name Profile</span>
          <button
            type="button"
            className="nm-icon-close-btn"
            onClick={onClose}
            aria-label="Close name details"
            data-testid="name-detail-close"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        <div className="nm-sheet-scroll">
          {/* Script Header */}
          <header className="nm-detail-header">
            <div className="nm-detail-scripts">
              <div
                className="nm-detail-arabic"
                dir="rtl"
                lang="ar"
                data-testid="detail-arabic"
              >
                {entry.arabic}
              </div>
              <div
                className="nm-detail-urdu"
                dir="rtl"
                lang="ur"
                data-testid="detail-urdu"
              >
                {entry.urdu}
              </div>
            </div>

            <h2
              id="nm-detail-title"
              className="nm-detail-english"
              dir="ltr"
              data-testid="detail-english"
            >
              {entry.english}
            </h2>
            <p
              className="nm-detail-phonetic"
              dir="ltr"
              data-testid="detail-phonetic"
            >
              {entry.phonetic}
            </p>
          </header>

          {/* Compact Metadata Row */}
          <div className="nm-detail-meta-row" dir="ltr" data-testid="detail-meta-row">
            <span>{entry.gender === 'boy' ? 'Boy' : 'Girl'}</span>
            <span className="nm-meta-sep" aria-hidden="true">
              ·
            </span>
            <span>{TIER_FULL_LABELS[entry.tier]}</span>
            {roleLabel && (
              <>
                <span className="nm-meta-sep" aria-hidden="true">
                  ·
                </span>
                <span>{roleLabel}</span>
              </>
            )}
            <span className="nm-meta-sep" aria-hidden="true">
              ·
            </span>
            <span>{ORIGIN_FULL_LABELS[entry.origin]}</span>

            {entry.isQuranic && (
              <>
                <span className="nm-meta-sep" aria-hidden="true">
                  ·
                </span>
                <span className="nm-detail-quranic" data-testid="detail-quranic">
                  Quranic{entry.quranReference ? ` (${entry.quranReference})` : ''}
                </span>
              </>
            )}

            {entry.darulIftaVerified && (
              <>
                <span className="nm-meta-sep" aria-hidden="true">
                  ·
                </span>
                {safeCitationUrl ? (
                  <a
                    href={safeCitationUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="nm-detail-verified-link"
                    data-testid="detail-verified-link"
                  >
                    <Check size={13} aria-hidden="true" />
                    <span>Darul Ifta Verified</span>
                    <ExternalLink size={11} aria-hidden="true" />
                  </a>
                ) : (
                  <span className="nm-meta-verified" data-testid="detail-verified-label">
                    <Check size={13} aria-hidden="true" />
                    <span>Darul Ifta Verified</span>
                  </span>
                )}
              </>
            )}
          </div>

          {/* Meaning Block: English + Urdu cleanly separated */}
          <section className="nm-detail-block" aria-labelledby="nm-detail-meaning-heading">
            <h3 id="nm-detail-meaning-heading" className="nm-detail-label">
              Meaning
            </h3>
            <p
              className="nm-detail-meaning-en"
              dir="ltr"
              lang="en"
              data-testid="detail-meaning-en"
            >
              {entry.meaning.en}
            </p>
            <p
              className="nm-detail-meaning-ur"
              dir="rtl"
              lang="ur"
              data-testid="detail-meaning-ur"
            >
              {entry.meaning.ur}
            </p>
          </section>

          {/* Historical Context Block */}
          {entry.historicalNote && (entry.historicalNote.en || entry.historicalNote.ur) && (
            <section
              className="nm-detail-block"
              aria-labelledby="nm-detail-history-heading"
              data-testid="detail-historical-block"
            >
              <h3 id="nm-detail-history-heading" className="nm-detail-label">
                Historical Context
              </h3>
              {entry.historicalNote.en && (
                <p className="nm-detail-history-en" dir="ltr" lang="en">
                  {entry.historicalNote.en}
                </p>
              )}
              {entry.historicalNote.ur && (
                <p className="nm-detail-history-ur" dir="rtl" lang="ur">
                  {entry.historicalNote.ur}
                </p>
              )}
              <p className="nm-detail-citation" dir="ltr" data-testid="detail-citation-authority">
                {citation.bookOrAuthority}
              </p>
            </section>
          )}
        </div>

        {/* Fixed Footer Actions */}
        <footer className="nm-sheet-footer">
          <button
            type="button"
            className={`nm-action-btn ${isShortlisted ? 'is-saved' : ''}`}
            aria-pressed={isShortlisted}
            onClick={() => onToggleShortlist(entry)}
            data-testid="detail-shortlist-btn"
          >
            <Bookmark
              size={16}
              fill={isShortlisted ? 'currentColor' : 'none'}
              aria-hidden="true"
            />
            <span>{isShortlisted ? 'Shortlisted' : 'Add to Shortlist'}</span>
          </button>

          <button
            type="button"
            className="nm-action-btn nm-action-secondary"
            onClick={() => void handleShare()}
            data-testid="detail-share-btn"
          >
            <Share2 size={16} aria-hidden="true" />
            <span>
              {shareFeedback === 'copied'
                ? 'Copied'
                : shareFeedback === 'shared'
                  ? 'Shared'
                  : 'Share Name'}
            </span>
          </button>
        </footer>
      </div>
    </div>
  );
};
