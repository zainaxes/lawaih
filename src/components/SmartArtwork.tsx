import React, { useEffect, useState } from 'react';
import {
  Image,
  ImageStyle,
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { toDisplayImageUri } from '../services/artworkResolver';
import { getCategoryThumbnail } from '../data/categoryThumbnails';

interface SmartArtworkProps {
  uri?: string | null;
  title?: string;
  subtitle?: string;
  categoryHint?: string | null;
  size?: number;
  height?: number;
  borderRadius?: number;
  isPortrait?: boolean;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
}

const GRADIENT_THEMES: Array<[string, string]> = [
  ['#1E5A3E', '#0D291C'],
  ['#1B4965', '#0B2233'],
  ['#5A3E1E', '#24160A'],
  ['#3B2654', '#180E26'],
  ['#1E4E4A', '#0B2422'],
  ['#5C2232', '#260C14'],
];

function hashSeed(input: string): number {
  let h = 0;
  for (let i = 0; i < input.length; i++) {
    h = (h * 31 + input.charCodeAt(i)) | 0;
  }
  return Math.abs(h);
}

function getFallbackIconName(
  isCircle: boolean,
  hint: string
): React.ComponentProps<typeof Ionicons>['name'] {
  if (isCircle) return 'person-outline';
  if (/quran|surah|tilawat|book|kutub|fiqh|tafsir/i.test(hint)) return 'book-outline';
  if (/radio|live|haram|makkah|madinah/i.test(hint)) return 'radio-outline';
  if (/naat|nasheed|hamd|salam|manqabat/i.test(hint)) return 'musical-notes-outline';
  if (/dua|azkar|ramzan|tasbih/i.test(hint)) return 'moon-outline';
  return 'mic-outline';
}

export const SmartArtwork: React.FC<SmartArtworkProps> = ({
  uri,
  title,
  subtitle,
  categoryHint,
  size = 56,
  height,
  borderRadius = 6,
  isPortrait = false,
  style,
  imageStyle,
}) => {
  const isCircle = isPortrait || borderRadius >= size / 2;
  const primaryUri = toDisplayImageUri(uri);

  // For non-circular audio/category/series cards lacking a photo, use the exact matched
  // high-resolution local stock category photograph instead of plain 2-letter monogram boxes
  // or text-repeat fallbacks. Circular scholar portraits stay clean without faking faces.
  const matchedStockUri =
    !primaryUri && !isCircle && Platform.OS === 'web'
      ? getCategoryThumbnail(categoryHint || title, `${title || ''} ${subtitle || ''}`)
      : null;

  const effectiveUri = primaryUri || matchedStockUri;
  const [failed, setFailed] = useState(false);

  // Reset image error state whenever the target URI changes
  useEffect(() => {
    setFailed(false);
  }, [effectiveUri]);

  const showFallback = !effectiveUri || failed;
  const boxHeight = height ?? size;

  // Enforce top-center framing for scholar circles, explicit portraits, and Wikimedia portrait URLs
  // so faces and imamahs/turbans are never clipped at the top edge
  const useTopCrop =
    isCircle ||
    Boolean(uri && /wikimedia\.org|wikipedia\.org/i.test(uri));

  if (!showFallback && effectiveUri) {
    if (Platform.OS === 'web') {
      return (
        <div
          style={{
            width: size,
            height: boxHeight,
            borderRadius,
            overflow: 'hidden',
            backgroundColor: '#181818',
            flexShrink: 0,
            position: 'relative',
          }}
        >
          <img
            key={effectiveUri}
            src={effectiveUri}
            alt={title || subtitle || 'Lawaih artwork'}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setFailed(true)}
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: useTopCrop ? 'top center' : 'center',
              display: 'block',
              borderRadius,
            }}
          />
        </div>
      );
    }

    return (
      <View
        style={[
          styles.wrap,
          { width: size, height: boxHeight, borderRadius },
          style,
        ]}
      >
        <Image
          key={effectiveUri}
          source={{ uri: effectiveUri }}
          style={[{ width: '100%', height: '100%', borderRadius }, imageStyle]}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      </View>
    );
  }

  // Clean icon-on-gradient fallback (used only for pre-photography classical scholar circles
  // or native offline fallback — NEVER repeats card title text or renders plain 2-letter boxes)
  const seed = `${title || ''}${subtitle || ''}${categoryHint || ''}`;
  const gradientColors = GRADIENT_THEMES[hashSeed(seed) % GRADIENT_THEMES.length];
  const iconName = getFallbackIconName(isCircle, seed);
  const iconSize = Math.max(20, Math.min(44, Math.round(size * 0.36)));

  return (
    <LinearGradient
      colors={gradientColors}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.fallback,
        {
          width: size,
          height: boxHeight,
          borderRadius,
        },
        style,
      ]}
    >
      <Ionicons name={iconName} size={iconSize} color="rgba(255,255,255,0.82)" />
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    backgroundColor: '#181818',
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
});
