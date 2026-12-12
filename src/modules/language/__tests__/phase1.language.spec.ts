/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 1
 * Exhaustive Automated Verification Suite
 * (`src/modules/language/__tests__/phase1.language.spec.ts`)
 *
 * Verifies all 7 mandatory Phase 1 safeguards:
 *  1. 4-Matrix Independence (`appLanguage` <-> `contentLanguage` zero cross-mutation)
 *  2. Nastaleeq Anti-Clipping & Zero-Tracking Audit (all 4 roles)
 *  3. 3-Script Quran Font Isolation (immune to `appLanguage: 'ur'` & `contentLanguage: 'ur'`)
 *  4. Permanent LTR Media Lock inside RTL Urdu trees
 *  5. 100% Dictionary Key Parity, Bidi-Safe Interpolation (`\u2066...\u2069`) & Zero Raw Key Leakage
 *  6. Deterministic Content/Video Priority Resolution & Bandwidth-Saving R2 Pack Filter
 *  7. Corrupted Storage & Offline Cloud Sync Recovery (zero thrown errors)
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  ContentDirectionIsland,
  LocalizedText,
  LtrLockedIsland,
} from '../components/SafetyPrimitives';
import { enDictionary, type AppDictionarySchema } from '../i18n/dictionaries/en';
import { urDictionary } from '../i18n/dictionaries/ur';
import {
  BIDI_LRI,
  BIDI_PDI,
  collectDictionaryKeys,
  translateAppKey,
} from '../i18n/useAppT';
import {
  APP_LANGUAGES,
  CONTENT_LANGUAGES,
  getEnabledAppLanguages,
  getEnabledContentLanguages,
  isValidAppLanguage,
  isValidContentLanguage,
} from '../registry/languageRegistry';
import {
  getTypographyToken,
  QURAN_ARABIC_FONT_FAMILY,
  TYPOGRAPHY_TOKEN_MATRIX,
} from '../registry/typographyTokens';
import {
  estimateR2PackBytes,
  selectDefaultR2Packs,
  selectOnDemandOverridePack,
} from '../resolvers/r2LanguagePackFilter';
import {
  resolveLocalizedContent,
  resolveLocalizedVideo,
} from '../resolvers/resolveLocalizedContent';
import {
  createMemoryLanguageStorage,
  LAWAIH_LANG_PREFS_STORAGE_KEY,
  readLanguagePrefsSync,
  syncLanguagePrefsWithCloud,
} from '../storage/languagePersistence';
import {
  createLanguageStore,
  LanguageProvider,
} from '../store/languageStore';
import type {
  ContentLanguageCode,
  R2ManifestPackEntry,
  TypographyRole,
} from '../types/language.types';

describe('Taffarus Language Engine — Phase 1 Verification Suite', () => {
  it('1. 4-Matrix Independence: switching appLanguage never mutates contentLanguage and vice versa', () => {
    const memory = createMemoryLanguageStorage();
    const store = createLanguageStore({
      webStorage: memory,
      storageAdapter: memory,
      initialState: {
        appLanguage: 'en',
        contentLanguage: 'en',
        hasCompletedLanguageOnboarding: false,
      },
    });

    // Matrix 1: EN app + EN content
    assert.equal(store.getState().appLanguage, 'en');
    assert.equal(store.getState().contentLanguage, 'en');

    // Matrix 2: EN app + UR content (changing contentLanguage MUST NOT touch appLanguage)
    store.setContentLanguage('ur');
    assert.equal(store.getState().contentLanguage, 'ur');
    assert.equal(store.getState().appLanguage, 'en');

    // Matrix 3: UR app + UR content (changing appLanguage MUST NOT touch contentLanguage)
    store.setAppLanguage('ur');
    assert.equal(store.getState().appLanguage, 'ur');
    assert.equal(store.getState().contentLanguage, 'ur');

    // Matrix 4: UR app + EN content (changing contentLanguage back to 'en' MUST keep appLanguage 'ur')
    store.setContentLanguage('en');
    assert.equal(store.getState().appLanguage, 'ur');
    assert.equal(store.getState().contentLanguage, 'en');

    // Disabled future language ('ar') is rejected safely without corrupting state
    assert.equal(CONTENT_LANGUAGES.ar.isEnabled, false);
    assert.equal(isValidContentLanguage('ar'), false);
    assert.equal(isValidAppLanguage('ur'), true);
    assert.equal(getEnabledAppLanguages().length, 2);
    assert.equal(getEnabledContentLanguages().length, 2);
    assert.equal(APP_LANGUAGES.ur.scriptProfile, 'urdu_nastaleeq');

    store.setContentLanguage('ar' as ContentLanguageCode);
    assert.equal(store.getState().contentLanguage, 'en');

    // Explicit onboarding completion sets both independently & marks completed
    store.completeLanguageOnboarding('en', 'ur');
    assert.equal(store.getState().appLanguage, 'en');
    assert.equal(store.getState().contentLanguage, 'ur');
    assert.equal(store.getState().hasCompletedLanguageOnboarding, true);
  });

  it('2. Nastaleeq Anti-Clipping & Zero-Tracking Audit across every role (control, badge, heading, body)', () => {
    const roles: TypographyRole[] = ['control', 'badge', 'heading', 'body'];

    for (const role of roles) {
      const token = getTypographyToken('urdu_nastaleeq', role);
      assert.equal(token.letterSpacing, 0, `urdu_nastaleeq.${role} MUST have letterSpacing === 0`);
      assert.equal(token.overflow, 'visible', `urdu_nastaleeq.${role} MUST have overflow === 'visible'`);
      assert.equal(token.dir, 'rtl', `urdu_nastaleeq.${role} MUST have dir === 'rtl'`);
      assert.ok(
        token.fontFamily.includes('Noto Nastaliq Urdu'),
        `urdu_nastaleeq.${role} MUST include Noto Nastaliq Urdu`
      );
      assert.ok(
        token.lineHeight >= 2.0,
        `urdu_nastaleeq.${role} lineHeight (${token.lineHeight}) MUST be >= 2.0`
      );
    }

    assert.equal(TYPOGRAPHY_TOKEN_MATRIX.urdu_nastaleeq.body.lineHeight, 2.5);
    assert.equal(TYPOGRAPHY_TOKEN_MATRIX.urdu_nastaleeq.control.minHeight, 40);
    assert.equal(TYPOGRAPHY_TOKEN_MATRIX.urdu_nastaleeq.control.paddingBlock, 6);
    assert.equal(TYPOGRAPHY_TOKEN_MATRIX.urdu_nastaleeq.badge.minHeight, 28);
    assert.equal(TYPOGRAPHY_TOKEN_MATRIX.urdu_nastaleeq.heading.lineHeight, 2.3);

    // Runtime style hardening inside <LocalizedText>: even hostile caller style props
    // cannot inject non-zero letterSpacing or overflow:hidden onto Nastaleeq text.
    const store = createLanguageStore({
      webStorage: null,
      initialState: { appLanguage: 'ur', contentLanguage: 'ur' },
    });
    const html = renderToStaticMarkup(
      React.createElement(LanguageProvider, {
        store,
        children: React.createElement(
          LocalizedText,
          {
            domain: 'ui',
            role: 'control',
            style: { letterSpacing: '0.15em', overflow: 'hidden' as unknown as 'visible' },
          },
          'محفوظ کریں'
        ),
      })
    );

    assert.ok(html.includes('dir="rtl"'));
    assert.ok(html.includes('data-script-profile="urdu_nastaleeq"'));
    assert.ok(html.includes('Noto Nastaliq Urdu'));
    assert.ok(html.includes('letter-spacing:0'));
    assert.ok(html.includes('overflow:visible'));
    assert.ok(!html.includes('overflow:hidden'));
    assert.ok(!html.includes('0.15em'));
  });

  it('3. 3-Script Quran Font Isolation: domain="quran" preserves Mushaf font and NEVER inherits Noto Nastaliq Urdu', () => {
    const store = createLanguageStore({
      webStorage: null,
      initialState: { appLanguage: 'ur', contentLanguage: 'ur' },
    });

    const html = renderToStaticMarkup(
      React.createElement(LanguageProvider, {
        store,
        children: React.createElement(
          'div',
          null,
          React.createElement(
            LocalizedText,
            { domain: 'quran', role: 'body', 'data-testid': 'quran-ayah' } as Record<string, unknown>,
            'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ'
          ),
          React.createElement(
            ContentDirectionIsland,
            { lang: 'en', 'data-testid': 'en-island' } as Record<string, unknown>,
            React.createElement(
              LocalizedText,
              { domain: 'content', role: 'body', langOverride: 'en' },
              'In the name of Allah, the Most Compassionate.'
            )
          )
        ),
      })
    );

    // Quran token strictly isolated from Nastaleeq
    const quranToken = getTypographyToken('quran_arabic', 'body');
    assert.equal(quranToken.fontFamily, QURAN_ARABIC_FONT_FAMILY);
    assert.equal(quranToken.letterSpacing, 0);
    assert.ok(!quranToken.fontFamily.includes('Noto Nastaliq Urdu'));

    // Rendered Quran node has Mushaf font and zero Nastaleeq bleed
    const quranChunk = html.split('data-testid="en-island"')[0];
    assert.ok(quranChunk.includes('data-script-profile="quran_arabic"'));
    assert.ok(quranChunk.includes('--lawaih-mushaf-font'));
    assert.ok(quranChunk.includes('dir="rtl"'));
    assert.ok(!quranChunk.includes('Noto Nastaliq Urdu'));

    // ContentDirectionIsland isolates English content inside Urdu app
    const enChunk = html.split('data-testid="en-island"')[1];
    assert.ok(enChunk.includes('dir="ltr"'));
    assert.ok(enChunk.includes('unicode-bidi:isolate'));
    assert.ok(enChunk.includes('data-script-profile="latin_ui"'));
  });

  it('4. LTR Media Lock: LtrLockedIsland stays permanently dir="ltr" + unicode-bidi:isolate inside RTL Urdu tree', () => {
    const store = createLanguageStore({
      webStorage: null,
      initialState: { appLanguage: 'ur', contentLanguage: 'ur' },
    });

    const html = renderToStaticMarkup(
      React.createElement(LanguageProvider, {
        store,
        children: React.createElement(
          ContentDirectionIsland,
          { lang: 'ur' },
          React.createElement(
            LtrLockedIsland,
            {
              style: { direction: 'rtl' }, // Hostile override attempt MUST be neutralized
              'data-testid': 'media-seekbar',
            } as Record<string, unknown>,
            '01:24 / 04:25'
          )
        ),
      })
    );

    const mediaPart = html.split('data-ltr-locked="true"')[1] ?? '';
    assert.ok(html.includes('data-ltr-locked="true"'));
    assert.ok(html.includes('dir="ltr"'));
    assert.ok(mediaPart.includes('direction:ltr'));
    assert.ok(mediaPart.includes('unicode-bidi:isolate'));
    assert.ok(!mediaPart.includes('direction:rtl'));
  });

  it('5. 100% Dictionary Key Parity, Bidi-Safe Interpolation, and Zero Raw Key Leakage', () => {
    const enKeys = collectDictionaryKeys(enDictionary as unknown as Record<string, unknown>).sort();
    const urKeys = collectDictionaryKeys(urDictionary as unknown as Record<string, unknown>).sort();

    assert.deepEqual(urKeys, enKeys, 'ur.ts MUST have 100% exact key parity with en.ts');
    assert.ok(enKeys.length >= 50, 'Starter dictionary should cover all 7 namespaces thoroughly');

    // Every Urdu key must be non-empty and never echo raw dot-keys
    for (const key of enKeys) {
      const enVal = translateAppKey('en', key as never);
      const urVal = translateAppKey('ur', key as never);
      assert.ok(enVal.trim().length > 0, `Empty EN value for ${key}`);
      assert.ok(urVal.trim().length > 0, `Empty UR value for ${key}`);
      assert.ok(urVal !== key, `Raw dot-key leaked for UR ${key}`);
    }

    // Bidi-safe interpolation wraps numbers/timestamps in \u2066...\u2069 in RTL Urdu
    const urDuration = translateAppKey('ur', 'player.durationLabel', {
      current: '01:24',
      total: '04:25',
    });
    assert.ok(urDuration.includes(`${BIDI_LRI}01:24${BIDI_PDI}`));
    assert.ok(urDuration.includes(`${BIDI_LRI}04:25${BIDI_PDI}`));

    const urAyah = translateAppKey('ur', 'tadabbur.ayahReference', {
      surah: 2,
      ayah: 255,
    });
    assert.ok(urAyah.includes(`${BIDI_LRI}2${BIDI_PDI}`));
    assert.ok(urAyah.includes(`${BIDI_LRI}255${BIDI_PDI}`));

    // English LTR does NOT inject unnecessary bidi markers
    const enDuration = translateAppKey('en', 'player.durationLabel', {
      current: '01:24',
      total: '04:25',
    });
    assert.equal(enDuration, '01:24 / 04:25');

    // Simulated empty Urdu key falls back cleanly to English (zero raw key leakage)
    const simulatedPartialUr: AppDictionarySchema = {
      ...urDictionary,
      common: {
        ...urDictionary.common,
        save: '   ',
      },
    };
    const fallbackSave = translateAppKey('ur', 'common.save', undefined, {
      ur: simulatedPartialUr,
    });
    assert.ok(fallbackSave !== 'common.save');
    assert.equal(fallbackSave, 'Save');
  });

  it('6. Deterministic Content & Video Resolution + Bandwidth-Saving R2 Pack Filter', () => {
    const dualRecord = {
      ur: 'صبر اور شکر کی فضیلت',
      en: 'Virtue of patience and gratitude',
    };

    // Priority 1: screenOverride beats contentLanguage
    const overridden = resolveLocalizedContent(dualRecord, {
      contentLanguage: 'ur',
      screenOverride: 'en',
    });
    assert.equal(overridden.value, 'Virtue of patience and gratitude');
    assert.equal(overridden.resolvedLang, 'en');
    assert.equal(overridden.requestedLang, 'en');
    assert.equal(overridden.isOverridden, true);
    assert.equal(overridden.isFallback, false);
    assert.equal(overridden.fallbackBadge, null);
    assert.equal(overridden.dir, 'ltr');

    // Priority 2: whitespace-only Urdu treated as missing -> clean fallback to English + fallbackBadge
    const whitespaceUrdu = {
      ur: '   \n\t  ',
      en: 'Verified English ruling summary',
    };
    const fellBack = resolveLocalizedContent(whitespaceUrdu, {
      contentLanguage: 'ur',
      badgeLanguage: 'en',
    });
    assert.equal(fellBack.value, 'Verified English ruling summary');
    assert.equal(fellBack.resolvedLang, 'en');
    assert.equal(fellBack.requestedLang, 'ur');
    assert.equal(fellBack.isFallback, true);
    assert.equal(fellBack.fallbackBadge, 'Shown in English');
    assert.equal(fellBack.dir, 'ltr');

    // Priority 3: R2 scholar video selection
    const videos = [
      { lang: 'en' as const, r2Key: 'videos/ibadah-guides/wudu_hanafi_en.mp4', durationSec: 220 },
      { lang: 'ur' as const, r2Key: 'videos/ibadah-guides/wudu_hanafi_ur.mp4', durationSec: 265 },
    ];
    const urVid = resolveLocalizedVideo(videos, { contentLanguage: 'ur' });
    assert.equal(urVid.video?.r2Key, 'videos/ibadah-guides/wudu_hanafi_ur.mp4');
    assert.equal(urVid.isFallback, false);

    const enOverrideVid = resolveLocalizedVideo(videos, {
      contentLanguage: 'ur',
      screenOverride: 'en',
    });
    assert.equal(enOverrideVid.video?.r2Key, 'videos/ibadah-guides/wudu_hanafi_en.mp4');
    assert.equal(enOverrideVid.isOverridden, true);

    // Bandwidth-saving R2 manifest filter
    const manifest: R2ManifestPackEntry[] = [
      { id: 'mushaf_core', key: 'packs/quran/mushaf_universal.json.gz', module: 'quran', lang: 'universal', version: '1.0', bytes: 320_000 },
      { id: 'quran_ur', key: 'packs/quran/tafseer_ur.json.gz', module: 'quran', lang: 'ur', version: '1.0', bytes: 410_000 },
      { id: 'quran_en', key: 'packs/quran/tafseer_en.json.gz', module: 'quran', lang: 'en', version: '1.0', bytes: 390_000 },
      { id: 'hadith_ur', key: 'packs/hadith/sihah_ur.json.gz', module: 'hadith', lang: 'ur', version: '1.0', bytes: 520_000 },
      { id: 'hadith_en', key: 'packs/hadith/sihah_en.json.gz', module: 'hadith', lang: 'en', version: '1.0', bytes: 500_000 },
    ];

    const urDefaultPacks = selectDefaultR2Packs(manifest, 'ur');
    assert.deepEqual(
      urDefaultPacks.map((p) => p.id),
      ['mushaf_core', 'quran_ur', 'hadith_ur']
    );
    assert.ok(urDefaultPacks.every((p) => p.lang === 'universal' || p.lang === 'ur'));
    assert.equal(estimateR2PackBytes(urDefaultPacks), 1_250_000);

    // Lazy on-demand secondary override fetch selects ONLY the toggled language
    const lazyEnQuran = selectOnDemandOverridePack(manifest, 'en', 'quran');
    assert.deepEqual(
      lazyEnQuran.map((p) => p.id),
      ['quran_en']
    );
  });

  it('7. Corrupted Storage & Offline Cloud Recovery recover cleanly with zero thrown errors', async () => {
    // 7a. Malformed JSON in localStorage
    const corruptedStorage = createMemoryLanguageStorage({
      [LAWAIH_LANG_PREFS_STORAGE_KEY]: '{not-valid-json:::',
    });
    const recoveredFromBadJson = readLanguagePrefsSync(corruptedStorage);
    assert.equal(recoveredFromBadJson.appLanguage, 'en');
    assert.equal(recoveredFromBadJson.contentLanguage, 'en');
    assert.equal(recoveredFromBadJson.hasCompletedLanguageOnboarding, false);

    // 7b. Invalid/disabled language codes & malformed timestamp
    const badSchemaStorage = createMemoryLanguageStorage({
      [LAWAIH_LANG_PREFS_STORAGE_KEY]: JSON.stringify({
        appLanguage: 'fr',
        contentLanguage: 'ar',
        hasCompletedLanguageOnboarding: 'yes',
        updatedAt: 'not-a-timestamp',
      }),
    });
    const recoveredFromBadSchema = readLanguagePrefsSync(badSchemaStorage);
    assert.equal(recoveredFromBadSchema.appLanguage, 'en');
    assert.equal(recoveredFromBadSchema.contentLanguage, 'en');
    assert.equal(recoveredFromBadSchema.hasCompletedLanguageOnboarding, false);

    // 7c. Offline cloud rejection recovers cleanly without throwing
    const localPrefs = {
      appLanguage: 'en' as const,
      contentLanguage: 'ur' as const,
      hasCompletedLanguageOnboarding: true,
      updatedAt: '2026-12-10T10:00:00.000Z',
    };
    const offlineResult = await syncLanguagePrefsWithCloud(localPrefs, {
      async fetchRemotePrefs() {
        throw new TypeError('Failed to fetch');
      },
      async pushRemotePrefs() {
        throw new TypeError('Failed to fetch');
      },
    });
    assert.equal(offlineResult.source, 'offline_local');
    assert.deepEqual(offlineResult.prefs, localPrefs);
    assert.equal(offlineResult.didPushRemote, false);

    // 7d. Remote newer last-write-wins merges into local storage cleanly
    const targetMemory = createMemoryLanguageStorage();
    const remoteNewer = {
      appLanguage: 'ur' as const,
      contentLanguage: 'en' as const,
      hasCompletedLanguageOnboarding: true,
      updatedAt: '2026-12-10T12:00:00.000Z',
    };
    const remoteWin = await syncLanguagePrefsWithCloud(
      localPrefs,
      {
        async fetchRemotePrefs() {
          return remoteNewer;
        },
        async pushRemotePrefs() {
          throw new Error('Should not push local when remote is newer');
        },
      },
      targetMemory,
      targetMemory
    );
    assert.equal(remoteWin.source, 'remote');
    assert.equal(remoteWin.didUpdateLocal, true);
    assert.equal(remoteWin.prefs.appLanguage, 'ur');
    assert.equal(remoteWin.prefs.contentLanguage, 'en');
    assert.equal(readLanguagePrefsSync(targetMemory).appLanguage, 'ur');

    // 7e. Local newer pushes non-blockingly to cloud
    let pushedPayload: unknown = null;
    const localWin = await syncLanguagePrefsWithCloud(
      {
        ...localPrefs,
        updatedAt: '2026-12-10T15:00:00.000Z',
      },
      {
        async fetchRemotePrefs() {
          return remoteNewer;
        },
        async pushRemotePrefs(prefs) {
          pushedPayload = prefs;
        },
      }
    );
    assert.equal(localWin.source, 'local');
    assert.equal(localWin.didPushRemote, true);
    assert.ok(pushedPayload !== null);
  });
});
