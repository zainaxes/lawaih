/**
 * Taffarus Tadabbur — Canonical 17 Hanafi Worship Guides Registry
 *
 * Locks the exact self-hosted Cloudflare R2 fast-start MP4 keys (`tadabbur-storage`),
 * variant routing modes, scholar attributions, and Hanafi Fard/Wajib/Sunnah summary counts
 * across all 17 Ibadah guides.
 */

import {
  CanonicalGuideRegistryEntry,
  GuideGroupId,
  GuideVideoConfig,
} from '../types/ibadah.types';

const JANAZAH_CANONICAL_VIDEO: GuideVideoConfig = {
  r2Key: 'videos/ibadah-guides/janazah_default_ur.mp4',
  durationSec: 600,
  lang: 'ur_en_sub',
  scholar: 'DawateIslami Scholars',
  channel: 'DawateIslami Official',
};

const WUDU_CANONICAL_VIDEO: GuideVideoConfig = {
  r2Key: 'videos/ibadah-guides/wudu_default_ur.mp4',
  durationSec: 480,
  lang: 'ur_en_sub',
  scholar: 'DawateIslami Scholars',
  channel: 'DawateIslami Official',
};

export const CANONICAL_GUIDE_REGISTRY: readonly CanonicalGuideRegistryEntry[] = [
  {
    id: 'wudu',
    group: 'purification',
    title: { ur: 'وضو کا مسنون طریقہ', en: 'Method of Wudu (Ablution)' },
    variantType: 'gender',
    variants: {
      men: {
        summaryCounts: { fard: 4, sunnah: 13 },
        video: WUDU_CANONICAL_VIDEO,
      },
      women: {
        summaryCounts: { fard: 4, sunnah: 13 },
        video: WUDU_CANONICAL_VIDEO,
      },
    },
    orderIndex: 1,
  },
  {
    id: 'ghusl',
    group: 'purification',
    title: { ur: 'غسل کا مسنون طریقہ', en: 'Method of Ghusl (Ritual Bath)' },
    variantType: 'gender',
    variants: {
      men: {
        summaryCounts: { fard: 3, sunnah: 5 },
        video: {
          r2Key: 'videos/ibadah-guides/ghusl_men_ur.mp4',
          durationSec: 420,
          lang: 'ur_en_sub',
          scholar: 'DawateIslami Scholars',
          channel: 'DawateIslami Official',
        },
      },
      women: {
        summaryCounts: { fard: 3, sunnah: 5 },
        video: {
          r2Key: 'videos/ibadah-guides/ghusl_women_ur.mp4',
          durationSec: 480,
          lang: 'ur',
          scholar: 'Maulana Ilyas Qadri',
          channel: 'Maulana Ilyas Qadri Official',
        },
      },
    },
    orderIndex: 2,
  },
  {
    id: 'tayammum',
    group: 'purification',
    title: { ur: 'تیمم کا طریقہ', en: 'Method of Tayammum (Dry Ablution)' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { fard: 3, sunnah: 7 },
        video: {
          r2Key: 'videos/ibadah-guides/tayammum_default_ur.mp4',
          durationSec: 422,
          lang: 'ur',
          scholar: 'Maulana Ilyas Qadri',
          channel: 'Madani Channel Official',
        },
      },
    },
    orderIndex: 3,
  },
  {
    id: 'namaz',
    group: 'daily_salah',
    title: { ur: 'نماز کا عملی طریقہ (حنفی)', en: 'Practical Method of Salah (Hanafi)' },
    variantType: 'gender',
    variants: {
      men: {
        summaryCounts: { fard: 7, wajib: 14, sunnah: 21 },
        video: {
          r2Key: 'videos/ibadah-guides/namaz_men_ur.mp4',
          durationSec: 1593,
          lang: 'ur',
          scholar: 'Maulana Ilyas Qadri',
          channel: 'Madani Channel Official',
        },
      },
      women: {
        summaryCounts: { fard: 7, wajib: 14, sunnah: 21 },
        video: {
          r2Key: 'videos/ibadah-guides/namaz_women_ur.mp4',
          durationSec: 571,
          lang: 'ur',
          scholar: 'DawateIslami Education Board',
          channel: 'Kids Madani Channel',
          altLanguageVideo: {
            r2Key: 'videos/ibadah-guides/namaz_women_en.mp4',
            durationSec: 571,
            lang: 'en',
            channel: 'DawateIslami English',
          },
        },
      },
    },
    orderIndex: 4,
  },
  {
    id: 'witr',
    group: 'daily_salah',
    title: { ur: 'نمازِ وتر کا طریقہ', en: 'Method of Witr Prayer' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { wajib: 3, sunnah: 2 },
        video: {
          r2Key: 'videos/ibadah-guides/witr_default_ur.mp4',
          durationSec: 540,
          lang: 'ur',
          scholar: 'Mufti Muhammad Akmal',
          channel: 'ARY Qtv Official',
        },
      },
    },
    orderIndex: 5,
  },
  {
    id: 'sajdah_sahw',
    group: 'daily_salah',
    title: { ur: 'سجدہ سہو کا طریقہ اور مسائل', en: 'Sajdah Sahw (Prostration of Forgetfulness)' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { wajib: 2, sunnah: 1 },
        video: {
          r2Key: 'videos/ibadah-guides/sajdah_sahw_default_ur.mp4',
          durationSec: 540,
          lang: 'ur',
          scholar: 'Darulifta AhleSunnat',
          channel: 'Madani Channel Official',
        },
      },
    },
    orderIndex: 6,
  },
  {
    id: 'qaza_salah',
    group: 'daily_salah',
    title: { ur: 'قضا نمازوں کا طریقہ اور حساب', en: 'Qaza Salah (Missed Prayers) Guide' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { fard: 5, wajib: 1 },
        video: {
          r2Key: 'videos/ibadah-guides/qaza_salah_default_ur.mp4',
          durationSec: 600,
          lang: 'ur',
          scholar: 'Maulana Ilyas Qadri',
          channel: 'Maulana Ilyas Qadri Official',
        },
      },
    },
    orderIndex: 7,
  },
  {
    id: 'janazah',
    group: 'special_salah',
    title: { ur: 'نمازِ جنازہ کا طریقہ', en: 'Method of Janazah (Funeral Prayer)' },
    variantType: 'janazah_deceased',
    variants: {
      adult_male: {
        summaryCounts: { fard: 2, sunnah: 3 },
        video: JANAZAH_CANONICAL_VIDEO,
      },
      adult_female: {
        summaryCounts: { fard: 2, sunnah: 3 },
        video: JANAZAH_CANONICAL_VIDEO,
      },
      minor_boy: {
        summaryCounts: { fard: 2, sunnah: 3 },
        video: JANAZAH_CANONICAL_VIDEO,
      },
      minor_girl: {
        summaryCounts: { fard: 2, sunnah: 3 },
        video: JANAZAH_CANONICAL_VIDEO,
      },
    },
    orderIndex: 8,
  },
  {
    id: 'eidain',
    group: 'special_salah',
    title: { ur: 'نمازِ عیدین کا طریقہ', en: 'Method of Eid Prayers (Fitr & Adha)' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { wajib: 6, sunnah: 13 },
        video: {
          r2Key: 'videos/ibadah-guides/eidain_default_ur.mp4',
          durationSec: 480,
          lang: 'ur_en_sub',
          scholar: 'DawateIslami Scholars',
          channel: 'DawateIslami Official',
        },
      },
    },
    orderIndex: 9,
  },
  {
    id: 'tarawih',
    group: 'special_salah',
    title: { ur: 'نمازِ تراویح کا طریقہ (۲۰ رکعت)', en: 'Method of Tarawih Prayer (20 Rakats)' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { sunnah: 20 },
        video: {
          r2Key: 'videos/ibadah-guides/tarawih_default_ur.mp4',
          durationSec: 540,
          lang: 'ur',
          scholar: 'Maulana Ilyas Qadri',
          channel: 'Maulana Ilyas Qadri Official',
        },
      },
    },
    orderIndex: 10,
  },
  {
    id: 'tahajjud',
    group: 'special_salah',
    title: { ur: 'نمازِ تہجد کا طریقہ', en: 'Method of Tahajjud (Night Prayer)' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { sunnah: 8 },
        video: {
          r2Key: 'videos/ibadah-guides/tahajjud_default_ur.mp4',
          durationSec: 480,
          lang: 'ur',
          scholar: 'Madani Channel Scholars',
          channel: 'Madani Channel Official',
        },
      },
    },
    orderIndex: 11,
  },
  {
    id: 'istikhara',
    group: 'special_salah',
    title: { ur: 'نمازِ استخارہ اور دعا', en: 'Method of Salat-ul-Istikhara' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { sunnah: 2 },
        video: {
          r2Key: 'videos/ibadah-guides/istikhara_default_ur.mp4',
          durationSec: 420,
          lang: 'ur_en_sub',
          scholar: 'DawateIslami Scholars',
          channel: 'DawateIslami Official',
        },
      },
    },
    orderIndex: 12,
  },
  {
    id: 'salat_ut_tasbih',
    group: 'special_salah',
    title: { ur: 'صلوٰۃ التسبیح کا طریقہ', en: 'Method of Salat-ut-Tasbih' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { sunnah: 4 },
        video: {
          r2Key: 'videos/ibadah-guides/salat_ut_tasbih_default_ur.mp4',
          durationSec: 600,
          lang: 'ur',
          scholar: 'Mufti Hassan Attari',
          channel: 'Darulifta AhleSunnat Official',
        },
      },
    },
    orderIndex: 13,
  },
  {
    id: 'eclipse_salah',
    group: 'special_salah',
    title: { ur: 'نمازِ کسوف و خسوف (سورج و چاند گرہن)', en: 'Method of Eclipse Prayers (Kusuf & Khusuf)' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { sunnah: 2 },
        video: {
          r2Key: 'videos/ibadah-guides/eclipse_salah_default_ur.mp4',
          durationSec: 420,
          lang: 'ur_en_sub',
          scholar: 'DawateIslami Scholars',
          channel: 'DawateIslami Official',
        },
      },
    },
    orderIndex: 14,
  },
  {
    id: 'umrah',
    group: 'haramain',
    title: { ur: 'عمرہ کا مکمل مسنون طریقہ', en: 'Complete Method of Umrah' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { fard: 2, wajib: 2, sunnah: 4 },
        video: {
          r2Key: 'videos/ibadah-guides/umrah_default_ur.mp4',
          durationSec: 505,
          lang: 'ur',
          scholar: 'Maulana Abdul Habib Attari',
          channel: 'DawateIslami Official',
        },
      },
    },
    orderIndex: 15,
  },
  {
    id: 'hajj_5_days',
    group: 'haramain',
    title: { ur: 'حج کے ۵ دن کا مکمل طریقہ', en: 'Complete 5 Days of Hajj Guide' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { fard: 3, wajib: 6, sunnah: 7 },
        video: {
          r2Key: 'videos/ibadah-guides/hajj_5_days_default_ur.mp4',
          durationSec: 371,
          lang: 'ur',
          scholar: 'Maulana Abdul Habib Attari',
          channel: 'DawateIslami Official',
        },
      },
    },
    orderIndex: 16,
  },
  {
    id: 'jamaat_sunnah',
    group: 'daily_salah',
    title: { ur: 'باجماعت نماز اور مسبوق کے مسائل', en: 'Congregational Salah (Jamaat) & Masbuq Rules' },
    variantType: 'none',
    variants: {
      default: {
        summaryCounts: { wajib: 1, sunnah: 6 },
        video: {
          r2Key: 'videos/ibadah-guides/jamaat_sunnah_default_ur.mp4',
          durationSec: 540,
          lang: 'ur_en_sub',
          scholar: 'DawateIslami Scholars',
          channel: 'DawateIslami Official',
        },
      },
    },
    orderIndex: 17,
  },
] as const;

const REGISTRY_BY_ID = new Map<string, CanonicalGuideRegistryEntry>(
  CANONICAL_GUIDE_REGISTRY.map((entry) => [entry.id, entry])
);

export function getCanonicalGuideById(id: string): CanonicalGuideRegistryEntry | undefined {
  return REGISTRY_BY_ID.get(id);
}

export function getCanonicalGuidesByGroup(group: GuideGroupId): CanonicalGuideRegistryEntry[] {
  return CANONICAL_GUIDE_REGISTRY.filter((entry) => entry.group === group);
}
