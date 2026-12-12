/**
 * Taffarus Tadabbur — Feature #4: Scannable Name Row Card (`NameRowCard.tsx`)
 *
 * Ergonomic invariants:
 *  - Row height >= 56px (`min-height: 68px`)
 *  - Shortlist tap zone >= 44x44px (`min-width: 44px; min-height: 44px`)
 *  - Clean unboxed typographic metadata (`·` separators, zero candy pills, zero pink/blue clichés)
 *  - Strict RTL/LTR bidi isolation (`dir="rtl" lang="ar"` / `dir="rtl" lang="ur"` + `unicode-bidi: isolate`)
 */

import React from 'react';
import { Bookmark, Check } from 'lucide-react';
import type {
  NameEntry,
  NameHistoricalTier,
  NameOrigin,
  NameRoleTag,
  NamesLang,
} from '../../types/names.types';

export interface NameRowCardProps {
  entry: NameEntry;
  lang: NamesLang;
  isShortlisted: boolean;
  onSelect: (entry: NameEntry) => void;
  onToggleShortlist: (entry: NameEntry) => void;
}

const TIER_SHORT_LABELS: Record<NameHistoricalTier, string> = {
  anbiya: 'Anbiya',
  righteous_pre_islam: 'Righteous Pre-Islam',
  ashab: 'Ashab',
  awliya: 'Awliya',
  general_dictionary: 'Dictionary',
};

const ROLE_SHORT_LABELS: Record<NameRoleTag, string> = {
  scholar_muhaddith: 'Scholar',
  commander_leader: 'Commander',
  pious_trader: 'Trader',
  none: '',
};

const ORIGIN_SHORT_LABELS: Record<NameOrigin, string> = {
  arabic: 'Arabic',
  turkish: 'Turkish',
  persian_urdu: 'Persian / Urdu',
  kurdish_central_asian: 'Central Asian',
  malay_bosnian_other: 'Global',
};

export const NameRowCard: React.FC<NameRowCardProps> = ({
  entry,
  lang,
  isShortlisted,
  onSelect,
  onToggleShortlist,
}) => {
  const isUrdu = lang === 'ur';
  const roleLabel = ROLE_SHORT_LABELS[entry.roleTag];
  const primaryTaxon =
    roleLabel ||
    (entry.tier !== 'general_dictionary'
      ? TIER_SHORT_LABELS[entry.tier]
      : ORIGIN_SHORT_LABELS[entry.origin]);

  return (
    <div
      className="nm-row-card"
      data-testid={`name-row-${entry.id}`}
      data-gender={entry.gender}
      data-tier={entry.tier}
    >
      <button
        type="button"
        className="nm-row-main"
        onClick={() => onSelect(entry)}
        aria-label={`View details for ${entry.english}`}
        data-testid={`name-row-open-${entry.id}`}
      >
        <div className="nm-row-left">
          <div className="nm-row-title-line">
            <span className="nm-row-english" dir="ltr">
              {entry.english}
            </span>
            <span className="nm-row-phonetic" dir="ltr">
              {entry.phonetic}
            </span>
          </div>

          <p
            className="nm-row-meaning"
            dir={isUrdu ? 'rtl' : 'ltr'}
            lang={lang}
          >
            {isUrdu ? entry.meaning.ur : entry.meaning.en}
          </p>

          <div className="nm-row-meta" dir="ltr">
            <span className="nm-meta-gender">
              {entry.gender === 'boy' ? 'Boy' : 'Girl'}
            </span>
            <span className="nm-meta-sep" aria-hidden="true">
              ·
            </span>
            <span>{primaryTaxon}</span>
            {entry.origin !== 'arabic' && primaryTaxon !== ORIGIN_SHORT_LABELS[entry.origin] && (
              <>
                <span className="nm-meta-sep" aria-hidden="true">
                  ·
                </span>
                <span>{ORIGIN_SHORT_LABELS[entry.origin]}</span>
              </>
            )}
            {entry.darulIftaVerified && (
              <>
                <span className="nm-meta-sep" aria-hidden="true">
                  ·
                </span>
                <span className="nm-meta-verified">
                  <Check size={12} aria-hidden="true" />
                  <span>Verified</span>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="nm-row-right">
          <span className="nm-row-arabic" dir="rtl" lang="ar">
            {entry.arabic}
          </span>
          {entry.urdu !== entry.arabic && (
            <span className="nm-row-urdu" dir="rtl" lang="ur">
              {entry.urdu}
            </span>
          )}
        </div>
      </button>

      <button
        type="button"
        className={`nm-row-save-btn ${isShortlisted ? 'is-saved' : ''}`}
        aria-pressed={isShortlisted}
        aria-label={
          isShortlisted
            ? `Remove ${entry.english} from shortlist`
            : `Save ${entry.english} to shortlist`
        }
        onClick={() => onToggleShortlist(entry)}
        data-testid={`name-row-shortlist-${entry.id}`}
      >
        <Bookmark
          size={17}
          fill={isShortlisted ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      </button>
    </div>
  );
};
