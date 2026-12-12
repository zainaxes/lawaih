import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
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
  PlaylistVisibility,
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
import { cleanTrackTitle } from '../services/artworkResolver';
import {
  downloadBookOffline,
  getDownloadedBooks,
  removeOfflineBook,
} from '../services/bookStorage';
import {
  CollectionBucket,
  CollectionEntityType,
  loadLocalCollectionKeys,
  makeCollectionKey,
  toggleCollectionItem,
  toggleProfileFollow,
} from '../services/collectionService';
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
import { telemetryService } from '../services/telemetryService';
import {
  DynamicHomeFeedResponse,
  MoodSlug,
  fetchAutoplayQueue,
  fetchDynamicHomeFeed,
  seedTasteFromOnboarding,
  smartPrecacheDailyMix,
} from '../services/recommendationService';
import {
  addRemotePlaylistItem,
  createRemotePlaylist,
  deleteRemotePlaylist,
  fetchRemotePlaylists,
  fetchTrackMixQueue,
  patchRemotePlaylist,
  removeRemotePlaylistItem,
} from '../services/exploreAndPlaylistService';
import { getApiOrigin } from '../platform/detect';
import { clearCategoryFeedCache } from '../components/CategoryBrowseView';

interface SharedPlaylistView {
  name: string;
  trackIds: string[];
}

export interface OnboardingState {
  completed: boolean;
  scholarIds: string[];
  languages: string[];
  intents?: string[];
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
          intents: Array.isArray(parsed?.intents) ? parsed.intents : [],
          updatedAt: parsed?.updatedAt,
        };
      }
    } catch {
      // ignore storage errors
    }
  }
  return { completed: false, scholarIds: [], languages: [], intents: [] };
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
  playNextInQueue: (track: Track) => void;
  reorderQueue: (fromIndex: number, toIndex: number) => void;
  removeFromQueue: (index: number) => void;
  removeTrackFromQueueById: (trackId: string) => void;
  clearUpcomingQueue: () => void;
  playFromQueueIndex: (index: number) => Promise<void>;
  startTrackMix: (track: Track) => Promise<void>;

  downloads: OfflineTrackRecord[];
  downloadProgress: Record<string, number>;
  startDownload: (track: Track, quality: DownloadQuality) => Promise<void>;
  deleteDownload: (trackId: string) => Promise<void>;

  offlineBooks: OfflineBookRecord[];
  bookDownloadProgress: Record<string, number>;
  startBookDownload: (book: Book) => Promise<void>;
  deleteBookDownload: (bookId: string) => Promise<void>;

  likedTrackIds: string[];
  likedTracks: Track[];
  dislikedTrackIds: string[];
  recentTrackIds: string[];
  toggleLike: (trackId: string) => Promise<void>;
  toggleDislike: (trackId: string) => Promise<void>;

  followedScholarIds: string[];
  toggleFollowScholar: (scholarId: string) => void;

  savedCollectionKeys: Set<string>;
  isCollectionItemSaved: (
    bucket: CollectionBucket,
    entityType: CollectionEntityType,
    entityId: string
  ) => boolean;
  toggleSaveCollectionItem: (
    bucket: CollectionBucket,
    entityType: CollectionEntityType,
    entityId: string,
    metadata?: Record<string, any>
  ) => Promise<boolean>;

  playlists: CustomPlaylist[];
  createPlaylist: (
    name: string,
    initialTrackId?: string,
    initialTrackIds?: string[],
    visibility?: PlaylistVisibility,
    description?: string
  ) => Promise<CustomPlaylist>;
  renamePlaylist: (playlistId: string, newName: string) => Promise<void>;
  updatePlaylistMeta: (
    playlistId: string,
    updates: { name?: string; description?: string; visibility?: PlaylistVisibility }
  ) => Promise<void>;
  addTrackToPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  removeTrackFromPlaylist: (playlistId: string, trackId: string) => Promise<void>;
  deletePlaylist: (playlistId: string) => Promise<void>;

  saveToPlaylistTrack: Track | null;
  openSaveToPlaylist: (track: Track) => void;
  closeSaveToPlaylist: () => void;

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
  completeOnboarding: (picks: {
    scholarIds: string[];
    languages: string[];
    intents?: string[];
  }) => Promise<void>;
  skipOnboarding: () => void;
  personalizedFeed: PersonalizedFeedData | null;

  activeMood: MoodSlug;
  setActiveMood: (mood: MoodSlug) => void;
  homeRecFeed: DynamicHomeFeedResponse | null;
  isHomeRecLoading: boolean;
  feedSeed: string;
  recordSeenHomeTracks: (ids: string[]) => void;
  refreshHomeFeed: () => Promise<void>;
  refreshHomeRecFeed: (overrideMood?: MoodSlug) => Promise<void>;
  injectClipTrackIntoAutoplay: (track: Track, playImmediately?: boolean) => Promise<void>;

  toastMessage: string | null;
  toastAction: { label: string; onPress: () => void } | null;
  dismissToast: () => void;
  showToast: (
    msg: string,
    options?: { actionLabel?: string; onAction?: () => void; durationMs?: number }
  ) => void;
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
  const [dislikedTrackIds, setDislikedTrackIds] = useState<string[]>(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        const raw = window.localStorage.getItem('lawaih_disliked_tracks_v1');
        if (raw) return JSON.parse(raw);
      } catch {
        // ignore
      }
    }
    return [];
  });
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
  const [savedCollectionKeys, setSavedCollectionKeys] = useState<Set<string>>(() =>
    loadLocalCollectionKeys()
  );
  const [saveToPlaylistTrack, setSaveToPlaylistTrack] = useState<Track | null>(null);
  const [sharedPlaylist, setSharedPlaylist] = useState<SharedPlaylistView | null>(null);
  const [downloadSheetTrack, setDownloadSheetTrack] = useState<Track | null>(null);

  const [reportModalOpen, setReportModalOpen] = useState(false);
  const [reportModalTrack, setReportModalTrack] = useState<Track | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [onboarding, setOnboarding] = useState<OnboardingState>(() => readInitialOnboarding());
  // Auto-open onboarding cleanly on first visit (web & native) until completed or skipped.
  const [onboardingOpen, setOnboardingOpen] = useState<boolean>(() => !readInitialOnboarding().completed);
  const [personalizedFeed, setPersonalizedFeed] = useState<PersonalizedFeedData | null>(null);
  const [activeMood, setActiveMoodState] = useState<MoodSlug>('all');
  const [homeRecFeed, setHomeRecFeed] = useState<DynamicHomeFeedResponse | null>(null);
  const [isHomeRecLoading, setIsHomeRecLoading] = useState(false);
  const [feedSeed, setFeedSeed] = useState<string>(
    () => `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  );
  const seenHomeTrackIdsRef = useRef<string[]>([]);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [toastAction, setToastAction] = useState<{ label: string; onPress: () => void } | null>(null);
  const toastTimerRef = useRef<any>(null);
  const restoredResumeRef = useRef(false);
  const lastPlaybackErrorRef = useRef<string | null>(null);
  const precachedOnceRef = useRef(false);
  const latestRecContextRef = useRef({
    catalog: null as CatalogSnapshot | null,
    mood: 'all' as MoodSlug,
    likedTrackIds: [] as string[],
    recentTrackIds: [] as string[],
    followedScholarIds: [] as string[],
  });

  const dismissToast = useCallback(() => {
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    setToastMessage(null);
    setToastAction(null);
  }, []);

  const showToast = useCallback(
    (
      msg: string,
      options?: { actionLabel?: string; onAction?: () => void; durationMs?: number }
    ) => {
      setToastMessage(msg);
      if (options?.actionLabel && options?.onAction) {
        const cb = options.onAction;
        setToastAction({
          label: options.actionLabel,
          onPress: () => {
            cb();
            if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
            setToastMessage(null);
            setToastAction(null);
          },
        });
      } else {
        setToastAction(null);
      }
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => {
        setToastMessage(null);
        setToastAction(null);
      }, options?.durationMs ?? 3000);
    },
    []
  );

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
        telemetryService.trackEvent({
          event_type: exists ? 'unsave' : 'save',
          item_id: scholarId,
          source_surface: 'scholar_follow',
        });
        toggleProfileFollow('creator', scholarId).catch(() => {});
        showToast(exists ? 'Removed from Followed Creators' : 'Following creator');
        return next;
      });
    },
    [showToast]
  );

  const isCollectionItemSaved = useCallback(
    (bucket: CollectionBucket, entityType: CollectionEntityType, entityId: string) => {
      if (bucket === 'liked_track' && entityType === 'track') {
        return likedTrackIds.includes(entityId);
      }
      return savedCollectionKeys.has(makeCollectionKey(bucket, entityType, entityId));
    },
    [likedTrackIds, savedCollectionKeys]
  );

  const toggleSaveCollectionItem = useCallback(
    async (
      bucket: CollectionBucket,
      entityType: CollectionEntityType,
      entityId: string,
      metadata?: Record<string, any>
    ): Promise<boolean> => {
      const key = makeCollectionKey(bucket, entityType, entityId);
      const wasSaved = savedCollectionKeys.has(key);
      setSavedCollectionKeys((prev) => {
        const next = new Set(prev);
        if (wasSaved) next.delete(key);
        else next.add(key);
        return next;
      });
      const res = await toggleCollectionItem(bucket, entityType, entityId, metadata);
      setSavedCollectionKeys((prev) => {
        const next = new Set(prev);
        if (res.saved) next.add(key);
        else next.delete(key);
        return next;
      });
      return res.saved;
    },
    [savedCollectionKeys]
  );

  const recordSeenHomeTracks = useCallback((ids: string[]) => {
    if (!ids || ids.length === 0) return;
    const merged = Array.from(new Set([...ids, ...seenHomeTrackIdsRef.current])).slice(0, 48);
    seenHomeTrackIdsRef.current = merged;
  }, []);

  const fetchPersonalizedFeed = useCallback(
    async (
      scholarIds: string[],
      languages: string[],
      overrideSeed?: string
    ): Promise<PersonalizedFeedData | null> => {
      if (scholarIds.length === 0 && languages.length === 0) return null;
      try {
        const params = new URLSearchParams();
        if (scholarIds.length > 0) params.set('scholarIds', scholarIds.join(','));
        if (languages.length > 0) params.set('languages', languages.join(','));
        params.set('seed', overrideSeed || feedSeed);
        if (seenHomeTrackIdsRef.current.length > 0) {
          params.set('exclude', seenHomeTrackIdsRef.current.slice(0, 40).join(','));
        }
        const apiBase = getApiOrigin();
        const res = await fetch(`${apiBase}/api/feed/personalized?${params.toString()}`, {
          cache: 'no-store',
        });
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
    [catalog, feedSeed]
  );

  useEffect(() => {
    if (onboarding.completed && (onboarding.scholarIds.length > 0 || onboarding.languages.length > 0)) {
      fetchPersonalizedFeed(onboarding.scholarIds, onboarding.languages);
    }
  }, [onboarding.completed, onboarding.scholarIds, onboarding.languages, fetchPersonalizedFeed]);

  const refreshHomeRecFeed = useCallback(
    async (overrideMood?: MoodSlug, overrideSeed?: string) => {
      const effectiveMood = overrideMood ?? activeMood;
      setIsHomeRecLoading(true);
      try {
        const res = await fetchDynamicHomeFeed({
          catalog,
          mood: effectiveMood,
          likedTrackIds,
          recentTrackIds,
          followedScholarIds,
          seed: overrideSeed || feedSeed,
          excludeIds: seenHomeTrackIdsRef.current,
        });
        setHomeRecFeed(res);

        // Smart offline pre-caching of Surah Al-Kahf / top Daily Mix when online
        if (!precachedOnceRef.current && isOnline && res.quickPicks.length > 0) {
          precachedOnceRef.current = true;
          const precacheTargets = res.surahKahfTrack
            ? [res.surahKahfTrack, ...res.quickPicks.slice(0, 2)]
            : res.quickPicks.slice(0, 3);
          smartPrecacheDailyMix(precacheTargets);
        }
      } finally {
        setIsHomeRecLoading(false);
      }
    },
    [activeMood, catalog, likedTrackIds, recentTrackIds, followedScholarIds, isOnline, feedSeed]
  );

  const refreshHomeFeed = useCallback(async () => {
    const nextSeed = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setFeedSeed(nextSeed);
    clearCategoryFeedCache();
    await Promise.all([
      refreshHomeRecFeed(undefined, nextSeed),
      onboarding.scholarIds.length > 0 || onboarding.languages.length > 0
        ? fetchPersonalizedFeed(onboarding.scholarIds, onboarding.languages, nextSeed)
        : Promise.resolve(null),
    ]);
  }, [
    refreshHomeRecFeed,
    fetchPersonalizedFeed,
    onboarding.scholarIds,
    onboarding.languages,
  ]);

  const setActiveMood = useCallback(
    (mood: MoodSlug) => {
      setActiveMoodState(mood);
      telemetryService.setActiveMood(mood);
      telemetryService.trackEvent(
        {
          event_type: 'mood_tap',
          source_surface: 'home_mood_bar',
          metadata: { mood },
        },
        true
      );
      refreshHomeRecFeed(mood);
    },
    [refreshHomeRecFeed]
  );

  const injectClipTrackIntoAutoplay = useCallback(
    async (track: Track, playImmediately = false) => {
      telemetryService.trackEvent(
        {
          event_type: 'clip_replay',
          item_id: track.id,
          source_surface: 'reflection_clips',
        },
        true
      );
      if (playImmediately) {
        setRecentTrackIds((prev) => [track.id, ...prev.filter((id) => id !== track.id)].slice(0, 40));
        const upcoming = await fetchAutoplayQueue({
          seedTrack: track,
          catalog,
          excludeIds: [track.id],
          mood: activeMood,
          likedTrackIds,
          recentTrackIds,
          followedScholarIds,
          limit: 10,
        });
        await mediaEngine.playTrack(track, [track, ...upcoming], 0);
        showToast(`Playing full track: ${track.title}`);
      } else {
        mediaEngine.injectNextInQueue(track);
        showToast(`Up next in Autoplay: ${track.title}`);
      }
      refreshHomeRecFeed();
    },
    [
      catalog,
      activeMood,
      likedTrackIds,
      recentTrackIds,
      followedScholarIds,
      showToast,
      refreshHomeRecFeed,
    ]
  );

  useEffect(() => {
    latestRecContextRef.current = {
      catalog,
      mood: activeMood,
      likedTrackIds,
      recentTrackIds,
      followedScholarIds,
    };
  }, [catalog, activeMood, likedTrackIds, recentTrackIds, followedScholarIds]);

  useEffect(() => {
    mediaEngine.setAutoplayProvider(async (seedTrack, excludeIds, options) => {
      const ctx = latestRecContextRef.current;
      return fetchAutoplayQueue({
        seedTrack,
        catalog: ctx.catalog,
        excludeIds,
        mood: ctx.mood,
        likedTrackIds: ctx.likedTrackIds,
        recentTrackIds: ctx.recentTrackIds,
        followedScholarIds: ctx.followedScholarIds,
        exitRescue: Boolean(options?.exitRescue),
        limit: 10,
      });
    });
    return () => {
      mediaEngine.setAutoplayProvider(null);
    };
  }, []);

  useEffect(() => {
    if (catalog && catalog.tracks.length > 0) {
      refreshHomeRecFeed();
    }
  }, [catalog, refreshHomeRecFeed]);

  const completeOnboarding = useCallback(
    async (picks: { scholarIds: string[]; languages: string[]; intents?: string[] }) => {
      const uniqueScholars = Array.from(new Set(picks.scholarIds.filter(Boolean)));
      const uniqueLangs = Array.from(new Set(picks.languages.filter(Boolean)));
      const uniqueIntents = Array.from(new Set((picks.intents || []).filter(Boolean)));
      const nextState: OnboardingState = {
        completed: true,
        scholarIds: uniqueScholars,
        languages: uniqueLangs,
        intents: uniqueIntents,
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

      // Second-1 Taste Seeder: seed initial taste vector + prefetch personalized & Home feed
      await Promise.race([
        Promise.allSettled([
          seedTasteFromOnboarding({
            scholarIds: uniqueScholars,
            languages: uniqueLangs,
            intents: uniqueIntents,
          }),
          fetchPersonalizedFeed(uniqueScholars, uniqueLangs),
        ]),
        new Promise((resolve) => setTimeout(resolve, 900)),
      ]);

      setOnboardingOpen(false);
      refreshHomeRecFeed();
    },
    [fetchPersonalizedFeed, refreshHomeRecFeed]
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

    // Background hydrate backend-synced playlists and merge without losing local-only playlists
    fetchRemotePlaylists()
      .then((remote) => {
        if (!remote || remote.length === 0) return;
        setPlaylists((prev) => {
          const remoteIds = new Set(remote.map((r) => r.id));
          const localOnly = prev.filter((p) => !remoteIds.has(p.id) && !p.isSynced);
          const merged = [...remote, ...localOnly];
          saveCustomPlaylists(merged).catch(() => {});
          return merged;
        });
      })
      .catch(() => {});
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
    if (
      restoredResumeRef.current ||
      !catalog ||
      mediaEngine.hasHydratedSession() ||
      mediaEngine.getState().currentTrack
    ) {
      return;
    }
    restoredResumeRef.current = true;
    getPlaybackResumeState().then((resume) => {
      if (mediaEngine.getState().currentTrack) return;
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
        if (!exists) {
          setDislikedTrackIds((dPrev) => {
            if (!dPrev.includes(trackId)) return dPrev;
            const dNext = dPrev.filter((id) => id !== trackId);
            if (Platform.OS === 'web' && typeof window !== 'undefined') {
              try {
                window.localStorage.setItem('lawaih_disliked_tracks_v1', JSON.stringify(dNext));
              } catch {}
            }
            return dNext;
          });
        }
        telemetryService.trackEvent({
          event_type: exists ? 'unsave' : 'save',
          item_id: trackId,
          source_surface: 'library_like',
        });
        toggleCollectionItem('liked_track', 'track', trackId).catch(() => {});
        showToast(exists ? 'Removed from Liked' : 'Added to Liked');
        return next;
      });
    },
    [showToast]
  );

  // Hydrated & deduplicated liked tracks with normalized titles shared across Settings, /liked, and /library
  const likedTracks = useMemo(() => {
    const map = new Map<string, Track>();
    (catalog?.tracks || []).forEach((t) => map.set(t.id, t));
    downloads.forEach((d) => {
      if (d?.track?.id && !map.has(d.track.id)) map.set(d.track.id, d.track);
    });
    const seen = new Set<string>();
    const out: Track[] = [];
    for (const id of likedTrackIds) {
      if (seen.has(id)) continue;
      const found = map.get(id);
      if (found) {
        seen.add(id);
        const normTitle = cleanTrackTitle(found.title, 'Untitled Recitation');
        out.push(normTitle === found.title ? found : { ...found, title: normTitle });
      }
    }
    return out;
  }, [catalog?.tracks, downloads, likedTrackIds]);

  // Prune any orphaned/deleted liked track IDs once the catalog has hydrated
  useEffect(() => {
    if (isCatalogLoading || !catalog || catalog.tracks.length === 0 || likedTrackIds.length === 0) {
      return;
    }
    const validIds = new Set<string>(catalog.tracks.map((t) => t.id));
    downloads.forEach((d) => {
      if (d?.trackId) validIds.add(d.trackId);
    });
    const pruned = Array.from(new Set(likedTrackIds.filter((id) => validIds.has(id))));
    if (pruned.length !== likedTrackIds.length) {
      setLikedTrackIds(pruned);
      saveLikedTrackIds(pruned).catch(() => {});
    }
  }, [isCatalogLoading, catalog, downloads, likedTrackIds]);

  const toggleDislike = useCallback(
    async (trackId: string) => {
      setDislikedTrackIds((prev) => {
        const exists = prev.includes(trackId);
        const next = exists ? prev.filter((id) => id !== trackId) : [trackId, ...prev];
        if (Platform.OS === 'web' && typeof window !== 'undefined') {
          try {
            window.localStorage.setItem('lawaih_disliked_tracks_v1', JSON.stringify(next));
          } catch {}
        }
        if (!exists) {
          setLikedTrackIds((lPrev) => {
            if (!lPrev.includes(trackId)) return lPrev;
            const lNext = lPrev.filter((id) => id !== trackId);
            saveLikedTrackIds(lNext).catch(() => {});
            return lNext;
          });
          telemetryService.trackEvent({
            event_type: 'not_interested',
            item_id: trackId,
            source_surface: 'player_dislike',
            metadata: { signal: 'dislike' },
          });
          showToast('We will recommend fewer tracks like this');
        } else {
          showToast('Feedback removed');
        }
        return next;
      });
    },
    [showToast]
  );

  const startTrackMix = useCallback(
    async (seedTrack: Track) => {
      showToast(`Starting mix based on "${seedTrack.title}"...`);
      const mixTracks = await fetchTrackMixQueue(seedTrack, catalog, 25);
      const queue = [seedTrack, ...mixTracks.filter((t) => t.id !== seedTrack.id)];
      setRecentTrackIds((prev) => [seedTrack.id, ...prev.filter((id) => id !== seedTrack.id)].slice(0, 40));
      await mediaEngine.playTrack(seedTrack, queue, 0);
      telemetryService.trackEvent({
        event_type: 'play_start',
        item_id: seedTrack.id,
        source_surface: 'start_mix',
        metadata: { mix_size: queue.length },
      });
      showToast(`Mix ready · ${queue.length} verified tracks queued`);
    },
    [catalog, showToast]
  );

  const createPlaylist = useCallback(
    async (
      name: string,
      initialTrackId?: string,
      initialTrackIds?: string[],
      visibility: PlaylistVisibility = 'private',
      description = ''
    ) => {
      const cleanName = name.trim() || 'My Taffarus Playlist';
      const ids = initialTrackIds
        ? Array.from(new Set(initialTrackIds))
        : initialTrackId
        ? [initialTrackId]
        : [];

      // Try backend persistence first; gracefully fallback to local ID if offline
      const remote = await createRemotePlaylist({
        title: cleanName,
        description,
        visibility,
        trackId: ids.length === 1 ? ids[0] : undefined,
        trackIds: ids.length > 1 ? ids : undefined,
      });

      const pl: CustomPlaylist = remote || {
        id: `pl-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: cleanName,
        description,
        visibility,
        trackIds: ids,
        isSynced: false,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      setPlaylists((prev) => {
        const next = [pl, ...prev.filter((x) => x.id !== pl.id)];
        saveCustomPlaylists(next).catch(() => {});
        return next;
      });
      if (ids.length > 0) {
        telemetryService.trackEvent({
          event_type: 'playlist_add',
          item_id: ids[0],
          source_surface: 'playlist_create',
          metadata: { playlist_title: pl.name, track_count: ids.length },
        });
      }
      showToast(`Created "${pl.name}"`);
      return pl;
    },
    [showToast]
  );

  const updatePlaylistMeta = useCallback(
    async (
      playlistId: string,
      updates: { name?: string; description?: string; visibility?: PlaylistVisibility }
    ) => {
      const trimmedName = updates.name !== undefined ? updates.name.trim() : undefined;
      if (updates.name !== undefined && !trimmedName) return;
      setPlaylists((prev) => {
        const next = prev.map((p) =>
          p.id === playlistId
            ? {
                ...p,
                name: trimmedName ?? p.name,
                description: updates.description !== undefined ? updates.description : p.description,
                visibility: updates.visibility ?? p.visibility,
                updatedAt: Date.now(),
              }
            : p
        );
        saveCustomPlaylists(next).catch(() => {});
        return next;
      });
      patchRemotePlaylist(playlistId, {
        title: trimmedName,
        description: updates.description,
        visibility: updates.visibility,
      }).catch(() => {});
      if (trimmedName) {
        showToast(`Updated playlist "${trimmedName}"`);
      } else if (updates.visibility) {
        showToast(`Playlist set to ${updates.visibility}`);
      }
    },
    [showToast]
  );

  const renamePlaylist = useCallback(
    async (playlistId: string, newName: string) => {
      await updatePlaylistMeta(playlistId, { name: newName });
    },
    [updatePlaylistMeta]
  );

  const addTrackToPlaylist = useCallback(
    async (playlistId: string, trackId: string) => {
      setPlaylists((prev) => {
        const target = prev.find((p) => p.id === playlistId);
        const next = prev.map((p) => {
          if (p.id !== playlistId || p.trackIds.includes(trackId)) return p;
          return { ...p, trackIds: [...p.trackIds, trackId], updatedAt: Date.now() };
        });
        saveCustomPlaylists(next).catch(() => {});
        if (target) {
          telemetryService.trackEvent({
            event_type: 'playlist_add',
            item_id: trackId,
            source_surface: 'playlist_add',
            metadata: { playlist_title: target.name },
          });
          showToast(`Saved to "${target.name}"`);
        }
        return next;
      });
      addRemotePlaylistItem(playlistId, trackId).catch(() => {});
    },
    [showToast]
  );

  const removeTrackFromPlaylist = useCallback(
    async (playlistId: string, trackId: string) => {
      setPlaylists((prev) => {
        const next = prev.map((p) =>
          p.id === playlistId
            ? { ...p, trackIds: p.trackIds.filter((id) => id !== trackId), updatedAt: Date.now() }
            : p
        );
        saveCustomPlaylists(next).catch(() => {});
        return next;
      });
      removeRemotePlaylistItem(playlistId, trackId).catch(() => {});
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
      deleteRemotePlaylist(playlistId).catch(() => {});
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
        playNextInQueue: (t) => {
          mediaEngine.injectNextInQueue(t);
          showToast('Playing next in queue');
        },
        reorderQueue: (fromIdx, toIdx) => mediaEngine.reorderQueue(fromIdx, toIdx),
        removeFromQueue: (idx) => mediaEngine.removeFromQueue(idx),
        removeTrackFromQueueById: (trackId) => {
          const st = mediaEngine.getState();
          const idx = st.queue.findIndex((t, i) => t.id === trackId && i !== st.queueIndex);
          if (idx >= 0) {
            mediaEngine.removeFromQueue(idx);
            showToast('Removed from queue');
          }
        },
        clearUpcomingQueue: () => {
          mediaEngine.clearUpcomingQueue();
          showToast('Queue cleared');
        },
        playFromQueueIndex: (idx) => mediaEngine.playFromQueueIndex(idx),
        startTrackMix,

        downloads,
        downloadProgress,
        startDownload,
        deleteDownload,

        offlineBooks,
        bookDownloadProgress,
        startBookDownload,
        deleteBookDownload,

        likedTrackIds,
        likedTracks,
        dislikedTrackIds,
        recentTrackIds,
        toggleLike,
        toggleDislike,

        followedScholarIds,
        toggleFollowScholar,

        savedCollectionKeys,
        isCollectionItemSaved,
        toggleSaveCollectionItem,

        playlists,
        createPlaylist,
        renamePlaylist,
        updatePlaylistMeta,
        addTrackToPlaylist,
        removeTrackFromPlaylist,
        deletePlaylist,

        saveToPlaylistTrack,
        openSaveToPlaylist: setSaveToPlaylistTrack,
        closeSaveToPlaylist: () => setSaveToPlaylistTrack(null),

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

        activeMood,
        setActiveMood,
        homeRecFeed,
        isHomeRecLoading,
        feedSeed,
        recordSeenHomeTracks,
        refreshHomeFeed,
        refreshHomeRecFeed,
        injectClipTrackIntoAutoplay,

        toastMessage,
        toastAction,
        dismissToast,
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
