import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Linking from 'expo-linking';
import {
  Book,
  CustomPlaylist,
  DownloadQuality,
  LiveStream,
  OfflineBookRecord,
  OfflineTrackRecord,
  PlaybackMode,
  PlaybackState,
  Track,
} from '../types/catalog';
import {
  CatalogSnapshot,
  deduplicateBooksList,
  loadCatalogSWR,
  sanitizeBook,
  sanitizeTrack,
} from '../services/catalogService';
import { mediaEngine } from '../services/mediaEngine';
import {
  downloadTrack,
  getDownloadedTracks,
  removeDownload,
  subscribeNetworkStatus,
} from '../services/offlineStorage';
import {
  downloadBookOffline,
  getDownloadedBooks,
  removeOfflineBook,
} from '../services/bookStorage';
import {
  exportLibraryBackup,
  getCustomPlaylists,
  getLikedTrackIds,
  getPlaybackHistory,
  getPlaybackResumeState,
  importLibraryBackup,
  saveCustomPlaylists,
  saveLikedTrackIds,
} from '../services/localUserData';
import { decodeSharedPlaylist } from '../services/playlistShare';
import { ensureCacheVersionFresh } from '../utils/cacheVersionGuard';

interface SharedPlaylistView {
  name: string;
  trackIds: string[];
}

export interface OnboardingState {
  completed: boolean;
  scholarIds: string[];
  languages: string[];
  updatedAt?: number;
}

export interface PersonalizedFeedData {
  scholarIds: string[];
  languages: string[];
  pickedForYouTracks: Track[];
  pickedForYouBooks: Book[];
}

const ONBOARDING_STORAGE_KEY = 'lawaih_onboarding_v1';

function readInitialOnboarding(): OnboardingState {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(ONBOARDING_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          completed: Boolean(parsed?.completed),
          scholarIds: Array.isArray(parsed?.scholarIds) ? parsed.scholarIds : [],
          languages: Array.isArray(parsed?.languages) ? parsed.languages : [],
          updatedAt: parsed?.updatedAt,
        };
      }
    } catch {
      // ignore storage errors
    }
  }
  return { completed: false, scholarIds: [], languages: [] };
}

interface LawaihContextValue {
  catalog: CatalogSnapshot | null;
  isCatalogLoading: boolean;
  isOnline: boolean;
  selectedCategorySlug: string;
  setSelectedCategorySlug: (slug: string) => void;
  refreshCatalog: () => Promise<void>;

  playback: PlaybackState;
  playTrack: (track: Track, queue?: Track[], startPositionMillis?: number) => Promise<void>;
  playLiveStream: (stream: LiveStream) => Promise<void>;
  togglePlayPause: () => Promise<void>;
  seekTo: (ms: number) => Promise<void>;
  playNext: () => Promise<void>;
  playPrevious: () => Promise<void>;
  switchPlaybackMode: (mode: PlaybackMode) => Promise<void>;
  setPlaybackRate: (rate: number) => Promise<void>;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setSleepTimer: (opt: number | 'end_of_track' | null) => void;
  setLoopPointA: () => void;
  setLoopPointB: () => void;
  clearABLoop: () => void;
  toggleShuffle: () => void;
  cycleRepeatMode: () => void;
  addToQueue: (track: Track) => void;
  removeFromQueue: (index: number) => void;
  clearUpcomingQueue: () => void;
  playFromQueueIndex: (index: number) => Promise<void>;

  downloads: OfflineTrackRecord[];
  downloadProgress: Record<string, number>;
  startDownload: (track: Track, quality: DownloadQuality) => Promise<void>;
  deleteDownload: (trackId: string) => Promise<void>;

  offlineBooks: OfflineBookRecord[];
  bookDownloadProgress: Record<string, number>;
  startBookDownload: (book: Book) => Promise<void>;
  deleteBookDownload: (bookId: string) => Promise<void>;

  likedTrackIds: string[];
  recentTrackIds: string[];
  toggleLike: (trackId: string) => Promise<void>;

  followedScholarIds: string[];
  toggleFollowScholar: (scholarId: string) => void;

  playlists: CustomPlaylist[];
  createPlaylist: (name: string, initialTrackId?: string, initialTrackIds?: string[]) => Promise<CustomPlaylist>;
  renamePlaylist: (playlistId: string, newName: string) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;

  sharedPlaylist: SharedPlaylistView | null;
  dismissSharedPlaylist: () => void;

  exportBackupJson: () => Promise<string>;
  importBackupJson: (jsonString: string) => Promise<void>;

  downloadSheetTrack: Track | null;
  openDownloadSheet: (track: Track) => void;
  closeDownloadSheet: () => void;

  reportModalTrack: Track | null;
  reportModalOpen: boolean;
  openReportModal: (track?: Track | null) => void;
  closeReportModal: () => void;

  settingsOpen: boolean;
  openSettings: () => void;
  closeSettings: () => void;

  onboarding: OnboardingState;
  onboardingOpen: boolean;
  openOnboarding: () => void;
  completeOnboarding: (picks: { scholarIds: string[]; languages: string[] }) => Promise<void>;
  skipOnboarding: () => void;
  personalizedFeed: PersonalizedFeedData | null;

  toastMessage: string | null;
  showToast: (msg: string) => void;
}

const LawaihContext = createContext<LawaihContextValue | null>(null);

export const LawaihProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [catalog, setCatalog] = useState<CatalogSnapshot | null>(null);
  const [isCatalogLoading, setIsCatalogLoading] = useState(true);
  const [isOnline, setIsOnline] = useState(true);
  const [selectedCategorySlug, setSelectedCategorySlug] = useState('all');

  const [playback, setPlayback] = useState<PlaybackState>(mediaEngine.getState());
  const [downloads, setDownloads] = useState<OfflineTrackRecord[]>([]);
  const [downloadProgress, setDownloadProgress] = useState<Record<string, number>>({});

  const [offlineBooks, setOfflineBooks] = useState<OfflineBookRecord[]>([]);
  const [bookDownloadProgress, setBookDownloadProgress] = useState<Record<string, number>>({});

  const [likedTrackIds, setLikedTrackIds] = useState<string[]>([]);
  const [recentTrackIds, setRecentTrackIds] = useState<string[]>([]);
  const [followedScholarIds, setFollowedScholarIds] = useState<string[]>(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('lawaih_followed_scholars');
        if (raw) return JSON.parse(raw);
      } catch {
        // ignore
      }
    }
    return [];
  });
  const [playlists, setPlaylists] = useState<CustomPlaylist[]>([]);
  const [sharedPlaylist, setSharedPlaylist] = useState<SharedPlaylistView | null>(null);
  const [downloadSheetTrack, setDownloadSheetTrack] = useState<Track | null>(null);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportModalTrack, setReportModalTrack] = useState<Track | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [onboarding, setOnboarding] = useState<OnboardingState>(() => readInitialOnboarding());
  // Auto-open onboarding cleanly on first visit (web & native) until completed or skipped.
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => !readInitialOnboarding().completed);
  const [personalizedFeed, setPersonalizedFeed] = useState<PersonalizedFeedData | null>(null);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<any>(null);
  const restoredResumeRef = useRef(false);
  const lastPlaybackErrorRef = useRef<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMessage(null);
    }, 3000);
  }, []);

  useEffect(() => {
    const err = playback.error || null;
    if (err && err !== lastPlaybackErrorRef.current) {
      lastPlaybackErrorRef.current = err;
      showToast(err);
    } else if (!err) {
      lastPlaybackErrorRef.current = null;
    }
  }, [playback.error, showToast]);

  // One-time post-install onboarding check & followed-scholars hydration on native mobile ONLY
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let active = true;
    (async () => {
      try {
        const [rawOnboarding, rawFollowed] = await Promise.all([
          AsyncStorage.getItem(ONBOARDING_STORAGE_KEY),
          AsyncStorage.getItem('lawaih_followed_scholars'),
        ]);
        if (!active) return;
        if (rawFollowed) {
          const parsedFollowed = JSON.parse(rawFollowed);
          if (Array.isArray(parsedFollowed)) setFollowedScholarIds(parsedFollowed);
        }
        if (rawOnboarding) {
          const parsed = JSON.parse(rawOnboarding);
          if (parsed && typeof parsed === 'object') {
            setOnboarding({
              completed: Boolean(parsed.completed),
              scholarIds: Array.isArray(parsed.scholarIds) ? parsed.scholarIds : [],
              languages: Array.isArray(parsed.languages) ? parsed.languages : [],
              updatedAt: Number(parsed.updatedAt) || 0,
            });
            if (!parsed.completed) setOnboardingOpen(true);
            return;
          }
        }
        setOnboardingOpen(true);
      } catch {
        if (active) setOnboardingOpen(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const toggleFollowScholar = useCallback(
    (scholarId: string) => {
      setFollowedScholarIds((prev) => {
        const exists = prev.includes(scholarId);
        const next = exists
          ? prev.filter((id) => id !== scholarId)
          : [scholarId, ...prev];
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          try {
            window.localStorage.setItem('lawaih_followed_scholars', JSON.stringify(next));
          } catch {
            // ignore
          }
        } else {
          AsyncStorage.setItem('lawaih_followed_scholars', JSON.stringify(next)).catch(() => {});
        }
        showToast(exists ? 'Removed from Your Library' : 'Following scholar');
        return next;
      });
    },
    [showToast]
  );

  const fetchPersonalizedFeed = useCallback(
    async (scholarIds: string[], languages: string[]): Promise<PersonalizedFeedData | null> => {
      if (scholarIds.length === 0 && languages.length === 0) return null;
      try {
        const params = new URLSearchParams();
        if (scholarIds.length > 0) params.set('scholarIds', scholarIds.join(','));
        if (languages.length > 0) params.set('languages', languages.join(','));
        const apiBase = Platform.OS === 'web' ? '' : 'https://lawaih.zainaxes.com';
        const res = await fetch(`${apiBase}/api/feed/personalized?${params.toString()}`);
        if (!res.ok) return null;
        const data = await res.json();
        const recitersById = new Map((catalog?.reciters || []).map((r) => [r.id, r]));
        const categoriesById = new Map((catalog?.categories || []).map((c) => [c.id, c]));
        const authorsById = new Map((catalog?.authors || []).map((a) => [a.id, a]));
        const sanitizedTracks = Array.isArray(data.pickedForYouTracks)
          ? data.pickedForYouTracks.map((t: any) => sanitizeTrack(t, recitersById, categoriesById))
          : [];
        const sanitizedBooks = Array.isArray(data.pickedForYouBooks)
          ? deduplicateBooksList(data.pickedForYouBooks.map((b: any) => sanitizeBook(b, authorsById)))
          : [];
        const normalized: PersonalizedFeedData = {
          scholarIds: Array.isArray(data.scholarIds) ? data.scholarIds : scholarIds,
          languages: Array.isArray(data.languages) ? data.languages : languages,
          pickedForYouTracks: sanitizedTracks,
          pickedForYouBooks: sanitizedBooks,
        };
        setPersonalizedFeed(normalized);
        return normalized;
      } catch {
        return null;
      }
    },
    [catalog]
  );

  useEffect(() => {
    if (onboarding.completed && (onboarding.scholarIds.length > 0 || onboarding.languages.length > 0)) {
      fetchPersonalizedFeed(onboarding.scholarIds, onboarding.languages);
    }
  }, [onboarding.completed, onboarding.scholarIds, onboarding.languages, fetchPersonalizedFeed]);

  const completeOnboarding = useCallback(
    async (picks: { scholarIds: string[]; languages: string[] }) => {
      const uniqueScholars = Array.from(new Set(picks.scholarIds.filter(Boolean)));
      const uniqueLangs = Array.from(new Set(picks.languages.filter(Boolean)));
      const nextState: OnboardingState = {
        completed: true,
        scholarIds: uniqueScholars,
        languages: uniqueLangs,
        updatedAt: Date.now(),
      };
      setOnboarding(nextState);

      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(nextState));
        } catch {
          // ignore
        }
      } else {
        AsyncStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(nextState)).catch(() => {});
      }

      // Auto-follow every selected scholar into Your Library immediately
      if (uniqueScholars.length > 0) {
        setFollowedScholarIds((prev) => {
          const merged = Array.from(new Set([...uniqueScholars, ...prev]));
          if (Platform.OS === 'web' && typeof window !== 'undefined') {
            try {
              window.localStorage.setItem('lawaih_followed_scholars', JSON.stringify(merged));
            } catch {
              // ignore
            }
          } else {
            AsyncStorage.setItem('lawaih_followed_scholars', JSON.stringify(merged)).catch(() => {});
          }
          return merged;
        });
      }

      // Prefetch personalized feed before closing into Home
      await Promise.race([
        fetchPersonalizedFeed(uniqueScholars, uniqueLangs),
        new Promise((resolve) => setTimeout(resolve, 900)),
      ]);

      setOnboardingOpen(false);
    },
    [fetchPersonalizedFeed]
  );

  const skipOnboarding = useCallback(() => {
    const nextState: OnboardingState = {
      completed: true,
      scholarIds: onboarding.scholarIds,
      languages: onboarding.languages,
      updatedAt: Date.now(),
    };
    setOnboarding(nextState);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(nextState));
      } catch {
        // ignore
      }
    } else {
      AsyncStorage.setItem(ONBOARDING_STORAGE_KEY, JSON.stringify(nextState)).catch(() => {});
    }
    setOnboardingOpen(false);
  }, [onboarding.scholarIds, onboarding.languages]);

  const refreshCatalog = useCallback(async () => {
    setIsCatalogLoading(true);
    try {
      await ensureCacheVersionFresh();
      await loadCatalogSWR((snapshot) => {
        setCatalog(snapshot);
        setIsCatalogLoading(false);
      });
    } catch {
      setIsCatalogLoading(false);
    }
  }, []);

  const refreshDownloads = useCallback(async () => {
    const [tracks, books] = await Promise.all([
      getDownloadedTracks(),
      getDownloadedBooks(),
    ]);
    setDownloads(tracks);
    setOfflineBooks(books);
  }, []);

  const loadLocalUserState = useCallback(async () => {
    const [likes, pls, hist] = await Promise.all([
      getLikedTrackIds(),
      getCustomPlaylists(),
      getPlaybackHistory(),
    ]);
    setLikedTrackIds(likes);
    setPlaylists(pls);
    setRecentTrackIds(hist);
  }, []);

  useEffect(() => {
    refreshCatalog();
    refreshDownloads();
    loadLocalUserState();

    const unsubMedia = mediaEngine.subscribe(setPlayback);
    const unsubNet = subscribeNetworkStatus(setIsOnline);

    // Handle shared playlist deep links
    const handleIncomingUrl = (url?: string | null) => {
      if (!url) return;
      const decoded = decodeSharedPlaylist(url);
      if (decoded && decoded.trackIds.length > 0) {
        setSharedPlaylist(decoded);
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      handleIncomingUrl(window.location.href);
    } else {
      Linking.getInitialURL().then(handleIncomingUrl).catch(() => {});
    }
    const linkSub = Linking.addEventListener('url', (evt) =>
      handleIncomingUrl(evt.url)
    );

    return () => {
      unsubMedia();
      unsubNet();
      linkSub.remove();
    };
  }, [refreshCatalog, refreshDownloads, loadLocalUserState]);

  useEffect(() => {
    if (restoredResumeRef.current || !catalog || mediaEngine.getState().currentTrack) {
      return;
    }
    restoredResumeRef.current = true;
    getPlaybackResumeState().then((resume) => {
      if (!resume.trackId) return;
      const track = catalog.tracks.find((t) => t.id === resume.trackId);
      if (!track) return;
      const qTracks = resume.queueTrackIds
        .map((id) => catalog.tracks.find((t) => t.id === id))
        .filter((t): t is Track => Boolean(t));
      mediaEngine.playTrack(
        track,
        qTracks.length > 0 ? qTracks : [track],
        resume.positionMillis || 0,
        'audio',
        false
      );
    });
  }, [catalog]);

  const startDownload = useCallback(
    async (track: Track, quality: DownloadQuality) => {
      setDownloadProgress((prev) => ({ ...prev, [track.id]: 0.01 }));
      try {
        await downloadTrack(track, quality, (pct) => {
          setDownloadProgress((prev) => ({ ...prev, [track.id]: pct }));
        });
        await refreshDownloads();
      } finally {
        setDownloadProgress((prev) => {
          const next = { ...prev };
          delete next[track.id];
          return next;
        });
      }
    },
    [refreshDownloads]
  );

  const deleteDownload = useCallback(
    async (trackId: string) => {
      await removeDownload(trackId);
      await refreshDownloads();
    },
    [refreshDownloads]
  );

  const startBookDownload = useCallback(
    async (book: Book) => {
      setBookDownloadProgress((prev) => ({ ...prev, [book.id]: 0.01 }));
      try {
        await downloadBookOffline(book, (pct) => {
          setBookDownloadProgress((prev) => ({ ...prev, [book.id]: pct }));
        });
        await refreshDownloads();
      } finally {
        setBookDownloadProgress((prev) => {
          const next = { ...prev };
          delete next[book.id];
          return next;
        });
      }
    },
    [refreshDownloads]
  );

  const deleteBookDownload = useCallback(
    async (bookId: string) => {
      await removeOfflineBook(bookId);
      await refreshDownloads();
    },
    [refreshDownloads]
  );

  const toggleLike = useCallback(
    async (trackId: string) => {
      setLikedTrackIds((prev) => {
        const exists = prev.includes(trackId);
        const next = exists ? prev.filter((id) => id !== trackId) : [trackId, ...prev];
        saveLikedTrackIds(next).catch(() => {});
        showToast(exists ? 'Removed from Liked Reflections' : 'Added to Liked Reflections');
        return next;
      });
    },
    [showToast]
  );

  const createPlaylist = useCallback(
    async (name: string, initialTrackId?: string, initialTrackIds?: string[]) => {
      const ids = initialTrackIds
        ? Array.from(new Set(initialTrackIds))
        : initialTrackId
        ? [initialTrackId]
        : [];
      const pl: CustomPlaylist = {
        id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: name.trim() || 'My Lawaih Playlist',
        trackIds: ids,
        createdAt: Date.now(),
      };
      setPlaylists((prev) => {
        const next = [pl, ...prev];
        saveCustomPlaylists(next).catch(() => {});
        return next;
      });
      showToast(`Created "${pl.name}"`);
      return pl;
    },
    [showToast]
  );

  const renamePlaylist = useCallback(
    async (playlistId: string, newName: string) => {
      const trimmed = newName.trim();
      if (!trimmed) return;
      setPlaylists((prev) => {
        const next = prev.map((p) =>
          p.id === playlistId ? { ...p, name: trimmed } : p
        );
        saveCustomPlaylists(next).catch(() => {});
        return next;
      });
      showToast(`Renamed playlist to "${trimmed}"`);
    },
    [showToast]
  );

  const addTrackToPlaylist = useCallback(
    async (playlistId: string, trackId: string) => {
      setPlaylists((prev) => {
        const target = prev.find((p) => p.id === playlistId);
        const next = prev.map((p) => {
          if (p.id !== playlistId || p.trackIds.includes(trackId)) return p;
          return { ...p, trackIds: [...p.trackIds, trackId] };
        });
        saveCustomPlaylists(next).catch(() => {});
        if (target) showToast(`Added to "${target.name}"`);
        return next;
      });
    },
    [showToast]
  );

  const removeTrackFromPlaylist = useCallback(
    async (playlistId: string, trackId: string) => {
      setPlaylists((prev) => {
        const next = prev.map((p) =>
          p.id === playlistId
            ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId) }
            : p
        );
        saveCustomPlaylists(next).catch(() => {});
        return next;
      });
      showToast('Removed from playlist');
    },
    [showToast]
  );

  const deletePlaylist = useCallback(
    async (playlistId: string) => {
      setPlaylists((prev) => {
        const next = prev.filter((p) => p.id !== playlistId);
        saveCustomPlaylists(next).catch(() => {});
        return next;
      });
      showToast('Deleted playlist');
    },
    [showToast]
  );

  const exportBackupJson = useCallback(async () => {
    const payload = await exportLibraryBackup();
    return JSON.stringify(payload, null, 2);
  }, []);

  const importBackupJson = useCallback(async (jsonString: string) => {
    const imported = await importLibraryBackup(jsonString);
    setLikedTrackIds(imported.likedTrackIds);
    setPlaylists(imported.playlists);
  }, []);

  return (
    <LawaihContext.Provider
      value={{
        catalog,
        isCatalogLoading,
        isOnline,
        selectedCategorySlug,
        setSelectedCategorySlug,
        refreshCatalog,

        playback,
        playTrack: async (t, q, startPositionMillis = 0) => {
          setRecentTrackIds((prev) => [t.id, ...prev.filter((id) => id !== t.id)].slice(0, 40));
          await mediaEngine.playTrack(t, q, startPositionMillis);
        },
        playLiveStream: (s) => mediaEngine.playLiveStream(s),
        togglePlayPause: () => mediaEngine.togglePlayPause(),
        seekTo: (ms) => mediaEngine.seekTo(ms),
        playNext: () => mediaEngine.playNext(),
        playPrevious: () => mediaEngine.playPrevious(),
        switchPlaybackMode: (m) => mediaEngine.switchMode(m),
        setPlaybackRate: (r) => mediaEngine.setPlaybackRate(r),
        setVolume: (v) => mediaEngine.setVolume(v),
        toggleMute: () => mediaEngine.toggleMute(),
        setSleepTimer: (opt) => mediaEngine.setSleepTimer(opt),
        setLoopPointA: () => mediaEngine.setLoopPointA(),
        setLoopPointB: () => mediaEngine.setLoopPointB(),
        clearABLoop: () => mediaEngine.clearABLoop(),
        toggleShuffle: () => mediaEngine.toggleShuffle(),
        cycleRepeatMode: () => mediaEngine.cycleRepeatMode(),
        addToQueue: (t) => {
          mediaEngine.addToQueue(t);
          showToast('Added to queue');
        },
        removeFromQueue: (idx) => mediaEngine.removeFromQueue(idx),
        clearUpcomingQueue: () => {
          mediaEngine.clearUpcomingQueue();
          showToast('Queue cleared');
        },
        playFromQueueIndex: (idx) => mediaEngine.playFromQueueIndex(idx),

        downloads,
        downloadProgress,
        startDownload,
        deleteDownload,

        offlineBooks,
        bookDownloadProgress,
        startBookDownload,
        deleteBookDownload,

        likedTrackIds,
        recentTrackIds,
        toggleLike,

        followedScholarIds,
        toggleFollowScholar,

        playlists,
        createPlaylist,
        renamePlaylist,
        addTrackToPlaylist,
        removeTrackFromPlaylist,
        deletePlaylist,

        sharedPlaylist,
        dismissSharedPlaylist: () => setSharedPlaylist(null),

        exportBackupJson,
        importBackupJson,

        downloadSheetTrack,
        openDownloadSheet: setDownloadSheetTrack,
        closeDownloadSheet: () => setDownloadSheetTrack(null),

        reportModalTrack,
        reportModalOpen,
        openReportModal: (track = null) => {
          setReportModalTrack(track || null);
          setReportModalOpen(true);
        },
        closeReportModal: () => {
          setReportModalOpen(false);
          setReportModalTrack(null);
        },

        settingsOpen,
        openSettings: () => setSettingsOpen(true),
        closeSettings: () => setSettingsOpen(false),

        onboarding,
        onboardingOpen,
        openOnboarding: () => setOnboardingOpen(true),
        completeOnboarding,
        skipOnboarding,
        personalizedFeed,

        toastMessage,
        showToast,
      }}
    >
      {children}
    </LawaihContext.Provider>
  );
};

export function useLawaih(): LawaihContextValue {
  const ctx = useContext(LawaihContext);
  if (!ctx) {
    throw new Error('useLawaih must be used within a LawaihProvider');
  }
  return ctx;
}
