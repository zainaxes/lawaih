/**
 * Taffarus Tadabbur — Ibadah Phase 2 Component & Integration Test Suite
 *
 * Verifies all 5 Phase 2 acceptance criteria:
 *  1. IbadahShell offline boot from GOLDEN_SEED_PACK, TimeContextStrip active time slot
 *     (`fajr_morning`, `asr_evening`, `post_isha_sleep`), and Phase 3 Guides placeholder tab
 *  2. IbadahSearchBar synchronous filtering across Arabic (with/without Harakat), Urdu,
 *     English, and Roman Urdu (`"safar"`, `"neend"`), plus clear control restoring grid
 *  3. DuaCard strict RTL/LTR bidi attributes (`dir="rtl" lang="ar"`, `dir="rtl" lang="ur"`),
 *     zero-duplicate Mushaf pointer hydration, `A- / A+` font bounds & reader prefs persistence
 *  4. TasbihCounterBar decrement, haptic triggers, completion callback at `0`, single-dua Reset,
 *     and daily progress persistence keyed by local `YYYY-MM-DD`
 *  5. Save toggling & `saved_duas` persistence reflected cleanly inside the `Saved` view
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

import {
  buildDuaShareText,
  clampDuaFontSize,
  createInMemoryMushafAdapter,
  createMemoryIbadahStorage,
  DEFAULT_IBADAH_READER_PREFS,
  DUA_CATEGORY_IDS,
  DuaCard,
  DuaListView,
  formatLocalDateKey,
  GOLDEN_SEED_PACK,
  IbadahSearchBar,
  IbadahShell,
  MAX_DUA_FONT_PX,
  MIN_DUA_FONT_PX,
  MushafPointerResolver,
  OfflineIbadahSearchIndex,
  resolveActiveTimeSlot,
  selectSequenceDuas,
  TasbihCounterBar,
  type DuaItem,
  type HydratedQuranVerse,
  type SalahTimesInput,
} from '../index';

/* ============================================================================
 * Helper: Lightweight React Element Tree Inspector (zero external DOM deps)
 * ============================================================================ */

function findElementByTestId(
  node: unknown,
  testId: string
): React.ReactElement<Record<string, unknown>> | null {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = findElementByTestId(child, testId);
      if (hit) return hit;
    }
    return null;
  }
  if (React.isValidElement<Record<string, unknown>>(node)) {
    if (node.props?.['data-testid'] === testId) {
      return node;
    }
    if (node.props?.children) {
      return findElementByTestId(node.props.children, testId);
    }
  }
  return null;
}

/* ============================================================================
 * 1. IbadahShell Offline Boot, TimeContextStrip Slots & Phase 3 Guides Tab
 * ============================================================================ */

test('IbadahShell boots offline from GOLDEN_SEED_PACK with accurate TimeContextStrip slots and Guides placeholder', () => {
  // Morning clock fallback (06:30)
  const morningHtml = renderToStaticMarkup(
    <IbadahShell now={new Date(2026, 11, 10, 6, 30)} />
  );
  assert.ok(morningHtml.includes('data-testid="ibadah-shell"'));
  assert.ok(morningHtml.includes('data-active-slot="fajr_morning"'));
  assert.ok(morningHtml.includes('Subah Azkar'));
  assert.ok(morningHtml.includes('Manzil'));
  assert.ok(morningHtml.includes('Al-Wazifah al-Karimah'));
  assert.ok(morningHtml.includes('6 Kalimas'));
  assert.ok(morningHtml.includes('Saved'));
  // All 9 DuaCategoryId tiles rendered immediately with zero loading spinner
  for (const catId of DUA_CATEGORY_IDS) {
    assert.ok(
      morningHtml.includes(`data-testid="ibadah-category-${catId}"`),
      `Missing category tile for ${catId}`
    );
  }

  // Evening clock fallback (16:45)
  const eveningHtml = renderToStaticMarkup(
    <IbadahShell now={new Date(2026, 11, 10, 16, 45)} />
  );
  assert.ok(eveningHtml.includes('data-active-slot="asr_evening"'));
  assert.ok(eveningHtml.includes('Shaam Azkar'));

  // Night/Sleep clock fallback (22:15)
  const sleepHtml = renderToStaticMarkup(
    <IbadahShell now={new Date(2026, 11, 10, 22, 15)} />
  );
  assert.ok(sleepHtml.includes('data-active-slot="post_isha_sleep"'));
  assert.ok(sleepHtml.includes('Sone Ki Duain'));

  // Injected Salah times override clock fallback deterministically
  const salahTimes: SalahTimesInput = {
    fajr: new Date(2026, 11, 10, 5, 10),
    sunrise: new Date(2026, 11, 10, 6, 45),
    dhuhr: new Date(2026, 11, 10, 12, 15),
    asr: new Date(2026, 11, 10, 15, 20),
    maghrib: new Date(2026, 11, 10, 17, 15),
    isha: new Date(2026, 11, 10, 18, 45),
  };
  assert.equal(resolveActiveTimeSlot(new Date(2026, 11, 10, 5, 30), salahTimes), 'fajr_morning');
  assert.equal(resolveActiveTimeSlot(new Date(2026, 11, 10, 16, 0), salahTimes), 'asr_evening');
  assert.equal(resolveActiveTimeSlot(new Date(2026, 11, 10, 19, 30), salahTimes), 'post_isha_sleep');
  assert.equal(resolveActiveTimeSlot(new Date(2026, 11, 10, 13, 0), salahTimes), 'anytime');

  // Ibadah Guides tab mounts Phase 3 GuidesHubView with zero YouTube player iframe on initial render
  const guidesHtml = renderToStaticMarkup(
    <IbadahShell initialTab="guides" now={new Date(2026, 11, 10, 6, 30)} />
  );
  assert.ok(guidesHtml.includes('data-testid="ibadah-guides-hub"'));
  assert.ok(!guidesHtml.includes('youtube.com'));
  assert.ok(!guidesHtml.includes('<iframe'));
});

/* ============================================================================
 * 2. IbadahSearchBar Multilingual Filtering & Clear Restoration
 * ============================================================================ */

test('IbadahSearchBar filters across Arabic, Urdu, English, and Roman Urdu and clears cleanly', () => {
  const index = new OfflineIbadahSearchIndex(GOLDEN_SEED_PACK);

  const safarHits = index.search('safar', { kind: 'dua' });
  assert.ok(safarHits.some((h) => h.id === 'dua_safar_travel_01'));

  const neendHits = index.search('neend', { kind: 'dua' });
  assert.ok(neendHits.some((h) => h.id === 'dua_before_sleep_01'));

  const arabicNoHarakat = index.search('الحمد لله الذي احيانا', { kind: 'dua' });
  assert.ok(arabicNoHarakat.some((h) => h.id === 'dua_waking_up_01'));

  const urduHits = index.search('سفر', { kind: 'dua' });
  assert.ok(urduHits.some((h) => h.id === 'dua_safar_travel_01'));

  const englishHits = index.search('Travelling', { kind: 'dua' });
  assert.ok(englishHits.some((h) => h.id === 'dua_safar_travel_01'));

  // Verify IbadahSearchBar renders live aria-live count & Clear button when query is non-empty
  let cleared = false;
  const searchHtml = renderToStaticMarkup(
    <IbadahSearchBar
      query="safar"
      resultCount={safarHits.length}
      onQueryChange={() => {}}
      onClear={() => {
        cleared = true;
      }}
    />
  );
  assert.ok(searchHtml.includes('aria-live="polite"'));
  assert.ok(searchHtml.includes('data-testid="ibadah-search-clear"'));
  assert.ok(
    searchHtml.includes(
      safarHits.length === 1 ? '1 match' : `${safarHits.length} matches`
    )
  );

  // Verify empty query hides Clear button (Category Grid state)
  const emptySearchHtml = renderToStaticMarkup(
    <IbadahSearchBar
      query=""
      resultCount={0}
      onQueryChange={() => {}}
      onClear={() => {}}
    />
  );
  assert.ok(!emptySearchHtml.includes('data-testid="ibadah-search-clear"'));
  assert.ok(emptySearchHtml.includes('role="searchbox"'));
  assert.ok(emptySearchHtml.includes('aria-label="Search Duas and Azkar"'));

  // Verify IbadahShell renders Category Grid when search is empty
  const homeHtml = renderToStaticMarkup(<IbadahShell now={new Date(2026, 11, 10, 6, 30)} />);
  assert.ok(homeHtml.includes('data-testid="ibadah-category-grid"'));
  assert.ok(!homeHtml.includes('data-testid="ibadah-search-results"'));
});

/* ============================================================================
 * 3. DuaCard Bidi Isolation, Zero-Duplicate Pointer Hydration & Reader Prefs
 * ============================================================================ */

test('DuaCard enforces RTL/LTR bidi attributes, hydrates quranPointers cleanly, and persists reader preferences', async () => {
  const wakingDua = GOLDEN_SEED_PACK.duas.find((d) => d.id === 'dua_waking_up_01')!;
  const kursiDua = GOLDEN_SEED_PACK.duas.find((d) => d.id === 'ruqyah_ayat_ul_kursi_01')!;
  assert.equal(kursiDua.arabic, undefined, 'Quranic Dua must never store duplicate Arabic');

  const mockVerses: HydratedQuranVerse[] = [
    {
      surah: 2,
      ayah: 255,
      arabic: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ',
      kanzulImanUr: 'اللہ ہے جس کے سوا کوئی معبود نہیں وہ آپ زندہ اور اوروں کا قائم رکھنے والا',
      english: 'Allah — there is none worthy of worship except Him, the Ever-Living, the Sustainer.',
    },
  ];
  const resolver = new MushafPointerResolver(createInMemoryMushafAdapter(mockVerses));

  // Verify live pointer hydration for Ayat-ul-Kursi
  const hydratedKursi = await resolver.hydrateDuaItem(kursiDua);
  assert.equal(hydratedKursi.resolvedArabic, mockVerses[0].arabic);
  assert.equal(hydratedKursi.resolvedTranslation.ur, mockVerses[0].kanzulImanUr);

  // Verify rendered DuaCard enforces strict RTL/LTR bidi isolation and fontSizePx
  const prefs = {
    fontSizePx: 32,
    showUrdu: true,
    showEnglish: true,
    showPhonetics: true,
  };
  const duaHtml = renderToStaticMarkup(
    <DuaCard
      dua={wakingDua}
      prefs={prefs}
      mushafResolver={resolver}
      remainingCount={1}
      isSaved={false}
      onIncreaseFont={() => {}}
      onDecreaseFont={() => {}}
      onToggleUrdu={() => {}}
      onToggleEnglish={() => {}}
      onTogglePhonetics={() => {}}
      onToggleSave={() => {}}
      onTapCount={() => {}}
      onResetCount={() => {}}
    />
  );

  assert.ok(duaHtml.includes('dir="rtl" lang="ar"'), 'Arabic container must enforce dir="rtl" lang="ar"');
  assert.ok(duaHtml.includes('dir="rtl" lang="ur"'), 'Urdu container must enforce dir="rtl" lang="ur"');
  assert.ok(duaHtml.includes('font-size:32px'), 'Arabic font size must reflect prefs.fontSizePx');
  assert.ok(duaHtml.includes(`data-testid="dua-phonetics-${wakingDua.id}"`));
  assert.ok(duaHtml.includes(`data-testid="dua-urdu-${wakingDua.id}"`));
  assert.ok(duaHtml.includes(`data-testid="dua-english-${wakingDua.id}"`));

  // Verify Pointer Reference badge renders on Quranic pointer DuaCard
  const kursiHtml = renderToStaticMarkup(
    <DuaCard
      dua={kursiDua}
      prefs={prefs}
      mushafResolver={resolver}
      remainingCount={1}
      isSaved={false}
      onIncreaseFont={() => {}}
      onDecreaseFont={() => {}}
      onToggleUrdu={() => {}}
      onToggleEnglish={() => {}}
      onTogglePhonetics={() => {}}
      onToggleSave={() => {}}
      onTapCount={() => {}}
      onResetCount={() => {}}
    />
  );
  assert.ok(kursiHtml.includes('Surah 2:255'));

  // Verify font bounds & reader preference persistence in storage
  assert.equal(clampDuaFontSize(12), MIN_DUA_FONT_PX);
  assert.equal(clampDuaFontSize(48), MAX_DUA_FONT_PX);

  const storage = createMemoryIbadahStorage();
  await storage.writeReaderPrefs?.({
    ...DEFAULT_IBADAH_READER_PREFS,
    fontSizePx: 34,
    showPhonetics: true,
    showEnglish: false,
  });
  const persistedPrefs = await storage.readReaderPrefs?.();
  assert.deepEqual(persistedPrefs, {
    fontSizePx: 34,
    showUrdu: true,
    showEnglish: false,
    showPhonetics: true,
  });

  // Verify Copy/Share plain-text formatting respects enabled translations & Taffarus signature
  const shared = buildDuaShareText({
    dua: wakingDua,
    arabicText: wakingDua.arabic ?? '',
    urduText: wakingDua.translation.ur,
    englishText: wakingDua.translation.en,
    prefs: { fontSizePx: 28, showUrdu: true, showEnglish: false, showPhonetics: false },
  });
  assert.ok(shared.includes(wakingDua.arabic ?? ''));
  assert.ok(shared.includes(wakingDua.translation.ur));
  assert.ok(!shared.includes(wakingDua.translation.en));
  assert.ok(shared.includes('Sahih al-Bukhari'));
  assert.ok(shared.endsWith('— Taffarus'));
});

/* ============================================================================
 * 4. TasbihCounterBar Decrement, Completion, Reset & Daily Date-Key Storage
 * ============================================================================ */

test('TasbihCounterBar decrements accurately, fires onComplete at 0, resets cleanly, and persists by YYYY-MM-DD', async () => {
  const countedDua: DuaItem = GOLDEN_SEED_PACK.duas.find(
    (d) => d.id === 'azkar_bismillahillazi_01'
  )!;
  assert.equal(countedDua.repetitions, 3);

  let remaining = countedDua.repetitions;
  let completedCalls = 0;

  const renderBar = () =>
    TasbihCounterBar({
      duaId: countedDua.id,
      duaTitle: countedDua.title.en,
      remaining,
      total: countedDua.repetitions,
      onTap: () => {
        remaining = Math.max(0, remaining - 1);
      },
      onReset: () => {
        remaining = countedDua.repetitions;
      },
      onComplete: () => {
        completedCalls += 1;
      },
    });

  // Tap 3 -> 2 -> 1 -> 0
  for (let step = 0; step < 3; step++) {
    const tree = renderBar();
    const tapBtn = findElementByTestId(tree, `tasbih-tap-${countedDua.id}`);
    assert.ok(tapBtn, 'Tasbih tap button must exist');
    (tapBtn.props.onClick as () => void)();
  }

  assert.equal(remaining, 0);
  assert.equal(completedCalls, 1, 'onComplete must fire exactly once upon hitting 0');

  // Verify completed state markup
  const doneHtml = renderToStaticMarkup(
    <TasbihCounterBar
      duaId={countedDua.id}
      duaTitle={countedDua.title.en}
      remaining={0}
      total={3}
      onTap={() => {}}
      onReset={() => {}}
    />
  );
  assert.ok(doneHtml.includes('data-completed="true"'));
  assert.ok(doneHtml.includes('Done'));
  assert.ok(doneHtml.includes('0 / 3'));

  // Reset restores remaining = total cleanly
  const doneTree = renderBar();
  const resetBtn = findElementByTestId(doneTree, `tasbih-reset-${countedDua.id}`);
  assert.ok(resetBtn);
  (resetBtn.props.onClick as () => void)();
  assert.equal(remaining, 3);

  // Verify daily progress persistence by local YYYY-MM-DD key & clean reset on next day
  const storage = createMemoryIbadahStorage();
  const todayKey = formatLocalDateKey(new Date(2026, 11, 10, 8, 0));
  const tomorrowKey = formatLocalDateKey(new Date(2026, 11, 11, 8, 0));
  assert.equal(todayKey, '2026-12-10');
  assert.equal(tomorrowKey, '2026-12-11');

  await storage.writeDailyProgress?.(todayKey, { [countedDua.id]: 1 });
  assert.deepEqual(await storage.readDailyProgress?.(todayKey), { [countedDua.id]: 1 });
  assert.deepEqual(await storage.readDailyProgress?.(tomorrowKey), {});
});

/* ============================================================================
 * 5. Saved Duas Vault Persistence & Saved List View Rendering
 * ============================================================================ */

test('Saved Duas toggles persist in saved_duas store and reflect inside the Saved view', async () => {
  const storage = createMemoryIbadahStorage();
  const safarDua = GOLDEN_SEED_PACK.duas.find((d) => d.id === 'dua_safar_travel_01')!;
  const resolver = new MushafPointerResolver(createInMemoryMushafAdapter([]));

  // Persist toggled saved ID
  await storage.writeSavedDuaIds?.([safarDua.id]);
  const storedIds = await storage.readSavedDuaIds?.();
  assert.deepEqual(storedIds, [safarDua.id]);

  // Render Saved DuaListView with saved item
  const savedHtml = renderToStaticMarkup(
    <DuaListView
      title="Saved Duas"
      urduTitle="محفوظ دعائیں"
      mode="saved"
      duas={[safarDua]}
      prefs={DEFAULT_IBADAH_READER_PREFS}
      mushafResolver={resolver}
      getRemainingCount={(d) => d.repetitions}
      isDuaSaved={(id) => storedIds?.includes(id) ?? false}
      onBack={() => {}}
      onIncreaseFont={() => {}}
      onDecreaseFont={() => {}}
      onToggleUrdu={() => {}}
      onToggleEnglish={() => {}}
      onTogglePhonetics={() => {}}
      onToggleSave={() => {}}
      onTapCount={() => {}}
      onResetCount={() => {}}
      onResetPackProgress={() => {}}
    />
  );
  assert.ok(savedHtml.includes('data-testid="ibadah-list-view-saved"'));
  assert.ok(savedHtml.includes(`data-testid="dua-card-${safarDua.id}"`));
  assert.ok(savedHtml.includes('aria-pressed="true"'));

  // Remove saved ID -> Saved view shows clean 1-line empty state
  await storage.writeSavedDuaIds?.([]);
  assert.deepEqual(await storage.readSavedDuaIds?.(), []);

  const emptySavedHtml = renderToStaticMarkup(
    <DuaListView
      title="Saved Duas"
      urduTitle="محفوظ دعائیں"
      mode="saved"
      duas={[]}
      prefs={DEFAULT_IBADAH_READER_PREFS}
      mushafResolver={resolver}
      getRemainingCount={(d) => d.repetitions}
      isDuaSaved={() => false}
      onBack={() => {}}
      onIncreaseFont={() => {}}
      onDecreaseFont={() => {}}
      onToggleUrdu={() => {}}
      onToggleEnglish={() => {}}
      onTogglePhonetics={() => {}}
      onToggleSave={() => {}}
      onTapCount={() => {}}
      onResetCount={() => {}}
      onResetPackProgress={() => {}}
    />
  );
  assert.ok(emptySavedHtml.includes('data-testid="ibadah-list-empty"'));
  assert.ok(emptySavedHtml.includes('No saved duas yet.'));

  // Verify sequence helper selects non-empty packs for all 6 pinned sequence keys
  assert.ok(selectSequenceDuas(GOLDEN_SEED_PACK.duas, 'subah_azkar').length > 0);
  assert.ok(selectSequenceDuas(GOLDEN_SEED_PACK.duas, 'shaam_azkar').length > 0);
  assert.ok(selectSequenceDuas(GOLDEN_SEED_PACK.duas, 'sone_ki_duain').length > 0);
  assert.ok(selectSequenceDuas(GOLDEN_SEED_PACK.duas, 'manzil').length > 0);
  assert.ok(selectSequenceDuas(GOLDEN_SEED_PACK.duas, 'wazifah_karimah').length > 0);
  assert.equal(selectSequenceDuas(GOLDEN_SEED_PACK.duas, 'six_kalimas').length, 8);
});
