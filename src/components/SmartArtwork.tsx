import React, { useEffect, useState } from 'react';
import {
  Image,
  ImageStyle,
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
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
}

const PALETTES: Array<[string, string]> = [
  ['#164A3B', '#0B211A'],
  ['#1B3E52', '#0B1A24'],
  ['#4A381D', '#1C140A'],
  ['#253D34', '#0F1915'],
  ['#372B4D', '#15101F'],
  ['#3B2D26', '#17110E'],
];

function pickPalette(seed = ''): [string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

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
  const palette = pickPalette(title || subtitle || 'lawaih');
  const compact = size < 72;

  if (!showFallback && resolvedUri) {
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

  return (
    <LinearGradient
      colors={palette}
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
    backgroundColor: '#242424',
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
    backgroundColor: 'rgba(255,255,255,0.35)',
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
