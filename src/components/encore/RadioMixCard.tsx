import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, isRtlText } from '../../constants/encoreTheme';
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
  colorIndex?: number;
  imageUri?: string | null;
  circleItems?: RadioCircleItem[];
  categoryHint?: string | null;
  isLive?: boolean;
  isPlaying?: boolean;
  compact?: boolean;
  onPress: () => void;
  onPlayPress: () => void;
}

/**
 * Dull Matte Black 24/7 Haramain & Scholar Radio Card:
 * #1C1D20 matte card with subtle ceramic-teal border, single clean centered circular
 * visual on #141416 canvas (zero pastel blocks, zero flanking unrelated portraits),
 * compact top-left ● LIVE / 24/7 badges, and 2-line title + 1-line subtitle below.
 */
export const RadioMixCard: React.FC<RadioMixCardProps> = ({
  title,
  subtitle,
  badge = 'RADIO',
  imageUri,
  circleItems,
  categoryHint,
  isLive = false,
  isPlaying = false,
  compact = false,
  onPress,
  onPlayPress,
}) => {
  const cardWidth = compact ? 152 : 184;
  const artSize = cardWidth - 24;
  const centerSize = Math.round(artSize * 0.58);
  const rtl = isRtlText(title);

  const centerCircle: RadioCircleItem = circleItems?.[0] || {
    uri: imageUri,
    title,
    categoryHint,
    isPortrait: !isLive,
  };

  if (Platform.OS === 'web') {
    return (
      <div
        className="lawaih-radio-card"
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
          borderRadius: 8,
          backgroundColor: LAWAIH_TOKENS.bgSurface,
          border: '1px solid rgba(52, 136, 136, 0.28)',
          transition: 'background-color 160ms ease, border-color 160ms ease',
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          boxSizing: 'border-box',
        }}
      >
        {/* Matte Black Radio Cover Canvas */}
        <div
          style={{
            position: 'relative',
            width: artSize,
            height: artSize,
            borderRadius: 6,
            backgroundColor: LAWAIH_TOKENS.bgCanvas,
            backgroundImage:
              'radial-gradient(circle at 50% 52%, rgba(52, 136, 136, 0.16) 0%, #141416 74%)',
            border: '1px solid rgba(229, 229, 231, 0.06)',
            marginBottom: 10,
            overflow: 'hidden',
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            padding: 8,
            boxSizing: 'border-box',
          }}
        >
          {/* Top Row: LIVE / Radio icon + 24/7 or RADIO pill badge */}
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
                  backgroundColor: 'rgba(15, 17, 18, 0.80)',
                  border: '1px solid rgba(233, 20, 41, 0.42)',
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
              <Ionicons name="radio-outline" size={14} color={LAWAIH_TOKENS.accentPrimaryHover} />
            )}

            <span
              style={{
                backgroundColor: 'rgba(15, 17, 18, 0.72)',
                color: LAWAIH_TOKENS.accentPrimaryHover,
                borderRadius: 4,
                padding: '2px 6px',
                fontSize: 9.5,
                fontWeight: 800,
                letterSpacing: 0.9,
              }}
            >
              {isLive && badge === 'LIVE' ? '24/7' : badge}
            </span>
          </div>

          {/* Single Centered Visual */}
          <div
            style={{
              position: 'absolute',
              top: '53%',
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
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                width: centerSize + 12,
                height: centerSize + 12,
                borderRadius: '50%',
                border: '1px solid rgba(52, 136, 136, 0.34)',
                pointerEvents: 'none',
              }}
            />
            <div
              style={{
                position: 'relative',
                width: centerSize,
                height: centerSize,
                borderRadius: '50%',
                border: `2px solid ${LAWAIH_TOKENS.bgCanvas}`,
                boxShadow: '0 8px 20px rgba(0, 0, 0, 0.45)',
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

          {/* Hover-only Ceramic Teal Play/Pause FAB */}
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
              width: 40,
              height: 40,
              borderRadius: '50%',
              backgroundColor: LAWAIH_TOKENS.accentPrimary,
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              boxShadow: '0 8px 16px rgba(0, 0, 0, 0.45)',
              padding: 0,
              zIndex: 4,
            }}
          >
            <Ionicons
              name={isPlaying ? 'pause' : 'play'}
              size={18}
              color="#FFFFFF"
              style={isPlaying ? undefined : { marginLeft: 2 }}
            />
          </button>
        </div>

        {/* Clean 2-Line Title + 1-Line Subtitle Below Artwork */}
        <div
          dir="auto"
          title={title}
          style={{
            width: '100%',
            color: LAWAIH_TOKENS.textPrimary,
            fontSize: 14,
            fontWeight: 600,
            lineHeight: rtl ? 1.55 : 1.32,
            unicodeBidi: 'plaintext',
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
          title={subtitle}
          style={{
            width: '100%',
            color: LAWAIH_TOKENS.textSubdued,
            fontSize: 12.5,
            fontWeight: 400,
            lineHeight: 1.35,
            marginTop: 4,
            unicodeBidi: 'plaintext',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {subtitle}
        </div>
      </div>
    );
  }

  // Native fallback
  return (
    <TouchableOpacity
      style={[styles.nativeCard, { width: cardWidth }]}
      onPress={onPress}
      activeOpacity={0.85}
    >
      <View style={[styles.nativeCover, { width: artSize, height: artSize }]}>
        <Text style={styles.nativeBadge}>{isLive && badge === 'LIVE' ? '24/7' : badge}</Text>
        <View style={styles.nativeTrioRow}>
          <View
            style={[
              styles.nativeCenterCircle,
              {
                width: centerSize,
                height: centerSize,
                borderRadius: centerSize / 2,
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
        </View>
        <View style={{ height: 4 }} />
      </View>
      <Text style={styles.nativeTitle} numberOfLines={2}>
        {title}
      </Text>
      <Text style={styles.nativeSub} numberOfLines={1}>
        {subtitle}
      </Text>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  nativeCard: {
    padding: 12,
    borderRadius: 8,
    backgroundColor: LAWAIH_TOKENS.bgSurface,
    borderWidth: 1,
    borderColor: 'rgba(52, 136, 136, 0.28)',
  },
  nativeCover: {
    borderRadius: 6,
    padding: 8,
    backgroundColor: LAWAIH_TOKENS.bgCanvas,
    justifyContent: 'space-between',
    marginBottom: 10,
    overflow: 'hidden',
  },
  nativeBadge: {
    alignSelf: 'flex-end',
    color: LAWAIH_TOKENS.accentPrimaryHover,
    fontSize: 9.5,
    fontWeight: '800',
    letterSpacing: 0.9,
  },
  nativeTrioRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeCenterCircle: {
    borderWidth: 2,
    borderColor: LAWAIH_TOKENS.bgCanvas,
    overflow: 'hidden',
  },
  nativeTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  nativeSub: {
    color: LAWAIH_TOKENS.textSubdued,
    fontSize: 12.5,
    marginTop: 4,
  },
});
