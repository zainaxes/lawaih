import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  buildRouteSeo,
  buildCreatorRouteSeo,
  injectSeoHtml,
  isCleanScholarSlug,
  mapCategoryToCanonicalPath,
} from '../functions/middleware/seoSsr.js';

import {
  buildMainCanonicalUrl,
  getCategoryClientSeo,
  getCreatorPortalSeoState,
  isCleanClientScholarSlug,
  isNoIndexRouteName,
  normalizeCanonicalPath,
  shouldDeferClientHeadUpdate,
  shouldSuppressAutoOnboarding,
} from '../src/utils/clientSeo.ts';

function stripHtmlText(html: string): string {
  return String(html || '')
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function withMockedFetch(
  handler: (url: string, init?: RequestInit) => Response | Promise<Response>,
  fn: () => Promise<void>
): Promise<void> {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = ((input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    return Promise.resolve(handler(urlStr, init));
  }) as typeof fetch;
  return fn().finally(() => {
    globalThis.fetch = originalFetch;
  });
}

function jsonRes(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

test('mapCategoryToCanonicalPath maps every raw Supabase category slug to a valid HTTP 200 hub', () => {
  const validHubs = new Set(['/quran', '/bayans', '/naats', '/nasheeds', '/azkar', '/radios', '/books', '/explore']);
  const samples: Array<[string, string]> = [
    ['naat-sharif', '/naats'],
    ['naats', '/naats'],
    ['tafsir-dars', '/bayans'],
    ['bayan', '/bayans'],
    ['quran-tilawat', '/quran'],
    ['tilawat', '/quran'],
    ['dua-azkar', '/azkar'],
    ['nasheed', '/nasheeds'],
    ['radio', '/radios'],
    ['live-radio', '/radios'],
    ['sunni-kutub', '/books'],
    ['some-unknown-slug', '/explore'],
  ];

  for (const [raw, expected] of samples) {
    const mapped = mapCategoryToCanonicalPath(raw);
    assert.equal(mapped.path, expected, `Expected ${raw} -> ${expected}, got ${mapped.path}`);
    assert.ok(validHubs.has(mapped.path), `Mapped path ${mapped.path} must be a valid 200 hub`);
    assert.ok(mapped.label.length > 0, `Mapped label for ${raw} must be non-empty`);
  }
});

test('isCleanScholarSlug filters scraper domain slugs and accepts genuine scholar slugs', () => {
  const dirty = [
    'www-faizanenaat-com',
    'www.naatacademy.org',
    'http-something',
    'faizanenaat-com',
    'unknown',
    '',
  ];
  for (const s of dirty) {
    assert.equal(isCleanScholarSlug(s), false, `Expected dirty slug "${s}" to be rejected`);
    assert.equal(isCleanClientScholarSlug(s), false, `Expected client dirty slug "${s}" to be rejected`);
  }

  const clean = [
    'mishary-rashid-alafasy',
    'mufti-zahid-hussain-al-qadri',
    'shaykh-jalaluddin-suyuti',
    'sa-ud-ash-shuraym',
    'iqra-sheikh',
  ];
  for (const s of clean) {
    assert.equal(isCleanScholarSlug(s), true, `Expected clean slug "${s}" to be accepted`);
    assert.equal(isCleanClientScholarSlug(s), true, `Expected client clean slug "${s}" to be accepted`);
  }
});

test('buildRouteSeo produces rich unique SSR HTML (>400 chars) for all previously thin/empty main routes', async () => {
  const mockTracks = [
    {
      id: '10d097ee-03aa-442a-bcaf-6c07020c8bdf',
      title: 'Surah Al-Mulk Tilawat',
      reciter_name: 'Mishary Rashid Alafasy',
      reciter_slug: 'mishary-rashid-alafasy',
      category_slug: 'quran-tilawat',
      category_name: 'Quran Tilawat',
      duration_sec: 482,
      is_live_stream: false,
    },
    {
      id: '999e3fab-a1d4-4ce0-aa93-cdee9c70fd20',
      title: 'Masjid al-Haram Makkah Live Radio',
      reciter_name: 'Haramain Broadcast',
      reciter_slug: 'haramain-broadcast',
      category_slug: 'radios',
      category_name: 'Live Radio',
      duration_sec: 0,
      is_live_stream: true,
    },
  ];
  const mockBooks = [
    {
      id: '15bf16f5-7050-4084-bd94-3015a3341488',
      title: 'Bahar-e-Shariat Vol 1',
      author_name: 'Mufti Amjad Ali Azami',
      author_slug: 'mufti-amjad-ali-azami',
      language: 'Urdu',
      category: 'Fiqh',
    },
  ];
  const mockScholars = [
    {
      id: 'sch-1',
      name: 'Mishary Rashid Alafasy',
      slug: 'mishary-rashid-alafasy',
      role: 'Qari',
      bio: 'Renowned Kuwaiti Qari of the Holy Quran.',
    },
  ];

  const routesToCheck = [
    '/',
    '/quran',
    '/bayans',
    '/naats',
    '/nasheeds',
    '/azkar',
    '/radios',
    '/books',
    '/scholars',
    '/about',
    '/download',
    '/contact',
    '/dmca',
    '/creator-guidelines',
    '/explore',
    '/explore/charts',
    '/explore/new-releases',
    '/explore/moods',
    '/explore/moods/ramadan',
    '/tools',
    '/tools/salah',
    '/tools/qibla',
    '/tools/tasbih',
    '/tools/hijri',
  ];

  await withMockedFetch(
    (url) => {
      if (url.includes('public_verified_tracks')) return jsonRes(mockTracks);
      if (url.includes('public_verified_books')) return jsonRes(mockBooks);
      if (url.includes('public_verified_reciters')) return jsonRes(mockScholars);
      if (url.includes('public_verified_authors')) return jsonRes([]);
      return jsonRes([]);
    },
    async () => {
      const seenTitles = new Set<string>();
      for (const route of routesToCheck) {
        const seo = await buildRouteSeo(new URL(`https://lawaih.zainaxes.com${route}`), {}, null);
        assert.ok(seo, `Expected buildRouteSeo to handle ${route}`);
        assert.equal(seo.status, 200, `${route} should return 200`);
        assert.equal(Boolean(seo.noindex), false, `${route} should be indexable`);
        assert.equal(
          seo.canonical,
          `https://lawaih.zainaxes.com${route}`,
          `${route} canonical should self-reference cleanly`
        );
        assert.ok(!seenTitles.has(seo.title), `Duplicate title detected on ${route}: ${seo.title}`);
        seenTitles.add(seo.title);
        assert.ok(seo.bodyHtml && seo.bodyHtml.includes('<h1'), `${route} must render an <h1> in SSR bodyHtml`);
        const visibleText = stripHtmlText(seo.bodyHtml);
        assert.ok(
          visibleText.length >= 400,
          `${route} visible SSR text too short (${visibleText.length} chars): ${visibleText.slice(0, 120)}`
        );
        assert.ok(seo.jsonLd, `${route} must include structured JSON-LD`);
      }
    }
  );
});

test('buildRouteSeo /track/:id renders unique metadata, valid hub breadcrumbs, related tracks, and real 404s', async () => {
  const trackId = '10d097ee-03aa-442a-bcaf-6c07020c8bdf';
  const trackRow = {
    id: trackId,
    title: 'Mustafa Jaan-e-Rehmat Pe Lakhon Salam',
    reciter_id: 'rec-1',
    reciter_name: 'Hafiz Ghulam Mustafa Qadri Siddiqui',
    reciter_slug: 'hafiz-ghulam-mustafa-qadri-siddiqui',
    category_slug: 'naat-sharif',
    category_name: 'Naat Sharif',
    album_or_collection: 'Kalam-e-Raza Classics',
    duration_sec: 545,
    lyrics_or_translation: 'Mustafa Jaan-e-Rehmat pe lakhon salam, Sham-e-Bazm-e-Hidayat pe lakhon salam.',
    cover_url: 'https://lawaih.zainaxes.com/og-image.png',
    created_at: '2026-10-01T00:00:00Z',
  };
  const relatedTracks = [
    {
      id: '030897fb-9eac-48c3-9538-bb0dbd97d843',
      title: 'Ya Nabi Salam Alaika',
      reciter_name: 'Hafiz Ghulam Mustafa Qadri Siddiqui',
      reciter_slug: 'hafiz-ghulam-mustafa-qadri-siddiqui',
      category_slug: 'naat-sharif',
      duration_sec: 320,
    },
  ];

  await withMockedFetch(
    (url) => {
      if (url.includes(`id=eq.${trackId}`)) return jsonRes([trackRow]);
      if (url.includes('id=eq.00000000-0000-0000-0000-000000000000')) return jsonRes([]);
      if (url.includes('public_verified_tracks')) return jsonRes(relatedTracks);
      return jsonRes([]);
    },
    async () => {
      const seo = await buildRouteSeo(new URL(`https://lawaih.zainaxes.com/track/${trackId}`), {}, null);
      assert.ok(seo);
      assert.equal(seo.status, 200);
      assert.equal(seo.canonical, `https://lawaih.zainaxes.com/track/${trackId}`);
      assert.equal(Boolean(seo.noindex), false);
      assert.ok(seo.bodyHtml.includes('href="/naats"'), 'Track breadcrumb must link to valid /naats hub');
      assert.ok(!seo.bodyHtml.includes('href="/naat-sharif"'), 'Track breadcrumb must never link to 404 /naat-sharif');
      assert.ok(seo.bodyHtml.includes('Kalam-e-Raza Classics'), 'Track SSR must include collection metadata');
      assert.ok(seo.bodyHtml.includes('Ya Nabi Salam Alaika'), 'Track SSR must include related tracks');
      assert.ok(
        !seo.bodyHtml.includes('Lawaih is a 100% free, zero-ads Ahl-us-Sunnah wal-Jama'),
        'Track SSR must not repeat homepage boilerplate paragraph'
      );
      assert.ok(stripHtmlText(seo.bodyHtml).length >= 400, 'Track SSR must have >= 400 visible chars');

      const missing = await buildRouteSeo(
        new URL('https://lawaih.zainaxes.com/track/00000000-0000-0000-0000-000000000000'),
        {},
        null
      );
      assert.ok(missing);
      assert.equal(missing.status, 404);
      assert.equal(missing.noindex, true);
      assert.equal(missing.canonical, null);

      const badId = await buildRouteSeo(new URL('https://lawaih.zainaxes.com/track/not-a-uuid'), {}, null);
      assert.ok(badId);
      assert.equal(badId.status, 404);
      assert.equal(badId.noindex, true);
      assert.equal(badId.canonical, null);
    }
  );
});

test('buildRouteSeo /book/:id renders full bibliographic metadata, related books, and real 404s', async () => {
  const bookId = '7840a7f2-8d8b-4223-94e5-b6d67daf996b';
  const bookRow = {
    id: bookId,
    title: 'Al-Itqan fi Ulum al-Quran',
    native_title: 'الإتقان في علوم القرآن',
    author_name: 'Imam Jalaluddin al-Suyuti',
    author_slug: 'shaykh-jalaluddin-suyuti',
    author_era: 'Classical (9th/10th Century AH)',
    language: 'Arabic',
    category: 'Tafsir & Quranic Sciences',
    publisher: 'Dar al-Kutub al-Ilmiyyah',
    page_count: 842,
    file_size_mb: 18.4,
    description: 'Comprehensive encyclopedic work covering eighty branches of Quranic sciences and exegesis.',
    cover_url: 'https://lawaih.zainaxes.com/og-image.png',
    created_at: '2026-09-12T00:00:00Z',
  };
  const relatedBooks = [
    {
      id: '15bf16f5-7050-4084-bd94-3015a3341488',
      title: 'Tafsir al-Jalalayn',
      author_name: 'Imam Jalaluddin al-Suyuti',
      language: 'Arabic',
      category: 'Tafsir & Quranic Sciences',
    },
  ];

  await withMockedFetch(
    (url) => {
      if (url.includes(`id=eq.${bookId}`)) return jsonRes([bookRow]);
      if (url.includes('id=eq.00000000-0000-0000-0000-000000000000')) return jsonRes([]);
      if (url.includes('public_verified_books')) return jsonRes(relatedBooks);
      return jsonRes([]);
    },
    async () => {
      const seo = await buildRouteSeo(new URL(`https://lawaih.zainaxes.com/book/${bookId}`), {}, null);
      assert.ok(seo);
      assert.equal(seo.status, 200);
      assert.equal(seo.canonical, `https://lawaih.zainaxes.com/book/${bookId}`);
      assert.ok(seo.bodyHtml.includes('الإتقان في علوم القرآن'), 'Book SSR must include native title');
      assert.ok(seo.bodyHtml.includes('842'), 'Book SSR must include page count');
      assert.ok(seo.bodyHtml.includes('Tafsir al-Jalalayn'), 'Book SSR must include related books');
      assert.ok(stripHtmlText(seo.bodyHtml).length >= 400, 'Book SSR must have >= 400 visible chars');

      const missing = await buildRouteSeo(
        new URL('https://lawaih.zainaxes.com/book/00000000-0000-0000-0000-000000000000'),
        {},
        null
      );
      assert.ok(missing);
      assert.equal(missing.status, 404);
      assert.equal(missing.noindex, true);
      assert.equal(missing.canonical, null);
    }
  );
});

test('buildRouteSeo /scholar/:slug handles authors, reciters, dirty slugs (noindex), and 404s', async () => {
  await withMockedFetch(
    (url) => {
      if (url.includes('public_verified_reciters') && url.includes('slug=eq.shaykh-jalaluddin-suyuti')) {
        return jsonRes([]);
      }
      if (url.includes('public_verified_authors') && url.includes('slug=eq.shaykh-jalaluddin-suyuti')) {
        return jsonRes([
          {
            id: 'auth-1',
            name: 'Shaykh Jalaluddin al-Suyuti',
            slug: 'shaykh-jalaluddin-suyuti',
            era: 'Classical',
            bio: 'Master Sunni polymath, muhaddith, and mufassir of Cairo.',
          },
        ]);
      }
      if (
        url.includes('public_verified_books') &&
        (url.includes('author_id=eq.auth-1') || url.includes('author_slug=eq.shaykh-jalaluddin-suyuti'))
      ) {
        return jsonRes([
          {
            id: 'book-1',
            title: 'Tafsir al-Jalalayn',
            language: 'Arabic',
            category: 'Tafsir',
          },
        ]);
      }
      if (url.includes('public_verified_reciters') && url.includes('slug=eq.www-faizanenaat-com')) {
        return jsonRes([
          {
            id: 'rec-dirty',
            name: 'www.faizanenaat.com',
            slug: 'www-faizanenaat-com',
            bio: 'Verified Ahl-us-Sunnah scholar',
          },
        ]);
      }
      return jsonRes([]);
    },
    async () => {
      const authorSeo = await buildRouteSeo(
        new URL('https://lawaih.zainaxes.com/scholar/shaykh-jalaluddin-suyuti'),
        {},
        null
      );
      assert.ok(authorSeo);
      assert.equal(authorSeo.status, 200);
      assert.equal(Boolean(authorSeo.noindex), false);
      assert.equal(authorSeo.canonical, 'https://lawaih.zainaxes.com/scholar/shaykh-jalaluddin-suyuti');
      assert.ok(authorSeo.bodyHtml.includes('Tafsir al-Jalalayn'), 'Author scholar page must render published books');
      assert.ok(stripHtmlText(authorSeo.bodyHtml).length >= 400);

      const dirtySeo = await buildRouteSeo(
        new URL('https://lawaih.zainaxes.com/scholar/www-faizanenaat-com'),
        {},
        null
      );
      assert.ok(dirtySeo);
      assert.equal(dirtySeo.noindex, true, 'Dirty scraper slug must be marked noindex');
      assert.equal(dirtySeo.canonical, null, 'Dirty scraper slug must omit canonical');
    }
  );
});

test('buildCreatorRouteSeo produces rich SSR HTML for creator.lawaih.zainaxes.com/guide and public docs', () => {
  const creatorPaths = ['/guide', '/get-started', '/access', '/publishing', '/support'];
  for (const p of creatorPaths) {
    const seo = buildCreatorRouteSeo(new URL(`https://creator.lawaih.zainaxes.com${p}`));
    assert.ok(seo, `Expected buildCreatorRouteSeo for ${p}`);
    assert.equal(seo.status, 200);
    assert.equal(seo.noindex, false);
    assert.equal(seo.canonical, `https://creator.lawaih.zainaxes.com${p}`);
    assert.ok(seo.bodyHtml.includes('<h1'), `Creator ${p} must include <h1>`);
    assert.ok(stripHtmlText(seo.bodyHtml).length >= 400, `Creator ${p} must have >= 400 visible chars`);
    assert.ok(Array.isArray(seo.jsonLd) && seo.jsonLd.length >= 2, `Creator ${p} must emit structured JSON-LD`);
  }
});

test('injectSeoHtml deduplicates canonical/og:url/robots tags and static legal pages have valid assets', () => {
  const privacyHtml = fs.readFileSync(path.resolve('public/privacy.html'), 'utf8');
  const termsHtml = fs.readFileSync(path.resolve('public/terms.html'), 'utf8');

  for (const [label, html] of [
    ['privacy.html', privacyHtml],
    ['terms.html', termsHtml],
  ]) {
    assert.ok(!html.includes('/logo-512.png'), `${label} must not reference missing /logo-512.png`);
    assert.ok(html.includes('/pwa-512x512.png'), `${label} should use valid /pwa-512x512.png`);

    const injected = injectSeoHtml(html, {
      status: 200,
      title: `${label} · Lawaih`,
      description: 'Legal document on Lawaih.',
      canonical: `https://lawaih.zainaxes.com/${label.replace('.html', '')}`,
      noindex: false,
      ogType: 'website',
      ogImage: 'https://lawaih.zainaxes.com/og-image.png',
      jsonLd: { '@context': 'https://schema.org', '@type': 'WebPage', name: label },
    });

    const canonicalCount = (injected.match(/rel="canonical"/gi) || []).length;
    const ogUrlCount = (injected.match(/property="og:url"/gi) || []).length;
    const robotsCount = (injected.match(/name="robots"/gi) || []).length;
    assert.equal(canonicalCount, 1, `${label} must have exactly 1 canonical tag after injection, found ${canonicalCount}`);
    assert.equal(ogUrlCount, 1, `${label} must have exactly 1 og:url tag after injection, found ${ogUrlCount}`);
    assert.equal(robotsCount, 1, `${label} must have exactly 1 robots tag after injection, found ${robotsCount}`);
  }

  const noindexOut = injectSeoHtml(
    '<!DOCTYPE html><html><head><title>Old</title><link rel="canonical" href="https://lawaih.zainaxes.com/" /><meta name="robots" content="index, follow" /></head><body><div id="root"></div></body></html>',
    {
      status: 404,
      title: 'Not Found · Lawaih',
      description: 'Not found',
      canonical: 'https://lawaih.zainaxes.com/bad',
      noindex: true,
    }
  );
  assert.equal((noindexOut.match(/rel="canonical"/gi) || []).length, 0, '404/noindex must omit canonical');
  assert.ok(noindexOut.includes('content="noindex, follow"'), '404/noindex must emit noindex, follow');
});

test('clientSeo helpers normalize canonicals, preserve SSR on dynamic entity mount, and protect private routes', () => {
  assert.equal(normalizeCanonicalPath('/book/abc/'), '/book/abc');
  assert.equal(normalizeCanonicalPath('/t/10d097ee-03aa-442a-bcaf-6c07020c8bdf'), '/track/10d097ee-03aa-442a-bcaf-6c07020c8bdf');
  assert.equal(normalizeCanonicalPath('/listen'), '/');
  assert.equal(normalizeCanonicalPath('/player'), '/');
  assert.equal(normalizeCanonicalPath('/lamhat'), '/clips');
  assert.equal(normalizeCanonicalPath('/category/quran'), '/quran');
  assert.equal(normalizeCanonicalPath('/privacy-policy'), '/privacy');

  assert.equal(buildMainCanonicalUrl('/radios/'), 'https://lawaih.zainaxes.com/radios');
  assert.equal(buildMainCanonicalUrl('/t/abc'), 'https://lawaih.zainaxes.com/track/abc');

  assert.equal(isNoIndexRouteName('library', '/library'), true);
  assert.equal(isNoIndexRouteName('search', '/search'), true);
  assert.equal(isNoIndexRouteName('offline', '/offline'), true);
  assert.equal(isNoIndexRouteName('track', '/t/abc'), true);
  assert.equal(isNoIndexRouteName('track', '/track/abc'), false);
  assert.equal(isNoIndexRouteName('book', '/book/abc'), false);

  assert.equal(shouldDeferClientHeadUpdate('track', false), true);
  assert.equal(shouldDeferClientHeadUpdate('book', false), true);
  assert.equal(shouldDeferClientHeadUpdate('scholar', false), true);
  assert.equal(shouldDeferClientHeadUpdate('track', true), false);
  assert.equal(shouldDeferClientHeadUpdate('legal', false), false);

  assert.ok(getCategoryClientSeo('radios').title.includes('Haramain'));
  assert.ok(getCategoryClientSeo('radios').desc.includes('Masjid al-Haram'));

  assert.deepEqual(getCreatorPortalSeoState('/guide'), {
    canonical: 'https://creator.lawaih.zainaxes.com/guide',
    noindex: false,
  });
  assert.deepEqual(getCreatorPortalSeoState('/dashboard'), {
    canonical: null,
    noindex: true,
  });

  // Auto-onboarding interstitial must never block content routes or Googlebot/crawlers
  assert.equal(shouldSuppressAutoOnboarding('track', 'Mozilla/5.0 Chrome/120'), true);
  assert.equal(shouldSuppressAutoOnboarding('book', 'Mozilla/5.0 Chrome/120'), true);
  assert.equal(shouldSuppressAutoOnboarding('scholar', 'Mozilla/5.0 Chrome/120'), true);
  assert.equal(shouldSuppressAutoOnboarding('category', 'Mozilla/5.0 Chrome/120'), true);
  assert.equal(shouldSuppressAutoOnboarding('legal', 'Mozilla/5.0 Chrome/120'), true);
  assert.equal(
    shouldSuppressAutoOnboarding('home', 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)'),
    true
  );
  assert.equal(shouldSuppressAutoOnboarding('home', 'Mozilla/5.0 HeadlessChrome/120.0'), true);
  assert.equal(shouldSuppressAutoOnboarding('home', 'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/120.0'), false);
});
