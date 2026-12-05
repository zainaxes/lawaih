/**
 * Cloudflare Pages Function: GET /api/lyrics/:trackId
 *
 * 3-Tier Synced Lyrics & Word-by-Word Quran Timing Edge API:
 *  - Tier 1: Quran Tilawat -> Quran.com v4 chapter_recitations segments (ms word timings)
 *            + Quran.com v4 Uthmani word text + AlQuran.cloud Kanz-ul-Iman Urdu & English.
 *  - Tier 2: Naat / Nasheed -> LRCLIB synced LRC parsed into word/line timings.
 *  - Tier 3: R2 pre-computed Whisper JSON (if LAWAIH_R2 binding is attached).
 */

const LYRICS_CACHE_30D = 'public, max-age=2592000, s-maxage=2592000';
const RTL_LYRICS_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

const EDGE_SURAH_NAMES = [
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

const EDGE_SURAH_ALIASES = {
  fatihah: 1, fateha: 1, yaseen: 36, rehman: 55, waqia: 56, mulk: 67, kahaf: 18,
  muzammil: 73, mudassir: 74, dahr: 76, inshirah: 94, alamnashrah: 94, kausar: 108, lahab: 111,
};

function detectSurah(title = '') {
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
  for (const [alias, num] of Object.entries(EDGE_SURAH_ALIASES)) {
    if (norm.includes(alias)) return num;
  }
  for (let i = 0; i < EDGE_SURAH_NAMES.length; i += 1) {
    if (norm.includes(EDGE_SURAH_NAMES[i])) return i + 1;
  }
  return null;
}

function pickQuranReciterId(scholar = '', title = '') {
  const hay = String(scholar || '').trim();
  if (!hay) return null;
  const full = `${hay} ${title || ''}`;
  if (/afasy|alafasi|mishar[iy]/i.test(hay)) return 7;
  if (/sudais|sudaes/i.test(hay)) return 3;
  if (/shuraim|shuraym/i.test(hay)) return 10;
  if (/abdul\s*bas[ie]t|abdulsamad/i.test(hay)) return /mujawwad/i.test(full) ? 1 : 2;
  if (/hussary|husary/i.test(hay)) return /muallim/i.test(full) ? 12 : 6;
  if (/minshawi/i.test(hay)) return /mujawwad/i.test(full) ? 8 : 9;
  if (/shatri/i.test(hay)) return 4;
  if (/rifai|hani/i.test(hay)) return 5;
  if (/tablawi/i.test(hay)) return 11;
  return null;
}

function parseLrc(lrcText, durationSec = 0) {
  const rawLines = String(lrcText || '').split(/\r?\n/);
  const entries = [];
  const re = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/;
  for (const raw of rawLines) {
    const m = raw.trim().match(re);
    if (!m) continue;
    const text = (m[4] || '').trim();
    if (!text) continue;
    const start = Number(
      (
        parseInt(m[1], 10) * 60 +
        parseInt(m[2], 10) +
        (m[3] ? parseInt(m[3].padEnd(3, '0'), 10) / 1000 : 0)
      ).toFixed(2)
    );
    entries.push({ start, text });
  }
  entries.sort((a, b) => a.start - b.start);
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
    return {
      start: item.start,
      end,
      startMs: Math.round(item.start * 1000),
      endMs: Math.round(end * 1000),
      text: item.text,
      words: tokens.map((w, wi) => {
        const ws = Number((item.start + wi * step).toFixed(2));
        const we = Number((item.start + (wi + 1) * step).toFixed(2));
        return {
          start: ws,
          end: we,
          startMs: Math.round(ws * 1000),
          endMs: Math.round(we * 1000),
          word: w,
        };
      }),
    };
  });
}

function jsonReply(data, status = 200, cacheControl = LYRICS_CACHE_30D) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
      ...CORS_HEADERS,
    },
  });
}

export async function onRequestOptions() {
  return new Response(null, { status: 204, headers: CORS_HEADERS });
}

export async function onRequestGet(context) {
  const { request, params, env } = context;
  const safeId = decodeURIComponent(String(params?.trackId || '')).trim();
  if (!safeId || safeId.length > 128) {
    return jsonReply({ error: 'Invalid track ID' }, 400, 'no-store');
  }

  const reqUrl = new URL(request.url);
  const title = reqUrl.searchParams.get('title') || '';
  const scholar = reqUrl.searchParams.get('scholar') || '';
  const category = (reqUrl.searchParams.get('category') || '').toLowerCase();
  const durationSec = Number(reqUrl.searchParams.get('duration') || 0);

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(reqUrl.toString(), { method: 'GET' });
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  // TIER 1: Quran Tilawat -> exact millisecond word timings + Uthmani script + Kanz-ul-Iman
  const surahNum = detectSurah(title);
  const isQuran =
    category.includes('quran') ||
    category.includes('tilawat') ||
    (surahNum !== null && !category.includes('bayan') && !category.includes('naat'));

  if (isQuran && surahNum) {
    const reciterId = pickQuranReciterId(scholar, title);
    const [versesRes, transRes, timingRes] = await Promise.all([
      fetch(
        `https://api.quran.com/api/v4/verses/by_chapter/${surahNum}?words=true&word_fields=text_uthmani&per_page=300`,
        { headers: { Accept: 'application/json', 'User-Agent': 'LawaihLyrics/1.0' } }
      ).catch(() => null),
      fetch(
        `https://api.alquran.cloud/v1/surah/${surahNum}/editions/ur.kanzuliman,en.ahmedraza`,
        { headers: { Accept: 'application/json', 'User-Agent': 'LawaihLyrics/1.0' } }
      ).catch(() => null),
      reciterId !== null
        ? fetch(
            `https://api.quran.com/api/v4/chapter_recitations/${reciterId}/${surahNum}?segments=true`,
            { headers: { Accept: 'application/json', 'User-Agent': 'LawaihLyrics/1.0' } }
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    const versesData = versesRes && versesRes.ok ? await versesRes.json().catch(() => null) : null;
    const transData = transRes && transRes.ok ? await transRes.json().catch(() => null) : null;
    const timingData = timingRes && timingRes.ok ? await timingRes.json().catch(() => null) : null;

    const verses = Array.isArray(versesData?.verses) ? versesData.verses : [];
    const transEditions = Array.isArray(transData?.data) ? transData.data : [];
    const urAyahs = transEditions[0]?.ayahs || [];
    const enAyahs = transEditions[1]?.ayahs || [];

    if (verses.length > 0) {
      const matchedAudioUrl =
        typeof timingData?.audio_file?.audio_url === 'string' &&
        timingData.audio_file.audio_url.startsWith('http')
          ? timingData.audio_file.audio_url
          : null;

      const tsMap = new Map();
      for (const ts of timingData?.audio_file?.timestamps || []) {
        if (ts?.verse_key) tsMap.set(ts.verse_key, ts);
      }

      const totalWords = verses.reduce((s, v) => {
        const wc = Array.isArray(v.words)
          ? v.words.filter((w) => w.char_type_name === 'word').length
          : 4;
        return s + Math.max(1, wc);
      }, 0);
      const fallbackDurMs =
        durationSec > 0 ? Math.round(durationSec * 1000) : Math.max(30000, verses.length * 6000);
      let cursorMs = 0;
      let exactWordCount = 0;

      const lines = verses.map((verse, idx) => {
        const num = Number(verse.verse_number) || idx + 1;
        const qTs = tsMap.get(verse.verse_key || `${surahNum}:${num}`);
        const qWords = Array.isArray(verse.words)
          ? verse.words.filter((w) => w && w.char_type_name === 'word' && w.text_uthmani)
          : [];
        const wordByPos = new Map();
        for (const w of qWords) wordByPos.set(Number(w.position), String(w.text_uthmani).trim());
        const fullArabic = qWords.map((w) => String(w.text_uthmani).trim()).join(' ');

        let startMs = 0;
        let endMs = 0;
        let words = [];

        if (qTs && Number.isFinite(qTs.timestamp_from) && Number.isFinite(qTs.timestamp_to)) {
          startMs = Math.max(0, Math.round(Number(qTs.timestamp_from)));
          endMs = Math.max(startMs + 250, Math.round(Number(qTs.timestamp_to)));
          if (Array.isArray(qTs.segments) && qTs.segments.length > 0) {
            const segByPos = new Map();
            for (const seg of qTs.segments) {
              if (!Array.isArray(seg) || seg.length < 3) continue;
              const pos = Number(seg[0]);
              const ws = Math.round(Number(seg[1]));
              const we = Math.round(Number(seg[2]));
              if (!wordByPos.has(pos) || !Number.isFinite(ws) || !Number.isFinite(we)) continue;
              const prev = segByPos.get(pos);
              if (prev) {
                prev.startMs = Math.min(prev.startMs, ws);
                prev.endMs = Math.max(prev.endMs, we);
              } else {
                segByPos.set(pos, {
                  pos,
                  startMs: ws,
                  endMs: Math.max(ws + 60, we),
                  word: wordByPos.get(pos),
                });
              }
            }
            words = qWords.map((qw, wi) => {
              const hit = segByPos.get(Number(qw.position));
              if (hit) {
                exactWordCount += 1;
                return {
                  startMs: hit.startMs,
                  endMs: hit.endMs,
                  start: Number((hit.startMs / 1000).toFixed(3)),
                  end: Number((hit.endMs / 1000).toFixed(3)),
                  word: hit.word,
                };
              }
              const stepMs = Math.max(250, endMs - startMs) / Math.max(1, qWords.length);
              const es = Math.round(startMs + wi * stepMs);
              const ee = Math.max(es + 60, Math.round(startMs + (wi + 1) * stepMs));
              return {
                startMs: es,
                endMs: ee,
                start: Number((es / 1000).toFixed(3)),
                end: Number((ee / 1000).toFixed(3)),
                word: String(qw.text_uthmani).trim(),
              };
            });
          }
        } else {
          const spanMs = Math.max(
            1500,
            Math.round(fallbackDurMs * (Math.max(1, qWords.length) / Math.max(1, totalWords)))
          );
          startMs = cursorMs;
          endMs = cursorMs + spanMs;
          cursorMs = endMs;
        }

        if (words.length === 0 && qWords.length > 0) {
          const stepMs = Math.max(300, endMs - startMs) / qWords.length;
          words = qWords.map((qw, wi) => {
            const ws = Math.round(startMs + wi * stepMs);
            const we = Math.max(ws + 60, Math.round(startMs + (wi + 1) * stepMs));
            return {
              startMs: ws,
              endMs: we,
              start: Number((ws / 1000).toFixed(3)),
              end: Number((we / 1000).toFixed(3)),
              word: String(qw.text_uthmani).trim(),
            };
          });
        }

        return {
          ayahNumber: num,
          startMs,
          endMs,
          start: Number((startMs / 1000).toFixed(3)),
          end: Number((endMs / 1000).toFixed(3)),
          text: fullArabic,
          translation: String(urAyahs[idx]?.text || '').trim() || undefined,
          translationEn: String(enAyahs[idx]?.text || '').trim() || undefined,
          words,
        };
      });

      const resp = jsonReply({
        source: 'quran_api',
        status: 'ready',
        is_rtl: true,
        surahNumber: surahNum,
        quranComReciterId: reciterId,
        matchedAudioUrl,
        wordSyncExact: exactWordCount > 0,
        lines,
      });
      if (cache && context.waitUntil) {
        context.waitUntil(cache.put(cacheKey, resp.clone()));
      }
      return resp;
    }
  }

  // TIER 2: Naat / Nasheed -> LRCLIB
  const isNasheed =
    category.includes('naat') ||
    category.includes('nasheed') ||
    category.includes('hamd') ||
    category.includes('qasidah');

  if (isNasheed && title) {
    const lrcRes = await fetch(
      `https://lrclib.net/api/search?q=${encodeURIComponent(`${title} ${scholar}`.trim())}`,
      { headers: { 'User-Agent': 'LawaihLyrics/1.0 (+https://lawaih.zainaxes.com)' } }
    ).catch(() => null);
    if (lrcRes && lrcRes.ok) {
      const list = await lrcRes.json().catch(() => null);
      const match = Array.isArray(list)
        ? list.find((r) => r?.syncedLyrics && r.syncedLyrics.trim().length > 20)
        : null;
      if (match) {
        const lines = parseLrc(match.syncedLyrics, durationSec);
        if (lines.length > 0) {
          const resp = jsonReply({
            source: 'lrclib',
            status: 'ready',
            is_rtl: RTL_LYRICS_RE.test(
              lines
                .slice(0, 5)
                .map((l) => l.text)
                .join(' ')
            ),
            lines,
          });
          if (cache && context.waitUntil) {
            context.waitUntil(cache.put(cacheKey, resp.clone()));
          }
          return resp;
        }
      }
    }
  }

  // TIER 3: R2 precomputed lyrics (if attached)
  if (env?.LAWAIH_R2) {
    try {
      const existing = await env.LAWAIH_R2.get(`lyrics/${safeId}.json.gz`);
      if (existing) {
        const decompressed = existing.body.pipeThrough(new DecompressionStream('gzip'));
        return new Response(decompressed, {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': LYRICS_CACHE_30D,
            'X-Content-Type-Options': 'nosniff',
            ...CORS_HEADERS,
          },
        });
      }
    } catch {}
  }

  return jsonReply(
    {
      status: 'unavailable',
      source: 'r2_whisper',
      is_rtl: RTL_LYRICS_RE.test(title),
      lines: [],
    },
    200,
    'public, max-age=300'
  );
}
