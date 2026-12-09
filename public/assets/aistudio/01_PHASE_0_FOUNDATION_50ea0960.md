# Lawaih | Phase 0 · Foundation, source controls and verification

**Required outcome.** Create the independent reference inventory and real export adapters in CORPUS.md. Add the supplied checker to local tests.

Follow START_HERE.md and 00_READ_FIRST.md. Complete this phase as part of the continuous run. Start from the existing Lawaih checkout. No earlier report is required. Read repository instructions, inspect the working tree and preserve existing changes. Use the installed stack and package manager. Use a local sandbox with production access disabled. Do not push, deploy, publish, rotate credentials, spend money or alter unrelated features.

Use only individually approved Sunni Hanafi sources within the owner's Maslak-e-Ala Hazrat policy. Never infer approval from a platform, filename, model or successful test. Unknown rights or missing qualified review keep the affected material unavailable. Use visibly synthetic, nonreligious fixtures in isolated tests. Never ship them. Keep all new public entry points off by default.

## 1 · Establish the baseline

Locate the React and TypeScript entry points, Explore router, existing Quran reader, media session owner, worker routes, Supabase migrations and functions, R2 bindings, Android shell, Tauri shell and CI. Check actual package versions and installed extensions. Record discrepancies with the handoff, including retired Groq model IDs. Do not assume the Android shell uses any particular framework. Run existing checks before editing. If the checkout is missing, report that specifically and do not initialize a replacement app.

Create docs/tadabbur/architecture.md with a dependency map, trust boundaries, offline data flow, threat scenarios, decisions and contract versions. Include malicious imports, incorrect numbering, unauthorized publication, compromised storage, revoked material, account switching and private questions. Document how to disable the module independently of normal playback.

## 2 · Build the source register

Create docs/tadabbur/SOURCES_LICENSE.md and a machine-readable registry validated by the verifier. Track each work, publisher, translator, editor, edition, language, script, numbering convention, source URL, retrieval date, export options, artifact hash, terms snapshot, permitted uses, restrictions, attribution, reviewer scope, evidence and expiry. Distinguish storage, transformation, embedding, display, offline distribution, clips, commercial use and third-party processing. Unknown means denied for that use. No copyrighted payloads in public fixtures.

Start with [Tanzil](https://tanzil.net/download/) v1.1 and its [notice](https://tanzil.net/docs/Text_License). Preserve original bytes and export settings. [QUL IndoPak](https://qul.tarteel.ai/resources/quran-script/indopak-word-by-word) lists an unconfirmed licence. Apply matching owner permissions if available, otherwise hold distribution. Check [translation terms](https://tanzil.net/trans/) and exact Urdu and English Kanzul Iman editions independently. Register Khazain-ul-Irfan, Nasafi, Jalalayn, Wahidi, Suyuti, word glosses, recording, timings and fonts as separate candidates. Later sources require the same process. An allowlist governs what may enter review. Approval for distribution requires separate evidence.

## 3 · Add a forward migration and local rollback rehearsal

Use repository naming conventions, a local disposable database and additive changes. Reuse compatible IDs. Avoid shadow copies of existing user, track and auth tables. Record the mapping from these logical entities to real tables.

- quran_surahs, quran_ayahs and quran_words provide stable references. Enforce positive positions, valid verse membership, unique keys and a versioned numbering convention. Separate header Bismillah from counted text. Store page, ruku, juz, hizb, manzil and sajdah metadata with the relevant edition or convention.
- content_editions and immutable revisions hold provenance and rights. Store script-specific text and tokens separately. Map tokens to stable anchors using explicit spans with order and coverage checks. Do not force the scripts and recordings to have equal token counts. Keep normalized search data apart from verbatim text.
- ayah_texts supports translation, tafsir and contextual reports over ordered ranges. word_meanings carries source, language and optional root. reciter_audio_timings binds recording digest, duration, time base and segment spans. Represent unavailable layers explicitly.
- knowledge_entries and knowledge_relations distinguish source excerpts, reviewed answers, evidence roles, scope, exceptions, school, grades and grader, edition-specific numbering, locator and review status. Keep consensus claims distinct from individual rulings. Store embeddings separately by model, version and dimension. No provider calls or speculative production index in this phase.
- user_study_notes, bookmarks, progress and user_study_folders use stable anchors, owner IDs, revisions and deletion markers. Enforce ownership across folder membership. Keep mistake_reports, append-only verification_logs, release manifests, withdrawals and corpus_meta separate from private notes.

Use constrained transitions draft → in_review → verified → published, plus rejection and withdrawal. Require independent qualified review bound to the exact digest and approved scope. A changed payload creates a new draft. Only an authorized publisher can activate a verified revision. Make concurrent activation transactional and idempotent. Recheck rights and reviewer authority at activation. No client writes to approval fields.

Enable RLS and least-privilege grants on exposed tables, views and RPCs. Restrict function execution, qualify names and pin search paths where elevated privileges are unavoidable. Never trust editable profile metadata for roles. Guests see only active public records. Owners alone access private data. Reviewers cannot read private notes, assign roles or publish. Admin status alone cannot substitute for scholarly review. Keep service credentials server-side.

## 4 · Implement the isolation contract

Create src/modules/tadabbur/bridge.ts with typed user and sign-out events, playback handoff and release, optional clip opening, navigation back, capabilities and an asynchronous storage adapter with staged writes, commit and abort. Inject API, pack and share origins with validated schemes and paths. No direct Home, Clips or Studio imports. Supply a fake host and tests for logged-out use, unavailable capabilities, cancellation and cleanup. Ensure importing the host does not load the reader, fonts, data or AI.

## 5 · Implement scripts/verify-surah.mjs

Provide a documented CLI taking a manifest, trusted reference set and mode. Emit deterministic JSON issues with rule, edition, revision, locator and severity. Exit nonzero on errors, unknown mandatory checks or absent release evidence. Keep fixture and release trust roots separate. Never generate expected hashes from the candidate in the same run.

Check strict decoding, source artifact and extracted verse hashes, missing or duplicate keys, export markers, canonical order, complete range coverage, header rules, invalid mappings, missing mandatory fields, evidence scope and expired permissions. Validate finite integer milliseconds within exact recording duration and declared overlap rules. Report Unicode differences without rewriting them. No fabricated Shan-e-Nuzul when absent.

## Exit tests

Apply migrations to clean and representative pre-existing local schemas. Test anonymous, owner A, owner B, reviewer, revoked reviewer and publisher through actual restricted database sessions. Attempt cross-user reads, writes and folder links, draft leakage via joins and RPCs, self-approval, forged role fields and two simultaneous publishes. Prove a withdrawn revision disappears.

Use seven synthetic Al-Fatihah-shaped anchors. Mutate one mark, swap two rows, duplicate a key, insert an extra header, substitute a recording, expire permission and tamper with a manifest. Each must fail for the expected reason. A valid split-token mapping must pass. Include header boundaries for surahs 1, 2 and 9. Confirm fixtures always fail release mode. Demonstrate rollback on a disposable copy without removing existing Lawaih data. Leave pilot ingestion to phase 1 and reader UI to phase 2.

## Evidence and handoff

Run the corresponding row of [QUALITY.md](QUALITY.md) and update the working copy of acceptance.csv. Save a report even if a prerequisite is blocked.

Run the relevant tests, type checks and build. Compare with baseline failures. Write docs/tadabbur/phase-0.md with the inspected revision, changed paths, actual commands and results, test evidence, unresolved risks, rollback steps and exact next dependency. Record engineering PASS, FAIL, BLOCKED or UNTESTED separately from content status for each edition and platform. Never call a skipped check a pass. Redact secrets and personal data. Update docs/tadabbur/RUN_STATE.md and automatically continue to [02_PHASE_1_SURAH_01_AL_FATIHAH.md](02_PHASE_1_SURAH_01_AL_FATIHAH.md). Carry unresolved constraints forward and continue independent work without waiting for another prompt.
