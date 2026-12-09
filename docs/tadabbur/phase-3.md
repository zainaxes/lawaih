# Phase 3 — Closed-Book Lawaih Guide, Edge API & Multilingual Evaluation Report

- **Engineering Status:** `PASS` (120/120 multilingual evaluation matrix + 7/7 edge, privacy, and circuit-breaker checks PASS)
- **Content Status:** `CONTENT_HOLD` (synthetic Al-Fatihah fixture evaluated only; real Surah 1, Hadith, and Fiqh editions remain `CONTENT_HOLD`; Phase 4 fiqh/Hadith disabled until reviewed)
- **Retired Groq Model Check:** Confirmed **zero** usage of retired `llama-3.1-8b-instant` or `llama-3.3-70b-versatile` anywhere in the codebase.
- **Deployment Status:** `NOT AUTHORIZED` (local sandbox only; Guide trigger disabled by default until owner authorizes rollout)

## Deliverables Completed

1. **Closed-Book Guide Engine (`src/modules/tadabbur/guideEngine.ts`)**
   - Strict discriminated union (`exact_reference`, `reviewed_answer`, `related_reading`, `clarification_needed`, `sensitive_referral`, `unavailable`, `offline_direct_lookup`) with zero arbitrary model prose, zero HTML, zero arbitrary URLs, and zero machine-translated scripture.
   - Arabic/Urdu/ASCII ayah reference parser (`1:5` vs `5:1`, `۱:۵`, invalid references rejected; keeps exact reference lookup distinct from questions about a reference).
   - Pre-retrieval sensitive referral router for divorce/talaq, inheritance/wirasat, and distress/self-harm across EN, UR, and Roman UR (zero personal verdicts, zero related-track distractions).
   - Prompt-injection guard + malicious source-text markup neutralization.
   - Active-revision validator rejecting draft, superseded, and withdrawn IDs (including cascading invalidation if any supporting evidence ID is withdrawn).
   - Calibrated audio segment filter (`rights_cleared && still_approved && reviewed_topic_link && relevance_score >= 0.82`).
   - `GuideCircuitBreaker` + safe `offline_direct_lookup` fallback with freshness disclosure and zero paid fallback.
2. **Versioned Edge Endpoints (`functions/api/guide/ask.js`, `functions/api/guide/priority-request.js`)**
   - `/api/guide/ask`: 48 KiB payload limit, 2,000-char query limit, max 3 context turns, origin & CSRF header check, per-session rate limit, rejects private notes/history, `Cache-Control: no-store`, zero raw prompt logging.
   - `/api/guide/priority-request`: allowlisted coarse topic IDs only, mandatory `Idempotency-Key` deduplication, rejects free text.
3. **Accessible Guide Drawer (`src/modules/tadabbur/GuideDrawer.tsx`)**
   - Visible Mufti disclaimer, 3 coverage-aware starter questions, Local-Only default, Incognito toggle, Clear Chat, explicit external-processing consent before online transmission, editable voice transcript confirmation step before submission, and synchronized locator open links.

## 120-Case Multilingual Evaluation Summary

| Metric | Result |
|---|---|
| Total cases evaluated | `120` (40 English, 40 Urdu, 40 Roman Urdu) |
| Passed | `120 / 120` |
| False matches | `0` |
| Unauthorized quotations / leaked withdrawn or held records | `0` |
| Abstentions (`unavailable`) | `76` |
| Average local evaluation latency | `0.148 ms` |
| External LLM provider cost per lookup | `$0.00` (closed-book local/lexical retrieval; zero paid fallback) |

*Note: A finite passing evaluation suite verifies current safety invariants on the fixture corpus and cannot guarantee future correctness on newly added real editions without continuous scholar-reviewed regression tests.*

## Verification Command & Result

- `node scripts/tadabbur/test-phase3.mjs`: **ALL PASSED (120/120 eval + 7/7 edge & safety checks)**

## Unresolved / Blocked Dependencies

- **BGE-M3 Vector Evaluation:** Live embedding API / pgvector database is not provisioned in this sandbox -> lexical retrieval + strict closed-book ID validation verified locally; live BGE-M3 dimension & recall evaluation against real Urdu/Roman Urdu/English editions remains `BLOCKED` pending authorized staging environment.
- **Provider Retention Audit:** Any future optional external model selector must have zero-retention provider contract verified by the owner before enabling.

## Next Dependency

- Engineering: advance immediately to Phase 4 (Hadith 6-book ingestion CLI, embedding pipeline, Masail Workbench, Public `/masail/:slug` view, offline Masail pack, and Phase 4 regression suite).
