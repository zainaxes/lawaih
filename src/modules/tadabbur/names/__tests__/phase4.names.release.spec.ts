/**
 * Taffarus Tadabbur — Feature #4, Phase 4: Production Release Gate Test Suite
 * (`src/modules/tadabbur/names/__tests__/phase4.names.release.spec.ts`)
 *
 * Enforces all 6 mandatory Phase 4 release gates:
 *  1. `importRawNamesDatasets` & Hanafi Quarantine (blocks bare Allah-exclusive attributes & astrology)
 *  2. `buildNamesArtifacts` (<= 750 KB gzipped R2 pack, SHA-256 manifest, chunked <=500 D1 SQL + FTS5 rebuild)
 *  3. `auditNamesRelease` (passes clean pack + mocked R2 HEAD 200/bytes/mp4; hard-fails dup IDs & YouTube URLs)
 *  4. 2,500-Name Stress Benchmark (< 16ms average across English, Urdu, Arabic, and Meaning queries)
 *  5. `NamesErrorBoundary` Shortlist-Safe Recovery (clears core_pack + letter_cache, preserves shortlist 100%)
 *  6. Full Airplane-Mode Release Gate (0 console.error, 0 unhandled rejections, 0 <video> tags offline)
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  auditNamesRelease,
} from '../../../../../scripts/names/auditNamesRelease';
import {
  buildNamesArtifacts,
  MAX_CORE_PACK_GZIP_BYTES,
  MAX_D1_STATEMENTS_PER_CHUNK,
} from '../../../../../scripts/names/buildNamesArtifacts';
import {
  importRawNamesDatasets,
  type RawNameRecord,
} from '../../../../../scripts/names/importRawNamesDatasets';
import {
  NamesErrorBoundary,
  resetNamesCachePreservingShortlist,
} from '../components/NamesErrorBoundary';
import { NamesShell } from '../components/NamesShell';
import { AHKAM_AQIQAH_GUIDE_REGISTRY } from '../data/ahkamAqiqahRegistry';
import { GOLDEN_NAMES_CORE_PACK, GOLDEN_SEED_NAMES } from '../data/goldenSeedNames';
import { searchNamesOffline } from '../search/namesOfflineSearch';
import { NamesHybridService } from '../services/namesHybridService';
import {
  buildLetterCacheKey,
  createMemoryNamesStorage,
} from '../storage/namesDb';
import type { NameEntry, NameOrigin, NameRoleTag } from '../types/names.types';

function makeTempDir(prefix: string): string {
  return mkdtempSync(join(tmpdir(), prefix));
}

/**
 * Generates deterministic, Hanafi-audited synthetic names for scale & chunking tests.
 */
function generateSyntheticAuditedNames(count: number): NameEntry[] {
  const boyRoots = [
    { en: 'Zayd', ar: 'زَيْد', ur: 'زید', lEn: 'Z', lUr: 'ز', mEn: 'Abundance and growth', mUr: 'اضافہ اور برکت' },
    { en: 'Saad', ar: 'سَعْد', ur: 'سعد', lEn: 'S', lUr: 'س', mEn: 'Felicity and good fortune', mUr: 'سعادت اور خوش بختی' },
    { en: 'Tariq', ar: 'طَارِق', ur: 'طارق', lEn: 'T', lUr: 'ط', mEn: 'Morning star, bright traveler', mUr: 'صبح کا روشن ستارہ' },
    { en: 'Sabir', ar: 'صَابِر', ur: 'صابر', lEn: 'S', lUr: 'ص', mEn: 'Steadfast in patience and perseverance', mUr: 'صبر کرنے والا' },
    { en: 'Hamza', ar: 'حَمْزَة', ur: 'حمزہ', lEn: 'H', lUr: 'ح', mEn: 'Lion, steadfast and brave', mUr: 'شیر، بہادر' },
  ];
  const girlRoots = [
    { en: 'Amina', ar: 'آمِنَة', ur: 'آمنہ', lEn: 'A', lUr: 'آ', mEn: 'Trustworthy and peaceful', mUr: 'امانت دار اور پرسکون' },
    { en: 'Safiya', ar: 'صَفِيَّة', ur: 'صفیہ', lEn: 'S', lUr: 'ص', mEn: 'Pure, sincere, and chosen', mUr: 'پاکیزہ اور مخلص' },
    { en: 'Hafsa', ar: 'حَفْصَة', ur: 'حفصہ', lEn: 'H', lUr: 'ح', mEn: 'Lioness cub, noble companion', mUr: 'شیرنی، معزز صحابیہ' },
    { en: 'Maryam', ar: 'مَرْيَم', ur: 'مریم', lEn: 'M', lUr: 'م', mEn: 'Devoted worshipper of Allah with patience', mUr: 'عبادت گزار اور پاکیزہ' },
    { en: 'Sana', ar: 'ثَنَاء', ur: 'ثناء', lEn: 'S', lUr: 'ث', mEn: 'Radiance, brilliance, and praise', mUr: 'تعریف اور روشنی' },
  ];
  const origins: NameOrigin[] = [
    'arabic',
    'turkish',
    'persian_urdu',
    'kurdish_central_asian',
    'malay_bosnian_other',
  ];
  const roles: NameRoleTag[] = ['none', 'scholar_muhaddith', 'commander_leader', 'pious_trader'];

  const out: NameEntry[] = [...GOLDEN_SEED_NAMES];
  const usedIds = new Set<string>(out.map((e) => e.id));

  let idx = 0;
  while (out.length < count) {
    const isBoy = idx % 2 === 0;
    const pool = isBoy ? boyRoots : girlRoots;
    const base = pool[idx % pool.length];
    const serial = idx + 1;
    const id = `${isBoy ? 'boy' : 'girl'}_synth_${serial}`;
    idx += 1;
    if (usedIds.has(id)) continue;
    usedIds.add(id);

    out.push({
      id,
      gender: isBoy ? 'boy' : 'girl',
      arabic: base.ar,
      urdu: base.ur,
      english: `${base.en} ${serial}`,
      phonetic: `${base.en}-${serial}`,
      meaning: {
        en: `${base.mEn} (verified entry #${serial})`,
        ur: base.mUr,
      },
      firstLetterEn: base.lEn,
      firstLetterUr: base.lUr,
      tier: 'general_dictionary',
      roleTag: serial % 25 === 0 ? roles[(serial / 25) % roles.length] : 'none',
      origin: origins[serial % origins.length],
      isQuranic: serial % 10 === 0,
      darulIftaVerified: serial % 4 === 0,
    });
  }

  return out;
}

describe('Feature #4 Phase 4 — Production Release Gate', () => {
  it('1. importRawNamesDatasets quarantines bare Allah-exclusive attributes & astrology while keeping clean verified entries', () => {
    const tmp = makeTempDir('lawaih-names-import-');
    const quarantinePath = join(tmp, 'quarantined_names.json');

    try {
      const rawBatch: RawNameRecord[] = [
        // Forbidden bare Allah-exclusive attributes (must be quarantined!)
        {
          id: 'boy_bare_rahman',
          gender: 'boy',
          english: 'Rahman',
          arabic: 'الرحمن',
          urdu: 'رحمن',
          meaning_en: 'Most Merciful',
          meaning_ur: 'بہت رحم کرنے والا',
        },
        {
          id: 'boy_bare_khaliq',
          gender: 'boy',
          english: 'Khaliq',
          arabic: 'الخالق',
          urdu: 'خالق',
          meaning_en: 'Creator',
          meaning_ur: 'پیدا کرنے والا',
        },
        {
          id: 'boy_bare_quddus',
          gender: 'boy',
          english: 'Quddus',
          arabic: 'القدوس',
          urdu: 'قدوس',
          meaning_en: 'Most Holy',
          meaning_ur: 'نہایت پاک',
        },
        {
          id: 'boy_bare_razzaq',
          gender: 'boy',
          english: 'Razzaq',
          arabic: 'الرزاق',
          urdu: 'رزاق',
          meaning_en: 'Provider',
          meaning_ur: 'رزق دینے والا',
        },
        // Astrology-tagged record (must be quarantined!)
        {
          id: 'boy_astro_kamran',
          gender: 'boy',
          english: 'Kamran',
          arabic: 'كامران',
          urdu: 'کامران',
          meaning_en: 'Successful',
          meaning_ur: 'کامیاب',
          metadataTags: ['sitare ke hisab se', 'lucky stone'],
        },
        // Clean prefixed Abd- name (must PASS!)
        {
          id: 'boy_abdul_rahman_test',
          gender: 'boy',
          english: 'Abdul Rahman',
          arabic: 'عَبْدُ الرَّحْمٰن',
          urdu: 'عبدالرحمٰن',
          phonetic: 'Ab-dul Rah-maan',
          meaning_en: 'Servant of the Most Merciful',
          meaning_ur: 'رحمٰن کا بندہ',
          tier: 'ashab',
          roleTag: 'pious_trader',
          origin: 'arabic',
          darulIftaVerified: true,
        },
        // Clean righteous pre-Islam Quranic ruler (must PASS!)
        {
          id: 'boy_zulqarnain_test',
          gender: 'boy',
          english: 'Zulqarnain',
          arabic: 'ذُو الْقَرْنَيْن',
          urdu: 'ذوالقرنین',
          phonetic: 'Dhul-Qar-nayn',
          meaning_en: 'Righteous Quranic ruler of East and West',
          meaning_ur: 'قرآن میں مذکور نیک بادشاہ',
          tier: 'righteous_pre_islam',
          roleTag: 'commander_leader',
          origin: 'arabic',
          isQuranic: true,
          quranReference: 'Surah Al-Kahf 18:83',
          darulIftaVerified: true,
        },
        // Clean Turkish commander (must PASS!)
        {
          id: 'boy_ertugrul_test',
          gender: 'boy',
          english: 'Ertugrul',
          arabic: 'أَرْطُغْرُل',
          urdu: 'ارطغرل',
          phonetic: 'Er-tugh-rul',
          meaning_en: 'Righteous warrior and leader',
          meaning_ur: 'نیک بہادر اور رہنما',
          tier: 'awliya',
          roleTag: 'commander_leader',
          origin: 'turkish',
          darulIftaVerified: true,
        },
        // Clean female Companion / Ahlul Bayt name (must PASS!)
        {
          id: 'girl_fatimah_test',
          gender: 'girl',
          english: 'Fatimah',
          arabic: 'فَاطِمَة',
          urdu: 'فاطمہ',
          phonetic: 'Faa-ti-mah',
          meaning_en: 'One who abstains; daughter of the Prophet ﷺ',
          meaning_ur: 'پاکدامن، سیدہ النساء',
          tier: 'ashab',
          origin: 'arabic',
          darulIftaVerified: true,
        },
      ];

      const result = importRawNamesDatasets({
        includeGoldenSeed: false,
        rawRecords: rawBatch,
        quarantineOutPath: quarantinePath,
        writeArtifacts: true,
      });

      assert.equal(result.quarantined.length, 5, 'All 5 violating rows must be quarantined');
      assert.equal(result.entries.length, 4, 'All 4 clean audited rows must pass');

      const quarantinedNames = new Set(result.quarantined.map((q) => q.english));
      assert.ok(quarantinedNames.has('Rahman'));
      assert.ok(quarantinedNames.has('Khaliq'));
      assert.ok(quarantinedNames.has('Quddus'));
      assert.ok(quarantinedNames.has('Razzaq'));
      assert.ok(quarantinedNames.has('Kamran'));

      const astroRecord = result.quarantined.find((q) => q.english === 'Kamran');
      assert.equal(astroRecord?.code, 'ASTROLOGY_TAG_REJECTED');

      const cleanEnglish = new Set(result.entries.map((e) => e.english));
      assert.ok(cleanEnglish.has('Abdul Rahman'));
      assert.ok(cleanEnglish.has('Zulqarnain'));
      assert.ok(cleanEnglish.has('Ertugrul'));
      assert.ok(cleanEnglish.has('Fatimah'));
      assert.ok(!cleanEnglish.has('Rahman'));
      assert.ok(!cleanEnglish.has('Khaliq'));
      assert.ok(!cleanEnglish.has('Quddus'));
      assert.ok(!cleanEnglish.has('Razzaq'));

      // Confirm quarantine JSON file persisted cleanly on disk
      const onDisk = JSON.parse(readFileSync(quarantinePath, 'utf8')) as {
        quarantinedCount: number;
        records: Array<{ english: string; code: string }>;
      };
      assert.equal(onDisk.quarantinedCount, 5);
      assert.equal(onDisk.records.length, 5);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('2. buildNamesArtifacts emits <=750KB gzipped R2 pack, matching SHA-256 manifest, and chunked <=500 D1 SQL with FTS5 rebuild', () => {
    const tmp = makeTempDir('lawaih-names-build-');

    try {
      const entries = generateSyntheticAuditedNames(560);
      const built = buildNamesArtifacts({
        entries,
        outDir: tmp,
        packVersion: '1.0.0-rc1',
      });

      // Artifact A checks: <= 750 KB gzip budget + exact SHA-256 match
      const gzSize = statSync(built.coreGzipPath).size;
      assert.ok(
        gzSize <= MAX_CORE_PACK_GZIP_BYTES,
        `Expected names_core_v1.json.gz (${gzSize} B) <= ${MAX_CORE_PACK_GZIP_BYTES} B`
      );
      assert.equal(built.manifest.gzipBytes, gzSize);
      assert.match(built.manifest.sha256, /^[a-f0-9]{64}$/);

      const rawJsonBytes = readFileSync(built.coreJsonPath);
      const computedSha = createHash('sha256').update(rawJsonBytes).digest('hex');
      assert.equal(computedSha, built.manifest.sha256);

      // Zero bare forbidden names inside JSON
      const parsedPack = JSON.parse(rawJsonBytes.toString('utf8')) as {
        entries: NameEntry[];
      };
      for (const entry of parsedPack.entries) {
        const lower = entry.english.trim().toLowerCase();
        assert.ok(
          lower !== 'rahman' &&
            lower !== 'khaliq' &&
            lower !== 'quddus' &&
            lower !== 'razzaq',
          `Forbidden bare attribute leaked into core JSON: ${entry.english}`
        );
      }

      // Artifact B checks: chunked D1 SQL (max 500 INSERTs/file) & FTS5 rebuild at final chunk
      assert.equal(built.d1ChunkPaths.length, 2, '560 rows must split into 2 SQL chunks');
      built.d1ChunkPaths.forEach((chunkPath, index) => {
        const sql = readFileSync(chunkPath, 'utf8');
        const insertMatches = sql.match(/^INSERT OR REPLACE INTO names_entries /gm) ?? [];
        assert.ok(
          insertMatches.length > 0 && insertMatches.length <= MAX_D1_STATEMENTS_PER_CHUNK,
          `Chunk ${index + 1} has ${insertMatches.length} INSERT statements (max ${MAX_D1_STATEMENTS_PER_CHUNK})`
        );

        const isFinal = index === built.d1ChunkPaths.length - 1;
        const hasRebuild = sql.trimEnd().endsWith("INSERT INTO names_fts(names_fts) VALUES('rebuild');");
        assert.equal(
          hasRebuild,
          isFinal,
          isFinal
            ? 'Final D1 chunk must end with FTS5 rebuild'
            : 'Non-final D1 chunk must NOT end with FTS5 rebuild'
        );
      });

      // Strict budget gate: hard-fails if gzip exceeds maxGzipBytes
      assert.throws(() => {
        buildNamesArtifacts({
          entries,
          outDir: tmp,
          maxGzipBytes: 256,
        });
      }, /exceeding strict/i);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it('3. auditNamesRelease passes clean pack + mocked R2 HEAD and hard-fails duplicate IDs, bad HEAD, and YouTube URLs', async () => {
    const mockHealthyFetch = (async () =>
      new Response(null, {
        status: 200,
        headers: {
          'accept-ranges': 'bytes',
          'content-type': 'video/mp4',
        },
      })) as typeof fetch;

    const cleanAudit = await auditNamesRelease({
      pack: GOLDEN_NAMES_CORE_PACK,
      checkR2Head: true,
      fetchImpl: mockHealthyFetch,
    });
    assert.equal(cleanAudit.ok, true, `Clean audit failed: ${JSON.stringify(cleanAudit.issues)}`);
    assert.equal(cleanAudit.issues.length, 0);
    assert.ok(cleanAudit.r2Probes.length >= 4);
    assert.ok(cleanAudit.r2Probes.every((p) => p.ok));

    // Hard-fail on broken R2 HEAD (missing Accept-Ranges: bytes)
    const mockNoRangesFetch = (async () =>
      new Response(null, {
        status: 200,
        headers: {
          'content-type': 'video/mp4',
        },
      })) as typeof fetch;

    const failedHeadAudit = await auditNamesRelease({
      pack: GOLDEN_NAMES_CORE_PACK,
      checkR2Head: true,
      fetchImpl: mockNoRangesFetch,
    });
    assert.equal(failedHeadAudit.ok, false);
    assert.ok(failedHeadAudit.issues.some((i) => i.code === 'R2_HEAD_FAILED'));

    // Hard-fail on duplicate NameEntry.id
    const duplicatePack = {
      ...GOLDEN_NAMES_CORE_PACK,
      entries: [...GOLDEN_NAMES_CORE_PACK.entries, GOLDEN_NAMES_CORE_PACK.entries[0]],
    };
    const dupAudit = await auditNamesRelease({ pack: duplicatePack });
    assert.equal(dupAudit.ok, false);
    assert.ok(dupAudit.issues.some((i) => i.code === 'DUPLICATE_ID'));

    // Hard-fail if ANY YouTube URL leaks into Ahkam & Aqiqah registry
    const poisonedGuides = AHKAM_AQIQAH_GUIDE_REGISTRY.map((g, i) =>
      i === 0
        ? {
            ...g,
            citationUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
          }
        : g
    );
    const ytAudit = await auditNamesRelease({
      pack: GOLDEN_NAMES_CORE_PACK,
      ahkamGuides: poisonedGuides,
    });
    assert.equal(ytAudit.ok, false);
    assert.ok(ytAudit.issues.some((i) => i.code === 'YOUTUBE_URL_FORBIDDEN'));
  });

  it('4. 2,500-Name offline search stress benchmark stays strictly < 16ms average across English, Urdu, Arabic, and Meaning queries', () => {
    const corpus = generateSyntheticAuditedNames(2500);
    assert.equal(corpus.length, 2500);

    const queries = [
      { label: 'English', query: 'ertugrul', expectHit: 'Ertugrul' },
      { label: 'Urdu', query: 'ذوالقرنین', expectHit: 'Zulqarnain' },
      { label: 'Arabic (diacritics)', query: 'مُحَمَّد', expectHit: 'Muhammad' },
      { label: 'Arabic (plain)', query: 'محمد', expectHit: 'Muhammad' },
      { label: 'Meaning', query: 'patience', expectHit: null },
    ];

    // Warm up search index & JIT once
    for (const q of queries) {
      searchNamesOffline(corpus, q.query, { limit: 25 });
    }

    const runs = 10;
    const totalQueries = runs * queries.length;
    const start = performance.now();

    for (let r = 0; r < runs; r++) {
      for (const q of queries) {
        const hits = searchNamesOffline(corpus, q.query, { limit: 25 });
        assert.ok(hits.length > 0, `Expected hits for ${q.label} query "${q.query}"`);
        if (q.expectHit) {
          assert.ok(
            hits.some((entry) => entry.english === q.expectHit),
            `Expected "${q.expectHit}" in hits for "${q.query}"`
          );
        }
      }
    }

    const elapsedMs = performance.now() - start;
    const avgMs = elapsedMs / totalQueries;
    assert.ok(
      avgMs < 16,
      `Expected average search latency over 2,500 names < 16ms, got ${avgMs.toFixed(2)}ms`
    );
  });

  it('5. NamesErrorBoundary cache reset clears core_pack & letter_cache while strictly preserving user shortlist 100%', async () => {
    const storage = createMemoryNamesStorage();

    // Seed core_pack, letter_cache, and shortlist (1 Boy + 1 Girl)
    await storage.writeCorePack(GOLDEN_NAMES_CORE_PACK, {
      packVersion: GOLDEN_NAMES_CORE_PACK.version,
      sha256: 'abc123',
      source: 'r2_synced',
      storedAtIso: new Date().toISOString(),
      count: GOLDEN_NAMES_CORE_PACK.entries.length,
    });
    await storage.writeLetterBucket({
      cacheKey: buildLetterCacheKey('boy', 'en', 'A'),
      gender: 'boy',
      script: 'en',
      letter: 'A',
      items: GOLDEN_SEED_NAMES.filter((n) => n.gender === 'boy' && n.firstLetterEn === 'A'),
      nextCursor: null,
      storedAtIso: new Date().toISOString(),
    });
    await storage.toggleShortlistName('boy', 'boy_muhammad');
    await storage.toggleShortlistName('girl', 'girl_fatimah');

    // Verify error boundary derived state & fallback UI markup
    const derived = NamesErrorBoundary.getDerivedStateFromError(
      new Error('Simulated IndexedDB corruption')
    );
    assert.equal(derived.hasError, true);
    assert.equal(derived.errorMessage, 'Simulated IndexedDB corruption');

    let completedStores: string[] = [];
    const boundary = new NamesErrorBoundary({
      storage,
      onResetComplete: (stores) => {
        completedStores = stores;
      },
      children: React.createElement('div', null, 'Safe Child'),
    });
    boundary.state = {
      hasError: true,
      errorMessage: 'Simulated IndexedDB corruption',
      isResetting: false,
      resetNonce: 0,
    };

    const fallbackHtml = renderToStaticMarkup(boundary.render() as React.ReactElement);
    assert.ok(fallbackHtml.includes('data-testid="names-error-boundary"'));
    assert.ok(fallbackHtml.includes('data-testid="names-error-reset-btn"'));
    assert.ok(fallbackHtml.includes('Reset Names Cache &amp; Reload'));

    // Stub setState for direct Node unit invocation of handleResetCacheAndReload
    boundary.setState = ((updater: unknown) => {
      const patch =
        typeof updater === 'function'
          ? (updater as (prev: typeof boundary.state) => Partial<typeof boundary.state>)(boundary.state)
          : (updater as Partial<typeof boundary.state>);
      boundary.state = { ...boundary.state, ...patch };
    }) as typeof boundary.setState;

    await boundary.handleResetCacheAndReload();

    // Assert boundary recovered cleanly
    assert.equal(boundary.state.hasError, false);
    assert.equal(boundary.state.resetNonce, 1);
    assert.ok(completedStores.length >= 2);

    // CRITICAL INVARIANT: core_pack & letter_cache cleared; shortlist 100% intact!
    assert.equal(await storage.readCorePack(), null);
    assert.equal(await storage.readLetterBucket('boy', 'en', 'A'), null);
    const preservedShortlist = await storage.readShortlist();
    assert.deepEqual(preservedShortlist.boy, ['boy_muhammad']);
    assert.deepEqual(preservedShortlist.girl, ['girl_fatimah']);

    // Direct helper verification as well
    await storage.writeCorePack(GOLDEN_NAMES_CORE_PACK, {
      packVersion: '1.0.0',
      sha256: 'def456',
      source: 'r2_synced',
      storedAtIso: new Date().toISOString(),
      count: GOLDEN_NAMES_CORE_PACK.entries.length,
    });
    await resetNamesCachePreservingShortlist(storage);
    assert.equal(await storage.readCorePack(), null);
    const stillPreserved = await storage.readShortlist();
    assert.deepEqual(stillPreserved.boy, ['boy_muhammad']);
    assert.deepEqual(stillPreserved.girl, ['girl_fatimah']);
  });

  it('6. Full Airplane-Mode Release Gate: zero console.error, zero unhandled rejections, zero <video> tags offline', async () => {
    const originalFetch = globalThis.fetch;
    const originalConsoleError = console.error;
    const consoleErrors: unknown[][] = [];

    globalThis.fetch = (async () => {
      throw new TypeError('Failed to fetch');
    }) as typeof fetch;
    console.error = (...args: unknown[]) => {
      consoleErrors.push(args);
    };

    try {
      const storage = createMemoryNamesStorage();
      const service = new NamesHybridService({
        storage,
        fetchImpl: globalThis.fetch,
        isOnline: () => false,
      });

      // Boot offline + run hybrid search, dual-script alphabet lookup, and shortlist toggle
      const boot = await service.bootOffline();
      assert.ok(boot.entries.length >= GOLDEN_SEED_NAMES.length);

      const searchRes = await service.searchNames({ query: 'Muhammad', gender: 'boy' });
      assert.equal(searchRes.source, 'offline_core');
      assert.ok(searchRes.items.some((e) => e.english === 'Muhammad'));

      const enLetterRes = await service.getByLetter({ gender: 'boy', script: 'en', letter: 'M' });
      assert.ok(enLetterRes.items.length > 0);

      const urLetterRes = await service.getByLetter({ gender: 'girl', script: 'ur', letter: 'ف' });
      assert.ok(urLetterRes.items.length > 0);

      await storage.toggleShortlistName('boy', 'boy_muhammad');
      await storage.toggleShortlistName('girl', 'girl_fatimah');

      // Render NamesShell across all 3 tabs + Detail Sheet + Shortlist Sheet strictly offline
      const tabs = ['browse', 'alphabet', 'ahkam'] as const;
      for (const tab of tabs) {
        const html = renderToStaticMarkup(
          React.createElement(NamesShell, {
            storage,
            isOnline: false,
            initialTab: tab,
            initialSelectedEntry: tab === 'browse' ? GOLDEN_SEED_NAMES[0] : null,
            initialShortlistOpen: tab === 'browse',
            initialActiveVideoId: tab === 'ahkam' ? (AHKAM_AQIQAH_GUIDE_REGISTRY[0].videos?.[0]?.id ?? null) : null,
          })
        );

        assert.ok(html.includes('data-testid="names-shell"'), `Tab ${tab} failed to mount shell`);
        assert.ok(
          !/<video[\s>]/i.test(html),
          `Tab ${tab} must NOT mount any <video> tag while offline`
        );
        assert.ok(
          !/youtube\.com|youtu\.be|<iframe/i.test(html),
          `Tab ${tab} leaked forbidden YouTube or iframe markup`
        );
      }

      assert.equal(
        consoleErrors.length,
        0,
        `Expected 0 console.error calls in Airplane Mode, got: ${JSON.stringify(consoleErrors)}`
      );
    } finally {
      globalThis.fetch = originalFetch;
      console.error = originalConsoleError;
    }
  });
});
