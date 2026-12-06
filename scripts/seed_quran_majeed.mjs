#!/usr/bin/env node
/**
 * Lawaih — Step 2 (Category 1 — Quran): Verified 6,236-Ayah & 114-Surah Seeder
 *
 * NON-NEGOTIABLE RULE #4 (ZERO AI FOR QURAN):
 *   - All Quranic Arabic (Uthmani) and Kanz-ul-Iman (Urdu + English) come STRICTLY
 *     from authentic, static, read-only verified datasets (AlQuran.cloud).
 *   - All audio URLs & exact word/ayah timestamps come STRICTLY from Quran.com API v4
 *     (`chapter_recitations/{reciter_id}/{surah}?segments=true`), guaranteeing Reciter A's
 *     timestamps are ALWAYS locked to Reciter A's exact audio_url.
 *
 * Usage:
 *   Dry-run verification (no DB key needed):
 *     node scripts/seed_quran_majeed.mjs --dry-run
 *
 *   Live Supabase seeding (requires SUPABASE_SERVICE_ROLE_KEY):
 *     SUPABASE_SERVICE_ROLE_KEY=... node scripts/seed_quran_majeed.mjs --reciters=7,2,6,9
 */

const SUPABASE_URL =
  process.env.SUPABASE_URL ||
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co';

const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';

const VERIFIED_SUNNI_QARIS = {
  7: {
    name: 'Sheikh Mishary Rashid Alafasy',
    slug: 'mishary-rashid-alafasy',
    bio: 'Renowned Kuwaiti Qari reciting Hafs an Asim Murattal with exact verse and word-level timing synchronization.',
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

const SURAH_TITLES = [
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

async function fetchJson(url, retries = 3) {
  let lastErr;
  for (let i = 0; i < retries; i += 1) {
    try {
      const res = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': 'LawaihQuranSeeder/2.0' },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
      return await res.json();
    } catch (err) {
      lastErr = err;
      await new Promise((r) => setTimeout(r, 600 * (i + 1)));
    }
  }
  throw lastErr;
}

async function verifyAudioUrl(url) {
  try {
    const res = await fetch(url, {
      method: 'HEAD',
      redirect: 'follow',
      headers: { 'User-Agent': 'LawaihQuranSeeder/2.0' },
    });
    if (res.status === 200 || res.status === 206) return { ok: true, status: res.status };
    // Fallback to Range GET 0-1 if HEAD is disallowed
    const rangeRes = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: { Range: 'bytes=0-1', 'User-Agent': 'LawaihQuranSeeder/2.0' },
    });
    return { ok: rangeRes.status === 200 || rangeRes.status === 206, status: rangeRes.status };
  } catch (err) {
    return { ok: false, status: 0, error: err.message };
  }
}

async function supabaseRest(method, pathAndQuery, body = null, extraHeaders = {}) {
  if (!SERVICE_KEY) {
    throw new Error('SUPABASE_SERVICE_ROLE_KEY is required for live database writes.');
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${pathAndQuery}`, {
    method,
    headers: {
      apikey: SERVICE_KEY,
      Authorization: `Bearer ${SERVICE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      ...extraHeaders,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Supabase ${method} ${pathAndQuery} failed (${res.status}): ${errText.slice(0, 300)}`);
  }
  const txt = await res.text();
  return txt ? JSON.parse(txt) : null;
}

async function fetchAllVerifiedQuranVerses() {
  console.log('[Quran Seeder] Fetching immutable 6,236 ayahs (Uthmani + Kanz-ul-Iman Urdu + English)...');
  const [arJson, urJson, enJson] = await Promise.all([
    fetchJson('https://api.alquran.cloud/v1/quran/quran-uthmani'),
    fetchJson('https://api.alquran.cloud/v1/quran/ur.kanzuliman'),
    fetchJson('https://api.alquran.cloud/v1/quran/en.ahmedraza'),
  ]);

  const arSurahs = arJson?.data?.surahs || [];
  const urSurahs = urJson?.data?.surahs || [];
  const enSurahs = enJson?.data?.surahs || [];

  if (arSurahs.length !== 114 || urSurahs.length !== 114 || enSurahs.length !== 114) {
    throw new Error(`Expected 114 Surahs in all 3 editions, got ar=${arSurahs.length}, ur=${urSurahs.length}, en=${enSurahs.length}`);
  }

  const rows = [];
  for (let sIdx = 0; sIdx < 114; sIdx += 1) {
    const surahNum = sIdx + 1;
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

  console.log(`[Quran Seeder] ✅ Verified ${rows.length} immutable Quran verses across 114 Surahs.`);
  return rows;
}

async function fetchQuranComSurahRecitation(reciterId, surahNum) {
  const url = `https://api.quran.com/api/v4/chapter_recitations/${reciterId}/${surahNum}?segments=true`;
  const data = await fetchJson(url);
  const af = data?.audio_file;
  if (!af || !af.audio_url || !String(af.audio_url).startsWith('http')) {
    throw new Error(`Missing audio_url for reciter=${reciterId}, surah=${surahNum}`);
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

  const durationSec = Math.max(
    1,
    Math.round(
      Number(af.duration) > 0
        ? Number(af.duration) / (Number(af.duration) > 25000 ? 1000 : 1)
        : maxMs / 1000
    )
  );

  return {
    surah_number: surahNum,
    quran_com_reciter_id: reciterId,
    audio_url: String(af.audio_url),
    duration_sec: durationSec,
    ayah_timestamps: compactTimestamps,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const isDryRun = args.includes('--dry-run') || !SERVICE_KEY;
  const reciterArg = args.find((a) => a.startsWith('--reciters='));
  const reciterIds = reciterArg
    ? reciterArg
        .split('=')[1]
        .split(',')
        .map((n) => parseInt(n.trim(), 10))
        .filter((n) => Boolean(VERIFIED_SUNNI_QARIS[n]))
    : [7]; // Default: Mishary Rashid Alafasy (complete 114 Surahs)

  if (!SERVICE_KEY && !args.includes('--dry-run')) {
    console.warn('[Quran Seeder] SUPABASE_SERVICE_ROLE_KEY not set — running in --dry-run verification mode.');
  }

  // PART A: Verify all 6,236 ayahs
  const allVerses = await fetchAllVerifiedQuranVerses();

  if (!isDryRun) {
    console.log('[Quran Seeder] Upserting 6,236 verses into public.quran_verses...');
    const CHUNK = 500;
    for (let i = 0; i < allVerses.length; i += CHUNK) {
      await supabaseRest(
        'POST',
        'quran_verses?on_conflict=surah_number,ayah_number',
        allVerses.slice(i, i + CHUNK),
        { Prefer: 'resolution=merge-duplicates,return=minimal' }
      );
    }
    console.log('[Quran Seeder] ✅ Seeded 6,236 rows into public.quran_verses.');
  }

  // PART B: Fetch & verify 114 Surahs from Quran.com API v4
  let quranCategoryId = null;
  if (!isDryRun) {
    const cats = await supabaseRest('GET', 'categories?slug=eq.quran&select=id,slug');
    if (!cats || !cats[0]?.id) {
      throw new Error('Category slug "quran" not found in Supabase. Run supabase/p10_clean_slate_audio_rebuild.sql first.');
    }
    quranCategoryId = cats[0].id;
  }

  for (const reciterId of reciterIds) {
    const qari = VERIFIED_SUNNI_QARIS[reciterId];
    console.log(`\n[Quran Seeder] Processing Qari #${reciterId}: ${qari.name}`);

    let dbReciterId = null;
    if (!isDryRun) {
      const existingRec = await supabaseRest(
        'GET',
        `reciters?slug=eq.${encodeURIComponent(qari.slug)}&select=id,slug`
      );
      if (existingRec && existingRec[0]?.id) {
        dbReciterId = existingRec[0].id;
      } else {
        const created = await supabaseRest('POST', 'reciters', {
          name: qari.name,
          slug: qari.slug,
          bio: qari.bio,
          verified_badge: true,
          is_verified_sunni: true,
          monthly_listeners_display: qari.monthly_listeners_display,
        });
        dbReciterId = created[0].id;
      }
    }

    const surahsToTest = isDryRun ? [1, 36, 55, 67, 112, 114] : Array.from({ length: 114 }, (_, i) => i + 1);
    let verifiedCount = 0;
    let totalSegments = 0;

    for (const surahNum of surahsToTest) {
      const rec = await fetchQuranComSurahRecitation(reciterId, surahNum);
      const head = await verifyAudioUrl(rec.audio_url);
      if (!head.ok) {
        throw new Error(`Audio verification failed (HTTP ${head.status}) for ${rec.audio_url}`);
      }
      verifiedCount += 1;
      const segs = rec.ayah_timestamps.reduce((acc, ts) => acc + (ts.segments?.length || 0), 0);
      totalSegments += segs;

      if (!isDryRun) {
        const padded = String(surahNum).padStart(3, '0');
        const trackTitle = `Surah ${padded} — ${SURAH_TITLES[surahNum - 1]}`;
        await supabaseRest('POST', 'tracks', {
          title: trackTitle,
          reciter_id: dbReciterId,
          category_id: quranCategoryId,
          category_slug: 'quran',
          surah_number: surahNum,
          quran_com_reciter_id: reciterId,
          ayah_timestamps: rec.ayah_timestamps,
          album_or_collection: `Complete Quran Tilawat — ${qari.name}`,
          audio_320k_url: rec.audio_url,
          audio_64k_url: rec.audio_url,
          duration_sec: rec.duration_sec,
          is_live_stream: false,
          genre_tags: ['Quran', 'Tilawat', 'Arabic', 'Kanz-ul-Iman'],
          status: 'live',
          is_verified_sunni: true,
          is_featured: [1, 18, 36, 55, 56, 67, 112].includes(surahNum),
        });
      }

      if (surahNum % 20 === 0 || isDryRun) {
        console.log(
          `  [${isDryRun ? 'DRY-RUN' : 'UPSERTED'}] Surah ${String(surahNum).padStart(3, '0')} (${SURAH_TITLES[surahNum - 1]}) · HTTP ${head.status} · ${rec.duration_sec}s · ${rec.ayah_timestamps.length} ayahs · ${segs} word segments`
        );
      }
    }

    console.log(
      `[Quran Seeder] ✅ Qari #${reciterId} complete: ${verifiedCount}/${surahsToTest.length} Surahs verified (${totalSegments} exact word segments).`
    );
  }
}

main().catch((err) => {
  console.error('[Quran Seeder] ❌ FAILED:', err);
  process.exit(1);
});
