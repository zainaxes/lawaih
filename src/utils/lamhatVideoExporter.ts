import type { LyricsPayload, SyncedLyricLine, SyncedWord } from '../services/lyricsService';
import type { LamhatClip } from '../services/phase2Service';

export interface ExportLamhatVideoOptions {
  clip: LamhatClip;
  audioUrl: string;
  backdropVideoUrl?: string | null;
  backdropPosterUrl?: string | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation?: boolean;
  translationLang?: string;
  audioCtx?: AudioContext | null;
  onProgress?: (ratio: number) => void;
  signal?: AbortSignal;
}

export interface ExportedLamhatVideo {
  blob: Blob;
  filename: string;
  mimeType: string;
  isWebmFallback?: boolean;
  isImageFallback?: boolean;
}

function toSameOriginOrCorsUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('/') || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
    return rawUrl;
  }
  if (typeof window !== 'undefined' && rawUrl.startsWith(window.location.origin)) {
    return rawUrl;
  }
  try {
    const u = new URL(rawUrl);
    if (u.hostname.toLowerCase() === 'lawaihmedia.zainaxes.com') {
      return rawUrl;
    }
  } catch {
    // fallback to proxy
  }
  return `/api/media?url=${encodeURIComponent(rawUrl)}`;
}

function toImageCorsUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('/') || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
    return rawUrl;
  }
  if (typeof window !== 'undefined' && rawUrl.startsWith(window.location.origin)) {
    return rawUrl;
  }
  try {
    const u = new URL(rawUrl);
    if (u.hostname.toLowerCase() === 'lawaihmedia.zainaxes.com') {
      return rawUrl;
    }
  } catch {
    // proxy
  }
  return `/api/img?url=${encodeURIComponent(rawUrl)}`;
}

function loadCorsImage(url?: string | null, isImageUrl = true): Promise<HTMLImageElement | null> {
  if (!url || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 5000);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = isImageUrl ? toImageCorsUrl(url) : toSameOriginOrCorsUrl(url);
  });
}

function loadCorsBackdropVideo(url?: string | null): Promise<HTMLVideoElement | null> {
  if (!url || typeof document === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const video = document.createElement('video');
    video.crossOrigin = 'anonymous';
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.preload = 'auto';

    let settled = false;
    const finish = (res: HTMLVideoElement | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      video.removeEventListener('canplay', onCanPlay);
      video.removeEventListener('error', onErr);
      resolve(res);
    };

    const timer = window.setTimeout(() => finish(null), 6000);
    const onCanPlay = () => finish(video);
    const onErr = () => finish(null);

    video.addEventListener('canplay', onCanPlay);
    video.addEventListener('error', onErr);
    video.src = url;
    video.load();
  });
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

function wrapLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [];
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (ctx.measureText(test).width <= maxWidth) {
      current = test;
    } else {
      if (current) lines.push(current);
      current = word;
      if (lines.length >= maxLines) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length) {
    const last = lines[maxLines - 1];
    lines[maxLines - 1] = `${last.slice(0, Math.max(4, last.length - 1))}…`;
  }
  return lines;
}

function wrapWordObjects(
  ctx: CanvasRenderingContext2D,
  words: SyncedWord[],
  maxWidth: number,
  maxLines: number
): SyncedWord[][] {
  if (!words.length) return [];
  const lines: SyncedWord[][] = [];
  let current: SyncedWord[] = [];

  for (const w of words) {
    const testWords = [...current, w];
    const testStr = testWords.map((item) => item.word).join(' ');
    if (current.length === 0 || ctx.measureText(testStr).width <= maxWidth) {
      current = testWords;
    } else {
      lines.push(current);
      if (lines.length >= maxLines) {
        current = [];
        break;
      }
      current = [w];
    }
  }
  if (current.length > 0 && lines.length < maxLines) {
    lines.push(current);
  }
  return lines;
}

function setCanvasTextSpacing(
  ctx: CanvasRenderingContext2D,
  letterSpacing: string,
  wordSpacing: string
) {
  const extended = ctx as unknown as {
    letterSpacing?: string;
    wordSpacing?: string;
  };
  try {
    if ('letterSpacing' in extended) extended.letterSpacing = letterSpacing;
    if ('wordSpacing' in extended) extended.wordSpacing = wordSpacing;
  } catch {
    // Ignore on browsers that reject canvas spacing properties
  }
}

function drawTopMicroLockup(
  ctx: CanvasRenderingContext2D,
  W: number,
  H: number,
  _logoImg: HTMLImageElement | null
) {
  const scale = W / 1080;
  ctx.save();
  const centerY = H * 0.112;
  const markSize = Math.round(30 * scale);
  const text = 'Lawaih';
  const fontPx = Math.round(26 * scale);
  ctx.font = `500 ${fontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
  setCanvasTextSpacing(ctx, `${(fontPx * 0.06).toFixed(1)}px`, '0px');
  const textW = ctx.measureText(text).width;
  const gap = Math.round(12 * scale);
  const totalW = markSize + gap + textW;
  const startX = (W - totalW) / 2;
  const cx = startX + markSize / 2;
  const cy = centerY;
  const r = markSize / 2;

  ctx.globalAlpha = 0.72;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
  ctx.shadowBlur = Math.round(14 * scale);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.round(2 * scale);

  // 14px-proportioned circular Lawaih SVG-matched emblem
  ctx.save();
  ctx.fillStyle = '#141618';
  ctx.strokeStyle = 'rgba(229, 229, 231, 0.55)';
  ctx.lineWidth = Math.max(1.2, 2 * scale);
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.strokeStyle = '#348888';
  ctx.lineWidth = Math.max(1.6, 2.8 * scale);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - r * 0.25, cy - r * 0.42);
  ctx.lineTo(cx - r * 0.25, cy + r * 0.42);
  ctx.lineTo(cx + r * 0.32, cy + r * 0.42);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = '#E5E5E7';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, startX + markSize + gap, centerY);
  ctx.restore();
}

function findLineAtSec(
  payload: LyricsPayload | null | undefined,
  sec: number
): SyncedLyricLine | null {
  if (!payload || !payload.lines || payload.lines.length === 0) return null;
  for (let i = payload.lines.length - 1; i >= 0; i -= 1) {
    if (sec >= payload.lines[i].start - 0.15) {
      return payload.lines[i];
    }
  }
  return payload.lines[0];
}

function isUrduText(sample: string, lang?: string | null, script?: string | null): boolean {
  if (script === 'urdu_nastaliq' || lang === 'ur') return true;
  return /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2]/.test(sample);
}

function isArabicOrRtlText(sample: string, isRtl?: boolean): boolean {
  if (isRtl) return true;
  return /[\u0600-\u06FF]/.test(sample);
}

export function createUnlockedAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return null;
  try {
    const ctx = new AudioCtx();
    if (ctx.state === 'suspended') {
      ctx.resume().catch(() => {});
    }
    return ctx;
  } catch {
    return null;
  }
}

export function pickSocialExportMime(): {
  mimeType: string;
  isMp4: boolean;
  isWebmFallback: boolean;
} {
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', isMp4: false, isWebmFallback: true };
  }
  const mp4Candidates = [
    'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
    'video/mp4',
  ];
  for (const m of mp4Candidates) {
    if (MediaRecorder.isTypeSupported(m)) {
      return { mimeType: m, isMp4: true, isWebmFallback: false };
    }
  }
  const webmCandidates = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp8,opus',
    'video/webm',
  ];
  for (const m of webmCandidates) {
    if (MediaRecorder.isTypeSupported(m)) {
      return { mimeType: m, isMp4: false, isWebmFallback: true };
    }
  }
  return { mimeType: 'video/webm', isMp4: false, isWebmFallback: true };
}

export function isMobileWebMOnlyDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isMobile = /iPhone|iPad|iPod|Android/i.test(ua);
  if (!isMobile) return false;
  const picked = pickSocialExportMime();
  return !picked.isMp4;
}

function drawSafeZoneFrame(opts: {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  clip: LamhatClip;
  clipTimeSec: number;
  elapsedSec: number;
  renderDurationSec: number;
  backdropVideo: HTMLVideoElement | null;
  backdropPosterImg: HTMLImageElement | null;
  coverImg: HTMLImageElement | null;
  logoImg: HTMLImageElement | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation?: boolean;
  translationLang?: string;
  freqData?: Uint8Array | null;
}) {
  const {
    ctx,
    W,
    H,
    clip,
    clipTimeSec,
    elapsedSec,
    renderDurationSec,
    backdropVideo,
    backdropPosterImg,
    coverImg,
    logoImg,
    lyrics,
    activeCaption,
    showTranslation = true,
    translationLang,
    freqData,
  } = opts;

  // 1. Base Obsidian Black + Stock Backdrop Loop / Poster / Blurred Cover Art
  ctx.fillStyle = '#0A0B0C';
  ctx.fillRect(0, 0, W, H);

  let drewBackdrop = false;
  if (backdropVideo && backdropVideo.readyState >= 2) {
    try {
      const vw = backdropVideo.videoWidth || W;
      const vh = backdropVideo.videoHeight || H;
      const s = Math.max(W / vw, H / vh);
      const dw = vw * s;
      const dh = vh * s;
      ctx.drawImage(backdropVideo, (W - dw) / 2, (H - dh) / 2, dw, dh);
      drewBackdrop = true;
    } catch {
      drewBackdrop = false;
    }
  }

  if (!drewBackdrop && backdropPosterImg) {
    const s = Math.max(W / backdropPosterImg.width, H / backdropPosterImg.height);
    const dw = backdropPosterImg.width * s;
    const dh = backdropPosterImg.height * s;
    ctx.drawImage(backdropPosterImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
    drewBackdrop = true;
  }

  if (!drewBackdrop && coverImg) {
    ctx.save();
    ctx.globalAlpha = 0.24;
    ctx.filter = 'blur(36px) brightness(0.45)';
    const bgScale = Math.max(W / coverImg.width, H / coverImg.height) * 1.12;
    const bw = coverImg.width * bgScale;
    const bh = coverImg.height * bgScale;
    ctx.drawImage(coverImg, (W - bw) / 2, (H - bh) / 2, bw, bh);
    ctx.restore();
  }

  // 2. Subtle Full-Frame Dark Cinema Vignette (rgba(10,11,12,0.46))
  ctx.fillStyle = 'rgba(10, 11, 12, 0.46)';
  ctx.fillRect(0, 0, W, H);

  // Soft bottom metadata scrim (<= 22% height)
  const bottomScrim = ctx.createLinearGradient(0, H * 0.78, 0, H);
  bottomScrim.addColorStop(0, 'rgba(10, 11, 12, 0)');
  bottomScrim.addColorStop(1, 'rgba(10, 11, 12, 0.86)');
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, H * 0.78, W, H * 0.22);

  // 3. Subtle Centered Micro-Lockup at top: 11.2%
  drawTopMicroLockup(ctx, W, H, logoImg);

  // 4. Universal Safe-Zone Container (1080x1920 reference scaled by W / 1080)
  // Top: 215px (11.2%), Bottom: 415px (21.6%), Left: 60px (5.6%), Right: 145px (13.4%)
  const scale = W / 1080;
  const safeTop = Math.round(215 * scale);
  const safeBottom = H - Math.round(415 * scale);
  const safeLeft = Math.round(60 * scale);
  const safeRight = W - Math.round(145 * scale);
  const safeWidth = safeRight - safeLeft;
  const safeCenterX = safeLeft + safeWidth / 2;
  const safeCenterY = safeTop + (safeBottom - safeTop) / 2;

  const mainFontPx = Math.round(42 * scale);
  const transFontPx = Math.round(30 * scale);
  const shadowBlur = Math.round(14 * scale);
  const shadowOffsetY = Math.round(2 * scale);

  const activeLine = findLineAtSec(lyrics, clipTimeSec);
  const displayCaption = activeLine?.text || activeCaption || '';
  const hasRealLyrics =
    Boolean(activeLine) ||
    (Boolean(displayCaption) &&
      displayCaption.trim().toLowerCase() !== clip.title.trim().toLowerCase());

  if (hasRealLyrics && displayCaption) {
    const isUrdu = isUrduText(displayCaption, lyrics?.language, lyrics?.script);
    const isRtl = isUrdu || isArabicOrRtlText(displayCaption, lyrics?.is_rtl);

    const primaryFont = isUrdu
      ? `500 ${mainFontPx}px "Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Mehr Nastaliq Web", "Noto Naskh Arabic", serif`
      : isRtl
      ? `500 ${mainFontPx}px "Noto Naskh Arabic", "Amiri", serif`
      : `500 ${mainFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const primaryLineGap = Math.round(
      mainFontPx * (isUrdu ? 2.5 : isRtl ? 2.1 : 1.45)
    );
    const primaryLetterSpacing = isUrdu || isRtl ? '0px' : `${(mainFontPx * 0.06).toFixed(1)}px`;
    const primaryWordSpacing = isUrdu
      ? `${(mainFontPx * 0.16).toFixed(1)}px`
      : isRtl
      ? `${(mainFontPx * 0.12).toFixed(1)}px`
      : '0px';

    ctx.save();
    ctx.font = primaryFont;
    setCanvasTextSpacing(ctx, primaryLetterSpacing, primaryWordSpacing);
    const hasWordList = Boolean(activeLine?.words && activeLine.words.length > 0);
    const wrappedWordLines = hasWordList
      ? wrapWordObjects(ctx, activeLine!.words!, safeWidth, 3)
      : [];
    const wrappedPlainLines = !hasWordList ? wrapLines(ctx, displayCaption, safeWidth, 3) : [];
    const primaryLineCount = hasWordList ? wrappedWordLines.length : wrappedPlainLines.length;
    ctx.restore();

    const transText =
      showTranslation && translationLang !== 'off'
        ? activeLine?.translationEn || activeLine?.translation || ''
        : '';
    const transIsUrdu = transText
      ? isUrduText(transText, translationLang, lyrics?.translation_script)
      : false;
    const transIsRtl = transText
      ? transIsUrdu || isArabicOrRtlText(transText, lyrics?.translation_is_rtl)
      : false;
    const transFont = transIsUrdu
      ? `400 ${transFontPx}px "Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", "Mehr Nastaliq Web", "Noto Naskh Arabic", serif`
      : transIsRtl
      ? `400 ${transFontPx}px "Noto Naskh Arabic", "Amiri", serif`
      : `400 ${transFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const transLineGap = Math.round(
      transFontPx * (transIsUrdu ? 2.5 : transIsRtl ? 2.1 : 1.5)
    );
    const transLetterSpacing =
      transIsUrdu || transIsRtl ? '0px' : `${(transFontPx * 0.07).toFixed(1)}px`;
    const transWordSpacing = transIsUrdu
      ? `${(transFontPx * 0.14).toFixed(1)}px`
      : transIsRtl
      ? `${(transFontPx * 0.12).toFixed(1)}px`
      : '0px';

    let transLines: string[] = [];
    if (transText) {
      ctx.save();
      ctx.font = transFont;
      setCanvasTextSpacing(ctx, transLetterSpacing, transWordSpacing);
      transLines = wrapLines(ctx, transText, safeWidth, 2);
      ctx.restore();
    }

    const primarySpanH =
      primaryLineCount > 0 ? (primaryLineCount - 1) * primaryLineGap + mainFontPx : 0;
    const transGapH =
      transLines.length > 0
        ? Math.round(27 * scale) + (isUrdu || transIsUrdu ? Math.round(14 * scale) : 0)
        : 0;
    const transSpanH =
      transLines.length > 0 ? (transLines.length - 1) * transLineGap + transFontPx : 0;
    const totalBlockH = primarySpanH + transGapH + transSpanH;

    const blockTop = safeCenterY - totalBlockH / 2;
    const primaryStartY = blockTop + mainFontPx / 2;
    const transStartY = blockTop + primarySpanH + transGapH + transFontPx / 2;

    // Draw primary text inside Universal Safe Zone
    ctx.save();
    ctx.textBaseline = 'middle';
    ctx.direction = isRtl ? 'rtl' : 'ltr';
    ctx.font = primaryFont;
    setCanvasTextSpacing(ctx, primaryLetterSpacing, primaryWordSpacing);
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = shadowOffsetY;

    if (hasWordList) {
      wrappedWordLines.forEach((wordLine, lineIdx) => {
        const y = primaryStartY + lineIdx * primaryLineGap;
        const spaceW = ctx.measureText(' ').width;
        const wordWidths = wordLine.map((w) => ctx.measureText(w.word).width);
        const totalLineW =
          wordWidths.reduce((a, b) => a + b, 0) + spaceW * Math.max(0, wordLine.length - 1);

        // Draw centered words left-to-right (LTR) or right-to-left (RTL) without altering font-weight/size
        let cursorX = isRtl ? safeCenterX + totalLineW / 2 : safeCenterX - totalLineW / 2;
        ctx.textAlign = isRtl ? 'right' : 'left';

        wordLine.forEach((w, wi) => {
          const isActiveWord = clipTimeSec >= w.start - 0.08 && clipTimeSec <= w.end + 0.12;
          const isPastWord = clipTimeSec > w.end + 0.12;
          if (isActiveWord) {
            ctx.fillStyle = '#FFFFFF';
            ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
            ctx.shadowBlur = shadowBlur;
          } else if (isPastWord) {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.90)';
            ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
            ctx.shadowBlur = shadowBlur;
          } else {
            ctx.fillStyle = 'rgba(255, 255, 255, 0.42)';
            ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
            ctx.shadowBlur = shadowBlur;
          }

          ctx.fillText(w.word, cursorX, y);
          const step = wordWidths[wi] + spaceW;
          cursorX += isRtl ? -step : step;
        });
      });
    } else {
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
      ctx.shadowBlur = shadowBlur;
      wrappedPlainLines.forEach((line, idx) => {
        ctx.fillText(line, safeCenterX, primaryStartY + idx * primaryLineGap);
      });
    }
    ctx.restore();

    // Synced translation sub-line (max 2 lines)
    if (transLines.length > 0) {
      ctx.save();
      ctx.direction = transIsRtl ? 'rtl' : 'ltr';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(229, 229, 231, 0.84)';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
      ctx.shadowBlur = shadowBlur;
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = shadowOffsetY;
      ctx.font = transFont;
      setCanvasTextSpacing(ctx, transLetterSpacing, transWordSpacing);
      transLines.forEach((tl, ti) => {
        ctx.fillText(tl, safeCenterX, transStartY + ti * transLineGap);
      });
      ctx.restore();
    }
  } else {
    // Zero-blank fallback: rounded cover art + ceramic-teal waveform in safe zone
    const artSize = Math.round(315 * scale);
    const artX = safeCenterX - artSize / 2;
    const artY = safeCenterY - artSize / 2 - Math.round(48 * scale);
    ctx.save();
    drawRoundedRect(ctx, artX, artY, artSize, artSize, Math.round(24 * scale));
    ctx.clip();
    if (coverImg) {
      const sc = Math.max(artSize / coverImg.width, artSize / coverImg.height);
      const dw = coverImg.width * sc;
      const dh = coverImg.height * sc;
      ctx.drawImage(coverImg, artX + (artSize - dw) / 2, artY + (artSize - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = '#141416';
      ctx.fillRect(artX, artY, artSize, artSize);
    }
    ctx.restore();

    const bars = 24;
    const barW = Math.max(3, Math.round(7.5 * scale));
    const gap = Math.max(4, Math.round(10.5 * scale));
    const totalW = bars * barW + (bars - 1) * gap;
    const wx = safeCenterX - totalW / 2;
    const wy = artY + artSize + Math.round(57 * scale);
    for (let i = 0; i < bars; i += 1) {
      const bin = freqData ? freqData[i % freqData.length] || 0 : 0;
      const amp = bin > 0 ? bin / 255 : 0.22 + 0.14 * Math.sin(elapsedSec * 4.2 + i * 0.55);
      const barH = Math.max(
        Math.round(12 * scale),
        Math.min(Math.round(66 * scale), amp * Math.round(63 * scale) + Math.round(9 * scale))
      );
      ctx.fillStyle = i % 3 === 0 ? '#348888' : 'rgba(229, 229, 231, 0.85)';
      drawRoundedRect(ctx, wx + i * (barW + gap), wy - barH / 2, barW, barH, Math.round(4 * scale));
      ctx.fill();
    }
  }

  // 5. Bottom-Left 2-Line Track Metadata
  const metaX = safeLeft;
  const metaY = H - Math.round(156 * scale);
  ctx.save();
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
  ctx.shadowBlur = Math.round(14 * scale);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = `700 ${Math.round(33 * scale)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const bottomTitle = wrapLines(ctx, clip.title, safeWidth, 1)[0] || clip.title;
  ctx.fillText(bottomTitle, metaX, metaY);

  ctx.fillStyle = 'rgba(229, 229, 231, 0.78)';
  ctx.font = `500 ${Math.round(25 * scale)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const bottomCreator = wrapLines(ctx, clip.reciter_name || 'Lawaih', safeWidth, 1)[0] || 'Lawaih';
  ctx.fillText(bottomCreator, metaX, metaY + Math.round(45 * scale));
  ctx.restore();

  // 6. Razor-Thin 2px Ceramic-Teal Bottom Progress Line
  const ratio = Math.max(0, Math.min(1, elapsedSec / Math.max(1, renderDurationSec)));
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(0, H - 3, W, 3);
  ctx.fillStyle = '#348888';
  ctx.fillRect(0, H - 3, Math.max(4, W * ratio), 3);
}

export async function exportQuoteCardPng(opts: {
  clip: LamhatClip;
  backdropPosterUrl?: string | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation?: boolean;
  translationLang?: string;
}): Promise<ExportedLamhatVideo> {
  const W = 720;
  const H = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize image canvas');

  const [backdropPosterImg, coverImg, logoImg] = await Promise.all([
    loadCorsImage(opts.backdropPosterUrl, true),
    loadCorsImage(opts.clip.artwork_url || opts.clip.reciter_avatar_url, true),
    loadCorsImage('/logo-mark.png', true),
  ]);

  const clipStart = Math.max(0, Number(opts.clip.clip_start_sec) || 0);
  drawSafeZoneFrame({
    ctx,
    W,
    H,
    clip: opts.clip,
    clipTimeSec: clipStart + 2,
    elapsedSec: 2,
    renderDurationSec: 25,
    backdropVideo: null,
    backdropPosterImg,
    coverImg,
    logoImg,
    lyrics: opts.lyrics,
    activeCaption: opts.activeCaption,
    showTranslation: opts.showTranslation,
    translationLang: opts.translationLang,
  });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((b) => {
      if (b) resolve(b);
      else reject(new Error('Failed to render PNG quote card'));
    }, 'image/png');
  });

  const safeSlug = opts.clip.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/(^-|-$)/g, '')
    .slice(0, 48);

  return {
    blob,
    filename: `lawaih-${safeSlug || 'clip'}.png`,
    mimeType: 'image/png',
    isImageFallback: true,
  };
}

export async function exportLamhatClipVideo({
  clip,
  audioUrl,
  backdropVideoUrl,
  backdropPosterUrl,
  lyrics,
  activeCaption,
  showTranslation = true,
  translationLang,
  audioCtx: providedAudioCtx,
  onProgress,
  signal,
}: ExportLamhatVideoOptions): Promise<ExportedLamhatVideo> {
  if (typeof window === 'undefined' || typeof MediaRecorder === 'undefined') {
    throw new Error('Video export is unavailable in this environment');
  }

  const W = 720;
  const H = 1280;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Could not initialize video renderer');

  const [backdropVideo, backdropPosterImg, coverImg, logoImg] = await Promise.all([
    loadCorsBackdropVideo(backdropVideoUrl),
    loadCorsImage(backdropPosterUrl, true),
    loadCorsImage(clip.artwork_url || clip.reciter_avatar_url, true),
    loadCorsImage('/logo-mark.png', true),
  ]);

  if (signal?.aborted) {
    throw new Error('Export cancelled');
  }

  const clipStart = Math.max(0, Number(clip.clip_start_sec) || 0);
  const clipEnd = Math.max(clipStart + 15, Number(clip.clip_end_sec) || clipStart + 25);
  const renderDurationSec = Math.min(35, Math.max(15, clipEnd - clipStart));

  const srcUrl = toSameOriginOrCorsUrl(audioUrl);
  const audio = new window.Audio();
  audio.crossOrigin = 'anonymous';
  audio.preload = 'auto';
  audio.src = srcUrl;

  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Audio stream timed out')), 14000);
    const cleanup = () => {
      window.clearTimeout(timer);
      audio.removeEventListener('canplaythrough', onReady);
      audio.removeEventListener('loadedmetadata', onMeta);
      audio.removeEventListener('error', onErr);
    };
    const onMeta = () => {
      try {
        audio.currentTime = clipStart;
      } catch {
        // ignore seek before ready
      }
    };
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onErr = () => {
      cleanup();
      reject(new Error('Could not load clip audio stream'));
    };
    audio.addEventListener('loadedmetadata', onMeta);
    audio.addEventListener('canplaythrough', onReady);
    audio.addEventListener('error', onErr);
    audio.load();
  });

  const audioCtx =
    providedAudioCtx && providedAudioCtx.state !== 'closed'
      ? providedAudioCtx
      : createUnlockedAudioContext();
  if (!audioCtx) {
    throw new Error('AudioContext is unavailable in this browser');
  }

  const sourceNode = audioCtx.createMediaElementSource(audio);
  const gainNode = audioCtx.createGain();
  const analyser = audioCtx.createAnalyser();
  analyser.fftSize = 64;
  const dest = audioCtx.createMediaStreamDestination();

  sourceNode.connect(gainNode);
  gainNode.connect(analyser);
  gainNode.connect(dest);

  // Smooth Web Audio gain ramps: 250ms linear fade-in, 400ms linear fade-out
  const nowAudioTime = audioCtx.currentTime;
  gainNode.gain.setValueAtTime(0.001, nowAudioTime);
  gainNode.gain.linearRampToValueAtTime(1.0, nowAudioTime + 0.25);
  const fadeOutStart = Math.max(nowAudioTime + 0.3, nowAudioTime + renderDurationSec - 0.4);
  gainNode.gain.setValueAtTime(1.0, fadeOutStart);
  gainNode.gain.linearRampToValueAtTime(0.001, nowAudioTime + renderDurationSec);

  const canvasStream = canvas.captureStream(30);
  const combinedStream = new MediaStream([
    ...canvasStream.getVideoTracks(),
    ...dest.stream.getAudioTracks(),
  ]);

  const { mimeType, isWebmFallback } = pickSocialExportMime();
  const recorder = new MediaRecorder(combinedStream, {
    mimeType,
    videoBitsPerSecond: 3_200_000,
    audioBitsPerSecond: 128_000,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  const freqData = new Uint8Array(analyser.frequencyBinCount);
  let rafId = 0;
  let stopped = false;

  return new Promise<ExportedLamhatVideo>((resolve, reject) => {
    const cleanup = () => {
      stopped = true;
      window.cancelAnimationFrame(rafId);
      audio.pause();
      audio.removeAttribute('src');
      if (backdropVideo) {
        backdropVideo.pause();
        backdropVideo.removeAttribute('src');
        backdropVideo.load();
      }
      combinedStream.getTracks().forEach((t) => t.stop());
      if (!providedAudioCtx && audioCtx.state !== 'closed') {
        audioCtx.close().catch(() => {});
      }
    };

    if (signal) {
      signal.addEventListener(
        'abort',
        () => {
          if (recorder.state !== 'inactive') recorder.stop();
          cleanup();
          reject(new Error('Export cancelled'));
        },
        { once: true }
      );
    }

    recorder.onstop = () => {
      cleanup();
      const outMime = recorder.mimeType || mimeType;
      const ext = outMime.includes('mp4') ? 'mp4' : 'webm';
      const safeSlug = clip.title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)/g, '')
        .slice(0, 48);
      const filename = `lawaih-${safeSlug || 'clip'}.${ext}`;
      const blob = new Blob(chunks, { type: outMime });
      onProgress?.(1);
      resolve({
        blob,
        filename,
        mimeType: outMime,
        isWebmFallback: isWebmFallback && !outMime.includes('mp4'),
      });
    };

    recorder.onerror = () => {
      cleanup();
      reject(new Error('MediaRecorder encoding error'));
    };

    try {
      audio.currentTime = clipStart;
    } catch {
      // ignore
    }

    if (backdropVideo) {
      backdropVideo.currentTime = 0;
      backdropVideo.play().catch(() => {});
    }
    recorder.start(250);
    audioCtx.resume().catch(() => {});
    audio.play().catch(() => {});

    const startedAt = performance.now();
    const tick = () => {
      if (stopped) return;
      const elapsedSec = (performance.now() - startedAt) / 1000;
      const ratio = Math.min(1, elapsedSec / renderDurationSec);
      onProgress?.(ratio);

      analyser.getByteFrequencyData(freqData);
      const clipTimeSec = audio.currentTime > 0 ? audio.currentTime : clipStart + elapsedSec;
      drawSafeZoneFrame({
        ctx,
        W,
        H,
        clip,
        clipTimeSec,
        elapsedSec,
        renderDurationSec,
        backdropVideo,
        backdropPosterImg,
        coverImg,
        logoImg,
        lyrics,
        activeCaption,
        showTranslation,
        translationLang,
        freqData,
      });

      if (elapsedSec >= renderDurationSec) {
        if (recorder.state !== 'inactive') recorder.stop();
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };
    rafId = window.requestAnimationFrame(tick);
  });
}

export function triggerVideoDownload(blob: Blob, filename: string) {
  if (typeof document === 'undefined' || typeof URL === 'undefined') return;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 5000);
}

export async function tryNativeVideoShare(opts: {
  blob: Blob;
  filename: string;
  title: string;
  text: string;
  url?: string;
}): Promise<boolean> {
  if (typeof navigator === 'undefined' || typeof navigator.share !== 'function') {
    return false;
  }
  const file = new File([opts.blob], opts.filename, {
    type: opts.blob.type || 'video/mp4',
  });
  const canShareFiles =
    typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
  if (!canShareFiles) return false;
  try {
    await navigator.share({
      files: [file],
      title: opts.title,
      text: opts.text,
      ...(opts.url ? { url: opts.url } : {}),
    });
    return true;
  } catch (err: any) {
    if (err?.name === 'AbortError') return true;
    return false;
  }
}

export function buildSocialShareUrls(shareUrl: string, title: string) {
  const text = encodeURIComponent(`${title} — Listen on Lawaih`);
  const url = encodeURIComponent(shareUrl);
  return {
    whatsapp: `https://wa.me/?text=${encodeURIComponent(`${title}\n${shareUrl}`)}`,
    telegram: `https://t.me/share/url?url=${url}&text=${text}`,
    facebook: `https://www.facebook.com/sharer/sharer.php?u=${url}`,
    x: `https://twitter.com/intent/tweet?text=${text}&url=${url}`,
  };
}
