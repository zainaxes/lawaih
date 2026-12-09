import React, { useEffect, useMemo, useState } from 'react';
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
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { SmartArtwork } from '../components/SmartArtwork';
import {
  getCanonicalScholarAvatar,
  getScholarRoleLabel,
  isExcludedScholar,
  resolveScholarRole,
  ScholarRole,
} from '../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface ScholarsScreenProps {
  onNavigate: (path: string) => void;
}

type ScholarFilter = 'all' | 'scholars' | 'qaris' | 'naat_khwans';

const PAGE_SIZE = 48;

function normalizeSearchStr(val: string): string {
  return String(val || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\b(mishari|meshary)\b/g, 'mishary')
    .replace(/\b(alafasi|afasi|afasy)\b/g, 'alafasy')
    .replace(/\b(sudaes|assudais|alsudaes)\b/g, 'sudais')
    .replace(/\b(husary)\b/g, 'hussary')
    .replace(/\b(minshavi)\b/g, 'minshawi')
    .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export const ScholarsScreen: React.FC<ScholarsScreenProps> = ({ onNavigate }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const { catalog, followedScholarIds } = useLawaih();

  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<ScholarFilter>('all');
  const [visibleCount, setVisibleCount] = useState<number>(PAGE_SIZE);

  // Reset pagination whenever filter or search query changes
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [query, filter]);

  const { trackCountByReciter, trackCategoriesByReciter, synthesizedFromTracks } = useMemo(() => {
    const counts = new Map<string, number>();
    const cats = new Map<string, string[]>();
    const existingIds = new Set((catalog?.reciters || []).map((r) => r.id));
    const extras = new Map<string, NonNullable<typeof catalog>['reciters'][number]>();

    for (const t of catalog?.tracks || []) {
      if (!t.reciter_id) continue;
      counts.set(t.reciter_id, (counts.get(t.reciter_id) || 0) + 1);
      const slug = (t.category_slug || t.category?.slug || '').toLowerCase();
      if (slug) {
        const list = cats.get(t.reciter_id);
        if (list) list.push(slug);
        else cats.set(t.reciter_id, [slug]);
      }
      if (
        !existingIds.has(t.reciter_id) &&
        !extras.has(t.reciter_id) &&
        t.reciter &&
        !isExcludedScholar(t.reciter.name, t.reciter.slug)
      ) {
        extras.set(t.reciter_id, t.reciter);
      }
    }

    return {
      trackCountByReciter: counts,
      trackCategoriesByReciter: cats,
      synthesizedFromTracks: Array.from(extras.values()),
    };
  }, [catalog?.tracks, catalog?.reciters]);

  const allVerifiedReciters = useMemo(() => {
    const base = [...(catalog?.reciters || []), ...synthesizedFromTracks];
    return base.filter((r) => !isExcludedScholar(r.name, r.slug));
  }, [catalog?.reciters, synthesizedFromTracks]);

  const roleByReciterId = useMemo(() => {
    const map = new Map<string, ScholarRole>();
    for (const r of allVerifiedReciters) {
      map.set(r.id, resolveScholarRole(r, trackCategoriesByReciter.get(r.id)));
    }
    return map;
  }, [allVerifiedReciters, trackCategoriesByReciter]);

  const roleCounts = useMemo(() => {
    let scholarsCount = 0;
    let qarisCount = 0;
    let naatCount = 0;
    for (const r of allVerifiedReciters) {
      const role = roleByReciterId.get(r.id) || 'scholar';
      if (role === 'qari') qarisCount += 1;
      else if (role === 'naat_khwan') naatCount += 1;
      else scholarsCount += 1;
    }
    return {
      all: allVerifiedReciters.length,
      scholars: scholarsCount,
      qaris: qarisCount,
      naat_khwans: naatCount,
    };
  }, [allVerifiedReciters, roleByReciterId]);

  const scholars = useMemo(() => {
    const q = normalizeSearchStr(query);
    const followedSet = new Set(followedScholarIds);

    const filtered = allVerifiedReciters.filter((r) => {
      const role = roleByReciterId.get(r.id) || 'scholar';
      if (q) {
        const hay = normalizeSearchStr(
          `${r.name} ${r.slug.replace(/-/g, ' ')} ${r.bio || ''} ${getScholarRoleLabel(role)}`
        );
        if (!hay.includes(q)) return false;
      }
      if (filter === 'qaris') return role === 'qari';
      if (filter === 'naat_khwans') return role === 'naat_khwan';
      if (filter === 'scholars') {
        return role === 'scholar' || role === 'author' || role === 'institution';
      }
      return true;
    });

    return [...filtered].sort((a, b) => {
      const aFol = followedSet.has(a.id) ? 1 : 0;
      const bFol = followedSet.has(b.id) ? 1 : 0;
      if (aFol !== bFol) return bFol - aFol;
      const aPhoto = getCanonicalScholarAvatar(a) ? 1 : 0;
      const bPhoto = getCanonicalScholarAvatar(b) ? 1 : 0;
      if (aPhoto !== bPhoto) return bPhoto - aPhoto;
      const aCount = trackCountByReciter.get(a.id) || 0;
      const bCount = trackCountByReciter.get(b.id) || 0;
      if (aCount !== bCount) return bCount - aCount;
      return a.name.localeCompare(b.name);
    });
  }, [allVerifiedReciters, query, filter, followedScholarIds, trackCountByReciter, roleByReciterId]);

  const paginatedScholars = useMemo(
    () => scholars.slice(0, visibleCount),
    [scholars, visibleCount]
  );
  const remainingCount = Math.max(0, scholars.length - paginatedScholars.length);

  const handleClearFilters = () => {
    setQuery('');
    setFilter('all');
  };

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
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {scholars.length} verified Ahl-us-Sunnah scholars, Quran Qaris &amp; Naat Khwans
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
              minWidth: isDesktop ? 290 : '100%',
              border: `1px solid ${ENCORE.borderSubtle}`,
            }}
          >
            <Ionicons name="search" size={16} color={ENCORE.textSecondary} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter scholars, Qaris, or Naat Khwans..."
              aria-label="Filter scholars or Qaris"
              style={{
                flex: 1,
                minWidth: 0,
                background: 'transparent',
                border: 'none',
                outline: 'none',
                color: ENCORE.textPrimary,
                fontSize: 14,
              }}
            />
            {query.length > 0 ? (
              <button
                type="button"
                aria-label="Clear filter"
                onClick={() => setQuery('')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'flex',
                }}
              >
                <Ionicons name="close" size={16} color={ENCORE.textSecondary} />
              </button>
            ) : null}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'all', label: `All (${roleCounts.all})` },
              { id: 'scholars', label: `Scholars & Khutaba (${roleCounts.scholars})` },
              { id: 'qaris', label: `Quran Qaris (${roleCounts.qaris})` },
              { id: 'naat_khwans', label: `Naat Khwans (${roleCounts.naat_khwans})` },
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
                  color: active ? LAWAIH_TOKENS.bgVoid : ENCORE.textPrimary,
                  fontVariantNumeric: 'tabular-nums',
                }}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {scholars.length === 0 ? (
          <div
            style={{
              padding: '56px 24px',
              borderRadius: 10,
              backgroundColor: ENCORE.bgCardSolid,
              border: `1px solid ${ENCORE.borderSubtle}`,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              textAlign: 'center',
              gap: 12,
            }}
          >
            <Ionicons name="search-outline" size={32} color={ENCORE.textSecondary} />
            <div style={{ color: ENCORE.textPrimary, fontSize: 16, fontWeight: 700 }}>
              {query.trim()
                ? `No creators match "${query.trim()}"`
                : 'No creators found in this category'}
            </div>
            <div style={{ color: ENCORE.textSecondary, fontSize: 13.5, maxWidth: 420 }}>
              Try another spelling or reset your role filter to browse all verified Ahl-us-Sunnah scholars, Qaris, and Naat Khwans.
            </div>
            <button
              type="button"
              onClick={handleClearFilters}
              style={{
                marginTop: 4,
                height: 36,
                padding: '0 18px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: '#FFFFFF',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Clear filter
            </button>
          </div>
        ) : (
          <>
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(auto-fill, minmax(172px, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: isDesktop ? 18 : 12,
              }}
            >
              {paginatedScholars.map((rec) => {
                const count = trackCountByReciter.get(rec.id) || 0;
                const roleLabel = getScholarRoleLabel(roleByReciterId.get(rec.id) || 'scholar');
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
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {count > 0
                          ? `${roleLabel} · ${count} ${count === 1 ? 'track' : 'tracks'}`
                          : roleLabel}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>

            {remainingCount > 0 ? (
              <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
                <button
                  type="button"
                  onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  style={{
                    height: 40,
                    padding: '0 24px',
                    borderRadius: 9999,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: ENCORE.bgElevated,
                    color: ENCORE.textPrimary,
                    fontSize: 13.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  Load more ({remainingCount} remaining)
                </button>
              </div>
            ) : null}
          </>
        )}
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
        placeholder="Filter scholars, Qaris, or Naat Khwans..."
        placeholderTextColor={ENCORE.textSecondary}
        style={styles.nativeInput}
      />
      {scholars.length === 0 ? (
        <View style={{ paddingVertical: 32, alignItems: 'center', gap: 10 }}>
          <Text style={{ color: ENCORE.textPrimary, fontSize: 15, fontWeight: '700' }}>
            {query.trim() ? `No creators match "${query.trim()}"` : 'No creators found'}
          </Text>
          <TouchableOpacity
            onPress={handleClearFilters}
            style={{
              backgroundColor: ENCORE.accentGreen,
              paddingHorizontal: 18,
              paddingVertical: 8,
              borderRadius: 9999,
            }}
          >
            <Text style={{ color: '#FFFFFF', fontWeight: '700', fontSize: 13 }}>Clear filter</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          <View style={styles.nativeGrid}>
            {paginatedScholars.map((rec) => {
              const count = trackCountByReciter.get(rec.id) || 0;
              const roleLabel = getScholarRoleLabel(roleByReciterId.get(rec.id) || 'scholar');
              return (
                <TouchableOpacity
                  key={rec.id}
                  style={styles.nativeCard}
                  onPress={() => onNavigate(`/scholar/${encodeURIComponent(rec.slug)}`)}
                  activeOpacity={0.85}
                >
                  <SmartArtwork
                    uri={getCanonicalScholarAvatar(rec)}
                    title={rec.name}
                    variant="scholar"
                    size={96}
                    borderRadius={48}
                    isPortrait
                  />
                  <Text style={styles.nativeName} numberOfLines={1}>
                    {rec.name}
                  </Text>
                  <Text style={styles.nativeSub} numberOfLines={1}>
                    {count > 0 ? `${roleLabel} · ${count} ${count === 1 ? 'track' : 'tracks'}` : roleLabel}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {remainingCount > 0 ? (
            <TouchableOpacity
              onPress={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
              style={{
                alignSelf: 'center',
                marginTop: 18,
                paddingHorizontal: 22,
                paddingVertical: 10,
                borderRadius: 9999,
                backgroundColor: ENCORE.bgElevated,
              }}
            >
              <Text style={{ color: LAWAIH_TOKENS.textPrimary, fontWeight: '700', fontSize: 13 }}>
                Load more ({remainingCount} remaining)
              </Text>
            </TouchableOpacity>
          ) : null}
        </>
      )}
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
