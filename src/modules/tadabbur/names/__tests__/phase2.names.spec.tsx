/**
 * Taffarus Tadabbur — Feature #4: Massive Baby Names Library (Phase 2 Test Suite)
 *
 * Verifies all 6 Phase 2 acceptance criteria:
 *  1. NamesShell boots offline from goldenSeedNames, displays all 5 Historical Tiers in exact
 *     priority order, Historical Roles (Scholars, Commanders, Traders), and Regional Origins
 *     (Arabic, Turkish, Persian / Urdu, Central Asian & Global)
 *  2. Filtering by Commanders & Leaders returns Khalid, Tariq, Salahuddin; filtering by Turkish
 *     returns Ertugrul, Osman, Ayla
 *  3. Switching All | Boys | Girls updates visible results immediately across tier views & search queries
 *  4. Searching "patience" (meaning) or "ذوالقرنین" (Urdu) returns exact offline matches in <16ms
 *  5. NameDetailSheet renders strict dir="rtl" lang="ar" on Arabic, dir="rtl" lang="ur" on Urdu,
 *     phonetics, clickable Darul Ifta Verified citation link, and working Shortlist + Share Name
 *  6. Shortlist separates Boy & Girl saved names inside ShortlistSheet (`Boys (1)` / `Girls (1)`),
 *     formats family Share Shortlist text, and persists across remount
 */

import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  GOLDEN_NAMES_CORE_PACK,
  GOLDEN_SEED_NAMES,
  HISTORICAL_TIER_DISCOVERY_ORDER,
  NameDetailSheet,
  NamesHybridService,
  NamesShell,
  ShortlistSheet,
  buildShareNameText,
  buildShareShortlistText,
  clearSingleNamesFilter,
  computeOfflineBrowseResults,
  createInitialNamesFilterState,
  createMemoryNamesStorage,
  hasActiveNamesFilter,
  mergeRemoteNameEntries,
  type NameEntry,
} from '../index';

describe('Feature #4 Phase 2 — Acceptance Test 1: NamesShell Offline Boot & Discovery Rails', () => {
  it('renders all 5 Historical Tiers in exact priority order, Roles, Regional Origins, and Quick Refiners offline', () => {
    const html = renderToStaticMarkup(
      React.createElement(NamesShell, {
        isOnline: false,
        seedPack: GOLDEN_NAMES_CORE_PACK,
      })
    );

    // Top 3-tab segmented switcher + EN|اردو toggle + Shortlist badge
    assert.ok(html.includes('data-testid="names-tab-browse"'));
    assert.ok(html.includes('data-testid="names-tab-alphabet"'));
    assert.ok(html.includes('data-testid="names-tab-ahkam"'));
    assert.ok(html.includes('data-testid="names-lang-toggle"'));
    assert.ok(html.includes('data-testid="names-shortlist-btn"'));

    // Sticky search bar + All | Boys | Girls pill strip
    assert.ok(html.includes('Search name, Arabic, Urdu, or meaning...'));
    assert.ok(html.includes('data-testid="gender-pill-all"'));
    assert.ok(html.includes('data-testid="gender-pill-boy"'));
    assert.ok(html.includes('data-testid="gender-pill-girl"'));
    assert.ok(html.includes('لڑکے'));
    assert.ok(html.includes('لڑکیاں'));

    // Exact priority order of the 5 Historical Tiers
    assert.deepEqual(
      HISTORICAL_TIER_DISCOVERY_ORDER.map((t) => t.id),
      ['anbiya', 'righteous_pre_islam', 'ashab', 'awliya', 'complete_library']
    );

    const idxAnbiya = html.indexOf('data-testid="tier-card-anbiya"');
    const idxRighteous = html.indexOf('data-testid="tier-card-righteous_pre_islam"');
    const idxAshab = html.indexOf('data-testid="tier-card-ashab"');
    const idxAwliya = html.indexOf('data-testid="tier-card-awliya"');
    const idxLibrary = html.indexOf('data-testid="tier-card-complete_library"');

    assert.ok(idxAnbiya > 0 && idxAnbiya < idxRighteous);
    assert.ok(idxRighteous < idxAshab);
    assert.ok(idxAshab < idxAwliya);
    assert.ok(idxAwliya < idxLibrary);

    assert.ok(html.includes('Anbiya'));
    assert.ok(html.includes('عليه السلام'));
    assert.ok(html.includes('Righteous Before Prophet ﷺ'));
    assert.ok(html.includes('Ashab'));
    assert.ok(html.includes('Awliya Allah'));
    assert.ok(html.includes('Complete A–Z &amp; ا–ی Library'));

    // Historical Roles
    assert.ok(html.includes('Scholars &amp; Muhaddithin'));
    assert.ok(html.includes('Commanders &amp; Leaders'));
    assert.ok(html.includes('Pious Traders'));

    // Regional Origins
    assert.ok(html.includes('data-testid="origin-chip-arabic"'));
    assert.ok(html.includes('data-testid="origin-chip-turkish"'));
    assert.ok(html.includes('data-testid="origin-chip-persian_urdu"'));
    assert.ok(html.includes('data-testid="origin-chip-central_asian_global"'));
    assert.ok(html.includes('عربی'));
    assert.ok(html.includes('ترکی'));
    assert.ok(html.includes('فارسی/اردو'));

    // Quick Refiners
    assert.ok(html.includes('data-testid="refiner-quranic"'));
    assert.ok(html.includes('data-testid="refiner-verified"'));
    assert.ok(html.includes('data-testid="refiner-short"'));
    assert.ok(html.includes('data-testid="refiner-compound"'));

    // Phase 3 mounted views for Tabs 2 & 3
    const alphabetHtml = renderToStaticMarkup(
      React.createElement(NamesShell, { initialTab: 'alphabet', isOnline: false })
    );
    assert.ok(alphabetHtml.includes('data-testid="alphabet-directory-view"'));

    const ahkamHtml = renderToStaticMarkup(
      React.createElement(NamesShell, { initialTab: 'ahkam', isOnline: false })
    );
    assert.ok(ahkamHtml.includes('data-testid="ahkam-aqiqah-view"'));
  });
});

describe('Feature #4 Phase 2 — Acceptance Test 2: Historical Role & Regional Origin Filters', () => {
  it('filters Commanders & Leaders to Khalid, Tariq, Salahuddin and renders active filter strip', () => {
    const commandersFilter = createInitialNamesFilterState({ roleTag: 'commander_leader' });
    assert.equal(hasActiveNamesFilter(commandersFilter), true);

    const { items } = computeOfflineBrowseResults(GOLDEN_SEED_NAMES, commandersFilter);
    assert.ok(items.length >= 3);
    assert.ok(items.every((n) => n.roleTag === 'commander_leader'));

    const names = new Set(items.map((n) => n.english));
    assert.ok(names.has('Khalid'));
    assert.ok(names.has('Tariq'));
    assert.ok(names.has('Salahuddin'));

    const html = renderToStaticMarkup(
      React.createElement(NamesShell, {
        isOnline: false,
        initialFilters: { roleTag: 'commander_leader' },
      })
    );
    assert.ok(html.includes('data-testid="names-results-list"'));
    assert.ok(html.includes('data-testid="remove-filter-roleTag"'));
    assert.ok(html.includes('data-testid="clear-all-filters-btn"'));
    assert.ok(html.includes('Khalid'));
    assert.ok(html.includes('Tariq'));
    assert.ok(html.includes('Salahuddin'));
  });

  it('filters Turkish origin to audited Turkish-origin entries (Ertugrul, Osman, Ayla)', () => {
    const turkishFilter = createInitialNamesFilterState({ origin: 'turkish' });
    const { items } = computeOfflineBrowseResults(GOLDEN_SEED_NAMES, turkishFilter);
    assert.ok(items.length >= 3);
    assert.ok(items.every((n) => n.origin === 'turkish'));

    const names = new Set(items.map((n) => n.english));
    assert.ok(names.has('Ertugrul'));
    assert.ok(names.has('Osman'));
    assert.ok(names.has('Ayla'));

    const html = renderToStaticMarkup(
      React.createElement(NamesShell, {
        isOnline: false,
        initialFilters: { origin: 'turkish' },
      })
    );
    assert.ok(html.includes('Ertugrul'));
    assert.ok(html.includes('Osman'));
    assert.ok(html.includes('Ayla'));
    assert.ok(!html.includes('data-testid="name-row-boy_muhammad"'));

    // Also verify Central Asian & Global grouped origin + Muhammad/Abdul compound refiner + single filter clear
    const centralGlobal = computeOfflineBrowseResults(
      GOLDEN_SEED_NAMES,
      createInitialNamesFilterState({ origin: 'central_asian_global' })
    );
    assert.ok(centralGlobal.items.some((n) => n.english === 'Salahuddin'));
    assert.ok(centralGlobal.items.some((n) => n.english === 'Aisyah'));

    const compound = computeOfflineBrowseResults(
      GOLDEN_SEED_NAMES,
      createInitialNamesFilterState({ compoundPrefix: true })
    );
    assert.ok(compound.items.some((n) => n.id === 'boy_muhammad'));
    assert.ok(compound.items.some((n) => n.id === 'boy_abdur_rahman_bin_awf'));

    const cleared = clearSingleNamesFilter(turkishFilter, 'origin');
    assert.equal(hasActiveNamesFilter(cleared), false);
  });
});

describe('Feature #4 Phase 2 — Acceptance Test 3: All | Boys | Girls Gender Switching', () => {
  it('updates visible results immediately across both tier views and search queries', () => {
    // Tier view: Righteous Before Prophet ﷺ contains both Boys (Zulqarnain, Luqman, Khizr) & Girls (Maryam, Asiya)
    const tierAll = computeOfflineBrowseResults(
      GOLDEN_SEED_NAMES,
      createInitialNamesFilterState({ tier: 'righteous_pre_islam', gender: 'all' })
    ).items;
    const tierBoys = computeOfflineBrowseResults(
      GOLDEN_SEED_NAMES,
      createInitialNamesFilterState({ tier: 'righteous_pre_islam', gender: 'boy' })
    ).items;
    const tierGirls = computeOfflineBrowseResults(
      GOLDEN_SEED_NAMES,
      createInitialNamesFilterState({ tier: 'righteous_pre_islam', gender: 'girl' })
    ).items;

    assert.equal(tierBoys.length + tierGirls.length, tierAll.length);
    assert.ok(tierBoys.length > 0 && tierBoys.every((n) => n.gender === 'boy'));
    assert.ok(tierGirls.length > 0 && tierGirls.every((n) => n.gender === 'girl'));

    // Search view: "a" matches both boys & girls; switching gender updates rendered DOM immediately
    const boysSearchHtml = renderToStaticMarkup(
      React.createElement(NamesShell, {
        isOnline: false,
        initialFilters: { query: 'a', gender: 'boy' },
      })
    );
    const girlsSearchHtml = renderToStaticMarkup(
      React.createElement(NamesShell, {
        isOnline: false,
        initialFilters: { query: 'a', gender: 'girl' },
      })
    );

    assert.ok(boysSearchHtml.includes('data-gender="boy"'));
    assert.ok(!boysSearchHtml.includes('data-gender="girl"'));
    assert.ok(girlsSearchHtml.includes('data-gender="girl"'));
    assert.ok(!girlsSearchHtml.includes('data-gender="boy"'));
  });
});

describe('Feature #4 Phase 2 — Acceptance Test 4: <16ms Meaning & Urdu Search Offline', () => {
  it('returns exact offline matches for "patience" and "ذوالقرنین" in <16ms with offline indicator', () => {
    const patience = computeOfflineBrowseResults(
      GOLDEN_SEED_NAMES,
      createInitialNamesFilterState({ query: 'patience' })
    );
    assert.ok(patience.elapsedMs < 16, `Expected <16ms, got ${patience.elapsedMs.toFixed(2)}ms`);
    const patienceIds = new Set(patience.items.map((n) => n.id));
    assert.ok(patienceIds.has('boy_sabir'));
    assert.ok(patienceIds.has('boy_ayyub'));

    const zulqarnain = computeOfflineBrowseResults(
      GOLDEN_SEED_NAMES,
      createInitialNamesFilterState({ query: 'ذوالقرنین' })
    );
    assert.ok(zulqarnain.elapsedMs < 16, `Expected <16ms, got ${zulqarnain.elapsedMs.toFixed(2)}ms`);
    assert.equal(zulqarnain.items.length, 1);
    assert.equal(zulqarnain.items[0].id, 'boy_zulqarnain');

    const html = renderToStaticMarkup(
      React.createElement(NamesShell, {
        isOnline: false,
        initialFilters: { query: 'ذوالقرنین' },
      })
    );
    assert.ok(html.includes('Zulqarnain'));
    assert.ok(html.includes('Zul-qar-nain'));
    assert.ok(html.includes('Showing offline core matches'));

    // Also verify hybrid remote deduplication keeps canonical IDs unique without flicker
    const merged = mergeRemoteNameEntries(
      zulqarnain.items,
      [zulqarnain.items[0]],
      createInitialNamesFilterState({ query: 'ذوالقرنین' })
    );
    assert.equal(merged.length, 1);
  });
});

describe('Feature #4 Phase 2 — Acceptance Test 5: NameDetailSheet Bidi, Citation, Shortlist & Share', () => {
  it('renders strict dir="rtl" lang="ar" on Arabic, dir="rtl" lang="ur" on Urdu, phonetics, citation link, and share formatting', () => {
    const maryam = GOLDEN_SEED_NAMES.find((n) => n.id === 'girl_maryam')!;
    assert.ok(maryam);

    const html = renderToStaticMarkup(
      React.createElement(NameDetailSheet, {
        entry: maryam,
        isShortlisted: false,
        onClose: () => {},
        onToggleShortlist: () => {},
      })
    );

    assert.ok(html.includes('data-testid="name-detail-sheet"'));
    // Strict bidi isolation on Arabic and Urdu
    assert.match(html, /data-testid="detail-arabic"[^>]*dir="rtl"[^>]*lang="ar"|dir="rtl"[^>]*lang="ar"[^>]*data-testid="detail-arabic"/);
    assert.match(html, /data-testid="detail-urdu"[^>]*dir="rtl"[^>]*lang="ur"|dir="rtl"[^>]*lang="ur"[^>]*data-testid="detail-urdu"/);
    assert.ok(html.includes('Maryam'));
    assert.ok(html.includes('Mar-yam'));
    assert.ok(html.includes('Quranic (Surah Maryam 19:16)'));
    assert.ok(html.includes('data-testid="detail-verified-link"'));
    assert.ok(html.includes('Darul Ifta Verified'));
    assert.ok(html.includes('data-testid="detail-meaning-en"'));
    assert.ok(html.includes('data-testid="detail-meaning-ur"'));
    assert.ok(html.includes('data-testid="detail-historical-block"'));
    assert.ok(html.includes('Add to Shortlist'));
    assert.ok(html.includes('Share Name'));

    // Shortlisted toggled state label
    const savedHtml = renderToStaticMarkup(
      React.createElement(NameDetailSheet, {
        entry: maryam,
        isShortlisted: true,
        onClose: () => {},
        onToggleShortlist: () => {},
      })
    );
    assert.ok(savedHtml.includes('Shortlisted'));

    // Share Name formatted payload includes Arabic, Urdu, English, Phonetics, Meaning, and — Taffarus
    const shareText = buildShareNameText(maryam);
    assert.ok(shareText.includes(maryam.arabic));
    assert.ok(shareText.includes(maryam.urdu));
    assert.ok(shareText.includes(maryam.english));
    assert.ok(shareText.includes(maryam.phonetic));
    assert.ok(shareText.includes(maryam.meaning.en));
    assert.ok(shareText.includes(maryam.meaning.ur));
    assert.ok(shareText.includes('— Taffarus'));
  });
});

describe('Feature #4 Phase 2 — Acceptance Test 6: Shortlist Boys/Girls Separation & Persistence', () => {
  it('separates Boy and Girl saved names inside ShortlistSheet (`Boys (1)` / `Girls (1)`) and persists across remount', async () => {
    const storage = createMemoryNamesStorage();
    const boyEntry = GOLDEN_SEED_NAMES.find((n) => n.id === 'boy_khalid')!;
    const girlEntry = GOLDEN_SEED_NAMES.find((n) => n.id === 'girl_fatimah')!;

    // Session 1: Boot and save 1 Boy + 1 Girl
    const service1 = new NamesHybridService({
      storage,
      seedPack: GOLDEN_NAMES_CORE_PACK,
      isOnline: () => false,
    });
    await service1.bootOffline();
    await service1.toggleShortlist(boyEntry.gender, boyEntry.id);
    await service1.toggleShortlist(girlEntry.gender, girlEntry.id);

    // Session 2 (Remount): Fresh service reads persisted shortlist from the same storage
    const service2 = new NamesHybridService({
      storage,
      seedPack: GOLDEN_NAMES_CORE_PACK,
      isOnline: () => false,
    });
    await service2.bootOffline();
    const hydratedShortlist = await service2.getShortlist();
    const hydratedBoys = await service2.getShortlistedEntries('boy');
    const hydratedGirls = await service2.getShortlistedEntries('girl');

    assert.deepEqual(hydratedShortlist.boy, ['boy_khalid']);
    assert.deepEqual(hydratedShortlist.girl, ['girl_fatimah']);
    assert.equal(hydratedBoys.length, 1);
    assert.equal(hydratedGirls.length, 1);

    // Render ShortlistSheet (Boys tab active)
    const boysSheetHtml = renderToStaticMarkup(
      React.createElement(ShortlistSheet, {
        isOpen: true,
        initialGenderTab: 'boy',
        boyEntries: hydratedBoys,
        girlEntries: hydratedGirls,
        lang: 'en',
        onClose: () => {},
        onSelectEntry: () => {},
        onRemoveEntry: () => {},
      })
    );
    assert.ok(boysSheetHtml.includes('Boys (1)'));
    assert.ok(boysSheetHtml.includes('Girls (1)'));
    assert.ok(boysSheetHtml.includes('data-testid="shortlist-row-boy_khalid"'));
    assert.ok(!boysSheetHtml.includes('data-testid="shortlist-row-girl_fatimah"'));
    assert.ok(boysSheetHtml.includes('Share Shortlist'));

    // Render ShortlistSheet (Girls tab active)
    const girlsSheetHtml = renderToStaticMarkup(
      React.createElement(ShortlistSheet, {
        isOpen: true,
        initialGenderTab: 'girl',
        boyEntries: hydratedBoys,
        girlEntries: hydratedGirls,
        lang: 'en',
        onClose: () => {},
        onSelectEntry: () => {},
        onRemoveEntry: () => {},
      })
    );
    assert.ok(girlsSheetHtml.includes('data-testid="shortlist-row-girl_fatimah"'));
    assert.ok(!girlsSheetHtml.includes('data-testid="shortlist-row-boy_khalid"'));

    // Render NamesShell with hydrated shortlist showing total count 2 in header badge
    const shellHtml = renderToStaticMarkup(
      React.createElement(NamesShell, {
        isOnline: false,
        initialShortlist: hydratedShortlist,
      })
    );
    assert.ok(shellHtml.includes('data-testid="names-shortlist-count">2<'));

    // Verify Share Shortlist formatted text
    const sharedBoysText = buildShareShortlistText(hydratedBoys as readonly NameEntry[], 'boy');
    assert.ok(sharedBoysText.includes('1. Khalid'));
    assert.ok(sharedBoysText.includes(boyEntry.meaning.en));
    assert.ok(sharedBoysText.includes('— Taffarus'));
  });
});
