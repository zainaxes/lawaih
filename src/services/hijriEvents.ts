export interface HijriDateInfo {
  day: number;
  month: number; // 1..12
  year: number;
  monthName: string;
  formatted: string;
}

export interface IslamicOccasion {
  id: string;
  title: string;
  subtitle: string;
  matchKeywords: string[];
  categorySlugs: string[];
}

export interface HijriCalendarCell {
  gregorianDate: Date;
  hijriDay: number;
  hijriMonth: number;
  hijriYear: number;
  weekday: number; // 0=Sun..6=Sat
  isToday: boolean;
  isFriday: boolean;
  occasion: IslamicOccasion | null;
}

const HIJRI_MONTHS = [
  'Muharram',
  'Safar',
  'Rabi-ul-Awwal',
  'Rabi-us-Thani',
  'Jumada al-Ula',
  'Jumada al-Akhirah',
  'Rajab',
  "Sha'ban",
  'Ramadan',
  'Shawwal',
  "Dhu al-Qi'dah",
  'Dhu al-Hijjah',
];

function fallbackKuwaitiHijri(date: Date): { day: number; month: number; year: number } {
  let day = date.getDate();
  let month = date.getMonth();
  let year = date.getFullYear();

  let m = month + 1;
  let y = year;
  if (m < 3) {
    y -= 1;
    m += 12;
  }

  let a = Math.floor(y / 100);
  let b = 2 - a + Math.floor(a / 4);
  if (y < 1583) b = 0;

  const jd =
    Math.floor(365.25 * (y + 4716)) +
    Math.floor(30.6001 * (m + 1)) +
    day +
    b -
    1524;

  b = 0;
  if (jd > 2299160) {
    a = Math.floor((jd - 1867216.25) / 36524.25);
    b = 1 + a - Math.floor(a / 4);
  }
  const bb = jd + b + 1524;
  let cc = Math.floor((bb - 122.1) / 365.25);
  const dd = Math.floor(365.25 * cc);
  const ee = Math.floor((bb - dd) / 30.6001);
  day = bb - dd - Math.floor(30.6001 * ee);
  month = ee - 1;
  if (ee > 13) {
    cc += 1;
    month = ee - 13;
  }
  year = cc - 4716;

  const iyear = 10631 / 30;
  const epochastro = 1948084;
  const shift1 = 8.01 / 60;

  let z = jd - epochastro;
  const cyc = Math.floor(z / 10631);
  z -= 10631 * cyc;
  const j = Math.floor((z - shift1) / iyear);
  const iy = 30 * cyc + j;
  z -= Math.floor(j * iyear + shift1);
  let im = Math.floor((z + 28.5001) / 29.5);
  if (im === 13) im = 12;
  const id = Math.floor(z - Math.floor(29.5001 * im - 29));

  return {
    day: Math.max(1, Math.min(30, id)),
    month: Math.max(1, Math.min(12, im)),
    year: iy,
  };
}

export function clampHijriOffset(offsetDays: number = 0): -2 | -1 | 0 | 1 | 2 {
  const n = Math.round(Number(offsetDays) || 0);
  if (n <= -2) return -2;
  if (n === -1) return -1;
  if (n === 1) return 1;
  if (n >= 2) return 2;
  return 0;
}

export function getHijriDate(offsetDays: number = 0, baseDate = new Date()): HijriDateInfo {
  const safeOffset = clampHijriOffset(offsetDays);
  const adjusted = new Date(baseDate.getTime() + safeOffset * 86400000);
  let hDay = 1;
  let hMonth = 1;
  let hYear = 1448;

  try {
    const parts = new Intl.DateTimeFormat('en-TN-u-ca-islamic-umalqura', {
      day: 'numeric',
      month: 'numeric',
      year: 'numeric',
    }).formatToParts(adjusted);

    const dPart = parts.find((p) => p.type === 'day')?.value;
    const mPart = parts.find((p) => p.type === 'month')?.value;
    const yPart = parts.find((p) => p.type === 'year')?.value;
    if (dPart && mPart && yPart) {
      hDay = parseInt(dPart, 10);
      hMonth = parseInt(mPart, 10);
      hYear = parseInt(yPart.replace(/\D/g, ''), 10);
    } else {
      throw new Error('Fallback');
    }
  } catch {
    const fb = fallbackKuwaitiHijri(adjusted);
    hDay = fb.day;
    hMonth = fb.month;
    hYear = fb.year;
  }

  const safeMonth = Math.max(1, Math.min(12, hMonth));
  const monthName = HIJRI_MONTHS[safeMonth - 1];

  return {
    day: hDay,
    month: safeMonth,
    year: hYear,
    monthName,
    formatted: `${hDay} ${monthName} ${hYear} AH`,
  };
}

export function getOccasionForHijriDay(
  hMonth: number,
  hDay: number,
  isFriday: boolean
): IslamicOccasion | null {
  if (hMonth === 3 && hDay === 12) {
    return {
      id: 'milad-12',
      title: '12th Rabi-ul-Awwal · Eid Milad-un-Nabi',
      subtitle: 'Naat Sharif, Seerah & Durood selections',
      matchKeywords: ['naat', 'milad', 'seerah', 'owais', 'mustafa'],
      categorySlugs: ['naat-sharif', 'hamd', 'seerah-durood'],
    };
  }
  if (hMonth === 4 && hDay === 11) {
    return {
      id: 'gyarahveen-11',
      title: '11th Rabi-us-Thani · Gyarahveen Sharif',
      subtitle: 'Manqabat Ghaus-e-Azam & Sufi reflections',
      matchKeywords: ['manqabat', 'ghaus', 'jilani', 'baghdad'],
      categorySlugs: ['manqabat', 'naat-sharif'],
    };
  }
  if (hMonth === 2 && hDay === 25) {
    return {
      id: 'urs-ala-hazrat',
      title: '25th Safar · Urs-e-Ala Hazrat',
      subtitle: 'Kanz-ul-Iman, Hadaeq-e-Bakhshish & Razvi scholarship',
      matchKeywords: ['ala hazrat', 'raza', 'hadaeq', 'kanz'],
      categorySlugs: ['naat-sharif', 'bayan-lectures', 'manqabat'],
    };
  }
  if (hMonth === 7 && hDay === 27) {
    return {
      id: 'miraj-27',
      title: '27th Rajab · Shab-e-Miraj',
      subtitle: 'Surah Al-Isra & Miraj reflections',
      matchKeywords: ['isra', 'miraj', 'naat', 'bayan'],
      categorySlugs: ['quran-tilawat', 'naat-sharif', 'bayan-lectures'],
    };
  }
  if (hMonth === 8 && hDay === 15) {
    return {
      id: 'shaban-15',
      title: "15th Sha'ban · Shab-e-Bara'at",
      subtitle: 'Surah Yaseen, Istighfar & Azkar',
      matchKeywords: ['yaseen', 'dua', 'azkar', 'astaghfirullah'],
      categorySlugs: ['quran-tilawat', 'morning-evening-azkar'],
    };
  }
  if (hMonth === 9 && [21, 23, 25, 27, 29].includes(hDay)) {
    return {
      id: `qadr-${hDay}`,
      title: `${hDay} Ramadan · Laylat-ul-Qadr Search`,
      subtitle: 'Surah Al-Qadr, complete Tilawat & night Azkar',
      matchKeywords: ['qadr', 'tilawat', 'azkar', 'surah'],
      categorySlugs: ['quran-tilawat', 'morning-evening-azkar'],
    };
  }
  if (hMonth === 9) {
    return {
      id: 'ramadan-day',
      title: `${hDay} Ramadan · Month of Quran`,
      subtitle: 'Daily Quran Tilawat & Ramadan reflections',
      matchKeywords: ['surah', 'tilawat', 'ramadan'],
      categorySlugs: ['quran-tilawat', 'morning-evening-azkar'],
    };
  }
  if (hMonth === 1 && hDay === 10) {
    return {
      id: 'ashura-10',
      title: '10th Muharram · Yaum-e-Ashura',
      subtitle: 'Manqabat Ahl-e-Bayt & Sunni reflections on Karbala',
      matchKeywords: ['hussain', 'manqabat', 'karbala'],
      categorySlugs: ['manqabat', 'bayan-lectures'],
    };
  }
  if (isFriday) {
    return {
      id: 'jummah',
      title: 'Jummah Mubarak · Surah Al-Kahf & Durood',
      subtitle: 'Recommended Friday recitations & Naat Sharif',
      matchKeywords: ['kahf', 'durood', 'naat', 'jummah'],
      categorySlugs: ['quran-tilawat', 'naat-sharif', 'seerah-durood'],
    };
  }
  return null;
}

export function getActiveOccasions(
  offsetDays: number = 0,
  baseDate = new Date()
): IslamicOccasion[] {
  const hijri = getHijriDate(offsetDays, baseDate);
  const occ = getOccasionForHijriDay(
    hijri.month,
    hijri.day,
    baseDate.getDay() === 5
  );
  return occ ? [occ] : [];
}

function getLocalDateKey(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getHijriMonthGrid(
  offsetDays: number = 0,
  monthOffset: number = 0,
  refDate = new Date()
): {
  monthName: string;
  year: number;
  month: number;
  cells: HijriCalendarCell[];
} {
  const safeOffset = clampHijriOffset(offsetDays);
  const safeMonthOffset = Math.trunc(Number(monthOffset) || 0);

  // Step accurately by Hijri months (average ~29.53059 days) and snap cleanly to month boundaries
  let cursor = new Date(refDate.getTime());
  if (safeMonthOffset !== 0) {
    let targetSteps = Math.abs(safeMonthOffset);
    const dir = safeMonthOffset > 0 ? 1 : -1;
    let prev = getHijriDate(safeOffset, cursor);
    while (targetSteps > 0) {
      cursor = new Date(cursor.getTime() + dir * 29 * 86400000);
      let next = getHijriDate(safeOffset, cursor);
      while (next.month === prev.month && next.year === prev.year) {
        cursor = new Date(cursor.getTime() + dir * 2 * 86400000);
        next = getHijriDate(safeOffset, cursor);
      }
      prev = next;
      targetSteps -= 1;
    }
  }

  const current = getHijriDate(safeOffset, cursor);
  const todayKey = getLocalDateKey(new Date());

  // Walk backwards/forwards around cursor to gather all days of the target Hijri month
  const cells: HijriCalendarCell[] = [];
  for (let delta = -32; delta <= 32; delta += 1) {
    const g = new Date(cursor.getTime() + delta * 86400000);
    const h = getHijriDate(safeOffset, g);
    if (h.month === current.month && h.year === current.year) {
      const isFriday = g.getDay() === 5;
      cells.push({
        gregorianDate: g,
        hijriDay: h.day,
        hijriMonth: h.month,
        hijriYear: h.year,
        weekday: g.getDay(),
        isToday: getLocalDateKey(g) === todayKey,
        isFriday,
        occasion: getOccasionForHijriDay(h.month, h.day, isFriday),
      });
    }
  }

  cells.sort((a, b) => a.hijriDay - b.hijriDay);
  return {
    monthName: current.monthName,
    year: current.year,
    month: current.month,
    cells,
  };
}
