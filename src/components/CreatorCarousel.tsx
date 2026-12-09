import React from 'react';
import { Platform, useWindowDimensions, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LAWAIH_TOKENS, TABULAR_NUMS_STYLE } from '../theme/tokens';
import { SmartArtwork } from './SmartArtwork';

export interface CategoryCreatorItem {
  id: string;
  name: string;
  slug: string;
  avatar_url?: string | null;
  verified_badge?: boolean;
  role?: string | null;
  creator_role?: string | null;
  monthly_listeners?: number | null;
  category_track_count?: number | null;
}

interface CreatorCarouselProps {
  category: string;
  creators: CategoryCreatorItem[];
  loading?: boolean;
  onNavigate: (path: string) => void;
}

function resolveCreatorsHeading(category: string): string {
  const c = category.toLowerCase();
  if (c === 'quran') return 'Renowned Qaris';
  if (c === 'naats' || c === 'nasheeds' || c === 'naat') return 'Naat Khawans & Munshids';
  if (c === 'bayans' || c === 'bayan') return 'Scholars & Speakers';
  return 'Featured Creators';
}

export const CreatorCarousel: React.FC<CreatorCarouselProps> = ({
  category,
  creators,
  loading = false,
  onNavigate,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  if (Platform.OS !== 'web') {
    return <View />;
  }

  if (!loading && creators.length === 0) {
    return null;
  }

  const heading = resolveCreatorsHeading(category);
  const avatarSize = isDesktop ? 128 : 104;

  return (
    <section style={{ display: 'flex', flexDirection: 'column', gap: 14, minWidth: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <h2
          style={{
            margin: 0,
            color: LAWAIH_TOKENS.textPrimary,
            fontSize: isDesktop ? 22 : 18,
            fontWeight: 700,
            letterSpacing: -0.4,
          }}
        >
          {heading}
        </h2>
        <button
          type="button"
          onClick={() => onNavigate('/scholars')}
          style={{
            background: 'transparent',
            border: 'none',
            color: LAWAIH_TOKENS.textSubdued,
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
            padding: 0,
          }}
        >
          Show all
        </button>
      </div>

      {loading ? (
        <div
          className="encore-no-scrollbar"
          style={{ display: 'flex', gap: isDesktop ? 18 : 14, overflowX: 'auto', paddingBottom: 4 }}
        >
          {Array.from({ length: 6 }).map((_, idx) => (
            <div
              key={idx}
              style={{
                width: avatarSize + 16,
                flexShrink: 0,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <div
                className="encore-skeleton"
                style={{
                  width: avatarSize,
                  height: avatarSize,
                  borderRadius: '50%',
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                }}
              />
              <div
                className="encore-skeleton"
                style={{ height: 13, width: '78%', borderRadius: 4, backgroundColor: LAWAIH_TOKENS.bgSurface }}
              />
            </div>
          ))}
        </div>
      ) : (
        <div
          className="encore-no-scrollbar"
          style={{
            display: 'flex',
            gap: isDesktop ? 18 : 14,
            overflowX: 'auto',
            scrollSnapType: 'x mandatory',
            paddingBottom: 6,
          }}
        >
          {creators.map((creator) => {
            const count = Number(creator.category_track_count) || 0;
            const subtitle =
              count > 0
                ? `${count} ${count === 1 ? 'recording' : 'recordings'}`
                : category === 'quran'
                ? 'Qari'
                : category === 'naats'
                ? 'Naat Khawan'
                : 'Scholar';

            return (
              <button
                key={creator.id}
                type="button"
                onClick={() => onNavigate(`/scholar/${encodeURIComponent(creator.slug || creator.id)}`)}
                style={{
                  width: avatarSize + 16,
                  flexShrink: 0,
                  scrollSnapAlign: 'start',
                  background: 'transparent',
                  border: 'none',
                  padding: '6px 4px',
                  borderRadius: 10,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 8,
                  textAlign: 'center',
                }}
              >
                <div
                  style={{
                    width: avatarSize,
                    height: avatarSize,
                    borderRadius: '50%',
                    overflow: 'hidden',
                    backgroundColor: LAWAIH_TOKENS.bgSurface,
                    border: '1px solid rgba(255, 255, 255, 0.08)',
                  }}
                >
                  <SmartArtwork
                    uri={creator.avatar_url}
                    seedId={creator.id}
                    title={creator.name}
                    categoryHint={creator.slug || category}
                    size={avatarSize}
                    borderRadius={avatarSize / 2}
                    isPortrait
                  />
                </div>
                <div style={{ width: '100%', minWidth: 0 }}>
                  <div
                    style={{
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13.5,
                      fontWeight: 600,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      gap: 4,
                    }}
                  >
                    <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {creator.name}
                    </span>
                    {creator.verified_badge ? (
                      <Ionicons
                        name="checkmark-circle"
                        size={13}
                        color={LAWAIH_TOKENS.accentPrimaryHover}
                        style={{ flexShrink: 0 }}
                      />
                    ) : null}
                  </div>
                  <div
                    style={{
                      ...TABULAR_NUMS_STYLE,
                      color: LAWAIH_TOKENS.textSubdued,
                      fontSize: 12,
                      marginTop: 2,
                    }}
                  >
                    {subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
};
