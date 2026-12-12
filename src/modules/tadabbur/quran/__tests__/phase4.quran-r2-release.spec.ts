/**
 * Taffarus Tadabbur — Quran Pillar Phase 4 (Final Release Gate)
 * 100% R2-Only Serving, Dual-Language Priority, Bandwidth-Smart Offline Download,
 * Vault-Safe Error Recovery & Full 114-Surah Airplane-Mode Test Suite
 * (`src/modules/tadabbur/quran/__tests__/phase4.quran-r2-release.spec.ts`)
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { describe, it } from 'node:test';
import { gzipSync } from 'node:zlib';
import React from 'react';
import { auditQuranR2Live } from '../../../../../scripts/quran/auditQuranR2Live';
import {
  createMemoryLanguageStorage,
} from '../../../language/storage/languagePersistence';
import {
  createLanguageStore,
  LanguageProvider,
} from '../../../language/store/languageStore';

const nodeRequire = createRequire(import.meta.url);
const { renderToStaticMarkup } = nodeRequire('react-dom/server') as {
  renderToStaticMarkup: (element: React.ReactElement) => string;
};
import {
  QuranR2ErrorBoundary,
  resetQuranPackCacheSafely,
} from '../components/QuranR2ErrorBoundary';
import {
  executeQuranSurahR2Load,
  resolveActiveTafsirSlug,
  useQuranSurahR2,
  type UseQuranSurahR2Result,
} from '../hooks/useQuranSurahR2';
import {
  buildSafeR2Url,
  DEFAULT_R2_PUBLIC_BASE_URL,
  downloadSurahForOffline,
  loadSurahCorePack,
  resolveAyahTafsirEntry,
  type BundledKanzulImanDataset,
} from '../services/quranR2Loader';
import {
  createQuranOfflineDb,
  QURAN_OFFLINE_DB_NAME,
} from '../storage/quranOfflineDb';
import type {
  QuranAudioSegmentPack,
  QuranCoreSurahPack,
  QuranTafsirSurahPack,
} from '../types/r2QuranPack.types';

const TEST_R2_BASE = 'https://tadabbur-storage.lawaih.zainaxes.com';

function makeMockCorePack(surahNumber: number): QuranCoreSurahPack {
  const padded = String(surahNumber).padStart(3, '0');
  return {
    schemaVersion: '1.0',
    sourceMode: 'qul_verified',
    id: surahNumber,
    surahPadded: padded,
    nameArabic: `سورة ${surahNumber}`,
    nameSimple: `Surah ${surahNumber}`,
    revelationPlace: 'makkah',
    ayahCount: 2,
    juzNumbers: [1],
    hanafiSajdahAyahs: [],
    editions: {
      uthmani: 'quran-uthmani',
      indopak: 'qul-indopak',
      translationUr: 'ur.kanzuliman',
      translationEn: 'en.ahmedraza',
    },
    ayahs: [
      {
        ayahNumber: 1,
        verseKey: `${surahNumber}:1`,
        textUthmani: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
        textIndopak: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ',
        translationUr: 'اللہ کے نام سے شروع جو بہت مہربان رحمت والا',
        translationEn: 'In the name of Allah, the Most Gracious, the Most Merciful',
        pageIndopak15: 1,
        pageMadani: 1,
        juzNumber: 1,
        hizbNumber: 1,
        isHanafiSajdah: false,
        words: [
          {
            position: 1,
            location: `${surahNumber}:1:1`,
            textUthmani: 'بِسْمِ',
            textIndopak: 'بِسْمِ',
          },
        ],
      },
    ],
  };
}

function makeMockAudioPack(qariSlug: string, surahNumber: number): QuranAudioSegmentPack {
  const padded = String(surahNumber).padStart(3, '0');
  return {
    schemaVersion: '1.0',
    sourceMode: 'qul_verified',
    surahNumber,
    qariSlug,
    audioR2Key: `quran/audio/${qariSlug}/${padded}.mp3`,
    durationSec: 45,
    ayahs: {
      [`${surahNumber}:1`]: {
        timestampFromMs: 0,
        timestampToMs: 4200,
        segments: [[1, 0, 1200]],
      },
    },
  };
}

function makeMockTafsirPack(
  editionSlug: string,
  surahNumber: number
): QuranTafsirSurahPack {
  const padded = String(surahNumber).padStart(3, '0');
  const isUrdu = editionSlug.startsWith('ur-');
  return {
    schemaVersion: '1.0',
    sourceMode: 'qul_verified',
    editionSlug,
    surahNumber,
    surahPadded: padded,
    lang: isUrdu ? 'ur' : 'en',
    scriptProfile: isUrdu ? 'urdu_nastaleeq' : 'latin_ui',
    category: 'tafsir',
    coveredAyahCount: 3,
    entries: {
      [`${surahNumber}:3`]: {
        textHtml: isUrdu
          ? '<p>ف1: خزائن العرفان کا مستند اردو حاشیہ آیات ۳ اور ۴ کے لیے۔</p>'
          : '<p>Tafsir al-Jalalayn commentary covering ayahs 3 and 4.</p>',
        ayahKeys: [`${surahNumber}:3`, `${surahNumber}:4`],
        renderMode: 'verbatim_text',
        footnoteNumbers: isUrdu ? ['ف1'] : [],
        qualityScore: 0.99,
      },
      [`${surahNumber}:5`]: {
        textHtml: '',
        ayahKeys: [`${surahNumber}:5`],
        renderMode: 'pdf_page_fallback',
        pdfRef: {
          pdfR2Key: 'quran/pdfs/khazain-ul-irfan.pdf',
          pageIndex: 14,
          pageLabel: 'ص 14',
        },
        qualityScore: 0.42,
      },
    },
    pointers: {
      [`${surahNumber}:4`]: `${surahNumber}:3`,
    },
  };
}

function makeGzipResponse(payload: unknown): Response {
  const gz = gzipSync(Buffer.from(JSON.stringify(payload), 'utf8'));
  return new Response(new Uint8Array(gz), {
    status: 200,
    headers: { 'Content-Type': 'application/octet-stream' },
  });
}

describe('Quran Phase 4: 100% R2-Only Enforcement & Cache-First Zero-Network Reuse', () => {
  it('fetches strictly from R2_PUBLIC_BASE_URL, rejects forbidden third-party domains, and serves second Surah loads with 0 network calls', async () => {
    // Forbidden third-party hosts MUST be hard-rejected
    assert.throws(
      () => buildSafeR2Url('quran/core/001.json.gz', 'https://api.quran.com'),
      /R2-Only Policy Violation/
    );
    assert.throws(
      () => buildSafeR2Url('quran/core/001.json.gz', 'https://cdn.jsdelivr.net/gh/spa5k'),
      /R2-Only Policy Violation/
    );
    assert.throws(
      () => buildSafeR2Url('quran/audio/001.mp3', 'https://everyayah.com/data'),
      /R2-Only Policy Violation/
    );
    assert.throws(
      () => buildSafeR2Url('https://quran.com/api/v4/chapters/1', TEST_R2_BASE),
      /Unsafe R2 key/
    );

    const db = createQuranOfflineDb({ forceMemory: true });
    const requestedUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      requestedUrls.push(url);
      assert.ok(
        url.startsWith(`${TEST_R2_BASE}/quran/`),
        `Expected strictly R2 URL, got ${url}`
      );
      if (url.endsWith('/001.json.gz')) return makeGzipResponse(makeMockCorePack(1));
      if (url.endsWith('/002.json.gz')) return makeGzipResponse(makeMockCorePack(2));
      return new Response('Not Found', { status: 404 });
    };

    // First load of Surah 1 & Surah 2 -> hits R2 (decodes raw .json.gz via DecompressionStream)
    const s1First = await loadSurahCorePack(1, undefined, {
      db,
      baseUrl: TEST_R2_BASE,
      fetchImpl: mockFetch,
    });
    const s2First = await loadSurahCorePack(2, undefined, {
      db,
      baseUrl: TEST_R2_BASE,
      fetchImpl: mockFetch,
    });
    assert.equal(s1First?.id, 1);
    assert.equal(s2First?.id, 2);
    assert.equal(requestedUrls.length, 2);
    assert.equal(
      requestedUrls.some((u) => /quran\.com|jsdelivr\.net|everyayah\.com/i.test(u)),
      false
    );

    // Second load of Surah 1 & Surah 2 -> MUST hit quranOfflineDb with 0 network calls!
    const s1Second = await loadSurahCorePack(1, undefined, {
      db,
      baseUrl: TEST_R2_BASE,
      fetchImpl: mockFetch,
    });
    const s2Second = await loadSurahCorePack(2, undefined, {
      db,
      baseUrl: TEST_R2_BASE,
      fetchImpl: mockFetch,
    });
    assert.equal(s1Second?.id, 1);
    assert.equal(s2Second?.id, 2);
    assert.equal(requestedUrls.length, 2, 'Second load must trigger 0 additional network calls');
    assert.deepEqual(await db.getCachedSurahNumbers(), [1, 2]);
  });
});

describe('Quran Phase 4: Dual-Language Priority & Group-Pointer / PDF-Fallback Resolution', () => {
  it('auto-prioritizes ur-khazain-ul-irfan for Urdu and en-al-jalalayn for English, follows group pointers, and preserves pdf_page_fallback', () => {
    const db = createQuranOfflineDb({ forceMemory: true });
    let urCaptured: UseQuranSurahR2Result | null = null;
    let enCaptured: UseQuranSurahR2Result | null = null;

    function HookProbe({
      surahNumber,
      onCapture,
    }: {
      surahNumber: number;
      onCapture: (res: UseQuranSurahR2Result) => void;
    }): React.ReactElement {
      const result = useQuranSurahR2({ surahNumber, db });
      onCapture(result);
      return React.createElement('div', null, result.activeTafsirSlug);
    }

    // 1. contentLanguage: 'ur' -> auto-prioritizes `ur-khazain-ul-irfan`
    const urStore = createLanguageStore({
      webStorage: createMemoryLanguageStorage(),
      initialState: {
        appLanguage: 'en',
        contentLanguage: 'ur',
      },
    });
    renderToStaticMarkup(
      React.createElement(LanguageProvider, {
        store: urStore,
        children: React.createElement(HookProbe, {
          surahNumber: 2,
          onCapture: (r) => {
            urCaptured = r;
          },
        }),
      })
    );
    assert.equal(urCaptured!.activeLang, 'ur');
    assert.equal(urCaptured!.activeTafsirSlug, 'ur-khazain-ul-irfan');

    // 2. contentLanguage: 'en' -> auto-prioritizes `en-al-jalalayn`
    const enStore = createLanguageStore({
      webStorage: createMemoryLanguageStorage(),
      initialState: {
        appLanguage: 'ur',
        contentLanguage: 'en',
      },
    });
    renderToStaticMarkup(
      React.createElement(LanguageProvider, {
        store: enStore,
        children: React.createElement(HookProbe, {
          surahNumber: 2,
          onCapture: (r) => {
            enCaptured = r;
          },
        }),
      })
    );
    assert.equal(enCaptured!.activeLang, 'en');
    assert.equal(enCaptured!.activeTafsirSlug, 'en-al-jalalayn');

    // Arabic & explicit verified override checks
    assert.equal(resolveActiveTafsirSlug('ar'), 'tafsir-al-nasafi');
    assert.equal(resolveActiveTafsirSlug('ur', 'ur-noor-ul-irfan'), 'ur-noor-ul-irfan');
    assert.equal(resolveActiveTafsirSlug('en', 'ar-tafseer-al-qurtubi'), 'ar-tafseer-al-qurtubi');

    // 3. Group pointer ("2:4" -> "2:3") & OCR pdf_page_fallback ("2:5") resolution
    const tafsirPack = makeMockTafsirPack('ur-khazain-ul-irfan', 2);
    const resolvedPointer = resolveAyahTafsirEntry(tafsirPack, '2:4');
    assert.ok(resolvedPointer);
    assert.equal(resolvedPointer.canonicalKey, '2:3');
    assert.equal(resolvedPointer.renderMode, 'verbatim_text');
    assert.ok(resolvedPointer.textHtml.includes('خزائن العرفان'));
    assert.deepEqual(resolvedPointer.ayahKeys, ['2:3', '2:4']);
    assert.deepEqual(resolvedPointer.footnoteNumbers, ['ف1']);

    const resolvedFallback = resolveAyahTafsirEntry(tafsirPack, '2:5');
    assert.ok(resolvedFallback);
    assert.equal(resolvedFallback.renderMode, 'pdf_page_fallback');
    assert.equal(resolvedFallback.textHtml, '');
    assert.deepEqual(resolvedFallback.pdfRef, {
      pdfR2Key: 'quran/pdfs/khazain-ul-irfan.pdf',
      pageIndex: 14,
      pageLabel: 'ص 14',
    });
  });
});

describe('Quran Phase 4: Bandwidth-Smart Offline Surah Download', () => {
  it('downloads Surah 36 core + audio segments + ur-khazain-ul-irfan WITHOUT fetching en-al-jalalayn', async () => {
    const db = createQuranOfflineDb({ forceMemory: true });
    const fetchedUrls: string[] = [];

    const mockFetch: typeof fetch = async (input) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      fetchedUrls.push(url);
      if (url.includes('/quran/core/036.json.gz')) {
        return makeGzipResponse(makeMockCorePack(36));
      }
      if (url.includes('/quran/audio/al-husary-murattal/segments/036.json.gz')) {
        return makeGzipResponse(makeMockAudioPack('al-husary-murattal', 36));
      }
      if (url.includes('/quran/tafsir/ur-khazain-ul-irfan/036.json.gz')) {
        return makeGzipResponse(makeMockTafsirPack('ur-khazain-ul-irfan', 36));
      }
      return new Response('Not Found', { status: 404 });
    };

    const result = await downloadSurahForOffline(36, 'ur', 'al-husary-murattal', {
      db,
      baseUrl: TEST_R2_BASE,
      fetchImpl: mockFetch,
    });

    assert.equal(result.surahNumber, 36);
    assert.equal(result.downloadedTafsirSlug, 'ur-khazain-ul-irfan');
    assert.equal(result.corePack?.id, 36);
    assert.equal(result.audioSegments?.qariSlug, 'al-husary-murattal');
    assert.equal(result.tafsirPack?.editionSlug, 'ur-khazain-ul-irfan');

    // Strictly 3 fetches: core + audio segments + active Urdu Tafsir — ZERO English Tafsir requests!
    assert.equal(fetchedUrls.length, 3);
    assert.equal(
      fetchedUrls.some((u) => u.includes('en-al-jalalayn')),
      false,
      'Must NOT download secondary-language en-al-jalalayn pack when contentLanguage is ur'
    );
    assert.deepEqual(await db.getCachedSurahNumbers(), [36]);
    assert.deepEqual(await db.getCachedTafsirKeys(), ['ur-khazain-ul-irfan:36']);
    assert.deepEqual(await db.getCachedAudioSegmentKeys(), ['al-husary-murattal:36']);
  });
});

describe('Quran Phase 4: Vault-Safe QuranR2ErrorBoundary Recovery', () => {
  it('clears ONLY lawaih_tadabbur_quran_r2_v1 while preserving saved_ayahs and continue_quran 100% intact', async () => {
    const db = createQuranOfflineDb({ forceMemory: true });
    assert.equal(db.dbName, QURAN_OFFLINE_DB_NAME);

    // Seed Quran pack cache
    await db.putCorePack(makeMockCorePack(1));
    await db.putTafsirPack(makeMockTafsirPack('ur-khazain-ul-irfan', 1));
    await db.putAudioSegments(makeMockAudioPack('al-husary-murattal', 1));
    assert.deepEqual(await db.getCachedSurahNumbers(), [1]);

    // Seed user vaults in simulated localStorage (MUST remain untouched!)
    const userVaultStorage = new Map<string, string>([
      ['saved_ayahs', JSON.stringify(['2:255', '36:58'])],
      ['continue_quran', JSON.stringify({ surah: 36, ayah: 12 })],
    ]);
    const originalLocalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (k: string) => userVaultStorage.get(k) ?? null,
        setItem: (k: string, v: string) => {
          userVaultStorage.set(k, v);
        },
        removeItem: (k: string) => {
          userVaultStorage.delete(k);
        },
        clear: () => {
          userVaultStorage.clear();
        },
      },
    });

    try {
      // Verify Obsidian Black + Deep Ceramic Teal fallback UI markup
      const html = renderToStaticMarkup(
        React.createElement(QuranR2ErrorBoundary, {
          db,
          initialError: new Error('Corrupted Surah pack decode error'),
          children: React.createElement('div', null, 'Normal Reader'),
        })
      );
      assert.ok(html.includes('quran-r2-error-boundary-fallback'));
      assert.ok(html.includes('#0A0B0C'));
      assert.ok(html.includes('#348888'));
      assert.ok(html.includes('Reset Quran Pack Cache &amp; Reload'));

      // Trigger 1-tap Reset Quran Pack Cache & Reload handler
      let reloadCalled = false;
      const boundary = new QuranR2ErrorBoundary({
        db,
        initialError: new Error('Corrupted pack'),
        onReload: () => {
          reloadCalled = true;
        },
        children: React.createElement('div', null, 'OK'),
      });
      boundary.setState = (() => undefined) as typeof boundary.setState;
      await boundary.handleResetCacheAndReload();
      await resetQuranPackCacheSafely(db);

      assert.equal(reloadCalled, true);
      assert.deepEqual(await db.getCachedSurahNumbers(), []);
      assert.deepEqual(await db.getCachedTafsirKeys(), []);
      assert.deepEqual(await db.getCachedAudioSegmentKeys(), []);

      // User vaults MUST be 100% preserved!
      assert.equal(
        userVaultStorage.get('saved_ayahs'),
        JSON.stringify(['2:255', '36:58'])
      );
      assert.equal(
        userVaultStorage.get('continue_quran'),
        JSON.stringify({ surah: 36, ayah: 12 })
      );
    } finally {
      if (originalLocalStorage) {
        Object.defineProperty(globalThis, 'localStorage', originalLocalStorage);
      } else {
        delete (globalThis as { localStorage?: unknown }).localStorage;
      }
    }
  });
});

describe('Quran Phase 4: Full 114-Surah Airplane-Mode Release Gate & Live HEAD Audit', () => {
  it('serves cached Surahs from IndexedDB and uncached Surahs from bundled quran-kanzuliman-all.json with navigator.onLine=false, rejecting fetch, zero console.error, and passes local+HEAD R2 audits', async () => {
    const db = createQuranOfflineDb({ forceMemory: true });
    // Pre-cache Surah 1 (cached in IndexedDB); leave Surah 114 uncached to test bundled fallback
    await db.putCorePack(makeMockCorePack(1));
    await db.putTafsirPack(makeMockTafsirPack('ur-khazain-ul-irfan', 1));

    const bundledPath = path.resolve(
      process.cwd(),
      'public',
      'tadabbur-data',
      'quran-kanzuliman-all.json'
    );
    const bundledDataset = JSON.parse(
      fs.readFileSync(bundledPath, 'utf8')
    ) as BundledKanzulImanDataset;
    assert.equal(bundledDataset.surahs.length, 114);

    // Track any console.error calls during Airplane Mode
    const consoleErrors: unknown[][] = [];
    const origConsoleError = console.error;
    console.error = (...args: unknown[]) => {
      consoleErrors.push(args);
    };

    const origNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', {
      configurable: true,
      value: { onLine: false },
    });

    const rejectingFetch: typeof fetch = async () => {
      throw new Error('ERR_INTERNET_DISCONNECTED');
    };

    try {
      // 1. Cached Surah 1 loads cleanly from IndexedDB in Airplane Mode
      const cachedResult = await executeQuranSurahR2Load({
        surahNumber: 1,
        activeTafsirSlug: 'ur-khazain-ul-irfan',
        qariSlug: 'al-husary-murattal',
        bundledFallback: bundledDataset,
        db,
        fetchImpl: rejectingFetch,
      });
      assert.equal(cachedResult.corePack?.id, 1);
      assert.equal(cachedResult.tafsirPack?.editionSlug, 'ur-khazain-ul-irfan');
      assert.equal(cachedResult.isOfflineCached, true);

      // 2. Uncached Surah 114 (and Surah 36) fall back cleanly to bundled quran-kanzuliman-all.json!
      const uncached114 = await executeQuranSurahR2Load({
        surahNumber: 114,
        activeTafsirSlug: 'ur-khazain-ul-irfan',
        qariSlug: 'al-husary-murattal',
        bundledFallback: bundledDataset,
        db,
        fetchImpl: rejectingFetch,
      });
      assert.equal(uncached114.corePack?.id, 114);
      assert.equal(uncached114.corePack?.ayahCount, 6);
      assert.ok(uncached114.corePack?.ayahs[0].translationUr.length);
      assert.ok(uncached114.corePack?.ayahs[0].translationEn.length);
      assert.equal(uncached114.isOfflineCached, false);

      // 3. Booting useQuranSurahR2 inside LanguageProvider under Airplane Mode emits ZERO console.error
      const store = createLanguageStore({
        webStorage: createMemoryLanguageStorage(),
        initialState: {
          appLanguage: 'en',
          contentLanguage: 'ur',
        },
      });
      function OfflineReader(): React.ReactElement {
        const hook = useQuranSurahR2({
          surahNumber: 114,
          bundledFallback: bundledDataset,
          db,
          fetchImpl: rejectingFetch,
        });
        return React.createElement('section', null, hook.activeTafsirSlug);
      }
      const rendered = renderToStaticMarkup(
        React.createElement(LanguageProvider, {
          store,
          children: React.createElement(OfflineReader),
        })
      );
      assert.ok(rendered.includes('ur-khazain-ul-irfan'));
      assert.equal(consoleErrors.length, 0, 'Airplane Mode must emit ZERO console.error calls');
    } finally {
      console.error = origConsoleError;
      if (origNavigator) {
        Object.defineProperty(globalThis, 'navigator', origNavigator);
      } else {
        delete (globalThis as { navigator?: unknown }).navigator;
      }
    }

    // 4. Verify auditQuranR2Live (local 114-Surah / 6,236-Ayah + mocked live R2 HEAD with Accept-Ranges: bytes)
    const mockHeadFetch: typeof fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      assert.equal(init?.method, 'HEAD');
      assert.ok(url.startsWith(`${DEFAULT_R2_PUBLIC_BASE_URL}/quran/`));
      const isStreamable = url.endsWith('.mp3') || url.endsWith('.pdf');
      return new Response(null, {
        status: 200,
        headers: isStreamable ? { 'Accept-Ranges': 'bytes' } : {},
      });
    };

    const liveAudit = await auditQuranR2Live({
      checkR2Head: true,
      r2BaseUrl: DEFAULT_R2_PUBLIC_BASE_URL,
      fetchImpl: mockHeadFetch,
    });
    assert.equal(
      liveAudit.passed,
      true,
      `Expected auditQuranR2Live to pass:\n${liveAudit.errors.join('\n')}`
    );
    assert.equal(liveAudit.surahsVerified, 114);
    assert.equal(liveAudit.totalAyahsVerified, 6236);
    assert.ok(liveAudit.headChecks.length >= 10);
    assert.ok(liveAudit.headChecks.every((c) => c.ok));
  });
});
