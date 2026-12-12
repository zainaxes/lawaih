/**
 * Lawaih Global 13-Language Translation & Comparison Picker Modal
 * (`src/modules/quran/TranslationPickerModal.tsx`)
 */

import React, { useMemo, useState } from 'react';
import type { TadabburThemeTokens } from '../tadabbur/tadabburState';
import { getScriptTextStyle } from './scriptTokens';
import {
  GLOBAL_QURAN_LANGUAGES,
  type GlobalManifestEditionEntry,
  type GlobalQuranManifest,
} from './verifiedRegistryShared';

export interface TranslationPickerModalProps {
  open: boolean;
  palette: TadabburThemeTokens;
  manifest: GlobalQuranManifest | null;
  primaryEditionId: string;
  secondaryEditionId: string | null;
  offlineReadyIds: ReadonlySet<string>;
  onSelectPrimary: (editionId: string) => void;
  onSelectSecondary: (editionId: string | null) => void;
  onOpenOfflineManager?: () => void;
  onClose: () => void;
}

const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";

export const TranslationPickerModal: React.FC<TranslationPickerModalProps> = ({
  open,
  palette,
  manifest,
  primaryEditionId,
  secondaryEditionId,
  offlineReadyIds,
  onSelectPrimary,
  onSelectSecondary,
  onOpenOfflineManager,
  onClose,
}) => {
  const [slot, setSlot] = useState<'primary' | 'secondary'>('primary');
  const [query, setQuery] = useState('');

  const groupedLanguages = useMemo(() => {
    const translations = manifest?.translations ?? [];
    const byLang = new Map<string, GlobalManifestEditionEntry[]>();
    for (const ed of translations) {
      const list = byLang.get(ed.lang) ?? [];
      list.push(ed);
      byLang.set(ed.lang, list);
    }

    const q = query.trim().toLowerCase();
    const langs = manifest?.languages?.length ? manifest.languages : GLOBAL_QURAN_LANGUAGES;

    return langs
      .filter((l) => l.code !== 'ar')
      .map((langMeta) => {
        const editions = byLang.get(langMeta.code) ?? [];
        const filteredEditions = q
          ? editions.filter(
              (ed) =>
                langMeta.name.toLowerCase().includes(q) ||
                langMeta.nativeName.toLowerCase().includes(q) ||
                ed.title.toLowerCase().includes(q) ||
                ed.scholar.toLowerCase().includes(q) ||
                ed.school.toLowerCase().includes(q) ||
                ed.id.toLowerCase().includes(q)
            )
          : editions;
        return {
          ...langMeta,
          editions: filteredEditions,
        };
      })
      .filter((group) => group.editions.length > 0);
  }, [manifest, query]);

  if (!open) return null;

  const activeSelectionId = slot === 'primary' ? primaryEditionId : secondaryEditionId;

  const handleChooseEdition = (editionId: string) => {
    if (slot === 'primary') {
      onSelectPrimary(editionId);
      onClose();
    } else {
      if (editionId === primaryEditionId) {
        onSelectSecondary(null);
      } else {
        onSelectSecondary(editionId === secondaryEditionId ? null : editionId);
      }
      onClose();
    }
  };

  return (
    <div
      data-testid="translation-picker-modal"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        backgroundColor: palette.modalBackdrop,
        backdropFilter: 'blur(18px)',
        WebkitBackdropFilter: 'blur(18px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        fontFamily: SANS_FONT,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Choose verified Ahl-us-Sunnah Quran translation"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(640px, 100%)',
          maxHeight: '84vh',
          backgroundColor: palette.surface,
          border: `1px solid ${palette.borderStrong}`,
          borderRadius: 12,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.45)',
        }}
      >
        <div
          style={{
            padding: '14px 18px',
            borderBottom: `1px solid ${palette.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 15, fontWeight: 600, color: palette.text }}>
              Quran Translations · 13 Verified Languages
            </span>
            <span style={{ fontSize: 12, color: palette.textMuted }}>
              100% Ahl-us-Sunnah wal-Jama&apos;ah editions served directly from Lawaih R2
            </span>
          </div>
          <button
            type="button"
            data-testid="translation-picker-close"
            aria-label="Close translation picker"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: palette.textSecondary,
              fontSize: 20,
              lineHeight: 1,
              padding: '4px 6px',
              cursor: 'pointer',
            }}
          >
            ×
          </button>
        </div>

        <div
          style={{
            padding: '10px 18px',
            borderBottom: `1px solid ${palette.border}`,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            backgroundColor: palette.surfaceSubtle,
          }}
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              padding: 3,
              borderRadius: 8,
              border: `1px solid ${palette.border}`,
              backgroundColor: palette.surface,
            }}
          >
            <button
              type="button"
              data-testid="translation-slot-primary"
              aria-pressed={slot === 'primary'}
              onClick={() => setSlot('primary')}
              style={{
                height: 28,
                padding: '0 10px',
                border: 'none',
                borderRadius: 6,
                backgroundColor: slot === 'primary' ? palette.accentSoft : 'transparent',
                color: slot === 'primary' ? palette.accentText : palette.textSecondary,
                fontSize: 12,
                fontWeight: slot === 'primary' ? 600 : 500,
                cursor: 'pointer',
              }}
            >
              Primary Language
            </button>
            <button
              type="button"
              data-testid="translation-slot-secondary"
              aria-pressed={slot === 'secondary'}
              onClick={() => setSlot('secondary')}
              style={{
                height: 28,
                padding: '0 10px',
                border: 'none',
                borderRadius: 6,
                backgroundColor: slot === 'secondary' ? palette.accentSoft : 'transparent',
                color: slot === 'secondary' ? palette.accentText : palette.textSecondary,
                fontSize: 12,
                fontWeight: slot === 'secondary' ? 600 : 500,
                cursor: 'pointer',
              }}
            >
              Secondary Comparison{secondaryEditionId ? ' · On' : ''}
            </button>
          </div>

          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
            {secondaryEditionId ? (
              <button
                type="button"
                data-testid="translation-clear-secondary"
                onClick={() => onSelectSecondary(null)}
                style={{
                  height: 28,
                  padding: '0 9px',
                  borderRadius: 6,
                  border: `1px solid ${palette.border}`,
                  backgroundColor: palette.surface,
                  color: palette.textSecondary,
                  fontSize: 11.5,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                Clear Secondary
              </button>
            ) : null}
            {onOpenOfflineManager ? (
              <button
                type="button"
                data-testid="translation-open-offline-packs"
                onClick={() => {
                  onClose();
                  onOpenOfflineManager();
                }}
                style={{
                  height: 28,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: `1px solid ${palette.accent}`,
                  backgroundColor: palette.accentSoft,
                  color: palette.accentText,
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Offline Packs
              </button>
            ) : null}
          </div>
        </div>

        <div style={{ padding: '10px 18px', borderBottom: `1px solid ${palette.border}` }}>
          <input
            type="search"
            data-testid="translation-picker-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search language, scholar, or translation (e.g. Turkish, Urdu, Dhivehi, Russian)..."
            style={{
              width: '100%',
              height: 36,
              padding: '0 12px',
              borderRadius: 8,
              border: `1px solid ${palette.border}`,
              backgroundColor: palette.surfaceSubtle,
              color: palette.text,
              fontSize: 13,
              fontFamily: SANS_FONT,
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>

        <div
          style={{
            padding: '14px 18px 20px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          {!manifest ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: palette.textMuted, fontSize: 13 }}>
              Loading verified 13-language R2 catalog...
            </div>
          ) : groupedLanguages.length === 0 ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: palette.textMuted, fontSize: 13 }}>
              No verified Ahl-us-Sunnah translation matched &ldquo;{query}&rdquo;.
            </div>
          ) : (
            groupedLanguages.map((group) => {
              const nativeStyle = getScriptTextStyle(group.code, { fontScale: 0.92 });
              return (
                <div
                  key={group.code}
                  data-testid={`translation-lang-group-${group.code}`}
                  style={{ display: 'flex', flexDirection: 'column', gap: 8 }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'baseline',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'inline-flex', alignItems: 'baseline', gap: 8 }}>
                      <span style={{ fontSize: 12, fontWeight: 700, color: palette.text, letterSpacing: '0.02em' }}>
                        {group.name}
                      </span>
                      <span
                        dir={group.dir}
                        style={{
                          ...nativeStyle,
                          fontSize: group.code === 'ur' ? 16 : 13,
                          lineHeight: group.code === 'ur' ? 2.0 : 1.4,
                          color: palette.textSecondary,
                          paddingTop: 0,
                          paddingBottom: 0,
                        }}
                      >
                        {group.nativeName}
                      </span>
                    </div>
                    <span
                      style={{
                        fontSize: 10.5,
                        color: palette.textMuted,
                        textTransform: 'uppercase',
                        letterSpacing: '0.04em',
                      }}
                    >
                      {group.dir.toUpperCase()} · {group.script}
                    </span>
                  </div>

                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {group.editions.map((ed) => {
                      const isSelected = activeSelectionId === ed.id;
                      const isPrimary = primaryEditionId === ed.id;
                      const isSecondary = secondaryEditionId === ed.id;
                      const isOffline = offlineReadyIds.has(ed.id);
                      const kb = Math.max(1, Math.round(ed.totalBytesGz / 1024));
                      return (
                        <button
                          key={ed.id}
                          type="button"
                          data-testid={`translation-edition-${ed.id}`}
                          onClick={() => handleChooseEdition(ed.id)}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '10px 12px',
                            borderRadius: 8,
                            border: `1px solid ${isSelected ? palette.accent : palette.border}`,
                            backgroundColor: isSelected ? palette.accentSoft : palette.surfaceSubtle,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 12,
                          }}
                        >
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0 }}>
                            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                              <span
                                dir={ed.dir}
                                style={{
                                  fontSize: ed.lang === 'ur' ? 16 : 13.5,
                                  lineHeight: ed.lang === 'ur' ? 2.0 : 1.35,
                                  fontWeight: 600,
                                  color: palette.text,
                                  fontFamily: getScriptTextStyle(ed.lang).fontFamily,
                                }}
                              >
                                {ed.title}
                              </span>
                              {isPrimary ? (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 600,
                                    padding: '2px 6px',
                                    borderRadius: 4,
                                    backgroundColor: palette.accentSoft,
                                    color: palette.accentText,
                                    border: `1px solid ${palette.accent}`,
                                  }}
                                >
                                  Primary
                                </span>
                              ) : null}
                              {isSecondary ? (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 600,
                                    padding: '2px 6px',
                                    borderRadius: 4,
                                    backgroundColor: palette.surface,
                                    color: palette.textSecondary,
                                    border: `1px solid ${palette.borderStrong}`,
                                  }}
                                >
                                  Compare
                                </span>
                              ) : null}
                              {isOffline ? (
                                <span
                                  style={{
                                    fontSize: 10,
                                    fontWeight: 600,
                                    padding: '2px 6px',
                                    borderRadius: 4,
                                    backgroundColor: palette.surface,
                                    color: palette.accentText,
                                    border: `1px solid ${palette.border}`,
                                  }}
                                >
                                  Offline Ready
                                </span>
                              ) : null}
                            </div>
                            <span style={{ fontSize: 11.5, color: palette.textMuted }}>
                              {ed.scholar} · {ed.school} · {kb} KB gzipped
                            </span>
                          </div>

                          <span
                            style={{
                              fontSize: 11.5,
                              fontWeight: 600,
                              color: isSelected ? palette.accentText : palette.textSecondary,
                              whiteSpace: 'nowrap',
                              flexShrink: 0,
                            }}
                          >
                            {slot === 'primary'
                              ? isPrimary
                                ? 'Active'
                                : 'Use'
                              : isSecondary
                                ? 'Remove'
                                : isPrimary
                                  ? 'Primary'
                                  : 'Compare'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
