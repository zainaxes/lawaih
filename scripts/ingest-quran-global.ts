#!/usr/bin/env npx tsx
/**
 * Lawaih Global 13-Language Strictly Ahl-us-Sunnah Quran R2 Ingestion Pipeline
 * (`scripts/ingest-quran-global.ts`)
 *
 * Deterministic CLI that:
 *  1. Enforces the hardcoded 25-edition Ahl-us-Sunnah allowlist + 30-pattern denylist
 *     before performing ANY network fetch, file write, or R2 upload.
 *  2. Downloads verified Tanzil.net (16) and `spa5k/tafsir_api@v1.2.3` (9) editions
 *     with bounded concurrency (<= 6) and exponential backoff retries.
 *  3. Runs the automated 6,236-Ayah / 114-Surah / UTF-8 / Surah 20:5 Aqeedah Checksum Gate.
 *  4. Compresses every Surah pack with gzip level 9 + SHA-256 and caches locally under
 *     `.cache/quran-global/`.
 *  5. On `--upload`, performs incremental SHA-256 diffing against existing
 *     `quran/global-manifest.json` in Cloudflare R2 (`ltadabbur-storage`), uploads ONLY
 *     changed/missing packs with immutable Cache-Control headers, and updates
 *     `quran/global-manifest.json` atomically last.
 *
 * Usage:
 *   npx tsx scripts/ingest-quran-global.ts --dry-run
 *   npx tsx scripts/ingest-quran-global.ts --edition=ur.kanzuliman --dry-run
 *   npx tsx scripts/ingest-quran-global.ts --upload
 *   npx tsx scripts/ingest-quran-global.ts --edition=ru.kalam --upload
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import {
  ALL_VERIFIED_GLOBAL_EDITIONS,
  GLOBAL_QURAN_LANGUAGES,
  assertNotBannedEdition,
  assertVerifiedGlobalEdition,
  getEditionCanonicalId,
  getEditionR2BucketPrefix,
  getEditionSurahR2Key,
  getVerifiedUpstreamUrl,
  type GlobalQuranDirection,
  type GlobalQuranEditionType,
  type GlobalQuranLanguageCode,
  type GlobalQuranScript,
  type VerifiedGlobalQuranEdition,
  type VerifiedSpa5kEdition,
  type VerifiedTanzilEdition,
} from './config/quran-verified-registry';
import {
  gzipSurahPackWithSha256,
  normalizeSpa5kSurahPayload,
  parseAndValidateTanzilText,
  runAqeedahChecksumGate,
  validateSpa5kEditionSurahs,
  type GzippedPackResult,
} from './lib/quran-gate';
import { EXPECTED_SURAH_COUNT } from './quran/constants/hanafiSajdahSet';

export const GLOBAL_MANIFEST_R2_KEY = 'quran/global-manifest.json';
export const GLOBAL_MANIFEST_VERSION = '1.0.0';
export const DEFAULT_R2_BUCKET_NAME = 'ltadabbur-storage';
export const DEFAULT_CACHE_DIR = resolve(process.cwd(), '.cache/quran-global');
export const MAX_CONCURRENCY = 6;

export interface GlobalManifestEditionEntry {
  id: string;
  lang: GlobalQuranLanguageCode;
  dir: GlobalQuranDirection;
  script: GlobalQuranScript;
  type: GlobalQuranEditionType;
  title: string;
  scholar: string;
  school: string;
  totalSurahs: number;
  totalEntries: number;
  totalBytesGz: number;
  sha256Index: Record<string, string>;
}

export interface GlobalQuranManifest {
  version: string;
  generatedAt: string;
  verifiedBy: 'Ahl-us-Sunnah Live Gate';
  languages: typeof GLOBAL_QURAN_LANGUAGES;
  translations: GlobalManifestEditionEntry[];
  tafsirs: GlobalManifestEditionEntry[];
  asbab: GlobalManifestEditionEntry[];
}

export interface IngestCliOptions {
  dryRun: boolean;
  upload: boolean;
  editionId?: string;
  cacheDir: string;
  concurrency: number;
}

export interface EditionVerificationRow {
  id: string;
  type: GlobalQuranEditionType;
  totalSurahs: number;
  totalEntries: number;
  totalBytesGz: number;
  aqeedahGate: 'PASS' | 'FAIL';
  r2Status: string;
  uploadedPacks: number;
  skippedPacks: number;
}

export interface S3LikeClient {
  send(command: unknown): Promise<unknown>;
}

export interface IngestionRunDependencies {
  fetchImpl?: typeof fetch;
  s3Client?: S3LikeClient;
  bucketName?: string;
  env?: NodeJS.ProcessEnv;
  silent?: boolean;
}

export interface IngestionRunResult {
  manifest: GlobalQuranManifest;
  rows: EditionVerificationRow[];
  manifestPath: string;
  uploadedManifest: boolean;
}

/**
 * Strictly parses CLI flags and validates any requested `--edition` against the
 * Ahl-us-Sunnah allowlist & denylist BEFORE any network or filesystem activity.
 */
export function parseCliArgs(argv: readonly string[]): IngestCliOptions {
  let dryRunFlag = false;
  let uploadFlag = false;
  let editionId: string | undefined;
  let cacheDir = DEFAULT_CACHE_DIR;
  let concurrency = MAX_CONCURRENCY;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRunFlag = true;
    } else if (arg === '--upload') {
      uploadFlag = true;
    } else if (arg.startsWith('--edition=')) {
      editionId = arg.slice('--edition='.length).trim();
    } else if (arg === '--edition') {
      const next = argv[i + 1];
      if (!next || next.startsWith('--')) {
        throw new Error('Missing value for --edition flag.');
      }
      editionId = next.trim();
      i += 1;
    } else if (arg.startsWith('--cache-dir=')) {
      cacheDir = resolve(arg.slice('--cache-dir='.length).trim());
    } else if (arg.startsWith('--concurrency=')) {
      const parsed = Number.parseInt(arg.slice('--concurrency='.length), 10);
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > MAX_CONCURRENCY) {
        throw new Error(`--concurrency must be an integer between 1 and ${MAX_CONCURRENCY}.`);
      }
      concurrency = parsed;
    } else {
      assertNotBannedEdition(arg);
      throw new Error(
        `Unknown CLI flag "${arg}". Supported flags: --dry-run, --upload, --edition=<id>, --cache-dir=<path>, --concurrency=<1..6>.`
      );
    }
  }

  if (dryRunFlag && uploadFlag) {
    throw new Error('Cannot pass both --dry-run and --upload at the same time.');
  }

  if (editionId !== undefined) {
    // Hard-fail immediately if banned or absent from verified allowlist
    assertVerifiedGlobalEdition(editionId);
  }

  return {
    dryRun: !uploadFlag,
    upload: uploadFlag,
    editionId: editionId?.toLowerCase(),
    cacheDir,
    concurrency,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolveTimer) => setTimeout(resolveTimer, ms));
}

export async function fetchWithRetry(
  url: string,
  fetchImpl: typeof fetch,
  options: { maxRetries?: number; baseDelayMs?: number; allow404?: boolean } = {}
): Promise<Response | null> {
  assertNotBannedEdition(url);
  const maxRetries = options.maxRetries ?? 4;
  const baseDelayMs = options.baseDelayMs ?? 400;

  let lastError: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let response: Response;
    try {
      response = await fetchImpl(url, {
        headers: {
          'User-Agent': 'Lawaih-Global-Quran-Pipeline/1.0 (+https://lawaih.app)',
          Accept: 'application/json, text/plain;q=0.9, */*;q=0.8',
        },
      });
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries) {
        break;
      }
      const backoffMs = baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 120);
      await sleep(backoffMs);
      continue;
    }

    if (response.ok) {
      return response;
    }

    if (response.status === 404 && options.allow404) {
      return null;
    }

    const retryable = response.status === 429 || response.status >= 500;
    const httpErr = new Error(`HTTP ${response.status} ${response.statusText} for ${url}`);
    if (!retryable || attempt === maxRetries) {
      throw httpErr;
    }
    lastError = httpErr;

    const backoffMs = baseDelayMs * 2 ** attempt + Math.floor(Math.random() * 120);
    await sleep(backoffMs);
  }

  throw new Error(
    `Failed to fetch "${url}" after ${maxRetries + 1} attempts: ${
      lastError instanceof Error ? lastError.message : String(lastError)
    }`
  );
}

/**
 * Runs an async worker across items with strict bounded concurrency (<= MAX_CONCURRENCY).
 */
export async function runWithConcurrency<T, R>(
  items: readonly T[],
  concurrency: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  const limit = Math.max(1, Math.min(MAX_CONCURRENCY, concurrency));
  const results = new Array<R>(items.length);
  let cursor = 0;

  async function nextWorker(): Promise<void> {
    while (cursor < items.length) {
      const idx = cursor;
      cursor += 1;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => nextWorker());
  await Promise.all(workers);
  return results;
}

export function createR2S3Client(env: NodeJS.ProcessEnv = process.env): {
  client: S3Client;
  bucketName: string;
} {
  const accountId = env.R2_ACCOUNT_ID?.trim();
  const accessKeyId = env.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = env.R2_SECRET_ACCESS_KEY?.trim();
  const bucketName = env.R2_BUCKET_NAME?.trim() || DEFAULT_R2_BUCKET_NAME;

  const missing: string[] = [];
  if (!accountId) missing.push('R2_ACCOUNT_ID');
  if (!accessKeyId) missing.push('R2_ACCESS_KEY_ID');
  if (!secretAccessKey) missing.push('R2_SECRET_ACCESS_KEY');

  if (missing.length > 0) {
    throw new Error(
      `Missing Cloudflare R2 environment variable(s) for --upload: ${missing.join(', ')}. ` +
        `Set them in your environment (see .env.example) or run with --dry-run.`
    );
  }

  const client = new S3Client({
    region: 'auto',
    endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
    credentials: {
      accessKeyId: accessKeyId!,
      secretAccessKey: secretAccessKey!,
    },
  });

  return { client, bucketName };
}

async function readS3BodyAsString(body: unknown): Promise<string> {
  if (!body) return '';
  if (typeof body === 'string') return body;
  if (Buffer.isBuffer(body)) return body.toString('utf8');
  if (
    typeof body === 'object' &&
    body !== null &&
    'transformToString' in body &&
    typeof (body as { transformToString: () => Promise<string> }).transformToString === 'function'
  ) {
    return (body as { transformToString: (encoding?: string) => Promise<string> }).transformToString(
      'utf8'
    );
  }
  const chunks: Buffer[] = [];
  for await (const chunk of body as AsyncIterable<Uint8Array | string>) {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString('utf8');
}

export async function fetchExistingR2Manifest(
  s3Client: S3LikeClient,
  bucketName: string
): Promise<GlobalQuranManifest | null> {
  try {
    const response = (await s3Client.send(
      new GetObjectCommand({
        Bucket: bucketName,
        Key: GLOBAL_MANIFEST_R2_KEY,
      })
    )) as { Body?: unknown };
    const text = await readS3BodyAsString(response?.Body);
    if (!text.trim()) return null;
    return JSON.parse(text) as GlobalQuranManifest;
  } catch (err) {
    const code =
      (err as { name?: string; Code?: string; $metadata?: { httpStatusCode?: number } })?.name ??
      (err as { Code?: string })?.Code ??
      '';
    const status = (err as { $metadata?: { httpStatusCode?: number } })?.$metadata?.httpStatusCode;
    if (code === 'NoSuchKey' || code === 'NotFound' || status === 404) {
      return null;
    }
    throw err;
  }
}

function findExistingSha256Index(
  existingManifest: GlobalQuranManifest | null,
  edition: VerifiedGlobalQuranEdition
): Record<string, string> {
  if (!existingManifest) return {};
  const id = getEditionCanonicalId(edition);
  const bucket = getEditionR2BucketPrefix(edition);
  const list =
    bucket === 'translations'
      ? existingManifest.translations
      : bucket === 'tafsir'
        ? existingManifest.tafsirs
        : existingManifest.asbab;
  const entry = list?.find((item) => item.id === id);
  return entry?.sha256Index ?? {};
}

async function fetchAndValidateTanzilEdition(
  edition: VerifiedTanzilEdition,
  fetchImpl: typeof fetch
): Promise<Map<number, Record<string, string>>> {
  const url = getVerifiedUpstreamUrl(edition);
  const response = await fetchWithRetry(url, fetchImpl);
  if (!response) {
    throw new Error(`[Tanzil Gate FAIL] ${edition.editionId}: HTTP 404 for ${url}`);
  }
  const rawText = await response.text();
  const parsed = parseAndValidateTanzilText(edition, rawText);
  return parsed.surahs;
}

async function fetchAndValidateSpa5kEdition(
  edition: VerifiedSpa5kEdition,
  fetchImpl: typeof fetch,
  concurrency: number
): Promise<Map<number, Record<string, string>>> {
  const surahNumbers = Array.from({ length: EXPECTED_SURAH_COUNT }, (_, idx) => idx + 1);
  const surahs = new Map<number, Record<string, string>>();
  const isSparseAsbab = edition.type === 'asbab';

  await runWithConcurrency(surahNumbers, concurrency, async (surahNumber) => {
    const url = getVerifiedUpstreamUrl(edition, surahNumber);
    const response = await fetchWithRetry(url, fetchImpl, { allow404: isSparseAsbab });
    if (!response) {
      // Sparse Asbab al-Nuzul: Surahs with zero recorded occasions of revelation omit the JSON file
      surahs.set(surahNumber, {});
      return;
    }
    const rawJson: unknown = await response.json();
    const normalized = normalizeSpa5kSurahPayload(edition, surahNumber, rawJson);
    surahs.set(surahNumber, normalized);
  });

  validateSpa5kEditionSurahs(edition, surahs);
  return surahs;
}

function sortByRegistryOrder(entries: GlobalManifestEditionEntry[]): GlobalManifestEditionEntry[] {
  const order = new Map<string, number>(
    ALL_VERIFIED_GLOBAL_EDITIONS.map((ed, idx) => [getEditionCanonicalId(ed), idx])
  );
  return [...entries].sort((a, b) => {
    const ia = order.get(a.id) ?? Number.MAX_SAFE_INTEGER;
    const ib = order.get(b.id) ?? Number.MAX_SAFE_INTEGER;
    return ia - ib;
  });
}

export function buildMergedManifest(
  existingManifest: GlobalQuranManifest | null,
  updatedEntries: Map<string, { bucket: 'translations' | 'tafsir' | 'asbab'; entry: GlobalManifestEditionEntry }>,
  generatedAt: string = new Date().toISOString()
): GlobalQuranManifest {
  const translationsMap = new Map<string, GlobalManifestEditionEntry>();
  const tafsirsMap = new Map<string, GlobalManifestEditionEntry>();
  const asbabMap = new Map<string, GlobalManifestEditionEntry>();

  if (existingManifest) {
    for (const item of existingManifest.translations ?? []) translationsMap.set(item.id, item);
    for (const item of existingManifest.tafsirs ?? []) tafsirsMap.set(item.id, item);
    for (const item of existingManifest.asbab ?? []) asbabMap.set(item.id, item);
  }

  for (const { bucket, entry } of updatedEntries.values()) {
    if (bucket === 'translations') translationsMap.set(entry.id, entry);
    else if (bucket === 'tafsir') tafsirsMap.set(entry.id, entry);
    else asbabMap.set(entry.id, entry);
  }

  return {
    version: GLOBAL_MANIFEST_VERSION,
    generatedAt,
    verifiedBy: 'Ahl-us-Sunnah Live Gate',
    languages: GLOBAL_QURAN_LANGUAGES,
    translations: sortByRegistryOrder([...translationsMap.values()]),
    tafsirs: sortByRegistryOrder([...tafsirsMap.values()]),
    asbab: sortByRegistryOrder([...asbabMap.values()]),
  };
}

export function formatVerificationTable(rows: readonly EditionVerificationRow[]): string {
  const headers = [
    'Edition ID',
    'Type',
    'Surahs',
    'Ayahs/Entries',
    'Total Gzipped KB',
    'Aqeedah Gate',
    'R2 Status',
  ];

  const stringRows = rows.map((row) => [
    row.id,
    row.type,
    String(row.totalSurahs),
    String(row.totalEntries),
    (row.totalBytesGz / 1024).toFixed(1),
    row.aqeedahGate,
    row.r2Status,
  ]);

  const widths = headers.map((header, colIdx) =>
    Math.max(header.length, ...stringRows.map((r) => r[colIdx].length))
  );

  const renderLine = (cols: string[]) =>
    `| ${cols.map((val, idx) => val.padEnd(widths[idx])).join(' | ')} |`;

  const separator = `+-${widths.map((w) => '-'.repeat(w)).join('-+-')}-+`;

  return [
    separator,
    renderLine(headers),
    separator,
    ...stringRows.map(renderLine),
    separator,
  ].join('\n');
}

/**
 * Executes the end-to-end deterministic ingestion pipeline for either all 25 verified
 * editions or a single allowlisted `--edition=<id>`.
 */
export async function runGlobalQuranIngestion(
  options: IngestCliOptions,
  deps: IngestionRunDependencies = {}
): Promise<IngestionRunResult> {
  const fetchImpl = deps.fetchImpl ?? globalThis.fetch;
  const silent = deps.silent ?? false;

  const targetEditions: VerifiedGlobalQuranEdition[] = options.editionId
    ? [assertVerifiedGlobalEdition(options.editionId)]
    : [...ALL_VERIFIED_GLOBAL_EDITIONS];

  // Double-check every target edition against denylist/allowlist before any I/O
  for (const ed of targetEditions) {
    assertVerifiedGlobalEdition(getEditionCanonicalId(ed));
  }

  let s3Client: S3LikeClient | undefined = deps.s3Client;
  let bucketName = deps.bucketName ?? deps.env?.R2_BUCKET_NAME ?? process.env.R2_BUCKET_NAME ?? DEFAULT_R2_BUCKET_NAME;
  let existingManifest: GlobalQuranManifest | null = null;

  if (options.upload) {
    if (!s3Client) {
      const created = createR2S3Client(deps.env ?? process.env);
      s3Client = created.client;
      bucketName = deps.bucketName ?? created.bucketName;
    }
    existingManifest = await fetchExistingR2Manifest(s3Client, bucketName);
  }

  const updatedEntries = new Map<
    string,
    { bucket: 'translations' | 'tafsir' | 'asbab'; entry: GlobalManifestEditionEntry }
  >();
  const rows: EditionVerificationRow[] = [];

  for (const edition of targetEditions) {
    const id = getEditionCanonicalId(edition);
    const bucketPrefix = getEditionR2BucketPrefix(edition);

    if (!silent) {
      console.log(`\n[Ingest] Fetching & validating ${id} (${edition.source}/${edition.type})...`);
    }

    const surahs =
      edition.source === 'tanzil'
        ? await fetchAndValidateTanzilEdition(edition, fetchImpl)
        : await fetchAndValidateSpa5kEdition(edition, fetchImpl, options.concurrency);

    // Automated Aqeedah Checksum Gate on Surah 20:5
    const aqeedah = runAqeedahChecksumGate(edition, surahs);
    if (!aqeedah.passed) {
      throw new Error(aqeedah.error ?? `[Aqeedah Gate FAIL] ${id} failed Surah 20:5 check.`);
    }

    // Compress all 114 Surah packs with gzip level 9 + SHA-256 and write local cache
    const packs: GzippedPackResult[] = [];
    const sha256Index: Record<string, string> = {};
    let totalBytesGz = 0;
    let totalEntries = 0;

    for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
      const ayahMap = surahs.get(s) ?? {};
      totalEntries += Object.keys(ayahMap).length;
      const pack = gzipSurahPackWithSha256(edition, s, ayahMap);
      packs.push(pack);
      sha256Index[String(s)] = pack.sha256;
      totalBytesGz += pack.bytesGz;

      const localFile = join(options.cacheDir, bucketPrefix, id, `${s}.json.gz`);
      await mkdir(dirname(localFile), { recursive: true });
      await writeFile(localFile, pack.gzBuffer);
    }

    let uploadedPacks = 0;
    let skippedPacks = 0;
    let r2Status = 'DRY-RUN (cached)';

    if (options.upload && s3Client) {
      const existingSha = findExistingSha256Index(existingManifest, edition);
      const packsToUpload = packs.filter((p) => existingSha[String(p.surah)] !== p.sha256);
      skippedPacks = packs.length - packsToUpload.length;

      await runWithConcurrency(packsToUpload, options.concurrency, async (pack) => {
        const key = getEditionSurahR2Key(edition, pack.surah);
        await s3Client!.send(
          new PutObjectCommand({
            Bucket: bucketName,
            Key: key,
            Body: pack.gzBuffer,
            ContentType: 'application/json; charset=utf-8',
            ContentEncoding: 'gzip',
            CacheControl: 'public, max-age=31536000, immutable',
          })
        );
      });

      uploadedPacks = packsToUpload.length;
      r2Status =
        uploadedPacks === 0
          ? `UP-TO-DATE (${skippedPacks} skipped)`
          : `UPLOADED (${uploadedPacks} put, ${skippedPacks} skipped)`;
    }

    const entry: GlobalManifestEditionEntry = {
      id,
      lang: edition.lang,
      dir: edition.dir,
      script: edition.script,
      type: edition.type,
      title: edition.title,
      scholar: edition.scholar,
      school: edition.school,
      totalSurahs: EXPECTED_SURAH_COUNT,
      totalEntries,
      totalBytesGz,
      sha256Index,
    };

    updatedEntries.set(id, { bucket: bucketPrefix, entry });

    rows.push({
      id,
      type: edition.type,
      totalSurahs: EXPECTED_SURAH_COUNT,
      totalEntries,
      totalBytesGz,
      aqeedahGate: 'PASS',
      r2Status,
      uploadedPacks,
      skippedPacks,
    });
  }

  // Build final manifest and write to local cache
  const manifest = buildMergedManifest(existingManifest, updatedEntries);
  const manifestPath = join(options.cacheDir, 'global-manifest.json');
  await mkdir(dirname(manifestPath), { recursive: true });
  const manifestJson = JSON.stringify(manifest, null, 2);
  await writeFile(manifestPath, manifestJson, 'utf8');

  // Upload manifest ATOMICALLY LAST only after all Surah packs have passed & uploaded
  let uploadedManifest = false;
  if (options.upload && s3Client) {
    await s3Client.send(
      new PutObjectCommand({
        Bucket: bucketName,
        Key: GLOBAL_MANIFEST_R2_KEY,
        Body: Buffer.from(manifestJson, 'utf8'),
        ContentType: 'application/json; charset=utf-8',
        CacheControl: 'public, max-age=3600',
      })
    );
    uploadedManifest = true;
  }

  if (!silent) {
    console.log('\n' + formatVerificationTable(rows));
    const totalKb = rows.reduce((acc, r) => acc + r.totalBytesGz, 0) / 1024;
    console.log(
      `\n[Summary] Editions: ${rows.length} | Total Gzipped: ${totalKb.toFixed(1)} KB | ` +
        `Local Manifest: ${manifestPath} | R2 Manifest Uploaded: ${uploadedManifest ? 'YES' : 'NO (--dry-run)'}`
    );
  }

  return {
    manifest,
    rows,
    manifestPath,
    uploadedManifest,
  };
}

async function main(): Promise<void> {
  try {
    const options = parseCliArgs(process.argv.slice(2));
    await runGlobalQuranIngestion(options);
  } catch (err) {
    console.error(
      `\n[FATAL] ${err instanceof Error ? err.message : String(err)}`
    );
    process.exit(1);
  }
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);

if (isDirectExecution) {
  void main();
}
