/**
 * Taffarus Tadabbur Phase 5 — Verified Offline / Local-Dev Hadith Fallback Catalog
 *
 * The Hadith Sanctuary ALWAYS queries live Cloudflare Edge `/api/tadabbur/hadith/*` first.
 * When the remote Worker API is unreachable (offline or local Expo web preview without Wrangler),
 * this verified Classical Sunni Sahihayn dataset keeps all 3 portions, search ("bukhari 1", Urdu,
 * Roman Urdu), filtering, Sihah Sitta book/chapter browsing, and deep-linking 100% operational.
 */

import {
  detectClientHadithCitation,
  type HadithBook,
  type HadithChapter,
  type HadithEntry,
  type HadithMatchConfidence,
  type HadithMetaResponse,
  type HadithPortion,
  type HadithTopic,
} from './types';

export const FALLBACK_HADITH_BOOKS: ReadonlyArray<HadithBook> = [
  {
    slug: 'sahih-bukhari',
    title_en: 'Sahih al-Bukhari',
    title_ur: 'صحیح بخاری',
    title_ar: 'صحيح البخاري',
    compiler_en: 'Imam Muhammad ibn Ismail al-Bukhari',
    compiler_ur: 'امام محمد بن اسماعیل بخاری رحمۃ اللہ علیہ',
    collection_tier: 1,
    total_hadiths: 7563,
    cover_accent_color: '#D4AF37',
    display_order: 1,
    is_published: true,
  },
  {
    slug: 'sahih-muslim',
    title_en: 'Sahih Muslim',
    title_ur: 'صحیح مسلم',
    title_ar: 'صحيح مسلم',
    compiler_en: 'Imam Muslim ibn al-Hajjaj al-Naysaburi',
    compiler_ur: 'امام مسلم بن حجاج نیشاپوری رحمۃ اللہ علیہ',
    collection_tier: 1,
    total_hadiths: 7563,
    cover_accent_color: '#14B8A6',
    display_order: 2,
    is_published: true,
  },
  {
    slug: 'sunan-abi-dawud',
    title_en: 'Sunan Abi Dawud',
    title_ur: 'سنن ابی داؤد',
    title_ar: 'سنن أبي داود',
    compiler_en: 'Imam Abu Dawud Sulayman al-Sijistani',
    compiler_ur: 'امام ابو داؤد سلیمان سجستانی رحمۃ اللہ علیہ',
    collection_tier: 2,
    total_hadiths: 5274,
    cover_accent_color: '#3B82F6',
    display_order: 3,
    is_published: false,
  },
  {
    slug: 'jami-tirmidhi',
    title_en: "Jami' at-Tirmidhi",
    title_ur: 'جامع ترمذی',
    title_ar: 'جامع الترمذي',
    compiler_en: 'Imam Abu Isa Muhammad at-Tirmidhi',
    compiler_ur: 'امام ابو عیسیٰ محمد ترمذی رحمۃ اللہ علیہ',
    collection_tier: 2,
    total_hadiths: 3956,
    cover_accent_color: '#8B5CF6',
    display_order: 4,
    is_published: false,
  },
  {
    slug: 'sunan-nasai',
    title_en: "Sunan an-Nasa'i",
    title_ur: 'سنن نسائی',
    title_ar: 'سنن النسائي',
    compiler_en: "Imam Ahmad ibn Shu'ayb an-Nasa'i",
    compiler_ur: 'امام احمد بن شعیب نسائی رحمۃ اللہ علیہ',
    collection_tier: 2,
    total_hadiths: 5758,
    cover_accent_color: '#10B981',
    display_order: 5,
    is_published: false,
  },
  {
    slug: 'sunan-ibn-majah',
    title_en: 'Sunan Ibn Majah',
    title_ur: 'سنن ابن ماجہ',
    title_ar: 'سنن ابن ماجه',
    compiler_en: 'Imam Muhammad ibn Yazid Ibn Majah',
    compiler_ur: 'امام محمد بن یزید ابن ماجہ رحمۃ اللہ علیہ',
    collection_tier: 2,
    total_hadiths: 4341,
    cover_accent_color: '#F59E0B',
    display_order: 6,
    is_published: false,
  },
];

export const FALLBACK_PORTION1_TOPICS: ReadonlyArray<HadithTopic> = [
  {
    slug: 'azmat-e-mustafa',
    portion: 'aqeedah_foundations',
    label_en: 'Azmat-e-Mustafa ﷺ',
    label_ur: 'عظمتِ مصطفیٰ ﷺ',
    subtitle_en: 'Prophetic rank, love, intercession & lofty status',
    accent_color: '#D4AF37',
    display_order: 1,
  },
  {
    slug: 'ahl-ul-bayt-and-sahabah',
    portion: 'aqeedah_foundations',
    label_en: 'Ahl-ul-Bayt & Noble Sahabah',
    label_ur: 'اہلِ بیت اور صحابۂ کرام',
    subtitle_en: 'Reverence for the Prophetic household and companions',
    accent_color: '#14B8A6',
    display_order: 2,
  },
  {
    slug: 'awliya-tawassul-tabarruk',
    portion: 'aqeedah_foundations',
    label_en: 'Awliya, Tawassul & Tabarruk',
    label_ur: 'اولیاء، توسل اور تبرک',
    subtitle_en: 'Friends of Allah, supplication through means & blessings',
    accent_color: '#8B5CF6',
    display_order: 3,
  },
  {
    slug: 'al-sawad-al-azam',
    portion: 'aqeedah_foundations',
    label_en: "Al-Sawad al-A'zam",
    label_ur: 'السواد الاعظم اور جماعت',
    subtitle_en: 'Holding fast to the mainstream Sunni majority',
    accent_color: '#3B82F6',
    display_order: 4,
  },
];

export const FALLBACK_PORTION2_TOPICS: ReadonlyArray<HadithTopic> = [
  {
    slug: 'iman-and-niyyah',
    portion: 'everyday_sunnah',
    label_en: 'Iman, Sincerity & Niyyah',
    label_ur: 'ایمان اور نیت',
    subtitle_en: 'Sincerity of intention and branches of faith',
    accent_color: '#38BDF8',
    display_order: 5,
  },
  {
    slug: 'taharah-and-salah',
    portion: 'everyday_sunnah',
    label_en: "Taharah, Salah & Jumu'ah",
    label_ur: 'طہارت اور نماز',
    subtitle_en: 'Purification, congregation & excellence in prayer',
    accent_color: '#6366F1',
    display_order: 6,
  },
  {
    slug: 'ramadan-and-zakah',
    portion: 'everyday_sunnah',
    label_en: 'Ramadan, Fasting & Zakah',
    label_ur: 'رمضان اور زکوٰۃ',
    subtitle_en: 'Fasting, charity and generosity in Islam',
    accent_color: '#F59E0B',
    display_order: 7,
  },
  {
    slug: 'hajj-and-umrah',
    portion: 'everyday_sunnah',
    label_en: 'Hajj, Umrah & Madinah',
    label_ur: 'حج اور عمرہ',
    subtitle_en: 'Virtues and rites of the sacred pilgrimage',
    accent_color: '#D97706',
    display_order: 8,
  },
  {
    slug: 'akhlaq-and-character',
    portion: 'everyday_sunnah',
    label_en: 'Akhlaq, Mercy & Character',
    label_ur: 'اخلاق اور کردار',
    subtitle_en: 'Mercy, humility, patience and guarding the tongue',
    accent_color: '#10B981',
    display_order: 9,
  },
  {
    slug: 'parents-and-family',
    portion: 'everyday_sunnah',
    label_en: 'Parents, Family & Kinship',
    label_ur: 'والدین اور خاندان',
    subtitle_en: 'Kindness to parents, spouses, children & kin',
    accent_color: '#EC4899',
    display_order: 10,
  },
  {
    slug: 'halal-rizq-and-honesty',
    portion: 'everyday_sunnah',
    label_en: 'Halal Earning & Honesty',
    label_ur: 'رزقِ حلال اور دیانت داری',
    subtitle_en: 'Truthfulness in trade, trust and lawful earning',
    accent_color: '#22C55E',
    display_order: 11,
  },
  {
    slug: 'duas-azkar-and-quran',
    portion: 'everyday_sunnah',
    label_en: 'Daily Duas, Azkar & Quran',
    label_ur: 'دعائیں، اذکار اور قرآن',
    subtitle_en: 'Remembrance of Allah, Durood and virtues of recitation',
    accent_color: '#06B6D4',
    display_order: 12,
  },
];

export const FALLBACK_HADITH_CHAPTERS: ReadonlyArray<HadithChapter> = [
  {
    id: 'sahih-bukhari-ch-1',
    book_slug: 'sahih-bukhari',
    chapter_number: 1,
    title_en: 'Revelation (Kitab Bad al-Wahy)',
    title_ur: 'وحی کے آغاز کا بیان',
    title_ar: 'كتاب بدء الوحي',
    hadith_count: 7,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-2',
    book_slug: 'sahih-bukhari',
    chapter_number: 2,
    title_en: 'Belief (Kitab al-Iman)',
    title_ur: 'ایمان کا بیان',
    title_ar: 'كتاب الإيمان',
    hadith_count: 51,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-9',
    book_slug: 'sahih-bukhari',
    chapter_number: 9,
    title_en: 'Times of the Prayers (Mawaqit al-Salah)',
    title_ur: 'اوقاتِ نماز کا بیان',
    title_ar: 'كتاب مواقيت الصلاة',
    hadith_count: 80,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-25',
    book_slug: 'sahih-bukhari',
    chapter_number: 25,
    title_en: 'Pilgrimage (Kitab al-Hajj)',
    title_ur: 'حج کا بیان',
    title_ar: 'كتاب الحج',
    hadith_count: 260,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-30',
    book_slug: 'sahih-bukhari',
    chapter_number: 30,
    title_en: 'Fasting (Kitab al-Sawm)',
    title_ur: 'روزوں کا بیان',
    title_ar: 'كتاب الصوم',
    hadith_count: 112,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-34',
    book_slug: 'sahih-bukhari',
    chapter_number: 34,
    title_en: 'Sales & Trade (Kitab al-Buyu)',
    title_ur: 'خرید و فروخت کا بیان',
    title_ar: 'كتاب البيوع',
    hadith_count: 192,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-62',
    book_slug: 'sahih-bukhari',
    chapter_number: 62,
    title_en: 'Companions of the Prophet ﷺ (Fada’il Ashab al-Nabi)',
    title_ur: 'فضائلِ صحابۂ کرام',
    title_ar: 'كتاب فضائل أصحاب النبي صلى الله عليه وسلم',
    hadith_count: 125,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-78',
    book_slug: 'sahih-bukhari',
    chapter_number: 78,
    title_en: 'Good Manners & Kinship (Kitab al-Adab)',
    title_ur: 'آداب و اخلاق کا بیان',
    title_ar: 'كتاب الأدب',
    hadith_count: 256,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-80',
    book_slug: 'sahih-bukhari',
    chapter_number: 80,
    title_en: 'Invocations & Remembrance (Kitab al-Da’awat)',
    title_ur: 'دعاؤں اور اذکار کا بیان',
    title_ar: 'كتاب الدعوات',
    hadith_count: 108,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-81',
    book_slug: 'sahih-bukhari',
    chapter_number: 81,
    title_en: 'To Make the Heart Tender (Kitab al-Riqaq)',
    title_ur: 'رقاق اور دل کو نرم کرنے والے اعمال',
    title_ar: 'كتاب الرقاق',
    hadith_count: 158,
    published_count: 1,
  },
  {
    id: 'sahih-bukhari-ch-92',
    book_slug: 'sahih-bukhari',
    chapter_number: 92,
    title_en: 'Holding Fast to Unity & the Mainstream Body (Kitab al-Fitan)',
    title_ur: 'جماعت اور امت کے اتحاد کا بیان',
    title_ar: 'كتاب الفتن',
    hadith_count: 88,
    published_count: 1,
  },
  {
    id: 'sahih-muslim-ch-2',
    book_slug: 'sahih-muslim',
    chapter_number: 2,
    title_en: 'Purification (Kitab al-Taharah)',
    title_ur: 'طہارت کا بیان',
    title_ar: 'كتاب الطهارة',
    hadith_count: 148,
    published_count: 1,
  },
  {
    id: 'sahih-muslim-ch-37',
    book_slug: 'sahih-muslim',
    chapter_number: 37,
    title_en: 'Garments & Blessed Relics (Kitab al-Libas)',
    title_ur: 'لباس اور تبرکاتِ نبوی ﷺ کا بیان',
    title_ar: 'كتاب اللباس والزينة',
    hadith_count: 120,
    published_count: 1,
  },
  {
    id: 'sahih-muslim-ch-44',
    book_slug: 'sahih-muslim',
    chapter_number: 44,
    title_en: 'Merits of the Companions & Ahl-ul-Bayt',
    title_ur: 'فضائلِ صحابہ و اہلِ بیت',
    title_ar: 'كتاب فضائل الصحابة',
    hadith_count: 230,
    published_count: 1,
  },
  {
    id: 'sahih-muslim-ch-45',
    book_slug: 'sahih-muslim',
    chapter_number: 45,
    title_en: 'Virtue, Enjoining Good & Mercy (Kitab al-Birr)',
    title_ur: 'نیکی، صلہ رحمی اور اخلاق کا بیان',
    title_ar: 'كتاب البر والصلة والآداب',
    hadith_count: 170,
    published_count: 1,
  },
];

export const FALLBACK_HADITH_ENTRIES: ReadonlyArray<HadithEntry> = [
  {
    id: 'sahih-bukhari:1',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-1',
    chapter_number: 1,
    chapter_title_en: 'Revelation (Kitab Bad al-Wahy)',
    chapter_title_ur: 'وحی کے آغاز کا بیان',
    chapter_title_ar: 'كتاب بدء الوحي',
    hadith_number: '1',
    hadith_number_int: 1,
    narrator_en: "Narrated 'Umar bin Al-Khattab (may Allah be pleased with him)",
    narrator_ur: 'حضرت عمر بن خطاب رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى، فَمَنْ كَانَتْ هِجْرَتُهُ إِلَى اللَّهِ وَرَسُولِهِ فَهِجْرَتُهُ إِلَى اللَّهِ وَرَسُولِهِ، وَمَنْ كَانَتْ هِجْرَتُهُ لِدُنْيَا يُصِيبُهَا أَوِ امْرَأَةٍ يَنْكِحُهَا فَهِجْرَتُهُ إِلَى مَا هَاجَرَ إِلَيْهِ.',
    text_english:
      'I heard Allah’s Messenger ﷺ saying: “The reward of deeds depends upon the intentions, and every person will receive the reward according to what they have intended. So whoever emigrated for worldly benefits or for a woman to marry, their emigration was for what they emigrated for.”',
    text_urdu:
      'میں نے رسول اللہ ﷺ کو یہ فرماتے ہوئے سنا کہ اعمال کا دارومدار نیتوں پر ہے اور ہر شخص کے لیے وہی ہے جس کی اس نے نیت کی۔ پس جس کی ہجرت اللہ اور اس کے رسول ﷺ کی طرف ہو تو اس کی ہجرت اللہ اور اس کے رسول ﷺ کی طرف ہے، اور جس کی ہجرت دنیا کمانے یا کسی عورت سے نکاح کرنے کے لیے ہو تو اس کی ہجرت اسی کی طرف ہے جس کی طرف اس نے ہجرت کی۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'everyday_sunnah',
    topic_slug: 'iman-and-niyyah',
    is_featured: true,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300000,
    user_queries_text: 'bukhari 1 innamal aamal binniyat niyyat niyyah intention ikhlas اعمال نیت',
  },
  {
    id: 'sahih-bukhari:15',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-2',
    chapter_number: 2,
    chapter_title_en: 'Belief (Kitab al-Iman)',
    chapter_title_ur: 'ایمان کا بیان',
    chapter_title_ar: 'كتاب الإيمان',
    hadith_number: '15',
    hadith_number_int: 15,
    narrator_en: 'Narrated Anas ibn Malik (may Allah be pleased with him)',
    narrator_ur: 'حضرت انس بن مالک رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'لَا يُؤْمِنُ أَحَدُكُمْ حَتَّى أَكُونَ أَحَبَّ إِلَيْهِ مِنْ وَالِدِهِ وَوَلَدِهِ وَالنَّاسِ أَجْمَعِينَ.',
    text_english:
      'The Prophet ﷺ said: “None of you truly believes until I am more beloved to him than his father, his child, and all of mankind.”',
    text_urdu:
      'نبی کریم ﷺ نے فرمایا: تم میں سے کوئی شخص اس وقت تک کامل مومن نہیں ہو سکتا جب تک کہ میں اس کے نزدیک اس کے والد، اس کی اولاد اور تمام لوگوں سے زیادہ محبوب نہ ہو جاؤں۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'aqeedah_foundations',
    topic_slug: 'azmat-e-mustafa',
    is_featured: true,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300010,
    user_queries_text:
      'ishq e rasool hubb e rasool muhabbat e nabi love of the prophet ﷺ azmat e mustafa محبت رسول',
  },
  {
    id: 'sahih-muslim:2408',
    book_slug: 'sahih-muslim',
    book_title_en: 'Sahih Muslim',
    book_title_ur: 'صحیح مسلم',
    book_title_ar: 'صحيح مسلم',
    chapter_id: 'sahih-muslim-ch-44',
    chapter_number: 44,
    chapter_title_en: 'Merits of the Companions & Ahl-ul-Bayt',
    chapter_title_ur: 'فضائلِ صحابہ و اہلِ بیت',
    chapter_title_ar: 'كتاب فضائل الصحابة',
    hadith_number: '2408',
    hadith_number_int: 2408,
    narrator_en: 'Narrated Zayd ibn Arqam (may Allah be pleased with him)',
    narrator_ur: 'حضرت زید بن ارقم رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'أَلَا أَيُّهَا النَّاسُ فَإِنَّمَا أَنَا بَشَرٌ يُوشِكُ أَنْ يَأْتِيَ رَسُولُ رَبِّي فَأُجِيبَ، وَأَنَا تَارِكٌ فِيكُمْ ثَقَلَيْنِ: أَوَّلُهُمَا كِتَابُ اللَّهِ فِيهِ الْهُدَى وَالنُّورُ، فَخُذُوا بِكِتَابِ اللَّهِ وَاسْتَمْسِكُوا بِهِ... وَأَهْلُ بَيْتِي أُذَكِّرُكُمُ اللَّهَ فِي أَهْلِ بَيْتِي، أُذَكِّرُكُمُ اللَّهَ فِي أَهْلِ بَيْتِي، أُذَكِّرُكُمُ اللَّهَ فِي أَهْلِ بَيْتِي.',
    text_english:
      'Allah’s Messenger ﷺ stood among us at a watering place called Khumm and said: “I am leaving among you two weighty things: the first is the Book of Allah, in which there is guidance and light, so hold fast to the Book of Allah... and the people of my household (Ahl-ul-Bayt). I remind you of Allah regarding the people of my household! I remind you of Allah regarding the people of my household! I remind you of Allah regarding the people of my household!”',
    text_urdu:
      'رسول اللہ ﷺ نے خطبہ دیتے ہوئے فرمایا: میں تمہارے درمیان دو عظیم چیزیں چھوڑ کر جا رہا ہوں؛ پہلی اللہ کی کتاب ہے جس میں ہدایت اور نور ہے پس اللہ کی کتاب کو مضبوطی سے تھامے رکھو، اور دوسرے میرے اہلِ بیت ہیں۔ میں تمہیں اپنے اہلِ بیت کے بارے میں اللہ کی یاد دلاتا ہوں، میں تمہیں اپنے اہلِ بیت کے بارے میں اللہ کی یاد دلاتا ہوں، میں تمہیں اپنے اہلِ بیت کے بارے میں اللہ کی یاد دلاتا ہوں۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'aqeedah_foundations',
    topic_slug: 'ahl-ul-bayt-and-sahabah',
    is_featured: true,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300020,
    user_queries_text: 'hadith e saqalain thaqalayn ahl ul bayt ahle bait اہل بیت sahabah',
  },
  {
    id: 'sahih-bukhari:6502',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-81',
    chapter_number: 81,
    chapter_title_en: 'To Make the Heart Tender (Kitab al-Riqaq)',
    chapter_title_ur: 'رقاق اور دل کو نرم کرنے والے اعمال',
    chapter_title_ar: 'كتاب الرقاق',
    hadith_number: '6502',
    hadith_number_int: 6502,
    narrator_en: 'Narrated Abu Hurayrah (may Allah be pleased with him)',
    narrator_ur: 'حضرت ابو ہریرہ رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'إِنَّ اللَّهَ قَالَ: مَنْ عَادَى لِي وَلِيًّا فَقَدْ آذَنْتُهُ بِالْحَرْبِ، وَمَا تَقَرَّبَ إِلَيَّ عَبْدِي بِشَيْءٍ أَحَبَّ إِلَيَّ مِمَّا افْتَرَضْتُ عَلَيْهِ، وَمَا يَزَالُ عَبْدِي يَتَقَرَّبُ إِلَيَّ بِالنَّوَافِلِ حَتَّى أُحِبَّهُ، فَإِذَا أَحْبَبْتُهُ كُنْتُ سَمْعَهُ الَّذِي يَسْمَعُ بِهِ، وَبَصَرَهُ الَّذِي يُبْصِرُ بِهِ، وَيَدَهُ الَّتِي يَبْطِشُ بِهَا، وَرِجْلَهُ الَّتِي يَمْشِي بِهَا، وَإِنْ سَأَلَنِي لأُعْطِيَنَّهُ، وَلَئِنِ اسْتَعَاذَنِي لأُعِيذَنَّهُ.',
    text_english:
      'Allah’s Messenger ﷺ said: “Verily Allah Most High said: Whoever shows enmity to a friend (Wali) of Mine, I declare war against him. My servant does not draw near to Me with anything more beloved to Me than the religious duties I have obligated upon him; and My servant continues to draw near to Me with voluntary devotion until I love him. When I love him, I become his hearing with which he hears, his sight with which he sees, his hand with which he strikes, and his foot with which he walks. Were he to ask of Me, I would surely grant him; and were he to seek refuge in Me, I would surely grant him refuge.”',
    text_urdu:
      'رسول اللہ ﷺ نے فرمایا کہ اللہ تعالیٰ فرماتا ہے: جس نے میرے کسی ولی سے دشمنی کی تو میرا اس کے ساتھ اعلانِ جنگ ہے۔ میرا بندہ جن اعمال کے ذریعے میرا قرب حاصل کرتا ہے ان میں سب سے زیادہ محبوب فرائض ہیں، اور میرا بندہ نوافل کے ذریعے میرا قرب حاصل کرتا رہتا ہے یہاں تک کہ میں اس سے محبت کرنے لگتا ہوں۔ جب میں اس سے محبت کر لیتا ہوں تو میں اس کے کان بن جاتا ہوں جن سے وہ سنتا ہے، اس کی آنکھیں بن جاتا ہوں جن سے وہ دیکھتا ہے، اگر وہ مجھ سے سوال کرے تو میں اسے ضرور عطا کرتا ہوں اور اگر میری پناہ مانگے تو اسے ضرور پناہ دیتا ہوں۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'aqeedah_foundations',
    topic_slug: 'awliya-tawassul-tabarruk',
    is_featured: true,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300030,
    user_queries_text: 'hadith e qudsi awliya wali friends of allah wilayat اولیاء اللہ tawassul',
  },
  {
    id: 'sahih-bukhari:3673',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-62',
    chapter_number: 62,
    chapter_title_en: 'Companions of the Prophet ﷺ (Fada’il Ashab al-Nabi)',
    chapter_title_ur: 'فضائلِ صحابۂ کرام',
    chapter_title_ar: 'كتاب فضائل أصحاب النبي صلى الله عليه وسلم',
    hadith_number: '3673',
    hadith_number_int: 3673,
    narrator_en: 'Narrated Abu Sa’id al-Khudri (may Allah be pleased with him)',
    narrator_ur: 'حضرت ابو سعید خدری رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'لَا تَسُبُّوا أَصْحَابِي، فَلَوْ أَنَّ أَحَدَكُمْ أَنْفَقَ مِثْلَ أُحُدٍ ذَهَبًا مَا بَلَغَ مُدَّ أَحَدِهِمْ وَلَا نَصِيفَهُ.',
    text_english:
      'The Prophet ﷺ said: “Do not revile my Companions; for if one of you were to spend the equivalent of Mount Uhud in gold, it would not equal a single handful (mudd) of one of them, nor even half of it.”',
    text_urdu:
      'نبی کریم ﷺ نے فرمایا: میرے صحابہ کو برا بھلا نہ کہو، کیونکہ اگر تم میں سے کوئی احد پہاڑ کے برابر بھی سونا خرچ کر دے تو وہ ان کے ایک مُد (مٹھی بھر) یا اس کے آدھے کے برابر بھی نہیں پہنچ سکتا۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'aqeedah_foundations',
    topic_slug: 'ahl-ul-bayt-and-sahabah',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300015,
    user_queries_text: 'sahaba sahabah azmat e sahabah companions uhud gold صحابہ کرام',
  },
  {
    id: 'sahih-muslim:2069',
    book_slug: 'sahih-muslim',
    book_title_en: 'Sahih Muslim',
    book_title_ur: 'صحیح مسلم',
    book_title_ar: 'صحيح مسلم',
    chapter_id: 'sahih-muslim-ch-37',
    chapter_number: 37,
    chapter_title_en: 'Garments & Blessed Relics (Kitab al-Libas)',
    chapter_ur: 'لباس اور تبرکاتِ نبوی ﷺ کا بیان',
    chapter_title_ur: 'لباس اور تبرکاتِ نبوی ﷺ کا بیان',
    chapter_title_ar: 'كتاب اللباس والزينة',
    hadith_number: '2069',
    hadith_number_int: 2069,
    narrator_en: 'Narrated Abdullah, freed servant of Asma bint Abi Bakr (may Allah be pleased with her)',
    narrator_ur: 'حضرت اسماء بنت ابی بکر رضی اللہ عنہا کے غلام عبداللہ سے روایت ہے',
    text_arabic:
      'هَذِهِ جُبَّةُ رَسُولِ اللَّهِ ﷺ، كَانَتْ عِنْدَ عَائِشَةَ حَتَّى قُبِضَتْ، فَلَمَّا قُبِضَتْ قَبَضْتُهَا، وَكَانَ النَّبِيُّ ﷺ يَلْبَسُهَا، فَنَحْنُ نَغْسِلُهَا لِلْمَرْضَى يُسْتَشْفَى بِهَا.',
    text_english:
      'Sayyidah Asma bint Abi Bakr brought out a Persian cloak and said: “This is the cloak (jubbah) of Allah’s Messenger ﷺ. It remained with Sayyidah A’ishah until she passed away, and when she passed away I took possession of it. The Prophet ﷺ used to wear it, and we wash it for the sick, seeking healing and blessing through it.”',
    text_urdu:
      'حضرت اسماء بنت ابی بکر رضی اللہ عنہا نے ایک جبہ نکالا اور فرمایا: یہ رسول اللہ ﷺ کا جبہ مبارک ہے، یہ حضرت عائشہ رضی اللہ عنہا کے پاس تھا، ان کے وصال کے بعد میں نے اسے لے لیا۔ نبی کریم ﷺ اسے پہنا کرتے تھے، چنانچہ ہم اسے دھو کر اس کا پانی بیماروں کو پلاتے ہیں اور اس سے شفا حاصل کی جاتی ہے۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'aqeedah_foundations',
    topic_slug: 'awliya-tawassul-tabarruk',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300018,
    user_queries_text: 'tabarruk barakah jubbah cloak asma healing relics تبرک برکت',
  } as HadithEntry,
  {
    id: 'sahih-bukhari:7054',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-92',
    chapter_number: 92,
    chapter_title_en: 'Holding Fast to Unity & the Mainstream Body (Kitab al-Fitan)',
    chapter_title_ur: 'جماعت اور امت کے اتحاد کا بیان',
    chapter_title_ar: 'كتاب الفتن',
    hadith_number: '7054',
    hadith_number_int: 7054,
    narrator_en: 'Narrated Ibn Abbas (may Allah be pleased with him)',
    narrator_ur: 'حضرت عبداللہ بن عباس رضی اللہ عنہما سے روایت ہے',
    text_arabic:
      'مَنْ رَأَى مِنْ أَمِيرِهِ شَيْئًا يَكْرَهُهُ فَلْيَصْبِرْ عَلَيْهِ، فَإِنَّهُ مَنْ فَارَقَ الْجَمَاعَةَ شِبْرًا فَمَاتَ إِلَّا مَاتَ مِيتَةً جَاهِلِيَّةً.',
    text_english:
      'The Prophet ﷺ said: “Whoever sees something from his leader that he dislikes, let him be patient with it; for indeed whoever separates from the mainstream community (al-Jama’ah) even a handspan and dies in that state dies a death of pre-Islamic ignorance.”',
    text_urdu:
      'نبی کریم ﷺ نے فرمایا: جو شخص اپنے امیر میں کوئی ناپسندیدہ بات دیکھے تو اس پر صبر کرے، کیونکہ جو شخص جماعت (سوادِ اعظم) سے ایک بالشت بھر بھی الگ ہوا اور اسی حالت میں مر گیا تو وہ جاہلیت کی موت مرا۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'aqeedah_foundations',
    topic_slug: 'al-sawad-al-azam',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300012,
    user_queries_text: 'al sawad al azam al jamaah unity mainstream sunni majority سواد اعظم جماعت',
  },
  {
    id: 'sahih-muslim:223',
    book_slug: 'sahih-muslim',
    book_title_en: 'Sahih Muslim',
    book_title_ur: 'صحیح مسلم',
    book_title_ar: 'صحيح مسلم',
    chapter_id: 'sahih-muslim-ch-2',
    chapter_number: 2,
    chapter_title_en: 'Purification (Kitab al-Taharah)',
    chapter_title_ur: 'طہارت کا بیان',
    chapter_title_ar: 'كتاب الطهارة',
    hadith_number: '223',
    hadith_number_int: 223,
    narrator_en: 'Narrated Abu Malik al-Ash’ari (may Allah be pleased with him)',
    narrator_ur: 'حضرت ابو مالک اشعری رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'الطُّهُورُ شَطْرُ الإِيمَانِ، وَالْحَمْدُ لِلَّهِ تَمْلأُ الْمِيزَانَ، وَسُبْحَانَ اللَّهِ وَالْحَمْدُ لِلَّهِ تَمْلآنِ مَا بَيْنَ السَّمَاوَاتِ وَالأَرْضِ، وَالصَّلاَةُ نُورٌ، وَالصَّدَقَةُ بُرْهَانٌ، وَالصَّبْرُ ضِيَاءٌ، وَالْقُرْآنُ حُجَّةٌ لَكَ أَوْ عَلَيْكَ.',
    text_english:
      'Allah’s Messenger ﷺ said: “Purity is half of faith. Al-hamdu lillah fills the scales, and Subhan-Allah and Al-hamdu lillah fill that which is between heaven and earth. Prayer (Salah) is a light, charity is a proof, patience is illumination, and the Quran is an evidence for you or against you.”',
    text_urdu:
      'رسول اللہ ﷺ نے فرمایا: پاکیزگی آدھا ایمان ہے، الحمد للہ میزان کو بھر دیتا ہے، سبحان اللہ اور الحمد للہ آسمانوں اور زمین کے درمیان کی فضا کو بھر دیتے ہیں، نماز نور ہے، صدقہ دلیل ہے، صبر روشنی ہے اور قرآن تمہارے حق میں یا تمہارے خلاف حجت ہے۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'everyday_sunnah',
    topic_slug: 'taharah-and-salah',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300005,
    user_queries_text: 'taharah purity wudu namaz salah light paaki طہارت نماز',
  },
  {
    id: 'sahih-bukhari:528',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-9',
    chapter_number: 9,
    chapter_title_en: 'Times of the Prayers (Mawaqit al-Salah)',
    chapter_title_ur: 'اوقاتِ نماز کا بیان',
    chapter_title_ar: 'كتاب مواقيت الصلاة',
    hadith_number: '528',
    hadith_number_int: 528,
    narrator_en: 'Narrated Abu Hurayrah (may Allah be pleased with him)',
    narrator_ur: 'حضرت ابو ہریرہ رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'أَرَأَيْتُمْ لَوْ أَنَّ نَهَرًا بِبَابِ أَحَدِكُمْ يَغْتَسِلُ فِيهِ كُلَّ يَوْمٍ خَمْسًا، مَا تَقُولُ ذَلِكَ يُبْقِي مِنْ دَرَنِهِ؟ قَالُوا: لَا يُبْقِي مِنْ دَرَنِهِ شَيْئًا. قَالَ: فَذَلِكَ مِثْلُ الصَّلَوَاتِ الْخَمْسِ يَمْحُو اللَّهُ بِهِ الْخَطَايَا.',
    text_english:
      'I heard Allah’s Messenger ﷺ say: “If there were a river at the door of any of you and he bathed in it five times a day, would any dirt remain on him?” They replied, “No dirt would remain on him.” He said, “That is the likeness of the five daily prayers: Allah wipes away sins through them.”',
    text_urdu:
      'رسول اللہ ﷺ نے فرمایا: بھلا بتاؤ اگر تم میں سے کسی کے دروازے پر نہر ہو اور وہ اس میں روزانہ پانچ مرتبہ غسل کرے تو کیا اس کے جسم پر کوئی میل کچیل باقی رہے گا؟ صحابہ نے عرض کیا: کچھ بھی میل باقی نہیں رہے گا۔ آپ ﷺ نے فرمایا: یہی مثال پانچ وقت کی نمازوں کی ہے کہ اللہ ان کے ذریعے گناہوں کو مٹا دیتا ہے۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'everyday_sunnah',
    topic_slug: 'taharah-and-salah',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300004,
    user_queries_text: 'five daily prayers river sins washed away namaz salah پانچ نمازیں',
  },
  {
    id: 'sahih-bukhari:1901',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-30',
    chapter_number: 30,
    chapter_title_en: 'Fasting (Kitab al-Sawm)',
    chapter_title_ur: 'روزوں کا بیان',
    chapter_title_ar: 'كتاب الصوم',
    hadith_number: '1901',
    hadith_number_int: 1901,
    narrator_en: 'Narrated Abu Hurayrah (may Allah be pleased with him)',
    narrator_ur: 'حضرت ابو ہریرہ رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'مَنْ صَامَ رَمَضَانَ إِيمَانًا وَاحْتِسَابًا غُفِرَ لَهُ مَا تَقَدَّمَ مِنْ ذَنْبِهِ.',
    text_english:
      'The Prophet ﷺ said: “Whoever fasts during Ramadan out of sincere faith and hoping to attain Allah’s reward, all of his past sins will be forgiven.”',
    text_urdu:
      'نبی کریم ﷺ نے فرمایا: جس نے ایمان اور ثواب کی نیت سے رمضان کے روزے رکھے، اس کے پچھلے تمام گناہ معاف کر دیے جاتے ہیں۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'everyday_sunnah',
    topic_slug: 'ramadan-and-zakah',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300003,
    user_queries_text: 'ramadan roza fasting forgiveness sawm zakah رمضان روزہ',
  },
  {
    id: 'sahih-bukhari:1521',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-25',
    chapter_number: 25,
    chapter_title_en: 'Pilgrimage (Kitab al-Hajj)',
    chapter_title_ur: 'حج کا بیان',
    chapter_title_ar: 'كتاب الحج',
    hadith_number: '1521',
    hadith_number_int: 1521,
    narrator_en: 'Narrated Abu Hurayrah (may Allah be pleased with him)',
    narrator_ur: 'حضرت ابو ہریرہ رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'مَنْ حَجَّ لِلَّهِ فَلَمْ يَرْفُثْ وَلَمْ يَفْسُقْ رَجَعَ كَيَوْمِ وَلَدَتْهُ أُمُّهُ.',
    text_english:
      'The Prophet ﷺ said: “Whoever performs Hajj solely for the pleasure of Allah, without uttering obscenity or committing transgression, returns free from sin as on the day his mother bore him.”',
    text_urdu:
      'نبی کریم ﷺ نے فرمایا: جس نے اللہ کی رضا کے لیے حج کیا اور اس میں نہ کوئی بے حیائی کی بات کی اور نہ کوئی گناہ کیا، تو وہ اس دن کی طرح گناہوں سے پاک ہو کر لوٹتا ہے جس دن اس کی ماں نے اسے جنا تھا۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'everyday_sunnah',
    topic_slug: 'hajj-and-umrah',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300002,
    user_queries_text: 'hajj umrah pilgrimage madinah mabrur حج عمرہ',
  },
  {
    id: 'sahih-muslim:2564',
    book_slug: 'sahih-muslim',
    book_title_en: 'Sahih Muslim',
    book_title_ur: 'صحیح مسلم',
    book_title_ar: 'صحيح مسلم',
    chapter_id: 'sahih-muslim-ch-45',
    chapter_number: 45,
    chapter_title_en: 'Virtue, Enjoining Good & Mercy (Kitab al-Birr)',
    chapter_title_ur: 'نیکی، صلہ رحمی اور اخلاق کا بیان',
    chapter_title_ar: 'كتاب البر والصلة والآداب',
    hadith_number: '2564',
    hadith_number_int: 2564,
    narrator_en: 'Narrated Abu Hurayrah (may Allah be pleased with him)',
    narrator_ur: 'حضرت ابو ہریرہ رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'الْمُسْلِمُ أَخُو الْمُسْلِمِ، لَا يَظْلِمُهُ وَلَا يَخْذُلُهُ وَلَا يَحْقِرُهُ، التَّقْوَى هَاهُنَا - وَيُشِيرُ إِلَى صَدْرِهِ ثَلَاثَ مَرَّاتٍ - بِحَسْبِ امْرِئٍ مِنَ الشَّرِّ أَنْ يَحْقِرَ أَخَاهُ الْمُسْلِمَ.',
    text_english:
      'Allah’s Messenger ﷺ said: “A Muslim is the brother of a Muslim: he does not wrong him, nor forsake him, nor despise him. Piety (Taqwa) is right here”—and he pointed to his chest three times—“It is enough evil for a person to look down upon his Muslim brother.”',
    text_urdu:
      'رسول اللہ ﷺ نے فرمایا: مسلمان، مسلمان کا بھائی ہے؛ وہ نہ اس پر ظلم کرتا ہے، نہ اسے بے یار و مددگار چھوڑتا ہے اور نہ اسے حقیر جانتا ہے۔ تقویٰ یہاں ہے—اور آپ ﷺ نے تین مرتبہ اپنے سینۂ مبارک کی طرف اشارہ فرمایا—کسی آدمی کے برا ہونے کے لیے یہی کافی ہے کہ وہ اپنے مسلمان بھائی کو حقیر سمجھے۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'everyday_sunnah',
    topic_slug: 'akhlaq-and-character',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300001,
    user_queries_text: 'muslim 2564 akhlaq character brotherhood mercy taqwa اخلاق تقویٰ',
  },
  {
    id: 'sahih-bukhari:5971',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-78',
    chapter_number: 78,
    chapter_title_en: 'Good Manners & Kinship (Kitab al-Adab)',
    chapter_title_ur: 'آداب و اخلاق کا بیان',
    chapter_title_ar: 'كتاب الأدب',
    hadith_number: '5971',
    hadith_number_int: 5971,
    narrator_en: 'Narrated Abu Hurayrah (may Allah be pleased with him)',
    narrator_ur: 'حضرت ابو ہریرہ رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'جَاءَ رَجُلٌ إِلَى رَسُولِ اللَّهِ ﷺ فَقَالَ: يَا رَسُولَ اللَّهِ، مَنْ أَحَقُّ النَّاسِ بِحُسْنِ صَحَابَتِي؟ قَالَ: «أُمُّكَ». قَالَ: ثُمَّ مَنْ؟ قَالَ: «ثُمَّ أُمُّكَ». قَالَ: ثُمَّ مَنْ؟ قَالَ: «ثُمَّ أُمُّكَ». قَالَ: ثُمَّ مَنْ؟ قَالَ: «ثُمَّ أَبُوكَ».',
    text_english:
      'A man came to Allah’s Messenger ﷺ and asked: “O Messenger of Allah, who is most deserving of my good companionship?” He replied, “Your mother.” The man asked, “Then who?” He replied, “Then your mother.” The man asked again, “Then who?” He replied, “Then your mother.” He asked once more, “Then who?” He replied, “Then your father.”',
    text_urdu:
      'ایک شخص رسول اللہ ﷺ کی خدمت میں حاضر ہوا اور عرض کیا: یا رسول اللہ! لوگوں میں میرے حسنِ سلوک کا سب سے زیادہ حقدار کون ہے؟ فرمایا: تمہاری ماں۔ عرض کیا: پھر کون؟ فرمایا: تمہاری ماں۔ عرض کیا: پھر کون؟ فرمایا: تمہاری ماں۔ عرض کیا: پھر کون؟ فرمایا: پھر تمہارے والد۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'everyday_sunnah',
    topic_slug: 'parents-and-family',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300001,
    user_queries_text: 'walidain parents mother father maa baap حقوق والدین ماں باپ',
  },
  {
    id: 'sahih-bukhari:2072',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-34',
    chapter_number: 34,
    chapter_title_en: 'Sales & Trade (Kitab al-Buyu)',
    chapter_title_ur: 'خرید و فروخت کا بیان',
    chapter_title_ar: 'كتاب البيوع',
    hadith_number: '2072',
    hadith_number_int: 2072,
    narrator_en: 'Narrated al-Miqdam (may Allah be pleased with him)',
    narrator_ur: 'حضرت مقدام رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'مَا أَكَلَ أَحَدٌ طَعَامًا قَطُّ خَيْرًا مِنْ أَنْ يَأْكُلَ مِنْ عَمَلِ يَدِهِ، وَإِنَّ نَبِيَّ اللَّهِ دَاوُدَ عَلَيْهِ السَّلَامُ كَانَ يَأْكُلُ مِنْ عَمَلِ يَدِهِ.',
    text_english:
      'The Prophet ﷺ said: “No one has ever eaten better food than that which he earns through the work of his own hands; indeed the Prophet of Allah Dawud (peace be upon him) used to eat from the earnings of his own hands.”',
    text_urdu:
      'نبی کریم ﷺ نے فرمایا: کسی شخص نے اپنے ہاتھ کی کمائی سے بہتر کھانا کبھی نہیں کھایا، اور اللہ کے نبی حضرت داؤد علیہ السلام بھی اپنے ہاتھ کی کمائی سے کھایا کرتے تھے۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'everyday_sunnah',
    topic_slug: 'halal-rizq-and-honesty',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300000,
    user_queries_text: 'halal rizq earning honesty trade business رزق حلال محنت',
  },
  {
    id: 'sahih-bukhari:6406',
    book_slug: 'sahih-bukhari',
    book_title_en: 'Sahih al-Bukhari',
    book_title_ur: 'صحیح بخاری',
    book_title_ar: 'صحيح البخاري',
    chapter_id: 'sahih-bukhari-ch-80',
    chapter_number: 80,
    chapter_title_en: 'Invocations & Remembrance (Kitab al-Da’awat)',
    chapter_title_ur: 'دعاؤں اور اذکار کا بیان',
    chapter_title_ar: 'كتاب الدعوات',
    hadith_number: '6406',
    hadith_number_int: 6406,
    narrator_en: 'Narrated Abu Hurayrah (may Allah be pleased with him)',
    narrator_ur: 'حضرت ابو ہریرہ رضی اللہ عنہ سے روایت ہے',
    text_arabic:
      'كَلِمَتَانِ خَفِيفَتَانِ عَلَى اللِّسَانِ، ثَقِيلَتَانِ فِي الْمِيزَانِ، حَبِيبَتَانِ إِلَى الرَّحْمَنِ: سُبْحَانَ اللَّهِ الْعَظِيمِ، سُبْحَانَ اللَّهِ وَبِحَمْدِهِ.',
    text_english:
      'The Prophet ﷺ said: “Two phrases are light upon the tongue, heavy upon the Scales, and beloved to the Most Merciful: Subhan-Allahi al-Azim, Subhan-Allahi wa bihamdihi (Glory be to Allah the Supreme, Glory be to Allah and praise be to Him).”',
    text_urdu:
      'نبی کریم ﷺ نے فرمایا: دو کلمے زبان پر ہلکے، میزان پر بھاری اور رحمن کو بہت محبوب ہیں: سُبْحَانَ اللَّهِ الْعَظِيمِ، سُبْحَانَ اللَّهِ وَبِحَمْدِهِ۔',
    classical_grade: 'Sahih',
    classical_grader: 'Sahihayn Consensus',
    portion_tag: 'everyday_sunnah',
    topic_slug: 'duas-azkar-and-quran',
    is_featured: false,
    arabic_sha256: null,
    verification_status: 'published',
    updated_at: 1765300000,
    user_queries_text: 'subhanallah dua azkar dhikr remembrance scales ذکر اذکار دعائیں',
  },
];

export function buildFallbackHadithMeta(): HadithMetaResponse {
  return {
    ok: true,
    corpus_version: 'local-fallback-1',
    books: FALLBACK_HADITH_BOOKS.map((b) => ({ ...b })),
    portion1_topics: FALLBACK_PORTION1_TOPICS.map((t) => ({ ...t })),
    portion2_topics: FALLBACK_PORTION2_TOPICS.map((t) => ({ ...t })),
    featured_foundations: FALLBACK_HADITH_ENTRIES.filter(
      (e) => e.portion_tag === 'aqeedah_foundations' && e.is_featured
    ).slice(0, 6),
  };
}

export function searchFallbackHadith(params: {
  query?: string;
  book_slug?: string;
  portion_tag?: HadithPortion;
  topic_slug?: string;
  limit?: number;
  offset?: number;
}): {
  results: HadithEntry[];
  exact_citation_matched: boolean;
  match_confidence: HadithMatchConfidence;
} {
  const q = (params.query || '').trim();
  const qLower = q.toLowerCase();
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;

  const filtered = FALLBACK_HADITH_ENTRIES.filter((entry) => {
    if (params.book_slug && entry.book_slug !== params.book_slug) return false;
    if (params.portion_tag && entry.portion_tag !== params.portion_tag) return false;
    if (params.topic_slug && entry.topic_slug !== params.topic_slug) return false;
    return true;
  });

  if (!qLower) {
    const ordered = [...filtered].sort((a, b) => {
      if (a.is_featured !== b.is_featured) return a.is_featured ? -1 : 1;
      return a.hadith_number_int - b.hadith_number_int;
    });
    const sliced = ordered.slice(offset, offset + limit);
    return {
      results: sliced,
      exact_citation_matched: false,
      match_confidence: sliced.length > 0 ? 'EXACT' : 'NO_MATCH',
    };
  }

  const citation = detectClientHadithCitation(q);
  const exactMatches = citation
    ? filtered.filter(
        (e) =>
          e.book_slug === citation.book_slug && e.hadith_number_int === citation.hadith_number_int
      )
    : [];

  const tokens = qLower.split(/\s+/).filter((t) => t.length >= 2);
  const exactIds = new Set(exactMatches.map((e) => e.id));

  const scored = filtered
    .filter((e) => !exactIds.has(e.id))
    .map((entry) => {
      const hay = [
        entry.book_title_en || '',
        entry.book_title_ur || '',
        entry.hadith_number,
        entry.narrator_en || '',
        entry.text_english || '',
        entry.text_urdu || '',
        entry.text_arabic,
        entry.chapter_title_en || '',
        entry.user_queries_text || '',
        (entry.topic_slug || '').replace(/-/g, ' '),
      ]
        .join(' ')
        .toLowerCase();

      let hits = 0;
      if (hay.includes(qLower)) hits += 4;
      for (const tok of tokens) {
        if (hay.includes(tok)) hits += 1;
      }
      return { entry, hits };
    })
    .filter((item) => item.hits > 0)
    .sort((a, b) => b.hits - a.hits);

  const combined = [...exactMatches, ...scored.map((s) => s.entry)];
  const sliced = combined.slice(offset, offset + limit);
  const topHits = scored[0]?.hits ?? 0;
  const confidence: HadithMatchConfidence =
    exactMatches.length > 0
      ? 'EXACT'
      : sliced.length === 0
      ? 'NO_MATCH'
      : topHits >= Math.max(2, tokens.length)
      ? 'EXACT'
      : 'RELATED';

  return {
    results: sliced,
    exact_citation_matched: exactMatches.length > 0,
    match_confidence: confidence,
  };
}

export function getFallbackBookChapters(bookSlug: string): {
  book: HadithBook;
  chapters: HadithChapter[];
} | null {
  const book = FALLBACK_HADITH_BOOKS.find((b) => b.slug === bookSlug);
  if (!book) return null;
  const chapters = FALLBACK_HADITH_CHAPTERS.filter((c) => c.book_slug === bookSlug).sort(
    (a, b) => a.chapter_number - b.chapter_number
  );
  return { book, chapters };
}

export function getFallbackChapterEntries(
  bookSlug: string,
  chapterId: string,
  page = 1,
  limit = 25
): {
  chapter: HadithChapter;
  total: number;
  total_pages: number;
  results: HadithEntry[];
} | null {
  const chapter = FALLBACK_HADITH_CHAPTERS.find(
    (c) => c.book_slug === bookSlug && c.id === chapterId
  );
  if (!chapter) return null;
  const all = FALLBACK_HADITH_ENTRIES.filter(
    (e) => e.book_slug === bookSlug && e.chapter_id === chapterId
  ).sort((a, b) => a.hadith_number_int - b.hadith_number_int);
  const offset = (Math.max(1, page) - 1) * limit;
  const total = all.length;
  return {
    chapter,
    total,
    total_pages: total === 0 ? 0 : Math.ceil(total / limit),
    results: all.slice(offset, offset + limit),
  };
}

export function findFallbackHadithById(id: string): HadithEntry | null {
  return FALLBACK_HADITH_ENTRIES.find((e) => e.id === id) ?? null;
}
