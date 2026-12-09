/**
 * Verified Sunni Islamic Corpus Data & Normalized Search
 *
 * Strictly Ahl-us-Sunnah wal-Jama'ah classical scholarship:
 * - Quran commentary: Khazain-ul-Irfan (Sadr-ul-Afazil Mufti Naeemuddin Muradabadi)
 * - Shan-e-Nuzul: Verified classical Sunni Asbab al-Nuzul & Khazain-ul-Irfan
 * - Hadith: Sahih al-Bukhari & Sahih Muslim (classical Sunni grading only)
 * - Masail / Fiqh: Bahar-e-Shariat (Sadr-ush-Shariah Mufti Amjad Ali Azami) & Dar-ul-Ifta Ahl-e-Sunnat
 */

export interface VerifiedShanENuzulRecord {
  ayahKey: string;
  source: string;
  en: string;
  ur: string;
}

export interface VerifiedKhazainRecord {
  ayahKey: string;
  source: string;
  en: string;
  ur: string;
}

export interface VerifiedHadithItem {
  id: string;
  collection: 'bukhari' | 'muslim';
  collectionLabel: string;
  hadithNumber: number;
  bookName: string;
  grade: 'Sahih — Muttafaq Alayh' | 'Sahih (Sahih al-Bukhari)' | 'Sahih (Sahih Muslim)';
  narrator: string;
  arabic: string;
  english: string;
  urdu?: string;
}

export interface VerifiedMasalaItem {
  id: string;
  slug: string;
  topic: 'Taharah' | 'Salah' | 'Sawm' | 'Zakat' | 'Hajj' | 'Muamalat' | 'Adab';
  questionEn: string;
  questionUr: string;
  rulingEn: string;
  rulingUr: string;
  conditionsEn: string;
  bookTitle: string;
  author: string;
  volume: string;
  part: string;
  page: string;
  keywords: string[];
}

export const VERIFIED_KHAZAIN_NOTES: Record<string, VerifiedKhazainRecord> = {
  '1:1': {
    ayahKey: '1:1',
    source: 'Khazain-ul-Irfan — Mufti Naeemuddin Muradabadi',
    en: 'Beginning with the Name of Allah invokes divine blessing (barakah). "Ar-Rahman" signifies His all-encompassing mercy in this world, while "Ar-Rahim" signifies His special, eternal mercy reserved for the believers in the Hereafter.',
    ur: 'اللہ کے نام سے ابتدا کرنا برکت اور توفیق کا باعث ہے۔ "الرحمن" سے مراد وہ عظیم رحمت ہے جو دنیا میں سب کو شامل ہے اور "الرحیم" سے مراد وہ خاص دائمی رحمت ہے جو آخرت میں صرف مومنین کے لیے مخصوص ہے۔',
  },
  '1:2': {
    ayahKey: '1:2',
    source: 'Khazain-ul-Irfan — Mufti Naeemuddin Muradabadi',
    en: 'Every form of true praise ultimately returns to Allah alone, for every beauty and perfection in creation is His grant. "Rabb al-Alamin" establishes Him as the Sustainer, Owner, and Nurturer of every realm of existence.',
    ur: 'ہر قسم کی حقیقی تعریف اللہ ہی کے لیے ثابت ہے کیونکہ مخلوق میں جو بھی کمال ہے وہ اسی کا عطا کردہ ہے۔ "رب العالمین" سے مراد تمام جہانوں کا مالک، خالق اور پرورش فرمانے والا ہے۔',
  },
  '1:4': {
    ayahKey: '1:4',
    source: 'Khazain-ul-Irfan — Mufti Naeemuddin Muradabadi',
    en: 'Although Allah is Sovereign over every moment, the Day of Recompense is singled out because all worldly claims of authority vanish on that Day and every soul witnesses absolute divine justice and mercy.',
    ur: 'اگرچہ اللہ ہر زمانے کا مالک ہے لیکن روزِ جزا کی تخصیص اس لیے فرمائی گئی کہ اس دن تمام مجازی بادشاہتیں ختم ہو جائیں گی اور صرف اللہ تعالیٰ ہی کا حکم نافذ ہوگا۔',
  },
  '1:5': {
    ayahKey: '1:5',
    source: 'Khazain-ul-Irfan — Mufti Naeemuddin Muradabadi',
    en: 'Worship is exclusively for Allah, and ultimate assistance is sought from Him alone. Seeking lawful means and intercession permitted by Allah does not negate this verse, because the believer recognizes Allah as the true Bestower behind every means.',
    ur: 'عبادت صرف اللہ تعالیٰ کے لیے خاص ہے اور حقیقی مددگار بھی وہی ہے۔ شرعی اسباب اور مقبولانِ بارگاہ کے وسیلے سے مدد چاہنا اس کے خلاف نہیں کیونکہ مومن حقیقی کارساز اللہ ہی کو جانتا ہے۔',
  },
  '1:6': {
    ayahKey: '1:6',
    source: 'Khazain-ul-Irfan — Mufti Naeemuddin Muradabadi',
    en: 'For the believer already upon Islam, this supplication asks for steadfastness (istiqamah), deeper certainty, and continuous elevation upon the straight path of Ahl-us-Sunnah.',
    ur: 'مومن کے لیے ہدایت کی دعا کا مطلب دینِ حق پر استقامت، معرفت میں زیادتی اور صراطِ مستقیم پر ثابت قدمی کی التجا ہے۔',
  },
  '1:7': {
    ayahKey: '1:7',
    source: 'Khazain-ul-Irfan — Mufti Naeemuddin Muradabadi',
    en: 'Those favoured by Allah are explained in Surah An-Nisa (4:69): the Prophets, the truthful (Siddiqin), the martyrs (Shuhada), and the righteous (Salihin).',
    ur: 'جن پر اللہ نے انعام فرمایا ان کی تشریح سورۃ النساء (4:69) میں فرمائی گئی: انبیاء، صدیقین، شہداء اور صالحین۔',
  },
  '2:255': {
    ayahKey: '2:255',
    source: 'Khazain-ul-Irfan — Mufti Naeemuddin Muradabadi',
    en: 'Ayat-ul-Kursi is the greatest verse of the Noble Quran (Sahih Muslim). It affirms Allah’s absolute life, self-subsistence, freedom from slumber, complete knowledge, and that intercession (shafa‘ah) takes place solely by His divine permission.',
    ur: 'آیت الکرسی قرآنِ مجید کی سب سے عظمت والی آیت ہے (صحیح مسلم)۔ اس میں اللہ کی حیاتِ ابدی، قیومیت، کامل علم اور اذنِ الٰہی سے شفاعت کا بیان ہے۔',
  },
  '36:1': {
    ayahKey: '36:1',
    source: 'Khazain-ul-Irfan — Mufti Naeemuddin Muradabadi',
    en: 'Huruf-e-Muqatta‘at whose full reality is known to Allah and His Beloved Messenger (peace and blessings be upon him). Classical commentators including Ibn Abbas (may Allah be pleased with them) also interpret "Ya-Sin" as an honorific address to the Noble Prophet.',
    ur: 'حروفِ مقطعات میں سے ہے جن کا حقیقی علم اللہ اور اس کے حبیب ﷺ کو ہے۔ حضرت ابنِ عباس رضی اللہ عنہما سے مروی ہے کہ یہ حضور سیدِ عالم ﷺ کا لقبِ مبارک ہے۔',
  },
  '112:1': {
    ayahKey: '112:1',
    source: 'Khazain-ul-Irfan — Mufti Naeemuddin Muradabadi',
    en: 'Surah Al-Ikhlas equals one-third of the Quran in reward and establishes pure Tawhid: Allah is uniquely One in His Essence and Attributes, with no partner, equal, or likeness.',
    ur: 'سورۃ الاخلاص ثواب میں تہائی قرآن کے برابر ہے اور خالص توحید بیان کرتی ہے کہ اللہ اپنی ذات و صفات میں یکتا اور بے مثل ہے۔',
  },
};

export const VERIFIED_SHAN_E_NUZUL: Record<string, VerifiedShanENuzulRecord> = {
  '1:1': {
    ayahKey: '1:1',
    source: 'Khazain-ul-Irfan & Tafsir al-Nasafi',
    en: 'Surah Al-Fatihah was revealed in Makkah as the first complete Surah upon the prescription of Salah (and according to classical scholars such as Imam al-Nasafi, also affirmed in Madinah). It is named Umm al-Quran and As-Sab‘ al-Mathani.',
    ur: 'سورۃ الفاتحہ مکہ مکرمہ میں مکمل سورت کے طور پر نازل ہوئی جب نماز فرض ہوئی۔ اسے امّ القرآن اور السبع المثانی کہا جاتا ہے۔',
  },
  '2:144': {
    ayahKey: '2:144',
    source: 'Sahih al-Bukhari & Khazain-ul-Irfan',
    en: 'For sixteen to seventeen months after the Hijrah, the Noble Prophet (peace and blessings be upon him) prayed facing Bayt al-Maqdis while longing for the Qiblah to turn toward the Sacred Ka‘bah. Allah revealed this verse granting His Beloved’s wish.',
    ur: 'ہجرت کے بعد سولہ یا سترہ ماہ تک حضور ﷺ بیت المقدس کی طرف رخ کر کے نماز پڑھتے رہے اور دل میں کعبہ معظمہ کے قبلہ بننے کی آرزو تھی، جس پر یہ آیتِ مبارکہ نازل ہوئی۔',
  },
  '2:255': {
    ayahKey: '2:255',
    source: 'Sahih Muslim & Classical Sunni Tafsir',
    en: 'Revealed in Madinah as the supreme declaration of divine majesty. In Sahih Muslim, Ubayy ibn Ka‘b (may Allah be pleased with him) was asked by the Prophet (peace be upon him) which verse in the Book of Allah is greatest; he recited Ayat-ul-Kursi and the Prophet affirmed him.',
    ur: 'مدینہ منورہ میں نازل ہوئی۔ صحیح مسلم کی حدیث کے مطابق حضور ﷺ نے حضرت ابی بن کعب رضی اللہ عنہ سے دریافت فرمایا کہ قرآن کی سب سے عظیم آیت کون سی ہے، انہوں نے آیت الکرسی عرض کی تو حضور ﷺ نے تحسین فرمائی۔',
  },
  '93:1': {
    ayahKey: '93:1',
    source: 'Sahih al-Bukhari, Sahih Muslim & Khazain-ul-Irfan',
    en: 'When revelation paused briefly for a few days, certain Quraysh opponents claimed the Prophet had been forsaken. Allah revealed Surah Ad-Duha swearing by the morning brightness and serene night that his Lord has neither forsaken him nor been displeased.',
    ur: 'جب چند دن وحی کا سلسلہ رکا تو بعض کفار نے طعن کیا۔ اس پر اللہ تعالیٰ نے سورۃ الضحیٰ نازل فرما کر اعلان کیا کہ آپ کے رب نے آپ کو نہ چھوڑا اور نہ ناپسند فرمایا۔',
  },
  '97:1': {
    ayahKey: '97:1',
    source: 'Khazain-ul-Irfan & Al-Wahidi (Asbab al-Nuzul)',
    en: 'When the Noble Prophet (peace be upon him) mentioned a devout believer of Bani Isra’il who strove in Allah’s path for a thousand months, the Companions wished for such opportunity given their shorter lifespans. Allah granted the Ummah Laylat-ul-Qadr, better than a thousand months.',
    ur: 'جب حضور ﷺ نے بنی اسرائیل کے ایک عابد کا ذکر فرمایا جس نے ہزار ماہ عبادت و جہاد میں گزارے تو صحابہ کرام کو رشک آیا۔ اللہ تعالیٰ نے اس امت کو شبِ قدر عطا فرمائی جو ہزار مہینوں سے بہتر ہے۔',
  },
  '108:1': {
    ayahKey: '108:1',
    source: 'Sahih Muslim & Khazain-ul-Irfan',
    en: 'Revealed in Makkah when al-‘As ibn Wa’il mocked the Noble Prophet (peace be upon him) upon the passing of his infant son. Allah consoled His Beloved by granting him Al-Kawthar (abundant goodness and the river in Paradise) and declaring his adversary cut off.',
    ur: 'مکہ مکرمہ میں اس وقت نازل ہوئی جب عاص بن وائل نے حضور ﷺ کے صاحبزادے کے وصال پر طعن کیا۔ اللہ تعالیٰ نے آپ کو کوثر (خیرِ کثیر) عطا فرمانے کی بشارت دی۔',
  },
  '112:1': {
    ayahKey: '112:1',
    source: 'Jami at-Tirmidhi, Al-Wahidi & Khazain-ul-Irfan',
    en: 'Revealed when the polytheists of Makkah asked the Noble Prophet (peace and blessings be upon him) to describe the lineage of his Lord. Surah Al-Ikhlas answered with absolute clarity regarding Allah’s transcendent Oneness.',
    ur: 'جب مشرکینِ مکہ نے حضور ﷺ سے آپ کے رب کا نسب دریافت کیا تو اللہ تعالیٰ نے سورۃ الاخلاص نازل فرما کر خالص توحید بیان فرمائی۔',
  },
};

export const CURATED_SAHIHAYN_HADITHS: ReadonlyArray<VerifiedHadithItem> = [
  {
    id: 'bukhari-1',
    collection: 'bukhari',
    collectionLabel: 'Sahih al-Bukhari',
    hadithNumber: 1,
    bookName: 'Book 1 · Revelation (Bad’ al-Wahy)',
    grade: 'Sahih — Muttafaq Alayh',
    narrator: 'Sayyiduna Umar ibn al-Khattab (may Allah be pleased with him)',
    arabic:
      'إِنَّمَا الأَعْمَالُ بِالنِّيَّاتِ، وَإِنَّمَا لِكُلِّ امْرِئٍ مَا نَوَى، فَمَنْ كَانَتْ هِجْرَتُهُ إِلَى دُنْيَا يُصِيبُهَا أَوْ إِلَى امْرَأَةٍ يَنْكِحُهَا، فَهِجْرَتُهُ إِلَى مَا هَاجَرَ إِلَيْهِ',
    english:
      'Actions are judged strictly by intentions, and every person shall have only that which they intended. Whoever migrates for worldly gain or a woman to marry, their migration is for that to which they migrated.',
    urdu: 'اعمال کا دارومدار نیتوں پر ہے اور ہر شخص کے لیے وہی ہے جس کی اس نے نیت کی۔',
  },
  {
    id: 'bukhari-5027',
    collection: 'bukhari',
    collectionLabel: 'Sahih al-Bukhari',
    hadithNumber: 5027,
    bookName: 'Book 66 · Virtues of the Quran',
    grade: 'Sahih (Sahih al-Bukhari)',
    narrator: 'Sayyiduna Uthman ibn Affan (may Allah be pleased with him)',
    arabic: 'خَيْرُكُمْ مَنْ تَعَلَّمَ الْقُرْآنَ وَعَلَّمَهُ',
    english:
      'The best among you are those who learn the Quran and teach it.',
    urdu: 'تم میں سب سے بہتر وہ ہے جو قرآن سیکھے اور دوسروں کو سکھائے۔',
  },
  {
    id: 'muslim-804',
    collection: 'muslim',
    collectionLabel: 'Sahih Muslim',
    hadithNumber: 804,
    bookName: 'Book 6 · Prayer of the Travellers & Virtues of the Quran',
    grade: 'Sahih (Sahih Muslim)',
    narrator: 'Sayyiduna Abu Umamah al-Bahili (may Allah be pleased with him)',
    arabic:
      'اقْرَءُوا الْقُرْآنَ فَإِنَّهُ يَأْتِي يَوْمَ الْقِيَامَةِ شَفِيعًا لِأَصْحَابِهِ',
    english:
      'Recite the Quran, for indeed it will come on the Day of Resurrection as an intercessor for its companions.',
    urdu: 'قرآن کی تلاوت کیا کرو کیونکہ یہ قیامت کے دن اپنے پڑھنے والوں کی شفاعت کرے گا۔',
  },
  {
    id: 'muslim-2699',
    collection: 'muslim',
    collectionLabel: 'Sahih Muslim',
    hadithNumber: 2699,
    bookName: 'Book 48 · Remembrance, Supplication & Repentance',
    grade: 'Sahih (Sahih Muslim)',
    narrator: 'Sayyiduna Abu Hurayrah (may Allah be pleased with him)',
    arabic:
      'مَنْ سَلَكَ طَرِيقًا يَلْتَمِسُ فِيهِ عِلْمًا، سَهَّلَ اللَّهُ لَهُ بِهِ طَرِيقًا إِلَى الْجَنَّةِ',
    english:
      'Whoever treads a path in search of sacred knowledge, Allah makes easy for them by it a path to Paradise.',
    urdu: 'جو شخص علمِ دین کی تلاش میں کسی راستے پر چلے، اللہ تعالیٰ اس کے لیے جنت کا راستہ آسان فرما دیتا ہے۔',
  },
  {
    id: 'bukhari-13',
    collection: 'bukhari',
    collectionLabel: 'Sahih al-Bukhari',
    hadithNumber: 13,
    bookName: 'Book 2 · Belief (Kitab al-Iman)',
    grade: 'Sahih — Muttafaq Alayh',
    narrator: 'Sayyiduna Anas ibn Malik (may Allah be pleased with him)',
    arabic:
      'لَا يُؤْمِنُ أَحَدُكُمْ حَتَّى يُحِبَّ لِأَخِيهِ مَا يُحِبُّ لِنَفْسِهِ',
    english:
      'None of you truly attains complete faith until he loves for his brother what he loves for himself.',
    urdu: 'تم میں سے کوئی اس وقت تک کامل مومن نہیں ہو سکتا جب تک اپنے بھائی کے لیے وہی پسند نہ کرے جو اپنے لیے پسند کرتا ہے۔',
  },
  {
    id: 'muslim-223',
    collection: 'muslim',
    collectionLabel: 'Sahih Muslim',
    hadithNumber: 223,
    bookName: 'Book 2 · Purification (Kitab at-Taharah)',
    grade: 'Sahih (Sahih Muslim)',
    narrator: 'Sayyiduna Abu Malik al-Ash‘ari (may Allah be pleased with him)',
    arabic:
      'الطُّهُورُ شَطْرُ الْإِيمَانِ، وَالْحَمْدُ لِلَّهِ تَمْلَأُ الْمِيزَانَ',
    english:
      'Purification is half of faith, and saying Alhamdulillah fills the scale.',
    urdu: 'پاکیزگی نصف ایمان ہے اور الحمد للہ میزان کو بھر دیتا ہے۔',
  },
  {
    id: 'bukhari-6018',
    collection: 'bukhari',
    collectionLabel: 'Sahih al-Bukhari',
    hadithNumber: 6018,
    bookName: 'Book 78 · Good Manners (Kitab al-Adab)',
    grade: 'Sahih — Muttafaq Alayh',
    narrator: 'Sayyiduna Abu Hurayrah (may Allah be pleased with him)',
    arabic:
      'مَنْ كَانَ يُؤْمِنُ بِاللَّهِ وَالْيَوْمِ الآخِرِ فَلْيَقُلْ خَيْرًا أَوْ لِيَصْمُتْ',
    english:
      'Whoever believes in Allah and the Last Day should speak what is good or remain silent.',
    urdu: 'جو اللہ اور یومِ آخرت پر ایمان رکھتا ہے اسے چاہیے کہ بھلائی کی بات کہے یا خاموش رہے۔',
  },
  {
    id: 'muslim-798',
    collection: 'muslim',
    collectionLabel: 'Sahih Muslim',
    hadithNumber: 798,
    bookName: 'Book 6 · Virtues of the Quran',
    grade: 'Sahih — Muttafaq Alayh',
    narrator: 'Sayyidah Aishah (may Allah be pleased with her)',
    arabic:
      'الْمَاهِرُ بِالْقُرْآنِ مَعَ السَّفَرَةِ الْكِرَامِ الْبَرَرَةِ، وَالَّذِي يَقْرَأُ الْقُرْآنَ وَيَتَتَعْتَعُ فِيهِ وَهُوَ عَلَيْهِ شَاقٌّ لَهُ أَجْرَانِ',
    english:
      'One who is proficient in reciting the Quran is with the noble and obedient angelic scribes; and one who recites it with difficulty and stammering receives a double reward.',
    urdu: 'قرآن کا ماہر معزز اور نیک فرشتوں کے ساتھ ہوگا اور جو شخص اٹک اٹک کر مشقت سے پڑھتا ہے اس کے لیے دوہرا اجر ہے۔',
  },
];

export const VERIFIED_MASAIL_CORPUS: ReadonlyArray<VerifiedMasalaItem> = [
  {
    id: 'bs-wudu-faraid',
    slug: 'faraid-of-wudu',
    topic: 'Taharah',
    questionEn: 'What are the four obligatory (Fard) acts of Wudu in Hanafi Fiqh?',
    questionUr: 'فقہِ حنفی میں وضو کے چار فرائض کون سے ہیں؟',
    rulingEn:
      'Wudu has four Fard acts: (1) washing the entire face from the hairline to below the chin and from ear lobe to ear lobe, (2) washing both arms including the elbows, (3) wiping (masah) one-fourth of the head, and (4) washing both feet including the ankles. Leaving even a hair’s breadth dry on any washed limb invalidates Wudu.',
    rulingUr:
      'وضو کے چار فرائض ہیں: (1) پیشانی کے بالوں سے ٹھوڑی کے نیچے تک اور ایک کان کی لو سے دوسرے کان کی لو تک چہرہ دھونا، (2) کہنیوں سمیت دونوں ہاتھ دھونا، (3) چوتھائی سر کا مسح کرنا، (4) ٹخنوں سمیت دونوں پاؤں دھونا۔ اگر بال برابر جگہ بھی خشک رہ جائے تو وضو نہیں ہوگا۔',
    conditionsEn: 'Water must flow over washed limbs (at least two drops dripping); non-porous barriers such as nail polish or dry wax must be removed first.',
    bookTitle: 'Bahar-e-Shariat',
    author: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    volume: 'Vol. 1',
    part: 'Part 2',
    page: 'pp. 288–291',
    keywords: ['wudu', 'wuzu', 'ablution', 'fard', 'faraid', 'taharah', 'وضو', 'فرائض'],
  },
  {
    id: 'bs-salah-faraid',
    slug: 'faraid-inside-salah',
    topic: 'Salah',
    questionEn: 'What are the internal obligatory pillars (Arkan / Faraid) of Salah?',
    questionUr: 'نماز کے اندرونی فرائض (ارکان) کتنے اور کون سے ہیں؟',
    rulingEn:
      'Inside Salah there are seven Fard acts: Takbir-e-Tahrimah (opening Allahu Akbar), Qiyam (standing when able), Qira’ah (reciting at least one long or three short Quranic verses), Ruku (bowing), Sujud (two prostrations per rak‘ah), Qa‘dah Akhirah (final sitting for the duration of Tashahhud), and Khuruj bi-sun‘ihi (exiting Salah by one’s own intentional act, the Sunnah being Salam).',
    rulingUr:
      'نماز کے اندر سات فرائض ہیں: تکبیرِ تحریمہ، قیام، قراءت، رکوع، سجود، قعدہ اخیرہ بقدرِ تشہد، اور خروج بصنعہ۔ ان میں سے کوئی ایک ترک ہو تو نماز فاسد ہو جاتی ہے۔',
    conditionsEn: 'Preceded by the six external Shara’it (conditions): Taharah of body/clothes/place, Satr-e-Awrah, facing Qiblah, prescribed time, Niyyah, and Takbir-e-Tahrimah.',
    bookTitle: 'Bahar-e-Shariat',
    author: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    volume: 'Vol. 1',
    part: 'Part 3',
    page: 'pp. 507–516',
    keywords: ['salah', 'namaz', 'prayer', 'faraid', 'arkan', 'ruku', 'sujud', 'نماز', 'فرائض'],
  },
  {
    id: 'bs-sajdah-sahw',
    slug: 'sajdah-sahw-when-required',
    topic: 'Salah',
    questionEn: 'When does Sajdah-e-Sahw (prostration of forgetfulness) become Wajib in Salah?',
    questionUr: 'نماز میں سجدۂ سہو کب واجب ہوتا ہے اور اس کا طریقہ کیا ہے؟',
    rulingEn:
      'Sajdah-e-Sahw becomes Wajib whenever a Wajib act of Salah is inadvertently omitted, delayed, or repeated out of place (for example, forgetting Qa‘dah Ula or omitting Surah Al-Fatihah in the first two rak‘ahs). Method: In the final sitting after reciting Tashahhud, give Salam to the right only, perform two prostrations, then sit again and recite Tashahhud, Durood Ibrahim, and Dua before ending with Salam to both sides.',
    rulingUr:
      'نماز کا کوئی واجب بھولے سے چھوٹ جائے یا مؤخر ہو جائے تو سجدۂ سہو واجب ہوتا ہے۔ طریقہ: قعدہ اخیرہ میں التحیات پڑھ کر صرف دائیں طرف سلام پھیریں، پھر دو سجدے کریں، پھر التحیات، درودِ ابراہیم اور دعا پڑھ کر دونوں طرف سلام پھیر دیں۔',
    conditionsEn: 'If a Fard act is omitted, Sajdah-e-Sahw does not repair the Salah; the prayer must be repeated. Deliberate omission of a Wajib requires repeating the Salah (Wajib al-I‘adah).',
    bookTitle: 'Bahar-e-Shariat',
    author: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    volume: 'Vol. 1',
    part: 'Part 4',
    page: 'pp. 708–714',
    keywords: ['sajdah sahw', 'sajda sahu', 'forget', 'mistake', 'salah', 'namaz', 'سجدہ سہو'],
  },
  {
    id: 'bs-sajdah-tilawat',
    slug: 'sajdah-tilawat-hanafi',
    topic: 'Salah',
    questionEn: 'How many verses of Sajdah-e-Tilawat are there and how is it performed?',
    questionUr: 'قرآنِ مجید میں سجدۂ تلاوت کی کتنی آیات ہیں اور اس کا حکم کیا ہے؟',
    rulingEn:
      'In the Hanafi school, there are 14 verses of prostration in the Noble Quran. Reciting or hearing a verse of Sajdah makes one prostration (Sajdah-e-Tilawat) Wajib upon an adult sane Muslim. Facing the Qiblah in a state of Wudu, stand (Mustahabb), say Allahu Akbar without raising the hands, perform one prostration saying Subhana Rabbiyal-A‘la three times, and rise saying Allahu Akbar (there is no Tashahhud or Salam).',
    rulingUr:
      'فقہِ حنفی میں قرآنِ مجید میں چودہ (14) آیاتِ سجدہ ہیں۔ آیتِ سجدہ پڑھنے یا سننے سے سجدۂ تلاوت واجب ہو جاتا ہے۔ باوضو قبلہ رو کھڑے ہو کر ہاتھ اٹھائے بغیر اللہ اکبر کہتے ہوئے ایک سجدہ کریں، تین بار سبحان ربی الاعلیٰ پڑھیں اور اللہ اکبر کہتے ہوئے اٹھ کھڑے ہوں۔',
    conditionsEn: 'Requires all conditions of Salah (Wudu, pure clothes/place, Qiblah, Satr-e-Awrah) except Takbir-e-Tahrimah, Tashahhud, and Salam.',
    bookTitle: 'Bahar-e-Shariat',
    author: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    volume: 'Vol. 1',
    part: 'Part 4',
    page: 'pp. 726–734',
    keywords: ['sajdah tilawat', 'sajda', 'quran', 'prostration', '14', 'سجدہ تلاوت'],
  },
  {
    id: 'bs-sawm-forgetful-eating',
    slug: 'eating-forgetfully-while-fasting',
    topic: 'Sawm',
    questionEn: 'Does eating or drinking forgetfully break one’s fast (Roza)?',
    questionUr: 'روزے کی حالت میں بھول کر کھا پی لینے سے کیا روزہ ٹوٹ جاتا ہے؟',
    rulingEn:
      'Eating, drinking, or marital relations out of genuine forgetfulness does not break either a Ramadan fast or a voluntary fast, based on the authentic Hadith: "Allah fed him and gave him drink." The moment one remembers, they must immediately stop and spit out anything still in the mouth.',
    rulingUr:
      'بھول کر کھانے یا پینے سے روزہ نہیں ٹوٹتا خواہ فرض روزہ ہو یا نفل، کیونکہ حدیثِ پاک میں ہے کہ اسے اللہ نے کھلایا پلایا۔ البتہ یاد آتے ہی فوراً رک جانا اور منہ میں موجود لقمہ نکال دینا ضروری ہے۔',
    conditionsEn: 'If someone continues to swallow after remembering they are fasting, the fast breaks and Qada becomes obligatory.',
    bookTitle: 'Bahar-e-Shariat',
    author: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    volume: 'Vol. 1',
    part: 'Part 5',
    page: 'pp. 982–984',
    keywords: ['roza', 'fasting', 'sawm', 'ramadan', 'forget', 'eating', 'روزہ', 'بھول کر'],
  },
  {
    id: 'bs-zakat-nisab',
    slug: 'zakat-nisab-and-rate',
    topic: 'Zakat',
    questionEn: 'What is the Nisab threshold and obligatory rate of Zakat?',
    questionUr: 'زکوٰۃ کا نصاب اور شرح کیا ہے؟',
    rulingEn:
      'Zakat is obligatory (Fard) at 2.5% (one-fortieth) annually upon a sane adult Muslim who owns Zakatable wealth (gold, silver, cash, or trade inventory) above basic needs and immediate debts equal to or exceeding Nisab for one complete lunar year (Hawl). The Nisab of gold is 7.5 tola (87.48 g) and silver is 52.5 tola (612.36 g). When a person holds cash or mixed assets, the silver Nisab is applied in Hanafi Fiqh as it is more beneficial to the poor.',
    rulingUr:
      'عاقل بالغ مسلمان مالکِ نصاب پر سال گزرنے کے بعد چالیسواں حصہ (2.5 فیصد) زکوٰۃ فرض ہے۔ سونے کا نصاب ساڑھے سات تولہ (87.48 گرام) اور چاندی کا نصاب ساڑھے باون تولہ (612.36 گرام) ہے۔ نقدی یا مخلوط اموال کی صورت میں فقراء کے نفع کے پیشِ نظر چاندی کا نصاب معتبر ہے۔',
    conditionsEn: 'Personal residence, daily clothing, and household necessities not held for trade are exempt. Verify exact current silver valuation with your local Dar-ul-Ifta.',
    bookTitle: 'Bahar-e-Shariat',
    author: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    volume: 'Vol. 1',
    part: 'Part 5',
    page: 'pp. 874–882',
    keywords: ['zakat', 'zakaat', 'nisab', 'gold', 'silver', '2.5%', 'زکوٰۃ', 'نصاب'],
  },
  {
    id: 'bs-quran-touching-wudu',
    slug: 'touching-mushaf-without-wudu',
    topic: 'Taharah',
    questionEn: 'Is Wudu required to touch the physical Mushaf versus reciting from memory or screen?',
    questionUr: 'قرآنِ مجید کو بغیر وضو چھونے اور زبانی یا اسکرین پر پڑھنے کا کیا حکم ہے؟',
    rulingEn:
      'Touching a physical Mushaf (including its margins or attached binding) without Wudu is impermissible (Haram). However, reciting the Quran from memory without Wudu (when not in a state of major ritual impurity / Janabah) is permissible, and reading on a digital screen without touching the text directly is permitted by contemporary Sunni Muftis while maintaining Wudu remains strongly recommended out of reverence (Adab).',
    rulingUr:
      'بغیر وضو مصحفِ شریف کے اوراق، حاشیے یا متصل جلد کو چھونا ناجائز ہے۔ البتہ بے وضو (بشرطیکہ غسل فرض نہ ہو) زبانی تلاوت کرنا جائز ہے اور موبائل یا اسکرین پر براہِ راست حروف کو چھوئے بغیر دیکھ کر پڑھنے کی گنجائش ہے، تاہم باوضو پڑھنا ادب و افضل ہے۔',
    conditionsEn: 'In a state of major impurity (Janabah / Hayd / Nifas), neither touching the Mushaf nor reciting Quranic verses is permissible.',
    bookTitle: 'Bahar-e-Shariat & Dar-ul-Ifta Ahl-e-Sunnat',
    author: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    volume: 'Vol. 1',
    part: 'Part 2',
    page: 'pp. 326–328',
    keywords: ['mushaf', 'quran', 'wudu', 'touch', 'screen', 'janabah', 'قرآن', 'وضو'],
  },
  {
    id: 'bs-musafir-qasr',
    slug: 'traveler-qasr-salah-distance',
    topic: 'Salah',
    questionEn: 'At what distance does a traveler (Musafir) shorten four-rak‘ah Fard prayers (Qasr)?',
    questionUr: 'کتنی مسافت پر مسافر قصر نماز پڑھے گا؟',
    rulingEn:
      'When a person leaves the boundary of their city intending a continuous journey of at least 57.5 miles (approx. 92 km) and does not intend to stay 15 days or more at the destination, they become a Shar‘i Musafir. It is Wajib upon the traveler to shorten the four-rak‘ah Fard prayers (Zuhr, Asr, Isha) to two rak‘ahs when praying individually or leading fellow travelers.',
    rulingUr:
      'جب کوئی شخص اپنے شہر کی آبادی سے کم از کم 92 کلومیٹر (ساڑھے ستاون میل) سفر کے ارادے سے نکلے اور منزل پر پندرہ دن یا اس سے زیادہ ٹھہرنے کی نیت نہ ہو تو وہ شرعی مسافر ہے۔ مسافر پر چار رکعت والی فرض نمازیں (ظہر، عصر، عشاء) دو رکعت قصر پڑھنا واجب ہے۔',
    conditionsEn: 'If a traveler prays behind a resident (Muqim) Imam, they must complete all four rak‘ahs with the Imam. Maghrib (3) and Fajr (2) and Witr (3) are never shortened.',
    bookTitle: 'Bahar-e-Shariat',
    author: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    volume: 'Vol. 1',
    part: 'Part 4',
    page: 'pp. 740–748',
    keywords: ['musafir', 'qasr', 'travel', 'journey', '92km', 'salah', 'قصر', 'مسافر'],
  },
  {
    id: 'bs-trade-clarity',
    slug: 'halal-trade-transparency',
    topic: 'Muamalat',
    questionEn: 'What is the ruling on concealing defects in goods during a sale?',
    questionUr: 'خرید و فروخت میں عیب چھپانے کا شرعی حکم کیا ہے؟',
    rulingEn:
      'Concealing a known defect in merchandise is strictly forbidden (Haram) and constitutes deception (Ghash). The seller is obligated to disclose any material flaw plainly; if concealed, the buyer retains the right of option due to defect (Khiyar al-‘Ayb) to return the item and reclaim the full price.',
    rulingUr:
      'تجارت میں سامان کا معلوم عیب چھپانا حرام اور دھوکہ دہی ہے۔ بیچنے والے پر لازم ہے کہ عیب واضح کر دے، ورنہ خریدار کو خیارِ عیب کے تحت سامان واپس کر کے پوری قیمت لینے کا حق حاصل ہے۔',
    conditionsEn: 'Applies to all commercial sales unless the defect is clearly disclosed and knowingly accepted by the buyer.',
    bookTitle: 'Bahar-e-Shariat',
    author: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    volume: 'Vol. 2',
    part: 'Part 11',
    page: 'pp. 661–665',
    keywords: ['trade', 'business', 'sale', 'halal', 'defect', 'khiyar', 'تجارت', 'عیب'],
  },
];

const DIACRITICS_RE = /[\u064B-\u065F\u0670\u06D6-\u06ED]/g;

export function normalizeCorpusQuery(input: string): string {
  return String(input || '')
    .toLowerCase()
    .replace(DIACRITICS_RE, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ی/g, 'ي')
    .replace(/ک/g, 'ك')
    .replace(/ہ/g, 'ه')
    .trim();
}

export function searchMasailEntries(
  items: ReadonlyArray<VerifiedMasalaItem>,
  query: string,
  topic: string | null
): VerifiedMasalaItem[] {
  const norm = normalizeCorpusQuery(query);
  return items.filter((item) => {
    if (topic && topic !== 'All' && item.topic !== topic) return false;
    if (!norm) return true;
    const haystack = normalizeCorpusQuery(
      [
        item.questionEn,
        item.questionUr,
        item.rulingEn,
        item.rulingUr,
        item.bookTitle,
        item.topic,
        ...item.keywords,
      ].join(' ')
    );
    return haystack.includes(norm);
  });
}

export function searchHadithEntries<
  T extends { idInBook?: number; hadithNumber?: number; arabic: string; english?: string; englishText?: string; englishNarrator?: string; narrator?: string; bookName?: string }
>(items: ReadonlyArray<T>, query: string): T[] {
  const norm = normalizeCorpusQuery(query);
  if (!norm) return [...items];
  return items.filter((item) => {
    const num = item.hadithNumber ?? item.idInBook;
    if (num !== undefined && String(num) === norm) return true;
    const hay = normalizeCorpusQuery(
      [
        item.arabic,
        item.english || '',
        item.englishText || '',
        item.narrator || '',
        item.englishNarrator || '',
        item.bookName || '',
      ].join(' ')
    );
    return hay.includes(norm);
  });
}
