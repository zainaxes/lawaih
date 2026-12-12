/**
 * Taffarus Unified Audio Identifier — Cloudflare Worker Endpoint (`POST /api/identify/audio`)
 *
 * Safeguards & Pipeline:
 *  1. Strict `TADABBUR_ALLOWED_ORIGINS` CORS (never wildcard with credentials).
 *  2. Streaming payload limit: `> 512 KB` audio (`<= 2 MB` envelope) rejected with `HTTP 413`
 *     BEFORE buffering full multipart data (blocks chunked memory spikes).
 *  3. Strict audio MIME allowlist (`audio/webm`, `audio/ogg`, `audio/mp4`, `audio/mpeg`,
 *     `audio/wav`, `audio/aac`), rejecting invalid types with `HTTP 415`.
 *  4. Distributed KV (`SEARCH_KV`) + isolate rate limit: `10 req/min` AND `60 req/day`
 *     per user/IP (`HTTP 429` with `Retry-After`).
 *  5. Primary STT: Groq `whisper-large-v3-turbo` (`temperature: 0`, `verbose_json`, 6s timeout).
 *     Automatic fallback on `429` / error / `> 6s` timeout: Cloudflare Workers AI
 *     (`@cf/openai/whisper-large-v3-turbo`, falling back to `@cf/openai/whisper`).
 *  6. Early `no_speech` guard (`< 3` meaningful words or `no_speech_prob > 0.75`) skips DB calls.
 *  7. Dual Matching (Path A Noisy Quran Corpus + Path B Taffarus Ecosystem Catalog).
 */

import {
  buildTadabburCorsHeaders,
  handleTadabburPreflight,
} from '../../../src/worker/tadabbur/cors';
import { getClientIp } from '../../rateLimit.js';
import {
  runDualIdentifyMatch,
  type IdentifyWorkerEnv,
  type IdentifyWorkerMode,
} from './matcher';
import { countMeaningfulWords } from './normalize';
import type { QuranCorpusIndex } from './quranMatcher';

export const MAX_IDENTIFY_AUDIO_BYTES = 512 * 1024; // 512 KB hard cap (strictly <= 2 MB)
const MAX_MULTIPART_ENVELOPE_BYTES = MAX_IDENTIFY_AUDIO_BYTES + 24 * 1024;
export const IDENTIFY_RATE_LIMIT_MAX_PER_MIN = 10;
export const IDENTIFY_RATE_LIMIT_MAX_PER_DAY = 60;
const GROQ_TIMEOUT_MS = 6000;
const NO_SPEECH_PROB_THRESHOLD = 0.75;
const MIN_MEANINGFUL_WORDS = 3;

export const ALLOWED_IDENTIFY_AUDIO_MIMES = new Set<string>([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/x-wav',
  'audio/wave',
  'audio/aac',
]);

// Isolate-local fallback buckets when SEARCH_KV is unbound or unavailable
const isolateMinuteCounts = new Map<string, { count: number; expiresAt: number }>();
const isolateDayCounts = new Map<string, { count: number; expiresAt: number }>();

function incrementIsolateCounter(
  map: Map<string, { count: number; expiresAt: number }>,
  key: string,
  ttlMs: number,
  nowMs: number
): number {
  if (map.size > 2000) {
    for (const [k, v] of map.entries()) {
      if (v.expiresAt <= nowMs) map.delete(k);
    }
  }
  const existing = map.get(key);
  if (!existing || existing.expiresAt <= nowMs) {
    map.set(key, { count: 1, expiresAt: nowMs + ttlMs });
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

function secondsUntilUtcMidnight(nowMs: number): number {
  const nextMidnight = new Date(nowMs);
  nextMidnight.setUTCHours(24, 0, 0, 0);
  return Math.max(60, Math.ceil((nextMidnight.getTime() - nowMs) / 1000));
}

async function deriveOptionalUserSubject(request: Request): Promise<string | null> {
  const explicitUser = String(request.headers.get('X-Lawaih-User') || '').trim();
  if (/^[0-9a-f-]{8,64}$/i.test(explicitUser)) {
    return `u:${explicitUser.toLowerCase()}`;
  }
  const authHeader = String(request.headers.get('Authorization') || '');
  if (authHeader.startsWith('Bearer ') && authHeader.length > 20) {
    try {
      const digest = await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(authHeader.slice(7).trim())
      );
      const hex = Array.from(new Uint8Array(digest).subarray(0, 12))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      return `tok:${hex}`;
    } catch {
      return null;
    }
  }
  return null;
}

async function readBoundedStreamBytes(
  request: Request,
  maxBytes: number
): Promise<{ exceeded: boolean; bytes: Uint8Array | null }> {
  if (!request.body || typeof request.body.getReader !== 'function') {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > maxBytes) return { exceeded: true, bytes: null };
    return { exceeded: false, bytes: new Uint8Array(buf) };
  }

  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        try {
          await reader.cancel();
        } catch {
          // ignore cancel errors
        }
        return { exceeded: true, bytes: null };
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore if already released
    }
  }

  const merged = new Uint8Array(totalBytes);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { exceeded: false, bytes: merged };
}

export interface SttResult {
  transcript: string;
  detectedLanguage: string;
  noSpeechProb: number;
  provider: 'groq' | 'workers-ai';
}

export interface IdentifyRouteTestHooks {
  transcribeOverride?: (
    audioBytes: Uint8Array,
    mode: IdentifyWorkerMode,
    mimeType: string
  ) => Promise<SttResult | null>;
  quranIndexOverride?: QuranCorpusIndex | null;
  skipRateLimit?: boolean;
  nowMs?: number;
}

const SECURITY_HEADERS: Record<string, string> = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
};

function respondJson(
  request: Request,
  env: IdentifyWorkerEnv,
  body: unknown,
  status = 200,
  extraHeaders: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...SECURITY_HEADERS,
      ...buildTadabburCorsHeaders(request, env as never),
      ...extraHeaders,
    },
  });
}

function normalizeLanguageIso(raw?: unknown): string {
  const s = String(raw || '').trim().toLowerCase();
  if (!s) return 'unknown';
  if (s === 'urdu' || s === 'ur') return 'ur';
  if (s === 'arabic' || s === 'ar') return 'ar';
  if (s === 'english' || s === 'en') return 'en';
  if (s === 'punjabi' || s === 'pa') return 'pa';
  if (s === 'hindi' || s === 'hi') return 'hi';
  if (s === 'persian' || s === 'farsi' || s === 'fa') return 'fa';
  if (s === 'turkish' || s === 'tr') return 'tr';
  if (s === 'indonesian' || s === 'id') return 'id';
  return s.slice(0, 8);
}

export function extractAverageNoSpeechProb(payload: Record<string, unknown> | null): number {
  if (!payload) return 0;
  if (typeof payload.no_speech_prob === 'number' && Number.isFinite(payload.no_speech_prob)) {
    return payload.no_speech_prob;
  }
  const segments = payload.segments;
  if (!Array.isArray(segments) || segments.length === 0) return 0;

  let sum = 0;
  let count = 0;
  for (const seg of segments) {
    if (
      seg &&
      typeof seg === 'object' &&
      typeof (seg as { no_speech_prob?: unknown }).no_speech_prob === 'number'
    ) {
      sum += (seg as { no_speech_prob: number }).no_speech_prob;
      count += 1;
    }
  }
  return count > 0 ? sum / count : 0;
}

async function enforceIdentifyRateLimit(
  request: Request,
  env: IdentifyWorkerEnv,
  nowMs = Date.now()
): Promise<{ allowed: true; headers: Record<string, string> } | { allowed: false; response: Response }> {
  const ip = getClientIp(request);
  const minuteBucket = Math.floor(nowMs / 60_000);
  const dayBucket = new Date(nowMs).toISOString().slice(0, 10);

  const subjects: string[] = [`ip:${ip}`];
  const userSubj = await deriveOptionalUserSubject(request);
  if (userSubj) subjects.push(userSubj);

  let minRemaining = IDENTIFY_RATE_LIMIT_MAX_PER_MIN;
  let dayRemaining = IDENTIFY_RATE_LIMIT_MAX_PER_DAY;

  for (const subj of subjects) {
    const minKey = `identify:rl:m:${subj}:${minuteBucket}`;
    const dayKey = `identify:rl:d:${subj}:${dayBucket}`;

    let minCount: number | null = null;
    let dayCount: number | null = null;

    if (env.SEARCH_KV) {
      try {
        const [rawMin, rawDay] = await Promise.all([
          env.SEARCH_KV.get(minKey),
          env.SEARCH_KV.get(dayKey),
        ]);
        minCount = (Number.parseInt(rawMin || '0', 10) || 0) + 1;
        dayCount = (Number.parseInt(rawDay || '0', 10) || 0) + 1;

        if (minCount > IDENTIFY_RATE_LIMIT_MAX_PER_MIN) {
          return {
            allowed: false,
            response: respondJson(
              request,
              env,
              { ok: false, error: 'Rate limit exceeded (10/min). Please retry shortly.' },
              429,
              {
                'Retry-After': '60',
                'X-RateLimit-Limit': String(IDENTIFY_RATE_LIMIT_MAX_PER_MIN),
                'X-RateLimit-Remaining': '0',
              }
            ),
          };
        }
        if (dayCount > IDENTIFY_RATE_LIMIT_MAX_PER_DAY) {
          return {
            allowed: false,
            response: respondJson(
              request,
              env,
              { ok: false, error: 'Daily audio identification limit reached (60/day).' },
              429,
              {
                'Retry-After': String(secondsUntilUtcMidnight(nowMs)),
                'X-RateLimit-Limit': String(IDENTIFY_RATE_LIMIT_MAX_PER_DAY),
                'X-RateLimit-Remaining': '0',
              }
            ),
          };
        }

        await Promise.all([
          env.SEARCH_KV.put(minKey, String(minCount), { expirationTtl: 120 }),
          env.SEARCH_KV.put(dayKey, String(dayCount), { expirationTtl: 90_000 }),
        ]);
      } catch {
        minCount = null;
        dayCount = null;
      }
    }

    if (minCount === null || dayCount === null) {
      minCount = incrementIsolateCounter(isolateMinuteCounts, minKey, 65_000, nowMs);
      if (minCount > IDENTIFY_RATE_LIMIT_MAX_PER_MIN) {
        return {
          allowed: false,
          response: respondJson(
            request,
            env,
            { ok: false, error: 'Rate limit exceeded (10/min). Please retry shortly.' },
            429,
            {
              'Retry-After': '60',
              'X-RateLimit-Limit': String(IDENTIFY_RATE_LIMIT_MAX_PER_MIN),
              'X-RateLimit-Remaining': '0',
            }
          ),
        };
      }
      dayCount = incrementIsolateCounter(isolateDayCounts, dayKey, 86_400_000, nowMs);
      if (dayCount > IDENTIFY_RATE_LIMIT_MAX_PER_DAY) {
        return {
          allowed: false,
          response: respondJson(
            request,
            env,
            { ok: false, error: 'Daily audio identification limit reached (60/day).' },
            429,
            {
              'Retry-After': String(secondsUntilUtcMidnight(nowMs)),
              'X-RateLimit-Limit': String(IDENTIFY_RATE_LIMIT_MAX_PER_DAY),
              'X-RateLimit-Remaining': '0',
            }
          ),
        };
      }
    }

    minRemaining = Math.min(minRemaining, Math.max(0, IDENTIFY_RATE_LIMIT_MAX_PER_MIN - minCount));
    dayRemaining = Math.min(dayRemaining, Math.max(0, IDENTIFY_RATE_LIMIT_MAX_PER_DAY - dayCount));
  }

  return {
    allowed: true,
    headers: {
      'X-RateLimit-Limit': String(IDENTIFY_RATE_LIMIT_MAX_PER_MIN),
      'X-RateLimit-Remaining': String(minRemaining),
      'X-RateLimit-Daily-Limit': String(IDENTIFY_RATE_LIMIT_MAX_PER_DAY),
      'X-RateLimit-Daily-Remaining': String(dayRemaining),
    },
  };
}

async function transcribeAudioWithFallback(
  audioBytes: Uint8Array,
  mimeType: string,
  mode: IdentifyWorkerMode,
  env: IdentifyWorkerEnv
): Promise<SttResult | null> {
  const groqKey = String(env.GROQ_API_KEY || '').trim();
  const safeMime = mimeType || 'audio/wav';
  const filename = safeMime.includes('webm')
    ? 'clip.webm'
    : safeMime.includes('ogg')
    ? 'clip.ogg'
    : safeMime.includes('mp4') || safeMime.includes('m4a')
    ? 'clip.m4a'
    : safeMime.includes('mpeg')
    ? 'clip.mp3'
    : safeMime.includes('aac')
    ? 'clip.aac'
    : 'clip.wav';

  if (groqKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), GROQ_TIMEOUT_MS);
    try {
      const formData = new FormData();
      const copy = new Uint8Array(audioBytes.byteLength);
      copy.set(audioBytes);
      formData.append('file', new Blob([copy.buffer], { type: safeMime }), filename);
      formData.append('model', 'whisper-large-v3-turbo');
      formData.append('temperature', '0');
      formData.append('response_format', 'verbose_json');
      if (mode === 'quran_cloud_boost') {
        formData.append('language', 'ar');
      }

      const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${groqKey}`,
        },
        body: formData,
        signal: controller.signal,
      });

      if (groqRes.ok) {
        const data = (await groqRes.json()) as Record<string, unknown>;
        const transcript = String(data?.text || '').trim();
        const detectedLanguage = normalizeLanguageIso(
          data?.language || (mode === 'quran_cloud_boost' ? 'ar' : 'unknown')
        );
        const noSpeechProb = extractAverageNoSpeechProb(data);
        return {
          transcript,
          detectedLanguage,
          noSpeechProb,
          provider: 'groq',
        };
      }
    } catch {
      // Timeout (> 6s) or transient error -> automatic fallback to Workers AI
    } finally {
      clearTimeout(timer);
    }
  }

  if (env.AI) {
    const audioNumberArray = Array.from(audioBytes);
    const models = ['@cf/openai/whisper-large-v3-turbo', '@cf/openai/whisper'];

    for (const model of models) {
      try {
        const input: Record<string, unknown> = {
          audio: audioNumberArray,
        };
        if (mode === 'quran_cloud_boost') {
          input.language = 'ar';
        }
        const aiRes = await env.AI.run(model, input);
        const transcript = String(aiRes?.text || '').trim();
        const detectedLanguage = normalizeLanguageIso(
          aiRes?.language ||
            aiRes?.detected_language ||
            (mode === 'quran_cloud_boost' ? 'ar' : 'unknown')
        );
        const noSpeechProb = extractAverageNoSpeechProb(aiRes);
        return {
          transcript,
          detectedLanguage,
          noSpeechProb,
          provider: 'workers-ai',
        };
      } catch {
        // Try next Workers AI model
      }
    }
  }

  return null;
}

export async function handleIdentifyAudioApi(
  request: Request,
  env: IdentifyWorkerEnv,
  testHooks?: IdentifyRouteTestHooks
): Promise<Response> {
  if (request.method === 'OPTIONS') {
    return handleTadabburPreflight(request, env as never);
  }

  if (request.method !== 'POST') {
    return respondJson(request, env, { ok: false, error: 'Method not allowed' }, 405);
  }

  let rateHeaders: Record<string, string> = {};
  if (!testHooks?.skipRateLimit) {
    const rl = await enforceIdentifyRateLimit(request, env, testHooks?.nowMs ?? Date.now());
    if (!rl.allowed) return rl.response;
    rateHeaders = rl.headers;
  }

  const rawCt = String(request.headers.get('content-type') || '');
  const reqCt = rawCt.toLowerCase();
  if (!reqCt.includes('multipart/form-data')) {
    return respondJson(
      request,
      env,
      { ok: false, error: 'Expected multipart/form-data with audio field.' },
      415,
      rateHeaders
    );
  }

  const declaredLen = Number(request.headers.get('content-length') || '0');
  if (Number.isFinite(declaredLen) && declaredLen > MAX_MULTIPART_ENVELOPE_BYTES) {
    return respondJson(
      request,
      env,
      { ok: false, error: 'Audio payload exceeds 512 KB limit.' },
      413,
      rateHeaders
    );
  }

  // Stream-cap request body BEFORE multipart parsing to block chunked OOM uploads
  const bounded = await readBoundedStreamBytes(request, MAX_MULTIPART_ENVELOPE_BYTES);
  if (bounded.exceeded || !bounded.bytes) {
    return respondJson(
      request,
      env,
      { ok: false, error: 'Audio payload exceeds 512 KB limit.' },
      413,
      rateHeaders
    );
  }

  let form: FormData;
  try {
    const copy = new Uint8Array(bounded.bytes.byteLength);
    copy.set(bounded.bytes);
    form = await new Response(copy.buffer, {
      headers: { 'content-type': rawCt },
    }).formData();
  } catch {
    return respondJson(
      request,
      env,
      { ok: false, error: 'Invalid multipart/form-data body.' },
      400,
      rateHeaders
    );
  }

  let mode: IdentifyWorkerMode = 'ecosystem';
  const rawMode = form.get('mode');
  if (rawMode !== null && rawMode !== '') {
    const normalizedMode = String(rawMode).trim();
    if (normalizedMode !== 'ecosystem' && normalizedMode !== 'quran_cloud_boost') {
      return respondJson(
        request,
        env,
        { ok: false, error: 'Invalid mode. Expected "ecosystem" or "quran_cloud_boost".' },
        400,
        rateHeaders
      );
    }
    mode = normalizedMode;
  }

  const audioField = form.get('audio') || form.get('file');
  if (!audioField || typeof audioField === 'string') {
    return respondJson(
      request,
      env,
      { ok: false, error: 'Missing audio file field.' },
      400,
      rateHeaders
    );
  }

  const mimeType = String(audioField.type || '').split(';')[0].trim().toLowerCase();
  if (!ALLOWED_IDENTIFY_AUDIO_MIMES.has(mimeType)) {
    return respondJson(
      request,
      env,
      {
        ok: false,
        error:
          'Unsupported audio media type. Allowed: audio/webm, audio/ogg, audio/mp4, audio/mpeg, audio/wav, audio/aac.',
      },
      415,
      rateHeaders
    );
  }

  const buf = await audioField.arrayBuffer();
  const audioBytes = new Uint8Array(buf);

  if (audioBytes.byteLength === 0) {
    return respondJson(
      request,
      env,
      { ok: false, error: 'Empty audio payload.' },
      400,
      rateHeaders
    );
  }

  if (audioBytes.byteLength > MAX_IDENTIFY_AUDIO_BYTES) {
    return respondJson(
      request,
      env,
      { ok: false, error: 'Audio payload exceeds 512 KB limit.' },
      413,
      rateHeaders
    );
  }

  const stt = testHooks?.transcribeOverride
    ? await testHooks.transcribeOverride(audioBytes, mode, mimeType)
    : await transcribeAudioWithFallback(audioBytes, mimeType, mode, env);

  if (!stt) {
    return respondJson(
      request,
      env,
      { ok: false, error: 'Audio transcription service temporarily unavailable.' },
      502,
      rateHeaders
    );
  }

  const wordCount = countMeaningfulWords(stt.transcript);
  if (wordCount < MIN_MEANINGFUL_WORDS || stt.noSpeechProb > NO_SPEECH_PROB_THRESHOLD) {
    return respondJson(request, env, { status: 'no_speech' }, 200, rateHeaders);
  }

  const reqOrigin = (() => {
    try {
      return new URL(request.url).origin;
    } catch {
      return 'https://tafarrus.com';
    }
  })();

  const outcome = await runDualIdentifyMatch({
    env,
    mode,
    transcript: stt.transcript,
    detectedLanguage: stt.detectedLanguage,
    originUrl: reqOrigin,
    quranIndexOverride: testHooks?.quranIndexOverride,
  });

  return respondJson(request, env, outcome, 200, rateHeaders);
}
