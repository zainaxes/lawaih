#!/usr/bin/env node
/**
 * Lawaih Scholar/Qari Portrait Fetcher & Archive.org Audio Waveform Auditor
 *
 * Uses batched MediaWiki & Wikipedia REST/Query APIs (free, zero-API-key) in
 * strict priority order to avoid rate-limiting and guarantee zero false positives:
 *   1. English Wikipedia (REST summary / batched pageimages + redirects)
 *   2. Urdu Wikipedia (Pakistani/Indian Sunni scholars)
 *   3. Arabic Wikipedia (Arab Qaris & Haramain Imams)
 *   4. Wikimedia Commons Image Search API (image/jpeg or image/png only)
 *
 * Also audits Archive.org audio tracks to ban blurry waveform/spectrogram thumbnails.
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

const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const USER_AGENT = 'LawaihCatalogBot/1.1 (https://lawaih.zainaxes.com; contact@zainaxes.com)';
const REQUEST_TIMEOUT_MS = 10000;

const BAD_IMAGE_RE =
  /(\.svg|\.pdf|\.ogg|\.ogv|\.webm|\.tif|\.tiff|\.gif|flag_of|coat_of_arms|emblem_of|seal_of|logo|icon|symbol|placeholder|replace_this_image|no_free_image|question_book|commons-logo|wikipedia-logo|wikimedia-logo|ambox|padlock|map_of|location_map|signature|autograph|spectrogram|waveform|__ia_thumb|crescent_star|blank\.png|crystal_clear|nuvola|stub|mausoleum|dargah|shrine|ironwork|walters|spencer_collection|siyar-i|divan|fol\.|folio|manuscript|cbl_quran|jinazah|funeral|memento|al-sheikh_2022|arshad_khan_%28mak%29)/i;

const NON_PERSON_RE =
  /\b(library|network|channel|studio|official|committee|corporation|films|company|media|foundation|academy|online|website|forum|www\.|\.com|\.net|\.org|scholars|reciters|nasheed|bayan|naat|audio|sunniway|maslak|jamaat|greentech|enarrate|hycindia|srg|striker|conan doyle|grimm)\b/i;

const PERSON_EXTRACT_RE =
  /(quran|qur'an|recit|qari|imam|scholar|islamic|muslim|naat|nasheed|sheikh|shaykh|mufti|maulana|allama|sunni|barelvi|sufi|preacher|theologian|jurist|poet|singer|vocalist|khateeb|khatib|cleric|grand mosque|masjid|haram|mecca|makkah|medina|madinah|saudi|egyptian|pakistani|indian|kuwaiti|syrian|iraqi|sudanese|yemeni|moroccan|algerian|tunisian|libyan|somali|indonesian|malaysian|born|19\d\d|20\d\d|قارئ|إمام|شيخ|عالم|قرآن|مقرئ|مفتي|داعية|خطيب|علامہ|قاری|نعت|مولانا|مفتی|اسلامی|پاکستانی|بھارتی|سعودی|مصری)/i;

// Canonical Wikipedia article title mappings for mp3quran / transliteration variants
// (ZERO hardcoded image URLs — every single portrait is fetched LIVE from Wikipedia / Commons!)
const WIKI_TITLE_HINTS = {
  'abdulrahman alsudaes': { en: 'Abdul-Rahman Al-Sudais', ar: 'عبد الرحمن السديس', ur: 'عبد الرحمٰن السدیس' },
  'abdur-rahman as-sudais': { en: 'Abdul-Rahman Al-Sudais', ar: 'عبد الرحمن السديس', ur: 'عبد الرحمٰن السدیس' },
  'mishari rashid al-`afasy': { en: 'Mishary Rashid Alafasy', ar: 'مشاري العفاسي', ur: 'مشاری راشد العفاسی' },
  'mishary alafasi': { en: 'Mishary Rashid Alafasy', ar: 'مشاري العفاسي', ur: 'مشاری راشد العفاسی' },
  'abdulbasit abdulsamad': { en: "Abdul Basit 'Abd us-Samad", ar: 'عبد الباسط عبد الصمد', ur: 'عبد الباسط عبد الصمد' },
  'mahmoud khalil al-hussary': { en: 'Mahmoud Khalil Al-Hussary', ar: 'محمود خليل الحصري', ur: 'محمود خلیل الحصری' },
  'mohammed siddiq al-minshawi': { en: 'Muhammad Siddiq Al-Minshawi', ar: 'محمد صديق المنشاوي', ur: 'محمد صدیق المنشاوی' },
  'muhammad siddiq al-minshawi': { en: 'Muhammad Siddiq Al-Minshawi', ar: 'محمد صديق المنشاوي', ur: 'محمد صدیق المنشاوی' },
  'saad al-ghamdi': { en: 'Saad Al Ghamdi', ar: 'سعد الغامدي', ur: 'سعد الغامدی' },
  'saud al-shuraim': { en: 'Saud Al-Shuraim', ar: 'سعود الشريم', ur: 'سعود الشریم' },
  'sa`ud ash-shuraym': { en: 'Saud Al-Shuraim', ar: 'سعود الشريم', ur: 'سعود الشریم' },
  'maher al meaqli': { en: "Maher Al-Mu'aiqly", ar: 'ماهر المعيقلي', ur: 'ماہر المعیقلی' },
  'yasser al-dosari': { en: 'Yasser Al-Dosari', ar: 'ياسر الدوسري', ur: 'یاسر الدوسری' },
  'nasser alqatami': { en: 'Nasser Al Qatami', ar: 'ناصر القطامي' },
  'bandar balilah': { en: 'Bandar Baleela', ar: 'بندر بليلة', ur: 'بندر بلیلہ' },
  'salah albudair': { en: 'Salah Al Budair', ar: 'صلاح البدير', ur: 'صلاح البدیر' },
  'slaah bukhatir': { en: 'Salah Bukhatir', ar: 'صلاح بو خاطر' },
  'abdullah awad al-juhani': { en: 'Abdullah Awad Al Juhany', ar: 'عبد الله الجهني', ur: 'عبد اللہ عواد الجہنی' },
  'abdullah al-johany': { en: 'Abdullah Awad Al Juhany', ar: 'عبد الله الجهني', ur: 'عبد اللہ عواد الجہنی' },
  'abdullah basfar': { en: 'Abdullah Basfar', ar: 'عبد الله بصفر' },
  'abdullah basfer': { en: 'Abdullah Basfar', ar: 'عبد الله بصفر' },
  'abdullah khayyat': { en: 'Abdullah Khayyat', ar: 'عبد الله خياط' },
  'abdullah kamel': { en: 'Abdullah Kamel', ar: 'عبد الله كامل' },
  'abdulmohsen al-qasim': { en: 'Abdulmohsen Al-Qasim', ar: 'عبد المحسن القاسم', ur: 'عبد المحسن القاسم' },
  'abdulmohsin al-obaikan': { en: 'Abdul Mohsin Al-Obaikan', ar: 'عبد المحسن العبيكان' },
  'abu bakr al-shatri': { en: 'Abu Bakr al-Shatri', ar: 'أبو بكر الشاطري' },
  'shaik abu bakr al shatri': { en: 'Abu Bakr al-Shatri', ar: 'أبو بكر الشاطري' },
  'adel al-khalbany': { en: 'Adil al-Kalbani', ar: 'عادل الكلباني' },
  'ahmad al-ajmy': { en: 'Ahmed ibn Ali al-Ajmy', ar: 'أحمد بن علي العجمي', ur: 'احمد علی عجمی' },
  'ahmad nauina': { en: 'Ahmed Naina', ar: 'أحمد نعينع' },
  'ahmad issa al maasaraawi': { en: 'Ahmed Issa El-Maasarawi', ar: 'أحمد عيسى المعصراوي' },
  'ahmad talib bin humaid': { en: 'Ahmed bin Talib Hameed', ar: 'أحمد بن طالب حميد' },
  'ali abdur-rahman al-huthaify': { en: 'Ali Al-Hudhaify', ar: 'علي الحذيفي', ur: 'علی عبد الرحمٰن الحذیفی' },
  'ali alhuthaifi': { en: 'Ali Al-Hudhaify', ar: 'علي الحذيفي', ur: 'علی عبد الرحمٰن الحذیفی' },
  'ali jaber': { en: 'Ali Jaber (imam)', ar: 'علي جابر (إمام)', ur: 'علی جابر' },
  'ayman rushdi swaid': { en: 'Ayman Suwayd', ar: 'أيمن سويد' },
  'fahad al-kandari': { en: 'Fahad Al Kandari', ar: 'فهد الكندري' },
  'fares abbad': { en: 'Fares Abbad', ar: 'فارس عباد' },
  'hani arrifai': { en: 'Hani ar-Rifai', ar: 'هاني الرفاعي' },
  'hazza al-balushi': { en: 'Hazza Al Balushi', ar: 'هزاع البلوشي' },
  'hussain alshaik': { en: 'Hussein Al al-Sheikh', ar: 'حسين آل الشيخ' },
  'idrees abkr': { en: 'Idris Abkar', ar: 'إدريس أبكر' },
  'idris abkar - dua part 1': { en: 'Idris Abkar', ar: 'إدريس أبكر' },
  'islam sobhi': { en: 'Islam Sobhi', ar: 'إسلام صبحي' },
  'khaled al-qahtani': { en: 'Khalid Al Qahtani', ar: 'خالد القحطاني' },
  'khalid al-qahtani': { en: 'Khalid Al Qahtani', ar: 'خالد القحطاني' },
  'khalid al-jileel': { en: 'Khalid Al-Jaleel', ar: 'خالد الجليل' },
  'khalid algamdi': { en: 'Khalid al-Ghamdi', ar: 'خالد الغامدي' },
  'mahmoud ali albanna': { en: 'Mahmoud Ali al-Banna', ar: 'محمود علي البنا' },
  'mansour al-salemi': { en: 'Mansour Al-Salimi', ar: 'منصور السالمي' },
  'mohammad al-tablaway': { en: 'Mohamed Mahmoud Tablawi', ar: 'محمد محمود الطبلاوي' },
  'mohammad refat': { en: 'Muhammad Rifat', ar: 'محمد رفعت' },
  'mohammed al-lohaidan': { en: 'Muhammad Al-Luhaidan', ar: 'محمد اللحيدان' },
  'mohammed ayyub': { en: 'Muhammad Ayyub', ar: 'محمد أيوب', ur: 'محمد ایوب' },
  'mohammed jibreel': { en: 'Muhammad Jibril', ar: 'محمد جبريل' },
  'mustafa ismail': { en: 'Mustafa Ismail (Qari)', ar: 'مصطفى إسماعيل (قارئ)' },
  'nabil ar-rifai': { en: 'Nabil Al-Rifai', ar: 'نبيل الرفاعي' },
  'nabil al rifay': { en: 'Nabil Al-Rifai', ar: 'نبيل الرفاعي' },
  'noreen mohammad siddiq': { en: 'Noreen Muhammad Siddiq', ar: 'نورين محمد صديق' },
  'omar al-qazabri': { en: 'Omar Al Kazabri', ar: 'عمر القزابري' },
  'raad al kurdi': { en: 'Raad Mohammad Al Kurdi', ar: 'رعد محمد الكردي' },
  'saleh al-talib': { en: 'Saleh Al-Talib', ar: 'صالح آل طالب' },
  'tawfeeq as-sayegh': { en: 'Tawfeeq Al-Sayegh', ar: 'توفيق الصائغ' },
  'tawfiq sayegh': { en: 'Tawfeeq Al-Sayegh', ar: 'توفيق الصائغ' },
  'wadeea al-yamani': { en: 'Wadih Al-Yamani', ar: 'وديع اليمني' },
  'yahya hawwa': { en: 'Yahya Hawwa', ar: 'يحيى حوى' },
  'abdulrasheed soufi': { en: 'Abdul Rashid Sufi', ar: 'عبد الرشيد صوفي' },
  'alzain mohammad ahmad': { en: 'Al-Zain Muhammad Ahmad', ar: 'الزين محمد أحمد' },
  'aloyoon al-koshi': { en: 'Laayoun El Kouchi', ar: 'العيون الكوشي' },
  'addokali mohammad alalim': { en: 'Al-Dokali Muhammad Al-Alim', ar: 'الدوكالي محمد العالم' },
  'muhammad raza saqib mustafai': { en: 'Muhammad Raza Saqib Mustafai', ur: 'محمد رضا ثاقب مصطفائی' },
  'mufti ajmal raza qadri': { en: 'Ajmal Raza Qadri', ur: 'اجمل رضا قادری' },
  'pir naseer ud din naseer ra - taleemat e aulia - kot najeeb': { en: 'Naseeruddin Naseer Gilani', ur: 'نصیر الدین نصیر گیلانی' },
  'maulana makki al hijazi': { en: 'Makki al-Hijazi', ur: 'مکی الحجازی' },
  'qari muhammad haneef multani': { en: 'Qari Hanif Multani', ur: 'قاری حنیف ملتانی' },
  'abdelbari al-toubayti': { en: 'Abdul Bari Al-Thubaity', ar: 'عبد الباري الثبيتي' },
  'ibrahim al-akdar': { en: 'Ibrahim Al-Akhdar', ar: 'إبراهيم الأخضر' },
  'ibrahim al-jebreen': { en: 'Ibrahim Al-Jibrin', ar: 'إبراهيم الجبرين' },
  'mohammad rashad alshareef': { en: 'Muhammad Rashad al-Sharif', ar: 'محمد رشاد الشريف' },
  'mohammed al-barrak': { en: 'Muhammad Al-Barrak', ar: 'محمد البراك' },
  'salah alhashim': { en: 'Salah Al-Hashem', ar: 'صلاح الهاشم' },
  'shaban al-sayiaad': { en: 'Shaaban Abdel Aziz Al-Sayyad', ar: 'شعبان عبد العزيز الصياد' },
  'zaki daghistani': { en: 'Zaki Daghistani', ar: 'زكي داغستاني' },
  'abdul aziz al-ahmad': { en: 'Abdulaziz Al-Ahmad', ar: 'عبد العزيز الأحمد' },
  'mahmoud abdul hakam': { en: 'Mahmoud Abdel Hakam', ar: 'محمود عبد الحكم' },
  'muamar (from indonesia)': { en: 'Muammar Z.A.', ar: 'معمر زين العاشقين' },
  'pir karam shah al-azhari': { en: 'Muhammad Karam Shah al-Azhari', ur: 'محمد کرم شاہ الازہری' },
  'allama ghulam rasool saeedi': { en: 'Ghulam Rasool Saeedi', ur: 'غلام رسول سعیدی' },
  'allama mufti amjad ali aazmi': { en: 'Amjad Ali Aazmi', ur: 'امجد علی اعظمی' },
};

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function normKey(name) {
  return String(name || '').replace(/\s+/g, ' ').trim().toLowerCase();
}

function isValidImageUrl(url, mime) {
  if (!url || typeof url !== 'string') return false;
  if (!/^https?:\/\//i.test(url)) return false;
  if (BAD_IMAGE_RE.test(url)) return false;
  if (mime && !/^image\/(jpeg|jpg|png|webp)$/i.test(mime)) return false;
  return /\.(jpe?g|png|webp)(?:$|\?)/i.test(url) || /upload\.wikimedia\.org\/wikipedia\/commons\/thumb\//i.test(url);
}

async function fetchWithRetry(url, options = {}, retries = 2) {
  for (let attempt = 0; attempt <= retries; attempt++) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        ...options,
        signal: controller.signal,
        headers: {
          'User-Agent': USER_AGENT,
          Accept: 'application/json',
          ...(options.headers || {}),
        },
      });
      clearTimeout(timer);
      if (res.status === 429 && attempt < retries) {
        const ra = parseInt(res.headers.get('retry-after') || '2', 10);
        await sleep(Math.min(5000, Math.max(1000, ra * 1000)));
        continue;
      }
      return res;
    } catch {
      clearTimeout(timer);
      if (attempt < retries) await sleep(600);
    }
  }
  return null;
}

async function fetchJson(url) {
  const res = await fetchWithRetry(url);
  if (!res || !res.ok) return null;
  try {
    return await res.json();
  } catch {
    return null;
  }
}

async function verifyImageHttp200(url) {
  if (!url) return false;
  const res = await fetchWithRetry(
    url,
    {
      method: 'HEAD',
      redirect: 'follow',
      headers: { Accept: 'image/*,*/*;q=0.8' },
    },
    1
  );
  if (res && res.ok) {
    const ct = (res.headers.get('content-type') || '').toLowerCase();
    if (ct.startsWith('image/') && !ct.includes('svg')) return true;
  }
  if (res && (res.status === 405 || res.status === 403)) {
    const get = await fetchWithRetry(
      url,
      {
        method: 'GET',
        redirect: 'follow',
        headers: { Accept: 'image/*,*/*;q=0.8', Range: 'bytes=0-64' },
      },
      1
    );
    if (get && get.ok) {
      const ct = (get.headers.get('content-type') || '').toLowerCase();
      if (ct.startsWith('image/') && !ct.includes('svg')) return true;
    }
  }
  return false;
}

/**
 * Batched Wikipedia pageimages + extract lookup (up to 40 titles per single HTTP call!)
 */
async function batchQueryWikipedia(lang, titlePairs) {
  // titlePairs: Array<{ entityId, title, isHint }>
  const results = new Map(); // entityId -> { url, source, matchedTitle }
  const chunkSize = 35;

  for (let i = 0; i < titlePairs.length; i += chunkSize) {
    const chunk = titlePairs.slice(i, i + chunkSize);
    const uniqueTitles = Array.from(new Set(chunk.map((c) => c.title)));
    const apiUrl =
      `https://${lang}.wikipedia.org/w/api.php?action=query&format=json&redirects=1&prop=pageimages|extracts&exintro=1&explaintext=1&exchars=320&piprop=thumbnail|original&pithumbsize=600&titles=${encodeURIComponent(uniqueTitles.join('|'))}`;
    const data = await fetchJson(apiUrl);
    if (!data?.query?.pages) continue;

    // Build normalized + redirect maps
    const normMap = new Map();
    for (const n of data.query.normalized || []) {
      normMap.set(n.from, n.to);
    }
    const redirMap = new Map();
    for (const r of data.query.redirects || []) {
      redirMap.set(r.from, r.to);
    }

    const pageByTitle = new Map();
    for (const page of Object.values(data.query.pages)) {
      if (page && page.title && !('missing' in page)) {
        pageByTitle.set(page.title, page);
      }
    }

    for (const item of chunk) {
      if (results.has(item.entityId)) continue;
      let t = item.title;
      if (normMap.has(t)) t = normMap.get(t);
      if (redirMap.has(t)) t = redirMap.get(t);
      const page = pageByTitle.get(t);
      if (!page) continue;

      const extract = String(page.extract || '');
      if (!item.isHint && !PERSON_EXTRACT_RE.test(`${page.title} ${extract}`)) {
        continue;
      }

      const stripUtm = (u) => (u ? u.split('?')[0] : null);
      const thumb = stripUtm(page.thumbnail?.source);
      const orig = stripUtm(page.original?.source);
      const chosen =
        thumb && isValidImageUrl(thumb)
          ? thumb
          : orig && isValidImageUrl(orig)
          ? orig
          : null;

      if (chosen) {
        results.set(item.entityId, {
          url: chosen,
          source: `${lang}.wikipedia.org`,
          matchedTitle: page.title,
        });
      }
    }
    await sleep(120);
  }
  return results;
}

/**
 * Tier 4 fallback: Wikimedia Commons Image Search API with strict name token match.
 */
async function searchWikimediaCommonsStrict(scholarName) {
  const clean = scholarName.replace(/[^A-Za-z\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
  const tokens = clean
    .toLowerCase()
    .split(/[\s-]+/)
    .filter((t) => t.length >= 4 && !/^(abdul|mohammad|mohammed|muhammad|ahmed|ahmad|abdullah|sheikh|shaykh|imam|qari|mufti|allama|maulana)$/.test(t));
  if (tokens.length === 0) return null;

  const url =
    `https://commons.wikimedia.org/w/api.php?action=query&generator=search&gsrnamespace=6&gsrlimit=5&gsrsearch=${encodeURIComponent(clean)}&prop=imageinfo&iiprop=url|mime|size&iiurlwidth=600&format=json`;
  const data = await fetchJson(url);
  const pages = data?.query?.pages ? Object.values(data.query.pages) : [];
  for (const page of pages) {
    const title = String(page?.title || '');
    const info = page?.imageinfo?.[0];
    if (!info) continue;
    if ((info.width && info.width < 150) || (info.height && info.height < 150)) continue;
    if (BAD_IMAGE_RE.test(title)) continue;
    const candidate = (info.thumburl || info.url || '').split('?')[0];
    if (!isValidImageUrl(candidate, info.mime)) continue;

    const low = title.toLowerCase();
    // Require BOTH the first name (or a 2nd distinctive token) AND surname to appear in Commons filename
    const allTokens = clean.toLowerCase().split(/[\s-]+/).filter((t) => t.length >= 3);
    const first = allTokens[0];
    const surname = tokens[tokens.length - 1];
    if (!low.includes(surname)) continue;
    if (first && first !== surname && !low.includes(first.slice(0, 4))) continue;
    // Also reject non-portrait scenes (mosque, kitab, book, manuscript, page, cover)
    if (/(mosque|masjid|kaaba|minaret|manuscript|book|cover|page|grave|tomb|shrine|mazar|darbar|gate|building|mausoleum|divan|ironwork|library)/i.test(low)) {
      continue;
    }

    return { url: candidate, source: 'commons.wikimedia.org', matchedTitle: title };
  }
  return null;
}

async function fetchAllSupabaseRows(table, select) {
  const all = [];
  const pageSize = 300;
  let offset = 0;
  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY}`,
  };
  while (true) {
    const url = `${SUPABASE_URL}/rest/v1/${table}?select=${encodeURIComponent(select)}&limit=${pageSize}&offset=${offset}`;
    const res = await fetchWithRetry(url, { headers });
    if (!res || !res.ok) break;
    const rows = await res.json();
    if (!Array.isArray(rows) || rows.length === 0) break;
    all.push(...rows);
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}

async function runPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  async function next() {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => next()));
  return results;
}

async function checkArchiveMetadataRealCover(identifier) {
  const data = await fetchJson(`https://archive.org/metadata/${encodeURIComponent(identifier)}`);
  const files = Array.isArray(data?.files) ? data.files : [];
  for (const f of files) {
    const name = String(f?.name || '');
    if (!/\.(jpe?g)$/i.test(name)) continue;
    if (/(spectrogram|waveform|thumb|itemimage|__ia_thumb|_spectrogram)/i.test(name)) continue;
    const url = `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(name)}`;
    if (await verifyImageHttp200(url)) return url;
  }
  return null;
}

function sqlEscape(str) {
  return `'${String(str).replace(/'/g, "''")}'`;
}

async function main() {
  console.log('=== Lawaih Scholar Portrait Fetcher & Waveform Audit ===');
  console.log('Supabase:', SUPABASE_URL);

  const [reciters, authors] = await Promise.all([
    fetchAllSupabaseRows('public_verified_reciters', 'id,name,slug,avatar_url'),
    fetchAllSupabaseRows('public_verified_authors', 'id,name,slug,avatar_url'),
  ]);
  console.log(`Loaded ${reciters.length} reciters and ${authors.length} authors from Supabase.`);

  const allPeople = [
    ...reciters.map((r) => ({ ...r, kind: 'reciter' })),
    ...authors.map((a) => ({ ...a, kind: 'author' })),
  ].filter((p) => p.name && p.name.trim().length >= 3 && !NON_PERSON_RE.test(p.name));

  // Build lookup queues for Priority 1 (EN), Priority 2 (UR), Priority 3 (AR)
  const enPairs = [];
  const urPairs = [];
  const arPairs = [];

  for (const p of allPeople) {
    const key = normKey(p.name);
    const hint = WIKI_TITLE_HINTS[key];
    if (hint?.en) enPairs.push({ entityId: p.id, title: hint.en, isHint: true });
    enPairs.push({ entityId: p.id, title: p.name.trim(), isHint: false });

    if (hint?.ur) urPairs.push({ entityId: p.id, title: hint.ur, isHint: true });
    if (hint?.ar) arPairs.push({ entityId: p.id, title: hint.ar, isHint: true });
  }

  // Priority 1: English Wikipedia
  console.log(`Querying English Wikipedia (batched ${enPairs.length} titles)...`);
  const enMatches = await batchQueryWikipedia('en', enPairs);

  // Priority 2: Urdu Wikipedia (for unmatched)
  const remainingUr = urPairs.filter((p) => !enMatches.has(p.entityId));
  console.log(`Querying Urdu Wikipedia (batched ${remainingUr.length} titles)...`);
  const urMatches = await batchQueryWikipedia('ur', remainingUr);

  // Priority 3: Arabic Wikipedia (for unmatched)
  const remainingAr = arPairs.filter((p) => !enMatches.has(p.entityId) && !urMatches.has(p.entityId));
  console.log(`Querying Arabic Wikipedia (batched ${remainingAr.length} titles)...`);
  const arMatches = await batchQueryWikipedia('ar', remainingAr);

  const rawMatches = new Map();
  for (const [id, m] of enMatches) rawMatches.set(id, m);
  for (const [id, m] of urMatches) if (!rawMatches.has(id)) rawMatches.set(id, m);
  for (const [id, m] of arMatches) if (!rawMatches.has(id)) rawMatches.set(id, m);

  // Priority 4: Wikimedia Commons strict portrait search for prominent unmatched scholars (hinted or multi-word names)
  const unmatchedForCommons = allPeople.filter(
    (p) => !rawMatches.has(p.id) && p.kind === 'reciter' && WIKI_TITLE_HINTS[normKey(p.name)]
  );
  console.log(`Checking Wikimedia Commons for ${unmatchedForCommons.length} remaining prominent scholars...`);
  for (const p of unmatchedForCommons) {
    const hint = WIKI_TITLE_HINTS[normKey(p.name)];
    const hit = await searchWikimediaCommonsStrict(hint?.en || p.name);
    if (hit) rawMatches.set(p.id, hit);
    await sleep(220);
  }

  // Verify EVERY candidate image URL returns HTTP 200 with image/*
  console.log(`Verifying HTTP 200 on ${rawMatches.size} candidate portrait URLs...`);
  const entries = Array.from(rawMatches.entries());
  const byId = {};
  const bySlug = {};
  const verifiedReciters = [];
  const verifiedAuthors = [];
  const personById = new Map(allPeople.map((p) => [p.id, p]));

  await runPool(entries, 3, async ([entityId, match]) => {
    const ok = await verifyImageHttp200(match.url);
    if (!ok) {
      console.log(`  [SKIP !=200] ${personById.get(entityId)?.name} -> ${match.url}`);
      return;
    }
    const person = personById.get(entityId);
    if (!person) return;
    byId[person.id] = match.url;
    if (person.slug) bySlug[person.slug.toLowerCase()] = match.url;
    if (person.kind === 'reciter') {
      verifiedReciters.push({ person, ...match });
    } else {
      verifiedAuthors.push({ person, ...match });
    }
    console.log(`  [HTTP 200] ${person.name} -> ${match.source} (${match.matchedTitle})`);
  });

  // Audit Archive.org waveform audio tracks
  const headers = {
    apikey: SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY,
    Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY || SUPABASE_ANON_KEY}`,
  };
  const badTracksRes = await fetchWithRetry(
    `${SUPABASE_URL}/rest/v1/public_verified_tracks?select=id,title,cover_url,audio_64k_url&or=(cover_url.ilike.*archive.org/services/img*,cover_url.ilike.*spectrogram*,cover_url.ilike.*waveform*)&limit=500`,
    { headers }
  );
  const badTracks = badTracksRes && badTracksRes.ok ? await badTracksRes.json() : [];
  const uniqueArchiveIds = new Set();
  for (const t of badTracks) {
    const m = String(t.cover_url || t.audio_64k_url || '').match(
      /archive\.org\/(?:services\/img|download|details|metadata)\/([^/?#]+)/i
    );
    if (m && m[1]) uniqueArchiveIds.add(m[1]);
  }
  const archiveRealCovers = {};
  for (const identifier of Array.from(uniqueArchiveIds).slice(0, 40)) {
    const realJpg = await checkArchiveMetadataRealCover(identifier);
    if (realJpg) {
      archiveRealCovers[identifier] = realJpg;
      console.log(`  [ARCHIVE REAL JPG] ${identifier} -> ${realJpg}`);
    }
  }

  // Write runtime JSON registry consumed immediately by catalogService.ts
  const dataDir = path.join(process.cwd(), 'src', 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const outJsonPath = path.join(dataDir, 'scholarPortraits.json');
  fs.writeFileSync(
    outJsonPath,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        totalRecitersChecked: reciters.length,
        totalPortraitsFound: verifiedReciters.length,
        totalAuthorPortraitsFound: verifiedAuthors.length,
        byId,
        bySlug,
        archiveRealAudioCovers: archiveRealCovers,
      },
      null,
      2
    )
  );

  // Write idempotent SQL script for Supabase
  const sqlLines = [
    '-- ============================================================================',
    '-- Lawaih P4: Ban Archive.org Audio Waveforms, Populate Real Scholar Portraits,',
    '-- and Clean Raw Hyphenated Audio Track Titles',
    `-- Generated: ${new Date().toISOString()}`,
    '-- ============================================================================',
    '',
    '-- 1. Clear ALL archive.org/services/img, spectrogram, waveform, and legacy /api/art thumbnails on audio tracks',
    'UPDATE public.tracks',
    'SET cover_url = NULL',
    "WHERE cover_url ILIKE '%archive.org/services/img/%'",
    "   OR cover_url ILIKE '%spectrogram%'",
    "   OR cover_url ILIKE '%waveform%'",
    "   OR cover_url ILIKE '%/api/art/%';",
    '',
    '-- 2. Clear legacy /api/art/ synthetic star avatars on reciters',
    'UPDATE public.reciters',
    'SET avatar_url = NULL',
    "WHERE avatar_url ILIKE '%/api/art/%'",
    "   OR avatar_url ILIKE '%archive.org/services/img/%';",
    '',
    '-- 3. Clean raw filename-style track titles (strip .mp3/.ogg, leading track numbers, and hyphens/underscores)',
    'UPDATE public.tracks',
    "SET title = TRIM(REGEXP_REPLACE(REGEXP_REPLACE(REGEXP_REPLACE(title, '\\.(mp3|ogg|wav|m4a|aac|flac)$', '', 'i'), '^\\d{1,4}[\\s._-]+', ''), '[_-]+', ' ', 'g'))",
    "WHERE title ~* '\\.(mp3|ogg|wav|m4a)$' OR title ~ '^[0-9]{2,4}[\\s._-]' OR title ~ '[A-Za-z]-[A-Za-z]-[A-Za-z]' OR title LIKE '%_%';",
    '',
    `-- 4. Update ${verifiedReciters.length} verified Scholar / Qari portrait URLs (HTTP 200 verified)`,
  ];

  for (const item of verifiedReciters) {
    sqlLines.push(
      `UPDATE public.reciters SET avatar_url = ${sqlEscape(item.url)} WHERE id = ${sqlEscape(item.person.id)}; -- ${item.person.name}`
    );
  }
  for (const item of verifiedAuthors) {
    sqlLines.push(
      `UPDATE public.authors SET avatar_url = ${sqlEscape(item.url)} WHERE id = ${sqlEscape(item.person.id)}; -- ${item.person.name}`
    );
  }
  for (const [identifier, jpgUrl] of Object.entries(archiveRealCovers)) {
    sqlLines.push(
      `UPDATE public.tracks SET cover_url = ${sqlEscape(jpgUrl)} WHERE audio_64k_url ILIKE ${sqlEscape('%/' + identifier + '/%')};`
    );
  }

  const sqlPath = path.join(process.cwd(), 'supabase', 'p4_portraits_and_audio_cleanup.sql');
  fs.writeFileSync(sqlPath, sqlLines.join('\n') + '\n');

  // If SUPABASE_SERVICE_ROLE_KEY is provided, also write directly to Supabase!
  if (SUPABASE_SERVICE_ROLE_KEY) {
    const adminHeaders = {
      apikey: SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${SUPABASE_SERVICE_ROLE_KEY}`,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal',
    };
    for (const pattern of ['*archive.org/services/img*', '*spectrogram*', '*waveform*']) {
      await fetchWithRetry(
        `${SUPABASE_URL}/rest/v1/tracks?cover_url=ilike.${encodeURIComponent(pattern)}`,
        { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ cover_url: null }) }
      );
    }
    for (const item of verifiedReciters) {
      await fetchWithRetry(
        `${SUPABASE_URL}/rest/v1/reciters?id=eq.${encodeURIComponent(item.person.id)}`,
        { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ avatar_url: item.url }) }
      );
    }
    console.log(`Direct Supabase DB updates written for ${verifiedReciters.length} reciters.`);
  }

  console.log('\n=== SUMMARY REPORT ===');
  console.log(`Scholars / Qaris scanned: ${reciters.length}`);
  console.log(`Real HTTP-200 Scholar / Qari portraits fetched: ${verifiedReciters.length}`);
  console.log(`Real HTTP-200 Author portraits fetched: ${verifiedAuthors.length}`);
  console.log(`Archive.org waveform audio tracks detected: ${badTracks.length}`);
  console.log(`Archive.org real non-waveform JPG covers found: ${Object.keys(archiveRealCovers).length}`);
  console.log(`Runtime registry: ${outJsonPath}`);
  console.log(`Supabase SQL: ${sqlPath}`);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
