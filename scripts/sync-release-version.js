/**
 * Synchronizes version metadata across all Lawaih release targets
 * (Tauri Desktop, Capacitor Android/iOS, Expo, and in-app OTA updater).
 *
 * Usage: node scripts/sync-release-version.js 1.0.32
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const rawVer = String(process.argv[2] || process.env.RELEASE_VERSION || '')
  .trim()
  .replace(/^v/i, '');

if (!/^\d+\.\d+\.\d+$/.test(rawVer)) {
  console.error(`[sync-release-version] Invalid semver: "${rawVer}"`);
  process.exit(1);
}

const [maj, min, pat] = rawVer.split('.').map((n) => parseInt(n, 10));
const versionCode = maj * 10000 + min * 100 + pat;

const tauriPath = path.join(ROOT, 'src-tauri', 'tauri.conf.json');
if (fs.existsSync(tauriPath)) {
  const conf = JSON.parse(fs.readFileSync(tauriPath, 'utf8'));
  conf.version = rawVer;
  fs.writeFileSync(tauriPath, `${JSON.stringify(conf, null, 2)}\n`);
}

const cargoPath = path.join(ROOT, 'src-tauri', 'Cargo.toml');
if (fs.existsSync(cargoPath)) {
  const raw = fs.readFileSync(cargoPath, 'utf8');
  fs.writeFileSync(cargoPath, raw.replace(/^version\s*=\s*"[^"]+"/m, `version = "${rawVer}"`));
}

const pkgPath = path.join(ROOT, 'package.json');
if (fs.existsSync(pkgPath)) {
  const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
  pkg.version = rawVer;
  fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);
}

const appJsonPath = path.join(ROOT, 'app.json');
if (fs.existsSync(appJsonPath)) {
  const appJson = JSON.parse(fs.readFileSync(appJsonPath, 'utf8'));
  if (appJson.expo) {
    appJson.expo.version = rawVer;
    if (appJson.expo.android) {
      appJson.expo.android.versionCode = versionCode;
    }
  }
  fs.writeFileSync(appJsonPath, `${JSON.stringify(appJson, null, 2)}\n`);
}

const otaPath = path.join(ROOT, 'src', 'platform', 'otaUpdater.ts');
if (fs.existsSync(otaPath)) {
  const raw = fs.readFileSync(otaPath, 'utf8');
  fs.writeFileSync(
    otaPath,
    raw.replace(/currentVersion:\s*'[^']+'/, `currentVersion: '${rawVer}'`)
  );
}

console.log(`[sync-release-version] Synced all targets to v${rawVer} (code ${versionCode})`);
