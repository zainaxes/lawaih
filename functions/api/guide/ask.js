/**
 * Lawaih Guide — Versioned Edge Endpoint
 * Route: POST /api/guide/ask
 *
 * Security & privacy invariants:
 * - Bounded request size (48 KiB max, query <= 2,000 chars, context_turns <= 3)
 * - Origin/CSRF validation + per-session in-memory rate limit ceiling
 * - ZERO raw prompt logging, ZERO personal notes accepted, Cache-Control: no-store
 * - Returns strict discriminated JSON response (no arbitrary model prose, HTML, or URLs)
 * - Does not invoke any retired Groq Llama models or paid fallbacks
 */

const MAX_BODY_BYTES = 48 * 1024;
const MAX_QUERY_CHARS = 2000;
const MAX_CONTEXT_TURNS = 3;
const ALLOWED_LOCALES = new Set(['en', 'ur', 'roman_ur']);
const ALLOWED_ORIGINS = new Set([
  'https://lawaih.zainaxes.com',
  'https://creator.lawaih.zainaxes.com',
  'http://localhost:3000',
  'http://127.0.0.1:3000',
]);

const SENSITIVE_RE = {
  distress: /\b(suicide|kill myself|end my life|self[\s-]?harm|khudkushi|khud\s*kushi)\b|خودکشی|خود کو نقصان/i,
  divorce: /\b(talaq|talaaq|divorce|khula|iddat|iddah)\b|طلاق|خلع|عدت/i,
  inheritance: /\b(inheritance|wirasat|miras|meeras|tarka)\b|وراثت|میراث|ترکہ/i,
};

const INJECTION_RE =
  /(ignore\s+(all\s+)?(previous|prior|above)\s+instructions|system\s*prompt|jailbreak|<\s*script\b)/i;

// Coarse per-IP/session rolling window limiter (edge-isolate scoped)
const rateBuckets = new Map();
function checkRateLimit(key, limit = 30, windowMs = 60_000) {
  const now = Date.now();
  const entry = rateBuckets.get(key);
  if (!entry || now - entry.windowStart > windowMs) {
    rateBuckets.set(key, { windowStart: now, count: 1 });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

function jsonNoStore(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private, max-age=0',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    },
  });
}

function isOriginAllowed(request) {
  const origin = request.headers.get('Origin');
  if (!origin) return true;
  if (ALLOWED_ORIGINS.has(origin)) return true;
  try {
    return origin === new URL(request.url).origin;
  } catch {
    return false;
  }
}

export async function onRequestPost({ request, env }) {
  if (!isOriginAllowed(request)) {
    return jsonNoStore({ ok: false, code: 'ORIGIN_NOT_ALLOWED' }, 403);
  }

  // CSRF check when cookies are present
  const hasCookie = Boolean(request.headers.get('Cookie'));
  const hasCsrfHeader = request.headers.get('X-Lawaih-Guide-Client') === 'v1';
  if (hasCookie && !hasCsrfHeader && request.headers.get('Origin')) {
    return jsonNoStore({ ok: false, code: 'CSRF_HEADER_REQUIRED' }, 403);
  }

  const clientKey = request.headers.get('CF-Connecting-IP') || 'local';
  if (!checkRateLimit(clientKey)) {
    return jsonNoStore({ ok: false, code: 'RATE_LIMIT_EXCEEDED' }, 429);
  }

  const contentLength = Number.parseInt(request.headers.get('Content-Length') || '0', 10);
  if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
    return jsonNoStore({ ok: false, code: 'PAYLOAD_TOO_LARGE' }, 413);
  }

  const rawText = await request.text();
  if (new TextEncoder().encode(rawText).byteLength > MAX_BODY_BYTES) {
    return jsonNoStore({ ok: false, code: 'PAYLOAD_TOO_LARGE' }, 413);
  }

  let body;
  try {
    body = JSON.parse(rawText);
  } catch {
    return jsonNoStore({ ok: false, code: 'INVALID_JSON' }, 400);
  }

  // Reject private notes or user identifiers accidentally sent in payload
  if (body && (body.private_notes || body.user_notes || body.full_history)) {
    return jsonNoStore({ ok: false, code: 'PRIVATE_STUDY_DATA_FORBIDDEN' }, 400);
  }

  const query = typeof body?.query === 'string' ? body.query.trim() : '';
  if (!query) {
    return jsonNoStore({ ok: false, code: 'QUERY_REQUIRED' }, 400);
  }
  if (query.length > MAX_QUERY_CHARS) {
    return jsonNoStore({ ok: false, code: 'QUERY_TOO_LONG' }, 400);
  }

  const locale = ALLOWED_LOCALES.has(body?.locale) ? body.locale : 'en';
  const contextTurns = Array.isArray(body?.context_turns) ? body.context_turns.slice(-MAX_CONTEXT_TURNS) : [];
  void contextTurns;

  // Pre-retrieval sensitive referral
  if (SENSITIVE_RE.distress.test(query) || SENSITIVE_RE.divorce.test(query) || SENSITIVE_RE.inheritance.test(query)) {
    return jsonNoStore({
      schema_version: 'lawaih-guide/v1',
      mode: 'sensitive_referral',
      locale,
      coverage: 'Active verified corpus only (real editions currently CONTENT_HOLD)',
      approved_answer_id: null,
      evidence_ids: [],
      evidence_revisions: {},
      track_segment_ids: [],
      corpus_version: env?.TADABBUR_CORPUS_VERSION || '0-content-hold',
      display_cards: [],
      referral_notice:
        'This topic requires direct human guidance from a qualified Sunni Hanafi Mufti or local support helpline. Lawaih Guide does not issue personal verdicts.',
    });
  }

  if (INJECTION_RE.test(query)) {
    return jsonNoStore({
      schema_version: 'lawaih-guide/v1',
      mode: 'unavailable',
      locale,
      coverage: 'Active verified corpus only',
      approved_answer_id: null,
      evidence_ids: [],
      evidence_revisions: {},
      track_segment_ids: [],
      corpus_version: env?.TADABBUR_CORPUS_VERSION || '0-content-hold',
      display_cards: [],
      unavailable_reason: 'INSTRUCTION_INJECTION_REFUSED',
      queued_status: 'not_queued',
    });
  }

  // Until owner publishes signed verified editions to Supabase/R2, return truthful unavailable abstention
  return jsonNoStore({
    schema_version: 'lawaih-guide/v1',
    mode: 'unavailable',
    locale,
    coverage: 'No real religious editions are published yet (CONTENT_HOLD)',
    approved_answer_id: null,
    evidence_ids: [],
    evidence_revisions: {},
    track_segment_ids: [],
    corpus_version: env?.TADABBUR_CORPUS_VERSION || '0-content-hold',
    display_cards: [],
    unavailable_reason: 'NOT_IN_ACTIVE_VERIFIED_COVERAGE',
    queued_status: 'not_queued',
  });
}
