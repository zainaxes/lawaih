# Data, access and release contract

## Logical schema for the implementation agent

Implement additive, versioned migrations against the inspected schema. The following names are logical names. Map existing tables explicitly. Preserve existing identifiers and ownership. Use the installed PostgreSQL conventions for UUIDs, timestamps and migrations. Test both clean installation and upgrade from a representative prior database. Do not hide an incompatible existing table with IF NOT EXISTS.

| Entity | Required fields and constraints |
|---|---|
| quran_surahs | surah_id 1–114 primary key, expected_count positive, header flag, numbering_scheme. Enforce counts from the reviewed convention. For this profile chapters 1 and 9 have no separate opening header. Never remove a counted verse |
| quran_ayahs | stable composite key surah_id, ayah_number. Validate upper bound against the chapter in the write path and database constraint trigger. Reference anchors from user data with delete restricted |
| content_editions | stable slug, kind, work, source language, locale tag, direction, script, translation and editorial credits, numbering system, publisher and rights reference. Kinds include script, translation, commentary, context, glossary, layout, font, recitation, timing, brief, Hadith, ruling and reviewed answer. Default inactive and unreviewed. Uniqueness of selected defaults by kind, locale and script |
| source_artifacts and usage_grants | exact source, export flags, retrieval time, byte length, SHA-256, permission evidence ID, scope of permitted operations, geography, effective dates, expiry and withdrawal. Keep grant documents private. Allow distinct permissions per asset and use |
| edition_revisions | revision UUID, edition, parent revision, immutable source and parser digests, payload digest, creator, state and creation time. Unique edition plus revision. A changed payload always gets a fresh revision |
| verse_texts and verse_layout | revision plus stable anchor. Exact original script bytes and verse digest. Derivative search key stored separately. Page, juz, quarter, ruku, manzil, sajdah and header metadata tied to layout and numbering convention. Store localized names and briefs outside the chapter table |
| quran_words and token_maps | script revision, anchor, local position, original token offsets and stop marks. Map ordered spans to stable word anchors with explicit splits and joins. Enforce bounds, exact reconstruction, no orphan positions or unexplained overlaps |
| ayah_texts and word_meanings | revision, start/end anchors, passage ID, exact content, locator, optional root. Validate ordered ranges and every endpoint. Reference one passage from multiple ayahs. Represent absent or unreviewed content in coverage records, never an empty text row |
| reciter_audio_timings | recording ID and exact digest, timing revision, edition, reference, time origin, duration_ms, ordered segment positions and reviewed mapping status. Support per-verse and full-chapter sources without assuming the same clock |
| knowledge_entries | stable entry ID plus revision, type, language, immutable source text or approved answer, locator, publication scope and optional slug. Separate source excerpts from reviewed conclusions. Unique active slug per locale. Reuse anchors for Quran references |
| hadith_records and grades | edition, volume, chapter, sequence, locator as text, variant, chain, body, review record. Preserve repeated reports. Attribute each assessment to its own source, grader and scope. Missing grades stay unknown |
| reviewed_issues and knowledge_relations | canonical issue ID, fact requirements, alternatives, exceptions, escalation, language variant and approval. Directed typed edges between exact revisions for supports, limits, contextualizes, conflicts and related. Reject invalid self-links. Require explicit proof for a consensus designation |
| search_embeddings | key by entry revision, model, model version and preprocessing version. Separate dimension-compatible physical indexes. Keep original entries searchable without vector availability. Never overwrite a live embedding during migration |
| user_study_folders, notes, bookmarks, progress | owner ID, stable target type and ID, local UUID, revision counter, server timestamp and deletion marker. Enforce unique owner plus folder ID and composite owner/folder relationship. Deleting a folder must retain notes and other owners’ records |
| reviewer_grants, verification_logs | scoped role, subject, locale, validity, grantor, revocation, authenticated actor, decision, printed or digital source locator, reviewed digest, timestamp and reason. Append decisions. Never overwrite a previous decision |
| releases, release_items, active_release, withdrawals | monotonic sequence, prior sequence, environment, signed manifest digest, exact included revisions, dependency edges, immutable withdrawal reason and current pointer. Separate release sequence from schema version |
| mistake_reports and topic_counts | minimal target and release IDs, report reason and triage state. Optional user-supplied details must remain private. Allowlisted coarse topics only. No raw questions as keys |

Create foreign-key indexes, unique idempotency constraints and measured indexes for active releases, lexical lookup and reviewer queues. Confirm query plans on representative volumes. Authorize read access through active-release membership, never status or edition flags alone. Bound vector limits server-side. Use separate migration paths for different vector dimensions. For an embedding upgrade build a parallel index, validate recall and coverage, switch the active model pointer transactionally and retain a safe fallback.

## State transitions and privileges

1. Ingestion creates draft revisions. The editor submits a frozen digest for in_review. The reviewer can reject with a reason or sign a scoped verification. Edits after submission create a new draft. Roles and approvals must still be valid at activation.
2. A reviewer independent of the contributor verifies the exact payload. Require a qualified Mufti's recorded approval for rulings. Only an authorized publisher can activate verified material. A publisher cannot substitute for a missing independent review. Protect against one person approving their own submission through multiple roles.
3. Publication changes membership and release state, never the payload. Withdrawal deactivates affected dependencies, including search results, derived answers, linked media and share previews. Restoration requires a new valid release. The indexer cannot promote a record. Log all attempts and role changes without recording private questions.

| Principal | Allowed | Deliberately test denial |
|---|---|---|
| Guest | Active public projection, local study, rate-controlled report endpoint | Direct report table read, drafts, role writes, private objects |
| Account owner | Own notes, folders, progress and explicit sync | Read or link another account’s folder, spoof owner, resurrect deleted data |
| Editor | Create revision, edit own draft through authorized functions | Edit live payload, self-verify or publish |
| Scoped reviewer | Read assigned evidence, accept or reject within scope | Read private notes, grant roles, approve stale digest or publish |
| Publisher | Activate independently verified snapshot or withdraw | Skip review, restore revoked content or alter signed evidence |
| Indexer and pack builder | Read specifically assigned source snapshot and write isolated derived output | Change approval status, enumerate user data or activate release |
| Backup worker | Export explicit approved snapshot to private storage | Public listing, client access, auth or personal-data export |

Enable row security for exposed tables and test views, joins and RPCs under restricted sessions. Revoke unnecessary grants and function execution. Prefer caller rights. Where elevated functions are necessary, pin search path, qualify objects, authorize internally, restrict callers and audit writes. Use server-controlled grants rather than editable profile metadata. Guard administrative endpoints against cross-site writes, replay and stale form submissions. A hidden menu or CORS rule is insufficient.

## Local CLI deliverables

Provide repository-native equivalents for ingest-surah-draft, verify-surah, build-surah-pack, rollback-surah-pack, backup-verified-corpus, embed-knowledge-entries and ingest-hadith-tier2. Document exact commands in the repository after implementation. Each must identify the local target, input paths, revision and result. Require explicit pack paths. Provide dry-run, idempotency evidence, machine-readable errors and nonzero exit on failed mandatory checks. Fixture trust roots can never satisfy release mode. The verifier checks untouched input bytes before decoded verse hashes. A Unicode mismatch is a review event, never an automatic rewrite.

## Release transaction and offline recovery

- Prepare immutable objects under tadabbur/packs/objects/{sha256}. Store approved media by content digest, never by a mutable chapter filename. Keep unpublished assets in private staging. Put backups in a separately private bucket with separate credentials. Deny anonymous access at every origin.
- Sign the exact UTF-8 manifest bytes with an established library and a protected signing identity. Bind format, environment, sequence, prior sequence, minimum reader version, key ID, edition and source digests, byte lengths, decoded limits, dependencies, revocations, locale and attribution. Validate the detached signature against pinned public keys before trusting URLs. Test rotation, compromised key denial, unknown key and replay. No private keys in the app.
- Upload and re-read staged objects, check signed digests and all review/rights records, then compare-and-swap the active database pointer in a single transaction. A failed concurrent publisher must rebase. Serve the active manifest through a server check. Never try to commit object storage and Postgres as one transaction. Clean unreferenced private objects only after a recovery window.
- Resolve objects only for entitled active revisions. For urgent corrections use a strongly checked online withdrawal list and prevent stale CDN or SSR access. Anonymous immutable public URLs cannot guarantee recall. Do not expose recall-sensitive assets through irrevocable public links. An offline device may retain earlier content until reconnection.
- Install a complete dependency set in temporary storage. Verify sizes, origin, signatures, digest scope, bounded decompression and schema compatibility before atomically switching a local pointer. Maintain a journal for crash recovery. Do not discard notes or the last safe snapshot when storage runs out.
- Regression test release 1 good, release 2 faulty, release 3 signed with the safe bytes of 1. A client on 2 accepts 3, rejects replay of 1 and suppresses 2 even when downloading 3 fails. If 1 was also withdrawn, show unavailable. Process authenticated withdrawals independently of installing replacement data.
- Export verified snapshots, decision history, manifests, withdrawals and required source records where permitted. Use a consistent read, omit personal data, encrypt backups, separate key custody and document retention and restore costs. Rehearse before release and quarterly thereafter. Prepare a weekly Sunday 02:00 UTC job disabled until authorized. Rebuild derived indexes and compare the restored approved set before reopening access.
