#!/usr/bin/env node
/**
 * Lawaih Phase 2 — Lamhat Clips Flywheel & Zero-Friction Importer Verification Suite
 */

import assert from 'node:assert/strict';
import {
  computeLamhatClipWindow,
  evaluateLamhatEventAction,
  extractItemsFromPublicHtml,
  inferCategoryAndLanguage,
  interleaveLamhatFeed,
  normalizeIslamicText,
  parseRawTracklistText,
  validateImportPlaylistUrl,
} from '../worker/lamhatAndImport.js';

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

console.log('\n=== Lawaih Phase 2 Verification Suite (Lamhat + Importer) ===\n');

runTest('1. Zero-duplicate-storage clip window prioritizes rewind heatmap -> hook_start_sec -> clean boundary (15-45s)', () => {
  const fromHeatmap = computeLamhatClipWindow({ durationSec: 420, heatmapPeakSec: 95, hookStartSec: 20 });
  assert.equal(fromHeatmap.hook_source, 'rewind_heatmap');
  assert.equal(fromHeatmap.clip_start_sec, 92);
  assert.ok(fromHeatmap.clip_end_sec - fromHeatmap.clip_start_sec >= 15 && fromHeatmap.clip_end_sec - fromHeatmap.clip_start_sec <= 45);

  const fromHook = computeLamhatClipWindow({ durationSec: 300, heatmapPeakSec: null, hookStartSec: 40 });
  assert.equal(fromHook.hook_source, 'hook_start_sec');
  assert.equal(fromHook.clip_start_sec, 40);

  const shortTrack = computeLamhatClipWindow({ durationSec: 22, categorySlug: 'quran' });
  assert.ok(shortTrack.clip_end_sec - shortTrack.clip_start_sec >= 15 && shortTrack.clip_end_sec <= 22);
});

runTest('2. Lamhat feed interleaver enforces 10-15% cold-start exploration slots and no consecutive duplicate reciters', () => {
  const clips = [];
  for (let i = 0; i < 14; i += 1) {
    clips.push({
      track_id: `exp-${i}`,
      reciter_id: i < 3 ? 'rec-same' : `rec-${i}`,
      is_exploration: false,
    });
  }
  clips.push({ track_id: 'cold-1', reciter_id: 'rec-new-1', is_exploration: true });
  clips.push({ track_id: 'cold-2', reciter_id: 'rec-new-2', is_exploration: true });

  const ordered = interleaveLamhatFeed(clips, 15);
  assert.equal(ordered.length, 15);
  assert.equal(ordered[3].is_exploration, true, 'Position 3 must hold a cold-start exploration clip');
  assert.equal(ordered[10].is_exploration, true, 'Position 10 must hold a cold-start exploration clip');
  assert.notEqual(ordered[0].reciter_id, ordered[1].reciter_id, 'Consecutive clips must space reciters apart');
});

runTest('3. Shorts-to-Full-Track Flywheel handles clip_skip_fast (<3s), clip_complete (>=80%), and clip_replay (>=1.5x)', () => {
  const fastSkip = evaluateLamhatEventAction({ event_type: 'clip_skip_fast', watch_sec: 1.8, clip_duration_sec: 30 });
  assert.equal(fastSkip.updateSessionNegVector, true);
  assert.equal(fastSkip.pruneSimilarFromStack, true);
  assert.equal(fastSkip.injectUpNextSlot1, false);

  const completed = evaluateLamhatEventAction({ event_type: 'clip_complete', watch_sec: 26, clip_duration_sec: 30 });
  assert.equal(completed.boostSessionVector, true);
  assert.equal(completed.updateSessionNegVector, false);

  const replayed = evaluateLamhatEventAction({ event_type: 'clip_replay', watch_sec: 48, clip_duration_sec: 30, replay_count: 1.6 });
  assert.equal(replayed.injectUpNextSlot1, true, 'Replay >=1.5x MUST inject full track into Up Next #1');
  assert.equal(replayed.pinToQuickPicks, true, 'Replay >=1.5x MUST pin parent track to Home Quick Picks');
});

runTest('4. Import URL validator strictly allows public Spotify/YouTube hosts and blocks SSRF/private/arbitrary hosts', () => {
  assert.equal(validateImportPlaylistUrl('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M')?.platform, 'spotify');
  assert.equal(validateImportPlaylistUrl('https://music.youtube.com/playlist?list=PL12345')?.platform, 'youtube_music');
  assert.equal(validateImportPlaylistUrl('https://www.youtube.com/playlist?list=PL12345')?.platform, 'youtube');

  // Security blocks
  assert.equal(validateImportPlaylistUrl('http://127.0.0.1:8080/admin'), null);
  assert.equal(validateImportPlaylistUrl('http://169.254.169.254/latest/meta-data/'), null);
  assert.equal(validateImportPlaylistUrl('http://localhost/internal'), null);
  assert.equal(validateImportPlaylistUrl('https://user:pass@open.spotify.com/playlist/abc'), null);
  assert.equal(validateImportPlaylistUrl('javascript:alert(1)'), null);
  assert.equal(validateImportPlaylistUrl('https://evil.example.com/playlist/123'), null);
});

runTest('5. Public Spotify/YouTube HTML and raw text parsers extract clean (raw_title, raw_creator, category, language) tuples', () => {
  const spotifyHtml = `
    <meta property="og:title" content="Fajr Quran & Peace">
    <script id="__NEXT_DATA__">{"props":{"pageProps":{"state":{"data":{"entity":{"trackList":[
      {"title":"Surah Ar-Rahman","subtitle":"Qari Abdul Basit"},
      {"title":"Ya Nabi Salam Alayka","subtitle":"Owais Raza Qadri"}
    ]}}}}}}</script>`;
  const parsedSpotify = extractItemsFromPublicHtml(spotifyHtml, 'spotify');
  assert.equal(parsedSpotify.playlistTitle, 'Fajr Quran & Peace');
  assert.equal(parsedSpotify.items.length, 2);
  assert.equal(parsedSpotify.items[0].inferred_category, 'quran');
  assert.equal(parsedSpotify.items[1].inferred_category, 'naats');

  const rawLines = parseRawTracklistText(`
    1. Surah Rehman - Al-Minshavi
    2. Emotional Quran Recitation for Anxiety & Sadness
    3. Allama Saqib Raza Mustafai - Seerah Bayan
  `);
  assert.equal(rawLines.length, 3);
  assert.equal(rawLines[0].raw_creator, 'Al-Minshavi');
  assert.equal(rawLines[1].inferred_language, 'English');
  assert.equal(rawLines[2].inferred_language, 'Urdu');
});

runTest('6. Arabic/Urdu transliteration normalizer equates spelling variants for high-confidence matching', () => {
  assert.equal(normalizeIslamicText('Surah Rehman - Al-Minshavi'), normalizeIslamicText('Surat Ar-Rahman (Minshawi)'));
  assert.equal(normalizeIslamicText('Sheikh Sudays Tilawat'), normalizeIslamicText('Qari Sudais Recitation'));
  assert.equal(normalizeIslamicText('Surah Yaseen Full HD'), normalizeIslamicText('Sura Yasin Official'));
  const inf = inferCategoryAndLanguage('Heart Touching Bayan on Sabr', 'Maulana Saqib Raza');
  assert.equal(inf.inferred_language, 'Urdu');
});

console.log(`\nCompleted: ${passed}/${total} Phase 2 verification suites passed.\n`);
