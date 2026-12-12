import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, View, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  RecommendedFeedItem,
  fetchRecommendedLamhat,
  recommendationSdk,
} from '../services/recommendationSdk';
import { fetchPublicLikeCount, toggleTrackReaction } from '../services/reactionsAndAnalyticsService';
import { useLawaih } from '../context/LawaihContext';
import { Z_INDEX } from '../theme/zIndex';
import { useSmartClipBuffering } from '../hooks/useSmartClipBuffering';
import {
  BackdropManifest,
  fetchBackdropManifest,
  getCachedBackdropManifest,
  prefetchClipBackdropAsset,
  resolveBackdropVideoUrl,
  resolveClipBackdrop,
  selectInitialBackdropTier,
} from '../services/clipBackdropService';
import {
  enforceAntiClumpingWindow,
  normalizeContentType,
  resolveFullTrackCtaLabel,
  sliceTrackIntoVirtualClips,
  stripTimestampsFromTitle,
  VirtualClipContentType,
} from '../../shared/virtualClipsEngine';
import '../styles/lamhatPlayer.css';

export interface LamhatScreenProps {
  seedTrackId?: string;
  onClose?: () => void;
  onOpenFullTrack?: (item: RecommendedFeedItem, posSec: number) => void;
  onOpenUploadClip?: () => void;
}

interface VirtualLamhatSlide extends RecommendedFeedItem {
  clip_id: string;
  source_id: string;
  part_number: number;
  total_parts: number;
  content_type: VirtualClipContentType;
  media_mode: 'audio' | 'video';
  backdrop_type: 'video' | 'image';
  backdrop_id: string;
}

const LOOP_FADE_MS = 300;
const SAVED_CLIPS_STORAGE_KEY = 'tafarrus_saved_virtual_clips_v1';

function readSavedClipIds(): Set<string> {
  if (typeof localStorage === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(SAVED_CLIPS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
  } catch {
    return new Set();
  }
}

function writeSavedClipIds(ids: Set<string>): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(SAVED_CLIPS_STORAGE_KEY, JSON.stringify(Array.from(ids).slice(-400)));
  } catch {
    // ignore storage quota errors
  }
}

function expandItemsToVirtualSlides(
  rawItems: RecommendedFeedItem[],
  recentSources: string[],
  sessionSalt: string
): VirtualLamhatSlide[] {
  const expanded: VirtualLamhatSlide[] = [];

  for (const item of rawItems) {
    const mediaMode: 'audio' | 'video' =
      item.media_type === 'video' && Boolean(item.video_url) ? 'video' : 'audio';
    const contentType = normalizeContentType(item.category, mediaMode, item.title);
    const cleanTitle = stripTimestampsFromTitle(item.title) || item.title;
    const duration = Math.max(0, Number(item.duration_seconds) || 0);

    const parts = sliceTrackIntoVirtualClips(
      {
        id: item.track_id,
        title: cleanTitle,
        audio_url: item.audio_url || undefined,
        video_url: item.video_url || undefined,
        duration_sec:
          duration > 0
            ? duration
            : Math.max(45, (Number(item.clip_end_sec) || 45) - (Number(item.clip_start_sec) || 0)),
        category_slug: item.category,
        content_type: contentType,
        media_mode: mediaMode,
      },
      { randomSalt: sessionSalt }
    );

    if (parts.length > 0) {
      for (const p of parts) {
        expanded.push({
          ...item,
          title: p.title,
          clip_id: p.id,
          source_id: p.source_id,
          part_number: p.part_number,
          total_parts: p.total_parts,
          clip_start_sec: p.start_sec,
          clip_end_sec: p.end_sec,
          content_type: p.content_type,
          media_mode: p.media_mode,
          backdrop_type: p.backdrop_type,
          backdrop_id: p.backdrop_id,
          is_virtual_highlight: true,
        });
      }
    } else {
      const startSec = Math.max(0, Number(item.clip_start_sec) || 0);
      const endSec = Math.max(startSec + 15, Number(item.clip_end_sec) || startSec + 45);
      expanded.push({
        ...item,
        title: cleanTitle,
        clip_id: `${item.track_id}::p1`,
        source_id: item.track_id,
        part_number: 1,
        total_parts: 1,
        clip_start_sec: startSec,
        clip_end_sec: endSec,
        content_type: contentType,
        media_mode: mediaMode,
        backdrop_type: 'image',
        backdrop_id: 'img_madinah_1',
        is_virtual_highlight: true,
      });
    }
  }

  const shuffled = [...expanded].sort((a, b) => {
    const ha = a.clip_id.split('').reduce((acc, c) => ((acc * 31) + c.charCodeAt(0)) >>> 0, 7);
    const hb = b.clip_id.split('').reduce((acc, c) => ((acc * 31) + c.charCodeAt(0)) >>> 0, 7);
    return ha - hb;
  });

  return enforceAntiClumpingWindow(shuffled, 5, recentSources);
}

export const LamhatScreen: React.FC<LamhatScreenProps> = ({
  seedTrackId,
  onClose,
  onOpenFullTrack,
  onOpenUploadClip,
}) => {
  const { authUser, showToast } = useLawaih() as unknown as {
    authUser?: { id: string } | null;
    showToast?: (msg: string) => void;
  };

  const sessionSaltRef = useRef<string>(`${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  const [items, setItems] = useState<VirtualLamhatSlide[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isMuted, setIsMuted] = useState(false);
  const [isBuffering, setIsBuffering] = useState(true);
  const [streamFailed, setStreamFailed] = useState(false);
  const [progressRatio, setProgressRatio] = useState(0);
  const [loading, setLoading] = useState(true);
  const [backdropManifest, setBackdropManifest] = useState<BackdropManifest | null>(() =>
    getCachedBackdropManifest()
  );
  const [likesMap, setLikesMap] = useState<Record<string, number>>({});
  const [likedMap, setLikedMap] = useState<Record<string, boolean>>({});
  const [savedSet, setSavedSet] = useState<Set<string>>(() => readSavedClipIds());
  const [shareItem, setShareItem] = useState<VirtualLamhatSlide | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const touchStartY = useRef<number | null>(null);
  const enteredAtRef = useRef<number>(Date.now());
  const midSentRef = useRef<Set<string>>(new Set());
  const completeSentRef = useRef<Set<string>>(new Set());
  const prefetchingRef = useRef(false);
  const loopFadingRef = useRef(false);
  const fadeRafRef = useRef<number | null>(null);
  const backdropTier = useMemo(() => selectInitialBackdropTier(), []);

  useEffect(() => {
    let alive = true;
    fetchBackdropManifest()
      .then((m) => {
        if (alive) setBackdropManifest(m);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const loadBatch = useCallback(async (isRefresh = false) => {
    if (prefetchingRef.current) return;
    prefetchingRef.current = true;
    if (isRefresh) {
      sessionSaltRef.current = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    }
    try {
      const batch = await fetchRecommendedLamhat({
        limit: 15,
        seed: Math.random(),
        refresh: isRefresh,
      });

      if (isRefresh) {
        const slides = expandItemsToVirtualSlides(batch, [], sessionSaltRef.current);
        setItems(slides);
        setActiveIdx(0);
      } else if (batch.length) {
        setItems((prev) => {
          const seenClipIds = new Set(prev.map((i) => i.clip_id));
          const recentSources = prev.slice(-5).map((i) => i.source_id);
          const freshSlides = expandItemsToVirtualSlides(
            batch,
            recentSources,
            sessionSaltRef.current
          ).filter((s) => !seenClipIds.has(s.clip_id));
          if (!freshSlides.length) return prev;
          return [...prev, ...freshSlides];
        });
      }
    } finally {
      setLoading(false);
      prefetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void loadBatch(true);
  }, [loadBatch, seedTrackId]);

  useEffect(() => {
    if (items.length > 0 && activeIdx >= items.length - 5) {
      void loadBatch(false);
    }
  }, [activeIdx, items.length, loadBatch]);

  const activeItem = items[activeIdx] || null;
  const activeClipKey = activeItem ? `${activeItem.clip_id}::${retryNonce}` : null;

  const bufferState = useSmartClipBuffering(
    activeClipKey,
    isBuffering,
    !isPlaying,
    streamFailed
  );

  // Silently preload backdrop assets for N+1 and N+2
  useEffect(() => {
    if (!items.length) return;
    const upcoming = [items[activeIdx + 1], items[activeIdx + 2]].filter(Boolean) as VirtualLamhatSlide[];
    for (const nextSlide of upcoming) {
      const resolved = resolveClipBackdrop({
        clipId: nextSlide.clip_id,
        categorySlug: nextSlide.category,
        selection: 'auto',
        manifest: backdropManifest,
        backdropType: nextSlide.backdrop_type,
        backdropId: nextSlide.backdrop_id,
      });
      prefetchClipBackdropAsset(resolved, backdropTier);
    }
  }, [activeIdx, items, backdropManifest, backdropTier]);

  useEffect(() => {
    if (!activeItem) return;
    enteredAtRef.current = Date.now();
    setProgressRatio(0);
    setIsBuffering(true);
    setStreamFailed(false);
    loopFadingRef.current = false;

    void recommendationSdk.track({
      track_id: activeItem.track_id,
      surface: 'lamhat',
      event_type: 'impression',
    });
    fetchPublicLikeCount(activeItem.track_id)
      .then((cnt) => setLikesMap((p) => ({ ...p, [activeItem.track_id]: cnt })))
      .catch(() => {});
  }, [activeItem?.clip_id, retryNonce]);

  const fadeVolume = useCallback(
    (el: HTMLVideoElement, from: number, to: number, durationMs: number, onDone?: () => void) => {
      if (fadeRafRef.current !== null) {
        cancelAnimationFrame(fadeRafRef.current);
        fadeRafRef.current = null;
      }
      const startTs = performance.now();
      const step = (now: number) => {
        const t = Math.min(1, (now - startTs) / Math.max(1, durationMs));
        try {
          el.volume = Math.max(0, Math.min(1, from + (to - from) * t));
        } catch {
          // ignore
        }
        if (t < 1) {
          fadeRafRef.current = requestAnimationFrame(step);
        } else {
          fadeRafRef.current = null;
          onDone?.();
        }
      };
      fadeRafRef.current = requestAnimationFrame(step);
    },
    []
  );

  // Direct seek to start_sec, play to end_sec, 300ms fade-out/fade-in seamless loop
  useEffect(() => {
    const el = mediaRef.current;
    if (!el || !activeItem) return;

    el.muted = isMuted;
    el.volume = 1;
    loopFadingRef.current = false;

    const start = Math.max(0, Number(activeItem.clip_start_sec) || 0);
    const end = Math.max(start + 10, Number(activeItem.clip_end_sec) || start + 45);
    const span = Math.max(1, end - start);

    const seekToStartAndPlay = () => {
      try {
        if (Math.abs((el.currentTime || 0) - start) > 0.35) {
          el.currentTime = start;
        }
      } catch {
        // ignore seek before ready
      }
      if (isPlaying) {
        el.play().catch(() => {});
      }
    };

    const handleReady = () => {
      setIsBuffering(false);
      setStreamFailed(false);
    };

    const handleWaiting = () => {
      if (isPlaying) setIsBuffering(true);
    };

    const handleError = () => {
      setIsBuffering(false);
      setStreamFailed(true);
    };

    const handleTimeUpdate = () => {
      const cur = el.currentTime || 0;
      const clampedRatio = Math.max(0, Math.min(1, (cur - start) / span));
      setProgressRatio(clampedRatio);

      if (clampedRatio >= 0.5 && !midSentRef.current.has(activeItem.clip_id)) {
        midSentRef.current.add(activeItem.clip_id);
        void recommendationSdk.track({
          track_id: activeItem.track_id,
          surface: 'lamhat',
          event_type: 'watch_mid',
          position_sec: Math.round(cur),
          duration_sec: Math.round(span),
          completion_ratio: clampedRatio,
        });
      }

      if (cur >= end - 0.32 && !loopFadingRef.current) {
        loopFadingRef.current = true;
        if (!completeSentRef.current.has(activeItem.clip_id)) {
          completeSentRef.current.add(activeItem.clip_id);
          void recommendationSdk.track({
            track_id: activeItem.track_id,
            surface: 'lamhat',
            event_type: 'complete',
            position_sec: Math.round(cur),
            duration_sec: Math.round(span),
            completion_ratio: 1,
          });
        }

        fadeVolume(el, el.volume, 0, LOOP_FADE_MS, () => {
          try {
            el.currentTime = start;
          } catch {
            // ignore
          }
          setProgressRatio(0);
          void recommendationSdk.track({
            track_id: activeItem.track_id,
            surface: 'lamhat',
            event_type: 'replay',
            position_sec: Math.round(start),
            replay_count: 1,
          });
          if (isPlaying) {
            el.play()
              .then(() => {
                fadeVolume(el, 0, 1, LOOP_FADE_MS, () => {
                  loopFadingRef.current = false;
                });
              })
              .catch(() => {
                el.volume = 1;
                loopFadingRef.current = false;
              });
          } else {
            el.volume = 1;
            loopFadingRef.current = false;
          }
        });
      }
    };

    el.addEventListener('loadedmetadata', seekToStartAndPlay);
    el.addEventListener('canplay', handleReady);
    el.addEventListener('canplaythrough', handleReady);
    el.addEventListener('playing', handleReady);
    el.addEventListener('waiting', handleWaiting);
    el.addEventListener('stalled', handleWaiting);
    el.addEventListener('error', handleError);
    el.addEventListener('timeupdate', handleTimeUpdate);

    if (el.readyState >= 1) {
      seekToStartAndPlay();
    }
    if (el.readyState >= 3) {
      handleReady();
    }

    return () => {
      if (fadeRafRef.current !== null) {
        cancelAnimationFrame(fadeRafRef.current);
        fadeRafRef.current = null;
      }
      el.removeEventListener('loadedmetadata', seekToStartAndPlay);
      el.removeEventListener('canplay', handleReady);
      el.removeEventListener('canplaythrough', handleReady);
      el.removeEventListener('playing', handleReady);
      el.removeEventListener('waiting', handleWaiting);
      el.removeEventListener('stalled', handleWaiting);
      el.removeEventListener('error', handleError);
      el.removeEventListener('timeupdate', handleTimeUpdate);
    };
  }, [activeItem, isPlaying, isMuted, retryNonce, fadeVolume]);

  const handleIndexChange = (nextIdx: number) => {
    if (nextIdx === activeIdx || !items[nextIdx]) return;
    const prev = items[activeIdx];
    const elapsedSec = (Date.now() - enteredAtRef.current) / 1000;
    if (prev && elapsedSec < 2.5) {
      void recommendationSdk.track({
        track_id: prev.track_id,
        surface: 'lamhat',
        event_type: 'skip_fast',
        position_sec: Math.round(elapsedSec),
      });
    }
    setActiveIdx(nextIdx);
  };

  const handleJumpNext = useCallback(() => {
    const nextIdx = activeIdx + 1;
    if (!items[nextIdx] || !containerRef.current) return;
    containerRef.current.scrollTo({
      top: nextIdx * containerRef.current.clientHeight,
      behavior: 'smooth',
    });
    setActiveIdx(nextIdx);
  }, [activeIdx, items]);

  const handleRetryActive = useCallback(() => {
    setStreamFailed(false);
    setIsBuffering(true);
    setRetryNonce((n) => n + 1);
    const el = mediaRef.current;
    if (el) {
      el.load();
      el.play().catch(() => {});
    }
  }, []);

  const handleToggleLike = async (item: VirtualLamhatSlide) => {
    const currentlyLiked = Boolean(likedMap[item.track_id]);
    const nextLiked = !currentlyLiked;
    setLikedMap((p) => ({ ...p, [item.track_id]: nextLiked }));
    setLikesMap((p) => ({
      ...p,
      [item.track_id]: Math.max(0, (p[item.track_id] || 0) + (nextLiked ? 1 : -1)),
    }));
    if (nextLiked) {
      void recommendationSdk.track({
        track_id: item.track_id,
        surface: 'lamhat',
        event_type: 'like',
        position_sec: Math.round(mediaRef.current?.currentTime || item.clip_start_sec || 0),
      });
    }
    if (authUser?.id) {
      await toggleTrackReaction(item.track_id, authUser.id, nextLiked ? 1 : 0).catch(() => {});
    }
  };

  const handleToggleSave = (item: VirtualLamhatSlide) => {
    setSavedSet((prev) => {
      const next = new Set(prev);
      if (next.has(item.clip_id)) {
        next.delete(item.clip_id);
        showToast?.('Removed from saved clips');
      } else {
        next.add(item.clip_id);
        showToast?.('Saved clip');
      }
      writeSavedClipIds(next);
      return next;
    });
  };

  const handleShare = async (item: VirtualLamhatSlide) => {
    const shareUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://taffarus.com'}/lamhat/${item.track_id}`;
    void recommendationSdk.track({
      track_id: item.track_id,
      surface: 'lamhat',
      event_type: 'share',
      position_sec: Math.round(mediaRef.current?.currentTime || 0),
    });

    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({ title: item.title, url: shareUrl });
        return;
      } catch {
        // Fallback to modal below
      }
    }
    setShareItem(item);
  };

  if (Platform.OS !== 'web') {
    return (
      <View style={{ flex: 1, backgroundColor: '#0D1111', justifyContent: 'center', alignItems: 'center' }}>
        <Text style={{ color: '#FFFFFF' }}>Tafarrus Clips</Text>
      </View>
    );
  }

  const nextTwo = [items[activeIdx + 1], items[activeIdx + 2]].filter(Boolean) as VirtualLamhatSlide[];

  return (
    <div
      className="lamhat-shell"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: Z_INDEX.DRAWER_PANEL,
        backgroundColor: '#0D1111',
        color: '#FFFFFF',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Ultra-minimal Header */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: Z_INDEX.STICKY_HEADER,
          padding: '14px 18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          pointerEvents: 'none',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, pointerEvents: 'auto' }}>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Clips"
              style={{
                width: 44,
                height: 44,
                background: 'transparent',
                border: 'none',
                color: '#FFFFFF',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.65))',
              }}
            >
              <Ionicons name="arrow-back" size={22} color="#FFFFFF" />
            </button>
          ) : null}
          <span
            style={{
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '0.01em',
              color: '#FFFFFF',
              textShadow: '0 2px 10px rgba(0,0,0,0.65)',
            }}
          >
            Clips
          </span>
        </div>

        {onOpenUploadClip ? (
          <button
            type="button"
            onClick={onOpenUploadClip}
            aria-label="Upload"
            style={{
              pointerEvents: 'auto',
              width: 44,
              height: 44,
              background: 'transparent',
              border: 'none',
              color: '#FFFFFF',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.65))',
            }}
          >
            <Ionicons name="add-outline" size={26} color="#FFFFFF" />
          </button>
        ) : null}
      </div>

      {/* Snap-Scroll Vertical Feed */}
      <div
        ref={containerRef}
        className="lamhat-feed"
        onScroll={(e) => {
          const el = e.currentTarget;
          if (el.clientHeight > 0) {
            const idx = Math.round(el.scrollTop / el.clientHeight);
            handleIndexChange(idx);
          }
        }}
        onTouchStart={(e) => {
          touchStartY.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => {
          const endY = e.changedTouches[0]?.clientY ?? null;
          if (touchStartY.current !== null && endY !== null && containerRef.current) {
            if (containerRef.current.scrollTop === 0 && endY - touchStartY.current > 85) {
              void loadBatch(true);
            }
          }
          touchStartY.current = null;
        }}
        style={{
          flex: 1,
          overflowY: 'auto',
          scrollSnapType: 'y mandatory',
          height: '100dvh',
        }}
      >
        {loading && !items.length ? (
          <div
            style={{
              height: '100dvh',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: '#0D1111',
            }}
          >
            <div className="tafarrus-buffer-overlay" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="tafarrus-buffer-dot" />
              <span style={{ fontSize: 13.5, color: 'rgba(255,255,255,0.78)', letterSpacing: '0.01em' }}>
                Finding the full clip for you...
              </span>
            </div>
          </div>
        ) : null}

        {items.map((item, idx) => {
          const isCurrent = idx === activeIdx;
          const isVideoSource = item.media_mode === 'video' && Boolean(item.video_url);
          const mediaSrc = isVideoSource ? item.video_url || '' : item.audio_url || item.video_url || '';
          const liked = Boolean(likedMap[item.track_id]);
          const likeCount = likesMap[item.track_id] || 0;
          const saved = savedSet.has(item.clip_id);
          const ctaLabel = resolveFullTrackCtaLabel(item.content_type, item.media_mode);

          const resolvedBackdrop = resolveClipBackdrop({
            clipId: item.clip_id,
            categorySlug: item.category,
            selection: 'auto',
            manifest: backdropManifest,
            backdropType: item.backdrop_type,
            backdropId: item.backdrop_id,
          });
          const backdropVideoUrl =
            !isVideoSource && !resolvedBackdrop.posterOnly && resolvedBackdrop.backdropType === 'video'
              ? resolveBackdropVideoUrl(resolvedBackdrop.item, backdropTier)
              : '';
          const backdropPosterUrl =
            resolvedBackdrop.item?.posterUrl || item.cover_url || '';

          return (
            <div
              key={`${item.clip_id}-${idx}`}
              className="lamhat-slide"
              onClick={() => {
                if (!isCurrent) return;
                const el = mediaRef.current;
                if (!el) return;
                if (el.paused) {
                  el.play().catch(() => {});
                  setIsPlaying(true);
                } else {
                  el.pause();
                  setIsPlaying(false);
                }
              }}
              style={{
                position: 'relative',
                height: '100dvh',
                scrollSnapAlign: 'start',
                overflow: 'hidden',
                backgroundColor: '#0D1111',
                cursor: 'pointer',
              }}
            >
              {/* Layer 2: Mixed Visual Backdrop */}
              {!isVideoSource && backdropVideoUrl && isCurrent ? (
                <video
                  src={backdropVideoUrl}
                  poster={backdropPosterUrl || undefined}
                  autoPlay
                  loop
                  muted
                  playsInline
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    pointerEvents: 'none',
                  }}
                />
              ) : !isVideoSource && backdropPosterUrl ? (
                <img
                  src={backdropPosterUrl}
                  alt=""
                  aria-hidden="true"
                  className="lamhat-poster-kenburns"
                  style={{
                    position: 'absolute',
                    inset: 0,
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    pointerEvents: 'none',
                  }}
                />
              ) : null}

              {/* Layer 1: Direct Seek Media Source */}
              {isCurrent && mediaSrc ? (
                <video
                  ref={mediaRef}
                  key={`${item.clip_id}-${retryNonce}`}
                  src={mediaSrc}
                  autoPlay={isPlaying}
                  muted={isMuted}
                  playsInline
                  preload="auto"
                  style={
                    isVideoSource
                      ? {
                          position: 'absolute',
                          inset: 0,
                          width: '100%',
                          height: '100%',
                          objectFit: 'cover',
                          pointerEvents: 'none',
                        }
                      : {
                          position: 'absolute',
                          width: 1,
                          height: 1,
                          opacity: 0,
                          pointerEvents: 'none',
                        }
                  }
                />
              ) : null}

              {/* Clean Dark Scrim Gradient */}
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  background:
                    'linear-gradient(180deg, rgba(12, 18, 18, 0.35) 0%, rgba(10, 14, 14, 0.42) 52%, rgba(10, 14, 14, 0.85) 100%)',
                  pointerEvents: 'none',
                }}
              />

              {/* Smart Progressive Buffering Overlay (>1.0s backup only) */}
              {isCurrent && bufferState.visible && bufferState.message ? (
                <div
                  onClick={(e) => e.stopPropagation()}
                  className={`tafarrus-buffer-overlay${bufferState.fadingOut ? ' fading-out' : ''}`}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 14,
                    padding: '0 28px',
                    pointerEvents: bufferState.showRecoveryActions ? 'auto' : 'none',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <span className="tafarrus-buffer-dot" />
                    <span
                      style={{
                        fontSize: 13.5,
                        fontWeight: 500,
                        color: 'rgba(255, 255, 255, 0.88)',
                        letterSpacing: '0.01em',
                        textShadow: '0 2px 12px rgba(0, 0, 0, 0.72)',
                      }}
                    >
                      {bufferState.message}
                    </span>
                  </div>

                  {bufferState.showRecoveryActions ? (
                    <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                      <button
                        type="button"
                        onClick={handleRetryActive}
                        style={{
                          minHeight: 40,
                          padding: '6px 14px',
                          background: 'transparent',
                          border: '1px solid rgba(52, 136, 136, 0.55)',
                          borderRadius: 6,
                          color: '#FFFFFF',
                          fontSize: 13,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        Retry
                      </button>
                      {activeIdx < items.length - 1 ? (
                        <button
                          type="button"
                          onClick={handleJumpNext}
                          style={{
                            minHeight: 40,
                            padding: '6px 14px',
                            background: 'transparent',
                            border: 'none',
                            color: 'rgba(255, 255, 255, 0.78)',
                            fontSize: 13,
                            fontWeight: 500,
                            cursor: 'pointer',
                          }}
                        >
                          Next Clip
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Minimalist Bottom HUD */}
              <div
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 10,
                  padding: '24px 16px 18px 20px',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-end',
                  gap: 16,
                  pointerEvents: 'none',
                }}
              >
                {/* Bottom-Left ONLY: Part N + Clean Title + Dynamic CTA */}
                <div style={{ maxWidth: 'min(520px, 74vw)', pointerEvents: 'auto' }}>
                  <div
                    style={{
                      fontSize: 12,
                      fontWeight: 600,
                      letterSpacing: '0.06em',
                      textTransform: 'uppercase',
                      color: 'rgba(255, 255, 255, 0.72)',
                      marginBottom: 4,
                      textShadow: '0 1px 8px rgba(0, 0, 0, 0.7)',
                    }}
                  >
                    Part {item.part_number}
                  </div>

                  <h2
                    style={{
                      margin: 0,
                      fontSize: 20,
                      lineHeight: 1.24,
                      fontWeight: 700,
                      color: '#FFFFFF',
                      display: '-webkit-box',
                      WebkitLineClamp: 2,
                      WebkitBoxOrient: 'vertical',
                      overflow: 'hidden',
                      textShadow: '0 2px 12px rgba(0, 0, 0, 0.72)',
                    }}
                  >
                    {item.title}
                  </h2>

                  {onOpenFullTrack ? (
                    <button
                      type="button"
                      onClick={() => {
                        const pos = Math.round(mediaRef.current?.currentTime || item.clip_start_sec || 0);
                        void recommendationSdk.track({
                          track_id: item.track_id,
                          surface: 'lamhat',
                          event_type: 'jump_to_full',
                          position_sec: pos,
                        });
                        onOpenFullTrack(item, pos);
                      }}
                      style={{
                        marginTop: 10,
                        padding: '4px 0',
                        minHeight: 36,
                        background: 'transparent',
                        border: 'none',
                        color: '#6AC4C4',
                        fontSize: 13.5,
                        fontWeight: 600,
                        letterSpacing: '0.01em',
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        textShadow: '0 1px 10px rgba(0, 0, 0, 0.75)',
                      }}
                    >
                      <span>{ctaLabel}</span>
                      <Ionicons name="arrow-forward" size={14} color="#6AC4C4" />
                    </button>
                  ) : null}
                </div>

                {/* Right Rail ONLY: Like, Save, Share, Mute */}
                <div
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    gap: 10,
                    pointerEvents: 'auto',
                  }}
                >
                  <button
                    type="button"
                    aria-label="Like clip"
                    onClick={() => void handleToggleLike(item)}
                    style={{
                      minWidth: 44,
                      minHeight: 44,
                      background: 'transparent',
                      border: 'none',
                      color: liked ? '#348888' : '#FFFFFF',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 2,
                      filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.72))',
                    }}
                  >
                    <Ionicons
                      name={liked ? 'heart' : 'heart-outline'}
                      size={25}
                      color={liked ? '#348888' : '#FFFFFF'}
                    />
                    {likeCount > 0 ? (
                      <span style={{ fontSize: 11, fontWeight: 600, color: 'rgba(255,255,255,0.86)' }}>
                        {likeCount}
                      </span>
                    ) : null}
                  </button>

                  <button
                    type="button"
                    aria-label={saved ? 'Remove saved clip' : 'Save clip'}
                    onClick={() => handleToggleSave(item)}
                    style={{
                      minWidth: 44,
                      minHeight: 44,
                      background: 'transparent',
                      border: 'none',
                      color: saved ? '#348888' : '#FFFFFF',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.72))',
                    }}
                  >
                    <Ionicons
                      name={saved ? 'bookmark' : 'bookmark-outline'}
                      size={23}
                      color={saved ? '#348888' : '#FFFFFF'}
                    />
                  </button>

                  <button
                    type="button"
                    aria-label="Share clip"
                    onClick={() => void handleShare(item)}
                    style={{
                      minWidth: 44,
                      minHeight: 44,
                      background: 'transparent',
                      border: 'none',
                      color: '#FFFFFF',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.72))',
                    }}
                  >
                    <Ionicons name="share-social-outline" size={23} color="#FFFFFF" />
                  </button>

                  <button
                    type="button"
                    aria-label={isMuted ? 'Unmute clip' : 'Mute clip'}
                    onClick={() => setIsMuted((m) => !m)}
                    style={{
                      minWidth: 44,
                      minHeight: 44,
                      background: 'transparent',
                      border: 'none',
                      color: '#FFFFFF',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.72))',
                    }}
                  >
                    <Ionicons
                      name={isMuted ? 'volume-mute-outline' : 'volume-medium-outline'}
                      size={23}
                      color="#FFFFFF"
                    />
                  </button>
                </div>
              </div>

              {/* Hairline 2px Progress Bar (zero numbers) */}
              <div
                aria-hidden="true"
                className="lawaih-clip-scrubber-track"
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 0,
                  height: 2,
                  backgroundColor: 'rgba(255, 255, 255, 0.16)',
                  pointerEvents: 'none',
                }}
              >
                <div
                  style={{
                    height: '100%',
                    width: `${isCurrent ? Math.round(progressRatio * 1000) / 10 : 0}%`,
                    backgroundColor: '#348888',
                    transition: 'width 120ms linear',
                  }}
                />
              </div>
            </div>
          );
        })}
      </div>

      {/* Silent Pre-buffering for next 2 clips */}
      <div style={{ display: 'none' }} aria-hidden="true">
        {nextTwo.map((n) => (
          <audio key={`prebuf-${n.clip_id}`} src={n.audio_url || n.video_url || ''} preload="metadata" />
        ))}
      </div>

      {/* Fallback Share Modal */}
      {shareItem ? (
        <div
          onClick={() => setShareItem(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(13, 17, 17, 0.78)',
            zIndex: Z_INDEX.MODAL_CONTENT,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: '#162424',
              border: '1px solid rgba(52, 136, 136, 0.3)',
              borderRadius: 12,
              padding: 20,
              width: 'min(360px, 90vw)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: 15, color: '#FFFFFF' }}>Share {shareItem.title}</strong>
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/lamhat/${shareItem.track_id}`;
                navigator.clipboard?.writeText(url);
                showToast?.('Link copied');
                setShareItem(null);
              }}
              style={{
                padding: 10,
                borderRadius: 8,
                border: 'none',
                backgroundColor: '#348888',
                color: '#FFFFFF',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Copy Link
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${shareItem.title} ${window.location.origin}/lamhat/${shareItem.track_id}`)}`}
              target="_blank"
              rel="noreferrer"
              style={{
                padding: 10,
                borderRadius: 8,
                backgroundColor: '#0D1111',
                color: '#FFFFFF',
                textAlign: 'center',
                textDecoration: 'none',
                fontWeight: 500,
              }}
            >
              Share on WhatsApp
            </a>
            <a
              href={`https://t.me/share/url?url=${encodeURIComponent(`${window.location.origin}/lamhat/${shareItem.track_id}`)}&text=${encodeURIComponent(shareItem.title)}`}
              target="_blank"
              rel="noreferrer"
              style={{
                padding: 10,
                borderRadius: 8,
                backgroundColor: '#0D1111',
                color: '#FFFFFF',
                textAlign: 'center',
                textDecoration: 'none',
                fontWeight: 500,
              }}
            >
              Share on Telegram
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
};
