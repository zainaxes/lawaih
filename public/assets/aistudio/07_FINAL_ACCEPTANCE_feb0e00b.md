# Integrated acceptance and final handoff

**Required outcome.** Execute CORPUS.md and RELEASE.md, attach the machine report and report each unresolved denominator.

Run QUALITY.md, reconcile all phase checks and execute this file automatically after file 06, even if some work remains blocked. Test the combined checkout. Use a disposable database and local service bindings. Never switch to production to obtain a passing result.

## Completion labels

Use ENGINEERING PASS only for the tested scope. Report CONTENT INCOMPLETE if a required real inventory, layer, approval or measurement is missing. Use READY FOR OWNER REVIEW only after all mandatory engineering, editorial and platform checks pass. Deployment remains NOT AUTHORIZED in this run. Never use a global success label while a mandatory check is pending.

## 1 · Reconcile scope

Compare the final diff with the starting checkout and every task in RUN_STATE.md. Resolve missing requirements, unexplained dependencies, duplicate database objects and unrelated edits introduced by this run. Preserve owner changes. Confirm clean installs using the repository lockfile, migrations on fresh and representative existing schemas, type checks, lint, relevant unit and integration suites, production builds and secret scans. Record versions, exact commands, exit codes and any unavailable environments.

## 2 · Run these journeys and retain evidence

| ID | Exercise | Expected evidence |
|---|---|---|
| A01 | Guest opens Explore and navigates directly to 1:5 | Same verified anchor on refresh, no forced account, correct back navigation |
| A02 | Select single word, repeated word, range and whole ayah | Correct actions, no shifted text, keyboard and screen-reader alternatives |
| A03 | Install pack, interrupt update, restart offline, save note and reconnect | Last valid pack survives, corrected revision loads, note stays attached |
| A04 | Switch user A to B, sign out, merge guest data and replay a stale edit | No cross-account exposure, silent overwrite or resurrected deletion |
| A05 | Ask in Urdu, Roman Urdu and English, then change a decisive fact | Exact, related, clarification and abstention states match reviewed examples |
| A06 | Ask a fasting question with only Al-Fatihah indexed | No invented ruling, irrelevant citation or misleading track |
| A07 | Disable all AI providers, simulate timeout and exhausted quota | Available reference lookup and reading still work without billing or upsell |
| A08 | Inject malicious markup, forged references, unauthorized role and direct draft URLs | No execution, private data, role escalation or draft leakage |
| A09 | Withdraw evidence while cached and with another device offline | Online surfaces suppress it, offline client quarantines it upon reconnect |
| A10 | Replay old manifest, corrupt one mark, change timing digest and restore backup | Each invalid artifact fails closed, clean restore preserves withdrawals |
| A11 | Test host playback, interruption, menu close, route teardown and return | No double playback, orphan listeners or broken existing media controls |
| A12 | Mount standalone test host and test core Lawaih with feature disabled | No host import leaks, no forced reader bundle on Home, existing routes work |
| A13 | Check clean guest profile and provider failure across all new surfaces | Zero payments, ad SDKs, upgrade prompts, forced keys or compulsory login |
| A14 | Inspect browser storage, network, logs, reports and shared links after Incognito | No retained question, transcript or leaked private note |
| A15 | Walk draft → rejection → correction → review → activation → withdrawal locally | Independent approvals, immutable audit trail and no active stale links |

For each case log actual outcome, fixture or approved edition, platform, automated test path or manual evidence and failure details. Test 320 px mobile, tablet and desktop, RTL and LTR, 200% zoom, light and dark surfaces, offline and degraded networks. Include Android and Tauri checks where runners exist. Browser emulation cannot certify a physical device. Use synthetic accounts and redact captures.

## 3 · Repair and retest

Fix in-scope regressions at their source. Repeat the failing case and all dependent journeys. Recheck migration recovery and disable switches. Report any missing platform, unresolved rights record, review dependency or deployment requirement separately. Confirm no production action occurred. No fixture-only pass counts as released coverage.

## 4 · Deliver once

Write docs/tadabbur/FINAL_REPORT.md and update RUN_STATE.md. Summarize completed work, links to all six reports, changed areas, test counts by platform, evidence for A01–A15, measured performance, provider budget assumptions, edition coverage, blocked items and exact recovery steps. State what the owner can test locally and provide actual verified launch commands. Separate engineering readiness from public release readiness. Give one consolidated owner action list, empty if none. Leave production unchanged.
