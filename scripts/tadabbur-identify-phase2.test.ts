import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import {
  Pcm16RingBuffer,
  applyVoiceBandpassFilter,
  encodePcm16ToWavBytes,
} from '../src/modules/tadabbur/identify/audio/pcmRingBuffer';
import {
  RING_BUFFER_MAX_SAMPLES,
  RING_BUFFER_MAX_SECONDS,
  TIER2_MIN_MANUAL_STOP_SPEECH_MS,
  TIER2_WATERFALL_TRIGGER_MS,
} from '../src/modules/tadabbur/identify/config';
import { runTier2LawaihMatch } from '../src/modules/tadabbur/identify/tier2LawaihMatcher';
import { runTier3InternetFallback } from '../src/modules/tadabbur/identify/tierStubs';
import {
  buildQuranCorpusIndex,
  matchQuranTranscript,
  type QuranCorpusFile,
} from '../worker/src/identify/quranMatcher';
import {
  normalizeCatalogCategory,
  sanitizeSafeCoverUrl,
  scoreLyricsLinesMatch,
  scoreTrackMetadataMatch,
  selectConfidentCatalogMatch,
} from '../worker/src/identify/catalogMatcher';
import {
  handleIdentifyAudioApi,
  IDENTIFY_RATE_LIMIT_MAX_PER_MIN,
  MAX_IDENTIFY_AUDIO_BYTES,
} from '../worker/src/identify/route';
import type { IdentifyWorkerEnv } from '../worker/src/identify/matcher';

const ROOT = path.resolve(__dirname, '..');

function loadRealQuranIndex() {
  const raw = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'public/tadabbur-data/quran-kanzuliman-all.json'), 'utf8')
  ) as QuranCorpusFile;
  return buildQuranCorpusIndex(raw);
}

function makeMultipartAudioRequest(
  bytes: Uint8Array,
  mode: string,
  headers: Record<string, string> = {}
): Request {
  const form = new FormData();
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  form.append('audio', new Blob([copy.buffer], { type: 'audio/wav' }), 'clip.wav');
  form.append('mode', mode);
  return new Request('https://lawaih.zainaxes.com/api/identify/audio', {
    method: 'POST',
    headers: {
      Origin: 'https://lawaih.zainaxes.com',
      'CF-Connecting-IP': '203.0.113.42',
      ...headers,
    },
    body: form,
  });
}

test('Phase 2 Ring Buffer maintains exact 8s rolling window, encodes <=260KB WAV fast, and wipes RAM on clear()', () => {
  assert.equal(RING_BUFFER_MAX_SECONDS, 8);
  assert.equal(RING_BUFFER_MAX_SAMPLES, 128_000);
  assert.equal(TIER2_WATERFALL_TRIGGER_MS, 6500);
  assert.equal(TIER2_MIN_MANUAL_STOP_SPEECH_MS, 3500);

  const ring = new Pcm16RingBuffer(RING_BUFFER_MAX_SAMPLES, 16_000);

  for (let sec = 0; sec < 10; sec += 1) {
    const chunk = new Int16Array(16_000);
    for (let i = 0; i < chunk.length; i += 1) {
      chunk[i] = Math.round(12_000 * Math.sin((2 * Math.PI * (400 + sec * 30) * i) / 16_000));
    }
    ring.push(chunk);
  }

  assert.equal(ring.length, 128_000);
  assert.equal(ring.durationMs, 8000);

  const snapshot = ring.snapshotPcm16();
  assert.equal(snapshot.length, 128_000);

  const filtered = applyVoiceBandpassFilter(snapshot, 16_000);
  assert.equal(filtered.length, 128_000);
  let nonZero = 0;
  for (let i = 0; i < filtered.length; i += 1) {
    if (filtered[i] !== 0) nonZero += 1;
  }
  assert.ok(nonZero > 100_000);

  const t0 = performance.now();
  const wavBytes = encodePcm16ToWavBytes(filtered, { sampleRate: 16_000, applyVoiceBandpass: false });
  const elapsedMs = performance.now() - t0;

  assert.equal(wavBytes.byteLength, 44 + 128_000 * 2);
  assert.ok(wavBytes.byteLength <= 260 * 1024);
  assert.ok(elapsedMs < 25, `WAV encoding too slow: ${elapsedMs.toFixed(2)}ms`);

  assert.equal(new TextDecoder().decode(wavBytes.subarray(0, 4)), 'RIFF');
  assert.equal(new TextDecoder().decode(wavBytes.subarray(8, 12)), 'WAVE');
  assert.equal(new TextDecoder().decode(wavBytes.subarray(36, 40)), 'data');

  const blob = ring.toWavBlob({ applyVoiceBandpass: true });
  assert.equal(blob.type, 'audio/wav');
  assert.equal(blob.size, 256_044);

  ring.clear();
  assert.equal(ring.length, 0);
  assert.equal(ring.durationMs, 0);
  assert.equal(ring.snapshotPcm16().length, 0);
});

test('Worker Path A Noisy Quran Matcher locks unique noisy verses with coordinates ONLY and refuses false Mutashabihat lock', () => {
  const index = loadRealQuranIndex();
  assert.equal(index.ayahs.length, 6236, 'Must index all 6,236 verified Ayahs');

  const ikhlasMatch = matchQuranTranscript('قل هو الله احد الله الصمد', index);
  assert.equal(ikhlasMatch.status, 'quran_locked');
  if (ikhlasMatch.status === 'quran_locked') {
    assert.equal(ikhlasMatch.surah, 112);
    assert.ok(ikhlasMatch.ayah === 1 || ikhlasMatch.ayah === 2);
    assert.ok(ikhlasMatch.confidence >= 0.78);
    assert.deepEqual(Object.keys(ikhlasMatch).sort(), ['ayah', 'confidence', 'status', 'surah']);
  }

  const kursiMatch = matchQuranTranscript('الله لا اله الا هو الحي القيوم لا تاخذه سنه ولا نوم', index);
  assert.equal(kursiMatch.status, 'quran_locked');
  if (kursiMatch.status === 'quran_locked') {
    assert.equal(kursiMatch.surah, 2);
    assert.equal(kursiMatch.ayah, 255);
    assert.ok(kursiMatch.confidence >= 0.78);
  }

  const rahmanRepeated = matchQuranTranscript('فباي الاء ربكما تكذبان', index);
  assert.equal(rahmanRepeated.status, 'quran_ambiguous');
  if (rahmanRepeated.status === 'quran_ambiguous') {
    assert.ok(rahmanRepeated.candidates.length >= 2 && rahmanRepeated.candidates.length <= 4);
    for (const cand of rahmanRepeated.candidates) {
      assert.equal(cand.surah, 55);
      assert.deepEqual(Object.keys(cand).sort(), ['ayah', 'confidence', 'surah']);
    }
  }

  const naatUrdu = matchQuranTranscript('مصطفی جان رحمت پہ لاکھوں سلام شمع بزم ہدایت پہ لاکھوں سلام', index);
  assert.equal(naatUrdu.status, 'no_match');
});

test('Worker Path B Catalog Matcher returns exact lyrics matched_ms, enforces >=0.62 & 0.15 margin, and sanitizes cover URLs', () => {
  const lyricsRes = scoreLyricsLinesMatch('Mustafa Jaan e Rehmat pe lakhon salam', [
    { s: 12000, e: 24000, t: 'Ya Nabi Salam Alaika Ya Rasool Salam Alaika' },
    { s: 134000, e: 146000, t: 'Mustafa Jaan-e-Rehmat pe lakhon salam' },
    { s: 150000, e: 162000, t: 'Shama-e-Bazm-e-Hidayat pe lakhon salam' },
  ]);
  assert.ok(lyricsRes.score >= 0.85);
  assert.equal(lyricsRes.matchedMs, 134000);

  const trackA = {
    id: '11111111-1111-4111-8111-111111111111',
    title: 'Mustafa Jaan-e-Rehmat Pe Lakhon Salam',
    reciter_name: 'Owais Raza Qadri',
    category_slug: 'naat',
    cover_url: 'https://cdn.lawaih.zainaxes.com/covers/naat-1.webp',
  };
  const trackB = {
    id: '22222222-2222-4222-8222-222222222222',
    title: 'Subh-e-Taiba Mein Hui Batta Hai Bara Noor Ka',
    reciter_name: 'Owais Raza Qadri',
    category_slug: 'naat',
    cover_url: 'javascript:alert(1)',
  };

  const confident = selectConfidentCatalogMatch([
    { track: trackA, score: lyricsRes.score, matchedMs: lyricsRes.matchedMs, source: 'lyrics' },
    { track: trackB, score: 0.45, matchedMs: 0, source: 'metadata' },
  ]);
  assert.equal(confident.matched, true);
  if (confident.matched) {
    assert.equal(confident.track.id, trackA.id);
    assert.equal(confident.track.matched_ms, 134000);
    assert.equal(confident.track.category, 'naat');
    assert.equal(confident.track.cover_url, 'https://cdn.lawaih.zainaxes.com/covers/naat-1.webp');
  }

  assert.equal(
    selectConfidentCatalogMatch([
      { track: trackA, score: 0.78, matchedMs: 134000, source: 'lyrics' },
      { track: trackB, score: 0.70, matchedMs: 42000, source: 'lyrics' },
    ]).matched,
    false
  );
  assert.equal(
    selectConfidentCatalogMatch([{ track: trackA, score: 0.58, matchedMs: 0, source: 'metadata' }]).matched,
    false
  );

  assert.ok(scoreTrackMetadataMatch('Mustafa Jaan e Rehmat Owais Raza', trackA) >= 0.62);
  assert.equal(sanitizeSafeCoverUrl('javascript:alert(1)'), null);
  assert.equal(sanitizeSafeCoverUrl('http://insecure.example/img.jpg'), null);
  assert.equal(sanitizeSafeCoverUrl('https://cdn.lawaih.zainaxes.com/img.webp'), 'https://cdn.lawaih.zainaxes.com/img.webp');
  assert.equal(normalizeCatalogCategory('bayan', 'Bayan'), 'bayan');
  assert.equal(normalizeCatalogCategory('nasheed', 'Nasheed'), 'nasheed');
  assert.equal(normalizeCatalogCategory('hamd', 'Naat & Hamd'), 'naat');
});

test('Worker Route enforces 512KB HTTP 413, 15 req/min HTTP 429, CORS allowlist, no_speech guard, and Groq->Workers AI fallback', async () => {
  const realQuranIndex = loadRealQuranIndex();
  const baseEnv: IdentifyWorkerEnv = {
    TADABBUR_ALLOWED_ORIGINS: 'https://lawaih.zainaxes.com,https://app.lawaih.test',
  };

  const allowedPreflight = await handleIdentifyAudioApi(
    new Request('https://lawaih.zainaxes.com/api/identify/audio', {
      method: 'OPTIONS',
      headers: { Origin: 'https://lawaih.zainaxes.com' },
    }),
    baseEnv
  );
  assert.equal(allowedPreflight.status, 204);
  assert.equal(
    allowedPreflight.headers.get('Access-Control-Allow-Origin'),
    'https://lawaih.zainaxes.com'
  );

  const disallowedPreflight = await handleIdentifyAudioApi(
    new Request('https://lawaih.zainaxes.com/api/identify/audio', {
      method: 'OPTIONS',
      headers: { Origin: 'https://evil.attacker.example' },
    }),
    baseEnv
  );
  assert.equal(disallowedPreflight.headers.get('Access-Control-Allow-Origin'), null);

  const oversized = new Uint8Array(MAX_IDENTIFY_AUDIO_BYTES + 1024);
  const res413 = await handleIdentifyAudioApi(
    makeMultipartAudioRequest(oversized, 'ecosystem', { 'CF-Connecting-IP': '198.51.100.1' }),
    baseEnv,
    { skipRateLimit: true }
  );
  assert.equal(res413.status, 413);

  const smallClip = new Uint8Array(2048);
  const resShortWords = await handleIdentifyAudioApi(
    makeMultipartAudioRequest(smallClip, 'ecosystem'),
    baseEnv,
    {
      skipRateLimit: true,
      transcribeOverride: async () => ({
        transcript: 'hello umm',
        detectedLanguage: 'en',
        noSpeechProb: 0.1,
        provider: 'groq',
      }),
    }
  );
  assert.equal(resShortWords.status, 200);
  assert.deepEqual(await resShortWords.json(), { status: 'no_speech' });

  const resHighNoSpeech = await handleIdentifyAudioApi(
    makeMultipartAudioRequest(smallClip, 'ecosystem'),
    baseEnv,
    {
      skipRateLimit: true,
      transcribeOverride: async () => ({
        transcript: 'some background static noise words here',
        detectedLanguage: 'en',
        noSpeechProb: 0.89,
        provider: 'groq',
      }),
    }
  );
  assert.deepEqual(await resHighNoSpeech.json(), { status: 'no_speech' });

  let workersAiCalled = false;
  const envWithAi: IdentifyWorkerEnv = {
    ...baseEnv,
    AI: {
      run: async (_model, input) => {
        workersAiCalled = true;
        assert.equal(input.language, 'ar');
        return {
          text: 'قل هو الله احد الله الصمد',
          language: 'arabic',
          no_speech_prob: 0.05,
        };
      },
    },
  };
  const boostRes = await handleIdentifyAudioApi(
    makeMultipartAudioRequest(smallClip, 'quran_cloud_boost'),
    envWithAi,
    {
      skipRateLimit: true,
      quranIndexOverride: realQuranIndex,
    }
  );
  assert.equal(boostRes.status, 200);
  assert.equal(workersAiCalled, true);
  const boostJson = (await boostRes.json()) as Record<string, unknown>;
  assert.equal(boostJson.status, 'quran_locked');
  assert.equal(boostJson.surah, 112);
  assert.ok(boostJson.ayah === 1 || boostJson.ayah === 2);

  const rlIp = '198.51.100.77';
  for (let i = 1; i <= IDENTIFY_RATE_LIMIT_MAX_PER_MIN; i += 1) {
    const r = await handleIdentifyAudioApi(
      makeMultipartAudioRequest(smallClip, 'ecosystem', { 'CF-Connecting-IP': rlIp }),
      baseEnv,
      {
        transcribeOverride: async () => ({
          transcript: 'a',
          detectedLanguage: 'en',
          noSpeechProb: 0.9,
          provider: 'groq',
        }),
      }
    );
    assert.equal(r.status, 200);
  }
  const r16 = await handleIdentifyAudioApi(
    makeMultipartAudioRequest(smallClip, 'ecosystem', { 'CF-Connecting-IP': rlIp }),
    baseEnv,
    {
      transcribeOverride: async () => ({
        transcript: 'a',
        detectedLanguage: 'en',
        noSpeechProb: 0.9,
        provider: 'groq',
      }),
    }
  );
  assert.equal(r16.status, 429);
});

test('Client tier2LawaihMatcher handles AbortController cancellation, lawaih_track, not_in_ecosystem, and Phase 2->3 scope lock', async () => {
  const wav = new Blob([new Uint8Array(1024)], { type: 'audio/wav' });

  const ac = new AbortController();
  ac.abort();
  let fetchCalled = false;
  const abortedRes = await runTier2LawaihMatch(wav, 'ecosystem', {
    signal: ac.signal,
    fetchImpl: async () => {
      fetchCalled = true;
      return new Response('{}', { status: 200 });
    },
  });
  assert.equal(fetchCalled, false);
  assert.equal(abortedRes.kind, 'error');
  if (abortedRes.kind === 'error') {
    assert.equal(abortedRes.code, 'aborted');
  }

  const trackRes = await runTier2LawaihMatch(wav, 'ecosystem', {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          status: 'lawaih_track',
          track: {
            id: 'track-uuid-123',
            title: 'Faslon Ko Takalluf Hai Humse Agar',
            scholar_name: 'Qari Waheed Zafar Qasmi',
            category: 'naat',
            cover_url: 'https://cdn.lawaih.zainaxes.com/art.webp',
            matched_ms: 134000,
            confidence: 0.88,
          },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(trackRes.matched, true);
  assert.equal(trackRes.kind, 'lawaih_track');
  if (trackRes.kind === 'lawaih_track') {
    assert.equal(trackRes.track.id, 'track-uuid-123');
    assert.equal(trackRes.track.matched_ms, 134000);
  }

  const notInEco = await runTier2LawaihMatch(wav, 'ecosystem', {
    fetchImpl: async () =>
      new Response(
        JSON.stringify({
          status: 'not_in_ecosystem',
          transcript: 'Some rare local bayan clip',
          detected_language: 'ur',
          cleaned_query: 'rare local bayan clip',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      ),
  });
  assert.equal(notInEco.matched, false);
  assert.equal(notInEco.kind, 'not_in_ecosystem');
  if (notInEco.kind === 'not_in_ecosystem') {
    const stub = await runTier3InternetFallback({
      transcript: notInEco.transcript,
      detected_language: notInEco.detected_language,
      cleaned_query: notInEco.cleaned_query,
    });
    assert.deepEqual(stub, { tier: 3, matched: false, reason: 'not_implemented_phase_3' });
  }

  const dirs = [
    path.join(ROOT, 'src/modules/tadabbur/identify'),
    path.join(ROOT, 'worker/src/identify'),
  ];
  const walk = (dir: string): string[] => {
    const out: string[] = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) out.push(...walk(full));
      else if (entry.name.endsWith('.ts') || entry.name.endsWith('.tsx')) out.push(full);
    }
    return out;
  };
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      const src = fs.readFileSync(file, 'utf8');
      assert.ok(!src.includes('window.open('), `Forbidden Phase 3 window.open() in ${file}`);
      assert.ok(!src.includes('missing_catalog_requests'), `Forbidden Phase 3 table in ${file}`);
      assert.ok(!src.includes('youtube.com/results'), `Forbidden Phase 3 YouTube search URL in ${file}`);
      assert.ok(!src.includes('google.com/search'), `Forbidden Phase 3 Google search URL in ${file}`);
      assert.ok(!src.includes('@capacitor/browser'), `Forbidden Phase 3 Capacitor browser in ${file}`);
      assert.ok(!src.includes('@tauri-apps/plugin-opener'), `Forbidden Phase 3 Tauri opener in ${file}`);
    }
  }
});
