import { Platform } from 'react-native';
import { Audio, AVPlaybackStatus } from 'expo-av';
import { LiveStream, PlaybackMode, PlaybackState, Track } from '../types/catalog';
import { getOfflineTrack } from './offlineStorage';
import {
  getSalahSettings,
  recordTrackPlayed,
  savePlaybackResumeState,
} from './localUserData';
import { computeSalahSchedule, isAdhanMinuteNow } from './salahService';

type Listener = (state: PlaybackState) => void;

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
  isShuffle: false,
  repeatMode: 'off',
  isOfflinePlayback: false,
  sleepTimerEndsAt: null,
  sleepTimerEndOfTrack: false,
  abLoop: { aMillis: null, bMillis: null },
};

class MediaEngine {
  private state: PlaybackState = { ...INITIAL_STATE };
  private listeners = new Set<Listener>();

  private nativeSound: Audio.Sound | null = null;
  private nativeVideoRef: any = null;

  private webAudio: HTMLAudioElement | null = null;
  private webVideo: HTMLVideoElement | null = null;
  private webPositionTimer: any = null;
  private sleepTimeoutId: any = null;
  private adhanCheckTimer: any = null;
  private lastAdhanPausedMinute: string | null = null;
  private lastResumeSaveAt = 0;

  constructor() {
    this.initAudioSession();
    this.startAdhanWatcher();
  }

  private async initAudioSession() {
    if (Platform.OS !== 'web') {
      try {
        await Audio.setAudioModeAsync({
          allowsRecordingIOS: false,
          staysActiveInBackground: true,
          playsInSilentModeIOS: true,
          shouldDuckAndroid: true,
          playThroughEarpieceAndroid: false,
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

  private emit(partial: Partial<PlaybackState>) {
    this.state = { ...this.state, ...partial };
    this.listeners.forEach((fn) => fn(this.state));
  }

  public registerVideoRef(ref: any) {
    if (Platform.OS === 'web') {
      this.webVideo = ref;
    } else {
      this.nativeVideoRef = ref;
    }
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

  private updateWebMediaSession(track: Track) {
    if (
      Platform.OS !== 'web' ||
      typeof navigator === 'undefined' ||
      !('mediaSession' in navigator)
    ) {
      return;
    }
    try {
      const artwork = track.cover_url
        ? [{ src: track.cover_url, sizes: '512x512', type: 'image/jpeg' }]
        : [];
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.reciter?.name || 'Lawaih',
        album: track.album_or_collection || 'Lawaih',
        artwork,
      });

      navigator.mediaSession.setActionHandler('play', () => this.togglePlayPause());
      navigator.mediaSession.setActionHandler('pause', () => this.togglePlayPause());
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
        this.webAudio.pause();
        this.webAudio.src = '';
      }
      if (this.webVideo) {
        this.webVideo.pause();
      }
      return;
    }

    if (this.nativeSound) {
      try {
        await this.nativeSound.unloadAsync();
      } catch {
        // ignore
      }
      this.nativeSound = null;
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
    autoPlay = true
  ): Promise<void> {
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

    await this.unloadCurrent();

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
    });

    const { uri, isOffline } = await this.resolveStreamUri(track, targetMode);
    if (!uri) {
      this.emit({ isBuffering: false, isPlaying: false });
      return;
    }

    this.emit({ isOfflinePlayback: isOffline });
    if (autoPlay && !track.is_live_stream) {
      recordTrackPlayed(track.id).catch(() => {});
    }
    this.persistResumeIfNeeded(true);

    if (Platform.OS === 'web') {
      this.updateWebMediaSession(track);

      if (targetMode === 'video' && this.webVideo) {
        const videoEl = this.webVideo;
        videoEl.src = uri;
        if (!track.is_live_stream) {
          videoEl.currentTime = startPositionMillis / 1000;
        }
        videoEl.playbackRate = this.state.playbackRate;
        videoEl.onended = () => this.handleTrackEnded();
        if (autoPlay) {
          try {
            await videoEl.play();
            this.emit({ isPlaying: true, isBuffering: false });
          } catch {
            this.emit({ isPlaying: false, isBuffering: false });
          }
        } else {
          this.emit({ isPlaying: false, isBuffering: false });
        }
        this.startWebTimer(videoEl);
        return;
      }

      if (!this.webAudio) {
        this.webAudio = new window.Audio();
      }
      const audioEl = this.webAudio;
      audioEl.src = uri;
      audioEl.preload = 'auto';
      audioEl.playbackRate = track.is_live_stream ? 1 : this.state.playbackRate;
      audioEl.onloadedmetadata = () => {
        if (startPositionMillis > 0 && !track.is_live_stream) {
          audioEl.currentTime = startPositionMillis / 1000;
        }
        audioEl.playbackRate = track.is_live_stream ? 1 : this.state.playbackRate;
        this.emit({
          durationMillis: track.is_live_stream
            ? 0
            : Number.isFinite(audioEl.duration)
            ? audioEl.duration * 1000
            : (track.duration_sec || 0) * 1000,
        });
      };
      audioEl.onended = () => this.handleTrackEnded();
      audioEl.onwaiting = () => this.emit({ isBuffering: true });
      audioEl.onplaying = () => this.emit({ isBuffering: false, isPlaying: true });

      if (autoPlay) {
        try {
          await audioEl.play();
          this.emit({ isPlaying: true, isBuffering: false });
        } catch {
          this.emit({ isPlaying: false, isBuffering: false });
        }
      } else {
        this.emit({ isPlaying: false, isBuffering: false });
      }
      this.startWebTimer(audioEl);
      return;
    }

    if (targetMode === 'video' && this.nativeVideoRef) {
      try {
        await this.nativeVideoRef.loadAsync(
          { uri },
          {
            shouldPlay: autoPlay,
            positionMillis: startPositionMillis,
            rate: this.state.playbackRate,
            shouldCorrectPitch: true,
          }
        );
        this.emit({ isPlaying: autoPlay, isBuffering: false });
      } catch {
        this.emit({ isPlaying: false, isBuffering: false });
      }
      return;
    }

    try {
      const { sound } = await Audio.Sound.createAsync(
        { uri },
        {
          shouldPlay: autoPlay,
          positionMillis: track.is_live_stream ? 0 : startPositionMillis,
          rate: track.is_live_stream ? 1.0 : this.state.playbackRate,
          shouldCorrectPitch: true,
        },
        (status: AVPlaybackStatus) => this.handleNativeStatus(status)
      );
      this.nativeSound = sound;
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
      this.emit({
        positionMillis: posMillis,
        durationMillis: isLive
          ? 0
          : Number.isFinite(mediaEl.duration)
          ? mediaEl.duration * 1000
          : this.state.durationMillis,
        isPlaying: !mediaEl.paused,
      });
      this.checkABLoopAndSleep(posMillis);
      this.persistResumeIfNeeded(false);
    }, 450);
  }

  public handleNativeStatus(status: AVPlaybackStatus) {
    if (!status.isLoaded) return;
    const isLive = Boolean(this.state.currentTrack?.is_live_stream);
    const pos = status.positionMillis || 0;
    this.emit({
      isPlaying: status.isPlaying,
      isBuffering: status.isBuffering,
      positionMillis: pos,
      durationMillis: isLive ? 0 : status.durationMillis || this.state.durationMillis,
    });
    this.checkABLoopAndSleep(pos);
    this.persistResumeIfNeeded(false);
    if (status.didJustFinish && !isLive) {
      this.handleTrackEnded();
    }
  }

  private async handleTrackEnded() {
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
        await el.play().catch(() => {});
        this.emit({ isPlaying: true });
      }
      return;
    }

    if (this.state.mode === 'video' && this.nativeVideoRef) {
      await this.nativeVideoRef.playAsync();
      this.emit({ isPlaying: true });
      return;
    }

    if (this.nativeSound) {
      await this.nativeSound.playAsync();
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

    if (this.state.mode === 'video' && this.nativeVideoRef) {
      await this.nativeVideoRef.pauseAsync();
      this.emit({ isPlaying: false });
      return;
    }

    if (this.nativeSound) {
      await this.nativeSound.pauseAsync();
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
    const clamped = Math.max(0, positionMillis);
    this.emit({ positionMillis: clamped });

    if (Platform.OS === 'web') {
      const el = this.state.mode === 'video' ? this.webVideo : this.webAudio;
      if (el) {
        el.currentTime = clamped / 1000;
      }
      return;
    }

    if (this.state.mode === 'video' && this.nativeVideoRef) {
      await this.nativeVideoRef.setPositionAsync(clamped);
      return;
    }

    if (this.nativeSound) {
      await this.nativeSound.setPositionAsync(clamped);
    }
  }

  public async setPlaybackRate(rate: number) {
    this.emit({ playbackRate: rate });
    if (this.state.currentTrack?.is_live_stream) return;
    if (Platform.OS === 'web') {
      if (this.webAudio) this.webAudio.playbackRate = rate;
      if (this.webVideo) this.webVideo.playbackRate = rate;
      return;
    }
    if (this.state.mode === 'video' && this.nativeVideoRef) {
      await this.nativeVideoRef.setRateAsync?.(rate, true).catch(() => {});
      return;
    }
    if (this.nativeSound) {
      await this.nativeSound.setRateAsync(rate, true).catch(() => {});
    }
  }

  public setSleepTimer(option: number | 'end_of_track' | null) {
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
    this.emit({
      abLoop: {
        aMillis: this.state.positionMillis,
        bMillis: this.state.abLoop.bMillis,
      },
    });
  }

  public setLoopPointB() {
    const a = this.state.abLoop.aMillis ?? 0;
    const b = Math.max(a + 1000, this.state.positionMillis);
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
    const { queue, queueIndex, isShuffle, repeatMode } = this.state;
    if (queue.length === 0) return;

    let nextIdx = queueIndex + 1;
    if (isShuffle && queue.length > 1) {
      nextIdx = Math.floor(Math.random() * queue.length);
    } else if (nextIdx >= queue.length) {
      if (repeatMode === 'all') {
        nextIdx = 0;
      } else {
        this.emit({ isPlaying: false });
        return;
      }
    }
    await this.playTrack(queue[nextIdx], queue, 0);
  }

  public async playPrevious() {
    const { queue, queueIndex, positionMillis } = this.state;
    if (queue.length === 0) return;
    if (positionMillis > 4000) {
      await this.seekTo(0);
      return;
    }
    const prevIdx = queueIndex - 1 < 0 ? queue.length - 1 : queueIndex - 1;
    await this.playTrack(queue[prevIdx], queue, 0);
  }

  public toggleShuffle() {
    this.emit({ isShuffle: !this.state.isShuffle });
  }

  public cycleRepeatMode() {
    const order: Array<'off' | 'all' | 'one'> = ['off', 'all', 'one'];
    const next = order[(order.indexOf(this.state.repeatMode) + 1) % order.length];
    this.emit({ repeatMode: next });
  }

  public addToQueue(track: Track) {
    const exists = this.state.queue.some((t) => t.id === track.id);
    if (!exists) {
      const nextQueue = [...this.state.queue, track];
      this.emit({ queue: nextQueue });
      this.persistResumeIfNeeded(true);
    }
  }
}

export const mediaEngine = new MediaEngine();
