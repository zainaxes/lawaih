/**
 * Taffarus Tadabbur — Multi-Language Locale Registry (8 Locales)
 *
 * Supports: English (en), Urdu (ur), Roman Urdu (roman_ur), Turkish (tr),
 * Indonesian (id), Bengali (bn), French (fr), and Hindi (hi).
 *
 * Rules:
 * - Explicit RTL / LTR metadata & locale-aware search normalization
 * - Explicit pluralization helpers
 * - NEVER relabels fallback text as a requested translation; always exposes
 *   a clear disclosure notice when an approved edition is unavailable in the requested locale.
 */

export type TadabburLocaleCode = 'en' | 'ur' | 'roman_ur' | 'tr' | 'id' | 'bn' | 'fr' | 'hi';

export interface LocaleDefinition {
  code: TadabburLocaleCode;
  nativeName: string;
  englishName: string;
  dir: 'ltr' | 'rtl';
  bcp47: string;
  ui: {
    readerTitle: string;
    saved: string;
    offline: string;
    settings: string;
    guide: string;
    ayahSingular: string;
    ayahPlural: string;
    muftiDisclaimer: string;
    fallbackNotice: (requested: string, displayed: string) => string;
  };
}

export const TADABBUR_LOCALES: Record<TadabburLocaleCode, LocaleDefinition> = {
  en: {
    code: 'en',
    nativeName: 'English',
    englishName: 'English',
    dir: 'ltr',
    bcp47: 'en',
    ui: {
      readerTitle: 'Tadabbur',
      saved: 'Saved',
      offline: 'Offline',
      settings: 'Settings',
      guide: 'Guide',
      ayahSingular: 'ayah',
      ayahPlural: 'ayahs',
      muftiDisclaimer: 'Consult a qualified Sunni Hanafi Mufti for personal rulings.',
      fallbackNotice: (req, disp) => `Approved ${req} edition unavailable; showing verified ${disp} edition.`,
    },
  },
  ur: {
    code: 'ur',
    nativeName: 'اردو',
    englishName: 'Urdu',
    dir: 'rtl',
    bcp47: 'ur',
    ui: {
      readerTitle: 'تدبر',
      saved: 'محفوظ',
      offline: 'آف لائن',
      settings: 'ترتیبات',
      guide: 'گائیڈ',
      ayahSingular: 'آیت',
      ayahPlural: 'آیات',
      muftiDisclaimer: 'ذاتی شرعی فتوے کے لیے مستند سنی حنفی مفتی سے رجوع کریں۔',
      fallbackNotice: (req, disp) => `${req} کا تصدیق شدہ نسخہ ابھی دستیاب نہیں؛ ${disp} کا تصدیق شدہ متن دکھایا جا رہا ہے۔`,
    },
  },
  roman_ur: {
    code: 'roman_ur',
    nativeName: 'Roman Urdu',
    englishName: 'Roman Urdu',
    dir: 'ltr',
    bcp47: 'ur-Latn',
    ui: {
      readerTitle: 'Tadabbur',
      saved: 'Mehfooz',
      offline: 'Offline',
      settings: 'Settings',
      guide: 'Guide',
      ayahSingular: 'aayat',
      ayahPlural: 'aayaat',
      muftiDisclaimer: 'Zaati fatwa ke liye mustanad Sunni Hanafi Mufti se ruju karein.',
      fallbackNotice: (req, disp) => `Tasdeeq shuda ${req} edition abhi dastiyab nahi; ${disp} edition dikhaya ja raha hai.`,
    },
  },
  tr: {
    code: 'tr',
    nativeName: 'Türkçe',
    englishName: 'Turkish',
    dir: 'ltr',
    bcp47: 'tr',
    ui: {
      readerTitle: 'Tedebbür',
      saved: 'Kaydedilenler',
      offline: 'Çevrimdışı',
      settings: 'Ayarlar',
      guide: 'Rehber',
      ayahSingular: 'ayet',
      ayahPlural: 'ayet',
      muftiDisclaimer: 'Kişisel fetva için yetkili bir Ehl-i Sünnet Hanefi müftüsüne danışın.',
      fallbackNotice: (req, disp) => `Onaylı ${req} sürümü henüz yok; doğrulanmış ${disp} metni gösteriliyor.`,
    },
  },
  id: {
    code: 'id',
    nativeName: 'Bahasa Indonesia',
    englishName: 'Indonesian',
    dir: 'ltr',
    bcp47: 'id',
    ui: {
      readerTitle: 'Tadabbur',
      saved: 'Tersimpan',
      offline: 'Luring',
      settings: 'Pengaturan',
      guide: 'Panduan',
      ayahSingular: 'ayat',
      ayahPlural: 'ayat',
      muftiDisclaimer: 'Untuk fatwa pribadi, rujuklah kepada Mufti Sunni Hanafi yang berwenang.',
      fallbackNotice: (req, disp) => `Edisi ${req} terverifikasi belum tersedia; menampilkan edisi ${disp} terverifikasi.`,
    },
  },
  bn: {
    code: 'bn',
    nativeName: 'বাংলা',
    englishName: 'Bengali',
    dir: 'ltr',
    bcp47: 'bn',
    ui: {
      readerTitle: 'তাদাব্বুর',
      saved: 'সংরক্ষিত',
      offline: 'অফলাইন',
      settings: 'সেটিংস',
      guide: 'গাইড',
      ayahSingular: 'আয়াত',
      ayahPlural: 'আয়াত',
      muftiDisclaimer: 'ব্যক্তিগত ফতোয়ার জন্য নির্ভরযোগ্য সুন্নি হানাফি মুফতির শরণাপন্ন হোন।',
      fallbackNotice: (req, disp) => `অনুমোদিত ${req} সংস্করণ এখনো নেই; যাচাইকৃত ${disp} সংস্করণ দেখানো হচ্ছে।`,
    },
  },
  fr: {
    code: 'fr',
    nativeName: 'Français',
    englishName: 'French',
    dir: 'ltr',
    bcp47: 'fr',
    ui: {
      readerTitle: 'Tadabbur',
      saved: 'Enregistrés',
      offline: 'Hors ligne',
      settings: 'Paramètres',
      guide: 'Guide',
      ayahSingular: 'verset',
      ayahPlural: 'versets',
      muftiDisclaimer: 'Pour un avis personnel (fatwa), consultez un Mufti sunnite hanafite qualifié.',
      fallbackNotice: (req, disp) => `Édition ${req} approuvée indisponible ; affichage de l’édition ${disp} vérifiée.`,
    },
  },
  hi: {
    code: 'hi',
    nativeName: 'हिन्दी',
    englishName: 'Hindi',
    dir: 'ltr',
    bcp47: 'hi',
    ui: {
      readerTitle: 'तदब्बुर',
      saved: 'सहेजे गए',
      offline: 'ऑफ़लाइन',
      settings: 'सेटिंग्स',
      guide: 'गाइड',
      ayahSingular: 'आयत',
      ayahPlural: 'आयतें',
      muftiDisclaimer: 'व्यक्तिगत फ़तवे के लिए प्रमाणित सुन्नी हनफ़ी मुफ़्ती से संपर्क करें।',
      fallbackNotice: (req, disp) => `स्वीकृत ${req} संस्करण अभी उपलब्ध नहीं है; सत्यापित ${disp} संस्करण दिखाया जा रहा है।`,
    },
  },
};

export function formatAyahCount(locale: TadabburLocaleCode, count: number): string {
  const def = TADABBUR_LOCALES[locale] || TADABBUR_LOCALES.en;
  return `${count} ${count === 1 ? def.ui.ayahSingular : def.ui.ayahPlural}`;
}

export function normalizeSearchForLocale(locale: TadabburLocaleCode, text: string): string {
  const nfkc = String(text || '').normalize('NFKC').trim();
  if (locale === 'tr') {
    return nfkc.toLocaleLowerCase('tr-TR');
  }
  return nfkc.toLowerCase();
}

/**
 * Resolve a translation cleanly without ever mislabelling fallback language as the requested locale.
 */
export function resolveTranslationWithDisclosure<T extends { language: string; text: string }>(
  requestedLocale: TadabburLocaleCode,
  available: T[]
): { entry: T | null; isFallback: boolean; disclosure: string | null } {
  const exact = available.find((a) => a.language === requestedLocale);
  if (exact) {
    return { entry: exact, isFallback: false, disclosure: null };
  }
  const fallback = available[0] ?? null;
  if (!fallback) {
    return { entry: null, isFallback: false, disclosure: null };
  }
  const def = TADABBUR_LOCALES[requestedLocale] || TADABBUR_LOCALES.en;
  return {
    entry: fallback,
    isFallback: true,
    disclosure: def.ui.fallbackNotice(requestedLocale, fallback.language),
  };
}
