import React, { useEffect, useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import {
  ENCORE,
  slugifyLabel,
} from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import {
  expandCategorySearchVariants,
  searchTracksPaginated,
} from '../services/catalogService';
import { getCategoryThumbnail } from '../data/categoryThumbnails';
import { Category, Reciter, Track } from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { EncoreTrackRow } from '../components/encore/EncoreTrackRow';
import { RadioMixCard } from '../components/encore/RadioMixCard';
import { CategoryBrowseView } from '../components/CategoryBrowseView';
import { resolveScholarAvatar } from '../utils/catalogHygiene';
import {
  CANONICAL_CATEGORIES,
  CanonicalCategorySlug,
  normalizeRouteCategorySlug,
} from '../constants/canonicalCategories';
import { LAWAIH_TOKENS } from '../theme/tokens';

type CategorySortKey = 'surah' | 'qari' | 'popular' | 'newest' | 'az' | 'duration';

const SURAH_ORDERED_NAMES: string[] = [
  'fatiha','baqarah','imran','nisa','maidah','anam','araf','anfal','tawbah','yunus',
  'hud','yusuf','rad','ibrahim','hijr','nahl','isra','kahf','maryam','taha',
  'anbiya','hajj','muminun','nur','furqan','shuara','naml','qasas','ankabut','rum',
  'luqman','sajdah','ahzab','saba','fatir','yasin','saffat','sad','zumar','ghafir',
  'fussilat','shura','zukhruf','dukhan','jathiyah','ahqaf','muhammad','fath','hujurat','qaf',
  'dhariyat','tur','najm','qamar','rahman','waqiah','hadid','mujadilah','hashr','mumtahanah',
  'saff','jumuah','munafiqun','taghabun','talaq','tahrim','mulk','qalam','haqqah','maarij',
  'nuh','jinn','muzzammil','muddaththir','qiyamah','insan','mursalat','naba','naziat','abasa',
  'takwir','infitar','mutaffifin','inshiqaq','buruj','tariq','ala','ghashiyah','fajr','balad',
  'shams','layl','duha','sharh','tin','alaq','qadr','bayyinah','zalzalah','adiyat',
  'qariah','takathur','asr','humazah','fil','quraysh','maun','kawthar','kafirun','nasr',
  'masad','ikhlas','falaq','nas',
];

const SURAH_ALIAS_NUM: Record<string, number> = {
  fatihah: 1, fateha: 1, baqara: 2, yaseen: 36, yasin: 36, rehman: 55, waqia: 56,
  kahaf: 18, muzammil: 73, mudassir: 74, dahr: 76, inshirah: 94, kausar: 108, lahab: 111, noor: 24,
};

function extractSurahOrder(title?: string | null): number {
  const raw = String(title || '').trim();
  if (!raw) return 999;
  const numMatch = raw.match(/(?:^|\b(?:surah|sura|chapter)\s*)0?(\d{1,3})\b/i);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (n >= 1 && n <= 114) return n;
  }
  const norm = raw
    .toLowerCase()
    .replace(/['’`\-_]/g, '')
    .replace(/\b(surah|sura|surat|al|ar|as|ash|at|az|ad|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [alias, num] of Object.entries(SURAH_ALIAS_NUM)) {
    if (norm.includes(alias)) return num;
  }
  for (let i = 0; i < SURAH_ORDERED_NAMES.length; i += 1) {
    const key = SURAH_ORDERED_NAMES[i];
    if (key.length >= 3 && norm.includes(key)) return i + 1;
  }
  return 999;
}

function findMatchingRadioQari(title: string, reciters: Reciter[]): Reciter | null {
  const lower = title.toLowerCase();
  if (/mishary|alafasy|afasy/i.test(lower)) {
    return (
      reciters.find((r) => /mishary|alafasy|afasy/i.test(`${r.name} ${r.slug}`)) || null
    );
  }
  if (/minshawi/i.test(lower)) {
    return (
      reciters.find((r) => /minshawi/i.test(`${r.name} ${r.slug}`)) || null
    );
  }
  return null;
}

interface CategoryScreenProps {
  slug: string;
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

export function resolveCategoryForSlug(
  slug: string,
  categories: Category[]
): {
  category: Category | null;
  canonicalSlug: CanonicalCategorySlug | null;
  title: string;
  subtitle: string;
  isRadio: boolean;
} {
  const clean = slug.toLowerCase().trim();
  const canonicalSlug = normalizeRouteCategorySlug(clean);

  if (canonicalSlug) {
    const meta = CANONICAL_CATEGORIES[canonicalSlug];
    const matched = categories.find((c) => c.slug.toLowerCase() === canonicalSlug) || null;
    return {
      category: matched,
      canonicalSlug,
      title: matched?.name || meta.name,
      subtitle: meta.subtitle,
      isRadio: canonicalSlug === 'radios',
    };
  }

  const exact = categories.find(
    (c) => c.slug.toLowerCase() === clean || slugifyLabel(c.name) === clean
  );
  if (exact) {
    return {
      category: exact,
      canonicalSlug: null,
      title: exact.name,
      subtitle: `Verified Ahl-us-Sunnah ${exact.name} collection`,
      isRadio: exact.slug.toLowerCase() === 'radios',
    };
  }

  return {
    category: null,
    canonicalSlug: null,
    title: clean
      .split(/[-_]+/)
      .filter(Boolean)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' '),
    subtitle: 'Verified Ahl-us-Sunnah Audio Category',
    isRadio: false,
  };
}

export const CategoryScreen: React.FC<CategoryScreenProps> = ({
  slug,
  onNavigate,
  onOpenMenu,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const {
    catalog,
    isCatalogLoading,
    playback,
    playTrack,
    playLiveStream,
    togglePlayPause,
  } = useLawaih();

  const categories = catalog?.categories || [];
  const resolved = useMemo(
    () => resolveCategoryForSlug(slug, categories),
    [slug, categories]
  );

  const strictCategorySlug = resolved.canonicalSlug || resolved.category?.slug || null;
  const isQuranCategory = strictCategorySlug === 'quran';

  const PAGE_SIZE = 60;
  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(!resolved.isRadio);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [offset, setOffset] = useState(0);
  const [filterQuery, setFilterQuery] = useState('');
  const [debouncedFilter, setDebouncedFilter] = useState('');
  const [sortBy, setSortBy] = useState<CategorySortKey>(isQuranCategory ? 'surah' : 'popular');

  useEffect(() => {
    setFilterQuery('');
    setDebouncedFilter('');
    setSortBy(isQuranCategory ? 'surah' : 'popular');
  }, [slug, isQuranCategory]);

  // 250ms debounce for server-backed category search
  useEffect(() => {
    const trimmed = filterQuery.trim();
    if (!trimmed) {
      setDebouncedFilter('');
      return;
    }
    const timer = setTimeout(() => {
      setDebouncedFilter(trimmed);
    }, 250);
    return () => clearTimeout(timer);
  }, [filterQuery]);

  // Strict category_slug lock: NEVER match by substring or secondary tags.
  const localTracks = useMemo(() => {
    const all = catalog?.tracks || [];
    if (!strictCategorySlug) return [];
    return all.filter((t) => {
      const tSlug = (t.category_slug || t.category?.slug || '').toLowerCase();
      return tSlug === strictCategorySlug;
    });
  }, [catalog, strictCategorySlug]);

  const activeFetchKey = `${strictCategorySlug || ''}|${debouncedFilter.toLowerCase()}`;

  useEffect(() => {
    let active = true;
    if (resolved.isRadio || !strictCategorySlug) {
      setRemoteTracks([]);
      setHasMore(false);
      setOffset(0);
      setLoading(false);
      setLoadedKey(activeFetchKey);
      return;
    }
    setLoading(true);
    searchTracksPaginated({
      query: debouncedFilter || undefined,
      categorySlug: strictCategorySlug,
      limit: PAGE_SIZE,
      offset: 0,
      snapshot: catalog,
    })
      .then((res) => {
        if (!active) return;
        setRemoteTracks(res.tracks);
        setHasMore(res.hasMore);
        setOffset(res.tracks.length);
        setLoadedKey(activeFetchKey);
      })
      .catch(() => {
        if (active) {
          setRemoteTracks([]);
          setHasMore(false);
          setOffset(0);
          setLoadedKey(activeFetchKey);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [strictCategorySlug, resolved.isRadio, debouncedFilter, activeFetchKey, catalog]);

  const handleLoadMore = async () => {
    if (!strictCategorySlug || loadingMore || !hasMore) return;
    setLoadingMore(true);
    try {
      const res = await searchTracksPaginated({
        query: debouncedFilter || undefined,
        categorySlug: strictCategorySlug,
        limit: PAGE_SIZE,
        offset,
        snapshot: catalog,
      });
      setRemoteTracks((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const extra = res.tracks.filter((t) => !seen.has(t.id));
        return [...prev, ...extra];
      });
      setHasMore(res.hasMore);
      setOffset((prev) => prev + res.tracks.length);
    } finally {
      setLoadingMore(false);
    }
  };

  const trimmedLiveInput = filterQuery.trim();
  const isFilterActive = debouncedFilter.length > 0;
  const isInitialLoading =
    !resolved.isRadio &&
    (loading || isCatalogLoading || loadedKey !== activeFetchKey);

  const displayTracks = useMemo(() => {
    const map = new Map<string, Track>();
    if (isFilterActive) {
      // Server-backed matches first, plus alias-aware local snapshot matches in the same strict category
      remoteTracks.forEach((t) => map.set(t.id, t));
      const variants = expandCategorySearchVariants(debouncedFilter).map((v) => v.toLowerCase());
      for (const t of localTracks) {
        if (map.has(t.id)) continue;
        const hay = `${t.title} ${t.reciter?.name || ''} ${t.album_or_collection || ''}`.toLowerCase();
        if (variants.some((v) => hay.includes(v))) {
          map.set(t.id, t);
        }
      }
    } else {
      localTracks.forEach((t) => map.set(t.id, t));
      remoteTracks.forEach((t) => map.set(t.id, t));
    }

    const list = Array.from(map.values());

    // Deterministic per-category sorting
    if (sortBy === 'surah' && isQuranCategory) {
      return [...list].sort((a, b) => {
        const sa = extractSurahOrder(a.title);
        const sb = extractSurahOrder(b.title);
        if (sa !== sb) return sa - sb;
        return a.title.localeCompare(b.title);
      });
    }
    if (sortBy === 'qari') {
      return [...list].sort((a, b) => {
        const qa = (a.reciter?.name || 'zzz').toLowerCase();
        const qb = (b.reciter?.name || 'zzz').toLowerCase();
        if (qa !== qb) return qa.localeCompare(qb);
        return extractSurahOrder(a.title) - extractSurahOrder(b.title);
      });
    }
    if (sortBy === 'az') {
      return [...list].sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortBy === 'duration') {
      return [...list].sort((a, b) => (b.duration_sec || 0) - (a.duration_sec || 0));
    }
    if (sortBy === 'newest') {
      return [...list].sort((a, b) => {
        const da = a.created_at ? Date.parse(a.created_at) : 0;
        const db = b.created_at ? Date.parse(b.created_at) : 0;
        return db - da;
      });
    }
    // 'popular': keep server featured/recency order
    return list;
  }, [localTracks, remoteTracks, isFilterActive, debouncedFilter, sortBy, isQuranCategory]);

  const streams = catalog?.liveStreams || [];
  const categoryArtUri = getCategoryThumbnail(
    resolved.category?.slug || slug,
    resolved.title
  );

  const isPlayingFromList =
    playback.isPlaying &&
    displayTracks.some((t) => t.id === playback.currentTrack?.id);

  const handlePlayAll = () => {
    if (resolved.isRadio && streams[0]) {
      playLiveStream(streams[0]);
      return;
    }
    if (displayTracks.length === 0) return;
    if (isPlayingFromList) {
      togglePlayPause();
    } else {
      playTrack(displayTracks[0], displayTracks);
    }
  };

  const sortOptions: Array<{ key: CategorySortKey; label: string }> = isQuranCategory
    ? [
        { key: 'surah', label: 'Surah Order (1–114)' },
        { key: 'qari', label: 'By Qari' },
        { key: 'duration', label: 'Duration' },
      ]
    : [
        { key: 'popular', label: 'Popular' },
        { key: 'newest', label: 'Newest' },
        { key: 'az', label: 'A–Z' },
        { key: 'duration', label: 'Duration' },
      ];

  if (Platform.OS === 'web') {
    return (
      <div style={{ minHeight: '100%', backgroundColor: LAWAIH_TOKENS.bgCanvas }}>
        {/* Hero Header with Matte Black + Whisper Editorial Teal Depth */}
        <div
          style={{
            padding: isDesktop ? '40px 24px 28px' : '22px 16px 20px',
            background: 'linear-gradient(180deg, rgba(22, 36, 36, 0.22) 0%, #141416 140px)',
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: isDesktop ? 'flex-end' : 'center',
              gap: isDesktop ? 24 : 16,
            }}
          >
            <div
              style={{
                borderRadius: 8,
                overflow: 'hidden',
                boxShadow: '0 14px 36px rgba(0, 0, 0, 0.55)',
                flexShrink: 0,
              }}
            >
              <SmartArtwork
                uri={categoryArtUri}
                title={resolved.title}
                categoryHint={resolved.category?.slug || slug}
                variant="category"
                size={isDesktop ? 168 : 96}
                borderRadius={8}
              />
            </div>

            <div style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  color: ENCORE.textSecondary,
                  fontSize: 12,
                  fontWeight: 700,
                  letterSpacing: 0.8,
                  textTransform: 'uppercase',
                  marginBottom: 6,
                }}
              >
                Category
              </div>
              <h1
                style={{
                  margin: 0,
                  color: ENCORE.textPrimary,
                  fontSize: isDesktop ? 'clamp(30px, 4.2vw, 56px)' : 26,
                  fontWeight: 800,
                  letterSpacing: -1,
                  lineHeight: 1.08,
                }}
              >
                {resolved.title}
              </h1>
              <p
                style={{
                  margin: '8px 0 0',
                  color: ENCORE.textSecondary,
                  fontSize: 14,
                  maxWidth: 640,
                }}
              >
                {resolved.subtitle}
              </p>
            </div>
          </div>

          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 14,
              marginTop: 22,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
              <button
                type="button"
                aria-label={`Play ${resolved.title}`}
                onClick={handlePlayAll}
                className="encore-play-white"
                style={{
                  width: 56,
                  height: 56,
                  borderRadius: '50%',
                  backgroundColor: ENCORE.accentPrimary,
                  border: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons
                  name={isPlayingFromList ? 'pause' : 'play'}
                  size={24}
                  color="#FFFFFF"
                  style={isPlayingFromList ? undefined : { marginLeft: 3 }}
                />
              </button>
              <span style={{ color: ENCORE.textSecondary, fontSize: 13, fontWeight: 600 }}>
                {resolved.isRadio ? (
                  isCatalogLoading && streams.length === 0 ? (
                    <span
                      className="encore-skeleton"
                      style={{
                        display: 'inline-block',
                        width: 112,
                        height: 14,
                        borderRadius: 9999,
                        verticalAlign: 'middle',
                      }}
                    />
                  ) : (
                    `${streams.length} live channels`
                  )
                ) : isInitialLoading ? (
                  <span
                    className="encore-skeleton"
                    style={{
                      display: 'inline-block',
                      width: 132,
                      height: 14,
                      borderRadius: 9999,
                      verticalAlign: 'middle',
                    }}
                  />
                ) : isFilterActive ? (
                  `Showing ${displayTracks.length}${hasMore ? '+' : ''} matching ${
                    displayTracks.length === 1 ? 'track' : 'tracks'
                  }`
                ) : (
                  `${displayTracks.length}${hasMore ? '+' : ''} verified tracks`
                )}
              </span>
            </div>

            {!resolved.isRadio ? (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  gap: 10,
                  width: isDesktop ? 'auto' : '100%',
                }}
              >
                {/* Sort Selector (shown when searching/filtering) */}
                {isFilterActive ? (
                  <div
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      height: 36,
                      borderRadius: 9999,
                      backgroundColor: ENCORE.bgElevated,
                      border: '1px solid rgba(111, 179, 179, 0.2)',
                      padding: '0 12px',
                    }}
                  >
                    <Ionicons name="swap-vertical-outline" size={14} color={ENCORE.textSecondary} />
                    <select
                      aria-label={`Sort ${resolved.title}`}
                      value={sortBy}
                      onChange={(e) => setSortBy(e.target.value as CategorySortKey)}
                      style={{
                        backgroundColor: 'transparent',
                        color: ENCORE.textPrimary,
                        border: 'none',
                        outline: 'none',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                        paddingRight: 4,
                      }}
                    >
                      {sortOptions.map((opt) => (
                        <option
                          key={opt.key}
                          value={opt.key}
                          style={{ backgroundColor: LAWAIH_TOKENS.bgEditorial, color: LAWAIH_TOKENS.textPrimary }}
                        >
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                {/* Server-Backed Category Search Input */}
                <div
                  style={{
                    height: 36,
                    borderRadius: 9999,
                    backgroundColor: ENCORE.bgElevated,
                    border: '1px solid rgba(111, 179, 179, 0.2)',
                    padding: '0 12px',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    width: isDesktop ? 260 : '100%',
                    flex: isDesktop ? 'none' : 1,
                  }}
                >
                  <Ionicons name="search" size={15} color={ENCORE.textSecondary} />
                  <input
                    type="text"
                    value={filterQuery}
                    onChange={(e) => setFilterQuery(e.target.value)}
                    placeholder={`Search ${resolved.title.toLowerCase()}...`}
                    aria-label={`Search tracks in ${resolved.title}`}
                    style={{
                      flex: 1,
                      minWidth: 0,
                      background: 'transparent',
                      border: 'none',
                      outline: 'none',
                      color: ENCORE.textPrimary,
                      fontSize: isDesktop ? 13 : 16,
                    }}
                  />
                  {trimmedLiveInput.length > 0 ? (
                    <button
                      type="button"
                      aria-label="Clear search"
                      onClick={() => {
                        setFilterQuery('');
                        setDebouncedFilter('');
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 0,
                        display: 'flex',
                        cursor: 'pointer',
                      }}
                    >
                      <Ionicons name="close" size={15} color={ENCORE.textSecondary} />
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </div>
        </div>

        {/* Body */}
        <div
          style={{
            padding: isDesktop ? '16px 24px 48px' : '12px 16px 144px',
            display: 'flex',
            flexDirection: 'column',
            gap: 24,
          }}
        >
          {resolved.isRadio ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(auto-fill, minmax(184px, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 12,
              }}
            >
              {streams.map((stream, idx) => {
                const isLivePlaying =
                  playback.isPlaying &&
                  playback.currentTrack?.id === `live-${stream.id}`;
                const lower = `${stream.title} ${stream.subtitle || ''}`.toLowerCase();
                const isMadinah = lower.includes('madinah') || lower.includes('nabawi');
                const isMakkah = lower.includes('makkah') || lower.includes('haram');
                const matchedQari =
                  !isMakkah && !isMadinah
                    ? findMatchingRadioQari(stream.title, catalog?.reciters || [])
                    : null;

                const hint = isMadinah
                  ? 'madinah-courtyard'
                  : isMakkah
                  ? 'radios'
                  : 'quran';

                const centerUri = matchedQari
                  ? resolveScholarAvatar(matchedQari) || stream.cover_url || getCategoryThumbnail('quran', stream.title)
                  : isMadinah
                  ? '/categories/madinah-courtyard.jpg'
                  : isMakkah
                  ? '/categories/haramain-hajj.jpg'
                  : stream.cover_url || getCategoryThumbnail(hint, stream.title);

                return (
                  <RadioMixCard
                    key={stream.id}
                    title={stream.title}
                    subtitle={stream.subtitle || '24/7 Live Stream'}
                    badge="LIVE"
                    colorIndex={idx}
                    imageUri={centerUri}
                    circleItems={[
                      {
                        uri: centerUri,
                        title: matchedQari ? matchedQari.name : stream.title,
                        categoryHint: hint,
                        isPortrait: Boolean(matchedQari),
                      },
                    ]}
                    categoryHint={hint}
                    isLive
                    compact={!isDesktop}
                    isPlaying={isLivePlaying}
                    onPress={() => playLiveStream(stream)}
                    onPlayPress={() =>
                      isLivePlaying ? togglePlayPause() : playLiveStream(stream)
                    }
                  />
                );
              })}
            </div>
          ) : !isFilterActive && strictCategorySlug ? (
            <CategoryBrowseView
              category={strictCategorySlug}
              onNavigate={onNavigate}
              onPlayTrack={(track, queue) => playTrack(track, queue)}
              onOpenMenu={onOpenMenu}
            />
          ) : isInitialLoading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Array.from({ length: 6 }).map((_, idx) => (
                <div
                  key={idx}
                  className="encore-skeleton"
                  style={{ height: 56, borderRadius: 4 }}
                />
              ))}
            </div>
          ) : displayTracks.length === 0 ? (
            <div
              style={{
                padding: '48px 16px',
                textAlign: 'center',
                color: ENCORE.textSecondary,
                fontSize: 14,
              }}
            >
              {isFilterActive
                ? `No tracks match "${debouncedFilter}" in ${resolved.title}.`
                : 'No tracks are currently available in this category.'}
            </div>
          ) : (
            <div>
              {/* Sticky Column Header */}
              {isDesktop ? (
                <div
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderBottom: `1px solid ${ENCORE.borderSubtle}`,
                    marginBottom: 8,
                    display: 'grid',
                    gridTemplateColumns: '32px minmax(0, 1.8fr) minmax(0, 1fr) 128px',
                    alignItems: 'center',
                    gap: 12,
                    color: ENCORE.textSecondary,
                    fontSize: 12,
                    fontWeight: 600,
                    letterSpacing: 0.6,
                    textTransform: 'uppercase',
                  }}
                >
                  <span style={{ textAlign: 'center' }}>#</span>
                  <span>Title</span>
                  <span>Collection</span>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', paddingRight: 36 }}>
                    <Ionicons name="time-outline" size={15} color={ENCORE.textSecondary} />
                  </div>
                </div>
              ) : null}

              {displayTracks.map((track, idx) => (
                <EncoreTrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queue={displayTracks}
                  showCategory={isDesktop}
                  compact={!isDesktop}
                  onScholarPress={(s) => onNavigate(`/scholar/${encodeURIComponent(s)}`)}
                  onOpenMenu={onOpenMenu}
                />
              ))}
              {hasMore ? (
                <div style={{ display: 'flex', justifyContent: 'center', marginTop: 24 }}>
                  <button
                    type="button"
                    disabled={loadingMore}
                    onClick={handleLoadMore}
                    style={{
                      height: 40,
                      padding: '0 24px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderSubtle}`,
                      backgroundColor: ENCORE.bgElevated,
                      color: ENCORE.textPrimary,
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: loadingMore ? 'wait' : 'pointer',
                      opacity: loadingMore ? 0.65 : 1,
                    }}
                  >
                    {loadingMore ? 'Loading more tracks...' : 'Load more tracks'}
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <ScrollView
      style={styles.nativeContainer}
      contentContainerStyle={{ paddingBottom: 140 }}
    >
      <View style={[styles.nativeHero, { backgroundColor: LAWAIH_TOKENS.bgSurface }]}>
        <Text style={styles.nativeKicker}>CATEGORY</Text>
        <Text style={styles.nativeTitle}>{resolved.title}</Text>
        <Text style={styles.nativeSub}>{resolved.subtitle}</Text>
        <TouchableOpacity style={styles.nativePlayBtn} onPress={handlePlayAll}>
          <Ionicons name="play" size={22} color="#FFFFFF" />
        </TouchableOpacity>
      </View>
      <View style={{ padding: 12 }}>
        {displayTracks.map((t, idx) => (
          <EncoreTrackRow
            key={t.id}
            track={t}
            index={idx}
            queue={displayTracks}
            onOpenMenu={onOpenMenu}
          />
        ))}
        {hasMore ? (
          <TouchableOpacity
            style={{
              alignSelf: 'center',
              marginTop: 16,
              paddingHorizontal: 22,
              paddingVertical: 10,
              borderRadius: 9999,
              backgroundColor: ENCORE.bgElevated,
            }}
            onPress={handleLoadMore}
            disabled={loadingMore}
          >
            <Text style={{ color: LAWAIH_TOKENS.textPrimary, fontWeight: '700', fontSize: 13 }}>
              {loadingMore ? 'Loading...' : 'Load more tracks'}
            </Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  nativeContainer: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgCanvas,
  },
  nativeHero: {
    padding: 20,
    paddingTop: 28,
  },
  nativeKicker: {
    color: 'rgba(255,255,255,0.75)',
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 1,
  },
  nativeTitle: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 28,
    fontWeight: '800',
    marginTop: 6,
  },
  nativeSub: {
    color: 'rgba(255,255,255,0.8)',
    fontSize: 13,
    marginTop: 6,
  },
  nativePlayBtn: {
    marginTop: 16,
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: ENCORE.accentGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
