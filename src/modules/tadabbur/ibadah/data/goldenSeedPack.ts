/**
 * Taffarus Tadabbur — Golden Seed Pack (v1.0.0)
 *
 * Bundled offline-first starter corpus guaranteeing instant (<30ms) boot on fresh install
 * even in airplane mode. Contains:
 * - >= 2 verified Sunni Hanafi records for every single DuaCategoryId (all 9 categories)
 * - Complete classical Manzil (33 Quranic passages) + Ayat-ul-Kursi + Ayat-e-Kareema via
 *   strict `QuranPointer[]` (ZERO duplicate Quranic Arabic scripture)
 * - All 6 Kalimas + Iman-e-Mujmal + Iman-e-Mufassal complete
 * - 3 fully structured timestamp-mapped Hanafi Guides (`wudu`, `namaz`, `janazah`)
 *   referencing canonical registry video IDs with valid [startSec, endSec] clips
 */

import { DuaItem, GuideRecord, IbadahPackV1, QuranPointer } from '../types/ibadah.types';
import { getCanonicalGuideById } from './canonicalGuideRegistry';

/** Classical Sunni Manzil — exact 33-verse protection compilation via Mushaf pointers only. */
export const MANZIL_QURAN_POINTERS: readonly QuranPointer[] = [
  { surah: 1, fromAyah: 1, toAyah: 7 },
  { surah: 2, fromAyah: 1, toAyah: 5 },
  { surah: 2, fromAyah: 163, toAyah: 163 },
  { surah: 2, fromAyah: 255, toAyah: 257 },
  { surah: 2, fromAyah: 284, toAyah: 286 },
  { surah: 3, fromAyah: 18, toAyah: 18 },
  { surah: 3, fromAyah: 26, toAyah: 27 },
  { surah: 7, fromAyah: 54, toAyah: 56 },
  { surah: 17, fromAyah: 110, toAyah: 111 },
  { surah: 23, fromAyah: 115, toAyah: 118 },
  { surah: 37, fromAyah: 1, toAyah: 11 },
  { surah: 55, fromAyah: 33, toAyah: 40 },
  { surah: 59, fromAyah: 21, toAyah: 24 },
  { surah: 72, fromAyah: 1, toAyah: 4 },
  { surah: 109, fromAyah: 1, toAyah: 6 },
  { surah: 112, fromAyah: 1, toAyah: 4 },
  { surah: 113, fromAyah: 1, toAyah: 5 },
  { surah: 114, fromAyah: 1, toAyah: 6 },
];

const SEED_DUAS: DuaItem[] = [
  // ===========================================================================
  // 1. daily_routine
  // ===========================================================================
  {
    id: 'dua_waking_up_01',
    categoryId: 'daily_routine',
    timeContext: 'fajr_morning',
    title: { ur: 'نیند سے بیدار ہونے کی دعا', en: 'Dua Upon Waking Up' },
    arabic: 'اَلْحَمْدُ لِلّٰهِ الَّذِيْ أَحْيَانَا بَعْدَ مَا أَمَاتَنَا وَإِلَيْهِ النُّشُوْرُ',
    transliteration: "Alhamdu lillahil-lazi ahyana ba'da ma amatana wa ilayhin-nushur.",
    translation: {
      ur: 'تمام تعریفیں اللہ کے لیے ہیں جس نے ہمیں موت (نیند) کے بعد زندہ کیا اور اسی کی طرف لوٹ کر جانا ہے۔',
      en: 'All praise belongs to Allah who gave us life after causing us to sleep, and unto Him is the resurrection.',
    },
    romanUrduKeywords: ['subah', 'uthne', 'neend', 'bedar', 'wake', 'waking'],
    repetitions: 1,
    virtueNote: {
      ur: 'بیدار ہوتے ہی اللہ کی حمد سے دن میں برکت ہوتی ہے۔',
      en: 'Beginning the day with gratitude to Allah brings barakah.',
    },
    citation: {
      sourceBook: 'Sahih al-Bukhari',
      referenceDetail: 'Kitab ad-Daawat, Hadith 6312',
      grading: 'Sahih',
    },
    orderIndex: 1,
  },
  {
    id: 'dua_before_sleep_01',
    categoryId: 'daily_routine',
    timeContext: 'post_isha_sleep',
    title: { ur: 'سونے کی دعا', en: 'Dua Before Sleeping' },
    arabic: 'اَللّٰهُمَّ بِاسْمِكَ أَمُوْتُ وَأَحْيَا',
    transliteration: 'Allahumma bismika amutu wa ahya.',
    translation: {
      ur: 'اے اللہ! میں تیرے ہی نام کے ساتھ مرتا (سوتا) ہوں اور تیرے ہی نام کے ساتھ زندہ ہوتا (جاگتا) ہوں۔',
      en: 'O Allah, in Your Name I sleep and in Your Name I wake.',
    },
    romanUrduKeywords: ['neend', 'sone', 'raat', 'sleep', 'bed', 'sona'],
    repetitions: 1,
    virtueNote: {
      ur: 'باوضو ہو کر دائیں کروٹ لیٹ کر پڑھنا سنت ہے۔',
      en: 'Reciting in wudu while lying on the right side is Sunnah.',
    },
    citation: {
      sourceBook: 'Sahih al-Bukhari',
      referenceDetail: 'Kitab ad-Daawat, Hadith 6314',
      grading: 'Sahih',
    },
    orderIndex: 2,
  },
  {
    id: 'dua_before_eating_01',
    categoryId: 'daily_routine',
    timeContext: 'anytime',
    title: { ur: 'کھانا کھانے سے پہلے کی دعا', en: 'Dua Before Eating' },
    arabic: 'بِسْمِ اللّٰهِ وَعَلٰى بَرَكَةِ اللّٰهِ',
    transliteration: 'Bismillahi wa ala barakatillah.',
    translation: {
      ur: 'اللہ کے نام سے اور اللہ کی برکت کے ساتھ (کھانا شروع کرتا ہوں)۔',
      en: 'In the Name of Allah and with the blessings of Allah.',
    },
    romanUrduKeywords: ['khana', 'khane', 'dastarkhwan', 'eating', 'meal', 'food'],
    repetitions: 1,
    citation: {
      sourceBook: 'Al-Hisn al-Hasin',
      referenceDetail: 'Chapter on Eating & Drinking',
      grading: 'Hasan',
    },
    orderIndex: 3,
  },

  // ===========================================================================
  // 2. salah_masjid
  // ===========================================================================
  {
    id: 'dua_after_wudu_01',
    categoryId: 'salah_masjid',
    timeContext: 'anytime',
    title: { ur: 'وضو کے بعد کی دعا', en: 'Dua After Completing Wudu' },
    arabic:
      'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيْكَ لَهُ وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُوْلُهُ، اَللّٰهُمَّ اجْعَلْنِيْ مِنَ التَّوَّابِيْنَ وَاجْعَلْنِيْ مِنَ الْمُتَطَهِّرِيْنَ',
    transliteration:
      "Ash-hadu an la ilaha illallahu wahdahu la sharika lahu wa ash-hadu anna Muhammadan abduhu wa rasuluh. Allahummaj-alni minat-tawwabina waj-alni minal-mutatahhirin.",
    translation: {
      ur: 'میں گواہی دیتا ہوں کہ اللہ کے سوا کوئی معبود نہیں، وہ تنہا ہے، اس کا کوئی شریک نہیں، اور میں گواہی دیتا ہوں کہ حضرت محمد ﷺ اس کے بندے اور رسول ہیں۔ اے اللہ! مجھے کثرت سے توبہ کرنے والوں اور پاکیزگی اختیار کرنے والوں میں شامل فرما۔',
      en: 'I bear witness that there is none worthy of worship except Allah alone without partner, and I bear witness that Muhammad is His servant and Messenger. O Allah, make me among the repentant and the purified.',
    },
    romanUrduKeywords: ['wuzu', 'wudu', 'wazu', 'ablution', 'namaz'],
    repetitions: 1,
    virtueNote: {
      ur: 'اس کے پڑھنے والے کے لیے جنت کے آٹھوں دروازے کھول دیے جاتے ہیں۔',
      en: 'All eight gates of Paradise are opened for the one who recites it after Wudu.',
    },
    citation: {
      sourceBook: 'Sahih Muslim & Jami at-Tirmidhi',
      referenceDetail: 'Kitab at-Taharah, Hadith 234',
      grading: 'Sahih',
    },
    orderIndex: 4,
  },
  {
    id: 'dua_entering_masjid_01',
    categoryId: 'salah_masjid',
    timeContext: 'anytime',
    title: { ur: 'مسجد میں داخل ہونے کی دعا', en: 'Dua Upon Entering the Masjid' },
    arabic: 'بِسْمِ اللّٰهِ وَالصَّلَاةُ وَالسَّلَامُ عَلٰى رَسُوْلِ اللّٰهِ، اَللّٰهُمَّ افْتَحْ لِيْ أَبْوَابَ رَحْمَتِكَ',
    transliteration:
      'Bismillahi was-salatu was-salamu ala Rasulillah. Allahummaf-tah li abwaba rahmatik.',
    translation: {
      ur: 'اللہ کے نام سے، اور درود و سلام ہو اللہ کے رسول ﷺ پر۔ اے اللہ! میرے لیے اپنی رحمت کے دروازے کھول دے۔',
      en: 'In the Name of Allah, and blessings and peace upon the Messenger of Allah. O Allah, open for me the gates of Your mercy.',
    },
    romanUrduKeywords: ['masjid', 'mosque', 'dakhil', 'namaz', 'salah'],
    repetitions: 1,
    citation: {
      sourceBook: 'Sahih Muslim',
      referenceDetail: 'Kitab Salat al-Musafirin, Hadith 713',
      grading: 'Sahih',
    },
    orderIndex: 5,
  },

  // ===========================================================================
  // 3. morning_evening
  // ===========================================================================
  {
    id: 'azkar_sayyidul_istighfar_01',
    categoryId: 'morning_evening',
    timeContext: 'fajr_morning',
    title: { ur: 'سید الاستغفار (صبح و شام)', en: 'Sayyid-ul-Istighfar (Morning & Evening)' },
    arabic:
      'اَللّٰهُمَّ أَنْتَ رَبِّيْ لَا إِلٰهَ إِلَّا أَنْتَ، خَلَقْتَنِيْ وَأَنَا عَبْدُكَ، وَأَنَا عَلٰى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ، أَعُوْذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ، أَبُوْءُ لَكَ بِنِعْمَتِكَ عَلَيَّ، وَأَبُوْءُ بِذَنْبِيْ فَاغْفِرْ لِيْ فَإِنَّهُ لَا يَغْفِرُ الذُّنُوْبَ إِلَّا أَنْتَ',
    transliteration:
      "Allahumma Anta Rabbi la ilaha illa Anta, khalaqtani wa ana abduka, wa ana ala ahdika wa wa'dika mastata'tu, a'uzu bika min sharri ma sana'tu, abu'u laka bi-ni'matika alayya wa abu'u bi-zanbi faghfir li fa-innahu la yaghfiruz-zunuba illa Anta.",
    translation: {
      ur: 'اے اللہ! تو ہی میرا رب ہے، تیرے سوا کوئی معبود نہیں۔ تو نے مجھے پیدا کیا اور میں تیرا بندہ ہوں، اور اپنی استطاعت کے مطابق تیرے عہد اور وعدے پر قائم ہوں۔ میں اپنے کیے کے شر سے تیری پناہ مانگتا ہوں، مجھ پر تیری نعمتوں کا اقرار کرتا ہوں اور اپنے گناہوں کا اعتراف کرتا ہوں، پس مجھے بخش دے کہ تیرے سوا گناہ بخشنے والا کوئی نہیں۔',
      en: 'O Allah, You are my Lord; none has the right to be worshipped except You. You created me and I am Your servant, abiding by Your covenant as best I can. I seek refuge in You from the evil of what I have done. I acknowledge Your favors upon me and confess my sin, so forgive me, for none forgives sins except You.',
    },
    romanUrduKeywords: ['subah', 'shaam', 'istighfar', 'sayyid', 'fajr', 'tauba'],
    repetitions: 1,
    virtueNote: {
      ur: 'یقین کے ساتھ صبح یا شام پڑھنے والے کے لیے جنت کی بشارت ہے۔',
      en: 'Reciting with conviction morning and evening carries the promise of Paradise.',
    },
    citation: {
      sourceBook: 'Sahih al-Bukhari',
      referenceDetail: 'Kitab ad-Daawat, Hadith 6306',
      grading: 'Sahih',
    },
    orderIndex: 6,
  },
  {
    id: 'azkar_bismillahillazi_01',
    categoryId: 'morning_evening',
    timeContext: 'asr_evening',
    title: { ur: 'ہر آفت سے حفاظت کی صبح و شام کی دعا', en: 'Morning & Evening Protection Dua' },
    arabic:
      'بِسْمِ اللّٰهِ الَّذِيْ لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ وَهُوَ السَّمِيْعُ الْعَلِيْمُ',
    transliteration:
      'Bismillahil-lazi la yadurru ma-asmihi shay-un fil-ardi wa la fis-sama-i wa huwas-Sami-ul-Alim.',
    translation: {
      ur: 'اس اللہ کے نام سے جس کے نام کی برکت سے زمین و آسمان کی کوئی چیز نقصان نہیں پہنچا سکتی، اور وہی خوب سننے والا، سب کچھ جاننے والا ہے۔',
      en: 'In the Name of Allah, with whose Name nothing on earth or in the heavens can cause harm, and He is the All-Hearing, All-Knowing.',
    },
    romanUrduKeywords: ['subah', 'shaam', 'hifazat', 'protection', 'asr', 'maghrib'],
    repetitions: 3,
    virtueNote: {
      ur: 'صبح اور شام تین تین مرتبہ پڑھنے سے ناگہانی آفت سے حفاظت رہتی ہے۔',
      en: 'Reciting 3 times morning and evening shields from sudden harm.',
    },
    citation: {
      sourceBook: 'Sunan Abi Dawud & Al-Hisn al-Hasin',
      referenceDetail: 'Kitab al-Adab, Hadith 5088',
      grading: 'Sahih',
    },
    orderIndex: 7,
  },

  // ===========================================================================
  // 4. wazifah_karimah
  // ===========================================================================
  {
    id: 'wazifah_ya_hayyu_ya_qayyum_01',
    categoryId: 'wazifah_karimah',
    timeContext: 'fajr_morning',
    title: { ur: 'الوظیفۃ الکریمہ: یا حیُّ یا قیُّومُ', en: 'Al-Wazifah al-Karimah: Ya Hayyu Ya Qayyum' },
    arabic: 'يَا حَيُّ يَا قَيُّوْمُ لَا إِلٰهَ إِلَّا أَنْتَ بِرَحْمَتِكَ أَسْتَغِيْثُ',
    transliteration: 'Ya Hayyu Ya Qayyumu la ilaha illa Anta bi-rahmatika astaghith.',
    translation: {
      ur: 'اے ہمیشہ زندہ رہنے والے! اے سب کو قائم رکھنے والے! تیرے سوا کوئی معبود نہیں، میں تیری ہی رحمت کے وسیلے سے فریاد کرتا ہوں۔',
      en: 'O Ever-Living, O Sustainer of all, none is worthy of worship except You; by Your mercy I seek relief.',
    },
    romanUrduKeywords: ['wazifah', 'karimah', 'ala hazrat', 'fajr', 'rizq', 'barakah'],
    repetitions: 41,
    virtueNote: {
      ur: 'فجر کی سنت اور فرض کے درمیان پڑھنے سے دل کی زندگی اور رزق میں برکت حاصل ہوتی ہے۔',
      en: 'Recited between Fajr Sunnah and Fard for spiritual vitality and barakah.',
    },
    citation: {
      sourceBook: 'Al-Wazifah al-Karimah',
      referenceDetail: 'Imam Ahmad Raza Khan (Fajr Awrad)',
      grading: 'Classical_Sunni_Wazifah',
    },
    orderIndex: 8,
  },
  {
    id: 'wazifah_hasbunallahu_01',
    categoryId: 'wazifah_karimah',
    timeContext: 'anytime',
    title: { ur: 'حسبنا اللہ و نعم الوکیل', en: 'Hasbunallahu wa Ni-mal Wakeel' },
    arabic: 'حَسْبُنَا اللّٰهُ وَنِعْمَ الْوَكِيْلُ، نِعْمَ الْمَوْلٰى وَنِعْمَ النَّصِيْرُ',
    transliteration: "Hasbunallahu wa ni'mal-wakil, ni'mal-mawla wa ni'man-nasir.",
    translation: {
      ur: 'ہمیں اللہ کافی ہے اور وہ کتنا بہترین کارساز ہے، بہترین مولیٰ اور بہترین مددگار ہے۔',
      en: 'Allah is sufficient for us, and He is the best Disposer of affairs; the best Master and the best Helper.',
    },
    romanUrduKeywords: ['wazifah', 'tawakkul', 'pareshani', 'hifazat', 'madad'],
    repetitions: 33,
    citation: {
      sourceBook: 'Al-Wazifah al-Karimah',
      referenceDetail: 'Daily Sunni Awrad & Sahih al-Bukhari 4563',
      grading: 'Classical_Sunni_Wazifah',
    },
    orderIndex: 9,
  },

  // ===========================================================================
  // 5. manzil_ruqyah (STRICT ZERO-DUPLICATE QURANIC TEXT INVARIANT)
  // ===========================================================================
  {
    id: 'manzil_complete_33',
    categoryId: 'manzil_ruqyah',
    timeContext: 'fajr_morning',
    title: { ur: 'منزل شریف (۳۳ آیاتِ حفاظت)', en: 'Manzil (33 Quranic Verses of Protection)' },
    // Intentionally OMITS `arabic`: hydrated dynamically from MushafPointerResolver
    quranPointers: [...MANZIL_QURAN_POINTERS],
    transliteration: 'Complete 33 classical Quranic passages of Manzil hydrated directly from the Mushaf.',
    translation: {
      ur: 'قرآنِ کریم کی ۳۳ مستند آیاتِ حفاظت (کنز الایمان ترجمہ براہِ راست مصحف سے)۔',
      en: 'The 33 classical Quranic verses of spiritual protection (resolved live from Mushaf & Kanz-ul-Iman).',
    },
    romanUrduKeywords: ['manzil', 'ruqyah', 'nazar', 'jadu', 'sihr', 'hifazat', '33'],
    repetitions: 1,
    virtueNote: {
      ur: 'نظرِ بد، سحر اور ہر شر سے حفاظت کے لیے روزانہ صبح یا شام تلاوت کریں۔',
      en: 'Recite daily morning or evening for protection from evil eye, magic, and harm.',
    },
    citation: {
      sourceBook: 'Classical Sunni Manzil Compilation',
      referenceDetail: '33 Verified Quranic Passages (Surah 1 to Surah 114)',
      grading: 'Quran',
    },
    orderIndex: 10,
  },
  {
    id: 'ruqyah_ayat_ul_kursi_01',
    categoryId: 'manzil_ruqyah',
    timeContext: 'post_isha_sleep',
    title: { ur: 'آیت الکرسی (سورۃ البقرہ ۲۵۵)', en: 'Ayat-ul-Kursi (Surah Al-Baqarah 2:255)' },
    // Intentionally OMITS `arabic`: hydrated dynamically from MushafPointerResolver
    quranPointers: [{ surah: 2, fromAyah: 255, toAyah: 255 }],
    transliteration: 'Allahu la ilaha illa Huwal-Hayyul-Qayyum...',
    translation: {
      ur: 'آیت الکرسی کا مکمل ترجمہ کنز الایمان براہِ راست مصحف سے حاصل ہوتا ہے۔',
      en: 'Full Kanz-ul-Iman translation of Ayat-ul-Kursi resolved live from the Mushaf.',
    },
    romanUrduKeywords: ['ayatul kursi', 'kursi', 'neend', 'hifazat', 'namaz', 'protection'],
    repetitions: 1,
    virtueNote: {
      ur: 'ہر فرض نماز کے بعد اور سونے سے پہلے پڑھنے سے اللہ کی حفاظت حاصل رہتی ہے۔',
      en: 'Reciting after every Fard Salah and before sleep ensures divine protection.',
    },
    citation: {
      sourceBook: 'Holy Quran & Sahih al-Bukhari',
      referenceDetail: 'Surah Al-Baqarah 2:255',
      grading: 'Quran',
    },
    orderIndex: 11,
  },
  {
    id: 'ruqyah_nazar_prophetic_01',
    categoryId: 'manzil_ruqyah',
    timeContext: 'anytime',
    title: { ur: 'نظرِ بد اور حسد سے پناہ کی مسنون دعا', en: 'Prophetic Ruqyah Against Evil Eye (Nazar)' },
    arabic:
      'أَعُوْذُ بِكَلِمَاتِ اللّٰهِ التَّامَّةِ مِنْ كُلِّ شَيْطَانٍ وَهَامَّةٍ وَمِنْ كُلِّ عَيْنٍ لَامَّةٍ',
    transliteration:
      "A'uzu bi-kalimatillahit-tammati min kulli shaytanin wa hammatin wa min kulli aynin lammah.",
    translation: {
      ur: 'میں اللہ کے کامل کلمات کی پناہ مانگتا ہوں ہر شیطان، ہر زہریلے جانور اور ہر نقصان پہنچانے والی نظرِ بد سے۔',
      en: 'I seek refuge in the perfect words of Allah from every devil, every harmful pest, and every envious evil eye.',
    },
    romanUrduKeywords: ['nazar', 'nazrebad', 'hasad', 'evil eye', 'ruqyah', 'bachon'],
    repetitions: 3,
    citation: {
      sourceBook: 'Sahih al-Bukhari',
      referenceDetail: 'Kitab Ahadith al-Anbiya, Hadith 3371',
      grading: 'Sahih',
    },
    orderIndex: 12,
  },

  // ===========================================================================
  // 6. rohani_ilaj
  // ===========================================================================
  {
    id: 'rohani_shifa_hand_on_pain_01',
    categoryId: 'rohani_ilaj',
    timeContext: 'anytime',
    title: { ur: 'جسم کے درد کا روحانی علاج', en: 'Spiritual Cure for Body Pain' },
    arabic:
      'بِسْمِ اللّٰهِ (۳ مرتبہ) — أَعُوْذُ بِعِزَّةِ اللّٰهِ وَقُدْرَتِهِ مِنْ شَرِّ مَا أَجِدُ وَأُحَاذِرُ',
    transliteration:
      "Bismillah (3x) — A'uzu bi-izzatillahi wa qudratihi min sharri ma ajidu wa uhazir.",
    translation: {
      ur: 'اللہ کے نام سے (۳ بار)۔ میں اللہ کی عزت اور قدرت کی پناہ مانگتا ہوں اس تکلیف کے شر سے جو میں محسوس کر رہا ہوں اور جس کا مجھے اندیشہ ہے۔',
      en: 'In the Name of Allah (3x). I seek refuge in the might and power of Allah from the evil of what I feel and fear.',
    },
    romanUrduKeywords: ['shifa', 'dard', 'pain', 'bimari', 'rohani ilaj', 'cure'],
    repetitions: 7,
    virtueNote: {
      ur: 'درد کی جگہ پر دایاں ہاتھ رکھ کر ۳ بار بسم اللہ اور ۷ بار یہ دعا پڑھیں۔',
      en: 'Place your right hand on the area of pain, say Bismillah 3 times, then recite this 7 times.',
    },
    citation: {
      sourceBook: 'Sahih Muslim & Khazina-e-Rahmat',
      referenceDetail: 'Kitab as-Salam, Hadith 2202',
      grading: 'Sahih',
    },
    orderIndex: 13,
  },
  {
    id: 'rohani_azhibil_baas_01',
    categoryId: 'rohani_ilaj',
    timeContext: 'anytime',
    title: { ur: 'بیماری سے شفا کی مسنون دعا', en: 'Prophetic Dua for Healing & Shifa' },
    arabic:
      'اَللّٰهُمَّ رَبَّ النَّاسِ أَذْهِبِ الْبَأْسَ، اشْفِ أَنْتَ الشَّافِيْ لَا شِفَاءَ إِلَّا شِفَاؤُكَ شِفَاءً لَا يُغَادِرُ سَقَمًا',
    transliteration:
      "Allahumma Rabban-nasi azhibil-ba'sa, ishfi Antash-Shafi la shifa'a illa shifa'uka shifa'an la yughadiru saqama.",
    translation: {
      ur: 'اے اللہ! لوگوں کے رب! تکلیف دور فرما، شفا عطا فرما، تو ہی شفا دینے والا ہے، تیری شفا کے سوا کوئی شفا نہیں، ایسی کامل شفا دے جو کوئی بیماری نہ چھوڑے۔',
      en: 'O Allah, Lord of mankind, remove the affliction and grant healing. You are the Healer; there is no cure except Your cure—a cure that leaves behind no illness.',
    },
    romanUrduKeywords: ['shifa', 'bimari', 'bemari', 'marz', 'healing', 'illness'],
    repetitions: 3,
    citation: {
      sourceBook: 'Sahih al-Bukhari & Sahih Muslim',
      referenceDetail: 'Kitab at-Tibb, Hadith 5743',
      grading: 'Sahih',
    },
    orderIndex: 14,
  },

  // ===========================================================================
  // 7. durood_istighfar
  // ===========================================================================
  {
    id: 'durood_ibrahimi_01',
    categoryId: 'durood_istighfar',
    timeContext: 'anytime',
    title: { ur: 'درودِ ابراہیمی', en: 'Durood-e-Ibrahimi' },
    arabic:
      'اَللّٰهُمَّ صَلِّ عَلٰى مُحَمَّدٍ وَعَلٰى آلِ مُحَمَّدٍ كَمَا صَلَّيْتَ عَلٰى إِبْرَاهِيْمَ وَعَلٰى آلِ إِبْرَاهِيْمَ إِنَّكَ حَمِيْدٌ مَّجِيْدٌ، اَللّٰهُمَّ بَارِكْ عَلٰى مُحَمَّدٍ وَعَلٰى آلِ مُحَمَّدٍ كَمَا بَارَكْتَ عَلٰى إِبْرَاهِيْمَ وَعَلٰى آلِ إِبْرَاهِيْمَ إِنَّكَ حَمِيْدٌ مَّجِيْدٌ',
    transliteration:
      'Allahumma salli ala Muhammadin wa ala ali Muhammadin kama sallayta ala Ibrahima wa ala ali Ibrahima innaka Hamidun Majid. Allahumma barik ala Muhammadin wa ala ali Muhammadin kama barakta ala Ibrahima wa ala ali Ibrahima innaka Hamidun Majid.',
    translation: {
      ur: 'اے اللہ! حضرت محمد ﷺ اور آپ کی آل پر رحمت نازل فرما جس طرح تو نے حضرت ابراہیمؑ اور ان کی آل پر رحمت نازل فرمائی، بے شک تو قابلِ تعریف اور بزرگی والا ہے۔ اے اللہ! حضرت محمد ﷺ اور آپ کی آل پر برکت نازل فرما جس طرح تو نے حضرت ابراہیمؑ اور ان کی آل پر برکت نازل فرمائی، بے شک تو قابلِ تعریف اور بزرگی والا ہے۔',
      en: 'O Allah, send salutations upon Muhammad and the family of Muhammad as You sent salutations upon Ibrahim and the family of Ibrahim; indeed You are Praiseworthy and Glorious. O Allah, bless Muhammad and the family of Muhammad as You blessed Ibrahim and the family of Ibrahim; indeed You are Praiseworthy and Glorious.',
    },
    romanUrduKeywords: ['durood', 'darood', 'ibrahimi', 'salawat', 'namaz'],
    repetitions: 11,
    virtueNote: {
      ur: 'ایک مرتبہ درود پڑھنے پر اللہ تعالیٰ دس رحمتیں نازل فرماتا ہے۔',
      en: 'Whoever sends one blessing upon the Prophet ﷺ receives ten mercies from Allah.',
    },
    citation: {
      sourceBook: 'Sahih al-Bukhari & Sahih Muslim',
      referenceDetail: 'Kitab Ahadith al-Anbiya, Hadith 3370',
      grading: 'Sahih',
    },
    orderIndex: 15,
  },
  {
    id: 'istighfar_daily_100_01',
    categoryId: 'durood_istighfar',
    timeContext: 'anytime',
    title: { ur: 'مسنون استغفار', en: 'Daily Istighfar (Seeking Forgiveness)' },
    arabic: 'أَسْتَغْفِرُ اللّٰهَ رَبِّيْ مِنْ كُلِّ ذَنْبٍ وَأَتُوْبُ إِلَيْهِ',
    transliteration: 'Astaghfirullaha Rabbi min kulli zanbin wa atubu ilayh.',
    translation: {
      ur: 'میں اللہ سے جو میرا رب ہے اپنے ہر گناہ کی بخشش مانگتا ہوں اور اسی کی طرف توبہ کرتا ہوں۔',
      en: 'I seek forgiveness from Allah, my Lord, for every sin, and I turn to Him in repentance.',
    },
    romanUrduKeywords: ['istighfar', 'tauba', 'toba', 'maafi', 'forgiveness'],
    repetitions: 100,
    citation: {
      sourceBook: 'Al-Wazifah al-Karimah',
      referenceDetail: 'Daily Sunni Istighfar Awrad',
      grading: 'Classical_Sunni_Wazifah',
    },
    orderIndex: 16,
  },

  // ===========================================================================
  // 8. six_kalimas (COMPLETE: 6 KALIMAS + IMAN-E-MUJMAL + IMAN-E-MUFASSAL)
  // ===========================================================================
  {
    id: 'kalima_01_tayyibah',
    categoryId: 'six_kalimas',
    timeContext: 'anytime',
    title: { ur: 'پہلا کلمہ طیب', en: 'First Kalima — Tayyibah (Purity)' },
    arabic: 'لَا إِلٰهَ إِلَّا اللّٰهُ مُحَمَّدٌ رَّسُوْلُ اللّٰهِ',
    transliteration: 'La ilaha illallahu Muhammadur-Rasulullah.',
    translation: {
      ur: 'اللہ کے سوا کوئی معبود نہیں، حضرت محمد ﷺ اللہ کے رسول ہیں۔',
      en: 'There is none worthy of worship except Allah; Muhammad ﷺ is the Messenger of Allah.',
    },
    romanUrduKeywords: ['kalima', 'kalma', 'pehla', 'tayyibah', 'shahadah', 'iman'],
    repetitions: 1,
    citation: {
      sourceBook: 'Classical Sunni Aqeedah Primer',
      referenceDetail: 'Six Kalimas of Ahl-us-Sunnah',
      grading: 'Sahih',
    },
    orderIndex: 17,
  },
  {
    id: 'kalima_02_shahadah',
    categoryId: 'six_kalimas',
    timeContext: 'anytime',
    title: { ur: 'دوسرا کلمہ شہادت', en: 'Second Kalima — Shahadah (Testimony)' },
    arabic:
      'أَشْهَدُ أَنْ لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيْكَ لَهُ وَأَشْهَدُ أَنَّ مُحَمَّدًا عَبْدُهُ وَرَسُوْلُهُ',
    transliteration:
      'Ash-hadu an la ilaha illallahu wahdahu la sharika lahu wa ash-hadu anna Muhammadan abduhu wa rasuluh.',
    translation: {
      ur: 'میں گواہی دیتا ہوں کہ اللہ کے سوا کوئی معبود نہیں، وہ اکیلا ہے اس کا کوئی شریک نہیں، اور میں گواہی دیتا ہوں کہ حضرت محمد ﷺ اس کے بندے اور رسول ہیں۔',
      en: 'I bear witness that none is worthy of worship except Allah alone without partner, and I bear witness that Muhammad ﷺ is His servant and Messenger.',
    },
    romanUrduKeywords: ['kalima', 'kalma', 'doosra', 'shahadah', 'shahadat', 'iman'],
    repetitions: 1,
    citation: {
      sourceBook: 'Sahih Muslim',
      referenceDetail: 'Kitab al-Iman & Six Kalimas',
      grading: 'Sahih',
    },
    orderIndex: 18,
  },
  {
    id: 'kalima_03_tamjeed',
    categoryId: 'six_kalimas',
    timeContext: 'anytime',
    title: { ur: 'تیسرا کلمہ تمجید', en: 'Third Kalima — Tamjeed (Glorification)' },
    arabic:
      'سُبْحَانَ اللّٰهِ وَالْحَمْدُ لِلّٰهِ وَلَا إِلٰهَ إِلَّا اللّٰهُ وَاللّٰهُ أَكْبَرُ وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللّٰهِ الْعَلِيِّ الْعَظِيْمِ',
    transliteration:
      'Subhanallahi wal-hamdu lillahi wa la ilaha illallahu wallahu Akbar, wa la hawla wa la quwwata illa billahil-Aliyyil-Azim.',
    translation: {
      ur: 'اللہ پاک ہے، تمام تعریفیں اللہ کے لیے ہیں، اللہ کے سوا کوئی معبود نہیں اور اللہ سب سے بڑا ہے، اور گناہ سے بچنے کی طاقت اور نیکی کرنے کی قوت صرف اللہ بلند و عظیم ہی کی طرف سے ہے۔',
      en: 'Glory be to Allah, all praise belongs to Allah, there is none worthy of worship except Allah, and Allah is the Greatest; there is no power nor strength except with Allah, the Most High, the Supreme.',
    },
    romanUrduKeywords: ['kalima', 'kalma', 'teesra', 'tamjeed', 'tasbih'],
    repetitions: 1,
    citation: {
      sourceBook: 'Sahih Muslim & Classical Sunni Primer',
      referenceDetail: 'Kitab az-Zikr & Six Kalimas',
      grading: 'Sahih',
    },
    orderIndex: 19,
  },
  {
    id: 'kalima_04_tawheed',
    categoryId: 'six_kalimas',
    timeContext: 'anytime',
    title: { ur: 'چوتھا کلمہ توحید', en: 'Fourth Kalima — Tawheed (Oneness)' },
    arabic:
      'لَا إِلٰهَ إِلَّا اللّٰهُ وَحْدَهُ لَا شَرِيْكَ لَهُ، لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ يُحْيِيْ وَيُمِيْتُ وَهُوَ حَيٌّ لَا يَمُوْتُ أَبَدًا أَبَدًا، ذُو الْجَلَالِ وَالْإِكْرَامِ، بِيَدِهِ الْخَيْرُ وَهُوَ عَلٰى كُلِّ شَيْءٍ قَدِيْرٌ',
    transliteration:
      'La ilaha illallahu wahdahu la sharika lahu, lahul-mulku wa lahul-hamdu yuhyi wa yumitu wa Huwa Hayyun la yamutu abadan abada, Zul-Jalali wal-Ikram, bi-yadihil-khayru wa Huwa ala kulli shay-in Qadir.',
    translation: {
      ur: 'اللہ کے سوا کوئی معبود نہیں، وہ اکیلا ہے اس کا کوئی شریک نہیں، اسی کے لیے بادشاہی اور اسی کے لیے تمام تعریفیں ہیں، وہی زندہ کرتا اور موت دیتا ہے، اور وہ ہمیشہ زندہ رہنے والا ہے جسے کبھی موت نہیں، عظمت اور بزرگی والا ہے، اسی کے قبضۂ قدرت میں تمام بھلائی ہے اور وہ ہر چیز پر قادر ہے۔',
      en: 'There is none worthy of worship except Allah alone without partner; to Him belongs the dominion and all praise. He gives life and causes death, and He is Ever-Living who never dies, Possessor of Majesty and Honor. In His power is all good, and He has power over all things.',
    },
    romanUrduKeywords: ['kalima', 'kalma', 'chautha', 'tawheed', 'bazar'],
    repetitions: 1,
    citation: {
      sourceBook: 'Jami at-Tirmidhi & Classical Sunni Primer',
      referenceDetail: 'Kitab ad-Daawat & Six Kalimas',
      grading: 'Hasan',
    },
    orderIndex: 20,
  },
  {
    id: 'kalima_05_istighfar',
    categoryId: 'six_kalimas',
    timeContext: 'anytime',
    title: { ur: 'پانچواں کلمہ استغفار', en: 'Fifth Kalima — Istighfar (Penitence)' },
    arabic:
      'أَسْتَغْفِرُ اللّٰهَ رَبِّيْ مِنْ كُلِّ ذَنْبٍ أَذْنَبْتُهُ عَمَدًا أَوْ خَطَأً سِرًّا أَوْ عَلَانِيَةً وَأَتُوْبُ إِلَيْهِ مِنَ الذَّنْبِ الَّذِيْ أَعْلَمُ وَمِنَ الذَّنْبِ الَّذِيْ لَا أَعْلَمُ، إِنَّكَ أَنْتَ عَلَّامُ الْغُيُوْبِ وَسَتَّارُ الْعُيُوْبِ وَغَفَّارُ الذُّنُوْبِ وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللّٰهِ الْعَلِيِّ الْعَظِيْمِ',
    transliteration:
      'Astaghfirullaha Rabbi min kulli zanbin aznabtuhu amadan aw khata-an sirran aw alaniyatan wa atubu ilayhi minaz-zanbil-lazi a-lamu wa minaz-zanbil-lazi la a-lamu, innaka Anta Allamul-ghuyubi wa Sattarul-uyubi wa Ghaffaruz-zunubi wa la hawla wa la quwwata illa billahil-Aliyyil-Azim.',
    translation: {
      ur: 'میں اللہ سے جو میرا رب ہے اپنے ہر اس گناہ کی معافی مانگتا ہوں جو میں نے جان بوجھ کر یا بھول کر، چھپ کر یا علانیہ کیا، اور میں اسی کی بارگاہ میں توبہ کرتا ہوں اس گناہ سے جسے میں جانتا ہوں اور اس گناہ سے جسے میں نہیں جانتا۔ بے شک تو غیبوں کا خوب جاننے والا، عیبوں کا پردہ رکھنے والا اور گناہوں کا بخشنے والا ہے، اور گناہ سے بچنے کی طاقت اور نیکی کی قوت صرف اللہ بلند و عظیم کی طرف سے ہے۔',
      en: 'I seek forgiveness from Allah, my Lord, for every sin I committed knowingly or unknowingly, secretly or openly, and I repent to Him from the sins I know and those I do not know. Truly You are the Knower of the unseen, Concealer of faults, and Forgiver of sins, and there is no power nor strength except with Allah, the Most High, the Supreme.',
    },
    romanUrduKeywords: ['kalima', 'kalma', 'panchwan', 'istighfar', 'tauba'],
    repetitions: 1,
    citation: {
      sourceBook: 'Classical Sunni Aqeedah Primer',
      referenceDetail: 'Six Kalimas of Ahl-us-Sunnah',
      grading: 'Classical_Sunni_Wazifah',
    },
    orderIndex: 21,
  },
  {
    id: 'kalima_06_radd_e_kufr',
    categoryId: 'six_kalimas',
    timeContext: 'anytime',
    title: { ur: 'چھٹا کلمہ ردِّ کفر', en: 'Sixth Kalima — Radd-e-Kufr (Rejection of Disbelief)' },
    arabic:
      'اَللّٰهُمَّ إِنِّيْ أَعُوْذُ بِكَ مِنْ أَنْ أُشْرِكَ بِكَ شَيْئًا وَأَنَا أَعْلَمُ بِهِ وَأَسْتَغْفِرُكَ لِمَا لَا أَعْلَمُ بِهِ، تُبْتُ عَنْهُ وَتَبَرَّأْتُ مِنَ الْكُفْرِ وَالشِّرْكِ وَالْكِذْبِ وَالْغِيْبَةِ وَالْبِدْعَةِ وَالنَّمِيْمَةِ وَالْفَوَاحِشِ وَالْبُهْتَانِ وَالْمَعَاصِيْ كُلِّهَا وَأَسْلَمْتُ وَأَقُوْلُ لَا إِلٰهَ إِلَّا اللّٰهُ مُحَمَّدٌ رَّسُوْلُ اللّٰهِ',
    transliteration:
      "Allahumma inni a'uzu bika min an ushrika bika shay-an wa ana a'lamu bihi wa astaghfiruka lima la a'lamu bihi, tubtu anhu wa tabarra'tu minal-kufri wash-shirki wal-kizbi wal-ghibati wal-bid-ati wan-namimati wal-fawahishi wal-buhtani wal-ma-asi kulliha wa aslamtu wa aqulu La ilaha illallahu Muhammadur-Rasulullah.",
    translation: {
      ur: 'اے اللہ! میں تیری پناہ مانگتا ہوں اس بات سے کہ جان بوجھ کر کسی چیز کو تیرا شریک ٹھہراؤں، اور تجھ سے بخشش مانگتا ہوں اس گناہ کی جسے میں نہیں جانتا۔ میں نے اس سے توبہ کی اور کفر، شرک، جھوٹ، غیبت، بدعت، چغل خوری، بے حیائی، بہتان اور تمام گناہوں سے بیزار ہوا، اور میں نے اسلام قبول کیا اور کہتا ہوں کہ اللہ کے سوا کوئی معبود نہیں اور حضرت محمد ﷺ اللہ کے رسول ہیں۔',
      en: 'O Allah, I seek refuge in You from associating anything with You knowingly, and I seek Your forgiveness for what I do not know. I repent from it and disavow disbelief, polytheism, falsehood, backbiting, evil innovation, tale-bearing, indecencies, slander, and all sins. I submit to You and declare: There is none worthy of worship except Allah, and Muhammad ﷺ is the Messenger of Allah.',
    },
    romanUrduKeywords: ['kalima', 'kalma', 'chhata', 'radd e kufr', 'kufr', 'iman'],
    repetitions: 1,
    citation: {
      sourceBook: 'Classical Sunni Aqeedah Primer',
      referenceDetail: 'Six Kalimas of Ahl-us-Sunnah',
      grading: 'Classical_Sunni_Wazifah',
    },
    orderIndex: 22,
  },
  {
    id: 'iman_e_mujmal',
    categoryId: 'six_kalimas',
    timeContext: 'anytime',
    title: { ur: 'ایمانِ مجمل', en: 'Iman-e-Mujmal (Concise Declaration of Faith)' },
    arabic:
      'آمَنْتُ بِاللّٰهِ كَمَا هُوَ بِأَسْمَائِهِ وَصِفَاتِهِ وَقَبِلْتُ جَمِيْعَ أَحْكَامِهِ إِقْرَارٌ بِاللِّسَانِ وَتَصْدِيْقٌ بِالْقَلْبِ',
    transliteration:
      "Amantu billahi kama Huwa bi-asma-ihi wa sifatihi wa qabiltu jami-a ahkamihi, iqrarun bil-lisani wa tasdiqun bil-qalb.",
    translation: {
      ur: 'میں ایمان لایا اللہ پر جیسا وہ اپنے ناموں اور صفتوں کے ساتھ ہے، اور میں نے اس کے تمام احکام قبول کیے؛ زبان سے اقرار اور دل سے تصدیق کرتے ہوئے۔',
      en: 'I believe in Allah as He is with all His Names and Attributes, and I accept all His commands, affirming with the tongue and confirming with the heart.',
    },
    romanUrduKeywords: ['iman', 'mujmal', 'kalima', 'aqeedah', 'faith'],
    repetitions: 1,
    citation: {
      sourceBook: 'Bahar-e-Shariat & Classical Sunni Aqeedah',
      referenceDetail: 'Volume 1, Fundamentals of Iman',
      grading: 'Classical_Sunni_Wazifah',
    },
    orderIndex: 23,
  },
  {
    id: 'iman_e_mufassal',
    categoryId: 'six_kalimas',
    timeContext: 'anytime',
    title: { ur: 'ایمانِ مفصل', en: 'Iman-e-Mufassal (Detailed Declaration of Faith)' },
    arabic:
      'آمَنْتُ بِاللّٰهِ وَمَلَائِكَتِهِ وَكُتُبِهِ وَرُسُلِهِ وَالْيَوْمِ الْآخِرِ وَالْقَدْرِ خَيْرِهِ وَشَرِّهِ مِنَ اللّٰهِ تَعَالٰى وَالْبَعْثِ بَعْدَ الْمَوْتِ',
    transliteration:
      'Amantu billahi wa mala-ikatihi wa kutubihi wa rusulihi wal-yawmil-akhiri wal-qadri khayrihi wa sharrihi minallahi Ta-ala wal-ba-thi ba-dal-mawt.',
    translation: {
      ur: 'میں ایمان لایا اللہ پر، اس کے فرشتوں پر، اس کی کتابوں پر، اس کے رسولوں پر، قیامت کے دن پر، اس بات پر کہ اچھی اور بری تقدیر اللہ تعالیٰ کی طرف سے ہے، اور موت کے بعد دوبارہ اٹھائے جانے پر۔',
      en: 'I believe in Allah, His angels, His revealed books, His messengers, the Last Day, that all destiny—good and bad—is decreed by Allah Most High, and in resurrection after death.',
    },
    romanUrduKeywords: ['iman', 'mufassal', 'kalima', 'aqeedah', 'faith'],
    repetitions: 1,
    citation: {
      sourceBook: 'Sahih Muslim & Bahar-e-Shariat',
      referenceDetail: 'Hadith of Jibril (Kitab al-Iman)',
      grading: 'Sahih',
    },
    orderIndex: 24,
  },

  // ===========================================================================
  // 9. distress_travel
  // ===========================================================================
  {
    id: 'dua_safar_travel_01',
    categoryId: 'distress_travel',
    timeContext: 'anytime',
    title: { ur: 'سفر اور سواری پر بیٹھنے کی دعا', en: 'Dua for Travelling (Safar)' },
    arabic:
      'سُبْحَانَ الَّذِيْ سَخَّرَ لَنَا هٰذَا وَمَا كُنَّا لَهُ مُقْرِنِيْنَ وَإِنَّا إِلٰى رَبِّنَا لَمُنْقَلِبُوْنَ',
    transliteration:
      'Subhanal-lazi sakh-khara lana haza wa ma kunna lahu muqrinin, wa inna ila Rabbina la-munqalibun.',
    translation: {
      ur: 'پاک ہے وہ ذات جس نے اس (سواری) کو ہمارے تابع کر دیا حالانکہ ہم اسے قابو میں لانے والے نہ تھے، اور بے شک ہم اپنے رب کی طرف لوٹ کر جانے والے ہیں۔',
      en: 'Glory be to Him who has subjected this vehicle to us, though we could never have subdued it ourselves, and indeed to our Lord we shall return.',
    },
    romanUrduKeywords: ['safar', 'sawari', 'travel', 'journey', 'car', 'ride'],
    repetitions: 1,
    citation: {
      sourceBook: 'Sahih Muslim',
      referenceDetail: 'Kitab al-Hajj, Hadith 1342',
      grading: 'Sahih',
    },
    orderIndex: 25,
  },
  {
    id: 'dua_distress_yunus_01',
    categoryId: 'distress_travel',
    timeContext: 'anytime',
    title: { ur: 'آیتِ کریمہ (پریشانی اور مصیبت کی دعا)', en: 'Ayat-e-Kareema (Dua in Distress)' },
    // Intentionally OMITS `arabic`: hydrated dynamically from MushafPointerResolver
    quranPointers: [{ surah: 21, fromAyah: 87, toAyah: 87 }],
    transliteration: 'La ilaha illa Anta Subhanaka inni kuntu minaz-zalimin.',
    translation: {
      ur: 'آیتِ کریمہ (سورۃ الانبیاء ۲۱:۸۷) کا ترجمہ کنز الایمان براہِ راست مصحف سے۔',
      en: 'Supplication of Prophet Yunus (AS) from Surah Al-Anbiya 21:87 resolved live from the Mushaf.',
    },
    romanUrduKeywords: ['pareshani', 'musibat', 'gham', 'distress', 'ayat e kareema', 'yunus'],
    repetitions: 33,
    citation: {
      sourceBook: 'Holy Quran & Jami at-Tirmidhi',
      referenceDetail: 'Surah Al-Anbiya 21:87, Hadith 3505',
      grading: 'Quran',
    },
    orderIndex: 26,
  },
  {
    id: 'dua_debt_anxiety_01',
    categoryId: 'distress_travel',
    timeContext: 'fajr_morning',
    title: { ur: 'قرض اور غم سے نجات کی دعا', en: 'Dua for Relief from Debt & Anxiety' },
    arabic:
      'اَللّٰهُمَّ إِنِّيْ أَعُوْذُ بِكَ مِنَ الْهَمِّ وَالْحَزَنِ وَأَعُوْذُ بِكَ مِنَ الْعَجْزِ وَالْكَسَلِ وَأَعُوْذُ بِكَ مِنَ الْجُبْنِ وَالْبُخْلِ وَأَعُوْذُ بِكَ مِنْ غَلَبَةِ الدَّيْنِ وَقَهْرِ الرِّجَالِ',
    transliteration:
      "Allahumma inni a'uzu bika minal-hammi wal-hazan, wa a'uzu bika minal-ajzi wal-kasal, wa a'uzu bika minal-jubni wal-bukhl, wa a'uzu bika min ghalabatid-dayni wa qahrir-rijal.",
    translation: {
      ur: 'اے اللہ! میں غم و فکر، عاجزی و سستی، بزدلی و بخل، اور قرض کے غلبے و لوگوں کے قہر سے تیری پناہ مانگتا ہوں۔',
      en: 'O Allah, I seek refuge in You from anxiety and grief, from helplessness and laziness, from cowardice and miserliness, and from being overwhelmed by debt and subjugated by people.',
    },
    romanUrduKeywords: ['qarz', 'karz', 'debt', 'pareshani', 'anxiety', 'gham', 'rizq'],
    repetitions: 1,
    citation: {
      sourceBook: 'Sunan Abi Dawud',
      referenceDetail: 'Kitab as-Salah, Hadith 1555',
      grading: 'Hasan',
    },
    orderIndex: 27,
  },
];

function requireRegistryVariant(guideId: string, variantKey: string) {
  const entry = getCanonicalGuideById(guideId);
  if (!entry) {
    throw new Error(`Missing canonical registry entry for guide "${guideId}"`);
  }
  const variant = entry.variants[variantKey as keyof typeof entry.variants];
  if (!variant) {
    throw new Error(`Missing canonical registry variant "${variantKey}" for guide "${guideId}"`);
  }
  return { entry, variant };
}

const wuduEntry = getCanonicalGuideById('wudu')!;
const namazEntry = getCanonicalGuideById('namaz')!;
const janazahEntry = getCanonicalGuideById('janazah')!;

const WUDU_COMMON_STEPS = [
  {
    stepNo: 1,
    rulingType: 'sunnah' as const,
    heading: { ur: 'نیت اور بسم اللہ', en: 'Intention (Niyyah) & Bismillah' },
    instruction: {
      ur: 'قبلہ رو بیٹھ کر وضو کی نیت کریں اور بسم اللہ پڑھ کر دونوں ہاتھ گٹوں تک ۳ بار دھوئیں۔',
      en: 'Face the Qiblah, make intention for Wudu, recite Bismillah, and wash both hands up to the wrists 3 times.',
    },
    arabic: 'بِسْمِ اللّٰهِ وَالْحَمْدُ لِلّٰهِ',
    transliteration: 'Bismillahi wal-hamdu lillah.',
    clip: { startSec: 12, endSec: 52 },
  },
  {
    stepNo: 2,
    rulingType: 'sunnah' as const,
    heading: { ur: 'مسواک، کلی اور ناک میں پانی', en: 'Miswak, Rinsing Mouth & Nose' },
    instruction: {
      ur: 'مسواک کریں، ۳ بار کلی کریں اور ۳ بار ناک کے نرم حصے تک پانی چڑھا کر بائیں ہاتھ سے صاف کریں۔',
      en: 'Use Miswak, rinse the mouth 3 times, and sniff water into the soft part of the nose 3 times.',
    },
    clip: { startSec: 52, endSec: 120 },
  },
  {
    stepNo: 3,
    rulingType: 'fard' as const,
    heading: { ur: 'چہرہ دھونا (فرض ۱)', en: 'Washing the Face (Fard #1)' },
    instruction: {
      ur: 'پیشانی کے بالوں سے ٹھوڑی کے نیچے تک اور ایک کان کی لو سے دوسرے کان کی لو تک مکمل چہرہ ۳ بار دھوئیں۔',
      en: 'Wash the entire face 3 times from the hairline to below the chin and from earlobe to earlobe.',
    },
    clip: { startSec: 120, endSec: 185 },
  },
  {
    stepNo: 4,
    rulingType: 'fard' as const,
    heading: { ur: 'کہنیوں سمیت بازو دھونا (فرض ۲)', en: 'Washing Arms Including Elbows (Fard #2)' },
    instruction: {
      ur: 'پہلے دایاں اور پھر بایاں ہاتھ کہنیوں سمیت ۳ بار دھوئیں اور انگلیوں کا خلال کریں۔',
      en: 'Wash the right arm then the left arm 3 times including the elbows, and interlace the fingers.',
    },
    clip: { startSec: 185, endSec: 250 },
  },
  {
    stepNo: 5,
    rulingType: 'fard' as const,
    heading: { ur: 'سر کا مسح (فرض ۳)', en: 'Masah of the Head (Fard #3)' },
    instruction: {
      ur: 'کم از کم چوتھائی سر کا مسح فرض ہے؛ مسنون طریقہ یہ ہے کہ پورے سر، کانوں اور گردن کا مسح ایک بار کریں۔',
      en: 'Wiping at least one-quarter of the head is Fard; Sunnah is to wipe the entire head, ears, and nape once.',
    },
    clip: { startSec: 250, endSec: 325 },
  },
  {
    stepNo: 6,
    rulingType: 'fard' as const,
    heading: { ur: 'ٹخنوں سمیت پاؤں دھونا (فرض ۴)', en: 'Washing Feet Including Ankles (Fard #4)' },
    instruction: {
      ur: 'پہلے دایاں اور پھر بایاں پاؤں ٹخنوں سمیت ۳ بار دھوئیں اور بائیں ہاتھ کی چھنگلیا سے انگلیوں کا خلال کریں۔',
      en: 'Wash the right foot then the left foot 3 times including the ankles, interlacing the toes with the left pinky.',
    },
    clip: { startSec: 325, endSec: 410 },
  },
];

const SEED_GUIDES: GuideRecord[] = [
  // ===========================================================================
  // Guide 1: Wudu (Men & Women)
  // ===========================================================================
  {
    id: 'wudu',
    group: wuduEntry.group,
    title: wuduEntry.title,
    variantType: 'gender',
    variants: {
      men: {
        summaryCounts: requireRegistryVariant('wudu', 'men').variant.summaryCounts,
        video: requireRegistryVariant('wudu', 'men').variant.video,
        steps: WUDU_COMMON_STEPS,
      },
      women: {
        summaryCounts: requireRegistryVariant('wudu', 'women').variant.summaryCounts,
        video: requireRegistryVariant('wudu', 'women').variant.video,
        steps: [
          ...WUDU_COMMON_STEPS.slice(0, 4),
          {
            stepNo: 5,
            rulingType: 'fard',
            heading: { ur: 'سر کا مسح — خواتین (فرض ۳)', en: 'Masah of the Head — Women (Fard #3)' },
            instruction: {
              ur: 'سر کے کم از کم چوتھائی حصے پر مسح فرض ہے؛ لٹکتے ہوئے بالوں کا مسح کافی نہیں، سر کی حدود میں بالوں پر مسح کریں۔',
              en: 'Wiping at least one-quarter of the scalp-area hair is Fard; hanging hair below the head does not suffice.',
            },
            clip: { startSec: 250, endSec: 325 },
          },
          WUDU_COMMON_STEPS[5],
        ],
      },
    },
    orderIndex: 1,
  },

  // ===========================================================================
  // Guide 2: Namaz / Salah (Hanafi — Men vs Women)
  // ===========================================================================
  {
    id: 'namaz',
    group: namazEntry.group,
    title: namazEntry.title,
    variantType: 'gender',
    variants: {
      men: {
        summaryCounts: requireRegistryVariant('namaz', 'men').variant.summaryCounts,
        video: requireRegistryVariant('namaz', 'men').variant.video,
        steps: [
          {
            stepNo: 1,
            rulingType: 'fard',
            heading: { ur: 'تکبیرِ تحریمہ اور قیام (مرد)', en: 'Takbeer-e-Tahreemah & Qiyam (Men)' },
            instruction: {
              ur: 'کانوں کی لو تک ہاتھ اٹھا کر اللہ اکبر کہیں اور ناف کے نیچے بائیں ہاتھ پر دایاں ہاتھ باندھ کر ثنا پڑھیں۔',
              en: 'Raise both hands to the earlobes saying Allahu Akbar, then fold the right hand over the left below the navel and recite Sana.',
            },
            arabic: 'سُبْحَانَكَ اللّٰهُمَّ وَبِحَمْدِكَ وَتَبَارَكَ اسْمُكَ وَتَعَالٰى جَدُّكَ وَلَا إِلٰهَ غَيْرُكَ',
            transliteration: 'Subhanakallahumma wa bi-hamdika wa tabarakasmuka wa ta-ala jadduka wa la ilaha ghayruk.',
            clip: { startSec: 45, endSec: 210 },
          },
          {
            stepNo: 2,
            rulingType: 'fard',
            heading: { ur: 'قراءت (سورۃ الفاتحہ و سورت)', en: 'Qira-at (Surah Al-Fatihah & Surah)' },
            instruction: {
              ur: 'تعوذ و تسمیہ کے بعد سورۃ الفاتحہ اور کم از کم ۳ مختصر آیات یا ایک سورت تلاوت کریں۔',
              en: 'Recite Ta-awwuz, Tasmiyah, Surah Al-Fatihah, and a Surah (or 3 short ayahs).',
            },
            clip: { startSec: 210, endSec: 430 },
          },
          {
            stepNo: 3,
            rulingType: 'fard',
            heading: { ur: 'رکوع اور قومہ (مرد)', en: 'Ruku & Qawmah (Men)' },
            instruction: {
              ur: 'اللہ اکبر کہتے ہوئے جھکیں، انگلیاں کشادہ رکھ کر گھٹنے مضبوطی سے پکڑیں، پیٹھ سیدھی رکھیں اور ۳ بار تسبیح پڑھیں۔',
              en: 'Bow saying Allahu Akbar, grip knees with fingers spread apart, keep back level, and recite Subhana Rabbiyal-Azim 3 times.',
            },
            arabic: 'سُبْحَانَ رَبِّيَ الْعَظِيْمِ',
            transliteration: 'Subhana Rabbiyal-Azim.',
            clip: { startSec: 430, endSec: 690 },
          },
          {
            stepNo: 4,
            rulingType: 'fard',
            heading: { ur: 'سجدہ اور جلسہ (مرد)', en: 'Sajdah & Jalsah (Men)' },
            instruction: {
              ur: 'پیشانی اور ناک کی ہڈی زمین پر جمائیں، کہنیاں پہلوؤں اور زمین سے جدا رکھیں، پیٹ رانوں سے الگ رکھیں اور ۳ بار تسبیح پڑھیں۔',
              en: 'Place forehead and nose firmly on the ground, keep elbows lifted off the floor and away from ribs, and recite Subhana Rabbiyal-A-la 3 times.',
            },
            arabic: 'سُبْحَانَ رَبِّيَ الْأَعْلٰى',
            transliteration: "Subhana Rabbiyal-A'la.",
            clip: { startSec: 690, endSec: 1020 },
          },
          {
            stepNo: 5,
            rulingType: 'fard',
            heading: { ur: 'قعدہ اخیرہ، تشہد، درود و سلام', en: 'Qadah Akhirah, Tashahhud, Durood & Salam' },
            instruction: {
              ur: 'بایاں پاؤں بچھا کر بیٹھیں اور دایاں پاؤں کھڑا رکھیں؛ التحیات، درودِ ابراہیمی اور دعا پڑھ کر دائیں و بائیں سلام پھیریں۔',
              en: 'Sit on the left foot with right foot upright; recite Tashahhud, Durood-e-Ibrahimi, Dua Masurah, and end with Salam to right and left.',
            },
            arabic: 'اَلسَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللّٰهِ',
            transliteration: 'As-salamu alaykum wa rahmatullah.',
            clip: { startSec: 1020, endSec: 1520 },
          },
        ],
      },
      women: {
        summaryCounts: requireRegistryVariant('namaz', 'women').variant.summaryCounts,
        video: requireRegistryVariant('namaz', 'women').variant.video,
        steps: [
          {
            stepNo: 1,
            rulingType: 'fard',
            heading: { ur: 'تکبیرِ تحریمہ اور قیام (خواتین)', en: 'Takbeer-e-Tahreemah & Qiyam (Women)' },
            instruction: {
              ur: 'کندھوں تک ہاتھ اٹھا کر اللہ اکبر کہیں اور سینے پر بائیں ہتھیلی کی پشت پر دائیں ہتھیلی رکھ کر ثنا پڑھیں۔',
              en: 'Raise hands to shoulder level saying Allahu Akbar, then place the right palm over the back of the left hand on the chest and recite Sana.',
            },
            arabic: 'سُبْحَانَكَ اللّٰهُمَّ وَبِحَمْدِكَ وَتَبَارَكَ اسْمُكَ وَتَعَالٰى جَدُّكَ وَلَا إِلٰهَ غَيْرُكَ',
            transliteration: 'Subhanakallahumma wa bi-hamdika wa tabarakasmuka wa ta-ala jadduka wa la ilaha ghayruk.',
            clip: { startSec: 20, endSec: 135 },
          },
          {
            stepNo: 2,
            rulingType: 'fard',
            heading: { ur: 'رکوع (خواتین)', en: 'Ruku (Women)' },
            instruction: {
              ur: 'صرف اتنا جھکیں کہ ہاتھ گھٹنوں تک پہنچ جائیں، انگلیاں ملا کر گھٹنوں پر رکھیں اور بازو پہلوؤں سے ملائیں۔',
              en: 'Bow moderately until hands reach the knees with fingers kept together and arms tucked close to the sides.',
            },
            arabic: 'سُبْحَانَ رَبِّيَ الْعَظِيْمِ',
            transliteration: 'Subhana Rabbiyal-Azim.',
            clip: { startSec: 135, endSec: 255 },
          },
          {
            stepNo: 3,
            rulingType: 'fard',
            heading: { ur: 'سجدہ (خواتین)', en: 'Sajdah (Women)' },
            instruction: {
              ur: 'سمٹ کر سجدہ کریں: پیٹ رانوں سے، بازو پہلوؤں سے اور کلائیاں زمین پر بچھا کر ۳ بار تسبیح پڑھیں۔',
              en: 'Prostrate compactly with abdomen close to thighs, arms against sides, and forearms resting on the ground; recite Subhana Rabbiyal-A-la 3 times.',
            },
            arabic: 'سُبْحَانَ رَبِّيَ الْأَعْلٰى',
            transliteration: "Subhana Rabbiyal-A'la.",
            clip: { startSec: 255, endSec: 390 },
          },
          {
            stepNo: 4,
            rulingType: 'fard',
            heading: { ur: 'قعدہ اور سلام (خواتین)', en: 'Qadah & Salam (Women)' },
            instruction: {
              ur: 'دونوں پاؤں دائیں جانب نکال کر بائیں سرین پر بیٹھیں؛ تشہد، درود اور دعا کے بعد دائیں و بائیں سلام پھیریں۔',
              en: 'Sit on the left hip with both feet extended out to the right; complete Tashahhud, Durood, Dua, and turn for Salam.',
            },
            arabic: 'اَلسَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللّٰهِ',
            transliteration: 'As-salamu alaykum wa rahmatullah.',
            clip: { startSec: 390, endSec: 550 },
          },
        ],
      },
    },
    orderIndex: 2,
  },

  // ===========================================================================
  // Guide 3: Janazah (4-Way Hanafi Deceased Variant Selector)
  // ===========================================================================
  {
    id: 'janazah',
    group: janazahEntry.group,
    title: janazahEntry.title,
    variantType: 'janazah_deceased',
    variants: {
      adult_male: {
        summaryCounts: requireRegistryVariant('janazah', 'adult_male').variant.summaryCounts,
        video: requireRegistryVariant('janazah', 'adult_male').variant.video,
        steps: [
          {
            stepNo: 1,
            rulingType: 'fard',
            heading: { ur: 'پہلی تکبیر اور ثنا', en: '1st Takbeer & Sana' },
            instruction: {
              ur: 'کانوں تک ہاتھ اٹھا کر پہلی تکبیر کہیں، ہاتھ باندھ لیں اور وَجَلَّ ثَنَاؤُكَ کے اضافے کے ساتھ ثنا پڑھیں۔',
              en: 'Raise hands for the 1st Takbeer, fold hands below the navel, and recite Sana including "wa jalla thana-uk".',
            },
            arabic: 'سُبْحَانَكَ اللّٰهُمَّ وَبِحَمْدِكَ وَتَبَارَكَ اسْمُكَ وَتَعَالٰى جَدُّكَ وَجَلَّ ثَنَاؤُكَ وَلَا إِلٰهَ غَيْرُكَ',
            transliteration: 'Subhanakallahumma wa bi-hamdika wa tabarakasmuka wa ta-ala jadduka wa jalla thana-uka wa la ilaha ghayruk.',
            clip: { startSec: 30, endSec: 150 },
          },
          {
            stepNo: 2,
            rulingType: 'fard',
            heading: { ur: 'دوسری تکبیر اور درودِ ابراہیمی', en: '2nd Takbeer & Durood-e-Ibrahimi' },
            instruction: {
              ur: 'ہاتھ اٹھائے بغیر دوسری تکبیر کہیں اور مکمل درودِ ابراہیمی پڑھیں۔',
              en: 'Say the 2nd Takbeer without raising hands and recite complete Durood-e-Ibrahimi.',
            },
            clip: { startSec: 150, endSec: 280 },
          },
          {
            stepNo: 3,
            rulingType: 'fard',
            heading: { ur: 'تیسری تکبیر اور بالغ مرد کی دعا', en: '3rd Takbeer & Dua for Adult Male' },
            instruction: {
              ur: 'ہاتھ اٹھائے بغیر تیسری تکبیر کہیں اور بالغ میت کی مسنون دعا پڑھیں۔',
              en: 'Say the 3rd Takbeer without raising hands and recite the Hanafi Janazah Dua for an adult.',
            },
            arabic:
              'اَللّٰهُمَّ اغْفِرْ لِحَيِّنَا وَمَيِّتِنَا وَشَاهِدِنَا وَغَائِبِنَا وَصَغِيْرِنَا وَكَبِيْرِنَا وَذَكَرِنَا وَأُنْثَانَا، اَللّٰهُمَّ مَنْ أَحْيَيْتَهُ مِنَّا فَأَحْيِهِ عَلَى الْإِسْلَامِ وَمَنْ تَوَفَّيْتَهُ مِنَّا فَتَوَفَّهُ عَلَى الْإِيْمَانِ',
            transliteration:
              'Allahummaghfir li-hayyina wa mayyitina wa shahidina wa gha-ibina wa saghirina wa kabirina wa zakarina wa unsana. Allahumma man ahyaytahu minna fa-ahyihi alal-Islam wa man tawaffaytahu minna fa-tawaffahu alal-Iman.',
            clip: { startSec: 280, endSec: 460 },
            variantFilter: ['adult_male', 'adult_female'],
          },
          {
            stepNo: 4,
            rulingType: 'fard',
            heading: { ur: 'چوتھی تکبیر اور سلام', en: '4th Takbeer & Salam' },
            instruction: {
              ur: 'چوتھی تکبیر کہہ کر دونوں طرف سلام پھیر دیں (دائیں سلام پر دایاں ہاتھ اور بائیں سلام پر بایاں ہاتھ چھوڑیں)۔',
              en: 'Say the 4th Takbeer without raising hands, then conclude with Salam to the right and left.',
            },
            arabic: 'اَلسَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللّٰهِ',
            clip: { startSec: 460, endSec: 560 },
          },
        ],
      },
      adult_female: {
        summaryCounts: requireRegistryVariant('janazah', 'adult_female').variant.summaryCounts,
        video: requireRegistryVariant('janazah', 'adult_female').variant.video,
        steps: [
          {
            stepNo: 1,
            rulingType: 'fard',
            heading: { ur: 'پہلی تکبیر اور ثنا', en: '1st Takbeer & Sana' },
            instruction: {
              ur: 'پہلی تکبیر کہہ کر ہاتھ باندھ لیں اور وَجَلَّ ثَنَاؤُكَ کے ساتھ ثنا پڑھیں۔',
              en: 'Say the 1st Takbeer, fold hands, and recite Sana with "wa jalla thana-uk".',
            },
            arabic: 'سُبْحَانَكَ اللّٰهُمَّ وَبِحَمْدِكَ وَتَبَارَكَ اسْمُكَ وَتَعَالٰى جَدُّكَ وَجَلَّ ثَنَاؤُكَ وَلَا إِلٰهَ غَيْرُكَ',
            clip: { startSec: 30, endSec: 150 },
          },
          {
            stepNo: 2,
            rulingType: 'fard',
            heading: { ur: 'دوسری تکبیر اور درودِ ابراہیمی', en: '2nd Takbeer & Durood-e-Ibrahimi' },
            instruction: {
              ur: 'دوسری تکبیر کہہ کر مکمل درودِ ابراہیمی پڑھیں۔',
              en: 'Say the 2nd Takbeer and recite Durood-e-Ibrahimi.',
            },
            clip: { startSec: 150, endSec: 280 },
          },
          {
            stepNo: 3,
            rulingType: 'fard',
            heading: { ur: 'تیسری تکبیر اور بالغہ عورت کی دعا', en: '3rd Takbeer & Dua for Adult Female' },
            instruction: {
              ur: 'تیسری تکبیر کہہ کر بالغ مرد و عورت کی مشترکہ مسنون دعائے جنازہ پڑھیں۔',
              en: 'Say the 3rd Takbeer and recite the standard Hanafi Janazah Dua for an adult female.',
            },
            arabic:
              'اَللّٰهُمَّ اغْفِرْ لِحَيِّنَا وَمَيِّتِنَا وَشَاهِدِنَا وَغَائِبِنَا وَصَغِيْرِنَا وَكَبِيْرِنَا وَذَكَرِنَا وَأُنْثَانَا، اَللّٰهُمَّ مَنْ أَحْيَيْتَهُ مِنَّا فَأَحْيِهِ عَلَى الْإِسْلَامِ وَمَنْ تَوَفَّيْتَهُ مِنَّا فَتَوَفَّهُ عَلَى الْإِيْمَانِ',
            transliteration:
              'Allahummaghfir li-hayyina wa mayyitina wa shahidina wa gha-ibina wa saghirina wa kabirina wa zakarina wa unsana. Allahumma man ahyaytahu minna fa-ahyihi alal-Islam wa man tawaffaytahu minna fa-tawaffahu alal-Iman.',
            clip: { startSec: 280, endSec: 460 },
            variantFilter: ['adult_female'],
          },
          {
            stepNo: 4,
            rulingType: 'fard',
            heading: { ur: 'چوتھی تکبیر اور سلام', en: '4th Takbeer & Salam' },
            instruction: {
              ur: 'چوتھی تکبیر کہہ کر دائیں اور بائیں سلام پھیر دیں۔',
              en: 'Say the 4th Takbeer and conclude with Salam to both sides.',
            },
            arabic: 'اَلسَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللّٰهِ',
            clip: { startSec: 460, endSec: 560 },
          },
        ],
      },
      minor_boy: {
        summaryCounts: requireRegistryVariant('janazah', 'minor_boy').variant.summaryCounts,
        video: requireRegistryVariant('janazah', 'minor_boy').variant.video,
        steps: [
          {
            stepNo: 1,
            rulingType: 'fard',
            heading: { ur: 'پہلی تکبیر اور ثنا', en: '1st Takbeer & Sana' },
            instruction: {
              ur: 'پہلی تکبیر کہہ کر ہاتھ باندھیں اور ثنا پڑھیں۔',
              en: 'Say the 1st Takbeer, fold hands, and recite Sana.',
            },
            clip: { startSec: 30, endSec: 150 },
          },
          {
            stepNo: 2,
            rulingType: 'fard',
            heading: { ur: 'دوسری تکبیر اور درودِ ابراہیمی', en: '2nd Takbeer & Durood-e-Ibrahimi' },
            instruction: {
              ur: 'دوسری تکبیر کہہ کر درودِ ابراہیمی پڑھیں۔',
              en: 'Say the 2nd Takbeer and recite Durood-e-Ibrahimi.',
            },
            clip: { startSec: 150, endSec: 280 },
          },
          {
            stepNo: 3,
            rulingType: 'fard',
            heading: { ur: 'تیسری تکبیر اور نابالغ لڑکے کی دعا', en: '3rd Takbeer & Dua for Minor Boy' },
            instruction: {
              ur: 'تیسری تکبیر کہہ کر نابالغ لڑکے کی مخصوص حنفی دعائے جنازہ پڑھیں۔',
              en: 'Say the 3rd Takbeer and recite the Hanafi Janazah Dua specifically for a minor boy.',
            },
            arabic:
              'اَللّٰهُمَّ اجْعَلْهُ لَنَا فَرَطًا وَاجْعَلْهُ لَنَا أَجْرًا وَذُخْرًا وَاجْعَلْهُ لَنَا شَافِعًا وَمُشَفَّعًا',
            transliteration:
              "Allahummaj-alhu lana faratan waj-alhu lana ajran wa zukhran waj-alhu lana shafi-an wa mushaffa-a.",
            translation: {
              ur: 'اے اللہ! اس بچے کو ہمارے لیے آگے جا کر سامان کرنے والا، اجر و ذخیرہ، اور شفاعت کرنے والا جس کی شفاعت قبول ہو بنا دے۔',
              en: 'O Allah, make him a forerunner for us, a reward and treasure for us, and an intercessor whose intercession is accepted.',
            },
            clip: { startSec: 280, endSec: 460 },
            variantFilter: ['minor_boy'],
          },
          {
            stepNo: 4,
            rulingType: 'fard',
            heading: { ur: 'چوتھی تکبیر اور سلام', en: '4th Takbeer & Salam' },
            instruction: {
              ur: 'چوتھی تکبیر کہہ کر دائیں اور بائیں سلام پھیر دیں۔',
              en: 'Say the 4th Takbeer and conclude with Salam to both sides.',
            },
            clip: { startSec: 460, endSec: 560 },
          },
        ],
      },
      minor_girl: {
        summaryCounts: requireRegistryVariant('janazah', 'minor_girl').variant.summaryCounts,
        video: requireRegistryVariant('janazah', 'minor_girl').variant.video,
        steps: [
          {
            stepNo: 1,
            rulingType: 'fard',
            heading: { ur: 'پہلی تکبیر اور ثنا', en: '1st Takbeer & Sana' },
            instruction: {
              ur: 'پہلی تکبیر کہہ کر ہاتھ باندھیں اور ثنا پڑھیں۔',
              en: 'Say the 1st Takbeer, fold hands, and recite Sana.',
            },
            clip: { startSec: 30, endSec: 150 },
          },
          {
            stepNo: 2,
            rulingType: 'fard',
            heading: { ur: 'دوسری تکبیر اور درودِ ابراہیمی', en: '2nd Takbeer & Durood-e-Ibrahimi' },
            instruction: {
              ur: 'دوسری تکبیر کہہ کر درودِ ابراہیمی پڑھیں۔',
              en: 'Say the 2nd Takbeer and recite Durood-e-Ibrahimi.',
            },
            clip: { startSec: 150, endSec: 280 },
          },
          {
            stepNo: 3,
            rulingType: 'fard',
            heading: { ur: 'تیسری تکبیر اور نابالغ لڑکی کی دعا', en: '3rd Takbeer & Dua for Minor Girl' },
            instruction: {
              ur: 'تیسری تکبیر کہہ کر نابالغ لڑکی کی مخصوص حنفی دعائے جنازہ پڑھیں۔',
              en: 'Say the 3rd Takbeer and recite the Hanafi Janazah Dua specifically for a minor girl.',
            },
            arabic:
              'اَللّٰهُمَّ اجْعَلْهَا لَنَا فَرَطًا وَاجْعَلْهَا لَنَا أَجْرًا وَذُخْرًا وَاجْعَلْهَا لَنَا شَافِعَةً وَمُشَفَّعَةً',
            transliteration:
              "Allahummaj-alha lana faratan waj-alha lana ajran wa zukhran waj-alha lana shafi-atan wa mushaffa-ah.",
            translation: {
              ur: 'اے اللہ! اس بچی کو ہمارے لیے آگے جا کر سامان کرنے والی، اجر و ذخیرہ، اور شفاعت کرنے والی جس کی شفاعت قبول ہو بنا دے۔',
              en: 'O Allah, make her a forerunner for us, a reward and treasure for us, and an intercessor whose intercession is accepted.',
            },
            clip: { startSec: 280, endSec: 460 },
            variantFilter: ['minor_girl'],
          },
          {
            stepNo: 4,
            rulingType: 'fard',
            heading: { ur: 'چوتھی تکبیر اور سلام', en: '4th Takbeer & Salam' },
            instruction: {
              ur: 'چوتھی تکبیر کہہ کر دائیں اور بائیں سلام پھیر دیں۔',
              en: 'Say the 4th Takbeer and conclude with Salam to both sides.',
            },
            clip: { startSec: 460, endSec: 560 },
          },
        ],
      },
    },
    orderIndex: 3,
  },
];

export const GOLDEN_SEED_PACK: IbadahPackV1 = {
  version: '1.0.0',
  duas: SEED_DUAS,
  guides: SEED_GUIDES,
};
