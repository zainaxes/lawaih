/**
 * Taffarus Tadabbur — Quran Pillar Phase 2
 * Classical Sunni Tafsir & Asbab al-Nuzul Allowlist, Sanitizer, Deduplication & Audit Test Suite
 * (`src/modules/tadabbur/quran/__tests__/phase2.quran-r2-tafsir.spec.ts`)
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { auditClassicalTafsirsR2 } from '../../../../../scripts/quran/auditClassicalTafsirsR2';
import { compileClassicalTafsirPacks } from '../../../../../scripts/quran/compileClassicalTafsirPacks';
import {
  assertSunniTafsirAllowed,
  VERIFIED_CLASSICAL_SUNNI_TAFSIRS,
} from '../../../../../scripts/quran/constants/sunniTafsirRegistry';
import {
  containsUnsafeTafsirHtml,
  sanitizeTafsirHtml,
} from '../../../../../scripts/quran/utils/sanitizeTafsirHtml';
import type {
  QuranR2Manifest,
  QuranTafsirSurahPack,
} from '../types/r2QuranPack.types';

function mutateTafsirPackAndResign(
  outDir: string,
  editionSlug: string,
  surahPadded: string,
  mutate: (pack: QuranTafsirSurahPack) => void
): void {
  const packPath = path.join(outDir, 'tafsir', editionSlug, `${surahPadded}.json.gz`);
  const manifestPath = path.join(outDir, 'manifest.json');
  const pack = JSON.parse(
    gunzipSync(fs.readFileSync(packPath)).toString('utf8')
  ) as QuranTafsirSurahPack;
  mutate(pack);

  const newRaw = Buffer.from(JSON.stringify(pack), 'utf8');
  const newGz = gzipSync(newRaw, { level: 9 });
  fs.writeFileSync(packPath, newGz);

  const manifest = JSON.parse(
    fs.readFileSync(manifestPath, 'utf8')
  ) as QuranR2Manifest;
  const ref = manifest.tafsirs?.[editionSlug]?.surahs?.[surahPadded];
  if (!ref) throw new Error(`Missing manifest ref for ${editionSlug}/${surahPadded}`);
  ref.sha256 = createHash('sha256').update(newGz).digest('hex');
  ref.gzipBytes = newGz.byteLength;
  ref.rawBytes = newRaw.byteLength;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
}

describe('Quran Phase 2: Ironclad Ahl-us-Sunnah Tafsir Allowlist & Denylist', () => {
  it('passes all 6 locked classical editions and immediately rejects denylisted or unknown slugs', () => {
    assert.equal(VERIFIED_CLASSICAL_SUNNI_TAFSIRS.length, 6);

    const expectedSlugs = [
      'en-al-jalalayn',
      'ar-tafsir-al-jalalayn',
      'tafsir-al-nasafi',
      'ar-tafseer-al-qurtubi',
      'ar-asbab-wahidi',
      'en-asbab-wahidi',
    ];

    for (const slug of expectedSlugs) {
      const meta = assertSunniTafsirAllowed(slug);
      assert.equal(meta.slug, slug);
    }

    const forbiddenSlugs = [
      'ur-tafsir-bayan-ul-quran',
      'ur-tafsir-fe-zalul-quran-syed-qatab',
      'ur-tazkirul-quran',
      'ur-tafseer-ibn-e-kaseer',
      'tafsir-as-saadi',
      'tafsir-ibn-uthaymeen',
      'maududi',
      'ibrahim-al-ali',
      'unverified-random-tafsir',
      '',
    ];

    for (const bad of forbiddenSlugs) {
      assert.throws(() => assertSunniTafsirAllowed(bad));
    }

    // Compiler MUST reject denylisted slug before touching filesystem
    assert.throws(
      () =>
        compileClassicalTafsirPacks({
          editionSlugs: ['ur-tafsir-bayan-ul-quran'],
          silent: true,
        }),
      /Denylist Violation/
    );
  });
});

describe('Quran Phase 2: XSS-Safe & Theme-Safe Semantic HTML Sanitizer', () => {
  it('strips <script>, onclick, and inline style/class attributes while preserving <p>, <b>, <i>, and Arabic diacritics untouched', () => {
    const arabicWithTashkeel = 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ — الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ';
    const dirtyHtml =
      `<div class="legacy-box" style="color:black;font-family:Arial">` +
      `<script>alert("xss")</script>` +
      `<iframe src="https://evil.example/embed"></iframe>` +
      `<p style="color:black;font-family:Arial" onclick="steal()">` +
      `<b class="heading">Imam al-Mahalli</b> explains <i>${arabicWithTashkeel}</i><br />` +
      `</p>` +
      `<p>   </p>` +
      `</div>`;

    const clean = sanitizeTafsirHtml(dirtyHtml);

    assert.equal(clean.includes('<script'), false);
    assert.equal(clean.includes('<iframe'), false);
    assert.equal(clean.includes('onclick'), false);
    assert.equal(clean.includes('style='), false);
    assert.equal(clean.includes('class='), false);
    assert.equal(clean.includes('alert("xss")'), false);
    assert.ok(clean.includes('<p>'));
    assert.ok(clean.includes('<b>Imam al-Mahalli</b>'));
    assert.ok(clean.includes(`<i>${arabicWithTashkeel}</i>`));
    assert.equal(containsUnsafeTafsirHtml(clean).length, 0);

    // Whitespace-only or empty-tag commentary MUST return empty string (omitted cleanly)
    assert.equal(sanitizeTafsirHtml('   <p>  <br> &nbsp; </p>  '), '');
    assert.equal(sanitizeTafsirHtml('<script>bad()</script>'), '');
  });
});

describe('Quran Phase 2: Dual-Format Ingestion & Group-Pointer Deduplication', () => {
  it('ingests spa5k per-Surah JSON and QUL group-pointer JSON, deduplicates identical passages, and omits empty Asbab al-Nuzul ayahs', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-quran-p2-ingest-'));
    try {
      const rawDir = path.join(tempDir, 'raw-tafsir');
      const outDir = path.join(tempDir, 'r2');

      // 1. spa5k per-Surah JSON for `en-al-jalalayn` (Surah 1 with consecutive identical commentary on 1:2 & 1:3)
      const jalalaynDir = path.join(rawDir, 'en-al-jalalayn');
      fs.mkdirSync(jalalaynDir, { recursive: true });
      fs.writeFileSync(
        path.join(jalalaynDir, '1.json'),
        JSON.stringify({
          ayahs: [
            { ayah: 1, text: '<p style="color:black">In the Name of Allah, the Compassionate, the Merciful.</p>' },
            { ayah: 2, text: '<p><b>Praise be to Allah</b>, Lord of all the worlds, the Compassionate, the Merciful.</p>' },
            { ayah: 3, text: '<p><b>Praise be to Allah</b>, Lord of all the worlds, the Compassionate, the Merciful.</p>' },
            { ayah: 4, text: '<p>Master of the Day of Recompense.</p>' },
          ],
        }),
        'utf8'
      );

      // 2. QUL single-file JSON with explicit group pointers for `tafsir-al-nasafi` (Surah 2:3..2:5)
      const nasafiDir = path.join(rawDir, 'tafsir-al-nasafi');
      fs.mkdirSync(nasafiDir, { recursive: true });
      fs.writeFileSync(
        path.join(nasafiDir, 'tafsir-al-nasafi.json'),
        JSON.stringify({
          '2:3': {
            text: '<p>الَّذِينَ يُؤْمِنُونَ بِالْغَيْبِ وَيُقِيمُونَ الصَّلَاةَ — تفسير الإمام النسفي.</p>',
            ayah_keys: ['2:3', '2:4', '2:5'],
          },
          '2:4': '2:3',
          '2:5': '2:3',
        }),
        'utf8'
      );

      // 3. Sparse Imam al-Wahidi Asbab al-Nuzul (`en-asbab-wahidi`) with blank ayahs that MUST be omitted
      const wahidiDir = path.join(rawDir, 'en-asbab-wahidi');
      fs.mkdirSync(wahidiDir, { recursive: true });
      fs.writeFileSync(
        path.join(wahidiDir, '2.json'),
        JSON.stringify({
          ayahs: [
            { ayah: 1, text: '   ' },
            { ayah: 2, text: '<p>&nbsp;</p>' },
            { ayah: 144, text: '<p>Revealed when the Qiblah turned toward the Sacred Mosque in Makkah.</p>' },
          ],
        }),
        'utf8'
      );

      const compiled = compileClassicalTafsirPacks({
        editionSlugs: ['en-al-jalalayn', 'tafsir-al-nasafi', 'en-asbab-wahidi'],
        rawTafsirDir: rawDir,
        outDir,
        surahNumbers: [1, 2],
        allowFixtureFallback: false,
        silent: true,
      });

      assert.equal(compiled.compiledEditions['en-al-jalalayn'].sourceMode, 'qul_verified');
      assert.equal(compiled.compiledEditions['tafsir-al-nasafi'].sourceMode, 'qul_verified');
      assert.equal(compiled.compiledEditions['en-asbab-wahidi'].sourceMode, 'qul_verified');

      // Check spa5k consecutive deduplication on Surah 1 (`1:3` -> `1:2`)
      const jalalaynS1 = JSON.parse(
        gunzipSync(
          fs.readFileSync(path.join(outDir, 'tafsir', 'en-al-jalalayn', '001.json.gz'))
        ).toString('utf8')
      ) as QuranTafsirSurahPack;
      assert.equal(jalalaynS1.coveredAyahCount, 4);
      assert.equal(jalalaynS1.pointers['1:3'], '1:2');
      assert.deepEqual(jalalaynS1.entries['1:2'].ayahKeys, ['1:2', '1:3']);
      assert.equal(jalalaynS1.entries['1:1'].textHtml.includes('style='), false);

      // Check QUL group-pointer deduplication on Surah 2 (`2:4` -> `2:3`, `2:5` -> `2:3`)
      const nasafiS2 = JSON.parse(
        gunzipSync(
          fs.readFileSync(path.join(outDir, 'tafsir', 'tafsir-al-nasafi', '002.json.gz'))
        ).toString('utf8')
      ) as QuranTafsirSurahPack;
      assert.equal(nasafiS2.coveredAyahCount, 3);
      assert.equal(nasafiS2.pointers['2:4'], '2:3');
      assert.equal(nasafiS2.pointers['2:5'], '2:3');
      assert.deepEqual(nasafiS2.entries['2:3'].ayahKeys, ['2:3', '2:4', '2:5']);

      // Check Asbab al-Nuzul omits empty ayahs cleanly (ONLY 2:144 stored; Surah 1 omitted completely)
      assert.equal(
        fs.existsSync(path.join(outDir, 'tafsir', 'en-asbab-wahidi', '001.json.gz')),
        false
      );
      const wahidiS2 = JSON.parse(
        gunzipSync(
          fs.readFileSync(path.join(outDir, 'tafsir', 'en-asbab-wahidi', '002.json.gz'))
        ).toString('utf8')
      ) as QuranTafsirSurahPack;
      assert.equal(wahidiS2.coveredAyahCount, 1);
      assert.deepEqual(Object.keys(wahidiS2.entries), ['2:144']);

      const audit = auditClassicalTafsirsR2({
        outDir,
        requireAll114ForCoreTafsirs: false,
      });
      assert.equal(audit.passed, true, `Audit errors: ${audit.errors.join('; ')}`);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('Quran Phase 2: Manifest Integrity & Audit Gate Tamper Detection', () => {
  it('passes clean 114-Surah packs and hard-fails on tampered SHA-256, broken pointers, leaked XSS/style, or denylisted edition in manifest', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-quran-p2-audit-'));
    try {
      compileClassicalTafsirPacks({
        outDir: tempDir,
        silent: true,
      });

      // 1. Clean 6-edition corpus MUST PASS (4 core Tafsirs x 114 Surahs + 2 Wahidi Asbab al-Nuzul)
      const cleanAudit = auditClassicalTafsirsR2({ outDir: tempDir });
      assert.equal(
        cleanAudit.passed,
        true,
        `Expected clean audit to pass:\n${cleanAudit.errors.join('\n')}`
      );
      assert.equal(cleanAudit.editionsVerified, 6);
      assert.ok(cleanAudit.totalPointersVerified > 0);

      const manifestPath = path.join(tempDir, 'manifest.json');
      const originalManifestRaw = fs.readFileSync(manifestPath, 'utf8');

      // 2. Tamper SHA-256 hash in manifest.json -> MUST FAIL
      const tamperedShaManifest = JSON.parse(originalManifestRaw) as QuranR2Manifest;
      tamperedShaManifest.tafsirs!['en-al-jalalayn'].surahs['001'].sha256 = 'f'.repeat(64);
      fs.writeFileSync(manifestPath, JSON.stringify(tamperedShaManifest, null, 2), 'utf8');
      const shaFail = auditClassicalTafsirsR2({ outDir: tempDir });
      assert.equal(shaFail.passed, false);
      assert.ok(shaFail.errors.some((e) => e.includes('SHA-256 verification FAILED')));
      fs.writeFileSync(manifestPath, originalManifestRaw, 'utf8');

      // 3. Inject broken group pointer -> MUST FAIL
      const origNasafi002 = fs.readFileSync(
        path.join(tempDir, 'tafsir', 'tafsir-al-nasafi', '002.json.gz')
      );
      mutateTafsirPackAndResign(tempDir, 'tafsir-al-nasafi', '002', (pack) => {
        pack.pointers['2:2'] = '2:9999';
      });
      const pointerFail = auditClassicalTafsirsR2({ outDir: tempDir });
      assert.equal(pointerFail.passed, false);
      assert.ok(pointerFail.errors.some((e) => e.includes('Broken group pointer')));
      fs.writeFileSync(
        path.join(tempDir, 'tafsir', 'tafsir-al-nasafi', '002.json.gz'),
        origNasafi002
      );
      fs.writeFileSync(manifestPath, originalManifestRaw, 'utf8');

      // 4. Leak <script> and inline style= into pack -> MUST FAIL
      const origQurtubi001 = fs.readFileSync(
        path.join(tempDir, 'tafsir', 'ar-tafseer-al-qurtubi', '001.json.gz')
      );
      mutateTafsirPackAndResign(tempDir, 'ar-tafseer-al-qurtubi', '001', (pack) => {
        pack.entries['1:1'].textHtml =
          '<p style="color:red">Bad</p><script>alert(1)</script>';
      });
      const xssFail = auditClassicalTafsirsR2({ outDir: tempDir });
      assert.equal(xssFail.passed, false);
      assert.ok(xssFail.errors.some((e) => e.includes('Unsafe HTML detected')));
      fs.writeFileSync(
        path.join(tempDir, 'tafsir', 'ar-tafseer-al-qurtubi', '001.json.gz'),
        origQurtubi001
      );
      fs.writeFileSync(manifestPath, originalManifestRaw, 'utf8');

      // 5. Inject denylisted edition (`tafsir-as-saadi`) into manifest.json -> MUST FAIL
      const poisonedManifest = JSON.parse(originalManifestRaw) as QuranR2Manifest;
      poisonedManifest.tafsirs!['tafsir-as-saadi'] = {
        ...poisonedManifest.tafsirs!['en-al-jalalayn'],
        edition: {
          ...poisonedManifest.tafsirs!['en-al-jalalayn'].edition,
          slug: 'tafsir-as-saadi',
        },
      };
      fs.writeFileSync(manifestPath, JSON.stringify(poisonedManifest, null, 2), 'utf8');
      const denylistFail = auditClassicalTafsirsR2({ outDir: tempDir });
      assert.equal(denylistFail.passed, false);
      assert.ok(denylistFail.errors.some((e) => e.includes('Denylist Violation')));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
