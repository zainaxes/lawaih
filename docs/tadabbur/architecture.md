# Lawaih Tadabbur & Guide — Architecture & Host Baseline (V4)

- **Contract version:** `tadabbur-bridge/v1`, `tadabbur-pack/v1`, `guide-api/v1`
- **Editorial policy:** Ahl-us-Sunnah wal-Jama'ah, Sunni Hanafi, Maslak-e-Ala Hazrat positive edition register.
- **Commercial policy:** Strictly free and ad-free. Zero subscriptions, trials, ad SDKs, paid unlocks, or compulsory logins.

## 1 · Verified Host Baseline Map

| Domain | Verified Path in Lawaih Checkout | Notes & Discrepancies |
|---|---|---|
| Entry points | `App.js`, `src/components/AppShell.tsx` | Expo 58 + React 19.3 + React Native Web 0.21; Metro web bundler (`npm run build` -> `dist/`). |
| Routing | `src/hooks/useWebRouter.ts` (`parseAppPath`, `useWebRouter`) | Custom History API router; Explore lives at `/explore*`. |
| Explore screen | `src/screens/ExploreScreen.tsx` | Lazy Tadabbur entry mounts under `/tadabbur/*` when enabled (default OFF). |
| Existing Quran reader/lyrics | `src/components/SyncedMushafSheet.tsx`, `src/services/lyricsService.ts` | Left untouched; Tadabbur is strictly additive. |
| Media session owner | `src/services/mediaEngine.ts`, `src/services/mediaSessionController.ts`, `src/services/audioPhysics.ts`, `src/context/LawaihContext.tsx` | Single playback owner. Tadabbur acquires/releases focus via `TadabburBridge.media`. Track IDs are `string` (UUID/slug); host seeks in seconds (`number`), Tadabbur stores timings in integer milliseconds internally. |
| Cloudflare Pages Functions | `functions/_middleware.js`, `functions/api/*`, `functions/releases/latest.json.js` | No separate `worker/` directory in this checkout; edge routes live under `functions/`. |
| Supabase migrations | `supabase/migrations/20261209_lawaih_12_fixes.sql` | Additive PostgreSQL migrations targeting `public.*` with RLS. |
| Offline storage | `src/services/idbStore.ts`, `src/services/offlineStorage.ts`, `src/services/localUserData.ts` | IndexedDB on web; native FS/Capacitor shims on Android. |
| Android shell | `android/` (`com.zainaxes.lawaih`, Capacitor 8 + `@capgo/capacitor-updater` + `@capgo/capacitor-media-session`) | Not React Native native shell; Capacitor wraps web `dist/`. |
| Tauri desktop shell | `src-tauri/` (Tauri v2, `com.zainaxes.lawaih`, `tauri-plugin-updater`, `tauri-plugin-fs`, `souvlaki`) | Targets Windows, macOS universal, Linux AppImage/deb/rpm. |
| CI / Release | `.github/workflows/release-multiplatform.yml`, `sync_catalog.yml`, `seo-audit.yml` | No local `psql`, `wrangler`, or physical Android/macOS/Windows runners inside this Linux sandbox. |
| Groq inventory | `scripts/lyricsEngine.js` (`groq.com/openai/v1/audio/transcriptions` Whisper), `src/services/lyricsService.ts` | Zero references to retired `llama-3.1-8b-instant` or `llama-3.3-70b-versatile` found in `src/`, `functions/`, or `scripts/`. Guide operates closed-book without any LLM dependency. |

## 2 · Dependency & Isolation Boundary

```
Host App (AppShell / ExploreScreen / LawaihContext)
  ├── imports src/adapters/lawaihTadabburBridge.ts   (ONLY host imports both sides)
  └── React.lazy(() => import('../modules/tadabbur/TadabburApp'))
        └── src/modules/tadabbur/*                   (ZERO imports from Home, Clips, Studio, LawaihContext)
              ├── bridge.ts                          (typed contracts & error codes)
              ├── packVerifier.ts                    (Ed25519 + SHA-256 + revocation + replay check)
              ├── studyStore.ts                      (staged offline install + local guest notes/merge)
              ├── guideEngine.ts                     (closed-book parser, safety router, active check)
              ├── TadabburReader.tsx                 (quiet Mushaf + Study Sheet + Offline + Saved)
              ├── GuideDrawer.tsx                    (closed-book Guide UI)
              ├── AdminVerifyConsole.tsx             (protected 7-row pilot review)
              └── MasailWorkbench.tsx / MasailPublicView.tsx
```

- **Kill Switch / Feature Isolation:** Controlled by `isTadabburEnabled()` (`EXPO_PUBLIC_TADABBUR_ENABLED === '1'` or explicit local staging override). Default is `false`: Home, Explore, Clips, Player, and Creator Studio do not import, render, or prefetch Tadabbur code, fonts, packs, or admin modules. Disabling the flag removes all Tadabbur entry points immediately without touching audio playback or existing user data.

## 3 · Trust Boundaries & Offline Data Flow

1. **Untrusted Origin -> Quarantine:** External source files are fetched/loaded via allowlisted adapters (`scripts/tadabbur/adapters.mjs`) rejecting redirects, HTML login walls, path traversal, and oversized payloads, then stored immutably by SHA-256.
2. **Quarantine -> Verified Revision:** `scripts/verify-surah.mjs` validates raw bytes, verse digests, canonical ordering, header rules (Surahs 1, 2, 9), split-token spans, audio ms bounds, and non-expired rights against an independent trust root (fixture trust roots always fail `release` mode).
3. **Database State Machine:** `draft -> in_review -> verified -> published` (plus `rejected` / `withdrawn`). Independent reviewer != contributor; qualified Mufti scope required for Masail; publisher activation is transactional CAS (`tadabbur_activate_release`).
4. **Pack Signing & Client Install:** Pack builder signs exact UTF-8 manifest bytes with Ed25519 private key (server/CI only; never shipped in client). Client verifies signature against pinned public key, checks `sequence > installedSequence` (anti-replay), checks `withdrawals`, verifies every object SHA-256, and swaps the active pointer atomically while preserving `user_study_notes`, `bookmarks`, `folders`, and `progress`.
5. **Online Guide & Privacy:** `POST /api/guide/ask` checks size (`<= 2,000` chars, `<= 48 KiB`), runs local safety/escalation rules before any retrieval, queries only active published revisions (re-verifying against withdrawals at response time, never trusting KV alone), sets `Cache-Control: no-store`, logs zero raw questions, and never shares personal responses across accounts.

## 4 · Threat Scenarios & Mitigations

| Threat | Mitigation |
|---|---|
| Malicious imports (HTML/XSS/archive bomb/traversal) | Strict MIME/UTF-8 check, bounded byte limits, safe text rendering (zero `innerHTML`/`dangerouslySetInnerHTML`), normalized path confinement. |
| Incorrect verse numbering / altered diacritic | Untouched source byte digest + per-ayah SHA-256 against independent reference + `quran_counts.json` pinned check; Unicode differences reported without auto-rewrite. |
| Unauthorized publication / self-approval | Database trigger + RLS + `SECURITY DEFINER` RPC enforcing `reviewer_id <> created_by`, active `tadabbur_reviewer_grants`, and separate `publisher` role. Profile metadata never trusted for roles. |
| Compromised storage / guessed draft paths | Private staging prefix; client verifies Ed25519 manifest signature + object SHA-256 before activation; drafts unreachable via public routes or SSR. |
| Revoked / withdrawn material | Withdrawal invalidates online search/Guide/deep links immediately via authoritative DB check; offline clients quarantine revoked revisions on next check and display offline staleness timestamp. |
| Account switching & stale edits | Storage scoped by `accountId + env`; logout clears scoped private state before mounting next session; notes use monotonic `revision` + `deleted_at` tombstones preventing silent overwrite or resurrection. |
| Private questions & voice leakage | Local-only / Incognito mode defaults off network; explicit disclosure before remote transmission; voice requires explicit tap + editable transcript confirmation; no raw query analytics (allowlisted coarse topic IDs only). |
