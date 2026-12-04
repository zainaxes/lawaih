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

/**
 * Pure offline Gregorian -> Hijri arithmetic conversion (Kuwaiti algorithm)
 * with optional -1 / 0 / +1 Moon-Sighting day offset.
 */
export function getHijriDate(offsetDays: -1 | 0 | 1 = 0, baseDate = new Date()): HijriDateInfo {
  const date = new Date(baseDate.getTime() + offsetDays * 86400000);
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
  if (y === 1582) {
    if (m > 10) b = -10;
    if (m === 10) {
      b = 0;
      if (day > 4) b = -10;
    }
  }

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

  const hDay = Math.max(1, Math.min(30, id));
  const hMonth = Math.max(1, Math.min(12, im));
  const hYear = iy;
  const monthName = HIJRI_MONTHS[hMonth - 1];

  return {
    day: hDay,
    month: hMonth,
    year: hYear,
    monthName,
    formatted: `${hDay} ${monthName} ${hYear} AH`,
  };
}

export function getActiveOccasions(
  offsetDays: -1 | 0 | 1 = 0,
  baseDate = new Date()
): IslamicOccasion[] {
  const hijri = getHijriDate(offsetDays, baseDate);
  const isFriday = baseDate.getDay() === 5;
  const occasions: IslamicOccasion[] = [];

  if (isFriday) {
    occasions.push({
      id: 'jummah',
      title: 'Jummah Mubarak · Kahf & Durood',
      subtitle: 'Recommended Friday recitations & praise upon the Prophet ﷺ',
      matchKeywords: ['kahf', 'durood', 'naat', 'jummah', 'salawat'],
      categorySlugs: ['quran-tilawat', 'naat-sharif'],
    });
  }

  if (hijri.month === 3 && hijri.day >= 1 && hijri.day <= 15) {
    occasions.push({
      id: 'milad',
      title: 'Rabi-ul-Awwal · Milad-un-Nabi ﷺ',
      subtitle: 'Naat Sharif, Seerah & Salam selections for the blessed month',
      matchKeywords: ['naat', 'milad', 'seerah', 'owais', 'mustafa', 'rasool'],
      categorySlugs: ['naat-sharif', 'hamd', 'bayan-lectures'],
    });
  }

  if (hijri.month === 4 && hijri.day >= 8 && hijri.day <= 14) {
    occasions.push({
      id: 'gyarahveen',
      title: 'Gyarahveen Sharif · Ghaus-e-Azam',
      subtitle: 'Manqabat & spiritual reflections of Shaykh Abd al-Qadir al-Jilani',
      matchKeywords: ['manqabat', 'ghaus', 'jilani', 'baghdad'],
      categorySlugs: ['manqabat', 'naat-sharif'],
    });
  }

  if (hijri.month === 7 && hijri.day >= 25 && hijri.day <= 28) {
    occasions.push({
      id: 'miraj',
      title: 'Shab-e-Miraj Reflections',
      subtitle: 'Surah Al-Isra, Naat & Sunni Bayans on Al-Isra wal-Miraj',
      matchKeywords: ['isra', 'miraj', 'naat', 'bayan'],
      categorySlugs: ['quran-tilawat', 'naat-sharif', 'bayan-lectures'],
    });
  }

  if (hijri.month === 8 && hijri.day >= 13 && hijri.day <= 16) {
    occasions.push({
      id: 'shaban',
      title: "Shab-e-Bara'at · Night of Mercy",
      subtitle: 'Istighfar, Surah Yaseen & Dua reflections',
      matchKeywords: ['yaseen', 'dua', 'azkar', 'astaghfirullah'],
      categorySlugs: ['quran-tilawat', 'morning-evening-azkar'],
    });
  }

  if (hijri.month === 9) {
    occasions.push({
      id: 'ramadan',
      title: 'Ramadan Mubarak · Quran & Qadr',
      subtitle: 'Complete Tilawat, Tarawih reflections & Laylat-ul-Qadr',
      matchKeywords: ['surah', 'qadr', 'tarawih', 'tilawat', 'ramadan'],
      categorySlugs: ['quran-tilawat', 'morning-evening-azkar'],
    });
  }

  if (hijri.month === 1 && hijri.day >= 1 && hijri.day <= 12) {
    occasions.push({
      id: 'ashura',
      title: 'Muharram · Shuhada-e-Karbala',
      subtitle: 'Manqabat Ahl-e-Bayt & Sunni reflections on Imam Hussain (RA)',
      matchKeywords: ['hussain', 'manqabat', 'karbala', 'ahl'],
      categorySlugs: ['manqabat', 'bayan-lectures'],
    });
  }

  return occasions;
}
