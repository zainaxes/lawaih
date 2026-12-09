# Mandatory content work and acceptance

The target is a populated local release candidate. A schema, demo, pilot, mock, search link or successful import command cannot satisfy that target. Preserve the free, ad-free product. Keep all licensed source files, approval evidence, production secrets and private questions outside this instruction folder.

## What qualifies as complete

| Track | Required real evidence |
|---|---|
| Quran Arabic | 114 distinct surahs and 6,236 exact expected ayah keys in the selected convention, each matching an approved reference |
| Reader layers | Independently verified coverage for both scripts, Urdu and English Kanz-ul-Iman, word glosses, Urdu and selected classical tafsir, applicable revelation context and one cleared recitation with reviewed mappings |
| Six collections | All six complete against six independent edition inventories, including every in-scope chapter, report, variant and suffix. Track approved translations and scholarly grading separately |
| Masail | At least 2,000 distinct, reviewed and usable ruling records, each with conditions, scope, exclusions and precise evidence. The earlier 500–1,000 is an intermediate milestone |
| Guide | Reviewed answers and references reachable through the real reader, search and Guide paths, with unsupported questions handled safely |
| Release | Separate proof of local engineering, corpus acceptance, device testing and any later authorized public rollout |

An Arabic-only pass is not full reader completion. Count untranslated or unaligned content as unavailable for that feature. Never generate extra reports, word meanings, grades, rulings or revelation occasions to meet a denominator. Report source silence separately from an unchecked field. Only a documented review can establish that a feature does not apply.

## Phase 0 · Source inventory and adapters

1. Search the existing checkout and owner-supplied folders for approved files and matching evidence. Reuse valid decisions. Create private immutable source storage keyed by SHA-256 and a source ledger with work, edition, locale, export settings, publisher, retrieval date, source locator, digest, permitted uses, reviewer scope and correction history. Use RESOURCES.md and sources.csv to resolve remaining gaps.
2. Implement adapters for the actual selected Tanzil export, script-specific QUL data, approved translation files, Hadith book JSON, publisher files and structured reviewer submissions. Test one real permitted record at the beginning, middle and end of each source before batch processing. Reject HTML login screens, mismatched titles, silent redirects, malformed encodings, truncated output and archive bombs. Respect access restrictions. Never circumvent authentication or automate restricted downloads. Prefer supplied exports. Save retrieval progress by source revision and range. Respect Retry-After and back off on transient errors. Stop a failing source without stalling independent work.
3. Create two independent paths. The reference path uses existing reviewed source inventories and approval records. The application export path reads actual local database and installed pack bytes. Never derive the expected inventory from the import under test. Pin the reference digest in a separately controlled, authenticated review record. Validate the signature, signer authority, revision, rights scope, expiration and revocation before calling the structural checker. If no trusted reference exists, report REFERENCE MISSING. Do not let the importing agent issue its own approval.
4. Track acquisition and delivery milestones separately from the authoritative editorial state machine in DATA.md. Record when an artifact is discovered, acquired, mapped, searchable and installed. Reconcile each stage by key. Use idempotent upserts keyed by edition, source version and locator. Do not overwrite the last known good revision. Re-running a completed batch must produce zero duplicate entries.

## Phases 1, 2 and 5 · Quran

Use surah_queue.csv in order. Check one pilot, 37 Juz Amma surahs, nine priority surahs and the 67 remaining. For long chapters use 25-ayah chunks with inclusive starts, exclusive ends and an explicit shorter final chunk. Reconcile every key before reassembly. Preserve spanning commentary once with all covered anchors. Validate each script independently and verify verse boundaries, headers, stop marks and display rendering. A count match cannot detect a changed word.

Generate coverage by edition and layer, including missing key lists. For each enabled layer compare the independently approved mapping against the data served online and installed offline. Verify every anchor resolves after search, direct navigation, download and correction. Review exceptions by locator. Validate word events against the exact approved recording and timing version only where all applicable permissions are recorded. Never treat a recording URL as a reviewed timing map. For the initial release require one approved recording across the full set. Add other languages and reciters as separate edition reports.

## Phase 4 · Hadith

For each of bukhari, muslim, abudawud, tirmidhi, nasai and ibnmajah, establish an approved edition manifest with title, publication, volume boundaries, chapters, ordered report locators and expected hashes. Preserve introductions and non-numbered material according to the documented edition scope. Distinguish chapter headings from reports. Preserve original numbering strings, alternate chains, letter suffixes and genuine repetitions. A maximum report number, API total or similar Arabic text is not a denominator.

Map each candidate to a reference locator using chapter context and source comparison. Keep chains and text intact. Reject accidental merging across collections. Where numbering differs, retain both locators and require a reviewed crosswalk. Check every chapter, orphan, collision and missing variant. Check the order of the installed records as well as their set. Require zero unresolved discrepancies per collection. Absence of an independent approved edition inventory is a blocker even when every available JSON row imported.

## Phase 4 · Masail

Start with the publisher’s written rulings. Expand through Bahar-e-Shariat and Fatawa Razawiyya. Use 20 batches of 100 accepted records as a minimum. Process additional candidates to replace duplicates or rejections. Cover purification, prayer, fasting, zakat, pilgrimage, trade, everyday conduct and family questions. Never force arbitrary topic quotas. Report counts and review gaps by subject.

Define one issue by material facts, legal question, scope and reviewed conclusion. Multiple translations, links, repeated printings and Roman Urdu paraphrases are aliases. Several independently decided questions on one page may be separate records only with exact sub-locators and approval. Flag near duplicates for human reconciliation. Never split a single answer to increase counts. Record issuing body, date, fatwa number or volume/part/page, conditions, exceptions and supersession. Suppress withdrawn and unresolved conflicting advice. Personal cases remain referrals when the facts or scope require one.

## Phase 3 and final acceptance · Retrieval

Use at least 40 reviewer-labelled cases per language in Urdu, Roman Urdu and English, including exact reference, related topic, negation, ambiguous context, unsupported claims, personal cases, stale revisions and manipulation attempts. Keep evaluation cases separate from development. Track false direct answers, missed matches, unrelated recommendations and abstentions by language. Require zero unsupported verdicts, wrong quotations, unauthorized entries or leaked private records in this suite. Fail a system that simply abstains on every eligible exact reference. Check every approved record by ID through actual retrieval, then test natural-language behavior separately.

## Structural checks

Follow [CHECKER.md](CHECKER.md) for independent inputs, exact wire format and commands. The checker covers the primary Arabic inventory, six book inventories and Masail. Run the separate reader-layer and approval checks in DATA.md and QUALITY.md even when it succeeds.

## Final decision

Report each group as matched / expected, held, missing, duplicates, disputed and withdrawn. For missing denominators write UNKNOWN, never 0/0 passed. Re-run after corrections and offline installation. Full content acceptance requires structural match plus approved reference completeness, all required layer checks, reviewed meaning, real retrieval tests and no unresolved mandatory defects. A missing target must remain visible in the final report.
