/**
 * Lawaih Global 13-Language Strictly Ahl-us-Sunnah Quran R2 Registry
 * (`scripts/config/quran-verified-registry.ts`)
 *
 * Non-Negotiable Provenance & Aqeedah Contract:
 *  - ONLY the 16 live-verified Tanzil.net editions and 9 live-verified
 *    `spa5k/tafsir_api@v1.2.3` classical Sunni Tafsir / Shan-e-Nuzul editions
 *    listed below may ever be ingested or uploaded to `ltadabbur-storage`.
 *  - Any CLI flag, edition ID, slug, or URL matching `BANNED_EDITION_PATTERNS`
 *    or absent from this hardcoded registry MUST fail fatally before any file write or upload.
 */

import {
  BANNED_EDITION_PATTERNS as SHARED_BANNED_EDITION_PATTERNS,
  GLOBAL_QURAN_LANGUAGES as SHARED_GLOBAL_QURAN_LANGUAGES,
  type GlobalQuranDirection,
  type GlobalQuranEditionType,
  type GlobalQuranLanguageCode,
  type GlobalQuranScript,
} from '../../src/modules/quran/verifiedRegistryShared';

export type {
  GlobalQuranDirection,
  GlobalQuranEditionType,
  GlobalQuranLanguageCode,
  GlobalQuranScript,
};

export type GlobalQuranSourceKind = 'tanzil' | 'spa5k';

export interface VerifiedTanzilEdition {
  readonly source: 'tanzil';
  readonly editionId: string;
  readonly lang: Exclude<GlobalQuranLanguageCode, 'ar'>;
  readonly dir: GlobalQuranDirection;
  readonly script: Exclude<GlobalQuranScript, 'arabic'>;
  readonly type: 'translation' | 'tafsir' | 'translation_tafsir';
  readonly title: string;
  readonly scholar: string;
  readonly school: string;
}

export interface VerifiedSpa5kEdition {
  readonly source: 'spa5k';
  readonly slug: string;
  readonly lang: 'ar' | 'en';
  readonly dir: GlobalQuranDirection;
  readonly script: 'arabic' | 'latin';
  readonly type: 'tafsir' | 'asbab';
  readonly title: string;
  readonly scholar: string;
  readonly school: string;
}

export type VerifiedGlobalQuranEdition = VerifiedTanzilEdition | VerifiedSpa5kEdition;

export const TANZIL_BASE_URL = 'https://tanzil.net/trans';
export const SPA5K_TAFSIR_BASE_URL =
  'https://cdn.jsdelivr.net/gh/spa5k/tafsir_api@v1.2.3/tafsir';

export const GLOBAL_QURAN_LANGUAGES = SHARED_GLOBAL_QURAN_LANGUAGES;

/**
 * A. Verified Tanzil.net Editions (16 editions across 12 non-Arabic languages)
 */
export const VERIFIED_TANZIL_EDITIONS: readonly VerifiedTanzilEdition[] = [
  {
    source: 'tanzil',
    editionId: 'ur.kanzuliman',
    lang: 'ur',
    dir: 'rtl',
    script: 'nastaleeq',
    type: 'translation',
    title: 'کنز الایمان',
    scholar: 'Imam Ahmad Raza Khan',
    school: 'Hanafi/Sunni',
  },
  {
    source: 'tanzil',
    editionId: 'en.ahmedraza',
    lang: 'en',
    dir: 'ltr',
    script: 'latin',
    type: 'translation',
    title: 'Kanz-ul-Iman (English)',
    scholar: 'Imam Ahmad Raza Khan',
    school: 'Hanafi/Sunni',
  },
  {
    source: 'tanzil',
    editionId: 'en.pickthall',
    lang: 'en',
    dir: 'ltr',
    script: 'latin',
    type: 'translation',
    title: "The Meaning of the Glorious Qur'an",
    scholar: 'Marmaduke Pickthall',
    school: 'Sunni',
  },
  {
    source: 'tanzil',
    editionId: 'tr.yazir',
    lang: 'tr',
    dir: 'ltr',
    script: 'latin',
    type: 'translation',
    title: "Hak Dini Kur'an Dili Meali",
    scholar: 'Elmalılı Muhammed Hamdi Yazır',
    school: 'Hanafi/Maturidi',
  },
  {
    source: 'tanzil',
    editionId: 'tr.diyanet',
    lang: 'tr',
    dir: 'ltr',
    script: 'latin',
    type: 'translation',
    title: 'Diyanet İşleri Meali',
    scholar: 'Diyanet İşleri Başkanlığı',
    school: 'Hanafi/Maturidi',
  },
  {
    source: 'tanzil',
    editionId: 'tr.vakfi',
    lang: 'tr',
    dir: 'ltr',
    script: 'latin',
    type: 'translation',
    title: 'Diyanet Vakfı Meali',
    scholar: 'Türkiye Diyanet Vakfı',
    school: 'Hanafi/Maturidi',
  },
  {
    source: 'tanzil',
    editionId: 'id.indonesian',
    lang: 'id',
    dir: 'ltr',
    script: 'latin',
    type: 'translation',
    title: 'Terjemahan Kemenag RI',
    scholar: 'Kementerian Agama RI (LPMQ)',
    school: "Shafi'i/Ash'ari",
  },
  {
    source: 'tanzil',
    editionId: 'id.jalalayn',
    lang: 'id',
    dir: 'ltr',
    script: 'latin',
    type: 'tafsir',
    title: 'Tafsir al-Jalalayn (Indonesia)',
    scholar: 'Imam al-Mahalli & Imam al-Suyuti',
    school: "Shafi'i/Ash'ari",
  },
  {
    source: 'tanzil',
    editionId: 'ms.basmeih',
    lang: 'ms',
    dir: 'ltr',
    script: 'latin',
    type: 'translation_tafsir',
    title: 'Tafsir Pimpinan Ar-Rahman',
    scholar: 'Sheikh Abdullah Muhammad Basmeih (JAKIM)',
    school: "Shafi'i/Ash'ari",
  },
  {
    source: 'tanzil',
    editionId: 'ru.kalam',
    lang: 'ru',
    dir: 'ltr',
    script: 'cyrillic',
    type: 'translation',
    title: 'Калям Шариф',
    scholar: 'Muslim Religious Board of Tatarstan (DUM RT)',
    school: 'Hanafi/Maturidi',
  },
  {
    source: 'tanzil',
    editionId: 'uz.sodik',
    lang: 'uz',
    dir: 'ltr',
    script: 'cyrillic',
    type: 'translation',
    title: 'Tafsiri Hilol (Tarjima)',
    scholar: 'Shaykh Muhammad Sadiq Muhammad Yusuf',
    school: 'Hanafi/Maturidi',
  },
  {
    source: 'tanzil',
    editionId: 'bs.korkut',
    lang: 'bs',
    dir: 'ltr',
    script: 'latin',
    type: 'translation',
    title: "Prijevod Kur'ana",
    scholar: 'Besim Korkut',
    school: 'Hanafi/Maturidi',
  },
  {
    source: 'tanzil',
    editionId: 'sq.nahi',
    lang: 'sq',
    dir: 'ltr',
    script: 'latin',
    type: 'translation',
    title: "Kur'ani i Madhëruar",
    scholar: 'Hasan Efendi Nahi',
    school: 'Hanafi/Maturidi',
  },
  {
    source: 'tanzil',
    editionId: 'sw.barwani',
    lang: 'sw',
    dir: 'ltr',
    script: 'latin',
    type: 'translation',
    title: 'Tarjama ya Al-Muntakhab',
    scholar: 'Ali Muhsin Al-Barwani',
    school: "Shafi'i/Ash'ari",
  },
  {
    source: 'tanzil',
    editionId: 'dv.divehi',
    lang: 'dv',
    dir: 'rtl',
    script: 'thaana',
    type: 'translation',
    title: 'ކީރިތި ޤުރްއާނުގެ ދިވެހި ތަރުޖަމާ',
    scholar: 'Office of the President of Maldives',
    school: "Shafi'i/Ash'ari",
  },
  {
    source: 'tanzil',
    editionId: 'tt.nugman',
    lang: 'tt',
    dir: 'ltr',
    script: 'cyrillic',
    type: 'translation',
    title: 'Коръән тәфсире',
    scholar: 'Yakub Ibn Nugman',
    school: 'Hanafi/Maturidi',
  },
] as const;

/**
 * B. Verified `spa5k/tafsir_api@v1.2.3` Classical Sunni Tafsirs & Shan-e-Nuzul (9 editions)
 */
export const VERIFIED_SPA5K_EDITIONS: readonly VerifiedSpa5kEdition[] = [
  {
    source: 'spa5k',
    slug: 'ar-tafsir-al-jalalayn',
    lang: 'ar',
    dir: 'rtl',
    script: 'arabic',
    type: 'tafsir',
    title: 'تفسير الجلالين',
    scholar: 'Imam al-Mahalli & Imam al-Suyuti',
    school: "Shafi'i/Ash'ari",
  },
  {
    source: 'spa5k',
    slug: 'ar-tafseer-al-qurtubi',
    lang: 'ar',
    dir: 'rtl',
    script: 'arabic',
    type: 'tafsir',
    title: 'الجامع لأحكام القرآن',
    scholar: 'Imam al-Qurtubi',
    school: "Maliki/Ash'ari",
  },
  {
    source: 'spa5k',
    slug: 'ar-tafsir-al-tabari',
    lang: 'ar',
    dir: 'rtl',
    script: 'arabic',
    type: 'tafsir',
    title: 'جامع البيان',
    scholar: 'Imam al-Tabari',
    school: 'Classical Sunni',
  },
  {
    source: 'spa5k',
    slug: 'ar-tafsir-al-baghawi',
    lang: 'ar',
    dir: 'rtl',
    script: 'arabic',
    type: 'tafsir',
    title: 'معالم التنزيل',
    scholar: 'Imam al-Baghawi',
    school: "Shafi'i/Sunni",
  },
  {
    source: 'spa5k',
    slug: 'tafsir-al-nasafi',
    lang: 'ar',
    dir: 'rtl',
    script: 'arabic',
    type: 'tafsir',
    title: 'مدارك التنزيل',
    scholar: 'Imam al-Nasafi',
    school: 'Hanafi/Maturidi',
  },
  {
    source: 'spa5k',
    slug: 'tafsir-al-baydawi',
    lang: 'ar',
    dir: 'rtl',
    script: 'arabic',
    type: 'tafsir',
    title: 'أنوار التنزيل',
    scholar: 'Imam al-Baydawi',
    school: "Shafi'i/Ash'ari",
  },
  {
    source: 'spa5k',
    slug: 'tafsir-al-razi',
    lang: 'ar',
    dir: 'rtl',
    script: 'arabic',
    type: 'tafsir',
    title: 'مفاتيح الغيب',
    scholar: 'Imam Fakhr al-Din al-Razi',
    school: "Shafi'i/Ash'ari",
  },
  {
    source: 'spa5k',
    slug: 'en-al-jalalayn',
    lang: 'en',
    dir: 'ltr',
    script: 'latin',
    type: 'tafsir',
    title: 'Tafsir al-Jalalayn (English)',
    scholar: 'Tr. Feras Hamza (Royal Aal al-Bayt)',
    school: "Shafi'i/Ash'ari",
  },
  {
    source: 'spa5k',
    slug: 'en-asbab-al-nuzul-by-al-wahidi',
    lang: 'en',
    dir: 'ltr',
    script: 'latin',
    type: 'asbab',
    title: 'Asbab al-Nuzul',
    scholar: 'Imam al-Wahidi (Royal Aal al-Bayt)',
    school: "Shafi'i/Ash'ari",
  },
] as const;

export const ALL_VERIFIED_GLOBAL_EDITIONS: readonly VerifiedGlobalQuranEdition[] = [
  ...VERIFIED_TANZIL_EDITIONS,
  ...VERIFIED_SPA5K_EDITIONS,
] as const;

/**
 * C. Hard-Ban Denylist (Must Throw Fatal Build Error If Ever Referenced)
 */
export const BANNED_EDITION_PATTERNS: readonly string[] = SHARED_BANNED_EDITION_PATTERNS;

export function getEditionCanonicalId(edition: VerifiedGlobalQuranEdition): string {
  return edition.source === 'tanzil' ? edition.editionId : edition.slug;
}

export const VERIFIED_GLOBAL_EDITIONS_BY_ID: Readonly<
  Record<string, VerifiedGlobalQuranEdition>
> = Object.freeze(
  Object.fromEntries(
    ALL_VERIFIED_GLOBAL_EDITIONS.map((ed) => [getEditionCanonicalId(ed), ed])
  )
);

/**
 * Hard-fails immediately if `rawValue` matches any banned pattern in `BANNED_EDITION_PATTERNS`.
 */
export function assertNotBannedEdition(rawValue: string): void {
  const lowered = String(rawValue ?? '').trim().toLowerCase();
  for (const banned of BANNED_EDITION_PATTERNS) {
    if (lowered.includes(banned)) {
      throw new Error(
        `FATAL AQEEDAH DENYLIST VIOLATION: "${rawValue}" matched banned pattern "${banned}". Build aborted.`
      );
    }
  }
}

/**
 * Hard-fails immediately if `id` is empty, matches `BANNED_EDITION_PATTERNS`,
 * or is not explicitly present in `ALL_VERIFIED_GLOBAL_EDITIONS`.
 */
export function assertVerifiedGlobalEdition(id: string): VerifiedGlobalQuranEdition {
  const cleaned = String(id ?? '').trim().toLowerCase();
  if (!cleaned) {
    throw new Error('FATAL ALLOWLIST VIOLATION: empty edition ID is forbidden.');
  }

  assertNotBannedEdition(cleaned);

  const match = VERIFIED_GLOBAL_EDITIONS_BY_ID[cleaned];
  if (!match) {
    throw new Error(
      `FATAL ALLOWLIST VIOLATION: edition "${id}" is not in quran-verified-registry.ts. Only the 25 locked Ahl-us-Sunnah editions are permitted.`
    );
  }

  return match;
}

/**
 * Resolves the exact upstream download URL strictly for an allowlisted edition.
 */
export function getVerifiedUpstreamUrl(
  edition: VerifiedGlobalQuranEdition,
  surahNumber?: number
): string {
  const id = getEditionCanonicalId(edition);
  assertVerifiedGlobalEdition(id);

  let url: string;
  if (edition.source === 'tanzil') {
    url = `${TANZIL_BASE_URL}/${edition.editionId}`;
  } else {
    if (
      typeof surahNumber !== 'number' ||
      !Number.isInteger(surahNumber) ||
      surahNumber < 1 ||
      surahNumber > 114
    ) {
      throw new Error(
        `Invalid Surah number "${String(surahNumber)}" for spa5k edition "${edition.slug}".`
      );
    }
    url = `${SPA5K_TAFSIR_BASE_URL}/${edition.slug}/${surahNumber}.json`;
  }

  assertNotBannedEdition(url);
  return url;
}

/**
 * Returns the deterministic Cloudflare R2 key prefix category (`translations` | `tafsir` | `asbab`).
 */
export function getEditionR2BucketPrefix(
  edition: VerifiedGlobalQuranEdition
): 'translations' | 'tafsir' | 'asbab' {
  if (edition.type === 'asbab') return 'asbab';
  if (edition.source === 'spa5k' || edition.type === 'tafsir') return 'tafsir';
  return 'translations';
}

export function getEditionSurahR2Key(
  edition: VerifiedGlobalQuranEdition,
  surahNumber: number
): string {
  const prefix = getEditionR2BucketPrefix(edition);
  const id = getEditionCanonicalId(edition);
  return `quran/${prefix}/${id}/${surahNumber}.json.gz`;
}
