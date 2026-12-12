import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, Z_INDEX, slugifyLabel } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { audioPhysics } from '../services/audioPhysics';
import { toDisplayImageUri } from '../services/artworkResolver';
import { telemetryService } from '../services/telemetryService';
import { fetchPublicLikeCount, toggleTrackReaction } from '../services/reactionsAndAnalyticsService';
import {
  LYRICS_LANGUAGES_BY_CODE,
  LYRICS_LANGUAGE_GROUPS,
  LyricsPayload,
  SyncedLyricLine,
  detectScriptClass,
  fetchSyncedLyrics,
  getSavedLyricsLang,
  saveLyricsLang,
} from '../services/lyricsService';
import {
  BACKDROP_SCENE_OPTIONS,
  BackdropLoopItem,
  BackdropManifest,
  BackdropQualityTier,
  BackdropSelection,
  ResolvedBackdrop,
  fetchBackdropManifest,
  getCachedBackdropManifest,
  prefetchClipBackdropAsset,
  prefersReducedMotion,
  resolveBackdropVideoUrl,
  resolveClipBackdrop,
  selectInitialBackdropTier,
  snapClipWindowToLyricLines,
  stepDownBackdropTier,
} from '../services/clipBackdropService';
import {
  LamhatClip,
  consumePrewarmedLamhatFeed,
  fetchClipsFeedPage,
  lamhatClipToTrack,
  markSessionClipSeen,
  pinTrackToQuickPicks,
  sendLamhatEvent,
} from '../services/phase2Service';
import { adaptiveStreamService } from '../services/adaptiveStreamService';
import { Track } from '../types/catalog';
import { LAWAIH_TOKENS, TABULAR_NUMS_STYLE } from '../theme/tokens';
import { Z_LOCAL } from '../theme/zIndex';
import '../styles/lamhatPlayer.css';
import { getApiOrigin, isCapacitorNative } from '../platform/detect';
import {
  cancelExportJob,
  dismissExportJob,
  enqueueBackgroundClipExport,
  getExportJobsSnapshot,
  subscribeExportJobs,
  type ExportJob,
} from '../lib/backgroundExportQueue';
import { buildShortShareMeta, formatShortClipTitle } from '../utils/clipTitleFormat';
import { useSmartClipBuffering, type SmartBufferSnapshot } from '../hooks/useSmartClipBuffering';
import {
  filterWordsToClipWindow,
  resolveFullTrackCtaLabel,
  stripTimestampsFromTitle,
} from '../../shared/virtualClipsEngine';

interface LamhatPlayerProps {
  seedTrackId?: string;
  manageMainAudioInShell?: boolean;
  onNavigate?: (path: string) => void;
  onClose?: () => void;
  onHandoffToFullTrack?: (track: Track, currentMillis: number, openMushaf: boolean) => void;
}

const CLIPS_CATEGORY_FILTERS = [
  { id: '', label: 'For You' },
  { id: 'quran', label: 'Quran' },
  { id: 'naats', label: 'Naat Sharif' },
  { id: 'bayans', label: 'Bayans' },
  { id: 'calm', label: 'Serene' },
] as const;

const QUICK_TRANSLATION_LANGS = [
  { code: 'en', label: 'English' },
  { code: 'ur', label: 'Urdu' },
  { code: 'ur-Latn', label: 'Roman Urdu' },
  { code: 'ar', label: 'Arabic' },
  { code: 'id', label: 'Indonesian' },
  { code: 'tr', label: 'Turkish' },
  { code: 'fr', label: 'French' },
  { code: 'off', label: 'Off' },
] as const;

const CLIPS_TRANS_LANG_KEY = 'lawaih_clips_trans_lang_v1';
const WAVEFORM_BARS = 24;

function loadInitialTranslationLang(): string {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'en';
  try {
    const saved = window.localStorage.getItem(CLIPS_TRANS_LANG_KEY);
    if (saved === 'off' || (saved && LYRICS_LANGUAGES_BY_CODE[saved])) return saved;
    const lyricsSaved = getSavedLyricsLang();
    if (lyricsSaved && lyricsSaved !== 'original') return lyricsSaved;
  } catch {
    // ignore storage errors
  }
  return 'en';
}

function saveTranslationLangPref(code: string): void {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CLIPS_TRANS_LANG_KEY, code);
    if (code !== 'off') saveLyricsLang(code);
  } catch {
    // ignore storage errors
  }
}

function resolveClipStreamUrl(clip: LamhatClip, attempt = 0): string {
  const origin = getApiOrigin();
  const directCandidate = clip.r2_audio_url || clip.audio_url || '';

  // Attempt 0: Direct fast CDN / R2 audio when CORS-friendly
  if (Platform.OS === 'web' && attempt === 0 && directCandidate) {
    try {
      const host = new URL(directCandidate).hostname.toLowerCase();
      if (
        host === 'lawaihmedia.zainaxes.com' ||
        host.endsWith('.r2.dev') ||
        host.endsWith('quranicaudio.com')
      ) {
        return directCandidate;
      }
    } catch {
      // fall through to edge stream endpoint
    }
  }

  // Attempt 0 (non-CDN) or Attempt 1: Edge-cached /api/stream/:trackId?tier=low
  if (Platform.OS === 'web' && attempt <= 1 && clip.track_id) {
    return `${origin}/api/stream/${encodeURIComponent(clip.track_id)}?tier=low&retry=${attempt}`;
  }

  // Attempt 2: Direct media proxy fallback
  if (Platform.OS === 'web' && directCandidate && /^https?:\/\//i.test(directCandidate)) {
    return `${origin}/api/media?url=${encodeURIComponent(directCandidate)}`;
  }

  if (Platform.OS === 'web' && clip.track_id) {
    return `${origin}/api/stream/${encodeURIComponent(clip.track_id)}?tier=low&retry=${attempt}`;
  }

  return directCandidate;
}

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
    return `${getApiOrigin()}/api/media?url=${encodeURIComponent(rawUrl)}`;
  } catch {
    return rawUrl;
  }
}

const DISALLOWED_HALLUCINATION_SCRIPT_RE =
  /[\u0A00-\u0A7F\u0400-\u04FF\u3040-\u30FF\u4E00-\u9FFF\uAC00-\uD7AF\u0E00-\u0E7F\u0530-\u058F\u10A0-\u10FF]/g;

function normalizeInlineLyricsSlice(
  inlineSlice: LamhatClip['lyrics_slice'],
  trackId: string,
  fallbackLang: string
): LyricsPayload | null {
  if (!inlineSlice || !Array.isArray(inlineSlice.lines) || inlineSlice.lines.length === 0) {
    return null;
  }

  const rawLines = inlineSlice.lines as any[];
  const first = rawLines[0];
  const isV2Ms =
    (inlineSlice as any).version === 2 ||
    (typeof first?.s === 'number' && typeof first?.start !== 'number');

  const lines: SyncedLyricLine[] = [];
  for (let i = 0; i < rawLines.length; i += 1) {
    const ln = rawLines[i];
    if (!ln || typeof ln !== 'object') continue;
    const text = String(ln.t ?? ln.text ?? '').trim();
    if (!text) continue;
    const start = isV2Ms
      ? Number(ln.s ?? 0) / 1000
      : Number(ln.start ?? ln.startSec ?? 0);
    const rawEnd = isV2Ms
      ? Number(ln.e ?? start * 1000 + 3500) / 1000
      : Number(ln.end ?? ln.endSec ?? start + 3.5);
    const end = Math.max(start + 0.2, Number.isFinite(rawEnd) ? rawEnd : start + 3.5);
    const tr =
      typeof ln.tr === 'string' && ln.tr.trim()
        ? ln.tr.trim()
        : typeof ln.translationEn === 'string' && ln.translationEn.trim()
        ? ln.translationEn.trim()
        : typeof ln.translation === 'string' && ln.translation.trim()
        ? ln.translation.trim()
        : undefined;
    const rawWords = Array.isArray(ln.words) ? ln.words : [];
    const words = rawWords
      .map((w: any) => {
        const word = String(w?.w ?? w?.word ?? '').trim();
        const ws = isV2Ms ? Number(w?.s ?? start * 1000) / 1000 : Number(w?.start ?? start);
        const we = isV2Ms
          ? Number(w?.e ?? end * 1000) / 1000
          : Number(w?.end ?? Math.max(ws + 0.15, end));
        return { word, start: ws, end: Math.max(ws + 0.05, we) };
      })
      .filter((w: { word: string }) => w.word.length > 0);

    lines.push({
      start,
      end,
      text,
      ...(tr ? { tr, translation: tr } : {}),
      ...(words.length > 0 ? { words } : {}),
    });
  }

  if (lines.length === 0) return null;
  lines.sort((a, b) => a.start - b.start);

  return {
    status: 'ready',
    source: (inlineSlice as any).source || 'track_lyrics',
    track_id: trackId,
    language: inlineSlice.language || fallbackLang,
    script: inlineSlice.script || undefined,
    is_rtl: Boolean(inlineSlice.is_rtl),
    syncType: (inlineSlice as any).syncType || inlineSlice.sync_type || (lines.some((l) => l.words?.length) ? 'word' : 'line'),
    lines,
  } as LyricsPayload;
}

function hasReliableSyncedLyricsForWindow(
  payload: LyricsPayload | null | undefined,
  winStartSec: number,
  winEndSec: number,
  trackDurationSec?: number
): boolean {
  if (!payload || !Array.isArray(payload.lines) || payload.lines.length === 0) return false;
  const status = String(payload.status || '');
  if (
    status === 'processing' ||
    status === 'generating' ||
    status === 'unavailable' ||
    status === 'error'
  ) {
    return false;
  }

  // Reject static / unsynced lyrics whose timestamps are synthetic placeholders
  const syncType = String(payload.syncType || (payload as any).sync_type || '');
  const source = String(payload.source || '');
  if (
    payload.isStaticKalam ||
    payload.isQuranFollowAlong ||
    syncType === 'static' ||
    source === 'supabase_static' ||
    source === 'static' ||
    source === 'kalam_static'
  ) {
    return false;
  }

  const lines = payload.lines;
  const maxEndSec = lines.reduce(
    (mx, ln) => Math.max(mx, Number(ln.end) || Number(ln.start) || 0),
    0
  );

  // Reject mismatched Quran/API durations (e.g. 124s synthetic ayah timings on a 2600s Surah Yaseen file)
  if (
    (source === 'qdc_v4' ||
      source === 'quran_api' ||
      source === 'quran_verses' ||
      source === 'quran_text') &&
    trackDurationSec &&
    trackDurationSec > 60 &&
    (maxEndSec < trackDurationSec * 0.45 || maxEndSec > trackDurationSec * 1.45)
  ) {
    return false;
  }

  // Reject synthetic uniform-interval timings (e.g. idx * 4s or idx * 1s with zero word timings)
  if (lines.length >= 6 && !lines.some((ln) => ln.words && ln.words.length > 0)) {
    const firstDur = (Number(lines[0].end) || 0) - (Number(lines[0].start) || 0);
    if (firstDur > 0 && Math.abs(firstDur - Math.round(firstDur)) < 0.001) {
      let uniformCount = 0;
      for (let i = 0; i < lines.length; i += 1) {
        const s = Number(lines[i].start) || 0;
        const e = Number(lines[i].end) || 0;
        if (
          Math.abs(s - Math.round(s)) < 0.001 &&
          Math.abs(e - s - firstDur) < 0.001
        ) {
          uniformCount += 1;
        }
      }
      if (uniformCount / lines.length >= 0.9) {
        return false;
      }
    }
  }

  const wStart = Math.max(0, Number(winStartSec) || 0);
  const wEnd = Math.max(wStart + 10, Number(winEndSec) || wStart + 25);

  const windowLines = lines.filter((ln) => {
    const s = Number(ln.start) || 0;
    const e = Math.max(s + 0.1, Number(ln.end) || s + 3);
    return e >= wStart - 2 && s <= wEnd + 2 && Boolean(String(ln.text || '').trim());
  });

  // Require at least one real synced line overlapping the clip playback window
  if (windowLines.length === 0) return false;

  // Reject corrupted wrong-script Whisper hallucinations (e.g., Gurmukhi/CJK/Cyrillic on Urdu/Arabic audio)
  const combinedText = windowLines.map((ln) => ln.text).join(' ');
  const letterCount = (combinedText.match(/\p{L}/gu) || []).length;
  if (letterCount > 0) {
    const badMatches = combinedText.match(DISALLOWED_HALLUCINATION_SCRIPT_RE);
    if (badMatches && badMatches.length / letterCount >= 0.15) {
      return false;
    }
  }

  // Reject single stretched hallucination spanning >18s with only a handful of words
  if (windowLines.length === 1) {
    const only = windowLines[0];
    const span = (Number(only.end) || 0) - (Number(only.start) || 0);
    const wordCount = only.text.trim().split(/\s+/).filter(Boolean).length;
    if (span > 18 && wordCount <= 5) {
      return false;
    }
  }

  // Reject repetitive Whisper hallucination loops (same short phrase repeated 3+ times in a row)
  if (windowLines.length >= 3) {
    let repeatRun = 1;
    for (let i = 1; i < windowLines.length; i += 1) {
      const prev = windowLines[i - 1].text.trim().toLowerCase();
      const cur = windowLines[i].text.trim().toLowerCase();
      if (cur && cur === prev && cur.length <= 40) {
        repeatRun += 1;
        if (repeatRun >= 3) return false;
      } else {
        repeatRun = 1;
      }
    }
  }

  return true;
}

function findActiveLyricLineIndex(
  payload: LyricsPayload | null | undefined,
  currentSec: number
): number {
  if (!payload || !payload.lines || payload.lines.length === 0) return -1;
  if (!Number.isFinite(currentSec) || currentSec < 0) return -1;

  const lines = payload.lines;

  // Pass 1: exact active timestamp match (iterate backwards so slight overlaps pick the newest started line)
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const start = Number(lines[i].start);
    const end = Math.max(start + 0.2, Number(lines[i].end) || start + 3.5);
    if (currentSec >= start - 0.15 && currentSec <= end + 0.15) {
      return i;
    }
  }

  // Pass 2: brief natural breath hold (<= 1.5s after line end, strictly before next line starts)
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const start = Number(lines[i].start);
    const end = Math.max(start + 0.2, Number(lines[i].end) || start + 3.5);
    if (currentSec > end + 0.15 && currentSec <= end + 1.5) {
      const next = lines[i + 1];
      if (!next || currentSec < Number(next.start) - 0.15) {
        return i;
      }
    }
  }

  // Pass 3: bounded look-ahead (<= 2.0s strictly ahead) so a brief silence at clip start
  // or between phrases shows the exact upcoming line softly dimmed (`future`) until spoken.
  let soonestIdx = -1;
  let soonestDelta = Infinity;
  for (let i = 0; i < lines.length; i += 1) {
    const start = Number(lines[i].start);
    const delta = start - currentSec;
    if (delta > 0.15 && delta <= 2.0 && delta < soonestDelta) {
      soonestDelta = delta;
      soonestIdx = i;
    }
  }
  if (soonestIdx >= 0) {
    return soonestIdx;
  }

  // Outside active speech: return -1 (NEVER fall back to line 0!)
  return -1;
}

function resolveLyricsForTrack(
  map: Record<string, LyricsPayload>,
  trackId: string,
  requestedTransLang: string | null,
  winStartSec: number,
  winEndSec: number,
  trackDurationSec?: number
): LyricsPayload | undefined {
  if (requestedTransLang) {
    const transPayload = map[`${trackId}::${requestedTransLang}`];
    if (
      transPayload &&
      hasReliableSyncedLyricsForWindow(transPayload, winStartSec, winEndSec, trackDurationSec)
    ) {
      return transPayload;
    }
  }
  const origPayload = map[`${trackId}::original`];
  if (
    origPayload &&
    hasReliableSyncedLyricsForWindow(origPayload, winStartSec, winEndSec, trackDurationSec)
  ) {
    return origPayload;
  }
  return (requestedTransLang ? map[`${trackId}::${requestedTransLang}`] : undefined) || origPayload;
}

function formatCompactCount(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
  return String(Math.max(0, n));
}

function buildSocialLinksFallback(shareUrl: string, title: string) {
  const text = encodeURIComponent(`${title} — Listen on Taffarus`);
  const url = encodeURIComponent(shareUrl);
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${title}\n${shareUrl}`)}`,
    telegram: `https://t.me/share/url?url=${url}&text=${text}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
    x: `https://twitter.com/intent/tweet?text=${text}&url=${url}`,
  };
}

// Adaptive multi-tier backdrop player (720p -> 540p -> 360p -> Ken Burns poster)
// with strict decoder release on off-window slides (max 2 active decoders)
const WindowedBackdropVideo: React.FC<{
  item: BackdropLoopItem;
  isActive: boolean;
  isPlaying: boolean;
  isHiddenDoc: boolean;
  stallEpoch: number;
}> = ({ item, isActive, isPlaying, isHiddenDoc, stallEpoch }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [tier, setTier] = useState<BackdropQualityTier>(() => selectInitialBackdropTier());
  const [fadingIn, setFadingIn] = useState(false);
  const lastStallEpochRef = useRef(stallEpoch);

  useEffect(() => {
    setTier(selectInitialBackdropTier());
  }, [item.id]);

  // Step down backdrop quality tier immediately if audio stalls on the active slide
  useEffect(() => {
    if (stallEpoch !== lastStallEpochRef.current) {
      lastStallEpochRef.current = stallEpoch;
      if (isActive) {
        setTier((prev) => stepDownBackdropTier(prev));
      }
    }
  }, [stallEpoch, isActive]);

  const activeSrc = resolveBackdropVideoUrl(item, tier);

  useEffect(() => {
    if (!activeSrc) return;
    setFadingIn(true);
    const t = window.setTimeout(() => setFadingIn(false), 230);
    return () => window.clearTimeout(t);
  }, [activeSrc]);

  useEffect(() => {
    const el = videoRef.current;
    if (!el || !activeSrc) return;
    if (isActive && isPlaying && !isHiddenDoc) {
      el.play().catch(() => {});
    } else {
      el.pause();
    }
  }, [isActive, isPlaying, isHiddenDoc, activeSrc]);

  // Downgrade one tier on video decode/network error or >1500ms stall without touching audio/lyrics
  useEffect(() => {
    const el = videoRef.current;
    if (!el || !activeSrc || tier === 'poster') return;

    let waitTimer: ReturnType<typeof setTimeout> | null = null;
    const clearWait = () => {
      if (waitTimer) {
        clearTimeout(waitTimer);
        waitTimer = null;
      }
    };
    const onWaiting = () => {
      clearWait();
      if (!isActive || !isPlaying || isHiddenDoc) return;
      waitTimer = setTimeout(() => {
        setTier((prev) => stepDownBackdropTier(prev));
      }, 1500);
    };
    const onError = () => {
      clearWait();
      setTier((prev) => stepDownBackdropTier(prev));
    };

    el.addEventListener('waiting', onWaiting);
    el.addEventListener('playing', clearWait);
    el.addEventListener('canplay', clearWait);
    el.addEventListener('error', onError);

    return () => {
      clearWait();
      el.removeEventListener('waiting', onWaiting);
      el.removeEventListener('playing', clearWait);
      el.removeEventListener('canplay', clearWait);
      el.removeEventListener('error', onError);
    };
  }, [activeSrc, tier, isActive, isPlaying, isHiddenDoc]);

  useEffect(() => {
    const el = videoRef.current;
    return () => {
      if (el) {
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch {
          // ignore
        }
      }
    };
  }, [activeSrc]);

  if (tier === 'poster' || !activeSrc) {
    return item.posterUrl ? (
      <img
        key={`poster-${item.id}`}
        src={item.posterUrl}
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
    ) : null;
  }

  return (
    <video
      ref={videoRef}
      key={activeSrc}
      src={activeSrc}
      poster={item.posterUrl || undefined}
      muted
      loop
      playsInline
      crossOrigin="anonymous"
      preload={isActive ? 'auto' : 'metadata'}
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        opacity: fadingIn ? 0.55 : 1,
        transition: 'opacity 220ms ease',
        pointerEvents: 'none',
      }}
    />
  );
};

// Native uploaded short video (`clip_source === 'native_clip'`) with aspect-ratio safe framing
const NativeClipVideo: React.FC<{
  videoUrl: string;
  posterUrl?: string | null;
  isActive: boolean;
  isPlaying: boolean;
  isMuted: boolean;
  isHiddenDoc: boolean;
  onVideoRef: (el: HTMLVideoElement | null) => void;
  onTimeTick: (curSec: number, durSec: number) => void;
  onAutoplayBlocked: () => void;
  onEndedLoop: () => void;
}> = ({
  videoUrl,
  posterUrl,
  isActive,
  isPlaying,
  isMuted,
  isHiddenDoc,
  onVideoRef,
  onTimeTick,
  onAutoplayBlocked,
  onEndedLoop,
}) => {
  const elRef = useRef<HTMLVideoElement | null>(null);
  const [isPortraitFit, setIsPortraitFit] = useState(true);

  const attachRef = useCallback(
    (node: HTMLVideoElement | null) => {
      elRef.current = node;
      if (isActive) onVideoRef(node);
    },
    [isActive, onVideoRef]
  );

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    el.muted = isMuted;
    if (isActive && isPlaying && !isHiddenDoc) {
      el.play().catch((err: any) => {
        if (err?.name === 'NotAllowedError') {
          onAutoplayBlocked();
        }
      });
    } else {
      el.pause();
    }
  }, [isActive, isPlaying, isMuted, isHiddenDoc, onAutoplayBlocked]);

  useEffect(() => {
    const el = elRef.current;
    return () => {
      if (el) {
        try {
          el.pause();
          el.removeAttribute('src');
          el.load();
        } catch {
          // ignore
        }
      }
    };
  }, []);

  return (
    <>
      {!isPortraitFit && posterUrl ? (
        <img
          src={posterUrl}
          alt=""
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: -24,
            width: 'calc(100% + 48px)',
            height: 'calc(100% + 48px)',
            objectFit: 'cover',
            filter: 'blur(24px) brightness(0.42)',
            transform: 'scale(1.08)',
            pointerEvents: 'none',
          }}
        />
      ) : null}
      <video
        ref={attachRef}
        src={resolveClipAudioUrl(videoUrl)}
        poster={posterUrl || undefined}
        playsInline
        muted={isMuted}
        preload={isActive ? 'auto' : 'metadata'}
        onLoadedMetadata={(e) => {
          const v = e.currentTarget;
          if (v.videoWidth > 0 && v.videoHeight > 0) {
            setIsPortraitFit(v.videoWidth / v.videoHeight <= 0.85);
          }
        }}
        onTimeUpdate={(e) => {
          if (!isActive) return;
          const v = e.currentTarget;
          onTimeTick(v.currentTime || 0, Number.isFinite(v.duration) ? v.duration : 30);
        }}
        onEnded={() => {
          if (isActive) onEndedLoop();
        }}
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          objectFit: isPortraitFit ? 'cover' : 'contain',
          backgroundColor: isPortraitFit ? '#0A0B0C' : 'transparent',
          pointerEvents: 'none',
        }}
      />
    </>
  );
};

// GPU compositor-only fallback waveform pulse when lyrics are processing/unavailable
const MinimalWaveformPulse: React.FC<{ isPlaying: boolean; isActive: boolean }> = React.memo(
  ({ isPlaying, isActive }) => {
    const running = isActive && isPlaying;
    return (
      <div
        aria-hidden="true"
        data-clip-waveform="24"
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 3.5,
          height: 28,
        }}
      >
        {Array.from({ length: WAVEFORM_BARS }).map((_, i) => (
          <span
            key={i}
            className="lawaih-waveform-bar"
            style={{
              backgroundColor: i % 3 === 0 ? '#348888' : 'rgba(229, 229, 231, 0.72)',
              animationDelay: `${-((i % 7) * 0.14).toFixed(2)}s`,
              animationPlayState: running ? 'running' : 'paused',
            }}
          />
        ))}
      </div>
    );
  }
);

interface ClipSlideProps {
  clip: LamhatClip;
  idx: number;
  isActive: boolean;
  isNextSlide: boolean;
  isDesktop: boolean;
  isPlaying: boolean;
  isMuted: boolean;
  isHiddenDoc: boolean;
  cleanView: boolean;
  autoplayMutedNotice: boolean;
  tapPulse: { id: number; mode: 'play' | 'pause' } | null;
  backdrop: ResolvedBackdrop;
  lyrics?: LyricsPayload;
  translationLang: string;
  isLiked: boolean;
  isSaved: boolean;
  likeCount: number;
  windowStartSec: number;
  windowEndSec: number;
  getMediaTimeSec: () => number;
  onPointerDownStage: (e: React.PointerEvent<HTMLDivElement>) => void;
  onPointerUpStage: () => void;
  onClickStage: (e: React.MouseEvent<HTMLDivElement>) => void;
  onUnmuteTap: () => void;
  onToggleLike: (clip: LamhatClip) => void;
  onToggleSave: (clip: LamhatClip) => void;
  onToggleMute: () => void;
  onShare: (clip: LamhatClip) => void;
  onOpenBackdropMenu: () => void;
  onOpenTranslateMenu: () => void;
  onOpenMoreMenu: (clip: LamhatClip) => void;
  onListenFullTrack: (clip: LamhatClip) => void;
  onOpenCreator: (clip: LamhatClip) => void;
  onScrub: (clip: LamhatClip, frac: number) => void;
  bufferState: SmartBufferSnapshot;
  backdropStallEpoch: number;
  onRetryStream: () => void;
  onJumpNextClip: () => void;
  onNativeVideoRef: (el: HTMLVideoElement | null) => void;
  onNativeTimeTick: (curSec: number, durSec: number) => void;
  onNativeAutoplayBlocked: () => void;
  onNativeEndedLoop: () => void;
}

const ClipSlide: React.FC<ClipSlideProps> = React.memo(
  ({
    clip,
    idx,
    isActive,
    isNextSlide,
    isDesktop,
    isPlaying,
    isMuted,
    isHiddenDoc,
    cleanView,
    autoplayMutedNotice,
    tapPulse,
    backdrop,
    lyrics,
    translationLang,
    isLiked,
    isSaved,
    likeCount,
    windowStartSec,
    windowEndSec,
    getMediaTimeSec,
    onPointerDownStage,
    onPointerUpStage,
    onClickStage,
    onUnmuteTap,
    onToggleLike,
    onToggleSave,
    onToggleMute,
    onShare,
    onListenFullTrack,
    onScrub,
    bufferState,
    backdropStallEpoch,
    onRetryStream,
    onJumpNextClip,
    onNativeVideoRef,
    onNativeTimeTick,
    onNativeAutoplayBlocked,
    onNativeEndedLoop,
  }) => {
    const shouldHydrateVideo = isActive || isNextSlide;
    const isNativeClip = clip.clip_source === 'native_clip';
    const coverUri = isNativeClip ? toDisplayImageUri(clip.video_poster_url) : '';

    const strictWindowLyrics = useMemo<LyricsPayload | undefined>(() => {
      if (!lyrics || !Array.isArray(lyrics.lines) || lyrics.lines.length === 0) return lyrics;
      const filtered = filterWordsToClipWindow(
        lyrics.lines.map((ln) => ({
          ...ln,
          start_sec: Number(ln.start) || 0,
          end_sec: Number(ln.end) || (Number(ln.start) || 0) + 3,
        })),
        windowStartSec,
        windowEndSec
      ).map((ln) => ({
        ...ln,
        start: ln.start_sec,
        end: ln.end_sec,
      }));
      return { ...lyrics, lines: filtered as SyncedLyricLine[] };
    }, [lyrics, windowStartSec, windowEndSec]);

    const hasReliableLyrics = useMemo(
      () =>
        !isNativeClip &&
        hasReliableSyncedLyricsForWindow(
          strictWindowLyrics,
          windowStartSec,
          windowEndSec,
          clip.duration_sec
        ),
      [isNativeClip, strictWindowLyrics, windowStartSec, windowEndSec, clip.duration_sec]
    );

    const lyricsContainerRef = useRef<HTMLDivElement | null>(null);
    const scrubberFillRef = useRef<HTMLDivElement | null>(null);
    const draggingScrubRef = useRef(false);
    const [activeLineIdx, setActiveLineIdx] = useState<number>(() =>
      hasReliableLyrics ? findActiveLyricLineIndex(strictWindowLyrics, windowStartSec) : -1
    );

    // 60fps requestAnimationFrame word highlight + ref-driven scrubber fill (zero React re-renders)
    useEffect(() => {
      if (!isActive) {
        if (scrubberFillRef.current) scrubberFillRef.current.style.width = '0%';
        setActiveLineIdx(
          hasReliableLyrics ? findActiveLyricLineIndex(strictWindowLyrics, windowStartSec) : -1
        );
        return;
      }

      if (!hasReliableLyrics) {
        setActiveLineIdx(-1);
      }

      let rafId = 0;
      let lastLine = -2;
      const span = Math.max(1, windowEndSec - windowStartSec);

      const syncFrame = () => {
        const t = getMediaTimeSec();

        if (scrubberFillRef.current && !draggingScrubRef.current) {
          const pct = isNativeClip
            ? Math.max(0, Math.min(100, (t / Math.max(1, clip.duration_sec || 30)) * 100))
            : Math.max(0, Math.min(100, ((t - windowStartSec) / span) * 100));
          scrubberFillRef.current.style.width = `${pct.toFixed(2)}%`;
        }

        if (hasReliableLyrics && strictWindowLyrics?.lines?.length) {
          const nextLine = findActiveLyricLineIndex(strictWindowLyrics, t);
          if (nextLine !== lastLine) {
            lastLine = nextLine;
            setActiveLineIdx(nextLine);
          }

          const root = lyricsContainerRef.current;
          if (root) {
            const spans = root.querySelectorAll<HTMLSpanElement>('[data-word-start]');
            for (let i = 0; i < spans.length; i += 1) {
              const sp = spans[i];
              const ws = Number(sp.dataset.wordStart || 0);
              const we = Number(sp.dataset.wordEnd || ws + 0.35);
              let nextState: 'active' | 'past' | 'future' = 'future';
              if (t >= ws - 0.08 && t <= we + 0.12) nextState = 'active';
              else if (t > we + 0.12) nextState = 'past';
              if (sp.dataset.state !== nextState) {
                sp.dataset.state = nextState;
              }
            }
          }
        }

        if (isPlaying && !isHiddenDoc) {
          rafId = window.requestAnimationFrame(syncFrame);
        }
      };

      rafId = window.requestAnimationFrame(syncFrame);
      return () => window.cancelAnimationFrame(rafId);
    }, [
      isNativeClip,
      isActive,
      isPlaying,
      isHiddenDoc,
      hasReliableLyrics,
      strictWindowLyrics,
      getMediaTimeSec,
      windowStartSec,
      windowEndSec,
      clip.duration_sec,
    ]);

    const activeLine: SyncedLyricLine | null =
      hasReliableLyrics && activeLineIdx >= 0 && strictWindowLyrics?.lines?.[activeLineIdx]
        ? strictWindowLyrics.lines[activeLineIdx]
        : null;

    const hasReadyLyrics = hasReliableLyrics && Boolean(activeLine);

    const primaryText = activeLine?.text || '';
    const primaryScriptClass = detectScriptClass(
      strictWindowLyrics?.script,
      strictWindowLyrics?.language,
      strictWindowLyrics?.is_rtl,
      primaryText
    );
    const isUrduPrimary = primaryScriptClass === 'lawaih-script-urdu';
    const isArabicPrimary =
      primaryScriptClass === 'lawaih-script-arabic' ||
      primaryScriptClass === 'lawaih-script-persian';

    const translationText =
      !isNativeClip && translationLang !== 'off' && activeLine
        ? activeLine.tr || activeLine.translationEn || activeLine.translation || ''
        : '';
    const transScriptClass = detectScriptClass(
      strictWindowLyrics?.translation_script,
      translationLang,
      strictWindowLyrics?.translation_is_rtl,
      translationText
    );
    const isUrduTrans = transScriptClass === 'lawaih-script-urdu';

    const cleanDisplayTitle = stripTimestampsFromTitle(
      formatShortClipTitle(clip.title, clip.reciter_name, 64)
    );
    const partNumber = Math.max(1, Number(clip.part_number) || 1);
    const fullTrackCtaLabel =
      clip.cta_label ||
      resolveFullTrackCtaLabel(
        clip.content_type || clip.category_slug,
        clip.media_mode || clip.media_type || 'audio',
        { surahNumber: clip.surah_number ?? null }
      );

    return (
      <section
        data-clip-slide={idx}
        data-clip-source={isNativeClip ? 'native_clip' : 'virtual_extract'}
        style={{
          position: 'relative',
          height: '100dvh',
          minHeight: '100dvh',
          maxHeight: '100dvh',
          width: '100%',
          boxSizing: 'border-box',
          scrollSnapAlign: 'start',
          scrollSnapStop: 'always',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          overflow: 'hidden',
          backgroundColor: '#0A0B0C',
          userSelect: 'none',
        }}
      >
        {/* Centered 9:16 Cinema Frame on Desktop, Full-Bleed on Mobile */}
        <div
          className="lawaih-clips-stage"
          onPointerDown={onPointerDownStage}
          onPointerUp={onPointerUpStage}
          onPointerCancel={onPointerUpStage}
          onPointerLeave={onPointerUpStage}
          onClick={onClickStage}
          style={{
            position: 'relative',
            ...(isDesktop
              ? {
                  width: 'min(calc((100dvh - 88px) * 9 / 16), 450px)',
                  height: 'min(calc(100dvh - 88px), 800px)',
                  borderRadius: 18,
                  boxShadow: '0 28px 80px rgba(0, 0, 0, 0.78)',
                  border: '1px solid rgba(255, 255, 255, 0.08)',
                }
              : {
                  width: '100vw',
                  height: '100dvh',
                  borderRadius: 0,
                }),
            overflow: 'hidden',
            containerType: 'size',
            backgroundColor: '#0A0B0C',
            cursor: 'pointer',
          }}
        >
          {/* ================= MEDIA / BACKDROP LAYER ================= */}
          {isNativeClip ? (
            shouldHydrateVideo && clip.video_url ? (
              <NativeClipVideo
                videoUrl={clip.video_url}
                posterUrl={coverUri}
                isActive={isActive}
                isPlaying={isPlaying}
                isMuted={isMuted}
                isHiddenDoc={isHiddenDoc}
                onVideoRef={onNativeVideoRef}
                onTimeTick={onNativeTimeTick}
                onAutoplayBlocked={onNativeAutoplayBlocked}
                onEndedLoop={onNativeEndedLoop}
              />
            ) : coverUri ? (
              <img
                src={coverUri}
                alt=""
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  filter: 'brightness(0.75)',
                }}
              />
            ) : null
          ) : (
            <>
              {!backdrop.isMinimal && backdrop.item ? (
                backdrop.posterOnly || !shouldHydrateVideo ? (
                  backdrop.item.posterUrl ? (
                    <img
                      key={backdrop.item.posterUrl}
                      src={backdrop.item.posterUrl}
                      alt=""
                      aria-hidden="true"
                      className="lamhat-poster-kenburns"
                      style={{
                        position: 'absolute',
                        inset: 0,
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        transition: 'opacity 220ms ease',
                        pointerEvents: 'none',
                      }}
                    />
                  ) : null
                ) : (
                  <WindowedBackdropVideo
                    item={backdrop.item}
                    isActive={isActive}
                    isPlaying={isPlaying}
                    isHiddenDoc={isHiddenDoc}
                    stallEpoch={backdropStallEpoch}
                  />
                )
              ) : null}

              {/* Clean Dark Scrim Gradient for Crisp Contrast */}
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  inset: 0,
                  background:
                    'linear-gradient(180deg, rgba(12, 18, 18, 0.35) 0%, rgba(10, 14, 14, 0.44) 55%, rgba(10, 14, 14, 0.85) 100%)',
                  pointerEvents: 'none',
                }}
              />
            </>
          )}

          {/* Smart Progressive Buffering Overlay (>1.0s backup only — zero flash on fast loads) */}
          {isActive && bufferState.visible && bufferState.message ? (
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
                zIndex: Z_LOCAL.CONTENT_RAISED + 3,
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
                    textShadow: '0 2px 12px rgba(0, 0, 0, 0.78)',
                  }}
                >
                  {bufferState.message}
                </span>
              </div>

              {bufferState.showRecoveryActions ? (
                <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onRetryStream();
                    }}
                    style={{
                      minHeight: 40,
                      padding: '6px 16px',
                      borderRadius: 6,
                      border: '1px solid rgba(52, 136, 136, 0.55)',
                      backgroundColor: 'transparent',
                      color: '#FFFFFF',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Retry
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onJumpNextClip();
                    }}
                    style={{
                      minHeight: 40,
                      padding: '6px 14px',
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: 'rgba(255, 255, 255, 0.78)',
                      fontSize: 13,
                      fontWeight: 500,
                      cursor: 'pointer',
                    }}
                  >
                    Next Clip
                  </button>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* ================= MODE B: MICRO-BRANDING + SAFE-ZONE LYRICS ================= */}
          {!isNativeClip ? (
            <>
              {/* Subtle Centered Micro-Lockup at top: 11.2% using official /logo-mark.png */}
              <div
                data-clips-brand-lockup="1"
                style={{
                  position: 'absolute',
                  top: '11.2%',
                  left: 0,
                  right: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  opacity: 0.78,
                  pointerEvents: 'none',
                  zIndex: Z_LOCAL.CONTENT_RAISED,
                }}
              >
                <img
                  src="/logo-mark.png"
                  alt=""
                  aria-hidden="true"
                  width={16}
                  height={16}
                  decoding="async"
                  style={{
                    width: 16,
                    height: 16,
                    objectFit: 'contain',
                    borderRadius: 3,
                    display: 'block',
                    flexShrink: 0,
                  }}
                />
                <span
                  style={{
                    fontSize: 12,
                    letterSpacing: '0.06em',
                    fontWeight: 500,
                    color: '#E5E5E7',
                    textShadow: '0 2px 14px rgba(0, 0, 0, 0.82)',
                  }}
                >
                  Taffarus
                </span>
              </div>

              {/* Universal Safe-Zone Container (1080x1920 reference: top 11.2%, bottom 21.6%, left 5.6%, right 13.4%) */}
              <div
                ref={lyricsContainerRef}
                data-clips-safe-zone="1"
                style={{
                  position: 'absolute',
                  top: '11.2%',
                  bottom: '21.6%',
                  left: '5.6%',
                  right: '13.4%',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  textAlign: 'center',
                  zIndex: Z_LOCAL.CONTENT_RAISED,
                  pointerEvents: 'none',
                  overflow: 'visible',
                }}
              >
                {hasReadyLyrics && activeLine ? (
                  <div
                    key={`line-${activeLineIdx}`}
                    className="lawaih-clip-line-enter"
                    style={{
                      width: '100%',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      overflow: 'visible',
                    }}
                  >
                    <p
                      className={`lawaih-clip-primary ${primaryScriptClass}`}
                      dir={isUrduPrimary || isArabicPrimary ? 'rtl' : 'ltr'}
                      style={{
                        margin: 0,
                        textAlign: 'center',
                        fontSize: 'clamp(15px, 3.9cqi, 20px)',
                        fontWeight: 500,
                        color: '#FFFFFF',
                        textShadow: '0 2px 14px rgba(0, 0, 0, 0.82)',
                        ...(isUrduPrimary
                          ? {
                              fontFamily:
                                "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', 'Mehr Nastaliq Web', 'Noto Naskh Arabic', serif",
                              direction: 'rtl' as const,
                              unicodeBidi: 'isolate' as const,
                              letterSpacing: 0,
                              wordSpacing: '0.16em',
                              lineHeight: 2.5,
                              paddingBlock: '0.25em',
                              overflow: 'visible',
                            }
                          : isArabicPrimary
                          ? {
                              fontFamily: "'Noto Naskh Arabic', 'Amiri', serif",
                              direction: 'rtl' as const,
                              unicodeBidi: 'isolate' as const,
                              letterSpacing: 0,
                              wordSpacing: '0.12em',
                              lineHeight: 2.1,
                              overflow: 'visible',
                            }
                          : {
                              fontFamily: 'var(--font-sans)',
                              letterSpacing: '0.06em',
                              lineHeight: 1.45,
                            }),
                      }}
                    >
                      {activeLine.words && activeLine.words.length > 0 ? (
                        (() => {
                          const renderNowSec = isActive ? getMediaTimeSec() : windowStartSec;
                          return activeLine.words.map((w, wi) => {
                            const ws = Number(w.start) || 0;
                            const we = Number(w.end) || ws + 0.35;
                            let initialState: 'active' | 'past' | 'future' = 'future';
                            if (renderNowSec >= ws - 0.08 && renderNowSec <= we + 0.12) {
                              initialState = 'active';
                            } else if (renderNowSec > we + 0.12) {
                              initialState = 'past';
                            }
                            return (
                              <span
                                key={`${wi}-${w.word}`}
                                className="lawaih-clip-word"
                                data-word-start={w.start}
                                data-word-end={w.end}
                                data-state={initialState}
                              >
                                {w.word}{' '}
                              </span>
                            );
                          });
                        })()
                      ) : (
                        <span className="lawaih-clip-word" data-state="active">
                          {primaryText}
                        </span>
                      )}
                    </p>

                    {translationText ? (
                      <p
                        className={`lawaih-clip-translation ${transScriptClass}`}
                        dir={isUrduTrans || lyrics?.translation_is_rtl ? 'rtl' : 'ltr'}
                        style={{
                          margin: '10px 0 0',
                          fontSize: 'clamp(11.5px, 2.8cqi, 14px)',
                          fontWeight: 400,
                          color: 'rgba(229, 229, 231, 0.84)',
                          textShadow: '0 2px 14px rgba(0, 0, 0, 0.82)',
                          textAlign: 'center',
                          maxWidth: '100%',
                          ...(isUrduTrans
                            ? {
                                fontFamily:
                                  "'Noto Nastaliq Urdu', 'Jameel Noori Nastaleeq', 'Mehr Nastaliq Web', 'Noto Naskh Arabic', serif",
                                letterSpacing: 0,
                                wordSpacing: '0.14em',
                                lineHeight: 2.5,
                                paddingBlock: '0.2em',
                                overflow: 'visible',
                              }
                            : transScriptClass === 'lawaih-script-bengali' ||
                              transScriptClass === 'lawaih-script-devanagari'
                            ? {
                                letterSpacing: 0,
                                lineHeight: 1.65,
                                overflow: 'visible',
                              }
                            : {
                                letterSpacing: '0.07em',
                                lineHeight: 1.5,
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical' as const,
                                overflow: 'hidden',
                              }),
                        }}
                      >
                        {translationText}
                      </p>
                    ) : null}
                  </div>
                ) : hasReliableLyrics ? null : (
                  <MinimalWaveformPulse isPlaying={isPlaying} isActive={isActive} />
                )}
              </div>
            </>
          ) : null}

          {/* ================= TRANSIENT TAP PLAY/PAUSE PULSE & AUTOPLAY PILL ================= */}
          {isActive && tapPulse ? (
            <div
              key={tapPulse.id}
              className="lawaih-clip-tap-pulse"
              aria-hidden="true"
              style={{
                position: 'absolute',
                top: '50%',
                left: '50%',
                transform: 'translate(-50%, -50%)',
                width: 58,
                height: 58,
                borderRadius: '50%',
                backgroundColor: 'rgba(20, 20, 22, 0.72)',
                backdropFilter: 'blur(10px)',
                border: '1px solid rgba(229, 229, 231, 0.2)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: Z_LOCAL.CHROME,
              }}
            >
              <Ionicons
                name={tapPulse.mode === 'pause' ? 'pause' : 'play'}
                size={24}
                color="#FFFFFF"
                style={tapPulse.mode === 'play' ? { marginLeft: 3 } : undefined}
              />
            </div>
          ) : null}

          {isActive && autoplayMutedNotice && isMuted ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onUnmuteTap();
              }}
              style={{
                position: 'absolute',
                top: '20%',
                left: '50%',
                transform: 'translateX(-50%)',
                zIndex: Z_LOCAL.CHROME,
                padding: '7px 14px',
                borderRadius: 9999,
                border: '1px solid rgba(229, 229, 231, 0.2)',
                backgroundColor: 'rgba(20, 20, 22, 0.78)',
                backdropFilter: 'blur(10px)',
                color: '#FFFFFF',
                fontSize: 12.5,
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
              }}
            >
              <Ionicons name="volume-mute-outline" size={15} color="#FFFFFF" />
              <span>Tap for sound</span>
            </button>
          ) : null}

          {/* ================= HUD CHROME (Fades smoothly in Clean View mode) ================= */}
          <div
            style={{
              opacity: cleanView ? 0 : 1,
              transition: 'opacity 160ms ease',
              pointerEvents: cleanView ? 'none' : 'auto',
            }}
          >
            {/* Bottom-Left ONLY: Part N + Clean 1-2 Line Title + Understated Dynamic CTA */}
            <div
              onClick={(e) => e.stopPropagation()}
              data-clips-lower-third="1"
              style={{
                position: 'absolute',
                left: 18,
                right: 78,
                bottom: isDesktop ? 22 : 'calc(22px + env(safe-area-inset-bottom, 0px))',
                zIndex: Z_LOCAL.CHROME,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 4,
              }}
            >
              <span
                style={{
                  fontSize: 11.5,
                  fontWeight: 600,
                  letterSpacing: '0.07em',
                  textTransform: 'uppercase',
                  color: 'rgba(255, 255, 255, 0.72)',
                  textShadow: '0 1px 8px rgba(0, 0, 0, 0.75)',
                }}
              >
                Part {partNumber}
              </span>

              <div
                dir="auto"
                style={{
                  color: '#FFFFFF',
                  fontSize: 17,
                  fontWeight: 700,
                  lineHeight: 1.25,
                  textShadow: '0 2px 12px rgba(0, 0, 0, 0.8)',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  maxWidth: '100%',
                }}
              >
                {cleanDisplayTitle}
              </div>

              <button
                type="button"
                onClick={() => onListenFullTrack(clip)}
                style={{
                  marginTop: 4,
                  minHeight: 34,
                  padding: '2px 0',
                  border: 'none',
                  background: 'transparent',
                  color: '#6AC4C4',
                  fontSize: 13,
                  fontWeight: 600,
                  letterSpacing: '0.01em',
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  textShadow: '0 1px 10px rgba(0, 0, 0, 0.8)',
                }}
              >
                <span>{fullTrackCtaLabel}</span>
                <Ionicons name="arrow-forward" size={13} color="#6AC4C4" />
              </button>
            </div>

            {/* Right Rail ONLY: Ultra-minimal thin-stroke icons (>=44x44px hitboxes, zero circular containers) */}
            <div
              onClick={(e) => e.stopPropagation()}
              data-clips-action-rail="1"
              style={{
                position: 'absolute',
                right: 10,
                bottom: isDesktop ? 22 : 'calc(22px + env(safe-area-inset-bottom, 0px))',
                zIndex: Z_LOCAL.CHROME,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <button
                type="button"
                aria-label="Like clip"
                onClick={() => onToggleLike(clip)}
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 2,
                  background: 'transparent',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  padding: 0,
                  filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.75))',
                }}
              >
                <Ionicons
                  name={isLiked ? 'heart' : 'heart-outline'}
                  size={24}
                  color={isLiked ? '#348888' : '#FFFFFF'}
                />
                {likeCount > 0 ? (
                  <span style={{ ...TABULAR_NUMS_STYLE, fontSize: 11, fontWeight: 600 }}>
                    {formatCompactCount(likeCount)}
                  </span>
                ) : null}
              </button>

              <button
                type="button"
                aria-label={isSaved ? 'Remove saved clip' : 'Save clip'}
                onClick={() => onToggleSave(clip)}
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'transparent',
                  border: 'none',
                  color: isSaved ? '#348888' : '#FFFFFF',
                  cursor: 'pointer',
                  padding: 0,
                  filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.75))',
                }}
              >
                <Ionicons
                  name={isSaved ? 'bookmark' : 'bookmark-outline'}
                  size={23}
                  color={isSaved ? '#348888' : '#FFFFFF'}
                />
              </button>

              <button
                type="button"
                aria-label="Share clip"
                onClick={() => onShare(clip)}
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'transparent',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  padding: 0,
                  filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.75))',
                }}
              >
                <Ionicons name="share-social-outline" size={23} color="#FFFFFF" />
              </button>

              <button
                type="button"
                aria-label={isMuted ? 'Unmute clip' : 'Mute clip'}
                onClick={onToggleMute}
                style={{
                  minWidth: 44,
                  minHeight: 44,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  background: 'transparent',
                  border: 'none',
                  color: '#FFFFFF',
                  cursor: 'pointer',
                  padding: 0,
                  filter: 'drop-shadow(0 2px 6px rgba(0,0,0,0.75))',
                }}
              >
                <Ionicons
                  name={isMuted ? 'volume-mute-outline' : 'volume-medium-outline'}
                  size={23}
                  color="#FFFFFF"
                />
              </button>
            </div>

            {/* Hairline 2px Progress Bar (zero numbers or timestamps) */}
            <div
              className="lawaih-clip-scrubber"
              onClick={(e) => e.stopPropagation()}
              onPointerDown={(e) => {
                e.stopPropagation();
                draggingScrubRef.current = true;
                (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width > 0) {
                  const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  if (scrubberFillRef.current) scrubberFillRef.current.style.width = `${(frac * 100).toFixed(2)}%`;
                  onScrub(clip, frac);
                }
              }}
              onPointerMove={(e) => {
                if (!draggingScrubRef.current) return;
                const rect = e.currentTarget.getBoundingClientRect();
                if (rect.width > 0) {
                  const frac = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                  if (scrubberFillRef.current) scrubberFillRef.current.style.width = `${(frac * 100).toFixed(2)}%`;
                  onScrub(clip, frac);
                }
              }}
              onPointerUp={(e) => {
                draggingScrubRef.current = false;
                try {
                  (e.currentTarget as HTMLDivElement).releasePointerCapture(e.pointerId);
                } catch {
                  // ignore
                }
              }}
              onPointerCancel={() => {
                draggingScrubRef.current = false;
              }}
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: isDesktop ? 0 : 'env(safe-area-inset-bottom, 0px)',
                height: 16,
                zIndex: Z_LOCAL.CHROME,
                display: 'flex',
                alignItems: 'flex-end',
                cursor: 'pointer',
                touchAction: 'none',
              }}
            >
              <div
                className="lawaih-clip-scrubber-track"
                style={{
                  width: '100%',
                  backgroundColor: 'rgba(255, 255, 255, 0.16)',
                }}
              >
                <div
                  ref={scrubberFillRef}
                  style={{
                    height: '100%',
                    width: '0%',
                    backgroundColor: '#348888',
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }
);

export const LamhatPlayer: React.FC<LamhatPlayerProps> = ({
  seedTrackId,
  manageMainAudioInShell = false,
  onNavigate,
  onClose,
  onHandoffToFullTrack,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const {
    catalog,
    playback,
    playTrack,
    togglePlayPause,
    likedTrackIds,
    toggleLike,
    isCollectionItemSaved,
    toggleSaveCollectionItem,
    playlists,
    createPlaylist,
    addTrackToPlaylist,
    addToQueue,
    onboarding,
    openReportModal,
    showToast,
  } = useLawaih();

  const makeSeed = () =>
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const initialPrewarmClipsRef = useRef<LamhatClip[] | null | undefined>(undefined);
  if (initialPrewarmClipsRef.current === undefined) {
    initialPrewarmClipsRef.current = !seedTrackId ? consumePrewarmedLamhatFeed() : null;
  }
  const hasInitialPrewarm = Boolean(
    initialPrewarmClipsRef.current && initialPrewarmClipsRef.current.length > 0
  );
  const consumedPrewarmOnMountRef = useRef<boolean>(false);

  const [activeMood, setActiveMood] = useState<string>('');
  const [refreshSeed, setRefreshSeed] = useState<string>(makeSeed);
  const [clips, setClips] = useState<LamhatClip[]>(() => initialPrewarmClipsRef.current || []);
  const [loading, setLoading] = useState<boolean>(() => !hasInitialPrewarm);
  const [activeIndex, setActiveIndex] = useState<number>(0);
  const [isPaused, setIsPaused] = useState<boolean>(false);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [autoplayMutedNotice, setAutoplayMutedNotice] = useState<boolean>(false);
  const [isBuffering, setIsBuffering] = useState<boolean>(false);
  const [streamFailedClipKey, setStreamFailedClipKey] = useState<string | null>(null);
  const [streamRetryNonce, setStreamRetryNonce] = useState<number>(0);
  const [backdropStallEpoch, setBackdropStallEpoch] = useState<number>(0);
  const [isHiddenDoc, setIsHiddenDoc] = useState<boolean>(
    typeof document !== 'undefined' ? document.hidden : false
  );
  const [cleanView, setCleanView] = useState<boolean>(false);
  const [tapPulse, setTapPulse] = useState<{ id: number; mode: 'play' | 'pause' } | null>(null);
  const [heartPulse, setHeartPulse] = useState<{ id: number; x: number; y: number } | null>(null);
  const [nativeDurSec, setNativeDurSec] = useState<number>(30);
  const [likesByTrackId, setLikesByTrackId] = useState<Record<string, number>>({});
  const [lyricsByKey, setLyricsByKey] = useState<Record<string, LyricsPayload>>({});
  const [backdropManifest, setBackdropManifest] = useState<BackdropManifest | null>(() =>
    getCachedBackdropManifest()
  );
  const [backdropSelection, setBackdropSelection] = useState<BackdropSelection>('auto');
  const [translationLang, setTranslationLang] = useState<string>(loadInitialTranslationLang);

  const [backdropSheetOpen, setBackdropSheetOpen] = useState<boolean>(false);
  const [translateSheetOpen, setTranslateSheetOpen] = useState<boolean>(false);
  const [playlistPickerClip, setPlaylistPickerClip] = useState<LamhatClip | null>(null);
  const [shareSheetClip, setShareSheetClip] = useState<LamhatClip | null>(null);
  const [moreMenuClip, setMoreMenuClip] = useState<LamhatClip | null>(null);
  const [exportJobs, setExportJobs] = useState<ExportJob[]>(() => getExportJobsSnapshot());
  const activeExportJob = exportJobs[exportJobs.length - 1] || null;
  const exportState = useMemo(
    () =>
      activeExportJob &&
      (activeExportJob.status === 'fetching' ||
        activeExportJob.status === 'rendering' ||
        activeExportJob.status === 'saving')
        ? { trackId: activeExportJob.clipId, progress: activeExportJob.progress }
        : null,
    [activeExportJob]
  );

  useEffect(() => {
    setExportJobs(getExportJobsSnapshot());
    return subscribeExportJobs(() => {
      setExportJobs(getExportJobsSnapshot());
    });
  }, []);

  const feedContainerRef = useRef<HTMLDivElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const persistentAudioRef = useRef<HTMLAudioElement | null>(null);
  const nextAudioRef = useRef<HTMLAudioElement | null>(null);
  const nextAudioClipKeyRef = useRef<string | null>(null);
  const audioLoadedClipKeyRef = useRef<string | null>(null);
  const consecutiveSkipsRef = useRef<number>(0);
  const audioUnlockedRef = useRef<boolean>(false);
  const volumeFadeRafRef = useRef<number>(0);
  const jumpToClipRef = useRef<(idx: number) => void>(() => {});
  const nativeVideoRef = useRef<HTMLVideoElement | null>(null);
  const seenClipIdsRef = useRef<Set<string>>(new Set());
  const cursorRef = useRef<number>(0);
  const cursorRkRef = useRef<number | null>(null);
  const prefetchingRef = useRef<boolean>(false);
  const [savedClipIds, setSavedClipIds] = useState<Set<string>>(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return new Set();
    try {
      const raw = window.localStorage.getItem('tafarrus_saved_virtual_clips_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? new Set(parsed.map(String)) : new Set();
    } catch {
      return new Set();
    }
  });
  const categoryFeedCacheRef = useRef<Map<string, { clips: LamhatClip[]; nextCursor: number; nextCursorRk?: number }>>(new Map());
  const activeClipStartWallRef = useRef<number>(Date.now());
  const watchAccumSecRef = useRef<number>(0);
  const lastTimeUpdateWallRef = useRef<number>(Date.now());
  const loopCountRef = useRef<number>(1);
  const replayReportedRef = useRef<Set<string>>(new Set());
  const completeReportedRef = useRef<Set<string>>(new Set());
  const exportAbortRef = useRef<AbortController | null>(null);

  const activeClipRef = useRef<LamhatClip | null>(null);
  const activeIndexRef = useRef<number>(0);
  const clipsRef = useRef<LamhatClip[]>([]);
  const clipsLengthRef = useRef<number>(0);
  const lyricsByKeyRef = useRef<Record<string, LyricsPayload>>({});
  const lyricsPrefetchInFlightRef = useRef<Set<string>>(new Set());
  const lyricsRetryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const suppressClickUntilRef = useRef<number>(0);

  activeIndexRef.current = activeIndex;
  clipsRef.current = clips;
  clipsLengthRef.current = clips.length;
  lyricsByKeyRef.current = lyricsByKey;

  const likedSet = useMemo(() => new Set(likedTrackIds), [likedTrackIds]);
  const activeClip = clips[activeIndex] || null;
  activeClipRef.current = activeClip;

  const activeBufferState = useSmartClipBuffering(
    activeClip ? `${activeClip.clip_id || activeClip.track_id}::${streamRetryNonce}` : null,
    isBuffering,
    isPaused,
    Boolean(activeClip && streamFailedClipKey === (activeClip.clip_id || activeClip.track_id))
  );

  const handleToggleSave = useCallback(
    (clip: LamhatClip) => {
      const cid = clip.clip_id || clip.track_id;
      setSavedClipIds((prev) => {
        const next = new Set(prev);
        if (next.has(cid)) {
          next.delete(cid);
          showToast('Removed from saved clips');
        } else {
          next.add(cid);
          showToast('Saved clip');
        }
        try {
          if (Platform.OS === 'web' && typeof window !== 'undefined') {
            window.localStorage.setItem(
              'tafarrus_saved_virtual_clips_v1',
              JSON.stringify(Array.from(next).slice(-400))
            );
          }
        } catch {
          // ignore storage errors
        }
        return next;
      });
    },
    [showToast]
  );

  const handleToggleMute = useCallback(() => {
    setIsMuted((prev) => !prev);
  }, []);

  // Fetch curated 9:16 R2 backdrop manifest once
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

  // Pause main global audio engine while viewing Clips
  useEffect(() => {
    if (!manageMainAudioInShell && playback.isPlaying) {
      togglePlayPause().catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Pause immediately when tab becomes hidden (`visibilitychange`)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    const onVisibility = () => {
      const hidden = document.hidden;
      setIsHiddenDoc(hidden);
      if (hidden) {
        audioRef.current?.pause();
        nativeVideoRef.current?.pause();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  // Initial feed fetch with instant session cache per category
  useEffect(() => {
    let alive = true;
    const cacheKey = `${activeMood || 'all'}::${seedTrackId || ''}`;
    const cached = !seedTrackId ? categoryFeedCacheRef.current.get(cacheKey) : undefined;

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    if (nativeVideoRef.current) {
      nativeVideoRef.current.pause();
    }
    setIsPaused(false);
    if (feedContainerRef.current) feedContainerRef.current.scrollTop = 0;

    // Synchronous 0ms hydration from AppShell idle prewarm on initial mount
    if (
      !consumedPrewarmOnMountRef.current &&
      !activeMood &&
      !seedTrackId &&
      initialPrewarmClipsRef.current &&
      initialPrewarmClipsRef.current.length > 0
    ) {
      consumedPrewarmOnMountRef.current = true;
      const warmed = initialPrewarmClipsRef.current;
      seenClipIdsRef.current.clear();
      warmed.forEach((c) => seenClipIdsRef.current.add(c.clip_id || c.track_id));
      cursorRef.current = 1;
      prefetchingRef.current = false;
      categoryFeedCacheRef.current.set(cacheKey, { clips: warmed, nextCursor: 1 });
      setClips(warmed);
      setActiveIndex(0);
      activeIndexRef.current = 0;
      setLoading(false);
      return () => {
        alive = false;
      };
    }

    if (cached && cached.clips.length > 0) {
      seenClipIdsRef.current.clear();
      cached.clips.forEach((c) => seenClipIdsRef.current.add(c.clip_id || c.track_id));
      cursorRef.current = cached.nextCursor;
      prefetchingRef.current = false;
      setClips(cached.clips);
      setActiveIndex(0);
      activeIndexRef.current = 0;
      setLoading(false);
      return () => {
        alive = false;
      };
    }

    setLoading(true);
    setClips([]);
    setActiveIndex(0);
    activeIndexRef.current = 0;
    cursorRef.current = 0;
    cursorRkRef.current = null;
    prefetchingRef.current = false;
    seenClipIdsRef.current.clear();

    fetchClipsFeedPage({
      category: activeMood || undefined,
      cursor: 0,
      cursorRk: null,
      recentSources: [],
      seedTrackId: activeMood ? undefined : seedTrackId,
      seed: refreshSeed,
      preferredScholars: onboarding.scholarIds,
      preferredLanguages: onboarding.languages,
      limit: 12,
      fallbackTracks: catalog?.tracks || [],
    })
      .then((page) => {
        if (!alive) return;
        cursorRef.current = page.nextCursor;
        if (typeof page.nextCursorRk === 'number') cursorRkRef.current = page.nextCursorRk;
        page.clips.forEach((c) => seenClipIdsRef.current.add(c.clip_id || c.track_id));
        if (!seedTrackId && page.clips.length > 0) {
          categoryFeedCacheRef.current.set(cacheKey, {
            clips: page.clips,
            nextCursor: page.nextCursor,
            nextCursorRk: page.nextCursorRk,
          });
        }
        setClips(page.clips);
        setActiveIndex(0);
        activeIndexRef.current = 0;
        if (feedContainerRef.current) feedContainerRef.current.scrollTop = 0;
      })
      .finally(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [activeMood, seedTrackId, refreshSeed, catalog?.tracks, onboarding.scholarIds, onboarding.languages]);

  // Indexed random_key cursor pagination + cross-page 5-swipe anti-clumping
  useEffect(() => {
    if (clips.length === 0 || activeIndex < clips.length - 4 || prefetchingRef.current) return;
    let alive = true;
    prefetchingRef.current = true;
    const recentSources = clips
      .slice(-5)
      .map((c) => String(c.source_id || c.source_track_id || c.track_id || ''))
      .filter(Boolean);
    fetchClipsFeedPage({
      category: activeMood || undefined,
      cursor: cursorRef.current,
      cursorRk: cursorRkRef.current,
      recentSources,
      exclude: Array.from(seenClipIdsRef.current),
      seed: refreshSeed,
      preferredScholars: onboarding.scholarIds,
      preferredLanguages: onboarding.languages,
      limit: 12,
      fallbackTracks: catalog?.tracks || [],
    })
      .then((page) => {
        if (!alive || page.clips.length === 0) return;
        cursorRef.current = page.nextCursor;
        if (typeof page.nextCursorRk === 'number') cursorRkRef.current = page.nextCursorRk;
        setClips((prev) => {
          const existing = new Set(prev.map((c) => c.clip_id || c.track_id));
          const fresh = page.clips.filter((c) => {
            const cid = c.clip_id || c.track_id;
            if (existing.has(cid)) return false;
            existing.add(cid);
            seenClipIdsRef.current.add(cid);
            return true;
          });
          return fresh.length > 0 ? [...prev, ...fresh] : prev;
        });
      })
      .finally(() => {
        prefetchingRef.current = false;
      });
    return () => {
      alive = false;
    };
  }, [
    activeIndex,
    clips.length,
    activeMood,
    refreshSeed,
    catalog?.tracks,
    onboarding.scholarIds,
    onboarding.languages,
  ]);

  // Silent URL sync (`/clips/:clipId`) + telemetry seen + public like count
  useEffect(() => {
    if (!activeClip) return;
    const cid = activeClip.clip_id || activeClip.track_id;
    markSessionClipSeen(cid);

    if (Platform.OS === 'web' && typeof window !== 'undefined' && activeClip.track_id) {
      const targetPath = `/clips/${encodeURIComponent(activeClip.track_id)}`;
      if (window.location.pathname !== targetPath) {
        window.history.replaceState(null, '', targetPath);
      }
    }

    if (likesByTrackId[activeClip.track_id] === undefined) {
      if (typeof activeClip.like_count === 'number') {
        setLikesByTrackId((p) => ({ ...p, [activeClip.track_id]: activeClip.like_count! }));
      } else {
        fetchPublicLikeCount(activeClip.track_id)
          .then((cnt) => setLikesByTrackId((p) => ({ ...p, [activeClip.track_id]: cnt })))
          .catch(() => {});
      }
    }
  }, [activeClip, likesByTrackId]);

  const requestedTransLang = translationLang === 'off' ? null : translationLang;
  const effectiveLyricsLang = requestedTransLang || 'original';

  // Two-stage fast-first synced lyrics loader for active `virtual_extract` clip:
  // Stage 1 loads `?lang=original` (~60-120ms from R2) so word-by-word lyrics appear almost instantly.
  // Stage 2 (only when translation is enabled) upgrades in the background without ever blocking or clearing Stage 1.
  const activeTrackId = activeClip?.track_id || null;
  const activeClipSource = activeClip?.clip_source || null;

  useEffect(() => {
    const clip = activeClipRef.current;
    if (!clip || !activeTrackId || activeClipSource === 'native_clip') return;

    let alive = true;
    const origKey = `${activeTrackId}::original`;
    const transKey = requestedTransLang ? `${activeTrackId}::${requestedTransLang}` : null;

    const existingOrig = lyricsByKeyRef.current[origKey];
    const hasReadyOrig = Boolean(
      existingOrig &&
        existingOrig.status !== 'processing' &&
        existingOrig.status !== 'generating' &&
        existingOrig.lines &&
        existingOrig.lines.length > 0
    );

    const existingTrans = transKey ? lyricsByKeyRef.current[transKey] : undefined;
    const hasReadyTrans = Boolean(
      existingTrans &&
        existingTrans.status !== 'processing' &&
        existingTrans.status !== 'generating' &&
        existingTrans.lines &&
        existingTrans.lines.length > 0
    );

    // Hydrate verified inline lyrics_slice immediately on frame 0 if present
    const normalizedInline = normalizeInlineLyricsSlice(
      clip.lyrics_slice,
      activeTrackId,
      effectiveLyricsLang
    );
    const hasInlineLines = Boolean(
      normalizedInline &&
        hasReliableSyncedLyricsForWindow(
          normalizedInline,
          clip.clip_start_sec,
          clip.clip_end_sec,
          clip.duration_sec
        )
    );

    let origSatisfied = hasReadyOrig;
    let transSatisfied = !requestedTransLang || hasReadyTrans;

    if (hasInlineLines && normalizedInline) {
      if (!origSatisfied) {
        lyricsByKeyRef.current = { ...lyricsByKeyRef.current, [origKey]: normalizedInline };
        setLyricsByKey((prev) => ({ ...prev, [origKey]: normalizedInline }));
        origSatisfied = true;
      }
      if (transKey && !transSatisfied) {
        const inlineHasRequestedTranslation =
          normalizedInline.language === requestedTransLang ||
          (requestedTransLang === 'en' &&
            normalizedInline.lines.some((ln) => Boolean(ln.tr || ln.translationEn || ln.translation)));
        if (inlineHasRequestedTranslation) {
          lyricsByKeyRef.current = { ...lyricsByKeyRef.current, [transKey]: normalizedInline };
          setLyricsByKey((prev) => ({ ...prev, [transKey]: normalizedInline }));
          transSatisfied = true;
        }
      }
    }

    if (origSatisfied && transSatisfied) {
      return;
    }

    const activeTrack = lamhatClipToTrack(clip);
    const startMs = Math.round((clip.clip_start_sec || 0) * 1000);
    const MAX_PROCESSING_RETRIES = 8;

    const clearPendingRetry = () => {
      if (lyricsRetryTimerRef.current) {
        clearTimeout(lyricsRetryTimerRef.current);
        lyricsRetryTimerRef.current = null;
      }
    };

    const loadTranslationInBackground = () => {
      if (!alive || !requestedTransLang || !transKey || transSatisfied) return;
      fetchSyncedLyrics(activeTrack, clip.duration_sec, requestedTransLang, startMs)
        .then((payload) => {
          if (!alive || !payload) return;
          if (payload.status === 'processing' || payload.status === 'generating') return;
          if (!payload.lines || payload.lines.length === 0) return;
          lyricsByKeyRef.current = { ...lyricsByKeyRef.current, [transKey]: payload };
          setLyricsByKey((prev) => ({ ...prev, [transKey]: payload }));
        })
        .catch(() => {});
    };

    const loadOriginalFast = (attempt: number) => {
      if (!alive) return;
      fetchSyncedLyrics(activeTrack, clip.duration_sec, 'original', startMs)
        .then((payload) => {
          if (!alive || !payload) return;
          if (payload.status === 'processing' || payload.status === 'generating') {
            if (attempt < MAX_PROCESSING_RETRIES) {
              const rawRetry = Number(payload.retry_after_sec) || 5;
              const delayMs = Math.min(10, Math.max(3, rawRetry)) * 1000;
              clearPendingRetry();
              lyricsRetryTimerRef.current = setTimeout(() => {
                lyricsRetryTimerRef.current = null;
                loadOriginalFast(attempt + 1);
              }, delayMs);
            }
            return;
          }
          // Never cache empty/unavailable payloads as terminal
          if (!payload.lines || payload.lines.length === 0) {
            return;
          }
          lyricsByKeyRef.current = { ...lyricsByKeyRef.current, [origKey]: payload };
          setLyricsByKey((prev) => ({ ...prev, [origKey]: payload }));
          // Once fast original is ready, kick off background translation upgrade if needed
          loadTranslationInBackground();
        })
        .catch(() => {});
    };

    if (!origSatisfied) {
      loadOriginalFast(0);
    } else if (!transSatisfied) {
      loadTranslationInBackground();
    }

    return () => {
      alive = false;
      clearPendingRetry();
    };
  }, [activeTrackId, activeClipSource, effectiveLyricsLang, requestedTransLang]);

  // Prebuffer audio + fast-first prefetch (`original` for N+1, N+2; optional translation for N+1)
  useEffect(() => {
    const currentClips = clipsRef.current;
    if (currentClips.length === 0) return;

    let alive = true;
    const upcoming = [currentClips[activeIndex + 1], currentClips[activeIndex + 2]].filter(
      Boolean
    ) as LamhatClip[];
    const upcomingAudio = upcoming.filter((c) => c.clip_source !== 'native_clip');
    if (upcomingAudio.length > 0) {
      audioPhysics.speculativePrefetchUpcoming(upcomingAudio.map(lamhatClipToTrack), 0);
    }

    upcoming.forEach((nextClip, offsetIdx) => {
      if (nextClip.clip_source === 'native_clip') return;
      const startMs = Math.round((nextClip.clip_start_sec || 0) * 1000);
      const nextTrack = lamhatClipToTrack(nextClip);
      const origKey = `${nextClip.track_id}::original`;
      const existingOrig = lyricsByKeyRef.current[origKey];
      const hasReadyOrig = Boolean(
        existingOrig &&
          existingOrig.status !== 'processing' &&
          existingOrig.status !== 'generating' &&
          existingOrig.lines &&
          existingOrig.lines.length > 0
      );

      if (!hasReadyOrig) {
        const normalizedNextInline = normalizeInlineLyricsSlice(
          nextClip.lyrics_slice,
          nextClip.track_id,
          'original'
        );
        if (
          normalizedNextInline &&
          hasReliableSyncedLyricsForWindow(
            normalizedNextInline,
            nextClip.clip_start_sec,
            nextClip.clip_end_sec,
            nextClip.duration_sec
          )
        ) {
          lyricsByKeyRef.current = { ...lyricsByKeyRef.current, [origKey]: normalizedNextInline };
          setLyricsByKey((prev) =>
            prev[origKey] ? prev : { ...prev, [origKey]: normalizedNextInline }
          );
        } else if (!lyricsPrefetchInFlightRef.current.has(origKey)) {
          lyricsPrefetchInFlightRef.current.add(origKey);
          fetchSyncedLyrics(nextTrack, nextClip.duration_sec, 'original', startMs)
            .then((payload) => {
              if (!alive || !payload) return;
              if (payload.status === 'processing' || payload.status === 'generating') return;
              if (payload.lines && payload.lines.length > 0) {
                lyricsByKeyRef.current = { ...lyricsByKeyRef.current, [origKey]: payload };
                setLyricsByKey((prev) => (prev[origKey] ? prev : { ...prev, [origKey]: payload }));
              }
            })
            .catch(() => {})
            .finally(() => {
              lyricsPrefetchInFlightRef.current.delete(origKey);
            });
        }
      }

      // Background-prefetch translation for immediate next slide (N+1) without delaying `original`
      if (offsetIdx === 0 && requestedTransLang) {
        const transKey = `${nextClip.track_id}::${requestedTransLang}`;
        const existingTrans = lyricsByKeyRef.current[transKey];
        const hasReadyTrans = Boolean(
          existingTrans &&
            existingTrans.status !== 'processing' &&
            existingTrans.status !== 'generating' &&
            existingTrans.lines &&
            existingTrans.lines.length > 0
        );
        if (!hasReadyTrans && !lyricsPrefetchInFlightRef.current.has(transKey)) {
          lyricsPrefetchInFlightRef.current.add(transKey);
          fetchSyncedLyrics(nextTrack, nextClip.duration_sec, requestedTransLang, startMs)
            .then((payload) => {
              if (!alive || !payload) return;
              if (payload.status === 'processing' || payload.status === 'generating') return;
              if (payload.lines && payload.lines.length > 0) {
                lyricsByKeyRef.current = { ...lyricsByKeyRef.current, [transKey]: payload };
                setLyricsByKey((prev) => (prev[transKey] ? prev : { ...prev, [transKey]: payload }));
              }
            })
            .catch(() => {})
            .finally(() => {
              lyricsPrefetchInFlightRef.current.delete(transKey);
            });
        }
      }
    });

    return () => {
      alive = false;
    };
  }, [activeIndex, clips.length, requestedTransLang]);

  // Compute deterministic resolved backdrops (~50% video / ~50% image) and silently preload N+1 & N+2
  const resolvedBackdrops = useMemo(() => {
    const out: ResolvedBackdrop[] = [];
    let prevUrl: string | null = null;
    for (let i = 0; i < clips.length; i += 1) {
      const c = clips[i];
      if (c.clip_source === 'native_clip') {
        out.push({ scene: 'minimal', item: null, backdropType: 'image', posterOnly: true, isMinimal: true });
        continue;
      }
      const res = resolveClipBackdrop({
        clipId: c.clip_id || c.track_id,
        categorySlug: c.category_slug,
        selection: backdropSelection,
        manifest: backdropManifest,
        prevLoopUrl: prevUrl,
        backdropType: c.backdrop_type ?? null,
        backdropId: c.backdrop_id ?? null,
      });
      const nextKey = res.item?.url || res.item?.posterUrl;
      if (nextKey) prevUrl = nextKey;
      out.push(res);
    }
    return out;
  }, [clips, backdropSelection, backdropManifest]);

  useEffect(() => {
    const tier = selectInitialBackdropTier();
    prefetchClipBackdropAsset(resolvedBackdrops[activeIndex + 1], tier);
    prefetchClipBackdropAsset(resolvedBackdrops[activeIndex + 2], tier);
  }, [activeIndex, resolvedBackdrops]);

  // Line-boundary snapped [startSec, endSec] for the active `virtual_extract` clip
  const activeClipWindow = useMemo(() => {
    if (!activeClip) return { startSec: 0, endSec: 25 };
    if (activeClip.clip_source === 'native_clip') {
      return {
        startSec: 0,
        endSec: Math.max(1, Math.min(45, nativeDurSec || activeClip.duration_sec || 30)),
      };
    }
    const payload = resolveLyricsForTrack(
      lyricsByKey,
      activeClip.track_id,
      requestedTransLang,
      activeClip.clip_start_sec,
      activeClip.clip_end_sec,
      activeClip.duration_sec
    );
    const safeLines = hasReliableSyncedLyricsForWindow(
      payload,
      activeClip.clip_start_sec,
      activeClip.clip_end_sec,
      activeClip.duration_sec
    )
      ? payload?.lines
      : undefined;
    return snapClipWindowToLyricLines(
      activeClip.clip_start_sec,
      activeClip.clip_end_sec,
      safeLines
    );
  }, [activeClip, requestedTransLang, lyricsByKey, nativeDurSec]);

  const activeWindowRef = useRef(activeClipWindow);
  activeWindowRef.current = activeClipWindow;

  const flushPreviousClipSignal = useCallback((prevClip: LamhatClip | null) => {
    if (!prevClip) return;
    const clipKey = prevClip.clip_id || prevClip.track_id;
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
            prev.filter((c, idx) => idx <= activeIndexRef.current || c.reciter_id !== prevClip.reciter_id)
          );
        }
      });
    } else if (watchedSec / clipDur >= 0.8 && !completeReportedRef.current.has(clipKey)) {
      completeReportedRef.current.add(clipKey);
      sendLamhatEvent({
        trackId: prevClip.track_id,
        eventType: 'clip_complete',
        watchSec: watchedSec,
        clipDurationSec: clipDur,
        categorySlug: prevClip.category_slug,
      }).catch(() => {});
    }
  }, []);

  const getOrCreatePersistentAudio = useCallback((): HTMLAudioElement | null => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
    if (!persistentAudioRef.current) {
      const el = document.createElement('audio');
      el.setAttribute('playsinline', '');
      el.setAttribute('webkit-playsinline', '');
      (el as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      el.preload = 'auto';
      persistentAudioRef.current = el;
    }
    return persistentAudioRef.current;
  }, []);

  const animateAudioVolume = useCallback(
    (el: HTMLAudioElement, fromVol: number, toVol: number, durationMs: number) => {
      if (volumeFadeRafRef.current) {
        window.cancelAnimationFrame(volumeFadeRafRef.current);
        volumeFadeRafRef.current = 0;
      }
      if (durationMs <= 0) {
        try {
          el.volume = toVol;
        } catch {
          // ignore on iOS read-only volume
        }
        return;
      }
      const startTs = performance.now();
      const step = (now: number) => {
        const ratio = Math.min(1, Math.max(0, (now - startTs) / durationMs));
        try {
          el.volume = fromVol + (toVol - fromVol) * ratio;
        } catch {
          // ignore on iOS read-only volume
        }
        if (ratio < 1) {
          volumeFadeRafRef.current = window.requestAnimationFrame(step);
        } else {
          volumeFadeRafRef.current = 0;
        }
      };
      volumeFadeRafRef.current = window.requestAnimationFrame(step);
    },
    []
  );

  // Pre-seek slot 2 (<audio>) for slide N+1 while slide N plays (0ms swipe-to-audio)
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const nextClip = clips[activeIndex + 1];
    if (!nextClip || nextClip.clip_source === 'native_clip') return;

    const nextKey = nextClip.clip_id || nextClip.track_id;
    if (nextAudioClipKeyRef.current === nextKey && nextAudioRef.current) return;

    if (!nextAudioRef.current) {
      const preEl = document.createElement('audio');
      preEl.setAttribute('playsinline', '');
      preEl.setAttribute('webkit-playsinline', '');
      (preEl as HTMLAudioElement & { playsInline?: boolean }).playsInline = true;
      preEl.preload = 'auto';
      nextAudioRef.current = preEl;
    }

    const preEl = nextAudioRef.current;
    const preSrc = resolveClipStreamUrl(nextClip, 0);
    if (!preSrc) return;

    const targetStart = Math.max(0, Number(nextClip.clip_start_sec) || 0);
    nextAudioClipKeyRef.current = nextKey;

    const onPreMeta = () => {
      if (nextAudioClipKeyRef.current !== nextKey) return;
      if (targetStart > 0.25 && Math.abs(preEl.currentTime - targetStart) > 0.75) {
        try {
          preEl.currentTime = targetStart;
        } catch {
          // ignore pre-seek error
        }
      }
    };

    preEl.pause();
    preEl.muted = true;
    preEl.addEventListener('loadedmetadata', onPreMeta, { once: true });
    preEl.src = preSrc;
    preEl.load();

    return () => {
      preEl.removeEventListener('loadedmetadata', onPreMeta);
    };
  }, [activeIndex, clips]);

  // Core 2-slot audio engine: swaps pre-seeked N+1 audio into active slot, never auto-skips on waiting/stalled,
  // retries 3-step URL ladder (0 -> 1 -> 2), and trips a Retry Stream circuit breaker after 2 hard failures.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !activeClip) return;

    if (volumeFadeRafRef.current) {
      window.cancelAnimationFrame(volumeFadeRafRef.current);
      volumeFadeRafRef.current = 0;
    }

    setStreamFailedClipKey(null);
    setIsBuffering(false);

    if (activeClip.clip_source === 'native_clip') {
      if (persistentAudioRef.current) {
        persistentAudioRef.current.pause();
      }
      audioRef.current = null;
      activeClipStartWallRef.current = Date.now();
      lastTimeUpdateWallRef.current = Date.now();
      watchAccumSecRef.current = 0;
      loopCountRef.current = 1;
      return;
    }

    const clipKey = activeClip.clip_id || activeClip.track_id;

    // Instant 0ms slot swap if nextAudioRef already preloaded & pre-seeked this clip
    let usedPreseekedSlot = false;
    let el: HTMLAudioElement | null = null;
    if (nextAudioRef.current && nextAudioClipKeyRef.current === clipKey) {
      const oldActive = persistentAudioRef.current;
      if (oldActive) oldActive.pause();
      el = nextAudioRef.current;
      persistentAudioRef.current = el;
      nextAudioRef.current = oldActive;
      nextAudioClipKeyRef.current = null;
      usedPreseekedSlot = true;
    } else {
      el = getOrCreatePersistentAudio();
    }
    if (!el) return;

    activeClipStartWallRef.current = Date.now();
    lastTimeUpdateWallRef.current = Date.now();
    watchAccumSecRef.current = 0;
    loopCountRef.current = 1;

    let retryAttempt = 0;
    let disposed = false;
    let initialLoadTimer: ReturnType<typeof setTimeout> | null = null;

    const clearInitialLoadTimer = () => {
      if (initialLoadTimer) {
        clearTimeout(initialLoadTimer);
        initialLoadTimer = null;
      }
    };

    const startInitialLoadTimer = () => {
      clearInitialLoadTimer();
      if (isPaused || isHiddenDoc) return;
      initialLoadTimer = setTimeout(() => {
        if (!disposed && !isPaused && !isHiddenDoc && el && el.readyState === 0) {
          handleStreamFailure();
        }
      }, 12000);
    };

    const handleStreamFailure = () => {
      if (disposed || !el) return;
      clearInitialLoadTimer();
      if (retryAttempt < 2) {
        retryAttempt += 1;
        const retrySrc = resolveClipStreamUrl(activeClip, retryAttempt);
        if (retrySrc) {
          hasStartedPlayback = false;
          setIsBuffering(true);
          el.src = retrySrc;
          el.load();
          startInitialLoadTimer();
          return;
        }
      }
      setIsBuffering(false);
      consecutiveSkipsRef.current += 1;
      if (
        consecutiveSkipsRef.current < 2 &&
        activeIndexRef.current + 1 < clipsLengthRef.current
      ) {
        showToast('Skipping unavailable stream');
        jumpToClipRef.current(activeIndexRef.current + 1);
      } else {
        setStreamFailedClipKey(clipKey);
      }
    };

    el.muted = isMuted;
    el.playbackRate = 1.0;
    if (!usedPreseekedSlot) {
      const src = resolveClipStreamUrl(activeClip, 0);
      el.pause();
      if (src) {
        el.src = src;
      }
    }
    audioRef.current = el;
    audioLoadedClipKeyRef.current = clipKey;

    const triggerFadeIn = () => {
      if (isMuted) {
        try {
          el.volume = 0;
        } catch {
          // ignore
        }
        return;
      }
      animateAudioVolume(el, 0.05, 1.0, 250);
    };

    let hasStartedPlayback = false;

    const startPlaybackWithFallback = () => {
      if (disposed || isPaused || isHiddenDoc) return;
      if (hasStartedPlayback && !el.paused) return;
      hasStartedPlayback = true;
      triggerFadeIn();
      el.play().catch((err: any) => {
        hasStartedPlayback = false;
        if (err?.name === 'NotAllowedError') {
          el.muted = true;
          setIsMuted(true);
          setAutoplayMutedNotice(true);
          hasStartedPlayback = true;
          el.play().catch(() => {
            hasStartedPlayback = false;
          });
        }
      });
    };

    const ensureSeekedToStart = (): boolean => {
      const win = activeWindowRef.current;
      if (win.startSec <= 0.25) return true;
      if (Math.abs(el.currentTime - win.startSec) > 0.75) {
        try {
          el.currentTime = win.startSec;
          return false;
        } catch {
          return false;
        }
      }
      return true;
    };

    const onLoadedMetadata = () => {
      if (disposed) return;
      clearInitialLoadTimer();
      const alreadyAtStart = ensureSeekedToStart();
      if (alreadyAtStart && el.readyState >= 3) {
        startPlaybackWithFallback();
      }
    };

    const onCanPlayOrSeeked = () => {
      if (disposed) return;
      clearInitialLoadTimer();
      setIsBuffering(false);
      if (!hasStartedPlayback) {
        // Re-verify seek position before starting audio so we never play a 0:00 blip
        if (!ensureSeekedToStart()) return;
        startPlaybackWithFallback();
      }
    };

    const onPlaying = () => {
      clearInitialLoadTimer();
      consecutiveSkipsRef.current = 0;
      setIsBuffering(false);
      setStreamFailedClipKey(null);
    };

    // Never auto-skip on waiting/stalled: show subtle Ceramic Teal top bar + step down backdrop tier
    const onWaitingOrStalled = () => {
      if (disposed || isPaused || isHiddenDoc) return;
      setIsBuffering(true);
      adaptiveStreamService.recordStall();
      setBackdropStallEpoch((n) => n + 1);
    };

    const onError = () => handleStreamFailure();

    const onTimeUpdate = () => {
      clearInitialLoadTimer();
      const t = el.currentTime;
      const win = activeWindowRef.current;
      const span = Math.max(15, win.endSec - win.startSec);

      const now = Date.now();
      const dt = Math.min(1.5, Math.max(0, (now - lastTimeUpdateWallRef.current) / 1000));
      lastTimeUpdateWallRef.current = now;
      if (!el.paused) watchAccumSecRef.current += dt;

      // 400ms smooth volume fade-out near end of loop window
      const remaining = win.endSec - t;
      if (!isMuted && remaining <= 0.42 && remaining > 0.05) {
        if (volumeFadeRafRef.current) {
          window.cancelAnimationFrame(volumeFadeRafRef.current);
          volumeFadeRafRef.current = 0;
        }
        try {
          el.volume = Math.max(0.02, Math.min(1.0, remaining / 0.42));
        } catch {
          // ignore on iOS read-only volume
        }
      }

      if (t - win.startSec >= span * 0.8 && !completeReportedRef.current.has(clipKey)) {
        completeReportedRef.current.add(clipKey);
        sendLamhatEvent({
          trackId: activeClip.track_id,
          eventType: 'clip_complete',
          watchSec: watchAccumSecRef.current,
          clipDurationSec: span,
          categorySlug: activeClip.category_slug,
        }).catch(() => {});
      }

      const totalLoopsCompleted = watchAccumSecRef.current / span;
      if (totalLoopsCompleted >= 1.5 && !replayReportedRef.current.has(clipKey)) {
        replayReportedRef.current.add(clipKey);
        pinTrackToQuickPicks(activeClip.track_id);
        addToQueue(lamhatClipToTrack(activeClip));
        showToast('Replayed · Added full track to Up Next');
        sendLamhatEvent({
          trackId: activeClip.track_id,
          eventType: 'clip_replay',
          watchSec: watchAccumSecRef.current,
          clipDurationSec: span,
          replayCount: Number(totalLoopsCompleted.toFixed(2)),
          categorySlug: activeClip.category_slug,
        }).catch(() => {});
      }

      // Seamless 300ms fade-out at clip boundary -> direct seek to start_sec -> 300ms fade-in
      if (t >= win.endSec - 0.32 && t < win.endSec - 0.06 && !el.muted) {
        const remainRatio = Math.max(0, (win.endSec - t) / 0.3);
        try {
          el.volume = Math.max(0.05, Math.min(1, remainRatio));
        } catch {
          // ignore
        }
      }

      if (t >= win.endSec - 0.06) {
        loopCountRef.current += 1;
        try {
          el.currentTime = win.startSec;
        } catch {
          // ignore
        }
        triggerFadeIn();
      }
    };

    el.addEventListener('loadedmetadata', onLoadedMetadata);
    el.addEventListener('seeked', onCanPlayOrSeeked);
    el.addEventListener('canplay', onCanPlayOrSeeked);
    el.addEventListener('canplaythrough', onCanPlayOrSeeked);
    el.addEventListener('playing', onPlaying);
    el.addEventListener('waiting', onWaitingOrStalled);
    el.addEventListener('stalled', onWaitingOrStalled);
    el.addEventListener('error', onError);
    el.addEventListener('timeupdate', onTimeUpdate);

    if (usedPreseekedSlot && el.readyState >= 2) {
      if (ensureSeekedToStart()) {
        startPlaybackWithFallback();
      }
    } else if (usedPreseekedSlot) {
      setIsBuffering(true);
      startInitialLoadTimer();
    } else {
      setIsBuffering(true);
      startInitialLoadTimer();
      el.load();
    }

    return () => {
      disposed = true;
      clearInitialLoadTimer();
      el.removeEventListener('loadedmetadata', onLoadedMetadata);
      el.removeEventListener('seeked', onCanPlayOrSeeked);
      el.removeEventListener('canplay', onCanPlayOrSeeked);
      el.removeEventListener('canplaythrough', onCanPlayOrSeeked);
      el.removeEventListener('playing', onPlaying);
      el.removeEventListener('waiting', onWaitingOrStalled);
      el.removeEventListener('stalled', onWaitingOrStalled);
      el.removeEventListener('error', onError);
      el.removeEventListener('timeupdate', onTimeUpdate);
      el.pause();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeClip?.clip_id || activeClip?.track_id, streamRetryNonce]);

  const handleRetryStream = useCallback(() => {
    consecutiveSkipsRef.current = 0;
    setStreamFailedClipKey(null);
    setStreamRetryNonce((n) => n + 1);
  }, []);

  // Sync play/pause & mute on active persistent audio element
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = isMuted;
    if (!isMuted) {
      try {
        el.volume = 1;
      } catch {
        // ignore
      }
    }
    if (isPaused || isHiddenDoc) {
      el.pause();
    } else if (el.readyState >= 2) {
      const win = activeWindowRef.current;
      if (win.startSec > 0.25 && el.currentTime < win.startSec - 0.75) {
        try {
          el.currentTime = win.startSec;
        } catch {
          // ignore
        }
      }
      el.play().catch(() => {});
    }
  }, [isPaused, isMuted, isHiddenDoc]);

  // Cleanup everything on unmount
  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      if (lyricsRetryTimerRef.current) clearTimeout(lyricsRetryTimerRef.current);
      if (volumeFadeRafRef.current) window.cancelAnimationFrame(volumeFadeRafRef.current);
      exportAbortRef.current?.abort();
      if (persistentAudioRef.current) {
        persistentAudioRef.current.pause();
        persistentAudioRef.current.removeAttribute('src');
        persistentAudioRef.current.load();
        persistentAudioRef.current = null;
      }
      if (nextAudioRef.current) {
        nextAudioRef.current.pause();
        nextAudioRef.current.removeAttribute('src');
        nextAudioRef.current.load();
        nextAudioRef.current = null;
        nextAudioClipKeyRef.current = null;
      }
      audioRef.current = null;
      if (nativeVideoRef.current) {
        nativeVideoRef.current.pause();
        nativeVideoRef.current.removeAttribute('src');
        nativeVideoRef.current.load();
        nativeVideoRef.current = null;
      }
    };
  }, []);

  const commitActiveIndex = useCallback(
    (nextIdx: number) => {
      const currentClips = clipsRef.current;
      if (nextIdx < 0 || nextIdx >= currentClips.length) return;
      if (nextIdx !== activeIndexRef.current) {
        flushPreviousClipSignal(currentClips[activeIndexRef.current] || null);
        activeIndexRef.current = nextIdx;
        setActiveIndex(nextIdx);
        setIsPaused(false);
      }
    },
    [flushPreviousClipSignal]
  );

  // Commit activeIndex only after scroll-snap settles (IntersectionObserver + scrollend / 120ms debounce fallback).
  // Deliberately omits `activeIndex` from deps so observers are not torn down and rebuilt on every swipe.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const container = feedContainerRef.current;
    if (!container || clips.length === 0) return;

    const settleFromScrollTop = () => {
      const h = container.clientHeight || window.innerHeight;
      if (h <= 0) return;
      const nextIdx = Math.max(
        0,
        Math.min(clipsLengthRef.current - 1, Math.round(container.scrollTop / h))
      );
      commitActiveIndex(nextIdx);
    };

    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const onScrollDebounced = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(settleFromScrollTop, 120);
    };
    const onScrollEnd = () => {
      if (debounceTimer) {
        clearTimeout(debounceTimer);
        debounceTimer = null;
      }
      settleFromScrollTop();
    };

    let io: IntersectionObserver | null = null;
    if ('IntersectionObserver' in window) {
      io = new IntersectionObserver(
        (entries) => {
          let bestIdx = -1;
          let bestRatio = 0;
          for (const entry of entries) {
            if (entry.isIntersecting && entry.intersectionRatio >= 0.65 && entry.intersectionRatio > bestRatio) {
              const rawIdx = (entry.target as HTMLElement).dataset.clipSlide;
              const parsed = rawIdx !== undefined ? Number(rawIdx) : -1;
              if (Number.isInteger(parsed) && parsed >= 0) {
                bestIdx = parsed;
                bestRatio = entry.intersectionRatio;
              }
            }
          }
          if (bestIdx >= 0) {
            commitActiveIndex(bestIdx);
          }
        },
        { root: container, threshold: [0.65, 0.85] }
      );
      const slides = container.querySelectorAll<HTMLElement>('[data-clip-slide]');
      slides.forEach((el) => io!.observe(el));
    }

    container.addEventListener('scrollend', onScrollEnd, { passive: true });
    container.addEventListener('scroll', onScrollDebounced, { passive: true });
    return () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      io?.disconnect();
      container.removeEventListener('scrollend', onScrollEnd);
      container.removeEventListener('scroll', onScrollDebounced);
    };
  }, [clips.length, commitActiveIndex]);

  const jumpToClip = useCallback(
    (targetIdx: number) => {
      const clamped = Math.max(0, Math.min(clips.length - 1, targetIdx));
      if (feedContainerRef.current) {
        const h = feedContainerRef.current.clientHeight || window.innerHeight;
        feedContainerRef.current.scrollTo({
          top: clamped * h,
          behavior: 'smooth',
        });
      }
      if (clamped !== activeIndexRef.current) {
        flushPreviousClipSignal(clips[activeIndexRef.current] || null);
        activeIndexRef.current = clamped;
        setActiveIndex(clamped);
        setIsPaused(false);
      }
    },
    [clips, flushPreviousClipSignal]
  );
  jumpToClipRef.current = jumpToClip;

  const triggerLikeOnly = useCallback(
    (clip: LamhatClip) => {
      if (likedSet.has(clip.track_id)) return;
      toggleLike(clip.track_id);
      setLikesByTrackId((p) => ({
        ...p,
        [clip.track_id]: (p[clip.track_id] ?? 0) + 1,
      }));
      toggleTrackReaction(clip.track_id, telemetryService.getUserId(), 1).catch(() => {});
    },
    [likedSet, toggleLike]
  );

  const handleToggleLike = useCallback(
    (clip: LamhatClip) => {
      const wasLiked = likedSet.has(clip.track_id);
      toggleLike(clip.track_id);
      setLikesByTrackId((p) => ({
        ...p,
        [clip.track_id]: Math.max(0, (p[clip.track_id] ?? 0) + (wasLiked ? -1 : 1)),
      }));
      toggleTrackReaction(clip.track_id, telemetryService.getUserId(), wasLiked ? 0 : 1).catch(() => {});
      showToast(wasLiked ? 'Removed from Liked' : 'Added to Liked');
    },
    [likedSet, showToast, toggleLike]
  );

  // Press-and-hold (>= 320ms) Clean View mode
  const handleStagePointerDown = useCallback(() => {
    if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
    holdTimerRef.current = setTimeout(() => {
      suppressClickUntilRef.current = Date.now() + 340;
      setCleanView(true);
    }, 320);
  }, []);

  const handleStagePointerEnd = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    setCleanView((wasClean) => {
      if (wasClean) suppressClickUntilRef.current = Date.now() + 260;
      return false;
    });
  }, []);

  const handleUnmuteTap = useCallback(() => {
    audioUnlockedRef.current = true;
    setIsMuted(false);
    setAutoplayMutedNotice(false);
    const el = audioRef.current || persistentAudioRef.current;
    if (el) {
      el.muted = false;
      try {
        el.volume = 1;
      } catch {
        // ignore
      }
      el.play().catch(() => {});
    }
    if (nativeVideoRef.current) {
      nativeVideoRef.current.muted = false;
      nativeVideoRef.current.play().catch(() => {});
    }
  }, []);

  // Deferred single-tap (~220ms) Play/Pause; Double tap cancels pending toggle and triggers Like without audio stutter
  const handleStageClick = useCallback(
    (e: React.MouseEvent<HTMLDivElement>) => {
      if (Date.now() < suppressClickUntilRef.current) return;
      const clip = activeClipRef.current;
      if (!clip) return;

      if (!audioUnlockedRef.current || (autoplayMutedNotice && isMuted)) {
        handleUnmuteTap();
        if (autoplayMutedNotice && isMuted) return;
      }

      const now = Date.now();
      if (now - lastTapRef.current.time < 220) {
        if (singleTapTimerRef.current) {
          clearTimeout(singleTapTimerRef.current);
          singleTapTimerRef.current = null;
        }
        lastTapRef.current = { time: 0, x: 0, y: 0 };
        setTapPulse(null);
        setHeartPulse({ id: now, x: e.clientX, y: e.clientY });
        window.setTimeout(() => {
          setHeartPulse((cur) => (cur?.id === now ? null : cur));
        }, 460);
        triggerLikeOnly(clip);
        return;
      }

      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
      if (singleTapTimerRef.current) {
        clearTimeout(singleTapTimerRef.current);
      }
      singleTapTimerRef.current = setTimeout(() => {
        singleTapTimerRef.current = null;
        setIsPaused((prev) => {
          const next = !prev;
          const pid = Date.now();
          setTapPulse({ id: pid, mode: next ? 'pause' : 'play' });
          window.setTimeout(() => {
            setTapPulse((cur) => (cur?.id === pid ? null : cur));
          }, 380);
          return next;
        });
      }, 220);
    },
    [autoplayMutedNotice, handleUnmuteTap, isMuted, triggerLikeOnly]
  );

  // Desktop keyboard shortcuts: Space, ArrowUp/ArrowDown, M, L, B, Esc
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onKey = (e: KeyboardEvent) => {
      const activeEl = document.activeElement as HTMLElement | null;
      const tag = (activeEl?.tagName || '').toUpperCase();
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || activeEl?.isContentEditable) {
        return;
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        e.stopPropagation();
        jumpToClip(activeIndexRef.current + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        jumpToClip(activeIndexRef.current - 1);
      } else if (e.code === 'Space') {
        e.preventDefault();
        e.stopPropagation();
        setIsPaused((p) => !p);
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        setIsMuted((m) => {
          const next = !m;
          if (!next) setAutoplayMutedNotice(false);
          return next;
        });
      } else if (e.key === 'l' || e.key === 'L') {
        e.preventDefault();
        if (activeClipRef.current) handleToggleLike(activeClipRef.current);
      } else if (e.key === 'b' || e.key === 'B') {
        if (activeClipRef.current?.clip_source !== 'native_clip') {
          e.preventDefault();
          setBackdropSelection((cur) => {
            const idx = BACKDROP_SCENE_OPTIONS.findIndex((o) => o.key === cur);
            const next = BACKDROP_SCENE_OPTIONS[(idx + 1) % BACKDROP_SCENE_OPTIONS.length];
            showToast(`Backdrop: ${next.label}`);
            return next.key;
          });
        }
      } else if (e.key === 'Escape') {
        if (
          shareSheetClip ||
          moreMenuClip ||
          playlistPickerClip ||
          backdropSheetOpen ||
          translateSheetOpen
        ) {
          setShareSheetClip(null);
          setMoreMenuClip(null);
          setPlaylistPickerClip(null);
          setBackdropSheetOpen(false);
          setTranslateSheetOpen(false);
        } else {
          onClose?.();
        }
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [
    backdropSheetOpen,
    handleToggleLike,
    jumpToClip,
    moreMenuClip,
    onClose,
    playlistPickerClip,
    shareSheetClip,
    showToast,
    translateSheetOpen,
  ]);

  const handleConvertToFullTrack = useCallback(
    async (clip: LamhatClip) => {
      if (clip.clip_source === 'native_clip') return;
      const exactMillis = Math.max(
        0,
        Math.round((audioRef.current?.currentTime ?? clip.clip_start_sec) * 1000)
      );
      audioRef.current?.pause();
      const fullTrack = lamhatClipToTrack(clip);
      const upcomingFullTracks = clips
        .slice(activeIndex + 1, activeIndex + 8)
        .filter((c) => c.clip_source !== 'native_clip')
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

  // Lazy-imported 9:16 video / quote-card exporter (0 KB until user clicks Share/Download)
  const runVirtualClipExport = useCallback(
    async (clip: LamhatClip, mode: 'share' | 'download') => {
      if (exportState) return;
      const srcUrl =
        Platform.OS === 'web' && clip.track_id
          ? `/api/stream/${encodeURIComponent(clip.track_id)}`
          : clip.r2_audio_url || clip.audio_url;
      if (!srcUrl) {
        showToast('No audio source available for export');
        return;
      }

      const expMod = await import('../utils/lamhatVideoExporter');
      // Create and unlock AudioContext synchronously inside user tap so MediaRecorder fallback never starts suspended
      const unlockedAudioCtx = expMod.createUnlockedAudioContext();

      const slideIdx = clips.findIndex((c) => (c.clip_id || c.track_id) === (clip.clip_id || clip.track_id));
      const bd = slideIdx >= 0 ? resolvedBackdrops[slideIdx] : undefined;
      const clipLyrics =
        resolveLyricsForTrack(
          lyricsByKey,
          clip.track_id,
          requestedTransLang,
          activeClipWindow.startSec,
          activeClipWindow.endSec,
          clip.duration_sec
        ) || null;
      const caption = clipLyrics?.lines?.[0]?.text || clip.caption_preview;

      showToast(mode === 'share' ? 'Preparing 9:16 MP4 to share…' : 'Preparing 9:16 MP4…');
      enqueueBackgroundClipExport({
        clip: {
          ...clip,
          clip_start_sec: activeClipWindow.startSec,
          clip_end_sec: activeClipWindow.endSec,
        },
        audioUrl: srcUrl,
        backdropVideoUrl: bd?.item?.url || null,
        backdropPosterUrl: bd?.item?.posterUrl || clip.artwork_url,
        lyrics: clipLyrics,
        activeCaption: caption,
        showTranslation: translationLang !== 'off',
        translationLang: effectiveLyricsLang,
        audioCtx: unlockedAudioCtx,
        mode,
        autoTriggerIfOnClips: () =>
          typeof window !== 'undefined' && window.location.pathname.startsWith('/clips'),
      }).catch((err: any) => {
        showToast(err?.message || 'Clip export failed');
      });
    },
    [
      activeClipWindow.endSec,
      activeClipWindow.startSec,
      clips,
      effectiveLyricsLang,
      exportState,
      lyricsByKey,
      requestedTransLang,
      resolvedBackdrops,
      showToast,
      translationLang,
    ]
  );

  const handleShareClip = useCallback(async (clip: LamhatClip) => {
    if (Platform.OS !== 'web') return;
    const shareUrl =
      clip.deep_link || `https://taffarus.com/clips/${encodeURIComponent(clip.track_id)}`;
    const { shareTitle, shareText } = buildShortShareMeta(
      clip.title,
      clip.reciter_name,
      shareUrl
    );

    // Invoke native OS share sheet synchronously within the user tap gesture (never auto-downloads or blocks on video render)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: shareTitle,
          text: shareText,
          url: shareUrl,
        });
        return;
      } catch (err: any) {
        if (err?.name === 'AbortError') return;
      }
    }
    setShareSheetClip(clip);
  }, []);

  const handleDislikeOrNotInterested = useCallback(
    (clip: LamhatClip) => {
      setMoreMenuClip(null);
      const cid = clip.clip_id || clip.track_id;
      seenClipIdsRef.current.add(cid);
      toggleTrackReaction(clip.track_id, telemetryService.getUserId(), -1).catch(() => {});
      sendLamhatEvent({
        trackId: clip.track_id,
        eventType: 'clip_skip_fast',
        watchSec: 0,
        clipDurationSec: Math.max(15, clip.clip_end_sec - clip.clip_start_sec),
        categorySlug: clip.category_slug,
      }).catch(() => {});
      setClips((prev) => prev.filter((c) => (c.clip_id || c.track_id) !== cid));
      setIsPaused(false);
      showToast('Fewer clips like this');
    },
    [showToast]
  );

  const handleScrubClip = useCallback(
    (clip: LamhatClip, frac: number) => {
      const clampedFrac = Math.max(0, Math.min(1, frac));
      if (clip.clip_source === 'native_clip') {
        const v = nativeVideoRef.current;
        if (!v) return;
        const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : nativeDurSec;
        const nextTime = clampedFrac * dur;
        try {
          v.currentTime = nextTime;
        } catch {
          // ignore
        }
        return;
      }
      const el = audioRef.current;
      if (!el) return;
      const { startSec, endSec } = activeWindowRef.current;
      const nextTime = startSec + clampedFrac * Math.max(1, endSec - startSec);
      try {
        el.currentTime = nextTime;
      } catch {
        // ignore
      }
    },
    [nativeDurSec]
  );

  const getMediaTimeSec = useCallback(() => {
    const clip = activeClipRef.current;
    if (clip?.clip_source === 'native_clip') {
      return nativeVideoRef.current?.currentTime ?? 0;
    }
    const win = activeWindowRef.current;
    const el = audioRef.current;
    const activeKey = clip ? clip.clip_id || clip.track_id : null;
    if (
      !el ||
      !activeKey ||
      audioLoadedClipKeyRef.current !== activeKey ||
      el.readyState < 2 ||
      el.seeking
    ) {
      return win.startSec;
    }
    const cur = el.currentTime;
    // Never expose pre-seek 0:00 timestamp while audio is still seeking into a mid-track clip window
    if (win.startSec > 0.5 && cur < win.startSec - 2.0) {
      return win.startSec;
    }
    return cur;
  }, []);

  const handleOpenBackdropMenu = useCallback(() => setBackdropSheetOpen(true), []);
  const handleOpenTranslateMenu = useCallback(() => setTranslateSheetOpen(true), []);
  const handleOpenMoreMenu = useCallback((c: LamhatClip) => setMoreMenuClip(c), []);
  const handleOpenCreator = useCallback(
    (c: LamhatClip) => {
      const slug = c.reciter_slug || slugifyLabel(c.reciter_name || 'scholar');
      onClose?.();
      onNavigate?.(`/scholar/${encodeURIComponent(slug)}`);
    },
    [onClose, onNavigate]
  );
  const handleNativeVideoRef = useCallback((el: HTMLVideoElement | null) => {
    nativeVideoRef.current = el;
  }, []);
  const handleNativeTimeTick = useCallback((_cur: number, dur: number) => {
    if (dur > 0) setNativeDurSec((prev) => (prev === dur ? prev : dur));
  }, []);
  const handleNativeAutoplayBlocked = useCallback(() => {
    setIsMuted(true);
    setAutoplayMutedNotice(true);
  }, []);
  const handleNativeEndedLoop = useCallback(() => {
    const v = nativeVideoRef.current;
    if (v) {
      v.currentTime = 0;
      v.play().catch(() => {});
    }
  }, []);

  if (Platform.OS !== 'web') {
    return (
      <View style={nativeStyles.root}>
        <View style={nativeStyles.header}>
          <Text style={nativeStyles.title}>Clips</Text>
          {onClose ? (
            <TouchableOpacity onPress={onClose} style={nativeStyles.closeBtn}>
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          ) : null}
        </View>
        {activeClip ? (
          <View style={nativeStyles.card}>
            <Text style={nativeStyles.clipTitle}>
              {formatShortClipTitle(activeClip.title, activeClip.reciter_name, 52)}
            </Text>
            <Text style={nativeStyles.clipSub}>{activeClip.reciter_name}</Text>
            {activeClip.clip_source !== 'native_clip' ? (
              <TouchableOpacity
                style={nativeStyles.fullBtn}
                onPress={() => handleConvertToFullTrack(activeClip)}
              >
                <Ionicons name="play" size={18} color={LAWAIH_TOKENS.bgVoid} />
                <Text style={nativeStyles.fullBtnText}>Listen Full Track</Text>
              </TouchableOpacity>
            ) : null}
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
        height: '100dvh',
        width: '100%',
        zIndex: Z_INDEX.DRAWER_PANEL,
        backgroundColor: '#0A0B0C',
        overflow: 'hidden',
      }}
    >
      {/* Top Filter Row (For You · Quran · Naat Sharif · Bayans · Serene) — Pinned cleanly above 11.5% lockup */}
      <div
        style={{
          position: 'absolute',
          top: 0,
          left: 0,
          right: 0,
          zIndex: Z_LOCAL.CHROME,
          padding: isDesktop
            ? '10px 20px 6px'
            : 'calc(8px + var(--sat)) max(12px, env(safe-area-inset-right)) 6px max(12px, env(safe-area-inset-left))',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          pointerEvents: 'none',
          opacity: cleanView ? 0 : 1,
          transition: 'opacity 160ms ease',
        }}
      >
        <div
          className="lawaih-clips-filter-row"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            height: 34,
            maxWidth: isDesktop ? 'calc(100% - 60px)' : 'calc(100% - 48px)',
            overflowX: 'auto',
            paddingInline: 6,
            pointerEvents: cleanView ? 'none' : 'auto',
          }}
        >
          {CLIPS_CATEGORY_FILTERS.map((m) => {
            const selected = activeMood === m.id;
            return (
              <button
                key={m.id || 'all'}
                type="button"
                onClick={() => {
                  setActiveMood(m.id);
                  setRefreshSeed(makeSeed());
                }}
                style={{
                  height: 32,
                  padding: '0 8px',
                  borderRadius: 0,
                  border: 'none',
                  borderBottom: selected ? '2px solid #348888' : '2px solid transparent',
                  backgroundColor: 'transparent',
                  color: selected ? '#FFFFFF' : 'rgba(229, 229, 231, 0.65)',
                  fontSize: 13,
                  fontWeight: selected ? 700 : 500,
                  textShadow: '0 1px 8px rgba(0, 0, 0, 0.75)',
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

        {onClose ? (
          <button
            type="button"
            aria-label="Close Clips"
            onClick={onClose}
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              backgroundColor: 'rgba(20, 20, 22, 0.72)',
              backdropFilter: 'blur(10px)',
              color: '#E5E5E7',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              pointerEvents: cleanView ? 'none' : 'auto',
              flexShrink: 0,
            }}
          >
            <Ionicons name="close" size={18} color="#E5E5E7" />
          </button>
        ) : null}
      </div>

      {/* Double-Tap Heart Burst */}
      {heartPulse ? (
        <div
          key={heartPulse.id}
          data-clips-heart-burst="1"
          style={{
            position: 'fixed',
            left: heartPulse.x,
            top: heartPulse.y,
            zIndex: Z_LOCAL.CHROME,
            pointerEvents: 'none',
            animation: 'lawaihHeartPulse 450ms ease-out forwards',
          }}
        >
          <Ionicons name="heart" size={64} color="#348888" />
        </div>
      ) : null}

      {/* Desktop Arrow Step Buttons (outside 9:16 frame so right margin stays clean) */}
      {isDesktop && clips.length > 1 && !cleanView ? (
        <div
          style={{
            position: 'fixed',
            right: 'max(24px, calc(50vw - 295px))',
            top: '50%',
            transform: 'translateY(-50%)',
            zIndex: Z_LOCAL.CHROME,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <button
            type="button"
            aria-label="Previous clip"
            disabled={activeIndex === 0}
            onClick={() => jumpToClip(activeIndex - 1)}
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              backgroundColor: 'rgba(20, 20, 22, 0.78)',
              border: '1px solid rgba(229, 229, 231, 0.14)',
              color: '#E5E5E7',
              opacity: activeIndex === 0 ? 0.3 : 0.92,
              cursor: activeIndex === 0 ? 'default' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="chevron-up" size={20} color="#E5E5E7" />
          </button>
          <button
            type="button"
            aria-label="Next clip"
            disabled={activeIndex >= clips.length - 1}
            onClick={() => jumpToClip(activeIndex + 1)}
            style={{
              width: 40,
              height: 40,
              borderRadius: '50%',
              backgroundColor: 'rgba(20, 20, 22, 0.78)',
              border: '1px solid rgba(229, 229, 231, 0.14)',
              color: '#E5E5E7',
              opacity: activeIndex >= clips.length - 1 ? 0.3 : 0.92,
              cursor: activeIndex >= clips.length - 1 ? 'default' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="chevron-down" size={20} color="#E5E5E7" />
          </button>
        </div>
      ) : null}

      {/* Main 100dvh Scroll-Snap Feed */}
      {loading && clips.length === 0 ? (
        <div
          style={{
            height: '100dvh',
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: '#0A0B0C',
          }}
        >
          <div
            className="lawaih-clip-shimmer"
            style={{
              ...(isDesktop
                ? {
                    width: 'min(calc((100dvh - 88px) * 9 / 16), 450px)',
                    height: 'min(calc(100dvh - 88px), 800px)',
                    borderRadius: 18,
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                  }
                : {
                    width: '100%',
                    height: '100dvh',
                  }),
              position: 'relative',
              display: 'flex',
              flexDirection: 'column',
              justifyContent: 'flex-end',
              padding: '24px 20px',
              boxSizing: 'border-box',
              gap: 10,
            }}
          >
            <div style={{ width: '58%', height: 16, borderRadius: 8, backgroundColor: 'rgba(255,255,255,0.08)' }} />
            <div style={{ width: '36%', height: 12, borderRadius: 6, backgroundColor: 'rgba(255,255,255,0.05)' }} />
          </div>
        </div>
      ) : clips.length === 0 ? (
        <div
          style={{
            height: '100dvh',
            width: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 12,
            backgroundColor: '#0A0B0C',
            color: LAWAIH_TOKENS.textSecondary,
          }}
        >
          <span style={{ fontSize: 16, fontWeight: 700, color: LAWAIH_TOKENS.textPrimary }}>
            No clips available right now
          </span>
          <button
            type="button"
            onClick={() => {
              setActiveMood('');
              setRefreshSeed(makeSeed());
            }}
            style={{
              height: 36,
              padding: '0 18px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: '#348888',
              color: '#FFFFFF',
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Back to For You
          </button>
        </div>
      ) : (
        <div
          ref={feedContainerRef}
          className="clips-scroll-feed"
          data-clips-feed="1"
          style={{
            height: '100dvh',
            width: '100%',
            overflowY: 'scroll',
            scrollSnapType: 'y mandatory',
            WebkitOverflowScrolling: 'touch',
            overscrollBehaviorY: 'contain',
            boxSizing: 'border-box',
          }}
        >
          {clips.map((clip, idx) => {
            const slideKey = `${activeMood || 'all'}-${clip.clip_id || clip.track_id}-${idx}`;
            if (Math.abs(idx - activeIndex) > 2) {
              return (
                <section
                  key={slideKey}
                  data-clip-slide={idx}
                  style={{
                    height: '100dvh',
                    minHeight: '100dvh',
                    maxHeight: '100dvh',
                    width: '100%',
                    scrollSnapAlign: 'start',
                    scrollSnapStop: 'always',
                    backgroundColor: '#0A0B0C',
                  }}
                />
              );
            }
            const isActiveSlide = idx === activeIndex;
            const winStart = isActiveSlide
              ? activeClipWindow.startSec
              : Math.max(0, Number(clip.clip_start_sec) || 0);
            const winEnd = isActiveSlide
              ? activeClipWindow.endSec
              : Math.max(winStart + 15, Number(clip.clip_end_sec) || winStart + 25);
            const resolvedSlideLyrics = resolveLyricsForTrack(
              lyricsByKey,
              clip.track_id,
              requestedTransLang,
              winStart,
              winEnd,
              clip.duration_sec
            );
            return (
              <ClipSlide
                key={slideKey}
                clip={clip}
                idx={idx}
                isActive={isActiveSlide}
                isNextSlide={idx === activeIndex + 1}
                isDesktop={isDesktop}
                isPlaying={!isPaused}
                isMuted={isMuted}
                isHiddenDoc={isHiddenDoc}
                cleanView={cleanView}
                autoplayMutedNotice={autoplayMutedNotice}
                tapPulse={isActiveSlide ? tapPulse : null}
                backdrop={
                  resolvedBackdrops[idx] || {
                    scene: 'minimal',
                    item: null,
                    backdropType: 'image',
                    posterOnly: true,
                    isMinimal: true,
                  }
                }
                lyrics={resolvedSlideLyrics}
                translationLang={translationLang}
                isLiked={likedSet.has(clip.track_id)}
                isSaved={savedClipIds.has(clip.clip_id || clip.track_id)}
                likeCount={likesByTrackId[clip.track_id] ?? 0}
                windowStartSec={winStart}
                windowEndSec={winEnd}
                getMediaTimeSec={getMediaTimeSec}
                onPointerDownStage={handleStagePointerDown}
                onPointerUpStage={handleStagePointerEnd}
                onClickStage={handleStageClick}
                onUnmuteTap={handleUnmuteTap}
                onToggleLike={handleToggleLike}
                onToggleSave={handleToggleSave}
                onToggleMute={handleToggleMute}
                onShare={handleShareClip}
                onOpenBackdropMenu={handleOpenBackdropMenu}
                onOpenTranslateMenu={handleOpenTranslateMenu}
                onOpenMoreMenu={handleOpenMoreMenu}
                onListenFullTrack={handleConvertToFullTrack}
                onOpenCreator={handleOpenCreator}
                onScrub={handleScrubClip}
                bufferState={
                  isActiveSlide
                    ? activeBufferState
                    : { visible: false, fadingOut: false, message: null, stageIndex: 0, showRecoveryActions: false }
                }
                backdropStallEpoch={backdropStallEpoch}
                onRetryStream={handleRetryStream}
                onJumpNextClip={() => jumpToClip(activeIndex + 1)}
                onNativeVideoRef={handleNativeVideoRef}
                onNativeTimeTick={handleNativeTimeTick}
                onNativeAutoplayBlocked={handleNativeAutoplayBlocked}
                onNativeEndedLoop={handleNativeEndedLoop}
              />
            );
          })}
        </div>
      )}

      {/* Non-Blocking Client-Side 9:16 Export Progress / Ready / Error Pill */}
      {activeExportJob ? (
        <div
          role="status"
          style={{
            position: 'fixed',
            bottom: isDesktop ? 24 : 'calc(24px + env(safe-area-inset-bottom, 0px))',
            left: '50%',
            transform: 'translateX(-50%)',
            zIndex: Z_INDEX.TOAST,
            padding: '10px 14px',
            borderRadius: 9999,
            backgroundColor: 'rgba(20, 20, 22, 0.94)',
            backdropFilter: 'blur(12px)',
            border:
              activeExportJob.status === 'error'
                ? '1px solid rgba(239, 68, 68, 0.55)'
                : '1px solid rgba(52, 136, 136, 0.55)',
            color: '#E5E5E7',
            fontSize: 12.5,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            maxWidth: 'calc(100vw - 24px)',
            boxShadow: '0 10px 30px rgba(0, 0, 0, 0.7)',
          }}
        >
          {activeExportJob.status === 'ready' ? (
            <>
              <span style={{ whiteSpace: 'nowrap' }}>
                {activeExportJob.savedNativePath
                  ? `Saved · ${activeExportJob.savedNativePath}`
                  : activeExportJob.isImageFallback
                  ? 'Quote Card Ready'
                  : 'Clip Ready'}
              </span>
              {activeExportJob.blob && activeExportJob.filename ? (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      const expMod = await import('../utils/lamhatVideoExporter');
                      const outcome = await expMod.tryNativeVideoShareDetailed({
                        blob: activeExportJob.blob!,
                        filename: activeExportJob.filename!,
                        title: activeExportJob.shareTitle || activeExportJob.title,
                      });
                      if (outcome === 'shared') {
                        dismissExportJob(activeExportJob.clipId);
                      } else if (outcome === 'unsupported') {
                        // Never silently trigger a download when Share is tapped
                        showToast(
                          activeExportJob.isImageFallback
                            ? 'Direct file share unavailable — tap Save PNG'
                            : 'Direct video share unavailable — tap Save MP4'
                        );
                      }
                    }}
                    style={{
                      background: '#348888',
                      border: 'none',
                      borderRadius: 9999,
                      padding: '5px 12px',
                      color: '#FFFFFF',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {activeExportJob.isImageFallback ? 'Share Card' : 'Share Video'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const expMod = await import('../utils/lamhatVideoExporter');
                      expMod.triggerVideoDownload(activeExportJob.blob!, activeExportJob.filename!);
                      dismissExportJob(activeExportJob.clipId);
                    }}
                    style={{
                      background: 'rgba(255, 255, 255, 0.12)',
                      border: 'none',
                      borderRadius: 9999,
                      padding: '5px 10px',
                      color: '#FFFFFF',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {activeExportJob.isImageFallback ? 'Save PNG' : 'Save MP4'}
                  </button>
                </>
              ) : null}
              <button
                type="button"
                aria-label="Dismiss export notification"
                onClick={() => dismissExportJob(activeExportJob.clipId)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: '2px 6px',
                  color: '#8E9696',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                ×
              </button>
            </>
          ) : activeExportJob.status === 'error' ? (
            <>
              <span style={{ color: '#FCA5A5' }}>
                {activeExportJob.error || 'Clip export failed'}
              </span>
              <button
                type="button"
                onClick={() => dismissExportJob(activeExportJob.clipId)}
                style={{
                  background: 'rgba(255, 255, 255, 0.12)',
                  border: 'none',
                  borderRadius: 9999,
                  padding: '4px 10px',
                  color: '#FFFFFF',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Dismiss
              </button>
            </>
          ) : (
            <>
              <span>
                Preparing 9:16 MP4 · {Math.round(Math.max(0, Math.min(1, activeExportJob.progress)) * 100)}%
              </span>
              <button
                type="button"
                onClick={() => cancelExportJob(activeExportJob.clipId)}
                style={{
                  background: 'rgba(255, 255, 255, 0.12)',
                  border: 'none',
                  borderRadius: 9999,
                  padding: '4px 10px',
                  color: '#FFFFFF',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
            </>
          )}
        </div>
      ) : null}

      {/* Backdrop Switcher Sheet (virtual_extract only) */}
      {backdropSheetOpen ? (
        <div
          onClick={() => setBackdropSheetOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: Z_INDEX.MODAL_CONTENT,
            backgroundColor: 'rgba(10, 11, 12, 0.68)',
            display: 'flex',
            alignItems: isDesktop ? 'center' : 'flex-end',
            justifyContent: 'center',
            padding: isDesktop ? 16 : 0,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: isDesktop ? 360 : '100%',
              borderRadius: isDesktop ? 16 : '18px 18px 0 0',
              backgroundColor: 'rgba(20, 20, 22, 0.96)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              padding: 18,
              paddingBottom: isDesktop ? 18 : 'calc(18px + env(safe-area-inset-bottom, 0px))',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ color: '#FFFFFF', fontSize: 15.5, fontWeight: 700 }}>Backdrop Scene</span>
              <button
                type="button"
                aria-label="Close Backdrop selector"
                onClick={() => setBackdropSheetOpen(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
              >
                <Ionicons name="close" size={20} color="#8E9696" />
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              {BACKDROP_SCENE_OPTIONS.map((opt) => {
                const selected = backdropSelection === opt.key;
                return (
                  <button
                    key={opt.key}
                    type="button"
                    onClick={() => {
                      setBackdropSelection(opt.key);
                      setBackdropSheetOpen(false);
                    }}
                    style={{
                      height: 38,
                      padding: '0 12px',
                      borderRadius: 10,
                      border: selected
                        ? '1px solid #348888'
                        : '1px solid rgba(255, 255, 255, 0.12)',
                      backgroundColor: selected
                        ? 'rgba(52, 136, 136, 0.22)'
                        : 'rgba(255, 255, 255, 0.04)',
                      color: selected ? '#6FB3B3' : '#E5E5E7',
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                      textAlign: 'left',
                    }}
                  >
                    {opt.label}
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : null}

      {/* Translation Language Switcher Sheet (virtual_extract only) */}
      {translateSheetOpen ? (
        <div
          onClick={() => setTranslateSheetOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: Z_INDEX.MODAL_CONTENT,
            backgroundColor: 'rgba(10, 11, 12, 0.68)',
            display: 'flex',
            alignItems: isDesktop ? 'center' : 'flex-end',
            justifyContent: 'center',
            padding: isDesktop ? 16 : 0,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: isDesktop ? 380 : '100%',
              maxHeight: isDesktop ? '76dvh' : '82dvh',
              borderRadius: isDesktop ? 16 : '18px 18px 0 0',
              backgroundColor: 'rgba(20, 20, 22, 0.96)',
              backdropFilter: 'blur(12px)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              padding: 18,
              paddingBottom: isDesktop ? 18 : 'calc(18px + env(safe-area-inset-bottom, 0px))',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
              overflow: 'hidden',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ color: '#FFFFFF', fontSize: 15.5, fontWeight: 700 }}>
                Translation Language
              </span>
              <button
                type="button"
                aria-label="Close Translation selector"
                onClick={() => setTranslateSheetOpen(false)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
              >
                <Ionicons name="close" size={20} color="#8E9696" />
              </button>
            </div>

            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
              {QUICK_TRANSLATION_LANGS.map((ql) => {
                const selected = translationLang === ql.code;
                return (
                  <button
                    key={ql.code}
                    type="button"
                    onClick={() => {
                      setTranslationLang(ql.code);
                      saveTranslationLangPref(ql.code);
                      setTranslateSheetOpen(false);
                    }}
                    style={{
                      height: 32,
                      padding: '0 12px',
                      borderRadius: 9999,
                      border: selected
                        ? '1px solid #348888'
                        : '1px solid rgba(255, 255, 255, 0.14)',
                      backgroundColor: selected
                        ? 'rgba(52, 136, 136, 0.24)'
                        : 'rgba(255, 255, 255, 0.05)',
                      color: selected ? '#6FB3B3' : '#E5E5E7',
                      fontSize: 12,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {ql.label}
                  </button>
                );
              })}
            </div>

            <div style={{ overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 6, paddingTop: 4 }}>
              {LYRICS_LANGUAGE_GROUPS.filter((g) => g.id !== 'original').map((group) => (
                <div key={group.id} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  <div
                    style={{
                      fontSize: 11,
                      fontWeight: 700,
                      textTransform: 'uppercase',
                      letterSpacing: '0.06em',
                      color: '#8E9696',
                      marginTop: 4,
                    }}
                  >
                    {group.label}
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                    {group.options.map((opt) => {
                      const selected = translationLang === opt.code;
                      return (
                        <button
                          key={opt.code}
                          type="button"
                          onClick={() => {
                            setTranslationLang(opt.code);
                            saveTranslationLangPref(opt.code);
                            setTranslateSheetOpen(false);
                          }}
                          style={{
                            padding: '8px 10px',
                            borderRadius: 8,
                            border: selected
                              ? '1px solid #348888'
                              : '1px solid rgba(255, 255, 255, 0.08)',
                            backgroundColor: selected
                              ? 'rgba(52, 136, 136, 0.18)'
                              : 'rgba(255, 255, 255, 0.03)',
                            color: selected ? '#6FB3B3' : '#E5E5E7',
                            fontSize: 12.5,
                            fontWeight: 600,
                            cursor: 'pointer',
                            textAlign: 'left',
                          }}
                        >
                          {opt.name}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* Social Share Sheet */}
      {shareSheetClip ? (
        <div
          onClick={() => setShareSheetClip(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: Z_INDEX.MODAL_CONTENT,
            backgroundColor: 'rgba(10, 11, 12, 0.76)',
            display: 'flex',
            alignItems: isDesktop ? 'center' : 'flex-end',
            justifyContent: 'center',
            padding: isDesktop ? 16 : 0,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: isDesktop ? 380 : '100%',
              borderRadius: isDesktop ? 14 : '18px 18px 0 0',
              backgroundColor: LAWAIH_TOKENS.bgFlyout,
              border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
              padding: 18,
              paddingBottom: isDesktop ? 18 : 'calc(18px + env(safe-area-inset-bottom, 0px))',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
              <span style={{ color: LAWAIH_TOKENS.textHeading, fontSize: 16, fontWeight: 700 }}>
                Share Clip
              </span>
              <button
                type="button"
                aria-label="Close share sheet"
                onClick={() => setShareSheetClip(null)}
                style={{ background: 'transparent', border: 'none', cursor: 'pointer' }}
              >
                <Ionicons name="close" size={20} color={LAWAIH_TOKENS.textSubdued} />
              </button>
            </div>
            {(() => {
              const link =
                shareSheetClip.deep_link ||
                `https://taffarus.com/clips/${encodeURIComponent(shareSheetClip.track_id)}`;
              const { shareTitle } = buildShortShareMeta(
                shareSheetClip.title,
                shareSheetClip.reciter_name,
                link
              );
              const urls = buildSocialLinksFallback(link, shareTitle);
              const canFileShare =
                isCapacitorNative() ||
                (typeof navigator !== 'undefined' &&
                  typeof navigator.share === 'function' &&
                  typeof navigator.canShare === 'function');
              return (
                <>
                  {shareSheetClip.clip_source !== 'native_clip' ? (
                    <>
                      {canFileShare ? (
                        <button
                          type="button"
                          onClick={() => {
                            const c = shareSheetClip;
                            setShareSheetClip(null);
                            void runVirtualClipExport(c, 'share');
                          }}
                          style={{
                            height: 40,
                            borderRadius: 8,
                            border: 'none',
                            backgroundColor: '#348888',
                            color: '#FFFFFF',
                            fontSize: 13.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: 8,
                          }}
                        >
                          <Ionicons name="share-social-outline" size={16} color="#FFFFFF" />
                          <span>Share 9:16 Video</span>
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => {
                          const c = shareSheetClip;
                          setShareSheetClip(null);
                          void runVirtualClipExport(c, 'download');
                        }}
                        style={{
                          height: 40,
                          borderRadius: 8,
                          border: canFileShare ? `1px solid ${LAWAIH_TOKENS.borderSubtle}` : 'none',
                          backgroundColor: canFileShare ? LAWAIH_TOKENS.bgSurface : '#348888',
                          color: '#FFFFFF',
                          fontSize: 13.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          gap: 8,
                        }}
                      >
                        <Ionicons name="download-outline" size={16} color="#FFFFFF" />
                        <span>Download 9:16 Video</span>
                      </button>
                    </>
                  ) : shareSheetClip.video_url ? (
                    <a
                      href={resolveClipAudioUrl(shareSheetClip.video_url)}
                      download
                      onClick={() => setShareSheetClip(null)}
                      style={{
                        height: 40,
                        borderRadius: 8,
                        backgroundColor: '#348888',
                        color: '#FFFFFF',
                        fontSize: 13.5,
                        fontWeight: 700,
                        textDecoration: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 8,
                      }}
                    >
                      <Ionicons name="download-outline" size={16} color="#FFFFFF" />
                      <span>Download Video</span>
                    </a>
                  ) : null}

                  {[
                    { label: 'Share to WhatsApp', href: urls.whatsapp, icon: 'logo-whatsapp' as const },
                    { label: 'Share to Telegram', href: urls.telegram, icon: 'paper-plane-outline' as const },
                    { label: 'Share to Facebook', href: urls.facebook, icon: 'logo-facebook' as const },
                    { label: 'Share to X', href: urls.x, icon: 'logo-twitter' as const },
                  ].map((s) => (
                    <a
                      key={s.label}
                      href={s.href}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => setShareSheetClip(null)}
                      style={{
                        height: 38,
                        padding: '0 14px',
                        borderRadius: 8,
                        backgroundColor: LAWAIH_TOKENS.bgSurface,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13.5,
                        fontWeight: 600,
                        textDecoration: 'none',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                      }}
                    >
                      <Ionicons name={s.icon} size={17} color={LAWAIH_TOKENS.textSubdued} />
                      <span>{s.label}</span>
                    </a>
                  ))}
                  <button
                    type="button"
                    onClick={async () => {
                      if (navigator.clipboard?.writeText) {
                        await navigator.clipboard.writeText(link).catch(() => {});
                        showToast('Clip link copied to clipboard');
                      }
                      setShareSheetClip(null);
                    }}
                    style={{
                      height: 38,
                      padding: '0 14px',
                      borderRadius: 8,
                      border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                      backgroundColor: 'transparent',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                    }}
                  >
                    <Ionicons name="link-outline" size={17} color={LAWAIH_TOKENS.textSubdued} />
                    <span>Copy Link</span>
                  </button>
                </>
              );
            })()}
          </div>
        </div>
      ) : null}

      {/* Overflow Three-Dot Menu (Branches cleanly on native_clip vs virtual_extract) */}
      {moreMenuClip ? (
        <div
          onClick={() => setMoreMenuClip(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: Z_INDEX.MODAL_CONTENT,
            backgroundColor: 'rgba(10, 11, 12, 0.72)',
            display: 'flex',
            alignItems: isDesktop ? 'center' : 'flex-end',
            justifyContent: 'center',
            padding: isDesktop ? 16 : 0,
          }}
        >
          <div
            role="menu"
            aria-label="Clip options"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: isDesktop ? 320 : '100%',
              borderRadius: isDesktop ? 12 : '18px 18px 0 0',
              backgroundColor: LAWAIH_TOKENS.bgFlyout,
              border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
              padding: 8,
              paddingBottom: isDesktop ? 8 : 'calc(16px + env(safe-area-inset-bottom, 0px))',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {[
              ...(moreMenuClip.clip_source !== 'native_clip'
                ? [
                    {
                      icon: 'play-circle-outline' as const,
                      label: 'Listen Full Track',
                      onPress: () => {
                        const c = moreMenuClip;
                        setMoreMenuClip(null);
                        handleConvertToFullTrack(c);
                      },
                    },
                    {
                      icon: 'images-outline' as const,
                      label: 'Backdrop Scene',
                      onPress: () => {
                        setMoreMenuClip(null);
                        setBackdropSheetOpen(true);
                      },
                    },
                    {
                      icon: 'share-social-outline' as const,
                      label:
                        exportState?.trackId === moreMenuClip.track_id
                          ? `Preparing (${Math.round((exportState.progress || 0) * 100)}%)`
                          : 'Share 9:16 Video',
                      onPress: () => {
                        const c = moreMenuClip;
                        setMoreMenuClip(null);
                        void runVirtualClipExport(c, 'share');
                      },
                    },
                    {
                      icon: 'download-outline' as const,
                      label:
                        exportState?.trackId === moreMenuClip.track_id
                          ? `Preparing (${Math.round((exportState.progress || 0) * 100)}%)`
                          : 'Download 9:16 Video',
                      onPress: () => {
                        const c = moreMenuClip;
                        setMoreMenuClip(null);
                        void runVirtualClipExport(c, 'download');
                      },
                    },
                    {
                      icon: 'add-circle-outline' as const,
                      label: 'Save to Playlist',
                      onPress: () => {
                        const c = moreMenuClip;
                        setMoreMenuClip(null);
                        setPlaylistPickerClip(c);
                      },
                    },
                  ]
                : []),
              {
                icon: 'link-outline' as const,
                label: 'Copy Link',
                onPress: async () => {
                  const link =
                    moreMenuClip.deep_link ||
                    `https://taffarus.com/clips/${encodeURIComponent(moreMenuClip.track_id)}`;
                  if (navigator.clipboard?.writeText) {
                    await navigator.clipboard.writeText(link).catch(() => {});
                    showToast('Clip link copied');
                  }
                  setMoreMenuClip(null);
                },
              },
              {
                icon: isCollectionItemSaved(
                  'save_for_later',
                  'clip',
                  moreMenuClip.clip_id || moreMenuClip.track_id
                )
                  ? ('bookmark' as const)
                  : ('bookmark-outline' as const),
                label: isCollectionItemSaved(
                  'save_for_later',
                  'clip',
                  moreMenuClip.clip_id || moreMenuClip.track_id
                )
                  ? 'Saved for Later'
                  : 'Save for Later',
                onPress: () => {
                  const clipKeyId = moreMenuClip.clip_id || moreMenuClip.track_id;
                  const wasSaved = isCollectionItemSaved('save_for_later', 'clip', clipKeyId);
                  toggleSaveCollectionItem('save_for_later', 'clip', clipKeyId, {
                    title: moreMenuClip.title,
                    subtitle: moreMenuClip.reciter_name,
                    cover_url: moreMenuClip.artwork_url || moreMenuClip.reciter_avatar_url || null,
                    track_id: moreMenuClip.track_id,
                  });
                  showToast(wasSaved ? 'Removed from Save for Later' : 'Saved for later');
                  setMoreMenuClip(null);
                },
              },
              {
                icon: isMuted ? ('volume-high-outline' as const) : ('volume-mute-outline' as const),
                label: isMuted ? 'Unmute' : 'Mute',
                onPress: () => {
                  if (isMuted) {
                    handleUnmuteTap();
                    showToast('Clip unmuted');
                  } else {
                    setIsMuted(true);
                    showToast('Clip muted');
                  }
                  setMoreMenuClip(null);
                },
              },
              {
                icon: 'thumbs-down-outline' as const,
                label: 'Not Interested',
                onPress: () => handleDislikeOrNotInterested(moreMenuClip),
              },
              ...(onNavigate
                ? [
                    {
                      icon: 'person-outline' as const,
                      label: 'Go to Creator Profile',
                      onPress: () => {
                        const slug =
                          moreMenuClip.reciter_slug || slugifyLabel(moreMenuClip.reciter_name || 'scholar');
                        setMoreMenuClip(null);
                        onClose?.();
                        onNavigate(`/scholar/${encodeURIComponent(slug)}`);
                      },
                    },
                  ]
                : []),
              {
                icon: 'flag-outline' as const,
                label: 'Report',
                onPress: () => {
                  const tr = lamhatClipToTrack(moreMenuClip);
                  setMoreMenuClip(null);
                  openReportModal(tr);
                },
              },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                onClick={item.onPress}
                style={{
                  height: 38,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: 'none',
                  backgroundColor: 'transparent',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 10,
                  textAlign: 'left',
                }}
              >
                <Ionicons name={item.icon} size={17} color={LAWAIH_TOKENS.textSubdued} />
                <span>{item.label}</span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Add-to-Playlist Modal */}
      {playlistPickerClip ? (
        <div
          onClick={() => setPlaylistPickerClip(null)}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: Z_INDEX.MODAL_CONTENT,
            backgroundColor: 'rgba(10, 11, 12, 0.76)',
            display: 'flex',
            alignItems: isDesktop ? 'center' : 'flex-end',
            justifyContent: 'center',
            padding: isDesktop ? 16 : 0,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: '100%',
              maxWidth: isDesktop ? 380 : '100%',
              borderRadius: isDesktop ? 14 : '18px 18px 0 0',
              backgroundColor: ENCORE.bgCardSolid,
              border: '1px solid rgba(255,255,255,0.1)',
              padding: 18,
              paddingBottom: isDesktop ? 18 : 'calc(18px + env(safe-area-inset-bottom, 0px))',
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
                aria-label="Close playlist modal"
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
                const pl = await createPlaylist('Saved from Clips');
                await addTrackToPlaylist(pl.id, playlistPickerClip.track_id);
                showToast('Added to "Saved from Clips"');
                setPlaylistPickerClip(null);
              }}
              style={{
                height: 40,
                borderRadius: 8,
                border: '1px solid rgba(52, 136, 136,0.45)',
                backgroundColor: 'rgba(52, 136, 136,0.15)',
                color: '#6FB3B3',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              + Create &quot;Saved from Clips&quot;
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
    backgroundColor: '#0A0B0C',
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
    backgroundColor: '#141416',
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
    color: '#8E9696',
    fontSize: 14,
  },
  fullBtn: {
    marginTop: 8,
    height: 46,
    borderRadius: 999,
    backgroundColor: '#348888',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  fullBtnText: {
    color: '#FFFFFF',
    fontWeight: '800',
    fontSize: 15,
  },
});
