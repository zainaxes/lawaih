/**
 * Taffarus Phase 3 — "Taffarus Blend" (Viral 1-to-1 Shared Taste Mix)
 *
 * - Generate a shareable `/blend/<token>` invite link with one tap
 * - Computes fused vector `v_blend = normalize(0.5 * v_A + 0.5 * v_B)` + Spiritual Harmony %
 * - Interleaves a fair 50/50 30-track playlist (15 from User A, 15 from User B)
 * - Fast-tracks non-Lawaih friends through a 15-second taste picker or Spotify/YouTube MigrationImporter
 *   so they immediately generate a real Blend without any login wall
 * - One-tap PNG Story Card export via `shareCardGenerator.ts`
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { Track } from '../types/catalog';
import { SmartArtwork } from './SmartArtwork';
import { MigrationImporter } from './MigrationImporter';
import {
  acceptBlendInvite,
  BlendPlaylistData,
  createBlendInvite,
  fetchBlendByToken,
} from '../services/phase3Service';
import {
  downloadOrShareCardPng,
  generateRecapStoryCard,
} from '../services/shareCardGenerator';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface BlendViewProps {
  inviteToken?: string;
  onNavigate: (path: string) => void;
}

export const BlendView: React.FC<BlendViewProps> = ({ inviteToken, onNavigate }) => {
  const { catalog, playTrack, createPlaylist, completeOnboarding, showToast } = useLawaih();

  const [myName, setMyName] = useState<string>(() => {
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      return localStorage.getItem('lawaih_blend_name') || 'Friend';
    }
    return 'Friend';
  });
  const [creating, setCreating] = useState(false);
  const [createdShareUrl, setCreatedShareUrl] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [inviteInfo, setInviteInfo] = useState<{ invite_token: string; creator_name: string } | null>(null);
  const [blend, setBlend] = useState<BlendPlaylistData | null>(null);
  const [accepting, setAccepting] = useState(false);
  const [exportingCard, setExportingCard] = useState(false);
  const [showImporter, setShowImporter] = useState(false);
  const [fastPickedScholars, setFastPickedScholars] = useState<string[]>([]);

  const isFreshVisitor = useMemo(() => {
    if (Platform.OS !== 'web' || typeof localStorage === 'undefined') return false;
    return !localStorage.getItem('lawaih_onboarding_complete_v1');
  }, []);

  useEffect(() => {
    if (!inviteToken) {
      setBlend(null);
      setInviteInfo(null);
      return;
    }
    let active = true;
    setLoading(true);
    fetchBlendByToken(inviteToken)
      .then((res) => {
        if (!active) return;
        if (res.ok && res.blend) {
          setBlend(res.blend);
          setInviteInfo(null);
        } else if (res.ok && res.invite) {
          setInviteInfo(res.invite);
          setBlend(null);
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [inviteToken]);

  const handleCreateInvite = async () => {
    setCreating(true);
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      localStorage.setItem('lawaih_blend_name', myName.trim() || 'Listener');
    }
    const res = await createBlendInvite(myName.trim() || 'Listener');
    setCreating(false);
    if (res.ok && res.share_url) {
      setCreatedShareUrl(res.share_url);
      navigator.clipboard?.writeText(res.share_url).catch(() => {});
      showToast('Blend invite link copied — send it on WhatsApp!');
    } else {
      showToast(res.error || 'Could not create Blend invite');
    }
  };

  const handleAcceptBlend = async () => {
    if (!inviteToken) return;
    setAccepting(true);
    if (Platform.OS === 'web' && typeof localStorage !== 'undefined') {
      localStorage.setItem('lawaih_blend_name', myName.trim() || 'Friend');
    }
    // If a new friend picked 1–3 scholars in the 15-second picker, seed their vector first
    if (fastPickedScholars.length > 0) {
      await completeOnboarding({
        scholarIds: fastPickedScholars,
        languages: ['Arabic', 'Urdu', 'English'],
        intents: ['quran', 'bayan', 'naat'],
      });
    }
    const res = await acceptBlendInvite(inviteToken, myName.trim() || 'Friend');
    setAccepting(false);
    if (res.ok && res.blend) {
      setBlend(res.blend);
      setInviteInfo(null);
      showToast(`Taffarus Blend created — ${res.blend.harmony_pct}% Spiritual Harmony!`);
    } else {
      showToast(res.error || 'Could not generate Blend');
    }
  };

  const playableTracks = useMemo<Track[]>(() => {
    if (!blend) return [];
    const byId = new Map((catalog?.tracks || []).map((t) => [t.id, t]));
    return blend.tracks
      .map((entry) => {
        const match = byId.get(entry.track_id);
        if (match) return match;
        if (!entry.audio_url) return null;
        return {
          id: entry.track_id,
          title: entry.title,
          audio_320k_url: entry.audio_url,
          audio_64k_url: entry.audio_url,
          cover_url: entry.cover_url || undefined,
          duration_sec: entry.duration_sec || 300,
          surah_number: entry.surah_number ?? undefined,
          quran_com_reciter_id: entry.quran_com_reciter_id ?? undefined,
          reciter: {
            id: entry.reciter_id || 'blend',
            name: entry.reciter_name || 'Verified Scholar',
            slug: 'scholar',
          },
          category: {
            id: 'blend-cat',
            name: entry.category_slug || 'quran',
            slug: entry.category_slug || 'quran',
          },
        } as Track;
      })
      .filter((t): t is Track => Boolean(t));
  }, [blend, catalog?.tracks]);

  const handleExportBlendCard = async () => {
    if (!blend) return;
    setExportingCard(true);
    try {
      const { dataUrl, blob } = await generateRecapStoryCard({
        periodLabel: 'TAFFARUS SPIRITUAL BLEND',
        headline: `${blend.user_a_name} + ${blend.user_b_name}`,
        metricValue: `${blend.harmony_pct}%`,
        metricLabel: 'Spiritual Harmony Match',
        secondaryLine: blend.shared_top_reciter_name
          ? `United by ${blend.shared_top_reciter_name} & 30 curated tracks`
          : '30 hand-blended Ahl-us-Sunnah recitations, bayans & naats',
        badgeTitle: blend.shared_top_reciter_name || 'Ahl-us-Sunnah Harmony',
        badgeSubtitle: 'Create your own free Blend at taffarus.com/blend',
        artworkUrl: blend.tracks[0]?.cover_url || null,
        accentHex: LAWAIH_TOKENS.accentPrimary,
      });
      await downloadOrShareCardPng(
        dataUrl,
        blob,
        `lawaih-blend-${blend.harmony_pct}.png`,
        `${blend.user_a_name} & ${blend.user_b_name} have ${blend.harmony_pct}% Spiritual Harmony on Taffarus!`,
        `https://taffarus.com/blend/${encodeURIComponent(blend.invite_token)}`
      );
      showToast('Blend Harmony card ready to share');
    } finally {
      setExportingCard(false);
    }
  };

  if (Platform.OS !== 'web') return null;

  return (
    <div style={{ minHeight: '100%', padding: '28px 24px 120px', maxWidth: 940, margin: '0 auto' }}>
      {/* CREATE INVITE VIEW (/blend) */}
      {!inviteToken ? (
        <div
          style={{
            background: 'linear-gradient(135deg, #123326 0%, #1B2436 55%, #121212 100%)',
            borderRadius: 18,
            padding: 32,
            border: `1px solid ${ENCORE.borderSubtle}`,
          }}
        >
          <span
            style={{
              display: 'inline-block',
              backgroundColor: 'rgba(52, 136, 136,0.16)',
              color: ENCORE.accentGreen,
              padding: '4px 12px',
              borderRadius: 9999,
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              marginBottom: 14,
            }}
          >
            Taffarus Blend · 1-to-1 Taste Fusion
          </span>
          <h1 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 34, fontWeight: 800, margin: '0 0 12px' }}>
            Fuse Your Spiritual Taste With a Friend
          </h1>
          <p style={{ color: ENCORE.textSecondary, fontSize: 15, lineHeight: 1.65, maxWidth: 640, margin: '0 0 24px' }}>
            Send a single WhatsApp link to a friend or spouse. Taffarus combines both of your favorite Qaris, scholars, and Naat Khawans into a balanced 50/50 playlist and reveals your Spiritual Harmony %.
          </p>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <input
              type="text"
              value={myName}
              onChange={(e) => setMyName(e.target.value)}
              placeholder="Your first name"
              style={{
                height: 44,
                padding: '0 16px',
                borderRadius: 10,
                border: `1px solid ${ENCORE.borderSubtle}`,
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 14.5,
                minWidth: 210,
              }}
            />
            <button
              type="button"
              disabled={creating}
              onClick={handleCreateInvite}
              style={{
                height: 44,
                padding: '0 24px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: LAWAIH_TOKENS.bgVoid,
                fontSize: 14.5,
                fontWeight: 800,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 8,
              }}
            >
              <Ionicons name="sparkles" size={18} color="#000" />
              {creating ? 'Generating Link…' : 'Create Blend Invite Link'}
            </button>
          </div>

          {createdShareUrl ? (
            <div
              style={{
                marginTop: 22,
                padding: 16,
                borderRadius: 12,
                backgroundColor: 'rgba(0,0,0,0.45)',
                border: `1px solid ${ENCORE.accentGreen}`,
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div style={{ minWidth: 0, flex: 1 }}>
                <div style={{ color: ENCORE.accentGreen, fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                  INVITE READY — SHARE WITH ONE FRIEND
                </div>
                <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 13.5, wordBreak: 'break-all' }}>{createdShareUrl}</div>
              </div>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(createdShareUrl).catch(() => {});
                  showToast('Blend link copied');
                }}
                style={{
                  height: 36,
                  padding: '0 16px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: '#FFFFFF',
                  color: LAWAIH_TOKENS.bgVoid,
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Copy Link
              </button>
            </div>
          ) : null}
        </div>
      ) : loading ? (
        <div style={{ color: ENCORE.textSecondary, fontSize: 15, padding: 24 }}>
          Loading Taffarus Blend…
        </div>
      ) : inviteInfo && !blend ? (
        /* INVITE ACCEPTANCE & ZERO-FRICTION 15s ONBOARDING / IMPORTER FUNNEL */
        <div
          style={{
            background: 'linear-gradient(145deg, #132F23 0%, #141414 70%)',
            borderRadius: 18,
            padding: 28,
            border: `1px solid ${ENCORE.borderSubtle}`,
          }}
        >
          <div style={{ color: ENCORE.accentGreen, fontSize: 12.5, fontWeight: 800, textTransform: 'uppercase', marginBottom: 8 }}>
            Taffarus Blend Invitation
          </div>
          <h1 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 30, fontWeight: 800, margin: '0 0 10px' }}>
            {inviteInfo.creator_name} invited you to a Taffarus Blend
          </h1>
          <p style={{ color: ENCORE.textSecondary, fontSize: 15, lineHeight: 1.6, margin: '0 0 22px' }}>
            Enter your name below to fuse both of your favorite Sunni Qaris, scholars, and Naats into a shared 30-track playlist.
          </p>

          {/* Fast-Track 15-Second Scholar Picker for brand-new friends */}
          {isFreshVisitor && (catalog?.reciters || []).length > 0 ? (
            <div style={{ marginBottom: 22 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 14, fontWeight: 700 }}>
                  New to Taffarus? Tap 1–3 favorite Qaris/Scholars (15 seconds)
                </span>
                <button
                  type="button"
                  onClick={() => setShowImporter(true)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: ENCORE.accentGreen,
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Or import from Spotify / YouTube →
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {(catalog?.reciters || []).slice(0, 12).map((rec) => {
                  const selected = fastPickedScholars.includes(rec.id);
                  return (
                    <button
                      key={rec.id}
                      type="button"
                      onClick={() =>
                        setFastPickedScholars((prev) =>
                          prev.includes(rec.id)
                            ? prev.filter((id) => id !== rec.id)
                            : prev.length < 5
                              ? [...prev, rec.id]
                              : prev
                        )
                      }
                      style={{
                        height: 36,
                        padding: '0 14px',
                        borderRadius: 9999,
                        border: `1px solid ${selected ? ENCORE.accentGreen : ENCORE.borderSubtle}`,
                        backgroundColor: selected ? 'rgba(52, 136, 136,0.18)' : LAWAIH_TOKENS.bgEditorial,
                        color: selected ? ENCORE.accentGreen : '#FFFFFF',
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {rec.name}
                    </button>
                  );
                })}
              </div>
            </div>
          ) : null}

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center' }}>
            <input
              type="text"
              value={myName}
              onChange={(e) => setMyName(e.target.value)}
              placeholder="Your name"
              style={{
                height: 44,
                padding: '0 16px',
                borderRadius: 10,
                border: `1px solid ${ENCORE.borderSubtle}`,
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 14.5,
                minWidth: 200,
              }}
            />
            <button
              type="button"
              disabled={accepting}
              onClick={handleAcceptBlend}
              style={{
                height: 44,
                padding: '0 24px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: LAWAIH_TOKENS.bgVoid,
                fontSize: 14.5,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {accepting ? 'Blending Vectors…' : `Blend with ${inviteInfo.creator_name}`}
            </button>
          </div>
        </div>
      ) : blend ? (
        /* COMPLETED BLEND PLAYLIST & SPIRITUAL HARMONY CARD */
        <div>
          <div
            style={{
              background: 'linear-gradient(135deg, #103A29 0%, #1C2B42 55%, #121212 100%)',
              borderRadius: 18,
              padding: 28,
              border: `1px solid ${ENCORE.borderSubtle}`,
              marginBottom: 24,
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 20,
            }}
          >
            <div>
              <div style={{ color: ENCORE.accentGreen, fontSize: 12, fontWeight: 800, letterSpacing: '0.08em' }}>
                TAFFARUS BLEND · 50 / 50 TASTE FUSION
              </div>
              <h1 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 32, fontWeight: 800, margin: '6px 0 8px' }}>
                {blend.user_a_name} + {blend.user_b_name}
              </h1>
              {blend.shared_top_reciter_name ? (
                <div
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    backgroundColor: 'rgba(255,255,255,0.1)',
                    padding: '5px 12px',
                    borderRadius: 9999,
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 13,
                    fontWeight: 600,
                    marginBottom: 18,
                  }}
                >
                  <Ionicons name="checkmark-circle" size={15} color={ENCORE.accentGreen} />
                  Shared Top Scholar: {blend.shared_top_reciter_name}
                </div>
              ) : null}

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  disabled={playableTracks.length === 0}
                  onClick={() => {
                    if (playableTracks.length > 0) {
                      playTrack(playableTracks[0], playableTracks);
                    }
                  }}
                  style={{
                    height: 42,
                    padding: '0 22px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: ENCORE.accentGreen,
                    color: LAWAIH_TOKENS.bgVoid,
                    fontSize: 14,
                    fontWeight: 800,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <Ionicons name="play" size={18} color="#000" />
                  Play Blend ({playableTracks.length})
                </button>
                <button
                  type="button"
                  disabled={exportingCard}
                  onClick={handleExportBlendCard}
                  style={{
                    height: 42,
                    padding: '0 18px',
                    borderRadius: 9999,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: LAWAIH_TOKENS.bgEditorial,
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 13.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {exportingCard ? 'Rendering Card…' : 'Share Harmony Card'}
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    const pl = await createPlaylist(
                      `${blend.user_a_name} + ${blend.user_b_name} Blend`,
                      undefined,
                      playableTracks.map((t) => t.id)
                    );
                    showToast('Blend saved to Your Library');
                    onNavigate(`/playlist/${encodeURIComponent(pl.id)}`);
                  }}
                  style={{
                    height: 42,
                    padding: '0 18px',
                    borderRadius: 9999,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: 'transparent',
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 13.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Save to Library
                </button>
              </div>
            </div>

            {/* Spiritual Harmony Score Ring */}
            <div
              style={{
                width: 152,
                height: 152,
                borderRadius: '50%',
                border: `4px solid ${ENCORE.accentGreen}`,
                backgroundColor: 'rgba(0,0,0,0.45)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                flexShrink: 0,
              }}
            >
              <div style={{ color: ENCORE.accentGreen, fontSize: 40, fontWeight: 900, lineHeight: 1 }}>
                {blend.harmony_pct}%
              </div>
              <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 11.5, fontWeight: 700, marginTop: 6, textAlign: 'center' }}>
                SPIRITUAL HARMONY
              </div>
            </div>
          </div>

          {/* 30-Track 50/50 Playlist */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {blend.tracks.map((entry, idx) => {
              const tObj = playableTracks.find((t) => t.id === entry.track_id);
              const badgeName = entry.contributor === 'A' ? blend.user_a_name : blend.user_b_name;
              return (
                <button
                  key={`${entry.track_id}-${idx}`}
                  type="button"
                  onClick={() => {
                    if (tObj) playTrack(tObj, playableTracks);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 14px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: ENCORE.bgCardSolid,
                    color: LAWAIH_TOKENS.textPrimary,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <span style={{ color: ENCORE.textSecondary, fontSize: 13, width: 22 }}>{idx + 1}</span>
                  <SmartArtwork
                    uri={entry.cover_url || undefined}
                    title={entry.title}
                    categoryHint={entry.category_slug || 'quran'}
                    size={44}
                    borderRadius={6}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 14.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {entry.title}
                    </div>
                    <div style={{ fontSize: 12.5, color: ENCORE.textSecondary }}>
                      {entry.reciter_name}
                    </div>
                  </div>
                  <span
                    style={{
                      padding: '4px 10px',
                      borderRadius: 9999,
                      fontSize: 11.5,
                      fontWeight: 700,
                      backgroundColor:
                        entry.contributor === 'A'
                          ? 'rgba(52, 136, 136,0.16)'
                          : 'rgba(61,145,244,0.18)',
                      color: entry.contributor === 'A' ? ENCORE.accentGreen : '#7CC4FF',
                    }}
                  >
                    Picked for {badgeName}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      ) : (
        <div style={{ color: ENCORE.textSecondary, fontSize: 15 }}>
          This Blend invite could not be found.{' '}
          <button
            type="button"
            onClick={() => onNavigate('/blend')}
            style={{ background: 'transparent', border: 'none', color: ENCORE.accentGreen, cursor: 'pointer', fontWeight: 700 }}
          >
            Create a new Taffarus Blend
          </button>
        </div>
      )}

      {/* Optional Embedded Spotify / YouTube Importer for non-Lawaih friends */}
      {showImporter ? (
        <MigrationImporter
          visible={showImporter}
          onClose={() => setShowImporter(false)}
          onComplete={() => {
            setShowImporter(false);
            showToast('Taste imported! Now tap Blend to generate your mix');
          }}
        />
      ) : null}
    </div>
  );
};
