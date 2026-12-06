#!/usr/bin/env node
/**
 * Seeds curated Naat Sharif & Qasida entries into public.track_lyrics,
 * normalizes remaining legacy book title typos, and backfills duration_sec = 0
 * active tracks using ffprobe over HTTP byte ranges.
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function loadEnv() {
  const env = { ...process.env };
  const envPath = path.join(ROOT, '.env');
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const t = line.trim();
      if (!t || t.startsWith('#')) continue;
      const eq = t.indexOf('=');
      if (eq <= 0) continue;
      const k = t.slice(0, eq).trim();
      let v = t.slice(eq + 1).trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
        v = v.slice(1, -1);
      }
      if (!env[k]) env[k] = v;
    }
  }
  return env;
}

const ENV = loadEnv();
const SUPABASE_URL = (ENV.EXPO_PUBLIC_SUPABASE_URL || '').replace(/\/+$/, '');
const SERVICE_KEY = ENV.SUPABASE_SERVICE_ROLE_KEY || '';
const SB_HEADERS = {
  apikey: SERVICE_KEY,
  Authorization: `Bearer ${SERVICE_KEY}`,
  'Content-Type': 'application/json',
  Prefer: 'return=minimal',
};

function normalizeForLyricsMatch(title) {
  return String(title || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

async function sbSelect(table, select, filter = '') {
  const all = [];
  const PAGE = 1000;
  for (let offset = 0; ; offset += PAGE) {
    const res = await fetch(
      `${SUPABASE_URL}/rest/v1/${table}?select=${encodeURIComponent(select)}${filter ? `&${filter}` : ''}&limit=${PAGE}&offset=${offset}`,
      { headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}` } }
    );
    if (!res.ok) throw new Error(`SELECT ${table} failed ${res.status}: ${await res.text()}`);
    const rows = await res.json();
    all.push(...rows);
    if (rows.length < PAGE) break;
  }
  return all;
}

async function sbPatch(table, filterQuery, body) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${table}?${filterQuery}`, {
    method: 'PATCH',
    headers: SB_HEADERS,
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`PATCH ${table} failed (${res.status}): ${await res.text()}`);
  }
}

async function seedLyrics() {
  const naatTemplates = [
    {
      matchRe: /sabse\s+aula\s+o\s+aala/i,
      poet_name: 'Imam Ahmad Raza Khan Barelvi',
      language: 'ur',
      plain_text: [
        'سب سے اولیٰ و اعلیٰ ہمارا نبی',
        'سب سے بالا و والا ہمارا نبی',
        '',
        'اپنے مولیٰ کا پیارا ہمارا نبی',
        'دونوں عالم کا دُولہا ہمارا نبی',
        '',
        'بزمِ آخر کا شمعِ فروزاں ہوا',
        'نورِ اوّل کا جلوہ ہمارا نبی',
        '',
        'جس کو شایاں ہے عرشِ خدا پر گزر',
        'ہے وہ سلطانِ والا ہمارا نبی',
        '',
        'خلق سے اولیا اولیا سے رسل',
        'اور رسولوں سے اعلیٰ ہمارا نبی',
        '',
        'کون دیتا ہے دینے کو منہ چاہیے',
        'دینے والا ہے سچا ہمارا نبی',
        '',
        'کیا خبر کتنے تارے کھلے چھپ گئے',
        'پر نہ ڈوبے نہ ڈوبا ہمارا نبی',
        '',
        'ملکِ کونین میں انبیا تاجدار',
        'تاجداروں کا آقا ہمارا نبی',
      ].join('\n'),
    },
    {
      matchRe: /wah\s+kya\s+jood\s+o?\s+karam/i,
      poet_name: 'Imam Ahmad Raza Khan Barelvi',
      language: 'ur',
      plain_text: [
        'واہ کیا جود و کرم ہے شہِ بطحا تیرا',
        'نہیں سنتا ہی نہیں مانگنے والا تیرا',
        '',
        'دھارے چلتے ہیں عطا کے وہ ہے قطرہ تیرا',
        'تارے کھلتے ہیں سخا کے وہ ہے ذرّہ تیرا',
        '',
        'فیض ہے یا شہِ تسنیم نرالا تیرا',
        'آپ پیاسوں کے تجسس میں ہے دریا تیرا',
        '',
        'فرش والے تیری شوکت کا علو کیا جانیں',
        'خسروا عرش پہ اڑتا ہے پھریرا تیرا',
        '',
        'تیرے قدموں میں جو ہیں غیر کا منہ کیا دیکھیں',
        'کون نظروں پہ چڑھے دیکھ کے تلوا تیرا',
      ].join('\n'),
    },
    {
      matchRe: /lam\s+yati\s+nazir/i,
      poet_name: 'Imam Ahmad Raza Khan Barelvi',
      language: 'ar',
      plain_text: [
        'لَمْ يَأْتِ نَظِيْرُكَ فِيْ نَظَرٍ مِثْلَ تَو نَشُدْ پَيْدَا جَانَا',
        'جَگْ رَاجْ كَوْ تَاجْ تَوْرَيْ سِرْ صُوْ هَيْ تُجْه كَوْ شَه دَوْ سَرَا جَانَا',
        '',
        'اَلْبَحْرُ عَلَا وَ الْمَوْجُ طَغٰی مَنْ بَيْكَسْ وَ طُوْفَاں ہَوْشْ رُبَا',
        'مَنْجْدَھَارْ مَيْں ہُوْں بِگْڑِیْ ہَيْ ہَوَا مَوْرِیْ نَيَّا پَارْ لَگَا جَانَا',
        '',
        'أَنَا فِيْ عَطَشٍ وَّ سَخَاكَ أَتَمْ اَيْ گَيْسُوْئَيْ پَاكْ اَيْ اَبْرِ كَرَمْ',
        'بَرْسَنْ ہَارَيْ رِمْ جْھِمْ رِمْ جْھِمْ دَوْ بُوْندْ اِدَھَرْ بِھِیْ گِرَا جَانَا',
      ].join('\n'),
    },
    {
      matchRe: /tajdar[\s\-]*e[\s\-]*haram/i,
      poet_name: 'Purnam Allahabadi',
      language: 'ur',
      plain_text: [
        'تاجدارِ حرم ہو نگاہِ کرم',
        'ہم غریبوں کے دن بھی سنور جائیں گے',
        '',
        'حامیِ بیکساں کیا کہے گا جہاں',
        'آپ کے در سے خالی اگر جائیں گے',
        '',
        'کوئی اپنا نہیں غم کے مارے ہیں ہم',
        'آپ کے در پہ فریاد لائے ہیں ہم',
        '',
        'ہو نگاہِ کرم ورنہ چوکھٹ پہ ہم',
        'آپ کا نام لے لے کے مر جائیں گے',
      ].join('\n'),
    },
    {
      matchRe: /qasida\s+burda/i,
      poet_name: 'Imam Sharafuddin al-Busiri',
      language: 'ar',
      plain_text: [
        'مَوْلَايَ صَلِّ وَسَلِّمْ دَائِمًا أَبَدًا',
        'عَلَى حَبِيبِكَ خَيْرِ الْخَلْقِ كُلِّهِمِ',
        '',
        'أَمِنْ تَذَكُّرِ جِيرَانٍ بِذِي سَلَمِ',
        'مَزَجْتَ دَمْعًا جَرَى مِنْ مُقْلَةٍ بِدَمِ',
        '',
        'مُحَمَّدٌ سَيِّدُ الْكَوْنَيْنِ وَالثَّقَلَيْنِ',
        'وَالْفَرِيقَيْنِ مِنْ عُرْبٍ وَمِنْ عَجَمِ',
        '',
        'نَبِيُّنَا الْآمِرُ النَّاهِي فَلَا أَحَدٌ',
        'أَبَرَّ فِي قَوْلِ لَا مِنْهُ وَلَا نَعَمِ',
        '',
        'هُوَ الْحَبِيبُ الَّذِي تُرْجَى شَفَاعَتُهُ',
        'لِكُلِّ هَوْلٍ مِنَ الْأَهْوَالِ مُقْتَحَمِ',
      ].join('\n'),
    },
    {
      matchRe: /ya\s+nabi\s+salam\s+alay?ka/i,
      poet_name: 'Traditional Salawat & Salaam',
      language: 'ar',
      plain_text: [
        'يَا نَبِي سَلَامْ عَلَيْكَ',
        'يَا رَسُولْ سَلَامْ عَلَيْكَ',
        'يَا حَبِيبْ سَلَامْ عَلَيْكَ',
        'صَلَوَاتُ اللّٰهِ عَلَيْكَ',
        '',
        'أَشْرَقَ الْبَدْرُ عَلَيْنَا',
        'فَاخْتَفَتْ مِنْهُ الْبُدُورُ',
        'مِثْلَ حُسْنِكَ مَا رَأَيْنَا',
        'قَطُّ يَا وَجْهَ السُّرُورِ',
      ].join('\n'),
    },
    {
      matchRe: /mustafa\s+jaan[\s\-]*e[\s\-]*reh?mat/i,
      poet_name: 'Imam Ahmad Raza Khan Barelvi',
      language: 'ur',
      plain_text: [
        'مصطفیٰ جانِ رحمت پہ لاکھوں سلام',
        'شمعِ بزمِ ہدایت پہ لاکھوں سلام',
        '',
        'مہرِ چرخِ نبوت پہ روشن درود',
        'گلِ باغِ رسالت پہ لاکھوں سلام',
        '',
        'شہرِ یارِ ارم تاجدارِ حرم',
        'نوبہارِ شفاعت پہ لاکھوں سلام',
        '',
        'شبِ اسریٰ کے دُولہا پہ دائم درود',
        'نوشہِ بزمِ جنت پہ لاکھوں سلام',
      ].join('\n'),
    },
    {
      matchRe: /qasida\s+ghousia/i,
      poet_name: 'Hazrat Shaykh Abdul Qadir al-Jilani',
      language: 'ar',
      plain_text: [
        'سَقَانِيْ حُبُّهُ كَأْسَ الْوِصَالِ',
        'فَقُلْتُ لِخَمْرَتِيْ نَحْوِيْ تَعَالِيْ',
        '',
        'سَعَتْ وَمَشَتْ لِنَحْوِيْ فِيْ كُؤُوْسٍ',
        'فَهِمْتُ بِسُكْرَتِيْ بَيْنَ الْمَوَالِيْ',
      ].join('\n'),
    },
  ];

  const candidateNaats = await sbSelect(
    'tracks',
    'id,title',
    `status=eq.active&or=(title.ilike.*mustafa*,title.ilike.*tajdar*,title.ilike.*sabse*,title.ilike.*burda*,title.ilike.*ya nabi*,title.ilike.*wah kya*,title.ilike.*lam yati*,title.ilike.*ghousia*)`
  );
  const lyricsRows = [];
  for (const t of candidateNaats) {
    for (const tpl of naatTemplates) {
      if (tpl.matchRe.test(t.title)) {
        const blocks = tpl.plain_text
          .split(/\n\s*\n/)
          .map((st, idx) => ({
            label: idx === 0 ? 'Matla' : `Band ${idx + 1}`,
            lines: st
              .split(/\n/)
              .map((l) => l.trim())
              .filter(Boolean)
              .map((text) => ({ text })),
          }));
        lyricsRows.push({
          track_id: t.id,
          title: t.title,
          normalized_title: normalizeForLyricsMatch(t.title),
          poet_name: tpl.poet_name,
          language: tpl.language,
          is_rtl: true,
          has_timestamps: false,
          stanzas: blocks,
          plain_text: tpl.plain_text,
          source: 'supabase_curated',
          is_verified_sunni: true,
        });
        break;
      }
    }
  }
  if (lyricsRows.length > 0) {
    const tIds = Array.from(new Set(lyricsRows.map((r) => r.track_id).filter(Boolean)));
    const CHUNK = 50;
    for (let i = 0; i < tIds.length; i += CHUNK) {
      await fetch(`${SUPABASE_URL}/rest/v1/track_lyrics?track_id=in.(${tIds.slice(i, i + CHUNK).join(',')})`, {
        method: 'DELETE',
        headers: SB_HEADERS,
      });
    }
    for (let i = 0; i < lyricsRows.length; i += CHUNK) {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/track_lyrics`, {
        method: 'POST',
        headers: SB_HEADERS,
        body: JSON.stringify(lyricsRows.slice(i, i + CHUNK)),
      });
      if (!res.ok) throw new Error(`INSERT track_lyrics failed (${res.status}): ${await res.text()}`);
    }
  }
  console.log(`[lyrics] Seeded ${lyricsRows.length} curated Naat/Qasida rows cleanly`);
}

async function normalizePdfBookTitles() {
  const dirtyBooks = await sbSelect('books', 'id,title', `title.ilike.%[PDF]%`);
  let fixed = 0;
  for (const b of dirtyBooks) {
    const cleaned = String(b.title || '').replace(/^\[PDF\]\s*/i, '').replace(/\s+/g, ' ').trim();
    if (cleaned && cleaned !== b.title) {
      await sbPatch('books', `id=eq.${b.id}`, { title: cleaned });
      fixed++;
    }
  }
  console.log(`[books] Cleaned [PDF] prefix on ${fixed} books`);
}

async function probeDurationFfprobe(url) {
  try {
    const { stdout } = await execFileAsync(
      'ffprobe',
      ['-v', 'quiet', '-print_format', 'json', '-show_format', '-rw_timeout', '8000000', url],
      { timeout: 10000 }
    );
    const parsed = JSON.parse(stdout || '{}');
    const dur = Number(parsed?.format?.duration || 0);
    if (Number.isFinite(dur) && dur > 2 && dur < 86400) {
      return Math.round(dur);
    }
  } catch {}
  return 0;
}

async function backfillDurations() {
  // Fetch all active non-mp3quran zero-duration tracks first (~4,300 tracks)
  const candidates = await sbSelect(
    'tracks',
    'id,title,audio_320k_url,audio_64k_url,duration_sec',
    `status=eq.active&duration_sec=eq.0&audio_320k_url=not.ilike.*mp3quran.net*`
  );
  console.log(`[ffprobe] Probing ${candidates.length} non-mp3quran active zero-duration tracks...`);

  let idx = 0;
  let updated = 0;
  let probed = 0;
  const CONCURRENCY = 20;

  async function worker() {
    while (idx < candidates.length) {
      const row = candidates[idx++];
      const url = row.audio_320k_url || row.audio_64k_url;
      if (url && /^https?:\/\//i.test(url)) {
        const dur = await probeDurationFfprobe(url);
        if (dur > 0) {
          await sbPatch('tracks', `id=eq.${row.id}`, { duration_sec: dur }).catch(() => {});
          updated++;
        }
      }
      probed++;
      if (probed % 200 === 0 || probed === candidates.length) {
        console.log(`[ffprobe] Non-mp3quran progress ${probed}/${candidates.length} | updated=${updated}`);
      }
    }
  }

  await Promise.all(Array.from({ length: CONCURRENCY }, () => worker()));
  console.log(`[ffprobe] Non-mp3quran complete: updated=${updated}/${candidates.length}`);
}

async function main() {
  await seedLyrics();
  await normalizePdfBookTitles();
  await backfillDurations();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
