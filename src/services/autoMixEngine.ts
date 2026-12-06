import { Track } from '../types/catalog';

export interface SmartMix {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
}

export function buildAutoMixes(
  allTracks: Track[],
  recentTrackIds: string[],
  now = new Date()
): SmartMix[] {
  if (!allTracks || allTracks.length === 0) return [];
  const mixes: SmartMix[] = [];
  const hour = now.getHours();
  const isFriday = now.getDay() === 5;

  const bySlugs = (...slugs: string[]) =>
    allTracks.filter((t) => slugs.includes((t.category?.slug || '').toLowerCase()));

  // 1. Time-of-day Mix
  if (hour >= 5 && hour < 12) {
    const morning = [
      ...bySlugs('azkar', 'morning-evening-azkar').slice(0, 6),
      ...bySlugs('quran', 'quran-tilawat').slice(0, 8),
    ];
    if (morning.length > 0) {
      mixes.push({
        id: 'mix-morning',
        title: 'Morning Tilawat & Azkar Mix',
        subtitle: 'Start your morning with peaceful Quran & Azkar',
        tracks: morning,
      });
    }
  } else if (hour >= 21 || hour < 5) {
    const nightKeywords = ['mulk', 'yaseen', 'ya-sin', 'muzzammil', 'waqiah', 'rahman'];
    const quranPool = bySlugs('quran', 'quran-tilawat');
    const soothing = quranPool.filter((t) =>
      nightKeywords.some((k) => t.title.toLowerCase().includes(k))
    );
    const nightTracks = soothing.length >= 4 ? soothing : quranPool.slice(0, 10);
    if (nightTracks.length > 0) {
      mixes.push({
        id: 'mix-night',
        title: 'Night & Sleep Recitation Mix',
        subtitle: 'Surah Al-Mulk, Ya-Sin & serene Tilawat before sleep',
        tracks: nightTracks,
      });
    }
  }

  // 2. Friday Jummah Mix
  if (isFriday) {
    const jummah = allTracks.filter((t) => {
      const s = `${t.title} ${t.album_or_collection}`.toLowerCase();
      const slug = (t.category?.slug || '').toLowerCase();
      return (
        s.includes('kahf') ||
        t.surah_number === 18 ||
        slug === 'naats' ||
        slug === 'bayans' ||
        slug === 'tafsir-dars'
      );
    });
    if (jummah.length > 0) {
      mixes.push({
        id: 'mix-jummah',
        title: 'Jummah Reflections Mix',
        subtitle: 'Surah Al-Kahf, Durood, Naats & Sunni Bayans',
        tracks: jummah.slice(0, 14),
      });
    }
  }

  // 3. Soulful Naat & Kalam Mix (boosted by locally played Naat Khwans)
  const recentSet = new Set(recentTrackIds);
  const favReciterIds = new Set(
    allTracks.filter((t) => recentSet.has(t.id)).map((t) => t.reciter_id)
  );
  const naatTracks = bySlugs('naats', 'nasheeds', 'naat-sharif', 'hamd', 'manqabat');
  const sortedNaats = [...naatTracks].sort((a, b) => {
    const aFav = favReciterIds.has(a.reciter_id) ? 1 : 0;
    const bFav = favReciterIds.has(b.reciter_id) ? 1 : 0;
    return bFav - aFav;
  });
  if (sortedNaats.length > 0) {
    mixes.push({
      id: 'mix-naat',
      title: 'Soulful Naat & Kalam Mix',
      subtitle: 'Curated on your device from your listening taste',
      tracks: sortedNaats.slice(0, 14),
    });
  }

  return mixes;
}
