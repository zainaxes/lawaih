/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 5 (Final Release Gate)
 * Full 4-Matrix, Vault-Safe Recovery, Static CI Audit & Airplane-Mode Test Suite
 * (`src/modules/language/__tests__/phase5.language.release.spec.tsx`)
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { auditI18nAndNastaleeq } from '../../../../scripts/language/auditI18nAndNastaleeq';
import {
  adaptBabyNameForLanguage,
  adaptHadithForLanguage,
  adaptMasailForLanguage,
  adaptQuranAyahForLanguage,
  adaptScannerResultForLanguage,
  adaptWorshipStepForLanguage,
} from '../adapters/moduleLanguageAdapters';
import { ContentLanguageOverridePill } from '../components/ContentLanguageOverridePill';
import {
  applyDocumentLanguageAttributes,
  type DocumentRootLike,
} from '../components/DocumentLanguageSync';
import { LanguageErrorBoundary } from '../components/LanguageErrorBoundary';
import { LanguageOnboardingGate } from '../components/LanguageOnboardingGate';
import { LanguageOptionPill } from '../components/LanguageOptionPill';
import {
  ContentDirectionIsland,
  LocalizedText,
  LtrLockedIsland,
} from '../components/SafetyPrimitives';
import { SettingsLanguagePanel } from '../components/SettingsLanguagePanel';
import { ensureUrduFontReady } from '../fonts/fontLoader';
import { createModuleContentLanguageController } from '../hooks/useModuleContentLanguage';
import { enDictionary } from '../i18n/dictionaries/en';
import { urDictionary } from '../i18n/dictionaries/ur';
import { TYPOGRAPHY_TOKEN_MATRIX } from '../registry/typographyTokens';
import {
  createMemoryLanguageStorage,
  LAWAIH_LANG_PREFS_STORAGE_KEY,
} from '../storage/languagePersistence';
import {
  createLanguageStore,
  LanguageProvider,
  type LanguageStoreInstance,
} from '../store/languageStore';
import type {
  AppLanguageCode,
  ContentLanguageCode,
  R2ManifestPackEntry,
} from '../types/language.types';

interface AnyElementProps {
  [key: string]: unknown;
  children?: React.ReactNode;
  onClick?: () => void;
}

function TreeCapture({
  render,
  onCapture,
}: {
  render: () => React.ReactNode | Promise<React.ReactNode>;
  onCapture: (node: React.ReactNode) => void;
}): React.ReactElement {
  const tree = render() as React.ReactNode;
  onCapture(tree);
  return React.createElement(React.Fragment, null, tree);
}

function renderWithStore(
  store: LanguageStoreInstance,
  render: () => React.ReactNode | Promise<React.ReactNode>
): { html: string; tree: React.ReactNode } {
  let captured: React.ReactNode = null;
  const html = renderToStaticMarkup(
    React.createElement(LanguageProvider, {
      store,
      children: React.createElement(TreeCapture, {
        render,
        onCapture: (node) => {
          captured = node;
        },
      }),
    })
  );
  return { html, tree: captured };
}

function findByTestId(
  node: React.ReactNode,
  testId: string
): React.ReactElement<AnyElementProps> | null {
  if (
    node == null ||
    typeof node === 'boolean' ||
    typeof node === 'string' ||
    typeof node === 'number'
  ) {
    return null;
  }
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findByTestId(child, testId);
      if (found) return found;
    }
    return null;
  }
  if (!React.isValidElement(node)) {
    return null;
  }

  const el = node as React.ReactElement<AnyElementProps>;
  if (el.props && el.props['data-testid'] === testId) {
    return el;
  }
  if (typeof el.type === 'function' && el.type === LanguageOptionPill) {
    const rendered = (el.type as (p: AnyElementProps) => React.ReactNode)(el.props);
    return findByTestId(rendered, testId);
  }
  if (el.props && el.props.children !== undefined) {
    return findByTestId(el.props.children, testId);
  }
  return null;
}

function extractElementBlock(html: string, testId: string): string {
  const escaped = testId.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = html.match(
    new RegExp(`<([a-z0-9]+)[^>]*data-testid="${escaped}"[^>]*>[\\s\\S]*?<\\/\\1>`, 'i')
  );
  return match ? match[0] : '';
}

// ---------------------------------------------------------------------------
// Release Gate 1: Full 4-Matrix Sweep (EN/EN, EN/UR, UR/UR, UR/EN)
// ---------------------------------------------------------------------------
test('1. Full 4-Matrix Sweep: DOM dir, data attributes, Quran Mushaf lock, Urdu Nastaleeq anti-clipping & LtrLockedIsland media immunity', () => {
  const matrix: ReadonlyArray<{
    appLang: AppLanguageCode;
    contentLang: ContentLanguageCode;
    expectedAppDir: 'ltr' | 'rtl';
    expectedContentDir: 'ltr' | 'rtl';
  }> = [
    { appLang: 'en', contentLang: 'en', expectedAppDir: 'ltr', expectedContentDir: 'ltr' },
    { appLang: 'en', contentLang: 'ur', expectedAppDir: 'ltr', expectedContentDir: 'rtl' },
    { appLang: 'ur', contentLang: 'ur', expectedAppDir: 'rtl', expectedContentDir: 'rtl' },
    { appLang: 'ur', contentLang: 'en', expectedAppDir: 'rtl', expectedContentDir: 'ltr' },
  ];

  for (const combo of matrix) {
    const mockRoot: DocumentRootLike = { dir: '', lang: '', dataset: {} };
    const syncResult = applyDocumentLanguageAttributes(
      combo.appLang,
      combo.contentLang,
      mockRoot
    );

    // 1a. Root <html> dir strictly matches appLanguage ONLY
    assert.equal(mockRoot.dir, combo.expectedAppDir);
    assert.equal(mockRoot.dataset.appLang, combo.appLang);
    assert.equal(mockRoot.dataset.appDir, combo.expectedAppDir);
    assert.equal(mockRoot.dataset.contentLang, combo.contentLang);
    assert.equal(mockRoot.dataset.contentDir, combo.expectedContentDir);
    assert.equal(syncResult.appDir, combo.expectedAppDir);
    assert.equal(syncResult.contentDir, combo.expectedContentDir);

    const store = createLanguageStore({
      webStorage: createMemoryLanguageStorage(),
      initialState: {
        appLanguage: combo.appLang,
        contentLanguage: combo.contentLang,
        hasCompletedLanguageOnboarding: true,
      },
    });

    // 1b. Render composite surface inside root dir matching appLanguage
    const html = renderToStaticMarkup(
      <LanguageProvider store={store}>
        <div
          dir={combo.expectedAppDir}
          data-app-lang={combo.appLang}
          data-content-lang={combo.contentLang}
        >
          <LocalizedText
            domain="quran"
            role="heading"
            as="p"
            className="lawaih-script-quran"
            data-testid="matrix-quran-ayah"
          >
            الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ
          </LocalizedText>

          <ContentDirectionIsland
            lang={combo.contentLang}
            data-testid="matrix-content-island"
          >
            <LocalizedText
              domain="content"
              role="body"
              langOverride={combo.contentLang}
              as="p"
              data-testid="matrix-content-body"
            >
              {combo.contentLang === 'ur'
                ? 'سب خوبیاں اللہ کو جو مالک سارے جہان والوں کا'
                : 'All praise belongs to Allah, Lord of all the worlds.'}
            </LocalizedText>
          </ContentDirectionIsland>

          <LtrLockedIsland
            data-lawaih-surface="audio-player"
            data-testid="matrix-ltr-audio"
          >
            01:24 / 04:15
          </LtrLockedIsland>
          <LtrLockedIsland
            data-lawaih-surface="video-scrubber"
            data-testid="matrix-ltr-scrubber"
          >
            00:42 / 03:10
          </LtrLockedIsland>
          <LtrLockedIsland
            data-lawaih-surface="clips-stage"
            data-testid="matrix-ltr-clips"
          >
            9:16 Stage
          </LtrLockedIsland>
          <LtrLockedIsland
            data-lawaih-surface="barcode-scanner"
            data-testid="matrix-ltr-barcode"
          >
            7290000068787 E471
          </LtrLockedIsland>
        </div>
      </LanguageProvider>
    );

    // Quran Mushaf isolation verified across all 4 matrix combinations
    const quranBlock = extractElementBlock(html, 'matrix-quran-ayah');
    assert.ok(quranBlock.includes('lawaih-script-quran'));
    assert.ok(quranBlock.includes('--lawaih-mushaf-font'));
    assert.ok(!quranBlock.includes('Noto Nastaliq Urdu'));

    // ContentDirectionIsland follows contentLanguage strictly
    const islandBlock = extractElementBlock(html, 'matrix-content-island');
    assert.ok(islandBlock.includes(`dir="${combo.expectedContentDir}"`));
    assert.ok(islandBlock.includes(`data-content-lang="${combo.contentLang}"`));

    // Urdu content strictly enforces letter-spacing:0 + overflow:visible + Noto Nastaliq Urdu
    const bodyBlock = extractElementBlock(html, 'matrix-content-body');
    if (combo.contentLang === 'ur') {
      assert.ok(bodyBlock.includes('Noto Nastaliq Urdu'));
      assert.ok(bodyBlock.includes('letter-spacing:0'));
      assert.ok(bodyBlock.includes('overflow:visible'));
    }

    // All 4 protected LTR surfaces remain permanently dir="ltr" + unicode-bidi:isolate
    for (const surfaceTestId of [
      'matrix-ltr-audio',
      'matrix-ltr-scrubber',
      'matrix-ltr-clips',
      'matrix-ltr-barcode',
    ]) {
      const surfaceBlock = extractElementBlock(html, surfaceTestId);
      assert.ok(
        surfaceBlock.includes('dir="ltr"'),
        `${surfaceTestId} must remain dir="ltr" under ${combo.appLang}/${combo.contentLang}`
      );
      assert.ok(
        surfaceBlock.includes('unicode-bidi:isolate'),
        `${surfaceTestId} must enforce unicode-bidi:isolate`
      );
    }
  }
});

// ---------------------------------------------------------------------------
// Release Gate 2: Cold-Boot Onboarding Continuity
// ---------------------------------------------------------------------------
test('2. Cold-Boot Continuity: completing EN/UR onboarding persists and skips onboarding immediately on fresh remount', () => {
  const persistentStorage = createMemoryLanguageStorage();

  // Boot 1: Fresh install (empty storage -> hasCompletedLanguageOnboarding: false)
  const boot1Store = createLanguageStore({ webStorage: persistentStorage });
  assert.equal(boot1Store.getState().hasCompletedLanguageOnboarding, false);

  const boot1 = renderWithStore(boot1Store, () =>
    LanguageOnboardingGate({
      initialDraftAppLanguage: 'en',
      initialDraftContentLanguage: 'ur',
      children: React.createElement('main', { 'data-testid': 'lawaih-app' }, 'Taffarus Main'),
    })
  );
  assert.ok(boot1.html.includes('data-testid="language-onboarding-gate"'));
  assert.ok(!boot1.html.includes('data-testid="lawaih-app"'));

  // Commit EN/UR onboarding
  const continueBtn = findByTestId(boot1.tree, 'onboarding-continue-btn');
  assert.ok(continueBtn, 'Continue button must exist on cold first launch');
  continueBtn.props.onClick!();

  assert.ok(
    persistentStorage.getItem(LAWAIH_LANG_PREFS_STORAGE_KEY),
    'Onboarding completion must write to lawaih_lang_prefs_v1'
  );

  // Boot 2: Simulated full app restart — brand-new store hydrating ONLY from persistentStorage
  const boot2Store = createLanguageStore({ webStorage: persistentStorage });
  assert.equal(boot2Store.getState().appLanguage, 'en');
  assert.equal(boot2Store.getState().contentLanguage, 'ur');
  assert.equal(boot2Store.getState().hasCompletedLanguageOnboarding, true);

  const boot2Html = renderToStaticMarkup(
    React.createElement(LanguageProvider, {
      store: boot2Store,
      children: React.createElement(LanguageOnboardingGate, {
        children: React.createElement('main', { 'data-testid': 'lawaih-app' }, 'Taffarus Main'),
      }),
    })
  );

  // Skips onboarding on frame 1 with zero wrapper DOM
  assert.equal(boot2Html, '<main data-testid="lawaih-app">Taffarus Main</main>');
  assert.ok(!boot2Html.includes('language-onboarding-gate'));
});

// ---------------------------------------------------------------------------
// Release Gate 3: Vault-Safe Crash Recovery (LanguageErrorBoundary)
// ---------------------------------------------------------------------------
test('3. LanguageErrorBoundary catches child error, renders fallback, and resets ONLY lawaih_lang_prefs_v1 while preserving all user vaults', () => {
  const backingMap = new Map<string, string>([
    [
      LAWAIH_LANG_PREFS_STORAGE_KEY,
      JSON.stringify({ appLanguage: 'ur', contentLanguage: 'ur', hasCompletedLanguageOnboarding: true }),
    ],
    ['lawaih_saved_ayahs', JSON.stringify(['1:1', '2:255'])],
    ['lawaih_saved_hadiths', JSON.stringify(['bukhari-1'])],
    ['lawaih_saved_masail', JSON.stringify(['bahar-401'])],
    ['lawaih_shortlist', JSON.stringify(['name-zayd', 'name-fatimah'])],
    ['lawaih_auth_token', 'sb-session-token-preserved'],
  ]);

  const mockStorage = {
    getItem: (key: string) => backingMap.get(key) ?? null,
    setItem: (key: string, value: string) => {
      backingMap.set(key, value);
    },
    removeItem: (key: string) => {
      backingMap.delete(key);
    },
  };

  // Verify static React lifecycle catches thrown child error cleanly
  const simulatedError = new Error('Simulated RTL layout corruption');
  const derivedState = LanguageErrorBoundary.getDerivedStateFromError(simulatedError);
  assert.equal(derivedState.hasError, true);
  assert.equal(derivedState.error, simulatedError);

  let reloadCount = 0;
  const boundaryInstance = new LanguageErrorBoundary({
    children: React.createElement('div', null, 'Protected App'),
    storage: mockStorage,
    onReload: () => {
      reloadCount += 1;
    },
    initialError: simulatedError,
  });

  // Render fallback UI
  const fallbackTree = boundaryInstance.render();
  const fallbackHtml = renderToStaticMarkup(React.createElement(React.Fragment, null, fallbackTree));
  assert.ok(fallbackHtml.includes('data-testid="language-error-boundary-fallback"'));
  assert.ok(fallbackHtml.includes('data-testid="language-error-reset-btn"'));
  assert.ok(fallbackHtml.includes('Reset Language Settings &amp; Reload'));

  // Trigger 1-tap Reset Language Settings & Reload
  const resetBtn = findByTestId(fallbackTree, 'language-error-reset-btn');
  assert.ok(resetBtn, 'Reset button must be rendered inside fallback UI');
  // Stub setState on standalone instance before invoking click handler
  boundaryInstance.setState = (() => undefined) as typeof boundaryInstance.setState;
  resetBtn.props.onClick!();

  assert.equal(reloadCount, 1);
  // ONLY lawaih_lang_prefs_v1 was removed
  assert.equal(mockStorage.getItem(LAWAIH_LANG_PREFS_STORAGE_KEY), null);
  // ALL user vaults remain 100% untouched
  assert.equal(mockStorage.getItem('lawaih_saved_ayahs'), JSON.stringify(['1:1', '2:255']));
  assert.equal(mockStorage.getItem('lawaih_saved_hadiths'), JSON.stringify(['bukhari-1']));
  assert.equal(mockStorage.getItem('lawaih_saved_masail'), JSON.stringify(['bahar-401']));
  assert.equal(
    mockStorage.getItem('lawaih_shortlist'),
    JSON.stringify(['name-zayd', 'name-fatimah'])
  );
  assert.equal(mockStorage.getItem('lawaih_auth_token'), 'sb-session-token-preserved');
});

// ---------------------------------------------------------------------------
// Release Gate 4: Programmatic CI Audit CLI (Pass Clean + Catch Mutations)
// ---------------------------------------------------------------------------
test('4. auditI18nAndNastaleeq passes on clean codebase and fails deterministically on missing Urdu key, mismatched {{param}}, or non-zero Urdu letterSpacing', () => {
  // Clean production codebase MUST pass 100%
  const cleanReport = auditI18nAndNastaleeq();
  assert.equal(cleanReport.passed, true, `Expected clean audit pass, got: ${JSON.stringify(cleanReport.failures)}`);
  assert.equal(cleanReport.failures.length, 0);
  assert.equal(cleanReport.checks.every((c) => c.passed), true);

  // Mutation A: Missing Urdu key
  const brokenUrMissing = {
    ...urDictionary,
    common: {
      ...urDictionary.common,
      save: '',
    },
  };
  const missingKeyReport = auditI18nAndNastaleeq({ urDict: brokenUrMissing });
  assert.equal(missingKeyReport.passed, false);
  assert.ok(missingKeyReport.failures.some((f) => f.code === 'MISSING_UR_KEY'));

  // Mutation B: Mismatched {{param}} interpolation placeholder
  const brokenUrPlaceholder = {
    ...urDictionary,
    tadabbur: {
      ...urDictionary.tadabbur,
      ayahReference: 'سورۃ {{surah}}', // missing {{ayah}}
    },
  };
  const placeholderReport = auditI18nAndNastaleeq({ urDict: brokenUrPlaceholder });
  assert.equal(placeholderReport.passed, false);
  assert.ok(placeholderReport.failures.some((f) => f.code === 'PLACEHOLDER_MISMATCH'));

  // Mutation C: Accidental untranslated English left in ur.ts
  const brokenUrUntranslated = {
    ...urDictionary,
    nav: {
      ...urDictionary.nav,
      settings: 'Settings',
    },
  };
  const untranslatedReport = auditI18nAndNastaleeq({ urDict: brokenUrUntranslated });
  assert.equal(untranslatedReport.passed, false);
  assert.ok(untranslatedReport.failures.some((f) => f.code === 'UNTRANSLATED_ENGLISH_IN_UR'));

  // Mutation D: Non-zero Urdu letterSpacing (breaks Nastaleeq cursive ligatures)
  const brokenTypography = {
    ...TYPOGRAPHY_TOKEN_MATRIX,
    urdu_nastaleeq: {
      ...TYPOGRAPHY_TOKEN_MATRIX.urdu_nastaleeq,
      body: {
        ...TYPOGRAPHY_TOKEN_MATRIX.urdu_nastaleeq.body,
        letterSpacing: 0.04,
      },
    },
  };
  const trackingReport = auditI18nAndNastaleeq({ typographyMatrix: brokenTypography });
  assert.equal(trackingReport.passed, false);
  assert.ok(trackingReport.failures.some((f) => f.code === 'URDU_NONZERO_LETTER_SPACING'));

  // Sanity check enDictionary still untouched
  assert.ok(enDictionary.common.save.length > 0);
});

// ---------------------------------------------------------------------------
// Release Gate 5: Full Airplane-Mode End-to-End Production Gate
// ---------------------------------------------------------------------------
test('5. Full Airplane-Mode Gate: Onboarding, Settings, Override Pill, Font Loader, Cloud Sync & all 6 Adapters succeed with ZERO console.error and ZERO unhandled rejections', async () => {
  const originalFetch = globalThis.fetch;
  const originalConsoleError = console.error;
  const originalNavigatorDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  const consoleErrors: unknown[][] = [];
  const unhandledRejections: unknown[] = [];
  const rejectionListener = (reason: unknown) => {
    unhandledRejections.push(reason);
  };

  console.error = (...args: unknown[]) => {
    consoleErrors.push(args);
  };
  globalThis.fetch = (async () => {
    throw new TypeError('Airplane Mode: Network request failed');
  }) as typeof fetch;

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: { onLine: false },
  });
  process.on('unhandledRejection', rejectionListener);

  try {
    // 1. Offline font pre-warm recovers cleanly with zero exceptions
    const fontResult = await ensureUrduFontReady();
    assert.ok(fontResult && typeof fontResult.loaded === 'boolean');

    // 2. Onboarding -> commit EN/UR -> offline cloud sync fails gracefully
    const storage = createMemoryLanguageStorage();
    const store = createLanguageStore({
      webStorage: storage,
      cloudAdapter: {
        fetchRemotePrefs: async () => {
          throw new Error('Offline: unreachable');
        },
        pushRemotePrefs: async () => {
          throw new Error('Offline: unreachable');
        },
      },
    });

    const onb = renderWithStore(store, () =>
      LanguageOnboardingGate({
        initialDraftAppLanguage: 'en',
        initialDraftContentLanguage: 'ur',
        children: React.createElement('div', null, 'App'),
      })
    );
    findByTestId(onb.tree, 'onboarding-continue-btn')?.props.onClick!();

    const syncOutcome = await store.syncWithCloud();
    assert.equal(syncOutcome.source, 'offline_local');
    assert.equal(store.getState().appLanguage, 'en');
    assert.equal(store.getState().contentLanguage, 'ur');

    // 3. Settings independent live switching offline
    const settingsRender = renderWithStore(store, () => SettingsLanguagePanel({}));
    const settingsAppUrPill = findByTestId(settingsRender.tree, 'settings-app-lang-ur');
    assert.ok(settingsAppUrPill, 'settings-app-lang-ur pill must exist offline');
    settingsAppUrPill.props.onClick!();
    assert.equal(store.getState().appLanguage, 'ur');
    assert.equal(store.getState().contentLanguage, 'ur');

    // 4. Per-screen ContentLanguageOverridePill + lazy R2 pack load offline
    const controller = createModuleContentLanguageController(
      store.getState().contentLanguage,
      { moduleId: 'quran' }
    );
    const pillEl = ContentLanguageOverridePill({
      activeLang: controller.getSnapshot().activeLang,
      globalContentLang: store.getState().contentLanguage,
      onSelectOverride: (lang) => controller.setScreenOverride(lang),
      onResetOverride: () => controller.resetOverride(),
    }) as React.ReactElement<AnyElementProps>;

    findByTestId(pillEl, 'content-lang-override-pill-option-en')?.props.onClick!();
    assert.equal(controller.getSnapshot().activeLang, 'en');
    assert.equal(store.getState().contentLanguage, 'ur');

    const manifest: R2ManifestPackEntry[] = [
      {
        id: 'quran-en',
        key: 'packs/quran/en.json.gz',
        module: 'quran',
        lang: 'en',
        version: '1.0.0',
      },
    ];
    // Simulate offline-cached fetch handler returning cleanly
    const lazyResult = await controller.loadOverridePackIfNeeded(manifest, async () => undefined);
    assert.equal(lazyResult.didFetch, true);

    // 5. All 6 Module Adapters operate 100% deterministically offline
    const activeLang = store.getState().contentLanguage;
    const adapterOpts = { activeLang, globalContentLang: activeLang };

    const quran = adaptQuranAyahForLanguage(
      {
        surahNumber: 1,
        ayahNumber: 2,
        arabicUthmani: 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ',
        translation: { ur: 'سب خوبیاں اللہ کو جو مالک سارے جہان والوں کا', en: 'All praise belongs to Allah.' },
      },
      adapterOpts
    );
    const hadith = adaptHadithForLanguage(
      {
        id: 'h-1',
        arabicText: 'إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ',
        translation: { ur: 'اعمال کا دارومدار نیتوں پر ہے۔' },
      },
      adapterOpts
    );
    const masail = adaptMasailForLanguage(
      {
        id: 'm-1',
        questionTitle: { ur: 'قصر نماز کا حکم' },
        summary: { ur: 'شرعی مسافر قصر ادا کرے گا۔' },
      },
      adapterOpts
    );
    const worship = adaptWorshipStepForLanguage(
      {
        stepId: 'w-1',
        duaArabic: 'بِسْمِ اللَّهِ',
        stepTitle: { ur: 'وضو کا آغاز', en: 'Begin Wudu' },
        stepInstructions: { ur: 'ہاتھ دھوئیں', en: 'Wash hands' },
        videos: [{ lang: 'ur', r2Key: 'videos/ibadah-guides/wudu_hanafi_ur.mp4' }],
      },
      adapterOpts
    );
    const scan = adaptScannerResultForLanguage(
      {
        barcode: '7290000068787',
        eCodes: ['E471'],
        verdictLabel: { ur: 'مشکوک' },
        fiqhSummary: { ur: 'تحقیق ضروری ہے۔' },
      },
      adapterOpts
    );
    const babyName = adaptBabyNameForLanguage(
      {
        id: 'n-1',
        arabicName: 'زَيْد',
        displayName: { ur: 'زید', en: 'Zayd' },
        meaning: { ur: 'برکت اور اضافہ', en: 'Abundance' },
      },
      adapterOpts
    );

    assert.equal(quran.arabicUthmani.script, 'quran_arabic');
    assert.equal(hadith.arabicText.dir, 'rtl');
    assert.equal(masail.isFallback, false);
    assert.equal(worship.video.resolvedLang, 'ur');
    assert.equal(scan.barcode.ltrLocked, true);
    assert.equal(babyName.defaultJumpRail, 'urdu_alif_yeh');

    // Allow microtask queue to flush any latent rejections
    await new Promise((resolve) => setTimeout(resolve, 15));

    assert.equal(consoleErrors.length, 0, `Expected zero console.error calls offline, got: ${JSON.stringify(consoleErrors)}`);
    assert.equal(unhandledRejections.length, 0, 'Expected zero unhandled promise rejections offline');
  } finally {
    process.off('unhandledRejection', rejectionListener);
    globalThis.fetch = originalFetch;
    console.error = originalConsoleError;
    if (originalNavigatorDesc) {
      Object.defineProperty(globalThis, 'navigator', originalNavigatorDesc);
    }
  }
});
