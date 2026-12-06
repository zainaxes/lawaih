/**
 * Lawaih Phase 3 — "Lawaih Scholar & Creator Studio"
 *
 * Transparent Algorithmic Health & Growth Dashboard:
 *  - Stage 1 -> Stage 4 Algorithmic Distribution Tier Indicator
 *  - Quality Metrics from `item_quality_metrics`:
 *      Save Rate, Completion Rate, Early Skip Rate (<30s), Lamhat-to-Full Conversion Rate
 *  - Visual Rewind Heatmap bar chart from `track_rewind_heatmaps` highlighting the exact peak hook second
 *  - Authenticated One-Tap Official Lamhat Clip Publisher (`POST /api/studio/lamhat-clip`)
 */

import React, { useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { SmartArtwork } from './SmartArtwork';
import { creatorSupabase } from '../services/creatorService';
import {
  fetchStudioDiagnostics,
  publishOfficialLamhatClip,
  StudioDiagnosticsResponse,
  StudioTrackDiagnostic,
} from '../services/phase3Service';

interface CreatorStudioProps {
  onNavigate: (path: string) => void;
}

const ALGO_STAGES = [
  { tier: 1, title: 'Stage 1', desc: 'Seed Cohort Exploration' },
  { tier: 2, title: 'Stage 2', desc: 'Radio & Autoplay Rotation' },
  { tier: 3, title: 'Stage 3', desc: 'Weekly Noor Discovery' },
  { tier: 4, title: 'Stage 4', desc: 'Trending & Featured' },
];

function pct(v?: number): string {
  return `${Math.round((Number(v) || 0) * 100)}%`;
}

function formatSec(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const CreatorStudio: React.FC<CreatorStudioProps> = ({ onNavigate }) => {
  const { catalog, showToast } = useLawaih();

  const scholars = useMemo(() => (catalog?.reciters || []).slice(0, 60), [catalog?.reciters]);
  const [selectedScholarId, setSelectedScholarId] = useState<string>('');
  const [diagnostics, setDiagnostics] = useState<StudioDiagnosticsResponse | null>(null);
  const [loading, setLoading] = useState<boolean>(false);
  const [selectedTrackId, setSelectedTrackId] = useState<string>('');

  // Official Lamhat Clip Publisher state
  const [clipStartSec, setClipStartSec] = useState<number>(20);
  const [clipDurationSec, setClipDurationSec] = useState<number>(30);
  const [captionPreview, setCaptionPreview] = useState<string>('');
  const [publishing, setPublishing] = useState<boolean>(false);
  const [creatorAccessToken, setCreatorAccessToken] = useState<string | null>(null);
  const [studioTab, setStudioTab] = useState<'analytics' | 'payouts'>('analytics');
  const [payoutData, setPayoutData] = useState<{
    ledger: Array<{
      period_month: string;
      verified_organic_sec: number;
      unique_plus_listeners: number;
      subscription_share_cents: number;
      patronage_cents: number;
      total_payout_cents: number;
      payout_status: string;
    }>;
    lifetime_payout_cents: number;
    lifetime_patronage_cents: number;
  } | null>(null);
  const [payoutLoading, setPayoutLoading] = useState<boolean>(false);

  useEffect(() => {
    creatorSupabase.auth
      .getSession()
      .then(({ data }) => {
        setCreatorAccessToken(data.session?.access_token || null);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!selectedScholarId && scholars.length > 0) {
      setSelectedScholarId(scholars[0].id);
    }
  }, [scholars, selectedScholarId]);

  useEffect(() => {
    if (!selectedScholarId) return;
    let active = true;
    setLoading(true);
    fetchStudioDiagnostics(selectedScholarId)
      .then((res) => {
        if (!active) return;
        setDiagnostics(res);
        const firstTrack = res.tracks?.[0];
        if (firstTrack) {
          setSelectedTrackId(firstTrack.track_id);
          setClipStartSec(firstTrack.top_hook_sec || 20);
        } else {
          setSelectedTrackId('');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedScholarId]);

  useEffect(() => {
    if (studioTab !== 'payouts' || !creatorAccessToken) return;
    let active = true;
    setPayoutLoading(true);
    const qs = selectedScholarId ? `?scholarId=${encodeURIComponent(selectedScholarId)}` : '';
    fetch(`/api/v1/creator/payouts${qs}`, {
      headers: { Authorization: `Bearer ${creatorAccessToken}` },
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (active && json?.ok && json.data) {
          setPayoutData(json.data);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setPayoutLoading(false);
      });
    return () => {
      active = false;
    };
  }, [studioTab, creatorAccessToken, selectedScholarId]);

  const selectedTrack: StudioTrackDiagnostic | null = useMemo(() => {
    const list = diagnostics?.tracks || [];
    return list.find((t) => t.track_id === selectedTrackId) || list[0] || null;
  }, [diagnostics?.tracks, selectedTrackId]);

  const handleSelectTrack = (t: StudioTrackDiagnostic) => {
    setSelectedTrackId(t.track_id);
    setClipStartSec(t.top_hook_sec || 20);
  };

  const handlePublishClip = async () => {
    if (!selectedTrack) return;
    if (!creatorAccessToken) {
      showToast('Sign in to Lawaih for Creators to publish official Lamhat clips');
      onNavigate('/creators');
      return;
    }
    setPublishing(true);
    const res = await publishOfficialLamhatClip({
      trackId: selectedTrack.track_id,
      clipStartSec,
      clipEndSec: clipStartSec + clipDurationSec,
      captionPreview,
      accessToken: creatorAccessToken,
    });
    setPublishing(false);
    if (res.ok) {
      showToast('Official Lamhat clip published to discovery feed!');
      setCaptionPreview('');
    } else {
      showToast(res.error || 'Could not publish clip');
    }
  };

  if (Platform.OS !== 'web') return null;

  const currentTier = diagnostics?.algorithmic_tier || 1;
  const maxRewind = Math.max(
    1,
    ...(selectedTrack?.rewind_buckets || []).map((b) => b.rewind_count || 0)
  );

  return (
    <div style={{ minHeight: '100%', padding: '24px 24px 120px', maxWidth: 1080, margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          marginBottom: 22,
        }}
      >
        <div>
          <span
            style={{
              display: 'inline-block',
              backgroundColor: 'rgba(30,215,96,0.16)',
              color: ENCORE.accentGreen,
              padding: '4px 10px',
              borderRadius: 9999,
              fontSize: 11.5,
              fontWeight: 800,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              marginBottom: 8,
            }}
          >
            Lawaih Scholar &amp; Creator Studio
          </span>
          <h1 style={{ color: '#FFFFFF', fontSize: 30, fontWeight: 800, margin: 0 }}>
            Algorithmic Health &amp; Lamhat Publisher
          </h1>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <select
            aria-label="Select Verified Scholar"
            value={selectedScholarId}
            onChange={(e) => setSelectedScholarId(e.target.value)}
            style={{
              height: 40,
              padding: '0 14px',
              borderRadius: 8,
              border: `1px solid ${ENCORE.borderSubtle}`,
              backgroundColor: '#181818',
              color: '#FFFFFF',
              fontSize: 13.5,
              maxWidth: 260,
            }}
          >
            {scholars.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => onNavigate('/creators')}
            style={{
              height: 40,
              padding: '0 16px',
              borderRadius: 9999,
              border: `1px solid ${ENCORE.borderSubtle}`,
              backgroundColor: creatorAccessToken ? 'rgba(30,215,96,0.14)' : '#181818',
              color: creatorAccessToken ? ENCORE.accentGreen : '#FFFFFF',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {creatorAccessToken ? 'Creator Signed In ✓' : 'Creator Portal Sign-In'}
          </button>
        </div>
      </div>

      {/* Studio Tab Switcher: Analytics vs Transparent User-Centric Payouts */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 20 }}>
        {(
          [
            { key: 'analytics', label: 'Algorithmic Health & Lamhat' },
            { key: 'payouts', label: 'User-Centric Payouts & Patronage' },
          ] as const
        ).map((tab) => {
          const active = studioTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              onClick={() => setStudioTab(tab.key)}
              style={{
                height: 34,
                padding: '0 16px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: active ? '#FFFFFF' : 'rgba(255,255,255,0.08)',
                color: active ? '#000000' : '#FFFFFF',
                fontSize: 13,
                fontWeight: active ? 700 : 500,
                cursor: 'pointer',
              }}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {studioTab === 'payouts' ? (
        <div
          style={{
            backgroundColor: ENCORE.bgCardSolid,
            borderRadius: 14,
            padding: 22,
            marginBottom: 24,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <div>
            <div style={{ color: ENCORE.accentGreen, fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.06em' }}>
              Ethical User-Centric Distribution (70% Organic Split)
            </div>
            <h2 style={{ color: '#FFFFFF', fontSize: 20, fontWeight: 800, margin: '4px 0 6px' }}>
              Monthly Scholar Payouts &amp; Direct Patronage
            </h2>
            <p style={{ color: ENCORE.textSecondary, fontSize: 13, margin: 0, lineHeight: 1.5 }}>
              Each Lawaih Plus &amp; Patron member&apos;s scholar pool is split strictly across the verified scholars
              that listener organically engaged with (&ge;30s anti-fraud filtered listens), plus 100% of direct Sadaqah patronage.
            </p>
          </div>

          {!creatorAccessToken ? (
            <div style={{ padding: 16, borderRadius: 8, backgroundColor: '#181818', color: ENCORE.textSecondary, fontSize: 13.5 }}>
              Sign in via <strong style={{ color: '#FFFFFF' }}>Creator Portal Sign-In</strong> to inspect your verified monthly payout ledger.
            </div>
          ) : payoutLoading ? (
            <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>Loading payout ledger...</div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12 }}>
                <div style={{ backgroundColor: '#181818', borderRadius: 8, padding: 14 }}>
                  <div style={{ color: ENCORE.textSecondary, fontSize: 12 }}>Lifetime Total Payout</div>
                  <div style={{ color: ENCORE.accentGreen, fontSize: 24, fontWeight: 800, marginTop: 4 }}>
                    ${((payoutData?.lifetime_payout_cents || 0) / 100).toFixed(2)}
                  </div>
                </div>
                <div style={{ backgroundColor: '#181818', borderRadius: 8, padding: 14 }}>
                  <div style={{ color: ENCORE.textSecondary, fontSize: 12 }}>Direct Scholar Patronage</div>
                  <div style={{ color: '#FFFFFF', fontSize: 24, fontWeight: 800, marginTop: 4 }}>
                    ${((payoutData?.lifetime_patronage_cents || 0) / 100).toFixed(2)}
                  </div>
                </div>
                <div style={{ backgroundColor: '#181818', borderRadius: 8, padding: 14 }}>
                  <div style={{ color: ENCORE.textSecondary, fontSize: 12 }}>Recorded Months</div>
                  <div style={{ color: '#FFFFFF', fontSize: 24, fontWeight: 800, marginTop: 4 }}>
                    {payoutData?.ledger?.length || 0}
                  </div>
                </div>
              </div>

              {!payoutData?.ledger?.length ? (
                <div style={{ padding: 14, borderRadius: 8, backgroundColor: '#181818', color: ENCORE.textSecondary, fontSize: 13 }}>
                  No monthly payout entries settled yet for this scholar profile. Payouts compute at month close via organic Plus listener share.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {payoutData.ledger.map((row) => (
                    <div
                      key={row.period_month}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 8,
                        backgroundColor: '#181818',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ color: '#FFFFFF', fontSize: 14, fontWeight: 700 }}>{row.period_month}</div>
                        <div style={{ color: ENCORE.textSecondary, fontSize: 12, marginTop: 2 }}>
                          {Math.round(row.verified_organic_sec / 60)} organic min · {row.unique_plus_listeners} Plus listeners
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ color: ENCORE.accentGreen, fontSize: 15, fontWeight: 800 }}>
                          ${(row.total_payout_cents / 100).toFixed(2)}
                        </div>
                        <div style={{ color: ENCORE.textSecondary, fontSize: 11.5 }}>
                          Sub ${(row.subscription_share_cents / 100).toFixed(2)} + Patronage ${(row.patronage_cents / 100).toFixed(2)} · {row.payout_status}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      ) : null}

      {/* Stage 1 -> Stage 4 Algorithmic Distribution Tier Meter */}
      <div
        style={{
          display: studioTab === 'analytics' ? 'block' : 'none',
          backgroundColor: ENCORE.bgCardSolid,
          borderRadius: 14,
          padding: 20,
          border: `1px solid ${ENCORE.borderSubtle}`,
          marginBottom: 20,
        }}
      >
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 14 }}>
          <div>
            <div style={{ color: '#FFFFFF', fontSize: 16, fontWeight: 700 }}>
              Algorithmic Distribution Status
            </div>
            <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>
              {diagnostics?.algorithmic_tier_label || 'Stage 1 · Seed Cohort Exploration'}
            </div>
          </div>
          <span style={{ color: ENCORE.accentGreen, fontSize: 13, fontWeight: 800 }}>
            {(diagnostics?.summary?.total_plays || 0).toLocaleString()} verified plays
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 10 }}>
          {ALGO_STAGES.map((st) => {
            const reached = currentTier >= st.tier;
            return (
              <div
                key={st.tier}
                style={{
                  padding: 14,
                  borderRadius: 10,
                  backgroundColor: reached ? 'rgba(30,215,96,0.12)' : '#141414',
                  border: `1px solid ${reached ? ENCORE.accentGreen : ENCORE.borderSubtle}`,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 4 }}>
                  <span style={{ color: reached ? ENCORE.accentGreen : ENCORE.textSecondary, fontSize: 12, fontWeight: 800 }}>
                    {st.title}
                  </span>
                  <Ionicons
                    name={reached ? 'checkmark-circle' : 'ellipse-outline'}
                    size={16}
                    color={reached ? ENCORE.accentGreen : ENCORE.textSubdued}
                  />
                </div>
                <div style={{ color: '#FFFFFF', fontSize: 13.5, fontWeight: 600 }}>{st.desc}</div>
              </div>
            );
          })}
        </div>
      </div>

      {/* 4 Quality Metric Cards */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 12,
          marginBottom: 22,
        }}
      >
        {[
          {
            label: 'Save Rate',
            value: pct(diagnostics?.summary?.avg_save_rate),
            hint: 'Listeners saving or bookmarking',
            color: '#1ED760',
          },
          {
            label: 'Completion Rate',
            value: pct(diagnostics?.summary?.avg_completion_rate),
            hint: 'Target ≥ 55% for Stage 3 boost',
            color: '#3D91F4',
          },
          {
            label: 'Early Skip Rate (<30s)',
            value: pct(diagnostics?.summary?.avg_early_skip_rate),
            hint: 'Lower is healthier (< 25%)',
            color: '#F59E0B',
          },
          {
            label: 'Lamhat → Full Conversion',
            value: pct(diagnostics?.summary?.avg_lamhat_conversion_rate),
            hint: 'Clip viewers continuing to full track',
            color: '#A855F7',
          },
        ].map((card) => (
          <div
            key={card.label}
            style={{
              backgroundColor: ENCORE.bgCardSolid,
              borderRadius: 12,
              padding: 16,
              border: `1px solid ${ENCORE.borderSubtle}`,
            }}
          >
            <div style={{ color: ENCORE.textSecondary, fontSize: 12.5, fontWeight: 600, marginBottom: 6 }}>
              {card.label}
            </div>
            <div style={{ color: card.color, fontSize: 30, fontWeight: 900, marginBottom: 4 }}>
              {loading ? '—' : card.value}
            </div>
            <div style={{ color: ENCORE.textSubdued, fontSize: 12 }}>{card.hint}</div>
          </div>
        ))}
      </div>

      {/* Rewind Heatmap + One-Tap Official Lamhat Publisher */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(320px, 1fr))', gap: 18 }}>
        {/* Left: Track list */}
        <div
          style={{
            backgroundColor: ENCORE.bgCardSolid,
            borderRadius: 14,
            padding: 18,
            border: `1px solid ${ENCORE.borderSubtle}`,
          }}
        >
          <div style={{ color: '#FFFFFF', fontSize: 16, fontWeight: 700, marginBottom: 12 }}>
            Catalog Tracks ({diagnostics?.tracks?.length || 0})
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 420, overflowY: 'auto' }}>
            {(diagnostics?.tracks || []).map((tr) => {
              const active = tr.track_id === selectedTrack?.track_id;
              return (
                <button
                  key={tr.track_id}
                  type="button"
                  onClick={() => handleSelectTrack(tr)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    padding: '10px 12px',
                    borderRadius: 8,
                    border: `1px solid ${active ? ENCORE.accentGreen : 'transparent'}`,
                    backgroundColor: active ? 'rgba(30,215,96,0.12)' : '#141414',
                    color: '#FFFFFF',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <SmartArtwork
                    uri={tr.cover_url || undefined}
                    title={tr.title}
                    categoryHint={tr.category_slug}
                    size={40}
                    borderRadius={6}
                  />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontSize: 13.5, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {tr.title}
                    </div>
                    <div style={{ fontSize: 12, color: ENCORE.textSecondary }}>
                      {tr.total_plays} plays · Comp {pct(tr.completion_rate)} · Peak {formatSec(tr.top_hook_sec)}
                    </div>
                  </div>
                </button>
              );
            })}
            {!loading && (diagnostics?.tracks || []).length === 0 ? (
              <div style={{ color: ENCORE.textSecondary, fontSize: 13.5 }}>
                No verified tracks found for this scholar yet.
              </div>
            ) : null}
          </div>
        </div>

        {/* Right: Visual Rewind Heatmap + One-Tap Lamhat Clip Publisher */}
        <div
          style={{
            backgroundColor: ENCORE.bgCardSolid,
            borderRadius: 14,
            padding: 18,
            border: `1px solid ${ENCORE.borderSubtle}`,
            display: 'flex',
            flexDirection: 'column',
            gap: 18,
          }}
        >
          <div>
            <div style={{ color: '#FFFFFF', fontSize: 16, fontWeight: 700, marginBottom: 4 }}>
              Rewind Heatmap · Most Replayed Moments
            </div>
            <div style={{ color: ENCORE.textSecondary, fontSize: 12.5 }}>
              {selectedTrack
                ? `${selectedTrack.title} — Peak hook at ${formatSec(selectedTrack.top_hook_sec)} (${selectedTrack.top_hook_rewinds} rewinds)`
                : 'Select a track to inspect rewind peaks'}
            </div>
          </div>

          {/* Visual Heatmap Bar Chart */}
          <div
            style={{
              height: 120,
              backgroundColor: '#121212',
              borderRadius: 10,
              padding: '14px 12px 10px',
              display: 'flex',
              alignItems: 'flex-end',
              gap: 4,
              border: `1px solid ${ENCORE.borderSubtle}`,
            }}
          >
            {(selectedTrack?.rewind_buckets?.length
              ? selectedTrack.rewind_buckets
              : Array.from({ length: 16 }, (_, idx) => ({
                  bucket_sec: idx * 10,
                  rewind_count: idx === 2 ? 4 : 1,
                }))
            ).map((bucket) => {
              const heightPct = Math.max(12, Math.round(((bucket.rewind_count || 0) / maxRewind) * 100));
              const isPeak = bucket.bucket_sec === (selectedTrack?.top_hook_sec ?? 20);
              return (
                <button
                  key={bucket.bucket_sec}
                  type="button"
                  title={`${formatSec(bucket.bucket_sec)} — ${bucket.rewind_count} rewinds (click to set clip start)`}
                  onClick={() => setClipStartSec(bucket.bucket_sec)}
                  style={{
                    flex: 1,
                    height: `${heightPct}%`,
                    borderRadius: '4px 4px 0 0',
                    border: 'none',
                    backgroundColor: isPeak ? ENCORE.accentGreen : 'rgba(30,215,96,0.35)',
                    cursor: 'pointer',
                    padding: 0,
                  }}
                />
              );
            })}
          </div>

          {/* One-Tap Official Lamhat Clip Publisher */}
          <div style={{ borderTop: `1px solid ${ENCORE.borderSubtle}`, paddingTop: 16 }}>
            <div style={{ color: '#FFFFFF', fontSize: 15, fontWeight: 700, marginBottom: 10 }}>
              One-Tap Official Lamhat Clip Publisher
            </div>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginBottom: 12 }}>
              <label style={{ flex: 1, minWidth: 120, color: ENCORE.textSecondary, fontSize: 12.5 }}>
                Start ({formatSec(clipStartSec)})
                <input
                  type="number"
                  min={0}
                  max={Math.max(30, (selectedTrack?.duration_sec || 300) - 15)}
                  value={clipStartSec}
                  onChange={(e) => setClipStartSec(Math.max(0, Number(e.target.value) || 0))}
                  style={{
                    display: 'block',
                    width: '100%',
                    height: 38,
                    marginTop: 4,
                    padding: '0 10px',
                    borderRadius: 8,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: '#121212',
                    color: '#FFFFFF',
                    boxSizing: 'border-box',
                  }}
                />
              </label>

              <label style={{ flex: 1, minWidth: 120, color: ENCORE.textSecondary, fontSize: 12.5 }}>
                Length (15–45s)
                <input
                  type="number"
                  min={15}
                  max={45}
                  value={clipDurationSec}
                  onChange={(e) =>
                    setClipDurationSec(Math.max(15, Math.min(45, Number(e.target.value) || 30)))
                  }
                  style={{
                    display: 'block',
                    width: '100%',
                    height: 38,
                    marginTop: 4,
                    padding: '0 10px',
                    borderRadius: 8,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    backgroundColor: '#121212',
                    color: '#FFFFFF',
                    boxSizing: 'border-box',
                  }}
                />
              </label>
            </div>

            <input
              type="text"
              value={captionPreview}
              onChange={(e) => setCaptionPreview(e.target.value)}
              placeholder="Optional Ayah or reflection subtitle for Lamhat card"
              maxLength={180}
              style={{
                width: '100%',
                height: 38,
                padding: '0 12px',
                borderRadius: 8,
                border: `1px solid ${ENCORE.borderSubtle}`,
                backgroundColor: '#121212',
                color: '#FFFFFF',
                fontSize: 13.5,
                marginBottom: 12,
                boxSizing: 'border-box',
              }}
            />

            <button
              type="button"
              disabled={!selectedTrack || publishing}
              onClick={handlePublishClip}
              style={{
                width: '100%',
                height: 42,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: ENCORE.accentGreen,
                color: '#000000',
                fontSize: 14,
                fontWeight: 800,
                cursor: 'pointer',
              }}
            >
              {publishing
                ? 'Publishing Official Clip…'
                : `Publish Official ${clipDurationSec}s Lamhat Clip (${formatSec(clipStartSec)}–${formatSec(clipStartSec + clipDurationSec)})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
