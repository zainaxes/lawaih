import type React from 'react';
import { isWatermarkedCoverUrl, sanitizeAvatarUrl } from '../services/artworkResolver';

export { isWatermarkedCoverUrl };

/**
 * Strips raw library / MARC catalog prefixes (e.g., "880-01 ", "245-00:", "[PDF]")
 * and normalizes all-lowercase Latin titles to readable Title Case while
 * preserving Arabic, Urdu, and mixed-script text cleanly.
 */
const LOWERCASE_CONNECTORS = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'by',
  'for',
  'from',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'with',
]);

export function normalizeBookTitle(raw?: string | null, fallback = 'Sunni Manuscript'): string {
  if (!raw) return fallback;
  let s = String(raw)
    // Strip MARC / library cataloging prefixes like "880-01 ", "880-02/", "245-00 - ", "001: "
    .replace(/^(?:\[?PDF\]?\s*)+/i, '')
    .replace(/^(?:\d{3}-\d{2}(?:\/\$\d)?|\d{3}\s*[-–:/]\s*\d{1,2})\s*[-–:/]?\s*/i, '')
    .replace(/\.pdf$/i, '')
    .replace(/\(\s*ت_\s*/g, '(ت: ')
    .replace(/ويليه_\s*/g, 'ويليه: ')
    .replace(/([ا-ي])_\s+/g, '$1: ')
    .replace(/_+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Normalize volume suffixes like "old-12vol", "12vol", "vol-3"
  s = s
    .replace(/\bold[-\s_]*(\d+)\s*vols?\b/gi, '($1 Volumes)')
    .replace(/\b(\d+)\s*vols?\b/gi, '($1 Volumes)')
    .replace(/\bold\b(?=\s*\(\d+\s+Volumes\))/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

  // Normalize hyphenated slug or all-lowercase Latin segments (including bilingual titles)
  if (/^[a-z0-9]+(?:-[a-z0-9]+){2,}$/.test(s)) {
    s = s
      .split('-')
      .map((w, idx) =>
        w.length > 0 && (idx === 0 || !LOWERCASE_CONNECTORS.has(w))
          ? w[0].toUpperCase() + w.slice(1)
          : w
      )
      .join(' ');
  } else {
    // Extract Latin letter runs; if Latin text exists and has NO uppercase letters, Title-Case the Latin portion
    const latinLetters = s.replace(/[^A-Za-z]/g, '');
    if (latinLetters.length >= 3 && latinLetters === latinLetters.toLowerCase()) {
      let wordIdx = 0;
      s = s.replace(/[a-z][a-z'’-]*/g, (word) => {
        const idx = wordIdx++;
        if (idx > 0 && LOWERCASE_CONNECTORS.has(word)) return word;
        return word
          .split('-')
          .map((part) => (part ? part[0].toUpperCase() + part.slice(1) : part))
          .join('-');
      });
    }
  }

  return s || fallback;
}


/**
 * Computes crisp 1–2 letter scholar monogram initials after stripping common honorifics.
 */
export function getScholarInitials(name?: string | null): string {
  const clean = (name || '').trim();
  if (!clean) return 'LW';
  const stripped = clean
    .replace(
      /^(hazrat|hadrat|allama|allamah|maulana|molana|mufti|hafiz|qari|sheikh|shaykh|shaikh|haji|dr\.?|syed|sayyid|pir|peer|imam|ustadh|ustad)\s+/i,
      ''
    )
    .trim();
  const words = (stripped || clean).split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    return `${words[0][0]}${words[words.length - 1][0]}`.toUpperCase();
  }
  return (words[0] || clean).slice(0, 2).toUpperCase();
}

/**
 * Single canonical scholar avatar resolver keyed by scholar ID + slug.
 * Ensures every surface (Left Sidebar, Home 2x4 Quick-Pick, Popular Scholars,
 * Search, Now Playing) resolves the exact same avatar for a given scholar.
 */
export function getCanonicalScholarAvatar(scholar?: {
  id?: string | null;
  slug?: string | null;
  avatar_url?: string | null;
} | null): string | null {
  if (!scholar) return null;
  return sanitizeAvatarUrl(scholar.avatar_url, scholar.id, scholar.slug);
}

/**
 * Clean bilingual (LTR English + RTL Arabic/Urdu) CSS style helper.
 * Prevents mid-word bidi collisions (e.g. "Kanz Ul Iman ...نز الایمان")
 * and clamps cleanly to `lines` lines.
 */
export function bilingualClampStyle(lines: 1 | 2 = 2): React.CSSProperties {
  if (lines === 1) {
    return {
      unicodeBidi: 'plaintext',
      whiteSpace: 'nowrap',
      overflow: 'hidden',
      textOverflow: 'ellipsis',
    };
  }
  return {
    unicodeBidi: 'plaintext',
    display: '-webkit-box',
    WebkitLineClamp: lines,
    WebkitBoxOrient: 'vertical',
    overflow: 'hidden',
    wordBreak: 'break-word',
  };
}
