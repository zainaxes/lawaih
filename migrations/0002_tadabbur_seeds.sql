-- =============================================================================
-- Lawaih Tadabbur Phase 3 — Idempotent Taxonomy & Registry Seeds
-- 30 Masail Parent Categories + 150 Sub-Categories (exact 5 per parent)
-- 12 Hadith Topics (4 Portion 1 + 8 Portion 2)
-- 6 Sihah Sitta Book Rows (all is_published = 0 until Phase 5 ingestion)
-- =============================================================================

PRAGMA foreign_keys = ON;

-- -----------------------------------------------------------------------------
-- 1. 30 Masail Parent Categories (Top 8 Everyday marked is_essential_topic = 1)
-- -----------------------------------------------------------------------------
INSERT INTO masail_categories (slug, parent_slug, label_en, label_ur, accent_color, display_order, is_essential_topic) VALUES
  ('wudu-and-ablution', NULL, 'Wudu & Ablution', 'وضو اور طہارت', '#38BDF8', 1, 1),
  ('ghusl-and-ritual-bath', NULL, 'Ghusl & Ritual Bath', 'غسل کے مسائل', '#0EA5E9', 2, 0),
  ('tayammum-and-masah', NULL, 'Tayammum & Masah', 'تیمم اور مسح', '#14B8A6', 3, 0),
  ('najasat-and-purification', NULL, 'Impurities & Purification', 'نجاست اور پاکی', '#2DD4BF', 4, 0),
  ('womens-purity', NULL, 'Women''s Purity', 'حیض، نفاس اور استحاضہ', '#EC4899', 5, 1),
  ('adhan-and-prayer-times', NULL, 'Adhan & Prayer Times', 'اذان اور اوقاتِ نماز', '#818CF8', 6, 0),
  ('salah-essentials', NULL, 'Salah Essentials & Postures', 'شرائط و فرائضِ نماز', '#6366F1', 7, 0),
  ('salah-breakers-and-sajdah-sahw', NULL, 'Salah Breakers & Sajdah Sahw', 'مفسداتِ نماز اور سجدۂ سہو', '#A855F7', 8, 1),
  ('congregational-and-jummah', NULL, 'Jama''ah, Jummah & Eid', 'جماعت، جمعہ اور عیدین', '#8B5CF6', 9, 0),
  ('traveler-sick-and-qada-salah', NULL, 'Traveler, Sick & Qada Salah', 'مسافر، مریض اور قضا نماز', '#60A5FA', 10, 0),
  ('witr-sunnah-and-nafl', NULL, 'Witr, Sunnah & Nafl Prayers', 'وتر، سنن اور نوافل', '#34D399', 11, 0),
  ('janazah-and-burial', NULL, 'Janazah, Death & Burial', 'جنازہ، تدفین اور تعزیت', '#94A3B8', 12, 0),
  ('sawm-and-fasting', NULL, 'Sawm & Fasting', 'روزہ اور اعتکاف', '#F59E0B', 13, 1),
  ('zakah-and-sadaqah', NULL, 'Zakah, Ushr & Sadaqah', 'زکوٰۃ، عشر اور صدقۂ فطر', '#10B981', 14, 1),
  ('hajj-and-umrah', NULL, 'Hajj & Umrah', 'حج، عمرہ اور زیارت', '#D97706', 15, 0),
  ('qurbani-and-aqiqah', NULL, 'Qurbani, Aqiqah & Zabiha', 'قربانی، عقیقہ اور ذبیحہ', '#F97316', 16, 0),
  ('nikah-and-marriage', NULL, 'Nikah & Marriage', 'نکاح، مہر اور ولیمہ', '#F43F5E', 17, 1),
  ('talaq-khula-and-iddah', NULL, 'Talaq, Khula & Iddah', 'طلاق، خلع اور عدت', '#FB7185', 18, 0),
  ('family-rights-and-upbringing', NULL, 'Family Rights & Maintenance', 'نفقہ، حضانت اور حقوقِ والدین', '#E879F9', 19, 0),
  ('trade-and-business', NULL, 'Trade & Business', 'بیع و شراء اور تجارت', '#22C55E', 20, 1),
  ('finance-riba-and-banking', NULL, 'Finance, Riba & Banking', 'سود، بینکاری اور مالی معاملات', '#EAB308', 21, 1),
  ('partnerships-hire-and-debts', NULL, 'Partnerships, Wages & Debts', 'شرکت، اجارہ اور قرض', '#84CC16', 22, 0),
  ('inheritance-and-wills', NULL, 'Inheritance & Wills', 'میراث اور وصیت', '#A3E635', 23, 0),
  ('oaths-vows-and-kaffarah', NULL, 'Oaths, Vows & Kaffarah', 'قسم، نذر اور کفارہ', '#C084FC', 24, 0),
  ('halal-food-and-drink', NULL, 'Halal Food & Drink', 'حلال و حرام کھانے پینے کے احکام', '#4ADE80', 25, 0),
  ('dress-adornment-and-hijab', NULL, 'Dress, Adornment & Hijab', 'لباس، زینت اور پردہ', '#F472B6', 26, 0),
  ('mosques-and-waqf', NULL, 'Masjid Etiquette & Waqf', 'مساجد اور وقف کے احکام', '#22D3EE', 27, 0),
  ('aqeedah-and-blasphemy-rulings', NULL, 'Aqeedah & Faith Boundaries', 'عقائد اور احکامِ ایمان', '#3B82F6', 28, 0),
  ('ethics-speech-and-media', NULL, 'Ethics, Speech & Modern Media', 'اخلاقیات، زبان اور جدید ذرائع', '#64748B', 29, 0),
  ('medical-and-contemporary-fiqh', NULL, 'Medical & Contemporary Fiqh', 'طبی اور جدید فقہی مسائل', '#06B6D4', 30, 0)
ON CONFLICT(slug) DO UPDATE SET
  parent_slug = excluded.parent_slug,
  label_en = excluded.label_en,
  label_ur = excluded.label_ur,
  accent_color = excluded.accent_color,
  display_order = excluded.display_order,
  is_essential_topic = excluded.is_essential_topic;

-- -----------------------------------------------------------------------------
-- 2. 150 Masail Sub-Categories (Exact 5 per parent, zero overlap)
-- -----------------------------------------------------------------------------
INSERT INTO masail_categories (slug, parent_slug, label_en, label_ur, accent_color, display_order, is_essential_topic) VALUES
  -- 1. wudu-and-ablution
  ('wudu-faraid-and-sunan', 'wudu-and-ablution', 'Faraid & Sunan of Wudu', 'وضو کے فرائض اور سنتیں', '#38BDF8', 1, 0),
  ('wudu-nullifiers-and-bleeding', 'wudu-and-ablution', 'Nullifiers, Bleeding & Discharge', 'نواقضِ وضو، خون اور رطوبت', '#38BDF8', 2, 0),
  ('wudu-sleep-and-laughter', 'wudu-and-ablution', 'Sleep, Fainting & Laughter', 'نیند، بے ہوشی اور قہقہہ', '#38BDF8', 3, 0),
  ('wudu-mazoor-excused-person', 'wudu-and-ablution', 'Rulings of the Excused (Ma''zoor)', 'شرعی معذور کے احکام', '#38BDF8', 4, 0),
  ('wudu-barriers-cosmetics-water', 'wudu-and-ablution', 'Barriers, Nail Polish & Water Types', 'مانع اشیاء، نیل پالش اور پانی کی اقسام', '#38BDF8', 5, 0),

  -- 2. ghusl-and-ritual-bath
  ('ghusl-causes-and-obligation', 'ghusl-and-ritual-bath', 'Causes Requiring Ghusl', 'غسل واجب ہونے کے اسباب', '#0EA5E9', 1, 0),
  ('ghusl-faraid-and-method', 'ghusl-and-ritual-bath', 'Faraid & Complete Method', 'غسل کے فرائض اور مسنون طریقہ', '#0EA5E9', 2, 0),
  ('ghusl-mouth-nose-hair-braids', 'ghusl-and-ritual-bath', 'Mouth, Nose, Hair & Fillings', 'کلی، ناک، بال اور دانتوں کی بھرائی', '#0EA5E9', 3, 0),
  ('ghusl-sunnah-and-recommended', 'ghusl-and-ritual-bath', 'Sunnah & Recommended Baths', 'مسنون اور مستحب غسل', '#0EA5E9', 4, 0),
  ('ghusl-janabah-restrictions', 'ghusl-and-ritual-bath', 'Acts Prohibited in Janabah', 'جنابت کی حالت میں ممنوع اعمال', '#0EA5E9', 5, 0),

  -- 3. tayammum-and-masah
  ('tayammum-valid-excuses', 'tayammum-and-masah', 'Valid Excuses for Tayammum', 'تیمم کے شرعی اعذار', '#14B8A6', 1, 0),
  ('tayammum-surfaces-and-method', 'tayammum-and-masah', 'Permissible Surfaces & Method', 'تیمم کی جائز چیزیں اور طریقہ', '#14B8A6', 2, 0),
  ('masah-on-khuffain-socks', 'tayammum-and-masah', 'Masah on Khuffain & Socks', 'موزوں اور جرابوں پر مسح', '#14B8A6', 3, 0),
  ('masah-on-bandages-wounds', 'tayammum-and-masah', 'Masah on Bandages & Casts', 'پٹی، پلاسٹر اور زخم پر مسح', '#14B8A6', 4, 0),
  ('tayammum-and-masah-nullifiers', 'tayammum-and-masah', 'Nullifiers & Duration Limits', 'تیمم اور مسح توڑنے والی چیزیں', '#14B8A6', 5, 0),

  -- 4. najasat-and-purification
  ('najasat-heavy-and-light', 'najasat-and-purification', 'Heavy vs. Light Impurities', 'نجاستِ غلیظہ اور خفیفہ', '#2DD4BF', 1, 0),
  ('najasat-excused-amounts', 'najasat-and-purification', 'Excused Amounts (Dirham Rule)', 'معاف شدہ مقدارِ نجاست', '#2DD4BF', 2, 0),
  ('purifying-clothes-and-carpets', 'najasat-and-purification', 'Washing Clothes, Carpets & Machines', 'کپڑوں، قالین اور واشنگ مشین سے پاکی', '#2DD4BF', 3, 0),
  ('istinja-and-restroom-etiquette', 'najasat-and-purification', 'Istinja & Restroom Etiquette', 'استنجا اور بیت الخلا کے آداب', '#2DD4BF', 4, 0),
  ('animals-saliva-and-wells', 'najasat-and-purification', 'Animals, Saliva & Leftover Water', 'جانوروں کا جھوٹا اور کنویں کے احکام', '#2DD4BF', 5, 0),

  -- 5. womens-purity
  ('hayd-duration-and-habit', 'womens-purity', 'Hayd Duration & Monthly Habit', 'حیض کی مدت اور عادت کے مسائل', '#EC4899', 1, 0),
  ('istihadah-irregular-bleeding', 'womens-purity', 'Istihadah & Irregular Spotting', 'استحاضہ اور غیر معمولی خون', '#EC4899', 2, 0),
  ('nifas-postnatal-bleeding', 'womens-purity', 'Nifas (Postnatal Bleeding)', 'نفاس کے احکام اور مدت', '#EC4899', 3, 0),
  ('worship-during-hayd-and-nifas', 'womens-purity', 'Salah, Fasting & Quran During Hayd', 'حیض و نفاس میں نماز، روزہ اور تلاوت', '#EC4899', 4, 0),
  ('purity-signs-and-pregnancy', 'womens-purity', 'Signs of Purity, Spotting & Pregnancy', 'پاکی کی علامت اور دورانِ حمل مسائل', '#EC4899', 5, 0),

  -- 6. adhan-and-prayer-times
  ('five-daily-prayer-windows', 'adhan-and-prayer-times', 'Start & End Times of Five Prayers', 'پانچوں نمازوں کے اوقات', '#818CF8', 1, 0),
  ('makruh-and-prohibited-times', 'adhan-and-prayer-times', 'Prohibited & Disliked Prayer Times', 'ممنوع اور مکروہ اوقات', '#818CF8', 2, 0),
  ('adhan-words-and-conditions', 'adhan-and-prayer-times', 'Adhan Words, Mu''adhdhin & Etiquette', 'اذان کے کلمات اور شرائط', '#818CF8', 3, 0),
  ('iqamah-and-answering-adhan', 'adhan-and-prayer-times', 'Iqamah & Responding to Adhan', 'اقامت اور اذان کا جواب', '#818CF8', 4, 0),
  ('high-latitude-and-timetables', 'adhan-and-prayer-times', 'High Latitudes & Prayer Timetables', 'قطبی علاقے اور اوقاتِ نماز کے نقشے', '#818CF8', 5, 0),

  -- 7. salah-essentials
  ('salah-preconditions-qiblah-satr', 'salah-essentials', 'Conditions, Qiblah & Covering Awrah', 'شرائطِ نماز، قبلہ اور سترِ عورت', '#6366F1', 1, 0),
  ('salah-niyyah-and-takbir', 'salah-essentials', 'Niyyah & Takbir Tahrimah', 'نیت اور تکبیرِ تحریمہ', '#6366F1', 2, 0),
  ('qiyam-qiraat-and-surahs', 'salah-essentials', 'Qiyam, Fatihah & Recitation', 'قیام، قراءت اور سورت ملانا', '#6366F1', 3, 0),
  ('ruku-sujood-and-jalsah', 'salah-essentials', 'Ruku, Sujood & Sitting Postures', 'رکوع، سجود اور قعدہ کے احکام', '#6366F1', 4, 0),
  ('tashahhud-durood-and-salam', 'salah-essentials', 'Tashahhud, Durood & Closing Salam', 'تشہد، درود، دعا اور سلام', '#6366F1', 5, 0),

  -- 8. salah-breakers-and-sajdah-sahw
  ('mufsidat-actions-that-break-salah', 'salah-breakers-and-sajdah-sahw', 'Actions & Speech Breaking Salah', 'نماز توڑنے والے اعمال اور کلام', '#A855F7', 1, 0),
  ('recitation-mistakes-zallat-ul-qari', 'salah-breakers-and-sajdah-sahw', 'Recitation Mistakes (Zallat-ul-Qari)', 'قراءت کی غلطیاں اور زلت القاری', '#A855F7', 2, 0),
  ('makruhat-disliked-acts-in-salah', 'salah-breakers-and-sajdah-sahw', 'Makruh Acts Inside Salah', 'مکروہاتِ نماز اور سترہ', '#A855F7', 3, 0),
  ('sajdah-sahw-causes-and-method', 'salah-breakers-and-sajdah-sahw', 'Sajdah Sahw Causes & Exact Method', 'سجدۂ سہو کے اسباب اور طریقہ', '#A855F7', 4, 0),
  ('doubt-in-rakaat-and-hadath', 'salah-breakers-and-sajdah-sahw', 'Doubt in Raka''at & Losing Wudu', 'رکعتوں میں شک اور دورانِ نماز حدث', '#A855F7', 5, 0),

  -- 9. congregational-and-jummah
  ('imamat-conditions-and-rows', 'congregational-and-jummah', 'Conditions of Imamat & Rows', 'امامت کی شرائط اور صف بندی', '#8B5CF6', 1, 0),
  ('masbooq-latecomer-rulings', 'congregational-and-jummah', 'Joining Late (Masbooq & Lahiq)', 'مسبوق اور لاحق کے احکام', '#8B5CF6', 2, 0),
  ('jummah-conditions-and-khutbah', 'congregational-and-jummah', 'Jummah Conditions & Khutbah', 'جمعہ کی شرائط اور خطبہ کے احکام', '#8B5CF6', 3, 0),
  ('eid-salah-and-takbirat', 'congregational-and-jummah', 'Eid Salah & Takbirat-e-Tashriq', 'نمازِ عیدین اور تکبیراتِ تشریق', '#8B5CF6', 4, 0),
  ('loudspeaker-and-jamaat-excuses', 'congregational-and-jummah', 'Excuse from Jama''ah & Microphones', 'جماعت ترک کرنے کے اعذار اور مائیک', '#8B5CF6', 5, 0),

  -- 10. traveler-sick-and-qada-salah
  ('safar-distance-and-qasr', 'traveler-sick-and-qada-salah', 'Travel Distance (Safar) & Qasr', 'شرعی مسافت اور قصرِ نماز', '#60A5FA', 1, 0),
  ('watan-asli-and-iqamah', 'traveler-sick-and-qada-salah', 'Homeland (Watan Asli) & 15-Day Stay', 'وطنِ اصلی اور وطنِ اقامت', '#60A5FA', 2, 0),
  ('praying-on-planes-trains-cars', 'traveler-sick-and-qada-salah', 'Salah on Planes, Trains & Vehicles', 'ہوائی جہاز، ٹرین اور گاڑی میں نماز', '#60A5FA', 3, 0),
  ('salah-sitting-chair-and-illness', 'traveler-sick-and-qada-salah', 'Praying Sitting, on a Chair or Lying', 'بیماری میں بیٹھ کر یا کرسی پر نماز', '#60A5FA', 4, 0),
  ('qada-missed-prayers-and-tartib', 'traveler-sick-and-qada-salah', 'Qada Prayers, Tartib & Qada-e-Umri', 'قضا نماز، ترتیب اور قضائے عمری', '#60A5FA', 5, 0),

  -- 11. witr-sunnah-and-nafl
  ('witr-and-dua-qunoot', 'witr-sunnah-and-nafl', 'Witr Prayer & Dua-e-Qunoot', 'نمازِ وتر اور دعائے قنوت', '#34D399', 1, 0),
  ('sunnah-muakkadah-and-ghayr', 'witr-sunnah-and-nafl', 'Sunnah Mu''akkadah & Non-Emphasized', 'سننِ مؤکدہ اور غیر مؤکدہ', '#34D399', 2, 0),
  ('taraweeh-and-tahajjud', 'witr-sunnah-and-nafl', 'Taraweeh, Tahajjud & Ishraq', 'تراویح، تہجد، اشراق اور چاشت', '#34D399', 3, 0),
  ('sajdah-tilawah-and-shukr', 'witr-sunnah-and-nafl', 'Sajdah Tilawah & Sajdah Shukr', 'سجدۂ تلاوت اور سجدۂ شکر', '#34D399', 4, 0),
  ('istikhara-hajah-and-eclipse', 'witr-sunnah-and-nafl', 'Istikhara, Hajah, Tasbih & Eclipse', 'استخارہ، حاجت، صلوٰۃ التسبیح اور کسوف', '#34D399', 5, 0),

  -- 12. janazah-and-burial
  ('near-death-talqin-and-ghusl', 'janazah-and-burial', 'Near-Death Etiquette, Ghusl & Kafan', 'نزع، غسلِ میت اور کفن کے احکام', '#94A3B8', 1, 0),
  ('janazah-prayer-method-and-duas', 'janazah-and-burial', 'Janazah Prayer Method & Conditions', 'نمازِ جنازہ کا طریقہ اور شرائط', '#94A3B8', 2, 0),
  ('burial-grave-and-condolence', 'janazah-and-burial', 'Burial, Grave Rules & Ta''ziyah', 'تدفین، قبر کے احکام اور تعزیت', '#94A3B8', 3, 0),
  ('isal-e-sawab-and-visiting-graves', 'janazah-and-burial', 'Isal-e-Sawab & Visiting Graves', 'ایصالِ ثواب اور زیارتِ قبور', '#94A3B8', 4, 0),
  ('martyr-stillborn-and-fidyah', 'janazah-and-burial', 'Shahid, Stillborn & Fidyah of Missed Acts', 'شہید، سقط اور فدیۂ صوم و صلوٰۃ', '#94A3B8', 5, 0),

  -- 13. sawm-and-fasting
  ('sawm-niyyah-suhoor-and-iftar', 'sawm-and-fasting', 'Niyyah, Suhoor & Iftar Rulings', 'روزے کی نیت، سحری اور افطاری', '#F59E0B', 1, 0),
  ('sawm-breakers-qada-and-kaffarah', 'sawm-and-fasting', 'Breakers Requiring Qada vs. Kaffarah', 'روزہ توڑنے والی چیزیں، قضا اور کفارہ', '#F59E0B', 2, 0),
  ('sawm-medical-drops-inhalers-injections', 'sawm-and-fasting', 'Injections, Inhalers & Medical Drops', 'انجیکشن، انہیلر اور طبی قطرے', '#F59E0B', 3, 0),
  ('sawm-exemptions-travel-pregnancy-fidyah', 'sawm-and-fasting', 'Illness, Travel, Pregnancy & Fidyah', 'بیماری، سفر، حمل اور فدیہ', '#F59E0B', 4, 0),
  ('itikaf-and-voluntary-fasts', 'sawm-and-fasting', 'I''tikaf & Voluntary Fasts', 'اعتکاف اور نفلی روزے', '#F59E0B', 5, 0),

  -- 14. zakah-and-sadaqah
  ('zakah-nisab-hawl-and-gold-silver', 'zakah-and-sadaqah', 'Nisab, Hawl, Gold & Jewelry', 'نصاب، حولانِ حول اور سونا چاندی', '#10B981', 1, 0),
  ('zakah-business-stocks-crypto-debts', 'zakah-and-sadaqah', 'Business Goods, Shares & Debts', 'مالِ تجارت، شیئرز اور قرض پر زکوٰۃ', '#10B981', 2, 0),
  ('zakah-eligible-recipients-masarif', 'zakah-and-sadaqah', 'Eligible Recipients (Masarif) & Tamlik', 'مصارفِ زکوٰۃ اور تملیک کی شرط', '#10B981', 3, 0),
  ('sadaqah-al-fitr-and-ushr', 'zakah-and-sadaqah', 'Sadaqah al-Fitr & Ushr on Crops', 'صدقۂ فطر اور زرعی عشر', '#10B981', 4, 0),
  ('zakah-calculation-and-advance-payment', 'zakah-and-sadaqah', 'Calculation, Advance Payment & Agents', 'حسابِ زکوٰۃ، پیشگی ادائیگی اور وکالت', '#10B981', 5, 0),

  -- 15. hajj-and-umrah
  ('hajj-obligation-and-mahram', 'hajj-and-umrah', 'Obligation, Ability & Mahram Rules', 'فرضیتِ حج، استطاعت اور محرم', '#D97706', 1, 0),
  ('ihram-miqat-and-prohibitions', 'hajj-and-umrah', 'Ihram, Miqat & Restrictions', 'احرام، میقات اور ممنوعاتِ احرام', '#D97706', 2, 0),
  ('tawaf-sai-and-umrah-rites', 'hajj-and-umrah', 'Tawaf, Sa''i & Complete Umrah', 'طواف، سعی اور عمرہ کے احکام', '#D97706', 3, 0),
  ('mina-arafat-muzdalifah-and-rami', 'hajj-and-umrah', 'Mina, Arafat, Muzdalifah & Rami', 'منیٰ، عرفات، مزدلفہ اور رمی جمار', '#D97706', 4, 0),
  ('jinayat-dam-and-hajj-badal', 'hajj-and-umrah', 'Penalties (Dam), Hajj Badal & Madinah', 'جنایات، دم، حجِ بدل اور زیارتِ مدینہ', '#D97706', 5, 0),

  -- 16. qurbani-and-aqiqah
  ('qurbani-obligation-and-nisab', 'qurbani-and-aqiqah', 'Who Must Perform Qurbani (Nisab)', 'وجوبِ قربانی اور نصاب', '#F97316', 1, 0),
  ('qurbani-animal-age-and-defects', 'qurbani-and-aqiqah', 'Animal Age, Shares & Disqualifying Defects', 'جانور کی عمر، حصے اور عیوب', '#F97316', 2, 0),
  ('qurbani-days-meat-and-skin', 'qurbani-and-aqiqah', 'Days of Sacrifice, Meat & Hide', 'ایامِ قربانی، گوشت اور کھال کے احکام', '#F97316', 3, 0),
  ('zabiha-slaughter-conditions', 'qurbani-and-aqiqah', 'Islamic Slaughter (Zabiha) Conditions', 'شرعی ذبح کی شرائط اور آداب', '#F97316', 4, 0),
  ('aqiqah-and-newborn-sunan', 'qurbani-and-aqiqah', 'Aqiqah, Naming & Newborn Sunan', 'عقیقہ اور نومولود کے احکام', '#F97316', 5, 0),

  -- 17. nikah-and-marriage
  ('nikah-pillars-witnesses-and-wali', 'nikah-and-marriage', 'Pillars, Witnesses, Wali & Kafa''ah', 'نکاح کے ارکان، گواہ، ولی اور کفو', '#F43F5E', 1, 0),
  ('mahram-and-prohibited-relations', 'nikah-and-marriage', 'Mahram, Fosterage (Rada''ah) & Barriers', 'محرماتِ نکاح اور رضاعت کے احکام', '#F43F5E', 2, 0),
  ('mahr-dowry-and-walimah', 'nikah-and-marriage', 'Mahr (Dower), Walimah & Gifts', 'مہر، ولیمہ اور جہیز کے احکام', '#F43F5E', 3, 0),
  ('spousal-rights-and-marital-intimacy', 'nikah-and-marriage', 'Spousal Rights & Marital Rulings', 'حقوقِ زوجین اور ازدواجی احکام', '#F43F5E', 4, 0),
  ('online-nikah-and-interfaith-rules', 'nikah-and-marriage', 'Proxy/Online Nikah & Interfaith Limits', 'وکیل یا آن لائن نکاح اور اہلِ کتاب', '#F43F5E', 5, 0),

  -- 18. talaq-khula-and-iddah
  ('talaq-explicit-allusive-and-counts', 'talaq-khula-and-iddah', 'Explicit, Allusive & Triple Talaq', 'طلاقِ صریح، کنایہ اور تین طلاق', '#FB7185', 1, 0),
  ('talaq-anger-written-and-conditional', 'talaq-khula-and-iddah', 'Anger, Written/SMS & Conditional Talaq', 'غصے، تحریری اور معلق طلاق', '#FB7185', 2, 0),
  ('ruju-revocation-and-remarriage', 'talaq-khula-and-iddah', 'Revocation (Ruju'') & Re-Contracting', 'رجعت اور تجدیدِ نکاح کے احکام', '#FB7185', 3, 0),
  ('khula-mubarat-and-faskh', 'talaq-khula-and-iddah', 'Khula, Judicial Separation (Faskh)', 'خلع اور فسخِ نکاح کے احکام', '#FB7185', 4, 0),
  ('iddah-divorce-and-widowhood', 'talaq-khula-and-iddah', 'Iddah of Divorce & Widowhood', 'عدتِ طلاق اور عدتِ وفات کے احکام', '#FB7185', 5, 0),

  -- 19. family-rights-and-upbringing
  ('nafaqah-spousal-maintenance', 'family-rights-and-upbringing', 'Spousal Maintenance (Nafaqah) & Housing', 'بیوی کا نفقہ اور رہائش', '#E879F9', 1, 0),
  ('child-custody-hizanat-and-support', 'family-rights-and-upbringing', 'Child Custody (Hizanat) & Maintenance', 'حضانت اور اولاد کا نفقہ', '#E879F9', 2, 0),
  ('parents-rights-and-obedience', 'family-rights-and-upbringing', 'Rights of Parents & Relatives', 'والدین اور رشتہ داروں کے حقوق', '#E879F9', 3, 0),
  ('adoption-kafalah-and-lineage', 'family-rights-and-upbringing', 'Kafalah, Adoption & Lineage Rules', 'لے پالک بچہ اور نسب کے احکام', '#E879F9', 4, 0),
  ('family-gifts-and-equal-treatment', 'family-rights-and-upbringing', 'Gifting Children (Hibah) & Fairness', 'اولاد کو ہبہ اور عدل کے احکام', '#E879F9', 5, 0),

  -- 20. trade-and-business
  ('valid-void-and-corrupt-sales', 'trade-and-business', 'Valid, Fasid & Void Sales', 'بیعِ صحیح، فاسد اور باطل', '#22C55E', 1, 0),
  ('ecommerce-dropshipping-and-salam', 'trade-and-business', 'E-Commerce, Dropshipping & Salam', 'آن لائن کاروبار، ڈراپ شپنگ اور سلم', '#22C55E', 2, 0),
  ('returns-options-and-defects', 'trade-and-business', 'Returns, Warranties & Khiyar Options', 'واپسی، خیارِ عیب اور شرط', '#22C55E', 3, 0),
  ('installments-and-deferred-sales', 'trade-and-business', 'Installment Sales & Murabahah', 'اقساط پر خرید و فروخت اور مرابحہ', '#22C55E', 4, 0),
  ('brokerage-commissions-and-fraud', 'trade-and-business', 'Commissions, Affiliate & Fair Pricing', 'کمیشن، دلالی اور دھوکہ دہی', '#22C55E', 5, 0),

  -- 21. finance-riba-and-banking
  ('riba-interest-loans-and-penalties', 'finance-riba-and-banking', 'Riba, Interest Loans & Late Fees', 'سود، قرض پر نفع اور لیٹ فیس', '#EAB308', 1, 0),
  ('banks-cards-and-mortgages', 'finance-riba-and-banking', 'Bank Accounts, Credit Cards & Mortgages', 'بینک اکاؤنٹ، کریڈٹ کارڈ اور مورگیج', '#EAB308', 2, 0),
  ('stocks-etfs-forex-and-crypto', 'finance-riba-and-banking', 'Stocks, Forex, Gold & Digital Assets', 'اسٹاک مارکیٹ، فاریکس اور کرپٹو', '#EAB308', 3, 0),
  ('insurance-pensions-and-takaful', 'finance-riba-and-banking', 'Insurance, Pensions & Takaful', 'انشورنس، پنشن اور تکافل', '#EAB308', 4, 0),
  ('disposing-of-haram-income', 'finance-riba-and-banking', 'Purifying Unlawful & Interest Income', 'حرام اور سودی رقم کے مصرف', '#EAB308', 5, 0),

  -- 22. partnerships-hire-and-debts
  ('shirkah-and-mudarabah-partnerships', 'partnerships-hire-and-debts', 'Partnerships (Shirkah) & Mudarabah', 'شرکت اور مضاربت کے احکام', '#84CC16', 1, 0),
  ('ijarah-renting-and-leases', 'partnerships-hire-and-debts', 'Renting Property & Leases (Ijarah)', 'کرایہ داری اور اجارہ کے احکام', '#84CC16', 2, 0),
  ('employment-wages-and-freelancing', 'partnerships-hire-and-debts', 'Employment, Salaries & Freelancing', 'ملازمت، تنخواہ اور فری لانسنگ', '#84CC16', 3, 0),
  ('loans-guarantees-and-collateral', 'partnerships-hire-and-debts', 'Loans (Qard), Collateral & Guarantees', 'قرض، رہن اور کفالت کے احکام', '#84CC16', 4, 0),
  ('trusts-deposits-and-lost-property', 'partnerships-hire-and-debts', 'Trusts (Amanah) & Lost Items (Luqatah)', 'امانت، عاریت اور لقطہ', '#84CC16', 5, 0),

  -- 23. inheritance-and-wills
  ('estate-order-debts-and-funeral', 'inheritance-and-wills', 'Funeral Costs, Debts & Estate Order', 'تجہیز و تکفین، قرض اور ترکہ کی ترتیب', '#A3E635', 1, 0),
  ('fixed-quranic-shares-dhawil-furud', 'inheritance-and-wills', 'Fixed Shares (Spouse, Parents, Daughters)', 'ذوی الفروض کے مقررہ حصے', '#A3E635', 2, 0),
  ('residuaries-and-exclusion-hajb', 'inheritance-and-wills', 'Residuaries (Asabah) & Exclusion (Hajb)', 'عصبات اور حجب کے قواعد', '#A3E635', 3, 0),
  ('wasiyyah-one-third-rule', 'inheritance-and-wills', 'Wills (Wasiyyah) & One-Third Limit', 'وصیت اور ایک تہائی کی حد', '#A3E635', 4, 0),
  ('lifetime-gifts-vs-inheritance', 'inheritance-and-wills', 'Lifetime Distribution vs. Inheritance', 'زندگی میں تقسیم اور وراثت کا فرق', '#A3E635', 5, 0),

  -- 24. oaths-vows-and-kaffarah
  ('types-of-oaths-yamin', 'oaths-vows-and-kaffarah', 'Types of Oaths (Mun''aqidah, Laghw, Ghamus)', 'قسم کی اقسام اور ان کے احکام', '#C084FC', 1, 0),
  ('kaffarah-for-broken-oaths', 'oaths-vows-and-kaffarah', 'Expiation (Kaffarah) for Breaking Oaths', 'قسم توڑنے کا کفارہ', '#C084FC', 2, 0),
  ('valid-and-invalid-vows-nadhr', 'oaths-vows-and-kaffarah', 'Vows (Nadhr) & Fulfillment Conditions', 'نذر و منت کے شرائط اور احکام', '#C084FC', 3, 0),
  ('vows-of-fasting-salah-and-charity', 'oaths-vows-and-kaffarah', 'Vowing Fasts, Prayers or Charity', 'روزہ، نماز اور صدقہ کی منت', '#C084FC', 4, 0),
  ('zihar-and-ila-expiation', 'oaths-vows-and-kaffarah', 'Zihar & Ila Expiation Rulings', 'ظہار اور ایلاء کے احکام', '#C084FC', 5, 0),

  -- 25. halal-food-and-drink
  ('halal-animals-and-seafood', 'halal-food-and-drink', 'Land Animals, Birds & Seafood (Hanafi)', 'حلال و حرام جانور اور سمندری خوراک', '#4ADE80', 1, 0),
  ('gelatin-rennet-and-additives', 'halal-food-and-drink', 'Gelatin, Rennet, Alcohol & Additives', 'جیلیٹن، الکحل اور فوڈ ایڈیٹوز', '#4ADE80', 2, 0),
  ('machine-slaughter-and-stunning', 'halal-food-and-drink', 'Machine Slaughter & Stunning Rulings', 'مشینی ذبیحہ اور اسٹننگ کے احکام', '#4ADE80', 3, 0),
  ('intoxicants-tobacco-and-vaping', 'halal-food-and-drink', 'Intoxicants, Smoking & Vaping', 'نشہ آور اشیاء، تمباکو اور ویپنگ', '#4ADE80', 4, 0),
  ('dining-etiquette-and-utensils', 'halal-food-and-drink', 'Eating Etiquette & Gold/Silver Utensils', 'کھانے پینے کے آداب اور برتن', '#4ADE80', 5, 0),

  -- 26. dress-adornment-and-hijab
  ('mens-awrah-silk-and-gold', 'dress-adornment-and-hijab', 'Men''s Dress, Silk, Gold & Rings', 'مردوں کا لباس، ریشم اور سونا', '#F472B6', 1, 0),
  ('womens-hijab-niqab-and-modesty', 'dress-adornment-and-hijab', 'Hijab, Niqab & Modesty Boundaries', 'پردہ، حجاب اور ستر کے احکام', '#F472B6', 2, 0),
  ('beard-haircuts-and-grooming', 'dress-adornment-and-hijab', 'Beard, Haircuts, Dye & Eyebrows', 'داڑھی، بال، خضاب اور زیب و زینت', '#F472B6', 3, 0),
  ('tattoos-piercings-and-perfume', 'dress-adornment-and-hijab', 'Tattoos, Piercings & Alcohol Perfumes', 'ٹیٹو، ناک کان چھدوانا اور پرفیوم', '#F472B6', 4, 0),
  ('looking-and-gender-interaction', 'dress-adornment-and-hijab', 'Lowering the Gaze & Gender Interaction', 'نگاہ کی حفاظت اور اختلاط کے احکام', '#F472B6', 5, 0),

  -- 27. mosques-and-waqf
  ('masjid-adab-and-prohibitions', 'mosques-and-waqf', 'Masjid Etiquette & Prohibited Acts', 'مسجد کے آداب اور ممنوع کام', '#22D3EE', 1, 0),
  ('masjid-funds-and-donations', 'mosques-and-waqf', 'Masjid Funds, Electricity & Donations', 'مسجد کا چندہ اور اخراجات', '#22D3EE', 2, 0),
  ('waqf-endowment-rules', 'mosques-and-waqf', 'Waqf Creation & Permanence Rules', 'وقف کے شرائط اور احکام', '#22D3EE', 3, 0),
  ('madrasah-and-charity-trusts', 'mosques-and-waqf', 'Madrasah & Public Charity Trusts', 'مدارس اور رفاہی اوقاف کے مسائل', '#22D3EE', 4, 0),
  ('mushaf-respect-and-disposal', 'mosques-and-waqf', 'Respect & Disposal of Sacred Texts', 'قرآن اور مقدس اوراق کا ادب', '#22D3EE', 5, 0),

  -- 28. aqeedah-and-blasphemy-rulings
  ('foundations-of-sunni-aqeedah', 'aqeedah-and-blasphemy-rulings', 'Essentials of Ahl-us-Sunnah Faith', 'ضروریاتِ دین اور عقائدِ اہلِ سنت', '#3B82F6', 1, 0),
  ('tawassul-intercession-and-barakah', 'aqeedah-and-blasphemy-rulings', 'Tawassul, Shafa''ah & Tabarruk', 'توسل، شفاعت اور تبرک کے احکام', '#3B82F6', 2, 0),
  ('words-of-kufr-and-tajdid-iman', 'aqeedah-and-blasphemy-rulings', 'Words of Kufr & Renewing Faith/Nikah', 'کفریہ کلمات اور تجدیدِ ایمان و نکاح', '#3B82F6', 3, 0),
  ('magic-astrology-and-taweez', 'aqeedah-and-blasphemy-rulings', 'Magic, Horoscopes, Ruqyah & Ta''weez', 'جادو، نجوم، دم اور تعویذ کے احکام', '#3B82F6', 4, 0),
  ('innovation-bidah-and-commemorations', 'aqeedah-and-blasphemy-rulings', 'Bid''ah Hasanah vs. Sayyi''ah & Gatherings', 'بدعت کی اقسام اور دینی محافل', '#3B82F6', 5, 0),

  -- 29. ethics-speech-and-media
  ('backbiting-slander-and-lying', 'ethics-speech-and-media', 'Backbiting, Slander & Truthfulness', 'غیبت، چغلی، بہتان اور جھوٹ', '#64748B', 1, 0),
  ('music-vocals-and-entertainment', 'ethics-speech-and-media', 'Musical Instruments, Naat & Nasheeds', 'موسیقی، دف، نعت اور تفریح', '#64748B', 2, 0),
  ('photography-video-and-social-media', 'ethics-speech-and-media', 'Photos, Video & Digital Content', 'تصویر، ویڈیو اور سوشل میڈیا', '#64748B', 3, 0),
  ('privacy-copyright-and-piracy', 'ethics-speech-and-media', 'Privacy, Software & Intellectual Property', 'پرائیویسی، کاپی رائٹ اور سافٹ ویئر', '#64748B', 4, 0),
  ('greetings-neighbors-and-gifts', 'ethics-speech-and-media', 'Salam, Neighbors & Social Conduct', 'سلام، پڑوسیوں کے حقوق اور معاشرت', '#64748B', 5, 0),

  -- 30. medical-and-contemporary-fiqh
  ('organ-blood-and-transfusions', 'medical-and-contemporary-fiqh', 'Blood Transfusion & Organ Donation', 'خون اور اعضاء کا عطیہ', '#06B6D4', 1, 0),
  ('contraception-ivf-and-abortion', 'medical-and-contemporary-fiqh', 'Family Planning, IVF & Abortion', 'منصوبہ بندی، آئی وی ایف اور اسقاطِ حمل', '#06B6D4', 2, 0),
  ('cosmetic-and-reconstructive-surgery', 'medical-and-contemporary-fiqh', 'Medical vs. Cosmetic Procedures', 'علاج اور کاسمیٹک سرجری کے احکام', '#06B6D4', 3, 0),
  ('life-support-autopsy-and-end-of-life', 'medical-and-contemporary-fiqh', 'Life Support, Autopsy & End-of-Life Care', 'وینٹی لیٹر، پوسٹ مارٹم اور آخری علاج', '#06B6D4', 4, 0),
  ('medicine-with-unlawful-ingredients', 'medical-and-contemporary-fiqh', 'Medicines Containing Impure Ingredients', 'حرام یا ناپاک اجزاء والی دوائیں', '#06B6D4', 5, 0)
ON CONFLICT(slug) DO UPDATE SET
  parent_slug = excluded.parent_slug,
  label_en = excluded.label_en,
  label_ur = excluded.label_ur,
  accent_color = excluded.accent_color,
  display_order = excluded.display_order,
  is_essential_topic = excluded.is_essential_topic;

-- -----------------------------------------------------------------------------
-- 3. 12 Hadith Topics (4 Portion 1 + 8 Portion 2)
-- -----------------------------------------------------------------------------
INSERT INTO hadith_topics (slug, portion, label_en, label_ur, subtitle_en, accent_color, display_order) VALUES
  -- Portion 1: aqeedah_foundations (4)
  ('azmat-e-mustafa', 'aqeedah_foundations', 'Azmat-e-Mustafa ﷺ', 'عظمتِ مصطفیٰ ﷺ', 'Prophetic rank, love, intercession & lofty status', '#D4AF37', 1),
  ('ahl-ul-bayt-and-sahabah', 'aqeedah_foundations', 'Ahl-ul-Bayt & Sahabah', 'اہلِ بیت اور صحابۂ کرام', 'Reverence for the Prophetic household and companions', '#14B8A6', 2),
  ('awliya-tawassul-tabarruk', 'aqeedah_foundations', 'Awliya, Tawassul & Tabarruk', 'اولیاء، توسل اور تبرک', 'Friends of Allah, supplication through means & blessings', '#8B5CF6', 3),
  ('al-sawad-al-azam', 'aqeedah_foundations', 'Al-Sawad al-A''zam', 'السواد الاعظم اور جماعت', 'Holding fast to the mainstream Sunni majority', '#3B82F6', 4),

  -- Portion 2: everyday_sunnah (8)
  ('iman-and-niyyah', 'everyday_sunnah', 'Iman & Niyyah', 'ایمان اور نیت', 'Sincerity of intention and branches of faith', '#38BDF8', 5),
  ('taharah-and-salah', 'everyday_sunnah', 'Taharah & Salah', 'طہارت اور نماز', 'Purification, congregation & excellence in prayer', '#6366F1', 6),
  ('ramadan-and-zakah', 'everyday_sunnah', 'Ramadan & Zakah', 'رمضان اور زکوٰۃ', 'Fasting, charity and generosity in Islam', '#F59E0B', 7),
  ('hajj-and-umrah', 'everyday_sunnah', 'Hajj & Umrah', 'حج اور عمرہ', 'Virtues and rites of the sacred pilgrimage', '#D97706', 8),
  ('akhlaq-and-character', 'everyday_sunnah', 'Akhlaq & Character', 'اخلاق اور کردار', 'Mercy, humility, patience and guarding the tongue', '#10B981', 9),
  ('parents-and-family', 'everyday_sunnah', 'Parents & Family', 'والدین اور خاندان', 'Kindness to parents, spouses, children & kin', '#EC4899', 10),
  ('halal-rizq-and-honesty', 'everyday_sunnah', 'Halal Rizq & Honesty', 'رزقِ حلال اور دیانت داری', 'Truthfulness in trade, trust and lawful earning', '#22C55E', 11),
  ('duas-azkar-and-quran', 'everyday_sunnah', 'Duas, Azkar & Quran', 'دعائیں، اذکار اور قرآن', 'Remembrance of Allah, Durood and virtues of recitation', '#06B6D4', 12)
ON CONFLICT(slug) DO UPDATE SET
  portion = excluded.portion,
  label_en = excluded.label_en,
  label_ur = excluded.label_ur,
  subtitle_en = excluded.subtitle_en,
  accent_color = excluded.accent_color,
  display_order = excluded.display_order;

-- -----------------------------------------------------------------------------
-- 4. All 6 Sihah Sitta Book Rows (is_published = 0 until Phase 5 ingests each)
-- -----------------------------------------------------------------------------
INSERT INTO hadith_books (
  slug, title_en, title_ur, title_ar, compiler_en, compiler_ur,
  collection_tier, total_hadiths, cover_accent_color, display_order, is_published
) VALUES
  ('sahih-bukhari', 'Sahih al-Bukhari', 'صحیح بخاری', 'صحيح البخاري', 'Imam Muhammad ibn Ismail al-Bukhari', 'امام محمد بن اسماعیل بخاری رحمۃ اللہ علیہ', 1, 7563, '#D4AF37', 1, 0),
  ('sahih-muslim', 'Sahih Muslim', 'صحیح مسلم', 'صحيح مسلم', 'Imam Muslim ibn al-Hajjaj al-Naysaburi', 'امام مسلم بن حجاج نیشاپوری رحمۃ اللہ علیہ', 1, 7563, '#14B8A6', 2, 0),
  ('sunan-abi-dawud', 'Sunan Abi Dawud', 'سنن ابی داؤد', 'سنن أبي داود', 'Imam Abu Dawud Sulayman al-Sijistani', 'امام ابو داؤد سلیمان سجستانی رحمۃ اللہ علیہ', 2, 5274, '#3B82F6', 3, 0),
  ('jami-tirmidhi', 'Jami'' at-Tirmidhi', 'جامع ترمذی', 'جامع الترمذي', 'Imam Abu Isa Muhammad at-Tirmidhi', 'امام ابو عیسیٰ محمد ترمذی رحمۃ اللہ علیہ', 2, 3956, '#8B5CF6', 4, 0),
  ('sunan-nasai', 'Sunan an-Nasa''i', 'سنن نسائی', 'سنن النسائي', 'Imam Ahmad ibn Shu''ayb an-Nasa''i', 'امام احمد بن شعیب نسائی رحمۃ اللہ علیہ', 2, 5758, '#10B981', 5, 0),
  ('sunan-ibn-majah', 'Sunan Ibn Majah', 'سنن ابن ماجہ', 'سنن ابن ماجه', 'Imam Muhammad ibn Yazid Ibn Majah', 'امام محمد بن یزید ابن ماجہ رحمۃ اللہ علیہ', 2, 4341, '#F59E0B', 6, 0)
ON CONFLICT(slug) DO UPDATE SET
  title_en = excluded.title_en,
  title_ur = excluded.title_ur,
  title_ar = excluded.title_ar,
  compiler_en = excluded.compiler_en,
  compiler_ur = excluded.compiler_ur,
  collection_tier = excluded.collection_tier,
  total_hadiths = excluded.total_hadiths,
  cover_accent_color = excluded.cover_accent_color,
  display_order = excluded.display_order;
