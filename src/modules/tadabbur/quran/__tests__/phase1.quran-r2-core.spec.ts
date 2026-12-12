/**
 * Taffarus Tadabbur — Quran Pillar Phase 1
 * 114-Surah Core Pack, Qari Audio Segments & 6,236-Ayah Integrity Test Suite
 * (`src/modules/tadabbur/quran/__tests__/phase1.quran-r2-core.spec.ts`)
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { auditQuranCoreR2 } from '../../../../../scripts/quran/auditQuranCoreR2';
import {
  buildRelativeAudioR2Key,
  compileQariAudioSegments,
  DEFAULT_QARI_CONFIGS,
  validateWordSegmentTuple,
} from '../../../../../scripts/quran/compileQariAudioSegments';
import { compileQuranCorePacks } from '../../../../../scripts/quran/compileQuranCorePacks';
import {
  EXPECTED_HANAFI_SAJDAH_COUNT,
  EXPECTED_SURAH_AYAH_COUNTS,
  EXPECTED_SURAH_COUNT,
  EXPECTED_TOTAL_AYAHS,
  HANAFI_SAJDAH_KEYS,
  MAX_CORE_SURAH_GZIP_BYTES,
} from '../../../../../scripts/quran/constants/hanafiSajdahSet';
import type {
  QuranAudioSegmentPack,
  QuranCoreSurahPack,
  QuranR2Manifest,
} from '../types/r2QuranPack.types';

function rewritePackAndUpdateManifest(
  outDir: string,
  surahPadded: string,
  mutate: (pack: QuranCoreSurahPack) => void
): void {
  const packPath = path.join(outDir, 'core', `${surahPadded}.json.gz`);
  const manifestPath = path.join(outDir, 'manifest.json');
  const pack = JSON.parse(
    gunzipSync(fs.readFileSync(packPath)).toString('utf8')
  ) as QuranCoreSurahPack;
  mutate(pack);
  const newRaw = Buffer.from(JSON.stringify(pack), 'utf8');
  const newGz = gzipSync(newRaw, { level: 9 });
  fs.writeFileSync(packPath, newGz);

  const manifest = JSON.parse(
    fs.readFileSync(manifestPath, 'utf8')
  ) as QuranR2Manifest;
  manifest.core[surahPadded].sha256 = createHash('sha256')
    .update(newGz)
    .digest('hex');
  manifest.core[surahPadded].gzipBytes = newGz.byteLength;
  manifest.core[surahPadded].rawBytes = newRaw.byteLength;
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');
}

describe('Quran Phase 1: Canonical 114-Surah & 14 Hanafi Sajdah Constants', () => {
  it('EXPECTED_SURAH_AYAH_COUNTS sums to exactly 6,236 across 114 Surahs and HANAFI_SAJDAH_KEYS contains exactly 14 keys (including 38:24, excluding 22:77)', () => {
    const surahIds = Object.keys(EXPECTED_SURAH_AYAH_COUNTS).map(Number);
    assert.equal(surahIds.length, EXPECTED_SURAH_COUNT);

    let sum = 0;
    for (let s = 1; s <= EXPECTED_SURAH_COUNT; s += 1) {
      const count = EXPECTED_SURAH_AYAH_COUNTS[s];
      assert.ok(Number.isInteger(count) && count > 0, `Invalid ayah count for Surah ${s}`);
      sum += count;
    }
    assert.equal(sum, EXPECTED_TOTAL_AYAHS);

    assert.equal(HANAFI_SAJDAH_KEYS.size, EXPECTED_HANAFI_SAJDAH_COUNT);
    assert.equal(HANAFI_SAJDAH_KEYS.has('38:24'), true, 'Hanafi fiqh MUST mark 38:24 (Surah Sad)');
    assert.equal(HANAFI_SAJDAH_KEYS.has('22:77'), false, 'Hanafi fiqh MUST NOT mark 22:77');
    assert.equal(HANAFI_SAJDAH_KEYS.has('22:18'), true, 'Hanafi fiqh MUST mark 22:18');
  });
});

describe('Quran Phase 1: 114-Surah Core Pack Compiler & Anti-WBW-Leakage', () => {
  it('emits valid gzipped Surah packs + SHA-256 manifest, joins IndoPak WBW & 15-line page numbers, and strips unattributed WBW meaning/translation fields', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-quran-p1-core-'));
    try {
      const wbwPath = path.join(tempDir, 'indopak-wbw.json');
      const layoutPath = path.join(tempDir, 'indopak-15line.json');
      const outDir = path.join(tempDir, 'r2');

      // Inject unattributed WBW `meaning` & `translation` fields to verify compiler strips them!
      fs.writeFileSync(
        wbwPath,
        JSON.stringify({
          '1:1:1': {
            location: '1:1:1',
            position: 1,
            text_indopak: 'بِسۡمِ',
            meaning: 'UNATTRIBUTED_LEAK_SHOULD_BE_STRIPPED',
            translation: 'SHOULD_NEVER_APPEAR',
            gloss: 'FORBIDDEN_GLOSS',
          },
          '1:1:2': {
            location: '1:1:2',
            position: 2,
            text_indopak: 'اللّٰہِ',
            meaning_en: 'FORBIDDEN',
          },
          '1:1:3': {
            location: '1:1:3',
            position: 3,
            text_indopak: 'الرَّحۡمٰنِ',
            translation: 'FORBIDDEN',
          },
          '1:1:4': {
            location: '1:1:4',
            position: 4,
            text_indopak: 'الرَّحِیۡمِ',
          },
        }),
        'utf8'
      );

      fs.writeFileSync(
        layoutPath,
        JSON.stringify({
          verses: {
            '1:1': {
              pageIndopak15: 1,
              pageMadani: 1,
              hizbNumber: 1,
              wordLines: { 1: 2, 2: 2, 3: 2, 4: 2 },
            },
          },
        }),
        'utf8'
      );

      const compiled = compileQuranCorePacks({
        qulIndopakWbwPath: wbwPath,
        qulLayout15LinePath: layoutPath,
        outDir,
        silent: true,
      });

      assert.equal(compiled.sourceMode, 'qul_verified');
      assert.equal(compiled.emittedFiles.length, EXPECTED_SURAH_COUNT);
      assert.equal(compiled.manifest.totalSurahs, EXPECTED_SURAH_COUNT);
      assert.equal(compiled.manifest.totalAyahs, EXPECTED_TOTAL_AYAHS);
      assert.equal(compiled.manifest.hanafiSajdahCount, EXPECTED_HANAFI_SAJDAH_COUNT);
      assert.ok(compiled.maxPackGzipBytes <= MAX_CORE_SURAH_GZIP_BYTES);

      // Inspect Surah 001 pack to confirm IndoPak WBW join, 15-line metadata, & zero WBW gloss leakage
      const surah1Path = path.join(outDir, 'core', '001.json.gz');
      const surah1Gz = fs.readFileSync(surah1Path);
      const surah1Sha = createHash('sha256').update(surah1Gz).digest('hex');
      assert.equal(surah1Sha, compiled.manifest.core['001'].sha256);

      const surah1 = JSON.parse(
        gunzipSync(surah1Gz).toString('utf8')
      ) as QuranCoreSurahPack;
      const ayah1 = surah1.ayahs[0];
      assert.equal(ayah1.verseKey, '1:1');
      assert.equal(ayah1.pageIndopak15, 1);
      assert.equal(ayah1.words.length, 4);
      assert.equal(ayah1.words[0].textIndopak, 'بِسۡمِ');
      assert.equal(ayah1.words[0].lineIndopak15, 2);

      for (const word of ayah1.words as unknown as Array<Record<string, unknown>>) {
        assert.equal('meaning' in word, false);
        assert.equal('translation' in word, false);
        assert.equal('gloss' in word, false);
        assert.equal('meaning_en' in word, false);
      }
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('Quran Phase 1: Qari Audio Segment Compiler & Monotonicity Lock', () => {
  it('rewrites any upstream external audio URL strictly to relative R2 keys and hard-fails on inverted timestamps (endMs <= startMs)', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-quran-p1-audio-'));
    try {
      const rawAudioDir = path.join(tempDir, 'raw-audio');
      const husaryDir = path.join(rawAudioDir, 'al-husary-murattal');
      fs.mkdirSync(husaryDir, { recursive: true });

      // Valid Surah 1 QUL fixture with an external CDN audio_url that MUST be stripped/rewritten
      fs.writeFileSync(
        path.join(husaryDir, 'surah.json'),
        JSON.stringify({
          '1': {
            duration: 45,
            audio_url: 'https://everyayah.com/data/Husary_128kbps/001.mp3',
          },
        }),
        'utf8'
      );

      const validSegments: Record<string, unknown> = {};
      for (let a = 1; a <= 7; a += 1) {
        const base = (a - 1) * 3000;
        validSegments[`1:${a}`] = {
          timestamp_from: base,
          timestamp_to: base + 2500,
          audio_url: 'https://quran.com/audio/husary/001.mp3',
          segments: [
            [1, base, base + 800],
            [2, base + 810, base + 1600],
            [3, base + 1610, base + 2500],
          ],
        };
      }
      fs.writeFileSync(
        path.join(husaryDir, 'segments.json'),
        JSON.stringify(validSegments),
        'utf8'
      );

      const outDir = path.join(tempDir, 'r2');
      const compiled = compileQariAudioSegments({
        outDir,
        rawAudioDir,
        qaris: [DEFAULT_QARI_CONFIGS[0]],
        surahNumbers: [1],
        silent: true,
      });

      const segPackPath = path.join(
        outDir,
        'audio',
        'al-husary-murattal',
        'segments',
        '001.json.gz'
      );
      const segJsonText = gunzipSync(fs.readFileSync(segPackPath)).toString('utf8');
      assert.equal(/https?:\/\/|everyayah\.com|quran\.com/i.test(segJsonText), false);

      const segPack = JSON.parse(segJsonText) as QuranAudioSegmentPack;
      assert.equal(
        segPack.audioR2Key,
        buildRelativeAudioR2Key('al-husary-murattal', 1)
      );
      assert.equal(segPack.audioR2Key, 'quran/audio/al-husary-murattal/001.mp3');
      assert.equal(compiled.qarisCompiled['al-husary-murattal'].sourceMode, 'qul_verified');

      // Direct unit check on inverted timestamp (endMs <= startMs)
      assert.throws(
        () => validateWordSegmentTuple([1, 1500, 1200], '1:1[0]'),
        /Non-monotonic segment timestamp/
      );
      assert.throws(
        () => validateWordSegmentTuple([1, 1500, 1500], '1:1[0]'),
        /Non-monotonic segment timestamp/
      );

      // End-to-end compiler hard-fail when segments.json has inverted timestamps
      validSegments['1:2'] = {
        timestamp_from: 3000,
        timestamp_to: 5500,
        segments: [
          [1, 3000, 3900],
          [2, 4200, 4000], // INVERTED: endMs < startMs!
        ],
      };
      fs.writeFileSync(
        path.join(husaryDir, 'segments.json'),
        JSON.stringify(validSegments),
        'utf8'
      );

      assert.throws(
        () =>
          compileQariAudioSegments({
            outDir,
            rawAudioDir,
            qaris: [DEFAULT_QARI_CONFIGS[0]],
            surahNumbers: [1],
            silent: true,
          }),
        /Non-monotonic segment timestamp/
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('Quran Phase 1: 6,236-Ayah Audit CLI & Tamper Detection', () => {
  it('passes on clean 114-Surah packs + Qari segments and hard-fails on missing ayah, tampered SHA-256, false 22:77 Sajdah, or leaked https:// URL', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-quran-p1-audit-'));
    try {
      compileQuranCorePacks({ outDir: tempDir, silent: true });
      compileQariAudioSegments({
        outDir: tempDir,
        qaris: [DEFAULT_QARI_CONFIGS[0]],
        silent: true,
      });

      // 1. Clean compiled corpus MUST PASS
      const cleanAudit = auditQuranCoreR2(tempDir);
      assert.equal(
        cleanAudit.passed,
        true,
        `Expected clean audit to pass, errors:\n${cleanAudit.errors.join('\n')}`
      );
      assert.equal(cleanAudit.surahsVerified, EXPECTED_SURAH_COUNT);
      assert.equal(cleanAudit.ayahsVerified, EXPECTED_TOTAL_AYAHS);
      assert.equal(cleanAudit.hanafiSajdahsVerified, EXPECTED_HANAFI_SAJDAH_COUNT);

      // 2. Tamper SHA-256 in manifest.json -> MUST FAIL
      const manifestPath = path.join(tempDir, 'manifest.json');
      const originalManifestRaw = fs.readFileSync(manifestPath, 'utf8');
      const tamperedManifest = JSON.parse(originalManifestRaw) as QuranR2Manifest;
      tamperedManifest.core['001'].sha256 = '0'.repeat(64);
      fs.writeFileSync(manifestPath, JSON.stringify(tamperedManifest, null, 2), 'utf8');

      const shaFail = auditQuranCoreR2(tempDir);
      assert.equal(shaFail.passed, false);
      assert.ok(
        shaFail.errors.some((e) => e.includes('SHA-256 verification FAILED')),
        `Expected SHA-256 failure, got: ${shaFail.errors.join('; ')}`
      );
      // Restore manifest
      fs.writeFileSync(manifestPath, originalManifestRaw, 'utf8');

      // 3. Falsely mark 22:77 as Hanafi Sajdah -> MUST FAIL
      const original022 = fs.readFileSync(path.join(tempDir, 'core', '022.json.gz'));
      rewritePackAndUpdateManifest(tempDir, '022', (pack) => {
        const ayah77 = pack.ayahs.find((a) => a.verseKey === '22:77');
        if (!ayah77) throw new Error('Expected ayah 22:77 in Surah 022');
        ayah77.isHanafiSajdah = true;
      });
      const sajdahFail = auditQuranCoreR2(tempDir);
      assert.equal(sajdahFail.passed, false);
      assert.ok(
        sajdahFail.errors.some((e) => e.includes('22:77')),
        `Expected 22:77 Hanafi Sajdah failure, got: ${sajdahFail.errors.join('; ')}`
      );
      // Restore 022 & manifest
      fs.writeFileSync(path.join(tempDir, 'core', '022.json.gz'), original022);
      fs.writeFileSync(manifestPath, originalManifestRaw, 'utf8');

      // 4. Leak external https:// URL into a pack -> MUST FAIL
      const original112 = fs.readFileSync(path.join(tempDir, 'core', '112.json.gz'));
      rewritePackAndUpdateManifest(tempDir, '112', (pack) => {
        pack.ayahs[0].translationEn = `${pack.ayahs[0].translationEn} https://quran.com/112`;
      });
      const urlFail = auditQuranCoreR2(tempDir);
      assert.equal(urlFail.passed, false);
      assert.ok(
        urlFail.errors.some((e) => e.includes('Forbidden external HTTP/CDN URL')),
        `Expected external URL failure, got: ${urlFail.errors.join('; ')}`
      );
      // Restore 112 & manifest
      fs.writeFileSync(path.join(tempDir, 'core', '112.json.gz'), original112);
      fs.writeFileSync(manifestPath, originalManifestRaw, 'utf8');

      // 5. Drop an ayah from Surah 114 -> MUST FAIL
      rewritePackAndUpdateManifest(tempDir, '114', (pack) => {
        pack.ayahs.pop();
        pack.ayahCount = pack.ayahs.length;
      });
      const missingAyahFail = auditQuranCoreR2(tempDir);
      assert.equal(missingAyahFail.passed, false);
      assert.ok(
        missingAyahFail.errors.some((e) => e.includes('ayah count mismatch')),
        `Expected missing ayah failure, got: ${missingAyahFail.errors.join('; ')}`
      );
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
