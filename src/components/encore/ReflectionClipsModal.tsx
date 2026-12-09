import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Modal,
  Platform,
  SafeAreaView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, Z_INDEX } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { ReflectionClipItem } from '../../services/recommendationService';
import { telemetryService } from '../../services/telemetryService';
import { SmartArtwork } from '../SmartArtwork';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface ReflectionClipsModalProps {
  visible: boolean;
  clips: ReflectionClipItem[];
  initialIndex?: number;
  onClose: () => void;
  onNavigate?: (path: string) => void;
}

export const ReflectionClipsModal: React.FC<ReflectionClipsModalProps> = ({
  visible,
  clips,
  initialIndex = 0,
  onClose,
  onNavigate,
}) => {
  const {
    playback,
    togglePlayPause,
    likedTrackIds,
    toggleLike,
    injectClipTrackIntoAutoplay,
  } = useLawaih();

  const [activeIdx, setActiveIdx] = useState(initialIndex);
  const [isPlayingClip, setIsPlayingClip] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [injectedIds, setInjectedIds] = useState<Record<string, boolean>>({});
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const completedInjectedRef = useRef<Set<string>>(new Set());

  const clip = clips[activeIdx] || null;
  const isLiked = clip ? likedTrackIds.includes(clip.track.id) : false;

  useEffect(() => {
    if (visible) {
      setActiveIdx(Math.max(0, Math.min(initialIndex, Math.max(0, clips.length - 1))));
      setElapsedSec(0);
      // Pause main player if playing so clip audio doesn't overlap
      if (playback.isPlaying) {
        togglePlayPause();
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, initialIndex]);

  const stopClipAudio = useCallback(() => {
    if (audioRef.current) {
      try {
        audioRef.current.pause();
        audioRef.current.src = '';
      } catch {
        // ignore
      }
    }
    setIsPlayingClip(false);
  }, []);

  const triggerFlywheelInject = useCallback(
    (targetClip: ReflectionClipItem, playFull = false) => {
      setInjectedIds((prev) => ({ ...prev, [targetClip.track.id]: true }));
      injectClipTrackIntoAutoplay(targetClip.track, playFull);
    },
    [injectClipTrackIntoAutoplay]
  );

  // Web lightweight 30-second highlight player
  useEffect(() => {
    if (!visible || !clip || Platform.OS !== 'web' || typeof window === 'undefined') {
      stopClipAudio();
      return;
    }

    const url = clip.track.audio_64k_url || clip.track.audio_320k_url;
    if (!url) return;

    if (!audioRef.current) {
      audioRef.current = new window.Audio();
    }
    const el = audioRef.current;
    el.pause();
    el.src = url;
    el.preload = 'auto';
    el.currentTime = 0;

    telemetryService.trackImpression({
      item_id: clip.track.id,
      surface: 'reflection_clip',
      shelf_id: 'reflection_clips_feed',
      position: activeIdx,
      was_clicked: true,
    });

    const startOffset = clip.clipStartSec || 0;
    const clipLen = clip.clipDurationSec || 30;
    let seekApplied = false;

    const handleLoaded = () => {
      if (!seekApplied && Number.isFinite(el.duration) && el.duration > startOffset + 10) {
        el.currentTime = startOffset;
        seekApplied = true;
      }
    };

    const handleTimeUpdate = () => {
      const base = seekApplied ? startOffset : 0;
      const cur = Math.max(0, el.currentTime - base);
      setElapsedSec(Math.min(clipLen, cur));

      if (cur >= clipLen) {
        // Clip finished -> Cross-Surface Flywheel: inject full Surah/Lecture into Autoplay & Quick Picks
        if (!completedInjectedRef.current.has(clip.track.id)) {
          completedInjectedRef.current.add(clip.track.id);
          triggerFlywheelInject(clip, false);
        }
        // Loop snippet seamlessly so user can keep reflecting
        el.currentTime = base;
        setElapsedSec(0);
      }
    };

    el.addEventListener('loadedmetadata', handleLoaded);
    el.addEventListener('timeupdate', handleTimeUpdate);

    el.play()
      .then(() => setIsPlayingClip(true))
      .catch(() => setIsPlayingClip(false));

    return () => {
      el.removeEventListener('loadedmetadata', handleLoaded);
      el.removeEventListener('timeupdate', handleTimeUpdate);
      el.pause();
    };
  }, [visible, clip, activeIdx, stopClipAudio, triggerFlywheelInject]);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      stopClipAudio();
    };
  }, [stopClipAudio]);

  const handleTogglePlay = useCallback(() => {
    if (Platform.OS !== 'web' || !audioRef.current) return;
    if (audioRef.current.paused) {
      audioRef.current
        .play()
        .then(() => setIsPlayingClip(true))
        .catch(() => setIsPlayingClip(false));
    } else {
      audioRef.current.pause();
      setIsPlayingClip(false);
    }
  }, []);

  const handleReplay = useCallback(() => {
    if (!clip) return;
    if (Platform.OS === 'web' && audioRef.current) {
      const start =
        Number.isFinite(audioRef.current.duration) &&
        audioRef.current.duration > clip.clipStartSec + 10
          ? clip.clipStartSec
          : 0;
      audioRef.current.currentTime = start;
      setElapsedSec(0);
      audioRef.current
        .play()
        .then(() => setIsPlayingClip(true))
        .catch(() => {});
    }
    // Replaying a clip signals strong intent -> inject full track into Autoplay queue
    triggerFlywheelInject(clip, false);
  }, [clip, triggerFlywheelInject]);

  const handleLikeClip = useCallback(() => {
    if (!clip) return;
    toggleLike(clip.track.id);
    if (!isLiked) {
      triggerFlywheelInject(clip, false);
    }
  }, [clip, isLiked, toggleLike, triggerFlywheelInject]);

  const handlePlayFull = useCallback(() => {
    if (!clip) return;
    stopClipAudio();
    triggerFlywheelInject(clip, true);
    onClose();
  }, [clip, stopClipAudio, triggerFlywheelInject, onClose]);

  const goPrev = useCallback(() => {
    setElapsedSec(0);
    setActiveIdx((prev) => (prev - 1 + clips.length) % clips.length);
  }, [clips.length]);

  const goNext = useCallback(() => {
    setElapsedSec(0);
    setActiveIdx((prev) => (prev + 1) % clips.length);
  }, [clips.length]);

  // Keyboard shortcuts on web
  useEffect(() => {
    if (!visible || Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        stopClipAudio();
        onClose();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        goPrev();
      } else if (e.key === ' ') {
        e.preventDefault();
        handleTogglePlay();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visible, stopClipAudio, onClose, goNext, goPrev, handleTogglePlay]);

  if (!visible || !clip) return null;

  const progressPct = Math.min(100, (elapsedSec / Math.max(1, clip.clipDurationSec)) * 100);
  const isInjected = Boolean(injectedIds[clip.track.id]);

  if (Platform.OS === 'web') {
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Reflection Clips"
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: Z_INDEX.MODAL_CONTENT,
          backgroundColor: 'rgba(15, 17, 18, 0.88)',
          backdropFilter: 'blur(12px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
        onClick={() => {
          stopClipAudio();
          onClose();
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            position: 'relative',
            width: '100%',
            maxWidth: 420,
            height: 'min(86vh, 720px)',
            borderRadius: 16,
            overflow: 'hidden',
            backgroundColor: ENCORE.bgBase,
            border: '1px solid rgba(255,255,255,0.1)',
            boxShadow: '0 24px 64px rgba(0,0,0,0.75)',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
          }}
        >
          {/* Ambient radial glow */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              background:
                'radial-gradient(circle at 50% 25%, rgba(52, 136, 136, 0.18) 0%, rgba(18, 18, 18, 0.96) 68%)',
              pointerEvents: 'none',
            }}
          />

          {/* Top Bar + 30s Progress */}
          <div style={{ position: 'relative', zIndex: 2, padding: '14px 16px 0' }}>
            <div
              style={{
                height: 3,
                borderRadius: 2,
                backgroundColor: 'rgba(255,255,255,0.16)',
                overflow: 'hidden',
                marginBottom: 12,
              }}
            >
              <div
                style={{
                  width: `${progressPct}%`,
                  height: '100%',
                  backgroundColor: ENCORE.accentGreen,
                  transition: 'width 200ms linear',
                }}
              />
            </div>

            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    color: ENCORE.accentGreen,
                    backgroundColor: 'rgba(52, 136, 136, 0.14)',
                    padding: '4px 10px',
                    borderRadius: 9999,
                  }}
                >
                  {clip.categoryLabel}
                </span>
                <span style={{ fontSize: 12, color: ENCORE.textSubdued }}>
                  {activeIdx + 1} / {clips.length}
                </span>
              </div>

              <button
                type="button"
                aria-label="Close Reflection Clips"
                onClick={() => {
                  stopClipAudio();
                  onClose();
                }}
                style={{
                  width: 32,
                  height: 32,
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: 'rgba(255,255,255,0.1)',
                  color: LAWAIH_TOKENS.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="close" size={18} color="#FFFFFF" />
              </button>
            </div>
          </div>

          {/* Center Artwork + Reflection Excerpt */}
          <div
            style={{
              position: 'relative',
              zIndex: 2,
              flex: 1,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '12px 24px',
              textAlign: 'center',
              gap: 16,
            }}
          >
            <div
              role="button"
              tabIndex={0}
              onClick={handleTogglePlay}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleTogglePlay();
              }}
              style={{
                position: 'relative',
                borderRadius: 12,
                overflow: 'hidden',
                cursor: 'pointer',
                boxShadow: '0 16px 40px rgba(0,0,0,0.55)',
              }}
            >
              <SmartArtwork
                uri={clip.track.cover_url || clip.track.reciter?.avatar_url}
                title={clip.track.title}
                categoryHint={clip.track.category?.slug || 'quran'}
                size={210}
                borderRadius={12}
              />
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  backgroundColor: isPlayingClip ? 'rgba(0,0,0,0.12)' : 'rgba(0,0,0,0.42)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div
                  style={{
                    width: 52,
                    height: 52,
                    borderRadius: '50%',
                    backgroundColor: ENCORE.accentGreen,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
                  }}
                >
                  <Ionicons
                    name={isPlayingClip ? 'pause' : 'play'}
                    size={24}
                    color={LAWAIH_TOKENS.bgVoid}
                    style={isPlayingClip ? undefined : { marginLeft: 3 }}
                  />
                </div>
              </div>
            </div>

            {clip.excerptArabic ? (
              <div
                dir="rtl"
                style={{
                  fontFamily: "'Amiri Quran', 'Noto Naskh Arabic', serif",
                  fontSize: 22,
                  lineHeight: 1.7,
                  color: LAWAIH_TOKENS.textPrimary,
                }}
              >
                {clip.excerptArabic}
              </div>
            ) : null}

            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <div
                dir="auto"
                style={{
                  fontSize: 18,
                  fontWeight: 800,
                  color: ENCORE.textPrimary,
                  lineHeight: 1.3,
                }}
              >
                {clip.track.title}
              </div>
              <button
                type="button"
                onClick={() => {
                  if (clip.track.reciter?.slug && onNavigate) {
                    stopClipAudio();
                    onClose();
                    onNavigate(`/scholar/${encodeURIComponent(clip.track.reciter.slug)}`);
                  }
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  color: ENCORE.textSecondary,
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 5,
                }}
              >
                <span>{clip.track.reciter?.name || 'Verified Sunni Voice'}</span>
                <Ionicons name="checkmark-circle" size={14} color={ENCORE.accentVerified} />
              </button>
              <div
                style={{
                  fontSize: 12.5,
                  color: ENCORE.textSubdued,
                  marginTop: 4,
                  lineHeight: 1.45,
                }}
              >
                {clip.excerptEnglish}
              </div>
            </div>

            {isInjected ? (
              <div
                style={{
                  fontSize: 11.5,
                  fontWeight: 700,
                  color: ENCORE.accentGreen,
                  backgroundColor: 'rgba(52, 136, 136, 0.12)',
                  border: '1px solid rgba(52, 136, 136, 0.3)',
                  borderRadius: 9999,
                  padding: '4px 12px',
                }}
              >
                Full recitation queued in Autoplay & Quick Picks
              </div>
            ) : null}
          </div>

          {/* Bottom Action Dock */}
          <div
            style={{
              position: 'relative',
              zIndex: 2,
              padding: '12px 18px 18px',
              borderTop: '1px solid rgba(255,255,255,0.08)',
              backgroundColor: 'rgba(12, 12, 12, 0.92)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 8,
              }}
            >
              <button
                type="button"
                onClick={handleReplay}
                style={{
                  flex: 1,
                  height: 38,
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.14)',
                  backgroundColor: '#1E1E1E',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 12.5,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="refresh" size={15} color="#FFFFFF" />
                <span>Replay 30s</span>
              </button>

              <button
                type="button"
                onClick={handleLikeClip}
                style={{
                  flex: 1,
                  height: 38,
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.14)',
                  backgroundColor: isLiked ? 'rgba(52, 136, 136, 0.16)' : '#1E1E1E',
                  color: isLiked ? ENCORE.accentGreen : '#FFFFFF',
                  fontSize: 12.5,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <Ionicons
                  name={isLiked ? 'heart' : 'heart-outline'}
                  size={15}
                  color={isLiked ? ENCORE.accentGreen : '#FFFFFF'}
                />
                <span>{isLiked ? 'Saved' : 'Save'}</span>
              </button>

              <button
                type="button"
                aria-label="Previous clip"
                onClick={goPrev}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: '50%',
                  border: '1px solid rgba(255,255,255,0.14)',
                  backgroundColor: '#1E1E1E',
                  color: LAWAIH_TOKENS.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="chevron-up" size={18} color="#FFFFFF" />
              </button>

              <button
                type="button"
                aria-label="Next clip"
                onClick={goNext}
                style={{
                  width: 38,
                  height: 38,
                  borderRadius: '50%',
                  border: '1px solid rgba(255,255,255,0.14)',
                  backgroundColor: '#1E1E1E',
                  color: LAWAIH_TOKENS.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="chevron-down" size={18} color="#FFFFFF" />
              </button>
            </div>

            <button
              type="button"
              onClick={handlePlayFull}
              style={{
                width: '100%',
                height: 44,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: LAWAIH_TOKENS.bgVoid,
                fontSize: 14,
                fontWeight: 800,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                cursor: 'pointer',
              }}
            >
              <Ionicons name="play" size={16} color={LAWAIH_TOKENS.bgVoid} />
              <span>Play Full Surah / Lecture</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  // Native fallback modal
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={styles.nativeContainer}>
        <View style={styles.nativeHeader}>
          <Text style={styles.nativeBadge}>{clip.categoryLabel}</Text>
          <TouchableOpacity onPress={onClose} style={styles.nativeCloseBtn}>
            <Ionicons name="close" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        </View>
        <View style={styles.nativeCenter}>
          <SmartArtwork
            uri={clip.track.cover_url || clip.track.reciter?.avatar_url}
            title={clip.track.title}
            categoryHint={clip.track.category?.slug || 'quran'}
            size={210}
            borderRadius={12}
          />
          <Text style={styles.nativeTitle}>{clip.track.title}</Text>
          <Text style={styles.nativeSubtitle}>
            {clip.track.reciter?.name || 'Verified Sunni Voice'}
          </Text>
          <Text style={styles.nativeExcerpt}>{clip.excerptEnglish}</Text>
        </View>
        <View style={styles.nativeFooter}>
          <View style={styles.nativeRow}>
            <TouchableOpacity style={styles.nativeSecBtn} onPress={goPrev}>
              <Text style={styles.nativeSecText}>Previous</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.nativeSecBtn} onPress={handleLikeClip}>
              <Text style={styles.nativeSecText}>{isLiked ? 'Saved' : 'Save'}</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.nativeSecBtn} onPress={goNext}>
              <Text style={styles.nativeSecText}>Next</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity style={styles.nativePrimaryBtn} onPress={handlePlayFull}>
            <Text style={styles.nativePrimaryText}>Play Full Surah / Lecture</Text>
          </TouchableOpacity>
        </View>
      </SafeAreaView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  nativeContainer: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgVoid,
    justifyContent: 'space-between',
    padding: 20,
  },
  nativeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  nativeBadge: {
    color: ENCORE.accentGreen,
    fontWeight: '700',
    fontSize: 13,
  },
  nativeCloseBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeCenter: {
    alignItems: 'center',
    gap: 12,
  },
  nativeTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 20,
    fontWeight: '800',
    textAlign: 'center',
  },
  nativeSubtitle: {
    color: ENCORE.textSecondary,
    fontSize: 14,
    fontWeight: '600',
  },
  nativeExcerpt: {
    color: ENCORE.textSubdued,
    fontSize: 13,
    textAlign: 'center',
  },
  nativeFooter: {
    gap: 12,
  },
  nativeRow: {
    flexDirection: 'row',
    gap: 10,
  },
  nativeSecBtn: {
    flex: 1,
    height: 40,
    borderRadius: 20,
    backgroundColor: '#1E1E1E',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeSecText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
  },
  nativePrimaryBtn: {
    height: 46,
    borderRadius: 23,
    backgroundColor: ENCORE.accentGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativePrimaryText: {
    color: LAWAIH_TOKENS.bgVoid,
    fontSize: 15,
    fontWeight: '800',
  },
});
