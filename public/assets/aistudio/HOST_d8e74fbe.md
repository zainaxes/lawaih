# Host integration · Phase 0 discovery and Phase 5 extraction

## Inspect before changing code

The supplied project brief describes lawaih.zainaxes.com, Android com.zainaxes.lawaih and Tauri v2. It describes React and TypeScript, Cloudflare Pages and Workers, R2, Supabase Auth and Postgres, pgvector, native and browser storage, voice search, existing playback, Clips and global search. Treat these as leads. Do not create duplicate systems when names or paths differ.

Record the repository root, lockfile, package manager, branch and revision, pre-existing changes, local application start command, test runners and build targets. Map Explore, route registration and SSR, media owner, deep links, search, guest storage, session lifecycle, existing reports, server function privileges, moderation and native shell plugins. Record only configuration names. No secrets or copied user data. Confirm the actual data types behind track IDs and segment time offsets.

Before launching any script, inspect pre/post hooks, worker bindings, database destinations, native signing and CI triggers. Use disposable local services with network egress denied for integration tests by default. Source discovery can use permitted public reads separately. Do not link the local database to a live project. Never send private material to development monitoring. Save baseline evidence for Home, existing Quran playback, Clips, Creator Studio, downloads, search and sign-in.

## Module contract

Own reader code under src/modules/tadabbur/. Place the Lawaih implementation of the bridge outside the module. Only the host imports both sides. Keep browser globals out of SSR module initialization. Inject typed contracts from bridge.ts and implement the provider in a TSX file where JSX is used. Include a fake adapter for tests and a minimal standalone adapter with no imports from Home, Creator Studio or Clips.

| Interface | Contract |
|---|---|
| Configuration | platform web, android or tauri, route base, apiBaseUrl, packBaseUrl, shareBaseUrl, validated locale and script fallbacks, public verification keys and supported pack versions |
| Identity | getUser returns a minimal session or null. onSessionChange returns unsubscribe. Roles in the UI only affect visibility. The server rechecks every privileged operation |
| Navigation | openReference accepts a validated typed target. onNavigateBack returns control to the host. Preserve previous route, scroll anchor and selection |
| Media | acquireFocus returns a cancellable lease, releaseFocus is idempotent, pauseExternalAudio and playExternalTrack accept validated IDs and seconds. Use integer milliseconds internally. Ignore callbacks from old leases |
| Study storage | beginInstall, stage, verify, commit, abort, getActiveRelease, listInstalled, read, removeLayer and getUsageBytes. Scope to account, environment and release. Handle quota failure and interrupted writes |
| Optional host features | openInClips accepts approved reference IDs and revision, never client-supplied canonical text. Expose notification, network, wake-lock and sharing capabilities. Hide unsupported actions or explain why they are disabled |
| Cleanup | Abort in-flight requests on route change. Dispose listeners, observers, URLs, leases and timers. Clear scoped private state on logout before mounting the next session |

Use typed error outcomes for unavailable, cancelled, unauthorized, storage full, stale revision, incompatible pack, integrity failure and network timeout. Propagate abort signals. Do not treat an anonymous user as an expired session. Use a validated origin allowlist and route prefix, never an arbitrary return URL. No privileged environment variables in bundled clients.

## Route map

- Explore opens /tadabbur/ with resume and coverage. /tadabbur/:surahId/:ayahNumber? validates actual publication and boundaries. Register static paths before numeric parameters. /offline, /saved and /admin/verify refer to paths relative to the mount.
- Support /admin/verify/:surahId and /admin/masail privately. Unauthorized responses must include no draft payload, metadata, cached preview or search snippet. /masail/:slug resolves only active approved public answers.
- Search 1:5 opens 1:5 and 5:1 opens 5:1. A surah name opens its chapter. Player navigation preserves the active ayah where known. A stale link must never silently select a different verse.
- Rehearse mounting the same module under / with injected origins, isolated storage and a minimal player. Reserve com.zainaxes.tadabbur as a design target only. Verify login redirects, clear session and deep-link return using local endpoints. No registration or DNS change.

## Regression budget

Compare before/after initial transferred bytes, parsed JS, network requests and startup memory on the same device and cache state. The reader, fonts, packs, admin and model adapters must remain lazy on Home. Explain any shared-bundle growth. With the feature disabled, no Tadabbur background task, tracking or service-worker route may intercept existing Lawaih requests.
