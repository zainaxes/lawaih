import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import {
  loadDenylist,
  runDenylistSelfTest,
  runGate1SourceCheck,
  validateContainerFilename,
  verifyStagedPackFile,
} from './hadith-gatekeeper';
import {
  createLocalDirReader,
  createCloudflareVectorizeSink,
  runPostSyncVerification,
  syncRegistryToTargets,
  verifyEditionIntegrity,
  type D1Executor,
  type VectorizeSink,
} from './hadith/sync_r2_to_d1_vectorize';
import {
  handleTadabburWorkerRequest,
  type D1DatabaseLike,
  type D1PreparedStatementLike,
  type KVNamespaceLike,
  type R2BucketLike,
  type R2ObjectLike,
  type TadabburWorkerEnv,
} from '../src/worker/tadabbur/index';

const ROOT_DIR = path.resolve(__dirname, '..');
const MIGRATION_0001 = fs.readFileSync(path.join(ROOT_DIR, 'migrations/0001_tadabbur_d1.sql'), 'utf8');
const MIGRATION_I18N = fs.readFileSync(
  path.join(ROOT_DIR, 'migrations/d1_hadith_i18n_migration.sql'),
  'utf8'
);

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

function createSqliteExecutor(sqlite: DatabaseSync): D1Executor {
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const stmt = sqlite.prepare(sql);
      if (/^\s*SELECT\b/i.test(sql)) {
        return stmt.all(...(params as never[])) as T[];
      }
      stmt.run(...(params as never[]));
      return [];
    },
  };
}

function createMemoryKv(): KVNamespaceLike {
  const store = new Map<string, string>();
  return {
    async get(key: string, type?: 'text' | 'json') {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key: string, value: string) {
      store.set(key, value);
    },
  };
}

function createMemoryR2(objects: Record<string, unknown>): R2BucketLike {
  return {
    async get(key: string): Promise<R2ObjectLike | null> {
      if (!(key in objects)) return null;
      const bodyStr = JSON.stringify(objects[key]);
      return {
        key,
        size: bodyStr.length,
        httpEtag: '"etag-test-1"',
        async json<T = unknown>() {
          return JSON.parse(bodyStr) as T;
        },
        async text() {
          return bodyStr;
        },
      };
    },
  };
}

test('TypeScript 5-Gate Gatekeeper blocks all banned sources and validates clean staged packs', () => {
  const denylist = loadDenylist(path.join(ROOT_DIR, 'scripts/hadith/rejected_sources_log.json'));
  runDenylistSelfTest(denylist);

  const bannedCheck = runGate1SourceCheck(
    {
      edition_id: 'bad_en_bukhari',
      book_slug: 'bukhari',
      lang: 'en',
      provider: 'fawazahmed0',
      source_code: 'eng-bukhari',
      url: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-bukhari.min.json',
      translator: 'Muhsin Khan',
      publisher: 'Darussalam',
    },
    denylist
  );
  assert.equal(bannedCheck.ok, false);

  assert.equal(validateContainerFilename('Sahih_Bukhari_Tawheed_Publication_Part2.pdf', denylist).ok, false);
  assert.equal(
    validateContainerFilename('Sahih Al Bukhari (Islamic Foundation Arabic Bengali) Part 09.pdf', denylist).ok,
    true
  );

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-gatekeeper-'));
  try {
    const cleanPackPath = path.join(tmpDir, 'nawawi40.json');
    fs.writeFileSync(
      cleanPackPath,
      JSON.stringify({
        schema_version: '1.0.0',
        edition_id: 'en_nawawi40',
        book_slug: 'nawawi40',
        lang: 'en',
        title_native: "An-Nawawi's Forty Hadith",
        title_en: "An-Nawawi's Forty Hadith",
        translator: 'Dr. Ezzeddin Ibrahim & Denys Johnson-Davies',
        publisher: 'Islamic Texts Society',
        aqeedah_school: "Shafi'i/Ash'ari",
        source_url: 'https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/eng-nawawi.min.json',
        sunni_grading_lock: true,
        total_records: 1,
        non_empty_records: 1,
        hadiths: [
          {
            canonical_id: 'nawawi40:1',
            hadith_number: '1',
            text_display: 'Actions are judged by intentions.',
            text_search: 'Actions are judged by intentions.',
            grades: [{ name: 'Imam al-Bukhari', grade: 'Sahih' }],
          },
        ],
      }),
      'utf8'
    );
    assert.equal(verifyStagedPackFile(cleanPackPath, denylist).ok, true);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 5 sync_r2_to_d1_vectorize indexes ar/en/tr/ur/bn, enforces SHA-256 lock, and passes post-sync audit', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-phase5-sync-'));
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(MIGRATION_0001);
    sqlite.exec(MIGRATION_I18N);

    const packs = [
      {
        edition_id: 'ar_nawawi40',
        book_slug: 'nawawi40',
        lang: 'ar',
        title_native: 'الأربعون النووية',
        title_en: 'Forty Hadith of Imam al-Nawawi',
        translator: 'Original Arabic Matn',
        publisher: 'Classical Sunni Primary Corpus',
        aqeedah_school: "Shafi'i/Ash'ari",
        hadiths: [
          {
            canonical_id: 'nawawi40:1',
            hadith_number: '1',
            text_display: 'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ',
            text_search: 'انما الاعمال بالنيات',
            grades: [{ name: 'Imam al-Bukhari', grade: 'Sahih' }],
          },
        ],
      },
      {
        edition_id: 'en_nawawi40',
        book_slug: 'nawawi40',
        lang: 'en',
        title_native: 'Forty Hadith',
        title_en: 'Forty Hadith (Ibrahim & Johnson-Davies)',
        translator: 'Dr. Ezzeddin Ibrahim & Denys Johnson-Davies',
        publisher: 'Islamic Texts Society',
        aqeedah_school: "Shafi'i/Ash'ari",
        hadiths: [
          {
            canonical_id: 'nawawi40:1',
            hadith_number: '1',
            narrator: 'Umar ibn al-Khattab',
            text_display: 'Actions are but by intentions.',
            text_search: 'Actions are but by intentions.',
            grades: [{ name: 'Imam al-Bukhari', grade: 'Sahih' }],
          },
        ],
      },
      {
        edition_id: 'tr_nawawi40',
        book_slug: 'nawawi40',
        lang: 'tr',
        title_native: 'Kırk Hadis',
        title_en: 'Forty Hadith (Turkish)',
        translator: 'Traditional Turkish Sunni Translation',
        publisher: 'Hanafi/Maturidi Edition',
        aqeedah_school: 'Hanafi/Maturidi',
        hadiths: [
          {
            canonical_id: 'nawawi40:1',
            hadith_number: '1',
            text_display: 'Ameller ancak niyetlere göredir.',
            text_search: 'Ameller ancak niyetlere göredir.',
            grades: [],
          },
        ],
      },
      {
        edition_id: 'ur_bukhari_amjadi',
        book_slug: 'bukhari',
        lang: 'ur',
        title_native: 'نزہۃ القاری',
        title_en: 'Nuzhat-ul-Qari',
        translator: 'Mufti Muhammad Sharif-ul-Haq Amjadi',
        publisher: 'DawateIslami / Farid Book Stall',
        aqeedah_school: 'Hanafi/Maturidi',
        hadiths: [
          {
            canonical_id: 'bukhari:1',
            hadith_number: '1',
            text_display: 'اعمال کا دارومدار نیتوں پر ہے',
            text_search: 'اعمال کا دارومدار نیتوں پر ہے',
            pdf_r2_key: 'hadith/v1/live/pdfs/ur/bukhari/vol_01.pdf',
            pdf_page_index: 14,
            grades: [{ name: 'Imam al-Bukhari', grade: 'Sahih' }],
          },
        ],
      },
      {
        edition_id: 'bn_bukhari_ifb',
        book_slug: 'bukhari',
        lang: 'bn',
        title_native: 'সহীহ আল-বুখারী (ইসলামিক ফাউন্ডেশন বাংলাদেশ)',
        title_en: 'Sahih al-Bukhari (IFB)',
        translator: 'Islamic Foundation Bangladesh',
        publisher: 'Islamic Foundation Bangladesh, Dhaka-1207',
        aqeedah_school: 'Hanafi/Sunni',
        hadiths: [
          {
            canonical_id: 'bukhari:ifb_1',
            hadith_number: '1',
            edition_local_num: '1',
            text_display: 'সমস্ত কাজ নিয়তের উপর নির্ভরশীল',
            text_search: 'সমস্ত কাজ নিয়তের উপর নির্ভরশীল',
            pdf_r2_key: 'hadith/v1/live/pdfs/bn/bukhari/ifb_vol_01.pdf',
            pdf_page_index: 9,
            grades: [{ name: 'Imam al-Bukhari', grade: 'Sahih' }],
          },
        ],
      },
      {
        edition_id: 'ms_nawawi40_jakim',
        book_slug: 'nawawi40',
        lang: 'ms',
        title_native: 'Himpunan 40 Hadis Imam al-Nawawi (JAKIM)',
        title_en: 'Forty Hadith of Imam al-Nawawi (Malay — JAKIM)',
        translator: 'Panel Pemikir Hadith, Jabatan Kemajuan Islam Malaysia (JAKIM)',
        publisher: "Portal myHadith — JAKIM Malaysia (Official Shafi'i/Ash'ari)",
        aqeedah_school: "Shafi'i/Ash'ari",
        hadiths: [
          {
            canonical_id: 'nawawi40:1',
            hadith_number: '1',
            edition_local_num: '1',
            text_display: 'Sesungguhnya setiap amalan itu bergantung kepada niat.',
            text_search: 'sesungguhnya setiap amalan itu bergantung kepada niat.',
            grades: [],
          },
        ],
      },
    ];

    const registryEditions = [];
    for (const p of packs) {
      const packKey = `hadith/v1/live/packs/${p.lang}/${p.book_slug}.json`;
      const auditKey = `hadith/v1/audits/${p.edition_id}_audit.json`;
      const packPath = path.join(tmpDir, packKey);
      const auditPath = path.join(tmpDir, auditKey);
      fs.mkdirSync(path.dirname(packPath), { recursive: true });
      fs.mkdirSync(path.dirname(auditPath), { recursive: true });

      const body = Buffer.from(JSON.stringify({ ...p, non_empty_records: p.hadiths.length }), 'utf8');
      const sha256 = crypto.createHash('sha256').update(body).digest('hex');
      fs.writeFileSync(packPath, body);
      fs.writeFileSync(
        auditPath,
        JSON.stringify({
          edition_id: p.edition_id,
          book_slug: p.book_slug,
          lang: p.lang,
          audit_pass: '2/2',
          sha256,
          banned_graders_wiped: 0,
        }),
        'utf8'
      );

      registryEditions.push({
        edition_id: p.edition_id,
        book_slug: p.book_slug,
        lang: p.lang,
        title_native: p.title_native,
        title_en: p.title_en,
        translator: p.translator,
        publisher: p.publisher,
        aqeedah_school: p.aqeedah_school,
        r2_pack_key: packKey,
        r2_audit_key: auditKey,
        non_empty_records: p.hadiths.length,
        audit_pass: '2/2',
        sha256,
        verified_at: '2026-12-11T00:00:00Z',
      });
    }

    const manifestsDir = path.join(tmpDir, 'hadith/v1/manifests');
    fs.mkdirSync(manifestsDir, { recursive: true });
    fs.writeFileSync(
      path.join(manifestsDir, 'hadith_registry.json'),
      JSON.stringify({
        schema_version: '1.0.0',
        bucket: 'tadabbur-storage',
        generated_at: '2026-12-11T00:00:00Z',
        total_editions: registryEditions.length,
        editions: registryEditions,
      }),
      'utf8'
    );

    const reader = createLocalDirReader(tmpDir);
    const d1Exec = createSqliteExecutor(sqlite);
    const upsertedMeta: Array<Record<string, string>> = [];
    const mockVectorize: VectorizeSink = {
      async embedAndUpsert(items) {
        for (const it of items) upsertedMeta.push(it.metadata);
        return items.length;
      },
    };

    const syncRes = await syncRegistryToTargets({ reader, d1: d1Exec, vectorize: mockVectorize });
    assert.equal(syncRes.editionsIndexed, 6);
    assert.equal(syncRes.rowsUpserted, 6);
    assert.equal(syncRes.vectorsUpserted, 6);
    assert.equal(upsertedMeta.length, 6);

    const audit = await runPostSyncVerification(d1Exec);
    assert.equal(audit.bannedGraderLeaks, 0);
    assert.deepEqual(audit.countsByLang, { ar: 1, bn: 1, en: 1, ms: 1, tr: 1, ur: 1 });
    assert.equal(audit.pdfAnchoredCount, 2);
    assert.ok(audit.ftsSampleHits >= 5);

    // Also verify sync_r2_to_d1_vectorize.mjs emits valid D1 SQL batches + Vectorize JSONL for all 6 languages
    const mjsOutDir = path.join(tmpDir, 'd1_sync_out');
    execFileSync(
      'node',
      [
        path.join(ROOT_DIR, 'scripts/hadith/sync_r2_to_d1_vectorize.mjs'),
        '--work-dir',
        tmpDir,
        '--out-dir',
        mjsOutDir,
      ],
      { stdio: 'pipe' }
    );
    const mjsSqlite = new DatabaseSync(':memory:');
    try {
      mjsSqlite.exec(MIGRATION_I18N);
      const sqlDir = path.join(mjsOutDir, 'sql_batches');
      const batchFiles = fs.readdirSync(sqlDir).filter((f) => f.endsWith('.sql')).sort();
      assert.equal(batchFiles.length, 6);
      for (const bf of batchFiles) {
        mjsSqlite.exec(fs.readFileSync(path.join(sqlDir, bf), 'utf8'));
      }
      const msRow = mjsSqlite
        .prepare(`SELECT canonical_id, lang FROM hadith_translations WHERE edition_id = 'ms_nawawi40_jakim'`)
        .get() as { canonical_id: string; lang: string } | undefined;
      assert.deepEqual({ ...msRow }, { canonical_id: 'nawawi40:1', lang: 'ms' });
      const vecLines = fs
        .readFileSync(path.join(mjsOutDir, 'vectorize_bge_m3_queue.jsonl'), 'utf8')
        .trim()
        .split('\n');
      assert.equal(vecLines.length, 6);
    } finally {
      mjsSqlite.close();
    }

    // Tamper check: corrupting live pack SHA-256 MUST be refused before indexing
    await assert.rejects(
      () =>
        verifyEditionIntegrity(
          { ...registryEditions[0], sha256: '0000000000000000000000000000000000000000000000000000000000000000' },
          reader
        ),
      /SHA-256 mismatch/
    );

    // Worker API routes over synced 5-language DB
    const env: TadabburWorkerEnv = {
      TADABBUR_DB: createSqliteD1Adapter(sqlite),
      SEARCH_KV: createMemoryKv(),
      BOOKS_R2: createMemoryR2({
        'hadith/v1/live/packs/en/nawawi40.json': packs[1],
      }),
      TADABBUR_ALLOWED_ORIGINS: 'https://lawaih.zainaxes.com',
    };

    const canonRes = await handleTadabburWorkerRequest(
      new Request('https://lawaih.zainaxes.com/api/tadabbur/hadith/canonical/nawawi40:1'),
      env
    );
    assert.equal(canonRes?.status, 200);
    const canonJson = (await canonRes!.json()) as { translations: Array<{ lang: string }> };
    assert.deepEqual(
      canonJson.translations.map((t) => t.lang),
      ['ar', 'en', 'tr', 'ms']
    );

    const searchMs = await handleTadabburWorkerRequest(
      new Request('https://lawaih.zainaxes.com/api/tadabbur/hadith/translations/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'bergantung niat', lang: 'ms' }),
      }),
      env
    );
    assert.equal(searchMs?.status, 200);
    const msBody = (await searchMs!.json()) as {
      results: Array<{ canonical_id: string; edition_id: string }>;
    };
    assert.equal(msBody.results.length, 1);
    assert.equal(msBody.results[0].canonical_id, 'nawawi40:1');
    assert.equal(msBody.results[0].edition_id, 'ms_nawawi40_jakim');

    const searchUr = await handleTadabburWorkerRequest(
      new Request('https://lawaih.zainaxes.com/api/tadabbur/hadith/translations/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: 'نیتوں', lang: 'ur' }),
      }),
      env
    );
    assert.equal(searchUr?.status, 200);
    const urBody = (await searchUr!.json()) as {
      results: Array<{ canonical_id: string; pdf_r2_key: string; pdf_page_index: number }>;
    };
    assert.equal(urBody.results.length, 1);
    assert.equal(urBody.results[0].pdf_r2_key, 'hadith/v1/live/pdfs/ur/bukhari/vol_01.pdf');
    assert.equal(urBody.results[0].pdf_page_index, 14);
  } finally {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 5 D1 translation batches stay within Cloudflare D1 bind-parameter limit', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-phase5-batch-limit-'));
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(MIGRATION_0001);
    sqlite.exec(MIGRATION_I18N);

    const editionId = 'en_batch_test';
    const packKey = 'hadith/v1/live/packs/en/batch_test.json';
    const auditKey = `hadith/v1/audits/${editionId}_audit.json`;
    const hadiths = Array.from({ length: 15 }, (_, index) => ({
      canonical_id: `batch_test:${index + 1}`,
      hadith_number: String(index + 1),
      text_display: `Hadith ${index + 1}`,
      text_search: `Hadith ${index + 1}`,
      grades: [],
    }));
    const pack = {
      edition_id: editionId,
      book_slug: 'batch_test',
      lang: 'en',
      translator: 'Test',
      publisher: 'Test',
      aqeedah_school: 'Test',
      non_empty_records: hadiths.length,
      hadiths,
    };
    const packBytes = Buffer.from(JSON.stringify(pack));
    const sha256 = crypto.createHash('sha256').update(packBytes).digest('hex');

    for (const [key, contents] of [
      [packKey, packBytes],
      [
        auditKey,
        Buffer.from(
          JSON.stringify({ edition_id: editionId, audit_pass: '2/2', sha256, banned_graders_wiped: 0 })
        ),
      ],
      [
        'hadith/v1/manifests/hadith_registry.json',
        Buffer.from(
          JSON.stringify({
            schema_version: '1.0.0',
            bucket: 'tadabbur-storage',
            generated_at: '2026-12-11T00:00:00Z',
            total_editions: 1,
            editions: [
              {
                edition_id: editionId,
                book_slug: 'batch_test',
                lang: 'en',
                title_native: 'Batch Test',
                title_en: 'Batch Test',
                translator: 'Test',
                publisher: 'Test',
                aqeedah_school: 'Test',
                r2_pack_key: packKey,
                r2_audit_key: auditKey,
                non_empty_records: hadiths.length,
                audit_pass: '2/2',
                sha256,
                verified_at: '2026-12-11T00:00:00Z',
              },
            ],
          })
        ),
      ],
    ] as Array<[string, Buffer]>) {
      const filePath = path.join(tmpDir, key);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, contents);
    }

    const sqliteExecutor = createSqliteExecutor(sqlite);
    let translationBatches = 0;
    let maxBoundParameters = 0;
    const d1WithCloudflareLimit: D1Executor = {
      async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
        if (/^\s*INSERT INTO hadith_translations\s*\(/i.test(sql)) {
          translationBatches += 1;
          maxBoundParameters = Math.max(maxBoundParameters, params.length);
          if (params.length > 100) {
            throw new Error('too many SQL variables');
          }
        }
        return sqliteExecutor.query<T>(sql, params);
      },
    };

    const result = await syncRegistryToTargets({
      reader: createLocalDirReader(tmpDir),
      d1: d1WithCloudflareLimit,
    });

    assert.equal(result.rowsUpserted, hadiths.length);
    assert.equal(translationBatches, 3);
    assert.equal(maxBoundParameters, 98);
    assert.equal(
      sqlite.prepare('SELECT COUNT(*) AS count FROM hadith_translations').get()?.count,
      hadiths.length
    );

    // Re-running without --force-d1 must skip already-synced editions with 0 translation writes
    const batchesBeforeResync = translationBatches;
    const resync = await syncRegistryToTargets({
      reader: createLocalDirReader(tmpDir),
      d1: d1WithCloudflareLimit,
    });
    assert.equal(resync.editionsSkippedD1, 1);
    assert.equal(resync.rowsUpserted, 0);
    assert.equal(translationBatches, batchesBeforeResync);
  } finally {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Phase 5 Option 3: --skip-d1 runs Vectorize alone and --max-d1-rows resumes missing rows with incremental FTS5', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-phase5-option3-'));
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(MIGRATION_0001);
    sqlite.exec(MIGRATION_I18N);

    const editionId = 'en_resume_test';
    const packKey = 'hadith/v1/live/packs/en/resume_test.json';
    const auditKey = `hadith/v1/audits/${editionId}_audit.json`;
    const hadiths = Array.from({ length: 15 }, (_, index) => ({
      canonical_id: `resume_test:${index + 1}`,
      hadith_number: String(index + 1),
      text_display: `Patience and gratitude entry token_${index + 1}`,
      text_search: `Patience and gratitude entry token_${index + 1}`,
      grades: [],
    }));
    const pack = {
      edition_id: editionId,
      book_slug: 'resume_test',
      lang: 'en',
      translator: 'Test',
      publisher: 'Test',
      aqeedah_school: 'Test',
      non_empty_records: hadiths.length,
      hadiths,
    };
    const packBytes = Buffer.from(JSON.stringify(pack));
    const sha256 = crypto.createHash('sha256').update(packBytes).digest('hex');

    for (const [key, contents] of [
      [packKey, packBytes],
      [
        auditKey,
        Buffer.from(
          JSON.stringify({ edition_id: editionId, audit_pass: '2/2', sha256, banned_graders_wiped: 0 })
        ),
      ],
      [
        'hadith/v1/manifests/hadith_registry.json',
        Buffer.from(
          JSON.stringify({
            schema_version: '1.0.0',
            bucket: 'tadabbur-storage',
            generated_at: '2026-12-11T00:00:00Z',
            total_editions: 1,
            editions: [
              {
                edition_id: editionId,
                book_slug: 'resume_test',
                lang: 'en',
                title_native: 'Resume Test',
                title_en: 'Resume Test',
                translator: 'Test',
                publisher: 'Test',
                aqeedah_school: 'Test',
                r2_pack_key: packKey,
                r2_audit_key: auditKey,
                non_empty_records: hadiths.length,
                audit_pass: '2/2',
                sha256,
                verified_at: '2026-12-11T00:00:00Z',
              },
            ],
          })
        ),
      ],
    ] as Array<[string, Buffer]>) {
      const filePath = path.join(tmpDir, key);
      fs.mkdirSync(path.dirname(filePath), { recursive: true });
      fs.writeFileSync(filePath, contents);
    }

    const reader = createLocalDirReader(tmpDir);

    // 1) Vectorize-only (--skip-d1): runs with d1 undefined and upserts all 15 vectors
    let vectorCount = 0;
    const vecOnly = await syncRegistryToTargets({
      reader,
      d1: undefined,
      vectorize: {
        async embedAndUpsert(items) {
          vectorCount += items.length;
          return items.length;
        },
      },
    });
    assert.equal(vecOnly.rowsUpserted, 0);
    assert.equal(vecOnly.vectorsUpserted, 15);
    assert.equal(vectorCount, 15);
    assert.equal(vecOnly.editionsIndexed, 1);

    // 2) Day 1 D1 budget cap (--max-d1-rows 5): inserts exactly 5 rows, stops cleanly, and indexes them in FTS5
    const d1Exec = createSqliteExecutor(sqlite);
    const day1 = await syncRegistryToTargets({
      reader,
      d1: d1Exec,
      maxD1Rows: 5,
    });
    assert.equal(day1.rowsUpserted, 5);
    assert.equal(day1.stoppedAtBudget, true);
    assert.deepEqual(day1.remainingEditions, [editionId]);
    assert.equal(
      sqlite.prepare('SELECT COUNT(*) AS count FROM hadith_translations').get()?.count,
      5
    );
    const ftsHit5 = sqlite
      .prepare(`SELECT canonical_id FROM hadith_translations_fts WHERE hadith_translations_fts MATCH 'token_5'`)
      .all() as Array<{ canonical_id: string }>;
    assert.equal(ftsHit5.length, 1);
    assert.equal(ftsHit5[0].canonical_id, 'resume_test:5');

    // 3) Day 2 D1 resume: inserts only the remaining 10 rows and incrementally indexes them in FTS5
    const day2 = await syncRegistryToTargets({
      reader,
      d1: d1Exec,
    });
    assert.equal(day2.rowsUpserted, 10);
    assert.equal(day2.stoppedAtBudget, false);
    assert.deepEqual(day2.remainingEditions, []);
    assert.equal(
      sqlite.prepare('SELECT COUNT(*) AS count FROM hadith_translations').get()?.count,
      15
    );
    const ftsHit15 = sqlite
      .prepare(`SELECT canonical_id FROM hadith_translations_fts WHERE hadith_translations_fts MATCH 'token_15'`)
      .all() as Array<{ canonical_id: string }>;
    assert.equal(ftsHit15.length, 1);
    assert.equal(ftsHit15[0].canonical_id, 'resume_test:15');
    // Ensure token_5 was not duplicated in FTS5
    const ftsHit5After = sqlite
      .prepare(`SELECT canonical_id FROM hadith_translations_fts WHERE hadith_translations_fts MATCH 'token_5'`)
      .all() as Array<{ canonical_id: string }>;
    assert.equal(ftsHit5After.length, 1);
  } finally {
    sqlite.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Vectorize skips IDs already indexed without spending Workers AI embeddings', async () => {
  const originalFetch = globalThis.fetch;
  const calls: string[] = [];
  let aiText: string[] = [];
  let upsertIds: string[] = [];
  globalThis.fetch = async (input, init) => {
    const url = String(input);
    calls.push(url);
    if (url.endsWith('/get_by_ids')) {
      return new Response(JSON.stringify({ result: [{ id: 'existing-id' }] }), { status: 200 });
    }
    if (url.endsWith('/ai/run/@cf/baai/bge-m3')) {
      aiText = JSON.parse(String(init?.body)).text as string[];
      return new Response(JSON.stringify({ result: { data: [[0.1, 0.2]] } }), { status: 200 });
    }
    if (url.endsWith('/upsert')) {
      upsertIds = String(init?.body)
        .split('\n')
        .map((line) => (JSON.parse(line) as { id: string }).id);
      return new Response(JSON.stringify({ success: true, result: { mutationId: 'test-mutation' } }), {
        status: 200,
      });
    }
    throw new Error(`Unexpected fetch URL: ${url}`);
  };

  try {
    const sink = createCloudflareVectorizeSink('test-account', 'test-token');
    const upserted = await sink.embedAndUpsert([
      {
        id: 'existing-id',
        text: 'already embedded',
        metadata: { canonical_id: 'book:1', book_slug: 'book', lang: 'en', edition_id: 'en_book' },
      },
      {
        id: 'new-id',
        text: 'needs embedding',
        metadata: { canonical_id: 'book:2', book_slug: 'book', lang: 'en', edition_id: 'en_book' },
      },
    ]);

    assert.equal(upserted, 1);
    assert.deepEqual(aiText, ['needs embedding']);
    assert.deepEqual(upsertIds, ['new-id']);
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = originalFetch;
  }
});
