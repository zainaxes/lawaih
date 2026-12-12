import type { LyricsPayload, SyncedLyricLine, SyncedWord } from '../services/lyricsService';
import type { LamhatClip } from '../services/phase2Service';
import { formatShortClipTitle } from '../utils/clipTitleFormat';
import { getApiOrigin } from '../platform/detect';

export type Any2DContext = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export function toSameOriginOrCorsUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('/') || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
    return rawUrl;
  }
  if (typeof window !== 'undefined' && rawUrl.startsWith(window.location.origin)) {
    return rawUrl;
  }
  try {
    const u = new URL(rawUrl);
    if (u.hostname.toLowerCase() === 'media.taffarus.com' || u.hostname.toLowerCase() === 'lawaihmedia.zainaxes.com') {
      return rawUrl;
    }
  } catch {
    // fallback to proxy
  }
  return `${getApiOrigin()}/api/media?url=${encodeURIComponent(rawUrl)}`;
}

export function toImageCorsUrl(rawUrl?: string | null): string {
  if (!rawUrl) return '';
  if (rawUrl.startsWith('/') || rawUrl.startsWith('blob:') || rawUrl.startsWith('data:')) {
    return rawUrl;
  }
  if (typeof window !== 'undefined' && rawUrl.startsWith(window.location.origin)) {
    return rawUrl;
  }
  try {
    const u = new URL(rawUrl);
    if (u.hostname.toLowerCase() === 'media.taffarus.com' || u.hostname.toLowerCase() === 'lawaihmedia.zainaxes.com') {
      return rawUrl;
    }
  } catch {
    // fallback to proxy
  }
  return `${getApiOrigin()}/api/img?url=${encodeURIComponent(rawUrl)}`;
}

export function isUrduText(sample: string, lang?: string | null, script?: string | null): boolean {
  if (script === 'urdu_nastaliq' || lang === 'ur') return true;
  return /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2]/.test(sample);
}

export function isArabicOrRtlText(sample: string, isRtl?: boolean): boolean {
  if (isRtl) return true;
  return /[\u0600-\u06FF]/.test(sample);
}

export async function ensureClipFontsLoaded(opts: {
  clip: LamhatClip;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  translationLang?: string;
}): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    const sample =
      opts.lyrics?.lines?.[0]?.text || opts.activeCaption || opts.clip.caption_preview || opts.clip.title || '';
    const isUrdu = isUrduText(sample, opts.lyrics?.language, opts.lyrics?.script) || opts.translationLang === 'ur';
    const isRtl = isUrdu || isArabicOrRtlText(sample, opts.lyrics?.is_rtl);

    const loads: Promise<unknown>[] = [
      document.fonts.ready,
      document.fonts.load('500 42px "Plus Jakarta Sans"'),
      document.fonts.load('700 33px "Plus Jakarta Sans"'),
    ];
    if (isUrdu) {
      loads.push(document.fonts.load('500 42px "Noto Nastaliq Urdu"'));
    } else if (isRtl) {
      loads.push(
        document.fonts.load('500 42px "Noto Naskh Arabic"'),
        document.fonts.load('500 42px "Amiri Quran"'),
        document.fonts.load('500 42px "Amiri"')
      );
    }

    await Promise.race([
      Promise.allSettled(loads),
      new Promise<void>((resolve) => setTimeout(resolve, 2500)),
    ]);
  } catch {
    // Ignore font loading errors offline
  }
}

export function findLineAtSec(
  payload: LyricsPayload | null | undefined,
  sec: number
): SyncedLyricLine | null {
  if (!payload?.lines?.length) return null;
  if (!Number.isFinite(sec) || sec < 0) return null;
  if (
    payload.isStaticKalam ||
    payload.isQuranFollowAlong ||
    payload.syncType === 'static' ||
    (payload as any).sync_type === 'static' ||
    payload.status === 'processing' ||
    payload.status === 'generating' ||
    payload.status === 'unavailable'
  ) {
    return null;
  }

  const lines = payload.lines;
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const start = Number(lines[i].start);
    const end = Math.max(start + 0.2, Number(lines[i].end) || start + 3.5);
    if (sec >= start - 0.15 && sec <= end + 0.15) {
      return lines[i];
    }
  }
  for (let i = lines.length - 1; i >= 0; i -= 1) {
    const start = Number(lines[i].start);
    const end = Math.max(start + 0.2, Number(lines[i].end) || start + 3.5);
    if (sec > end + 0.15 && sec <= end + 1.2) {
      const next = lines[i + 1];
      if (!next || sec < Number(next.start) - 0.15) {
        return lines[i];
      }
    }
  }
  return null;
}

function drawRoundedRect(
  ctx: Any2DContext,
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
  ctx: Any2DContext,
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
  ctx: Any2DContext,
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
  ctx: Any2DContext,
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
  ctx: Any2DContext,
  W: number,
  H: number,
  logoImg?: HTMLImageElement | ImageBitmap | null
) {
  const scale = W / 1080;
  ctx.save();
  const centerY = H * 0.112;
  const markSize = Math.round(32 * scale);
  const text = 'Taffarus';
  const fontPx = Math.round(26 * scale);
  ctx.font = `500 ${fontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
  setCanvasTextSpacing(ctx, `${(fontPx * 0.06).toFixed(1)}px`, '0px');
  const textW = ctx.measureText(text).width;
  const gap = Math.round(12 * scale);
  const hasLogo = Boolean(logoImg && logoImg.width > 0 && logoImg.height > 0);
  const totalW = hasLogo ? markSize + gap + textW : textW;
  const startX = (W - totalW) / 2;

  ctx.globalAlpha = 0.78;
  ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
  ctx.shadowBlur = Math.round(14 * scale);
  ctx.shadowOffsetX = 0;
  ctx.shadowOffsetY = Math.round(2 * scale);

  if (hasLogo && logoImg) {
    try {
      const lw = logoImg.width;
      const lh = logoImg.height;
      const fit = Math.min(markSize / lw, markSize / lh);
      const dw = lw * fit;
      const dh = lh * fit;
      const dx = startX + (markSize - dw) / 2;
      const dy = centerY - dh / 2;
      ctx.save();
      drawRoundedRect(ctx, startX, centerY - markSize / 2, markSize, markSize, Math.round(6 * scale));
      ctx.clip();
      ctx.drawImage(logoImg, dx, dy, dw, dh);
      ctx.restore();
    } catch {
      // ignore logo draw error
    }
  }

  ctx.fillStyle = '#E5E5E7';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, hasLogo ? startX + markSize + gap : startX, centerY);
  ctx.restore();
}

export interface DrawClipFrameOptions {
  ctx: Any2DContext;
  W: number;
  H: number;
  clip: LamhatClip;
  clipTimeSec: number;
  elapsedSec: number;
  renderDurationSec: number;
  backdropVideo?: HTMLVideoElement | null;
  backdropPosterImg?: HTMLImageElement | ImageBitmap | null;
  logoImg?: HTMLImageElement | ImageBitmap | null;
  coverImg?: HTMLImageElement | ImageBitmap | null;
  lyrics?: LyricsPayload | null;
  activeCaption?: string | null;
  showTranslation?: boolean;
  translationLang?: string;
  freqData?: Uint8Array | null;
}

export function drawClipFrame(opts: DrawClipFrameOptions): void {
  const {
    ctx,
    W,
    H,
    clip,
    clipTimeSec,
    elapsedSec,
    renderDurationSec,
    backdropVideo = null,
    backdropPosterImg = null,
    logoImg = null,
    coverImg = null,
    lyrics,
    activeCaption,
    showTranslation = true,
    translationLang,
    freqData,
  } = opts;

  // 1. Base Obsidian Black + Stock Backdrop Loop / Poster (never flash track cover photos)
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
    try {
      const pw = backdropPosterImg.width || W;
      const ph = backdropPosterImg.height || H;
      const s = Math.max(W / pw, H / ph);
      const dw = pw * s;
      const dh = ph * s;
      ctx.drawImage(backdropPosterImg, (W - dw) / 2, (H - dh) / 2, dw, dh);
      drewBackdrop = true;
    } catch {
      drewBackdrop = false;
    }
  }

  // 2. Dark Cinema Vignette (rgba(10,11,12,0.46)) + bottom scrim
  ctx.fillStyle = 'rgba(10, 11, 12, 0.46)';
  ctx.fillRect(0, 0, W, H);

  const bottomScrim = ctx.createLinearGradient(0, H * 0.78, 0, H);
  bottomScrim.addColorStop(0, 'rgba(10, 11, 12, 0)');
  bottomScrim.addColorStop(1, 'rgba(10, 11, 12, 0.86)');
  ctx.fillStyle = bottomScrim;
  ctx.fillRect(0, H * 0.78, W, H * 0.22);

  // 3. Top Safe-Zone [Taffarus Icon] Taffarus micro-lockup
  drawTopMicroLockup(ctx, W, H, logoImg);

  // 4. Universal Safe-Zone Container (1080x1920 reference)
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
      ? `500 ${mainFontPx}px "Noto Naskh Arabic", "Amiri Quran", "Amiri", serif`
      : `500 ${mainFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const primaryLineGap = Math.round(mainFontPx * (isUrdu ? 2.5 : isRtl ? 2.1 : 1.45));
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
    const wrappedWordLines = hasWordList ? wrapWordObjects(ctx, activeLine!.words!, safeWidth, 3) : [];
    const wrappedPlainLines = !hasWordList ? wrapLines(ctx, displayCaption, safeWidth, 3) : [];
    const primaryLineCount = hasWordList ? wrappedWordLines.length : wrappedPlainLines.length;
    ctx.restore();

    const transText =
      showTranslation && translationLang !== 'off'
        ? activeLine?.tr || activeLine?.translationEn || activeLine?.translation || ''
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
      ? `400 ${transFontPx}px "Noto Naskh Arabic", "Amiri Quran", "Amiri", serif`
      : `400 ${transFontPx}px "Plus Jakarta Sans", system-ui, sans-serif`;
    const transLineGap = Math.round(transFontPx * (transIsUrdu ? 2.5 : transIsRtl ? 2.1 : 1.5));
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

        let cursorX = isRtl ? safeCenterX + totalLineW / 2 : safeCenterX - totalLineW / 2;
        ctx.textAlign = isRtl ? 'right' : 'left';

        wordLine.forEach((w, wi) => {
          const isActiveWord = clipTimeSec >= w.start - 0.08 && clipTimeSec <= w.end + 0.12;
          const isPastWord = clipTimeSec > w.end + 0.12;
          ctx.fillStyle = isActiveWord
            ? '#FFFFFF'
            : isPastWord
            ? 'rgba(255, 255, 255, 0.90)'
            : 'rgba(255, 255, 255, 0.42)';
          ctx.shadowColor = 'rgba(0, 0, 0, 0.82)';
          ctx.shadowBlur = shadowBlur;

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
      const cw = coverImg.width || artSize;
      const ch = coverImg.height || artSize;
      const sc = Math.max(artSize / cw, artSize / ch);
      const dw = cw * sc;
      const dh = ch * sc;
      ctx.drawImage(coverImg, artX + (artSize - dw) / 2, artY + (artSize - dh) / 2, dw, dh);
    } else {
      ctx.fillStyle = 'rgba(20, 20, 22, 0.86)';
      ctx.fillRect(artX, artY, artSize, artSize);
      if (logoImg && logoImg.width > 0 && logoImg.height > 0) {
        const iconSize = Math.round(artSize * 0.42);
        const fit = Math.min(iconSize / logoImg.width, iconSize / logoImg.height);
        const dw = logoImg.width * fit;
        const dh = logoImg.height * fit;
        ctx.drawImage(
          logoImg,
          artX + (artSize - dw) / 2,
          artY + (artSize - dh) / 2,
          dw,
          dh
        );
      }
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
  const shortTitle = formatShortClipTitle(clip.title, clip.reciter_name, 45);
  const bottomTitle = wrapLines(ctx, shortTitle, safeWidth, 1)[0] || shortTitle;
  ctx.fillText(bottomTitle, metaX, metaY);

  ctx.fillStyle = 'rgba(229, 229, 231, 0.78)';
  ctx.font = `500 ${Math.round(25 * scale)}px "Plus Jakarta Sans", system-ui, sans-serif`;
  const bottomCreator = wrapLines(ctx, clip.reciter_name || 'Taffarus', safeWidth, 1)[0] || 'Taffarus';
  ctx.fillText(bottomCreator, metaX, metaY + Math.round(45 * scale));
  ctx.restore();

  // 6. Razor-Thin Ceramic-Teal Bottom Progress Line
  const ratio = Math.max(0, Math.min(1, elapsedSec / Math.max(1, renderDurationSec)));
  ctx.fillStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.fillRect(0, H - 3, W, 3);
  ctx.fillStyle = '#348888';
  ctx.fillRect(0, H - 3, Math.max(4, W * ratio), 3);
}
