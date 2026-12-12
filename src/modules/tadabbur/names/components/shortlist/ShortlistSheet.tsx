/**
 * Taffarus Tadabbur — Feature #4: Expecting-Parents Shortlist Vault (`ShortlistSheet.tsx`)
 *
 * Features:
 *  - Clean 2-pill switcher: `Boys (count)` | `Girls (count)`
 *  - Tap any saved name to open `NameDetailSheet`
 *  - 1-tap remove (`>= 44x44px` hitbox)
 *  - 1-tap `Share Shortlist` formatting a numbered family discussion list with meanings
 */

import React, { useEffect, useState } from 'react';
import { Share2, Trash2, X } from 'lucide-react';
import {
  buildShareShortlistText,
  shareOrCopyText,
} from '../../state/useNamesStore';
import type { NameEntry, NameGender, NamesLang } from '../../types/names.types';

export interface ShortlistSheetProps {
  isOpen: boolean;
  initialGenderTab?: NameGender;
  boyEntries: readonly NameEntry[];
  girlEntries: readonly NameEntry[];
  lang: NamesLang;
  onClose: () => void;
  onSelectEntry: (entry: NameEntry) => void;
  onRemoveEntry: (entry: NameEntry) => void;
  /** Optional share handler override for testing / native share bridges. */
  onShareShortlist?: (
    gender: NameGender,
    entries: readonly NameEntry[],
    formattedText: string
  ) => void | Promise<void>;
}

export const ShortlistSheet: React.FC<ShortlistSheetProps> = ({
  isOpen,
  initialGenderTab = 'boy',
  boyEntries,
  girlEntries,
  lang,
  onClose,
  onSelectEntry,
  onRemoveEntry,
  onShareShortlist,
}) => {
  const [activeGender, setActiveGender] = useState<NameGender>(initialGenderTab);
  const [shareFeedback, setShareFeedback] = useState<'idle' | 'shared' | 'copied'>('idle');

  useEffect(() => {
    setActiveGender(initialGenderTab);
  }, [initialGenderTab]);

  useEffect(() => {
    setShareFeedback('idle');
  }, [activeGender, isOpen]);

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const isUrdu = lang === 'ur';
  const activeEntries = activeGender === 'boy' ? boyEntries : girlEntries;

  const handleShareList = async () => {
    const formatted = buildShareShortlistText(activeEntries, activeGender);
    if (onShareShortlist) {
      await onShareShortlist(activeGender, activeEntries, formatted);
      setShareFeedback('shared');
      return;
    }
    const title =
      activeGender === 'boy' ? 'Boys Names Shortlist' : 'Girls Names Shortlist';
    const result = await shareOrCopyText(title, formatted);
    setShareFeedback(result === 'shared' ? 'shared' : 'copied');
  };

  return (
    <div
      className="nm-sheet-backdrop"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      data-testid="shortlist-backdrop"
    >
      <div
        className="nm-sheet nm-shortlist-sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="nm-shortlist-title"
        data-testid="shortlist-sheet"
      >
        <div className="nm-sheet-handle" aria-hidden="true" />

        <div className="nm-sheet-topbar">
          <h2 id="nm-shortlist-title" className="nm-shortlist-heading">
            Shortlist
          </h2>
          <button
            type="button"
            className="nm-icon-close-btn"
            onClick={onClose}
            aria-label="Close shortlist"
            data-testid="shortlist-close-btn"
          >
            <X size={18} aria-hidden="true" />
          </button>
        </div>

        {/* 2-Pill Gender Switcher: Boys (count) | Girls (count) */}
        <div
          className="nm-shortlist-tabs"
          role="tablist"
          aria-label="Shortlist gender sections"
          data-testid="shortlist-gender-tabs"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeGender === 'boy'}
            className={`nm-shortlist-tab ${activeGender === 'boy' ? 'is-active' : ''}`}
            onClick={() => setActiveGender('boy')}
            data-testid="shortlist-tab-boy"
          >
            Boys ({boyEntries.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeGender === 'girl'}
            className={`nm-shortlist-tab ${activeGender === 'girl' ? 'is-active' : ''}`}
            onClick={() => setActiveGender('girl')}
            data-testid="shortlist-tab-girl"
          >
            Girls ({girlEntries.length})
          </button>
        </div>

        <div className="nm-sheet-scroll">
          {activeEntries.length === 0 ? (
            <div className="nm-empty-state" data-testid="shortlist-empty-state">
              <p className="nm-empty-title">
                No {activeGender === 'boy' ? 'boys' : 'girls'} names saved yet
              </p>
              <p className="nm-empty-desc">
                Tap the bookmark icon on any name to keep it here for family discussion.
              </p>
            </div>
          ) : (
            <div className="nm-shortlist-items" role="list" data-testid="shortlist-items">
              {activeEntries.map((entry) => (
                <div
                  key={entry.id}
                  role="listitem"
                  className="nm-shortlist-row"
                  data-testid={`shortlist-row-${entry.id}`}
                >
                  <button
                    type="button"
                    className="nm-shortlist-row-main"
                    onClick={() => onSelectEntry(entry)}
                    aria-label={`Open details for ${entry.english}`}
                  >
                    <div className="nm-shortlist-row-copy">
                      <span className="nm-row-english" dir="ltr">
                        {entry.english}
                      </span>
                      <span
                        className="nm-row-meaning"
                        dir={isUrdu ? 'rtl' : 'ltr'}
                        lang={lang}
                      >
                        {isUrdu ? entry.meaning.ur : entry.meaning.en}
                      </span>
                    </div>
                    <span className="nm-row-arabic" dir="rtl" lang="ar">
                      {entry.arabic}
                    </span>
                  </button>

                  <button
                    type="button"
                    className="nm-shortlist-remove-btn"
                    onClick={() => onRemoveEntry(entry)}
                    aria-label={`Remove ${entry.english} from shortlist`}
                    data-testid={`shortlist-remove-${entry.id}`}
                  >
                    <Trash2 size={16} aria-hidden="true" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <footer className="nm-sheet-footer">
          <button
            type="button"
            className="nm-action-btn"
            disabled={activeEntries.length === 0}
            onClick={() => void handleShareList()}
            data-testid="shortlist-share-btn"
          >
            <Share2 size={16} aria-hidden="true" />
            <span>
              {shareFeedback === 'copied'
                ? 'Shortlist Copied'
                : shareFeedback === 'shared'
                  ? 'Shortlist Shared'
                  : 'Share Shortlist'}
            </span>
          </button>
        </footer>
      </div>
    </div>
  );
};
