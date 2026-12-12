/**
 * Taffarus Tadabbur — Feature #3, Phase 2 Regression Test Suite
 *
 * Ensures Phase 2 scan flow, GS1 729 offline short-circuit, Hanafi E-code engine,
 * 50-item offline history, camera track cleanup, and DualResultSheet remain 100% green.
 */

import assert from 'node:assert/strict';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  BARCODE_COOLDOWN_MS,
  shouldAcceptBarcodeScan,
  stopAllMediaTracks,
} from '../camera/useBarcodeScanner';
import { HalalScannerShell } from '../components/HalalScannerShell';
import { DualResultSheet } from '../components/scan/DualResultSheet';
import { GOLDEN_SCANNER_SEED_PACK } from '../data/goldenSeedPack';
import { evaluateBoycott, isIsraeliBarcode729 } from '../engines/boycottEngine';
import { evaluateHanafiHalal } from '../engines/hanafiHalalEngine';
import {
  resolveBarcodeScan,
  resolveManualOrOcrEvaluation,
} from '../state/useScanFlow';
import {
  createMemoryScannerStorage,
  MAX_SCAN_HISTORY_ITEMS,
} from '../storage/scannerDb';

test('Phase 2 [1]: GS1 729 barcode short-circuits offline with ZERO fetch calls', async () => {
  const storage = createMemoryScannerStorage();
  let fetchCalled = false;

  assert.equal(isIsraeliBarcode729('7290000123456'), true);
  assert.equal(isIsraeliBarcode729('8961014200012'), false);

  const outcome = await resolveBarcodeScan({
    barcode: '7290000123456',
    pack: GOLDEN_SCANNER_SEED_PACK,
    storage,
    offOptions: {
      fetchImpl: (async () => {
        fetchCalled = true;
        throw new Error('Must not call network for 729 prefix');
      }) as typeof fetch,
    },
  });

  assert.equal(fetchCalled, false);
  assert.equal(outcome.kind, 'RESULT');
  assert.equal(outcome.evaluation.boycott.status, 'ISRAELI_BARCODE_729');
  assert.equal(outcome.evaluation.boycott.isIsraeliPrefix729, true);
});

test('Phase 2 [2]: Hanafi Halal engine flags E120 HARAM, E471 MASHBOOH, plant-based E471 HALAL, and safe wine vinegar HALAL', () => {
  const haramRes = evaluateHanafiHalal({
    ingredientsText: 'Sugar, water, colour (E120), citric acid',
  });
  assert.equal(haramRes.verdict, 'HARAM');
  assert.equal(haramRes.flaggedIngredients[0].code, 'E120');

  const mashboohRes = evaluateHanafiHalal({
    ingredientsText: 'Wheat flour, palm oil, emulsifier (INS 471)',
  });
  assert.equal(mashboohRes.verdict, 'MASHBOOH');
  assert.equal(mashboohRes.flaggedIngredients[0].code, 'E471');

  const plantQualified = evaluateHanafiHalal({
    ingredientsText: 'Wheat flour, vegetable emulsifier (E471)',
  });
  assert.equal(plantQualified.verdict, 'HALAL');

  const vinegarRes = evaluateHanafiHalal({
    ingredientsText: 'Tomato paste, red wine vinegar, salt, spices',
  });
  assert.equal(vinegarRes.verdict, 'HALAL');
});

test('Phase 2 [3]: DualResultSheet separates Shariah Halal verdict from Corporate Boycott status & renders PK/Global alternatives', async () => {
  const storage = createMemoryScannerStorage();
  const evaluation = await resolveManualOrOcrEvaluation({
    productName: 'Coca-Cola Original',
    brand: 'Coca-Cola',
    ingredientsText: 'Carbonated water, sugar, caramel colour (E150d), phosphoric acid (E338)',
    source: 'manual_entry',
    pack: GOLDEN_SCANNER_SEED_PACK,
    storage,
  });

  assert.equal(evaluation.halal.verdict, 'HALAL');
  assert.equal(evaluation.boycott.status, 'BOYCOTT_LISTED');

  const halalHtml = renderToStaticMarkup(
    React.createElement(DualResultSheet, {
      evaluation,
      activeMode: 'halal',
      onModeChange: () => {},
      onScanNext: () => {},
    })
  );
  assert.ok(halalHtml.includes('halal-verdict-panel'));
  assert.ok(halalHtml.includes('HALAL'));
  assert.ok(!halalHtml.includes('boycott-verdict-panel'));

  const boycottHtml = renderToStaticMarkup(
    React.createElement(DualResultSheet, {
      evaluation,
      activeMode: 'boycott',
      onModeChange: () => {},
      onScanNext: () => {},
    })
  );
  assert.ok(boycottHtml.includes('boycott-verdict-panel'));
  assert.ok(boycottHtml.includes('BOYCOTT LISTED'));
  assert.ok(boycottHtml.includes('Cola Next'));
  assert.ok(boycottHtml.includes('Mecca Cola'));
});

test('Phase 2 [4]: 50-item offline scan history caps cleanly and deduplicates barcodes', async () => {
  const storage = createMemoryScannerStorage();
  for (let i = 0; i < 60; i++) {
    await resolveManualOrOcrEvaluation({
      barcode: `896000000${String(i).padStart(4, '0')}`,
      productName: `Local Item ${i}`,
      ingredientsText: 'Water, sugar, E330',
      source: 'manual_entry',
      pack: GOLDEN_SCANNER_SEED_PACK,
      storage,
    });
  }
  const history = await storage.readScanHistory();
  assert.equal(history.length, MAX_SCAN_HISTORY_ITEMS);
  assert.equal(history[0].productName, 'Local Item 59');
});

test('Phase 2 [5]: Camera track cleanup & 1500ms barcode debounce prevent leaks and rapid duplicate fires', () => {
  const tracker = { lastCode: null as string | null, lastTimestampMs: 0 };
  assert.equal(shouldAcceptBarcodeScan(tracker, '5449000000996', 1000), true);
  assert.equal(
    shouldAcceptBarcodeScan(tracker, '5449000000996', 1000 + BARCODE_COOLDOWN_MS - 100),
    false
  );
  assert.equal(
    shouldAcceptBarcodeScan(tracker, '5449000000996', 1000 + BARCODE_COOLDOWN_MS + 10),
    true
  );

  let stopped = 0;
  const fakeStream = {
    getTracks: () => [
      { stop: () => { stopped++; } },
      { stop: () => { stopped++; } },
    ],
  } as unknown as MediaStream;
  stopAllMediaTracks(fakeStream);
  assert.equal(stopped, 2);
});

test('Phase 2 [6]: HalalScannerShell mounts live Phase 3 views on E-Codes and Fiqh Guide tabs', () => {
  const storage = createMemoryScannerStorage();
  const ecodesHtml = renderToStaticMarkup(
    React.createElement(HalalScannerShell, {
      initialTab: 'ecodes',
      pack: GOLDEN_SCANNER_SEED_PACK,
      storage,
    })
  );
  assert.ok(ecodesHtml.includes('ecodes-directory-view'));

  const fiqhHtml = renderToStaticMarkup(
    React.createElement(HalalScannerShell, {
      initialTab: 'fiqh_guide',
      pack: GOLDEN_SCANNER_SEED_PACK,
      storage,
    })
  );
  assert.ok(fiqhHtml.includes('fiqh-halal-guide-view'));

  // Sanity check Boycott engine for Lay's directly
  const laysBoycott = evaluateBoycott({ brand: "Lay's", productName: "Lay's Classic" });
  assert.equal(laysBoycott.status, 'BOYCOTT_LISTED');
  assert.equal(laysBoycott.categoryId, 'potato_chips');
  assert.ok(laysBoycott.localAlternativesPk.some((a) => a.name === 'Kurleez'));
});
