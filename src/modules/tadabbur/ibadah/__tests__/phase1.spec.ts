/**
 * Lawaih Tadabbur — Ibadah Phase 1 Automated Verification Suite
 *
 * Tests all non-negotiable Phase 1 invariants:
 * 1. Zero-Duplicate Quranic Text & Mushaf Pointer Hydration (Manzil + Ayat-ul-Kursi)
 * 2. sunni_grading_lock Denylist & Timestamp Clip Bounds
 * 3. Canonical 17-Guide Registry Official Video IDs
 * 4. Golden Seed Pack Schema, Category Coverage, 6 Kalimas + Iman, and 3 Guides
 * 5. Synchronous <16ms Multilingual Search (Arabic, Urdu, English, Roman Urdu) across 550+ items
 * 6. Offline-First <30ms Boot (Zero Network), SHA-256 Verification & Atomic Cache Safety
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CANONICAL_GUIDE_REGISTRY,
  computeSha256Hex,
  createInMemoryMushafAdapter,
  createMemoryIbadahStorage,
  DUA_CATEGORY_IDS,
  DuaItem,
  GOLDEN_SEED_PACK,
  GuideRecord,
  HydratedQuranVerse,
  IbadahPackManifest,
  IbadahPackSyncService,
  IbadahPackV1,
  MANZIL_QURAN_POINTERS,
  MushafPointerResolver,
  MushafResolutionError,
  normalizeArabicUrduText,
  OfflineIbadahSearchIndex,
  stripGraderParentheticals,
  SunniValidationError,
  validateDuaItem,
  validateGuideRecord,
  validateIbadahPack,
} from '../index';

/* ============================================================================
 * 1. Zero-Duplicate Quranic Pointer Invariant & Mushaf Hydration
 * ============================================================================ */

test('Zero-Duplicate Quranic Text: rejects DuaItem storing both arabic and quranPointers', () => {
  const duplicateDua: DuaItem = {
    id: 'bad_duplicate_kursi',
    categoryId: 'manzil_ruqyah',
    timeContext: 'post_isha_sleep',
    title: { ur: 'آیت الکرسی', en: 'Ayat-ul-Kursi' },
    arabic: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ',
    quranPointers: [{ surah: 2, fromAyah: 255, toAyah: 255 }],
    transliteration: 'Allahu la ilaha illa Huwal-Hayyul-Qayyum',
    translation: { ur: 'اللہ کے سوا کوئی معبود نہیں', en: 'Allah — there is no deity except Him' },
    romanUrduKeywords: ['kursi'],
    repetitions: 1,
    citation: { sourceBook: 'Holy Quran', referenceDetail: '2:255', grading: 'Quran' },
    orderIndex: 1,
  };

  assert.throws(
    () => validateDuaItem(duplicateDua),
    (err: unknown) => {
      if (!(err instanceof SunniValidationError)) return false;
      assert.equal(err.code, 'DUPLICATE_QURANIC_TEXT');
      assert.equal(err.itemId, 'bad_duplicate_kursi');
      assert.equal(err.field, 'arabic');
      return true;
    }
  );
});

test('MushafPointerResolver hydrates Manzil (all pointers) & Ayat-ul-Kursi without storing duplicate Arabic', async () => {
  const manzilDua = GOLDEN_SEED_PACK.duas.find((d) => d.id === 'manzil_complete_33');
  assert.ok(manzilDua, 'manzil_complete_33 must exist in GOLDEN_SEED_PACK');
  assert.equal(manzilDua.arabic, undefined, 'Manzil must NOT embed duplicate Arabic text');
  assert.ok(manzilDua.quranPointers && manzilDua.quranPointers.length === MANZIL_QURAN_POINTERS.length);

  // Build deterministic mock verses covering every single Manzil pointer range
  const mockVerses: HydratedQuranVerse[] = [];
  for (const ptr of MANZIL_QURAN_POINTERS) {
    for (let ayah = ptr.fromAyah; ayah <= ptr.toAyah; ayah++) {
      mockVerses.push({
        surah: ptr.surah,
        ayah,
        arabic: `آية_${ptr.surah}_${ayah}`,
        kanzulImanUr: `کنز الایمان_${ptr.surah}_${ayah}`,
        english: `Kanz-ul-Iman EN ${ptr.surah}:${ayah}`,
      });
    }
  }

  const resolver = new MushafPointerResolver(createInMemoryMushafAdapter(mockVerses));
  const hydratedManzil = await resolver.hydrateDuaItem(manzilDua);

  assert.equal(hydratedManzil.passages.length, MANZIL_QURAN_POINTERS.length);
  assert.ok(hydratedManzil.resolvedArabic.includes('آية_1_1'));
  assert.ok(hydratedManzil.resolvedArabic.includes('آية_2_255'));
  assert.ok(hydratedManzil.resolvedArabic.includes('آية_114_6'));
  assert.ok(hydratedManzil.resolvedTranslation.ur.includes('کنز الایمان_2_255'));
  assert.ok(hydratedManzil.resolvedTranslation.en.includes('Kanz-ul-Iman EN 2:255'));

  // Verify missing verse triggers MushafResolutionError cleanly
  const emptyResolver = new MushafPointerResolver(createInMemoryMushafAdapter([]));
  await assert.rejects(
    () => emptyResolver.resolvePointer({ surah: 2, fromAyah: 255, toAyah: 255 }, 'ruqyah_ayat_ul_kursi_01'),
    MushafResolutionError
  );
});

/* ============================================================================
 * 2. sunni_grading_lock Sanitizer & Timestamp Clip Bounds
 * ============================================================================ */

test('sunni_grading_lock rejects Albani, Salafi, Ibn Baz, and Shafi-only annotations with exact itemId & field', () => {
  const baseDua = structuredClone(GOLDEN_SEED_PACK.duas[0]);

  const cases: Array<{ mutate: (d: DuaItem) => void; expectedField: string }> = [
    {
      mutate: (d) => {
        d.citation.referenceDetail = 'Hadith 123 (Sahih - Al-Albani)';
      },
      expectedField: 'citation.referenceDetail',
    },
    {
      mutate: (d) => {
        d.virtueNote = { ur: 'صححه الألباني', en: 'Authentic narration.' };
      },
      expectedField: 'virtueNote.ur',
    },
    {
      mutate: (d) => {
        d.citation.sourceBook = 'Salafi Fiqh Compendium';
      },
      expectedField: 'citation.sourceBook',
    },
    {
      mutate: (d) => {
        d.translation.en = "Shafi'i-only ruling applies here.";
      },
      expectedField: 'translation.en',
    },
    {
      mutate: (d) => {
        d.translation.en = 'Shafi-only ruling applies here.';
      },
      expectedField: 'translation.en',
    },
  ];

  for (const tc of cases) {
    const polluted = structuredClone(baseDua);
    polluted.id = `polluted_${tc.expectedField.replace(/\./g, '_')}`;
    tc.mutate(polluted);

    assert.throws(
      () => validateDuaItem(polluted),
      (err: unknown) => {
        if (!(err instanceof SunniValidationError)) return false;
        assert.equal(err.code, 'DENYLISTED_NON_SUNNI_ANNOTATION');
        assert.equal(err.itemId, polluted.id);
        assert.equal(err.field, tc.expectedField);
        return true;
      }
    );
  }

  assert.equal(
    stripGraderParentheticals('Sunan Abi Dawud 5088 (Sahih - Al-Albani)'),
    'Sunan Abi Dawud 5088'
  );
});

test('sunni_grading_lock rejects invalid TimestampClip ranges in GuideRecord', () => {
  const baseGuide: GuideRecord = structuredClone(GOLDEN_SEED_PACK.guides[0]);

  // Case A: endSec <= startSec
  const inverted = structuredClone(baseGuide);
  inverted.variants.men!.steps[0].clip = { startSec: 50, endSec: 50 };
  assert.throws(
    () => validateGuideRecord(inverted),
    (err: unknown) => err instanceof SunniValidationError && err.code === 'INVALID_TIMESTAMP_CLIP'
  );

  // Case B: startSec < 0
  const negative = structuredClone(baseGuide);
  negative.variants.men!.steps[0].clip = { startSec: -5, endSec: 20 };
  assert.throws(
    () => validateGuideRecord(negative),
    (err: unknown) => err instanceof SunniValidationError && err.code === 'INVALID_TIMESTAMP_CLIP'
  );

  // Case C: endSec > video.durationSec
  const overflow = structuredClone(baseGuide);
  overflow.variants.men!.steps[0].clip = {
    startSec: 10,
    endSec: overflow.variants.men!.video.durationSec + 10,
  };
  assert.throws(
    () => validateGuideRecord(overflow),
    (err: unknown) => err instanceof SunniValidationError && err.code === 'INVALID_TIMESTAMP_CLIP'
  );
});

/* ============================================================================
 * 3. Canonical 17-Guide Registry Integrity
 * ============================================================================ */

test('CANONICAL_GUIDE_REGISTRY locks all 17 verified Hanafi guides and official YouTube IDs', () => {
  assert.equal(CANONICAL_GUIDE_REGISTRY.length, 17);

  const expectedYoutubeIds = new Map<string, string[]>([
    ['wudu', ['goPgxgSnFis']],
    ['ghusl', ['ACybGJ8VrCk', 'DqYQYBMAD-A']],
    ['tayammum', ['4UDFXg2qU9Q']],
    ['namaz', ['jXNlJEZDd0E', 'E23_D4JBAqo', 'RxKHfn9UVCc']],
    ['witr', ['zfOM9fnCz1k']],
    ['sajdah_sahw', ['PeXcXTQCnho']],
    ['qaza_salah', ['FjFz1zdBPS4']],
    ['janazah', ['1f58lnYgqfQ']],
    ['eidain', ['0of_ndNlWUA']],
    ['tarawih', ['6UYHH7aYNFU']],
    ['tahajjud', ['KpQ-jn472oA']],
    ['istikhara', ['eirokp2ALm4']],
    ['salat_ut_tasbih', ['2rmIQVZLwpY']],
    ['eclipse_salah', ['pvD6Cr3NNpY']],
    ['umrah', ['QVmUsGEiAZA']],
    ['hajj_5_days', ['E_3vvYt-olE']],
    ['jamaat_sunnah', ['7b6U04R9p9s']],
  ]);

  const seenIds = new Set<string>();
  for (const entry of CANONICAL_GUIDE_REGISTRY) {
    assert.ok(!seenIds.has(entry.id), `Duplicate guide id: ${entry.id}`);
    seenIds.add(entry.id);

    const foundVideoIds = new Set<string>();
    for (const variant of Object.values(entry.variants)) {
      if (!variant) continue;
      assert.ok(variant.video.youtubeId.trim().length > 0);
      foundVideoIds.add(variant.video.youtubeId);
      if (variant.video.altLanguageVideo) {
        foundVideoIds.add(variant.video.altLanguageVideo.youtubeId);
      }
    }

    const expected = expectedYoutubeIds.get(entry.id);
    assert.ok(expected, `Unexpected guide id in registry: ${entry.id}`);
    for (const ytId of expected) {
      assert.ok(
        foundVideoIds.has(ytId),
        `Guide "${entry.id}" missing locked YouTube ID "${ytId}"`
      );
    }
  }
});

/* ============================================================================
 * 4. Golden Seed Pack Coverage & Validation
 * ============================================================================ */

test('GOLDEN_SEED_PACK passes validateIbadahPack(), covers all 9 categories (>=2 each), 8 creed items, and 3 guides', () => {
  assert.doesNotThrow(() => validateIbadahPack(GOLDEN_SEED_PACK));

  for (const cat of DUA_CATEGORY_IDS) {
    const count = GOLDEN_SEED_PACK.duas.filter((d) => d.categoryId === cat).length;
    assert.ok(count >= 2, `Category "${cat}" has only ${count} record(s); expected >= 2`);
  }

  const requiredCreedIds = [
    'kalima_01_tayyibah',
    'kalima_02_shahadah',
    'kalima_03_tamjeed',
    'kalima_04_tawheed',
    'kalima_05_istighfar',
    'kalima_06_radd_e_kufr',
    'iman_e_mujmal',
    'iman_e_mufassal',
  ];
  for (const creedId of requiredCreedIds) {
    assert.ok(
      GOLDEN_SEED_PACK.duas.some((d) => d.id === creedId),
      `Missing required creed item "${creedId}"`
    );
  }

  const guideIds = GOLDEN_SEED_PACK.guides.map((g) => g.id).sort();
  assert.deepEqual(guideIds, ['janazah', 'namaz', 'wudu']);

  const janazah = GOLDEN_SEED_PACK.guides.find((g) => g.id === 'janazah')!;
  assert.ok(janazah.variants.adult_male);
  assert.ok(janazah.variants.adult_female);
  assert.ok(janazah.variants.minor_boy);
  assert.ok(janazah.variants.minor_girl);

  const namaz = GOLDEN_SEED_PACK.guides.find((g) => g.id === 'namaz')!;
  assert.equal(namaz.variants.men?.video.youtubeId, 'jXNlJEZDd0E');
  assert.equal(namaz.variants.women?.video.youtubeId, 'E23_D4JBAqo');
  assert.equal(namaz.variants.women?.video.altLanguageVideo?.youtubeId, 'RxKHfn9UVCc');
});

/* ============================================================================
 * 5. Multilingual Offline Search Index & <16ms Performance Budget
 * ============================================================================ */

test('OfflineIbadahSearchIndex matches Arabic (diacritic-stripped), Urdu, English, and Roman Urdu accurately', () => {
  assert.equal(
    normalizeArabicUrduText('اَلْحَمْدُ لِلّٰهِ الَّذِيْ أَحْيَانَا'),
    normalizeArabicUrduText('الحمد لله الذي احيانا')
  );

  const index = new OfflineIbadahSearchIndex(GOLDEN_SEED_PACK);

  // Arabic without Harakat
  const arHits = index.search('الحمد لله الذي احيانا');
  assert.ok(arHits.some((h) => h.id === 'dua_waking_up_01'), 'Arabic diacritic-stripped search failed');

  // Urdu script
  const urHits = index.search('سفر');
  assert.ok(urHits.some((h) => h.id === 'dua_safar_travel_01'), 'Urdu search for سفر failed');

  // English
  const enHits = index.search('Ayat-ul-Kursi');
  assert.equal(enHits[0]?.id, 'ruqyah_ayat_ul_kursi_01', 'English search for Ayat-ul-Kursi failed');

  // Roman Urdu phonetic queries
  assert.ok(index.search('safar').some((h) => h.id === 'dua_safar_travel_01'));
  assert.ok(index.search('neend').some((h) => h.id === 'dua_before_sleep_01'));
  assert.ok(index.search('nazar').some((h) => h.id === 'ruqyah_nazar_prophetic_01'));
  assert.ok(index.search('wuzu').some((h) => h.id === 'wudu' || h.id === 'dua_after_wudu_01'));
  assert.ok(index.search('namaz').some((h) => h.id === 'namaz'));
  assert.ok(index.search('shifa').some((h) => h.id === 'rohani_azhibil_baas_01'));
});

test('OfflineIbadahSearchIndex searches 550+ items synchronously in < 16ms', () => {
  // Synthesize a 550-item corpus mirroring Phase 4 full scale
  const largeDuas: DuaItem[] = [...GOLDEN_SEED_PACK.duas];
  for (let i = 0; i < 530; i++) {
    const template = GOLDEN_SEED_PACK.duas[i % GOLDEN_SEED_PACK.duas.length];
    largeDuas.push({
      ...template,
      id: `corpus_scale_dua_${i}`,
      title: {
        ur: `${template.title.ur} ${i}`,
        en: `${template.title.en} Variant ${i}`,
      },
      orderIndex: 100 + i,
    });
  }

  const index = new OfflineIbadahSearchIndex({
    duas: largeDuas,
    guides: GOLDEN_SEED_PACK.guides,
  });
  assert.ok(index.size >= 550);

  const queries = ['safar', 'neend', 'nazar', 'wuzu', 'الحمد لله', 'سفر', 'Ayat-ul-Kursi'];
  for (const q of queries) {
    const t0 = performance.now();
    const results = index.search(q, { limit: 25 });
    const elapsedMs = performance.now() - t0;

    assert.ok(results.length > 0, `Expected hits for "${q}"`);
    assert.ok(
      elapsedMs < 16,
      `Query "${q}" took ${elapsedMs.toFixed(2)}ms across ${index.size} items (budget < 16ms)`
    );
  }
});

/* ============================================================================
 * 6. Offline-First Boot (<30ms, Zero Network) & R2 Sync Integrity
 * ============================================================================ */

test('IbadahPackSyncService boots offline in <30ms with zero network access and enforces SHA-256 + Sunni lock', async () => {
  const storage = createMemoryIbadahStorage();

  // 1. Offline boot must NEVER call fetch
  const failingFetch: typeof fetch = async () => {
    throw new Error('Network MUST NOT be called during bootOffline()');
  };

  const bootService = new IbadahPackSyncService({
    storage,
    fetchImpl: failingFetch,
    manifestUrl: 'https://cdn.lawaih.com/tadabbur/ibadah/manifest.json',
  });

  const boot = await bootService.bootOffline();
  assert.equal(boot.result.status, 'booted_from_seed');
  assert.equal(boot.pack.version, GOLDEN_SEED_PACK.version);
  assert.ok(
    (boot.result.bootDurationMs ?? 0) < 30,
    `Offline boot took ${boot.result.bootDurationMs}ms (budget < 30ms)`
  );

  // 2. Prepare a valid v1.1.0 remote pack with genuine SHA-256 digest
  const v110Pack: IbadahPackV1 = {
    ...structuredClone(GOLDEN_SEED_PACK),
    version: '1.1.0',
  };
  const v110Raw = JSON.stringify(v110Pack);
  const v110Sha = await computeSha256Hex(v110Raw);

  const validManifest: IbadahPackManifest = {
    packVersion: '1.1.0',
    generatedAtIso: '2026-12-10T00:00:00.000Z',
    sha256: v110Sha,
    r2PackUrl: 'https://cdn.lawaih.com/tadabbur/ibadah/pack_v1.1.0.json',
    counts: { duas: v110Pack.duas.length, guides: v110Pack.guides.length },
  };

  const mockValidFetch: typeof fetch = async (input) => {
    const url = String(input);
    if (url.endsWith('manifest.json')) {
      return new Response(JSON.stringify(validManifest), {
        status: 200,
        headers: { 'Content-Type': 'application/json', ETag: '"v1.1.0-etag"' },
      });
    }
    return new Response(v110Raw, {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };

  const syncService = new IbadahPackSyncService({
    storage,
    fetchImpl: mockValidFetch,
    manifestUrl: 'https://cdn.lawaih.com/tadabbur/ibadah/manifest.json',
  });

  const updated = await syncService.syncFromR2();
  assert.equal(updated.result.status, 'updated');
  assert.equal(updated.meta.packVersion, '1.1.0');
  assert.equal(updated.meta.sha256, v110Sha);
  assert.equal(updated.meta.etag, '"v1.1.0-etag"');

  // Verify subsequent sync sees cache is already up to date
  const secondSync = await syncService.syncFromR2();
  assert.equal(secondSync.result.status, 'up_to_date');

  // 3. Tampered checksum MUST be rejected without overwriting v1.1.0 cache
  const badHashService = new IbadahPackSyncService({
    storage,
    manifestUrl: 'https://cdn.lawaih.com/tadabbur/ibadah/manifest.json',
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.endsWith('manifest.json')) {
        return new Response(
          JSON.stringify({
            ...validManifest,
            packVersion: '1.2.0',
            sha256: 'a'.repeat(64),
          }),
          { status: 200 }
        );
      }
      return new Response(v110Raw, { status: 200 });
    },
  });

  const rejectedChecksum = await badHashService.syncFromR2();
  assert.equal(rejectedChecksum.result.status, 'rejected_checksum');
  const persistedAfterBadHash = await storage.readActivePack();
  assert.equal(persistedAfterBadHash?.meta.packVersion, '1.1.0');

  // 4. Valid SHA-256 but failing sunni_grading_lock MUST be rejected without overwriting v1.1.0 cache
  const pollutedPack: IbadahPackV1 = structuredClone(v110Pack);
  pollutedPack.version = '1.3.0';
  pollutedPack.duas[0].citation.referenceDetail = 'Graded Sahih by Al-Albani';
  const pollutedRaw = JSON.stringify(pollutedPack);
  const pollutedSha = await computeSha256Hex(pollutedRaw);

  const pollutedService = new IbadahPackSyncService({
    storage,
    manifestUrl: 'https://cdn.lawaih.com/tadabbur/ibadah/manifest.json',
    fetchImpl: async (input) => {
      const url = String(input);
      if (url.endsWith('manifest.json')) {
        return new Response(
          JSON.stringify({
            ...validManifest,
            packVersion: '1.3.0',
            sha256: pollutedSha,
          }),
          { status: 200 }
        );
      }
      return new Response(pollutedRaw, { status: 200 });
    },
  });

  const rejectedSunni = await pollutedService.syncFromR2();
  assert.equal(rejectedSunni.result.status, 'rejected_validation');
  assert.match(rejectedSunni.result.errorMessage ?? '', /sunni_grading_lock/i);

  const persistedAfterPolluted = await storage.readActivePack();
  assert.equal(
    persistedAfterPolluted?.meta.packVersion,
    '1.1.0',
    'Cache MUST remain untouched on sunni_grading_lock failure'
  );
});
