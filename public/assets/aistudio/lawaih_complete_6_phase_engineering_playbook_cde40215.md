# Lawaih — Complete 6-Phase Master Engineering Playbook

This single playbook consolidates all **6 engineering phases** (plus the **Spotify UI Surgery Prompt**) for **Lawaih** (`lawaih.zainaxes.com`) on **React/TypeScript, Cloudflare Workers + Durable Objects, Internet Archive (`archive.org`), Cloudflare R2 (`LAWAIH_R2`), Workers AI (`@cf/baai/bge-m3`), and Supabase (`PostgreSQL + pgvector + pg_trgm`)**.

Copy and paste **one phase at a time** into your single coding agent. Every prompt includes strict credit-saving rules so the agent never wastes tokens re-scanning the entire codebase.

## Launch Milestone Map

| Phase | Core Deliverable | Launch Milestone |
| --- | --- | --- |
| **UI Surgery** | Remove boxed greeting banner, fix sticky scroll header, enforce 1-per-scholar row diversity, Spotify surface elevation & hover Play button | **Public Web Launch** |
| **Phase 1 — Foundation Lock** | Internet Archive `IAS3` creator uploads + Derive poller, Hot-Tier `LAWAIH_R2` / Archive `/api/v1/stream` Range proxy, Auth/Library RLS, Moderation, `DELETE /api/v1/account` | **Public Web Launch** |
| **Phase 2 — Core Recs & Anti-Exit Engine** | 8-Retriever Fan-Out, L0–L3 Funnel (MMoE + SPDD + Steck + Log-Q), 8 Anti-Exit Magic Systems, Islamic Temporal Context, Triple-Hybrid Search, Upload-to-Viral Funnel | **Public Web Launch** |
| **Phase 3 — Lamhat Clips Tab & Importer** | Dedicated `Lamhat` primary nav tab (`Home \| Lamhat \| Search \| Library`), 15–45s vertical clips flywheel, 15s Spotify/YouTube playlist importer | **Public Web Launch** |
| **Phase 4 — Viral Social & Scholar Studio** | `Halqah` live synced rooms, `Lawaih Blend`, Shareable Ayah/Quote Cards, Monthly/Ramadan/Annual Recap, `Creator Studio` analytics | Web v1.1 Growth |
| **Phase 5 — Offline, Connect & Android** | `Lawaih Connect` cross-device handoff, Adaptive Bitrate (Archive 64k vs. master), Wi-Fi Auto-Cache (Jumu'ah Surah Al-Kahf), Offline Ranker, MediaSession / Drive Mode, FCM + `assetlinks.json` | **Public Android Launch** |
| **Phase 6 — MLOps, Cost Shield & Billing** | Nightly SNIPS auto-tuner, A/B regression kill-switch, Edge SWR cost shield + HMAC stream guard, `Lawaih Plus` & User-Centric Scholar Payouts, cloud macOS CI for iOS | **Scale & iOS Launch** |

---

## BONUS PRE-LAUNCH PROMPT: AUTHENTIC SPOTIFY UI SURGERY

```markdown
# SURGICAL UI UPGRADE PROMPT: AUTHENTIC SPOTIFY DESKTOP & MOBILE POLISH FOR LAWAIH

## AGENT CREDIT-SAVING RULE
- Do NOT re-scan the entire codebase. Edit ONLY the Home view, TopNav/BottomNav, Shelf/Card components, and sticky header styles. Keep all backend/audio/Mushaf logic untouched.

## EXACT VISUAL FIXES (ZERO COMPROMISE)

1. **Delete the Boxed "Tranquil Evening" Hero Banner & Second Pill Row:**
   - Remove the entire bordered `Tranquil Evening` rectangle card, the `30m Sleep Timer` pill (already exists in the bottom player bar), the `30s Reflection Clips` banner button, and the second row of bordered mood pills.
   - Keep **ONE single clean pill row** at the top: `All | Quran | Bayans | Naat & Nasheed | Sunni Kutub` (active pill = solid `#FFFFFF` fill + `#000000` text; inactive = `rgba(255,255,255,0.08)` with **zero borders**).
   - Start the **2×4 Quick-Access Shortcut Grid** immediately below that single pill row, over a subtle dynamic ambient top gradient (`linear-gradient(180deg, rgba(var(--ambient-rgb), 0.32) 0%, #121212 300px)`) that shifts smoothly when hovering a 2×4 shortcut tile—just like real Spotify.

2. **Fix the Sticky Header on Scroll:**
   - Give the sticky top filter bar a smooth scroll-triggered solid `#121212` (or `rgba(18,18,18,0.95)` + `backdrop-blur-md`) background as soon as `scrollTop > 32px` so cards scroll cleanly underneath it with zero overlap.

3. **Move Lamhat (Clips) to Primary Navigation (Remove Cluttered Square `30s` Cards):**
   - Add a clean **Lamhat** circular icon button right next to the **Home** icon in the top desktop bar (and as Tab #2 in the mobile bottom nav: `Home | Lamhat | Search | Library`).
   - Remove the neon-green `30s` corner stickers from Home shelf cards.

4. **Enforce Strict Per-Shelf Visual Diversity & Minimum Shelf Size:**
   - **Max 1 Card Per Scholar/Artwork Per Row:** In every horizontal Home shelf, deduplicate by `scholar_id` and `artwork_url` so the same face/thumbnail NEVER repeats twice in the same visible row.
   - **Scholar vs. Track Shape Language:** Render scholar/Qari profile cards with circular avatars (`rounded-full`); render tracks, playlists, and mixes with square artwork (`rounded-md`) and zero generic placeholder book icons when real artwork is available.
   - **No Half-Empty Shelves:** Never render a desktop shelf with fewer than 5 items—backfill from the recommendation pool or hide until populated.

5. **Authentic Spotify Surface System & Hover Physics:**
   - **Zero Borders:** Strip all `1px solid` outlines from cards, pills, and containers. Use pure surface elevation: `#000000` outer shell, `#121212` rounded (`8px`) panels, `transparent` resting shelf cards that transition to `#1F1F1F` on hover (`150ms ease`).
   - **Floating Play Button on Hover:** On every card and 2×4 shortcut tile, reveal a crisp circular `#1DB954` Play button (`48px`, `shadow-xl`) sliding up smoothly (`translateY(8px) -> 0`, `opacity: 0 -> 1`) on card hover.
```

---

## PHASE 1 PROMPT: BACKEND FOUNDATION LOCK (INTERNET ARCHIVE IAS3 + HOT-TIER R2 PROXY + AUTH/LIBRARY RLS)

```markdown
# PHASE 1 MASTER ENGINEERING PROMPT: BACKEND FOUNDATION LOCK (INTERNET ARCHIVE IAS3 + HOT-TIER R2 PROXY + AUTH/LIBRARY RLS + /api/v1 CONTRACT)

## AGENT EXECUTION & CREDIT-SAVING PROTOCOL (STRICT)
- You are working directly inside the existing **Lawaih** codebase (`React/TypeScript`, `Cloudflare Workers`, `LAWAIH_R2`, `Supabase`, and `Internet Archive`).
- **DO NOT re-scan, re-index, or re-read the entire repository.** Inspect ONLY `wrangler.toml`, `worker/index.js`, and existing Supabase client/schema files needed for wiring.
- Output **complete, modular, production-ready new files** and **minimal surgical diffs** for existing files. Zero placeholders, zero TODO stubs.
- **Hard Preservation Rules:** Preserve `public_verified_tracks`, `scholars`, `books`, `functions/api/lyrics/[trackId].js`, `lawaih_lyrics_cache_v3`, `SmartArtwork.tsx`, and `catalogService.ts`.

---

## MODULE 1: STORAGE-AGNOSTIC SCHEMA, USER LIBRARY, MODERATION & STRICT RLS

Create `supabase/migrations/lawaih_phase1_foundation.sql`:

1. **Extend Catalog for Hybrid Internet Archive + Hot-Tier R2 Storage:**
   - Add columns (idempotently via `IF NOT EXISTS`) to `tracks` / `public_verified_tracks` and `books`:
     - `storage_provider text DEFAULT 'internet_archive' CHECK (storage_provider IN ('internet_archive', 'r2', 'hybrid'))`
     - `ia_identifier text`, `ia_file_master text`, `ia_file_low text`
     - `r2_hot_key text`, `r2_hot_expires_at timestamptz`
     - `audio_sha256 text` (unique partial index where non-null for strict upload deduplication)
     - `duration_sec integer`, `lufs_integrated real DEFAULT -14.0`, `true_peak_db real DEFAULT -1.0`
     - `moderation_status text DEFAULT 'verified' CHECK (moderation_status IN ('draft', 'processing', 'pending_review', 'verified', 'rejected'))`
     - `uploader_user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL`

2. **Core User, Library & Sync Tables (Mobile & Web Ready):**
   - `user_profiles` (`id uuid PK REFERENCES auth.users(id) ON DELETE CASCADE`, `display_name`, `role text DEFAULT 'listener' CHECK (role IN ('listener', 'creator', 'admin'))`, `verified_scholar_id`, `preferred_languages text[] DEFAULT '{ur,ar,en}'`, `default_qari_id`, `audio_quality_pref text DEFAULT 'auto'`, `sleep_exclude_taste boolean DEFAULT true`, `created_at`).
   - `user_saved_tracks` (`user_id`, `track_id`, `created_at`, composite PK).
   - `user_followed_scholars` (`user_id`, `scholar_id`, `created_at`, composite PK).
   - `user_playlists` (`id uuid PK`, `user_id`, `title`, `description`, `is_public boolean DEFAULT false`, `artwork_url`, `created_at`, `updated_at`) + `playlist_tracks` (`playlist_id`, `track_id`, `position`, `added_at`).
   - `user_playback_state` (`user_id PK`, `track_id`, `position_ms bigint DEFAULT 0`, `ayah_key text`, `queue_ids jsonb DEFAULT '[]'`, `updated_at`).
   - `content_reports` (`id uuid PK`, `reporter_user_id`, `track_id`, `reason`, `details`, `status text DEFAULT 'open'`, `created_at`).

3. **Row-Level Security (RLS) & App-Store-Compliant Account Deletion:**
   - Enable RLS on every user table: users can ONLY read/write their own rows (except `user_playlists` where `is_public = true` is readable by all).
   - Creators can ONLY insert/update/delete tracks where `uploader_user_id = auth.uid()` and `user_profiles.role IN ('creator', 'admin')`.
   - Create RPC `delete_user_account_cascade(target_user_id uuid)` to cleanly wipe all personal rows (required for Google Play Store & Apple App Store compliance).

---

## MODULE 2: INTERNET ARCHIVE `IAS3` CREATOR UPLOAD & DERIVE PIPELINE

Create `worker/creatorUpload.js`:

1. **`POST /api/v1/creator/upload` (Creator Auth Required):**
   - Verifies Supabase JWT and confirms `role IN ('creator', 'admin')`.
   - Validates MIME type (`audio/mpeg`, `audio/mp4`, `audio/ogg`, `audio/flac`, `application/pdf`), max size, and checks `audio_sha256` against Supabase to reject duplicate uploads immediately.
   - Generates a clean deterministic Internet Archive identifier (`lawaih-<slug>-<shortId>`).
   - Streams the file directly to Internet Archive's S3 API (`PUT https://s3.us.archive.org/<ia_identifier>/<filename>`) using:
     - `Authorization: LOW ${env.IA_ACCESS_KEY}:${env.IA_SECRET_KEY}`
     - `x-archive-auto-make-bucket: 1`
     - `x-archive-meta-mediatype: audio` (or `texts` for books)
     - `x-archive-meta-title`, `x-archive-meta-creator`, `x-archive-queue-derive: 1`
   - Inserts track row into Supabase with `moderation_status = 'processing'`.

2. **`GET /api/v1/creator/uploads/:trackId/sync-derive` (Archive.org Free Auto-Transcode Poller):**
   - Fetches `https://archive.org/metadata/<ia_identifier>`.
   - Extracts Internet Archive's free auto-derived **64kbps MP3** (`ia_file_low`), original/VBR audio (`ia_file_master`), and `duration_sec`.
   - Updates Supabase row, transitions status to `'pending_review'` (or `'verified'` for pre-trusted scholars), and fires non-blocking background triggers (`ctx.waitUntil`) for Whisper transcription and Phase 2 embedding.

3. **Moderation & Reporting Routes:**
   - `POST /api/v1/reports` (authenticated user report / DMCA flag).
   - `POST /api/v1/admin/moderate/:trackId` (admin-only approve/reject with reason).

---

## MODULE 3: HOT-TIER `LAWAIH_R2` + COLD-TIER INTERNET ARCHIVE STREAM PROXY (`/api/v1/stream/:trackId`)

Create `worker/streamProxy.js` — **NEVER expose raw `archive.org` URLs to Web or Android clients**:

1. **3-Tier Resolution Waterfall (`GET /api/v1/stream/:trackId?tier=auto|low|high`):**
   - **Tier 1 (Hot-Tier `LAWAIH_R2`, `< 50ms`):** If `r2_hot_key` exists and `r2_hot_expires_at > now()`, stream directly from `LAWAIH_R2` with full HTTP Byte-Range (`206 Partial Content`, `Accept-Ranges: bytes`, `Content-Range`, `Cache-Control: public, max-age=86400`).
   - **Tier 2 (Cached Direct IA Node):** Look up resolved direct storage node URL (`ia80xxxx.us.archive.org/...`) in Cloudflare Cache/KV (6-hour TTL) to skip Archive.org's slow 302 redirect hop.
   - **Tier 3 (Cold-Tier Archive.org Resolve & Proxy):** Resolve `https://archive.org/download/<ia_identifier>/<file>` (picking `ia_file_low` when `tier=low` and available, else `ia_file_master`), store resolved direct node URL in cache, and proxy the exact client `Range` header cleanly with CORS headers for Web Audio API.
2. **Automatic Hot-Tier Promotion (`promoteToHotR2`):**
   - Triggered asynchronously via `ctx.waitUntil` when a track crosses a hot-play threshold (or is tagged `is_featured` / Jumu'ah Surah Al-Kahf): copies the audio object once into `LAWAIH_R2` (`hot/<tier>/<trackId>`) with a 30-day TTL so viral tracks never hit Archive.org rate limits.

---

## MODULE 4: LOCKED `/api/v1/*` USER LIBRARY & COMPLIANCE API

Create `worker/libraryRoutes.js` with consistent JSON envelope `{ ok, data, next_cursor, error }` and Supabase JWT verification middleware (`worker/authMiddleware.js`):
- `GET /api/v1/me/profile` & `PATCH /api/v1/me/preferences`
- `GET /api/v1/me/saved` (cursor-paginated), `POST /api/v1/me/saved/:trackId`, `DELETE /api/v1/me/saved/:trackId`
- `GET /api/v1/me/playlists`, `POST /api/v1/me/playlists`, `POST /api/v1/me/playlists/:id/tracks`, `DELETE /api/v1/me/playlists/:id/tracks/:trackId`
- `GET /api/v1/me/playback-state` & `PUT /api/v1/me/playback-state` (exact ms + ayah cursor)
- `DELETE /api/v1/account` (calls `delete_user_account_cascade` + Supabase Auth admin delete)

Begin immediately with **`lawaih_phase1_foundation.sql`**, **`worker/authMiddleware.js`**, and **`worker/streamProxy.js`**.
```

---

## PHASE 2 PROMPT: CORE MULTI-ALGORITHM & ANTI-EXIT ENGINE

```markdown
# PHASE 2 MASTER ENGINEERING PROMPT: LAWAIH HYPER-RETENTION, MULTI-ALGORITHM & ANTI-EXIT ENGINE

## AGENT EXECUTION & CREDIT-SAVING PROTOCOL (STRICT)
- Continue directly on top of Phase 1. **DO NOT re-scan the entire repository.** Inspect ONLY `worker/index.js`, `worker/streamProxy.js`, and frontend player/home services.
- **Hard Preservation Rules:** Preserve `SmartArtwork.tsx`, `catalogService.ts`, `lawaih_lyrics_cache_v3`, `/api/v1/stream/:trackId`, and offline downloads.

---

## PART 1: SUPERIOR MULTI-ALGORITHM ARCHITECTURE (SPOTIFY + YOUTUBE MUSIC FUSION)

### 1.1 Multi-Retriever Fan-Out (The 8-Engine Candidate Zoo)
On every feed/queue request, fan out in parallel across **8 specialized retrievers**, merge ~300–500 candidates, and deduplicate:
1. **Two-Tower Personalized Vector Retriever (`pgvector` HNSW):** ANN cosine similarity between blended query vector and `item_embeddings` (`vector(1024)`).
2. **Playlist/Session Co-Occurrence Retriever (Item2Vec / Prod2Vec):** Tracks appearing together in user playlists/sessions (`item_cooccurrence`).
3. **Asymmetric Sequential / Next-Track Retriever:** Directional transition probabilities (`A -> B != B -> A`) for Surah order, Part 1 -> Part 2 lectures, and session arcs.
4. **Raw Acoustic & Vocal-Timbre Retriever:** Matches tracks by acoustic vector (`lufs`, `tempo`, `energy`, `vocal_cadence`, `calmness`, `reverb_profile`).
5. **Cross-Format 2-Hop Graph Retriever (Spotify 2T-HGNN, 2024):** Bridges `Quran <-> Lectures <-> Naats <-> Books` across 2 hops.
6. **Geo-Local & Velocity-Spike Retriever:** Time-decayed Z-score momentum segmented by language/region (Urdu, Arabic, English, Bengali, Turkish, Malay).
7. **Cold-Start & Bandit Exploration Retriever:** Dedicated 5–10% quota for newly uploaded tracks using T=0 `@cf/baai/bge-m3` embeddings + Thompson Sampling / UCB bonus.
8. **Continuation & Followed-Creator Retriever:** Unfinished lectures/books/Surahs (exact-second resume) + fresh releases from followed scholars.

### 1.2 Split User State + Rocchio Negative Repulsion + Taste Isolation
- Maintain `long_term_vector` (exponentially decayed all-time saves/completions/repeats) AND `session_vector` (last 10–20 real-time actions). Blend: `q_pos = 0.65 * session_vector + 0.35 * long_term_vector`.
- **Rocchio Negative Repulsion:** When a user taps "Not Interested" or skips 2–3 similar tracks in a row, subtract `session_neg_vector`: `q_active = normalize(q_pos - beta * session_neg_vector)` (`beta = 0.35`).
- **Taste-Profile Isolation:** Exclude Sleep / White-Noise / Kids sessions from mutating `long_term_vector`.

### 1.3 The 4-Tier Ranking Funnel (L0 -> L1 -> L2 -> L3)
- **L0 — Eligibility & Hard Filters:** Recently-played cooldowns, blocked scholars/tracks, duplicate collapsing, language locks.
- **L1 — Fast Pre-Ranker (500 -> 80):** Edge-fast dot product + cached quality scores.
- **L2 — Multi-Head MMoE-Inspired Scorer (80 -> 30):** Combines expected completion time, repeat rate, satisfaction (`5*Save + 4*PlaylistAdd + 4*Share + 6*Rewind`), temporal context, and Nostalgia boost—divided by **Log-Q Popularity Debiasing** (`ln(e + GlobalPlays)^gamma`), minus `<30s` early skip penalty and Home impression fatigue decay (`1 - exp(-0.5 * ignored_impressions)` after 3+ ignores).
- **L3 — Listwise Slate Optimizer (30 -> Final Queue/Shelf):**
  1. **Spotify SPDD Adaptive Multi-Objective Decoding (Aug 2026):** Inject 1–2 auxiliary/discovery items early with a **Dynamic Skip Guard** (if skipped `<30s`, immediately flip the next 3 slots back to pure high-confidence familiarity).
  2. **MMR / DPP Diversity + Steck Calibration (RecSys '18):** Enforce max 1 card per scholar/artwork per shelf and preserve each user's natural format mix (e.g., 50% Quran / 30% Lectures / 20% Naats).
  3. **Acoustic Continuity & Emotional Wave Pacing:** `Slot 1: Instant Comfort Hook -> Slots 2–3: Smooth Flow Lock -> Slot 4: Calculated Discovery -> Slot 5: Nostalgia/Comfort Anchor`.

### 1.4 Shelf-Level Contextual Bandit & Triple-Hybrid Personalized Search
- **Home Layout Bandit (`shelf_bandit_stats`):** Thompson Sampling / LinUCB orders *which shelves* appear at the top by `(user_segment, local_time_bucket, day_of_week, device)`.
- **Personalized Triple-Hybrid Search (`/api/v1/search`):** Exact/prefix + `pg_trgm` Arabic/Urdu transliteration fuzzy match + `bge-m3` semantic vector search + `long_term_vector` re-ranking.

---

## PART 2: THE 8 "ANTI-EXIT MAGIC" SYSTEMS

1. **Exit-Rescue Comfort Anchor:** On `2 rapid skips (<20s)` OR `10s+ aimless Home scrolling`, abort exploration and hot-swap `Up Next #1` with a 99%-confidence Comfort Anchor (`repeat_count >= 5`, last played 14–45 days ago).
2. **Nostalgia Window (Forgetting Curve):** Cooldown high-affinity favorites on Days 0–7, then apply a bell-curve **Nostalgia Resurgence Boost** peaking Days 21–60.
3. **Zero-Gap, Zero-Shock Playback Physics:** Speculative 2-track audio + `lawaih_lyrics_cache_v3` prefetch (`<50ms` switch), Web Audio `-14 LUFS` normalization + `-1 dB` limiter, and subtle 2–3s crossfade (disabled on sequential Quran Surahs).
4. **Subconscious Micro-Signal Radar:** Track `-10s` rewind scrub-backs (`10x` signal + log exact second to `track_rewind_heatmaps`), Mushaf/transcript scroll dwell (`1.5x`), volume-up/down spikes, and lock-screen survival (`> 5 min`).
5. **Sub-Track Climax/Hook Extraction:** Compute `hook_start_sec` from `track_rewind_heatmaps` + verse/transcript boundaries for 2-second instant hooks.
6. **Hyper-Specific Mirror Naming & 1-Line Discovery Framing:** Dynamic temporal shelf titles (*"Quiet Fajr Tilawat • Al-Minshawi & Peace"*) + optional 1-line text reasons (*"Because you replayed Surah Ad-Duha last night"*).
7. **Zeigarnik "Up Next" Gravity + Exact-Ayah Resume:** Subtle "Up Next" preview in mini-player + instant mid-sentence resume.
8. **Islamic Temporal & Spiritual Context Engine:** Fajr (`04:00–06:30`), Work/Commute (`08:00–17:00`), Jumu'ah Surah Al-Kahf hero card (Fridays), Tahajjud/Late Night (`22:00–03:00`).

---

## PART 3: UPLOAD-TO-VIRAL FUNNEL & ANTI-GAMING

- **Stage 0 (T=0):** Embed metadata + first 1,500 chars of `r2_whisper` transcript via `@cf/baai/bge-m3`.
- **Stage 1 (Seed Cohort, 50–200 Plays):** Inject into `is_exploration = true` slots for users with `cosine_similarity >= 0.78`; measure Audience Coherence.
- **Stage 2 (72h/14d Quality Gates):** Valid stream `>= 30s` (`>= 120s` for ambient/noise). Promote if `SaveRate >= 8%`, `EarlySkipRate < 25%`, `CompletionRate >= 70%`.
- **Stage 3 (Escalation):** `Followers' New Drops` -> `Radio/Autoplay (500–5K)` -> `Mixes & Weekly Noor Discovery (5K–50K+)` -> `Home Hero / Trending`.
- **Anti-Gaming Entropy Filter:** Down-weight robotic 31s loops, zero-variance sessions, and muted overnight farming.

## DELIVERABLES
1. `supabase/migrations/lawaih_phase2_rec_engine.sql` (all vector/telemetry/bandit tables + `fanout_candidates_v2` & `hybrid_search_personalized` RPCs).
2. `worker/recEngine.js` (`/api/v1/events/batch`, `/api/v1/embed/item`, `/api/v1/feed/home`, `/api/v1/queue/autoplay`, `/api/v1/search`).
3. `src/services/telemetryService.ts`, `src/services/audioPhysics.ts`, `src/services/recommendationService.ts`.

Begin with **`lawaih_phase2_rec_engine.sql`** and **`worker/recEngine.js`**.
```

---

## PHASE 3 PROMPT: "LAMHAT" CLIPS TAB & ZERO-FRICTION SPOTIFY/YOUTUBE IMPORTER

```markdown
# PHASE 3 MASTER ENGINEERING PROMPT: "LAMHAT" (DEDICATED CLIPS TAB FLYWHEEL) & ZERO-FRICTION SPOTIFY/YOUTUBE IMPORTER

## AGENT EXECUTION & CREDIT-SAVING PROTOCOL (STRICT)
- Continue directly on top of Phases 1–2. **DO NOT re-scan the entire repository.** Inspect ONLY `worker/index.js`, `src/services/telemetryService.ts`, `lawaih_onboarding_v1`, and the primary navigation bar.

---

## MODULE 1: "LAMHAT" — DEDICATED VERTICAL CLIPS TAB & FLYWHEEL

1. **Dedicated Primary Navigation Tab (`Home | Lamhat | Search | Library`):**
   - Place **Lamhat** as Tab #2 in mobile bottom nav and right next to Home in the desktop top bar.
   - **Pre-Warming (`< 50ms` tab switch):** On Home idle, prefetch metadata + first 5s of audio for `Lamhat Clip #1`.
   - **Clean Audio Handoff:** Entering Lamhat pauses active main-player audio (saving exact ms/ayah cursor) and starts Clip #1; leaving Lamhat restores the mini-player—*unless* the user tapped **"Play Full Surah / Lecture"**, in which case the promoted full track takes over seamlessly from that exact millisecond with zero audio cut.
   - Hide bottom mini-player inside Lamhat on mobile so the vertical `100dvh` scroll-snap canvas stays full-screen.

2. **Zero-Duplicate-Storage Windowed Clips:**
   - Every clip is a `[clip_start_sec, clip_end_sec]` (15–45s) window over an existing track streamed via `/api/v1/stream/:trackId` (HTTP Range seek), derived from `track_rewind_heatmaps` peaks, `hook_start_sec`, or clean verse/transcript boundaries.
   - Speculative 2-clip audio + artwork + `lawaih_lyrics_cache_v3` pre-buffering for `< 50ms` vertical swipes.
   - Full-bleed blurred `SmartArtwork` ambient background + center-stage kinetic synced word-by-word Mushaf or `r2_whisper` captions + right-side action rail (`Save`, `Share`, `Add to Playlist`, glowing **"Full Surah / Lecture"** CTA).

3. **Shorts-to-Full-Track Flywheel:**
   - `clip_skip_fast` (`< 3s`) -> updates `session_neg_vector` (Rocchio repulsion).
   - `clip_complete` (`>= 80%`) -> boosts scholar/mood in `session_vector`.
   - `clip_replay` (`>= 1.5x` loop) -> **immediately injects full parent track into `Up Next #1` and Home "Quick Picks"**.
   - Reserve 10–15% of Lamhat slots for Stage 1/2 new uploads (`is_exploration = true`).

---

## MODULE 2: ZERO-FRICTION SPOTIFY / YOUTUBE / YTM PLAYLIST IMPORTER

1. **3 Zero-Login Input Modes (`src/components/MigrationImporter.tsx`):**
   - Paste Public Spotify or YouTube / YouTube Music playlist URL, OR Quick Qari/Scholar Picker, OR Raw Tracklist Paste.
   - Wired into `lawaih_onboarding_v1` (*"Coming from Spotify or YouTube? Bring your vibe in 15s"*) and Library.
2. **Triple-Hybrid Catalog Matcher (`POST /api/v1/import/parse` & `POST /api/v1/import/commit`):**
   - Exact + `pg_trgm` Arabic/Urdu transliteration fuzzy match (`confidence >= 0.85`).
   - `@cf/baai/bge-m3` semantic vector fallback (`confidence >= 0.72`, labeled *"Best Spiritual Match"*).
   - Immediately synthesizes weighted centroid into `user_taste_profiles.long_term_vector`, creates the Lawaih playlist, and launches playback in 1 tap.

## DELIVERABLES
1. `supabase/migrations/lawaih_phase3_lamhat_import.sql` (`lamhat_clips`, `import_jobs`, `get_lamhat_feed`, `match_imported_items`).
2. `worker/lamhatAndImport.js` (`/api/v1/lamhat/*`, `/api/v1/import/*`).
3. `src/components/LamhatPlayer.tsx`, `src/components/MigrationImporter.tsx`, and primary nav tab wiring.

Begin with **`lawaih_phase3_lamhat_import.sql`** and **`worker/lamhatAndImport.js`**.
```

---

## PHASE 4 PROMPT: VIRAL SOCIAL LOCK-IN & SCHOLAR STUDIO

```markdown
# PHASE 4 MASTER ENGINEERING PROMPT: "HALQAH", "LAWAIH BLEND", SHAREABLE AYAH CARDS, "RECAP" & SCHOLAR STUDIO

## AGENT EXECUTION & CREDIT-SAVING PROTOCOL (STRICT)
- Continue directly on top of Phases 1–3. **DO NOT re-scan the entire repository.** Inspect ONLY `wrangler.toml`, `worker/index.js`, and existing player/profile navigation files.

---

## 5 VIRAL & SUPPLY-SIDE MODULES

1. **Halqah — Live Synced Listening Rooms (`worker/halqahRoomDO.js`):**
   - Cloudflare Durable Object over WebSockets with `< 150ms` NTP clock-drift sync so every participant hears the exact same ayah/word with lockstep Mushaf highlighting.
   - Zero-friction guest join (`lawaih.zainaxes.com/halqah/<code>`), host/collaborative queue modes, silent heart/dua pulse reactions, and Friday Jumu'ah Surah Al-Kahf room templates.
2. **Lawaih Blend — Shared Taste Mixes (`POST /api/v1/blend/*`):**
   - Merges two users' `long_term_vector`s (`0.5 * v_A + 0.5 * v_B`) into a daily-refreshing 30-track playlist (50/50 fair contribution) with a Taste Match % score. Non-users opening an invite link enter a 15s quick picker to unlock the live Blend.
3. **One-Tap Shareable Ayah & Quote Cards (`src/services/shareCardGenerator.ts` + `functions/t/[trackId].js`):**
   - Tap 1–4 lines in synced Mushaf or `r2_whisper` transcript -> renders crisp 9:16 (WhatsApp Status / IG Story) or 1:1 PNG via Canvas with `SmartArtwork` ambient gradient + dynamic OpenGraph deep-link (`lawaih.zainaxes.com/t/<trackId>?t=<startSec>&clip=1`).
4. **Lawaih Reflection Recap (`src/components/RecapStories.tsx`):**
   - Monthly, Ramadan, and Annual swipeable story cards (`user_recap_snapshots`): total hours by format, top Qari/scholar, most rewound Ayah/quote, Temporal Identity Badge (*"Fajr Listener"*, *"Jumu'ah Consistent"*), and 1-tap PNG export.
5. **Scholar & Creator Studio (`src/components/CreatorStudio.tsx`):**
   - Displays real-time Algorithmic Tier (`Stage 1 -> Stage 4`), Save Rate, Completion Rate, `<30s` Skip Rate, Lamhat-to-Full Conversion, visual Rewind Heatmap, and 1-tap official Lamhat Clip publisher.

## DELIVERABLES
1. `supabase/migrations/lawaih_phase4_social_studio.sql` (`halqah_rooms`, `blend_invites`, `blend_playlists`, `user_recap_snapshots`, `creator_analytics_daily` + RPCs).
2. `worker/halqahRoomDO.js`, `worker/socialRoutes.js`, and `functions/t/[trackId].js`.
3. `src/components/HalqahRoom.tsx`, `src/components/BlendView.tsx`, `src/services/shareCardGenerator.ts`, `src/components/RecapStories.tsx`, `src/components/CreatorStudio.tsx`.

Begin with **`lawaih_phase4_social_studio.sql`** and **`worker/halqahRoomDO.js` + `worker/socialRoutes.js`**.
```

---

## PHASE 5 PROMPT: OFFLINE-FIRST EDGE SYNC, ADAPTIVE STREAMING, "LAWAIH CONNECT" & ANDROID LAUNCH PREP

```markdown
# PHASE 5 MASTER ENGINEERING PROMPT: OFFLINE-FIRST EDGE SYNC, ADAPTIVE STREAMING, "LAWAIH CONNECT" & CAR/LOCK-SCREEN UX

## AGENT EXECUTION & CREDIT-SAVING PROTOCOL (STRICT)
- Continue directly on top of Phases 1–4. **DO NOT re-scan the entire repository.** Inspect ONLY `wrangler.toml`, `worker/index.js`, `worker/streamProxy.js`, `src/services/audioPhysics.ts`, and `src/services/telemetryService.ts`.
- Preserve existing offline keys (`IndexedDB blob_<trackId>`, `lawaih_downloads/<trackId>.*`, `lawaih_lyrics_cache_v3`).

---

## 4 MOBILE-GRADE CONTINUITY MODULES

1. **Lawaih Connect — Cross-Device Handoff (`worker/userConnectDO.js` + `src/services/connectService.ts`):**
   - Per-user Cloudflare Durable Object using the **WebSocket Hibernation API** (near-zero idle cost).
   - Atomic mid-ayah device transfer (`< 200ms`, remote pause old device + start new device with clock-drift offset) + remote control mode + debounced 15s flush to `user_playback_state`.
2. **Adaptive Bitrate & Network-Aware Streaming (`src/services/adaptiveStreamService.ts`):**
   - Monitors `navigator.connection` + buffer health + stalls (`> 800ms`), dynamically switching `/api/v1/stream/:trackId?tier=low|medium|high` (leveraging Internet Archive's free `64kb` derivative on 3G/Data Saver and master/R2 on Wi-Fi).
3. **Smart Wi-Fi Auto-Caching & On-Device Offline Fallback Ranker:**
   - `offlineAutoCache.ts`: On Wi-Fi + quota (`500MB|1GB|2GB`), auto-caches Thursday night **Surah Al-Kahf** (+ synced Mushaf), next 2–3 unfinished lectures/books, and top 10 Daily Mix tracks. Safe LRU eviction NEVER deletes user-pinned downloads.
   - `offlineRanker.ts`: When offline, runs local Autoplay/Shuffle over `lawaih_offline_index_v1` with acoustic continuity & scholar spacing.
   - `offlineEventSync.ts`: Queues offline `user_events` with `event_uuid` and flushes idempotently (`ON CONFLICT DO NOTHING`) on reconnect.
4. **OS-Level MediaSession, Android Push & Drive Mode:**
   - `mediaSessionController.ts`: Full `navigator.mediaSession` lock-screen metadata, live scrubber, hardware keys, Bluetooth disconnect auto-pause, and lock-screen `-10s` rewind wired into Phase 2's Rewind Heatmap.
   - `DriveModeOverlay.tsx`: High-contrast giant-button Car/Commute mode.
   - Android readiness: `user_push_tokens` table (FCM/APNs) + `public/.well-known/assetlinks.json` for Android App Links.

## DELIVERABLES
1. `supabase/migrations/lawaih_phase5_connect_offline.sql` (`event_uuid` idempotency index + `user_push_tokens`).
2. `worker/userConnectDO.js` + minimal diffs to `wrangler.toml` & `worker/index.js`.
3. Frontend services (`connectService.ts`, `adaptiveStreamService.ts`, `offlineAutoCache.ts`, `offlineRanker.ts`, `offlineEventSync.ts`, `mediaSessionController.ts`) + `DevicePickerPopover.tsx` + `DriveModeOverlay.tsx`.

Begin with **`lawaih_phase5_connect_offline.sql`** and **`worker/userConnectDO.js`**.
```

---

## PHASE 6 PROMPT: SELF-TUNING MLOPS, A/B KILL-SWITCH, COST SHIELD & ETHICAL BILLING / SCHOLAR PAYOUTS

```markdown
# PHASE 6 MASTER ENGINEERING PROMPT: SELF-TUNING MLOPS, LIVE A/B EXPERIMENTATION, COST GUARDRAILS & ETHICAL MONETIZATION / SCHOLAR PAYOUTS

## AGENT EXECUTION & CREDIT-SAVING PROTOCOL (STRICT)
- Continue directly on top of Phases 1–5. **DO NOT re-scan the entire repository.** Inspect ONLY `wrangler.toml`, `worker/index.js`, `worker/recEngine.js`, and `src/components/CreatorStudio.tsx`.

---

## 4 SCALE & SUSTAINABILITY MODULES

1. **Automated Off-Policy ML Weight Tuner (`worker/mlTunerCron.js`):**
   - Nightly/weekly Cloudflare Cron evaluating candidate ranking weight vectors on `impression_logs` + `user_events` via clipped **SNIPS** (`max_clip = 10.0`) with **95% CRM Lower Confidence Bound** safety gate. Stores versioned configs in `rec_model_configs` with 1-click rollback.
2. **Live A/B Experimentation & Auto-Killswitch (`worker/experiments.js`):**
   - Deterministic `SHA256(user_id + ":" + experiment_key) % 100` bucketing across Web, Android, and iOS.
   - Hourly Cron checks `experiment_metrics_daily`: if `<30s` skip rate rises `> +0.5%` OR median session duration drops `> 3%` (`N >= 500`), auto-pauses experiment, reverts to `control`, and logs to `system_alerts`.
3. **Viral-Scale Infrastructure Cost Guardrails (`worker/edgeCache.js` + `worker/streamGuard.js`):**
   - Cloudflare Edge Cache (`caches.default`) with Stale-While-Revalidate on public/anonymous Home shelves, Trending, Jumu'ah hero, and lyric JSONs (cuts Supabase reads 80–90%).
   - Short-lived HMAC-SHA256 signed stream tokens + per-IP/user token-bucket rate limiter on `/api/v1/stream/:trackId` + `250ms` DB latency circuit breaker.
4. **Ethical Monetization, "Lawaih Plus" & User-Centric Scholar Payouts (`worker/billingRoutes.js`):**
   - Zero disruptive ads on Quran playback.
   - Platform-agnostic `user_subscriptions` (`free | plus | patron`) supporting Web (Stripe/Paddle) now and Google Play / App Store IAP later.
   - **User-Centric Monthly Payout Ledger (`compute_monthly_scholar_payouts`):** Splits each subscriber's creator share *strictly* among the verified scholars/Qaris that specific user organically listened to (filtered by Phase 2's behavioral entropy anti-fraud gate) + optional 1-tap direct Scholar Patronage/Sadaqah, surfaced transparently inside `CreatorStudio.tsx`.

## DELIVERABLES
1. `supabase/migrations/lawaih_phase6_mlops_monetization.sql` (`rec_model_configs`, `experiments`, `experiment_metrics_daily`, `system_alerts`, `user_subscriptions`, `scholar_payout_ledger`, `scholar_patronage_txns` + RPCs).
2. `worker/mlTunerCron.js`, `worker/experiments.js`, `worker/edgeCache.js`, `worker/streamGuard.js`, `worker/billingRoutes.js` + minimal `wrangler.toml` cron diffs.
3. `src/components/LawaihPlusModal.tsx`, `src/components/AdminMLOpsDashboard.tsx`, and payout tab diff in `CreatorStudio.tsx`.

Begin with **`lawaih_phase6_mlops_monetization.sql`** and **`worker/mlTunerCron.js` + `worker/experiments.js` + `worker/edgeCache.js`**.
```
