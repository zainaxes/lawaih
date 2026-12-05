/**
 * Smart build wrapper for `npm run build`:
 * - Always runs `npx expo export --platform web` -> `dist/`
 * - When running on Cloudflare Pages (`CF_PAGES=1`) or `SYNC_ANDROID_OTA=1`,
 *   also generates the synced Android Expo Updates v1 OTA bundle inside
 *   `dist/ota/` & `public/ota/` so every GitHub push updates both Web and
 *   installed Android APKs silently without reinstalling.
 */
const { execSync } = require('child_process');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');

execSync('npx expo export --platform web', { cwd: ROOT, stdio: 'inherit' });

if (process.env.CF_PAGES === '1' || process.env.SYNC_ANDROID_OTA === '1') {
  console.log('[build] Synced environment detected -> generating Android OTA bundle...');
  execSync('node scripts/generate-ota-update.js', { cwd: ROOT, stdio: 'inherit' });
}
