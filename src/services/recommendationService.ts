import { Platform } from 'react-native';
import { Track, Reciter } from '../types/catalog';
import { CatalogSnapshot, sanitizeTrack } from './catalogService';
import { telemetryService } from './telemetryService';
import { prefetchSyncedLyrics } from './lyricsService';
import { getOfflineRankedQueue } from './offlineRanker';
import { isGarbageTrack } from '../data/categoryThumbnails';
import { getApiOrigin } from '../platform/detect';

export type MoodSlug =
  | 'all'
  | 'calm'
  | 'heart-softening'
  | 'focus'
  | 'tafsir'
  | 'naat'
  | 'sleep';

export interface MoodChipDef {
  id: MoodSlug;
  label: string;
  subtitle: string;
  icon: string;
}

export const MOOD_CHIPS: MoodChipDef[] = [
  { id: 'all', label: 'All', subtitle: 'Your personalized mix', icon: 'sparkles-outline' },
  { id: 'calm', label: 'Calm', subtitle: 'Serene Murattal & Azkar', icon: 'leaf-outline' },
  { id: 'heart-softening', label: 'Heart-Softening', subtitle: 'Soulful Tilawat & Kalam', icon: 'heart-outline' },
  { id: 'focus', label: 'Focus', subtitle: 'Steady flow for work & study', icon: 'headset-outline' },
  { id: 'tafsir', label: 'Tafsir', subtitle: 'Dars-e-Quran & Sunni Bayan', icon: 'book-outline' },
  { id: 'naat', label: 'Naat', subtitle: 'Pure vocal Naat & Hamd', icon: 'musical-notes-outline' },
  { id: 'sleep', label: 'Sleep', subtitle: 'Surah Al-Mulk & tranquil night', icon: 'moon-outline' },
];

export interface TemporalContextInfo {
  bucket: 'fajr' | 'daytime' | 'maghrib_evening' | 'night_tahajjud' | 'friday_jummah';
  isFriday: boolean;
  localHour: number;
  dayOfWeek: number;
  greeting: string;
  arabicGreeting: string;
  subtitle: string;
  shelfTitle: string;
  promptAction?: 'surah_kahf' | 'sleep_timer' | 'morning_azkar' | 'evening_azkar';
}

export interface HomeRecommendationShelf {
  id: string;
  title: string;
  subtitle: string;
  tracks: Track[];
  isExploration?: boolean;
}

export interface DynamicHomeFeedResponse {
  temporal: TemporalContextInfo;
  mood: MoodSlug;
  skipGuardRemaining: number;
  shelves: HomeRecommendationShelf[];
  quickPicks: Track[];
  surahKahfTrack: Track | null;
  source: 'worker' | 'local_fallback';
}

export interface ReflectionClipItem {
  id: string;
  track: Track;
  clipStartSec: number;
  clipDurationSec: number;
  hookLabel: string;
  excerptArabic?: string;
  excerptEnglish: string;
  categoryLabel: string;
}

export interface ImportTasteResult {
  matchedScholars: Array<{ id: string; name: string; slug?: string; avatar_url?: string | null }>;
  starterTracks: Track[];
  extractedTokens: string[];
  message: string;
}

function getApiBase(): string {
  return getApiOrigin();
}

export function resolveLocalTemporalContext(now = new Date()): TemporalContextInfo {
  const localHour = now.getHours();
  const dayOfWeek = now.getDay();
  const isFriday = dayOfWeek === 5;

  if (isFriday && localHour >= 5 && localHour < 18) {
    return {
      bucket: 'friday_jummah',
      isFriday: true,
      localHour,
      dayOfWeek,
      greeting: 'Jummah Mubarak',
      arabicGreeting: 'جُمُعَة مُبَارَكَة',
      subtitle: 'Illuminate your Friday with Surah Al-Kahf, Durood Sharif & uplifting Sunni reflections.',
      shelfTitle: 'Jummah Blessed Essentials',
      promptAction: 'surah_kahf',
    };
  }

  if (localHour >= 4 && localHour < 8) {
    return {
      bucket: 'fajr',
      isFriday,
      localHour,
      dayOfWeek,
      greeting: 'Peaceful Fajr Morning',
      arabicGreeting: 'صَبَاحُ الْخَيْرِ وَالْبَرَكَة',
      subtitle: 'Begin your day with serene Murattal Tilawat, Surah Yaseen & Morning Azkar.',
      shelfTitle: 'Fajr & Morning Serenity',
      promptAction: 'morning_azkar',
    };
  }

  if (localHour >= 8 && localHour < 17) {
    return {
      bucket: 'daytime',
      isFriday,
      localHour,
      dayOfWeek,
      greeting: localHour < 12 ? 'Assalamu Alaikum' : 'Barakah in Your Afternoon',
      arabicGreeting: 'السَّلَامُ عَلَيْكُمْ',
      subtitle: 'Stay grounded through your day with Tafsir, Sunni Bayans & steady Quran recitations.',
      shelfTitle: 'Daytime Knowledge & Focus',
    };
  }

  if (localHour >= 17 && localHour < 21) {
    return {
      bucket: 'maghrib_evening',
      isFriday,
      localHour,
      dayOfWeek,
      greeting: 'Tranquil Evening',
      arabicGreeting: 'مَسَاءُ الْخَيْرِ',
      subtitle: 'Unwind after Maghrib with Evening Azkar, soulful Naat Sharif & Surah Al-Waqiah.',
      shelfTitle: 'Maghrib & Evening Reflections',
      promptAction: 'evening_azkar',
    };
  }

  return {
    bucket: 'night_tahajjud',
    isFriday,
    localHour,
    dayOfWeek,
    greeting: 'Serene Night & Tahajjud',
    arabicGreeting: 'لَيْلَةٌ مُبَارَكَة',
    subtitle: 'Rest with Surah Al-Mulk, gentle Tilawat & a one-tap Sleep Timer.',
    shelfTitle: 'Night & Sleep Recitations',
    promptAction: 'sleep_timer',
  };
}

function getTrackSlug(t: Track): string {
  return (t.category?.slug || t.category_id || '').toLowerCase();
}

function matchesMoodScore(t: Track, mood: MoodSlug): number {
  if (mood === 'all') return 0;
  const slug = getTrackSlug(t);
  const text = `${t.title} ${t.album_or_collection || ''} ${(t.genre_tags || []).join(' ')} ${t.reciter?.name || ''}`.toLowerCase();

  switch (mood) {
    case 'calm':
      if (slug === 'quran' || slug === 'azkar') return 0.9;
      if (/calm|peace|serene|mulk|rahman|yaseen|azkar|murattal/.test(text)) return 0.85;
      return 0.1;
    case 'heart-softening':
      if (/rahman|maryam|yusuf|taha|qiyamah|naat|munajat|durood|heart|soul|istighfar|tawbah/.test(text)) return 0.95;
      if (slug === 'quran' || slug === 'naats') return 0.65;
      return 0.15;
    case 'focus':
      if (slug === 'quran' && (t.duration_sec || 0) >= 180) return 0.92;
      if (slug === 'quran') return 0.8;
      if (slug === 'nasheeds' || slug === 'azkar') return 0.45;
      return 0.1;
    case 'tafsir':
      if (slug === 'tafsir-dars' || slug === 'bayans') return 0.95;
      if (/tafsir|dars|bayan|seerah|fiqh|aqeedah|lecture/.test(text)) return 0.85;
      return 0.05;
    case 'naat':
      if (slug === 'naats' || slug === 'nasheeds') return 0.95;
      if (/naat|hamd|manqabat|salam|durood|qasida|burdah/.test(text)) return 0.9;
      return 0.05;
    case 'sleep':
      if (/mulk|waqiah|sajdah|muzzammil|rahman|baqarah|yaseen|kahf|sleep|night|azkar/.test(text)) return 0.98;
      if (slug === 'quran' || slug === 'azkar') return 0.72;
      return 0.05;
    default:
      return 0;
  }
}

function matchesTemporalScore(t: Track, temporal: TemporalContextInfo): number {
  const slug = getTrackSlug(t);
  const text = `${t.title} ${t.album_or_collection || ''}`.toLowerCase();

  switch (temporal.bucket) {
    case 'friday_jummah':
      if (text.includes('kahf') || t.surah_number === 18) return 1.0;
      if (text.includes('durood') || text.includes('salawat') || slug === 'naats') return 0.8;
      if (slug === 'quran' || slug === 'bayans') return 0.65;
      return 0.25;
    case 'fajr':
      if (slug === 'azkar' || text.includes('yaseen') || text.includes('ya-sin') || text.includes('fajr')) return 0.95;
      if (slug === 'quran') return 0.78;
      return 0.25;
    case 'daytime':
      if (slug === 'bayans' || slug === 'tafsir-dars') return 0.88;
      if (slug === 'quran') return 0.75;
      return 0.45;
    case 'maghrib_evening':
      if (slug === 'azkar' || text.includes('waqiah') || slug === 'naats') return 0.9;
      if (slug === 'quran') return 0.72;
      return 0.35;
    case 'night_tahajjud':
      if (text.includes('mulk') || t.surah_number === 67 || text.includes('muzzammil') || text.includes('sajdah')) return 1.0;
      if (slug === 'quran' || slug === 'azkar') return 0.8;
      return 0.15;
    default:
      return 0.4;
  }
}

function isSequentialSurah(a: Track | null | undefined, b: Track | null | undefined): boolean {
  if (!a || !b) return false;
  if (!a.surah_number || !b.surah_number) return false;
  return a.reciter_id === b.reciter_id && b.surah_number === a.surah_number + 1;
}

/**
 * Local SPDD Re-Ranker matching worker/recEngine.js:
 * - 75/25 familiarity/novelty ratio
 * - No back-to-back reciter (except sequential Surahs)
 * - Dynamic Skip Guard locks next 3 slots to familiar comfort tracks
 * - Impression fatigue decay when ignored >= 3 times
 */
function localSpddRerank(
  candidates: Track[],
  opts: {
    seedTrack?: Track | null;
    likedSet: Set<string>;
    recentSet: Set<string>;
    followedScholars: Set<string>;
    clipBoostSet: Set<string>;
    temporal: TemporalContextInfo;
    mood: MoodSlug;
    skipGuardRemaining: number;
    limit: number;
    seed?: string;
    excludeSet?: Set<string>;
  }
): Track[] {
  const scored = candidates.map((t) => {
    const isFamiliar =
      opts.likedSet.has(t.id) ||
      opts.followedScholars.has(t.reciter_id) ||
      opts.recentSet.has(t.id);
    const clipBoost = opts.clipBoostSet.has(t.id) ? 0.55 : 0;
    const moodScore = matchesMoodScore(t, opts.mood);
    const temporalScore = matchesTemporalScore(t, opts.temporal);
    const fatigueCount = telemetryService.getIgnoredImpressionCount(t.id);
    const fatiguePenalty = fatigueCount >= 3 ? Math.min(0.45, (fatigueCount - 2) * 0.15) : 0;
    const seenDemotion = opts.excludeSet?.has(t.id) ? 0.55 : 0;
    const seedJitter = opts.seed ? seededTrackHash(opts.seed, t.id) * 0.48 : 0;

    // Nostalgia Window (Days 0-7 cooldown, Days 21-60 Gaussian resurgence boost)
    let nostalgiaScore = 0;
    const mem = telemetryService.getTrackMemory(t.id);
    if (mem && mem.repeatCount >= 5) {
      const daysAgo = (Date.now() - mem.lastPlayedAt) / 86_400_000;
      if (daysAgo <= 7) {
        nostalgiaScore = -0.35 * (1 - daysAgo / 7);
      } else if (daysAgo >= 14 && daysAgo <= 75) {
        nostalgiaScore = 0.65 * Math.exp(-0.5 * ((daysAgo - 38) / 14) ** 2);
      }
    }

    let seedBonus = 0;
    if (opts.seedTrack) {
      if (isSequentialSurah(opts.seedTrack, t)) seedBonus += 0.45;
      else if (getTrackSlug(t) === getTrackSlug(opts.seedTrack)) seedBonus += 0.25;
      if (t.reciter_id === opts.seedTrack.reciter_id && !isSequentialSurah(opts.seedTrack, t)) {
        seedBonus -= 0.15;
      }
    }

    const comfortBonus = isFamiliar ? 0.35 : 0;
    const score =
      0.32 * moodScore +
      0.26 * temporalScore +
      comfortBonus +
      nostalgiaScore +
      clipBoost +
      seedBonus +
      seedJitter -
      fatiguePenalty -
      seenDemotion;

    return { track: t, score, isFamiliar };
  });

  scored.sort((a, b) => b.score - a.score);

  const selected: Track[] = [];
  const remaining = [...scored];
  const reciterCounts = new Map<string, number>();
  let comfortSlotsLeft = opts.skipGuardRemaining;

  while (selected.length < opts.limit && remaining.length > 0) {
    const last = selected[selected.length - 1] || opts.seedTrack || null;
    const slotIdx = selected.length;
    const isExplorationSlot = comfortSlotsLeft <= 0 && slotIdx > 0 && slotIdx % 4 === 3;

    let bestIdx = -1;
    let bestAdjusted = -Infinity;

    for (let i = 0; i < Math.min(remaining.length, 60); i++) {
      const cand = remaining[i];
      const sameAsPrevReciter = last && cand.track.reciter_id === last.reciter_id;
      const sequential = isSequentialSurah(last, cand.track);

      // Hard rule: never back-to-back reciter except sequential Surah
      if (sameAsPrevReciter && !sequential && remaining.length > 3) {
        continue;
      }

      let adj = cand.score;
      const seenCount = reciterCounts.get(cand.track.reciter_id) || 0;
      adj -= seenCount * 0.18;

      if (comfortSlotsLeft > 0) {
        adj += cand.isFamiliar ? 0.6 : -0.35;
      } else if (isExplorationSlot) {
        adj += cand.isFamiliar ? -0.25 : 0.45;
      } else {
        // 75% familiarity bias
        adj += cand.isFamiliar ? 0.15 : 0;
      }

      if (adj > bestAdjusted) {
        bestAdjusted = adj;
        bestIdx = i;
      }
    }

    if (bestIdx === -1) bestIdx = 0;
    const [picked] = remaining.splice(bestIdx, 1);
    selected.push(picked.track);
    reciterCounts.set(
      picked.track.reciter_id,
      (reciterCounts.get(picked.track.reciter_id) || 0) + 1
    );
    if (comfortSlotsLeft > 0) comfortSlotsLeft -= 1;
  }

  return selected;
}

function hydrateTracksFromApi(rawItems: any[], catalog: CatalogSnapshot | null): Track[] {
  if (!Array.isArray(rawItems) || rawItems.length === 0) return [];
  const tracksById = new Map((catalog?.tracks || []).map((t) => [t.id, t]));
  const recitersById = new Map((catalog?.reciters || []).map((r) => [r.id, r]));
  const categoriesById = new Map((catalog?.categories || []).map((c) => [c.id, c]));

  const out: Track[] = [];
  const seen = new Set<string>();
  for (const item of rawItems) {
    const id = item?.id || item?.item_id;
    if (!id || seen.has(id)) continue;
    const localMatch = tracksById.get(id);
    if (localMatch) {
      out.push(localMatch);
      seen.add(id);
    } else if (item?.audio_64k_url || item?.audio_320k_url) {
      out.push(sanitizeTrack(item, recitersById, categoriesById));
      seen.add(id);
    }
  }
  return out;
}

export function findSurahKahfTrack(tracks: Track[]): Track | null {
  return (
    tracks.find(
      (t) =>
        t.surah_number === 18 ||
        (getTrackSlug(t) === 'quran' && /al[-\s]?kahf|\bkahf\b/i.test(t.title))
    ) || null
  );
}

export async function fetchDynamicHomeFeed(params: {
  catalog: CatalogSnapshot | null;
  mood: MoodSlug;
  likedTrackIds: string[];
  recentTrackIds: string[];
  followedScholarIds: string[];
  seed?: string;
  excludeIds?: string[];
}): Promise<DynamicHomeFeedResponse> {
  const now = new Date();
  const temporal = resolveLocalTemporalContext(now);
  const skipGuardRemaining = telemetryService.getSkipGuardRemaining();
  const allTracks = params.catalog?.tracks || [];
  const surahKahfTrack = findSurahKahfTrack(allTracks);
  const activeSeed = params.seed || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
  const excludeSet = new Set(params.excludeIds || []);

  const likedSet = new Set(params.likedTrackIds);
  const recentSet = new Set([
    ...telemetryService.getRecentSessionTrackIds(),
    ...params.recentTrackIds,
  ]);
  const followedSet = new Set(params.followedScholarIds);
  const clipBoostSet = new Set(telemetryService.getClipBoostedTrackIds());

  // 0. Phase 4 On-Device Offline Fallback Ranker (instant zero-network playback from cached library)
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineRanked = await getOfflineRankedQueue({
      likedTrackIds: params.likedTrackIds,
      localHour: temporal.localHour,
      dayOfWeek: temporal.dayOfWeek,
      limit: 24,
    });
    if (offlineRanked.length > 0) {
      return {
        temporal,
        mood: params.mood,
        skipGuardRemaining,
        shelves: [
          {
            id: 'offline-library-ranked',
            title: 'Offline Ready · Your Library',
            subtitle: 'Ranked locally for your listening flow with zero network required',
            tracks: offlineRanked,
          },
        ],
        quickPicks: offlineRanked.slice(0, 8),
        surahKahfTrack: findSurahKahfTrack(offlineRanked) || surahKahfTrack,
        source: 'local_fallback',
      };
    }
  }

  // 1. Try live Cloudflare Worker recommendation endpoint
  try {
    const qs = new URLSearchParams({
      localHour: String(temporal.localHour),
      dayOfWeek: String(temporal.dayOfWeek),
      seed: activeSeed,
    });
    if (params.mood && params.mood !== 'all') {
      qs.set('mood', params.mood);
    }
    if (excludeSet.size > 0) {
      qs.set('exclude', Array.from(excludeSet).slice(-40).join(','));
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3200) : null;
    const res = await fetch(`${getApiBase()}/api/feed/home?${qs.toString()}`, {
      cache: 'no-store',
      headers: {
        'X-Lawaih-User': telemetryService.getUserId(),
      },
      signal: controller?.signal,
    });
    if (timer) clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const apiShelves: HomeRecommendationShelf[] = [];
      const rawShelves = data?.shelves;
      const tCtx = data?.temporalContext || data?.temporal;

      if (Array.isArray(rawShelves)) {
        for (const s of rawShelves) {
          const hydrated = hydrateTracksFromApi(s.items || s.tracks || [], params.catalog);
          if (hydrated.length > 0) {
            apiShelves.push({
              id: s.id || `shelf-${apiShelves.length}`,
              title: s.title || temporal.shelfTitle,
              subtitle: s.subtitle || temporal.subtitle,
              tracks: hydrated,
              isExploration: Boolean(s.isExploration),
            });
          }
        }
      } else if (rawShelves && typeof rawShelves === 'object') {
        const temporalTracksApi = hydrateTracksFromApi(
          rawShelves.temporalShelf || rawShelves.dailyMix || [],
          params.catalog
        );
        if (temporalTracksApi.length > 0) {
          apiShelves.push({
            id: params.mood !== 'all' ? `mood-${params.mood}` : `temporal-${tCtx?.slot || temporal.bucket}`,
            title:
              params.mood !== 'all'
                ? `${MOOD_CHIPS.find((m) => m.id === params.mood)?.label || params.mood} — Pivoted For You`
                : tCtx?.shelfTitle || temporal.shelfTitle,
            subtitle: tCtx?.shelfSubtitle || temporal.subtitle,
            tracks: temporalTracksApi,
          });
        }
        const weeklyTracksApi = hydrateTracksFromApi(
          rawShelves.weeklyNoor || [],
          params.catalog
        );
        if (weeklyTracksApi.length > 0) {
          apiShelves.push({
            id: 'discover-weekly-noor',
            title: 'Discover Verified Sunni Voices',
            subtitle: 'Fresh recitations & lectures matched to your spiritual taste',
            tracks: weeklyTracksApi,
            isExploration: true,
          });
        }
      }

      if (apiShelves.length > 0) {
        const clipBoosted = allTracks.filter((t) => clipBoostSet.has(t.id));
        const apiQuick = hydrateTracksFromApi(rawShelves?.quickPicks || [], params.catalog);
        const baseQuickPicks = apiQuick.length > 0 ? apiQuick : apiShelves[0].tracks;
        const quickPicks = [
          ...clipBoosted,
          ...baseQuickPicks.filter((t) => !clipBoostSet.has(t.id)),
        ].slice(0, 8);

        return {
          temporal: {
            ...temporal,
            greeting: tCtx?.greeting || temporal.greeting,
            subtitle: tCtx?.shelfSubtitle || tCtx?.subtitle || temporal.subtitle,
            shelfTitle: tCtx?.shelfTitle || temporal.shelfTitle,
          },
          mood: params.mood,
          skipGuardRemaining:
            typeof data?.skipGuardRemaining === 'number'
              ? data.skipGuardRemaining
              : skipGuardRemaining,
          shelves: apiShelves,
          quickPicks,
          surahKahfTrack,
          source: 'worker',
        };
      }
    }
  } catch {
    // Fall through cleanly to local SPDD engine
  }

  // 2. Local SPDD + Temporal + Mood Fallback (works identically offline & in preview)
  const temporalTracks = localSpddRerank(allTracks, {
    likedSet,
    recentSet,
    followedScholars: followedSet,
    clipBoostSet,
    temporal,
    mood: params.mood,
    skipGuardRemaining,
    limit: 12,
    seed: activeSeed,
    excludeSet,
  });

  const moodChip = MOOD_CHIPS.find((m) => m.id === params.mood);
  const shelves: HomeRecommendationShelf[] = [];

  if (temporalTracks.length > 0) {
    shelves.push({
      id: params.mood !== 'all' ? `mood-${params.mood}` : `temporal-${temporal.bucket}`,
      title:
        params.mood !== 'all' && moodChip
          ? `${moodChip.label} — Pivoted For You`
          : temporal.shelfTitle,
      subtitle:
        params.mood !== 'all' && moodChip
          ? `${moodChip.subtitle} • Live session-tuned`
          : temporal.subtitle,
      tracks: temporalTracks,
    });
  }

  // Cross-format bridge shelf (e.g., Quran listeners -> matching Sunni Tafsir/Naat)
  const crossFormatCandidates = allTracks.filter(
    (t) => !temporalTracks.slice(0, 6).some((x) => x.id === t.id)
  );
  const discoveryTracks = localSpddRerank(crossFormatCandidates, {
    likedSet,
    recentSet,
    followedScholars: followedSet,
    clipBoostSet,
    temporal,
    mood: params.mood,
    skipGuardRemaining: 0,
    limit: 10,
    seed: `${activeSeed}:discovery`,
    excludeSet,
  });

  if (discoveryTracks.length > 0) {
    shelves.push({
      id: 'discover-verified-voices',
      title: 'Discover Verified Sunni Voices',
      subtitle: 'Fresh recitations & lectures matched to your spiritual taste',
      tracks: discoveryTracks,
      isExploration: true,
    });
  }

  const clipBoosted = allTracks.filter((t) => clipBoostSet.has(t.id));
  const quickPicks = [
    ...clipBoosted,
    ...temporalTracks.filter((t) => !clipBoostSet.has(t.id)),
  ].slice(0, 8);

  return {
    temporal,
    mood: params.mood,
    skipGuardRemaining,
    shelves,
    quickPicks,
    surahKahfTrack,
    source: 'local_fallback',
  };
}

export async function fetchAutoplayQueue(params: {
  seedTrack: Track;
  catalog: CatalogSnapshot | null;
  excludeIds?: string[];
  mood?: MoodSlug;
  likedTrackIds?: string[];
  recentTrackIds?: string[];
  followedScholarIds?: string[];
  exitRescue?: boolean;
  limit?: number;
}): Promise<Track[]> {
  const limit = Math.max(4, Math.min(20, params.limit || 10));
  const excludeSet = new Set([params.seedTrack.id, ...(params.excludeIds || [])]);
  const activeMood = (params.mood || telemetryService.getActiveMood() || 'all') as MoodSlug;
  const exitRescue = Boolean(params.exitRescue) || telemetryService.isExitRescueActive();
  const skipGuardRemaining = exitRescue ? 3 : telemetryService.getSkipGuardRemaining();

  // 0. Phase 4 On-Device Offline Autoplay Queue
  if (Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false) {
    const offlineRanked = (
      await getOfflineRankedQueue({
        likedTrackIds: params.likedTrackIds,
        currentTrack: params.seedTrack,
        limit: limit + excludeSet.size,
      })
    ).filter((t) => !excludeSet.has(t.id));
    if (offlineRanked.length > 0) {
      return offlineRanked.slice(0, limit);
    }
  }

  // 1. Try Cloudflare Worker Autoplay Queue endpoint
  try {
    const now = new Date();
    const qs = new URLSearchParams({
      seedTrackId: params.seedTrack.id,
      limit: String(limit),
      localHour: String(now.getHours()),
      dayOfWeek: String(now.getDay()),
      skipGuard: String(skipGuardRemaining),
    });
    if (exitRescue) {
      qs.set('exitRescue', '1');
    }
    if (excludeSet.size > 0) {
      qs.set('excludeIds', Array.from(excludeSet).slice(-40).join(','));
    }
    if (activeMood && activeMood !== 'all') {
      qs.set('mood', activeMood);
    }

    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
    const res = await fetch(`${getApiBase()}/api/queue/autoplay?${qs.toString()}`, {
      headers: {
        'X-Lawaih-User': telemetryService.getUserId(),
      },
      signal: controller?.signal,
    });
    if (timer) clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const hydrated = hydrateTracksFromApi(data?.queue || data?.tracks || [], params.catalog).filter(
        (t) => !excludeSet.has(t.id)
      );
      if (hydrated.length > 0) {
        return hydrated;
      }
    }
  } catch {
    // Graceful local SPDD fallback
  }

  // 2. Local SPDD Autoplay Engine (Zero dead ends!)
  const allTracks = (params.catalog?.tracks || []).filter(
    (t) => !t.is_live_stream && !excludeSet.has(t.id)
  );
  if (allTracks.length === 0) return [];

  return localSpddRerank(allTracks, {
    seedTrack: params.seedTrack,
    likedSet: new Set(params.likedTrackIds || []),
    recentSet: new Set([
      ...telemetryService.getRecentSessionTrackIds(),
      ...(params.recentTrackIds || []),
    ]),
    followedScholars: new Set(params.followedScholarIds || []),
    clipBoostSet: new Set(telemetryService.getClipBoostedTrackIds()),
    temporal: resolveLocalTemporalContext(),
    mood: activeMood,
    skipGuardRemaining,
    limit,
  });
}

export async function seedTasteFromOnboarding(payload: {
  scholarIds: string[];
  languages: string[];
  intents: string[];
}): Promise<boolean> {
  try {
    const res = await fetch(`${getApiBase()}/api/onboarding/seed-taste`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lawaih-User': telemetryService.getUserId(),
      },
      body: JSON.stringify({
        userId: telemetryService.getUserId(),
        scholarIds: payload.scholarIds,
        languages: payload.languages,
        intents: payload.intents,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function importTasteFromInput(
  rawInput: string,
  catalog: CatalogSnapshot | null
): Promise<ImportTasteResult> {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return {
      matchedScholars: [],
      starterTracks: [],
      extractedTokens: [],
      message: 'Paste a Spotify/YouTube link or scholar names to match.',
    };
  }

  // 1. Try Worker SSRF-safe importer endpoint
  try {
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3500) : null;
    const res = await fetch(`${getApiBase()}/api/onboarding/import-taste`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lawaih-User': telemetryService.getUserId(),
      },
      body: JSON.stringify({
        userId: telemetryService.getUserId(),
        rawInput: trimmed,
      }),
      signal: controller?.signal,
    });
    if (timer) clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const matchedScholars = Array.isArray(data?.matchedScholars) ? data.matchedScholars : [];
      const starterTracks = hydrateTracksFromApi(data?.starterTracks || [], catalog);
      if (matchedScholars.length > 0 || starterTracks.length > 0) {
        return {
          matchedScholars,
          starterTracks,
          extractedTokens: Array.isArray(data?.extractedTokens) ? data.extractedTokens : [],
          message:
            data?.message ||
            `Matched ${matchedScholars.length} verified voice${matchedScholars.length === 1 ? '' : 's'} & ${starterTracks.length} tracks.`,
        };
      }
    }
  } catch {
    // Local fuzzy fallback
  }

  // 2. Local safe fuzzy matching against verified Taffarus catalog (zero external fetch)
  const cleaned = trimmed
    .replace(/https?:\/\/[^\s]+/gi, (url) => {
      try {
        const parsed = new URL(url);
        return decodeURIComponent(
          `${parsed.pathname} ${parsed.searchParams.get('q') || ''} ${parsed.searchParams.get('search_query') || ''}`
        );
      } catch {
        return '';
      }
    })
    .replace(/[\/_\-?&=+,;|]+/g, ' ')
    .toLowerCase();

  const stopWords = new Set([
    'https', 'http', 'www', 'spotify', 'youtube', 'music', 'com', 'open', 'playlist',
    'track', 'album', 'watch', 'list', 'si', 'feature', 'share', 'the', 'and', 'for', 'with',
  ]);
  const tokens = Array.from(
    new Set(
      cleaned
        .split(/\s+/)
        .map((w) => w.trim())
        .filter((w) => w.length >= 3 && !stopWords.has(w))
    )
  ).slice(0, 20);

  const reciters: Reciter[] = catalog?.reciters || [];
  const tracks: Track[] = catalog?.tracks || [];

  const matchedScholars = reciters
    .filter((r) => {
      const hay = `${r.name} ${r.slug || ''} ${r.bio || ''}`.toLowerCase();
      return tokens.some((tok) => hay.includes(tok));
    })
    .slice(0, 8)
    .map((r) => ({
      id: r.id,
      name: r.name,
      slug: r.slug,
      avatar_url: r.avatar_url,
    }));

  const scholarIdSet = new Set(matchedScholars.map((s) => s.id));
  const starterTracks = tracks
    .filter((t) => {
      if (scholarIdSet.has(t.reciter_id)) return true;
      const hay = `${t.title} ${t.album_or_collection || ''} ${t.reciter?.name || ''}`.toLowerCase();
      return tokens.some((tok) => hay.includes(tok));
    })
    .slice(0, 12);

  return {
    matchedScholars,
    starterTracks,
    extractedTokens: tokens,
    message:
      matchedScholars.length > 0 || starterTracks.length > 0
        ? `Matched ${matchedScholars.length} verified voices & ${starterTracks.length} tracks from Taffarus's Sunni library.`
        : 'No direct match found — try typing scholar names like "Mishary", "Owais Raza Qadri", "Saqib Raza", or "Surah Rahman".',
  };
}

/**
 * Builds curated 15–45s Reflection Clips from verified catalog tracks
 * for the cross-surface discovery flywheel.
 */
export function buildReflectionClips(tracks: Track[]): ReflectionClipItem[] {
  if (!tracks || tracks.length === 0) return [];
  const picks: Track[] = [];
  const seenReciters = new Set<string>();

  // Prioritize diverse high-resonance clips across Quran, Naats, Bayans, Azkar
  const preferredOrder = ['quran', 'naats', 'bayans', 'tafsir-dars', 'azkar', 'nasheeds'];
  for (const slug of preferredOrder) {
    const matches = tracks.filter((t) => getTrackSlug(t) === slug && !t.is_live_stream);
    for (const t of matches) {
      if (picks.length >= 12) break;
      if (seenReciters.has(t.reciter_id) && picks.length < 8) continue;
      seenReciters.add(t.reciter_id);
      picks.push(t);
      if (picks.filter((x) => getTrackSlug(x) === slug).length >= 3) break;
    }
  }

  return picks.map((track, idx) => {
    const slug = getTrackSlug(track);
    const dur = track.duration_sec || 180;
    const clipStartSec = slug === 'quran' ? 0 : Math.min(Math.max(15, Math.floor(dur * 0.15)), 90);
    const clipDurationSec = 30;
    const categoryLabel =
      slug === 'quran'
        ? 'Quran Reflection'
        : slug === 'naats'
        ? 'Soulful Naat Clip'
        : slug === 'bayans' || slug === 'tafsir-dars'
        ? '30s Scholar Gem'
        : 'Daily Zikr';

    const hookLabel =
      slug === 'quran'
        ? 'Synced Mushaf Highlight'
        : slug === 'naats'
        ? 'Pure Vocal Kalam'
        : slug === 'bayans' || slug === 'tafsir-dars'
        ? 'Heart-Softening Reminder'
        : 'Tranquil Remembrance';

    return {
      id: `clip-${track.id}-${idx}`,
      track,
      clipStartSec,
      clipDurationSec,
      hookLabel,
      excerptArabic:
        slug === 'quran'
          ? 'أَلَا بِذِكْرِ اللَّهِ تَطْمَئِنُّ الْقُلُوبُ'
          : undefined,
      excerptEnglish:
        slug === 'quran'
          ? 'Verily, in the remembrance of Allah do hearts find tranquility.'
          : `${track.title} — ${track.reciter?.name || 'Verified Sunni Scholar'}`,
      categoryLabel,
    };
  });
}

const warmedTrackIds = new Set<string>();

/**
 * 15-Second Pre-Fetch Engine:
 * Pre-warms audio bytes (lightweight Range probe) + synced Mushaf/lyrics into lawaih_lyrics_cache_v4
 * so transitions between Autoplay tracks are instantaneous.
 */
export function prefetchNextTrackAndLyrics(nextTrack: Track | null | undefined) {
  if (!nextTrack || nextTrack.is_live_stream) return;
  if (warmedTrackIds.has(nextTrack.id)) return;
  warmedTrackIds.add(nextTrack.id);

  // 1. Pre-warm synced Quran/lyrics cache (preserves lawaih_lyrics_cache_v4)
  try {
    prefetchSyncedLyrics(nextTrack);
  } catch {
    // ignore
  }

  // 2. Warm audio connection / metadata on web without blowing bandwidth
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const conn = (navigator as any)?.connection;
    if (conn?.saveData) return;
    const url = nextTrack.audio_64k_url || nextTrack.audio_320k_url;
    if (!url || !/^https?:\/\//i.test(url)) return;
    try {
      const probe = new window.Audio();
      probe.preload = 'metadata';
      probe.src = url;
      probe.load();
    } catch {
      // ignore
    }
  }
}

/**
 * Smart Offline Pre-Caching helper:
 * When online (and not in Save-Data mode), pre-caches lyrics & warms top Daily Mix / Surah Al-Kahf.
 */
export function smartPrecacheDailyMix(tracks: Track[]) {
  if (!tracks || tracks.length === 0) return;
  if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
    const conn = (navigator as any)?.connection;
    if (conn?.saveData) return;
  }
  const topPicks = tracks.filter((t) => !t.is_live_stream).slice(0, 3);
  topPicks.forEach((track, i) => {
    setTimeout(() => {
      prefetchNextTrackAndLyrics(track);
    }, i * 1200);
  });
}

/**
 * Triple-Hybrid Personalized Search Client (GET /api/search):
 * Combines pg_trgm typo/transliteration tolerance + bge-m3 semantic intent + long_term_vector.
 */
export async function fetchHybridSearch(
  query: string,
  catalog: CatalogSnapshot | null,
  limit = 20
): Promise<{ tracks: Track[]; mode: string }> {
  const trimmed = query.trim();
  if (!trimmed) return { tracks: [], mode: 'empty' };

  try {
    const qs = new URLSearchParams({ q: trimmed, limit: String(limit) });
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = controller ? setTimeout(() => controller.abort(), 3200) : null;
    const res = await fetch(`${getApiBase()}/api/search?${qs.toString()}`, {
      headers: { 'X-Lawaih-User': telemetryService.getUserId() },
      signal: controller?.signal,
    });
    if (timer) clearTimeout(timer);

    if (res.ok) {
      const data = await res.json();
      const tracks = hydrateTracksFromApi(data?.tracks || [], catalog);
      if (tracks.length > 0) {
        return { tracks, mode: data?.mode || 'triple_hybrid' };
      }
    }
  } catch {
    // Graceful local fallback
  }

  const lower = trimmed.toLowerCase();
  const local = (catalog?.tracks || [])
    .filter((t) => {
      const hay = `${t.title} ${t.reciter?.name || ''} ${t.album_or_collection || ''}`.toLowerCase();
      return hay.includes(lower);
    })
    .slice(0, limit);
  return { tracks: local, mode: 'local_fallback' };
}

function seededTrackHash(seed: string, trackId: string): number {
  const input = `${seed}:${trackId}`;
  let h = 2166136261;
  for (let i = 0; i < input.length; i += 1) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0) / 4294967295;
}

function classifyLocalTrendingBucket(t: Track): 'naat' | 'bayan' | 'quran' {
  const hay = `${t.category?.slug || t.category_slug || ''} ${t.category?.name || ''} ${
    t.album_or_collection || ''
  }`.toLowerCase();
  if (/\b(naat|naats|nasheed|nasheeds|hamd|manqabat|salam|milad)\b/.test(hay)) return 'naat';
  if (/\b(quran|tilawat|surah|mushaf|tajwid)\b/.test(hay)) return 'quran';
  return 'bayan';
}

export function buildLocalTrendingNowFeed(params: {
  seed: string;
  catalog: CatalogSnapshot | null;
  preferredScholarIds?: string[];
  preferredLanguages?: string[];
  limit?: number;
}): Track[] {
  const limit = Math.max(12, Math.min(36, params.limit ?? 36));
  const raw = (params.catalog?.tracks || []).filter(
    (t) => !t.is_live_stream && !isGarbageTrack(t)
  );
  if (raw.length === 0) return [];

  const isFriday = new Date().getDay() === 5;
  const scholarSet = new Set(params.preferredScholarIds || []);
  const langSet = new Set((params.preferredLanguages || []).map((l) => l.toLowerCase()));

  const scored = raw.map((t) => {
    const playNorm = Math.log1p(Math.max(0, Number(t.play_count) || 0)) / Math.log1p(10000);
    const scholarBoost = scholarSet.has(t.reciter_id) ? 0.35 : 0;
    const langBoost =
      Array.isArray(t.genre_tags) && t.genre_tags.some((g) => langSet.has(g.toLowerCase()))
        ? 0.15
        : 0;
    const featuredBoost = t.is_featured ? 0.28 : 0;
    const artBoost = t.cover_url || t.reciter?.avatar_url ? 0.15 : 0;
    const fridayKahfBoost =
      isFriday && (t.surah_number === 18 || /\b(al[-\s]?kahf|kahf)\b/i.test(t.title || ''))
        ? 1.5
        : 0;
    const jitter = seededTrackHash(params.seed, t.id) * 0.42;
    return {
      track: t,
      bucket: classifyLocalTrendingBucket(t),
      score: playNorm + scholarBoost + langBoost + featuredBoost + artBoost + fridayKahfBoost + jitter,
    };
  });

  scored.sort((a, b) => b.score - a.score);

  const buckets: Record<'naat' | 'bayan' | 'quran', Track[]> = {
    naat: scored.filter((s) => s.bucket === 'naat').map((s) => s.track),
    bayan: scored.filter((s) => s.bucket === 'bayan').map((s) => s.track),
    quran: scored.filter((s) => s.bucket === 'quran').map((s) => s.track),
  };

  const SLOT_PATTERN: Array<'naat' | 'bayan' | 'quran'> = [
    'naat', 'bayan', 'naat', 'quran',
    'naat', 'bayan', 'naat', 'quran',
    'naat', 'bayan', 'naat', 'quran',
  ];

  const selected: Track[] = [];
  const usedIds = new Set<string>();
  const scholarCounts = new Map<string, number>();

  const pickFromBucket = (bName: 'naat' | 'bayan' | 'quran', prevScholar: string | null): Track | null => {
    const arr = buckets[bName];
    for (let i = 0; i < arr.length; i += 1) {
      const cand = arr[i];
      if (usedIds.has(cand.id)) continue;
      const key = cand.reciter_id || cand.id;
      if ((scholarCounts.get(key) || 0) >= 2) continue;
      if (prevScholar && cand.reciter_id === prevScholar) continue;
      arr.splice(i, 1);
      return cand;
    }
    return null;
  };

  while (selected.length < limit) {
    const slotBucket = SLOT_PATTERN[selected.length % SLOT_PATTERN.length];
    const prevScholar = selected.length > 0 ? selected[selected.length - 1].reciter_id : null;
    const order = [slotBucket, ...(['naat', 'bayan', 'quran'] as const).filter((b) => b !== slotBucket)];
    let picked: Track | null = null;
    for (const bName of order) {
      picked = pickFromBucket(bName, prevScholar);
      if (picked) break;
    }
    if (!picked) {
      for (const bName of order) {
        const arr = buckets[bName];
        const idx = arr.findIndex((c) => !usedIds.has(c.id));
        if (idx >= 0) {
          picked = arr.splice(idx, 1)[0];
          break;
        }
      }
    }
    if (!picked) break;
    usedIds.add(picked.id);
    selected.push(picked);
    const key = picked.reciter_id || picked.id;
    scholarCounts.set(key, (scholarCounts.get(key) || 0) + 1);
  }
  return selected;
}

export async function fetchTrendingNowFeed(params: {
  actorId?: string;
  seed: string;
  catalog: CatalogSnapshot | null;
  preferredScholarIds?: string[];
  preferredLanguages?: string[];
  limit?: number;
}): Promise<Track[]> {
  const limit = Math.max(12, Math.min(36, params.limit ?? 36));
  const actorId = params.actorId || telemetryService.getUserId();

  const isOffline =
    Platform.OS === 'web' && typeof navigator !== 'undefined' && navigator.onLine === false;

  if (!isOffline) {
    try {
      const qs = new URLSearchParams({
        actor_id: actorId,
        seed: params.seed,
        limit: String(limit),
      });
      const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      const timer = controller ? setTimeout(() => controller.abort(), 3000) : null;
      const res = await fetch(`${getApiBase()}/api/feed/trending-now?${qs.toString()}`, {
        cache: 'no-store',
        headers: { 'X-Lawaih-User': actorId },
        signal: controller?.signal,
      });
      if (timer) clearTimeout(timer);

      if (res.ok) {
        const data = await res.json();
        const rawList = Array.isArray(data?.tracks) ? data.tracks : [];
        const playMap = new Map<string, number>();
        for (const item of rawList) {
          if (item?.id && typeof item?.play_count === 'number' && item.play_count > 0) {
            playMap.set(item.id, item.play_count);
          }
        }
        const hydrated = hydrateTracksFromApi(rawList, params.catalog)
          .filter((t) => !isGarbageTrack(t))
          .map((t) =>
            playMap.has(t.id) && !t.play_count ? { ...t, play_count: playMap.get(t.id) } : t
          );
        if (hydrated.length >= 12) {
          return hydrated.slice(0, limit);
        }
      }
    } catch {
      // Fall back to deterministic seeded local ranking
    }
  }

  return buildLocalTrendingNowFeed(params);
}
