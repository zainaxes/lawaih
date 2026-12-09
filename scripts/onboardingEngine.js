/**
 * Lawaih Onboarding & Personalized Feed Engine (Node/Metro Dev Server)
 *
 * Powers:
 *  - GET /api/onboarding/scholars?q=<query>&limit=40
 *  - GET /api/onboarding/languages
 *  - GET /api/feed/personalized?scholarIds=...&languages=...
 *
 * Uses live Supabase tables (`reciters`, `tracks`, `books`, `public_verified_tracks`,
 * `public_verified_books`) merged with verified local scholar bundles, portrait registry,
 * and deduplication rules.
 */

const fs = require('fs');
const path = require('path');

const SUPABASE_URL = (
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co'
).replace(/\/+$/, '');

const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const ROOT_DIR = path.resolve(__dirname, '..');

function safeReadJson(relPath, fallback) {
  try {
    return JSON.parse(fs.readFileSync(path.join(ROOT_DIR, relPath), 'utf8'));
  } catch {
    return fallback;
  }
}

const PORTRAITS = safeReadJson('src/data/scholarPortraits.json', { byId: {}, bySlug: {} });
const DEDUP = safeReadJson('src/data/dedupRules.json', {
  dropReciterIds: [],
  reciterIdRedirect: {},
  duplicateCoverUrls: [],
});
const ZAINAXES = safeReadJson('src/data/zainaxesArchiveBayans.json', { scholars: [], tracks: [] });
const KHR = safeReadJson('src/data/khadimRizviCatalog.json', { scholar: null, tracks: [] });

const DROP_RECITER_IDS = new Set(DEDUP.dropReciterIds || []);
const DUPLICATE_COVER_SET = new Set(
  (DEDUP.duplicateCoverUrls || []).map((u) =>
    String(u).trim().replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase()
  )
);

const BANNED_THUMB_RE =
  /(\/api\/art\/|archive\.org\/services\/img\/|spectrogram|waveform|__ia_thumb|default[-_]?cover|placeholder|no[-_]?image|favicon|logo\.(png|jpg|webp|svg))/i;
const GARBAGE_NAME_RE =
  /^(?:greentech|test|unknown|admin|demo|sample|n\d+|track\s*\d+)$/i;

const LANGUAGE_META = {
  urdu: { code: 'Urdu', name: 'Urdu', nativeLabel: 'اردو', display: 'Urdu / اردو', color: '#14452F', order: 1 },
  arabic: { code: 'Arabic', name: 'Arabic', nativeLabel: 'العربية', display: 'Arabic / العربية', color: '#1A2B4C', order: 2 },
  english: { code: 'English', name: 'English', nativeLabel: 'English', display: 'English', color: '#222222', order: 3 },
  punjabi: { code: 'Punjabi', name: 'Punjabi', nativeLabel: 'پنجابی', display: 'Punjabi / پنجابی', color: '#4A1C24', order: 4 },
  persian: { code: 'Persian', name: 'Farsi', nativeLabel: 'فارسی', display: 'Farsi / فارسی', color: '#113B42', order: 5 },
  farsi: { code: 'Persian', name: 'Farsi', nativeLabel: 'فارسی', display: 'Farsi / فارسی', color: '#113B42', order: 5 },
  hindi: { code: 'Hindi', name: 'Hindi', nativeLabel: 'हिन्दी', display: 'Hindi / हिन्दी', color: '#252830', order: 6 },
  bengali: { code: 'Bengali', name: 'Bengali', nativeLabel: 'বাংলা', display: 'Bengali / বাংলা', color: '#1C3B2D', order: 7 },
  turkish: { code: 'Turkish', name: 'Turkish', nativeLabel: 'Türkçe', display: 'Turkish / Türkçe', color: '#3B2332', order: 8 },
  sindhi: { code: 'Sindhi', name: 'Sindhi', nativeLabel: 'سنڌي', display: 'Sindhi / سنڌي', color: '#2A3342', order: 9 },
  pashto: { code: 'Pashto', name: 'Pashto', nativeLabel: 'پښتو', display: 'Pashto / پښتو', color: '#362B1E', order: 10 },
};

const CACHE_TTL_MS = 5 * 60 * 1000;
let scholarsCache = { at: 0, items: null };
let languagesCache = { at: 0, items: null };

function sendJson(res, status, payload, cacheSec = 300) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': cacheSec > 0 ? `public, max-age=${cacheSec}` : 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify(payload));
}

async function supabaseGet(endpoint) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${endpoint}`, {
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      Accept: 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`Supabase REST ${res.status}`);
  }
  return res.json();
}

function resolveScholarAvatar(rec) {
  const raw = rec.avatar_url && !BANNED_THUMB_RE.test(rec.avatar_url) ? rec.avatar_url.trim() : null;
  if (raw) return raw;
  if (rec.id && PORTRAITS.byId && PORTRAITS.byId[rec.id]) return PORTRAITS.byId[rec.id];
  const slug = String(rec.slug || '').trim().toLowerCase();
  if (slug && PORTRAITS.bySlug && PORTRAITS.bySlug[slug]) return PORTRAITS.bySlug[slug];
  return null;
}

function parseListenersEstimate(str) {
  const m = String(str || '').match(/(\d+(?:\.\d+)?)\s*(k|m|bayans|tracks|surahs)?/i);
  if (!m) return 0;
  const num = parseFloat(m[1]);
  const unit = (m[2] || '').toLowerCase();
  if (unit === 'm') return Math.round(num * 10000);
  if (unit === 'k') return Math.round(num * 10);
  return Math.round(num);
}

async function loadAllOnboardingScholars() {
  if (scholarsCache.items && Date.now() - scholarsCache.at < CACHE_TTL_MS) {
    return scholarsCache.items;
  }

  const [reciters, sampleTracks] = await Promise.all([
    supabaseGet(
      'public_verified_reciters?select=id,name,slug,bio,avatar_url,verified_badge,monthly_listeners_display&limit=400'
    ).catch(() => []),
    supabaseGet(
      'tracks?select=reciter_id&is_quarantined=eq.false&limit=5000'
    ).catch(() => []),
  ]);

  const countByReciterId = new Map();
  for (const row of Array.isArray(sampleTracks) ? sampleTracks : []) {
    if (!row.reciter_id) continue;
    const canonId = (DEDUP.reciterIdRedirect && DEDUP.reciterIdRedirect[row.reciter_id]) || row.reciter_id;
    countByReciterId.set(canonId, (countByReciterId.get(canonId) || 0) + 1);
  }

  const bySlug = new Map();
  const addScholar = (raw, extraTrackCount = 0) => {
    if (!raw || !raw.id || !raw.name) return;
    if (DROP_RECITER_IDS.has(raw.id)) return;
    const name = String(raw.name).trim();
    if (name.length <= 3 || GARBAGE_NAME_RE.test(name)) return;
    const slug = String(raw.slug || name.toLowerCase().replace(/[^a-z0-9]+/g, '-')).toLowerCase();
    const avatar_url = resolveScholarAvatar(raw);
    const dbCount = countByReciterId.get(raw.id) || 0;
    const estCount = Math.max(dbCount, extraTrackCount, parseListenersEstimate(raw.monthly_listeners_display));

    const existing = bySlug.get(slug);
    if (existing) {
      existing.track_count = Math.max(existing.track_count, estCount + extraTrackCount);
      if (!existing.avatar_url && avatar_url) existing.avatar_url = avatar_url;
      return;
    }

    bySlug.set(slug, {
      id: raw.id,
      name,
      slug,
      avatar_url,
      verified_badge: Boolean(raw.verified_badge ?? true),
      track_count: estCount,
      monthly_listeners_display: raw.monthly_listeners_display || null,
    });
  };

  if (KHR && KHR.scholar) {
    addScholar(KHR.scholar, (KHR.tracks || []).length);
  }
  for (const s of ZAINAXES.scholars || []) {
    addScholar(s, s.track_count || 0);
  }
  for (const r of Array.isArray(reciters) ? reciters : []) {
    addScholar(r, 0);
  }

  // Sort by verified portrait first, then track_count DESC, then name ASC
  const list = Array.from(bySlug.values()).sort((a, b) => {
    const photoDiff = Number(Boolean(b.avatar_url)) - Number(Boolean(a.avatar_url));
    if (photoDiff !== 0) return photoDiff;
    if (b.track_count !== a.track_count) return b.track_count - a.track_count;
    return a.name.localeCompare(b.name);
  });

  scholarsCache = { at: Date.now(), items: list };
  return list;
}

async function handleDevOnboardingScholars(req, res) {
  try {
    const reqUrl = new URL(req.url, 'http://localhost:3000');
    const q = (reqUrl.searchParams.get('q') || '').trim().toLowerCase();
    const rawLimit = parseInt(reqUrl.searchParams.get('limit') || '40', 10);
    const limit = Math.max(1, Math.min(Number.isFinite(rawLimit) ? rawLimit : 40, 100));

    const all = await loadAllOnboardingScholars();
    const filtered = q
      ? all.filter(
          (s) =>
            s.name.toLowerCase().includes(q) ||
            s.slug.toLowerCase().includes(q)
        )
      : all;

    sendJson(res, 200, {
      scholars: filtered.slice(0, limit),
      total: filtered.length,
    });
  } catch {
    sendJson(res, 500, { error: 'Failed to load scholars', scholars: [] }, 0);
  }
}

async function handleDevOnboardingLanguages(req, res) {
  try {
    if (languagesCache.items && Date.now() - languagesCache.at < CACHE_TTL_MS) {
      return sendJson(res, 200, { languages: languagesCache.items });
    }

    const [bookRows, trackRows] = await Promise.all([
      supabaseGet('books?select=language&is_quarantined=eq.false&limit=5000').catch(() => []),
      supabaseGet('tracks?select=genre_tags&is_quarantined=eq.false&limit=2000').catch(() => []),
    ]);

    const counts = new Map();
    const bump = (rawLang, n = 1) => {
      const clean = String(rawLang || '').trim().toLowerCase();
      if (!clean) return;
      const meta = LANGUAGE_META[clean];
      if (!meta) return;
      counts.set(meta.code, (counts.get(meta.code) || 0) + n);
    };

    for (const b of Array.isArray(bookRows) ? bookRows : []) {
      bump(b.language, 1);
    }
    for (const t of Array.isArray(trackRows) ? trackRows : []) {
      if (Array.isArray(t.genre_tags)) {
        for (const tag of t.genre_tags) bump(tag, 1);
      }
    }
    // Count verified local Urdu bayan bundles
    bump('urdu', (ZAINAXES.tracks || []).length + (KHR.tracks || []).length);
    // Quran tilawat guarantees Arabic is strongly represented
    bump('arabic', 114);

    // Ensure at least core DB languages appear in refined order
    const items = [];
    const seenCodes = new Set();
    for (const meta of Object.values(LANGUAGE_META)) {
      if (seenCodes.has(meta.code)) continue;
      seenCodes.add(meta.code);
      const count = counts.get(meta.code) || 0;
      if (count > 0) {
        items.push({
          code: meta.code,
          name: meta.name,
          nativeLabel: meta.nativeLabel,
          display: meta.display,
          color: meta.color,
          count,
          order: meta.order,
        });
      }
    }

    items.sort((a, b) => a.order - b.order || b.count - a.count);
    languagesCache = { at: Date.now(), items };
    sendJson(res, 200, { languages: items });
  } catch {
    sendJson(res, 500, { error: 'Failed to load languages', languages: [] }, 0);
  }
}

function isUuid(v) {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(String(v || ''));
}

function cleanBookCover(url) {
  if (!url) return null;
  const trimmed = String(url).trim();
  const norm = trimmed.replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase();
  if (DUPLICATE_COVER_SET.has(norm) || /\/api\/art\//i.test(trimmed)) return null;
  return trimmed;
}

async function handleDevPersonalizedFeed(req, res) {
  try {
    const reqUrl = new URL(req.url, 'http://localhost:3000');
    const rawScholarIds = (reqUrl.searchParams.get('scholarIds') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 30);
    const rawLanguages = (reqUrl.searchParams.get('languages') || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 12);
    const excludeSet = new Set(
      (reqUrl.searchParams.get('exclude') || '')
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 60)
    );
    const seed =
      (reqUrl.searchParams.get('seed') || '').trim() ||
      `${Date.now()}-${Math.floor(Math.random() * 100000)}`;
    const seededHash = (id) => {
      const str = `${seed}:${id}`;
      let h = 2166136261;
      for (let i = 0; i < str.length; i += 1) {
        h ^= str.charCodeAt(i);
        h = Math.imul(h, 16777619);
      }
      return (h >>> 0) / 4294967295;
    };

    const uuidScholars = rawScholarIds.filter(isUuid);
    const localScholarSet = new Set(rawScholarIds);
    const langSetLower = new Set(rawLanguages.map((l) => l.toLowerCase()));

    const allScholars = await loadAllOnboardingScholars();
    const scholarById = new Map(allScholars.map((s) => [s.id, s]));

    // 1. Fetch tracks for selected scholars from Supabase
    const trackQueries = [];
    if (uuidScholars.length > 0) {
      const inList = uuidScholars.join(',');
      trackQueries.push(
        supabaseGet(
          `public_verified_tracks?select=*&reciter_id=in.(${encodeURIComponent(inList)})&order=is_featured.desc,created_at.desc&limit=60`
        ).catch(() => [])
      );
    } else {
      trackQueries.push(
        supabaseGet(
          'public_verified_tracks?select=*&order=is_featured.desc,created_at.desc&limit=40'
        ).catch(() => [])
      );
    }

    // 2. Fetch books filtered by chosen languages
    let bookEndpoint = 'public_verified_books?select=*&order=is_featured.desc,created_at.desc&limit=36';
    if (rawLanguages.length > 0) {
      const safeLangs = rawLanguages
        .map((l) => l.replace(/[^a-zA-Z]/g, ''))
        .filter(Boolean);
      if (safeLangs.length > 0) {
        bookEndpoint = `public_verified_books?select=*&language=in.(${safeLangs.join(',')})&order=is_featured.desc,created_at.desc&limit=36`;
      }
    }

    const [remoteTracksNested, remoteBooks] = await Promise.all([
      Promise.all(trackQueries),
      supabaseGet(bookEndpoint).catch(() => []),
    ]);

    const combinedTracks = [];
    const seenTrackKey = new Set();

    const pushTrack = (t) => {
      if (!t || !t.id || !t.title || String(t.title).trim().length <= 3) return;
      const urlKey = String(t.audio_320k_url || t.audio_64k_url || t.id).toLowerCase();
      if (seenTrackKey.has(urlKey)) return;
      seenTrackKey.add(urlKey);
      const rec = scholarById.get(t.reciter_id) || null;
      combinedTracks.push({
        id: t.id,
        title: t.title,
        reciter_id: t.reciter_id,
        category_id: t.category_id || 'bayan-category-local',
        genre_tags: Array.isArray(t.genre_tags) ? t.genre_tags : [],
        album_or_collection: t.album_or_collection || (rec ? `${rec.name} Collection` : 'Lawaih Selection'),
        cover_url: null,
        audio_64k_url: t.audio_64k_url || t.audio_320k_url || null,
        audio_320k_url: t.audio_320k_url || t.audio_64k_url || null,
        video_480p_url: t.video_480p_url || null,
        video_720p_url: t.video_720p_url || null,
        duration_sec: Number(t.duration_sec) || 0,
        is_featured: Boolean(t.is_featured),
        is_verified_sunni: true,
        reciter: rec || (t.reciter_name ? {
          id: t.reciter_id,
          name: t.reciter_name,
          slug: t.reciter_slug || '',
          avatar_url: resolveScholarAvatar({ id: t.reciter_id, slug: t.reciter_slug, avatar_url: t.reciter_avatar_url }),
          verified_badge: true,
        } : null),
        category: t.category_slug ? {
          id: t.category_id,
          name: t.category_name || 'Audio',
          slug: t.category_slug,
          gradient_colors: ['#0D6E4C', '#062E20'],
          sort_order: 1,
          is_active: true,
        } : {
          id: 'bayan-category-local',
          name: 'Bayans',
          slug: 'bayans',
          gradient_colors: ['#0D6E4C', '#062E20'],
          sort_order: 2,
          is_active: true,
        },
      });
    };

    // Include matching local scholar tracks (KHR & Zainaxes Archive bayans)
    for (const item of ZAINAXES.tracks || []) {
      if (localScholarSet.size === 0 || localScholarSet.has(item.scholar_id)) {
        pushTrack({
          id: item.id,
          title: item.title,
          reciter_id: item.scholar_id,
          genre_tags: ['Bayan', 'Urdu', 'Ahl-us-Sunnah'],
          audio_64k_url: item.media_url,
          audio_320k_url: item.media_url,
          duration_sec: item.duration_sec || 0,
        });
      }
    }
    if (KHR && KHR.scholar && (localScholarSet.size === 0 || localScholarSet.has(KHR.scholar.id))) {
      for (const item of (KHR.tracks || []).slice(0, 15)) {
        pushTrack({
          id: item.id,
          title: item.title,
          reciter_id: KHR.scholar.id,
          genre_tags: ['Bayan', 'Urdu', 'Ahl-us-Sunnah'],
          audio_64k_url: item.media_url,
          audio_320k_url: item.media_url,
          duration_sec: item.duration_sec || 0,
        });
      }
    }

    for (const batch of remoteTracksNested) {
      for (const row of Array.isArray(batch) ? batch : []) {
        pushTrack(row);
      }
    }

    // Round-robin interleave across selected scholars with seeded rotation & seen demotion
    const byScholar = new Map();
    for (const t of combinedTracks) {
      const k = t.reciter_id || t.id;
      if (!byScholar.has(k)) byScholar.set(k, []);
      byScholar.get(k).push(t);
    }
    for (const list of byScholar.values()) {
      list.sort((a, b) => {
        const aSeen = excludeSet.has(String(a.id)) ? -1 : 0;
        const bSeen = excludeSet.has(String(b.id)) ? -1 : 0;
        if (aSeen !== bSeen) return bSeen - aSeen;
        return seededHash(b.id) - seededHash(a.id);
      });
    }
    const scholarBuckets = Array.from(byScholar.entries()).sort(
      (a, b) => seededHash(b[0]) - seededHash(a[0])
    );
    const interleavedTracks = [];
    let round = 0;
    while (interleavedTracks.length < 24) {
      let added = false;
      for (const [, list] of scholarBuckets) {
        if (list[round]) {
          interleavedTracks.push(list[round]);
          added = true;
          if (interleavedTracks.length >= 24) break;
        }
      }
      if (!added) break;
      round += 1;
    }

    // Clean books (dedup + zero repeated cover URLs)
    const cleanBooks = [];
    const seenBookPdf = new Set();
    const coverCounts = new Map();
    for (const b of Array.isArray(remoteBooks) ? remoteBooks : []) {
      const pdfKey = String(b.pdf_url || b.id).toLowerCase();
      if (seenBookPdf.has(pdfKey)) continue;
      seenBookPdf.add(pdfKey);
      const cover = cleanBookCover(b.cover_url);
      if (cover) coverCounts.set(cover, (coverCounts.get(cover) || 0) + 1);
      cleanBooks.push({
        id: b.id,
        title: b.title,
        author_id: b.author_id,
        language: b.language || 'Urdu',
        category: b.category || 'Aqidah & Kalam',
        cover_url: cover,
        pdf_url: b.pdf_url,
        page_count: Number(b.page_count) || 100,
        file_size_mb: Number(b.file_size_mb) || 4,
        description: b.description || '',
        is_featured: Boolean(b.is_featured),
        is_verified_sunni: true,
        author: b.author_name ? {
          id: b.author_id,
          name: b.author_name,
          slug: b.author_slug || '',
          era: b.author_era === 'Modern' ? 'Modern' : 'Classical',
          is_verified_sunni: true,
        } : null,
      });
    }
    const finalBooks = cleanBooks
      .map((b) => (b.cover_url && (coverCounts.get(b.cover_url) || 0) > 1 ? { ...b, cover_url: null } : b))
      .sort((a, b) => seededHash(b.id) - seededHash(a.id))
      .slice(0, 16);

    const selectedScholars = rawScholarIds
      .map((id) => scholarById.get(id))
      .filter(Boolean);

    sendJson(
      res,
      200,
      {
        seed,
        scholarIds: rawScholarIds,
        languages: rawLanguages,
        scholars: selectedScholars,
        pickedForYouTracks: interleavedTracks,
        pickedForYouBooks: finalBooks,
        languageMatchCount: langSetLower.size,
      },
      0
    );
  } catch {
    sendJson(res, 500, { error: 'Failed to build personalized feed' }, 0);
  }
}

module.exports = {
  handleDevOnboardingScholars,
  handleDevOnboardingLanguages,
  handleDevPersonalizedFeed,
};
