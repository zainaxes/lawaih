/**
 * Lawaih Self-Hosted Expo Updates Protocol v1 Generator
 *
 * Exports the Android JS + Assets bundle via `npx expo export --platform android`
 * and writes a standards-compliant Expo Updates v1 manifest + content-addressed
 * assets into `public/ota/` (and `dist/ota/` if `dist/` exists) so Cloudflare Pages
 * serves both Web AND silent background Android OTA auto-updates from the exact
 * same GitHub commit.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const EXPORT_DIR = path.join(ROOT, '.ota-export');
const PUBLIC_OTA_DIR = path.join(ROOT, 'public', 'ota');
const DIST_OTA_DIR = path.join(ROOT, 'dist', 'ota');

const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8'));
const expoConfig = appJson.expo || {};
const RUNTIME_VERSION = String(expoConfig.runtimeVersion || expoConfig.version || '1.0.0');

const MIME_MAP = {
  js: 'application/javascript',
  hbc: 'application/javascript',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  ttf: 'font/ttf',
  otf: 'font/otf',
  woff: 'font/woff',
  woff2: 'font/woff2',
  json: 'application/json',
  mp3: 'audio/mpeg',
  svg: 'image/svg+xml',
};

function sha256Base64Url(buf) {
  return crypto
    .createHash('sha256')
    .update(buf)
    .digest('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function md5Hex(buf) {
  return crypto.createHash('md5').update(buf).digest('hex');
}

function uuidFromHash(hexHash) {
  const h = hexHash.slice(0, 32).padEnd(32, '0');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

function copyDirClean(src, dest) {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.mkdirSync(dest, { recursive: true });
  fs.cpSync(src, dest, { recursive: true });
}

function main() {
  console.log(`[OTA] Exporting Android bundle for runtimeVersion ${RUNTIME_VERSION}...`);
  fs.rmSync(EXPORT_DIR, { recursive: true, force: true });

  execSync(`npx expo export --platform android --output-dir "${EXPORT_DIR}"`, {
    cwd: ROOT,
    stdio: 'inherit',
  });

  const metaPath = path.join(EXPORT_DIR, 'metadata.json');
  if (!fs.existsSync(metaPath)) {
    throw new Error('Missing metadata.json from expo export');
  }
  const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
  const androidMeta = meta?.fileMetadata?.android;
  if (!androidMeta || !androidMeta.bundle) {
    throw new Error('Missing android bundle entry in metadata.json');
  }

  fs.rmSync(PUBLIC_OTA_DIR, { recursive: true, force: true });
  fs.mkdirSync(path.join(PUBLIC_OTA_DIR, 'bundles'), { recursive: true });
  fs.mkdirSync(path.join(PUBLIC_OTA_DIR, 'assets'), { recursive: true });

  // 1. Launch JS/HBC Bundle
  const bundleSrc = path.join(EXPORT_DIR, androidMeta.bundle);
  const bundleBuf = fs.readFileSync(bundleSrc);
  const bundleHash = sha256Base64Url(bundleBuf);
  const bundleKey = md5Hex(bundleBuf);
  const bundleExt = path.extname(androidMeta.bundle).replace(/^\./, '') || 'js';
  const bundleOutName = `android-${bundleKey}.${bundleExt}`;
  fs.writeFileSync(path.join(PUBLIC_OTA_DIR, 'bundles', bundleOutName), bundleBuf);

  const launchAsset = {
    hash: bundleHash,
    key: bundleKey,
    contentType: MIME_MAP[bundleExt] || 'application/javascript',
    fileExtension: `.${bundleExt}`,
    url: `/ota/bundles/${bundleOutName}`,
  };

  // 2. Bundled Static Assets
  const assets = [];
  const rawAssets = Array.isArray(androidMeta.assets) ? androidMeta.assets : [];
  for (const asset of rawAssets) {
    if (!asset || !asset.path) continue;
    const assetSrc = path.join(EXPORT_DIR, asset.path);
    if (!fs.existsSync(assetSrc)) continue;
    const buf = fs.readFileSync(assetSrc);
    const hash = sha256Base64Url(buf);
    const key = md5Hex(buf);
    const ext = String(asset.ext || path.extname(asset.path).replace(/^\./, '') || 'bin').toLowerCase();
    const outName = `${key}.${ext}`;
    fs.writeFileSync(path.join(PUBLIC_OTA_DIR, 'assets', outName), buf);
    assets.push({
      hash,
      key,
      contentType: MIME_MAP[ext] || 'application/octet-stream',
      fileExtension: `.${ext}`,
      url: `/ota/assets/${outName}`,
    });
  }

  // Deterministic Update ID from bundle + commit/timestamp so every real code change triggers silent OTA
  const idSeed = crypto
    .createHash('sha256')
    .update(bundleBuf)
    .update(String(assets.length))
    .digest('hex');

  const manifest = {
    id: uuidFromHash(idSeed),
    createdAt: new Date().toISOString(),
    runtimeVersion: RUNTIME_VERSION,
    launchAsset,
    assets,
    metadata: {},
    extra: {
      expoClient: {
        name: expoConfig.name || 'Lawaih',
        slug: expoConfig.slug || 'lawaih',
        version: expoConfig.version || '1.0.0',
        runtimeVersion: RUNTIME_VERSION,
      },
    },
  };

  fs.writeFileSync(
    path.join(PUBLIC_OTA_DIR, 'android-manifest.json'),
    JSON.stringify(manifest, null, 2)
  );

  // Mirror into dist/ota if web build already ran
  if (fs.existsSync(path.join(ROOT, 'dist'))) {
    copyDirClean(PUBLIC_OTA_DIR, DIST_OTA_DIR);
  }

  fs.rmSync(EXPORT_DIR, { recursive: true, force: true });
  console.log(
    `[OTA] Published Android Expo Updates v1 manifest id=${manifest.id} (${assets.length} assets) -> public/ota/android-manifest.json`
  );
}

main();
