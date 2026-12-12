import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Platform, View, Text, ScrollView } from 'react-native';
import {
  BISMILLAH_UTHMANI,
  EVERYAYAH_RECITERS,
  enrichRealSurah,
  getAyahAudioUrl,
  getCachedAyahTimingTrack,
  getResolvedLanguages,
  getResolvedReciters,
  loadAyahWordTimings,
  loadRealSurahBase,
  loadSurahsMeta,
  loadSurahWordTimings,
  loadTadabburPackManifest,
  type SurahMeta,
} from './realCorpusService';
import type {
  ResolvedLanguageOption,
  ResolvedReciterOption,
} from './manifestPackLoader';
import type { AyahAudioTimingTrack, AyahRecord, SurahPackContent } from './types';
import { ScopedWordAudioPlayer } from './scopedWordAudioPlayer';
import {
  TADABBUR_PALETTE,
  hasSeenTadabburDemo,
  markTadabburDemoSeen,
  type TadabburColorScheme,
} from './tadabburState';
import {
  computeWordTimingWindows,
  findPageIndexForAyah,
  getNextMushafLocation,
  getPrevMushafLocation,
  paginateSurahAyahs,
  resolveActiveWordIndex,
  resolveSeekTimeForWord,
  toArabicIndicDigits,
  type WordTimingWindow,
} from './mushafPagination';
import {
  buildPageWordIndex,
  buildSelectionRange,
  computeScopedClipPlan,
  createInitialAudioMachineState,
  loadRecitationCursor,
  saveRecitationCursor,
  transitionExplicitReset,
  transitionManualPause,
  transitionOnBlankSpaceDismiss,
  transitionOnSelectionStart,
  transitionScopedClipEnded,
  transitionToContinuousPlay,
  transitionToScopedClip,
  type AudioMachineState,
  type MushafSelectionRange,
  type PageWordRef,
  type RecitationCursor,
  type ScopedAudioSegment,
  type StudyTabId,
} from './mushafSelectionEngine';
import {
  loadReadingProgressState,
  resolveStartupTarget,
} from './progress/readingProgressStore';
import { useReadingContinuity } from './progress/useReadingContinuity';
import { useSavedAyahs } from './vaults/useTadabburVaults';
import { notifyContinueStripUpdated } from './vaults/continueProgressStore';
import { MushafSelectionBar, MushafStudyModal } from './MushafStudySheet';

import { IdentifyTriggerButton } from './identify/IdentifyQuranModal';
import {
  OfflinePacksModal,
  TranslationPickerModal,
  ensureThaanaFontLoaded,
  getScriptContainerProps,
  getScriptTextStyle,
  globalQuranLoader,
  readGlobalQuranReaderPrefs,
  writeGlobalQuranReaderPrefs,
  type GlobalQuranManifest,
  type GlobalQuranReaderPrefs,
} from '../quran';

export interface TadabburQuranReaderProps {
  theme: TadabburColorScheme;
  basePath?: string;
  packBaseUrl?: string;
  initialSurah?: number;
  initialAyah?: number;
  initialPage?: number;
  fromReminder?: boolean;
  fromIdentify?: boolean;
  onPauseHostAudio?: () => Promise<void> | void;
  onOpenIdentify?: () => void;
}

const ARABIC_FONT = "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif";
const URDU_FONT = "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif";
const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";

const LONG_PRESS_MS = 350;
const TOUCH_MOVE_SLOP_PX = 8;
const MOUSE_DRAG_THRESHOLD_PX = 6;
const DOUBLE_CLICK_WINDOW_MS = 260;
const CURSOR_PERSIST_THROTTLE_MS = 1000;

/**
 * Smooth volume ramp helper (works across all CORS media streams without WebAudio tainting).
 */
function rampAudioVolume(
  audio: HTMLAudioElement,
  fromVol: number,
  toVol: number,
  durationMs: number,
  onDone?: () => void
): () => void {
  const start = performance.now();
  let rafId: number | null = null;
  let cancelled = false;
  try {
    audio.volume = Math.max(0, Math.min(1, fromVol));
  } catch {
    // ignore readonly volume on iOS Safari
  }
  const step = (now: number) => {
    if (cancelled) return;
    const t = durationMs <= 0 ? 1 : Math.min(1, (now - start) / durationMs);
    try {
      audio.volume = Math.max(0, Math.min(1, fromVol + (toVol - fromVol) * t));
    } catch {
      // ignore
    }
    if (t < 1) {
      rafId = requestAnimationFrame(step);
    } else {
      onDone?.();
    }
  };
  rafId = requestAnimationFrame(step);
  return () => {
    cancelled = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
  };
}

function findFlatIndexFromPoint(clientX: number, clientY: number): number | null {
  if (typeof document === 'undefined') return null;
  const el = document.elementFromPoint(clientX, clientY) as HTMLElement | null;
  const wordEl = el?.closest?.('[data-flat-idx]') as HTMLElement | null;
  if (!wordEl) return null;
  const raw = wordEl.getAttribute('data-flat-idx');
  if (raw === null) return null;
  const idx = Number.parseInt(raw, 10);
  return Number.isInteger(idx) && idx >= 0 ? idx : null;
}

export const TadabburQuranReader: React.FC<TadabburQuranReaderProps> = ({
  theme,
  basePath = '/tadabbur',
  packBaseUrl,
  initialSurah,
  initialAyah,
  initialPage,
  fromReminder,
  fromIdentify,
  onPauseHostAudio,
  onOpenIdentify,
}) => {
  const palette = TADABBUR_PALETTE[theme];

  // Resolve initial surah/page synchronously so first paint targets the exact restored page
  const initialBootLocation = useMemo(() => {
    if (initialSurah && initialSurah >= 1 && initialSurah <= 114) {
      return {
        surahId: initialSurah,
        pageIndex: initialPage && initialPage >= 1 ? initialPage - 1 : 0,
      };
    }
    const target = resolveStartupTarget(loadReadingProgressState());
    if (target.kind === 'DEFAULT_START') {
      return { surahId: target.surahId, pageIndex: 0 };
    }
    return {
      surahId: target.anchor.surahId,
      pageIndex: Math.max(0, target.anchor.pageNumber - 1),
    };
  }, [initialSurah, initialPage]);

  const [surahsMeta, setSurahsMeta] = useState<SurahMeta[]>([]);
  const [surahNumber, setSurahNumber] = useState<number>(initialBootLocation.surahId);
  const [pageIndex, setPageIndex] = useState<number>(initialBootLocation.pageIndex);
  const [pendingPageTarget, setPendingPageTarget] = useState<number | 'last' | null>(null);
  const [pack, setPack] = useState<SurahPackContent | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [enrichingSurah, setEnrichingSurah] = useState<boolean>(false);

  // Corner controls (manifest-driven 13-language R2 translations & Qaris)
  const [translationOn, setTranslationOn] = useState<boolean>(false);
  const [translationLang, setTranslationLang] = useState<string>('en');
  const [globalPrefs, setGlobalPrefs] = useState<GlobalQuranReaderPrefs>(() =>
    readGlobalQuranReaderPrefs()
  );
  const [globalManifest, setGlobalManifest] = useState<GlobalQuranManifest | null>(null);
  const [primaryR2Map, setPrimaryR2Map] = useState<Record<number, string> | null>(null);
  const [secondaryR2Map, setSecondaryR2Map] = useState<Record<number, string> | null>(null);
  const [translationPickerOpen, setTranslationPickerOpen] = useState<boolean>(false);
  const [offlinePacksOpen, setOfflinePacksOpen] = useState<boolean>(false);
  const [offlineReadyIds, setOfflineReadyIds] = useState<Set<string>>(() => new Set());
  const [availableLanguages, setAvailableLanguages] = useState<ResolvedLanguageOption[]>(() =>
    getResolvedLanguages()
  );
  const [availableReciters, setAvailableReciters] = useState<ResolvedReciterOption[]>(() =>
    getResolvedReciters()
  );
  const [surahPickerOpen, setSurahPickerOpen] = useState<boolean>(false);
  const [qariPickerOpen, setQariPickerOpen] = useState<boolean>(false);
  const [surahQuery, setSurahQuery] = useState<string>('');

  const updateGlobalPrefs = useCallback((patch: Partial<GlobalQuranReaderPrefs>) => {
    setGlobalPrefs((prev) => {
      const next: GlobalQuranReaderPrefs = {
        ...prev,
        ...patch,
      };
      if (next.secondaryEditionId === next.primaryEditionId) {
        (next as { secondaryEditionId: string | null }).secondaryEditionId = null;
      }
      writeGlobalQuranReaderPrefs(next);
      return next;
    });
  }, []);

  useEffect(() => {
    let active = true;
    globalQuranLoader
      .getManifest()
      .then((manifest) => {
        if (!active) return;
        setGlobalManifest(manifest);
        Promise.all(
          manifest.translations.map(async (ed) => {
            const st = await globalQuranLoader.getOfflinePackStatus('translations', ed.id, manifest);
            return st.status === 'offline_ready' ? ed.id : null;
          })
        )
          .then((ids) => {
            if (!active) return;
            setOfflineReadyIds(new Set(ids.filter((x): x is string => Boolean(x))));
          })
          .catch(() => {});
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const primaryEditionMeta = useMemo(() => {
    if (!globalManifest) return null;
    return (
      globalManifest.translations.find((t) => t.id === globalPrefs.primaryEditionId) ??
      globalManifest.translations.find((t) => t.lang === translationLang) ??
      globalManifest.translations[0] ??
      null
    );
  }, [globalManifest, globalPrefs.primaryEditionId, translationLang]);

  const secondaryEditionMeta = useMemo(() => {
    if (!globalManifest || !globalPrefs.secondaryEditionId) return null;
    return (
      globalManifest.translations.find((t) => t.id === globalPrefs.secondaryEditionId) ?? null
    );
  }, [globalManifest, globalPrefs.secondaryEditionId]);

  useEffect(() => {
    if (primaryEditionMeta?.lang === 'dv' || secondaryEditionMeta?.lang === 'dv') {
      ensureThaanaFontLoaded();
    }
  }, [primaryEditionMeta?.lang, secondaryEditionMeta?.lang]);

  useEffect(() => {
    if (!globalManifest || !primaryEditionMeta) return;
    let active = true;
    globalQuranLoader
      .loadTranslationSurah(primaryEditionMeta.id, surahNumber)
      .then((map) => {
        if (active) setPrimaryR2Map(map);
      })
      .catch(() => {
        if (active) setPrimaryR2Map(null);
      });
    return () => {
      active = false;
    };
  }, [globalManifest, primaryEditionMeta?.id, surahNumber]);

  useEffect(() => {
    if (!globalManifest || !secondaryEditionMeta) {
      setSecondaryR2Map(null);
      return;
    }
    let active = true;
    globalQuranLoader
      .loadTranslationSurah(secondaryEditionMeta.id, surahNumber)
      .then((map) => {
        if (active) setSecondaryR2Map(map);
      })
      .catch(() => {
        if (active) setSecondaryR2Map(null);
      });
    return () => {
      active = false;
    };
  }, [globalManifest, secondaryEditionMeta?.id, surahNumber]);
  const [reciterId, setReciterId] = useState<string>(() => {
    try {
      const saved =
        typeof window !== 'undefined'
          ? window.localStorage.getItem('lawaih_tadabbur_reciter_v1')
          : null;
      return saved || EVERYAYAH_RECITERS[0].id;
    } catch {
      return EVERYAYAH_RECITERS[0].id;
    }
  });

  // Authoritative Audio State Machine (Prompt 1)
  const [audioMachine, setAudioMachine] = useState<AudioMachineState>(() =>
    createInitialAudioMachineState(loadRecitationCursor())
  );
  const audioMachineRef = useRef<AudioMachineState>(audioMachine);
  audioMachineRef.current = audioMachine;

  const [activeReciteAyahKey, setActiveReciteAyahKey] = useState<string | null>(null);
  const [activeReciteWordIdx, setActiveReciteWordIdx] = useState<number>(-1);
  const [scopedKaraokeAyahKey, setScopedKaraokeAyahKey] = useState<string | null>(null);
  const [scopedKaraokeWordIdx, setScopedKaraokeWordIdx] = useState<number>(-1);
  const [reciteError, setReciteError] = useState<string | null>(null);

  // Selection, Drag Handles & Scope-Gated Study Modal (Prompt 1)
  const [selection, setSelection] = useState<MushafSelectionRange | null>(null);
  const [toolbarPos, setToolbarPos] = useState<{ x: number; y: number } | null>(null);
  const [isDraggingSelection, setIsDraggingSelection] = useState<boolean>(false);
  const [rangeModeActive, setRangeModeActive] = useState<boolean>(false);
  const [touchHandlesVisible, setTouchHandlesVisible] = useState<boolean>(false);
  const [handlePositions, setHandlePositions] = useState<{
    start: { x: number; y: number } | null;
    end: { x: number; y: number } | null;
  }>({ start: null, end: null });
  const [activeModalTab, setActiveModalTab] = useState<StudyTabId | null>(null);

  // Toast feedback & startup page-sync refs
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const startupPageSyncedRef = useRef<boolean>(false);
  const pendingUserSurahSwitchRef = useRef<boolean>(false);

  // One-time skippable onboarding hint
  const [showDemo, setShowDemo] = useState<boolean>(() => !hasSeenTadabburDemo());

  // Refs for audio, timing, gestures & timers
  const continuousAudioRef = useRef<HTMLAudioElement | null>(null);
  const continuousRafRef = useRef<number | null>(null);
  const continuousTimingRef = useRef<WordTimingWindow[]>([]);
  const continuousAyahRef = useRef<AyahRecord | null>(null);
  const cancelContinuousFadeRef = useRef<(() => void) | null>(null);
  const lastCursorFlushMsRef = useRef<number>(0);
  const pendingAutoReciteRef = useRef<boolean>(false);

  const scopedPlayerRef = useRef<ScopedWordAudioPlayer | null>(null);
  const scopedRunIdRef = useRef<number>(0);

  const getScopedPlayer = useCallback((): ScopedWordAudioPlayer => {
    if (!scopedPlayerRef.current) {
      scopedPlayerRef.current = new ScopedWordAudioPlayer();
    }
    return scopedPlayerRef.current;
  }, []);

  const pageContainerRef = useRef<HTMLDivElement | null>(null);
  const scrollCanvasRef = useRef<HTMLDivElement | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Gesture refs
  const mouseGestureRef = useRef<{
    anchorFlatIdx: number;
    startX: number;
    startY: number;
    isDragging: boolean;
    active: boolean;
    shiftKey: boolean;
  } | null>(null);
  const lastWordClickRef = useRef<{ flatIdx: number; timeMs: number } | null>(null);
  const touchLongPressRef = useRef<{
    timer: ReturnType<typeof setTimeout> | null;
    flatIdx: number;
    startX: number;
    startY: number;
    triggered: boolean;
    movedBeyondSlop: boolean;
  } | null>(null);
  const activeHandleDragRef = useRef<{
    side: 'start' | 'end';
    fixedAnchorIdx: number;
  } | null>(null);
  const swipeStartRef = useRef<{ x: number; y: number } | null>(null);

  const isContinuousPlaying = audioMachine.audioState === 'PLAYING_CONTINUOUS';
  const isPlayingScopedClip = audioMachine.audioState === 'PLAYING_SCOPED_CLIP';

  const pages = useMemo(() => (pack ? paginateSurahAyahs(pack.ayahs) : []), [pack]);
  const currentPage = pages[pageIndex] || pages[0] || null;
  const pageWords = useMemo(
    () => (currentPage ? buildPageWordIndex(currentPage.ayahs) : []),
    [currentPage]
  );

  // Keep refs to latest pack/page/pageWords for event listeners
  const packRef = useRef<SurahPackContent | null>(pack);
  packRef.current = pack;
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const pageWordsRef = useRef<PageWordRef[]>(pageWords);
  pageWordsRef.current = pageWords;
  const selectionRef = useRef<MushafSelectionRange | null>(selection);
  selectionRef.current = selection;

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  }, []);

  const persistRecitationCursorBeforeExit = useCallback(() => {
    if (audioMachineRef.current.recitationCursor) {
      saveRecitationCursor(audioMachineRef.current.recitationCursor);
    }
  }, []);

  // Prompt 2: Decoupled Daily Reading Continuity, Priority Engine & 20-Hour Smart Reminders
  const continuity = useReadingContinuity({
    basePath,
    initialSurah,
    initialAyah,
    initialPage,
    fromReminder: Boolean(fromReminder || fromIdentify),
    pack,
    currentPage,
    translationOn,
    scrollCanvasRef,
    pageContainerRef,
    onToast: showToast,
    onBeforeExit: persistRecitationCursorBeforeExit,
  });

  const savedAyahs = useSavedAyahs();

  const recordUserPageTurnRef = useRef(continuity.recordUserPageTurn);
  recordUserPageTurnRef.current = continuity.recordUserPageTurn;

  // Load 114-Surah index & manifest-declared Qaris/Languages/Tafseers once
  useEffect(() => {
    let active = true;
    loadSurahsMeta()
      .then((list) => {
        if (active) setSurahsMeta(list);
      })
      .catch(() => {});
    loadTadabburPackManifest(packBaseUrl)
      .then((manifest) => {
        if (!active) return;
        const nextReciters = getResolvedReciters(manifest);
        const nextLanguages = getResolvedLanguages(manifest);
        if (nextReciters.length > 0) setAvailableReciters(nextReciters);
        if (nextLanguages.length > 0) setAvailableLanguages(nextLanguages);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [packBaseUrl]);

  // Load active Surah pack from manifest/local verified bundle + proactively enrich word-by-word meanings
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    setSelection(null);
    setToolbarPos(null);
    setTouchHandlesVisible(false);
    setRangeModeActive(false);

    loadRealSurahBase(surahNumber, reciterId, packBaseUrl)
      .then((loaded) => {
        if (!active) return;
        setPack(loaded);
        setLoading(false);
        const computedPages = paginateSurahAyahs(loaded.ayahs);

        if (!startupPageSyncedRef.current && loaded.surah === continuity.initialSurahId) {
          const targetIdx =
            initialAyah && loaded.surah === initialSurah
              ? findPageIndexForAyah(computedPages, initialAyah)
              : initialPage && loaded.surah === initialSurah
                ? Math.max(0, Math.min(computedPages.length - 1, initialPage - 1))
                : Math.max(0, Math.min(computedPages.length - 1, continuity.initialPageIndex));
          setPageIndex(targetIdx);
          startupPageSyncedRef.current = true;
        } else if (pendingPageTarget === 'last') {
          const lastIdx = Math.max(0, computedPages.length - 1);
          setPageIndex(lastIdx);
          setPendingPageTarget(null);
          if (pendingUserSurahSwitchRef.current && computedPages[lastIdx]?.ayahs[0]) {
            recordUserPageTurnRef.current(loaded, lastIdx, computedPages[lastIdx].ayahs[0].ayah);
            pendingUserSurahSwitchRef.current = false;
          }
        } else if (typeof pendingPageTarget === 'number') {
          const clamped = Math.max(0, Math.min(computedPages.length - 1, pendingPageTarget));
          setPageIndex(clamped);
          setPendingPageTarget(null);
          if (pendingUserSurahSwitchRef.current && computedPages[clamped]?.ayahs[0]) {
            recordUserPageTurnRef.current(loaded, clamped, computedPages[clamped].ayahs[0].ayah);
            pendingUserSurahSwitchRef.current = false;
          }
        } else if (pendingUserSurahSwitchRef.current) {
          setPageIndex(0);
          if (computedPages[0]?.ayahs[0]) {
            recordUserPageTurnRef.current(loaded, 0, computedPages[0].ayahs[0].ayah);
          }
          pendingUserSurahSwitchRef.current = false;
        } else {
          setPageIndex((prev) => Math.max(0, Math.min(computedPages.length - 1, prev)));
        }

        // Proactively prefetch real word-level reciter timestamps for this Surah
        void loadSurahWordTimings(reciterId, loaded.surah, loaded.ayah_count, packBaseUrl);

        // Proactively enrich Surahs 2..114 in background so single-word & partial-phrase meanings are ready
        const needsEnrichment = loaded.ayahs.length > 0 && !loaded.ayahs[0].words[0]?.meaning_en;
        if (needsEnrichment) {
          setEnrichingSurah(true);
          enrichRealSurah(loaded.surah, reciterId, packBaseUrl)
            .then((enriched) => {
              if (active) setPack(enriched);
            })
            .catch(() => {})
            .finally(() => {
              if (active) setEnrichingSurah(false);
            });
        } else {
          setEnrichingSurah(false);
        }
      })
      .catch((err) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Unable to load Surah.');
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [surahNumber, reciterId, packBaseUrl]);

  // Keep active selection synchronized if background enrichment updates `pack`
  useEffect(() => {
    if (!selection || !currentPage || pageWords.length === 0) return;
    const updated = buildSelectionRange(
      currentPage.ayahs,
      pageWords,
      selection.startFlatIndex,
      selection.endFlatIndex,
      selection.triggeredByAyahSymbol
    );
    if (updated) setSelection(updated);
  }, [pack]);

  const handleCanvasScroll = useCallback(() => {
    if (selectionRef.current && !isDraggingSelection) {
      setToolbarPos(null);
      setTouchHandlesVisible(false);
    }
    continuity.handleCanvasScroll();
  }, [isDraggingSelection, continuity.handleCanvasScroll]);

  // ---------------------------------------------------------------------------
  // Prompt 1: Authoritative Audio Engine (Continuous + Scoped Clip)
  // ---------------------------------------------------------------------------
  const stopScopedClipPlayback = useCallback((selectionStillOpen = true) => {
    scopedRunIdRef.current += 1;
    scopedPlayerRef.current?.stop();
    setScopedKaraokeAyahKey(null);
    setScopedKaraokeWordIdx(-1);

    if (audioMachineRef.current.audioState === 'PLAYING_SCOPED_CLIP') {
      const next = transitionScopedClipEnded(audioMachineRef.current, selectionStillOpen);
      audioMachineRef.current = next;
      setAudioMachine(next);
    }
  }, []);

  const stopContinuousAudioElement = useCallback(() => {
    if (continuousRafRef.current !== null && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(continuousRafRef.current);
      continuousRafRef.current = null;
    }
    cancelContinuousFadeRef.current?.();
    cancelContinuousFadeRef.current = null;
    if (continuousAudioRef.current) {
      continuousAudioRef.current.pause();
      continuousAudioRef.current.onended = null;
      continuousAudioRef.current.onerror = null;
      continuousAudioRef.current.onloadedmetadata = null;
      continuousAudioRef.current = null;
    }
    pendingAutoReciteRef.current = false;
  }, []);

  const captureExactContinuousCursor = useCallback((): RecitationCursor | null => {
    const audio = continuousAudioRef.current;
    const ayah = continuousAyahRef.current;
    const cp = currentPageRef.current;
    if (!audio || !ayah) return audioMachineRef.current.recitationCursor;
    const timestampMs = Math.max(0, Math.round(audio.currentTime * 1000));
    const wIdx = Math.max(0, resolveActiveWordIndex(continuousTimingRef.current, timestampMs));
    return {
      surahId: ayah.surah,
      ayahId: ayah.ayah,
      wordIndex: wIdx,
      timestampMs,
      pageNumber: cp?.pageIndex ?? 0,
      updatedAt: Date.now(),
    };
  }, []);

  // Cleanup all audio & timers on unmount
  useEffect(() => {
    return () => {
      stopScopedClipPlayback(false);
      scopedPlayerRef.current?.dispose();
      scopedPlayerRef.current = null;
      stopContinuousAudioElement();
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (touchLongPressRef.current?.timer) clearTimeout(touchLongPressRef.current.timer);
    };
  }, [stopScopedClipPlayback, stopContinuousAudioElement]);

  // Turn page helpers
  const goToNextPage = useCallback(
    (continueReciting = false) => {
      const p = packRef.current;
      if (!p) return false;
      const computedPages = paginateSurahAyahs(p.ayahs);
      const curIdx = currentPageRef.current?.pageIndex ?? 0;
      const next = getNextMushafLocation(p.surah, curIdx, computedPages.length);
      if (!next) return false;

      setSelection(null);
      setToolbarPos(null);
      setTouchHandlesVisible(false);
      setRangeModeActive(false);

      if (!continueReciting) {
        stopScopedClipPlayback(false);
        stopContinuousAudioElement();
        const reset = transitionExplicitReset();
        audioMachineRef.current = reset;
        setAudioMachine(reset);
        saveRecitationCursor(null);
        setActiveReciteAyahKey(null);
        setActiveReciteWordIdx(-1);
      }

      if (next.surah === p.surah) {
        setPageIndex(next.pageIndex);
        const targetPage = computedPages[next.pageIndex];
        if (targetPage && targetPage.ayahs.length > 0) {
          recordUserPageTurnRef.current(p, next.pageIndex, targetPage.ayahs[0].ayah);
        }
      } else {
        if (continueReciting) {
          pendingAutoReciteRef.current = true;
        }
        pendingUserSurahSwitchRef.current = true;
        setPendingPageTarget(next.pageIndex);
        setSurahNumber(next.surah);
      }
      return true;
    },
    [stopScopedClipPlayback, stopContinuousAudioElement]
  );

  const goToPrevPage = useCallback(() => {
    const p = packRef.current;
    if (!p) return;
    const computedPages = paginateSurahAyahs(p.ayahs);
    const curIdx = currentPageRef.current?.pageIndex ?? 0;
    const prev = getPrevMushafLocation(p.surah, curIdx);
    if (!prev) return;

    setSelection(null);
    setToolbarPos(null);
    setTouchHandlesVisible(false);
    setRangeModeActive(false);

    stopScopedClipPlayback(false);
    stopContinuousAudioElement();
    const reset = transitionExplicitReset();
    audioMachineRef.current = reset;
    setAudioMachine(reset);
    saveRecitationCursor(null);
    setActiveReciteAyahKey(null);
    setActiveReciteWordIdx(-1);

    if (prev.surah === p.surah && typeof prev.pageIndex === 'number') {
      setPageIndex(prev.pageIndex);
      const targetPage = computedPages[prev.pageIndex];
      if (targetPage && targetPage.ayahs.length > 0) {
        recordUserPageTurnRef.current(p, prev.pageIndex, targetPage.ayahs[0].ayah);
      }
    } else {
      pendingUserSurahSwitchRef.current = true;
      setPendingPageTarget(prev.pageIndex);
      setSurahNumber(prev.surah);
    }
  }, [stopScopedClipPlayback, stopContinuousAudioElement]);

  // Start / Resume Continuous Recitation from an Ayah + exact timestamp or word index
  const startContinuousAyah = useCallback(
    async (
      ayah: AyahRecord,
      options?: { startWordIdx?: number; startTimestampMs?: number; fadeInMs?: number }
    ) => {
      if (Platform.OS !== 'web' || typeof window === 'undefined') return;
      setReciteError(null);
      stopScopedClipPlayback(false);
      stopContinuousAudioElement();

      try {
        await onPauseHostAudio?.();
      } catch {
        // ignore host audio pause errors
      }

      const startWordIdx = options?.startWordIdx ?? 0;
      const startTimestampMs = options?.startTimestampMs;
      const fadeInMs = options?.fadeInMs ?? 0;

      const cachedTrack = getCachedAyahTimingTrack(reciterId, ayah.key);
      const audioUrl = cachedTrack?.audio_url || getAyahAudioUrl(reciterId, ayah.surah, ayah.ayah);
      const audio = new Audio(audioUrl);
      audio.preload = 'auto';
      continuousAudioRef.current = audio;
      continuousAyahRef.current = ayah;

      const estDurationMs = Math.max(2500, ayah.words.length * 650);
      continuousTimingRef.current = computeWordTimingWindows(
        ayah.words,
        estDurationMs,
        cachedTrack?.segments
      );

      // Hydrate exact reciter word timings asynchronously if not yet cached
      if (!cachedTrack) {
        void loadAyahWordTimings(reciterId, ayah.surah, ayah.ayah).then((fetched) => {
          if (fetched && continuousAudioRef.current === audio) {
            const durMs =
              Number.isFinite(audio.duration) && audio.duration > 0
                ? audio.duration * 1000
                : estDurationMs;
            continuousTimingRef.current = computeWordTimingWindows(
              ayah.words,
              durMs,
              fetched.segments
            );
          }
        });
      }

      const initialCursor: RecitationCursor = {
        surahId: ayah.surah,
        ayahId: ayah.ayah,
        wordIndex: startWordIdx,
        timestampMs:
          typeof startTimestampMs === 'number'
            ? startTimestampMs
            : resolveSeekTimeForWord(continuousTimingRef.current, startWordIdx),
        pageNumber: currentPageRef.current?.pageIndex ?? 0,
        updatedAt: Date.now(),
      };

      const nextMachine = transitionToContinuousPlay(audioMachineRef.current, initialCursor);
      audioMachineRef.current = nextMachine;
      setAudioMachine(nextMachine);
      setActiveReciteAyahKey(ayah.key);
      setActiveReciteWordIdx(startWordIdx);

      const syncFrame = () => {
        if (
          continuousAudioRef.current !== audio ||
          audioMachineRef.current.audioState !== 'PLAYING_CONTINUOUS'
        ) {
          return;
        }
        const ms = Math.max(0, audio.currentTime * 1000);
        const wIdx = resolveActiveWordIndex(continuousTimingRef.current, ms);
        setActiveReciteWordIdx(wIdx);

        // Throttled 1000ms cursor persistence during continuous playback
        const now = Date.now();
        if (now - lastCursorFlushMsRef.current >= CURSOR_PERSIST_THROTTLE_MS) {
          lastCursorFlushMsRef.current = now;
          const liveCursor: RecitationCursor = {
            surahId: ayah.surah,
            ayahId: ayah.ayah,
            wordIndex: Math.max(0, wIdx),
            timestampMs: Math.round(ms),
            pageNumber: currentPageRef.current?.pageIndex ?? 0,
            updatedAt: now,
          };
          audioMachineRef.current = {
            ...audioMachineRef.current,
            recitationCursor: liveCursor,
          };
          saveRecitationCursor(liveCursor);
        }

        if (!audio.paused && !audio.ended) {
          continuousRafRef.current = requestAnimationFrame(syncFrame);
        }
      };

      audio.onloadedmetadata = () => {
        if (continuousAudioRef.current !== audio) return;
        if (Number.isFinite(audio.duration) && audio.duration > 0) {
          const liveTrack = getCachedAyahTimingTrack(reciterId, ayah.key);
          continuousTimingRef.current = computeWordTimingWindows(
            ayah.words,
            audio.duration * 1000,
            liveTrack?.segments
          );
          if (typeof startTimestampMs === 'number' && startTimestampMs > 0) {
            audio.currentTime = Math.min(audio.duration - 0.05, startTimestampMs / 1000);
          } else if (startWordIdx > 0) {
            const seekMs = resolveSeekTimeForWord(continuousTimingRef.current, startWordIdx);
            audio.currentTime = Math.min(audio.duration - 0.05, Math.max(0, seekMs / 1000));
          }
        }
      };

      audio.onended = () => {
        // Strict isolation: continuous auto-advance NEVER fires during PLAYING_SCOPED_CLIP or pause
        if (
          continuousAudioRef.current !== audio ||
          audioMachineRef.current.audioState !== 'PLAYING_CONTINUOUS'
        ) {
          return;
        }
        const cp = currentPageRef.current;
        const pageAyahs = cp?.ayahs || [];
        const idxInPage = pageAyahs.findIndex((a) => a.key === ayah.key);

        if (idxInPage >= 0 && idxInPage + 1 < pageAyahs.length) {
          void startContinuousAyah(pageAyahs[idxInPage + 1], { startWordIdx: 0 });
        } else {
          const turned = goToNextPage(true);
          if (!turned) {
            stopContinuousAudioElement();
            const reset = transitionExplicitReset();
            audioMachineRef.current = reset;
            setAudioMachine(reset);
            saveRecitationCursor(null);
            setActiveReciteAyahKey(null);
            setActiveReciteWordIdx(-1);
          } else {
            pendingAutoReciteRef.current = true;
          }
        }
      };

      audio.onerror = () => {
        setReciteError('Recitation audio could not be loaded for this verse.');
        stopContinuousAudioElement();
        const paused = transitionManualPause(audioMachineRef.current, captureExactContinuousCursor());
        audioMachineRef.current = paused;
        setAudioMachine(paused);
      };

      try {
        if (fadeInMs > 0) {
          cancelContinuousFadeRef.current = rampAudioVolume(audio, 0, 1, fadeInMs);
        }
        await audio.play();
        continuousRafRef.current = requestAnimationFrame(syncFrame);
      } catch {
        setReciteError('Audio playback was blocked or unavailable.');
        stopContinuousAudioElement();
        const paused = transitionManualPause(audioMachineRef.current, initialCursor);
        audioMachineRef.current = paused;
        setAudioMachine(paused);
      }
    },
    [
      reciterId,
      onPauseHostAudio,
      stopScopedClipPlayback,
      stopContinuousAudioElement,
      goToNextPage,
      captureExactContinuousCursor,
    ]
  );

  // Trigger auto-recite of first Ayah after an automatic continuous page turn
  useEffect(() => {
    if (!pendingAutoReciteRef.current || !currentPage || currentPage.ayahs.length === 0) return;
    pendingAutoReciteRef.current = false;
    void startContinuousAyah(currentPage.ayahs[0], { startWordIdx: 0 });
  }, [currentPage?.pageIndex, pack?.surah, startContinuousAyah]);

  // Main Recite / Pause / Resume Button Handler (NEVER resets on pause!)
  const handleMainReciteToggle = useCallback(() => {
    const machine = audioMachineRef.current;

    if (machine.audioState === 'PLAYING_CONTINUOUS') {
      const exactCursor = captureExactContinuousCursor();
      stopContinuousAudioElement();
      const paused = transitionManualPause(machine, exactCursor);
      audioMachineRef.current = paused;
      setAudioMachine(paused);
      saveRecitationCursor(paused.recitationCursor);
      return;
    }

    // Resume or start fresh
    stopScopedClipPlayback(false);
    setSelection(null);
    setToolbarPos(null);
    setTouchHandlesVisible(false);
    setRangeModeActive(false);

    const cp = currentPageRef.current;
    const p = packRef.current;
    if (!cp || !p || cp.ayahs.length === 0) return;

    const saved = machine.recitationCursor;
    if (
      saved &&
      saved.surahId === p.surah &&
      saved.pageNumber === cp.pageIndex
    ) {
      const targetAyah = cp.ayahs.find((a) => a.ayah === saved.ayahId);
      if (targetAyah) {
        void startContinuousAyah(targetAyah, {
          startWordIdx: saved.wordIndex,
          startTimestampMs: saved.timestampMs,
          fadeInMs: 20,
        });
        return;
      }
    }

    void startContinuousAyah(cp.ayahs[0], { startWordIdx: 0 });
  }, [
    captureExactContinuousCursor,
    stopContinuousAudioElement,
    stopScopedClipPlayback,
    startContinuousAyah,
  ]);

  // Explicit Secondary Restart Action
  const handleExplicitRestart = useCallback(() => {
    stopScopedClipPlayback(false);
    stopContinuousAudioElement();
    const reset = transitionExplicitReset();
    audioMachineRef.current = reset;
    setAudioMachine(reset);
    saveRecitationCursor(null);
    setActiveReciteAyahKey(null);
    setActiveReciteWordIdx(-1);
    const cp = currentPageRef.current;
    if (cp && cp.ayahs.length > 0) {
      void startContinuousAyah(cp.ayahs[0], { startWordIdx: 0 });
    }
  }, [stopScopedClipPlayback, stopContinuousAudioElement, startContinuousAyah]);

  // Auto-Pause continuous playback cleanly when user starts a selection
  const autoPauseForSelection = useCallback(() => {
    const machine = audioMachineRef.current;
    if (machine.audioState === 'PLAYING_CONTINUOUS') {
      const exactCursor = captureExactContinuousCursor();
      stopContinuousAudioElement();
      const paused = transitionOnSelectionStart(machine, exactCursor);
      audioMachineRef.current = paused;
      setAudioMachine(paused);
      saveRecitationCursor(paused.recitationCursor);
    } else if (machine.audioState === 'PLAYING_SCOPED_CLIP') {
      stopScopedClipPlayback(true);
      const next = transitionOnSelectionStart(audioMachineRef.current, null);
      audioMachineRef.current = next;
      setAudioMachine(next);
    } else {
      const next = transitionOnSelectionStart(machine, null);
      audioMachineRef.current = next;
      setAudioMachine(next);
    }
  }, [captureExactContinuousCursor, stopContinuousAudioElement, stopScopedClipPlayback]);

  // Blank-Space / Escape Dismissal (Auto-Resumes ONLY if wasPlayingContinuous === true)
  const dismissSelectionAndMaybeResume = useCallback(() => {
    stopScopedClipPlayback(false);
    setSelection(null);
    setToolbarPos(null);
    setTouchHandlesVisible(false);
    setRangeModeActive(false);
    setActiveModalTab(null);

    const { next, shouldAutoResume, resumeCursor } = transitionOnBlankSpaceDismiss(
      audioMachineRef.current
    );
    audioMachineRef.current = next;
    setAudioMachine(next);

    if (shouldAutoResume && resumeCursor) {
      const cp = currentPageRef.current;
      const p = packRef.current;
      if (cp && p && resumeCursor.surahId === p.surah) {
        const resumeAyah =
          cp.ayahs.find((a) => a.ayah === resumeCursor.ayahId) ||
          p.ayahs.find((a) => a.ayah === resumeCursor.ayahId);
        if (resumeAyah) {
          void startContinuousAyah(resumeAyah, {
            startWordIdx: resumeCursor.wordIndex,
            startTimestampMs: resumeCursor.timestampMs,
            fadeInMs: 20, // Smooth 20ms auto-resume fade-in
          });
        }
      }
    }
  }, [stopScopedClipPlayback, startContinuousAyah]);

  // Scoped Clip Playback ("Listen Loud" / "Recite" inside selection bar)
  // Sample-accurate Web Audio API slicer + strict anti-bleed clamping + isolated lifecycle
  const playScopedSelectionClip = useCallback(async () => {
    const sel = selectionRef.current;
    if (!sel || Platform.OS !== 'web' || typeof window === 'undefined') return;
    setReciteError(null);
    stopScopedClipPlayback(true);

    try {
      await onPauseHostAudio?.();
    } catch {
      // ignore
    }

    const runId = ++scopedRunIdRef.current;
    const nextMachine = transitionToScopedClip(audioMachineRef.current);
    audioMachineRef.current = nextMachine;
    setAudioMachine(nextMachine);

    // Resolve exact word-level reciter timestamps for every Ayah in the selection
    const trackByAyahKey = new Map<string, AyahAudioTimingTrack | null>();
    await Promise.all(
      sel.selectedAyahs.map(async (a) => {
        const cached = getCachedAyahTimingTrack(reciterId, a.key);
        if (cached) {
          trackByAyahKey.set(a.key, cached);
          return;
        }
        const fetched = await loadAyahWordTimings(reciterId, a.surah, a.ayah);
        trackByAyahKey.set(a.key, fetched);
      })
    );

    // Bail cleanly if user cancelled or tapped another word while timestamps were fetching
    if (scopedRunIdRef.current !== runId) return;

    const timingMap = new Map<string, WordTimingWindow[]>();
    for (const a of sel.selectedAyahs) {
      const track = trackByAyahKey.get(a.key);
      const estDurationMs = Math.max(2500, a.words.length * 650);
      timingMap.set(a.key, computeWordTimingWindows(a.words, estDurationMs, track?.segments));
    }

    const plan = computeScopedClipPlan(sel.selectedWordRefs, timingMap);
    if (plan.length === 0) {
      stopScopedClipPlayback(true);
      return;
    }

    const player = getScopedPlayer();

    const playSegmentAt = (segIdx: number) => {
      if (scopedRunIdRef.current !== runId) return;
      const seg: ScopedAudioSegment = plan[segIdx];
      const ayahObj = sel.selectedAyahs.find((a) => a.key === seg.ayahKey);
      if (!ayahObj) {
        stopScopedClipPlayback(true);
        return;
      }

      const track = trackByAyahKey.get(seg.ayahKey);
      const fallbackUrl = getAyahAudioUrl(reciterId, seg.surah, seg.ayah);
      const primaryUrl = track?.audio_url || fallbackUrl;
      const windows = timingMap.get(seg.ayahKey) || [];

      // Pre-decode next Ayah buffer in background for gapless multi-Ayah recitation
      if (segIdx + 1 < plan.length) {
        const nextSeg = plan[segIdx + 1];
        const nextTrack = trackByAyahKey.get(nextSeg.ayahKey);
        const nextUrl = nextTrack?.audio_url || getAyahAudioUrl(reciterId, nextSeg.surah, nextSeg.ayah);
        void player.loadAudioBuffer(`${reciterId}:${nextSeg.ayahKey}`, nextUrl).catch(() => {});
      }

      setScopedKaraokeAyahKey(seg.ayahKey);
      setScopedKaraokeWordIdx(seg.startWordIndex);

      const clipMeta: Record<string, unknown> = {
        ayahKey: seg.ayahKey,
        startWordPos: seg.startWordPos,
        endWordPos: seg.endWordPos,
        clipStartMs: seg.clipStartMs,
        clipEndMs: seg.clipEndMs,
        clipDurationMs: seg.clipDurationMs,
        nextWordStartMs: seg.nextWordStartMs,
        hasRealTimings: Boolean(track && track.segments.length > 0),
        stoppedBeforeNextWord:
          seg.clipEndMs === null || seg.nextWordStartMs === null
            ? true
            : seg.clipEndMs <= seg.nextWordStartMs,
        completed: false,
      };
      (window as unknown as Record<string, unknown>).__LAWAIH_LAST_SCOPED_CLIP__ = clipMeta;

      void player.playBoundedSlice({
        cacheKey: `${reciterId}:${seg.ayahKey}`,
        audioUrl: primaryUrl,
        fallbackAudioUrl: fallbackUrl,
        clipStartMs: seg.clipStartMs,
        clipEndMs: seg.clipEndMs,
        clipDurationMs: seg.clipDurationMs,
        windows,
        startWordIndex: seg.startWordIndex,
        endWordIndex: seg.endWordIndex,
        onWordChange: (wordIdx) => {
          if (scopedRunIdRef.current !== runId) return;
          setScopedKaraokeWordIdx(wordIdx);
        },
        onPlaybackStart: (info) => {
          if (scopedRunIdRef.current !== runId) return;
          clipMeta.engine = info.engine;
          clipMeta.effectiveStartMs = info.effectiveStartMs;
          clipMeta.effectiveEndMs = info.effectiveEndMs;
          clipMeta.effectiveDurationMs = info.effectiveDurationMs;
          clipMeta.cachedAyahBuffers = player.getCachedAyahCount();
        },
        onEnded: () => {
          if (scopedRunIdRef.current !== runId) return;
          if (segIdx + 1 < plan.length) {
            playSegmentAt(segIdx + 1);
          } else {
            clipMeta.completed = true;
            stopScopedClipPlayback(true);
          }
        },
        onError: () => {
          if (scopedRunIdRef.current !== runId) return;
          setReciteError('Unable to stream audio for the selected span.');
          stopScopedClipPlayback(true);
        },
      });
    };

    playSegmentAt(0);
  }, [reciterId, onPauseHostAudio, stopScopedClipPlayback, getScopedPlayer]);

  // ---------------------------------------------------------------------------
  // Anchor Toolbar & Custom RTL Mobile Drag Handles
  // ---------------------------------------------------------------------------
  const anchorToolbarToRange = useCallback((sel: MushafSelectionRange) => {
    const container = pageContainerRef.current;
    if (!container) return;
    const cRect = container.getBoundingClientRect();

    const startEl = container.querySelector(
      `[data-flat-idx="${sel.startFlatIndex}"]`
    ) as HTMLElement | null;
    const endEl = container.querySelector(
      `[data-flat-idx="${sel.endFlatIndex}"]`
    ) as HTMLElement | null;

    const targetRect =
      startEl && endEl
        ? {
            left: Math.min(startEl.getBoundingClientRect().left, endEl.getBoundingClientRect().left),
            right: Math.max(
              startEl.getBoundingClientRect().right,
              endEl.getBoundingClientRect().right
            ),
            top: Math.min(startEl.getBoundingClientRect().top, endEl.getBoundingClientRect().top),
            bottom: Math.max(
              startEl.getBoundingClientRect().bottom,
              endEl.getBoundingClientRect().bottom
            ),
          }
        : startEl
          ? startEl.getBoundingClientRect()
          : null;

    if (!targetRect) return;

    const centerX = (targetRect.left + targetRect.right) / 2 - cRect.left;
    const halfGuard = Math.min(180, cRect.width / 2 - 12);
    const clampedX = Math.max(halfGuard, Math.min(cRect.width - halfGuard, centerX));
    const preferredY = targetRect.top - cRect.top - 52;
    const y = preferredY < 58 ? targetRect.bottom - cRect.top + 12 : preferredY;
    setToolbarPos({ x: clampedX, y });
  }, []);

  const updateTouchHandlePositions = useCallback((sel: MushafSelectionRange | null) => {
    const container = pageContainerRef.current;
    if (!sel || !container) {
      setHandlePositions({ start: null, end: null });
      return;
    }
    const cRect = container.getBoundingClientRect();
    const startEl = container.querySelector(
      `[data-flat-idx="${sel.startFlatIndex}"]`
    ) as HTMLElement | null;
    const endEl = container.querySelector(
      `[data-flat-idx="${sel.endFlatIndex}"]`
    ) as HTMLElement | null;

    // RTL visual geometry:
    // Start Handle sits at bottom-right of the FIRST word; End Handle sits at bottom-left of the LAST word.
    const startRect = startEl?.getBoundingClientRect();
    const endRect = endEl?.getBoundingClientRect();

    setHandlePositions({
      start: startRect
        ? { x: startRect.right - cRect.left, y: startRect.bottom - cRect.top }
        : null,
      end: endRect ? { x: endRect.left - cRect.left, y: endRect.bottom - cRect.top } : null,
    });
  }, []);

  useLayoutEffect(() => {
    if (touchHandlesVisible && selection) {
      updateTouchHandlePositions(selection);
    }
  }, [touchHandlesVisible, selection, updateTouchHandlePositions]);

  // Finalize & persist selection (records lastSelection for Prompt 2 exit-save)
  const commitFinalSelection = useCallback(
    (
      anchorIdx: number,
      focusIdx: number,
      options?: { triggeredByAyahSymbol?: boolean; showHandles?: boolean }
    ) => {
      const cp = currentPageRef.current;
      const p = packRef.current;
      const words = pageWordsRef.current;
      if (!cp || !p || words.length === 0) return;

      const built = buildSelectionRange(
        cp.ayahs,
        words,
        anchorIdx,
        focusIdx,
        Boolean(options?.triggeredByAyahSymbol)
      );
      if (!built) return;

      setSelection(built);
      setIsDraggingSelection(false);
      if (options?.showHandles !== undefined) {
        setTouchHandlesVisible(options.showHandles);
      }

      // Read-only selection observer hook for Prompt 2 same-page restoration
      const firstRef = built.selectedWordRefs[0];
      const lastRef = built.selectedWordRefs[built.selectedWordRefs.length - 1];
      continuity.captureSelection({
        surahId: p.surah,
        surahName: p.name_en,
        ayahId: firstRef.ayah,
        ayahNumber: firstRef.ayah,
        wordStartIndex: firstRef.wordIndex,
        wordEndIndex: lastRef.wordIndex,
        endAyahNumber: lastRef.ayah !== firstRef.ayah ? lastRef.ayah : undefined,
        isFullAyah:
          built.scope === 'COMPLETE_AYAH' || built.scope === 'COMPLETE_MULTI_AYAH',
        pageNumber: cp.pageIndex + 1,
      });

      // Anchor contextual bar after state update
      requestAnimationFrame(() => {
        anchorToolbarToRange(built);
        if (options?.showHandles) updateTouchHandlePositions(built);
      });
    },
    [anchorToolbarToRange, updateTouchHandlePositions, continuity.captureSelection]
  );

  // ---------------------------------------------------------------------------
  // Zero-Collision Gesture Handlers (Desktop Mouse + Mobile Touch)
  // ---------------------------------------------------------------------------
  const handleWordPointerDown = useCallback(
    (ref: PageWordRef, ayah: AyahRecord, e: React.PointerEvent<HTMLSpanElement>) => {
      e.stopPropagation();

      // Touch handled cleanly by touch events (long-press + scroll disambiguation)
      if (e.pointerType === 'touch') return;

      // Playing Continuous + single tap -> immediate seek & continue reciting (do NOT pause/open sheet)
      if (audioMachineRef.current.audioState === 'PLAYING_CONTINUOUS' && !e.shiftKey) {
        mouseGestureRef.current = {
          anchorFlatIdx: ref.flatIndex,
          startX: e.clientX,
          startY: e.clientY,
          isDragging: false,
          active: true,
          shiftKey: false,
        };
        return;
      }

      // Shift + Click extends range from existing selection anchor cleanly across words or Ayahs
      if (e.shiftKey && selectionRef.current) {
        autoPauseForSelection();
        commitFinalSelection(selectionRef.current.startFlatIndex, ref.flatIndex);
        return;
      }

      // Range mode active (after double-click): clicking a second word spans the full range
      if (rangeModeActive && selectionRef.current && ref.flatIndex !== selectionRef.current.startFlatIndex) {
        setRangeModeActive(false);
        autoPauseForSelection();
        commitFinalSelection(selectionRef.current.startFlatIndex, ref.flatIndex);
        return;
      }

      mouseGestureRef.current = {
        anchorFlatIdx: ref.flatIndex,
        startX: e.clientX,
        startY: e.clientY,
        isDragging: false,
        active: true,
        shiftKey: e.shiftKey,
      };
    },
    [autoPauseForSelection, commitFinalSelection, rangeModeActive]
  );

  // Global mouse drag tracking (supports cross-Ayah drag + defers bar reflow until pointerup!)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;

      // Dragging a custom RTL handle (uses stable fixedAnchorIdx so dragging past opposite handle auto-swaps cleanly)
      if (activeHandleDragRef.current && selectionRef.current) {
        const hitIdx = findFlatIndexFromPoint(e.clientX, e.clientY);
        if (hitIdx !== null) {
          const cp = currentPageRef.current;
          const words = pageWordsRef.current;
          if (!cp) return;
          const live = buildSelectionRange(
            cp.ayahs,
            words,
            activeHandleDragRef.current.fixedAnchorIdx,
            hitIdx,
            false
          );
          if (live) {
            setSelection(live);
            updateTouchHandlePositions(live);
          }
        }
        return;
      }

      const g = mouseGestureRef.current;
      if (!g || !g.active) return;

      const dist = Math.hypot(e.clientX - g.startX, e.clientY - g.startY);
      if (!g.isDragging && dist > MOUSE_DRAG_THRESHOLD_PX) {
        g.isDragging = true;
        setIsDraggingSelection(true);
        setToolbarPos(null); // Defer contextual bar reflow until pointerup
        autoPauseForSelection();
      }

      if (g.isDragging) {
        const hitIdx = findFlatIndexFromPoint(e.clientX, e.clientY);
        if (hitIdx !== null && currentPageRef.current) {
          const live = buildSelectionRange(
            currentPageRef.current.ayahs,
            pageWordsRef.current,
            g.anchorFlatIdx,
            hitIdx,
            false
          );
          if (live) setSelection(live);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;

      if (activeHandleDragRef.current && selectionRef.current) {
        activeHandleDragRef.current = null;
        commitFinalSelection(selectionRef.current.startFlatIndex, selectionRef.current.endFlatIndex, {
          showHandles: true,
        });
        return;
      }

      const g = mouseGestureRef.current;
      if (!g || !g.active) return;
      mouseGestureRef.current = null;

      if (g.isDragging) {
        const hitIdx = findFlatIndexFromPoint(e.clientX, e.clientY);
        const focusIdx =
          hitIdx !== null
            ? hitIdx
            : selectionRef.current
              ? selectionRef.current.endFlatIndex === g.anchorFlatIdx
                ? selectionRef.current.startFlatIndex
                : selectionRef.current.endFlatIndex
              : g.anchorFlatIdx;
        commitFinalSelection(g.anchorFlatIdx, focusIdx);
        return;
      }

      // No drag: handle single click vs double click vs live-seek while PLAYING_CONTINUOUS
      const targetRef = pageWordsRef.current[g.anchorFlatIdx];
      const cp = currentPageRef.current;
      if (!targetRef || !cp) return;

      if (audioMachineRef.current.audioState === 'PLAYING_CONTINUOUS') {
        const targetAyah = cp.ayahs.find((a) => a.key === targetRef.ayahKey);
        if (targetAyah) {
          void startContinuousAyah(targetAyah, { startWordIdx: targetRef.wordIndex });
        }
        return;
      }

      // Check double-click upgrade window (260ms)
      const now = Date.now();
      const prevClick = lastWordClickRef.current;
      if (
        prevClick &&
        prevClick.flatIdx === g.anchorFlatIdx &&
        now - prevClick.timeMs <= DOUBLE_CLICK_WINDOW_MS
      ) {
        lastWordClickRef.current = null;
        setRangeModeActive(true);
        autoPauseForSelection();
        commitFinalSelection(g.anchorFlatIdx, g.anchorFlatIdx, { showHandles: true });
        return;
      }

      lastWordClickRef.current = { flatIdx: g.anchorFlatIdx, timeMs: now };
      setRangeModeActive(false);
      setTouchHandlesVisible(false);
      autoPauseForSelection();
      commitFinalSelection(g.anchorFlatIdx, g.anchorFlatIdx);
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
    };
  }, [autoPauseForSelection, commitFinalSelection, startContinuousAyah, updateTouchHandlePositions]);

  // Mobile Touch Handlers on Words (350ms Long Press + <= 8px move slop)
  const handleWordTouchStart = useCallback(
    (ref: PageWordRef, e: React.TouchEvent<HTMLSpanElement>) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      if (touchLongPressRef.current?.timer) clearTimeout(touchLongPressRef.current.timer);

      const entry = {
        timer: null as ReturnType<typeof setTimeout> | null,
        flatIdx: ref.flatIndex,
        startX: t.clientX,
        startY: t.clientY,
        triggered: false,
        movedBeyondSlop: false,
      };

      entry.timer = setTimeout(() => {
        if (entry.movedBeyondSlop) return;
        entry.triggered = true;
        try {
          if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
            navigator.vibrate(10);
          }
        } catch {
          // ignore
        }
        autoPauseForSelection();
        setIsDraggingSelection(true);
        setToolbarPos(null);
        if (currentPageRef.current) {
          const live = buildSelectionRange(
            currentPageRef.current.ayahs,
            pageWordsRef.current,
            ref.flatIndex,
            ref.flatIndex,
            false
          );
          if (live) {
            setSelection(live);
            setTouchHandlesVisible(true);
            updateTouchHandlePositions(live);
          }
        }
      }, LONG_PRESS_MS);

      touchLongPressRef.current = entry;
    },
    [autoPauseForSelection, updateTouchHandlePositions]
  );

  const handleWordTouchMove = useCallback(
    (e: React.TouchEvent<HTMLSpanElement>) => {
      const lp = touchLongPressRef.current;
      if (!lp || e.touches.length !== 1) return;
      const t = e.touches[0];

      if (!lp.triggered) {
        const dist = Math.hypot(t.clientX - lp.startX, t.clientY - lp.startY);
        if (dist > TOUCH_MOVE_SLOP_PX) {
          lp.movedBeyondSlop = true;
          if (lp.timer) {
            clearTimeout(lp.timer);
            lp.timer = null;
          }
        }
        return;
      }

      // Already in long-press range drag -> update highlighted range across words/Ayahs
      const hitIdx = findFlatIndexFromPoint(t.clientX, t.clientY);
      if (hitIdx !== null && currentPageRef.current) {
        const live = buildSelectionRange(
          currentPageRef.current.ayahs,
          pageWordsRef.current,
          lp.flatIdx,
          hitIdx,
          false
        );
        if (live) {
          setSelection(live);
          updateTouchHandlePositions(live);
        }
      }
    },
    [updateTouchHandlePositions]
  );

  const handleWordTouchEnd = useCallback(
    (ref: PageWordRef, e: React.TouchEvent<HTMLSpanElement>) => {
      const lp = touchLongPressRef.current;
      touchLongPressRef.current = null;
      if (!lp) return;
      if (lp.timer) clearTimeout(lp.timer);

      if (lp.triggered) {
        e.stopPropagation();
        const sel = selectionRef.current;
        const startIdx = sel ? sel.startFlatIndex : lp.flatIdx;
        const endIdx = sel ? sel.endFlatIndex : lp.flatIdx;
        commitFinalSelection(startIdx, endIdx, { showHandles: true });
        return;
      }

      if (lp.movedBeyondSlop) return; // Was a normal scroll/swipe

      // Short clean tap on mobile
      e.stopPropagation();
      if (audioMachineRef.current.audioState === 'PLAYING_CONTINUOUS') {
        const ayahObj = currentPageRef.current?.ayahs.find((a) => a.key === ref.ayahKey);
        if (ayahObj) {
          void startContinuousAyah(ayahObj, { startWordIdx: ref.wordIndex });
        }
        return;
      }

      autoPauseForSelection();
      commitFinalSelection(ref.flatIndex, ref.flatIndex, { showHandles: false });
    },
    [autoPauseForSelection, commitFinalSelection, startContinuousAyah]
  );

  // Touch drag on custom RTL Start / End handles (stable fixedAnchorIdx for seamless auto-swap)
  const handleRangeHandleTouchStart = useCallback(
    (side: 'start' | 'end', e: React.TouchEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (!selectionRef.current) return;
      activeHandleDragRef.current = {
        side,
        fixedAnchorIdx:
          side === 'start'
            ? selectionRef.current.endFlatIndex
            : selectionRef.current.startFlatIndex,
      };
      setIsDraggingSelection(true);
      setToolbarPos(null);
    },
    []
  );

  const handleRangeHandleTouchMove = useCallback(
    (side: 'start' | 'end', e: React.TouchEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (e.touches.length !== 1 || !selectionRef.current || !currentPageRef.current) return;
      if (!activeHandleDragRef.current) {
        activeHandleDragRef.current = {
          side,
          fixedAnchorIdx:
            side === 'start'
              ? selectionRef.current.endFlatIndex
              : selectionRef.current.startFlatIndex,
        };
      }
      const t = e.touches[0];
      setIsDraggingSelection(true);
      setToolbarPos(null);
      const hitIdx = findFlatIndexFromPoint(t.clientX, t.clientY);
      if (hitIdx !== null) {
        const live = buildSelectionRange(
          currentPageRef.current.ayahs,
          pageWordsRef.current,
          activeHandleDragRef.current.fixedAnchorIdx,
          hitIdx,
          false
        );
        if (live) {
          setSelection(live);
          updateTouchHandlePositions(live);
        }
      }
    },
    [updateTouchHandlePositions]
  );

  const handleRangeHandleTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      activeHandleDragRef.current = null;
      if (!selectionRef.current) return;
      commitFinalSelection(selectionRef.current.startFlatIndex, selectionRef.current.endFlatIndex, {
        showHandles: true,
      });
    },
    [commitFinalSelection]
  );

  // Ayah Ending Symbol ﴿١﴾ Tap -> Auto-pause, select complete Ayah, open extensible bar (with Mark Stop)
  const handleSelectFullAyah = useCallback(
    (ayah: AyahRecord, e: React.MouseEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      const firstRef = pageWordsRef.current.find((r) => r.ayahKey === ayah.key && r.wordIndex === 0);
      const lastRef = pageWordsRef.current.find(
        (r) => r.ayahKey === ayah.key && r.wordIndex === Math.max(0, ayah.words.length - 1)
      );
      if (!firstRef || !lastRef) return;

      autoPauseForSelection();
      setRangeModeActive(false);
      commitFinalSelection(firstRef.flatIndex, lastRef.flatIndex, {
        triggeredByAyahSymbol: true,
        showHandles: false,
      });
    },
    [autoPauseForSelection, commitFinalSelection]
  );

  // Mark Stop Action (Prompt 2)
  const handleToggleMarkStop = useCallback(() => {
    const sel = selectionRef.current;
    const p = packRef.current;
    const cp = currentPageRef.current;
    if (!sel || !p || !cp) return;

    const targetAyah = sel.primaryAyah;
    continuity.toggleMarkStop({
      surahId: p.surah,
      surahName: p.name_en,
      ayahId: targetAyah.ayah,
      ayahNumber: targetAyah.ayah,
      pageNumber: cp.pageIndex + 1,
    });
    notifyContinueStripUpdated();
  }, [continuity.toggleMarkStop]);

  // Save / Unsave Ayah into isolated Saved Quran Vault (Phase A)
  const handleToggleSaveAyah = useCallback(() => {
    const sel = selectionRef.current;
    const p = packRef.current;
    const cp = currentPageRef.current;
    if (!sel || !p || !cp) return;

    const targetAyah = sel.primaryAyah;
    const canonicalId = `${p.surah}:${targetAyah.ayah}`;
    const translationSnippet =
      targetAyah.translations.find((t) => t.language === translationLang)?.text ||
      targetAyah.translations[0]?.text;

    const nowSaved = savedAyahs.toggleSave({
      id: canonicalId,
      surahId: p.surah,
      surahName: p.name_en,
      ayahNumber: targetAyah.ayah,
      pageNumber: cp.pageIndex + 1,
      arabicSnippet: targetAyah.text_uthmani,
      translationSnippet,
    });
    showToast(
      nowSaved
        ? `Saved Surah ${p.name_en}, Ayah ${targetAyah.ayah}.`
        : `Removed Surah ${p.name_en}, Ayah ${targetAyah.ayah} from Saved Quran.`
    );
  }, [savedAyahs, translationLang, showToast]);

  // Open Scope-Gated Study Tab (triggers enrichment if needed for Surahs 2..114)
  const handleOpenStudyTab = useCallback(
    (tab: StudyTabId) => {
      setActiveModalTab(tab);
      const p = packRef.current;
      if (
        p &&
        ((tab === 'tafseer' && p.ayahs[0]?.commentaries.length === 0) ||
          (tab === 'translation' && !p.ayahs[0]?.words[0]?.meaning_en))
      ) {
        setEnrichingSurah(true);
        enrichRealSurah(p.surah, reciterId)
          .then((enriched) => setPack(enriched))
          .catch(() => {})
          .finally(() => setEnrichingSurah(false));
      }
    },
    [reciterId]
  );

  // Keyboard shortcuts (Escape dismisses + auto-resumes; Left/Right turns pages when not reciting)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea') return;
      if (e.key === 'Escape') {
        if (activeModalTab) {
          setActiveModalTab(null);
        } else if (surahPickerOpen) {
          setSurahPickerOpen(false);
        } else if (qariPickerOpen) {
          setQariPickerOpen(false);
        } else if (selectionRef.current) {
          dismissSelectionAndMaybeResume();
        }
        return;
      }
      if (!isContinuousPlaying && !activeModalTab && !surahPickerOpen) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          goToNextPage(false);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          goToPrevPage();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    isContinuousPlaying,
    activeModalTab,
    surahPickerOpen,
    dismissSelectionAndMaybeResume,
    goToNextPage,
    goToPrevPage,
  ]);

  const filteredSurahs = useMemo(() => {
    const q = surahQuery.trim().toLowerCase();
    if (!q) return surahsMeta;
    return surahsMeta.filter(
      (s) =>
        String(s.surah) === q ||
        s.name_en.toLowerCase().includes(q) ||
        s.meaning_en.toLowerCase().includes(q) ||
        s.name_ar.includes(surahQuery.trim())
    );
  }, [surahsMeta, surahQuery]);

  // Derived states for corner controls
  const hasSavedCursorOnPage = Boolean(
    audioMachine.audioState === 'PAUSED_MANUAL' &&
      audioMachine.recitationCursor &&
      pack &&
      currentPage &&
      audioMachine.recitationCursor.surahId === pack.surah &&
      audioMachine.recitationCursor.pageNumber === currentPage.pageIndex
  );

  const isSelectedMarkedAsStop = Boolean(
    selection &&
      continuity.isAyahMarkedStop(selection.primaryAyah.surah, selection.primaryAyah.ayah)
  );

  const isSelectedSavedAyah = Boolean(
    selection && savedAyahs.isSaved(`${selection.primaryAyah.surah}:${selection.primaryAyah.ayah}`)
  );

  // Map (ayahKey, wordIndex) -> PageWordRef quickly
  const refByAyahWord = useMemo(() => {
    const map = new Map<string, PageWordRef>();
    for (const r of pageWords) {
      map.set(`${r.ayahKey}:${r.wordIndex}`, r);
    }
    return map;
  }, [pageWords]);

  // Native fallback
  if (Platform.OS !== 'web') {
    return (
      <ScrollView style={{ flex: 1, backgroundColor: palette.bg, padding: 24 }}>
        <Text style={{ color: palette.text, fontSize: 18, fontWeight: '600' }}>
          {pack ? `${pack.name_en} · ${pack.name_ar}` : 'Loading Mushaf...'}
        </Text>
        {(currentPage?.ayahs || []).map((a) => (
          <View key={a.key} style={{ paddingVertical: 14 }}>
            <Text style={{ color: palette.text, fontSize: 28, textAlign: 'right' }}>
              {a.text_uthmani} ﴿{toArabicIndicDigits(a.ayah)}﴾
            </Text>
          </View>
        ))}
      </ScrollView>
    );
  }

  return (
    <div
      ref={pageContainerRef}
      data-testid="mushaf-reader-root"
      data-audio-state={audioMachine.audioState}
      onClick={() => {
        if (selection) {
          dismissSelectionAndMaybeResume();
        }
        if (surahPickerOpen) setSurahPickerOpen(false);
        if (qariPickerOpen) setQariPickerOpen(false);
      }}
      onTouchStart={(e) => {
        if (isContinuousPlaying || e.touches.length !== 1) return;
        swipeStartRef.current = { x: e.touches[0].clientX, y: e.touches[0].clientY };
      }}
      onTouchEnd={(e) => {
        if (isContinuousPlaying || !swipeStartRef.current || e.changedTouches.length !== 1) return;
        if (touchHandlesVisible) return;
        const dx = e.changedTouches[0].clientX - swipeStartRef.current.x;
        const dy = e.changedTouches[0].clientY - swipeStartRef.current.y;
        swipeStartRef.current = null;
        if (Math.abs(dx) > 64 && Math.abs(dx) > Math.abs(dy) * 1.4) {
          if (dx > 0) goToNextPage(false);
          else goToPrevPage();
        }
      }}
      style={
        {
          position: 'relative',
          flex: 1,
          height: '100%',
          width: '100%',
          backgroundColor: palette.bg,
          color: palette.text,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'space-between',
          overflow: 'hidden',
          fontFamily: SANS_FONT,
          userSelect: 'none',
          WebkitUserSelect: 'none',
          WebkitTouchCallout: 'none',
          '--tadabbur-return-glow':
            theme === 'dark' ? 'rgba(217, 165, 65, 0.24)' : 'rgba(217, 165, 65, 0.22)',
        } as React.CSSProperties
      }
    >
      {/* Subtle 2.5s warm return orientation highlight (honors prefers-reduced-motion) */}
      <style>{`
        .tadabbur-return-highlight {
          border-radius: 6px;
          animation: tadabbur-return-pulse 2.5s ease-out forwards;
        }
        @keyframes tadabbur-return-pulse {
          0%   { background-color: var(--tadabbur-return-glow, rgba(217, 165, 65, 0.24)); }
          35%  { background-color: var(--tadabbur-return-glow, rgba(217, 165, 65, 0.16)); }
          100% { background-color: transparent; }
        }
        @media (prefers-reduced-motion: reduce) {
          .tadabbur-return-highlight {
            animation: none;
            outline: 1.5px solid var(--tadabbur-return-glow, rgba(217, 165, 65, 0.65));
            outline-offset: 2px;
          }
        }
      `}</style>

      {/* Top Book Header + Single Minimal Corner Control Cluster */}
      <div
        style={{
          width: '100%',
          maxWidth: 880,
          padding: '14px clamp(14px, 4vw, 28px) 0',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          flexWrap: 'wrap',
          boxSizing: 'border-box',
        }}
      >
        {/* Quiet Surah / Page Locator */}
        <button
          type="button"
          data-testid="mushaf-surah-trigger"
          onClick={(e) => {
            e.stopPropagation();
            setSurahPickerOpen((v) => !v);
          }}
          style={{
            background: 'transparent',
            border: 'none',
            padding: '6px 0',
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'baseline',
            gap: 10,
            color: palette.text,
            textAlign: 'left',
          }}
        >
          <span style={{ fontSize: 14, fontWeight: 600, letterSpacing: '-0.01em' }}>
            {pack ? `${pack.surah}. ${pack.name_en}` : 'Loading'}
          </span>
          {pack ? (
            <span
              style={{
                fontFamily: ARABIC_FONT,
                fontSize: 18,
                color: palette.textSecondary,
                letterSpacing: 0,
              }}
            >
              {pack.name_ar}
            </span>
          ) : null}
          {currentPage ? (
            <span
              className="tabular-nums"
              data-testid="mushaf-page-indicator"
              style={{
                fontSize: 12,
                color: palette.textMuted,
              }}
            >
              Juz {currentPage.juz} · {currentPage.pageIndex + 1}/{Math.max(1, pages.length)}
            </span>
          ) : null}
        </button>

        {/* Single Minimal Corner Control Cluster: Translation (+ UR/EN/13 Langs/Offline) & Stateful Recite */}
        <div
          data-testid="mushaf-corner-controls"
          onClick={(e) => e.stopPropagation()}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            maxWidth: '100%',
            boxSizing: 'border-box',
            gap: 2,
            padding: 3,
            borderRadius: 8,
            backgroundColor: palette.surface,
            border: `1px solid ${palette.border}`,
          }}
        >
          <button
            type="button"
            data-testid="mushaf-translation-toggle"
            aria-pressed={translationOn}
            onClick={() => {
              setSelection(null);
              setToolbarPos(null);
              setTouchHandlesVisible(false);
              setTranslationOn((v) => !v);
            }}
            style={{
              height: 30,
              padding: '0 10px',
              border: 'none',
              borderRadius: 6,
              backgroundColor: translationOn ? palette.surfaceSubtle : 'transparent',
              color: translationOn ? palette.text : palette.textSecondary,
              fontSize: 12,
              fontWeight: 500,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span
              style={{
                width: 5,
                height: 5,
                borderRadius: 99,
                backgroundColor: translationOn ? palette.accent : palette.borderStrong,
              }}
            />
            <span>Translation</span>
          </button>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              borderLeft: `1px solid ${palette.border}`,
              borderRight: `1px solid ${palette.border}`,
              padding: '0 4px',
              margin: '0 2px',
              gap: 2,
            }}
          >
            {availableLanguages.map((lang) => {
              const active = (primaryEditionMeta?.lang ?? translationLang) === lang.code;
              return (
                <button
                  key={lang.code}
                  type="button"
                  data-testid={`mushaf-lang-${lang.code}`}
                  title={lang.label}
                  onClick={() => {
                    setSelection(null);
                    setToolbarPos(null);
                    setTouchHandlesVisible(false);
                    setTranslationLang(lang.code);
                    updateGlobalPrefs({
                      primaryEditionId: lang.code === 'ur' ? 'ur.kanzuliman' : 'en.ahmedraza',
                    });
                    if (!translationOn) setTranslationOn(true);
                  }}
                  style={{
                    height: 26,
                    padding: '0 7px',
                    border: 'none',
                    borderRadius: 4,
                    background: 'transparent',
                    color: active ? palette.accentText : palette.textMuted,
                    fontSize: 11,
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                    letterSpacing: '0.03em',
                    textTransform: 'uppercase',
                  }}
                >
                  {lang.shortLabel}
                </button>
              );
            })}

            <button
              type="button"
              data-testid="mushaf-global-lang-picker"
              title="Choose from 13 verified Ahl-us-Sunnah languages"
              onClick={() => {
                setSurahPickerOpen(false);
                setQariPickerOpen(false);
                setTranslationPickerOpen(true);
              }}
              style={{
                height: 26,
                padding: '0 8px',
                border: 'none',
                borderLeft: `1px solid ${palette.border}`,
                borderRadius: 4,
                background: 'transparent',
                color: palette.accentText,
                fontSize: 11,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              {primaryEditionMeta ? `${primaryEditionMeta.lang.toUpperCase()} · 13 Langs` : '13 Langs'}
            </button>

            <button
              type="button"
              data-testid="mushaf-offline-packs-trigger"
              title="Manage Offline Quran Language Packs"
              onClick={() => {
                setSurahPickerOpen(false);
                setQariPickerOpen(false);
                setOfflinePacksOpen(true);
              }}
              style={{
                height: 26,
                padding: '0 8px',
                border: 'none',
                borderLeft: `1px solid ${palette.border}`,
                borderRadius: 4,
                background: 'transparent',
                color: palette.textSecondary,
                fontSize: 11,
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Offline
            </button>
          </div>

          {/* Stateful Main Recite Button (Recite -> Pause -> Resume, never resets on pause) */}
          <button
            type="button"
            data-testid="mushaf-recite-toggle"
            aria-pressed={isContinuousPlaying}
            onClick={handleMainReciteToggle}
            style={{
              height: 30,
              padding: '0 11px',
              border: 'none',
              borderRadius: 6,
              backgroundColor: isContinuousPlaying ? palette.surfaceSubtle : 'transparent',
              color: isContinuousPlaying ? palette.text : palette.textSecondary,
              fontSize: 12,
              fontWeight: 500,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: 99,
                backgroundColor: isContinuousPlaying
                  ? palette.accent
                  : hasSavedCursorOnPage
                    ? 'transparent'
                    : palette.borderStrong,
                border: hasSavedCursorOnPage ? `1.5px solid ${palette.accent}` : 'none',
                boxSizing: 'border-box',
              }}
            />
            <span>
              {isContinuousPlaying ? 'Pause' : hasSavedCursorOnPage ? 'Resume' : 'Recite'}
            </span>
          </button>

          {/* Discreet Secondary Restart Action when paused with a saved recitation cursor */}
          {hasSavedCursorOnPage ? (
            <button
              type="button"
              data-testid="mushaf-recite-restart"
              aria-label="Restart recitation from start of page"
              title="Restart from start of page"
              onClick={handleExplicitRestart}
              style={{
                height: 26,
                padding: '0 7px',
                border: 'none',
                borderLeft: `1px solid ${palette.border}`,
                background: 'transparent',
                color: palette.textMuted,
                fontSize: 11,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Restart
            </button>
          ) : null}

          {/* Discreet Manifest-Driven Qari Selector Trigger */}
          {availableReciters.length > 1 ? (
            <button
              type="button"
              data-testid="mushaf-qari-trigger"
              aria-expanded={qariPickerOpen}
              aria-label="Choose Qari reciter"
              title={
                availableReciters.find((r) => r.id === reciterId)?.label || 'Choose Qari'
              }
              onClick={() => {
                setSurahPickerOpen(false);
                setQariPickerOpen((v) => !v);
              }}
              style={{
                height: 28,
                padding: '0 8px',
                border: 'none',
                borderLeft: `1px solid ${palette.border}`,
                background: 'transparent',
                color: qariPickerOpen ? palette.accentText : palette.textMuted,
                fontSize: 11,
                fontWeight: 500,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Qari
            </button>
          ) : null}

          {/* Discreet 20-Hour Reading Reminder Settings Toggle */}
          <button
            type="button"
            data-testid="mushaf-reminder-toggle"
            aria-pressed={continuity.progressState.reminderPrefs.enabled}
            aria-label={
              continuity.progressState.reminderPrefs.enabled
                ? 'Disable 20-hour Quran reading reminder'
                : 'Enable 20-hour Quran reading reminder'
            }
            title={
              continuity.progressState.reminderPrefs.enabled
                ? '20-hour reminder on'
                : '20-hour reminder off'
            }
            onClick={() => void continuity.handleToggleRemindersSetting()}
            style={{
              position: 'relative',
              height: 28,
              width: 30,
              border: 'none',
              borderLeft: `1px solid ${palette.border}`,
              background: 'transparent',
              color: continuity.progressState.reminderPrefs.enabled
                ? palette.accentText
                : palette.textMuted,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 0,
            }}
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.9"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
              <path d="M13.73 21a2 2 0 0 1-3.46 0" />
            </svg>
            {continuity.progressState.reminderPrefs.enabled ? (
              <span
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  top: 5,
                  right: 5,
                  width: 5,
                  height: 5,
                  borderRadius: 99,
                  backgroundColor: palette.accent,
                  pointerEvents: 'none',
                }}
              />
            ) : null}
          </button>

          {onOpenIdentify ? (
            <IdentifyTriggerButton
              variant="mushaf"
              testId="mushaf-identify-trigger"
              onClick={() => {
                stopContinuousAudioElement();
                stopScopedClipPlayback(false);
                onOpenIdentify();
              }}
            />
          ) : null}
        </div>
      </div>

      {/* Pure Book-Like Single Page Mushaf Canvas */}
      <div
        ref={scrollCanvasRef}
        data-testid="mushaf-page-canvas"
        onScroll={handleCanvasScroll}
        style={{
          flex: 1,
          minHeight: 0,
          width: '100%',
          maxWidth: 780,
          padding: '24px clamp(20px, 5vw, 56px)',
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'flex-start',
          boxSizing: 'border-box',
          WebkitTouchCallout: 'none',
        }}
      >
        {loading ? (
          <div style={{ margin: 'auto 0', textAlign: 'center', color: palette.textMuted, fontSize: 13 }}>
            Loading page…
          </div>
        ) : error ? (
          <div style={{ margin: 'auto 0', textAlign: 'center', color: palette.dangerText, fontSize: 13 }}>
            {error}
          </div>
        ) : pack && currentPage ? (
          <div
            style={{
              width: '100%',
              margin: currentPage.ayahs.length <= 7 && !translationOn ? 'auto 0' : '0',
            }}
          >
            {currentPage.pageIndex === 0 && pack.requires_bismillah_header ? (
              <div
                style={{
                  fontFamily: ARABIC_FONT,
                  fontSize: 'clamp(22px, 3vw, 28px)',
                  lineHeight: 2.1,
                  textAlign: 'center',
                  color: palette.textSecondary,
                  marginBottom: 24,
                  letterSpacing: 0,
                  direction: 'rtl',
                }}
              >
                {BISMILLAH_UTHMANI}
              </div>
            ) : null}

            {/* Flowing Mushaf Book Mode (Translation OFF) vs Ayah-by-Ayah Mode (Translation ON) */}
            {!translationOn ? (
              <div
                dir="rtl"
                style={{
                  fontFamily: ARABIC_FONT,
                  fontSize: 'clamp(28px, 3.6vw, 40px)',
                  lineHeight: 2.38,
                  letterSpacing: 0,
                  textAlign: currentPage.ayahs.length <= 7 ? 'center' : 'justify',
                  textJustify: 'inter-word',
                  color: palette.text,
                  userSelect: 'none',
                  WebkitUserSelect: 'none',
                  WebkitTouchCallout: 'none',
                }}
              >
                {currentPage.ayahs.map((ayah) => {
                  const isAyahReciting = isContinuousPlaying && activeReciteAyahKey === ayah.key;
                  const isMarkedStop = continuity.isAyahMarkedStop(ayah.surah, ayah.ayah);
                  const isAyahPulsing = continuity.isAyahInReturnHighlight(ayah);

                  return (
                    <span
                      key={ayah.key}
                      data-ayah-key={ayah.key}
                      data-ayah-num={String(ayah.ayah)}
                      data-ayah-return-highlight={isAyahPulsing ? 'true' : 'false'}
                    >
                      {ayah.words.map((word, wIdx) => {
                        const ref = refByAyahWord.get(`${ayah.key}:${wIdx}`);
                        const flatIdx = ref?.flatIndex ?? -1;
                        const isContinuousSpoken = isAyahReciting && activeReciteWordIdx === wIdx;
                        const isScopedSpoken =
                          isPlayingScopedClip &&
                          scopedKaraokeAyahKey === ayah.key &&
                          scopedKaraokeWordIdx === wIdx;
                        const isWordSelected =
                          selection !== null &&
                          flatIdx >= selection.startFlatIndex &&
                          flatIdx <= selection.endFlatIndex;
                        const isPulsing = continuity.isWordInReturnHighlight(ayah, wIdx);

                        return (
                          <React.Fragment key={word.id}>
                            {word.waqf_before ? (
                              <span
                                aria-hidden="true"
                                data-quran-marker="waqf-before"
                                style={{
                                  pointerEvents: 'none',
                                  color: palette.textMuted,
                                  fontSize: '0.88em',
                                  marginInlineEnd: 3,
                                }}
                              >
                                {word.waqf_before}
                              </span>
                            ) : null}
                            <span
                              data-testid={`mushaf-word-${ayah.key}-${wIdx}`}
                              data-flat-idx={String(flatIdx)}
                              data-word-pos={String(word.position)}
                              data-spoken={isContinuousSpoken || isScopedSpoken ? 'true' : 'false'}
                              data-selected={isWordSelected ? 'true' : 'false'}
                              data-restored-pulse={isPulsing ? 'true' : 'false'}
                              className={isPulsing ? 'tadabbur-return-highlight' : undefined}
                              onPointerDown={(e) => ref && handleWordPointerDown(ref, ayah, e)}
                              onTouchStart={(e) => ref && handleWordTouchStart(ref, e)}
                              onTouchMove={handleWordTouchMove}
                              onTouchEnd={(e) => ref && handleWordTouchEnd(ref, e)}
                              onClick={(e) => e.stopPropagation()}
                              style={{
                                cursor: 'pointer',
                                borderRadius: 4,
                                padding: '0 3px',
                                transition: 'color 110ms ease, background-color 110ms ease',
                                color:
                                  isContinuousSpoken || isScopedSpoken
                                    ? palette.accent
                                    : palette.text,
                                backgroundColor: isScopedSpoken
                                  ? 'rgba(20, 184, 166, 0.22)'
                                  : isWordSelected
                                    ? palette.accentSoft
                                    : isContinuousSpoken
                                      ? 'rgba(20, 184, 166, 0.08)'
                                      : undefined,
                              }}
                            >
                              {word.text_uthmani}{' '}
                            </span>
                            {word.waqf_after ? (
                              <span
                                aria-hidden="true"
                                data-quran-marker="waqf-after"
                                style={{
                                  pointerEvents: 'none',
                                  color: palette.textMuted,
                                  fontSize: '0.88em',
                                  marginInlineEnd: 4,
                                }}
                              >
                                {word.waqf_after}{' '}
                              </span>
                            ) : null}
                          </React.Fragment>
                        );
                      })}

                      {/* Ayah Ending Symbol ﴿١﴾ with Zero-Shift Absolute Gold Stop Badge */}
                      <button
                        type="button"
                        data-testid={`mushaf-ayah-num-${ayah.key}`}
                        data-marked-stop={isMarkedStop ? 'true' : 'false'}
                        aria-label={
                          isMarkedStop
                            ? `Marked daily stop at Ayah ${ayah.ayah}`
                            : `Select Ayah ${ayah.key}`
                        }
                        onClick={(e) => handleSelectFullAyah(ayah, e)}
                        onPointerDown={(e) => e.stopPropagation()}
                        style={{
                          position: 'relative',
                          display: 'inline-flex',
                          alignItems: 'center',
                          lineHeight: 1.2,
                          background: 'transparent',
                          border: 'none',
                          padding: '2px 5px',
                          marginInline: 2,
                          cursor: 'pointer',
                          fontFamily: ARABIC_FONT,
                          fontSize: '0.68em',
                          color: isMarkedStop
                            ? '#D9A541'
                            : isAyahReciting
                              ? palette.accent
                              : palette.textMuted,
                          verticalAlign: 'middle',
                        }}
                      >
                        <span>﴿{toArabicIndicDigits(ayah.ayah)}﴾</span>
                        {isMarkedStop ? (
                          <span
                            data-testid={`mushaf-stop-badge-${ayah.key}`}
                            aria-hidden="true"
                            style={{
                              position: 'absolute',
                              top: -1,
                              right: 0,
                              width: 6,
                              height: 6,
                              borderRadius: 99,
                              backgroundColor: '#D9A541',
                              boxShadow: '0 0 0 2px rgba(217, 165, 65, 0.26)',
                              pointerEvents: 'none',
                            }}
                          />
                        ) : null}
                      </button>{' '}
                    </span>
                  );
                })}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
                {currentPage.ayahs.map((ayah) => {
                  const isAyahReciting = isContinuousPlaying && activeReciteAyahKey === ayah.key;
                  const isMarkedStop = continuity.isAyahMarkedStop(ayah.surah, ayah.ayah);
                  const isAyahPulsing = continuity.isAyahInReturnHighlight(ayah);
                  const trans =
                    ayah.translations.find((t) => t.language === translationLang) ||
                    ayah.translations[0];

                  return (
                    <div
                      key={ayah.key}
                      data-ayah-key={ayah.key}
                      data-ayah-num={String(ayah.ayah)}
                      data-ayah-return-highlight={isAyahPulsing ? 'true' : 'false'}
                      style={{
                        paddingBottom: 20,
                        borderBottom: `1px solid ${palette.border}`,
                      }}
                    >
                      <div
                        dir="rtl"
                        style={{
                          fontFamily: ARABIC_FONT,
                          fontSize: 'clamp(26px, 3.2vw, 34px)',
                          lineHeight: 2.25,
                          letterSpacing: 0,
                          textAlign: 'right',
                          color: palette.text,
                          userSelect: 'none',
                          WebkitUserSelect: 'none',
                          WebkitTouchCallout: 'none',
                        }}
                      >
                        {ayah.words.map((word, wIdx) => {
                          const ref = refByAyahWord.get(`${ayah.key}:${wIdx}`);
                          const flatIdx = ref?.flatIndex ?? -1;
                          const isContinuousSpoken = isAyahReciting && activeReciteWordIdx === wIdx;
                          const isScopedSpoken =
                            isPlayingScopedClip &&
                            scopedKaraokeAyahKey === ayah.key &&
                            scopedKaraokeWordIdx === wIdx;
                          const isWordSelected =
                            selection !== null &&
                            flatIdx >= selection.startFlatIndex &&
                            flatIdx <= selection.endFlatIndex;
                          const isPulsing = continuity.isWordInReturnHighlight(ayah, wIdx);

                          return (
                            <React.Fragment key={word.id}>
                              {word.waqf_before ? (
                                <span
                                  aria-hidden="true"
                                  data-quran-marker="waqf-before"
                                  style={{
                                    pointerEvents: 'none',
                                    color: palette.textMuted,
                                    fontSize: '0.88em',
                                    marginInlineEnd: 3,
                                  }}
                                >
                                  {word.waqf_before}
                                </span>
                              ) : null}
                              <span
                                data-testid={`mushaf-word-${ayah.key}-${wIdx}`}
                                data-flat-idx={String(flatIdx)}
                                data-word-pos={String(word.position)}
                                data-spoken={isContinuousSpoken || isScopedSpoken ? 'true' : 'false'}
                                data-selected={isWordSelected ? 'true' : 'false'}
                                data-restored-pulse={isPulsing ? 'true' : 'false'}
                                className={isPulsing ? 'tadabbur-return-highlight' : undefined}
                                onPointerDown={(e) => ref && handleWordPointerDown(ref, ayah, e)}
                                onTouchStart={(e) => ref && handleWordTouchStart(ref, e)}
                                onTouchMove={handleWordTouchMove}
                                onTouchEnd={(e) => ref && handleWordTouchEnd(ref, e)}
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                  cursor: 'pointer',
                                  borderRadius: 4,
                                  padding: '0 3px',
                                  transition: 'color 110ms ease, background-color 110ms ease',
                                  color:
                                    isContinuousSpoken || isScopedSpoken
                                      ? palette.accent
                                      : palette.text,
                                  backgroundColor: isScopedSpoken
                                    ? 'rgba(20, 184, 166, 0.22)'
                                    : isWordSelected
                                      ? palette.accentSoft
                                      : isContinuousSpoken
                                        ? 'rgba(20, 184, 166, 0.08)'
                                        : undefined,
                                }}
                              >
                                {word.text_uthmani}{' '}
                              </span>
                              {word.waqf_after ? (
                                <span
                                  aria-hidden="true"
                                  data-quran-marker="waqf-after"
                                  style={{
                                    pointerEvents: 'none',
                                    color: palette.textMuted,
                                    fontSize: '0.88em',
                                    marginInlineEnd: 4,
                                  }}
                                >
                                  {word.waqf_after}{' '}
                                </span>
                              ) : null}
                            </React.Fragment>
                          );
                        })}

                        <button
                          type="button"
                          data-testid={`mushaf-ayah-num-${ayah.key}`}
                          data-marked-stop={isMarkedStop ? 'true' : 'false'}
                          aria-label={
                            isMarkedStop
                              ? `Marked daily stop at Ayah ${ayah.ayah}`
                              : `Select Ayah ${ayah.key}`
                          }
                          onClick={(e) => handleSelectFullAyah(ayah, e)}
                          onPointerDown={(e) => e.stopPropagation()}
                          style={{
                            position: 'relative',
                            display: 'inline-flex',
                            alignItems: 'center',
                            background: 'transparent',
                            border: 'none',
                            padding: '0 4px',
                            cursor: 'pointer',
                            fontFamily: ARABIC_FONT,
                            fontSize: '0.68em',
                            color: isMarkedStop
                              ? '#D9A541'
                              : isAyahReciting
                                ? palette.accent
                                : palette.textMuted,
                            verticalAlign: 'middle',
                          }}
                        >
                          <span>﴿{toArabicIndicDigits(ayah.ayah)}﴾</span>
                          {isMarkedStop ? (
                            <span
                              data-testid={`mushaf-stop-badge-${ayah.key}`}
                              aria-hidden="true"
                              style={{
                                position: 'absolute',
                                top: -1,
                                right: 0,
                                width: 6,
                                height: 6,
                                borderRadius: 99,
                                backgroundColor: '#D9A541',
                                boxShadow: '0 0 0 2px rgba(217, 165, 65, 0.26)',
                                pointerEvents: 'none',
                              }}
                            />
                          ) : null}
                        </button>
                      </div>

                      {(() => {
                        const activeLang = primaryEditionMeta?.lang ?? translationLang;
                        const primaryText = primaryR2Map?.[ayah.ayah] ?? trans?.text ?? '';
                        const secondaryText = secondaryEditionMeta
                          ? secondaryR2Map?.[ayah.ayah] ?? ''
                          : '';
                        return (
                          <>
                            {primaryText ? (
                              <div
                                data-testid={`mushaf-translation-${ayah.key}`}
                                {...getScriptContainerProps(activeLang)}
                                style={{
                                  marginTop: 10,
                                  ...getScriptTextStyle(activeLang),
                                  color: palette.textSecondary,
                                }}
                              >
                                {primaryText}
                              </div>
                            ) : null}
                            {secondaryEditionMeta && secondaryText ? (
                              <div
                                data-testid={`mushaf-translation-secondary-${ayah.key}`}
                                {...getScriptContainerProps(secondaryEditionMeta.lang)}
                                style={{
                                  marginTop: 8,
                                  paddingTop: 8,
                                  borderTop: `1px dashed ${palette.border}`,
                                  ...getScriptTextStyle(secondaryEditionMeta.lang, { secondary: true }),
                                  color: palette.textMuted,
                                }}
                              >
                                {secondaryText}
                              </div>
                            ) : null}
                          </>
                        );
                      })()}
                    </div>
                  );
                })}
                <div
                  data-testid="mushaf-translation-attribution"
                  style={{
                    fontSize: 11,
                    color: palette.textMuted,
                    textAlign: 'right',
                    letterSpacing: '0.02em',
                  }}
                >
                  {primaryEditionMeta
                    ? `${primaryEditionMeta.title} · ${primaryEditionMeta.scholar}`
                    : 'Kanzul Iman · Imam Ahmad Raza Khan'}
                  {secondaryEditionMeta
                    ? `  |  Compare: ${secondaryEditionMeta.title} (${secondaryEditionMeta.lang.toUpperCase()})`
                    : ''}
                </div>
              </div>
            )}

            {reciteError ? (
              <div
                style={{
                  marginTop: 16,
                  textAlign: 'center',
                  fontSize: 12,
                  color: palette.dangerText,
                }}
              >
                {reciteError}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Custom RTL Selection Drag Handles (Start = bottom-right, End = bottom-left) */}
      {touchHandlesVisible && selection && handlePositions.start && handlePositions.end ? (
        <>
          <button
            type="button"
            data-testid="mushaf-handle-start"
            aria-label="Adjust selection start"
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!selectionRef.current) return;
              activeHandleDragRef.current = {
                side: 'start',
                fixedAnchorIdx: selectionRef.current.endFlatIndex,
              };
              setIsDraggingSelection(true);
              setToolbarPos(null);
            }}
            onTouchStart={(e) => handleRangeHandleTouchStart('start', e)}
            onTouchMove={(e) => handleRangeHandleTouchMove('start', e)}
            onTouchEnd={handleRangeHandleTouchEnd}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: handlePositions.start.x - 8,
              top: handlePositions.start.y - 2,
              zIndex: 44,
              width: 16,
              height: 16,
              borderRadius: '0 99px 99px 99px',
              border: `2px solid ${palette.bg}`,
              backgroundColor: palette.accent,
              cursor: 'ew-resize',
              padding: 0,
              boxShadow: '0 3px 10px rgba(0,0,0,0.35)',
              touchAction: 'none',
            }}
          />
          <button
            type="button"
            data-testid="mushaf-handle-end"
            aria-label="Adjust selection end"
            onPointerDown={(e) => {
              e.stopPropagation();
              if (!selectionRef.current) return;
              activeHandleDragRef.current = {
                side: 'end',
                fixedAnchorIdx: selectionRef.current.startFlatIndex,
              };
              setIsDraggingSelection(true);
              setToolbarPos(null);
            }}
            onTouchStart={(e) => handleRangeHandleTouchStart('end', e)}
            onTouchMove={(e) => handleRangeHandleTouchMove('end', e)}
            onTouchEnd={handleRangeHandleTouchEnd}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: handlePositions.end.x - 8,
              top: handlePositions.end.y - 2,
              zIndex: 44,
              width: 16,
              height: 16,
              borderRadius: '99px 0 99px 99px',
              border: `2px solid ${palette.bg}`,
              backgroundColor: palette.accent,
              cursor: 'ew-resize',
              padding: 0,
              boxShadow: '0 3px 10px rgba(0,0,0,0.35)',
              touchAction: 'none',
            }}
          />
        </>
      ) : null}

      {/* Bottom Minimal Page Navigation */}
      <div
        style={{
          width: '100%',
          maxWidth: 880,
          padding: '10px clamp(14px, 4vw, 28px) 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          boxSizing: 'border-box',
        }}
      >
        <button
          type="button"
          data-testid="mushaf-prev-page"
          disabled={isContinuousPlaying || (surahNumber === 1 && pageIndex === 0)}
          onClick={(e) => {
            e.stopPropagation();
            goToPrevPage();
          }}
          style={{
            background: 'transparent',
            border: `1px solid ${palette.border}`,
            borderRadius: 6,
            padding: '6px 12px',
            fontSize: 12,
            color:
              isContinuousPlaying || (surahNumber === 1 && pageIndex === 0)
                ? palette.textMuted
                : palette.textSecondary,
            opacity: isContinuousPlaying || (surahNumber === 1 && pageIndex === 0) ? 0.35 : 1,
            cursor:
              isContinuousPlaying || (surahNumber === 1 && pageIndex === 0) ? 'default' : 'pointer',
          }}
        >
          Prev
        </button>

        <span
          className="tabular-nums"
          style={{
            fontSize: 11.5,
            color: palette.textMuted,
            letterSpacing: '0.03em',
          }}
        >
          {currentPage
            ? `Ayah ${currentPage.startAyah}${currentPage.endAyah !== currentPage.startAyah ? `–${currentPage.endAyah}` : ''}`
            : ''}
        </span>

        <button
          type="button"
          data-testid="mushaf-next-page"
          disabled={isContinuousPlaying || (surahNumber === 114 && pageIndex >= pages.length - 1)}
          onClick={(e) => {
            e.stopPropagation();
            goToNextPage(false);
          }}
          style={{
            background: 'transparent',
            border: `1px solid ${palette.border}`,
            borderRadius: 6,
            padding: '6px 12px',
            fontSize: 12,
            color:
              isContinuousPlaying || (surahNumber === 114 && pageIndex >= pages.length - 1)
                ? palette.textMuted
                : palette.textSecondary,
            opacity:
              isContinuousPlaying || (surahNumber === 114 && pageIndex >= pages.length - 1)
                ? 0.35
                : 1,
            cursor:
              isContinuousPlaying || (surahNumber === 114 && pageIndex >= pages.length - 1)
                ? 'default'
                : 'pointer',
          }}
        >
          Next
        </button>
      </div>

      {/* Scope-Gated Floating Selection Action Bar (Deferred until pointerup / touchend) */}
      {selection && toolbarPos && !isDraggingSelection ? (
        <MushafSelectionBar
          palette={palette}
          selection={selection}
          toolbarPos={toolbarPos}
          isPlayingScopedClip={isPlayingScopedClip}
          isMarkedAsStop={isSelectedMarkedAsStop}
          isSavedAyah={isSelectedSavedAyah}
          onPlayScopedClip={() => void playScopedSelectionClip()}
          onStopScopedClip={() => stopScopedClipPlayback(true)}
          onOpenTab={handleOpenStudyTab}
          onToggleMarkStop={handleToggleMarkStop}
          onToggleSaveAyah={handleToggleSaveAyah}
        />
      ) : null}

      {/* Concise Confirmation Toast (e.g., "Saved stop at Surah Al-Faatiha, Ayah 5.") */}
      {toastMessage ? (
        <div
          role="status"
          aria-live="polite"
          data-testid="mushaf-toast"
          style={{
            position: 'absolute',
            bottom: continuity.showReminderOptInPrompt ? 128 : 64,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 62,
            padding: '9px 16px',
            borderRadius: 8,
            backgroundColor: palette.floatingBg,
            border: `1px solid ${palette.floatingBorder}`,
            color: palette.floatingText,
            fontSize: 12.5,
            fontWeight: 500,
            boxShadow: '0 12px 32px rgba(0, 0, 0, 0.32)',
            whiteSpace: 'nowrap',
            maxWidth: 'calc(100% - 32px)',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {toastMessage}
        </div>
      ) : null}

      {/* Respectful First-Time 20-Hour Reminder Opt-In Prompt (Shown ONLY on first Mark Stop) */}
      {continuity.showReminderOptInPrompt ? (
        <div
          role="dialog"
          aria-label="Enable 20-hour Quran reading reminder"
          data-testid="mushaf-reminder-optin"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 62,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 58,
            width: 'min(480px, calc(100% - 28px))',
            padding: '12px 14px',
            borderRadius: 10,
            backgroundColor: palette.surface,
            border: `1px solid ${palette.borderStrong}`,
            boxShadow: '0 14px 36px rgba(0, 0, 0, 0.36)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
            flexWrap: 'wrap',
          }}
        >
          <span
            style={{
              fontSize: 12.5,
              lineHeight: 1.5,
              color: palette.text,
              flex: '1 1 220px',
            }}
          >
            Remind me if I don&apos;t return to my Quran spot within 20 hours?
          </span>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
            <button
              type="button"
              data-testid="mushaf-reminder-dismiss"
              onClick={continuity.handleDismissReminderPrompt}
              style={{
                height: 30,
                padding: '0 11px',
                borderRadius: 6,
                border: `1px solid ${palette.border}`,
                backgroundColor: 'transparent',
                color: palette.textSecondary,
                fontSize: 12,
                fontWeight: 500,
                cursor: 'pointer',
              }}
            >
              Not now
            </button>
            <button
              type="button"
              data-testid="mushaf-reminder-enable"
              onClick={() => void continuity.handleEnableReminders()}
              style={{
                height: 30,
                padding: '0 12px',
                borderRadius: 6,
                border: `1px solid ${palette.accent}`,
                backgroundColor: palette.surfaceSubtle,
                color: palette.accentText,
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Enable
            </button>
          </div>
        </div>
      ) : null}

      {/* Surah Picker Popover */}
      {surahPickerOpen ? (
        <div
          data-testid="mushaf-surah-picker"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 58,
            left: 24,
            zIndex: 55,
            width: 'min(340px, calc(100vw - 48px))',
            maxHeight: '68vh',
            backgroundColor: palette.surface,
            border: `1px solid ${palette.borderStrong}`,
            borderRadius: 10,
            boxShadow: '0 16px 40px rgba(0,0,0,0.32)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <div style={{ padding: 10, borderBottom: `1px solid ${palette.border}` }}>
            <input
              type="text"
              aria-label="Search Surah by name or number"
              value={surahQuery}
              onChange={(e) => setSurahQuery(e.target.value)}
              placeholder="Surah name or number…"
              autoFocus
              style={{
                width: '100%',
                boxSizing: 'border-box',
                height: 34,
                padding: '0 10px',
                borderRadius: 6,
                border: `1px solid ${palette.border}`,
                backgroundColor: palette.bg,
                color: palette.text,
                fontSize: 13,
                outline: 'none',
              }}
            />
          </div>
          <div style={{ overflowY: 'auto', flex: 1 }}>
            {filteredSurahs.map((s) => {
              const active = s.surah === surahNumber;
              return (
                <button
                  key={s.surah}
                  type="button"
                  data-testid={`surah-option-${s.surah}`}
                  onClick={() => {
                    stopScopedClipPlayback(false);
                    stopContinuousAudioElement();
                    const reset = transitionExplicitReset();
                    audioMachineRef.current = reset;
                    setAudioMachine(reset);
                    saveRecitationCursor(null);
                    setActiveReciteAyahKey(null);
                    setActiveReciteWordIdx(-1);
                    if (s.surah === surahNumber) {
                      setPageIndex(0);
                      if (pack && pages[0]?.ayahs[0]) {
                        recordUserPageTurnRef.current(pack, 0, pages[0].ayahs[0].ayah);
                      }
                    } else {
                      pendingUserSurahSwitchRef.current = true;
                      setSurahNumber(s.surah);
                      setPageIndex(0);
                    }
                    setSurahPickerOpen(false);
                    setSurahQuery('');
                  }}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    border: 'none',
                    borderBottom: `1px solid ${palette.border}`,
                    backgroundColor: active ? palette.surfaceSubtle : 'transparent',
                    color: palette.text,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ display: 'inline-flex', alignItems: 'center', gap: 10 }}>
                    <span
                      className="tabular-nums"
                      style={{
                        width: 24,
                        fontSize: 11.5,
                        color: active ? palette.accentText : palette.textMuted,
                      }}
                    >
                      {s.surah}
                    </span>
                    <span style={{ fontSize: 13, fontWeight: active ? 600 : 400 }}>
                      {s.name_en}
                    </span>
                  </span>
                  <span
                    style={{
                      fontFamily: ARABIC_FONT,
                      fontSize: 17,
                      color: palette.textSecondary,
                    }}
                  >
                    {s.name_ar}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : null}

      {/* Manifest-Driven Qari Picker Popover */}
      {qariPickerOpen ? (
        <div
          data-testid="mushaf-qari-picker"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            top: 58,
            right: 24,
            zIndex: 55,
            width: 'min(290px, calc(100vw - 48px))',
            maxHeight: '50vh',
            backgroundColor: palette.surface,
            border: `1px solid ${palette.borderStrong}`,
            borderRadius: 10,
            boxShadow: '0 16px 40px rgba(0,0,0,0.32)',
            display: 'flex',
            flexDirection: 'column',
            overflowY: 'auto',
          }}
        >
          {availableReciters.map((r) => {
            const active = r.id === reciterId;
            return (
              <button
                key={r.id}
                type="button"
                data-testid={`qari-option-${r.id}`}
                onClick={() => {
                  stopScopedClipPlayback(false);
                  stopContinuousAudioElement();
                  setReciterId(r.id);
                  try {
                    window.localStorage.setItem('lawaih_tadabbur_reciter_v1', r.id);
                  } catch {
                    // ignore
                  }
                  setQariPickerOpen(false);
                  showToast(`Reciter: ${r.label}`);
                }}
                style={{
                  width: '100%',
                  padding: '11px 14px',
                  border: 'none',
                  borderBottom: `1px solid ${palette.border}`,
                  backgroundColor: active ? palette.surfaceSubtle : 'transparent',
                  color: palette.text,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 2,
                  cursor: 'pointer',
                  textAlign: 'left',
                }}
              >
                <span style={{ fontSize: 13, fontWeight: active ? 600 : 500, color: active ? palette.accentText : palette.text }}>
                  {r.label}
                </span>
                <span style={{ fontSize: 11.5, color: palette.textMuted }}>{r.style}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      {/* Scope-Gated Study Modal / Sheet */}
      {activeModalTab && selection && pack ? (
        <MushafStudyModal
          palette={palette}
          pack={pack}
          selection={selection}
          activeTab={activeModalTab}
          translationLang={primaryEditionMeta?.lang ?? translationLang}
          enrichingSurah={enrichingSurah}
          globalManifest={globalManifest}
          primaryEditionMeta={primaryEditionMeta}
          secondaryEditionMeta={secondaryEditionMeta}
          primaryTranslationMap={primaryR2Map}
          secondaryTranslationMap={secondaryR2Map}
          selectedTafsirId={globalPrefs.preferredTafsirId}
          selectedAsbabId={globalPrefs.preferredAsbabId}
          onSelectTafsirId={(id) => updateGlobalPrefs({ preferredTafsirId: id })}
          onSelectAsbabId={(id) => updateGlobalPrefs({ preferredAsbabId: id })}
          onChangeTab={handleOpenStudyTab}
          onClose={() => setActiveModalTab(null)}
        />
      ) : null}

      {/* Global 13-Language Translation & Comparison Picker */}
      <TranslationPickerModal
        open={translationPickerOpen}
        palette={palette}
        manifest={globalManifest}
        primaryEditionId={globalPrefs.primaryEditionId}
        secondaryEditionId={globalPrefs.secondaryEditionId}
        offlineReadyIds={offlineReadyIds}
        onSelectPrimary={(editionId) => {
          const ed = globalManifest?.translations.find((t) => t.id === editionId);
          updateGlobalPrefs({ primaryEditionId: editionId });
          if (ed) {
            setTranslationLang(ed.lang);
            showToast(`${ed.title} (${ed.lang.toUpperCase()})`);
          }
          if (!translationOn) setTranslationOn(true);
        }}
        onSelectSecondary={(editionId) => {
          updateGlobalPrefs({ secondaryEditionId: editionId });
          if (editionId) {
            const ed = globalManifest?.translations.find((t) => t.id === editionId);
            if (ed) showToast(`Comparing with ${ed.title}`);
            if (!translationOn) setTranslationOn(true);
          } else {
            showToast('Comparison translation cleared');
          }
        }}
        onOpenOfflineManager={() => setOfflinePacksOpen(true)}
        onClose={() => setTranslationPickerOpen(false)}
      />

      {/* Offline Quran Language Pack Manager */}
      <OfflinePacksModal
        open={offlinePacksOpen}
        palette={palette}
        manifest={globalManifest}
        onOfflineStatusChanged={(ids) => setOfflineReadyIds(ids)}
        onClose={() => setOfflinePacksOpen(false)}
      />

      {/* One-Time Skippable Demo Overlay (First visit only) */}
      {showDemo && !continuity.showReminderOptInPrompt ? (
        <div
          data-testid="mushaf-onetime-demo"
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 62,
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: 50,
            width: 'min(420px, calc(100% - 32px))',
            padding: '12px 16px',
            borderRadius: 10,
            backgroundColor: palette.surface,
            border: `1px solid ${palette.borderStrong}`,
            boxShadow: '0 14px 36px rgba(0,0,0,0.32)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
          }}
        >
          <div style={{ fontSize: 12.5, lineHeight: 1.55, color: palette.textSecondary }}>
            <span style={{ color: palette.text, fontWeight: 600 }}>Tap or drag any Arabic word</span>{' '}
            for meaning, tap an Ayah number to mark your stop, or press{' '}
            <span style={{ color: palette.accentText, fontWeight: 600 }}>Recite</span>.
          </div>
          <button
            type="button"
            data-testid="mushaf-demo-skip"
            onClick={() => {
              markTadabburDemoSeen();
              setShowDemo(false);
            }}
            style={{
              flexShrink: 0,
              height: 30,
              padding: '0 12px',
              borderRadius: 6,
              border: `1px solid ${palette.borderStrong}`,
              backgroundColor: 'transparent',
              color: palette.text,
              fontSize: 12,
              fontWeight: 500,
              cursor: 'pointer',
            }}
          >
            Skip
          </button>
        </div>
      ) : null}
    </div>
  );
};

export default TadabburQuranReader;
