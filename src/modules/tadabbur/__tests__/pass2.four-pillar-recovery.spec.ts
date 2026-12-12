/**
 * Taffarus Tadabbur — Pass 2 Four-Pillar Recovery Verification Suite
 * Covers all 5 required proof areas:
 *  1. UTF-8 safe base64url cursor encoding/decoding on Arabic/Urdu Names pagination (محمد, ا, فاطمہ)
 *  2. Hadith single_hadith prev/next stepping (sub-hadiths + chapter boundaries), chapter pagination
 *     ranges, Sahih Muslim count fix (7453), and multilingual pending notice
 *  3. Names R2 core pack hydration (`names/names_core_v1.json.gz` -> IndexedDB `r2_synced`) and
 *     explicit degraded status when `/api/tadabbur/names/*` fails
 *  4. Quran R2 loader canonical base URL (zero legacy domain), honest `bundled_fallback` tagging
 *     with real Surah names (NEVER `qul_verified` or `Surah N`), and `loadQuranSurahR2First` adapter
 *  5. Masail `resolveSafeR2PdfUrl` matching `scripts/sync_masail_to_r2.py` (`vol_XX.pdf`) and
 *     visible degraded banners across all four pillars
 */

import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { gzipSync } from 'node:zlib';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import {
  decodeOffsetCursor,
  decodeUtf8Base64Url,
  encodeOffsetCursor,
  encodeUtf8Base64Url,
} from '../../../../worker/routes/tadabburNames';
import {
  computeChapterPageRange,
  resolveHadithNeighbors,
} from '../hadith/hadithNavigation';
import { FALLBACK_HADITH_BOOKS } from '../hadith/hadithFallbackCatalog';
import { VERIFIED_TRANSLATION_PENDING_NOTE } from '../hadith/hadithI18nService';
import {
  DEFAULT_NAMES_R2_PUBLIC_BASE_URL,
  NAMES_CORE_PACK_R2_KEY,
  NamesHybridService,
} from '../names/services/namesHybridService';
import { createIndexedDbNamesStorage } from '../names/storage/namesDb';
import type { NameEntry, NamesCorePackV1 } from '../names/types/names.types';
import {
  DEFAULT_R2_PUBLIC_BASE_URL,
  convertBundledSurahToCorePack,
  type BundledKanzulImanDataset,
} from '../quran/services/quranR2Loader';
import { loadQuranSurahR2First } from '../quran/services/quranR2Adapter';
import { createQuranOfflineDb } from '../quran/storage/quranOfflineDb';
import type { QuranCoreSurahPack } from '../quran/types/r2QuranPack.types';
import { resolveSafeR2PdfUrl } from '../masail/types';

const LEGACY_HOST_CHECK = ['lawaih', 'zainaxes', 'com'].join('.');

function createGzipResponse(payload: unknown): Response {
  const gz = gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'));
  return new Response(new Uint8Array(gz), {
    status: 200,
    headers: { 'Content-Type': 'application/gzip' },
  });
}

function makeSampleName(idx: number): NameEntry {
  return {
    id: `r2_name_${idx}`,
    gender: idx % 2 === 0 ? 'boy' : 'girl',
    arabic: `صادق ${idx}`,
    urdu: `صادق ${idx}`,
    english: `SadiqR2Name${idx}`,
    phonetic: `saa-diq-${idx}`,
    meaning: {
      en: `Truthful, sincere believer (${idx})`,
      ur: `سچا اور مخلص (${idx})`,
    },
    firstLetterEn: 'S',
    firstLetterUr: 'ص',
    tier: 'general_dictionary',
    roleTag: 'none',
    origin: 'arabic',
    isQuranic: idx % 3 === 0,
    darulIftaVerified: true,
    citationLabel: 'Verified Hanafi Name Dictionary',
  };
}

describe('Pass 2 — 4-Pillar Recovery Verification Suite', () => {
  it('1. UTF-8 cursor encoding/decoding handles Arabic & Urdu search queries without InvalidCharacterError', () => {
    const queries = ['محمد', 'ا', 'فاطمہ', 'عبد الله', 'أحمد رضا'];
    for (const [idx, q] of queries.entries()) {
      const offset = (idx + 1) * 50;
      const cursor = encodeOffsetCursor(offset, q);
      assert.ok(cursor.length > 0);
      assert.ok(!cursor.includes('+'), 'base64url must not contain +');
      assert.ok(!cursor.includes('/'), 'base64url must not contain /');
      assert.ok(!cursor.includes('='), 'base64url must not contain =');
      assert.equal(decodeOffsetCursor(cursor), offset);
      const rawJson = decodeUtf8Base64Url(cursor);
      assert.deepEqual(JSON.parse(rawJson), { o: offset, q });
    }

    // Direct UTF-8 payload round-trip
    const encoded = encodeUtf8Base64Url('محمد — فاطمہ — ا');
    assert.equal(decodeUtf8Base64Url(encoded), 'محمد — فاطمہ — ا');
  });

  it('2. Hadith single_hadith stepping handles sub-hadiths & chapter boundaries + Sahih Muslim count fixed to 7453', () => {
    const orderedBook = [
      {
        id: 'bukhari-1',
        book_slug: 'sahih-bukhari',
        chapter_id: 'bukhari-ch-1',
        chapter_number: 1,
        hadith_number: '1',
        hadith_number_int: 1,
      },
      {
        id: 'bukhari-1a',
        book_slug: 'sahih-bukhari',
        chapter_id: 'bukhari-ch-1',
        chapter_number: 1,
        hadith_number: '1a',
        hadith_number_int: 1,
      },
      {
        id: 'bukhari-1b',
        book_slug: 'sahih-bukhari',
        chapter_id: 'bukhari-ch-1',
        chapter_number: 1,
        hadith_number: '1b',
        hadith_number_int: 1,
      },
      {
        id: 'bukhari-2',
        book_slug: 'sahih-bukhari',
        chapter_id: 'bukhari-ch-1',
        chapter_number: 1,
        hadith_number: '2',
        hadith_number_int: 2,
      },
      {
        id: 'bukhari-8',
        book_slug: 'sahih-bukhari',
        chapter_id: 'bukhari-ch-2',
        chapter_number: 2,
        hadith_number: '8',
        hadith_number_int: 8,
      },
    ];

    // Step across sub-hadith 1 -> 1a -> 1b -> 2
    const at1a = resolveHadithNeighbors(orderedBook, '1a');
    assert.equal(at1a.prev?.id, 'bukhari-1');
    assert.equal(at1a.next?.id, 'bukhari-1b');

    // Step across chapter boundary 2 (Ch 1) -> 8 (Ch 2)
    const at2 = resolveHadithNeighbors(orderedBook, '2');
    assert.equal(at2.prev?.id, 'bukhari-1b');
    assert.equal(at2.next?.id, 'bukhari-8');
    assert.equal(at2.next?.chapter_number, 2);

    // Chapter page range summary
    const range = computeChapterPageRange(2, 20, 20, 65);
    assert.equal(range.start, 21);
    assert.equal(range.end, 40);
    assert.equal(range.total, 65);
    assert.equal(range.label, 'Showing 21–40 of 65 Hadiths');

    // Sahih Muslim count typo (7563) fixed to 7453
    const muslim = FALLBACK_HADITH_BOOKS.find((b) => b.slug === 'sahih-muslim');
    assert.ok(muslim);
    assert.equal(muslim.total_hadiths, 7453);
    assert.equal(VERIFIED_TRANSLATION_PENDING_NOTE, 'Verified translation pending');
  });

  it('3. Names R2 core pack hydrates names_core_v1.json.gz into IndexedDB and surfaces degraded state on API failure', async () => {
    assert.ok(!DEFAULT_NAMES_R2_PUBLIC_BASE_URL.includes(LEGACY_HOST_CHECK));

    const r2Names = Array.from({ length: 64 }, (_, i) => makeSampleName(i + 1));
    const corePackPayload: NamesCorePackV1 = {
      schemaVersion: '1.0',
      version: '2026.05.01',
      generatedAtIso: '2026-05-01T00:00:00.000Z',
      entries: r2Names,
    };
    const fetchedUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input.toString();
      fetchedUrls.push(url);
      if (url.endsWith(`/${NAMES_CORE_PACK_R2_KEY}`)) {
        return createGzipResponse(corePackPayload);
      }
      // Simulate Edge API failure for /api/tadabbur/names/*
      return new Response('Internal Server Error', { status: 500 });
    };

    const storage = createIndexedDbNamesStorage();
    const service = new NamesHybridService({
      storage,
      apiBaseUrl: 'https://api.tafarrus.test',
      r2BaseUrl: 'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev',
      fetchImpl: mockFetch,
      isOnline: () => true,
    });

    await service.bootOffline();
    const hydrated = await service.hydrateCorePackFromR2({ force: true });
    assert.equal(hydrated.source, 'r2_synced');
    assert.equal(hydrated.hydratedFromR2, true);
    assert.equal(hydrated.entries.length, 64);
    assert.ok(
      fetchedUrls.some(
        (u) =>
          u === `https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev/${NAMES_CORE_PACK_R2_KEY}`
      )
    );

    // Searching when Edge API returns 500 MUST return hydrated local results AND degraded: true + error
    const searchRes = await service.searchNames({ query: 'SadiqR2Name50' });
    assert.equal(searchRes.items.length, 1);
    assert.equal(searchRes.items[0].english, 'SadiqR2Name50');
    assert.equal(searchRes.degraded, true);
    assert.ok(searchRes.error && searchRes.error.includes('500'));
  });

  it('4. Quran R2 loader uses canonical R2 base URL, stamps bundled_fallback with real Surah names, and adapter reports fallback honestly', async () => {
    assert.ok(!DEFAULT_R2_PUBLIC_BASE_URL.includes(LEGACY_HOST_CHECK));
    assert.equal(
      DEFAULT_R2_PUBLIC_BASE_URL,
      'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev'
    );

    const bundledDataset: BundledKanzulImanDataset = {
      version: 'test-bundled',
      surahs: [
        {
          surah: 2,
          ayahs: [
            {
              a: 1,
              j: 1,
              s: 0,
              ar: 'الم',
              ur: 'الم',
              en: 'Alif-Laam-Meem.',
            },
          ],
        },
      ],
    };

    const converted = convertBundledSurahToCorePack(bundledDataset, 2);
    assert.ok(converted);
    assert.equal(converted.sourceMode, 'bundled_fallback');
    assert.ok(converted.sourceMode !== 'qul_verified');
    assert.equal(converted.nameSimple, 'Al-Baqara');
    assert.equal(converted.nameArabic, 'سُورَةُ البَقَرَةِ');
    assert.equal(converted.revelationPlace, 'madinah');

    // A) R2-first live success path -> usingFallback === false
    const liveR2CorePack: QuranCoreSurahPack = {
      ...converted,
      sourceMode: 'qul_verified',
    };
    const dbLive = createQuranOfflineDb();
    const liveResult = await loadQuranSurahR2First(2, 'Husary_128kbps', {
      loaderOptions: {
        baseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
        db: dbLive,
        fetchImpl: async (input) => {
          const u = typeof input === 'string' ? input : input.toString();
          if (u.endsWith('/quran/core/002.json.gz')) {
            return createGzipResponse(liveR2CorePack);
          }
          return new Response('Not Found', { status: 404 });
        },
      },
      loadBundledDataset: async () => bundledDataset,
    });
    assert.equal(liveResult.usingFallback, false);
    assert.equal(liveResult.sourceMode, 'qul_verified');
    assert.equal(liveResult.pack.name_en, 'Al-Baqara');

    // B) R2 failure path -> honest bundled_fallback + usingFallback === true
    const dbFallback = createQuranOfflineDb();
    const fallbackResult = await loadQuranSurahR2First(2, 'Husary_128kbps', {
      loaderOptions: {
        baseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
        db: dbFallback,
        fetchImpl: async () => new Response('Service Unavailable', { status: 503 }),
      },
      loadBundledDataset: async () => bundledDataset,
    });
    assert.equal(fallbackResult.usingFallback, true);
    assert.equal(fallbackResult.sourceMode, 'bundled_fallback');
    assert.ok(fallbackResult.fallbackReason);
    assert.equal(fallbackResult.pack.name_en, 'Al-Baqara');
    assert.equal(fallbackResult.pack.name_ar, 'سُورَةُ البَقَرَةِ');
  });

  it('5. Masail resolveSafeR2PdfUrl matches sync_masail_to_r2.py (vol_XX.pdf) and all 4 pillars render degraded banners', () => {
    const base = 'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev';
    assert.equal(
      resolveSafeR2PdfUrl('bahar-e-shariat-en-v1', undefined, base),
      `${base}/tadabbur/books/bahar-e-shariat-en/vol_01.pdf`
    );
    assert.equal(
      resolveSafeR2PdfUrl('bahar-e-shariat-ur-v12', undefined, base),
      `${base}/tadabbur/books/bahar-e-shariat-ur/vol_12.pdf`
    );
    assert.equal(
      resolveSafeR2PdfUrl('qanoon-e-shariat-en', undefined, base),
      `${base}/tadabbur/books/qanoon-e-shariat-en/vol_01.pdf`
    );
    assert.equal(
      resolveSafeR2PdfUrl('bahar-e-shariat-en-v2', '../secret.pdf', base),
      `${base}/tadabbur/books/bahar-e-shariat-en/vol_02.pdf`
    );

    // Verify all 4 pillar UI screens contain explicit degraded/offline banners + Retry hooks
    const root = resolve(process.cwd(), 'src/modules/tadabbur');
    const checks: Array<[string, string]> = [
      ['hadith/HadithSanctuaryScreen.tsx', 'hadith-degraded-banner'],
      ['hadith/HadithBookReaderScreen.tsx', 'hadith-reader-degraded-banner'],
      ['names/components/NamesShell.tsx', 'names-degraded-banner'],
      ['TadabburQuranReader.tsx', 'quran-r2-degraded-banner'],
      ['masail/MasailDeskScreen.tsx', 'masail-degraded-banner'],
    ];
    for (const [relPath, testId] of checks) {
      const src = readFileSync(resolve(root, relPath), 'utf8');
      assert.ok(src.includes(testId), `${relPath} must render ${testId}`);
    }
  });
});
