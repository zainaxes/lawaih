import { Reciter, Track } from '../types/catalog';
import { scoreIslamicMatch } from '../utils/islamicTextNormalize';

const SURAH_NAMES: string[] = [
  'Al-Fatihah', 'Al-Baqarah', 'Ali \'Imran', 'An-Nisa', 'Al-Ma\'idah', 'Al-An\'am',
  'Al-A\'raf', 'Al-Anfal', 'At-Tawbah', 'Yunus', 'Hud', 'Yusuf',
  'Ar-Ra\'d', 'Ibrahim', 'Al-Hijr', 'An-Nahl', 'Al-Isra', 'Al-Kahf',
  'Maryam', 'Ta-Ha', 'Al-Anbiya', 'Al-Hajj', 'Al-Mu\'minun', 'An-Nur',
  'Al-Furqan', 'Ash-Shu\'ara', 'An-Naml', 'Al-Qasas', 'Al-\'Ankabut', 'Ar-Rum',
  'Luqman', 'As-Sajdah', 'Al-Ahzab', 'Saba', 'Fatir', 'Ya-Sin',
  'As-Saffat', 'Sad', 'Az-Zumar', 'Ghafir', 'Fussilat', 'Ash-Shura',
  'Az-Zukhruf', 'Ad-Dukhan', 'Al-Jathiyah', 'Al-Ahqaf', 'Muhammad', 'Al-Fath',
  'Al-Hujurat', 'Qaf', 'Adh-Dhariyat', 'At-Tur', 'An-Najm', 'Al-Qamar',
  'Ar-Rahman', 'Al-Waqi\'ah', 'Al-Hadid', 'Al-Mujadila', 'Al-Hashr', 'Al-Mumtahanah',
  'As-Saff', 'Al-Jumu\'ah', 'Al-Munafiqun', 'At-Taghabun', 'At-Talaq', 'At-Tahrim',
  'Al-Mulk', 'Al-Qalam', 'Al-Haqqah', 'Al-Ma\'arij', 'Nuh', 'Al-Jinn',
  'Al-Muzzammil', 'Al-Muddaththir', 'Al-Qiyamah', 'Al-Insan', 'Al-Mursalat', 'An-Naba',
  'An-Nazi\'at', '\'Abasa', 'At-Takwir', 'Al-Infitar', 'Al-Mutaffifin', 'Al-Inshiqaq',
  'Al-Buruj', 'At-Tariq', 'Al-A\'la', 'Al-Ghashiyah', 'Al-Fajr', 'Al-Balad',
  'Ash-Shams', 'Al-Layl', 'Ad-Duha', 'Ash-Sharh', 'At-Tin', 'Al-\'Alaq',
  'Al-Qadr', 'Al-Bayyinah', 'Az-Zalzalah', 'Al-\'Adiyat', 'Al-Qari\'ah', 'At-Takathur',
  'Al-\'Asr', 'Al-Humazah', 'Al-Fil', 'Quraysh', 'Al-Ma\'un', 'Al-Kawthar',
  'Al-Kafirun', 'An-Nasr', 'Al-Masad', 'Al-Ikhlas', 'Al-Falaq', 'An-Nas',
];

const QARI_CDN_BY_SLUG: Record<string, { baseUrl: string; quranComReciterId?: number }> = {
  'abdur-rahman-as-sudais': {
    baseUrl: 'https://download.quranicaudio.com/qdc/abdurrahmaan_as_sudais/murattal',
    quranComReciterId: 3,
  },
  'abdul-aziz-al-ahmad': {
    baseUrl: 'https://download.quranicaudio.com/quran/abdulazeez_al-ahmad',
  },
  'abdul-basit-abdul-samad': {
    baseUrl: 'https://download.quranicaudio.com/qdc/abdul_baset/murattal',
    quranComReciterId: 2,
  },
  'mahmoud-khalil-al-husary': {
    baseUrl: 'https://download.quranicaudio.com/qdc/khalil_al_husary/murattal',
    quranComReciterId: 6,
  },
  'muhammad-siddiq-al-minshawi': {
    baseUrl: 'https://download.quranicaudio.com/qdc/siddiq_minshawi/murattal',
    quranComReciterId: 9,
  },
  'saud-ash-shuraim': {
    baseUrl: 'https://download.quranicaudio.com/qdc/saud_ash-shuraym/murattal',
    quranComReciterId: 10,
  },
  'mishary-rashid-alafasy': {
    baseUrl: 'https://download.quranicaudio.com/qdc/mishari_al_afasy/murattal',
    quranComReciterId: 7,
  },
};

export function buildQariMushafTracks(reciter: Reciter): Track[] {
  const slug = (reciter.slug || '').toLowerCase();
  const cfg = QARI_CDN_BY_SLUG[slug];
  if (!cfg) return [];

  const collectionTitle = `Complete Holy Quran — ${reciter.name}`;
  return SURAH_NAMES.map((surahName, idx) => {
    const num = idx + 1;
    const padded = String(num).padStart(3, '0');
    const url = `${cfg.baseUrl}/${padded}.mp3`;
    return {
      id: `qari-${slug}-surah-${padded}`,
      title: `Surah ${surahName}`,
      reciter_id: reciter.id,
      category_id: 'quran',
      category_slug: 'quran',
      surah_number: num,
      quran_com_reciter_id: cfg.quranComReciterId ?? null,
      ayah_timestamps: null,
      is_live_stream: false,
      genre_tags: ['quran', 'tilawat', 'complete-mushaf'],
      album_or_collection: collectionTitle,
      cover_url: '/categories/quran-tilawat.jpg',
      audio_64k_url: url,
      audio_320k_url: url,
      video_480p_url: null,
      video_720p_url: null,
      duration_sec: 180,
      lyrics_or_translation: null,
      is_featured: num <= 5,
      is_verified_sunni: true,
      reciter,
      category: {
        id: 'quran',
        slug: 'quran',
        name: 'Quran Tilawat',
        description: null,
        cover_url: '/categories/quran-tilawat.jpg',
        gradient_colors: ['#162424', '#348888'],
        is_active: true,
        sort_order: 1,
      },
    };
  });
}

const DEFAULT_QARI_PROFILES: Record<string, { id: string; name: string }> = {
  'abdur-rahman-as-sudais': { id: 'qari-sudais', name: 'Abdur-Rahman as-Sudais' },
  'abdul-aziz-al-ahmad': { id: 'qari-al-ahmad', name: 'Abdul-Aziz al-Ahmad' },
  'abdul-basit-abdul-samad': { id: 'qari-abdul-basit', name: 'Abdul Basit Abdul Samad' },
  'mahmoud-khalil-al-husary': { id: 'qari-husary', name: 'Mahmoud Khalil Al-Husary' },
  'muhammad-siddiq-al-minshawi': { id: 'qari-minshawi', name: 'Muhammad Siddiq Al-Minshawi' },
  'saud-ash-shuraim': { id: 'qari-shuraim', name: 'Saud ash-Shuraim' },
  'mishary-rashid-alafasy': { id: 'qari-alafasy', name: 'Sheikh Mishary Rashid Alafasy' },
};

export function searchQariMushafCatalog(query: string, reciters: Reciter[] = [], limit = 40): Track[] {
  const cleanQ = (query || '').trim();
  if (!cleanQ) return [];

  const reciterBySlug = new Map<string, Reciter>();
  for (const r of reciters) {
    if (r?.slug) reciterBySlug.set(r.slug.toLowerCase(), r);
  }

  const scored: Array<{ track: Track; score: number }> = [];
  for (const slug of Object.keys(QARI_CDN_BY_SLUG)) {
    const rec =
      reciterBySlug.get(slug) ||
      ({
        id: DEFAULT_QARI_PROFILES[slug]?.id || `qari-${slug}`,
        name: DEFAULT_QARI_PROFILES[slug]?.name || slug.replace(/-/g, ' '),
        slug,
        bio: null,
        avatar_url: null,
        banner_url: null,
        monthly_listeners_display: 'Complete Holy Quran · 114 Surahs',
        verified_badge: true,
      } as Reciter);

    const mushafTracks = buildQariMushafTracks(rec);
    const recScore = scoreIslamicMatch(`${rec.name} ${slug.replace(/-/g, ' ')}`, cleanQ);
    for (const t of mushafTracks) {
      const titleScore = scoreIslamicMatch(t.title, cleanQ);
      const quranHint = /\b(surah|sura|quran|tilawat|parah|juz)\b/i.test(cleanQ)
        ? 0.85
        : 0;
      const combined = Math.max(titleScore, recScore * 0.95, quranHint > 0 ? quranHint + (115 - (t.surah_number || 114)) * 0.001 : 0);
      if (combined >= 0.72) {
        scored.push({ track: t, score: combined });
      }
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map((s) => s.track);
}
