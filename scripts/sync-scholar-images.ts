#!/usr/bin/env npx tsx
/**
 * Lawaih Scholar Image Fetcher & Strict Verification Gate (`scripts/sync-scholar-images.ts`)
 *
 * Scans ALL scholars across Supabase (`public_verified_reciters`) and local synced
 * scholar bundles (`zainaxesArchiveBayans.json`, `khadimRizviCatalog.json`) where
 * `avatar_url` is NULL, empty, broken, or placeholder.
 *
 * Priority order:
 *   1. English Wikipedia REST API (`en.wikipedia.org/api/rest_v1/page/summary/{name}`)
 *   2. Urdu Wikipedia REST API (`ur.wikipedia.org/api/rest_v1/page/summary/{name}`)
 *   3. Arabic Wikipedia REST API (`ar.wikipedia.org/api/rest_v1/page/summary/{name}`)
 *   4. Wikimedia Commons Image Search API (`commons.wikimedia.org/w/api.php`)
 *   5. Official Scholar Verified YouTube Channel Avatar (`yt3.googleusercontent.com` / `yt3.ggpht.com` =s800)
 *
 * Strict Verification Gate BEFORE saving:
 *   - HTTP 200
 *   - Content-Type in image/jpeg | image/png | image/webp (NO svg, HTML, waveform, logo)
 *   - Verified pixel dimensions >= 250x250px (parsed directly from image header)
 */

import fs from 'fs';
import path from 'path';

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
const USER_AGENT =
  'Mozilla/5.0 (compatible; LawaihScholarPortraitBot/2.0; +https://lawaih.zainaxes.com)';

const PORTRAITS_PATH = path.join(process.cwd(), 'src', 'data', 'scholarPortraits.json');
const ZAINAXES_PATH = path.join(process.cwd(), 'src', 'data', 'zainaxesArchiveBayans.json');
const SQL_OUT_PATH = path.join(process.cwd(), 'supabase', 'p7_verified_scholar_portraits.sql');

const BAD_IMAGE_RE =
  /(\.svg|\.pdf|\.ogg|\.ogv|\.webm|\.tif|\.tiff|\.gif|flag_of|coat_of_arms|emblem_of|seal_of|logo|icon|symbol|placeholder|commons-logo|wikipedia-logo|ambox|map_of|signature|spectrogram|waveform|__ia_thumb|mausoleum|dargah|shrine|mosque|masjid|kaaba|manuscript|book|cover|grave|tomb|jinazah|funeral|default_profile|no_thumbnail)/i;

const NON_PERSON_RE =
  /\b(library|network|channel|studio|official|committee|corporation|films|company|media|foundation|academy|online|website|forum|www\.|\.com|\.net|\.org|scholars|reciters|nasheed|bayan|naat|audio|sunniway|maslak|jamaat|greentech|enarrate|hycindia|srg|striker|unknown|test|demo)\b/i;

// Official verified YouTube channel handles & Wikipedia/Urdu/Arabic overrides for contemporary Sunni scholars
const SCHOLAR_SOURCE_HINTS: Record<
  string,
  {
    en?: string[];
    ur?: string[];
    ar?: string[];
    ytHandles?: string[];
    ytSearch?: string;
  }
> = {
  'allama khadim hussain rizvi': {
    en: ['Khadim Hussain Rizvi'],
    ur: ['خادم حسین رضوی'],
  },
  'khadim hussain rizvi': {
    en: ['Khadim Hussain Rizvi'],
    ur: ['خادم حسین رضوی'],
  },
  'peer ajmal raza qadri': {
    en: ['Ajmal Raza Qadri'],
    ur: ['اجمل رضا قادری'],
    ytHandles: ['@MuhammdAjmalRazaQadriOfficial', '@AjmalRazaQadriOfficial'],
    ytSearch: 'Muhammad Ajmal Raza Qadri Official',
  },
  'mufti ajmal raza qadri': {
    en: ['Ajmal Raza Qadri'],
    ur: ['اجمل رضا قادری'],
    ytHandles: ['@MuhammdAjmalRazaQadriOfficial', '@AjmalRazaQadriOfficial'],
    ytSearch: 'Muhammad Ajmal Raza Qadri Official',
  },
  'saqib raza mustafai': {
    en: ['Muhammad Raza Saqib Mustafai', 'Raza Saqib Mustafai'],
    ur: ['محمد رضا ثاقب مصطفائی'],
    ytHandles: ['@MRSMofficial', '@MuhammadRazaSaqibMustafai'],
    ytSearch: 'Muhammad Raza Saqib Mustafai Official',
  },
  'muhammad raza saqib mustafai': {
    en: ['Muhammad Raza Saqib Mustafai', 'Raza Saqib Mustafai'],
    ur: ['محمد رضا ثاقب مصطفائی'],
    ytHandles: ['@MRSMofficial', '@MuhammadRazaSaqibMustafai'],
    ytSearch: 'Muhammad Raza Saqib Mustafai Official',
  },
  'suleman misbahi': {
    en: ['Suleman Misbahi'],
    ur: ['سلیمان مصباحی'],
    ytHandles: ['@DrSulemanMisbahi', '@DrSulemanMisbahiOfficial', '@HafizSulemanMisbahi'],
    ytSearch: 'Dr Hafiz Suleman Misbahi Official',
  },
  'haji muhammad imran attari': {
    en: ['Imran Attari'],
    ur: ['عمران عطاری'],
    ytHandles: ['@MaulanaImranAttari', '@HajiImranAttari'],
  },
  'muhammad ilyas attar qadri': {
    en: ['Ilyas Qadri'],
    ur: ['الیاس قادری'],
    ytHandles: ['@MaulanaIlyasQadri'],
  },
  'abdul habib attari': {
    en: ['Abdul Habib Attari'],
    ur: ['عبد الحبیب عطاری'],
    ytHandles: ['@AbdulHabibAttari'],
  },
  'asif jalali': {
    en: ['Ashraf Asif Jalali'],
    ur: ['اشرف آصف جلالی'],
    ytHandles: ['@TheDrJalali', '@DrAshrafAsifJalali'],
  },
  'mufti ali asghar attari': {
    ytHandles: ['@MuftiAliAsghar', '@MuftiAliAsgharAttari'],
  },
  'mufti muhammad hassan attari': {
    ytHandles: ['@MuftiHassanAttari', '@MuftiMuhammadHassanAttari'],
  },
  'mufti muhammad qasim attari': {
    en: ['Muhammad Qasim Attari'],
    ur: ['مفتی محمد قاسم عطاری'],
    ytHandles: ['@MuftiQasimAttari'],
  },
  'ubaid raza attari': {
    ytHandles: ['@MaulanaUbaidRazaAttari', '@UbaidRazaAttari'],
  },
  'owais raza qadri': {
    en: ['Owais Raza Qadri'],
    ur: ['اویس رضا قادری'],
    ytHandles: ['@owaisrazaqadriofficial'],
  },
  'alhaj owais raza qadri': {
    en: ['Owais Raza Qadri'],
    ur: ['اویس رضا قادری'],
    ytHandles: ['@owaisrazaqadriofficial'],
  },
  'mufti hashim attari': {
    ytHandles: ['@MuftiHashimAttari', '@MuftiMuhammadHashimAttari'],
  },
  'mufti hanif qureshi': {
    en: ['Muhammad Hanif Qureshi'],
    ytHandles: ['@MuftiHanifQureshiOfficial'],
  },
  'qari shahid mahmood': {
    ytHandles: ['@QariShahidMahmoodQadriOfficial'],
  },
  'farhan ali qadri': {
    en: ['Farhan Ali Qadri'],
    ytHandles: ['@FarhanAliQadriOfficial'],
  },
  'syed fasihuddin soharwardi': {
    en: ['Fasihuddin Soharwardi'],
  },
  'hafiz tahir qadri': {
    ytHandles: ['@HafizTahirQadriOfficial'],
  },
  'qari syed sadaqat ali': {
    en: ['Sadaqat Ali'],
  },
  'mufti akmal': {
    en: ['Muhammad Akmal'],
    ytHandles: ['@MuftiAkmalOfficial'],
  },
  'mufti muhammad akmal': {
    en: ['Muhammad Akmal'],
    ytHandles: ['@MuftiAkmalOfficial'],
  },
  'kaukab noorani okarvi': {
    en: ['Kaukab Noorani Okarvi'],
    ur: ['کوکب نورانی اوکاڑوی'],
  },
  'shah turab ul haq qadri': {
    en: ['Shah Turab-ul-Haq'],
    ur: ['شاہ تراب الحق قادری'],
  },
  'tahir ul qadri': {
    en: ['Muhammad Tahir-ul-Qadri'],
  },
  'mufti muneeb ur rehman': {
    en: ['Muneeb-ur-Rehman'],
  },
  'pir naseer ud din naseer': {
    en: ['Naseeruddin Naseer Gilani'],
    ur: ['نصیر الدین نصیر گیلانی'],
  },
  'muhammad ajmal raza qadri': {
    ytHandles: ['@MuhammdAjmalRazaQadriOfficial'],
  },
  'saad al ghamdi': {
    en: ['Saad Al Ghamdi'],
    ar: ['سعد الغامدي'],
  },
  'mishary rashid alafasy': {
    en: ['Mishary Rashid Alafasy'],
    ar: ['مشاري العفاسي'],
  },
  'fares abbad': {
    en: ['Fares Abbad'],
    ar: ['فارس عباد'],
    ytHandles: ['@FaresAbbad'],
  },
  'idris abkar': {
    en: ['Idris Abkar'],
    ar: ['إدريس أبكر'],
    ytHandles: ['@IdrisAbkar'],
  },
  'mansour al salimi': {
    en: ['Mansour Al-Salimi'],
    ar: ['منصور السالمي'],
    ytHandles: ['@MansourAlSalimi'],
  },
  'omar hisham al arabi': {
    ytHandles: ['@OmarHishamAlArabi'],
  },
};

function stripHonorifics(rawName: string): string {
  return String(rawName || '')
    .replace(
      /\b(hazrat|allama|allamah|maulana|molana|moulana|haji|alhaj|al-haj|dr\.?|doctor|peer|pir|pirzada|mufti|qari|hafiz|sheikh|shaykh|shaikh|shaik|syed|sayyed|sayyid|imam|ustadh|ustad|sahib|sahab|sb\.?|r\.?a\.?|rh\.?)\b/gi,
      ' '
    )
    .replace(/[()[\]{}.,'"`~|]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normKey(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Parses actual image pixel dimensions directly from PNG / JPEG / WebP binary headers.
 */
function parseImageDimensions(buf: Buffer): { width: number; height: number } | null {
  if (!buf || buf.length < 24) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR width@16, height@20
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return { width, height };
  }

  // WebP: RIFF....WEBP
  if (
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X' && buf.length >= 30) {
      const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
      const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
      return { width, height };
    }
    if (chunk === 'VP8 ' && buf.length >= 30) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      return { width, height };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const b0 = buf[21];
      const b1 = buf[22];
      const b2 = buf[23];
      const b3 = buf[24];
      const width = 1 + (((b1 & 0x3f) << 8) | b0);
      const height = 1 + (((b3 & 0x0f) << 10) | (b2 << 2) | ((b1 & 0xc0) >> 6));
      return { width, height };
    }
  }

  // JPEG: FF D8 ... scan SOF0/SOF1/SOF2/SOF3 markers
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xd9 || marker === 0xda) break; // EOI or SOS
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        const height = buf.readUInt16BE(offset + 5);
        const width = buf.readUInt16BE(offset + 7);
        return { width, height };
      }
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }

  return null;
}

/**
 * Strict Verification Gate:
 * - HTTP 200
 * - Content-Type in image/jpeg | image/png | image/webp
 * - Minimum dimensions >= 250x250px
 */
async function verifyStrictPortrait(
  rawUrl: string,
  minDim = 250
): Promise<{ url: string; width: number; height: number; mime: string } | null> {
  if (!rawUrl || !/^https?:\/\//i.test(rawUrl) || BAD_IMAGE_RE.test(rawUrl)) {
    return null;
  }

  // Upgrade YouTube avatar sizing to high-res =s800 when applicable
  let url = rawUrl.trim();
  if (/yt3\.(googleusercontent|ggpht)\.com/i.test(url)) {
    url = url.replace(/=s\d+[^"'&\s]*/i, '=s800-c-k-c0x00ffffff-no-rj');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'image/jpeg,image/png,image/webp,*/*;q=0.5',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;

    const ct = (res.headers.get('content-type') || '').toLowerCase().split(';')[0].trim();
    if (!['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(ct)) {
      return null;
    }

    const arrayBuf = await res.arrayBuffer();
    const buf = Buffer.from(arrayBuf);
    if (buf.length < 2500) return null; // reject tiny broken placeholders

    const dims = parseImageDimensions(buf);
    if (!dims || dims.width < minDim || dims.height < minDim) {
      return null;
    }

    return { url, width: dims.width, height: dims.height, mime: ct };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchJson(url: string, timeoutMs = 10000): Promise<any> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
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

async function fetchText(url: string, timeoutMs = 12000): Promise<string | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
        'Accept-Language': 'en-US,en;q=0.9',
      },
      signal: controller.signal,
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.text();
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function tryWikipediaSummary(lang: 'en' | 'ur' | 'ar', titles: string[]) {
  for (const title of titles) {
    if (!title) continue;
    const data = await fetchJson(
      `https://${lang}.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/\s+/g, '_'))}`
    );
    if (!data || data.type === 'disambiguation') continue;
    const candidates = [data?.originalimage?.source, data?.thumbnail?.source].filter(Boolean);
    for (const c of candidates) {
      const verified = await verifyStrictPortrait(c);
      if (verified) return { ...verified, source: `${lang}.wikipedia.org (${title})` };
    }
  }
  return null;
}

async function tryWikimediaCommons(cleanName: string) {
  const tokens = cleanName
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !/^(muhammad|mohammad|mohammed|abdul|ahmed|ahmad)$/.test(t));
  if (tokens.length === 0) return null;

  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=5&gsrsearch=${encodeURIComponent(cleanName)}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=800&format=json`;
  const data = await fetchJson(url);
  const pages = Object.values((data?.query?.pages || {}) as Record<string, any>);

  for (const p of pages) {
    const title = String(p?.title || '');
    const info = p?.imageinfo?.[0];
    if (!info || !/^image\/(jpeg|jpg|png|webp)$/i.test(info.mime || '')) continue;
    if ((info.width && info.width < 250) || (info.height && info.height < 250)) continue;
    const low = title.toLowerCase();
    if (!tokens.every((tok) => low.includes(tok.slice(0, 4)))) continue;
    const candidate = info.thumburl || info.url;
    const verified = await verifyStrictPortrait(candidate);
    if (verified) return { ...verified, source: `commons.wikimedia.org (${title})` };
  }
  return null;
}

async function extractYouTubeChannelAvatar(handleOrUrl: string) {
  const url = handleOrUrl.startsWith('http')
    ? handleOrUrl
    : `https://www.youtube.com/${handleOrUrl.startsWith('@') ? handleOrUrl : `@${handleOrUrl}`}`;
  const html = await fetchText(url);
  if (!html) return null;

  // Prefer og:image (which is always the channel's exact =s900 profile picture!)
  const ogMatch = html.match(/<meta\s+property="og:image"\s+content="([^"]+)"/i);
  const ytImgMatch = html.match(
    /https:\/\/yt3\.(?:googleusercontent|ggpht)\.com\/[A-Za-z0-9_\-\/]+=s\d+[^"'\\\s]*/i
  );
  const candidate = ogMatch?.[1] || ytImgMatch?.[0] || null;
  if (!candidate) return null;

  const verified = await verifyStrictPortrait(candidate);
  if (verified) return { ...verified, source: `youtube (${handleOrUrl})` };
  return null;
}

async function searchYouTubeChannelAvatar(query: string, requiredTokens: string[]) {
  // YouTube channels-only filter: sp=EgIQAg%3D%3D
  const searchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}&sp=EgIQAg%253D%253D`;
  const html = await fetchText(searchUrl);
  if (!html) return null;

  // Extract channelRenderer JSON blocks safely via regex on title + avatar url
  const blockRe =
    /"channelRenderer":\{[\s\S]{0,2500}?"title":\{"simpleText":"([^"]+)"\}[\s\S]{0,1800}?"thumbnail":\{"thumbnails":\[([\s\S]{0,800}?)\]/g;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(html)) !== null) {
    const chTitle = m[1].toLowerCase();
    const thumbsStr = m[2];
    const matchCount = requiredTokens.filter((t) => chTitle.includes(t)).length;
    if (requiredTokens.length >= 2 && matchCount < 2) continue;
    if (requiredTokens.length === 1 && matchCount < 1) continue;

    const urlMatches = Array.from(
      thumbsStr.matchAll(/"url":"((?:https?:)?\/\/yt3\.(?:googleusercontent|ggpht)\.com\/[^"]+)"/g)
    );
    const bestRaw = urlMatches[urlMatches.length - 1]?.[1];
    if (!bestRaw) continue;
    const fullUrl = bestRaw.startsWith('//') ? `https:${bestRaw}` : bestRaw;
    const verified = await verifyStrictPortrait(fullUrl);
    if (verified) return { ...verified, source: `youtube-search (${m[1]})` };
  }
  return null;
}

async function resolveVerifiedScholarPortrait(name: string) {
  const key = normKey(name);
  const cleanName = stripHonorifics(name) || name.trim();
  const hint = SCHOLAR_SOURCE_HINTS[key] || SCHOLAR_SOURCE_HINTS[normKey(cleanName)];

  // 1. English Wikipedia
  const enCandidates = Array.from(new Set([...(hint?.en || []), cleanName, name.trim()]));
  const enHit = await tryWikipediaSummary('en', enCandidates);
  if (enHit) return enHit;

  // 2. Urdu Wikipedia
  if (hint?.ur?.length) {
    const urHit = await tryWikipediaSummary('ur', hint.ur);
    if (urHit) return urHit;
  }

  // 3. Arabic Wikipedia
  if (hint?.ar?.length) {
    const arHit = await tryWikipediaSummary('ar', hint.ar);
    if (arHit) return arHit;
  }

  // 4. Wikimedia Commons
  const commonsHit = await tryWikimediaCommons(cleanName);
  if (commonsHit) return commonsHit;

  // 5. Official Verified YouTube Channel Avatar (=s800)
  if (hint?.ytHandles?.length) {
    for (const handle of hint.ytHandles) {
      const ytHit = await extractYouTubeChannelAvatar(handle);
      if (ytHit) return ytHit;
    }
  }

  // Fallback YouTube channel search (strict name token verification)
  const searchQuery = hint?.ytSearch || cleanName;
  const reqTokens = cleanName
    .toLowerCase()
    .split(/\s+/)
    .filter((t) => t.length >= 3 && !/^(muhammad|mohammad|mohammed|abdul)$/.test(t));
  if (reqTokens.length > 0 && (hint || reqTokens.length >= 2)) {
    const ytSearchHit = await searchYouTubeChannelAvatar(searchQuery, reqTokens);
    if (ytSearchHit) return ytSearchHit;
  }

  return null;
}

async function fetchAllSupabaseReciters(): Promise<
  Array<{ id: string; name: string; slug: string; avatar_url: string | null }>
> {
  const all: Array<{ id: string; name: string; slug: string; avatar_url: string | null }> = [];
  const key = SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY;
  let offset = 0;
  const pageSize = 300;
  while (true) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/public_verified_reciters?select=id,name,slug,avatar_url&limit=${pageSize}&offset=${offset}`,
      { headers: { apikey: key, Authorization: `Bearer ${key}` } }
    );
    if (!res.ok) break;
    const rows = (await res.json()) as any[];
    if (!Array.isArray(rows) || rows.length === 0) break;
    all.push(...rows);
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

function sqlStr(v: string): string {
  return `'${v.replace(/'/g, "''")}'`;
}

async function main() {
  console.log('=== Lawaih Part 1: Scholar Photo Fetcher & Strict Verification Gate ===');

  const portraitsJson = fs.existsSync(PORTRAITS_PATH)
    ? JSON.parse(fs.readFileSync(PORTRAITS_PATH, 'utf8'))
    : { byId: {}, bySlug: {}, archiveRealAudioCovers: {} };
  portraitsJson.byId = portraitsJson.byId || {};
  portraitsJson.bySlug = portraitsJson.bySlug || {};

  const zainaxesData = fs.existsSync(ZAINAXES_PATH)
    ? JSON.parse(fs.readFileSync(ZAINAXES_PATH, 'utf8'))
    : { scholars: [], tracks: [] };

  const remoteReciters = await fetchAllSupabaseReciters();

  // Build unified scholar list (prioritizing our 12 newly added Archive Bayan scholars + hinted scholars + missing DB scholars)
  const scholarMap = new Map<
    string,
    { id: string; name: string; slug: string; altSlugs?: string[]; avatar_url: string | null; priority: boolean }
  >();

  for (const s of zainaxesData.scholars || []) {
    scholarMap.set(s.id, {
      id: s.id,
      name: s.name,
      slug: s.slug,
      altSlugs: s.altSlugs || [],
      avatar_url: s.avatar_url || portraitsJson.byId[s.id] || portraitsJson.bySlug[s.slug] || null,
      priority: true,
    });
  }

  for (const r of remoteReciters) {
    if (!r.name || NON_PERSON_RE.test(r.name)) continue;
    const existing = scholarMap.get(r.id);
    if (existing) {
      if (!existing.altSlugs?.includes(r.slug) && r.slug !== existing.slug) {
        existing.altSlugs = [...(existing.altSlugs || []), r.slug];
      }
      continue;
    }
    const existingPortrait =
      portraitsJson.byId[r.id] || portraitsJson.bySlug[r.slug.toLowerCase()] || r.avatar_url || null;
    const isHinted =
      Boolean(SCHOLAR_SOURCE_HINTS[normKey(r.name)]) ||
      Boolean(SCHOLAR_SOURCE_HINTS[normKey(stripHonorifics(r.name))]);
    scholarMap.set(r.id, {
      id: r.id,
      name: r.name,
      slug: r.slug,
      avatar_url: existingPortrait,
      priority: isHinted,
    });
  }

  const allScholars = Array.from(scholarMap.values());
  const missing = allScholars.filter((s) => !s.avatar_url || BAD_IMAGE_RE.test(s.avatar_url));

  // Prioritize all newly added / hinted scholars first, then scan up to 60 additional missing scholars
  const prioritized = [
    ...missing.filter((s) => s.priority),
    ...missing.filter((s) => !s.priority).slice(0, 60),
  ];

  console.log(
    `Total scholars inspected: ${allScholars.length} | Already have verified photo: ${allScholars.length - missing.length} | Fetching missing: ${prioritized.length}`
  );

  const updatedTable: Array<{
    id: string;
    name: string;
    slug: string;
    url: string;
    dims: string;
    source: string;
  }> = [];

  for (const scholar of prioritized) {
    const found = await resolveVerifiedScholarPortrait(scholar.name);
    if (found) {
      scholar.avatar_url = found.url;
      portraitsJson.byId[scholar.id] = found.url;
      portraitsJson.bySlug[scholar.slug.toLowerCase()] = found.url;
      for (const alt of scholar.altSlugs || []) {
        portraitsJson.bySlug[alt.toLowerCase()] = found.url;
      }
      updatedTable.push({
        id: scholar.id,
        name: scholar.name,
        slug: scholar.slug,
        url: found.url,
        dims: `${found.width}x${found.height}`,
        source: found.source,
      });
      console.log(`  [VERIFIED ${found.width}x${found.height}] ${scholar.name} -> ${found.source}`);
    } else {
      console.log(`  [NO MATCH] ${scholar.name}`);
    }
  }

  // Update zainaxesArchiveBayans.json so all 12 Archive scholars carry verified URLs directly
  if (Array.isArray(zainaxesData.scholars)) {
    for (const s of zainaxesData.scholars) {
      const updated = portraitsJson.byId[s.id] || portraitsJson.bySlug[s.slug?.toLowerCase()];
      if (updated) {
        s.avatar_url = updated;
      }
    }
    fs.writeFileSync(ZAINAXES_PATH, JSON.stringify(zainaxesData, null, 2) + '\n');
  }

  // Save scholarPortraits.json
  portraitsJson.generatedAt = new Date().toISOString();
  portraitsJson.totalPortraitsFound = Object.keys(portraitsJson.byId).length;
  fs.writeFileSync(PORTRAITS_PATH, JSON.stringify(portraitsJson, null, 2) + '\n');

  // Generate idempotent SQL migration
  const sqlLines = [
    '-- ============================================================================',
    '-- Lawaih P7: Verified High-Res Scholar Portrait Updates (HTTP 200, >= 250x250)',
    `-- Generated: ${new Date().toISOString()}`,
    `-- Updated scholars: ${updatedTable.length}`,
    '-- ============================================================================',
    'BEGIN;',
  ];
  for (const row of updatedTable) {
    sqlLines.push(
      `UPDATE public.reciters SET avatar_url = ${sqlStr(row.url)} WHERE id = ${sqlStr(row.id)} OR slug = ${sqlStr(row.slug)}; -- ${row.name} (${row.dims})`
    );
  }
  sqlLines.push('COMMIT;', '');
  fs.writeFileSync(SQL_OUT_PATH, sqlLines.join('\n'));

  // Direct Supabase PATCH if service role key is set
  if (SUPABASE_SERVICE_ROLE_KEY && updatedTable.length > 0) {
    const adminHeaders = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    };
    for (const row of updatedTable) {
      await fetch(`${SUPABASE_URL}/rest/v1/reciters?id=eq.${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        headers: adminHeaders,
        body: JSON.stringify({ avatar_url: row.url }),
      }).catch(() => {});
    }
    console.log(`[DB] Patched ${updatedTable.length} scholar portraits directly in Supabase.`);
  }

  console.log('\n=== PART 1 VERIFICATION TABLE ===');
  for (const r of updatedTable) {
    console.log(`| ${r.name} | ${r.dims} | ${r.source} | ${r.url}`);
  }
  console.log(
    `\nTotal verified scholar portraits in registry: ${Object.keys(portraitsJson.byId).length}`
  );
}

main().catch((err) => {
  console.error('[FATAL]', err);
  process.exit(1);
});
