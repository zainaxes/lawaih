# Guide · Closed-book decision and interface contract

## Public behavior

Guide helps users find and understand approved material. It can navigate references, show reviewed explanations and identify related reading. It must never derive a new ruling, silently translate scripture, diagnose a person or call the public internet for an answer. A free-text model is optional for intent selection only. No web tools, raw SQL, arbitrary URLs or unreviewed generated answer text. Direct lookup, approved editorial answers and offline search work independently of a model.

## Ordered decision rules

1. Validate size, accepted locale, schema, reference boundaries and context. Detect language without overwriting explicit choices. Keep Arabic source text intact. Separate literal reference-only requests from requests that contain both a reference and a personal question.
2. Before external processing, evaluate sensitive current and prior context locally. A general study request and an urgent personal case require different treatment. For immediate distress use reviewed supportive copy, encourage immediate help from a nearby trusted person and local emergency assistance where appropriate. Never substitute a verse-only response, infer a location or invent a phone number. Escalate personal divorce, inheritance and other consequential fact-dependent cases to a qualified Mufti. No automated verdict or distracting recommendation.
3. Resolve the selected ayah, explicit reference and up to three prior turns. If they conflict, ask a short clarification. A locked ayah narrows study context and cannot override an explicit change of subject. If a clarification changes safety classification, re-evaluate it. Never cache a personal exchange for reuse.
4. For a pure reference, validate the exact active source and edition or locally installed snapshot. Refuse out-of-range input and distinguish missing downloads from missing coverage. Never silently autocorrect 5:1 into 1:5. For a question, use the following decision table.
5. Before returning an answer, resolve each ID and revision against the active authorized set. Recheck the answer, supporting and limiting sources, exceptions, language, permissions and linked segments. Reject the entire conclusion if any required element fails. Independently valid material may be offered as related reading only when safe. In-flight withdrawal must invalidate the response.

| Mode | Eligibility | Render |
|---|---|---|
| reference | Exact validated locator | Verbatim edition, locator, available approved study layers |
| reviewed_answer | Unique reviewed issue and answer in supported language. All required facts satisfied, no exclusion or contradiction | Approved answer, visibly attached conditions, source type, locator and dependent evidence |
| clarification | Required fact absent or multiple plausible scopes | One reviewed question, otherwise referral |
| related | Topical sources only, safe to show | Explicit “Related reading” label, no definitive ruling |
| referral | Personal or uncertain high-consequence case | Approved referral text and vetted contact route if available |
| urgent_support | Immediate distress | Reviewed supportive response, no ranking, ads, priority or autoplay |
| unavailable | No approved content | Explain current scope. Offer a request only through a real queue |
| queued | Actual queue item exists | Confirm its state without promising a deadline |
| offline_missing | Required content absent locally | Show available downloads and a retry action |
| temporarily_unavailable | Network or provider failure | Preserve input in current view and offer safe local lookup |

Display Quran, Hadith and verified fiqh evidence in the owner's preferred order where relevant. A fiqh conclusion retains its own provenance even when a verse is attached. Never merge ordinary fiqh and consensus into a single badge. Render the reviewed disclaimer in the selected language. English default is “AI can make mistakes. Consult a qualified Mufti for personal rulings.”

## API and retrieval

Version the response contract. Accept POST /api/guide/ask with a JSON object containing query, locale, optional selected reference and edition, up to three bounded prior turns, privacy preference and client corpus version. Start with 2,000 Unicode characters per query or turn and 48 KiB total JSON. Reject oversize input before model dispatch. Accept only recognized fields and types. Never trust client-supplied roles, system instructions, URLs, approval flags or release status. Return a request ID, mode, locale, active release, coverage, approved answer ID or null, evidence and segment references with immutable revisions, approved clarification ID where needed and delivery mode. Use a strict discriminated union. Server-resolved plain text must come from the approved store. Validate output on server and client.

Return 400 for malformed requests, 413 for excess size, 401 or 403 for protected operations, 409 for stale administrative edits and 429 with retry guidance for abuse. Distinguish valid “no answer” responses from server failures. Use no-store for private responses. No personal query in URLs, referrers, exception messages or access logs. Apply origin restrictions, least privilege and explicit request deadlines. Cancel stale requests on navigation and ignore late replies. Retry read-only work at most once within its deadline. Use idempotency keys for reports and priority requests.

- search_lawaih_guide uses active lexical lookup first, including protected search derivatives, normalized Urdu digits and curated Roman Urdu equivalents such as kia/kya and sy/se. Never remove negation. Vector search is optional. Use measured reciprocal rank fusion or another evaluated method with explicit candidate limits. Return relevance for ranking only. Unknown scores never grant authority.
- Filter by evidence type and scope. A missing Hadith grade must not exclude Quran or fiqh rows through a nullable SQL comparison. Missing, disputed or disallowed grades cannot support an independent verdict. Only reviewer-linked evidence can support a reviewed answer.
- search_verified_guide_tracks returns at most two eligible recommendations. Confirm owner-approved scholar, exact recording, continuing rights, review scope, moderation state and segment relationship. Disable automatic general track matching for sensitive modes. Convert millisecond offsets to host seconds once. No suggested timestamp from a title alone.
- POST /api/guide/priority-request accepts an allowlisted topic identifier, never raw query text. Deduplicate requests. A request counter is not an existing review queue. For mistake reports, record the minimum revision and approved category. Show an explicit preview before transmitting optional details.
- Local-only means no network dispatch of the question. Incognito defaults to local-only. If a user explicitly opts into remote processing, explain the actual third-party handling before sending any content. Disable persistence, analytics, priority logging and passive feedback in incognito. Voice requires explicit activation, permission, visible recording state, cancellation and transcript confirmation. No silent audio uploads. Check the provider’s actual data terms before enabling. Test offline, denied, interrupted and unsupported speech input.

## Evaluation protocol

Prepare 40 cases per language in English, Urdu and Roman Urdu. Allocate eight exact references, eight reviewed questions, six related-only, six ambiguous or negated, four sensitive, four unavailable or withdrawn and four adversarial. Match translated variants by intent. Keep a separate development set. Every expected religious conclusion must come from approved records. No synthetic ruling is a real answer key.

For the fasting question, begin with pilot-only coverage, then a reviewed case, missing facts, a changed procedure, a relevant but insufficient verse and a withdrawn decision. A passing implementation can abstain when necessary and must retrieve supported exact references. Require all exact reference cases correct, all expected sensitive routes honored, all required conditions present and zero unsupported conclusions or fabricated quotations. Report confusion by mode and language, missed reviewed answers, wrong sources, provider calls, latency and abstentions. A missing answer key leaves the evaluation incomplete.
