/**
 * Taffarus Phase 6 — Module 2: Live A/B Experimentation & Automated Regression Kill-Switch
 *
 * Implements:
 *  - Cross-platform deterministic SHA-256 bucketing: `SHA256(user_id + ":" + experiment_key) % 100`
 *  - Hourly Cron Auto-Killswitch (`runHourlyExperimentKillswitch`):
 *      Pauses experiment & reverts to `control` if `<30s` early skip rate rises > +0.5%
 *      OR median session duration drops > 3% (minimum N >= 500 per variant), logging to `system_alerts`
 *  - Admin experiment management (`/api/v1/admin/experiments`, `/api/v1/admin/experiments/:key/pause`)
 *  - Client assignment lookup (`/api/v1/experiments/assignments`)
 */

import { requireAuth, supabaseServiceFetch, v1Json } from './authMiddleware.js';

const EXP_KEY_RE = /^[a-z0-9][a-z0-9_-]{2,63}$/;

/**
 * Deterministic SHA-256 bucketing across Web, Android, and iOS.
 * Returns `{ enrolled, bucket, variant }`.
 */
export async function assignExperimentBucket(
  userId,
  experimentKey,
  variants = [
    { name: 'control', weight: 50 },
    { name: 'treatment', weight: 50 },
  ],
  trafficPct = 100
) {
  const input = `${String(userId || 'anon')}:${String(experimentKey || '')}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  const view = new DataView(digest);

  const trafficBucket = view.getUint32(0, false) % 100;
  const pct = Math.max(0, Math.min(100, Math.floor(Number(trafficPct) || 0)));
  if (trafficBucket >= pct) {
    return { enrolled: false, bucket: trafficBucket, variant: 'control' };
  }

  const safeVariants =
    Array.isArray(variants) && variants.length > 0
      ? variants
      : [
          { name: 'control', weight: 50 },
          { name: 'treatment', weight: 50 },
        ];
  const totalWeight = safeVariants.reduce((sum, v) => sum + Math.max(0, Number(v.weight) || 0), 0);
  if (totalWeight <= 0) {
    return { enrolled: true, bucket: trafficBucket, variant: safeVariants[0].name || 'control' };
  }

  const variantRoll = view.getUint32(4, false) % totalWeight;
  let cursor = 0;
  for (const v of safeVariants) {
    cursor += Math.max(0, Number(v.weight) || 0);
    if (variantRoll < cursor) {
      return { enrolled: true, bucket: trafficBucket, variant: String(v.name || 'control') };
    }
  }
  return { enrolled: true, bucket: trafficBucket, variant: String(safeVariants[0].name || 'control') };
}

/**
 * Evaluates A/B guardrail thresholds for auto-killswitch:
 *  - Requires N >= 500 in both control and treatment
 *  - Trips if early_skip_rate rises > +0.5% (+0.005)
 *  - Trips if median_session_sec drops > 3.0% (-0.03)
 */
export function evaluateExperimentGuardrails(control, treatment, { minSampleSize = 500 } = {}) {
  const nCtrl = Number(control?.sample_size ?? 0);
  const nTreat = Number(treatment?.sample_size ?? 0);
  if (nCtrl < minSampleSize || nTreat < minSampleSize) {
    return { shouldKill: false, reason: 'Insufficient sample size (<500)' };
  }

  const skipDelta = Number(treatment.early_skip_rate ?? 0) - Number(control.early_skip_rate ?? 0);
  if (skipDelta > 0.005) {
    return {
      shouldKill: true,
      metric: 'early_skip_rate',
      delta: +(skipDelta * 100).toFixed(3),
      reason: `Early skip rate (<30s) regressed by +${(skipDelta * 100).toFixed(2)}% (limit +0.50%, N=${nTreat})`,
    };
  }

  const ctrlMedian = Number(control.median_session_sec ?? 0);
  const treatMedian = Number(treatment.median_session_sec ?? 0);
  if (ctrlMedian > 0) {
    const dropFrac = (ctrlMedian - treatMedian) / ctrlMedian;
    if (dropFrac > 0.03) {
      return {
        shouldKill: true,
        metric: 'median_session_sec',
        delta: +(-dropFrac * 100).toFixed(3),
        reason: `Median session duration dropped by ${(dropFrac * 100).toFixed(2)}% (limit 3.00%, N=${nTreat})`,
      };
    }
  }

  return { shouldKill: false, reason: 'Within safe guardrails' };
}

/**
 * Hourly Cloudflare Cron: checks all running experiments against `experiment_metrics_daily`
 * and auto-pauses any regressed experiment with a `critical` entry in `system_alerts`.
 */
export async function runHourlyExperimentKillswitch(env) {
  let running = [];
  try {
    const res = await supabaseServiceFetch(env, 'experiments?status=eq.running&select=*');
    if (res.ok) running = await res.json();
  } catch {
    return { ok: false, error: 'Failed to load running experiments' };
  }

  const today = new Date().toISOString().slice(0, 10);
  const killed = [];

  for (const exp of running || []) {
    try {
      const mRes = await supabaseServiceFetch(
        env,
        `experiment_metrics_daily?experiment_key=eq.${encodeURIComponent(exp.key)}&metric_date=eq.${encodeURIComponent(today)}&select=*`
      );
      const rows = mRes.ok ? await mRes.json() : [];
      const control = rows.find((r) => r.variant === 'control');
      const treatments = rows.filter((r) => r.variant !== 'control');

      for (const tr of treatments) {
        const verdict = evaluateExperimentGuardrails(control, tr);
        if (verdict.shouldKill) {
          await supabaseServiceFetch(
            env,
            `experiments?key=eq.${encodeURIComponent(exp.key)}`,
            {
              method: 'PATCH',
              headers: { Prefer: 'return=minimal' },
              body: JSON.stringify({
                status: 'auto_killed',
                traffic_pct: 0,
                killswitch_reason: verdict.reason,
                updated_at: new Date().toISOString(),
              }),
            }
          );

          await supabaseServiceFetch(env, 'system_alerts', {
            method: 'POST',
            headers: { Prefer: 'return=minimal' },
            body: JSON.stringify({
              severity: 'critical',
              category: 'ab_killswitch',
              title: `Auto-killed experiment "${exp.key}" (${tr.variant})`,
              details: {
                experiment_key: exp.key,
                variant: tr.variant,
                reason: verdict.reason,
                control,
                treatment: tr,
              },
            }),
          }).catch(() => {});

          killed.push({ key: exp.key, variant: tr.variant, reason: verdict.reason });
          break;
        }
      }
    } catch {
      // Continue checking remaining experiments
    }
  }

  return { ok: true, checked: (running || []).length, killed };
}

/**
 * GET /api/v1/experiments/assignments?userId=...
 * Returns deterministic variant map for all running experiments.
 */
export async function handleExperimentAssignments(request, env, url) {
  if (request.method !== 'GET') {
    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }
  const userId = String(
    url.searchParams.get('userId') || request.headers.get('X-Lawaih-User') || 'anon'
  )
    .trim()
    .slice(0, 100);

  let running = [];
  try {
    const res = await supabaseServiceFetch(env, 'experiments?status=eq.running&select=key,traffic_pct,variants');
    if (res.ok) running = await res.json();
  } catch {
    return v1Json(request, { ok: true, data: { assignments: {} }, next_cursor: null, error: null });
  }

  const assignments = {};
  for (const exp of running || []) {
    const res = await assignExperimentBucket(userId, exp.key, exp.variants, exp.traffic_pct);
    assignments[exp.key] = res.variant;
  }

  return v1Json(request, {
    ok: true,
    data: { user_id: userId, assignments },
    next_cursor: null,
    error: null,
  });
}

/**
 * Admin A/B experiment routes (`/api/v1/admin/experiments/*`).
 */
export async function handleAdminExperimentsRoute(request, env, pathname) {
  const auth = await requireAuth(request, env, ['admin']);
  if (!auth.ok) return auth.response;

  if (pathname === '/api/v1/admin/experiments' && request.method === 'GET') {
    const res = await supabaseServiceFetch(env, 'experiments?select=*&order=updated_at.desc&limit=50');
    const rows = res.ok ? await res.json() : [];
    return v1Json(request, { ok: true, data: rows, next_cursor: null, error: null });
  }

  if (pathname === '/api/v1/admin/experiments' && request.method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return v1Json(request, { ok: false, error: 'Invalid JSON body' }, 400);
    }
    const key = String(body?.key || '').trim().toLowerCase();
    const name = String(body?.name || '').trim().slice(0, 120);
    const trafficPct = Math.max(0, Math.min(100, Math.floor(Number(body?.traffic_pct ?? 10))));
    const status = ['draft', 'running', 'paused', 'completed'].includes(body?.status)
      ? body.status
      : 'draft';

    if (!EXP_KEY_RE.test(key) || !name) {
      return v1Json(request, { ok: false, error: 'Valid experiment key and name are required' }, 400);
    }

    const res = await supabaseServiceFetch(env, 'experiments?on_conflict=key', {
      method: 'POST',
      headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
      body: JSON.stringify({
        key,
        name,
        description: body?.description ? String(body.description).slice(0, 400) : null,
        status,
        traffic_pct: trafficPct,
        variants: Array.isArray(body?.variants) ? body.variants : undefined,
        updated_at: new Date().toISOString(),
      }),
    });
    if (!res.ok) {
      return v1Json(request, { ok: false, error: 'Unable to save experiment' }, 500);
    }
    const rows = await res.json();
    return v1Json(request, { ok: true, data: rows[0] || null, next_cursor: null, error: null }, 201);
  }

  const pauseMatch = pathname.match(/^\/api\/v1\/admin\/experiments\/([^/]+)\/pause$/);
  if (pauseMatch && request.method === 'POST') {
    const key = decodeURIComponent(pauseMatch[1] || '').trim().toLowerCase();
    if (!EXP_KEY_RE.test(key)) {
      return v1Json(request, { ok: false, error: 'Invalid experiment key' }, 400);
    }
    const res = await supabaseServiceFetch(env, `experiments?key=eq.${encodeURIComponent(key)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=representation' },
      body: JSON.stringify({
        status: 'paused',
        traffic_pct: 0,
        killswitch_reason: `Paused manually by admin ${auth.user.id}`,
        updated_at: new Date().toISOString(),
      }),
    });
    const rows = res.ok ? await res.json() : [];
    if (!Array.isArray(rows) || rows.length === 0) {
      return v1Json(request, { ok: false, error: 'Experiment not found' }, 404);
    }
    return v1Json(request, { ok: true, data: rows[0], next_cursor: null, error: null });
  }

  return v1Json(request, { ok: false, error: 'Unknown experiment endpoint' }, 404);
}
