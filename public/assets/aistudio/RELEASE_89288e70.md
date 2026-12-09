# Release rehearsal and optional later deployment

The current authorization is for preparing instructions. The START_HERE prompt, once issued, authorizes local implementation and rehearsal. Neither folder access nor a passing test grants permission to release publicly.

## Prepare automatically

- Inspect the actual release workflows and package versions. Identify the hosting projects, database migration order, storage prefixes, auth rules, web routes, Android package identity and Tauri update channel. Record identifiers privately. Do not copy signing keys or secrets into prompts or reports.
- Build with pinned dependencies in a clean working copy. Produce a local web build and the supported platform artifacts. Record revision, toolchain, checksums, verification output and unsupported runners. Keep unsigned builds clearly labelled. Check that test data, private sources, service keys and diagnostic routes are absent from distributable assets.
- Run all 15 journeys in 07, the corpus checks, a backup restore and a previous-version compatibility test. Verify free guest use, no tracking ads or paid fallback, direct lookups during quota exhaustion, reading in airplane mode and recovery from a stale manifest.
- Write docs/tadabbur/RELEASE_PLAN.md with the actual repository commands, target environments, migration dry-run output, cost limits, signer access requirements, deployment order, expected health probes and rollback commands. Discover these from the repository. Do not invent account identifiers or run remote mutations.
- Rehearse additive schema changes, backward-compatible worker, staged immutable packs, inactive reader, validation and activation locally. Test rollback with application flags, last safe manifests and preserved notes. Never reactivate a revoked revision. Prefer a corrective migration over a destructive reset.

## If the owner later authorizes a specific release

Verify that the approved revision, platforms, destination and budget still match. Run only the authorized scope. Use existing protected deployment workflows. Keep content disabled until publication records and health checks pass. Validate public deep links, active manifest signature, reference lookup, draft exclusion, clean guest access and update recovery on each released platform. On failure disable the affected feature and follow the rehearsed rollback. Do not submit to stores or change DNS unless specifically included.

Report PREPARED, BLOCKED, AUTHORIZED, DEPLOYED or VERIFIED LIVE per target with evidence. A successful build is insufficient for VERIFIED LIVE. An external store decision or missing signing identity remains outside the agent's control.

## Operational references

[Workers](https://developers.cloudflare.com/workers/) · [Pages](https://developers.cloudflare.com/pages/) · [R2](https://developers.cloudflare.com/r2/) · [Supabase migrations](https://supabase.com/docs/guides/deployment/database-migrations) · [Android signing](https://developer.android.com/studio/publish/app-signing) · [Tauri distribution](https://v2.tauri.app/distribute/). Check current documentation against the installed versions before any later deployment.
