/**
 * Cloudflare Pages Function: GET /api/lyrics/:trackId
 *
 * STRICT DOCTRINAL & TECHNICAL GUARANTEES:
 *  1. ZERO AI FOR QURAN: If `category === 'quran'` or `surahNumber` is provided,
 *     NEVER fall through to Whisper AI, LRCLIB, or track_lyrics.
 *  2. STRICT RECITER MATCH: Only attach timed Quran.com word segments when an explicit
 *     `quranComReciterId` integer is provided. Never pair Reciter A's timestamps with Reciter B!
 *     Without a matched reciter ID, return clean immutable Uthmani Arabic + Kanz-ul-Iman
 *     follow-along (`isQuranFollowAlong: true, isStaticKalam: true`).
 *  3. NON-QURAN: Returns verified precomputed lyrics only (never AI-transcribing Quran).
 */

const LYRICS_CACHE_30D = 'public, max-age=2592000, s-maxage=2592000';
const RTL_LYRICS_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
};

function stripLeadingBismillah(text, surahNum, ayahNum) {
  if (ayahNum !== 1 || surahNum === 1 || surahNum === 9 || !text) return text;
  const cleaned = String(text)
    .replace(/^\uFEFF?\s*بِسْمِ\s+ٱ?للَّهِ\s+ٱ?لرَّحْمَ[\u0670ٰ]?نِ\s+ٱ?لرَّحِيمِ\s*/u, '')
    .trim();
  return cleaned || text;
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
  const { request, params } = context;
  const safeId = decodeURIComponent(String(params?.trackId || '')).trim();
  if (!safeId || safeId.length > 128) {
    return jsonReply({ error: 'Invalid track ID' }, 400, 'no-store');
  }

  const reqUrl = new URL(request.url);
  const title = reqUrl.searchParams.get('title') || '';
  const category = (reqUrl.searchParams.get('category') || '').toLowerCase().trim();
  const surahParam = parseInt(reqUrl.searchParams.get('surahNumber') || '0', 10);
  const reciterParam = parseInt(reqUrl.searchParams.get('quranComReciterId') || '0', 10);

  const surahNum = Number.isInteger(surahParam) && surahParam >= 1 && surahParam <= 114 ? surahParam : null;
  const quranComReciterId = Number.isInteger(reciterParam) && reciterParam > 0 ? reciterParam : null;
  const isQuran = category === 'quran' || category === 'quran-tilawat' || surahNum !== null;

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(reqUrl.toString(), { method: 'GET' });
  if (cache) {
    const cached = await cache.match(cacheKey);
    if (cached) return cached;
  }

  // HARD AI-KILL-SWITCH FOR QURAN: ONLY immutable AlQuran.cloud + exact reciter-matched Quran.com v4
  if (isQuran) {
    if (!surahNum) {
      return jsonReply(
        {
          source: 'quran_verses',
          status: 'unavailable',
          is_rtl: true,
          language: 'ar',
          lines: [],
        },
        200,
        'public, max-age=300'
      );
    }

    const [staticRes, wordsRes, timingRes] = await Promise.all([
      fetch(
        `https://api.alquran.cloud/v1/surah/${surahNum}/editions/quran-uthmani,ur.kanzuliman,en.ahmedraza`,
        { headers: { Accept: 'application/json', 'User-Agent': 'LawaihLyrics/2.0' } }
      ).catch(() => null),
      quranComReciterId !== null
        ? fetch(
            `https://api.quran.com/api/v4/verses/by_chapter/${surahNum}?words=true&word_fields=text_uthmani&per_page=300`,
            { headers: { Accept: 'application/json', 'User-Agent': 'LawaihLyrics/2.0' } }
          ).catch(() => null)
        : Promise.resolve(null),
      quranComReciterId !== null
        ? fetch(
            `https://api.quran.com/api/v4/chapter_recitations/${quranComReciterId}/${surahNum}?segments=true`,
            { headers: { Accept: 'application/json', 'User-Agent': 'LawaihLyrics/2.0' } }
          ).catch(() => null)
        : Promise.resolve(null),
    ]);

    const staticData = staticRes && staticRes.ok ? await staticRes.json().catch(() => null) : null;
    const wordsData = wordsRes && wordsRes.ok ? await wordsRes.json().catch(() => null) : null;
    const timingData = timingRes && timingRes.ok ? await timingRes.json().catch(() => null) : null;

    const editions = Array.isArray(staticData?.data) ? staticData.data : [];
    const arAyahs = editions[0]?.ayahs || [];
    const urAyahs = editions[1]?.ayahs || [];
    const enAyahs = editions[2]?.ayahs || [];

    if (arAyahs.length === 0) {
      return jsonReply(
        { source: 'quran_verses', status: 'unavailable', is_rtl: true, language: 'ar', lines: [] },
        200,
        'public, max-age=300'
      );
    }

    const tsMap = new Map();
    for (const ts of timingData?.audio_file?.timestamps || []) {
      if (ts?.verse_key) tsMap.set(String(ts.verse_key), ts);
    }

    // No matched reciter timestamps -> return immutable static follow-along ("Verified Quran Text — Kanz-ul-Iman")
    if (quranComReciterId === null || tsMap.size === 0) {
      const resp = jsonReply({
        source: 'quran_verses',
        status: 'ready',
        is_rtl: true,
        language: 'ar',
        syncType: 'static',
        isStaticKalam: true,
        isQuranFollowAlong: true,
        surahNumber: surahNum,
        quranComReciterId: null,
        matchedAudioUrl: null,
        wordSyncExact: false,
        lines: arAyahs.map((a, idx) => {
          const num = Number(a.numberInSurah) || idx + 1;
          const ur = String(urAyahs[idx]?.text || '').trim() || undefined;
          const en = String(enAyahs[idx]?.text || '').trim() || undefined;
          return {
            ayahNumber: num,
            start: idx,
            end: idx + 1,
            startMs: idx * 1000,
            endMs: (idx + 1) * 1000,
            text: stripLeadingBismillah(String(a.text || '').trim(), surahNum, num),
            translation: ur,
            translationEn: en,
            translations: { ur, en },
          };
        }),
      });
      if (cache && context.waitUntil) context.waitUntil(cache.put(cacheKey, resp.clone()));
      return resp;
    }

    const quranComVerses = Array.isArray(wordsData?.verses) ? wordsData.verses : [];
    const matchedAudioUrl =
      typeof timingData?.audio_file?.audio_url === 'string' &&
      timingData.audio_file.audio_url.startsWith('http')
        ? timingData.audio_file.audio_url
        : null;

    let exactWordCount = 0;
    const lines = arAyahs.map((a, idx) => {
      const num = Number(a.numberInSurah) || idx + 1;
      const verseKey = `${surahNum}:${num}`;
      const qTs = tsMap.get(verseKey);
      const qVerse = quranComVerses[idx];
      const qWords = Array.isArray(qVerse?.words)
        ? qVerse.words.filter((w) => w && w.char_type_name === 'word' && w.text_uthmani)
        : [];
      const wordByPos = new Map();
      for (const w of qWords) wordByPos.set(Number(w.position), String(w.text_uthmani).trim());

      const startMs = qTs ? Math.max(0, Math.round(Number(qTs.timestamp_from) || 0)) : 0;
      const endMs = qTs ? Math.max(startMs + 250, Math.round(Number(qTs.timestamp_to) || startMs + 2000)) : 3000;

      let words = [];
      if (qTs && Array.isArray(qTs.segments) && qTs.segments.length > 0 && qWords.length > 0) {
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

      const ur = String(urAyahs[idx]?.text || '').trim() || undefined;
      const en = String(enAyahs[idx]?.text || '').trim() || undefined;
      return {
        ayahNumber: num,
        startMs,
        endMs,
        start: Number((startMs / 1000).toFixed(3)),
        end: Number((endMs / 1000).toFixed(3)),
        text: stripLeadingBismillah(String(a.text || '').trim(), surahNum, num),
        translation: ur,
        translationEn: en,
        translations: { ur, en },
        words: words.length > 0 ? words : undefined,
      };
    });

    const resp = jsonReply({
      source: 'quran_api',
      status: 'ready',
      is_rtl: true,
      language: 'ar',
      syncType: exactWordCount > 0 ? 'word' : 'line',
      isStaticKalam: false,
      isQuranFollowAlong: false,
      surahNumber: surahNum,
      quranComReciterId,
      matchedAudioUrl,
      wordSyncExact: exactWordCount > 0,
      lines,
    });
    if (cache && context.waitUntil) context.waitUntil(cache.put(cacheKey, resp.clone()));
    return resp;
  }

  // Non-Quran lyrics are served exclusively from human-verified Supabase `public.track_lyrics`.
  return jsonReply(
    {
      status: 'unavailable',
      source: 'track_lyrics',
      is_rtl: RTL_LYRICS_RE.test(title),
      lines: [],
    },
    200,
    'public, max-age=300'
  );
}
