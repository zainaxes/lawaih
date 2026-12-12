import { Platform } from 'react-native';
import {
  AudioPlayer,
  AudioStatus,
  createAudioPlayer,
  setAudioModeAsync,
} from 'expo-audio';
import { createVideoPlayer, VideoPlayer } from 'expo-video';
import { LiveStream, PlaybackMode, PlaybackState, Track } from '../types/catalog';
import { getOfflineTrack } from './offlineStorage';
import {
  getSalahSettings,
  recordTrackPlayed,
  savePlaybackResumeState,
} from './localUserData';
import { computeSalahSchedule, isAdhanMinuteNow } from './salahService';
import { setHealedDuration } from '../utils/formatDuration';
import {
  prefetchSurahQueue,
  resolveQuranComMatchedAudio,
} from './lyricsService';
import { telemetryService } from './telemetryService';
import { prefetchNextTrackAndLyrics } from './recommendationService';
import { audioPhysics } from './audioPhysics';
import { adaptiveStreamService } from './adaptiveStreamService';
import { mediaSessionController } from './mediaSessionController';

const PLAYER_STATE_STORAGE_KEY = 'lawaih_player_state_v1';
const HISTORY_STORAGE_KEY = 'lawaih_history_v1';

export interface RecentlyPlayedEntry {
  track: Track;
  playedAt: number;
}

type HistoryListener = (entries: RecentlyPlayedEntry[]) => void;

interface PersistedPlayerState {
  version: 1;
  currentTrack: Track | null;
  positionSec: number;
  durationSec: number;
  queue: Track[];
  queueIndex: number;
  history: Track[];
  playbackRate: number;
  volume: number;
  isMuted: boolean;
  shuffle: boolean;
  repeatMode: 'off' | 'all' | 'one';
  updatedAt: number;
}

function isSameOriginCorsSafeUrl(url: string): boolean {
  if (!url) return false;
  if (url.startsWith('/')) return true;
  if (typeof window !== 'undefined' && window.location?.origin) {
    return url.startsWith(window.location.origin);
  }
  return false;
}

/**
 * Verified HTTPS backup stream URLs for 24/7 Haramain & Classical Qari live radios.
 * Ensures immediate failover if a primary Icecast/RadioJar origin stalls or drops.
 */
function getLiveStreamBackupUrls(track: Track): string[] {
  const hint = `${track.title || ''} ${track.album_or_collection || ''} ${track.reciter?.slug || ''} ${track.audio_320k_url || ''}`.toLowerCase();
  if (/makkah|mecca|haram|8s5u5tpdtwzuv/i.test(hint)) {
    return [
      'https://qurango.net/radio/abdulrahman_alsudaes',
      'https://backup.qurango.net/radio/abdulrahman_alsudaes',
      'https://qurango.net/radio/tarateel',
      'https://backup.qurango.net/radio/tarateel',
      'https://qurango.net/radio/mix',
    ];
  }
  if (/madinah|medina|nabawi|tarateel/i.test(hint)) {
    return [
      'https://backup.qurango.net/radio/tarateel',
      'https://qurango.net/radio/tarateel',
      'https://backup.qurango.net/radio/ali_alhuthaifi',
      'https://qurango.net/radio/salma',
    ];
  }
  if (/mishary|alafasy|alafasi|afasy/i.test(hint)) {
    return [
      'https://backup.qurango.net/radio/mishary_alafasi',
      'https://qurango.net/radio/mishary_alafasi',
      'https://backup.qurango.net/radio/tarateel',
    ];
  }
  if (/minshawi|alminshawi/i.test(hint)) {
    return [
      'https://backup.qurango.net/radio/mohammed_siddiq_alminshawi',
      'https://qurango.net/radio/mohammed_siddiq_alminshawi',
      'https://backup.qurango.net/radio/mohammed_siddiq_alminshawi_mojawwad',
    ];
  }
  return [
    'https://backup.qurango.net/radio/tarateel',
    'https://qurango.net/radio/mix',
  ];
}

type Listener = (state: PlaybackState) => void;
type AutoplayProvider = (
  seedTrack: Track,
  excludeIds: string[],
  options?: { exitRescue?: boolean }
) => Promise<Track[]>;

const INITIAL_STATE: PlaybackState = {
  currentTrack: null,
  queue: [],
  queueIndex: -1,
  isPlaying: false,
  isBuffering: false,
  positionMillis: 0,
  durationMillis: 0,
  mode: 'audio',
  playbackRate: 1.0,
  volume: 1.0,
  isMuted: false,
  isShuffle: false,
  repeatMode: 'off',
  isOfflinePlayback: false,
  sleepTimerEndsAt: null,
  sleepTimerEndOfTrack: false,
  abLoop: { aMillis: null, bMillis: null },
  sourceLabel: 'Now Playing',
  error: null,
};

class MediaEngine {
  private state: PlaybackState = { ...INITIAL_STATE };
  private listeners = new Set<Listener>();
  private playSeq = 0;

  private nativeSound: AudioPlayer | null = null;
  private nativeAudioSub: { remove?: () => void } | null = null;
  private nativeVideoPlayer: VideoPlayer | null = null;
  private nativeVideoSubs: Array<{ remove?: () => void }> = [];

  private webAudio: HTMLAudioElement | null = null;
  private webVideo: HTMLVideoElement | null = null;
  private webPositionTimer: any = null;
  private webStallWatchdogTimer: any = null;
  private webLiveStartDeadlineTimer: any = null;
  private webRetryTimer: any = null;
  private detachAdaptiveMonitor: (() => void) | null = null;
  private lastKnownProgressSec = -1;
  private sleepTimeoutId: any = null;
  private adhanCheckTimer: any = null;
  private lastAdhanPausedMinute: string | null = null;
  private lastResumeSaveAt = 0;
  private healedTrackIds = new Set<string>();

  // Recommendation telemetry + 12s gapless pre-fetch + infinite Autoplay state
  private autoplayProvider: AutoplayProvider | null = null;
  private isRefillingAutoplay = false;
  private trackStartedAtMs = 0;
  private trackListenedSec = 0;
  private lastTickAtMs = 0;
  private heartbeatSentForTrackId: string | null = null;
  private completeSentForTrackId: string | null = null;
  private bgSurvivalSentForTrackId: string | null = null;
  private prefetchedForTrackId: string | null = null;
  private lastPlayedTrack: Track | null = null;
  private playHistory: Track[] = [];
  private recentlyPlayed: RecentlyPlayedEntry[] = [];
  private historyListeners = new Set<HistoryListener>();
  private hydratedFromLocalStorage = false;
  private pendingRestoredAudioLoad = false;
  private queueExplicitlyCleared = false;

  constructor() {
    this.initAudioSession();
    this.hydrateRecentlyPlayedHistory();
    this.hydratePersistedWebSession();
    this.attachWebLifecyclePersistence();
    this.startAdhanWatcher();
  }

  private hydrateRecentlyPlayedHistory() {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    try {
      const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      this.recentlyPlayed = parsed
        .filter(
          (entry: any): entry is RecentlyPlayedEntry =>
            Boolean(entry && entry.track && typeof entry.track.id === 'string' && Number.isFinite(entry.playedAt))
        )
        .slice(0, 50);
    } catch {
      // ignore corrupted history snapshot
    }
  }

  private recordRecentlyPlayedEntry(track: Track) {
    if (!track || track.is_live_stream) return;
    const entry: RecentlyPlayedEntry = {
      track,
      playedAt: Date.now(),
    };
    const next = [entry, ...this.recentlyPlayed.filter((item) => item.track.id !== track.id)].slice(
      0,
      50
    );
    this.recentlyPlayed = next;
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
    }
    this.historyListeners.forEach((fn) => fn(this.recentlyPlayed));
  }

  public getRecentlyPlayedHistory(): RecentlyPlayedEntry[] {
    return this.recentlyPlayed;
  }

  public subscribeRecentlyPlayed(listener: HistoryListener): () => void {
    this.historyListeners.add(listener);
    listener(this.recentlyPlayed);
    return () => {
      this.historyListeners.delete(listener);
    };
  }

  private hydratePersistedWebSession() {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !window.localStorage) {
      return;
    }
    try {
      const raw = window.localStorage.getItem(PLAYER_STATE_STORAGE_KEY);
      if (!raw) return;
      const parsed = JSON.parse(raw) as Partial<PersistedPlayerState>;
      if (!parsed || typeof parsed !== 'object') return;

      // Always default fresh sessions to 1.0x speed so users aren't locked into a prior session's speed boost
      const rate = 1.0;
      const vol =
        typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
          ? Math.max(0, Math.min(1, parsed.volume))
          : 1.0;
      const isMuted = Boolean(parsed.isMuted);
      const isShuffle = Boolean(parsed.shuffle);
      const repeatMode: 'off' | 'all' | 'one' =
        parsed.repeatMode === 'all' || parsed.repeatMode === 'one'
          ? parsed.repeatMode
          : 'off';

      const restoredHistory = Array.isArray(parsed.history)
        ? parsed.history.filter((t): t is Track => Boolean(t && typeof t.id === 'string')).slice(-30)
        : [];
      this.playHistory = restoredHistory;

      const restoredTrack =
        parsed.currentTrack && typeof parsed.currentTrack.id === 'string' && !parsed.currentTrack.is_live_stream
          ? parsed.currentTrack
          : null;

      let restoredQueue = Array.isArray(parsed.queue)
        ? parsed.queue.filter((t): t is Track => Boolean(t && typeof t.id === 'string')).slice(0, 100)
        : [];

      let restoredQueueIndex =
        typeof parsed.queueIndex === 'number' && Number.isFinite(parsed.queueIndex)
          ? Math.floor(parsed.queueIndex)
          : -1;

      if (restoredTrack) {
        const idxById = restoredQueue.findIndex((t) => t.id === restoredTrack.id);
        if (idxById >= 0) {
          restoredQueueIndex = idxById;
        } else {
          restoredQueue = [restoredTrack, ...restoredQueue];
          restoredQueueIndex = 0;
        }
      } else {
        restoredQueueIndex = restoredQueue.length > 0 ? Math.max(0, Math.min(restoredQueue.length - 1, restoredQueueIndex)) : -1;
      }

      const rawPosSec =
        typeof parsed.positionSec === 'number' && Number.isFinite(parsed.positionSec) && parsed.positionSec > 0
          ? parsed.positionSec
          : 0;
      const rawDurSec =
        typeof parsed.durationSec === 'number' && Number.isFinite(parsed.durationSec) && parsed.durationSec > 0
          ? parsed.durationSec
          : restoredTrack?.duration_sec || 0;
      const clampedPosSec = rawDurSec > 0 ? Math.min(rawPosSec, rawDurSec) : rawPosSec;

      this.state = {
        ...this.state,
        currentTrack: restoredTrack,
        queue: restoredQueue,
        queueIndex: restoredQueueIndex,
        isPlaying: false,
        isBuffering: false,
        positionMillis: Math.round(clampedPosSec * 1000),
        durationMillis: Math.round(rawDurSec * 1000),
        playbackRate: rate,
        volume: vol,
        isMuted,
        isShuffle,
        repeatMode,
        error: null,
      };

      this.hydratedFromLocalStorage = true;

      if (restoredTrack) {
        this.pendingRestoredAudioLoad = true;
        // Prepare `<audio>` source in paused state at exact saved position without auto-playing.
        Promise.resolve().then(() => {
          if (this.pendingRestoredAudioLoad && this.state.currentTrack?.id === restoredTrack.id) {
            this.pendingRestoredAudioLoad = false;
            this.playTrack(
              restoredTrack,
              restoredQueue.length > 0 ? restoredQueue : [restoredTrack],
              Math.round(clampedPosSec * 1000),
              'audio',
              false,
              true
            ).catch(() => {});
          }
        });
      }
    } catch {
      // ignore corrupted localStorage snapshot
    }
  }

  private attachWebLifecyclePersistence() {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const flushNow = () => {
      this.persistResumeIfNeeded(true);
    };
    window.addEventListener('beforeunload', flushNow);
    window.addEventListener('pagehide', flushNow);
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'hidden') {
          flushNow();
        }
      });
    }
  }

  public hasHydratedSession(): boolean {
    return this.hydratedFromLocalStorage;
  }

  public setAutoplayProvider(provider: AutoplayProvider | null) {
    this.autoplayProvider = provider;
  }

  private evaluatePreviousTrackTelemetry(reason: 'switch' | 'ended') {
    const prev = this.state.currentTrack;
    if (!prev || prev.is_live_stream) return;
    const durSec = Math.max(1, (this.state.durationMillis || (prev.duration_sec || 0) * 1000) / 1000);
    const listenedSec = Math.max(
      this.trackListenedSec,
      Math.round((this.state.positionMillis || 0) / 1000)
    );
    const ratio = Math.min(1, listenedSec / durSec);

    if (reason === 'ended' || ratio >= 0.8 || listenedSec >= 900) {
      if (this.completeSentForTrackId !== prev.id) {
        this.completeSentForTrackId = prev.id;
        telemetryService.trackEvent({
          event_type: 'complete',
          item_id: prev.id,
          duration_listened_sec: listenedSec,
          completion_ratio: Number(ratio.toFixed(3)),
          playback_rate: this.state.playbackRate,
          volume_level: this.state.volume,
          is_muted: this.state.isMuted,
          source_surface: this.state.sourceLabel || 'player',
        });
      }
      return;
    }

    // Dynamic Skip Guard + Live Exit-Rescue: explicit early skip (< 30s listened and < 35% of track)
    if (reason === 'switch' && listenedSec > 1 && listenedSec < 30 && ratio < 0.35) {
      telemetryService.trackEvent({
        event_type: 'skip_early',
        item_id: prev.id,
        duration_listened_sec: listenedSec,
        completion_ratio: Number(ratio.toFixed(3)),
        playback_rate: this.state.playbackRate,
        volume_level: this.state.volume,
        is_muted: this.state.isMuted,
        source_surface: this.state.sourceLabel || 'player',
      });

      // Sub-second Edge Loop: if Exit-Rescue triggered (2 rapid skips <20s), hot-swap Up Next #1!
      if (telemetryService.isExitRescueActive() && this.autoplayProvider) {
        const excludeIds = this.state.queue.map((t) => t.id);
        this.autoplayProvider(prev, excludeIds, { exitRescue: true })
          .then((rescueTracks) => {
            if (rescueTracks.length > 0) {
              this.injectNextInQueue(rescueTracks[0]);
              audioPhysics.speculativePrefetchUpcoming(this.state.queue, this.state.queueIndex);
            }
          })
          .catch(() => {});
      }
    }
  }

  private updateTelemetryAndPrefetch(posMillis: number, durMillis: number, isPlaying: boolean) {
    const track = this.state.currentTrack;
    if (!track || track.is_live_stream) return;

    const now = Date.now();
    if (isPlaying) {
      if (this.lastTickAtMs > 0) {
        const deltaSec = Math.min(2, Math.max(0, (now - this.lastTickAtMs) / 1000));
        this.trackListenedSec += deltaSec;
      }
      this.lastTickAtMs = now;
    } else {
      this.lastTickAtMs = 0;
    }

    const durSec = Math.max(1, (durMillis || (track.duration_sec || 0) * 1000) / 1000);
    const listenedSec = Math.round(this.trackListenedSec);
    const ratio = Math.min(1, posMillis / (durSec * 1000));
    const isSleepOrAmbient =
      telemetryService.getActiveMood() === 'sleep' ||
      (track.category?.slug || '').toLowerCase() === 'azkar';
    const heartbeatThreshold = isSleepOrAmbient ? 120 : 30;

    if (
      this.heartbeatSentForTrackId !== track.id &&
      (listenedSec >= heartbeatThreshold || posMillis >= heartbeatThreshold * 1000)
    ) {
      this.heartbeatSentForTrackId = track.id;
      telemetryService.trackEvent({
        event_type: 'heartbeat_30s',
        item_id: track.id,
        duration_listened_sec: Math.max(listenedSec, heartbeatThreshold),
        completion_ratio: Number(ratio.toFixed(3)),
        playback_rate: this.state.playbackRate,
        volume_level: this.state.volume,
        is_muted: this.state.isMuted,
        source_surface: this.state.sourceLabel || 'player',
      });
    }

    if (
      this.completeSentForTrackId !== track.id &&
      (ratio >= 0.8 || listenedSec >= 900)
    ) {
      this.completeSentForTrackId = track.id;
      telemetryService.trackEvent({
        event_type: 'complete',
        item_id: track.id,
        duration_listened_sec: listenedSec,
        completion_ratio: Number(ratio.toFixed(3)),
        playback_rate: this.state.playbackRate,
        volume_level: this.state.volume,
        is_muted: this.state.isMuted,
        source_surface: this.state.sourceLabel || 'player',
      });
    }

    // Lock-Screen / Background Survival micro-signal (> 5 min flow state)
    const isHiddenBg =
      Platform.OS === 'web' &&
      typeof document !== 'undefined' &&
      document.visibilityState === 'hidden';
    if (
      isPlaying &&
      isHiddenBg &&
      listenedSec >= 300 &&
      this.bgSurvivalSentForTrackId !== track.id
    ) {
      this.bgSurvivalSentForTrackId = track.id;
      telemetryService.trackEvent({
        event_type: 'background_survival',
        item_id: track.id,
        duration_listened_sec: listenedSec,
        is_background: true,
        volume_level: this.state.volume,
        is_muted: this.state.isMuted,
        source_surface: 'background_lockscreen',
      });
    }

    // 12-Second Gapless Multi-Track Speculative Prefetch Engine (Track B & Track C audio + lyrics)
    const remainingMs = durMillis > 0 ? durMillis - posMillis : Infinity;
    if (
      isPlaying &&
      remainingMs <= 12000 &&
      remainingMs > 0 &&
      this.prefetchedForTrackId !== track.id
    ) {
      this.prefetchedForTrackId = track.id;
      const nextTrack = this.state.queue[this.state.queueIndex + 1];
      if (nextTrack) {
        audioPhysics.speculativePrefetchUpcoming(this.state.queue, this.state.queueIndex);
      } else if (this.state.repeatMode === 'off') {
        this.refillAutoplayQueue(track).catch(() => {});
      }
    }
  }

  private async refillAutoplayQueue(seedTrack: Track): Promise<Track[]> {
    if (!this.autoplayProvider || this.isRefillingAutoplay || seedTrack.is_live_stream) {
      return [];
    }
    this.isRefillingAutoplay = true;
    try {
      const excludeIds = this.state.queue.map((t) => t.id);
      const added = await this.autoplayProvider(seedTrack, excludeIds, {
        exitRescue: telemetryService.isExitRescueActive(),
      });
      if (added.length > 0) {
        const existingSet = new Set(this.state.queue.map((t) => t.id));
        const uniqueAdded = added.filter((t) => !existingSet.has(t.id));
        if (uniqueAdded.length > 0) {
          const nextQueue = [...this.state.queue, ...uniqueAdded];
          this.emit({ queue: nextQueue });
          prefetchNextTrackAndLyrics(uniqueAdded[0]);
          audioPhysics.speculativePrefetchUpcoming(nextQueue, this.state.queueIndex);
          this.persistResumeIfNeeded(true);
          return uniqueAdded;
        }
      }
      return [];
    } catch {
      return [];
    } finally {
      this.isRefillingAutoplay = false;
    }
  }

  private async initAudioSession() {
    if (Platform.OS !== 'web') {
      try {
        await setAudioModeAsync({
          allowsRecording: false,
          shouldPlayInBackground: true,
          playsInSilentMode: true,
          interruptionMode: 'doNotMix',
          shouldRouteThroughEarpiece: false,
        });
      } catch {
        // ignore in unsupported environments
      }
    }
  }

  private startAdhanWatcher() {
    if (this.adhanCheckTimer) clearInterval(this.adhanCheckTimer);
    this.adhanCheckTimer = setInterval(async () => {
      if (!this.state.isPlaying) return;
      try {
        const settings = await getSalahSettings();
        if (!settings.autoPauseOnAdhan) return;
        const schedule = computeSalahSchedule(settings);
        const adhanName = isAdhanMinuteNow(schedule);
        const key = adhanName
          ? `${new Date().toISOString().slice(0, 16)}-${adhanName}`
          : null;
        if (key && this.lastAdhanPausedMinute !== key) {
          this.lastAdhanPausedMinute = key;
          await this.pause();
        }
      } catch {
        // ignore
      }
    }, 15000);
  }

  public subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public getState(): PlaybackState {
    return this.state;
  }

  /**
   * High-precision current playback time in seconds for requestAnimationFrame lyrics sync.
   * Reads HTMLAudioElement/HTMLVideoElement.currentTime directly on web (zero 1s lag).
   */
  public getPreciseCurrentTimeSec(): number {
    if (Platform.OS === 'web') {
      const el = this.state.mode === 'video' ? this.webVideo : this.webAudio;
      if (el && Number.isFinite(el.currentTime)) {
        return el.currentTime;
      }
    }
    return (this.state.positionMillis || 0) / 1000;
  }

  /**
   * High-precision current playback time in milliseconds (`audio.currentTime * 1000`)
   * for 60fps word-by-word Quran binary-search sync.
   */
  public getPreciseCurrentTimeMs(): number {
    return this.getPreciseCurrentTimeSec() * 1000;
  }

  private healTrackDurationIfNeeded(track: Track, rawDurationSec: number) {
    if (track.is_live_stream) return;
    if (!Number.isFinite(rawDurationSec) || rawDurationSec <= 0 || rawDurationSec > 86400) return;
    const realSecs = Math.round(rawDurationSec);
    if (realSecs <= 0) return;

    setHealedDuration(track.id, realSecs);

    const prevSecs = Number(track.duration_sec) || 0;
    const currentTrackUpdated =
      this.state.currentTrack && this.state.currentTrack.id === track.id
        ? { ...this.state.currentTrack, duration_sec: realSecs }
        : this.state.currentTrack;

    this.emit({
      durationMillis: realSecs * 1000,
      currentTrack: currentTrackUpdated,
      queue: this.state.queue.map((t) =>
        t.id === track.id ? { ...t, duration_sec: realSecs } : t
      ),
    });

    if (
      Platform.OS === 'web' &&
      !this.healedTrackIds.has(track.id) &&
      (prevSecs <= 0 || Math.abs(prevSecs - realSecs) > 2)
    ) {
      this.healedTrackIds.add(track.id);
      if (/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(track.id)) {
        fetch(`/api/tracks/${encodeURIComponent(track.id)}/duration`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ duration_seconds: realSecs }),
        }).catch(() => {});
      }
    }
  }

  private emit(partial: Partial<PlaybackState>) {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((fn) => fn(this.state));
  }

  public registerVideoRef(ref: any) {
    if (Platform.OS === 'web') {
      this.webVideo = ref;
    }
  }

  public getNativeVideoPlayer(): VideoPlayer | null {
    if (Platform.OS === 'web') return null;
    if (!this.nativeVideoPlayer) {
      this.nativeVideoPlayer = createVideoPlayer(null);
      this.nativeVideoPlayer.staysActiveInBackground = true;
      this.nativeVideoPlayer.timeUpdateEventInterval = 0.45;
      this.nativeVideoPlayer.preservesPitch = true;
    }
    return this.nativeVideoPlayer;
  }

  private persistResumeIfNeeded(force = false) {
    const now = Date.now();
    if (!force && now - this.lastResumeSaveAt < 3000) return;
    this.lastResumeSaveAt = now;

    const current = this.state.currentTrack;
    const isLive = Boolean(current?.is_live_stream);
    const livePosSec =
      Platform.OS === 'web'
        ? this.getPreciseCurrentTimeSec()
        : (this.state.positionMillis || 0) / 1000;
    const positionSec = isLive ? 0 : Math.max(0, Number(livePosSec.toFixed(2)));
    const durationSec = isLive
      ? 0
      : Math.max(
          0,
          Math.round((this.state.durationMillis || (current?.duration_sec || 0) * 1000) / 1000)
        );

    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.localStorage) {
      try {
        // Keep queue window up to 100 tracks while guaranteeing currentTrack is preserved
        const fullQueue = this.state.queue;
        let savedQueue = fullQueue;
        let savedQueueIndex = this.state.queueIndex;
        if (fullQueue.length > 100) {
          const start = Math.max(0, Math.min(fullQueue.length - 100, this.state.queueIndex - 15));
          savedQueue = fullQueue.slice(start, start + 100);
          savedQueueIndex = Math.max(0, this.state.queueIndex - start);
        }

        const payload: PersistedPlayerState = {
          version: 1,
          currentTrack: isLive ? null : current,
          positionSec,
          durationSec,
          queue: isLive ? [] : savedQueue,
          queueIndex: isLive ? -1 : savedQueueIndex,
          history: this.playHistory.slice(-30),
          playbackRate: this.state.playbackRate,
          volume: this.state.volume,
          isMuted: this.state.isMuted,
          shuffle: this.state.isShuffle,
          repeatMode: this.state.repeatMode,
          updatedAt: now,
        };
        window.localStorage.setItem(PLAYER_STATE_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Retry with compact queue if localStorage quota is tight
        try {
          const compactPayload: PersistedPlayerState = {
            version: 1,
            currentTrack: isLive ? null : current,
            positionSec,
            durationSec,
            queue: isLive ? [] : current ? [current] : [],
            queueIndex: isLive || !current ? -1 : 0,
            history: [],
            playbackRate: this.state.playbackRate,
            volume: this.state.volume,
            isMuted: this.state.isMuted,
            shuffle: this.state.isShuffle,
            repeatMode: this.state.repeatMode,
            updatedAt: now,
          };
          window.localStorage.setItem(PLAYER_STATE_STORAGE_KEY, JSON.stringify(compactPayload));
        } catch {
          // ignore storage quota failure
        }
      }
    }

    if (!current || isLive) return;
    savePlaybackResumeState({
      trackId: current.id,
      positionMillis: Math.round(positionSec * 1000),
      queueTrackIds: this.state.queue.map((t) => t.id),
    }).catch(() => {});
  }

  private checkABLoopAndSleep(posMillis: number) {
    const { abLoop, sleepTimerEndsAt } = this.state;
    if (
      abLoop.aMillis !== null &&
      abLoop.bMillis !== null &&
      abLoop.bMillis > abLoop.aMillis + 500 &&
      posMillis >= abLoop.bMillis
    ) {
      this.seekTo(abLoop.aMillis);
    }
    if (sleepTimerEndsAt && Date.now() >= sleepTimerEndsAt) {
      this.setSleepTimer(null);
      this.pause();
    }
  }

  private async resolveStreamUri(
    track: Track,
    mode: PlaybackMode
  ): Promise<{ uri: string; isOffline: boolean }> {
    if (track.is_live_stream) {
      return {
        uri: track.audio_320k_url || track.audio_64k_url || '',
        isOffline: false,
      };
    }

    const offline = await getOfflineTrack(track.id);
    if (offline) {
      if (mode === 'video' && offline.isVideo) {
        return { uri: offline.localUri, isOffline: true };
      }
      if (mode === 'audio') {
        return { uri: offline.localUri, isOffline: true };
      }
    }

    if (mode === 'video') {
      const videoUrl = track.video_720p_url || track.video_480p_url;
      if (videoUrl) return { uri: videoUrl, isOffline: false };
    }

    const tier = adaptiveStreamService.getEffectiveTier();
    const audioUrl =
      tier === 'low'
        ? track.audio_64k_url || track.audio_320k_url || track.video_480p_url || ''
        : track.audio_320k_url || track.audio_64k_url || track.video_480p_url || '';
    return { uri: audioUrl, isOffline: false };
  }

  private buildWebMediaCandidates(
    track: Track,
    mode: PlaybackMode,
    primaryUri: string,
    isOffline: boolean
  ): string[] {
    if (isOffline || primaryUri.startsWith('blob:') || primaryUri.startsWith('/api/media') || primaryUri.startsWith('/api/radio-proxy')) {
      return [primaryUri];
    }

    const isHttpsPage =
      typeof window !== 'undefined' && window.location?.protocol === 'https:';

    // Dedicated resilient candidate builder for 24/7 Live Radio streams:
    // Interleave verified HTTPS backup mirrors with same-origin /api/radio-proxy passthrough
    // so CORS, mixed-content, or Icecast stalls fail over in seconds instead of hanging.
    if (track.is_live_stream) {
      const rawLive = Array.from(
        new Set(
          [primaryUri, track.audio_320k_url, track.audio_64k_url, ...getLiveStreamBackupUrls(track)].filter(
            (u): u is string => Boolean(u && u.trim().length > 0)
          )
        )
      );
      const liveCandidates: string[] = [];
      for (const u of rawLive) {
        if (u.startsWith('/api/')) {
          liveCandidates.push(u);
        } else if (u.startsWith('http://')) {
          const proxied = `/api/radio-proxy?url=${encodeURIComponent(u)}`;
          if (isHttpsPage) {
            liveCandidates.push(proxied);
          } else {
            liveCandidates.push(u, proxied);
          }
        } else if (u.startsWith('https://')) {
          // Try direct HTTPS first (zero Worker overhead), then same-origin radio-proxy
          liveCandidates.push(u, `/api/radio-proxy?url=${encodeURIComponent(u)}`);
        } else {
          liveCandidates.push(u);
        }
      }
      return Array.from(new Set(liveCandidates));
    }

    // For Quran Tilawat reciters with verified Quran.com v4 word segments, pair the exact
    // Quran.com v4 MP3 first (with seamless fallback to DB audio URLs) so word timestamps
    // are 100% locked to the exact spoken syllables.
    const matchedQuranAudio =
      mode === 'audio' ? resolveQuranComMatchedAudio(track) : null;

    const effectiveTier = adaptiveStreamService.getEffectiveTier();
    const adaptiveStreamUrl =
      mode === 'audio' && !track.is_live_stream
        ? adaptiveStreamService.resolveTrackStreamUrl(track, effectiveTier)
        : null;

    const tierOrderedAudio =
      effectiveTier === 'low'
        ? [matchedQuranAudio, adaptiveStreamUrl, track.audio_64k_url, primaryUri, track.audio_320k_url, track.video_480p_url]
        : effectiveTier === 'medium'
        ? [matchedQuranAudio, adaptiveStreamUrl, primaryUri, track.audio_320k_url, track.audio_64k_url, track.video_480p_url]
        : [matchedQuranAudio, adaptiveStreamUrl, primaryUri, track.audio_320k_url, track.audio_64k_url, track.video_480p_url];

    const rawCandidates = (
      mode === 'video'
        ? [primaryUri, track.video_720p_url, track.video_480p_url, track.audio_320k_url, track.audio_64k_url]
        : tierOrderedAudio
    ).filter((u): u is string => Boolean(u && u.trim().length > 0));

    const uniqueRaw = Array.from(new Set(rawCandidates));

    const directUrls: string[] = [];
    const proxiedUrls: string[] = [];

    for (const url of uniqueRaw) {
      if (url.startsWith('/api/')) {
        directUrls.push(url);
      } else if (url.startsWith('http://')) {
        const proxied = `/api/media?url=${encodeURIComponent(url)}`;
        if (isHttpsPage) {
          // On HTTPS origins browsers block http:// audio/video as mixed content; proxy first.
          directUrls.push(proxied);
        } else {
          directUrls.push(url);
          proxiedUrls.push(proxied);
        }
      } else if (url.startsWith('https://')) {
        directUrls.push(url);
        proxiedUrls.push(`/api/media?url=${encodeURIComponent(url)}`);
      } else {
        directUrls.push(url);
      }
    }

    return Array.from(new Set([...directUrls, ...proxiedUrls]));
  }

  private updateWebMediaSession(track: Track) {
    if (Platform.OS !== 'web') return;
    mediaSessionController.updateMetadata(track);
  }

  private clearWebRecoveryTimers() {
    if (this.webStallWatchdogTimer) {
      clearTimeout(this.webStallWatchdogTimer);
      this.webStallWatchdogTimer = null;
    }
    if (this.webLiveStartDeadlineTimer) {
      clearTimeout(this.webLiveStartDeadlineTimer);
      this.webLiveStartDeadlineTimer = null;
    }
    if (this.webRetryTimer) {
      clearTimeout(this.webRetryTimer);
      this.webRetryTimer = null;
    }
  }

  private async unloadCurrent() {
    if (Platform.OS === 'web') {
      this.clearWebRecoveryTimers();
      if (this.detachAdaptiveMonitor) {
        try {
          this.detachAdaptiveMonitor();
        } catch {
          // ignore
        }
        this.detachAdaptiveMonitor = null;
      }
      if (this.webPositionTimer) {
        clearInterval(this.webPositionTimer);
        this.webPositionTimer = null;
      }
      if (this.webAudio) {
        this.webAudio.onloadedmetadata = null;
        this.webAudio.ondurationchange = null;
        this.webAudio.onended = null;
        this.webAudio.onwaiting = null;
        this.webAudio.onstalled = null;
        this.webAudio.oncanplay = null;
        this.webAudio.onplaying = null;
        this.webAudio.onpause = null;
        this.webAudio.onerror = null;
        this.webAudio.pause();
        this.webAudio.removeAttribute('src');
        try {
          this.webAudio.load();
        } catch {
          // ignore
        }
      }
      if (this.webVideo) {
        this.webVideo.onended = null;
        this.webVideo.onerror = null;
        this.webVideo.pause();
      }
      return;
    }

    if (this.nativeAudioSub) {
      try {
        this.nativeAudioSub.remove?.();
      } catch {
        // ignore
      }
      this.nativeAudioSub = null;
    }

    if (this.nativeSound) {
      try {
        this.nativeSound.pause();
        this.nativeSound.clearLockScreenControls?.();
        this.nativeSound.remove();
      } catch {
        // ignore
      }
      this.nativeSound = null;
    }

    if (this.nativeVideoSubs.length > 0) {
      this.nativeVideoSubs.forEach((s) => {
        try {
          s.remove?.();
        } catch {
          // ignore
        }
      });
      this.nativeVideoSubs = [];
    }

    if (this.nativeVideoPlayer) {
      try {
        this.nativeVideoPlayer.pause();
      } catch {
        // ignore
      }
    }
  }

  public async playLiveStream(stream: LiveStream): Promise<void> {
    const liveTrack: Track = {
      id: `live-${stream.id}`,
      title: stream.title,
      reciter_id: 'live',
      category_id: 'live',
      genre_tags: ['Live', stream.category],
      album_or_collection: stream.subtitle || '24/7 Live Sunni Stream',
      cover_url: stream.cover_url,
      audio_64k_url: stream.stream_url,
      audio_320k_url: stream.stream_url,
      duration_sec: 0,
      is_featured: true,
      is_verified_sunni: true,
      is_live_stream: true,
      reciter: {
        id: 'live',
        name: stream.subtitle || 'Live Radio',
        slug: stream.slug,
        verified_badge: true,
        monthly_listeners_display: '24/7 Live',
      },
    };
    await this.playTrack(liveTrack, [liveTrack], 0, 'audio', true);
  }

  public async retryCurrentTrack(): Promise<void> {
    const current = this.state.currentTrack;
    if (!current) return;
    await this.playTrack(
      current,
      this.state.queue.length > 0 ? this.state.queue : [current],
      current.is_live_stream ? 0 : this.state.positionMillis,
      this.state.mode,
      true,
      true
    );
  }

  public async playTrack(
    track: Track,
    queue?: Track[],
    startPositionMillis = 0,
    forcedMode?: PlaybackMode,
    autoPlay = true,
    isFromHistory = false
  ): Promise<void> {
    this.pendingRestoredAudioLoad = false;
    this.queueExplicitlyCleared = false;
    const prevTrackBeforeSwitch = this.state.currentTrack;
    if (prevTrackBeforeSwitch && prevTrackBeforeSwitch.id !== track.id) {
      this.evaluatePreviousTrackTelemetry('switch');
      if (!isFromHistory && !prevTrackBeforeSwitch.is_live_stream) {
        const lastHist = this.playHistory[this.playHistory.length - 1];
        if (!lastHist || lastHist.id !== prevTrackBeforeSwitch.id) {
          this.playHistory.push(prevTrackBeforeSwitch);
          if (this.playHistory.length > 50) {
            this.playHistory.shift();
          }
        }
      }
    }
    this.lastPlayedTrack = prevTrackBeforeSwitch;

    const seq = ++this.playSeq;
    const nextQueue = queue && queue.length > 0 ? queue : [track];
    const nextIndex = Math.max(
      0,
      nextQueue.findIndex((t) => t.id === track.id)
    );
    const targetMode: PlaybackMode =
      forcedMode ||
      (this.state.mode === 'video' && (track.video_480p_url || track.video_720p_url)
        ? 'video'
        : 'audio');

    this.trackStartedAtMs = Date.now();
    this.trackListenedSec = 0;
    this.lastTickAtMs = autoPlay ? Date.now() : 0;
    this.heartbeatSentForTrackId = null;
    this.completeSentForTrackId = null;
    this.bgSurvivalSentForTrackId = null;
    this.prefetchedForTrackId = null;

    if (autoPlay && !track.is_live_stream) {
      telemetryService.trackEvent({
        event_type: 'play_start',
        item_id: track.id,
        playback_rate: this.state.playbackRate,
        volume_level: this.state.volume,
        is_muted: this.state.isMuted,
        source_surface: this.state.sourceLabel || 'player',
      });
    }

    await this.unloadCurrent();
    if (seq !== this.playSeq) return;

    this.emit({
      currentTrack: track,
      queue: nextQueue,
      queueIndex: nextIndex,
      mode: targetMode,
      isBuffering: autoPlay,
      isPlaying: false,
      positionMillis: startPositionMillis,
      durationMillis: track.is_live_stream ? 0 : (track.duration_sec || 0) * 1000,
      abLoop: { aMillis: null, bMillis: null },
      error: null,
    });

    const { uri, isOffline } = await this.resolveStreamUri(track, targetMode);
    if (seq !== this.playSeq) return;
    if (!uri) {
      this.emit({
        isBuffering: false,
        isPlaying: false,
        error: 'Unable to reach this audio stream right now.',
      });
      return;
    }

    this.emit({ isOfflinePlayback: isOffline });
    if (autoPlay && !track.is_live_stream) {
      this.recordRecentlyPlayedEntry(track);
      recordTrackPlayed(track.id).catch(() => {});
    }
    this.persistResumeIfNeeded(true);

    if (Platform.OS === 'web') {
      // Silently preload current Surah + speculative 2-track audio & synced Mushaf/lyrics (Track B & C)
      prefetchSurahQueue(track, nextQueue, nextIndex);
      audioPhysics.speculativePrefetchUpcoming(nextQueue, nextIndex);
      this.updateWebMediaSession(track);
      const candidates = this.buildWebMediaCandidates(track, targetMode, uri, isOffline);
      let candidateIdx = 0;

      if (targetMode === 'video' && this.webVideo) {
        const videoEl = this.webVideo;
        const loadVideoCandidate = async (idx: number) => {
          if (seq !== this.playSeq) return;
          videoEl.src = candidates[idx];
          if (!track.is_live_stream) {
            videoEl.currentTime = startPositionMillis / 1000;
          }
          videoEl.playbackRate = this.state.playbackRate;
          if (autoPlay) {
            try {
              await videoEl.play();
              if (seq !== this.playSeq) return;
              this.emit({ isPlaying: true, isBuffering: false, error: null });
            } catch (err: any) {
              if (seq !== this.playSeq) return;
              if (err?.name === 'NotAllowedError') {
                this.emit({ isPlaying: false, isBuffering: false });
              } else if (candidateIdx + 1 < candidates.length) {
                candidateIdx += 1;
                await loadVideoCandidate(candidateIdx);
              } else {
                this.emit({
                  isPlaying: false,
                  isBuffering: false,
                  error: 'Unable to reach this video stream right now.',
                });
              }
            }
          } else {
            this.emit({ isPlaying: false, isBuffering: false });
          }
        };

        videoEl.onended = () => {
          if (seq !== this.playSeq) return;
          this.handleTrackEnded();
        };
        videoEl.onerror = () => {
          if (seq !== this.playSeq) return;
          if (candidateIdx + 1 < candidates.length) {
            candidateIdx += 1;
            loadVideoCandidate(candidateIdx);
          } else {
            this.emit({
              isPlaying: false,
              isBuffering: false,
              error: 'Unable to reach this video stream right now.',
            });
          }
        };
        await loadVideoCandidate(0);
        if (seq === this.playSeq) {
          this.startWebTimer(videoEl);
        }
        return;
      }

      // Try adopting a pre-warmed audio element for near-zero-latency gapless transition
      let usingWarmAudio = false;
      if (startPositionMillis === 0 && !track.is_live_stream) {
        const warmEl = audioPhysics.consumePrefetchedAudio(track.id);
        if (warmEl && warmEl.src && warmEl.readyState >= 2) {
          this.webAudio = warmEl;
          usingWarmAudio = true;
        }
      }

      if (!this.webAudio) {
        this.webAudio = new window.Audio();
      }

      const isLive = Boolean(track.is_live_stream);
      const MAX_RETRIES_PER_CANDIDATE = isLive ? 0 : 2;
      const RETRY_BACKOFF_MS = [800, 1800];
      const STALL_TIMEOUT_MS = isLive ? 3000 : 8000;
      const LIVE_START_DEADLINE_MS = 8000;
      let retryCount = 0;
      let desiredResumeSec = isLive ? 0 : startPositionMillis / 1000;
      let shouldAutoPlay = autoPlay;
      let hasStartedPlaying = false;
      let liveDeadlineExpired = false;

      const clearLiveStartDeadline = () => {
        if (this.webLiveStartDeadlineTimer) {
          clearTimeout(this.webLiveStartDeadlineTimer);
          this.webLiveStartDeadlineTimer = null;
        }
      };

      const failLiveStreamUnavailable = () => {
        if (seq !== this.playSeq || hasStartedPlaying) return;
        liveDeadlineExpired = true;
        clearStallWatchdog();
        clearLiveStartDeadline();
        if (this.webRetryTimer) {
          clearTimeout(this.webRetryTimer);
          this.webRetryTimer = null;
        }
        if (this.webAudio) {
          try {
            this.webAudio.onplaying = null;
            this.webAudio.oncanplay = null;
            this.webAudio.onwaiting = null;
            this.webAudio.onstalled = null;
            this.webAudio.onerror = null;
            this.webAudio.pause();
            this.webAudio.removeAttribute('src');
            this.webAudio.load();
          } catch {
            // ignore
          }
        }
        this.emit({
          isPlaying: false,
          isBuffering: false,
          error: 'Stream temporarily unavailable — Retry',
        });
      };

      const ensureCompatibleAudioEl = (candidateUrl: string): HTMLAudioElement => {
        const isCorsSafe = isSameOriginCorsSafeUrl(candidateUrl);
        // Never feed an opaque third-party stream into an element already wired to MediaElementAudioSourceNode
        if (!isCorsSafe && this.webAudio && audioPhysics.isConnectedToWebAudio(this.webAudio)) {
          this.webAudio.pause();
          this.webAudio = new window.Audio();
        }
        if (!this.webAudio) {
          this.webAudio = new window.Audio();
        }
        if (isCorsSafe) {
          this.webAudio.crossOrigin = 'anonymous';
        } else {
          this.webAudio.removeAttribute('crossorigin');
          this.webAudio.crossOrigin = null;
        }
        return this.webAudio;
      };

      const clearStallWatchdog = () => {
        if (this.webStallWatchdogTimer) {
          clearTimeout(this.webStallWatchdogTimer);
          this.webStallWatchdogTimer = null;
        }
      };

      const armStallWatchdog = () => {
        clearStallWatchdog();
        if (!shouldAutoPlay || seq !== this.playSeq || liveDeadlineExpired) return;
        this.webStallWatchdogTimer = setTimeout(() => {
          if (seq !== this.playSeq || liveDeadlineExpired) return;
          const activeEl = this.webAudio;
          if (!activeEl) return;
          // During initial connection, el.play() can remain pending with activeEl.paused === true.
          // Always allow watchdog failover while !hasStartedPlaying; once playing, ignore manual pauses.
          if (hasStartedPlaying && activeEl.paused) return;
          if (!hasStartedPlaying || activeEl.readyState < 3 || activeEl.currentTime === this.lastKnownProgressSec) {
            scheduleRetryOrFallback('stall');
          }
        }, STALL_TIMEOUT_MS);
      };

      // Enforce hard 10-second start timeout for 24/7 live radio streams so UI never spins forever
      if (isLive && shouldAutoPlay) {
        clearLiveStartDeadline();
        this.webLiveStartDeadlineTimer = setTimeout(() => {
          failLiveStreamUnavailable();
        }, LIVE_START_DEADLINE_MS);
      }

      const attachAudioEventHandlers = (el: HTMLAudioElement) => {
        if (this.detachAdaptiveMonitor) {
          try {
            this.detachAdaptiveMonitor();
          } catch {
            // ignore
          }
          this.detachAdaptiveMonitor = null;
        }
        this.detachAdaptiveMonitor = adaptiveStreamService.attachAudioMonitor(el);

        el.onloadedmetadata = () => {
          if (seq !== this.playSeq) return;
          if (desiredResumeSec > 0 && !isLive) {
            try {
              const dur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : desiredResumeSec;
              el.currentTime = Math.min(desiredResumeSec, Math.max(0, dur - 0.5));
            } catch {
              // ignore seek before ready
            }
          }
          el.playbackRate = isLive ? 1 : this.state.playbackRate;
          if (!isLive && Number.isFinite(el.duration) && el.duration > 0) {
            this.healTrackDurationIfNeeded(track, el.duration);
          } else {
            this.emit({
              durationMillis: isLive ? 0 : (track.duration_sec || 0) * 1000,
            });
          }
        };
        el.ondurationchange = () => {
          if (seq !== this.playSeq) return;
          if (!isLive && Number.isFinite(el.duration) && el.duration > 0) {
            this.healTrackDurationIfNeeded(track, el.duration);
          }
        };
        el.onended = () => {
          if (seq !== this.playSeq) return;
          clearStallWatchdog();
          clearLiveStartDeadline();
          this.emit({ isPlaying: false, isBuffering: false });
          this.handleTrackEnded();
        };
        el.onwaiting = () => {
          if (seq !== this.playSeq || liveDeadlineExpired) return;
          this.emit({ isBuffering: true });
          armStallWatchdog();
        };
        el.onstalled = () => {
          if (seq !== this.playSeq || liveDeadlineExpired) return;
          if (!el.paused || !hasStartedPlaying) {
            this.emit({ isBuffering: true });
            armStallWatchdog();
          }
        };
        el.oncanplay = () => {
          if (seq !== this.playSeq || liveDeadlineExpired) return;
          clearStallWatchdog();
          if (!el.paused) {
            hasStartedPlaying = true;
            clearLiveStartDeadline();
          }
          this.emit({ isBuffering: false });
        };
        el.onplaying = () => {
          if (seq !== this.playSeq || liveDeadlineExpired) return;
          hasStartedPlaying = true;
          clearStallWatchdog();
          clearLiveStartDeadline();
          retryCount = 0;
          this.emit({ isBuffering: false, isPlaying: true, error: null });
          if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
            navigator.mediaSession.playbackState = 'playing';
          }
        };
        el.onpause = () => {
          if (seq !== this.playSeq) return;
          clearStallWatchdog();
          if (hasStartedPlaying || !shouldAutoPlay) {
            this.emit({ isPlaying: false, isBuffering: false });
          }
          this.persistResumeIfNeeded(true);
          if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
            navigator.mediaSession.playbackState = 'paused';
          }
        };
        el.onerror = () => {
          if (seq !== this.playSeq || liveDeadlineExpired) return;
          scheduleRetryOrFallback('error');
        };
      };

      const scheduleRetryOrFallback = (reason: 'error' | 'stall') => {
        if (seq !== this.playSeq || liveDeadlineExpired) return;
        clearStallWatchdog();
        if (this.webRetryTimer) {
          clearTimeout(this.webRetryTimer);
          this.webRetryTimer = null;
        }
        if (this.webAudio && Number.isFinite(this.webAudio.currentTime) && this.webAudio.currentTime > 0 && !isLive) {
          desiredResumeSec = this.webAudio.currentTime;
        }

        if (retryCount < MAX_RETRIES_PER_CANDIDATE) {
          const delayMs = RETRY_BACKOFF_MS[retryCount] ?? 1800;
          retryCount += 1;
          this.emit({ isBuffering: true, error: null });
          this.webRetryTimer = setTimeout(() => {
            if (seq !== this.playSeq || liveDeadlineExpired) return;
            loadAudioCandidate(candidateIdx, true);
          }, delayMs);
          return;
        }

        if (candidateIdx + 1 < candidates.length) {
          candidateIdx += 1;
          retryCount = 0;
          this.emit({ isBuffering: true, error: null });
          loadAudioCandidate(candidateIdx, false);
          return;
        }

        clearLiveStartDeadline();
        this.emit({
          isPlaying: false,
          isBuffering: false,
          error: isLive
            ? 'Stream temporarily unavailable — Retry'
            : reason === 'stall'
            ? 'Stream stalled — check your connection and tap Retry.'
            : 'Unable to reach this audio stream right now.',
        });
      };

      const loadAudioCandidate = async (idx: number, isRetry: boolean) => {
        if (seq !== this.playSeq || liveDeadlineExpired) return;
        const candidateUrl = candidates[idx];
        const usePrewarmed = usingWarmAudio && idx === 0 && !isRetry && this.webAudio;
        usingWarmAudio = false;

        const el = usePrewarmed ? this.webAudio! : ensureCompatibleAudioEl(candidateUrl);
        attachAudioEventHandlers(el);

        if (!usePrewarmed) {
          el.src = candidateUrl;
          el.preload = isLive ? 'none' : 'auto';
          if (isRetry || isLive) {
            try {
              el.load();
            } catch {
              // ignore
            }
          }
        }

        el.volume = this.state.isMuted ? 0 : this.state.volume;
        el.muted = this.state.isMuted;
        el.playbackRate = isLive ? 1 : this.state.playbackRate;
        audioPhysics.applyLoudnessNormalization(el, track, this.state.volume, this.state.isMuted);
        audioPhysics.applySmoothTransitionFadeIn(
          el,
          this.lastPlayedTrack,
          track,
          this.state.volume,
          this.state.isMuted
        );

        if (desiredResumeSec > 0 && !isLive && el.readyState >= 1) {
          try {
            el.currentTime = desiredResumeSec;
          } catch {
            // handled in onloadedmetadata
          }
        }

        if (shouldAutoPlay) {
          this.emit({ isBuffering: true, error: null });
          armStallWatchdog();
          try {
            await el.play();
            if (seq !== this.playSeq || liveDeadlineExpired) return;
            hasStartedPlaying = !el.paused;
            clearStallWatchdog();
            if (hasStartedPlaying) {
              clearLiveStartDeadline();
            }
            this.emit({ isPlaying: !el.paused, isBuffering: false, error: null });
            if (seq === this.playSeq) {
              this.startWebTimer(el);
            }
          } catch (err: any) {
            if (seq !== this.playSeq || liveDeadlineExpired) return;
            clearStallWatchdog();
            if (err?.name === 'AbortError') return;
            if (err?.name === 'NotAllowedError') {
              clearLiveStartDeadline();
              shouldAutoPlay = false;
              this.emit({ isPlaying: false, isBuffering: false });
              return;
            }
            scheduleRetryOrFallback('error');
          }
        } else {
          this.emit({ isPlaying: false, isBuffering: false });
          if (seq === this.playSeq) {
            this.startWebTimer(el);
          }
        }
      };

      await loadAudioCandidate(0, false);
      return;
    }

    if (targetMode === 'video') {
      try {
        const vp = this.getNativeVideoPlayer();
        if (!vp) {
          this.emit({ isPlaying: false, isBuffering: false });
          return;
        }
        const isLive = Boolean(track.is_live_stream);
        vp.preservesPitch = true;
        vp.playbackRate = isLive ? 1.0 : this.state.playbackRate;
        this.nativeVideoSubs = [
          vp.addListener('statusChange', (ev) => {
            this.emit({
              isBuffering: ev.status === 'loading',
              durationMillis: isLive
                ? 0
                : (vp.duration || 0) * 1000 || this.state.durationMillis,
            });
          }),
          vp.addListener('playingChange', (ev) => {
            this.emit({ isPlaying: ev.isPlaying });
          }),
          vp.addListener('timeUpdate', (ev) => {
            const pos = (ev.currentTime || 0) * 1000;
            this.emit({
              positionMillis: pos,
              durationMillis: isLive
                ? 0
                : (vp.duration || 0) * 1000 || this.state.durationMillis,
            });
            this.checkABLoopAndSleep(pos);
            this.persistResumeIfNeeded(false);
          }),
          vp.addListener('playToEnd', () => {
            if (!isLive) {
              this.handleTrackEnded();
            }
          }),
        ];
        await vp.replaceAsync({ uri });
        if (!isLive && startPositionMillis > 0) {
          vp.currentTime = startPositionMillis / 1000;
        }
        if (autoPlay) {
          vp.play();
        }
        this.emit({ isPlaying: autoPlay, isBuffering: false });
      } catch {
        this.emit({ isPlaying: false, isBuffering: false });
      }
      return;
    }

    try {
      const player = createAudioPlayer(
        { uri },
        { updateInterval: 450, keepAudioSessionActive: true }
      );
      this.nativeAudioSub = player.addListener(
        'playbackStatusUpdate',
        (status: AudioStatus) => this.handleNativeStatus(status)
      );
      if (!track.is_live_stream && startPositionMillis > 0) {
        await player.seekTo(startPositionMillis / 1000).catch(() => {});
      }
      if (!track.is_live_stream && this.state.playbackRate !== 1.0) {
        player.setPlaybackRate(this.state.playbackRate);
      }
      try {
        player.setActiveForLockScreen(true, {
          title: track.title,
          artist: track.reciter?.name || 'Taffarus',
          albumTitle: track.album_or_collection || 'Taffarus',
          artworkUrl: track.cover_url || undefined,
        });
      } catch {
        // ignore if lock screen metadata unsupported
      }
      if (autoPlay) {
        player.play();
      }
      this.nativeSound = player;
      this.emit({ isPlaying: autoPlay, isBuffering: false });
    } catch {
      this.emit({ isPlaying: false, isBuffering: false });
    }
  }

  private startWebTimer(mediaEl: HTMLMediaElement) {
    if (this.webPositionTimer) clearInterval(this.webPositionTimer);
    this.webPositionTimer = setInterval(() => {
      if (!mediaEl) return;
      const isLive = Boolean(this.state.currentTrack?.is_live_stream);
      const curSec = mediaEl.currentTime || 0;
      const posMillis = curSec * 1000;
      const durMillis = isLive
        ? 0
        : Number.isFinite(mediaEl.duration) && mediaEl.duration > 0
        ? mediaEl.duration * 1000
        : this.state.durationMillis;
      const isPlaying = !mediaEl.paused;
      if (isPlaying && curSec !== this.lastKnownProgressSec) {
        this.lastKnownProgressSec = curSec;
        if (this.webStallWatchdogTimer) {
          clearTimeout(this.webStallWatchdogTimer);
          this.webStallWatchdogTimer = null;
        }
      }
      // Avoid overwriting restored saved positionMillis with 0 before metadata seeks on paused hydrated track
      const effectivePosMillis =
        !isPlaying && posMillis === 0 && this.state.positionMillis > 0 && mediaEl.readyState < 1
          ? this.state.positionMillis
          : posMillis;
      this.emit({
        positionMillis: effectivePosMillis,
        durationMillis: durMillis,
        isPlaying,
      });
      this.checkABLoopAndSleep(effectivePosMillis);
      this.updateTelemetryAndPrefetch(effectivePosMillis, durMillis, isPlaying);
      if (isPlaying) {
        this.persistResumeIfNeeded(false);
      }
    }, 250);
  }

  public handleNativeStatus(status: AudioStatus) {
    if (!status.isLoaded) return;
    const isLive = Boolean(this.state.currentTrack?.is_live_stream);
    const pos = (status.currentTime || 0) * 1000;
    const dur = (status.duration || 0) * 1000;
    const effectiveDur = isLive ? 0 : dur || this.state.durationMillis;
    this.emit({
      isPlaying: status.playing,
      isBuffering: status.isBuffering,
      positionMillis: pos,
      durationMillis: effectiveDur,
    });
    this.checkABLoopAndSleep(pos);
    this.updateTelemetryAndPrefetch(pos, effectiveDur, status.playing);
    this.persistResumeIfNeeded(false);
    if (status.didJustFinish && !isLive) {
      this.handleTrackEnded();
    }
  }

  private async handleTrackEnded() {
    this.evaluatePreviousTrackTelemetry('ended');
    if (this.state.sleepTimerEndOfTrack) {
      this.setSleepTimer(null);
      this.emit({ isPlaying: false });
      return;
    }
    if (this.state.repeatMode === 'one' && this.state.currentTrack) {
      await this.seekTo(0);
      await this.play();
      return;
    }
    if (
      this.queueExplicitlyCleared &&
      this.state.repeatMode !== 'all' &&
      this.state.queueIndex >= this.state.queue.length - 1
    ) {
      this.emit({ isPlaying: false, isBuffering: false });
      return;
    }
    await this.playNext();
  }

  public async play() {
    if (Platform.OS === 'web') {
      const el = this.state.mode === 'video' ? this.webVideo : this.webAudio;
      if ((!el || !el.src) && this.state.currentTrack) {
        await this.playTrack(
          this.state.currentTrack,
          this.state.queue.length > 0 ? this.state.queue : [this.state.currentTrack],
          this.state.currentTrack.is_live_stream ? 0 : this.state.positionMillis,
          this.state.mode,
          true,
          true
        );
        return;
      }
      if (el) {
        try {
          if (
            !this.state.currentTrack?.is_live_stream &&
            this.state.positionMillis > 0 &&
            Math.abs((el.currentTime || 0) * 1000 - this.state.positionMillis) > 1500
          ) {
            try {
              el.currentTime = this.state.positionMillis / 1000;
            } catch {
              // ignore
            }
          }
          await el.play();
          this.emit({ isPlaying: !el.paused, isBuffering: false, error: null });
        } catch {
          this.emit({ isPlaying: false, isBuffering: false });
        }
      }
      return;
    }

    if (this.state.mode === 'video' && this.nativeVideoPlayer) {
      this.nativeVideoPlayer.play();
      this.emit({ isPlaying: true });
      return;
    }

    if (this.nativeSound) {
      this.nativeSound.play();
      this.emit({ isPlaying: true });
    }
  }

  public async pause() {
    this.persistResumeIfNeeded(true);
    if (Platform.OS === 'web') {
      const el = this.state.mode === 'video' ? this.webVideo : this.webAudio;
      if (el) {
        el.pause();
        this.emit({ isPlaying: false });
      }
      return;
    }

    if (this.state.mode === 'video' && this.nativeVideoPlayer) {
      this.nativeVideoPlayer.pause();
      this.emit({ isPlaying: false });
      return;
    }

    if (this.nativeSound) {
      this.nativeSound.pause();
      this.emit({ isPlaying: false });
    }
  }

  public async togglePlayPause() {
    if (this.state.isPlaying) {
      await this.pause();
    } else {
      await this.play();
    }
  }

  public async seekTo(positionMillis: number) {
    if (this.state.currentTrack?.is_live_stream) return;
    const prevPosMillis = this.state.positionMillis || 0;
    const clamped = Math.max(0, positionMillis);

    // Subconscious Micro-Signal Radar: Rewind / Scrub-Back (-5s to -45s) -> 10x signal + heatmap!
    const backwardSec = (prevPosMillis - clamped) / 1000;
    if (this.state.currentTrack && backwardSec >= 5 && backwardSec <= 45) {
      telemetryService.trackEvent(
        {
          event_type: 'rewind_10s',
          item_id: this.state.currentTrack.id,
          rewind_timestamp_sec: Math.round(clamped / 1000),
          duration_listened_sec: Math.round(this.trackListenedSec),
          volume_level: this.state.volume,
          source_surface: 'player_scrubber',
        },
        true
      );
    }

    this.emit({ positionMillis: clamped });
    this.persistResumeIfNeeded(true);

    if (Platform.OS === 'web') {
      const el = this.state.mode === 'video' ? this.webVideo : this.webAudio;
      if (el) {
        el.currentTime = clamped / 1000;
      }
      return;
    }

    if (this.state.mode === 'video' && this.nativeVideoPlayer) {
      this.nativeVideoPlayer.currentTime = clamped / 1000;
      return;
    }

    if (this.nativeSound) {
      await this.nativeSound.seekTo(clamped / 1000).catch(() => {});
    }
  }

  public async setPlaybackRate(rate: number) {
    if (!this.state.currentTrack || this.state.currentTrack.is_live_stream) return;
    this.emit({ playbackRate: rate });
    this.persistResumeIfNeeded(true);
    if (Platform.OS === 'web') {
      if (this.webAudio) this.webAudio.playbackRate = rate;
      if (this.webVideo) this.webVideo.playbackRate = rate;
      return;
    }
    if (this.state.mode === 'video' && this.nativeVideoPlayer) {
      try {
        this.nativeVideoPlayer.playbackRate = rate;
      } catch {
        // ignore
      }
      return;
    }
    if (this.nativeSound) {
      try {
        this.nativeSound.setPlaybackRate(rate);
      } catch {
        // ignore
      }
    }
  }

  public setSleepTimer(option: number | 'end_of_track' | null) {
    if (option !== null && !this.state.currentTrack) return;
    if (this.sleepTimeoutId) {
      clearTimeout(this.sleepTimeoutId);
      this.sleepTimeoutId = null;
    }
    if (option === null) {
      this.emit({ sleepTimerEndsAt: null, sleepTimerEndOfTrack: false });
      return;
    }
    if (option === 'end_of_track') {
      this.emit({ sleepTimerEndsAt: null, sleepTimerEndOfTrack: true });
      return;
    }
    const ms = option * 60 * 1000;
    const endsAt = Date.now() + ms;
    this.emit({ sleepTimerEndsAt: endsAt, sleepTimerEndOfTrack: false });
    this.sleepTimeoutId = setTimeout(() => {
      this.setSleepTimer(null);
      this.pause();
    }, ms);
  }

  public setLoopPointA() {
    if (!this.state.currentTrack || this.state.currentTrack.is_live_stream) return;
    const nowMs = Math.max(0, Math.round(this.getPreciseCurrentTimeMs()));
    this.emit({
      abLoop: {
        aMillis: nowMs,
        bMillis: null,
      },
    });
  }

  public setLoopPointB() {
    if (!this.state.currentTrack || this.state.currentTrack.is_live_stream) return;
    const nowMs = Math.max(0, Math.round(this.getPreciseCurrentTimeMs()));
    const aRaw = this.state.abLoop.aMillis ?? 0;
    const durMs =
      this.state.durationMillis || (this.state.currentTrack.duration_sec || 0) * 1000;
    let a = aRaw;
    let b = nowMs;
    if (b < a) {
      a = nowMs;
      b = aRaw;
    }
    if (b - a < 1000) {
      b = durMs > 0 ? Math.min(durMs, a + 1000) : a + 1000;
    }
    this.emit({
      abLoop: { aMillis: a, bMillis: b },
    });
  }

  public clearABLoop() {
    this.emit({ abLoop: { aMillis: null, bMillis: null } });
  }

  public async switchMode(nextMode: PlaybackMode) {
    const { currentTrack, queue, positionMillis, mode } = this.state;
    if (!currentTrack || mode === nextMode) return;
    if (
      nextMode === 'video' &&
      !currentTrack.video_480p_url &&
      !currentTrack.video_720p_url
    ) {
      return;
    }
    await this.playTrack(currentTrack, queue, positionMillis, nextMode);
  }

  public async playNext() {
    const { queue, queueIndex, isShuffle, repeatMode, currentTrack } = this.state;
    if (queue.length === 0) return;

    let nextIdx = queueIndex + 1;
    if (isShuffle && queue.length > 1) {
      nextIdx = Math.floor(Math.random() * queue.length);
    } else if (nextIdx >= queue.length) {
      if (repeatMode === 'all') {
        nextIdx = 0;
      } else if (currentTrack && !currentTrack.is_live_stream) {
        // Zero Dead Ends: seamlessly refill infinite Autoplay queue
        const added = await this.refillAutoplayQueue(currentTrack);
        if (added.length > 0) {
          const updatedQueue = this.state.queue;
          const playIdx = Math.max(0, updatedQueue.findIndex((t) => t.id === added[0].id));
          await this.playTrack(updatedQueue[playIdx], updatedQueue, 0);
          return;
        }
        this.emit({ isPlaying: false });
        return;
      } else {
        this.emit({ isPlaying: false });
        return;
      }
    }
    await this.playTrack(queue[nextIdx], queue, 0);
  }

  public async playPrevious() {
    const { queue, queueIndex, currentTrack, repeatMode } = this.state;
    if (!currentTrack || currentTrack.is_live_stream) return;

    const precisePosMs = this.getPreciseCurrentTimeMs();
    if (precisePosMs > 3000) {
      await this.seekTo(0);
      return;
    }

    // Step back through actual listening history first (handles single-track clicks, shuffle, and queue skips)
    while (this.playHistory.length > 0) {
      const historyTrack = this.playHistory.pop()!;
      if (historyTrack.id === currentTrack.id) continue;

      if (queueIndex > 0 && queue[queueIndex - 1]?.id === historyTrack.id) {
        await this.playTrack(queue[queueIndex - 1], queue, 0, undefined, true, true);
        return;
      }

      const dedupedQueue = queue.filter((t) => t.id !== historyTrack.id);
      const currentIdx = dedupedQueue.findIndex((t) => t.id === currentTrack.id);
      const insertAt = currentIdx >= 0 ? currentIdx : 0;
      const nextQueue = [
        ...dedupedQueue.slice(0, insertAt),
        historyTrack,
        ...dedupedQueue.slice(insertAt),
      ];
      await this.playTrack(historyTrack, nextQueue, 0, undefined, true, true);
      return;
    }

    if (queueIndex > 0 && queue[queueIndex - 1]) {
      await this.playTrack(queue[queueIndex - 1], queue, 0, undefined, true, true);
      return;
    }

    if (repeatMode === 'all' && queue.length > 1) {
      await this.playTrack(queue[queue.length - 1], queue, 0, undefined, true, true);
      return;
    }

    await this.seekTo(0);
  }

  public toggleShuffle() {
    if (this.state.currentTrack?.is_live_stream) return;
    this.emit({ isShuffle: !this.state.isShuffle });
    this.persistResumeIfNeeded(true);
  }

  public cycleRepeatMode() {
    if (this.state.currentTrack?.is_live_stream) return;
    const order: Array<'off' | 'all' | 'one'> = ['off', 'all', 'one'];
    const next = order[(order.indexOf(this.state.repeatMode) + 1) % order.length];
    this.emit({ repeatMode: next });
    this.persistResumeIfNeeded(true);
  }

  public setVolume(nextVolume: number) {
    const prevVolume = this.state.volume;
    const clamped = Math.max(0, Math.min(1, nextVolume));
    const nextMuted = clamped === 0;
    const delta = clamped - prevVolume;

    // Subconscious Micro-Signal Radar: Volume-Up endorsement / Volume-Down soft rejection
    if (this.state.currentTrack && !this.state.currentTrack.is_live_stream && Math.abs(delta) >= 0.15) {
      telemetryService.trackEvent({
        event_type: delta > 0 ? 'volume_up' : 'volume_down',
        item_id: this.state.currentTrack.id,
        volume_level: clamped,
        volume_delta: Number(delta.toFixed(2)),
        source_surface: 'player_volume',
      });
    }

    this.emit({ volume: clamped, isMuted: nextMuted });
    this.persistResumeIfNeeded(true);
    if (Platform.OS === 'web') {
      if (this.webAudio) {
        audioPhysics.applyLoudnessNormalization(
          this.webAudio,
          this.state.currentTrack,
          clamped,
          nextMuted
        );
      }
      if (this.webVideo) {
        this.webVideo.volume = clamped;
        this.webVideo.muted = nextMuted;
      }
    }
  }

  public toggleMute() {
    const nextMuted = !this.state.isMuted;
    const effectiveVol = nextMuted ? 0 : Math.max(0.25, this.state.volume || 0.8);
    this.emit({ isMuted: nextMuted, volume: nextMuted ? this.state.volume : effectiveVol });
    this.persistResumeIfNeeded(true);
    if (Platform.OS === 'web') {
      if (this.webAudio) {
        audioPhysics.applyLoudnessNormalization(
          this.webAudio,
          this.state.currentTrack,
          nextMuted ? 0 : effectiveVol,
          nextMuted
        );
      }
      if (this.webVideo) {
        this.webVideo.muted = nextMuted;
        this.webVideo.volume = effectiveVol;
      }
    }
  }

  public addToQueue(track: Track) {
    this.queueExplicitlyCleared = false;
    const exists = this.state.queue.some((t) => t.id === track.id);
    if (!exists) {
      const nextQueue = [...this.state.queue, track];
      this.emit({ queue: nextQueue });
      this.persistResumeIfNeeded(true);
    }
  }

  /**
   * Injects a track right after the currently playing item (used by Reflection Clips flywheel).
   */
  public injectNextInQueue(track: Track) {
    this.queueExplicitlyCleared = false;
    const { queue, queueIndex } = this.state;
    const filtered = queue.filter((t, idx) => t.id !== track.id || idx === queueIndex);
    if (filtered.some((t, idx) => t.id === track.id && idx === queueIndex)) {
      return;
    }
    const insertAt = Math.min(filtered.length, Math.max(0, queueIndex + 1));
    const nextQueue = [
      ...filtered.slice(0, insertAt),
      track,
      ...filtered.slice(insertAt),
    ];
    this.emit({ queue: nextQueue });
    prefetchNextTrackAndLyrics(track);
    this.persistResumeIfNeeded(true);
  }

  public removeFromQueue(index: number) {
    if (index < 0 || index >= this.state.queue.length) return;
    if (index === this.state.queueIndex) return;
    const nextQueue = this.state.queue.filter((_, idx) => idx !== index);
    const nextIdx =
      index < this.state.queueIndex ? this.state.queueIndex - 1 : this.state.queueIndex;
    this.emit({ queue: nextQueue, queueIndex: nextIdx });
    this.persistResumeIfNeeded(true);
  }

  public clearUpcomingQueue() {
    this.queueExplicitlyCleared = true;
    const current = this.state.currentTrack;
    if (!current) {
      this.emit({ queue: [], queueIndex: -1 });
      return;
    }
    this.emit({ queue: [current], queueIndex: 0 });
    this.persistResumeIfNeeded(true);
  }

  public reorderQueue(fromIndex: number, toIndex: number) {
    const { queue, queueIndex, currentTrack } = this.state;
    if (
      fromIndex === toIndex ||
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= queue.length ||
      toIndex >= queue.length ||
      fromIndex === queueIndex
    ) {
      return;
    }
    const nextQueue = [...queue];
    const [moved] = nextQueue.splice(fromIndex, 1);
    if (!moved) return;
    nextQueue.splice(toIndex, 0, moved);
    const nextCurrentIdx = currentTrack
      ? nextQueue.findIndex((t) => t.id === currentTrack.id)
      : queueIndex;
    this.emit({
      queue: nextQueue,
      queueIndex: nextCurrentIdx >= 0 ? nextCurrentIdx : queueIndex,
    });
    this.persistResumeIfNeeded(true);
  }

  public async playFromQueueIndex(index: number) {
    const target = this.state.queue[index];
    if (!target) return;
    await this.playTrack(target, this.state.queue, 0);
  }
}

export const mediaEngine = new MediaEngine();
