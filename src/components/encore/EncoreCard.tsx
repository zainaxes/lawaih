import React from 'react';
import { Platform, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE, isRtlText } from '../../constants/encoreTheme';
import { LAWAIH_TOKENS, TABULAR_NUMS_STYLE } from '../../theme/tokens';
import { ArtworkVariant, SmartArtwork } from '../SmartArtwork';
import { bilingualClampStyle, splitBilingualTitle } from '../../utils/catalogHygiene';

export type EncoreCardShape = 'square' | 'circle' | 'portrait';

interface EncoreCardProps {
  title: string;
  subtitle?: string;
  subject?: string;
  imageUri?: string | null;
  scholarAvatarUri?: string | null;
  seedId?: string | null;
  variant?: ArtworkVariant;
  categoryHint?: string | null;
  shape?: EncoreCardShape;
  isPlaying?: boolean;
  isLive?: boolean;
  compact?: boolean;
  onPress: () => void;
  onPlayPress?: () => void;
  onContextMenu?: (e: any) => void;
}

export const EncoreCard: React.FC<EncoreCardProps> = ({
  title,
  subtitle,
  subject,
  imageUri,
  scholarAvatarUri,
  seedId,
  variant,
  categoryHint,
  shape = 'square',
  isPlaying = false,
  isLive = false,
  compact = false,
  onPress,
  onPlayPress,
  onContextMenu,
}) => {
  const cardWidth = compact ? 152 : 184;
  const artWidth = shape === 'portrait' ? (compact ? 128 : 152) : cardWidth - 24;
  const artHeight = shape === 'portrait' ? (compact ? 192 : 228) : artWidth;
  const artRadius =
    shape === 'circle' ? artWidth / 2 : 6;
  const resolvedVariant: ArtworkVariant =
    variant ||
    (shape === 'circle'
      ? 'scholar'
      : shape === 'portrait'
      ? 'book'
      : 'track');
  const rtlTitle = isRtlText(title);
  const bilingualTitle = splitBilingualTitle(title);

  if (Platform.OS === 'web') {
    return (
      <div
        className="encore-card"
        role="button"
        tabIndex={0}
        onClick={onPress}
        onContextMenu={(e) => {
          if (onContextMenu) {
            e.preventDefault();
            onContextMenu(e);
          }
        }}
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
          border: '1px solid rgba(229, 229, 231, 0.08)',
          transition: 'background-color 160ms ease, border-color 160ms ease',
          cursor: 'pointer',
          display: 'flex',
          flexDirection: 'column',
          alignItems: shape === 'portrait' ? 'center' : 'stretch',
          boxSizing: 'border-box',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: artWidth,
            height: artHeight,
            borderRadius: artRadius,
            boxShadow: '0 8px 24px rgba(0, 0, 0, 0.5)',
            marginBottom: 10,
            overflow: 'visible',
          }}
        >
          <SmartArtwork
            uri={imageUri}
            title={title}
            subtitle={subtitle}
            subject={subject}
            seedId={seedId}
            scholarAvatarUri={scholarAvatarUri}
            variant={resolvedVariant}
            categoryHint={categoryHint}
            size={artWidth}
            height={artHeight}
            borderRadius={artRadius}
            isPortrait={shape === 'circle'}
          />
          {isLive ? (
            <div
              style={{
                position: 'absolute',
                top: 8,
                left: 8,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
                backgroundColor: 'rgba(0, 0, 0, 0.78)',
                borderRadius: 4,
                padding: '3px 7px',
              }}
            >
              <span
                className="encore-live-dot"
                style={{
                  width: 6,
                  height: 6,
                  borderRadius: '50%',
                  backgroundColor: ENCORE.accentLive,
                }}
              />
              <span
                style={{
                  color: '#FFFFFF',
                  fontSize: 10,
                  fontWeight: 700,
                  letterSpacing: 0.6,
                }}
              >
                LIVE
              </span>
            </div>
          ) : null}

          {onPlayPress ? (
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
                boxShadow: '0 8px 20px rgba(0, 0, 0, 0.45)',
                padding: 0,
              }}
            >
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={18}
                color="#FFFFFF"
                style={isPlaying ? undefined : { marginLeft: 2 }}
              />
            </button>
          ) : null}
        </div>

        {bilingualTitle ? (
          <div
            title={title}
            style={{
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            <bdi
              dir="ltr"
              style={{
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 14,
                fontWeight: 600,
                lineHeight: 1.3,
                textAlign: 'left',
                unicodeBidi: 'isolate',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {bilingualTitle.latin}
            </bdi>
            <bdi
              dir="rtl"
              style={{
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 14,
                fontWeight: 600,
                lineHeight: 1.6,
                textAlign: 'right',
                unicodeBidi: 'isolate',
                fontFamily: "'Noto Naskh Arabic', 'Noto Nastaliq Urdu', sans-serif",
                paddingRight: 2,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {bilingualTitle.rtl}
            </bdi>
          </div>
        ) : (
          <div
            dir="auto"
            className="bidi-text"
            title={title}
            style={{
              width: '100%',
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 14.5,
              fontWeight: 600,
              lineHeight: rtlTitle ? 1.55 : 1.32,
              textAlign: rtlTitle ? 'right' : 'left',
              unicodeBidi: 'plaintext',
              paddingRight: rtlTitle ? 2 : 0,
              ...bilingualClampStyle(2),
            }}
          >
            {title}
          </div>
        )}

        {subtitle ? (
          <div
            dir="auto"
            className="bidi-text"
            style={{
              ...TABULAR_NUMS_STYLE,
              width: '100%',
              color: LAWAIH_TOKENS.textSubdued,
              fontSize: 12.5,
              fontWeight: 400,
              lineHeight: 1.4,
              marginTop: 4,
              textAlign: isRtlText(subtitle) ? 'right' : 'left',
              unicodeBidi: 'plaintext',
              ...bilingualClampStyle(2),
            }}
          >
            {subtitle}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <TouchableOpacity
      style={[styles.nativeCard, { width: cardWidth }]}
      onPress={onPress}
      activeOpacity={0.82}
    >
      <View
        style={[
          styles.nativeArtWrap,
          { width: artWidth, height: artHeight, borderRadius: artRadius },
        ]}
      >
        <SmartArtwork
          uri={imageUri}
          title={title}
          subtitle={subtitle}
          categoryHint={categoryHint}
          size={artWidth}
          height={artHeight}
          borderRadius={artRadius}
          isPortrait={shape === 'circle'}
        />
        {onPlayPress && isPlaying ? (
          <TouchableOpacity
            style={styles.nativeFab}
            onPress={(e) => {
              e.stopPropagation();
              onPlayPress();
            }}
          >
            <Ionicons name="pause" size={20} color="#FFFFFF" />
          </TouchableOpacity>
        ) : null}
      </View>
      <Text style={styles.nativeTitle} numberOfLines={1}>
        {title}
      </Text>
      {subtitle ? (
        <Text style={styles.nativeSub} numberOfLines={2}>
          {subtitle}
        </Text>
      ) : null}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  nativeCard: {
    padding: 12,
    borderRadius: ENCORE.radiusCard,
  },
  nativeArtWrap: {
    marginBottom: 10,
    position: 'relative',
  },
  nativeFab: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: ENCORE.accentGreen,
    alignItems: 'center',
    justifyContent: 'center',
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
    lineHeight: 18,
  },
});
