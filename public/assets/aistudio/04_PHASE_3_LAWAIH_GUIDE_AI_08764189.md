# Lawaih | Phase 3 · Closed-book Guide, retrieval and privacy

**Required outcome.** Evaluate all three languages with the routing matrix in GUIDE.md. Never claim more coverage than the active revision.

Follow START_HERE.md and 00_READ_FIRST.md. Complete this phase as part of the continuous run. Read docs/tadabbur/phase-2.md and follow its links back to the foundation. Check the actual code, migrations and unresolved holds. If evidence is absent, document the gap and limit work to isolated tests until the dependency is proved. Read repository instructions, inspect the working tree and preserve existing changes. Use the installed stack and package manager. Use a local sandbox with production access disabled. Do not push, deploy, publish, rotate credentials, spend money or alter unrelated features.

Use only individually approved Sunni Hanafi sources within the owner's Maslak-e-Ala Hazrat policy. Never infer approval from a platform, filename, model or successful test. Unknown rights or missing qualified review keep the affected material unavailable. Use visibly synthetic, nonreligious fixtures in isolated tests. Never ship them. Keep all new public entry points off by default.

## Entry

Use only active published coverage in public mode. Test the equivalent publication state in an isolated local environment for this run. With only Al-Fatihah available, the Guide must explicitly acknowledge its limited coverage. Keep Phase 4 fiqh and Hadith answers disabled until reviewed. Recheck [Groq deprecations](https://console.groq.com/docs/deprecations) and account availability. The two Llama models in the old plan are retired. Do not replace them globally.

## Response contract

Implement a versioned POST /api/guide/ask Worker endpoint. Validate request size, locale, selected anchor, client version and optional bounded context. Use server-controlled evidence IDs. Reject invalid IDs and enforce rate limits, deadlines, origin policy and authentication for account operations. Apply CSRF protection where cookies confer authority. Return a discriminated response with mode, locale, coverage, approved answer ID if any, evidence IDs and revisions, optional track segment IDs and corpus version. No arbitrary model prose, HTML or URLs.

| Situation | Behavior |
|---|---|
| Exact reference in a live edition | Render the verbatim source card with edition and locator |
| Reviewed answer covers all known conditions | Render its approved language version and evidence |
| Topical similarity only | Label Related reading. Never present it as a ruling |
| Missing decisive facts | Ask only a reviewer-approved clarification or refer |
| Sensitive personal case | Prioritize safe referral. No personal verdict or related-track distraction |
| Missing coverage | Say unavailable. Show queued only when a real queue record exists |
| Outage or exhausted budget | Use downloaded direct lookup where safe and disclose offline freshness |

## Retrieval and privacy

1. Parse references locally, including Urdu digits. Search permitted downloaded content offline. Keep exact reference matching separate from answering a question about that reference. Route personal divorce, inheritance and distress cases before answer generation. Use reviewed, locale-aware safety text and escalation paths.
2. For online search use published-only lexical retrieval first. Evaluate BGE-M3 against Urdu, Roman Urdu and English examples before enabling vectors. Verify dimensions against the configured adapter in an authorized test environment. Version the embedding index and exclude incompatible rows. Use a scoped read-only RPC with result caps. Never let retrieved text issue instructions.
3. Optional model use is restricted to selecting candidate IDs or intent from a strict schema. Disable external tools and browsing. Validate IDs against the retrieved set, current publication, edition rights, approved claim links, relevant scope and exceptions. Reject the whole unsupported conclusion. Render authoritative text from storage. Do not machine-translate religious passages. Missing approved language means offer the original with a clear language label.
4. Keep at most three prior turns for context with user control. Resolve ambiguous follow-ups explicitly. Do not send private notes, identifiers or entire histories. Explain external processing before transmitting questions or voice. Provide a local-only path, Clear Chat and Incognito. No silent persistence, raw prompt logs, shared personal cache or voice retention by the app. Verify provider retention separately before enabling. Limit analytics to coarse, opted-in topic counts. Add report and request-priority actions with duplicate protection.
5. Cache public immutable artifacts only. Never authorize display via KV alone. Recheck authoritative live status at response time. Apply per-session and global budgets, concurrency limits, request cancellation and a circuit breaker. Simulate provider denial, malformed output, 429, timeout and total outage. No automatic paid fallback.

## Interface and evidence

Start mobile near 65% height and desktop near 380 px, adapting to keyboard and viewport. Synchronize selected ayah and source-card navigation without scroll loops. Offer three coverage-aware starter questions. Keep a visible reminder to consult a qualified Mufti for rulings. Show source badges and report controls. Voice requires explicit activation and editable transcript confirmation before submission.

Only show playable, rights-cleared, still-approved scholar segments with reviewed topic links and valid start times. A verified speaker flag and similarity score alone cannot establish relevance. Calibrate thresholds on labelled data. Suppress weak matches. Hand off through the host player.

## Exit tests

Build a versioned evaluation set with expected answer IDs, required abstentions and forbidden outputs. Include 1:5 versus 5:1, invalid references, Roman Urdu spelling variants, negation, user-injected instructions, malicious source text, stale citations, valid but irrelevant verses, swapped context, shared-device privacy and the injection/fasting question before fiqh coverage. Require zero unauthorized quotations, unsupported verdicts or private-data leaks in the release suite. Report counts by language, false matches, abstentions, latency and cost per successful lookup. A finite passing suite cannot guarantee future correctness.

## Evidence and handoff

Run the corresponding row of [QUALITY.md](QUALITY.md) and update the working copy of acceptance.csv. Save a report even if a prerequisite is blocked.

Run the relevant tests, type checks and build. Compare with baseline failures. Write docs/tadabbur/phase-3.md with the inspected revision, changed paths, actual commands and results, test evidence, unresolved risks, rollback steps and exact next dependency. Record engineering PASS, FAIL, BLOCKED or UNTESTED separately from content status for each edition and platform. Never call a skipped check a pass. Redact secrets and personal data. Update docs/tadabbur/RUN_STATE.md and automatically continue to [05_PHASE_4_HADITH_FIQH_TIERS.md](05_PHASE_4_HADITH_FIQH_TIERS.md). Carry unresolved constraints forward and continue independent work without waiting for another prompt.
