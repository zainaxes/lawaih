/**
 * Automated Verification Suite — Lawaih Phase 3: Social Lock-In, Viral Sharing & Creator Studio
 *
 * Verifies:
 *  1. Halqah NTP Clock-Drift Sync (<150ms authoritative playback calculation for playing & paused states)
 *  2. Halqah room text sanitization (XSS / control-char protection)
 *  3. Lawaih Blend vector fusion v_blend = normalize(0.5 * v_A + 0.5 * v_B) & Spiritual Harmony %
 *  4. Lawaih Blend 50/50 fair interleaved slate (15 from A, 15 from B, zero duplicates)
 *  5. Creator Studio Stage 1 -> Stage 4 Algorithmic Tier transitions
 *  6. Dynamic OpenGraph & Twitter meta-tag Pages Function (`functions/t/[trackId].js`) escaping & rendering
 */

import assert from 'node:assert/strict';
import {
  computeAuthoritativePositionMs,
  computeNtpClockSync,
  sanitizeRoomText,
} from '../worker/halqahRoomDO.js';
import {
  buildFairBlendSlate,
  computeBlendVectorAndHarmony,
  computeScholarAlgorithmicTier,
} from '../worker/socialRoutes.js';
import { onRequestGet as onClipOgRequestGet } from '../functions/t/[trackId].js';

let passed = 0;

function runTest(name, fn) {
  fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

async function runAsyncTest(name, fn) {
  await fn();
  passed += 1;
  console.log(`  ✓ ${name}`);
}

console.log('Running Lawaih Phase 3 Verification Suite...');

// 1. Halqah NTP Clock Sync & Authoritative Position
runTest('Halqah NTP clock-sync computes sub-150ms authoritative position while playing', () => {
  const ntp = computeNtpClockSync({
    clientSentMs: 1_000_000,
    serverNowMs: 1_000_240, // Server clock is +200ms ahead, 80ms RTT
    clientRecvMs: 1_000_080,
  });
  assert.equal(ntp.rttMs, 80);
  assert.equal(ntp.clockOffsetMs, 200);

  // State broadcast at server_timestamp_ms = 1_000_240 with position_ms = 45_000
  const estimatedServerNow = 1_001_080 + ntp.clockOffsetMs; // 1000ms later
  const pos = computeAuthoritativePositionMs(
    { playback_state: 'playing', position_ms: 45_000, server_timestamp_ms: 1_000_240 },
    estimatedServerNow
  );
  // True elapsed on server = 1040ms -> authoritative position = 46_040ms
  assert.equal(pos, 46_040);

  // Paused state must NOT advance
  const pausedPos = computeAuthoritativePositionMs(
    { playback_state: 'paused', position_ms: 45_000, server_timestamp_ms: 1_000_240 },
    estimatedServerNow
  );
  assert.equal(pausedPos, 45_000);
});

// 2. Room text sanitization
runTest('Halqah room text sanitizer strips HTML angle brackets and control chars', () => {
  const clean = sanitizeRoomText('<script>alert(1)</script>\u0007 Surah Al-Kahf', 40);
  assert.ok(!clean.includes('<'));
  assert.ok(!clean.includes('>'));
  assert.ok(!clean.includes('\u0007'));
  assert.ok(clean.length <= 40);
});

// 3. Blend vector fusion & Spiritual Harmony %
runTest('Lawaih Blend computes normalized v_blend = normalize(0.5*v_A + 0.5*v_B) & Spiritual Harmony %', () => {
  const identical = computeBlendVectorAndHarmony([1, 0, 0], [1, 0, 0]);
  assert.equal(identical.cosineSim, 1);
  assert.equal(identical.harmonyPct, 99);
  assert.deepEqual(identical.blendedVector, [1, 0, 0]);

  const orthogonal = computeBlendVectorAndHarmony([1, 0], [0, 1]);
  assert.equal(orthogonal.cosineSim, 0);
  assert.ok(orthogonal.harmonyPct >= 52 && orthogonal.harmonyPct <= 60);
  const norm = Math.hypot(...orthogonal.blendedVector);
  assert.ok(Math.abs(norm - 1) < 1e-4, `Expected unit vector, got norm=${norm}`);
});

// 4. Blend 50/50 fair slate interleaving
runTest('Lawaih Blend interleaves a fair 50/50 30-track slate without duplicates', () => {
  const tracksA = Array.from({ length: 20 }, (_, i) => ({ track_id: `a_${i}`, title: `Track A${i}` }));
  const tracksB = Array.from({ length: 20 }, (_, i) => ({
    track_id: i < 2 ? `a_${i}` : `b_${i}`, // 2 intentional overlaps
    title: `Track B${i}`,
  }));
  const slate = buildFairBlendSlate(tracksA, tracksB, 30);
  assert.equal(slate.length, 30);

  const countA = slate.filter((t) => t.contributor === 'A').length;
  const countB = slate.filter((t) => t.contributor === 'B').length;
  assert.equal(countA, 15);
  assert.equal(countB, 15);

  const uniqueIds = new Set(slate.map((t) => t.track_id));
  assert.equal(uniqueIds.size, 30);
  assert.equal(slate[0].contributor, 'A');
  assert.equal(slate[1].contributor, 'B');
});

// 5. Creator Studio Stage 1 -> Stage 4 Algorithmic Tier transitions
runTest('Creator Studio computes accurate Stage 1 -> Stage 4 Algorithmic Tiers', () => {
  assert.equal(computeScholarAlgorithmicTier({ totalPlays: 10, completionRate: 0.7, earlySkipRate: 0.1 }).tier, 1);
  assert.equal(computeScholarAlgorithmicTier({ totalPlays: 60, completionRate: 0.5, earlySkipRate: 0.2 }).tier, 2);
  assert.equal(computeScholarAlgorithmicTier({ totalPlays: 220, completionRate: 0.6, earlySkipRate: 0.2 }).tier, 3);
  assert.equal(computeScholarAlgorithmicTier({ totalPlays: 800, completionRate: 0.72, earlySkipRate: 0.14 }).tier, 4);
  // High early skip rate prevents promotion even with high play count
  assert.equal(computeScholarAlgorithmicTier({ totalPlays: 900, completionRate: 0.4, earlySkipRate: 0.45 }).tier, 1);
});

// 6. Dynamic OG / Twitter meta tag Pages Function
await runAsyncTest('Pages Function /t/:trackId injects safe escaped OG & Twitter tags', async () => {
  const res = await onClipOgRequestGet({
    request: new Request('https://lawaih.zainaxes.com/t/not-a-uuid?t=75&clip=1'),
    env: {},
    params: { trackId: 'not-a-uuid"<>' },
    next: async () => new Response('<!DOCTYPE html><html><head><title>Lawaih</title></head><body></body></html>', {
      headers: { 'Content-Type': 'text/html' },
    }),
  });
  assert.equal(res.status, 200);
  const html = await res.text();
  assert.ok(html.includes('property="og:title"'));
  assert.ok(html.includes('name="twitter:card" content="summary_large_image"'));
  assert.ok(!html.includes('not-a-uuid"<>'), 'Unescaped attribute characters must not leak into HTML');
});

console.log(`\nAll ${passed}/6 Phase 3 Social Lock-In, Viral Sharing & Creator Studio tests PASSED.`);
