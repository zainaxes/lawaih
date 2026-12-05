import { Platform } from 'react-native';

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
 * Extracts a real Internet Archive thumbnail URL from any archive.org
 * download, details, or metadata media/PDF URL.
 */
export function extractArchiveOrgCover(mediaUrl?: string | null): string | null {
  if (!mediaUrl) return null;
  const match = mediaUrl.match(
    /https?:\/\/(?:www\.)?archive\.org\/(?:download|details|metadata)\/([^/?#]+)/i
  );
  if (!match || !match[1]) return null;
  return `https://archive.org/services/img/${match[1]}`;
}

/**
 * Resolves the best real cover image for an audio/video track:
 * 1. Explicit real cover_url (excluding synthetic /api/art/* placeholders)
 * 2. Derived archive.org thumbnail from its audio/video URL
 * 3. Inherited Scholar/Qari portrait URL (for sources like mp3quran.net)
 * 4. null (renders clean typographic cover with Title + Scholar name)
 */
export function resolveTrackCoverUrl(
  rawCoverUrl?: string | null,
  mediaUrls?: Array<string | null | undefined>,
  reciterAvatarUrl?: string | null
): string | null {
  if (rawCoverUrl && !isSyntheticPlaceholderUrl(rawCoverUrl)) {
    return rawCoverUrl.trim();
  }
  if (Array.isArray(mediaUrls)) {
    for (const mediaUrl of mediaUrls) {
      const archiveThumb = extractArchiveOrgCover(mediaUrl);
      if (archiveThumb) return archiveThumb;
    }
  }
  if (reciterAvatarUrl && !isSyntheticPlaceholderUrl(reciterAvatarUrl)) {
    return reciterAvatarUrl.trim();
  }
  return null;
}

/**
 * Resolves the best real cover image for a PDF book:
 * 1. Explicit real cover_url (excluding synthetic /api/art/* placeholders)
 * 2. Derived archive.org thumbnail from pdf_url / epub_or_text_url
 * 3. Author portrait URL if real
 * 4. null (renders clean typographic cover with Book Title + Author)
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
 * Strips legacy synthetic /api/art/* URLs from scholar/reciter/author avatars.
 */
export function sanitizeAvatarUrl(rawAvatarUrl?: string | null): string | null {
  if (!rawAvatarUrl || isSyntheticPlaceholderUrl(rawAvatarUrl)) return null;
  return rawAvatarUrl.trim();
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
