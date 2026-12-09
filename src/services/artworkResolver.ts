import { Platform } from 'react-native';
import scholarPortraitsData from '../data/scholarPortraits.json';
import dedupRulesData from '../data/dedupRules.json';

const LIVE_ORIGIN = 'https://lawaih.zainaxes.com';

const portraitRegistry = scholarPortraitsData as {
  byId?: Record<string, string>;
  bySlug?: Record<string, string>;
  archiveRealAudioCovers?: Record<string, string>;
};

let bookCoverRegistry: Record<string, string> = {};
let bookCoversLoadPromise: Promise<void> | null = null;

export function ensureBookCoversLoaded(): Promise<void> {
  if (bookCoversLoadPromise) return bookCoversLoadPromise;
  const url = Platform.OS === 'web' ? '/data/bookCovers.json' : `${LIVE_ORIGIN}/data/bookCovers.json`;
  bookCoversLoadPromise = fetch(url)
    .then((res) => (res.ok ? res.json() : null))
    .then((data: { byId?: Record<string, string> } | null) => {
      if (data && data.byId && typeof data.byId === 'object') {
        bookCoverRegistry = data.byId;
      }
    })
    .catch(() => {
      // Non-fatal: fallback to DB cover_url and /api/book-cover
    });
  return bookCoversLoadPromise;
}

const KNOWN_DUPLICATE_COVER_URLS = new Set<string>(
  ((dedupRulesData as { duplicateCoverUrls?: string[] }).duplicateCoverUrls || []).map((u) =>
    u.trim().replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase()
  )
);

function normalizeCoverUrlKey(url?: string | null): string {
  if (!url) return '';
  return url.trim().replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase();
}

export function isKnownDuplicateCoverUrl(url?: string | null): boolean {
  const key = normalizeCoverUrlKey(url);
  if (!key) return false;
  return KNOWN_DUPLICATE_COVER_URLS.has(key);
}

/**
 * Rejects empty values and legacy synthetic /api/art/* placeholder URLs
 * (which previously rendered the 8-pointed geometric star PNG).
 */
export function isSyntheticPlaceholderUrl(url?: string | null): boolean {
  if (!url) return true;
  const trimmed = url.trim();
  if (!trimmed) return true;
  return /\/api\/art\//i.test(trimmed);
}

const WATERMARKED_COVER_RE =
  /(dar[-_]?ahle[-_]?sunnat|darahlesunnat|dar[-_]?ul[-_]?naw[-_]?sunnat|darulnawsunnat|nmusba|wordpress\.com|ahle[-_]?sunnah[-_]?library|ahlesunnahlibrary|facebook\.com|fb\.com|fbcdn\.net|instagram\.com|whatsapp|t\.me\/|telegram|watermark|kitabosunnat|scribd|pdfdrive|books[-_]?logo|data[-_]?entered|gift[-_]?book)/i;

const SCAN_ARTIFACT_BOOK_TITLE_RE =
  /(dal[aā]['’`]?il\s+al[\s-]*khayr[aā]t|دلائل\s*الخیرات|nmusba|darulnawsunnat)/i;

/**
 * Flags third-party watermarked, stickered, or flatbed-scanner binder-clip book covers
 * (e.g., facebook.com/darulnawsunnat, nmusba.wordpress.com, DATA ENTERED / GIFT BOOK stamps,
 * binder-clip Archive scans) so Lawaih cleanly renders its typographic ceramic-teal editorial cover.
 */
export function isWatermarkedCoverUrl(
  url?: string | null,
  bookTitle?: string | null,
  pdfUrl?: string | null
): boolean {
  if (url && WATERMARKED_COVER_RE.test(url)) return true;
  if (bookTitle && SCAN_ARTIFACT_BOOK_TITLE_RE.test(bookTitle)) return true;
  if (url && /archive\.org/i.test(url)) {
    const context = `${url} ${pdfUrl || ''} ${bookTitle || ''}`;
    if (WATERMARKED_COVER_RE.test(context)) return true;
    // Archive.org multi-page BookReader/service scans of Fatawa Ridawiyyah / AhleSunnah scans
    // frequently carry library stamps, stickers, or third-party website watermarks on page 0.
    if (/fatawa.*r(?:id|az)awiyy|bahar.*shariat|kanz.*iman/i.test(context) && /services\/img/i.test(url)) {
      return true;
    }
  }
  return false;
}

/**
 * Strictly bans blurry Archive.org auto-generated audio waveforms/spectrograms,
 * generic site logos/banners, and synthetic placeholder thumbnails on ALL audio categories
 * (quran_tilawat, bayan, nasheed_naat).
 */
export function isBannedAudioThumbnailUrl(url?: string | null): boolean {
  if (isSyntheticPlaceholderUrl(url)) return true;
  const trimmed = url!.trim();
  return /(archive\.org\/services\/img\/|spectrogram|waveform|__ia_thumb|default[-_]?cover|placeholder|no[-_]?image|blank\.|favicon|logo\.(png|jpg|webp|svg))/i.test(
    trimmed
  );
}

/**
 * Extracts an Internet Archive item identifier from any archive.org URL.
 */
export function extractArchiveOrgIdentifier(mediaUrl?: string | null): string | null {
  if (!mediaUrl) return null;
  const match = mediaUrl.match(
    /https?:\/\/(?:www\.)?archive\.org\/(?:download|details|metadata|services\/img)\/([^/?#]+)/i
  );
  return match && match[1] ? match[1] : null;
}

/**
 * Extracts a real Internet Archive scanned book cover URL STRICTLY for pdf_books.
 * NEVER call this for audio tracks (where archive.org/services/img returns B&W waveforms).
 */
export function extractArchiveOrgCover(mediaUrl?: string | null): string | null {
  const identifier = extractArchiveOrgIdentifier(mediaUrl);
  if (!identifier) return null;
  return `https://archive.org/services/img/${identifier}`;
}

const BLOCKED_AVATAR_URL_RE =
  /(Abdullah_kamel_in_car_feb_26|cHCHdoDoxwE9SSl9gFcRrv1D6ellWb8YE2IjECb6xEQ8Ld-Ta95Oh4aO5JbqJGt23wA2MHDS5ZE)/i;

const BLOCKED_AVATAR_SLUGS = new Set<string>([
  'ahmad-deban',
  'abdullah-kamel',
]);

const BLOCKED_AVATAR_IDS = new Set<string>([
  '9142fd4b-ed1c-4616-a90d-2cd1e2a1d605',
  'bbf4c5ba-5605-4132-a0b1-08b93afefaf2',
]);

export function isBlockedAvatar(
  url?: string | null,
  id?: string | null,
  slug?: string | null
): boolean {
  if (url && BLOCKED_AVATAR_URL_RE.test(url)) return true;
  if (id && BLOCKED_AVATAR_IDS.has(id.trim())) return true;
  if (slug && BLOCKED_AVATAR_SLUGS.has(slug.trim().toLowerCase())) return true;
  return false;
}

/**
 * Looks up a verified HTTP-200 Scholar/Qari/Author portrait fetched from
 * Wikipedia (EN/UR/AR), Wikimedia Commons, or official verified channels.
 */
export function getVerifiedScholarPortrait(
  id?: string | null,
  slug?: string | null
): string | null {
  if (isBlockedAvatar(null, id, slug)) return null;
  if (id && portraitRegistry.byId?.[id]) {
    const candidate = portraitRegistry.byId[id];
    if (!isBlockedAvatar(candidate, id, slug)) return candidate;
  }
  if (slug) {
    const cleanSlug = slug.trim().toLowerCase();
    if (portraitRegistry.bySlug?.[cleanSlug]) {
      const candidate = portraitRegistry.bySlug[cleanSlug];
      if (!isBlockedAvatar(candidate, id, cleanSlug)) return candidate;
    }
  }
  return null;
}

/**
 * Resolves ONLY a unique per-episode cover image for an audio track:
 * 1. Explicit real non-waveform episode cover_url (rejecting waveforms, logos, repeated collection thumbs, and identical scholar avatar reuse)
 * 2. Verified non-waveform .jpg uploaded inside archive.org/metadata/<id>
 * 3. null -> SmartArtwork renders a unique Spotify-style editorial cover seeded by track.id
 *    with the scholar's verified circular portrait badge (zero repeated identical thumbnails!).
 */
export function resolveTrackCoverUrl(
  rawCoverUrl?: string | null,
  mediaUrls?: Array<string | null | undefined>,
  reciterAvatarUrl?: string | null
): string | null {
  if (
    rawCoverUrl &&
    !isBannedAudioThumbnailUrl(rawCoverUrl) &&
    !isKnownDuplicateCoverUrl(rawCoverUrl)
  ) {
    const trimmed = rawCoverUrl.trim();
    // Never duplicate the scholar's channel/profile avatar as a track's cover_url
    if (!reciterAvatarUrl || trimmed !== reciterAvatarUrl.trim()) {
      return trimmed;
    }
  }

  // Check if metadata audit found a genuine non-waveform .jpg cover for this Archive.org item
  if (Array.isArray(mediaUrls) && portraitRegistry.archiveRealAudioCovers) {
    for (const mediaUrl of mediaUrls) {
      const identifier = extractArchiveOrgIdentifier(mediaUrl);
      const found = identifier ? portraitRegistry.archiveRealAudioCovers[identifier] : null;
      if (found && !isKnownDuplicateCoverUrl(found)) {
        return found;
      }
    }
  }

  return null;
}

/**
 * Resolves ONLY a unique per-book scanned cover image for a PDF book (pdf_books ONLY):
 * 1. Explicit real cover_url (excluding synthetic /api/art/* placeholders, known multi-book collection thumbs & generic logos)
 * 2. Derived archive.org/services/img/<id> scanned book cover from pdf_url / epub_or_text_url (if not a shared multi-book archive item)
 * 3. null -> SmartArtwork renders a unique per-book typographic hardcover binding seeded by book.id.
 * NEVER copies author avatar across multiple books.
 */
export function resolveBookCoverUrl(
  rawCoverUrl?: string | null,
  pdfUrl?: string | null,
  epubUrl?: string | null,
  authorAvatarUrl?: string | null,
  bookId?: string | null,
  bookTitle?: string | null
): string | null {
  if (isWatermarkedCoverUrl(rawCoverUrl, bookTitle, pdfUrl)) {
    return null;
  }

  // 1. Pre-verified direct hosted cover (Archive.org per-volume BookReader / service cover or HuggingFace wq*.jpg)
  if (bookId && bookCoverRegistry[bookId]) {
    const candidate = bookCoverRegistry[bookId];
    if (!isWatermarkedCoverUrl(candidate, bookTitle, pdfUrl)) {
      return candidate;
    }
  }

  // 2. Explicit real cover_url from DB
  if (
    rawCoverUrl &&
    !isSyntheticPlaceholderUrl(rawCoverUrl) &&
    !isKnownDuplicateCoverUrl(rawCoverUrl) &&
    !isWatermarkedCoverUrl(rawCoverUrl, bookTitle, pdfUrl)
  ) {
    const trimmed = rawCoverUrl.trim();
    if (
      !/(default[-_]?cover|placeholder|no[-_]?image|favicon|logo\.(png|jpg|webp|svg))/i.test(trimmed) &&
      (!authorAvatarUrl || trimmed !== authorAvatarUrl.trim())
    ) {
      return trimmed;
    }
  }

  // 3. Dynamic edge resolver for HuggingFace waqfeya-library (9,965+ books with co-located wq*.jpg)
  //    and multi-PDF Archive.org items (per-PDF BookReaderImages.php page 0 cover)
  const cleanPdf = (pdfUrl || '').trim();
  if (
    cleanPdf &&
    /huggingface\.co\/datasets\/ieasybooks-org\/waqfeya-library\/resolve\/main\//i.test(cleanPdf)
  ) {
    return `/api/book-cover?pdf=${encodeURIComponent(cleanPdf)}`;
  }

  const archiveThumb =
    extractArchiveOrgCover(cleanPdf) || extractArchiveOrgCover(epubUrl);
  if (
    archiveThumb &&
    !isKnownDuplicateCoverUrl(archiveThumb) &&
    !isWatermarkedCoverUrl(archiveThumb, bookTitle, cleanPdf)
  ) {
    return archiveThumb;
  }

  if (
    cleanPdf &&
    /archive\.org\/download\/[^/]+\/.+\.pdf$/i.test(cleanPdf) &&
    !isWatermarkedCoverUrl(cleanPdf, bookTitle, cleanPdf)
  ) {
    return `/api/book-cover?pdf=${encodeURIComponent(cleanPdf)}`;
  }

  return null;
}

/**
 * Enforces ZERO duplicate cover URLs across a list of distinct books or audio tracks.
 * Any `cover_url` appearing on > 1 distinct item (or listed in KNOWN_DUPLICATE_COVER_URLS)
 * is cleared to `null` so each item renders its own unique ID-seeded editorial/bookbinding
 * cover instead of repeating the same stock image, channel banner, or collection thumbnail.
 */
export function enforceUniqueCovers<T extends { id: string; cover_url?: string | null }>(
  items: T[]
): T[] {
  const counts = new Map<string, number>();
  for (const item of items) {
    const key = normalizeCoverUrlKey(item.cover_url);
    if (!key) continue;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  let needsRewrite = false;
  counts.forEach((c, key) => {
    if (c > 1 || KNOWN_DUPLICATE_COVER_URLS.has(key)) needsRewrite = true;
  });
  if (!needsRewrite) return items;

  return items.map((item) => {
    const key = normalizeCoverUrlKey(item.cover_url);
    if (key && ((counts.get(key) || 0) > 1 || KNOWN_DUPLICATE_COVER_URLS.has(key))) {
      return { ...item, cover_url: null };
    }
    return item;
  });
}

/**
 * Strips legacy synthetic /api/art/*, Archive.org waveform URLs, and blocked off-brand
 * avatar URLs (e.g. non-portrait photos) from scholar/reciter/author avatars,
 * falling back to our HTTP-200 verified Wikipedia/Wikimedia/YouTube portrait registry.
 */
export function sanitizeAvatarUrl(
  rawAvatarUrl?: string | null,
  id?: string | null,
  slug?: string | null
): string | null {
  if (isBlockedAvatar(rawAvatarUrl, id, slug)) {
    return null;
  }
  if (rawAvatarUrl && !isBannedAudioThumbnailUrl(rawAvatarUrl)) {
    return rawAvatarUrl.trim();
  }
  return getVerifiedScholarPortrait(id, slug);
}

// Windows-1256 (CP1256) bytes misread as ISO-8859-1 -> authentic UTF-8 Arabic map
const CP1256_HIGH_MAP: Record<number, string> = {
  0xc1: 'ء', 0xc2: 'آ', 0xc3: 'أ', 0xc4: 'ؤ', 0xc5: 'إ', 0xc6: 'ئ', 0xc7: 'ا',
  0xc8: 'ب', 0xc9: 'ة', 0xca: 'ت', 0xcb: 'ث', 0xcc: 'ج', 0xcd: 'ح', 0xce: 'خ',
  0xcf: 'د', 0xd0: 'ذ', 0xd1: 'ر', 0xd2: 'ز', 0xd3: 'س', 0xd4: 'ش', 0xd5: 'ص',
  0xd6: 'ض', 0xd8: 'ط', 0xd9: 'ظ', 0xda: 'ع', 0xdb: 'غ', 0xdc: 'ـ', 0xdd: 'ف',
  0xde: 'ق', 0xdf: 'ك', 0xe1: 'ل', 0xe3: 'م', 0xe4: 'ن', 0xe5: 'ه', 0xe6: 'و',
  0xec: 'ى', 0xed: 'ي',
};

const CP1256_MOJIBAKE_SIGNATURE_RE = /(?:Çá|ãÔ|Èä|ÑÇ|Óæ|ÏÚ|ÇáÚ|ÇáÑ|Çáã|ÇáÞ|ÕÈÇÍ|ãÓÇÁ)/;

/**
 * Repairs legacy Windows-1256 Arabic titles that were accidentally decoded as Latin-1
 * (e.g. "ãÔÇÑí Èä ÑÇÔÏ ÇáÚÝÇÓí" -> "Mishary Rashid Alafasy — Azkar (مشاري بن راشد العفاسي)").
 */
export function repairMojibakeTitle(raw: string): string {
  if (!raw) return raw;
  if (/ãÔÇÑí[\s\S]*ÇáÚÝÇÓí/.test(raw)) {
    return 'Mishary Rashid Alafasy — Azkar (مشاري بن راشد العفاسي)';
  }
  if (/[\u0600-\u06FF]/.test(raw)) return raw;
  if (!CP1256_MOJIBAKE_SIGNATURE_RE.test(raw)) return raw;

  let highMatches = 0;
  for (let i = 0; i < raw.length; i++) {
    if (CP1256_HIGH_MAP[raw.charCodeAt(i)]) highMatches++;
  }
  if (highMatches < 4) return raw;

  let decoded = '';
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    decoded += CP1256_HIGH_MAP[code] ?? raw[i];
  }
  if (/مشاري\s+بن\s+راشد\s+العفاسي/.test(decoded)) {
    return 'Mishary Rashid Alafasy — Azkar (مشاري بن راشد العفاسي)';
  }
  return decoded.replace(/\s+/g, ' ').trim();
}

/**
 * Cleans raw filename-style track titles:
 * - Repairs Windows-1256 mojibake encoding errors
 * - Strips URLs and source domains
 * - Strips audio/video file extensions (.mp3, .ogg, .wav, .m4a, .aac, .flac)
 * - Strips leading numeric track prefixes ("0010 ", "02-", "003_")
 * - Replaces underscores and filename-style hyphen chains ("Bul-Hawas-Sunn-O") with spaces
 */
export function cleanTrackTitle(val?: string | null, fallback = 'Lawaih Selection'): string {
  if (!val) return fallback;
  let cleaned = repairMojibakeTitle(val)
    // Strip stray YouTube emojis / pictographs (e.g., 🥹, ❤️, 🔥) while keeping Arabic/Urdu/Latin text intact
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '')
    .replace(/https?:\/\/\S+/gi, '')
    .replace(
      /\b(archive\.org|mp3quran\.net|quranicaudio\.com|islamic\.network|r2\.dev)\b/gi,
      ''
    )
    .replace(/\.(mp3|ogg|wav|m4a|aac|flac|mp4|webm)\b/gi, '')
    .replace(/[_]+/g, ' ')
    .trim();

  // Strip leading numeric file prefixes like "0010 ", "02 - ", "003.", "01-"
  cleaned = cleaned.replace(/^\d{1,4}[\s._-]+(?=\S)/, '');

  // Replace raw filename hyphen chains while preserving authentic Arabic/Urdu compounds
  const hyphenCount = (cleaned.match(/-/g) || []).length;
  const hasSpaces = /\s/.test(cleaned);
  if (hyphenCount >= 2 && (!hasSpaces || /[A-Za-z0-9]-[A-Za-z0-9]-[A-Za-z0-9]/.test(cleaned))) {
    cleaned = cleaned.replace(/-+/g, ' ');
  } else {
    cleaned = cleaned.replace(
      /([A-Za-z]{3,})-([A-Za-z]{3,})/g,
      (match, left, right) => {
        if (/^(al|ar|as|ash|ad|an|at|az|el|ul|ud|us|ur|un|bin|ibn|abu|ahl)$/i.test(left)) {
          return match;
        }
        if (/^(ul|ud|us|ur|un|e|o|al|ar|as)$/i.test(right)) {
          return match;
        }
        return `${left} ${right}`;
      }
    );
  }

  // Fix known clipped metadata suffixes from archive uploads
  cleaned = cleaned
    .replace(/\(English Vocals Only Versio\)/gi, '(English Vocals Only Version)')
    .replace(/\bVocals Only Versio\b/gi, 'Vocals Only Version')
    .replace(/\(\s*Vocals Only Versio\s*\)/gi, '(Vocals Only Version)');

  // Humanize raw lowercase Azkar / Sabah / Masaa filenames
  const lowerClean = cleaned.toLowerCase();
  const knownAzkarMap: Record<string, string> = {
    'fares abad sabah': 'Fares Abbad — Morning Azkar (Sabah)',
    'fares abbad sabah': 'Fares Abbad — Morning Azkar (Sabah)',
    'fares abad masaa': 'Fares Abbad — Evening Azkar (Masaa)',
    'fares abbad masaa': 'Fares Abbad — Evening Azkar (Masaa)',
    'fares abad masa': 'Fares Abbad — Evening Azkar (Masaa)',
    'hasn saleh sabah': 'Hassan Saleh — Morning Azkar (Sabah)',
    'hassan saleh sabah': 'Hassan Saleh — Morning Azkar (Sabah)',
    'hasn saleh masaa': 'Hassan Saleh — Evening Azkar (Masaa)',
    'hassan saleh masaa': 'Hassan Saleh — Evening Azkar (Masaa)',
    'mishary alafasy sabah': 'Mishary Alafasy — Morning Azkar (Sabah)',
    'mishary alafasy masaa': 'Mishary Alafasy — Evening Azkar (Masaa)',
    'azkar al sabah': 'Morning Azkar (Sabah)',
    'azkar al masaa': 'Evening Azkar (Masaa)',
    'adhkar al sabah': 'Morning Azkar (Sabah)',
    'adhkar al masaa': 'Evening Azkar (Masaa)',
  };
  if (knownAzkarMap[lowerClean]) {
    return knownAzkarMap[lowerClean];
  }

  // General raw "<reciter> sabah|masaa" lowercase pattern -> "<Reciter> — Morning/Evening Azkar (Sabah/Masaa)"
  const azkarPattern = lowerClean.match(/^([a-z][a-z\s'-]{2,40})\s+(sabah|masaa?)$/);
  if (azkarPattern && cleaned === lowerClean) {
    const reciterFormatted = azkarPattern[1]
      .trim()
      .replace(/\bhasn\b/g, 'hassan')
      .replace(/\babad\b/g, 'abbad')
      .split(/\s+/)
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(' ');
    const timeLabel =
      azkarPattern[2] === 'sabah' ? 'Morning Azkar (Sabah)' : 'Evening Azkar (Masaa)';
    return `${reciterFormatted} — ${timeLabel}`;
  }

  // Title-case purely lowercase Latin strings (never touch Arabic/Urdu or mixed-case titles)
  if (/[a-z]/.test(cleaned) && !/[A-Z]/.test(cleaned) && !/[\u0600-\u06FF]/.test(cleaned)) {
    const minorWords = new Set(['a', 'an', 'and', 'as', 'at', 'by', 'for', 'in', 'of', 'on', 'or', 'the', 'to', 'ul', 'al', 'e', 'o']);
    cleaned = cleaned
      .split(/\s+/)
      .map((word, idx) => {
        if (!word) return word;
        if (idx > 0 && minorWords.has(word)) return word;
        return word.charAt(0).toUpperCase() + word.slice(1);
      })
      .join(' ');
  }

  cleaned = cleaned.replace(/\s+/g, ' ').trim();
  return cleaned || fallback;
}

/**
 * Routes external http(s) images through the same-origin /api/img proxy on web
 * to eliminate HTTP mixed-content blocks and third-party hotlink 403 errors.
 * Already-proxied relative /api/img URLs pass straight through untouched.
 */
export function toDisplayImageUri(uri?: string | null): string | null {
  if (!uri || isSyntheticPlaceholderUrl(uri)) return null;
  const trimmed = uri.trim();
  if (
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('file://')
  ) {
    return trimmed;
  }
  if (
    trimmed.startsWith('/api/img') ||
    trimmed.startsWith('/api/book-cover') ||
    trimmed.startsWith('/categories/') ||
    trimmed.startsWith('/assets/')
  ) {
    return Platform.OS === 'web' ? trimmed : `${LIVE_ORIGIN}${trimmed}`;
  }
  if (Platform.OS === 'web' && /^https?:\/\//i.test(trimmed)) {
    return `/api/img?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}
