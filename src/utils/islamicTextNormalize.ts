const ARABIC_DIACRITICS_RE = /[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

const ISLAMIC_TRANSLITERATION_GROUPS: string[][] = [
  ['quran', 'quraan', 'koran', 'tilawat', 'tilawah', 'قرآن', 'قران'],
  ['surah', 'sura', 'surat', 'سورۃ', 'سورة', 'سورہ'],
  ['naat', 'naats', 'nath', 'نعت'],
  ['bayan', 'bayans', 'bayaan', 'lecture', 'lectures', 'speech', 'بیان'],
  ['dua', 'duas', 'duaa', 'supplication', 'دعا'],
  ['azkar', 'adhkar', 'zikr', 'dhikr', 'ذکر', 'اذکار'],
  ['seerah', 'seerat', 'sirah', 'sirat', 'سیرت'],
  ['tafsir', 'tafseer', 'تفسیر', 'تفسير'],
  ['hadith', 'hadees', 'hadis', 'حدیث', 'حديث'],
  ['fiqh', 'fiqah', 'فقہ', 'فقه'],
  ['aqidah', 'aqeedah', 'aqida', 'عقیدہ', 'عقيدة'],
  ['ramadan', 'ramzan', 'ramazan', 'رمضان'],
  ['jummah', 'jumah', 'jumma', 'جمعہ', 'جمعة'],
  ['milad', 'meelad', 'mawlid', 'میلاد'],
  ['durood', 'darood', 'salawat', 'درود'],
  ['manqabat', 'manqbat', 'منقبت'],
  ['hamd', 'hamd-e-bari', 'حمد'],
  ['yasin', 'yaseen', 'ya-sin', 'يس', 'یسین'],
  ['rahman', 'rehman', 'ar-rahman', 'الرحمن', 'رحمن'],
  ['kahf', 'kahaf', 'al-kahf', 'الكهف', 'کہف'],
  ['mulk', 'al-mulk', 'الملك', 'ملک'],
  ['waqiah', 'waqia', 'al-waqiah', 'الواقعة', 'واقعہ'],
  ['fatihah', 'fatiha', 'fateha', 'al-fatihah', 'الفاتحة', 'فاتحہ', 'فاتحة'],
  ['baqarah', 'baqara', 'al-baqarah', 'البقرة', 'بقرہ'],
  ['imran', 'ali imran', 'aal imran', 'آل عمران', 'عمران'],
  ['ikhlas', 'al-ikhlas', 'الإخلاص', 'اخلاص'],
  ['falaq', 'al-falaq', 'الفلق', 'فلق'],
  ['nas', 'naas', 'an-nas', 'الناس'],
  ['muhammad', 'mohammad', 'mohammed', 'mohd', 'محمد'],
  ['ahmad', 'ahmed', 'احمد'],
  ['raza', 'rida', 'ridawi', 'razawi', 'رضا'],
  ['qadri', 'qadiri', 'قادری'],
  ['attari', 'atari', 'عطاری'],
  ['sudais', 'sudaes', 'al-sudais', 'السديس'],
  ['afasy', 'alafasy', 'alafasi', 'mishary', 'mishari', 'العفاسي'],
  ['minshawi', 'al-minshawi', 'المنشاوي'],
  ['hussary', 'husary', 'al-hussary', 'الحصري'],
  ['shuraim', 'shuraym', 'al-shuraim', 'الشريم'],
  ['ghamdi', 'ghamidi', 'al-ghamdi', 'الغامدي'],
  ['dosari', 'dossari', 'al-dosari', 'الدوسري'],
  ['ajmi', 'ajmy', 'al-ajmi', 'العجمي'],
];

/**
 * Normalizes Arabic, Urdu, Persian, and Latin/transliterated Islamic text so
 * diacritics, Urdu/Arabic letter variants (ہ/ة, ی/ي/ى, ک/ك, أ/إ/آ/ا),
 * optional Arabic definite article `ال`, and doubled Latin vowels (`Quraan` -> `quran`)
 * collapse cleanly to a canonical comparable string.
 */
export function normalizeIslamicText(input?: string | null): string {
  if (!input) return '';
  const base = String(input)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىییئ]/g, 'ي')
    .replace(/[ةہھۀ]/g, 'ه')
    .replace(/ک/g, 'ك')
    .replace(/['’`ʻʼ-]/g, ' ')
    .replace(/[^a-zA-Z0-9\u0600-\u06FF\s]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();

  if (!base) return '';

  // Strip optional leading Arabic definite article `ال` on Arabic/Urdu words >= 2 chars
  const arabicStripped = base.replace(/(^|\s)ال(?=[\u0600-\u06FF]{2,})/g, '$1');

  // Collapse doubled Latin vowels (`quraan` -> `quran`, `yaseen` -> `yasin`, `durood` -> `durud`)
  const vowelCollapsed = arabicStripped
    .replace(/aa+/g, 'a')
    .replace(/ee+/g, 'i')
    .replace(/oo+/g, 'u')
    .replace(/uu+/g, 'u');

  return vowelCollapsed.replace(/\s+/g, ' ').trim();
}

export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  if (Math.abs(a.length - b.length) > 3) return Math.abs(a.length - b.length);

  const prev = new Array<number>(b.length + 1);
  const curr = new Array<number>(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;

  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= b.length; j += 1) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

export function trigramSimilarity(a: string, b: string): number {
  const sa = `  ${a} `;
  const sb = `  ${b} `;
  if (a.length < 3 || b.length < 3) return a === b ? 1 : 0;
  const setA = new Set<string>();
  const setB = new Set<string>();
  for (let i = 0; i <= sa.length - 3; i += 1) setA.add(sa.slice(i, i + 3));
  for (let i = 0; i <= sb.length - 3; i += 1) setB.add(sb.slice(i, i + 3));
  let intersection = 0;
  setA.forEach((gram) => {
    if (setB.has(gram)) intersection += 1;
  });
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

function isFuzzyTokenMatch(queryToken: string, haystackTokens: string[]): boolean {
  if (queryToken.length < 4) return false;
  const maxDist = queryToken.length >= 7 ? 2 : 1;
  for (const ht of haystackTokens) {
    if (ht.length < 4) continue;
    if (Math.abs(ht.length - queryToken.length) > maxDist) continue;
    if (levenshteinDistance(queryToken, ht) <= maxDist) {
      return true;
    }
    if (queryToken.length >= 5 && trigramSimilarity(queryToken, ht) >= 0.45) {
      return true;
    }
  }
  return false;
}

export function expandIslamicQueryVariants(query?: string | null): string[] {
  const norm = normalizeIslamicText(query);
  if (!norm) return [];
  const variants = new Set<string>([norm]);
  const tokens = norm.split(' ').filter(Boolean);

  for (const group of ISLAMIC_TRANSLITERATION_GROUPS) {
    const normalizedGroup = group.map((g) => normalizeIslamicText(g)).filter(Boolean);
    const directHit = normalizedGroup.some((alias) => alias === norm || tokens.includes(alias));
    const fuzzyHit =
      !directHit &&
      norm.length >= 4 &&
      normalizedGroup.some(
        (alias) =>
          alias.length >= 4 &&
          Math.abs(alias.length - norm.length) <= 1 &&
          levenshteinDistance(norm, alias) <= 1
      );

    if (directHit || fuzzyHit) {
      for (const alias of group) {
        if (alias) variants.add(alias);
      }
    }
  }

  return Array.from(variants);
}

export function scoreIslamicMatch(
  haystack?: string | null,
  query?: string | null
): number {
  const h = normalizeIslamicText(haystack);
  const q = normalizeIslamicText(query);
  if (!h || !q) return 0;

  if (h === q) return 100;
  if (h.startsWith(q)) return 90;
  if (h.includes(` ${q}`)) return 82;
  if (h.includes(q)) return 72;

  const qCompact = q.replace(/\s+/g, '');
  const hCompact = h.replace(/\s+/g, '');
  if (qCompact.length >= 3 && hCompact.includes(qCompact)) {
    return 66;
  }

  const haystackTokens = h.split(' ').filter(Boolean);
  const tokens = q.split(' ').filter((t) => t.length >= 2);
  if (tokens.length > 0) {
    let matched = 0;
    for (const token of tokens) {
      if (h.includes(token)) {
        matched += 1;
      } else {
        const tokenVariants = expandIslamicQueryVariants(token);
        if (tokenVariants.some((v) => v && h.includes(normalizeIslamicText(v)))) {
          matched += 0.85;
        } else if (isFuzzyTokenMatch(token, haystackTokens)) {
          matched += 0.72;
        }
      }
    }
    if (matched > 0) {
      const ratio = matched / tokens.length;
      if (ratio >= 1) return 68;
      if (ratio >= 0.5) return Math.round(35 + ratio * 28);
    }
  }

  const variants = expandIslamicQueryVariants(q);
  for (const v of variants) {
    const nv = normalizeIslamicText(v);
    if (nv && nv !== q && h.includes(nv)) {
      return 58;
    }
  }

  if (q.length >= 4 && isFuzzyTokenMatch(q, haystackTokens)) {
    return 48;
  }

  return 0;
}
