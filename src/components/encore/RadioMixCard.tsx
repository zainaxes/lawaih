import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE, isRtlText } from '../../constants/encoreTheme';
import { RADIO_CARD_ACCENTS, RADIO_CARD_PALETTE } from '../../data/categoryThumbnails';
import { SmartArtwork } from '../SmartArtwork';
import { LAWAIH_TOKENS } from '../../theme/tokens';

export interface RadioCircleItem {
  uri?: string | null;
  title?: string;
  categoryHint?: string | null;
  isPortrait?: boolean;
}

export interface RadioMixCardProps {
  title: string;
  subtitle: string;
  badge?: 'RADIO' | 'MIX' | 'LIVE';
  colorIndex: number;
  imageUri?: string | null;
  /**
   * Spotify-style trio of 3 distinct circular images: [center, left, right].
   * Center is elevated in front; left & right flank neatly behind it.
   */
  circleItems?: [RadioCircleItem, RadioCircleItem, RadioCircleItem] | RadioCircleItem[];
  categoryHint?: string | null;
  isLive?: boolean;
  isPlaying?: boolean;
  compact?: boolean;
  onPress: () => void;
  onPlayPress: () => void;
}

/**
 * Pixel-matched Spotify "Popular Radio" editorial color-block card:
 * vibrant pastel/editorial canvas, 3 overlapping circular portraits
 * (larger center circle flanked by two slightly smaller circles behind it),
 * crisp RADIO / MIX / LIVE label top-right, bold #111111 title bottom-left,
 * and hover-only green Play FAB.
 */
export const RadioMixCard: React.FC<RadioMixCardProps> = ({
  title,
  subtitle,
  badge = 'RADIO',
  colorIndex,
  imageUri,
  circleItems,
  categoryHint,
  isLive = false,
  isPlaying = false,
  compact = false,
  onPress,
  onPlayPress,
}) => {
  const cardWidth = compact ? 148 : 184;
  const artSize = cardWidth - 24;
  const paletteIdx = Math.abs(colorIndex) % RADIO_CARD_PALETTE.length;
  const bgHex = RADIO_CARD_PALETTE[paletteIdx];
  const accentHex = RADIO_CARD_ACCENTS[paletteIdx % RADIO_CARD_ACCENTS.length];

  const isSingleCircle = Array.isArray(circleItems) && circleItems.length === 1;
  // Proportions matching Spotify's 3-circle Radio artwork or dignified single Haramain emblem
  const centerSize = Math.round(artSize * (isSingleCircle ? 0.58 : 0.48));
  const sideSize = Math.round(artSize * 0.37);
  const sideEdgeOffset = Math.round(artSize * 0.045);
  const rtl = isRtlText(title);

  // Resolve circular entries: [center] or [center, left, right]
  const centerCircle: RadioCircleItem = circleItems?.[0] || {
    uri: imageUri,
    title,
    categoryHint,
    isPortrait: !isLive,
  };
  const leftCircle: RadioCircleItem | null = isSingleCircle
    ? null
    : circleItems?.[1] || {
        uri: null,
        title: `${title} Left`,
        categoryHint: categoryHint || 'quran',
        isPortrait: false,
      };
  const rightCircle: RadioCircleItem | null = isSingleCircle
    ? null
    : circleItems?.[2] || {
        uri: null,
        title: `${title} Right`,
        categoryHint: categoryHint || 'bayans',
        isPortrait: false,
      };

  if (Platform.OS === 'web') {
    return (
      <div
        className="encore-card"
        role="button"
        tabIndex={0}
        onClick={onPress}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onPress();
          }
        }}
        style={{
          width: cardWidth,
          flexShrink: 0,
          padding: 12,
          borderRadius: ENCORE.radiusCard,
          backgroundColor: 'transparent',
          transition: 'background-color 200ms ease',
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        {/* Dark Editorial Radio Cover */}
        <div
          style={{
            position: 'relative',
            width: artSize,
            height: artSize,
            borderRadius: ENCORE.radiusCard,
            backgroundColor: bgHex,
            backgroundImage:
              `radial-gradient(circle at 18% 14%, ${accentHex}26 0%, rgba(15,17,18,0) 58%), linear-gradient(160deg, rgba(255,255,255,0.05) 0%, rgba(15,17,18,0.42) 100%)`,
            border: '1px solid rgba(111, 179, 179, 0.2)',
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.48)',
            marginBottom: 10,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: 10,
            boxSizing: 'border-box',
          }}
        >
          {/* Subtle architectural tonal arc */}
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              inset: 0,
              pointerEvents: 'none',
              background:
                `radial-gradient(ellipse 95% 58% at 50% 47%, ${accentHex}18 0%, rgba(0,0,0,0) 72%)`,
              zIndex: 0,
            }}
          />

          {/* Top Row: Subtle radio/live indicator left + RADIO / LIVE label top-right */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              zIndex: 3,
            }}
          >
            {isLive ? (
              <span
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                  backgroundColor: 'rgba(15, 17, 18, 0.85)',
                  border: '1px solid rgba(233, 20, 41, 0.45)',
                  color: LAWAIH_TOKENS.textPrimary,
                  borderRadius: 4,
                  padding: '2px 6px',
                  fontSize: 9.5,
                  fontWeight: 800,
                  letterSpacing: 0.6,
                }}
              >
                <span
                  className="encore-live-dot"
                  style={{
                    width: 5,
                    height: 5,
                    borderRadius: '50%',
                    backgroundColor: ENCORE.accentLive,
                  }}
                />
                LIVE
              </span>
            ) : (
              <Ionicons name="radio-outline" size={14} color={accentHex} />
            )}

            <span
              style={{
                color: accentHex,
                fontSize: 9.5,
                fontWeight: 800,
                letterSpacing: 1.15,
              }}
            >
              {isLive && badge === 'LIVE' ? '24/7' : badge}
            </span>
          </div>

          {/* Centered Emblem (Single Dignified Circle or 3-Circle Trio) */}
          <div
            style={{
              position: 'absolute',
              top: isSingleCircle ? '53%' : '52%',
              left: 0,
              right: 0,
              height: centerSize + 12,
              transform: 'translateY(-50%)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              pointerEvents: 'none',
              zIndex: 1,
            }}
          >
            {isSingleCircle ? (
              <div
                aria-hidden="true"
                style={{
                  position: 'absolute',
                  width: centerSize + 14,
                  height: centerSize + 14,
                  borderRadius: '50%',
                  border: `1px solid ${accentHex}40`,
                  pointerEvents: 'none',
                }}
              />
            ) : null}

            {/* Left Flanking Circle (only in 3-circle mix mode) */}
            {leftCircle ? (
              <div
                style={{
                  position: 'absolute',
                  left: sideEdgeOffset,
                  width: sideSize,
                  height: sideSize,
                  borderRadius: '50%',
                  border: `2.5px solid ${bgHex}`,
                  boxShadow: '0 6px 14px rgba(0, 0, 0, 0.28)',
                  overflow: 'hidden',
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                  zIndex: 1,
                }}
              >
                <SmartArtwork
                  uri={leftCircle.uri}
                  title={leftCircle.title || title}
                  categoryHint={leftCircle.categoryHint || categoryHint}
                  size={sideSize}
                  borderRadius={sideSize / 2}
                  isPortrait={leftCircle.isPortrait ?? true}
                />
              </div>
            ) : null}

            {/* Right Flanking Circle (only in 3-circle mix mode) */}
            {rightCircle ? (
              <div
                style={{
                  position: 'absolute',
                  right: sideEdgeOffset,
                  width: sideSize,
                  height: sideSize,
                  borderRadius: '50%',
                  border: `2.5px solid ${bgHex}`,
                  boxShadow: '0 6px 14px rgba(0, 0, 0, 0.28)',
                  overflow: 'hidden',
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                  zIndex: 1,
                }}
              >
                <SmartArtwork
                  uri={rightCircle.uri}
                  title={rightCircle.title || title}
                  categoryHint={rightCircle.categoryHint || categoryHint}
                  size={sideSize}
                  borderRadius={sideSize / 2}
                  isPortrait={rightCircle.isPortrait ?? true}
                />
              </div>
            ) : null}

            {/* Center Primary Circle (Elevated Front & Crisp Cutout Ring) */}
            <div
              style={{
                position: 'relative',
                width: centerSize,
                height: centerSize,
                borderRadius: '50%',
                border: `3px solid ${bgHex}`,
                boxShadow: '0 10px 22px rgba(0, 0, 0, 0.38)',
                overflow: 'hidden',
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                zIndex: 2,
              }}
            >
              <SmartArtwork
                uri={centerCircle.uri}
                title={centerCircle.title || title}
                categoryHint={centerCircle.categoryHint || categoryHint}
                size={centerSize}
                borderRadius={centerSize / 2}
                isPortrait={centerCircle.isPortrait ?? !isLive}
              />
            </div>
          </div>

          {/* Hover-only Deep Ceramic Teal Play/Pause FAB (clean bottom-right corner, zero text overlap) */}
          <button
            type="button"
            aria-label={isPlaying ? `Pause ${title}` : `Play ${title}`}
            className={`encore-card-fab${isPlaying ? ' is-playing' : ''}`}
            onClick={(e) => {
              e.stopPropagation();
              onPlayPress();
            }}
            style={{
              position: 'absolute',
              right: 8,
              bottom: 8,
              width: 44,
              height: 44,
              borderRadius: '50%',
              backgroundColor: ENCORE.accentPrimary,
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              boxShadow: '0 8px 16px rgba(0, 0, 0, 0.35)',
              padding: 0,
              zIndex: 4,
            }}
          >
            <Ionicons
              name={isPlaying ? 'pause' : 'play'}
              size={20}
              color="#FFFFFF"
              style={isPlaying ? undefined : { marginLeft: 2 }}
            />
          </button>
        </div>

        {/* Clean Title + Subtitle Below Card (2-line readable station title, zero awkward mid-word ellipsis) */}
        <div
          dir="auto"
          title={title}
          style={{
            width: '100%',
            color: ENCORE.textPrimary,
            fontSize: 14.5,
            fontWeight: 600,
            lineHeight: rtl ? 1.55 : 1.32,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            textAlign: rtl ? 'right' : 'left',
          }}
        >
          {title}
        </div>
        <div
          dir="auto"
          style={{
            width: '100%',
            color: ENCORE.textSecondary,
            fontSize: 13,
            fontWeight: 400,
            lineHeight: 1.4,
            marginTop: 4,
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {subtitle}
        </div>
      </div>
    );
  }

  // Native fallback with 3 overlapping circular portraits
  return (
    <TouchableOpacity
      style={[styles.nativeCard, { width: cardWidth }]}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <View
        style={[
          styles.nativeCover,
          { width: artSize, height: artSize, backgroundColor: bgHex },
        ]}
      >
        <Text style={styles.nativeBadge}>{badge}</Text>
        <View style={styles.nativeTrioRow}>
          {leftCircle ? (
            <View
              style={[
                styles.nativeSideCircle,
                {
                  width: sideSize,
                  height: sideSize,
                  borderRadius: sideSize / 2,
                  borderColor: bgHex,
                  marginRight: -16,
                },
              ]}
            >
              <SmartArtwork
                uri={leftCircle.uri}
                title={leftCircle.title || title}
                size={sideSize}
                borderRadius={sideSize / 2}
                isPortrait={leftCircle.isPortrait ?? true}
              />
            </View>
          ) : null}
          <View
            style={[
              styles.nativeCenterCircle,
              {
                width: centerSize,
                height: centerSize,
                borderRadius: centerSize / 2,
                borderColor: bgHex,
              },
            ]}
          >
            <SmartArtwork
              uri={centerCircle.uri}
              title={centerCircle.title || title}
              size={centerSize}
              borderRadius={centerSize / 2}
              isPortrait={centerCircle.isPortrait ?? !isLive}
            />
          </View>
          {rightCircle ? (
            <View
              style={[
                styles.nativeSideCircle,
                {
                  width: sideSize,
                  height: sideSize,
                  borderRadius: sideSize / 2,
                  borderColor: bgHex,
                  marginLeft: -16,
                },
              ]}
            >
              <SmartArtwork
                uri={rightCircle.uri}
                title={rightCircle.title || title}
                size={sideSize}
                borderRadius={sideSize / 2}
                isPortrait={rightCircle.isPortrait ?? true}
              />
            </View>
          ) : null}
        </View>
        <View style={{ height: 4 }} />
      </View>
      <Text style={styles.nativeTitle} numberOfLines={2}>
        {title}
      </Text>
      <Text style={styles.nativeSub} numberOfLines={2}>
        {subtitle}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  nativeCard: {
    padding: 12,
  },
  nativeCover: {
    borderRadius: 6,
    padding: 10,
    justifyContent: 'space-between',
    marginBottom: 10,
    overflow: 'hidden',
  },
  nativeBadge: {
    alignSelf: 'flex-end',
    color: LAWAIH_TOKENS.accentWarm,
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 1,
  },
  nativeTrioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeSideCircle: {
    borderWidth: 2,
    overflow: 'hidden',
    zIndex: 1,
  },
  nativeCenterCircle: {
    borderWidth: 2.5,
    overflow: 'hidden',
    zIndex: 2,
  },
  nativeCoverTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  nativeTitle: {
    color: ENCORE.textPrimary,
    fontSize: 15,
    fontWeight: '600',
  },
  nativeSub: {
    color: ENCORE.textSecondary,
    fontSize: 13,
    marginTop: 4,
  },
});
