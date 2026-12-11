#!/usr/bin/env npx tsx
/**
 * Lawaih Tadabbur — Phase 5 Unified R2 -> D1 + Vectorize (@cf/baai/bge-m3) Bulk Indexer
 * =====================================================================================
 * Reads `hadith/v1/manifests/hadith_registry.json` directly from Cloudflare R2
 * (`tadabbur-storage`, or `--local-dir` for dry-run verification), refuses ANY
 * edition missing `audit_pass === "2/2"` or whose live R2 bytes fail SHA-256 match
 * against its audit receipt in `hadith/v1/audits/`, upserts `hadith_editions`,
 * `hadith_translations` (triggering `hadith_translations_fts`), and `hadith_audit_log`
 * in Cloudflare D1 (`lawaih-tadabbur-db`), upserts `@cf/baai/bge-m3` vectors into
 * `tadabbur-hadith-vec`, and runs a post-sync verification query across ar/en/tr/ur/bn.
 *
 * Usage:
 *   # Live R2 -> D1 + Vectorize sync:
 *   npx tsx scripts/hadith/sync_r2_to_d1_vectorize.ts --bucket tadabbur-storage
 *
 *   # D1 only (skip Vectorize embeddings):
 *   npx tsx scripts/hadith/sync_r2_to_d1_vectorize.ts --bucket tadabbur-storage --skip-vectorize
 *
 *   # Vectorize only, with no D1 reads or writes:
 *   npx tsx scripts/hadith/sync_r2_to_d1_vectorize.ts --bucket tadabbur-storage --skip-d1
 *
 *   # Resume D1 sync in bounded, idempotent chunks:
 *   npx tsx scripts/hadith/sync_r2_to_d1_vectorize.ts --bucket tadabbur-storage --skip-vectorize --max-d1-rows 15000
 *
 *   # Local dry-run integrity audit against ./r2_build (zero Cloudflare API calls):
 *   npx tsx scripts/hadith/sync_r2_to_d1_vectorize.ts --local-dir ./r2_build --dry-run
 */

import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface RegistryEdition {
  edition_id: string;
  book_slug: string;
  lang: string;
  title_native: string;
  title_en: string;
  translator: string;
  publisher: string;
  aqeedah_school: string;
  r2_pack_key: string;
  r2_audit_key: string;
  total_records?: number;
  non_empty_records: number;
  audit_pass: string;
  sha256: string;
  verified_at: string;
}

export interface HadithRegistryManifest {
  schema_version: string;
  bucket: string;
  generated_at: string;
  total_editions: number;
  editions: RegistryEdition[];
}

export interface HadithAuditReceipt {
  edition_id: string;
  book_slug: string;
  lang: string;
  audit_pass: string;
  sha256: string;
  banned_graders_found?: number;
  banned_graders_wiped?: number;
  sentinel_check?: Record<string, unknown>;
  pass_1?: string;
  pass_2?: string;
  verified_at?: string;
}

export interface LivePackHadith {
  canonical_id: string;
  hadith_number?: string;
  chapter_id?: number | null;
  chapter_title?: string | null;
  narrator?: string | null;
  text_display: string;
  text_search: string;
  grades?: Array<{ name?: string; grade?: string }>;
  edition_local_num?: string | null;
  pdf_r2_key?: string | null;
  pdf_page_index?: number | null;
}

export interface LiveHadithPack {
  edition_id: string;
  book_slug: string;
  lang: string;
  title_native?: string;
  title_en?: string;
  translator: string;
  publisher: string;
  aqeedah_school: string;
  total_records?: number;
  non_empty_records: number;
  hadiths: LivePackHadith[];
}

export interface ObjectReader {
  getBytes(key: string): Promise<Buffer>;
}

export interface D1Executor {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

export interface SyncOptions {
  reader: ObjectReader;
  d1?: D1Executor;
  vectorize?: VectorizeSink;
  onlyEditions?: Set<string>;
  dryRun?: boolean;
  maxD1Rows?: number;
}

export interface VectorizeSink {
  embedAndUpsert(
    items: Array<{
      id: string;
      text: string;
      metadata: { canonical_id: string; book_slug: string; lang: string; edition_id: string };
    }>
  ): Promise<number>;
}

export const HARD_BANNED_GRADERS = [
  'al-albani',
  'albani',
  'zubair ali zai',
  'salim al-hilali',
  'saleem al-hilali',
];

const D1_MAX_BIND_PARAMETERS = 100;
const HADITH_TRANSLATION_BIND_PARAMETERS = 14;

export function sha256Hex(buf: Buffer): string {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

export function createLocalDirReader(rootDir: string): ObjectReader {
  const absRoot = path.resolve(rootDir);
  return {
    async getBytes(key: string): Promise<Buffer> {
      const target = path.resolve(absRoot, key);
      if (!target.startsWith(absRoot + path.sep)) {
        throw new Error(`Unsafe R2 key path traversal rejected: ${key}`);
      }
      return fs.readFileSync(target);
    },
  };
}

export function createWranglerR2Reader(bucket: string): ObjectReader {
  const publicBase = (process.env.R2_PUBLIC_BASE_URL || '').replace(/\/+$/, '');
  return {
    async getBytes(key: string): Promise<Buffer> {
      // Safe key validation before invoking wrangler
      if (!/^[a-zA-Z0-9_\-./]+$/.test(key) || key.includes('..')) {
        throw new Error(`Unsafe R2 key rejected: ${key}`);
      }
      if (publicBase) {
        const res = await fetch(`${publicBase}/${key}`);
        if (res.ok) {
          return Buffer.from(await res.arrayBuffer());
        }
      }
      const tmpFile = path.join(os.tmpdir(), `lawaih-r2-${crypto.randomBytes(8).toString('hex')}.bin`);
      try {
        execFileSync(
          'npx',
          ['--yes', 'wrangler@latest', 'r2', 'object', 'get', `${bucket}/${key}`, '--file', tmpFile, '--remote'],
          { stdio: 'pipe' }
        );
        return fs.readFileSync(tmpFile);
      } finally {
        if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
      }
    },
  };
}

export function createCloudflareD1Executor(accountId: string, dbId: string, token: string): D1Executor {
  const endpoint = `https://api.cloudflare.com/client/v4/accounts/${accountId}/d1/database/${dbId}/query`;
  return {
    async query<T = Record<string, unknown>>(sql: string, params: unknown[] = []): Promise<T[]> {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ sql, params }),
      });
      if (!res.ok) {
        throw new Error(`D1 REST HTTP ${res.status}: ${await res.text()}`);
      }
      const data = (await res.json()) as {
        success: boolean;
        errors?: unknown[];
        result?: Array<{ results?: T[] }>;
      };
      if (!data.success) {
        throw new Error(`D1 query error: ${JSON.stringify(data.errors)}`);
      }
      return data.result?.[0]?.results ?? [];
    },
  };
}

export function createCloudflareVectorizeSink(
  accountId: string,
  token: string,
  indexName = 'tadabbur-hadith-vec'
): VectorizeSink {
  const aiUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/@cf/baai/bge-m3`;
  const vecUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/vectorize/v2/indexes/${indexName}/upsert`;
  const getByIdsUrl = `https://api.cloudflare.com/client/v4/accounts/${accountId}/vectorize/v2/indexes/${indexName}/get_by_ids`;

  return {
    async embedAndUpsert(items): Promise<number> {
      let total = 0;
      const batchSize = 40;
      for (let i = 0; i < items.length; i += batchSize) {
        const chunk = items.slice(i, i + batchSize);
        const getRes = await fetch(getByIdsUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ ids: chunk.map((item) => item.id) }),
        });
        if (!getRes.ok) {
          throw new Error(`Vectorize get-by-IDs HTTP ${getRes.status}: ${await getRes.text()}`);
        }
        const getData = (await getRes.json()) as { result?: Array<{ id?: string }> };
        const existingIds = new Set((getData.result ?? []).map((vector) => vector.id).filter(Boolean));
        const pendingItems = chunk.filter((item) => !existingIds.has(item.id));
        if (pendingItems.length === 0) continue;

        const aiRes = await fetch(aiUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ text: pendingItems.map((item) => item.text.slice(0, 1500)) }),
        });
        if (!aiRes.ok) {
          throw new Error(`Workers AI @cf/baai/bge-m3 HTTP ${aiRes.status}: ${await aiRes.text()}`);
        }
        const aiData = (await aiRes.json()) as { result?: { data?: number[][] } };
        const vectors = aiData.result?.data ?? [];
        if (vectors.length !== pendingItems.length) {
          throw new Error(`Embedding vector count mismatch: expected ${pendingItems.length}, got ${vectors.length}`);
        }

        const ndjson = pendingItems
          .map((item, idx) =>
            JSON.stringify({
              id: item.id,
              values: vectors[idx],
              metadata: item.metadata,
            })
          )
          .join('\n');

        const vecRes = await fetch(vecUrl, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/x-ndjson',
          },
          body: ndjson,
        });
        if (!vecRes.ok) {
          throw new Error(`Vectorize upsert HTTP ${vecRes.status}: ${await vecRes.text()}`);
        }
        total += pendingItems.length;
      }
      return total;
    },
  };
}

/**
 * Hard Integrity Gate: Refuses ANY edition unless:
 *  1) registry.audit_pass === '2/2'
 *  2) auditReceipt.audit_pass === '2/2'
 *  3) sha256(live R2 pack bytes) === registry.sha256 === auditReceipt.sha256
 *  4) 0 banned graders anywhere inside pack.hadiths[].grades[]
 */
export async function verifyEditionIntegrity(
  edition: RegistryEdition,
  reader: ObjectReader
): Promise<{ pack: LiveHadithPack; auditReceipt: HadithAuditReceipt; sha256: string }> {
  if (edition.audit_pass !== '2/2') {
    throw new Error(`REFUSED ${edition.edition_id}: registry audit_pass is '${edition.audit_pass}' (must be '2/2').`);
  }

  const [packBytes, auditBytes] = await Promise.all([
    reader.getBytes(edition.r2_pack_key),
    reader.getBytes(edition.r2_audit_key),
  ]);

  const actualSha = sha256Hex(packBytes);
  const auditReceipt = JSON.parse(auditBytes.toString('utf8')) as HadithAuditReceipt;

  if (auditReceipt.audit_pass !== '2/2') {
    throw new Error(
      `REFUSED ${edition.edition_id}: audit receipt at ${edition.r2_audit_key} has audit_pass='${auditReceipt.audit_pass}'.`
    );
  }
  if (actualSha !== edition.sha256) {
    throw new Error(
      `REFUSED ${edition.edition_id}: SHA-256 mismatch vs registry (actual=${actualSha}, registry=${edition.sha256}).`
    );
  }
  if (actualSha !== auditReceipt.sha256) {
    throw new Error(
      `REFUSED ${edition.edition_id}: SHA-256 mismatch vs audit receipt (actual=${actualSha}, audit=${auditReceipt.sha256}).`
    );
  }

  const pack = JSON.parse(packBytes.toString('utf8')) as LiveHadithPack;
  if (!Array.isArray(pack.hadiths) || pack.hadiths.length === 0) {
    throw new Error(`REFUSED ${edition.edition_id}: live pack has 0 hadiths.`);
  }

  for (const h of pack.hadiths) {
    for (const g of h.grades ?? []) {
      const nameLow = String(g?.name ?? '').toLowerCase();
      for (const banned of HARD_BANNED_GRADERS) {
        if (nameLow.includes(banned)) {
          throw new Error(
            `REFUSED ${edition.edition_id}: banned grader '${g.name}' leaked at ${h.canonical_id}.`
          );
        }
      }
    }
  }

  return { pack, auditReceipt, sha256: actualSha };
}

function translationParams(h: LivePackHadith, edition: RegistryEdition): unknown[] {
  const hnum = String(h.hadith_number ?? h.canonical_id.split(':')[1] ?? '').trim();
  return [
    h.canonical_id,
    edition.book_slug,
    hnum,
    edition.edition_id,
    edition.lang,
    h.chapter_id ?? null,
    h.chapter_title ?? null,
    h.narrator ?? null,
    h.text_display,
    h.text_search,
    JSON.stringify(h.grades ?? []),
    h.edition_local_num ?? null,
    h.pdf_r2_key ?? null,
    typeof h.pdf_page_index === 'number' ? h.pdf_page_index : null,
  ];
}

function sameValues(left: unknown[], right: unknown[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index]);
}

export async function syncRegistryToTargets(options: SyncOptions): Promise<{
  editionsIndexed: number;
  rowsUpserted: number;
  vectorsUpserted: number;
}> {
  const regBytes = await options.reader.getBytes('hadith/v1/manifests/hadith_registry.json');
  const registry = JSON.parse(regBytes.toString('utf8')) as HadithRegistryManifest;
  const editions = (registry.editions ?? []).filter(
    (e) => !options.onlyEditions || options.onlyEditions.size === 0 || options.onlyEditions.has(e.edition_id)
  );

  let editionsIndexed = 0;
  let rowsUpserted = 0;
  let vectorsUpserted = 0;
  const maxD1Rows = options.maxD1Rows ?? Number.POSITIVE_INFINITY;
  if (!Number.isSafeInteger(maxD1Rows) && maxD1Rows !== Number.POSITIVE_INFINITY) {
    throw new Error('--max-d1-rows must be a positive safe integer.');
  }
  if (maxD1Rows <= 0) {
    throw new Error('--max-d1-rows must be a positive safe integer.');
  }

  for (const edition of editions) {
    const { pack, auditReceipt, sha256 } = await verifyEditionIntegrity(edition, options.reader);

    if (options.dryRun) {
      rowsUpserted += pack.hadiths.length;
    } else if (options.d1 && rowsUpserted < maxD1Rows) {
      const desiredEditionValues = [
        edition.book_slug,
        edition.lang,
        edition.title_native || pack.title_native || edition.book_slug,
        edition.title_en || pack.title_en || edition.book_slug,
        edition.translator,
        edition.publisher,
        edition.aqeedah_school,
        edition.r2_pack_key,
        edition.r2_audit_key,
        edition.total_records ?? pack.total_records ?? pack.hadiths.length,
        pack.hadiths.length,
        '2/2',
        sha256,
        edition.verified_at,
      ];
      const editionRows = await options.d1.query<Record<string, unknown>>(
        `SELECT book_slug, lang, title_native, title_en, translator, publisher,
                aqeedah_school, r2_pack_key, r2_audit_key, total_records,
                non_empty_records, audit_pass, sha256, verified_at
         FROM hadith_editions WHERE edition_id = ?`,
        [edition.edition_id]
      );
      const currentEdition = editionRows[0];
      const metadataValues = [...desiredEditionValues];
      if (currentEdition && currentEdition.sha256 !== sha256) {
        metadataValues[12] = currentEdition.sha256;
      }
      if (
        !currentEdition ||
        !sameValues(
          [
            currentEdition.book_slug,
            currentEdition.lang,
            currentEdition.title_native,
            currentEdition.title_en,
            currentEdition.translator,
            currentEdition.publisher,
            currentEdition.aqeedah_school,
            currentEdition.r2_pack_key,
            currentEdition.r2_audit_key,
            currentEdition.total_records,
            currentEdition.non_empty_records,
            currentEdition.audit_pass,
            currentEdition.sha256,
          ],
          metadataValues.slice(0, 13)
        )
      ) {
        await options.d1.query(
          `INSERT INTO hadith_editions (
             edition_id, book_slug, lang, title_native, title_en, translator, publisher,
             aqeedah_school, r2_pack_key, r2_audit_key, total_records, non_empty_records,
             audit_pass, sha256, verified_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
           ON CONFLICT(edition_id) DO UPDATE SET
             book_slug=excluded.book_slug,
             lang=excluded.lang,
             title_native=excluded.title_native,
             title_en=excluded.title_en,
             translator=excluded.translator,
             publisher=excluded.publisher,
             aqeedah_school=excluded.aqeedah_school,
             r2_pack_key=excluded.r2_pack_key,
             r2_audit_key=excluded.r2_audit_key,
             total_records=excluded.total_records,
             non_empty_records=excluded.non_empty_records,
             audit_pass=excluded.audit_pass,
             sha256=excluded.sha256,
             verified_at=excluded.verified_at`,
          [edition.edition_id, ...metadataValues]
        );
      }

      const existingIdRows = await options.d1.query<{ canonical_id: string }>(
        'SELECT canonical_id FROM hadith_translations WHERE edition_id = ?',
        [edition.edition_id]
      );
      const existingIds = new Set(existingIdRows.map((row) => row.canonical_id));
      const existingTranslations = new Map<string, Record<string, unknown>>();

      if (currentEdition?.sha256 !== sha256 && existingIds.size > 0) {
        const existingIdList = Array.from(existingIds);
        const readBatchSize = D1_MAX_BIND_PARAMETERS - 1;
        for (let i = 0; i < existingIdList.length; i += readBatchSize) {
          const ids = existingIdList.slice(i, i + readBatchSize);
          const placeholders = ids.map(() => '?').join(', ');
          const rows = await options.d1.query<Record<string, unknown>>(
            `SELECT canonical_id, book_slug, hadith_number, edition_id, lang,
                    chapter_id, chapter_title, narrator, text_display, text_search,
                    sunni_grades_json, edition_local_num, pdf_r2_key, pdf_page_index
             FROM hadith_translations
             WHERE edition_id = ? AND canonical_id IN (${placeholders})`,
            [edition.edition_id, ...ids]
          );
          for (const row of rows) existingTranslations.set(String(row.canonical_id), row);
        }
      }

      const changedHadiths = pack.hadiths.filter((hadith) => {
        const existing = existingTranslations.get(hadith.canonical_id);
        if (!existing) return !existingIds.has(hadith.canonical_id);
        return !sameValues(
          [
            existing.canonical_id,
            existing.book_slug,
            existing.hadith_number,
            existing.edition_id,
            existing.lang,
            existing.chapter_id,
            existing.chapter_title,
            existing.narrator,
            existing.text_display,
            existing.text_search,
            existing.sunni_grades_json,
            existing.edition_local_num,
            existing.pdf_r2_key,
            existing.pdf_page_index,
          ],
          translationParams(hadith, edition)
        );
      });

      const rowsToWrite = changedHadiths.slice(0, maxD1Rows - rowsUpserted);
      const batchSize = Math.floor(D1_MAX_BIND_PARAMETERS / HADITH_TRANSLATION_BIND_PARAMETERS);
      for (let i = 0; i < rowsToWrite.length; i += batchSize) {
        const chunk = rowsToWrite.slice(i, i + batchSize);
        const placeholders = chunk.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ');
        const params: unknown[] = [];
        for (const hadith of chunk) params.push(...translationParams(hadith, edition));

        await options.d1.query(
          `INSERT INTO hadith_translations (
           canonical_id, book_slug, hadith_number, edition_id, lang,
           chapter_id, chapter_title, narrator, text_display, text_search,
           sunni_grades_json, edition_local_num, pdf_r2_key, pdf_page_index
         ) VALUES ${placeholders}
         ON CONFLICT(canonical_id, edition_id) DO UPDATE SET
           chapter_id=excluded.chapter_id,
           chapter_title=excluded.chapter_title,
           narrator=excluded.narrator,
           text_display=excluded.text_display,
           text_search=excluded.text_search,
           sunni_grades_json=excluded.sunni_grades_json,
           edition_local_num=excluded.edition_local_num,
           pdf_r2_key=excluded.pdf_r2_key,
           pdf_page_index=excluded.pdf_page_index`,
          params
        );
        rowsUpserted += chunk.length;
      }

      if (rowsToWrite.length === changedHadiths.length) {
        if (currentEdition && currentEdition.sha256 !== sha256) {
          await options.d1.query(
            'UPDATE hadith_editions SET sha256 = ?, verified_at = ? WHERE edition_id = ?',
            [sha256, edition.verified_at, edition.edition_id]
          );
        }
        const sentinelJson = JSON.stringify(
          auditReceipt.sentinel_check ?? { status: 'PASSED', sentinels_present: 0 }
        );
        for (const [stage, note] of [
          ['PASS_1_PRE_STAGE', auditReceipt.pass_1 ?? 'PASS_1_OK'],
          ['PASS_2_PRE_LIVE', auditReceipt.pass_2 ?? 'PASS_2_VERIFIED_CLEAN'],
        ] as const) {
          const auditRows = await options.d1.query(
            `SELECT audit_id FROM hadith_audit_log
             WHERE edition_id = ? AND pass_stage = ? AND status = 'PASSED' AND sha256 = ?
             LIMIT 1`,
            [edition.edition_id, stage, sha256]
          );
          if (auditRows.length === 0) {
            await options.d1.query(
              `INSERT INTO hadith_audit_log (
                 edition_id, pass_stage, status, banned_graders_found, banned_graders_wiped,
                 sentinel_check_json, sha256, notes
               ) VALUES (?, ?, 'PASSED', ?, ?, ?, ?, ?)`,
              [
                edition.edition_id,
                stage,
                auditReceipt.banned_graders_found ?? auditReceipt.banned_graders_wiped ?? 0,
                auditReceipt.banned_graders_wiped ?? 0,
                sentinelJson,
                sha256,
                note,
              ]
            );
          }
        }
      }
    }

    if (!options.dryRun && options.vectorize) {
      const vecItems = pack.hadiths.map((h) => ({
        id: `tr:${edition.edition_id}:${h.canonical_id}`,
        text: `${edition.book_slug} ${h.hadith_number ?? ''} ${h.text_search}`,
        metadata: {
          canonical_id: h.canonical_id,
          book_slug: edition.book_slug,
          lang: edition.lang,
          edition_id: edition.edition_id,
        },
      }));
      vectorsUpserted += await options.vectorize.embedAndUpsert(vecItems);
    }

    editionsIndexed += 1;
  }

  return { editionsIndexed, rowsUpserted, vectorsUpserted };
}

export async function runPostSyncVerification(d1: D1Executor): Promise<{
  bannedGraderLeaks: number;
  countsByLang: Record<string, number>;
  pdfAnchoredCount: number;
  ftsSampleHits: number;
}> {
  const leaks = await d1.query<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt
     FROM hadith_translations
     WHERE lower(sunni_grades_json) LIKE '%albani%'
        OR lower(sunni_grades_json) LIKE '%zubair%'
        OR lower(sunni_grades_json) LIKE '%hilali%'`
  );
  const bannedGraderLeaks = Number(leaks[0]?.cnt ?? 0);
  if (bannedGraderLeaks > 0) {
    throw new Error(`POST-SYNC AUDIT FAILED: ${bannedGraderLeaks} rows contain banned graders in sunni_grades_json!`);
  }

  const byLangRows = await d1.query<{ lang: string; cnt: number }>(
    `SELECT lang, COUNT(*) AS cnt FROM hadith_translations GROUP BY lang ORDER BY lang ASC`
  );
  const countsByLang: Record<string, number> = {};
  for (const row of byLangRows) {
    countsByLang[row.lang] = Number(row.cnt ?? 0);
  }

  const pdfRows = await d1.query<{ cnt: number }>(
    `SELECT COUNT(*) AS cnt FROM hadith_translations WHERE pdf_r2_key IS NOT NULL AND pdf_page_index IS NOT NULL`
  );
  const pdfAnchoredCount = Number(pdfRows[0]?.cnt ?? 0);

  const ftsRows = await d1.query<{ canonical_id: string }>(
    `SELECT canonical_id FROM hadith_translations_fts LIMIT 5`
  );

  return {
    bannedGraderLeaks,
    countsByLang,
    pdfAnchoredCount,
    ftsSampleHits: ftsRows.length,
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const getArg = (flag: string, fallback = ''): string => {
    const idx = args.indexOf(flag);
    return idx >= 0 && args[idx + 1] ? args[idx + 1] : fallback;
  };

  const bucket = getArg('--bucket', process.env.R2_BUCKET || 'tadabbur-storage');
  const localDir = getArg('--local-dir', '');
  const onlyRaw = getArg('--only', '');
  const dryRun = args.includes('--dry-run');
  const skipD1 = args.includes('--skip-d1');
  const skipVectorize = args.includes('--skip-vectorize');
  const maxD1RowsRaw = getArg('--max-d1-rows', '');
  const maxD1Rows = maxD1RowsRaw ? Number(maxD1RowsRaw) : undefined;
  if (maxD1Rows !== undefined && (!Number.isSafeInteger(maxD1Rows) || maxD1Rows <= 0)) {
    throw new Error('--max-d1-rows must be a positive safe integer.');
  }

  const reader = localDir ? createLocalDirReader(localDir) : createWranglerR2Reader(bucket);
  const onlyEditions = new Set(onlyRaw.split(',').map((s) => s.trim()).filter(Boolean));

  let d1: D1Executor | undefined;
  let vectorize: VectorizeSink | undefined;

  if (!dryRun) {
    const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || '').trim();
    const token = (process.env.CLOUDFLARE_API_TOKEN || '').trim();
    const dbId = (process.env.CLOUDFLARE_D1_DATABASE_ID || 'b52360a4-69c0-46ec-9d91-483a31d3f7d6').trim();
    if (!accountId || !token) {
      throw new Error('CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are required unless --dry-run is specified.');
    }
    if (!skipD1) {
      d1 = createCloudflareD1Executor(accountId, dbId, token);
    }
    if (!skipVectorize) {
      vectorize = createCloudflareVectorizeSink(accountId, token, 'tadabbur-hadith-vec');
    }
  }

  const summary = await syncRegistryToTargets({
    reader,
    d1,
    vectorize,
    onlyEditions,
    dryRun,
    maxD1Rows,
  });

  console.log(JSON.stringify({ ok: true, dryRun, ...summary }, null, 2));

  if (d1) {
    const audit = await runPostSyncVerification(d1);
    console.log('POST-SYNC AUDIT:', JSON.stringify(audit, null, 2));

    const adminUrl = (process.env.TADABBUR_ADMIN_API_URL || '').trim();
    const adminToken = (process.env.TADABBUR_ADMIN_TOKEN || '').trim();
    if (adminUrl && adminToken) {
      await fetch(adminUrl, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${adminToken}`,
          'Content-Type': 'application/json',
        },
        body: '{}',
      });
      console.log('Triggered /api/tadabbur/admin/corpus-bump cache invalidation.');
    }
  }
}

const isDirectRun =
  typeof process !== 'undefined' &&
  process.argv[1] &&
  path.resolve(process.argv[1]) === path.resolve(__filename);

if (isDirectRun) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : String(err));
    process.exit(1);
  });
}
