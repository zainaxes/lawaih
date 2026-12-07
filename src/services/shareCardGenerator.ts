import { LAWAIH_TOKENS } from '../theme/tokens';
/**
 * Lawaih Phase 3 — High-Resolution Client-Side Share Card Generator
 *
 * Generates crisp 1080×1920 (9:16 WhatsApp Status / Instagram Story)
 * and 1080×1080 (1:1 Square Feed) PNG cards on an offscreen HTML5 Canvas:
 *  - Extracts dominant ambient palette from SmartArtwork image (via /api/img?url=...)
 *  - Renders Uthmani Arabic, Urdu Nastaliq, and English typography with crisp wrapping
 *  - Includes Scholar / Surah attribution, Lawaih branding badge, and deep link
 *    (`https://lawaih.zainaxes.com/t/<trackId>?t=<startSec>&clip=1`)
 *  - Also exports Reflection Recap & Blend Harmony cards as downloadable PNGs
 */

export type ShareCardAspect = 'story' | 'square';

export interface QuoteCardPayload {
  arabicText?: string;
  translationText?: string;
  quoteLines?: string[];
  title: string;
  subtitle: string;
  surahOrReference?: string;
  artworkUrl?: string | null;
  trackId?: string;
  startSec?: number;
  aspect?: ShareCardAspect;
  accentOverride?: string;
}

export interface RecapCardPayload {
  periodLabel: string;
  headline: string;
  metricValue: string;
  metricLabel: string;
  secondaryLine?: string;
  badgeTitle?: string;
  badgeSubtitle?: string;
  artworkUrl?: string | null;
  accentHex?: string;
  aspect?: ShareCardAspect;
}

export function buildDeepClipLink(trackId?: string, startSec?: number): string {
  if (!trackId) return 'https://lawaih.zainaxes.com';
  const base = `https://lawaih.zainaxes.com/t/${encodeURIComponent(trackId)}`;
  const t = typeof startSec === 'number' && Number.isFinite(startSec) && startSec > 0 ? Math.floor(startSec) : 0;
  return t > 0 ? `${base}?t=${t}&clip=1` : `${base}?clip=1`;
}

function toProxiedImageUrl(rawUrl?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  if (rawUrl.startsWith('/') || rawUrl.startsWith('data:')) return rawUrl;
  if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
    return `/api/img?url=${encodeURIComponent(rawUrl)}`;
  }
  return null;
}

function loadCorsImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || !url) {
      resolve(null);
      return;
    }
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
    img.src = url;
  });
}

function extractAmbientColors(img: HTMLImageElement | null, fallbackAccent: string = LAWAIH_TOKENS.accentPrimary): {
  topRgb: string;
  bottomRgb: string;
  accentHex: string;
} {
  if (!img || typeof document === 'undefined') {
    return {
      topRgb: 'rgb(16, 46, 33)',
      bottomRgb: 'rgb(7, 15, 12)',
      accentHex: fallbackAccent,
    };
  }
  try {
    const sample = document.createElement('canvas');
    sample.width = 24;
    sample.height = 24;
    const sctx = sample.getContext('2d');
    if (!sctx) throw new Error('no-ctx');
    sctx.drawImage(img, 0, 0, 24, 24);
    const data = sctx.getImageData(0, 0, 24, 24).data;
    let r = 0;
    let g = 0;
    let b = 0;
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue;
      r += data[i];
      g += data[i + 1];
      b += data[i + 2];
      count += 1;
    }
    if (count === 0) throw new Error('empty');
    const avgR = Math.round(r / count);
    const avgG = Math.round(g / count);
    const avgB = Math.round(b / count);

    // Darken slightly for crisp white typography readability (WCAG AAA contrast)
    const topR = Math.max(14, Math.min(82, Math.round(avgR * 0.45)));
    const topG = Math.max(24, Math.min(96, Math.round(avgG * 0.48)));
    const topB = Math.max(20, Math.min(88, Math.round(avgB * 0.48)));

    const botR = Math.max(6, Math.round(topR * 0.25));
    const botG = Math.max(8, Math.round(topG * 0.25));
    const botB = Math.max(8, Math.round(topB * 0.25));

    return {
      topRgb: `rgb(${topR}, ${topG}, ${topB})`,
      bottomRgb: `rgb(${botR}, ${botG}, ${botB})`,
      accentHex: fallbackAccent,
    };
  } catch {
    return {
      topRgb: 'rgb(16, 46, 33)',
      bottomRgb: 'rgb(7, 15, 12)',
      accentHex: fallbackAccent,
    };
  }
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const cleaned = String(text || '').replace(/\s+/g, ' ').trim();
  if (!cleaned) return [];
  const words = cleaned.split(' ');
  const lines: string[] = [];
  let current = '';

  for (const w of words) {
    const candidate = current ? `${current} ${w}` : w;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) lines.push(current);
      current = w;
      if (lines.length >= maxLines - 1) break;
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }
  if (lines.length === maxLines && words.join(' ').length > lines.join(' ').length + 2) {
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,;:!?]+$/, '')}…`;
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.lineTo(x + w - radius, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
  ctx.lineTo(x + w, y + h - radius);
  ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
  ctx.lineTo(x + radius, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
  ctx.lineTo(x, y + radius);
  ctx.quadraticCurveTo(x, y, x + radius, y);
  ctx.closePath();
}

function hasArabicScript(text: string): boolean {
  return /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/.test(text);
}

/**
 * Generate a 1080×1920 (9:16) or 1080×1080 (1:1) PNG data URL & Blob
 * for an Ayah, Lecture Quote, or Lamhat Highlight Card.
 */
export async function generateQuoteShareCard(
  payload: QuoteCardPayload
): Promise<{ dataUrl: string; blob: Blob | null; deepLink: string }> {
  const aspect: ShareCardAspect = payload.aspect || 'story';
  const width = 1080;
  const height = aspect === 'story' ? 1920 : 1080;
  const deepLink = buildDeepClipLink(payload.trackId, payload.startSec);

  if (typeof document === 'undefined') {
    return { dataUrl: '', blob: null, deepLink };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: '', blob: null, deepLink };

  const proxiedUrl = toProxiedImageUrl(payload.artworkUrl);
  const artImg = proxiedUrl ? await loadCorsImage(proxiedUrl) : null;
  const palette = extractAmbientColors(artImg, payload.accentOverride || LAWAIH_TOKENS.accentPrimary);

  // 1. Ambient gradient background
  const bgGrad = ctx.createLinearGradient(0, 0, width * 0.25, height);
  bgGrad.addColorStop(0, palette.topRgb);
  bgGrad.addColorStop(0.55, '#0D1512');
  bgGrad.addColorStop(1, palette.bottomRgb);
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, width, height);

  // Subtle emerald radial glow behind card
  const glow = ctx.createRadialGradient(width * 0.5, height * 0.32, 40, width * 0.5, height * 0.32, width * 0.72);
  glow.addColorStop(0, 'rgba(52, 136, 136, 0.16)');
  glow.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  // 2. Elevated Inner Card
  const padX = 76;
  const cardTop = aspect === 'story' ? 210 : 84;
  const cardH = aspect === 'story' ? 1480 : 912;
  const cardW = width - padX * 2;

  ctx.save();
  drawRoundedRect(ctx, padX, cardTop, cardW, cardH, 40);
  ctx.fillStyle = 'rgba(18, 18, 18, 0.88)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.10)';
  ctx.stroke();
  ctx.restore();

  // 3. Header row inside card: Artwork + Track Title + Scholar
  const innerX = padX + 56;
  const innerW = cardW - 112;
  const headerY = cardTop + 56;
  const artSize = 112;

  ctx.save();
  drawRoundedRect(ctx, innerX, headerY, artSize, artSize, 20);
  ctx.clip();
  if (artImg) {
    ctx.drawImage(artImg, innerX, headerY, artSize, artSize);
  } else {
    ctx.fillStyle = '#1E3A2F';
    ctx.fillRect(innerX, headerY, artSize, artSize);
    ctx.fillStyle = LAWAIH_TOKENS.accentPrimary;
    ctx.font = '700 44px "Plus Jakarta Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('ل', innerX + artSize / 2, headerY + artSize / 2 + 4);
  }
  ctx.restore();

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 34px "Plus Jakarta Sans", sans-serif';
  const titleLines = wrapTextLines(ctx, payload.title, innerW - artSize - 28, 1);
  ctx.fillText(titleLines[0] || payload.title, innerX + artSize + 28, headerY + 12);

  ctx.fillStyle = '#B3B3B3';
  ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
  const subLines = wrapTextLines(ctx, payload.subtitle, innerW - artSize - 28, 1);
  ctx.fillText(subLines[0] || payload.subtitle, innerX + artSize + 28, headerY + 58);

  if (payload.surahOrReference) {
    ctx.fillStyle = palette.accentHex;
    ctx.font = '700 21px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(payload.surahOrReference.toUpperCase(), innerX + artSize + 28, headerY + 94);
  }

  // Subtle divider
  const dividerY = headerY + artSize + 44;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
  ctx.fillRect(innerX, dividerY, innerW, 2);

  // 4. Center Quote / Ayah Block
  const bodyTop = dividerY + (aspect === 'story' ? 84 : 44);
  const bodyBottom = cardTop + cardH - 180;
  let cursorY = bodyTop;

  const rawArabic = (payload.arabicText || '').trim();
  const rawTranslation = (payload.translationText || '').trim();
  const extraLines = (payload.quoteLines || []).filter(Boolean);

  if (rawArabic) {
    ctx.save();
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.fillStyle = '#FFFFFF';
    const arabicFontSize = aspect === 'story' ? 62 : 48;
    ctx.font = `600 ${arabicFontSize}px "Noto Naskh Arabic", "Amiri", serif`;
    const arabicLines = wrapTextLines(ctx, rawArabic, innerW, aspect === 'story' ? 6 : 4);
    const lineHeight = Math.round(arabicFontSize * 1.65);
    for (const ln of arabicLines) {
      if (cursorY + lineHeight > bodyBottom) break;
      ctx.fillText(ln, innerX + innerW, cursorY);
      cursorY += lineHeight;
    }
    ctx.restore();
    cursorY += 32;
  }

  const secondaryText = rawTranslation || extraLines.join(' ');
  if (secondaryText) {
    const isRtlSecondary = hasArabicScript(secondaryText);
    ctx.save();
    ctx.direction = isRtlSecondary ? 'rtl' : 'ltr';
    ctx.textAlign = isRtlSecondary ? 'right' : 'left';
    ctx.fillStyle = rawArabic ? '#D9E5DF' : '#FFFFFF';
    const fontSize = rawArabic ? (aspect === 'story' ? 36 : 28) : (aspect === 'story' ? 46 : 36);
    ctx.font = isRtlSecondary
      ? `500 ${fontSize}px "Noto Nastaliq Urdu", "Noto Naskh Arabic", sans-serif`
      : `600 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
    const wrapped = wrapTextLines(ctx, secondaryText, innerW, aspect === 'story' ? 7 : 4);
    const lineH = Math.round(fontSize * (isRtlSecondary ? 1.8 : 1.45));
    for (const ln of wrapped) {
      if (cursorY + lineH > bodyBottom) break;
      ctx.fillText(ln, isRtlSecondary ? innerX + innerW : innerX, cursorY);
      cursorY += lineH;
    }
    ctx.restore();
  }

  // 5. Footer Branding & Deep Link Badge
  const footerY = cardTop + cardH - 118;
  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.fillRect(innerX, footerY - 26, innerW, 2);

  // Lawaih Emerald mark
  ctx.fillStyle = palette.accentHex;
  ctx.beginPath();
  ctx.arc(innerX + 22, footerY + 26, 22, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = LAWAIH_TOKENS.bgVoid;
  ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('L', innerX + 22, footerY + 27);

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Lawaih', innerX + 58, footerY + 2);

  ctx.fillStyle = '#A7B8AF';
  ctx.font = '500 21px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('100% Free · Zero Ads · Ahl-us-Sunnah Audio', innerX + 58, footerY + 34);

  ctx.textAlign = 'right';
  ctx.fillStyle = palette.accentHex;
  ctx.font = '700 22px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('lawaih.zainaxes.com', innerX + innerW, footerY + 18);

  const dataUrl = canvas.toDataURL('image/png', 0.95);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png', 0.95));
  return { dataUrl, blob, deepLink };
}

/**
 * Generate a 1080×1920 PNG Story card for Reflection Recap or Lawaih Blend.
 */
export async function generateRecapStoryCard(
  payload: RecapCardPayload
): Promise<{ dataUrl: string; blob: Blob | null }> {
  const width = 1080;
  const height = payload.aspect === 'square' ? 1080 : 1920;

  if (typeof document === 'undefined') {
    return { dataUrl: '', blob: null };
  }

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) return { dataUrl: '', blob: null };

  const accent = payload.accentHex || LAWAIH_TOKENS.accentPrimary;
  const proxiedUrl = toProxiedImageUrl(payload.artworkUrl);
  const artImg = proxiedUrl ? await loadCorsImage(proxiedUrl) : null;
  const palette = extractAmbientColors(artImg, accent);

  const grad = ctx.createLinearGradient(0, 0, width, height);
  grad.addColorStop(0, palette.topRgb);
  grad.addColorStop(0.5, '#0B1210');
  grad.addColorStop(1, '#040605');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  const pad = 88;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';

  // Period eyebrow
  ctx.fillStyle = accent;
  ctx.font = '800 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(payload.periodLabel.toUpperCase(), pad, 140);

  // Headline
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 68px "Plus Jakarta Sans", sans-serif';
  const headLines = wrapTextLines(ctx, payload.headline, width - pad * 2, 3);
  let y = 200;
  for (const ln of headLines) {
    ctx.fillText(ln, pad, y);
    y += 84;
  }

  // Hero Metric Card
  const boxY = Math.max(y + 64, height * 0.34);
  const boxH = 420;
  drawRoundedRect(ctx, pad, boxY, width - pad * 2, boxH, 36);
  ctx.fillStyle = 'rgba(24, 24, 24, 0.90)';
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = 'rgba(52, 136, 136, 0.35)';
  ctx.stroke();

  ctx.fillStyle = accent;
  ctx.font = '900 132px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(payload.metricValue, pad + 56, boxY + 56);

  ctx.fillStyle = '#FFFFFF';
  ctx.font = '700 38px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(payload.metricLabel, pad + 56, boxY + 220);

  if (payload.secondaryLine) {
    ctx.fillStyle = '#B3B3B3';
    ctx.font = '500 28px "Plus Jakarta Sans", sans-serif';
    const secLines = wrapTextLines(ctx, payload.secondaryLine, width - pad * 2 - 112, 2);
    secLines.forEach((ln, idx) => {
      ctx.fillText(ln, pad + 56, boxY + 286 + idx * 42);
    });
  }

  // Optional Temporal Identity Badge
  if (payload.badgeTitle && height >= 1600) {
    const bY = boxY + boxH + 72;
    drawRoundedRect(ctx, pad, bY, width - pad * 2, 220, 28);
    ctx.fillStyle = 'rgba(52, 136, 136, 0.12)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(52, 136, 136, 0.32)';
    ctx.stroke();

    ctx.fillStyle = accent;
    ctx.font = '800 24px "Plus Jakarta Sans", sans-serif';
    ctx.fillText('SPIRITUAL LISTENING IDENTITY', pad + 44, bY + 36);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 44px "Plus Jakarta Sans", sans-serif';
    ctx.fillText(payload.badgeTitle, pad + 44, bY + 80);

    if (payload.badgeSubtitle) {
      ctx.fillStyle = '#D2E2D8';
      ctx.font = '500 26px "Plus Jakarta Sans", sans-serif';
      const sub = wrapTextLines(ctx, payload.badgeSubtitle, width - pad * 2 - 88, 2);
      ctx.fillText(sub[0] || '', pad + 44, bY + 148);
    }
  }

  // Footer
  const footerY = height - 150;
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 32px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('Lawaih Reflection Recap', pad, footerY);
  ctx.fillStyle = accent;
  ctx.font = '700 26px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('lawaih.zainaxes.com · 100% Free & Ad-Free', pad, footerY + 46);

  const dataUrl = canvas.toDataURL('image/png', 0.95);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), 'image/png', 0.95));
  return { dataUrl, blob };
}

export async function downloadOrShareCardPng(
  dataUrl: string,
  blob: Blob | null,
  filename: string,
  shareText?: string,
  shareUrl?: string
): Promise<'shared' | 'downloaded'> {
  if (typeof navigator !== 'undefined' && blob && typeof File !== 'undefined' && typeof navigator.share === 'function') {
    try {
      const file = new File([blob], filename, { type: 'image/png' });
      const navAny = navigator as Navigator & { canShare?: (data: ShareData) => boolean };
      if (!navAny.canShare || navAny.canShare({ files: [file] })) {
        await navigator.share({
          title: 'Lawaih Reflection Card',
          text: shareText || 'Listen free and ad-free on Lawaih',
          url: shareUrl,
          files: [file],
        });
        return 'shared';
      }
    } catch {
      // User dismissed or Web Share unavailable — fall through to instant PNG download
    }
  }

  if (typeof document !== 'undefined' && dataUrl) {
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }
  return 'downloaded';
}
