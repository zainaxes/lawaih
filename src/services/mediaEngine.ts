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
  private sleepTimeoutId: any = null;
  private adhanCheckTimer: any = null;
  private lastAdhanPausedMinute: string | null = null;
  private lastResumeSaveAt = 0;
  private healedTrackIds = new Set<string>();

  // Recommendation telemetry + 15s pre-fetch + infinite Autoplay state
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

  constructor() {
    this.initAudioSession();
    this.startAdhanWatcher();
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

    // 15-Second Multi-Track Speculative Prefetch Engine (Track B & Track C audio + lyrics)
    const remainingMs = durMillis > 0 ? durMillis - posMillis : Infinity;
    if (
      isPlaying &&
      remainingMs <= 15000 &&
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
    if (!force && now - this.lastResumeSaveAt < 5000) return;
    if (!this.state.currentTrack || this.state.currentTrack.is_live_stream) return;
    this.lastResumeSaveAt = now;
    savePlaybackResumeState({
      trackId: this.state.currentTrack.id,
      positionMillis: this.state.positionMillis,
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

    const audioUrl =
      track.audio_320k_url || track.audio_64k_url || track.video_480p_url || '';
    return { uri: audioUrl, isOffline: false };
  }

  private buildWebMediaCandidates(
    track: Track,
    mode: PlaybackMode,
    primaryUri: string,
    isOffline: boolean
  ): string[] {
    if (isOffline || primaryUri.startsWith('blob:') || primaryUri.startsWith('/api/media')) {
      return [primaryUri];
    }

    // For Quran Tilawat reciters with verified Quran.com v4 word segments, pair the exact
    // Quran.com v4 MP3 first (with seamless fallback to DB audio URLs) so word timestamps
    // are 100% locked to the exact spoken syllables.
    const matchedQuranAudio =
      mode === 'audio' ? resolveQuranComMatchedAudio(track) : null;

    const rawCandidates = (
      mode === 'video'
        ? [primaryUri, track.video_720p_url, track.video_480p_url, track.audio_320k_url, track.audio_64k_url]
        : [matchedQuranAudio, primaryUri, track.audio_320k_url, track.audio_64k_url, track.video_480p_url]
    ).filter((u): u is string => Boolean(u && u.trim().length > 0));

    const uniqueRaw = Array.from(new Set(rawCandidates));
    const isHttpsPage =
      typeof window !== 'undefined' && window.location?.protocol === 'https:';

    const directUrls: string[] = [];
    const proxiedUrls: string[] = [];

    for (const url of uniqueRaw) {
      if (url.startsWith('http://')) {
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
    if (
      Platform.OS !== 'web' ||
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator)
    ) {
      return;
    }
    try {
      const rawArt = track.cover_url || track.reciter?.avatar_url || null;
      const safeArt =
        rawArt && (rawArt.startsWith('http://') || rawArt.startsWith('https://'))
          ? `/api/img?url=${encodeURIComponent(rawArt)}`
          : rawArt;
      const artwork = safeArt
        ? [{ src: safeArt, sizes: '512x512', type: 'image/jpeg' }]
        : [];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.reciter?.name || 'Lawaih',
        album: track.album_or_collection || 'Lawaih',
        artwork,
      });

      navigator.mediaSession.setActionHandler('play', () => this.play());
      navigator.mediaSession.setActionHandler('pause', () => this.pause());
      navigator.mediaSession.setActionHandler('previoustrack', () => this.playPrevious());
      navigator.mediaSession.setActionHandler('nexttrack', () => this.playNext());
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number' && !track.is_live_stream) {
          this.seekTo(details.seekTime * 1000);
        }
      });
    } catch {
      // ignore unsupported MediaSession actions
    }
  }

  private async unloadCurrent() {
    if (Platform.OS === 'web') {
      if (this.webPositionTimer) {
        clearInterval(this.webPositionTimer);
        this.webPositionTimer = null;
      }
      if (this.webAudio) {
        this.webAudio.onloadedmetadata = null;
        this.webAudio.ondurationchange = null;
        this.webAudio.onended = null;
        this.webAudio.onwaiting = null;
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

  public async playTrack(
    track: Track,
    queue?: Track[],
    startPositionMillis = 0,
    forcedMode?: PlaybackMode,
    autoPlay = true,
    isFromHistory = false
  ): Promise<void> {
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

      if (!this.webAudio) {
        this.webAudio = new window.Audio();
      }
      const audioEl = this.webAudio;

      const loadAudioCandidate = async (idx: number) => {
        if (seq !== this.playSeq) return;
        audioEl.src = candidates[idx];
        audioEl.preload = 'auto';
        audioEl.volume = this.state.isMuted ? 0 : this.state.volume;
        audioEl.muted = this.state.isMuted;
        audioEl.playbackRate = track.is_live_stream ? 1 : this.state.playbackRate;
        audioPhysics.applyLoudnessNormalization(audioEl, track, this.state.volume, this.state.isMuted);
        audioPhysics.applySmoothTransitionFadeIn(
          audioEl,
          this.lastPlayedTrack,
          track,
          audioEl.volume,
          this.state.isMuted
        );

        if (autoPlay) {
          this.emit({ isBuffering: true, error: null });
          try {
            await audioEl.play();
            if (seq !== this.playSeq) return;
            this.emit({ isPlaying: !audioEl.paused, isBuffering: false, error: null });
          } catch (err: any) {
            if (seq !== this.playSeq) return;
            if (err?.name === 'AbortError') return;
            if (err?.name === 'NotAllowedError') {
              this.emit({ isPlaying: false, isBuffering: false });
              return;
            }
            if (candidateIdx + 1 < candidates.length) {
              candidateIdx += 1;
              await loadAudioCandidate(candidateIdx);
            } else {
              this.emit({
                isPlaying: false,
                isBuffering: false,
                error: 'Unable to reach this audio stream right now.',
              });
            }
          }
        } else {
          this.emit({ isPlaying: false, isBuffering: false });
        }
      };

      audioEl.onloadedmetadata = () => {
        if (seq !== this.playSeq) return;
        if (startPositionMillis > 0 && !track.is_live_stream) {
          audioEl.currentTime = startPositionMillis / 1000;
        }
        audioEl.playbackRate = track.is_live_stream ? 1 : this.state.playbackRate;
        if (!track.is_live_stream && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
          this.healTrackDurationIfNeeded(track, audioEl.duration);
        } else {
          this.emit({
            durationMillis: track.is_live_stream ? 0 : (track.duration_sec || 0) * 1000,
          });
        }
      };
      audioEl.ondurationchange = () => {
        if (seq !== this.playSeq) return;
        if (!track.is_live_stream && Number.isFinite(audioEl.duration) && audioEl.duration > 0) {
          this.healTrackDurationIfNeeded(track, audioEl.duration);
        }
      };
      audioEl.onended = () => {
        if (seq !== this.playSeq) return;
        this.emit({ isPlaying: false, isBuffering: false });
        this.handleTrackEnded();
      };
      audioEl.onwaiting = () => {
        if (seq !== this.playSeq) return;
        this.emit({ isBuffering: true });
      };
      audioEl.oncanplay = () => {
        if (seq !== this.playSeq) return;
        this.emit({ isBuffering: false });
      };
      audioEl.onplaying = () => {
        if (seq !== this.playSeq) return;
        this.emit({ isBuffering: false, isPlaying: true, error: null });
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          navigator.mediaSession.playbackState = 'playing';
        }
      };
      audioEl.onpause = () => {
        if (seq !== this.playSeq) return;
        this.emit({ isPlaying: false, isBuffering: false });
        if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
          navigator.mediaSession.playbackState = 'paused';
        }
      };
      audioEl.onerror = () => {
        if (seq !== this.playSeq) return;
        if (candidateIdx + 1 < candidates.length) {
          candidateIdx += 1;
          loadAudioCandidate(candidateIdx);
        } else {
          this.emit({
            isPlaying: false,
            isBuffering: false,
            error: 'Unable to reach this audio stream right now.',
          });
        }
      };

      await loadAudioCandidate(0);
      if (seq === this.playSeq) {
        this.startWebTimer(audioEl);
      }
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
          artist: track.reciter?.name || 'Lawaih',
          albumTitle: track.album_or_collection || 'Lawaih',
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
      const posMillis = (mediaEl.currentTime || 0) * 1000;
      const durMillis = isLive
        ? 0
        : Number.isFinite(mediaEl.duration)
        ? mediaEl.duration * 1000
        : this.state.durationMillis;
      const isPlaying = !mediaEl.paused;
      this.emit({
        positionMillis: posMillis,
        durationMillis: durMillis,
        isPlaying,
      });
      this.checkABLoopAndSleep(posMillis);
      this.updateTelemetryAndPrefetch(posMillis, durMillis, isPlaying);
      this.persistResumeIfNeeded(false);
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
    await this.playNext();
  }

  public async play() {
    if (Platform.OS === 'web') {
      const el = this.state.mode === 'video' ? this.webVideo : this.webAudio;
      if (el) {
        try {
          await el.play();
          this.emit({ isPlaying: !el.paused, isBuffering: false });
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
    if (!this.state.currentTrack) return;
    this.emit({ playbackRate: rate });
    if (this.state.currentTrack.is_live_stream) return;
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
    this.emit({ isShuffle: !this.state.isShuffle });
  }

  public cycleRepeatMode() {
    const order: Array<'off' | 'all' | 'one'> = ['off', 'all', 'one'];
    const next = order[(order.indexOf(this.state.repeatMode) + 1) % order.length];
    this.emit({ repeatMode: next });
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
    if (Platform.OS === 'web') {
      if (this.webAudio) {
        this.webAudio.muted = nextMuted;
        this.webAudio.volume = effectiveVol;
      }
      if (this.webVideo) {
        this.webVideo.muted = nextMuted;
        this.webVideo.volume = effectiveVol;
      }
    }
  }

  public addToQueue(track: Track) {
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
    const current = this.state.currentTrack;
    if (!current) {
      this.emit({ queue: [], queueIndex: -1 });
      return;
    }
    this.emit({ queue: [current], queueIndex: 0 });
    this.persistResumeIfNeeded(true);
  }

  public async playFromQueueIndex(index: number) {
    const target = this.state.queue[index];
    if (!target) return;
    await this.playTrack(target, this.state.queue, 0);
  }
}

export const mediaEngine = new MediaEngine();
