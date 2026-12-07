import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE, Z_INDEX } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { SmartArtwork } from './SmartArtwork';
import { audioPhysics } from '../services/audioPhysics';
import {
  LyricsPayload,
  SyncedLyricLine,
  fetchSyncedLyrics,
  prefetchSyncedLyrics,
} from '../services/lyricsService';
import {
  LamhatClip,
  consumePrewarmedLamhatAudio,
  consumePrewarmedLamhatFeed,
  fetchLamhatFeed,
  lamhatClipToTrack,
  pinTrackToQuickPicks,
  sendLamhatEvent,
} from '../services/phase2Service';
import { Track } from '../types/catalog';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { Z_LOCAL } from '../theme/zIndex';

interface LamhatPlayerProps {
  seedTrackId?: string;
  manageMainAudioInShell?: boolean;
  onClose?: () => void;
  onHandoffToFullTrack?: (track: Track, currentMillis: number, openMushaf: boolean) => void;
}

const LAMHAT_MOOD_FILTERS = [
  { id: '', label: 'For You' },
  { id: 'quran', label: 'Quran' },
  { id: 'naats', label: 'Naat Sharif' },
  { id: 'bayans', label: 'Bayans' },
  { id: 'calm', label: 'Serene' },
] as const;

function resolveClipAudioUrl(rawUrl: string): string {
  if (!rawUrl) return '';
  if (Platform.OS !== 'web') return rawUrl;
  if (rawUrl.startsWith('/') || rawUrl.startsWith('blob:')) return rawUrl;
  try {
    const u = new URL(rawUrl);
    const h = u.hostname.toLowerCase();
    if (
      h.endsWith('r2.dev') ||
      h.endsWith('zainaxes.com') ||
      h.endsWith('quranicaudio.com') ||
      h.endsWith('islamic.network') ||
      h.endsWith('mp3quran.net')
    ) {
      return rawUrl;
    }
    return `/api/media?url=${encodeURIComponent(rawUrl)}`;
  } catch {
    return rawUrl;
  }
}

function formatClipSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const m = Math.floor(s / 60);
  const rem = s % 60;
  return `${m}:${rem < 10 ? '0' : ''}${rem}`;
}

function findActiveLyricLine(
  payload: LyricsPayload | null | undefined,
  currentSec: number
): SyncedLyricLine | null {
  if (!payload || !payload.lines || payload.lines.length === 0) return null;
  for (let i = payload.lines.length - 1; i >= 0; i -= 1) {
    const line = payload.lines[i];
    if (currentSec >= line.start - 0.15) {
      return line;
    }
  }
  return payload.lines[0];
}

export const LamhatPlayer: React.FC<LamhatPlayerProps> = ({
  seedTrackId,
  manageMainAudioInShell = false,
  onClose,
  onHandoffToFullTrack,
}) => {
  const {
    catalog,
    playback,
    playTrack,
    togglePlayPause,
    likedTrackIds,
    toggleLike,
    playlists,
    createPlaylist,
    addTrackToPlaylist,
    addToQueue,
    showToast,
  } = useLawaih();

  const [activeMood, setActiveMood] = useState<string>('');
  const [clips, setClips] = useState<LamhatClip[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [showTranslation, setShowTranslation] = useState<boolean>(true);
  const [currentSec, setCurrentSec] = useState<number>(0);
  const [loopCount, setLoopCount] = useState<number>(1);
  const [lyricsByTrackId, setLyricsByTrackId] = useState<Record<string, LyricsPayload>>({});
  const [playlistPickerClip, setPlaylistPickerClip] = useState<LamhatClip | null>(null);

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const prebufferPoolRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const activeClipStartWallRef = useRef<number>(Date.now());
  const watchAccumSecRef = useRef<number>(0);
  const lastTimeUpdateWallRef = useRef<number>(Date.now());
  const loopCountRef = useRef<number>(1);
  const replayReportedRef = useRef<Set<string>>(new Set());
  const completeReportedRef = useRef<Set<string>>(new Set());
  const activeClipRef = useRef<LamhatClip | null>(null);

  const likedSet = useMemo(() => new Set(likedTrackIds), [likedTrackIds]);

  // Pause main global audio engine while viewing vertical Lamhat clips (unless AppShell owns atomic save/restore)
  useEffect(() => {
    if (!manageMainAudioInShell && playback.isPlaying) {
      togglePlayPause().catch(() => {});
    }
    // Only run on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load ranked 15-clip vertical feed (hydrates instantly from idle pre-warm when available)
  useEffect(() => {
    let alive = true;
    const warmFeed = !activeMood && !seedTrackId ? consumePrewarmedLamhatFeed() : null;
    if (warmFeed && warmFeed.length > 0) {
      const firstWarmAudio = consumePrewarmedLamhatAudio(warmFeed[0].track_id);
      if (firstWarmAudio) {
        prebufferPoolRef.current.set(warmFeed[0].track_id, firstWarmAudio);
      }
      setClips(warmFeed);
      setActiveIndex(0);
      setLoading(false);
      if (feedContainerRef.current) {
        feedContainerRef.current.scrollTop = 0;
      }
      return () => {
        alive = false;
      };
    }

    setLoading(true);
    fetchLamhatFeed({
      mood: activeMood || undefined,
      seedTrackId: activeMood ? undefined : seedTrackId,
      limit: 15,
      fallbackTracks: catalog?.tracks || [],
    })
      .then((list) => {
        if (!alive) return;
        setClips(list);
        setActiveIndex(0);
        if (feedContainerRef.current) {
          feedContainerRef.current.scrollTop = 0;
        }
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [activeMood, seedTrackId, catalog?.tracks]);

  const activeClip = clips[activeIndex] || null;
  activeClipRef.current = activeClip;

  // Fetch synced Mushaf / verified Whisper captions for active clip + prefetch N+1 & N+2
  useEffect(() => {
    if (!activeClip) return;
    let alive = true;
    const activeTrack = lamhatClipToTrack(activeClip);

    if (!lyricsByTrackId[activeClip.track_id]) {
      fetchSyncedLyrics(activeTrack, activeClip.duration_sec)
        .then((payload) => {
          if (alive && payload) {
            setLyricsByTrackId((prev) => ({ ...prev, [activeClip.track_id]: payload }));
          }
        })
        .catch(() => {});
    }

    // Speculative 2-clip pre-buffering (N+1 and N+2): audio chunks, artwork, and synced lyrics
    const upcoming = [clips[activeIndex + 1], clips[activeIndex + 2]].filter(Boolean) as LamhatClip[];
    audioPhysics.speculativePrefetchUpcoming(clips.map(lamhatClipToTrack), activeIndex);

    for (const nextClip of upcoming) {
      try {
        prefetchSyncedLyrics(lamhatClipToTrack(nextClip));
      } catch {
        // ignore prefetch error
      }
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        const src = resolveClipAudioUrl(nextClip.r2_audio_url || nextClip.audio_url);
        if (src && !prebufferPoolRef.current.has(nextClip.track_id)) {
          const preAudio = new window.Audio();
          preAudio.preload = 'auto';
          preAudio.src = src;
          try {
            preAudio.currentTime = nextClip.clip_start_sec;
          } catch {
            // Seek applied on metadata load
          }
          prebufferPoolRef.current.set(nextClip.track_id, preAudio);
        }
      }
    }

    // Keep prebuffer pool compact (<= 4 warm elements)
    if (prebufferPoolRef.current.size > 4) {
      const keepIds = new Set([
        activeClip.track_id,
        ...upcoming.map((c) => c.track_id),
      ]);
      for (const [id, el] of prebufferPoolRef.current.entries()) {
        if (!keepIds.has(id)) {
          el.pause();
          el.removeAttribute('src');
          prebufferPoolRef.current.delete(id);
        }
      }
    }

    return () => {
      alive = false;
    };
  }, [activeClip, activeIndex, clips, lyricsByTrackId]);

  // Evaluate previous clip exit signal (clip_skip_fast <3s prunes similar clips from remaining stack)
  const flushPreviousClipSignal = useCallback(
    (prevClip: LamhatClip | null) => {
      if (!prevClip) return;
      const watchedSec = Math.max(
        watchAccumSecRef.current,
        (Date.now() - activeClipStartWallRef.current) / 1000
      );
      const clipDur = Math.max(15, prevClip.clip_end_sec - prevClip.clip_start_sec);

      if (watchedSec < 3.0) {
        sendLamhatEvent({
          trackId: prevClip.track_id,
          eventType: 'clip_skip_fast',
          watchSec: watchedSec,
          clipDurationSec: clipDur,
          categorySlug: prevClip.category_slug,
        }).then((res) => {
          if (res.pruneSimilarFromStack && prevClip.reciter_id) {
            setClips((prev) =>
              prev.filter((c, idx) => idx <= activeIndex || c.reciter_id !== prevClip.reciter_id)
            );
          }
        });
      } else if (watchedSec / clipDur >= 0.8 && !completeReportedRef.current.has(prevClip.track_id)) {
        completeReportedRef.current.add(prevClip.track_id);
        sendLamhatEvent({
          trackId: prevClip.track_id,
          eventType: 'clip_complete',
          watchSec: watchedSec,
          clipDurationSec: clipDur,
          categorySlug: prevClip.category_slug,
        }).catch(() => {});
      }
    },
    [activeIndex]
  );

  // Core windowed audio engine: zero-duplicate-storage Range seek + 300ms loop micro-fade + -14 LUFS
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !activeClip) return;

    const prevAudio = audioRef.current;
    if (prevAudio) {
      prevAudio.pause();
    }

    activeClipStartWallRef.current = Date.now();
    lastTimeUpdateWallRef.current = Date.now();
    watchAccumSecRef.current = 0;
    loopCountRef.current = 1;
    setLoopCount(1);
    setCurrentSec(activeClip.clip_start_sec);

    const src = resolveClipAudioUrl(activeClip.r2_audio_url || activeClip.audio_url);
    const warmAudio = prebufferPoolRef.current.get(activeClip.track_id);
    const el = warmAudio || new window.Audio();
    if (!warmAudio) {
      el.preload = 'auto';
      el.src = src;
    }
    el.muted = isMuted;
    audioRef.current = el;

    const targetVolume = isMuted ? 0 : 0.88;
    const clipTrackObj = Object.assign(lamhatClipToTrack(activeClip), { lufs: activeClip.lufs ?? -14.0 });
    audioPhysics.applyLoudnessNormalization(el, clipTrackObj, targetVolume, isMuted);

    const runLoopMicroFadeIn = (audioEl: HTMLAudioElement, destVol: number, durationMs = 300) => {
      if (isMuted || destVol <= 0) return;
      const startVol = Math.min(destVol, 0.12);
      try {
        audioEl.volume = startVol;
      } catch {
        return;
      }
      const steps = 6;
      const interval = Math.max(25, Math.round(durationMs / steps));
      let step = 0;
      const tId = setInterval(() => {
        step += 1;
        const frac = Math.min(1, step / steps);
        try {
          audioEl.volume = Math.max(0, Math.min(1, startVol + (destVol - startVol) * frac));
        } catch {
          clearInterval(tId);
        }
        if (step >= steps) clearInterval(tId);
      }, interval);
    };

    const startSec = activeClip.clip_start_sec;
    const endSec = Math.max(startSec + 15, activeClip.clip_end_sec);
    const clipDur = endSec - startSec;

    const seekAndPlay = () => {
      try {
        if (Math.abs(el.currentTime - startSec) > 0.75) {
          el.currentTime = startSec;
        }
      } catch {
        // ignore seek error before metadata
      }
      if (!isPaused) {
        runLoopMicroFadeIn(el, targetVolume, 280);
        el.play().catch(() => {});
      }
    };

    const onLoadedMetadata = () => {
      seekAndPlay();
    };

    const onTimeUpdate = () => {
      const t = el.currentTime;
      setCurrentSec(t);

      const now = Date.now();
      const dt = Math.min(1.5, Math.max(0, (now - lastTimeUpdateWallRef.current) / 1000));
      lastTimeUpdateWallRef.current = now;
      if (!el.paused) {
        watchAccumSecRef.current += dt;
      }

      // Gentle 300ms fade-out approaching loop boundary
      const remaining = endSec - t;
      if (!isMuted && remaining <= 0.35 && remaining > 0) {
        const ratio = Math.max(0.05, remaining / 0.35);
        el.volume = Math.max(0, Math.min(1, targetVolume * ratio));
      }

      // Detect >=80% clip completion
      if (
        t - startSec >= clipDur * 0.8 &&
        !completeReportedRef.current.has(activeClip.track_id)
      ) {
        completeReportedRef.current.add(activeClip.track_id);
        sendLamhatEvent({
          trackId: activeClip.track_id,
          eventType: 'clip_complete',
          watchSec: watchAccumSecRef.current,
          clipDurationSec: clipDur,
          categorySlug: activeClip.category_slug,
        }).catch(() => {});
      }

      // Detect Loop / Replay >= 1.5x (Strongest Shorts-to-Full-Track Flywheel Signal)
      const totalLoopsCompleted = watchAccumSecRef.current / Math.max(15, clipDur);
      if (
        totalLoopsCompleted >= 1.5 &&
        !replayReportedRef.current.has(activeClip.track_id)
      ) {
        replayReportedRef.current.add(activeClip.track_id);
        pinTrackToQuickPicks(activeClip.track_id);
        const fullTrack = lamhatClipToTrack(activeClip);
        addToQueue(fullTrack);
        showToast('Replayed! Added full track to Up Next & Quick Picks');
        sendLamhatEvent({
          trackId: activeClip.track_id,
          eventType: 'clip_replay',
          watchSec: watchAccumSecRef.current,
          clipDurationSec: clipDur,
          replayCount: Number(totalLoopsCompleted.toFixed(2)),
          categorySlug: activeClip.category_slug,
        }).catch(() => {});
      }

      // Smooth loop wrap-around at clip_end_sec
      if (t >= endSec - 0.08) {
        loopCountRef.current += 1;
        setLoopCount(loopCountRef.current);
        try {
          el.currentTime = startSec;
        } catch {
          // ignore
        }
        if (!isMuted) {
          runLoopMicroFadeIn(el, targetVolume, 300);
        }
      }
    };

    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('timeupdate', onTimeUpdate);

    if (el.readyState >= 1) {
      seekAndPlay();
    } else {
      el.load();
    }

    return () => {
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeClip?.track_id]);

  // Sync play/pause & mute controls to live clip element
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = isMuted;
    if (isPaused) {
      el.pause();
    } else {
      el.play().catch(() => {});
    }
  }, [isPaused, isMuted]);

  // Cleanup all audio elements on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      for (const el of prebufferPoolRef.current.values()) {
        el.pause();
        el.removeAttribute('src');
      }
      prebufferPoolRef.current.clear();
    };
  }, []);

  // Scroll-snap active clip detector (60fps vertical swiping)
  const handleScroll = useCallback(() => {
    const container = feedContainerRef.current;
    if (!container || clips.length === 0) return;
    const h = container.clientHeight || window.innerHeight;
    if (h <= 0) return;
    const nextIdx = Math.max(0, Math.min(clips.length - 1, Math.round(container.scrollTop / h)));
    if (nextIdx !== activeIndex) {
      flushPreviousClipSignal(clips[activeIndex] || null);
      setActiveIndex(nextIdx);
      setIsPaused(false);
    }
  }, [activeIndex, clips, flushPreviousClipSignal]);

  const jumpToClip = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(clips.length - 1, targetIdx));
      if (feedContainerRef.current) {
        feedContainerRef.current.scrollTo({
          top: clamped * feedContainerRef.current.clientHeight,
          behavior: 'smooth',
        });
      }
      if (clamped !== activeIndex) {
        flushPreviousClipSignal(clips[activeIndex] || null);
        setActiveIndex(clamped);
        setIsPaused(false);
      }
    },
    [activeIndex, clips, flushPreviousClipSignal]
  );

  // Keyboard arrow up/down navigation on desktop
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        jumpToClip(activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        jumpToClip(activeIndex - 1);
      } else if (e.code === 'Space') {
        e.preventDefault();
        setIsPaused((p) => !p);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeIndex, jumpToClip]);

  // Seamless Zero-Cut Handoff ("Listen to Full Surah / Lecture")
  const handleConvertToFullTrack = useCallback(
    async (clip: LamhatClip) => {
      const exactMillis = Math.max(
        0,
        Math.round((audioRef.current?.currentTime ?? clip.clip_start_sec) * 1000)
      );
      if (audioRef.current) {
        audioRef.current.pause();
      }

      const fullTrack = lamhatClipToTrack(clip);
      const upcomingFullTracks = clips
        .slice(activeIndex + 1, activeIndex + 8)
        .map(lamhatClipToTrack);

      pinTrackToQuickPicks(clip.track_id);
      sendLamhatEvent({
        trackId: clip.track_id,
        eventType: 'clip_convert_full',
        watchSec: watchAccumSecRef.current,
        clipDurationSec: Math.max(15, clip.clip_end_sec - clip.clip_start_sec),
        replayCount: loopCountRef.current,
        categorySlug: clip.category_slug,
      }).catch(() => {});

      await playTrack(fullTrack, [fullTrack, ...upcomingFullTracks], exactMillis);

      if (onHandoffToFullTrack) {
        onHandoffToFullTrack(fullTrack, exactMillis, true);
      } else if (onClose) {
        onClose();
      }
    },
    [activeIndex, clips, onClose, onHandoffToFullTrack, playTrack]
  );

  const handleShareClip = useCallback(
    async (clip: LamhatClip) => {
      const shareUrl =
        clip.deep_link || `https://lawaih.zainaxes.com/lamhat?clip=${encodeURIComponent(clip.track_id)}`;
      if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
        try {
          if (navigator.share) {
            await navigator.share({
              title: `${clip.title} — ${clip.reciter_name}`,
              text: 'Listen to this reflection on Lawaih',
              url: shareUrl,
            });
            return;
          }
          if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(shareUrl);
            showToast('Clip link copied to clipboard');
            return;
          }
        } catch {
          // ignore cancel
        }
      }
      showToast('Share link ready');
    },
    [showToast]
  );

  const handleScrubClip = useCallback(
    (clip: LamhatClip, frac: number) => {
      const el = audioRef.current;
      if (!el) return;
      const start = clip.clip_start_sec;
      const end = Math.max(start + 15, clip.clip_end_sec);
      const nextTime = start + Math.max(0, Math.min(1, frac)) * (end - start);
      try {
        el.currentTime = nextTime;
        setCurrentSec(nextTime);
      } catch {
        // ignore
      }
    },
    []
  );

  // Native fallback view
  if (Platform.OS !== 'web') {
    return (
      <View style={nativeStyles.root}>
        <View style={nativeStyles.header}>
          <Text style={nativeStyles.title}>Lamhat Clips</Text>
          {onClose ? (
            <TouchableOpacity onPress={onClose} style={nativeStyles.closeBtn}>
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          ) : null}
        </View>
        {activeClip ? (
          <View style={nativeStyles.card}>
            <Text style={nativeStyles.clipTitle}>{activeClip.title}</Text>
            <Text style={nativeStyles.clipSub}>{activeClip.reciter_name}</Text>
            <TouchableOpacity
              style={nativeStyles.fullBtn}
              onPress={() => handleConvertToFullTrack(activeClip)}
            >
              <Ionicons name="play" size={18} color={LAWAIH_TOKENS.bgVoid} />
              <Text style={nativeStyles.fullBtnText}>
                {activeClip.category_slug === 'quran' ? 'Listen to Full Surah' : 'Listen to Full Lecture'}
              </Text>
            </TouchableOpacity>
          </View>
        ) : null}
      </View>
    );
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: Z_INDEX.DRAWER_PANEL,
        backgroundColor: ENCORE.bgVoid,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* Ambient Ken Burns animation keyframes */}
      <style>{`
        @keyframes lamhatKenBurns {
          0% { transform: scale(1.12) translate3d(0px, 0px, 0px); }
          50% { transform: scale(1.22) translate3d(-12px, -10px, 0px); }
          100% { transform: scale(1.12) translate3d(0px, 0px, 0px); }
        }
        .lamhat-scroll-feed::-webkit-scrollbar { display: none; }
      `}</style>

      {/* Minimal Floating Top Header + Mood Chips */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: Z_LOCAL.CHROME,
          padding:
            'calc(16px + var(--sat)) max(18px, env(safe-area-inset-right)) 12px max(18px, env(safe-area-inset-left))',
          background: 'linear-gradient(180deg, rgba(0,0,0,0.82) 0%, rgba(0,0,0,0) 100%)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          pointerEvents: 'none',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            pointerEvents: 'auto',
            overflowX: 'auto',
          }}
          className="encore-no-scrollbar"
        >
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 16,
              fontWeight: 800,
              letterSpacing: -0.3,
              flexShrink: 0,
              marginRight: 6,
            }}
          >
            <Ionicons name="sparkles" size={18} color={ENCORE.accentGreen} />
            <span>Lamhat</span>
          </div>

          {LAMHAT_MOOD_FILTERS.map((m) => {
            const selected = activeMood === m.id;
            return (
              <button
                key={m.id || 'all'}
                type="button"
                onClick={() => setActiveMood(m.id)}
                style={{
                  height: 30,
                  padding: '0 12px',
                  borderRadius: 9999,
                  border: selected ? '1px solid rgba(52, 136, 136,0.75)' : '1px solid rgba(255,255,255,0.16)',
                  backgroundColor: selected ? 'rgba(52, 136, 136,0.2)' : 'rgba(18,18,18,0.55)',
                  backdropFilter: 'blur(12px)',
                  color: selected ? ENCORE.accentGreen : '#FFFFFF',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {m.label}
              </button>
            );
          })}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, pointerEvents: 'auto' }}>
          <button
            type="button"
            aria-label={isMuted ? 'Unmute clip' : 'Mute clip'}
            onClick={() => setIsMuted((m) => !m)}
            style={{
              width: 36,
              height: 36,
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.16)',
              backgroundColor: 'rgba(18,18,18,0.65)',
              backdropFilter: 'blur(12px)',
              color: LAWAIH_TOKENS.textPrimary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Ionicons name={isMuted ? 'volume-mute' : 'volume-high'} size={18} color="#FFFFFF" />
          </button>

          {onClose ? (
            <button
              type="button"
              aria-label="Close Lamhat"
              onClick={onClose}
              style={{
                width: 36,
                height: 36,
                borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.16)',
                backgroundColor: 'rgba(18,18,18,0.65)',
                backdropFilter: 'blur(12px)',
                color: LAWAIH_TOKENS.textPrimary,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              <Ionicons name="close" size={20} color="#FFFFFF" />
            </button>
          ) : null}
        </div>
      </div>

      {/* Full-Viewport 60fps Vertical Scroll-Snap Stack */}
      {loading && clips.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            color: ENCORE.textSecondary,
          }}
        >
          <Ionicons name="sparkles" size={32} color={ENCORE.accentGreen} />
          <span style={{ fontSize: 15, fontWeight: 700, color: LAWAIH_TOKENS.textPrimary }}>
            Preparing your Lamhat reflections…
          </span>
        </div>
      ) : clips.length === 0 ? (
        <div
          style={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            color: ENCORE.textSecondary,
          }}
        >
          <span style={{ fontSize: 16, fontWeight: 700, color: LAWAIH_TOKENS.textPrimary }}>
            No clips available for this mood yet
          </span>
          <button
            type="button"
            onClick={() => setActiveMood('')}
            style={{
              height: 38,
              padding: '0 20px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: ENCORE.accentGreen,
              color: LAWAIH_TOKENS.bgVoid,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Back to For You
          </button>
        </div>
      ) : (
        <div
          ref={feedContainerRef}
          onScroll={handleScroll}
          className="lamhat-scroll-feed"
          style={{
            height: '100dvh',
            width: '100%',
            overflowY: 'scroll',
            scrollSnapType: 'y mandatory',
            WebkitOverflowScrolling: 'touch',
            overscrollBehaviorY: 'contain',
          }}
        >
          {clips.map((clip, idx) => {
            const isActive = idx === activeIndex;
            const clipDur = Math.max(15, clip.clip_end_sec - clip.clip_start_sec);
            const relProgress = isActive
              ? Math.max(0, Math.min(1, (currentSec - clip.clip_start_sec) / clipDur))
              : 0;
            const isLiked = likedSet.has(clip.track_id);
            const lyrics = lyricsByTrackId[clip.track_id];
            const activeLine = isActive
              ? findActiveLyricLine(lyrics, currentSec)
              : lyrics?.lines?.[0] || null;
            const isQuran = clip.category_slug === 'quran' || clip.surah_number != null;

            return (
              <section
                key={`${clip.track_id}-${idx}`}
                style={{
                  position: 'relative',
                  height: '100dvh',
                  width: '100%',
                  scrollSnapAlign: 'start',
                  scrollSnapStop: 'always',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  overflow: 'hidden',
                  backgroundColor: '#050807',
                }}
              >
                {/* Ambient Full-Bleed Blurred SmartArtwork with Slow Ken Burns Parallax */}
                <div
                  style={{
                    position: 'absolute',
                    inset: -24,
                    filter: 'blur(42px) saturate(1.25) brightness(0.42)',
                    animation: isActive ? 'lamhatKenBurns 22s ease-in-out infinite' : 'none',
                    willChange: 'transform',
                    pointerEvents: 'none',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <SmartArtwork
                    uri={clip.artwork_url || clip.reciter_avatar_url}
                    title={clip.title}
                    categoryHint={clip.category_slug}
                    size={900}
                    borderRadius={0}
                  />
                </div>

                {/* Soft cinematic vignette */}
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    background:
                      'radial-gradient(circle at 50% 42%, rgba(0,0,0,0.12) 0%, rgba(0,0,0,0.72) 78%, rgba(0,0,0,0.94) 100%)',
                    pointerEvents: 'none',
                  }}
                />

                {/* Tap-to-Pause Center Stage: Kinetic Synced Word-by-Word Mushaf / Transcript */}
                <div
                  onClick={() => isActive && setIsPaused((p) => !p)}
                  style={{
                    position: 'relative',
                    zIndex: 5,
                    width: '100%',
                    maxWidth: 680,
                    height: '100%',
                    padding:
                      'calc(84px + var(--sat)) max(86px, calc(76px + env(safe-area-inset-right))) calc(110px + var(--sab)) max(24px, env(safe-area-inset-left))',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    userSelect: 'none',
                  }}
                >
                  {/* Top subtle provenance badge */}
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    {clip.is_exploration ? (
                      <span
                        style={{
                          padding: '4px 10px',
                          borderRadius: 9999,
                          backgroundColor: 'rgba(61,145,244,0.22)',
                          border: '1px solid rgba(61,145,244,0.45)',
                          color: '#93C5FD',
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        Rising Sunni Voice
                      </span>
                    ) : null}
                    {clip.hook_source === 'rewind_heatmap' ? (
                      <span
                        style={{
                          padding: '4px 10px',
                          borderRadius: 9999,
                          backgroundColor: 'rgba(52, 136, 136,0.18)',
                          border: '1px solid rgba(52, 136, 136,0.4)',
                          color: ENCORE.accentGreen,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        Most Replayed Moment
                      </span>
                    ) : null}
                  </div>

                  {/* Center Kinetic Caption / Word-by-Word Mushaf */}
                  <div
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      textAlign: 'center',
                      gap: 16,
                      padding: '0 8px',
                    }}
                  >
                    <div
                      style={{
                        borderRadius: 16,
                        overflow: 'hidden',
                        boxShadow: '0 20px 48px rgba(0,0,0,0.55)',
                        border: '1px solid rgba(255,255,255,0.12)',
                      }}
                    >
                      <SmartArtwork
                        uri={clip.artwork_url || clip.reciter_avatar_url}
                        title={clip.title}
                        categoryHint={clip.category_slug}
                        size={112}
                        borderRadius={16}
                      />
                    </div>

                    {activeLine ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 560 }}>
                        <p
                          dir={lyrics?.is_rtl ? 'rtl' : 'ltr'}
                          style={{
                            margin: 0,
                            fontSize: isQuran ? 28 : 22,
                            lineHeight: isQuran ? 1.75 : 1.45,
                            fontWeight: 700,
                            color: LAWAIH_TOKENS.textPrimary,
                            fontFamily: isQuran
                              ? "'Noto Naskh Arabic', 'Amiri', serif"
                              : "'Plus Jakarta Sans', 'Noto Nastaliq Urdu', sans-serif",
                            textShadow: '0 4px 20px rgba(0,0,0,0.65)',
                          }}
                        >
                          {activeLine.words && activeLine.words.length > 0
                            ? activeLine.words.map((w, wi) => {
                                const wActive =
                                  isActive && currentSec >= w.start - 0.08 && currentSec <= w.end + 0.12;
                                const wPast = isActive && currentSec > w.end + 0.12;
                                return (
                                  <span
                                    key={`${wi}-${w.word}`}
                                    style={{
                                      color: wActive
                                        ? ENCORE.accentGreen
                                        : wPast
                                        ? '#FFFFFF'
                                        : 'rgba(255,255,255,0.68)',
                                      transition: 'color 120ms ease',
                                    }}
                                  >
                                    {w.word}{' '}
                                  </span>
                                );
                              })
                            : activeLine.text}
                        </p>

                        {showTranslation && (activeLine.translation || activeLine.translationEn) ? (
                          <p
                            style={{
                              margin: 0,
                              fontSize: 15,
                              lineHeight: 1.55,
                              color: 'rgba(255,255,255,0.82)',
                              fontWeight: 500,
                              textShadow: '0 2px 12px rgba(0,0,0,0.6)',
                            }}
                          >
                            {activeLine.translationEn || activeLine.translation}
                          </p>
                        ) : null}
                      </div>
                    ) : (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxWidth: 520 }}>
                        <p
                          style={{
                            margin: 0,
                            fontSize: 22,
                            lineHeight: 1.4,
                            fontWeight: 800,
                            color: LAWAIH_TOKENS.textPrimary,
                            textShadow: '0 4px 18px rgba(0,0,0,0.6)',
                          }}
                        >
                          {clip.caption_preview || clip.title}
                        </p>
                        <span style={{ fontSize: 13, color: 'rgba(255,255,255,0.72)' }}>
                          Tap anywhere to {isPaused ? 'resume' : 'pause'} • Swipe up for next
                        </span>
                      </div>
                    )}

                    {isActive && isPaused ? (
                      <div
                        style={{
                          width: 58,
                          height: 58,
                          borderRadius: '50%',
                          backgroundColor: 'rgba(0,0,0,0.62)',
                          border: '1px solid rgba(255,255,255,0.22)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <Ionicons name="play" size={28} color="#FFFFFF" style={{ marginLeft: 3 }} />
                      </div>
                    ) : null}
                  </div>

                  {/* Bottom Metadata + Glowing Zero-Cut Full Track CTA */}
                  <div
                    onClick={(e) => e.stopPropagation()}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 12,
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      <h2
                        style={{
                          margin: 0,
                          fontSize: 19,
                          fontWeight: 800,
                          color: LAWAIH_TOKENS.textPrimary,
                          letterSpacing: -0.3,
                        }}
                      >
                        {clip.title}
                      </h2>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 8,
                          color: 'rgba(255,255,255,0.82)',
                          fontSize: 13,
                          fontWeight: 600,
                        }}
                      >
                        <span>{clip.reciter_name}</span>
                        <span>•</span>
                        <span>
                          {formatClipSec(clip.clip_start_sec)} – {formatClipSec(clip.clip_end_sec)}
                        </span>
                        {isActive && loopCount > 1 ? (
                          <span
                            style={{
                              color: ENCORE.accentGreen,
                              fontWeight: 800,
                              fontSize: 12,
                            }}
                          >
                            • Loop ×{loopCount}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    {/* Glowing Full Surah / Lecture Pill CTA */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        onClick={() => handleConvertToFullTrack(clip)}
                        style={{
                          height: 44,
                          padding: '0 20px',
                          borderRadius: 9999,
                          border: 'none',
                          backgroundColor: ENCORE.accentGreen,
                          color: LAWAIH_TOKENS.bgVoid,
                          fontSize: 14,
                          fontWeight: 800,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          cursor: 'pointer',
                          boxShadow: '0 0 24px rgba(52, 136, 136,0.45)',
                        }}
                      >
                        <Ionicons name="play-circle" size={20} color={LAWAIH_TOKENS.bgVoid} />
                        <span>
                          {isQuran
                            ? 'Listen to Full Surah'
                            : clip.category_slug === 'naats' || clip.category_slug === 'nasheeds'
                            ? 'Listen to Full Naat'
                            : 'Listen to Full Lecture'}
                        </span>
                      </button>

                      {lyrics?.lines?.some((l) => l.translation || l.translationEn) ? (
                        <button
                          type="button"
                          onClick={() => setShowTranslation((v) => !v)}
                          style={{
                            height: 36,
                            padding: '0 12px',
                            borderRadius: 9999,
                            border: '1px solid rgba(255,255,255,0.2)',
                            backgroundColor: 'rgba(18,18,18,0.55)',
                            color: LAWAIH_TOKENS.textPrimary,
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          {showTranslation ? 'Hide Translation' : 'Show Translation'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Right-Side Minimal Thumb Action Rail */}
                <div
                  onClick={(e) => e.stopPropagation()}
                  style={{
                    position: 'absolute',
                    right: 'max(16px, env(safe-area-inset-right))',
                    bottom: 'calc(112px + var(--sab))',
                    zIndex: Z_LOCAL.CONTENT_RAISED,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 18,
                  }}
                >
                  <button
                    type="button"
                    aria-label="Save track"
                    onClick={() => {
                      toggleLike(clip.track_id);
                      showToast(isLiked ? 'Removed from Liked' : 'Saved to Liked');
                    }}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 4,
                      background: 'transparent',
                      border: 'none',
                      color: LAWAIH_TOKENS.textPrimary,
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: '50%',
                        backgroundColor: 'rgba(18,18,18,0.68)',
                        backdropFilter: 'blur(12px)',
                        border: '1px solid rgba(255,255,255,0.14)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons
                        name={isLiked ? 'heart' : 'heart-outline'}
                        size={23}
                        color={isLiked ? ENCORE.accentGreen : '#FFFFFF'}
                      />
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700 }}>Save</span>
                  </button>

                  <button
                    type="button"
                    aria-label="Add to Playlist"
                    onClick={() => setPlaylistPickerClip(clip)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 4,
                      background: 'transparent',
                      border: 'none',
                      color: LAWAIH_TOKENS.textPrimary,
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: '50%',
                        backgroundColor: 'rgba(18,18,18,0.68)',
                        backdropFilter: 'blur(12px)',
                        border: '1px solid rgba(255,255,255,0.14)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="add-circle-outline" size={23} color="#FFFFFF" />
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700 }}>Playlist</span>
                  </button>

                  <button
                    type="button"
                    aria-label="Share clip"
                    onClick={() => handleShareClip(clip)}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 4,
                      background: 'transparent',
                      border: 'none',
                      color: LAWAIH_TOKENS.textPrimary,
                      cursor: 'pointer',
                    }}
                  >
                    <div
                      style={{
                        width: 46,
                        height: 46,
                        borderRadius: '50%',
                        backgroundColor: 'rgba(18,18,18,0.68)',
                        backdropFilter: 'blur(12px)',
                        border: '1px solid rgba(255,255,255,0.14)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="share-social-outline" size={21} color="#FFFFFF" />
                    </div>
                    <span style={{ fontSize: 11, fontWeight: 700 }}>Share</span>
                  </button>

                  {/* Desktop Quick Up/Down Buttons */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
                    <button
                      type="button"
                      aria-label="Previous clip"
                      disabled={idx === 0}
                      onClick={() => jumpToClip(idx - 1)}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        backgroundColor: 'rgba(18,18,18,0.6)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        color: LAWAIH_TOKENS.textPrimary,
                        opacity: idx === 0 ? 0.3 : 0.9,
                        cursor: idx === 0 ? 'default' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="chevron-up" size={18} color="#FFFFFF" />
                    </button>
                    <button
                      type="button"
                      aria-label="Next clip"
                      disabled={idx >= clips.length - 1}
                      onClick={() => jumpToClip(idx + 1)}
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        backgroundColor: 'rgba(18,18,18,0.6)',
                        border: '1px solid rgba(255,255,255,0.12)',
                        color: LAWAIH_TOKENS.textPrimary,
                        opacity: idx >= clips.length - 1 ? 0.3 : 0.9,
                        cursor: idx >= clips.length - 1 ? 'default' : 'pointer',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <Ionicons name="chevron-down" size={18} color="#FFFFFF" />
                    </button>
                  </div>
                </div>

                {/* Subtle Bottom Progress Scrubber + Loop Indicator */}
                <div
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    if (rect.width > 0) {
                      handleScrubClip(clip, (e.clientX - rect.left) / rect.width);
                    }
                  }}
                  style={{
                    position: 'absolute',
                    left: 0,
                    right: 0,
                    bottom: 'var(--sab)',
                    height: 18,
                    zIndex: Z_LOCAL.CONTROLS,
                    display: 'flex',
                    alignItems: 'flex-end',
                    cursor: 'pointer',
                  }}
                >
                  <div
                    style={{
                      width: '100%',
                      height: 4,
                      backgroundColor: 'rgba(255,255,255,0.2)',
                    }}
                  >
                    <div
                      style={{
                        height: '100%',
                        width: `${Math.round(relProgress * 100)}%`,
                        backgroundColor: ENCORE.accentGreen,
                        transition: 'width 140ms linear',
                      }}
                    />
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      )}

      {/* Lightweight Add-to-Playlist Sheet */}
      {playlistPickerClip ? (
        <div
          onClick={() => setPlaylistPickerClip(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: Z_INDEX.MODAL_CONTENT,
            backgroundColor: 'rgba(15, 17, 18, 0.72)',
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
              borderRadius: 14,
              backgroundColor: ENCORE.bgCardSolid,
              border: '1px solid rgba(255,255,255,0.1)',
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 16, fontWeight: 800 }}>
                Add to Playlist
              </span>
              <button
                type="button"
                onClick={() => setPlaylistPickerClip(null)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: ENCORE.textSecondary,
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="close" size={20} color={ENCORE.textSecondary} />
              </button>
            </div>

            <button
              type="button"
              onClick={async () => {
                const pl = await createPlaylist('Saved from Lamhat');
                await addTrackToPlaylist(pl.id, playlistPickerClip.track_id);
                showToast('Added to "Saved from Lamhat"');
                setPlaylistPickerClip(null);
              }}
              style={{
                height: 40,
                borderRadius: 8,
                border: '1px solid rgba(52, 136, 136,0.4)',
                backgroundColor: 'rgba(52, 136, 136,0.12)',
                color: ENCORE.accentGreen,
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              + Create &quot;Saved from Lamhat&quot;
            </button>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 220, overflowY: 'auto' }}>
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  type="button"
                  onClick={async () => {
                    await addTrackToPlaylist(pl.id, playlistPickerClip.track_id);
                    showToast(`Added to ${pl.name}`);
                    setPlaylistPickerClip(null);
                  }}
                  style={{
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: ENCORE.bgElevated,
                    color: LAWAIH_TOKENS.textPrimary,
                    textAlign: 'left',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {pl.name} ({pl.trackIds.length})
                </button>
              ))}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
};

const nativeStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgVoid,
    padding: 20,
    justifyContent: 'space-between',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginTop: 24,
  },
  title: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 22,
    fontWeight: '800',
  },
  closeBtn: {
    padding: 8,
  },
  card: {
    backgroundColor: LAWAIH_TOKENS.bgBase,
    borderRadius: 16,
    padding: 20,
    gap: 12,
    marginBottom: 40,
  },
  clipTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 20,
    fontWeight: '800',
  },
  clipSub: {
    color: '#B3B3B3',
    fontSize: 14,
  },
  fullBtn: {
    marginTop: 8,
    height: 46,
    borderRadius: 999,
    backgroundColor: ENCORE.accentGreen,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  fullBtnText: {
    color: LAWAIH_TOKENS.bgVoid,
    fontWeight: '800',
    fontSize: 15,
  },
});
