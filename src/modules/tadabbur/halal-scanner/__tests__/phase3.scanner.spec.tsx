/**
 * Taffarus Tadabbur — Feature #3, Phase 3 Automated Test Suite
 *
 * Verifies all 5 Phase 3 acceptance criteria:
 * 1. Offline E-Codes search (<16ms, E/INS normalization, tier filtering)
 * 2. Offline Boycott Brand search (alias -> parent company, diacritic/punctuation normalization,
 *    category-specific PK & Global alternatives, Not Listed empty state)
 * 3. 5-Card Hanafi Fiqh Guide & LazyOfficialVideoPlayer (0 <video> elements on mount, 1 native R2 <video> on tap while online, 0 when offline)
 *    iframe when opened online, disabled offline pill + 0 iframes offline)
 * 4. Shared EN | اردو toggle & strict RTL/LTR bidi isolation across E-Codes, Brands, and Fiqh Guide
 * 5. Full 4-tab HalalScannerShell wiring with zero passive fetch calls
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BoycottBrandSearchView } from '../components/boycott/BoycottBrandSearchView';
import { ECodesDirectoryView } from '../components/ecodes/ECodesDirectoryView';
import { FiqhHalalGuideView } from '../components/fiqh/FiqhHalalGuideView';
import {
  DEFAULT_SCANNER_R2_BASE_URL,
  LazyOfficialVideoPlayer,
  resolveScannerR2MediaUrl,
} from '../components/fiqh/LazyOfficialVideoPlayer';
import { HalalScannerShell } from '../components/HalalScannerShell';
import { FIQH_HALAL_GUIDE_REGISTRY } from '../data/fiqhHalalGuideRegistry';
import {
  GOLDEN_BOYCOTT_BRANDS,
  GOLDEN_ECODE_ENTRIES,
  GOLDEN_SCANNER_SEED_PACK,
} from '../data/goldenSeedPack';
import {
  countECodesByTier,
  searchBoycottBrands,
  searchECodes,
} from '../search/scannerOfflineSearch';
import { createMemoryScannerStorage } from '../storage/scannerDb';

test('Phase 3 [1]: searchECodes normalizes 471 / e471 / E-471 / INS 471 -> E471 (MASHBOOH) and filters HARAM in <16ms', () => {
  for (const variant of ['471', 'e471', 'E-471', 'INS 471', 'ins-471']) {
    const hits = searchECodes(GOLDEN_ECODE_ENTRIES, variant, 'ALL');
    assert.ok(hits.length > 0, `Expected match for query "${variant}"`);
    assert.equal(hits[0].code, 'E471');
    assert.equal(hits[0].verdict, 'MASHBOOH');
    assert.ok(hits[0].actionNote?.en, 'MASHBOOH E471 must include an actionable check note');
  }

  const haramOnly = searchECodes(GOLDEN_ECODE_ENTRIES, '', 'HARAM');
  assert.ok(haramOnly.length >= 5);
  assert.ok(haramOnly.every((e) => e.verdict === 'HARAM'));
  const haramCodes = new Set(haramOnly.map((e) => e.code));
  assert.ok(haramCodes.has('E120'));
  assert.ok(haramCodes.has('E441'));
  assert.ok(haramCodes.has('E542'));

  const counts = countECodesByTier(GOLDEN_ECODE_ENTRIES);
  assert.equal(counts.ALL, GOLDEN_ECODE_ENTRIES.length);
  assert.equal(counts.HALAL + counts.MASHBOOH + counts.HARAM, counts.ALL);

  // Performance budget: <16ms over 600 E-code rows
  const largeCorpus = Array.from({ length: 600 }, (_, i) => ({
    ...GOLDEN_ECODE_ENTRIES[i % GOLDEN_ECODE_ENTRIES.length],
    code: i < GOLDEN_ECODE_ENTRIES.length ? GOLDEN_ECODE_ENTRIES[i].code : `E${1000 + i}`,
    insNumber: i < GOLDEN_ECODE_ENTRIES.length ? GOLDEN_ECODE_ENTRIES[i].insNumber : String(1000 + i),
  }));
  const t0 = performance.now();
  const perfHits = searchECodes(largeCorpus, 'INS 471', 'ALL');
  const elapsedMs = performance.now() - t0;
  assert.equal(perfHits[0].code, 'E471');
  assert.ok(elapsedMs < 16, `Expected <16ms offline E-code search, got ${elapsedMs.toFixed(2)}ms`);

  // Rendered ECodesDirectoryView contains search input, 4 filter pills, and LTR E-codes
  const html = renderToStaticMarkup(
    React.createElement(ECodesDirectoryView, {
      eCodes: GOLDEN_ECODE_ENTRIES,
      lang: 'en',
      isOnline: true,
    })
  );
  assert.ok(html.includes('ecodes-search-input'));
  assert.ok(html.includes('ecode-filter-all'));
  assert.ok(html.includes('ecode-filter-halal'));
  assert.ok(html.includes('ecode-filter-mashbooh'));
  assert.ok(html.includes('ecode-filter-haram'));
  assert.ok(html.includes('E471'));
  assert.ok(html.includes('INS 471'));
  assert.ok(!html.includes('<video'), 'ECodesDirectoryView must mount 0 <video> tags initially');
  assert.ok(!html.includes('<iframe'), 'ECodesDirectoryView must mount 0 iframes initially');
});

test('Phase 3 [2]: searchBoycottBrands resolves Lay’s -> PepsiCo (potato_chips PK alternatives), diacritics, and Coca-Cola PK/Global alternatives', () => {
  // Lay's / Lays -> PepsiCo -> potato_chips -> Kurleez, Oye Hoye
  for (const q of ['Lays', "Lay's", 'lays']) {
    const hits = searchBoycottBrands(GOLDEN_BOYCOTT_BRANDS, q);
    assert.ok(hits.length > 0, `Expected match for "${q}"`);
    assert.equal(hits[0].company.parentName, 'PepsiCo');
    assert.equal(hits[0].categoryId, 'potato_chips');
    const pkNames = hits[0].localAlternativesPk.map((a) => a.name);
    assert.ok(pkNames.includes('Kurleez'), 'Expected PK chip alternative Kurleez');
    assert.ok(pkNames.includes('Oye Hoye'), 'Expected PK chip alternative Oye Hoye');
    assert.ok(!pkNames.includes('Cola Next'), 'Lay’s must NOT return soda alternatives');
  }

  // Diacritics & punctuation normalization
  const nestleHits = searchBoycottBrands(GOLDEN_BOYCOTT_BRANDS, 'Nestlé');
  assert.equal(nestleHits[0].company.id, 'nestle');

  const lorealHits = searchBoycottBrands(GOLDEN_BOYCOTT_BRANDS, "L'Oréal");
  assert.equal(lorealHits[0].company.id, 'loreal');

  const sevenUpHits = searchBoycottBrands(GOLDEN_BOYCOTT_BRANDS, '7-Up');
  assert.equal(sevenUpHits[0].company.id, 'pepsico');
  assert.equal(sevenUpHits[0].categoryId, 'cola_soda');

  // Coca-Cola -> The Coca-Cola Company -> cola_soda PK + Global alternatives
  const cokeHits = searchBoycottBrands(GOLDEN_BOYCOTT_BRANDS, 'Coca-Cola');
  assert.equal(cokeHits[0].company.parentName, 'The Coca-Cola Company');
  const cokePk = cokeHits[0].localAlternativesPk.map((a) => a.name);
  const cokeGlobal = cokeHits[0].globalAlternatives.map((a) => a.name);
  assert.ok(cokePk.includes('Cola Next'));
  assert.ok(cokePk.includes('Gourmet Cola'));
  assert.ok(cokePk.includes('Pakola'));
  assert.ok(cokePk.includes('Amrat Cola'));
  assert.ok(cokeGlobal.includes('Mecca Cola'));

  // Category chip filter
  const techHits = searchBoycottBrands(GOLDEN_BOYCOTT_BRANDS, '', 'Tech');
  assert.ok(techHits.length >= 1);
  assert.ok(techHits.every((m) => m.company.macroCategory === 'Tech'));

  // Unknown brand -> empty results + Not Listed empty state rendered
  const unknownHits = searchBoycottBrands(GOLDEN_BOYCOTT_BRANDS, 'ZainLocalWaterXYZ999');
  assert.equal(unknownHits.length, 0);

  const emptyHtml = renderToStaticMarkup(
    React.createElement(BoycottBrandSearchView, {
      companies: [],
      lang: 'en',
    })
  );
  assert.ok(emptyHtml.includes('Not Listed in Database'));

  // Full BoycottBrandSearchView renders 6 category chips + AlternativesStrip + Proof Source links
  const brandsHtml = renderToStaticMarkup(
    React.createElement(BoycottBrandSearchView, {
      companies: GOLDEN_BOYCOTT_BRANDS,
      lang: 'en',
    })
  );
  assert.ok(brandsHtml.includes('Food &amp; Drinks'));
  assert.ok(brandsHtml.includes('Household'));
  assert.ok(brandsHtml.includes('Tech'));
  assert.ok(brandsHtml.includes('Apparel'));
  assert.ok(brandsHtml.includes('Fast Food'));
  assert.ok(brandsHtml.includes('Travel &amp; Finance'));
  assert.ok(brandsHtml.includes('Cola Next'));
  assert.ok(brandsHtml.includes('Proof Source'));
});

test('Phase 3 [3]: FiqhHalalGuideView renders all 5 Hanafi guides with 0 initial <video> tags; LazyOfficialVideoPlayer respects online & offline guards', () => {
  const guideHtml = renderToStaticMarkup(
    React.createElement(FiqhHalalGuideView, {
      guides: FIQH_HALAL_GUIDE_REGISTRY,
      lang: 'en',
      isOnline: true,
    })
  );

  // All 5 canonical Hanafi guide cards rendered
  assert.equal(FIQH_HALAL_GUIDE_REGISTRY.length, 5);
  assert.ok(guideHtml.includes('fiqh-guide-card-fiqh_machine_slaughter'));
  assert.ok(guideHtml.includes('fiqh-guide-card-fiqh_seafood_aquatic'));
  assert.ok(guideHtml.includes('fiqh-guide-card-fiqh_gelatin_byproducts'));
  assert.ok(guideHtml.includes('fiqh-guide-card-fiqh_alcohol_medicine_perfume'));
  assert.ok(guideHtml.includes('fiqh-guide-card-fiqh_22_forbidden_parts'));

  // Zero <video> or <iframe> tags mounted initially
  assert.ok(!guideHtml.includes('<video'), 'FiqhHalalGuideView must mount 0 <video> tags on initial render');
  assert.ok(!guideHtml.includes('<iframe'), 'FiqhHalalGuideView must mount 0 iframes on initial render');
  assert.ok(guideHtml.includes('Watch Official Ruling'));
  // Multi-clip switcher pills rendered for Alcohol guide
  assert.ok(guideHtml.includes('clip-pill-alc_perfume'));
  assert.ok(guideHtml.includes('clip-pill-alc_medicine'));
  assert.ok(guideHtml.includes('clip-pill-alc_sanitizer'));

  // Controlled open while online mounts EXACTLY 1 native <video controls playsInline preload="metadata"> pointing to R2
  const openOnlineHtml = renderToStaticMarkup(
    React.createElement(LazyOfficialVideoPlayer, {
      r2Key: 'videos/halal-scanner/gelatin_byproducts_e441.mp4',
      scholarName: 'Darul Ifta Ahlesunnat',
      lang: 'en',
      isOpen: true,
      isOnline: true,
    })
  );
  const videoMatches = openOnlineHtml.match(/<video\b/g) ?? [];
  assert.equal(videoMatches.length, 1);
  assert.ok(!openOnlineHtml.includes('<iframe'));
  assert.ok(openOnlineHtml.includes('preload="metadata"'));
  assert.ok(openOnlineHtml.includes('playsInline') || openOnlineHtml.includes('playsinline'));
  assert.ok(
    openOnlineHtml.includes(
      `${DEFAULT_SCANNER_R2_BASE_URL}/videos/halal-scanner/gelatin_byproducts_e441.mp4`
    )
  );

  // Offline / Airplane Mode renders disabled pill and mounts 0 <video> tags even when isOpen=true
  const offlineHtml = renderToStaticMarkup(
    React.createElement(LazyOfficialVideoPlayer, {
      r2Key: 'videos/halal-scanner/gelatin_byproducts_e441.mp4',
      scholarName: 'Darul Ifta Ahlesunnat',
      lang: 'en',
      isOpen: true,
      isOnline: false,
    })
  );
  assert.ok(offlineHtml.includes('Offline — Video requires internet'));
  assert.ok(offlineHtml.includes('disabled'));
  assert.ok(!offlineHtml.includes('<video'), 'Offline video player must NEVER mount a <video> tag');
  assert.ok(!offlineHtml.includes('<iframe'), 'Offline video player must NEVER mount an iframe');

  // Invalid / traversal R2 keys are rejected
  assert.equal(resolveScannerR2MediaUrl('javascript:alert(1)'), null);
  assert.equal(resolveScannerR2MediaUrl('videos/../secret.mp4'), null);
});

test('Phase 3 [4]: EN | اردو toggle switches E-Codes, Brands, and Fiqh Guide to Urdu with strict RTL/LTR bidi isolation', () => {
  const storage = createMemoryScannerStorage();

  const ecodesUrHtml = renderToStaticMarkup(
    React.createElement(HalalScannerShell, {
      initialTab: 'ecodes',
      initialLang: 'ur',
      pack: GOLDEN_SCANNER_SEED_PACK,
      storage,
      isOnline: true,
    })
  );
  assert.ok(ecodesUrHtml.includes('data-lang="ur"'));
  assert.ok(ecodesUrHtml.includes('dir="rtl" lang="ur"'));
  assert.ok(ecodesUrHtml.includes('کارمین / کوچینیل'));
  // E-code identifiers remain strictly LTR
  assert.ok(ecodesUrHtml.includes('class="hs-ecode-codes" dir="ltr"'));

  const brandsUrHtml = renderToStaticMarkup(
    React.createElement(HalalScannerShell, {
      initialTab: 'brands',
      initialLang: 'ur',
      pack: GOLDEN_SCANNER_SEED_PACK,
      storage,
    })
  );
  assert.ok(brandsUrHtml.includes('dir="rtl" lang="ur"'));
  assert.ok(brandsUrHtml.includes('مقامی متبادل (پاکستان)'));
  assert.ok(brandsUrHtml.includes('Cola Next'));

  const fiqhUrHtml = renderToStaticMarkup(
    React.createElement(HalalScannerShell, {
      initialTab: 'fiqh_guide',
      initialLang: 'ur',
      pack: GOLDEN_SCANNER_SEED_PACK,
      storage,
      isOnline: true,
    })
  );
  assert.ok(fiqhUrHtml.includes('dir="rtl" lang="ur"'));
  assert.ok(fiqhUrHtml.includes('مشینی ذبح اور پیک شدہ گوشت'));
  assert.ok(fiqhUrHtml.includes('حلال ذبیحہ جانور کے 22 حرام و ناجائز اجزاء'));
});

test('Phase 3 [5]: Full 4-tab HalalScannerShell renders Scan, E-Codes, Brands, Fiqh Guide cleanly with ZERO passive fetch calls', () => {
  let fetchCalls = 0;
  const origFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    fetchCalls++;
    throw new Error('Passive fetch should never be invoked');
  }) as typeof fetch;

  try {
    const storage = createMemoryScannerStorage();
    for (const tab of ['scan', 'ecodes', 'brands', 'fiqh_guide'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(HalalScannerShell, {
          initialTab: tab,
          pack: GOLDEN_SCANNER_SEED_PACK,
          storage,
          isOnline: true,
        })
      );
      assert.ok(html.includes('scanner-tab-scan'));
      assert.ok(html.includes('scanner-tab-ecodes'));
      assert.ok(html.includes('scanner-tab-brands'));
      assert.ok(html.includes('scanner-tab-fiqh_guide'));
      assert.ok(html.includes('scanner-lang-toggle'));
      assert.ok(!html.includes('<iframe'), `Tab "${tab}" must mount 0 iframes on initial render`);
    }
    assert.equal(fetchCalls, 0, 'Zero passive fetch calls allowed across all 4 tabs');
  } finally {
    globalThis.fetch = origFetch;
  }
});
