/**
 * Taffarus v2 Lyrics & Multi-Language Translation Engine (Zero Paid Infrastructure)
 *
 * Rules & Architecture:
 *  1. Quran Majeed Strict Separation: Tracks with category `quran`/`tilawat` and surah 1..114
 *     exclusively use Quran.com API v4 (+ AlQuran.cloud Uthmani/Kanz-ul-Iman), never Whisper/LRCLIB.
 *  2. Transcribe Once -> Permanent R2 Cache (`lyrics/<trackId>/original.json`).
 *  3. Translate On-Demand -> 25-line batched JSON alignment saved permanently in R2 (`lyrics/<trackId>/trans/<lang>.json`).
 *  4. Free Tier Providers: Groq (`whisper-large-v3`, `llama-3.3-70b-versatile`, `llama-3.1-8b-instant`)
 *     with automatic fallback to Cloudflare Workers AI (`@cf/openai/whisper-large-v3-turbo`, `@cf/meta/llama-3.1-8b-instruct`).
 *  5. Atomic Concurrency Locking via Supabase RPC (`acquire_lyrics_lock` / `release_lyrics_lock`).
 */

const LYRICS_PUBLIC_CACHE_HEADER = 'public, max-age=86400';
const CHUNK_SINGLE_PASS_LIMIT_BYTES = 4 * 1024 * 1024; // 4 MB inline cap; >4MB runs async with HTTP 202
const CHUNK_TARGET_BYTES = 12 * 1024 * 1024; // 12 MB safe under Groq 25 MB limit
const TRANSLATION_BATCH_SIZE = 25;

export const SUPPORTED_LANGUAGES = Object.freeze({
  original: { code: 'original', name: 'Original', script: null, is_rtl: false, group: 'original' },
  'ur-Latn': { code: 'ur-Latn', name: 'Roman Urdu', script: 'latin', is_rtl: false, group: 'transliteration' },
  'ar-Latn': { code: 'ar-Latn', name: 'Roman Arabic', script: 'latin', is_rtl: false, group: 'transliteration' },
  // Popular 12
  ur: { code: 'ur', name: 'Urdu', script: 'urdu_nastaliq', is_rtl: true, group: 'popular' },
  en: { code: 'en', name: 'English', script: 'latin', is_rtl: false, group: 'popular' },
  ar: { code: 'ar', name: 'Arabic', script: 'arabic_naskh', is_rtl: true, group: 'popular' },
  hi: { code: 'hi', name: 'Hindi', script: 'devanagari', is_rtl: false, group: 'popular' },
  bn: { code: 'bn', name: 'Bengali', script: 'bengali', is_rtl: false, group: 'popular' },
  id: { code: 'id', name: 'Indonesian', script: 'latin', is_rtl: false, group: 'popular' },
  ms: { code: 'ms', name: 'Malay', script: 'latin', is_rtl: false, group: 'popular' },
  tr: { code: 'tr', name: 'Turkish', script: 'latin', is_rtl: false, group: 'popular' },
  fa: { code: 'fa', name: 'Persian', script: 'persian_nastaliq', is_rtl: true, group: 'popular' },
  pa: { code: 'pa', name: 'Punjabi', script: 'gurmukhi', is_rtl: false, group: 'popular' },
  fr: { code: 'fr', name: 'French', script: 'latin', is_rtl: false, group: 'popular' },
  es: { code: 'es', name: 'Spanish', script: 'latin', is_rtl: false, group: 'popular' },
  // More 19 (Total = 34 languages)
  de: { code: 'de', name: 'German', script: 'latin', is_rtl: false, group: 'more' },
  pt: { code: 'pt', name: 'Portuguese', script: 'latin', is_rtl: false, group: 'more' },
  ru: { code: 'ru', name: 'Russian', script: 'cyrillic', is_rtl: false, group: 'more' },
  sw: { code: 'sw', name: 'Swahili', script: 'latin', is_rtl: false, group: 'more' },
  ha: { code: 'ha', name: 'Hausa', script: 'latin', is_rtl: false, group: 'more' },
  so: { code: 'so', name: 'Somali', script: 'latin', is_rtl: false, group: 'more' },
  ta: { code: 'ta', name: 'Tamil', script: 'tamil', is_rtl: false, group: 'more' },
  te: { code: 'te', name: 'Telugu', script: 'telugu', is_rtl: false, group: 'more' },
  ml: { code: 'ml', name: 'Malayalam', script: 'malayalam', is_rtl: false, group: 'more' },
  gu: { code: 'gu', name: 'Gujarati', script: 'gujarati', is_rtl: false, group: 'more' },
  mr: { code: 'mr', name: 'Marathi', script: 'devanagari', is_rtl: false, group: 'more' },
  ps: { code: 'ps', name: 'Pashto', script: 'arabic_naskh', is_rtl: true, group: 'more' },
  sd: { code: 'sd', name: 'Sindhi', script: 'arabic_naskh', is_rtl: true, group: 'more' },
  ku: { code: 'ku', name: 'Kurdish', script: 'arabic_naskh', is_rtl: true, group: 'more' },
  az: { code: 'az', name: 'Azerbaijani', script: 'latin', is_rtl: false, group: 'more' },
  uz: { code: 'uz', name: 'Uzbek', script: 'latin', is_rtl: false, group: 'more' },
  bs: { code: 'bs', name: 'Bosnian', script: 'latin', is_rtl: false, group: 'more' },
  sq: { code: 'sq', name: 'Albanian', script: 'latin', is_rtl: false, group: 'more' },
  zh: { code: 'zh', name: 'Chinese', script: 'cjk', is_rtl: false, group: 'more' },
  it: { code: 'it', name: 'Italian', script: 'latin', is_rtl: false, group: 'more' },
});

const URDU_SPECIFIC_CHAR_RE = /[\u0679\u0688\u0691\u06BA\u06BE\u06C1\u06D2]/;
const PERSO_ARABIC_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;
const DEVANAGARI_RE = /[\u0900-\u097F]/;
const BENGALI_RE = /[\u0980-\u09FF]/;

const HALLUCINATION_PHRASES = [
  'thanks for watching',
  'thank you for watching',
  'subscribe to',
  'like and subscribe',
  'subtitles by',
  'transcribed by',
  'amara.org',
  'mbc.net',
  'www.',
  'http://',
  'https://',
  'موسیقی',
  '[music]',
  '(music)',
];

function makeHeaders(deps, extra = {}) {
  return {
    'Content-Type': 'application/json; charset=utf-8',
    ...(deps.securityHeaders || {}),
    ...(deps.corsHeaders || {}),
    ...extra,
  };
}

function makeJsonResponse(deps, data, status = 200, cacheControl = 'no-store', extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: makeHeaders(deps, {
      'Cache-Control': cacheControl,
      ...extraHeaders,
    }),
  });
}

function normalizeLanguageTag(raw) {
  const s = String(raw || '').trim();
  if (!s) return 'original';
  if (Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGES, s)) {
    return s;
  }
  const lower = s.toLowerCase();
  if (lower === 'ur-latn') return 'ur-Latn';
  if (lower === 'ar-latn') return 'ar-Latn';
  if (Object.prototype.hasOwnProperty.call(SUPPORTED_LANGUAGES, lower)) {
    return lower;
  }
  return null;
}

function mapWhisperLanguageToIso(rawLang) {
  const s = String(rawLang || '').trim().toLowerCase();
  if (!s) return '';
  if (s === 'urdu' || s === 'ur') return 'ur';
  if (s === 'arabic' || s === 'ar') return 'ar';
  if (s === 'english' || s === 'en') return 'en';
  if (s === 'hindi' || s === 'hi') return 'hi';
  if (s === 'persian' || s === 'farsi' || s === 'fa') return 'fa';
  if (s === 'punjabi' || s === 'pa') return 'pa';
  if (s === 'bengali' || s === 'bn') return 'bn';
  if (s === 'turkish' || s === 'tr') return 'tr';
  if (s === 'indonesian' || s === 'id') return 'id';
  if (s === 'malay' || s === 'ms') return 'ms';
  if (s === 'pashto' || s === 'ps') return 'ps';
  if (s === 'sindhi' || s === 'sd') return 'sd';
  if (s === 'french' || s === 'fr') return 'fr';
  if (s === 'spanish' || s === 'es') return 'es';
  if (s.length === 2) return s;
  return '';
}

function detectScriptAndLang(text, whisperLang) {
  const sample = String(text || '');
  const iso = mapWhisperLanguageToIso(whisperLang);

  if (URDU_SPECIFIC_CHAR_RE.test(sample) || (PERSO_ARABIC_RE.test(sample) && iso === 'ur')) {
    return { language: 'ur', script: 'urdu_nastaliq', is_rtl: true };
  }
  if (PERSO_ARABIC_RE.test(sample)) {
    if (iso === 'fa') return { language: 'fa', script: 'persian_nastaliq', is_rtl: true };
    if (iso === 'ps' || iso === 'sd' || iso === 'ku') {
      return { language: iso, script: 'arabic_naskh', is_rtl: true };
    }
    return { language: 'ar', script: 'arabic_naskh', is_rtl: true };
  }
  if (DEVANAGARI_RE.test(sample)) {
    return { language: iso || 'hi', script: 'devanagari', is_rtl: false };
  }
  if (BENGALI_RE.test(sample)) {
    return { language: iso || 'bn', script: 'bengali', is_rtl: false };
  }
  const resolvedLang = iso && SUPPORTED_LANGUAGES[iso] ? iso : 'en';
  const info = SUPPORTED_LANGUAGES[resolvedLang] || SUPPORTED_LANGUAGES.en;
  return { language: resolvedLang, script: info.script || 'latin', is_rtl: Boolean(info.is_rtl) };
}

function detectExpectedWhisperHint(trackRow, title, category, scholar) {
  const combined = `${title || ''} ${category || ''} ${scholar || ''} ${trackRow?.album_or_collection || ''}`.toLowerCase();
  const explicitlyEnglish =
    /\b(english|vocals?\s+only)\b/i.test(combined) &&
    !/\b(urdu|naat|hamd|manqabat|qadri|razavi|owais)\b/i.test(combined);

  if (explicitlyEnglish) {
    return { languageHint: 'en', promptHint: undefined };
  }

  const clearlyUrdu =
    /\b(naat|hamd|manqabat|kalam|urdu|owais|raza\s*qadri|razavi|saifullah|madina|madani|aaqa|nabi|mustafa)\b/i.test(
      combined
    ) ||
    URDU_SPECIFIC_CHAR_RE.test(combined) ||
    String(trackRow?.audio_320k_url || trackRow?.audio_64k_url || '').includes('naataudio.com');

  if (clearlyUrdu) {
    // Explicit language='ur' ensures Nastaleeq Perso-Arabic output (never Devanagari)
    // while omitting free-form phrase prompts prevents Whisper vocal prompt-echo loops.
    return { languageHint: 'ur', promptHint: undefined };
  }

  const clearlyArabic =
    /\b(qasidah|burdah|azkar|dhikr|dua|talaal|arabic)\b/i.test(combined) ||
    (PERSO_ARABIC_RE.test(combined) && !URDU_SPECIFIC_CHAR_RE.test(combined));

  if (clearlyArabic) {
    return { languageHint: 'ar', promptHint: undefined };
  }

  return { languageHint: undefined, promptHint: undefined };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
  }
  return btoa(binary);
}

function findMp3FrameStartOffset(bytes) {
  // Skip first 4 bytes max or scan up to 64 KB for clean MPEG audio frame sync (0xFF 0xE0+)
  const scanLimit = Math.min(bytes.length - 4, 65536);
  for (let i = 0; i < scanLimit; i += 1) {
    if (bytes[i] === 0xff && (bytes[i + 1] & 0xe0) === 0xe0) {
      const layerBits = (bytes[i + 1] >> 1) & 0x03;
      const bitrateIdx = (bytes[i + 2] >> 4) & 0x0f;
      const sampleIdx = (bytes[i + 2] >> 2) & 0x03;
      if (layerBits !== 0 && bitrateIdx !== 0 && bitrateIdx !== 15 && sampleIdx !== 3) {
        return i;
      }
    }
  }
  return 0;
}

function isHallucinatedText(text) {
  const clean = String(text || '').trim().toLowerCase();
  if (!clean) return true;
  for (const phrase of HALLUCINATION_PHRASES) {
    if (clean.includes(phrase)) return true;
  }
  return false;
}

function normalizeAndGroupWordsToLines(rawWords, script, fallbackSegments = [], totalDurationMs = 0) {
  // Filter hallucinations & ensure monotonically non-decreasing ms bounds
  const words = [];
  let prevTokenLower = '';
  let repeatCount = 0;
  let lastEndMs = 0;

  for (const rw of rawWords) {
    const token = String(rw?.w ?? rw?.word ?? '').trim();
    if (!token || isHallucinatedText(token)) continue;
    const lower = token.toLowerCase();
    if (lower === prevTokenLower && lower.length > 1) {
      repeatCount += 1;
      if (repeatCount >= 4) continue;
    } else {
      prevTokenLower = lower;
      repeatCount = 0;
    }

    let s = Number.isFinite(rw.s) ? Math.round(rw.s) : Math.round(Number(rw.start || 0) * 1000);
    let e = Number.isFinite(rw.e) ? Math.round(rw.e) : Math.round(Number(rw.end || rw.start || 0) * 1000);
    s = Math.max(0, s);
    if (s < lastEndMs && lastEndMs - s <= 40) {
      s = lastEndMs;
    }
    e = Math.max(s + 50, e);
    lastEndMs = e;

    words.push({
      w: token,
      s,
      e,
      segIdx: Number.isInteger(rw.segIdx) ? rw.segIdx : -1,
    });
  }

  // Fallback to segment-level synthetic word timings if ASR omitted word timestamps
  if (words.length === 0 && Array.isArray(fallbackSegments) && fallbackSegments.length > 0) {
    let segCursor = 0;
    for (let si = 0; si < fallbackSegments.length; si += 1) {
      const seg = fallbackSegments[si];
      const text = String(seg?.text || '').trim();
      if (!text || isHallucinatedText(text)) continue;
      if (Number(seg?.no_speech_prob || 0) > 0.72 && Number(seg?.avg_logprob || 0) < -1.1) continue;
      const segStart = Math.max(segCursor, Math.round(Number(seg.start || 0) * 1000));
      const segEnd = Math.max(segStart + 300, Math.round(Number(seg.end || segStart / 1000 + 2) * 1000));
      segCursor = segEnd;
      const tokens = text.split(/\s+/).filter(Boolean);
      const step = Math.max(80, Math.floor((segEnd - segStart) / Math.max(1, tokens.length)));
      tokens.forEach((tok, idx) => {
        const ws = segStart + idx * step;
        const we = idx === tokens.length - 1 ? segEnd : Math.min(segEnd, ws + step);
        words.push({ w: tok, s: ws, e: Math.max(ws + 50, we), segIdx: si });
      });
    }
  }

  if (words.length === 0) return [];

  const maxWordsPerLine = script === 'urdu_nastaliq' ? 7 : 8;
  const lines = [];
  let buf = [];

  const flushLine = () => {
    if (buf.length === 0) return;
    const cleanWords = buf.map(({ w, s, e }) => ({ w, s, e }));
    const s = cleanWords[0].s;
    const e = Math.max(s + 200, cleanWords[cleanWords.length - 1].e);
    lines.push({
      id: lines.length,
      s,
      e,
      t: cleanWords.map((x) => x.w).join(' '),
      tr: null,
      words: cleanWords,
    });
    buf = [];
  };

  for (const w of words) {
    if (buf.length > 0) {
      const prev = buf[buf.length - 1];
      const silenceGap = w.s - prev.e;
      const endsWithPunct = /[.!?؟۔،\u06D4]$/.test(prev.w);
      const segChanged = prev.segIdx !== -1 && w.segIdx !== -1 && prev.segIdx !== w.segIdx;

      if (
        buf.length >= maxWordsPerLine ||
        silenceGap >= 450 ||
        (endsWithPunct && buf.length >= 3) ||
        (segChanged && buf.length >= 4)
      ) {
        flushLine();
      }
    }
    buf.push(w);
  }
  flushLine();

  // Enforce strict monotonic line ordering
  for (let i = 1; i < lines.length; i += 1) {
    if (lines[i].s < lines[i - 1].s) {
      lines[i].s = lines[i - 1].s;
      if (lines[i].e <= lines[i].s) lines[i].e = lines[i].s + 200;
    }
  }

  if (totalDurationMs > 0 && lines.length > 0) {
    const last = lines[lines.length - 1];
    if (last.e > totalDurationMs + 1500) {
      last.e = Math.max(last.s + 200, totalDurationMs);
    }
  }

  return lines;
}

async function querySupabaseService(env, deps, path, options = {}) {
  const { url } = deps.getSupabaseRestConfig(env);
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  if (!serviceKey) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(`${url}/rest/v1/${path}`, {
      method: options.method || 'GET',
      headers: {
        apikey: serviceKey,
        Authorization: `Bearer ${serviceKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.headers || {}),
      },
      body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const text = await res.text();
    if (!text) return true;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function acquireLyricsLock(env, deps, trackId, staleAfterSec = 90) {
  if (!deps.UUID_REGEX.test(trackId) || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return { acquired: true, bypassLock: true };
  }
  const out = await querySupabaseService(env, deps, 'rpc/acquire_lyrics_lock', {
    method: 'POST',
    body: { p_track_id: trackId, p_stale_after_seconds: staleAfterSec },
  });
  if (out && typeof out === 'object' && out.acquired) {
    return out;
  }

  // Auto-recover stuck `processing` locks older than 90 seconds
  const rows = await querySupabaseService(
    env,
    deps,
    `track_lyrics?track_id=eq.${encodeURIComponent(trackId)}&select=status,locked_at,r2_original_key&limit=1`
  );
  const row = Array.isArray(rows) ? rows[0] : null;
  if (row?.status === 'ready' && row?.r2_original_key) {
    return { acquired: false, status: 'ready', r2_original_key: row.r2_original_key };
  }
  const lockedMs = row?.locked_at ? Date.parse(row.locked_at) : 0;
  const isStale =
    !row ||
    (row.status === 'processing' && (!lockedMs || Date.now() - lockedMs > staleAfterSec * 1000));

  if (isStale) {
    await querySupabaseService(
      env,
      deps,
      `track_lyrics?track_id=eq.${encodeURIComponent(trackId)}`,
      {
        method: 'PATCH',
        body: { status: 'processing', locked_at: new Date().toISOString() },
      }
    );
    return { acquired: true, reclaimed: true };
  }

  if (!out || typeof out !== 'object') {
    return { acquired: false, status: 'processing', fallbackError: 'lock_rpc_unavailable' };
  }
  return out;
}

async function releaseLyricsLock(env, deps, trackId, opts) {
  if (!deps.UUID_REGEX.test(trackId) || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  await querySupabaseService(env, deps, 'rpc/release_lyrics_lock', {
    method: 'POST',
    body: {
      p_track_id: trackId,
      p_status: opts.status,
      p_r2_original_key: opts.r2_original_key || null,
      p_language: opts.language || null,
      p_script: opts.script || null,
      p_source: opts.source || null,
      p_sync_type: opts.sync_type || 'word',
      p_is_rtl: opts.is_rtl !== undefined ? opts.is_rtl : null,
      p_plain_text: opts.plain_text || null,
      p_duration_ms: opts.duration_ms || null,
      p_line_count: opts.line_count || null,
      p_word_count: opts.word_count || null,
      p_error_message: opts.error_message || null,
    },
  });
}

async function transcribeChunkGroq(env, audioBytes, filename, hint) {
  if (!env.GROQ_API_KEY) return null;
  const form = new FormData();
  form.append('file', new Blob([audioBytes], { type: 'audio/mpeg' }), filename);
  form.append('model', 'whisper-large-v3');
  form.append('response_format', 'verbose_json');
  form.append('timestamp_granularities[]', 'word');
  form.append('timestamp_granularities[]', 'segment');
  form.append('temperature', '0');
  if (hint.languageHint) {
    form.append('language', hint.languageHint);
  }
  if (hint.promptHint) {
    form.append('prompt', hint.promptHint);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 24000);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.GROQ_API_KEY}` },
      body: form,
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return { provider: 'groq_whisper', verbose: data };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeChunkWorkersAi(env, audioBytes, hint) {
  if (!env.AI || typeof env.AI.run !== 'function') return null;
  try {
    const base64Audio = arrayBufferToBase64(audioBytes);
    const payload = { audio: base64Audio };
    if (hint.languageHint) payload.language = hint.languageHint;
    if (hint.promptHint) payload.initial_prompt = hint.promptHint;

    const out = await env.AI.run('@cf/openai/whisper-large-v3-turbo', payload);
    if (!out || typeof out !== 'object') return null;
    return { provider: 'workers_ai_whisper', verbose: out };
  } catch {
    return null;
  }
}

async function transcribeAudioBytesWithFallback(env, audioBytes, filename, hint, offsetMs = 0) {
  const groqOut = await transcribeChunkGroq(env, audioBytes, filename, hint);
  const chosen = groqOut || (await transcribeChunkWorkersAi(env, audioBytes, hint));
  if (!chosen || !chosen.verbose) return null;

  const verbose = chosen.verbose;
  const segments = Array.isArray(verbose.segments) ? verbose.segments : [];
  const rawWords = Array.isArray(verbose.words) ? verbose.words : [];

  // Map segment indices & segment quality onto words, plus offsetMs shift
  const cleanSegments = segments.map((seg, si) => ({
    si,
    start: Number(seg?.start || 0),
    end: Number(seg?.end || 0),
    text: String(seg?.text || '').trim(),
    bad:
      !String(seg?.text || '').trim() ||
      isHallucinatedText(seg?.text) ||
      (Number(seg?.no_speech_prob || 0) > 0.72 && Number(seg?.avg_logprob || 0) < -1.1) ||
      Number(seg?.compression_ratio || 0) > 2.6,
  }));

  const wordsWithOffset = [];
  if (rawWords.length > 0) {
    let segCursor = 0;
    for (const w of rawWords) {
      const rawStart = Number(w.start || 0);
      const rawEnd = Math.max(rawStart, Number(w.end || rawStart));
      const mid = (rawStart + rawEnd) / 2;
      while (segCursor < cleanSegments.length - 1 && mid > cleanSegments[segCursor].end + 0.05) {
        segCursor += 1;
      }
      const matchedSeg = cleanSegments[segCursor];
      if (matchedSeg && mid >= matchedSeg.start - 0.1 && mid <= matchedSeg.end + 0.1 && matchedSeg.bad) {
        continue;
      }
      const ws = Math.round(rawStart * 1000) + offsetMs;
      const we = Math.max(ws + 50, Math.round(rawEnd * 1000) + offsetMs);
      wordsWithOffset.push({
        w: String(w.word || '').trim(),
        s: ws,
        e: we,
        segIdx: matchedSeg ? matchedSeg.si : -1,
      });
    }
  } else if (Array.isArray(verbose.vtt_words) || cleanSegments.length > 0) {
    // Workers AI or segment-only output
    cleanSegments.forEach((seg) => {
      if (seg.bad) return;
      const segStart = Math.round(seg.start * 1000) + offsetMs;
      const segEnd = Math.max(segStart + 300, Math.round(seg.end * 1000) + offsetMs);
      const tokens = seg.text.split(/\s+/).filter(Boolean);
      const step = Math.max(80, Math.floor((segEnd - segStart) / Math.max(1, tokens.length)));
      tokens.forEach((tok, ti) => {
        const ws = segStart + ti * step;
        const we = ti === tokens.length - 1 ? segEnd : Math.min(segEnd, ws + step);
        wordsWithOffset.push({ w: tok, s: ws, e: Math.max(ws + 50, we), segIdx: seg.si });
      });
    });
  } else if (typeof verbose.text === 'string' && verbose.text.trim()) {
    const tokens = verbose.text.trim().split(/\s+/).filter(Boolean);
    tokens.forEach((tok, ti) => {
      const ws = offsetMs + ti * 420;
      wordsWithOffset.push({ w: tok, s: ws, e: ws + 400, segIdx: 0 });
    });
  }

  return {
    provider: chosen.provider,
    whisperLanguage: verbose.language || hint.languageHint || '',
    durationSec: Number(verbose.duration || 0),
    words: wordsWithOffset,
    segments: segments.map((s) => ({
      ...s,
      start: Number(s.start || 0) + offsetMs / 1000,
      end: Number(s.end || 0) + offsetMs / 1000,
    })),
    text: String(verbose.text || ''),
  };
}

function parseContentRangeTotal(contentRangeHeader) {
  if (!contentRangeHeader) return 0;
  const m = String(contentRangeHeader).match(/\/(\d+)$/);
  return m ? parseInt(m[1], 10) : 0;
}

function buildTranslationPrompt(items, targetLang, targetInfo, isTransliteration) {
  if (isTransliteration) {
    const srcName = targetLang === 'ar-Latn' ? 'Arabic' : 'Urdu';
    return {
      system:
        'You are an expert Islamic linguistics phonetics transliterator. Return STRICT JSON only with schema {"translations":[{"id":0,"tr":"..."}]}. Transliterate EVERY item 1-to-1 into natural clean Roman script without translating meaning or skipping any id.',
      user: `Transliterate each ${srcName} line below into ${targetInfo.name} (${targetLang}). Preserve exact ids and return exactly ${items.length} entries inside {"translations":[...]}.\nInput:\n${JSON.stringify(items)}`,
    };
  }
  const nastaleeqRule =
    targetLang === 'ur'
      ? ' Use authentic literary Urdu written strictly in Perso-Arabic Nastaleeq script (NEVER Roman Urdu or Hindi Devanagari).'
      : '';
  return {
    system: `You are an expert Sunni Islamic scholar and literary translator. Return STRICT JSON only with schema {"translations":[{"id":0,"tr":"..."}]}. Translate EVERY line faithfully into ${targetInfo.name} (${targetLang}).${nastaleeqRule} Preserve devotional tone and exact id count 1-to-1.`,
    user: `Translate all ${items.length} lines below into ${targetInfo.name} (${targetLang}). Return JSON {"translations":[{"id":...,"tr":...}]} with identical ids.\nInput:\n${JSON.stringify(items)}`,
  };
}

function extractJsonFromLlmOutput(rawText) {
  const s = String(rawText || '').trim();
  if (!s) return null;
  try {
    return JSON.parse(s);
  } catch {
    const fenced = s.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fenced) {
      try {
        return JSON.parse(fenced[1].trim());
      } catch {
        // continue
      }
    }
    const objStart = s.indexOf('{');
    const objEnd = s.lastIndexOf('}');
    if (objStart !== -1 && objEnd > objStart) {
      try {
        return JSON.parse(s.slice(objStart, objEnd + 1));
      } catch {
        return null;
      }
    }
    return null;
  }
}

async function callGroqChatJson(env, model, messages) {
  if (!env.GROQ_API_KEY) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.GROQ_API_KEY}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        temperature: 0.2,
        response_format: { type: 'json_object' },
        messages,
      }),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const json = await res.json();
    const content = json?.choices?.[0]?.message?.content;
    return extractJsonFromLlmOutput(content);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function callWorkersAiChatJson(env, messages) {
  if (!env.AI || typeof env.AI.run !== 'function') return null;
  for (const model of ['@cf/meta/llama-3.1-8b-instruct-fast', '@cf/meta/llama-3.1-8b-instruct']) {
    try {
      const out = await env.AI.run(model, {
        messages,
        temperature: 0.2,
        max_tokens: 2048,
      });
      const text =
        typeof out === 'string'
          ? out
          : out?.response || out?.choices?.[0]?.message?.content || '';
      const parsed = extractJsonFromLlmOutput(text);
      if (parsed) return parsed;
    } catch {
      // try next Workers AI model
    }
  }
  return null;
}

async function translateBatch(env, items, targetLang, targetInfo) {
  const isTranslit = targetLang === 'ur-Latn' || targetLang === 'ar-Latn';
  const { system, user } = buildTranslationPrompt(items, targetLang, targetInfo, isTranslit);
  const messages = [
    { role: 'system', content: system },
    { role: 'user', content: user },
  ];

  const candidates = [
    () => callGroqChatJson(env, 'llama-3.1-8b-instant', messages),
    () => callGroqChatJson(env, 'llama-3.3-70b-versatile', messages),
    () => callWorkersAiChatJson(env, messages),
  ];

  for (const runner of candidates) {
    const parsed = await runner();
    const rows = Array.isArray(parsed?.translations)
      ? parsed.translations
      : Array.isArray(parsed?.lines)
      ? parsed.lines
      : Array.isArray(parsed)
      ? parsed
      : null;
    if (!rows || rows.length === 0) continue;

    const map = new Map();
    for (const r of rows) {
      const val = typeof r?.tr === 'string' ? r.tr : typeof r?.text === 'string' ? r.text : '';
      if (r && Number.isInteger(Number(r.id)) && val.trim()) {
        map.set(Number(r.id), val.trim());
      }
    }
    if (map.size === items.length) {
      return map;
    }
    if (map.size >= Math.ceil(items.length * 0.7)) {
      for (let i = 0; i < items.length; i += 1) {
        const fallbackText = rows[i]?.tr || rows[i]?.text;
        if (!map.has(items[i].id) && fallbackText) {
          map.set(items[i].id, String(fallbackText).trim());
        }
      }
      if (map.size === items.length) return map;
    }
  }
  return null;
}

async function attachTranslationFromR2OrLlm(env, safeId, payload, targetLang, opts = {}) {
  const { tMs = 0, ctx = null } = opts;
  const targetInfo = SUPPORTED_LANGUAGES[targetLang];
  if (!targetInfo || targetLang === 'original' || targetLang === payload.language) {
    return {
      payload: {
        ...payload,
        translation_lang: null,
        translation_script: null,
        translation_is_rtl: false,
      },
      cacheHeader: null,
    };
  }

  const transKey = `lyrics/${safeId}/trans/${targetLang}.json`;
  if (env.LAWAIH_R2) {
    try {
      const existing = await env.LAWAIH_R2.get(transKey);
      if (existing) {
        const transDoc = await existing.json();
        const trMap = new Map();
        for (const item of transDoc?.lines || []) {
          if (item && Number.isInteger(Number(item.id)) && typeof item.tr === 'string') {
            trMap.set(Number(item.id), item.tr);
          }
        }
        return {
          payload: {
            ...payload,
            translation_lang: targetLang,
            translation_script: transDoc?.script || targetInfo.script,
            translation_is_rtl: Boolean(transDoc?.is_rtl ?? targetInfo.is_rtl),
            lines: (payload.lines || []).map((line) => ({
              ...line,
              tr: trMap.get(line.id) ?? line.tr ?? null,
            })),
          },
          cacheHeader: 'HIT',
        };
      }
    } catch {
      // Regenerate on R2 parse error
    }
  }

  const lines = Array.isArray(payload.lines) ? payload.lines : [];
  if (lines.length === 0) {
    return { payload, cacheHeader: 'MISS' };
  }

  const toItem = (l) => ({
    id: Number(l.id),
    t: targetLang === 'ar-Latn' ? l.t : l.tr || l.t,
  });

  // Windowed instant translation (< 1.5s): translate 30-line priority window centered around tMs synchronously
  if (lines.length > 30) {
    let centerIdx = 0;
    if (tMs > 0) {
      const found = lines.findIndex((l) => Number(l.e || 0) >= tMs);
      centerIdx = found >= 0 ? found : 0;
    }
    const winStart = Math.max(0, centerIdx - 10);
    const winEnd = Math.min(lines.length, winStart + 30);
    const priorityChunk = lines.slice(winStart, winEnd);
    const priorityMap = await translateBatch(env, priorityChunk.map(toItem), targetLang, targetInfo);

    if (!priorityMap) {
      return { payload, cacheHeader: 'BYPASS', failed: true };
    }

    // Background job translates remaining lines in batches of 35 (max 3 concurrent) and caches full file in R2
    const bgTranslateAll = async () => {
      const fullMap = new Map(priorityMap);
      const remainingChunks = [];
      for (let s = 0; s < lines.length; s += 35) {
        const chunk = lines.slice(s, s + 35).filter((l) => !fullMap.has(Number(l.id)));
        if (chunk.length > 0) remainingChunks.push(chunk);
      }
      for (let i = 0; i < remainingChunks.length; i += 3) {
        const group = remainingChunks.slice(i, i + 3);
        const results = await Promise.allSettled(
          group.map((ch) => translateBatch(env, ch.map(toItem), targetLang, targetInfo))
        );
        for (const r of results) {
          if (r.status === 'fulfilled' && r.value) {
            for (const [k, v] of r.value.entries()) fullMap.set(k, v);
          }
        }
      }
      const transDoc = {
        version: 2,
        track_id: safeId,
        lang: targetLang,
        script: targetInfo.script,
        is_rtl: targetInfo.is_rtl,
        generated_at: new Date().toISOString(),
        lines: lines.map((l) => ({ id: Number(l.id), tr: fullMap.get(Number(l.id)) || '' })),
      };
      if (env.LAWAIH_R2) {
        await env.LAWAIH_R2.put(transKey, JSON.stringify(transDoc), {
          httpMetadata: { contentType: 'application/json; charset=utf-8' },
        }).catch(() => {});
      }
    };

    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(bgTranslateAll());
    }

    return {
      payload: {
        ...payload,
        translation_lang: targetLang,
        translation_script: targetInfo.script,
        translation_is_rtl: targetInfo.is_rtl,
        translation_partial: true,
        lines: lines.map((l) => ({
          ...l,
          tr: priorityMap.get(Number(l.id)) || null,
        })),
      },
      cacheHeader: 'PARTIAL',
      partial: true,
    };
  }

  const fullMap = await translateBatch(env, lines.map(toItem), targetLang, targetInfo);
  if (!fullMap) {
    return { payload, cacheHeader: 'BYPASS', failed: true };
  }

  const transDoc = {
    version: 2,
    track_id: safeId,
    lang: targetLang,
    script: targetInfo.script,
    is_rtl: targetInfo.is_rtl,
    generated_at: new Date().toISOString(),
    lines: lines.map((l) => ({ id: Number(l.id), tr: fullMap.get(Number(l.id)) || '' })),
  };

  if (env.LAWAIH_R2) {
    await env.LAWAIH_R2.put(transKey, JSON.stringify(transDoc), {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
    }).catch(() => {});
  }

  return {
    payload: {
      ...payload,
      translation_lang: targetLang,
      translation_script: targetInfo.script,
      translation_is_rtl: targetInfo.is_rtl,
      lines: lines.map((l) => ({
        ...l,
        tr: fullMap.get(Number(l.id)) || null,
      })),
    },
    cacheHeader: 'MISS',
  };
}

async function handleQuranStrictV2(env, safeId, surahNum, reciterId, trackRow, durationSec, targetLang) {
  const quranR2Key = `lyrics/quran/${reciterId || 7}/${surahNum}.json`;
  const applyQuranTargetLang = (basePayload) => {
    const baseLines = Array.isArray(basePayload?.lines) ? basePayload.lines : [];
    if (targetLang === 'original' || targetLang === 'ar') {
      return {
        payload: {
          ...basePayload,
          track_id: safeId,
          translation_lang: null,
          translation_script: null,
          translation_is_rtl: false,
          lines: baseLines.map((l) => ({ ...l, tr: null })),
        },
        cacheHeader: 'HIT',
      };
    }
    if (targetLang === 'ur') {
      return {
        payload: {
          ...basePayload,
          track_id: safeId,
          translation_lang: 'ur',
          translation_script: 'urdu_nastaliq',
          translation_is_rtl: true,
          lines: baseLines.map((l) => ({ ...l, tr: l.translations?.ur || l.tr || null })),
        },
        cacheHeader: 'HIT',
      };
    }
    if (targetLang === 'ur-Latn') {
      return {
        payload: {
          ...basePayload,
          track_id: safeId,
          translation_lang: 'ur-Latn',
          translation_script: 'latin',
          translation_is_rtl: false,
          lines: baseLines.map((l) => ({ ...l, tr: l.translations?.['ur-Latn'] || l.tr || null })),
        },
        cacheHeader: 'HIT',
      };
    }
    if (targetLang === 'en') {
      return {
        payload: {
          ...basePayload,
          track_id: safeId,
          translation_lang: 'en',
          translation_script: 'latin',
          translation_is_rtl: false,
          lines: baseLines.map((l) => ({ ...l, tr: l.translations?.en || l.tr || null })),
        },
        cacheHeader: 'HIT',
      };
    }
    return null;
  };

  if (env.LAWAIH_R2) {
    try {
      const cached = await env.LAWAIH_R2.get(quranR2Key);
      if (cached) {
        const cachedPayload = await cached.json();
        const out = applyQuranTargetLang(cachedPayload);
        if (out) return out;
      }
    } catch {
      // fall through
    }
  }

  const prestoredTimestamps =
    Array.isArray(trackRow?.ayah_timestamps) && trackRow.ayah_timestamps.length > 0
      ? trackRow.ayah_timestamps
      : null;

  const needEnBase =
    targetLang === 'en' ||
    (targetLang !== 'original' &&
      targetLang !== 'ur' &&
      targetLang !== 'ur-Latn' &&
      targetLang !== 'ar' &&
      targetLang !== 'ar-Latn');

  const [versesRes, transRes, qdcTransRes, timingRes] = await Promise.all([
    fetch(`https://api.quran.com/api/v4/verses/by_chapter/${surahNum}?words=true&word_fields=text_uthmani&per_page=300`).catch(() => null),
    fetch(`https://api.alquran.cloud/v1/surah/${surahNum}/editions/ur.kanzuliman,en.ahmedraza`).catch(() => null),
    fetch(`https://api.quran.com/api/v4/verses/by_chapter/${surahNum}?translations=234,20,831&per_page=300`).catch(() => null),
    !prestoredTimestamps && reciterId !== null
      ? fetch(`https://api.quran.com/api/v4/chapter_recitations/${reciterId}/${surahNum}?segments=true`).catch(() => null)
      : Promise.resolve(null),
  ]);

  const versesData = versesRes && versesRes.ok ? await versesRes.json() : null;
  const transData = transRes && transRes.ok ? await transRes.json() : null;
  const qdcTransData = qdcTransRes && qdcTransRes.ok ? await qdcTransRes.json() : null;
  const timingData = timingRes && timingRes.ok ? await timingRes.json() : null;
  const verses = Array.isArray(versesData?.verses) ? versesData.verses : [];
  if (verses.length === 0) return null;

  const transEditions = Array.isArray(transData?.data) ? transData.data : [];
  const urAyahs = transEditions[0]?.ayahs || [];
  const enAyahs = transEditions[1]?.ayahs || [];
  const qdcTransVerses = Array.isArray(qdcTransData?.verses) ? qdcTransData.verses : [];

  const matchedAudioUrl =
    typeof timingData?.audio_file?.audio_url === 'string' &&
    timingData.audio_file.audio_url.startsWith('http')
      ? timingData.audio_file.audio_url
      : trackRow?.audio_320k_url || null;

  const tsMap = new Map();
  for (const ts of prestoredTimestamps || timingData?.audio_file?.timestamps || []) {
    if (ts?.verse_key) tsMap.set(ts.verse_key, ts);
  }

  const totalWords = verses.reduce((s, v) => {
    const wc = Array.isArray(v.words) ? v.words.filter((w) => w.char_type_name === 'word').length : 4;
    return s + Math.max(1, wc);
  }, 0);
  const fallbackDurMs = durationSec > 0 ? Math.round(durationSec * 1000) : Math.max(30000, verses.length * 6000);
  let cursorMs = 0;
  let exactWordCount = 0;

  const lines = verses.map((verse, idx) => {
    const num = Number(verse.verse_number) || idx + 1;
    const qTs = tsMap.get(verse.verse_key || `${surahNum}:${num}`);
    const qWords = Array.isArray(verse.words)
      ? verse.words.filter((w) => w && w.char_type_name === 'word' && w.text_uthmani)
      : [];
    const wordByPos = new Map();
    for (const w of qWords) wordByPos.set(Number(w.position), String(w.text_uthmani).trim());
    const fullArabic = qWords.map((w) => String(w.text_uthmani).trim()).join(' ');

    let startMs = 0;
    let endMs = 0;
    let words = [];

    if (qTs && Number.isFinite(qTs.timestamp_from) && Number.isFinite(qTs.timestamp_to)) {
      startMs = Math.max(0, Math.round(Number(qTs.timestamp_from)));
      endMs = Math.max(startMs + 250, Math.round(Number(qTs.timestamp_to)));
      if (Array.isArray(qTs.segments) && qTs.segments.length > 0) {
        const segByPos = new Map();
        for (const seg of qTs.segments) {
          if (!Array.isArray(seg) || seg.length < 3) continue;
          const pos = Number(seg[0]);
          const ws = Math.round(Number(seg[1]));
          const we = Math.round(Number(seg[2]));
          if (!wordByPos.has(pos) || !Number.isFinite(ws) || !Number.isFinite(we)) continue;
          const prev = segByPos.get(pos);
          if (prev) {
            prev.s = Math.min(prev.s, ws);
            prev.e = Math.max(prev.e, we);
          } else {
            segByPos.set(pos, { s: ws, e: Math.max(ws + 60, we), w: wordByPos.get(pos) });
          }
        }
        words = qWords.map((qw, wi) => {
          const hit = segByPos.get(Number(qw.position));
          if (hit) {
            exactWordCount += 1;
            return { w: hit.w, s: hit.s, e: hit.e };
          }
          const stepMs = Math.max(250, endMs - startMs) / Math.max(1, qWords.length);
          const es = Math.round(startMs + wi * stepMs);
          const ee = Math.max(es + 60, Math.round(startMs + (wi + 1) * stepMs));
          return { w: String(qw.text_uthmani).trim(), s: es, e: ee };
        });
      }
    } else {
      const spanMs = Math.max(1500, Math.round(fallbackDurMs * (Math.max(1, qWords.length) / Math.max(1, totalWords))));
      startMs = cursorMs;
      endMs = cursorMs + spanMs;
      cursorMs = endMs;
    }

    if (words.length === 0 && qWords.length > 0) {
      const stepMs = Math.max(300, endMs - startMs) / qWords.length;
      words = qWords.map((qw, wi) => {
        const ws = Math.round(startMs + wi * stepMs);
        const we = Math.max(ws + 60, Math.round(startMs + (wi + 1) * stepMs));
        return { w: String(qw.text_uthmani).trim(), s: ws, e: we };
      });
    }

    const qdcTransList = Array.isArray(qdcTransVerses[idx]?.translations)
      ? qdcTransVerses[idx].translations
      : [];
    const stripHtml = (s) => String(s || '').replace(/<[^>]+>/g, '').trim();
    const qdcUr = stripHtml(qdcTransList.find((t) => Number(t?.resource_id) === 234)?.text);
    const qdcEn = stripHtml(qdcTransList.find((t) => Number(t?.resource_id) === 20)?.text);
    const qdcRoman = stripHtml(qdcTransList.find((t) => Number(t?.resource_id) === 831)?.text);

    const urText = String(urAyahs[idx]?.text || qdcUr || '').trim();
    const enText = String(enAyahs[idx]?.text || qdcEn || '').trim();
    const romanUrText = qdcRoman || '';
    let baseTr = null;
    if (targetLang === 'ur') {
      baseTr = urText || null;
    } else if (targetLang === 'ur-Latn') {
      baseTr = romanUrText || urText || null;
    } else if (needEnBase) {
      baseTr = enText || null;
    }

    return {
      id: idx,
      ayah_number: num,
      s: startMs,
      e: endMs,
      t: fullArabic,
      tr: baseTr,
      translations: {
        ur: urText || undefined,
        en: enText || undefined,
        'ur-Latn': romanUrText || undefined,
      },
      words,
    };
  });

  const maxEnd = lines.length > 0 ? lines[lines.length - 1].e : fallbackDurMs;
  const basePayload = {
    version: 2,
    status: 'ready',
    track_id: safeId,
    source: 'qdc_v4',
    language: 'ar',
    script: 'arabic_naskh',
    is_rtl: true,
    sync_type: exactWordCount > 0 ? 'word' : 'line',
    duration_ms: maxEnd,
    surah_number: surahNum,
    quran_com_reciter_id: reciterId,
    matched_audio_url: matchedAudioUrl,
    word_sync_exact: exactWordCount > 0,
    translation_lang: null,
    translation_script: null,
    translation_is_rtl: false,
    lines,
  };

  if (env.LAWAIH_R2) {
    await env.LAWAIH_R2.put(quranR2Key, JSON.stringify(basePayload), {
      httpMetadata: { contentType: 'application/json; charset=utf-8' },
    }).catch(() => {});
  }

  const direct = applyQuranTargetLang(basePayload);
  if (direct) return direct;

  return attachTranslationFromR2OrLlm(env, safeId, basePayload, targetLang);
}

async function runSingleOrChunkedTranscription(env, deps, safeId, firstChunkBytes, totalBytes, finalUrl, hint, durationSec) {
  const allWords = [];
  const allSegments = [];
  let whisperLanguage = hint.languageHint || '';
  let detectedProvider = 'groq_whisper';
  let observedDurationSec = durationSec;

  const estimatedTotalMs =
    durationSec > 0 ? Math.round(durationSec * 1000) : Math.max(30000, Math.round((totalBytes / 8000) * 1000));

  // Chunk 0 (0..~12MB)
  const res0 = await transcribeAudioBytesWithFallback(env, firstChunkBytes, `${safeId}_0.mp3`, hint, 0);
  if (!res0) return null;

  detectedProvider = res0.provider;
  if (res0.whisperLanguage) whisperLanguage = res0.whisperLanguage;
  if (res0.durationSec > 0) observedDurationSec = Math.max(observedDurationSec, res0.durationSec);
  allWords.push(...res0.words);
  allSegments.push(...res0.segments);

  // If audio file spans beyond chunk 0, stream subsequent <=12MB MPEG frame-aligned chunks sequentially
  let cursorByte = firstChunkBytes.byteLength;
  let chunkIdx = 1;
  while (totalBytes > cursorByte && cursorByte > 0) {
    const endByte = Math.min(totalBytes - 1, cursorByte + CHUNK_TARGET_BYTES - 1);
    const { upstream, errorStatus } = await deps.fetchWithSafeRedirects(
      finalUrl,
      deps.ALLOWED_MEDIA_HOST_SUFFIXES,
      {
        method: 'GET',
        headers: {
          Range: `bytes=${cursorByte}-${endByte}`,
          'User-Agent': 'TaffarusLyrics/2.0',
        },
      },
      25000
    );
    if (errorStatus || !upstream || (!upstream.ok && upstream.status !== 206)) {
      break;
    }
    const rawBuf = new Uint8Array(await upstream.arrayBuffer());
    if (rawBuf.byteLength === 0) break;

    const frameStart = findMp3FrameStartOffset(rawBuf);
    const alignedSlice = frameStart > 0 ? rawBuf.slice(frameStart).buffer : rawBuf.buffer;
    const prevLastEndMs =
      allWords.length > 0 ? allWords[allWords.length - 1].e : Math.round((cursorByte / totalBytes) * estimatedTotalMs);
    const ratioOffsetMs = Math.round(((cursorByte + frameStart) / totalBytes) * estimatedTotalMs);
    const offsetMs = Math.max(prevLastEndMs, Math.min(ratioOffsetMs, prevLastEndMs + 3500));

    const chunkOut = await transcribeAudioBytesWithFallback(
      env,
      alignedSlice,
      `${safeId}_${chunkIdx}.mp3`,
      { languageHint: mapWhisperLanguageToIso(whisperLanguage) || hint.languageHint, promptHint: hint.promptHint },
      offsetMs
    );
    if (chunkOut) {
      allWords.push(...chunkOut.words);
      allSegments.push(...chunkOut.segments);
    }

    cursorByte += rawBuf.byteLength;
    chunkIdx += 1;
    if (chunkIdx > 16) break; // safety cap (~200 MB)
  }

  const sampleText = allWords.slice(0, 20).map((w) => w.w).join(' ') || res0.text;
  const { language, script, is_rtl } = detectScriptAndLang(sampleText, whisperLanguage);
  const finalDurMs = Math.max(
    observedDurationSec > 0 ? Math.round(observedDurationSec * 1000) : 0,
    allWords.length > 0 ? allWords[allWords.length - 1].e : 0
  );
  const lines = normalizeAndGroupWordsToLines(allWords, script, allSegments, finalDurMs);
  if (lines.length === 0) return null;

  return {
    version: 2,
    status: 'ready',
    track_id: safeId,
    source: detectedProvider,
    language,
    script,
    is_rtl,
    sync_type: 'word',
    duration_ms: lines[lines.length - 1].e,
    translation_lang: null,
    translation_script: null,
    translation_is_rtl: false,
    lines,
  };
}

export async function handleLyricsV2Api(request, env, ctx, trackId, deps) {
  if (request.method !== 'GET') {
    return makeJsonResponse(deps, { ok: false, error: 'Method not allowed' }, 405, 'no-store');
  }

  const safeId = String(trackId || '').trim();
  if (!safeId || safeId.length > 96 || !/^[a-zA-Z0-9_-]+$/.test(safeId)) {
    return makeJsonResponse(deps, { ok: false, error: 'Invalid track ID' }, 400, 'no-store');
  }

  const reqUrl = new URL(request.url);
  const rawLang = reqUrl.searchParams.get('lang');
  const targetLang = rawLang === null || rawLang === '' ? 'original' : normalizeLanguageTag(rawLang);
  if (!targetLang) {
    return makeJsonResponse(deps, { ok: false, error: 'Unsupported language' }, 400, 'no-store');
  }

  const targetInfo = SUPPORTED_LANGUAGES[targetLang];
  const edgeCache = typeof caches !== 'undefined' ? caches.default : null;
  const edgeCacheKey = `${reqUrl.origin}/api/lyrics/${encodeURIComponent(safeId)}?v=2&lang=${encodeURIComponent(targetLang)}`;
  const edgeCacheReq = new Request(edgeCacheKey, { method: 'GET' });

  // Serve cached ready responses cleanly from Cloudflare Edge Cache (never cached for 202/400)
  if (edgeCache) {
    try {
      const cached = await edgeCache.match(edgeCacheReq);
      if (cached && cached.status === 200) {
        const headers = new Headers(cached.headers);
        headers.set('X-Lawaih-Cache', 'HIT');
        if (targetLang !== 'original') {
          headers.set('X-Lyrics-Translation-Cache', 'HIT');
        }
        return new Response(cached.body, { status: 200, headers });
      }
    } catch {
      // Cache read failure; fall through
    }
  }

  const putEdgeReadyCache = (response) => {
    if (!edgeCache || !response || response.status !== 200) return;
    const clone = response.clone();
    const putPromise = edgeCache.put(edgeCacheReq, clone).catch(() => {});
    if (ctx && typeof ctx.waitUntil === 'function') {
      ctx.waitUntil(putPromise);
    }
  };

  const paramTitle = reqUrl.searchParams.get('title') || '';
  const paramScholar = reqUrl.searchParams.get('scholar') || '';
  const paramCategory = (reqUrl.searchParams.get('category') || '').toLowerCase();
  const paramDurationSec = Number(reqUrl.searchParams.get('duration') || 0);
  const paramAudioUrl = reqUrl.searchParams.get('audioUrl') || '';
  const paramTMs = Number(reqUrl.searchParams.get('t_ms') || 0);

  // Resolve track metadata
  let trackRow = null;
  if (deps.UUID_REGEX.test(safeId)) {
    const rows = await deps.querySupabaseRest(
      env,
      `public_verified_tracks?id=eq.${encodeURIComponent(safeId)}&select=id,title,category_slug,surah_number,quran_com_reciter_id,ayah_timestamps,reciter_name,reciter_slug,duration_sec,audio_64k_url,audio_320k_url,is_live_stream,album_or_collection&limit=1`
    );
    if (Array.isArray(rows) && rows[0]) {
      trackRow = rows[0];
    } else if (env.SUPABASE_SERVICE_ROLE_KEY) {
      const adminRows = await querySupabaseService(
        env,
        deps,
        `tracks?id=eq.${encodeURIComponent(safeId)}&select=id,title,category_id,surah_number,quran_com_reciter_id,ayah_timestamps,duration_sec,audio_64k_url,audio_320k_url,is_live_stream,album_or_collection&limit=1`
      );
      if (Array.isArray(adminRows) && adminRows[0]) trackRow = adminRows[0];
    }
  }

  const title = paramTitle || String(trackRow?.title || '');
  const scholar = paramScholar || String(trackRow?.reciter_name || trackRow?.reciter_slug || '');
  const category = paramCategory || String(trackRow?.category_slug || '').toLowerCase();
  const durationSec = paramDurationSec > 0 ? paramDurationSec : Number(trackRow?.duration_sec || 0);

  if (trackRow?.is_live_stream === true || category === 'radios' || category === 'radio') {
    return makeJsonResponse(
      deps,
      {
        version: 2,
        status: 'unavailable',
        reason: 'live_stream',
        track_id: safeId,
        source: 'none',
        language: 'ar',
        script: 'arabic_naskh',
        is_rtl: true,
        sync_type: 'static',
        lines: [],
      },
      200,
      'public, max-age=3600'
    );
  }

  // 1. STRICT QURAN MAJEED SEPARATION -> Quran.com v4 + AlQuran.cloud, NEVER Whisper
  const isQuranCat = category === 'quran' || category === 'tilawat';
  const dbSurah = Number(trackRow?.surah_number || 0);
  const surahNum =
    dbSurah >= 1 && dbSurah <= 114
      ? dbSurah
      : isQuranCat
      ? deps.edgeDetectSurah(title)
      : null;

  if (isQuranCat && surahNum && surahNum >= 1 && surahNum <= 114) {
    const reciterId =
      Number(trackRow?.quran_com_reciter_id || 0) ||
      deps.edgePickQuranReciterId(scholar, title);
    const qResult = await handleQuranStrictV2(
      env,
      safeId,
      surahNum,
      reciterId,
      trackRow,
      durationSec,
      targetLang
    );
    if (qResult) {
      const extra = {};
      if (qResult.cacheHeader) {
        extra['X-Lyrics-Translation-Cache'] = qResult.cacheHeader;
      }
      const res = makeJsonResponse(deps, qResult.payload, 200, LYRICS_PUBLIC_CACHE_HEADER, extra);
      if (qResult.cacheHeader !== 'BYPASS') {
        putEdgeReadyCache(res);
      }
      return res;
    }
    return makeJsonResponse(
      deps,
      {
        version: 2,
        status: 'unavailable',
        track_id: safeId,
        source: 'qdc_v4',
        language: 'ar',
        script: 'arabic_naskh',
        is_rtl: true,
        sync_type: 'static',
        lines: [],
      },
      200,
      'no-store'
    );
  }

  // 2. NON-QURAN -> Check permanent R2 original.json FIRST
  const r2OriginalKey = `lyrics/${safeId}/original.json`;
  if (env.LAWAIH_R2) {
    try {
      const existing = await env.LAWAIH_R2.get(r2OriginalKey);
      if (existing) {
        const origPayload = await existing.json();
        const transOut = await attachTranslationFromR2OrLlm(env, safeId, origPayload, targetLang, {
          tMs: paramTMs,
          ctx,
        });
        const extra = { 'X-Lyrics-Source': origPayload.source || 'r2' };
        if (transOut.cacheHeader) {
          extra['X-Lyrics-Translation-Cache'] = transOut.cacheHeader;
        }
        const res = makeJsonResponse(deps, transOut.payload, 200, LYRICS_PUBLIC_CACHE_HEADER, extra);
        if (!transOut.failed && !transOut.partial) {
          putEdgeReadyCache(res);
        }
        return res;
      }
    } catch {
      // Corrupt/missing R2 JSON; fall through to regeneration
    }
  }

  // 3. Acquire atomic processing lock in Supabase
  const lock = await acquireLyricsLock(env, deps, safeId, 90);
  if (!lock.acquired) {
    if (lock.error === 'track_not_found') {
      return makeJsonResponse(deps, { ok: false, error: 'Track not found' }, 404, 'no-store');
    }
    if (lock.status === 'ready' && lock.r2_original_key && env.LAWAIH_R2) {
      const obj = await env.LAWAIH_R2.get(lock.r2_original_key).catch(() => null);
      if (obj) {
        const origPayload = await obj.json().catch(() => null);
        if (origPayload) {
          const transOut = await attachTranslationFromR2OrLlm(env, safeId, origPayload, targetLang);
          const extra = {};
          if (transOut.cacheHeader) extra['X-Lyrics-Translation-Cache'] = transOut.cacheHeader;
          const res = makeJsonResponse(deps, transOut.payload, 200, LYRICS_PUBLIC_CACHE_HEADER, extra);
          if (!transOut.failed) putEdgeReadyCache(res);
          return res;
        }
      }
    }
    return makeJsonResponse(
      deps,
      { status: 'processing', retry_after_sec: 8, track_id: safeId },
      202,
      'no-store'
    );
  }

  let lockReleased = false;
  const safeRelease = async (opts) => {
    if (lockReleased) return;
    lockReleased = true;
    await releaseLyricsLock(env, deps, safeId, opts);
  };

  try {
    // Pick best allowlisted audio URL (prefer 64k for faster ASR, fallback to 320k / query param)
    const candidateUrls = [trackRow?.audio_64k_url, trackRow?.audio_320k_url, paramAudioUrl].filter(Boolean);
    let parsedAudioUrl = null;
    for (const u of candidateUrls) {
      const parsed = deps.parseAllowlistedUrl(String(u), deps.ALLOWED_MEDIA_HOST_SUFFIXES);
      if (parsed) {
        parsedAudioUrl = parsed;
        break;
      }
    }

    if (!parsedAudioUrl) {
      await safeRelease({ status: 'failed', error_message: 'No allowlisted audio URL' });
      return makeJsonResponse(
        deps,
        {
          version: 2,
          status: 'unavailable',
          track_id: safeId,
          source: 'none',
          language: targetInfo?.code === 'ur' ? 'ur' : 'en',
          script: 'latin',
          is_rtl: false,
          sync_type: 'static',
          lines: [],
        },
        200,
        'public, max-age=300'
      );
    }

    // Fetch chunk 0 (up to 12 MB). Small files complete in 1 request; >19MB files trigger background chunking.
    const { upstream, finalUrl, errorStatus, errorMessage } = await deps.fetchWithSafeRedirects(
      parsedAudioUrl,
      deps.ALLOWED_MEDIA_HOST_SUFFIXES,
      {
        method: 'GET',
        headers: {
          Range: `bytes=0-${CHUNK_TARGET_BYTES - 1}`,
          'User-Agent': 'TaffarusLyrics/2.0',
        },
      },
      25000
    );

    if (errorStatus || !upstream || (!upstream.ok && upstream.status !== 206)) {
      await safeRelease({
        status: 'failed',
        error_message: errorMessage || `Audio HTTP ${upstream?.status || errorStatus || 502}`,
      });
      return makeJsonResponse(
        deps,
        { ok: false, status: 'failed', error: 'Unable to fetch track audio' },
        502,
        'no-store'
      );
    }

    const totalRangeBytes = parseContentRangeTotal(upstream.headers.get('content-range'));
    const headerLenBytes = parseInt(upstream.headers.get('content-length') || '0', 10) || 0;
    const chunk0Buf = await upstream.arrayBuffer();
    const totalBytes = totalRangeBytes || Math.max(chunk0Buf.byteLength, headerLenBytes);
    const hint = detectExpectedWhisperHint(trackRow, title, category, scholar);

    const isLargeChunkedAudio = totalBytes > CHUNK_SINGLE_PASS_LIMIT_BYTES;

    if (isLargeChunkedAudio) {
      // Long audio (>19MB): process multi-chunk alignment cleanly in background while returning 202
      const bgJob = (async () => {
        let bgReleased = false;
        try {
          const payload = await runSingleOrChunkedTranscription(
            env,
            deps,
            safeId,
            chunk0Buf,
            totalBytes,
            finalUrl || parsedAudioUrl,
            hint,
            durationSec
          );
          if (!payload) {
            bgReleased = true;
            await releaseLyricsLock(env, deps, safeId, {
              status: 'failed',
              error_message: 'No speech detected in chunked ASR',
            });
            return;
          }
          if (env.LAWAIH_R2) {
            await env.LAWAIH_R2.put(r2OriginalKey, JSON.stringify(payload), {
              httpMetadata: { contentType: 'application/json; charset=utf-8' },
            });
          }
          const wordCount = payload.lines.reduce((acc, l) => acc + (l.words?.length || 0), 0);
          bgReleased = true;
          await releaseLyricsLock(env, deps, safeId, {
            status: 'ready',
            r2_original_key: r2OriginalKey,
            language: payload.language,
            script: payload.script,
            source: payload.source,
            sync_type: payload.sync_type,
            is_rtl: payload.is_rtl,
            plain_text: payload.lines.map((l) => l.t).join('\n').slice(0, 8000),
            duration_ms: payload.duration_ms,
            line_count: payload.lines.length,
            word_count: wordCount,
          });
        } catch (err) {
          if (!bgReleased) {
            bgReleased = true;
            await releaseLyricsLock(env, deps, safeId, {
              status: 'failed',
              error_message: String(err?.message || 'Chunked ASR failed').slice(0, 240),
            });
          }
        }
      })();

      lockReleased = true; // Ownership transferred to background job finally block
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(bgJob);
      }
      return makeJsonResponse(
        deps,
        { status: 'processing', retry_after_sec: 6, track_id: safeId },
        202,
        'no-store'
      );
    }

    // Standard single/two-part <= 19MB track: transcribe inline while holding atomic lock
    const payload = await runSingleOrChunkedTranscription(
      env,
      deps,
      safeId,
      chunk0Buf,
      totalBytes > chunk0Buf.byteLength ? totalBytes : chunk0Buf.byteLength,
      finalUrl || parsedAudioUrl,
      hint,
      durationSec
    );

    if (!payload) {
      await safeRelease({ status: 'failed', error_message: 'ASR produced no lines' });
      return makeJsonResponse(
        deps,
        {
          version: 2,
          status: 'unavailable',
          track_id: safeId,
          source: 'none',
          language: hint.languageHint || 'en',
          script: hint.languageHint === 'ur' ? 'urdu_nastaliq' : 'latin',
          is_rtl: hint.languageHint === 'ur' || hint.languageHint === 'ar',
          sync_type: 'static',
          lines: [],
        },
        200,
        'public, max-age=120'
      );
    }

    if (env.LAWAIH_R2) {
      await env.LAWAIH_R2.put(r2OriginalKey, JSON.stringify(payload), {
        httpMetadata: { contentType: 'application/json; charset=utf-8' },
      });
    }

    const wordCount = payload.lines.reduce((acc, l) => acc + (l.words?.length || 0), 0);
    await safeRelease({
      status: 'ready',
      r2_original_key: r2OriginalKey,
      language: payload.language,
      script: payload.script,
      source: payload.source,
      sync_type: payload.sync_type,
      is_rtl: payload.is_rtl,
      plain_text: payload.lines.map((l) => l.t).join('\n').slice(0, 8000),
      duration_ms: payload.duration_ms,
      line_count: payload.lines.length,
      word_count: wordCount,
    });

    const transOut = await attachTranslationFromR2OrLlm(env, safeId, payload, targetLang);
    const extra = { 'X-Lyrics-Source': payload.source };
    if (transOut.cacheHeader) {
      extra['X-Lyrics-Translation-Cache'] = transOut.cacheHeader;
    }
    const res = makeJsonResponse(deps, transOut.payload, 200, LYRICS_PUBLIC_CACHE_HEADER, extra);
    if (!transOut.failed) {
      putEdgeReadyCache(res);
    }
    return res;
  } catch (err) {
    await safeRelease({
      status: 'failed',
      error_message: String(err?.message || 'Unexpected lyrics engine error').slice(0, 240),
    });
    return makeJsonResponse(
      deps,
      { ok: false, error: 'Lyrics generation error' },
      500,
      'no-store'
    );
  }
}
