/**
 * Lawaih Unified Audio Identifier — Cloudflare Worker Endpoint (`POST /api/identify/audio`)
 *
 * Safeguards & Pipeline:
 *  1. Strict `TADABBUR_ALLOWED_ORIGINS` CORS (never wildcard with credentials).
 *  2. Hard payload limit: `> 512 KB` rejected immediately with `HTTP 413`.
 *  3. Per-IP rate limit: `15 req/min` via KV (`SEARCH_KV`) + isolate sliding window (`HTTP 429`).
 *  4. Primary STT: Groq `whisper-large-v3-turbo` (`temperature: 0`, `verbose_json`, 6s timeout).
 *     Automatic fallback on `429` / error / `> 6s` timeout: Cloudflare Workers AI
 *     (`@cf/openai/whisper-large-v3-turbo`, falling back to `@cf/openai/whisper`).
 *  5. Early `no_speech` guard (`< 3` meaningful words or `no_speech_prob > 0.75`) skips DB calls.
 *  6. Dual Matching (Path A Noisy Quran Corpus + Path B Lawaih Ecosystem Catalog).
 */

import {
  buildTadabburCorsHeaders,
  handleTadabburPreflight,
} from '../../../src/worker/tadabbur/cors';
import { checkRateLimit, getClientIp } from '../../rateLimit.js';
import {
  runDualIdentifyMatch,
  type IdentifyWorkerEnv,
  type IdentifyWorkerMode,
} from './matcher';
import { countMeaningfulWords } from './normalize';
import type { QuranCorpusIndex } from './quranMatcher';

export const MAX_IDENTIFY_AUDIO_BYTES = 512 * 1024; // 512 KB hard cap
const MAX_MULTIPART_ENVELOPE_BYTES = MAX_IDENTIFY_AUDIO_BYTES + 24 * 1024;
export const IDENTIFY_RATE_LIMIT_MAX_PER_MIN = 15;
const GROQ_TIMEOUT_MS = 6000;
const NO_SPEECH_PROB_THRESHOLD = 0.75;
const MIN_MEANINGFUL_WORDS = 3;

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
  env: IdentifyWorkerEnv
): Promise<{ allowed: true; headers: Record<string, string> } | { allowed: false; response: Response }> {
  const isolateRl = checkRateLimit(request, {
    bucket: 'identify_audio',
    maxRequests: IDENTIFY_RATE_LIMIT_MAX_PER_MIN,
    windowMs: 60_000,
  });

  if (!isolateRl.allowed) {
    const headers = new Headers(isolateRl.response.headers);
    Object.entries(buildTadabburCorsHeaders(request, env as never)).forEach(([k, v]) =>
      headers.set(k, v)
    );
    return {
      allowed: false,
      response: new Response(isolateRl.response.body, {
        status: 429,
        headers,
      }),
    };
  }

  if (env.SEARCH_KV) {
    try {
      const ip = getClientIp(request);
      const minuteBucket = Math.floor(Date.now() / 60_000);
      const kvKey = `identify:rl:${ip}:${minuteBucket}`;
      const existingRaw = await env.SEARCH_KV.get(kvKey);
      const count = (Number.parseInt(existingRaw || '0', 10) || 0) + 1;
      if (count > IDENTIFY_RATE_LIMIT_MAX_PER_MIN) {
        return {
          allowed: false,
          response: respondJson(
            request,
            env,
            { ok: false, error: 'Rate limit exceeded. Please retry shortly.' },
            429,
            {
              'Retry-After': '60',
              'X-RateLimit-Limit': String(IDENTIFY_RATE_LIMIT_MAX_PER_MIN),
              'X-RateLimit-Remaining': '0',
            }
          ),
        };
      }
      await env.SEARCH_KV.put(kvKey, String(count), { expirationTtl: 90 });
    } catch {
      // Fall back seamlessly to isolate limiter if KV is placeholder/unbound
    }
  }

  return {
    allowed: true,
    headers: isolateRl.headers || {},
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
    const rl = await enforceIdentifyRateLimit(request, env);
    if (!rl.allowed) return rl.response;
    rateHeaders = rl.headers;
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

  let audioBytes: Uint8Array | null = null;
  let mimeType = 'audio/wav';
  let mode: IdentifyWorkerMode = 'ecosystem';

  const reqCt = String(request.headers.get('content-type') || '').toLowerCase();
  if (reqCt.includes('multipart/form-data')) {
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      return respondJson(
        request,
        env,
        { ok: false, error: 'Invalid multipart/form-data body.' },
        400,
        rateHeaders
      );
    }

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

    mimeType = String(audioField.type || 'audio/wav').split(';')[0].trim().toLowerCase();
    const buf = await audioField.arrayBuffer();
    audioBytes = new Uint8Array(buf);
  } else {
    return respondJson(
      request,
      env,
      { ok: false, error: 'Expected multipart/form-data with audio field.' },
      400,
      rateHeaders
    );
  }

  if (!audioBytes || audioBytes.byteLength === 0) {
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
      return 'https://lawaih.zainaxes.com';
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
