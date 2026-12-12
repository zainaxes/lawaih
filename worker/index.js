import {
  handleAutoplayQueueApi,
  handleEmbedBackfillApi,
  handleEmbedItemApi,
  handleEventsBatchApi,
  handleHomeFeedApi,
  handleHybridSearchApi,
  handleImportTasteApi,
  handleSeedTasteApi,
  handleTrendingNowApi,
  runEmbeddingBackfillBatch,
} from './recEngine.js';
import {
  handleImportCommitApi,
  handleImportMatchApi,
  handleImportParseApi,
  handleLamhatEventsApi,
  handleLamhatFeedApi,
} from './lamhatAndImport.js';
import {
  handleBlendApi,
  handleCreatorStudioApi,
  handleHalqahApi,
  handleRecapApi,
} from './socialRoutes.js';
import { handleV1Preflight, v1Json } from './authMiddleware.js';
import { handleStreamV1 } from './streamProxy.js';
import {
  handleAdminModerateTrack,
  handleCreateReport,
  handleCreatorSyncDerive,
  handleCreatorUpload,
} from './creatorUpload.js';
import { handleLibraryV1Route } from './libraryRoutes.js';
import { handleAdminMlopsRoute, runNightlyMlTuner } from './mlTunerCron.js';
import {
  handleAdminExperimentsRoute,
  handleExperimentAssignments,
  runHourlyExperimentKillswitch,
} from './experiments.js';
import { handleMintStreamToken } from './streamGuard.js';
import { handleBillingV1Route } from './billingRoutes.js';
import { withEdgeSwrCache } from './edgeCache.js';
import { handlePhaseUpgradeRoutes } from './phaseUpgradeRoutes.js';
import { handleRecommenderRoutes } from './src/recommender/routes.ts';
import { handleLyricsV2Api } from './lyricsEngine.js';
import { runTrendAndMaintenanceCron } from './src/recommender/trendCron.ts';
import { handlePlaylistsRoutes } from './src/playlists.ts';
import { handleCollectionRoutes } from './src/collection.ts';
import { handleExploreAndMixRoutes, recomputeCharts } from './src/explore.ts';
import { handleCategoryFeedApi } from './routes/categoryFeed.js';
import { handleLlmsTxtRoute } from './routes/llmsTxt.js';
import { handlePodcastRssRoute } from './routes/podcastRss.js';
import {
  handleWorkerSitemapIndex,
  handleWorkerSitemapIndexHead,
  handleWorkerSitemapPart,
  handleWorkerSitemapPartHead,
} from './routes/sitemaps.js';
import {
  buildRouteSeo,
  buildCreatorRouteSeo,
  injectSeoHtml,
  isCleanScholarSlug,
} from './middleware/seoSsr.js';
import { handleStudioUploadsRoutes } from './routes/studioUploads.js';
import { handleContentReportApi } from './routes/moderation.js';
import { handleTelegramWebhook } from './routes/telegramAdmin.js';
import { handleVoiceSearchApi } from './routes/voiceSearch.js';
import { handleCorsPreflight, withCors } from './cors.js';
import { checkRateLimit } from './rateLimit.js';
import { handleTadabburWorkerRequest, buildTadabburCorsHeaders } from '../src/worker/tadabbur/index.ts';
import { handleIdentifyAudioApi } from './src/identify/route.ts';
export { HalqahRoomDO } from './halqahRoomDO.js';
export { UserConnectDO } from './userConnectDO.js';


const SITE_ORIGIN = 'https://taffarus.com';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, HEAD, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type, Range, Authorization, X-Lawaih-User, X-Lawaih-Actor',
  'Access-Control-Expose-Headers': 'Content-Length, Content-Range, Accept-Ranges, Content-Type',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'Permissions-Policy': 'camera=(), microphone=(self), geolocation=(self), payment=()',
};

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB cap
const MAX_REDIRECTS = 5;

const ALLOWED_IMAGE_HOST_SUFFIXES = [
  'archive.org',
  'huggingface.co',
  'hf.co',
  'xethub.hf.co',
  'supabase.co',
  'r2.dev',
  'zainaxes.com',
  'wikimedia.org',
  'wikipedia.org',
  'alahazrat.net',
  'alahazrat.info',
  'dawateislami.net',
  'mp3quran.net',
  'quranicaudio.com',
  'islamic.network',
  'naataudio.com',
  'marfat.com',
  'online-home.ca',
  'razaacademy.com',
  'al-islam.org',
  'islamweb.net',
  'sunnah.com',
  'ytimg.com',
  'googleusercontent.com',
  'ggpht.com',
  'unsplash.com',
  'rehmani.net',
  'ghazali.org',
  'banglakitab.com',
];

const ALLOWED_MEDIA_HOST_SUFFIXES = [
  ...ALLOWED_IMAGE_HOST_SUFFIXES,
  'qurango.net',
  'radiojar.com',
  'everyayah.com',
  'quran.com',
  'qurancdn.com',
  'alquran.cloud',
  'quranradio.org',
  'zeno.fm',
  'streamguys1.com',
  'radioking.com',
  'akamaized.net',
  'cloudfront.net',
  'server6.mp3quran.net',
  'server7.mp3quran.net',
  'server8.mp3quran.net',
  'server10.mp3quran.net',
  'server11.mp3quran.net',
  'server12.mp3quran.net',
  'server13.mp3quran.net',
  'download.quranicaudio.com',
  'cdn.islamic.network',
  'data.dawateislami.net',
  'media.dawateislami.net',
  'nooremadinah.net',
  'faizaneraza.org',
  'sunniport.com',
  'rehmani.net',
];

const CATEGORY_SEO_META = {
  quran: {
    title: 'Quran Tilawat — Free Ad-Free Recitations | Taffarus',
    description: 'Listen to complete Surah recitations and Murattal Quran Tilawat by renowned Sunni Qaris, 100% free and ad-free on Taffarus.',
  },
  bayans: {
    title: 'Ahl-us-Sunnah Bayans & Lectures | Taffarus',
    description: 'Authentic Ahl-us-Sunnah wal-Jamaah Islamic lectures, tafsir, and spiritual discourses with zero ads.',
  },
  naats: {
    title: 'Naat Sharif & Vocals-Only Nasheeds | Taffarus',
    description: 'Pure vocal Naat Sharif, Hamd, and Manqabat without musical instruments on Taffarus.',
  },
  nasheeds: {
    title: 'Vocals-Only Nasheeds & Qasidah | Taffarus',
    description: 'Classical Arabic, Urdu, and English instrument-free vocal nasheeds on Taffarus.',
  },
  radios: {
    title: '24/7 Haramain & Islamic Live Radios | Taffarus',
    description: 'Continuous 24/7 Makkah Haram, Madinah Tilawat, and Ahl-us-Sunnah Quran live audio streams.',
  },
  azkar: {
    title: 'Morning & Evening Dua & Azkar | Taffarus',
    description: 'Listen to authentic prophetic supplications, Durood Sharif, and daily Azkar.',
  },
  books: {
    title: 'Books — Classical Islamic PDF Library | Taffarus',
    description: 'Read and download verified classical Islamic books in Urdu, Arabic, and English — 100% free and ad-free.',
  },
};

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function jsonResponse(data, status = 200, cacheSeconds = 60) {
  return new Response(JSON.stringify(data, null, 2), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': `public, max-age=${cacheSeconds}`,
      ...SECURITY_HEADERS,
      ...CORS_HEADERS,
    },
  });
}

function escapeHtml(val) {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function escapeXml(val) {
  return escapeHtml(val);
}

function safeJsonLd(obj) {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026');
}

async function readR2Json(env, key, fallback) {
  if (!env.LAWAIH_R2) return fallback;
  try {
    const obj = await env.LAWAIH_R2.get(key);
    if (!obj) return fallback;
    return await obj.json();
  } catch {
    return fallback;
  }
}

function isPrivateOrBlockedHost(hostname) {
  const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  if (
    host === '::1' ||
    host === '0.0.0.0' ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }
  if (/^\d+(\.\d+)*$/.test(host) || /^0x[0-9a-f]+$/i.test(host)) {
    return true;
  }
  if (
    host.startsWith('127.') ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    host.startsWith('169.254.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host)
  ) {
    return true;
  }
  return false;
}

function parseAllowlistedUrl(rawUrl, allowlist) {
  if (!rawUrl || typeof rawUrl !== 'string' || rawUrl.length > 2048) return null;
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  if (parsed.username || parsed.password) return null;
  const host = parsed.hostname.toLowerCase();
  if (isPrivateOrBlockedHost(host)) return null;
  const allowed = allowlist.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`)
  );
  if (!allowed) return null;
  if (parsed.pathname.startsWith('/api/art/')) return null;
  return parsed;
}

async function fetchWithSafeRedirects(
  initialUrl,
  allowlist,
  fetchInit = {},
  timeoutMs = 8000,
  maxRetries = 1
) {
  let lastResult = { errorStatus: 502, errorMessage: 'Upstream fetch failed' };

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    let currentUrl = initialUrl;
    let upstream = null;
    let hopError = null;

    for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
      try {
        upstream = await fetch(currentUrl.toString(), {
          ...fetchInit,
          redirect: 'manual',
          signal: controller.signal,
        });
      } catch {
        clearTimeout(timeoutId);
        hopError = { errorStatus: 502, errorMessage: 'Upstream fetch failed' };
        break;
      } finally {
        clearTimeout(timeoutId);
      }

      if (upstream.status >= 300 && upstream.status < 400) {
        const loc = upstream.headers.get('location');
        if (!loc || hop === MAX_REDIRECTS) {
          hopError = { errorStatus: 502, errorMessage: 'Too many redirects' };
          break;
        }
        let nextStr;
        try {
          nextStr = new URL(loc, currentUrl).toString();
        } catch {
          hopError = { errorStatus: 502, errorMessage: 'Invalid redirect URL' };
          break;
        }
        currentUrl = parseAllowlistedUrl(nextStr, allowlist);
        if (!currentUrl) {
          return { errorStatus: 403, errorMessage: 'Disallowed redirect target' };
        }
        continue;
      }
      break;
    }

    if (hopError) {
      lastResult = hopError;
      if (attempt < maxRetries) continue;
      return lastResult;
    }

    if (upstream && upstream.status >= 500 && attempt < maxRetries) {
      lastResult = { upstream, finalUrl: currentUrl };
      continue;
    }

    return { upstream, finalUrl: currentUrl };
  }

  return lastResult;
}

async function handleImageProxy(request) {
  const reqUrl = new URL(request.url);
  const initialUrl = parseAllowlistedUrl(
    reqUrl.searchParams.get('url'),
    ALLOWED_IMAGE_HOST_SUFFIXES
  );
  if (!initialUrl) {
    return jsonResponse({ error: 'Invalid or disallowed image URL' }, 400, 0);
  }

  const { upstream, errorStatus, errorMessage } = await fetchWithSafeRedirects(
    initialUrl,
    ALLOWED_IMAGE_HOST_SUFFIXES,
    {
      method: 'GET',
      headers: {
        'User-Agent': 'TaffarusMediaProxy/1.0 (+https://taffarus.com)',
        Accept: 'image/avif,image/webp,image/apng,image/jpeg,image/png,*/*;q=0.8',
      },
    },
    8000
  );

  if (errorStatus) return jsonResponse({ error: errorMessage }, errorStatus, 0);
  if (!upstream || !upstream.ok) {
    return jsonResponse(
      { error: `Upstream returned HTTP ${upstream ? upstream.status : 502}` },
      upstream && upstream.status === 404 ? 404 : 502,
      0
    );
  }

  const contentType = (upstream.headers.get('content-type') || '').toLowerCase();
  if (!contentType.startsWith('image/') || contentType.includes('svg')) {
    return jsonResponse({ error: 'Upstream response is not a safe raster image' }, 415, 0);
  }

  const declaredLen = Number(upstream.headers.get('content-length') || 0);
  if (declaredLen > MAX_IMAGE_BYTES) {
    return jsonResponse({ error: 'Image exceeds maximum size limit' }, 413, 0);
  }

  const bytes = await upstream.arrayBuffer();
  if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_BYTES) {
    return jsonResponse({ error: 'Invalid image payload size' }, 413, 0);
  }

  return new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': contentType.split(';')[0].trim(),
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=2592000, stale-while-revalidate=86400',
      ...SECURITY_HEADERS,
      ...CORS_HEADERS,
    },
  });
}

async function handleMediaProxy(request, options = {}) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return jsonResponse({ error: 'Method not allowed' }, 405, 0);
  }

  const reqUrl = new URL(request.url);
  const initialUrl = parseAllowlistedUrl(
    reqUrl.searchParams.get('url'),
    ALLOWED_MEDIA_HOST_SUFFIXES
  );
  if (!initialUrl) {
    return jsonResponse({ error: 'Invalid or disallowed media URL' }, 400, 0);
  }

  const hostLower = initialUrl.hostname.toLowerCase();
  const isLiveRadio =
    Boolean(options.isLiveRadio) ||
    reqUrl.searchParams.get('live') === '1' ||
    hostLower.endsWith('qurango.net') ||
    hostLower.endsWith('radiojar.com') ||
    hostLower.endsWith('zeno.fm') ||
    hostLower.endsWith('quranradio.org');

  const upstreamHeaders = {
    'User-Agent': 'TaffarusAudioStream/1.0 (+https://taffarus.com)',
  };
  if (isLiveRadio) {
    upstreamHeaders['Icy-MetaData'] = '0';
    upstreamHeaders.Accept = 'audio/mpeg, audio/aac, audio/*;q=0.9, */*;q=0.5';
  } else {
    const rangeHeader = request.headers.get('range');
    if (rangeHeader && /^bytes=\d*-\d*$/i.test(rangeHeader.trim())) {
      upstreamHeaders.Range = rangeHeader.trim();
    }
  }

  const { upstream, errorStatus, errorMessage } = await fetchWithSafeRedirects(
    initialUrl,
    ALLOWED_MEDIA_HOST_SUFFIXES,
    {
      method: request.method,
      headers: upstreamHeaders,
    },
    8000,
    1
  );

  if (errorStatus) return jsonResponse({ error: errorMessage }, errorStatus, 0);
  if (!upstream || (!upstream.ok && upstream.status !== 206)) {
    return jsonResponse(
      { error: `Upstream media returned HTTP ${upstream ? upstream.status : 502}` },
      upstream && upstream.status === 404 ? 404 : 502,
      0
    );
  }

  const rawCt = (upstream.headers.get('content-type') || '').toLowerCase();
  const ct = rawCt || (isLiveRadio ? 'audio/mpeg' : 'application/octet-stream');
  const isSafeMedia =
    ct.startsWith('audio/') ||
    ct.startsWith('video/') ||
    ct.startsWith('application/pdf') ||
    ct.startsWith('application/octet-stream') ||
    ct.startsWith('binary/octet-stream') ||
    ct.includes('mpegurl') ||
    ct.includes('ogg') ||
    ct.includes('aac');

  if (!isSafeMedia) {
    return jsonResponse({ error: 'Unsupported media content type' }, 415, 0);
  }

  const normalizedCt =
    isLiveRadio && (ct.startsWith('application/octet-stream') || ct.startsWith('binary/octet-stream'))
      ? 'audio/mpeg'
      : ct.split(';')[0].trim();

  const respHeaders = new Headers({
    'Content-Type': normalizedCt,
    'Cache-Control': isLiveRadio ? 'no-store, no-cache, must-revalidate' : 'public, max-age=86400',
    'Cross-Origin-Resource-Policy': 'cross-origin',
    ...SECURITY_HEADERS,
    ...CORS_HEADERS,
  });

  if (!isLiveRadio) {
    const passthrough = ['content-length', 'content-range', 'accept-ranges', 'etag', 'last-modified'];
    for (const h of passthrough) {
      const v = upstream.headers.get(h);
      if (v) respHeaders.set(h, v);
    }
    if (!respHeaders.has('accept-ranges')) {
      respHeaders.set('accept-ranges', 'bytes');
    }
    if (reqUrl.searchParams.get('download') === '1') {
      const safeFile =
        String(reqUrl.searchParams.get('filename') || 'taffarus-audio.mp3')
          .replace(/[\r\n"\\/]+/g, '')
          .trim()
          .slice(0, 120) || 'taffarus-audio.mp3';
      respHeaders.set('Content-Disposition', `attachment; filename="${safeFile}"`);
    }
  }

  return new Response(request.method === 'HEAD' ? null : upstream.body, {
    status: upstream.status,
    headers: respHeaders,
  });
}

// ============================================================================
// Quran Surah & Reciter Detection Helpers (shared with lyricsEngine.js)
// ============================================================================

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

function edgeDetectSurah(title = '') {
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

function edgePickQuranReciterId(scholar = '', title = '') {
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

async function handlePatchDurationApi(request, env, trackId) {
  if (request.method !== 'PATCH') {
    return jsonResponse({ error: 'Method not allowed' }, 405, 0);
  }
  if (!UUID_REGEX.test(trackId)) {
    return jsonResponse({ error: 'Invalid track UUID' }, 400, 0);
  }
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400, 0);
  }
  const secs = Math.round(Number(body?.duration_seconds));
  if (!Number.isFinite(secs) || secs < 1 || secs > 86400) {
    return jsonResponse({ error: 'duration_seconds must be between 1 and 86400' }, 400, 0);
  }

  const sb = getSupabaseRestConfig(env);
  let persisted = false;
  try {
    if (env.SUPABASE_SERVICE_ROLE_KEY) {
      const r = await fetch(`${sb.url}/rest/v1/tracks?id=eq.${encodeURIComponent(trackId)}`, {
        method: 'PATCH',
        headers: {
          apikey: env.SUPABASE_SERVICE_ROLE_KEY,
          Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ duration_sec: secs }),
      });
      persisted = r.ok;
    } else {
      const r = await fetch(`${sb.url}/rest/v1/rpc/heal_track_duration`, {
        method: 'POST',
        headers: {
          apikey: sb.key,
          Authorization: `Bearer ${sb.key}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ p_track_id: trackId, p_duration_sec: secs }),
      });
      persisted = r.ok;
    }
  } catch {
    persisted = false;
  }

  return jsonResponse({ ok: true, track_id: trackId, duration_seconds: secs, persisted }, 200, 0);
}

function getSupabaseRestConfig(env) {
  const url = (env.SUPABASE_URL || 'https://nnfziizfwyicqfddckyk.supabase.co').replace(/\/+$/, '');
  const key =
    env.SUPABASE_ANON_KEY ||
    'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5uZnppaXpmd3lpY3FmZGRja3lrIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzOTg2MDcsImV4cCI6MjExMTk3NDYwN30.TULRK4Z_kQVaKJEQ-15wSEK8pKHiDcK0mrNSUBT2brg';
  return { url, key };
}

async function querySupabaseRest(env, tableAndQuery) {
  const { url, key } = getSupabaseRestConfig(env);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const res = await fetch(`${url}/rest/v1/${tableAndQuery}`, {
      headers: {
        apikey: key,
        Authorization: `Bearer ${key}`,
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

const ONBOARDING_LANG_META = {
  urdu: { code: 'Urdu', name: 'Urdu', nativeLabel: 'اردو', display: 'Urdu / اردو', color: '#14452F', order: 1 },
  arabic: { code: 'Arabic', name: 'Arabic', nativeLabel: 'العربية', display: 'Arabic / العربية', color: '#1A2B4C', order: 2 },
  english: { code: 'English', name: 'English', nativeLabel: 'English', display: 'English', color: '#222222', order: 3 },
  punjabi: { code: 'Punjabi', name: 'Punjabi', nativeLabel: 'پنجابی', display: 'Punjabi / پنجابی', color: '#4A1C24', order: 4 },
  persian: { code: 'Persian', name: 'Farsi', nativeLabel: 'فارسی', display: 'Farsi / فارسی', color: '#113B42', order: 5 },
  farsi: { code: 'Persian', name: 'Farsi', nativeLabel: 'فارسی', display: 'Farsi / فارسی', color: '#113B42', order: 5 },
  hindi: { code: 'Hindi', name: 'Hindi', nativeLabel: 'हिन्दी', display: 'Hindi / हिन्दी', color: '#252830', order: 6 },
  bengali: { code: 'Bengali', name: 'Bengali', nativeLabel: 'বাংলা', display: 'Bengali / বাংলা', color: '#1C3B2D', order: 7 },
  turkish: { code: 'Turkish', name: 'Turkish', nativeLabel: 'Türkçe', display: 'Turkish / Türkçe', color: '#3B2332', order: 8 },
};

async function handleOnboardingScholarsApi(request, env) {
  const reqUrl = new URL(request.url);
  const q = (reqUrl.searchParams.get('q') || '').trim().toLowerCase();
  const limit = Math.max(1, Math.min(parseInt(reqUrl.searchParams.get('limit') || '40', 10) || 40, 100));

  const reciters =
    (await querySupabaseRest(
      env,
      'public_verified_reciters?select=id,name,slug,bio,avatar_url,verified_badge,monthly_listeners_display&limit=400'
    )) || [];

  const filtered = reciters
    .filter(
      (r) =>
        r &&
        r.name &&
        r.name.trim().length > 3 &&
        !/^(?:greentech|test|unknown|admin|demo|sample)$|aamir\s+liaquat|amir\s+liaquat/i.test(
          `${r.name} ${r.slug || ''}`
        )
    )
    .filter((r) => !q || r.name.toLowerCase().includes(q) || (r.slug || '').toLowerCase().includes(q))
    .sort((a, b) => Number(Boolean(b.avatar_url)) - Number(Boolean(a.avatar_url)))
    .slice(0, limit);

  return jsonResponse({ scholars: filtered, total: filtered.length }, 200, 300);
}

async function handleOnboardingLanguagesApi(env) {
  const [books, tracks] = await Promise.all([
    querySupabaseRest(env, 'books?select=language&is_quarantined=eq.false&limit=3000'),
    querySupabaseRest(env, 'tracks?select=genre_tags&is_quarantined=eq.false&limit=1500'),
  ]);
  const counts = new Map();
  const bump = (v, n = 1) => {
    const meta = ONBOARDING_LANG_META[String(v || '').trim().toLowerCase()];
    if (meta) counts.set(meta.code, (counts.get(meta.code) || 0) + n);
  };
  for (const b of books || []) bump(b.language, 1);
  for (const t of tracks || []) {
    if (Array.isArray(t.genre_tags)) t.genre_tags.forEach((tag) => bump(tag, 1));
  }
  bump('arabic', 114);
  bump('urdu', 100);

  const items = [];
  const seen = new Set();
  for (const meta of Object.values(ONBOARDING_LANG_META)) {
    if (seen.has(meta.code)) continue;
    seen.add(meta.code);
    const count = counts.get(meta.code) || 0;
    if (count > 0) items.push({ ...meta, count });
  }
  items.sort((a, b) => a.order - b.order);
  return jsonResponse({ languages: items }, 200, 600);
}

async function handlePersonalizedFeedApi(request, env) {
  const reqUrl = new URL(request.url);
  const scholarIds = (reqUrl.searchParams.get('scholarIds') || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 30);
  const languages = (reqUrl.searchParams.get('languages') || '')
    .split(',')
    .map((s) => s.trim().replace(/[^a-zA-Z]/g, ''))
    .filter(Boolean)
    .slice(0, 10);

  const uuidIds = scholarIds.filter((id) => UUID_REGEX.test(id));
  const trackQuery =
    uuidIds.length > 0
      ? `public_verified_tracks?select=*&reciter_id=in.(${encodeURIComponent(uuidIds.join(','))})&order=is_featured.desc,created_at.desc&limit=40`
      : 'public_verified_tracks?select=*&order=is_featured.desc,created_at.desc&limit=24';
  const bookQuery =
    languages.length > 0
      ? `public_verified_books?select=*&language=in.(${languages.join(',')})&order=is_featured.desc,created_at.desc&limit=24`
      : 'public_verified_books?select=*&order=is_featured.desc,created_at.desc&limit=16';

  const [tracks, books] = await Promise.all([
    querySupabaseRest(env, trackQuery),
    querySupabaseRest(env, bookQuery),
  ]);

  return jsonResponse(
    {
      scholarIds,
      languages,
      pickedForYouTracks: Array.isArray(tracks) ? tracks : [],
      pickedForYouBooks: Array.isArray(books) ? books : [],
    },
    200,
    120
  );
}

function buildSitemapXml(urls) {
  const items = urls
    .map(
      (u) =>
        `  <url><loc>${escapeXml(u.loc)}</loc>${
          u.lastmod ? `<lastmod>${escapeXml(u.lastmod)}</lastmod>` : ''
        }<changefreq>${u.changefreq || 'weekly'}</changefreq><priority>${u.priority || '0.7'}</priority></url>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${items}\n</urlset>`;
}

async function handleSitemaps(pathname, env, hostname = '') {
  const isCreatorHost = hostname.startsWith('creator.') || hostname.startsWith('creators.');

  if (pathname === '/llms.txt') {
    const llmsBody = [
      '# Taffarus (تفرس)',
      '',
      '> 100% Free, Zero-Ads Ahl-us-Sunnah wal-Jama\'ah Islamic Audio, Quran Tilawat, Bayans, Vocals-Only Naats & Islamic Books platform.',
      '',
      '## Overview',
      `- Website: ${SITE_ORIGIN}`,
      '- Package ID: com.zainaxes.lawaih',
      '- Access: 100% free forever, zero ads, minimal aggregate analytics, offline-capable PWA & Android app.',
      '- Doctrinal Scope: Strictly mainstream Sunni (Ahl-us-Sunnah wal-Jama\'ah — Hanafi, Maliki, Shafi\'i, Hanbali, Ash\'ari, Maturidi, classical Tasawwuf). Vocals-only Naats & Nasheeds without instruments.',
      '',
      '## Canonical Sections',
      `- Quran Tilawat: ${SITE_ORIGIN}/quran`,
      `- Bayans & Lectures: ${SITE_ORIGIN}/bayans`,
      `- Vocals-Only Naats: ${SITE_ORIGIN}/naats`,
      `- Nasheeds & Qasidah: ${SITE_ORIGIN}/nasheeds`,
      `- 24/7 Haramain & Islamic Radios: ${SITE_ORIGIN}/radios`,
      `- Dua & Azkar: ${SITE_ORIGIN}/azkar`,
      `- Islamic Books (10,000+ Classical PDF Books): ${SITE_ORIGIN}/books`,
      '',
      '## Sitemaps',
      `- Index: ${SITE_ORIGIN}/sitemap.xml`,
      `- Static: ${SITE_ORIGIN}/sitemaps/static.xml`,
      `- Scholars: ${SITE_ORIGIN}/sitemaps/scholars.xml`,
      `- Tracks: ${SITE_ORIGIN}/sitemaps/tracks-1.xml`,
      `- Books: ${SITE_ORIGIN}/sitemaps/books-1.xml`,
      `- Books Shard 2: ${SITE_ORIGIN}/sitemaps/books-2.xml`,
    ].join('\n');
    return new Response(llmsBody, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        ...SECURITY_HEADERS,
      },
    });
  }

  if (pathname === '/robots.txt') {
    const body = isCreatorHost
      ? [
          'User-agent: *',
          'Allow: /',
          'Allow: /marketing/',
          'Allow: /get-started',
          'Allow: /access',
          'Allow: /publishing',
          'Allow: /guide',
          'Allow: /support',
          'Disallow: /dashboard',
          'Disallow: /admin',
          'Disallow: /login',
          'Disallow: /onboarding',
          'Disallow: /upload',
          'Disallow: /content',
          'Disallow: /profile',
          'Disallow: /api/',
          '',
          'Sitemap: https://creator.taffarus.com/sitemap.xml',
          '',
        ].join('\n')
      : [
        'User-agent: *',
        'Allow: /',
        'Allow: /explore',
        'Allow: /clips',
        'Allow: /books',
        'Allow: /book/',
        'Allow: /scholars',
        'Allow: /scholar/',
        'Allow: /quran',
        'Allow: /naats',
        'Allow: /bayans',
        'Allow: /azkar',
        'Allow: /nasheeds',
        'Allow: /radios',
        'Allow: /track/',
        'Allow: /about',
        'Allow: /privacy',
        'Allow: /terms',
        'Allow: /dmca',
        'Allow: /contact',
        'Disallow: /library',
        'Disallow: /liked',
        'Disallow: /offline',
        'Disallow: /settings',
        'Disallow: /search',
        'Disallow: /collection/tracks',
        'Disallow: /collection/playlists',
        'Disallow: /collection/books',
        'Disallow: /api/',
        '',
        `Sitemap: ${SITE_ORIGIN}/sitemap.xml`,
        '',
      ].join('\n');
    return new Response(body, {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        ...SECURITY_HEADERS,
      },
    });
  }

  if (pathname === '/sitemap.xml') {
    const today = new Date().toISOString().slice(0, 10);
    if (isCreatorHost) {
      const creatorOrigin = 'https://creator.taffarus.com';
      const creatorPages = [
        { path: '/', changefreq: 'weekly', priority: '1.0' },
        { path: '/marketing/events/', changefreq: 'weekly', priority: '0.9' },
        { path: '/marketing/about-us/', changefreq: 'monthly', priority: '0.85' },
        { path: '/marketing/legal-notice/', changefreq: 'monthly', priority: '0.5' },
        { path: '/get-started', changefreq: 'monthly', priority: '0.8' },
        { path: '/access', changefreq: 'monthly', priority: '0.8' },
        { path: '/publishing', changefreq: 'monthly', priority: '0.75' },
        { path: '/guide', changefreq: 'monthly', priority: '0.75' },
        { path: '/support', changefreq: 'monthly', priority: '0.65' },
      ];
      const xml = buildSitemapXml(
        creatorPages.map((p) => ({
          loc: `${creatorOrigin}${p.path}`,
          lastmod: today,
          changefreq: p.changefreq,
          priority: p.priority,
        }))
      );
      return new Response(xml, {
        status: 200,
        headers: {
          'Content-Type': 'application/xml; charset=utf-8',
          'Cache-Control': 'public, max-age=3600',
          ...SECURITY_HEADERS,
        },
      });
    }
    const xml = `<?xml version="1.0" encoding="UTF-8"?>
<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <sitemap><loc>${SITE_ORIGIN}/sitemaps/static.xml</loc><lastmod>${today}</lastmod></sitemap>
  <sitemap><loc>${SITE_ORIGIN}/sitemaps/scholars.xml</loc><lastmod>${today}</lastmod></sitemap>
  <sitemap><loc>${SITE_ORIGIN}/sitemaps/tracks-1.xml</loc><lastmod>${today}</lastmod></sitemap>
  <sitemap><loc>${SITE_ORIGIN}/sitemaps/books-1.xml</loc><lastmod>${today}</lastmod></sitemap>
</sitemapindex>`;
    return new Response(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        ...SECURITY_HEADERS,
      },
    });
  }

  if (pathname === '/sitemaps/static.xml') {
    const staticPaths = [
      '/',
      '/quran',
      '/bayans',
      '/naats',
      '/nasheeds',
      '/radios',
      '/azkar',
      '/books',
      '/scholars',
      '/explore',
      '/explore/charts',
      '/clips',
      '/download',
      '/about',
      '/privacy',
      '/terms',
      '/dmca',
      '/contact',
    ];
    const xml = buildSitemapXml(
      staticPaths.map((p) => ({
        loc: `${SITE_ORIGIN}${p}`,
        changefreq: p === '/' ? 'daily' : 'weekly',
        priority: p === '/' ? '1.0' : '0.85',
      }))
    );
    return new Response(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        ...SECURITY_HEADERS,
      },
    });
  }

  if (pathname === '/sitemaps/scholars.xml') {
    const rows = (await querySupabaseRest(env, 'public_verified_reciters?select=slug&limit=1000')) || [];
    const xml = buildSitemapXml(
      rows
        .filter((r) => isCleanScholarSlug(r.slug))
        .map((r) => ({
          loc: `${SITE_ORIGIN}/scholar/${encodeURIComponent(r.slug)}`,
          changefreq: 'weekly',
          priority: '0.8',
        }))
    );
    return new Response(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        ...SECURITY_HEADERS,
      },
    });
  }

  if (pathname === '/sitemaps/books.xml') {
    const rows = (await querySupabaseRest(env, 'public_verified_books?select=id&limit=5000')) || [];
    const xml = buildSitemapXml(
      rows
        .filter((b) => b.id)
        .map((b) => ({
          loc: `${SITE_ORIGIN}/book/${encodeURIComponent(b.id)}`,
          changefreq: 'monthly',
          priority: '0.75',
        }))
    );
    return new Response(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        ...SECURITY_HEADERS,
      },
    });
  }

  if (pathname === '/sitemaps/tracks.xml') {
    const rows = (await querySupabaseRest(env, 'public_verified_tracks?select=id&order=is_featured.desc&limit=5000')) || [];
    const xml = buildSitemapXml(
      rows
        .filter((t) => t.id)
        .map((t) => ({
          loc: `${SITE_ORIGIN}/track/${encodeURIComponent(t.id)}`,
          changefreq: 'monthly',
          priority: '0.7',
        }))
    );
    return new Response(xml, {
      status: 200,
      headers: {
        'Content-Type': 'application/xml; charset=utf-8',
        'Cache-Control': 'public, max-age=3600',
        ...SECURITY_HEADERS,
      },
    });
  }

  return null;
}

async function resolveRouteSeo(pathname, env, searchParams = null) {
  const cleanPath = pathname.replace(/\/+$/, '') || '/';
  const canonical = `${SITE_ORIGIN}${cleanPath === '/' ? '/' : cleanPath}`;
  const defaultImage = `${SITE_ORIGIN}/og-image.png`;
  const defaultMeta = {
    status: 200,
    title: 'Taffarus — Free Ahl-us-Sunnah Audio, Quran & Books',
    description:
      '100% Free, Zero-Ads Ahl-us-Sunnah wal-Jamaah Islamic Audio, Quran Tilawat, Bayans, Naats, and Islamic Books platform.',
    canonical,
    image: defaultImage,
    noindex: false,
    jsonLd: {
      '@context': 'https://schema.org',
      '@graph': [
        {
          '@type': 'WebSite',
          name: 'Taffarus',
          url: SITE_ORIGIN,
          potentialAction: {
            '@type': 'SearchAction',
            target: `${SITE_ORIGIN}/search?q={search_term_string}`,
            'query-input': 'required name=search_term_string',
          },
        },
        {
          '@type': 'Organization',
          name: 'Taffarus',
          url: SITE_ORIGIN,
          logo: `${SITE_ORIGIN}/pwa-512x512.png`,
        },
        ...(cleanPath === '/'
          ? [
              {
                '@type': 'FAQPage',
                mainEntity: [
                  {
                    '@type': 'Question',
                    name: 'Is Taffarus completely free and ad-free?',
                    acceptedAnswer: {
                      '@type': 'Answer',
                      text: 'Yes. Taffarus is 100% free with zero advertisements and supports offline downloads for Quran Tilawat, Bayans, Naats, and classical Sunni PDF books.',
                    },
                  },
                  {
                    '@type': 'Question',
                    name: 'What Islamic content is verified on Taffarus?',
                    acceptedAnswer: {
                      '@type': 'Answer',
                      text: 'Taffarus exclusively curates authentic mainstream Ahl-us-Sunnah wal-Jamaah Quran recitations, lectures, vocals-only Naats without musical instruments, 24/7 Haramain live streams, and over 10,000 classical Sunni books.',
                    },
                  },
                ],
              },
            ]
          : []),
      ],
    },
  };

  const LEGAL_SEO_META = {
    '/about': {
      title: 'About Taffarus — ZainAxes',
      description: 'Taffarus by ZainAxes (Zain Ul Abidin) — free, ad-free Ahl-us-Sunnah Islamic audio and classical books.',
    },
    '/privacy': {
      title: 'Privacy Policy — Taffarus',
      description: 'Privacy Policy for Taffarus: no account required, local device storage, zero ads.',
    },
    '/privacy-policy': {
      title: 'Privacy Policy — Taffarus',
      description: 'Privacy Policy for Taffarus: no account required, local device storage, zero ads.',
    },
    '/terms': {
      title: 'Terms & Conditions — Taffarus',
      description: 'Terms & Conditions for Taffarus. All licenses belong to respective owners; no third-party media is hosted.',
    },
    '/terms-and-conditions': {
      title: 'Terms & Conditions — Taffarus',
      description: 'Terms & Conditions for Taffarus. All licenses belong to respective owners; no third-party media is hosted.',
    },
    '/dmca': {
      title: 'Copyright, Licensing & Removal — Taffarus',
      description: 'Copyright notices and content removal requests for Taffarus via report@zainaxes.com.',
    },
    '/copyright': {
      title: 'Copyright, Licensing & Removal — Taffarus',
      description: 'Copyright notices and content removal requests for Taffarus via report@zainaxes.com.',
    },
    '/contact': {
      title: 'Contact — Taffarus (ZainAxes)',
      description: 'Contact ZainAxes at contact@zainaxes.com or report content to report@zainaxes.com.',
    },
  };

  if (LEGAL_SEO_META[cleanPath]) {
    return {
      ...defaultMeta,
      status: 200,
      title: LEGAL_SEO_META[cleanPath].title,
      description: LEGAL_SEO_META[cleanPath].description,
    };
  }

  if (cleanPath === '/settings') {
    return {
      ...defaultMeta,
      status: 200,
      title: 'Settings · Taffarus',
      description: 'Manage Taffarus playback preferences, audio quality, account sync, and offline storage.',
      noindex: true,
    };
  }

  if (cleanPath === '/' || cleanPath === '/library' || cleanPath === '/offline' || cleanPath === '/search') {
    return {
      ...defaultMeta,
      noindex: cleanPath === '/search' || cleanPath === '/library' || cleanPath === '/offline',
    };
  }

  const firstSeg = cleanPath.slice(1).split('/')[0];
  if (CATEGORY_SEO_META[firstSeg] && cleanPath === `/${firstSeg}`) {
    return {
      ...defaultMeta,
      title: CATEGORY_SEO_META[firstSeg].title,
      description: CATEGORY_SEO_META[firstSeg].description,
    };
  }

  const toSocialImage = (rawUrl) => {
    if (!rawUrl || typeof rawUrl !== 'string') return defaultImage;
    if (!parseAllowlistedUrl(rawUrl, ALLOWED_IMAGE_HOST_SUFFIXES)) return defaultImage;
    return `${SITE_ORIGIN}/api/img?url=${encodeURIComponent(rawUrl)}`;
  };

  if (cleanPath.startsWith('/scholar/')) {
    const slug = decodeURIComponent(cleanPath.slice('/scholar/'.length));
    const rows = await querySupabaseRest(
      env,
      `public_verified_reciters?select=name,slug,bio,avatar_url&slug=eq.${encodeURIComponent(slug)}&limit=1`
    );
    if (Array.isArray(rows) && rows.length === 0) {
      return {
        ...defaultMeta,
        status: 404,
        title: 'Scholar Not Found — Taffarus',
        noindex: true,
      };
    }
    const rec = rows && rows[0];
    if (rec) {
      const img = toSocialImage(rec.avatar_url);
      return {
        ...defaultMeta,
        title: `${rec.name} — Verified Ahl-us-Sunnah Scholar | Taffarus`,
        description: rec.bio || `Listen to verified Quran recitations, bayans, and lectures by ${rec.name} free on Taffarus.`,
        image: img,
        jsonLd: {
          '@context': 'https://schema.org',
          '@type': 'Person',
          name: rec.name,
          url: canonical,
          image: img,
          description: rec.bio || undefined,
        },
      };
    }
  }

  if (cleanPath.startsWith('/book/')) {
    const id = decodeURIComponent(cleanPath.slice('/book/'.length));
    if (UUID_REGEX.test(id)) {
      const rows = await querySupabaseRest(
        env,
        `public_verified_books?select=id,title,author_name,language,category,description,page_count,cover_url&id=eq.${encodeURIComponent(id)}&limit=1`
      );
      if (Array.isArray(rows) && rows.length === 0) {
        return {
          ...defaultMeta,
          status: 404,
          title: 'Book Not Found — Taffarus',
          noindex: true,
        };
      }
      const book = rows && rows[0];
      if (book) {
        const img = toSocialImage(book.cover_url);
        return {
          ...defaultMeta,
          title: `${book.title} by ${book.author_name || 'Classical Scholar'} · Taffarus Books`,
          description:
            book.description ||
            `Read and download ${book.title} (${book.language || 'Urdu'}) free in the Taffarus Books PDF reader.`,
          image: img,
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'Book',
            name: book.title,
            image: img,
            inLanguage: book.language || 'Urdu',
            numberOfPages: book.page_count || undefined,
            author: book.author_name
              ? { '@type': 'Person', name: book.author_name }
              : undefined,
            url: canonical,
          },
        };
      }
    }
  }

  if (cleanPath === '/clips' || cleanPath === '/lamhat' || cleanPath.startsWith('/clips/') || cleanPath.startsWith('/lamhat/')) {
    const seg = cleanPath.replace(/^\/(?:clips|lamhat)\/?/, '');
    const queryClipId = searchParams ? searchParams.get('clip') || '' : '';
    const clipId = decodeURIComponent(seg || queryClipId || '').trim();
    if (UUID_REGEX.test(clipId)) {
      let rows = await querySupabaseRest(
        env,
        `public_verified_tracks?select=id,title,reciter_name,category_name,category_slug,duration_sec,cover_url,reciter_avatar_url,video_poster_url,clip_source,media_type&id=eq.${encodeURIComponent(clipId)}&limit=1`
      );
      if (!Array.isArray(rows)) {
        rows = await querySupabaseRest(
          env,
          `public_verified_tracks?select=id,title,reciter_name,category_name,category_slug,duration_sec,cover_url,reciter_avatar_url&id=eq.${encodeURIComponent(clipId)}&limit=1`
        );
      }
      const tr = Array.isArray(rows) ? rows[0] : null;
      if (tr) {
        const img = toSocialImage(tr.video_poster_url || tr.cover_url || tr.reciter_avatar_url);
        const creatorName = tr.reciter_name || 'Taffarus';
        const isNativeVideo = tr.clip_source === 'native_clip' || tr.media_type === 'video';
        const desc = `Watch & listen to ${tr.title} by ${creatorName} (${tr.category_name || 'Taffarus Clips'}) — 100% free and ad-free on Taffarus.`;
        return {
          ...defaultMeta,
          title: `${tr.title} — ${creatorName} | Taffarus Clips`.replace(/\s+/g, ' ').trim(),
          description: desc.replace(/\s+/g, ' ').trim(),
          canonical: `${SITE_ORIGIN}/clips/${encodeURIComponent(tr.id)}`,
          image: img,
          ogType: isNativeVideo ? 'video.other' : 'music.song',
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': isNativeVideo ? 'VideoObject' : 'AudioObject',
            name: tr.title,
            description: desc,
            thumbnailUrl: img,
            url: `${SITE_ORIGIN}/clips/${encodeURIComponent(tr.id)}`,
            byArtist: tr.reciter_name ? { '@type': 'Person', name: tr.reciter_name } : undefined,
          },
        };
      }
    }
    return {
      ...defaultMeta,
      title: 'Taffarus Clips — Short Islamic Reflections',
      description: 'Watch and share vertical 9:16 Quran Tilawat, Naat Sharif, and Bayan reflection clips on Taffarus — 100% free and ad-free.',
      canonical: `${SITE_ORIGIN}/clips`,
    };
  }

  if (cleanPath.startsWith('/track/') || cleanPath.startsWith('/t/')) {
    const prefix = cleanPath.startsWith('/t/') ? '/t/' : '/track/';
    const id = decodeURIComponent(cleanPath.slice(prefix.length));
    const rawT = searchParams ? Number.parseInt(searchParams.get('t') || '0', 10) : 0;
    const startSec = Number.isFinite(rawT) && rawT > 0 ? rawT : 0;
    const isClip = searchParams ? searchParams.get('clip') === '1' : false;
    if (UUID_REGEX.test(id)) {
      const rows = await querySupabaseRest(
        env,
        `public_verified_tracks?select=id,title,reciter_name,category_name,duration_sec,cover_url,reciter_avatar_url&id=eq.${encodeURIComponent(id)}&limit=1`
      );
      if (Array.isArray(rows) && rows.length === 0) {
        return {
          ...defaultMeta,
          status: 404,
          title: 'Track Not Found — Taffarus',
          noindex: true,
        };
      }
      const tr = rows && rows[0];
      if (tr) {
        const img = toSocialImage(tr.cover_url || tr.reciter_avatar_url);
        const mins = Math.floor(startSec / 60);
        const secs = String(startSec % 60).padStart(2, '0');
        const tsLabel = startSec > 0 ? ` (${mins}:${secs})` : '';
        return {
          ...defaultMeta,
          title: `${tr.title}${tsLabel} — ${tr.reciter_name || 'Taffarus'} | Free Audio`,
          description: isClip
            ? `Tap to hear this ${startSec > 0 ? `${mins}:${secs} ` : ''}reflection highlight from ${tr.title} by ${tr.reciter_name || 'Taffarus'} — 100% free and ad-free on Taffarus.`
            : `Listen free to ${tr.title} by ${tr.reciter_name || 'Taffarus'} (${tr.category_name || 'Islamic Audio'}) with zero ads.`,
          image: img,
          jsonLd: {
            '@context': 'https://schema.org',
            '@type': 'AudioObject',
            name: tr.title,
            thumbnailUrl: img,
            url: canonical,
            byArtist: tr.reciter_name
              ? { '@type': 'Person', name: tr.reciter_name }
              : undefined,
          },
        };
      }
    }
  }

  if (cleanPath === '/halqah' || cleanPath.startsWith('/halqah/')) {
    return {
      ...defaultMeta,
      title: 'Taffarus Halqah — Live Synced Listening Room',
      description: 'Join a live synchronized Quran, Bayan, or Naat listening circle with friends and family — 100% free and ad-free on Taffarus.',
      noindex: true,
    };
  }

  if (cleanPath === '/blend' || cleanPath.startsWith('/blend/')) {
    return {
      ...defaultMeta,
      title: 'Taffarus Blend — Shared Spiritual Taste Mix',
      description: 'Fuse your favorite Sunni Qaris, scholars, and Naat Khawans into a shared 50/50 Taffarus Blend playlist.',
      noindex: true,
    };
  }

  if (cleanPath === '/recap' || cleanPath.startsWith('/recap/')) {
    return {
      ...defaultMeta,
      title: 'Taffarus Reflection Recap — Your Listening Journey',
      description: 'Explore your Monthly, Ramadan, and Annual Quran, Bayan, and Naat listening recap on Taffarus.',
      noindex: true,
    };
  }

  if (cleanPath === '/studio') {
    return {
      ...defaultMeta,
      title: 'Taffarus Scholar & Creator Studio — Algorithmic Health & Clips',
      description: 'Transparent algorithmic distribution tiers, rewind heatmaps, and one-tap Lamhat clip publishing for verified Ahl-us-Sunnah scholars.',
      noindex: true,
    };
  }

  if (cleanPath === '/import') {
    return {
      ...defaultMeta,
      title: 'Import from Spotify & YouTube · Taffarus',
      description: 'Migrate your playlists or favorite Sunni Qaris and scholars into Taffarus in 15 seconds — no login required.',
      noindex: true,
    };
  }

  if (cleanPath === '/explore') {
    return {
      ...defaultMeta,
      title: 'Explore — New Releases, Charts & Spiritual Moods | Taffarus',
      description: 'Discover new verified Sunni releases, Global & country listening charts, and curated moods & occasions on Taffarus — 100% free and ad-free.',
    };
  }

  if (cleanPath === '/explore/new-releases') {
    return {
      ...defaultMeta,
      title: 'New Releases — Albums, Series, Mushafs & Books | Taffarus',
      description: 'Browse the latest verified Quran Mushafs, Bayan lecture series, Naat releases, and Islamic Books added to Taffarus.',
    };
  }

  if (cleanPath === '/explore/charts') {
    return {
      ...defaultMeta,
      title: 'Charts — Daily, Weekly & Monthly Top Tracks & Creators | Taffarus',
      description: 'Explore Global and country-specific Top 100 Quran, Naat, and Bayan charts alongside top verified Qaris and Scholars.',
    };
  }

  if (cleanPath === '/explore/moods' || cleanPath.startsWith('/explore/moods/')) {
    const slug = cleanPath.startsWith('/explore/moods/')
      ? decodeURIComponent(cleanPath.slice('/explore/moods/'.length))
      : '';
    const label = slug ? slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()) : 'Moods & Genres';
    return {
      ...defaultMeta,
      title: `${label} — Explore | Taffarus`,
      description: `Listen to verified Ahl-us-Sunnah Quran tilawat, Naat Sharif, and Bayans curated for ${label} on Taffarus.`,
    };
  }

  if (cleanPath.startsWith('/release/')) {
    const slug = decodeURIComponent(cleanPath.slice('/release/'.length));
    const label = slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      ...defaultMeta,
      title: `${label} — Official Release | Taffarus`,
      description: `Stream ${label} free and ad-free on Taffarus.`,
    };
  }

  if (cleanPath.startsWith('/creator/')) {
    const slug = decodeURIComponent(cleanPath.slice('/creator/'.length));
    const label = slug.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
    return {
      ...defaultMeta,
      title: `${label} — Verified Creator | Taffarus`,
      description: `Explore verified recordings, albums, and collections by ${label} on Taffarus.`,
    };
  }

  return defaultMeta;
}

const WORKER_KNOWN_NON_SSR_EXACT = new Set([
  '/listen',
  '/player',
  '/clips',
  '/lamhat',
  '/about-us',
  '/events',
  '/legal-notice',
  '/library',
  '/liked',
  '/offline',
  '/search',
  '/settings',
  '/import',
  '/halqah',
  '/blend',
  '/recap',
  '/studio',
  '/upload',
  '/profile',
  '/collection',
  '/courses',
  '/tadabbur',
  '/masail',
  '/auth/mobile-return',
  '/creators',
]);

const WORKER_KNOWN_NON_SSR_PREFIXES = [
  '/clips/',
  '/lamhat/',
  '/t/',
  '/release/',
  '/creator/',
  '/creators/',
  '/collection/',
  '/playlist/',
  '/embed/track/',
  '/u/',
  '/halqah/',
  '/blend/',
  '/recap/',
  '/tadabbur/',
  '/masail/',
  '/books/',
];

const WORKER_NOINDEX_EXACT = new Set([
  '/library',
  '/liked',
  '/offline',
  '/search',
  '/settings',
  '/import',
  '/halqah',
  '/blend',
  '/recap',
  '/studio',
  '/upload',
  '/profile',
  '/collection',
  '/auth/mobile-return',
  '/creators',
]);

const WORKER_NOINDEX_PREFIXES = [
  '/t/',
  '/halqah/',
  '/blend/',
  '/recap/',
  '/collection/',
  '/u/',
  '/embed/',
  '/creators/',
];

const CREATOR_STUDIO_PREFIXES = [
  '/login',
  '/onboarding',
  '/dashboard',
  '/upload',
  '/content',
  '/profile',
  '/admin',
];

function isKnownWorkerSpaPath(cleanPath) {
  if (WORKER_KNOWN_NON_SSR_EXACT.has(cleanPath)) return true;
  return WORKER_KNOWN_NON_SSR_PREFIXES.some((p) => cleanPath.startsWith(p));
}

function isNoIndexWorkerPath(cleanPath) {
  if (WORKER_NOINDEX_EXACT.has(cleanPath)) return true;
  return WORKER_NOINDEX_PREFIXES.some((p) => cleanPath.startsWith(p));
}

function injectSeoIntoHtml(html, seo) {
  return injectSeoHtml(html, seo);
}

function normalizeBookStem(s) {
  return String(s || '')
    .replace(/\.pdf$/i, '')
    .replace(/_text$/i, '')
    .replace(/_jp2\.zip$/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function baseNameOnly(p) {
  const s = String(p || '');
  const idx = s.lastIndexOf('/');
  return idx >= 0 ? s.slice(idx + 1) : s;
}

async function handleBookCoverApi(request, ctx) {
  const reqUrl = new URL(request.url);
  const pdfUrl = (reqUrl.searchParams.get('pdf') || '').trim();
  if (!pdfUrl || pdfUrl.length > 2048 || !/^https?:\/\//i.test(pdfUrl)) {
    return jsonResponse({ error: 'Invalid pdf parameter' }, 400, 0);
  }

  const cache = typeof caches !== 'undefined' ? caches.default : null;
  const cacheKey = new Request(reqUrl.toString(), { method: 'GET' });
  if (cache) {
    const hit = await cache.match(cacheKey);
    if (hit) return hit;
  }

  let coverUrl = null;
  const hfMatch = pdfUrl.match(
    /^https?:\/\/huggingface\.co\/datasets\/ieasybooks-org\/waqfeya-library\/resolve\/main\/(.+)\/[^/]+$/i
  );
  if (hfMatch) {
    const treeRes = await fetch(
      `https://huggingface.co/api/datasets/ieasybooks-org/waqfeya-library/tree/main/${hfMatch[1]}`,
      { headers: { 'User-Agent': 'TaffarusBookCover/1.0 (+https://taffarus.com)' } }
    );
    if (treeRes.ok) {
      const items = await treeRes.json();
      const img = Array.isArray(items)
        ? items.find((x) => x && typeof x.path === 'string' && /\.(jpg|jpeg|png|webp)$/i.test(x.path))
        : null;
      if (img) {
        const encodedPath = img.path.split('/').map(encodeURIComponent).join('/');
        coverUrl = `https://huggingface.co/datasets/ieasybooks-org/waqfeya-library/resolve/main/${encodedPath}`;
      }
    }
  } else {
    const archMatch = pdfUrl.match(
      /^https?:\/\/(?:www\.)?archive\.org\/(?:download|details)\/([^/?#]+)(?:\/(.+))?$/i
    );
    if (archMatch) {
      const item = archMatch[1];
      let decodedFile = archMatch[2] || '';
      try {
        decodedFile = decodeURIComponent(decodedFile);
      } catch {}
      const metaRes = await fetch(`https://archive.org/metadata/${encodeURIComponent(item)}`);
      if (metaRes.ok) {
        const meta = await metaRes.json();
        const server = meta.d1 || meta.server || meta.d2;
        const dir = meta.dir;
        const files = Array.isArray(meta.files) ? meta.files : [];
        const pdfCount = files.filter((f) => f && /\.pdf$/i.test(f.name)).length;
        if (pdfCount <= 1) {
          coverUrl = `https://archive.org/services/img/${encodeURIComponent(item)}`;
        } else if (server && dir && decodedFile) {
          const targetKey = normalizeBookStem(decodedFile);
          const targetBase = normalizeBookStem(baseNameOnly(decodedFile));
          for (const f of files) {
            if (!f || !f.name || !/_jp2\.zip$/i.test(f.name)) continue;
            const stem = f.name.replace(/_jp2\.zip$/i, '');
            if (normalizeBookStem(stem) === targetKey || normalizeBookStem(baseNameOnly(stem)) === targetBase) {
              const leaf = baseNameOnly(stem);
              const prefix = stem.includes('/') ? stem.slice(0, stem.lastIndexOf('/') + 1) : '';
              const innerFile = `${prefix}${leaf}_jp2/${leaf}_0000.jp2`;
              coverUrl = `https://${server}/BookReader/BookReaderImages.php?zip=${encodeURIComponent(
                `${dir}/${f.name}`
              )}&file=${encodeURIComponent(innerFile)}&id=${encodeURIComponent(item)}&scale=4&rotate=0`;
              break;
            }
          }
        }
      }
    }
  }

  if (!coverUrl) {
    return jsonResponse({ error: 'No hosted cover found' }, 404, 3600);
  }

  const imgRes = await fetch(coverUrl, {
    redirect: 'follow',
    headers: {
      'User-Agent': 'TaffarusBookCover/1.0 (+https://taffarus.com)',
      Accept: 'image/avif,image/webp,image/jpeg,image/png,*/*;q=0.8',
    },
  });
  if (!imgRes.ok) return jsonResponse({ error: 'Book cover unavailable' }, 404, 600);
  const ct = (imgRes.headers.get('content-type') || 'image/jpeg').toLowerCase();
  if (!ct.startsWith('image/') || ct.includes('svg')) {
    return jsonResponse({ error: 'Invalid cover format' }, 415, 600);
  }
  const bytes = await imgRes.arrayBuffer();
  const response = new Response(bytes, {
    status: 200,
    headers: {
      'Content-Type': ct.split(';')[0].trim(),
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'public, max-age=2592000, immutable',
      ...SECURITY_HEADERS,
      ...CORS_HEADERS,
    },
  });
  if (cache && ctx && ctx.waitUntil) {
    ctx.waitUntil(cache.put(cacheKey, response.clone()));
  }
  return response;
}

async function handleOtaManifestApi(request, env) {
  const reqUrl = new URL(request.url);
  const platform = (request.headers.get('expo-platform') || reqUrl.searchParams.get('platform') || 'android').toLowerCase();
  const runtimeVersion = request.headers.get('expo-runtime-version') || reqUrl.searchParams.get('runtime-version') || '1.0.0';
  const currentUpdateId = request.headers.get('expo-current-update-id') || '';

  const assetRes = await env.ASSETS.fetch(new Request(`${reqUrl.origin}/ota/${platform}-manifest.json`));
  if (!assetRes || !assetRes.ok) {
    return new Response(null, {
      status: 204,
      headers: { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'no-store', ...CORS_HEADERS },
    });
  }
  const manifest = await assetRes.json();
  if (!manifest || !manifest.id || manifest.runtimeVersion !== runtimeVersion) {
    return new Response(null, {
      status: 204,
      headers: { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'no-store', ...CORS_HEADERS },
    });
  }
  const absolutize = (u) => (typeof u === 'string' && u.startsWith('/') ? `${reqUrl.origin}${u}` : u);
  const resolved = {
    ...manifest,
    launchAsset: manifest.launchAsset ? { ...manifest.launchAsset, url: absolutize(manifest.launchAsset.url) } : manifest.launchAsset,
    assets: Array.isArray(manifest.assets) ? manifest.assets.map((a) => ({ ...a, url: absolutize(a.url) })) : [],
  };
  const accept = (request.headers.get('accept') || '').toLowerCase();
  const boundary = 'lawaih-ota-boundary';
  if (currentUpdateId && currentUpdateId === resolved.id) {
    if (accept.includes('multipart/mixed')) {
      const body = `--${boundary}\r\nContent-Disposition: form-data; name="directive"\r\nContent-Type: application/json; charset=utf-8\r\n\r\n{"type":"noUpdateAvailable"}\r\n--${boundary}--\r\n`;
      return new Response(body, {
        status: 200,
        headers: { 'Content-Type': `multipart/mixed; boundary=${boundary}`, 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'no-store', ...CORS_HEADERS },
      });
    }
    return new Response(null, { status: 204, headers: { 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'no-store', ...CORS_HEADERS } });
  }
  const manifestJson = JSON.stringify(resolved);
  if (accept.includes('multipart/mixed')) {
    const body = `--${boundary}\r\nContent-Disposition: form-data; name="manifest"\r\nContent-Type: application/json; charset=utf-8\r\n\r\n${manifestJson}\r\n--${boundary}--\r\n`;
    return new Response(body, {
      status: 200,
      headers: { 'Content-Type': `multipart/mixed; boundary=${boundary}`, 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'no-store', ...CORS_HEADERS },
    });
  }
  return new Response(manifestJson, {
    status: 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'no-store', ...CORS_HEADERS },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const { pathname } = url;
    const isApiRoute = pathname === '/api' || pathname.startsWith('/api/');

    // Phase 3: Standalone Tadabbur Edge Knowledge Engine (/api/tadabbur/*)
    // Mounted before generic CORS so strict TADABBUR_ALLOWED_ORIGINS rules stay intact.
    if (pathname === '/api/tadabbur' || pathname.startsWith('/api/tadabbur/')) {
      if (
        request.method === 'POST' &&
        (pathname === '/api/tadabbur/masail/search' ||
          pathname === '/api/tadabbur/hadith/search' ||
          pathname === '/api/tadabbur/hadith/translations/search')
      ) {
        const rl = checkRateLimit(request, { bucket: 'tadabbur_search', maxRequests: 60, windowMs: 60_000 });
        if (rl && !rl.allowed) {
          const headers = new Headers(rl.response.headers);
          Object.entries(buildTadabburCorsHeaders(request, env)).forEach(([k, v]) => headers.set(k, v));
          return new Response(rl.response.body, { status: rl.response.status, headers });
        }
      }
      const tadabburRes = await handleTadabburWorkerRequest(request, env);
      if (tadabburRes) {
        return tadabburRes;
      }
    }

    if (pathname === '/api/identify/audio') {
      return handleIdentifyAudioApi(request, env);
    }

    if (request.method === 'OPTIONS') {
      if (
        pathname.startsWith('/api/v1/') ||
        pathname === '/api/search/voice' ||
        pathname === '/api/reports' ||
        pathname === '/api/studio/diagnostics'
      ) {
        return handleV1Preflight(request);
      }
      if (
        pathname.startsWith('/r2/') ||
        pathname.startsWith('/clips-bg/') ||
        pathname.startsWith('/portraits/')
      ) {
        return new Response(null, {
          status: 204,
          headers: {
            ...CORS_HEADERS,
            'Access-Control-Allow-Origin': '*',
            'Cross-Origin-Resource-Policy': 'cross-origin',
            'Access-Control-Max-Age': '86400',
          },
        });
      }
      return handleCorsPreflight(request);
    }

    let rateLimitHeaders = null;
    if (isApiRoute) {
      let rl = null;
      if (pathname === '/api/search') {
        rl = checkRateLimit(request, { bucket: 'search', maxRequests: 60, windowMs: 60_000 });
      } else if (pathname === '/api/events/batch') {
        rl = checkRateLimit(request, { bucket: 'events_batch', maxRequests: 120, windowMs: 60_000 });
      } else if (pathname.startsWith('/api/lyrics/')) {
        rl = checkRateLimit(request, { bucket: 'lyrics', maxRequests: 60, windowMs: 60_000 });
      } else if (pathname.startsWith('/api/stream/') || pathname.startsWith('/api/v1/stream/')) {
        if (!request.headers.get('range')) {
          rl = checkRateLimit(request, { bucket: 'stream', maxRequests: 300, windowMs: 60_000 });
        }
      }
      if (rl && !rl.allowed) {
        return withCors(request, rl.response);
      }
      if (rl?.headers) {
        rateLimitHeaders = rl.headers;
      }
    }

    try {
      let res = await routeWorkerRequest(request, env, ctx, url, pathname);
      if (isApiRoute && res && res.status !== 101 && !res.webSocket) {
        const resCt = (res.headers.get('content-type') || '').toLowerCase();
        if (resCt.includes('text/html')) {
          res = new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
            status: 404,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              ...SECURITY_HEADERS,
            },
          });
        }
        res = withCors(request, res);
        if (rateLimitHeaders) {
          const h = new Headers(res.headers);
          Object.entries(rateLimitHeaders).forEach(([k, v]) => h.set(k, v));
          res = new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
        }
      }
      return res;
    } catch {
      if (isApiRoute) {
        return withCors(
          request,
          new Response(JSON.stringify({ ok: false, error: 'Internal server error' }), {
            status: 500,
            headers: {
              'Content-Type': 'application/json; charset=utf-8',
              'Cache-Control': 'no-store',
              ...SECURITY_HEADERS,
            },
          })
        );
      }
      return new Response('Internal server error', { status: 500 });
    }
  },

  async scheduled(event, env, ctx) {
    const cron = String(event?.cron || '');
    // Hourly A/B experiment regression auto-killswitch
    if (cron === '0 * * * *' || !cron) {
      ctx.waitUntil(runHourlyExperimentKillswitch(env));
    }
    // 6-hour Trend Radar + Hijri Context + Charts Recompute + Embedding Backfill + Nightly Maintenance
    if (cron === '0 */6 * * *' || cron === '0 3 * * *' || !cron) {
      ctx.waitUntil(runTrendAndMaintenanceCron(env, cron));
      ctx.waitUntil(recomputeCharts(env));
      ctx.waitUntil(runEmbeddingBackfillBatch(env, 120));
    }
    // Nightly (03:00 UTC) off-policy clipped SNIPS + 95% CRM LCB ranking weight tuner
    if (cron === '0 3 * * *') {
      ctx.waitUntil(runNightlyMlTuner(env));
    }
  },
};

async function checkSupabaseConnectivity(env) {
  const { url, key } = getSupabaseRestConfig(env);
  const effectiveKey = String(env?.SUPABASE_SERVICE_ROLE_KEY || key || '').trim();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 2500);
  try {
    const res = await fetch(`${url}/rest/v1/reciters?select=id&limit=1`, {
      method: 'GET',
      headers: {
        apikey: effectiveKey,
        Authorization: `Bearer ${effectiveKey}`,
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    return res.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function routeWorkerRequest(request, env, ctx, url, pathname) {
  const hostname = url.hostname.toLowerCase();

    // Redirect legacy creators.taffarus.com -> creator.taffarus.com
    if (hostname === 'creators.taffarus.com' && !pathname.startsWith('/api/')) {
      return Response.redirect(`https://creator.taffarus.com${pathname}${url.search}`, 301);
    }

    if (pathname === '/.well-known/apple-app-site-association' || pathname === '/.well-known/assetlinks.json') {
      const wkRes = await env.ASSETS.fetch(request);
      const wkCt = (wkRes.headers.get('content-type') || '').toLowerCase();
      if (!wkRes.ok || wkCt.includes('text/html')) {
        return jsonResponse({ ok: false, error: 'Not found' }, 404, 0);
      }
      const headers = new Headers(wkRes.headers);
      headers.set('Content-Type', 'application/json; charset=utf-8');
      headers.set('Cache-Control', 'public, max-age=3600');
      Object.entries(SECURITY_HEADERS).forEach(([k, v]) => headers.set(k, v));
      return new Response(request.method === 'HEAD' ? null : wkRes.body, { status: 200, headers });
    }

    if (pathname === '/llms.txt' && !hostname.startsWith('creator.')) {
      return handleLlmsTxtRoute();
    }

    if (pathname === '/rss/podcast.xml' && !hostname.startsWith('creator.')) {
      return handlePodcastRssRoute({ request, env, waitUntil: ctx.waitUntil.bind(ctx) });
    }

    if ((pathname === '/sitemap.xml' || pathname === '/sitemap-index.xml') && !hostname.startsWith('creator.')) {
      const sitemapCtx = { request, env, waitUntil: ctx.waitUntil.bind(ctx) };
      return request.method === 'HEAD'
        ? handleWorkerSitemapIndexHead(sitemapCtx)
        : handleWorkerSitemapIndex(sitemapCtx);
    }

    if (pathname.startsWith('/sitemaps/') && !hostname.startsWith('creator.')) {
      const part = pathname.slice('/sitemaps/'.length);
      const partCtx = {
        request,
        env,
        params: { part },
        waitUntil: ctx.waitUntil.bind(ctx),
      };
      return request.method === 'HEAD'
        ? handleWorkerSitemapPartHead(partCtx)
        : handleWorkerSitemapPart(partCtx);
    }

    // Main-host canonical alias redirects & static legal pages (/privacy, /terms)
    if (!hostname.startsWith('creator.') && !hostname.startsWith('creators.')) {
      const normMainPath = pathname.replace(/\/+$/, '') || '/';
      const mainRedirects = {
        '/privacy-policy': '/privacy',
        '/terms-and-conditions': '/terms',
        '/copyright': '/dmca',
        '/license': '/dmca',
        '/radio': '/radios',
        '/category/radio': '/radios',
      };
      if (mainRedirects[normMainPath]) {
        return Response.redirect(`${SITE_ORIGIN}${mainRedirects[normMainPath]}`, 301);
      }
      if (normMainPath.startsWith('/category/')) {
        const catSlug = normMainPath.slice('/category/'.length).toLowerCase();
        if (['quran', 'naats', 'bayans', 'books', 'azkar', 'nasheeds', 'radios'].includes(catSlug)) {
          return Response.redirect(`${SITE_ORIGIN}/${catSlug}`, 301);
        }
      }
      if ((request.method === 'GET' || request.method === 'HEAD') && (normMainPath === '/privacy' || normMainPath === '/terms')) {
        const staticAssetPath = normMainPath === '/privacy' ? '/privacy.html' : '/terms.html';
        const legalRes = await env.ASSETS.fetch(new Request(new URL(staticAssetPath, url.origin).toString(), request));
        if (legalRes.ok) {
          const headers = new Headers(legalRes.headers);
          Object.entries(SECURITY_HEADERS).forEach(([k, v]) => headers.set(k, v));
          headers.set('Content-Type', 'text/html; charset=utf-8');
          headers.set('Cache-Control', 'public, max-age=0, must-revalidate');
          return new Response(request.method === 'HEAD' ? null : legalRes.body, {
            status: 200,
            headers,
          });
        }
      }
    }

    if (pathname === '/api/health') {
      const dbConnected = await checkSupabaseConnectivity(env);
      const r2Connected = Boolean(env.LAWAIH_R2);
      return new Response(
        JSON.stringify(
          {
            ok: dbConnected,
            app: 'Taffarus',
            apiVersion: 'v1',
            r2Connected,
            dbConnected,
          },
          null,
          2
        ),
        {
          status: dbConnected ? 200 : 503,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'no-store',
            ...SECURITY_HEADERS,
          },
        }
      );
    }

    if (pathname === '/api/cookie-consent') {
      return jsonResponse({ success: true }, 200, 0);
    }

    if (pathname === '/api/noop') {
      return jsonResponse({ ok: true }, 200, 0);
    }

    // Serve static marketing wp-content & wp-includes assets cleanly
    const normMarketingPath = pathname.replace(/\/+$/, '') || '/';
    if (pathname.startsWith('/wp-content/') || pathname.startsWith('/wp-includes/')) {
      const assetUrl = new URL(`/marketing${pathname}${url.search}`, url.origin);
      const assetRes = await env.ASSETS.fetch(new Request(assetUrl.toString(), request));
      const assetCt = (assetRes.headers.get('content-type') || '').toLowerCase();
      if (assetRes.ok && !assetCt.includes('text/html')) {
        return assetRes;
      }
      return new Response(
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>404 — Not Found | Taffarus</title><meta name="robots" content="noindex, follow"/></head><body style="background:#162424;color:#E5E5E7;font-family:sans-serif;padding:48px"><h1>404 — Page not found</h1><p><a href="https://creator.taffarus.com/" style="color:#6FB3B3">Back to Taffarus</a></p></body></html>',
        { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, follow', ...SECURITY_HEADERS } }
      );
    }
    if (
      pathname.startsWith('/marketing/wp-content/') ||
      pathname.startsWith('/marketing/wp-includes/')
    ) {
      const assetRes = await env.ASSETS.fetch(request);
      const assetCt = (assetRes.headers.get('content-type') || '').toLowerCase();
      if (assetRes.ok && !assetCt.includes('text/html')) {
        return assetRes;
      }
      return new Response(
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>404 — Not Found | Taffarus</title><meta name="robots" content="noindex, follow"/></head><body style="background:#162424;color:#E5E5E7;font-family:sans-serif;padding:48px"><h1>404 — Page not found</h1><p><a href="https://creator.taffarus.com/" style="color:#6FB3B3">Back to Taffarus</a></p></body></html>',
        { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, follow', ...SECURITY_HEADERS } }
      );
    }

    if (normMarketingPath === '/marketing/listen') {
      return Response.redirect(`https://creator.taffarus.com/marketing/events/${url.search}`, 301);
    }

    // Serve the clean static marketing site & redirects on creator.taffarus.com
    if (
      hostname === 'creator.taffarus.com' &&
      (request.method === 'GET' || request.method === 'HEAD') &&
      !url.searchParams.has('code') &&
      !url.searchParams.has('error')
    ) {
      const creatorRedirects = {
        '/privacy': 'https://taffarus.com/privacy',
        '/privacy-policy': 'https://taffarus.com/privacy',
        '/terms': 'https://taffarus.com/terms',
        '/terms-and-conditions': 'https://taffarus.com/terms',
        '/dmca': 'https://taffarus.com/dmca',
        '/copyright': 'https://taffarus.com/dmca',
        '/license': 'https://taffarus.com/dmca',
        '/events': 'https://creator.taffarus.com/marketing/events/',
        '/events/index.html': 'https://creator.taffarus.com/marketing/events/',
        '/listen': 'https://creator.taffarus.com/marketing/events/',
        '/about-us': 'https://creator.taffarus.com/marketing/about-us/',
        '/about-us/index.html': 'https://creator.taffarus.com/marketing/about-us/',
        '/legal-notice': 'https://creator.taffarus.com/marketing/legal-notice/',
        '/legal-notice/index.html': 'https://creator.taffarus.com/marketing/legal-notice/',
        '/index.html': 'https://creator.taffarus.com/',
        '/marketing': 'https://creator.taffarus.com/',
      };
      if (creatorRedirects[normMarketingPath]) {
        return Response.redirect(creatorRedirects[normMarketingPath], 301);
      }
      if (pathname === '/') {
        return env.ASSETS.fetch(new Request(new URL('/marketing/index.html', url.origin).toString(), request));
      }
    }

    if (pathname === '/marketing' || pathname === '/marketing/' || pathname.startsWith('/marketing/')) {
      if (pathname === '/marketing' || pathname === '/marketing/' || pathname === '/marketing/index.html') {
        return Response.redirect('https://creator.taffarus.com/', 301);
      }
      if (pathname === '/marketing/events/index.html') {
        return Response.redirect(`https://creator.taffarus.com/marketing/events/${url.search}`, 301);
      }
      if (pathname === '/marketing/about-us/index.html') {
        return Response.redirect(`https://creator.taffarus.com/marketing/about-us/${url.search}`, 301);
      }
      if (pathname === '/marketing/legal-notice/index.html') {
        return Response.redirect(`https://creator.taffarus.com/marketing/legal-notice/${url.search}`, 301);
      }
      if (pathname === '/marketing/events' || pathname === '/marketing/about-us' || pathname === '/marketing/legal-notice') {
        return Response.redirect(`https://creator.taffarus.com${pathname}/${url.search}`, 301);
      }
      const validMarketing = {
        '/marketing/events/': '/marketing/events/index.html',
        '/marketing/about-us/': '/marketing/about-us/index.html',
        '/marketing/legal-notice/': '/marketing/legal-notice/index.html',
      };
      if (validMarketing[pathname]) {
        return env.ASSETS.fetch(new Request(new URL(validMarketing[pathname], url.origin).toString(), request));
      }
      if (pathname.startsWith('/marketing/assets/')) {
        const assetRes = await env.ASSETS.fetch(request);
        const assetCt = (assetRes.headers.get('content-type') || '').toLowerCase();
        if (assetRes.ok && !assetCt.includes('text/html')) {
          return assetRes;
        }
      }
      return new Response(
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"/><title>404 — Not Found | Taffarus</title><meta name="robots" content="noindex, follow"/></head><body style="background:#162424;color:#E5E5E7;font-family:sans-serif;padding:48px"><h1>404 — Page not found</h1><p><a href="https://creator.taffarus.com/" style="color:#6FB3B3">Back to Taffarus</a></p></body></html>',
        { status: 404, headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, follow', ...SECURITY_HEADERS } }
      );
    }

    const phaseUpgradeResp = await handlePhaseUpgradeRoutes(request, env, url, CORS_HEADERS);
    if (phaseUpgradeResp) {
      return phaseUpgradeResp;
    }

    const recommenderResp = await handleRecommenderRoutes(request, env, ctx, url, CORS_HEADERS);
    if (recommenderResp) {
      return recommenderResp;
    }

    const playlistsResp = await handlePlaylistsRoutes(request, env, url, CORS_HEADERS);
    if (playlistsResp) {
      return playlistsResp;
    }

    const collectionResp = await handleCollectionRoutes(request, env, url, CORS_HEADERS);
    if (collectionResp) {
      return collectionResp;
    }

    const exploreResp = await handleExploreAndMixRoutes(request, env, ctx, url, CORS_HEADERS);
    if (exploreResp) {
      return exploreResp;
    }

    const categoryFeedResp = await handleCategoryFeedApi(request, env, ctx, url, CORS_HEADERS);
    if (categoryFeedResp) {
      return categoryFeedResp;
    }

    // -------------------------------------------------------------------------
    // Phase 0 + Phase 6: Locked /api/v1/* Backend Foundation, MLOps & Billing
    // -------------------------------------------------------------------------
    if (pathname.startsWith('/api/v1/')) {
      if (pathname === '/api/v1/config') {
        return jsonResponse({ ok: true, courses_enabled: false }, 200, 300);
      }

      // Phase 6: Short-lived HMAC-SHA256 stream token minting
      if (pathname.startsWith('/api/v1/stream/token/')) {
        const trackId = decodeURIComponent(
          pathname.slice('/api/v1/stream/token/'.length).split('/')[0] || ''
        ).trim();
        return handleMintStreamToken(request, env, trackId);
      }

      // Module 3: Storage-agnostic 3-tier audio streaming proxy
      if (pathname.startsWith('/api/v1/stream/')) {
        const trackId = decodeURIComponent(
          pathname.slice('/api/v1/stream/'.length).split('/')[0] || ''
        ).trim();
        return handleStreamV1(request, env, ctx, trackId);
      }

      // Module 2: Internet Archive IAS3 Creator Upload & Derive Sync
      if (pathname === '/api/v1/creator/upload') {
        return handleCreatorUpload(request, env);
      }
      const syncDeriveMatch = pathname.match(
        /^\/api\/v1\/creator\/uploads\/([^/]+)\/sync-derive$/
      );
      if (syncDeriveMatch) {
        const trackId = decodeURIComponent(syncDeriveMatch[1] || '').trim();
        return handleCreatorSyncDerive(request, env, ctx, trackId);
      }

      // Phase 6: Ethical Monetization, Webhooks & User-Centric Scholar Payouts
      if (
        pathname.startsWith('/api/v1/billing/') ||
        pathname === '/api/v1/creator/payouts' ||
        pathname === '/api/v1/admin/payouts/run'
      ) {
        return handleBillingV1Route(request, env, pathname, url);
      }

      // Phase 6: Self-Tuning MLOps & Live A/B Experiments
      if (pathname.startsWith('/api/v1/admin/mlops/')) {
        return handleAdminMlopsRoute(request, env, pathname);
      }
      if (pathname === '/api/v1/admin/experiments' || pathname.startsWith('/api/v1/admin/experiments/')) {
        return handleAdminExperimentsRoute(request, env, pathname);
      }
      if (pathname === '/api/v1/experiments/assignments') {
        return handleExperimentAssignments(request, env, url);
      }

      // Module 2: Content Reports & Admin Moderation
      if (pathname === '/api/v1/reports') {
        return handleCreateReport(request, env);
      }
      const modMatch = pathname.match(/^\/api\/v1\/admin\/moderate\/([^/]+)$/);
      if (modMatch) {
        const trackId = decodeURIComponent(modMatch[1] || '').trim();
        return handleAdminModerateTrack(request, env, trackId);
      }

      // Module 4: Authenticated User Library, Preferences, Playback State & Account Deletion
      if (pathname === '/api/v1/account' || pathname.startsWith('/api/v1/me/')) {
        return handleLibraryV1Route(request, env, pathname, url);
      }

      return v1Json(request, { ok: false, error: 'Unknown /api/v1 endpoint' }, 404);
    }

    if (pathname === '/api/connect/ws' || pathname === '/api/connect/state') {
      const userId = String(url.searchParams.get('userId') || request.headers.get('X-Lawaih-User') || '').trim();
      if (!userId || !/^[a-zA-Z0-9_-]{4,80}$/.test(userId)) {
        return jsonResponse({ error: 'Valid userId is required' }, 400, 0);
      }
      if (!env.USER_CONNECT_DO) {
        return jsonResponse({ error: 'USER_CONNECT_DO binding unavailable' }, 503, 0);
      }
      const id = env.USER_CONNECT_DO.idFromName(userId);
      const stub = env.USER_CONNECT_DO.get(id);
      if (pathname === '/api/connect/ws') {
        return stub.fetch(request);
      }
      const doRes = await stub.fetch(new Request(`https://connect.internal/state?userId=${encodeURIComponent(userId)}`));
      const liveState = doRes.ok ? await doRes.json() : null;
      if (liveState && liveState.track_id) {
        return jsonResponse({ ok: true, source: 'durable_object', state: liveState }, 200, 0);
      }
      // Cold-start fallback from Supabase user_playback_state
      const sbRows = await querySupabaseRest(
        env,
        `user_playback_state?user_id=eq.${encodeURIComponent(userId)}&limit=1`
      );
      const persisted = Array.isArray(sbRows) ? sbRows[0] : null;
      return jsonResponse(
        { ok: true, source: persisted ? 'supabase' : 'empty', state: persisted || liveState },
        200,
        0
      );
    }

    if (pathname.startsWith('/api/stream/')) {
      const trackId = decodeURIComponent(pathname.slice('/api/stream/'.length).split('/')[0] || '').trim();
      if (!UUID_REGEX.test(trackId)) {
        return jsonResponse({ error: 'Valid UUID trackId is required' }, 400, 0);
      }
      const rawTier = (url.searchParams.get('tier') || 'medium').toLowerCase();
      const tier = rawTier === 'low' || rawTier === 'high' ? rawTier : 'medium';

      // 1. Try tier-specific R2 object (`audio/<tier>/<trackId>.opus|m4a|mp3`) with full HTTP 206 Range support
      if (env.LAWAIH_R2) {
        const candidateKeys = [
          `audio/${tier}/${trackId}.opus`,
          `audio/${tier}/${trackId}.m4a`,
          `audio/${tier}/${trackId}.mp3`,
          `audio/master/${trackId}.mp3`,
          `audio/${trackId}.mp3`,
        ];
        const rangeHeader = request.headers.get('range');
        for (const r2Key of candidateKeys) {
          let r2Range;
          if (rangeHeader) {
            const m = rangeHeader.match(/^bytes=(\d+)-(\d*)$/);
            if (m) {
              const offset = Number.parseInt(m[1], 10);
              const end = m[2] ? Number.parseInt(m[2], 10) : undefined;
              if (Number.isFinite(offset) && (end === undefined || end >= offset)) {
                r2Range = end !== undefined ? { offset, length: end - offset + 1 } : { offset };
              }
            }
          }
          const obj = await env.LAWAIH_R2.get(r2Key, r2Range ? { range: r2Range } : undefined);
          if (obj) {
            const headers = new Headers({
              ...CORS_HEADERS,
              ...SECURITY_HEADERS,
              'Accept-Ranges': 'bytes',
              'Cache-Control': 'public, max-age=86400',
              'X-Lawaih-Stream-Tier': r2Key.includes(`/${tier}/`) ? tier : 'master',
            });
            obj.writeHttpMetadata(headers);
            if (!headers.get('Content-Type')) {
              headers.set(
                'Content-Type',
                r2Key.endsWith('.opus') ? 'audio/ogg; codecs=opus' : r2Key.endsWith('.m4a') ? 'audio/mp4' : 'audio/mpeg'
              );
            }
            if (r2Range && obj.size) {
              const start = r2Range.offset || 0;
              const end = r2Range.length ? Math.min(obj.size - 1, start + r2Range.length - 1) : obj.size - 1;
              headers.set('Content-Range', `bytes ${start}-${end}/${obj.size}`);
              headers.set('Content-Length', String(end - start + 1));
              return new Response(obj.body, { status: 206, headers });
            }
            if (obj.size) headers.set('Content-Length', String(obj.size));
            return new Response(obj.body, { status: 200, headers });
          }
        }
      }

      // 2. Graceful fallback to canonical Supabase catalog audio URL via safe media proxy
      const rows = await querySupabaseRest(
        env,
        `public_verified_tracks?id=eq.${encodeURIComponent(trackId)}&select=audio_64k_url,audio_320k_url&limit=1`
      );
      const tr = Array.isArray(rows) ? rows[0] : null;
      const fallbackUrl =
        tier === 'low'
          ? tr?.audio_64k_url || tr?.audio_320k_url
          : tr?.audio_320k_url || tr?.audio_64k_url;
      if (!fallbackUrl) {
        return jsonResponse({ error: 'Track audio not found' }, 404, 30);
      }
      const proxyUrl = new URL(`/api/media?url=${encodeURIComponent(fallbackUrl)}`, url.origin);
      const proxyHeaders = new Headers();
      const range = request.headers.get('range');
      if (range) proxyHeaders.set('range', range);
      return handleMediaProxy(new Request(proxyUrl.toString(), { method: request.method, headers: proxyHeaders }));
    }

    if (pathname === '/api/img') {
      return handleImageProxy(request);
    }

    if (pathname === '/api/media') {
      return handleMediaProxy(request);
    }

    if (pathname === '/api/radio-proxy') {
      return handleMediaProxy(request, { isLiveRadio: true });
    }

    if (pathname.startsWith('/api/lyrics/')) {
      const trackId = decodeURIComponent(pathname.replace(/^\/api\/lyrics\//, '').split('/')[0] || '');
      return handleLyricsV2Api(request, env, ctx, trackId, {
        UUID_REGEX,
        ALLOWED_MEDIA_HOST_SUFFIXES,
        parseAllowlistedUrl,
        fetchWithSafeRedirects,
        getSupabaseRestConfig,
        querySupabaseRest,
        edgeDetectSurah,
        edgePickQuranReciterId,
        securityHeaders: SECURITY_HEADERS,
        corsHeaders: CORS_HEADERS,
      });
    }

    if (/^\/api\/tracks\/[^/?#]+\/duration$/.test(pathname)) {
      const trackId = decodeURIComponent(pathname.split('/')[3] || '');
      return handlePatchDurationApi(request, env, trackId);
    }

    if (pathname === '/api/onboarding/scholars') {
      return handleOnboardingScholarsApi(request, env);
    }

    if (pathname === '/api/onboarding/languages') {
      return handleOnboardingLanguagesApi(env);
    }

    if (pathname === '/api/feed/personalized') {
      return handlePersonalizedFeedApi(request, env);
    }

    if (pathname === '/api/events/batch') {
      return handleEventsBatchApi(request, env, ctx);
    }

    if (pathname === '/api/embed/item') {
      return handleEmbedItemApi(request, env);
    }

    if (pathname === '/api/embed/backfill') {
      return handleEmbedBackfillApi(request, env);
    }

    if (pathname === '/api/feed/home') {
      return handleHomeFeedApi(request, env, ctx);
    }

    if (pathname === '/api/feed/trending-now') {
      return handleTrendingNowApi(request, env);
    }

    if (pathname === '/api/queue/autoplay') {
      return handleAutoplayQueueApi(request, env, ctx);
    }

    if (pathname === '/api/onboarding/seed-taste') {
      return handleSeedTasteApi(request, env);
    }

    if (pathname === '/api/onboarding/import-taste') {
      return handleImportTasteApi(request, env);
    }

    if (pathname === '/api/search') {
      return handleHybridSearchApi(request, env);
    }

    if (pathname === '/api/search/voice') {
      return handleVoiceSearchApi(request, env);
    }

    if (pathname === '/api/v1/config') {
      return jsonResponse({ ok: true, courses_enabled: false }, 200, 300);
    }

    if (pathname === '/api/reports') {
      return handleContentReportApi(request, env, ctx);
    }

    if (pathname === '/api/webhooks/telegram') {
      return handleTelegramWebhook(request, env);
    }

    if (pathname.startsWith('/api/profile/') || pathname.startsWith('/api/uploads/')) {
      const studioRes = await handleStudioUploadsRoutes(request, env, url, pathname, ctx);
      if (studioRes) return studioRes;
    }

    if (
      pathname === '/api/clips/feed' ||
      pathname === '/api/lamhat/feed' ||
      pathname === '/api/feed/lamhat'
    ) {
      return handleLamhatFeedApi(request, env, ctx);
    }

    if (pathname === '/api/lamhat/events') {
      return handleLamhatEventsApi(request, env, ctx);
    }

    if (pathname === '/api/import/parse') {
      return handleImportParseApi(request);
    }

    if (pathname === '/api/import/match') {
      return handleImportMatchApi(request, env);
    }

    if (pathname === '/api/import/commit') {
      return handleImportCommitApi(request, env, ctx);
    }

    if (pathname.startsWith('/api/halqah/')) {
      return handleHalqahApi(request, env, pathname);
    }

    if (pathname.startsWith('/api/blend/')) {
      return handleBlendApi(request, env, pathname);
    }

    if (pathname.startsWith('/api/recap/')) {
      return handleRecapApi(request, env, pathname);
    }

    if (pathname.startsWith('/api/studio/')) {
      return handleCreatorStudioApi(request, env, pathname);
    }

    if (pathname === '/api/book-cover') {
      return handleBookCoverApi(request, ctx);
    }

    if (pathname === '/api/ota/manifest') {
      return handleOtaManifestApi(request, env);
    }

    if (pathname.startsWith('/api/art/')) {
      return jsonResponse({ error: 'Legacy generated artwork endpoint removed' }, 410, 86400);
    }

    if (pathname === '/api/remote-config') {
      const cfg = await readR2Json(env, 'remote-config.json', {
        announcement_banner: '100% Free · Zero Ads · Verified Ahl-us-Sunnah & Halal Audio/Video',
        seasonal_theme: 'emerald',
        updatedAt: new Date().toISOString(),
      });
      return jsonResponse(cfg, 200, 60);
    }

    if (pathname === '/api/r2-manifest') {
      const manifest = await readR2Json(env, 'r2-manifest.json', []);
      return jsonResponse(manifest, 200, 60);
    }

    if (pathname === '/api/check-update') {
      const versionMeta = await readR2Json(env, 'version.json', {
        id: 'com.zainaxes.lawaih',
        latestVersionCode: 1,
        latestVersionName: '1.0.0',
        updateAvailable: false,
        releaseNotes: 'Initial Taffarus release.',
      });
      return jsonResponse(versionMeta, 200, 60);
    }

    if (
      pathname === '/robots.txt' ||
      pathname === '/llms.txt' ||
      pathname === '/sitemap.xml' ||
      pathname.startsWith('/sitemaps/')
    ) {
      const seoResp = await handleSitemaps(pathname, env, hostname);
      if (seoResp) return seoResp;
    }

    const r2DirectKey =
      pathname.startsWith('/r2/')
        ? pathname.slice('/r2/'.length)
        : pathname.startsWith('/clips-bg/') || pathname.startsWith('/portraits/')
        ? pathname.slice(1)
        : null;

    const buildFallbackClipsManifestResponse = () =>
      new Response(
        JSON.stringify(
          {
            version: 1,
            fallback: true,
            madinah: [
              { id: 'fb-madinah-1', url: '', posterUrl: 'https://taffarus.com/categories/naat-madinah.webp', durationSec: 18, width: 720, height: 1280 },
              { id: 'fb-madinah-2', url: '', posterUrl: 'https://taffarus.com/categories/madinah-courtyard.webp', durationSec: 18, width: 720, height: 1280 },
            ],
            makkah: [
              { id: 'fb-makkah-1', url: '', posterUrl: 'https://taffarus.com/categories/haramain-hajj.webp', durationSec: 18, width: 720, height: 1280 },
            ],
            mosque: [
              { id: 'fb-mosque-1', url: '', posterUrl: 'https://taffarus.com/categories/islamic-arch.webp', durationSec: 18, width: 720, height: 1280 },
              { id: 'fb-mosque-2', url: '', posterUrl: 'https://taffarus.com/categories/aulia-architecture.webp', durationSec: 18, width: 720, height: 1280 },
              { id: 'fb-mosque-3', url: '', posterUrl: 'https://taffarus.com/categories/azan-minaret.webp', durationSec: 18, width: 720, height: 1280 },
            ],
            nature: [
              { id: 'fb-nature-1', url: '', posterUrl: 'https://taffarus.com/categories/dua-ramzan.webp', durationSec: 18, width: 720, height: 1280 },
            ],
            rain: [
              { id: 'fb-rain-1', url: '', posterUrl: 'https://taffarus.com/categories/namaz-prayer.webp', durationSec: 18, width: 720, height: 1280 },
            ],
            night: [
              { id: 'fb-night-1', url: '', posterUrl: 'https://taffarus.com/categories/meraj-aqsa.webp', durationSec: 18, width: 720, height: 1280 },
            ],
            minimal: [],
          },
          null,
          2
        ),
        {
          status: 200,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Cache-Control': 'public, max-age=60',
            'Access-Control-Allow-Origin': '*',
            'Cross-Origin-Resource-Policy': 'cross-origin',
            ...SECURITY_HEADERS,
          },
        }
      );

    if (r2DirectKey === 'clips-bg/manifest.json' && !env.LAWAIH_R2) {
      return buildFallbackClipsManifestResponse();
    }

    if (r2DirectKey !== null && env.LAWAIH_R2) {
      let key;
      try {
        key = decodeURIComponent(r2DirectKey);
      } catch {
        return jsonResponse({ error: 'Invalid R2 key encoding' }, 400, 0);
      }
      if (!key || key.includes('..') || key.includes('\\') || key.includes('\0') || key.startsWith('/')) {
        return jsonResponse({ error: 'Invalid R2 key' }, 400, 0);
      }
      if (request.method !== 'GET' && request.method !== 'HEAD') {
        return jsonResponse({ error: 'Method not allowed' }, 405, 0);
      }

      const isImmutableClipAsset = key.startsWith('clips-bg/') || key.startsWith('portraits/');
      const ext = key.split('.').pop()?.toLowerCase() || '';
      const MIME_EXT_MAP = {
        mp4: 'video/mp4',
        webm: 'video/webm',
        webp: 'image/webp',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        png: 'image/png',
        avif: 'image/avif',
        json: 'application/json; charset=utf-8',
        mp3: 'audio/mpeg',
        m4a: 'audio/mp4',
        opus: 'audio/opus',
        pdf: 'application/pdf',
      };

      const rangeHeader = request.headers.get('range');
      let r2Range;
      if (rangeHeader) {
        const m = rangeHeader.match(/^bytes=(\d*)-(\d*)$/i);
        if (m) {
          const start = m[1] ? Number.parseInt(m[1], 10) : 0;
          const end = m[2] ? Number.parseInt(m[2], 10) : undefined;
          if (Number.isFinite(start) && (end === undefined || end >= start)) {
            r2Range = end !== undefined ? { offset: start, length: end - start + 1 } : { offset: start };
          }
        }
      }

      const obj =
        request.method === 'HEAD'
          ? await env.LAWAIH_R2.head(key)
          : await env.LAWAIH_R2.get(key, r2Range ? { range: r2Range } : undefined);
      if (!obj) {
        if (key === 'clips-bg/manifest.json') {
          return buildFallbackClipsManifestResponse();
        }
        return jsonResponse({ error: 'Object not found' }, 404, 15);
      }

      const headers = new Headers({
        ...CORS_HEADERS,
        ...SECURITY_HEADERS,
        'Access-Control-Allow-Origin': '*',
        'Cross-Origin-Resource-Policy': 'cross-origin',
        'Accept-Ranges': 'bytes',
      });
      if (typeof obj.writeHttpMetadata === 'function') {
        obj.writeHttpMetadata(headers);
      }
      if (!headers.get('Content-Type') || headers.get('Content-Type') === 'application/octet-stream') {
        if (MIME_EXT_MAP[ext]) headers.set('Content-Type', MIME_EXT_MAP[ext]);
      }
      headers.set('etag', obj.httpEtag);
      headers.set(
        'Cache-Control',
        isImmutableClipAsset ? 'public, max-age=31536000, immutable' : 'public, max-age=3600'
      );

      if (r2Range && obj.size) {
        const start = r2Range.offset || 0;
        const end = r2Range.length ? Math.min(obj.size - 1, start + r2Range.length - 1) : obj.size - 1;
        headers.set('Content-Range', `bytes ${start}-${end}/${obj.size}`);
        headers.set('Content-Length', String(end - start + 1));
        return new Response(request.method === 'HEAD' ? null : obj.body, { status: 206, headers });
      }
      if (obj.size) headers.set('Content-Length', String(obj.size));
      return new Response(request.method === 'HEAD' ? null : obj.body, { status: 200, headers });
    }

    // Strict JSON-only guard: never fall through to SPA HTML on unmatched /api/* routes
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      return new Response(JSON.stringify({ ok: false, error: 'Not found' }), {
        status: 404,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          ...SECURITY_HEADERS,
        },
      });
    }

    // Serve static assets; for HTML SPA navigations, inject full Edge SSR HTML, JSON-LD, single canonical & real HTTP 404s
    const assetResponse = await env.ASSETS.fetch(request);
    const ct = (assetResponse.headers.get('content-type') || '').toLowerCase();
    if (
      (request.method === 'GET' || request.method === 'HEAD') &&
      ct.includes('text/html') &&
      !pathname.startsWith('/marketing')
    ) {
      try {
        const cleanPath = pathname.replace(/\/+$/, '') || '/';
        const isCreatorHost = hostname.startsWith('creator.') || hostname.startsWith('creators.');
        let seo = null;

        if (isCreatorHost) {
          seo = buildCreatorRouteSeo(url);
          if (!seo) {
            if (CREATOR_STUDIO_PREFIXES.some((p) => cleanPath === p || cleanPath.startsWith(`${p}/`))) {
              seo = {
                status: 200,
                title: 'Creator Studio · Taffarus for Creators',
                description: 'Manage your Taffarus scholar profile, audio recordings, and Islamic Books uploads.',
                canonical: null,
                noindex: true,
                ogType: 'website',
                ogImage: 'https://creator.taffarus.com/assets/og-taffarus.png',
                jsonLd: null,
              };
            } else {
              seo = {
                status: 404,
                title: 'Page Not Found · Taffarus for Creators',
                description: 'The requested page could not be found on Taffarus for Creators.',
                canonical: null,
                noindex: true,
                ogType: 'website',
                ogImage: `${SITE_ORIGIN}/og-image.png`,
                jsonLd: null,
              };
            }
          }
        } else {
          seo = await buildRouteSeo(url, env, ctx);
          if (!seo) {
            if (isKnownWorkerSpaPath(cleanPath)) {
              const fallbackSeo = await resolveRouteSeo(cleanPath, env, url.searchParams);
              const forcedNoindex = Boolean(fallbackSeo.noindex || isNoIndexWorkerPath(cleanPath));
              const canonicalPath =
                cleanPath === '/listen' || cleanPath === '/player'
                  ? '/'
                  : cleanPath === '/lamhat'
                  ? '/clips'
                  : cleanPath.startsWith('/t/')
                  ? `/track/${cleanPath.slice('/t/'.length)}`
                  : cleanPath;
              seo = {
                ...fallbackSeo,
                noindex: forcedNoindex,
                canonical: forcedNoindex ? null : (fallbackSeo.canonical || `${SITE_ORIGIN}${canonicalPath === '/' ? '/' : canonicalPath}`),
                ogImage: fallbackSeo.image || `${SITE_ORIGIN}/og-image.png`,
              };
            } else {
              seo = {
                status: 404,
                title: 'Page Not Found · Taffarus',
                description: 'This page could not be found on Taffarus.',
                canonical: null,
                noindex: true,
                ogType: 'website',
                ogImage: `${SITE_ORIGIN}/og-image.png`,
                jsonLd: null,
              };
            }
          }
        }

        const headers = new Headers(assetResponse.headers);
        Object.entries(SECURITY_HEADERS).forEach(([k, v]) => headers.set(k, v));
        if (!isCreatorHost && cleanPath.startsWith('/embed/')) {
          headers.delete('X-Frame-Options');
        }
        headers.set('Cache-Control', seo.status === 404 ? 'no-store' : 'public, max-age=0, must-revalidate');
        if (seo.noindex || seo.status === 404) {
          headers.set('X-Robots-Tag', 'noindex, follow');
        } else {
          headers.delete('X-Robots-Tag');
        }

        if (request.method === 'HEAD') {
          return new Response(null, { status: seo.status || 200, headers });
        }

        const html = await assetResponse.text();
        const enrichedHtml = injectSeoIntoHtml(html, seo);
        return new Response(enrichedHtml, {
          status: seo.status || 200,
          headers,
        });
      } catch {
        return assetResponse;
      }
    }

    return assetResponse;
}
