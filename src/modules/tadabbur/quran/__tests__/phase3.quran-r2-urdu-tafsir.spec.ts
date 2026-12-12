/**
 * Taffarus Tadabbur — Quran Pillar Phase 3
 * Urdu Ahl-us-Sunnah Tafsir (Khazain-ul-Irfan, Noor-ul-Irfan, Sirat-ul-Jinan)
 * OCR Quality Gate, Ayah-Bounds, PDF Fallback & Audit Gate Test Suite
 * (`src/modules/tadabbur/quran/__tests__/phase3.quran-r2-urdu-tafsir.spec.ts`)
 */

import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';
import { gunzipSync, gzipSync } from 'node:zlib';
import { auditUrduTafsirsR2 } from '../../../../../scripts/quran/auditUrduTafsirsR2';
import {
  compileUrduSunniTafsirPacks,
  deriveSiratUlJinanVolume,
  resolveUrduPdfR2Key,
} from '../../../../../scripts/quran/compileUrduSunniTafsirPacks';
import {
  assertUrduSunniTafsirAllowed,
  VERIFIED_URDU_SUNNI_TAFSIRS,
} from '../../../../../scripts/quran/constants/sunniTafsirRegistry';
import {
  extractUrduFootnoteNumbers,
  normalizeIndicDigitsToAscii,
  normalizeUrduDisplayText,
  parseAndValidateVerseKey,
  scoreUrduTafsirText,
  URDU_OCR_MIN_PASS_SCORE,
} from '../../../../../scripts/quran/utils/urduOcrQualityGate';
import type {
  QuranR2Manifest,
  QuranTafsirSurahPack,
  UrduTafsirReviewQueue,
} from '../types/r2QuranPack.types';

function mutateUrduPackAndResign(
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

describe('Quran Phase 3: Urdu OCR Quality Gate & Display Normalizer', () => {
  it('passes clean Urdu Khazain-ul-Irfan text (>= 0.90) and hard-fails replacement chars, consecutive Latin OCR noise, or < 0.75 Urdu script ratio', () => {
    // 1. Authentic clean Urdu Nastaleeq commentary with footnote index & punctuation
    const cleanKhazain =
      'ف1: اللہ کے نام سے شروع جو بہت مہربان رحمت والا ہے۔ سورہ فاتحہ مکیہ ہے اور اس میں سات آیتیں، ایک رکوع اور تلاوت کی برکت کا بیان ہے۔';
    const cleanResult = scoreUrduTafsirText(cleanKhazain);
    assert.equal(cleanResult.passed, true);
    assert.ok(
      cleanResult.score >= URDU_OCR_MIN_PASS_SCORE,
      `Expected score >= 0.90, got ${cleanResult.score}`
    );
    assert.deepEqual(cleanResult.reasons, []);
    assert.deepEqual(extractUrduFootnoteNumbers(cleanKhazain), ['ف1']);

    // 2. Replacement character (\uFFFD) -> MUST hard-fail
    const withReplacement =
      'تفسیر خزائن العرفان کی یہ سطر \uFFFD خراب ہو چکی ہے اور پڑھی نہیں جا سکتی۔';
    const replResult = scoreUrduTafsirText(withReplacement);
    assert.equal(replResult.passed, false);
    assert.ok(replResult.score < URDU_OCR_MIN_PASS_SCORE);
    assert.ok(replResult.reasons.includes('contains_replacement_char'));

    // 3. >= 3 consecutive Latin/garbage OCR noise tokens -> MUST hard-fail
    const withLatinNoise =
      'اس آیت کریمہ میں xkj qwe rtz asd ہدایت اور تقویٰ کا بیان فرمایا گیا ہے۔';
    const noiseResult = scoreUrduTafsirText(withLatinNoise);
    assert.equal(noiseResult.passed, false);
    assert.ok(noiseResult.reasons.includes('consecutive_latin_or_ocr_noise'));

    // 4. Urdu/Arabic Unicode script ratio < 0.75 -> MUST hard-fail
    const lowRatio = 'This OCR block is mostly garbled English text with صرف چند الفاظ';
    const ratioResult = scoreUrduTafsirText(lowRatio);
    assert.equal(ratioResult.passed, false);
    assert.ok(ratioResult.reasons.includes('low_urdu_script_ratio'));

    // 5. Too short (< 10 visible chars) -> MUST hard-fail
    const tooShort = scoreUrduTafsirText('ف1: مختصر');
    assert.equal(tooShort.passed, false);
    assert.ok(tooShort.reasons.includes('text_too_short'));

    // 6. Display normalizer strips invisible bidi/control garbage & unsafe HTML while preserving Nastaleeq punctuation
    const dirtyDisplay =
      '\uFEFF<script>alert(1)</script><p style="color:black">\u200Bف2: یہ   حاشیہ  \u200F  نور العرفان  ہے  ۔ ﴿ ۱ ﴾</p>';
    const normalized = normalizeUrduDisplayText(dirtyDisplay);
    assert.equal(normalized.includes('\uFEFF'), false);
    assert.equal(normalized.includes('\u200B'), false);
    assert.equal(normalized.includes('<script'), false);
    assert.equal(normalized.includes('style='), false);
    assert.ok(normalized.includes('۔'));
    assert.ok(normalized.includes('﴿۱﴾'));
  });
});

describe('Quran Phase 3: Zero Garbled Text Leakage (Structured JSON + Archive Pages + PDF Fallback)', () => {
  it('compiles clean ayahs as verbatim_text, routes corrupted OCR ayahs to pdf_page_fallback with empty textHtml, and logs them to urdu_tafsir_review_queue.json', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-quran-p3-compile-'));
    try {
      const rawDir = path.join(tempDir, 'raw-tafsir');
      const outDir = path.join(tempDir, 'r2');

      // Verify locked 3 Urdu Sunni editions + denylist enforcement
      assert.equal(VERIFIED_URDU_SUNNI_TAFSIRS.length, 3);
      assert.equal(assertUrduSunniTafsirAllowed('ur-khazain-ul-irfan').pdfR2Key, 'quran/pdfs/khazain-ul-irfan.pdf');
      assert.equal(assertUrduSunniTafsirAllowed('ur-noor-ul-irfan').pdfR2Key, 'quran/pdfs/noor-ul-irfan.pdf');
      assert.equal(
        resolveUrduPdfR2Key(assertUrduSunniTafsirAllowed('ur-sirat-ul-jinan'), 2),
        'quran/pdfs/sirat-ul-jinan-vol-1.pdf'
      );
      assert.equal(deriveSiratUlJinanVolume(114), 10);
      assert.throws(() => assertUrduSunniTafsirAllowed('ur-tafsir-bayan-ul-quran'), /Denylist Violation/);

      // 1. Clean Structured JSON for Khazain-ul-Irfan (mix of clean Urdu + corrupted \uFFFD + multi-ayah footnote + out-of-bounds key)
      const khazainDir = path.join(rawDir, 'ur-khazain-ul-irfan');
      fs.mkdirSync(khazainDir, { recursive: true });
      fs.writeFileSync(
        path.join(khazainDir, 'structured.json'),
        JSON.stringify({
          '۱:۱': {
            text: 'ف1: اللہ کے نام سے شروع جو نہایت مہربان رحم والا ہے۔ یہ تبرک اور استعانت کے لیے ہے۔',
            pageIndex: 3,
            pageLabel: 'ص 3',
          },
          '۱:۲': {
            text: 'ف2: سب خوبیاں اللہ کو جو مالک سارے جہان والوں کا ہے اور تمام عالمین کی پرورش فرمانے والا ہے۔',
            ayahKeys: ['۱:۲', '۱:۳'],
            pageIndex: 4,
            pageLabel: 'ص 4',
          },
          '1:4': {
            text: 'خراب او سی آر \uFFFD متن broken ocr noise tokens qwe rty',
            pageIndex: 5,
            pageLabel: 'ص 5',
          },
          // Out-of-bounds Surah 1 keys MUST be rejected cleanly
          '1:9': {
            text: 'یہ غلط آیت نمبر ہے جو قبول نہیں ہونا چاہیے۔',
            pageIndex: 6,
          },
        }),
        'utf8'
      );

      // 2. Archive HOCR / Page-Indexed JSON + _page_numbers.json for Noor-ul-Irfan
      const noorDir = path.join(rawDir, 'ur-noor-ul-irfan');
      fs.mkdirSync(noorDir, { recursive: true });
      fs.writeFileSync(
        path.join(noorDir, '_page_numbers.json'),
        JSON.stringify({ '12': 'ص 12', '13': 'ص 13' }),
        'utf8'
      );
      fs.writeFileSync(
        path.join(noorDir, 'archive_pages.json'),
        JSON.stringify({
          pages: [
            {
              pageIndex: 12,
              entries: [
                {
                  verseKey: '۱:۱',
                  text: 'ف1: نور العرفان میں بسم اللہ کی عظمت اور تلاوت کی برکت کا مفصل بیان فرمایا گیا ہے۔',
                },
              ],
            },
            {
              pageIndex: 13,
              entries: [
                {
                  verseKey: '1:2',
                  text: 'garbled ascii noise abc def ghi jkl 1234',
                },
              ],
            },
          ],
        }),
        'utf8'
      );

      // 3. Plug-and-play Sirat-ul-Jinan structured input (auto-detected by compiler!)
      const siratDir = path.join(rawDir, 'ur-sirat-ul-jinan');
      fs.mkdirSync(siratDir, { recursive: true });
      fs.writeFileSync(
        path.join(siratDir, 'structured.json'),
        JSON.stringify({
          '1:1': {
            text: 'تفسیر صراط الجنان میں سورہ فاتحہ کے فضائل اور بسم اللہ کے احکام تفصیل سے بیان کیے گئے ہیں۔',
            pageIndex: 42,
            volume: 1,
          },
        }),
        'utf8'
      );

      const result = compileUrduSunniTafsirPacks({
        rawTafsirDir: rawDir,
        outDir,
        surahNumbers: [1],
        allowFixtureFallback: false,
        silent: true,
      });

      assert.equal(result.compiledEditions['ur-khazain-ul-irfan'].sourceMode, 'qul_verified');
      assert.equal(result.compiledEditions['ur-noor-ul-irfan'].sourceMode, 'qul_verified');
      assert.equal(result.compiledEditions['ur-sirat-ul-jinan'].sourceMode, 'qul_verified');
      assert.ok(result.rejectedOutOfBoundsKeys.includes('1:9'));

      // Inspect Khazain-ul-Irfan Surah 1 pack
      const khazainPack = JSON.parse(
        gunzipSync(
          fs.readFileSync(path.join(outDir, 'tafsir', 'ur-khazain-ul-irfan', '001.json.gz'))
        ).toString('utf8')
      ) as QuranTafsirSurahPack;

      assert.equal(khazainPack.entries['1:1'].renderMode, 'verbatim_text');
      assert.ok(khazainPack.entries['1:1'].textHtml.includes('اللہ کے نام سے'));
      assert.deepEqual(khazainPack.entries['1:1'].footnoteNumbers, ['ف1']);
      assert.equal(khazainPack.entries['1:2'].renderMode, 'verbatim_text');
      assert.equal(khazainPack.pointers['1:3'], '1:2');
      assert.deepEqual(khazainPack.entries['1:2'].ayahKeys, ['1:2', '1:3']);

      // Corrupted 1:4 MUST be routed to pdf_page_fallback with EMPTY textHtml
      assert.equal(khazainPack.entries['1:4'].renderMode, 'pdf_page_fallback');
      assert.equal(khazainPack.entries['1:4'].textHtml, '');
      assert.deepEqual(khazainPack.entries['1:4'].pdfRef, {
        pdfR2Key: 'quran/pdfs/khazain-ul-irfan.pdf',
        pageIndex: 5,
        pageLabel: 'ص 5',
      });
      // Rejected 1:9 MUST NOT exist anywhere in pack
      assert.equal(khazainPack.entries['1:9'], undefined);

      // Inspect Noor-ul-Irfan Surah 1 pack (Archive Pages + _page_numbers.json)
      const noorPack = JSON.parse(
        gunzipSync(
          fs.readFileSync(path.join(outDir, 'tafsir', 'ur-noor-ul-irfan', '001.json.gz'))
        ).toString('utf8')
      ) as QuranTafsirSurahPack;
      assert.equal(noorPack.entries['1:1'].renderMode, 'verbatim_text');
      assert.equal(noorPack.entries['1:1'].pdfRef?.pageLabel, 'ص 12');
      assert.equal(noorPack.entries['1:2'].renderMode, 'pdf_page_fallback');
      assert.equal(noorPack.entries['1:2'].textHtml, '');
      assert.equal(noorPack.entries['1:2'].pdfRef?.pdfR2Key, 'quran/pdfs/noor-ul-irfan.pdf');
      assert.equal(noorPack.entries['1:2'].pdfRef?.pageIndex, 13);
      assert.equal(noorPack.entries['1:2'].pdfRef?.pageLabel, 'ص 13');

      // Inspect Review Queue (`urdu_tafsir_review_queue.json`)
      const reviewQueue = JSON.parse(
        fs.readFileSync(path.join(outDir, 'urdu_tafsir_review_queue.json'), 'utf8')
      ) as UrduTafsirReviewQueue;
      assert.equal(reviewQueue.totalQueued, 2);
      assert.ok(
        reviewQueue.items.some(
          (i) => i.editionSlug === 'ur-khazain-ul-irfan' && i.verseKey === '1:4'
        )
      );
      assert.ok(
        reviewQueue.items.some(
          (i) => i.editionSlug === 'ur-noor-ul-irfan' && i.verseKey === '1:2'
        )
      );

      // Manifest counts MUST match verbatim + pdf fallback stats cleanly
      const manifest = JSON.parse(
        fs.readFileSync(path.join(outDir, 'manifest.json'), 'utf8')
      ) as QuranR2Manifest;
      assert.equal(manifest.tafsirs?.['ur-khazain-ul-irfan'].verbatimCount, 3);
      assert.equal(manifest.tafsirs?.['ur-khazain-ul-irfan'].pdfFallbackCount, 1);

      // Phase 3 Audit Gate MUST PASS on this mixed verbatim + pdf_page_fallback corpus
      const audit = auditUrduTafsirsR2({ outDir, requireAll114Surahs: false });
      assert.equal(audit.passed, true, `Audit errors: ${audit.errors.join('; ')}`);
      assert.equal(audit.editionsVerified, 3);
      assert.equal(audit.totalPdfFallbackAyahs, 2);
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});

describe('Quran Phase 3: Ayah Bounds & Urdu/Eastern-Arabic Numeral Parsing', () => {
  it('normalizes Urdu & Eastern-Arabic numerals accurately and rejects out-of-bounds Surah/Ayah keys', () => {
    assert.equal(normalizeIndicDigitsToAscii('۰۱۲۳۴۵۶۷۸۹'), '0123456789');
    assert.equal(normalizeIndicDigitsToAscii('٠١٢٣٤٥٦٧٨٩'), '0123456789');

    // Valid Urdu & Eastern-Arabic numeral verse keys
    assert.deepEqual(parseAndValidateVerseKey('۱:۲'), {
      verseKey: '1:2',
      surah: 1,
      ayah: 2,
    });
    assert.deepEqual(parseAndValidateVerseKey('۲:۲۵۵'), {
      verseKey: '2:255',
      surah: 2,
      ayah: 255,
    });
    assert.deepEqual(parseAndValidateVerseKey('١١٤ : ٦'), {
      verseKey: '114:6',
      surah: 114,
      ayah: 6,
    });

    // Out-of-bounds keys MUST be rejected strictly
    assert.equal(parseAndValidateVerseKey('1:8'), null);
    assert.equal(parseAndValidateVerseKey('1:9'), null);
    assert.equal(parseAndValidateVerseKey('۱:۹'), null);
    assert.equal(parseAndValidateVerseKey('114:7'), null);
    assert.equal(parseAndValidateVerseKey('114:8'), null);
    assert.equal(parseAndValidateVerseKey('0:1'), null);
    assert.equal(parseAndValidateVerseKey('115:1'), null);
    assert.equal(parseAndValidateVerseKey('2:287'), null);
  });
});

describe('Quran Phase 3: Audit Gate Tamper Enforcement', () => {
  it('passes clean 114-Surah Urdu packs and hard-fails on garbled \\uFFFD injection, invalid pdf_page_fallback key, or tampered SHA-256', () => {
    const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-quran-p3-audit-'));
    try {
      compileUrduSunniTafsirPacks({
        outDir: tempDir,
        silent: true,
      });

      // 1. Clean 114-Surah fixture corpus (Khazain-ul-Irfan + Noor-ul-Irfan) MUST PASS
      const cleanAudit = auditUrduTafsirsR2({ outDir: tempDir });
      assert.equal(
        cleanAudit.passed,
        true,
        `Expected clean Urdu audit to pass:\n${cleanAudit.errors.join('\n')}`
      );
      assert.equal(cleanAudit.editionsVerified, 2);
      assert.equal(cleanAudit.packsVerified, 228);

      const manifestPath = path.join(tempDir, 'manifest.json');
      const originalManifestRaw = fs.readFileSync(manifestPath, 'utf8');
      const origKhazain001 = fs.readFileSync(
        path.join(tempDir, 'tafsir', 'ur-khazain-ul-irfan', '001.json.gz')
      );

      // 2. Inject garbled \uFFFD string into a verbatim_text pack -> MUST HARD-FAIL
      mutateUrduPackAndResign(tempDir, 'ur-khazain-ul-irfan', '001', (pack) => {
        pack.entries['1:1'].renderMode = 'verbatim_text';
        pack.entries['1:1'].textHtml =
          '<p>تفسیر خزائن العرفان میں \uFFFD خراب متن داخل کر دیا گیا ہے۔</p>';
      });
      const garbledFail = auditUrduTafsirsR2({ outDir: tempDir });
      assert.equal(garbledFail.passed, false);
      assert.ok(
        garbledFail.errors.some((e) => e.includes('Urdu OCR Quality Gate FAILED'))
      );

      // Restore clean pack + manifest
      fs.writeFileSync(
        path.join(tempDir, 'tafsir', 'ur-khazain-ul-irfan', '001.json.gz'),
        origKhazain001
      );
      fs.writeFileSync(manifestPath, originalManifestRaw, 'utf8');

      // 3. Inject pdf_page_fallback with invalid pdfR2Key (missing quran/pdfs/) -> MUST HARD-FAIL
      mutateUrduPackAndResign(tempDir, 'ur-khazain-ul-irfan', '001', (pack) => {
        pack.entries['1:1'].renderMode = 'pdf_page_fallback';
        pack.entries['1:1'].textHtml = '';
        pack.entries['1:1'].pdfRef = {
          pdfR2Key: 'https://cdn.example.com/bad.pdf',
          pageIndex: 1,
        };
      });
      const badPdfFail = auditUrduTafsirsR2({ outDir: tempDir });
      assert.equal(badPdfFail.passed, false);
      assert.ok(
        badPdfFail.errors.some(
          (e) =>
            e.includes('Invalid pdfR2Key') ||
            e.includes('Forbidden external HTTP/CDN URL')
        )
      );

      // Restore and test relative non-quran/pdfs/ key + invalid pageIndex 0
      fs.writeFileSync(
        path.join(tempDir, 'tafsir', 'ur-khazain-ul-irfan', '001.json.gz'),
        origKhazain001
      );
      fs.writeFileSync(manifestPath, originalManifestRaw, 'utf8');

      mutateUrduPackAndResign(tempDir, 'ur-khazain-ul-irfan', '001', (pack) => {
        pack.entries['1:1'].renderMode = 'pdf_page_fallback';
        pack.entries['1:1'].textHtml = '';
        pack.entries['1:1'].pdfRef = {
          pdfR2Key: 'other-folder/khazain.pdf',
          pageIndex: 0,
        };
      });
      const badRelPdfFail = auditUrduTafsirsR2({ outDir: tempDir });
      assert.equal(badRelPdfFail.passed, false);
      assert.ok(badRelPdfFail.errors.some((e) => e.includes('Invalid pdfR2Key')));
      assert.ok(badRelPdfFail.errors.some((e) => e.includes('Invalid pdfRef.pageIndex')));

      // Restore and test tampered SHA-256 -> MUST HARD-FAIL
      fs.writeFileSync(
        path.join(tempDir, 'tafsir', 'ur-khazain-ul-irfan', '001.json.gz'),
        origKhazain001
      );
      const tamperedManifest = JSON.parse(originalManifestRaw) as QuranR2Manifest;
      tamperedManifest.tafsirs!['ur-khazain-ul-irfan'].surahs['001'].sha256 = '0'.repeat(64);
      fs.writeFileSync(manifestPath, JSON.stringify(tamperedManifest, null, 2), 'utf8');
      const shaFail = auditUrduTafsirsR2({ outDir: tempDir });
      assert.equal(shaFail.passed, false);
      assert.ok(shaFail.errors.some((e) => e.includes('SHA-256 verification FAILED')));
    } finally {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
  });
});
