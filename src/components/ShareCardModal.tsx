import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import Ionicons from '@expo/vector-icons/Ionicons';
import { colors } from '../constants';
import { isRtlText } from '../constants/encoreTheme';
import { LAWAIH_TOKENS } from '../theme/tokens';

const LAWAIH_LOGO = require('../assets/images/lawaih-logo.png');

interface ShareCardModalProps {
  visible: boolean;
  quoteText: string;
  attribution: string;
  onClose: () => void;
}

const ARABIC_URDU_FONT_STACK =
  "'Noto Naskh Arabic', 'Noto Nastaliq Urdu', 'Amiri', 'Plus Jakarta Sans', system-ui, sans-serif";
const LATIN_FONT_STACK =
  "'Plus Jakarta Sans', 'Noto Naskh Arabic', 'Noto Nastaliq Urdu', system-ui, sans-serif";

/**
 * Clamps text cleanly at a whole-word boundary (never cuts mid-word like "more t").
 */
function clampWords(raw: string, maxChars: number): string {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxChars) return clean;
  const slice = clean.slice(0, maxChars);
  const lastSpace = slice.lastIndexOf(' ');
  const trimmed = (lastSpace > Math.floor(maxChars * 0.55) ? slice.slice(0, lastSpace) : slice)
    .replace(/[,;:\-–—/|]+$/, '')
    .trim();
  return `${trimmed}…`;
}

/**
 * Ensures Noto Naskh Arabic, Noto Nastaliq Urdu, and Plus Jakarta Sans are loaded
 * before drawing onto <canvas> so zero missing-glyph tofu boxes (▯▯▯▯▯) render.
 */
async function ensureMultilingualCanvasFonts(): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    const loads = [
      document.fonts.ready,
      document.fonts.load('600 42px "Noto Naskh Arabic"', 'تفرس بسم الله کنز الایمان'),
      document.fonts.load('400 42px "Noto Nastaliq Urdu"', 'کنز الایمان فتاوی رضویہ'),
      document.fonts.load('700 42px "Plus Jakarta Sans"', 'Taffarus Sunni Kutub'),
    ];
    await Promise.race([
      Promise.allSettled(loads),
      new Promise((resolve) => setTimeout(resolve, 2600)),
    ]);
  } catch {
    // Proceed cleanly even if browser Font Loading API rejects a single variant
  }
}

/**
 * Word-boundary canvas text wrapper with clean whole-word ellipsis clamping.
 */
function wrapCanvasTextWithClamp(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const words = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean);
  if (words.length === 0) return [];

  const lines: string[] = [];
  let current = '';
  let truncated = false;

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        if (lines.length + 1 >= maxLines) {
          truncated = true;
          break;
        }
        lines.push(current);
        current = word;
      } else {
        // Single long token exceeds maxWidth: keep intact on its own line
        lines.push(word);
        if (lines.length >= maxLines) {
          truncated = i < words.length - 1;
          current = '';
          break;
        }
      }
    }
  }
  if (current && lines.length < maxLines) {
    lines.push(current);
  }

  if (truncated && lines.length > 0) {
    let last = lines[lines.length - 1];
    while (last.includes(' ') && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, last.lastIndexOf(' ')).replace(/[,;:\-–—/|]+$/, '').trim();
    }
    lines[lines.length - 1] = `${last.replace(/[.…,:;]+$/, '').trim()}…`;
  }

  return lines;
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({
  visible,
  quoteText,
  attribution,
  onClose,
}) => {
  const [format, setFormat] = useState<'square' | 'story'>('square');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [exporting, setExporting] = useState<boolean>(false);
  const cardRef = useRef<any>(null);

  useEffect(() => {
    if (visible && Platform.OS === 'web') {
      ensureMultilingualCanvasFonts().catch(() => {});
    }
  }, [visible]);

  if (!visible) return null;

  const hasRtlQuote = isRtlText(quoteText);
  const hasRtlAttr = isRtlText(attribution);
  const previewQuote = clampWords(quoteText, format === 'story' ? 280 : 210);
  const previewAttr = clampWords(attribution, 110);

  const handleExportImage = async () => {
    setStatusMsg(null);
    setExporting(true);
    try {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        await ensureMultilingualCanvasFonts();

        const w = 1080;
        const h = format === 'story' ? 1920 : 1080;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        // Dull editorial dark ceramic-teal gradient
        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, LAWAIH_TOKENS.bgVoid);
        grad.addColorStop(0.55, '#141819');
        grad.addColorStop(1, LAWAIH_TOKENS.bgEditorial);
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(200, 169, 126, 0.36)';
        ctx.lineWidth = 3;
        ctx.strokeRect(52, 52, w - 104, h - 104);

        // Quote typography with explicit Arabic/Urdu + Plus Jakarta Sans font stack
        const quoteFontSize = hasRtlQuote ? 44 : 38;
        const quoteFont = `600 ${quoteFontSize}px ${hasRtlQuote ? ARABIC_URDU_FONT_STACK : LATIN_FONT_STACK}`;
        ctx.fillStyle = LAWAIH_TOKENS.textPrimary;
        ctx.font = quoteFont;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        (ctx as any).direction = hasRtlQuote ? 'rtl' : 'ltr';

        const maxTextWidth = w - 200;
        const maxLines = format === 'story' ? 13 : 8;
        const lines = wrapCanvasTextWithClamp(ctx, quoteText, maxTextWidth, maxLines);

        const lineHeight = hasRtlQuote ? 74 : 58;
        const blockHeight = lines.length * lineHeight;
        const quoteCenterY = format === 'story' ? h * 0.44 : h * 0.42;
        const startY = Math.max(190, quoteCenterY - blockHeight / 2 + lineHeight / 2);

        lines.forEach((l, i) => {
          ctx.fillText(l, w / 2, startY + i * lineHeight);
        });

        // Attribution wrapped cleanly at word boundary (up to 2 lines)
        const attrFont = `700 28px ${hasRtlAttr ? ARABIC_URDU_FONT_STACK : LATIN_FONT_STACK}`;
        ctx.fillStyle = LAWAIH_TOKENS.accentWarm;
        ctx.font = attrFont;
        (ctx as any).direction = hasRtlAttr ? 'rtl' : 'ltr';
        const attrLines = wrapCanvasTextWithClamp(ctx, attribution, w - 220, 2);
        const attrBaseY = h - 255;
        attrLines.forEach((l, i) => {
          ctx.fillText(l, w / 2, attrBaseY + i * 42);
        });

        try {
          const logoImg = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new window.Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = '/logo-mark.png';
          });
          ctx.drawImage(logoImg, w / 2 - 40, h - 186, 80, 80);
        } catch {
          // Proceed cleanly if logo asset fails to decode
        }

        // Brand footer with explicit Arabic font for "تفرس"
        (ctx as any).direction = 'ltr';
        ctx.fillStyle = LAWAIH_TOKENS.accentPrimaryHover;
        ctx.font = `800 30px ${ARABIC_URDU_FONT_STACK}`;
        ctx.fillText('TAFFARUS · تفرس', w / 2, h - 76);

        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `taffarus-quote-${format}.png`;
        a.click();
        setStatusMsg('PNG quote card downloaded.');
        return;
      }

      const { captureRef } = await import('react-native-view-shot');
      const Sharing = await import('expo-sharing');
      const uri = await captureRef(cardRef, {
        format: 'png',
        quality: 1,
        width: 1080,
        height: format === 'story' ? 1920 : 1080,
      });
      if (await Sharing.isAvailableAsync()) {
        await Sharing.shareAsync(uri, { mimeType: 'image/png' });
      }
    } catch (e: any) {
      setStatusMsg(e?.message || 'Could not export image.');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.topRow}>
            <Text style={styles.modalTitle}>Share Taffarus Card</Text>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close share card">
              <Ionicons name="close" size={22} color={LAWAIH_TOKENS.textSubdued} />
            </TouchableOpacity>
          </View>

          <View style={styles.formatRow}>
            <TouchableOpacity
              style={[styles.fmtBtn, format === 'square' && styles.fmtBtnActive]}
              onPress={() => setFormat('square')}
            >
              <Text
                style={[
                  styles.fmtText,
                  format === 'square' && { color: LAWAIH_TOKENS.textPrimary },
                ]}
              >
                Square (1080×1080)
              </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.fmtBtn, format === 'story' && styles.fmtBtnActive]}
              onPress={() => setFormat('story')}
            >
              <Text
                style={[
                  styles.fmtText,
                  format === 'story' && { color: LAWAIH_TOKENS.textPrimary },
                ]}
              >
                Status / Story (9:16)
              </Text>
            </TouchableOpacity>
          </View>

          <View
            ref={cardRef}
            collapsable={false}
            style={[
              styles.previewWrap,
              format === 'story' && { aspectRatio: 9 / 14, maxHeight: 380 },
            ]}
          >
            <LinearGradient
              colors={[LAWAIH_TOKENS.bgVoid, LAWAIH_TOKENS.bgEditorial]}
              style={styles.previewCard}
            >
              <View style={styles.innerFrame}>
                {Platform.OS === 'web' ? (
                  <div
                    dir="auto"
                    lang={hasRtlQuote ? 'ur' : 'en'}
                    style={{
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: hasRtlQuote ? 16 : 14.5,
                      lineHeight: hasRtlQuote ? 1.75 : 1.55,
                      textAlign: 'center',
                      fontWeight: 600,
                      marginTop: 8,
                      fontFamily: hasRtlQuote ? ARABIC_URDU_FONT_STACK : LATIN_FONT_STACK,
                      wordBreak: 'break-word',
                    }}
                  >
                    {previewQuote}
                  </div>
                ) : (
                  <Text style={styles.quoteText}>{previewQuote}</Text>
                )}

                {Platform.OS === 'web' ? (
                  <div
                    dir="auto"
                    lang={hasRtlAttr ? 'ur' : 'en'}
                    style={{
                      color: LAWAIH_TOKENS.accentWarm,
                      fontSize: 12.5,
                      lineHeight: 1.5,
                      fontWeight: 700,
                      textAlign: 'center',
                      fontFamily: hasRtlAttr ? ARABIC_URDU_FONT_STACK : LATIN_FONT_STACK,
                    }}
                  >
                    {previewAttr}
                  </div>
                ) : (
                  <Text style={styles.attrText}>{previewAttr}</Text>
                )}

                <View style={styles.footerBrand}>
                  <Image
                    source={LAWAIH_LOGO}
                    style={styles.footerLogo}
                    resizeMode="contain"
                  />
                  {Platform.OS === 'web' ? (
                    <span
                      style={{
                        color: LAWAIH_TOKENS.accentPrimaryHover,
                        fontSize: 13,
                        fontWeight: 800,
                        fontFamily: ARABIC_URDU_FONT_STACK,
                      }}
                    >
                      Taffarus · تفرس
                    </span>
                  ) : (
                    <Text style={styles.footerBrandText}>Taffarus · تفرس</Text>
                  )}
                </View>
              </View>
            </LinearGradient>
          </View>

          {statusMsg ? <Text style={styles.status}>{statusMsg}</Text> : null}

          <TouchableOpacity
            style={[styles.shareBtn, exporting && { opacity: 0.65 }]}
            onPress={handleExportImage}
            disabled={exporting}
          >
            <Ionicons name="share-social" size={18} color="#FFFFFF" />
            <Text style={styles.shareBtnText}>
              {exporting
                ? 'Rendering PNG...'
                : Platform.OS === 'web'
                ? 'Download PNG Card'
                : 'Share to WhatsApp / Status'}
            </Text>
          </TouchableOpacity>
        </Pressable>
      </Pressable>
    </Modal>
  );
};

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: '#1C1D20',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: 'rgba(229, 229, 231, 0.08)',
    padding: 18,
    maxWidth: 460,
    width: '100%',
    alignSelf: 'center',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  modalTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 17,
    fontWeight: '800',
  },
  formatRow: {
    flexDirection: 'row',
    gap: 8,
    marginBottom: 14,
  },
  fmtBtn: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  fmtBtnActive: {
    backgroundColor: LAWAIH_TOKENS.accentPrimary,
  },
  fmtText: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  previewWrap: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: 12,
    overflow: 'hidden',
    alignSelf: 'center',
  },
  previewCard: {
    flex: 1,
    padding: 16,
  },
  innerFrame: {
    flex: 1,
    borderWidth: 1,
    borderColor: 'rgba(200, 169, 126, 0.35)',
    borderRadius: 10,
    padding: 16,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  quoteText: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 15,
    lineHeight: 24,
    textAlign: 'center',
    fontWeight: '600',
    marginTop: 12,
  },
  attrText: {
    color: colors.goldAccent,
    fontSize: 12.5,
    fontWeight: '700',
    textAlign: 'center',
  },
  footerBrand: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  footerLogo: {
    width: 28,
    height: 28,
  },
  footerBrandText: {
    color: LAWAIH_TOKENS.accentPrimaryHover,
    fontSize: 13,
    fontWeight: '800',
  },
  status: {
    color: LAWAIH_TOKENS.accentPrimaryHover,
    fontSize: 12.5,
    textAlign: 'center',
    marginTop: 10,
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: LAWAIH_TOKENS.accentPrimary,
    borderRadius: 24,
    paddingVertical: 12,
    marginTop: 14,
  },
  shareBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '800',
  },
});
