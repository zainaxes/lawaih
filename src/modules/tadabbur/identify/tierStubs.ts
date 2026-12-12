/**
 * Taffarus Unified Audio Identifier — Tier 3 Phase-Locked Stub
 *
 * PHASE 2 SCOPE LOCK:
 *  - Tier 2 (Taffarus Catalog Matcher + Noisy-Quran Cloud Boost) is ACTIVE in `tier2LawaihMatcher.ts`.
 *  - Tier 3 (Internet Fallback Search) remains a strictly typed no-op stub until Phase 3.
 *  - Zero external browser redirects, external search URLs, or catalog request table writes in Phase 2.
 */

import type { Tier3FallbackRequest, Tier3FallbackResult } from './types';

export { runTier2LawaihMatch } from './tier2LawaihMatcher';

/**
 * Phase 3 extension point: guarded internet fallback lookup when Tiers 1 and 2 find no match.
 * Receives `{ transcript, detected_language, cleaned_query }` and returns a clean no-op stub in Phase 2.
 */
export async function runTier3InternetFallback(
  _request: Tier3FallbackRequest
): Promise<Tier3FallbackResult> {
  return {
    tier: 3,
    matched: false,
    reason: 'not_implemented_phase_3',
  };
}
