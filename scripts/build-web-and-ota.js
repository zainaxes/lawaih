/**
 * Smart build wrapper for `npm run build`:
 * - Runs `npx expo export --platform web` -> `dist/`
 * - Renames `dist/assets/node_modules` -> `dist/assets/vendor` and rewrites
 *   references in JS bundles so Cloudflare Pages (which strips `node_modules/`
 *   directories during deploy) serves every Expo icon font and asset cleanly.
 * - When running on Cloudflare Pages (`CF_PAGES=1`) or `SYNC_ANDROID_OTA=1`,
 *   also generates the synced Android Expo Updates v1 OTA bundle inside
 *   `dist/ota/` & `public/ota/` so every GitHub push updates both Web and
 *   installed Android APKs silently without reinstalling.
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

execSync('node scripts/build-identify-worker.js', { cwd: ROOT, stdio: 'inherit' });
execSync('npx expo export --platform web', { cwd: ROOT, stdio: 'inherit' });

// Rewrite `dist/assets/node_modules` -> `dist/assets/vendor` so Cloudflare Pages
// never strips @expo/vector-icons fonts (Ionicons, Feather, etc.) or RN assets.
const nmAssetsDir = path.join(DIST, 'assets', 'node_modules');
const vendorAssetsDir = path.join(DIST, 'assets', 'vendor');
if (fs.existsSync(nmAssetsDir)) {
  fs.rmSync(vendorAssetsDir, { recursive: true, force: true });
  fs.renameSync(nmAssetsDir, vendorAssetsDir);

  const webJsDir = path.join(DIST, '_expo', 'static', 'js', 'web');
  if (fs.existsSync(webJsDir)) {
    for (const file of fs.readdirSync(webJsDir)) {
      if (!file.endsWith('.js')) continue;
      const fullPath = path.join(webJsDir, file);
      const raw = fs.readFileSync(fullPath, 'utf8');
      if (raw.includes('/assets/node_modules/')) {
        fs.writeFileSync(
          fullPath,
          raw.replace(/\/assets\/node_modules\//g, '/assets/vendor/'),
          'utf8'
        );
      }
    }
  }
  console.log('[build] Relocated dist/assets/node_modules -> dist/assets/vendor for Cloudflare Pages.');
}

if (process.env.CF_PAGES === '1' || process.env.SYNC_ANDROID_OTA === '1' || process.env.SYNC_CAPACITOR_OTA === '1') {
  console.log('[build] Synced environment detected -> generating Capacitor OTA bundle...');
  execSync('node scripts/generate-capacitor-ota.js', { cwd: ROOT, stdio: 'inherit' });
}
