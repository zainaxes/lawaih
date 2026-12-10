/**
 * Bundles the dedicated off-thread Tilawa Web Worker (`tilawaIdentifyWorker.ts`)
 * into `public/tadabbur-workers/tilawa-identify-worker.js` and copies the matching
 * `onnxruntime-web` WASM runtime files into `public/tadabbur-workers/ort/` so both
 * Metro dev (`expo start`) and production Cloudflare Pages (`expo export`) serve
 * the worker + WASM cleanly and offline-ready.
 */

const fs = require('fs');
const path = require('path');
const esbuild = require('esbuild');

const ROOT = path.resolve(__dirname, '..');
const WORKER_ENTRY = path.join(
  ROOT,
  'src',
  'modules',
  'tadabbur',
  'identify',
  'worker',
  'tilawaIdentifyWorker.ts'
);
const OUT_DIR = path.join(ROOT, 'public', 'tadabbur-workers');
const OUT_WORKER = path.join(OUT_DIR, 'tilawa-identify-worker.js');
const ORT_SRC_DIR = path.join(ROOT, 'node_modules', 'onnxruntime-web', 'dist');
const ORT_OUT_DIR = path.join(OUT_DIR, 'ort');

async function buildIdentifyWorker() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(ORT_OUT_DIR, { recursive: true });

  await esbuild.build({
    entryPoints: [WORKER_ENTRY],
    outfile: OUT_WORKER,
    bundle: true,
    format: 'esm',
    platform: 'browser',
    target: ['es2022'],
    minify: true,
    sourcemap: false,
    alias: {
      // Worker runs strictly on the WASM backend (`providers: ['wasm']`).
      // Aliasing `/all` -> `/wasm` removes unused WebGPU/JSEP kernels and
      // loads `ort-wasm-simd-threaded.{mjs,wasm}` (15 MB < 25 MB Pages limit).
      'onnxruntime-web/all': 'onnxruntime-web/wasm',
    },
    define: {
      'process.env.NODE_ENV': '"production"',
    },
  });

  // Copy the exact WASM SIMD runtime pair (< 25 MB Cloudflare Pages limit) matching installed onnxruntime-web
  const ortFiles = ['ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'];
  for (const file of ortFiles) {
    const src = path.join(ORT_SRC_DIR, file);
    const dst = path.join(ORT_OUT_DIR, file);
    if (fs.existsSync(src)) {
      fs.copyFileSync(src, dst);
    }
  }

  const stat = fs.statSync(OUT_WORKER);
  console.log(
    `[identify-worker] Bundled ${path.relative(ROOT, OUT_WORKER)} (${(stat.size / 1024).toFixed(1)} KB) + ORT WASM runtime.`
  );
}

buildIdentifyWorker().catch((err) => {
  console.error('[identify-worker] Failed to bundle worker:', err);
  process.exit(1);
});
