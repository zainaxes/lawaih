/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 3
 * First-Launch Onboarding Language Gate (`src/modules/language/components/LanguageOnboardingGate.tsx`)
 *
 * Design Contract:
 *  - Zero overhead for returning users: when `hasCompletedLanguageOnboarding === true`,
 *    immediately renders `{children}` with zero extra wrapper DOM.
 *  - First-launch experience: 1 calm, self-explanatory Obsidian Black (`#0A0B0C`) screen with:
 *      1. App Language radio group (mapped dynamically from `getEnabledAppLanguages()`)
 *      2. Reading & Content Language radio group (mapped dynamically from `getEnabledContentLanguages()`)
 *      3. Compact 2-line Live Preview of Surah Al-Fatihah (1:2) proving 3-script isolation
 *         (Quran Mushaf Arabic + Kanz-ul-Iman Urdu Nastaleeq / authentic English)
 *      4. Single Deep Ceramic Teal (`#348888`) primary CTA committing both independently
 */

import React, { useState } from 'react';
import { translateAppKey } from '../i18n/useAppT';
import {
  getAppLanguageMeta,
  getEnabledAppLanguages,
  getEnabledContentLanguages,
} from '../registry/languageRegistry';
import { resolveLocalizedContent } from '../resolvers/resolveLocalizedContent';
import { useLanguageStore } from '../store/languageStore';
import type {
  AppLanguageCode,
  ContentLanguageCode,
} from '../types/language.types';
import { LanguageOptionPill } from './LanguageOptionPill';
import { ContentDirectionIsland, LocalizedText } from './SafetyPrimitives';

export const ONBOARDING_PREVIEW_AYAH_ARABIC = 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ';

export const ONBOARDING_PREVIEW_TRANSLATIONS: Readonly<
  Record<'ur' | 'en', string>
> = Object.freeze({
  ur: 'سب خوبیاں اللہ کو جو مالک سارے جہان والوں کا',
  en: 'All praise belongs to Allah, Lord of all the worlds.',
});

export interface LanguageOnboardingGateProps {
  children: React.ReactNode;
  onComplete?: (selection: {
    appLanguage: AppLanguageCode;
    contentLanguage: ContentLanguageCode;
  }) => void;
  /** Optional initial draft overrides (primarily for deterministic testing & previews). */
  initialDraftAppLanguage?: AppLanguageCode;
  initialDraftContentLanguage?: ContentLanguageCode;
}

export const LanguageOnboardingGate: React.FC<LanguageOnboardingGateProps> = ({
  children,
  onComplete,
  initialDraftAppLanguage,
  initialDraftContentLanguage,
}) => {
  const {
    appLanguage,
    contentLanguage,
    hasCompletedLanguageOnboarding,
    completeLanguageOnboarding,
  } = useLanguageStore();

  const [draftAppLang, setDraftAppLang] = useState<AppLanguageCode>(
    initialDraftAppLanguage ?? appLanguage
  );
  const [draftContentLang, setDraftContentLang] = useState<ContentLanguageCode>(
    initialDraftContentLanguage ?? contentLanguage
  );

  // Zero overhead for returning users: no extra wrapper DOM
  if (hasCompletedLanguageOnboarding) {
    return <>{children}</>;
  }

  const enabledAppLanguages = getEnabledAppLanguages();
  const enabledContentLanguages = getEnabledContentLanguages();
  const draftAppMeta = getAppLanguageMeta(draftAppLang);
  const isDraftAppUrdu = draftAppLang === 'ur';

  const resolvedPreview = resolveLocalizedContent(ONBOARDING_PREVIEW_TRANSLATIONS, {
    contentLanguage: draftContentLang,
    typographyRole: 'body',
    badgeLanguage: draftAppLang,
  });

  const handleContinue = () => {
    completeLanguageOnboarding(draftAppLang, draftContentLang);
    onComplete?.({
      appLanguage: draftAppLang,
      contentLanguage: draftContentLang,
    });
  };

  const ctaLabel = isDraftAppUrdu ? 'آگے بڑھیں' : 'Continue';

  return (
    <div
      data-testid="language-onboarding-gate"
      data-app-lang={draftAppLang}
      data-app-dir={draftAppMeta.dir}
      data-content-lang={draftContentLang}
      dir={draftAppMeta.dir}
      lang={draftAppMeta.bcp47}
      style={{
        minHeight: '100dvh',
        width: '100%',
        backgroundColor: '#0A0B0C',
        color: '#E5E5E7',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '24px 16px',
        boxSizing: 'border-box',
        fontFamily: 'var(--lawaih-font-ui, system-ui, -apple-system, sans-serif)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 460,
          backgroundColor: '#141416',
          border: '1px solid #242528',
          borderRadius: 16,
          padding: '24px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
          boxSizing: 'border-box',
        }}
      >
        {/* Minimal Taffarus Mark & Heading */}
        <header style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span
              aria-hidden="true"
              style={{
                width: 28,
                height: 28,
                borderRadius: 8,
                backgroundColor: '#162424',
                border: '1px solid #348888',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: '#348888',
                fontSize: 13,
                fontWeight: 700,
                flexShrink: 0,
              }}
            >
              L
            </span>
            <LocalizedText
              domain="ui"
              role="control"
              langOverride={draftAppLang}
              as="span"
              style={{
                color: '#8E9696',
                fontWeight: 600,
                fontSize: 13,
              }}
            >
              {translateAppKey(draftAppLang, 'common.appName')}
            </LocalizedText>
          </div>

          <LocalizedText
            domain="ui"
            role="heading"
            langOverride={draftAppLang}
            as="h1"
            data-testid="onboarding-title"
            style={{
              margin: 0,
              color: '#E5E5E7',
              fontWeight: 700,
            }}
          >
            {translateAppKey(draftAppLang, 'onboarding.title')}
          </LocalizedText>

          <LocalizedText
            domain="ui"
            role="body"
            langOverride={draftAppLang}
            as="p"
            style={{
              margin: 0,
              color: '#8E9696',
              fontSize: isDraftAppUrdu ? 14 : 13.5,
            }}
          >
            {translateAppKey(draftAppLang, 'onboarding.subtitle')}
          </LocalizedText>
        </header>

        {/* Section 1: App Interface Language */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <LocalizedText
              domain="ui"
              role="control"
              langOverride={draftAppLang}
              as="span"
              id="lawaih-onb-app-lang-label"
              style={{ color: '#E5E5E7', fontWeight: 600 }}
            >
              {translateAppKey(draftAppLang, 'onboarding.appLanguageLabel')}
            </LocalizedText>
            <LocalizedText
              domain="ui"
              role="badge"
              langOverride={draftAppLang}
              as="span"
              style={{ color: '#8E9696', fontSize: 12 }}
            >
              {translateAppKey(draftAppLang, 'onboarding.appLanguageHint')}
            </LocalizedText>
          </div>

          <div
            role="radiogroup"
            aria-labelledby="lawaih-onb-app-lang-label"
            data-testid="onboarding-app-lang-group"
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
                selected={draftAppLang === lang.code}
                onSelect={(code) => setDraftAppLang(code)}
                testId={`onboarding-app-lang-${lang.code}`}
              />
            ))}
          </div>
        </section>

        {/* Section 2: Reading & Content Language */}
        <section style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <LocalizedText
              domain="ui"
              role="control"
              langOverride={draftAppLang}
              as="span"
              id="lawaih-onb-content-lang-label"
              style={{ color: '#E5E5E7', fontWeight: 600 }}
            >
              {translateAppKey(draftAppLang, 'onboarding.contentLanguageLabel')}
            </LocalizedText>
            <LocalizedText
              domain="ui"
              role="badge"
              langOverride={draftAppLang}
              as="span"
              style={{ color: '#8E9696', fontSize: 12 }}
            >
              {translateAppKey(draftAppLang, 'onboarding.contentLanguageHint')}
            </LocalizedText>
          </div>

          <div
            role="radiogroup"
            aria-labelledby="lawaih-onb-content-lang-label"
            data-testid="onboarding-content-lang-group"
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
                selected={draftContentLang === lang.code}
                onSelect={(code) => setDraftContentLang(code)}
                testId={`onboarding-content-lang-${lang.code}`}
              />
            ))}
          </div>
        </section>

        {/* Compact Live Preview Card (Surah Al-Fatihah 1:2) */}
        <section
          data-testid="onboarding-live-preview"
          aria-label={translateAppKey(draftAppLang, 'onboarding.previewLabel')}
          style={{
            backgroundColor: '#1C1D20',
            border: '1px solid #242528',
            borderRadius: 12,
            padding: '14px 16px',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
            overflow: 'visible',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 8,
            }}
          >
            <LocalizedText
              domain="ui"
              role="badge"
              langOverride={draftAppLang}
              as="span"
              style={{ color: '#8E9696', fontWeight: 600 }}
            >
              {translateAppKey(draftAppLang, 'onboarding.previewLabel')}
            </LocalizedText>
            <span
              dir="ltr"
              style={{
                fontSize: 11,
                color: '#8E9696',
                fontVariantNumeric: 'tabular-nums',
                unicodeBidi: 'isolate',
              }}
            >
              Al-Fatihah 1:2
            </span>
          </div>

          {/* Line 1: Strictly Isolated Quranic Arabic Mushaf Script */}
          <LocalizedText
            domain="quran"
            role="heading"
            as="p"
            className="lawaih-script-quran"
            data-testid="onboarding-preview-quran"
            style={{
              margin: 0,
              color: '#E5E5E7',
              textAlign: 'right',
              width: '100%',
            }}
          >
            {ONBOARDING_PREVIEW_AYAH_ARABIC}
          </LocalizedText>

          {/* Line 2: Isolated Content-Language Translation Preview */}
          <ContentDirectionIsland
            lang={draftContentLang}
            data-testid="onboarding-preview-translation-island"
            style={{ width: '100%', overflow: 'visible' }}
          >
            <LocalizedText
              domain="content"
              role="body"
              langOverride={draftContentLang}
              as="p"
              className={
                draftContentLang === 'ur' ? 'lawaih-script-urdu' : 'lawaih-script-latin'
              }
              data-testid="onboarding-preview-translation"
              style={{
                margin: 0,
                color: '#B3BABA',
                textAlign: resolvedPreview.dir === 'rtl' ? 'right' : 'left',
              }}
            >
              {resolvedPreview.value}
            </LocalizedText>
          </ContentDirectionIsland>
        </section>

        {/* Primary Deep Ceramic Teal CTA */}
        <button
          type="button"
          data-testid="onboarding-continue-btn"
          onClick={handleContinue}
          style={{
            width: '100%',
            minHeight: 48,
            padding: '10px 18px',
            borderRadius: 10,
            border: '1px solid #348888',
            backgroundColor: '#348888',
            color: '#0A0B0C',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'visible',
            letterSpacing: isDraftAppUrdu ? 0 : undefined,
            boxSizing: 'border-box',
          }}
        >
          <LocalizedText
            domain="ui"
            role="control"
            langOverride={draftAppLang}
            as="span"
            style={{
              color: '#0A0B0C',
              fontWeight: 700,
              minHeight: isDraftAppUrdu ? 32 : undefined,
              paddingTop: isDraftAppUrdu ? 2 : 0,
              paddingBottom: isDraftAppUrdu ? 2 : 0,
              overflow: 'visible',
              letterSpacing: 0,
            }}
          >
            {ctaLabel}
          </LocalizedText>
        </button>
      </div>
    </div>
  );
};
