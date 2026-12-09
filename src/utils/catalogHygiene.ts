import type React from 'react';
import scholarPortraitsData from '../data/scholarPortraits.json';
import type { Reciter } from '../types/catalog';

export type ScholarRole =
  | 'qari'
  | 'scholar'
  | 'naat_khwan'
  | 'author'
  | 'creator'
  | 'institution';

export interface ScholarAvatarInput {
  id?: string | null;
  slug?: string | null;
  avatar_url?: string | null;
  name?: string | null;
}

interface ScholarPortraitsSchema {
  byId?: Record<string, string>;
  bySlug?: Record<string, string>;
}

const PORTRAITS = scholarPortraitsData as ScholarPortraitsSchema;
const PORTRAIT_BY_ID: Record<string, string> = PORTRAITS.byId || {};
const PORTRAIT_BY_SLUG: Record<string, string> = PORTRAITS.bySlug || {};

const WATERMARKED_HOST_RE =
  /(shutterstock|gettyimages|istockphoto|alamy|123rf|dreamstime|depositphotos|vecteezy|watermark)/i;

const QUARANTINED_TITLE_RE =
  /^\s*(test\s*track|untitled\s*\d*|sample\s*audio|placeholder|dummy)\s*$/i;

const RTL_RE = /[\u0600-\u06FF\u0750-\u077F\uFB50-\uFDFF\uFE70-\uFEFF]/;

const EXCLUDED_SLUGS = new Set<string>([
  'unknown',
  'unknown-artist',
  'various-artists',
  'test-user',
]);

export function isExcludedScholar(
  name?: string | null,
  slug?: string | null
): boolean {
  const s = String(slug || '').toLowerCase().trim();
  const n = String(name || '').toLowerCase().trim();
  if (!n && !s) return true;
  if (EXCLUDED_SLUGS.has(s) || EXCLUDED_SLUGS.has(n)) return true;
  return false;
}

export function isQuarantinedTrackTitle(title?: string | null): boolean {
  const t = String(title || '').trim();
  if (!t) return true;
  return QUARANTINED_TITLE_RE.test(t);
}

export function isWatermarkedCoverUrl(
  url?: string | null,
  _title?: string | null
): boolean {
  if (!url) return false;
  return WATERMARKED_HOST_RE.test(String(url));
}

export function normalizeBookTitle(
  raw?: string | null,
  fallback = 'Sunni Manuscript'
): string {
  const cleaned = String(raw || '')
    .replace(/\.(pdf|epub|djvu|txt)$/i, '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

export function normalizeAuthorName(
  raw?: string | null,
  fallback = 'Sunni Scholar'
): string {
  const cleaned = String(raw || '')
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || /^unknown$/i.test(cleaned)) return fallback;
  return cleaned;
}

export function getScholarInitials(name?: string | null): string {
  const clean = String(name || '')
    .replace(
      /\b(hazrat|allama|maulana|molana|mufti|qari|hafiz|shaykh|sheikh|shaikh|syed|peer|pir|dr|imam|haji|al-haj)\b/gi,
      ''
    )
    .replace(/\s+/g, ' ')
    .trim();
  const source = clean || String(name || 'L').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'LW';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function resolveScholarRole(
  reciter?: Partial<Reciter> | null,
  trackCategorySlugs?: string[] | null
): ScholarRole {
  const explicit = String(reciter?.creator_role || reciter?.role || '')
    .toLowerCase()
    .trim();
  if (explicit === 'qari' || explicit === 'reciter' || explicit === 'qari / reciter') {
    return 'qari';
  }
  if (explicit === 'naat_khwan' || explicit === 'naat khawan' || explicit === 'naat') {
    return 'naat_khwan';
  }
  if (explicit === 'institution' || explicit === 'publisher / library') {
    return 'institution';
  }
  if (explicit === 'scholar' || explicit === 'speaker' || explicit === 'scholar / speaker') {
    return 'scholar';
  }
  if (explicit === 'author' || explicit === 'publisher') {
    return 'author';
  }

  const cats = (trackCategorySlugs || []).map((c) => c.toLowerCase());
  if (cats.length > 0) {
    const quranCount = cats.filter((c) => c === 'quran' || c.includes('tilawat')).length;
    const naatCount = cats.filter((c) => c === 'naats' || c.includes('naat') || c.includes('hamd')).length;
    const bayanCount = cats.filter((c) => c === 'bayans' || c.includes('bayan') || c.includes('seerah') || c.includes('tafsir')).length;
    if (quranCount >= naatCount && quranCount >= bayanCount && quranCount > 0) {
      return 'qari';
    }
    if (naatCount >= bayanCount && naatCount > 0) {
      return 'naat_khwan';
    }
    if (bayanCount > 0) {
      return 'scholar';
    }
  }

  const hint = `${reciter?.name || ''} ${reciter?.slug || ''} ${reciter?.bio || ''}`.toLowerCase();
  if (/\b(dawat-?e-?islami|academy|foundation|institute|dar-?ul-?ifta|jamia|markaz)\b/i.test(hint)) {
    return 'institution';
  }
  if (/\b(qari|qaari|al-?sudais|alafasy|alafasi|minshawi|hussary|shuraim|ghamdi|dosari|ajmi|huthaif|mueaqly|basit|balushi|kurdi|sobhi)\b/i.test(hint)) {
    return 'qari';
  }
  if (/\b(naat|owais|qadri\s*naat|khawan|khwan|sana\s*khwan|fasihuddin|soharwardi|shahbaz\s*qamar|farhan\s*ali|hafiz\s*tahir|ahmed\s*raza\s*qadri)\b/i.test(hint)) {
    return 'naat_khwan';
  }
  if (/\b(mufti|allama|maulana|molana|shaykh|sheikh|imam|peer|pir|scholar|speaker)\b/i.test(hint)) {
    return 'scholar';
  }
  return 'scholar';
}

export function getScholarRoleLabel(role?: ScholarRole | string | null): string {
  switch (String(role || '').toLowerCase()) {
    case 'qari':
      return 'Quran Qari';
    case 'naat_khwan':
      return 'Naat Khawan';
    case 'institution':
      return 'Sunni Institution';
    case 'author':
      return 'Sunni Author';
    case 'scholar':
      return 'Sunni Scholar';
    default:
      return 'Verified Creator';
  }
}

export function getScholarVerifiedLabel(role?: ScholarRole | string | null): string {
  switch (String(role || '').toLowerCase()) {
    case 'qari':
      return 'Verified Qari';
    case 'naat_khwan':
      return 'Verified Naat Khawan';
    case 'institution':
      return 'Verified Sunni Institution';
    case 'author':
      return 'Verified Sunni Author';
    case 'scholar':
      return 'Verified Sunni Scholar';
    default:
      return 'Verified Ahl-us-Sunnah';
  }
}

export function getCanonicalScholarAvatar(
  reciter?: Partial<Reciter> | ScholarAvatarInput | null
): string | null {
  if (!reciter) return null;
  if (reciter.id && PORTRAIT_BY_ID[reciter.id]) {
    return PORTRAIT_BY_ID[reciter.id];
  }
  const slug = String(reciter.slug || '').toLowerCase().trim();
  if (slug && PORTRAIT_BY_SLUG[slug]) {
    return PORTRAIT_BY_SLUG[slug];
  }
  const raw = reciter.avatar_url ? String(reciter.avatar_url).trim() : '';
  if (raw && !isWatermarkedCoverUrl(raw)) {
    return raw;
  }
  return null;
}

export function resolveScholarAvatar(
  reciter?: Partial<Reciter> | ScholarAvatarInput | null
): string | null {
  return getCanonicalScholarAvatar(reciter);
}

export function enforceUniqueScholarAvatars<T extends Partial<Reciter>>(
  reciters: T[]
): T[] {
  const seen = new Set<string>();
  return reciters.map((r) => {
    const canonical = getCanonicalScholarAvatar(r);
    if (!canonical) {
      return { ...r, avatar_url: null };
    }
    const key = canonical.toLowerCase();
    // Allow known canonical portraits from scholarPortraits.json even across aliases
    const isVerifiedPortrait = Boolean(
      (r.id && PORTRAIT_BY_ID[r.id]) ||
        (r.slug && PORTRAIT_BY_SLUG[String(r.slug).toLowerCase()])
    );
    if (!isVerifiedPortrait && seen.has(key)) {
      return { ...r, avatar_url: null };
    }
    seen.add(key);
    return { ...r, avatar_url: canonical };
  });
}

export function enforceTrackCategoryGuardrail(
  title: string,
  dbCategorySlug?: string | null
): string {
  const slug = String(dbCategorySlug || '').toLowerCase().trim();
  const t = String(title || '').toLowerCase();
  if (/\b(live\s*radio|24\/?7|makkah\s*live|madinah\s*live)\b/i.test(t)) {
    return 'radios';
  }
  if (/\b(surah|sura|tilawat|tilawah|juz\s*\d+|para\s*\d+)\b/i.test(t) && (!slug || slug === 'general')) {
    return 'quran';
  }
  if (/\b(naat|hamd|manqabat|salam|ya\s*nabi|mustafa\s*jaan)\b/i.test(t) && (!slug || slug === 'general')) {
    return 'naats';
  }
  if (/\b(dua|azkar|adhkar|wazaif|tasbih|istighfar|durood)\b/i.test(t) && (!slug || slug === 'general')) {
    return 'azkar';
  }
  return slug || 'bayans';
}

export function splitBilingualTitle(
  title?: string | null
): { latin: string; rtl: string } | null {
  const raw = String(title || '').trim();
  if (!raw || !RTL_RE.test(raw)) return null;

  const sepMatch = raw.split(/\s*[|·•—–]\s*/);
  if (sepMatch.length >= 2) {
    const latinPart = sepMatch.filter((p) => !RTL_RE.test(p)).join(' · ').trim();
    const rtlPart = sepMatch.filter((p) => RTL_RE.test(p)).join(' · ').trim();
    if (latinPart && rtlPart) {
      return { latin: latinPart, rtl: rtlPart };
    }
  }

  const parenMatch = raw.match(/^([^()]+?)\s*\(([^()]+)\)\s*$/);
  if (parenMatch) {
    const a = parenMatch[1].trim();
    const b = parenMatch[2].trim();
    if (!RTL_RE.test(a) && RTL_RE.test(b)) return { latin: a, rtl: b };
    if (RTL_RE.test(a) && !RTL_RE.test(b)) return { latin: b, rtl: a };
  }

  return null;
}

export function bilingualClampStyle(lines = 2): React.CSSProperties {
  return {
    display: '-webkit-box',
    WebkitLineClamp: lines,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    textOverflow: 'ellipsis',
  };
}
