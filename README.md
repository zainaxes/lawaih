# Lawaih (لوائح)

**Lawaih** is a free, ad-free Ahl-us-Sunnah wal-Jama'ah audio and Islamic literature streaming platform.

- **Web Platform:** [https://lawaih.zainaxes.com](https://lawaih.zainaxes.com)
- **Native Downloads:** [https://lawaih.zainaxes.com/download](https://lawaih.zainaxes.com/download)
- **Creator Studio:** [https://creators.lawaih.zainaxes.com](https://creators.lawaih.zainaxes.com)

---

## Core Capabilities

- **Quran Tilawat & Synced Mushaf:** 114-Surah Quran recitations with ayah-level audio synchronization and Urdu/English *Kanz-ul-Iman* translations.
- **Bayans, Naat Sharif & Nasheeds:** Strictly curated Ahl-us-Sunnah lectures, vocals-only Naat Sharif with Urdu kalam display, Dua & Azkar, and 24/7 Haramain live radio streams.
- **Classical Sunni Kutub:** Classical Islamic PDF library with byte-range streaming, bookmarks, and offline downloads.
- **Lawaih Connect & Halqah:** Real-time synced listening rooms and cross-device playback handoff powered by Cloudflare Durable Objects.
- **Companion Utilities:** Built-in Salah times & Qibla compass, Digital Tasbih, and Hijri calendar.
- **Lawaih for Creators:** Dedicated portal for verified Qaris, Naat Khawans, scholars, and publishers to publish and manage audio and PDF releases.

---

## Cross-Platform Architecture

All targets share a single TypeScript / React UI bundle built into `dist/`:

| Target | Runtime / Wrapper | Key Capabilities |
| :--- | :--- | :--- |
| **Web / PWA** | Cloudflare Pages + Edge Workers | Edge SEO middleware, range-proxied media streaming, service worker cache |
| **Android** (`com.zainaxes.lawaih`) | Capacitor 8 | Background audio service, lock-screen media controls, offline filesystem storage, system Chrome Custom Tabs OAuth, self-hosted OTA updates |
| **iOS & iPadOS** | Capacitor 8 + `AVAudioSession` | Background `audio` mode, Lock Screen / Control Center / CarPlay metadata, Stage Manager & Split View adaptive layouts, `ASWebAuthenticationSession` OAuth |
| **Windows / macOS / Linux** | Tauri v2 (Rust) | System Tray background playback, Windows SMTC / macOS Now Playing / Linux MPRIS D-Bus controls (`souvlaki`), deep linking (`lawaih://`), native offline filesystem storage, signed auto-updater |

---

## Project Structure

```text
Lawaih/
├── src/
│   ├── components/         # Shared UI shell, audio player bar, drawers, readers
│   ├── constants/          # Design tokens and catalog constants
│   ├── context/            # Global playback & library state provider
│   ├── hooks/              # Router, PWA install, and lifecycle hooks
│   ├── platform/           # Native mobile/desktop adapters (storage, media, OAuth, OTA)
│   ├── screens/            # Main app views, creator portal, companion tools, /download
│   └── services/           # Supabase, catalog, offline storage, and media controllers
├── functions/              # Cloudflare Pages Edge Functions & _middleware.js
├── worker/                 # Cloudflare Workers API, Durable Objects & cron jobs
├── shared/                 # Shared edge utilities
├── supabase/               # Postgres schemas, RLS policies & Edge Functions
├── android/                # Capacitor Android native project
├── ios/                    # Capacitor iOS & iPadOS Universal Xcode project
├── src-tauri/              # Tauri v2 Rust desktop backend & installers
└── scripts/                # Web/OTA build pipelines & catalog maintenance scripts
```

---

## Development & Build Commands

### Prerequisites
- **Node.js 22+** (`npm install --legacy-peer-deps`)
- **Android builds:** JDK 21 & Android SDK
- **iOS / iPadOS builds:** macOS with Xcode
- **Desktop builds:** Rust toolchain (`rustup`), plus WebKitGTK 4.1 & Ayatana AppIndicator libs on Linux

### Common Scripts

```bash
# Start local web development server
npm run web

# Build production web bundle -> dist/
npm run build

# Build web bundle + self-hosted Capacitor OTA package (dist/ota/)
SYNC_CAPACITOR_OTA=1 npm run build

# TypeScript check
npm run lint

# Sync web assets into Android and iOS native projects
npx cap sync

# Build Android APK / Play Store AAB
npm run build:android:apk
npm run build:android:aab

# Build Linux .deb and .AppImage desktop installers
bash scripts/build-linux-local.sh

# Build Tauri desktop bundle (Windows/macOS/Linux)
npx tauri build
```

---

## Automated CI/CD

Pushing to `main` triggers [.github/workflows/release-all-platforms.yml](.github/workflows/release-all-platforms.yml):
1. Builds `dist/` and generates the mobile OTA zip & manifest (`dist/ota/manifest.json`), deploying web + OTA assets to Cloudflare Pages.
2. Compiles native binaries in parallel across **Android** (`.apk`, `.aab`), **iOS & iPadOS** (`.ipa`), **Windows** (`.exe`, `.msi`), **macOS Universal** (`.dmg`), and **Linux** (`.AppImage`, `.deb`).
3. Publishes all release binaries and `SHA256SUMS.txt` to **GitHub Releases**, surfacing them on [lawaih.zainaxes.com/download](https://lawaih.zainaxes.com/download).

---

## Environment Configuration

Configure runtime environment variables in `.env.local` (never commit secrets):

- `EXPO_PUBLIC_SUPABASE_URL` / `EXPO_PUBLIC_SUPABASE_ANON_KEY`
- `EXPO_PUBLIC_TURNSTILE_SITE_KEY`
- Cloudflare Worker & CI secrets are managed via Wrangler / GitHub Actions secrets.

---

## Contact & Rights

- **Publisher:** ZainAxes
- **General Inquiries:** contact@zainaxes.com
- **Rights & Content Removal:** report@zainaxes.com
