/**
 * Shared Clips title and filename formatting helpers.
 * Cleans verbose catalog titles (e.g., "Dr Suleman Misbahi Emotional · Baap Ki Shan · Heart Touching ..."),
 * avoids duplicating scholar names, and enforces clean word-boundary caps for UI, OS share sheets, and filenames.
 */

const FILLER_PHRASES_RE =
  /\b(?:heart\s+touching|very\s+emotional|emotional\s+bayan|emotional\s+clip|emotional|full\s+bayan|short\s+bayan|short\s+clip|new\s+bayan|best\s+bayan|latest\s+bayan|special\s+bayan|islamic\s+bayan|whatsapp\s+status|islamic\s+status|status\s+video|official\s+(?:video|audio|hd)|full\s+hd|4k\s+hd|hd\s+audio|audio\s+only|part\s*\d+|ep(?:isode)?\s*\d+|special|new\s+20\d\d|20[12]\d)\b/gi;

const BY_CREDIT_RE = /\bby\s+[a-z0-9._\-\s]{2,40}$/i;
const TRAILING_BUZZ_RE =
  /\s*(?:[-–—·•|]\s*)?(?:heart\s+touching|very\s+emotional|emotional|full\s+bayan|short\s+clip|whatsapp\s+status|official\s+(?:video|audio)|special|part\s*\d+|20[12]\d)\s*$/gi;

function escapeRegExp(str: string): string {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function normalizeWhitespace(text: string): string {
  return String(text || '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/#\S+/g, ' ')
    .replace(/\[[^\]]{1,48}\]/g, ' ')
    .replace(/\((?:official|full|hd|4k|new|latest|audio|video|status|bayan|naat|20\d\d)[^)]{0,32}\)/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stripReciterName(segment: string, reciterName?: string | null): string {
  let out = segment.trim();
  if (!reciterName) return out;
  const cleanReciter = reciterName.trim();
  if (cleanReciter.length < 3) return out;

  // Remove exact reciter name (with optional "by " prefix)
  const fullRe = new RegExp(`(?:\\bby\\s+)?${escapeRegExp(cleanReciter)}`, 'gi');
  out = out.replace(fullRe, ' ');

  // Also strip individual distinctive reciter surname/name if paired with honorifics (e.g. "Dr. Suleman Misbahi")
  const reciterTokens = cleanReciter
    .replace(/\./g, '')
    .split(/\s+/)
    .filter((t) => t.length >= 3);
  if (reciterTokens.length >= 2) {
    const loosePattern = reciterTokens.map(escapeRegExp).join('[\\s.]+');
    out = out.replace(new RegExp(`(?:\\bby\\s+)?${loosePattern}`, 'gi'), ' ');
  }

  return out
    .replace(/^[\s\-–—·•|:,]+|[\s\-–—·•|:,]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function truncateAtWordBoundary(text: string, maxLen: number): string {
  const clean = text.trim();
  if (clean.length <= maxLen) return clean;
  const sliced = clean.slice(0, maxLen).trimEnd();
  const lastSpace = sliced.lastIndexOf(' ');
  if (lastSpace >= Math.floor(maxLen * 0.5)) {
    return sliced.slice(0, lastSpace).replace(/[\s\-–—·•|:,]+$/, '').trim();
  }
  return sliced.replace(/[\s\-–—·•|:,]+$/, '').trim();
}

function scoreSegment(rawSeg: string, reciterName?: string | null): { cleaned: string; score: number } {
  const trimmed = rawSeg.trim();
  if (!trimmed) return { cleaned: '', score: -1000 };

  let stripped = stripReciterName(trimmed, reciterName);
  const hadReciter = stripped.length < trimmed.length - 2;

  // Strip trailing "By <channel>" credit
  const withoutCredit = stripped.replace(BY_CREDIT_RE, '').trim();
  const hadCredit = withoutCredit.length < stripped.length;
  stripped = withoutCredit;

  // Measure how much real topic content remains after removing filler buzzwords
  const coreWithoutFiller = stripped
    .replace(FILLER_PHRASES_RE, ' ')
    .replace(/[\s\-–—·•|:,]+/g, ' ')
    .trim();

  if (coreWithoutFiller.length < 3) {
    return { cleaned: stripped || trimmed, score: -500 };
  }

  // Prefer the cleaned segment (with only trailing buzzwords trimmed if it keeps >= 4 chars)
  let displayCandidate = stripped;
  const trimmedBuzz = displayCandidate.replace(TRAILING_BUZZ_RE, '').trim();
  if (trimmedBuzz.length >= 4) {
    displayCandidate = trimmedBuzz;
  }

  let score = 100;
  // Reward concise, crisp topic phrases (6..45 chars)
  if (displayCandidate.length >= 6 && displayCandidate.length <= 45) {
    score += 35;
  } else if (displayCandidate.length > 45) {
    score -= Math.min(40, displayCandidate.length - 45);
  }
  // Penalize segments that contained scholar name, "By ...", or heavy buzzwords
  if (hadReciter) score -= 45;
  if (hadCredit) score -= 35;
  const fillerRatio = 1 - coreWithoutFiller.length / Math.max(1, stripped.length);
  score -= Math.round(fillerRatio * 60);

  return { cleaned: displayCandidate, score };
}

/**
 * Formats a clean, concise clip title suitable for lower-third HUD and share sheets.
 * Splits on `·`, `|`, `ll`, `—`, ` - `, selects the cleanest topic phrase, strips redundant
 * scholar names/buzzwords, and caps cleanly at a word boundary (~45 chars by default).
 */
export function formatShortClipTitle(
  rawTitle?: string | null,
  reciterName?: string | null,
  maxLen = 45
): string {
  const normalized = normalizeWhitespace(rawTitle || '');
  if (!normalized) return 'Taffarus Clip';

  // Split on common catalog delimiters: ·, •, |, ||, spaced "ll", —, –, spaced " - "
  const segments = normalized
    .split(/\s*(?:[·•│¦]|\|\||\|+|\s+ll\s+|—|–|\s-\s)\s*/i)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length > 1) {
    let best = { cleaned: '', score: -Infinity };
    for (let i = 0; i < segments.length; i += 1) {
      const scored = scoreSegment(segments[i], reciterName);
      // Slight tie-breaker preference for earlier clean segments
      const adjustedScore = scored.score - i * 2;
      if (adjustedScore > best.score) {
        best = { cleaned: scored.cleaned, score: adjustedScore };
      }
    }
    if (best.cleaned && best.score > -200) {
      return truncateAtWordBoundary(best.cleaned, maxLen);
    }
  }

  // Single segment fallback: strip redundant reciter name and trailing credit/buzzwords safely
  let single = stripReciterName(normalized, reciterName);
  single = single.replace(BY_CREDIT_RE, '').trim();
  const singleNoBuzz = single.replace(TRAILING_BUZZ_RE, '').trim();
  if (singleNoBuzz.length >= 4) {
    single = singleNoBuzz;
  }
  const chosen = single.length >= 3 ? single : normalized;
  return truncateAtWordBoundary(chosen, maxLen);
}

/**
 * Builds a short, word-boundary-truncated filename slug (max ~24 chars) prefixed with `taffarus-`.
 * Example: "Dr Suleman Misbahi Emotional · Baap Ki Shan · ..." -> "taffarus-baap-ki-shan.mp4"
 */
export function buildShortClipFilename(
  rawTitle?: string | null,
  ext: 'mp4' | 'png' = 'mp4',
  reciterName?: string | null,
  maxSlugLen = 24
): string {
  const shortTitle = formatShortClipTitle(rawTitle, reciterName, 45);
  const rawSlug = shortTitle
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  let slug = rawSlug;
  if (slug.length > maxSlugLen) {
    const cut = slug.slice(0, maxSlugLen);
    const lastDash = cut.lastIndexOf('-');
    if (lastDash >= Math.floor(maxSlugLen * 0.45)) {
      slug = cut.slice(0, lastDash);
    } else {
      slug = cut.replace(/-+$/, '');
    }
  }

  const finalSlug = slug || 'clip';
  return `taffarus-${finalSlug}.${ext}`;
}

/**
 * Builds concise share metadata (never duplicating scholar name and staying <= 50 chars for title).
 */
export function buildShortShareMeta(
  rawTitle?: string | null,
  reciterName?: string | null,
  deepLink?: string | null
): {
  shortTitle: string;
  shareTitle: string;
  shareText: string;
} {
  const shortTitle = formatShortClipTitle(rawTitle, reciterName, 45);
  const cleanReciter = (reciterName || '').trim();
  const alreadyHasReciter =
    cleanReciter.length >= 3 &&
    shortTitle.toLowerCase().includes(cleanReciter.toLowerCase());

  let shareTitle = shortTitle;
  if (cleanReciter && !alreadyHasReciter) {
    const combined = `${shortTitle} — ${cleanReciter}`;
    if (combined.length <= 50) {
      shareTitle = combined;
    }
  }

  const shareText = cleanReciter && !alreadyHasReciter
    ? `${shortTitle} — ${cleanReciter} on Taffarus`
    : `${shortTitle} on Taffarus`;

  return {
    shortTitle,
    shareTitle: truncateAtWordBoundary(shareTitle, 50),
    shareText: deepLink ? shareText : `${shareText}`,
  };
}
