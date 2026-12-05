import React, { useEffect, useState } from 'react';
import {
  Image,
  ImageStyle,
  Platform,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors } from '../constants';
import { toDisplayImageUri } from '../services/artworkResolver';

interface SmartArtworkProps {
  uri?: string | null;
  title?: string;
  subtitle?: string;
  size?: number;
  height?: number;
  borderRadius?: number;
  isPortrait?: boolean;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
}

const EMERALD_GRADIENT: [string, string] = ['#1A2E22', '#0D1912'];

function getInitials(title?: string, subtitle?: string): string {
  const source = (title || subtitle || 'L').trim();
  const words = source.split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[1][0]}`.toUpperCase();
  }
  return source.slice(0, 2).toUpperCase();
}

export const SmartArtwork: React.FC<SmartArtworkProps> = ({
  uri,
  title,
  subtitle,
  size = 56,
  height,
  borderRadius = 6,
  isPortrait = false,
  style,
  imageStyle,
}) => {
  const resolvedUri = toDisplayImageUri(uri);
  const [failed, setFailed] = useState(false);

  // Reset image error state whenever the target URI changes (e.g. PlayerBar track switch)
  useEffect(() => {
    setFailed(false);
  }, [resolvedUri]);

  const showFallback = !resolvedUri || failed;
  const boxHeight = height ?? size;
  const compact = size < 72;

  // Enforce top-center framing for scholar circles, explicit portraits, and Wikimedia portrait URLs
  // so faces and imamahs/turbans are never clipped at the top edge
  const useTopCrop =
    isPortrait ||
    borderRadius >= size / 2 ||
    Boolean(uri && /wikimedia\.org|wikipedia\.org/i.test(uri));

  if (!showFallback && resolvedUri) {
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
            key={resolvedUri}
            src={resolvedUri}
            alt={title || subtitle || 'Lawaih artwork'}
            loading="lazy"
            decoding="async"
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
          key={resolvedUri}
          source={{ uri: resolvedUri }}
          style={[{ width: '100%', height: '100%', borderRadius }, imageStyle]}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      </View>
    );
  }

  // Final fallback: minimalist dark emerald typographic tile (#1A2E22 gradient)
  return (
    <LinearGradient
      colors={EMERALD_GRADIENT}
      start={{ x: 0, y: 0 }}
      end={{ x: 1, y: 1 }}
      style={[
        styles.fallback,
        {
          width: size,
          height: boxHeight,
          borderRadius,
          padding: compact ? 4 : 12,
        },
        style,
      ]}
    >
      {compact ? (
        <Text
          style={[
            styles.initials,
            { fontSize: Math.max(12, Math.round(size * 0.34)) },
          ]}
          numberOfLines={1}
        >
          {getInitials(title, subtitle)}
        </Text>
      ) : (
        <View style={styles.typoWrap}>
          <View style={styles.accentRule} />
          <Text
            style={[
              styles.fallbackTitle,
              size >= 140 && styles.fallbackTitleLg,
            ]}
            numberOfLines={3}
          >
            {title || subtitle || 'Lawaih'}
          </Text>
          {subtitle ? (
            <Text style={styles.fallbackSub} numberOfLines={2}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      )}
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
  initials: {
    color: colors.white,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  typoWrap: {
    width: '100%',
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  accentRule: {
    width: 24,
    height: 2,
    borderRadius: 1,
    backgroundColor: '#1ED760',
    marginBottom: 8,
  },
  fallbackTitle: {
    color: colors.white,
    fontSize: 12.5,
    lineHeight: 16,
    fontWeight: '700',
    textAlign: 'left',
  },
  fallbackTitleLg: {
    fontSize: 14,
    lineHeight: 19,
  },
  fallbackSub: {
    color: 'rgba(255,255,255,0.72)',
    fontSize: 10.5,
    lineHeight: 14,
    fontWeight: '500',
    textAlign: 'left',
    marginTop: 4,
  },
});
