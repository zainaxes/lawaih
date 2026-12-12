/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 4
 * Quiet Per-Screen Content Language Override Pill
 * (`src/modules/language/components/ContentLanguageOverridePill.tsx`)
 *
 * Design & Safety Contract:
 *  - Calm, non-intrusive `#1C1D20` container with `1px solid #242528` default border.
 *  - Highlights subtle Deep Ceramic Teal (`#348888`) border ONLY when `activeLang !== globalContentLang`.
 *  - Renders each option's native label via `<LocalizedText domain="ui" role="badge" langOverride={lang.code}>`
 *    with `overflow: 'visible'`, `letterSpacing: 0`, and `minHeight: 32` so `اردو` never clips.
 *  - Strictly ephemeral: invokes `onSelectOverride` / `onResetOverride` and NEVER mutates global `contentLanguage`.
 */

import React from 'react';
import { getEnabledContentLanguages } from '../registry/languageRegistry';
import type {
  ContentLanguageCode,
  LanguageDescriptor,
} from '../types/language.types';
import { LocalizedText } from './SafetyPrimitives';

export interface ContentLanguageOverridePillProps {
  activeLang: ContentLanguageCode;
  globalContentLang: ContentLanguageCode;
  availableLanguages?: readonly LanguageDescriptor<ContentLanguageCode>[];
  onSelectOverride: (lang: ContentLanguageCode) => void;
  onResetOverride: () => void;
  testId?: string;
  className?: string;
  style?: React.CSSProperties;
}

export const ContentLanguageOverridePill: React.FC<ContentLanguageOverridePillProps> = ({
  activeLang,
  globalContentLang,
  availableLanguages,
  onSelectOverride,
  onResetOverride,
  testId = 'content-lang-override-pill',
  className,
  style,
}) => {
  const languages =
    availableLanguages && availableLanguages.length > 0
      ? availableLanguages
      : getEnabledContentLanguages();

  const isOverridden = activeLang !== globalContentLang;

  const handleOptionClick = (code: ContentLanguageCode) => {
    if (code === activeLang) return;
    if (code === globalContentLang) {
      onResetOverride();
      return;
    }
    onSelectOverride(code);
  };

  return (
    <div
      role="group"
      aria-label="Screen reading language"
      data-testid={testId}
      data-active-lang={activeLang}
      data-global-lang={globalContentLang}
      data-overridden={isOverridden ? 'true' : 'false'}
      className={className}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 4,
        padding: '3px 4px',
        minHeight: 32,
        borderRadius: 10,
        backgroundColor: '#1C1D20',
        border: isOverridden ? '1px solid #348888' : '1px solid #242528',
        overflow: 'visible',
        boxSizing: 'border-box',
        transition: 'border-color 150ms ease',
        ...style,
      }}
    >
      {languages.map((lang) => {
        const isActive = lang.code === activeLang;
        const isUrdu = lang.scriptProfile === 'urdu_nastaleeq';

        return (
          <button
            key={lang.code}
            type="button"
            aria-pressed={isActive}
            data-testid={`${testId}-option-${lang.code}`}
            data-lang-code={lang.code}
            data-active={isActive ? 'true' : 'false'}
            onClick={() => handleOptionClick(lang.code)}
            className={isUrdu ? 'lawaih-script-urdu' : undefined}
            style={{
              minHeight: 32,
              padding: isUrdu ? '2px 10px' : '4px 10px',
              borderRadius: 7,
              border: 'none',
              backgroundColor: isActive
                ? isOverridden
                  ? '#162424'
                  : '#242528'
                : 'transparent',
              color: isActive ? '#E5E5E7' : '#8E9696',
              cursor: isActive ? 'default' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'visible',
              letterSpacing: 0,
              boxSizing: 'border-box',
              transition: 'background-color 140ms ease, color 140ms ease',
            }}
          >
            <LocalizedText
              domain="ui"
              role="badge"
              langOverride={lang.code}
              as="span"
              className={isUrdu ? 'lawaih-script-urdu' : 'lawaih-script-latin'}
              style={{
                color: isActive ? '#E5E5E7' : '#8E9696',
                fontWeight: isActive ? 600 : 500,
                overflow: 'visible',
                letterSpacing: 0,
                paddingTop: isUrdu ? 2 : 0,
                paddingBottom: isUrdu ? 2 : 0,
              }}
            >
              {lang.nativeName}
            </LocalizedText>
          </button>
        );
      })}

      {isOverridden ? (
        <button
          type="button"
          aria-label="Reset reading language to default"
          title="Reset to default language"
          data-testid={`${testId}-reset`}
          onClick={onResetOverride}
          style={{
            minHeight: 32,
            minWidth: 28,
            padding: '2px 7px',
            borderRadius: 7,
            border: 'none',
            borderInlineStart: '1px solid #242528',
            backgroundColor: 'transparent',
            color: '#348888',
            fontSize: 12,
            fontWeight: 600,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'visible',
            boxSizing: 'border-box',
          }}
        >
          ↺
        </button>
      ) : null}
    </div>
  );
};
