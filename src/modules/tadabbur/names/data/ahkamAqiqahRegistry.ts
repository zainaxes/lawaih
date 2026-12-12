/**
 * Taffarus Tadabbur — Feature #4: Hanafi Naming & Newborn Guides Registry (`ahkamAqiqahRegistry.ts`)
 *
 * Locks the 4 canonical Ahl-us-Sunnah wal-Jama'ah (Hanafi) Guides:
 *  1. Hanafi Naming Sunnahs & Myths (Preferred names, debunking "bhari/heavy naam", astrology prohibition)
 *  2. Forbidden & Makruh Names (Abdul- prefix rule, negative meanings, stillborn naming, adopted child father-name attribution)
 *  3. Azan & Iqamah in Newborn's Ear (Step-by-step method + Mufti Hassan Attari R2 video)
 *  4. Aqiqah Sunnah Method & Distribution (Boy = 2, Girl = 1, 7th day Sunnah + Maulana Ilyas Qadri & Mufti Akmal R2 videos)
 *
 * All video streams use strictly self-hosted Cloudflare R2 fast-start MP4 keys
 * under `videos/baby-names/<slug>.mp4` resolved via `R2_PUBLIC_BASE_URL` (zero YouTube IDs/URLs).
 */

import type { AhkamAqiqahGuideCard } from '../types/names.types';

export const DEFAULT_NAMES_R2_BASE_URL =
  'https://pub-f18a420606b44f68bb6029fc2ecafc26.r2.dev';

const SAFE_BABY_NAMES_R2_KEY_RE =
  /^videos\/baby-names\/[a-z0-9/_-]+\.(?:mp4|webm|jpg|jpeg|webp|png)$/i;

export function getBabyNamesR2BaseUrl(override?: string): string {
  if (override && override.trim()) {
    return override.trim().replace(/\/+$/, '');
  }
  const viteBase = (import.meta as unknown as { env?: Record<string, string | undefined> })?.env
    ?.VITE_R2_PUBLIC_BASE_URL;
  if (viteBase && viteBase.trim()) {
    return viteBase.trim().replace(/\/+$/, '');
  }
  if (typeof process !== 'undefined' && process.env?.R2_PUBLIC_BASE_URL) {
    return process.env.R2_PUBLIC_BASE_URL.trim().replace(/\/+$/, '');
  }
  return DEFAULT_NAMES_R2_BASE_URL;
}

export function resolveBabyNamesR2VideoUrl(
  r2Key: string | undefined,
  r2BaseUrl?: string
): string | null {
  if (!r2Key) return null;
  const trimmed = r2Key.trim().replace(/^\/+/, '');
  if (!trimmed || trimmed.includes('..') || !SAFE_BABY_NAMES_R2_KEY_RE.test(trimmed)) {
    return null;
  }
  return `${getBabyNamesR2BaseUrl(r2BaseUrl)}/${trimmed}`;
}

export const AHKAM_AQIQAH_GUIDE_REGISTRY: readonly AhkamAqiqahGuideCard[] = [
  {
    id: 'ahkam_naming_sunnahs',
    title: {
      en: 'Hanafi Naming Sunnahs & Myths',
      ur: 'نام رکھنے کی سنتیں اور غلط فہمیوں کا ازالہ',
    },
    subtitle: {
      en: 'Naam Rakhnay Kay Ahkam · Maktaba-tul-Madina',
      ur: 'نام رکھنے کے احکام · مکتبۃ المدینہ',
    },
    summary: {
      en: 'Choose a clear, noble name carrying a righteous meaning—especially names of the Prophets (AS), Sahaba (RA), Sahabiyat (RA), and Abdullah / Abdur Rahman—and reject un-Islamic superstitions.',
      ur: 'بچے کا بامعنی اور پاکیزہ اسلامی نام رکھنا سنت ہے—بالخصوص انبیائے کرام، صحابہ و صحابیات اور عبداللہ و عبدالرحمٰن جیسے بابرکت نام—اور غیر شرعی توہمات سے بچیں۔',
    },
    bullets: [
      {
        en: 'Most beloved names to Allah are Abdullah and Abdur Rahman; naming sons Muhammad or Ahmad for blessing (Tabarruk) is highly virtuous in Hanafi Fiqh.',
        ur: 'اللہ عزوجل کے نزدیک سب سے پسندیدہ نام عبداللہ اور عبدالرحمٰن ہیں، اور برکت کے لیے محمد یا احمد نام رکھنا نہایت مستحب ہے۔',
      },
      {
        en: 'Debunking the "bhari / heavy naam" myth: No blessed name of a Prophet, Sahabi, or Wali ever causes illness or misfortune—this belief has zero basis in Shariah.',
        ur: '"بھاری نام" کی غلط فہمی: انبیاء، صحابہ یا اولیاء کے بابرکت ناموں سے بیماری یا نقصان نہیں ہوتا؛ بھاری نام کا تصور شریعت میں بے اصل ہے۔',
      },
      {
        en: 'Prohibition of astrology & star-based naming: Selecting names by stars ("sitare ke hisab se"), zodiac signs, or fortune calculations is forbidden—rely purely on Islamic meaning.',
        ur: 'ستاروں کے حساب سے نام نکالنے کی ممانعت: علمِ نجوم، برج یا ستارے کے حساب سے نام رکھنا ناجائز ہے—صرف اچھے اسلامی معنی کو معیار بنائیں۔',
      },
    ],
    citationLabel: 'Naam Rakhnay Kay Ahkam · Maktaba-tul-Madina · Darul Ifta Ahlesunnat',
    citationUrl: 'https://www.dawateislami.net',
    r2Key: 'videos/baby-names/naming_sunnahs_hanafi.mp4',
    scholarName: 'Darul Ifta Ahlesunnat',
    videos: [
      {
        id: 'vid_naming_sunnahs_myths',
        title: {
          en: 'Sunnah Naming & Debunking "Bhari Naam" Myths',
          ur: 'نام رکھنے کی سنتیں اور بھاری نام کا رد',
        },
        scholar: 'Darul Ifta Ahlesunnat',
        durationSec: 265,
        r2Key: 'videos/baby-names/naming_sunnahs_hanafi.mp4',
      },
    ],
    orderIndex: 1,
  },
  {
    id: 'ahkam_forbidden_makruh_names',
    title: {
      en: 'Forbidden & Makruh Names',
      ur: 'حرام اور مکروہ ناموں کے شرعی احکام',
    },
    subtitle: {
      en: 'Darul Ifta Ahlesunnat · Fatawa Razawiyyah',
      ur: 'دارالافتاء اہلسنت · فتاویٰ رضویہ',
    },
    summary: {
      en: 'Attributes exclusive to Allah require the Abdul- prefix, negative or tyrannical names are impermissible, stillborn infants should be named, and an adopted child keeps their biological father’s lineage.',
      ur: 'اللہ کے خاص ناموں پر "عبد" کی اضافت لازم ہے، برے معنی والے نام ممنوع ہیں، مردہ پیدا ہونے والے بچے کا نام رکھا جائے، اور گود لیے بچے کی نسبت حقیقی والد ہی کی طرف رہے گی۔',
    },
    bullets: [
      {
        en: 'Abdul- prefix rule: Allah-exclusive attributes (Rahman, Khaliq, Quddus, Razzaq, Ahad, Samad, Qayyum) are Haram standalone—always prefix as Abdul Rahman, Abdul Khaliq, or Abdus Samad.',
        ur: 'اضافتِ عبد کا حکم: اسمائے خاصہ الٰہیہ (رحمٰن، خالق، قدوس، رزاق، احد، صمد، قیوم) تنہا رکھنا حرام ہے؛ ہمیشہ عبدالرحمٰن یا عبدالخالق رکھیں۔',
      },
      {
        en: 'Negative meanings & tyrants: Names carrying shameful/harmful meanings, titles like Shahanshah, or names of tyrants (Firawn, Qarun, Haman) are strictly forbidden and should be changed.',
        ur: 'برے معنی اور سرکشوں کے نام: شہنشاہ اور فرعون، قارون و ہامان جیسے سرکشوں یا برے معنی والے نام حرام و مکروہ ہیں اور انہیں بدلنا ضروری ہے۔',
      },
      {
        en: 'Stillborn naming & adopted child attribution: A stillborn infant whose limbs formed is given a righteous name (for Resurrection calling). An adopted child must be attributed to their biological father (Surah Al-Ahzab 33:5), not the adoptive father’s lineage.',
        ur: 'مردہ بچے کا نام اور گود لیے بچے کی ولدیت: مکمل اعضا والے مردہ بچے کا نام رکھنا مستحب ہے، اور گود لیے بچے کی ولدیت میں حقیقی والد ہی کا نام لکھا جائے گا۔',
      },
    ],
    citationLabel: 'Naam Rakhnay Kay Ahkam · Bahar-e-Shariat Part 16 · Darul Ifta Ahlesunnat',
    citationUrl: 'https://www.daruliftaahlesunnat.net',
    r2Key: 'videos/baby-names/forbidden_makruh_names.mp4',
    scholarName: 'Mufti Qasim Attari',
    videos: [
      {
        id: 'vid_forbidden_makruh_names',
        title: {
          en: 'Forbidden Names, Abdul- Rule & Lineage Rulings',
          ur: 'حرام نام، عبد کی اضافت اور ولدیت کے مسائل',
        },
        scholar: 'Mufti Qasim Attari',
        durationSec: 318,
        r2Key: 'videos/baby-names/forbidden_makruh_names.mp4',
      },
    ],
    orderIndex: 2,
  },
  {
    id: 'ahkam_azan_newborn_ear',
    title: {
      en: 'Azan & Iqamah in Newborn’s Ear',
      ur: 'نومولود کے کان میں اذان و اقامت کا طریقہ',
    },
    subtitle: {
      en: 'Step-by-Step Sunnah Welcome · Bahar-e-Shariat',
      ur: 'پیدائش کے وقت اذان، اقامت اور تحنیک',
    },
    summary: {
      en: 'Hold the newborn cleanly facing Qiblah, recite Azan gently in the right ear and Iqamah in the left ear, followed by Tahneek (a softened date) and Dua for Barakah.',
      ur: 'بچے کو پاک حالت میں قبلہ رخ اٹھا کر دائیں کان میں نرمی سے اذان اور بائیں کان میں اقامت کہیں، پھر گھٹی (تحنیک) اور برکت کی دعا کروائیں۔',
    },
    bullets: [
      {
        en: 'Step 1 (Preparation & Qiblah): Be in a state of Wudu if possible, hold the newborn gently in your arms, and face the Qiblah.',
        ur: 'مرحلہ ۱ (قبلہ رخ): باوضو ہو کر بچے کو نرمی سے گود میں لیں اور قبلہ رخ کھڑے ہو جائیں۔',
      },
      {
        en: 'Step 2 (Right Ear Azan, Left Ear Iqamah): Recite Azan calmly in the right ear (moderate gentle voice, turning slightly at Hayya alas-Salah / Hayya alal-Falah), then Iqamah in the left ear.',
        ur: 'مرحلہ ۲ (اذان و اقامت): دائیں کان میں معتدل نرم آواز سے اذان کہیں اور پھر بائیں کان میں اقامت کہیں۔',
      },
      {
        en: 'Step 3 (Tahneek & Dua): Have a pious scholar or elder soften a date and touch a tiny portion gently onto the infant’s upper palate while making Dua.',
        ur: 'مرحلہ ۳ (تحنیک اور دعا): کسی نیک بزرگ سے کھجور چبا کر بچے کے تالو پر لگوائیں اور خیر و برکت کی دعا کروائیں۔',
      },
    ],
    citationLabel: 'Bahar-e-Shariat Vol. 3, Part 15 · Darul Ifta Ahlesunnat',
    citationUrl: 'https://www.daruliftaahlesunnat.net',
    r2Key: 'videos/baby-names/azan_newborn_ear_sunnah.mp4',
    scholarName: 'Mufti Hassan Attari',
    videos: [
      {
        id: 'vid_azan_iqamah_mufti_hassan',
        title: {
          en: 'Step-by-Step Azan & Iqamah in the Newborn’s Ear',
          ur: 'نومولود کے کان میں اذان اور اقامت کا عملی طریقہ',
        },
        scholar: 'Mufti Hassan Attari',
        durationSec: 214,
        r2Key: 'videos/baby-names/azan_newborn_ear_sunnah.mp4',
      },
    ],
    orderIndex: 3,
  },
  {
    id: 'ahkam_aqiqah_method',
    title: {
      en: 'Aqiqah Sunnah Method & Distribution',
      ur: 'عقیقہ کا مسنون طریقہ اور گوشت کی تقسیم',
    },
    subtitle: {
      en: 'Boy = 2 Goats · Girl = 1 Goat · 7th Day Sunnah',
      ur: 'لڑکے کے لیے ۲ بکرے · لڑکی کے لیے ۱ بکرا · ساتویں دن کی سنت',
    },
    summary: {
      en: 'In Hanafi Fiqh, Aqiqah is Mustahab on the 7th day after birth: 2 goats/sheep (or 2 shares in a large animal) for a boy and 1 for a girl, shaving the hair and giving its weight in silver, with flexible meat distribution.',
      ur: 'فقہ حنفی میں ساتویں دن عقیقہ مستحب ہے: لڑکے کے لیے دو بکرے (یا بڑے جانور میں دو حصے) اور لڑکی کے لیے ایک بکرا، سر کے بالوں کے برابر چاندی کا صدقہ، اور گوشت کی مستحب تقسیم۔',
    },
    bullets: [
      {
        en: 'Animal count & 7th day timing: 2 sound Qurbani-age goats/sheep for a boy (1 suffices if 2 are beyond means) and 1 for a girl on Day 7 (birth day counts as Day 1; Day 14, 21, or later also valid).',
        ur: 'جانور کی تعداد اور ساتواں دن: لڑکے کے لیے دو بکرے (وسعت نہ ہو تو ایک بھی کافی ہے) اور لڑکی کے لیے ایک بکرا ساتویں دن ذبح کریں۔',
      },
      {
        en: 'Hair shaving & silver charity: Shave the newborn’s head on Day 7, apply saffron (never rub blood), weigh the hair, and give the equivalent weight of silver (or its cash value) in charity.',
        ur: 'بال منڈوانا اور چاندی کا صدقہ: ساتویں دن بال منڈوا کر زعفران لگائیں (خون لگانا ناجائز ہے) اور بالوں کے ہم وزن چاندی صدقہ کریں۔',
      },
      {
        en: 'Meat distribution: Like Qurbani, it is Mustahab to divide into 3 shares (family, relatives/friends, and the poor), raw or cooked; parents and grandparents may also eat from it.',
        ur: 'گوشت کی تقسیم: قربانی کی طرح تین حصے کرنا (گھر، رشتہ دار اور فقراء) مستحب ہے؛ کچا یا پکا کر تقسیم کیا جا سکتا ہے اور والدین خود بھی کھا سکتے ہیں۔',
      },
    ],
    citationLabel: 'Naam Rakhnay Kay Ahkam · Bahar-e-Shariat Vol. 3 · Darul Ifta Ahlesunnat',
    citationUrl: 'https://www.daruliftaahlesunnat.net',
    r2Key: 'videos/baby-names/aqiqah_method_hanafi.mp4',
    scholarName: 'Maulana Ilyas Qadri · Mufti Akmal',
    videos: [
      {
        id: 'vid_aqiqah_ilyas_qadri',
        title: {
          en: 'Aqiqah Sunnahs, 7th Day & Hair Silver Charity',
          ur: 'عقیقہ کی سنتیں، ساتواں دن اور چاندی کا صدقہ',
        },
        scholar: 'Maulana Ilyas Qadri',
        durationSec: 292,
        r2Key: 'videos/baby-names/aqiqah_method_hanafi.mp4',
      },
      {
        id: 'vid_aqiqah_mufti_akmal',
        title: {
          en: 'Aqiqah Rulings, Shares & Meat Distribution Q&A',
          ur: 'عقیقہ کے مسائل، حصے اور گوشت کی تقسیم',
        },
        scholar: 'Mufti Akmal',
        durationSec: 345,
        r2Key: 'videos/baby-names/aqiqah_distribution_mufti_akmal.mp4',
      },
    ],
    orderIndex: 4,
  },
] as const;
