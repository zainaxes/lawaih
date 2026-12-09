# Phase 5 — Controlled Expansion, Locales & Standalone Rehearsal Report

- **Engineering Status:** `PASS` (6/6 Phase 5 exit & simulation tests PASS)
- **Content Status:** `CONTENT_HOLD` (all 114 rows of `surah_queue.csv` / 6,236 canonical anchors verified via **explicitly labelled SYNTHETIC SIMULATION**; zero real religious editions auto-published)
- **Platform Coverage:** Web/Node local `PASS`; physical Android, macOS, and Windows hardware `UNTESTED`
- **Deployment Status:** `NOT AUTHORIZED` (human launch decision pending; see `docs/tadabbur/RELEASE_PLAN.md`)

## Deliverables Completed

1. **114-Surah / 6,236-Anchor Queue Processor (`scripts/tadabbur/process-surah-queue.mjs`)**
   - Processes and deduplicates all 114 rows of `docs/tadabbur/surah_queue.csv` against pinned `scripts/tadabbur/checker/quran_counts.json` (exact sum = `6,236` anchors).
   - Enforces Juz Amma (`78–114`, 37 surahs / 564 anchors) batches of at most 5 chapters per batch.
   - Splits long surahs (Surah 2 = 286 ayahs -> 12 chunks) into contiguous 25-ayah resumable chunks with gap, overlap, and cross-boundary commentary span validation.
   - Validates all **14 Hanafi Sajdah-e-Tilawat** coordinates (`7:206`, `13:15`, `16:49`, `17:107`, `19:58`, `22:18`, `25:60`, `27:25`, `32:15`, `38:24`, `41:37`, `53:62`, `84:21`, `96:19`), all **30 Juz** boundaries, and Surah 1/9 header rules.
   - Confirms adding compatible new editions (e.g., `Sirat-ul-Jinan` or new language packs) works cleanly via the edition registry without core schema mutations.
2. **8-Locale Registry (`src/modules/tadabbur/locales.ts`)**
   - Supports `en`, `ur` (RTL), `roman_ur`, `tr` (Turkish case folding `İ->i`), `id`, `bn`, `fr`, and `hi` with pluralization, search normalization, and honest fallback disclosure (never relabels fallback text as the requested translation).
3. **Standalone Root Host Rehearsal (`src/modules/tadabbur/standaloneHost.tsx`)**
   - Mounts `TadabburApp` at `/` using strictly `TadabburBridge` + config with zero imports from Lawaih Home, Clips, Creator Studio, or `LawaihContext`.
4. **Capacity, Quota & Release Plan (`docs/tadabbur/RELEASE_PLAN.md`)**
   - Documents monthly storage, read/write, DB growth, AI/embedding, and human review throughput estimates, normal/peak/outage fallbacks, and per-platform launch gates.

## Synthetic 6,236-Anchor Benchmark (`SYNTHETIC SIMULATION · Node v22.23.5 · Linux x86_64 · 20 samples`)

- Full 6,236-anchor index build: `3.48 ms`
- 7-anchor probe lookup (`1:5`, `2:255`, `36:1`, `67:1`, `78:1`, `112:1`, `114:6`): **p50 = `0.001 ms`**, **p95 = `0.012 ms`**
- Heap used: `9.2 MB`

## Verification Command & Result

- `node scripts/tadabbur/test-phase5.mjs`: **6/6 PASS**

## Next Dependency

- Engineering: advance immediately to Phase 7 Integrated Acceptance (`scripts/tadabbur/run-acceptance.mjs`, `docs/tadabbur/acceptance-report.json`, updated `docs/tadabbur/acceptance.csv`, `docs/tadabbur/FINAL_REPORT.md`, and final `compile_applet` + `lint_applet`).
