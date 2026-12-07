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
    .replace(/[\u00A0\u200B-\u200F\uFEFF]/g, ' ')
    .trim()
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

  // Strip raw Archive.org duplicate suffix like "ihya v1 English text" -> "ihya v1 English"
  s = s.replace(/\s+\btext\b$/i, '').trim();

  // Normalize volume suffixes like "old-12vol", "12vol", "vol-3", "v1"
  s = s
    .replace(/\bold[-\s_]*(\d+)\s*vols?\b/gi, '($1 Volumes)')
    .replace(/\b(\d+)\s*vols?\b/gi, '($1 Volumes)')
    .replace(/\bold\b(?=\s*\(\d+\s+Volumes\))/gi, '')
    .replace(/\bv(\d{1,2})\b/gi, 'Vol. $1')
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
  const before = clean.slice(0, firstRtlIdx).replace(/[\s\-–—|:·/(\[]+$/, '').trim();
  const after = clean.slice(firstRtlIdx).replace(/^[\s\-–—|:·/]+/, '').replace(/[\s)\]]+$/, '').trim();
  if (before.length >= 2 && after.length >= 2 && !HAS_LATIN_SCRIPT_RE.test(after)) {
    return { latin: before, rtl: after };
  }
  return null;
}

/**
 * Excludes test/garbage records and non-scholar entertainment/TV/music figures
 * from all Scholar directories, carousels, search results, and Onboarding pickers.
 */
const EXCLUDED_SCHOLAR_RE =
  /^(?:greentech|test|unknown|admin|demo|sample)$|aamir\s*liaquat|amir\s*liaquat|abida\s*parveen|rahat\s*fateh\s*ali|nusrat\s*fateh\s*ali/i;

export function isExcludedScholar(name?: string | null, slug?: string | null): boolean {
  const n = (name || '').trim();
  if (n.length <= 3) return true;
  if (EXCLUDED_SCHOLAR_RE.test(n)) return true;
  if (slug && EXCLUDED_SCHOLAR_RE.test(slug.replace(/-/g, ' '))) return true;
  return false;
}

export type ScholarRole = 'scholar' | 'qari' | 'naat_khwan' | 'author' | 'institution';

const VALID_SCHOLAR_ROLES = new Set<ScholarRole>([
  'scholar',
  'qari',
  'naat_khwan',
  'author',
  'institution',
]);

const INSTITUTION_RE =
  /\b(dawat[\s-]*e[\s-]*islami|madani\s*channel|sunni\s*dawat|jamia|academy|foundation|network|trust|markaz|institute|official\s*channel|alahazrat\s*network)\b/i;

const KNOWN_NAAT_KHWAN_RE =
  /\b(aayat\s*(arfat|arif|fatima)|abdul\s*(muqeet|rauf\s*rufi|qadir\s*attari|aziz\s*attari|wahab\s*naqshbandi|wahab\s*thaheem|rehman\s*khwajgi)|owais\s*raza|fasihuddin|waheed\s*zafar|tahir\s*qadri|ahmad\s*raza\s*qadri|shahbaz\s*qamar|siddiq\s*ismail|farhan\s*ali\s*qadri|ghulam\s*mustafa\s*qadri|zulfiqar\s*ali|hafiz\s*bilal|junaid\s*jamshed|naat\s*khwan|sana\s*khwan|qari\s*rizwan|asif\s*chishti|hassan\s*bin\s*khurshid|syed\s*furqan|alhaaj\s*yousuf\s*memon|yousuf\s*memon)\b/i;

const KNOWN_ULAMA_SCHOLAR_RE =
  /\b(mufti|allama|allamah|alama|maulana|molana|mawlana|moulana|pir\b|peer\b|muhaddis|muhaddith|imam\s*ahmad\s*raza|imam\s*ghazali|ilyas\s*(attar|qadri)|imran\s*attari|abdul\s*habib\s*attari|asif\s*jalali|saqib\s*raza|ajmal\s*raza|khadim\s*hussain|karam\s*shah|suleman\s*misbahi|ubaid\s*raza|kokab\s*noorani|akmal\s*qadri|hanif\s*qureshi|raza\s*saqib|dr\.?\s*ashraf|tahir\s*ul\s*qadri|syed\s*shah\s*turab|shah\s*ahmad\s*noorani)\b/i;

const KNOWN_QARI_RE =
  /\b(qari|qaari|qori|sudais|sudaes|shuraim|shuraym|mishary|mishari|meshary|alafasy|alafasi|afasy|afasi|minshawi|minshavi|hussary|husary|abdul\s*basit|abdulbasit|ghamdi|mueaqly|muaiqly|meaqli|dosari|juhani|johany|huthaify|huthaifi|hudaifi|ajmy|ajmi|baleela|balilah|budair|qahtani|al[\s-]*kurdi|islam\s*sobhi|fares\s*abbad|abdullah\s*kamel|hasan\s*saleh|hassan\s*saleh|balushi|qatami|swaid|neinaa|nauina|al[\s-]*banna|albanna|refat|rifat|mustafa\s*ismail|yahya\s*hawwa|saleh\s*al[\s-]*talib|kalbani|khalbany|ali\s*jaber|abdulmohsen\s*al[\s-]*qasim|kandari|benkirane|ahmad\s*deban|al[\s-]*nufais|hawashi|shaheen|swailem|kanakeri|alhazmi|alturki|alasiri|sheim|alsouasi|alzubair|omran|alalaqmi|rawa|alemadi|dawood\s*hamza|emad\s*hafez|al[\s-]*koshi|alzain|al[\s-]*ahmad|toubayti|thubaity|maasaraawi|qaulan|muamar|muammar|shatri|jibril|jibreel|ayyub|ayyoub|basfar|tablawi|rifai|luhaidan|matrood|bukhatir|akhdar|al[\s-]*jalil|al[\s-]*jaleel|sayegh|idrees\s*abkar|idris\s*abkar|yamani|qazabri|tunaiji|noreen|al[\s-]*hashim|rashid\s*sufi|arkani|daghistani|hatem\s*farid|abdullah\s*matroud|muhammad\s*siddiq|mahmoud\s*khalil|maher\s*al|saad\s*al|yasser\s*al|nasser\s*al)\b/i;

/**
 * Classifies a profile into its authentic Islamic directory role so Naat Khwans,
 * child reciters, and Quran Qaris are never mislabeled as "Verified Scholar".
 * Note: Generic DB default `role = 'scholar'` does NOT short-circuit Qari / Naat Khwan
 * detection; explicit specialized roles (`qari`, `naat_khwan`, `author`, `institution`)
 * are honored directly.
 */
export function resolveScholarRole(
  reciter?: {
    name?: string | null;
    slug?: string | null;
    role?: string | null;
    creator_role?: string | null;
    bio?: string | null;
  } | null,
  trackCategorySlugs?: Iterable<string> | null
): ScholarRole {
  if (!reciter) return 'scholar';
  const explicitRaw = (reciter.creator_role || reciter.role || '').trim().toLowerCase() as ScholarRole;
  // Honor explicit specialized roles directly, but allow default 'scholar' to be refined by signals below
  if (VALID_SCHOLAR_ROLES.has(explicitRaw) && explicitRaw !== 'scholar') {
    return explicitRaw;
  }

  const hay = `${reciter.name || ''} ${(reciter.slug || '').replace(/-/g, ' ')}`.trim();
  const bio = (reciter.bio || '').trim();

  if (INSTITUTION_RE.test(hay)) return 'institution';
  if (KNOWN_NAAT_KHWAN_RE.test(hay)) return 'naat_khwan';
  if (KNOWN_QARI_RE.test(hay) && !KNOWN_ULAMA_SCHOLAR_RE.test(hay)) return 'qari';
  if (KNOWN_ULAMA_SCHOLAR_RE.test(hay)) return 'scholar';
  if (KNOWN_QARI_RE.test(hay)) return 'qari';

  // Inspect actual track categories when available
  if (trackCategorySlugs) {
    const counts = { quran: 0, naats: 0, bayans: 0, azkar: 0 };
    for (const rawSlug of trackCategorySlugs) {
      const s = (rawSlug || '').toLowerCase();
      if (s === 'quran' || s.includes('tilawat')) counts.quran++;
      else if (s === 'naats' || s === 'nasheeds' || s.includes('naat') || s.includes('hamd') || s.includes('manqabat')) counts.naats++;
      else if (s === 'bayans' || s.includes('tafsir') || s.includes('fiqh') || s.includes('hadees') || s.includes('seerah')) counts.bayans++;
      else if (s === 'azkar' || s.includes('dua')) counts.azkar++;
    }
    if (counts.quran > 0 && counts.quran >= counts.bayans && counts.quran >= counts.naats) return 'qari';
    if (counts.bayans > 0 && counts.bayans >= counts.naats && counts.bayans >= counts.quran) return 'scholar';
    if (counts.naats > 0) return 'naat_khwan';
    if (counts.azkar > 0) return 'qari';
  }

  if (/\b(naat\s*khwan|sana\s*khwan|nasheed|hamd|kalam\s*reciter)\b/i.test(bio)) return 'naat_khwan';
  if (/\b(qari|quran\s*reciter|tilawat|imam\s*of\s*masjid|haram|mushaf|hafs|warsh)\b/i.test(bio)) return 'qari';
  if (/\b(author|classical\s*author|jurist|muhaddith)\b/i.test(bio)) return 'author';

  // Default Attari / Qadri profiles without scholarly honorifics to Naat Khwan if bio is empty
  if (/\b(attari|qadri|chishti|naqshbandi|madani|raza)\b/i.test(hay) && !KNOWN_ULAMA_SCHOLAR_RE.test(hay)) {
    return 'naat_khwan';
  }

  return 'scholar';
}

export function getScholarRoleLabel(role: ScholarRole): string {
  switch (role) {
    case 'qari':
      return 'Qari';
    case 'naat_khwan':
      return 'Naat Khwan';
    case 'author':
      return 'Author';
    case 'institution':
      return 'Institution';
    case 'scholar':
    default:
      return 'Scholar';
  }
}

export function getScholarVerifiedLabel(role: ScholarRole): string {
  switch (role) {
    case 'qari':
      return 'Verified Qari';
    case 'naat_khwan':
      return 'Verified Naat Khwan';
    case 'author':
      return 'Verified Author';
    case 'institution':
      return 'Verified Institution';
    case 'scholar':
    default:
      return 'Verified Scholar';
  }
}

/**
 * Enforces strictly unique `avatar_url` values across distinct scholar profiles.
 * If 2+ distinct scholars share the same placeholder or misassigned portrait URL,
 * clears `avatar_url` to `null` so Lawaih renders clean #1F3333 monogram initials
 * rather than displaying another person's photograph.
 */
export function enforceUniqueScholarAvatars<
  T extends { id: string; avatar_url?: string | null }
>(reciters: T[]): T[] {
  const urlOwners = new Map<string, Set<string>>();
  for (const r of reciters) {
    const raw = (r.avatar_url || '').trim();
    if (!raw) continue;
    const key = raw.replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase();
    if (!urlOwners.has(key)) urlOwners.set(key, new Set());
    urlOwners.get(key)!.add(r.id);
  }

  const sharedKeys = new Set<string>();
  urlOwners.forEach((owners, key) => {
    if (owners.size > 1) sharedKeys.add(key);
  });
  if (sharedKeys.size === 0) return reciters;

  return reciters.map((r) => {
    const raw = (r.avatar_url || '').trim();
    if (!raw) return r;
    const key = raw.replace(/^http:\/\//i, 'https://').replace(/\/+$/, '').toLowerCase();
    if (sharedKeys.has(key)) {
      return { ...r, avatar_url: null };
    }
    return r;
  });
}

/**
 * Flags off-platform / non-Sunni-catalog tracks (patriotic songs, clickbait poetry
 * compilations, instrumental remixes) for automatic quarantine out of public feeds.
 */
const QUARANTINED_TRACK_TITLE_RE =
  /(watan\s+ki\s+mitti\s+gawah\s+rehna|top\s+\d+\s+poetry\s+you\s+must\s+read|milli\s+naghma|national\s+anthem|dj\s+remix|bollywood|qawali\s+music)/i;

export function isQuarantinedTrackTitle(title?: string | null): boolean {
  if (!title) return false;
  return QUARANTINED_TRACK_TITLE_RE.test(title.trim());
}

const AZKAR_DUA_GUARDRAIL_RE =
  /(رقت\s*انگیز\s*دعا|riqqat\s*angez\s*dua|morning\s+azkar|evening\s+azkar|\bazkar\b|\badhkar\b|\bwazaif\b|\bsabah\b|\bmasaa?\b|masnoon\s+dua)/i;

const NAAT_KALAM_GUARDRAIL_RE =
  /(aye\s+sabz\s+gumbad\s+wale|emotional\s+kalam|emotional\s+naat|\bnaat\s+sharif\b|\bhamd\s+sharif\b|\bmanqabat\b|\bheart\s+touching\s+naat\b|\bnew\s+naat\b)/i;

/**
 * Cross-category guardrail: prevents Duas/Azkar and Naats/Kalams from leaking into
 * the `bayans` category while respecting authentic `quran` / `naats` / `azkar` tags.
 */
export function enforceTrackCategoryGuardrail(title: string, currentSlug: string): string {
  const slug = (currentSlug || '').trim().toLowerCase();
  if (slug === 'bayans' || slug === '') {
    if (AZKAR_DUA_GUARDRAIL_RE.test(title)) return 'azkar';
    if (NAAT_KALAM_GUARDRAIL_RE.test(title)) return 'naats';
  }
  return slug;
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
