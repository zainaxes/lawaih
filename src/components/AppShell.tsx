import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, slugifyLabel } from '../constants/encoreTheme';
import { Z_INDEX } from '../theme/zIndex';
import { useLawaih } from '../context/LawaihContext';
import { injectEncoreStyles } from '../styles/injectEncoreStyles';
import { useWebRouter } from '../hooks/useWebRouter';
import { useKeyboardOpen } from '../hooks/useKeyboardOpen';
import { usePWAInstall } from '../hooks/usePWAInstall';
import { useSilentAutoUpdate } from '../hooks/useSilentAutoUpdate';
import { Book, Track } from '../types/catalog';
import { fetchBookByIdOrSlug } from '../services/catalogService';
import { resolvePlaybackShortcut } from '../utils/keyboardShortcuts';
import {
  buildMainCanonicalUrl,
  getCategoryClientSeo,
  isCleanClientScholarSlug,
  isNoIndexRouteName,
  shouldDeferClientHeadUpdate,
  shouldSuppressAutoOnboarding,
} from '../utils/clientSeo';

import { GlobalTopBar, LawaihMarkSvg } from './encore/GlobalTopBar';
import { Sidebar } from './Sidebar';
import { AppFooter } from './AppFooter';
import { RightNowPlayingPanel } from './encore/RightNowPlayingPanel';
import { EncorePlayerBar } from './encore/EncorePlayerBar';
import { ContextMenuModal } from './encore/ContextMenuModal';
import { LyricsView } from './encore/LyricsView';

import { QualityPickerSheet } from './QualityPickerSheet';
import { ReportModal } from './ReportModal';
import { SaveToPlaylistModal } from './SaveToPlaylistModal';
import { SettingsModal } from './SettingsModal';
import { SyncedMushafSheet } from './SyncedMushafSheet';
import { OnboardingFlow } from './onboarding/OnboardingFlow';
import { lazyWithRetry } from '../utils/lazyWithRetry';
const LamhatPlayer = lazyWithRetry(() =>
  import('./LamhatPlayer').then((m) => ({ default: m.LamhatPlayer }))
);
const HalqahRoom = lazyWithRetry(() =>
  import('./HalqahRoom').then((m) => ({ default: m.HalqahRoom }))
);
const BlendView = lazyWithRetry(() =>
  import('./BlendView').then((m) => ({ default: m.BlendView }))
);
const RecapStories = lazyWithRetry(() =>
  import('./RecapStories').then((m) => ({ default: m.RecapStories }))
);
const CreatorStudio = lazyWithRetry(() =>
  import('./CreatorStudio').then((m) => ({ default: m.CreatorStudio }))
);
import { LawaihPlusModal } from './LawaihPlusModal';
const MigrationImporter = lazyWithRetry(() =>
  import('./MigrationImporter').then((m) => ({ default: m.MigrationImporter }))
);
const AdminMLOpsDashboard = lazyWithRetry(() =>
  import('./AdminMLOpsDashboard').then((m) => ({ default: m.AdminMLOpsDashboard }))
);
import { DevicePickerPopover } from './DevicePickerPopover';
import { DriveModeOverlay } from './DriveModeOverlay';
import { connectService } from '../services/connectService';
import { mediaSessionController } from '../services/mediaSessionController';
import { mediaEngine } from '../services/mediaEngine';
import { offlineAutoCache } from '../services/offlineAutoCache';
import { prewarmLamhatFirstClip, primeClipsFeedCache } from '../services/phase2Service';
import { primeBackdropManifest } from '../services/clipBackdropService';
import { getApiOrigin } from '../platform/detect';
import { recommendationSdk } from '../services/recommendationSdk';

import { HomeScreen } from '../screens/HomeScreen';
import { ExploreScreen } from '../screens/ExploreScreen';
import { ReleaseScreen } from '../screens/ReleaseScreen';
import { CategoryScreen } from '../screens/CategoryScreen';
import { SearchScreen } from '../screens/SearchScreen';
const BooksScreen = lazyWithRetry(() =>
  import('../screens/BooksScreen').then((m) => ({ default: m.BooksScreen }))
);
const BookReaderScreen = lazyWithRetry(() =>
  import('../screens/BookReaderScreen').then((m) => ({ default: m.BookReaderScreen }))
);
import { LibraryScreen } from '../screens/LibraryScreen';
import { ReciterScreen } from '../screens/ReciterScreen';
import { ScholarsScreen } from '../screens/ScholarsScreen';
import { CollectionScreen } from '../screens/CollectionScreen';
import { NowPlayingModal } from '../screens/NowPlayingModal';
import { SalahScreen } from '../screens/companion/SalahScreen';
import { TasbihScreen } from '../screens/companion/TasbihScreen';
import { HijriScreen } from '../screens/companion/HijriScreen';
import { LegalPageScreen } from '../screens/LegalPageScreen';
import { AboutPage } from '../pages/AboutPage';
import { DownloadPage } from '../pages/DownloadPage';
import { EmbedTrackPage } from '../pages/EmbedTrackPage';
import { UserCollectionScreen } from '../screens/UserCollectionScreen';
const ProfilePage = lazyWithRetry(() =>
  import('../pages/ProfilePage').then((m) => ({ default: m.ProfilePage }))
);
const UploadPage = lazyWithRetry(() =>
  import('../pages/UploadPage').then((m) => ({ default: m.UploadPage }))
);
import { MobileAuthReturnPage } from '../pages/MobileAuthReturnPage';
import { CoursesComingSoonPage } from '../pages/CoursesComingSoonPage';
import { CreatorGuidelinesScreen } from '../screens/CreatorGuidelinesScreen';
import { UserProfileScreen } from '../screens/UserProfileScreen';
import { NotFoundScreen } from '../screens/NotFoundScreen';
import { DownloadScreen } from '../screens/DownloadScreen';
const CreatorPortalApp = lazyWithRetry(() =>
  import('../screens/creators/CreatorPortalApp').then((m) => ({ default: m.CreatorPortalApp }))
);
const CreatorLandingScreen = lazyWithRetry(() =>
  import('../screens/creators/CreatorLandingScreen').then((m) => ({ default: m.CreatorLandingScreen }))
);
const LawaihTadabburRoute = lazyWithRetry(() =>
  import('../adapters/LawaihTadabburRoute').then((m) => ({ default: m.LawaihTadabburRoute }))
);
import { isTadabburEnabled } from '../modules/tadabbur/bridge';
import { FloatingGuideChat } from './FloatingGuideChat';
import { App as CapApp } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style as StatusBarStyle } from '@capacitor/status-bar';
import { bindNativeOAuthListeners } from '../platform/authAdapter';
import { isCapacitorNative, isTauriDesktop } from '../platform/detect';
import { LawaihMediaBridge } from '../platform/mediaAdapter';
import {
  initPlatformUpdater,
  PendingUpdateState,
  subscribeUpdateSnapshot,
} from '../platform/otaUpdater';
import {
  creatorSupabase,
  fetchUserModerationAlerts,
  UserModerationNotification,
} from '../services/creatorService';
import {
  cancelExportJob,
  dismissExportJob,
  ExportJob,
  getExportJobsSnapshot,
  subscribeExportJobs,
} from '../lib/backgroundExportQueue';
import { LAWAIH_TOKENS } from '../theme/tokens';

const MOBILE_TOP_CHIPS = [
  { key: 'all', label: 'All', path: '/' },
  { key: 'quran', label: 'Quran', path: '/quran' },
  { key: 'bayans', label: 'Bayans', path: '/bayans' },
  { key: 'naats', label: 'Naat & Nasheed', path: '/naats' },
  { key: 'books', label: 'Books', path: '/books' },
];

export const AppShell: React.FC = () => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const isWideDesktop = width >= 1280;
  // Keep main center stage >= 560px; dock right panel inline only on wide desktop (>= 1320px)
  const canDockRightPanel = width >= 1320 && width - 280 - 320 - 32 >= 560;

  const router = useWebRouter();
  const keyboardOpen = useKeyboardOpen();

  const {
    catalog,
    isCatalogLoading,
    isOnline,
    offlineBooks,
    playback,
    playTrack,
    playNext,
    playPrevious,
    togglePlayPause,
    seekTo,
    toggleMute,
    setVolume,
    toggleLike,
    setPlaybackRate,
    recentTrackIds,
    homeRecFeed,
    sharedPlaylist,
    dismissSharedPlaylist,
    createPlaylist,
    settingsOpen,
    openSettings,
    closeSettings,
    onboardingOpen,
    toastMessage,
    toastAction,
    showToast,
  } = useLawaih();

  const pwa = usePWAInstall();
  useSilentAutoUpdate(playback.isPlaying);
  const [offlineToastDismissed, setOfflineToastDismissed] = useState<boolean>(false);
  const [pendingNativeUpdate, setPendingNativeUpdate] = useState<PendingUpdateState | null>(null);
  const [exportJobs, setExportJobs] = useState<ExportJob[]>(() => getExportJobsSnapshot());

  useEffect(() => {
    return subscribeExportJobs(() => {
      setExportJobs(getExportJobsSnapshot());
    });
  }, []);

  // Zero-wait /clips idle prewarm (skipped if Data Saver is enabled)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const navConn = (navigator as unknown as { connection?: { saveData?: boolean } }).connection;
    if (navConn?.saveData) return;

    const runPrewarm = async () => {
      try {
        const origin = getApiOrigin();
        const [feedRes, manifestRes] = await Promise.all([
          fetch(`${origin}/api/clips/feed?limit=6`).catch(() => null),
          fetch('https://lawaihmedia.zainaxes.com/clips-bg/manifest.json').catch(() => null),
        ]);
        const feedData = feedRes && feedRes.ok ? await feedRes.json() : null;
        const manifestData = manifestRes && manifestRes.ok ? await manifestRes.json() : null;
        const normalizedManifest = manifestData ? primeBackdropManifest(manifestData) : null;
        const normalizedClips = Array.isArray(feedData?.clips)
          ? primeClipsFeedCache(feedData.clips)
          : [];
        const firstClip = normalizedClips[0] || null;
        const firstPoster =
          normalizedManifest?.madinah?.[0]?.posterUrl ||
          normalizedManifest?.makkah?.[0]?.posterUrl ||
          normalizedManifest?.nature?.[0]?.posterUrl ||
          '';
        if (firstPoster) {
          const img = new window.Image();
          img.src = firstPoster;
        }
        if (firstClip?.track_id) {
          if (!firstClip.lyrics_slice?.lines?.length) {
            const tMs = Math.round((Number(firstClip.clip_start_sec) || 0) * 1000);
            fetch(`${origin}/api/lyrics/${encodeURIComponent(firstClip.track_id)}?lang=en&t_ms=${tMs}`).catch(() => {});
          }
          fetch(`${origin}/api/stream/${encodeURIComponent(firstClip.track_id)}?tier=low`, {
            headers: { Range: 'bytes=0-65535' },
          }).catch(() => {});
        }
      } catch {
        // ignore idle prewarm failures
      }
    };

    const ric = (window as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number }).requestIdleCallback;
    if (ric) {
      ric(() => {
        runPrewarm();
      }, { timeout: 2500 });
    } else {
      window.setTimeout(runPrewarm, 1500);
    }
  }, []);
  const [iosInstallModalOpen, setIosInstallModalOpen] = useState<boolean>(false);
  const [shortcutsModalVisible, setShortcutsModalVisible] = useState<boolean>(false);
  const [connectOpen, setConnectOpen] = useState<boolean>(false);
  const [driveModeOpen, setDriveModeOpen] = useState<boolean>(false);
  const [plusModalOpen, setPlusModalOpen] = useState<boolean>(false);
  const [companionDrawerOpen, setCompanionDrawerOpen] = useState<boolean>(false);
  const [companionTab, setCompanionTab] = useState<'salah' | 'tasbih' | 'hijri'>('salah');
  const [rightPanelOpen, setRightPanelOpen] = useState<boolean>(false);
  const [rightPanelTouched, setRightPanelTouched] = useState<boolean>(false);
  const [rightPanelMode, setRightPanelMode] = useState<'now-playing' | 'queue'>('now-playing');
  const [fullPlayerVisible, setFullPlayerVisible] = useState<boolean>(false);
  const [mushafModalVisible, setMushafModalVisible] = useState<boolean>(false);
  const [lyricsOpen, setLyricsOpen] = useState<boolean>(false);
  const [activePopover, setActivePopover] = useState<'profile' | 'library-create' | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    track: Track;
    coords?: { x: number; y: number };
  } | null>(null);

  const mainStageRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Inject Encore Google Fonts & CSS variables on web
  useEffect(() => {
    injectEncoreStyles();
  }, []);

  // Dedicated mount-once cross-platform remote updater (Android, Apple iOS/iPadOS, macOS, Windows, Linux, PWA)
  useEffect(() => {
    let cleanupUpdater: (() => void) | undefined;
    let active = true;

    const unsubSnap = subscribeUpdateSnapshot((snap) => {
      if (!active) return;
      if (snap.readyToApply && snap.applyNow) {
        setPendingNativeUpdate({
          ready: true,
          version: snap.latestVersion,
          notes: snap.releaseNotes,
          downloadUrl: snap.downloadUrl,
          isNativeInstaller: snap.status === 'native_available',
          applyNow: snap.applyNow,
        });
      }
    });

    initPlatformUpdater((next) => {
      if (active) setPendingNativeUpdate(next);
    }).then((fn) => {
      if (active) cleanupUpdater = fn;
      else fn?.();
    });

    return () => {
      active = false;
      unsubSnap();
      cleanupUpdater?.();
    };
  }, []);

  // Native mobile & desktop bootstrap: status bar, splash screen, OAuth deep links, hardware back
  useEffect(() => {
    let active = true;

    if (isCapacitorNative()) {
      StatusBar.setStyle({ style: StatusBarStyle.Dark }).catch(() => {});
      StatusBar.setBackgroundColor({ color: LAWAIH_TOKENS.bgBase }).catch(() => {});
      SplashScreen.hide().catch(() => {});
    }

    const unbindOAuth = bindNativeOAuthListeners(creatorSupabase, () => {
      router.navigate('/profile');
    });

    // Listen for live moderation alerts (account ban / content removal) while signed in
    let modChannel: ReturnType<typeof creatorSupabase.channel> | null = null;
    creatorSupabase.auth.getSession().then(({ data }) => {
      const uid = data.session?.user?.id;
      if (!uid || !active) return;
      fetchUserModerationAlerts(uid).then((alerts) => {
        const unread = alerts.filter((a) => !a.is_read);
        if (unread.length > 0 && active) {
          showToast(`${unread[0].title}: ${unread[0].message}`);
        }
      });
      modChannel = creatorSupabase
        .channel(`app-moderation-${uid}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'user_notifications', filter: `user_id=eq.${uid}` },
          (payload) => {
            const alert = payload.new as UserModerationNotification;
            if (alert && active) {
              showToast(`${alert.title}: ${alert.message}`);
            }
          }
        )
        .subscribe();
    });

    const normalizeDeepLinkPath = (raw: string): string | null => {
      if (!raw) return null;
      const trimmed = raw.trim();
      if (!trimmed) return null;
      if (trimmed.startsWith('/')) {
        if (trimmed.startsWith('/auth/callback')) return null;
        return trimmed;
      }
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === 'com.zainaxes.lawaih:') return null;
        if (parsed.protocol === 'taffarus:' || parsed.protocol === 'lawaih:') {
          const hostPart = parsed.hostname ? `/${parsed.hostname}` : '';
          const pathPart = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : '';
          const next = `${hostPart}${pathPart}${parsed.search}` || '/';
          return next;
        }
        if (parsed.hostname.toLowerCase() === 'taffarus.com') {
          return `${parsed.pathname || '/'}${parsed.search}`;
        }
      } catch {
        // ignore malformed URL
      }
      return null;
    };

    let bridgeDeepLinkHandle: { remove: () => Promise<void> } | null = null;
    const appUrlOpenSub = isCapacitorNative()
      ? CapApp.addListener('appUrlOpen', ({ url }) => {
          const target = normalizeDeepLinkPath(url || '');
          if (target) router.navigate(target);
        })
      : null;

    if (isCapacitorNative()) {
      // Cold-start queued deep link from Android Quick Search / Now Playing widgets
      LawaihMediaBridge.getPendingDeepLink()
        .then((res) => {
          const target = normalizeDeepLinkPath(res?.path || '');
          if (target && active) router.navigate(target);
        })
        .catch(() => {});

      LawaihMediaBridge.addListener('deepLink', (payload) => {
        const target = normalizeDeepLinkPath(payload?.path || '');
        if (target && active) router.navigate(target);
      })
        .then((handle) => {
          if (active) bridgeDeepLinkHandle = handle;
          else void handle.remove().catch(() => {});
        })
        .catch(() => {});
    }

    const backSub = isCapacitorNative()
      ? CapApp.addListener('backButton', ({ canGoBack }) => {
          if (fullPlayerVisible) {
            setFullPlayerVisible(false);
          } else if (lyricsOpen) {
            setLyricsOpen(false);
          } else if (contextMenu) {
            setContextMenu(null);
          } else if (mushafModalVisible) {
            setMushafModalVisible(false);
          } else if (router.canGoBack || canGoBack) {
            router.goBack();
          } else {
            CapApp.exitApp().catch(() => {});
          }
        })
      : null;

    return () => {
      active = false;
      unbindOAuth();
      if (modChannel) creatorSupabase.removeChannel(modChannel);
      backSub?.then((s) => s.remove()).catch(() => {});
      appUrlOpenSub?.then((s) => s.remove()).catch(() => {});
      void bridgeDeepLinkHandle?.remove().catch(() => {});
    };
  }, [
    contextMenu,
    fullPlayerVisible,
    lyricsOpen,
    mushafModalVisible,
    router,
  ]);

  // Auto-open Right Now Playing Panel only on wide desktops (>=1280px) once a track starts playing
  useEffect(() => {
    if (!rightPanelTouched && canDockRightPanel && playback.currentTrack) {
      setRightPanelOpen(true);
    }
  }, [canDockRightPanel, playback.currentTrack, rightPanelTouched]);

  // Sync /settings route with SettingsModal & /offline alias to /library?tab=offline
  const openedSettingsForRouteRef = useRef(false);
  useEffect(() => {
    if (router.route.name === 'settings') {
      if (!openedSettingsForRouteRef.current) {
        openedSettingsForRouteRef.current = true;
        openSettings();
      }
    } else {
      openedSettingsForRouteRef.current = false;
    }
  }, [router.route.name, openSettings]);

  useEffect(() => {
    if (router.route.name === 'offline') {
      router.replace('/library?tab=offline');
    }
  }, [router.route.name, router.replace]);

  // Offline mode detection: strictly bound to real browser offline status (online/offline events)
  // so the pill NEVER stays stuck when online and streaming.
  const isBrowserOffline =
    Platform.OS === 'web'
      ? typeof navigator !== 'undefined' && navigator.onLine === false
      : !isOnline;
  const isEffectivelyOffline =
    isBrowserOffline && !(playback.isPlaying && !playback.isOfflinePlayback);
  const isPlayingOfflineTrack = Boolean(
    isBrowserOffline && playback.currentTrack && playback.isOfflinePlayback
  );

  const showOfflineNotice = isEffectivelyOffline || isPlayingOfflineTrack;
  useEffect(() => {
    if (!showOfflineNotice) {
      setOfflineToastDismissed(false);
      return;
    }
    setOfflineToastDismissed(false);
    const timer = setTimeout(() => {
      setOfflineToastDismissed(true);
    }, 4000);
    return () => clearTimeout(timer);
  }, [showOfflineNotice]);

  // Global popover manager: close Profile / Sidebar '+' menus on outside click
  useEffect(() => {
    if (Platform.OS !== 'web' || !activePopover || typeof document === 'undefined') return;
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest?.('[data-lawaih-popover-root]')) return;
      setActivePopover(null);
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, [activePopover]);

  // Phase 4: Bind OS MediaSession lock-screen controls, headphone disconnect & cursor persistence
  const playbackRef = useRef(playback);
  playbackRef.current = playback;
  const catalogRef = useRef(catalog);
  catalogRef.current = catalog;

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    return mediaSessionController.bind({
      onPlay: () => {
        if (!playbackRef.current.isPlaying) togglePlayPause();
      },
      onPause: () => {
        if (playbackRef.current.isPlaying) togglePlayPause();
      },
      onNext: () => playNext(),
      onPrevious: () => playPrevious(),
      onSeekTo: (ms) => seekTo(ms),
      getCurrentTrack: () => playbackRef.current.currentTrack,
      getCurrentPositionMillis: () => playbackRef.current.positionMillis,
      getCurrentDurationMillis: () => playbackRef.current.durationMillis,
      persistCursorNow: (tr, posMs) => {
        connectService.reportPlaybackState({
          trackId: tr.id,
          positionMs: posMs,
          isPlaying: playbackRef.current.isPlaying,
          playbackRate: playbackRef.current.playbackRate,
          queueIds: playbackRef.current.queue.map((q) => q.id),
        });
      },
    });
  }, [togglePlayPause, playNext, playPrevious, seekTo]);

  useEffect(() => {
    mediaSessionController.updateMetadata(playback.currentTrack);
  }, [playback.currentTrack]);

  useEffect(() => {
    mediaSessionController.updatePlaybackState(
      playback.isPlaying,
      playback.positionMillis,
      playback.durationMillis,
      playback.playbackRate
    );
  }, [playback.isPlaying, playback.positionMillis, playback.durationMillis, playback.playbackRate]);

  // Phase 4: Taffarus Connect atomic cross-device handoff & remote commands
  useEffect(() => {
    if (Platform.OS !== 'web') return;
    connectService.setHandlers({
      onPauseLocal: () => {
        if (playbackRef.current.isPlaying) {
          togglePlayPause();
        }
      },
      onStartAtPosition: (payload) => {
        const all = catalogRef.current?.tracks || [];
        const target = payload.track_id ? all.find((t) => t.id === payload.track_id) : null;
        if (target) {
          const queueMap = new Map(all.map((t) => [t.id, t]));
          const hydratedQueue = (payload.queue_ids || [])
            .map((id) => queueMap.get(id))
            .filter((t): t is Track => Boolean(t));
          playTrack(target, hydratedQueue.length > 0 ? hydratedQueue : [target]);
          setTimeout(() => {
            if (payload.position_ms > 0) seekTo(payload.position_ms);
            if (!payload.is_playing && playbackRef.current.isPlaying) togglePlayPause();
          }, 120);
        }
      },
      onRemoteCommand: (cmd, value) => {
        if (cmd === 'play' && !playbackRef.current.isPlaying) togglePlayPause();
        else if (cmd === 'pause' && playbackRef.current.isPlaying) togglePlayPause();
        else if (cmd === 'next') playNext();
        else if (cmd === 'prev') playPrevious();
        else if (cmd === 'seek' && typeof value === 'number') seekTo(value);
        else if (cmd === 'volume' && typeof value === 'number') setVolume(value);
        else if (cmd === 'playback_rate' && typeof value === 'number') setPlaybackRate(value);
      },
    });
  }, [togglePlayPause, playTrack, playNext, playPrevious, seekTo, setVolume, setPlaybackRate]);

  // Report local playback transitions to Taffarus Connect
  useEffect(() => {
    if (Platform.OS !== 'web' || !playback.currentTrack) return;
    connectService.reportPlaybackState({
      trackId: playback.currentTrack.id,
      trackMeta: { title: playback.currentTrack.title, reciter: playback.currentTrack.reciter?.name },
      positionMs: playback.positionMillis,
      isPlaying: playback.isPlaying,
      playbackRate: playback.playbackRate,
      queueIds: playback.queue.map((q) => q.id),
      claimActive: playback.isPlaying,
    });
  }, [playback.currentTrack?.id, playback.isPlaying, playback.playbackRate]);

  // Phase 4: Quiet Wi-Fi background auto-caching (Jumu'ah Surah Al-Kahf + Continue Listening + Daily Mix)
  useEffect(() => {
    if (Platform.OS !== 'web' || !catalog?.tracks?.length || !isOnline) return;
    const timer = setTimeout(() => {
      const byId = new Map(catalog.tracks.map((t) => [t.id, t]));
      const continueTracks = recentTrackIds
        .map((id) => byId.get(id))
        .filter((t): t is Track => Boolean(t));
      const dailyMixTracks = homeRecFeed?.shelves?.[0]?.tracks || catalog.tracks.slice(0, 10);
      void offlineAutoCache.runWifiBackgroundCycle({
        surahKahfTrack: homeRecFeed?.surahKahfTrack || null,
        continueListeningTracks: continueTracks,
        dailyMixTracks,
      });
    }, 8000);
    return () => clearTimeout(timer);
  }, [catalog?.tracks?.length, isOnline, recentTrackIds.length, homeRecFeed?.surahKahfTrack?.id]);

  // Phase 2 Addendum: Idle pre-warming for Lamhat Clip #1 (<50ms tab launch) + Rec SDK init
  useEffect(() => {
    recommendationSdk.init();
    if (Platform.OS !== 'web' || !catalog?.tracks?.length || !isOnline) return;
    if (router.route.name === 'lamhat') return;
    const timer = setTimeout(() => {
      void prewarmLamhatFirstClip(catalog.tracks);
    }, 3000);
    return () => clearTimeout(timer);
  }, [catalog?.tracks?.length, isOnline, router.route.name]);

  // Permanent /lamhat -> /clips alias redirect
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const pathOnly = window.location.pathname.replace(/\/+$/, '') || '/';
    if (pathOnly === '/lamhat') {
      router.replace('/clips' + (window.location.search || ''));
    }
  }, [router.path, router.replace]);

  // Phase 2 Addendum: Atomic main-player save/pause on entering Lamhat & restore on exit (unless promoted)
  const prevRouteNameRef = useRef<string>(router.route.name);
  const lamhatSavedMainRef = useRef<{
    wasPlaying: boolean;
    trackId: string | null;
    positionMillis: number;
    promotedFullTrack: boolean;
  } | null>(null);

  useEffect(() => {
    const prevName = prevRouteNameRef.current;
    const nextName = router.route.name;
    prevRouteNameRef.current = nextName;

    if (prevName !== 'lamhat' && nextName === 'lamhat') {
      const snap = {
        wasPlaying: playbackRef.current.isPlaying,
        trackId: playbackRef.current.currentTrack?.id || null,
        positionMillis: playbackRef.current.positionMillis,
        promotedFullTrack: false,
      };
      lamhatSavedMainRef.current = snap;
      if (snap.wasPlaying) {
        togglePlayPause().catch(() => {});
      }
    } else if (prevName === 'lamhat' && nextName !== 'lamhat') {
      // Restore bottom Player Bar in its paused state right where the listener left off
      lamhatSavedMainRef.current = null;
    }
  }, [router.route.name, togglePlayPause]);

  // Reset center stage scroll, close popovers & lyrics overlay on route change
  useEffect(() => {
    setActivePopover(null);
    setLyricsOpen(false);
    if (mainStageRef.current) {
      mainStageRef.current.scrollTop = 0;
    }
  }, [router.path]);

  // Global desktop keyboard shortcuts (Space, Arrows ±10s/Vol, Shift+Arrows next/prev, M, L, /, ?, Esc)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const action = resolvePlaybackShortcut(
        e,
        document.activeElement as HTMLElement | null,
        {
          hasCurrentTrack: Boolean(playback.currentTrack),
          isLiveStream: Boolean(playback.currentTrack?.is_live_stream),
          isBookRoute: router.route.name === 'book',
        }
      );
      if (!action) return;

      switch (action.type) {
        case 'escape':
          if (activePopover) setActivePopover(null);
          else if (companionDrawerOpen) setCompanionDrawerOpen(false);
          else if (driveModeOpen) setDriveModeOpen(false);
          else if (connectOpen) setConnectOpen(false);
          else if (shortcutsModalVisible) setShortcutsModalVisible(false);
          else if (iosInstallModalOpen) setIosInstallModalOpen(false);
          else if (contextMenu) setContextMenu(null);
          else if (mushafModalVisible) setMushafModalVisible(false);
          else if (lyricsOpen) setLyricsOpen(false);
          else if (fullPlayerVisible) setFullPlayerVisible(false);
          return;
        case 'open_settings':
          e.preventDefault();
          openSettings();
          return;
        case 'focus_search':
          e.preventDefault();
          searchInputRef.current?.focus();
          return;
        case 'toggle_shortcuts_help':
          e.preventDefault();
          setShortcutsModalVisible((v) => !v);
          return;
        case 'toggle_play_pause':
          e.preventDefault();
          e.stopPropagation();
          togglePlayPause();
          return;
        case 'play_next':
          e.preventDefault();
          playNext();
          return;
        case 'play_previous':
          e.preventDefault();
          playPrevious();
          return;
        case 'seek_relative':
          e.preventDefault();
          seekTo(Math.max(0, playback.positionMillis + action.deltaMillis));
          return;
        case 'volume_relative': {
          e.preventDefault();
          const nextVol = Math.max(
            0,
            Math.min(1, Math.round((playback.volume + action.deltaVolume) * 100) / 100)
          );
          setVolume(nextVol);
          return;
        }
        case 'toggle_mute':
          e.preventDefault();
          toggleMute();
          return;
        case 'toggle_like':
          if (playback.currentTrack) {
            e.preventDefault();
            toggleLike(playback.currentTrack.id);
          }
          return;
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [
    activePopover,
    companionDrawerOpen,
    driveModeOpen,
    connectOpen,
    shortcutsModalVisible,
    iosInstallModalOpen,
    contextMenu,
    mushafModalVisible,
    lyricsOpen,
    fullPlayerVisible,
    router.route.name,
    playback.currentTrack,
    playback.positionMillis,
    playback.volume,
    togglePlayPause,
    playNext,
    playPrevious,
    seekTo,
    setVolume,
    toggleMute,
    toggleLike,
  ]);

  const searchQuery = router.route.name === 'search' ? router.route.query : '';

  const handleSearchChange = useCallback(
    (nextQuery: string) => {
      const encoded = nextQuery.trim().length > 0 ? `?q=${encodeURIComponent(nextQuery)}` : '';
      const target = `/search${encoded}`;
      if (router.route.name === 'search') {
        router.replace(target);
      } else {
        router.navigate(target);
      }
    },
    [router]
  );

  const handleToggleRightPanel = useCallback(
    (mode: 'now-playing' | 'queue') => {
      setRightPanelTouched(true);
      if (rightPanelOpen && rightPanelMode === mode) {
        setRightPanelOpen(false);
      } else {
        setRightPanelMode(mode);
        setRightPanelOpen(true);
      }
    },
    [rightPanelOpen, rightPanelMode]
  );

  const handleInstallApp = useCallback(async () => {
    if (pwa.isInstallable) {
      const outcome = await pwa.install();
      if (outcome === 'accepted') {
        showToast('Taffarus installed for offline use');
      }
      return;
    }
    if (pwa.isIOS) {
      setIosInstallModalOpen(true);
      return;
    }
    showToast('Use your browser menu to install Taffarus to your Home Screen');
  }, [pwa, showToast]);

  const handleOpenMenu = useCallback(
    (track: Track, coords?: { x: number; y: number }) => {
      if (isCapacitorNative()) {
        Haptics.impact({ style: ImpactStyle.Light }).catch(() => {});
      }
      setContextMenu({ track, coords });
    },
    []
  );

  const sharedTracks = useMemo(() => {
    if (!sharedPlaylist || !catalog) return [];
    const byId = new Map(catalog.tracks.map((t) => [t.id, t]));
    return sharedPlaylist.trackIds
      .map((id) => byId.get(id))
      .filter((t): t is Track => Boolean(t));
  }, [sharedPlaylist, catalog]);

  const [remoteBook, setRemoteBook] = useState<Book | null>(null);
  const [loadingRemoteBook, setLoadingRemoteBook] = useState<boolean>(false);

  const bookSlug = router.route.name === 'book' ? router.route.slug : null;

  const cachedBook = useMemo(() => {
    if (!bookSlug) return null;
    const key = bookSlug.toLowerCase();
    const fromCatalog = (catalog?.books || []).find(
      (b) => b.id === bookSlug || slugifyLabel(b.title) === key
    );
    if (fromCatalog) return fromCatalog;
    const fromOffline = offlineBooks.find(
      (ob) => ob.bookId === bookSlug || slugifyLabel(ob.book.title) === key
    );
    return fromOffline?.book || null;
  }, [bookSlug, catalog, offlineBooks]);

  useEffect(() => {
    let active = true;
    if (!bookSlug || cachedBook) {
      setRemoteBook(null);
      setLoadingRemoteBook(false);
      return;
    }
    setLoadingRemoteBook(true);
    fetchBookByIdOrSlug(bookSlug, catalog)
      .then((found) => {
        if (active) setRemoteBook(found);
      })
      .catch(() => {
        if (active) setRemoteBook(null);
      })
      .finally(() => {
        if (active) setLoadingRemoteBook(false);
      });
    return () => {
      active = false;
    };
  }, [bookSlug, cachedBook, catalog]);

  const activeBook = useMemo(() => {
    if (cachedBook) return cachedBook;
    if (!remoteBook || !bookSlug) return null;
    const key = bookSlug.toLowerCase();
    return remoteBook.id === bookSlug || slugifyLabel(remoteBook.title) === key
      ? remoteBook
      : null;
  }, [cachedBook, remoteBook, bookSlug]);

  // Sync browser document title, meta description, robots, and canonical on SPA route changes
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const route = router.route;
    if (route.name === 'creators') return;

    const currentPathname = typeof window !== 'undefined' ? window.location.pathname : router.path;
    const isNotFound = route.name === 'notfound';

    // Lookup loaded entity records for dynamic routes so we never overwrite SSR metadata with homepage fallback text
    const activeTrack =
      route.name === 'track'
        ? (catalog?.tracks || []).find((t) => t.id === route.slug) ||
          (playback.currentTrack?.id === route.slug ? playback.currentTrack : null)
        : null;
    const activeScholar =
      route.name === 'scholar'
        ? (catalog?.reciters || []).find(
            (r) => r.slug.toLowerCase() === route.slug.toLowerCase() || r.id === route.slug
          ) ||
          (catalog?.authors || []).find(
            (a) => a.slug.toLowerCase() === route.slug.toLowerCase() || a.id === route.slug
          ) ||
          null
        : null;

    const hasEntityData =
      route.name === 'book'
        ? Boolean(activeBook)
        : route.name === 'track'
        ? Boolean(activeTrack)
        : route.name === 'scholar'
        ? Boolean(activeScholar)
        : true;

    const dirtyScholar = route.name === 'scholar' && !isCleanClientScholarSlug(route.slug);
    const isNoIndex = isNoIndexRouteName(route.name, currentPathname) || dirtyScholar;

    let robotsMeta = document.querySelector('meta[name="robots"]') as HTMLMetaElement | null;
    const existingCanonical = document.querySelector('link[rel="canonical"]') as HTMLLinkElement | null;

    if (isNoIndex) {
      if (existingCanonical) existingCanonical.remove();
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.setAttribute('name', 'robots');
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.setAttribute('content', 'noindex, follow');
    } else {
      if (!robotsMeta) {
        robotsMeta = document.createElement('meta');
        robotsMeta.setAttribute('name', 'robots');
        document.head.appendChild(robotsMeta);
      }
      robotsMeta.setAttribute('content', 'index, follow');

      // Keep SSR canonical intact while dynamic entities load; normalize canonical otherwise
      if (hasEntityData) {
        const canonicalUrl = buildMainCanonicalUrl(
          currentPathname,
          typeof window !== 'undefined' ? window.location.origin : undefined
        );
        let canonicalLink = existingCanonical;
        if (!canonicalLink) {
          canonicalLink = document.createElement('link');
          canonicalLink.setAttribute('rel', 'canonical');
          document.head.appendChild(canonicalLink);
        }
        canonicalLink.setAttribute('href', canonicalUrl);

        let ogUrl = document.querySelector('meta[property="og:url"]');
        if (!ogUrl) {
          ogUrl = document.createElement('meta');
          ogUrl.setAttribute('property', 'og:url');
          document.head.appendChild(ogUrl);
        }
        ogUrl.setAttribute('content', canonicalUrl);
      }
    }

    // Do not overwrite server-rendered title/description on /book/:id, /track/:id, or /scholar/:slug before data loads
    if (shouldDeferClientHeadUpdate(route.name, hasEntityData)) {
      if (playback.isPlaying && playback.currentTrack) {
        document.title = `▶ ${playback.currentTrack.title} · Taffarus`;
      }
      return;
    }

    let title = 'Taffarus — Ahl-us-Sunnah Audio, Quran & Books';
    let desc =
      '100% Free, Zero-Ads Ahl-us-Sunnah wal-Jama’ah Quran Tilawat, Bayans, Naats, and Classical Books.';

    if (route.name === 'landing') {
      const landingMeta = {
        home: {
          title: 'Taffarus — Ahl-us-Sunnah Audio, Quran & Books',
          desc: 'Free, zero-ads Ahl-us-Sunnah wal-Jama’ah Quran Tilawat, Naat Sharif, Bayans, and Classical PDF Books.',
        },
        about: {
          title: 'About · Taffarus',
          desc: 'Preserving authentic Ahl-us-Sunnah audio and classical books with zero ads.',
        },
        events: {
          title: 'Halqah & Gatherings · Taffarus',
          desc: 'Synchronized Quran and remembrance circles across the Ummah.',
        },
        legal: {
          title: 'Legal & Publishing Notice · Taffarus',
          desc: 'Taffarus privacy, terms, and copyright removal policies.',
        },
      }[route.page];
      title = landingMeta.title;
      desc = landingMeta.desc;
    } else if (isNotFound) {
      title = 'Page Not Found · Taffarus';
      desc = 'The requested Taffarus page could not be found.';
    } else if (route.name === 'explore') {
      const exploreTitles = {
        home: 'Explore — New Releases, Charts & Moods · Taffarus',
        'new-releases': 'New Releases · Taffarus',
        charts: 'Charts — Top Tracks & Creators · Taffarus',
        moods: 'Moods & Genres · Taffarus',
        'mood-detail': `${(route.moodSlug || 'Mood').replace(/-/g, ' ')} · Explore · Taffarus`,
      };
      title = exploreTitles[route.mode];
      desc = 'Discover verified Ahl-us-Sunnah releases, daily/weekly/monthly charts, and curated spiritual moods on Taffarus.';
    } else if (route.name === 'release') {
      title = `${route.slug.replace(/-/g, ' ')} · Official Release · Taffarus`;
      desc = `Stream ${route.slug.replace(/-/g, ' ')} free and ad-free on Taffarus.`;
    } else if (route.name === 'search') {
      title = route.query.trim()
        ? `Search: ${route.query.trim()} · Taffarus`
        : 'Search · Taffarus';
    } else if (route.name === 'books') {
      title = route.subject
        ? `${route.subject} Books · Taffarus`
        : 'Books — Classical Islamic Library · Taffarus';
      desc = 'Read and save authentic classical PDF books offline on Taffarus.';
    } else if (route.name === 'book' && activeBook) {
      const authorLabel = activeBook.author?.name || 'Classical Sunni Scholar';
      title = `${activeBook.title} by ${authorLabel} · Taffarus Books`;
      desc = `Read or download ${activeBook.title} by ${authorLabel} (${activeBook.language || 'Islamic'}, ${activeBook.category || 'Islamic Books'}) free and ad-free on Taffarus.`;
    } else if (route.name === 'track' && activeTrack) {
      const reciterLabel = activeTrack.reciter?.name || 'Verified Sunni Scholar';
      const catLabel = activeTrack.category?.name || activeTrack.category_slug || 'Islamic Audio';
      title = `${activeTrack.title} — ${reciterLabel} · Taffarus`;
      desc = `Listen to ${activeTrack.title} by ${reciterLabel} (${catLabel}) free and ad-free on Taffarus.`;
    } else if (route.name === 'scholars') {
      title = 'Verified Ahl-us-Sunnah Scholars & Reciters · Taffarus';
      desc = 'Browse verified Qaris, Naat Khawans, and classical Ahl-us-Sunnah scholars on Taffarus.';
    } else if (route.name === 'scholar' && activeScholar) {
      title = `${activeScholar.name} — Recitations, Bayans & Books · Taffarus`;
      desc =
        ('bio' in activeScholar && activeScholar.bio && activeScholar.bio.trim()) ||
        `Listen to verified Quran Tilawat, Naat Sharif, Bayans, and Islamic Books by ${activeScholar.name} on Taffarus.`;
    } else if (route.name === 'category') {
      const catSeo = getCategoryClientSeo(route.slug);
      title = catSeo.title;
      desc = catSeo.desc;
    } else if (route.name === 'library') {
      title = 'Collection · Taffarus';
    } else if (route.name === 'user_collection') {
      const collectionLabels = {
        mixes: 'Mixes & Radio',
        playlists: 'Playlists',
        albums: 'Albums',
        tracks: 'Tracks',
        books: 'Books',
        profiles: 'Profiles',
        saved: 'Save for Later',
      };
      title = `${collectionLabels[route.section]} · Collection · Taffarus`;
    } else if (route.name === 'upload') {
      title = 'Upload · Taffarus for Creators';
    } else if (route.name === 'creator_guidelines') {
      title = 'Creator & Submission Guidelines · Taffarus';
      desc =
        'Accepted audio and PDF formats, Ahl-us-Sunnah verification standards, metadata rules, and copyright policy for Taffarus Creators.';
    } else if (route.name === 'user_profile') {
      title = `@${route.handle} · Taffarus`;
    } else if (route.name === 'lamhat') {
      title = 'Clips — Short Islamic Reflections · Taffarus';
      desc = 'Discover short Quran Tilawat, Naat, and scholarly reflection clips on Taffarus.';
    } else if (route.name === 'offline') {
      title = 'Offline Downloads · Taffarus';
    } else if (route.name === 'halqah') {
      title = route.code ? `Halqah #${route.code} · Live Listening Room · Taffarus` : 'Taffarus Halqah · Live Synced Rooms';
    } else if (route.name === 'blend') {
      title = 'Taffarus Blend · Shared Spiritual Taste Mix';
    } else if (route.name === 'recap') {
      title = 'Taffarus Reflection Recap · Your Journey';
    } else if (route.name === 'studio') {
      title = 'Taffarus Scholar & Creator Studio';
    } else if (route.name === 'download') {
      title = 'Download Taffarus — Android, iOS, Windows, macOS & Linux';
      desc = 'Download Taffarus native apps for Android, iPhone, iPad, Windows, macOS, and Linux.';
    } else if (route.name === 'tool') {
      const toolMeta = {
        salah: {
          title: 'Salah Times & Qibla · Taffarus',
          desc: 'Accurate Hanafi and Shafi’i daily prayer times and Qibla direction on Taffarus.',
        },
        qibla: {
          title: 'Qibla Compass · Taffarus',
          desc: 'Exact Great-Circle Qibla direction from anywhere worldwide on Taffarus.',
        },
        tasbih: {
          title: 'Digital Tasbih · Taffarus',
          desc: 'Distraction-free Zikr and Durood Shareef counter on Taffarus.',
        },
        hijri: {
          title: 'Hijri Calendar & Islamic Events · Taffarus',
          desc: 'Hijri calendar dates and notable Ahl-us-Sunnah Islamic occasions on Taffarus.',
        },
      }[route.tool];
      title = toolMeta.title;
      desc = toolMeta.desc;
    } else if (route.name === 'import') {
      title = 'Import from Spotify & YouTube · Taffarus';
      desc = 'Migrate your playlists or favorite Sunni Qaris and scholars into Taffarus in 15 seconds — no login required.';
    } else if (route.name === 'settings') {
      title = 'Settings · Taffarus';
      desc = 'Manage Taffarus library backups, feed preferences, and offline settings.';
    } else if (route.name === 'legal') {
      const legalMeta = {
        about: {
          title: 'About Taffarus · ZainAxes',
          desc: 'Taffarus by ZainAxes — free, ad-free Ahl-us-Sunnah Islamic audio and classical PDF books.',
        },
        privacy: {
          title: 'Privacy Policy · Taffarus',
          desc: 'How Taffarus handles user data: zero ads, local device storage, and transparent privacy practices.',
        },
        terms: {
          title: 'Terms & Conditions · Taffarus',
          desc: 'Terms of use for Taffarus. All licenses belong to respective owners; no third-party media is hosted.',
        },
        dmca: {
          title: 'Copyright, Licensing & Removal · Taffarus',
          desc: 'Rights-holder copyright notices and content removal requests via report@zainaxes.com.',
        },
        contact: {
          title: 'Contact · Taffarus',
          desc: 'Contact ZainAxes at contact@zainaxes.com or report content to report@zainaxes.com.',
        },
      }[route.page];
      title = legalMeta.title;
      desc = legalMeta.desc;
    }

    if (playback.isPlaying && playback.currentTrack) {
      document.title = `▶ ${playback.currentTrack.title} · Taffarus`;
    } else {
      document.title = title;
    }

    const metaDesc = document.querySelector('meta[name="description"]');
    if (metaDesc) {
      metaDesc.setAttribute('content', desc);
    }

    const ogTitle = document.querySelector('meta[property="og:title"]');
    if (ogTitle) ogTitle.setAttribute('content', title);
    const ogDesc = document.querySelector('meta[property="og:description"]');
    if (ogDesc) ogDesc.setAttribute('content', desc);
  }, [
    router.route,
    router.path,
    activeBook,
    catalog?.tracks,
    catalog?.reciters,
    catalog?.authors,
    playback.isPlaying,
    playback.currentTrack,
  ]);

  const renderMainRoute = () => {
    const { route } = router;
    switch (route.name) {
      case 'home':
        return (
          <HomeScreen
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'explore':
        return (
          <ExploreScreen
            mode={route.mode}
            moodSlug={route.moodSlug}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'release':
        return (
          <ReleaseScreen
            releaseSlug={route.slug}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'search':
        return (
          <SearchScreen
            query={route.query}
            onQueryChange={handleSearchChange}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'category':
        return (
          <CategoryScreen
            slug={route.slug}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'scholars':
        return <ScholarsScreen onNavigate={router.navigate} />;
      case 'scholar':
        return (
          <ReciterScreen
            reciterSlug={route.slug}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'collection':
        return (
          <CollectionScreen
            mode="collection"
            slugOrId={route.slug}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'playlist':
        return (
          <CollectionScreen
            mode="playlist"
            slugOrId={route.id}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'track':
        return (
          <CollectionScreen
            mode="track"
            slugOrId={route.slug}
            startSec={route.startSec}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'books':
        return (
          <BooksScreen
            initialSubject={route.subject}
            onNavigate={router.navigate}
          />
        );
      case 'book':
        if (activeBook) {
          return (
            <BookReaderScreen
              book={activeBook}
              onBack={() => router.navigate('/books')}
            />
          );
        }
        if (loadingRemoteBook || isCatalogLoading) {
          if (Platform.OS === 'web') {
            return (
              <div style={{ minHeight: '100%', backgroundColor: ENCORE.bgBase, padding: isDesktop ? 24 : 16 }}>
                <div className="encore-skeleton" style={{ width: 140, height: 18, borderRadius: 4, marginBottom: 16 }} />
                <div className="encore-skeleton" style={{ width: '100%', height: 420, borderRadius: 8 }} />
              </div>
            );
          }
          return (
            <View style={{ flex: 1, backgroundColor: ENCORE.bgBase, padding: 24 }}>
              <Text style={{ color: ENCORE.textSecondary }}>Loading book...</Text>
            </View>
          );
        }
        if (Platform.OS === 'web') {
          return (
            <div
              style={{
                minHeight: '100%',
                backgroundColor: ENCORE.bgBase,
                padding: 32,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 14,
              }}
            >
              <div style={{ color: ENCORE.textPrimary, fontSize: 20, fontWeight: 700 }}>
                Book not found
              </div>
              <div style={{ color: ENCORE.textSecondary, fontSize: 14 }}>
                This book link could not be found in the verified Books library.
              </div>
              <button
                type="button"
                onClick={() => router.navigate('/books')}
                style={{
                  height: 36,
                  padding: '0 18px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: ENCORE.textPrimary,
                  color: ENCORE.bgBlack,
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Browse Books
              </button>
            </div>
          );
        }
        return (
          <BooksScreen
            onNavigate={router.navigate}
          />
        );
      case 'library':
        return (
          <LibraryScreen
            initialTab={route.tab || 'all'}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'user_collection':
        return (
          <UserCollectionScreen
            section={route.section}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'profile':
        return <ProfilePage onNavigate={router.navigate} />;
      case 'courses':
        return <CoursesComingSoonPage onNavigate={router.navigate} />;
      case 'upload':
        return <UploadPage onNavigate={router.navigate} />;
      case 'creator_guidelines':
        return <CreatorGuidelinesScreen onNavigate={router.navigate} />;
      case 'user_profile':
        return (
          <UserProfileScreen
            handle={route.handle}
            onNavigate={router.navigate}
          />
        );
      case 'offline':
        return (
          <LibraryScreen
            initialTab="offline"
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'tool': {
        const handleToolBack = () =>
          router.canGoBack ? router.goBack() : router.navigate('/library');
        if (route.tool === 'salah' || route.tool === 'qibla') {
          return (
            <SalahScreen
              initialSection={route.tool === 'qibla' ? 'qibla' : 'times'}
              onBack={handleToolBack}
            />
          );
        }
        if (route.tool === 'tasbih') {
          return <TasbihScreen onBack={handleToolBack} />;
        }
        return (
          <HijriScreen
            onBack={handleToolBack}
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      }
      case 'halqah':
        return <HalqahRoom roomCode={route.code} onNavigate={router.navigate} />;
      case 'blend':
        return <BlendView inviteToken={route.token} onNavigate={router.navigate} />;
      case 'recap':
        return <RecapStories initialPeriod={route.period} onNavigate={router.navigate} />;
      case 'studio':
        return <CreatorStudio onNavigate={router.navigate} />;
      case 'download':
        return <DownloadPage onNavigate={router.navigate} />;
      case 'admin_mlops':
        return <AdminMLOpsDashboard onNavigate={router.navigate} />;
      case 'tadabbur':
        if (!isTadabburEnabled()) {
          return (
            <NotFoundScreen
              attemptedPath={router.path}
              onNavigate={router.navigate}
            />
          );
        }
        return (
          <LawaihTadabburRoute
            subPath={route.subPath}
            onNavigate={router.navigate}
            onGoBack={router.goBack}
          />
        );
      case 'legal':
        if (route.page === 'about') {
          return <AboutPage onNavigate={router.navigate} />;
        }
        return (
          <LegalPageScreen
            page={route.page}
            onNavigate={router.navigate}
          />
        );
      case 'import':
      case 'settings':
        return (
          <HomeScreen
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
      case 'notfound':
        return (
          <NotFoundScreen
            attemptedPath={route.path}
            onNavigate={router.navigate}
          />
        );
      default:
        return (
          <HomeScreen
            onNavigate={router.navigate}
            onOpenMenu={handleOpenMenu}
          />
        );
    }
  };

  const showRightPanel = isDesktop && rightPanelOpen && (canDockRightPanel || rightPanelTouched);
  const isRightPanelOverlay = showRightPanel && !canDockRightPanel;

  // WEB SHELL (Desktop 4-Region & Mobile Touch Shell + Editorial Landing + Creators Portal)
  if (Platform.OS === 'web') {
    const webPlayerHome = '/';

    if (router.route.name === 'landing') {
      return (
        <React.Suspense
          fallback={<div style={{ minHeight: '100dvh', backgroundColor: ENCORE.bgBlack }} />}
        >
          <CreatorLandingScreen
            isSignedIn={false}
            page={router.route.page}
            onNavigateCreator={router.navigate}
          />
        </React.Suspense>
      );
    }

    if (router.route.name === 'embed_track') {
      return <EmbedTrackPage trackId={router.route.id} />;
    }

    if (router.route.name === 'mobile_auth_return') {
      return <MobileAuthReturnPage />;
    }

    if (router.route.name === 'creators') {
      return (
        <React.Suspense
          fallback={<div style={{ minHeight: '100dvh', backgroundColor: ENCORE.bgBlack }} />}
        >
          <CreatorPortalApp
            subPath={router.route.subPath}
            onNavigateAppPath={router.navigate}
          />
        </React.Suspense>
      );
    }

    const isTadabburRoute = router.route.name === 'tadabbur' && isTadabburEnabled();
    const mobileTabActive = (tab: 'home' | 'explore' | 'lamhat' | 'search' | 'library') => {
      if (tab === 'home') return router.route.name === 'home';
      if (tab === 'explore') {
        return router.route.name === 'explore' || router.route.name === 'release' || isTadabburRoute;
      }
      if (tab === 'lamhat') return router.route.name === 'lamhat';
      if (tab === 'search') return router.route.name === 'search';
      return (
        router.route.name === 'library' ||
        router.route.name === 'offline' ||
        router.route.name === 'playlist' ||
        router.route.name === 'tool' ||
        router.route.name === 'books' ||
        router.route.name === 'book'
      );
    };

    return (
      <div
        style={{
          height: '100dvh',
          width: '100%',
          backgroundColor: ENCORE.bgBlack,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          position: 'relative',
        }}
      >
        {/* Shared Playlist Banner (if opened via deep link) */}
        {sharedPlaylist && sharedTracks.length > 0 ? (
          <div
            style={{
              backgroundColor: ENCORE.accentGreen,
              color: LAWAIH_TOKENS.bgVoid,
              padding: '8px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
              flexShrink: 0,
            }}
          >
            <span style={{ fontSize: 13, fontWeight: 700 }}>
              Shared Playlist: {sharedPlaylist.name} ({sharedTracks.length} tracks)
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={() => {
                  playTrack(sharedTracks[0], sharedTracks);
                  dismissSharedPlaylist();
                }}
                style={{
                  backgroundColor: '#000',
                  color: LAWAIH_TOKENS.textPrimary,
                  border: 'none',
                  borderRadius: 9999,
                  padding: '4px 12px',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Play
              </button>
              <button
                type="button"
                onClick={async () => {
                  const pl = await createPlaylist(
                    sharedPlaylist.name,
                    undefined,
                    sharedTracks.map((t) => t.id)
                  );
                  dismissSharedPlaylist();
                  router.navigate(`/playlist/${encodeURIComponent(pl.id)}`);
                }}
                style={{
                  backgroundColor: 'rgba(0,0,0,0.16)',
                  color: '#000',
                  border: 'none',
                  borderRadius: 9999,
                  padding: '4px 12px',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Save
              </button>
              <button
                type="button"
                aria-label="Dismiss"
                onClick={dismissSharedPlaylist}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  display: 'flex',
                }}
              >
                <Ionicons name="close" size={18} color="#000" />
              </button>
            </div>
          </div>
        ) : null}

        {/* Region 1: Desktop Global Top Bar OR Mobile Top Bar */}
        {isDesktop ? (
          <GlobalTopBar
            isHome={router.route.name === 'home'}
            isExplore={router.route.name === 'explore' || router.route.name === 'release'}
            isLamhat={router.route.name === 'lamhat'}
            searchQuery={searchQuery}
            canGoBack={router.canGoBack}
            canGoForward={router.canGoForward}
            onGoHome={() => router.navigate(webPlayerHome)}
            onOpenExplore={() => router.navigate('/explore')}
            onGoBack={router.goBack}
            onGoForward={router.goForward}
            onSearchChange={handleSearchChange}
            onOpenBrowse={() => router.navigate('/search')}
            onOpenLamhat={() => router.navigate('/clips')}
            onOpenSettings={openSettings}
            onOpenCompanionTools={() => setCompanionDrawerOpen(true)}
            onOpenLawaihPlus={() => setPlusModalOpen(true)}
            onNavigate={router.navigate}
            onInstallApp={handleInstallApp}
            isInstalled={pwa.isInstalled}
            searchInputRef={searchInputRef}
            profileMenuOpen={activePopover === 'profile'}
            onToggleProfileMenu={() =>
              setActivePopover((prev) => (prev === 'profile' ? null : 'profile'))
            }
            onClosePopover={() => setActivePopover(null)}
          />
        ) : (
          <header
            style={{
              paddingTop: 'env(safe-area-inset-top, var(--sat))',
              backgroundColor: 'rgba(20, 20, 22, 0.96)',
              backdropFilter: 'blur(12px)',
              WebkitBackdropFilter: 'blur(12px)',
              display: 'flex',
              flexDirection: 'column',
              flexShrink: 0,
              borderBottom: '1px solid rgba(255, 255, 255, 0.05)',
            }}
          >
            {/* Compact Top Row: Brand left, Search + Voice + Settings right */}
            <div
              style={{
                height: 48,
                paddingLeft: 'max(14px, env(safe-area-inset-left))',
                paddingRight: 'max(8px, env(safe-area-inset-right))',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <button
                type="button"
                aria-label="Taffarus Home"
                onClick={() => router.navigate('/')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  flexShrink: 0,
                  cursor: 'pointer',
                }}
              >
                <LawaihMarkSvg size={30} />
                <span
                  style={{
                    color: ENCORE.textPrimary,
                    fontSize: 18,
                    fontWeight: 800,
                    letterSpacing: '-0.02em',
                  }}
                >
                  Taffarus
                </span>
              </button>

              <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
                <button
                  type="button"
                  aria-label="Search"
                  onClick={() => router.navigate('/search?focus=1')}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    border: 'none',
                    background: 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Ionicons name="search-outline" size={21} color={ENCORE.textPrimary} />
                </button>
                <button
                  type="button"
                  aria-label="Voice Search"
                  onClick={() => router.navigate('/search?voice=1')}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    border: 'none',
                    background: 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Ionicons name="mic-outline" size={20} color={ENCORE.textPrimary} />
                </button>
                <button
                  type="button"
                  aria-label="Settings"
                  onClick={openSettings}
                  style={{
                    width: 40,
                    height: 40,
                    borderRadius: '50%',
                    border: 'none',
                    background: 'transparent',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                  }}
                >
                  <Ionicons name="settings-outline" size={20} color={ENCORE.textPrimary} />
                </button>
              </div>
            </div>

            {/* Full-Width Edge-to-Edge Category Strip on Category / Books pages (Home renders its own sticky strip directly below) */}
            {router.route.name === 'category' || router.route.name === 'books' ? (
              <div
                className="encore-no-scrollbar"
                style={{
                  display: 'flex',
                  flexWrap: 'nowrap',
                  alignItems: 'center',
                  gap: 8,
                  overflowX: 'auto',
                  padding: '4px 16px 10px',
                }}
              >
                {MOBILE_TOP_CHIPS.map((chip) => {
                  const targetPath = chip.path === '/' ? webPlayerHome : chip.path;
                  const active = router.path === targetPath;
                  return (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => router.navigate(targetPath)}
                      style={{
                        height: 36,
                        padding: '0 14px',
                        borderRadius: 9999,
                        border: active
                          ? '1px solid #E5E5E7'
                          : '1px solid rgba(229, 229, 231, 0.12)',
                        backgroundColor: active ? '#E5E5E7' : '#1C1D20',
                        color: active ? LAWAIH_TOKENS.bgVoid : '#E5E5E7',
                        fontSize: 13,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        cursor: 'pointer',
                      }}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </header>
        )}

        {/* Region 2: TIDAL Minimalist Sidebar + Main Matte-Black Canvas */}
        <div
          style={{
            flex: 1,
            minHeight: 0,
            display: 'flex',
            flexDirection: 'row',
            gap: 0,
            padding: 0,
            overflow: 'hidden',
          }}
        >
          {isDesktop ? (
            <Sidebar
              currentPath={router.path}
              onNavigate={router.navigate}
            />
          ) : null}

          <main
            ref={mainStageRef}
            style={{
              flex: 1,
              minWidth: 0,
              minHeight: 0,
              backgroundColor: LAWAIH_TOKENS.bgCanvas,
              borderRadius: 0,
              overflowY:
                isTadabburRoute || (isDesktop && lyricsOpen && playback.currentTrack)
                  ? 'hidden'
                  : 'auto',
              overflowX: 'hidden',
              position: 'relative',
              display:
                isTadabburRoute || (isDesktop && lyricsOpen && playback.currentTrack)
                  ? 'flex'
                  : 'block',
              flexDirection: 'column',
              paddingBottom: isTadabburRoute && !isDesktop ? 'calc(60px + var(--sab, 0px))' : 0,
              boxSizing: 'border-box',
            }}
          >
            {isDesktop && lyricsOpen && playback.currentTrack ? (
              <LyricsView onClose={() => setLyricsOpen(false)} />
            ) : (
              <>
                <React.Suspense
                  fallback={
                    <div
                      style={{
                        minHeight: '60vh',
                        backgroundColor: ENCORE.bgBase,
                        padding: isDesktop ? 24 : 16,
                      }}
                    >
                      <div className="encore-skeleton" style={{ width: 180, height: 20, borderRadius: 4, marginBottom: 16 }} />
                      <div className="encore-skeleton" style={{ width: '100%', height: 220, borderRadius: 8 }} />
                    </div>
                  }
                >
                  {renderMainRoute()}
                </React.Suspense>
                {router.route.name !== 'lamhat' &&
                router.route.name !== 'book' &&
                router.route.name !== 'tadabbur' ? (
                  <AppFooter onNavigate={router.navigate} />
                ) : null}
              </>
            )}
          </main>

          {showRightPanel && !isRightPanelOverlay ? (
            <RightNowPlayingPanel
              mode={rightPanelMode}
              onChangeMode={setRightPanelMode}
              onClose={() => {
                setRightPanelTouched(true);
                setRightPanelOpen(false);
              }}
              onNavigate={router.navigate}
              onOpenMushaf={() => {
                if (isDesktop && playback.currentTrack) {
                  setLyricsOpen(true);
                } else {
                  setMushafModalVisible(true);
                }
              }}
            />
          ) : null}
        </div>

        {/* Overlay Slide-Over Now Playing Drawer on < 1280px desktop widths to prevent center squish */}
        {isRightPanelOverlay ? (
          <div
            onClick={() => {
              setRightPanelTouched(true);
              setRightPanelOpen(false);
            }}
            style={{
              position: 'fixed',
              top: 64,
              left: 0,
              right: 0,
              bottom: 72,
              backgroundColor: 'rgba(15, 17, 18, 0.62)',
              zIndex: Z_INDEX.DRAWER_PANEL,
              display: 'flex',
              justifyContent: 'flex-end',
              padding: '0 8px 8px 0',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{ height: '100%', display: 'flex' }}
            >
              <RightNowPlayingPanel
                mode={rightPanelMode}
                isOverlay
                onChangeMode={setRightPanelMode}
                onClose={() => {
                  setRightPanelTouched(true);
                  setRightPanelOpen(false);
                }}
                onNavigate={(p) => {
                  setRightPanelTouched(true);
                  setRightPanelOpen(false);
                  router.navigate(p);
                }}
                onOpenMushaf={() => {
                  setRightPanelTouched(true);
                  setRightPanelOpen(false);
                  if (isDesktop && playback.currentTrack) {
                    setLyricsOpen(true);
                  } else {
                    setMushafModalVisible(true);
                  }
                }}
              />
            </div>
          </div>
        ) : null}

        {/* Region 3: Persistent Audio Player Bar (hidden while viewing /clips for exclusive audio handoff) */}
        {router.route.name !== 'lamhat' ? (
          <EncorePlayerBar
            rightPanelOpen={showRightPanel}
            rightPanelMode={rightPanelMode}
            lyricsOpen={isDesktop && lyricsOpen && Boolean(playback.currentTrack)}
            keyboardOpen={keyboardOpen}
            hideMobileMini={false}
            onToggleRightPanel={handleToggleRightPanel}
            onToggleLyrics={() => {
              if (!playback.currentTrack) return;
              if (isDesktop) {
                setLyricsOpen((v) => !v);
              } else {
                setFullPlayerVisible(true);
              }
            }}
            onOpenFullPlayer={() => {
              if (!playback.currentTrack) return;
              setFullPlayerVisible(true);
            }}
            onOpenMushaf={() => setMushafModalVisible(true)}
            onNavigate={router.navigate}
            connectOpen={connectOpen}
            onToggleConnect={() => setConnectOpen((v) => !v)}
            onOpenDriveMode={() => setDriveModeOpen(true)}
          />
        ) : null}

        {/* Mobile Bottom Tab Bar (Home | Lamhat | Search | Library — hidden when keyboard opens) */}
        {!isDesktop && !keyboardOpen ? (
          <nav
            aria-label="Primary navigation"
            style={{
              position: 'fixed',
              left: 0,
              right: 0,
              bottom: 0,
              height: 'calc(60px + var(--sab))',
              paddingBottom: 'var(--sab)',
              background:
                'linear-gradient(180deg, rgba(20, 20, 22, 0.98) 0%, #0F1112 100%)',
              borderTop: '1px solid rgba(229, 229, 231, 0.08)',
              display: 'grid',
              gridTemplateColumns: 'repeat(5, 1fr)',
              alignItems: 'center',
              zIndex: Z_INDEX.PLAYER_BAR,
            }}
          >
            {(
              [
                {
                  key: 'home',
                  label: 'Home',
                  path: webPlayerHome,
                  icon: 'home-outline' as const,
                  iconActive: 'home' as const,
                },
                {
                  key: 'explore',
                  label: 'Explore',
                  path: '/explore',
                  icon: 'compass-outline' as const,
                  iconActive: 'compass' as const,
                },
                {
                  key: 'lamhat',
                  label: 'Clips',
                  path: '/clips',
                  icon: 'play-circle-outline' as const,
                  iconActive: 'play-circle' as const,
                },
                {
                  key: 'search',
                  label: 'Search',
                  path: '/search',
                  icon: 'search-outline' as const,
                  iconActive: 'search' as const,
                },
                {
                  key: 'library',
                  label: 'Library',
                  path: '/library',
                  icon: 'library-outline' as const,
                  iconActive: 'library' as const,
                },
              ] as const
            ).map((tab) => {
              const active = mobileTabActive(tab.key);
              return (
                <button
                  key={tab.key}
                  type="button"
                  onMouseEnter={() => {
                    if (tab.key === 'lamhat') import('./LamhatPlayer').catch(() => {});
                  }}
                  onTouchStart={() => {
                    if (tab.key === 'lamhat') import('./LamhatPlayer').catch(() => {});
                  }}
                  onClick={() => router.navigate(tab.path)}
                  style={{
                    height: 60,
                    background: 'transparent',
                    border: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 3,
                    cursor: 'pointer',
                    color: active ? ENCORE.textPrimary : ENCORE.textSecondary,
                  }}
                >
                  <Ionicons
                    name={active ? tab.iconActive : tab.icon}
                    size={22}
                    color={active ? ENCORE.textPrimary : ENCORE.textSecondary}
                  />
                  <span style={{ fontSize: 11, fontWeight: active ? 700 : 500 }}>
                    {tab.label}
                  </span>
                </button>
              );
            })}
          </nav>
        ) : null}

        {/* Global Background Clip Export Mini-Toast (visible across all pages) */}
        {exportJobs.length > 0 ? (
          <div
            style={{
              position: 'fixed',
              right: 16,
              bottom: isDesktop ? 86 : 'calc(72px + var(--sab))',
              zIndex: Z_INDEX.PLAYER_BAR + 5,
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              maxWidth: 320,
            }}
          >
            {exportJobs.slice(-2).map((job) => (
              <div
                key={job.clipId}
                style={{
                  backgroundColor: '#1C1D20',
                  border: '1px solid rgba(52,136,136,0.45)',
                  borderRadius: 12,
                  padding: '10px 14px',
                  boxShadow: '0 12px 32px rgba(0,0,0,0.55)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 6,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: '#E5E5E7' }}>
                    {job.status === 'ready'
                      ? job.savedNativePath
                        ? `Saved to ${job.savedNativePath}`
                        : 'Clip ready'
                      : job.status === 'error'
                      ? `Export error: ${job.error || 'failed'}`
                      : `Preparing Clip (${Math.round(job.progress * 100)}%)…`}
                  </span>
                  {job.status === 'ready' ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      {job.blob && job.filename && !job.savedNativePath ? (
                        <button
                          type="button"
                          onClick={async () => {
                            const mod = await import('../utils/lamhatVideoExporter');
                            mod.triggerVideoDownload(job.blob!, job.filename!);
                            dismissExportJob(job.clipId);
                          }}
                          style={{
                            border: 'none',
                            borderRadius: 9999,
                            backgroundColor: '#348888',
                            color: '#FFFFFF',
                            fontSize: 11,
                            fontWeight: 700,
                            padding: '4px 10px',
                            cursor: 'pointer',
                          }}
                        >
                          Save
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => dismissExportJob(job.clipId)}
                        style={{
                          border: 'none',
                          background: 'transparent',
                          color: '#8E9696',
                          fontSize: 11,
                          cursor: 'pointer',
                        }}
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : job.status === 'error' ? (
                    <button
                      type="button"
                      onClick={() => dismissExportJob(job.clipId)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#8E9696',
                        fontSize: 11,
                        cursor: 'pointer',
                      }}
                    >
                      Close
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => cancelExportJob(job.clipId)}
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: '#8E9696',
                        fontSize: 11,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                  )}
                </div>
                {job.status !== 'ready' && job.status !== 'error' ? (
                  <div style={{ height: 3, borderRadius: 9999, backgroundColor: '#141416', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${Math.max(5, Math.round(job.progress * 100))}%`,
                        height: '100%',
                        backgroundColor: '#348888',
                        transition: 'width 150ms linear',
                      }}
                    />
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        ) : null}

        {/* Synced Mushaf Modal Overlay */}
        {mushafModalVisible && playback.currentTrack ? (
          <div
            onClick={() => setMushafModalVisible(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: Z_INDEX.MODAL_CONTENT,
              backgroundColor: 'rgba(15, 17, 18, 0.74)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 640,
                maxHeight: '84dvh',
                overflowY: 'auto',
                backgroundColor: ENCORE.bgCardSolid,
                borderRadius: 12,
                padding: 20,
                border: `1px solid ${ENCORE.borderSubtle}`,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 12,
                }}
              >
                <span style={{ color: ENCORE.textPrimary, fontSize: 16, fontWeight: 700 }}>
                  Synced Mushaf · {playback.currentTrack.title}
                </span>
                <button
                  type="button"
                  aria-label="Close Synced Mushaf"
                  onClick={() => setMushafModalVisible(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 6,
                  }}
                >
                  <Ionicons name="close" size={20} color={ENCORE.textPrimary} />
                </button>
              </div>
              <SyncedMushafSheet
                track={playback.currentTrack}
                positionMillis={playback.positionMillis}
                durationMillis={playback.durationMillis}
                onSeekTo={seekTo}
                onShareAyah={(quote) => {
                  if (navigator.clipboard) {
                    navigator.clipboard.writeText(quote).catch(() => {});
                    showToast('Ayah copied to clipboard');
                  }
                }}
              />
            </div>
          </div>
        ) : null}

        {/* Global Overlays */}
        <ContextMenuModal
          track={contextMenu?.track || null}
          coords={contextMenu?.coords || null}
          source="row"
          onClose={() => setContextMenu(null)}
          onNavigate={router.navigate}
          onToggleQueue={() => handleToggleRightPanel('queue')}
          onOpenCarMode={() => setDriveModeOpen(true)}
          onOpenConnect={() => setConnectOpen((v) => !v)}
        />
        <SaveToPlaylistModal />
        <QualityPickerSheet />
        <ReportModal />
        <SettingsModal
          onNavigate={router.navigate}
          onAfterClose={() => {
            if (router.route.name === 'settings') {
              if (router.canGoBack) router.goBack();
              else router.replace('/');
            }
          }}
        />
        <NowPlayingModal
          visible={fullPlayerVisible}
          onClose={() => setFullPlayerVisible(false)}
          onNavigate={router.navigate}
        />
        {onboardingOpen &&
        !shouldSuppressAutoOnboarding(
          router.route.name,
          typeof navigator !== 'undefined' ? navigator.userAgent : ''
        ) ? (
          <OnboardingFlow onNavigate={router.navigate} />
        ) : null}
        {router.route.name === 'lamhat' ? (
          <React.Suspense
            fallback={
              <div
                style={{
                  position: 'fixed',
                  inset: 0,
                  zIndex: Z_INDEX.DRAWER_PANEL,
                  backgroundColor: '#0A0B0C',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#E5E5E7',
                  fontSize: 14,
                  fontWeight: 600,
                }}
              >
                Loading Clips…
              </div>
            }
          >
            <LamhatPlayer
              seedTrackId={router.route.clipId}
              manageMainAudioInShell
              onNavigate={router.navigate}
              onClose={() => (router.canGoBack ? router.goBack() : router.navigate(webPlayerHome))}
              onHandoffToFullTrack={(track, ms, _openMushaf) => {
                if (lamhatSavedMainRef.current) {
                  lamhatSavedMainRef.current.promotedFullTrack = true;
                }
                const targetId = track.source_track_id || track.id;
                const sec = Math.max(0, Math.floor(ms / 1000));
                router.navigate(`/track/${encodeURIComponent(targetId)}${sec > 0 ? `?t=${sec}` : ''}`);
              }}
            />
          </React.Suspense>
        ) : null}

        {/* Phase 4: Taffarus Connect Device Picker & Car / Drive Mode */}
        <DevicePickerPopover
          open={connectOpen}
          onClose={() => setConnectOpen(false)}
          onOpenDriveMode={() => setDriveModeOpen(true)}
          onShowToast={showToast}
        />
        <DriveModeOverlay
          visible={driveModeOpen}
          onClose={() => setDriveModeOpen(false)}
        />
        <LawaihPlusModal
          visible={plusModalOpen}
          onClose={() => setPlusModalOpen(false)}
          onShowToast={showToast}
        />
        {router.route.name === 'import' ? (
          <React.Suspense fallback={null}>
            <MigrationImporter
              visible
              onClose={() => {
                if (router.canGoBack) router.goBack();
                else router.replace('/');
              }}
              onComplete={({ playlistId }) => {
                if (playlistId) {
                  router.navigate(`/playlist/${encodeURIComponent(playlistId)}`);
                } else {
                  router.navigate('/library');
                }
              }}
            />
          </React.Suspense>
        ) : null}

        {/* Desktop Keyboard Shortcuts Overlay (?) */}
        {shortcutsModalVisible ? (
          <div
            onClick={() => setShortcutsModalVisible(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: Z_INDEX.MODAL_CONTENT,
              backgroundColor: 'rgba(15, 17, 18, 0.74)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 420,
                backgroundColor: ENCORE.bgCardSolid,
                borderRadius: 12,
                padding: 24,
                border: `1px solid ${ENCORE.borderSubtle}`,
              }}
            >
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  marginBottom: 16,
                }}
              >
                <span style={{ color: ENCORE.textPrimary, fontSize: 18, fontWeight: 700 }}>
                  Keyboard Shortcuts
                </span>
                <button
                  type="button"
                  aria-label="Close shortcuts"
                  onClick={() => setShortcutsModalVisible(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    cursor: 'pointer',
                    padding: 4,
                    display: 'flex',
                  }}
                >
                  <Ionicons name="close" size={20} color={ENCORE.textPrimary} />
                </button>
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {[
                  { keys: 'Space', label: 'Play / Pause' },
                  { keys: '← / →', label: 'Seek -10s / +10s (or flip book page)' },
                  { keys: 'Shift + ← / →', label: 'Previous / Next track' },
                  { keys: 'M', label: 'Mute / Unmute' },
                  { keys: 'L', label: 'Toggle Lyrics & Synced Mushaf' },
                  { keys: '/', label: 'Focus Global Search' },
                  { keys: 'B / + / −', label: 'Bookmark & Zoom in Book Reader' },
                  { keys: '?', label: 'Show / Hide Shortcuts' },
                ].map((row) => (
                  <div
                    key={row.keys}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                    }}
                  >
                    <span style={{ color: ENCORE.textSecondary, fontSize: 13.5 }}>
                      {row.label}
                    </span>
                    <kbd
                      style={{
                        backgroundColor: ENCORE.bgElevated,
                        color: ENCORE.textPrimary,
                        border: `1px solid ${ENCORE.borderSubtle}`,
                        borderRadius: 6,
                        padding: '3px 8px',
                        fontSize: 12,
                        fontWeight: 700,
                        fontFamily: 'inherit',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {row.keys}
                    </kbd>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}

        {/* Guided iOS Safari PWA Install Modal */}
        {iosInstallModalOpen ? (
          <div
            onClick={() => setIosInstallModalOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              zIndex: Z_INDEX.MODAL_CONTENT,
              backgroundColor: 'rgba(15, 17, 18, 0.74)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: 16,
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: '100%',
                maxWidth: 380,
                backgroundColor: ENCORE.bgCardSolid,
                borderRadius: 12,
                padding: 24,
                border: `1px solid ${ENCORE.borderSubtle}`,
              }}
            >
              <div style={{ color: ENCORE.textPrimary, fontSize: 18, fontWeight: 700, marginBottom: 10 }}>
                Install Taffarus on iPhone / iPad
              </div>
              <div style={{ color: ENCORE.textSecondary, fontSize: 14, lineHeight: 1.65 }}>
                1. Tap the <strong style={{ color: ENCORE.textPrimary }}>Share</strong> button in Safari&apos;s toolbar.
                <br />
                2. Scroll down and tap <strong style={{ color: ENCORE.textPrimary }}>Add to Home Screen</strong>.
                <br />
                3. Open Taffarus anytime for full-screen and offline listening.
              </div>
              <button
                type="button"
                onClick={() => setIosInstallModalOpen(false)}
                style={{
                  marginTop: 18,
                  width: '100%',
                  height: 40,
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: ENCORE.accentPrimary,
                  color: '#FFFFFF',
                  fontSize: 14,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Got it
              </button>
            </div>
          </div>
        ) : null}

        {/* Offline Connectivity Pill — shown ONLY when truly offline (never online, never overlapping /lamhat) */}
        {(isEffectivelyOffline || isPlayingOfflineTrack) &&
        !offlineToastDismissed &&
        router.route.name !== 'lamhat' ? (
          <div
            role="status"
            aria-live="polite"
            style={{
              position: 'fixed',
              left: isDesktop ? 296 : 14,
              bottom: isDesktop ? 'calc(var(--player-bar-h, 72px) + 16px)' : 'calc(132px + var(--sab))',
              maxWidth: 'calc(100vw - 28px)',
              backgroundColor: LAWAIH_TOKENS.bgEditorial,
              border: '1px solid rgba(52, 136, 136, 0.4)',
              color: LAWAIH_TOKENS.textPrimary,
              padding: '7px 10px 7px 13px',
              borderRadius: 9999,
              fontSize: 12.5,
              fontWeight: 600,
              zIndex: Z_INDEX.TOAST,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              boxShadow: '0 8px 20px rgba(0, 0, 0, 0.45)',
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                backgroundColor: LAWAIH_TOKENS.accentPrimary,
                flexShrink: 0,
              }}
            />
            <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {isPlayingOfflineTrack
                ? 'Offline Mode • Playing from Your Library'
                : 'Offline Mode • Saved Library Available'}
            </span>
            <button
              type="button"
              aria-label="Dismiss offline notice"
              onClick={() => setOfflineToastDismissed(true)}
              style={{
                background: 'transparent',
                border: 'none',
                color: '#A7B8B8',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: 2,
                marginLeft: 2,
                flexShrink: 0,
              }}
            >
              <Ionicons name="close" size={14} color="currentColor" />
            </button>
          </div>
        ) : null}

        {/* Companion Tools Slide-Over Drawer (Salah & Qibla, Digital Tasbih, Hijri Calendar) */}
        {companionDrawerOpen ? (
          <div
            role="dialog"
            aria-label="Companion Tools"
            onClick={() => setCompanionDrawerOpen(false)}
            style={{
              position: 'fixed',
              inset: 0,
              backgroundColor: 'rgba(15, 17, 18, 0.65)',
              zIndex: Z_INDEX.DRAWER_PANEL,
              display: 'flex',
              justifyContent: 'flex-end',
            }}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              style={{
                width: 'min(480px, 100vw)',
                height: '100%',
                backgroundColor: ENCORE.bgBase,
                borderLeft: `1px solid ${ENCORE.borderSubtle}`,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  padding: '14px 16px',
                  borderBottom: `1px solid ${ENCORE.borderSubtle}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', gap: 6 }}>
                  {(
                    [
                      { key: 'salah', label: 'Salah & Qibla' },
                      { key: 'tasbih', label: 'Tasbih' },
                      { key: 'hijri', label: 'Hijri' },
                    ] as const
                  ).map((t) => (
                    <button
                      key={t.key}
                      type="button"
                      onClick={() => setCompanionTab(t.key)}
                      style={{
                        height: 32,
                        padding: '0 12px',
                        borderRadius: 9999,
                        border: 'none',
                        backgroundColor: companionTab === t.key ? '#FFFFFF' : ENCORE.bgChip,
                        color: companionTab === t.key ? LAWAIH_TOKENS.bgVoid : ENCORE.textPrimary,
                        fontSize: 12.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  aria-label="Close companion tools"
                  onClick={() => setCompanionDrawerOpen(false)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: ENCORE.textSecondary,
                    cursor: 'pointer',
                    padding: 4,
                  }}
                >
                  <Ionicons name="close" size={20} color="currentColor" />
                </button>
              </div>
              <div style={{ flex: 1, overflowY: 'auto' }}>
                {companionTab === 'salah' ? (
                  <SalahScreen />
                ) : companionTab === 'tasbih' ? (
                  <TasbihScreen onBack={() => setCompanionDrawerOpen(false)} />
                ) : (
                  <HijriScreen
                    onBack={() => setCompanionDrawerOpen(false)}
                    onNavigate={(p) => {
                      setCompanionDrawerOpen(false);
                      router.navigate(p);
                    }}
                    onOpenMenu={handleOpenMenu}
                  />
                )}
              </div>
            </div>
          </div>
        ) : null}

        {/* Cross-Platform OTA / Desktop / PWA Update Ready Banner */}
        {pendingNativeUpdate?.ready ? (
          <div
            role="status"
            aria-live="polite"
            style={{
              position: 'fixed',
              right: isDesktop && rightPanelOpen ? 344 : 20,
              bottom: isDesktop ? 92 : 132,
              backgroundColor: ENCORE.accentPrimary,
              color: '#FFFFFF',
              padding: '6px 8px 6px 14px',
              borderRadius: 10,
              fontSize: 13,
              fontWeight: 700,
              zIndex: Z_INDEX.TOAST,
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
            }}
          >
            <button
              type="button"
              onClick={() => void pendingNativeUpdate.applyNow()}
              style={{
                background: 'none',
                border: 'none',
                color: '#FFFFFF',
                fontSize: 13,
                fontWeight: 800,
                cursor: 'pointer',
                padding: '3px 2px',
              }}
            >
              {pendingNativeUpdate.isNativeInstaller ? 'Install update' : 'Update ready'}
              {pendingNativeUpdate.version ? ` (v${pendingNativeUpdate.version.replace(/^v/i, '')})` : ''}
              {' · '}
              {pendingNativeUpdate.isNativeInstaller ? 'Download' : 'Restart'}
            </button>
            <button
              type="button"
              aria-label="Dismiss update notice"
              onClick={() => setPendingNativeUpdate(null)}
              style={{
                background: 'rgba(0, 0, 0, 0.2)',
                border: 'none',
                color: '#FFFFFF',
                width: 24,
                height: 24,
                borderRadius: 6,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 14,
                lineHeight: 1,
              }}
            >
              ×
            </button>
          </div>
        ) : null}

        {/* Global Toast Pill (Always above modals & drawers via Z_INDEX.TOAST) */}
        {toastMessage || playback.error ? (
          <div
            role="status"
            aria-live="polite"
            style={{
              position: 'fixed',
              left: '50%',
              bottom: isDesktop ? 92 : 132,
              transform: 'translateX(-50%)',
              backgroundColor: playback.error ? LAWAIH_TOKENS.bgElevated : ENCORE.textPrimary,
              color: playback.error ? LAWAIH_TOKENS.textPrimary : ENCORE.bgVoid,
              border: playback.error ? '1px solid rgba(111, 179, 179, 0.45)' : 'none',
              padding: playback.error ? '8px 12px 8px 18px' : toastAction ? '8px 10px 8px 18px' : '10px 20px',
              borderRadius: 9999,
              fontSize: 13.5,
              fontWeight: 700,
              zIndex: Z_INDEX.TOAST,
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.45)',
              pointerEvents: playback.error || toastAction ? 'auto' : 'none',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 12,
              whiteSpace: 'nowrap',
            }}
          >
            <span>{toastMessage || playback.error}</span>
            {toastAction && !playback.error ? (
              <button
                type="button"
                onClick={toastAction.onPress}
                style={{
                  border: 'none',
                  borderRadius: 9999,
                  backgroundColor: LAWAIH_TOKENS.accentPrimary,
                  color: '#FFFFFF',
                  padding: '4px 12px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {toastAction.label}
              </button>
            ) : null}
            {playback.error && playback.currentTrack ? (
              <button
                type="button"
                onClick={() => {
                  mediaEngine.retryCurrentTrack().catch(() => {});
                }}
                style={{
                  border: 'none',
                  borderRadius: 9999,
                  backgroundColor: LAWAIH_TOKENS.accentPrimary,
                  color: '#FFFFFF',
                  padding: '5px 12px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Retry
              </button>
            ) : null}
          </div>
        ) : null}

        {/* Persistent WhatsApp-Style Floating Guide Chat across all app screens */}
        <FloatingGuideChat isTadabburRoute={false} />
      </div>
    );
  }

  // NATIVE SHELL
  return (
    <SafeAreaView style={styles.nativeRoot}>
      <View style={styles.nativeMain}>
        <React.Suspense fallback={<View style={{ flex: 1, backgroundColor: ENCORE.bgBase }} />}>
          {renderMainRoute()}
        </React.Suspense>
      </View>

      <EncorePlayerBar
        rightPanelOpen={false}
        rightPanelMode="now-playing"
        lyricsOpen={false}
        keyboardOpen={keyboardOpen}
        onToggleRightPanel={handleToggleRightPanel}
        onToggleLyrics={() => setFullPlayerVisible(true)}
        onOpenFullPlayer={() => setFullPlayerVisible(true)}
        onOpenMushaf={() => setMushafModalVisible(true)}
        onNavigate={router.navigate}
      />

      {!keyboardOpen ? (
        <View style={styles.nativeTabBar}>
          {(
            [
              { key: '/', label: 'Home', icon: 'home-outline' as const, activeIcon: 'home' as const },
              { key: '/clips', label: 'Clips', icon: 'play-circle-outline' as const, activeIcon: 'play-circle' as const },
              { key: '/search', label: 'Search', icon: 'search-outline' as const, activeIcon: 'search' as const },
              { key: '/library', label: 'Library', icon: 'library-outline' as const, activeIcon: 'library' as const },
            ] as const
          ).map((t) => {
            const active = router.path === t.key;
            return (
              <TouchableOpacity
                key={t.key}
                style={styles.nativeTabBtn}
                onPress={() => router.navigate(t.key)}
              >
                <Ionicons
                  name={active ? t.activeIcon : t.icon}
                  size={22}
                  color={active ? '#FFF' : ENCORE.textSecondary}
                />
                <Text
                  style={[
                    styles.nativeTabLabel,
                    active && { color: LAWAIH_TOKENS.textPrimary },
                  ]}
                >
                  {t.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      ) : null}

      <ContextMenuModal
        track={contextMenu?.track || null}
        coords={null}
        onClose={() => setContextMenu(null)}
        onNavigate={router.navigate}
      />
      <QualityPickerSheet />
      <ReportModal />
      <SettingsModal onNavigate={router.navigate} />
      <NowPlayingModal
        visible={fullPlayerVisible}
        onClose={() => setFullPlayerVisible(false)}
        onNavigate={router.navigate}
      />
      {onboardingOpen ? <OnboardingFlow onNavigate={router.navigate} /> : null}
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  nativeRoot: {
    flex: 1,
    backgroundColor: ENCORE.bgBlack,
  },
  nativeMain: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
  },
  nativeTabBar: {
    height: 60,
    flexDirection: 'row',
    backgroundColor: ENCORE.bgBlack,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255,255,255,0.08)',
  },
  nativeTabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 3,
  },
  nativeTabLabel: {
    color: ENCORE.textSecondary,
    fontSize: 11,
    fontWeight: '600',
  },
});
