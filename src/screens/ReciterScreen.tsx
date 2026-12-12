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
  formatCollectionDuration,
  getDominantAccent,
  isRtlText,
  slugifyLabel,
} from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import {
  fetchExactReciterTrackCount,
  fetchReciterBySlug,
  searchBooksPaginated,
  searchTracksPaginated,
} from '../services/catalogService';
import {
  PublicBannedProfileNotice,
  getPublicBannedProfileNotice,
  submitModerationReport,
} from '../services/creatorService';
import { Book, Reciter, Track } from '../types/catalog';
import { buildQariMushafTracks } from '../services/quranReciterCatalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { EncoreCard } from '../components/encore/EncoreCard';
import { EncoreTrackRow } from '../components/encore/EncoreTrackRow';
import {
  getCanonicalScholarAvatar,
  getScholarRoleLabel,
  getScholarVerifiedLabel,
  normalizeAuthorName,
  normalizeBookTitle,
  resolveScholarRole,
} from '../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface ReciterScreenProps {
  reciterSlug: string;
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

type ScholarTab = 'popular' | 'releases' | 'books' | 'about';

export const ReciterScreen: React.FC<ReciterScreenProps> = ({
  reciterSlug,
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
    togglePlayPause,
    followedScholarIds,
    toggleFollowScholar,
    showToast,
  } = useLawaih();

  const PAGE_SIZE = 60;
  const [tab, setTab] = useState<ScholarTab>('popular');
  const [showAllTracks, setShowAllTracks] = useState(false);
  const [filterQuery, setFilterQuery] = useState('');
  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  const [exactTrackCount, setExactTrackCount] = useState<number | null>(null);
  const [scholarRemoteBooks, setScholarRemoteBooks] = useState<Book[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasMoreTracks, setHasMoreTracks] = useState(false);
  const [loadingMoreTracks, setLoadingMoreTracks] = useState(false);
  const [tracksOffset, setTracksOffset] = useState(0);
  const [remoteReciter, setRemoteReciter] = useState<Reciter | null>(null);
  const [hydratingReciter, setHydratingReciter] = useState(false);
  const [bannedNotice, setBannedNotice] = useState<PublicBannedProfileNotice | null>(null);
  const [banReportOpen, setBanReportOpen] = useState(false);
  const [banReportReason, setBanReportReason] = useState('Profile violation report');
  const [banReportDetails, setBanReportDetails] = useState('');
  const [banReportContact, setBanReportContact] = useState('');
  const [banReportSubmitting, setBanReportSubmitting] = useState(false);
  const [banReportSubmitted, setBanReportSubmitted] = useState(false);
  const [banReportError, setBanReportError] = useState<string | null>(null);

  useEffect(() => {
    setTab('popular');
    setShowAllTracks(false);
    setFilterQuery('');
    setBannedNotice(null);
    setBanReportOpen(false);
    setBanReportSubmitted(false);
    setBanReportError(null);
  }, [reciterSlug]);

  const cachedReciter: Reciter | null = useMemo(() => {
    const list = catalog?.reciters || [];
    const target = reciterSlug.toLowerCase();
    return (
      list.find(
        (r) =>
          r.slug.toLowerCase() === target ||
          r.id === reciterSlug ||
          slugifyLabel(r.name) === target
      ) || null
    );
  }, [catalog, reciterSlug]);

  useEffect(() => {
    let active = true;
    if (cachedReciter || !reciterSlug.trim()) {
      setRemoteReciter(null);
      setHydratingReciter(false);
      return;
    }
    setHydratingReciter(true);
    Promise.all([
      fetchReciterBySlug(reciterSlug, catalog),
      getPublicBannedProfileNotice(reciterSlug),
    ])
      .then(([found, banned]) => {
        if (!active) return;
        setRemoteReciter(found);
        setBannedNotice(!found ? banned : null);
      })
      .catch(() => {
        if (active) {
          setRemoteReciter(null);
          setBannedNotice(null);
        }
      })
      .finally(() => {
        if (active) setHydratingReciter(false);
      });
    return () => {
      active = false;
    };
  }, [cachedReciter, reciterSlug, catalog]);

  const reciter: Reciter | null = useMemo(() => {
    if (cachedReciter) return cachedReciter;
    if (!remoteReciter) return null;
    const target = reciterSlug.toLowerCase();
    if (
      remoteReciter.slug.toLowerCase() === target ||
      remoteReciter.id === reciterSlug ||
      slugifyLabel(remoteReciter.name) === target
    ) {
      return remoteReciter;
    }
    return null;
  }, [cachedReciter, remoteReciter, reciterSlug]);

  useEffect(() => {
    let active = true;
    if (!reciter) {
      setLoading(false);
      setRemoteTracks([]);
      setExactTrackCount(null);
      setScholarRemoteBooks([]);
      setHasMoreTracks(false);
      setTracksOffset(0);
      return;
    }
    setLoading(true);
    let timeoutId: ReturnType<typeof setTimeout> | null = setTimeout(() => {
      if (active) setLoading(false);
    }, 6500);

    Promise.all([
      searchTracksPaginated({
        reciterId: reciter.id,
        limit: PAGE_SIZE,
        offset: 0,
        snapshot: catalog,
      }).catch(() => ({ tracks: [] as Track[], hasMore: false })),
      fetchExactReciterTrackCount(reciter.id).catch(() => null),
      searchBooksPaginated({
        query: reciter.name,
        limit: 16,
        offset: 0,
        snapshot: catalog,
      }).catch(() => ({ books: [] as Book[], hasMore: false })),
    ])
      .then(([res, exactCount, booksRes]) => {
        if (!active) return;
        setRemoteTracks(res.tracks || []);
        setHasMoreTracks(Boolean(res.hasMore));
        setTracksOffset((res.tracks || []).length);
        setExactTrackCount(typeof exactCount === 'number' ? exactCount : null);
        setScholarRemoteBooks(booksRes.books || []);
      })
      .catch(() => {
        if (active) {
          setRemoteTracks([]);
          setExactTrackCount(null);
          setScholarRemoteBooks([]);
          setHasMoreTracks(false);
          setTracksOffset(0);
        }
      })
      .finally(() => {
        if (timeoutId) {
          clearTimeout(timeoutId);
          timeoutId = null;
        }
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      if (timeoutId) clearTimeout(timeoutId);
    };
  }, [reciter?.id, reciter?.name, catalog]);

  const handleLoadMoreTracks = async () => {
    if (!reciter || loadingMoreTracks || !hasMoreTracks) return;
    setLoadingMoreTracks(true);
    setShowAllTracks(true);
    try {
      const res = await searchTracksPaginated({
        reciterId: reciter.id,
        limit: PAGE_SIZE,
        offset: tracksOffset,
        snapshot: catalog,
      });
      setRemoteTracks((prev) => {
        const seen = new Set(prev.map((t) => t.id));
        const extra = res.tracks.filter((t) => !seen.has(t.id));
        return [...prev, ...extra];
      });
      setHasMoreTracks(res.hasMore);
      setTracksOffset((prev) => prev + res.tracks.length);
    } finally {
      setLoadingMoreTracks(false);
    }
  };

  const tracks = useMemo(() => {
    if (!reciter) return [];
    const map = new Map<string, Track>();
    (catalog?.tracks || [])
      .filter((t) => t.reciter_id === reciter.id)
      .forEach((t) => map.set(t.id, t));
    remoteTracks.forEach((t) => map.set(t.id, t));
    const merged = Array.from(map.values());
    if (merged.length > 0) return merged;
    return buildQariMushafTracks(reciter);
  }, [catalog, reciter, remoteTracks]);

  const collections = useMemo(() => {
    const map = new Map<string, { title: string; slug: string; cover?: string | null; tracks: Track[] }>();
    for (const t of tracks) {
      const col = (t.album_or_collection || t.category?.name || 'Releases').trim();
      const s = slugifyLabel(col) || t.id;
      if (!map.has(s)) {
        map.set(s, {
          title: col,
          slug: s,
          cover: t.cover_url || reciter?.avatar_url,
          tracks: [t],
        });
      } else {
        map.get(s)!.tracks.push(t);
      }
    }
    return Array.from(map.values());
  }, [tracks, reciter]);

  // Match books authored by or directly linked to this scholar/author
  const scholarBooks = useMemo(() => {
    if (!reciter) return [];
    const stripHonorifics = (val: string) =>
      val
        .toLowerCase()
        .replace(
          /\b(hazrat|hadrat|allama|allamah|alama|maulana|molana|mawlana|mufti|imam|shaykh|sheikh|shaikh|pir|peer|syed|sayyid|dr\.?|prof\.?)\b/g,
          ' '
        )
        .replace(/[^a-z0-9\u0600-\u06FF\s]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const targetCore = stripHonorifics(reciter.name);
    if (targetCore.length < 4) return [];

    const byId = new Map<string, Book>();
    const candidates = [...(catalog?.books || []), ...scholarRemoteBooks];
    for (const b of candidates) {
      if (byId.has(b.id)) continue;
      const authorCore = stripHonorifics(b.author?.name || '');
      if (!authorCore) continue;
      if (
        authorCore === targetCore ||
        (authorCore.length >= 6 && targetCore.includes(authorCore)) ||
        (targetCore.length >= 6 && authorCore.includes(targetCore))
      ) {
        byId.set(b.id, b);
      }
    }
    return Array.from(byId.values());
  }, [reciter, catalog?.books, scholarRemoteBooks]);

  if (!reciter) {
    if (hydratingReciter || isCatalogLoading) {
      if (Platform.OS === 'web') {
        return (
          <div style={{ minHeight: '100%', backgroundColor: ENCORE.bgBase, padding: isDesktop ? 24 : 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 20, marginBottom: 28 }}>
              <div className="encore-skeleton" style={{ width: isDesktop ? 160 : 96, height: isDesktop ? 160 : 96, borderRadius: '50%' }} />
              <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div className="encore-skeleton" style={{ width: 160, height: 14, borderRadius: 4 }} />
                <div className="encore-skeleton" style={{ width: '55%', height: 36, borderRadius: 6 }} />
              </div>
            </div>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {Array.from({ length: 6 }).map((_, i) => (
                <div key={i} className="encore-skeleton" style={{ height: 56, borderRadius: 4 }} />
              ))}
            </div>
          </div>
        );
      }
      return (
        <View style={[styles.nativeContainer, { padding: 24 }]}>
          <Text style={{ color: ENCORE.textSecondary }}>Loading scholar profile...</Text>
        </View>
      );
    }

    if (Platform.OS === 'web') {
      if (bannedNotice) {
        const handleBannedReport = async (e: React.FormEvent) => {
          e.preventDefault();
          if (banReportSubmitting) return;
          setBanReportSubmitting(true);
          setBanReportError(null);
          const res = await submitModerationReport({
            reason: banReportReason,
            details: banReportDetails,
            reporterEmail: banReportContact,
            profileSlug: bannedNotice.slug,
            profileName: bannedNotice.display_name,
          });
          setBanReportSubmitting(false);
          if (!res.ok) {
            setBanReportError(res.error || 'Unable to submit report right now.');
            return;
          }
          setBanReportSubmitted(true);
          setBanReportDetails('');
        };

        return (
          <div
            style={{
              minHeight: '100%',
              backgroundColor: ENCORE.bgBase,
              padding: isDesktop ? 40 : 20,
              display: 'flex',
              justifyContent: 'center',
              alignItems: 'flex-start',
            }}
          >
            <div
              style={{
                width: '100%',
                maxWidth: 520,
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                borderRadius: 14,
                border: '1px solid rgba(233,20,41,0.4)',
                padding: 28,
              }}
            >
              <span
                style={{
                  display: 'inline-block',
                  backgroundColor: 'rgba(233,20,41,0.16)',
                  color: '#FF5A65',
                  fontSize: 11,
                  fontWeight: 800,
                  letterSpacing: '0.08em',
                  textTransform: 'uppercase',
                  padding: '4px 10px',
                  borderRadius: 9999,
                  marginBottom: 12,
                }}
              >
                Profile Banned
              </span>
              <h1 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 24, fontWeight: 800, margin: '0 0 6px' }}>
                {bannedNotice.display_name}
              </h1>
              <div style={{ color: ENCORE.textSecondary, fontSize: 13.5, marginBottom: 14 }}>
                @{bannedNotice.slug} · {bannedNotice.creator_type}
              </div>
              <p style={{ color: ENCORE.textSecondary, fontSize: 14, lineHeight: 1.55, margin: '0 0 14px' }}>
                This profile has been banned due to policy violations.
              </p>
              {bannedNotice.ban_reason ? (
                <div
                  style={{
                    backgroundColor: 'rgba(233,20,41,0.1)',
                    borderRadius: 8,
                    padding: '10px 14px',
                    fontSize: 13,
                    color: '#FFB4B9',
                    marginBottom: 18,
                  }}
                >
                  Violation: {bannedNotice.ban_reason}
                </div>
              ) : null}

              {banReportSubmitted ? (
                <div
                  style={{
                    backgroundColor: 'rgba(52, 136, 136,0.12)',
                    color: ENCORE.accentGreen,
                    borderRadius: 10,
                    padding: '14px 16px',
                    fontSize: 13.5,
                    fontWeight: 700,
                    marginBottom: 16,
                  }}
                >
                  Report submitted. A community member will contact you soon.
                </div>
              ) : banReportOpen ? (
                <form
                  onSubmit={handleBannedReport}
                  style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 16 }}
                >
                  <input
                    type="text"
                    value={banReportReason}
                    onChange={(e) => setBanReportReason(e.target.value)}
                    placeholder="Reason"
                    style={{
                      height: 38,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.12)',
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                    }}
                  />
                  <textarea
                    value={banReportDetails}
                    onChange={(e) => setBanReportDetails(e.target.value)}
                    placeholder="Provide details for our team..."
                    rows={3}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.12)',
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      resize: 'vertical',
                    }}
                  />
                  <input
                    type="text"
                    value={banReportContact}
                    onChange={(e) => setBanReportContact(e.target.value)}
                    placeholder="Your contact details (optional)"
                    style={{
                      height: 38,
                      padding: '0 12px',
                      borderRadius: 8,
                      border: '1px solid rgba(255,255,255,0.12)',
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                    }}
                  />
                  {banReportError ? (
                    <div style={{ color: '#FF5A65', fontSize: 12.5 }}>{banReportError}</div>
                  ) : null}
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="submit"
                      disabled={banReportSubmitting}
                      style={{
                        height: 38,
                        padding: '0 18px',
                        borderRadius: 9999,
                        border: 'none',
                        backgroundColor: '#FFFFFF',
                        color: LAWAIH_TOKENS.bgVoid,
                        fontSize: 13,
                        fontWeight: 700,
                        cursor: banReportSubmitting ? 'wait' : 'pointer',
                      }}
                    >
                      {banReportSubmitting ? 'Submitting...' : 'Submit Report'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBanReportOpen(false)}
                      style={{
                        height: 38,
                        padding: '0 16px',
                        borderRadius: 9999,
                        border: 'none',
                        backgroundColor: 'rgba(255,255,255,0.08)',
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => setBanReportOpen(true)}
                    style={{
                      height: 38,
                      padding: '0 18px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: '#FFFFFF',
                      color: LAWAIH_TOKENS.bgVoid,
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Report Profile
                  </button>
                  <button
                    type="button"
                    onClick={() => onNavigate('/')}
                    style={{
                      height: 38,
                      padding: '0 18px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: 'rgba(255,255,255,0.08)',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Back to Home
                  </button>
                </div>
              )}
            </div>
          </div>
        );
      }

      return (
        <div
          style={{
            minHeight: '100%',
            backgroundColor: ENCORE.bgBase,
            padding: 32,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'flex-start',
            gap: 14,
          }}
        >
          <div style={{ color: ENCORE.textPrimary, fontSize: 20, fontWeight: 700 }}>
            Scholar profile not found
          </div>
          <div style={{ color: ENCORE.textSecondary, fontSize: 14 }}>
            This scholar link could not be found in the verified Taffarus catalog.
          </div>
          <button
            type="button"
            onClick={() => onNavigate('/')}
            style={{
              height: 36,
              padding: '0 18px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: ENCORE.textPrimary,
              color: ENCORE.bgBlack,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Back to Home
          </button>
        </div>
      );
    }
    return (
      <View style={[styles.nativeContainer, { padding: 24 }]}>
        <Text style={{ color: ENCORE.textSecondary }}>Scholar profile not found.</Text>
      </View>
    );
  }

  const accent = getDominantAccent(reciter.name);
  const isFollowing = followedScholarIds.includes(reciter.id);
  const isPlayingReciter =
    playback.isPlaying && playback.currentTrack?.reciter_id === reciter.id;

  const handlePlayAll = () => {
    if (tracks.length === 0) return;
    if (isPlayingReciter) {
      togglePlayPause();
    } else {
      playTrack(tracks[0], tracks);
    }
  };

  const handleShuffleAll = () => {
    if (tracks.length === 0) return;
    const shuffled = [...tracks];
    for (let i = shuffled.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
    }
    playTrack(shuffled[0], shuffled);
    showToast(`Shuffling ${reciter.name}`);
  };

  const handleShareScholar = async () => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const url = `${window.location.origin}/scholar/${encodeURIComponent(reciter.slug)}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${reciter.name} · Taffarus`,
          text: `Listen to ${reciter.name} on Taffarus`,
          url,
        });
        return;
      }
    } catch {
      // Fall through to clipboard
    }
    if (navigator.clipboard) {
      await navigator.clipboard.writeText(url).catch(() => {});
      showToast('Scholar profile link copied');
    }
  };

  const trimmedFilter = filterQuery.trim().toLowerCase();
  const filteredTracks = trimmedFilter
    ? tracks.filter(
        (t) =>
          t.title.toLowerCase().includes(trimmedFilter) ||
          (t.album_or_collection || '').toLowerCase().includes(trimmedFilter) ||
          (t.category?.name || '').toLowerCase().includes(trimmedFilter)
      )
    : tracks;

  const visibleTracks =
    trimmedFilter || showAllTracks ? filteredTracks : filteredTracks.slice(0, 10);

  const reciterRole = resolveScholarRole(
    reciter,
    tracks.map((t) => t.category_slug || t.category?.slug || '')
  );
  const verifiedRoleBadgeLabel = getScholarVerifiedLabel(reciterRole);
  const roleDisplayName = getScholarRoleLabel(reciterRole).toLowerCase();

  if (Platform.OS === 'web') {
    return (
      <div style={{ minHeight: '100%', backgroundColor: ENCORE.bgBase }}>
        {/* Hero Header (320px dominant-color gradient or creator banner) */}
        <div
          style={{
            minHeight: isDesktop ? 320 : 240,
            padding: isDesktop ? '48px 24px 28px' : '24px 16px 20px',
            background: reciter.banner_url
              ? `linear-gradient(180deg, rgba(18, 18, 18, 0.45) 0%, #121212 100%), url("${reciter.banner_url}") center/cover no-repeat`
              : `linear-gradient(180deg, rgba(${accent.rgb}, 0.55) 0%, #121212 100%)`,
            display: 'flex',
            flexDirection: isDesktop ? 'row' : 'column',
            alignItems: isDesktop ? 'flex-end' : 'flex-start',
            gap: isDesktop ? 24 : 16,
          }}
        >
          <div
            style={{
              width: isDesktop ? 192 : 120,
              height: isDesktop ? 192 : 120,
              borderRadius: '50%',
              boxShadow: '0 12px 32px rgba(0, 0, 0, 0.5)',
              flexShrink: 0,
              overflow: 'hidden',
            }}
          >
            <SmartArtwork
              uri={getCanonicalScholarAvatar(reciter)}
              seedId={reciter.id}
              categoryHint={reciter.slug}
              variant="scholar"
              title={reciter.name}
              size={isDesktop ? 192 : 120}
              borderRadius={isDesktop ? 96 : 60}
              isPortrait
            />
          </div>

          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                marginBottom: 8,
              }}
            >
              {reciter.verified_badge === true ? (
                <>
                  <Ionicons
                    name="checkmark-circle"
                    size={18}
                    color={ENCORE.accentVerified}
                  />
                  <span
                    style={{
                      color: ENCORE.textPrimary,
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    {verifiedRoleBadgeLabel}
                  </span>
                </>
              ) : (
                <span
                  style={{
                    color: ENCORE.textSecondary,
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  Creator Profile · Taffarus
                </span>
              )}
            </div>

            <h1
              dir="auto"
              lang={isRtlText(reciter.name) ? 'ar' : 'en'}
              style={{
                margin: 0,
                color: ENCORE.textPrimary,
                fontSize: isDesktop ? 'clamp(1.5rem, 2.5vw, 2.5rem)' : 24,
                fontWeight: 800,
                letterSpacing: -0.8,
                lineHeight: isRtlText(reciter.name) ? 1.38 : 1.15,
                display: '-webkit-box',
                WebkitLineClamp: 2,
                WebkitBoxOrient: 'vertical',
                overflow: 'hidden',
              }}
            >
              {reciter.name}
            </h1>

            <div
              style={{
                marginTop: 10,
                color: 'rgba(255,255,255,0.85)',
                fontSize: 14,
                fontWeight: 500,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {(() => {
                const sunniSuffix = reciter.is_verified_sunni === true ? ' · Verified Ahl-us-Sunnah' : '';
                const effectiveTotal = Math.max(tracks.length, exactTrackCount ?? 0);
                if (effectiveTotal === 0) {
                  if (scholarBooks.length > 0) {
                    return `${scholarBooks.length} ${scholarBooks.length === 1 ? 'book' : 'books'}${sunniSuffix}`;
                  }
                  return reciter.is_verified_sunni === true ? 'Verified Ahl-us-Sunnah' : 'Taffarus Creator';
                }
                const knownDurTracks = tracks.filter((t) => (t.duration_sec || 0) > 0);
                const hasAllTracksLoaded = effectiveTotal <= tracks.length;
                const hasReliableTotal =
                  hasAllTracksLoaded &&
                  tracks.length > 0 &&
                  knownDurTracks.length / tracks.length >= 0.8;
                const totalSec = hasReliableTotal
                  ? knownDurTracks.reduce((sum, t) => sum + (t.duration_sec || 0), 0)
                  : 0;
                if (hasReliableTotal && totalSec > 0) {
                  return `${formatCollectionDuration(effectiveTotal, totalSec)}${sunniSuffix}`;
                }
                return `${effectiveTotal.toLocaleString()} ${effectiveTotal === 1 ? 'track' : 'tracks'}${sunniSuffix}`;
              })()}
            </div>
          </div>
        </div>

        {/* Action Bar */}
        <div
          style={{
            padding: isDesktop ? '16px 24px' : '12px 16px',
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <button
            type="button"
            disabled={tracks.length === 0}
            aria-disabled={tracks.length === 0}
            aria-label={
              tracks.length === 0
                ? `No recordings published yet for ${reciter.name}`
                : isPlayingReciter
                ? `Pause ${reciter.name}`
                : `Play ${reciter.name}`
            }
            onClick={handlePlayAll}
            className={tracks.length > 0 ? 'encore-play-white' : undefined}
            style={{
              width: 56,
              height: 56,
              borderRadius: '50%',
              backgroundColor: ENCORE.accentGreen,
              border: 'none',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: tracks.length === 0 ? 'not-allowed' : 'pointer',
              opacity: tracks.length === 0 ? 0.4 : 1,
            }}
          >
            <Ionicons
              name={isPlayingReciter ? 'pause' : 'play'}
              size={24}
              color={LAWAIH_TOKENS.bgVoid}
              style={isPlayingReciter ? undefined : { marginLeft: 3 }}
            />
          </button>

          <button
            type="button"
            disabled={tracks.length === 0}
            aria-disabled={tracks.length === 0}
            aria-label={`Shuffle recordings by ${reciter.name}`}
            onClick={handleShuffleAll}
            style={{
              height: 36,
              padding: '0 16px',
              borderRadius: 9999,
              border: `1px solid ${ENCORE.borderSubtle}`,
              backgroundColor: '#1C1D20',
              color: ENCORE.textPrimary,
              fontSize: 13,
              fontWeight: 700,
              cursor: tracks.length === 0 ? 'not-allowed' : 'pointer',
              opacity: tracks.length === 0 ? 0.4 : 1,
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <Ionicons name="shuffle" size={16} color={ENCORE.textPrimary} />
            <span>Shuffle</span>
          </button>

          <button
            type="button"
            onClick={() => toggleFollowScholar(reciter.id)}
            style={{
              height: 36,
              padding: '0 18px',
              borderRadius: 9999,
              border: `1px solid ${isFollowing ? ENCORE.textPrimary : 'rgba(255,255,255,0.35)'}`,
              backgroundColor: 'transparent',
              color: ENCORE.textPrimary,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {isFollowing ? 'Following' : 'Follow'}
          </button>

          <button
            type="button"
            title="Share scholar profile"
            aria-label="Share scholar profile"
            onClick={handleShareScholar}
            className="encore-icon-hover"
            style={{
              background: 'transparent',
              border: 'none',
              padding: 8,
              cursor: 'pointer',
              color: ENCORE.textSecondary,
              display: 'flex',
            }}
          >
            <Ionicons name="share-outline" size={22} color="currentColor" />
          </button>
        </div>

        {/* Works Tabs */}
        <div
          style={{
            padding: isDesktop ? '4px 24px 16px' : '4px 16px 12px',
            display: 'flex',
            flexWrap: 'wrap',
            gap: 8,
          }}
        >
          {(
            [
              { key: 'popular', label: 'Popular' },
              { key: 'releases', label: `All Releases (${collections.length})` },
              ...(scholarBooks.length > 0
                ? [{ key: 'books' as ScholarTab, label: `Books (${scholarBooks.length})` }]
                : []),
              { key: 'about', label: 'About' },
            ] as Array<{ key: ScholarTab; label: string }>
          ).map((t) => {
            const active = tab === t.key;
            return (
              <button
                key={t.key}
                type="button"
                onClick={() => setTab(t.key)}
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: active ? ENCORE.textPrimary : ENCORE.bgChip,
                  color: active ? ENCORE.bgBlack : ENCORE.textPrimary,
                  fontSize: 13,
                  fontWeight: 500,
                  cursor: 'pointer',
                }}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Tab Body */}
        <div
          style={{
            padding: isDesktop ? '0 24px 48px' : '0 16px 144px',
            display: 'flex',
            flexDirection: 'column',
            gap: 28,
          }}
        >
          {tab === 'popular' ? (
            <>
              <div>
                <div
                  style={{
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    marginBottom: 12,
                  }}
                >
                  <h2
                    style={{
                      margin: 0,
                      color: ENCORE.textPrimary,
                      fontSize: 22,
                      fontWeight: 700,
                    }}
                  >
                    Popular
                  </h2>
                  {tracks.length > 10 ? (
                    <div
                      style={{
                        height: 34,
                        borderRadius: 9999,
                        backgroundColor: ENCORE.bgElevated,
                        padding: '0 12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 8,
                        width: isDesktop ? 240 : '100%',
                      }}
                    >
                      <Ionicons name="search" size={15} color={ENCORE.textSecondary} />
                      <input
                        type="text"
                        value={filterQuery}
                        onChange={(e) => setFilterQuery(e.target.value)}
                        placeholder={`Filter ${Math.max(tracks.length, exactTrackCount ?? 0).toLocaleString()} recordings...`}
                        aria-label={`Filter recordings by ${reciter.name}`}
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
                      {filterQuery.length > 0 ? (
                        <button
                          type="button"
                          aria-label="Clear filter"
                          onClick={() => setFilterQuery('')}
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
                  ) : null}
                </div>
                {loading && tracks.length === 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    {Array.from({ length: 5 }).map((_, i) => (
                      <div
                        key={i}
                        className="encore-skeleton"
                        style={{ height: 56, borderRadius: 4 }}
                      />
                    ))}
                  </div>
                ) : visibleTracks.length === 0 ? (
                  trimmedFilter ? (
                    <div
                      style={{
                        padding: '24px 16px',
                        borderRadius: 8,
                        backgroundColor: ENCORE.bgCardSolid,
                        border: `1px solid ${ENCORE.borderSubtle}`,
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                    >
                      <span style={{ color: ENCORE.textSecondary, fontSize: 14 }}>
                        No recordings match &ldquo;{filterQuery.trim()}&rdquo;.
                      </span>
                      <button
                        type="button"
                        onClick={() => setFilterQuery('')}
                        style={{
                          height: 32,
                          padding: '0 14px',
                          borderRadius: 9999,
                          border: 'none',
                          backgroundColor: ENCORE.accentGreen,
                          color: '#FFFFFF',
                          fontSize: 12.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Clear filter
                      </button>
                    </div>
                  ) : (
                    <div
                      style={{
                        padding: '28px 18px',
                        borderRadius: 8,
                        backgroundColor: ENCORE.bgCardSolid,
                        border: `1px solid ${ENCORE.borderSubtle}`,
                        color: ENCORE.textSecondary,
                        fontSize: 14,
                      }}
                    >
                      No recordings published yet.
                    </div>
                  )
                ) : (
                  <>
                    {visibleTracks.map((track, idx) => (
                      <EncoreTrackRow
                        key={track.id}
                        track={track}
                        index={idx}
                        queue={filteredTracks}
                        showCategory={isDesktop}
                        compact={!isDesktop}
                        onTrackLinkPress={(tr) =>
                          onNavigate(`/track/${encodeURIComponent(tr.id)}`)
                        }
                        onOpenMenu={onOpenMenu}
                      />
                    ))}
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 16, marginTop: 12 }}>
                      {!trimmedFilter && filteredTracks.length > 10 ? (
                        <button
                          type="button"
                          onClick={() => setShowAllTracks((s) => !s)}
                          className="encore-link-hover"
                          style={{
                            background: 'transparent',
                            border: 'none',
                            color: ENCORE.textSecondary,
                            fontSize: 13,
                            fontWeight: 700,
                            cursor: 'pointer',
                            padding: '6px 0',
                          }}
                        >
                          {showAllTracks ? 'Show less' : `See more (${filteredTracks.length})`}
                        </button>
                      ) : null}
                      {hasMoreTracks ? (
                        <button
                          type="button"
                          disabled={loadingMoreTracks}
                          onClick={handleLoadMoreTracks}
                          style={{
                            height: 34,
                            padding: '0 16px',
                            borderRadius: 9999,
                            border: `1px solid ${ENCORE.borderSubtle}`,
                            backgroundColor: ENCORE.bgElevated,
                            color: ENCORE.textPrimary,
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: loadingMoreTracks ? 'wait' : 'pointer',
                            opacity: loadingMoreTracks ? 0.65 : 1,
                          }}
                        >
                          {loadingMoreTracks ? 'Loading more...' : 'Load more recordings'}
                        </button>
                      ) : null}
                    </div>
                  </>
                )}
              </div>

              {/* Linked Books Shelf when scholar/author has kutub in catalog */}
              {scholarBooks.length > 0 ? (
                <div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      marginBottom: 12,
                    }}
                  >
                    <h2
                      style={{
                        margin: 0,
                        color: ENCORE.textPrimary,
                        fontSize: 20,
                        fontWeight: 700,
                      }}
                    >
                      Books by {reciter.name}
                    </h2>
                    {scholarBooks.length > 6 ? (
                      <button
                        type="button"
                        onClick={() => setTab('books')}
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: ENCORE.textSecondary,
                          fontSize: 13,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Show all ({scholarBooks.length})
                      </button>
                    ) : null}
                  </div>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isDesktop
                        ? 'repeat(auto-fill, minmax(170px, 1fr))'
                        : 'repeat(2, minmax(0, 1fr))',
                      gap: 12,
                    }}
                  >
                    {scholarBooks.slice(0, 6).map((book) => (
                      <EncoreCard
                        key={book.id}
                        seedId={book.id}
                        variant="book"
                        shape="portrait"
                        title={normalizeBookTitle(book.title)}
                        subtitle={`${normalizeAuthorName(book.author?.name, reciter.name)} · ${book.language}`}
                        subject={book.category}
                        imageUri={book.cover_url}
                        compact={!isDesktop}
                        onPress={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
                      />
                    ))}
                  </div>
                </div>
              ) : null}

              {/* About Card */}
              <div
                style={{
                  backgroundColor: ENCORE.bgCardSolid,
                  borderRadius: 8,
                  padding: 24,
                  maxWidth: 720,
                }}
              >
                <h3
                  style={{
                    margin: '0 0 10px',
                    color: ENCORE.textPrimary,
                    fontSize: 18,
                    fontWeight: 700,
                  }}
                >
                  About
                </h3>
                <p
                  style={{
                    margin: 0,
                    color: ENCORE.textSecondary,
                    fontSize: 14,
                    lineHeight: 1.65,
                  }}
                >
                  {reciter.bio ||
                    `${reciter.name} is a verified Ahl-us-Sunnah wal-Jama'ah ${roleDisplayName} featured on Taffarus. All recordings are 100% free and ad-free.`}
                </p>
              </div>
            </>
          ) : tab === 'releases' ? (
            collections.length === 0 ? (
              <div
                style={{
                  padding: '28px 18px',
                  borderRadius: 8,
                  backgroundColor: ENCORE.bgCardSolid,
                  border: `1px solid ${ENCORE.borderSubtle}`,
                  color: ENCORE.textSecondary,
                  fontSize: 14,
                }}
              >
                No releases published yet.
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isDesktop
                    ? 'repeat(auto-fill, minmax(184px, 1fr))'
                    : 'repeat(2, minmax(0, 1fr))',
                  gap: 12,
                }}
              >
                {collections.map((col) => (
                  <EncoreCard
                    key={col.slug}
                    title={col.title}
                    subtitle={`${col.tracks.length} ${col.tracks.length === 1 ? 'track' : 'tracks'}`}
                    imageUri={col.cover}
                    compact={!isDesktop}
                    onPress={() =>
                      onNavigate(`/collection/${encodeURIComponent(col.slug)}`)
                    }
                    onPlayPress={() => playTrack(col.tracks[0], col.tracks)}
                  />
                ))}
              </div>
            )
          ) : tab === 'books' ? (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(auto-fill, minmax(174px, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 12,
              }}
            >
              {scholarBooks.map((book) => (
                <EncoreCard
                  key={book.id}
                  seedId={book.id}
                  variant="book"
                  shape="portrait"
                  title={normalizeBookTitle(book.title)}
                  subtitle={`${normalizeAuthorName(book.author?.name, reciter.name)} · ${book.language}`}
                  subject={book.category}
                  imageUri={book.cover_url}
                  compact={!isDesktop}
                  onPress={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
                />
              ))}
            </div>
          ) : (
            <div
              style={{
                backgroundColor: ENCORE.bgCardSolid,
                borderRadius: 8,
                padding: 24,
                maxWidth: 720,
              }}
            >
              <h2 style={{ margin: '0 0 12px', color: ENCORE.textPrimary, fontSize: 20 }}>
                About {reciter.name}
              </h2>
              <p
                style={{
                  margin: 0,
                  color: ENCORE.textSecondary,
                  fontSize: 15,
                  lineHeight: 1.7,
                }}
              >
                {reciter.bio ||
                  `${reciter.name} is a verified Ahl-us-Sunnah wal-Jama'ah ${roleDisplayName}.`}
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <ScrollView style={styles.nativeContainer} contentContainerStyle={{ paddingBottom: 140 }}>
      <View style={[styles.nativeHero, { backgroundColor: accent.hex }]}>
        <SmartArtwork
          uri={getCanonicalScholarAvatar(reciter)}
          title={reciter.name}
          variant="scholar"
          size={112}
          borderRadius={56}
          isPortrait
        />
        <Text style={styles.nativeName}>{reciter.name}</Text>
        <View style={styles.nativeActions}>
          <TouchableOpacity style={styles.nativePlay} onPress={handlePlayAll}>
            <Ionicons name={isPlayingReciter ? 'pause' : 'play'} size={22} color="#000" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.nativeFollow}
            onPress={() => toggleFollowScholar(reciter.id)}
          >
            <Text style={styles.nativeFollowText}>
              {isFollowing ? 'Following' : 'Follow'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>
      <View style={{ padding: 12 }}>
        {visibleTracks.map((t, idx) => (
          <EncoreTrackRow
            key={t.id}
            track={t}
            index={idx}
            queue={tracks}
            onOpenMenu={onOpenMenu}
          />
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  nativeContainer: {
    flex: 1,
    backgroundColor: ENCORE.bgBase,
  },
  nativeHero: {
    padding: 20,
    gap: 10,
  },
  nativeName: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 26,
    fontWeight: '800',
  },
  nativeActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 4,
  },
  nativePlay: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: ENCORE.accentGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nativeFollow: {
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.45)',
    borderRadius: 9999,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  nativeFollowText: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
});
