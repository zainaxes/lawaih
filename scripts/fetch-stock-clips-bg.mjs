#!/usr/bin/env node
/**
 * Lawaih Clips 2.0 — Free Multi-Source HD 9:16 Video Pipeline
 *
 * Fetches real motion videos from:
 *  - Source A (optional): Pixabay API (`PIXABAY_API_KEY`)
 *  - Source B (zero key): Wikimedia Commons API (CC0/CC-BY, stores attribution)
 *  - Source C (zero key): Internet Archive Public-Domain Video
 *
 * Runs strict ffprobe quality gate (>= 6s, >= 720px short-edge, real motion),
 * transcodes to 720x1280 30fps H.264 (-t 14, -crf 22, +faststart, -an) + WebP poster,
 * uploads to R2 (`lawaih` + `lawaih-updates`), and publishes `clips-bg/manifest.json`.
 */

import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const BASE_URL = 'https://lawaihmedia.zainaxes.com/clips-bg';
const TARGET_PER_SCENE = Number(process.env.CLIPS_PER_SCENE || 2);
const PIXABAY_API_KEY = (process.env.PIXABAY_API_KEY || '').trim();

const SCENE_QUERIES = {
  nature: [
    'forest stream river',
    'ocean waves',
    'moody clouds sunset',
    'birds flying sunset',
  ],
  rain: [
    'rain falling forest',
    'thunderstorm lightning',
    'jungle mist trees',
  ],
  night: [
    'starry night sky',
    'night clouds moon',
  ],
  madinah: [
    'Masjid an-Nabawi Madinah',
    'Al-Masjid an-Nabawi',
  ],
  makkah: [
    'Masjid al-Haram Kaaba',
    'Kaaba Tawaf Makkah',
  ],
  mosque: [
    'mosque architecture',
    'muslim praying mosque',
  ],
};

function slugify(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$|(?=-$)/g, '')
    .slice(0, 36) || 'clip';
}

async function fetchJson(url, timeoutMs = 12000) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'LawaihMediaPipeline/1.0 (https://lawaih.zainaxes.com)' },
      signal: ac.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function fetchPixabayCandidates(query) {
  if (!PIXABAY_API_KEY) return [];
  const url = `https://pixabay.com/api/videos/?key=${encodeURIComponent(PIXABAY_API_KEY)}&q=${encodeURIComponent(query)}&per_page=8`;
  const data = await fetchJson(url);
  const hits = Array.isArray(data?.hits) ? data.hits : [];
  return hits
    .map((h) => {
      const v = h?.videos?.large || h?.videos?.medium;
      if (!v?.url) return null;
      return {
        source: 'pixabay',
        title: h.tags || query,
        url: v.url,
        attribution: `Pixabay (${h.user || 'CC0'})`,
      };
    })
    .filter(Boolean);
}

async function fetchWikimediaCandidates(query) {
  const url = `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=12&gsrsearch=${encodeURIComponent(query + ' filetype:video')}&prop=videoinfo&viprop=url|size|mime|extmetadata&format=json&origin=*`;
  const data = await fetchJson(url);
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  const out = [];
  for (const p of pages) {
    const vi = Array.isArray(p?.videoinfo) ? p.videoinfo[0] : null;
    if (!vi?.url) continue;
    const mime = String(vi.mime || '').toLowerCase();
    if (!mime.includes('mp4') && !mime.includes('webm')) continue;
    const w = Number(vi.width || 0);
    const h = Number(vi.height || 0);
    if (Math.min(w, h) < 720) continue;
    const artist = vi.extmetadata?.Artist?.value?.replace(/<[^>]+>/g, '').trim() || 'Wikimedia Commons';
    const license = vi.extmetadata?.LicenseShortName?.value || 'CC';
    out.push({
      source: 'wikimedia',
      title: String(p.title || query).replace(/^File:/, ''),
      url: vi.url,
      attribution: `${artist} (${license})`,
    });
  }
  return out;
}

async function fetchArchiveCandidates(query) {
  const url = `https://archive.org/advancedsearch.php?q=${encodeURIComponent(query + ' AND mediatype:movies')}&fl[]=identifier,title&rows=12&output=json`;
  const data = await fetchJson(url);
  const docs = Array.isArray(data?.response?.docs) ? data.response.docs : [];
  const out = [];
  for (const doc of docs.slice(0, 6)) {
    if (!doc?.identifier) continue;
    const meta = await fetchJson(`https://archive.org/metadata/${encodeURIComponent(doc.identifier)}`);
    const files = Array.isArray(meta?.files) ? meta.files : [];
    const mp4 = files.find(
      (f) =>
        typeof f?.name === 'string' &&
        f.name.toLowerCase().endsWith('.mp4') &&
        Number(f.size || 0) > 400_000 &&
        Number(f.size || 0) < 45_000_000
    );
    if (mp4) {
      out.push({
        source: 'archive',
        title: doc.title || doc.identifier,
        url: `https://archive.org/download/${encodeURIComponent(doc.identifier)}/${encodeURIComponent(mp4.name)}`,
        attribution: `Internet Archive (${doc.identifier})`,
      });
    }
  }
  return out;
}

async function downloadFile(url, destPath) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 30000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'LawaihMediaPipeline/1.0' },
      redirect: 'follow',
      signal: ac.signal,
    });
    if (!res.ok) return false;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.byteLength < 250_000) return false;
    fs.writeFileSync(destPath, buf);
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(t);
  }
}

function probeAndVerifyMotion(filePath) {
  try {
    const raw = execFileSync(
      'ffprobe',
      [
        '-v', 'error',
        '-select_streams', 'v:0',
        '-show_entries', 'stream=width,height,avg_frame_rate:format=duration',
        '-of', 'json',
        filePath,
      ],
      { encoding: 'utf8', timeout: 10000 }
    );
    const parsed = JSON.parse(raw);
    const stream = parsed?.streams?.[0];
    const dur = Number(parsed?.format?.duration || 0);
    const w = Number(stream?.width || 0);
    const h = Number(stream?.height || 0);
    if (!Number.isFinite(dur) || dur < 6.0) return { ok: false, reason: `short(${dur.toFixed(1)}s)` };
    if (Math.min(w, h) < 720) return { ok: false, reason: `lowres(${w}x${h})` };

    // Anti-slideshow / static frame check using mpdecimate over first 5 seconds
    const decimate = spawnSync(
      'ffmpeg',
      ['-t', '5', '-i', filePath, '-vf', 'mpdecimate=hi=64*12:lo=64*5:frac=0.33,showinfo', '-f', 'null', '-'],
      { encoding: 'utf8', timeout: 15000 }
    );
    const keptFrames = (decimate.stderr || '').split('Parsed_showinfo').length - 1;
    if (keptFrames < 8) {
      return { ok: false, reason: `static(${keptFrames} unique frames)` };
    }
    return { ok: true, duration: Math.min(14, Math.floor(dur)), width: w, height: h };
  } catch (e) {
    return { ok: false, reason: 'probe_error' };
  }
}

function transcodeClipAndPoster(inputPath, outMp4, outWebp) {
  execFileSync(
    'ffmpeg',
    [
      '-y', '-loglevel', 'error',
      '-i', inputPath,
      '-t', '14',
      '-vf', 'scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,fps=30',
      '-c:v', 'libx264',
      '-profile:v', 'high',
      '-level', '4.0',
      '-pix_fmt', 'yuv420p',
      '-crf', '22',
      '-preset', 'medium',
      '-g', '60',
      '-keyint_min', '60',
      '-movflags', '+faststart',
      '-an',
      outMp4,
    ],
    { timeout: 90000 }
  );

  execFileSync(
    'ffmpeg',
    [
      '-y', '-loglevel', 'error',
      '-ss', '0.5',
      '-i', outMp4,
      '-vframes', '1',
      '-vf', 'scale=720:1280',
      '-c:v', 'libwebp',
      '-quality', '82',
      outWebp,
    ],
    { timeout: 20000 }
  );
}

function uploadR2Object(bucket, key, filePath, contentType, cacheControl) {
  execFileSync(
    'npx',
    [
      '--no-install', 'wrangler', 'r2', 'object', 'put',
      `${bucket}/${key}`,
      '--remote',
      '--file', filePath,
      '--content-type', contentType,
      '--cache-control', cacheControl,
    ],
    { stdio: 'pipe', timeout: 60000 }
  );
}

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lawaih-stock-bg-'));
  console.log(`[pipeline] workDir=${workDir}`);

  const manifest = {
    version: 2,
    generatedAt: new Date().toISOString(),
    madinah: [],
    makkah: [],
    mosque: [],
    nature: [],
    rain: [],
    night: [],
    minimal: [],
  };

  for (const [scene, queries] of Object.entries(SCENE_QUERIES)) {
    const sceneDir = path.join(workDir, scene);
    fs.mkdirSync(sceneDir, { recursive: true });
    console.log(`\n=== Scene: ${scene} ===`);

    const candidates = [];
    for (const q of queries) {
      const [px, wm, ia] = await Promise.all([
        fetchPixabayCandidates(q),
        fetchWikimediaCandidates(q),
        fetchArchiveCandidates(q),
      ]);
      candidates.push(...px, ...wm, ...ia);
    }

    const seenUrls = new Set();
    let accepted = 0;

    for (const cand of candidates) {
      if (accepted >= TARGET_PER_SCENE) break;
      if (seenUrls.has(cand.url)) continue;
      seenUrls.add(cand.url);

      const rawPath = path.join(sceneDir, `cand_${accepted}_${Date.now()}.mp4`);
      const okDl = await downloadFile(cand.url, rawPath);
      if (!okDl) continue;

      const check = probeAndVerifyMotion(rawPath);
      if (!check.ok) {
        console.log(`  [skip] ${cand.source} (${check.reason}): ${cand.title.slice(0, 50)}`);
        fs.unlinkSync(rawPath);
        continue;
      }

      const slug = `${scene}-${slugify(cand.title)}-${accepted + 1}`;
      const outMp4 = path.join(sceneDir, `${slug}.mp4`);
      const outWebp = path.join(sceneDir, `${slug}.webp`);
      try {
        transcodeClipAndPoster(rawPath, outMp4, outWebp);
        fs.unlinkSync(rawPath);
      } catch (e) {
        console.log(`  [err] transcode failed: ${cand.title.slice(0, 40)}`);
        continue;
      }

      const mp4Key = `clips-bg/${scene}/${slug}.mp4`;
      const webpKey = `clips-bg/${scene}/${slug}.webp`;
      for (const bucket of ['lawaih', 'lawaih-updates']) {
        uploadR2Object(bucket, mp4Key, outMp4, 'video/mp4', 'public, max-age=31536000, immutable');
        uploadR2Object(bucket, webpKey, outWebp, 'image/webp', 'public, max-age=31536000, immutable');
      }

      manifest[scene].push({
        id: slug,
        category: scene,
        url: `${BASE_URL}/${scene}/${slug}.mp4`,
        posterUrl: `${BASE_URL}/${scene}/${slug}.webp`,
        poster: `${BASE_URL}/${scene}/${slug}.webp`,
        durationSec: check.duration,
        duration_sec: check.duration,
        width: 720,
        height: 1280,
        source: cand.source,
        attribution: cand.attribution,
      });
      accepted += 1;
      console.log(`  [ok] ${mp4Key} (${cand.source}, ${check.duration}s)`);
    }
  }

  // Preserve any existing scene items if a remote API returned 0 candidates for a scene
  const existing = await fetchJson('https://lawaihmedia.zainaxes.com/clips-bg/manifest.json');
  if (existing) {
    for (const scene of Object.keys(SCENE_QUERIES)) {
      if (manifest[scene].length === 0 && Array.isArray(existing[scene]) && existing[scene].length > 0) {
        manifest[scene] = existing[scene];
        console.log(`[fallback] kept ${existing[scene].length} existing items for ${scene}`);
      }
    }
  }

  const manifestPath = path.join(workDir, 'manifest.json');
  fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  for (const bucket of ['lawaih', 'lawaih-updates']) {
    uploadR2Object(bucket, 'clips-bg/manifest.json', manifestPath, 'application/json; charset=utf-8', 'public, max-age=300');
  }
  console.log('\n[done] Published clips-bg/manifest.json to R2');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
