import test from 'node:test';
import assert from 'node:assert/strict';
import {
  paginateSurahAyahs,
  findPageIndexForAyah,
  getNextMushafLocation,
  getPrevMushafLocation,
  normalizeWordSelection,
  buildSelectionGuideContext,
  computeWordTimingWindows,
  resolveActiveWordIndex,
  resolveSeekTimeForWord,
  toArabicIndicDigits,
  isNonWordQuranMarker,
  tokenizeArabicWordsClean,
} from '../src/modules/tadabbur/mushafPagination';
import {
  VERIFIED_MASAIL_CORPUS,
  CURATED_SAHIHAYN_HADITHS,
  searchMasailEntries,
  searchHadithEntries,
} from '../src/modules/tadabbur/verifiedSunniCorpus';
import { TADABBUR_PALETTE } from '../src/modules/tadabbur/tadabburState';
import type { AyahRecord } from '../src/modules/tadabbur/types';

function makeMockAyah(surah: number, ayah: number, text: string): AyahRecord {
  const words = text.split(' ').map((w, i) => ({
    id: `${surah}:${ayah}:${i + 1}`,
    position: i + 1,
    text_uthmani: w,
    meaning_en: `en_${i + 1}`,
    meaning_ur: `ur_${i + 1}`,
  }));
  return {
    key: `${surah}:${ayah}`,
    surah,
    ayah,
    juz: 1,
    text_uthmani: text,
    words,
    translations: [
      {
        edition_id: 'ur.kanzuliman',
        language: 'ur',
        edition_label: 'Kanzul Iman (Urdu)',
        translator: 'Imam Ahmad Raza Khan',
        text: `Urdu translation ${surah}:${ayah}`,
        revision_id: 'v1',
      },
      {
        edition_id: 'en.ahmedraza',
        language: 'en',
        edition_label: 'Kanzul Iman (English)',
        translator: 'Imam Ahmad Raza Khan',
        text: `English translation ${surah}:${ayah}`,
        revision_id: 'v1',
      },
    ],
    commentaries: [],
    shan_e_nuzul: { disposition: 'incomplete_review' },
    revision_id: 'v1',
  };
}

test('Design system tokens strictly match dark matte black, light warm paper, and teal accent', () => {
  assert.equal(TADABBUR_PALETTE.dark.bg, '#0D0E0E');
  assert.equal(TADABBUR_PALETTE.dark.surface, '#141515');
  assert.equal(TADABBUR_PALETTE.dark.accent, '#14B8A6');
  assert.equal(TADABBUR_PALETTE.light.bg, '#FAF9F6');
  assert.equal(TADABBUR_PALETTE.light.surface, '#FFFFFF');
  assert.equal(TADABBUR_PALETTE.light.text, '#111212');
  assert.equal(TADABBUR_PALETTE.light.accent, '#14B8A6');
});

test('Mushaf pagination splits Surahs into balanced single pages and navigates across Surah boundaries', () => {
  const ayahs = Array.from({ length: 18 }, (_, i) =>
    makeMockAyah(2, i + 1, 'الم ذَٰلِكَ الْكِتَابُ لَا رَيْبَ فِيهِ هُدًى لِلْمُتَّقِينَ وَالَّذِينَ يُؤْمِنُونَ بِالْغَيْبِ')
  );
  const pages = paginateSurahAyahs(ayahs, 260, 5);
  assert.ok(pages.length >= 4, 'Should paginate into multiple book pages');
  assert.equal(pages[0].startAyah, 1);
  assert.equal(pages[pages.length - 1].endAyah, 18);

  const pageIdx = findPageIndexForAyah(pages, 10);
  assert.ok(pages[pageIdx].ayahs.some((a) => a.ayah === 10));

  // Cross-surah next & prev navigation
  assert.deepEqual(getNextMushafLocation(1, 0, 1), { surah: 2, pageIndex: 0 });
  assert.equal(getNextMushafLocation(114, 0, 1), null);
  assert.deepEqual(getPrevMushafLocation(2, 0), { surah: 1, pageIndex: 'last' });
  assert.equal(getPrevMushafLocation(1, 0), null);
});

test('Word-range selection supports single word, multi-word drag, and full Ayah with Guide context', () => {
  const ayah = makeMockAyah(1, 5, 'إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ');

  // Single word
  const single = normalizeWordSelection(ayah, 1, 1);
  assert.equal(single.isFullAyah, false);
  const singleCtx = buildSelectionGuideContext('Al-Fatihah', ayah, single, 'en');
  assert.equal(singleCtx.kind, 'quran_word');
  assert.equal(singleCtx.arabic, 'نَعْبُدُ');

  // Reversed multi-word drag (from index 2 back to 0)
  const phrase = normalizeWordSelection(ayah, 2, 0);
  assert.equal(phrase.startWordIdx, 0);
  assert.equal(phrase.endWordIdx, 2);
  const phraseCtx = buildSelectionGuideContext('Al-Fatihah', ayah, phrase, 'en');
  assert.equal(phraseCtx.kind, 'quran_phrase');
  assert.equal(phraseCtx.arabic, 'إِيَّاكَ نَعْبُدُ وَإِيَّاكَ');

  // Full Ayah
  const full = normalizeWordSelection(ayah, 0, 3);
  assert.equal(full.isFullAyah, true);
  const fullCtx = buildSelectionGuideContext('Al-Fatihah', ayah, full, 'ur');
  assert.equal(fullCtx.kind, 'quran_ayah');
  assert.equal(fullCtx.translation, 'Urdu translation 1:5');
});

test('Spoken-word timing resolves active word highlight and instant tap-to-seek timestamp', () => {
  const ayah = makeMockAyah(1, 2, 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ');
  const windows = computeWordTimingWindows(ayah.words, 4000);
  assert.equal(windows.length, 4);
  assert.equal(windows[0].startMs, 0);
  assert.equal(windows[3].endMs, 4000);

  assert.equal(resolveActiveWordIndex(windows, 0), 0);
  const seekWord2 = resolveSeekTimeForWord(windows, 2);
  assert.ok(seekWord2 > 0 && seekWord2 < 4000);
  assert.equal(resolveActiveWordIndex(windows, seekWord2 + 20), 2);
  assert.equal(toArabicIndicDigits(125), '١٢٥');
});

test('Verified Sunni Hadith and Bahar-e-Shariat Masail search works across English, Urdu, and Arabic', () => {
  const wuduResults = searchMasailEntries(VERIFIED_MASAIL_CORPUS, 'وضو', null);
  assert.ok(wuduResults.length >= 1);
  assert.ok(wuduResults[0].bookTitle.includes('Bahar-e-Shariat'));
  assert.ok(wuduResults[0].volume && wuduResults[0].part && wuduResults[0].page);

  const zakatResults = searchMasailEntries(VERIFIED_MASAIL_CORPUS, 'nisab', 'Zakat');
  assert.equal(zakatResults.length, 1);

  const hadithByNum = searchHadithEntries(CURATED_SAHIHAYN_HADITHS, '5027');
  assert.equal(hadithByNum.length, 1);
  assert.equal(hadithByNum[0].collection, 'bukhari');

  const hadithByArabic = searchHadithEntries(CURATED_SAHIHAYN_HADITHS, 'النيات');
  assert.equal(hadithByArabic.length, 1);
});

// ---------------------------------------------------------------------------
// Prompt 1 Tests: Unified Audio State Machine, Selection Scope & Study Tabs
// ---------------------------------------------------------------------------

import {
  buildPageWordIndex,
  buildSelectionRange,
  classifySelectionScope,
  composeSelectedPhraseTranslation,
  computeClampedWordSlice,
  computeScopedClipPlan,
  createInitialAudioMachineState,
  getSegmentByPosition,
  getSelectionAudioAction,
  getVisibleStudyTabs,
  transitionExplicitReset,
  transitionManualPause,
  transitionOnBlankSpaceDismiss,
  transitionOnSelectionStart,
  transitionScopedClipEnded,
  transitionToContinuousPlay,
  transitionToScopedClip,
  type RecitationCursor,
} from '../src/modules/tadabbur/mushafSelectionEngine';
import type { ReciterWordSegment } from '../src/modules/tadabbur/types';
import {
  buildExitFlushState,
  createDefaultReadingProgressState,
  createDefaultReminderPrefs,
  loadReadingProgressState,
  READING_PROGRESS_STORAGE_KEY,
  resolveStartupTarget,
  saveReadingProgressState,
  toggleExplicitStopAnchor,
  updateLastSelectionAnchor,
  updateLastViewedPageAnchor,
} from '../src/modules/tadabbur/progress/readingProgressStore';
import {
  AYAH_REMINDER_TEMPLATES,
  PAGE_REMINDER_TEMPLATES,
  drawNextReminderCopy,
  drawNextTemplateIndex,
} from '../src/modules/tadabbur/progress/reminderCopyDeck';
import {
  LAWAIH_WIRD_REMINDER_ID,
  REMINDER_DELAY_MS,
  buildReminderDeepLinkRoute,
  buildScheduledReminderRecord,
  evaluateDueReminderRecord,
} from '../src/modules/tadabbur/progress/reminderScheduler';

test('Unified Audio State Machine preserves exact cursor on manual pause and auto-resumes only after selection during continuous playback', () => {
  const cursorA: RecitationCursor = {
    surahId: 1,
    ayahId: 4,
    wordIndex: 2,
    timestampMs: 2480,
    pageNumber: 0,
    updatedAt: 1000,
  };

  let st = createInitialAudioMachineState();
  assert.equal(st.audioState, 'IDLE');

  // Continuous play -> Manual pause -> preserves exact timestampMs (never resets to 0)
  st = transitionToContinuousPlay(st, cursorA);
  assert.equal(st.audioState, 'PLAYING_CONTINUOUS');
  st = transitionManualPause(st, { ...cursorA, timestampMs: 2790 });
  assert.equal(st.audioState, 'PAUSED_MANUAL');
  assert.equal(st.recitationCursor?.timestampMs, 2790);

  // Selection while PAUSED_MANUAL -> Blank-space dismiss MUST NOT auto-resume
  st = transitionOnSelectionStart(st, null);
  assert.equal(st.audioState, 'PAUSED_BY_SELECTION');
  assert.equal(st.resumeSnapshot?.wasPlayingContinuous, false);
  const dismissedManual = transitionOnBlankSpaceDismiss(st);
  assert.equal(dismissedManual.shouldAutoResume, false);
  assert.equal(dismissedManual.next.audioState, 'PAUSED_MANUAL');
  assert.equal(dismissedManual.next.recitationCursor?.timestampMs, 2790);

  // Continuous play -> Selection auto-pauses & snapshots -> Scoped clip preserves cursor & snapshot -> Switching word preserves snapshot -> Blank-space dismiss auto-resumes
  st = transitionToContinuousPlay(dismissedManual.next, { ...cursorA, timestampMs: 3120 });
  st = transitionOnSelectionStart(st, { ...cursorA, timestampMs: 3120 });
  assert.equal(st.audioState, 'PAUSED_BY_SELECTION');
  assert.equal(st.resumeSnapshot?.wasPlayingContinuous, true);
  assert.equal(st.resumeSnapshot?.cursor?.timestampMs, 3120);

  // Scoped clip playback NEVER mutates recitationCursor or resumeSnapshot
  st = transitionToScopedClip(st);
  assert.equal(st.audioState, 'PLAYING_SCOPED_CLIP');
  assert.equal(st.recitationCursor?.timestampMs, 3120);
  assert.equal(st.resumeSnapshot?.wasPlayingContinuous, true);
  st = transitionScopedClipEnded(st, true);
  assert.equal(st.audioState, 'PAUSED_BY_SELECTION');

  // Switching to a different word while selection is open preserves wasPlayingContinuous === true
  st = transitionOnSelectionStart(st, null);
  assert.equal(st.resumeSnapshot?.wasPlayingContinuous, true);

  // Blank-space dismissal auto-resumes from exact snapshot timestamp
  const dismissedAuto = transitionOnBlankSpaceDismiss(st);
  assert.equal(dismissedAuto.shouldAutoResume, true);
  assert.equal(dismissedAuto.resumeCursor?.timestampMs, 3120);
  assert.equal(dismissedAuto.next.audioState, 'PLAYING_CONTINUOUS');

  // Explicit Restart resets everything cleanly
  const reset = transitionExplicitReset();
  assert.equal(reset.audioState, 'IDLE');
  assert.equal(reset.recitationCursor, null);
  assert.equal(reset.resumeSnapshot, null);
});

test('Selection scope classifier handles single word, 1-word complete Ayah, partial multi-word, auto-promotion, and cross-Ayah ranges', () => {
  const ayah1 = makeMockAyah(2, 1, 'الم'); // 1-word complete Ayah
  const ayah2 = makeMockAyah(2, 2, 'ذَٰلِكَ الْكِتَابُ لَا رَيْبَ فِيهِ'); // 5 words
  const ayah3 = makeMockAyah(2, 3, 'الَّذِينَ يُؤْمِنُونَ بِالْغَيْبِ'); // 3 words
  const pageAyahs = [ayah1, ayah2, ayah3];
  const index = buildPageWordIndex(pageAyahs);

  // 1-word complete Ayah ("الم") -> COMPLETE_AYAH (NOT SINGLE_WORD)
  assert.equal(classifySelectionScope(index, 0, 0), 'COMPLETE_AYAH');

  // Single word inside multi-word Ayah -> SINGLE_WORD
  assert.equal(classifySelectionScope(index, 2, 2), 'SINGLE_WORD');

  // 2-3 partial words inside Ayah 2 -> PARTIAL_MULTI_WORD
  assert.equal(classifySelectionScope(index, 1, 3), 'PARTIAL_MULTI_WORD');

  // Manual drag covering ALL words of Ayah 2 (indices 1..5) -> auto-promotes to COMPLETE_AYAH
  assert.equal(classifySelectionScope(index, 5, 1), 'COMPLETE_AYAH');

  // Cross-Ayah complete selection (all of Ayah 2 + all of Ayah 3: indices 1..8) -> COMPLETE_MULTI_AYAH
  assert.equal(classifySelectionScope(index, 1, 8), 'COMPLETE_MULTI_AYAH');

  // Cross-Ayah partial fragment (mid-Ayah 2 to mid-Ayah 3: indices 4..7) -> PARTIAL_MULTI_WORD
  assert.equal(classifySelectionScope(index, 4, 7), 'PARTIAL_MULTI_WORD');

  // Audio Action Label rules
  assert.equal(getSelectionAudioAction('SINGLE_WORD', 1), 'Listen Loud');
  assert.equal(getSelectionAudioAction('PARTIAL_MULTI_WORD', 2), 'Listen Loud');
  assert.equal(getSelectionAudioAction('PARTIAL_MULTI_WORD', 3), 'Listen Loud');
  assert.equal(getSelectionAudioAction('PARTIAL_MULTI_WORD', 4), 'Recite');
  assert.equal(getSelectionAudioAction('COMPLETE_AYAH', 1), 'Recite');
  assert.equal(getSelectionAudioAction('COMPLETE_MULTI_AYAH', 8), 'Recite');

  // Scope-Gated Study Tabs
  assert.deepEqual(getVisibleStudyTabs('SINGLE_WORD', true), ['translation']);
  assert.deepEqual(getVisibleStudyTabs('PARTIAL_MULTI_WORD', true), ['translation']);
  assert.deepEqual(getVisibleStudyTabs('COMPLETE_AYAH', false), ['translation', 'tafseer']);
  assert.deepEqual(getVisibleStudyTabs('COMPLETE_AYAH', true), ['translation', 'tafseer', 'shan_e_nuzul']);
  assert.deepEqual(getVisibleStudyTabs('COMPLETE_MULTI_AYAH', true), ['translation', 'tafseer', 'shan_e_nuzul']);

  // Phrase translation composer uses Idafah override first & never returns full Ayah translation
  const fatihah2 = makeMockAyah(1, 2, 'الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ');
  const fIdx = buildPageWordIndex([fatihah2]);
  const rabbAlamin = buildSelectionRange([fatihah2], fIdx, 2, 3)!;
  const composed = composeSelectedPhraseTranslation(rabbAlamin.selectedWordRefs);
  assert.equal(composed.isOverride, true);
  assert.equal(composed.phraseEn, 'Lord of all the worlds');
  assert.equal(composed.wordChips.length, 2);

  // Scoped clip planner creates strictly clamped anti-bleed boundaries and multi-Ayah queues
  const timingMap = new Map([
    [ayah2.key, computeWordTimingWindows(ayah2.words, 5000)],
    [ayah3.key, computeWordTimingWindows(ayah3.words, 3000)],
  ]);
  const crossFragment = buildSelectionRange(pageAyahs, index, 3, 6)!;
  const segments = computeScopedClipPlan(crossFragment.selectedWordRefs, timingMap);
  assert.equal(segments.length, 2);
  assert.equal(segments[0].ayahKey, '2:2');
  assert.ok(segments[0].clipStartMs > 0);
  assert.equal(segments[0].nextWordStartMs, null); // reaches final word of Ayah 2
  assert.ok(typeof segments[0].clipEndMs === 'number' && segments[0].clipEndMs >= 5000);
  assert.equal(segments[1].ayahKey, '2:3');
  assert.equal(segments[1].clipStartMs, 0);
  assert.ok(typeof segments[1].clipEndMs === 'number' && segments[1].clipEndMs > 0);
  assert.ok(
    segments[1].nextWordStartMs !== null && segments[1].clipEndMs <= segments[1].nextWordStartMs,
    'Partial head of Ayah 3 must stop strictly before next unselected word'
  );
});

// ---------------------------------------------------------------------------
// Prompt 2 Tests: Complete Priority Truth Table, Exit Flush & 20-Hour Deck
// ---------------------------------------------------------------------------

test('Startup Priority Truth Table enforces all 6 exact restoration rules and synchronous storage round-trip', () => {
  // Row 6: Fresh install (nothing saved) -> DEFAULT_START Surah 1, Ayah 1
  const fresh = createDefaultReadingProgressState();
  assert.deepEqual(resolveStartupTarget(fresh), {
    kind: 'DEFAULT_START',
    surahId: 1,
    ayahNumber: 1,
  });

  // Row 5: Scrolled to Page 12, never selected or marked stop -> VIEWED_PAGE Page 12
  let state = updateLastViewedPageAnchor(
    fresh,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      pageNumber: 12,
      topVisibleAyahId: 77,
      topVisibleAyahNumber: 77,
    },
    1000
  );
  const row5 = resolveStartupTarget(state);
  assert.equal(row5.kind, 'VIEWED_PAGE');
  assert.equal(row5.anchor.pageNumber, 12);
  assert.equal(row5.anchor.topVisibleAyahNumber, 77);

  // Row 4: Selected word(s) 3–5 on Page 5, exited while still on Page 5 -> PAGE_SELECTION exact words
  state = updateLastViewedPageAnchor(
    fresh,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      pageNumber: 5,
      topVisibleAyahId: 25,
      topVisibleAyahNumber: 25,
    },
    1500
  );
  state = updateLastSelectionAnchor(
    state,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      ayahId: 28,
      ayahNumber: 28,
      wordStartIndex: 3,
      wordEndIndex: 5,
      isFullAyah: false,
      pageNumber: 5,
    },
    2000
  );
  const row4 = resolveStartupTarget(state);
  assert.equal(row4.kind, 'PAGE_SELECTION');
  assert.equal(row4.anchor.pageNumber, 5);
  assert.equal(row4.anchor.wordStartIndex, 3);
  assert.equal(row4.anchor.wordEndIndex, 5);

  // Row 3: Selected a word on Page 4, then scrolled to Page 5 without selecting -> Page 5 strictly wins!
  state = updateLastSelectionAnchor(
    fresh,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      ayahId: 20,
      ayahNumber: 20,
      wordStartIndex: 1,
      wordEndIndex: 2,
      isFullAyah: false,
      pageNumber: 4,
    },
    1000
  );
  state = updateLastViewedPageAnchor(
    state,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      pageNumber: 5,
      topVisibleAyahId: 25,
      topVisibleAyahNumber: 25,
    },
    2000
  );
  const row3 = resolveStartupTarget(state);
  assert.equal(row3.kind, 'VIEWED_PAGE');
  assert.equal(row3.anchor.pageNumber, 5);
  assert.equal(row3.anchor.topVisibleAyahNumber, 25);

  // Row 1: Marked Stop on Surah 2, Ayah 142 (Page 22), exited immediately -> EXPLICIT_STOP wins!
  const marked = toggleExplicitStopAnchor(
    state,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      ayahId: 142,
      ayahNumber: 142,
      pageNumber: 22,
    },
    3000
  );
  assert.equal(marked.marked, true);
  const row1 = resolveStartupTarget(marked.next);
  assert.equal(row1.kind, 'EXPLICIT_STOP');
  assert.equal(row1.anchor.ayahNumber, 142);
  assert.equal(row1.anchor.pageNumber, 22);

  // Row 2: Marked Stop on Page 22 (t=3000), then scrolled forward to Page 24 (t=4000) without re-marking -> VIEWED_PAGE Page 24 wins!
  const scrolledPastStop = updateLastViewedPageAnchor(
    marked.next,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      pageNumber: 24,
      topVisibleAyahId: 158,
      topVisibleAyahNumber: 158,
    },
    4000
  );
  const row2 = resolveStartupTarget(scrolledPastStop);
  assert.equal(row2.kind, 'VIEWED_PAGE');
  assert.equal(row2.anchor.pageNumber, 24);
  assert.equal(row2.anchor.topVisibleAyahNumber, 158);
  // Explicit stop stays preserved until cleared or replaced
  assert.equal(scrolledPastStop.explicitStop?.ayahNumber, 142);

  // Toggle clear on same Ayah removes explicitStop
  const cleared = toggleExplicitStopAnchor(
    marked.next,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      ayahId: 142,
      ayahNumber: 142,
      pageNumber: 22,
    },
    5000
  );
  assert.equal(cleared.marked, false);
  assert.equal(cleared.next.explicitStop, null);

  // Synchronous exit flush captures unsettled scroll & stamps lastExitAt
  const flushed = buildExitFlushState(
    marked.next,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      pageNumber: 25,
      topVisibleAyahId: 164,
      topVisibleAyahNumber: 164,
    },
    6000,
    6050
  );
  assert.equal(flushed.lastViewedPage?.pageNumber, 25);
  assert.equal(flushed.lastExitAt, 6050);

  // Synchronous exit flush does NOT clobber an explicit stop taken on the same page AFTER the last scroll
  const samePageSafeFlush = buildExitFlushState(
    marked.next,
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      pageNumber: 22,
      topVisibleAyahId: 140,
      topVisibleAyahNumber: 140,
    },
    2500, // scrolled at t=2500, marked stop at t=3000
    3100
  );
  assert.equal(resolveStartupTarget(samePageSafeFlush).kind, 'EXPLICIT_STOP');

  // Synchronous localStorage round-trip under exact storage key
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };
  saveReadingProgressState(flushed, mockStorage);
  assert.ok(mem.has(READING_PROGRESS_STORAGE_KEY));
  const reloaded = loadReadingProgressState(mockStorage);
  assert.equal(reloaded.schemaVersion, 1);
  assert.equal(reloaded.lastViewedPage?.pageNumber, 25);
  assert.equal(reloaded.explicitStop?.ayahNumber, 142);
});

test('15-template Fisher-Yates shuffle-bag never repeats consecutively across reshuffles and scheduler enforces ID 2001 +20h single-shot semantics', () => {
  assert.equal(AYAH_REMINDER_TEMPLATES.length, 15);
  assert.equal(PAGE_REMINDER_TEMPLATES.length, 15);
  assert.equal(REMINDER_DELAY_MS, 72_000_000);
  assert.equal(LAWAIH_WIRD_REMINDER_ID, 2001);

  // Deterministic pseudo-RNG across 45 consecutive draws (3 full 15-template cycles)
  let seed = 1337;
  const rng = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };

  let prefs = { ...createDefaultReminderPrefs(), enabled: true };
  const drawn: number[] = [];
  for (let i = 0; i < 45; i += 1) {
    const res = drawNextTemplateIndex(prefs, rng);
    if (drawn.length > 0) {
      assert.notEqual(
        res.templateIndex,
        drawn[drawn.length - 1],
        `Consecutive template repeat detected at draw ${i}`
      );
    }
    drawn.push(res.templateIndex);
    prefs = res.nextPrefs;
  }

  // Every 15-draw cycle visits all 15 distinct templates exactly once
  for (let cycle = 0; cycle < 3; cycle += 1) {
    const slice = drawn.slice(cycle * 15, (cycle + 1) * 15);
    assert.equal(new Set(slice).size, 15);
  }

  // Ayah-level reminder copy & subpath-agnostic deep links (/tadabbur/quran/2/142?from=reminder & standalone /quran/2/142?from=reminder)
  const explicitTarget = {
    kind: 'EXPLICIT_STOP' as const,
    anchor: {
      surahId: 2,
      surahName: 'Al-Baqara',
      ayahId: 142,
      ayahNumber: 142,
      pageNumber: 22,
      updatedAt: 1000,
    },
  };
  assert.equal(buildReminderDeepLinkRoute(explicitTarget), '/tadabbur/quran/2/142?from=reminder');
  assert.equal(buildReminderDeepLinkRoute(explicitTarget, '/'), '/quran/2/142?from=reminder');

  const now = 1_700_000_000_000;
  const { record } = buildScheduledReminderRecord(explicitTarget, prefs, now, rng);
  assert.equal(record.id, 2001);
  assert.equal(record.triggerAt, now + REMINDER_DELAY_MS);
  assert.equal(record.route, '/tadabbur/quran/2/142?from=reminder');
  assert.ok(record.title.length > 0 && record.body.length > 0);
  assert.ok(!record.title.includes('{') && !record.body.includes('{'));
  assert.ok(
    (record.title + ' ' + record.body).includes('Al-Baqara') &&
      (record.title + ' ' + record.body).includes('142')
  );

  // Page-only fallback template & deep link (/tadabbur/quran/2?page=24&from=reminder)
  const pageTarget = {
    kind: 'VIEWED_PAGE' as const,
    anchor: {
      surahId: 2,
      surahName: 'Al-Baqara',
      pageNumber: 24,
      topVisibleAyahId: 158,
      topVisibleAyahNumber: 158,
      updatedAt: 2000,
    },
  };
  assert.equal(
    buildReminderDeepLinkRoute(pageTarget),
    '/tadabbur/quran/2?page=24&from=reminder'
  );
  assert.equal(
    buildReminderDeepLinkRoute(pageTarget, '/'),
    '/quran/2?page=24&from=reminder'
  );
  const pageCopy = drawNextReminderCopy(prefs, pageTarget, rng);
  assert.ok((pageCopy.title + ' ' + pageCopy.body).includes('Page 24'));
  assert.ok(!pageCopy.title.includes('{') && !pageCopy.body.includes('{'));

  // At-most-once firing guarantee per 20-hour window
  assert.equal(evaluateDueReminderRecord(record, now + REMINDER_DELAY_MS - 1).shouldFire, false);
  const firstFire = evaluateDueReminderRecord(record, now + REMINDER_DELAY_MS);
  assert.equal(firstFire.shouldFire, true);
  assert.equal(firstFire.updated?.fired, true);
  const secondFire = evaluateDueReminderRecord(firstFire.updated, now + REMINDER_DELAY_MS + 3_600_000);
  assert.equal(secondFire.shouldFire, false);
});

// ---------------------------------------------------------------------------
// Anti-Bleed Word-Audio Precision Tests (Waqf Mapping + Strict Clamping)
// ---------------------------------------------------------------------------

test('tokenizeArabicWordsClean strips standalone Waqf/Rub-el-Hizb markers from word indices while preserving visual display', () => {
  // Verify marker classifier directly
  for (const m of ['ۖ', 'ۗ', 'ۘ', 'ۙ', 'ۚ', 'ۛ', 'ۜ', '۞', '۩']) {
    assert.equal(isNonWordQuranMarker(m), true, `Expected ${m} to be classified as non-word marker`);
  }
  assert.equal(isNonWordQuranMarker('لِلَّهِ'), false);

  // Surah 2:2 contains two standalone Mu'anaqah Waqf signs (ۛ) — canonical word count MUST be 7 (not 9!)
  const ayah2_2Text = 'ذَٰلِكَ الْكِتَابُ لَا رَيْبَ ۛ فِيهِ ۛ هُدًى لِّلْمُتَّقِينَ';
  const words2_2 = tokenizeArabicWordsClean('2:2', ayah2_2Text);
  assert.equal(words2_2.length, 7);
  assert.deepEqual(
    words2_2.map((w) => w.position),
    [1, 2, 3, 4, 5, 6, 7]
  );
  assert.equal(words2_2[3].text_uthmani, 'رَيْبَ');
  assert.equal(words2_2[3].waqf_after, 'ۛ');
  assert.equal(words2_2[4].text_uthmani, 'فِيهِ');
  assert.equal(words2_2[4].waqf_after, 'ۛ');
  assert.equal(words2_2[5].text_uthmani, 'هُدًى');

  // Surah 2:142 starts with Rub-el-Hizb (۞) and contains two standalone Waqf signs (ۚ) — canonical word count MUST be 21 (not 24!)
  const ayah2_142Text =
    '۞ سَيَقُولُ السُّفَهَاءُ مِنَ النَّاسِ مَا وَلَّاهُمْ عَن قِبْلَتِهِمُ الَّتِي كَانُوا عَلَيْهَا ۚ قُل لِّلَّهِ الْمَشْرِقُ وَالْمَغْرِبُ ۚ يَهْدِي مَن يَشَاءُ إِلَىٰ صِرَاطٍ مُّسْتَقِيمٍ';
  const words2_142 = tokenizeArabicWordsClean('2:142', ayah2_142Text);
  assert.equal(words2_142.length, 21);
  assert.equal(words2_142[0].position, 1);
  assert.equal(words2_142[0].text_uthmani, 'سَيَقُولُ');
  assert.equal(words2_142[0].waqf_before, '۞');
  assert.equal(words2_142[10].text_uthmani, 'عَلَيْهَا');
  assert.equal(words2_142[10].waqf_after, 'ۚ');
  assert.equal(words2_142[11].position, 12);
  assert.equal(words2_142[11].text_uthmani, 'قُل');
  assert.equal(words2_142[14].text_uthmani, 'وَالْمَغْرِبُ');
  assert.equal(words2_142[14].waqf_after, 'ۚ');
  assert.equal(words2_142[15].position, 16);
  assert.equal(words2_142[15].text_uthmani, 'يَهْدِي');
});

test('computeClampedWordSlice & computeScopedClipPlan enforce zero bleed into next unselected word on 1, 2, 3 words, Wasl, and Waqf Ayahs', () => {
  // Real Alafasy word-level timings for Surah 1:2 (الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ)
  // Note the ultra-tight 10ms gap between word 2 (1800ms) and word 3 (1810ms)!
  const timings1_2: ReciterWordSegment[] = [
    { word_position: 1, start_ms: 0, end_ms: 960 },
    { word_position: 2, start_ms: 970, end_ms: 1800 },
    { word_position: 3, start_ms: 1810, end_ms: 2460 },
    { word_position: 4, start_ms: 2470, end_ms: 4210 },
  ];

  // 1) Strict position lookup (independent of array order)
  const shuffled = [...timings1_2].reverse();
  assert.deepEqual(getSegmentByPosition(shuffled, 2), {
    word_position: 2,
    start_ms: 970,
    end_ms: 1800,
  });
  assert.equal(getSegmentByPosition(shuffled, 0), null);
  assert.equal(getSegmentByPosition(shuffled, 99), null);

  // 2) Single middle word (word 2 `لِلَّهِ`): MUST stop strictly before word 3 (`رَبِّ` at 1810ms)
  const sliceWord2 = computeClampedWordSlice(timings1_2, 2, 2)!;
  assert.equal(sliceWord2.clipStartMs, 960); // clamped >= prevSeg.end_ms (960)
  assert.equal(sliceWord2.clipEndMs, 1800); // clamped <= nextSeg.start_ms (1810)
  assert.ok(sliceWord2.clipEndMs <= 1810, 'Single word clip MUST NOT bleed into word 3');
  assert.equal(sliceWord2.clipDurationMs, 840);
  assert.equal(sliceWord2.nextWordStartMs, 1810);

  // 3) 2-word phrase at end of Ayah (words 3–4 `رَبِّ الْعَالَمِينَ`): final word gets safe +20ms tail
  const sliceWords3_4 = computeClampedWordSlice(timings1_2, 3, 4)!;
  assert.equal(sliceWords3_4.clipStartMs, 1800);
  assert.equal(sliceWords3_4.clipEndMs, 4230);
  assert.equal(sliceWords3_4.nextWordStartMs, null);

  // 4) Real Alafasy timings for 1:5 (3-word phrase `إِيَّاكَ نَعْبُدُ وَإِيَّاكَ`, word 4 starts at 2880ms)
  const timings1_5: ReciterWordSegment[] = [
    { word_position: 1, start_ms: 0, end_ms: 1020 },
    { word_position: 2, start_ms: 1030, end_ms: 1900 },
    { word_position: 3, start_ms: 1910, end_ms: 2870 },
    { word_position: 4, start_ms: 2880, end_ms: 4880 },
  ];
  const ayah1_5 = makeMockAyah(1, 5, 'إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ');
  const pageIdx1_5 = buildPageWordIndex([ayah1_5]);
  const windows1_5 = computeWordTimingWindows(ayah1_5.words, 4900, timings1_5);
  const sel3Words = buildSelectionRange([ayah1_5], pageIdx1_5, 0, 2)!;
  const plan3Words = computeScopedClipPlan(sel3Words.selectedWordRefs, new Map([['1:5', windows1_5]]));
  assert.equal(plan3Words.length, 1);
  assert.equal(plan3Words[0].startWordPos, 1);
  assert.equal(plan3Words[0].endWordPos, 3);
  assert.equal(plan3Words[0].clipStartMs, 0);
  assert.equal(plan3Words[0].clipEndMs, 2870);
  assert.ok(plan3Words[0].clipEndMs! <= 2880, '3-word clip MUST NOT bleed into word 4');

  // 5) Connected Idgham / Wasl (0ms gap: word 1 ends at 1200ms, word 2 starts at 1200ms)
  const waslTimings: ReciterWordSegment[] = [
    { word_position: 1, start_ms: 0, end_ms: 1200 },
    { word_position: 2, start_ms: 1200, end_ms: 2100 },
  ];
  const waslSlice = computeClampedWordSlice(waslTimings, 1, 1)!;
  assert.equal(waslSlice.clipEndMs, 1200);
  assert.ok(waslSlice.clipEndMs <= 1200);

  // 6) Wider gap (100ms pause between word 1 and word 2): allows +20ms natural decay while stopping 80ms early
  const wideGapTimings: ReciterWordSegment[] = [
    { word_position: 1, start_ms: 0, end_ms: 1000 },
    { word_position: 2, start_ms: 1100, end_ms: 2000 },
  ];
  const wideSlice = computeClampedWordSlice(wideGapTimings, 1, 1)!;
  assert.equal(wideSlice.clipEndMs, 1020);
  assert.ok(wideSlice.clipEndMs < 1100);

  // 7) Waqf-heavy Ayah (2:2 with two `ۛ`): selecting word 5 (`فِيهِ`, after `ۛ`) maps strictly to segment 5!
  const cleanWords2_2 = tokenizeArabicWordsClean(
    '2:2',
    'ذَٰلِكَ الْكِتَابُ لَا رَيْبَ ۛ فِيهِ ۛ هُدًى لِّلْمُتَّقِينَ'
  );
  const ayah2_2: AyahRecord = {
    ...makeMockAyah(2, 2, 'ذَٰلِكَ الْكِتَابُ لَا رَيْبَ ۛ فِيهِ ۛ هُدًى لِّلْمُتَّقِينَ'),
    words: cleanWords2_2,
  };
  const timings2_2: ReciterWordSegment[] = [
    { word_position: 1, start_ms: 0, end_ms: 720 },
    { word_position: 2, start_ms: 730, end_ms: 1620 },
    { word_position: 3, start_ms: 1630, end_ms: 2050 },
    { word_position: 4, start_ms: 2060, end_ms: 2680 },
    { word_position: 5, start_ms: 2690, end_ms: 4980 },
    { word_position: 6, start_ms: 4990, end_ms: 5600 },
    { word_position: 7, start_ms: 5610, end_ms: 7800 },
  ];
  const windows2_2 = computeWordTimingWindows(ayah2_2.words, 7900, timings2_2);
  const idx2_2 = buildPageWordIndex([ayah2_2]);
  const selFihi = buildSelectionRange([ayah2_2], idx2_2, 4, 4)!; // index 4 -> canonical word_position 5 (`فِيهِ`)
  assert.equal(selFihi.selectedWordRefs[0].word.text_uthmani, 'فِيهِ');
  assert.equal(selFihi.selectedWordRefs[0].word.position, 5);
  const planFihi = computeScopedClipPlan(selFihi.selectedWordRefs, new Map([['2:2', windows2_2]]));
  assert.equal(planFihi[0].startWordPos, 5);
  assert.equal(planFihi[0].endWordPos, 5);
  assert.equal(planFihi[0].clipStartMs, 2680);
  assert.equal(planFihi[0].clipEndMs, 4980);
  assert.ok(planFihi[0].clipEndMs! <= 4990, 'Word after Waqf sign must map to exact segment 5 and stop before word 6');
});

// ---------------------------------------------------------------------------
// Phase A Tests: 3 Isolated Vaults, Continue Bridge & Subpath-Agnostic Router
// ---------------------------------------------------------------------------

import {
  SAVED_AYAHS_STORAGE_KEY,
  SAVED_HADITHS_STORAGE_KEY,
  SAVED_MASAIL_STORAGE_KEY,
  createIsolatedVaultStore,
  mergeVaultLastWriteWins,
} from '../src/modules/tadabbur/vaults/savedVaultsStore';
import {
  CONTINUE_HADITH_STORAGE_KEY,
  CONTINUE_MASAIL_STORAGE_KEY,
  resolveContinueStripSnapshot,
  saveContinueHadithAnchor,
  saveContinueMasailAnchor,
} from '../src/modules/tadabbur/vaults/continueProgressStore';
import {
  joinTadabburPath,
  parseTadabburHubRoute,
} from '../src/modules/tadabbur/hub/routeParser';
import type {
  SavedAyahItem,
  SavedHadithItem,
  SavedMaslaItem,
} from '../src/modules/tadabbur/vaults/types';

test('Phase A: 3 Saved vaults stay strictly isolated, recover from corrupted JSON, support Undo restore, and merge via updatedAt LWW', async () => {
  assert.equal(SAVED_AYAHS_STORAGE_KEY, 'lawaih_tadabbur_saved_ayahs_v1');
  assert.equal(SAVED_HADITHS_STORAGE_KEY, 'lawaih_tadabbur_saved_hadiths_v1');
  assert.equal(SAVED_MASAIL_STORAGE_KEY, 'lawaih_tadabbur_saved_masail_v1');

  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  // Corrupted JSON recovers gracefully to []
  mem.set(SAVED_AYAHS_STORAGE_KEY, '{corrupt json!!!');

  const ayahVault = createIsolatedVaultStore<SavedAyahItem>({
    vaultType: 'quran',
    storageKey: SAVED_AYAHS_STORAGE_KEY,
    validator: (v): v is SavedAyahItem => Boolean(v && typeof (v as SavedAyahItem).surahId === 'number'),
    storage: mockStorage,
  });
  const hadithVault = createIsolatedVaultStore<SavedHadithItem>({
    vaultType: 'hadith',
    storageKey: SAVED_HADITHS_STORAGE_KEY,
    validator: (v): v is SavedHadithItem => Boolean(v && typeof (v as SavedHadithItem).bookSlug === 'string'),
    storage: mockStorage,
  });
  const masailVault = createIsolatedVaultStore<SavedMaslaItem>({
    vaultType: 'masail',
    storageKey: SAVED_MASAIL_STORAGE_KEY,
    validator: (v): v is SavedMaslaItem => Boolean(v && typeof (v as SavedMaslaItem).categorySlug === 'string'),
    storage: mockStorage,
  });

  assert.deepEqual(ayahVault.listSaved(), []);
  assert.equal(ayahVault.getCount(), 0);

  // Save one item in each vault — strictly separate keys
  assert.equal(
    ayahVault.toggleSave({
      id: '2:255',
      surahId: 2,
      surahName: 'Al-Baqara',
      ayahNumber: 255,
      pageNumber: 42,
      arabicSnippet: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ',
      savedAt: 1000,
      updatedAt: 1000,
    }),
    true
  );
  assert.equal(
    hadithVault.toggleSave({
      id: 'bukhari:1',
      bookSlug: 'bukhari',
      bookTitle: 'Sahih al-Bukhari',
      hadithNumber: '1',
      translationSnippet: 'Actions are judged by intentions.',
      grading: 'Sahih',
      savedAt: 2000,
      updatedAt: 2000,
    }),
    true
  );
  assert.equal(
    masailVault.toggleSave({
      id: 'bs-v1-p2-m001',
      title: 'Fard acts of Wudu',
      shortAnswer: 'Four acts are Fard in Wudu.',
      rulingTag: 'Fard',
      categorySlug: 'taharah',
      categoryLabel: 'Taharah',
      subcategorySlug: 'wudu',
      subcategoryLabel: 'Wudu',
      citationLabel: 'Bahar-e-Shariat · Vol 1, Part 2, p. 288',
      savedAt: 3000,
      updatedAt: 3000,
    }),
    true
  );

  assert.equal(ayahVault.getCount(), 1);
  assert.equal(hadithVault.getCount(), 1);
  assert.equal(masailVault.getCount(), 1);
  assert.equal(ayahVault.isSaved('bukhari:1'), false);
  assert.equal(hadithVault.isSaved('2:255'), false);
  assert.equal(masailVault.isSaved('2:255'), false);

  // Remove + Undo restore round-trip
  const removed = ayahVault.removeSaved('2:255');
  assert.ok(removed && removed.id === '2:255');
  assert.equal(ayahVault.getCount(), 0);
  ayahVault.restoreSaved(removed);
  assert.equal(ayahVault.getCount(), 1);
  assert.equal(ayahVault.isSaved('2:255'), true);

  // Toggle again removes idempotently
  assert.equal(
    ayahVault.toggleSave({
      id: '2:255',
      surahId: 2,
      surahName: 'Al-Baqara',
      ayahNumber: 255,
      pageNumber: 42,
      arabicSnippet: 'اللَّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ',
    }),
    false
  );
  assert.equal(ayahVault.getCount(), 0);

  // Last-write-wins merge by updatedAt
  const localItem: SavedAyahItem = {
    id: '1:1',
    surahId: 1,
    surahName: 'Al-Faatiha',
    ayahNumber: 1,
    pageNumber: 1,
    arabicSnippet: 'بِسْمِ اللَّهِ',
    note: 'old note',
    savedAt: 1000,
    updatedAt: 1000,
  };
  const remoteNewer: SavedAyahItem = {
    ...localItem,
    note: 'updated cloud note',
    updatedAt: 5000,
  };
  const merged = mergeVaultLastWriteWins([localItem], [remoteNewer]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].note, 'updated cloud note');
});

test('Phase A: Continue bridge reads Quran directly from ReadingProgressState and formats Hadith/Masail anchors', () => {
  const mem = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => {
      mem.set(k, v);
    },
  };

  // Fresh install defaults
  const fresh = resolveContinueStripSnapshot(mockStorage);
  assert.equal(fresh.quran.hasProgress, false);
  assert.equal(fresh.quran.label, 'Start · Surah Al-Fatihah');
  assert.equal(fresh.quran.relativePath, '/quran');
  assert.equal(fresh.hadith.label, 'Explore Sihah Sitta');
  assert.equal(fresh.masail.label, 'Search Hanafi Masail');

  // Set explicit Mark Stop in single-source-of-truth ReadingProgressState
  const marked = toggleExplicitStopAnchor(
    createDefaultReadingProgressState(),
    {
      surahId: 2,
      surahName: 'Al-Baqara',
      ayahId: 142,
      ayahNumber: 142,
      pageNumber: 22,
    },
    10_000
  );
  saveReadingProgressState(marked.next, mockStorage);
  saveContinueHadithAnchor(
    {
      bookSlug: 'bukhari',
      bookTitle: 'Sahih al-Bukhari',
      hadithNumber: '12',
    },
    mockStorage
  );
  saveContinueMasailAnchor(
    {
      maslaId: 'bs-v1-p5-m042',
      title: 'Ruling on Wudu with Ring',
      citationLabel: 'Bahar-e-Shariat · Vol 1, p. 982',
    },
    mockStorage
  );

  assert.ok(mem.has(CONTINUE_HADITH_STORAGE_KEY));
  assert.ok(mem.has(CONTINUE_MASAIL_STORAGE_KEY));

  const populated = resolveContinueStripSnapshot(mockStorage);
  assert.equal(populated.quran.hasProgress, true);
  assert.equal(populated.quran.label, 'Surah Al-Baqara · Ayah 142');
  assert.equal(populated.quran.relativePath, '/quran/2/142');
  assert.equal(populated.quran.explicitStop?.ayahNumber, 142);
  assert.equal(populated.hadith.label, 'Sahih al-Bukhari · Hadith #12');
  assert.equal(populated.hadith.relativePath, '/hadith/bukhari/12');
  assert.equal(populated.masail.label, 'Bahar-e-Shariat · Vol 1, p. 982');
  assert.equal(populated.masail.relativePath, '/masail/bs-v1-p5-m042');
});

test('Phase A: Subpath-agnostic TadabburRouter parses Hub, Quran, Hadith, Masail, Saved vaults, and standalone root paths', () => {
  // Embedded under /tadabbur
  assert.equal(joinTadabburPath('/tadabbur', '/'), '/tadabbur');
  assert.equal(joinTadabburPath('/tadabbur', '/quran/2/142'), '/tadabbur/quran/2/142');
  assert.equal(joinTadabburPath('/tadabbur', '/saved/quran'), '/tadabbur/saved/quran');

  // Standalone spin-off at root /
  assert.equal(joinTadabburPath('/', '/'), '/');
  assert.equal(joinTadabburPath('/', '/quran/2/142'), '/quran/2/142');
  assert.equal(joinTadabburPath('/', '/saved/masail'), '/saved/masail');

  // Route parsing
  assert.deepEqual(parseTadabburHubRoute('/'), { kind: 'hub' });
  assert.deepEqual(parseTadabburHubRoute('/quran'), {
    kind: 'quran',
    surah: undefined,
    ayah: undefined,
    page: undefined,
    fromReminder: false,
  });
  assert.deepEqual(parseTadabburHubRoute('/quran/2/142'), {
    kind: 'quran',
    surah: 2,
    ayah: 142,
    page: undefined,
    fromReminder: false,
  });
  // Legacy / 20-hour reminder deep-link preserved
  assert.deepEqual(parseTadabburHubRoute('/2/142?from=reminder'), {
    kind: 'quran',
    surah: 2,
    ayah: 142,
    page: undefined,
    fromReminder: true,
  });
  assert.deepEqual(parseTadabburHubRoute('/hadith/bukhari/12'), {
    kind: 'hadith',
    bookSlug: 'bukhari',
    hadithNumber: '12',
  });
  assert.deepEqual(parseTadabburHubRoute('/masail/bs-v1-p5-m042'), {
    kind: 'masail',
    maslaId: 'bs-v1-p5-m042',
  });
  assert.deepEqual(parseTadabburHubRoute('/saved/quran'), { kind: 'saved', vaultType: 'quran' });
  assert.deepEqual(parseTadabburHubRoute('/saved/hadith'), { kind: 'saved', vaultType: 'hadith' });
  assert.deepEqual(parseTadabburHubRoute('/saved/masail'), { kind: 'saved', vaultType: 'masail' });
});

// ---------------------------------------------------------------------------
// Phase 2 Tests: Manifest-Driven Pack Discovery (Zero UI Code Changes)
// ---------------------------------------------------------------------------

import {
  DEFAULT_MANIFEST_LANGUAGES,
  buildManifestCandidateUrls,
  resolveAvailableLanguages,
  resolveAvailableReciters,
  resolveAvailableTafsirs,
  resolveReciterAudioUrl,
  resolveSurahEnrichmentUrl,
  resolveSurahTimingUrl,
  type TadabburPackManifest,
} from '../src/modules/tadabbur/manifestPackLoader';
import {
  CLASSICAL_SUNNI_TAFSIRS,
  EVERYAYAH_RECITERS,
} from '../src/modules/tadabbur/realCorpusService';

test('Phase 2: Manifest-driven pack discovery supports arbitrary Surahs (2-114), new Qaris, Tafseers, and languages with zero UI changes', () => {
  const r2Origin = 'https://cdn.lawaih.zainaxes.com';
  assert.deepEqual(buildManifestCandidateUrls(r2Origin), [
    'https://cdn.lawaih.zainaxes.com/tadabbur/packs/manifest.json',
    '/tadabbur-data/manifest.json',
  ]);

  const futureR2Manifest: TadabburPackManifest = {
    schema_version: 'tadabbur-pack/v1',
    packs_base_url: r2Origin,
    surah_enrichment_template: '{baseUrl}/tadabbur/packs/surah-{sss}.json',
    audio_timing_template: '{baseUrl}/tadabbur/timings/{reciterId}/surah-{sss}.json',
    reciters: [
      {
        id: 'Minshawy_Murattal_128kbps',
        label: 'Muhammad Siddiq Al-Minshawi',
        style: 'Murattal (128 kbps)',
        audioUrlTemplate: '{baseUrl}/tadabbur/audio/minshawi/{sss}{aaa}.mp3',
        quranComReciterId: 9,
      },
    ],
    languages: [
      {
        code: 'tr',
        label: 'Turkish',
        shortLabel: 'TR',
        dir: 'ltr',
        editionId: 'tr.diyanet',
      },
    ],
    tafsirs: [
      {
        slug: 'ur-khazain-ul-irfan',
        label: 'Khazain-ul-Irfan (Urdu)',
        author: 'Sadr-ul-Afazil Allama Naeemuddin Muradabadi',
        language: 'ur',
        urlTemplate: '{baseUrl}/tadabbur/tafsir/{slug}/{surah}.json',
      },
    ],
    surahs: {
      '36': {
        surah: 36,
        packUrl: '/tadabbur/packs/surah-036-ya-sin-v2.json',
        timingsByReciter: {
          Minshawy_Murattal_128kbps: '/tadabbur/timings/minshawi/036-verified.json',
        },
      },
    },
  };

  // New Qari appears automatically alongside defaults
  const reciters = resolveAvailableReciters(futureR2Manifest, EVERYAYAH_RECITERS);
  const minshawi = reciters.find((r) => r.id === 'Minshawy_Murattal_128kbps');
  assert.ok(minshawi, 'New Qari from manifest must be discovered automatically');
  assert.equal(
    resolveReciterAudioUrl(minshawi, 36, 1, r2Origin),
    'https://cdn.lawaih.zainaxes.com/tadabbur/audio/minshawi/036001.mp3'
  );

  // New Language appears automatically alongside UR/EN
  const languages = resolveAvailableLanguages(futureR2Manifest, DEFAULT_MANIFEST_LANGUAGES);
  assert.ok(languages.some((l) => l.code === 'tr' && l.shortLabel === 'TR'));
  assert.ok(languages.some((l) => l.code === 'ur'));
  assert.ok(languages.some((l) => l.code === 'en'));

  // New Tafseer appears automatically alongside classical Sunni defaults
  const tafsirs = resolveAvailableTafsirs(futureR2Manifest, CLASSICAL_SUNNI_TAFSIRS);
  assert.ok(tafsirs.some((t) => t.slug === 'ur-khazain-ul-irfan' && t.language === 'ur'));

  // Arbitrary Surahs 2..114 resolve cleanly (direct entry AND template fallback)
  assert.equal(
    resolveSurahEnrichmentUrl(futureR2Manifest, 36, r2Origin),
    'https://cdn.lawaih.zainaxes.com/tadabbur/packs/surah-036-ya-sin-v2.json'
  );
  assert.equal(
    resolveSurahEnrichmentUrl(futureR2Manifest, 67, r2Origin),
    'https://cdn.lawaih.zainaxes.com/tadabbur/packs/surah-067.json'
  );

  // Per-surah R2 timing pack resolves for both explicit override and template
  assert.equal(
    resolveSurahTimingUrl(futureR2Manifest, minshawi, 36, r2Origin),
    'https://cdn.lawaih.zainaxes.com/tadabbur/timings/minshawi/036-verified.json'
  );
  assert.equal(
    resolveSurahTimingUrl(futureR2Manifest, minshawi, 67, r2Origin),
    'https://cdn.lawaih.zainaxes.com/tadabbur/timings/Minshawy_Murattal_128kbps/surah-067.json'
  );
});





