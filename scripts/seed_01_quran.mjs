#!/usr/bin/env node
/**
 * Lawaih — STEP 2 (Category 1: `quran`)
 * Verified 6,236-Ayah Kanz-ul-Iman & 114-Surah Reciter-Matched Quran Seeder
 *
 * NON-NEGOTIABLE RULES:
 *   1. ZERO AI FOR QURAN: All Uthmani Arabic (`quran-uthmani`), Urdu Kanz-ul-Iman
 *      (`ur.kanzuliman`), and English Kanz-ul-Iman (`en.ahmedraza`) come strictly
 *      from authentic static verified datasets (AlQuran.cloud).
 *   2. EXACT RECITER MATCH: Audio URL + timestamps + duration_sec come from the
 *      EXACT same Quran.com API v4 `reciter_id` (`chapter_recitations/{id}/{surah}?segments=true`).
 *   3. NEVER writes to `public.track_lyrics` for any Quran track.
 *   4. GATE 1 (Mandatory): Queries live Supabase using the PUBLIC `anon` key to
 *      confirm `quran_verses === 6236` and `public_verified_tracks` (`quran`) === 114
 *      ordered Surah 1 -> 114.
 *
 * Usage:
 *   Dry-run verification (no service key needed):
 *     node scripts/seed_01_quran.mjs --dry-run
 *
 *   Live Supabase seeding (default Qari #7: Sheikh Mishary Rashid Alafasy = 114 Surahs):
 *     SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed_01_quran.mjs
 *
 *   Optional: choose a different verified Sunni Qari (7=Alafasy, 2=Abdul Basit, 6=Al-Husary, 9=Al-Minshawi):
 *     SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed_01_quran.mjs --reciter=2
 */

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co';

const ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const VERIFIED_SUNNI_QARIS = {
  7: {
    name: 'Sheikh Mishary Rashid Alafasy',
    slug: 'mishary-rashid-alafasy',
    bio: 'Renowned Kuwaiti Qari reciting complete 114-Surah Hafs an Asim Murattal with exact ayah & word-level synchronization.',
    monthly_listeners_display: '114 Surahs · Verified Sunni Qari',
  },
  2: {
    name: 'Qari Abdul Basit Abdus Samad',
    slug: 'qari-abdul-basit-abdus-samad',
    bio: 'Legendary Egyptian Qari renowned across the Muslim world for classical Murattal and Tajweed mastery.',
    monthly_listeners_display: '114 Surahs · Verified Sunni Qari',
  },
  6: {
    name: 'Sheikh Mahmoud Khalil Al-Husary',
    slug: 'mahmoud-khalil-al-husary',
    bio: 'Master of Tajweed and former Shaykh al-Maqari of Egypt; gold standard for clear, measured Quran recitation.',
    monthly_listeners_display: '114 Surahs · Verified Sunni Qari',
  },
  9: {
    name: 'Sheikh Muhammad Siddiq Al-Minshawi',
    slug: 'muhammad-siddiq-al-minshawi',
    bio: 'Beloved classical Egyptian Qari celebrated for deeply moving, authentic Murattal recitation.',
    monthly_listeners_display: '114 Surahs · Verified Sunni Qari',
  },
};

const SURAH_ENGLISH_NAMES = [
  'Al-Fatihah', 'Al-Baqarah', 'Ali Imran', 'An-Nisa', 'Al-Maidah', 'Al-Anam', 'Al-Araf', 'Al-Anfal',
  'At-Tawbah', 'Yunus', 'Hud', 'Yusuf', 'Ar-Rad', 'Ibrahim', 'Al-Hijr', 'An-Nahl', 'Al-Isra', 'Al-Kahf',
  'Maryam', 'Ta-Ha', 'Al-Anbiya', 'Al-Hajj', 'Al-Muminun', 'An-Nur', 'Al-Furqan', 'Ash-Shuara', 'An-Naml',
  'Al-Qasas', 'Al-Ankabut', 'Ar-Rum', 'Luqman', 'As-Sajdah', 'Al-Ahzab', 'Saba', 'Fatir', 'Ya-Sin',
  'As-Saffat', 'Sad', 'Az-Zumar', 'Ghafir', 'Fussilat', 'Ash-Shura', 'Az-Zukhruf', 'Ad-Dukhan', 'Al-Jathiyah',
  'Al-Ahqaf', 'Muhammad', 'Al-Fath', 'Al-Hujurat', 'Qaf', 'Adh-Dhariyat', 'At-Tur', 'An-Najm', 'Al-Qamar',
  'Ar-Rahman', 'Al-Waqiah', 'Al-Hadid', 'Al-Mujadila', 'Al-Hashr', 'Al-Mumtahanah', 'As-Saff', 'Al-Jumuah',
  'Al-Munafiqun', 'At-Taghabun', 'At-Talaq', 'At-Tahrim', 'Al-Mulk', 'Al-Qalam', 'Al-Haqqah', 'Al-Maarij',
  'Nuh', 'Al-Jinn', 'Al-Muzzammil', 'Al-Muddaththir', 'Al-Qiyamah', 'Al-Insan', 'Al-Mursalat', 'An-Naba',
  'An-Naziat', 'Abasa', 'At-Takwir', 'Al-Infitar', 'Al-Mutaffifin', 'Al-Inshiqaq', 'Al-Buruj', 'At-Tariq',
  'Al-Ala', 'Al-Ghashiyah', 'Al-Fajr', 'Al-Balad', 'Ash-Shams', 'Al-Layl', 'Ad-Duha', 'Ash-Sharh',
  'At-Tin', 'Al-Alaq', 'Al-Qadr', 'Al-Bayyinah', 'Az-Zalzalah', 'Al-Adiyat', 'Al-Qariah', 'At-Takathur',
  'Al-Asr', 'Al-Humazah', 'Al-Fil', 'Quraysh', 'Al-Maun', 'Al-Kawthar', 'Al-Kafirun', 'An-Nasr',
  'Al-Masad', 'Al-Ikhlas', 'Al-Falaq', 'An-Nas',
];

function stripPrependedBismillah(text, surahNum, ayahNum) {
  if (ayahNum !== 1 || surahNum === 1 || surahNum === 9 || !text) return text;
  const cleaned = text
    .replace(/^\uFEFF?\s*بِسْمِ\s+ٱ?للَّهِ\s+ٱ?لرَّحْمَ[\u0670ٰ]?نِ\s+ٱ?لرَّحِيمِ\s*/u, '')
    .trim();
  return cleaned || text;
}

function cleanArabicSurahName(rawArabicName) {
  if (!rawArabicName) return '';
  // Remove leading "سُورَةُ " / "سورة " so title reads "Surah Al-Fatihah (ٱلْفَاتِحَةِ)" cleanly
  return String(rawArabicName)
    .replace(/^سُورَةُ\s+/u, '')
    .replace(/^سورة\s+/u, '')
    .trim();
}

async function fetchJson(url, retries = 4) {
  let lastErr;
  for (let i = 0; i < retries; i += 1) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 20000);
      const res = await fetch(url, {
        signal: controller.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'LawaihQuranSeeder/3.0' },
      });
      clearTimeout(timer);
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 700 * (i + 1)));
    }
  }
  throw lastErr;
}

async function verifyAudioRange(url) {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        Range: 'bytes=0-1023',
        'User-Agent': 'LawaihQuranSeeder/3.0',
      },
    });
    clearTimeout(timer);
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    const okStatus = res.status === 200 || res.status === 206;
    const okType = ct.includes('audio/') || ct.includes('application/octet-stream') || ct === '';
    return { ok: okStatus && okType, status: res.status, contentType: ct };
  } catch (err) {
    return { ok: false, status: 0, contentType: '', error: err.message };
  }
}

async function sbRest(key, method, pathAndQuery, body = null, extraHeaders = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: key,
      Authorization: `Bearer ${key}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...extraHeaders,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const countHeader = res.headers.get('content-range') || '';
  const total = countHeader.includes('/') ? Number(countHeader.split('/')[1]) : null;
  const txt = await res.text();
  if (!res.ok) {
    throw new Error(`Supabase ${method} ${pathAndQuery} failed (${res.status}): ${txt.slice(0, 320)}`);
  }
  return {
    data: txt ? JSON.parse(txt) : null,
    total,
    status: res.status,
  };
}

async function fetchAllVerifiedQuranVerses() {
  console.log('[Step 2 / Quran] Fetching 6,236 authentic ayahs (Uthmani + Urdu Kanz-ul-Iman + English Kanz-ul-Iman)...');
  const [arJson, urJson, enJson] = await Promise.all([
    fetchJson('https://api.alquran.cloud/v1/quran/quran-uthmani'),
    fetchJson('https://api.alquran.cloud/v1/quran/ur.kanzuliman'),
    fetchJson('https://api.alquran.cloud/v1/quran/en.ahmedraza'),
  ]);

  const arSurahs = arJson?.data?.surahs || [];
  const urSurahs = urJson?.data?.surahs || [];
  const enSurahs = enJson?.data?.surahs || [];

  if (arSurahs.length !== 114 || urSurahs.length !== 114 || enSurahs.length !== 114) {
    throw new Error(`Expected 114 Surahs across all 3 editions, got ar=${arSurahs.length}, ur=${urSurahs.length}, en=${enSurahs.length}`);
  }

  const rows = [];
  const arabicNamesBySurah = {};

  for (let sIdx = 0; sIdx < 114; sIdx += 1) {
    const surahNum = sIdx + 1;
    arabicNamesBySurah[surahNum] = cleanArabicSurahName(arSurahs[sIdx].name);

    const arAyahs = arSurahs[sIdx].ayahs || [];
    const urAyahs = urSurahs[sIdx].ayahs || [];
    const enAyahs = enSurahs[sIdx].ayahs || [];

    if (arAyahs.length !== urAyahs.length || arAyahs.length !== enAyahs.length) {
      throw new Error(`Ayah count mismatch in Surah ${surahNum}: ar=${arAyahs.length}, ur=${urAyahs.length}, en=${enAyahs.length}`);
    }

    for (let aIdx = 0; aIdx < arAyahs.length; aIdx += 1) {
      const ayahNum = Number(arAyahs[aIdx].numberInSurah) || aIdx + 1;
      rows.push({
        surah_number: surahNum,
        ayah_number: ayahNum,
        verse_key: `${surahNum}:${ayahNum}`,
        text_uthmani: stripPrependedBismillah(String(arAyahs[aIdx].text || '').trim(), surahNum, ayahNum),
        translation_ur_kanzuliman: String(urAyahs[aIdx].text || '').trim(),
        translation_en_kanzuliman: String(enAyahs[aIdx].text || '').trim(),
      });
    }
  }

  if (rows.length !== 6236) {
    throw new Error(`Expected exactly 6,236 Quran verses, got ${rows.length}`);
  }

  console.log(`[Step 2 / Quran] ✅ Verified ${rows.length} immutable Quran verses across 114 Surahs.`);
  return { rows, arabicNamesBySurah };
}

async function fetchQuranComSurahRecitation(reciterId, surahNum) {
  const url = `https://api.quran.com/api/v4/chapter_recitations/${reciterId}/${surahNum}?segments=true`;
  const data = await fetchJson(url);
  const af = data?.audio_file;
  if (!af || !af.audio_url || !String(af.audio_url).startsWith('http')) {
    throw new Error(`Missing audio_url from Quran.com v4 for reciter=${reciterId}, surah=${surahNum}`);
  }

  const timestamps = Array.isArray(af.timestamps) ? af.timestamps : [];
  let maxMs = 0;
  const compactTimestamps = timestamps.map((ts) => {
    const from = Math.max(0, Math.round(Number(ts.timestamp_from) || 0));
    const to = Math.max(from + 100, Math.round(Number(ts.timestamp_to) || from + 1000));
    if (to > maxMs) maxMs = to;
    return {
      verse_key: ts.verse_key,
      timestamp_from: from,
      timestamp_to: to,
      segments: Array.isArray(ts.segments) ? ts.segments : [],
    };
  });

  const rawDur = Number(af.duration) || 0;
  const durationSec = Math.max(
    1,
    Math.round(rawDur > 0 ? (rawDur > 25000 ? rawDur / 1000 : rawDur) : maxMs / 1000)
  );

  return {
    surah_number: surahNum,
    quran_com_reciter_id: reciterId,
    audio_url: String(af.audio_url),
    duration_sec: durationSec,
    ayah_timestamps: compactTimestamps,
  };
}

async function runGate1WithAnonKey(expectedReciterId) {
  console.log('\n=== GATE 1 VERIFICATION (PUBLIC ANON KEY) ===');

  // 1. Verify quran_verses = 6236 using anon key
  const qv = await sbRest(ANON_KEY, 'GET', 'quran_verses?select=verse_key&limit=1', null, {
    Prefer: 'count=exact',
  });
  if (qv.total !== 6236) {
    throw new Error(`GATE 1 FAILED: anon query on public.quran_verses returned ${qv.total} (expected 6236). Did you run supabase/p11_verify_public_read_rls.sql?`);
  }
  console.log(`[GATE 1 PASS] public.quran_verses (anon) = ${qv.total} ayahs`);

  // 2. Verify public_verified_tracks where category_slug = 'quran' returns exactly 114 Surahs ordered 1 -> 114
  const qTracks = await sbRest(
    ANON_KEY,
    'GET',
    'public_verified_tracks?category_slug=eq.quran&order=surah_number.asc&select=id,title,surah_number,quran_com_reciter_id,audio_320k_url,duration_sec,reciter_name&limit=200',
    null,
    { Prefer: 'count=exact' }
  );

  const rows = Array.isArray(qTracks.data) ? qTracks.data : [];
  if (rows.length !== 114) {
    throw new Error(`GATE 1 FAILED: public_verified_tracks (category_slug='quran', anon) returned ${rows.length} rows (expected exactly 114).`);
  }

  for (let i = 0; i < 114; i += 1) {
    const row = rows[i];
    const expectedSurah = i + 1;
    if (row.surah_number !== expectedSurah) {
      throw new Error(`GATE 1 FAILED: Expected Surah ${expectedSurah} at index ${i}, got ${row.surah_number}`);
    }
    if (row.quran_com_reciter_id !== expectedReciterId) {
      throw new Error(`GATE 1 FAILED: Surah ${expectedSurah} has quran_com_reciter_id=${row.quran_com_reciter_id} (expected ${expectedReciterId})`);
    }
    if (!row.audio_320k_url || !row.audio_320k_url.startsWith('http')) {
      throw new Error(`GATE 1 FAILED: Surah ${expectedSurah} missing valid audio_320k_url`);
    }
    if (!(Number(row.duration_sec) > 0)) {
      throw new Error(`GATE 1 FAILED: Surah ${expectedSurah} has invalid duration_sec=${row.duration_sec}`);
    }
  }

  console.log(`[GATE 1 PASS] public_verified_tracks (category_slug='quran', anon) = 114/114 Surahs ordered 1 -> 114`);
  console.log(`  First: ${rows[0].title} (${rows[0].duration_sec}s)`);
  console.log(`  Last : ${rows[113].title} (${rows[113].duration_sec}s)`);
  console.log(`  Qari : ${rows[0].reciter_name} (quran_com_reciter_id=${rows[0].quran_com_reciter_id})`);
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run') || !SERVICE_KEY;
  const reciterArg = args.find((a) => a.startsWith('--reciter='));
  const reciterId = reciterArg ? parseInt(reciterArg.split('=')[1], 10) : 7;

  const qari = VERIFIED_SUNNI_QARIS[reciterId];
  if (!qari) {
    console.error(`Invalid --reciter=${reciterId}. Allowed verified Sunni Qari IDs: ${Object.keys(VERIFIED_SUNNI_QARIS).join(', ')}`);
    process.exit(1);
  }

  if (!SERVICE_KEY && !args.includes('--dry-run')) {
    console.warn('[Step 2 / Quran] SUPABASE_SERVICE_ROLE_KEY not set — running in --dry-run verification mode.');
  }

  // 1. Fetch & verify all 6,236 ayahs (Zero AI)
  const { rows: allVerses, arabicNamesBySurah } = await fetchAllVerifiedQuranVerses();

  if (!isDryRun) {
    console.log('[Step 2 / Quran] Upserting 6,236 verified ayahs into public.quran_verses...');
    const CHUNK = 500;
    for (let i = 0; i < allVerses.length; i += CHUNK) {
      await sbRest(
        SERVICE_KEY,
        'POST',
        'quran_verses?on_conflict=surah_number,ayah_number',
        allVerses.slice(i, i + CHUNK),
        { Prefer: 'resolution=merge-duplicates,return=minimal' }
      );
    }
    const checkQv = await sbRest(SERVICE_KEY, 'GET', 'quran_verses?select=verse_key&limit=1', null, {
      Prefer: 'count=exact',
    });
    if (checkQv.total !== 6236) {
      throw new Error(`Expected COUNT(*) = 6236 in public.quran_verses after upsert, got ${checkQv.total}`);
    }
    console.log('[Step 2 / Quran] ✅ Asserted public.quran_verses COUNT(*) = 6,236.');
  }

  // 2. Lookup `quran` category + upsert verified Sunni Qari in public.reciters
  let quranCategoryId = null;
  let dbReciterId = null;

  if (!isDryRun) {
    const cats = await sbRest(SERVICE_KEY, 'GET', 'categories?slug=eq.quran&select=id,slug');
    if (!cats.data?.[0]?.id) {
      throw new Error('Category "quran" not found. Run supabase/p10_clean_slate_audio_rebuild.sql first.');
    }
    quranCategoryId = cats.data[0].id;

    const existingRec = await sbRest(
      SERVICE_KEY,
      'GET',
      `reciters?slug=eq.${encodeURIComponent(qari.slug)}&select=id,slug`
    );
    if (existingRec.data?.[0]?.id) {
      dbReciterId = existingRec.data[0].id;
      await sbRest(SERVICE_KEY, 'PATCH', `reciters?id=eq.${dbReciterId}`, {
        name: qari.name,
        bio: qari.bio,
        verified_badge: true,
        is_verified_sunni: true,
        monthly_listeners_display: qari.monthly_listeners_display,
      });
    } else {
      const created = await sbRest(SERVICE_KEY, 'POST', 'reciters', {
        name: qari.name,
        slug: qari.slug,
        bio: qari.bio,
        verified_badge: true,
        is_verified_sunni: true,
        monthly_listeners_display: qari.monthly_listeners_display,
      });
      dbReciterId = created.data[0].id;
    }

    // Remove any previous `quran` rows before clean 1..114 insert so Gate 1 guarantees exactly 114 Surahs
    await sbRest(SERVICE_KEY, 'DELETE', 'tracks?category_slug=eq.quran', null, {
      Prefer: 'return=minimal',
    });
  }

  // 3. Seed all 114 Surahs from Quran.com API v4 for the exact same reciter_id
  console.log(`\n[Step 2 / Quran] Seeding 114 Surahs for Qari #${reciterId}: ${qari.name}`);
  const surahsToProcess = isDryRun ? [1, 2, 36, 55, 67, 114] : Array.from({ length: 114 }, (_, i) => i + 1);
  const trackRows = [];

  for (const surahNum of surahsToProcess) {
    const rec = await fetchQuranComSurahRecitation(reciterId, surahNum);
    const probe = await verifyAudioRange(rec.audio_url);
    if (!probe.ok) {
      throw new Error(`Audio health check failed (HTTP ${probe.status}, ${probe.contentType}) for Surah ${surahNum}: ${rec.audio_url}`);
    }

    const padded = String(surahNum).padStart(3, '0');
    const enName = SURAH_ENGLISH_NAMES[surahNum - 1];
    const arName = arabicNamesBySurah[surahNum] || '';
    const title = arName ? `Surah ${enName} (${arName})` : `Surah ${enName}`;

    trackRows.push({
      external_id: `quran-com-r${reciterId}-s${padded}`,
      title,
      reciter_id: dbReciterId,
      category_id: quranCategoryId,
      category_slug: 'quran',
      surah_number: surahNum,
      quran_com_reciter_id: reciterId,
      ayah_timestamps: rec.ayah_timestamps,
      album_or_collection: `The Holy Quran — ${qari.name}`,
      audio_320k_url: rec.audio_url,
      audio_64k_url: rec.audio_url,
      duration_sec: rec.duration_sec,
      is_live_stream: false,
      genre_tags: ['Quran', 'Tilawat', 'Kanz-ul-Iman'],
      status: 'live',
      is_verified_sunni: true,
      is_quarantined: false,
      is_featured: [1, 18, 36, 55, 56, 67, 112].includes(surahNum),
    });

    if (surahNum % 19 === 0 || isDryRun) {
      const segs = rec.ayah_timestamps.reduce((a, t) => a + (t.segments?.length || 0), 0);
      console.log(
        `  [${isDryRun ? 'DRY-RUN' : 'VERIFIED'}] #${padded} ${title} · HTTP ${probe.status} (${probe.contentType || 'audio'}) · ${rec.duration_sec}s · ${rec.ayah_timestamps.length} ayahs · ${segs} segments`
      );
    }
  }

  if (!isDryRun) {
    const CHUNK = 20;
    for (let i = 0; i < trackRows.length; i += CHUNK) {
      await sbRest(
        SERVICE_KEY,
        'POST',
        'tracks?on_conflict=external_id',
        trackRows.slice(i, i + CHUNK),
        { Prefer: 'resolution=merge-duplicates,return=minimal' }
      );
    }
    console.log(`[Step 2 / Quran] ✅ Upserted ${trackRows.length} Quran Surahs into public.tracks (0 rows written to track_lyrics).`);

    // 4. Mandatory Gate 1 verification using PUBLIC anon key
    await runGate1WithAnonKey(reciterId);
  } else {
    console.log(`\n[Step 2 / Quran] ✅ DRY-RUN PASSED (${trackRows.length} sampled Surahs + 6,236 Kanz-ul-Iman ayahs verified).`);
  }
}

main().catch((err) => {
  console.error('\n[Step 2 / Quran] ❌ FAILED:', err.message || err);
  process.exit(1);
});
