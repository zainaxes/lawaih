const ARABIC_DIACRITICS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g;

const ISLAMIC_TRANSLITERATION_GROUPS: string[][] = [
  ['quran', 'quraan', 'koran', 'tilawat', 'tilawah', 'قرآن'],
  ['surah', 'sura', 'surat', 'سورۃ', 'سورة'],
  ['naat', 'naats', 'nath', 'نعت'],
  ['bayan', 'bayans', 'bayaan', 'lecture', 'lectures', 'speech', 'بیان'],
  ['dua', 'duas', 'duaa', 'supplication', 'دعا'],
  ['azkar', 'adhkar', 'zikr', 'dhikr', 'ذکر', 'اذکار'],
  ['seerah', 'seerat', 'sirah', 'sirat', 'سیرت'],
  ['tafsir', 'tafseer', 'تفسیر'],
  ['hadith', 'hadees', 'hadis', 'حدیث'],
  ['fiqh', 'fiqah', 'فقہ'],
  ['aqidah', 'aqeedah', 'aqida', 'عقیدہ'],
  ['ramadan', 'ramzan', 'ramazan', 'رمضان'],
  ['jummah', 'jumah', 'jumma', 'جمعہ'],
  ['milad', 'meelad', 'mawlid', 'میلاد'],
  ['durood', 'darood', 'salawat', 'درود'],
  ['manqabat', 'manqbat', 'منقبت'],
  ['hamd', 'hamd-e-bari', 'حمد'],
  ['yasin', 'yaseen', 'ya-sin', 'يس'],
  ['rahman', 'rehman', 'ar-rahman', 'الرحمن'],
  ['kahf', 'kahaf', 'al-kahf', 'الكهف'],
  ['mulk', 'al-mulk', 'الملك'],
  ['waqiah', 'waqia', 'al-waqiah', 'الواقعة'],
  ['fatihah', 'fatiha', 'fateha', 'الفاتحة'],
  ['baqarah', 'baqara', 'al-baqarah', 'البقرة'],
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

export function normalizeIslamicText(input?: string | null): string {
  if (!input) return '';
  return String(input)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(ARABIC_DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/[ىي]/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/['’`ʻʼ-]/g, ' ')
    .replace(/[^a-zA-Z0-9\u0600-\u06FF\s]/g, ' ')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

export function expandIslamicQueryVariants(query?: string | null): string[] {
  const norm = normalizeIslamicText(query);
  if (!norm) return [];
  const variants = new Set<string>([norm]);
  const tokens = norm.split(' ').filter(Boolean);

  for (const group of ISLAMIC_TRANSLITERATION_GROUPS) {
    const normalizedGroup = group.map((g) => normalizeIslamicText(g)).filter(Boolean);
    if (
      normalizedGroup.some(
        (alias) => alias === norm || tokens.includes(alias)
      )
    ) {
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

  return 0;
}
