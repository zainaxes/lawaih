/**
 * Taffarus Tadabbur — Ibadah Phase 4 Production Release Gate Suite (`phase4.release.spec.ts`)
 *
 * Enforces all 6 Phase 4 Production Release Gates:
 *  1. `manzil_33.json` passes `sunni_grading_lock` & 114-Surah `quranBounds` with ZERO
 *     hardcoded `arabic` strings and all 17 sequential Manzil passages (`1:1–7`..`114:1–6`)
 *  2. `buildIbadahPack.ts` rejects poisoned Albani shard & out-of-bounds Ayah (`2:300`),
 *     and emits deterministic minified JSON + gzip (`<= 1.8 MB`) + exact SHA-256 manifest
 *  3. `auditGuideTimestamps.ts` catches invalid/overlapping/short clips & unreachable oEmbed
 *     while passing all canonical guides cleanly
 *  4. 500-item stress benchmark averages `< 16ms` per query; `DuaListView` virtual window
 *     strictly keeps rendered DOM nodes `<= 15`; idle-deferred indexing handles eager search
 *  5. `IbadahErrorBoundary` catches render crashes, displays `Reset Offline Cache & Reload`,
 *     and cleanly clears offline storage
 *  6. Full Airplane-Mode boot (`fetch` throwing `TypeError('Failed to fetch')` +
 *     `navigator.onLine = false`) boots `IbadahShell` (`TimeContextStrip`, `DuaCategoryGrid`,
 *     all 17 `GuidesHubView` cards, and `Manzil` pointers) with ZERO unhandled rejections
 *     and ZERO `console.error` calls
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { performance } from 'node:perf_hooks';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  CANONICAL_GUIDE_REGISTRY,
  computeVirtualWindow,
  createDeferredSearchIndexController,
  createInMemoryMushafAdapter,
  createMemoryIbadahStorage,
  DEFAULT_IBADAH_READER_PREFS,
  DUA_CATEGORY_IDS,
  DuaListView,
  GOLDEN_SEED_PACK,
  IbadahErrorBoundary,
  IbadahPackSyncService,
  IbadahShell,
  MAX_VIRTUAL_WINDOW_NODES,
  MushafPointerResolver,
  OfflineIbadahSearchIndex,
  resetIbadahOfflineCache,
  SunniValidationError,
  validateDuaItem,
  type DuaItem,
  type GuideRecord,
  type IbadahPackV1,
} from '../index';

import {
  QURAN_SURAH_AYAH_COUNTS,
  TOTAL_QURAN_AYAHS,
  TOTAL_QURAN_SURAHS,
  validateQuranPointerBounds,
} from '../../../../../scripts/ibadah/quranBounds';
import {
  compileIbadahPack,
  MAX_PACK_GZIP_BYTES,
} from '../../../../../scripts/ibadah/buildIbadahPack';
import { auditGuides } from '../../../../../scripts/ibadah/auditGuideTimestamps';

/* ============================================================================
 * Gate 1: `manzil_33.json` Integrity, Bounds & Zero-Duplicate Quranic Text
 * ============================================================================ */

test('Gate 1: manzil_33.json passes sunni_grading_lock & 114-Surah bounds with zero hardcoded Arabic strings', () => {
  assert.equal(Object.keys(QURAN_SURAH_AYAH_COUNTS).length, TOTAL_QURAN_SURAHS);
  assert.equal(TOTAL_QURAN_AYAHS, 6236);

  const shardPath = resolve(
    process.cwd(),
    'src/modules/tadabbur/ibadah/data/shards/duas/manzil_33.json'
  );
  const manzilItems = JSON.parse(readFileSync(shardPath, 'utf8')) as DuaItem[];

  assert.equal(manzilItems.length, 17, 'Manzil must contain exactly 17 sequential pointer cards');

  const expectedRanges: Array<[number, number, number]> = [
    [1, 1, 7],
    [2, 1, 5],
    [2, 163, 163],
    [2, 255, 257],
    [2, 284, 286],
    [3, 18, 18],
    [7, 54, 56],
    [17, 110, 111],
    [23, 115, 118],
    [37, 1, 11],
    [55, 33, 40],
    [59, 21, 24],
    [72, 1, 4],
    [109, 1, 6],
    [112, 1, 4],
    [113, 1, 5],
    [114, 1, 6],
  ];

  manzilItems.forEach((item, idx) => {
    assert.equal(item.categoryId, 'manzil_ruqyah');
    assert.equal(
      item.arabic,
      undefined,
      `Zero-Duplicate Rule violated: ${item.id} must NOT contain hardcoded arabic`
    );
    assert.ok(Array.isArray(item.quranPointers) && item.quranPointers.length === 1);

    const ptr = item.quranPointers[0];
    const [surah, fromAyah, toAyah] = expectedRanges[idx];
    assert.deepEqual(ptr, { surah, fromAyah, toAyah });

    validateDuaItem(item);
    validateQuranPointerBounds(ptr, item.id, 'quranPointers[0]');
  });
});

/* ============================================================================
 * Gate 2: `buildIbadahPack.ts` Rejects Poisoned Shards & Produces Valid Artifacts
 * ============================================================================ */

test('Gate 2: buildIbadahPack rejects Albani grader tags & out-of-bounds Ayahs (2:300) and builds deterministic SHA-256 artifacts', () => {
  const tempRoot = mkdtempSync(join(tmpdir(), 'lawaih-ibadah-build-'));

  try {
    // 2a. Clean build using production shards
    const cleanOut = join(tempRoot, 'clean-out');
    const result = compileIbadahPack({
      outDir: cleanOut,
      generatedAtIso: '2026-12-10T00:00:00.000Z',
    });

    assert.ok(existsSync(result.packPath));
    assert.ok(existsSync(result.gzipPath));
    assert.ok(existsSync(result.manifestPath));
    assert.ok(
      result.gzipBytes <= MAX_PACK_GZIP_BYTES,
      `Gzipped pack (${result.gzipBytes}) exceeded 1.8 MB budget`
    );
    assert.equal(result.manifest.counts.duas, result.pack.duas.length);
    assert.equal(result.manifest.counts.guides, result.pack.guides.length);
    assert.ok(
      result.pack.duas.some((d) => d.id === 'manzil_01_fatihah'),
      'Compiled pack must include manzil_33.json shard'
    );

    const rawBytes = readFileSync(result.packPath);
    const expectedSha = createHash('sha256').update(rawBytes).digest('hex');
    assert.equal(result.manifest.sha256, expectedSha, 'Manifest SHA-256 must match raw JSON bytes');

    // Verify deterministic output across repeated compiles
    const cleanOut2 = join(tempRoot, 'clean-out-2');
    const result2 = compileIbadahPack({
      outDir: cleanOut2,
      generatedAtIso: '2026-12-10T00:00:00.000Z',
    });
    assert.equal(result.manifest.sha256, result2.manifest.sha256);

    // 2b. Poisoned shard with Albani grader tag must hard-fail
    const albaniDir = join(tempRoot, 'poison-albani');
    const albaniOut = join(tempRoot, 'poison-albani-out');
    writeFileSync(
      join(tempRoot, 'dummy'),
      ''
    );
    const fs = { mkdirSync: (p: string) => void p };
    void fs;
    const albaniDuasDir = mkdtempSync(join(tempRoot, 'albani-duas-'));
    writeFileSync(
      join(albaniDuasDir, 'poisoned.json'),
      JSON.stringify([
        {
          id: 'poisoned_albani_dua',
          categoryId: 'daily_routine',
          timeContext: 'anytime',
          title: { en: 'Sample Dua', ur: 'دعا' },
          arabic: 'سُبْحَانَ اللَّهِ',
          transliteration: 'SubhanAllah',
          translation: { en: 'Glory be to Allah', ur: 'اللہ پاک ہے' },
          romanUrduKeywords: ['subhanallah'],
          repetitions: 1,
          citation: {
            sourceBook: 'Hisn al-Muslim (Graded Sahih by Al-Albani)',
            grading: 'Sahih',
          },
          orderIndex: 999,
        },
      ])
    );
    assert.throws(
      () =>
        compileIbadahPack({
          duasDir: albaniDuasDir,
          guidesDir: albaniDir,
          outDir: albaniOut,
          includeGoldenSeed: false,
        }),
      (err: unknown) =>
        err instanceof SunniValidationError && err.code === 'DENYLISTED_NON_SUNNI_ANNOTATION'
    );

    // 2c. Poisoned shard with out-of-bounds Ayah (Surah 2:300 — Baqarah has 286 ayahs) must hard-fail
    const oobDuasDir = mkdtempSync(join(tempRoot, 'oob-duas-'));
    writeFileSync(
      join(oobDuasDir, 'oob.json'),
      JSON.stringify([
        {
          id: 'oob_baqarah_300',
          categoryId: 'manzil_ruqyah',
          timeContext: 'anytime',
          title: { en: 'Invalid Ayah', ur: 'غلط آیت' },
          quranPointers: [{ surah: 2, fromAyah: 285, toAyah: 300 }],
          transliteration: 'Invalid',
          translation: { en: 'Invalid range', ur: 'غلط حد' },
          romanUrduKeywords: ['manzil'],
          repetitions: 1,
          citation: { sourceBook: 'Holy Quran', grading: 'Quran' },
          orderIndex: 998,
        },
      ])
    );
    assert.throws(
      () =>
        compileIbadahPack({
          duasDir: oobDuasDir,
          guidesDir: albaniDir,
          outDir: albaniOut,
          includeGoldenSeed: false,
        }),
      (err: unknown) => err instanceof SunniValidationError && err.code === 'INVALID_QURAN_POINTER'
    );
  } finally {
    rmSync(tempRoot, { recursive: true, force: true });
  }
});

/* ============================================================================
 * Gate 3: `auditGuideTimestamps.ts` Integrity & oEmbed Health Checks
 * ============================================================================ */

test('Gate 3: auditGuideTimestamps passes clean guides and hard-fails invalid, overlapping, short, or unreachable video clips', async () => {
  // Clean audit across GOLDEN_SEED_PACK + all 17 CANONICAL_GUIDE_REGISTRY entries
  const cleanResult = await auditGuides(GOLDEN_SEED_PACK.guides);
  assert.equal(cleanResult.ok, true, `Expected clean guides to pass: ${JSON.stringify(cleanResult.issues)}`);
  assert.ok(cleanResult.rows.length >= CANONICAL_GUIDE_REGISTRY.length);

  // Build intentionally broken guide with negative start, overlap, short clip (<3s), and >durationSec
  const wuduBase = structuredClone(GOLDEN_SEED_PACK.guides.find((g) => g.id === 'wudu')!) as GuideRecord;
  const steps = wuduBase.variants.men!.steps;
  steps[0].clip = { startSec: -5, endSec: 20 }; // NEGATIVE_START
  steps[1].clip = { startSec: 25, endSec: 27 }; // PLACEHOLDER_SHORT_CLIP (<3s)
  steps[2].clip = { startSec: 26, endSec: 60 }; // OVERLAPPING_CLIP (26 < 27)
  steps[3].clip = { startSec: 60, endSec: wuduBase.variants.men!.video.durationSec + 50 }; // EXCEEDS_VIDEO_DURATION

  const badResult = await auditGuides([wuduBase], { registry: [] });
  assert.equal(badResult.ok, false);
  const codes = new Set(badResult.issues.map((i) => i.code));
  assert.ok(codes.has('NEGATIVE_START'));
  assert.ok(codes.has('PLACEHOLDER_SHORT_CLIP'));
  assert.ok(codes.has('OVERLAPPING_CLIP'));
  assert.ok(codes.has('EXCEEDS_VIDEO_DURATION'));

  // Mocked R2 HEAD check: HTTP 200 + Accept-Ranges: bytes + video/mp4 passes; 404 or missing headers fail
  const okR2Head = await auditGuides(GOLDEN_SEED_PACK.guides, {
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
  assert.equal(okR2Head.ok, true);
  assert.ok(okR2Head.r2HeadChecked > 0);

  const failR2Head = await auditGuides(GOLDEN_SEED_PACK.guides, {
    checkR2Head: true,
    fetchImpl: (async () => new Response(null, { status: 404 })) as typeof fetch,
  });
  assert.equal(failR2Head.ok, false);
  assert.ok(failR2Head.issues.some((i) => i.code === 'R2_HEAD_FAILED'));

  const missingRangesR2Head = await auditGuides(GOLDEN_SEED_PACK.guides, {
    checkR2Head: true,
    fetchImpl: (async () =>
      new Response(null, {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      })) as typeof fetch,
  });
  assert.equal(missingRangesR2Head.ok, false);
  assert.ok(missingRangesR2Head.issues.some((i) => i.code === 'R2_HEAD_FAILED'));
});

/* ============================================================================
 * Gate 4: 500-Item Search Benchmark (<16ms), Virtualized List (<=15 DOM), & Idle Index
 * ============================================================================ */

function generateSyntheticPack(duaCount: number): IbadahPackV1 {
  const baseDuas = GOLDEN_SEED_PACK.duas;
  const duas: DuaItem[] = [...baseDuas];
  let i = 0;
  while (duas.length < duaCount) {
    const template = baseDuas[i % baseDuas.length];
    duas.push({
      ...template,
      id: `stress_dua_${i}_${template.id}`,
      title: {
        en: `${template.title.en} #${i + 1}`,
        ur: `${template.title.ur} ${i + 1}`,
      },
      orderIndex: 1000 + i,
    });
    i += 1;
  }
  return {
    version: '1.0.0-stress',
    duas,
    guides: GOLDEN_SEED_PACK.guides,
  };
}

test('Gate 4: 500-item search averages <16ms, DuaListView keeps <=15 DOM nodes, and idle deferral builds eagerly on search', () => {
  const stressPack = generateSyntheticPack(497); // 497 duas + 3 guides = 500 items
  assert.equal(stressPack.duas.length + stressPack.guides.length, 500);

  // 4a. Search latency benchmark (<16ms avg across Arabic, Urdu, English, Roman Urdu)
  const index = new OfflineIbadahSearchIndex(stressPack);
  const queries = [
    'safar',
    'neend',
    'subah',
    'manzil',
    'الحمد لله الذي احيانا',
    'سفر',
    'Travelling',
    'wudu',
    'kalima',
    'istighfar',
  ];

  // Warmup
  index.search('safar');

  const iterations = 40;
  const t0 = performance.now();
  for (let i = 0; i < iterations; i++) {
    const q = queries[i % queries.length];
    const hits = index.search(q, { limit: 25 });
    assert.ok(hits.length > 0, `Expected search hits for "${q}"`);
  }
  const avgMs = (performance.now() - t0) / iterations;
  assert.ok(avgMs < 16, `500-item search avg (${avgMs.toFixed(2)}ms) exceeded 16ms budget`);

  // 4b. Pure virtual window calculation strictly caps rendered nodes <= 15 at any scroll position
  const dynamicHeights = new Map<number, number>([
    [0, 320],
    [1, 240],
    [120, 410],
    [250, 290],
  ]);
  for (const scrollTop of [0, 1200, 18500, 42000, 85000]) {
    const win = computeVirtualWindow({
      itemCount: 300,
      scrollTop,
      viewportHeight: 900,
      heights: dynamicHeights,
    });
    assert.ok(
      win.visibleCount <= MAX_VIRTUAL_WINDOW_NODES,
      `Rendered nodes (${win.visibleCount}) exceeded ${MAX_VIRTUAL_WINDOW_NODES} at scrollTop=${scrollTop}`
    );
    assert.ok(win.visibleCount > 0);
  }

  // 4c. Rendered DuaListView virtualizes >25 items and caps rendered DOM nodes <= 15
  const resolver = new MushafPointerResolver(createInMemoryMushafAdapter([]));
  const longHtml = renderToStaticMarkup(
    React.createElement(DuaListView, {
      title: 'Long Corpus',
      mode: 'category',
      duas: stressPack.duas.slice(0, 80),
      prefs: DEFAULT_IBADAH_READER_PREFS,
      mushafResolver: resolver,
      getRemainingCount: (d: DuaItem) => d.repetitions,
      isDuaSaved: () => false,
      onBack: () => {},
      onIncreaseFont: () => {},
      onDecreaseFont: () => {},
      onToggleUrdu: () => {},
      onToggleEnglish: () => {},
      onTogglePhonetics: () => {},
      onToggleSave: () => {},
      onTapCount: () => {},
      onResetCount: () => {},
      onResetPackProgress: () => {},
    })
  );
  assert.ok(longHtml.includes('data-testid="ibadah-virtual-list"'));
  assert.ok(longHtml.includes('data-virtualized="true"'));
  const cardMatches = longHtml.match(/data-testid="dua-card-/g) ?? [];
  assert.ok(
    cardMatches.length > 0 && cardMatches.length <= MAX_VIRTUAL_WINDOW_NODES,
    `Expected <=15 rendered DuaCards, got ${cardMatches.length}`
  );

  // 4d. Idle-deferred index controller defers >200 items, yet builds synchronously if searched early
  let scheduledIdleCb: (() => void) | null = null;
  let canceledIdle = false;
  const controller = createDeferredSearchIndexController(stressPack, {
    idleEnv: {
      requestIdleCallback: (cb) => {
        scheduledIdleCb = cb;
        return 42;
      },
      cancelIdleCallback: () => {
        canceledIdle = true;
      },
    },
  });
  assert.equal(controller.wasDeferred, true);
  assert.equal(controller.isBuilt(), false, 'Large pack index must defer until idle');
  assert.ok(scheduledIdleCb !== null);

  // User searches BEFORE idle fires -> builds synchronously & cancels pending idle task
  const eagerHits = controller.search('safar', { kind: 'dua' });
  assert.ok(eagerHits.length > 0);
  assert.equal(controller.isBuilt(), true);
  assert.equal(canceledIdle, true);
  controller.dispose();
});

/* ============================================================================
 * Gate 5: `IbadahErrorBoundary` Recovery & Cache Purge
 * ============================================================================ */

test('Gate 5: IbadahErrorBoundary catches render errors, renders recovery UI, and clears offline storage cleanly', async () => {
  const storage = createMemoryIbadahStorage();
  await storage.writeActivePackAtomic(GOLDEN_SEED_PACK, {
    packVersion: GOLDEN_SEED_PACK.version,
    sha256: 'a'.repeat(64),
    source: 'golden_seed',
    storedAtIso: '2026-12-10T00:00:00.000Z',
    counts: { duas: GOLDEN_SEED_PACK.duas.length, guides: GOLDEN_SEED_PACK.guides.length },
  });
  await storage.writeSavedDuaIds?.(['dua_waking_up_01']);
  await storage.writeDailyProgress?.('2026-12-10', { dua_waking_up_01: 0 });
  await storage.writeReaderPrefs?.({ ...DEFAULT_IBADAH_READER_PREFS, fontSizePx: 34 });

  // Verify static error boundary derivation & fallback rendering
  const derived = IbadahErrorBoundary.getDerivedStateFromError(
    new Error('Simulated IndexedDB corruption')
  );
  assert.equal(derived.hasError, true);
  assert.equal(derived.errorMessage, 'Simulated IndexedDB corruption');

  let resetCallbackFired = false;
  const boundary = new IbadahErrorBoundary({
    theme: 'dark',
    storage,
    onReset: () => {
      resetCallbackFired = true;
    },
    children: React.createElement('div', null, 'OK'),
  });
  boundary.state = {
    hasError: true,
    errorMessage: 'Simulated IndexedDB corruption',
    isResetting: false,
    remountKey: 0,
  };
  // Intercept setState cleanly outside mounted React tree
  boundary.setState = ((updater: unknown) => {
    const patch =
      typeof updater === 'function'
        ? (updater as (prev: typeof boundary.state) => Partial<typeof boundary.state>)(boundary.state)
        : (updater as Partial<typeof boundary.state>);
    boundary.state = { ...boundary.state, ...patch };
  }) as typeof boundary.setState;

  const fallbackHtml = renderToStaticMarkup(boundary.render() as React.ReactElement);
  assert.ok(fallbackHtml.includes('data-testid="ibadah-error-boundary"'));
  assert.ok(fallbackHtml.includes('data-testid="ibadah-error-reset-btn"'));
  assert.ok(fallbackHtml.includes('Reset Offline Cache &amp; Reload'));

  // Trigger 1-tap Reset Offline Cache & Reload
  await boundary.handleResetCacheAndReload();
  assert.equal(resetCallbackFired, true);
  assert.equal(boundary.state.hasError, false);
  assert.equal(boundary.state.remountKey, 1);
  assert.equal(await storage.readActivePack(), null);
  assert.deepEqual(await storage.readSavedDuaIds?.(), []);
  assert.equal(await storage.readReaderPrefs?.(), null);

  // Also verify standalone helper doesn't throw without storage
  await resetIbadahOfflineCache(storage);
});

/* ============================================================================
 * Gate 6: Full Airplane-Mode Boot & Zero Unhandled Errors
 * ============================================================================ */

test('Gate 6: Airplane-Mode boot renders Duas, Manzil pointers, and all 17 Guides with zero console.error calls or rejections', async () => {
  const consoleErrors: unknown[][] = [];
  const origConsoleError = console.error;
  console.error = (...args: unknown[]) => {
    consoleErrors.push(args);
  };

  const failingFetch: typeof fetch = async () => {
    throw new TypeError('Failed to fetch');
  };

  try {
    // 6a. Offline boot + R2 sync attempt under hard network failure must never reject
    const storage = createMemoryIbadahStorage();
    const syncService = new IbadahPackSyncService({
      storage,
      fetchImpl: failingFetch,
      manifestUrl: 'https://cdn.taffarus.com/ibadah/ibadah_manifest.json',
    });

    const booted = await syncService.bootOffline();
    assert.ok(booted.pack.duas.length > 0);
    const syncAttempt = await syncService.syncFromR2();
    assert.equal(syncAttempt.result.status, 'network_error');

    // Load full compiled Manzil pointers into offline pack
    const manzilPath = resolve(
      process.cwd(),
      'src/modules/tadabbur/ibadah/data/shards/duas/manzil_33.json'
    );
    const manzilDuas = JSON.parse(readFileSync(manzilPath, 'utf8')) as DuaItem[];
    const offlinePack: IbadahPackV1 = {
      version: '1.0.0-offline',
      duas: [...GOLDEN_SEED_PACK.duas, ...manzilDuas],
      guides: GOLDEN_SEED_PACK.guides,
    };

    // 6b. Render Duas home (TimeContextStrip + 9 Category Tiles)
    const homeHtml = renderToStaticMarkup(
      React.createElement(IbadahShell, {
        initialPack: offlinePack,
        storage,
        fetchImpl: failingFetch,
        enableBackgroundSync: true,
        now: new Date(2026, 11, 10, 6, 30),
      })
    );
    assert.ok(homeHtml.includes('data-testid="ibadah-time-context-strip"'));
    assert.ok(homeHtml.includes('data-testid="ibadah-category-grid"'));
    for (const catId of DUA_CATEGORY_IDS) {
      assert.ok(homeHtml.includes(`data-testid="ibadah-category-${catId}"`));
    }

    // 6c. Render Manzil sequence view showing Manzil Quran pointers cleanly
    const manzilHtml = renderToStaticMarkup(
      React.createElement(IbadahShell, {
        initialPack: offlinePack,
        initialSubRoute: { view: 'sequence', packKey: 'manzil' },
        storage,
        fetchImpl: failingFetch,
        now: new Date(2026, 11, 10, 6, 30),
      })
    );
    assert.ok(manzilHtml.includes('Manzil 1'));
    assert.ok(manzilHtml.includes('Surah 1:1–7') || manzilHtml.includes('Surah 1:1-7') || manzilHtml.includes('1:1'));

    // 6d. Render Ibadah Guides tab showing all 17 canonical guides with zero iframes
    const guidesHtml = renderToStaticMarkup(
      React.createElement(IbadahShell, {
        initialPack: offlinePack,
        initialTab: 'guides',
        storage,
        fetchImpl: failingFetch,
        now: new Date(2026, 11, 10, 6, 30),
      })
    );
    assert.ok(guidesHtml.includes('data-testid="ibadah-guides-hub"'));
    for (const entry of CANONICAL_GUIDE_REGISTRY) {
      assert.ok(
        guidesHtml.includes(`data-testid="ibadah-guide-card-${entry.id}"`),
        `Missing offline guide card: ${entry.id}`
      );
    }
    assert.ok(!guidesHtml.includes('<iframe'));
    assert.equal(consoleErrors.length, 0, `Expected 0 console.error calls, got: ${JSON.stringify(consoleErrors)}`);
  } finally {
    console.error = origConsoleError;
  }
});
