/**
 * Taffarus Tadabbur — 5-Card Hanafi Food & Product Fiqh Reference Registry
 * (`src/modules/tadabbur/halal-scanner/data/fiqhHalalGuideRegistry.ts`)
 *
 * Strictly grounded in Ahl-us-Sunnah wal-Jama'ah (Hanafi) Fiqh:
 *  1. Machine Slaughter & Packaged Meat (PS:3733-2022 + Darul Ifta Ahlesunnat)
 *  2. Seafood & Aquatic Animals (Hanafi true-fish rule + Prawns/Jheenga)
 *  3. Gelatin & Animal Byproducts (E441, fish oil, animal hides)
 *  4. Alcohol in Medicine, Perfumes & Sanitizers (Oral vs topical & synthetic ethanol)
 *  5. 22 Forbidden Parts of a Slaughtered Animal (Maktaba-tul-Madina / Bahar-e-Shariat)
 */

import type { FiqhHalalGuideCard } from '../types/scanner.types';

export const FIQH_HALAL_GUIDE_REGISTRY: readonly FiqhHalalGuideCard[] = [
  {
    id: 'fiqh_machine_slaughter',
    title: {
      en: 'Machine Slaughter & Packaged Meat',
      ur: 'مشینی ذبح اور پیک شدہ گوشت کے احکام',
    },
    subtitle: {
      en: 'PS:3733-2022 & Darul Ifta Ahlesunnat',
      ur: 'پاکستان حلال اسٹینڈرڈ PS:3733-2022 اور دارالافتاء اہلسنت',
    },
    summary: {
      en: 'Hanafi Fiqh requires manual hand-slaughter by a Muslim reciting Bismillah Allahu Akbar per animal without lethal stunning.',
      ur: 'فقہ حنفی میں ہر جانور پر مسلمان کا ہاتھ سے بسم اللہ اللہ اکبر پڑھ کر بغیر مہلک سٹننگ کے ذبح کرنا لازم ہے۔',
    },
    bullets: [
      {
        en: 'Rotary-blade mechanical poultry slaughter fails the individual Tasmiyah and living-slaughter requirements and is impermissible.',
        ur: 'گھومنے والے مشینی بلیڈ سے مرغیوں کا ذبح انفرادی تسمیہ نہ ہونے کے باعث ناجائز و حرام ہے۔',
      },
      {
        en: 'Water-bath electric stunning frequently kills birds before the cut; PS:3733-2022 and strict Hanafi bodies (HMC, SANHA, HMA, HMS) require hand-slaughtered Zabihah.',
        ur: 'بجلی کے جھٹکے (سٹننگ) سے متعدد پرندے ذبح سے پہلے مر جاتے ہیں؛ مستند حنفی ادارے (SANHA، HMC، HMA) ہاتھ کے ذبیحہ کو لازم قرار دیتے ہیں۔',
      },
      {
        en: 'At least 3 of the 4 neck vessels (trachea, esophagus, two jugular veins) must be cleanly severed while the animal is alive.',
        ur: 'حلقوم، مری اور دو شہ رگوں میں سے کم از کم تین رگوں کا زندہ حالت میں کٹنا ضروری ہے۔',
      },
    ],
    sourceCitation: 'Darul Ifta Ahlesunnat · PS:3733-2022 · Bahar-e-Shariat Vol. 3',
    sourceUrl: 'https://www.daruliftaahlesunnat.net',
    r2Key: 'videos/halal-scanner/machine_slaughter_hanafi.mp4',
    scholarName: 'Mufti Qasim Attari · Darul Ifta Ahlesunnat',
    orderIndex: 1,
  },
  {
    id: 'fiqh_seafood_aquatic',
    title: {
      en: 'Seafood & Aquatic Animals',
      ur: 'سمندری خوراک اور جھینگا کے شرعی احکام',
    },
    subtitle: {
      en: 'Hanafi True-Fish Rule & Prawns (Jheenga)',
      ur: 'فقہ حنفی میں مچھلی کا اصول اور جھینگا کا حکم',
    },
    summary: {
      en: 'In Hanafi Fiqh, among exclusively aquatic creatures only true fish (Samak) are Halal; crabs, lobsters, octopus, squid, oysters, and frogs are impermissible.',
      ur: 'فقہ حنفی میں دریائی و سمندری جانوروں میں سے صرف مچھلی حلال ہے؛ کیکڑا، آکٹوپس، لابسٹر اور مینڈک حرام ہیں۔',
    },
    bullets: [
      {
        en: 'True fish (including salmon, tuna, cod, mackerel, sardines, and fish oil from true fish) are Halal without Zabihah, except fish that die naturally floating belly-up (Tafi).',
        ur: 'حقیقی مچھلی (بشرطیکہ خود مر کر پانی پر نہ تیرے) بغیر ذبح کے حلال ہے، اور اس کا تیل بھی حلال ہے۔',
      },
      {
        en: 'Non-fish marine creatures (crab, lobster, squid, calamari, octopus, clams, mussels, oysters) are impermissible to consume in Hanafi Fiqh.',
        ur: 'کیکڑا، لابسٹر، اسکویڈ، آکٹوپس اور سیپیاں فقہ حنفی میں کھانا ناجائز ہے۔',
      },
      {
        en: 'Prawns / Shrimp (Jheenga): Classical Hanafi jurists note disagreement on whether Jheenga is classified as fish—Darul Ifta Ahlesunnat classifies eating it as Makruh Tahrimi (prohibitively disliked / avoid) on the cautious fatwa position.',
        ur: 'جھینگا (Prawns): اس کے مچھلی ہونے یا نہ ہونے میں اختلاف کی وجہ سے دارالافتاء اہلسنت کے مفتی بہ قول کے مطابق احتیاطاً مکروہِ تحریمی (اجتناب لازم) ہے۔',
      },
    ],
    sourceCitation: 'Bahar-e-Shariat Vol. 3, Part 15 · Darul Ifta Ahlesunnat',
    sourceUrl: 'https://www.daruliftaahlesunnat.net',
    r2Key: 'videos/halal-scanner/seafood_prawns_hanafi.mp4',
    scholarName: 'Darul Ifta Ahlesunnat',
    orderIndex: 2,
  },
  {
    id: 'fiqh_gelatin_byproducts',
    title: {
      en: 'Gelatin & Animal Byproducts',
      ur: 'جیلاٹن (E441) اور حیوانی اجزاء کا حکم',
    },
    subtitle: {
      en: 'E441 Gelatin, Fish Oil & Animal Hides',
      ur: 'جیلاٹن، مچھلی کا تیل اور چمڑے کی مصنوعات',
    },
    summary: {
      en: 'Porcine gelatin (E441) does not achieve valid Istihala in Hanafi Fiqh and stays strictly Haram; only Halal-certified Zabihah or fish gelatin is permissible.',
      ur: 'فقہ حنفی میں خنزیر کا جیلاٹن استحالہ سے پاک نہیں ہوتا بلکہ قطعی حرام رہتا ہے؛ صرف حلال ذبیحہ یا مچھلی کا جیلاٹن جائز ہے۔',
    },
    bullets: [
      {
        en: 'Gelatin (E441) in gummies, marshmallows, yogurts, and softgel capsules must be explicitly certified Halal Zabihah bovine or fish-derived (or plant Agar E406 / Pectin E440).',
        ur: 'جیلی، مارش میلو، دہی اور کیپسولز میں موجود جیلاٹن (E441) صرف حلال ذبیحہ یا فش جیلاٹن ہونے پر جائز ہے۔',
      },
      {
        en: 'Fish Oil / Omega-3 oil itself is Halal, but softgel capsule shells are frequently porcine gelatin—verify vegetarian/halal capsule certification.',
        ur: 'مچھلی کا تیل (Omega-3) بذاتِ خود حلال ہے، مگر کیپسول کا خول عموماً حرام جیلاٹن کا ہوتا ہے؛ ویجیٹیرین یا حلال کیپسول چیک کریں۔',
      },
      {
        en: 'Tanned hides of all animals except pig skin become pure (Tahir) for external leather use (belts, shoes), while pigskin remains permanently impure (Najis-ul-Ayn) even after tanning.',
        ur: 'خنزیر کے سوا دیگر جانوروں کی کھال دباغت (Tanning) سے پاک ہو جاتی ہے، جبکہ خنزیر کی کھال دباغت سے بھی کبھی پاک نہیں ہوتی۔',
      },
    ],
    sourceCitation: 'Fatawa Razawiyyah · Darul Ifta Ahlesunnat · SANHA',
    sourceUrl: 'https://www.sanha.org.za',
    r2Key: 'videos/halal-scanner/gelatin_byproducts_e441.mp4',
    scholarName: 'Darul Ifta Ahlesunnat',
    orderIndex: 3,
  },
  {
    id: 'fiqh_alcohol_medicine_perfume',
    title: {
      en: 'Alcohol in Medicine, Perfumes & Sanitizers',
      ur: 'ادویات، پرفیومز اور سینیٹائزر میں الکوحل کا حکم',
    },
    subtitle: {
      en: 'Oral vs Topical Use & Synthetic Ethanol',
      ur: 'خوراک بمقابلہ بیرونی استعمال اور سنتھیٹک ایتھنول',
    },
    summary: {
      en: 'Hanafi Fiqh distinguishes grape/date Khamr (impure & Haram) from non-grape/synthetic industrial alcohol used externally in perfumes, sanitizers, or necessity medicines.',
      ur: 'فقہ حنفی میں انگور و کھجور کی شراب (خمر) اور غیر خمر / سنتھیٹک صنعتی الکوحل کے بیرونی و طبی استعمال میں واضح فقہی تفصیل ہے۔',
    },
    bullets: [
      {
        en: 'Oral Consumption & Food Flavors: Drinking intoxicating alcohol or eating food containing beverage wine/rum/liqueur is strictly Haram.',
        ur: 'خوراک اور مشروبات: نشہ آور شراب پینا یا کھانے میں وائن/رم/الکوحل شامل کرنا قطعی حرام ہے۔',
      },
      {
        en: 'Perfumes & Hand Sanitizers: Perfumes and sanitizers containing synthetic or grain/molasses-derived denatured ethanol (non-grape/non-date) are permissible for external use and Salah is valid.',
        ur: 'پرفیوم اور سینیٹائزر: غیر انگور/کھجور (مثلاً سنتھیٹک یا شیرے سے بنے) الکوحل والے پرفیوم اور سینیٹائزر کا بیرونی استعمال جائز ہے اور نماز ہو جاتی ہے۔',
      },
      {
        en: 'Medicines (Syrups/Homeopathy): Prefer alcohol-free formulations; non-grape ethanol in small non-intoxicating medicinal solvent quantities is addressed under Darul Ifta medical guidance.',
        ur: 'ادویات (سیرپ وغیرہ): الکوحل فری دوا کو ترجیح دیں؛ بوقتِ ضرورت غیر خمر الکوحل کی معمولی مقدار کے لیے دارالافتاء کی تفصیل دیکھیں۔',
      },
    ],
    sourceCitation: 'Fatawa Razawiyyah · Bahar-e-Shariat · Darul Ifta Ahlesunnat',
    sourceUrl: 'https://www.daruliftaahlesunnat.net',
    videoClips: [
      {
        id: 'alc_perfume',
        label: { en: 'Perfumes', ur: 'پرفیومز' },
        r2Key: 'videos/halal-scanner/alcohol_perfumes.mp4',
        scholarName: 'Mufti Qasim Attari',
      },
      {
        id: 'alc_medicine',
        label: { en: 'Medicines', ur: 'ادویات' },
        r2Key: 'videos/halal-scanner/alcohol_medicines.mp4',
        scholarName: 'Darul Ifta Ahlesunnat',
      },
      {
        id: 'alc_sanitizer',
        label: { en: 'Sanitizers', ur: 'سینیٹائزر' },
        r2Key: 'videos/halal-scanner/alcohol_sanitizers.mp4',
        scholarName: 'Darul Ifta Ahlesunnat',
      },
    ],
    orderIndex: 4,
  },
  {
    id: 'fiqh_22_forbidden_parts',
    title: {
      en: '22 Forbidden Parts of a Slaughtered Animal',
      ur: 'حلال ذبیحہ جانور کے 22 حرام و ناجائز اجزاء',
    },
    subtitle: {
      en: 'Compact Checklist · Maktaba-tul-Madina / Bahar-e-Shariat',
      ur: 'مختصر فہرست · مکتبۃ المدینہ / بہارِ شریعت',
    },
    summary: {
      en: 'Even after valid Halal Zabihah, 7 parts are Haram/Makruh Tahrimi by consensus and classical Hanafi texts detail 22 parts to discard cleanly.',
      ur: 'شرعی ذبح کے بعد بھی حلال جانور کے بعض اجزاء کا کھانا حرام یا مکروہِ تحریمی ہے جنہیں الگ کر دینا لازم ہے۔',
    },
    bullets: [
      {
        en: '1. Flowing blood (Dam-e-Masfuh) — strictly Haram. 2. Male reproductive organ. 3. Testicles (Kapooray). 4. Female reproductive organ.',
        ur: '۱۔ بہتا ہوا خون (حرام)۔ ۲۔ نر جانور کا عضوِ خاص۔ ۳۔ کپورے (خصیتین)۔ ۴۔ مادہ جانور کا عضوِ خاص۔',
      },
      {
        en: '5. Urinary bladder (Masana). 6. Gall bladder (Pitta). 7. Glands / lymph nodes (Ghudood). 8. Spinal cord marrow (Haram Maghz inside the backbone).',
        ur: '۵۔ مثانہ۔ ۶۔ پتہ۔ ۷۔ غدود۔ ۸۔ حرام مغز (ریڑھ کی ہڈی کے اندر کی سفید ڈوری)۔',
      },
      {
        en: '9. Two thick tendons along the spine (Puthay). 10. Stomach lining dirt/contents (Ojri uncleaned impurity). 11. Bile/gall fluid. 12. Nose mucus/discharge.',
        ur: '۹۔ گردن سے کمر تک کی دو پٹھیں۔ ۱۰۔ اوجھڑی کی نجاست۔ ۱۱۔ پتے کی رطوبت۔ ۱۲۔ ناک کی رطوبت۔',
      },
      {
        en: '13. Anal passage / rectum. 14. Urethra. 15. Uterus / womb (Bachadani). 16. Placenta (Jer). 17. Unformed embryo / dead fetus.',
        ur: '۱۳۔ پاخانے کا مقام۔ ۱۴۔ پیشاب کی نالی۔ ۱۵۔ بچہ دانی۔ ۱۶۔ جیر (آنول نال)۔ ۱۷۔ مرا ہوا بچہ۔',
      },
      {
        en: '18. Hooves (Khur). 19. Horns (Seeng). 20. Clotted blood inside heart/vessels. 21. Skin hair/wool. 22. Nails / claws & beak of poultry.',
        ur: '۱۸۔ کھر۔ ۱۹۔ سینگ۔ ۲۰۔ دل اور رگوں میں جما ہوا خون۔ ۲۱۔ بال اور اون۔ ۲۲۔ پرندوں کے پنجے، ناخن اور چونچ۔',
      },
    ],
    sourceCitation: 'Bahar-e-Shariat Vol. 3, Part 15 · Maktaba-tul-Madina',
    sourceUrl: 'https://www.dawateislami.net',
    r2Key: 'videos/halal-scanner/forbidden_22_parts.mp4',
    scholarName: 'Darul Ifta Ahlesunnat · Maktaba-tul-Madina',
    orderIndex: 5,
  },
];
