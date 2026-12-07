import React, { useEffect, useMemo, useState } from 'react';
import { Platform } from 'react-native';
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
import { LAWAIH_TOKENS } from '../theme/tokens';

interface CreatorStudioProps {
  onNavigate: (path: string) => void;
}

const REACH_LEVELS = [
  { tier: 1, title: 'Catalog' },
  { tier: 2, title: 'Radio' },
  { tier: 3, title: 'Discovery' },
  { tier: 4, title: 'Featured' },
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
      showToast('Sign in to publish clips');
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
      showToast('Clip published');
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
    <div style={{ minHeight: '100%', padding: '24px 24px 120px', maxWidth: 1040, margin: '0 auto' }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 14,
          marginBottom: 20,
        }}
      >
        <h1 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 28, fontWeight: 800, margin: 0, letterSpacing: '-0.02em' }}>
          Creator Studio
        </h1>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <select
            aria-label="Select Profile"
            value={selectedScholarId}
            onChange={(e) => setSelectedScholarId(e.target.value)}
            style={{
              height: 36,
              padding: '0 12px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: LAWAIH_TOKENS.bgCharcoal,
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 13,
              fontWeight: 600,
              maxWidth: 240,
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
              height: 36,
              padding: '0 16px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: creatorAccessToken ? 'rgba(52, 136, 136,0.14)' : '#FFFFFF',
              color: creatorAccessToken ? ENCORE.accentGreen : LAWAIH_TOKENS.bgVoid,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {creatorAccessToken ? 'Creator Portal' : 'Sign in'}
          </button>
        </div>
      </div>

      {/* Tabs */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 22 }}>
        {(
          [
            { key: 'analytics', label: 'Overview' },
            { key: 'payouts', label: 'Payouts' },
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
                backgroundColor: active ? '#FFFFFF' : LAWAIH_TOKENS.bgCharcoal,
                color: active ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                fontSize: 13,
                fontWeight: 700,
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
            backgroundColor: LAWAIH_TOKENS.bgEditorial,
            borderRadius: 12,
            padding: 20,
            marginBottom: 24,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <h2 style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 18, fontWeight: 700, margin: 0 }}>
              Earnings &amp; Patronage
            </h2>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.06em',
                color: ENCORE.textSecondary,
                backgroundColor: 'rgba(255,255,255,0.06)',
                padding: '4px 10px',
                borderRadius: 9999,
              }}
            >
              Plus Payouts Coming Soon
            </span>
          </div>

          {!creatorAccessToken ? (
            <div style={{ padding: 16, borderRadius: 8, backgroundColor: LAWAIH_TOKENS.bgBase, color: ENCORE.textSecondary, fontSize: 13.5 }}>
              Sign in via the Creator Portal to view your monthly statement.
            </div>
          ) : payoutLoading ? (
            <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>Loading…</div>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))', gap: 12 }}>
                <div style={{ backgroundColor: LAWAIH_TOKENS.bgBase, borderRadius: 8, padding: 14 }}>
                  <div style={{ color: ENCORE.textSecondary, fontSize: 12 }}>Total Payout</div>
                  <div style={{ color: ENCORE.accentGreen, fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                    ${((payoutData?.lifetime_payout_cents || 0) / 100).toFixed(2)}
                  </div>
                </div>
                <div style={{ backgroundColor: LAWAIH_TOKENS.bgBase, borderRadius: 8, padding: 14 }}>
                  <div style={{ color: ENCORE.textSecondary, fontSize: 12 }}>Patronage</div>
                  <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                    ${((payoutData?.lifetime_patronage_cents || 0) / 100).toFixed(2)}
                  </div>
                </div>
                <div style={{ backgroundColor: LAWAIH_TOKENS.bgBase, borderRadius: 8, padding: 14 }}>
                  <div style={{ color: ENCORE.textSecondary, fontSize: 12 }}>Periods</div>
                  <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 22, fontWeight: 800, marginTop: 4 }}>
                    {payoutData?.ledger?.length || 0}
                  </div>
                </div>
              </div>

              {!payoutData?.ledger?.length ? (
                <div style={{ padding: 14, borderRadius: 8, backgroundColor: LAWAIH_TOKENS.bgBase, color: ENCORE.textSecondary, fontSize: 13 }}>
                  No monthly payouts settled yet.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {payoutData.ledger.map((row) => (
                    <div
                      key={row.period_month}
                      style={{
                        padding: '12px 14px',
                        borderRadius: 8,
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                        flexWrap: 'wrap',
                      }}
                    >
                      <div>
                        <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 14, fontWeight: 700 }}>{row.period_month}</div>
                        <div style={{ color: ENCORE.textSecondary, fontSize: 12, marginTop: 2 }}>
                          {Math.round(row.verified_organic_sec / 60)} min listened
                        </div>
                      </div>
                      <div style={{ textAlign: 'right' }}>
                        <div style={{ color: ENCORE.accentGreen, fontSize: 15, fontWeight: 800 }}>
                          ${(row.total_payout_cents / 100).toFixed(2)}
                        </div>
                        <div style={{ color: ENCORE.textSecondary, fontSize: 11.5 }}>
                          {row.payout_status}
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

      {studioTab === 'analytics' ? (
        <>
          {/* Reach + 4 Metric Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(180px, 1fr))', gap: 12, marginBottom: 18 }}>
            <div style={{ backgroundColor: LAWAIH_TOKENS.bgEditorial, borderRadius: 10, padding: 16 }}>
              <div style={{ color: ENCORE.textSecondary, fontSize: 12, fontWeight: 600 }}>Plays</div>
              <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 28, fontWeight: 800, marginTop: 6 }}>
                {loading ? '—' : (diagnostics?.summary?.total_plays || 0).toLocaleString()}
              </div>
              <div style={{ color: ENCORE.accentGreen, fontSize: 12, fontWeight: 600, marginTop: 4 }}>
                {REACH_LEVELS.find((l) => l.tier === currentTier)?.title || 'Catalog'} Reach
              </div>
            </div>

            {[
              { label: 'Save Rate', value: pct(diagnostics?.summary?.avg_save_rate), color: LAWAIH_TOKENS.accentPrimary },
              { label: 'Completion', value: pct(diagnostics?.summary?.avg_completion_rate), color: LAWAIH_TOKENS.textPrimary },
              { label: 'Early Skips', value: pct(diagnostics?.summary?.avg_early_skip_rate), color: LAWAIH_TOKENS.textPrimary },
              { label: 'Clip Joins', value: pct(diagnostics?.summary?.avg_lamhat_conversion_rate), color: LAWAIH_TOKENS.textPrimary },
            ].map((card) => (
              <div key={card.label} style={{ backgroundColor: LAWAIH_TOKENS.bgEditorial, borderRadius: 10, padding: 16 }}>
                <div style={{ color: ENCORE.textSecondary, fontSize: 12, fontWeight: 600 }}>{card.label}</div>
                <div style={{ color: card.color, fontSize: 28, fontWeight: 800, marginTop: 6 }}>
                  {loading ? '—' : card.value}
                </div>
              </div>
            ))}
          </div>

          {/* Tracks & Clip Publisher */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            <div style={{ backgroundColor: LAWAIH_TOKENS.bgEditorial, borderRadius: 12, padding: 18 }}>
              <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 15, fontWeight: 700, marginBottom: 12 }}>
                Releases ({diagnostics?.tracks?.length || 0})
              </div>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 400, overflowY: 'auto' }}>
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
                        padding: '8px 10px',
                        borderRadius: 8,
                        border: 'none',
                        backgroundColor: active ? LAWAIH_TOKENS.bgCharcoal : 'transparent',
                        color: LAWAIH_TOKENS.textPrimary,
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
                          {tr.total_plays} plays · {pct(tr.completion_rate)} completed
                        </div>
                      </div>
                    </button>
                  );
                })}
                {!loading && (diagnostics?.tracks || []).length === 0 ? (
                  <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>No releases found.</div>
                ) : null}
              </div>
            </div>

            <div
              style={{
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                borderRadius: 12,
                padding: 18,
                display: 'flex',
                flexDirection: 'column',
                gap: 16,
              }}
            >
              <div>
                <div style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 15, fontWeight: 700, marginBottom: 2 }}>
                  Most Replayed &amp; Clip Publisher
                </div>
                <div style={{ color: ENCORE.textSecondary, fontSize: 12.5 }}>
                  {selectedTrack
                    ? `${selectedTrack.title} · Peak ${formatSec(selectedTrack.top_hook_sec)}`
                    : 'Select a track'}
                </div>
              </div>

              <div
                style={{
                  height: 108,
                  backgroundColor: LAWAIH_TOKENS.bgBase,
                  borderRadius: 8,
                  padding: '12px 10px 8px',
                  display: 'flex',
                  alignItems: 'flex-end',
                  gap: 4,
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
                      title={`${formatSec(bucket.bucket_sec)}`}
                      onClick={() => setClipStartSec(bucket.bucket_sec)}
                      style={{
                        flex: 1,
                        height: `${heightPct}%`,
                        borderRadius: '3px 3px 0 0',
                        border: 'none',
                        backgroundColor: isPeak ? ENCORE.accentGreen : 'rgba(255,255,255,0.22)',
                        cursor: 'pointer',
                        padding: 0,
                      }}
                    />
                  );
                })}
              </div>

              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'flex', gap: 10 }}>
                  <label style={{ flex: 1, color: ENCORE.textSecondary, fontSize: 12 }}>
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
                        height: 36,
                        marginTop: 4,
                        padding: '0 10px',
                        borderRadius: 6,
                        border: 'none',
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        color: LAWAIH_TOKENS.textPrimary,
                        boxSizing: 'border-box',
                      }}
                    />
                  </label>

                  <label style={{ flex: 1, color: ENCORE.textSecondary, fontSize: 12 }}>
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
                        height: 36,
                        marginTop: 4,
                        padding: '0 10px',
                        borderRadius: 6,
                        border: 'none',
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        color: LAWAIH_TOKENS.textPrimary,
                        boxSizing: 'border-box',
                      }}
                    />
                  </label>
                </div>

                <input
                  type="text"
                  value={captionPreview}
                  onChange={(e) => setCaptionPreview(e.target.value)}
                  placeholder="Optional caption"
                  maxLength={180}
                  style={{
                    width: '100%',
                    height: 36,
                    padding: '0 12px',
                    borderRadius: 6,
                    border: 'none',
                    backgroundColor: LAWAIH_TOKENS.bgBase,
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 13,
                    boxSizing: 'border-box',
                  }}
                />

                <button
                  type="button"
                  disabled={!selectedTrack || publishing}
                  onClick={handlePublishClip}
                  style={{
                    width: '100%',
                    height: 40,
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: ENCORE.accentGreen,
                    color: LAWAIH_TOKENS.bgVoid,
                    fontSize: 13.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {publishing
                    ? 'Publishing…'
                    : `Publish ${clipDurationSec}s Clip (${formatSec(clipStartSec)}–${formatSec(clipStartSec + clipDurationSec)})`}
                </button>
              </div>
            </div>
          </div>
        </>
      ) : null}
    </div>
  );
};
