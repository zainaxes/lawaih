#!/usr/bin/env bash
set -euo pipefail

# Build Lawaih Desktop (.AppImage + .deb) locally on Ubuntu / Debian / Linux Mint
# Requires Rust toolchain + WebKitGTK 4.1 + Ayatana AppIndicator libraries.

echo "[Lawaih Linux Build] Building web bundle..."
npm run build

echo "[Lawaih Linux Build] Building Tauri .deb and .AppImage..."
npx tauri build --bundles deb,appimage

echo "[Lawaih Linux Build] Artifacts generated under src-tauri/target/release/bundle/"
