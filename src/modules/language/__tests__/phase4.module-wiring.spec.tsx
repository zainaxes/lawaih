/**
 * Taffarus Internationalization & Script Isolation Engine — Phase 4 Integration Test Suite
 * (`src/modules/language/__tests__/phase4.module-wiring.spec.tsx`)
 *
 * Verifies:
 *  1. Ephemeral Override Isolation via `ContentLanguageOverridePill` (global `contentLanguage` untouched)
 *  2. Global Settings Priority Sync (changing global `contentLanguage` clears stale per-screen override)
 *  3. Lazy R2 Secondary Pack Rule (zero fetch on mount, fetch once on override, deduped across toggles)
 *  4. All 6 Module Adapters across the 4-Matrix (`EN/UR`, `UR/UR`, `EN/EN`, `UR/EN`)
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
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
  createModuleContentLanguageController,
  useModuleContentLanguage,
  type ModuleContentLanguageResult,
} from '../hooks/useModuleContentLanguage';
import { createMemoryLanguageStorage } from '../storage/languagePersistence';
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
  if (el.props && el.props.children !== undefined) {
    return findByTestId(el.props.children, testId);
  }
  return null;
}

function renderHookSnapshot(
  store: LanguageStoreInstance,
  moduleId?: string
): ModuleContentLanguageResult {
  let latest: ModuleContentLanguageResult | null = null;
  function Probe(): React.ReactElement | null {
    latest = useModuleContentLanguage({ moduleId });
    return null;
  }

  renderToStaticMarkup(
    React.createElement(LanguageProvider, {
      store,
      children: React.createElement(Probe),
    })
  );

  assert.ok(latest, 'Hook must produce a result');
  return latest;
}

// ---------------------------------------------------------------------------
// Test 1: Ephemeral Override Isolation via ContentLanguageOverridePill
// ---------------------------------------------------------------------------
test('1. Ephemeral Override Isolation: ContentLanguageOverridePill switches screen activeLang without mutating global contentLanguage', () => {
  const store = createLanguageStore({
    webStorage: createMemoryLanguageStorage(),
    initialState: {
      appLanguage: 'en',
      contentLanguage: 'ur',
      hasCompletedLanguageOnboarding: true,
    },
  });

  const controller = createModuleContentLanguageController(
    store.getState().contentLanguage,
    { moduleId: 'quran', badgeLanguage: store.getState().appLanguage }
  );

  // Render default (un-overridden) pill
  const defaultPillEl = ContentLanguageOverridePill({
    activeLang: controller.getSnapshot().activeLang,
    globalContentLang: store.getState().contentLanguage,
    onSelectOverride: (lang) => controller.setScreenOverride(lang),
    onResetOverride: () => controller.resetOverride(),
  }) as React.ReactElement<AnyElementProps>;

  const defaultHtml = renderToStaticMarkup(
    React.createElement(LanguageProvider, {
      store,
      children: defaultPillEl,
    })
  );

  assert.ok(defaultHtml.includes('data-active-lang="ur"'));
  assert.ok(defaultHtml.includes('data-global-lang="ur"'));
  assert.ok(defaultHtml.includes('data-overridden="false"'));
  assert.ok(defaultHtml.includes('border:1px solid #242528'));
  assert.ok(!defaultHtml.includes('content-lang-override-pill-reset'));

  // Nastaleeq anti-clipping guarantees inside quiet override pill
  assert.ok(defaultHtml.includes('Noto Nastaliq Urdu'));
  assert.ok(defaultHtml.includes('overflow:visible'));
  assert.ok(defaultHtml.includes('letter-spacing:0'));
  assert.ok(defaultHtml.includes('min-height:32px'));

  // Tap 'en' option on the pill -> ephemeral override to English
  const enButton = findByTestId(defaultPillEl, 'content-lang-override-pill-option-en');
  assert.ok(enButton, 'English option button must exist');
  enButton.props.onClick!();

  // Screen activeLang flipped to 'en', while global store contentLanguage remained strictly 'ur'
  assert.equal(controller.getSnapshot().activeLang, 'en');
  assert.equal(controller.getSnapshot().isOverridden, true);
  assert.equal(
    store.getState().contentLanguage,
    'ur',
    'Global contentLanguage in LanguageStore MUST NEVER be mutated by per-screen pill'
  );

  // Re-render pill in overridden state: Ceramic Teal border (#348888) + 1-tap reset button appear
  const overriddenPillEl = ContentLanguageOverridePill({
    activeLang: controller.getSnapshot().activeLang,
    globalContentLang: store.getState().contentLanguage,
    onSelectOverride: (lang) => controller.setScreenOverride(lang),
    onResetOverride: () => controller.resetOverride(),
  }) as React.ReactElement<AnyElementProps>;

  const overriddenHtml = renderToStaticMarkup(
    React.createElement(LanguageProvider, {
      store,
      children: overriddenPillEl,
    })
  );

  assert.ok(overriddenHtml.includes('data-active-lang="en"'));
  assert.ok(overriddenHtml.includes('data-overridden="true"'));
  assert.ok(overriddenHtml.includes('border:1px solid #348888'));
  assert.ok(overriddenHtml.includes('data-testid="content-lang-override-pill-reset"'));

  // Tap reset button -> restores default 'ur' cleanly
  const resetBtn = findByTestId(overriddenPillEl, 'content-lang-override-pill-reset');
  assert.ok(resetBtn, 'Reset button must appear when overridden');
  resetBtn.props.onClick!();

  assert.equal(controller.getSnapshot().activeLang, 'ur');
  assert.equal(controller.getSnapshot().isOverridden, false);
  assert.equal(store.getState().contentLanguage, 'ur');
});

// ---------------------------------------------------------------------------
// Test 2: Global Settings Priority Sync
// ---------------------------------------------------------------------------
test('2. Global Settings Priority Sync: changing global contentLanguage clears stale per-screen screenOverride', () => {
  const store = createLanguageStore({
    webStorage: createMemoryLanguageStorage(),
    initialState: {
      appLanguage: 'en',
      contentLanguage: 'ur',
      hasCompletedLanguageOnboarding: true,
    },
  });

  const controller = createModuleContentLanguageController(
    store.getState().contentLanguage,
    { moduleId: 'hadith' }
  );

  // User sets temporary screen override to English while global is Urdu
  controller.setScreenOverride('en');
  assert.equal(controller.getSnapshot().activeLang, 'en');
  assert.equal(controller.getSnapshot().isOverridden, true);

  // User opens Settings and updates global contentLanguage to 'en', then switches to 'ur'
  store.setContentLanguage('en');
  controller.syncGlobalContentLang(store.getState().contentLanguage);
  assert.equal(controller.getSnapshot().globalContentLang, 'en');
  assert.equal(controller.getSnapshot().screenOverride, null);
  assert.equal(controller.getSnapshot().isOverridden, false);
  assert.equal(controller.getSnapshot().activeLang, 'en');

  // When overridden to a third language ('ar') while global is 'en', changing global
  // to 'ur' in Settings immediately clears the stale 'ar' override so the screen follows 'ur'
  controller.setScreenOverride('ar');
  assert.equal(controller.getSnapshot().isOverridden, true);
  assert.equal(controller.getSnapshot().activeLang, 'ar');

  store.setContentLanguage('ur');
  controller.syncGlobalContentLang(store.getState().contentLanguage);
  assert.equal(controller.getSnapshot().screenOverride, null);
  assert.equal(controller.getSnapshot().isOverridden, false);
  assert.equal(controller.getSnapshot().activeLang, 'ur');

  // Verify live React hook `useModuleContentLanguage` reflects store changes cleanly
  store.setContentLanguage('ur');
  const hookUr = renderHookSnapshot(store, 'hadith');
  assert.equal(hookUr.globalContentLang, 'ur');
  assert.equal(hookUr.activeLang, 'ur');
  assert.equal(hookUr.isOverridden, false);

  store.setContentLanguage('en');
  const hookEn = renderHookSnapshot(store, 'hadith');
  assert.equal(hookEn.globalContentLang, 'en');
  assert.equal(hookEn.activeLang, 'en');
  assert.equal(hookEn.isOverridden, false);
});

// ---------------------------------------------------------------------------
// Test 3: Lazy R2 Secondary Pack Rule
// ---------------------------------------------------------------------------
test('3. Lazy R2 Secondary Pack Rule: zero fetch on initial default mount, fetches once on override, dedupes toggles', async () => {
  const manifest: R2ManifestPackEntry[] = [
    {
      id: 'quran-arabic-universal',
      key: 'packs/quran/arabic_uthmani.json.gz',
      module: 'quran',
      lang: 'universal',
      version: '1.0.0',
      bytes: 420_000,
    },
    {
      id: 'quran-ur-kanzuliman',
      key: 'packs/quran/ur_kanzuliman.json.gz',
      module: 'quran',
      lang: 'ur',
      version: '1.0.0',
      bytes: 310_000,
    },
    {
      id: 'quran-en-sahih',
      key: 'packs/quran/en_translation.json.gz',
      module: 'quran',
      lang: 'en',
      version: '1.0.0',
      bytes: 295_000,
    },
    {
      id: 'hadith-en-pack',
      key: 'packs/hadith/en_bukhari.json.gz',
      module: 'hadith',
      lang: 'en',
      version: '1.0.0',
      bytes: 510_000,
    },
  ];

  const fetchedBatches: Array<{ lang: ContentLanguageCode; keys: string[] }> = [];
  const onFetchPack = async (
    packs: R2ManifestPackEntry[],
    overrideLang: ContentLanguageCode
  ) => {
    fetchedBatches.push({
      lang: overrideLang,
      keys: packs.map((p) => p.key),
    });
  };

  const controller = createModuleContentLanguageController('ur', { moduleId: 'quran' });

  // 1. Initial default mount (no override): MUST NOT fetch anything
  const mountResult = await controller.loadOverridePackIfNeeded(manifest, onFetchPack);
  assert.equal(mountResult.didFetch, false);
  assert.deepEqual(mountResult.packs, []);
  assert.equal(fetchedBatches.length, 0);

  // 2. Explicit screen override to 'en': fetches ONLY quran 'en' pack ONCE
  controller.setScreenOverride('en');
  const firstOverrideResult = await controller.loadOverridePackIfNeeded(manifest, onFetchPack);
  assert.equal(firstOverrideResult.didFetch, true);
  assert.equal(firstOverrideResult.lang, 'en');
  assert.equal(fetchedBatches.length, 1);
  assert.deepEqual(fetchedBatches[0], {
    lang: 'en',
    keys: ['packs/quran/en_translation.json.gz'],
  });

  // 3. Repeated calls & toggle back-and-forth NEVER re-fetch 'en'
  const secondCall = await controller.loadOverridePackIfNeeded(manifest, onFetchPack);
  assert.equal(secondCall.didFetch, false);
  assert.equal(fetchedBatches.length, 1);

  controller.resetOverride();
  const afterReset = await controller.loadOverridePackIfNeeded(manifest, onFetchPack);
  assert.equal(afterReset.didFetch, false);
  assert.equal(fetchedBatches.length, 1);

  controller.setScreenOverride('en');
  const reOverrideCall = await controller.loadOverridePackIfNeeded(manifest, onFetchPack);
  assert.equal(reOverrideCall.didFetch, false);
  assert.equal(fetchedBatches.length, 1);

  // Also verify React hook's `loadOverridePackIfNeeded` no-ops on default mount
  const store = createLanguageStore({
    webStorage: createMemoryLanguageStorage(),
    initialState: {
      appLanguage: 'en',
      contentLanguage: 'ur',
      hasCompletedLanguageOnboarding: true,
    },
  });
  const hook = renderHookSnapshot(store, 'quran');
  const hookMountResult = await hook.loadOverridePackIfNeeded(manifest, onFetchPack);
  assert.equal(hookMountResult.didFetch, false);
  assert.equal(fetchedBatches.length, 1);
});

// ---------------------------------------------------------------------------
// Test 4: All 6 Module Adapters Verified Across the 4-Matrix
// ---------------------------------------------------------------------------
test('4. All 6 Module Adapters enforce script isolation, fallback badges, video priority, LTR locks & jump rail across EN/UR, UR/UR, EN/EN, UR/EN', () => {
  const matrix: ReadonlyArray<{ appLang: AppLanguageCode; contentLang: ContentLanguageCode }> = [
    { appLang: 'en', contentLang: 'ur' },
    { appLang: 'ur', contentLang: 'ur' },
    { appLang: 'en', contentLang: 'en' },
    { appLang: 'ur', contentLang: 'en' },
  ];

  // Sample domain records for all 6 Taffarus modules
  const sampleAyah = {
    surahNumber: 1,
    ayahNumber: 2,
    arabicUthmani: 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ',
    translation: {
      ur: 'سب خوبیاں اللہ کو جو مالک سارے جہان والوں کا',
      en: 'All praise belongs to Allah, Lord of all the worlds.',
    },
    tafseer: {
      ur: 'تفسیر خزائن العرفان: حمد صرف اللہ تعالیٰ کے لیے خاص ہے۔',
      en: 'Classical commentary: Complete praise belongs solely to Allah.',
    },
    translatorName: {
      ur: 'کنز الایمان',
      en: 'Kanz-ul-Iman (English)',
    },
  };

  const sampleUrduOnlyHadith = {
    id: 'hadith-niyyah-1',
    referenceNumber: 'Sahih al-Bukhari 1',
    arabicText: 'إِنَّمَا الْأَعْمَالُ بِالنِّيَّاتِ',
    translation: {
      ur: 'اعمال کا دارومدار نیتوں پر ہے۔',
    },
    chapterTitle: {
      ur: 'وحی کا بیان',
      en: 'Book of Revelation',
    },
    bookTitle: {
      ur: 'صحیح بخاری',
      en: 'Sahih al-Bukhari',
    },
    gradingNote: {
      ur: 'صحیح',
      en: 'Sahih (Authentic)',
    },
  };

  const sampleUrduOnlyFatwa = {
    id: 'masail-bahar-401',
    fatwaReference: 'Bahar-e-Shariat Vol. 1, Part 2',
    questionTitle: {
      ur: 'مسافر کے لیے قصر نماز کا حکم کیا ہے؟',
    },
    summary: {
      ur: 'شرعی مسافر چار رکعت والی فرض نماز کو دو رکعت قصر ادا کرے گا۔',
    },
    categoryLabel: {
      ur: 'نماز',
      en: 'Salah',
    },
    bookEdition: {
      ur: 'بہارِ شریعت',
    },
  };

  const sampleWorshipStep = {
    stepId: 'wudu-step-1',
    stepNumber: 1,
    duaArabic: 'بِسْمِ اللَّهِ الْعَظِيمِ وَالْحَمْدُ لِلَّهِ عَلَى دِينِ الْإِسْلَامِ',
    transliteration: 'Bismillahil-Azeem wal-hamdulillahi ala deenil-Islam',
    stepTitle: {
      ur: 'وضو کا آغاز بسم اللہ سے کریں',
      en: 'Begin Wudu with Bismillah',
    },
    stepInstructions: {
      ur: 'دونوں ہاتھ گٹوں تک تین مرتبہ دھوئیں۔',
      en: 'Wash both hands up to the wrists three times.',
    },
    duaMeaning: {
      ur: 'عظمت والے اللہ کے نام سے اور دینِ اسلام پر اللہ کا شکر ہے۔',
      en: 'In the name of Allah the Supreme, and all praise is for Allah upon Islam.',
    },
    videos: [
      { lang: 'en' as const, r2Key: 'videos/ibadah-guides/wudu_hanafi_en.mp4' },
      { lang: 'ur' as const, r2Key: 'videos/ibadah-guides/wudu_hanafi_ur.mp4' },
    ],
  };

  const sampleScannerResult = {
    barcode: '7290000068787',
    eCodes: ['E471', 'E120'],
    verdictLabel: {
      ur: 'مشکوک / بائیکاٹ لسٹ میں شامل',
      en: 'Doubtful / On Boycott List',
    },
    fiqhSummary: {
      ur: 'E471 حیوانی یا نباتاتی ذرائع سے حاصل ہو سکتا ہے؛ تصدیق لازم ہے۔',
      en: 'E471 may derive from animal or plant fats; source verification is required.',
    },
    boycottReason: {
      ur: 'مستند فہرست کے مطابق کمپنی بائیکاٹ لسٹ میں درج ہے۔',
      en: 'Documented on verified boycott registry with primary citations.',
    },
    alternativesNote: {
      ur: 'مقامی حلال متبادل دستیاب ہیں۔',
      en: 'Verified local Halal alternatives are available.',
    },
  };

  const sampleBabyName = {
    id: 'name-zayd',
    arabicName: 'زَيْد',
    displayName: {
      ur: 'زید',
      en: 'Zayd',
    },
    meaning: {
      ur: 'اضافہ، برکت اور فراوانی',
      en: 'Growth, abundance, and blessing',
    },
    originLabel: {
      ur: 'عربی',
      en: 'Arabic',
    },
    tierLabel: {
      ur: 'صحابیِ رسول ﷺ',
      en: 'Companion (Sahabi)',
    },
    shortBio: {
      ur: 'حضرت زید بن حارثہ رضی اللہ عنہ واحد صحابی ہیں جن کا نام قرآن میں آیا ہے۔',
      en: 'Zayd ibn Harithah (RA) is the only Companion mentioned by name in the Quran.',
    },
    ahkamVideos: [
      { lang: 'en' as const, r2Key: 'videos/baby-names/aqiqah_sunnah_en.mp4' },
      { lang: 'ur' as const, r2Key: 'videos/baby-names/aqiqah_sunnah_ur.mp4' },
    ],
  };

  for (const { contentLang } of matrix) {
    const opts = { activeLang: contentLang, globalContentLang: contentLang };

    // 1. Quran Adapter
    const quran = adaptQuranAyahForLanguage(sampleAyah, opts);
    assert.equal(quran.arabicUthmani.script, 'quran_arabic');
    assert.equal(quran.arabicUthmani.dir, 'rtl');
    assert.ok(
      !quran.arabicUthmani.typography.fontFamily.includes('Noto Nastaliq Urdu'),
      'Quran Arabic must NEVER inherit Noto Nastaliq Urdu'
    );
    if (contentLang === 'ur') {
      assert.equal(quran.translation.text, sampleAyah.translation.ur);
      assert.equal(quran.translation.dir, 'rtl');
      assert.equal(quran.translation.script, 'urdu_nastaleeq');
      assert.equal(quran.translation.isFallback, false);
    } else {
      assert.equal(quran.translation.text, sampleAyah.translation.en);
      assert.equal(quran.translation.dir, 'ltr');
      assert.equal(quran.translation.script, 'latin_ui');
      assert.equal(quran.translation.isFallback, false);
    }

    // 2. Hadith Adapter (Urdu-only translation fallback in English mode)
    const hadith = adaptHadithForLanguage(sampleUrduOnlyHadith, opts);
    assert.equal(hadith.arabicText.dir, 'rtl');
    assert.equal(hadith.arabicText.script, 'quran_arabic');
    if (contentLang === 'en') {
      assert.equal(hadith.isFallback, true);
      assert.equal(hadith.fallbackBadge, 'اردو');
      assert.equal(hadith.translation.text, sampleUrduOnlyHadith.translation.ur);
      assert.equal(hadith.translation.dir, 'rtl');
      assert.equal(hadith.chapterTitle?.text, 'Book of Revelation');
    } else {
      assert.equal(hadith.isFallback, false);
      assert.equal(hadith.fallbackBadge, null);
      assert.equal(hadith.chapterTitle?.text, 'وحی کا بیان');
    }

    // 3. Masail Adapter (Classical Urdu Fatwa viewed in English mode emits fallbackBadge: 'اردو')
    const masail = adaptMasailForLanguage(sampleUrduOnlyFatwa, opts);
    if (contentLang === 'en') {
      assert.equal(masail.isFallback, true);
      assert.equal(masail.fallbackBadge, 'اردو');
      assert.equal(masail.questionTitle.text, sampleUrduOnlyFatwa.questionTitle.ur);
      assert.equal(masail.bookEdition?.fallbackBadge, 'اردو');
      assert.equal(masail.categoryLabel?.text, 'Salah');
    } else {
      assert.equal(masail.isFallback, false);
      assert.equal(masail.fallbackBadge, null);
      assert.equal(masail.questionTitle.dir, 'rtl');
      assert.equal(masail.bookEdition?.text, 'بہارِ شریعت');
    }

    // 4. Worship Guide Adapter (R2 video priority + transliteration toggle)
    const worship = adaptWorshipStepForLanguage(sampleWorshipStep, opts);
    assert.equal(worship.duaArabic?.script, 'quran_arabic');
    assert.equal(worship.duaArabic?.dir, 'rtl');
    if (contentLang === 'ur') {
      assert.equal(worship.video.video?.r2Key, 'videos/ibadah-guides/wudu_hanafi_ur.mp4');
      assert.equal(worship.video.resolvedLang, 'ur');
      assert.equal(worship.showTransliteration, false);
      assert.equal(worship.transliteration, null);
    } else {
      assert.equal(worship.video.video?.r2Key, 'videos/ibadah-guides/wudu_hanafi_en.mp4');
      assert.equal(worship.video.resolvedLang, 'en');
      assert.equal(worship.showTransliteration, true);
      assert.equal(worship.transliteration, sampleWorshipStep.transliteration);
    }

    // 5. Halal & Boycott Scanner Adapter (LTR-locked barcode & E-codes)
    const scan = adaptScannerResultForLanguage(sampleScannerResult, opts);
    assert.equal(scan.barcode.value, '7290000068787');
    assert.equal(scan.barcode.ltrLocked, true);
    assert.equal(scan.barcode.dir, 'ltr');
    assert.equal(scan.barcode.script, 'latin_ui');
    assert.equal(scan.eCodes.length, 2);
    for (const eCode of scan.eCodes) {
      assert.equal(eCode.ltrLocked, true);
      assert.equal(eCode.dir, 'ltr');
      assert.equal(eCode.script, 'latin_ui');
      assert.ok(!eCode.typography.fontFamily.includes('Noto Nastaliq Urdu'));
    }
    if (contentLang === 'ur') {
      assert.equal(scan.fiqhSummary.dir, 'rtl');
      assert.equal(scan.fiqhSummary.script, 'urdu_nastaleeq');
      assert.equal(scan.fiqhSummary.typography.letterSpacing, 0);
      assert.equal(scan.fiqhSummary.typography.overflow, 'visible');
      assert.ok(scan.fiqhSummary.typography.fontFamily.includes('Noto Nastaliq Urdu'));
    } else {
      assert.equal(scan.fiqhSummary.dir, 'ltr');
      assert.equal(scan.fiqhSummary.script, 'latin_ui');
    }

    // 6. Baby Names Adapter (Default Jump Rail + Ahkam R2 Video)
    const name = adaptBabyNameForLanguage(sampleBabyName, opts);
    assert.equal(name.arabicName.dir, 'rtl');
    assert.equal(name.arabicName.script, 'quran_arabic');
    if (contentLang === 'ur') {
      assert.equal(name.defaultJumpRail, 'urdu_alif_yeh');
      assert.equal(name.displayName.text, 'زید');
      assert.equal(name.ahkamVideo.video?.r2Key, 'videos/baby-names/aqiqah_sunnah_ur.mp4');
    } else {
      assert.equal(name.defaultJumpRail, 'latin_az');
      assert.equal(name.displayName.text, 'Zayd');
      assert.equal(name.ahkamVideo.video?.r2Key, 'videos/baby-names/aqiqah_sunnah_en.mp4');
    }
  }
});
