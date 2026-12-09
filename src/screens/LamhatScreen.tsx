import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, TouchableOpacity, View, Text } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  RecommendedFeedItem,
  fetchRecommendedLamhat,
  recommendationSdk,
} from '../services/recommendationSdk';
import { fetchPublicLikeCount, toggleTrackReaction } from '../services/reactionsAndAnalyticsService';
import { useLawaih } from '../context/LawaihContext';
import { Z_INDEX } from '../theme/zIndex';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface LamhatScreenProps {
  seedTrackId?: string;
  onClose?: () => void;
  onOpenFullTrack?: (item: RecommendedFeedItem, posSec: number) => void;
  onOpenUploadClip?: () => void;
}

const AUTO_SCROLL_KEY = 'lawaih_lamhat_autoscroll';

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

  const [items, setItems] = useState<RecommendedFeedItem[]>([]);
  const [activeIdx, setActiveIdx] = useState(0);
  const [audioOnly, setAudioOnly] = useState(true); // Audio-first default
  const [isPlaying, setIsPlaying] = useState(true);
  const [autoScroll, setAutoScroll] = useState<boolean>(() => {
    if (typeof localStorage === 'undefined') return true;
    const saved = localStorage.getItem(AUTO_SCROLL_KEY);
    return saved === null ? true : saved === '1';
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [likesMap, setLikesMap] = useState<Record<string, number>>({});
  const [reactionMap, setReactionMap] = useState<Record<string, 1 | -1 | 0>>({});
  const [shareItem, setShareItem] = useState<RecommendedFeedItem | null>(null);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mediaRef = useRef<HTMLVideoElement | null>(null);
  const touchStartY = useRef<number | null>(null);
  const enteredAtRef = useRef<number>(Date.now());
  const midSentRef = useRef<Set<string>>(new Set());
  const completeSentRef = useRef<Set<string>>(new Set());
  const prefetchingRef = useRef(false);

  const loadBatch = useCallback(async (isRefresh = false) => {
    if (prefetchingRef.current) return;
    prefetchingRef.current = true;
    if (isRefresh) setRefreshing(true);
    try {
      const batch = await fetchRecommendedLamhat({
        limit: 15,
        seed: Math.random(),
        refresh: isRefresh,
      });
      if (isRefresh) {
        setItems(batch);
        setActiveIdx(0);
      } else if (batch.length) {
        setItems((prev) => {
          const seen = new Set(prev.map((i) => i.track_id));
          const fresh = batch.filter((b) => !seen.has(b.track_id));
          return [...prev, ...fresh];
        });
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
      prefetchingRef.current = false;
    }
  }, []);

  useEffect(() => {
    void loadBatch(true);
  }, [loadBatch, seedTrackId]);

  // Pre-fetch next batch when within 5 items of end
  useEffect(() => {
    if (items.length > 0 && activeIdx >= items.length - 5) {
      void loadBatch(false);
    }
  }, [activeIdx, items.length, loadBatch]);

  const activeItem = items[activeIdx] || null;

  // Load public like count for active clip
  useEffect(() => {
    if (!activeItem) return;
    enteredAtRef.current = Date.now();
    void recommendationSdk.track({
      track_id: activeItem.track_id,
      surface: 'lamhat',
      event_type: 'impression',
    });
    fetchPublicLikeCount(activeItem.track_id)
      .then((cnt) => setLikesMap((p) => ({ ...p, [activeItem.track_id]: cnt })))
      .catch(() => {});
  }, [activeItem?.track_id]);

  // Seek to clip_start_sec on Virtual Highlight Moments & enforce clip_end_sec
  useEffect(() => {
    const el = mediaRef.current;
    if (!el || !activeItem) return;

    const handleLoaded = () => {
      if (activeItem.clip_start_sec > 0) {
        el.currentTime = activeItem.clip_start_sec;
      }
      if (isPlaying) el.play().catch(() => {});
    };

    const handleTimeUpdate = () => {
      const cur = el.currentTime || 0;
      const start = activeItem.clip_start_sec || 0;
      const end = activeItem.clip_end_sec || el.duration || 35;
      const span = Math.max(1, end - start);
      const ratio = (cur - start) / span;

      if (ratio >= 0.5 && !midSentRef.current.has(activeItem.track_id)) {
        midSentRef.current.add(activeItem.track_id);
        void recommendationSdk.track({
          track_id: activeItem.track_id,
          surface: 'lamhat',
          event_type: 'watch_mid',
          position_sec: Math.round(cur),
          duration_sec: Math.round(span),
          completion_ratio: ratio,
        });
      }

      if (cur >= end - 0.35) {
        if (!completeSentRef.current.has(activeItem.track_id)) {
          completeSentRef.current.add(activeItem.track_id);
          void recommendationSdk.track({
            track_id: activeItem.track_id,
            surface: 'lamhat',
            event_type: 'complete',
            position_sec: Math.round(cur),
            duration_sec: Math.round(span),
            completion_ratio: 1,
          });
        }
        if (autoScroll && containerRef.current && activeIdx < items.length - 1) {
          const nextIdx = activeIdx + 1;
          containerRef.current.scrollTo({
            top: nextIdx * containerRef.current.clientHeight,
            behavior: 'smooth',
          });
        } else {
          el.currentTime = start;
          void recommendationSdk.track({
            track_id: activeItem.track_id,
            surface: 'lamhat',
            event_type: 'replay',
            position_sec: Math.round(start),
            replay_count: 1,
          });
          el.play().catch(() => {});
        }
      }
    };

    el.addEventListener('loadedmetadata', handleLoaded);
    el.addEventListener('timeupdate', handleTimeUpdate);
    return () => {
      el.removeEventListener('loadedmetadata', handleLoaded);
      el.removeEventListener('timeupdate', handleTimeUpdate);
    };
  }, [activeItem, activeIdx, items.length, autoScroll, isPlaying]);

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

  const handleToggleAutoScroll = () => {
    setAutoScroll((v) => {
      const next = !v;
      if (typeof localStorage !== 'undefined') localStorage.setItem(AUTO_SCROLL_KEY, next ? '1' : '0');
      return next;
    });
  };

  const handleReaction = async (item: RecommendedFeedItem, target: 1 | -1) => {
    const cur = reactionMap[item.track_id] || 0;
    const next: 1 | -1 | 0 = cur === target ? 0 : target;
    setReactionMap((p) => ({ ...p, [item.track_id]: next }));

    if (target === 1) {
      setLikesMap((p) => ({
        ...p,
        [item.track_id]: Math.max(0, (p[item.track_id] || 0) + (next === 1 ? 1 : -1)),
      }));
    }

    if (next !== 0) {
      void recommendationSdk.track({
        track_id: item.track_id,
        surface: 'lamhat',
        event_type: next === 1 ? 'like' : 'dislike',
        position_sec: Math.round(mediaRef.current?.currentTime || item.clip_start_sec || 0),
      });
    }
    if (authUser?.id) {
      await toggleTrackReaction(item.track_id, authUser.id, next).catch(() => {});
    }
  };

  const handleShare = async (item: RecommendedFeedItem) => {
    const shareUrl = `${typeof window !== 'undefined' ? window.location.origin : 'https://lawaih.zainaxes.com'}/lamhat/${item.track_id}`;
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
      <View style={{ flex: 1, backgroundColor: LAWAIH_TOKENS.bgVoid, justifyContent: 'center', alignItems: 'center' }}>
        <Text style={{ color: LAWAIH_TOKENS.textPrimary }}>Lamhat Mobile Feed</Text>
      </View>
    );
  }

  const nextTwo = [items[activeIdx + 1], items[activeIdx + 2]].filter(Boolean) as RecommendedFeedItem[];

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: Z_INDEX.DRAWER_PANEL,
        backgroundColor: LAWAIH_TOKENS.bgVoid,
        color: LAWAIH_TOKENS.textPrimary,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      {/* Clean Header */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: Z_INDEX.STICKY_HEADER,
          padding: '16px 20px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          background: 'linear-gradient(180deg, rgba(15,17,18,0.85) 0%, transparent 100%)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {onClose ? (
            <button
              type="button"
              onClick={onClose}
              aria-label="Close Lamhat"
              style={{
                width: 38,
                height: 38,
                borderRadius: 9999,
                border: '1px solid rgba(52, 136, 136, 0.28)',
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                color: LAWAIH_TOKENS.textPrimary,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="arrow-back" size={18} color="#FFFFFF" />
            </button>
          ) : null}
          <span style={{ fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>Lamhat</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <button
            type="button"
            onClick={handleToggleAutoScroll}
            style={{
              padding: '6px 12px',
              borderRadius: 9999,
              border: '1px solid rgba(52, 136, 136, 0.28)',
              backgroundColor: autoScroll ? LAWAIH_TOKENS.accentPrimary : LAWAIH_TOKENS.bgEditorial,
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Auto-Scroll: {autoScroll ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            onClick={() => void loadBatch(true)}
            disabled={refreshing}
            style={{
              padding: '6px 12px',
              borderRadius: 9999,
              border: '1px solid rgba(52, 136, 136, 0.28)',
              backgroundColor: LAWAIH_TOKENS.bgEditorial,
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {refreshing ? 'Refreshing...' : 'Refresh'}
          </button>

          {onOpenUploadClip ? (
            <button
              type="button"
              onClick={onOpenUploadClip}
              style={{
                padding: '6px 12px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: LAWAIH_TOKENS.accentPrimary,
                color: '#FFFFFF',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Upload Clip
            </button>
          ) : null}
        </div>
      </div>

      {/* Snap-Scroll Vertical Feed */}
      <div
        ref={containerRef}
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
          <div style={{ height: '100dvh', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#B3B3B3' }}>
            Loading curated Lamhat moments...
          </div>
        ) : null}

        {items.map((item, idx) => {
          const isCurrent = idx === activeIdx;
          const src = (!audioOnly && item.media_type === 'video' && item.video_url) ? item.video_url : (item.audio_url || item.video_url || '');
          const reaction = reactionMap[item.track_id] || 0;
          const likeCount = likesMap[item.track_id] || 0;

          return (
            <div
              key={`${item.track_id}-${idx}`}
              style={{
                position: 'relative',
                height: '100dvh',
                scrollSnapAlign: 'start',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backgroundColor: LAWAIH_TOKENS.bgVoid,
              }}
            >
              {/* Artwork backdrop when Audio mode or audio track */}
              {(audioOnly || item.media_type !== 'video') && item.cover_url ? (
                <img
                  src={item.cover_url}
                  alt={item.title}
                  style={{
                    width: 'min(360px, 78vw)',
                    height: 'min(360px, 78vw)',
                    objectFit: 'cover',
                    borderRadius: 14,
                    border: '1px solid rgba(52, 136, 136, 0.28)',
                  }}
                />
              ) : null}

              {isCurrent && src ? (
                <video
                  ref={mediaRef}
                  src={src}
                  autoPlay={isPlaying}
                  playsInline
                  preload="auto"
                  onClick={() => {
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
                  style={
                    !audioOnly && item.media_type === 'video' && item.video_url
                      ? { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain' }
                      : { position: 'absolute', width: 1, height: 1, opacity: 0, pointerEvents: 'none' }
                  }
                />
              ) : null}

              {/* Subtle Bottom Scrim & Editorial HUD */}
              <div
                style={{
                  position: 'absolute',
                  left: 0,
                  right: 0,
                  bottom: 0,
                  padding: '48px 20px 28px',
                  background: 'linear-gradient(0deg, rgba(15,17,18,0.95) 0%, transparent 100%)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'flex-end',
                  gap: 16,
                }}
              >
                <div style={{ maxWidth: 580 }}>
                  <div
                    style={{
                      display: 'inline-block',
                      padding: '4px 10px',
                      borderRadius: 9999,
                      backgroundColor: LAWAIH_TOKENS.bgEditorial,
                      border: '1px solid rgba(52, 136, 136, 0.28)',
                      color: LAWAIH_TOKENS.accentPrimaryHover,
                      fontSize: 11.5,
                      fontWeight: 700,
                      marginBottom: 8,
                    }}
                  >
                    {item.reason_label || (item.is_virtual_highlight ? 'Most Replayed Moment' : 'Lamhat Clip')}
                  </div>
                  <h2 style={{ margin: 0, fontSize: 22, fontWeight: 800 }}>{item.title}</h2>
                  <p style={{ margin: '4px 0 12px', color: '#B3B3B3', fontSize: 14 }}>{item.category}</p>

                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    {item.media_type === 'video' && item.video_url ? (
                      <button
                        type="button"
                        onClick={() => setAudioOnly((v) => !v)}
                        style={{
                          padding: '8px 14px',
                          borderRadius: 9999,
                          border: '1px solid rgba(52, 136, 136, 0.28)',
                          backgroundColor: LAWAIH_TOKENS.bgEditorial,
                          color: LAWAIH_TOKENS.textPrimary,
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {audioOnly ? 'Switch to Video' : 'Audio Only'}
                      </button>
                    ) : null}

                    {item.is_virtual_highlight && onOpenFullTrack ? (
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
                          padding: '8px 16px',
                          borderRadius: 9999,
                          border: 'none',
                          backgroundColor: LAWAIH_TOKENS.accentPrimary,
                          color: '#FFFFFF',
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Continue Full Track
                      </button>
                    ) : null}
                  </div>
                </div>

                {/* Right-side HUD: Like (public), Dislike (private), Share */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14 }}>
                  <button
                    type="button"
                    aria-label="Like clip"
                    onClick={() => void handleReaction(item, 1)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: reaction === 1 ? LAWAIH_TOKENS.accentPrimary : '#FFFFFF',
                      cursor: 'pointer',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 4,
                    }}
                  >
                    <Ionicons name={reaction === 1 ? 'heart' : 'heart-outline'} size={28} color={reaction === 1 ? LAWAIH_TOKENS.accentPrimary : '#FFFFFF'} />
                    <span style={{ fontSize: 12, fontWeight: 700 }}>{likeCount}</span>
                  </button>

                  <button
                    type="button"
                    aria-label="Dislike clip"
                    onClick={() => void handleReaction(item, -1)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: reaction === -1 ? '#E91429' : '#B3B3B3',
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons name={reaction === -1 ? 'thumbs-down' : 'thumbs-down-outline'} size={24} color={reaction === -1 ? '#E91429' : '#B3B3B3'} />
                  </button>

                  <button
                    type="button"
                    aria-label="Share clip"
                    onClick={() => void handleShare(item)}
                    style={{
                      background: 'none',
                      border: 'none',
                      color: LAWAIH_TOKENS.textPrimary,
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons name="share-social-outline" size={25} color="#FFFFFF" />
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Off-screen dual pre-buffering for next 2 clips */}
      <div style={{ display: 'none' }} aria-hidden="true">
        {nextTwo.map((n) => (
          <audio key={`prebuf-${n.track_id}`} src={n.audio_url || n.video_url || ''} preload="auto" />
        ))}
      </div>

      {/* Cross-platform fallback Share Modal */}
      {shareItem ? (
        <div
          onClick={() => setShareItem(null)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(15, 17, 18, 0.72)',
            zIndex: Z_INDEX.MODAL_CONTENT,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              backgroundColor: LAWAIH_TOKENS.bgBase,
              border: '1px solid rgba(52, 136, 136, 0.28)',
              borderRadius: 12,
              padding: 20,
              width: 'min(360px, 90vw)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <strong style={{ fontSize: 16 }}>Share {shareItem.title}</strong>
            <button
              type="button"
              onClick={() => {
                const url = `${window.location.origin}/lamhat/${shareItem.track_id}`;
                navigator.clipboard?.writeText(url);
                showToast?.('Link copied to clipboard');
                setShareItem(null);
              }}
              style={{ padding: 10, borderRadius: 8, border: 'none', backgroundColor: LAWAIH_TOKENS.accentPrimary, color: '#FFFFFF', fontWeight: 700, cursor: 'pointer' }}
            >
              Copy Link
            </button>
            <a
              href={`https://wa.me/?text=${encodeURIComponent(`${shareItem.title} ${window.location.origin}/lamhat/${shareItem.track_id}`)}`}
              target="_blank"
              rel="noreferrer"
              style={{ padding: 10, borderRadius: 8, backgroundColor: LAWAIH_TOKENS.bgEditorial, color: '#FFFFFF', textAlign: 'center', textDecoration: 'none', fontWeight: 600 }}
            >
              Share on WhatsApp
            </a>
            <a
              href={`https://t.me/share/url?url=${encodeURIComponent(`${window.location.origin}/lamhat/${shareItem.track_id}`)}&text=${encodeURIComponent(shareItem.title)}`}
              target="_blank"
              rel="noreferrer"
              style={{ padding: 10, borderRadius: 8, backgroundColor: LAWAIH_TOKENS.bgEditorial, color: LAWAIH_TOKENS.textPrimary, textAlign: 'center', textDecoration: 'none', fontWeight: 600 }}
            >
              Share on Telegram
            </a>
          </div>
        </div>
      ) : null}
    </div>
  );
};
