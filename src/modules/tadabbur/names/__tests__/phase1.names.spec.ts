/**
 * Lawaih Tadabbur — Feature #4: Massive Baby Names Library (Phase 1 Test Suite)
 *
 * Verifies:
 *  1. Hanafi Name Audit Lock (rejects unprefixed Allah-exclusive names, astrology/star metadata,
 *     denylisted names, invalid schemas; passes prefixed Abdul/Abdur/Abdus + entire Golden Core Pack)
 *  2. Golden Seed Coverage (all 5 Historical Tiers, all 4 Role Tags, all 5 Origins, Boys & Girls)
 *  3. Offline Search (<16ms across 500+ synthetic corpus, Arabic Tashkeel stripping, meaning search,
 *     and structured filters)
 *  4. Hybrid Offline-First Service + IndexedDB Shortlist & Letter Cache + Airplane Mode resilience
 *  5. Cloudflare D1 Schema (`migrations/tadabbur_names_v1.sql`) + Worker Router
 *     (`worker/routes/tadabburNames.ts` parameterized SQL, FTS5 sanitization, limit cap, Cache-Control,
 *     allowlist CORS) + Ahkam/Aqiqah R2 Registry (4 guides, canonical R2 MP4 keys, zero YouTube)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import {
  AHKAM_AQIQAH_GUIDE_REGISTRY,
  DEFAULT_NAMES_R2_BASE_URL,
  GOLDEN_NAMES_CORE_PACK,
  GOLDEN_SEED_NAMES,
  HanafiNameAuditError,
  NAME_HISTORICAL_TIERS,
  NAME_ORIGINS,
  NAME_ROLE_TAGS,
  NamesHybridService,
  createMemoryNamesStorage,
  normalizeNamesSearchText,
  resolveBabyNamesR2VideoUrl,
  searchNamesOffline,
  validateNameEntry,
  validateNamesCorePack,
  type NameEntry,
} from '../index';

import {
  MAX_NAMES_PAGE_LIMIT,
  NAMES_CACHE_CONTROL,
  handleTadabburNamesRequest,
  sanitizeFts5Query,
  type D1DatabaseLike,
  type NameEntryDbRow,
} from '../../../../../worker/routes/tadabburNames';

function makeValidName(overrides: Partial<NameEntry> = {}): NameEntry {
  return {
    id: 'boy_test_sample',
    gender: 'boy',
    arabic: 'أَحْمَد',
    urdu: 'احمد',
    english: 'Ahmad',
    phonetic: 'Ah-mad',
    meaning: {
      en: 'Highly praised',
      ur: 'بہت تعریف کیا گیا',
    },
    firstLetterEn: 'A',
    firstLetterUr: 'ا',
    tier: 'anbiya',
    roleTag: 'none',
    origin: 'arabic',
    isQuranic: true,
    darulIftaVerified: true,
    ...overrides,
  };
}

describe('Feature #4 Phase 1 — Test 1: Hanafi Name Audit Lock', () => {
  const forbiddenStandaloneAllahNames = [
    'Rahman',
    'Khaliq',
    'Quddus',
    'Razzaq',
    'Ahad',
    'Samad',
    'Qayyum',
    'Subhan',
    'Malik-ul-Mulk',
  ];

  it('hard-rejects unprefixed Allah-exclusive Latin attributes', () => {
    for (const badName of forbiddenStandaloneAllahNames) {
      const candidate = makeValidName({
        id: `bad_${badName.toLowerCase().replace(/[^a-z]/g, '_')}`,
        english: badName,
        firstLetterEn: badName[0].toUpperCase(),
      });
      assert.throws(
        () => validateNameEntry(candidate),
        (err: unknown) =>
          err instanceof HanafiNameAuditError &&
          err.code === 'UNPREFIXED_ALLAH_EXCLUSIVE_NAME',
        `Expected "${badName}" to be rejected as UNPREFIXED_ALLAH_EXCLUSIVE_NAME`
      );
    }
  });

  it('hard-rejects unprefixed Allah-exclusive Arabic/Urdu attributes like "الرحمن"', () => {
    const candidate = makeValidName({
      id: 'bad_arabic_rahman',
      english: 'SafeLabel',
      firstLetterEn: 'S',
      arabic: 'الرَّحْمٰن',
      urdu: 'الرحمن',
    });
    assert.throws(
      () => validateNameEntry(candidate),
      (err: unknown) =>
        err instanceof HanafiNameAuditError &&
        err.code === 'UNPREFIXED_ALLAH_EXCLUSIVE_NAME'
    );
  });

  it('passes valid prefixed servitude forms (Abdul Rahman, Abdur Rahman, Abdul Khaliq)', () => {
    const validPrefixed = [
      makeValidName({
        id: 'boy_abdul_rahman',
        english: 'Abdul Rahman',
        arabic: 'عَبْدُ الرَّحْمٰن',
        urdu: 'عبدالرحمٰن',
      }),
      makeValidName({
        id: 'boy_abdur_rahman',
        english: 'Abdur Rahman',
        arabic: 'عَبْدُ الرَّحْمٰن',
        urdu: 'عبدالرحمٰن',
      }),
      makeValidName({
        id: 'boy_abdul_khaliq_check',
        english: 'Abdul Khaliq',
        arabic: 'عَبْدُ الْخَالِق',
        urdu: 'عبدالخالق',
      }),
    ];

    for (const entry of validPrefixed) {
      assert.doesNotThrow(() => validateNameEntry(entry));
    }
  });

  it('hard-rejects astrology / star-based naming metadata ("sitare ke hisab se", zodiac, horoscope)', () => {
    const astrologyCases = [
      makeValidName({
        id: 'bad_astro_tag',
        metadataTags: ['sitare ke hisab se'],
      }),
      makeValidName({
        id: 'bad_zodiac_meaning',
        meaning: { en: 'Lucky zodiac star sign child', ur: 'اچھا نام' },
      }),
      makeValidName({
        id: 'bad_urdu_astro',
        historicalNote: { en: 'Traditional note', ur: 'ستارے کے حساب سے نام' },
      }),
    ];

    for (const candidate of astrologyCases) {
      assert.throws(
        () => validateNameEntry(candidate),
        (err: unknown) =>
          err instanceof HanafiNameAuditError && err.code === 'ASTROLOGY_TAG_REJECTED'
      );
    }
  });

  it('hard-rejects denylisted non-Islamic / tyrannical names (Shaitan, Firawn)', () => {
    for (const bad of ['Shaitan', 'Firawn']) {
      assert.throws(
        () =>
          validateNameEntry(
            makeValidName({
              id: `bad_${bad.toLowerCase()}`,
              english: bad,
              firstLetterEn: bad[0].toUpperCase(),
            })
          ),
        (err: unknown) =>
          err instanceof HanafiNameAuditError && err.code === 'DENYLISTED_UNISLAMIC_NAME'
      );
    }
  });

  it('passes 100% of GOLDEN_NAMES_CORE_PACK with zero violations or duplicate IDs', () => {
    assert.doesNotThrow(() => validateNamesCorePack(GOLDEN_NAMES_CORE_PACK));
  });
});

describe('Feature #4 Phase 1 — Test 2: Golden Seed Coverage', () => {
  it('covers all 5 Historical Tiers, all 4 Role Tags, all 5 Origins, and both Boys & Girls', () => {
    assert.ok(GOLDEN_SEED_NAMES.length >= 25, 'Expected substantial golden starter pack');

    const tiers = new Set(GOLDEN_SEED_NAMES.map((n) => n.tier));
    const roles = new Set(GOLDEN_SEED_NAMES.map((n) => n.roleTag));
    const origins = new Set(GOLDEN_SEED_NAMES.map((n) => n.origin));
    const genders = new Set(GOLDEN_SEED_NAMES.map((n) => n.gender));

    for (const tier of NAME_HISTORICAL_TIERS) {
      assert.ok(tiers.has(tier), `Missing NameHistoricalTier in golden seed: ${tier}`);
    }
    for (const role of NAME_ROLE_TAGS) {
      assert.ok(roles.has(role), `Missing NameRoleTag in golden seed: ${role}`);
    }
    for (const origin of NAME_ORIGINS) {
      assert.ok(origins.has(origin), `Missing NameOrigin in golden seed: ${origin}`);
    }
    assert.ok(genders.has('boy'), 'Golden seed must include boy names');
    assert.ok(genders.has('girl'), 'Golden seed must include girl names');
  });
});

describe('Feature #4 Phase 1 — Test 3: Offline Search (<16ms, Diacritics, Meanings, Filters)', () => {
  it('matches diacritized Arabic "مُحَمَّد" when searching unvoweled "محمد"', () => {
    assert.equal(normalizeNamesSearchText('مُحَمَّد'), normalizeNamesSearchText('محمد'));
    const hits = searchNamesOffline(GOLDEN_SEED_NAMES, 'محمد');
    assert.ok(hits.length > 0, 'Expected Arabic match for محمد');
    assert.equal(hits[0].id, 'boy_muhammad');
  });

  it('matches names by English and Urdu meaning (e.g. "patience")', () => {
    const hits = searchNamesOffline(GOLDEN_SEED_NAMES, 'patience');
    const ids = new Set(hits.map((h) => h.id));
    assert.ok(ids.has('boy_sabir') || ids.has('boy_ayyub'), 'Expected patience-meaning hit');
  });

  it('applies structured filters accurately (gender, tier, roleTag, origin, isQuranic, maxLength)', () => {
    const turkishCommanders = searchNamesOffline(GOLDEN_SEED_NAMES, '', {
      gender: 'boy',
      origin: 'turkish',
      roleTag: 'commander_leader',
    });
    assert.ok(turkishCommanders.length >= 2);
    assert.ok(turkishCommanders.every((n) => n.origin === 'turkish' && n.roleTag === 'commander_leader'));

    const shortQuranicGirls = searchNamesOffline(GOLDEN_SEED_NAMES, '', {
      gender: 'girl',
      isQuranic: true,
      maxLength: 5,
    });
    assert.ok(shortQuranicGirls.some((n) => n.id === 'girl_noor'));
    assert.ok(shortQuranicGirls.every((n) => n.english.replace(/[^a-zA-Z]/g, '').length <= 5));
  });

  it('executes under 16ms average per query across a synthetic 500-name corpus', () => {
    const corpus: NameEntry[] = [];
    for (let i = 0; i < 500; i++) {
      const base = GOLDEN_SEED_NAMES[i % GOLDEN_SEED_NAMES.length];
      corpus.push({
        ...base,
        id: `${base.id}_syn_${i}`,
        english: i < GOLDEN_SEED_NAMES.length ? base.english : `${base.english}${i}`,
      });
    }

    // Warm WeakMap index
    searchNamesOffline(corpus, 'Muhammad');

    const queries = ['محمد', 'patience', 'Maryam', 'Salahuddin', 'Noor', 'Tariq', 'Fatimah', 'Abdur'];
    const t0 = performance.now();
    for (const q of queries) {
      const res = searchNamesOffline(corpus, q, { limit: 30 });
      assert.ok(res.length > 0, `Expected results for query "${q}"`);
    }
    const avgMs = (performance.now() - t0) / queries.length;
    assert.ok(avgMs < 16, `Expected <16ms average offline search, got ${avgMs.toFixed(2)}ms`);
  });
});

describe('Feature #4 Phase 1 — Test 4: Hybrid Service, Shortlist & Airplane Mode', () => {
  it('boots offline cleanly when fetch rejects and persists independent Boys/Girls shortlists', async () => {
    const storage = createMemoryNamesStorage();
    const rejectingFetch: typeof fetch = async () => {
      throw new TypeError('Failed to fetch (Airplane Mode)');
    };

    const service = new NamesHybridService({
      storage,
      apiBaseUrl: 'https://lawaih.zainaxes.com',
      fetchImpl: rejectingFetch,
      isOnline: () => false,
    });

    const boot = await service.bootOffline();
    assert.ok(boot.entries.length >= GOLDEN_SEED_NAMES.length);

    // Search & letter & tier queries succeed offline with zero rejections
    const searchRes = await service.searchNames({ query: 'Maryam', gender: 'girl' });
    assert.equal(searchRes.source, 'offline_core');
    assert.ok(searchRes.items.some((n) => n.id === 'girl_maryam'));

    const tierRes = await service.getNamesByTier({ tier: 'anbiya', gender: 'boy' });
    assert.equal(tierRes.source, 'offline_core');
    assert.ok(tierRes.items.every((n) => n.tier === 'anbiya' && n.gender === 'boy'));

    // Independent Boys & Girls shortlists
    const boyToggle = await service.toggleShortlist('boy', 'boy_muhammad');
    assert.equal(boyToggle.isSaved, true);
    const girlToggle = await service.toggleShortlist('girl', 'girl_maryam');
    assert.equal(girlToggle.isSaved, true);

    const shortlist = await service.getShortlist();
    assert.deepEqual(shortlist.boy, ['boy_muhammad']);
    assert.deepEqual(shortlist.girl, ['girl_maryam']);

    const boyEntries = await service.getShortlistedEntries('boy');
    const girlEntries = await service.getShortlistedEntries('girl');
    assert.equal(boyEntries.length, 1);
    assert.equal(boyEntries[0].id, 'boy_muhammad');
    assert.equal(girlEntries.length, 1);
    assert.equal(girlEntries[0].id, 'girl_maryam');
  });

  it('merges online D1 edge pages and caches letter buckets for subsequent offline revisits', async () => {
    const storage = createMemoryNamesStorage();
    let online = true;
    const edgeExtraName = makeValidName({
      id: 'boy_anas_d1_edge',
      english: 'Anas',
      arabic: 'أَنَس',
      urdu: 'انس',
      phonetic: 'A-nas',
      firstLetterEn: 'A',
      firstLetterUr: 'ا',
      tier: 'ashab',
      meaning: { en: 'Affection, friendly companionship', ur: 'محبت اور انسیت' },
    });

    const mockFetch: typeof fetch = async () =>
      new Response(
        JSON.stringify({
          items: [edgeExtraName],
          nextCursor: null,
          hasMore: false,
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      );

    const service = new NamesHybridService({
      storage,
      apiBaseUrl: 'https://lawaih.zainaxes.com',
      fetchImpl: mockFetch,
      isOnline: () => online,
    });

    await service.bootOffline();

    // Online fetch populates letter_cache for boy:en:A
    const onlinePage = await service.getNamesByLetter({
      gender: 'boy',
      script: 'en',
      letter: 'A',
    });
    assert.equal(onlinePage.source, 'hybrid_merged');
    assert.ok(onlinePage.items.some((n) => n.id === 'boy_anas_d1_edge'));

    // Now simulate going offline — cached edge name must still be served!
    online = false;
    const offlineRevisit = await service.getNamesByLetter({
      gender: 'boy',
      script: 'en',
      letter: 'A',
    });
    assert.equal(offlineRevisit.source, 'offline_letter_cache');
    assert.ok(offlineRevisit.items.some((n) => n.id === 'boy_anas_d1_edge'));
  });
});

describe('Feature #4 Phase 1 — Test 5: D1 Schema, Worker Router Security & Ahkam R2 Registry', () => {
  it('validates migrations/tadabbur_names_v1.sql table, indexes, FTS5 virtual table, and triggers', () => {
    const sqlPath = path.resolve(process.cwd(), 'migrations/tadabbur_names_v1.sql');
    const sql = fs.readFileSync(sqlPath, 'utf8');

    assert.match(sql, /CREATE TABLE IF NOT EXISTS names_entries/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_names_gender_letter_en/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_names_gender_letter_ur/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_names_tier/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_names_role_tag/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_names_origin/i);
    assert.match(sql, /CREATE INDEX IF NOT EXISTS idx_names_quranic_verified/i);
    assert.match(sql, /CREATE VIRTUAL TABLE IF NOT EXISTS names_fts USING fts5/i);
    assert.match(sql, /AFTER INSERT ON names_entries/i);
    assert.match(sql, /AFTER DELETE ON names_entries/i);
    assert.match(sql, /AFTER UPDATE ON names_entries/i);
  });

  it('executes parameterized D1 queries, sanitizes FTS5 injection, caps limit<=50, sets Cache-Control & allowlist CORS', async () => {
    const capturedCalls: Array<{ sql: string; bindings: unknown[] }> = [];
    const sampleRow: NameEntryDbRow = {
      id: 'boy_muhammad',
      gender: 'boy',
      arabic: 'مُحَمَّد',
      urdu: 'محمد',
      english: 'Muhammad',
      phonetic: 'Mu-ham-mad',
      meaning_en: 'The Most Praised One',
      meaning_ur: 'کثرت سے تعریف کیا گیا',
      first_letter_en: 'M',
      first_letter_ur: 'م',
      tier: 'anbiya',
      role_tag: 'none',
      origin: 'arabic',
      is_quranic: 1,
      quran_reference: 'Surah Muhammad 47:2',
      historical_note_en: 'Final Messenger of Allah.',
      historical_note_ur: 'خاتم النبیین۔',
      darul_ifta_verified: 1,
      citation_label: 'Naam Rakhne ke Ahkam',
    };

    const mockDb: D1DatabaseLike = {
      prepare(sql: string) {
        return {
          bind(...values: unknown[]) {
            capturedCalls.push({ sql, bindings: values });
            return {
              bind: () => {
                throw new Error('Unexpected chained bind');
              },
              async all<T>() {
                return { results: [sampleRow] as unknown as T[] };
              },
            };
          },
          async all<T>() {
            return { results: [] as T[] };
          },
        };
      },
    };

    const env = {
      TADABBUR_DB: mockDb,
      TADABBUR_ALLOWED_ORIGINS: 'https://lawaih.zainaxes.com,http://localhost:3000',
    };

    // FTS5 injection sanitization unit check
    const sanitized = sanitizeFts5Query('Muhammad OR 1=1; DROP TABLE names_entries;--');
    assert.ok(sanitized);
    assert.ok(!sanitized.includes(';'));
    assert.ok(!sanitized.includes('--'));
    assert.ok(!/\bOR\b/.test(sanitized));
    assert.ok(sanitized.startsWith('"Muhammad"*'));

    // Allowed origin + oversized limit (999 -> capped to 50 -> fetchLimit 51)
    const searchReq = new Request(
      'https://lawaih.zainaxes.com/api/tadabbur/names/search?q=Muhammad%20OR%201%3D1%3B%20DROP%20TABLE%20names_entries&limit=999&gender=boy',
      { headers: { Origin: 'https://lawaih.zainaxes.com' } }
    );
    const searchRes = await handleTadabburNamesRequest(searchReq, env);
    assert.equal(searchRes.status, 200);
    assert.equal(searchRes.headers.get('Cache-Control'), NAMES_CACHE_CONTROL);
    assert.equal(searchRes.headers.get('Access-Control-Allow-Origin'), 'https://lawaih.zainaxes.com');

    const payload = (await searchRes.json()) as { items: NameEntry[]; limit: number };
    assert.equal(payload.limit, MAX_NAMES_PAGE_LIMIT);
    assert.equal(payload.items[0].id, 'boy_muhammad');

    // Verify parameterized bindings (zero raw injection into SQL string)
    assert.equal(capturedCalls.length, 1);
    assert.ok(!capturedCalls[0].sql.includes('DROP TABLE'));
    assert.ok(capturedCalls[0].sql.includes('names_fts MATCH ?'));
    assert.equal(capturedCalls[0].bindings[capturedCalls[0].bindings.length - 2], MAX_NAMES_PAGE_LIMIT + 1);

    // Evil origin must NOT receive Access-Control-Allow-Origin & OPTIONS preflight must 403
    const evilGet = await handleTadabburNamesRequest(
      new Request('https://lawaih.zainaxes.com/api/tadabbur/names/by-tier?tier=anbiya', {
        headers: { Origin: 'https://evil.example' },
      }),
      env
    );
    assert.equal(evilGet.status, 200);
    assert.equal(evilGet.headers.get('Access-Control-Allow-Origin'), null);

    const evilOptions = await handleTadabburNamesRequest(
      new Request('https://lawaih.zainaxes.com/api/tadabbur/names/by-tier?tier=anbiya', {
        method: 'OPTIONS',
        headers: { Origin: 'https://evil.example' },
      }),
      env
    );
    assert.equal(evilOptions.status, 403);
  });

  it('verifies AHKAM_AQIQAH_GUIDE_REGISTRY has 4 guides with canonical R2 MP4 keys and zero YouTube links', () => {
    assert.equal(AHKAM_AQIQAH_GUIDE_REGISTRY.length, 4);

    for (const guide of AHKAM_AQIQAH_GUIDE_REGISTRY) {
      assert.match(guide.r2Key, /^videos\/baby-names\/[a-z0-9/_-]+\.mp4$/i);
      const url = resolveBabyNamesR2VideoUrl(guide.r2Key);
      assert.equal(url, `${DEFAULT_NAMES_R2_BASE_URL}/${guide.r2Key}`);
      const serialized = JSON.stringify(guide);
      assert.ok(!/youtube|youtu\.be|oembed/i.test(serialized), `Found YouTube reference in ${guide.id}`);
    }

    // Path traversal rejection check
    assert.equal(resolveBabyNamesR2VideoUrl('videos/baby-names/../secret.mp4'), null);
  });
});
