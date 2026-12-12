import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { useTadabburBridge } from './TadabburBridgeProvider';
import {
  clampArabicSize,
  clampUrduSize,
  READER_LAYOUT,
  TADABBUR_THEMES,
  WAQF_LEGEND,
} from './theme';
import {
  createTadabburStudyStore,
  DEFAULT_PREFERENCES,
  type TadabburStudyStore,
} from './studyStore';
import {
  BISMILLAH_INDOPAK,
  BISMILLAH_UTHMANI,
  enrichRealSurah,
  EVERYAYAH_RECITERS,
  getAyahAudioUrl,
  installRealSurahOffline,
  loadRealSurahBase,
  loadSurahsMeta,
  readOfflineSurahPack,
  type SurahMeta,
} from './realCorpusService';
import { HadithBrowser } from './HadithBrowser';
import type {
  AyahRecord,
  InstalledPackRecord,
  ReaderPreferences,
  StudyBookmark,
  StudyNote,
  SurahPackContent,
  WordToken,
} from './types';

export interface TadabburReaderProps {
  initialSurah?: number;
  initialAyah?: number;
  initialSection?: 'reader' | 'saved' | 'offline';
  packContent?: SurahPackContent | null;
  guideEnabled?: boolean;
  onOpenGuide?: (context: { ayahKey?: string; wordId?: string; prompt?: string }) => void;
}

type ActiveOverlay = 'none' | 'surah_picker' | 'study_sheet' | 'settings' | 'saved' | 'offline' | 'report';
type StudyTab = 'meaning' | 'translation' | 'tafseer' | 'context' | 'note';
type ReaderSurfaceTab = 'quran' | 'hadith';

const ARABIC_FONT =
  Platform.OS === 'web'
    ? "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif"
    : undefined;
const URDU_FONT =
  Platform.OS === 'web'
    ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
    : undefined;

export const TadabburReader: React.FC<TadabburReaderProps> = ({
  initialSurah = 1,
  initialAyah,
  initialSection = 'reader',
  packContent = null,
  guideEnabled = false,
  onOpenGuide,
}) => {
  const { bridge } = useTadabburBridge();
  const storeRef = useRef<TadabburStudyStore | null>(null);
  if (!storeRef.current) {
    storeRef.current = createTadabburStudyStore(bridge);
  }
  const store = storeRef.current;

  const [surfaceTab, setSurfaceTab] = useState<ReaderSurfaceTab>('quran');
  const [activeSurah, setActiveSurah] = useState<number>(initialSurah);
  const [surahsMeta, setSurahsMeta] = useState<SurahMeta[]>([]);
  const [surahSearch, setSurahSearch] = useState<string>('');
  const [juz30Only, setJuz30Only] = useState<boolean>(false);

  const [loadedPack, setLoadedPack] = useState<SurahPackContent | null>(packContent);
  const [loadingSurah, setLoadingSurah] = useState<boolean>(!packContent);
  const [enrichingSurah, setEnrichingSurah] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [reciterId, setReciterId] = useState<string>(EVERYAYAH_RECITERS[0].id);
  const [playingAyahKey, setPlayingAyahKey] = useState<string | null>(null);
  const [playingWordId, setPlayingWordId] = useState<string | null>(null);
  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const activeLeaseRef = useRef<{ release: () => void } | null>(null);

  const [prefs, setPrefs] = useState<ReaderPreferences>(DEFAULT_PREFERENCES);
  const [overlay, setOverlay] = useState<ActiveOverlay>(
    initialSection === 'saved' ? 'saved' : initialSection === 'offline' ? 'offline' : 'none'
  );
  const [studyTab, setStudyTab] = useState<StudyTab>('translation');
  const [selectedAyahKey, setSelectedAyahKey] = useState<string | null>(
    initialAyah ? `${initialSurah}:${initialAyah}` : null
  );
  const [selectedWordId, setSelectedWordId] = useState<string | null>(null);
  const [notes, setNotes] = useState<StudyNote[]>([]);
  const [bookmarks, setBookmarks] = useState<StudyBookmark[]>([]);
  const [installedPacks, setInstalledPacks] = useState<InstalledPackRecord[]>([]);
  const [offlineBusyLabel, setOfflineBusyLabel] = useState<string | null>(null);
  const [noteDraft, setNoteDraft] = useState<string>('');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [reportCategory, setReportCategory] = useState<'script' | 'translation' | 'tafsir' | 'timing' | 'attribution' | 'other'>('translation');
  const [reportDetails, setReportDetails] = useState<string>('');

  const palette = TADABBUR_THEMES[prefs.theme];

  // Sync deep-link props into activeSurah / selectedAyahKey
  useEffect(() => {
    setActiveSurah(initialSurah);
    if (initialAyah) {
      setSelectedAyahKey(`${initialSurah}:${initialAyah}`);
    } else {
      setSelectedAyahKey(`${initialSurah}:1`);
    }
    setSelectedWordId(null);
  }, [initialSurah, initialAyah]);

  const stopAudioPlayback = useCallback(async () => {
    if (audioElRef.current) {
      try {
        audioElRef.current.pause();
        audioElRef.current.src = '';
      } catch {
        // ignore audio teardown errors
      }
      audioElRef.current = null;
    }
    if (activeLeaseRef.current) {
      try {
        activeLeaseRef.current.release();
      } catch {
        // ignore lease teardown errors
      }
      activeLeaseRef.current = null;
    }
    await store.teardownPlayback();
    setPlayingAyahKey(null);
    setPlayingWordId(null);
  }, [store]);

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [loadedPrefs, loadedNotes, loadedBookmarks, hydrated] = await Promise.all([
        store.getPreferences(),
        store.listNotes(),
        store.listBookmarks(),
        store.hydrateOfflineFromStorage(),
      ]);
      if (!mounted) return;
      setPrefs(loadedPrefs);
      setNotes(loadedNotes);
      setBookmarks(loadedBookmarks);
      setInstalledPacks(hydrated.packs);

      try {
        const metas = await loadSurahsMeta();
        if (mounted) setSurahsMeta(metas);
      } catch {
        // surah picker falls back gracefully if offline before first bundle load
      }
    })();

    const unsubSession = bridge.onSessionChange((session) => {
      void store.switchAccount(session?.userId ?? 'guest').then(async () => {
        if (!mounted) return;
        setNotes(await store.listNotes());
        setBookmarks(await store.listBookmarks());
      });
    });

    return () => {
      mounted = false;
      unsubSession();
      void stopAudioPlayback();
    };
  }, [bridge, store, stopAudioPlayback]);

  // Load real Surah (offline IndexedDB first -> instant verified 114-Surah bundle -> live WBW & Classical Sunni Tafsir enrichment)
  useEffect(() => {
    if (packContent) {
      setLoadedPack(packContent);
      setLoadingSurah(false);
      setLoadError(null);
      return;
    }
    let cancelled = false;
    setLoadingSurah(true);
    setLoadError(null);
    void stopAudioPlayback();

    (async () => {
      try {
        const offlinePack = await readOfflineSurahPack(bridge, activeSurah);
        if (offlinePack && !cancelled) {
          setLoadedPack(offlinePack);
          setLoadingSurah(false);
          return;
        }

        const basePack = await loadRealSurahBase(activeSurah, reciterId);
        if (cancelled) return;
        setLoadedPack(basePack);
        setLoadingSurah(false);

        if (activeSurah !== 1) {
          setEnrichingSurah(true);
          try {
            const enriched = await enrichRealSurah(activeSurah, reciterId);
            if (!cancelled) {
              setLoadedPack(enriched);
            }
          } catch {
            // Keep verified base Quran + Kanzul Iman even if offline for WBW/Tafsir
          } finally {
            if (!cancelled) setEnrichingSurah(false);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err instanceof Error ? err.message : `Unable to load Surah ${activeSurah}`);
          setLoadingSurah(false);
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activeSurah, reciterId, packContent, bridge, stopAudioPlayback]);

  const activePack: SurahPackContent | null = loadedPack;
  const ayahs = activePack?.ayahs ?? [];

  const selectedAyah: AyahRecord | null = useMemo(() => {
    if (!selectedAyahKey) return ayahs[0] ?? null;
    return ayahs.find((a) => a.key === selectedAyahKey) ?? ayahs[0] ?? null;
  }, [ayahs, selectedAyahKey]);

  const selectedWord: WordToken | null = useMemo(() => {
    if (!selectedWordId || !selectedAyah) return null;
    return selectedAyah.words.find((w) => w.id === selectedWordId) ?? null;
  }, [selectedAyah, selectedWordId]);

  const updatePref = useCallback(
    async (patch: Partial<ReaderPreferences>) => {
      const next = await store.savePreferences(patch);
      setPrefs(next);
    },
    [store]
  );

  const navigateToSurah = useCallback(
    (surahNum: number) => {
      const safe = Math.max(1, Math.min(114, surahNum));
      setActiveSurah(safe);
      setSelectedAyahKey(`${safe}:1`);
      setSelectedWordId(null);
      setOverlay('none');
      setSurfaceTab('quran');
      bridge.openReference({ type: 'surah', surahId: safe });
    },
    [bridge]
  );

  const handleSelectWord = useCallback((ayah: AyahRecord, word: WordToken) => {
    setSelectedAyahKey(ayah.key);
    setSelectedWordId(word.id);
    setStudyTab('meaning');
    setOverlay('study_sheet');
  }, []);

  const handleSelectAyah = useCallback((ayah: AyahRecord) => {
    setSelectedAyahKey(ayah.key);
    setSelectedWordId(null);
    setStudyTab('translation');
    setOverlay('study_sheet');
  }, []);

  const playAudioUrlWithLease = useCallback(
    async (url: string, label: string, marker: { ayahKey?: string; wordId?: string }) => {
      await stopAudioPlayback();
      try {
        const lease = await bridge.media.acquireFocus();
        activeLeaseRef.current = lease;
      } catch {
        // proceed gracefully if host audio focus is not applicable
      }

      if (typeof window !== 'undefined' && typeof Audio !== 'undefined') {
        const audio = new Audio(url);
        audioElRef.current = audio;
        setPlayingAyahKey(marker.ayahKey ?? null);
        setPlayingWordId(marker.wordId ?? null);
        audio.onended = () => {
          void stopAudioPlayback();
        };
        audio.onerror = () => {
          void stopAudioPlayback();
          setStatusMessage(`Could not stream ${label}. Check internet connection or switch reciter in Settings.`);
        };
        try {
          await audio.play();
          setStatusMessage(null);
        } catch {
          await stopAudioPlayback();
          setStatusMessage(`Playback blocked by browser autoplay policy — tap Recite again for ${label}.`);
        }
      } else {
        setStatusMessage(`Audio playback requires a media-capable browser environment.`);
      }
    },
    [bridge.media, stopAudioPlayback]
  );

  const handleReciteAyah = useCallback(
    async (ayah: AyahRecord) => {
      if (playingAyahKey === ayah.key) {
        await stopAudioPlayback();
        return;
      }
      const url = getAyahAudioUrl(reciterId, ayah.surah, ayah.ayah);
      const reciter = EVERYAYAH_RECITERS.find((r) => r.id === reciterId) || EVERYAYAH_RECITERS[0];
      setSelectedAyahKey(ayah.key);
      await playAudioUrlWithLease(url, `Ayah ${ayah.key} (${reciter.label})`, { ayahKey: ayah.key });
    },
    [playingAyahKey, reciterId, stopAudioPlayback, playAudioUrlWithLease]
  );

  const handleReciteWord = useCallback(
    async (word: WordToken) => {
      if (!word.audio_url) {
        setStatusMessage('Word pronunciation audio is loading or unavailable for this token.');
        return;
      }
      if (playingWordId === word.id) {
        await stopAudioPlayback();
        return;
      }
      await playAudioUrlWithLease(word.audio_url, `Word ${word.id}`, { wordId: word.id });
    },
    [playingWordId, stopAudioPlayback, playAudioUrlWithLease]
  );

  const handlePlaySelected = useCallback(async () => {
    if (!selectedAyah) return;
    await handleReciteAyah(selectedAyah);
  }, [selectedAyah, handleReciteAyah]);

  // Desktop keyboard shortcuts (Space, Arrows, T, G / Ctrl+K, Escape)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || target?.isContentEditable) {
        if (e.key === 'Escape') setOverlay('none');
        return;
      }
      if (e.key === 'Escape') {
        if (overlay !== 'none') {
          e.preventDefault();
          setOverlay('none');
        }
        return;
      }
      if (surfaceTab !== 'quran') return;
      if (e.key === ' ' && ayahs.length > 0) {
        e.preventDefault();
        void handlePlaySelected();
        return;
      }
      if (e.key === 'ArrowDown' && ayahs.length > 0) {
        e.preventDefault();
        const idx = ayahs.findIndex((a) => a.key === selectedAyah?.key);
        const next = ayahs[Math.min(ayahs.length - 1, Math.max(0, idx + 1))];
        if (next) setSelectedAyahKey(next.key);
        return;
      }
      if (e.key === 'ArrowUp' && ayahs.length > 0) {
        e.preventDefault();
        const idx = ayahs.findIndex((a) => a.key === selectedAyah?.key);
        const prev = ayahs[Math.max(0, idx - 1)];
        if (prev) setSelectedAyahKey(prev.key);
        return;
      }
      if ((e.key === 't' || e.key === 'T') && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setOverlay((curr) => (curr === 'study_sheet' ? 'none' : 'study_sheet'));
        return;
      }
      if (((e.key === 'g' || e.key === 'G') && !e.metaKey && !e.ctrlKey) || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')) {
        if (guideEnabled && onOpenGuide) {
          e.preventDefault();
          onOpenGuide({ ayahKey: selectedAyah?.key, wordId: selectedWord?.id });
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [ayahs, selectedAyah, selectedWord, overlay, surfaceTab, guideEnabled, onOpenGuide, handlePlaySelected]);

  const handleSaveNote = async () => {
    if (!selectedAyah || !noteDraft.trim()) return;
    const res = await store.upsertNote({
      ayah_key: selectedAyah.key,
      word_ids: selectedWord ? [selectedWord.id] : undefined,
      body: noteDraft.trim(),
    });
    if (res.ok) {
      setNoteDraft('');
      setNotes(await store.listNotes());
      setStatusMessage(`Saved personal note for ${selectedAyah.key}.`);
    } else {
      setStatusMessage(`Note conflict (${res.code}): review latest saved version before overwriting.`);
    }
  };

  const handleToggleBookmark = async (ayahKey: string) => {
    const res = await store.toggleBookmark(ayahKey);
    setBookmarks(await store.listBookmarks());
    setStatusMessage(res.bookmarked ? `Bookmarked ${ayahKey}.` : `Removed bookmark ${ayahKey}.`);
  };

  const handleShareAyah = async (ayah: AyahRecord) => {
    const firstTrans = ayah.translations[0];
    const safe = store.buildSafeSharePayload({
      key: ayah.key,
      text_uthmani: ayah.text_uthmani,
      translation: firstTrans?.text,
      attribution: firstTrans ? `${firstTrans.edition_label} (${firstTrans.translator})` : undefined,
    });
    if (bridge.shareLink) {
      await bridge.shareLink({ title: `Surah ${ayah.surah} Ayah ${ayah.ayah}`, url: safe.url });
    }
    setStatusMessage('Prepared share link (private personal notes are never included).');
  };

  const handleSubmitReport = async () => {
    if (!selectedAyah || !reportDetails.trim()) return;
    await store.submitMistakeReport({
      ayah_key: selectedAyah.key,
      revision_id: selectedAyah.revision_id,
      layer: reportCategory,
      category: reportCategory,
      details: reportDetails.trim(),
    });
    setReportDetails('');
    setOverlay('none');
    setStatusMessage(`Correction report recorded against revision ${selectedAyah.revision_id}.`);
  };

  const refreshInstalledPacks = useCallback(async () => {
    const hydrated = await store.hydrateOfflineFromStorage();
    setInstalledPacks(hydrated.packs);
  }, [store]);

  const handleDownloadCurrentSurahOffline = async () => {
    setOfflineBusyLabel(`Downloading & verifying Surah ${activeSurah}...`);
    try {
      const res = await installRealSurahOffline(bridge, activeSurah, reciterId);
      await refreshInstalledPacks();
      setStatusMessage(
        `Saved Surah ${activeSurah} offline (${(res.bytes / 1024).toFixed(1)} KB, SHA-256 verified).`
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Offline download failed.');
    } finally {
      setOfflineBusyLabel(null);
    }
  };

  const handleDownloadJuz30Offline = async () => {
    try {
      let totalBytes = 0;
      for (let s = 78; s <= 114; s += 1) {
        setOfflineBusyLabel(`Downloading Juz 30 (${s - 77} / 37 · Surah ${s})...`);
        const res = await installRealSurahOffline(bridge, s, reciterId);
        totalBytes += res.bytes;
      }
      await refreshInstalledPacks();
      setStatusMessage(
        `Juz 30 (37 Surahs) installed offline (${(totalBytes / 1024).toFixed(0)} KB, SHA-256 verified).`
      );
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Juz 30 offline download interrupted.');
    } finally {
      setOfflineBusyLabel(null);
    }
  };

  const filteredSurahs = useMemo(() => {
    const q = surahSearch.trim().toLowerCase();
    return surahsMeta.filter((m) => {
      if (juz30Only && m.surah < 78) return false;
      if (!q) return true;
      return (
        String(m.surah) === q ||
        m.name_en.toLowerCase().includes(q) ||
        m.meaning_en.toLowerCase().includes(q) ||
        m.name_ar.includes(surahSearch.trim())
      );
    });
  }, [surahsMeta, surahSearch, juz30Only]);

  const isBookmarked = (key: string) => bookmarks.some((b) => b.ayah_key === key);
  const currentReciter = EVERYAYAH_RECITERS.find((r) => r.id === reciterId) || EVERYAYAH_RECITERS[0];

  return (
    <View style={{ flex: 1, backgroundColor: palette.surface }}>
      {/* Quiet minimal reader header */}
      <View
        style={{
          borderBottomWidth: 1,
          borderBottomColor: palette.border,
          backgroundColor: palette.elevated,
          paddingHorizontal: 16,
          paddingVertical: 10,
        }}
      >
        <View
          style={{
            maxWidth: READER_LAYOUT.maxColumnWidth,
            width: '100%',
            alignSelf: 'center',
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Back"
              onPress={() => {
                if (overlay !== 'none') {
                  setOverlay('none');
                } else {
                  bridge.onNavigateBack();
                }
              }}
              style={{
                minHeight: READER_LAYOUT.minTouchTarget,
                minWidth: READER_LAYOUT.minTouchTarget,
                justifyContent: 'center',
                alignItems: 'center',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: palette.border,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 15 }}>←</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Choose Surah (1 to 114)"
              onPress={() => {
                setSurfaceTab('quran');
                setOverlay(overlay === 'surah_picker' ? 'none' : 'surah_picker');
              }}
              style={{
                minHeight: READER_LAYOUT.minTouchTarget,
                justifyContent: 'center',
                paddingHorizontal: 8,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: overlay === 'surah_picker' ? palette.accent : palette.border,
                backgroundColor: overlay === 'surah_picker' ? palette.selection : palette.surface,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 15, fontWeight: '600' }}>
                {activePack ? `${activePack.surah}. ${activePack.name_en} ▾` : `Surah ${activeSurah} ▾`}
              </Text>
              <Text style={{ color: palette.muted, fontSize: 11 }}>
                {surfaceTab === 'hadith'
                  ? 'Sihah Sittah · 6 Books'
                  : `${prefs.view_mode === 'beginner' ? 'Beginner' : 'Deep'} · ${
                      prefs.script === 'uthmani' ? 'Uthmani' : 'IndoPak'
                    }${enrichingSurah ? ' · Loading Tafsir...' : ''}`}
              </Text>
            </Pressable>
          </View>

          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Switch between Quran and Hadith"
              onPress={() => {
                setOverlay('none');
                setSurfaceTab((curr) => (curr === 'quran' ? 'hadith' : 'quran'));
              }}
              style={{
                minHeight: READER_LAYOUT.minTouchTarget,
                paddingHorizontal: 12,
                justifyContent: 'center',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: surfaceTab === 'hadith' ? palette.accent : palette.border,
                backgroundColor: surfaceTab === 'hadith' ? palette.selection : palette.surface,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 13 }}>
                {surfaceTab === 'hadith' ? 'Quran' : 'Hadith'}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Toggle Beginner and Deep study view"
              onPress={() => void updatePref({ view_mode: prefs.view_mode === 'beginner' ? 'deep' : 'beginner' })}
              style={{
                minHeight: READER_LAYOUT.minTouchTarget,
                paddingHorizontal: 10,
                justifyContent: 'center',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: palette.border,
                backgroundColor: palette.surface,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 13 }}>
                {prefs.view_mode === 'beginner' ? 'Deep' : 'Beginner'}
              </Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Saved notes and bookmarks"
              onPress={() => setOverlay(overlay === 'saved' ? 'none' : 'saved')}
              style={{
                minHeight: READER_LAYOUT.minTouchTarget,
                paddingHorizontal: 10,
                justifyContent: 'center',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: overlay === 'saved' ? palette.accent : palette.border,
                backgroundColor: overlay === 'saved' ? palette.selection : palette.surface,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 13 }}>Saved</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Offline packs and editions"
              onPress={() => setOverlay(overlay === 'offline' ? 'none' : 'offline')}
              style={{
                minHeight: READER_LAYOUT.minTouchTarget,
                paddingHorizontal: 10,
                justifyContent: 'center',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: overlay === 'offline' ? palette.accent : palette.border,
                backgroundColor: overlay === 'offline' ? palette.selection : palette.surface,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 13 }}>Offline</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Reader settings"
              onPress={() => setOverlay(overlay === 'settings' ? 'none' : 'settings')}
              style={{
                minHeight: READER_LAYOUT.minTouchTarget,
                paddingHorizontal: 10,
                justifyContent: 'center',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: overlay === 'settings' ? palette.accent : palette.border,
                backgroundColor: overlay === 'settings' ? palette.selection : palette.surface,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 13 }}>Aa</Text>
            </Pressable>

            <Pressable
              accessibilityRole="button"
              accessibilityLabel={guideEnabled ? 'Ask Taffarus Guide' : 'Taffarus Guide unavailable'}
              disabled={!guideEnabled || !onOpenGuide}
              onPress={() => onOpenGuide?.({ ayahKey: selectedAyah?.key, wordId: selectedWord?.id })}
              style={{
                minHeight: READER_LAYOUT.minTouchTarget,
                paddingHorizontal: 12,
                justifyContent: 'center',
                borderRadius: 6,
                borderWidth: 1,
                borderColor: guideEnabled ? palette.accent : palette.border,
                backgroundColor: guideEnabled ? palette.selection : palette.surface,
                opacity: guideEnabled ? 1 : 0.45,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 13, fontWeight: '600' }}>Guide</Text>
            </Pressable>
          </View>
        </View>
      </View>

      {/* Main Content: either Hadith Browser or Quran Mushaf */}
      {surfaceTab === 'hadith' ? (
        <HadithBrowser theme={prefs.theme} arabicFontSize={prefs.arabic_font_size} />
      ) : (
        <ScrollView
          style={{ flex: 1 }}
          contentContainerStyle={{
            maxWidth: READER_LAYOUT.maxColumnWidth,
            width: '100%',
            alignSelf: 'center',
            paddingHorizontal: 16,
            paddingVertical: 20,
            gap: 16,
          }}
        >
          {statusMessage ? (
            <View
              accessibilityRole="alert"
              style={{
                padding: 12,
                borderRadius: 6,
                backgroundColor: palette.elevated,
                borderWidth: 1,
                borderColor: palette.accent,
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: 12,
              }}
            >
              <Text style={{ color: palette.text, fontSize: 13, flex: 1 }}>{statusMessage}</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss status message"
                onPress={() => setStatusMessage(null)}
                style={{ minHeight: 44, minWidth: 44, justifyContent: 'center', alignItems: 'center' }}
              >
                <Text style={{ color: palette.muted, fontSize: 13 }}>Dismiss</Text>
              </Pressable>
            </View>
          ) : null}

          {loadingSurah ? (
            <View
              style={{
                backgroundColor: palette.elevated,
                borderWidth: 1,
                borderColor: palette.border,
                borderRadius: 8,
                padding: 24,
                alignItems: 'center',
              }}
            >
              <Text style={{ color: palette.muted, fontSize: 14 }}>
                Loading verified Surah {activeSurah} (Tanzil Uthmani + Kanzul Iman)...
              </Text>
            </View>
          ) : loadError || !activePack ? (
            <View
              style={{
                backgroundColor: palette.dangerBg,
                borderWidth: 1,
                borderColor: palette.dangerBorder,
                borderRadius: 8,
                padding: 20,
                gap: 10,
              }}
            >
              <Text style={{ color: palette.dangerText, fontSize: 16, fontWeight: '600' }}>
                Unable to load Surah {activeSurah}
              </Text>
              <Text style={{ color: palette.dangerText, fontSize: 13 }}>
                {loadError || 'Surah pack could not be read.'}
              </Text>
            </View>
          ) : (
            <>
              {/* Surah Title Banner */}
              <View
                style={{
                  backgroundColor: palette.elevated,
                  borderWidth: 1,
                  borderColor: palette.border,
                  borderRadius: 8,
                  padding: 16,
                  gap: 6,
                }}
              >
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <View>
                    <Text style={{ color: palette.text, fontSize: 20, fontWeight: '600' }}>
                      {activePack.surah}. {activePack.name_en}
                    </Text>
                    <Text style={{ color: palette.muted, fontSize: 12 }}>
                      {activePack.revelation_place || ''} · {activePack.ayah_count} Ayahs · Reciter: {currentReciter.label}
                    </Text>
                  </View>
                  <Text
                    style={{
                      color: palette.accent,
                      fontSize: 26,
                      fontFamily: ARABIC_FONT,
                      letterSpacing: 0,
                    }}
                  >
                    {activePack.name_ar}
                  </Text>
                </View>
                {activePack.reviewed_brief ? (
                  <Text style={{ color: palette.muted, fontSize: 13, lineHeight: 20 }}>
                    {activePack.reviewed_brief}
                  </Text>
                ) : null}
              </View>

              {/* Uncounted Bismillah header for all Surahs except Surah 1 (counted as ayah 1) and Surah 9 */}
              {activePack.requires_bismillah_header ? (
                <View style={{ paddingVertical: 10, alignItems: 'center' }}>
                  <Text
                    style={{
                      color: palette.text,
                      fontSize: Math.min(40, prefs.arabic_font_size + 2),
                      lineHeight: Math.round(Math.min(40, prefs.arabic_font_size + 2) * 1.9),
                      letterSpacing: 0,
                      textAlign: 'center',
                      fontFamily: ARABIC_FONT,
                    }}
                  >
                    {prefs.script === 'indopak' ? BISMILLAH_INDOPAK : BISMILLAH_UTHMANI}
                  </Text>
                </View>
              ) : null}

              {/* Dismissible first-use selection hint */}
              {!prefs.dismissed_selection_hint ? (
                <View
                  style={{
                    backgroundColor: palette.selection,
                    borderWidth: 1,
                    borderColor: palette.accent,
                    borderRadius: 8,
                    padding: 12,
                    flexDirection: 'row',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13, flex: 1 }}>
                    Tap any Arabic word for word-by-word meaning &amp; pronunciation, or tap the ayah number for Kanzul Iman, Classical Sunni Tafsir, and Notes.
                  </Text>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Dismiss selection hint"
                    onPress={() => void updatePref({ dismissed_selection_hint: true })}
                    style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' }}
                  >
                    <Text style={{ color: palette.accent, fontSize: 13, fontWeight: '600' }}>Got it</Text>
                  </Pressable>
                </View>
              ) : null}

              {/* Ayah rows */}
              {ayahs.map((ayah) => {
                const isSelectedAyah = selectedAyah?.key === ayah.key;
                const isThisPlaying = playingAyahKey === ayah.key;
                if (ayah.quarantined) {
                  return (
                    <View
                      key={ayah.key}
                      style={{
                        backgroundColor: palette.dangerBg,
                        borderWidth: 1,
                        borderColor: palette.dangerBorder,
                        borderRadius: 8,
                        padding: 16,
                      }}
                    >
                      <Text style={{ color: palette.dangerText, fontSize: 14 }}>
                        Ayah {ayah.key} is temporarily quarantined pending a signed correction update. Your personal notes remain safe.
                      </Text>
                    </View>
                  );
                }

                return (
                  <View
                    key={ayah.key}
                    style={{
                      backgroundColor: isSelectedAyah || isThisPlaying ? palette.elevated : 'transparent',
                      borderBottomWidth: 1,
                      borderBottomColor: palette.border,
                      paddingVertical: 16,
                      paddingHorizontal: 12,
                      borderRadius: isSelectedAyah || isThisPlaying ? 8 : 0,
                      gap: 12,
                    }}
                  >
                    {/* Ayah header bar */}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                      <Pressable
                        accessibilityRole="button"
                        accessibilityLabel={`Open study sheet for Ayah ${ayah.key}`}
                        onPress={() => handleSelectAyah(ayah)}
                        style={{
                          minHeight: 44,
                          paddingHorizontal: 10,
                          justifyContent: 'center',
                          borderRadius: 6,
                          backgroundColor: isSelectedAyah ? palette.selection : palette.elevated,
                          borderWidth: 1,
                          borderColor: isSelectedAyah ? palette.accent : palette.border,
                        }}
                      >
                        <Text style={{ color: palette.accent, fontSize: 13, fontWeight: '600' }}>
                          {ayah.key}
                          {ayah.sajdah_hanafi ? ' · Sajdah (Hanafi)' : ''}
                          {ayah.commentaries.length > 0 ? ' · Tafsir' : ''}
                        </Text>
                      </Pressable>

                      <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={isThisPlaying ? `Stop reciting ${ayah.key}` : `Recite Ayah ${ayah.key}`}
                          onPress={() => void handleReciteAyah(ayah)}
                          style={{
                            minHeight: 44,
                            paddingHorizontal: 10,
                            justifyContent: 'center',
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: isThisPlaying ? palette.accent : palette.border,
                            backgroundColor: isThisPlaying ? palette.selection : 'transparent',
                          }}
                        >
                          <Text style={{ color: isThisPlaying ? palette.accent : palette.text, fontSize: 13 }}>
                            {isThisPlaying ? '■ Stop' : '▶ Recite'}
                          </Text>
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={isBookmarked(ayah.key) ? `Remove bookmark ${ayah.key}` : `Bookmark ${ayah.key}`}
                          onPress={() => void handleToggleBookmark(ayah.key)}
                          style={{
                            minHeight: 44,
                            paddingHorizontal: 10,
                            justifyContent: 'center',
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: palette.border,
                          }}
                        >
                          <Text style={{ color: isBookmarked(ayah.key) ? palette.accent : palette.muted, fontSize: 13 }}>
                            {isBookmarked(ayah.key) ? 'Bookmarked' : 'Bookmark'}
                          </Text>
                        </Pressable>

                        <Pressable
                          accessibilityRole="button"
                          accessibilityLabel={`Share Ayah ${ayah.key}`}
                          onPress={() => void handleShareAyah(ayah)}
                          style={{
                            minHeight: 44,
                            paddingHorizontal: 10,
                            justifyContent: 'center',
                            borderRadius: 6,
                            borderWidth: 1,
                            borderColor: palette.border,
                          }}
                        >
                          <Text style={{ color: palette.muted, fontSize: 13 }}>Share</Text>
                        </Pressable>
                      </View>
                    </View>

                    {/* Interactive RTL Arabic word tokens */}
                    <View
                      style={{
                        flexDirection: 'row-reverse',
                        flexWrap: 'wrap',
                        gap: 8,
                        alignItems: 'center',
                      }}
                    >
                      {ayah.words.map((word) => {
                        const wordText =
                          prefs.script === 'indopak' && word.text_indopak ? word.text_indopak : word.text_uthmani;
                        const isWordActive = selectedWordId === word.id;
                        return (
                          <Pressable
                            key={word.id}
                            accessibilityRole="button"
                            accessibilityLabel={`Word ${word.position} of ${ayah.key}: ${wordText}`}
                            accessibilityState={{ selected: isWordActive }}
                            onPress={() => handleSelectWord(ayah, word)}
                            style={{
                              minHeight: 44,
                              paddingHorizontal: 6,
                              paddingVertical: 4,
                              borderRadius: 6,
                              backgroundColor: isWordActive ? palette.selection : 'transparent',
                              borderWidth: isWordActive ? 1 : 0,
                              borderColor: palette.accent,
                              justifyContent: 'center',
                              alignItems: 'center',
                            }}
                          >
                            <Text
                              style={{
                                color: palette.text,
                                fontSize: prefs.arabic_font_size,
                                lineHeight: Math.round(prefs.arabic_font_size * READER_LAYOUT.arabicLineHeightRatio),
                                letterSpacing: 0,
                                textAlign: 'right',
                                fontFamily: ARABIC_FONT,
                              }}
                            >
                              {wordText}
                            </Text>
                            {prefs.view_mode === 'deep' && word.meaning_en ? (
                              <Text style={{ color: palette.muted, fontSize: 11, textAlign: 'center' }}>
                                {word.meaning_en}
                              </Text>
                            ) : null}
                          </Pressable>
                        );
                      })}
                    </View>

                    {/* Inline Kanzul Iman Urdu & English Translations */}
                    <View style={{ gap: 10 }}>
                      {ayah.translations.map((tr) => {
                        const isUr = tr.language === 'ur';
                        return (
                          <View key={tr.edition_id} style={{ gap: 2 }}>
                            <Text
                              style={{
                                color: palette.text,
                                fontSize: isUr ? prefs.urdu_font_size : 15,
                                lineHeight: isUr
                                  ? Math.round(prefs.urdu_font_size * READER_LAYOUT.urduLineHeightRatio)
                                  : 24,
                                letterSpacing: 0,
                                textAlign: isUr ? 'right' : 'left',
                                fontFamily: isUr ? URDU_FONT : undefined,
                              }}
                            >
                              {tr.text}
                            </Text>
                            <Text style={{ color: palette.muted, fontSize: 11, textAlign: isUr ? 'right' : 'left' }}>
                              {tr.edition_label} · {tr.translator}
                            </Text>
                          </View>
                        );
                      })}
                    </View>
                  </View>
                );
              })}

              {/* Surah Footer Navigation */}
              <View
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingTop: 12,
                  paddingBottom: 24,
                  gap: 10,
                }}
              >
                <Pressable
                  accessibilityRole="button"
                  disabled={activeSurah <= 1}
                  onPress={() => navigateToSurah(activeSurah - 1)}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: 14,
                    justifyContent: 'center',
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: palette.border,
                    opacity: activeSurah <= 1 ? 0.4 : 1,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>← Previous Surah</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  onPress={() => setOverlay('surah_picker')}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: 14,
                    justifyContent: 'center',
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: palette.accent,
                    backgroundColor: palette.selection,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13, fontWeight: '600' }}>All 114 Surahs</Text>
                </Pressable>

                <Pressable
                  accessibilityRole="button"
                  disabled={activeSurah >= 114}
                  onPress={() => navigateToSurah(activeSurah + 1)}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: 14,
                    justifyContent: 'center',
                    borderRadius: 6,
                    borderWidth: 1,
                    borderColor: palette.border,
                    opacity: activeSurah >= 114 ? 0.4 : 1,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>Next Surah →</Text>
                </Pressable>
              </View>
            </>
          )}
        </ScrollView>
      )}

      {/* Surah 1-114 Picker overlay */}
      {overlay === 'surah_picker' ? (
        <View style={{ borderTopWidth: 1, borderTopColor: palette.accent, backgroundColor: palette.elevated, padding: 16, maxHeight: '65%' }}>
          <View style={{ maxWidth: READER_LAYOUT.maxColumnWidth, width: '100%', alignSelf: 'center', gap: 10, flex: 1 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>
                Choose Surah (114 Surahs · 6,236 Ayahs)
              </Text>
              <Pressable accessibilityRole="button" onPress={() => setOverlay('none')} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
                <Text style={{ color: palette.accent, fontSize: 14 }}>Close</Text>
              </Pressable>
            </View>

            <View style={{ flexDirection: 'row', gap: 8 }}>
              <TextInput
                accessibilityLabel="Search Surahs by number or name"
                value={surahSearch}
                onChangeText={setSurahSearch}
                placeholder="Search e.g. 36, Ya-Sin, Al-Kahf, يس..."
                placeholderTextColor={palette.muted}
                style={{
                  flex: 1,
                  minHeight: 44,
                  paddingHorizontal: 10,
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: palette.border,
                  backgroundColor: palette.surface,
                  color: palette.text,
                  fontSize: 14,
                }}
              />
              <Pressable
                accessibilityRole="button"
                onPress={() => setJuz30Only((v) => !v)}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 12,
                  justifyContent: 'center',
                  borderRadius: 6,
                  borderWidth: 1,
                  borderColor: juz30Only ? palette.accent : palette.border,
                  backgroundColor: juz30Only ? palette.selection : palette.surface,
                }}
              >
                <Text style={{ color: palette.text, fontSize: 13 }}>Juz 30</Text>
              </Pressable>
            </View>

            <ScrollView style={{ maxHeight: 340 }}>
              <View style={{ gap: 6 }}>
                {filteredSurahs.map((m) => {
                  const isCurrent = m.surah === activeSurah;
                  return (
                    <Pressable
                      key={m.surah}
                      accessibilityRole="button"
                      onPress={() => navigateToSurah(m.surah)}
                      style={{
                        minHeight: 48,
                        paddingHorizontal: 12,
                        paddingVertical: 8,
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: isCurrent ? palette.accent : palette.border,
                        backgroundColor: isCurrent ? palette.selection : palette.surface,
                        flexDirection: 'row',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                      }}
                    >
                      <View>
                        <Text style={{ color: palette.text, fontSize: 14, fontWeight: '600' }}>
                          {m.surah}. {m.name_en} ({m.meaning_en})
                        </Text>
                        <Text style={{ color: palette.muted, fontSize: 11 }}>
                          {m.revelation_type} · {m.ayah_count} Ayahs · Juz {m.juz_start}
                          {m.sajdah_ayahs.length > 0 ? ' · Sajdah' : ''}
                        </Text>
                      </View>
                      <Text style={{ color: palette.accent, fontSize: 18, fontFamily: ARABIC_FONT }}>
                        {m.name_ar}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </ScrollView>
          </View>
        </View>
      ) : null}

      {/* Study Sheet overlay */}
      {overlay === 'study_sheet' && selectedAyah ? (
        <View
          accessibilityRole="none"
          style={{
            borderTopWidth: 1,
            borderTopColor: palette.accent,
            backgroundColor: palette.elevated,
            maxHeight: '58%',
            padding: 16,
          }}
        >
          <View style={{ maxWidth: READER_LAYOUT.maxColumnWidth, width: '100%', alignSelf: 'center', gap: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <Text style={{ color: palette.text, fontSize: 15, fontWeight: '600' }}>
                Study Sheet · {selectedWord ? `Word ${selectedWord.id}` : `Ayah ${selectedAyah.key}`}
              </Text>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {selectedWord?.audio_url ? (
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleReciteWord(selectedWord)}
                    style={{
                      minHeight: 44,
                      paddingHorizontal: 12,
                      justifyContent: 'center',
                      borderRadius: 6,
                      backgroundColor: palette.selection,
                      borderWidth: 1,
                      borderColor: palette.accent,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 13 }}>
                      {playingWordId === selectedWord.id ? '■ Stop Word' : '▶ Word'}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void handlePlaySelected()}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: 12,
                    justifyContent: 'center',
                    borderRadius: 6,
                    backgroundColor: palette.selection,
                    borderWidth: 1,
                    borderColor: palette.accent,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>
                    {playingAyahKey === selectedAyah.key ? '■ Stop Ayah' : '▶ Recite Ayah'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setOverlay('report')}
                  style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
                >
                  <Text style={{ color: palette.muted, fontSize: 13 }}>Report</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => setOverlay('none')}
                  style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>Close</Text>
                </Pressable>
              </View>
            </View>

            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {(['meaning', 'translation', 'tafseer', 'context', 'note'] as StudyTab[]).map((tab) => (
                <Pressable
                  key={tab}
                  accessibilityRole="button"
                  accessibilityState={{ selected: studyTab === tab }}
                  onPress={() => setStudyTab(tab)}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: 12,
                    justifyContent: 'center',
                    borderRadius: 6,
                    backgroundColor: studyTab === tab ? palette.selection : palette.surface,
                    borderWidth: 1,
                    borderColor: studyTab === tab ? palette.accent : palette.border,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>
                    {tab === 'meaning'
                      ? 'Word Meaning'
                      : tab === 'translation'
                        ? 'Kanzul Iman'
                        : tab === 'tafseer'
                          ? `Tafseer (${selectedAyah.commentaries.length})`
                          : tab === 'context'
                            ? 'Shan-e-Nuzul'
                            : 'Personal Note'}
                  </Text>
                </Pressable>
              ))}
            </View>

            <ScrollView style={{ maxHeight: 240 }}>
              {studyTab === 'meaning' ? (
                selectedWord ? (
                  <View style={{ gap: 8 }}>
                    <Text
                      style={{
                        color: palette.text,
                        fontSize: 30,
                        lineHeight: 56,
                        textAlign: 'right',
                        fontFamily: ARABIC_FONT,
                        letterSpacing: 0,
                      }}
                    >
                      {prefs.script === 'indopak' && selectedWord.text_indopak
                        ? selectedWord.text_indopak
                        : selectedWord.text_uthmani}
                    </Text>
                    {selectedWord.transliteration ? (
                      <Text style={{ color: palette.muted, fontSize: 13 }}>
                        Transliteration: {selectedWord.transliteration}
                      </Text>
                    ) : null}
                    <Text style={{ color: palette.text, fontSize: 15 }}>
                      English: {selectedWord.meaning_en || (enrichingSurah ? 'Loading word meaning...' : 'Unavailable offline')}
                    </Text>
                    <Text
                      style={{
                        color: palette.text,
                        fontSize: prefs.urdu_font_size,
                        lineHeight: Math.round(prefs.urdu_font_size * READER_LAYOUT.urduLineHeightRatio),
                        textAlign: 'right',
                        fontFamily: URDU_FONT,
                        letterSpacing: 0,
                      }}
                    >
                      {selectedWord.meaning_ur || (enrichingSurah ? 'لفظی ترجمہ لوڈ ہو رہا ہے...' : 'آف لائن دستیاب نہیں')}
                    </Text>
                  </View>
                ) : (
                  <Text style={{ color: palette.muted, fontSize: 14 }}>
                    Tap any Arabic word above to inspect its Urdu &amp; English word-by-word meaning and audio pronunciation.
                  </Text>
                )
              ) : null}

              {studyTab === 'translation' ? (
                <View style={{ gap: 12 }}>
                  {selectedAyah.translations.map((tr) => {
                    const isUr = tr.language === 'ur';
                    return (
                      <View key={tr.edition_id} style={{ gap: 4 }}>
                        <Text style={{ color: palette.accent, fontSize: 12 }}>
                          {tr.edition_label} · {tr.translator}
                        </Text>
                        <Text
                          style={{
                            color: palette.text,
                            fontSize: isUr ? prefs.urdu_font_size : 15,
                            lineHeight: isUr
                              ? Math.round(prefs.urdu_font_size * READER_LAYOUT.urduLineHeightRatio)
                              : 24,
                            textAlign: isUr ? 'right' : 'left',
                            fontFamily: isUr ? URDU_FONT : undefined,
                            letterSpacing: 0,
                          }}
                        >
                          {tr.text}
                        </Text>
                      </View>
                    );
                  })}
                </View>
              ) : null}

              {studyTab === 'tafseer' ? (
                <View style={{ gap: 14 }}>
                  {selectedAyah.commentaries.length === 0 ? (
                    <Text style={{ color: palette.muted, fontSize: 14 }}>
                      {enrichingSurah
                        ? `Loading Classical Sunni Tafsir (Jalalayn, Nasafi Hanafi, Qurtubi) for ${selectedAyah.key}...`
                        : `No Tafsir cached for ${selectedAyah.key} while offline.`}
                    </Text>
                  ) : (
                    selectedAyah.commentaries.map((c) => {
                      const isAr = c.language === 'ar';
                      return (
                        <View
                          key={c.edition_id}
                          style={{
                            gap: 6,
                            paddingBottom: 10,
                            borderBottomWidth: 1,
                            borderBottomColor: palette.border,
                          }}
                        >
                          <Text style={{ color: palette.accent, fontSize: 12, fontWeight: '600' }}>
                            {c.edition_label} · {c.author}
                          </Text>
                          <Text
                            style={{
                              color: palette.text,
                              fontSize: isAr ? 18 : 14,
                              lineHeight: isAr ? 34 : 22,
                              textAlign: isAr ? 'right' : 'left',
                              fontFamily: isAr ? ARABIC_FONT : undefined,
                              letterSpacing: 0,
                            }}
                          >
                            {c.text}
                          </Text>
                        </View>
                      );
                    })
                  )}
                </View>
              ) : null}

              {studyTab === 'context' ? (
                <View style={{ gap: 6 }}>
                  {selectedAyah.shan_e_nuzul.disposition === 'verified_present' ? (
                    <>
                      <Text style={{ color: palette.accent, fontSize: 12 }}>
                        Verified Shan-e-Nuzul · {selectedAyah.shan_e_nuzul.source_label}
                      </Text>
                      <Text style={{ color: palette.text, fontSize: 14, lineHeight: 22 }}>
                        {selectedAyah.shan_e_nuzul.text}
                      </Text>
                    </>
                  ) : (
                    <Text style={{ color: palette.muted, fontSize: 14, lineHeight: 21 }}>
                      Standalone Shan-e-Nuzul cards require dedicated scholarly verification (e.g. Asbab al-Nuzul / Khazain-ul-Irfan) and are never fabricated. Check the Tafseer tab above for classical Sunni commentary (Imam al-Qurtubi, Imam al-Nasafi, and Tafsir al-Jalalayn) on {selectedAyah.key}.
                    </Text>
                  )}
                </View>
              ) : null}

              {studyTab === 'note' ? (
                <View style={{ gap: 10 }}>
                  <TextInput
                    accessibilityLabel={`Personal study note for ${selectedAyah.key}`}
                    value={noteDraft}
                    onChangeText={setNoteDraft}
                    multiline
                    placeholder="Write a personal reflection (kept private and separate from content versions)..."
                    placeholderTextColor={palette.muted}
                    style={{
                      minHeight: 72,
                      padding: 10,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: palette.border,
                      backgroundColor: palette.surface,
                      color: palette.text,
                      fontSize: 14,
                    }}
                  />
                  <Pressable
                    accessibilityRole="button"
                    onPress={() => void handleSaveNote()}
                    style={{
                      minHeight: 44,
                      alignSelf: 'flex-start',
                      paddingHorizontal: 16,
                      justifyContent: 'center',
                      borderRadius: 6,
                      backgroundColor: palette.selection,
                      borderWidth: 1,
                      borderColor: palette.accent,
                    }}
                  >
                    <Text style={{ color: palette.text, fontSize: 14, fontWeight: '600' }}>Save Note</Text>
                  </Pressable>
                </View>
              ) : null}
            </ScrollView>
          </View>
        </View>
      ) : null}

      {/* Settings, Reciter & Waqf Legend overlay */}
      {overlay === 'settings' ? (
        <View style={{ borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.elevated, padding: 16, maxHeight: '60%' }}>
          <ScrollView style={{ maxWidth: READER_LAYOUT.maxColumnWidth, width: '100%', alignSelf: 'center' }}>
            <View style={{ gap: 12 }}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <Text style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>Reader Settings, Reciter &amp; Waqf</Text>
                <Pressable accessibilityRole="button" onPress={() => setOverlay('none')} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
                  <Text style={{ color: palette.accent, fontSize: 14 }}>Done</Text>
                </Pressable>
              </View>

              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void updatePref({ theme: prefs.theme === 'dark' ? 'paper' : 'dark' })}
                  style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>
                    Theme: {prefs.theme === 'dark' ? 'Dark' : 'Paper (Sepia)'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void updatePref({ script: prefs.script === 'uthmani' ? 'indopak' : 'uthmani' })}
                  style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>
                    Script: {prefs.script === 'uthmani' ? 'Uthmani' : 'IndoPak'}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void updatePref({ arabic_font_size: clampArabicSize(prefs.arabic_font_size - 4) })}
                  style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>Arabic − ({prefs.arabic_font_size}px)</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void updatePref({ arabic_font_size: clampArabicSize(prefs.arabic_font_size + 4) })}
                  style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>Arabic +</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void updatePref({ urdu_font_size: clampUrduSize(prefs.urdu_font_size - 2) })}
                  style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>Urdu − ({prefs.urdu_font_size}px)</Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void updatePref({ urdu_font_size: clampUrduSize(prefs.urdu_font_size + 2) })}
                  style={{ minHeight: 44, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
                >
                  <Text style={{ color: palette.text, fontSize: 13 }}>Urdu +</Text>
                </Pressable>
              </View>

              <View style={{ gap: 6 }}>
                <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '600' }}>Reciter (EveryAyah Per-Ayah Audio)</Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {EVERYAYAH_RECITERS.map((r) => (
                    <Pressable
                      key={r.id}
                      accessibilityRole="button"
                      onPress={() => setReciterId(r.id)}
                      style={{
                        minHeight: 44,
                        paddingHorizontal: 12,
                        justifyContent: 'center',
                        borderRadius: 6,
                        borderWidth: 1,
                        borderColor: reciterId === r.id ? palette.accent : palette.border,
                        backgroundColor: reciterId === r.id ? palette.selection : palette.surface,
                      }}
                    >
                      <Text style={{ color: palette.text, fontSize: 12 }}>{r.label}</Text>
                    </Pressable>
                  ))}
                </View>
              </View>

              <View style={{ gap: 4 }}>
                <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '600' }}>Waqf Stop Marks</Text>
                {WAQF_LEGEND.map((w) => (
                  <Text key={w.symbol} style={{ color: palette.text, fontSize: 13 }}>
                    {w.symbol} — {w.name}: {w.guidance}
                  </Text>
                ))}
              </View>
            </View>
          </ScrollView>
        </View>
      ) : null}

      {/* Saved Notes & Bookmarks overlay */}
      {overlay === 'saved' ? (
        <View style={{ borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.elevated, padding: 16, maxHeight: '55%' }}>
          <ScrollView style={{ maxWidth: READER_LAYOUT.maxColumnWidth, width: '100%', alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>
                Saved Study ({notes.length} notes · {bookmarks.length} bookmarks)
              </Text>
              <Pressable accessibilityRole="button" onPress={() => setOverlay('none')} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
                <Text style={{ color: palette.accent, fontSize: 14 }}>Close</Text>
              </Pressable>
            </View>
            {notes.length === 0 && bookmarks.length === 0 ? (
              <Text style={{ color: palette.muted, fontSize: 14 }}>No personal notes or bookmarks saved yet.</Text>
            ) : (
              <View style={{ gap: 10 }}>
                {bookmarks.map((b) => (
                  <Pressable
                    key={b.id}
                    accessibilityRole="button"
                    onPress={() => {
                      const [s, a] = b.ayah_key.split(':').map((x) => Number.parseInt(x, 10));
                      if (s >= 1 && s <= 114) {
                        setActiveSurah(s);
                        setSelectedAyahKey(`${s}:${a || 1}`);
                        setOverlay('none');
                        bridge.openReference({ type: 'ayah', surahId: s, ayahNumber: a || 1 });
                      }
                    }}
                    style={{ padding: 10, borderRadius: 6, borderWidth: 1, borderColor: palette.accent, backgroundColor: palette.surface }}
                  >
                    <Text style={{ color: palette.accent, fontSize: 13, fontWeight: '600' }}>
                      Bookmark · Ayah {b.ayah_key} →
                    </Text>
                  </Pressable>
                ))}
                {notes.map((n) => (
                  <View key={n.id} style={{ padding: 10, borderRadius: 6, borderWidth: 1, borderColor: palette.border, backgroundColor: palette.surface }}>
                    <Text style={{ color: palette.accent, fontSize: 12 }}>{n.ayah_key} · v{n.version}</Text>
                    <Text style={{ color: palette.text, fontSize: 14, marginTop: 4 }}>{n.body}</Text>
                  </View>
                ))}
              </View>
            )}
          </ScrollView>
        </View>
      ) : null}

      {/* Offline Pack & Edition Manager overlay */}
      {overlay === 'offline' ? (
        <View style={{ borderTopWidth: 1, borderTopColor: palette.border, backgroundColor: palette.elevated, padding: 16, maxHeight: '60%' }}>
          <ScrollView style={{ maxWidth: READER_LAYOUT.maxColumnWidth, width: '100%', alignSelf: 'center' }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <Text style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>
                Offline Packs &amp; Sources
              </Text>
              <Pressable accessibilityRole="button" onPress={() => setOverlay('none')} style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
                <Text style={{ color: palette.accent, fontSize: 14 }}>Close</Text>
              </Pressable>
            </View>

            {/* Real Offline Download Actions */}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
              <Pressable
                accessibilityRole="button"
                disabled={Boolean(offlineBusyLabel)}
                onPress={() => void handleDownloadCurrentSurahOffline()}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 14,
                  justifyContent: 'center',
                  borderRadius: 6,
                  backgroundColor: palette.selection,
                  borderWidth: 1,
                  borderColor: palette.accent,
                  opacity: offlineBusyLabel ? 0.6 : 1,
                }}
              >
                <Text style={{ color: palette.text, fontSize: 13, fontWeight: '600' }}>
                  Save Surah {activeSurah} Offline (with Tafsir &amp; WBW)
                </Text>
              </Pressable>

              <Pressable
                accessibilityRole="button"
                disabled={Boolean(offlineBusyLabel)}
                onPress={() => void handleDownloadJuz30Offline()}
                style={{
                  minHeight: 44,
                  paddingHorizontal: 14,
                  justifyContent: 'center',
                  borderRadius: 6,
                  backgroundColor: palette.surface,
                  borderWidth: 1,
                  borderColor: palette.border,
                  opacity: offlineBusyLabel ? 0.6 : 1,
                }}
              >
                <Text style={{ color: palette.text, fontSize: 13 }}>
                  Download Juz 30 (37 Surahs)
                </Text>
              </Pressable>
            </View>

            {offlineBusyLabel ? (
              <Text style={{ color: palette.accent, fontSize: 13, marginBottom: 10 }}>{offlineBusyLabel}</Text>
            ) : null}

            <Pressable
              accessibilityRole="button"
              onPress={() => void updatePref({ wifi_only_downloads: !prefs.wifi_only_downloads })}
              style={{ minHeight: 40, justifyContent: 'center', marginBottom: 10 }}
            >
              <Text style={{ color: palette.muted, fontSize: 13 }}>
                Wi-Fi only downloads: {prefs.wifi_only_downloads ? 'On' : 'Off'}
              </Text>
            </Pressable>

            {installedPacks.length === 0 ? (
              <Text style={{ color: palette.muted, fontSize: 13 }}>
                No individual Surah packs pinned to IndexedDB yet. Tap above to save Surah {activeSurah} or all 37 Surahs of Juz 30 with SHA-256 verification.
              </Text>
            ) : (
              <View style={{ gap: 8 }}>
                {installedPacks.map((p) => (
                  <View
                    key={p.pack_id}
                    style={{
                      padding: 10,
                      borderRadius: 6,
                      borderWidth: 1,
                      borderColor: p.quarantined ? palette.dangerBorder : palette.border,
                      backgroundColor: palette.surface,
                      flexDirection: 'row',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                    }}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: palette.text, fontSize: 13, fontWeight: '600' }}>
                        {p.pack_id} (rel #{p.release_sequence})
                      </Text>
                      <Text style={{ color: palette.muted, fontSize: 12 }}>
                        {(p.installed_bytes / 1024).toFixed(1)} KB installed · SHA-256 verified
                        {p.quarantined ? ' · QUARANTINED' : ''}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      onPress={() =>
                        void store.removeInstalledLayer(p.pack_id).then(() => setInstalledPacks(store.getInstalledPacks()))
                      }
                      style={{ minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' }}
                    >
                      <Text style={{ color: palette.dangerText, fontSize: 13 }}>Remove</Text>
                    </Pressable>
                  </View>
                ))}
              </View>
            )}

            {activePack?.available_editions?.length ? (
              <View style={{ marginTop: 14, gap: 6 }}>
                <Text style={{ color: palette.muted, fontSize: 12, fontWeight: '600' }}>Verified Source Attribution &amp; Availability</Text>
                {activePack.available_editions.map((ed) => (
                  <Text key={ed.edition_id} style={{ color: palette.text, fontSize: 12, lineHeight: 18 }}>
                    • {ed.label}: {ed.available ? 'Active' : `Unavailable (${ed.unavailable_reason || 'Pending rights'})`}
                  </Text>
                ))}
              </View>
            ) : null}
          </ScrollView>
        </View>
      ) : null}

      {/* Mistake Report modal */}
      {overlay === 'report' && selectedAyah ? (
        <View style={{ borderTopWidth: 1, borderTopColor: palette.accent, backgroundColor: palette.elevated, padding: 16 }}>
          <View style={{ maxWidth: READER_LAYOUT.maxColumnWidth, width: '100%', alignSelf: 'center', gap: 10 }}>
            <Text style={{ color: palette.text, fontSize: 16, fontWeight: '600' }}>
              Report Correction · {selectedAyah.key} (rev {selectedAyah.revision_id})
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {(['script', 'translation', 'tafsir', 'timing', 'attribution', 'other'] as const).map((cat) => (
                <Pressable
                  key={cat}
                  accessibilityRole="button"
                  onPress={() => setReportCategory(cat)}
                  style={{
                    minHeight: 44,
                    paddingHorizontal: 10,
                    justifyContent: 'center',
                    borderRadius: 6,
                    backgroundColor: reportCategory === cat ? palette.selection : palette.surface,
                    borderWidth: 1,
                    borderColor: reportCategory === cat ? palette.accent : palette.border,
                  }}
                >
                  <Text style={{ color: palette.text, fontSize: 12 }}>{cat}</Text>
                </Pressable>
              ))}
            </View>
            <TextInput
              accessibilityLabel="Correction details"
              value={reportDetails}
              onChangeText={setReportDetails}
              placeholder="Describe the exact text, mark, or attribution issue..."
              placeholderTextColor={palette.muted}
              style={{
                minHeight: 56,
                padding: 10,
                borderRadius: 6,
                borderWidth: 1,
                borderColor: palette.border,
                backgroundColor: palette.surface,
                color: palette.text,
              }}
            />
            <View style={{ flexDirection: 'row', gap: 10 }}>
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleSubmitReport()}
                style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 6, backgroundColor: palette.selection, borderWidth: 1, borderColor: palette.accent }}
              >
                <Text style={{ color: palette.text, fontSize: 13, fontWeight: '600' }}>Submit Report</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => setOverlay('none')}
                style={{ minHeight: 44, paddingHorizontal: 14, justifyContent: 'center', borderRadius: 6, borderWidth: 1, borderColor: palette.border }}
              >
                <Text style={{ color: palette.muted, fontSize: 13 }}>Cancel</Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
};

export default TadabburReader;
