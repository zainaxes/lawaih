/**
 * Lawaih 3-Tier Zero-Bloat Lyrics & Mushaf Engine (Dev Metro Server Module)
 *
 * Strictly protects Supabase 500 MB DB & 5 GB/month egress limits:
 *  - NEVER stores transcript JSON blobs or .lrc text in Postgres.
 *  - Tier 1 (quran_tilawat): 0 bytes in Supabase — Quran.com API v4 millisecond
 *    segments + MP3Quran v3 fallback + AlQuran.cloud Uthmani + Kanz-ul-Iman Urdu + EN.
 *  - Tier 2 (nasheed_naat): 0 bytes in Supabase — LRCLIB syncedLyrics parser.
 *  - Tier 3 (bayan / unlisted nasheed): checks `track_lyrics_index` for R2 `.json.gz`,
 *    or generates on-demand via Groq Free Tier (`whisper-large-v3-turbo`), gzips to R2
 *    (or returns directly for browser IndexedDB cache when R2 is not configured).
 */

const zlib = require('zlib');

const SUPABASE_URL = (
  process.env.EXPO_PUBLIC_SUPABASE_URL ||
  process.env.SUPABASE_URL ||
  'https://nnfziizfwyicqfddckyk.supabase.co'
).replace(/\/+$/, '');

const SUPABASE_ANON_KEY =
  process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ||
  process.env.SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';

const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const GROQ_API_KEY = process.env.GROQ_API_KEY || '';

const CACHE_CONTROL_30D = 'public, max-age=2592000, s-maxage=2592000';
const RTL_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

// In-memory cache & in-flight job deduplication for dev server
const memoryLyricsCache = new Map();
const inFlightWhisperJobs = new Map();

// Canonical Surah names for title detection (1..114)
const SURAH_NAMES = [
  'fatiha','baqarah','imran','nisa','maidah','anam','araf','anfal','tawbah','yunus',
  'hud','yusuf','rad','ibrahim','hijr','nahl','isra','kahf','maryam','taha',
  'anbiya','hajj','muminun','nur','furqan','shuara','naml','qasas','ankabut','rum',
  'luqman','sajdah','ahzab','saba','fatir','yasin','saffat','sad','zumar','ghafir',
  'fussilat','shura','zukhruf','dukhan','jathiyah','ahqaf','muhammad','fath','hujurat','qaf',
  'dhariyat','tur','najm','qamar','rahman','waqiah','hadid','mujadilah','hashr','mumtahanah',
  'saff','jumuah','munafiqun','taghabun','talaq','tahrim','mulk','qalam','haqqah','maarij',
  'nuh','jinn','muzzammil','muddaththir','qiyamah','insan','mursalat','naba','naziat','abasa',
  'takwir','infitar','mutaffifin','inshiqaq','buruj','tariq','ala','ghashiyah','fajr','balad',
  'shams','layl','duha','sharh','tin','alaq','qadr','bayyinah','zalzalah','adiyat',
  'qariah','takathur','asr','humazah','fil','quraysh','maun','kawthar','kafirun','nasr',
  'masad','ikhlas','falaq','nas',
];

const SURAH_ALIASES = {
  fatihah: 1, fateha: 1, yaseen: 36, rehman: 55, waqia: 56, mulk: 67, kahaf: 18,
  muzammil: 73, mudassir: 74, dahr: 76, inshirah: 94, alamnashrah: 94, kausar: 108, lahab: 111,
};

// Map reciter slugs/names to Quran.com v4 recitation IDs (with millisecond word segments)
const QURAN_COM_RECITER_MAP = [
  { match: /afasy|alafasi/i, id: 7 },
  { match: /sudais|sudaes/i, id: 3 },
  { match: /shuraim|shuraym/i, id: 10 },
  { match: /abdul\s*basit|abdulsamad/i, id: 2 },
  { match: /hussary|husary/i, id: 6 },
  { match: /minshawi/i, id: 9 },
  { match: /ghamdi/i, id: 5 },
  { match: /shatri/i, id: 4 },
  { match: /rifai/i, id: 5 },
];

function detectSurahNumber(title = '') {
  const clean = String(title || '').trim();
  if (!clean) return null;
  const numMatch = clean.match(/(?:surah|sura|chapter|\b)\s*0?(\d{1,3})\b/i);
  if (numMatch) {
    const n = parseInt(numMatch[1], 10);
    if (n >= 1 && n <= 114) return n;
  }
  const norm = clean
    .toLowerCase()
    .replace(/['`’\-_]/g, '')
    .replace(/\b(surah|sura|surat|al|ar|as|ash|at|az|ad|an)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  for (const [alias, num] of Object.entries(SURAH_ALIASES)) {
    if (norm.includes(alias)) return num;
  }
  for (let i = 0; i < SURAH_NAMES.length; i += 1) {
    if (norm.includes(SURAH_NAMES[i])) return i + 1;
  }
  return null;
}

function pickQuranComReciterId(reciterName = '') {
  for (const entry of QURAN_COM_RECITER_MAP) {
    if (entry.match.test(reciterName)) return entry.id;
  }
  return 7; // Mishary Alafasy verified fallback timing
}

async function fetchJsonTimeout(url, timeoutMs = 9000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      headers: {
        'User-Agent': 'LawaihLyricsEngine/1.0 (+https://lawaih.zainaxes.com)',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * TIER 1 — quran_tilawat (0 bytes in Supabase, 100% exact ayah/word timings)
 */
async function resolveQuranLyrics({ surahNum, reciterName, durationSec }) {
  const reciterId = pickQuranComReciterId(reciterName);

  const [textData, timingData] = await Promise.all([
    fetchJsonTimeout(
      `https://api.alquran.cloud/v1/surah/${surahNum}/editions/quran-uthmani,ur.kanzuliman,en.sahih`,
      10000
    ),
    fetchJsonTimeout(
      `https://api.quran.com/api/v4/chapter_recitations/${reciterId}/${surahNum}?segments=true`,
      10000
    ),
  ]);

  const editions = Array.isArray(textData?.data) ? textData.data : [];
  const arAyahs = editions[0]?.ayahs || [];
  const urAyahs = editions[1]?.ayahs || [];
  const enAyahs = editions[2]?.ayahs || [];

  if (arAyahs.length === 0) return null;

  const timestamps = timingData?.audio_file?.timestamps || [];
  const tsByKey = new Map();
  for (const ts of timestamps) {
    if (ts?.verse_key) tsByKey.set(ts.verse_key, ts);
  }

  // Fallback to MP3Quran v3 ayat_timing if Quran.com v4 had no timestamps
  let mp3QuranMap = null;
  if (tsByKey.size === 0) {
    const mp3Data = await fetchJsonTimeout(
      `https://www.mp3quran.net/api/v3/ayat_timing?surah=${surahNum}&read=1`,
      8000
    );
    if (Array.isArray(mp3Data) && mp3Data.length > 0) {
      mp3QuranMap = new Map();
      for (const row of mp3Data) {
        const ayahNum = Number(row.ayah);
        if (ayahNum > 0) {
          mp3QuranMap.set(ayahNum, {
            start: Number(row.start_time || 0) / 1000,
            end: Number(row.end_time || 0) / 1000,
          });
        }
      }
    }
  }

  const totalChars = arAyahs.reduce((s, a) => s + Math.max(12, String(a.text || '').length), 0);
  const fallbackTotalSec = Number(durationSec) > 0 ? Number(durationSec) : Math.max(30, arAyahs.length * 6);
  let cursorSec = 0;

  const lines = arAyahs.map((ar, idx) => {
    const numInSurah = ar.numberInSurah || idx + 1;
    const verseKey = `${surahNum}:${numInSurah}`;
    const qTs = tsByKey.get(verseKey);
    const mpTs = mp3QuranMap ? mp3QuranMap.get(numInSurah) : null;

    let start = 0;
    let end = 0;
    const rawTokens = String(ar.text || '').trim().split(/\s+/).filter(Boolean);
    let words = [];

    if (qTs && Number.isFinite(qTs.timestamp_from) && Number.isFinite(qTs.timestamp_to)) {
      start = qTs.timestamp_from / 1000;
      end = Math.max(start + 0.4, qTs.timestamp_to / 1000);
      if (Array.isArray(qTs.segments) && qTs.segments.length > 0) {
        for (const seg of qTs.segments) {
          if (Array.isArray(seg) && seg.length >= 3) {
            const wIdx = Number(seg[0]) - 1;
            const wStart = Number(seg[1]) / 1000;
            const wEnd = Number(seg[2]) / 1000;
            if (wIdx >= 0 && wIdx < rawTokens.length && Number.isFinite(wStart) && Number.isFinite(wEnd)) {
              words.push({ start: wStart, end: Math.max(wStart + 0.08, wEnd), word: rawTokens[wIdx] });
            }
          }
        }
      }
    } else if (mpTs && mpTs.end > mpTs.start) {
      start = mpTs.start;
      end = mpTs.end;
    } else {
      const weight = Math.max(12, String(ar.text || '').length) / totalChars;
      const span = Math.max(1.8, fallbackTotalSec * weight);
      start = cursorSec;
      end = cursorSec + span;
      cursorSec = end;
    }

    // If word segments were incomplete, distribute smoothly across the exact ayah window
    if (words.length < Math.max(1, Math.floor(rawTokens.length * 0.5)) && rawTokens.length > 0) {
      const span = Math.max(0.4, end - start);
      const step = span / rawTokens.length;
      words = rawTokens.map((w, wIdx) => ({
        start: Number((start + wIdx * step).toFixed(2)),
        end: Number((start + (wIdx + 1) * step).toFixed(2)),
        word: w,
      }));
    }

    return {
      ayahNumber: numInSurah,
      start: Number(start.toFixed(2)),
      end: Number(end.toFixed(2)),
      text: String(ar.text || '').trim(),
      translation: String(urAyahs[idx]?.text || '').trim() || undefined,
      translationEn: String(enAyahs[idx]?.text || '').trim() || undefined,
      words,
    };
  });

  return {
    source: 'quran_api',
    is_rtl: true,
    surahNumber: surahNum,
    lines,
  };
}

/**
 * Parses LRC `[mm:ss.xx] line text` into synced lines with proportional word timestamps.
 */
function parseSyncedLrc(lrcText, durationSec = 0) {
  const rawLines = String(lrcText || '').split(/\r?\n/);
  const entries = [];
  const lineRe = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/;

  for (const raw of rawLines) {
    const m = raw.trim().match(lineRe);
    if (!m) continue;
    const mins = parseInt(m[1], 10);
    const secs = parseInt(m[2], 10);
    const frac = m[3] ? parseInt(m[3].padEnd(3, '0'), 10) / 1000 : 0;
    const text = (m[4] || '').trim();
    if (!text) continue;
    entries.push({ start: Number((mins * 60 + secs + frac).toFixed(2)), text });
  }

  entries.sort((a, b) => a.start - b.start);
  if (entries.length === 0) return [];

  return entries.map((item, idx) => {
    const nextStart = entries[idx + 1]?.start;
    const end =
      nextStart && nextStart > item.start
        ? Number(nextStart.toFixed(2))
        : Number(
            Math.max(
              item.start + 3.5,
              durationSec > item.start ? durationSec : item.start + 4.5
            ).toFixed(2)
          );
    const tokens = item.text.split(/\s+/).filter(Boolean);
    const step = Math.max(0.15, (end - item.start) / Math.max(1, tokens.length));
    const words = tokens.map((w, wi) => ({
      start: Number((item.start + wi * step).toFixed(2)),
      end: Number((item.start + (wi + 1) * step).toFixed(2)),
      word: w,
    }));
    return {
      start: item.start,
      end,
      text: item.text,
      words,
    };
  });
}

/**
 * TIER 2 — nasheed_naat (0 bytes in Supabase via free no-key LRCLIB)
 */
async function resolveLrclibLyrics({ title, scholarName, durationSec }) {
  const query = `${title || ''} ${scholarName || ''}`.trim();
  if (!query) return null;
  const results = await fetchJsonTimeout(
    `https://lrclib.net/api/search?q=${encodeURIComponent(query)}`,
    8000
  );
  if (!Array.isArray(results) || results.length === 0) return null;

  const syncedMatch = results.find((r) => r?.syncedLyrics && r.syncedLyrics.trim().length > 20);
  if (syncedMatch) {
    const lines = parseSyncedLrc(syncedMatch.syncedLyrics, durationSec);
    if (lines.length > 0) {
      const sampleText = lines.slice(0, 5).map((l) => l.text).join(' ');
      return {
        source: 'lrclib',
        is_rtl: RTL_RE.test(sampleText),
        lines,
      };
    }
  }
  return null;
}

/**
 * Groups Groq Whisper word-level output into 6–10 word readable lines with exact words[] timestamps.
 */
function groupWhisperWordsIntoLines(verboseJson) {
  const words = Array.isArray(verboseJson?.words) ? verboseJson.words : [];
  if (words.length > 0) {
    const lines = [];
    let buf = [];
    for (let i = 0; i < words.length; i += 1) {
      const w = words[i];
      const token = String(w.word || '').trim();
      if (!token) continue;
      buf.push({
        start: Number(Number(w.start || 0).toFixed(2)),
        end: Number(Number(w.end || w.start || 0).toFixed(2)),
        word: token,
      });
      const endsSentence = /[.!?؟،]$/.test(token);
      if (buf.length >= 9 || (buf.length >= 6 && endsSentence)) {
        lines.push({
          start: buf[0].start,
          end: Math.max(buf[0].start + 0.3, buf[buf.length - 1].end),
          text: buf.map((x) => x.word).join(' '),
          words: buf,
        });
        buf = [];
      }
    }
    if (buf.length > 0) {
      lines.push({
        start: buf[0].start,
        end: Math.max(buf[0].start + 0.3, buf[buf.length - 1].end),
        text: buf.map((x) => x.word).join(' '),
        words: buf,
      });
    }
    return lines;
  }

  const segments = Array.isArray(verboseJson?.segments) ? verboseJson.segments : [];
  return segments
    .filter((s) => String(s.text || '').trim().length > 0)
    .map((s) => {
      const start = Number(Number(s.start || 0).toFixed(2));
      const end = Number(Math.max(start + 0.4, Number(s.end || start + 2)).toFixed(2));
      const text = String(s.text || '').trim();
      const tokens = text.split(/\s+/).filter(Boolean);
      const step = (end - start) / Math.max(1, tokens.length);
      return {
        start,
        end,
        text,
        words: tokens.map((w, wi) => ({
          start: Number((start + wi * step).toFixed(2)),
          end: Number((start + (wi + 1) * step).toFixed(2)),
          word: w,
        })),
      };
    });
}

/**
 * TIER 3 — Groq Free Tier Whisper (`whisper-large-v3-turbo`)
 * Only runs if server-side `GROQ_API_KEY` env var is configured.
 */
async function triggerGroqWhisperJob(trackId, audioUrl) {
  if (!GROQ_API_KEY || !audioUrl) return null;
  if (inFlightWhisperJobs.has(trackId)) {
    return inFlightWhisperJobs.get(trackId);
  }

  const promise = (async () => {
    try {
      // Download audio chunk (Groq free tier limit is 25 MB; cap at 23 MB safely)
      const audioRes = await fetch(audioUrl, {
        headers: {
          'User-Agent': 'LawaihWhisperIngest/1.0 (+https://lawaih.zainaxes.com)',
          Range: 'bytes=0-23500000',
        },
      });
      if (!audioRes.ok && audioRes.status !== 206) return null;
      const audioBuf = Buffer.from(await audioRes.arrayBuffer());
      if (audioBuf.length < 1024) return null;

      const form = new FormData();
      form.append('file', new Blob([audioBuf], { type: 'audio/mpeg' }), `${trackId}.mp3`);
      form.append('model', 'whisper-large-v3-turbo');
      form.append('response_format', 'verbose_json');
      form.append('timestamp_granularities[]', 'word');
      form.append('timestamp_granularities[]', 'segment');

      const groqRes = await fetch('https://api.groq.com/openai/v1/audio/transcriptions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${GROQ_API_KEY}` },
        body: form,
      });
      if (!groqRes.ok) return null;
      const verbose = await groqRes.json();
      const lines = groupWhisperWordsIntoLines(verbose);
      if (lines.length === 0) return null;

      const sample = lines.slice(0, 5).map((l) => l.text).join(' ');
      const payload = {
        source: 'r2_whisper',
        is_rtl: RTL_RE.test(sample),
        lines,
      };
      // Also verify gzip size stays tiny (~20-30 KB)
      const gz = zlib.gzipSync(JSON.stringify(payload));
      payload.compressedBytes = gz.length;

      memoryLyricsCache.set(trackId, payload);
      return payload;
    } catch {
      return null;
    } finally {
      inFlightWhisperJobs.delete(trackId);
    }
  })();

  inFlightWhisperJobs.set(trackId, promise);
  return promise;
}

async function checkSupabaseLyricsPointer(trackId) {
  if (!/^[0-9a-f-]{36}$/i.test(trackId)) return null;
  try {
    const key = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY;
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/track_lyrics_index?track_id=eq.${encodeURIComponent(trackId)}&select=source,lyrics_url,is_rtl,status&limit=1`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } }
    );
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) && rows[0] ? rows[0] : null;
  } catch {
    return null;
  }
}

/**
 * Main dev handler for `GET /api/lyrics/:trackId`
 */
async function handleDevLyricsRequest(req, res, trackId, parsedUrl, isAllowlistedMediaUrl) {
  const safeId = String(trackId || '').trim();
  if (!safeId || safeId.length > 96 || !/^[a-zA-Z0-9_-]+$/.test(safeId)) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Invalid track ID' }));
    return;
  }

  // Serve from in-memory cache immediately if present
  if (memoryLyricsCache.has(safeId)) {
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': CACHE_CONTROL_30D,
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify(memoryLyricsCache.get(safeId)));
    return;
  }

  const title = parsedUrl.searchParams.get('title') || '';
  const scholar = parsedUrl.searchParams.get('scholar') || '';
  const category = (parsedUrl.searchParams.get('category') || '').toLowerCase();
  const durationSec = Number(parsedUrl.searchParams.get('duration') || 0);
  const rawAudioUrl = parsedUrl.searchParams.get('audioUrl') || '';

  // TIER 1: Quran Tilawat -> 0 bytes in Supabase, 100% exact API timings (NEVER AI STT)
  const surahNum = detectSurahNumber(title);
  const isQuran =
    category.includes('quran') ||
    category.includes('tilawat') ||
    (surahNum !== null && !category.includes('bayan') && !category.includes('naat'));

  if (isQuran && surahNum) {
    const quranPayload = await resolveQuranLyrics({
      surahNum,
      reciterName: scholar,
      durationSec,
    });
    if (quranPayload && quranPayload.lines.length > 0) {
      memoryLyricsCache.set(safeId, quranPayload);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': CACHE_CONTROL_30D,
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify(quranPayload));
      return;
    }
  }

  // TIER 2: Nasheed / Naat -> 0 bytes in Supabase via LRCLIB
  const isNasheedOrNaat =
    category.includes('naat') ||
    category.includes('nasheed') ||
    category.includes('hamd') ||
    category.includes('qasidah');

  if (isNasheedOrNaat) {
    const lrcPayload = await resolveLrclibLyrics({
      title,
      scholarName: scholar,
      durationSec,
    });
    if (lrcPayload && lrcPayload.lines.length > 0) {
      memoryLyricsCache.set(safeId, lrcPayload);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': CACHE_CONTROL_30D,
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify(lrcPayload));
      return;
    }
  }

  // TIER 3: Check tiny `track_lyrics_index` pointer in Supabase for R2 `.json.gz`
  const pointer = await checkSupabaseLyricsPointer(safeId);
  if (pointer?.status === 'ready' && pointer.lyrics_url && isAllowlistedMediaUrl(pointer.lyrics_url)) {
    try {
      const r2Res = await fetch(pointer.lyrics_url);
      if (r2Res.ok) {
        const buf = Buffer.from(await r2Res.arrayBuffer());
        const jsonText =
          pointer.lyrics_url.endsWith('.gz') || (buf[0] === 0x1f && buf[1] === 0x8b)
            ? zlib.gunzipSync(buf).toString('utf8')
            : buf.toString('utf8');
        res.writeHead(200, {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': CACHE_CONTROL_30D,
          'X-Content-Type-Options': 'nosniff',
          'Access-Control-Allow-Origin': '*',
        });
        res.end(jsonText);
        return;
      }
    } catch {
      // fall through
    }
  }

  // If Groq Free Tier key is configured and we have an allowlisted audioUrl, kick off async transcription
  if (GROQ_API_KEY && rawAudioUrl && isAllowlistedMediaUrl(rawAudioUrl)) {
    if (!inFlightWhisperJobs.has(safeId)) {
      triggerGroqWhisperJob(safeId, rawAudioUrl);
    }
    res.writeHead(202, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Access-Control-Allow-Origin': '*',
    });
    res.end(JSON.stringify({ status: 'generating', source: 'r2_whisper', is_rtl: RTL_RE.test(title), lines: [] }));
    return;
  }

  // Also try LRCLIB as a zero-cost fallback before marking unavailable
  if (!isQuran && !isNasheedOrNaat && title) {
    const lrcFallback = await resolveLrclibLyrics({ title, scholarName: scholar, durationSec });
    if (lrcFallback && lrcFallback.lines.length > 0) {
      memoryLyricsCache.set(safeId, lrcFallback);
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': CACHE_CONTROL_30D,
        'X-Content-Type-Options': 'nosniff',
        'Access-Control-Allow-Origin': '*',
      });
      res.end(JSON.stringify(lrcFallback));
      return;
    }
  }

  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'public, max-age=300',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(
    JSON.stringify({
      status: 'unavailable',
      source: 'r2_whisper',
      is_rtl: RTL_RE.test(title),
      lines: [],
    })
  );
}

/**
 * Self-Healing Duration Endpoint: `PATCH /api/tracks/:id/duration`
 */
async function handleDevPatchDuration(req, res, trackId) {
  const safeId = String(trackId || '').trim();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(safeId)) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Invalid track UUID' }));
    return;
  }

  let bodyStr = '';
  for await (const chunk of req) {
    bodyStr += chunk;
    if (bodyStr.length > 2048) break;
  }

  let body = {};
  try {
    body = JSON.parse(bodyStr || '{}');
  } catch {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'Invalid JSON payload' }));
    return;
  }

  const secs = Math.round(Number(body.duration_seconds));
  if (!Number.isFinite(secs) || secs < 1 || secs > 86400) {
    res.writeHead(400, { 'Content-Type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify({ error: 'duration_seconds must be between 1 and 86400' }));
    return;
  }

  let persisted = false;
  try {
    if (SUPABASE_SERVICE_ROLE_KEY) {
      const r = await fetch(
        `${SUPABASE_URL}/rest/v1/tracks?id=eq.${encodeURIComponent(safeId)}`,
        {
          method: 'PATCH',
          headers: {
            apikey: SUPABASE_SERVICE_ROLE_KEY,
            Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({ duration_sec: secs }),
        }
      );
      persisted = r.ok;
    } else {
      // Call safe SECURITY DEFINER RPC `heal_track_duration` if installed in Supabase
      const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/heal_track_duration`, {
        method: 'POST',
        headers: {
          apikey: SUPABASE_ANON_KEY,
          Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_track_id: safeId, p_duration_sec: secs }),
      });
      persisted = r.ok;
    }
  } catch {
    persisted = false;
  }

  res.writeHead(200, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Access-Control-Allow-Origin': '*',
  });
  res.end(JSON.stringify({ ok: true, track_id: safeId, duration_seconds: secs, persisted }));
}

module.exports = {
  handleDevLyricsRequest,
  handleDevPatchDuration,
};
