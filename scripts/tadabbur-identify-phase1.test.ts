import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_TILAWA_V2_ASSET_BASE_URL,
  HARD_TIMEOUT_MS,
  MIN_LOCK_CONFIDENCE,
  MIN_RUNNER_UP_MARGIN,
  SILENCE_RMS_THRESHOLD,
  SOFT_TIMEOUT_MS,
  TILAWA_MODEL_SET,
  TILAWA_MODEL_TIER,
  resolveTilawaAssetBaseUrl,
} from '../src/modules/tadabbur/identify/config';
import {
  LinearPcm16Resampler,
  computeRmsEnergy,
  downsampleToPcm16,
} from '../src/modules/tadabbur/identify/audio/pcm16Worklet';
import {
  combineLoadProgress,
  evaluateLockGate,
  int16ToFloat32,
} from '../src/modules/tadabbur/identify/worker/lockGate';
import { hydrateCandidateFromCorpus } from '../src/modules/tadabbur/identify/mushafLookup';
import {
  runTier2LawaihMatch,
  runTier3InternetFallback,
} from '../src/modules/tadabbur/identify/tierStubs';
import { parseTadabburHubRoute } from '../src/modules/tadabbur/hub/routeParser';
import type { FullQuranBundle, SurahMeta } from '../src/modules/tadabbur/realCorpusService';

const ROOT = path.resolve(__dirname, '..');

test('Phase 1 config thresholds and asset base URL resolution match spec', () => {
  assert.equal(MIN_LOCK_CONFIDENCE, 0.78);
  assert.equal(MIN_RUNNER_UP_MARGIN, 0.30);
  assert.equal(SOFT_TIMEOUT_MS, 10_000);
  assert.equal(HARD_TIMEOUT_MS, 16_000);
  assert.equal(SILENCE_RMS_THRESHOLD, 0.008);
  assert.equal(TILAWA_MODEL_SET, 'v2');
  assert.equal(TILAWA_MODEL_TIER, 'auto');

  assert.equal(
    resolveTilawaAssetBaseUrl({ VITE_TILAWA_ASSET_BASE_URL: '' }),
    DEFAULT_TILAWA_V2_ASSET_BASE_URL
  );
  assert.equal(
    resolveTilawaAssetBaseUrl({
      VITE_TILAWA_ASSET_BASE_URL: 'https://cdn.lawaih.example/tilawa/v2',
    }),
    'https://cdn.lawaih.example/tilawa/v2/'
  );
});

test('AudioWorklet PCM16 linear downsampler converts 48kHz & 44.1kHz to exact 16kHz Int16 + RMS', () => {
  // 1 second of 48 kHz sine wave at 440 Hz -> exact 16,000 samples at 16 kHz
  const input48k = new Float32Array(48_000);
  for (let i = 0; i < input48k.length; i += 1) {
    input48k[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / 48_000);
  }
  const pcm16 = downsampleToPcm16(input48k, 48_000, 16_000);
  assert.equal(pcm16.length, 16_000);
  const rmsSignal = computeRmsEnergy(input48k);
  assert.ok(rmsSignal > 0.3 && rmsSignal < 0.4, `Unexpected signal RMS: ${rmsSignal}`);

  const silence = new Float32Array(1024);
  assert.equal(computeRmsEnergy(silence), 0);

  // Streaming resampler across 128-sample WebAudio blocks at 44.1 kHz
  const streamer = new LinearPcm16Resampler(44_100, 16_000, 2048);
  let totalFrames = 0;
  let totalSamples = 0;
  for (let b = 0; b < 400; b += 1) {
    const block = new Float32Array(128).fill(0.25);
    const frames = streamer.push(block);
    for (const f of frames) {
      totalFrames += 1;
      totalSamples += f.pcm16.length;
      assert.equal(f.pcm16.length, 2048);
      assert.ok(f.rms > 0.24 && f.rms < 0.26);
    }
  }
  assert.ok(totalFrames >= 8, `Expected >= 8 frames, got ${totalFrames}`);
  assert.equal(totalSamples, totalFrames * 2048);

  // Round-trip Int16 -> Float32 conversion for Tilawa session.pushAudio
  const rt = int16ToFloat32(new Int16Array([-32768, 0, 32767]));
  assert.equal(rt[0], -1);
  assert.equal(rt[1], 0);
  assert.equal(rt[2], 1);
});

test('Strict Lock Gate locks unique verses and refuses false confidence on Mutashabihat', () => {
  // 1. Unique verse: Al-Ikhlas 112:1 locked with clear margin (0.91 vs 0.42 -> 0.49 >= 0.30)
  const uniqueEval = evaluateLockGate({
    state: 'locked',
    observed: [
      {
        word: { surah: 112, ayah: 1, word: 2 },
        span: {
          start: { surah: 112, ayah: 1, word: 1 },
          end: { surah: 112, ayah: 1, word: 4 },
        },
        confidence: 0.91,
        cost: 0.05,
        per: 0.02,
      },
      {
        word: { surah: 109, ayah: 1, word: 1 },
        span: {
          start: { surah: 109, ayah: 1, word: 1 },
          end: { surah: 109, ayah: 1, word: 2 },
        },
        confidence: 0.42,
        cost: 0.45,
        per: 0.38,
      },
    ],
  });
  assert.equal(uniqueEval.state, 'locked');
  assert.equal(uniqueEval.candidates[0].surah, 112);
  assert.equal(uniqueEval.candidates[0].ayah, 1);

  // 2. Repeated Mutashabihat (Alif Lam Mim: 2:1 vs 3:1 vs 29:1): margin 0.03 < 0.30 -> MUST NOT LOCK!
  const mutashabihatEval = evaluateLockGate({
    state: 'locked',
    observed: [
      {
        word: { surah: 2, ayah: 1, word: 1 },
        span: { start: { surah: 2, ayah: 1, word: 1 }, end: { surah: 2, ayah: 1, word: 1 } },
        confidence: 0.85,
        cost: 0.08,
        per: 0.05,
      },
      {
        word: { surah: 3, ayah: 1, word: 1 },
        span: { start: { surah: 3, ayah: 1, word: 1 }, end: { surah: 3, ayah: 1, word: 1 } },
        confidence: 0.82,
        cost: 0.09,
        per: 0.06,
      },
      {
        word: { surah: 29, ayah: 1, word: 1 },
        span: { start: { surah: 29, ayah: 1, word: 1 }, end: { surah: 29, ayah: 1, word: 1 } },
        confidence: 0.81,
        cost: 0.09,
        per: 0.06,
      },
    ],
  });
  assert.equal(mutashabihatEval.state, 'narrowing');
  assert.equal(mutashabihatEval.candidates.length, 3);

  // 3. Below MIN_LOCK_CONFIDENCE (0.72 < 0.78) -> MUST NOT LOCK
  const lowConfEval = evaluateLockGate({
    state: 'locked',
    observed: [
      {
        word: { surah: 1, ayah: 2, word: 2 },
        span: { start: { surah: 1, ayah: 2, word: 1 }, end: { surah: 1, ayah: 2, word: 3 } },
        confidence: 0.72,
        cost: 0.2,
        per: 0.15,
      },
    ],
  });
  assert.equal(lowConfEval.state, 'narrowing');

  // Monotonic load progress curve across stages
  assert.ok(combineLoadProgress('reference', 1) <= combineLoadProgress('model', 0.01));
  assert.ok(combineLoadProgress('model', 1) <= combineLoadProgress('warmup', 0.5));
  assert.equal(combineLoadProgress('warmup', 1), 1);
});

test('Verified Mushaf lookup hydrates verbatim Uthmani Arabic and distinctive next 5 words', () => {
  const surahsMetaJson = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'public/tadabbur-data/surahs-meta.json'), 'utf8')
  ) as { surahs: SurahMeta[] };
  const bundle = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'public/tadabbur-data/quran-kanzuliman-all.json'), 'utf8')
  ) as FullQuranBundle;

  const fatihah2 = hydrateCandidateFromCorpus(
    { surah: 1, ayah: 2, word: 1, score: 0.94 },
    surahsMetaJson.surahs,
    bundle
  );
  assert.ok(fatihah2);
  assert.equal(fatihah2.ayahKey, '1:2');
  assert.ok(fatihah2.arabicVerse.includes('ٱلْحَمْدُ'));
  assert.ok(fatihah2.nextWordsArabic.split(/\s+/).length === 5);

  // Mutashabihat Alif Lam Mim: 2:1 vs 3:1 must produce distinct verified continuation words
  const baqarah1 = hydrateCandidateFromCorpus(
    { surah: 2, ayah: 1, word: 1, score: 0.85 },
    surahsMetaJson.surahs,
    bundle
  );
  const imran1 = hydrateCandidateFromCorpus(
    { surah: 3, ayah: 1, word: 1, score: 0.84 },
    surahsMetaJson.surahs,
    bundle
  );
  assert.ok(baqarah1 && imran1);
  assert.equal(baqarah1.arabicVerse, imran1.arabicVerse);
  assert.notEqual(
    baqarah1.nextWordsArabic,
    imran1.nextWordsArabic,
    'Disambiguation continuation words must distinguish Al-Baqarah 2:1 from Aal-e-Imran 3:1'
  );
  assert.equal(baqarah1.nextWordsArabic.split(/\s+/).length, 5);
  assert.equal(imran1.nextWordsArabic.split(/\s+/).length, 5);
});

test('Phase 1 integrity & Phase 3 scope lock: Tier 3 stub, zero forbidden client APIs, routeParser ?from=identify, and /about credits', async () => {
  assert.equal(typeof runTier2LawaihMatch, 'function');

  const t3 = await runTier3InternetFallback({
    transcript: 'sample transcript',
    detected_language: 'ur',
    cleaned_query: 'sample transcript',
  });
  assert.deepEqual(t3, { tier: 3, matched: false, reason: 'not_implemented_phase_3' });

  // Verify ?from=identify deep link route parsing
  const parsed = parseTadabburHubRoute('/112/1?from=identify');
  assert.equal(parsed.kind, 'quran');
  if (parsed.kind === 'quran') {
    assert.equal(parsed.surah, 112);
    assert.equal(parsed.ayah, 1);
    assert.equal(parsed.fromIdentify, true);
  }

  // Static audit of src/modules/tadabbur/identify/ to guarantee zero forbidden client secrets or Phase 3 APIs
  const identifyDir = path.join(ROOT, 'src/modules/tadabbur/identify');
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
    }
    return out;
  };

  for (const file of walk(identifyDir)) {
    const code = fs.readFileSync(file, 'utf8');
    assert.ok(!/api\.groq\.com/i.test(code), `Forbidden direct Groq API call in client ${file}`);
    assert.ok(!code.includes('GROQ_API_KEY'), `Forbidden GROQ_API_KEY reference in client ${file}`);
    assert.ok(!code.includes('window.open('), `Forbidden window.open() in ${file}`);
    assert.ok(!code.includes('missing_catalog_requests'), `Forbidden Phase 3 table reference in ${file}`);
  }

  // Verify mandatory Tilawa MIT + CC BY 4.0 attribution in /about Credits
  const legalSrc = fs.readFileSync(path.join(ROOT, 'src/screens/LegalPageScreen.tsx'), 'utf8');
  assert.ok(
    legalSrc.includes(
      'On-device Quran recitation recognition powered by Tilawa (@tilawa/core, MIT) and Tilawa v2 acoustic models (CC BY 4.0).'
    ),
    'Missing verbatim Tilawa attribution in /about Credits'
  );
});
