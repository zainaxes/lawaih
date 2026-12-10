import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { parseTadabburHubRoute } from '../src/modules/tadabbur/hub/routeParser';
import {
  detectClientHadithCitation,
  formatClassicalGradingLabel,
  formatHadithCitation,
} from '../src/modules/tadabbur/hadith/types';
import {
  buildFallbackHadithMeta,
  findFallbackHadithById,
  getFallbackBookChapters,
  getFallbackChapterEntries,
  searchFallbackHadith,
} from '../src/modules/tadabbur/hadith/hadithFallbackCatalog';

describe('Tadabbur Phase 5 — Hadith Sanctuary Routing, Classical Grading Guard & 3-Portion Catalog', () => {
  it('parses /hadith, /hadith/book/:slug, /hadith/book/:slug/chapter/:id, and /hadith/:slug/:num routes cleanly', () => {
    assert.deepEqual(parseTadabburHubRoute('/hadith'), {
      kind: 'hadith',
      bookSlug: undefined,
      hadithNumber: undefined,
    });

    assert.deepEqual(parseTadabburHubRoute('/hadith/book/sahih-bukhari'), {
      kind: 'hadith_book',
      bookSlug: 'sahih-bukhari',
    });

    assert.deepEqual(
      parseTadabburHubRoute('/hadith/book/sahih-bukhari/chapter/sahih-bukhari-ch-1'),
      {
        kind: 'hadith_chapter',
        bookSlug: 'sahih-bukhari',
        chapterId: 'sahih-bukhari-ch-1',
      }
    );

    assert.deepEqual(parseTadabburHubRoute('/hadith/sahih-bukhari/1'), {
      kind: 'hadith',
      bookSlug: 'sahih-bukhari',
      hadithNumber: '1',
    });

    assert.deepEqual(
      parseTadabburHubRoute('/hadith/sahih-bukhari/1', '?returnTo=%2Fhadith%3Fq%3Dbukhari%2B1'),
      {
        kind: 'hadith',
        bookSlug: 'sahih-bukhari',
        hadithNumber: '1',
        returnTo: '/hadith?q=bukhari+1',
      }
    );
  });

  it('enforces Classical Sunni grading guard and strips denylisted modern graders', () => {
    assert.equal(
      formatClassicalGradingLabel({
        classical_grade: 'Sahih',
        classical_grader: 'Sahihayn Consensus',
      }),
      'Sahih · Sahihayn Consensus'
    );
    assert.equal(
      formatClassicalGradingLabel({
        classical_grade: 'Hasan',
        classical_grader: 'Imam al-Tirmidhi',
      }),
      'Hasan · Imam al-Tirmidhi'
    );
    assert.equal(
      formatClassicalGradingLabel({
        classical_grade: null,
        classical_grader: null,
      }),
      null
    );
    assert.equal(
      formatClassicalGradingLabel({
        classical_grade: 'Sahih',
        classical_grader: 'Al-Albani',
      }),
      null
    );
    assert.equal(
      formatClassicalGradingLabel({
        classical_grade: 'Hasan',
        classical_grader: 'Zubair Ali Zai (Darussalam)',
      }),
      null
    );
  });

  it('matches exact Hadith citations (bukhari 1 -> Rank #1), Urdu, Roman Urdu, and 3-portion structure', () => {
    const meta = buildFallbackHadithMeta();
    assert.equal(meta.portion1_topics.length, 4);
    assert.equal(meta.portion2_topics.length, 8);
    assert.equal(meta.books.length, 6);
    assert.equal(meta.books.filter((b) => b.is_published).length, 2);
    assert.equal(meta.books.filter((b) => !b.is_published).length, 4);
    assert.ok(meta.featured_foundations.length >= 3);

    // Exact citation fast-path
    assert.deepEqual(detectClientHadithCitation('bukhari 1'), {
      book_slug: 'sahih-bukhari',
      hadith_number_int: 1,
    });
    const bukhari1 = searchFallbackHadith({ query: 'bukhari 1' });
    assert.equal(bukhari1.exact_citation_matched, true);
    assert.equal(bukhari1.results[0]?.id, 'sahih-bukhari:1');
    assert.equal(formatHadithCitation(bukhari1.results[0]), 'Sahih al-Bukhari · Hadith #1');

    // Roman Urdu & Urdu search
    const romanUrdu = searchFallbackHadith({ query: 'ishq e rasool' });
    assert.ok(romanUrdu.results.length >= 1);
    assert.equal(romanUrdu.results[0]?.id, 'sahih-bukhari:15');

    const urdu = searchFallbackHadith({ query: 'والدین' });
    assert.ok(urdu.results.length >= 1);

    // Portion 1 & Portion 2 filtering
    const p1 = searchFallbackHadith({
      portion_tag: 'aqeedah_foundations',
      topic_slug: 'azmat-e-mustafa',
    });
    assert.ok(p1.results.length >= 1);
    assert.ok(p1.results.every((r) => r.portion_tag === 'aqeedah_foundations'));

    // Chapter & deep-link lookup
    const bookCh = getFallbackBookChapters('sahih-bukhari');
    assert.ok(bookCh && bookCh.chapters.length >= 5);
    const chEntries = getFallbackChapterEntries('sahih-bukhari', 'sahih-bukhari-ch-1');
    assert.ok(chEntries && chEntries.results[0]?.id === 'sahih-bukhari:1');
    assert.ok(findFallbackHadithById('sahih-muslim:2564'));
  });
});
