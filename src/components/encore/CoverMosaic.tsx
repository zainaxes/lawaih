import React from 'react';
import { StyleSheet, View } from 'react-native';
import { Track } from '../../types/catalog';
import { SmartArtwork } from '../SmartArtwork';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface CoverMosaicProps {
  tracks: Track[];
  title: string;
  size?: number;
  borderRadius?: number;
}

export const CoverMosaic: React.FC<CoverMosaicProps> = ({
  tracks,
  title,
  size = 48,
  borderRadius = 4,
}) => {
  const uniqueTracks: Track[] = [];
  const seen = new Set<string>();
  for (const t of tracks) {
    const key = t.cover_url || `${t.id}-${t.title}`;
    if (!seen.has(key)) {
      seen.add(key);
      uniqueTracks.push(t);
    }
    if (uniqueTracks.length >= 4) break;
  }

  if (uniqueTracks.length < 4) {
    const first = uniqueTracks[0];
    return (
      <SmartArtwork
        uri={first?.cover_url}
        title={title}
        subtitle={first?.reciter?.name}
        size={size}
        borderRadius={borderRadius}
      />
    );
  }

  const cell = Math.floor(size / 2);

  return (
    <View
      style={[
        styles.grid,
        { width: size, height: size, borderRadius },
      ]}
    >
      {uniqueTracks.slice(0, 4).map((t) => (
        <SmartArtwork
          key={t.id}
          uri={t.cover_url}
          title={t.title}
          subtitle={t.reciter?.name}
          size={cell}
          borderRadius={0}
        />
      ))}
    </View>
  );
};

const styles = StyleSheet.create({
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    overflow: 'hidden',
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
  },
});
