#!/usr/bin/env node
/**
 * Resumable Cloudflare R2 Migration Script
 * Mirrors verified book PDFs, audio tracks, book covers, and scholar portraits
 * directly from origin hosts into Cloudflare R2 bucket `lawaih` via edge ingest worker.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function loadEnv() {
  const env = { ...process.env };
  const envPath = path.join(ROOT, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const eq = t.indexOf('=');
      if (eq <= 0) continue;
      const k = t.slice(0, eq).trim();
      let v = t.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (!env[k]) env[k] = v;
    }
  }
  return env;
}

const ENV = loadEnv();
const SUPABASE_URL = (ENV.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = ENV.SUPABASE_SERVICE_ROLE_KEY || '';
const INGEST_ENDPOINT = 'https://lawaih-r2-ingest.help-zyd.workers.dev';
const TOKEN = fs.existsSync('/tmp/r2_ingest_token.txt')
  ? fs.readFileSync('/tmp/r2_ingest_token.txt', 'utf8').trim()
  : '';
const CHECKPOINT_PATH = '/home/zain/.gemini/antigravity/brain/3f92c00a-c2f3-41fb-97ed-09180e87a198/scratch/r2_migration_checkpoint.json';

if (!TOKEN) {
  console.error('Missing /tmp/r2_ingest_token.txt');
  process.exit(1);
}

async function fetchPlaintextAlahazratTracks() {
  const url = `${SUPABASE_URL}/rest/v1/tracks?select=id,title,audio_64k_url,audio_320k_url&or=(audio_64k_url.ilike.http://*,audio_320k_url.ilike.http://*)`;
  const res = await fetch(url, {
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` },
  });
  if (!res.ok) throw new Error('Failed fetching plaintext tracks: ' + res.status);
  return await res.json();
}

function guessImgExt(url) {
  const clean = String(url || '').split('?')[0].toLowerCase();
  if (clean.endsWith('.png')) return 'png';
  if (clean.endsWith('.webp')) return 'webp';
  return 'jpg';
}

function guessContentType(key) {
  if (key.endsWith('.pdf')) return 'application/pdf';
  if (key.endsWith('.mp3')) return 'audio/mpeg';
  if (key.endsWith('.png')) return 'image/png';
  if (key.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

async function ingestOne(job) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(INGEST_ENDPOINT, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${TOKEN}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          key: job.key,
          sourceUrl: job.sourceUrl,
          contentType: guessContentType(job.key),
        }),
        signal: AbortSignal.timeout(90000),
      });
      const data = await res.json().catch(() => ({ ok: false, rawStatus: res.status }));
      if (res.ok && data.ok) {
        return { ok: true, key: job.key, size: data.size || 0, skipped: Boolean(data.skipped) };
      }
      if (res.status === 402 || res.status === 429 || JSON.stringify(data).toLowerCase().includes('quota')) {
        return { ok: false, fatalQuota: true, key: job.key, status: res.status, data };
      }
      if (attempt === 2) return { ok: false, key: job.key, status: res.status, data };
    } catch (e) {
      if (attempt === 2) return { ok: false, key: job.key, err: String(e?.message || e) };
    }
    await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
  }
}

async function main() {
  const checkpoint = fs.existsSync(CHECKPOINT_PATH)
    ? JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf8'))
    : { completed: {}, failed: {}, totalBytes: 0 };

  const marfatFixes = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/bookMetadataFixes.json'), 'utf8')).byId;
  const bookCovers = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/bookCovers.json'), 'utf8')).byId;
  const scholarPortraits = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/scholarPortraits.json'), 'utf8')).byId;
  const khadim = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/khadimRizviCatalog.json'), 'utf8'));
  const zainaxes = JSON.parse(fs.readFileSync(path.join(ROOT, 'src/data/zainaxesArchiveBayans.json'), 'utf8'));
  const plainAlahazrat = await fetchPlaintextAlahazratTracks();

  const brokenCovers = new Set([
    'https://archive.org/services/img/waq76356',
    'https://archive.org/services/img/LubabUlIhya',
    'https://archive.org/services/img/Minhaj-ul-Qasideen',
  ]);

  const jobs = [];
  const seenKeys = new Set();
  const pushJob = (kind, refId, key, sourceUrl) => {
    if (!sourceUrl || seenKeys.has(key)) return;
    seenKeys.add(key);
    jobs.push({ kind, refId, key, sourceUrl });
  };

  // Priority 1: small covers, portraits, and 49 plaintext alahazrat audio files
  for (const [id, fix] of Object.entries(marfatFixes)) {
    if (fix.coverUrl) {
      pushJob('marfat_cover', id, `covers/marfat/${id}.${guessImgExt(fix.coverUrl)}`, fix.coverUrl);
    }
  }
  for (const [id, cov] of Object.entries(bookCovers)) {
    if (brokenCovers.has(cov)) continue;
    if (marfatFixes[id]) continue;
    pushJob('book_cover', id, `covers/books/${id}.${guessImgExt(cov)}`, cov);
  }
  for (const [id, port] of Object.entries(scholarPortraits)) {
    pushJob('portrait', id, `portraits/${id}.${guessImgExt(port)}`, port);
  }
  for (const t of plainAlahazrat) {
    const u = t.audio_320k_url || t.audio_64k_url;
    if (u) pushJob('plain_audio', t.id, `audio/alahazrat/${t.id}.mp3`, u);
  }

  // Priority 2: 371 hardcoded bayans (Khadim Rizvi + Zainaxes Archive)
  for (const t of khadim.tracks || []) {
    if (t.media_url) pushJob('bayan_audio', t.id, `audio/bayans/${t.id}.mp3`, t.media_url);
  }
  for (const t of zainaxes.tracks || []) {
    if (t.media_url) pushJob('bayan_audio', t.id, `audio/bayans/${t.id}.mp3`, t.media_url);
  }

  // Priority 3: 220 Marfat online-home.ca PDFs
  for (const [id, fix] of Object.entries(marfatFixes)) {
    if (fix.pdfUrl) pushJob('marfat_pdf', id, `books/marfat/${id}.pdf`, fix.pdfUrl);
  }

  const pending = jobs.filter((j) => !checkpoint.completed[j.key]);
  console.log(`[r2-migrate] Total jobs: ${jobs.length}, Already done: ${jobs.length - pending.length}, Pending: ${pending.length}`);

  let idx = 0;
  let done = 0;
  let abortedQuota = false;

  const saveCheckpoint = () => {
    fs.mkdirSync(path.dirname(CHECKPOINT_PATH), { recursive: true });
    fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify(checkpoint, null, 2));
  };

  async function worker() {
    while (idx < pending.length && !abortedQuota) {
      const job = pending[idx++];
      const res = await ingestOne(job);
      if (res.ok) {
        checkpoint.completed[job.key] = {
          kind: job.kind,
          refId: job.refId,
          size: res.size,
          publicUrl: `https://lawaihmedia.zainaxes.com/${job.key}`,
        };
        if (!res.skipped) checkpoint.totalBytes += res.size;
      } else {
        checkpoint.failed[job.key] = res;
        if (res.fatalQuota) {
          abortedQuota = true;
          console.error('[r2-migrate] Quota limit detected:', res);
        }
      }
      done++;
      if (done % 25 === 0 || done === pending.length) {
        saveCheckpoint();
        const gb = (checkpoint.totalBytes / 1073741824).toFixed(2);
        console.log(`[r2-migrate] Progress ${done}/${pending.length} | uploaded ~${gb} GB | failed=${Object.keys(checkpoint.failed).length}`);
      }
    }
  }

  await Promise.all(Array.from({ length: 8 }, worker));
  saveCheckpoint();
  console.log('[r2-migrate] COMPLETE. Total completed:', Object.keys(checkpoint.completed).length, 'Failed:', Object.keys(checkpoint.failed).length);
}

main().catch((err) => {
  console.error('[r2-migrate] Fatal:', err);
  process.exit(1);
});
