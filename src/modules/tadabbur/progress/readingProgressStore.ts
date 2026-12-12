/**
 * Taffarus Tadabbur — Synchronous Reading Progress Store &
 * Deterministic "Maximum Updated Version" Startup Priority Engine
 */

import type {
  ExplicitStopAnchor,
  LastSelectionAnchor,
  LastViewedPageAnchor,
  ReadingProgressState,
  ReminderPrefs,
  StartupTarget,
} from './types';

export const READING_PROGRESS_STORAGE_KEY = 'lawaih_tadabbur_reading_progress_v1';

function safeStorage(): Storage | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore storage access errors
  }
  return null;
}

export function createDefaultReminderPrefs(): ReminderPrefs {
  return {
    enabled: false,
    permissionPrompted: false,
    deckOrder: [],
    lastTemplateIndex: null,
  };
}

export function createDefaultReadingProgressState(): ReadingProgressState {
  return {
    schemaVersion: 1,
    explicitStop: null,
    lastSelection: null,
    lastViewedPage: null,
    lastExitAt: null,
    reminderPrefs: createDefaultReminderPrefs(),
  };
}

function isSurahId(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 114;
}

function isPosInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1;
}

function isNonNegInt(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 0;
}

function sanitizeExplicitStop(raw: any): ExplicitStopAnchor | null {
  if (!raw || !isSurahId(raw.surahId) || typeof raw.updatedAt !== 'number') return null;
  const ayahNumber = isPosInt(raw.ayahNumber)
    ? raw.ayahNumber
    : isPosInt(raw.ayahId)
      ? raw.ayahId
      : null;
  if (!ayahNumber) return null;
  const ayahId = isPosInt(raw.ayahId) ? raw.ayahId : ayahNumber;
  const pageNumber = isPosInt(raw.pageNumber)
    ? raw.pageNumber
    : isNonNegInt(raw.pageNumber)
      ? raw.pageNumber + 1
      : 1;

  return {
    surahId: raw.surahId,
    surahName: String(raw.surahName || `Surah ${raw.surahId}`),
    ayahId,
    ayahNumber,
    pageNumber,
    updatedAt: raw.updatedAt,
  };
}

function sanitizeLastSelection(raw: any): LastSelectionAnchor | null {
  if (
    !raw ||
    !isSurahId(raw.surahId) ||
    !isNonNegInt(raw.wordStartIndex) ||
    !isNonNegInt(raw.wordEndIndex) ||
    typeof raw.updatedAt !== 'number'
  ) {
    return null;
  }
  const ayahNumber = isPosInt(raw.ayahNumber)
    ? raw.ayahNumber
    : isPosInt(raw.ayahId)
      ? raw.ayahId
      : null;
  if (!ayahNumber) return null;
  const ayahId = isPosInt(raw.ayahId) ? raw.ayahId : ayahNumber;
  const pageNumber = isPosInt(raw.pageNumber)
    ? raw.pageNumber
    : isNonNegInt(raw.pageNumber)
      ? raw.pageNumber + 1
      : 1;

  return {
    surahId: raw.surahId,
    surahName: String(raw.surahName || `Surah ${raw.surahId}`),
    ayahId,
    ayahNumber,
    wordStartIndex: raw.wordStartIndex,
    wordEndIndex: raw.wordEndIndex,
    endAyahNumber: isPosInt(raw.endAyahNumber) ? raw.endAyahNumber : undefined,
    isFullAyah: Boolean(raw.isFullAyah),
    pageNumber,
    updatedAt: raw.updatedAt,
  };
}

function sanitizeLastViewedPage(raw: any): LastViewedPageAnchor | null {
  if (!raw || !isSurahId(raw.surahId) || typeof raw.updatedAt !== 'number') return null;
  const topVisibleAyahNumber = isPosInt(raw.topVisibleAyahNumber)
    ? raw.topVisibleAyahNumber
    : isPosInt(raw.topVisibleAyahId)
      ? raw.topVisibleAyahId
      : 1;
  const topVisibleAyahId = isPosInt(raw.topVisibleAyahId)
    ? raw.topVisibleAyahId
    : topVisibleAyahNumber;
  const pageNumber = isPosInt(raw.pageNumber)
    ? raw.pageNumber
    : isNonNegInt(raw.pageNumber)
      ? raw.pageNumber + 1
      : 1;

  return {
    surahId: raw.surahId,
    surahName: String(raw.surahName || `Surah ${raw.surahId}`),
    pageNumber,
    topVisibleAyahId,
    topVisibleAyahNumber,
    updatedAt: raw.updatedAt,
  };
}

function sanitizeReminderPrefs(raw: any): ReminderPrefs {
  if (!raw || typeof raw !== 'object') return createDefaultReminderPrefs();
  return {
    enabled: Boolean(raw.enabled),
    permissionPrompted: Boolean(raw.permissionPrompted),
    deckOrder: Array.isArray(raw.deckOrder)
      ? raw.deckOrder.filter((n: unknown) => typeof n === 'number' && Number.isInteger(n))
      : [],
    lastTemplateIndex:
      typeof raw.lastTemplateIndex === 'number' && Number.isInteger(raw.lastTemplateIndex)
        ? raw.lastTemplateIndex
        : null,
  };
}

/**
 * Loads persisted ReadingProgressState synchronously from localStorage.
 * Safely migrates any pre-schemaVersion shape without throwing.
 */
export function loadReadingProgressState(
  storage: Pick<Storage, 'getItem'> | null = safeStorage()
): ReadingProgressState {
  const raw = storage?.getItem(READING_PROGRESS_STORAGE_KEY);
  if (!raw) return createDefaultReadingProgressState();
  try {
    const parsed = JSON.parse(raw);
    return {
      schemaVersion: 1,
      explicitStop: sanitizeExplicitStop(parsed?.explicitStop),
      lastSelection: sanitizeLastSelection(parsed?.lastSelection),
      lastViewedPage: sanitizeLastViewedPage(parsed?.lastViewedPage),
      lastExitAt: typeof parsed?.lastExitAt === 'number' ? parsed.lastExitAt : null,
      reminderPrefs: sanitizeReminderPrefs(parsed?.reminderPrefs),
    };
  } catch {
    return createDefaultReadingProgressState();
  }
}

/**
 * Synchronous write to localStorage — guaranteed to survive abrupt OS process exit/backgrounding.
 */
export function saveReadingProgressState(
  state: ReadingProgressState,
  storage: Pick<Storage, 'setItem'> | null = safeStorage()
): void {
  try {
    storage?.setItem(READING_PROGRESS_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Pure toggle for the single active daily reading stop (`Mark Stop` / `Marked Stop`).
 * - Marking a new Ayah replaces any previous stop cleanly.
 * - Tapping `Marked Stop` again on the same Ayah clears `explicitStop` to null.
 */
export function toggleExplicitStopAnchor(
  state: ReadingProgressState,
  anchor: Omit<ExplicitStopAnchor, 'updatedAt'>,
  nowMs = Date.now()
): { next: ReadingProgressState; marked: boolean } {
  const isSame =
    state.explicitStop !== null &&
    state.explicitStop.surahId === anchor.surahId &&
    state.explicitStop.ayahNumber === anchor.ayahNumber;

  if (isSame) {
    return {
      next: {
        ...state,
        explicitStop: null,
      },
      marked: false,
    };
  }

  return {
    next: {
      ...state,
      explicitStop: {
        ...anchor,
        updatedAt: nowMs,
      },
    },
    marked: true,
  };
}

export function updateLastSelectionAnchor(
  state: ReadingProgressState,
  anchor: Omit<LastSelectionAnchor, 'updatedAt'>,
  nowMs = Date.now()
): ReadingProgressState {
  return {
    ...state,
    lastSelection: {
      ...anchor,
      updatedAt: nowMs,
    },
  };
}

export function updateLastViewedPageAnchor(
  state: ReadingProgressState,
  anchor: Omit<LastViewedPageAnchor, 'updatedAt'>,
  nowMs = Date.now()
): ReadingProgressState {
  return {
    ...state,
    lastViewedPage: {
      ...anchor,
      updatedAt: nowMs,
    },
  };
}

export function updateReminderPrefs(
  state: ReadingProgressState,
  patch: Partial<ReminderPrefs>
): ReadingProgressState {
  return {
    ...state,
    reminderPrefs: {
      ...state.reminderPrefs,
      ...patch,
    },
  };
}

/**
 * Computes the exact synchronous flush snapshot when exiting / backgrounding.
 * If an unsettled `visibleAnchor` has a newer reading location than the persisted
 * `lastViewedPage`, writes it immediately before stamping `lastExitAt`.
 */
export function buildExitFlushState(
  state: ReadingProgressState,
  unsettledVisibleAnchor: Omit<LastViewedPageAnchor, 'updatedAt'> | null,
  unsettledUpdatedAt: number | null,
  nowMs = Date.now()
): ReadingProgressState {
  let next = state;

  if (
    unsettledVisibleAnchor &&
    unsettledUpdatedAt !== null &&
    (!state.lastViewedPage ||
      unsettledUpdatedAt > state.lastViewedPage.updatedAt ||
      unsettledVisibleAnchor.surahId !== state.lastViewedPage.surahId ||
      unsettledVisibleAnchor.pageNumber !== state.lastViewedPage.pageNumber ||
      unsettledVisibleAnchor.topVisibleAyahNumber !== state.lastViewedPage.topVisibleAyahNumber)
  ) {
    // Do not overwrite an explicitStop taken on the same page after the last scroll
    const explicitStopNewerOnSamePage =
      state.explicitStop !== null &&
      state.explicitStop.surahId === unsettledVisibleAnchor.surahId &&
      state.explicitStop.pageNumber === unsettledVisibleAnchor.pageNumber &&
      state.explicitStop.updatedAt >= unsettledUpdatedAt;

    if (!explicitStopNewerOnSamePage) {
      next = updateLastViewedPageAnchor(next, unsettledVisibleAnchor, unsettledUpdatedAt);
    }
  }

  return {
    ...next,
    lastExitAt: nowMs,
  };
}

/**
 * Deterministic "Maximum Updated Version" Startup Priority Engine:
 *
 * 1. Explicit "Mark Stop" wins if it is the newest action (or no newer page scroll occurred after it).
 * 2. Otherwise evaluate the most recently viewed page:
 *    2a. User selected word(s)/Ayah on THIS SAME page -> restore page + highlight exact selection.
 *    2b. Selection was on a DIFFERENT (earlier) page, or none exists -> current page takes strict priority.
 * 3. Edge fallback if only a selection exists.
 * 4. First-time user default -> Surah 1, Ayah 1.
 */
export function resolveStartupTarget(state: ReadingProgressState): StartupTarget {
  const { explicitStop, lastSelection, lastViewedPage } = state;

  // 1. Explicit "Mark Stop" wins if it is the newest action (or no newer page scroll occurred after it)
  if (explicitStop && (!lastViewedPage || explicitStop.updatedAt >= lastViewedPage.updatedAt)) {
    return { kind: 'EXPLICIT_STOP', anchor: explicitStop };
  }

  // 2. Otherwise evaluate the most recently viewed page ("Maximum Updated Version")
  if (lastViewedPage) {
    // 2a. User selected word(s)/Ayah on THIS SAME page -> restore page + highlight exact selection
    if (
      lastSelection &&
      lastSelection.surahId === lastViewedPage.surahId &&
      lastSelection.pageNumber === lastViewedPage.pageNumber
    ) {
      return { kind: 'PAGE_SELECTION', anchor: lastSelection };
    }

    // 2b. Selection was on a DIFFERENT (earlier) page, or no selection exists -> current page takes strict priority
    return { kind: 'VIEWED_PAGE', anchor: lastViewedPage };
  }

  // 3. Edge fallback if only a selection exists
  if (lastSelection) {
    return { kind: 'PAGE_SELECTION', anchor: lastSelection };
  }

  // 4. First-time user default
  return { kind: 'DEFAULT_START', surahId: 1, ayahNumber: 1 };
}
