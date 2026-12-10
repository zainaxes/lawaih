import React, { useState } from 'react';
import type { TadabburColorScheme } from '../tadabburState';
import {
  classifyRulingTone,
  formatMasailCitationLabel,
  formatRulingLabel,
  type MasailEntry,
  type RulingBadgeTone,
} from './types';

export interface MasailCardProps {
  entry: MasailEntry;
  theme: TadabburColorScheme;
  categoryLabel: string;
  subcategoryLabel: string;
  isSaved: boolean;
  onToggleSave: (entry: MasailEntry, categoryLabel: string, subcategoryLabel: string) => void;
  onOpenPdfViewer: (entry: MasailEntry) => void;
}

const URDU_FONT = "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', 'Amiri', serif";

function getToneStyles(tone: RulingBadgeTone, isLight: boolean) {
  if (tone === 'rose') {
    return {
      color: isLight ? '#BE123C' : '#FDA4AF',
      bg: isLight ? 'rgba(225, 29, 72, 0.08)' : 'rgba(244, 63, 94, 0.14)',
      border: isLight ? 'rgba(225, 29, 72, 0.2)' : 'rgba(244, 63, 94, 0.28)',
    };
  }
  if (tone === 'amber') {
    return {
      color: isLight ? '#B45309' : '#FCD34D',
      bg: isLight ? 'rgba(217, 119, 6, 0.09)' : 'rgba(245, 158, 11, 0.14)',
      border: isLight ? 'rgba(217, 119, 6, 0.22)' : 'rgba(245, 158, 11, 0.28)',
    };
  }
  return {
    color: isLight ? '#047857' : '#6EE7B7',
    bg: isLight ? 'rgba(16, 185, 129, 0.09)' : 'rgba(16, 185, 129, 0.14)',
    border: isLight ? 'rgba(16, 185, 129, 0.22)' : 'rgba(16, 185, 129, 0.28)',
  };
}

export const MasailCard: React.FC<MasailCardProps> = ({
  entry,
  theme,
  categoryLabel,
  subcategoryLabel,
  isSaved,
  onToggleSave,
  onOpenPdfViewer,
}) => {
  const [showVerbatim, setShowVerbatim] = useState(false);
  const [copied, setCopied] = useState(false);

  const isLight = theme === 'light';
  const cardBg = isLight ? '#FFFFFF' : '#18181B';
  const subtleBg = isLight ? '#F5F3EE' : '#131416';
  const border = isLight ? 'rgba(17,18,18,0.08)' : 'rgba(255,255,255,0.08)';
  const textPrimary = isLight ? '#111212' : '#F4F4F5';
  const textSecondary = isLight ? '#484C4C' : '#C4C8CA';
  const textMuted = isLight ? '#727777' : '#8A9094';
  const accent = '#14B8A6';

  const tone = classifyRulingTone(entry.ruling_tag);
  const toneStyle = getToneStyles(tone, isLight);
  const rulingLabel = formatRulingLabel(entry.ruling_tag);
  const citationLabel = formatMasailCitationLabel(entry);
  const conditions = Array.isArray(entry.conditions)
    ? entry.conditions.filter((c) => typeof c === 'string' && c.trim().length > 0)
    : [];

  const handleCopyCitation = async () => {
    const textToCopy = `${entry.title_en}\n${entry.short_answer_en}\nSource: ${citationLabel}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(textToCopy);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <article
      data-testid={`masail-card-${entry.id}`}
      style={{
        backgroundColor: cardBg,
        border: `1px solid ${border}`,
        borderRadius: 12,
        padding: '18px 20px',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {/* Top Row: Breadcrumb + Semantic Ruling Tag + 1-tap Save */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            flexWrap: 'wrap',
            minWidth: 0,
            flex: 1,
          }}
        >
          <span
            style={{
              fontSize: 12,
              color: textMuted,
              fontWeight: 500,
              lineHeight: 1.3,
            }}
          >
            {categoryLabel} <span aria-hidden="true">›</span> {subcategoryLabel}
          </span>

          <span
            data-testid={`masail-ruling-tag-${entry.id}`}
            style={{
              fontSize: 11.5,
              fontWeight: 600,
              color: toneStyle.color,
              backgroundColor: toneStyle.bg,
              border: `1px solid ${toneStyle.border}`,
              padding: '2px 8px',
              borderRadius: 6,
              whiteSpace: 'nowrap',
            }}
          >
            {rulingLabel}
          </span>
        </div>

        <button
          type="button"
          data-testid={`masail-save-btn-${entry.id}`}
          aria-pressed={isSaved}
          aria-label={isSaved ? `Remove ${entry.title_en} from Saved Masail` : `Save ${entry.title_en}`}
          onClick={() => onToggleSave(entry, categoryLabel, subcategoryLabel)}
          style={{
            minHeight: 34,
            padding: '0 10px',
            borderRadius: 8,
            border: `1px solid ${isSaved ? accent : border}`,
            backgroundColor: isSaved
              ? isLight
                ? 'rgba(20,184,166,0.1)'
                : 'rgba(20,184,166,0.14)'
              : 'transparent',
            color: isSaved ? (isLight ? '#0F766E' : '#5EEAD4') : textSecondary,
            fontSize: 12.5,
            fontWeight: 500,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            whiteSpace: 'nowrap',
            flexShrink: 0,
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill={isSaved ? 'currentColor' : 'none'}
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
          <span>{isSaved ? 'Saved' : 'Save'}</span>
        </button>
      </div>

      {/* Body: Title + Direct Short Answer */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
        <h3
          style={{
            margin: 0,
            fontSize: 16.5,
            fontWeight: 600,
            color: textPrimary,
            lineHeight: 1.4,
            letterSpacing: '-0.01em',
          }}
        >
          {entry.title_en}
        </h3>

        {entry.title_ur && (
          <div
            dir="rtl"
            style={{
              fontSize: 14.5,
              color: textSecondary,
              fontFamily: URDU_FONT,
              lineHeight: 1.7,
              unicodeBidi: 'isolate',
            }}
          >
            {entry.title_ur}
          </div>
        )}

        <p
          style={{
            margin: '4px 0 0',
            fontSize: 14.5,
            color: textSecondary,
            lineHeight: 1.65,
          }}
        >
          {entry.short_answer_en}
        </p>

        {entry.short_answer_ur && (
          <p
            dir="rtl"
            style={{
              margin: '4px 0 0',
              fontSize: 14.5,
              color: textSecondary,
              fontFamily: URDU_FONT,
              lineHeight: 1.85,
              unicodeBidi: 'isolate',
            }}
          >
            {entry.short_answer_ur}
          </p>
        )}
      </div>

      {/* Always-visible Conditions & Exceptions Callout */}
      {conditions.length > 0 && (
        <div
          data-testid={`masail-conditions-${entry.id}`}
          style={{
            padding: '10px 14px',
            borderRadius: 9,
            backgroundColor: subtleBg,
            border: `1px solid ${border}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
          }}
        >
          <div
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: textPrimary,
              letterSpacing: '0.01em',
            }}
          >
            Conditions &amp; Exceptions
          </div>
          <ul
            style={{
              margin: 0,
              paddingLeft: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 4,
              color: textSecondary,
              fontSize: 13.2,
              lineHeight: 1.55,
            }}
          >
            {conditions.map((cond, idx) => (
              <li key={idx} dir="auto" style={{ unicodeBidi: 'isolate' }}>
                {cond}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Collapsible Verbatim Book Text */}
      <div>
        <button
          type="button"
          data-testid={`masail-verbatim-toggle-${entry.id}`}
          aria-expanded={showVerbatim}
          onClick={() => setShowVerbatim((v) => !v)}
          style={{
            border: 'none',
            background: 'transparent',
            padding: '4px 0',
            color: isLight ? '#0F766E' : '#5EEAD4',
            fontSize: 13,
            fontWeight: 500,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
          }}
        >
          <span>{showVerbatim ? 'Hide exact book text' : 'Show exact book text'}</span>
          <span aria-hidden="true" style={{ fontSize: 12 }}>
            {showVerbatim ? '▴' : '▾'}
          </span>
        </button>

        {showVerbatim && (
          <blockquote
            data-testid={`masail-verbatim-body-${entry.id}`}
            dir={entry.language === 'ur' ? 'rtl' : 'auto'}
            style={{
              margin: '8px 0 0',
              padding: '12px 14px',
              borderRadius: 9,
              backgroundColor: subtleBg,
              border: `1px solid ${border}`,
              color: textPrimary,
              fontSize: entry.language === 'ur' ? 15 : 13.8,
              fontFamily: entry.language === 'ur' ? URDU_FONT : 'inherit',
              lineHeight: entry.language === 'ur' ? 1.95 : 1.65,
              whiteSpace: 'pre-wrap',
              unicodeBidi: 'isolate',
            }}
          >
            {entry.verbatim_text}
          </blockquote>
        )}
      </div>

      {/* Footer: Clickable Book Reference Deep-Link + Copy Citation */}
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
        <button
          type="button"
          data-testid={`masail-pdf-link-${entry.id}`}
          onClick={() => onOpenPdfViewer(entry)}
          style={{
            minHeight: 36,
            padding: '6px 12px',
            borderRadius: 8,
            border: `1px solid ${border}`,
            backgroundColor: subtleBg,
            color: textPrimary,
            fontSize: 12.5,
            fontWeight: 500,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 7,
            maxWidth: '100%',
            fontVariantNumeric: 'tabular-nums',
          }}
        >
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            fill="none"
            stroke={accent}
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
            style={{ flexShrink: 0 }}
          >
            <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20" />
          </svg>
          <span
            style={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {citationLabel}
          </span>
          <span aria-hidden="true" style={{ color: textMuted, flexShrink: 0 }}>
            ↗
          </span>
        </button>

        <button
          type="button"
          data-testid={`masail-copy-btn-${entry.id}`}
          onClick={handleCopyCitation}
          style={{
            minHeight: 34,
            padding: '0 10px',
            borderRadius: 7,
            border: 'none',
            backgroundColor: 'transparent',
            color: copied ? (isLight ? '#0F766E' : '#5EEAD4') : textMuted,
            fontSize: 12.5,
            fontWeight: 500,
            cursor: 'pointer',
            whiteSpace: 'nowrap',
          }}
        >
          {copied ? 'Copied' : 'Copy Citation'}
        </button>
      </div>
    </article>
  );
};
