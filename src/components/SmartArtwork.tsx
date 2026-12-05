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
import { isRtlText } from '../constants/encoreTheme';
import { toDisplayImageUri } from '../services/artworkResolver';
import { getCategoryThumbnail } from '../data/categoryThumbnails';

export type ArtworkVariant = 'auto' | 'category' | 'track' | 'book' | 'scholar';

interface SmartArtworkProps {
  uri?: string | null;
  title?: string;
  subtitle?: string;
  subject?: string;
  categoryHint?: string | null;
  seedId?: string | null;
  scholarAvatarUri?: string | null;
  variant?: ArtworkVariant;
  size?: number;
  height?: number;
  borderRadius?: number;
  isPortrait?: boolean;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
}

// 16 rich editorial Spotify-grade track palettes (unique deterministic pick per track.id)
const EDITORIAL_TRACK_PALETTES: Array<{ bg: [string, string]; accent: string }> = [
  { bg: ['#1B5E3F', '#0B2418'], accent: '#1ED760' },
  { bg: ['#1D4E6B', '#0A1E2B'], accent: '#56CCF2' },
  { bg: ['#6A2E35', '#260E12'], accent: '#F2994A' },
  { bg: ['#432B66', '#170D26'], accent: '#BB86FC' },
  { bg: ['#5E4419', '#231808'], accent: '#F2C94C' },
  { bg: ['#1A535C', '#092126'], accent: '#4ECDC4' },
  { bg: ['#2A4858', '#0E1C24'], accent: '#6FCF97' },
  { bg: ['#5D2A42', '#210D17'], accent: '#FF9EBB' },
  { bg: ['#3D405B', '#161826'], accent: '#E07A5F' },
  { bg: ['#284B36', '#0D1E14'], accent: '#81B29A' },
  { bg: ['#5C3D2E', '#22150E'], accent: '#E09F3E' },
  { bg: ['#1F3B73', '#0B1730'], accent: '#64B5F6' },
  { bg: ['#4E2A4F', '#1D0E1E'], accent: '#CE93D8' },
  { bg: ['#2B5853', '#0F2421'], accent: '#80CBC4' },
  { bg: ['#643A2A', '#26140D'], accent: '#FFAB91' },
  { bg: ['#234F32', '#0B1D12'], accent: '#A5D6A7' },
];

// 12 classical Islamic hardcover bookbinding palettes (unique deterministic pick per book.id)
const BOOKBINDING_PALETTES: Array<{ spine: string; cover: [string, string]; foil: string }> = [
  { spine: '#0B2619', cover: ['#14452F', '#0A2217'], foil: '#D4AF37' },
  { spine: '#340F17', cover: ['#581B28', '#2A0B12'], foil: '#E2C275' },
  { spine: '#0E1F38', cover: ['#183661', '#0B1A30'], foil: '#D9B96B' },
  { spine: '#2D1C0E', cover: ['#4E3219', '#23150A'], foil: '#E5C37A' },
  { spine: '#1E1433', cover: ['#36245C', '#180F2B'], foil: '#D8BD74' },
  { spine: '#0E2A2D', cover: ['#184B50', '#0B2326'], foil: '#D4B76A' },
  { spine: '#2E1525', cover: ['#522642', '#26101E'], foil: '#DFC178' },
  { spine: '#1B2E1E', cover: ['#2F5234', '#162718'], foil: '#D7BA6E' },
  { spine: '#2F1F18', cover: ['#54382B', '#261812'], foil: '#E3C680' },
  { spine: '#142436', cover: ['#223D5C', '#101D2C'], foil: '#D5B86D' },
  { spine: '#30230D', cover: ['#523C16', '#261B09'], foil: '#EAD08B' },
  { spine: '#1A2421', cover: ['#2E403B', '#141D1B'], foil: '#D4B668' },
];

function hashSeed(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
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
  subject,
  categoryHint,
  seedId,
  scholarAvatarUri,
  variant = 'auto',
  size = 56,
  height,
  borderRadius = 6,
  isPortrait = false,
  style,
  imageStyle,
}) => {
  const boxHeight = height ?? size;
  const isCircle = variant === 'scholar' || isPortrait || borderRadius >= size / 2;
  const isBookCard =
    variant === 'book' ||
    (!isCircle && boxHeight > size * 1.2);
  const isTrackCard = variant === 'track';
  const isCategoryTile = variant === 'category';

  const primaryUri = toDisplayImageUri(uri);
  const scholarPhotoUri = toDisplayImageUri(scholarAvatarUri);

  // Use matched stock category photography ONLY for explicit category tiles (Quick-Picks,
  // Browse All, Category headers) — NEVER reuse stock photos across individual books or tracks.
  const matchedStockUri =
    !primaryUri && isCategoryTile && !isBookCard && !isTrackCard && !isCircle && Platform.OS === 'web'
      ? getCategoryThumbnail(categoryHint || title, `${title || ''} ${subtitle || ''}`)
      : null;

  // Keep track cards visually distinct: only use a genuine unique episode cover_url here;
  // when none exists, fall through to our unique ID-seeded editorial track cover with a
  // small circular scholar portrait badge instead of repeating the same full-bleed portrait.
  const effectiveUri = primaryUri || matchedStockUri;
  const usingScholarPhoto = false;

  const [retryDirect, setRetryDirect] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setRetryDirect(false);
    setFailed(false);
  }, [effectiveUri]);

  const directHttpsFallback = (() => {
    if (!effectiveUri || !effectiveUri.startsWith('/api/img?url=')) return null;
    try {
      const raw = decodeURIComponent(effectiveUri.slice('/api/img?url='.length));
      return /^https:\/\//i.test(raw) ? raw : null;
    } catch {
      return null;
    }
  })();

  const activeSrc = retryDirect && directHttpsFallback ? directHttpsFallback : effectiveUri;
  const showFallback = !activeSrc || failed;

  const handleImageError = () => {
    if (!retryDirect && directHttpsFallback) {
      setRetryDirect(true);
    } else {
      setFailed(true);
    }
  };

  // Enforce top-center framing for scholar circles, portraits, Wikipedia/Wikimedia, and YouTube avatars
  // so faces and imamahs/turbans are never clipped at the top edge.
  const useTopCrop =
    isCircle ||
    usingScholarPhoto ||
    Boolean(
      (uri || scholarAvatarUri) &&
        /wikimedia\.org|wikipedia\.org|googleusercontent\.com|ggpht\.com/i.test(
          `${uri || ''} ${scholarAvatarUri || ''}`
        )
    );

  if (!showFallback && activeSrc) {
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
            key={activeSrc}
            src={activeSrc}
            alt={title || subtitle || 'Lawaih artwork'}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={handleImageError}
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
          key={activeSrc}
          source={{ uri: activeSrc }}
          style={[{ width: '100%', height: '100%', borderRadius }, imageStyle]}
          resizeMode="cover"
          onError={() => setFailed(true)}
        />
      </View>
    );
  }

  const seed = `${seedId || ''}|${title || ''}|${subtitle || ''}|${categoryHint || ''}`;
  const hash = hashSeed(seed);

  // ============================================================================
  // UNIQUE PER-BOOK TYPOGRAPHIC HARDCOVER BINDING (seeded by book.id)
  // ============================================================================
  if (Platform.OS === 'web' && isBookCard) {
    const pal = BOOKBINDING_PALETTES[hash % BOOKBINDING_PALETTES.length];
    const rtl = isRtlText(title || '');
    const isTiny = size < 72;
    const cleanSubject = (subject || (categoryHint && categoryHint !== 'books' ? categoryHint : '') || 'SUNNI KUTUB')
      .toUpperCase()
      .slice(0, 18);
    const authorLine = (subtitle || '').split('·')[0].trim();

    return (
      <div
        style={{
          width: size,
          height: boxHeight,
          borderRadius,
          overflow: 'hidden',
          position: 'relative',
          flexShrink: 0,
          background: `linear-gradient(145deg, ${pal.cover[0]} 0%, ${pal.cover[1]} 100%)`,
          border: '1px solid rgba(255,255,255,0.1)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: isTiny ? '6px 6px 6px 10px' : '14px 12px 12px 18px',
          boxSizing: 'border-box',
        }}
      >
        {/* Left hardcover spine strip */}
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 0,
            width: isTiny ? 5 : 10,
            backgroundColor: pal.spine,
            borderRight: '1px solid rgba(255,255,255,0.12)',
          }}
        />
        {/* Subtle inner gold foil frame */}
        {!isTiny ? (
          <div
            aria-hidden="true"
            style={{
              position: 'absolute',
              top: 7,
              right: 7,
              bottom: 7,
              left: 14,
              border: `1px solid ${pal.foil}40`,
              borderRadius: Math.max(2, borderRadius - 2),
              pointerEvents: 'none',
            }}
          />
        ) : null}

        {isTiny ? (
          <div
            style={{
              flex: 1,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <Ionicons name="book-outline" size={20} color={pal.foil} />
          </div>
        ) : (
          <>
            <div
              style={{
                color: pal.foil,
                fontSize: 9.5,
                fontWeight: 800,
                letterSpacing: 1,
                textTransform: 'uppercase',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {cleanSubject}
            </div>

            <div
              dir={rtl ? 'rtl' : 'ltr'}
              style={{
                color: '#FFFFFF',
                fontSize: rtl ? 15 : 13.5,
                fontWeight: 800,
                lineHeight: rtl ? 1.55 : 1.28,
                textAlign: rtl ? 'right' : 'left',
                fontFamily: rtl
                  ? "'Noto Naskh Arabic', 'Noto Nastaliq Urdu', sans-serif"
                  : "'Plus Jakarta Sans', sans-serif",
                display: '-webkit-box',
                WebkitLineClamp: 4,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                marginTop: 6,
                marginBottom: 6,
              }}
            >
              {title || 'Sunni Manuscript'}
            </div>

            <div
              style={{
                borderTop: `1px solid ${pal.foil}44`,
                paddingTop: 6,
                color: 'rgba(255,255,255,0.78)',
                fontSize: 10.5,
                fontWeight: 600,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {authorLine || 'Classical Scholar'}
            </div>
          </>
        )}
      </div>
    );
  }

  // ============================================================================
  // UNIQUE PER-TRACK EDITORIAL COVER (seeded by track.id + optional scholar badge)
  // ============================================================================
  const pal = EDITORIAL_TRACK_PALETTES[hash % EDITORIAL_TRACK_PALETTES.length];
  const iconName = getFallbackIconName(isCircle, seed);
  const iconSize = Math.max(20, Math.min(44, Math.round(size * 0.36)));

  if (Platform.OS === 'web' && isTrackCard && size >= 64) {
    const rtl = isRtlText(title || '');
    const ringOffset = (hash % 3) * 14;
    const badgeSize = Math.max(24, Math.min(40, Math.round(size * 0.24)));
    const catLabel = (categoryHint || 'AUDIO')
      .replace(/[-_]+/g, ' ')
      .toUpperCase()
      .slice(0, 16);

    return (
      <div
        style={{
          width: size,
          height: boxHeight,
          borderRadius,
          overflow: 'hidden',
          position: 'relative',
          flexShrink: 0,
          background: `linear-gradient(${125 + (hash % 45)}deg, ${pal.bg[0]} 0%, ${pal.bg[1]} 100%)`,
          border: '1px solid rgba(255,255,255,0.09)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: size >= 130 ? 14 : 10,
          boxSizing: 'border-box',
        }}
      >
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            width: size * 0.9,
            height: size * 0.9,
            borderRadius: '50%',
            border: `1.5px solid ${pal.accent}33`,
            top: -size * 0.35 + ringOffset,
            right: -size * 0.28,
            pointerEvents: 'none',
          }}
        />
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            width: size * 0.55,
            height: size * 0.55,
            borderRadius: '50%',
            background: `radial-gradient(circle, ${pal.accent}28 0%, transparent 72%)`,
            bottom: -size * 0.12,
            left: -size * 0.12,
            pointerEvents: 'none',
          }}
        />

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            zIndex: 1,
          }}
        >
          <span
            style={{
              color: pal.accent,
              fontSize: size >= 130 ? 9.5 : 8,
              fontWeight: 800,
              letterSpacing: 1,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              maxWidth: '78%',
            }}
          >
            {catLabel}
          </span>
          <Ionicons name={iconName} size={size >= 130 ? 15 : 12} color={`${pal.accent}CC`} />
        </div>

        <div
          dir={rtl ? 'rtl' : 'ltr'}
          style={{
            zIndex: 1,
            color: '#FFFFFF',
            fontSize: size >= 130 ? (rtl ? 15 : 13.5) : 11,
            fontWeight: 800,
            lineHeight: rtl ? 1.55 : 1.24,
            textAlign: rtl ? 'right' : 'left',
            fontFamily: rtl
              ? "'Noto Naskh Arabic', 'Noto Nastaliq Urdu', sans-serif"
              : "'Plus Jakarta Sans', sans-serif",
            display: '-webkit-box',
            WebkitLineClamp: 3,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
            textShadow: '0 1px 8px rgba(0,0,0,0.35)',
          }}
        >
          {title || 'Lawaih Audio'}
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 6,
            zIndex: 1,
          }}
        >
          <span
            style={{
              color: 'rgba(255,255,255,0.75)',
              fontSize: size >= 130 ? 10.5 : 9,
              fontWeight: 600,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              flex: 1,
              minWidth: 0,
            }}
          >
            {subtitle || ''}
          </span>
          {scholarPhotoUri ? (
            <div
              style={{
                width: badgeSize,
                height: badgeSize,
                borderRadius: '50%',
                overflow: 'hidden',
                flexShrink: 0,
                border: `1.5px solid ${pal.accent}`,
                boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
              }}
            >
              <img
                src={scholarPhotoUri}
                alt={subtitle || title || ''}
                loading="lazy"
                decoding="async"
                referrerPolicy="no-referrer"
                style={{
                  width: '100%',
                  height: '100%',
                  objectFit: 'cover',
                  objectPosition: 'top center',
                  display: 'block',
                }}
              />
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  // Crisp 2-letter monogram avatar for scholars without a portrait photo (e.g. ABDUL KHAN -> AK)
  if (Platform.OS === 'web' && isCircle && title && title.trim().length > 0) {
    const words = title
      .trim()
      .replace(/^(allama|maulana|mufti|hafiz|qari|sheikh|shaykh|haji|dr|syed|pir|peer|imam)\s+/i, '')
      .split(/\s+/)
      .filter(Boolean);
    const initials =
      words.length >= 2
        ? `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase()
        : (words[0] || title.trim()).slice(0, 2).toUpperCase();
    const fontSize = Math.max(13, Math.min(44, Math.round(size * 0.36)));
    return (
      <div
        style={{
          width: size,
          height: boxHeight,
          borderRadius,
          overflow: 'hidden',
          flexShrink: 0,
          background: `linear-gradient(135deg, ${pal.bg[0]} 0%, ${pal.bg[1]} 100%)`,
          border: `1.5px solid ${pal.accent}55`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: '#FFFFFF',
          fontSize,
          fontWeight: 800,
          letterSpacing: 0.5,
          userSelect: 'none',
          boxSizing: 'border-box',
        }}
      >
        {initials}
      </div>
    );
  }

  return (
    <LinearGradient
      colors={pal.bg}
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
