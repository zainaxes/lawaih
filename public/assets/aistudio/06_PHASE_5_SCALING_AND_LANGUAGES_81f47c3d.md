# Lawaih | Phase 5 · Controlled expansion and standalone rehearsal

**Required outcome.** Finish every row of surah_queue.csv, rerun all corpus checks and reconcile source revisions before handoff.

Follow START_HERE.md and 00_READ_FIRST.md. Complete this phase as part of the continuous run. Read docs/tadabbur/phase-4.md and follow its links back to the foundation. Check the actual code, migrations and unresolved holds. If evidence is absent, document the gap and limit work to isolated tests until the dependency is proved. Read repository instructions, inspect the working tree and preserve existing changes. Use the installed stack and package manager. Use a local sandbox with production access disabled. Do not push, deploy, publish, rotate credentials, spend money or alter unrelated features.

Use only individually approved Sunni Hanafi sources within the owner's Maslak-e-Ala Hazrat policy. Never infer approval from a platform, filename, model or successful test. Unknown rights or missing qualified review keep the affected material unavailable. Use visibly synthetic, nonreligious fixtures in isolated tests. Never ship them. Keep all new public entry points off by default.

## Entry and sequence

Require a reproducible Al-Fatihah release rehearsal, restore test, privacy suite and verified review capacity. Preserve Surah 1 as the regression baseline. Process Juz Amma (78–114), then Yasin, Al-Kahf, Ar-Rahman, Al-Waqiah, Al-Mulk, Yusuf, Luqman, Al-Hujurat and Al-Baqarah, then remaining surahs. Deduplicate this queue against stable IDs 1–114. Process Juz Amma in batches of at most five chapters with per-chapter review. Treat chapter 2 as the long-form performance and range test. Maintain a visible coverage matrix per surah, edition, language, recording and platform.

## Repeatable release process

1. Import into quarantine with source, parser and edition versions. For long surahs split work into resumable contiguous ranges. Detect overlap, gaps and commentary crossing batch boundaries. Require complete reassembly and review before marking the surah complete. Validate special headers and opening letters, sajdah metadata, verse order, script mappings and timing coverage independently.
2. Compare the new revision to the last approved one. Invalidate affected evidence links and require review for every changed dependency. Keep the previous safe release available. Sign only after validation. Rehearse staging, limited rollout, monitoring, rollback and emergency withdrawal. Never auto-publish imported content.
3. Prepare onboarding for Turkish, Indonesian, Bengali, French and Hindi through locale metadata and approved editions. Support future additions of Sirat-ul-Jinan, Baydawi, Razi, Qurtubi and further reciters through the same registry. Require translator or reciter identity, licence, independent review, font coverage and actual playback or rendering tests. Test mixed direction, pluralization, search normalization, long strings and small screens. Never relabel fallback text as a requested translation.
4. Prove an additional compatible edition can load without edits to core tables. For a genuinely new data shape, use a versioned backward-compatible migration with reader capability checks. Never force unknown fields into old records to preserve a zero-change claim.
5. Test extraction by mounting the module in a minimal host at / using only bridge and configuration. Verify routes, auth return URLs, allowed origins, scoped styles, offline storage namespaces, signing keys, deep links, playback and logout isolation. Confirm no imports from Lawaih Home, Creator Studio or Clips. Do not register a new package, domain or production origin.

## Capacity and release decision

Measure low-end Android, desktop and web separately. Record device, OS, dataset, network profile, sample count, p50/p95 startup and lookup, frame drops, memory peaks, storage, install size, update bytes, database index growth and restore duration. Compare the base app before and after activation. Simulate a full catalogue with isolated synthetic data if real coverage is incomplete. Label simulations.

Model monthly storage including old releases and backups, read/write operations, database size, egress, AI tokens, transcription, scheduled jobs and human review throughput. Use current account limits with existing Lawaih traffic deducted. Show the first exhausted quota and expected fallback at normal, peak and outage loads. Do not promise zero operating cost.

Run guest offline study → saved note → pack correction → sign-in merge → approved Guide lookup → evidence withdrawal → reconnect. Recheck accessibility, no draft exposure, lost device session, provider outage and restore from backup. Produce a launch matrix per platform and edition with owner, evidence, residual risk, disable switch and rollback version. Block affected releases for any known text mismatch, unsupported ruling, unauthorized content, private-data exposure or failed restore. Finish with a human launch decision still pending.

## Evidence and handoff

Run the corresponding row of [QUALITY.md](QUALITY.md) and update the working copy of acceptance.csv. Save a report even if a prerequisite is blocked.

Run the relevant tests, type checks and build. Compare with baseline failures. Write docs/tadabbur/phase-5.md with the inspected revision, changed paths, actual commands and results, test evidence, unresolved risks, rollback steps and exact next dependency. Record engineering PASS, FAIL, BLOCKED or UNTESTED separately from content status for each edition and platform. Never call a skipped check a pass. Redact secrets and personal data. Update docs/tadabbur/RUN_STATE.md and automatically continue to [07_FINAL_ACCEPTANCE.md](07_FINAL_ACCEPTANCE.md). Carry unresolved constraints forward and continue independent work without waiting for another prompt.
