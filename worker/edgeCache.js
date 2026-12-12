/**
 * Taffarus Phase 6 — Module 3a: Viral-Scale Edge SWR Cache & 250ms DB Circuit Breaker
 *
 * Implements:
 *  - Cloudflare Edge Cache (`caches.default`) Stale-While-Revalidate wrapper
 *    for public/anonymous Home shelves, Trending, Jumu'ah hero & lyric JSONs (cuts DB reads 80-90%)
 *  - 250ms DB Latency Circuit Breaker that gracefully fails over to cached/safe fallback
 *    instead of cascading timeouts during traffic spikes
 */

const CIRCUIT_STATE = {
  consecutiveFailures: 0,
  openUntilMs: 0,
};

const FAILURE_THRESHOLD = 4;
const OPEN_COOLDOWN_MS = 15_000;

export function resetDbCircuitBreaker() {
  CIRCUIT_STATE.consecutiveFailures = 0;
  CIRCUIT_STATE.openUntilMs = 0;
}

export function getDbCircuitState() {
  return {
    consecutiveFailures: CIRCUIT_STATE.consecutiveFailures,
    isOpen: Date.now() < CIRCUIT_STATE.openUntilMs,
    openUntilMs: CIRCUIT_STATE.openUntilMs,
  };
}

/**
 * Wraps an async DB operation with a strict timeout (default 250ms) and rolling circuit breaker.
 * If the circuit is open or the query exceeds `timeoutMs`, invokes `fallbackFn` cleanly.
 */
export async function withDbCircuitBreaker(
  producerFn,
  { timeoutMs = 250, fallbackFn = () => null } = {}
) {
  const now = Date.now();
  if (now < CIRCUIT_STATE.openUntilMs) {
    return { ok: false, degraded: true, reason: 'circuit_open', value: await fallbackFn() };
  }

  let timerId = null;
  try {
    const result = await Promise.race([
      Promise.resolve().then(producerFn),
      new Promise((_, reject) => {
        timerId = setTimeout(() => reject(new Error('DB_CIRCUIT_TIMEOUT')), timeoutMs);
      }),
    ]);
    if (timerId) clearTimeout(timerId);
    CIRCUIT_STATE.consecutiveFailures = 0;
    return { ok: true, degraded: false, value: result };
  } catch (err) {
    if (timerId) clearTimeout(timerId);
    CIRCUIT_STATE.consecutiveFailures += 1;
    if (CIRCUIT_STATE.consecutiveFailures >= FAILURE_THRESHOLD) {
      CIRCUIT_STATE.openUntilMs = Date.now() + OPEN_COOLDOWN_MS;
    }
    return {
      ok: false,
      degraded: true,
      reason: err?.message === 'DB_CIRCUIT_TIMEOUT' ? 'timeout_250ms' : 'db_error',
      value: await fallbackFn(),
    };
  }
}

/**
 * Stale-While-Revalidate wrapper over Cloudflare Edge Cache (`caches.default`).
 * Only caches safe public/anonymous GET JSON responses (never authenticated user data!).
 */
export async function withEdgeSwrCache(
  cacheKeyUrl,
  ctx,
  producerFn,
  { freshTtlSec = 60, staleTtlSec = 600 } = {}
) {
  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheReq = new Request(cacheKeyUrl, { method: 'GET' });

  if (cache) {
    try {
      const cached = await cache.match(cacheReq);
      if (cached) {
        const cachedAt = Number(cached.headers.get('X-Lawaih-Cached-At') || 0);
        const ageSec = cachedAt > 0 ? (Date.now() - cachedAt) / 1000 : 0;

        if (ageSec <= freshTtlSec) {
          const hitHeaders = new Headers(cached.headers);
          hitHeaders.set('X-Lawaih-Cache', 'HIT');
          return new Response(cached.body, { status: cached.status, headers: hitHeaders });
        }

        if (ageSec <= staleTtlSec) {
          if (ctx && typeof ctx.waitUntil === 'function') {
            ctx.waitUntil(
              Promise.resolve()
                .then(producerFn)
                .then(async (freshRes) => {
                  if (freshRes && freshRes.ok) {
                    const storeHeaders = new Headers(freshRes.headers);
                    storeHeaders.set('Cache-Control', `public, max-age=${staleTtlSec}`);
                    storeHeaders.set('X-Lawaih-Cached-At', String(Date.now()));
                    await cache.put(
                      cacheReq,
                      new Response(freshRes.clone().body, {
                        status: freshRes.status,
                        headers: storeHeaders,
                      })
                    );
                  }
                })
                .catch(() => {})
            );
          }
          const staleHeaders = new Headers(cached.headers);
          staleHeaders.set('X-Lawaih-Cache', 'STALE');
          return new Response(cached.body, { status: cached.status, headers: staleHeaders });
        }
      }
    } catch {
      // Cache lookup failed; fall through to origin
    }
  }

  const originRes = await producerFn();
  if (cache && originRes && originRes.ok) {
    try {
      const storeHeaders = new Headers(originRes.headers);
      storeHeaders.set('Cache-Control', `public, max-age=${staleTtlSec}`);
      storeHeaders.set('X-Lawaih-Cached-At', String(Date.now()));
      const putPromise = cache.put(
        cacheReq,
        new Response(originRes.clone().body, { status: originRes.status, headers: storeHeaders })
      );
      if (ctx && typeof ctx.waitUntil === 'function') {
        ctx.waitUntil(putPromise);
      } else {
        await putPromise;
      }
    } catch {
      // Non-blocking cache store error
    }
  }

  const outHeaders = new Headers(originRes.headers);
  outHeaders.set('X-Lawaih-Cache', 'MISS');
  return new Response(originRes.body, { status: originRes.status, headers: outHeaders });
}
