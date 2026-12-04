import React, { useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Linking,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { colors } from '../constants';
import { useLawaih } from '../context/LawaihContext';
import { resolveHomeSections } from '../services/catalogService';
import { Book, Reciter, Track } from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { getActiveOccasions } from '../services/hijriEvents';
import { buildAutoMixes } from '../services/autoMixEngine';
import { getSalahSettings } from '../services/localUserData';

const LAWAIH_LOGO = require('../assets/images/lawaih-logo.png');

interface HomeScreenProps {
  onOpenReciter: (reciter: Reciter) => void;
  onOpenDownloads: () => void;
  onOpenBook: (book: Book) => void;
}

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Assalamu Alaikum · Morning';
  if (hour < 17) return 'Assalamu Alaikum · Afternoon';
  return 'Assalamu Alaikum · Evening';
}

export const HomeScreen: React.FC<HomeScreenProps> = ({
  onOpenReciter,
  onOpenDownloads,
  onOpenBook,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const {
    catalog,
    isCatalogLoading,
    isOnline,
    selectedCategorySlug,
    setSelectedCategorySlug,
    refreshCatalog,
    playTrack,
    playLiveStream,
    playback,
    openSettings,
    recentTrackIds,
  } = useLawaih();

  const [hijriOffset, setHijriOffset] = useState<-1 | 0 | 1>(0);

  useEffect(() => {
    getSalahSettings().then((s) => setHijriOffset(s.hijriOffsetDays || 0));
  }, []);

  const sections = useMemo(() => {
    if (!catalog) return [];
    return resolveHomeSections(catalog, selectedCategorySlug);
  }, [catalog, selectedCategorySlug]);

  const occasions = useMemo(() => getActiveOccasions(hijriOffset), [hijriOffset]);

  const occasionTracks = useMemo(() => {
    if (!catalog || occasions.length === 0) return [];
    const occ = occasions[0];
    return catalog.tracks
      .filter((t) => {
        const hay = `${t.title} ${t.album_or_collection} ${(t.genre_tags || []).join(' ')}`.toLowerCase();
        return (
          occ.matchKeywords.some((k) => hay.includes(k)) ||
          occ.categorySlugs.includes(t.category?.slug || '')
        );
      })
      .slice(0, 12);
  }, [catalog, occasions]);

  const autoMixes = useMemo(() => {
    if (!catalog) return [];
    return buildAutoMixes(catalog.tracks, recentTrackIds);
  }, [catalog, recentTrackIds]);

  const cardWidth = isDesktop ? 176 : 148;
  const bannerText = catalog?.appConfig?.announcement_banner;

  const handleDownloadTopBar = () => {
    if (Platform.OS === 'web') {
      Linking.openURL('https://store.zainaxes.com/app/lawaih');
    } else {
      onOpenDownloads();
    }
  };

  const renderTrackCard = (track: Track, sectionTracks: Track[]) => {
    const isPlayingThis =
      playback.currentTrack?.id === track.id && playback.isPlaying;

    return (
      <TouchableOpacity
        key={track.id}
        style={[styles.card, { width: cardWidth }]}
        onPress={() => playTrack(track, sectionTracks)}
        activeOpacity={0.8}
      >
        <View style={styles.cardImageWrap}>
          <SmartArtwork
            uri={track.cover_url}
            title={track.title}
            subtitle={track.reciter?.name}
            size={cardWidth - 20}
            borderRadius={6}
          />
          <View
            style={[
              styles.playFab,
              isPlayingThis && { opacity: 1, backgroundColor: colors.brandEmerald },
            ]}
          >
            <Ionicons
              name={isPlayingThis ? 'pause' : 'play'}
              size={18}
              color="#000"
            />
          </View>
        </View>
        <Text style={styles.cardTitle} numberOfLines={1}>
          {track.title}
        </Text>
        <TouchableOpacity
          onPress={() => track.reciter && onOpenReciter(track.reciter)}
          disabled={!track.reciter}
        >
          <Text style={styles.cardSub} numberOfLines={2}>
            {track.reciter?.name || track.album_or_collection}
          </Text>
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  return (
    <ScrollView
      style={styles.container}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl
          refreshing={isCatalogLoading}
          onRefresh={refreshCatalog}
          tintColor={colors.brandPrimary}
        />
      }
    >
      <LinearGradient colors={['#0D4A34', '#121212']} style={styles.topGradient}>
        <View style={styles.headerRow}>
          <View style={styles.brandHeader}>
            {!isDesktop ? (
              <View style={styles.mobileLogoBox}>
                <Image
                  source={LAWAIH_LOGO}
                  style={styles.mobileLogoImg}
                  resizeMode="contain"
                />
              </View>
            ) : null}
            <Text style={styles.greeting}>{getGreeting()}</Text>
          </View>

          {/* Top Bar Actions including Download App button */}
          <View style={styles.headerActions}>
            <TouchableOpacity
              style={styles.topDownloadBtn}
              onPress={handleDownloadTopBar}
            >
              <Ionicons name="download-outline" size={14} color="#000" />
              <Text style={styles.topDownloadText}>
                {Platform.OS === 'web' ? 'Get App' : 'Downloads'}
              </Text>
            </TouchableOpacity>

            {!isOnline ? (
              <TouchableOpacity
                style={styles.offlineChip}
                onPress={onOpenDownloads}
              >
                <Ionicons name="cloud-offline" size={14} color="#000" />
              </TouchableOpacity>
            ) : null}

            {!isDesktop ? (
              <TouchableOpacity onPress={openSettings} style={styles.gearBtn}>
                <Ionicons
                  name="settings-outline"
                  size={22}
                  color={colors.white}
                />
              </TouchableOpacity>
            ) : null}
          </View>
        </View>

        {bannerText ? (
          <View style={styles.announcementPill}>
            <Ionicons
              name="shield-checkmark"
              size={14}
              color={colors.brandPrimary}
            />
            <Text style={styles.announcementText} numberOfLines={1}>
              {bannerText}
            </Text>
          </View>
        ) : null}

        {/* Dynamic Category Filter Pills */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.pillsRow}
        >
          <TouchableOpacity
            style={[
              styles.pill,
              selectedCategorySlug === 'all' && styles.pillActive,
            ]}
            onPress={() => setSelectedCategorySlug('all')}
          >
            <Text
              style={[
                styles.pillText,
                selectedCategorySlug === 'all' && styles.pillTextActive,
              ]}
            >
              All
            </Text>
          </TouchableOpacity>

          {(catalog?.categories || []).map((cat) => {
            const active = selectedCategorySlug === cat.slug;
            return (
              <TouchableOpacity
                key={cat.id}
                style={[styles.pill, active && styles.pillActive]}
                onPress={() => setSelectedCategorySlug(cat.slug)}
              >
                <Text style={[styles.pillText, active && styles.pillTextActive]}>
                  {cat.name}
                </Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </LinearGradient>

      {isCatalogLoading && !catalog ? (
        <View style={styles.loadingWrap}>
          <ActivityIndicator size="large" color={colors.brandPrimary} />
          <Text style={styles.loadingText}>Loading Lawaih catalog...</Text>
        </View>
      ) : null}

      {/* Hijri Occasions Dynamic Shelf */}
      {occasions.length > 0 && occasionTracks.length > 0 ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>{occasions[0].title}</Text>
          <Text style={styles.sectionSub}>{occasions[0].subtitle}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.carouselRow}
          >
            {occasionTracks.map((t) => renderTrackCard(t, occasionTracks))}
          </ScrollView>
        </View>
      ) : null}

      {/* 24/7 Live Sunni Radio & Haramain Streams */}
      {(catalog?.liveStreams || []).length > 0 ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Live Now · 24/7 Haramain & Radio</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.carouselRow}
          >
            {catalog!.liveStreams.map((stream) => (
              <TouchableOpacity
                key={stream.id}
                style={[styles.card, { width: cardWidth }]}
                onPress={() => playLiveStream(stream)}
                activeOpacity={0.85}
              >
                <View style={styles.cardImageWrap}>
                  <SmartArtwork
                    uri={stream.cover_url}
                    title={stream.title}
                    size={cardWidth - 20}
                    borderRadius={6}
                  />
                  <View style={styles.liveBadge}>
                    <View style={styles.liveDot} />
                    <Text style={styles.liveBadgeText}>LIVE</Text>
                  </View>
                </View>
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {stream.title}
                </Text>
                <Text style={styles.cardSub} numberOfLines={2}>
                  {stream.subtitle || stream.category}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : null}

      {/* Client-Side Smart Auto-Mixes (Made For You) */}
      {autoMixes.map((mix) => (
        <View key={mix.id} style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>{mix.title}</Text>
          <Text style={styles.sectionSub}>{mix.subtitle}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.carouselRow}
          >
            {mix.tracks.map((t) => renderTrackCard(t, mix.tracks))}
          </ScrollView>
        </View>
      ))}

      {/* Dynamic Supabase Home Sections */}
      {sections.map((section) => {
        if (section.section_type === 'hero_banner') {
          return (
            <View key={section.id} style={styles.sectionBlock}>
              <Text style={styles.sectionTitle}>{section.title}</Text>
              {section.subtitle ? (
                <Text style={styles.sectionSub}>{section.subtitle}</Text>
              ) : null}
              <View style={styles.heroGrid}>
                {section.tracks.map((track) => (
                  <TouchableOpacity
                    key={track.id}
                    style={[
                      styles.heroTile,
                      { width: isDesktop ? '32%' : '48.5%' },
                    ]}
                    onPress={() => playTrack(track, section.tracks)}
                    activeOpacity={0.8}
                  >
                    <SmartArtwork
                      uri={track.cover_url}
                      title={track.title}
                      size={56}
                      borderRadius={0}
                    />
                    <Text style={styles.heroTitle} numberOfLines={2}>
                      {track.title}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          );
        }

        if (section.section_type === 'grid') {
          return (
            <View key={section.id} style={styles.sectionBlock}>
              <Text style={styles.sectionTitle}>{section.title}</Text>
              {section.subtitle ? (
                <Text style={styles.sectionSub}>{section.subtitle}</Text>
              ) : null}
              <View style={styles.gridWrap}>
                {section.tracks.map((t) => renderTrackCard(t, section.tracks))}
              </View>
            </View>
          );
        }

        return (
          <View key={section.id} style={styles.sectionBlock}>
            <Text style={styles.sectionTitle}>{section.title}</Text>
            {section.subtitle ? (
              <Text style={styles.sectionSub}>{section.subtitle}</Text>
            ) : null}
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.carouselRow}
            >
              {section.tracks.map((t) => renderTrackCard(t, section.tracks))}
            </ScrollView>
          </View>
        );
      })}

      {/* Featured Sunni Kutub Carousel */}
      {(catalog?.books || []).length > 0 ? (
        <View style={styles.sectionBlock}>
          <Text style={styles.sectionTitle}>Sunni Kutub · Digital Books</Text>
          <Text style={styles.sectionSub}>
            Read & download verified Ahl-us-Sunnah books inside Lawaih
          </Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.carouselRow}
          >
            {catalog!.books.slice(0, 10).map((book) => (
              <TouchableOpacity
                key={book.id}
                style={[styles.card, { width: cardWidth }]}
                onPress={() => onOpenBook(book)}
                activeOpacity={0.85}
              >
                <SmartArtwork
                  uri={book.cover_url}
                  title={book.title}
                  subtitle={book.author?.name}
                  size={cardWidth - 20}
                  borderRadius={6}
                  style={{ marginBottom: 8 }}
                />
                <Text style={styles.cardTitle} numberOfLines={1}>
                  {book.title}
                </Text>
                <Text style={styles.cardSub} numberOfLines={1}>
                  {book.author?.name || book.language}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>
      ) : null}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.blackBg,
  },
  content: {
    paddingBottom: 130,
  },
  topGradient: {
    paddingTop: 18,
    paddingBottom: 14,
    paddingHorizontal: 16,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    gap: 8,
  },
  brandHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    flex: 1,
  },
  mobileLogoBox: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: 'rgba(0,0,0,0.35)',
    padding: 4,
  },
  mobileLogoImg: {
    width: '100%',
    height: '100%',
  },
  greeting: {
    color: colors.white,
    fontSize: 19,
    fontWeight: '800',
    flexShrink: 1,
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  topDownloadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.brandPrimary,
    paddingHorizontal: 11,
    paddingVertical: 6,
    borderRadius: 16,
  },
  topDownloadText: {
    color: '#000',
    fontSize: 12,
    fontWeight: '800',
  },
  gearBtn: {
    padding: 6,
  },
  offlineChip: {
    backgroundColor: colors.goldAccent,
    padding: 6,
    borderRadius: 14,
  },
  announcementPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(0,0,0,0.35)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 10,
    marginBottom: 12,
  },
  announcementText: {
    color: colors.greyLight,
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  pillsRow: {
    gap: 8,
    paddingRight: 16,
  },
  pill: {
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 14,
    paddingVertical: 7,
    borderRadius: 20,
  },
  pillActive: {
    backgroundColor: colors.brandPrimary,
  },
  pillText: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '600',
  },
  pillTextActive: {
    color: '#000',
    fontWeight: '700',
  },
  loadingWrap: {
    paddingVertical: 60,
    alignItems: 'center',
    gap: 12,
  },
  loadingText: {
    color: colors.greyInactive,
    fontSize: 14,
  },
  sectionBlock: {
    marginTop: 22,
    paddingHorizontal: 16,
  },
  sectionTitle: {
    color: colors.white,
    fontSize: 19,
    fontWeight: '800',
    marginBottom: 4,
  },
  sectionSub: {
    color: colors.greyInactive,
    fontSize: 12.5,
    marginBottom: 12,
  },
  heroGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 8,
  },
  heroTile: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#242424',
    borderRadius: 6,
    overflow: 'hidden',
    height: 56,
  },
  heroTitle: {
    color: colors.white,
    fontSize: 13,
    fontWeight: '700',
    flex: 1,
    paddingHorizontal: 10,
  },
  carouselRow: {
    gap: 12,
    paddingRight: 16,
  },
  gridWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  card: {
    backgroundColor: colors.surfaceCard,
    borderRadius: 8,
    padding: 10,
  },
  cardImageWrap: {
    position: 'relative',
    marginBottom: 10,
  },
  playFab: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.brandPrimary,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 4,
  },
  liveBadge: {
    position: 'absolute',
    left: 8,
    top: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#D9383A',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#fff',
  },
  liveBadgeText: {
    color: '#fff',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.6,
  },
  cardTitle: {
    color: colors.white,
    fontSize: 14,
    fontWeight: '700',
    marginBottom: 4,
  },
  cardSub: {
    color: colors.greyInactive,
    fontSize: 12.5,
  },
});
