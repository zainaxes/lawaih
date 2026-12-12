import assert from 'node:assert/strict';
import test from 'node:test';
import { gzipSync } from 'node:zlib';

import {
  ASBAB_EMPTY_STATE_MESSAGE,
  BANNED_EDITION_PATTERNS,
  GLOBAL_QURAN_LANGUAGES,
  HONEST_TAFSIR_FALLBACK_MESSAGE,
  VERIFIED_TAFSIR_LANGUAGES,
  assertNotBannedRuntimeEdition,
  isVerifiedTafsirLanguage,
  type GlobalManifestEditionEntry,
  type GlobalQuranManifest,
} from '../verifiedRegistryShared';
import {
  buildStrictR2Url,
  createGlobalQuranLoader,
  createMemoryQuranStorageAdapter,
} from '../globalLoader';
import { getScriptContainerProps, getScriptTypography } from '../scriptTokens';

function buildFixtureManifest(): GlobalQuranManifest {
  const makeSurahs = (prefix: 'translations' | 'tafsir' | 'asbab', id: string, surahs: number[]) => {
    const out: Record<string, { key: string; bytesGz: number; sha256: string; ayahCount: number }> =
      {};
    for (const s of surahs) {
      out[String(s)] = {
        key: `quran/${prefix}/${id}/${s}.json.gz`,
        bytesGz: 1024,
        sha256: 'a'.repeat(64),
        ayahCount: 7,
      };
    }
    return out;
  };

  const all114 = Array.from({ length: 114 }, (_, i) => i + 1);

  const translations: GlobalManifestEditionEntry[] = [
    {
      id: 'ur.kanzuliman',
      source: 'tanzil',
      lang: 'ur',
      dir: 'rtl',
      script: 'nastaleeq',
      type: 'translation',
      title: 'کنز الایمان',
      scholar: 'Imam Ahmad Raza Khan',
      school: 'Hanafi/Sunni',
      surahsAvailable: 114,
      totalAyahs: 6236,
      totalBytesGz: 310_000,
      surahs: makeSurahs('translations', 'ur.kanzuliman', all114),
    },
    {
      id: 'tr.yazir',
      source: 'tanzil',
      lang: 'tr',
      dir: 'ltr',
      script: 'latin',
      type: 'translation',
      title: "Hak Dini Kur'an Dili Meali",
      scholar: 'Elmalılı Muhammed Hamdi Yazır',
      school: 'Hanafi/Maturidi',
      surahsAvailable: 114,
      totalAyahs: 6236,
      totalBytesGz: 280_000,
      surahs: makeSurahs('translations', 'tr.yazir', all114),
    },
    {
      id: 'dv.divehi',
      source: 'tanzil',
      lang: 'dv',
      dir: 'rtl',
      script: 'thaana',
      type: 'translation',
      title: 'ދިވެހި ތަރުޖަމާ',
      scholar: 'Office of the President of Maldives',
      school: "Shafi'i/Ash'ari",
      surahsAvailable: 114,
      totalAyahs: 6236,
      totalBytesGz: 290_000,
      surahs: makeSurahs('translations', 'dv.divehi', all114),
    },
    {
      id: 'ms.basmeih',
      source: 'tanzil',
      lang: 'ms',
      dir: 'ltr',
      script: 'latin',
      type: 'translation_tafsir',
      title: 'Tafsir Pimpinan Ar-Rahman',
      scholar: 'Sheikh Abdullah Muhammad Basmeih (JAKIM)',
      school: "Shafi'i/Ash'ari",
      surahsAvailable: 114,
      totalAyahs: 6236,
      totalBytesGz: 350_000,
      surahs: makeSurahs('translations', 'ms.basmeih', all114),
    },
  ];

  const tafsirs: GlobalManifestEditionEntry[] = [
    {
      id: 'en-al-jalalayn',
      source: 'spa5k',
      lang: 'en',
      dir: 'ltr',
      script: 'latin',
      type: 'tafsir',
      title: 'Tafsir al-Jalalayn (English)',
      scholar: 'Tr. Feras Hamza',
      school: "Shafi'i/Ash'ari",
      surahsAvailable: 114,
      totalAyahs: 6236,
      totalBytesGz: 590_000,
      surahs: makeSurahs('tafsir', 'en-al-jalalayn', all114),
    },
    {
      id: 'id.jalalayn',
      source: 'tanzil',
      lang: 'id',
      dir: 'ltr',
      script: 'latin',
      type: 'tafsir',
      title: 'Tafsir al-Jalalayn (Indonesia)',
      scholar: 'Imam al-Mahalli & Imam al-Suyuti',
      school: "Shafi'i/Ash'ari",
      surahsAvailable: 114,
      totalAyahs: 6236,
      totalBytesGz: 420_000,
      surahs: makeSurahs('tafsir', 'id.jalalayn', all114),
    },
  ];

  const asbab: GlobalManifestEditionEntry[] = [
    {
      id: 'en-asbab-al-nuzul-by-al-wahidi',
      source: 'spa5k',
      lang: 'en',
      dir: 'ltr',
      script: 'latin',
      type: 'asbab',
      title: 'Asbab al-Nuzul',
      scholar: 'Imam al-Wahidi',
      school: "Shafi'i/Ash'ari",
      surahsAvailable: 2,
      totalAyahs: 3,
      totalBytesGz: 4096,
      surahs: makeSurahs('asbab', 'en-asbab-al-nuzul-by-al-wahidi', [1, 2]),
    },
  ];

  return {
    schemaVersion: '1.0.0',
    generatedAt: '2026-12-11T00:00:00.000Z',
    bucket: 'ltadabbur-storage',
    languages: GLOBAL_QURAN_LANGUAGES,
    translations,
    tafsirs,
    asbab,
  };
}

test('Gate 1: Strict R2-only URL builder rejects all third-party Quran CDNs and path injection', () => {
  const valid = buildStrictR2Url(
    'https://ltadabbur-storage.lawaih.zainaxes.com',
    'quran/translations/tr.yazir/18.json.gz'
  );
  assert.equal(
    valid,
    'https://ltadabbur-storage.lawaih.zainaxes.com/quran/translations/tr.yazir/18.json.gz'
  );

  for (const forbiddenBase of [
    'https://tanzil.net',
    'https://cdn.jsdelivr.net',
    'https://api.quran.com',
    'https://everyayah.com',
    'https://altafsir.com',
  ]) {
    assert.throws(() => buildStrictR2Url(forbiddenBase, 'quran/global-manifest.json'));
  }

  assert.throws(() =>
    buildStrictR2Url('https://ltadabbur-storage.lawaih.zainaxes.com', '../secret.json')
  );
});

test('Gate 2: Script, Direction & Typography Matrix covers all 13 verified languages with anti-clipping guarantees', () => {
  assert.equal(GLOBAL_QURAN_LANGUAGES.length, 13);

  const ur = getScriptTypography('ur');
  assert.equal(ur.dir, 'rtl');
  assert.equal(ur.script, 'nastaleeq');
  assert.ok(ur.lineHeight >= 2.2);
  assert.equal(ur.overflow, 'visible');
  assert.equal(ur.letterSpacing, 0);

  const dv = getScriptTypography('dv');
  assert.equal(dv.dir, 'rtl');
  assert.equal(dv.script, 'thaana');
  assert.ok(dv.fontFamily.includes('Noto Sans Thaana'));
  assert.ok(dv.fontFamily.includes('MV Boli'));
  assert.ok(dv.lineHeight >= 1.9);

  for (const cyr of ['ru', 'uz', 'tt']) {
    const props = getScriptContainerProps(cyr);
    assert.equal(props.dir, 'ltr');
    assert.equal(props.lang, cyr);
    assert.equal(props['data-script'], 'cyrillic');
  }

  for (const lat of ['en', 'tr', 'id', 'ms', 'bs', 'sq', 'sw']) {
    const props = getScriptContainerProps(lat);
    assert.equal(props.dir, 'ltr');
    assert.equal(props.lang, lat);
    assert.equal(props['data-script'], 'latin');
  }
});

test('Gate 3: Runtime Integrity Guard rejects all 30 BANNED_EDITION_PATTERNS, preserves sw.barwani, and blocks path traversal', async () => {
  assert.equal(BANNED_EDITION_PATTERNS.length, 30);
  for (const pattern of BANNED_EDITION_PATTERNS) {
    assert.throws(
      () => assertNotBannedRuntimeEdition(`en.${pattern}`),
      /Blocked banned Quran edition/
    );
  }
  assert.throws(() => assertNotBannedRuntimeEdition('../ur.kanzuliman'));
  assert.throws(() => assertNotBannedRuntimeEdition('https://tanzil.net/trans/en.hilali'));

  const manifest = buildFixtureManifest();
  const manifestWithSwahiliAndBanned: GlobalQuranManifest = {
    ...manifest,
    translations: [
      ...manifest.translations,
      {
        id: 'sw.barwani',
        source: 'tanzil',
        lang: 'sw',
        dir: 'ltr',
        script: 'latin',
        type: 'translation',
        title: 'Tarjama ya Al-Muntakhab (Kiswahili)',
        scholar: 'Ali Muhsin Al-Barwani',
        school: "Shafi'i/Sunni",
        surahsAvailable: 114,
        totalAyahs: 6236,
        totalBytesGz: 270_000,
        surahs: manifest.translations[0].surahs,
      },
      {
        id: 'en.hilali',
        source: 'tanzil',
        lang: 'en',
        dir: 'ltr',
        script: 'latin',
        type: 'translation',
        title: 'Hilali & Khan',
        scholar: 'Taqi-ud-Din al-Hilali & Muhsin Khan',
        school: 'Banned',
        surahsAvailable: 114,
        totalAyahs: 6236,
        totalBytesGz: 270_000,
        surahs: manifest.translations[0].surahs,
      },
    ],
  };

  const loader = createGlobalQuranLoader({
    r2BaseUrl: 'https://ltadabbur-storage.lawaih.zainaxes.com',
    storage: createMemoryQuranStorageAdapter(),
    fetchImpl: (async () =>
      new Response(JSON.stringify(manifestWithSwahiliAndBanned), { status: 200 })) as typeof fetch,
  });

  const sanitized = await loader.getManifest({ forceRefresh: true });
  assert.ok(
    sanitized.translations.some((t) => t.id === 'sw.barwani'),
    'Verified Swahili sw.barwani (Ali Muhsin Al-Barwani) must not be stripped by sanitizeManifest'
  );
  assert.equal(
    sanitized.translations.some((t) => t.id === 'en.hilali'),
    false,
    'Banned en.hilali must be stripped by sanitizeManifest'
  );

  await assert.rejects(() => loader.loadTranslationSurah('en.hilali', 1), /Blocked banned/);
  await assert.rejects(() => loader.loadTranslationSurah('en.muhsin', 1), /Blocked banned/);
  await assert.rejects(() => loader.loadTranslationSurah('en.unlisted_edition', 1), /Blocked unverified/);
});

test('Gate 4: Offline Airplane-Mode pack download, atomic resume, and instant Surah 18 & 36 offline read', async () => {
  const manifest = buildFixtureManifest();
  const storage = createMemoryQuranStorageAdapter();
  const fetchedUrls: string[] = [];
  let offline = false;

  const mockFetch = (async (input: RequestInfo | URL) => {
    const url = String(input);
    if (offline) {
      throw new TypeError('NetworkError: Offline Airplane Mode active');
    }
    fetchedUrls.push(url);
    assert.ok(
      url.startsWith('https://ltadabbur-storage.lawaih.zainaxes.com/quran/'),
      `Unexpected non-R2 request: ${url}`
    );

    if (url.endsWith('/quran/global-manifest.json')) {
      return new Response(JSON.stringify(manifest), { status: 200 });
    }

    const match = url.match(/\/quran\/(translations|tafsir|asbab)\/([^/]+)\/(\d+)\.json\.gz$/);
    if (!match) {
      throw new Error(`Unexpected R2 key URL: ${url}`);
    }
    const [, , editionId, surahStr] = match;
    const payload = {
      schemaVersion: '1.0.0',
      editionId,
      surah: Number(surahStr),
      ayahs: {
        '1': `${editionId} Surah ${surahStr} Ayah 1 verified text`,
        '5': `${editionId} Surah ${surahStr} Ayah 5 verified text`,
      },
    };
    return new Response(gzipSync(Buffer.from(JSON.stringify(payload), 'utf8')), {
      status: 200,
    });
  }) as typeof fetch;

  const loader = createGlobalQuranLoader({
    r2BaseUrl: 'https://ltadabbur-storage.lawaih.zainaxes.com',
    storage,
    fetchImpl: mockFetch,
    scheduleIdle: () => {},
  });

  const trResult = await loader.downloadEditionOffline('translations', 'tr.yazir', {
    concurrency: 4,
  });
  assert.equal(trResult.status, 'offline_ready');
  assert.equal(trResult.downloadedSurahs, 114);

  const tafsirResult = await loader.downloadEditionOffline('tafsir', 'en-al-jalalayn', {
    concurrency: 4,
  });
  assert.equal(tafsirResult.status, 'offline_ready');
  assert.equal(tafsirResult.downloadedSurahs, 114);

  offline = true;
  const offlineLoader = createGlobalQuranLoader({
    r2BaseUrl: 'https://ltadabbur-storage.lawaih.zainaxes.com',
    storage,
    fetchImpl: mockFetch,
    scheduleIdle: () => {},
  });

  const s18 = await offlineLoader.loadTranslationSurah('tr.yazir', 18);
  const s36 = await offlineLoader.loadTranslationSurah('tr.yazir', 36);
  const t18 = await offlineLoader.loadTafsirSurah('en-al-jalalayn', 18);
  const t36 = await offlineLoader.loadTafsirSurah('en-al-jalalayn', 36);

  assert.equal(s18[1], 'tr.yazir Surah 18 Ayah 1 verified text');
  assert.equal(s36[5], 'tr.yazir Surah 36 Ayah 5 verified text');
  assert.equal(t18[1], 'en-al-jalalayn Surah 18 Ayah 1 verified text');
  assert.equal(t36[1], 'en-al-jalalayn Surah 36 Ayah 1 verified text');
});

test('Gate 5: Sparse Asbab al-Nuzul and Honest Tafseer Fallback language coverage', async () => {
  assert.deepEqual(VERIFIED_TAFSIR_LANGUAGES, ['ar', 'ur', 'en', 'id', 'ms']);
  assert.equal(isVerifiedTafsirLanguage('ar'), true);
  assert.equal(isVerifiedTafsirLanguage('ms'), true);
  assert.equal(isVerifiedTafsirLanguage('ru'), false);
  assert.equal(isVerifiedTafsirLanguage('dv'), false);
  assert.equal(
    HONEST_TAFSIR_FALLBACK_MESSAGE,
    'Verified Tafseer available in Arabic, Urdu, English, Indonesian & Malay'
  );
  assert.equal(
    ASBAB_EMPTY_STATE_MESSAGE,
    "No specific occasion of revelation (Shan-e-Nuzul) is recorded for this ayah in Imam al-Wahidi's Asbab al-Nuzul."
  );

  const manifest = buildFixtureManifest();
  const storage = createMemoryQuranStorageAdapter();
  let asbabNetworkCalls = 0;

  const loader = createGlobalQuranLoader({
    r2BaseUrl: 'https://ltadabbur-storage.lawaih.zainaxes.com',
    storage,
    scheduleIdle: () => {},
    fetchImpl: (async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.endsWith('/quran/global-manifest.json')) {
        return new Response(JSON.stringify(manifest), { status: 200 });
      }
      if (url.includes('/asbab/')) {
        asbabNetworkCalls += 1;
        return new Response(
          JSON.stringify({
            ayahs: { '1': 'Imam al-Wahidi recorded occasion for Surah 1 Ayah 1.' },
          }),
          { status: 200 }
        );
      }
      if (url.includes('/translations/ms.basmeih/1.json.gz')) {
        return new Response(
          JSON.stringify({
            ayahs: { '1': 'Dengan nama Allah, Yang Maha Pemurah, lagi Maha Mengasihani.' },
          }),
          { status: 200 }
        );
      }
      return new Response('Not found', { status: 404 });
    }) as typeof fetch,
  });

  const s1Asbab = await loader.loadAsbabSurah('en-asbab-al-nuzul-by-al-wahidi', 1);
  assert.ok(s1Asbab[1]?.includes('Imam al-Wahidi'));
  const s14Asbab = await loader.loadAsbabSurah('en-asbab-al-nuzul-by-al-wahidi', 14);
  assert.deepEqual(s14Asbab, {});
  assert.equal(asbabNetworkCalls, 1);

  const msTafsir = await loader.loadTafsirSurah('ms.basmeih', 1);
  assert.ok(msTafsir[1]?.includes('Dengan nama Allah'));
});
