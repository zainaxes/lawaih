#!/usr/bin/env node
/**
 * Lawaih Internet Archive Bayan Categorization & Sync Script
 * Source: https://archive.org/details/audiobayansbyzainaxes
 *
 * Strictly maps every audio file in `audiobayansbyzainaxes` to its exact Scholar
 * using the ground-truth folder mapping (NEVER guesses or re-categorizes).
 * Unmatched files are explicitly flagged as `Uncategorized`.
 *
 * Also fetches & HTTP-200 verifies real portraits for the 12 Sunni scholars,
 * generates compact runtime dataset (`src/data/zainaxesArchiveBayans.json`),
 * registers verified portraits in `src/data/scholarPortraits.json`,
 * generates idempotent Supabase SQL (`supabase/p6_zainaxes_archive_bayans.sql`),
 * and upserts directly to Supabase when `SUPABASE_SERVICE_ROLE_KEY` is present.
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ARCHIVE_ITEM_ID = 'audiobayansbyzainaxes';
const METADATA_URL = `https://archive.org/metadata/${ARCHIVE_ITEM_ID}`;
const GROUND_TRUTH_MD_PATH = path.join(
  __dirname,
  '..',
  'public',
  'assets',
  'aistudio',
  'Paste_December_05__2026_-_2_02PM_b4461ba2'
);
const GROUND_TRUTH_JSON_PATH = path.join(
  __dirname,
  '..',
  'data',
  'zainaxes_ground_truth_map.json'
);
const RUNTIME_OUT_PATH = path.join(
  __dirname,
  '..',
  'src',
  'data',
  'zainaxesArchiveBayans.json'
);
const PORTRAITS_PATH = path.join(
  __dirname,
  '..',
  'src',
  'data',
  'scholarPortraits.json'
);
const SQL_OUT_PATH = path.join(
  __dirname,
  '..',
  'supabase',
  'p6_zainaxes_archive_bayans.sql'
);

const SUPABASE_URL = (
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co'
).replace(/\/+$/, '');

const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const USER_AGENT = 'LawaihCatalogBot/1.3 (+https://lawaih.zainaxes.com)';

// Canonical scholar metadata (preserving existing Supabase UUIDs where already present!)
const SCHOLAR_PROFILES = {
  'Abdul Habib Attari': {
    id: 'a71f4e10-5b2c-4d8a-9c31-10a8b2c3d401',
    slug: 'abdul-habib-attari',
    bio: 'Sunni Islamic scholar, preacher, and member of the Central Executive Committee of Dawat-e-Islami.',
    wikiEn: ['Abdul Habib Attari', 'Maulana Abdul Habib Attari'],
    wikiUr: ['عبد الحبیب عطاری', 'مولانا عبد الحبیب عطاری'],
    commonsQuery: 'Abdul Habib Attari',
  },
  'Allama Khadim Hussain Rizvi': {
    id: '7d8b4e2a-9c51-4e6a-b831-4f9e20c6a112',
    slug: 'allama-khadim-hussain-rizvi',
    bio: 'Renowned Pakistani Sunni scholar, orator, and teacher of classical Islamic sciences.',
    wikiEn: ['Khadim Hussain Rizvi'],
    wikiUr: ['خادم حسین رضوی'],
    commonsQuery: 'Khadim Hussain Rizvi',
  },
  'Asif Jalali': {
    id: 'a71f4e10-5b2c-4d8a-9c31-10a8b2c3d402',
    slug: 'asif-jalali',
    bio: 'Dr. Allama Ashraf Asif Jalali, Pakistani Sunni scholar, jurist, and orator.',
    wikiEn: ['Ashraf Asif Jalali'],
    wikiUr: ['اشرف آصف جلالی'],
    commonsQuery: 'Ashraf Asif Jalali',
  },
  'Haji Muhammad Imran Attari': {
    id: 'a71f4e10-5b2c-4d8a-9c31-10a8b2c3d403',
    slug: 'haji-muhammad-imran-attari',
    bio: 'Nigran-e-Shura of Dawat-e-Islami and prominent Sunni speaker delivering heart-softening Urdu bayans.',
    wikiEn: ['Imran Attari', 'Haji Imran Attari'],
    wikiUr: ['عمران عطاری', 'حاجی عمران عطاری'],
    commonsQuery: 'Imran Attari',
  },
  'Mufti Ali Asghar Attari': {
    id: 'a71f4e10-5b2c-4d8a-9c31-10a8b2c3d404',
    slug: 'mufti-ali-asghar-attari',
    bio: 'Senior Sunni jurist and Mufti at Dar-ul-Ifta Ahlesunnat, specializing in Islamic finance, Hajj, and jurisprudence.',
    wikiEn: ['Mufti Ali Asghar Attari'],
    wikiUr: ['مفتی علی اصغر عطاری'],
    commonsQuery: 'Ali Asghar Attari',
  },
  'Mufti Muhammad Hassan Attari': {
    id: 'a71f4e10-5b2c-4d8a-9c31-10a8b2c3d405',
    slug: 'mufti-muhammad-hassan-attari',
    bio: 'Sunni Mufti and scholar of Dar-ul-Ifta Ahlesunnat delivering Jumuah bayans, Hadith dars, and theological explanations.',
    wikiEn: ['Mufti Muhammad Hassan Attari'],
    wikiUr: ['مفتی محمد حسن عطاری'],
    commonsQuery: 'Mufti Hassan Attari',
  },
  'Mufti Muhammad Qasim Attari': {
    id: 'a71f4e10-5b2c-4d8a-9c31-10a8b2c3d406',
    slug: 'mufti-muhammad-qasim-attari',
    bio: 'Renowned Sunni Muffassir, jurist, and author of Tafsir Sirat-ul-Jinan.',
    wikiEn: ['Muhammad Qasim Attari', 'Mufti Qasim Attari'],
    wikiUr: ['مفتی محمد قاسم عطاری', 'محمد قاسم عطاری'],
    commonsQuery: 'Mufti Qasim Attari',
  },
  'Muhammad Ilyas Attar Qadri': {
    id: 'a71f4e10-5b2c-4d8a-9c31-10a8b2c3d407',
    slug: 'muhammad-ilyas-attar-qadri',
    bio: 'Ameer-e-Ahlesunnat, founder of Dawat-e-Islami, Sufi Shaykh, and author of classical Urdu Islamic works.',
    wikiEn: ['Ilyas Qadri', 'Muhammad Ilyas Qadri'],
    wikiUr: ['الیاس قادری', 'محمد الیاس قادری'],
    commonsQuery: 'Ilyas Qadri',
  },
  'Peer Ajmal Raza Qadri': {
    // Reuses existing Supabase reciter UUID for Mufti/Peer Ajmal Raza Qadri
    id: '28160540-402e-449e-a88c-d4753d6a9a2e',
    slug: 'peer-ajmal-raza-qadri',
    altSlugs: ['mufti-ajmal-raza-qadri'],
    bio: 'Renowned Pakistani Sunni scholar and orator known for deeply moving lectures on Seerah, Sahaba, and Islamic spirituality.',
    wikiEn: ['Ajmal Raza Qadri', 'Peer Ajmal Raza Qadri'],
    wikiUr: ['اجمل رضا قادری', 'پیر اجمل رضا قادری'],
    commonsQuery: 'Ajmal Raza Qadri',
  },
  'Saqib Raza Mustafai': {
    // Reuses existing Supabase reciter UUID for Muhammad Raza Saqib Mustafai
    id: '5ce6e4ce-325b-42c4-bd4c-b243fd3418ba',
    slug: 'saqib-raza-mustafai',
    altSlugs: ['muhammad-raza-saqib-mustafai'],
    bio: 'Muhammad Raza Saqib Mustafai, founder of Idara-tul-Mustafa and celebrated Sunni scholar and orator.',
    wikiEn: ['Muhammad Raza Saqib Mustafai', 'Raza Saqib Mustafai'],
    wikiUr: ['محمد رضا ثاقب مصطفائی', 'رضا ثاقب مصطفائی'],
    commonsQuery: 'Saqib Raza Mustafai',
  },
  'Suleman Misbahi': {
    id: 'a71f4e10-5b2c-4d8a-9c31-10a8b2c3d408',
    slug: 'suleman-misbahi',
    bio: 'Dr. Hafiz Muhammad Suleman Misbahi, Sunni Islamic scholar and speaker delivering spiritual Urdu bayans.',
    wikiEn: ['Suleman Misbahi', 'Dr Suleman Misbahi'],
    wikiUr: ['سلیمان مصباحی'],
    commonsQuery: 'Suleman Misbahi',
  },
  'Ubaid Raza Attari': {
    id: 'a71f4e10-5b2c-4d8a-9c31-10a8b2c3d409',
    slug: 'ubaid-raza-attari',
    bio: 'Maulana Haji Ubaid Raza Attari Madani, Sunni scholar of Dawat-e-Islami delivering Ilm Ke Moti and Aadab-e-Zindagi series.',
    wikiEn: ['Ubaid Raza Attari'],
    wikiUr: ['عبید رضا عطاری'],
    commonsQuery: 'Ubaid Raza Attari',
  },
};

const AUDIO_EXT_RE = /\.(mp3|ogg|m4a|wav|flac|aac|opus)$/i;
const BAD_IMAGE_RE =
  /(\.svg|\.pdf|\.ogg|\.ogv|\.webm|\.tif|\.tiff|\.gif|flag_of|coat_of_arms|emblem_of|seal_of|logo|icon|symbol|placeholder|commons-logo|wikipedia-logo|ambox|map_of|signature|spectrogram|waveform|__ia_thumb|mausoleum|dargah|shrine|mosque|masjid|kaaba|manuscript|book|cover|grave|tomb|jinazah|funeral)/i;

function deterministicUuid(seed) {
  const hash = crypto.createHash('sha1').update(`lawaih:zainaxes:${seed}`).digest();
  hash[6] = (hash[6] & 0x0f) | 0x50;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  const hex = hash.toString('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20, 32)}`;
}

function slugify(text) {
  const base = String(text || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return base || 'bayan';
}

function cleanDisplayTitle(filename) {
  let s = String(filename || '').replace(AUDIO_EXT_RE, '');
  // Replace fullwidth pipes / double pipes with clean spaced bullet or separator
  s = s.replace(/\s*[｜|]{1,2}\s*/g, ' · ');
  s = s.replace(/？/g, '?').replace(/：/g, ':').replace(/⧸/g, '/').replace(/＂/g, '"');
  // Strip trailing hashtags / handles / double dots
  s = s.replace(/\s+#[A-Za-z0-9_]+/g, '');
  s = s.replace(/\s+@[A-Za-z0-9_]+/g, '');
  s = s.replace(/\s*·\s*$/g, '').replace(/^\s*·\s*/g, '');
  s = s.replace(/\s+/g, ' ').trim();
  return s || 'Islamic Bayan';
}

/**
 * Strict filename normalizer ONLY for matching extension/Unicode/whitespace differences
 * (NEVER matches by scholar name or fuzzy similarity).
 */
function normalizeStrictFilename(rawName) {
  let s = String(rawName || '').trim();
  try {
    s = decodeURIComponent(s);
  } catch {
    // ignore malformed URI sequence
  }
  s = s.normalize('NFC');
  s = s.replace(AUDIO_EXT_RE, '');
  // Normalize only visually identical ASCII/fullwidth punctuation & repeated spaces
  s = s
    .replace(/｜/g, '|')
    .replace(/？/g, '?')
    .replace(/：/g, ':')
    .replace(/⧸/g, '/')
    .replace(/＂/g, '"')
    .replace(/’/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
  return s;
}

function parseGroundTruthMarkdown(mdPath) {
  const text = fs.readFileSync(mdPath, 'utf8');
  const lines = text.split(/\r?\n/);
  const mapping = {};
  let currentScholar = null;

  for (const line of lines) {
    const heading = line.match(/^###\s+Scholar:\s+(.+?)\s*\(\d+\s+files?\)\s*$/i);
    if (heading) {
      currentScholar = heading[1].trim();
      if (!mapping[currentScholar]) mapping[currentScholar] = [];
      continue;
    }
    if (currentScholar) {
      const fileMatch = line.match(/^\s*-\s+`(.+?)`\s*$/);
      if (fileMatch) {
        mapping[currentScholar].push(fileMatch[1]);
      }
    }
  }
  return mapping;
}

async function fetchJson(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function verifyImageHttp200(url) {
  if (!url || BAD_IMAGE_RE.test(url)) return null;
  const cleanUrl = url.split('?')[0];
  for (const method of ['HEAD', 'GET']) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    try {
      const res = await fetch(cleanUrl, {
        method,
        redirect: 'follow',
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'image/*',
          ...(method === 'GET' ? { Range: 'bytes=0-1023' } : {}),
        },
        signal: controller.signal,
      });
      clearTimeout(timer);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if ((res.ok || res.status === 206) && ct.startsWith('image/') && !ct.includes('svg')) {
        return cleanUrl;
      }
    } catch {
      clearTimeout(timer);
    }
  }
  return null;
}

async function fetchScholarPortrait(name, profile, existingPortraits) {
  // Reuse already verified portrait if present in scholarPortraits.json
  const existing =
    existingPortraits.byId?.[profile.id] ||
    existingPortraits.bySlug?.[profile.slug] ||
    (profile.altSlugs || []).map((s) => existingPortraits.bySlug?.[s]).find(Boolean);
  if (existing) {
    const ok = await verifyImageHttp200(existing);
    if (ok) return { url: ok, source: 'existing-verified' };
  }

  // 1. English Wikipedia REST summary
  for (const title of profile.wikiEn || [name]) {
    const data = await fetchJson(
      `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, '_'))}`
    );
    const candidates = [data?.originalimage?.source, data?.thumbnail?.source].filter(Boolean);
    for (const c of candidates) {
      const ok = await verifyImageHttp200(c);
      if (ok) return { url: ok, source: `en.wikipedia.org (${title})` };
    }
  }

  // 2. Urdu Wikipedia REST summary
  for (const title of profile.wikiUr || []) {
    const data = await fetchJson(
      `https://ur.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, '_'))}`
    );
    const candidates = [data?.originalimage?.source, data?.thumbnail?.source].filter(Boolean);
    for (const c of candidates) {
      const ok = await verifyImageHttp200(c);
      if (ok) return { url: ok, source: `ur.wikipedia.org (${title})` };
    }
  }

  // 3. Wikimedia Commons strict image search
  if (profile.commonsQuery) {
    const url =
      `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=5&gsrsearch=${encodeURIComponent(profile.commonsQuery)}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=600&format=json`;
    const data = await fetchJson(url);
    const pages = Object.values(data?.query?.pages || {});
    const tokens = profile.commonsQuery
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length >= 4 && !/^(mufti|maulana|haji|peer|allama|muhammad)$/.test(t));
    for (const p of pages) {
      const title = String(p?.title || '');
      const info = p?.imageinfo?.[0];
      if (!info || !/^image\/(jpeg|jpg|png|webp)$/i.test(info.mime || '')) continue;
      if ((info.width && info.width < 150) || (info.height && info.height < 150)) continue;
      const low = title.toLowerCase();
      if (tokens.length > 0 && !tokens.every((tok) => low.includes(tok.slice(0, 4)))) continue;
      const candidate = info.thumburl || info.url;
      const ok = await verifyImageHttp200(candidate);
      if (ok) return { url: ok, source: `commons.wikimedia.org (${title})` };
    }
  }

  return { url: null, source: 'none' };
}

function sqlStr(v) {
  if (v === null || v === undefined) return 'NULL';
  return `'${String(v).replace(/'/g, "''")}'`;
}

function generateSql(scholars, tracks) {
  const lines = [
    '-- ============================================================================',
    '-- Lawaih P6: Internet Archive `audiobayansbyzainaxes` Strict Scholar Bayan Sync',
    `-- Generated: ${new Date().toISOString()}`,
    `-- Scholars: ${scholars.length} | Matched Bayans: ${tracks.length}`,
    '-- Strictly category = bayans (bayan), cover_url = scholar portrait or NULL (NO archive waveforms)',
    '-- ============================================================================',
    '',
    'BEGIN;',
    '',
  ];

  for (const s of scholars) {
    lines.push(
      `INSERT INTO public.reciters (id, name, slug, bio, avatar_url, verified_badge, is_verified_sunni, monthly_listeners_display)`,
      `VALUES (${sqlStr(s.id)}, ${sqlStr(s.name)}, ${sqlStr(s.slug)}, ${sqlStr(s.bio)}, ${sqlStr(s.avatar_url)}, true, true, ${sqlStr(s.monthly_listeners_display)})`,
      `ON CONFLICT (id) DO UPDATE SET`,
      `  name = EXCLUDED.name,`,
      `  bio = COALESCE(NULLIF(public.reciters.bio, ''), EXCLUDED.bio),`,
      `  avatar_url = COALESCE(EXCLUDED.avatar_url, public.reciters.avatar_url),`,
      `  verified_badge = true,`,
      `  is_verified_sunni = true,`,
      `  monthly_listeners_display = EXCLUDED.monthly_listeners_display;`,
      ''
    );
  }

  lines.push(
    'DO $$',
    'DECLARE',
    '  v_category_id UUID;',
    'BEGIN',
    "  SELECT id INTO v_category_id FROM public.categories WHERE slug IN ('bayans', 'bayan') ORDER BY sort_order ASC LIMIT 1;",
    '  IF v_category_id IS NULL THEN',
    "    RAISE EXCEPTION 'Missing bayans category';",
    '  END IF;',
    ''
  );

  for (const t of tracks) {
    lines.push(
      `  IF NOT EXISTS (SELECT 1 FROM public.tracks WHERE audio_320k_url = ${sqlStr(t.media_url)} OR audio_64k_url = ${sqlStr(t.media_url)}) THEN`,
      `    INSERT INTO public.tracks (id, title, reciter_id, category_id, genre_tags, album_or_collection, cover_url, audio_64k_url, audio_320k_url, duration_sec, is_featured, is_verified_sunni)`,
      `    VALUES (${sqlStr(t.id)}, ${sqlStr(t.title)}, ${sqlStr(t.scholar_id)}, v_category_id, ARRAY['Bayan','Urdu','Ahl-us-Sunnah'], ${sqlStr(`${t.scholar_name} Bayans`)}, NULL, ${sqlStr(t.media_url)}, ${sqlStr(t.media_url)}, ${t.duration_sec || 0}, false, true)`,
      `    ON CONFLICT (id) DO UPDATE SET title = EXCLUDED.title, reciter_id = EXCLUDED.reciter_id, cover_url = NULL, duration_sec = COALESCE(NULLIF(EXCLUDED.duration_sec, 0), public.tracks.duration_sec);`,
      `  END IF;`
    );
  }

  lines.push('END $$;', '', 'COMMIT;', '');
  return lines.join('\n');
}

async function upsertToSupabase(scholars, tracks) {
  if (!SUPABASE_SERVICE_ROLE_KEY) {
    console.log('[DB] SUPABASE_SERVICE_ROLE_KEY not set — runtime JSON + SQL migration generated.');
    return false;
  }

  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    Prefer: 'resolution=merge-duplicates,return=minimal',
  };

  const catRes = await fetch(
    `${SUPABASE_URL}/rest/v1/categories?slug=in.(bayans,bayan)&select=id,slug&limit=1`,
    { headers }
  );
  const cats = catRes.ok ? await catRes.json() : [];
  const categoryId = cats[0]?.id;
  if (!categoryId) throw new Error('Could not find bayans category in Supabase');

  // Upsert scholars
  const recRes = await fetch(`${SUPABASE_URL}/rest/v1/reciters?on_conflict=id`, {
    method: 'POST',
    headers,
    body: JSON.stringify(
      scholars.map((s) => ({
        id: s.id,
        name: s.name,
        slug: s.slug,
        bio: s.bio,
        avatar_url: s.avatar_url,
        verified_badge: true,
        is_verified_sunni: true,
        monthly_listeners_display: s.monthly_listeners_display,
      }))
    ),
  });
  if (!recRes.ok) {
    throw new Error(`Reciters upsert failed: ${recRes.status} ${await recRes.text()}`);
  }

  for (let i = 0; i < tracks.length; i += 50) {
    const chunk = tracks.slice(i, i + 50).map((t) => ({
      id: t.id,
      title: t.title,
      reciter_id: t.scholar_id,
      category_id: categoryId,
      genre_tags: ['Bayan', 'Urdu', 'Ahl-us-Sunnah'],
      album_or_collection: `${t.scholar_name} Bayans`,
      cover_url: null,
      audio_64k_url: t.media_url,
      audio_320k_url: t.media_url,
      duration_sec: t.duration_sec || 0,
      is_featured: false,
      is_verified_sunni: true,
    }));
    const tRes = await fetch(`${SUPABASE_URL}/rest/v1/tracks?on_conflict=id`, {
      method: 'POST',
      headers,
      body: JSON.stringify(chunk),
    });
    if (!tRes.ok) {
      console.warn(`[DB] Track chunk ${i} error:`, tRes.status, await tRes.text());
    }
  }
  console.log(`[DB] Upserted ${scholars.length} scholars and ${tracks.length} bayans directly to Supabase.`);
  return true;
}

async function main() {
  console.log('=== Lawaih Internet Archive Strict Categorizer (audiobayansbyzainaxes) ===');

  // 1. Load ground truth mapping (parse from MD if present, else read saved JSON)
  let groundTruth;
  if (fs.existsSync(GROUND_TRUTH_MD_PATH)) {
    groundTruth = parseGroundTruthMarkdown(GROUND_TRUTH_MD_PATH);
    fs.mkdirSync(path.dirname(GROUND_TRUTH_JSON_PATH), { recursive: true });
    fs.writeFileSync(GROUND_TRUTH_JSON_PATH, JSON.stringify(groundTruth, null, 2) + '\n');
  } else if (fs.existsSync(GROUND_TRUTH_JSON_PATH)) {
    groundTruth = JSON.parse(fs.readFileSync(GROUND_TRUTH_JSON_PATH, 'utf8'));
  } else {
    throw new Error('Ground-truth mapping file not found.');
  }

  // Build strict lookup tables: exact filename -> scholar, and strict normalized stem -> scholar
  const exactMap = new Map();
  const normalizedMap = new Map();
  let totalGroundTruthEntries = 0;

  for (const [scholarName, files] of Object.entries(groundTruth)) {
    for (const file of files) {
      totalGroundTruthEntries += 1;
      exactMap.set(file, scholarName);
      normalizedMap.set(normalizeStrictFilename(file), scholarName);
    }
  }
  console.log(
    `Loaded ground truth: ${Object.keys(groundTruth).length} scholars, ${totalGroundTruthEntries} reference filenames.`
  );

  // 2. Fetch Archive.org metadata
  const metadata = await fetchJson(METADATA_URL);
  if (!metadata || !Array.isArray(metadata.files)) {
    throw new Error(`Failed to fetch Archive.org metadata from ${METADATA_URL}`);
  }

  const originalAudioFiles = metadata.files.filter(
    (f) => f && f.source === 'original' && AUDIO_EXT_RE.test(String(f.name || ''))
  );
  console.log(`Found ${originalAudioFiles.length} original audio files on archive.org/details/${ARCHIVE_ITEM_ID}.`);

  // 3. Strictly match every audio file (NO guessing!)
  const grouped = {};
  for (const scholarName of Object.keys(groundTruth)) {
    grouped[scholarName] = [];
  }
  const uncategorized = [];

  for (const file of originalAudioFiles) {
    const rawName = String(file.name);
    let matchedScholar = exactMap.get(rawName) || null;
    if (!matchedScholar) {
      matchedScholar = normalizedMap.get(normalizeStrictFilename(rawName)) || null;
    }

    const durationSec = Math.round(parseFloat(String(file.length || '0')) || 0);
    const encodedPath = rawName
      .split('/')
      .map((seg) => encodeURIComponent(seg))
      .join('/');
    const mediaUrl = `https://archive.org/download/${ARCHIVE_ITEM_ID}/${encodedPath}`;

    if (!matchedScholar) {
      uncategorized.push({
        filename: rawName,
        media_url: mediaUrl,
        duration_sec: durationSec,
      });
      continue;
    }

    grouped[matchedScholar].push({
      filename: rawName,
      title: cleanDisplayTitle(rawName),
      media_url: mediaUrl,
      duration_sec: durationSec,
    });
  }

  // 4. Fetch & HTTP-200 verify portraits for all scholars
  let portraitsJson = { byId: {}, bySlug: {}, archiveRealAudioCovers: {} };
  if (fs.existsSync(PORTRAITS_PATH)) {
    portraitsJson = JSON.parse(fs.readFileSync(PORTRAITS_PATH, 'utf8'));
  }

  const scholarsOut = [];
  const allTracksOut = [];

  console.log('\n--- Scholar Portraits & Strict Categorization Counts ---');
  for (const scholarName of Object.keys(groundTruth)) {
    const profile = SCHOLAR_PROFILES[scholarName] || {
      id: deterministicUuid(`scholar:${scholarName}`),
      slug: slugify(scholarName),
      bio: `${scholarName} — Verified Ahl-us-Sunnah wal-Jama'ah Islamic scholar.`,
      wikiEn: [scholarName],
      wikiUr: [],
      commonsQuery: scholarName,
    };

    const filesForScholar = grouped[scholarName] || [];
    const portrait = await fetchScholarPortrait(scholarName, profile, portraitsJson);

    if (portrait.url) {
      portraitsJson.byId[profile.id] = portrait.url;
      portraitsJson.bySlug[profile.slug] = portrait.url;
      for (const alt of profile.altSlugs || []) {
        portraitsJson.bySlug[alt] = portrait.url;
      }
    }

    const scholarRecord = {
      id: profile.id,
      name: scholarName,
      slug: profile.slug,
      altSlugs: profile.altSlugs || [],
      bio: profile.bio,
      avatar_url: portrait.url || null,
      track_count: filesForScholar.length,
      monthly_listeners_display: `${filesForScholar.length} Bayans · Verified Ahl-us-Sunnah`,
    };
    scholarsOut.push(scholarRecord);

    const usedSlugs = new Set();
    for (const f of filesForScholar) {
      const baseSlug = `${slugify(f.title)}-${profile.slug}`;
      let finalSlug = baseSlug;
      let n = 2;
      while (usedSlugs.has(finalSlug)) finalSlug = `${baseSlug}-${n++}`;
      usedSlugs.add(finalSlug);

      allTracksOut.push({
        id: deterministicUuid(f.media_url),
        title: f.title,
        slug: finalSlug,
        scholar_id: profile.id,
        scholar_name: scholarName,
        scholar_slug: profile.slug,
        media_url: f.media_url,
        duration_sec: f.duration_sec,
        original_filename: f.filename,
      });
    }

    console.log(
      `  • ${scholarName}: ${filesForScholar.length} matched (of ${groundTruth[scholarName].length} in list) | Portrait: ${portrait.url ? `YES (${portrait.source})` : 'none'}`
    );
  }

  console.log(`\nTotal Matched: ${allTracksOut.length} | Uncategorized: ${uncategorized.length}`);
  if (uncategorized.length > 0) {
    console.log('Uncategorized files:');
    for (const u of uncategorized) {
      console.log(`  - ${u.filename}`);
    }
  }

  // 5. Write runtime JSON, updated portraits registry, and SQL migration
  fs.writeFileSync(
    RUNTIME_OUT_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        sourceItem: ARCHIVE_ITEM_ID,
        sourceUrl: `https://archive.org/details/${ARCHIVE_ITEM_ID}`,
        totalMatched: allTracksOut.length,
        uncategorizedCount: uncategorized.length,
        uncategorized,
        scholars: scholarsOut,
        tracks: allTracksOut.map(({ original_filename, ...rest }) => rest),
      },
      null,
      2
    ) + '\n'
  );

  portraitsJson.totalPortraitsFound = Object.keys(portraitsJson.byId || {}).length;
  fs.writeFileSync(PORTRAITS_PATH, JSON.stringify(portraitsJson, null, 2) + '\n');

  fs.writeFileSync(SQL_OUT_PATH, generateSql(scholarsOut, allTracksOut));

  // 6. Direct DB upsert if service role key is set
  await upsertToSupabase(scholarsOut, allTracksOut);

  console.log(`\nSaved runtime catalog: ${RUNTIME_OUT_PATH}`);
  console.log(`Saved Supabase SQL:    ${SQL_OUT_PATH}`);
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
