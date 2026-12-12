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

import React, { useEffect, useMemo, useState } from 'react';
import type { SurahPackContent } from './types';
import type { TadabburThemeTokens } from './tadabburState';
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
import {
  ASBAB_EMPTY_STATE_MESSAGE,
  HONEST_TAFSIR_FALLBACK_MESSAGE,
  ensureThaanaFontLoaded,
  getScriptContainerProps,
  getScriptTextStyle,
  globalQuranLoader,
  isVerifiedTafsirLanguage,
  type GlobalManifestEditionEntry,
  type GlobalQuranManifest,
} from '../quran';

const ARABIC_FONT = "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif";
const URDU_FONT = "'Jameel Noori Nastaleeq', 'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif";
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
}) => {
  const isCompleteSelection =
    selection.scope === 'COMPLETE_AYAH' || selection.scope === 'COMPLETE_MULTI_AYAH';
  const hasVerifiedShan =
    isCompleteSelection ||
    selection.selectedAyahs.some(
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
  globalManifest?: GlobalQuranManifest | null;
  primaryEditionMeta?: GlobalManifestEditionEntry | null;
  secondaryEditionMeta?: GlobalManifestEditionEntry | null;
  primaryTranslationMap?: Record<number, string> | null;
  secondaryTranslationMap?: Record<number, string> | null;
  selectedTafsirId?: string;
  selectedAsbabId?: string;
  onSelectTafsirId?: (id: string) => void;
  onSelectAsbabId?: (id: string) => void;
  onChangeTab: (tab: StudyTabId) => void;
  onClose: () => void;
}

const FALLBACK_QUICK_TAFSIR_CHIPS: readonly {
  readonly label: string;
  readonly editionId: string;
}[] = [
  { label: 'Arabic · Al-Jalalayn', editionId: 'ar-tafsir-al-jalalayn' },
  { label: 'Urdu · Khazain-ul-Irfan', editionId: 'ur-khazain-ul-irfan' },
  { label: 'English · Al-Jalalayn', editionId: 'en-al-jalalayn' },
  { label: 'Indonesian · Al-Jalalayn', editionId: 'id.jalalayn' },
  { label: 'Malay · Pimpinan Ar-Rahman', editionId: 'ms.basmeih' },
];

export const MushafStudyModal: React.FC<MushafStudyModalProps> = ({
  palette,
  pack,
  selection,
  activeTab,
  translationLang,
  enrichingSurah,
  globalManifest = null,
  primaryEditionMeta = null,
  secondaryEditionMeta = null,
  primaryTranslationMap = null,
  secondaryTranslationMap = null,
  selectedTafsirId = 'en-al-jalalayn',
  selectedAsbabId = 'en-asbab-al-nuzul-by-al-wahidi',
  onSelectTafsirId,
  onSelectAsbabId,
  onChangeTab,
  onClose,
}) => {
  const isCompleteScope =
    selection.scope === 'COMPLETE_AYAH' || selection.scope === 'COMPLETE_MULTI_AYAH';
  const isSingleWord = selection.scope === 'SINGLE_WORD';
  const isPartialMulti = selection.scope === 'PARTIAL_MULTI_WORD';

  const hasVerifiedShan =
    isCompleteScope ||
    selection.selectedAyahs.some(
      (a) =>
        Boolean(VERIFIED_SHAN_E_NUZUL[a.key]) ||
        (a.shan_e_nuzul?.disposition === 'verified_present' && Boolean(a.shan_e_nuzul.text))
    );
  const visibleTabs = getVisibleStudyTabs(selection.scope, hasVerifiedShan);
  const effectiveTab: StudyTabId = visibleTabs.includes(activeTab) ? activeTab : 'translation';

  const [localTafsirId, setLocalTafsirId] = useState<string>(selectedTafsirId);
  const [localAsbabId, setLocalAsbabId] = useState<string>(selectedAsbabId);
  const [r2TafsirMap, setR2TafsirMap] = useState<Record<number, string> | null>(null);
  const [r2TafsirLoading, setR2TafsirLoading] = useState<boolean>(false);
  const [r2TafsirError, setR2TafsirError] = useState<string | null>(null);
  const [r2AsbabMap, setR2AsbabMap] = useState<Record<number, string> | null>(null);
  const [r2AsbabLoading, setR2AsbabLoading] = useState<boolean>(false);

  useEffect(() => {
    setLocalTafsirId(selectedTafsirId);
  }, [selectedTafsirId]);

  useEffect(() => {
    setLocalAsbabId(selectedAsbabId);
  }, [selectedAsbabId]);

  const activeTafsirId = localTafsirId;
  const activeAsbabId = localAsbabId;

  const tafsirOptions = useMemo(() => {
    if (!globalManifest) return [];
    return globalQuranLoader.getAllTafsirOptions(globalManifest);
  }, [globalManifest]);

  const asbabOptions = useMemo(() => {
    if (!globalManifest) return [];
    return globalQuranLoader.getAllAsbabOptions(globalManifest);
  }, [globalManifest]);

  const activeTafsirMeta = useMemo(
    () => tafsirOptions.find((t) => t.id === activeTafsirId) ?? tafsirOptions[0] ?? null,
    [tafsirOptions, activeTafsirId]
  );

  const activeAsbabMeta = useMemo(
    () => asbabOptions.find((a) => a.id === activeAsbabId) ?? asbabOptions[0] ?? null,
    [asbabOptions, activeAsbabId]
  );

  const activeReadingLang = primaryEditionMeta?.lang || translationLang || 'en';
  const showHonestTafsirFallback = !isVerifiedTafsirLanguage(activeReadingLang);

  useEffect(() => {
    if (primaryEditionMeta?.lang === 'dv' || secondaryEditionMeta?.lang === 'dv') {
      ensureThaanaFontLoaded();
    }
  }, [primaryEditionMeta?.lang, secondaryEditionMeta?.lang]);

  useEffect(() => {
    if (effectiveTab !== 'tafseer' || !isCompleteScope || !activeTafsirMeta) return;
    let active = true;
    setR2TafsirLoading(true);
    setR2TafsirError(null);
    globalQuranLoader
      .loadTafsirSurah(activeTafsirMeta.id, pack.surah)
      .then((map) => {
        if (active) {
          setR2TafsirMap(map);
          setR2TafsirLoading(false);
        }
      })
      .catch((err) => {
        if (active) {
          setR2TafsirMap(null);
          setR2TafsirError(err instanceof Error ? err.message : 'Unable to load R2 Tafseer pack.');
          setR2TafsirLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [effectiveTab, isCompleteScope, activeTafsirMeta?.id, pack.surah]);

  useEffect(() => {
    if (effectiveTab !== 'shan_e_nuzul' || !isCompleteScope || !activeAsbabMeta) return;
    let active = true;
    setR2AsbabLoading(true);
    globalQuranLoader
      .loadAsbabSurah(activeAsbabMeta.id, pack.surah)
      .then((map) => {
        if (active) {
          setR2AsbabMap(map);
          setR2AsbabLoading(false);
        }
      })
      .catch(() => {
        if (active) {
          setR2AsbabMap({});
          setR2AsbabLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [effectiveTab, isCompleteScope, activeAsbabMeta?.id, pack.surah]);

  const handleChooseTafsir = (id: string) => {
    setLocalTafsirId(id);
    onSelectTafsirId?.(id);
  };

  const handleChooseAsbab = (id: string) => {
    setLocalAsbabId(id);
    onSelectAsbabId?.(id);
  };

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
                      : primaryEditionMeta &&
                          primaryEditionMeta.id !== 'ur.kanzuliman' &&
                          primaryEditionMeta.id !== 'en.ahmedraza'
                        ? 'Translation'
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

          {/* 3. COMPLETE_AYAH / COMPLETE_MULTI_AYAH — Full Verified Translation(s) */}
          {effectiveTab === 'translation' && isCompleteScope ? (
            <div data-testid="mushaf-full-ayah-translation" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              {selection.selectedAyahs.map((ayah, idx) => {
                const primaryR2Text = primaryTranslationMap?.[ayah.ayah];
                const secondaryR2Text = secondaryTranslationMap?.[ayah.ayah];
                return (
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

                    {primaryEditionMeta && primaryR2Text ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                        <div style={{ fontSize: 11, color: palette.textMuted, letterSpacing: '0.03em' }}>
                          {primaryEditionMeta.title} · {primaryEditionMeta.scholar} ({primaryEditionMeta.school})
                        </div>
                        <div
                          {...getScriptContainerProps(primaryEditionMeta.lang)}
                          style={{
                            ...getScriptTextStyle(primaryEditionMeta.lang),
                            color: palette.text,
                          }}
                        >
                          {primaryR2Text}
                        </div>
                      </div>
                    ) : null}

                    {secondaryEditionMeta && secondaryR2Text ? (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 5,
                          paddingTop: 10,
                          borderTop: `1px solid ${palette.border}`,
                        }}
                      >
                        <div style={{ fontSize: 11, color: palette.textMuted, letterSpacing: '0.03em' }}>
                          Compare · {secondaryEditionMeta.title} · {secondaryEditionMeta.scholar}
                        </div>
                        <div
                          {...getScriptContainerProps(secondaryEditionMeta.lang)}
                          style={{
                            ...getScriptTextStyle(secondaryEditionMeta.lang, { secondary: true }),
                            color: palette.textSecondary,
                          }}
                        >
                          {secondaryR2Text}
                        </div>
                      </div>
                    ) : null}

                    {!primaryR2Text
                      ? ayah.translations.map((tr) => (
                          <div key={tr.edition_id} style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                            <div style={{ fontSize: 11, color: palette.textMuted, letterSpacing: '0.03em' }}>
                              {tr.edition_label} · {tr.translator}
                            </div>
                            <div
                              {...getScriptContainerProps(tr.language)}
                              style={{
                                ...getScriptTextStyle(tr.language),
                                color: palette.text,
                              }}
                            >
                              {tr.text}
                            </div>
                          </div>
                        ))
                      : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* 4. TAFSEER (Complete Ayah / Complete Multi-Ayah only — 5 Verified Languages + Honest Fallback) */}
          {effectiveTab === 'tafseer' && isCompleteScope ? (
            <div data-testid="mushaf-tafseer-panel" style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {showHonestTafsirFallback ? (
                <div
                  data-testid="tafseer-honest-fallback-banner"
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    backgroundColor: palette.surfaceSubtle,
                    border: `1px solid ${palette.borderStrong}`,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ fontSize: 12, fontWeight: 600, color: palette.text }}>
                    {HONEST_TAFSIR_FALLBACK_MESSAGE}
                  </div>
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                    {FALLBACK_QUICK_TAFSIR_CHIPS.map((chip) => {
                      const available = tafsirOptions.some((o) => o.id === chip.editionId);
                      const active = activeTafsirMeta?.id === chip.editionId;
                      return (
                        <button
                          key={chip.editionId}
                          type="button"
                          data-testid={`tafseer-fallback-chip-${chip.editionId}`}
                          disabled={!available && tafsirOptions.length > 0}
                          onClick={() => handleChooseTafsir(chip.editionId)}
                          style={{
                            height: 26,
                            padding: '0 9px',
                            borderRadius: 6,
                            border: `1px solid ${active ? palette.accent : palette.border}`,
                            backgroundColor: active ? palette.accentSoft : palette.surface,
                            color: active ? palette.accentText : palette.textSecondary,
                            fontSize: 11,
                            fontWeight: active ? 600 : 500,
                            cursor: 'pointer',
                            opacity: !available && tafsirOptions.length > 0 ? 0.55 : 1,
                          }}
                        >
                          {chip.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {tafsirOptions.length > 0 ? (
                <div
                  data-testid="tafseer-edition-selector"
                  style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}
                >
                  {tafsirOptions.map((opt) => {
                    const active = activeTafsirMeta?.id === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`tafseer-option-${opt.id}`}
                        onClick={() => handleChooseTafsir(opt.id)}
                        style={{
                          height: 26,
                          padding: '0 9px',
                          borderRadius: 6,
                          border: `1px solid ${active ? palette.accent : palette.border}`,
                          backgroundColor: active ? palette.accentSoft : palette.surfaceSubtle,
                          color: active ? palette.accentText : palette.textSecondary,
                          fontSize: 11,
                          fontWeight: active ? 600 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.lang.toUpperCase()} · {opt.title}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {selection.selectedAyahs.map((ayah, aIdx) => {
                const khazain = VERIFIED_KHAZAIN_NOTES[ayah.key];
                const r2TafsirText = r2TafsirMap?.[ayah.ayah];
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

                    {r2TafsirLoading ? (
                      <div style={{ fontSize: 13, color: palette.textMuted }}>
                        Loading verified R2 Tafseer…
                      </div>
                    ) : r2TafsirText && activeTafsirMeta ? (
                      <div
                        data-testid={`r2-tafseer-text-${activeTafsirMeta.id}`}
                        style={{ display: 'flex', flexDirection: 'column', gap: 6 }}
                      >
                        <div style={{ fontSize: 11.5, color: palette.accentText, fontWeight: 600 }}>
                          {activeTafsirMeta.title} · {activeTafsirMeta.scholar} ({activeTafsirMeta.school})
                        </div>
                        <div
                          {...getScriptContainerProps(activeTafsirMeta.lang)}
                          style={{
                            ...getScriptTextStyle(activeTafsirMeta.lang),
                            color: palette.text,
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {r2TafsirText}
                        </div>
                      </div>
                    ) : r2TafsirError ? (
                      <div style={{ fontSize: 12.5, color: palette.textMuted }}>
                        {r2TafsirError}
                      </div>
                    ) : null}

                    {khazain ? (
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                          paddingTop: r2TafsirText ? 12 : 0,
                          borderTop: r2TafsirText ? `1px solid ${palette.border}` : 'none',
                        }}
                      >
                        <div style={{ fontSize: 11.5, color: palette.accentText, fontWeight: 600 }}>
                          {khazain.source}
                        </div>
                        <div style={{ fontSize: 14.5, lineHeight: 1.75, color: palette.text }}>
                          {khazain.en}
                        </div>
                        <div
                          {...getScriptContainerProps('ur')}
                          style={{
                            ...getScriptTextStyle('ur'),
                            color: palette.textSecondary,
                          }}
                        >
                          {khazain.ur}
                        </div>
                      </div>
                    ) : null}

                    {!r2TafsirText && !r2TafsirLoading && !khazain && ayah.commentaries.length === 0 ? (
                      <div style={{ fontSize: 13.5, color: palette.textSecondary, lineHeight: 1.7 }}>
                        Classical Tafseer for {pack.name_en} {ayah.key} is currently unavailable offline. Download the pack from Offline Packs for Airplane-Mode reading.
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}

          {/* 5. SHAN-E-NUZUL (Imam al-Wahidi AR/EN + Dignified Empty State) */}
          {effectiveTab === 'shan_e_nuzul' && isCompleteScope ? (
            <div data-testid="mushaf-shan-panel" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              {asbabOptions.length > 0 ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                  {asbabOptions.map((opt) => {
                    const active = activeAsbabMeta?.id === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        data-testid={`asbab-option-${opt.id}`}
                        onClick={() => handleChooseAsbab(opt.id)}
                        style={{
                          height: 26,
                          padding: '0 9px',
                          borderRadius: 6,
                          border: `1px solid ${active ? palette.accent : palette.border}`,
                          backgroundColor: active ? palette.accentSoft : palette.surfaceSubtle,
                          color: active ? palette.accentText : palette.textSecondary,
                          fontSize: 11,
                          fontWeight: active ? 600 : 500,
                          cursor: 'pointer',
                        }}
                      >
                        {opt.lang.toUpperCase()} · {opt.title}
                      </button>
                    );
                  })}
                </div>
              ) : null}

              {r2AsbabLoading ? (
                <div style={{ fontSize: 13, color: palette.textMuted }}>
                  Checking Imam al-Wahidi&apos;s Asbab al-Nuzul…
                </div>
              ) : (
                selection.selectedAyahs.map((ayah) => {
                  const r2AsbabText = r2AsbabMap?.[ayah.ayah];
                  const note = VERIFIED_SHAN_E_NUZUL[ayah.key];
                  const packShan =
                    ayah.shan_e_nuzul?.disposition === 'verified_present' && ayah.shan_e_nuzul.text
                      ? ayah.shan_e_nuzul
                      : null;

                  if (!r2AsbabText && !note && !packShan) {
                    return (
                      <div
                        key={ayah.key}
                        data-testid={`asbab-empty-${ayah.key}`}
                        style={{
                          padding: '14px 16px',
                          borderRadius: 8,
                          backgroundColor: palette.surfaceSubtle,
                          border: `1px solid ${palette.border}`,
                          fontSize: 13.5,
                          lineHeight: 1.7,
                          color: palette.textSecondary,
                        }}
                      >
                        {ASBAB_EMPTY_STATE_MESSAGE}
                      </div>
                    );
                  }

                  return (
                    <div
                      key={ayah.key}
                      data-testid={`asbab-record-${ayah.key}`}
                      style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
                    >
                      <div style={{ fontSize: 11.5, color: palette.accentText, fontWeight: 600 }}>
                        {r2AsbabText && activeAsbabMeta
                          ? `${activeAsbabMeta.title} · ${activeAsbabMeta.scholar}`
                          : note
                            ? note.source
                            : packShan?.source_label || 'Verified Shan-e-Nuzul'}{' '}
                        · {ayah.key}
                      </div>
                      {r2AsbabText && activeAsbabMeta ? (
                        <div
                          {...getScriptContainerProps(activeAsbabMeta.lang)}
                          style={{
                            ...getScriptTextStyle(activeAsbabMeta.lang),
                            color: palette.text,
                            whiteSpace: 'pre-wrap',
                          }}
                        >
                          {r2AsbabText}
                        </div>
                      ) : (
                        <div style={{ fontSize: 14.5, lineHeight: 1.75, color: palette.text }}>
                          {note ? note.en : packShan?.text}
                        </div>
                      )}
                      {note?.ur ? (
                        <div
                          {...getScriptContainerProps('ur')}
                          style={{
                            ...getScriptTextStyle('ur'),
                            color: palette.textSecondary,
                          }}
                        >
                          {note.ur}
                        </div>
                      ) : null}
                    </div>
                  );
                })
              )}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
};
