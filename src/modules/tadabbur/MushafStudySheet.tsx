/**
 * Taffarus Tadabbur — Scope-Gated Contextual Selection Bar & Study Sheet
 *
 * Strictly enforces:
 *  - SINGLE_WORD: word meaning only (EN/UR + transliteration), never full Ayah translation;
 *    Tafseer & Shan-e-Nuzul strictly hidden.
 *  - PARTIAL_MULTI_WORD: combined selected-phrase translation line + compact word-by-word chips,
 *    never full Ayah translation; Tafseer & Shan-e-Nuzul strictly hidden.
 *  - COMPLETE_AYAH / COMPLETE_MULTI_AYAH: full verified Kanzul Iman Ayah translation(s),
 *    Khazain-ul-Irfan + classical Sunni Tafseer, and conditional verified Shan-e-Nuzul.
 *  - Dynamic audio button: "Listen Loud" (speaker/wave SVG) for 1..3 partial/single words,
 *    "Recite" (play SVG) for 4+ words or complete Ayah/multi-Ayah.
 *  - "Mark Stop" (bookmark ribbon SVG) mounted inside Ayah ending symbol (﴿١﴾) selection menu.
 */

import React from 'react';
import type { SurahPackContent } from './types';
import {
  LAWAIH_AI_GUIDE_ENABLED,
  type TadabburThemeTokens,
} from './tadabburState';
import {
  composeSelectedPhraseTranslation,
  getSelectionAudioAction,
  getVisibleStudyTabs,
  type MushafSelectionRange,
  type StudyTabId,
} from './mushafSelectionEngine';
import {
  VERIFIED_KHAZAIN_NOTES,
  VERIFIED_SHAN_E_NUZUL,
} from './verifiedSunniCorpus';

const ARABIC_FONT = "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif";
const URDU_FONT = "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif";
const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";

function SpeakerWaveIcon({ color }: { color: string }) {
  return (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
      <path d="M15.54 8.46a5 5 0 0 1 0 7.07" />
      <path d="M19.07 4.93a10 10 0 0 1 0 14.14" />
    </svg>
  );
}

function PlayTilawahIcon({ color }: { color: string }) {
  return (
    <svg width="12" height="12" viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <polygon points="6 4 20 12 6 20 6 4" />
    </svg>
  );
}

function StopClipIcon({ color }: { color: string }) {
  return (
    <svg width="11" height="11" viewBox="0 0 24 24" fill={color} aria-hidden="true">
      <rect x="5" y="5" width="14" height="14" rx="2" />
    </svg>
  );
}

function BookmarkRibbonIcon({ color, filled }: { color: string; filled: boolean }) {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill={filled ? color : 'none'}
      stroke={color}
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
    </svg>
  );
}

export interface MushafSelectionBarProps {
  palette: TadabburThemeTokens;
  selection: MushafSelectionRange;
  toolbarPos: { x: number; y: number };
  isPlayingScopedClip: boolean;
  isMarkedAsStop: boolean;
  isSavedAyah?: boolean;
  onPlayScopedClip: () => void;
  onStopScopedClip: () => void;
  onOpenTab: (tab: StudyTabId) => void;
  onToggleMarkStop: () => void;
  onToggleSaveAyah?: () => void;
  onAskGuide?: () => void;
}

export const MushafSelectionBar: React.FC<MushafSelectionBarProps> = ({
  palette,
  selection,
  toolbarPos,
  isPlayingScopedClip,
  isMarkedAsStop,
  isSavedAyah = false,
  onPlayScopedClip,
  onStopScopedClip,
  onOpenTab,
  onToggleMarkStop,
  onToggleSaveAyah,
  onAskGuide,
}) => {
  const hasVerifiedShan = selection.selectedAyahs.some(
    (a) =>
      Boolean(VERIFIED_SHAN_E_NUZUL[a.key]) ||
      (a.shan_e_nuzul?.disposition === 'verified_present' && Boolean(a.shan_e_nuzul.text))
  );
  const visibleTabs = getVisibleStudyTabs(selection.scope, hasVerifiedShan);
  const audioActionLabel = getSelectionAudioAction(selection.scope, selection.wordCount);
  const showMarkStop =
    selection.triggeredByAyahSymbol ||
    selection.scope === 'COMPLETE_AYAH' ||
    selection.scope === 'COMPLETE_MULTI_AYAH';

  return (
    <div
      data-testid="mushaf-selection-bar"
      data-scope={selection.scope}
      data-word-count={String(selection.wordCount)}
      onClick={(e) => e.stopPropagation()}
      onPointerDown={(e) => e.stopPropagation()}
      style={{
        position: 'absolute',
        left: toolbarPos.x,
        top: toolbarPos.y,
        transform: 'translateX(-50%)',
        zIndex: 45,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 2,
        padding: '4px 5px',
        borderRadius: 8,
        backgroundColor: palette.floatingBg,
        border: `1px solid ${palette.floatingBorder}`,
        boxShadow: '0 10px 30px rgba(0, 0, 0, 0.28)',
        whiteSpace: 'nowrap',
        maxWidth: 'calc(100% - 20px)',
        overflowX: 'auto',
      }}
    >
      {/* Dynamic Scoped Audio Button: "Listen Loud" vs "Recite" */}
      <button
        type="button"
        data-testid="selection-action-audio"
        data-audio-label={audioActionLabel}
        aria-label={isPlayingScopedClip ? `Stop ${audioActionLabel}` : audioActionLabel}
        onClick={isPlayingScopedClip ? onStopScopedClip : onPlayScopedClip}
        style={{
          height: 30,
          padding: '0 10px',
          border: 'none',
          borderRadius: 5,
          backgroundColor: isPlayingScopedClip ? palette.accentSoft : 'transparent',
          color: isPlayingScopedClip ? palette.accentText : palette.floatingText,
          fontSize: 12,
          fontWeight: 500,
          cursor: 'pointer',
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          flexShrink: 0,
        }}
      >
        {isPlayingScopedClip ? (
          <StopClipIcon color={palette.accentText} />
        ) : audioActionLabel === 'Listen Loud' ? (
          <SpeakerWaveIcon color={palette.accentText} />
        ) : (
          <PlayTilawahIcon color={palette.accentText} />
        )}
        <span>{isPlayingScopedClip ? 'Stop' : audioActionLabel}</span>
      </button>

      {/* Scope-Gated Study Tabs */}
      {visibleTabs.map((tab) => {
        const label =
          tab === 'translation'
            ? 'Translation'
            : tab === 'tafseer'
              ? 'Tafseer'
              : 'Shan-e-Nuzul';
        return (
          <button
            key={tab}
            type="button"
            data-testid={`selection-action-${tab === 'shan_e_nuzul' ? 'shan' : tab}`}
            onClick={() => onOpenTab(tab)}
            style={{
              height: 30,
              padding: '0 10px',
              border: 'none',
              borderLeft: `1px solid ${palette.border}`,
              background: 'transparent',
              color: palette.floatingText,
              fontSize: 12,
              fontWeight: 500,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            {label}
          </button>
        );
      })}

      {/* Mark Stop / Marked Stop — Mounted cleanly inside Ayah symbol / full Ayah action bar */}
      {showMarkStop ? (
        <button
          type="button"
          data-testid="selection-action-mark-stop"
          aria-pressed={isMarkedAsStop}
          onClick={onToggleMarkStop}
          style={{
            height: 30,
            padding: '0 10px',
            border: 'none',
            borderLeft: `1px solid ${palette.border}`,
            background: 'transparent',
            color: isMarkedAsStop ? '#D9A541' : palette.floatingText,
            fontSize: 12,
            fontWeight: isMarkedAsStop ? 600 : 500,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            flexShrink: 0,
          }}
        >
          <BookmarkRibbonIcon
            color={isMarkedAsStop ? '#D9A541' : palette.textSecondary}
            filled={isMarkedAsStop}
          />
          <span>{isMarkedAsStop ? 'Marked Stop' : 'Mark Stop'}</span>
        </button>
      ) : null}

      {/* Save / Saved Ayah Vault Toggle — Mounted directly next to Mark Stop */}
      {showMarkStop && onToggleSaveAyah ? (
        <button
          type="button"
          data-testid="selection-action-save-ayah"
          aria-pressed={isSavedAyah}
          onClick={onToggleSaveAyah}
          style={{
            height: 30,
            padding: '0 10px',
            border: 'none',
            borderLeft: `1px solid ${palette.border}`,
            background: 'transparent',
            color: isSavedAyah ? palette.accentText : palette.floatingText,
            fontSize: 12,
            fontWeight: isSavedAyah ? 600 : 500,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 5,
            flexShrink: 0,
          }}
        >
          <BookmarkRibbonIcon
            color={isSavedAyah ? palette.accentText : palette.textSecondary}
            filled={isSavedAyah}
          />
          <span>{isSavedAyah ? 'Saved' : 'Save'}</span>
        </button>
      ) : null}

      {LAWAIH_AI_GUIDE_ENABLED && onAskGuide ? (
        <button
          type="button"
          data-testid="selection-action-guide"
          onClick={onAskGuide}
          style={{
            height: 30,
            padding: '0 10px',
            border: 'none',
            borderLeft: `1px solid ${palette.border}`,
            background: 'transparent',
            color: palette.accentText,
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
            flexShrink: 0,
          }}
        >
          Ask Guide
        </button>
      ) : null}
    </div>
  );
};

export interface MushafStudyModalProps {
  palette: TadabburThemeTokens;
  pack: SurahPackContent;
  selection: MushafSelectionRange;
  activeTab: StudyTabId;
  translationLang: string;
  enrichingSurah: boolean;
  onChangeTab: (tab: StudyTabId) => void;
  onClose: () => void;
}

export const MushafStudyModal: React.FC<MushafStudyModalProps> = ({
  palette,
  pack,
  selection,
  activeTab,
  translationLang,
  enrichingSurah,
  onChangeTab,
  onClose,
}) => {
  const hasVerifiedShan = selection.selectedAyahs.some(
    (a) =>
      Boolean(VERIFIED_SHAN_E_NUZUL[a.key]) ||
      (a.shan_e_nuzul?.disposition === 'verified_present' && Boolean(a.shan_e_nuzul.text))
  );
  const visibleTabs = getVisibleStudyTabs(selection.scope, hasVerifiedShan);
  const effectiveTab: StudyTabId = visibleTabs.includes(activeTab) ? activeTab : 'translation';

  const isCompleteScope =
    selection.scope === 'COMPLETE_AYAH' || selection.scope === 'COMPLETE_MULTI_AYAH';
  const isSingleWord = selection.scope === 'SINGLE_WORD';
  const isPartialMulti = selection.scope === 'PARTIAL_MULTI_WORD';

  const phraseData = !isCompleteScope
    ? composeSelectedPhraseTranslation(selection.selectedWordRefs)
    : null;

  const selectedArabicText = isCompleteScope
    ? selection.selectedAyahs.map((a) => a.text_uthmani).join(' ۝ ')
    : selection.selectedWordRefs.map((r) => r.word.text_uthmani).join(' ');

  const refLabel =
    selection.selectedAyahs.length === 1
      ? `${pack.name_en} ${selection.primaryAyah.key}`
      : `${pack.name_en} ${selection.selectedAyahs[0].key}–${selection.selectedAyahs[selection.selectedAyahs.length - 1].ayah}`;

  return (
    <div
      data-testid="mushaf-detail-modal"
      data-scope={selection.scope}
      data-active-tab={effectiveTab}
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 80,
        backgroundColor: palette.modalBackdrop,
        backdropFilter: 'blur(20px)',
        WebkitBackdropFilter: 'blur(20px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${refLabel} study details`}
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(620px, 100%)',
          maxHeight: '82vh',
          backgroundColor: palette.surface,
          border: `1px solid ${palette.borderStrong}`,
          borderRadius: 12,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.42)',
        }}
      >
        {/* Header with Scope-Gated Tabs */}
        <div
          style={{
            padding: '12px 18px',
            borderBottom: `1px solid ${palette.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, minWidth: 0, overflowX: 'auto' }}>
            {visibleTabs.map((tab) => {
              const active = effectiveTab === tab;
              const label =
                tab === 'translation'
                  ? isSingleWord
                    ? 'Word Meaning'
                    : isPartialMulti
                      ? 'Phrase Translation'
                      : 'Kanzul Iman'
                  : tab === 'tafseer'
                    ? 'Tafseer'
                    : 'Shan-e-Nuzul';
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`mushaf-modal-tab-${tab === 'shan_e_nuzul' ? 'shan' : tab}`}
                  onClick={() => onChangeTab(tab)}
                  style={{
                    position: 'relative',
                    background: 'transparent',
                    border: 'none',
                    padding: '4px 0',
                    fontSize: 13,
                    fontWeight: active ? 600 : 500,
                    color: active ? palette.text : palette.textMuted,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {label}
                  {active ? (
                    <span
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: -13,
                        height: 2,
                        backgroundColor: palette.accent,
                      }}
                    />
                  ) : null}
                </button>
              );
            })}
            <span
              className="tabular-nums"
              style={{ fontSize: 11.5, color: palette.textMuted, whiteSpace: 'nowrap' }}
            >
              {refLabel}
            </span>
          </div>

          <button
            type="button"
            data-testid="mushaf-modal-close"
            aria-label="Close study panel"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: palette.textSecondary,
              fontSize: 18,
              lineHeight: 1,
              padding: '4px 6px',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            ×
          </button>
        </div>

        {/* Body */}
        <div
          style={{
            padding: '20px 22px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          {/* Selected Arabic Text */}
          <div
            dir="rtl"
            data-testid="mushaf-modal-arabic"
            style={{
              fontFamily: ARABIC_FONT,
              fontSize: isSingleWord ? 34 : 26,
              lineHeight: 2.1,
              color: palette.text,
              textAlign: 'right',
              paddingBottom: 14,
              borderBottom: `1px solid ${palette.border}`,
            }}
          >
            {selectedArabicText}
          </div>

          {/* 1. SINGLE_WORD — Strictly word meaning only (NEVER full Ayah translation) */}
          {effectiveTab === 'translation' && isSingleWord && phraseData ? (
            <div data-testid="mushaf-single-word-meaning" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {phraseData.wordChips[0]?.transliteration ? (
                <div style={{ fontSize: 12.5, color: palette.accentText, fontWeight: 500 }}>
                  {phraseData.wordChips[0].transliteration}
                </div>
              ) : null}

              {phraseData.wordChips[0]?.en ? (
                <div style={{ fontSize: 16, fontWeight: 500, color: palette.text, lineHeight: 1.6 }}>
                  {phraseData.wordChips[0].en}
                </div>
              ) : null}

              {phraseData.wordChips[0]?.ur ? (
                <div
                  dir="rtl"
                  style={{
                    fontFamily: URDU_FONT,
                    fontSize: 21,
                    color: palette.textSecondary,
                    lineHeight: 2.35,
                    textAlign: 'right',
                  }}
                >
                  {phraseData.wordChips[0].ur}
                </div>
              ) : null}

              {!phraseData.wordChips[0]?.en && !phraseData.wordChips[0]?.ur ? (
                <div style={{ fontSize: 13.5, color: palette.textMuted, lineHeight: 1.6 }}>
                  {enrichingSurah
                    ? 'Loading verified word-by-word glossary…'
                    : 'Word-level lexical gloss is unavailable offline for this token.'}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* 2. PARTIAL_MULTI_WORD — Combined phrase translation + word-by-word chips (NEVER full Ayah translation) */}
          {effectiveTab === 'translation' && isPartialMulti && phraseData ? (
            <div data-testid="mushaf-partial-phrase-meaning" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {phraseData.phraseEn || phraseData.phraseUr ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {phraseData.phraseEn ? (
                    <div
                      data-testid="mushaf-phrase-combined-en"
                      style={{ fontSize: 15.5, fontWeight: 500, color: palette.text, lineHeight: 1.65 }}
                    >
                      {phraseData.phraseEn}
                    </div>
                  ) : null}
                  {phraseData.phraseUr ? (
                    <div
                      dir="rtl"
                      data-testid="mushaf-phrase-combined-ur"
                      style={{
                        fontFamily: URDU_FONT,
                        fontSize: 20,
                        color: palette.textSecondary,
                        lineHeight: 2.35,
                        textAlign: 'right',
                      }}
                    >
                      {phraseData.phraseUr}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div style={{ fontSize: 13.5, color: palette.textMuted }}>
                  {enrichingSurah
                    ? 'Loading verified word-by-word glossary…'
                    : 'Word-level glosses are unavailable offline for this phrase.'}
                </div>
              )}

              {/* Compact word-by-word breakdown chips */}
              <div
                dir="rtl"
                data-testid="mushaf-phrase-word-chips"
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: 8,
                  paddingTop: 12,
                  borderTop: `1px solid ${palette.border}`,
                }}
              >
                {phraseData.wordChips.map((chip) => (
                  <div
                    key={chip.id}
                    style={{
                      padding: '8px 11px',
                      borderRadius: 8,
                      backgroundColor: palette.surfaceSubtle,
                      border: `1px solid ${palette.border}`,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 3,
                      minWidth: 74,
                    }}
                  >
                    <span
                      style={{
                        fontFamily: ARABIC_FONT,
                        fontSize: 21,
                        lineHeight: 1.6,
                        color: palette.text,
                      }}
                    >
                      {chip.arabic}
                    </span>
                    <span
                      dir={translationLang === 'ur' && chip.ur ? 'rtl' : 'ltr'}
                      style={{
                        fontFamily: translationLang === 'ur' && chip.ur ? URDU_FONT : SANS_FONT,
                        fontSize: translationLang === 'ur' && chip.ur ? 14 : 11.5,
                        lineHeight: translationLang === 'ur' && chip.ur ? 1.9 : 1.35,
                        color: palette.textSecondary,
                        textAlign: 'center',
                      }}
                    >
                      {(translationLang === 'ur' ? chip.ur || chip.en : chip.en || chip.ur) || '—'}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ) : null}

          {/* 3. COMPLETE_AYAH / COMPLETE_MULTI_AYAH — Full Verified Kanzul Iman Translation(s) */}
          {effectiveTab === 'translation' && isCompleteScope ? (
            <div data-testid="mushaf-full-ayah-translation" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {selection.selectedAyahs.map((ayah, idx) => (
                <div
                  key={ayah.key}
                  style={{
                    paddingTop: idx > 0 ? 14 : 0,
                    borderTop: idx > 0 ? `1px solid ${palette.border}` : 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  {selection.selectedAyahs.length > 1 ? (
                    <div className="tabular-nums" style={{ fontSize: 11.5, color: palette.accentText, fontWeight: 600 }}>
                      Ayah {ayah.key}
                    </div>
                  ) : null}
                  {ayah.translations.map((tr) => (
                    <div key={tr.edition_id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                      <div style={{ fontSize: 11, color: palette.textMuted, letterSpacing: '0.03em' }}>
                        {tr.edition_label} · {tr.translator}
                      </div>
                      <div
                        dir={tr.language === 'ur' ? 'rtl' : 'ltr'}
                        style={{
                          fontFamily: tr.language === 'ur' ? URDU_FONT : SANS_FONT,
                          fontSize: tr.language === 'ur' ? 20 : 15,
                          lineHeight: tr.language === 'ur' ? 2.45 : 1.75,
                          color: palette.text,
                          textAlign: tr.language === 'ur' ? 'right' : 'left',
                        }}
                      >
                        {tr.text}
                      </div>
                    </div>
                  ))}
                </div>
              ))}
            </div>
          ) : null}

          {/* 4. TAFSEER (Complete Ayah / Complete Multi-Ayah only) */}
          {effectiveTab === 'tafseer' && isCompleteScope ? (
            <div data-testid="mushaf-tafseer-panel" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {selection.selectedAyahs.map((ayah, aIdx) => {
                const khazain = VERIFIED_KHAZAIN_NOTES[ayah.key];
                return (
                  <div
                    key={ayah.key}
                    style={{
                      paddingTop: aIdx > 0 ? 16 : 0,
                      borderTop: aIdx > 0 ? `1px solid ${palette.border}` : 'none',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 14,
                    }}
                  >
                    {selection.selectedAyahs.length > 1 ? (
                      <div className="tabular-nums" style={{ fontSize: 11.5, color: palette.accentText, fontWeight: 600 }}>
                        Ayah {ayah.key}
                      </div>
                    ) : null}

                    {khazain ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                        <div style={{ fontSize: 11.5, color: palette.accentText, fontWeight: 600 }}>
                          {khazain.source}
                        </div>
                        <div style={{ fontSize: 14.5, lineHeight: 1.75, color: palette.text }}>
                          {khazain.en}
                        </div>
                        <div
                          dir="rtl"
                          style={{
                            fontFamily: URDU_FONT,
                            fontSize: 19,
                            lineHeight: 2.4,
                            color: palette.textSecondary,
                            textAlign: 'right',
                          }}
                        >
                          {khazain.ur}
                        </div>
                      </div>
                    ) : null}

                    {enrichingSurah && ayah.commentaries.length === 0 ? (
                      <div style={{ fontSize: 13, color: palette.textMuted }}>
                        Loading classical Sunni Tafseer…
                      </div>
                    ) : ayah.commentaries.length > 0 ? (
                      ayah.commentaries.map((c, cIdx) => (
                        <div
                          key={c.edition_id}
                          style={{
                            paddingTop: khazain || cIdx > 0 ? 12 : 0,
                            borderTop: khazain || cIdx > 0 ? `1px solid ${palette.border}` : 'none',
                            display: 'flex',
                            flexDirection: 'column',
                            gap: 6,
                          }}
                        >
                          <div style={{ fontSize: 11.5, color: palette.textMuted }}>
                            {c.edition_label} · {c.author}
                          </div>
                          <div
                            dir={c.language === 'ar' || c.language === 'ur' ? 'rtl' : 'ltr'}
                            style={{
                              fontFamily:
                                c.language === 'ar'
                                  ? ARABIC_FONT
                                  : c.language === 'ur'
                                    ? URDU_FONT
                                    : SANS_FONT,
                              fontSize: c.language === 'ar' ? 20 : c.language === 'ur' ? 19 : 14.5,
                              lineHeight: c.language === 'ar' ? 2.1 : c.language === 'ur' ? 2.4 : 1.75,
                              color: palette.text,
                              textAlign: c.language === 'ar' || c.language === 'ur' ? 'right' : 'left',
                            }}
                          >
                            {c.text}
                          </div>
                        </div>
                      ))
                    ) : !khazain ? (
                      <div style={{ fontSize: 13.5, color: palette.textSecondary, lineHeight: 1.7 }}>
                        Classical Tafseer for {pack.name_en} {ayah.key} is currently unavailable offline.
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* 5. SHAN-E-NUZUL (Shown ONLY when verified record exists) */}
          {effectiveTab === 'shan_e_nuzul' && isCompleteScope && hasVerifiedShan ? (
            <div data-testid="mushaf-shan-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {selection.selectedAyahs.map((ayah) => {
                const note = VERIFIED_SHAN_E_NUZUL[ayah.key];
                const packShan =
                  ayah.shan_e_nuzul?.disposition === 'verified_present' && ayah.shan_e_nuzul.text
                    ? ayah.shan_e_nuzul
                    : null;
                if (!note && !packShan) return null;
                return (
                  <div key={ayah.key} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ fontSize: 11.5, color: palette.accentText, fontWeight: 600 }}>
                      {note ? note.source : packShan?.source_label || 'Verified Shan-e-Nuzul'} · {ayah.key}
                    </div>
                    <div style={{ fontSize: 14.5, lineHeight: 1.75, color: palette.text }}>
                      {note ? note.en : packShan?.text}
                    </div>
                    {note?.ur ? (
                      <div
                        dir="rtl"
                        style={{
                          fontFamily: URDU_FONT,
                          fontSize: 19,
                          lineHeight: 2.4,
                          color: palette.textSecondary,
                          textAlign: 'right',
                        }}
                      >
                        {note.ur}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
