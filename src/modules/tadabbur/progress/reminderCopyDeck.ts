/**
 * Taffarus Tadabbur — Non-Repeating Fisher-Yates Shuffle-Bag Copy Engine
 *
 * 15 dignified, human-crafted reminder templates (Title + Body) with
 * Ayah-level interpolation and clean Page-only fallbacks.
 */

import type { ReminderPrefs, StartupTarget } from './types';

export interface ReminderTemplate {
  title: string;
  body: string;
}

export const AYAH_REMINDER_TEMPLATES: ReadonlyArray<ReminderTemplate> = [
  {
    title: 'Surah {surah}, Ayah {ayah}',
    body: 'Your place is saved right where you paused. Even a few verses today carry lasting reward.',
  },
  {
    title: 'Continue {surah}',
    body: "You stopped at Ayah {ayah}. Take a quiet minute to pick up your recitation and earn today's deeds.",
  },
  {
    title: 'Waiting at {surah} ({ayah})',
    body: 'A short return to the Book of Allah brings barakah to your day. Resume right where you left off.',
  },
  {
    title: 'Your Daily Portion',
    body: 'Surah {surah}, Ayah {ayah} is marked and ready. Every letter recited is written in your scale of good deeds.',
  },
  {
    title: 'Back to Surah {surah}',
    body: "You left off at Ayah {ayah}. Open your Mushaf and add a few more verses to today's reward.",
  },
  {
    title: 'Saved Spot: {surah} {ayah}',
    body: 'Consistency matters more than length. Continue from Ayah {ayah} whenever you have a spare moment.',
  },
  {
    title: 'Resume Your Recitation',
    body: 'Your bookmark sits at Surah {surah}, Ayah {ayah}. Step away from the noise for a few verses.',
  },
  {
    title: 'Surah {surah} — Ayah {ayah}',
    body: 'It has been a little while since your last session. Pick up here and keep your daily Quran habit alive.',
  },
  {
    title: 'A Moment With the Quran',
    body: 'Left off at Surah {surah} ({ayah}). A few sincere verses right now carry immense reward.',
  },
  {
    title: 'Pick Up at Ayah {ayah}',
    body: "Surah {surah} is open to your last stop. Come back for a few lines and gather today's hasanat.",
  },
  {
    title: 'Where You Left Off',
    body: 'Surah {surah}, Ayah {ayah} is still highlighted for you. Continue your lesson and keep the chain unbroken.',
  },
  {
    title: 'Keep Your Wird Going',
    body: 'You paused at Surah {surah}, Ayah {ayah}. Return for a brief reading and fill your day with light.',
  },
  {
    title: 'Surah {surah} Awaits',
    body: 'Your last stop is Ayah {ayah}. Five calm minutes with the Quran can shift the rest of your day.',
  },
  {
    title: 'Return to Ayah {ayah}',
    body: "Your spot in Surah {surah} hasn't moved. Recite a few lines and add another good deed to your record.",
  },
  {
    title: 'Time for a Few Verses',
    body: 'Pick up Surah {surah} at Ayah {ayah}. Small daily steps with the Quran are the most beloved to Allah.',
  },
];

export const PAGE_REMINDER_TEMPLATES: ReadonlyArray<ReminderTemplate> = [
  {
    title: 'Surah {surah}, Page {page}',
    body: "Page {page} is saved right where you left off. Take a quiet minute to continue your recitation and earn today's reward.",
  },
  {
    title: 'Continue {surah}',
    body: "You paused on Page {page}. Pick up your Mushaf for a few verses and earn today's deeds.",
  },
  {
    title: 'Waiting at {surah} (Page {page})',
    body: 'A short return to the Book of Allah brings barakah to your day. Resume right where you left off.',
  },
  {
    title: 'Your Daily Portion',
    body: 'Surah {surah}, Page {page} is ready for you. Every letter recited is written in your scale of good deeds.',
  },
  {
    title: 'Back to Surah {surah}',
    body: "You left off on Page {page}. Open your Mushaf and add a few more verses to today's reward.",
  },
  {
    title: 'Saved Spot: {surah} · Page {page}',
    body: 'Consistency matters more than length. Continue from Page {page} whenever you have a spare moment.',
  },
  {
    title: 'Resume Your Recitation',
    body: 'Your Mushaf rests at Surah {surah}, Page {page}. Step away from the noise for a few verses.',
  },
  {
    title: 'Surah {surah} — Page {page}',
    body: 'It has been a little while since your last session. Pick up here and keep your daily Quran habit alive.',
  },
  {
    title: 'A Moment With the Quran',
    body: 'Left off at Surah {surah} (Page {page}). A few sincere verses right now carry immense reward.',
  },
  {
    title: 'Pick Up at Page {page}',
    body: "Surah {surah} is open to your last page. Come back for a few lines and gather today's hasanat.",
  },
  {
    title: 'Where You Left Off',
    body: 'Surah {surah}, Page {page} is still highlighted for you. Continue your lesson and keep the chain unbroken.',
  },
  {
    title: 'Keep Your Wird Going',
    body: 'You paused on Page {page} of Surah {surah}. Return for a brief reading and fill your day with light.',
  },
  {
    title: 'Surah {surah} Awaits',
    body: 'Your last stop is Page {page}. Five calm minutes with the Quran can shift the rest of your day.',
  },
  {
    title: 'Return to Page {page}',
    body: "Your spot in Surah {surah} hasn't moved. Recite a few lines and add another good deed to your record.",
  },
  {
    title: 'Time for a Few Verses',
    body: 'Pick up Surah {surah} at Page {page}. Small daily steps with the Quran are the most beloved to Allah.',
  },
];

function fisherYatesShuffle(indices: number[], rng: () => number): number[] {
  const arr = [...indices];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

/**
 * Draws the next template index from the persistent shuffle-bag.
 * Reshuffles all 15 indices only when `deckOrder` is empty, and swaps `newDeck[0]` with `newDeck[1]`
 * if `newDeck[0] === lastTemplateIndex` so consecutive reminders NEVER repeat back-to-back.
 */
export function drawNextTemplateIndex(
  prefs: ReminderPrefs,
  rng: () => number = Math.random
): { templateIndex: number; nextPrefs: ReminderPrefs } {
  const total = AYAH_REMINDER_TEMPLATES.length;
  let deck = prefs.deckOrder.filter((n) => Number.isInteger(n) && n >= 0 && n < total);

  if (deck.length === 0) {
    deck = fisherYatesShuffle(
      Array.from({ length: total }, (_, i) => i),
      rng
    );
    if (prefs.lastTemplateIndex !== null && deck.length > 1 && deck[0] === prefs.lastTemplateIndex) {
      const tmp = deck[0];
      deck[0] = deck[1];
      deck[1] = tmp;
    }
  }

  const [templateIndex, ...remaining] = deck;
  return {
    templateIndex,
    nextPrefs: {
      ...prefs,
      deckOrder: remaining,
      lastTemplateIndex: templateIndex,
    },
  };
}

export interface RenderedReminderCopy {
  title: string;
  body: string;
  templateIndex: number;
  nextPrefs: ReminderPrefs;
}

/**
 * Formats a dignified Title + Body reminder for any resolved `StartupTarget`.
 * Uses Ayah-level templates when an explicit stop or selection exists, and
 * clean Page-only fallback templates when `VIEWED_PAGE` has no specific Ayah mark.
 */
export function drawNextReminderCopy(
  prefs: ReminderPrefs,
  target: StartupTarget,
  rng: () => number = Math.random
): RenderedReminderCopy {
  const { templateIndex, nextPrefs } = drawNextTemplateIndex(prefs, rng);

  if (target.kind === 'VIEWED_PAGE') {
    const tpl = PAGE_REMINDER_TEMPLATES[templateIndex];
    const surah = target.anchor.surahName || `Surah ${target.anchor.surahId}`;
    const page = String(Math.max(1, target.anchor.pageNumber));
    return {
      title: tpl.title.replace(/\{surah\}/g, surah).replace(/\{page\}/g, page),
      body: tpl.body.replace(/\{surah\}/g, surah).replace(/\{page\}/g, page),
      templateIndex,
      nextPrefs,
    };
  }

  const tpl = AYAH_REMINDER_TEMPLATES[templateIndex];
  const surah =
    target.kind === 'DEFAULT_START'
      ? 'Al-Faatiha'
      : target.anchor.surahName || `Surah ${target.anchor.surahId}`;
  const ayah =
    target.kind === 'DEFAULT_START'
      ? String(target.ayahNumber)
      : String(target.anchor.ayahNumber);

  return {
    title: tpl.title.replace(/\{surah\}/g, surah).replace(/\{ayah\}/g, ayah),
    body: tpl.body.replace(/\{surah\}/g, surah).replace(/\{ayah\}/g, ayah),
    templateIndex,
    nextPrefs,
  };
}
