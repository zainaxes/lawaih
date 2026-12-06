/**
 * Lawaih Self-Hosted Capacitor Updater OTA Bundle Generator
 *
 * Packages `dist/` (excluding `ota/`) into a zip archive and writes
 * `dist/ota/manifest.json` + `public/ota/` so installed Capacitor Android,
 * iOS, and iPadOS apps receive instant background UI/JS/CSS OTA updates.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PUBLIC_OTA = path.join(ROOT, 'public', 'ota');
const DIST_OTA = path.join(DIST, 'ota');

function getVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const base = String(pkg.version || '1.0.0');
  const runNum = process.env.GITHUB_RUN_NUMBER || process.env.CF_PAGES_COMMIT_SHA?.slice(0, 7) || String(Math.floor(Date.now() / 1000));
  const sha = process.env.GITHUB_SHA?.slice(0, 7) || process.env.CF_PAGES_COMMIT_SHA?.slice(0, 7) || 'local';
  return `${base}-${runNum}-${sha}`;
}

function main() {
  if (!fs.existsSync(DIST)) {
    throw new Error('dist/ does not exist; run expo export first.');
  }

  const version = getVersion();
  const safeName = version.replace(/[^a-zA-Z0-9._-]/g, '_');
  const zipFileName = `lawaih-ota-${safeName}.zip`;

  fs.rmSync(DIST_OTA, { recursive: true, force: true });
  fs.mkdirSync(path.join(DIST_OTA, 'bundles'), { recursive: true });

  const zipPath = path.join(DIST_OTA, 'bundles', zipFileName);

  // Zip dist/ excluding ota/ using zip CLI (available on Ubuntu/Cloudflare/macOS) or Python zipfile
  try {
    execSync(`python3 -c "import os, zipfile; root='${DIST.replace(/\\/g, '/')}'; zf=zipfile.ZipFile('${zipPath.replace(/\\/g, '/')}','w',zipfile.ZIP_DEFLATED);\nfor d,_,fs in os.walk(root):\n if os.path.relpath(d,root).startswith('ota'): continue\n for f in fs:\n  p=os.path.join(d,f); zf.write(p, os.path.relpath(p,root))\nzf.close()"`, {
      cwd: ROOT,
      stdio: 'inherit',
    });
  } catch {
    execSync(`cd "${DIST}" && zip -r "${zipPath}" . -x "ota/*"`, {
      cwd: ROOT,
      stdio: 'inherit',
    });
  }

  const zipBuf = fs.readFileSync(zipPath);
  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');

  const manifest = {
    version,
    minNativeVersion: '1.0.0',
    url: `https://lawaih.zainaxes.com/ota/bundles/${zipFileName}`,
    sha256,
    builtAt: new Date().toISOString(),
  };

  fs.writeFileSync(path.join(DIST_OTA, 'manifest.json'), JSON.stringify(manifest, null, 2));

  fs.rmSync(PUBLIC_OTA, { recursive: true, force: true });
  fs.mkdirSync(PUBLIC_OTA, { recursive: true });
  fs.cpSync(DIST_OTA, PUBLIC_OTA, { recursive: true });

  console.log(`[Capacitor OTA] Built ${zipFileName} (${(zipBuf.length / 1024 / 1024).toFixed(2)} MB, sha256=${sha256.slice(0, 12)}...)`);
}

main();
