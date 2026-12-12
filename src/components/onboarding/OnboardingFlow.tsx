import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Image,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LinearGradient } from 'expo-linear-gradient';
import { ENCORE, Z_INDEX } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { useKeyboardOpen } from '../../hooks/useKeyboardOpen';
import { toDisplayImageUri } from '../../services/artworkResolver';
import {
  getScholarInitials,
  isExcludedScholar,
  resolveScholarAvatar,
} from '../../utils/catalogHygiene';
import { LawaihMarkSvg } from '../encore/GlobalTopBar';
import { MigrationImporter } from '../MigrationImporter';
import {
  ImportTasteResult,
  importTasteFromInput,
} from '../../services/recommendationService';
import { LAWAIH_TOKENS } from '../../theme/tokens';
import { Z_LOCAL } from '../../theme/zIndex';

const OnboardingScholarAvatar: React.FC<{
  scholar: OnboardingScholar;
}> = ({ scholar }) => {
  const canonicalUrl = resolveScholarAvatar(scholar);
  const proxiedUri = canonicalUrl ? toDisplayImageUri(canonicalUrl) : null;
  const directHttps =
    proxiedUri && proxiedUri.startsWith('/api/img?url=')
      ? (() => {
          try {
            const raw = decodeURIComponent(proxiedUri.slice('/api/img?url='.length));
            return /^https:\/\//i.test(raw) ? raw : null;
          } catch {
            return null;
          }
        })()
      : null;

  const [retryDirect, setRetryDirect] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const imgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    setRetryDirect(false);
    setFailed(false);
    setLoaded(false);
  }, [proxiedUri]);

  const activeSrc = retryDirect && directHttps ? directHttps : proxiedUri;

  useEffect(() => {
    const el = imgRef.current;
    if (el && el.complete && el.naturalWidth > 0) {
      setLoaded(true);
    }
  }, [activeSrc]);

  const initials = getScholarInitials(scholar.name);

  return (
    <div
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        borderRadius: '50%',
        overflow: 'hidden',
        backgroundColor: LAWAIH_TOKENS.bgElevated,
        border: '1px solid rgba(52, 136, 136, 0.35)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        boxSizing: 'border-box',
      }}
    >
      <span
        aria-hidden={Boolean(activeSrc && !failed && loaded)}
        style={{
          color: LAWAIH_TOKENS.textPrimary,
          fontSize: 24,
          fontWeight: 700,
          letterSpacing: 0.5,
          userSelect: 'none',
        }}
      >
        {initials}
      </span>
      {activeSrc && !failed ? (
        <img
          ref={imgRef}
          key={activeSrc}
          src={activeSrc}
          alt={scholar.name}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={() => setLoaded(true)}
          onError={() => {
            if (!retryDirect && directHttps) {
              setRetryDirect(true);
              setLoaded(false);
            } else {
              setFailed(true);
            }
          }}
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'top center',
            display: 'block',
            opacity: loaded ? 1 : 0,
            transition: 'opacity 180ms ease',
          }}
        />
      ) : null}
    </div>
  );
};

const API_BASE = Platform.OS === 'web' ? '' : 'https://taffarus.com';

const ONBOARDING_INTENTS = [
  { id: 'quran', label: 'Quran', icon: 'book-outline' },
  { id: 'lectures', label: 'Lectures', icon: 'mic-outline' },
  { id: 'naats', label: 'Naats', icon: 'musical-notes-outline' },
  { id: 'focus', label: 'Focus', icon: 'headset-outline' },
  { id: 'sleep', label: 'Sleep', icon: 'moon-outline' },
] as const;

interface OnboardingScholar {
  id: string;
  name: string;
  slug: string;
  avatar_url: string | null;
  track_count: number;
  category?: string;
}

interface OnboardingLanguage {
  code: string;
  name: string;
  nativeLabel: string;
  display: string;
  color: string;
  count: number;
}

interface Props {
  onNavigate: (path: string) => void;
}

type StepNum = 1 | 2 | 3 | 4;

const EDITORIAL_PHOTOS = [
  '/categories/quran-tilawat.jpg',
  '/categories/naat-madinah.jpg',
  '/categories/haramain-hajj.jpg',
  '/categories/sunni-kutub.jpg',
  '/categories/bayan-lectures.jpg',
  '/categories/tafsir-manuscript.jpg',
  '/categories/madinah-courtyard.jpg',
  '/categories/aulia-architecture.jpg',
  '/categories/islamic-arch.jpg',
];

const FALLBACK_LANGUAGES: OnboardingLanguage[] = [
  { code: 'Urdu', name: 'Urdu', nativeLabel: 'اردو', display: 'Urdu / اردو', color: ENCORE.bgEditorial, count: 2500 },
  { code: 'Arabic', name: 'Arabic', nativeLabel: 'العربية', display: 'Arabic / العربية', color: '#1A2B4C', count: 1800 },
  { code: 'English', name: 'English', nativeLabel: 'English', display: 'English', color: ENCORE.bgCharcoal, count: 600 },
  { code: 'Punjabi', name: 'Punjabi', nativeLabel: 'پنجابی', display: 'Punjabi / پنجابی', color: '#4A1C24', count: 240 },
  { code: 'Persian', name: 'Farsi', nativeLabel: 'فارسی', display: 'Farsi / فارسی', color: ENCORE.bgElevated, count: 160 },
  { code: 'Hindi', name: 'Hindi', nativeLabel: 'हिन्दी', display: 'Hindi / हिन्दी', color: '#252830', count: 120 },
];

const CARD_PALETTE = [ENCORE.bgEditorial, '#1A2B4C', ENCORE.bgCharcoal, '#4A1C24', ENCORE.bgElevated, '#252830'];

function buildPortraitSrc(url: string | null | undefined, fallbackIdx: number): string {
  if (url) {
    const resolved = toDisplayImageUri(url);
    if (resolved) return resolved;
  }
  const fallback = EDITORIAL_PHOTOS[fallbackIdx % EDITORIAL_PHOTOS.length];
  return Platform.OS === 'web' ? fallback : `${API_BASE}${fallback}`;
}

export const OnboardingFlow: React.FC<Props> = ({ onNavigate }) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const keyboardOpen = useKeyboardOpen();

  const { catalog, onboarding, completeOnboarding, skipOnboarding, createPlaylist, showToast } = useLawaih();

  const [step, setStep] = useState<StepNum>(1);
  const [exitingStep, setExitingStep] = useState<StepNum | null>(null);
  const [direction, setDirection] = useState<'fwd' | 'back'>('fwd');

  const [scholars, setScholars] = useState<OnboardingScholar[]>([]);
  const [allFetchedScholars, setAllFetchedScholars] = useState<OnboardingScholar[]>([]);
  const [scholarsLoading, setScholarsLoading] = useState<boolean>(true);
  const [searchQuery, setSearchQuery] = useState<string>('');

  const [languages, setLanguages] = useState<OnboardingLanguage[]>(FALLBACK_LANGUAGES);

  const [selectedScholarIds, setSelectedScholarIds] = useState<string[]>(() =>
    Array.isArray(onboarding.scholarIds) ? onboarding.scholarIds : []
  );
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>(() =>
    Array.isArray(onboarding.languages) && onboarding.languages.length > 0
      ? onboarding.languages
      : ['Urdu', 'Arabic']
  );
  const [selectedIntents, setSelectedIntents] = useState<string[]>(() =>
    Array.isArray(onboarding.intents) && onboarding.intents.length > 0
      ? onboarding.intents
      : ['quran', 'lectures']
  );
  const [importerOpen, setImporterOpen] = useState(false);
  const [importInput, setImportInput] = useState('');
  const [importing, setImporting] = useState(false);
  const [importResult, setImportResult] = useState<ImportTasteResult | null>(null);
  const [submitting, setSubmitting] = useState<boolean>(false);

  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchDebounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Transition helper with directional slide + fade choreography
  const goToStep = useCallback(
    (next: StepNum, dir: 'fwd' | 'back') => {
      if (next === step) return;
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      setExitingStep(step);
      setDirection(dir);
      setStep(next);
      exitTimerRef.current = setTimeout(() => {
        setExitingStep(null);
      }, 240);
    },
    [step]
  );

  useEffect(() => {
    return () => {
      if (exitTimerRef.current) clearTimeout(exitTimerRef.current);
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, []);

  // Prefetch live scholars & languages immediately on mount so Steps 2 & 3 open instantaneously
  useEffect(() => {
    let active = true;

    fetch(`${API_BASE}/api/onboarding/scholars?limit=48`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        const rows: OnboardingScholar[] = (Array.isArray(data?.scholars) ? data.scholars : []).filter(
          (r: OnboardingScholar) => r && !isExcludedScholar(r.name, r.slug)
        );
        if (rows.length > 0) {
          setScholars(rows);
          setAllFetchedScholars(rows);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (active) setScholarsLoading(false);
      });

    fetch(`${API_BASE}/api/onboarding/languages`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (!active) return;
        const rows: OnboardingLanguage[] = Array.isArray(data?.languages) ? data.languages : [];
        if (rows.length > 0) {
          setLanguages(rows.slice(0, 8));
        }
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  // Fallback to loaded catalog reciters if API hasn't returned yet or user is offline
  useEffect(() => {
    if (allFetchedScholars.length === 0 && catalog?.reciters?.length) {
      const mapped: OnboardingScholar[] = catalog.reciters
        .filter((r) => !isExcludedScholar(r.name, r.slug))
        .slice(0, 48)
        .map((r) => ({
          id: r.id,
          name: r.name,
          slug: r.slug,
          avatar_url: resolveScholarAvatar(r),
          track_count: 10,
        }));
      setAllFetchedScholars(mapped);
      if (!searchQuery.trim()) {
        setScholars(mapped);
      }
      setScholarsLoading(false);
    }
  }, [allFetchedScholars.length, catalog?.reciters, searchQuery]);

  // Live debounced scholar search against /api/onboarding/scholars?q=...&limit=40
  useEffect(() => {
    const q = searchQuery.trim();
    if (!q) {
      if (allFetchedScholars.length > 0) setScholars(allFetchedScholars);
      return;
    }

    if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    let cancelled = false;
    searchDebounceRef.current = setTimeout(() => {
      fetch(`${API_BASE}/api/onboarding/scholars?q=${encodeURIComponent(q)}&limit=40`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled) return;
          if (Array.isArray(data?.scholars)) {
            setScholars(
              data.scholars.filter(
                (r: OnboardingScholar) => r && !isExcludedScholar(r.name, r.slug)
              )
            );
          } else {
            const lower = q.toLowerCase();
            setScholars(
              allFetchedScholars.filter(
                (s) =>
                  s.name.toLowerCase().includes(lower) ||
                  s.slug.toLowerCase().includes(lower)
              )
            );
          }
        })
        .catch(() => {
          if (cancelled) return;
          const lower = q.toLowerCase();
          setScholars(
            allFetchedScholars.filter(
              (s) =>
                s.name.toLowerCase().includes(lower) ||
                s.slug.toLowerCase().includes(lower)
            )
          );
        });
    }, 180);

    return () => {
      cancelled = true;
      if (searchDebounceRef.current) clearTimeout(searchDebounceRef.current);
    };
  }, [searchQuery, allFetchedScholars]);

  const toggleScholar = useCallback((id: string) => {
    setSelectedScholarIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  }, []);

  const toggleLanguage = useCallback((code: string) => {
    setSelectedLanguages((prev) =>
      prev.includes(code) ? prev.filter((item) => item !== code) : [...prev, code]
    );
  }, []);

  const toggleIntent = useCallback((intentId: string) => {
    setSelectedIntents((prev) =>
      prev.includes(intentId) ? prev.filter((item) => item !== intentId) : [...prev, intentId]
    );
  }, []);

  const handleRunImport = useCallback(async () => {
    if (!importInput.trim() || importing) return;
    setImporting(true);
    try {
      const res = await importTasteFromInput(importInput, catalog);
      setImportResult(res);
      if (res.matchedScholars.length > 0) {
        setSelectedScholarIds((prev) =>
          Array.from(new Set([...prev, ...res.matchedScholars.map((s) => s.id)]))
        );
      }
      if (res.starterTracks.length > 0) {
        await createPlaylist(
          'Imported Favorites',
          undefined,
          res.starterTracks.map((t) => t.id)
        );
      }
      showToast(res.message);
    } finally {
      setImporting(false);
    }
  }, [importInput, importing, catalog, createPlaylist, showToast]);

  const handleFinish = useCallback(async () => {
    if (submitting) return;
    setSubmitting(true);
    try {
      await completeOnboarding({
        scholarIds: selectedScholarIds,
        languages: selectedLanguages,
        intents: selectedIntents,
      });
      onNavigate('/');
    } finally {
      setSubmitting(false);
    }
  }, [
    submitting,
    completeOnboarding,
    selectedScholarIds,
    selectedLanguages,
    selectedIntents,
    onNavigate,
  ]);

  // Build 3 live columns for Screen 1's tilted opposite-flow marquee (real photography + DB scholar/book art)
  const marqueeColumns = useMemo(() => {
    const portraitUrls = allFetchedScholars
      .filter((s) => Boolean(s.avatar_url))
      .slice(0, 12)
      .map((s) => toDisplayImageUri(s.avatar_url)!)
      .filter(Boolean);

    const bookUrls = (catalog?.books || [])
      .filter((b) => Boolean(b.cover_url))
      .slice(0, 6)
      .map((b) => toDisplayImageUri(b.cover_url)!)
      .filter(Boolean);

    const col1 = [
      EDITORIAL_PHOTOS[0],
      portraitUrls[0] || EDITORIAL_PHOTOS[3],
      EDITORIAL_PHOTOS[1],
      bookUrls[0] || EDITORIAL_PHOTOS[5],
      portraitUrls[3] || EDITORIAL_PHOTOS[6],
    ];
    const col2 = [
      portraitUrls[1] || EDITORIAL_PHOTOS[2],
      EDITORIAL_PHOTOS[4],
      bookUrls[1] || EDITORIAL_PHOTOS[3],
      portraitUrls[4] || EDITORIAL_PHOTOS[7],
      EDITORIAL_PHOTOS[8],
    ];
    const col3 = [
      EDITORIAL_PHOTOS[2],
      portraitUrls[2] || EDITORIAL_PHOTOS[5],
      EDITORIAL_PHOTOS[6],
      portraitUrls[5] || EDITORIAL_PHOTOS[0],
      bookUrls[2] || EDITORIAL_PHOTOS[7],
    ];

    return [col1, col2, col3];
  }, [allFetchedScholars, catalog?.books]);

  // Build 3 fanned live preview cards for Screen 4 using user's actual chosen scholars + a real DB book
  const fanPreviewCards = useMemo(() => {
    const byId = new Map(allFetchedScholars.map((s) => [s.id, s]));
    const pickedScholars = selectedScholarIds
      .map((id) => byId.get(id))
      .filter((s): s is OnboardingScholar => Boolean(s));

    const langSet = new Set(selectedLanguages.map((l) => l.toLowerCase()));
    const matchingBook =
      (catalog?.books || []).find(
        (b) => b.cover_url && langSet.has((b.language || '').toLowerCase())
      ) || (catalog?.books || []).find((b) => Boolean(b.cover_url));

    const firstScholar = pickedScholars[0] || allFetchedScholars[0];
    const secondScholar = pickedScholars[1] || allFetchedScholars[1];
    const thirdScholar = pickedScholars[2] || allFetchedScholars[2];

    const leftCard = {
      id: 'fan-left',
      image: secondScholar?.avatar_url ? toDisplayImageUri(secondScholar.avatar_url) : null,
      label: secondScholar?.name || 'Quran Tilawat',
      isPortrait: true,
      rot: '-8deg',
      x: '-92px',
      y: '12px',
      scale: '0.92',
      zIndex: 1,
      delay: '0ms',
    };

    const centerCard = {
      id: 'fan-center',
      image: firstScholar?.avatar_url ? toDisplayImageUri(firstScholar.avatar_url) : null,
      label: firstScholar?.name || 'Ahl-us-Sunnah',
      isPortrait: true,
      rot: '0deg',
      x: '0px',
      y: '-8px',
      scale: '1',
      zIndex: 3,
      delay: '60ms',
    };

    const useThirdScholar = pickedScholars.length >= 3 || !matchingBook?.cover_url;
    const rightCard = useThirdScholar
      ? {
          id: 'fan-right',
          image: thirdScholar?.avatar_url ? toDisplayImageUri(thirdScholar.avatar_url) : null,
          label: thirdScholar?.name || 'Sunni Scholars',
          isPortrait: true,
          rot: '8deg',
          x: '92px',
          y: '12px',
          scale: '0.92',
          zIndex: 2,
          delay: '120ms',
        }
      : {
          id: 'fan-right',
          image: toDisplayImageUri(matchingBook!.cover_url) || EDITORIAL_PHOTOS[3],
          label: matchingBook!.title,
          isPortrait: false,
          rot: '8deg',
          x: '92px',
          y: '12px',
          scale: '0.92',
          zIndex: 2,
          delay: '120ms',
        };

    return [leftCard, centerCard, rightCard];
  }, [allFetchedScholars, selectedScholarIds, selectedLanguages, catalog?.books]);

  // NATIVE ANDROID / iOS 4-SCREEN ONE-TIME POST-INSTALL ONBOARDING
  if (Platform.OS !== 'web') {
    const canContinueScholars = selectedScholarIds.length >= 3;
    const remainingScholars = Math.max(0, 3 - selectedScholarIds.length);
    const canContinueLangs = selectedLanguages.length >= 1;
    const avatarSize = Math.floor((width - 40 - 32) / 3);

    return (
      <Modal visible animationType="fade" statusBarTranslucent onRequestClose={skipOnboarding}>
        <SafeAreaView style={nativeStyles.root}>
          {step === 1 ? (
            <View style={nativeStyles.screen}>
              <TouchableOpacity style={nativeStyles.skipFloating} onPress={skipOnboarding}>
                <Text style={nativeStyles.skipText}>Skip</Text>
              </TouchableOpacity>
              <View style={nativeStyles.heroCollage}>
                <View style={nativeStyles.collageRow}>
                  {marqueeColumns.flat().slice(0, 9).map((src, idx) => (
                    <Image
                      key={`nc-${idx}`}
                      source={{ uri: src.startsWith('/') ? `${API_BASE}${src}` : src }}
                      style={nativeStyles.collageTile}
                      resizeMode="cover"
                    />
                  ))}
                </View>
                <LinearGradient
                  colors={['rgba(18,18,18,0.1)', 'rgba(18,18,18,0.72)', LAWAIH_TOKENS.bgBase, LAWAIH_TOKENS.bgBase]}
                  locations={[0, 0.54, 0.78, 1]}
                  style={StyleSheet.absoluteFill}
                />
              </View>
              <View style={nativeStyles.screen1Footer}>
                <View style={nativeStyles.centerBlock}>
                  <LawaihMarkSvg size={44} />
                  <Text style={nativeStyles.h1Center}>Sacred knowledge. Free on Taffarus.</Text>
                  <Text style={nativeStyles.bodyCenter}>Zero ads. No sign-up required.</Text>
                </View>
                <TouchableOpacity
                  style={nativeStyles.greenCta}
                  activeOpacity={0.85}
                  onPress={() => goToStep(2, 'fwd')}
                >
                  <Text style={nativeStyles.ctaTextDark}>Get Started</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {step === 2 ? (
            <View style={nativeStyles.screen}>
              <View style={nativeStyles.header}>
                <View style={nativeStyles.navRow}>
                  <TouchableOpacity style={nativeStyles.backBtn} onPress={() => goToStep(1, 'back')}>
                    <Ionicons name="chevron-back" size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={skipOnboarding}>
                    <Text style={nativeStyles.skipLink}>Skip</Text>
                  </TouchableOpacity>
                </View>
                <Text style={nativeStyles.h2}>Pick 3 or more you like.</Text>
                <Text style={nativeStyles.body}>Personalize your feed instantly.</Text>
                <View style={nativeStyles.searchPill}>
                  <Ionicons name="search" size={18} color="#B3B3B3" />
                  <TextInput
                    value={searchQuery}
                    onChangeText={setSearchQuery}
                    placeholder="Search scholars & qaris"
                    placeholderTextColor="#B3B3B3"
                    style={nativeStyles.searchInput}
                  />
                </View>
              </View>
              <ScrollView contentContainerStyle={nativeStyles.scholarGrid}>
                {scholars.map((s, idx) => {
                  const selected = selectedScholarIds.includes(s.id);
                  return (
                    <TouchableOpacity
                      key={s.id}
                      style={[nativeStyles.scholarCell, { width: avatarSize }]}
                      activeOpacity={0.85}
                      onPress={() => toggleScholar(s.id)}
                    >
                      <View
                        style={[
                          nativeStyles.avatarRing,
                          {
                            width: avatarSize,
                            height: avatarSize,
                            borderRadius: avatarSize / 2,
                            borderColor: selected ? LAWAIH_TOKENS.accentPrimary : 'transparent',
                          },
                        ]}
                      >
                        <Image
                          source={{ uri: buildPortraitSrc(s.avatar_url, idx) }}
                          style={{
                            width: avatarSize - 10,
                            height: avatarSize - 10,
                            borderRadius: (avatarSize - 10) / 2,
                          }}
                          resizeMode="cover"
                        />
                        {selected ? (
                          <View style={nativeStyles.checkBadge}>
                            <Ionicons name="checkmark" size={14} color={LAWAIH_TOKENS.bgVoid} />
                          </View>
                        ) : null}
                      </View>
                      <Text style={nativeStyles.scholarName} numberOfLines={2}>
                        {s.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              {!keyboardOpen ? (
                <View style={nativeStyles.floatingFooter}>
                  <TouchableOpacity
                    disabled={!canContinueScholars}
                    style={[nativeStyles.whitePill, !canContinueScholars && { opacity: 0.35 }]}
                    onPress={() => goToStep(3, 'fwd')}
                  >
                    <Text style={nativeStyles.ctaTextDark}>
                      {canContinueScholars
                        ? 'Next'
                        : remainingScholars === 3
                          ? 'Pick 3 to continue'
                          : `Pick ${remainingScholars} more`}
                    </Text>
                  </TouchableOpacity>
                </View>
              ) : null}
            </View>
          ) : null}

          {step === 3 ? (
            <View style={nativeStyles.screen}>
              <View style={nativeStyles.header}>
                <View style={nativeStyles.navRow}>
                  <TouchableOpacity style={nativeStyles.backBtn} onPress={() => goToStep(2, 'back')}>
                    <Ionicons name="chevron-back" size={18} color="#FFFFFF" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={skipOnboarding}>
                    <Text style={nativeStyles.skipLink}>Skip</Text>
                  </TouchableOpacity>
                </View>
                <Text style={nativeStyles.h2}>Choose your languages.</Text>
                <Text style={nativeStyles.body}>Tailor your Quran, bayans, and books.</Text>
              </View>
              <ScrollView contentContainerStyle={nativeStyles.langGrid}>
                {languages.map((lang, idx) => {
                  const selected = selectedLanguages.includes(lang.code);
                  return (
                    <TouchableOpacity
                      key={lang.code}
                      activeOpacity={0.85}
                      onPress={() => toggleLanguage(lang.code)}
                      style={[
                        nativeStyles.langCard,
                        {
                          backgroundColor: lang.color || CARD_PALETTE[idx % CARD_PALETTE.length],
                          borderColor: selected ? '#FFFFFF' : 'rgba(255,255,255,0.08)',
                        },
                      ]}
                    >
                      <Text style={nativeStyles.langLabel}>{lang.display}</Text>
                      {selected ? (
                        <View style={nativeStyles.checkBadgeLang}>
                          <Ionicons name="checkmark" size={14} color={LAWAIH_TOKENS.bgVoid} />
                        </View>
                      ) : null}
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
              <View style={nativeStyles.bottomFooter}>
                <TouchableOpacity
                  disabled={!canContinueLangs}
                  style={[nativeStyles.greenCta, !canContinueLangs && { opacity: 0.35 }]}
                  onPress={() => goToStep(4, 'fwd')}
                >
                  <Text style={nativeStyles.ctaTextDark}>Continue</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}

          {step === 4 ? (
            <View style={nativeStyles.screen}>
              <Image
                source={{ uri: `${API_BASE}/categories/naat-madinah.jpg` }}
                style={StyleSheet.absoluteFill}
                resizeMode="cover"
              />
              <LinearGradient
                colors={['rgba(16,58,36,0.68)', 'rgba(18,18,18,0.90)', LAWAIH_TOKENS.bgVoid]}
                locations={[0, 0.62, 1]}
                style={StyleSheet.absoluteFill}
              />
              <View style={[nativeStyles.header, { backgroundColor: 'transparent' }]}>
                <TouchableOpacity style={nativeStyles.backBtn} onPress={() => goToStep(3, 'back')}>
                  <Ionicons name="chevron-back" size={18} color="#FFFFFF" />
                </TouchableOpacity>
              </View>
              <View style={nativeStyles.fanCenter}>
                <View style={nativeStyles.fanRow}>
                  {fanPreviewCards.map((c, idx) => (
                    <View
                      key={c.id}
                      style={[
                        nativeStyles.fanCard,
                        idx === 0 && { transform: [{ rotate: '-7deg' }, { translateX: 16 }], zIndex: 1 },
                        idx === 1 && { transform: [{ translateY: -8 }], zIndex: 3 },
                        idx === 2 && { transform: [{ rotate: '7deg' }, { translateX: -16 }], zIndex: 2 },
                      ]}
                    >
                      <Image source={{ uri: c.image || EDITORIAL_PHOTOS[idx % EDITORIAL_PHOTOS.length] }} style={nativeStyles.fanImg} resizeMode="cover" />
                    </View>
                  ))}
                </View>
              </View>
              <View style={nativeStyles.screen4Footer}>
                <Text style={nativeStyles.h1Center}>Your library is ready.</Text>
                <Text style={nativeStyles.bodyCenter}>Stream, read, and listen offline.</Text>
                <TouchableOpacity
                  disabled={submitting}
                  style={[nativeStyles.greenCta, { marginTop: 18 }]}
                  onPress={handleFinish}
                >
                  <Text style={nativeStyles.ctaTextDark}>
                    {submitting ? 'Preparing…' : 'Start Listening'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
        </SafeAreaView>
      </Modal>
    );
  }

  const renderStepContent = (targetStep: StepNum, isExiting: boolean) => {
    const animClass = isExiting
      ? 'lawaih-step-exit-fwd'
      : direction === 'fwd'
        ? 'lawaih-step-enter-fwd'
        : 'lawaih-step-enter-back';

    const commonLayerStyle: React.CSSProperties = {
      position: 'absolute',
      inset: 0,
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
      backgroundColor: LAWAIH_TOKENS.bgBase,
      pointerEvents: isExiting ? 'none' : 'auto',
      zIndex: isExiting ? 1 : 2,
    };

    // =========================================================================
    // SCREEN 1: Opposite-Flow Animated Editorial Wall
    // =========================================================================
    if (targetStep === 1) {
      return (
        <div key={`step-1-${isExiting ? 'exit' : 'active'}`} className={animClass} style={commonLayerStyle}>
          {/* Top-right Skip */}
          <button
            type="button"
            onClick={skipOnboarding}
            style={{
              position: 'absolute',
              top: 'calc(14px + env(safe-area-inset-top, 0px))',
              right: 16,
              zIndex: Z_LOCAL.CHROME,
              background: 'rgba(18, 18, 18, 0.56)',
              backdropFilter: 'blur(8px)',
              border: '1px solid rgba(255, 255, 255, 0.14)',
              borderRadius: 9999,
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 13,
              fontWeight: 600,
              padding: '6px 14px',
              cursor: 'pointer',
            }}
          >
            Skip
          </button>

          {/* Upper 62%: Tilted 3-column opposite-flow marquee */}
          <div
            style={{
              position: 'relative',
              height: '62%',
              width: '100%',
              overflow: 'hidden',
              backgroundColor: '#0A0A0A',
              flexShrink: 0,
            }}
          >
            <div
              style={{
                position: 'absolute',
                inset: '-16% -12%',
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: 10,
                transform: 'rotate(-8deg) scale(1.18)',
                transformOrigin: 'center center',
              }}
            >
              {marqueeColumns.map((col, colIdx) => {
                const colClass =
                  colIdx === 0
                    ? 'lawaih-marquee-col-1'
                    : colIdx === 1
                      ? 'lawaih-marquee-col-2'
                      : 'lawaih-marquee-col-3';
                const doubled = [...col, ...col];
                return (
                  <div
                    key={`col-${colIdx}`}
                    className={colClass}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    {doubled.map((src, idx) => (
                      <div
                        key={`tile-${colIdx}-${idx}`}
                        style={{
                          width: '100%',
                          aspectRatio: '1 / 1',
                          borderRadius: 10,
                          overflow: 'hidden',
                          backgroundColor: LAWAIH_TOKENS.bgEditorial,
                          flexShrink: 0,
                        }}
                      >
                        <img
                          src={src}
                          alt=""
                          loading="eager"
                          decoding="async"
                          style={{
                            width: '100%',
                            height: '100%',
                            objectFit: 'cover',
                            objectPosition: 'top center',
                            display: 'block',
                          }}
                        />
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>

            {/* Editorial Scrim Overlay */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background:
                  'linear-gradient(180deg, rgba(18,18,18,0.10) 0%, rgba(18,18,18,0.68) 54%, #121212 74%, #121212 100%)',
                pointerEvents: 'none',
              }}
            />
          </div>

          {/* Lower 38%: Brand Mark + Strict 2-line Copy + Full-width #348888 Pill */}
          <div
            style={{
              flex: 1,
              backgroundColor: LAWAIH_TOKENS.bgBase,
              paddingLeft: 24,
              paddingRight: 24,
              paddingBottom: 'calc(24px + env(safe-area-inset-bottom, 0px))',
              marginTop: -44,
              position: 'relative',
              zIndex: Z_LOCAL.CONTENT,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'space-between',
              textAlign: 'center',
            }}
          >
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 14,
              }}
            >
              {/* Crisp 44x44 Taffarus brand mark */}
              <div
                style={{
                  width: 44,
                  height: 44,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  filter: 'drop-shadow(0 6px 18px rgba(0,0,0,0.6))',
                }}
              >
                <LawaihMarkSvg size={44} />
              </div>

              <h2
                style={{
                  margin: 0,
                  fontSize: 28,
                  fontWeight: 800,
                  lineHeight: 1.15,
                  letterSpacing: '-0.03em',
                  color: LAWAIH_TOKENS.textPrimary,
                  maxWidth: 320,
                }}
              >
                Sacred knowledge. Free on Taffarus.
              </h2>

              <p
                style={{
                  margin: 0,
                  fontSize: 14,
                  fontWeight: 400,
                  lineHeight: 1.4,
                  color: '#B3B3B3',
                }}
              >
                Zero ads. No sign-up required.
              </p>
            </div>

            <button
              type="button"
              className="lawaih-cta-btn"
              onClick={() => goToStep(2, 'fwd')}
              style={{
                width: '100%',
                height: 52,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: LAWAIH_TOKENS.accentPrimary,
                color: LAWAIH_TOKENS.bgVoid,
                fontSize: 16,
                fontWeight: 800,
                letterSpacing: '-0.01em',
                cursor: 'pointer',
              }}
            >
              Get Started
            </button>
          </div>
        </div>
      );
    }

    // =========================================================================
    // SCREEN 2: Interactive Scholar & Qari Picker (Live DB)
    // =========================================================================
    if (targetStep === 2) {
      const canContinue = selectedScholarIds.length >= 3;
      const remaining = Math.max(0, 3 - selectedScholarIds.length);

      return (
        <div
          key={`step-2-${isExiting ? 'exit' : 'active'}`}
          className={animClass}
          style={{
            ...commonLayerStyle,
            paddingTop: 'env(safe-area-inset-top, 0px)',
          }}
        >
          {/* Fixed Top Header */}
          <div
            style={{
              padding: '16px 20px 14px',
              backgroundColor: LAWAIH_TOKENS.bgBase,
              flexShrink: 0,
              zIndex: Z_LOCAL.CONTENT,
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <button
                type="button"
                aria-label="Back"
                onClick={() => goToStep(1, 'back')}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                  color: LAWAIH_TOKENS.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="chevron-back" size={18} color="#FFFFFF" />
              </button>

              <button
                type="button"
                onClick={skipOnboarding}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#B3B3B3',
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: '6px 4px',
                }}
              >
                Skip
              </button>
            </div>

            <h2
              style={{
                margin: 0,
                fontSize: 24,
                fontWeight: 800,
                lineHeight: 1.2,
                letterSpacing: '-0.025em',
                color: LAWAIH_TOKENS.textPrimary,
              }}
            >
              Pick 3 or more you like.
            </h2>

            <p
              style={{
                margin: '4px 0 14px',
                fontSize: 14,
                fontWeight: 400,
                color: '#B3B3B3',
              }}
            >
              Personalize your feed instantly.
            </p>

            {/* Search Pill (44px height, 16px font to prevent iOS auto-zoom) */}
            <div
              style={{
                position: 'relative',
                display: 'flex',
                alignItems: 'center',
                height: 44,
                backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                borderRadius: 9999,
                padding: '0 14px',
                gap: 10,
              }}
            >
              <Ionicons name="search" size={18} color="#B3B3B3" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search scholars & qaris"
                aria-label="Search scholars and qaris"
                style={{
                  flex: 1,
                  minWidth: 0,
                  height: '100%',
                  background: 'transparent',
                  border: 'none',
                  outline: 'none',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 16,
                  fontWeight: 500,
                  fontFamily: 'inherit',
                }}
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label="Clear search"
                  onClick={() => setSearchQuery('')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 4,
                    cursor: 'pointer',
                    display: 'flex',
                  }}
                >
                  <Ionicons name="close-circle" size={18} color="#B3B3B3" />
                </button>
              ) : null}
            </div>

            {/* Zero-Friction Spotify / YouTube Fast-Track Migration Card */}
            <div style={{ marginTop: 10 }}>
              <button
                type="button"
                onClick={() => setImporterOpen(true)}
                style={{
                  width: '100%',
                  height: 40,
                  borderRadius: 10,
                  border: '1px solid rgba(52, 136, 136, 0.36)',
                  backgroundColor: 'rgba(52, 136, 136, 0.12)',
                  color: ENCORE.accentGreen,
                  fontSize: 12.5,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 6,
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="swap-horizontal-outline" size={16} color={ENCORE.accentGreen} />
                <span>Coming from Spotify or YouTube? Bring your vibe in 15s</span>
              </button>

              <MigrationImporter
                visible={importerOpen}
                onClose={() => setImporterOpen(false)}
                onComplete={async ({ playlistId }) => {
                  await completeOnboarding({
                    scholarIds: selectedScholarIds,
                    languages: selectedLanguages,
                    intents: selectedIntents,
                  });
                  onNavigate(`/playlist/${encodeURIComponent(playlistId)}`);
                }}
              />
            </div>
          </div>

          {/* 3-Column Scrollable Circular Scholar Grid */}
          <div
            className="encore-no-scrollbar"
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              padding: '6px 20px 104px',
              WebkitOverflowScrolling: 'touch',
            }}
          >
            {scholarsLoading && scholars.length === 0 ? (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, 1fr)',
                  gap: 16,
                }}
              >
                {Array.from({ length: 12 }).map((_, idx) => (
                  <div
                    key={`skel-${idx}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      gap: 8,
                    }}
                  >
                    <div
                      className="encore-skeleton"
                      style={{
                        width: '100%',
                        aspectRatio: '1 / 1',
                        borderRadius: '50%',
                      }}
                    />
                    <div
                      className="encore-skeleton"
                      style={{ width: '70%', height: 12, borderRadius: 6 }}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 16,
                }}
              >
                {scholars.map((scholar, idx) => {
                  const isSelected = selectedScholarIds.includes(scholar.id);
                  const delayMs = Math.min(idx, 14) * 30;

                  return (
                    <div
                      key={scholar.id}
                      className="lawaih-scholar-tile"
                      style={{
                        animationDelay: `${delayMs}ms`,
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                      }}
                    >
                      <button
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => toggleScholar(scholar.id)}
                        className="lawaih-scholar-avatar-btn"
                        style={{
                          width: '100%',
                          background: 'transparent',
                          border: 'none',
                          padding: 0,
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          alignItems: 'center',
                          gap: 8,
                        }}
                      >
                        <div
                          style={{
                            position: 'relative',
                            width: '100%',
                            maxWidth: 108,
                            aspectRatio: '1 / 1',
                            flexShrink: 0,
                            flexGrow: 0,
                            borderRadius: '50%',
                            padding: 3,
                            border: isSelected
                              ? '2.5px solid #348888'
                              : '2.5px solid transparent',
                            boxSizing: 'border-box',
                            transition: 'border-color 160ms ease',
                          }}
                        >
                          <OnboardingScholarAvatar scholar={scholar} />

                          {isSelected ? (
                            <span
                              className="lawaih-check-pop"
                              style={{
                                position: 'absolute',
                                top: 2,
                                right: 2,
                                width: 24,
                                height: 24,
                                borderRadius: '50%',
                                backgroundColor: LAWAIH_TOKENS.accentPrimary,
                                color: '#FFFFFF',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
                              }}
                            >
                              <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                            </span>
                          ) : null}
                        </div>

                        <span
                          style={{
                            color: isSelected ? '#FFFFFF' : '#E5E5E5',
                            fontSize: 12.5,
                            fontWeight: isSelected ? 700 : 600,
                            lineHeight: 1.25,
                            textAlign: 'center',
                            display: '-webkit-box',
                            WebkitLineClamp: 2,
                            WebkitBoxOrient: 'vertical',
                            overflow: 'hidden',
                            width: '100%',
                          }}
                        >
                          {scholar.name}
                        </span>
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Floating White Pill Footer (hidden cleanly on mobile when virtual keyboard is open) */}
          {!(!isDesktop && keyboardOpen) ? (
            <div
              style={{
                position: 'absolute',
                left: 0,
                right: 0,
                bottom: 0,
                padding: '20px 24px calc(20px + env(safe-area-inset-bottom, 0px))',
                background:
                  'linear-gradient(180deg, rgba(18,18,18,0) 0%, rgba(18,18,18,0.92) 38%, #121212 100%)',
                display: 'flex',
                justifyContent: 'center',
                pointerEvents: 'none',
                zIndex: Z_LOCAL.CONTROLS,
              }}
            >
              <button
                type="button"
                disabled={!canContinue}
                className="lawaih-cta-btn"
                onClick={() => goToStep(3, 'fwd')}
                style={{
                  pointerEvents: 'auto',
                  minWidth: 200,
                  height: 48,
                  padding: '0 28px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: '#FFFFFF',
                  color: LAWAIH_TOKENS.bgVoid,
                  fontSize: 15,
                  fontWeight: 800,
                  opacity: canContinue ? 1 : 0.35,
                  cursor: canContinue ? 'pointer' : 'not-allowed',
                  boxShadow: canContinue ? '0 8px 24px rgba(0,0,0,0.45)' : 'none',
                }}
              >
                {canContinue
                  ? 'Next'
                  : remaining === 3
                    ? 'Pick 3 to continue'
                    : `Pick ${remaining} more`}
              </button>
            </div>
          ) : null}
        </div>
      );
    }

    // =========================================================================
    // SCREEN 3: Interactive Language Picker
    // =========================================================================
    if (targetStep === 3) {
      const canContinue = selectedLanguages.length >= 1;

      return (
        <div
          key={`step-3-${isExiting ? 'exit' : 'active'}`}
          className={animClass}
          style={{
            ...commonLayerStyle,
            paddingTop: 'env(safe-area-inset-top, 0px)',
          }}
        >
          {/* Fixed Header */}
          <div style={{ padding: '16px 20px 18px', flexShrink: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                marginBottom: 10,
              }}
            >
              <button
                type="button"
                aria-label="Back"
                onClick={() => goToStep(2, 'back')}
                style={{
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  border: 'none',
                  backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                  color: LAWAIH_TOKENS.textPrimary,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="chevron-back" size={18} color="#FFFFFF" />
              </button>

              <button
                type="button"
                onClick={skipOnboarding}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: '#B3B3B3',
                  fontSize: 13.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  padding: '6px 4px',
                }}
              >
                Skip
              </button>
            </div>

            <h2
              style={{
                margin: 0,
                fontSize: 24,
                fontWeight: 800,
                lineHeight: 1.2,
                letterSpacing: '-0.025em',
                color: LAWAIH_TOKENS.textPrimary,
              }}
            >
              Choose your languages.
            </h2>

            <p
              style={{
                margin: '4px 0 0',
                fontSize: 14,
                fontWeight: 400,
                color: '#B3B3B3',
              }}
            >
              Tailor your Quran, bayans, and books.
            </p>
          </div>

          {/* Intent Chips + 2-Column Editorial Language Card Grid */}
          <div
            className="encore-no-scrollbar"
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              padding: '4px 20px 104px',
            }}
          >
            {/* Spiritual Listening Intent Selector */}
            <div style={{ marginBottom: 18 }}>
              <div
                style={{
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: '#B3B3B3',
                  marginBottom: 8,
                  letterSpacing: '0.02em',
                }}
              >
                What brings you to Taffarus today?
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                {ONBOARDING_INTENTS.map((intent) => {
                  const active = selectedIntents.includes(intent.id);
                  return (
                    <button
                      key={intent.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleIntent(intent.id)}
                      style={{
                        height: 36,
                        padding: '0 14px',
                        borderRadius: 9999,
                        border: active
                          ? '1.5px solid #348888'
                          : '1.5px solid rgba(255,255,255,0.12)',
                        backgroundColor: active
                          ? 'rgba(52, 136, 136, 0.18)'
                          : '#1E1E1E',
                        color: active ? LAWAIH_TOKENS.accentPrimary : '#FFFFFF',
                        fontSize: 13,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        cursor: 'pointer',
                      }}
                    >
                      <Ionicons
                        name={intent.icon as any}
                        size={14}
                        color={active ? LAWAIH_TOKENS.accentPrimary : '#B3B3B3'}
                      />
                      <span>{intent.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(2, 1fr)',
                gap: 12,
              }}
            >
              {languages.map((lang, idx) => {
                const isSelected = selectedLanguages.includes(lang.code);
                const bgColor = lang.color || CARD_PALETTE[idx % CARD_PALETTE.length];
                const isHindi = lang.code.toLowerCase() === 'hindi';
                const isBengali = lang.code.toLowerCase() === 'bengali';
                const isUrduScript =
                  lang.code.toLowerCase() === 'urdu' ||
                  lang.code.toLowerCase() === 'punjabi' ||
                  lang.code.toLowerCase() === 'persian';
                const isArabicScript = lang.code.toLowerCase() === 'arabic';
                const nativeScriptFont = isHindi
                  ? "'Noto Sans Devanagari', 'Kohinoor Devanagari', 'Nirmala UI', 'Mangal', 'Devanagari Sangam MN', sans-serif"
                  : isBengali
                  ? "'Noto Sans Bengali', 'Kohinoor Bangla', 'Nirmala UI', sans-serif"
                  : isUrduScript
                  ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                  : isArabicScript
                  ? "'Noto Naskh Arabic', serif"
                  : "'Plus Jakarta Sans', sans-serif";
                const nativeLangAttr = isHindi
                  ? 'hi'
                  : isBengali
                  ? 'bn'
                  : isArabicScript
                  ? 'ar'
                  : isUrduScript
                  ? 'ur'
                  : undefined;
                const hasDistinctNative =
                  Boolean(lang.nativeLabel) &&
                  lang.nativeLabel.trim().toLowerCase() !== lang.name.trim().toLowerCase();

                return (
                  <button
                    key={lang.code}
                    type="button"
                    aria-pressed={isSelected}
                    className="lawaih-lang-card"
                    onClick={() => toggleLanguage(lang.code)}
                    style={{
                      position: 'relative',
                      height: 92,
                      borderRadius: 8,
                      padding: 14,
                      backgroundColor: bgColor,
                      border: isSelected
                        ? '2px solid #E5E5E7'
                        : '2px solid rgba(255,255,255,0.08)',
                      cursor: 'pointer',
                      textAlign: 'left',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      overflow: 'hidden',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'baseline',
                        gap: '0 6px',
                        paddingRight: 26,
                      }}
                    >
                      <span
                        style={{
                          color: LAWAIH_TOKENS.textPrimary,
                          fontSize: 16,
                          fontWeight: 700,
                          lineHeight: 1.3,
                          letterSpacing: '-0.015em',
                          fontFamily: "'Plus Jakarta Sans', sans-serif",
                        }}
                      >
                        {lang.name}
                        {hasDistinctNative ? ' /' : ''}
                      </span>
                      {hasDistinctNative ? (
                        <span
                          lang={nativeLangAttr}
                          dir="auto"
                          style={{
                            color: LAWAIH_TOKENS.textPrimary,
                            fontSize: isUrduScript ? 15.5 : 16,
                            fontWeight: isUrduScript ? 600 : 700,
                            lineHeight: isUrduScript ? 1.7 : 1.35,
                            fontFamily: nativeScriptFont,
                          }}
                        >
                          {lang.nativeLabel}
                        </span>
                      ) : null}
                    </div>

                    {isSelected ? (
                      <span
                        className="lawaih-check-pop"
                        style={{
                          position: 'absolute',
                          top: 10,
                          right: 10,
                          width: 24,
                          height: 24,
                          borderRadius: '50%',
                          backgroundColor: LAWAIH_TOKENS.accentPrimary,
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
                        }}
                      >
                        <Ionicons name="checkmark" size={15} color="#FFFFFF" />
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Bottom Full-Width #348888 Pill */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              right: 0,
              bottom: 0,
              padding: '20px 24px calc(24px + env(safe-area-inset-bottom, 0px))',
              background:
                'linear-gradient(180deg, rgba(18,18,18,0) 0%, rgba(18,18,18,0.92) 38%, #121212 100%)',
              zIndex: Z_LOCAL.CONTROLS,
            }}
          >
            <button
              type="button"
              disabled={!canContinue}
              className="lawaih-cta-btn"
              onClick={() => goToStep(4, 'fwd')}
              style={{
                width: '100%',
                height: 52,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: LAWAIH_TOKENS.accentPrimary,
                color: LAWAIH_TOKENS.bgVoid,
                fontSize: 16,
                fontWeight: 800,
                opacity: canContinue ? 1 : 0.35,
                cursor: canContinue ? 'pointer' : 'not-allowed',
              }}
            >
              Continue
            </button>
          </div>
        </div>
      );
    }

    // =========================================================================
    // SCREEN 4: High-Quality Spotify Hero + Live Dynamic Preview Fan
    // =========================================================================
    return (
      <div
        key={`step-4-${isExiting ? 'exit' : 'active'}`}
        className={animClass}
        style={{
          ...commonLayerStyle,
          backgroundColor: LAWAIH_TOKENS.bgVoid,
        }}
      >
        {/* Full-bleed Real Dark Editorial Background Photo + Subtle Ken Burns */}
        <img
          src="/categories/naat-madinah.jpg"
          alt=""
          className="lawaih-ken-burns"
          style={{
            position: 'absolute',
            inset: 0,
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: 'center center',
            pointerEvents: 'none',
          }}
        />

        {/* Emerald-to-Black Editorial Scrim */}
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background:
              'linear-gradient(180deg, rgba(16, 58, 36, 0.68) 0%, rgba(18, 18, 18, 0.90) 62%, #000000 100%)',
            pointerEvents: 'none',
          }}
        />

        {/* Top Back Button */}
        <div
          style={{
            position: 'relative',
            zIndex: Z_LOCAL.CONTENT,
            paddingTop: 'calc(16px + env(safe-area-inset-top, 0px))',
            paddingLeft: 20,
            paddingRight: 20,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <button
            type="button"
            aria-label="Back"
            onClick={() => goToStep(3, 'back')}
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              border: 'none',
              backgroundColor: 'rgba(0, 0, 0, 0.45)',
              color: LAWAIH_TOKENS.textPrimary,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Ionicons name="chevron-back" size={18} color="#FFFFFF" />
          </button>
        </div>

        {/* Center: Live Dynamic Preview Fan (3 overlapping live cards at -7deg, 0deg, +7deg) */}
        <div
          style={{
            position: 'relative',
            zIndex: Z_LOCAL.CONTENT,
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            minHeight: 240,
          }}
        >
          <div
            style={{
              position: 'relative',
              width: 340,
              maxWidth: '100%',
              height: 210,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {fanPreviewCards.map((card, cIdx) => {
              const cardInitials = card.label
                .trim()
                .replace(/^(allama|maulana|mufti|hafiz|qari|sheikh|shaykh|haji|dr|syed|pir|peer|imam)\s+/i, '')
                .split(/\s+/)
                .filter(Boolean)
                .slice(0, 2)
                .map((w) => w[0]?.toUpperCase() || '')
                .join('') || card.label.slice(0, 2).toUpperCase();
              return (
                <div
                  key={card.id}
                  className="lawaih-fan-card"
                  style={
                    {
                      position: 'absolute',
                      width: 132,
                      height: 176,
                      borderRadius: 12,
                      overflow: 'hidden',
                      backgroundColor: CARD_PALETTE[cIdx % CARD_PALETTE.length],
                      border: '1px solid rgba(255, 255, 255, 0.16)',
                      boxShadow: '0 20px 44px rgba(0, 0, 0, 0.65)',
                      zIndex: card.zIndex,
                      animationDelay: card.delay,
                      '--fan-x': card.x,
                      '--fan-y': card.y,
                      '--fan-rot': card.rot,
                      '--fan-scale': card.scale,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    } as React.CSSProperties
                  }
                >
                  {card.image ? (
                    <img
                      src={card.image}
                      alt={card.label}
                      referrerPolicy="no-referrer"
                      style={{
                        width: '100%',
                        height: '100%',
                        objectFit: 'cover',
                        objectPosition: card.isPortrait ? 'top center' : 'center center',
                        display: 'block',
                      }}
                    />
                  ) : (
                    <span
                      style={{
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 34,
                        fontWeight: 800,
                        letterSpacing: 1,
                        marginBottom: 24,
                      }}
                    >
                      {cardInitials}
                    </span>
                  )}
                  {card.id === 'fan-center' ? (
                    <div
                      style={{
                        position: 'absolute',
                        inset: 'auto 0 0 0',
                        padding: '26px 9px 9px',
                        background:
                          'linear-gradient(180deg, rgba(0,0,0,0) 0%, rgba(0,0,0,0.88) 100%)',
                      }}
                    >
                      <div
                        style={{
                          color: LAWAIH_TOKENS.textPrimary,
                          fontSize: 11.5,
                          fontWeight: 700,
                          lineHeight: 1.25,
                          display: '-webkit-box',
                          WebkitLineClamp: 2,
                          WebkitBoxOrient: 'vertical',
                          overflow: 'hidden',
                          textAlign: 'center',
                        }}
                      >
                        {card.label}
                      </div>
                    </div>
                  ) : null}
                </div>
              );
            })}
          </div>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              justifyContent: 'center',
              gap: 6,
              marginTop: 14,
              maxWidth: 340,
            }}
          >
            {fanPreviewCards.map((c) => (
              <span
                key={`pill-${c.id}`}
                style={{
                  backgroundColor: 'rgba(255,255,255,0.1)',
                  border: '1px solid rgba(255,255,255,0.16)',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 11.5,
                  fontWeight: 600,
                  padding: '4px 10px',
                  borderRadius: 9999,
                  maxWidth: 160,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {c.label}
              </span>
            ))}
          </div>
        </div>

        {/* Lower Section: Strict 2-line Copy + Full-width #348888 Pill */}
        <div
          style={{
            position: 'relative',
            zIndex: Z_LOCAL.CONTENT,
            paddingLeft: 24,
            paddingRight: 24,
            paddingBottom: 'calc(28px + env(safe-area-inset-bottom, 0px))',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 10,
          }}
        >
          <h2
            style={{
              margin: 0,
              fontSize: 30,
              fontWeight: 800,
              lineHeight: 1.15,
              letterSpacing: '-0.03em',
              color: LAWAIH_TOKENS.textPrimary,
            }}
          >
            Your library is ready.
          </h2>

          <p
            style={{
              margin: '0 0 18px',
              fontSize: 14,
              fontWeight: 400,
              color: '#B3B3B3',
            }}
          >
            Stream, read, and listen offline.
          </p>

          <button
            type="button"
            disabled={submitting}
            className="lawaih-cta-btn"
            onClick={handleFinish}
            style={{
              width: '100%',
              height: 52,
              borderRadius: 9999,
              border: 'none',
              backgroundColor: LAWAIH_TOKENS.accentPrimary,
              color: LAWAIH_TOKENS.bgVoid,
              fontSize: 16,
              fontWeight: 800,
              cursor: submitting ? 'wait' : 'pointer',
              opacity: submitting ? 0.85 : 1,
            }}
          >
            {submitting ? 'Preparing…' : 'Start Listening'}
          </button>
        </div>
      </div>
    );
  };

  // Outer responsive wrapper: full-bleed 100dvh on mobile, centered 430px modal on desktop
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Taffarus Onboarding"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: Z_INDEX.MODAL_CONTENT,
        backgroundColor: isDesktop ? 'rgba(15, 17, 18, 0.82)' : ENCORE.bgBase,
        backdropFilter: isDesktop ? 'blur(10px)' : undefined,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: isDesktop ? 24 : 0,
      }}
    >
      <div
        style={{
          position: 'relative',
          width: isDesktop ? 430 : '100%',
          height: isDesktop ? 'min(840px, 92dvh)' : '100dvh',
          borderRadius: isDesktop ? 20 : 0,
          overflow: 'hidden',
          backgroundColor: LAWAIH_TOKENS.bgBase,
          boxShadow: isDesktop ? '0 28px 80px rgba(0, 0, 0, 0.78)' : 'none',
          border: isDesktop ? `1px solid ${ENCORE.borderSubtle}` : 'none',
        }}
      >
        {exitingStep ? renderStepContent(exitingStep, true) : null}
        {renderStepContent(step, false)}
      </div>
    </div>
  );
};

const nativeStyles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgBase,
  },
  screen: {
    flex: 1,
    backgroundColor: LAWAIH_TOKENS.bgBase,
  },
  skipFloating: {
    position: 'absolute',
    top: 16,
    right: 16,
    zIndex: Z_LOCAL.CHROME,
    backgroundColor: 'rgba(18,18,18,0.62)',
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.16)',
  },
  skipText: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 13,
    fontWeight: '600',
  },
  skipLink: {
    color: '#B3B3B3',
    fontSize: 14,
    fontWeight: '600',
  },
  heroCollage: {
    height: '60%',
    width: '100%',
    overflow: 'hidden',
    backgroundColor: '#0A0A0A',
  },
  collageRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    padding: 8,
    transform: [{ rotate: '-6deg' }, { scale: 1.15 }],
  },
  collageTile: {
    width: '31%',
    aspectRatio: 1,
    borderRadius: 10,
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
  },
  screen1Footer: {
    flex: 1,
    paddingHorizontal: 24,
    paddingBottom: 28,
    justifyContent: 'space-between',
    alignItems: 'center',
    marginTop: -24,
  },
  centerBlock: {
    alignItems: 'center',
    gap: 12,
  },
  h1Center: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 28,
    fontWeight: '800',
    textAlign: 'center',
    letterSpacing: -0.6,
  },
  bodyCenter: {
    color: '#B3B3B3',
    fontSize: 14,
    textAlign: 'center',
  },
  greenCta: {
    width: '100%',
    height: 52,
    borderRadius: 999,
    backgroundColor: LAWAIH_TOKENS.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  whitePill: {
    minWidth: 200,
    height: 48,
    paddingHorizontal: 28,
    borderRadius: 999,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  ctaTextDark: {
    color: LAWAIH_TOKENS.bgVoid,
    fontSize: 16,
    fontWeight: '800',
  },
  header: {
    paddingHorizontal: 20,
    paddingTop: 14,
    paddingBottom: 14,
    backgroundColor: LAWAIH_TOKENS.bgBase,
  },
  navRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 10,
  },
  backBtn: {
    width: 34,
    height: 34,
    borderRadius: 17,
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
    alignItems: 'center',
    justifyContent: 'center',
  },
  h2: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 24,
    fontWeight: '800',
    letterSpacing: -0.5,
  },
  body: {
    color: '#B3B3B3',
    fontSize: 14,
    marginTop: 4,
    marginBottom: 12,
  },
  searchPill: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 44,
    borderRadius: 999,
    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
    paddingHorizontal: 14,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 16,
  },
  scholarGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 20,
    paddingBottom: 108,
    gap: 16,
  },
  scholarCell: {
    alignItems: 'center',
    gap: 8,
  },
  avatarRing: {
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  checkBadge: {
    position: 'absolute',
    top: 2,
    right: 2,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: LAWAIH_TOKENS.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  scholarName: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '600',
    textAlign: 'center',
  },
  floatingFooter: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingVertical: 18,
    paddingHorizontal: 24,
    alignItems: 'center',
    backgroundColor: 'rgba(18,18,18,0.92)',
  },
  langGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 20,
    paddingBottom: 108,
    gap: 12,
  },
  langCard: {
    width: '48%',
    height: 92,
    borderRadius: 8,
    padding: 14,
    borderWidth: 2,
    position: 'relative',
  },
  langLabel: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 16,
    fontWeight: '800',
    paddingRight: 26,
  },
  checkBadgeLang: {
    position: 'absolute',
    top: 10,
    right: 10,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: LAWAIH_TOKENS.accentPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bottomFooter: {
    paddingHorizontal: 24,
    paddingBottom: 24,
    paddingTop: 12,
    backgroundColor: LAWAIH_TOKENS.bgBase,
  },
  fanCenter: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  fanRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fanCard: {
    width: 118,
    height: 158,
    borderRadius: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.2)',
    backgroundColor: LAWAIH_TOKENS.bgEditorial,
  },
  fanImg: {
    width: '100%',
    height: '100%',
  },
  screen4Footer: {
    paddingHorizontal: 24,
    paddingBottom: 28,
    alignItems: 'center',
    gap: 8,
  },
});

