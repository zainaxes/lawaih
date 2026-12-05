import React, { useState } from 'react';
import { Image, ImageStyle, StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { colors } from '../constants';

const LAWAIH_LOGO = require('../assets/images/lawaih-logo.png');

interface SmartArtworkProps {
  uri?: string | null;
  title?: string;
  subtitle?: string;
  size?: number;
  borderRadius?: number;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
}

const PALETTES: Array<[string, string]> = [
  ['#0D6E4C', '#06261B'],
  ['#1E5F74', '#0A222B'],
  ['#6B4A14', '#211504'],
  ['#2C4A3E', '#0F1B16'],
  ['#4A356B', '#171024'],
];

function pickPalette(seed = ''): [string, string] {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return PALETTES[hash % PALETTES.length];
}

export const SmartArtwork: React.FC<SmartArtworkProps> = ({
  uri,
  title,
  subtitle,
  size = 56,
  borderRadius = 6,
  style,
  imageStyle,
}) => {
  const [failed, setFailed] = useState(false);
  const showFallback = !uri || failed;
  const palette = pickPalette(title || subtitle || 'lawaih');
  const compact = size < 84;

  if (!showFallback) {
    return (
      <View
        style={[
          styles.wrap,
          { width: size, height: size, borderRadius },
          style,
        ]}
      >
        <Image
          source={{ uri: uri! }}
          style={[{ width: '100%', height: '100%', borderRadius }, imageStyle]}
          resizeMode="cover"
          // @ts-ignore - web prop to bypass external hotlink referrer blocks
          referrerPolicy="no-referrer"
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
        { width: size, height: size, borderRadius, padding: compact ? 6 : 12 },
        style,
      ]}
    >
      <Image
        source={LAWAIH_LOGO}
        style={{
          width: compact ? size * 0.52 : size * 0.34,
          height: compact ? size * 0.52 : size * 0.34,
        }}
        resizeMode="contain"
      />
      {!compact && title ? (
        <Text style={styles.fallbackTitle} numberOfLines={2}>
          {title}
        </Text>
      ) : null}
      {!compact && subtitle ? (
        <Text style={styles.fallbackSub} numberOfLines={1}>
          {subtitle}
        </Text>
      ) : null}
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
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
  fallbackTitle: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '700',
    textAlign: 'center',
    marginTop: 8,
  },
  fallbackSub: {
    color: colors.greyLight,
    fontSize: 10,
    textAlign: 'center',
    marginTop: 2,
  },
});
