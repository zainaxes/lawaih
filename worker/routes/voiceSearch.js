/**
 * Taffarus $0 Studio-Grade Multilingual Voice Search
 *
 * Route: POST /api/search/voice
 * Accepts multipart/form-data (`file` or `audio`) or raw audio binary (<= 2 MB)
 * Primary: Groq `whisper-large-v3-turbo` with Islamic vocabulary prompt hint
 * Fallback: Cloudflare Workers AI `@cf/openai/whisper-large-v3-turbo`
 */

import { v1Json } from '../authMiddleware.js';

const MAX_VOICE_BYTES = 2 * 1024 * 1024; // 2 MB cap
const ISLAMIC_PROMPT_HINT =
  'Surah, Quran, Mishary, Al-Hussary, Al-Minshawi, Abdul Basit, Naat, Bayan, Owais Raza Qadri, Mufti Akmal, Mufti Qasim Attari, Madinah, Fatihah, Yaseen, Kahf, Mulk, Rahman';

export async function handleVoiceSearchApi(request, env) {
  if (request.method !== 'POST') {
    return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
  }

  let audioBytes;
  let mimeType = 'audio/webm';
  let filename = 'voice.webm';

  const reqCt = (request.headers.get('content-type') || '').toLowerCase();
  if (reqCt.includes('multipart/form-data')) {
    const form = await request.formData();
    const file = form.get('file') || form.get('audio');
    if (!file || typeof file === 'string') {
      return v1Json(request, { ok: false, error: 'Missing audio file' }, 400);
    }
    mimeType = (file.type || 'audio/webm').split(';')[0].trim().toLowerCase();
    filename = file.name || (mimeType.includes('mp4') ? 'voice.m4a' : mimeType.includes('ogg') ? 'voice.ogg' : mimeType.includes('wav') ? 'voice.wav' : 'voice.webm');
    audioBytes = await file.arrayBuffer();
  } else {
    mimeType = (reqCt.split(';')[0].trim() || 'audio/webm').toLowerCase();
    filename = mimeType.includes('mp4') ? 'voice.m4a' : mimeType.includes('ogg') ? 'voice.ogg' : mimeType.includes('wav') ? 'voice.wav' : 'voice.webm';
    audioBytes = await request.arrayBuffer();
  }

  if (!audioBytes || audioBytes.byteLength === 0 || audioBytes.byteLength > MAX_VOICE_BYTES) {
    return v1Json(request, { ok: false, error: 'Audio must be between 1 byte and 2 MB' }, 413);
  }

  // 1. Primary: Groq whisper-large-v3-turbo (free tier)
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
          return new Response(
            JSON.stringify({ ok: true, transcript, language: lang, provider: 'groq' }),
            {
              status: 200,
              headers: {
                'Content-Type': 'application/json; charset=utf-8',
                'Access-Control-Allow-Origin': '*',
                'Cache-Control': 'no-store',
              },
            }
          );
        }
      }
    } catch {
      // Fall through to Cloudflare Workers AI fallback
    }
  }

  // 2. Fallback: Cloudflare Workers AI @cf/openai/whisper-large-v3-turbo
  if (env?.AI) {
    try {
      const aiRes = await env.AI.run('@cf/openai/whisper-large-v3-turbo', {
        audio: Array.from(new Uint8Array(audioBytes)),
        initial_prompt: ISLAMIC_PROMPT_HINT,
      });
      const transcript = String(aiRes?.text || '').trim();
      const lang = String(aiRes?.language || aiRes?.detected_language || 'en').slice(0, 8).toLowerCase();
      if (transcript) {
        return new Response(
          JSON.stringify({ ok: true, transcript, language: lang, provider: 'workers-ai' }),
          {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Access-Control-Allow-Origin': '*',
              'Cache-Control': 'no-store',
            },
          }
        );
      }
    } catch {
      // Fallback failed
    }
  }

  return v1Json(request, { ok: false, error: 'Could not transcribe voice search audio' }, 502);
}
