/**
 * Taffarus Tadabbur — Feature #3, Phase 4: Production Release Gate Test Suite
 *
 * Enforces all 5 Phase 4 release invariants deterministically:
 * 1. TechForPalestine CSV importer parses cited rows & drops malformed/uncited rows cleanly.
 * 2. R2 Pack Compiler + Audit CLI reject poisoned shards, enforce Darul Ifta precedence,
 *    and emit a SHA-256 verified manifest under the 1.2 MB gzip cap.
 * 3. Stress benchmark: 1,500 brands + 400 E-codes search < 16ms/query, dual evaluation < 10ms,
 *    and virtualized directories cap mounted rows <= 18 for 60fps Android scrolling.
 * 4. ScannerErrorBoundary catches crashes, renders recovery UI, and purges `lawaih_tadabbur_scanner_v1`.
 * 5. Full Airplane-Mode round-trip (`fetch` rejected + `navigator.onLine = false`) passes across
 *    all 4 tabs, GS1 729 scan, manual check, and ScanHistorySheet with 0 console errors & 0 unhandled rejections.
 */

import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { auditScannerPack } from '../../../../../scripts/halal-scanner/auditScannerPack';
import {
  buildScannerPack,
  MAX_PACK_GZIP_BYTES,
} from '../../../../../scripts/halal-scanner/buildScannerPack';
import {
  BoycottCategoryId,
  importTechForPalestineCsvText,
} from '../../../../../scripts/halal-scanner/importTechForPalestineCsv';
import {
  BoycottBrandSearchView,
  BRANDS_MAX_MOUNTED_CARDS,
  computeBrandsWindow,
} from '../components/boycott/BoycottBrandSearchView';
import {
  computeECodesWindow,
  ECODES_MAX_MOUNTED_ROWS,
  ECodesDirectoryView,
} from '../components/ecodes/ECodesDirectoryView';
import { HalalScannerShell } from '../components/HalalScannerShell';
import { ScanHistorySheet } from '../components/scan/ScanHistorySheet';
import {
  purgeScannerIndexedDbCaches,
  SCANNER_RELEASE_DB_NAME,
  ScannerErrorBoundary,
} from '../components/ScannerErrorBoundary';
import {
  GOLDEN_BOYCOTT_BRANDS,
  GOLDEN_ECODE_ENTRIES,
  GOLDEN_SCANNER_SEED_PACK,
} from '../data/goldenSeedPack';
import { evaluateBoycott } from '../engines/boycottEngine';
import { evaluateHanafiHalal } from '../engines/hanafiHalalEngine';
import {
  searchBoycottBrands,
  searchECodes,
} from '../search/scannerOfflineSearch';
import {
  resolveBarcodeScan,
  resolveManualOrOcrEvaluation,
} from '../state/useScanFlow';
import { createMemoryScannerStorage } from '../storage/scannerDb';
import type {
  BoycottBrandRecord,
  ECodeEntry,
} from '../types/scanner.types';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('Phase 4 [1]: importTechForPalestineCsv parses valid cited CSV rows and drops malformed/uncited rows cleanly', () => {
  const sampleCsv = [
    'name,parent_company,aliases,category,reason,proof_url',
    '"SodaStream","PepsiCo","sodastream|soda stream","Soft Drinks, Beverage","Acquired by PepsiCo; historical settlement factory.","https://bdsmovement.net/sodastream"',
    '"Sabra","Strauss Group","sabra dips","Food & Snacks","50% owned by Israeli Strauss Group.","https://www.whoprofits.org/company/sabra https://bdsmovement.net"',
    '"Uncited Brand","Unknown Corp","uncited","Tech","Rumor without link",""',
    '"HttpInsecureBrand","Bad Corp","bad","Apparel","Non-https proof link","http://example.com/insecure"',
    '"MalformedShortRow"',
    '"Wix","Wix.com Ltd.","wix|wix.com","Tech, Software, Cloud","Israeli HQ software platform founded in Tel Aviv.","https://boycott.thewitness.news/target/wix"',
  ].join('\n');

  const result = importTechForPalestineCsvText(sampleCsv);

  assert.equal(result.totalRowsParsed, 6);
  assert.equal(result.records.length, 3, 'Only the 3 rows with valid https:// URLs should be emitted');
  assert.equal(result.skippedRows.length, 3, 'Uncited, http-only, and malformed rows must be skipped');

  const sodastream = result.records.find((r) => r.id === 'sodastream');
  assert.ok(sodastream);
  assert.equal(sodastream.parentName, 'PepsiCo');
  assert.equal(sodastream.defaultCategory, BoycottCategoryId.COLA_SODA);
  assert.equal(sodastream.proofSources.length, 1);
  assert.equal(sodastream.proofSources[0].url, 'https://bdsmovement.net/sodastream');

  const wix = result.records.find((r) => r.id === 'wix');
  assert.ok(wix);
  assert.equal(wix.defaultCategory, BoycottCategoryId.TECH_HARDWARE);
  assert.equal(wix.macroCategory, 'Tech');
  assert.equal(wix.tieType, 'Israeli HQ');
});

test('Phase 4 [2]: buildScannerPack + auditScannerPack reject poisoned shards, enforce Darul Ifta E407 precedence, and emit valid SHA-256 manifest <= 1.2 MB', async () => {
  const workDir = makeTempDir('lawaih-scanner-pack-');
  try {
    // A. Clean build with Darul Ifta precedence test (shard tries to downgrade E407 to MASHBOOH)
    const cleanShards = path.join(workDir, 'clean-shards');
    fs.mkdirSync(path.join(cleanShards, 'ecodes'), { recursive: true });
    fs.mkdirSync(path.join(cleanShards, 'boycott'), { recursive: true });
    fs.mkdirSync(path.join(cleanShards, 'alternatives'), { recursive: true });

    const genericE407Override: ECodeEntry = {
      code: 'E407',
      insNumber: '407',
      insAliases: ['INS 407', '407'],
      name: { en: 'Carrageenan', ur: 'کیراجینن' },
      aliases: ['carrageenan'],
      category: 'thickener',
      verdict: 'MASHBOOH',
      hanafiRuling: {
        en: 'Generic third-party override attempting Mashbooh.',
        ur: 'عمومی متبادل',
      },
      citationLabel: 'Generic Blog Index',
      citationUrl: 'https://example.org/generic-e407',
    };
    fs.writeFileSync(
      path.join(cleanShards, 'ecodes', 'override_e407.json'),
      JSON.stringify([genericE407Override])
    );

    const outDir = path.join(workDir, 'dist');
    const built = buildScannerPack({
      shardsDir: cleanShards,
      outDir,
      packVersion: '1.4.0-rc1',
      publishedAtIso: '2026-12-10T00:00:00.000Z',
    });

    // Verify Darul Ifta Ahlesunnat precedence kept E407 -> HALAL
    const e407 = built.pack.eCodes.find((e) => e.code === 'E407');
    assert.ok(e407);
    assert.equal(e407.verdict, 'HALAL');
    assert.ok(e407.citationLabel.includes('Darul Ifta Ahlesunnat'));

    // Verify files emitted, gzip <= 1.2 MB, and exact SHA-256 hex digest match
    assert.ok(fs.existsSync(built.jsonPath));
    assert.ok(fs.existsSync(built.gzipPath));
    assert.ok(fs.existsSync(built.manifestPath));
    assert.ok(
      built.manifest.gzipBytes <= MAX_PACK_GZIP_BYTES,
      `Gzip payload ${built.manifest.gzipBytes} exceeded ${MAX_PACK_GZIP_BYTES}`
    );

    const actualSha = crypto
      .createHash('sha256')
      .update(fs.readFileSync(built.jsonPath))
      .digest('hex');
    assert.equal(built.manifest.sha256, actualSha);
    assert.equal(built.manifest.counts.eCodes, built.pack.eCodes.length);
    assert.equal(built.manifest.counts.ingredientRules, built.pack.ingredientRules.length);
    assert.equal(built.manifest.counts.boycottCompanies, built.pack.boycottBrands.length);
    assert.ok(built.manifest.counts.alternativeCategories >= 6);

    // Audit clean pack (with mocked Cloudflare R2 HEAD returning HTTP 200 + Accept-Ranges: bytes + video/mp4)
    const cleanAudit = await auditScannerPack(built.pack, {
      checkR2Head: true,
      fetchImpl: (async (_url, init) => {
        assert.equal(init?.method, 'HEAD');
        return new Response(null, {
          status: 200,
          headers: {
            'accept-ranges': 'bytes',
            'content-type': 'video/mp4',
          },
        });
      }) as typeof fetch,
    });
    assert.equal(cleanAudit.ok, true, `Clean pack failed audit: ${cleanAudit.errors.join('; ')}`);
    assert.ok(cleanAudit.checkedR2Keys.length >= 7);

    // B. Poisoned shard #1: Invalid E-code format rejected by compiler
    const badECodeShards = path.join(workDir, 'bad-ecode-shards');
    fs.mkdirSync(path.join(badECodeShards, 'ecodes'), { recursive: true });
    fs.writeFileSync(
      path.join(badECodeShards, 'ecodes', 'poison.json'),
      JSON.stringify([
        {
          ...genericE407Override,
          code: 'NOT_AN_ECODE_99',
        },
      ])
    );
    assert.throws(
      () =>
        buildScannerPack({
          shardsDir: badECodeShards,
          outDir: path.join(workDir, 'dist-bad-1'),
        }),
      /Invalid E-code format/
    );

    // C. Poisoned shard #2: Uncited boycott company rejected by compiler
    const badBoycottShards = path.join(workDir, 'bad-boycott-shards');
    fs.mkdirSync(path.join(badBoycottShards, 'boycott'), { recursive: true });
    fs.writeFileSync(
      path.join(badBoycottShards, 'boycott', 'poison.json'),
      JSON.stringify([
        {
          ...GOLDEN_BOYCOTT_BRANDS[0],
          id: 'uncited_poison',
          brandName: 'Uncited Poison Brand',
          proofSources: [],
        },
      ])
    );
    assert.throws(
      () =>
        buildScannerPack({
          shardsDir: badBoycottShards,
          outDir: path.join(workDir, 'dist-bad-2'),
        }),
      /zero uncited claims gate/i
    );

    // D. Audit CLI catches poisoned pack directly (bad E-code, uncited brand, missing category alternatives)
    const poisonedAudit = await auditScannerPack({
      eCodes: [
        { ...GOLDEN_ECODE_ENTRIES[0], code: 'BAD999', citationUrl: '' },
      ],
      boycottBrands: [
        {
          ...GOLDEN_BOYCOTT_BRANDS[0],
          id: 'missing_proof_co',
          brandName: 'NoProofCo',
          defaultCategory: 'unmapped_exotic_category',
          proofSources: [],
          alternatives: [],
          alternativesByCategory: undefined,
        },
      ],
      alternatives: {},
    });
    assert.equal(poisonedAudit.ok, false);
    assert.ok(poisonedAudit.errors.some((e) => e.includes('Invalid E-code format')));
    assert.ok(poisonedAudit.errors.some((e) => e.includes('missing a valid https:// citation URL')));
    assert.ok(poisonedAudit.errors.some((e) => e.includes('empty proofSources')));
    assert.ok(poisonedAudit.missingAlternativeCategories.includes('unmapped_exotic_category'));
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
});

test('Phase 4 [3]: Stress benchmark — 1,500 brands + 400 E-codes search < 16ms, dual evaluation < 10ms, and virtualization mounts <= 18 rows', () => {
  // Build 400 E-codes corpus
  const eCodes400: ECodeEntry[] = Array.from({ length: 400 }, (_, i) => {
    const base = GOLDEN_ECODE_ENTRIES[i % GOLDEN_ECODE_ENTRIES.length];
    if (i < GOLDEN_ECODE_ENTRIES.length) return base;
    const num = 1000 + i;
    return {
      ...base,
      code: `E${num}`,
      insNumber: String(num),
      insAliases: [`INS ${num}`, String(num), `E-${num}`],
      name: { en: `${base.name.en} Variant ${num}`, ur: base.name.ur },
    };
  });

  // Build 1,500 boycott brands corpus
  const brands1500: BoycottBrandRecord[] = Array.from({ length: 1500 }, (_, i) => {
    const base = GOLDEN_BOYCOTT_BRANDS[i % GOLDEN_BOYCOTT_BRANDS.length];
    if (i < GOLDEN_BOYCOTT_BRANDS.length) return base;
    return {
      ...base,
      id: `synthetic_brand_${i}`,
      brandName: `CorpBrand ${i}`,
      parentName: `Parent Holdings ${i}`,
      parentCompany: `Parent Holdings ${i}`,
      aliases: [`corpbrand ${i}`, `subbrand-${i}`, `alias${i}`],
    };
  });

  // Benchmark E-Codes search across 400 rows (20 queries)
  const eQueries = ['471', 'INS 120', 'E-441', 'gelatin', 'E1350', 'carrageenan', '631', 'E330'];
  const tE0 = performance.now();
  for (let i = 0; i < 20; i++) {
    const hits = searchECodes(eCodes400, eQueries[i % eQueries.length], 'ALL');
    assert.ok(hits.length > 0);
  }
  const avgECodeMs = (performance.now() - tE0) / 20;
  assert.ok(
    avgECodeMs < 16,
    `Expected <16ms avg search across 400 E-codes, got ${avgECodeMs.toFixed(2)}ms`
  );

  // Benchmark Boycott Brands search across 1,500 rows (20 queries)
  const bQueries = ['Lays', 'Nestlé', "L'Oréal", 'Coca-Cola', 'subbrand-1499', '7-Up', 'Unilever', 'HP'];
  const tB0 = performance.now();
  for (let i = 0; i < 20; i++) {
    const hits = searchBoycottBrands(brands1500, bQueries[i % bQueries.length], 'ALL');
    assert.ok(hits.length > 0);
  }
  const avgBrandMs = (performance.now() - tB0) / 20;
  assert.ok(
    avgBrandMs < 16,
    `Expected <16ms avg search across 1,500 boycott brands, got ${avgBrandMs.toFixed(2)}ms`
  );

  // Benchmark combined Hanafi + Boycott dual evaluation (< 10ms steady-state)
  const sampleIngredients =
    'Wheat flour, sugar, palm oil, emulsifier (INS 471), carmine (E120), citric acid (E330), flavourings';
  evaluateHanafiHalal({ ingredientsText: sampleIngredients }, eCodes400);
  evaluateBoycott({ brand: "Lay's", productName: "Lay's Classic Salted" }, brands1500);

  const tDual0 = performance.now();
  let halalEval = evaluateHanafiHalal({ ingredientsText: sampleIngredients }, eCodes400);
  let boycottEval = evaluateBoycott(
    { brand: "Lay's", productName: "Lay's Classic Salted" },
    brands1500
  );
  for (let i = 0; i < 9; i++) {
    halalEval = evaluateHanafiHalal({ ingredientsText: sampleIngredients }, eCodes400);
    boycottEval = evaluateBoycott(
      { brand: "Lay's", productName: "Lay's Classic Salted" },
      brands1500
    );
  }
  const dualMs = (performance.now() - tDual0) / 10;
  assert.equal(halalEval.verdict, 'HARAM');
  assert.equal(boycottEval.status, 'BOYCOTT_LISTED');
  assert.ok(
    dualMs < 10,
    `Expected <10ms combined dual evaluation, got ${dualMs.toFixed(2)}ms`
  );

  // Verify 60fps virtualization caps mounted rows <= 18 across scroll positions
  for (const scrollTop of [0, 1200, 12000, 99999]) {
    const eWin = computeECodesWindow(eCodes400.length, scrollTop);
    assert.equal(eWin.isVirtualized, true);
    assert.ok(
      eWin.endIndex - eWin.startIndex <= ECODES_MAX_MOUNTED_ROWS,
      `E-Codes mounted ${eWin.endIndex - eWin.startIndex} > ${ECODES_MAX_MOUNTED_ROWS}`
    );

    const bWin = computeBrandsWindow(brands1500.length, scrollTop);
    assert.equal(bWin.isVirtualized, true);
    assert.ok(
      bWin.endIndex - bWin.startIndex <= BRANDS_MAX_MOUNTED_CARDS,
      `Brands mounted ${bWin.endIndex - bWin.startIndex} > ${BRANDS_MAX_MOUNTED_CARDS}`
    );
  }

  // Verify SSR markup mounts <= 18 rows/cards for large lists
  const eCodesHtml = renderToStaticMarkup(
    React.createElement(ECodesDirectoryView, {
      eCodes: eCodes400,
      lang: 'en',
      isOnline: false,
    })
  );
  assert.ok(eCodesHtml.includes('data-virtualized="true"'));
  const mountedECodeRows = (eCodesHtml.match(/data-testid="ecode-row-/g) ?? []).length;
  assert.ok(mountedECodeRows > 0 && mountedECodeRows <= ECODES_MAX_MOUNTED_ROWS);

  const brandsHtml = renderToStaticMarkup(
    React.createElement(BoycottBrandSearchView, {
      companies: brands1500,
      lang: 'en',
    })
  );
  assert.ok(brandsHtml.includes('data-virtualized="true"'));
  const mountedBrandCards = (brandsHtml.match(/data-testid="brand-card-/g) ?? []).length;
  assert.ok(mountedBrandCards > 0 && mountedBrandCards <= BRANDS_MAX_MOUNTED_CARDS);
});

test('Phase 4 [4]: ScannerErrorBoundary catches simulated crash, renders recovery UI, and resets lawaih_tadabbur_scanner_v1 cleanly', async () => {
  const storage = createMemoryScannerStorage();
  await storage.saveScanHistory(
    await resolveManualOrOcrEvaluation({
      productName: 'Cached Pre-Crash Item',
      ingredientsText: 'Water, sugar, E330',
      source: 'manual_entry',
      pack: GOLDEN_SCANNER_SEED_PACK,
      storage,
    })
  );
  assert.equal((await storage.readScanHistory()).length, 1);

  // Stub global indexedDB.deleteDatabase to verify exact DB purge
  const deletedDbs: string[] = [];
  const origIdb = globalThis.indexedDB;
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: {
      deleteDatabase(name: string) {
        deletedDbs.push(name);
        const req: { onsuccess?: () => void } = {};
        queueMicrotask(() => req.onsuccess?.());
        return req;
      },
    },
  });

  try {
    // 1. Verify static error state capture
    const derived = ScannerErrorBoundary.getDerivedStateFromError(
      new Error('Simulated camera WebGL crash')
    );
    assert.equal(derived.hasError, true);
    assert.equal(derived.errorMessage, 'Simulated camera WebGL crash');

    // 2. Instantiate boundary in crashed state and verify rendered recovery UI
    let resetCompletedStores: string[] = [];
    const boundary = new ScannerErrorBoundary({
      storage,
      onResetComplete: (stores) => {
        resetCompletedStores = stores;
      },
      children: React.createElement('div', null, 'Healthy Scanner'),
    });
    boundary.state = {
      hasError: true,
      errorMessage: 'Simulated camera WebGL crash',
      isResetting: false,
      resetNonce: 0,
    };
    boundary.setState = ((updater: unknown) => {
      const patch =
        typeof updater === 'function'
          ? (updater as (prev: typeof boundary.state) => Partial<typeof boundary.state>)(
              boundary.state
            )
          : (updater as Partial<typeof boundary.state>);
      boundary.state = { ...boundary.state, ...patch };
    }) as typeof boundary.setState;

    const fallbackHtml = renderToStaticMarkup(boundary.render() as React.ReactElement);
    assert.ok(fallbackHtml.includes('scanner-error-boundary-fallback'));
    assert.ok(fallbackHtml.includes('Reset Scanner Cache &amp; Reload'));
    assert.ok(fallbackHtml.includes('Simulated camera WebGL crash'));

    // 3. Trigger Reset Scanner Cache & Reload
    await boundary.handleResetCacheAndReload();
    assert.equal(boundary.state.hasError, false);
    assert.equal(boundary.state.resetNonce, 1);
    assert.ok(
      deletedDbs.includes(SCANNER_RELEASE_DB_NAME),
      `Expected IndexedDB "${SCANNER_RELEASE_DB_NAME}" to be deleted`
    );
    assert.ok(resetCompletedStores.includes(SCANNER_RELEASE_DB_NAME));
    assert.equal((await storage.readScanHistory()).length, 0, 'Adapter cache must be cleared');

    // Direct helper check
    const directPurged = await purgeScannerIndexedDbCaches(storage);
    assert.ok(directPurged.includes(SCANNER_RELEASE_DB_NAME));
  } finally {
    Object.defineProperty(globalThis, 'indexedDB', {
      configurable: true,
      value: origIdb,
    });
  }
});

test('Phase 4 [5]: Full Airplane-Mode release gate (fetch rejecting + navigator.onLine = false) passes across all 4 tabs, GS1 729, manual check & history with 0 errors', async () => {
  const origFetch = globalThis.fetch;
  const origConsoleError = console.error;
  const origNavDesc = Object.getOwnPropertyDescriptor(globalThis, 'navigator');

  const consoleErrors: unknown[][] = [];
  const unhandledRejections: unknown[] = [];

  const onUnhandled = (reason: unknown) => {
    unhandledRejections.push(reason);
  };
  process.on('unhandledRejection', onUnhandled);

  globalThis.fetch = (async () => {
    throw new TypeError('Airplane Mode: network disabled');
  }) as typeof fetch;

  console.error = (...args: unknown[]) => {
    consoleErrors.push(args);
  };

  Object.defineProperty(globalThis, 'navigator', {
    configurable: true,
    value: {
      ...(origNavDesc?.value ?? {}),
      onLine: false,
    },
  });

  try {
    const storage = createMemoryScannerStorage();

    // 1. GS1 729 offline scan succeeds with zero network calls
    const res729 = await resolveBarcodeScan({
      barcode: '7290000123456',
      pack: GOLDEN_SCANNER_SEED_PACK,
      storage,
    });
    assert.equal(res729.kind, 'RESULT');
    assert.equal(res729.evaluation.boycott.status, 'ISRAELI_BARCODE_729');

    // 2. Manual ingredient & brand check works 100% offline and persists into history
    const manualRes = await resolveManualOrOcrEvaluation({
      productName: 'Imported Strawberry Candy',
      brand: 'Nestlé',
      ingredientsText: 'Sugar, glucose syrup, colour (E120), citric acid',
      source: 'manual_entry',
      pack: GOLDEN_SCANNER_SEED_PACK,
      storage,
    });
    assert.equal(manualRes.halal.verdict, 'HARAM');
    assert.equal(manualRes.boycott.status, 'BOYCOTT_LISTED');

    // 3. ScanHistorySheet reopens both offline scans cleanly
    const savedHistory = await storage.readScanHistory();
    assert.equal(savedHistory.length, 2);
    const historyHtml = renderToStaticMarkup(
      React.createElement(ScanHistorySheet, {
        isOpen: true,
        items: savedHistory,
        lang: 'en',
        onClose: () => {},
        onSelect: () => {},
        onClearAll: () => {},
      })
    );
    assert.ok(historyHtml.includes('Imported Strawberry Candy'));
    assert.ok(historyHtml.includes('7290000123456'));

    // 4. All 4 tabs of HalalScannerShell render cleanly in Airplane Mode with 0 iframes
    for (const tab of ['scan', 'ecodes', 'brands', 'fiqh_guide'] as const) {
      const html = renderToStaticMarkup(
        React.createElement(HalalScannerShell, {
          initialTab: tab,
          pack: GOLDEN_SCANNER_SEED_PACK,
          storage,
          isOnline: false,
        })
      );
      assert.ok(html.includes('halal-scanner-shell'));
      assert.ok(!html.includes('<iframe'), `Tab "${tab}" mounted an iframe in Airplane Mode`);
      if (tab === 'fiqh_guide') {
        assert.ok(
          html.includes('Offline — Video requires internet'),
          'Fiqh Guide must render disabled offline pill in Airplane Mode'
        );
      }
    }

    // Allow microtasks to settle before asserting zero unhandled rejections
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(consoleErrors.length, 0, `Unexpected console.error calls: ${JSON.stringify(consoleErrors)}`);
    assert.equal(
      unhandledRejections.length,
      0,
      `Unexpected unhandled promise rejections: ${JSON.stringify(unhandledRejections)}`
    );
  } finally {
    process.off('unhandledRejection', onUnhandled);
    globalThis.fetch = origFetch;
    console.error = origConsoleError;
    if (origNavDesc) {
      Object.defineProperty(globalThis, 'navigator', origNavDesc);
    }
  }
});
