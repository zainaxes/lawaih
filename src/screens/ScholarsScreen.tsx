import React, { useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { SmartArtwork } from '../components/SmartArtwork';
import { getCanonicalScholarAvatar } from '../utils/catalogHygiene';

interface ScholarsScreenProps {
  onNavigate: (path: string) => void;
}

type ScholarFilter = 'all' | 'qaris' | 'scholars';

export const ScholarsScreen: React.FC<ScholarsScreenProps> = ({ onNavigate }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const { catalog, followedScholarIds } = useLawaih();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ScholarFilter>('all');

  const trackCountByReciter = useMemo(() => {
    const map = new Map<string, number>();
    for (const t of catalog?.tracks || []) {
      if (!t.reciter_id) continue;
      map.set(t.reciter_id, (map.get(t.reciter_id) || 0) + 1);
    }
    return map;
  }, [catalog?.tracks]);

  const scholars = useMemo(() => {
    const all = catalog?.reciters || [];
    const q = query.trim().toLowerCase();
    const followedSet = new Set(followedScholarIds);

    const filtered = all.filter((r) => {
      if (q && !r.name.toLowerCase().includes(q) && !(r.bio || '').toLowerCase().includes(q)) {
        return false;
      }
      if (filter === 'qaris') {
        return /\bqari\b|\bsheikh\b|\bshaykh\b|\balafasy\b|\bminshawi\b|\bhussary\b|\bsudais\b|\bghamdi\b|\bshuraim\b|\bbasit\b/i.test(
          `${r.name} ${r.bio || ''}`
        );
      }
      if (filter === 'scholars') {
        return !/\bqari\b|\balafasy\b|\bminshawi\b|\bhussary\b|\bsudais\b|\bghamdi\b|\bshuraim\b|\bbasit\b/i.test(
          r.name
        );
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const aFol = followedSet.has(a.id) ? 1 : 0;
      const bFol = followedSet.has(b.id) ? 1 : 0;
      if (aFol !== bFol) return bFol - aFol;
      const aPhoto = a.avatar_url ? 1 : 0;
      const bPhoto = b.avatar_url ? 1 : 0;
      if (aPhoto !== bPhoto) return bPhoto - aPhoto;
      const aCount = trackCountByReciter.get(a.id) || 0;
      const bCount = trackCountByReciter.get(b.id) || 0;
      if (aCount !== bCount) return bCount - aCount;
      return a.name.localeCompare(b.name);
    });
  }, [catalog?.reciters, query, filter, followedScholarIds, trackCountByReciter]);

  if (Platform.OS === 'web') {
    const avatarSize = isDesktop ? 132 : 104;
    return (
      <div
        style={{
          minHeight: '100%',
          backgroundColor: ENCORE.bgBase,
          padding: isDesktop ? '24px 28px 64px' : '16px 16px 144px',
          display: 'flex',
          flexDirection: 'column',
          gap: 20,
        }}
      >
        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 14,
          }}
        >
          <div>
            <h1
              style={{
                margin: 0,
                color: ENCORE.textPrimary,
                fontSize: isDesktop ? 32 : 24,
                fontWeight: 800,
                letterSpacing: -0.6,
              }}
            >
              Scholars &amp; Qaris
            </h1>
            <p
              style={{
                margin: '4px 0 0',
                color: ENCORE.textSecondary,
                fontSize: 13.5,
              }}
            >
              {scholars.length} verified Ahl-us-Sunnah scholars, Khutaba &amp; Quran reciters
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              backgroundColor: ENCORE.bgElevated,
              borderRadius: 9999,
              padding: '0 14px',
              height: 40,
              minWidth: isDesktop ? 280 : '100%',
              border: `1px solid ${ENCORE.borderSubtle}`,
            }}
          >
            <Ionicons name="search" size={16} color={ENCORE.textSecondary} />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter scholars or Qaris..."
              style={{
                flex: 1,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: ENCORE.textPrimary,
                fontSize: 14,
              }}
            />
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'scholars', label: 'Scholars & Khutaba' },
              { id: 'qaris', label: 'Quran Qaris' },
            ] as const
          ).map((pill) => {
            const active = filter === pill.id;
            return (
              <button
                key={pill.id}
                type="button"
                onClick={() => setFilter(pill.id)}
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 600,
                  backgroundColor: active ? '#FFFFFF' : ENCORE.bgChip,
                  color: active ? '#000000' : ENCORE.textPrimary,
                }}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isDesktop
              ? 'repeat(auto-fill, minmax(172px, 1fr))'
              : 'repeat(2, minmax(0, 1fr))',
            gap: isDesktop ? 18 : 12,
          }}
        >
          {scholars.map((rec) => {
            const count = trackCountByReciter.get(rec.id) || 0;
            return (
              <button
                key={rec.id}
                type="button"
                onClick={() => onNavigate(`/scholar/${encodeURIComponent(rec.slug)}`)}
                className="encore-card-hover"
                style={{
                  backgroundColor: ENCORE.bgCardSolid,
                  border: 'none',
                  borderRadius: 8,
                  padding: 14,
                  cursor: 'pointer',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: 10,
                }}
              >
                <SmartArtwork
                  uri={getCanonicalScholarAvatar(rec)}
                  seedId={rec.id}
                  categoryHint={rec.slug}
                  title={rec.name}
                  variant="scholar"
                  size={avatarSize}
                  borderRadius={avatarSize / 2}
                  isPortrait
                />
                <div style={{ width: '100%' }}>
                  <div
                    style={{
                      color: ENCORE.textPrimary,
                      fontSize: 14.5,
                      fontWeight: 700,
                      whiteSpace: 'nowrap',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                    }}
                  >
                    {rec.name}
                  </div>
                  <div
                    style={{
                      color: ENCORE.textSecondary,
                      fontSize: 12.5,
                      marginTop: 2,
                    }}
                  >
                    {count > 0
                      ? `${count} ${count === 1 ? 'track' : 'tracks'}`
                      : 'Verified Scholar'}
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <ScrollView
      style={styles.nativeRoot}
      contentContainerStyle={styles.nativeContent}
    >
      <Text style={styles.nativeTitle}>Scholars &amp; Qaris</Text>
      <TextInput
        value={query}
        onChangeText={setQuery}
        placeholder="Filter scholars or Qaris..."
        placeholderTextColor={ENCORE.textSecondary}
        style={styles.nativeInput}
      />
      <View style={styles.nativeGrid}>
        {scholars.map((rec) => {
          const count = trackCountByReciter.get(rec.id) || 0;
          return (
            <TouchableOpacity
              key={rec.id}
              style={styles.nativeCard}
              onPress={() => onNavigate(`/scholar/${encodeURIComponent(rec.slug)}`)}
              activeOpacity={0.85}
            >
              <SmartArtwork
                uri={rec.avatar_url}
                title={rec.name}
                variant="scholar"
                size={96}
                borderRadius={48}
                isPortrait
              />
              <Text style={styles.nativeName} numberOfLines={1}>
                {rec.name}
              </Text>
              <Text style={styles.nativeSub}>
                {count > 0 ? `${count} ${count === 1 ? 'track' : 'tracks'}` : 'Verified Scholar'}
              </Text>
            </TouchableOpacity>
          );
        })}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  nativeRoot: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
  },
  nativeContent: {
    padding: 16,
    paddingBottom: 140,
  },
  nativeTitle: {
    color: ENCORE.textPrimary,
    fontSize: 24,
    fontWeight: '800',
    marginBottom: 12,
  },
  nativeInput: {
    backgroundColor: ENCORE.bgElevated,
    color: ENCORE.textPrimary,
    borderRadius: 9999,
    paddingHorizontal: 14,
    height: 40,
    marginBottom: 16,
  },
  nativeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  nativeCard: {
    width: '47%',
    backgroundColor: ENCORE.bgCardSolid,
    borderRadius: 8,
    padding: 12,
    alignItems: 'center',
  },
  nativeName: {
    color: ENCORE.textPrimary,
    fontSize: 13.5,
    fontWeight: '700',
    marginTop: 8,
  },
  nativeSub: {
    color: ENCORE.textSecondary,
    fontSize: 12,
    marginTop: 2,
  },
});
