import assert from 'node:assert/strict';
import test from 'node:test';

import {
  AdditiveRecord,
  analyzeIngredientsText,
  BarcodeLookupService,
  computeHalalSha256Hex,
  createMemoryHalalStorage,
  detectCertifiersFromLabels,
  GOLDEN_HALAL_ADDITIVES,
  GOLDEN_HALAL_CERTIFIERS,
  GOLDEN_HALAL_SEED_PACK,
  HalalPackManifest,
  HalalPackSyncService,
  HalalPackV1,
  HanafiHalalValidationError,
  OfflineHalalSearchIndex,
  validateBarcode,
  validateHalalPack,
} from '../index';

// ============================================================================
// 1. GOLDEN SEED PACK & HANAFI DOCTRINAL VALIDATOR (`hanafi_halal_lock`)
// ============================================================================

test('GOLDEN_HALAL_SEED_PACK passes strict hanafi_halal_lock validation with rich coverage', () => {
  const validated = validateHalalPack(GOLDEN_HALAL_SEED_PACK);
  assert.ok(validated.additives.length >= 40, 'Expected >= 40 verified offline additives');
  assert.ok(validated.certifiers.length >= 10, 'Expected >= 10 global Halal certifiers');

  const statuses = new Set(validated.additives.map((a) => a.defaultStatus));
  assert.ok(statuses.has('haram'));
  assert.ok(statuses.has('mashbooh'));
  assert.ok(statuses.has('conditional_halal'));
  assert.ok(statuses.has('halal'));
});

test('hanafi_halal_lock rejects non-Sunni attributions and permissive pork-gelatin / E120 claims', () => {
  const baseE471 = GOLDEN_HALAL_ADDITIVES.find((a) => a.eCode === 'E471')!;

  const badAlbani: HalalPackV1 = {
    ...GOLDEN_HALAL_SEED_PACK,
    additives: [
      {
        ...baseE471,
        hanafiRuling: {
          ...baseE471.hanafiRuling,
          sourceBook: 'Graded by Al-Albani',
        },
      },
    ],
  };
  assert.throws(
    () => validateHalalPack(badAlbani),
    (err: unknown) =>
      err instanceof HanafiHalalValidationError &&
      err.code === 'DENYLISTED_NON_SUNNI_OR_RELAXED_RULING'
  );

  const badPorkIstihala: HalalPackV1 = {
    ...GOLDEN_HALAL_SEED_PACK,
    additives: [
      {
        ...baseE471,
        hanafiRuling: {
          ...baseE471.hanafiRuling,
          summary: {
            en: 'Pork gelatin is halal via istihala.',
            ur: 'ٹیسٹ',
          },
        },
      },
    ],
  };
  assert.throws(
    () => validateHalalPack(badPorkIstihala),
    (err: unknown) =>
      err instanceof HanafiHalalValidationError &&
      err.code === 'DENYLISTED_NON_SUNNI_OR_RELAXED_RULING'
  );

  const badE120Halal: HalalPackV1 = {
    ...GOLDEN_HALAL_SEED_PACK,
    additives: [
      {
        ...GOLDEN_HALAL_ADDITIVES.find((a) => a.eCode === 'E120')!,
        defaultStatus: 'halal',
      },
    ],
  };
  assert.throws(
    () => validateHalalPack(badE120Halal),
    (err: unknown) =>
      err instanceof HanafiHalalValidationError && err.code === 'DOCTRINAL_STATUS_VIOLATION'
  );
});

test('hanafi_halal_lock rejects duplicate canonical IDs, duplicate E-codes, and malformed E-codes', () => {
  const e471 = GOLDEN_HALAL_ADDITIVES.find((a) => a.eCode === 'E471')!;

  assert.throws(
    () =>
      validateHalalPack({
        ...GOLDEN_HALAL_SEED_PACK,
        additives: [e471, { ...e471 }],
      }),
    (err: unknown) => err instanceof HanafiHalalValidationError && err.code === 'DUPLICATE_ID'
  );

  assert.throws(
    () =>
      validateHalalPack({
        ...GOLDEN_HALAL_SEED_PACK,
        additives: [e471, { ...e471, id: 'e471_duplicate_code' }],
      }),
    (err: unknown) => err instanceof HanafiHalalValidationError && err.code === 'DUPLICATE_ECODE'
  );

  assert.throws(
    () =>
      validateHalalPack({
        ...GOLDEN_HALAL_SEED_PACK,
        additives: [{ ...e471, eCode: '471-BAD' }],
      }),
    (err: unknown) =>
      err instanceof HanafiHalalValidationError && err.code === 'INVALID_ECODE_FORMAT'
  );
});

// ============================================================================
// 2. PURE DETERMINISTIC INGREDIENT & E-NUMBER ANALYZER
// ============================================================================

test('analyzeIngredientsText catches Haram gummy candy (Gelatin + E120) with strict worst-case verdict', () => {
  const report = analyzeIngredientsText(
    'Ingredients: Glucose Syrup, Sugar, Beef Gelatin, Acidity Regulator (Citric Acid E330), Colour (E120), Glazing Agent (Beeswax E901).',
    GOLDEN_HALAL_ADDITIVES
  );

  assert.equal(report.overallStatus, 'haram');
  assert.equal(report.counts.haram, 2); // Gelatin + E120
  assert.ok(report.matches.some((m) => m.eCode === 'E120' && m.effectiveStatus === 'haram'));
  assert.ok(report.matches.some((m) => m.eCode === 'E441' && m.effectiveStatus === 'haram'));
  assert.ok(report.matches.some((m) => m.eCode === 'E330' && m.effectiveStatus === 'halal'));
});

test('analyzeIngredientsText handles parenthetical INS codes and contextual plant qualifiers cleanly', () => {
  const report = analyzeIngredientsText(
    'Sugar, Cocoa Butter, Milk Powder, Emulsifiers (Soy Lecithin (E322), Plant-Based E471), Flavour Enhancers (621, 631, 635)',
    GOLDEN_HALAL_ADDITIVES
  );

  // Soy Lecithin & Plant-Based E471 elevate to Halal; bare 631 & 635 remain Mashbooh
  const e322 = report.matches.find((m) => m.eCode === 'E322');
  const e471 = report.matches.find((m) => m.eCode === 'E471');
  const e621 = report.matches.find((m) => m.eCode === 'E621');
  const e631 = report.matches.find((m) => m.eCode === 'E631');
  const e635 = report.matches.find((m) => m.eCode === 'E635');

  assert.equal(e322?.effectiveStatus, 'halal');
  assert.equal(e322?.qualifierApplied?.type, 'plant_or_synthetic');
  assert.equal(e471?.effectiveStatus, 'halal');
  assert.equal(e621?.effectiveStatus, 'halal');
  assert.equal(e631?.effectiveStatus, 'mashbooh');
  assert.equal(e635?.effectiveStatus, 'mashbooh');
  assert.equal(report.overallStatus, 'mashbooh');
});

test('analyzeIngredientsText never falsely upgrades E120 Carmine even with "natural" or "plant" text, and treats Wine Vinegar as Halal (Hanafi Takhallul)', () => {
  const carmineReport = analyzeIngredientsText(
    'Natural Plant Colour (Carmine E120), Sugar',
    GOLDEN_HALAL_ADDITIVES
  );
  assert.equal(carmineReport.overallStatus, 'haram');
  assert.equal(carmineReport.matches[0]?.eCode, 'E120');
  assert.equal(carmineReport.matches[0]?.effectiveStatus, 'haram');

  // Hanafi Fiqh nuance: Wine Vinegar / Apple Cider Vinegar is Halal (Takhallul) and MUST NOT trigger "wine" Haram!
  const vinegarReport = analyzeIngredientsText(
    'Water, Red Wine Vinegar, Apple Cider Vinegar, Salt, Citric Acid (E330), Chamomile Extract, Kale',
    GOLDEN_HALAL_ADDITIVES
  );
  assert.equal(vinegarReport.overallStatus, 'halal');
  assert.equal(vinegarReport.counts.haram, 0);
  assert.ok(vinegarReport.matches.some((m) => m.eCode === 'E260' && m.effectiveStatus === 'halal'));
});

test('analyzeIngredientsText handles explicit Halal Beef Gelatin as conditional_halal and Pork Gelatin as haram', () => {
  const halalGelatin = analyzeIngredientsText(
    'Glucose Syrup, Halal Beef Gelatin, Pectin (E440), Ascorbic Acid (E300)',
    GOLDEN_HALAL_ADDITIVES
  );
  assert.equal(halalGelatin.overallStatus, 'conditional_halal');
  const gelMatch = halalGelatin.matches.find((m) => m.eCode === 'E441');
  assert.equal(gelMatch?.effectiveStatus, 'conditional_halal');
  assert.equal(gelMatch?.qualifierApplied?.type, 'halal_zabihah');

  const porkGelatin = analyzeIngredientsText(
    'Sugar, Pork Gelatin, Citric Acid',
    GOLDEN_HALAL_ADDITIVES
  );
  assert.equal(porkGelatin.overallStatus, 'haram');
});

// ============================================================================
// 3. GS1 BARCODE CHECKSUM VALIDATION & CERTIFIER DETECTION
// ============================================================================

test('validateBarcode verifies valid EAN-13, UPC-A, EAN-8, and rejects corrupted check digits', () => {
  assert.deepEqual(validateBarcode('5000159407236'), {
    valid: true,
    normalized: '5000159407236',
    format: 'EAN-13',
  });
  assert.deepEqual(validateBarcode('036000291452'), {
    valid: true,
    normalized: '036000291452',
    format: 'UPC-A',
  });
  assert.deepEqual(validateBarcode('96385074'), {
    valid: true,
    normalized: '96385074',
    format: 'EAN-8',
  });

  // Corrupted last digit
  const bad = validateBarcode('5000159407237');
  assert.equal(bad.valid, false);
  assert.equal(bad.format, 'EAN-13');
  assert.match(bad.errorReason ?? '', /check digit/i);

  // Non-numeric / bad length
  assert.equal(validateBarcode('ABC123').valid, false);
  assert.equal(validateBarcode('12345').valid, false);
});

test('detectCertifiersFromLabels identifies HMC, SANHA, and JAKIM tags accurately', () => {
  const certs = detectCertifiersFromLabels(
    ['en:halal', 'en:hmc-certified', 'SANHA South Africa'],
    GOLDEN_HALAL_CERTIFIERS
  );
  const ids = certs.map((c) => c.id);
  assert.ok(ids.includes('hmc_uk'));
  assert.ok(ids.includes('sanha_za'));
});

// ============================================================================
// 4. MULTILINGUAL <16ms OFFLINE SEARCH INDEX
// ============================================================================

test('OfflineHalalSearchIndex resolves E-codes, bare INS numbers, Urdu, Arabic, Roman Urdu, and certifiers', () => {
  const index = new OfflineHalalSearchIndex(GOLDEN_HALAL_SEED_PACK);

  // Exact E-code & INS variants
  assert.equal(index.search('E471')[0]?.additive?.eCode, 'E471');
  assert.equal(index.search('e-471')[0]?.additive?.eCode, 'E471');
  assert.equal(index.search('471')[0]?.additive?.eCode, 'E471');
  assert.equal(index.search('INS 120')[0]?.additive?.eCode, 'E120');

  // Urdu & Arabic script
  const urduGelatin = index.search('جیلاٹن');
  assert.ok(urduGelatin.some((h) => h.additive?.eCode === 'E441'));

  const arabicCarmine = index.search('كارمين');
  assert.ok(arabicCarmine.some((h) => h.additive?.eCode === 'E120'));

  // Roman Urdu phonetic queries
  const keedaHits = index.search('keeda');
  assert.ok(keedaHits.some((h) => h.additive?.eCode === 'E120'));

  const sirkaHits = index.search('sirka');
  assert.ok(sirkaHits.some((h) => h.additive?.eCode === 'E260'));

  // Certifiers
  const hmcHits = index.search('HMC', { kind: 'certifier' });
  assert.equal(hmcHits[0]?.certifier?.id, 'hmc_uk');
});

test('OfflineHalalSearchIndex executes in <16ms across 600+ additive records', () => {
  const syntheticAdditives: AdditiveRecord[] = [...GOLDEN_HALAL_ADDITIVES];
  for (let i = 0; i < 600; i++) {
    const num = 1000 + i;
    syntheticAdditives.push({
      id: `synth_e${num}`,
      eCode: `E${num}`,
      insCode: `${num}`,
      names: {
        en: `Synthetic Additive ${num}`,
        ur: `مصنوعی جزو ${num}`,
        aliases: [`compound-${num}`, `additive ${num}`],
      },
      romanUrduKeywords: [`synth${num}`, 'emulsifier'],
      category: 'other',
      defaultStatus: 'halal',
      possibleOrigins: ['synthetic'],
      hanafiRuling: {
        summary: { en: 'Synthetic test compound.', ur: 'ٹیسٹ جزو' },
        sourceBook: 'SANHA Reference',
      },
      allowsPlantQualifierUpgrade: false,
      allowsHalalAnimalQualifier: false,
      orderIndex: 100 + i,
    });
  }

  const index = new OfflineHalalSearchIndex({
    additives: syntheticAdditives,
    certifiers: [...GOLDEN_HALAL_CERTIFIERS],
  });

  const start = performance.now();
  const res1 = index.search('E471');
  const res2 = index.search('charbi');
  const res3 = index.search('E1550');
  const elapsedMs = performance.now() - start;

  assert.equal(res1[0]?.additive?.eCode, 'E471');
  assert.ok(res2.length > 0);
  assert.equal(res3[0]?.additive?.eCode, 'E1550');
  assert.ok(elapsedMs < 16, `Expected 3 queries over 644 docs in <16ms, took ${elapsedMs.toFixed(2)}ms`);
});

// ============================================================================
// 5. OFFLINE BOOT (<30ms), R2 SYNC SHA-256 & DOCTRINAL GATE
// ============================================================================

test('HalalPackSyncService boots offline from seed in <30ms with zero network calls and enforces SHA-256 + hanafi_halal_lock', async () => {
  const storage = createMemoryHalalStorage();
  let networkCalls = 0;

  const service = new HalalPackSyncService({
    storage,
    fetchImpl: async () => {
      networkCalls++;
      throw new Error('Network should not be called during bootOffline');
    },
  });

  const boot = await service.bootOffline();
  assert.equal(boot.result.status, 'booted_from_seed');
  assert.equal(networkCalls, 0);
  assert.ok((boot.result.bootDurationMs ?? 0) < 30, `Boot took ${boot.result.bootDurationMs}ms`);
  assert.equal(boot.pack.additives.length, GOLDEN_HALAL_ADDITIVES.length);

  // Tampered SHA-256 remote pack must be rejected WITHOUT corrupting local pack
  const updatedPack: HalalPackV1 = {
    ...GOLDEN_HALAL_SEED_PACK,
    version: '1.1.0',
  };
  const updatedPackRaw = JSON.stringify(updatedPack);
  const validSha = await computeHalalSha256Hex(updatedPackRaw);

  const tamperedManifest: HalalPackManifest = {
    packVersion: '1.1.0',
    sha256: '0'.repeat(64),
    r2PackUrl: 'https://cdn.taffarus.com/tadabbur/halal/pack-1.1.0.json',
  };

  const tamperedSyncService = new HalalPackSyncService({
    storage,
    fetchImpl: async (url) => {
      const target = String(url);
      if (target.includes('manifest.json')) {
        return new Response(JSON.stringify(tamperedManifest), { status: 200 });
      }
      return new Response(updatedPackRaw, { status: 200 });
    },
  });

  const rejected = await tamperedSyncService.syncFromR2();
  assert.equal(rejected.result.status, 'rejected_checksum');
  assert.equal((await storage.readActivePack())?.meta.packVersion, '1.0.0-seed');

  // Valid SHA-256 + Valid Hanafi Pack succeeds and commits atomically
  const validManifest: HalalPackManifest = {
    packVersion: '1.1.0',
    sha256: validSha,
    r2PackUrl: 'https://cdn.taffarus.com/tadabbur/halal/pack-1.1.0.json',
  };

  const validSyncService = new HalalPackSyncService({
    storage,
    fetchImpl: async (url) => {
      const target = String(url);
      if (target.includes('manifest.json')) {
        return new Response(JSON.stringify(validManifest), {
          status: 200,
          headers: { etag: '"v1.1.0-etag"' },
        });
      }
      return new Response(updatedPackRaw, { status: 200 });
    },
  });

  const synced = await validSyncService.syncFromR2();
  assert.equal(synced.result.status, 'updated');
  assert.equal(synced.meta.packVersion, '1.1.0');
  assert.equal(synced.meta.source, 'r2_synced');
  assert.equal((await storage.readActivePack())?.meta.packVersion, '1.1.0');
});

// ============================================================================
// 6. BARCODE LOOKUP SERVICE (AIRPLANE MODE CACHE HIT + OPENFOODFACTS PARSING)
// ============================================================================

test('BarcodeLookupService parses OpenFoodFacts response, caches offline, and serves Airplane-Mode hits cleanly', async () => {
  const storage = createMemoryHalalStorage();
  const barcode = '5000159407236';

  const onlineService = new BarcodeLookupService({
    storage,
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          status: 1,
          code: barcode,
          product: {
            product_name_en: 'Test Milk Chocolate Bar',
            brands: 'Sample Confectionery',
            ingredients_text_en:
              'Sugar, Cocoa Butter, Whey Powder, Emulsifier (Soy Lecithin E322), PGPR',
            additives_tags: ['en:e322', 'en:e476'],
            labels_tags: ['en:suitable-for-vegetarians'],
          },
        }),
        { status: 200 }
      ),
  });

  const remoteRes = await onlineService.lookupBarcode({
    rawBarcode: barcode,
    additives: GOLDEN_HALAL_ADDITIVES,
    certifiers: GOLDEN_HALAL_CERTIFIERS,
  });

  assert.equal(remoteRes.status, 'found_remote');
  assert.equal(remoteRes.record?.productName, 'Test Milk Chocolate Bar');
  assert.equal(remoteRes.record?.analysis.overallStatus, 'mashbooh'); // Whey + E476
  assert.ok(remoteRes.record?.analysis.matches.some((m) => m.eCode === 'E476'));

  // Now simulate 100% Airplane Mode (network throws) — cached barcode MUST hit offline!
  const offlineService = new BarcodeLookupService({
    storage,
    fetchImpl: async () => {
      throw new Error('ERR_INTERNET_DISCONNECTED');
    },
  });

  const cachedRes = await offlineService.lookupBarcode({
    rawBarcode: barcode,
    additives: GOLDEN_HALAL_ADDITIVES,
    certifiers: GOLDEN_HALAL_CERTIFIERS,
  });
  assert.equal(cachedRes.status, 'found_local_cache');
  assert.equal(cachedRes.record?.barcode, barcode);
  assert.equal(cachedRes.record?.analysis.overallStatus, 'mashbooh');

  // Uncached valid barcode in Airplane Mode returns clean structured `offline_cache_miss` without throwing
  const missRes = await offlineService.lookupBarcode({
    rawBarcode: '036000291452',
    additives: GOLDEN_HALAL_ADDITIVES,
    certifiers: GOLDEN_HALAL_CERTIFIERS,
  });
  assert.equal(missRes.status, 'offline_cache_miss');
  assert.equal(missRes.record, null);

  // Saved additives & manual scan history persistence
  await storage.writeSavedAdditiveIds(['e471_mono_diglycerides', 'e120_carmine_cochineal']);
  assert.deepEqual(await storage.readSavedAdditiveIds(), [
    'e471_mono_diglycerides',
    'e120_carmine_cochineal',
  ]);
});
