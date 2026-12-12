/**
 * Taffarus Tadabbur — Unified Continue Progress Bridge
 *
 * - Quran Continue: SINGLE SOURCE OF TRUTH directly reading `resolveStartupTarget()`
 *   from `lawaih_tadabbur_reading_progress_v1` (never duplicates Quran state!).
 * - Hadith Continue: Own isolated key `lawaih_tadabbur_continue_hadith_v1`.
 * - Masail Continue: Own isolated key `lawaih_tadabbur_continue_masail_v1`.
 */

import {
  READING_PROGRESS_STORAGE_KEY,
  loadReadingProgressState,
  resolveStartupTarget,
} from '../progress/readingProgressStore';
import type { StorageLike } from './savedVaultsStore';
import type {
  ContinueHadithAnchor,
  ContinueMasailAnchor,
  ContinueStripSnapshot,
} from './types';

export const CONTINUE_HADITH_STORAGE_KEY = 'lawaih_tadabbur_continue_hadith_v1';
export const CONTINUE_MASAIL_STORAGE_KEY = 'lawaih_tadabbur_continue_masail_v1';

const listeners = new Set<() => void>();
let storageBound = false;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    // ignore
  }
  return null;
}

function emitContinueChange(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // isolate subscriber errors
    }
  }
}

function ensureCrossTabListener(): void {
  if (storageBound || typeof window === 'undefined') return;
  storageBound = true;
  window.addEventListener('storage', (ev) => {
    if (
      ev.key === null ||
      ev.key === READING_PROGRESS_STORAGE_KEY ||
      ev.key === CONTINUE_HADITH_STORAGE_KEY ||
      ev.key === CONTINUE_MASAIL_STORAGE_KEY
    ) {
      emitContinueChange();
    }
  });
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

export function loadContinueHadithAnchor(
  storage?: StorageLike | null
): ContinueHadithAnchor | null {
  const st = storage === undefined ? getDefaultStorage() : storage;
  if (!st) return null;
  const raw = st.getItem(CONTINUE_HADITH_STORAGE_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    if (
      isRecord(p) &&
      typeof p.bookSlug === 'string' &&
      p.bookSlug.length > 0 &&
      typeof p.bookTitle === 'string' &&
      p.bookTitle.length > 0 &&
      typeof p.hadithNumber === 'string' &&
      p.hadithNumber.length > 0 &&
      typeof p.updatedAt === 'number'
    ) {
      return {
        bookSlug: p.bookSlug,
        bookTitle: p.bookTitle,
        hadithNumber: p.hadithNumber,
        chapterTitle: typeof p.chapterTitle === 'string' ? p.chapterTitle : undefined,
        updatedAt: p.updatedAt,
      };
    }
  } catch {
    // recover gracefully
  }
  return null;
}

export function saveContinueHadithAnchor(
  anchor: Omit<ContinueHadithAnchor, 'updatedAt'> & { updatedAt?: number },
  storage?: StorageLike | null
): ContinueHadithAnchor {
  const full: ContinueHadithAnchor = {
    ...anchor,
    updatedAt: typeof anchor.updatedAt === 'number' ? anchor.updatedAt : Date.now(),
  };
  const st = storage === undefined ? getDefaultStorage() : storage;
  if (st) {
    try {
      st.setItem(CONTINUE_HADITH_STORAGE_KEY, JSON.stringify(full));
    } catch {
      // ignore quota errors
    }
  }
  emitContinueChange();
  return full;
}

export function clearContinueHadithAnchor(storage?: StorageLike | null): void {
  const st = storage === undefined ? getDefaultStorage() : storage;
  if (st) {
    try {
      st.setItem(CONTINUE_HADITH_STORAGE_KEY, '');
    } catch {
      // ignore
    }
  }
  emitContinueChange();
}

export function loadContinueMasailAnchor(
  storage?: StorageLike | null
): ContinueMasailAnchor | null {
  const st = storage === undefined ? getDefaultStorage() : storage;
  if (!st) return null;
  const raw = st.getItem(CONTINUE_MASAIL_STORAGE_KEY);
  if (!raw) return null;
  try {
    const p = JSON.parse(raw);
    if (
      isRecord(p) &&
      typeof p.maslaId === 'string' &&
      p.maslaId.length > 0 &&
      typeof p.title === 'string' &&
      p.title.length > 0 &&
      typeof p.updatedAt === 'number'
    ) {
      return {
        maslaId: p.maslaId,
        title: p.title,
        citationLabel: typeof p.citationLabel === 'string' ? p.citationLabel : undefined,
        pdfId: typeof p.pdfId === 'string' ? p.pdfId : undefined,
        pdfPageIndex: typeof p.pdfPageIndex === 'number' ? p.pdfPageIndex : undefined,
        updatedAt: p.updatedAt,
      };
    }
  } catch {
    // recover gracefully
  }
  return null;
}

export function saveContinueMasailAnchor(
  anchor: Omit<ContinueMasailAnchor, 'updatedAt'> & { updatedAt?: number },
  storage?: StorageLike | null
): ContinueMasailAnchor {
  const full: ContinueMasailAnchor = {
    ...anchor,
    updatedAt: typeof anchor.updatedAt === 'number' ? anchor.updatedAt : Date.now(),
  };
  const st = storage === undefined ? getDefaultStorage() : storage;
  if (st) {
    try {
      st.setItem(CONTINUE_MASAIL_STORAGE_KEY, JSON.stringify(full));
    } catch {
      // ignore quota errors
    }
  }
  emitContinueChange();
  return full;
}

export function clearContinueMasailAnchor(storage?: StorageLike | null): void {
  const st = storage === undefined ? getDefaultStorage() : storage;
  if (st) {
    try {
      st.setItem(CONTINUE_MASAIL_STORAGE_KEY, '');
    } catch {
      // ignore
    }
  }
  emitContinueChange();
}

/**
 * Formats the authoritative Quran startup target into a concise single-line Continue label
 * and exact relative path without duplicating `lawaih_tadabbur_reading_progress_v1`.
 */
export function resolveContinueStripSnapshot(
  storage?: StorageLike | null
): ContinueStripSnapshot {
  const readingState = loadReadingProgressState(storage);
  const startupTarget = resolveStartupTarget(readingState);

  let quranLabel = 'Start · Surah Al-Fatihah';
  let quranPath = '/quran';
  let quranHasProgress = false;
  let quranUpdatedAt: number | null = null;

  if (startupTarget.kind === 'EXPLICIT_STOP') {
    const { surahId, surahName, ayahNumber, updatedAt } = startupTarget.anchor;
    quranLabel = `Surah ${surahName} · Ayah ${ayahNumber}`;
    quranPath = `/quran/${surahId}/${ayahNumber}`;
    quranHasProgress = true;
    quranUpdatedAt = updatedAt;
  } else if (startupTarget.kind === 'PAGE_SELECTION') {
    const { surahId, surahName, ayahNumber, updatedAt } = startupTarget.anchor;
    quranLabel = `Surah ${surahName} · Ayah ${ayahNumber}`;
    quranPath = `/quran/${surahId}/${ayahNumber}`;
    quranHasProgress = true;
    quranUpdatedAt = updatedAt;
  } else if (startupTarget.kind === 'VIEWED_PAGE') {
    const { surahId, surahName, pageNumber, updatedAt } = startupTarget.anchor;
    quranLabel = `Surah ${surahName} · Page ${pageNumber}`;
    quranPath = `/quran/${surahId}?page=${pageNumber}`;
    quranHasProgress = true;
    quranUpdatedAt = updatedAt;
  }

  const hadithAnchor = loadContinueHadithAnchor(storage);
  const hadithLabel = hadithAnchor
    ? `${hadithAnchor.bookTitle} · Hadith #${hadithAnchor.hadithNumber}`
    : 'Explore Sihah Sitta';
  const hadithPath = hadithAnchor
    ? `/hadith/${encodeURIComponent(hadithAnchor.bookSlug)}/${encodeURIComponent(hadithAnchor.hadithNumber)}`
    : '/hadith';

  const masailAnchor = loadContinueMasailAnchor(storage);
  const masailLabel = masailAnchor
    ? masailAnchor.citationLabel || masailAnchor.title
    : 'Search Hanafi Masail';
  const masailPath = masailAnchor
    ? `/masail/${encodeURIComponent(masailAnchor.maslaId)}`
    : '/masail';

  return {
    quran: {
      hasProgress: quranHasProgress,
      label: quranLabel,
      relativePath: quranPath,
      updatedAt: quranUpdatedAt,
      startupTarget,
      explicitStop: readingState.explicitStop,
    },
    hadith: {
      hasProgress: Boolean(hadithAnchor),
      label: hadithLabel,
      relativePath: hadithPath,
      updatedAt: hadithAnchor?.updatedAt ?? null,
      anchor: hadithAnchor,
    },
    masail: {
      hasProgress: Boolean(masailAnchor),
      label: masailLabel,
      relativePath: masailPath,
      updatedAt: masailAnchor?.updatedAt ?? null,
      anchor: masailAnchor,
    },
  };
}

export function subscribeContinueStrip(listener: () => void): () => void {
  ensureCrossTabListener();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Call whenever Quran reading progress changes in the same tab so Hub Continue & gold dot refresh instantly.
 */
export function notifyContinueStripUpdated(): void {
  emitContinueChange();
}
