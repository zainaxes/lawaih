import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, formatDuration, formatPosition, Z_INDEX } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { mediaEngine } from '../../services/mediaEngine';
import {
  detectScriptClass,
  fetchSyncedLyrics,
  getCachedLyricsSync,
  getSavedLyricsLang,
  LYRICS_LANGUAGE_GROUPS,
  LYRICS_LANGUAGES_BY_CODE,
  LyricsPayload,
  saveLyricsLang,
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
import { getApiOrigin } from '../../platform/detect';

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
        ? `${getApiOrigin()}/api/img?url=${encodeURIComponent(rawArt)}`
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
 * Shared hook that reads preloaded/IndexedDB synced lyrics (< 10ms reopen),
 * supports any of the 35 translation/transliteration languages, auto-polls `202 processing`
 * jobs, and runs a 60fps `requestAnimationFrame` clock via direct ref callbacks without
 * triggering per-frame React state re-renders.
 */
export function useSyncedLyricsEngine(
  track: Track | null,
  active: boolean,
  lang = 'original',
  onFrameTimeMsRef?: React.MutableRefObject<((nowMs: number) => void) | null>
) {
  const initialCached = track ? getCachedLyricsSync(track.id, lang) : null;
  const [payload, setPayload] = useState<LyricsPayload | null>(initialCached);
  const [loading, setLoading] = useState<boolean>(Boolean(track && active && !initialCached));
  const [translating, setTranslating] = useState<boolean>(false);
  const [activeLineIndex, setActiveLineIndex] = useState<number>(() => {
    const lines = initialCached?.lines || [];
    return binarySearchActiveLine(lines, Math.round(mediaEngine.getPreciseCurrentTimeMs()));
  });
  const [lineSyncSec, setLineSyncSec] = useState<number>(() =>
    Math.round(mediaEngine.getPreciseCurrentTimeMs()) / 1000
  );

  const payloadRef = useRef<LyricsPayload | null>(payload);
  payloadRef.current = payload;

  useEffect(() => {
    if (!track || !active) return;
    let cancelled = false;
    let pollTimer: any = null;
    let pollCount = 0;

    // Instant synchronous render if background preload already cached this (track, lang)
    const memHit = getCachedLyricsSync(track.id, lang);
    if (memHit) {
      setPayload(memHit);
      setLoading(false);
      setTranslating(false);
      return;
    }

    const load = async (isPoll = false) => {
      if (!isPoll) {
        if (payloadRef.current && payloadRef.current.lines.length > 0 && lang !== 'original') {
          setTranslating(true);
        } else {
          setLoading(true);
        }
      }
      try {
        const res = await fetchSyncedLyrics(track, track.duration_sec || 0, lang);
        if (cancelled) return;
        setPayload(res);
        setLoading(false);
        setTranslating(false);
        const nowMs = Math.round(mediaEngine.getPreciseCurrentTimeMs());
        setActiveLineIndex(binarySearchActiveLine(res.lines || [], nowMs));
        setLineSyncSec(nowMs / 1000);

        if ((res.status === 'processing' || res.status === 'generating') && pollCount < 15) {
          pollCount += 1;
          const retryMs = Math.max(4000, Math.min(15000, (res.retry_after_sec || 8) * 1000));
          pollTimer = setTimeout(() => load(true), retryMs);
        }
      } catch {
        if (!cancelled) {
          setTranslating(false);
          if (!payloadRef.current || payloadRef.current.lines.length === 0) {
            setPayload({ source: 'r2_whisper', status: 'unavailable', is_rtl: false, lines: [] });
          }
          setLoading(false);
        }
      }
    };

    load(false);
    return () => {
      cancelled = true;
      if (pollTimer) clearTimeout(pollTimer);
    };
  }, [track?.id, active, lang]);

  // 60fps requestAnimationFrame loop driving direct DOM word illumination + React state ONLY on line transition
  useEffect(() => {
    if (!active || Platform.OS !== 'web' || typeof window === 'undefined') return;
    let rafId = 0;
    let lastCheckedMs = -1;
    let lastReportedLineIdx = -99;

    const tick = () => {
      const nowMs = Math.round(mediaEngine.getPreciseCurrentTimeMs());
      if (Math.abs(nowMs - lastCheckedMs) >= 16) {
        lastCheckedMs = nowMs;
        onFrameTimeMsRef?.current?.(nowMs);
        const lines = payloadRef.current?.lines || [];
        const nextLineIdx = binarySearchActiveLine(lines, nowMs);
        if (nextLineIdx !== lastReportedLineIdx) {
          lastReportedLineIdx = nextLineIdx;
          setActiveLineIndex(nextLineIdx);
          setLineSyncSec(nowMs / 1000);
        }
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [active, track?.id]);

  const currentMsSnapshot = Math.round(mediaEngine.getPreciseCurrentTimeMs());
  const activeWordIndex = useMemo(() => {
    if (activeLineIndex < 0) return -1;
    const line = payload?.lines?.[activeLineIndex];
    return binarySearchActiveWord(line?.words, currentMsSnapshot);
  }, [payload?.lines, activeLineIndex, lineSyncSec]);

  return {
    payload,
    loading,
    translating,
    currentTimeMs: currentMsSnapshot,
    currentTimeSec: lineSyncSec,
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
  ctx.fillText(track.reciter?.name || 'Taffarus', 96, 140);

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
  ctx.fillText('TAFFARUS', 96, H - 96);

  ctx.fillStyle = 'rgba(255,255,255,0.65)';
  ctx.font = '500 24px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText('taffarus.com · 100% Free & Ad-Free', W - 96, H - 96);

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

interface MemoLyricLineProps {
  line: SyncedLyricLine;
  idx: number;
  isStatic: boolean;
  isActive: boolean;
  isPassed: boolean;
  isSelected: boolean;
  activeWordIndex: number;
  isRtl: boolean;
  isQuranPayload: boolean;
  showTranslation: boolean;
  quranTranslationMode: 'ur' | 'en' | 'both';
  selectedLang: string;
  scriptClass: string;
  lineLang: string;
  transScriptClass: string;
  transRtl: boolean;
  compactMobileFullscreen: boolean;
  shareMode: boolean;
  isPlaying: boolean;
  registerLineEl: (idx: number, el: HTMLDivElement | null) => void;
  registerWordEl: (lineIdx: number, wordIdx: number, el: HTMLSpanElement | null) => void;
  onLineClick: (line: SyncedLyricLine, idx: number) => void;
  onWordSeek: (startMs: number) => void;
}

const MemoLyricLine: React.FC<MemoLyricLineProps> = React.memo(
  ({
    line,
    idx,
    isStatic,
    isActive,
    isPassed,
    isSelected,
    activeWordIndex,
    isRtl,
    isQuranPayload,
    showTranslation,
    quranTranslationMode,
    selectedLang,
    scriptClass,
    lineLang,
    transScriptClass,
    transRtl,
    compactMobileFullscreen,
    shareMode,
    registerLineEl,
    registerWordEl,
    onLineClick,
    onWordSeek,
  }) => {
    const isUrduOrPersian =
      scriptClass === 'lawaih-script-urdu' || scriptClass === 'lawaih-script-persian';
    const isArabic = scriptClass === 'lawaih-script-arabic';

    const urduKanzText = line.translations?.ur || line.translation || '';
    const englishKanzText = line.translations?.en || line.translationEn || '';
    const dynamicAltTr =
      line.tr &&
      selectedLang !== 'original' &&
      (!isQuranPayload || (selectedLang !== 'ur' && selectedLang !== 'en'))
        ? line.tr
        : '';

    return (
      <div
        ref={(el) => registerLineEl(idx, el)}
        className={`lawaih-lyric-line ${scriptClass}`}
        data-line-active={isActive ? 'true' : 'false'}
        role="button"
        tabIndex={0}
        onClick={() => onLineClick(line, idx)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onLineClick(line, idx);
          }
        }}
        dir={isArabic || isUrduOrPersian ? 'rtl' : 'auto'}
        lang={lineLang}
        style={{
          textAlign: isArabic || isUrduOrPersian ? 'right' : 'start',
          unicodeBidi: isArabic || isUrduOrPersian ? undefined : 'plaintext',
          fontSize: compactMobileFullscreen
            ? isRtl
              ? 24
              : 23
            : isUrduOrPersian
            ? 'clamp(22px, 2.8vw, 31px)'
            : isRtl
            ? 'clamp(26px, 3.2vw, 38px)'
            : 'clamp(24px, 3vw, 36px)',
          fontWeight: isUrduOrPersian ? 500 : isArabic ? 400 : 700,
          lineHeight: isUrduOrPersian ? 2.55 : isArabic ? 2.15 : 1.5,
          letterSpacing: isRtl ? 0 : '-0.02em',
          marginBottom: isUrduOrPersian ? 28 : 26,
          paddingTop: isUrduOrPersian ? '0.35em' : 4,
          paddingBottom: isUrduOrPersian ? '0.35em' : 4,
          overflow: 'visible',
          cursor: 'pointer',
          userSelect: 'text',
          borderRadius: 8,
          paddingLeft: shareMode ? 14 : 0,
          paddingRight: shareMode ? 14 : 0,
          backgroundColor: shareMode && isSelected ? 'rgba(0, 0, 0, 0.36)' : 'transparent',
          outline: shareMode && isSelected ? '1px solid rgba(255,255,255,0.55)' : 'none',
        }}
      >
        {Array.isArray(line.words) && line.words.length > 0 ? (
          <span>
            {line.words.map((w, wi) => {
              const wStartMs = w.startMs ?? Math.round(w.start * 1000);
              const initialState = isStatic
                ? 'past'
                : isActive
                ? wi === activeWordIndex
                  ? 'active'
                  : wi < activeWordIndex
                  ? 'past'
                  : 'future'
                : isPassed
                ? 'past'
                : 'future';
              return (
                <span
                  key={wi}
                  ref={(el) => registerWordEl(idx, wi, el)}
                  className="lawaih-word"
                  data-state={initialState}
                  onClick={(e) => {
                    if (shareMode) return;
                    e.stopPropagation();
                    onWordSeek(wStartMs);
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

        {/* Quran Kanz-ul-Iman quick toggle translations */}
        {isQuranPayload && showTranslation && (quranTranslationMode === 'ur' || quranTranslationMode === 'both') && urduKanzText ? (
          <div className="lawaih-trans-subline lawaih-script-urdu" dir="rtl" lang="ur">
            {urduKanzText}
          </div>
        ) : null}

        {isQuranPayload && showTranslation && (quranTranslationMode === 'en' || quranTranslationMode === 'both') && englishKanzText ? (
          <div className="lawaih-trans-subline lawaih-script-latin" dir="ltr" lang="en">
            {englishKanzText}
          </div>
        ) : null}

        {/* Dynamic R2-cached multi-language translation subline */}
        {dynamicAltTr ? (
          <div
            className={`lawaih-trans-subline ${transScriptClass}`}
            dir={transRtl ? 'rtl' : 'ltr'}
            lang={selectedLang}
          >
            {dynamicAltTr}
          </div>
        ) : null}
      </div>
    );
  }
);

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

  const [selectedLang, setSelectedLang] = useState<string>(() => getSavedLyricsLang());
  const [langMenuOpen, setLangMenuOpen] = useState<boolean>(false);
  const frameCallbackRef = useRef<((nowMs: number) => void) | null>(null);

  const bgColor = useDominantLyricsColor(track);
  const {
    payload,
    loading,
    translating,
    currentTimeMs,
    currentTimeSec,
    activeLineIndex,
    activeWordIndex,
  } = useSyncedLyricsEngine(track, Boolean(track), selectedLang, frameCallbackRef);

  const [shareMode, setShareMode] = useState<boolean>(false);
  const [shareAspect, setShareAspect] = useState<ShareCardAspect>('story');
  const [selectedIndices, setSelectedIndices] = useState<number[]>([]);
  const [exportingQuote, setExportingQuote] = useState<boolean>(false);
  const [manualScrollPaused, setManualScrollPaused] = useState<boolean>(false);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const lineRefs = useRef<Array<HTMLDivElement | null>>([]);
  const wordRefs = useRef<Array<Array<HTMLSpanElement | null>>>([]);
  const prevLineRef = useRef<number>(-1);
  const prevWordRef = useRef<number>(-1);
  const mobileProgressFillRef = useRef<HTMLDivElement | null>(null);
  const mobileTimeTextRef = useRef<HTMLSpanElement | null>(null);
  const manualPauseTimerRef = useRef<any>(null);
  const isAutoScrollingRef = useRef<boolean>(false);
  const lastScrolledIdxRef = useRef<number>(-1);

  const registerLineEl = useCallback((idx: number, el: HTMLDivElement | null) => {
    lineRefs.current[idx] = el;
  }, []);

  const registerWordEl = useCallback(
    (lineIdx: number, wordIdx: number, el: HTMLSpanElement | null) => {
      if (!wordRefs.current[lineIdx]) wordRefs.current[lineIdx] = [];
      wordRefs.current[lineIdx][wordIdx] = el;
    },
    []
  );

  const handleSelectLanguage = useCallback(
    (code: string) => {
      saveLyricsLang(code);
      setSelectedLang(code);
      if (code === 'ur' || code === 'en') {
        setMushafLangPreference(code);
      } else if (code === 'original') {
        setMushafLangPreference('off');
      }
      setLangMenuOpen(false);
    },
    [setMushafLangPreference]
  );

  const handleWordSeek = useCallback(
    (wStartMs: number) => {
      if (manualPauseTimerRef.current) clearTimeout(manualPauseTimerRef.current);
      setManualScrollPaused(false);
      seekTo(wStartMs);
      if (!playback.isPlaying) {
        mediaEngine.play();
      }
    },
    [seekTo, playback.isPlaying]
  );

  useEffect(() => {
    setShareMode(false);
    setSelectedIndices([]);
    setManualScrollPaused(false);
    setLangMenuOpen(false);
    lastScrolledIdxRef.current = -1;
    prevLineRef.current = -1;
    prevWordRef.current = -1;
    lineRefs.current = [];
    wordRefs.current = [];
  }, [track?.id]);

  // Bind 60fps imperative DOM attribute updater to frameCallbackRef (zero React state churn)
  useEffect(() => {
    const lines = payload?.lines || [];
    const isStatic = Boolean(payload?.isStaticKalam);
    const totalSec =
      playback.durationMillis > 0 ? playback.durationMillis / 1000 : track?.duration_sec || 0;

    frameCallbackRef.current = (nowMs: number) => {
      if (compactMobileFullscreen && totalSec > 0) {
        const pct = Math.max(0, Math.min(100, (nowMs / 1000 / totalSec) * 100));
        if (mobileProgressFillRef.current) {
          mobileProgressFillRef.current.style.width = `${pct.toFixed(1)}%`;
        }
        if (mobileTimeTextRef.current) {
          mobileTimeTextRef.current.textContent = formatPosition(nowMs / 1000);
        }
      }

      if (isStatic || lines.length === 0) return;
      const nextLine = binarySearchActiveLine(lines, nowMs);
      const nextWord = nextLine >= 0 ? binarySearchActiveWord(lines[nextLine]?.words, nowMs) : -1;

      const prevLine = prevLineRef.current;
      const prevWord = prevWordRef.current;
      if (nextLine === prevLine && nextWord === prevWord) return;

      if (prevLine >= 0 && prevLine !== nextLine) {
        const prevEl = lineRefs.current[prevLine];
        if (prevEl) prevEl.setAttribute('data-line-active', 'false');
        const prevLineObj = lines[prevLine];
        const prevEndMs = prevLineObj
          ? prevLineObj.endMs ?? Math.round((prevLineObj.end || 0) * 1000)
          : 0;
        const prevWordState = nowMs > prevEndMs ? 'past' : 'future';
        const pWords = wordRefs.current[prevLine] || [];
        for (let wi = 0; wi < pWords.length; wi += 1) {
          pWords[wi]?.setAttribute('data-state', prevWordState);
        }
      }

      if (nextLine >= 0) {
        const nextEl = lineRefs.current[nextLine];
        if (nextEl) nextEl.setAttribute('data-line-active', 'true');
        const nWords = wordRefs.current[nextLine] || [];
        for (let wi = 0; wi < nWords.length; wi += 1) {
          const wEl = nWords[wi];
          if (!wEl) continue;
          const wData = lines[nextLine]?.words?.[wi];
          const wStart = wData ? wData.startMs ?? Math.round((wData.start || 0) * 1000) : 0;
          const state =
            wi === nextWord
              ? 'active'
              : nextWord >= 0
              ? wi < nextWord
                ? 'past'
                : 'future'
              : nowMs >= wStart
              ? 'past'
              : 'future';
          wEl.setAttribute('data-state', state);
        }
      }

      prevLineRef.current = nextLine;
      prevWordRef.current = nextWord;
    };

    return () => {
      frameCallbackRef.current = null;
    };
  }, [payload, compactMobileFullscreen, playback.durationMillis, track?.duration_sec]);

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
        : `${track.category?.name || 'Taffarus'} · ${formatDuration(startSec)}`;

      const { dataUrl, blob, deepLink } = await generateQuoteShareCard({
        arabicText,
        translationText,
        quoteLines,
        title: track.title,
        subtitle: track.reciter?.name || 'Taffarus',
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
        `${track.title} — ${track.reciter?.name || 'Taffarus'} (${deepLink})`,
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
  const isQuranPayload =
    payload?.source === 'qdc_v4' ||
    payload?.source === 'quran_api' ||
    payload?.source === 'quran_verses';
  const hasTranslation = lines.some((l) => Boolean(l.translation || l.translationEn || l.tr));
  const isProcessing = payload?.status === 'processing' || payload?.status === 'generating';
  const isGenerating = loading || (isProcessing && lines.length === 0);

  const firstSample = lines[0]?.text || '';
  const lineScriptClass = detectScriptClass(payload?.script, payload?.language, isRtl, firstSample);
  const lineLangAttr = payload?.language || (isQuranPayload ? 'ar' : isRtl ? 'ar' : 'en');
  const firstTrSample = lines.find((l) => Boolean(l.tr))?.tr || '';
  const transOpt = LYRICS_LANGUAGES_BY_CODE[selectedLang];
  const transScriptClass = detectScriptClass(
    payload?.translation_script || transOpt?.script,
    selectedLang,
    payload?.translation_is_rtl ?? transOpt?.isRtl,
    firstTrSample
  );
  const transIsRtl =
    Boolean(payload?.translation_is_rtl) ||
    Boolean(transOpt?.isRtl) ||
    transScriptClass === 'lawaih-script-urdu' ||
    transScriptClass === 'lawaih-script-arabic' ||
    transScriptClass === 'lawaih-script-persian';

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
                {track.reciter?.name || 'Taffarus'}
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

          {/* Grouped 35-Language Selector Pill (Translations + Transliteration) */}
          <div style={{ position: 'relative' }}>
            <button
              type="button"
              aria-expanded={langMenuOpen}
              aria-label="Select lyrics translation language"
              onClick={() => setLangMenuOpen((prev) => !prev)}
              style={{
                height: 32,
                padding: '0 12px',
                borderRadius: 9999,
                border: '1px solid rgba(255,255,255,0.16)',
                backgroundColor:
                  selectedLang !== 'original' ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.42)',
                color: '#FFFFFF',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                whiteSpace: 'nowrap',
              }}
            >
              <Ionicons name="language-outline" size={14} color="#FFFFFF" />
              <span>
                {selectedLang === 'original'
                  ? 'Translate'
                  : transOpt?.nativeName || transOpt?.name || selectedLang}
              </span>
              {translating ? (
                <ActivityIndicator size="small" color="#6FB3B3" />
              ) : (
                <Ionicons
                  name={langMenuOpen ? 'chevron-up' : 'chevron-down'}
                  size={13}
                  color="rgba(255,255,255,0.8)"
                />
              )}
            </button>

            {langMenuOpen ? (
              <div
                role="menu"
                aria-label="Lyrics language selector"
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 38,
                  width: 268,
                  maxHeight: 360,
                  overflowY: 'auto',
                  backgroundColor: '#16181C',
                  border: '1px solid rgba(255,255,255,0.14)',
                  borderRadius: 12,
                  padding: 8,
                  boxShadow: '0 16px 40px rgba(0,0,0,0.65)',
                  zIndex: Z_LOCAL.CHROME_TOP + 5,
                }}
              >
                {LYRICS_LANGUAGE_GROUPS.map((group) => (
                  <div key={group.id} style={{ marginBottom: 8 }}>
                    <div
                      style={{
                        fontSize: 10.5,
                        fontWeight: 700,
                        letterSpacing: '0.06em',
                        textTransform: 'uppercase',
                        color: 'rgba(255,255,255,0.52)',
                        padding: '4px 8px',
                      }}
                    >
                      {group.label}
                    </div>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, padding: '2px 4px' }}>
                      {group.options.map((opt) => {
                        const isPicked = selectedLang === opt.code;
                        return (
                          <button
                            key={opt.code}
                            type="button"
                            onClick={() => handleSelectLanguage(opt.code)}
                            style={{
                              padding: '5px 9px',
                              borderRadius: 8,
                              border: isPicked
                                ? '1px solid #6FB3B3'
                                : '1px solid rgba(255,255,255,0.08)',
                              backgroundColor: isPicked
                                ? 'rgba(52, 136, 136, 0.28)'
                                : 'rgba(255,255,255,0.05)',
                              color: isPicked ? '#FFFFFF' : 'rgba(255,255,255,0.84)',
                              fontFamily:
                                "'Noto Sans Bengali', 'Noto Sans Devanagari', 'Noto Nastaliq Urdu', 'Noto Naskh Arabic', 'Plus Jakarta Sans', sans-serif",
                              fontSize: 12,
                              fontWeight: isPicked ? 700 : 500,
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                            }}
                          >
                            <span>{opt.nativeName}</span>
                            {opt.nativeName !== opt.name && opt.code !== 'original' ? (
                              <span style={{ fontSize: 10.5, color: 'rgba(255,255,255,0.55)' }}>
                                ({opt.name})
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            ) : null}
          </div>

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
                  const body = lines
                    .map((l) => (l.tr && selectedLang !== 'original' ? `${l.text}\n${l.tr}` : l.text))
                    .join('\n');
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

          {!compactMobileFullscreen && onClose ? (
            <button
              type="button"
              aria-label="Close lyrics"
              onClick={onClose}
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                border: '1px solid rgba(255,255,255,0.16)',
                backgroundColor: 'rgba(0,0,0,0.42)',
                color: '#FFFFFF',
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <Ionicons name="close" size={18} color="#FFFFFF" />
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
                {isProcessing
                  ? 'Syncing & aligning words with audio...'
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

              return (
                <MemoLyricLine
                  key={`${idx}-${line.start}`}
                  line={line}
                  idx={idx}
                  isStatic={isStatic}
                  isActive={isActive}
                  isPassed={isPassed}
                  isSelected={isSelected}
                  activeWordIndex={isActive ? activeWordIndex : -1}
                  isRtl={isRtl}
                  isQuranPayload={isQuranPayload}
                  showTranslation={showTranslation}
                  quranTranslationMode={quranTranslationMode}
                  selectedLang={selectedLang}
                  scriptClass={lineScriptClass}
                  lineLang={lineLangAttr}
                  transScriptClass={transScriptClass}
                  transRtl={transIsRtl}
                  compactMobileFullscreen={compactMobileFullscreen}
                  shareMode={shareMode}
                  isPlaying={playback.isPlaying}
                  registerLineEl={registerLineEl}
                  registerWordEl={registerWordEl}
                  onLineClick={handleLineClick}
                  onWordSeek={handleWordSeek}
                />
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
              border: '1px solid rgba(255,255,255,0.18)',
              backgroundColor: 'rgba(18, 19, 21, 0.92)',
              color: '#FFFFFF',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              whiteSpace: 'nowrap',
              boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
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
                ref={mobileProgressFillRef}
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
              ref={mobileTimeTextRef}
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
  const preferredLang = useMemo(() => getSavedLyricsLang(), [track?.id]);
  const { payload, loading, currentTimeSec, activeLineIndex } = useSyncedLyricsEngine(
    track,
    true,
    preferredLang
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
        {loading || payload?.status === 'processing' || payload?.status === 'generating' ? (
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
            Tap to open synced lyrics & transcript for this track.
          </div>
        ) : (
          previewLines.map((line, i) => {
            const globalIdx = startIdx + i;
            const isActive =
              (currentTimeSec >= line.start && currentTimeSec <= line.end) ||
              globalIdx === activeLineIndex;
            const isPassed = currentTimeSec > line.end;
            const isUrduPreview =
              payload?.script === 'urdu_nastaliq' ||
              payload?.language === 'ur' ||
              /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2]/.test(line.text || '');
            return (
                <div
                  key={`${globalIdx}-${line.start}`}
                  className={isUrduPreview ? 'lawaih-script-urdu' : undefined}
                  dir={isRtl || isUrduPreview ? 'rtl' : 'ltr'}
                  lang={payload?.language || (isRtl ? 'ar' : 'en')}
                  style={{
                    textAlign: isRtl || isUrduPreview ? 'right' : 'left',
                    fontFamily: isUrduPreview
                      ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                      : isRtl
                      ? "'Amiri Quran', 'Scheherazade New', 'Noto Naskh Arabic', serif"
                      : ENCORE.fontSans,
                    fontSize: isUrduPreview ? 18 : 20,
                    fontWeight: isUrduPreview ? 500 : isRtl ? 400 : 700,
                    lineHeight: isUrduPreview ? 2.55 : isRtl ? 1.85 : 1.35,
                    letterSpacing: isRtl || isUrduPreview ? 0 : undefined,
                    paddingTop: isUrduPreview ? 4 : 0,
                    paddingBottom: isUrduPreview ? 4 : 0,
                    color: isActive
                      ? '#FFFFFF'
                      : isPassed
                      ? 'rgba(255,255,255,0.78)'
                      : 'rgba(255,255,255,0.72)',
                    whiteSpace: 'nowrap',
                    overflow: isUrduPreview ? 'visible' : 'hidden',
                    textOverflow: isUrduPreview ? 'clip' : 'ellipsis',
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
