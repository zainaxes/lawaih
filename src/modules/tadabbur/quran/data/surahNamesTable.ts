/**
 * Taffarus Tadabbur — Canonical 114-Surah Metadata Table
 * Derived from verified `public/tadabbur-data/surahs-meta.json` so offline/bundled
 * fallback packs NEVER emit placeholder `"Surah N"` or `"سورة N"` strings.
 */

import type { QuranRevelationPlace } from '../types/r2QuranPack.types';

export interface SurahNameMetadata {
  surah: number;
  nameArabic: string;
  nameSimple: string;
  meaningEn: string;
  revelationPlace: QuranRevelationPlace;
  ayahCount: number;
  requiresBismillahHeader: boolean;
  bismillahCountedAsAyah1: boolean;
}

type CompactSurahTuple = readonly [
  surah: number,
  nameArabic: string,
  nameSimple: string,
  meaningEn: string,
  rev: 'M' | 'D', // M = makkah (Meccan), D = madinah (Medinan)
  ayahCount: number,
];

const COMPACT_SURAH_ROWS: readonly CompactSurahTuple[] = [
  [1, 'سُورَةُ ٱلْفَاتِحَةِ', 'Al-Faatiha', 'The Opening', 'M', 7],
  [2, 'سُورَةُ البَقَرَةِ', 'Al-Baqara', 'The Cow', 'D', 286],
  [3, 'سُورَةُ آلِ عِمۡرَانَ', 'Aal-i-Imraan', 'The Family of Imraan', 'D', 200],
  [4, 'سُورَةُ النِّسَاءِ', 'An-Nisaa', 'The Women', 'D', 176],
  [5, 'سُورَةُ المَائـِدَةِ', 'Al-Maaida', 'The Table', 'D', 120],
  [6, 'سُورَةُ الأَنۡعَامِ', "Al-An'aam", 'The Cattle', 'M', 165],
  [7, 'سُورَةُ الأَعۡرَافِ', "Al-A'raaf", 'The Heights', 'M', 206],
  [8, 'سُورَةُ الأَنفَالِ', 'Al-Anfaal', 'The Spoils of War', 'D', 75],
  [9, 'سُورَةُ التَّوۡبَةِ', 'At-Tawba', 'The Repentance', 'D', 129],
  [10, 'سُورَةُ يُونُسَ', 'Yunus', 'Jonas', 'M', 109],
  [11, 'سُورَةُ هُودٍ', 'Hud', 'Hud', 'M', 123],
  [12, 'سُورَةُ يُوسُفَ', 'Yusuf', 'Joseph', 'M', 111],
  [13, 'سُورَةُ الرَّعۡدِ', "Ar-Ra'd", 'The Thunder', 'D', 43],
  [14, 'سُورَةُ إِبۡرَاهِيمَ', 'Ibrahim', 'Abraham', 'M', 52],
  [15, 'سُورَةُ الحِجۡرِ', 'Al-Hijr', 'The Rock', 'M', 99],
  [16, 'سُورَةُ النَّحۡلِ', 'An-Nahl', 'The Bee', 'M', 128],
  [17, 'سُورَةُ الإِسۡرَاءِ', 'Al-Israa', 'The Night Journey', 'M', 111],
  [18, 'سُورَةُ الكَهۡفِ', 'Al-Kahf', 'The Cave', 'M', 110],
  [19, 'سُورَةُ مَرۡيَمَ', 'Maryam', 'Mary', 'M', 98],
  [20, 'سُورَةُ طه', 'Taa-Haa', 'Taa-Haa', 'M', 135],
  [21, 'سُورَةُ الأَنبِيَاءِ', 'Al-Anbiyaa', 'The Prophets', 'M', 112],
  [22, 'سُورَةُ الحَجِّ', 'Al-Hajj', 'The Pilgrimage', 'D', 78],
  [23, 'سُورَةُ المُؤۡمِنُونَ', 'Al-Muminoon', 'The Believers', 'M', 118],
  [24, 'سُورَةُ النُّورِ', 'An-Noor', 'The Light', 'D', 64],
  [25, 'سُورَةُ الفُرۡقَانِ', 'Al-Furqaan', 'The Criterion', 'M', 77],
  [26, 'سُورَةُ الشُّعَرَاءِ', "Ash-Shu'araa", 'The Poets', 'M', 227],
  [27, 'سُورَةُ النَّمۡلِ', 'An-Naml', 'The Ant', 'M', 93],
  [28, 'سُورَةُ القَصَصِ', 'Al-Qasas', 'The Stories', 'M', 88],
  [29, 'سُورَةُ العَنكَبُوتِ', 'Al-Ankaboot', 'The Spider', 'M', 69],
  [30, 'سُورَةُ الرُّومِ', 'Ar-Room', 'The Romans', 'M', 60],
  [31, 'سُورَةُ لُقۡمَانَ', 'Luqman', 'Luqman', 'M', 34],
  [32, 'سُورَةُ السَّجۡدَةِ', 'As-Sajda', 'The Prostration', 'M', 30],
  [33, 'سُورَةُ الأَحۡزَابِ', 'Al-Ahzaab', 'The Clans', 'D', 73],
  [34, 'سُورَةُ سَبَإٍ', 'Saba', 'Sheba', 'M', 54],
  [35, 'سُورَةُ فَاطِرٍ', 'Faatir', 'The Originator', 'M', 45],
  [36, 'سُورَةُ يسٓ', 'Yaseen', 'Yaseen', 'M', 83],
  [37, 'سُورَةُ الصَّافَّاتِ', 'As-Saaffaat', 'Those drawn up in Ranks', 'M', 182],
  [38, 'سُورَةُ صٓ', 'Saad', 'The letter Saad', 'M', 88],
  [39, 'سُورَةُ الزُّمَرِ', 'Az-Zumar', 'The Groups', 'M', 75],
  [40, 'سُورَةُ غَافِرٍ', 'Ghafir', 'The Forgiver', 'M', 85],
  [41, 'سُورَةُ فُصِّلَتۡ', 'Fussilat', 'Explained in detail', 'M', 54],
  [42, 'سُورَةُ الشُّورَىٰ', 'Ash-Shura', 'Consultation', 'M', 53],
  [43, 'سُورَةُ الزُّخۡرُفِ', 'Az-Zukhruf', 'Ornaments of gold', 'M', 89],
  [44, 'سُورَةُ الدُّخَانِ', 'Ad-Dukhaan', 'The Smoke', 'M', 59],
  [45, 'سُورَةُ الجَاثِيَةِ', 'Al-Jaathiya', 'Crouching', 'M', 37],
  [46, 'سُورَةُ الأَحۡقَافِ', 'Al-Ahqaf', 'The Dunes', 'M', 35],
  [47, 'سُورَةُ مُحَمَّدٍ', 'Muhammad', 'Muhammad', 'D', 38],
  [48, 'سُورَةُ الفَتۡحِ', 'Al-Fath', 'The Victory', 'D', 29],
  [49, 'سُورَةُ الحُجُرَاتِ', 'Al-Hujuraat', 'The Inner Apartments', 'D', 18],
  [50, 'سُورَةُ قٓ', 'Qaaf', 'The letter Qaaf', 'M', 45],
  [51, 'سُورَةُ الذَّارِيَاتِ', 'Adh-Dhaariyat', 'The Winnowing Winds', 'M', 60],
  [52, 'سُورَةُ الطُّورِ', 'At-Tur', 'The Mount', 'M', 49],
  [53, 'سُورَةُ النَّجۡمِ', 'An-Najm', 'The Star', 'M', 62],
  [54, 'سُورَةُ القَمَرِ', 'Al-Qamar', 'The Moon', 'M', 55],
  [55, 'سُورَةُ الرَّحۡمَٰن', 'Ar-Rahmaan', 'The Beneficent', 'D', 78],
  [56, 'سُورَةُ الوَاقِعَةِ', 'Al-Waaqia', 'The Inevitable', 'M', 96],
  [57, 'سُورَةُ الحَدِيدِ', 'Al-Hadid', 'The Iron', 'D', 29],
  [58, 'سُورَةُ المُجَادلَةِ', 'Al-Mujaadila', 'The Pleading Woman', 'D', 22],
  [59, 'سُورَةُ الحَشۡرِ', 'Al-Hashr', 'The Exile', 'D', 24],
  [60, 'سُورَةُ المُمۡتَحنَةِ', 'Al-Mumtahana', 'She that is to be examined', 'D', 13],
  [61, 'سُورَةُ الصَّفِّ', 'As-Saff', 'The Ranks', 'D', 14],
  [62, 'سُورَةُ الجُمُعَةِ', "Al-Jumu'a", 'Friday', 'D', 11],
  [63, 'سُورَةُ المُنَافِقُونَ', 'Al-Munaafiqoon', 'The Hypocrites', 'D', 11],
  [64, 'سُورَةُ التَّغَابُنِ', 'At-Taghaabun', 'Mutual Disillusion', 'D', 18],
  [65, 'سُورَةُ الطَّلَاقِ', 'At-Talaaq', 'Divorce', 'D', 12],
  [66, 'سُورَةُ التَّحۡرِيمِ', 'At-Tahrim', 'The Prohibition', 'D', 12],
  [67, 'سُورَةُ المُلۡكِ', 'Al-Mulk', 'The Sovereignty', 'M', 30],
  [68, 'سُورَةُ القَلَمِ', 'Al-Qalam', 'The Pen', 'M', 52],
  [69, 'سُورَةُ الحَاقَّةِ', 'Al-Haaqqa', 'The Reality', 'M', 52],
  [70, 'سُورَةُ المَعَارِجِ', "Al-Ma'aarij", 'The Ascending Stairways', 'M', 44],
  [71, 'سُورَةُ نُوحٍ', 'Nooh', 'Noah', 'M', 28],
  [72, 'سُورَةُ الجِنِّ', 'Al-Jinn', 'The Jinn', 'M', 28],
  [73, 'سُورَةُ المُزَّمِّلِ', 'Al-Muzzammil', 'The Enshrouded One', 'M', 20],
  [74, 'سُورَةُ المُدَّثِّرِ', 'Al-Muddaththir', 'The Cloaked One', 'M', 56],
  [75, 'سُورَةُ القِيَامَةِ', 'Al-Qiyaama', 'The Resurrection', 'M', 40],
  [76, 'سُورَةُ الإِنسَانِ', 'Al-Insaan', 'Man', 'D', 31],
  [77, 'سُورَةُ المُرۡسَلَاتِ', 'Al-Mursalaat', 'The Emissaries', 'M', 50],
  [78, 'سُورَةُ النَّبَإِ', 'An-Naba', 'The Announcement', 'M', 40],
  [79, 'سُورَةُ النَّازِعَاتِ', "An-Naazi'aat", 'Those who drag forth', 'M', 46],
  [80, 'سُورَةُ عَبَسَ', 'Abasa', 'He frowned', 'M', 42],
  [81, 'سُورَةُ التَّكۡوِيرِ', 'At-Takwir', 'The Overthrowing', 'M', 29],
  [82, 'سُورَةُ الانفِطَارِ', 'Al-Infitaar', 'The Cleaving', 'M', 19],
  [83, 'سُورَةُ المُطَفِّفِينَ', 'Al-Mutaffifin', 'Defrauding', 'M', 36],
  [84, 'سُورَةُ الانشِقَاقِ', 'Al-Inshiqaaq', 'The Splitting Open', 'M', 25],
  [85, 'سُورَةُ البُرُوجِ', 'Al-Burooj', 'The Constellations', 'M', 22],
  [86, 'سُورَةُ الطَّارِقِ', 'At-Taariq', 'The Morning Star', 'M', 17],
  [87, 'سُورَةُ الأَعۡلَىٰ', "Al-A'laa", 'The Most High', 'M', 19],
  [88, 'سُورَةُ الغَاشِيَةِ', 'Al-Ghaashiya', 'The Overwhelming', 'M', 26],
  [89, 'سُورَةُ الفَجۡرِ', 'Al-Fajr', 'The Dawn', 'M', 30],
  [90, 'سُورَةُ البَلَدِ', 'Al-Balad', 'The City', 'M', 20],
  [91, 'سُورَةُ الشَّمۡسِ', 'Ash-Shams', 'The Sun', 'M', 15],
  [92, 'سُورَةُ اللَّيۡلِ', 'Al-Lail', 'The Night', 'M', 21],
  [93, 'سُورَةُ الضُّحَىٰ', 'Ad-Dhuhaa', 'The Morning Hours', 'M', 11],
  [94, 'سُورَةُ الشَّرۡحِ', 'Ash-Sharh', 'The Consolation', 'M', 8],
  [95, 'سُورَةُ التِّينِ', 'At-Tin', 'The Fig', 'M', 8],
  [96, 'سُورَةُ العَلَقِ', 'Al-Alaq', 'The Clot', 'M', 19],
  [97, 'سُورَةُ القَدۡرِ', 'Al-Qadr', 'The Power, Fate', 'M', 5],
  [98, 'سُورَةُ البَيِّنَةِ', 'Al-Bayyina', 'The Evidence', 'D', 8],
  [99, 'سُورَةُ الزَّلۡزَلَةِ', 'Az-Zalzala', 'The Earthquake', 'D', 8],
  [100, 'سُورَةُ العَادِيَاتِ', 'Al-Aadiyaat', 'The Chargers', 'M', 11],
  [101, 'سُورَةُ القَارِعَةِ', "Al-Qaari'a", 'The Calamity', 'M', 11],
  [102, 'سُورَةُ التَّكَاثُرِ', 'At-Takaathur', 'Competition', 'M', 8],
  [103, 'سُورَةُ العَصۡرِ', 'Al-Asr', 'The Declining Day, Epoch', 'M', 3],
  [104, 'سُورَةُ الهُمَزَةِ', 'Al-Humaza', 'The Traducer', 'M', 9],
  [105, 'سُورَةُ الفِيلِ', 'Al-Fil', 'The Elephant', 'M', 5],
  [106, 'سُورَةُ قُرَيۡشٍ', 'Quraish', 'Quraysh', 'M', 4],
  [107, 'سُورَةُ المَاعُونِ', "Al-Maa'un", 'Almsgiving', 'M', 7],
  [108, 'سُورَةُ الكَوۡثَرِ', 'Al-Kawthar', 'Abundance', 'M', 3],
  [109, 'سُورَةُ الكَافِرُونَ', 'Al-Kaafiroon', 'The Disbelievers', 'M', 6],
  [110, 'سُورَةُ النَّصۡرِ', 'An-Nasr', 'Divine Support', 'D', 3],
  [111, 'سُورَةُ المَسَدِ', 'Al-Masad', 'The Palm Fibre', 'M', 5],
  [112, 'سُورَةُ الإِخۡلَاصِ', 'Al-Ikhlaas', 'Sincerity', 'M', 4],
  [113, 'سُورَةُ الفَلَقِ', 'Al-Falaq', 'The Dawn', 'M', 5],
  [114, 'سُورَةُ النَّاسِ', 'An-Naas', 'Mankind', 'M', 6],
];

const _table: Record<number, SurahNameMetadata> = {};
for (const [surah, nameArabic, nameSimple, meaningEn, rev, ayahCount] of COMPACT_SURAH_ROWS) {
  _table[surah] = {
    surah,
    nameArabic,
    nameSimple,
    meaningEn,
    revelationPlace: rev === 'D' ? 'madinah' : 'makkah',
    ayahCount,
    requiresBismillahHeader: surah !== 1 && surah !== 9,
    bismillahCountedAsAyah1: surah === 1,
  };
}

export const SURAH_NAMES_TABLE: Readonly<Record<number, SurahNameMetadata>> = _table;

export function getSurahNameMetadata(surahNumber: number): SurahNameMetadata {
  const hit = SURAH_NAMES_TABLE[surahNumber];
  if (hit) return hit;
  return {
    surah: surahNumber,
    nameArabic: `سورة ${surahNumber}`,
    nameSimple: `Surah ${surahNumber}`,
    meaningEn: '',
    revelationPlace: 'makkah',
    ayahCount: 0,
    requiresBismillahHeader: surahNumber !== 1 && surahNumber !== 9,
    bismillahCountedAsAyah1: surahNumber === 1,
  };
}
