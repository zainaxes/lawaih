/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 3
 * Settings Language Panel (`src/modules/language/components/SettingsLanguagePanel.tsx`)
 *
 * Drop-in Settings card enabling independent live switching of:
 *  - `App Language` (UI chrome only — calls `setAppLanguage`, never touches `contentLanguage`)
 *  - `Reading & Content Language` (Islamic library priority — calls `setContentLanguage`,
 *    never touches `appLanguage`, and invokes `onContentLanguageChanged` for background R2 sync)
 */

import React from 'react';
import { translateAppKey, useAppT } from '../i18n/useAppT';
import {
  getEnabledAppLanguages,
  getEnabledContentLanguages,
} from '../registry/languageRegistry';
import { useLanguageStore } from '../store/languageStore';
import type {
  AppLanguageCode,
  ContentLanguageCode,
} from '../types/language.types';
import { LanguageOptionPill } from './LanguageOptionPill';
import { LocalizedText } from './SafetyPrimitives';

export interface SettingsLanguagePanelProps {
  /** Fired whenever the user selects a new reading/content language (for R2 pack sync). */
  onContentLanguageChanged?: (lang: ContentLanguageCode) => void;
  className?: string;
  style?: React.CSSProperties;
}

export const SettingsLanguagePanel: React.FC<SettingsLanguagePanelProps> = ({
  onContentLanguageChanged,
  className,
  style,
}) => {
  const {
    appLanguage,
    contentLanguage,
    setAppLanguage,
    setContentLanguage,
  } = useLanguageStore();
  const { dir } = useAppT();

  const enabledAppLanguages = getEnabledAppLanguages();
  const enabledContentLanguages = getEnabledContentLanguages();

  const handleSelectAppLanguage = (code: AppLanguageCode) => {
    if (code === appLanguage) return;
    setAppLanguage(code);
  };

  const handleSelectContentLanguage = (code: ContentLanguageCode) => {
    if (code === contentLanguage) return;
    setContentLanguage(code);
    onContentLanguageChanged?.(code);
  };

  const perScreenNote =
    appLanguage === 'ur'
      ? 'آپ کسی بھی اسکرین پر اپنی بنیادی ترتیب بدلے بغیر عارضی طور پر زبان تبدیل کر سکتے ہیں۔'
      : 'Individual screens still let you switch reading language temporarily without changing defaults.';

  return (
    <section
      data-testid="settings-language-panel"
      data-app-lang={appLanguage}
      data-content-lang={contentLanguage}
      dir={dir}
      className={className}
      style={{
        backgroundColor: '#141416',
        border: '1px solid #242528',
        borderRadius: 14,
        padding: '20px 18px',
        color: '#E5E5E7',
        display: 'flex',
        flexDirection: 'column',
        gap: 18,
        boxSizing: 'border-box',
        ...style,
      }}
    >
      <LocalizedText
        domain="ui"
        role="heading"
        as="h2"
        style={{
          margin: 0,
          color: '#E5E5E7',
          fontWeight: 700,
          fontSize: 16,
        }}
      >
        {translateAppKey(appLanguage, 'settings.languageSectionTitle')}
      </LocalizedText>

      {/* Independent Section 1: App Language */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <LocalizedText
            domain="ui"
            role="control"
            as="span"
            id="lawaih-settings-app-lang-label"
            style={{ color: '#E5E5E7', fontWeight: 600 }}
          >
            {translateAppKey(appLanguage, 'settings.appLanguageTitle')}
          </LocalizedText>
          <LocalizedText
            domain="ui"
            role="badge"
            as="span"
            style={{ color: '#8E9696', fontSize: 12 }}
          >
            {translateAppKey(appLanguage, 'settings.appLanguageDescription')}
          </LocalizedText>
        </div>

        <div
          role="radiogroup"
          aria-labelledby="lawaih-settings-app-lang-label"
          data-testid="settings-app-lang-group"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          {enabledAppLanguages.map((lang) => (
            <LanguageOptionPill
              key={lang.code}
              descriptor={lang}
              selected={appLanguage === lang.code}
              onSelect={handleSelectAppLanguage}
              testId={`settings-app-lang-${lang.code}`}
            />
          ))}
        </div>
      </div>

      <div
        aria-hidden="true"
        style={{ height: 1, width: '100%', backgroundColor: '#242528' }}
      />

      {/* Independent Section 2: Reading & Content Language */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <LocalizedText
            domain="ui"
            role="control"
            as="span"
            id="lawaih-settings-content-lang-label"
            style={{ color: '#E5E5E7', fontWeight: 600 }}
          >
            {translateAppKey(appLanguage, 'settings.contentLanguageTitle')}
          </LocalizedText>
          <LocalizedText
            domain="ui"
            role="badge"
            as="span"
            style={{ color: '#8E9696', fontSize: 12 }}
          >
            {translateAppKey(appLanguage, 'settings.contentLanguageDescription')}
          </LocalizedText>
        </div>

        <div
          role="radiogroup"
          aria-labelledby="lawaih-settings-content-lang-label"
          data-testid="settings-content-lang-group"
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            gap: 10,
          }}
        >
          {enabledContentLanguages.map((lang) => (
            <LanguageOptionPill
              key={lang.code}
              descriptor={lang}
              selected={contentLanguage === lang.code}
              onSelect={handleSelectContentLanguage}
              testId={`settings-content-lang-${lang.code}`}
            />
          ))}
        </div>
      </div>

      {/* Subtle 1-line per-screen override reassurance */}
      <LocalizedText
        domain="ui"
        role="badge"
        as="p"
        data-testid="settings-override-note"
        style={{
          margin: 0,
          color: '#8E9696',
          fontSize: 12,
        }}
      >
        {perScreenNote}
      </LocalizedText>
    </section>
  );
};
