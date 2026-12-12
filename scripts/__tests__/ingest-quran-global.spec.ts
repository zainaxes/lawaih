import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { gunzipSync } from 'node:zlib';
import {
  ALL_VERIFIED_GLOBAL_EDITIONS,
  BANNED_EDITION_PATTERNS,
  GLOBAL_QURAN_LANGUAGES,
  VERIFIED_SPA5K_EDITIONS,
  VERIFIED_TANZIL_EDITIONS,
  assertNotBannedEdition,
  assertVerifiedGlobalEdition,
  getEditionCanonicalId,
  getVerifiedUpstreamUrl,
} from '../config/quran-verified-registry';
import {
  AQEEDAH_20_5_CHECKSUMS,
  gzipSurahPackWithSha256,
  normalizeSpa5kSurahPayload,
  parseAndValidateTanzilText,
  runAqeedahChecksumGate,
  validateSpa5kEditionSurahs,
} from '../lib/quran-gate';
import {
  GLOBAL_MANIFEST_R2_KEY,
  formatVerificationTable,
  parseCliArgs,
  runGlobalQuranIngestion,
  type GlobalQuranManifest,
  type S3LikeClient,
} from '../ingest-quran-global';
import {
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
  EXPECTED_TOTAL_AYAHS,
} from '../quran/constants/hanafiSajdahSet';

function buildValidTanzilFixture(override20_5?: string): string {
  const lines: string[] = [
    '# Tanzil.net fixture header',
    '',
  ];
  for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
    const count = EXPECTED_SURAH_AYAH_COUNTS[s];
    for (let a = 1; a <= count; a += 1) {
      const text =
        s === 20 && a === 5 && override20_5 !== undefined
          ? override20_5
          : `Verified ayah text ${s}:${a}`;
      lines.push(`${s}|${a}|${text}`);
    }
  }
  lines.push('# End of file');
  return lines.join('\n');
}

test('registry locks exact 16 Tanzil + 9 spa5k editions across 13 languages and blocks all 30 banned patterns', () => {
  assert.equal(VERIFIED_TANZIL_EDITIONS.length, 16);
  assert.equal(VERIFIED_SPA5K_EDITIONS.length, 9);
  assert.equal(ALL_VERIFIED_GLOBAL_EDITIONS.length, 25);
  assert.equal(GLOBAL_QURAN_LANGUAGES.length, 13);
  assert.equal(BANNED_EDITION_PATTERNS.length, 30);

  // Every allowlisted edition must pass both allowlist and denylist checks
  for (const ed of ALL_VERIFIED_GLOBAL_EDITIONS) {
    const id = getEditionCanonicalId(ed);
    assert.equal(assertVerifiedGlobalEdition(id), ed);
    const url = getVerifiedUpstreamUrl(ed, ed.source === 'spa5k' ? 1 : undefined);
    assert.ok(url.startsWith('https://'));
  }

  // Every single banned pattern must throw fatally
  for (const banned of BANNED_EDITION_PATTERNS) {
    assert.throws(() => assertNotBannedEdition(banned), /FATAL AQEEDAH DENYLIST VIOLATION/);
    assert.throws(
      () => assertVerifiedGlobalEdition(`ar.${banned}`),
      /FATAL AQEEDAH DENYLIST VIOLATION/
    );
    assert.throws(
      () => parseCliArgs([`--edition=${banned}`]),
      /FATAL AQEEDAH DENYLIST VIOLATION/
    );
  }

  // Unlisted non-banned edition must also fail allowlist lock
  assert.throws(
    () => parseCliArgs(['--edition=fr.unknown']),
    /FATAL ALLOWLIST VIOLATION/
  );
  // Contradictory flags must fail
  assert.throws(
    () => parseCliArgs(['--dry-run', '--upload']),
    /Cannot pass both --dry-run and --upload/
  );
});

test('Tanzil gate enforces exact 6,236 ayahs across 114 Surahs and rejects corruptions', () => {
  const edition = VERIFIED_TANZIL_EDITIONS.find((e) => e.editionId === 'ur.kanzuliman')!;
  const validRaw = buildValidTanzilFixture();
  const parsed = parseAndValidateTanzilText(edition, validRaw);

  assert.equal(parsed.totalSurahs, EXPECTED_SURAH_COUNT);
  assert.equal(parsed.totalEntries, EXPECTED_TOTAL_AYAHS);
  assert.equal(parsed.surahs.get(1)?.['1'], 'Verified ayah text 1:1');
  assert.equal(parsed.surahs.get(114)?.['6'], 'Verified ayah text 114:6');

  // Missing one ayah must fail
  const missingOne = validRaw.replace('114|6|Verified ayah text 114:6', '');
  assert.throws(
    () => parseAndValidateTanzilText(edition, missingOne),
    /expected exactly 6236 ayahs/
  );

  // Duplicate key must fail
  const duplicate = `${validRaw}\n1|1|Duplicate`;
  assert.throws(() => parseAndValidateTanzilText(edition, duplicate), /duplicate verse key 1:1/);

  // Replacement char \uFFFD must fail
  const corruptUtf8 = validRaw.replace('Verified ayah text 1:1', 'Corrupt \uFFFD text');
  assert.throws(
    () => parseAndValidateTanzilText(edition, corruptUtf8),
    /invalid UTF-8 replacement character/
  );

  // Empty ayah text must fail
  const emptyAyah = validRaw.replace('1|1|Verified ayah text 1:1', '1|1|   ');
  assert.throws(() => parseAndValidateTanzilText(edition, emptyAyah), /empty ayah text at 1:1/);
});

test('spa5k normalizer handles both Arabic top-level array and English { ayahs: [...] } schemas including sparse Asbab', () => {
  const arEdition = VERIFIED_SPA5K_EDITIONS.find((e) => e.slug === 'ar-tafsir-al-jalalayn')!;
  const enEdition = VERIFIED_SPA5K_EDITIONS.find((e) => e.slug === 'en-al-jalalayn')!;
  const asbabEdition = VERIFIED_SPA5K_EDITIONS.find(
    (e) => e.slug === 'en-asbab-al-nuzul-by-al-wahidi'
  )!;

  const arNormalized = normalizeSpa5kSurahPayload(arEdition, 1, [
    { surah: 1, ayah: 1, text: 'تفسير البسملة' },
    { surah: 1, ayah: 2, text: 'الحمد لله' },
  ]);
  assert.deepEqual(arNormalized, { '1': 'تفسير البسملة', '2': 'الحمد لله' });

  const enNormalized = normalizeSpa5kSurahPayload(enEdition, 1, {
    ayahs: [
      { surah: 1, ayah: 1, text: 'In the Name of God...' },
      { surah: 1, ayah: 2, text: 'All praise belongs to God...' },
    ],
  });
  assert.deepEqual(enNormalized, {
    '1': 'In the Name of God...',
    '2': 'All praise belongs to God...',
  });

  // Sparse Asbab al-Nuzul preserves empty Surahs cleanly across all 114 Surahs
  const sparseSurahs = new Map<number, Record<string, string>>();
  for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
    sparseSurahs.set(
      s,
      s === 2 ? normalizeSpa5kSurahPayload(asbabEdition, s, { ayahs: [{ surah: 2, ayah: 14, text: 'Revealed regarding the hypocrites.' }] }) : {}
    );
  }
  const validated = validateSpa5kEditionSurahs(asbabEdition, sparseSurahs);
  assert.equal(validated.totalSurahs, 114);
  assert.equal(validated.totalEntries, 1);

  const gate = runAqeedahChecksumGate(asbabEdition, sparseSurahs);
  assert.equal(gate.passed, true);
  assert.equal(gate.checkedRule, 'asbab-sparse-exempt');
});

test('Aqeedah Checksum Gate on Surah 20:5 passes authentic text and fails on silent upstream swap', () => {
  for (const [editionId, rule] of Object.entries(AQEEDAH_20_5_CHECKSUMS)) {
    const edition = assertVerifiedGlobalEdition(editionId) as (typeof VERIFIED_TANZIL_EDITIONS)[number];

    // Authentic wording passes
    const passParsed = parseAndValidateTanzilText(
      edition,
      buildValidTanzilFixture(`Authentic rendering containing ${rule.expectedSubstring} cleanly.`)
    );
    const passResult = runAqeedahChecksumGate(edition, passParsed.surahs);
    assert.equal(passResult.passed, true, `${editionId} should pass with authentic 20:5 wording`);

    // Silently swapped anthropomorphic wording fails
    const failParsed = parseAndValidateTanzilText(
      edition,
      buildValidTanzilFixture('Swapped literal anthropomorphic text.')
    );
    const failResult = runAqeedahChecksumGate(edition, failParsed.surahs);
    assert.equal(failResult.passed, false, `${editionId} must FAIL when 20:5 checksum does not match`);
    assert.match(failResult.error ?? '', /Aqeedah Gate FAIL/);
  }
});

test('incremental R2 upload diffs SHA-256, sets immutable gzip headers, and uploads global-manifest.json atomically last', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'lawaih-quran-global-test-'));
  try {
    const ruEdition = VERIFIED_TANZIL_EDITIONS.find((e) => e.editionId === 'ru.kalam')!;
    const ruText = buildValidTanzilFixture(
      'Милостивый возвысился над Аршем возвышением овладения и власти.'
    );
    const parsed = parseAndValidateTanzilText(ruEdition, ruText);

    // Pre-seed R2 with Surah 1..113 already matching exact SHA-256, and Surah 114 stale
    const existingShaIndex: Record<string, string> = {};
    for (let s = 1; s <= 113; s += 1) {
      const pack = gzipSurahPackWithSha256(ruEdition, s, parsed.surahs.get(s)!);
      existingShaIndex[String(s)] = pack.sha256;
    }
    existingShaIndex['114'] = 'stale-sha256-digest';

    const existingManifest: GlobalQuranManifest = {
      version: '1.0.0',
      generatedAt: '2026-01-01T00:00:00.000Z',
      verifiedBy: 'Ahl-us-Sunnah Live Gate',
      languages: GLOBAL_QURAN_LANGUAGES,
      translations: [
        {
          id: 'ru.kalam',
          lang: 'ru',
          dir: 'ltr',
          script: 'cyrillic',
          type: 'translation',
          title: ruEdition.title,
          scholar: ruEdition.scholar,
          school: ruEdition.school,
          totalSurahs: 114,
          totalEntries: 6236,
          totalBytesGz: 1000,
          sha256Index: existingShaIndex,
        },
      ],
      tafsirs: [],
      asbab: [],
    };

    const putCalls: Array<{
      Key: string;
      Bucket: string;
      ContentType?: string;
      ContentEncoding?: string;
      CacheControl?: string;
      Body?: Buffer;
    }> = [];

    const mockS3: S3LikeClient = {
      async send(command: unknown) {
        const input = (command as { input?: Record<string, unknown> }).input ?? {};
        const name = (command as { constructor?: { name?: string } }).constructor?.name;
        if (name === 'GetObjectCommand') {
          return {
            Body: Buffer.from(JSON.stringify(existingManifest), 'utf8'),
          };
        }
        if (name === 'PutObjectCommand') {
          putCalls.push({
            Key: String(input.Key),
            Bucket: String(input.Bucket),
            ContentType: input.ContentType as string | undefined,
            ContentEncoding: input.ContentEncoding as string | undefined,
            CacheControl: input.CacheControl as string | undefined,
            Body: input.Body as Buffer | undefined,
          });
          return {};
        }
        throw new Error(`Unexpected S3 command: ${String(name)}`);
      },
    };

    const mockFetch: typeof fetch = async () =>
      new Response(ruText, { status: 200, headers: { 'content-type': 'text/plain; charset=utf-8' } });

    const result = await runGlobalQuranIngestion(
      {
        dryRun: false,
        upload: true,
        editionId: 'ru.kalam',
        cacheDir: tempDir,
        concurrency: 4,
      },
      {
        fetchImpl: mockFetch,
        s3Client: mockS3,
        bucketName: 'ltadabbur-storage',
        silent: true,
      }
    );

    assert.equal(result.uploadedManifest, true);
    assert.equal(result.rows.length, 1);
    assert.equal(result.rows[0].uploadedPacks, 1);
    assert.equal(result.rows[0].skippedPacks, 113);
    assert.equal(result.rows[0].aqeedahGate, 'PASS');

    // Only 2 PutObject calls: Surah 114 pack FIRST, then global-manifest.json ATOMICALLY LAST
    assert.equal(putCalls.length, 2);
    assert.equal(putCalls[0].Key, 'quran/translations/ru.kalam/114.json.gz');
    assert.equal(putCalls[0].ContentType, 'application/json; charset=utf-8');
    assert.equal(putCalls[0].ContentEncoding, 'gzip');
    assert.equal(putCalls[0].CacheControl, 'public, max-age=31536000, immutable');

    const decodedSurah114 = JSON.parse(gunzipSync(putCalls[0].Body!).toString('utf8')) as {
      editionId: string;
      lang: string;
      surah: number;
      ayahs: Record<string, string>;
    };
    assert.equal(decodedSurah114.editionId, 'ru.kalam');
    assert.equal(decodedSurah114.lang, 'ru');
    assert.equal(decodedSurah114.surah, 114);
    assert.equal(Object.keys(decodedSurah114.ayahs).length, 6);

    assert.equal(putCalls[1].Key, GLOBAL_MANIFEST_R2_KEY);
    assert.equal(putCalls[1].ContentType, 'application/json; charset=utf-8');
    assert.equal(putCalls[1].ContentEncoding, undefined);
    assert.equal(putCalls[1].CacheControl, 'public, max-age=3600');

    // Verify local cache file matches manifest
    const cachedManifest = JSON.parse(
      await readFile(result.manifestPath, 'utf8')
    ) as GlobalQuranManifest;
    assert.equal(cachedManifest.verifiedBy, 'Ahl-us-Sunnah Live Gate');
    assert.equal(cachedManifest.languages.length, 13);
    assert.equal(cachedManifest.translations.length, 1);
    assert.equal(cachedManifest.translations[0].id, 'ru.kalam');

    // Verify formatted summary table contains expected columns
    const table = formatVerificationTable(result.rows);
    assert.match(table, /Edition ID/);
    assert.match(table, /ru\.kalam/);
    assert.match(table, /PASS/);
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});

test('sparse Asbab al-Nuzul tolerates HTTP 404 Surahs cleanly while full Tafsirs hard-fail on HTTP 404', async () => {
  const tempDir = await mkdtemp(join(tmpdir(), 'lawaih-quran-asbab-test-'));
  try {
    const mockSparseFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/2.json')) {
        return new Response(
          JSON.stringify({
            ayahs: [{ surah: 2, ayah: 14, text: 'Revealed regarding the hypocrites.' }],
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }
      return new Response('Not Found', { status: 404, statusText: 'Not Found' });
    };

    const asbabResult = await runGlobalQuranIngestion(
      {
        dryRun: true,
        upload: false,
        editionId: 'en-asbab-al-nuzul-by-al-wahidi',
        cacheDir: tempDir,
        concurrency: 6,
      },
      { fetchImpl: mockSparseFetch, silent: true }
    );

    assert.equal(asbabResult.rows.length, 1);
    assert.equal(asbabResult.rows[0].totalSurahs, 114);
    assert.equal(asbabResult.rows[0].totalEntries, 1);
    assert.equal(asbabResult.rows[0].aqeedahGate, 'PASS');

    await assert.rejects(
      () =>
        runGlobalQuranIngestion(
          {
            dryRun: true,
            upload: false,
            editionId: 'en-al-jalalayn',
            cacheDir: tempDir,
            concurrency: 6,
          },
          { fetchImpl: mockSparseFetch, silent: true }
        ),
      /HTTP 404/
    );
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
});
