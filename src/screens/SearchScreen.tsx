import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { searchTracksPaginated } from '../services/catalogService';
import { TrackRow } from '../components/TrackRow';
import { SmartArtwork } from '../components/SmartArtwork';
import { Category, Reciter, Track } from '../types/catalog';

interface SearchScreenProps {
  onOpenReciter: (reciter: Reciter) => void;
}

const PAGE_SIZE = 30;

export const SearchScreen: React.FC<SearchScreenProps> = ({ onOpenReciter }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const { catalog } = useLawaih();
  const [query, setQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<Category | null>(null);

  const [tracks, setTracks] = useState<Track[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);

  const showBrowseTiles = !query.trim() && !activeCategory;

  const matchedReciters = useMemo(() => {
    if (!catalog) return [];
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return catalog.reciters
      .filter((r) => r.name.toLowerCase().includes(q))
      .slice(0, 12);
  }, [catalog, query]);

  useEffect(() => {
    if (showBrowseTiles) {
      setTracks([]);
      setHasMore(false);
      return;
    }

    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      const res = await searchTracksPaginated({
        query,
        categorySlug: activeCategory?.slug || null,
        limit: PAGE_SIZE,
        offset: 0,
        snapshot: catalog,
      });
      if (!cancelled) {
        setTracks(res.tracks);
        setHasMore(res.hasMore);
        setLoading(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [query, activeCategory, showBrowseTiles, catalog]);

  const handleLoadMore = async () => {
    if (loading || !hasMore) return;
    setLoading(true);
    const res = await searchTracksPaginated({
      query,
      categorySlug: activeCategory?.slug || null,
      limit: PAGE_SIZE,
      offset: tracks.length,
      snapshot: catalog,
    });
    setTracks((prev) => [...prev, ...res.tracks]);
    setHasMore(res.hasMore);
    setLoading(false);
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      keyboardShouldPersistTaps="handled"
    >
      <Text style={styles.headerTitle}>Search</Text>

      <View style={styles.searchBox}>
        <Ionicons name="search" size={20} color="#121212" />
        <TextInput
          style={styles.input}
          placeholder="Quran, Naat, Sunni Bayan, or Qari..."
          placeholderTextColor="#555"
          value={query}
          onChangeText={setQuery}
          returnKeyType="search"
        />
        {query.length > 0 ? (
          <TouchableOpacity onPress={() => setQuery('')}>
            <Ionicons name="close-circle" size={20} color="#555" />
          </TouchableOpacity>
        ) : null}
      </View>

      {activeCategory ? (
        <View style={styles.activeFilterRow}>
          <Text style={styles.activeFilterLabel}>
            Category: {activeCategory.name}
          </Text>
          <TouchableOpacity
            style={styles.clearBtn}
            onPress={() => setActiveCategory(null)}
          >
            <Text style={styles.clearBtnText}>Clear</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {showBrowseTiles ? (
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Browse All</Text>
          <View style={styles.tilesGrid}>
            {(catalog?.categories || []).map((cat) => {
              const grad =
                cat.gradient_colors.length >= 2
                  ? (cat.gradient_colors as [string, string])
                  : (['#1DB954', '#121212'] as [string, string]);
              return (
                <TouchableOpacity
                  key={cat.id}
                  style={[
                    styles.tileWrapper,
                    { width: isDesktop ? '23.5%' : '48%' },
                  ]}
                  onPress={() => setActiveCategory(cat)}
                  activeOpacity={0.85}
                >
                  <LinearGradient colors={grad} style={styles.tile}>
                    <Text style={styles.tileTitle}>{cat.name}</Text>
                    <Ionicons
                      name="musical-note"
                      size={36}
                      color="rgba(255,255,255,0.22)"
                      style={styles.tileWatermark}
                    />
                  </LinearGradient>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      ) : (
        <View style={styles.section}>
          {matchedReciters.length > 0 ? (
            <View style={{ marginBottom: 20 }}>
              <Text style={styles.sectionTitle}>Reciters & Scholars</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.recitersRow}
              >
                {matchedReciters.map((rec) => (
                  <TouchableOpacity
                    key={rec.id}
                    style={styles.reciterCard}
                    onPress={() => onOpenReciter(rec)}
                  >
                    <SmartArtwork
                      uri={rec.avatar_url}
                      title={rec.name}
                      size={72}
                      borderRadius={36}
                      style={{ marginBottom: 8 }}
                    />
                    <Text style={styles.reciterName} numberOfLines={1}>
                      {rec.name}
                    </Text>
                    <Text style={styles.reciterRole}>Verified</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            </View>
          ) : null}

          <Text style={styles.sectionTitle}>
            {tracks.length} {tracks.length === 1 ? 'Result' : 'Results'}
          </Text>

          {tracks.length === 0 && !loading ? (
            <Text style={styles.emptyText}>
              No matching verified Ahl-us-Sunnah & halal audio found.
            </Text>
          ) : (
            tracks.map((track, idx) => (
              <TrackRow
                key={`${track.id}-${idx}`}
                track={track}
                index={idx}
                queue={tracks}
              />
            ))
          )}

          {loading ? (
            <ActivityIndicator
              color={colors.brandPrimary}
              style={{ marginVertical: 18 }}
            />
          ) : hasMore ? (
            <TouchableOpacity style={styles.loadMoreBtn} onPress={handleLoadMore}>
              <Text style={styles.loadMoreText}>Load More (30 per page)</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.blackBg,
  },
  content: {
    padding: 16,
    paddingBottom: 120,
  },
  headerTitle: {
    color: colors.white,
    fontSize: 26,
    fontWeight: '800',
    marginBottom: 14,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.white,
    borderRadius: 8,
    paddingHorizontal: 12,
    height: 46,
    gap: 10,
    marginBottom: 18,
  },
  input: {
    flex: 1,
    color: '#121212',
    fontSize: 15,
    fontWeight: '600',
  },
  activeFilterRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: '#1f1f1f',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 8,
    marginBottom: 14,
  },
  activeFilterLabel: {
    color: colors.brandPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  clearBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    backgroundColor: '#333',
    borderRadius: 12,
  },
  clearBtnText: {
    color: colors.white,
    fontSize: 12,
    fontWeight: '600',
  },
  section: {
    marginTop: 4,
  },
  sectionTitle: {
    color: colors.white,
    fontSize: 18,
    fontWeight: '800',
    marginBottom: 12,
  },
  tilesGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  tileWrapper: {
    height: 104,
    borderRadius: 8,
    overflow: 'hidden',
  },
  tile: {
    flex: 1,
    padding: 14,
    justifyContent: 'space-between',
    position: 'relative',
  },
  tileTitle: {
    color: colors.white,
    fontSize: 16,
    fontWeight: '800',
    zIndex: 2,
  },
  tileWatermark: {
    position: 'absolute',
    right: -6,
    bottom: -6,
    transform: [{ rotate: '18deg' }],
  },
  recitersRow: {
    gap: 14,
    paddingRight: 16,
  },
  reciterCard: {
    width: 112,
    alignItems: 'center',
    backgroundColor: colors.surfaceCard,
    padding: 12,
    borderRadius: 10,
  },
  reciterName: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
    textAlign: 'center',
  },
  reciterRole: {
    color: colors.greyInactive,
    fontSize: 11,
    marginTop: 2,
  },
  emptyText: {
    color: colors.greyInactive,
    fontSize: 14,
    paddingVertical: 24,
  },
  loadMoreBtn: {
    alignSelf: 'center',
    backgroundColor: '#242424',
    paddingHorizontal: 22,
    paddingVertical: 11,
    borderRadius: 22,
    marginTop: 14,
  },
  loadMoreText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
  },
});
