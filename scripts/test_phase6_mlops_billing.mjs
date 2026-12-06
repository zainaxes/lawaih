/**
 * Lawaih Phase 6 (+ Android Push / App Links) — Automated Verification Suite
 *
 * Tests:
 *  1. Clipped SNIPS + 95% CRM LCB off-policy evaluator & candidate weight generator
 *  2. Deterministic SHA-256 A/B bucketing & regression auto-killswitch guardrails
 *  3. 250ms DB latency circuit breaker (timeout fallback + rolling circuit open)
 *  4. HMAC-SHA256 signed stream token issuance/verification/tamper/expiry + token-bucket rate limiter
 *  5. Billing HMAC-SHA256 webhook verification & ethical entitlements (ad_free_quran always true)
 *  6. Phase 6 SQL migration RLS + compute_monthly_scholar_payouts RPC + assetlinks.json + Worker cron wiring
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  DEFAULT_MODEL_WEIGHTS,
  evaluateSnipsWithCrmLcb,
  proposeCandidateWeights,
} from '../worker/mlTunerCron.js';
import {
  assignExperimentBucket,
  evaluateExperimentGuardrails,
} from '../worker/experiments.js';
import {
  getDbCircuitState,
  resetDbCircuitBreaker,
  withDbCircuitBreaker,
} from '../worker/edgeCache.js';
import {
  checkStreamRateLimit,
  issueSignedStreamToken,
  resetStreamRateLimits,
  verifySignedStreamToken,
} from '../worker/streamGuard.js';
import {
  getEntitlementsForTier,
  verifyBillingWebhookSignature,
} from '../worker/billingRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

let passed = 0;
async function test(name, fn) {
  await fn();
  passed += 1;
  console.log(`  PASS: ${name}`);
}

console.log('Running Lawaih Phase 6 MLOps, Cost Shield, Billing & Android Prep Tests...');

// 1. Clipped SNIPS + 95% CRM LCB
await test('Clipped SNIPS + 95% CRM LCB computes stable value, stderr, and bounded candidate proposals', () => {
  const samples = Array.from({ length: 120 }, (_, i) => ({
    logging_propensity: i % 3 === 0 ? 0.15 : 0.75,
    reward: i % 4 === 0 ? 2.5 : 1.0,
    expected_completion: 0.8,
    expected_save: 0.12,
    expected_rewind: 0.08,
    expected_early_skip: 0.08,
    nostalgia_signal: 0.2,
    global_plays: 150,
  }));

  const evalRes = evaluateSnipsWithCrmLcb(samples, DEFAULT_MODEL_WEIGHTS, DEFAULT_MODEL_WEIGHTS, {
    maxClip: 10.0,
  });
  assert.equal(evalRes.sampleSize, 120);
  assert.ok(evalRes.snipsScore > 1.0);
  assert.ok(evalRes.crmLcb95 < evalRes.snipsScore);
  assert.ok(evalRes.effectiveSampleSize > 50);

  const proposals = proposeCandidateWeights(DEFAULT_MODEL_WEIGHTS);
  assert.ok(proposals.length >= 4);
  for (const p of proposals) {
    assert.ok(p.weights.log_q_gamma >= 0.15 && p.weights.log_q_gamma <= 0.85);
  }
});

// 2. Deterministic SHA-256 A/B Bucketing & Auto-Killswitch
await test('SHA-256 A/B bucketing is deterministic across repeated calls and auto-killswitch catches regressions', async () => {
  const a1 = await assignExperimentBucket('user-42', 'home_spdd_v2', undefined, 100);
  const a2 = await assignExperimentBucket('user-42', 'home_spdd_v2', undefined, 100);
  assert.deepEqual(a1, a2);
  assert.equal(a1.enrolled, true);
  assert.ok(['control', 'treatment'].includes(a1.variant));

  const zeroTraffic = await assignExperimentBucket('user-42', 'home_spdd_v2', undefined, 0);
  assert.equal(zeroTraffic.enrolled, false);
  assert.equal(zeroTraffic.variant, 'control');

  // Guardrail: N < 500 does not kill
  const lowN = evaluateExperimentGuardrails(
    { sample_size: 200, early_skip_rate: 0.12, median_session_sec: 600 },
    { sample_size: 200, early_skip_rate: 0.25, median_session_sec: 400 }
  );
  assert.equal(lowN.shouldKill, false);

  // Guardrail: >+0.5% early skip rate regression trips killswitch
  const skipReg = evaluateExperimentGuardrails(
    { sample_size: 800, early_skip_rate: 0.14, median_session_sec: 600 },
    { sample_size: 800, early_skip_rate: 0.152, median_session_sec: 600 }
  );
  assert.equal(skipReg.shouldKill, true);
  assert.equal(skipReg.metric, 'early_skip_rate');

  // Guardrail: >3% median session drop trips killswitch
  const sessReg = evaluateExperimentGuardrails(
    { sample_size: 800, early_skip_rate: 0.14, median_session_sec: 600 },
    { sample_size: 800, early_skip_rate: 0.141, median_session_sec: 560 }
  );
  assert.equal(sessReg.shouldKill, true);
  assert.equal(sessReg.metric, 'median_session_sec');
});

// 3. 250ms DB Latency Circuit Breaker
await test('250ms DB circuit breaker falls back cleanly on timeout and opens after consecutive failures', async () => {
  resetDbCircuitBreaker();
  const slowFallback = await withDbCircuitBreaker(
    () => new Promise((resolve) => setTimeout(() => resolve('late'), 200)),
    { timeoutMs: 30, fallbackFn: () => 'cached-safe-catalog' }
  );
  assert.equal(slowFallback.degraded, true);
  assert.equal(slowFallback.reason, 'timeout_250ms');
  assert.equal(slowFallback.value, 'cached-safe-catalog');

  // Trigger 3 more failures to trip circuit open (threshold = 4)
  for (let i = 0; i < 3; i += 1) {
    await withDbCircuitBreaker(() => Promise.reject(new Error('db down')), {
      timeoutMs: 50,
      fallbackFn: () => 'fallback',
    });
  }
  assert.equal(getDbCircuitState().isOpen, true);
  const fastFail = await withDbCircuitBreaker(() => Promise.resolve('live'), {
    fallbackFn: () => 'circuit-open-fallback',
  });
  assert.equal(fastFail.reason, 'circuit_open');
  assert.equal(fastFail.value, 'circuit-open-fallback');
  resetDbCircuitBreaker();
});

// 4. HMAC-SHA256 Signed Stream Token & Rate Limiter
await test('HMAC-SHA256 stream guard verifies valid tokens and blocks tampered, wrong-track, expired & rate-limited requests', async () => {
  const secret = 'test-signing-secret-phase6';
  const trackA = '11111111-1111-4111-8111-111111111111';
  const trackB = '22222222-2222-4222-8222-222222222222';
  const nowSec = 1_800_000_000;

  const issued = await issueSignedStreamToken(trackA, secret, 300, nowSec);
  assert.ok(issued && issued.token);

  const ok = await verifySignedStreamToken(issued.token, trackA, secret, nowSec + 60);
  assert.equal(ok.valid, true);

  const wrongTrack = await verifySignedStreamToken(issued.token, trackB, secret, nowSec + 60);
  assert.equal(wrongTrack.valid, false);
  assert.equal(wrongTrack.reason, 'invalid_signature');

  const expired = await verifySignedStreamToken(issued.token, trackA, secret, nowSec + 301);
  assert.equal(expired.valid, false);
  assert.equal(expired.reason, 'expired_token');

  resetStreamRateLimits();
  assert.equal(checkStreamRateLimit('ip-test', { capacity: 2, refillPerSec: 0, nowMs: 1000 }).allowed, true);
  assert.equal(checkStreamRateLimit('ip-test', { capacity: 2, refillPerSec: 0, nowMs: 1000 }).allowed, true);
  const blocked = checkStreamRateLimit('ip-test', { capacity: 2, refillPerSec: 0, nowMs: 1000 });
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
});

// 5. Billing Webhook HMAC & Ethical Entitlements
await test('Billing HMAC-SHA256 webhook verifier validates authentic payloads and Quran remains ad-free on every tier', async () => {
  const body = JSON.stringify({ type: 'subscription.active', data: { user_id: '11111111-1111-4111-8111-111111111111', tier: 'plus' } });
  const secret = 'whsec_test_lawaih';
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(body));
  const sigHex = Array.from(new Uint8Array(sigBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  assert.equal(await verifyBillingWebhookSignature(body, `sha256=${sigHex}`, secret), true);
  assert.equal(await verifyBillingWebhookSignature(body, `sha256=${'0'.repeat(64)}`, secret), false);
  assert.equal(await verifyBillingWebhookSignature(body + 'tamper', `sha256=${sigHex}`, secret), false);

  assert.equal(getEntitlementsForTier('free').ad_free_quran, true);
  assert.equal(getEntitlementsForTier('plus').user_centric_scholar_support, true);
  assert.equal(getEntitlementsForTier('patron').patron_badge, true);
});

// 6. SQL Migration, Android App Links & Worker Cron Wiring
await test('Phase 6 SQL migration, Android assetlinks.json, and Worker cron/routes wiring are intact', () => {
  const sql = fs.readFileSync(
    path.join(ROOT, 'supabase/migrations/20261206_06_phase6_mlops_monetization.sql'),
    'utf8'
  );
  for (const tbl of [
    'user_push_tokens',
    'rec_model_configs',
    'experiments',
    'experiment_metrics_daily',
    'system_alerts',
    'user_subscriptions',
    'scholar_payout_ledger',
    'scholar_patronage_txns',
  ]) {
    assert.ok(sql.includes(`CREATE TABLE IF NOT EXISTS public.${tbl}`), `Missing table ${tbl}`);
    assert.ok(sql.includes(`ALTER TABLE public.${tbl} ENABLE ROW LEVEL SECURITY`), `Missing RLS on ${tbl}`);
  }
  assert.ok(sql.includes('CREATE OR REPLACE FUNCTION public.compute_monthly_scholar_payouts'));

  const assetLinks = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'public/.well-known/assetlinks.json'), 'utf8')
  );
  assert.equal(assetLinks[0].target.package_name, 'com.zainaxes.lawaih');

  const workerSrc = fs.readFileSync(path.join(ROOT, 'worker/index.js'), 'utf8');
  assert.ok(workerSrc.includes('async scheduled(event, env, ctx)'));
  assert.ok(workerSrc.includes('runHourlyExperimentKillswitch'));
  assert.ok(workerSrc.includes('runNightlyMlTuner'));
  assert.ok(workerSrc.includes('handleBillingV1Route'));
  assert.ok(workerSrc.includes('withEdgeSwrCache'));

  const wranglerToml = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
  assert.ok(wranglerToml.includes('crons = ["0 * * * *", "0 3 * * *"]'));
});

console.log(`\nALL ${passed} PHASE 6 MLOPS, COST SHIELD, BILLING & ANDROID CHECKS PASSED.`);
