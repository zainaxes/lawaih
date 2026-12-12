import React, { useEffect, useRef, useState } from 'react';
import {
  Image,
  ImageStyle,
  Platform,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { isRtlText } from '../constants/encoreTheme';
import { toDisplayImageUri } from '../services/artworkResolver';
import { getCategoryThumbnail } from '../data/categoryThumbnails';
import {
  getScholarInitials,
  isWatermarkedCoverUrl,
  normalizeAuthorName,
  normalizeBookTitle,
  resolveScholarAvatar,
  splitBilingualTitle,
} from '../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../theme/tokens';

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
  fill?: boolean;
  borderRadius?: number;
  isPortrait?: boolean;
  style?: StyleProp<ViewStyle>;
  imageStyle?: StyleProp<ImageStyle>;
}

// 16 rich editorial Spotify-grade track palettes (unique deterministic pick per track.id)
const EDITORIAL_TRACK_PALETTES: Array<{ bg: [string, string]; accent: string }> = [
  { bg: ['#1B5E3F', '#0B2418'], accent: LAWAIH_TOKENS.accentPrimary },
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
  { spine: LAWAIH_TOKENS.bgVoid, cover: [LAWAIH_TOKENS.bgElevated, LAWAIH_TOKENS.bgEditorial], foil: LAWAIH_TOKENS.accentWarm },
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
  if (/naat|nasheed|hamd|salam|manqabat|vocals/i.test(hint)) return 'mic-outline';
  if (/dua|azkar|sabah|masaa|ramzan|tasbih/i.test(hint)) return 'moon-outline';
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
  fill = false,
  borderRadius = 6,
  isPortrait = false,
  style,
  imageStyle,
}) => {
  const boxHeight = height ?? size;
  const webWidth = fill ? '100%' : size;
  const webHeight = fill ? '100%' : boxHeight;
  const isCircle = variant === 'scholar' || isPortrait || borderRadius >= size / 2;
  const isBookCard =
    variant === 'book' ||
    (!isCircle && boxHeight > size * 1.2);
  const isTrackCard = variant === 'track';
  const isCategoryTile = variant === 'category';

  const canonicalScholarRaw = isCircle
    ? resolveScholarAvatar({ id: seedId, slug: categoryHint, avatar_url: uri })
    : uri;
  const rawBlockedBook = isBookCard && isWatermarkedCoverUrl(uri, title);
  const primaryUri = rawBlockedBook ? null : toDisplayImageUri(canonicalScholarRaw);
  const scholarPhotoUri = toDisplayImageUri(
    scholarAvatarUri
      ? resolveScholarAvatar({ id: seedId, slug: categoryHint, avatar_url: scholarAvatarUri })
      : null
  );

  // Use matched stock category photography ONLY for explicit category tiles (Quick-Picks,
  // Browse All, Category headers) — NEVER reuse stock photos across individual books or tracks.
  const matchedStockUri =
    !primaryUri && isCategoryTile && !isBookCard && !isTrackCard && !isCircle && Platform.OS === 'web'
      ? getCategoryThumbnail(categoryHint || title, `${title || ''} ${subtitle || ''}`)
      : null;

  // Clean Spotify-style zero-text artwork: use episode cover_url when available,
  // otherwise use the scholar's real portrait photo full-bleed (Home shelves already
  // enforce max 1 track per scholar so every card in a row has a distinct photo).
  const effectiveUri = primaryUri || (isTrackCard ? scholarPhotoUri : null) || matchedStockUri;
  const usingScholarPhoto = !primaryUri && isTrackCard && Boolean(scholarPhotoUri);

  const [retryDirect, setRetryDirect] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setRetryDirect(false);
    setFailed(false);
    setLoaded(false);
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

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
      return;
    }
    if (!activeSrc || !isBookCard) return;
    // Prevent slow/stalled third-party book cover scans from keeping an image pending forever
    const timer = setTimeout(() => {
      if (!imgRef.current || !imgRef.current.complete || imgRef.current.naturalWidth === 0) {
        setFailed(true);
      }
    }, 7500);
    return () => clearTimeout(timer);
  }, [activeSrc, isBookCard]);

  const handleImageError = () => {
    if (!retryDirect && directHttpsFallback) {
      setRetryDirect(true);
      setLoaded(false);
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

  const seed = `${seedId || ''}|${title || ''}|${subtitle || ''}|${categoryHint || ''}`;
  const hash = hashSeed(seed);

  const renderEditorialBookCover = (asUnderlay = false) => {
    const pal = BOOKBINDING_PALETTES[hash % BOOKBINDING_PALETTES.length];
    const rtl = isRtlText(title || '');
    const isTiny = size < 72;
    const cleanSubject = (
      subject ||
      (categoryHint && categoryHint !== 'books' ? categoryHint : '') ||
      'SUNNI KUTUB'
    )
      .toUpperCase()
      .slice(0, 18);
    const authorLine = normalizeAuthorName((subtitle || '').split('·')[0].trim(), 'Classical Scholar');
    const cleanBookTitle = normalizeBookTitle(title, 'Sunni Manuscript');
    const bilingualParts = splitBilingualTitle(cleanBookTitle);

    return (
      <div
        aria-hidden={asUnderlay ? 'true' : undefined}
        style={{
          position: asUnderlay ? 'absolute' : 'relative',
          inset: asUnderlay ? 0 : undefined,
          width: asUnderlay ? '100%' : webWidth,
          height: asUnderlay ? '100%' : webHeight,
          borderRadius,
          overflow: 'hidden',
          flexShrink: 0,
          background: `linear-gradient(145deg, ${pal.cover[0]} 0%, ${pal.cover[1]} 100%)`,
          border: '1px solid rgba(111, 179, 179, 0.18)',
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          padding: isTiny ? '6px 6px 6px 10px' : '14px 12px 12px 18px',
          boxSizing: 'border-box',
        }}
      >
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
          <div style={{ flex: 1, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <svg width="20" height="20" viewBox="0 0 40 40" fill="none" aria-hidden="true">
              <rect x="9" y="9" width="22" height="22" rx="2" stroke={pal.foil} strokeWidth="1.6" />
              <rect
                x="9"
                y="9"
                width="22"
                height="22"
                rx="2"
                transform="rotate(45 20 20)"
                stroke={pal.foil}
                strokeWidth="1.6"
              />
              <circle cx="20" cy="20" r="3" fill={pal.foil} />
            </svg>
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

            {bilingualParts ? (
              <div style={{ marginTop: 6, marginBottom: 6, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <bdi
                  dir="ltr"
                  style={{
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 13,
                    fontWeight: 700,
                    lineHeight: 1.25,
                    textAlign: 'left',
                    unicodeBidi: 'isolate',
                    fontFamily: "'Plus Jakarta Sans', sans-serif",
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {bilingualParts.latin}
                </bdi>
                <bdi
                  dir="rtl"
                  style={{
                    color: pal.foil,
                    fontSize: 14.5,
                    fontWeight: 600,
                    lineHeight: 1.6,
                    textAlign: 'right',
                    unicodeBidi: 'isolate',
                    fontFamily: "'Noto Naskh Arabic', 'Noto Nastaliq Urdu', sans-serif",
                    display: '-webkit-box',
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: 'vertical',
                    overflow: 'hidden',
                  }}
                >
                  {bilingualParts.rtl}
                </bdi>
              </div>
            ) : (
              <div
                dir="auto"
                style={{
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: rtl ? 15 : 13.5,
                  fontWeight: 800,
                  lineHeight: rtl ? 1.55 : 1.28,
                  textAlign: rtl ? 'right' : 'left',
                  unicodeBidi: 'plaintext',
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
                {cleanBookTitle}
              </div>
            )}

            <div
              dir="auto"
              style={{
                borderTop: `1px solid ${pal.foil}44`,
                paddingTop: 6,
                color: 'rgba(255,255,255,0.78)',
                fontSize: 10.5,
                fontWeight: 600,
                unicodeBidi: 'plaintext',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {authorLine}
            </div>
          </>
        )}
      </div>
    );
  };

  if (!showFallback && activeSrc) {
    if (Platform.OS === 'web') {
      const initials = isCircle ? getScholarInitials(title) : '';
      const monoSize = Math.max(13, Math.min(44, Math.round(size * 0.36)));
      const fadeUntilLoaded = isCircle || isBookCard;
      return (
        <div
          style={{
            width: webWidth,
            height: webHeight,
            borderRadius,
            overflow: 'hidden',
            backgroundColor: isCircle ? LAWAIH_TOKENS.bgElevated : LAWAIH_TOKENS.bgEditorial,
            flexShrink: 0,
            position: 'relative',
          }}
        >
          {isCircle ? (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: monoSize,
                fontWeight: 700,
                letterSpacing: 0.5,
                userSelect: 'none',
                borderRadius,
                border: '1px solid rgba(52, 136, 136, 0.28)',
                boxSizing: 'border-box',
              }}
            >
              {initials}
            </div>
          ) : isBookCard ? (
            renderEditorialBookCover(true)
          ) : null}
          <img
            ref={imgRef}
            key={activeSrc}
            src={activeSrc}
            alt={title || subtitle || 'Taffarus artwork'}
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            onError={handleImageError}
            style={{
              position: 'relative',
              zIndex: 1,
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              objectPosition: useTopCrop ? 'top center' : 'center',
              display: 'block',
              borderRadius,
              opacity: fadeUntilLoaded ? (loaded ? 1 : 0) : 1,
              transition: fadeUntilLoaded ? 'opacity 200ms ease' : undefined,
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

  // ============================================================================
  // UNIQUE PER-BOOK TYPOGRAPHIC HARDCOVER BINDING (seeded by book.id)
  // ============================================================================
  if (Platform.OS === 'web' && isBookCard) {
    return renderEditorialBookCover(false);
  }

  // ============================================================================
  // UNIQUE PER-TRACK EDITORIAL COVER (seeded by track.id + optional scholar badge)
  // ============================================================================
  const pal = EDITORIAL_TRACK_PALETTES[hash % EDITORIAL_TRACK_PALETTES.length];
  const iconName = getFallbackIconName(isCircle, seed);
  const iconSize = Math.max(20, Math.min(44, Math.round(size * 0.36)));

  // Crisp 2-letter monogram avatar for scholars without a portrait photo (calm dark ceramic teal)
  if (Platform.OS === 'web' && isCircle) {
    const initials = getScholarInitials(title);
    const fontSize = Math.max(13, Math.min(44, Math.round(size * 0.36)));
    return (
      <div
        style={{
          width: webWidth,
          height: webHeight,
          borderRadius,
          overflow: 'hidden',
          flexShrink: 0,
          backgroundColor: LAWAIH_TOKENS.bgElevated,
          border: '1px solid rgba(52, 136, 136, 0.35)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: LAWAIH_TOKENS.textPrimary,
          fontSize,
          fontWeight: 700,
          letterSpacing: 0.5,
          userSelect: 'none',
          boxSizing: 'border-box',
        }}
      >
        {initials}
      </div>
    );
  }

  // Minimal high-craft typographic fallback cover (zero geometric clipart SVGs, zero inner double border)
  if (Platform.OS === 'web') {
    const isTiny = size < 64;
    const rawLabel = (title || subtitle || 'Taffarus').trim();
    const monogram = rawLabel
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'L';
    const eyebrow = (subtitle || categoryHint || '').trim();
    const tonalGradients = [
      'linear-gradient(155deg, #1B292A 0%, #16181B 100%)',
      'linear-gradient(155deg, #1F242B 0%, #141416 100%)',
      'linear-gradient(155deg, #24211C 0%, #161514 100%)',
      'linear-gradient(155deg, #172323 0%, #141416 100%)',
    ];
    const surfaceBg = tonalGradients[Math.abs(hash) % tonalGradients.length];

    return (
      <div
        style={{
          width: webWidth,
          height: webHeight,
          borderRadius,
          overflow: 'hidden',
          position: 'relative',
          flexShrink: 0,
          background: surfaceBg,
          border: '1px solid rgba(229, 229, 231, 0.08)',
          display: 'flex',
          flexDirection: 'column',
          alignItems: isTiny ? 'center' : 'flex-start',
          justifyContent: isTiny ? 'center' : 'flex-end',
          padding: isTiny ? 0 : Math.max(12, Math.round(size * 0.085)),
          boxSizing: 'border-box',
        }}
      >
        {isTiny ? (
          <span
            dir="auto"
            style={{
              color: LAWAIH_TOKENS.textSecondary,
              fontSize: Math.max(11, Math.round(size * 0.34)),
              fontWeight: 700,
              letterSpacing: '0.02em',
              unicodeBidi: 'plaintext',
              userSelect: 'none',
            }}
          >
            {monogram}
          </span>
        ) : (
          <div style={{ width: '100%', maxWidth: '100%', minWidth: 0, overflow: 'hidden', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {eyebrow ? (
              <div
                dir="auto"
                style={{
                  color: LAWAIH_TOKENS.accentPrimaryHover,
                  fontSize: 9.5,
                  fontWeight: 700,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  display: '-webkit-box',
                  WebkitLineClamp: 2,
                  WebkitBoxOrient: 'vertical',
                  overflow: 'hidden',
                  wordBreak: 'break-word',
                  unicodeBidi: 'plaintext',
                }}
              >
                {eyebrow}
              </div>
            ) : null}
            <div
              dir="auto"
              style={{
                color: LAWAIH_TOKENS.textHeading,
                fontSize: Math.max(12.5, Math.min(16, Math.round(size * 0.085))),
                fontWeight: 700,
                lineHeight: 1.25,
                letterSpacing: '-0.015em',
                unicodeBidi: 'plaintext',
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
                wordBreak: 'break-word',
              }}
            >
              {rawLabel}
            </div>
          </div>
        )}
      </div>
    );
  }

  return (
    <LinearGradient
      colors={[LAWAIH_TOKENS.bgEditorial, LAWAIH_TOKENS.bgVoid]}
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
      <Ionicons name={iconName} size={iconSize} color="#5CA6A6" />
    </LinearGradient>
  );
};

const styles = StyleSheet.create({
  wrap: {
    overflow: 'hidden',
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
  },
  fallback: {
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.08)',
  },
});
