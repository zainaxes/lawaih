/**
 * Taffarus Tadabbur Phase 5 — Verbatim Classical Sunni Hadith Card
 *
 * - Top Row: `{book_title} · Hadith #{hadith_number}` pill + Classical Sunni Grading Badge
 *   (strictly rendered when `classical_grade` is non-null & passes classical guard) +
 *   persisted script toggle (`AR + EN` | `AR + UR` | `All`) + 1-tap `Save` button.
 * - Body: Narrator line, verbatim Arabic (`dir="rtl"`, `unicode-bidi: isolate`, `line-height: 1.9`),
 *   and verified English/Urdu translations (`dir="rtl"`, `line-height: 2.0`).
 * - Footer: Chapter breadcrumb + `Copy Citation` button.
 * - Updates `continueHadith` automatically on interaction.
 */

import React, { useCallback, useEffect, useState } from 'react';
import type { TadabburColorScheme } from '../tadabburState';
import {
  formatClassicalGradingLabel,
  formatHadithCitation,
  formatHadithCopyText,
  readPersistedHadithScriptMode,
  subscribeHadithScriptMode,
  writePersistedHadithScriptMode,
  type HadithEntry,
  type HadithScriptMode,
} from './types';

export interface HadithCardProps {
  entry: HadithEntry;
  theme: TadabburColorScheme;
  isSaved: boolean;
  highlightPulse?: boolean;
  compact?: boolean;
  onToggleSave: (entry: HadithEntry) => void;
  onOpenHadith?: (entry: HadithEntry) => void;
  onOpenChapter?: (entry: HadithEntry) => void;
}

const ARABIC_FONT = "'Amiri', 'Scheherazade New', 'Noto Naskh Arabic', serif";
const URDU_FONT = "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', 'Noto Naskh Arabic', serif";

export const HadithCard: React.FC<HadithCardProps> = ({
  entry,
  theme,
  isSaved,
  highlightPulse = false,
  compact = false,
  onToggleSave,
  onOpenHadith,
  onOpenChapter,
}) => {
  const [scriptMode, setScriptMode] = useState<HadithScriptMode>(() =>
    readPersistedHadithScriptMode()
  );
  const [copied, setCopied] = useState<boolean>(false);

  useEffect(() => {
    return subscribeHadithScriptMode(setScriptMode);
  }, []);

  const handleScriptChange = useCallback((next: HadithScriptMode) => {
    setScriptMode(next);
    writePersistedHadithScriptMode(next);
  }, []);

  const handleCopyCitation = useCallback(async () => {
    try {
      const text = formatHadithCopyText(entry);
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    }
  }, [entry]);

  const isLight = theme === 'light';
  const cardBg = isLight ? '#FFFFFF' : '#18181B';
  const subtleBg = isLight ? 'rgba(17,18,18,0.035)' : 'rgba(255,255,255,0.035)';
  const border = isLight ? 'rgba(17,18,18,0.08)' : 'rgba(255,255,255,0.08)';
  const textPrimary = isLight ? '#111212' : '#F4F4F5';
  const textSecondary = isLight ? '#4E5252' : '#B3BABA';
  const textMuted = isLight ? '#727676' : '#858B90';
  const accent = '#14B8A6';

  const citationLabel = formatHadithCitation(entry);
  const gradingLabel = formatClassicalGradingLabel(entry);

  const showEnglish = (scriptMode === 'ar_en' || scriptMode === 'all') && Boolean(entry.text_english);
  const showUrdu =
    (scriptMode === 'ar_ur' || scriptMode === 'all' || !entry.text_english) && Boolean(entry.text_urdu);

  return (
    <article
      data-testid={`hadith-card-${entry.id}`}
      className={highlightPulse ? 'tadabbur-return-highlight' : undefined}
      style={{
        borderRadius: 12,
        backgroundColor: cardBg,
        border: `1px solid ${border}`,
        padding: compact ? '14px 16px' : '18px clamp(14px, 2.5vw, 20px)',
        display: 'flex',
        flexDirection: 'column',
        gap: compact ? 10 : 14,
        boxSizing: 'border-box',
      }}
    >
      {/* Top Row: Citation Pill + Classical Sunni Grading + Script Toggle + Save */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', minWidth: 0 }}>
          <button
            type="button"
            data-testid={`hadith-citation-pill-${entry.id}`}
            onClick={() => onOpenHadith?.(entry)}
            style={{
              minHeight: 28,
              padding: '3px 10px',
              borderRadius: 7,
              border: `1px solid ${border}`,
              backgroundColor: subtleBg,
              color: textPrimary,
              fontSize: 12.5,
              fontWeight: 600,
              cursor: onOpenHadith ? 'pointer' : 'default',
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
            }}
          >
            {citationLabel}
          </button>

          {gradingLabel && (
            <span
              data-testid={`hadith-grade-badge-${entry.id}`}
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                padding: '3px 9px',
                borderRadius: 6,
                color: isLight ? '#047857' : '#6EE7B7',
                backgroundColor: isLight ? 'rgba(16, 185, 129, 0.09)' : 'rgba(16, 185, 129, 0.14)',
                border: `1px solid ${
                  isLight ? 'rgba(16, 185, 129, 0.22)' : 'rgba(16, 185, 129, 0.28)'
                }`,
                whiteSpace: 'nowrap',
              }}
            >
              {gradingLabel}
            </span>
          )}
        </div>

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
          {!compact && (
            <div
              role="group"
              aria-label="Hadith script view"
              style={{
                display: 'inline-flex',
                borderRadius: 7,
                border: `1px solid ${border}`,
                overflow: 'hidden',
                backgroundColor: subtleBg,
              }}
            >
              {(
                [
                  ['ar_en', 'AR + EN'],
                  ['ar_ur', 'AR + UR'],
                  ['all', 'All'],
                ] as const
              ).map(([mode, label]) => {
                const active = scriptMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    data-testid={`hadith-script-${mode}-${entry.id}`}
                    aria-pressed={active}
                    onClick={() => handleScriptChange(mode)}
                    style={{
                      height: 28,
                      padding: '0 8px',
                      border: 'none',
                      backgroundColor: active
                        ? isLight
                          ? 'rgba(20,184,166,0.14)'
                          : 'rgba(20,184,166,0.22)'
                        : 'transparent',
                      color: active ? (isLight ? '#0F766E' : '#5EEAD4') : textMuted,
                      fontSize: 11.5,
                      fontWeight: active ? 600 : 500,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          )}

          <button
            type="button"
            data-testid={`hadith-save-btn-${entry.id}`}
            aria-pressed={isSaved}
            aria-label={isSaved ? 'Remove Hadith from Saved' : 'Save Hadith'}
            onClick={() => onToggleSave(entry)}
            style={{
              minHeight: 30,
              padding: '0 11px',
              borderRadius: 7,
              border: `1px solid ${isSaved ? accent : border}`,
              backgroundColor: isSaved
                ? isLight
                  ? 'rgba(20, 184, 166, 0.12)'
                  : 'rgba(20, 184, 166, 0.18)'
                : 'transparent',
              color: isSaved ? (isLight ? '#0F766E' : '#5EEAD4') : textSecondary,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              whiteSpace: 'nowrap',
            }}
          >
            <svg
              width="13"
              height="13"
              viewBox="0 0 24 24"
              fill={isSaved ? 'currentColor' : 'none'}
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2v16z" />
            </svg>
            <span>{isSaved ? 'Saved' : 'Save'}</span>
          </button>
        </div>
      </div>

      {/* Narrator Line */}
      {entry.narrator_en && (
        <div
          style={{
            fontSize: 12.5,
            fontWeight: 500,
            color: textMuted,
            lineHeight: 1.45,
          }}
        >
          {entry.narrator_en}
        </div>
      )}

      {/* Verbatim Arabic Matn */}
      <div
        dir="rtl"
        lang="ar"
        data-testid={`hadith-arabic-${entry.id}`}
        style={{
          fontFamily: ARABIC_FONT,
          fontSize: compact ? 18 : 20,
          lineHeight: 1.9,
          color: textPrimary,
          textAlign: 'right',
          unicodeBidi: 'isolate',
        }}
      >
        {entry.text_arabic}
      </div>

      {/* Verified English Translation */}
      {showEnglish && entry.text_english && (
        <p
          data-testid={`hadith-english-${entry.id}`}
          style={{
            margin: 0,
            fontSize: compact ? 13.5 : 14.5,
            lineHeight: 1.68,
            color: textSecondary,
          }}
        >
          {entry.text_english}
        </p>
      )}

      {/* Verified Urdu Nastaliq Translation */}
      {showUrdu && entry.text_urdu && (
        <div
          dir="rtl"
          lang="ur"
          data-testid={`hadith-urdu-${entry.id}`}
          style={{
            fontFamily: URDU_FONT,
            fontSize: compact ? 14.5 : 15.5,
            lineHeight: 2.0,
            color: textSecondary,
            textAlign: 'right',
            unicodeBidi: 'isolate',
          }}
        >
          {entry.text_urdu}
        </div>
      )}

      {/* Footer: Chapter Breadcrumb + Copy Citation */}
      <div
        style={{
          paddingTop: 10,
          borderTop: `1px solid ${border}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        {entry.chapter_title_en ? (
          <button
            type="button"
            data-testid={`hadith-chapter-link-${entry.id}`}
            onClick={() => onOpenChapter?.(entry)}
            style={{
              border: 'none',
              background: 'transparent',
              padding: 0,
              color: textMuted,
              fontSize: 12,
              fontWeight: 500,
              cursor: onOpenChapter && entry.chapter_id ? 'pointer' : 'default',
              textAlign: 'left',
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {entry.chapter_number ? `Ch. ${entry.chapter_number} · ` : ''}
            {entry.chapter_title_en}
          </button>
        ) : (
          <span style={{ fontSize: 12, color: textMuted }}>{entry.book_title_en || entry.book_slug}</span>
        )}

        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 12 }}>
          {compact && onOpenHadith && (
            <button
              type="button"
              onClick={() => onOpenHadith(entry)}
              style={{
                border: 'none',
                background: 'transparent',
                padding: '2px 0',
                color: isLight ? '#0F766E' : '#5EEAD4',
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Read full →
            </button>
          )}
          <button
            type="button"
            data-testid={`hadith-copy-btn-${entry.id}`}
            onClick={handleCopyCitation}
            style={{
              border: 'none',
              background: 'transparent',
              padding: '2px 0',
              color: copied ? (isLight ? '#0F766E' : '#5EEAD4') : textMuted,
              fontSize: 12,
              fontWeight: 500,
              cursor: 'pointer',
              whiteSpace: 'nowrap',
            }}
          >
            {copied ? 'Copied' : 'Copy Citation'}
          </button>
        </div>
      </div>
    </article>
  );
};

export default HadithCard;
