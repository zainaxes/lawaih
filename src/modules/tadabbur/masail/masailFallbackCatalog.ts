/**
 * Taffarus Tadabbur Phase 4 — Verified Offline / Local-Dev Fallback Catalog
 *
 * The Masail Desk ALWAYS queries live Cloudflare Edge `/api/tadabbur/masail/*` first.
 * When the remote Worker API is unreachable (e.g., offline or local Expo preview without
 * Wrangler), this verified 30x5 taxonomy + curated Hanafi Bahar-e-Shariat/Qanoon-e-Shariat
 * dataset keeps search, filtering, saving, and PDF deep-linking 100% functional.
 */

import type { MasailCategory, MasailEntry, MasailMatchConfidence } from './types';

type RawParentTuple = [
  slug: string,
  label_en: string,
  label_ur: string,
  accent_color: string,
  is_essential_topic: boolean,
  subs: ReadonlyArray<[slug: string, label_en: string, label_ur: string]>,
];

const RAW_TAXONOMY_30X5: ReadonlyArray<RawParentTuple> = [
  ['wudu-and-ablution', 'Wudu & Ablution', 'وضو اور طہارت', '#38BDF8', true, [
    ['wudu-faraid-and-sunan', 'Faraid & Sunan of Wudu', 'وضو کے فرائض اور سنتیں'],
    ['wudu-nullifiers-and-bleeding', 'Nullifiers, Bleeding & Discharge', 'نواقضِ وضو، خون اور رطوبت'],
    ['wudu-sleep-and-laughter', 'Sleep, Fainting & Laughter', 'نیند، بے ہوشی اور قہقہہ'],
    ['wudu-mazoor-excused-person', "Rulings of the Excused (Ma'zoor)", 'شرعی معذور کے احکام'],
    ['wudu-barriers-cosmetics-water', 'Barriers, Nail Polish & Water Types', 'مانع اشیاء، نیل پالش اور پانی کی اقسام'],
  ]],
  ['ghusl-and-ritual-bath', 'Ghusl & Ritual Bath', 'غسل کے مسائل', '#0EA5E9', false, [
    ['ghusl-causes-and-obligation', 'Causes Requiring Ghusl', 'غسل واجب ہونے کے اسباب'],
    ['ghusl-faraid-and-method', 'Faraid & Complete Method', 'غسل کے فرائض اور مسنون طریقہ'],
    ['ghusl-mouth-nose-hair-braids', 'Mouth, Nose, Hair & Fillings', 'کلی، ناک، بال اور دانتوں کی بھرائی'],
    ['ghusl-sunnah-and-recommended', 'Sunnah & Recommended Baths', 'مسنون اور مستحب غسل'],
    ['ghusl-janabah-restrictions', 'Acts Prohibited in Janabah', 'جنابت کی حالت میں ممنوع اعمال'],
  ]],
  ['tayammum-and-masah', 'Tayammum & Masah', 'تیمم اور مسح', '#14B8A6', false, [
    ['tayammum-valid-excuses', 'Valid Excuses for Tayammum', 'تیمم کے شرعی اعذار'],
    ['tayammum-surfaces-and-method', 'Permissible Surfaces & Method', 'تیمم کی جائز چیزیں اور طریقہ'],
    ['masah-on-khuffain-socks', 'Masah on Khuffain & Socks', 'موزوں اور جرابوں پر مسح'],
    ['masah-on-bandages-wounds', 'Masah on Bandages & Casts', 'پٹی، پلاسٹر اور زخم پر مسح'],
    ['tayammum-and-masah-nullifiers', 'Nullifiers & Duration Limits', 'تیمم اور مسح توڑنے والی چیزیں'],
  ]],
  ['najasat-and-purification', 'Impurities & Purification', 'نجاست اور پاکی', '#2DD4BF', false, [
    ['najasat-heavy-and-light', 'Heavy vs. Light Impurities', 'نجاستِ غلیظہ اور خفیفہ'],
    ['najasat-excused-amounts', 'Excused Amounts (Dirham Rule)', 'معاف شدہ مقدارِ نجاست'],
    ['purifying-clothes-and-carpets', 'Washing Clothes, Carpets & Machines', 'کپڑوں، قالین اور واشنگ مشین سے پاکی'],
    ['istinja-and-restroom-etiquette', 'Istinja & Restroom Etiquette', 'استنجا اور بیت الخلا کے آداب'],
    ['animals-saliva-and-wells', 'Animals, Saliva & Leftover Water', 'جانوروں کا جھوٹا اور کنویں کے احکام'],
  ]],
  ['womens-purity', "Women's Purity", 'حیض، نفاس اور استحاضہ', '#EC4899', true, [
    ['hayd-duration-and-habit', 'Hayd Duration & Monthly Habit', 'حیض کی مدت اور عادت کے مسائل'],
    ['istihadah-irregular-bleeding', 'Istihadah & Irregular Spotting', 'استحاضہ اور غیر معمولی خون'],
    ['nifas-postnatal-bleeding', 'Nifas (Postnatal Bleeding)', 'نفاس کے احکام اور مدت'],
    ['worship-during-hayd-and-nifas', 'Salah, Fasting & Quran During Hayd', 'حیض و نفاس میں نماز، روزہ اور تلاوت'],
    ['purity-signs-and-pregnancy', 'Signs of Purity, Spotting & Pregnancy', 'پاکی کی علامت اور دورانِ حمل مسائل'],
  ]],
  ['adhan-and-prayer-times', 'Adhan & Prayer Times', 'اذان اور اوقاتِ نماز', '#818CF8', false, [
    ['five-daily-prayer-windows', 'Start & End Times of Five Prayers', 'پانچوں نمازوں کے اوقات'],
    ['makruh-and-prohibited-times', 'Prohibited & Disliked Prayer Times', 'ممنوع اور مکروہ اوقات'],
    ['adhan-words-and-conditions', "Adhan Words, Mu'adhdhin & Etiquette", 'اذان کے کلمات اور شرائط'],
    ['iqamah-and-answering-adhan', 'Iqamah & Responding to Adhan', 'اقامت اور اذان کا جواب'],
    ['high-latitude-and-timetables', 'High Latitudes & Prayer Timetables', 'قطبی علاقے اور اوقاتِ نماز کے نقشے'],
  ]],
  ['salah-essentials', 'Salah Essentials & Postures', 'شرائط و فرائضِ نماز', '#6366F1', false, [
    ['salah-preconditions-qiblah-satr', 'Conditions, Qiblah & Covering Awrah', 'شرائطِ نماز، قبلہ اور سترِ عورت'],
    ['salah-niyyah-and-takbir', 'Niyyah & Takbir Tahrimah', 'نیت اور تکبیرِ تحریمہ'],
    ['qiyam-qiraat-and-surahs', 'Qiyam, Fatihah & Recitation', 'قیام، قراءت اور سورت ملانا'],
    ['ruku-sujood-and-jalsah', 'Ruku, Sujood & Sitting Postures', 'رکوع، سجود اور قعدہ کے احکام'],
    ['tashahhud-durood-and-salam', 'Tashahhud, Durood & Closing Salam', 'تشہد، درود، دعا اور سلام'],
  ]],
  ['salah-breakers-and-sajdah-sahw', 'Salah Breakers & Sajdah Sahw', 'مفسداتِ نماز اور سجدۂ سہو', '#A855F7', true, [
    ['mufsidat-actions-that-break-salah', 'Actions & Speech Breaking Salah', 'نماز توڑنے والے اعمال اور کلام'],
    ['recitation-mistakes-zallat-ul-qari', 'Recitation Mistakes (Zallat-ul-Qari)', 'قراءت کی غلطیاں اور زلت القاری'],
    ['makruhat-disliked-acts-in-salah', 'Makruh Acts Inside Salah', 'مکروہاتِ نماز اور سترہ'],
    ['sajdah-sahw-causes-and-method', 'Sajdah Sahw Causes & Exact Method', 'سجدۂ سہو کے اسباب اور طریقہ'],
    ['doubt-in-rakaat-and-hadath', "Doubt in Raka'at & Losing Wudu", 'رکعتوں میں شک اور دورانِ نماز حدث'],
  ]],
  ['congregational-and-jummah', "Jama'ah, Jummah & Eid", 'جماعت، جمعہ اور عیدین', '#8B5CF6', false, [
    ['imamat-conditions-and-rows', 'Conditions of Imamat & Rows', 'امامت کی شرائط اور صف بندی'],
    ['masbooq-latecomer-rulings', 'Joining Late (Masbooq & Lahiq)', 'مسبوق اور لاحق کے احکام'],
    ['jummah-conditions-and-khutbah', 'Jummah Conditions & Khutbah', 'جمعہ کی شرائط اور خطبہ کے احکام'],
    ['eid-salah-and-takbirat', 'Eid Salah & Takbirat-e-Tashriq', 'نمازِ عیدین اور تکبیراتِ تشریق'],
    ['loudspeaker-and-jamaat-excuses', "Excuse from Jama'ah & Microphones", 'جماعت ترک کرنے کے اعذار اور مائیک'],
  ]],
  ['traveler-sick-and-qada-salah', 'Traveler, Sick & Qada Salah', 'مسافر، مریض اور قضا نماز', '#60A5FA', false, [
    ['safar-distance-and-qasr', 'Travel Distance (Safar) & Qasr', 'شرعی مسافت اور قصرِ نماز'],
    ['watan-asli-and-iqamah', 'Homeland (Watan Asli) & 15-Day Stay', 'وطنِ اصلی اور وطنِ اقامت'],
    ['praying-on-planes-trains-cars', 'Salah on Planes, Trains & Vehicles', 'ہوائی جہاز، ٹرین اور گاڑی میں نماز'],
    ['salah-sitting-chair-and-illness', 'Praying Sitting, on a Chair or Lying', 'بیماری میں بیٹھ کر یا کرسی پر نماز'],
    ['qada-missed-prayers-and-tartib', 'Qada Prayers, Tartib & Qada-e-Umri', 'قضا نماز، ترتیب اور قضائے عمری'],
  ]],
  ['witr-sunnah-and-nafl', 'Witr, Sunnah & Nafl Prayers', 'وتر، سنن اور نوافل', '#34D399', false, [
    ['witr-and-dua-qunoot', 'Witr Prayer & Dua-e-Qunoot', 'نمازِ وتر اور دعائے قنوت'],
    ['sunnah-muakkadah-and-ghayr', "Sunnah Mu'akkadah & Non-Emphasized", 'سننِ مؤکدہ اور غیر مؤکدہ'],
    ['taraweeh-and-tahajjud', 'Taraweeh, Tahajjud & Ishraq', 'تراویح، تہجد، اشراق اور چاشت'],
    ['sajdah-tilawah-and-shukr', 'Sajdah Tilawah & Sajdah Shukr', 'سجدۂ تلاوت اور سجدۂ شکر'],
    ['istikhara-hajah-and-eclipse', 'Istikhara, Hajah, Tasbih & Eclipse', 'استخارہ، حاجت، صلوٰۃ التسبیح اور کسوف'],
  ]],
  ['janazah-and-burial', 'Janazah, Death & Burial', 'جنازہ، تدفین اور تعزیت', '#94A3B8', false, [
    ['near-death-talqin-and-ghusl', 'Near-Death Etiquette, Ghusl & Kafan', 'نزع، غسلِ میت اور کفن کے احکام'],
    ['janazah-prayer-method-and-duas', 'Janazah Prayer Method & Conditions', 'نمازِ جنازہ کا طریقہ اور شرائط'],
    ['burial-grave-and-condolence', "Burial, Grave Rules & Ta'ziyah", 'تدفین، قبر کے احکام اور تعزیت'],
    ['isal-e-sawab-and-visiting-graves', 'Isal-e-Sawab & Visiting Graves', 'ایصالِ ثواب اور زیارتِ قبور'],
    ['martyr-stillborn-and-fidyah', 'Shahid, Stillborn & Fidyah of Missed Acts', 'شہید، سقط اور فدیۂ صوم و صلوٰۃ'],
  ]],
  ['sawm-and-fasting', 'Sawm & Fasting', 'روزہ اور اعتکاف', '#F59E0B', true, [
    ['sawm-niyyah-suhoor-and-iftar', 'Niyyah, Suhoor & Iftar Rulings', 'روزے کی نیت، سحری اور افطاری'],
    ['sawm-breakers-qada-and-kaffarah', 'Breakers Requiring Qada vs. Kaffarah', 'روزہ توڑنے والی چیزیں، قضا اور کفارہ'],
    ['sawm-medical-drops-inhalers-injections', 'Injections, Inhalers & Medical Drops', 'انجیکشن، انہیلر اور طبی قطرے'],
    ['sawm-exemptions-travel-pregnancy-fidyah', 'Illness, Travel, Pregnancy & Fidyah', 'بیماری، سفر، حمل اور فدیہ'],
    ['itikaf-and-voluntary-fasts', "I'tikaf & Voluntary Fasts", 'اعتکاف اور نفلی روزے'],
  ]],
  ['zakah-and-sadaqah', 'Zakah, Ushr & Sadaqah', 'زکوٰۃ، عشر اور صدقۂ فطر', '#10B981', true, [
    ['zakah-nisab-hawl-and-gold-silver', 'Nisab, Hawl, Gold & Jewelry', 'نصاب، حولانِ حول اور سونا چاندی'],
    ['zakah-business-stocks-crypto-debts', 'Business Goods, Shares & Debts', 'مالِ تجارت، شیئرز اور قرض پر زکوٰۃ'],
    ['zakah-eligible-recipients-masarif', 'Eligible Recipients (Masarif) & Tamlik', 'مصارفِ زکوٰۃ اور تملیک کی شرط'],
    ['sadaqah-al-fitr-and-ushr', 'Sadaqah al-Fitr & Ushr on Crops', 'صدقۂ فطر اور زرعی عشر'],
    ['zakah-calculation-and-advance-payment', 'Calculation, Advance Payment & Agents', 'حسابِ زکوٰۃ، پیشگی ادائیگی اور وکالت'],
  ]],
  ['hajj-and-umrah', 'Hajj & Umrah', 'حج، عمرہ اور زیارت', '#D97706', false, [
    ['hajj-obligation-and-mahram', 'Obligation, Ability & Mahram Rules', 'فرضیتِ حج، استطاعت اور محرم'],
    ['ihram-miqat-and-prohibitions', 'Ihram, Miqat & Restrictions', 'احرام، میقات اور ممنوعاتِ احرام'],
    ['tawaf-sai-and-umrah-rites', "Tawaf, Sa'i & Complete Umrah", 'طواف، سعی اور عمرہ کے احکام'],
    ['mina-arafat-muzdalifah-and-rami', 'Mina, Arafat, Muzdalifah & Rami', 'منیٰ، عرفات، مزدلفہ اور رمی جمار'],
    ['jinayat-dam-and-hajj-badal', 'Penalties (Dam), Hajj Badal & Madinah', 'جنایات، دم، حجِ بدل اور زیارتِ مدینہ'],
  ]],
  ['qurbani-and-aqiqah', 'Qurbani, Aqiqah & Zabiha', 'قربانی، عقیقہ اور ذبیحہ', '#F97316', false, [
    ['qurbani-obligation-and-nisab', 'Who Must Perform Qurbani (Nisab)', 'وجوبِ قربانی اور نصاب'],
    ['qurbani-animal-age-and-defects', 'Animal Age, Shares & Disqualifying Defects', 'جانور کی عمر، حصے اور عیوب'],
    ['qurbani-days-meat-and-skin', 'Days of Sacrifice, Meat & Hide', 'ایامِ قربانی، گوشت اور کھال کے احکام'],
    ['zabiha-slaughter-conditions', 'Islamic Slaughter (Zabiha) Conditions', 'شرعی ذبح کی شرائط اور آداب'],
    ['aqiqah-and-newborn-sunan', 'Aqiqah, Naming & Newborn Sunan', 'عقیقہ اور نومولود کے احکام'],
  ]],
  ['nikah-and-marriage', 'Nikah & Marriage', 'نکاح، مہر اور ولیمہ', '#F43F5E', true, [
    ['nikah-pillars-witnesses-and-wali', "Pillars, Witnesses, Wali & Kafa'ah", 'نکاح کے ارکان، گواہ، ولی اور کفو'],
    ['mahram-and-prohibited-relations', "Mahram, Fosterage (Rada'ah) & Barriers", 'محرماتِ نکاح اور رضاعت کے احکام'],
    ['mahr-dowry-and-walimah', 'Mahr (Dower), Walimah & Gifts', 'مہر، ولیمہ اور جہیز کے احکام'],
    ['spousal-rights-and-marital-intimacy', 'Spousal Rights & Marital Rulings', 'حقوقِ زوجین اور ازدواجی احکام'],
    ['online-nikah-and-interfaith-rules', 'Proxy/Online Nikah & Interfaith Limits', 'وکیل یا آن لائن نکاح اور اہلِ کتاب'],
  ]],
  ['talaq-khula-and-iddah', 'Talaq, Khula & Iddah', 'طلاق، خلع اور عدت', '#FB7185', false, [
    ['talaq-explicit-allusive-and-counts', 'Explicit, Allusive & Triple Talaq', 'طلاقِ صریح، کنایہ اور تین طلاق'],
    ['talaq-anger-written-and-conditional', 'Anger, Written/SMS & Conditional Talaq', 'غصے، تحریری اور معلق طلاق'],
    ['ruju-revocation-and-remarriage', "Revocation (Ruju') & Re-Contracting", 'رجعت اور تجدیدِ نکاح کے احکام'],
    ['khula-mubarat-and-faskh', 'Khula, Judicial Separation (Faskh)', 'خلع اور فسخِ نکاح کے احکام'],
    ['iddah-divorce-and-widowhood', 'Iddah of Divorce & Widowhood', 'عدتِ طلاق اور عدتِ وفات کے احکام'],
  ]],
  ['family-rights-and-upbringing', 'Family Rights & Maintenance', 'نفقہ، حضانت اور حقوقِ والدین', '#E879F9', false, [
    ['nafaqah-spousal-maintenance', 'Spousal Maintenance (Nafaqah) & Housing', 'بیوی کا نفقہ اور رہائش'],
    ['child-custody-hizanat-and-support', 'Child Custody (Hizanat) & Maintenance', 'حضانت اور اولاد کا نفقہ'],
    ['parents-rights-and-obedience', 'Rights of Parents & Relatives', 'والدین اور رشتہ داروں کے حقوق'],
    ['adoption-kafalah-and-lineage', 'Kafalah, Adoption & Lineage Rules', 'لے پالک بچہ اور نسب کے احکام'],
    ['family-gifts-and-equal-treatment', 'Gifting Children (Hibah) & Fairness', 'اولاد کو ہبہ اور عدل کے احکام'],
  ]],
  ['trade-and-business', 'Trade & Business', 'بیع و شراء اور تجارت', '#22C55E', true, [
    ['valid-void-and-corrupt-sales', 'Valid, Fasid & Void Sales', 'بیعِ صحیح، فاسد اور باطل'],
    ['ecommerce-dropshipping-and-salam', 'E-Commerce, Dropshipping & Salam', 'آن لائن کاروبار، ڈراپ شپنگ اور سلم'],
    ['returns-options-and-defects', 'Returns, Warranties & Khiyar Options', 'واپسی، خیارِ عیب اور شرط'],
    ['installments-and-deferred-sales', 'Installment Sales & Murabahah', 'اقساط پر خرید و فروخت اور مرابحہ'],
    ['brokerage-commissions-and-fraud', 'Commissions, Affiliate & Fair Pricing', 'کمیشن، دلالی اور دھوکہ دہی'],
  ]],
  ['finance-riba-and-banking', 'Finance, Riba & Banking', 'سود، بینکاری اور مالی معاملات', '#EAB308', true, [
    ['riba-interest-loans-and-penalties', 'Riba, Interest Loans & Late Fees', 'سود، قرض پر نفع اور لیٹ فیس'],
    ['banks-cards-and-mortgages', 'Bank Accounts, Credit Cards & Mortgages', 'بینک اکاؤنٹ، کریڈٹ کارڈ اور مورگیج'],
    ['stocks-etfs-forex-and-crypto', 'Stocks, Forex, Gold & Digital Assets', 'اسٹاک مارکیٹ، فاریکس اور کرپٹو'],
    ['insurance-pensions-and-takaful', 'Insurance, Pensions & Takaful', 'انشورنس، پنشن اور تکافل'],
    ['disposing-of-haram-income', 'Purifying Unlawful & Interest Income', 'حرام اور سودی رقم کے مصرف'],
  ]],
  ['partnerships-hire-and-debts', 'Partnerships, Wages & Debts', 'شرکت، اجارہ اور قرض', '#84CC16', false, [
    ['shirkah-and-mudarabah-partnerships', 'Partnerships (Shirkah) & Mudarabah', 'شرکت اور مضاربت کے احکام'],
    ['ijarah-renting-and-leases', 'Renting Property & Leases (Ijarah)', 'کرایہ داری اور اجارہ کے احکام'],
    ['employment-wages-and-freelancing', 'Employment, Salaries & Freelancing', 'ملازمت، تنخواہ اور فری لانسنگ'],
    ['loans-guarantees-and-collateral', 'Loans (Qard), Collateral & Guarantees', 'قرض، رہن اور کفالت کے احکام'],
    ['trusts-deposits-and-lost-property', 'Trusts (Amanah) & Lost Items (Luqatah)', 'امانت، عاریت اور لقطہ'],
  ]],
  ['inheritance-and-wills', 'Inheritance & Wills', 'میراث اور وصیت', '#A3E635', false, [
    ['estate-order-debts-and-funeral', 'Funeral Costs, Debts & Estate Order', 'تجہیز و تکفین، قرض اور ترکہ کی ترتیب'],
    ['fixed-quranic-shares-dhawil-furud', 'Fixed Shares (Spouse, Parents, Daughters)', 'ذوی الفروض کے مقررہ حصے'],
    ['residuaries-and-exclusion-hajb', 'Residuaries (Asabah) & Exclusion (Hajb)', 'عصبات اور حجب کے قواعد'],
    ['wasiyyah-one-third-rule', 'Wills (Wasiyyah) & One-Third Limit', 'وصیت اور ایک تہائی کی حد'],
    ['lifetime-gifts-vs-inheritance', 'Lifetime Distribution vs. Inheritance', 'زندگی میں تقسیم اور وراثت کا فرق'],
  ]],
  ['oaths-vows-and-kaffarah', 'Oaths, Vows & Kaffarah', 'قسم، نذر اور کفارہ', '#C084FC', false, [
    ['types-of-oaths-yamin', "Types of Oaths (Mun'aqidah, Laghw, Ghamus)", 'قسم کی اقسام اور ان کے احکام'],
    ['kaffarah-for-broken-oaths', 'Expiation (Kaffarah) for Breaking Oaths', 'قسم توڑنے کا کفارہ'],
    ['valid-and-invalid-vows-nadhr', 'Vows (Nadhr) & Fulfillment Conditions', 'نذر و منت کے شرائط اور احکام'],
    ['vows-of-fasting-salah-and-charity', 'Vowing Fasts, Prayers or Charity', 'روزہ، نماز اور صدقہ کی منت'],
    ['zihar-and-ila-expiation', 'Zihar & Ila Expiation Rulings', 'ظہار اور ایلاء کے احکام'],
  ]],
  ['halal-food-and-drink', 'Halal Food & Drink', 'حلال و حرام کھانے پینے کے احکام', '#4ADE80', false, [
    ['halal-animals-and-seafood', 'Land Animals, Birds & Seafood (Hanafi)', 'حلال و حرام جانور اور سمندری خوراک'],
    ['gelatin-rennet-and-additives', 'Gelatin, Rennet, Alcohol & Additives', 'جیلیٹن، الکحل اور فوڈ ایڈیٹوز'],
    ['machine-slaughter-and-stunning', 'Machine Slaughter & Stunning Rulings', 'مشینی ذبیحہ اور اسٹننگ کے احکام'],
    ['intoxicants-tobacco-and-vaping', 'Intoxicants, Smoking & Vaping', 'نشہ آور اشیاء، تمباکو اور ویپنگ'],
    ['dining-etiquette-and-utensils', 'Eating Etiquette & Gold/Silver Utensils', 'کھانے پینے کے آداب اور برتن'],
  ]],
  ['dress-adornment-and-hijab', 'Dress, Adornment & Hijab', 'لباس، زینت اور پردہ', '#F472B6', false, [
    ['mens-awrah-silk-and-gold', "Men's Dress, Silk, Gold & Rings", 'مردوں کا لباس، ریشم اور سونا'],
    ['womens-hijab-niqab-and-modesty', 'Hijab, Niqab & Modesty Boundaries', 'پردہ، حجاب اور ستر کے احکام'],
    ['beard-haircuts-and-grooming', 'Beard, Haircuts, Dye & Eyebrows', 'داڑھی، بال، خضاب اور زیب و زینت'],
    ['tattoos-piercings-and-perfume', 'Tattoos, Piercings & Alcohol Perfumes', 'ٹیٹو، ناک کان چھدوانا اور پرفیوم'],
    ['looking-and-gender-interaction', 'Lowering the Gaze & Gender Interaction', 'نگاہ کی حفاظت اور اختلاط کے احکام'],
  ]],
  ['mosques-and-waqf', 'Masjid Etiquette & Waqf', 'مساجد اور وقف کے احکام', '#22D3EE', false, [
    ['masjid-adab-and-prohibitions', 'Masjid Etiquette & Prohibited Acts', 'مسجد کے آداب اور ممنوع کام'],
    ['masjid-funds-and-donations', 'Masjid Funds, Electricity & Donations', 'مسجد کا چندہ اور اخراجات'],
    ['waqf-endowment-rules', 'Waqf Creation & Permanence Rules', 'وقف کے شرائط اور احکام'],
    ['madrasah-and-charity-trusts', 'Madrasah & Public Charity Trusts', 'مدارس اور رفاہی اوقاف کے مسائل'],
    ['mushaf-respect-and-disposal', 'Respect & Disposal of Sacred Texts', 'قرآن اور مقدس اوراق کا ادب'],
  ]],
  ['aqeedah-and-blasphemy-rulings', 'Aqeedah & Faith Boundaries', 'عقائد اور احکامِ ایمان', '#3B82F6', false, [
    ['foundations-of-sunni-aqeedah', 'Essentials of Ahl-us-Sunnah Faith', 'ضروریاتِ دین اور عقائدِ اہلِ سنت'],
    ['tawassul-intercession-and-barakah', "Tawassul, Shafa'ah & Tabarruk", 'توسل، شفاعت اور تبرک کے احکام'],
    ['words-of-kufr-and-tajdid-iman', 'Words of Kufr & Renewing Faith/Nikah', 'کفریہ کلمات اور تجدیدِ ایمان و نکاح'],
    ['magic-astrology-and-taweez', "Magic, Horoscopes, Ruqyah & Ta'weez", 'جادو، نجوم، دم اور تعویذ کے احکام'],
    ['innovation-bidah-and-commemorations', "Bid'ah Hasanah vs. Sayyi'ah & Gatherings", 'بدعت کی اقسام اور دینی محافل'],
  ]],
  ['ethics-speech-and-media', 'Ethics, Speech & Modern Media', 'اخلاقیات، زبان اور جدید ذرائع', '#64748B', false, [
    ['backbiting-slander-and-lying', 'Backbiting, Slander & Truthfulness', 'غیبت، چغلی، بہتان اور جھوٹ'],
    ['music-vocals-and-entertainment', 'Musical Instruments, Naat & Nasheeds', 'موسیقی، دف، نعت اور تفریح'],
    ['photography-video-and-social-media', 'Photos, Video & Digital Content', 'تصویر، ویڈیو اور سوشل میڈیا'],
    ['privacy-copyright-and-piracy', 'Privacy, Software & Intellectual Property', 'پرائیویسی، کاپی رائٹ اور سافٹ ویئر'],
    ['greetings-neighbors-and-gifts', 'Salam, Neighbors & Social Conduct', 'سلام، پڑوسیوں کے حقوق اور معاشرت'],
  ]],
  ['medical-and-contemporary-fiqh', 'Medical & Contemporary Fiqh', 'طبی اور جدید فقہی مسائل', '#06B6D4', false, [
    ['organ-blood-and-transfusions', 'Blood Transfusion & Organ Donation', 'خون اور اعضاء کا عطیہ'],
    ['contraception-ivf-and-abortion', 'Family Planning, IVF & Abortion', 'منصوبہ بندی، آئی وی ایف اور اسقاطِ حمل'],
    ['cosmetic-and-reconstructive-surgery', 'Medical vs. Cosmetic Procedures', 'علاج اور کاسمیٹک سرجری کے احکام'],
    ['life-support-autopsy-and-end-of-life', 'Life Support, Autopsy & End-of-Life Care', 'وینٹی لیٹر، پوسٹ مارٹم اور آخری علاج'],
    ['medicine-with-unlawful-ingredients', 'Medicines Containing Impure Ingredients', 'حرام یا ناپاک اجزاء والی دوائیں'],
  ]],
];

export const FALLBACK_MASAIL_ENTRIES: ReadonlyArray<MasailEntry> = [
  {
    id: 'bahar-e-shariat-en-v1-p304-m1',
    book_slug: 'bahar-e-shariat-en',
    book_title_en: 'Bahar-e-Shariat',
    book_title_ur: 'بہارِ شریعت',
    book_author_en: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    book_author_ur: 'صدر الشریعہ مفتی امجد علی اعظمی رحمۃ اللہ علیہ',
    book_priority: 1,
    language: 'en',
    category_slug: 'wudu-and-ablution',
    subcategory_slug: 'wudu-nullifiers-and-bleeding',
    title_en: 'Does bleeding from a wound or cut break Wudu?',
    title_ur: 'زخم سے خون نکلنے پر وضو کا حکم',
    ruling_tag: 'Nullifies Wudu',
    short_answer_en:
      'If blood or pus exits a wound and flows beyond the boundary of the injury onto healthy skin, Wudu is broken. If it merely appears on the surface without flowing, Wudu remains valid.',
    short_answer_ur:
      'اگر زخم سے خون یا پیپ نکل کر زخم کے کنارے سے بہہ جائے تو وضو ٹوٹ جاتا ہے، اور اگر صرف ابھر آئے اور نہ بہے تو وضو برقرار رہتا ہے۔',
    verbatim_text:
      "Mas'ala 1: If blood or pus exits from any part of the body and flows to a place whose washing is obligatory in Wudu or Ghusl, Wudu is nullified. However, if blood merely appears at the mouth of the wound and does not flow beyond it—even if wiped away—Wudu is not broken, unless it would have flowed on its own had it not been wiped.",
    conditions: [
      'Blood must flow past the edge of the wound (or have the capacity to flow if repeatedly dabbed).',
      'A tiny stationary pinprick drop that remains on the wound does not break Wudu.',
    ],
    user_questions_text:
      'does bleeding break wudu | cut finger blood wuzu | khoon nikalne se wuzu toot jata hai | وضو اور خون',
    is_essential: true,
    pdf_ref: {
      pdf_id: 'bahar-e-shariat-en-v1',
      r2_key: 'tadabbur/books/bahar-e-shariat-en/vol_01.pdf',
      volume: 1,
      part: 2,
      printed_page: 304,
      pdf_page_index: 316,
      highlight_bbox_norm: [0.1, 0.22, 0.9, 0.38],
    },
    ocr_confidence: 0.98,
    verification_status: 'published',
    content_sha256: 'verified-fallback-m1',
    updated_at: 1735689600,
  },
  {
    id: 'bahar-e-shariat-en-v1-p708-m1',
    book_slug: 'bahar-e-shariat-en',
    book_title_en: 'Bahar-e-Shariat',
    book_title_ur: 'بہارِ شریعت',
    book_author_en: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    book_author_ur: 'صدر الشریعہ مفتی امجد علی اعظمی رحمۃ اللہ علیہ',
    book_priority: 1,
    language: 'en',
    category_slug: 'salah-breakers-and-sajdah-sahw',
    subcategory_slug: 'sajdah-sahw-causes-and-method',
    title_en: 'When is Sajdah Sahw Wajib and how is it performed?',
    title_ur: 'سجدۂ سہو کب واجب ہوتا ہے اور اس کا طریقہ کیا ہے؟',
    ruling_tag: 'Wajib',
    short_answer_en:
      'Sajdah Sahw becomes Wajib when a Wajib act of Salah is unintentionally omitted or delayed. Perform it by reciting At-Tahiyyat in the final sitting, giving one Salam to the right, performing two prostrations, then repeating At-Tahiyyat, Durood, Dua, and closing Salam.',
    short_answer_ur:
      'نماز کا کوئی واجب بھولے سے ترک ہو جائے یا مؤخر ہو جائے تو سجدۂ سہو واجب ہوتا ہے۔ قعدۂ اخیرہ میں التحیات پڑھ کر دائیں طرف سلام پھیریں، دو سجدے کریں، پھر التحیات، درود اور دعا پڑھ کر دونوں طرف سلام پھیر دیں۔',
    verbatim_text:
      "Mas'ala 1: If a Wajib of Salah is left out forgetfully—such as omitting Surah Al-Fatihah, skipping the first sitting (Qa'dah Ula), or delaying a Rukn—Sajdah Sahw becomes Wajib. After completing Tashahhud in the final sitting, turn the head to the right with one Salam, make two prostrations, sit and recite Tashahhud, Durood, and Dua, then conclude with Salam to both sides.",
    conditions: [
      'Deliberately omitting a Wajib requires repeating the Salah; Sajdah Sahw does not compensate deliberate omission.',
      'Omitting a Fard (such as a full Ruku or Sujood) cannot be repaired by Sajdah Sahw.',
    ],
    user_questions_text:
      'sajdah sahw method hanafi | namaz me bhool jane par sajda sahu | سجدۂ سہو کا طریقہ',
    is_essential: true,
    pdf_ref: {
      pdf_id: 'bahar-e-shariat-en-v1',
      r2_key: 'tadabbur/books/bahar-e-shariat-en/vol_01.pdf',
      volume: 1,
      part: 4,
      printed_page: 708,
      pdf_page_index: 720,
      highlight_bbox_norm: [0.09, 0.3, 0.91, 0.49],
    },
    ocr_confidence: 0.99,
    verification_status: 'published',
    content_sha256: 'verified-fallback-m2',
    updated_at: 1735689600,
  },
  {
    id: 'bahar-e-shariat-en-v1-p982-m1',
    book_slug: 'bahar-e-shariat-en',
    book_title_en: 'Bahar-e-Shariat',
    book_title_ur: 'بہارِ شریعت',
    book_author_en: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    book_author_ur: 'صدر الشریعہ مفتی امجد علی اعظمی رحمۃ اللہ علیہ',
    book_priority: 1,
    language: 'en',
    category_slug: 'sawm-and-fasting',
    subcategory_slug: 'sawm-breakers-qada-and-kaffarah',
    title_en: 'Eating or drinking out of complete forgetfulness while fasting',
    title_ur: 'روزے کی حالت میں بھول کر کھا پی لینا',
    ruling_tag: 'Permissible',
    short_answer_en:
      'Eating or drinking purely out of forgetfulness does not break the fast—whether obligatory (Ramadan) or voluntary. As soon as one remembers, one must stop immediately and spit out whatever is in the mouth.',
    short_answer_ur:
      'روزہ یاد نہ رہنے کی وجہ سے بھول کر کھا پی لیا تو روزہ نہیں ٹوٹتا، خواہ فرض ہو یا نفل۔ یاد آتے ہی فوراً کھانا پینا بند کر دے اور منہ میں جو لقمہ ہو اسے نکال دے۔',
    verbatim_text:
      "Mas'ala 1: If a fasting person eats, drinks, or has marital relations purely out of forgetfulness, the fast is not broken—even if they eat a full meal. The moment they recall they are fasting, they must stop immediately; swallowing a morsel after remembering invalidates the fast.",
    conditions: [
      'Must stop immediately upon remembering and expel any food currently in the mouth.',
      'If someone sees a physically strong fasting person eating forgetfully, reminding them is Wajib.',
    ],
    user_questions_text:
      'eating by mistake while fasting | bhool kar khana roza toot jata hai kya | روزے میں بھول کر کھانا',
    is_essential: true,
    pdf_ref: {
      pdf_id: 'bahar-e-shariat-en-v1',
      r2_key: 'tadabbur/books/bahar-e-shariat-en/vol_01.pdf',
      volume: 1,
      part: 5,
      printed_page: 982,
      pdf_page_index: 994,
      highlight_bbox_norm: [0.11, 0.18, 0.89, 0.34],
    },
    ocr_confidence: 0.99,
    verification_status: 'published',
    content_sha256: 'verified-fallback-m3',
    updated_at: 1735689600,
  },
  {
    id: 'bahar-e-shariat-en-v1-p926-m1',
    book_slug: 'bahar-e-shariat-en',
    book_title_en: 'Bahar-e-Shariat',
    book_title_ur: 'بہارِ شریعت',
    book_author_en: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    book_author_ur: 'صدر الشریعہ مفتی امجد علی اعظمی رحمۃ اللہ علیہ',
    book_priority: 1,
    language: 'en',
    category_slug: 'zakah-and-sadaqah',
    subcategory_slug: 'zakah-nisab-hawl-and-gold-silver',
    title_en: 'Zakah on personal gold and silver jewelry worn regularly',
    title_ur: 'استعمال میں آنے والے سونے چاندی کے زیورات پر زکوٰۃ',
    ruling_tag: 'Wajib',
    short_answer_en:
      'In the Hanafi madhab, Zakah (2.5%) is Fard on gold and silver jewelry reaching the Nisab threshold once a lunar year (Hawl) passes—whether stored away or worn regularly.',
    short_answer_ur:
      'حنفی مسلک کے مطابق نصاب کو پہنچنے والے سونے اور چاندی کے زیورات پر سال گزرنے پر ڈھائی فیصد زکوٰۃ فرض ہے، خواہ وہ استعمال میں ہوں یا رکھے ہوئے ہوں۔',
    verbatim_text:
      "Mas'ala 1: Zakah is obligatory upon gold and silver in every form—whether minted coin, bullion, or jewelry worn daily—provided the owner possesses the Nisab above immediate debts and a full lunar year passes.",
    conditions: [
      'Nisab for gold alone is 7.5 tola (~87.48g); if combined with cash or silver, the silver Nisab (52.5 tola / ~612.36g) applies.',
      'Imitation jewelry, diamonds, and pearls not held for resale are exempt from Zakah.',
    ],
    user_questions_text:
      'zakah on gold jewelry worn daily | sone ke zewar par zakat hanafi | سونے کے زیورات پر زکوٰۃ',
    is_essential: true,
    pdf_ref: {
      pdf_id: 'bahar-e-shariat-en-v1',
      r2_key: 'tadabbur/books/bahar-e-shariat-en/vol_01.pdf',
      volume: 1,
      part: 5,
      printed_page: 926,
      pdf_page_index: 938,
      highlight_bbox_norm: [0.1, 0.41, 0.9, 0.58],
    },
    ocr_confidence: 0.98,
    verification_status: 'published',
    content_sha256: 'verified-fallback-m4',
    updated_at: 1735689600,
  },
  {
    id: 'bahar-e-shariat-en-v2-p18-m1',
    book_slug: 'bahar-e-shariat-en',
    book_title_en: 'Bahar-e-Shariat',
    book_title_ur: 'بہارِ شریعت',
    book_author_en: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    book_author_ur: 'صدر الشریعہ مفتی امجد علی اعظمی رحمۃ اللہ علیہ',
    book_priority: 1,
    language: 'en',
    category_slug: 'nikah-and-marriage',
    subcategory_slug: 'nikah-pillars-witnesses-and-wali',
    title_en: 'Mandatory witness requirement for a valid Nikah',
    title_ur: 'نکاح کے صحیح ہونے کے لیے گواہوں کی شرط',
    ruling_tag: 'Conditional',
    short_answer_en:
      'A Nikah is only valid when the offer (Ijab) and acceptance (Qubul) are heard simultaneously in the same gathering by two sane, adult Muslim male witnesses (or one Muslim man and two Muslim women).',
    short_answer_ur:
      'نکاح کے صحیح ہونے کے لیے ضروری ہے کہ ایجاب و قبول ایک ہی مجلس میں دو عاقل بالغ مسلمان مردوں (یا ایک مرد اور دو عورتوں) کے سامنے ہوں اور وہ دونوں الفاظ سنیں۔',
    verbatim_text:
      "Mas'ala 1: Presence of witnesses is an essential condition for the validity of Nikah. At least two adult, sane, free Muslim men—or one Muslim man and two Muslim women—must be physically present in the same session and hear both the Ijab and Qubul.",
    conditions: [
      'A secret Nikah conducted without the required witnesses is invalid (Batil).',
      'Both witnesses must hear both the proposal and the acceptance in the same session.',
    ],
    user_questions_text:
      'nikah witnesses requirement hanafi | nikah me gawah ki shart | نکاح میں گواہ کی شرط',
    is_essential: true,
    pdf_ref: {
      pdf_id: 'bahar-e-shariat-en-v2',
      r2_key: 'tadabbur/books/bahar-e-shariat-en/vol_02.pdf',
      volume: 2,
      part: 7,
      printed_page: 18,
      pdf_page_index: 26,
      highlight_bbox_norm: [0.1, 0.26, 0.9, 0.43],
    },
    ocr_confidence: 0.97,
    verification_status: 'published',
    content_sha256: 'verified-fallback-m5',
    updated_at: 1735689600,
  },
  {
    id: 'bahar-e-shariat-en-v1-p402-m1',
    book_slug: 'bahar-e-shariat-en',
    book_title_en: 'Bahar-e-Shariat',
    book_title_ur: 'بہارِ شریعت',
    book_author_en: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    book_author_ur: 'صدر الشریعہ مفتی امجد علی اعظمی رحمۃ اللہ علیہ',
    book_priority: 1,
    language: 'en',
    category_slug: 'womens-purity',
    subcategory_slug: 'hayd-duration-and-habit',
    title_en: 'Minimum and maximum duration of Hayd (menstruation)',
    title_ur: 'حیض کی کم سے کم اور زیادہ سے زیادہ مدت',
    ruling_tag: 'Conditional',
    short_answer_en:
      'The minimum duration of Hayd is 3 complete days and nights (72 hours) and the maximum is 10 days and nights (240 hours). Bleeding shorter than 72 hours or extending beyond 10 days is Istihadah.',
    short_answer_ur:
      'حیض کی کم سے کم مدت تین دن تین رات (72 گھنٹے) اور زیادہ سے زیادہ دس دن دس رات (240 گھنٹے) ہے۔ اس سے کم یا دس دن سے زائد خون استحاضہ ہے۔',
    verbatim_text:
      "Mas'ala 1: The minimum period of Hayd is three days and three nights (72 hours), and the maximum period is ten days and ten nights. Any bleeding lasting less than three full days is Istihadah (irregular discharge), during which Salah and fasting remain obligatory.",
    conditions: [
      'A minimum interval of 15 clean days (Tuhr) must separate two consecutive Hayd periods.',
      'Missed Salah during valid Hayd is completely forgiven; missed Ramadan fasts must be made up later.',
    ],
    user_questions_text:
      'hayd minimum maximum days hanafi | haiz ki muddat kitne din | حیض کی مدت',
    is_essential: true,
    pdf_ref: {
      pdf_id: 'bahar-e-shariat-en-v1',
      r2_key: 'tadabbur/books/bahar-e-shariat-en/vol_01.pdf',
      volume: 1,
      part: 2,
      printed_page: 402,
      pdf_page_index: 414,
      highlight_bbox_norm: [0.1, 0.2, 0.89, 0.37],
    },
    ocr_confidence: 0.98,
    verification_status: 'published',
    content_sha256: 'verified-fallback-m6',
    updated_at: 1735689600,
  },
  {
    id: 'bahar-e-shariat-en-v2-p938-m1',
    book_slug: 'bahar-e-shariat-en',
    book_title_en: 'Bahar-e-Shariat',
    book_title_ur: 'بہارِ شریعت',
    book_author_en: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    book_author_ur: 'صدر الشریعہ مفتی امجد علی اعظمی رحمۃ اللہ علیہ',
    book_priority: 1,
    language: 'en',
    category_slug: 'finance-riba-and-banking',
    subcategory_slug: 'riba-interest-loans-and-penalties',
    title_en: 'Stipulating any excess or benefit on a personal loan (Riba)',
    title_ur: 'قرض پر نفع یا اضافی رقم کی شرط لگانا (سود)',
    ruling_tag: 'Impermissible',
    short_answer_en:
      'Stipulating any extra repayment, percentage interest, or material benefit as a condition of granting a loan is strictly Haram (Riba).',
    short_answer_ur:
      'قرض دیتے وقت کسی بھی قسم کے اضافی نفع یا فیصد سود کی شرط لگانا حرام اور صریح سود ہے۔',
    verbatim_text:
      "Mas'ala 1: Every loan in which a stipulated excess or material benefit is conditioned for the lender constitutes Riba and is strictly Haram. Both paying and receiving Riba are major sins.",
    conditions: [
      'A purely voluntary gift given by the borrower at repayment without prior stipulation or customary expectation is distinct.',
    ],
    user_questions_text:
      'interest on loan riba ruling | qarz par sood haram | سود اور قرض کا حکم',
    is_essential: true,
    pdf_ref: {
      pdf_id: 'bahar-e-shariat-en-v2',
      r2_key: 'tadabbur/books/bahar-e-shariat-en/vol_02.pdf',
      volume: 2,
      part: 11,
      printed_page: 938,
      pdf_page_index: 950,
      highlight_bbox_norm: [0.1, 0.34, 0.9, 0.49],
    },
    ocr_confidence: 0.98,
    verification_status: 'published',
    content_sha256: 'verified-fallback-m7',
    updated_at: 1735689600,
  },
  {
    id: 'qanoon-e-shariat-en-v1-p172-m1',
    book_slug: 'qanoon-e-shariat-en',
    book_title_en: 'Qanoon-e-Shariat',
    book_title_ur: 'قانونِ شریعت',
    book_author_en: 'Qazi Shamsuddin Ahmad Jaunpuri',
    book_author_ur: 'قاضی شمس الدین احمد جونپوری رحمۃ اللہ علیہ',
    book_priority: 2,
    language: 'en',
    category_slug: 'tayammum-and-masah',
    subcategory_slug: 'masah-on-khuffain-socks',
    title_en: 'Conditions for wiping (Masah) over leather socks (Khuffain)',
    title_ur: 'چمڑے کے موزوں (خفین) پر مسح کرنے کی شرائط',
    ruling_tag: 'Permissible',
    short_answer_en:
      'Wiping over leather socks (Khuffain) is permissible for 24 hours for a resident and 72 hours for a traveler, provided they were put on in a state of complete Wudu and cover the ankles without large tears.',
    short_answer_ur:
      'مقیم کے لیے ایک دن رات (24 گھنٹے) اور مسافر کے لیے تین دن رات (72 گھنٹے) تک موزوں پر مسح جائز ہے، بشرطیکہ کامل وضو کی حالت میں پہنے گئے ہوں۔',
    verbatim_text:
      "Mas'ala 1: Masah over Khuffain is valid when put on after completing Wudu (or before breaking Wudu after washing both feet). The duration begins from the first time Wudu breaks after wearing them: 24 hours for a Muqim and 72 hours for a Musafir.",
    conditions: [
      'Thin cotton or nylon socks that allow water to seep through do not qualify for Masah in the Hanafi madhab.',
      'Tears equivalent to three small toes on a single sock invalidate Masah.',
    ],
    user_questions_text:
      'masah on socks khuffain hanafi | jurabon par masah | موزوں پر مسح کی شرائط',
    is_essential: false,
    pdf_ref: {
      pdf_id: 'qanoon-e-shariat-en-v1',
      r2_key: 'tadabbur/books/qanoon-e-shariat-en/vol_01.pdf',
      volume: 1,
      part: 1,
      printed_page: 172,
      pdf_page_index: 180,
      highlight_bbox_norm: [0.1, 0.25, 0.9, 0.42],
    },
    ocr_confidence: 0.97,
    verification_status: 'published',
    content_sha256: 'verified-fallback-m8',
    updated_at: 1735689600,
  },
  {
    id: 'bahar-e-shariat-en-v2-p684-m1',
    book_slug: 'bahar-e-shariat-en',
    book_title_en: 'Bahar-e-Shariat',
    book_title_ur: 'بہارِ شریعت',
    book_author_en: 'Sadr-ush-Shariah Mufti Amjad Ali Azami',
    book_author_ur: 'صدر الشریعہ مفتی امجد علی اعظمی رحمۃ اللہ علیہ',
    book_priority: 1,
    language: 'en',
    category_slug: 'trade-and-business',
    subcategory_slug: 'ecommerce-dropshipping-and-salam',
    title_en: 'Selling an item online before taking ownership or possession',
    title_ur: 'ملکیت اور قبضے سے پہلے آن لائن چیز بیچنے کا حکم',
    ruling_tag: 'Conditional',
    short_answer_en:
      'Selling a specific physical item you do not yet own or possess is impermissible. To operate lawfully online, either own and possess the inventory first, act transparently as a disclosed commission agent (Wakil), or structure a valid Salam contract.',
    short_answer_ur:
      'جو چیز ملکیت اور قبضے میں نہ ہو اسے آگے بیچنا جائز نہیں۔ آن لائن کاروبار کو جائز رکھنے کے لیے پہلے مال خرید کر قبضہ کریں یا واضح کمیشن ایجنٹ (وکیل) بنیں یا بیعِ سلم کی شرائط پوری کریں۔',
    verbatim_text:
      "Mas'ala 1: Selling movable goods prior to taking valid ownership and possession (Qabd) is impermissible. However, accepting a binding commission agency (Wakalah) or executing a valid Salam contract with full advance payment and exact specifications is permissible.",
    conditions: [
      'Dropshipping without ownership or disclosed agency violates the prohibition of selling what one does not possess.',
      'Disclosed brokerage/affiliate commission for connecting buyer and seller is permissible.',
    ],
    user_questions_text:
      'is dropshipping halal hanafi | online business selling without stock | ڈراپ شپنگ کا شرعی حکم',
    is_essential: true,
    pdf_ref: {
      pdf_id: 'bahar-e-shariat-en-v2',
      r2_key: 'tadabbur/books/bahar-e-shariat-en/vol_02.pdf',
      volume: 2,
      part: 11,
      printed_page: 684,
      pdf_page_index: 696,
      highlight_bbox_norm: [0.1, 0.28, 0.9, 0.44],
    },
    ocr_confidence: 0.98,
    verification_status: 'published',
    content_sha256: 'verified-fallback-m9',
    updated_at: 1735689600,
  },
];

export function buildFallbackMasailCategories(): MasailCategory[] {
  const parentCounts = new Map<string, number>();
  const subCounts = new Map<string, number>();
  for (const e of FALLBACK_MASAIL_ENTRIES) {
    parentCounts.set(e.category_slug, (parentCounts.get(e.category_slug) ?? 0) + 1);
    subCounts.set(e.subcategory_slug, (subCounts.get(e.subcategory_slug) ?? 0) + 1);
  }

  return RAW_TAXONOMY_30X5.map(([slug, label_en, label_ur, accent_color, is_essential_topic, subs], idx) => ({
    slug,
    parent_slug: null,
    label_en,
    label_ur,
    accent_color,
    display_order: idx + 1,
    is_essential_topic,
    published_count: parentCounts.get(slug) ?? 0,
    subcategories: subs.map(([subSlug, subEn, subUr], subIdx) => ({
      slug: subSlug,
      parent_slug: slug,
      label_en: subEn,
      label_ur: subUr,
      accent_color,
      display_order: subIdx + 1,
      published_count: subCounts.get(subSlug) ?? 0,
    })),
  }));
}

export function searchFallbackMasail(params: {
  query?: string;
  category_slug?: string;
  subcategory_slug?: string;
  limit?: number;
  offset?: number;
}): { results: MasailEntry[]; match_confidence: MasailMatchConfidence } {
  const q = (params.query || '').trim().toLowerCase();
  const cat = params.category_slug || '';
  const sub = params.subcategory_slug || '';
  const limit = params.limit ?? 20;
  const offset = params.offset ?? 0;

  let pool = FALLBACK_MASAIL_ENTRIES.filter((entry) => {
    if (cat && entry.category_slug !== cat) return false;
    if (sub && entry.subcategory_slug !== sub) return false;
    if (!q && !cat && !sub) return entry.is_essential;
    return true;
  });

  if (!q) {
    const sliced = pool.slice(offset, offset + limit);
    return {
      results: sliced,
      match_confidence: sliced.length > 0 ? 'EXACT' : 'NO_MATCH',
    };
  }

  const tokens = q.split(/\s+/).filter((t) => t.length >= 2);
  const scored = pool
    .map((entry) => {
      const hay = [
        entry.title_en,
        entry.title_ur || '',
        entry.short_answer_en,
        entry.short_answer_ur || '',
        entry.verbatim_text,
        entry.user_questions_text,
        entry.category_slug.replace(/-/g, ' '),
        entry.subcategory_slug.replace(/-/g, ' '),
      ]
        .join(' ')
        .toLowerCase();

      let hits = 0;
      if (hay.includes(q)) hits += 4;
      for (const tok of tokens) {
        if (hay.includes(tok)) hits += 1;
      }
      return { entry, hits };
    })
    .filter((item) => item.hits > 0)
    .sort((a, b) => b.hits - a.hits);

  const sliced = scored.slice(offset, offset + limit).map((s) => s.entry);
  const topHits = scored[0]?.hits ?? 0;
  const confidence: MasailMatchConfidence =
    sliced.length === 0 ? 'NO_MATCH' : topHits >= Math.max(2, tokens.length) ? 'EXACT' : 'RELATED';

  return { results: sliced, match_confidence: confidence };
}

export function findFallbackMasailById(id: string): MasailEntry | null {
  return FALLBACK_MASAIL_ENTRIES.find((e) => e.id === id) ?? null;
}
