/**
 * Taffarus Tadabbur — Manifest-Driven Pack Discovery & Resolution
 *
 * Pure, standalone module (zero React / host imports) so adding Surahs 2–114,
 * new Qaris, new classical Tafseers, or new translation languages requires
 * ZERO UI code changes — only uploading packs to Cloudflare R2 and updating
 * `tadabbur/packs/manifest.json`.
 *
 * Gracefully merges with built-in defaults and local `/tadabbur-data/manifest.json`
 * so the reader works seamlessly offline and online.
 */

export interface ManifestReciterEntry {
  id: string;
  label: string;
  style?: string;
  baseUrl?: string;
  /** Optional template like "{baseUrl}/tadabbur/audio/alafasy/{sss}{aaa}.mp3" */
  audioUrlTemplate?: string;
  /** Optional template like "{baseUrl}/tadabbur/timings/alafasy/surah-{sss}.json" */
  timingUrlTemplate?: string;
  quranComReciterId?: number;
}

export interface ManifestTafsirEntry {
  slug: string;
  label: string;
  author: string;
  language: string;
  /** Optional R2 URL template like "{baseUrl}/tadabbur/tafsir/{slug}/{surah}.json" */
  urlTemplate?: string;
}

export interface ManifestLanguageEntry {
  code: string;
  label: string;
  shortLabel?: string;
  dir: 'ltr' | 'rtl';
  editionId?: string;
  translator?: string;
  /** Optional R2 per-surah translation JSON template "{baseUrl}/tadabbur/translations/{code}/surah-{sss}.json" */
  surahUrlTemplate?: string;
}

export interface ManifestSurahEntry {
  surah: number;
  enrichmentUrl?: string;
  packUrl?: string;
  timingsByReciter?: Record<string, string>;
  sha256?: string;
  revision?: string;
}

export interface TadabburPackManifest {
  schema_version?: string;
  generated_at?: string;
  release_sequence?: number;
  packs_base_url?: string;
  surah_enrichment_template?: string;
  surah_pack_template?: string;
  audio_timing_template?: string;
  reciters?: ManifestReciterEntry[];
  qaris?: ManifestReciterEntry[];
  tafsirs?: ManifestTafsirEntry[];
  languages?: ManifestLanguageEntry[];
  surahs?: Record<string, ManifestSurahEntry> | ManifestSurahEntry[];
  files?: Record<string, { sha256?: string; bytes?: number; url?: string }>;
}

export interface ResolvedReciterOption {
  id: string;
  label: string;
  style: string;
  baseUrl: string;
  audioUrlTemplate?: string;
  timingUrlTemplate?: string;
  quranComReciterId: number;
}

export interface ResolvedTafsirOption {
  slug: string;
  label: string;
  author: string;
  language: string;
  urlTemplate?: string;
}

export interface ResolvedLanguageOption {
  code: string;
  label: string;
  shortLabel: string;
  dir: 'ltr' | 'rtl';
  editionId?: string;
  translator?: string;
  surahUrlTemplate?: string;
}

export const DEFAULT_MANIFEST_LANGUAGES: ReadonlyArray<ResolvedLanguageOption> = [
  {
    code: 'ur',
    label: 'Urdu (Kanzul Iman)',
    shortLabel: 'UR',
    dir: 'rtl',
    editionId: 'ur.kanzuliman',
    translator: 'Imam Ahmad Raza Khan Barelvi (Ala Hazrat)',
  },
  {
    code: 'en',
    label: 'English (Kanzul Iman)',
    shortLabel: 'EN',
    dir: 'ltr',
    editionId: 'en.ahmedraza',
    translator: 'Imam Ahmad Raza Khan (en.ahmedraza)',
  },
];

function trimTrailingSlash(url: string): string {
  return url.replace(/\/+$/, '');
}

/**
 * Joins a base URL and a relative/absolute path cleanly without double slashes.
 */
export function resolvePackUrl(rawPathOrUrl: string, packBaseUrl?: string): string {
  const trimmed = rawPathOrUrl.trim();
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/') && !packBaseUrl) return trimmed;
  const base = packBaseUrl ? trimTrailingSlash(packBaseUrl) : '';
  if (!base) return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const cleanRel = trimmed.replace(/^\/+/, '');
  return `${base}/${cleanRel}`;
}

/**
 * Interpolates standard R2 pack template placeholders:
 * `{baseUrl}`, `{surah}`, `{sss}`, `{ayah}`, `{aaa}`, `{reciterId}`, `{slug}`, `{code}`
 */
export function interpolatePackTemplate(
  template: string,
  params: {
    baseUrl?: string;
    surah?: number;
    ayah?: number;
    reciterId?: string;
    slug?: string;
    code?: string;
  }
): string {
  const base = params.baseUrl ? trimTrailingSlash(params.baseUrl) : '';
  const surahStr = params.surah !== undefined ? String(params.surah) : '';
  const sss = params.surah !== undefined ? String(params.surah).padStart(3, '0') : '';
  const ayahStr = params.ayah !== undefined ? String(params.ayah) : '';
  const aaa = params.ayah !== undefined ? String(params.ayah).padStart(3, '0') : '';

  const expanded = template
    .replace(/\{baseUrl\}/g, base)
    .replace(/\{surah\}/g, surahStr)
    .replace(/\{sss\}/g, sss)
    .replace(/\{ayah\}/g, ayahStr)
    .replace(/\{aaa\}/g, aaa)
    .replace(/\{reciterId\}/g, params.reciterId ?? '')
    .replace(/\{slug\}/g, params.slug ?? '')
    .replace(/\{code\}/g, params.code ?? '');

  return resolvePackUrl(expanded, base || undefined);
}

/**
 * Candidate manifest URLs in strict precedence order:
 * 1. Configured R2 / CDN `packBaseUrl` -> `${packBaseUrl}/tadabbur/packs/manifest.json`
 * 2. Local bundled `/tadabbur-data/manifest.json`
 */
export function buildManifestCandidateUrls(packBaseUrl?: string): string[] {
  const urls: string[] = [];
  if (packBaseUrl && packBaseUrl.trim()) {
    const cleanBase = trimTrailingSlash(packBaseUrl.trim());
    if (cleanBase.endsWith('/manifest.json')) {
      urls.push(cleanBase);
    } else if (cleanBase.endsWith('/tadabbur/packs')) {
      urls.push(`${cleanBase}/manifest.json`);
    } else {
      urls.push(`${cleanBase}/tadabbur/packs/manifest.json`);
    }
  }
  const localUrl = '/tadabbur-data/manifest.json';
  if (!urls.includes(localUrl)) {
    urls.push(localUrl);
  }
  return urls;
}

/**
 * Merges manifest-declared Qaris/Reciters with built-in defaults (manifest overrides matching IDs
 * and appends any new Qaris seamlessly — zero UI code changes required).
 */
export function resolveAvailableReciters(
  manifest: TadabburPackManifest | null,
  defaults: ReadonlyArray<ResolvedReciterOption>
): ResolvedReciterOption[] {
  const byId = new Map<string, ResolvedReciterOption>();
  for (const d of defaults) {
    byId.set(d.id, { ...d });
  }
  const declared = [...(manifest?.reciters ?? []), ...(manifest?.qaris ?? [])];
  for (const r of declared) {
    if (!r || typeof r.id !== 'string' || !r.id.trim()) continue;
    const prev = byId.get(r.id);
    byId.set(r.id, {
      id: r.id.trim(),
      label: (r.label || prev?.label || r.id).trim(),
      style: (r.style || prev?.style || 'Murattal').trim(),
      baseUrl: (r.baseUrl || prev?.baseUrl || '').trim(),
      audioUrlTemplate: r.audioUrlTemplate ?? prev?.audioUrlTemplate,
      timingUrlTemplate: r.timingUrlTemplate ?? prev?.timingUrlTemplate,
      quranComReciterId:
        typeof r.quranComReciterId === 'number' && Number.isInteger(r.quranComReciterId)
          ? r.quranComReciterId
          : prev?.quranComReciterId ?? 7,
    });
  }
  return Array.from(byId.values());
}

/**
 * Merges manifest-declared classical Tafseers with built-in defaults.
 */
export function resolveAvailableTafsirs(
  manifest: TadabburPackManifest | null,
  defaults: ReadonlyArray<ResolvedTafsirOption>
): ResolvedTafsirOption[] {
  const bySlug = new Map<string, ResolvedTafsirOption>();
  for (const d of defaults) {
    bySlug.set(d.slug, { ...d });
  }
  for (const t of manifest?.tafsirs ?? []) {
    if (!t || typeof t.slug !== 'string' || !t.slug.trim()) continue;
    const prev = bySlug.get(t.slug);
    bySlug.set(t.slug, {
      slug: t.slug.trim(),
      label: (t.label || prev?.label || t.slug).trim(),
      author: (t.author || prev?.author || 'Classical Sunni Authority').trim(),
      language: (t.language || prev?.language || 'en').trim(),
      urlTemplate: t.urlTemplate ?? prev?.urlTemplate,
    });
  }
  return Array.from(bySlug.values());
}

/**
 * Merges manifest-declared translation languages with built-in UR/EN defaults.
 */
export function resolveAvailableLanguages(
  manifest: TadabburPackManifest | null,
  defaults: ReadonlyArray<ResolvedLanguageOption> = DEFAULT_MANIFEST_LANGUAGES
): ResolvedLanguageOption[] {
  const byCode = new Map<string, ResolvedLanguageOption>();
  for (const d of defaults) {
    byCode.set(d.code, { ...d });
  }
  for (const lang of manifest?.languages ?? []) {
    if (!lang || typeof lang.code !== 'string' || !lang.code.trim()) continue;
    const code = lang.code.trim().toLowerCase();
    const prev = byCode.get(code);
    byCode.set(code, {
      code,
      label: (lang.label || prev?.label || code.toUpperCase()).trim(),
      shortLabel: (lang.shortLabel || prev?.shortLabel || code.slice(0, 2).toUpperCase()).trim(),
      dir: lang.dir === 'rtl' ? 'rtl' : prev?.dir ?? 'ltr',
      editionId: lang.editionId ?? prev?.editionId,
      translator: lang.translator ?? prev?.translator,
      surahUrlTemplate: lang.surahUrlTemplate ?? prev?.surahUrlTemplate,
    });
  }
  return Array.from(byCode.values());
}

function findManifestSurahEntry(
  manifest: TadabburPackManifest | null,
  surahNumber: number
): ManifestSurahEntry | null {
  if (!manifest?.surahs) return null;
  if (Array.isArray(manifest.surahs)) {
    return manifest.surahs.find((s) => Number(s?.surah) === surahNumber) ?? null;
  }
  const sss = String(surahNumber).padStart(3, '0');
  return manifest.surahs[String(surahNumber)] ?? manifest.surahs[sss] ?? null;
}

/**
 * Resolves the enrichment / pack JSON URL for ANY Surah 1..114 from the active manifest
 * without hard-coding Surah #1 assumptions.
 */
export function resolveSurahEnrichmentUrl(
  manifest: TadabburPackManifest | null,
  surahNumber: number,
  packBaseUrl?: string
): string | null {
  const safeNum = Math.max(1, Math.min(114, Math.floor(surahNumber || 1)));
  const sss = String(safeNum).padStart(3, '0');
  const effectiveBase = manifest?.packs_base_url || packBaseUrl;

  const entry = findManifestSurahEntry(manifest, safeNum);
  if (entry?.enrichmentUrl) {
    return resolvePackUrl(entry.enrichmentUrl, effectiveBase);
  }
  if (entry?.packUrl) {
    return resolvePackUrl(entry.packUrl, effectiveBase);
  }

  const fileKey = `surah-${sss}-enriched.json`;
  const fileMeta = manifest?.files?.[fileKey];
  if (fileMeta) {
    return fileMeta.url
      ? resolvePackUrl(fileMeta.url, effectiveBase)
      : `/tadabbur-data/${fileKey}`;
  }

  if (manifest?.surah_enrichment_template) {
    return interpolatePackTemplate(manifest.surah_enrichment_template, {
      baseUrl: effectiveBase,
      surah: safeNum,
    });
  }

  if (manifest?.surah_pack_template) {
    return interpolatePackTemplate(manifest.surah_pack_template, {
      baseUrl: effectiveBase,
      surah: safeNum,
    });
  }

  return null;
}

/**
 * Resolves a manifest-backed R2 word-level timing JSON URL for a Qari + Surah, if declared.
 */
export function resolveSurahTimingUrl(
  manifest: TadabburPackManifest | null,
  reciter: ResolvedReciterOption,
  surahNumber: number,
  packBaseUrl?: string
): string | null {
  const safeNum = Math.max(1, Math.min(114, Math.floor(surahNumber || 1)));
  const effectiveBase = manifest?.packs_base_url || packBaseUrl;

  const entry = findManifestSurahEntry(manifest, safeNum);
  const direct = entry?.timingsByReciter?.[reciter.id];
  if (direct) {
    return resolvePackUrl(direct, effectiveBase);
  }

  if (reciter.timingUrlTemplate) {
    return interpolatePackTemplate(reciter.timingUrlTemplate, {
      baseUrl: effectiveBase,
      surah: safeNum,
      reciterId: reciter.id,
    });
  }

  if (manifest?.audio_timing_template) {
    return interpolatePackTemplate(manifest.audio_timing_template, {
      baseUrl: effectiveBase,
      surah: safeNum,
      reciterId: reciter.id,
    });
  }

  return null;
}

/**
 * Resolves the Ayah MP3 URL for any manifest-declared or built-in Qari.
 */
export function resolveReciterAudioUrl(
  reciter: ResolvedReciterOption,
  surahNumber: number,
  ayahNumber: number,
  packBaseUrl?: string
): string {
  if (reciter.audioUrlTemplate) {
    return interpolatePackTemplate(reciter.audioUrlTemplate, {
      baseUrl: packBaseUrl,
      surah: surahNumber,
      ayah: ayahNumber,
      reciterId: reciter.id,
    });
  }
  const sss = String(surahNumber).padStart(3, '0');
  const aaa = String(ayahNumber).padStart(3, '0');
  const cleanBase = trimTrailingSlash(reciter.baseUrl);
  return `${cleanBase}/${sss}${aaa}.mp3`;
}
