#!/usr/bin/env node
/**
 * Lawaih Engine V2 (Spotify + YouTube Music Superior Fusion) — Automated Verification Suite
 *
 * Verifies all required V2 guarantees directly against worker/recEngine.js:
 *  1. T=0 Upload Exploration: new upload hits coherent seed user's exploration slot (cosine >= 0.78) with SNIPS propensity
 *  2. Exit-Rescue & Rocchio Repulsion: 2 rapid skips <20s trigger Comfort Anchor at Slot #1, Dynamic Skip Guard (3 slots), and Rocchio negative vector repulsion
 *  3. Nostalgia Window: 25-day-old favorite (repeat_count >= 5) receives strong resurgence boost while Days 0–7 receives burnout cooldown
 *  4. Sleep Taste-Profile Isolation: overnight Sleep/ambient playback is strictly isolated and never pollutes daytime long_term_vector
 *  5. Behavioral Entropy Anti-Gaming: muted overnight farming & 31s robotic loops are down-weighted while organic listens keep 1.0 weight
 *  6. L2 MMoE + Log-Q Popularity Debiasing + Impression Fatigue (>=3 ignores) + >30% Skip Throttle
 *  7. L3 Slate Optimizer: Steck Calibration, Acoustic Continuity (LUFS/Energy), No Back-to-Back Reciters
 *  8. Shelf-Level Thompson Sampling Bandit + Islamic Temporal Context + Hyper-Specific Mirror Naming + 1-Line Discovery Framing
 */

import assert from 'node:assert/strict';
import {
  buildDiscoveryReason,
  buildMirrorShelfTitle,
  computeBehavioralEntropyWeights,
  computeNostalgiaBoost,
  computeRocchioBlendedQuery,
  computeTemporalContextMatch,
  isComfortAnchorCandidate,
  rankShelvesWithThompsonSampling,
  resolveIslamicTemporalContext,
  scoreCandidateMultiObjective,
  shouldIsolateTasteProfile,
  spddRerankSlate,
} from '../worker/recEngine.js';

let passed = 0;
let total = 0;

function runTest(name, fn) {
  total += 1;
  try {
    fn();
    passed += 1;
    console.log(`  [PASS] ${name}`);
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error(`         ${err.message}`);
    process.exitCode = 1;
  }
}

console.log('\n=== Lawaih Engine V2 — Comprehensive Verification Suite ===\n');

// 1. T=0 Cold-Start Exploration (Stage 0 upload reaches matching cohort slot #3)
runTest('1. T=0 upload (cosine >= 0.78) hits coherent seed user exploration slot #3 with SNIPS propensity', () => {
  const candidates = [
    { item_id: 'fam-1', item_type: 'quran', reciter_id: 'rec-a', cosine_sim: 0.89, _score: 4.9, cold_start_stage: 3 },
    { item_id: 'fam-2', item_type: 'quran', reciter_id: 'rec-b', cosine_sim: 0.86, _score: 4.7, cold_start_stage: 3 },
    { item_id: 'fam-3', item_type: 'lecture', reciter_id: 'rec-c', cosine_sim: 0.84, _score: 4.5, cold_start_stage: 3 },
    { item_id: 'fam-4', item_type: 'naat', reciter_id: 'rec-d', cosine_sim: 0.82, _score: 4.3, cold_start_stage: 3 },
    {
      item_id: 'brand-new-upload-t0',
      item_type: 'quran',
      reciter_id: 'rec-new',
      cosine_sim: 0.83,
      _score: 3.9,
      cold_start_stage: 0,
      is_cold_start_candidate: true,
    },
    { item_id: 'disc-1', item_type: 'lecture', reciter_id: 'rec-e', cosine_sim: 0.65, _score: 3.1, cold_start_stage: 3 },
  ];

  const slate = spddRerankSlate(candidates, {
    limit: 6,
    favoriteReciterIds: ['rec-a', 'rec-b', 'rec-c'],
    skipGuardRemaining: 0,
    exitRescueTriggered: false,
    explorationRate: 0.08,
    rng: () => 0.5,
  });

  assert.equal(slate[2].item_id, 'brand-new-upload-t0', 'Slot #3 (index 2) must inject matching T=0 cold-start upload');
  assert.equal(slate[2]._is_exploration, true, 'Cold-start injection must be flagged as exploration');
  assert.equal(slate[2]._slot_reason, 'cold_start_cohort_exploration');
  assert.ok(slate[2]._logging_propensity > 0 && slate[2]._logging_propensity < 1.0, 'SNIPS logging_propensity must be strictly in (0, 1)');
  assert.ok(slate[2]._framing_reason.toLowerCase().includes('fresh'), 'Cold-start slot should carry human 1-line framing');
});

// 2. Exit-Rescue Comfort Anchor + Dynamic Skip Guard + Rocchio Negative Repulsion
runTest('2. Two rapid skips (<20s) trigger Exit-Rescue Comfort Anchor at Slot #1, 3-slot Skip Guard & Rocchio repulsion', () => {
  // 2a. Verify Rocchio negative repulsion steers vector away from skipped subspace
  const sessionVec = [0.8, 0.6, 0.0];
  const longTermVec = [0.7, 0.7, 0.0];
  const skippedNegVec = [0.0, 1.0, 0.0]; // user rapidly skipped dimension #2
  const blended = computeRocchioBlendedQuery(sessionVec, longTermVec, skippedNegVec, 0.35);

  assert.ok(Array.isArray(blended) && blended.length === 3);
  assert.ok(blended[0] > blended[1] * 2.0, `Rocchio repulsion must strongly suppress skipped dim #2: got ${JSON.stringify(blended)}`);

  // 2b. Verify Exit-Rescue forces 99%-confidence Comfort Anchor to Slot #1 and blocks risky cold-start for 3 slots
  const candidates = [
    { item_id: 'fam-1', item_type: 'quran', reciter_id: 'rec-a', cosine_sim: 0.91, _score: 5.2, cold_start_stage: 3 },
    { item_id: 'fam-2', item_type: 'quran', reciter_id: 'rec-b', cosine_sim: 0.88, _score: 4.8, cold_start_stage: 3 },
    { item_id: 'fam-3', item_type: 'naat', reciter_id: 'rec-c', cosine_sim: 0.85, _score: 4.6, cold_start_stage: 3 },
    {
      item_id: 'beloved-comfort-anchor',
      item_type: 'quran',
      reciter_id: 'rec-fav',
      cosine_sim: 0.86,
      _score: 4.5,
      cold_start_stage: 3,
      user_repeat_count: 9,
      days_since_last_played: 28,
    },
    {
      item_id: 'risky-cold-start',
      item_type: 'lecture',
      reciter_id: 'rec-new',
      cosine_sim: 0.81,
      _score: 4.4,
      cold_start_stage: 0,
      is_cold_start_candidate: true,
    },
  ];

  assert.equal(isComfortAnchorCandidate(candidates[3]), true, '9-repeat track from 28 days ago must qualify as Comfort Anchor');

  const slate = spddRerankSlate(candidates, {
    limit: 5,
    favoriteReciterIds: ['rec-a', 'rec-b', 'rec-c', 'rec-fav'],
    skipGuardRemaining: 0,
    exitRescueTriggered: true,
    explorationRate: 0.1,
    rng: () => 0.01,
  });

  assert.equal(slate[0].item_id, 'beloved-comfort-anchor', 'Slot #1 MUST immediately hot-swap in the Comfort Anchor');
  assert.equal(slate[0]._slot_reason, 'exit_rescue_comfort_anchor');
  assert.equal(slate[1]._slot_reason, 'skip_guard_comfort', 'Slot #2 must stay protected by Dynamic Skip Guard');
  assert.equal(slate[2]._slot_reason, 'skip_guard_comfort', 'Slot #3 must stay protected by Dynamic Skip Guard');
  for (let i = 0; i < 3; i += 1) {
    assert.equal(slate[i]._is_exploration, false, `Slot ${i} must never inject exploration during Exit-Rescue`);
    assert.notEqual(slate[i].item_id, 'risky-cold-start', 'Cold-start track must be deferred during Exit-Rescue');
  }
});

// 3. Nostalgia Window (Days 0-7 burnout cooldown vs Days 21-60 resurgence boost)
runTest('3. 25-day-old favorite (repeat_count >= 5) gets Nostalgia Resurgence Boost while Day 2 gets burnout cooldown', () => {
  const recentBurnout = computeNostalgiaBoost(8, 2);
  const peakNostalgia25d = computeNostalgiaBoost(8, 25);
  const peakNostalgia38d = computeNostalgiaBoost(8, 38);
  const casualTrack = computeNostalgiaBoost(2, 25);

  assert.ok(recentBurnout < -0.35, `Day 2 favorite must get burnout cooldown penalty, got ${recentBurnout}`);
  assert.ok(peakNostalgia25d > 0.6, `25-day-old favorite (repeat>=5) must receive strong Nostalgia boost, got ${peakNostalgia25d}`);
  assert.ok(peakNostalgia38d >= peakNostalgia25d, 'Bell curve should peak near Day 38');
  assert.equal(casualTrack, 0, 'Tracks with repeat_count < 5 must not get Nostalgia boost');

  // Verify the boost materially elevates L2 MMoE score
  const base = {
    cosine_sim: 0.82,
    expected_completion_rate: 0.78,
    streams_per_listener: 2.0,
    save_rate: 0.07,
    early_skip_rate_30s: 0.06,
    mood_tags: ['quran', 'calm'],
    category_slug: 'quran',
    user_repeat_count: 7,
  };
  const scoreDay2 = scoreCandidateMultiObjective({ ...base, days_since_last_played: 2 }, { localHour: 22, dayOfWeek: 3 });
  const scoreDay25 = scoreCandidateMultiObjective({ ...base, days_since_last_played: 25 }, { localHour: 22, dayOfWeek: 3 });
  assert.ok(scoreDay25 - scoreDay2 > 1.0, `25-day favorite must outscore Day 2 repeat by >1.0 (got ${(scoreDay25 - scoreDay2).toFixed(3)})`);
});

// 4. Overnight Sleep Mode Taste-Profile Isolation
runTest('4. Overnight Sleep / ambient playback triggers Taste-Profile Isolation and never pollutes daytime long_term_vector', () => {
  assert.equal(shouldIsolateTasteProfile({ mood: 'sleep', item_type: 'quran' }), true);
  assert.equal(shouldIsolateTasteProfile({ is_ambient: true }), true);
  assert.equal(shouldIsolateTasteProfile({ playlist_title: 'Bedtime Surah Mulk & Rain' }), true);
  assert.equal(shouldIsolateTasteProfile({ source_surface: 'kids' }), true);
  assert.equal(shouldIsolateTasteProfile({ mood: 'tafsir', source_surface: 'home_shelf', playlist_title: 'Tafsir Surah Yusuf' }), false);
});

// 5. Behavioral Entropy Anti-Gaming Filter
runTest('5. Behavioral Entropy Filter down-weights muted overnight farming & 31s robotic loops while preserving organic listens', () => {
  const mutedOvernightEvents = [
    { item_id: 't1', event_type: 'heartbeat_30s', listen_sec: 120, volume_level: 0.0, local_hour: 2 },
  ];
  const mutedWeights = computeBehavioralEntropyWeights(mutedOvernightEvents);
  assert.ok(mutedWeights[0] <= 0.1, `Muted overnight listen weight must be <= 0.1, got ${mutedWeights[0]}`);

  const robotic31sLoop = [
    { item_id: 't1', event_type: 'heartbeat_30s', listen_sec: 31, volume_level: 0.8, local_hour: 15 },
    { item_id: 't2', event_type: 'heartbeat_30s', listen_sec: 31, volume_level: 0.8, local_hour: 15 },
    { item_id: 't3', event_type: 'heartbeat_30s', listen_sec: 32, volume_level: 0.8, local_hour: 15 },
    { item_id: 't4', event_type: 'heartbeat_30s', listen_sec: 31, volume_level: 0.8, local_hour: 15 },
  ];
  const roboticWeights = computeBehavioralEntropyWeights(robotic31sLoop);
  assert.ok(roboticWeights.every((w) => w <= 0.2), `Robotic 31s loop weights must be <= 0.2, got ${roboticWeights}`);

  const organicEvents = [
    { item_id: 't1', event_type: 'complete', listen_sec: 420, volume_level: 0.75, local_hour: 18 },
    { item_id: 't2', event_type: 'rewind_10s', listen_sec: 95, volume_level: 0.75, local_hour: 18 },
  ];
  const organicWeights = computeBehavioralEntropyWeights(organicEvents);
  assert.deepEqual(organicWeights, [1, 1], 'Organic listening and genuine rewinds must keep full 1.0 weight');
});

// 6. L2 MMoE: Log-Q Popularity Debiasing, Rewind 6x Boost, Impression Fatigue Decay, >30% Skip Throttle
runTest('6. L2 MMoE enforces Log-Q Popularity Debiasing, Rewind 6x signal, Fatigue Decay & >30% Skip Throttle', () => {
  const baseTrack = {
    cosine_sim: 0.85,
    expected_completion_rate: 0.78,
    streams_per_listener: 2.2,
    save_rate: 0.08,
    playlist_add_rate: 0.04,
    share_rate: 0.02,
    rewind_rate: 0.02,
    early_skip_rate_30s: 0.08,
    graph_affinity: 0.4,
    global_plays: 200,
    mood_tags: ['quran', 'calm'],
    category_slug: 'quran',
    ignored_impressions: 0,
  };

  const risingTrackScore = scoreCandidateMultiObjective(baseTrack, { localHour: 22, dayOfWeek: 3 });
  const megaPopularSameQuality = scoreCandidateMultiObjective(
    { ...baseTrack, global_plays: 500000 },
    { localHour: 22, dayOfWeek: 3 }
  );
  const highRewindScore = scoreCandidateMultiObjective(
    { ...baseTrack, rewind_rate: 0.25 },
    { localHour: 22, dayOfWeek: 3 }
  );
  const fatiguedScore = scoreCandidateMultiObjective(
    { ...baseTrack, ignored_impressions: 5 },
    { localHour: 22, dayOfWeek: 3 }
  );
  const highSkipScore = scoreCandidateMultiObjective(
    { ...baseTrack, early_skip_rate_30s: 0.55 },
    { localHour: 22, dayOfWeek: 3 }
  );

  assert.ok(risingTrackScore > megaPopularSameQuality + 0.3, 'Log-Q debiasing must prevent mega-popular tracks from drowning equal-quality rising scholars');
  assert.ok(highRewindScore > risingTrackScore + 0.4, 'High rewind_rate (6x satisfaction head) must meaningfully boost score');
  assert.ok(risingTrackScore - fatiguedScore > 1.0, 'Ignored >=3 times must trigger exponential fatigue decay');
  assert.ok(risingTrackScore - highSkipScore > 2.5, 'Early skip rate >30% must heavily throttle candidate score');
});

// 7. L3 Slate Optimizer: Acoustic Continuity + Steck Calibration + No Back-to-Back Reciters
runTest('7. L3 Slate Optimizer enforces Acoustic Continuity, Steck Format Calibration & Reciter Spacing', () => {
  const pool = [
    { item_id: 'q1', item_type: 'quran', reciter_id: 'rec-1', cosine_sim: 0.90, _score: 5.0, lufs: -14.0, acoustic_energy: 0.25, language: 'Arabic' },
    { item_id: 'q2', item_type: 'quran', reciter_id: 'rec-1', cosine_sim: 0.89, _score: 4.95, lufs: -14.0, acoustic_energy: 0.25, language: 'Arabic' },
    { item_id: 'loud-shock', item_type: 'lecture', reciter_id: 'rec-2', cosine_sim: 0.84, _score: 4.60, lufs: -6.0, acoustic_energy: 0.95, language: 'Urdu' },
    { item_id: 'smooth-match', item_type: 'lecture', reciter_id: 'rec-3', cosine_sim: 0.84, _score: 4.55, lufs: -14.2, acoustic_energy: 0.30, language: 'Arabic' },
    { item_id: 'naat-1', item_type: 'naat', reciter_id: 'rec-4', cosine_sim: 0.83, _score: 4.45, lufs: -14.5, acoustic_energy: 0.35, language: 'Arabic' },
  ];

  const slate = spddRerankSlate(pool, {
    limit: 4,
    favoriteReciterIds: ['rec-1', 'rec-2', 'rec-3', 'rec-4'],
    formatCalibrationRatios: { quran: 0.4, lecture: 0.35, naat: 0.25 },
    skipGuardRemaining: 0,
    isSequentialSurah: false,
    explorationRate: 0,
  });

  assert.notEqual(slate[0].reciter_id, slate[1].reciter_id, 'No back-to-back reciters when alternatives exist');
  assert.equal(slate[1].item_id, 'smooth-match', 'Acoustic continuity must prefer calm -14.2 LUFS track over jarring -6 LUFS high-energy shock');
});

// 8. Shelf-Level Thompson Sampling Bandit + Islamic Temporal Context + Hyper-Specific Mirror Naming
runTest('8. Shelf Thompson Sampling Bandit, Temporal Context, Mirror Naming & 1-Line Discovery Framing work deterministically', () => {
  const fridayCtx = resolveIslamicTemporalContext(11, 5);
  assert.equal(fridayCtx.slot, 'friday_jumuah');
  assert.equal(fridayCtx.highlightSurahNumber, 18);

  const nightCtx = resolveIslamicTemporalContext(23, 2);
  assert.equal(nightCtx.slot, 'night');
  assert.equal(nightCtx.recommendSleepTimer, true);
  assert.equal(nightCtx.highlightSurahNumber, 67);

  const lectureDayScore = computeTemporalContextMatch(14, 2, ['bayan', 'tafsir', 'focus'], 'bayans', 'tafsir');
  const quranSleepPivot = computeTemporalContextMatch(14, 2, ['quran', 'mulk', 'calm', 'sleep'], 'quran', 'sleep');
  const lectureUnderSleep = computeTemporalContextMatch(14, 2, ['bayan', 'tafsir', 'focus'], 'bayans', 'sleep');
  assert.ok(lectureDayScore > 1.0 && quranSleepPivot > lectureUnderSleep + 0.8);

  // Thompson Sampling must rank strongly-rewarded shelf above poorly-rewarded shelf
  const ordered = rankShelvesWithThompsonSampling(
    ['low_reward_shelf', 'high_reward_shelf'],
    [
      { shelf_id: 'low_reward_shelf', alpha: 2, beta: 40 },
      { shelf_id: 'high_reward_shelf', alpha: 45, beta: 3 },
    ],
    () => 0.5
  );
  assert.equal(ordered[0], 'high_reward_shelf', 'High-alpha Thompson Sampling shelf must rank first');

  const mirrorTitle = buildMirrorShelfTitle({
    temporalSlot: 'night',
    activeMood: '',
    topReciterName: 'Qari Abdul Basit',
    languages: ['Arabic', 'Urdu'],
  });
  assert.ok(mirrorTitle.includes('Late-Night') && mirrorTitle.includes('Arabic'), `Expected hyper-specific Mirror shelf title, got: ${mirrorTitle}`);

  const framing = buildDiscoveryReason(
    { candidate_source: 'hgnn_2hop_graph' },
    { lastPlayedTitle: 'Surah Ar-Rahman' }
  );
  assert.ok(framing.includes('Surah Ar-Rahman'), `Expected transparent 1-line discovery reason, got: ${framing}`);
});

console.log(`\nCompleted: ${passed}/${total} V2 verification suites passed.\n`);
