/**
 * Taffarus Phase 6 — Module 1: Self-Tuning MLOps Off-Policy SNIPS + 95% CRM LCB Tuner
 *
 * Implements:
 *  - Clipped Self-Normalized Inverse Propensity Scoring (`max_clip = 10.0`)
 *  - 95% Counterfactual Risk Minimization Lower Confidence Bound (`hat_V - 1.96 * stderr`)
 *  - Nightly Cloudflare Cron (`runNightlyMlTuner`) promoting a candidate config ONLY when
 *    its 95% CRM LCB strictly beats the active baseline by a safety margin
 *  - Admin MLOps API (`/api/v1/admin/mlops/overview`, `/rollback`, `/tune-now`)
 */

import { requireAuth, supabaseServiceFetch, v1Json } from './authMiddleware.js';

export const DEFAULT_MODEL_WEIGHTS = {
  completion_weight: 1.0,
  save_weight: 5.0,
  playlist_add_weight: 4.0,
  share_weight: 4.0,
  rewind_weight: 6.0,
  early_skip_penalty: 3.2,
  log_q_gamma: 0.42,
  nostalgia_boost: 1.35,
  session_blend: 0.65,
  rocchio_beta: 0.35,
};

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * Computes candidate policy selection probability relative to baseline using
 * softmax-like feature affinity over logged impression features.
 */
function scorePolicyLogit(sample, weights) {
  const completion = Number(sample.expected_completion ?? 0.5);
  const saveProb = Number(sample.expected_save ?? 0.05);
  const rewindProb = Number(sample.expected_rewind ?? 0.04);
  const skipProb = Number(sample.expected_early_skip ?? 0.15);
  const nostalgia = Number(sample.nostalgia_signal ?? 0);
  const popPenalty = Math.log(Math.E + Math.max(0, Number(sample.global_plays ?? 10)));

  const num =
    completion * (weights.completion_weight ?? 1.0) +
    saveProb * (weights.save_weight ?? 5.0) +
    rewindProb * (weights.rewind_weight ?? 6.0) +
    nostalgia * (weights.nostalgia_boost ?? 1.35) -
    skipProb * (weights.early_skip_penalty ?? 3.2);

  return num / Math.pow(Math.max(1.0, popPenalty), weights.log_q_gamma ?? 0.42);
}

/**
 * Evaluates a candidate weight vector on logged `(propensity, reward, features)` samples
 * using Clipped SNIPS (`max_clip = 10.0`) and 95% CRM Lower Confidence Bound.
 */
export function evaluateSnipsWithCrmLcb(
  samples,
  candidateWeights,
  baselineWeights = DEFAULT_MODEL_WEIGHTS,
  { maxClip = 10.0, zScore = 1.96 } = {}
) {
  if (!Array.isArray(samples) || samples.length === 0) {
    return {
      sampleSize: 0,
      effectiveSampleSize: 0,
      snipsScore: 0,
      stderr: 0,
      crmLcb95: 0,
    };
  }

  let sumW = 0;
  let sumWR = 0;
  let sumW2 = 0;
  const weightsArr = new Array(samples.length);
  const rewardsArr = new Array(samples.length);

  for (let i = 0; i < samples.length; i += 1) {
    const s = samples[i];
    const logPropensity = clamp(Number(s.logging_propensity ?? 0.5), 0.02, 1.0);
    const reward = Number(s.reward ?? 0);

    // Relative policy propensity ratio derived from logistic preference shift
    const candLogit = scorePolicyLogit(s, candidateWeights);
    const baseLogit = scorePolicyLogit(s, baselineWeights);
    const ratioMultiplier = Math.exp(clamp(candLogit - baseLogit, -2.5, 2.5));
    const candPropensity = clamp(logPropensity * ratioMultiplier, 0.01, 1.0);

    const w = Math.min(maxClip, candPropensity / logPropensity);
    weightsArr[i] = w;
    rewardsArr[i] = reward;
    sumW += w;
    sumWR += w * reward;
    sumW2 += w * w;
  }

  if (sumW <= 0) {
    return {
      sampleSize: samples.length,
      effectiveSampleSize: 0,
      snipsScore: 0,
      stderr: 0,
      crmLcb95: 0,
    };
  }

  const snipsScore = sumWR / sumW;

  // Ratio-estimator variance for SNIPS: sum(w_i^2 * (r_i - hat_V)^2) / (sum w_i)^2
  let weightedSqDev = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const diff = rewardsArr[i] - snipsScore;
    weightedSqDev += weightsArr[i] * weightsArr[i] * diff * diff;
  }
  const variance = weightedSqDev / (sumW * sumW);
  const stderr = Math.sqrt(Math.max(0, variance));
  const crmLcb95 = snipsScore - zScore * stderr;
  const effectiveSampleSize = sumW2 > 0 ? (sumW * sumW) / sumW2 : 0;

  return {
    sampleSize: samples.length,
    effectiveSampleSize: Math.round(effectiveSampleSize * 100) / 100,
    snipsScore: Math.round(snipsScore * 10000) / 10000,
    stderr: Math.round(stderr * 10000) / 10000,
    crmLcb95: Math.round(crmLcb95 * 10000) / 10000,
  };
}

/**
 * Generates conservative bounded weight perturbations around the active baseline.
 */
export function proposeCandidateWeights(base = DEFAULT_MODEL_WEIGHTS) {
  const b = { ...DEFAULT_MODEL_WEIGHTS, ...(base || {}) };
  return [
    {
      label: 'rewind_boost',
      weights: { ...b, rewind_weight: clamp(+(b.rewind_weight + 0.5).toFixed(2), 3.0, 9.0) },
    },
    {
      label: 'skip_guard_tighter',
      weights: {
        ...b,
        early_skip_penalty: clamp(+(b.early_skip_penalty + 0.35).toFixed(2), 1.5, 6.0),
      },
    },
    {
      label: 'debias_stronger',
      weights: { ...b, log_q_gamma: clamp(+(b.log_q_gamma + 0.05).toFixed(3), 0.15, 0.85) },
    },
    {
      label: 'debias_lighter',
      weights: { ...b, log_q_gamma: clamp(+(b.log_q_gamma - 0.05).toFixed(3), 0.15, 0.85) },
    },
    {
      label: 'nostalgia_lift',
      weights: { ...b, nostalgia_boost: clamp(+(b.nostalgia_boost + 0.15).toFixed(2), 1.0, 2.2) },
    },
    {
      label: 'session_responsive',
      weights: { ...b, session_blend: clamp(+(b.session_blend + 0.05).toFixed(2), 0.45, 0.85) },
    },
  ];
}

/**
 * Nightly Cron runner: evaluates recent impression_logs and safely promotes a new
 * versioned config into `rec_model_configs` ONLY if 95% CRM LCB beats baseline.
 */
export async function runNightlyMlTuner(env, { dryRun = false } = {}) {
  // 1. Load current active model config
  let activeConfig = { version: 'v1.0.0-baseline', weights: DEFAULT_MODEL_WEIGHTS };
  try {
    const res = await supabaseServiceFetch(
      env,
      'rec_model_configs?is_active=eq.true&select=*&order=created_at.desc&limit=1'
    );
    if (res.ok) {
      const rows = await res.json();
      if (Array.isArray(rows) && rows[0]) {
        activeConfig = rows[0];
      }
    }
  } catch {
    return { ok: false, error: 'Failed to load active rec_model_configs' };
  }

  // 2. Load recent impression_logs (last 7 days, capped at 2,000 rows for fast Edge evaluation)
  const sinceIso = new Date(Date.now() - 7 * 86_400_000).toISOString();
  let impressions = [];
  try {
    const impRes = await supabaseServiceFetch(
      env,
      `impression_logs?created_at=gte.${encodeURIComponent(sinceIso)}&select=track_id,logging_propensity,clicked,completed,skipped_early,saved&order=created_at.desc&limit=2000`
    );
    if (impRes.ok) {
      const rows = await impRes.json();
      if (Array.isArray(rows)) impressions = rows;
    }
  } catch {
    return { ok: false, error: 'Failed to query impression_logs' };
  }

  const samples = impressions.map((row) => {
    const reward =
      (row.completed ? 1.0 : 0) +
      (row.saved ? 2.5 : 0) +
      (row.clicked ? 0.25 : 0) -
      (row.skipped_early ? 1.25 : 0);
    return {
      logging_propensity: Number(row.logging_propensity || 0.5),
      reward,
      expected_completion: row.completed ? 0.85 : 0.35,
      expected_save: row.saved ? 0.2 : 0.03,
      expected_rewind: 0.05,
      expected_early_skip: row.skipped_early ? 0.6 : 0.1,
      nostalgia_signal: 0.1,
      global_plays: 100,
    };
  });

  const baseWeights = { ...DEFAULT_MODEL_WEIGHTS, ...(activeConfig.weights || {}) };
  const baselineEval = evaluateSnipsWithCrmLcb(samples, baseWeights, baseWeights);

  if (samples.length < 100) {
    return {
      ok: true,
      promoted: false,
      reason: 'Insufficient logged impressions (minimum 100 required for 95% CRM LCB gate)',
      sample_size: samples.length,
      baseline: baselineEval,
    };
  }

  const candidates = proposeCandidateWeights(baseWeights).map((c) => ({
    ...c,
    eval: evaluateSnipsWithCrmLcb(samples, c.weights, baseWeights),
  }));

  candidates.sort((a, b) => b.eval.crmLcb95 - a.eval.crmLcb95);
  const winner = candidates[0];
  const improvementMargin = 0.005;
  const passesSafetyGate = winner && winner.eval.crmLcb95 > baselineEval.snipsScore + improvementMargin;

  if (!passesSafetyGate || dryRun) {
    return {
      ok: true,
      promoted: false,
      dry_run: dryRun,
      reason: passesSafetyGate
        ? 'Dry run passed 95% CRM LCB safety gate'
        : 'No candidate beat baseline SNIPS score at 95% CRM LCB confidence',
      baseline: baselineEval,
      best_candidate: winner,
    };
  }

  const newVersion = `v1.${new Date().toISOString().slice(0, 10).replace(/-/g, '')}-${winner.label}`;
  try {
    // Deactivate previous active configs
    await supabaseServiceFetch(env, 'rec_model_configs?is_active=eq.true', {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ is_active: false }),
    });

    // Insert promoted config
    await supabaseServiceFetch(env, 'rec_model_configs', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        version: newVersion,
        weights: winner.weights,
        snips_score: winner.eval.snipsScore,
        crm_lcb_95: winner.eval.crmLcb95,
        sample_size: winner.eval.sampleSize,
        is_active: true,
        notes: `Auto-promoted (${winner.label}) via clipped SNIPS 95% CRM LCB gate`,
        created_by: 'ml_tuner_cron',
      }),
    });

    await supabaseServiceFetch(env, 'system_alerts', {
      method: 'POST',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({
        severity: 'info',
        category: 'mlops_tuner',
        title: `Promoted ranking config ${newVersion}`,
        details: {
          previous_version: activeConfig.version,
          snips_score: winner.eval.snipsScore,
          crm_lcb_95: winner.eval.crmLcb95,
          sample_size: winner.eval.sampleSize,
        },
      }),
    }).catch(() => {});
  } catch {
    return { ok: false, error: 'Failed to persist promoted model config' };
  }

  return {
    ok: true,
    promoted: true,
    new_version: newVersion,
    baseline: baselineEval,
    winner,
  };
}

/**
 * Admin MLOps HTTP route dispatcher (`/api/v1/admin/mlops/*`).
 */
export async function handleAdminMlopsRoute(request, env, pathname) {
  const auth = await requireAuth(request, env, ['admin']);
  if (!auth.ok) return auth.response;

  // GET /api/v1/admin/mlops/overview
  if (pathname === '/api/v1/admin/mlops/overview' && request.method === 'GET') {
    try {
      const [cfgRes, expRes, alertRes] = await Promise.all([
        supabaseServiceFetch(env, 'rec_model_configs?select=*&order=created_at.desc&limit=20'),
        supabaseServiceFetch(env, 'experiments?select=*&order=updated_at.desc&limit=30'),
        supabaseServiceFetch(env, 'system_alerts?select=*&order=created_at.desc&limit=30'),
      ]);
      const configs = cfgRes.ok ? await cfgRes.json() : [];
      const experiments = expRes.ok ? await expRes.json() : [];
      const alerts = alertRes.ok ? await alertRes.json() : [];
      return v1Json(request, {
        ok: true,
        data: {
          active_config: configs.find((c) => c.is_active) || configs[0] || null,
          configs,
          experiments,
          alerts,
        },
        next_cursor: null,
        error: null,
      });
    } catch {
      return v1Json(request, { ok: false, error: 'Unable to load MLOps overview' }, 502);
    }
  }

  // POST /api/v1/admin/mlops/rollback
  if (pathname === '/api/v1/admin/mlops/rollback' && request.method === 'POST') {
    let body;
    try {
      body = await request.json();
    } catch {
      return v1Json(request, { ok: false, error: 'Invalid JSON body' }, 400);
    }
    const targetVersion = String(body?.version || '').trim();
    if (!targetVersion || targetVersion.length > 80) {
      return v1Json(request, { ok: false, error: 'Valid target version string is required' }, 400);
    }

    try {
      const checkRes = await supabaseServiceFetch(
        env,
        `rec_model_configs?version=eq.${encodeURIComponent(targetVersion)}&select=id,version&limit=1`
      );
      const found = checkRes.ok ? await checkRes.json() : [];
      if (!Array.isArray(found) || found.length === 0) {
        return v1Json(request, { ok: false, error: 'Model config version not found' }, 404);
      }

      await supabaseServiceFetch(env, 'rec_model_configs?is_active=eq.true', {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ is_active: false }),
      });

      await supabaseServiceFetch(
        env,
        `rec_model_configs?version=eq.${encodeURIComponent(targetVersion)}`,
        {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ is_active: true }),
        }
      );

      await supabaseServiceFetch(env, 'system_alerts', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          severity: 'warning',
          category: 'mlops_rollback',
          title: `Manual rollback to ${targetVersion}`,
          details: { admin_user_id: auth.user.id, version: targetVersion },
        }),
      }).catch(() => {});

      return v1Json(request, {
        ok: true,
        data: { active_version: targetVersion, rolled_back: true },
        next_cursor: null,
        error: null,
      });
    } catch {
      return v1Json(request, { ok: false, error: 'Rollback failed' }, 502);
    }
  }

  // POST /api/v1/admin/mlops/tune-now
  if (pathname === '/api/v1/admin/mlops/tune-now' && request.method === 'POST') {
    let body = {};
    try {
      body = await request.json();
    } catch {
      // default empty body
    }
    const result = await runNightlyMlTuner(env, { dryRun: Boolean(body?.dry_run) });
    return v1Json(request, { ok: result.ok, data: result, next_cursor: null, error: result.error || null }, result.ok ? 200 : 500);
  }

  return v1Json(request, { ok: false, error: 'Unknown MLOps endpoint' }, 404);
}
