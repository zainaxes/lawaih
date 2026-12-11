/**
 * Lawaih Tadabbur — Quran Pillar Phase 2
 * Ironclad Ahl-us-Sunnah wal-Jama'ah Classical Tafsir & Asbab al-Nuzul Registry
 * (`scripts/quran/constants/sunniTafsirRegistry.ts`)
 *
 * Security & Aqeedah Boundary:
 *  - ONLY the 6 classical Ahl-us-Sunnah editions locked in `VERIFIED_CLASSICAL_SUNNI_TAFSIRS`
 *    may be compiled in Phase 2.
 *  - Every denylisted or unlisted edition slug is hard-rejected BEFORE any file read.
 */

import type { QuranTafsirEditionMeta } from '../../../src/modules/tadabbur/quran/types/r2QuranPack.types';

export const VERIFIED_CLASSICAL_SUNNI_TAFSIRS: readonly QuranTafsirEditionMeta[] = [
  {
    slug: 'en-al-jalalayn',
    title: 'Tafsir al-Jalalayn (English)',
    authors: 'Imam Jalal al-Din al-Mahalli & Imam Jalal al-Din al-Suyuti',
    translator: 'Feras Hamza · Royal Aal al-Bayt Institute',
    aqeedahSchool: "Shafi'i / Ash'ari",
    lang: 'en',
    scriptProfile: 'latin_ui',
    category: 'tafsir',
    upstreamRef: 'spa5k/tafsir_api@v1.2.3:en-al-jalalayn',
  },
  {
    slug: 'ar-tafsir-al-jalalayn',
    title: 'تفسير الجلالين (Arabic)',
    authors: 'Imam Jalal al-Din al-Mahalli & Imam Jalal al-Din al-Suyuti',
    aqeedahSchool: "Shafi'i / Ash'ari",
    lang: 'ar',
    scriptProfile: 'quran_arabic',
    category: 'tafsir',
    upstreamRef: 'QUL #523',
  },
  {
    slug: 'tafsir-al-nasafi',
    title: 'Tafsir al-Nasafi (Madarik al-Tanzil)',
    authors: 'Imam Abu al-Barakat Hafiz al-Din al-Nasafi',
    aqeedahSchool: 'Hanafi / Maturidi',
    lang: 'ar',
    scriptProfile: 'quran_arabic',
    category: 'tafsir',
    upstreamRef: 'QUL #514',
  },
  {
    slug: 'ar-tafseer-al-qurtubi',
    title: "Tafsir al-Qurtubi (Al-Jami' li-Ahkam al-Quran)",
    authors: 'Imam Abu Abdullah Shams al-Din al-Qurtubi',
    aqeedahSchool: "Maliki / Ash'ari",
    lang: 'ar',
    scriptProfile: 'quran_arabic',
    category: 'tafsir',
    upstreamRef: 'QUL #90 / spa5k@v1.2.3',
  },
  {
    slug: 'ar-asbab-wahidi',
    title: 'Asbab al-Nuzul (Arabic)',
    authors: 'Imam Abu al-Hasan Ali ibn Ahmad al-Wahidi (d. 468 AH)',
    aqeedahSchool: "Shafi'i / Ash'ari",
    lang: 'ar',
    scriptProfile: 'quran_arabic',
    category: 'asbab_nuzul',
    upstreamRef: 'QUL #1575',
  },
  {
    slug: 'en-asbab-wahidi',
    title: 'Asbab al-Nuzul (English)',
    authors: 'Imam Abu al-Hasan al-Wahidi (d. 468 AH)',
    translator: 'Mokrane Guezzou · Royal Aal al-Bayt Institute',
    aqeedahSchool: "Shafi'i / Ash'ari",
    lang: 'en',
    scriptProfile: 'latin_ui',
    category: 'asbab_nuzul',
    upstreamRef: 'spa5k@v1.2.3 / QUL #1579',
  },
] as const;

export const VERIFIED_CLASSICAL_SUNNI_TAFSIRS_BY_SLUG: Readonly<
  Record<string, QuranTafsirEditionMeta>
> = Object.freeze(
  Object.fromEntries(VERIFIED_CLASSICAL_SUNNI_TAFSIRS.map((ed) => [ed.slug, ed]))
);

/**
 * Phase 3 Locked Urdu Ahl-us-Sunnah (Hanafi / Maturidi) Tafsir Editions:
 *  - Khazain-ul-Irfan (Sadr-ul-Afazil Allama Sayyid Muhammad Naeem-ud-Din Muradabadi)
 *  - Tafsir Noor-ul-Irfan (Hakim-ul-Ummat Mufti Ahmad Yar Khan Naeemi)
 *  - Tafsir Sirat-ul-Jinan (Mufti Muhammad Qasim Attari — Plug-and-Play Ready)
 */
export const VERIFIED_URDU_SUNNI_TAFSIRS: readonly QuranTafsirEditionMeta[] = [
  {
    slug: 'ur-khazain-ul-irfan',
    title: 'خزائن العرفان (Khazain-ul-Irfan)',
    authors: 'Sadr-ul-Afazil Allama Sayyid Muhammad Naeem-ud-Din Muradabadi',
    aqeedahSchool: 'Hanafi / Maturidi',
    lang: 'ur',
    scriptProfile: 'urdu_nastaleeq',
    category: 'tafsir',
    upstreamRef: 'lawaih-archive:khazain-ul-irfan',
    pdfR2Key: 'quran/pdfs/khazain-ul-irfan.pdf',
  },
  {
    slug: 'ur-noor-ul-irfan',
    title: 'تفسیر نور العرفان (Tafsir Noor-ul-Irfan)',
    authors: 'Hakim-ul-Ummat Mufti Ahmad Yar Khan Naeemi',
    aqeedahSchool: 'Hanafi / Maturidi',
    lang: 'ur',
    scriptProfile: 'urdu_nastaleeq',
    category: 'tafsir',
    upstreamRef: 'lawaih-archive:noor-ul-irfan',
    pdfR2Key: 'quran/pdfs/noor-ul-irfan.pdf',
  },
  {
    slug: 'ur-sirat-ul-jinan',
    title: 'تفسیر صراط الجنان (Tafsir Sirat-ul-Jinan)',
    authors: 'Mufti Muhammad Qasim Attari (Maktaba-tul-Madina)',
    aqeedahSchool: 'Hanafi / Maturidi',
    lang: 'ur',
    scriptProfile: 'urdu_nastaleeq',
    category: 'tafsir',
    upstreamRef: 'lawaih-archive:sirat-ul-jinan',
    pdfR2Key: 'quran/pdfs/sirat-ul-jinan-vol-{vol}.pdf',
  },
] as const;

export const VERIFIED_URDU_SUNNI_TAFSIRS_BY_SLUG: Readonly<
  Record<string, QuranTafsirEditionMeta>
> = Object.freeze(
  Object.fromEntries(VERIFIED_URDU_SUNNI_TAFSIRS.map((ed) => [ed.slug, ed]))
);

export const ALL_VERIFIED_SUNNI_TAFSIRS: readonly QuranTafsirEditionMeta[] = [
  ...VERIFIED_CLASSICAL_SUNNI_TAFSIRS,
  ...VERIFIED_URDU_SUNNI_TAFSIRS,
] as const;

export const ALL_VERIFIED_SUNNI_TAFSIRS_BY_SLUG: Readonly<
  Record<string, QuranTafsirEditionMeta>
> = Object.freeze(
  Object.fromEntries(ALL_VERIFIED_SUNNI_TAFSIRS.map((ed) => [ed.slug, ed]))
);

/**
 * Explicit denylist of non-Sunni, modernist, or unverified tafsir editions
 * that MUST NEVER enter Lawaih's R2 Quran storage.
 */
export const SUNNI_TAFSIR_DENYLIST: ReadonlySet<string> = new Set<string>([
  'ur-tafsir-bayan-ul-quran',
  'ur-tafsir-fe-zalul-quran-syed-qatab',
  'ur-tazkirul-quran',
  'ur-tafseer-ibn-e-kaseer',
  'tafsir-as-saadi',
  'ar-tafseer-al-saddi',
  'tafsir-ibn-uthaymeen',
  'maududi',
  'en-tafhheem-ul-quran',
  'ur-tafheem-ul-quran',
  'tafheem-ul-quran',
  'ibrahim-al-ali',
  'fi-zilal-al-quran',
  'en-tafisr-ibn-kathir',
  'ar-tafsir-ibn-kathir',
]);

const DENYLIST_SUBSTRINGS: readonly string[] = [
  'bayan-ul-quran',
  'zalul-quran',
  'zilal-al-quran',
  'syed-qatab',
  'sayyid-qutb',
  'tazkirul-quran',
  'ibn-e-kaseer',
  'tafsir-as-saadi',
  'al-saddi',
  'uthaymeen',
  'maududi',
  'tafheem',
  'ibrahim-al-ali',
];

function checkDenylist(slug: string): string {
  const normalized = String(slug ?? '').trim().toLowerCase();
  if (!normalized) {
    throw new Error('Sunni Tafsir Allowlist Error: empty edition slug is forbidden.');
  }

  if (
    SUNNI_TAFSIR_DENYLIST.has(normalized) ||
    DENYLIST_SUBSTRINGS.some((sub) => normalized.includes(sub))
  ) {
    throw new Error(
      `Sunni Tafsir Denylist Violation: edition "${slug}" is explicitly forbidden from Lawaih R2 storage.`
    );
  }

  return normalized;
}

/**
 * Hard-fails immediately if `slug` is denylisted or not present in the
 * verified Ahl-us-Sunnah allowlist (Classical Phase 2 + Urdu Phase 3).
 */
export function assertSunniTafsirAllowed(slug: string): QuranTafsirEditionMeta {
  const normalized = checkDenylist(slug);

  const allowed = ALL_VERIFIED_SUNNI_TAFSIRS_BY_SLUG[normalized];
  if (!allowed) {
    throw new Error(
      `Sunni Tafsir Allowlist Violation: unverified edition "${slug}" is not in ALL_VERIFIED_SUNNI_TAFSIRS.`
    );
  }

  return allowed;
}

/**
 * Hard-fails immediately if `slug` is denylisted or not one of the 3 locked
 * Urdu Ahl-us-Sunnah editions (`ur-khazain-ul-irfan`, `ur-noor-ul-irfan`, `ur-sirat-ul-jinan`).
 */
export function assertUrduSunniTafsirAllowed(slug: string): QuranTafsirEditionMeta {
  const normalized = checkDenylist(slug);

  const allowed = VERIFIED_URDU_SUNNI_TAFSIRS_BY_SLUG[normalized];
  if (!allowed) {
    throw new Error(
      `Urdu Sunni Tafsir Allowlist Violation: edition "${slug}" is not in VERIFIED_URDU_SUNNI_TAFSIRS.`
    );
  }

  return allowed;
}
