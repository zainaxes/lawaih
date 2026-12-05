import { Platform } from 'react-native';
import scholarPortraitsData from '../data/scholarPortraits.json';

const portraitRegistry = scholarPortraitsData as {
  byId?: Record<string, string>;
  bySlug?: Record<string, string>;
  archiveRealAudioCovers?: Record<string, string>;
};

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

/**
 * Strictly bans blurry Archive.org auto-generated audio waveforms/spectrograms
 * and synthetic placeholder thumbnails on ALL audio categories
 * (quran_tilawat, bayan, nasheed_naat).
 */
export function isBannedAudioThumbnailUrl(url?: string | null): boolean {
  if (isSyntheticPlaceholderUrl(url)) return true;
  const trimmed = url!.trim();
  return /(archive\.org\/services\/img\/|spectrogram|waveform|__ia_thumb)/i.test(trimmed);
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

/**
 * Looks up a verified HTTP-200 Scholar/Qari/Author portrait fetched from
 * Wikipedia (EN/UR/AR) or Wikimedia Commons.
 */
export function getVerifiedScholarPortrait(
  id?: string | null,
  slug?: string | null
): string | null {
  if (id && portraitRegistry.byId?.[id]) {
    return portraitRegistry.byId[id];
  }
  if (slug) {
    const cleanSlug = slug.trim().toLowerCase();
    if (portraitRegistry.bySlug?.[cleanSlug]) {
      return portraitRegistry.bySlug[cleanSlug];
    }
  }
  return null;
}

/**
 * Resolves the best real cover image for an audio track using strict 3-step priority:
 * 1. Explicit real non-waveform cover_url (archive.org/services/img, spectrogram, waveform BANNED)
 *    or a verified real uploaded .jpg from archive.org/metadata/<id>
 * 2. Inherited Scholar/Qari real portrait URL (Wikipedia/Wikimedia Commons)
 * 3. null -> renders minimalist #1A2E22 dark emerald typographic tile
 */
export function resolveTrackCoverUrl(
  rawCoverUrl?: string | null,
  mediaUrls?: Array<string | null | undefined>,
  reciterAvatarUrl?: string | null
): string | null {
  if (rawCoverUrl && !isBannedAudioThumbnailUrl(rawCoverUrl)) {
    return rawCoverUrl.trim();
  }

  // Check if metadata audit found a genuine non-waveform .jpg cover for this Archive.org item
  if (Array.isArray(mediaUrls) && portraitRegistry.archiveRealAudioCovers) {
    for (const mediaUrl of mediaUrls) {
      const identifier = extractArchiveOrgIdentifier(mediaUrl);
      if (identifier && portraitRegistry.archiveRealAudioCovers[identifier]) {
        return portraitRegistry.archiveRealAudioCovers[identifier];
      }
    }
  }

  if (reciterAvatarUrl && !isBannedAudioThumbnailUrl(reciterAvatarUrl)) {
    return reciterAvatarUrl.trim();
  }

  return null;
}

/**
 * Resolves the best real cover image for a PDF book (pdf_books ONLY):
 * 1. Explicit real cover_url (excluding synthetic /api/art/* placeholders)
 * 2. Derived archive.org/services/img/<id> scanned book cover from pdf_url / epub_or_text_url
 * 3. Author portrait URL if real
 * 4. null -> renders clean minimalist dark emerald typographic book cover
 */
export function resolveBookCoverUrl(
  rawCoverUrl?: string | null,
  pdfUrl?: string | null,
  epubUrl?: string | null,
  authorAvatarUrl?: string | null
): string | null {
  if (rawCoverUrl && !isSyntheticPlaceholderUrl(rawCoverUrl)) {
    return rawCoverUrl.trim();
  }
  const archiveThumb =
    extractArchiveOrgCover(pdfUrl) || extractArchiveOrgCover(epubUrl);
  if (archiveThumb) return archiveThumb;
  if (authorAvatarUrl && !isSyntheticPlaceholderUrl(authorAvatarUrl)) {
    return authorAvatarUrl.trim();
  }
  return null;
}

/**
 * Strips legacy synthetic /api/art/* and Archive.org waveform URLs from scholar/reciter/author avatars,
 * falling back to our HTTP-200 verified Wikipedia/Commons portrait registry.
 */
export function sanitizeAvatarUrl(
  rawAvatarUrl?: string | null,
  id?: string | null,
  slug?: string | null
): string | null {
  if (rawAvatarUrl && !isBannedAudioThumbnailUrl(rawAvatarUrl)) {
    return rawAvatarUrl.trim();
  }
  return getVerifiedScholarPortrait(id, slug);
}

/**
 * Cleans raw filename-style track titles:
 * - Strips URLs and source domains
 * - Strips audio/video file extensions (.mp3, .ogg, .wav, .m4a, .aac, .flac)
 * - Strips leading numeric track prefixes ("0010 ", "02-", "003_")
 * - Replaces underscores and filename-style hyphen chains ("Bul-Hawas-Sunn-O") with spaces
 */
export function cleanTrackTitle(val?: string | null, fallback = 'Lawaih Selection'): string {
  if (!val) return fallback;
  let cleaned = val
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

  // Replace raw filename hyphen chains (2+ hyphens with no spaces, or hyphens between words)
  // while preserving authentic short Arabic/Urdu compounds like "Al-Fatiha" or "Ahl-us-Sunnah"
  const hyphenCount = (cleaned.match(/-/g) || []).length;
  const hasSpaces = /\s/.test(cleaned);
  if (hyphenCount >= 2 && (!hasSpaces || /[A-Za-z0-9]-[A-Za-z0-9]-[A-Za-z0-9]/.test(cleaned))) {
    cleaned = cleaned.replace(/-+/g, ' ');
  } else {
    // Also clean isolated slug hyphens surrounded by 3+ letter words that aren't Arabic/Urdu prefixes (Al-, Ar-, As-, Ash-, Ad-, An-, At-, Az-, ul-, ud-, us-, e-, o-)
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
    trimmed.startsWith('/api/img') ||
    trimmed.startsWith('data:') ||
    trimmed.startsWith('blob:') ||
    trimmed.startsWith('file://')
  ) {
    return trimmed;
  }
  if (Platform.OS === 'web' && /^https?:\/\//i.test(trimmed)) {
    return `/api/img?url=${encodeURIComponent(trimmed)}`;
  }
  return trimmed;
}
