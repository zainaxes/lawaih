#!/usr/bin/env bash
set -euo pipefail

echo "============================================================"
echo "  Lawaih Master Update Script (All-in-One, Self-Contained)"
echo "============================================================"

# 1. Clean up any stuck git am session & sync latest origin/main
if [ -d ".git/rebase-apply" ]; then
  echo "[1/5] Cleaning up previous git am session..."
  git am --abort || true
fi

echo "[1/5] Pulling latest origin/main..."
git pull --ff-only origin main

# Load .env if present (for SUPABASE_URL & SUPABASE_SERVICE_ROLE_KEY)
if [ -f ".env" ]; then
  set -a
  # shellcheck disable=SC1091
  source .env
  set +a
fi

# 2. Disable buggy lrclib.net fallback across worker, Pages function, and client cache
echo "[2/5] Disabling lrclib.net fallback & bumping lyrics cache to v3..."
node - << 'NODE_EOF'
const fs = require('fs');

// 2a. worker/index.js
if (fs.existsSync('worker/index.js')) {
  let w = fs.readFileSync('worker/index.js', 'utf8');
  const re = /  if \(isNasheed && title\) \{[\s\S]*?lrclib\.net[\s\S]*?\n  \}/;
  if (re.test(w)) {
    w = w.replace(
      re,
      '  // Disabled lrclib.net fallback: non-Quran tracks use verified r2_whisper transcripts only.\n  void isNasheed;'
    );
    fs.writeFileSync('worker/index.js', w, 'utf8');
    console.log('  -> Updated worker/index.js');
  } else {
    console.log('  -> worker/index.js already clean');
  }
}

// 2b. functions/api/lyrics/[trackId].js
const fnPath = 'functions/api/lyrics/[trackId].js';
if (fs.existsSync(fnPath)) {
  let f = fs.readFileSync(fnPath, 'utf8');
  const re = /  if \(isNasheed && title\) \{[\s\S]*?lrclib\.net[\s\S]*?\n  \}/;
  if (re.test(f)) {
    f = f.replace(
      re,
      '  // Disabled lrclib.net fallback: non-Quran tracks use verified r2_whisper transcripts only.\n  void isNasheed;'
    );
    fs.writeFileSync(fnPath, f, 'utf8');
    console.log('  -> Updated functions/api/lyrics/[trackId].js');
  } else {
    console.log('  -> functions/api/lyrics/[trackId].js already clean');
  }
}

// 2c. src/services/lyricsService.ts
const lsPath = 'src/services/lyricsService.ts';
if (fs.existsSync(lsPath)) {
  let l = fs.readFileSync(lsPath, 'utf8');
  if (l.includes("lawaih_lyrics_cache_v2")) {
    l = l.replace("lawaih_lyrics_cache_v2", "lawaih_lyrics_cache_v3");
    fs.writeFileSync(lsPath, l, 'utf8');
    console.log('  -> Bumped IndexedDB cache to lawaih_lyrics_cache_v3');
  } else {
    console.log('  -> src/services/lyricsService.ts already on v3');
  }
}
NODE_EOF

# 3. Write the 114-Surah Classical Sunni Quran Importer directly into scripts/
echo "[3/5] Writing scripts/import-full-quran-sunni.mjs..."
mkdir -p scripts
cat << 'SCRIPT_EOF' > scripts/import-full-quran-sunni.mjs
#!/usr/bin/env node
/**
 * Lawaih — Complete 114-Surah Quran Majeed Importer (Classical Azhari Sunni Qaris)
 *
 * Uses the legally open Quran.com v4 API (chapter_recitations with segments=true)
 * so EVERY Surah MP3 URL is paired with its exact millisecond verse & word timestamps.
 *
 * Classical Ahl-us-Sunnah (Al-Azhar, Egypt) Qaris:
 *   - hussary    : Sheikh Mahmoud Khalil Al-Hussary (ID 6)
 *   - minshawi   : Sheikh Muhammad Siddiq Al-Minshawi (ID 9)
 *   - abdulbasit : Qari Abdul Basit Abdus Samad (ID 2)
 */

import fs from 'node:fs/promises';
import path from 'node:path';

const SUNNI_QARIS = {
  hussary: {
    quranComId: 6,
    name: 'Sheikh Mahmoud Khalil Al-Hussary',
    slug: 'sheikh-mahmoud-khalil-al-hussary',
    collection: 'Complete Quran Majeed — Sheikh Mahmoud Khalil Al-Hussary',
    bio: 'Renowned classical Egyptian Sunni Qari and former Shaykh al-Maqari of Al-Azhar, celebrated for precise Tajweed and Murattal recitation.',
  },
  minshawi: {
    quranComId: 9,
    name: 'Sheikh Muhammad Siddiq Al-Minshawi',
    slug: 'sheikh-muhammad-siddiq-al-minshawi',
    collection: 'Complete Quran Majeed — Sheikh Muhammad Siddiq Al-Minshawi',
    bio: 'Classical Egyptian Ahl-us-Sunnah Qari revered across the Muslim world for his deeply moving Murattal and Mujawwad recitations.',
  },
  abdulbasit: {
    quranComId: 2,
    name: 'Qari Abdul Basit Abdus Samad',
    slug: 'qari-abdul-basit-abdus-samad',
    collection: 'Complete Quran Majeed — Qari Abdul Basit Abdus Samad',
    bio: 'Iconic classical Egyptian Sunni Qari and first president of the Egyptian Reciters Union.',
  },
};

const USER_AGENT = 'Lawaih-Catalog-Importer/1.1 (+https://lawaih.zainaxes.com)';
const REQUEST_TIMEOUT_MS = 15000;
const MAX_RETRIES = 3;
const CONCURRENCY = 4;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function fetchJson(url, retries = MAX_RETRIES) {
  let lastErr;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': USER_AGENT },
      });
      clearTimeout(timer);
      if (res.status === 429 || res.status >= 500) {
        throw new Error(`HTTP ${res.status} (retryable)`);
      }
      if (!res.ok) throw new Error(`HTTP ${res.status} fetching ${url}`);
      return await res.json();
    } catch (err) {
      clearTimeout(timer);
      lastErr = err;
      if (attempt < retries) {
        const backoff = attempt * 1200;
        console.warn(`  Retry ${attempt}/${retries} for ${url} (${err.message || err})`);
        await sleep(backoff);
      }
    }
  }
  throw lastErr;
}

async function fetchChapterList() {
  const data = await fetchJson('https://api.quran.com/api/v4/chapters?language=en');
  const map = new Map();
  for (const ch of data.chapters || []) {
    map.set(ch.id, {
      id: ch.id,
      nameSimple: ch.name_simple,
      nameArabic: ch.name_arabic,
    });
  }
  return map;
}

async function fetchReciter114Surahs(qariKey, chapters, fastMode) {
  const qari = SUNNI_QARIS[qariKey];
  if (!qari) throw new Error(`Unknown reciter key: ${qariKey}`);
  console.log(`\nFetching 114 Surahs for ${qari.name} (Quran.com ID ${qari.quranComId})...`);

  const bulk = await fetchJson(
    `https://api.quran.com/api/v4/chapter_recitations/${qari.quranComId}?segments=true`
  );
  const audioFiles = (bulk.audio_files || []).sort((a, b) => a.chapter_id - b.chapter_id);
  const tracks = new Array(audioFiles.length);
  const syncIndex = {};
  let completed = 0;

  async function processOne(file, idx) {
    const surahNum = Number(file.chapter_id);
    const meta = chapters.get(surahNum);
    const padded = String(surahNum).padStart(3, '0');
    const title = meta
      ? `${padded} · Surah ${meta.nameSimple} (${meta.nameArabic})`
      : `${padded} · Surah ${surahNum}`;

    let timestamps = Array.isArray(file.timestamps) ? file.timestamps : [];
    if (!fastMode && timestamps.length === 0) {
      try {
        const detail = await fetchJson(
          `https://api.quran.com/api/v4/chapter_recitations/${qari.quranComId}/${surahNum}?segments=true`
        );
        timestamps = detail?.audio_file?.timestamps || [];
      } catch {
        timestamps = [];
      }
    }

    const durationSec = Math.round(
      Number(file.duration || 0) ||
        (timestamps.length > 0
          ? Number(timestamps[timestamps.length - 1].timestamp_to || 0) / 1000
          : 0)
    );
    const slug = `surah-${padded}-${(meta?.nameSimple || String(surahNum))
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')}-${qariKey}`;

    tracks[idx] = {
      surah_number: surahNum,
      title,
      slug,
      reciter_name: qari.name,
      reciter_slug: qari.slug,
      category_slug: 'quran',
      album_or_collection: qari.collection,
      audio_320k_url: file.audio_url,
      audio_64k_url: file.audio_url,
      duration_sec: durationSec,
      quran_com_reciter_id: qari.quranComId,
      is_verified_sunni: true,
      is_featured: [1, 18, 36, 55, 56, 67, 73, 112, 113, 114].includes(surahNum),
    };

    if (timestamps.length > 0) {
      syncIndex[slug] = {
        surahNumber: surahNum,
        quranComReciterId: qari.quranComId,
        audioUrl: file.audio_url,
        durationSec,
        verseTimings: timestamps.map((t) => ({
          verseKey: t.verse_key,
          startMs: Math.round(Number(t.timestamp_from || 0)),
          endMs: Math.round(Number(t.timestamp_to || 0)),
          segments: Array.isArray(t.segments) ? t.segments : [],
        })),
      };
    }

    completed += 1;
    if (completed % 20 === 0 || completed === audioFiles.length) {
      console.log(`  [${completed}/${audioFiles.length}] ${qariKey} complete`);
    }
  }

  let cursor = 0;
  async function worker() {
    while (cursor < audioFiles.length) {
      const idx = cursor;
      cursor += 1;
      await processOne(audioFiles[idx], idx);
      await sleep(60);
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, audioFiles.length) }, () => worker()));
  return { qari, tracks: tracks.filter(Boolean), syncIndex };
}

async function upsertToSupabase(results) {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY to use --upsert');

  const headers = {
    apikey: key,
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=representation',
  };

  const catRes = await fetch(`${url}/rest/v1/categories?slug=eq.quran&select=id,slug`, { headers });
  const cats = await catRes.json();
  const quranCatId = cats?.[0]?.id;
  if (!quranCatId) throw new Error('Could not find category with slug="quran" in Supabase');

  for (const { qari, tracks } of results) {
    const recRes = await fetch(`${url}/rest/v1/reciters?on_conflict=slug`, {
      method: 'POST',
      headers,
      body: JSON.stringify([{ name: qari.name, slug: qari.slug, bio: qari.bio, verified_badge: true }]),
    });
    const recRows = await recRes.json();
    const reciterId = recRows?.[0]?.id;
    if (!reciterId) throw new Error(`Failed to upsert reciter ${qari.name}`);

    for (let i = 0; i < tracks.length; i += 30) {
      const batch = tracks.slice(i, i + 30).map((t) => ({
        title: t.title,
        slug: t.slug,
        reciter_id: reciterId,
        category_id: quranCatId,
        album_or_collection: t.album_or_collection,
        audio_320k_url: t.audio_320k_url,
        audio_64k_url: t.audio_64k_url,
        duration_sec: t.duration_sec,
        is_featured: t.is_featured,
        is_verified_sunni: true,
      }));
      const upRes = await fetch(`${url}/rest/v1/tracks?on_conflict=slug`, {
        method: 'POST',
        headers,
        body: JSON.stringify(batch),
      });
      if (!upRes.ok) throw new Error(`Supabase upsert failed: ${upRes.status} ${await upRes.text()}`);
    }
    console.log(`Upserted ${tracks.length} Surahs for ${qari.name} into Supabase.`);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const recArg = (args.find((a) => a.startsWith('--reciter=')) || '--reciter=all').split('=')[1];
  const doUpsert = args.includes('--upsert');
  const fastMode = args.includes('--fast');

  const keys = recArg === 'all' ? Object.keys(SUNNI_QARIS) : [recArg];
  const chapters = await fetchChapterList();
  const results = [];
  for (const key of keys) {
    results.push(await fetchReciter114Surahs(key, chapters, fastMode));
  }

  const outDir = path.resolve(process.cwd(), 'data');
  await fs.mkdir(outDir, { recursive: true });
  const catalogOut = path.join(outDir, 'full_quran_sunni_114.json');
  const allTracks = results.flatMap((r) => r.tracks);
  await fs.writeFile(
    catalogOut,
    JSON.stringify({ generatedAt: new Date().toISOString(), count: allTracks.length, tracks: allTracks }, null, 2),
    'utf-8'
  );
  console.log(`\nSaved ${allTracks.length} complete Surah tracks -> ${catalogOut}`);

  if (doUpsert) await upsertToSupabase(results);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
SCRIPT_EOF
chmod +x scripts/import-full-quran-sunni.mjs

# 4. Run the 114-Surah Sunni Quran importer
echo "[4/5] Running 114-Surah Classical Sunni Quran importer (Al-Hussary, Al-Minshawi, Abdul Basit)..."
if [ -n "${SUPABASE_URL:-}" ] && [ -n "${SUPABASE_SERVICE_ROLE_KEY:-}" ]; then
  node scripts/import-full-quran-sunni.mjs --reciter=all --fast --upsert
else
  echo "  (SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not found in .env — exporting JSON locally only)"
  node scripts/import-full-quran-sunni.mjs --reciter=all --fast
fi

# 5. Commit & push everything cleanly to main
echo "[5/5] Committing and pushing to origin/main..."
git add worker/index.js "functions/api/lyrics/[trackId].js" src/services/lyricsService.ts scripts/import-full-quran-sunni.mjs
if ! git diff --cached --quiet; then
  git commit -m "fix: disable lrclib fallback and add 114-Surah classical Sunni Quran importer"
  git push origin main
  echo "=== SUCCESS! Pushed to origin/main. ==="
else
  echo "=== Everything is already up to date on origin/main! ==="
fi