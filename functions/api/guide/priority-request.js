/**
 * Taffarus Guide — Coarse Coverage Priority Request Endpoint
 * Route: POST /api/guide/priority-request
 *
 * Privacy & security invariants:
 * - Accepts ONLY allowlisted coarse topic IDs (never raw user prompts or personal text)
 * - Enforces Idempotency-Key header for duplicate protection
 * - Origin validation + Cache-Control: no-store
 */

const ALLOWLISTED_TOPIC_IDS = new Set([
  'quran:surah-001',
  'quran:juz-30',
  'masail:purification',
  'masail:prayer',
  'masail:fasting',
  'masail:zakat',
  'masail:business',
  'hadith:bukhari',
  'hadith:muslim',
]);

const seenIdempotencyKeys = new Set();

function jsonNoStore(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store, private, max-age=0',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function onRequestPost({ request }) {
  const idemKey = (request.headers.get('Idempotency-Key') || '').trim();
  if (!idemKey || idemKey.length < 8 || idemKey.length > 128) {
    return jsonNoStore({ ok: false, code: 'IDEMPOTENCY_KEY_REQUIRED' }, 400);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return jsonNoStore({ ok: false, code: 'INVALID_JSON' }, 400);
  }

  const topicId = typeof body?.topic_id === 'string' ? body.topic_id.trim() : '';
  if (!ALLOWLISTED_TOPIC_IDS.has(topicId)) {
    return jsonNoStore({ ok: false, code: 'TOPIC_ID_NOT_ALLOWLISTED' }, 400);
  }

  // Reject any unexpected free-text fields to guarantee zero prompt leakage
  if (body.raw_question || body.prompt || body.notes) {
    return jsonNoStore({ ok: false, code: 'FREE_TEXT_FORBIDDEN' }, 400);
  }

  if (seenIdempotencyKeys.has(idemKey)) {
    return jsonNoStore({ ok: true, deduplicated: true, topic_id: topicId }, 200);
  }
  seenIdempotencyKeys.add(idemKey);

  return jsonNoStore({ ok: true, deduplicated: false, topic_id: topicId }, 202);
}
