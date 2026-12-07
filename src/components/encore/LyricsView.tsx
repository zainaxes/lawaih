import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE, formatDuration, formatPosition, Z_INDEX } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { mediaEngine } from '../../services/mediaEngine';
import {
  fetchSyncedLyrics,
  getCachedLyricsSync,
  LyricsPayload,
  SyncedLyricLine,
  SyncedWord,
} from '../../services/lyricsService';
import { Track } from '../../types/catalog';
import { SmartArtwork } from '../SmartArtwork';
import {
  buildDeepClipLink,
  downloadOrShareCardPng,
  generateQuoteShareCard,
  ShareCardAspect,
} from '../../services/shareCardGenerator';
import { LAWAIH_TOKENS } from '../../theme/tokens';
import { Z_LOCAL } from '../../theme/zIndex';

// Curated WCAG AA mid-dark tones (guaranteed >= 7:1 contrast with #FFFFFF)
const LYRICS_CANVAS_PALETTE = [
  '#14532D',
  '#114B5F',
  '#5B1A26',
  '#1D3557',
  '#3B285C',
  '#4A3319',
  '#1B4332',
];

function pickDeterministicCanvasColor(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return LYRICS_CANVAS_PALETTE[h % LYRICS_CANVAS_PALETTE.length];
}

/**
 * Extracts a calm, WCAG AA darkened dominant color from cover art via an offscreen canvas.
 * Falls back cleanly to a deterministic curated tone if image isn't CORS-readable.
 */
function useDominantLyricsColor(track: Track | null): string {
  const seed = `${track?.title || 'lawaih'}-${track?.reciter?.name || ''}`;
  const fallback = useMemo(() => pickDeterministicCanvasColor(seed), [seed]);
  const [color, setColor] = useState<string>(fallback);

  useEffect(() => {
    setColor(fallback);
    if (Platform.OS !== 'web' || typeof window === 'undefined' || !track) return;
    const rawArt = track.cover_url || track.reciter?.avatar_url;
    if (!rawArt) return;
    const proxied =
      rawArt.startsWith('http://') || rawArt.startsWith('https://')
        ? `/api/img?url=${encodeURIComponent(rawArt)}`
        : rawArt;

    let cancelled = false;
    const img = new window.Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      if (cancelled) return;
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 24;
        canvas.height = 24;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.drawImage(img, 0, 0, 24, 24);
        const data = ctx.getImageData(0, 0, 24, 24).data;
        let r = 0;
        let g = 0;
        let b = 0;
        let count = 0;
        for (let i = 0; i < data.length; i += 4) {
          const pr = data[i];
          const pg = data[i + 1];
          const pb = data[i + 2];
          // Skip near-black and near-white extremes
          const lum = 0.299 * pr + 0.587 * pg + 0.114 * pb;
          if (lum > 24 && lum < 235) {
            r += pr;
            g += pg;
            b += pb;
            count += 1;
          }
        }
        if (count < 12) return;
        r /= count;
        g /= count;
        b /= count;
        // Darken into calm mid-dark Spotify lyrics range (luminance ~34–58) for guaranteed WCAG AA contrast with #FFFFFF
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const targetLum = 48;
        const scale = lum > 0 ? Math.min(0.75, targetLum / lum) : 0.4;
        const dr = Math.max(16, Math.min(115, Math.round(r * scale)));
        const dg = Math.max(18, Math.min(115, Math.round(g * scale)));
        const db = Math.max(20, Math.min(120, Math.round(b * scale)));
        const hex = `#${[dr, dg, db].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
        setColor(hex);
      } catch {
        // Keep deterministic fallback
      }
    };
    img.src = proxied;
    return () => {
      cancelled = true;
    };
  }, [track?.id, track?.cover_url, track?.reciter?.avatar_url, fallback]);

  return color;
}

/**
 * O(log N) binary search returning the active index where `startMs <= currentMs <= endMs`,
 * or the most recently started item when between pauses.
 */
function binarySearchActiveLine(lines: SyncedLyricLine[], currentMs: number): number {
  const n = lines.length;
  if (n === 0) return -1;
  let lo = 0;
  let hi = n - 1;
  let candidate = -1;

  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const item = lines[mid];
    const s = item.startMs ?? Math.round(item.start * 1000);
    const e = item.endMs ?? Math.round(item.end * 1000);
    if (currentMs >= s && currentMs <= e) {
      return mid;
    }
    if (currentMs < s) {
      hi = mid - 1;
    } else {
      candidate = mid;
      lo = mid + 1;
    }
  }
  return candidate;
}

/**
 * O(log N) binary search for the exact spoken word (`startMs <= currentMs <= endMs`).
 */
function binarySearchActiveWord(words: SyncedWord[] | undefined, currentMs: number): number {
  if (!words || words.length === 0) return -1;
  let lo = 0;
  let hi = words.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const w = words[mid];
    const s = w.startMs ?? Math.round(w.start * 1000);
    const e = w.endMs ?? Math.round(w.end * 1000);
    if (currentMs >= s && currentMs <= e) {
      return mid;
    }
    if (currentMs < s) {
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  return -1;
}

/**
 * Shared hook that reads preloaded/IndexedDB synced lyrics (< 10ms reopen)
 * and tracks `audio.currentTime * 1000` at 60fps via `requestAnimationFrame`
 * with O(log N) binary search for active ayah + exact spoken Arabic word.
 */
export function useSyncedLyricsEngine(track: Track | null, active: boolean) {
  const initialCached = track ? getCachedLyricsSync(track.id) : null;
  const [payload, setPayload] = useState<LyricsPayload | null>(initialCached);
  const [loading, setLoading] = useState<boolean>(Boolean(track && active && !initialCached));
  const [currentTimeMs, setCurrentTimeMs] = useState<number>(() =>
    Math.round(mediaEngine.getPreciseCurrentTimeMs())
  );

  useEffect(() => {
    if (!track || !active) return;
    let cancelled = false;
    let pollTimer: any = null;

    // Instant synchronous render if background preload already cached this Surah
    const memHit = getCachedLyricsSync(track.id);
    if (memHit) {
      setPayload(memHit);
      setLoading(false);
      return;
    }

    const load = async (isPoll = false) => {
      if (!isPoll) setLoading(true);
      try {
        const res = await fetchSyncedLyrics(track, track.duration_sec || 0);
        if (cancelled) return;
        setPayload(res);
        setLoading(false);
        if (res.status === 'generating') {
          pollTimer = setTimeout(() => load(true), 2000);
        }
      } catch {
        if (!cancelled) {
          setPayload({ source: 'r2_whisper', status: 'unavailable', is_rtl: false, lines: [] });
          setLoading(false);
        }
      }
    };

    load(false);
    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [track?.id, active]);

  // 60fps requestAnimationFrame loop reading `audio.currentTime * 1000` directly
  useEffect(() => {
    if (!active || Platform.OS !== 'web' || typeof window === 'undefined') return;
    let rafId = 0;
    let lastReportedMs = -1;
    const tick = () => {
      const nowMs = Math.round(mediaEngine.getPreciseCurrentTimeMs());
      // Update whenever time advances by >= 16ms (~60fps) for ultra-fluid word illumination
      if (Math.abs(nowMs - lastReportedMs) >= 16) {
        lastReportedMs = nowMs;
        setCurrentTimeMs(nowMs);
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [active, track?.id]);

  const activeLineIndex = useMemo(() => {
    const lines = payload?.lines || [];
    return binarySearchActiveLine(lines, currentTimeMs);
  }, [payload?.lines, currentTimeMs]);

  const activeWordIndex = useMemo(() => {
    if (activeLineIndex < 0) return -1;
    const line = payload?.lines?.[activeLineIndex];
    return binarySearchActiveWord(line?.words, currentTimeMs);
  }, [payload?.lines, activeLineIndex, currentTimeMs]);

  return {
    payload,
    loading,
    currentTimeMs,
    currentTimeSec: currentTimeMs / 1000,
    activeLineIndex,
    activeWordIndex,
  };
}

/**
 * Generates a crisp Spotify-style PNG quote card from 1–4 selected lines and downloads/shares it.
 */
async function exportSpotifyQuotePng(
  track: Track,
  selectedLines: SyncedLyricLine[],
  bgColor: string,
  isRtl: boolean,
  showTranslation: boolean,
  lang: 'ur' | 'en'
): Promise<boolean> {
  if (typeof document === 'undefined' || selectedLines.length === 0) return false;
  const W = 1080;
  const H = 1350;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) return false;

  // Solid calm mid-dark Spotify quote card canvas
  const grad = ctx.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, bgColor);
  grad.addColorStop(1, '#0F0F0F');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Subtle card frame
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 2;
  ctx.strokeRect(48, 48, W - 96, H - 96);

  // Top header: Track + Scholar
  ctx.fillStyle = 'rgba(255,255,255,0.72)';
  ctx.font = '600 28px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'left';
  ctx.fillText(track.reciter?.name || 'Lawaih', 96, 140);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 38px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(track.title.slice(0, 48), 96, 194);

  // Quote body
  const wrapText = (text: string, maxW: number, font: string) => {
    ctx.font = font;
    const words = text.split(/\s+/);
    const out: string[] = [];
    let current = '';
    for (const w of words) {
      const test = current ? `${current} ${w}` : w;
      if (ctx.measureText(test).width > maxW && current) {
        out.push(current);
        current = w;
      } else {
        current = test;
      }
    }
    if (current) out.push(current);
    return out;
  };

  let y = 320;
  const maxWidth = W - 192;
  ctx.direction = isRtl ? 'rtl' : 'ltr';
  ctx.textAlign = isRtl ? 'right' : 'left';
  const xPos = isRtl ? W - 96 : 96;

  for (const line of selectedLines.slice(0, 4)) {
    const mainFont = isRtl
      ? '700 46px "Amiri Quran", "Scheherazade New", "Noto Naskh Arabic", "Noto Nastaliq Urdu", serif'
      : '800 44px "Plus Jakarta Sans", sans-serif';
    const wrapped = wrapText(line.text, maxWidth, mainFont);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = mainFont;
    for (const row of wrapped) {
      if (y > H - 220) break;
      ctx.fillText(row, xPos, y);
      y += isRtl ? 78 : 62;
    }

    if (showTranslation) {
      const trans = lang === 'en' ? line.translationEn || line.translation : line.translation || line.translationEn;
      if (trans && y < H - 190) {
        const transFont = '500 26px "Plus Jakarta Sans", "Noto Naskh Arabic", sans-serif';
        const transWrapped = wrapText(trans, maxWidth, transFont);
        ctx.fillStyle = 'rgba(255,255,255,0.78)';
        ctx.font = transFont;
        for (const tRow of transWrapped.slice(0, 3)) {
          if (y > H - 170) break;
          ctx.fillText(tRow, xPos, y);
          y += 40;
        }
      }
    }
    y += 28;
  }

  // Footer brand stamp
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = LAWAIH_TOKENS.accentPrimary;
  ctx.font = '800 30px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('LAWAIH', 96, H - 96);

  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('lawaih.zainaxes.com · 100% Free & Ad-Free', W - 96, H - 96);

  const blob: Blob | null = await new Promise((resolve) =>
    canvas.toBlob((b) => resolve(b), 'image/png')
  );
  if (!blob) return false;

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `lawaih-quote-${track.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40)}.png`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 3000);
  return true;
}

interface LyricsViewProps {
  compactMobileFullscreen?: boolean;
  onClose?: () => void;
}

/**
 * Exact 1:1 Spotify Lyrics View (Desktop Main Stage & Mobile Fullscreen)
 */
export const LyricsView: React.FC<LyricsViewProps> = ({
  compactMobileFullscreen = false,
  onClose,
}) => {
  const { playback, seekTo, togglePlayPause, showToast } = useLawaih();
  const track = playback.currentTrack;

  const bgColor = useDominantLyricsColor(track);
  const {
    payload,
    loading,
    currentTimeMs,
    currentTimeSec,
    activeLineIndex,
    activeWordIndex,
  } = useSyncedLyricsEngine(track, Boolean(track));

  const MUSHAF_LANG_KEY = 'lawaih_mushaf_lang_v1';
  const [mushafPref, setMushafPref] = useState<'ur' | 'en' | 'both' | 'off'>(() => {
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        const saved = window.localStorage.getItem(MUSHAF_LANG_KEY);
        if (saved === 'ur' || saved === 'en' || saved === 'both' || saved === 'off') {
          return saved;
        }
      }
    } catch {}
    return 'ur';
  });
  const showTranslation = mushafPref !== 'off';
  const quranTranslationMode: 'ur' | 'en' | 'both' = mushafPref === 'off' ? 'ur' : mushafPref;
  const setMushafLangPreference = useCallback((next: 'ur' | 'en' | 'both' | 'off') => {
    setMushafPref(next);
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        window.localStorage.setItem(MUSHAF_LANG_KEY, next);
      }
    } catch {}
  }, []);
  const [nonQuranLangMode, setNonQuranLangMode] = useState<'original' | 'en' | 'ar' | 'hi'>('original');
  const [shareMode, setShareMode] = useState<boolean>(false);
  const [shareAspect, setShareAspect] = useState<ShareCardAspect>('story');
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [exportingQuote, setExportingQuote] = useState<boolean>(false);
  const [manualScrollPaused, setManualScrollPaused] = useState<boolean>(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const manualPauseTimerRef = useRef<any>(null);
  const isAutoScrollingRef = useRef<boolean>(false);
  const lastScrolledIdxRef = useRef<number>(-1);

  useEffect(() => {
    setShareMode(false);
    setSelectedIndices([]);
    setManualScrollPaused(false);
    setNonQuranLangMode('original');
    lastScrolledIdxRef.current = -1;
  }, [track?.id]);

  // Smart auto-scroll active line to vertical center unless user manually scrolled
  useEffect(() => {
    if (
      manualScrollPaused ||
      shareMode ||
      activeLineIndex < 0 ||
      activeLineIndex === lastScrolledIdxRef.current
    ) {
      return;
    }
    const targetEl = lineRefs.current[activeLineIndex];
    if (!targetEl) return;
    lastScrolledIdxRef.current = activeLineIndex;
    isAutoScrollingRef.current = true;
    targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const t = setTimeout(() => {
      isAutoScrollingRef.current = false;
    }, 550);
    return () => clearTimeout(t);
  }, [activeLineIndex, manualScrollPaused, shareMode]);

  const handleManualScrollIntent = useCallback(() => {
    if (isAutoScrollingRef.current) return;
    setManualScrollPaused(true);
    if (manualPauseTimerRef.current) clearTimeout(manualPauseTimerRef.current);
    manualPauseTimerRef.current = setTimeout(() => {
      setManualScrollPaused(false);
    }, 5000);
  }, []);

  const handleSyncToAudio = useCallback(() => {
    if (manualPauseTimerRef.current) clearTimeout(manualPauseTimerRef.current);
    setManualScrollPaused(false);
    const targetEl = lineRefs.current[activeLineIndex];
    if (targetEl) {
      isAutoScrollingRef.current = true;
      targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      setTimeout(() => {
        isAutoScrollingRef.current = false;
      }, 550);
    }
  }, [activeLineIndex]);

  const handleLineClick = useCallback(
    (line: SyncedLyricLine, idx: number) => {
      if (shareMode) {
        setSelectedIndices((prev) => {
          if (prev.includes(idx)) return prev.filter((i) => i !== idx);
          if (prev.length >= 4) {
            showToast('Select up to 4 lines for your quote card');
            return prev;
          }
          return [...prev, idx].sort((a, b) => a - b);
        });
        return;
      }
      if (manualPauseTimerRef.current) clearTimeout(manualPauseTimerRef.current);
      setManualScrollPaused(false);
      const targetMs = line.startMs ?? Math.round((line.start || 0) * 1000);
      seekTo(targetMs);
      if (!playback.isPlaying) {
        mediaEngine.play();
      }
    },
    [shareMode, seekTo, playback.isPlaying, showToast]
  );

  const handleExportQuote = async () => {
    if (!track || !payload) return;
    const chosen =
      selectedIndices.length > 0
        ? selectedIndices.map((i) => payload.lines[i]).filter(Boolean)
        : payload.lines.slice(Math.max(0, activeLineIndex), Math.max(0, activeLineIndex) + 2);
    if (chosen.length === 0) return;
    setExportingQuote(true);
    try {
      const startSec = Math.max(0, Math.floor(chosen[0].start || 0));
      const lang = quranTranslationMode === 'en' ? 'en' : 'ur';
      const arabicText = payload.is_rtl ? chosen.map((l) => l.text).join(' ') : undefined;
      const translationText = showTranslation
        ? chosen
            .map((l) => (lang === 'en' ? l.translationEn || l.translation : l.translation || l.translationEn))
            .filter(Boolean)
            .join(' ')
        : undefined;
      const quoteLines = !payload.is_rtl ? chosen.map((l) => l.text) : undefined;
      const surahRef = track.surah_number
        ? `Surah ${track.surah_number}${chosen[0].ayahNumber ? ` · Ayah ${chosen[0].ayahNumber}` : ''}`
        : `${track.category?.name || 'Lawaih'} · ${formatDuration(startSec)}`;

      const { dataUrl, blob, deepLink } = await generateQuoteShareCard({
        arabicText,
        translationText,
        quoteLines,
        title: track.title,
        subtitle: track.reciter?.name || 'Verified Ahl-us-Sunnah Scholar',
        surahOrReference: surahRef,
        artworkUrl: track.cover_url || track.reciter?.avatar_url || null,
        trackId: track.id,
        startSec,
        aspect: shareAspect,
      });

      const outcome = await downloadOrShareCardPng(
        dataUrl,
        blob,
        `lawaih-${shareAspect}-${track.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}.png`,
        `${track.title} — ${track.reciter?.name || 'Lawaih'} (${deepLink})`,
        deepLink
      );
      if (typeof navigator !== 'undefined' && navigator.clipboard) {
        navigator.clipboard.writeText(deepLink).catch(() => {});
      }
      showToast(
        outcome === 'shared'
          ? 'Quote card shared & deep clip link copied'
          : 'Quote card PNG saved & deep link copied'
      );
      setShareMode(false);
      setSelectedIndices([]);
    } catch {
      // Fallback to legacy canvas if needed
      const ok = await exportSpotifyQuotePng(
        track,
        chosen,
        bgColor,
        payload.is_rtl,
        showTranslation,
        quranTranslationMode === 'en' ? 'en' : 'ur'
      );
      if (ok) {
        showToast('Quote card PNG downloaded');
        setShareMode(false);
        setSelectedIndices([]);
      }
    } finally {
      setExportingQuote(false);
    }
  };

  if (Platform.OS !== 'web') return null;
  if (!track) {
    return (
      <div
        style={{
          height: '100%',
          backgroundColor: ENCORE.bgBase,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: ENCORE.textSecondary,
          fontSize: 15,
        }}
      >
        Play a recitation, naat, or bayan to open Synced Lyrics
      </div>
    );
  }

  const lines = payload?.lines || [];
  const isRtl = Boolean(payload?.is_rtl);
  const isQuranPayload = payload?.source === 'quran_api' || payload?.source === 'quran_verses';
  const hasTranslation = lines.some((l) => Boolean(l.translation || l.translationEn));
  const hasBothTranslations = lines.some((l) => Boolean(l.translation && l.translationEn));
  const hasNonQuranTranslations =
    !isQuranPayload &&
    lines.some((l) => Boolean(l.translations?.en || l.translations?.ar || l.translations?.hi));
  const isGenerating = loading || payload?.status === 'generating';

  const durationSec =
    playback.durationMillis > 0
      ? playback.durationMillis / 1000
      : track.duration_sec || 0;
  const progressRatio =
    durationSec > 0 ? Math.max(0, Math.min(1, currentTimeSec / durationSec)) : 0;

  return (
    <div
      style={{
        position: compactMobileFullscreen ? 'fixed' : 'relative',
        inset: compactMobileFullscreen ? 0 : undefined,
        height: compactMobileFullscreen ? '100dvh' : '100%',
        width: '100%',
        zIndex: compactMobileFullscreen ? Z_INDEX.DRAWER_PANEL : Z_INDEX.BASE,
        backgroundColor: bgColor,
        transition: 'background-color 350ms ease',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        paddingTop: compactMobileFullscreen ? 'var(--sat)' : 0,
        paddingBottom: compactMobileFullscreen ? 'var(--sab)' : 0,
      }}
    >
      {/* Top Bar: Mobile Track Header OR Desktop Floating Utility Pills */}
      <div
        style={{
          position: 'relative',
          zIndex: Z_LOCAL.CONTENT,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          padding: compactMobileFullscreen ? '12px 16px' : '16px 24px 0',
          flexShrink: 0,
        }}
      >
        {compactMobileFullscreen ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
            <button
              type="button"
              aria-label="Close fullscreen lyrics"
              onClick={onClose}
              style={{
                minWidth: 44,
                minHeight: 44,
                borderRadius: 9999,
                backgroundColor: 'rgba(0,0,0,0.35)',
                border: 'none',
                color: LAWAIH_TOKENS.textPrimary,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                flexShrink: 0,
              }}
            >
              <Ionicons name="chevron-down" size={22} color="#FFFFFF" />
            </button>
            <SmartArtwork
              uri={track.cover_url}
              title={track.title}
              subtitle={track.reciter?.name}
              size={36}
              borderRadius={4}
            />
            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                dir="auto"
                style={{
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 14,
                  fontWeight: 700,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {track.title}
              </div>
              <div
                style={{
                  color: 'rgba(255,255,255,0.75)',
                  fontSize: 12,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {track.reciter?.name || 'Lawaih'}
              </div>
            </div>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <span
              style={{
                color: 'rgba(255,255,255,0.92)',
                fontSize: 13,
                fontWeight: 700,
                whiteSpace: 'nowrap',
              }}
            >
              {isQuranPayload
                ? payload?.isQuranFollowAlong
                  ? 'Verified Quran Text — Kanz-ul-Iman'
                  : 'Synced Mushaf · Kanz-ul-Iman'
                : payload?.source === 'track_lyrics'
                ? payload.poetName
                  ? `Verified Kalam · ${payload.poetName}`
                  : 'Verified Kalam & Lyrics'
                : 'Synced Lyrics'}
            </span>
          </div>
        )}

        {/* Top-Right Utility Controls (rgba(0,0,0,0.35), height 32px, pill) */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0, flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          {isQuranPayload && hasTranslation ? (
            <div
              role="group"
              aria-label="Kanz-ul-Iman translation language"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                backgroundColor: 'rgba(0,0,0,0.38)',
                borderRadius: 9999,
                padding: 2,
                gap: 2,
              }}
            >
              {(['ur', 'en', 'both'] as const).map((mode) => {
                const active = showTranslation && quranTranslationMode === mode;
                const label = mode === 'ur' ? 'Urdu' : mode === 'en' ? 'English' : 'Both';
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setMushafLangPreference(mode)}
                    style={{
                      height: 28,
                      padding: '0 11px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: active ? '#FFFFFF' : 'transparent',
                      color: active ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => setMushafLangPreference(showTranslation ? 'off' : 'ur')}
                style={{
                  height: 28,
                  padding: '0 10px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: !showTranslation ? '#FFFFFF' : 'transparent',
                  color: !showTranslation ? LAWAIH_TOKENS.bgVoid : 'rgba(255,255,255,0.78)',
                  fontSize: 11.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                }}
              >
                Off
              </button>
            </div>
          ) : null}

          {!isQuranPayload && hasNonQuranTranslations ? (
            <div
              role="group"
              aria-label="Lyrics translation language"
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                backgroundColor: 'rgba(0,0,0,0.38)',
                borderRadius: 9999,
                padding: 2,
                gap: 2,
              }}
            >
              {(
                [
                  ['original', 'Original'],
                  ['en', 'English'],
                  ['ar', 'Arabic'],
                  ['hi', 'Hindi'],
                ] as const
              ).map(([mode, label]) => {
                const active = nonQuranLangMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setNonQuranLangMode(mode)}
                    style={{
                      height: 28,
                      padding: '0 10px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: active ? '#FFFFFF' : 'transparent',
                      color: active ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: 'pointer',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
          ) : null}

          {!isQuranPayload && !hasNonQuranTranslations && hasTranslation ? (
            <button
              type="button"
              onClick={() => setMushafLangPreference(showTranslation ? 'off' : 'ur')}
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: showTranslation ? 'rgba(255,255,255,0.2)' : 'rgba(0,0,0,0.35)',
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Translation: {showTranslation ? 'ON' : 'OFF'}
            </button>
          ) : null}
          {void hasBothTranslations}

          {lines.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                let copyText = '';
                let toastMsg = 'Text copied to clipboard';
                if (isQuranPayload) {
                  const surahNum = payload?.surahNumber || track.surah_number;
                  const formatAyah = (l: SyncedLyricLine, i: number) => {
                    const ayahNum = l.ayahNumber || i + 1;
                    const ref = surahNum ? `Surah ${surahNum}:${ayahNum}` : `Ayah ${ayahNum}`;
                    const parts: string[] = [l.text.trim()];
                    if (showTranslation) {
                      const ur = l.translations?.ur || l.translation || '';
                      const en = l.translations?.en || l.translationEn || '';
                      if ((quranTranslationMode === 'ur' || quranTranslationMode === 'both') && ur) {
                        parts.push(ur.trim());
                      }
                      if ((quranTranslationMode === 'en' || quranTranslationMode === 'both') && en) {
                        parts.push(en.trim());
                      }
                    }
                    parts.push(`— ${ref} (${track.title})`);
                    return parts.join('\n');
                  };
                  if (activeLineIndex >= 0 && lines[activeLineIndex] && (playback.isPlaying || currentTimeSec > 0)) {
                    copyText = formatAyah(lines[activeLineIndex], activeLineIndex);
                    toastMsg = 'Ayah, translation & reference copied';
                  } else {
                    copyText = lines.map((l, i) => formatAyah(l, i)).join('\n\n');
                    toastMsg = 'Surah text & references copied';
                  }
                } else {
                  const body = lines.map((l) => l.text).join('\n');
                  copyText = `${body}\n\n— ${track.title}${track.reciter?.name ? ` (${track.reciter.name})` : ''}`;
                  toastMsg = 'Transcript copied to clipboard';
                }
                if (typeof navigator !== 'undefined' && navigator.clipboard) {
                  navigator.clipboard.writeText(copyText).catch(() => {});
                  showToast(toastMsg);
                }
              }}
              style={{
                height: 32,
                padding: '0 12px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: 'rgba(0,0,0,0.42)',
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                whiteSpace: 'nowrap',
              }}
            >
              <Ionicons name="copy-outline" size={14} color="#FFFFFF" />
              <span>Copy</span>
            </button>
          ) : null}

          {lines.length > 0 ? (
            <button
              type="button"
              onClick={() => {
                if (shareMode) {
                  setShareMode(false);
                  setSelectedIndices([]);
                } else {
                  setShareMode(true);
                  setSelectedIndices(activeLineIndex >= 0 ? [activeLineIndex] : [0]);
                }
              }}
              style={{
                height: 32,
                padding: '0 14px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: shareMode ? '#FFFFFF' : 'rgba(0,0,0,0.42)',
                color: shareMode ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                whiteSpace: 'nowrap',
              }}
            >
              <Ionicons
                name="share-outline"
                size={14}
                color={shareMode ? LAWAIH_TOKENS.bgVoid : '#FFFFFF'}
              />
              <span>{shareMode ? 'Cancel' : 'Share Quote'}</span>
            </button>
          ) : null}
        </div>
      </div>

      {/* Scrollable Lyrics Column with Smooth Top/Bottom Fade Mask */}
      <div
        ref={scrollContainerRef}
        onWheel={handleManualScrollIntent}
        onTouchMove={handleManualScrollIntent}
        onScroll={handleManualScrollIntent}
        style={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          WebkitMaskImage:
            'linear-gradient(to bottom, transparent 0%, black 12%, black 85%, transparent 100%)',
          maskImage:
            'linear-gradient(to bottom, transparent 0%, black 12%, black 85%, transparent 100%)',
        }}
      >
        <div
          style={{
            maxWidth: 840,
            margin: '0 auto',
            padding: compactMobileFullscreen ? '36px 22px 140px' : '64px 48px 160px',
          }}
        >
          {isGenerating ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
              <div
                style={{
                  color: 'rgba(255,255,255,0.78)',
                  fontSize: 14,
                  fontWeight: 600,
                  marginBottom: 8,
                }}
              >
                {payload?.status === 'generating'
                  ? 'Syncing word-level timestamps...'
                  : 'Loading synced lyrics...'}
              </div>
              {[72, 88, 64, 92, 58, 84, 70].map((w, idx) => (
                <div
                  key={idx}
                  className="encore-skeleton"
                  style={{
                    height: 32,
                    width: `${w}%`,
                    borderRadius: 6,
                    backgroundColor: 'rgba(255,255,255,0.16)',
                  }}
                />
              ))}
            </div>
          ) : lines.length === 0 ? (
            <div style={{ paddingTop: 48, textAlign: 'center' }}>
              <div
                style={{
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 26,
                  fontWeight: 700,
                  letterSpacing: '-0.02em',
                }}
              >
                Synced lyrics are not available for this recording yet
              </div>
              <div
                style={{
                  color: 'rgba(255,255,255,0.72)',
                  fontSize: 15,
                  marginTop: 12,
                  lineHeight: 1.6,
                }}
              >
                Quran Tilawat displays verified Uthmani script with Kanz-ul-Iman translation, and non-Quran kalam appears once human-verified.
              </div>
            </div>
          ) : (
            lines.map((line, idx) => {
              const isStatic = Boolean(payload?.isStaticKalam);
              const isPassed = !isStatic && currentTimeSec > line.end;
              const isActive =
                isStatic ||
                (currentTimeSec >= line.start && currentTimeSec <= line.end) ||
                idx === activeLineIndex;
              const isSelected = selectedIndices.includes(idx);

              // WCAG 2.2 AA contrast (>= 4.5:1 against darkened mid-dark lyrics canvas)
              const baseColor = isActive
                ? '#FFFFFF'
                : isPassed
                ? 'rgba(255, 255, 255, 0.78)'
                : 'rgba(255, 255, 255, 0.72)';

              const isUrduKalam =
                !isQuranPayload &&
                (payload?.language === 'ur' ||
                  (payload?.source === 'track_lyrics' && isRtl && payload?.language !== 'ar'));
              const isQuranArabic = isQuranPayload || (isRtl && !isUrduKalam);
              const lineLang = isQuranPayload ? 'ar' : payload?.language || (isRtl ? 'ar' : 'en');

              const urduKanzText = line.translations?.ur || line.translation || '';
              const englishKanzText = line.translations?.en || line.translationEn || '';
              const nonQuranAltText =
                !isQuranPayload && nonQuranLangMode !== 'original'
                  ? line.translations?.[nonQuranLangMode] || ''
                  : '';

              return (
                <div
                  key={`${idx}-${line.start}`}
                  ref={(el) => {
                    lineRefs.current[idx] = el;
                  }}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleLineClick(line, idx)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      handleLineClick(line, idx);
                    }
                  }}
                  dir={isQuranArabic || isUrduKalam ? 'rtl' : 'auto'}
                  lang={lineLang}
                  style={{
                    textAlign: isQuranArabic || isUrduKalam ? 'right' : 'start',
                    unicodeBidi: isQuranArabic || isUrduKalam ? undefined : 'plaintext',
                    fontFamily: isUrduKalam
                      ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                      : isQuranArabic
                      ? "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif"
                      : ENCORE.fontSans,
                    fontSize: compactMobileFullscreen
                      ? isRtl
                        ? 24
                        : 23
                      : isUrduKalam
                      ? 'clamp(22px, 2.8vw, 32px)'
                      : isRtl
                      ? 'clamp(26px, 3.2vw, 38px)'
                      : 'clamp(24px, 3vw, 36px)',
                    // Amiri Quran & Noto Nastaliq Urdu render authentically at weight 400 — never faux-bold
                    fontWeight: isQuranArabic ? 400 : isUrduKalam ? 400 : 700,
                    lineHeight: isUrduKalam ? 2.35 : isQuranArabic ? 2.1 : 1.5,
                    letterSpacing: isRtl ? 0 : '-0.02em',
                    marginBottom: isUrduKalam ? 28 : 26,
                    paddingTop: isUrduKalam ? 8 : 3,
                    paddingBottom: isUrduKalam ? 8 : 3,
                    color: baseColor,
                    cursor: 'pointer',
                    userSelect: 'text',
                    transition: 'color 180ms ease, opacity 180ms ease, background-color 180ms ease',
                    borderRadius: 8,
                    paddingLeft: shareMode ? 14 : 0,
                    paddingRight: shareMode ? 14 : 0,
                    backgroundColor:
                      shareMode && isSelected ? 'rgba(0, 0, 0, 0.36)' : 'transparent',
                    outline:
                      shareMode && isSelected ? '1px solid rgba(255,255,255,0.55)' : 'none',
                  }}
                  onMouseEnter={(e) => {
                    if (!isActive) e.currentTarget.style.color = '#FFFFFF';
                  }}
                  onMouseLeave={(e) => {
                    if (!isActive) e.currentTarget.style.color = baseColor;
                  }}
                >
                  {/* 60fps Word-by-Word illumination on the active ayah/line */}
                  {isActive && !isStatic && Array.isArray(line.words) && line.words.length > 0 ? (
                    <span>
                      {line.words.map((w, wi) => {
                        const wStartMs = w.startMs ?? Math.round(w.start * 1000);
                        const isCurrentWord = wi === activeWordIndex;
                        const isSpoken = currentTimeMs >= wStartMs;
                        return (
                          <span
                            key={wi}
                            onClick={(e) => {
                              if (shareMode) return;
                              e.stopPropagation();
                              if (manualPauseTimerRef.current) clearTimeout(manualPauseTimerRef.current);
                              setManualScrollPaused(false);
                              seekTo(wStartMs);
                              if (!playback.isPlaying) {
                                mediaEngine.play();
                              }
                            }}
                            style={{
                              color: isCurrentWord
                                ? ENCORE.accentGreen
                                : isSpoken
                                ? '#FFFFFF'
                                : 'rgba(255, 255, 255, 0.72)',
                              fontWeight: isQuranArabic || isUrduKalam ? 400 : isCurrentWord ? 800 : 700,
                              textShadow: isCurrentWord
                                ? '0 0 18px rgba(52, 136, 136, 0.35)'
                                : 'none',
                              transition: 'color 90ms linear',
                              display: 'inline',
                            }}
                          >
                            {w.word}
                            {wi < line.words!.length - 1 ? ' ' : ''}
                          </span>
                        );
                      })}
                    </span>
                  ) : (
                    <span>{line.text}</span>
                  )}

                  {/* QURAN TRANSLATIONS: Kanz-ul-Iman Urdu (Noto Nastaliq Urdu 400) & English (Plus Jakarta Sans) */}
                  {isQuranPayload && showTranslation && (quranTranslationMode === 'ur' || quranTranslationMode === 'both') && urduKanzText ? (
                    <div
                      dir="rtl"
                      lang="ur"
                      style={{
                        textAlign: 'right',
                        fontFamily: "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif",
                        fontSize: compactMobileFullscreen ? 16 : 18,
                        fontWeight: 400,
                        lineHeight: 2.3,
                        letterSpacing: 0,
                        paddingTop: 4,
                        paddingBottom: 4,
                        color: isActive
                          ? 'rgba(255, 255, 255, 0.92)'
                          : 'rgba(255, 255, 255, 0.72)',
                        marginTop: 8,
                      }}
                    >
                      {urduKanzText}
                    </div>
                  ) : null}

                  {isQuranPayload && showTranslation && (quranTranslationMode === 'en' || quranTranslationMode === 'both') && englishKanzText ? (
                    <div
                      dir="ltr"
                      lang="en"
                      style={{
                        textAlign: 'left',
                        fontFamily: ENCORE.fontSans,
                        fontSize: 15.5,
                        fontWeight: 500,
                        lineHeight: 1.65,
                        letterSpacing: 0,
                        color: isActive
                          ? 'rgba(255, 255, 255, 0.88)'
                          : 'rgba(255, 255, 255, 0.72)',
                        marginTop: 8,
                      }}
                    >
                      {englishKanzText}
                    </div>
                  ) : null}

                  {/* NON-QURAN MULTI-LANGUAGE TRANSLATION OVERLAY (English | Arabic | Hindi) */}
                  {!isQuranPayload && nonQuranAltText ? (
                    <div
                      dir={nonQuranLangMode === 'ar' ? 'rtl' : 'ltr'}
                      lang={nonQuranLangMode}
                      style={{
                        textAlign: nonQuranLangMode === 'ar' ? 'right' : 'left',
                        fontFamily:
                          nonQuranLangMode === 'ar'
                            ? "'Noto Naskh Arabic', serif"
                            : ENCORE.fontSans,
                        fontSize: nonQuranLangMode === 'ar' ? 19 : 16,
                        fontWeight: nonQuranLangMode === 'ar' ? 400 : 500,
                        lineHeight: nonQuranLangMode === 'ar' ? 2.0 : 1.6,
                        letterSpacing: 0,
                        color: isActive
                          ? 'rgba(255, 255, 255, 0.90)'
                          : 'rgba(255, 255, 255, 0.72)',
                        marginTop: 8,
                      }}
                    >
                      {nonQuranAltText}
                    </div>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Floating "Resume Sync" pill when user scrolled manually */}
      {manualScrollPaused && !shareMode && lines.length > 0 ? (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: compactMobileFullscreen ? 112 : 28,
            transform: 'translateX(-50%)',
            zIndex: Z_LOCAL.CHROME,
          }}
        >
          <button
            type="button"
            onClick={handleSyncToAudio}
            style={{
              height: 36,
              padding: '0 18px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: LAWAIH_TOKENS.accentPrimary,
              color: '#FFFFFF',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              whiteSpace: 'nowrap',
              boxShadow: '0 8px 20px rgba(0, 0, 0, 0.4)',
            }}
          >
            <Ionicons name="sync-outline" size={15} color="#FFFFFF" />
            <span>Resume Sync</span>
          </button>
        </div>
      ) : null}

      {/* Floating Share Quote Confirm Bar */}
      {shareMode && lines.length > 0 ? (
        <div
          style={{
            position: 'absolute',
            left: '50%',
            bottom: compactMobileFullscreen ? 112 : 24,
            transform: 'translateX(-50%)',
            zIndex: Z_LOCAL.CHROME_TOP,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 10,
            backgroundColor: 'rgba(0,0,0,0.88)',
            border: '1px solid rgba(255,255,255,0.14)',
            padding: '8px 16px',
            borderRadius: 9999,
            maxWidth: '94%',
          }}
        >
          <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 12.5, fontWeight: 600 }}>
            {selectedIndices.length}/4 lines
          </span>
          <button
            type="button"
            onClick={() => setShareAspect((a) => (a === 'story' ? 'square' : 'story'))}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 9999,
              border: '1px solid rgba(255,255,255,0.22)',
              backgroundColor: 'transparent',
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {shareAspect === 'story' ? '9:16 Story' : '1:1 Square'}
          </button>
          <button
            type="button"
            onClick={() => {
              const firstIdx = selectedIndices[0] ?? Math.max(0, activeLineIndex);
              const startSec = Math.floor(lines[firstIdx]?.start || 0);
              const link = buildDeepClipLink(track.id, startSec);
              navigator.clipboard?.writeText(link).catch(() => {});
              showToast('Clip deep link copied');
            }}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: 'rgba(255,255,255,0.14)',
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Copy Clip Link
          </button>
          <button
            type="button"
            disabled={selectedIndices.length === 0 || exportingQuote}
            onClick={handleExportQuote}
            style={{
              height: 34,
              padding: '0 16px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: LAWAIH_TOKENS.accentPrimary,
              color: '#FFFFFF',
              fontSize: 13,
              fontWeight: 700,
              cursor: selectedIndices.length > 0 ? 'pointer' : 'default',
              opacity: selectedIndices.length > 0 ? 1 : 0.45,
            }}
          >
            {exportingQuote ? 'Rendering…' : 'Share Card PNG'}
          </button>
        </div>
      ) : null}

      {/* Mobile Fullscreen Compact Bottom Controls (Scrubber + Play/Pause) */}
      {compactMobileFullscreen ? (
        <div
          style={{
            padding: '10px 20px 16px',
            backgroundColor: 'rgba(0,0,0,0.22)',
            flexShrink: 0,
          }}
        >
          <div
            onClick={(e) => {
              if (durationSec <= 0 || track.is_live_stream) return;
              const rect = e.currentTarget.getBoundingClientRect();
              const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
              seekTo(ratio * durationSec * 1000);
            }}
            style={{ padding: '8px 0', cursor: 'pointer' }}
          >
            <div
              style={{
                height: 4,
                borderRadius: 2,
                backgroundColor: 'rgba(255,255,255,0.28)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${Math.round(progressRatio * 1000) / 10}%`,
                  backgroundColor: '#FFFFFF',
                }}
              />
            </div>
          </div>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              marginTop: 4,
            }}
          >
            <span
              style={{
                color: 'rgba(255,255,255,0.75)',
                fontSize: 11.5,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatPosition(currentTimeSec)}
            </span>

            <button
              type="button"
              aria-label={playback.isPlaying ? 'Pause' : 'Play'}
              onClick={togglePlayPause}
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                backgroundColor: '#FFFFFF',
                border: 'none',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
              }}
            >
              {playback.isBuffering ? (
                <ActivityIndicator size="small" color={LAWAIH_TOKENS.bgVoid} />
              ) : (
                <Ionicons
                  name={playback.isPlaying ? 'pause' : 'play'}
                  size={22}
                  color={LAWAIH_TOKENS.bgVoid}
                  style={playback.isPlaying ? undefined : { marginLeft: 2 }}
                />
              )}
            </button>

            <span
              style={{
                color: 'rgba(255,255,255,0.75)',
                fontSize: 11.5,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {formatDuration(durationSec, Boolean(track.is_live_stream))}
            </span>
          </div>
        </div>
      ) : null}
    </div>
  );
};

/**
 * Mobile 1:1 Spotify Lyrics Preview Card (< 768px) inside Mobile Now Playing Sheet
 */
export const MobileLyricsPreviewCard: React.FC<{
  track: Track;
  onExpand: () => void;
}> = ({ track, onExpand }) => {
  const bgColor = useDominantLyricsColor(track);
  const { payload, loading, currentTimeSec, activeLineIndex } = useSyncedLyricsEngine(
    track,
    true
  );

  if (Platform.OS !== 'web') return null;

  const lines = payload?.lines || [];
  const isRtl = Boolean(payload?.is_rtl);
  const startIdx = Math.max(0, activeLineIndex >= 0 ? activeLineIndex - 1 : 0);
  const previewLines = lines.slice(startIdx, startIdx + 5);

  return (
    <div
      onClick={onExpand}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onExpand();
        }
      }}
      style={{
        borderRadius: 12,
        padding: 16,
        height: 280,
        backgroundColor: bgColor,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        overflow: 'hidden',
        cursor: 'pointer',
      }}
    >
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 10,
        }}
      >
        <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 15, fontWeight: 700 }}>
          Lyrics
        </span>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onExpand();
          }}
          style={{
            height: 28,
            padding: '0 12px',
            borderRadius: 9999,
            border: 'none',
            backgroundColor: 'rgba(0,0,0,0.35)',
            color: LAWAIH_TOKENS.textPrimary,
            fontSize: 12,
            fontWeight: 700,
            cursor: 'pointer',
          }}
        >
          Expand ⤢
        </button>
      </div>

      <div
        style={{
          flex: 1,
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        {loading || payload?.status === 'generating' ? (
          [80, 92, 68, 76].map((w, i) => (
            <div
              key={i}
              className="encore-skeleton"
              style={{
                height: 20,
                width: `${w}%`,
                borderRadius: 4,
                backgroundColor: 'rgba(255,255,255,0.18)',
              }}
            />
          ))
        ) : previewLines.length === 0 ? (
          <div
            style={{
              color: 'rgba(255,255,255,0.72)',
              fontSize: 15,
              fontWeight: 600,
              lineHeight: 1.5,
            }}
          >
            Tap to view synced Mushaf & lyrics when available for this track.
          </div>
        ) : (
          previewLines.map((line, i) => {
            const globalIdx = startIdx + i;
            const isActive =
              (currentTimeSec >= line.start && currentTimeSec <= line.end) ||
              globalIdx === activeLineIndex;
            const isPassed = currentTimeSec > line.end;
            return (
                <div
                  key={`${globalIdx}-${line.start}`}
                  dir={isRtl ? 'rtl' : 'ltr'}
                  lang={payload?.language || (isRtl ? 'ar' : 'en')}
                  style={{
                    textAlign: isRtl ? 'right' : 'left',
                    fontFamily:
                      payload?.language === 'ur'
                        ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                        : isRtl
                        ? "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif"
                        : ENCORE.fontSans,
                    fontSize: 20,
                    fontWeight: isRtl ? 400 : 700,
                    lineHeight: payload?.language === 'ur' ? 2.2 : isRtl ? 1.85 : 1.35,
                    color: isActive
                      ? '#FFFFFF'
                      : isPassed
                      ? 'rgba(255,255,255,0.78)'
                      : 'rgba(255,255,255,0.72)',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  }}
                >
                  {line.text}
                </div>
            );
          })
        )}
      </div>
    </div>
  );
};
