import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseTadabburHubRoute, joinTadabburPath } from '../src/modules/tadabbur/hub/routeParser';
import {
  buildMasailPdfViewerRelativeUrl,
  classifyRulingTone,
  formatMasailCitationLabel,
  formatNormalizedBbox,
  parseNormalizedBbox,
  resolveSafeR2PdfUrl,
} from '../src/modules/tadabbur/masail/types';
import {
  buildFallbackMasailCategories,
  findFallbackMasailById,
  searchFallbackMasail,
} from '../src/modules/tadabbur/masail/masailFallbackCatalog';

describe('Tadabbur Phase 4 — Masail Routing, BBox, Safe R2 URL & Fallback Catalog', () => {
  it('parses /masail, /masail/:id, and /masail/book/:pdfId deep-link routes accurately', () => {
    assert.deepEqual(parseTadabburHubRoute('/masail'), {
      kind: 'masail',
      maslaId: undefined,
    });

    assert.deepEqual(parseTadabburHubRoute('/masail/bahar-e-shariat-en-v1-p304-m1'), {
      kind: 'masail',
      maslaId: 'bahar-e-shariat-en-v1-p304-m1',
    });

    const pdfRoute = parseTadabburHubRoute(
      '/masail/book/bahar-e-shariat-en-v1',
      '?page=316&endPage=317&bbox=0.08,0.18,0.92,0.44&overflowBbox=0.08,0.06,0.92,0.22&maslaId=bahar-e-shariat-en-v1-p304-m1&printedPage=304&bookTitle=Bahar-e-Shariat&r2Key=tadabbur/books/bahar-e-shariat-en/v1.pdf&returnTo=%2Fmasail%3Fq%3Dbleeding'
    );
    assert.equal(pdfRoute.kind, 'masail_pdf');
    if (pdfRoute.kind === 'masail_pdf') {
      assert.equal(pdfRoute.pdfId, 'bahar-e-shariat-en-v1');
      assert.equal(pdfRoute.page, 316);
      assert.equal(pdfRoute.endPage, 317);
      assert.equal(pdfRoute.bboxRaw, '0.08,0.18,0.92,0.44');
      assert.equal(pdfRoute.overflowBboxRaw, '0.08,0.06,0.92,0.22');
      assert.equal(pdfRoute.maslaId, 'bahar-e-shariat-en-v1-p304-m1');
      assert.equal(pdfRoute.printedPage, '304');
      assert.equal(pdfRoute.bookTitle, 'Bahar-e-Shariat');
      assert.equal(pdfRoute.r2Key, 'tadabbur/books/bahar-e-shariat-en/v1.pdf');
      assert.equal(pdfRoute.returnTo, '/masail?q=bleeding');
    }

    assert.equal(
      joinTadabburPath('/tadabbur', '/masail/book/bahar-e-shariat-en-v1?page=316'),
      '/tadabbur/masail/book/bahar-e-shariat-en-v1?page=316'
    );
  });

  it('validates and clamps normalized [0..1] bounding boxes and classifies ruling tones', () => {
    assert.deepEqual(parseNormalizedBbox('0.1,0.2,0.9,0.5'), [0.1, 0.2, 0.9, 0.5]);
    assert.deepEqual(parseNormalizedBbox([-0.2, 0.1, 1.5, 0.8]), [0, 0.1, 1, 0.8]);
    assert.equal(parseNormalizedBbox('0.8,0.5,0.2,0.9'), null);
    assert.equal(parseNormalizedBbox('not-a-bbox'), null);
    assert.equal(formatNormalizedBbox([0.123456, 0.2, 0.88888, 0.45]), '0.1235,0.2,0.8889,0.45');

    assert.equal(classifyRulingTone('Nullifies Wudu'), 'rose');
    assert.equal(classifyRulingTone('Breaks Fast (Qada Only)'), 'rose');
    assert.equal(classifyRulingTone('Wajib (Sajdah Sahw)'), 'amber');
    assert.equal(classifyRulingTone('Fard'), 'amber');
    assert.equal(classifyRulingTone('Permissible'), 'emerald');
  });

  it('constructs safe R2 PDF URLs and blocks traversal or external scheme injection', () => {
    const valid = resolveSafeR2PdfUrl(
      'bahar-e-shariat-en-v1',
      'tadabbur/books/bahar-e-shariat-en/bahar-e-shariat-en-v1.pdf',
      'https://pub-example.r2.dev'
    );
    assert.equal(
      valid,
      'https://pub-example.r2.dev/tadabbur/books/bahar-e-shariat-en/bahar-e-shariat-en-v1.pdf'
    );

    const traversalBlocked = resolveSafeR2PdfUrl(
      'bahar-e-shariat-en-v1',
      '../../etc/passwd.pdf',
      'https://pub-example.r2.dev'
    );
    assert.equal(
      traversalBlocked,
      'https://pub-example.r2.dev/tadabbur/books/bahar-e-shariat-en-v1.pdf'
    );

    const schemeBlocked = resolveSafeR2PdfUrl(
      'bahar-e-shariat-en-v1',
      'https://evil.example.com/phish.pdf',
      'https://pub-example.r2.dev'
    );
    assert.equal(
      schemeBlocked,
      'https://pub-example.r2.dev/tadabbur/books/bahar-e-shariat-en-v1.pdf'
    );
  });

  it('maintains exact 30x5 taxonomy (150 subcategories, 8 essential topics) and multilingual fallback search', () => {
    const categories = buildFallbackMasailCategories();
    assert.equal(categories.length, 30);

    let subCount = 0;
    let essentialCount = 0;
    for (const cat of categories) {
      assert.equal(cat.subcategories.length, 5, `${cat.slug} must have exactly 5 subcategories`);
      subCount += cat.subcategories.length;
      if (cat.is_essential_topic) essentialCount += 1;
    }
    assert.equal(subCount, 150);
    assert.equal(essentialCount, 8);

    const enSearch = searchFallbackMasail({ query: 'bleeding wudu' });
    assert.ok(enSearch.results.length >= 1);
    assert.equal(enSearch.match_confidence, 'EXACT');

    const romanUrduSearch = searchFallbackMasail({ query: 'roza' });
    assert.ok(romanUrduSearch.results.length >= 1);

    const urduSearch = searchFallbackMasail({ query: 'زکوٰۃ' });
    assert.ok(urduSearch.results.length >= 1);

    const sample = enSearch.results[0];
    assert.ok(formatMasailCitationLabel(sample).includes('p.'));
    assert.ok(findFallbackMasailById(sample.id));

    const pdfUrl = buildMasailPdfViewerRelativeUrl(sample, '/masail?q=bleeding');
    assert.ok(pdfUrl.startsWith('/masail/book/'));
    assert.ok(pdfUrl.includes('returnTo=%2Fmasail%3Fq%3Dbleeding'));
  });
});
