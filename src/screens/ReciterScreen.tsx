import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { searchTracksPaginated } from '../services/catalogService';
import { TrackRow } from '../components/TrackRow';
import { SmartArtwork } from '../components/SmartArtwork';
import { Reciter, Track } from '../types/catalog';

interface ReciterScreenProps {
  reciter: Reciter;
  onBack: () => void;
}

const PAGE_SIZE = 30;

export const ReciterScreen: React.FC<ReciterScreenProps> = ({
  reciter,
  onBack,
}) => {
  const { catalog, playTrack } = useLawaih();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    searchTracksPaginated({
      reciterId: reciter.id,
      limit: PAGE_SIZE,
      offset: 0,
      snapshot: catalog,
    }).then((res) => {
      if (!cancelled) {
        setTracks(res.tracks);
        setHasMore(res.hasMore);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [reciter.id, catalog]);

  const handleLoadMore = async () => {
    if (loading || !hasMore) return;
    setLoading(true);
    const res = await searchTracksPaginated({
      reciterId: reciter.id,
      limit: PAGE_SIZE,
      offset: tracks.length,
      snapshot: catalog,
    });
    setTracks((prev) => [...prev, ...res.tracks]);
    setHasMore(res.hasMore);
    setLoading(false);
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.content}>
      <LinearGradient colors={['#1D4E3B', '#121212']} style={styles.hero}>
        <TouchableOpacity onPress={onBack} style={styles.backBtn}>
          <Ionicons name="arrow-back" size={24} color={colors.white} />
        </TouchableOpacity>

        <View style={styles.profileRow}>
          <SmartArtwork
            uri={reciter.avatar_url}
            title={reciter.name}
            size={96}
            borderRadius={48}
          />
          <View style={styles.meta}>
            {reciter.verified_badge ? (
              <View style={styles.verifiedRow}>
                <Ionicons name="checkmark-circle" size={16} color="#3D91F4" />
                <Text style={styles.verifiedText}>
                  Verified Ahl-us-Sunnah Contributor
                </Text>
              </View>
            ) : null}
            <Text style={styles.name}>{reciter.name}</Text>
            <Text style={styles.listeners}>
              {reciter.monthly_listeners_display}
            </Text>
          </View>
        </View>

        {reciter.bio ? <Text style={styles.bio}>{reciter.bio}</Text> : null}

        {tracks.length > 0 ? (
          <TouchableOpacity
            style={styles.playBtn}
            onPress={() => playTrack(tracks[0], tracks)}
          >
            <Ionicons name="play" size={20} color="#000" />
            <Text style={styles.playBtnText}>Play All ({tracks.length})</Text>
          </TouchableOpacity>
        ) : null}
      </LinearGradient>

      <View style={styles.list}>
        <Text style={styles.sectionTitle}>Reflections</Text>
        {tracks.map((track, idx) => (
          <TrackRow
            key={`${track.id}-${idx}`}
            track={track}
            index={idx}
            queue={tracks}
          />
        ))}
        {loading ? (
          <ActivityIndicator
            color={colors.brandPrimary}
            style={{ marginVertical: 18 }}
          />
        ) : hasMore ? (
          <TouchableOpacity style={styles.loadMoreBtn} onPress={handleLoadMore}>
            <Text style={styles.loadMoreText}>Load More</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.blackBg,
  },
  content: {
    paddingBottom: 120,
  },
  hero: {
    padding: 20,
    paddingTop: 18,
  },
  backBtn: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  profileRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  meta: {
    flex: 1,
  },
  verifiedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  verifiedText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '600',
  },
  name: {
    color: colors.white,
    fontSize: 24,
    fontWeight: '800',
  },
  listeners: {
    color: colors.greyLight,
    fontSize: 13,
    marginTop: 4,
  },
  bio: {
    color: colors.greyLight,
    fontSize: 13.5,
    lineHeight: 20,
    marginTop: 14,
  },
  playBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 8,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 24,
    marginTop: 16,
  },
  playBtnText: {
    color: '#000',
    fontSize: 14,
    fontWeight: '700',
  },
  list: {
    paddingHorizontal: 10,
    paddingTop: 14,
  },
  sectionTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
    paddingHorizontal: 14,
    marginBottom: 8,
  },
  loadMoreBtn: {
    alignSelf: 'center',
    backgroundColor: '#242424',
    paddingHorizontal: 22,
    paddingVertical: 10,
    borderRadius: 20,
    marginTop: 12,
  },
  loadMoreText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
});
