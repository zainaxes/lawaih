/**
 * Lawaih Self-Hosted Capacitor Updater OTA Bundle Generator
 *
 * Packages mobile-required files from `dist/` (excluding `ota/`, desktop/web-only
 * `marketing/`, `wp-content/`, `wp-includes/`, and `assets/aistudio/`) into a lean
 * zip archive well under Cloudflare Pages' 25 MiB per-file limit, and writes
 * `dist/ota/manifest.json` so installed Capacitor Android/iOS apps receive fast OTA updates.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync, execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');
const PUBLIC_OTA = path.join(ROOT, 'public', 'ota');
const DIST_OTA = path.join(DIST, 'ota');

function getVersion() {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const base = String(pkg.version || '1.0.0');
  const runNum =
    process.env.GITHUB_RUN_NUMBER ||
    process.env.CF_PAGES_COMMIT_SHA?.slice(0, 7) ||
    String(Math.floor(Date.now() / 1000));
  const sha =
    process.env.GITHUB_SHA?.slice(0, 7) ||
    process.env.CF_PAGES_COMMIT_SHA?.slice(0, 7) ||
    'local';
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
  const pyScript = [
    'import os, sys, zipfile',
    'root = sys.argv[1]',
    'out_zip = sys.argv[2]',
    'excluded = {"ota", "marketing", "wp-content", "wp-includes"}',
    'with zipfile.ZipFile(out_zip, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as zf:',
    '  for d, dirs, files in os.walk(root):',
    '    rel_dir = os.path.relpath(d, root).replace("\\\\", "/")',
    '    if rel_dir == ".":',
    '      dirs[:] = [x for x in dirs if x not in excluded]',
    '    elif rel_dir == "assets":',
    '      dirs[:] = [x for x in dirs if x != "aistudio"]',
    '    for f in files:',
    '      full = os.path.join(d, f)',
    '      arc = os.path.relpath(full, root).replace("\\\\", "/")',
    '      zf.write(full, arc)',
  ].join('\n');

  try {
    execFileSync('python3', ['-c', pyScript, DIST, zipPath], {
      cwd: ROOT,
      stdio: 'inherit',
    });
  } catch {
    execSync(
      `cd "${DIST}" && zip -9 -r "${zipPath}" . -x "ota/*" "marketing/*" "wp-content/*" "wp-includes/*" "assets/aistudio/*"`,
      { cwd: ROOT, stdio: 'inherit' }
    );
  }

  const zipBuf = fs.readFileSync(zipPath);
  const maxCfPagesBytes = 24 * 1024 * 1024;
  if (zipBuf.length > maxCfPagesBytes) {
    throw new Error(
      `[Capacitor OTA] Bundle ${zipFileName} is ${(zipBuf.length / 1024 / 1024).toFixed(2)} MB which exceeds the 24 MB safety cap for Cloudflare Pages (25 MiB hard limit).`
    );
  }

  const sha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
  const manifest = {
    version,
    minNativeVersion: '1.0.0',
    url: `https://lawaih.zainaxes.com/ota/bundles/${zipFileName}`,
    sha256,
    builtAt: new Date().toISOString(),
  };

  fs.writeFileSync(path.join(DIST_OTA, 'manifest.json'), JSON.stringify(manifest, null, 2));

  // Only mirror into public/ota for local dev/native sync, not inside Cloudflare Pages CI builds
  if (process.env.CF_PAGES !== '1') {
    fs.rmSync(PUBLIC_OTA, { recursive: true, force: true });
    fs.mkdirSync(PUBLIC_OTA, { recursive: true });
    fs.cpSync(DIST_OTA, PUBLIC_OTA, { recursive: true });
  }

  console.log(
    `[Capacitor OTA] Built ${zipFileName} (${(zipBuf.length / 1024 / 1024).toFixed(2)} MB, sha256=${sha256.slice(0, 12)}...)`
  );
}

main();
