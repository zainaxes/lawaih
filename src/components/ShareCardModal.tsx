import React, { useRef, useState } from 'react';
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
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';

const LAWAIH_LOGO = require('../assets/images/lawaih-logo.png');

interface ShareCardModalProps {
  visible: boolean;
  quoteText: string;
  attribution: string;
  onClose: () => void;
}

export const ShareCardModal: React.FC<ShareCardModalProps> = ({
  visible,
  quoteText,
  attribution,
  onClose,
}) => {
  const [format, setFormat] = useState<'square' | 'story'>('square');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const cardRef = useRef<any>(null);

  if (!visible) return null;

  const handleExportImage = async () => {
    setStatusMsg(null);
    try {
      if (Platform.OS === 'web' && typeof document !== 'undefined') {
        const w = 1080;
        const h = format === 'story' ? 1920 : 1080;
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const grad = ctx.createLinearGradient(0, 0, w, h);
        grad.addColorStop(0, '#121212');
        grad.addColorStop(1, '#162424');
        ctx.fillStyle = grad;
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(200, 169, 126, 0.38)';
        ctx.lineWidth = 4;
        ctx.strokeRect(48, 48, w - 96, h - 96);

        ctx.fillStyle = '#FFFFFF';
        ctx.font = '600 42px sans-serif';
        ctx.textAlign = 'center';

        const words = quoteText.split(/\s+/);
        const lines: string[] = [];
        let line = '';
        for (const word of words) {
          const test = line ? `${line} ${word}` : word;
          if (ctx.measureText(test).width > w - 180) {
            lines.push(line);
            line = word;
          } else {
            line = test;
          }
        }
        if (line) lines.push(line);

        const lineHeight = 64;
        const startY = Math.max(220, h / 2 - (lines.length * lineHeight) / 2);
        lines.slice(0, 14).forEach((l, i) => {
          ctx.fillText(l, w / 2, startY + i * lineHeight);
        });

        ctx.fillStyle = '#C8A97E';
        ctx.font = '700 30px sans-serif';
        ctx.fillText(attribution, w / 2, h - 220);

        try {
          const logoImg = await new Promise<HTMLImageElement>((resolve, reject) => {
            const img = new window.Image();
            img.crossOrigin = 'anonymous';
            img.onload = () => resolve(img);
            img.onerror = reject;
            img.src = '/logo-mark.png';
          });
          ctx.drawImage(logoImg, w / 2 - 44, h - 190, 88, 88);
        } catch {
          // Proceed cleanly if logo asset fails to decode
        }

        ctx.fillStyle = '#348888';
        ctx.font = '800 30px sans-serif';
        ctx.fillText('LAWAIH · لوائح', w / 2, h - 72);

        const pngUrl = canvas.toDataURL('image/png');
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `lawaih-quote-${format}.png`;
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
    }
  };

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.modalCard} onPress={(e) => e.stopPropagation()}>
          <View style={styles.topRow}>
            <Text style={styles.modalTitle}>Share Lawaih Card</Text>
            <TouchableOpacity onPress={onClose}>
              <Ionicons name="close" size={22} color={colors.greyInactive} />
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
                  format === 'square' && { color: '#000' },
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
                  format === 'story' && { color: '#000' },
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
              colors={['#121212', '#162424']}
              style={styles.previewCard}
            >
              <View style={styles.innerFrame}>
                <Text style={styles.quoteText} numberOfLines={10}>
                  {quoteText}
                </Text>
                <Text style={styles.attrText} numberOfLines={2}>
                  {attribution}
                </Text>
                <View style={styles.footerBrand}>
                  <Image
                    source={LAWAIH_LOGO}
                    style={styles.footerLogo}
                    resizeMode="contain"
                  />
                  <Text style={styles.footerBrandText}>Lawaih · لوائح</Text>
                </View>
              </View>
            </LinearGradient>
          </View>

          {statusMsg ? <Text style={styles.status}>{statusMsg}</Text> : null}

          <TouchableOpacity style={styles.shareBtn} onPress={handleExportImage}>
            <Ionicons name="share-social" size={18} color="#FFFFFF" />
            <Text style={styles.shareBtnText}>
              {Platform.OS === 'web' ? 'Download PNG Card' : 'Share to WhatsApp / Status'}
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
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'center',
    padding: 18,
  },
  modalCard: {
    backgroundColor: '#1E1E1E',
    borderRadius: 16,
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
    color: colors.white,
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
    backgroundColor: '#2A2A2A',
    paddingVertical: 8,
    borderRadius: 10,
    alignItems: 'center',
  },
  fmtBtnActive: {
    backgroundColor: colors.brandPrimary,
  },
  fmtText: {
    color: colors.white,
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
    borderColor: 'rgba(212, 175, 55, 0.35)',
    borderRadius: 10,
    padding: 16,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  quoteText: {
    color: colors.white,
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
    color: colors.brandPrimary,
    fontSize: 13,
    fontWeight: '800',
  },
  status: {
    color: colors.brandPrimary,
    fontSize: 12.5,
    textAlign: 'center',
    marginTop: 10,
  },
  shareBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: colors.brandPrimary,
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
