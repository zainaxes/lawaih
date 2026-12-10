import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  handleTadabburWorkerRequest,
  buildSafeFts5Query,
  detectHadithCitation,
  reciprocalRankFusion,
  MASAIL_DISCLAIMER,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type KVNamespaceLike,
  type TadabburWorkerEnv,
  type VectorizeIndexLike,
  type WorkersAiLike,
} from '../src/worker/tadabbur/index';

const ROOT_DIR = path.resolve(__dirname, '..');
const MIGRATION_0001 = fs.readFileSync(
  path.join(ROOT_DIR, 'migrations/0001_tadabbur_d1.sql'),
  'utf8'
);
const MIGRATION_0002 = fs.readFileSync(
  path.join(ROOT_DIR, 'migrations/0002_tadabbur_seeds.sql'),
  'utf8'
);

/**
 * Faithful Cloudflare D1 adapter backed by real SQLite (`node:sqlite` DatabaseSync)
 * with foreign_keys = ON and real FTS5 + external-content triggers.
 */
function createSqliteD1Adapter(sqlite: DatabaseSync): D1DatabaseLike {
  return {
    prepare(query: string): D1PreparedStatementLike {
      let bound: unknown[] = [];
      const stmtApi: D1PreparedStatementLike = {
        bind(...values: unknown[]) {
          bound = values;
          return stmtApi;
        },
        async first<T = Record<string, unknown>>(column?: string): Promise<T | null> {
          const stmt = sqlite.prepare(query);
          const row = stmt.get(...(bound as never[])) as Record<string, unknown> | undefined;
          if (!row) return null;
          if (column) return (row[column] as T) ?? null;
          return row as T;
        },
        async all<T = Record<string, unknown>>() {
          const stmt = sqlite.prepare(query);
          const rows = stmt.all(...(bound as never[])) as T[];
          return { results: rows, success: true };
        },
        async run() {
          const stmt = sqlite.prepare(query);
          const info = stmt.run(...(bound as never[]));
          return {
            results: [],
            success: true,
            meta: {
              changes: Number(info.changes ?? 0),
              last_row_id: Number(info.lastInsertRowid ?? 0),
            },
          };
        },
      };
      return stmtApi;
    },
  };
}

function makeDeterministicVector(seed: number, dims = 1024): number[] {
  const vec = new Array<number>(dims).fill(0);
  // Create orthogonal-ish basis peaks around seed bucket so cosine similarity is deterministic
  const base = (seed * 37) % dims;
  for (let i = 0; i < 16; i += 1) {
    vec[(base + i) % dims] = 1 / Math.sqrt(16);
  }
  return vec;
}

function cosineSimilarity(a: number[], b: number[]): number {
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

function createInMemoryVectorize(allowedFilterKeys: string[]): VectorizeIndexLike & {
  size(): number;
} {
  const store = new Map<
    string,
    { id: string; values: number[]; metadata: Record<string, string | number | boolean> }
  >();
  const allowedSet = new Set(allowedFilterKeys);

  return {
    size() {
      return store.size;
    },
    async upsert(vectors) {
      for (const v of vectors) {
        assert.equal(v.values.length, 1024, 'Vectorize expects 1024-dim bge-m3 vectors');
        store.set(v.id, { id: v.id, values: v.values, metadata: v.metadata ?? {} });
      }
      return { count: vectors.length };
    },
    async deleteByIds(ids) {
      for (const id of ids) store.delete(id);
      return { count: ids.length };
    },
    async query(vector, options) {
      const topK = options?.topK ?? 10;
      const filter = options?.filter;
      if (filter) {
        for (const key of Object.keys(filter)) {
          assert.ok(
            allowedSet.has(key),
            `Metadata filter property "${key}" must have a Vectorize metadata index`
          );
        }
      }

      const scored: Array<{ id: string; score: number; metadata: Record<string, unknown> }> = [];
      for (const item of store.values()) {
        if (filter) {
          let matched = true;
          for (const [k, expected] of Object.entries(filter)) {
            if (item.metadata[k] !== expected) {
              matched = false;
              break;
            }
          }
          if (!matched) continue;
        }
        scored.push({
          id: item.id,
          score: cosineSimilarity(vector, item.values),
          metadata: item.metadata,
        });
      }

      scored.sort((a, b) => b.score - a.score);
      return { matches: scored.slice(0, topK), count: Math.min(topK, scored.length) };
    },
  };
}

function createInMemoryKv(): KVNamespaceLike & {
  keys(): string[];
  ttls: Map<string, number | undefined>;
} {
  const store = new Map<string, string>();
  const ttls = new Map<string, number | undefined>();
  return {
    ttls,
    keys() {
      return Array.from(store.keys());
    },
    async get(key: string, type?: 'text' | 'json') {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, value: string, options) {
      store.set(key, value);
      ttls.set(key, options?.expirationTtl);
    },
    async delete(key: string) {
      store.delete(key);
    },
  };
}

test('Phase 3 Pure Search Utils: FTS5 sanitizer, Hadith citation detector, and RRF (K=60)', () => {
  assert.equal(
    buildSafeFts5Query('Does "bleeding" OR NOT break: wudu* (Hanafi)?'),
    '"bleeding"* OR "break"* OR "wudu"* OR "hanafi"*'
  );
  assert.equal(buildSafeFts5Query('وضو اور خون'), '"وضو"* OR "اور"* OR "خون"*');
  assert.equal(buildSafeFts5Query('*** --- ::: ()'), '');

  assert.deepEqual(detectHadithCitation('bukhari 1'), {
    book_slug: 'sahih-bukhari',
    hadith_number_int: 1,
  });
  assert.deepEqual(detectHadithCitation('Sahih Muslim 2564'), {
    book_slug: 'sahih-muslim',
    hadith_number_int: 2564,
  });
  assert.deepEqual(detectHadithCitation('tirmidhi 12'), {
    book_slug: 'jami-tirmidhi',
    hadith_number_int: 12,
  });
  assert.deepEqual(detectHadithCitation('abi dawud 45'), {
    book_slug: 'sunan-abi-dawud',
    hadith_number_int: 45,
  });
  assert.deepEqual(detectHadithCitation("an-nasa'i 100"), {
    book_slug: 'sunan-nasai',
    hadith_number_int: 100,
  });
  assert.deepEqual(detectHadithCitation('ibn majah 55'), {
    book_slug: 'sunan-ibn-majah',
    hadith_number_int: 55,
  });
  assert.equal(detectHadithCitation('intentions and sincerity in islam'), null);

  const fused = reciprocalRankFusion(
    [
      { ids: ['doc-a', 'doc-b', 'doc-c'] },
      { ids: ['doc-b', 'doc-a'] },
    ],
    60
  );
  // doc-a: 1/61 + 1/62, doc-b: 1/62 + 1/61 (tie broken lexicographically -> doc-a first), doc-c: 1/63
  assert.equal(fused[0].id, 'doc-a');
  assert.equal(fused[1].id, 'doc-b');
  assert.equal(fused[2].id, 'doc-c');
  assert.ok(Math.abs(fused[0].score - (1 / 61 + 1 / 62)) < 1e-12);
});

test('Phase 3 D1 Migrations + Full Smoke Test Gate + Cleanup', async () => {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys = ON;');

  // 1. Apply migrations cleanly (twice to verify idempotency under PRAGMA foreign_keys = ON)
  sqlite.exec(MIGRATION_0001);
  sqlite.exec(MIGRATION_0002);
  sqlite.exec(MIGRATION_0001);
  sqlite.exec(MIGRATION_0002);

  // 2. Verify exact taxonomy & registry counts
  const counts = sqlite
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM masail_categories WHERE parent_slug IS NULL) AS masail_parents,
         (SELECT COUNT(*) FROM masail_categories WHERE parent_slug IS NULL AND is_essential_topic = 1) AS masail_essential_parents,
         (SELECT COUNT(*) FROM masail_categories WHERE parent_slug IS NOT NULL) AS masail_subs,
         (SELECT COUNT(*) FROM hadith_topics) AS hadith_topics,
         (SELECT COUNT(*) FROM hadith_topics WHERE portion = 'aqeedah_foundations') AS hadith_p1,
         (SELECT COUNT(*) FROM hadith_topics WHERE portion = 'everyday_sunnah') AS hadith_p2,
         (SELECT COUNT(*) FROM hadith_books) AS hadith_books,
         (SELECT COUNT(*) FROM hadith_books WHERE is_published = 0) AS hadith_books_unpublished,
         (SELECT value FROM corpus_meta WHERE key = 'corpus_version') AS corpus_version`
    )
    .get() as Record<string, number | string>;

  assert.equal(counts.masail_parents, 30, 'Expected exact 30 Masail parent categories');
  assert.equal(counts.masail_essential_parents, 8, 'Expected exact 8 essential Masail parents');
  assert.equal(counts.masail_subs, 150, 'Expected exact 150 Masail sub-categories');
  assert.equal(counts.hadith_topics, 12, 'Expected exact 12 Hadith topics');
  assert.equal(counts.hadith_p1, 4, 'Expected exact 4 Portion 1 Hadith topics');
  assert.equal(counts.hadith_p2, 8, 'Expected exact 8 Portion 2 Hadith topics');
  assert.equal(counts.hadith_books, 6, 'Expected exact 6 Sihah Sitta book rows');
  assert.equal(counts.hadith_books_unpublished, 6, 'All 6 Hadith books must start is_published = 0');
  assert.equal(counts.corpus_version, '1', 'corpus_version must seed as "1"');

  // Verify exact 5 sub-categories per parent (zero overlap / zero imbalance)
  const perParent = sqlite
    .prepare(
      `SELECT parent_slug, COUNT(*) AS cnt
       FROM masail_categories
       WHERE parent_slug IS NOT NULL
       GROUP BY parent_slug`
    )
    .all() as Array<{ parent_slug: string; cnt: number }>;
  assert.equal(perParent.length, 30);
  for (const row of perParent) {
    assert.equal(row.cnt, 5, `Parent ${row.parent_slug} must have exact 5 sub-categories`);
  }

  // Wire Worker Env with real SQLite D1, strict-indexed Vectorize, KV, and BGE-M3 AI mock
  const db = createSqliteD1Adapter(sqlite);
  const masailVec = createInMemoryVectorize(['category_slug', 'subcategory_slug']);
  const hadithVec = createInMemoryVectorize(['book_slug', 'portion_tag', 'topic_slug']);
  const searchKv = createInMemoryKv();
  let aiCallCount = 0;

  const ai: WorkersAiLike = {
    async run(model, inputs) {
      assert.equal(model, '@cf/baai/bge-m3');
      aiCallCount += 1;
      const text = String((inputs.text as string[])?.[0] || '').toLowerCase();
      if (text.includes('blood') || text.includes('wudu')) {
        return { data: [makeDeterministicVector(1)] };
      }
      if (text.includes('zakah') || text.includes('gold')) {
        return { data: [makeDeterministicVector(2)] };
      }
      if (text.includes('intention') || text.includes('niyyah') || text.includes('bukhari')) {
        return { data: [makeDeterministicVector(10)] };
      }
      return { data: [makeDeterministicVector(11)] };
    },
  };

  const env: TadabburWorkerEnv = {
    TADABBUR_DB: db,
    MASAIL_VEC: masailVec,
    HADITH_VEC: hadithVec,
    SEARCH_KV: searchKv,
    AI: ai,
    TADABBUR_ALLOWED_ORIGINS: 'https://lawaih.zainaxes.com,http://localhost:3000',
    R2_PUBLIC_BASE_URL: 'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev',
    TADABBUR_ADMIN_TOKEN: 'smoke-test-admin-secret-token-phase3',
  };

  // 3. Insert 2 test Masail rows (+ 1 draft leak-check row) + 2 test Hadith rows (+ 1 draft) + test vectors
  sqlite
    .prepare(
      `INSERT INTO masail_books (
         slug, title_en, title_ur, author_en, author_ur, language, madhab,
         book_priority, archive_identifier, total_volumes, volumes_manifest_json, is_verified
       ) VALUES (?, ?, ?, ?, ?, ?, 'hanafi', ?, ?, ?, ?, 1)`
    )
    .run(
      'bahar-e-shariat',
      'Bahar-e-Shariat',
      'بہارِ شریعت',
      'Mufti Amjad Ali Azami',
      'مفتی امجد علی اعظمی رحمۃ اللہ علیہ',
      'en',
      1,
      'bahar-e-shariat-canonical',
      3,
      JSON.stringify([{ volume: 1, r2_key: 'tadabbur/masail/books/bahar-e-shariat/v1.pdf' }])
    );

  const insertMasail = sqlite.prepare(
    `INSERT INTO masail_entries (
       id, book_slug, language, category_slug, subcategory_slug,
       title_en, title_ur, ruling_tag, short_answer_en, short_answer_ur,
       verbatim_text, conditions_json, user_questions_text, is_essential,
       pdf_ref_json, ocr_confidence, verification_status, content_sha256
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertMasail.run(
    'bahar-e-shariat-v1-p304-m1',
    'bahar-e-shariat',
    'en',
    'wudu-and-ablution',
    'wudu-nullifiers-and-bleeding',
    'Flowing Blood Breaks Wudu',
    'بہتا ہوا خون وضو توڑ دیتا ہے',
    'breaks_wudu',
    'If blood exits a wound and flows beyond the point of injury, Wudu is broken.',
    'زخم سے خون نکل کر بہہ جائے تو وضو ٹوٹ جاتا ہے۔',
    'Blood or pus exiting from any part of the body breaks Wudu when it flows beyond the site of the wound.',
    JSON.stringify(['Blood must actually flow past the wound edge', 'Stationary drop does not break Wudu']),
    'does bleeding break wudu cut finger blood drop',
    1,
    JSON.stringify({ volume: 1, part: 2, page: 304 }),
    0.99,
    'published',
    'sha256-smoke-m1'
  );

  insertMasail.run(
    'bahar-e-shariat-v1-p879-m2',
    'bahar-e-shariat',
    'en',
    'zakah-and-sadaqah',
    'zakah-nisab-hawl-and-gold-silver',
    'Zakah on Gold Jewelry Held for a Lunar Year',
    'سونے کے زیورات پر زکوٰۃ',
    'fard',
    'Zakah is Fard on gold jewelry reaching Nisab once a complete lunar year (Hawl) passes.',
    'نصاب کو پہنچنے والے سونے کے زیورات پر سال گزرنے پر زکوٰۃ فرض ہے۔',
    'In the Hanafi school, gold and silver jewelry whether worn regularly or stored is subject to 2.5% Zakah at Nisab.',
    JSON.stringify(['Possesses Nisab above basic needs', 'Full lunar year has elapsed']),
    'zakah on gold jewelry worn daily hanafi ruling',
    1,
    JSON.stringify({ volume: 1, part: 5, page: 879 }),
    0.98,
    'published',
    'sha256-smoke-m2'
  );

  // Draft entry must NEVER appear in public endpoints
  insertMasail.run(
    'bahar-e-shariat-v1-p305-m99',
    'bahar-e-shariat',
    'en',
    'wudu-and-ablution',
    'wudu-nullifiers-and-bleeding',
    'Unpublished Draft Wudu Blood Note',
    null,
    'draft',
    'Draft bleeding entry',
    null,
    'Unpublished bleeding draft text',
    '[]',
    'bleeding wudu draft',
    1,
    '{}',
    0.8,
    'draft',
    'sha256-draft'
  );

  await masailVec.upsert!([
    {
      id: 'bahar-e-shariat-v1-p304-m1',
      values: makeDeterministicVector(1),
      metadata: {
        category_slug: 'wudu-and-ablution',
        subcategory_slug: 'wudu-nullifiers-and-bleeding',
      },
    },
    {
      id: 'bahar-e-shariat-v1-p879-m2',
      values: makeDeterministicVector(2),
      metadata: {
        category_slug: 'zakah-and-sadaqah',
        subcategory_slug: 'zakah-nisab-hawl-and-gold-silver',
      },
    },
  ]);

  // Insert 2 test Hadith chapters + 2 published Hadith entries (+ 1 draft) + 2 vectors
  sqlite
    .prepare(
      `INSERT INTO hadith_chapters (id, book_slug, chapter_number, title_en, title_ur, title_ar, hadith_count)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run('sahih-bukhari-ch-1', 'sahih-bukhari', 1, 'Revelation', 'وحی کا بیان', 'كتاب بدء الوحي', 1);
  sqlite
    .prepare(
      `INSERT INTO hadith_chapters (id, book_slug, chapter_number, title_en, title_ur, title_ar, hadith_count)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )
    .run('sahih-muslim-ch-45', 'sahih-muslim', 45, 'Virtue & Good Manners', 'نیکی اور صلہ رحمی', 'كتاب البر والصلة', 1);

  const insertHadith = sqlite.prepare(
    `INSERT INTO hadith_entries (
       id, book_slug, chapter_id, hadith_number, hadith_number_int,
       narrator_en, narrator_ur, text_arabic, text_urdu, text_english,
       classical_grade, classical_grader, portion_tag, topic_slug, is_featured,
       user_queries_text, arabic_sha256, verification_status
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );

  insertHadith.run(
    'sahih-bukhari:1',
    'sahih-bukhari',
    'sahih-bukhari-ch-1',
    '1',
    1,
    'Umar ibn al-Khattab (RA)',
    'حضرت عمر بن خطاب رضی اللہ عنہ',
    'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى',
    'اعمال کا دارومدار نیتوں پر ہے اور ہر شخص کو وہی ملے گا جس کی اس نے نیت کی۔',
    'Actions are judged only by intentions, and every person shall have only that which they intended.',
    'Sahih',
    'Imam al-Bukhari',
    'everyday_sunnah',
    'iman-and-niyyah',
    1,
    'actions by intentions niyyah sincerity bukhari 1',
    'sha256-h1',
    'published'
  );

  insertHadith.run(
    'sahih-muslim:2564',
    'sahih-muslim',
    'sahih-muslim-ch-45',
    '2564',
    2564,
    'Abu Hurairah (RA)',
    'حضرت ابوہریرہ رضی اللہ عنہ',
    'إِنَّ اللَّهَ لَا يَنْظُرُ إِلَى صُوَرِكُمْ وَأَمْوَالِكُمْ وَلَكِنْ يَنْظُرُ إِلَى قُلُوبِكُمْ وَأَعْمَالِكُمْ',
    'بے شک اللہ تمہاری صورتوں اور مالوں کو نہیں دیکھتا بلکہ تمہارے دلوں اور اعمال کو دیکھتا ہے۔',
    'Verily Allah does not look at your outward appearance or wealth, rather He looks at your hearts and deeds.',
    'Sahih',
    'Imam Muslim',
    'aqeedah_foundations',
    'azmat-e-mustafa',
    1,
    'allah looks at hearts and deeds muslim 2564',
    'sha256-h2',
    'published'
  );

  await hadithVec.upsert!([
    {
      id: 'sahih-bukhari:1',
      values: makeDeterministicVector(10),
      metadata: {
        book_slug: 'sahih-bukhari',
        portion_tag: 'everyday_sunnah',
        topic_slug: 'iman-and-niyyah',
      },
    },
    {
      id: 'sahih-muslim:2564',
      values: makeDeterministicVector(11),
      metadata: {
        book_slug: 'sahih-muslim',
        portion_tag: 'aqeedah_foundations',
        topic_slug: 'azmat-e-mustafa',
      },
    },
  ]);

  // Helper to dispatch requests to the Worker router
  const callApi = async (
    urlPath: string,
    init?: RequestInit & { origin?: string }
  ): Promise<{ res: Response; json: Record<string, unknown> }> => {
    const headers = new Headers(init?.headers || {});
    if (init?.origin) headers.set('Origin', init.origin);
    const req = new Request(`https://lawaih.zainaxes.com${urlPath}`, {
      ...init,
      headers,
    });
    const res = await handleTadabburWorkerRequest(req, env);
    assert.ok(res, `Expected router response for ${urlPath}`);
    const json = res.status === 204 ? {} : ((await res.json()) as Record<string, unknown>);
    return { res, json };
  };

  // 4. Verify strict CORS headers
  {
    const { res: allowedRes } = await callApi('/api/tadabbur/masail/categories', {
      method: 'OPTIONS',
      origin: 'https://lawaih.zainaxes.com',
    });
    assert.equal(allowedRes.status, 204);
    assert.equal(allowedRes.headers.get('Access-Control-Allow-Origin'), 'https://lawaih.zainaxes.com');

    const { res: blockedRes } = await callApi('/api/tadabbur/masail/categories', {
      method: 'OPTIONS',
      origin: 'https://evil.example.com',
    });
    assert.equal(blockedRes.status, 204);
    assert.equal(blockedRes.headers.get('Access-Control-Allow-Origin'), null);
  }

  // 5. Verify GET /api/tadabbur/masail/categories returns nested 30x5 JSON + live counts + KV cache
  {
    const first = await callApi('/api/tadabbur/masail/categories');
    assert.equal(first.res.status, 200);
    assert.equal(first.json.ok, true);
    assert.equal(first.json.total_parents, 30);
    assert.equal(first.json.total_subcategories, 150);
    assert.equal(first.json.cache_hit, false);
    const categories = first.json.categories as Array<{
      slug: string;
      published_count: number;
      subcategories: Array<{ slug: string; published_count: number }>;
    }>;
    assert.equal(categories.length, 30);
    const wudu = categories.find((c) => c.slug === 'wudu-and-ablution');
    assert.ok(wudu);
    assert.equal(wudu.subcategories.length, 5);
    assert.equal(wudu.published_count, 1, 'Draft entry must NOT be counted');

    const second = await callApi('/api/tadabbur/masail/categories');
    assert.equal(second.json.cache_hit, true);
    assert.equal(second.res.headers.get('X-Tadabbur-Cache'), 'HIT');
  }

  // 6. Verify POST /api/tadabbur/masail/search (empty fast-path, hybrid RRF, filters, KV cache hit)
  {
    const aiCallsBefore = aiCallCount;
    const emptyRes = await callApi('/api/tadabbur/masail/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    assert.equal(emptyRes.res.status, 200);
    assert.equal(aiCallCount, aiCallsBefore, 'Empty query fast-path must incur 0 AI calls');
    assert.equal(emptyRes.json.disclaimer, MASAIL_DISCLAIMER);
    assert.equal((emptyRes.json.results as unknown[]).length, 2);

    // Hybrid search with category/subcategory filters
    const search1 = await callApi('/api/tadabbur/masail/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'does bleeding break wudu',
        category_slug: 'wudu-and-ablution',
        subcategory_slug: 'wudu-nullifiers-and-bleeding',
      }),
    });
    assert.equal(search1.res.status, 200);
    assert.equal(search1.json.cache_hit, false);
    assert.equal(search1.json.match_confidence, 'EXACT');
    assert.equal(search1.json.disclaimer, MASAIL_DISCLAIMER);
    const results1 = search1.json.results as Array<{
      id: string;
      conditions: string[];
      pdf_ref: { page: number };
    }>;
    assert.equal(results1.length, 1);
    assert.equal(results1[0].id, 'bahar-e-shariat-v1-p304-m1');
    assert.equal(results1[0].conditions.length, 2);
    assert.equal(results1[0].pdf_ref.page, 304);

    // Repeat query must hit KV cache with 0 additional AI calls
    const aiCallsAfterFirstSearch = aiCallCount;
    const search2 = await callApi('/api/tadabbur/masail/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'does bleeding break wudu',
        category_slug: 'wudu-and-ablution',
        subcategory_slug: 'wudu-nullifiers-and-bleeding',
      }),
    });
    assert.equal(search2.res.status, 200);
    assert.equal(search2.json.cache_hit, true);
    assert.equal(search2.res.headers.get('X-Tadabbur-Cache'), 'HIT');
    assert.equal(aiCallCount, aiCallsAfterFirstSearch, 'KV cache hit must skip AI');

    // Cross-category filter excludes mismatched entries
    const wrongCat = await callApi('/api/tadabbur/masail/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'bleeding wudu',
        category_slug: 'hajj-and-umrah',
      }),
    });
    assert.equal(wrongCat.json.match_confidence, 'NO_MATCH');
    assert.equal((wrongCat.json.results as unknown[]).length, 0);
  }

  // 7. Verify Masail entry deep link & books endpoint
  {
    const entryRes = await callApi('/api/tadabbur/masail/entry/bahar-e-shariat-v1-p304-m1');
    assert.equal(entryRes.res.status, 200);
    assert.equal((entryRes.json.entry as { id: string }).id, 'bahar-e-shariat-v1-p304-m1');

    const draftRes = await callApi('/api/tadabbur/masail/entry/bahar-e-shariat-v1-p305-m99');
    assert.equal(draftRes.res.status, 404, 'Draft entries must return 404');

    const booksRes = await callApi('/api/tadabbur/masail/books');
    assert.equal(booksRes.res.status, 200);
    const books = booksRes.json.books as Array<{ slug: string; r2_manifest_url: string }>;
    assert.equal(books.length, 1);
    assert.equal(
      books[0].r2_manifest_url,
      'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev/tadabbur/masail/books/bahar-e-shariat/manifest.json'
    );
  }

  // 8. Verify Hadith meta, exact citation fast-path ("bukhari 1" -> Rank #1), chapters & entry
  {
    const metaRes = await callApi('/api/tadabbur/hadith/meta');
    assert.equal(metaRes.res.status, 200);
    assert.equal((metaRes.json.books as unknown[]).length, 6);
    assert.equal((metaRes.json.portion1_topics as unknown[]).length, 4);
    assert.equal((metaRes.json.portion2_topics as unknown[]).length, 8);
    assert.equal((metaRes.json.featured_foundations as unknown[]).length, 1);

    const citationRes = await callApi('/api/tadabbur/hadith/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: 'bukhari 1' }),
    });
    assert.equal(citationRes.res.status, 200);
    assert.equal(citationRes.json.exact_citation_matched, true);
    assert.equal(citationRes.json.match_confidence, 'EXACT');
    const hadithResults = citationRes.json.results as Array<{ id: string }>;
    assert.ok(hadithResults.length >= 1);
    assert.equal(hadithResults[0].id, 'sahih-bukhari:1', '"bukhari 1" must resolve at Rank #1');

    const chaptersRes = await callApi('/api/tadabbur/hadith/book/sahih-bukhari/chapters');
    assert.equal(chaptersRes.res.status, 200);
    assert.equal((chaptersRes.json.chapters as unknown[]).length, 1);

    const chapterEntriesRes = await callApi(
      '/api/tadabbur/hadith/book/sahih-bukhari/chapter/sahih-bukhari-ch-1?page=1&limit=25'
    );
    assert.equal(chapterEntriesRes.res.status, 200);
    assert.equal(chapterEntriesRes.json.total, 1);
    assert.equal((chapterEntriesRes.json.results as Array<{ id: string }>)[0].id, 'sahih-bukhari:1');

    const singleHadith = await callApi('/api/tadabbur/hadith/entry/sahih-muslim:2564');
    assert.equal(singleHadith.res.status, 200);
    assert.equal((singleHadith.json.entry as { id: string }).id, 'sahih-muslim:2564');
  }

  // 9. Verify POST /api/tadabbur/admin/corpus-bump rejects 401 and increments corpus_version when authorized
  {
    const unauth1 = await callApi('/api/tadabbur/admin/corpus-bump', { method: 'POST' });
    assert.equal(unauth1.res.status, 401);

    const unauth2 = await callApi('/api/tadabbur/admin/corpus-bump', {
      method: 'POST',
      headers: { Authorization: 'Bearer wrong-token' },
    });
    assert.equal(unauth2.res.status, 401);

    const authOk = await callApi('/api/tadabbur/admin/corpus-bump', {
      method: 'POST',
      headers: { Authorization: 'Bearer smoke-test-admin-secret-token-phase3' },
    });
    assert.equal(authOk.res.status, 200);
    assert.equal(authOk.json.ok, true);
    assert.equal(authOk.json.corpus_version, '2');

    // Confirm KV search cache automatically misses under corpus_version = '2'
    const postBumpSearch = await callApi('/api/tadabbur/masail/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'does bleeding break wudu',
        category_slug: 'wudu-and-ablution',
        subcategory_slug: 'wudu-nullifiers-and-bleeding',
      }),
    });
    assert.equal(postBumpSearch.json.corpus_version, '2');
    assert.equal(postBumpSearch.json.cache_hit, false);
  }

  // 10. Clean up smoke-test rows & test vectors so D1 + Vectorize start completely clean
  sqlite.exec(`
    DELETE FROM masail_entries;
    DELETE FROM masail_books;
    DELETE FROM hadith_entries;
    DELETE FROM hadith_chapters;
    UPDATE corpus_meta SET value = '1', updated_at = unixepoch() WHERE key = 'corpus_version';
  `);
  await masailVec.deleteByIds!([
    'bahar-e-shariat-v1-p304-m1',
    'bahar-e-shariat-v1-p879-m2',
  ]);
  await hadithVec.deleteByIds!(['sahih-bukhari:1', 'sahih-muslim:2564']);

  const cleanCheck = sqlite
    .prepare(
      `SELECT
         (SELECT COUNT(*) FROM masail_entries) AS m_entries,
         (SELECT COUNT(*) FROM hadith_entries) AS h_entries,
         (SELECT COUNT(*) FROM masail_fts) AS m_fts,
         (SELECT COUNT(*) FROM hadith_fts) AS h_fts`
    )
    .get() as Record<string, number>;

  assert.equal(cleanCheck.m_entries, 0);
  assert.equal(cleanCheck.h_entries, 0);
  assert.equal(cleanCheck.m_fts, 0);
  assert.equal(cleanCheck.h_fts, 0);
  assert.equal(masailVec.size(), 0);
  assert.equal(hadithVec.size(), 0);

  sqlite.close();
});
