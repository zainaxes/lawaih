import type React from 'react';
import { isWatermarkedCoverUrl, sanitizeAvatarUrl } from '../services/artworkResolver';

export { isWatermarkedCoverUrl };

/**
 * Strips raw library / MARC catalog prefixes (e.g., "880-01 ", "880–01", "245-00:", "[PDF]")
 * and normalizes lowercase Latin titles to readable Title Case while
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

const MARC_PREFIX_RE =
  /^(?:\d{3}\s*[-–—:/]\s*\d{1,2}(?:\/\$\d)?\s*[-–—:/]?\s*)+/i;

export function normalizeBookTitle(raw?: string | null, fallback = 'Sunni Manuscript'): string {
  if (!raw) return fallback;
  let s = String(raw)
    .replace(/^(?:\[?PDF\]?\s*)+/i, '')
    // Strip MARC / library cataloging prefixes including en-dash/em-dash with or without trailing space
    .replace(MARC_PREFIX_RE, '')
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

  // Normalize hyphenated slug or lowercase Latin phrases (even inside mixed titles like "fatawa ridawiyyah Vol 1")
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
    const latinWords = s.match(/[A-Za-z][A-Za-z'’-]*/g) || [];
    const lowercaseWordCount = latinWords.filter((w) => w === w.toLowerCase()).length;
    const firstLatinWord = latinWords[0];
    const startsWithLowerLatin = Boolean(firstLatinWord && /^[a-z]/.test(firstLatinWord));
    if (
      latinWords.length >= 1 &&
      (lowercaseWordCount === latinWords.length ||
        (startsWithLowerLatin && lowercaseWordCount / latinWords.length >= 0.6))
    ) {
      let wordIdx = 0;
      s = s.replace(/[A-Za-z][A-Za-z'’-]*/g, (word) => {
        const idx = wordIdx++;
        if (word !== word.toLowerCase()) return word;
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
 * Cleans raw MARC / library catalog author strings:
 * - Strips leading MARC tags like "880–01Jazūlī, Muḥammad ibn Sulaymān, -1465"
 * - Strips raw catalog death-date tails like ", -1465" or ", 1856-1921."
 * - Normalizes whitespace and trailing punctuation.
 */
export function normalizeAuthorName(
  raw?: string | null,
  fallback = 'Classical Sunni Scholar'
): string {
  if (!raw) return fallback;
  let s = String(raw)
    .replace(MARC_PREFIX_RE, '')
    // Strip raw MARC death/life-date suffixes (", -1465", ", d. 1465", ", 1856-1921", ", active 15th century")
    .replace(/,\s*(?:-\d{3,4}|\d{3,4}\s*[-–—]\s*\d{0,4}|d\.\s*\d{3,4}|ca\.\s*\d{3,4}[^,]*)\.?\s*$/i, '')
    .replace(/,\s*$/g, '')
    .replace(/\s+/g, ' ')
    .trim();

  // If still all-lowercase Latin (e.g., "imam ahmad raza khan"), convert to clean Title Case
  const latinLetters = s.replace(/[^A-Za-z]/g, '');
  if (latinLetters.length >= 3 && latinLetters === latinLetters.toLowerCase()) {
    s = s.replace(/[a-z][a-z'’-]*/g, (w, offset) =>
      offset > 0 && LOWERCASE_CONNECTORS.has(w) ? w : w[0].toUpperCase() + w.slice(1)
    );
  }

  return s || fallback;
}

/**
 * Detects mixed Latin + Arabic/Urdu titles (e.g. "Kanz Ul Iman کنز الایمان")
 * and splits them into clean isolated LTR and RTL segments so CSS line-clamping
 * never clips the leading character of an RTL run (like "ک" in "کنز الایمان").
 */
const HAS_RTL_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const HAS_LATIN_SCRIPT_RE = /[A-Za-z]/;

export function splitBilingualTitle(text?: string | null): { latin: string; rtl: string } | null {
  const clean = (text || '').trim();
  if (!clean || !HAS_RTL_SCRIPT_RE.test(clean) || !HAS_LATIN_SCRIPT_RE.test(clean)) {
    return null;
  }
  const firstRtlIdx = clean.search(HAS_RTL_SCRIPT_RE);
  if (firstRtlIdx <= 0) return null;
  const before = clean.slice(0, firstRtlIdx).replace(/[\s\-–—|:·/]+$/, '').trim();
  const after = clean.slice(firstRtlIdx).replace(/^[\s\-–—|:·/]+/, '').trim();
  if (before.length >= 2 && after.length >= 2 && !HAS_LATIN_SCRIPT_RE.test(after)) {
    return { latin: before, rtl: after };
  }
  return null;
}

/**
 * Excludes test/garbage records and non-scholar entertainment/TV figures
 * from featured Scholar carousels and Onboarding pickers.
 */
const EXCLUDED_SCHOLAR_RE =
  /^(?:greentech|test|unknown|admin|demo|sample)$|aamir\s+liaquat|amir\s+liaquat/i;

export function isExcludedScholar(name?: string | null, slug?: string | null): boolean {
  const n = (name || '').trim();
  if (n.length <= 3) return true;
  if (EXCLUDED_SCHOLAR_RE.test(n)) return true;
  if (slug && EXCLUDED_SCHOLAR_RE.test(slug)) return true;
  return false;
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
 * Used across Sidebar, Top 2×4 Grid, Popular Scholars & Qaris, Onboarding Step 2,
 * Search, and Now Playing so every scholar renders the exact same avatar/monogram everywhere.
 */
export function resolveScholarAvatar(scholar?: {
  id?: string | null;
  slug?: string | null;
  avatar_url?: string | null;
} | null): string | null {
  if (!scholar) return null;
  return sanitizeAvatarUrl(scholar.avatar_url, scholar.id, scholar.slug);
}

/** Back-compat alias for resolveScholarAvatar */
export const getCanonicalScholarAvatar = resolveScholarAvatar;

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
