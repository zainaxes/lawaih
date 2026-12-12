/**
 * Taffarus $0 Studio-Grade Multilingual Voice Search
 *
 * Route: POST /api/search/voice
 * Security Hardening (AUD-SEC-002):
 *  1. Requires authenticated Supabase Bearer JWT verified server-side (`requireAuth`).
 *  2. Distributed KV (`SEARCH_KV`) + isolate fallback rate limiting:
 *     - Max 10 requests / minute AND 60 requests / day per user_id AND per CF-Connecting-IP.
 *  3. Strict payload & MIME guards BEFORE buffering full body:
 *     - Rejects `Content-Length > 2 MB` with `413 Payload Too Large`.
 *     - Enforces a streaming byte counter over `request.body` to cap chunked uploads.
 *     - Allows only strict audio MIME types (`audio/webm`, `audio/ogg`, `audio/mp4`,
 *       `audio/mpeg`, `audio/wav`, `audio/aac`), rejecting others with `415 Unsupported Media Type`.
 *  4. Authenticated CORS headers via `buildAuthHeaders` / `v1Json` (never wildcard `*`).
 *
 * Primary STT: Groq `whisper-large-v3-turbo` with Islamic vocabulary prompt hint.
 * Fallback STT: Cloudflare Workers AI `@cf/openai/whisper-large-v3-turbo`.
 */

import {
  buildAuthHeaders,
  handleV1Preflight,
  requireAuth,
  v1Json,
} from '../authMiddleware.js';
import { getClientIp } from '../rateLimit.js';

export const MAX_VOICE_BYTES = 2 * 1024 * 1024; // 2,097,152 bytes hard audio cap
const MAX_VOICE_MULTIPART_OVERHEAD_BYTES = 64 * 1024;
export const VOICE_RATE_LIMIT_PER_MIN = 10;
export const VOICE_RATE_LIMIT_PER_DAY = 60;

export const ALLOWED_VOICE_AUDIO_MIMES = new Set([
  'audio/webm',
  'audio/ogg',
  'audio/mp4',
  'audio/mpeg',
  'audio/wav',
  'audio/aac',
]);

const ISLAMIC_PROMPT_HINT =
  'Surah, Quran, Mishary, Al-Hussary, Al-Minshawi, Abdul Basit, Naat, Bayan, Owais Raza Qadri, Mufti Akmal, Mufti Qasim Attari, Madinah, Fatihah, Yaseen, Kahf, Mulk, Rahman';

// Isolate-local fallback buckets when SEARCH_KV is unavailable or transiently unreachable
const isolateMinuteCounts = new Map();
const isolateDayCounts = new Map();

function pruneMapIfLarge(map, maxEntries = 2000) {
  if (map.size <= maxEntries) return;
  const now = Date.now();
  for (const [k, entry] of map.entries()) {
    if (entry.expiresAt <= now) map.delete(k);
  }
  if (map.size > maxEntries) {
    const excess = map.size - Math.floor(maxEntries * 0.75);
    let removed = 0;
    for (const k of map.keys()) {
      map.delete(k);
      removed += 1;
      if (removed >= excess) break;
    }
  }
}

function incrementIsolateCounter(map, key, ttlMs, nowMs) {
  pruneMapIfLarge(map);
  const existing = map.get(key);
  if (!existing || existing.expiresAt <= nowMs) {
    const next = { count: 1, expiresAt: nowMs + ttlMs };
    map.set(key, next);
    return 1;
  }
  existing.count += 1;
  return existing.count;
}

function secondsUntilUtcMidnight(nowMs) {
  const nextMidnight = new Date(nowMs);
  nextMidnight.setUTCHours(24, 0, 0, 0);
  return Math.max(60, Math.ceil((nextMidnight.getTime() - nowMs) / 1000));
}

export function normalizeAudioMime(rawMime) {
  return String(rawMime || '')
    .split(';')[0]
    .trim()
    .toLowerCase();
}

export function extensionForAudioMime(mime) {
  switch (mime) {
    case 'audio/mp4':
      return 'voice.m4a';
    case 'audio/ogg':
      return 'voice.ogg';
    case 'audio/mpeg':
      return 'voice.mp3';
    case 'audio/wav':
      return 'voice.wav';
    case 'audio/aac':
      return 'voice.aac';
    default:
      return 'voice.webm';
  }
}

/**
 * Streams a Request body while enforcing a hard byte ceiling BEFORE buffering all data.
 * Prevents chunked-transfer memory exhaustion attacks that omit `Content-Length`.
 */
export async function readBoundedBodyBytes(request, maxBytes) {
  if (!request?.body || typeof request.body.getReader !== 'function') {
    const buf = await request.arrayBuffer();
    if (buf.byteLength > maxBytes) {
      return { exceeded: true, bytes: null };
    }
    return { exceeded: false, bytes: new Uint8Array(buf) };
  }

  const reader = request.body.getReader();
  const chunks = [];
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
          // ignore stream cancel errors
        }
        return { exceeded: true, bytes: null };
      }
      chunks.push(value);
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {
      // ignore if already released/closed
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

/**
 * Enforces distributed per-user AND per-IP minute + daily rate limits via Cloudflare KV
 * (`env.SEARCH_KV`) with an isolate-local fallback when KV is unbound or fails.
 */
export async function enforceVoiceSearchRateLimit(request, env, userId, nowMs = Date.now()) {
  const ip = getClientIp(request);
  const minuteBucket = Math.floor(nowMs / 60_000);
  const dayBucket = new Date(nowMs).toISOString().slice(0, 10); // YYYY-MM-DD UTC

  const subjects = [];
  if (userId) subjects.push(`u:${userId}`);
  subjects.push(`ip:${ip}`);

  const kv = env?.SEARCH_KV;
  let minRemaining = VOICE_RATE_LIMIT_PER_MIN;
  let dayRemaining = VOICE_RATE_LIMIT_PER_DAY;

  for (const subj of subjects) {
    const minKey = `voice:rl:m:${subj}:${minuteBucket}`;
    const dayKey = `voice:rl:d:${subj}:${dayBucket}`;

    let minCount = null;
    let dayCount = null;

    if (kv && typeof kv.get === 'function' && typeof kv.put === 'function') {
      try {
        const [rawMin, rawDay] = await Promise.all([kv.get(minKey), kv.get(dayKey)]);
        minCount = (Number.parseInt(rawMin || '0', 10) || 0) + 1;
        dayCount = (Number.parseInt(rawDay || '0', 10) || 0) + 1;

        if (minCount > VOICE_RATE_LIMIT_PER_MIN) {
          return {
            allowed: false,
            retryAfterSec: 60,
            limit: VOICE_RATE_LIMIT_PER_MIN,
            window: 'minute',
          };
        }
        if (dayCount > VOICE_RATE_LIMIT_PER_DAY) {
          return {
            allowed: false,
            retryAfterSec: secondsUntilUtcMidnight(nowMs),
            limit: VOICE_RATE_LIMIT_PER_DAY,
            window: 'day',
          };
        }

        await Promise.all([
          kv.put(minKey, String(minCount), { expirationTtl: 120 }),
          kv.put(dayKey, String(dayCount), { expirationTtl: 90_000 }),
        ]);
      } catch {
        minCount = null;
        dayCount = null;
      }
    }

    if (minCount === null || dayCount === null) {
      minCount = incrementIsolateCounter(isolateMinuteCounts, minKey, 65_000, nowMs);
      if (minCount > VOICE_RATE_LIMIT_PER_MIN) {
        return {
          allowed: false,
          retryAfterSec: 60,
          limit: VOICE_RATE_LIMIT_PER_MIN,
          window: 'minute',
        };
      }
      dayCount = incrementIsolateCounter(isolateDayCounts, dayKey, 86_400_000, nowMs);
      if (dayCount > VOICE_RATE_LIMIT_PER_DAY) {
        return {
          allowed: false,
          retryAfterSec: secondsUntilUtcMidnight(nowMs),
          limit: VOICE_RATE_LIMIT_PER_DAY,
          window: 'day',
        };
      }
    }

    minRemaining = Math.min(minRemaining, Math.max(0, VOICE_RATE_LIMIT_PER_MIN - minCount));
    dayRemaining = Math.min(dayRemaining, Math.max(0, VOICE_RATE_LIMIT_PER_DAY - dayCount));
  }

  return {
    allowed: true,
    headers: {
      'X-RateLimit-Limit': String(VOICE_RATE_LIMIT_PER_MIN),
      'X-RateLimit-Remaining': String(minRemaining),
      'X-RateLimit-Daily-Limit': String(VOICE_RATE_LIMIT_PER_DAY),
      'X-RateLimit-Daily-Remaining': String(dayRemaining),
    },
  };
}

function authJson(request, payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: buildAuthHeaders(request, extraHeaders),
  });
}

export async function handleVoiceSearchApi(request, env, testHooks = null) {
  if (request.method === 'OPTIONS') {
    return handleV1Preflight(request);
  }

  if (request.method !== 'POST') {
    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  // 1. Strict server-side Supabase JWT authentication
  const auth = testHooks?.authOverride
    ? await testHooks.authOverride(request, env)
    : await requireAuth(request, env);
  if (!auth?.ok) {
    return auth?.response || v1Json(request, { ok: false, error: 'Unauthorized' }, 401);
  }

  // 2. Distributed KV + isolate rate limiting (10/min AND 60/day per user_id & per IP)
  let rateHeaders = {};
  if (!testHooks?.skipRateLimit) {
    const rl = await enforceVoiceSearchRateLimit(
      request,
      env,
      auth.user?.id,
      testHooks?.nowMs ?? Date.now()
    );
    if (!rl.allowed) {
      return authJson(
        request,
        {
          ok: false,
          error:
            rl.window === 'day'
              ? 'Daily voice search limit reached (60/day). Please try again tomorrow.'
              : 'Too many voice search requests (10/min). Please retry shortly.',
        },
        429,
        {
          'Retry-After': String(rl.retryAfterSec),
          'X-RateLimit-Limit': String(rl.limit),
          'X-RateLimit-Remaining': '0',
        }
      );
    }
    rateHeaders = rl.headers;
  }

  // 3. Pre-body Content-Type & Content-Length guards (BEFORE buffering)
  const rawCt = String(request.headers.get('content-type') || '');
  const lowerCt = rawCt.toLowerCase();
  const isMultipart = lowerCt.includes('multipart/form-data');

  if (!isMultipart) {
    const rawMime = normalizeAudioMime(rawCt);
    if (!ALLOWED_VOICE_AUDIO_MIMES.has(rawMime)) {
      return authJson(
        request,
        {
          ok: false,
          error:
            'Unsupported audio media type. Allowed: audio/webm, audio/ogg, audio/mp4, audio/mpeg, audio/wav, audio/aac.',
        },
        415,
        rateHeaders
      );
    }
  }

  const maxEnvelopeBytes = isMultipart
    ? MAX_VOICE_BYTES + MAX_VOICE_MULTIPART_OVERHEAD_BYTES
    : MAX_VOICE_BYTES;

  const declaredLenHeader = request.headers.get('content-length');
  if (declaredLenHeader !== null && declaredLenHeader !== '') {
    const declaredLen = Number(declaredLenHeader);
    if (Number.isFinite(declaredLen) && declaredLen > maxEnvelopeBytes) {
      return authJson(
        request,
        { ok: false, error: 'Audio payload exceeds 2 MB limit.' },
        413,
        rateHeaders
      );
    }
  }

  // 4. Stream body with hard byte cap (blocks chunked >2 MB attacks without OOM)
  const bounded = await readBoundedBodyBytes(request, maxEnvelopeBytes);
  if (bounded.exceeded || !bounded.bytes) {
    return authJson(
      request,
      { ok: false, error: 'Audio payload exceeds 2 MB limit.' },
      413,
      rateHeaders
    );
  }

  let audioBytes;
  let mimeType;
  let filename;

  if (isMultipart) {
    let form;
    try {
      form = await new Response(bounded.bytes, {
        headers: { 'content-type': rawCt },
      }).formData();
    } catch {
      return authJson(
        request,
        { ok: false, error: 'Invalid multipart/form-data body.' },
        400,
        rateHeaders
      );
    }

    const file = form.get('file') || form.get('audio');
    if (!file || typeof file === 'string') {
      return authJson(request, { ok: false, error: 'Missing audio file' }, 400, rateHeaders);
    }

    mimeType = normalizeAudioMime(file.type);
    if (!ALLOWED_VOICE_AUDIO_MIMES.has(mimeType)) {
      return authJson(
        request,
        {
          ok: false,
          error:
            'Unsupported audio media type. Allowed: audio/webm, audio/ogg, audio/mp4, audio/mpeg, audio/wav, audio/aac.',
        },
        415,
        rateHeaders
      );
    }

    const buf = await file.arrayBuffer();
    if (buf.byteLength === 0) {
      return authJson(request, { ok: false, error: 'Audio payload is empty.' }, 400, rateHeaders);
    }
    if (buf.byteLength > MAX_VOICE_BYTES) {
      return authJson(
        request,
        { ok: false, error: 'Audio payload exceeds 2 MB limit.' },
        413,
        rateHeaders
      );
    }

    audioBytes = buf;
    filename = file.name || extensionForAudioMime(mimeType);
  } else {
    mimeType = normalizeAudioMime(rawCt);
    if (bounded.bytes.byteLength === 0) {
      return authJson(request, { ok: false, error: 'Audio payload is empty.' }, 400, rateHeaders);
    }
    if (bounded.bytes.byteLength > MAX_VOICE_BYTES) {
      return authJson(
        request,
        { ok: false, error: 'Audio payload exceeds 2 MB limit.' },
        413,
        rateHeaders
      );
    }
    audioBytes = bounded.bytes.buffer.slice(
      bounded.bytes.byteOffset,
      bounded.bytes.byteOffset + bounded.bytes.byteLength
    );
    filename = extensionForAudioMime(mimeType);
  }

  // Test hook for unit-testing transcription pipeline without live Groq/AI calls
  if (testHooks?.transcribeOverride) {
    const mocked = await testHooks.transcribeOverride(audioBytes, mimeType, filename);
    if (mocked?.transcript) {
      return authJson(
        request,
        {
          ok: true,
          transcript: mocked.transcript,
          language: mocked.language || 'en',
          provider: mocked.provider || 'groq',
        },
        200,
        rateHeaders
      );
    }
  }

  // 5. Primary: Groq whisper-large-v3-turbo (free tier)
  const groqKey = String(env?.GROQ_API_KEY || '').trim();
  if (groqKey) {
    try {
      const formData = new FormData();
      formData.append('file', new Blob([audioBytes], { type: mimeType }), filename);
      formData.append('model', 'whisper-large-v3-turbo');
      formData.append('response_format', 'verbose_json');
      formData.append('prompt', ISLAMIC_PROMPT_HINT);

      const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${groqKey}` },
        body: formData,
      });

      if (groqRes.ok) {
        const data = await groqRes.json();
        const transcript = String(data?.text || '').trim();
        const lang = String(data?.language || 'en').slice(0, 8).toLowerCase();
        if (transcript) {
          return authJson(
            request,
            { ok: true, transcript, language: lang, provider: 'groq' },
            200,
            rateHeaders
          );
        }
      }
    } catch {
      // Fall through to Cloudflare Workers AI fallback
    }
  }

  // 6. Fallback: Cloudflare Workers AI @cf/openai/whisper-large-v3-turbo
  if (env?.AI) {
    try {
      const aiRes = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
        audio: Array.from(new Uint8Array(audioBytes)),
        initial_prompt: ISLAMIC_PROMPT_HINT,
      });
      const transcript = String(aiRes?.text || '').trim();
      const lang = String(aiRes?.language || aiRes?.detected_language || 'en').slice(0, 8).toLowerCase();
      if (transcript) {
        return authJson(
          request,
          { ok: true, transcript, language: lang, provider: 'workers-ai' },
          200,
          rateHeaders
        );
      }
    } catch {
      // Fallback failed
    }
  }

  return authJson(
    request,
    { ok: false, error: 'Could not transcribe voice search audio' },
    502,
    rateHeaders
  );
}
