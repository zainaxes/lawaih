/**
 * Taffarus Phase 6 — Admin MLOps, Live A/B Kill-Switch & Monthly Payout Console
 * Route: /admin/mlops
 *
 * Requires an authenticated Admin Supabase session (`role = 'admin'`).
 * Provides:
 *  - Active `rec_model_configs` weight vector, Clipped SNIPS score & 95% CRM LCB
 *  - 1-Click Rollback & Manual Dry-Run / Live Tune trigger
 *  - Live A/B Experiments list with traffic split & 1-click Pause kill-switch
 *  - `system_alerts` incident feed & Monthly User-Centric Payout ledger runner
 */

import React, { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../constants/encoreTheme';
import { creatorSupabase } from '../services/creatorService';
import { useLawaih } from '../context/LawaihContext';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface AdminMLOpsDashboardProps {
  onNavigate: (path: string) => void;
}

interface ModelConfigRow {
  version: string;
  snips_score: number | null;
  crm_lcb_95: number | null;
  sample_size: number;
  is_active: boolean;
  notes?: string;
  created_at: string;
  weights?: Record<string, number>;
}

interface ExperimentRow {
  key: string;
  name: string;
  status: string;
  traffic_pct: number;
  killswitch_reason?: string | null;
  updated_at: string;
}

interface AlertRow {
  id: string;
  severity: string;
  category: string;
  title: string;
  created_at: string;
}

export const AdminMLOpsDashboard: React.FC<AdminMLOpsDashboardProps> = ({ onNavigate }) => {
  const { showToast } = useLawaih();
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [configs, setConfigs] = useState<ModelConfigRow[]>([]);
  const [experiments, setExperiments] = useState<ExperimentRow[]>([]);
  const [alerts, setAlerts] = useState<AlertRow[]>([]);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  const loadOverview = useCallback(async (accessToken: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch('/api/v1/admin/mlops/overview', {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      const json = await res.json();
      if (!res.ok || !json?.ok) {
        setError(json?.error || `Admin authorization required (HTTP ${res.status})`);
        return;
      }
      setConfigs(json.data?.configs || []);
      setExperiments(json.data?.experiments || []);
      setAlerts(json.data?.alerts || []);
    } catch {
      setError('Unable to reach /api/v1/admin/mlops/overview');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    creatorSupabase.auth
      .getSession()
      .then(({ data }) => {
        const tok = data.session?.access_token || null;
        setToken(tok);
        if (tok) {
          void loadOverview(tok);
        } else {
          setLoading(false);
          setError('Sign in with an Admin account to view MLOps & A/B controls.');
        }
      })
      .catch(() => {
        setLoading(false);
        setError('Unable to check admin session.');
      });
  }, [loadOverview]);

  const handleRollback = async (version: string) => {
    if (!token) return;
    setBusyAction(`rollback:${version}`);
    try {
      const res = await fetch('/api/v1/admin/mlops/rollback', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ version }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        showToast(`Rolled back active ranking weights to ${version}`);
        await loadOverview(token);
      } else {
        showToast(json?.error || 'Rollback failed');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleTuneNow = async (dryRun: boolean) => {
    if (!token) return;
    setBusyAction(dryRun ? 'dry-run' : 'tune-live');
    try {
      const res = await fetch('/api/v1/admin/mlops/tune-now', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ dry_run: dryRun }),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        showToast(json.data?.reason || (json.data?.promoted ? 'New config promoted' : 'Tuning complete'));
        await loadOverview(token);
      } else {
        showToast(json?.error || 'Tuning pass failed');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handlePauseExperiment = async (key: string) => {
    if (!token) return;
    setBusyAction(`pause:${key}`);
    try {
      const res = await fetch(`/api/v1/admin/experiments/${encodeURIComponent(key)}/pause`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        showToast(`Paused experiment "${key}" and reverted traffic to control`);
        await loadOverview(token);
      } else {
        showToast(json?.error || 'Unable to pause experiment');
      }
    } finally {
      setBusyAction(null);
    }
  };

  const handleRunMonthlyPayouts = async () => {
    if (!token) return;
    setBusyAction('payouts');
    try {
      const res = await fetch('/api/v1/admin/payouts/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      const json = await res.json();
      if (res.ok && json?.ok) {
        showToast(`Monthly payouts computed (${json.data?.scholars_computed ?? 0} scholars updated)`);
      } else {
        showToast(json?.error || 'Payout computation failed');
      }
    } finally {
      setBusyAction(null);
    }
  };

  if (Platform.OS !== 'web') return null;

  return (
    <div style={{ padding: '24px 28px 64px', maxWidth: 1120, margin: '0 auto', color: ENCORE.textPrimary }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, marginBottom: 24 }}>
        <div>
          <div style={{ color: ENCORE.accentGreen, fontSize: 12, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.08em' }}>
            Phase 6 · Taffarus MLOps Control Plane
          </div>
          <h1 style={{ margin: '4px 0 0', fontSize: 28, fontWeight: 800 }}>
            SNIPS Auto-Tuner, A/B Kill-Switch &amp; Payouts
          </h1>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            disabled={!token || Boolean(busyAction)}
            onClick={() => handleTuneNow(true)}
            style={{
              height: 36,
              padding: '0 14px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: 'rgba(255,255,255,0.08)',
              color: ENCORE.textPrimary,
              fontSize: 13,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {busyAction === 'dry-run' ? 'Running SNIPS...' : 'Dry-Run SNIPS Tuner'}
          </button>
          <button
            type="button"
            disabled={!token || Boolean(busyAction)}
            onClick={handleRunMonthlyPayouts}
            style={{
              height: 36,
              padding: '0 16px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: ENCORE.accentGreen,
              color: '#000',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            {busyAction === 'payouts' ? 'Computing...' : 'Compute Monthly Payouts'}
          </button>
        </div>
      </div>

      {loading ? (
        <div style={{ padding: 24, backgroundColor: LAWAIH_TOKENS.bgEditorial, borderRadius: 8, color: ENCORE.textSecondary }}>
          Loading MLOps overview...
        </div>
      ) : error ? (
        <div style={{ padding: 24, backgroundColor: LAWAIH_TOKENS.bgEditorial, borderRadius: 8, display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div style={{ color: '#F87171', fontSize: 14, fontWeight: 600 }}>{error}</div>
          <div>
            <button
              type="button"
              onClick={() => onNavigate('/creators')}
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
              Sign in via Creator / Admin Portal
            </button>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {/* Model Config Versions */}
          <section style={{ backgroundColor: LAWAIH_TOKENS.bgEditorial, borderRadius: 8, padding: 18 }}>
            <h2 style={{ margin: '0 0 12px', fontSize: 17, fontWeight: 700 }}>
              Ranking Weight Versions (Clipped SNIPS + 95% CRM LCB)
            </h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {configs.map((cfg) => (
                <div
                  key={cfg.version}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 6,
                    backgroundColor: cfg.is_active ? 'rgba(52, 136, 136,0.12)' : LAWAIH_TOKENS.bgElevated,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>
                      {cfg.version}{' '}
                      {cfg.is_active ? (
                        <span style={{ color: ENCORE.accentGreen, fontSize: 12, marginLeft: 6 }}>
                          ● ACTIVE
                        </span>
                      ) : null}
                    </div>
                    <div style={{ color: ENCORE.textSecondary, fontSize: 12, marginTop: 2 }}>
                      SNIPS: {cfg.snips_score ?? 0} · 95% CRM LCB: {cfg.crm_lcb_95 ?? 0} · N={cfg.sample_size}
                      {cfg.notes ? ` · ${cfg.notes}` : ''}
                    </div>
                  </div>
                  {!cfg.is_active ? (
                    <button
                      type="button"
                      disabled={Boolean(busyAction)}
                      onClick={() => handleRollback(cfg.version)}
                      style={{
                        height: 30,
                        padding: '0 12px',
                        borderRadius: 9999,
                        border: 'none',
                        backgroundColor: 'rgba(255,255,255,0.12)',
                        color: ENCORE.textPrimary,
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      Rollback
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
          </section>

          {/* Live A/B Experiments */}
          <section style={{ backgroundColor: LAWAIH_TOKENS.bgEditorial, borderRadius: 8, padding: 18 }}>
            <h2 style={{ margin: '0 0 12px', fontSize: 17, fontWeight: 700 }}>
              Live A/B Experiments &amp; Auto-Killswitch
            </h2>
            {experiments.length === 0 ? (
              <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>
                No active experiments configured yet. Hourly kill-switch monitors skip regression (&gt;+0.5%) and session drop (&gt;3%).
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {experiments.map((exp) => (
                  <div
                    key={exp.key}
                    style={{
                      padding: '12px 14px',
                      borderRadius: 6,
                      backgroundColor: LAWAIH_TOKENS.bgElevated,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                    }}
                  >
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>
                        {exp.name} <span style={{ color: ENCORE.textSecondary, fontWeight: 500 }}>({exp.key})</span>
                      </div>
                      <div style={{ color: ENCORE.textSecondary, fontSize: 12, marginTop: 2 }}>
                        Status: <strong style={{ color: exp.status === 'auto_killed' ? '#F87171' : ENCORE.accentGreen }}>{exp.status}</strong> · Traffic: {exp.traffic_pct}%
                        {exp.killswitch_reason ? ` · ${exp.killswitch_reason}` : ''}
                      </div>
                    </div>
                    {exp.status === 'running' ? (
                      <button
                        type="button"
                        disabled={Boolean(busyAction)}
                        onClick={() => handlePauseExperiment(exp.key)}
                        style={{
                          height: 30,
                          padding: '0 12px',
                          borderRadius: 9999,
                          border: 'none',
                          backgroundColor: '#E91429',
                          color: '#FFFFFF',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Kill / Pause
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* System Alerts */}
          <section style={{ backgroundColor: LAWAIH_TOKENS.bgEditorial, borderRadius: 8, padding: 18 }}>
            <h2 style={{ margin: '0 0 12px', fontSize: 17, fontWeight: 700 }}>
              System Alerts
            </h2>
            {alerts.length === 0 ? (
              <div style={{ color: ENCORE.textSecondary, fontSize: 13 }}>
                <Ionicons name="checkmark-circle" size={14} color={ENCORE.accentGreen} /> All MLOps guardrails healthy.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                {alerts.map((al) => (
                  <div
                    key={al.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 6,
                      backgroundColor: LAWAIH_TOKENS.bgElevated,
                      fontSize: 13,
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 10,
                    }}
                  >
                    <span>
                      <strong style={{ color: al.severity === 'critical' ? '#F87171' : ENCORE.accentGreen }}>
                        [{al.severity.toUpperCase()}]
                      </strong>{' '}
                      {al.title}
                    </span>
                    <span style={{ color: ENCORE.textSecondary, fontSize: 11.5 }}>
                      {new Date(al.created_at).toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
