/**
 * Lightweight per-isolate sliding-window rate limiter keyed by client IP + route bucket.
 * Returns HTTP 429 application/json when limit exceeded.
 */

const BUCKETS = new Map();
const MAX_TRACKED_KEYS = 4000;

export function getClientIp(request) {
  return (
    request?.headers?.get?.('CF-Connecting-IP') ||
    request?.headers?.get?.('X-Lawaih-Client-IP') ||
    (request?.headers?.get?.('X-Forwarded-For') || '').split(',')[0].trim() ||
    'unknown'
  );
}

export function checkRateLimit(request, { bucket = 'default', maxRequests = 60, windowMs = 60_000 } = {}) {
  const ip = getClientIp(request);
  const now = Date.now();
  const key = `${bucket}:${ip}`;

  if (BUCKETS.size > MAX_TRACKED_KEYS) {
    for (const [k, entry] of BUCKETS) {
      if (now - entry.windowStart >= windowMs) {
        BUCKETS.delete(k);
      }
      if (BUCKETS.size <= MAX_TRACKED_KEYS * 0.75) break;
    }
  }

  let entry = BUCKETS.get(key);
  if (!entry || now - entry.windowStart >= windowMs) {
    entry = { windowStart: now, count: 0 };
    BUCKETS.set(key, entry);
  }

  entry.count += 1;
  const remaining = Math.max(0, maxRequests - entry.count);
  const resetSec = Math.max(1, Math.ceil((entry.windowStart + windowMs - now) / 1000));

  if (entry.count > maxRequests) {
    return {
      allowed: false,
      response: new Response(
        JSON.stringify({
          ok: false,
          error: 'Rate limit exceeded. Please retry shortly.',
        }),
        {
          status: 429,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            'X-Content-Type-Options': 'nosniff',
            'Retry-After': String(resetSec),
            'X-RateLimit-Limit': String(maxRequests),
            'X-RateLimit-Remaining': '0',
            'X-RateLimit-Reset': String(resetSec),
          },
        }
      ),
    };
  }

  return {
    allowed: true,
    headers: {
      'X-RateLimit-Limit': String(maxRequests),
      'X-RateLimit-Remaining': String(remaining),
      'X-RateLimit-Reset': String(resetSec),
    },
  };
}
