/**
 * Taffarus Tadabbur — Reading Continuity React Hook
 *
 * Cleanly decoupled from Prompt 1's gesture and audio internals.
 * Integrates via:
 *  - Ayah ending symbol (﴿١﴾) `Mark Stop` / `Marked Stop` hook
 *  - Read-only selection commit observer (`captureSelection`)
 *  - IntersectionObserver (`rootMargin: '-10% 0px -75% 0px'`) + 400ms scroll settle
 *  - 600ms mount/restoration guard so startup auto-scroll never corrupts saved progress
 *  - Multi-platform synchronous `flushOnExit()` + 20-hour local reminder lifecycle
 *  - Instant startup jump + 2.5s `.tadabbur-return-highlight` orientation pulse
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import type { AyahRecord, SurahPackContent } from '../types';
import type { MushafPage } from '../mushafPagination';
import { saveLastMushafPosition } from '../tadabburState';
import { notifyContinueStripUpdated } from '../vaults/continueProgressStore';
import {
  buildExitFlushState,
  loadReadingProgressState,
  resolveStartupTarget,
  saveReadingProgressState,
  toggleExplicitStopAnchor,
  updateLastSelectionAnchor,
  updateLastViewedPageAnchor,
  updateReminderPrefs,
} from './readingProgressStore';
import { reminderScheduler } from './reminderScheduler';
import type {
  ExplicitStopAnchor,
  LastSelectionAnchor,
  LastViewedPageAnchor,
  ReadingProgressState,
  StartupTarget,
} from './types';

const SCROLL_SETTLE_DEBOUNCE_MS = 400;
const MOUNT_RESTORE_GUARD_MS = 600;
const RETURN_HIGHLIGHT_DURATION_MS = 2500;

export interface ReturnHighlightCue {
  kind: 'EXPLICIT_STOP' | 'PAGE_SELECTION' | 'VIEWED_PAGE';
  surahId: number;
  ayahKey: string;
  ayahNumber: number;
  wordStartIndex?: number;
  wordEndIndex?: number;
  endAyahNumber?: number;
}

export interface UseReadingContinuityOptions {
  basePath?: string;
  initialSurah?: number;
  initialAyah?: number;
  initialPage?: number; // 1-based page from ?page=N deep link
  fromReminder?: boolean;
  pack: SurahPackContent | null;
  currentPage: MushafPage | null;
  translationOn: boolean;
  scrollCanvasRef: React.RefObject<HTMLDivElement | null>;
  pageContainerRef: React.RefObject<HTMLDivElement | null>;
  onToast: (message: string) => void;
  onBeforeExit?: () => void;
}

export interface UseReadingContinuityResult {
  progressState: ReadingProgressState;
  startupTarget: StartupTarget;
  initialSurahId: number;
  initialPageIndex: number;
  returnHighlight: ReturnHighlightCue | null;
  showReminderOptInPrompt: boolean;
  isAyahMarkedStop: (surahId: number, ayahNumber: number) => boolean;
  isWordInReturnHighlight: (ayah: AyahRecord, wordIndex: number) => boolean;
  isAyahInReturnHighlight: (ayah: AyahRecord) => boolean;
  toggleMarkStop: (anchor: Omit<ExplicitStopAnchor, 'updatedAt'>) => void;
  captureSelection: (anchor: Omit<LastSelectionAnchor, 'updatedAt'>) => void;
  recordUserPageTurn: (
    surahObj: SurahPackContent,
    pageIndexZeroBased: number,
    topAyahNumber: number
  ) => void;
  handleCanvasScroll: () => void;
  handleEnableReminders: () => Promise<void>;
  handleDismissReminderPrompt: () => void;
  handleToggleRemindersSetting: () => Promise<void>;
  flushOnExit: () => void;
}

export function useReadingContinuity(
  options: UseReadingContinuityOptions
): UseReadingContinuityResult {
  const {
    basePath = '/tadabbur',
    initialSurah,
    initialAyah,
    initialPage,
    fromReminder,
    pack,
    currentPage,
    translationOn,
    scrollCanvasRef,
    pageContainerRef,
    onToast,
    onBeforeExit,
  } = options;

  const initialLoaded = useMemo(() => loadReadingProgressState(), []);
  const [progressState, setProgressState] = useState<ReadingProgressState>(initialLoaded);
  const progressRef = useRef<ReadingProgressState>(initialLoaded);
  progressRef.current = progressState;

  // Deep-link route overrides storage cleanly (e.g. /tadabbur/2/142?from=reminder or /tadabbur/2?page=22&from=reminder)
  const startupTarget: StartupTarget = useMemo(() => {
    if (initialSurah && initialSurah >= 1 && initialSurah <= 114) {
      if (initialAyah && initialAyah >= 1) {
        return {
          kind: 'EXPLICIT_STOP',
          anchor: {
            surahId: initialSurah,
            surahName: `Surah ${initialSurah}`,
            ayahId: initialAyah,
            ayahNumber: initialAyah,
            pageNumber: Math.max(1, initialPage || 1),
            updatedAt: Date.now(),
          },
        };
      }
      if (initialPage && initialPage >= 1) {
        return {
          kind: 'VIEWED_PAGE',
          anchor: {
            surahId: initialSurah,
            surahName: `Surah ${initialSurah}`,
            pageNumber: initialPage,
            topVisibleAyahId: 1,
            topVisibleAyahNumber: 1,
            updatedAt: Date.now(),
          },
        };
      }
      return {
        kind: 'DEFAULT_START',
        surahId: 1,
        ayahNumber: 1,
      };
    }
    return resolveStartupTarget(initialLoaded);
  }, [initialSurah, initialAyah, initialPage, initialLoaded]);

  const initialSurahId =
    initialSurah && initialSurah >= 1 && initialSurah <= 114
      ? initialSurah
      : startupTarget.kind === 'DEFAULT_START'
        ? startupTarget.surahId
        : startupTarget.anchor.surahId;

  const initialPageIndex =
    initialSurah && initialPage && initialPage >= 1
      ? initialPage - 1
      : initialSurah
        ? 0
        : startupTarget.kind === 'DEFAULT_START'
          ? 0
          : Math.max(0, startupTarget.anchor.pageNumber - 1);

  const [returnHighlight, setReturnHighlight] = useState<ReturnHighlightCue | null>(null);
  const [showReminderOptInPrompt, setShowReminderOptInPrompt] = useState<boolean>(false);

  // Refs for mount guard, IntersectionObserver anchor, scroll debounce & timers
  const mountGuardUntilRef = useRef<number>(Date.now() + MOUNT_RESTORE_GUARD_MS);
  const startupConsumedRef = useRef<boolean>(false);
  const visibleAyahSetRef = useRef<Set<number>>(new Set());
  const currentVisibleAnchorRef = useRef<{
    anchor: Omit<LastViewedPageAnchor, 'updatedAt'>;
    updatedAt: number;
  } | null>(null);
  const scrollDebounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitFlushedAtRef = useRef<number>(0);

  const packRef = useRef<SurahPackContent | null>(pack);
  packRef.current = pack;
  const currentPageRef = useRef<MushafPage | null>(currentPage);
  currentPageRef.current = currentPage;
  const onBeforeExitRef = useRef(onBeforeExit);
  onBeforeExitRef.current = onBeforeExit;

  // 1. Cancel any pending 20-hour reminder IMMEDIATELY on mounting the Quran reader
  useEffect(() => {
    reminderScheduler.cancelPending();
    return () => {
      if (scrollDebounceTimerRef.current) clearTimeout(scrollDebounceTimerRef.current);
      if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    };
  }, []);

  // Helper to commit & persist ReadingProgressState synchronously
  const commitState = useCallback((next: ReadingProgressState) => {
    progressRef.current = next;
    setProgressState(next);
    saveReadingProgressState(next);
    notifyContinueStripUpdated();
  }, []);

  // 2. Startup Restoration Jump + 2.5s Return Highlight Pulse (NEVER opens study sheet)
  useEffect(() => {
    if (Platform.OS !== 'web' || startupConsumedRef.current) return;
    if (!pack || !currentPage || pack.surah !== initialSurahId) return;

    // Wait until the resolved target Ayah/page is actually rendered in DOM
    if (startupTarget.kind === 'DEFAULT_START') {
      startupConsumedRef.current = true;
      return;
    }

    const expectedPageIdx = Math.max(0, startupTarget.anchor.pageNumber - 1);
    const targetAyahNum =
      startupTarget.kind === 'VIEWED_PAGE'
        ? startupTarget.anchor.topVisibleAyahNumber
        : startupTarget.anchor.ayahNumber;
    const targetAyahKey = `${initialSurahId}:${targetAyahNum}`;

    // Wait for page sync if pageIndex hasn't updated to expectedPage yet
    const pageHasAyah = currentPage.ayahs.some((a) => a.key === targetAyahKey);
    const onExpectedPage = currentPage.pageIndex === expectedPageIdx;
    if (!pageHasAyah && !onExpectedPage) {
      return;
    }

    startupConsumedRef.current = true;
    // Extend 600ms guard from moment of restoration jump so auto-scroll cannot overwrite lastViewedPage
    mountGuardUntilRef.current = Date.now() + MOUNT_RESTORE_GUARD_MS;

    const resolvedAyah =
      currentPage.ayahs.find((a) => a.key === targetAyahKey) || currentPage.ayahs[0];
    if (!resolvedAyah) return;

    // Instant jump inside scrollCanvasRef (no disorienting smooth scroll, never shifts outer header)
    const canvasEl = scrollCanvasRef.current;
    const ayahEl = pageContainerRef.current?.querySelector(
      `[data-ayah-key="${resolvedAyah.key}"]`
    ) as HTMLElement | null;
    if (canvasEl && ayahEl) {
      const cRect = canvasEl.getBoundingClientRect();
      const aRect = ayahEl.getBoundingClientRect();
      const targetScrollTop =
        canvasEl.scrollTop +
        (aRect.top - cRect.top) -
        Math.max(24, (cRect.height - aRect.height) / 2);
      canvasEl.scrollTo({
        top: Math.max(0, targetScrollTop),
        behavior: 'auto',
      });
    }

    // Only highlight if restored from saved progress or reminder deep link
    const shouldPulse =
      Boolean(fromReminder) ||
      Boolean(initialAyah) ||
      Boolean(initialPage) ||
      !initialSurah;

    if (!shouldPulse) return;

    const cue: ReturnHighlightCue =
      startupTarget.kind === 'PAGE_SELECTION'
        ? {
            kind: 'PAGE_SELECTION',
            surahId: resolvedAyah.surah,
            ayahKey: resolvedAyah.key,
            ayahNumber: resolvedAyah.ayah,
            wordStartIndex: startupTarget.anchor.wordStartIndex,
            wordEndIndex: startupTarget.anchor.wordEndIndex,
            endAyahNumber: startupTarget.anchor.endAyahNumber,
          }
        : startupTarget.kind === 'EXPLICIT_STOP'
          ? {
              kind: 'EXPLICIT_STOP',
              surahId: resolvedAyah.surah,
              ayahKey: resolvedAyah.key,
              ayahNumber: resolvedAyah.ayah,
            }
          : {
              kind: 'VIEWED_PAGE',
              surahId: resolvedAyah.surah,
              ayahKey: resolvedAyah.key,
              ayahNumber: resolvedAyah.ayah,
            };

    setReturnHighlight(cue);
    if (highlightTimerRef.current) clearTimeout(highlightTimerRef.current);
    highlightTimerRef.current = setTimeout(() => {
      setReturnHighlight(null);
    }, RETURN_HIGHLIGHT_DURATION_MS);
  }, [
    pack,
    currentPage,
    initialSurahId,
    initialSurah,
    initialAyah,
    initialPage,
    fromReminder,
    startupTarget,
    scrollCanvasRef,
    pageContainerRef,
  ]);

  // 3. IntersectionObserver (`rootMargin: '-10% 0px -75% 0px'`) targeting upper reading band
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof IntersectionObserver === 'undefined') return;
    const rootEl = scrollCanvasRef.current;
    if (!rootEl || !pack || !currentPage) return;

    visibleAyahSetRef.current.clear();
    const nodes = Array.from(rootEl.querySelectorAll('[data-ayah-num]')) as HTMLElement[];
    if (nodes.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const num = Number((entry.target as HTMLElement).getAttribute('data-ayah-num'));
          if (!Number.isInteger(num)) continue;
          if (entry.isIntersecting) visibleAyahSetRef.current.add(num);
          else visibleAyahSetRef.current.delete(num);
        }

        // Ignore mount/restoration scroll events during initial 600ms guard window
        if (Date.now() < mountGuardUntilRef.current) return;

        const p = packRef.current;
        const cp = currentPageRef.current;
        if (!p || !cp || cp.ayahs.length === 0) return;

        const visibleSorted = Array.from(visibleAyahSetRef.current).sort((a, b) => a - b);
        const topNum = visibleSorted[0] ?? cp.ayahs[0].ayah;
        currentVisibleAnchorRef.current = {
          anchor: {
            surahId: p.surah,
            surahName: p.name_en,
            pageNumber: cp.pageIndex + 1,
            topVisibleAyahId: topNum,
            topVisibleAyahNumber: topNum,
          },
          updatedAt: Date.now(),
        };
      },
      {
        root: rootEl,
        rootMargin: '-10% 0px -75% 0px',
        threshold: 0,
      }
    );

    nodes.forEach((n) => observer.observe(n));
    return () => observer.disconnect();
  }, [pack?.surah, currentPage?.pageIndex, translationOn, scrollCanvasRef]);

  // Debounced 400ms scroll settle writer
  const handleCanvasScroll = useCallback(() => {
    if (Date.now() < mountGuardUntilRef.current) return;

    const p = packRef.current;
    const cp = currentPageRef.current;
    if (p && cp && cp.ayahs.length > 0) {
      const visibleSorted = Array.from(visibleAyahSetRef.current).sort((a, b) => a - b);
      const topNum = visibleSorted[0] ?? cp.ayahs[0].ayah;
      currentVisibleAnchorRef.current = {
        anchor: {
          surahId: p.surah,
          surahName: p.name_en,
          pageNumber: cp.pageIndex + 1,
          topVisibleAyahId: topNum,
          topVisibleAyahNumber: topNum,
        },
        updatedAt: Date.now(),
      };
    }

    if (scrollDebounceTimerRef.current) clearTimeout(scrollDebounceTimerRef.current);
    scrollDebounceTimerRef.current = setTimeout(() => {
      if (Date.now() < mountGuardUntilRef.current) return;
      const pending = currentVisibleAnchorRef.current;
      if (!pending) return;
      saveLastMushafPosition(pending.anchor.surahId, Math.max(0, pending.anchor.pageNumber - 1));
      const next = updateLastViewedPageAnchor(
        progressRef.current,
        pending.anchor,
        pending.updatedAt
      );
      commitState(next);
    }, SCROLL_SETTLE_DEBOUNCE_MS);
  }, [commitState]);

  // Explicit user page turn (Next / Prev / Surah jump) writes immediately
  const recordUserPageTurn = useCallback(
    (surahObj: SurahPackContent, pageIndexZeroBased: number, topAyahNumber: number) => {
      const now = Date.now();
      const anchor: Omit<LastViewedPageAnchor, 'updatedAt'> = {
        surahId: surahObj.surah,
        surahName: surahObj.name_en,
        pageNumber: pageIndexZeroBased + 1,
        topVisibleAyahId: topAyahNumber,
        topVisibleAyahNumber: topAyahNumber,
      };
      currentVisibleAnchorRef.current = { anchor, updatedAt: now };
      saveLastMushafPosition(surahObj.surah, pageIndexZeroBased);
      const next = updateLastViewedPageAnchor(progressRef.current, anchor, now);
      commitState(next);
    },
    [commitState]
  );

  // Read-only selection observer callback (called whenever Prompt 1 commits a selection)
  const captureSelection = useCallback(
    (anchor: Omit<LastSelectionAnchor, 'updatedAt'>) => {
      const next = updateLastSelectionAnchor(progressRef.current, anchor, Date.now());
      commitState(next);
    },
    [commitState]
  );

  // `Mark Stop` / `Marked Stop` toggle inside the ﴿١﴾ Ayah action menu
  const toggleMarkStop = useCallback(
    (anchor: Omit<ExplicitStopAnchor, 'updatedAt'>) => {
      const now = Date.now();
      const { next: toggledState, marked } = toggleExplicitStopAnchor(
        progressRef.current,
        anchor,
        now
      );

      let finalState = toggledState;

      if (marked) {
        onToast(`Saved stop at Surah ${anchor.surahName}, Ayah ${anchor.ayahNumber}.`);

        // First-time respectful opt-in prompt (never asked on app launch!)
        if (!finalState.reminderPrefs.permissionPrompted) {
          setShowReminderOptInPrompt(true);
        } else if (finalState.reminderPrefs.enabled) {
          const target = resolveStartupTarget(finalState);
          const { nextPrefs } = reminderScheduler.schedule(
            target,
            finalState.reminderPrefs,
            now,
            basePath
          );
          finalState = updateReminderPrefs(finalState, nextPrefs);
        }
      } else {
        onToast('Daily stop cleared.');
      }

      commitState(finalState);
    },
    [basePath, commitState, onToast]
  );

  // Inline opt-in prompt: Enable 20-hour reminders
  const handleEnableReminders = useCallback(async () => {
    setShowReminderOptInPrompt(false);
    const granted = await reminderScheduler.requestPermission();
    const now = Date.now();
    let next = updateReminderPrefs(progressRef.current, {
      enabled: granted,
      permissionPrompted: true,
    });

    if (granted) {
      const target = resolveStartupTarget(next);
      const { nextPrefs } = reminderScheduler.schedule(target, next.reminderPrefs, now, basePath);
      next = updateReminderPrefs(next, nextPrefs);
      onToast('20-hour Quran reminder enabled.');
    } else {
      onToast('Notifications remain off in browser settings.');
    }

    commitState(next);
  }, [basePath, commitState, onToast]);

  // Inline opt-in prompt: Not now
  const handleDismissReminderPrompt = useCallback(() => {
    setShowReminderOptInPrompt(false);
    const next = updateReminderPrefs(progressRef.current, {
      enabled: false,
      permissionPrompted: true,
    });
    commitState(next);
  }, [commitState]);

  // Tadabbur Settings toggle for 20-hour reminders
  const handleToggleRemindersSetting = useCallback(async () => {
    const currentlyEnabled = progressRef.current.reminderPrefs.enabled;
    if (currentlyEnabled) {
      reminderScheduler.cancelPending();
      const next = updateReminderPrefs(progressRef.current, {
        enabled: false,
        permissionPrompted: true,
      });
      commitState(next);
      onToast('20-hour reminder turned off.');
      return;
    }

    const granted = await reminderScheduler.requestPermission();
    const now = Date.now();
    let next = updateReminderPrefs(progressRef.current, {
      enabled: granted,
      permissionPrompted: true,
    });
    if (granted) {
      const target = resolveStartupTarget(next);
      const { nextPrefs } = reminderScheduler.schedule(target, next.reminderPrefs, now, basePath);
      next = updateReminderPrefs(next, nextPrefs);
      onToast('20-hour reminder enabled.');
    } else {
      onToast('Notification permission denied.');
    }
    commitState(next);
  }, [basePath, commitState, onToast]);

  // 4. Idempotent Multi-Platform Synchronous Exit Flush
  const flushOnExit = useCallback(() => {
    const now = Date.now();
    // Deduplicate back-to-back visibilitychange + pagehide within 150ms
    if (now - exitFlushedAtRef.current < 150) return;
    exitFlushedAtRef.current = now;

    try {
      onBeforeExitRef.current?.();
    } catch {
      // ignore
    }

    const unsettled = currentVisibleAnchorRef.current;
    let next = buildExitFlushState(
      progressRef.current,
      unsettled?.anchor ?? null,
      unsettled?.updatedAt ?? null,
      now
    );

    // Resolve latest anchor & schedule single-shot 20-hour reminder (ID 2001) if enabled
    const target = resolveStartupTarget(next);
    if (next.reminderPrefs.enabled) {
      const { nextPrefs } = reminderScheduler.schedule(target, next.reminderPrefs, now, basePath);
      next = updateReminderPrefs(next, nextPrefs);
    }

    progressRef.current = next;
    saveReadingProgressState(next);
    notifyContinueStripUpdated();
  }, [basePath]);

  // Bind all exit / background boundaries (Web + Capacitor + Tauri v2 + React unmount)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushOnExit();
      } else if (document.visibilityState === 'visible') {
        reminderScheduler.cancelPending();
      }
    };
    const onPageHide = () => flushOnExit();
    const onWindowBlur = () => {
      // Only flush on blur for Tauri desktop shell (prevents firing on standard web address-bar focus)
      if ((globalThis as any)?.__TAURI__) {
        flushOnExit();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('blur', onWindowBlur);

    // Android / iOS Capacitor native lifecycle hook (skip on web where visibilitychange/pagehide handle exit)
    let disposed = false;
    let resolvedCapHandle: { remove?: () => Promise<void> | void } | null = null;
    try {
      const cap = (globalThis as any)?.Capacitor;
      const isNative = typeof cap?.isNativePlatform === 'function' ? Boolean(cap.isNativePlatform()) : false;
      const capApp = isNative ? cap?.Plugins?.App : null;
      if (capApp && typeof capApp.addListener === 'function') {
        Promise.resolve(
          capApp.addListener('appStateChange', ({ isActive }: { isActive: boolean }) => {
            if (!isActive) flushOnExit();
            else reminderScheduler.cancelPending();
          })
        )
          .then((handle: any) => {
            if (disposed) {
              if (handle && typeof handle.remove === 'function') {
                Promise.resolve(handle.remove()).catch(() => {});
              }
            } else {
              resolvedCapHandle = handle;
            }
          })
          .catch(() => {
            // ignore unsupported plugin errors
          });
      }
    } catch {
      // ignore
    }

    // Desktop / Tauri v2 window close hook
    let tauriUnlisten: (() => void) | null = null;
    try {
      const tauriWin = (globalThis as any)?.__TAURI__?.window?.getCurrentWindow?.();
      if (tauriWin?.onCloseRequested) {
        void Promise.resolve(
          tauriWin.onCloseRequested(() => {
            flushOnExit();
          })
        )
          .then((unlisten) => {
            if (disposed) {
              if (typeof unlisten === 'function') unlisten();
            } else if (typeof unlisten === 'function') {
              tauriUnlisten = unlisten;
            }
          })
          .catch(() => {});
      }
    } catch {
      // ignore
    }

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('blur', onWindowBlur);
      try {
        if (resolvedCapHandle && typeof resolvedCapHandle.remove === 'function') {
          Promise.resolve(resolvedCapHandle.remove()).catch(() => {});
        }
      } catch {
        // ignore
      }
      try {
        tauriUnlisten?.();
      } catch {
        // ignore
      }
      flushOnExit();
    };
  }, [flushOnExit]);

  // Helper checks for UI rendering
  const isAyahMarkedStop = useCallback(
    (surahId: number, ayahNumber: number): boolean =>
      progressState.explicitStop !== null &&
      progressState.explicitStop.surahId === surahId &&
      progressState.explicitStop.ayahNumber === ayahNumber,
    [progressState.explicitStop]
  );

  const isAyahInReturnHighlight = useCallback(
    (ayah: AyahRecord): boolean => {
      if (!returnHighlight || returnHighlight.surahId !== ayah.surah) return false;
      if (returnHighlight.kind === 'EXPLICIT_STOP' || returnHighlight.kind === 'VIEWED_PAGE') {
        return returnHighlight.ayahKey === ayah.key;
      }
      return false;
    },
    [returnHighlight]
  );

  const isWordInReturnHighlight = useCallback(
    (ayah: AyahRecord, wordIndex: number): boolean => {
      if (!returnHighlight || returnHighlight.surahId !== ayah.surah) return false;
      if (returnHighlight.kind === 'EXPLICIT_STOP' || returnHighlight.kind === 'VIEWED_PAGE') {
        return returnHighlight.ayahKey === ayah.key;
      }
      if (returnHighlight.kind === 'PAGE_SELECTION') {
        const startAyah = returnHighlight.ayahNumber;
        const endAyah = returnHighlight.endAyahNumber ?? startAyah;
        if (ayah.ayah < startAyah || ayah.ayah > endAyah) return false;
        if (startAyah === endAyah) {
          return (
            wordIndex >= (returnHighlight.wordStartIndex ?? 0) &&
            wordIndex <= (returnHighlight.wordEndIndex ?? ayah.words.length - 1)
          );
        }
        if (ayah.ayah === startAyah) return wordIndex >= (returnHighlight.wordStartIndex ?? 0);
        if (ayah.ayah === endAyah) {
          return wordIndex <= (returnHighlight.wordEndIndex ?? ayah.words.length - 1);
        }
        return true;
      }
      return false;
    },
    [returnHighlight]
  );

  return {
    progressState,
    startupTarget,
    initialSurahId,
    initialPageIndex,
    returnHighlight,
    showReminderOptInPrompt,
    isAyahMarkedStop,
    isWordInReturnHighlight,
    isAyahInReturnHighlight,
    toggleMarkStop,
    captureSelection,
    recordUserPageTurn,
    handleCanvasScroll,
    handleEnableReminders,
    handleDismissReminderPrompt,
    handleToggleRemindersSetting,
    flushOnExit,
  };
}
