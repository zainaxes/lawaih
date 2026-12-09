import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Platform,
  ScrollView,
  Text,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { Z_INDEX } from '../theme/zIndex';
import { useLawaih } from '../context/LawaihContext';
import { Book, CustomPlaylist, LiveStream, Reciter, Release, Track } from '../types/catalog';
import { SmartArtwork } from '../components/SmartArtwork';
import { EncoreTrackRow } from '../components/encore/EncoreTrackRow';
import { getCanonicalScholarAvatar, normalizeAuthorName, normalizeBookTitle } from '../utils/catalogHygiene';
import {
  fetchCollectionAlbums,
  fetchCollectionBooks,
  fetchCollectionMixes,
  fetchCollectionPlaylists,
  fetchCollectionProfiles,
  fetchCollectionSaved,
  fetchCollectionTracks,
  fetchMyProfile,
  ListenerProfile,
  SavedForLaterItem,
  toggleProfileFollow,
  upsertMyProfile,
} from '../services/collectionService';

export type UserCollectionSection =
  | 'mixes'
  | 'playlists'
  | 'albums'
  | 'tracks'
  | 'books'
  | 'profiles'
  | 'saved';

interface UserCollectionScreenProps {
  section: UserCollectionSection;
  onNavigate: (path: string) => void;
  onOpenMenu: (track: Track, coords?: { x: number; y: number }) => void;
}

const SECTION_TABS: Array<{ key: UserCollectionSection; label: string; path: string }> = [
  { key: 'mixes', label: 'Mixes & Radio', path: '/collection/mixes' },
  { key: 'playlists', label: 'Playlists', path: '/collection/playlists' },
  { key: 'albums', label: 'Albums', path: '/collection/albums' },
  { key: 'tracks', label: 'Tracks', path: '/collection/tracks' },
  { key: 'books', label: 'Books', path: '/collection/books' },
  { key: 'profiles', label: 'Profiles', path: '/collection/profiles' },
  { key: 'saved', label: 'Save for Later', path: '/collection/saved' },
];

const SECTION_META: Record<UserCollectionSection, { title: string; subtitle: string }> = {
  mixes: {
    title: 'Mixes & Radio',
    subtitle: 'Saved 24/7 Masjid streams and continuous spiritual radio',
  },
  playlists: {
    title: 'Playlists',
    subtitle: 'Your curated recitation and lecture collections',
  },
  albums: {
    title: 'Albums & Series',
    subtitle: 'Saved Mushafs, lecture series, and Naat albums',
  },
  tracks: {
    title: 'Tracks',
    subtitle: 'Liked reflections and offline audio downloads',
  },
  books: {
    title: 'Books',
    subtitle: 'Saved manuscripts and offline PDF study texts',
  },
  profiles: {
    title: 'Profiles',
    subtitle: 'Community listeners and scholars you follow',
  },
  saved: {
    title: 'Save for Later',
    subtitle: 'Tracks, releases, books, and clips bookmarked for later',
  },
};

export const UserCollectionScreen: React.FC<UserCollectionScreenProps> = ({
  section,
  onNavigate,
  onOpenMenu,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;
  const cardArtSize = isDesktop ? 176 : Math.max(120, Math.floor((width - 52) / 2));
  const bookArtSize = isDesktop ? 164 : Math.max(120, Math.floor((width - 52) / 2));
  const bookArtHeight = Math.round(bookArtSize * 1.33);

  const {
    catalog,
    playback,
    playTrack,
    playLiveStream,
    downloads,
    offlineBooks,
    likedTrackIds,
    followedScholarIds,
    toggleFollowScholar,
    playlists,
    createPlaylist,
    showToast,
    savedCollectionKeys,
    isCollectionItemSaved,
    toggleSaveCollectionItem,
  } = useLawaih();

  const [isLoading, setIsLoading] = useState(false);

  // Mixes & Radio
  const [savedMixes, setSavedMixes] = useState<
    Array<{ id: string; title: string; subtitle: string; cover_url?: string | null; metadata?: any }>
  >([]);
  const [savedRadios, setSavedRadios] = useState<LiveStream[]>([]);
  const [featuredRadios, setFeaturedRadios] = useState<LiveStream[]>([]);

  // Playlists
  const [playlistSort, setPlaylistSort] = useState<'recents' | 'az'>('recents');
  const [remotePlaylists, setRemotePlaylists] = useState<
    Array<CustomPlaylist & { track_count?: number; cover_url?: string | null }>
  >([]);
  const [newPlaylistOpen, setNewPlaylistOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');

  // Albums
  const [savedAlbums, setSavedAlbums] = useState<Release[]>([]);

  // Tracks & Books sub-filter
  const [tracksFilter, setTracksFilter] = useState<'all' | 'downloaded'>('all');
  const [remoteTracks, setRemoteTracks] = useState<Track[]>([]);
  const [booksFilter, setBooksFilter] = useState<'all' | 'downloaded'>('all');
  const [remoteBooks, setRemoteBooks] = useState<Book[]>([]);

  // Profiles
  const [profileTab, setProfileTab] = useState<'users' | 'creators'>('users');
  const [myProfile, setMyProfile] = useState<ListenerProfile | null>(null);
  const [followedUsers, setFollowedUsers] = useState<ListenerProfile[]>([]);
  const [discoverUsers, setDiscoverUsers] = useState<ListenerProfile[]>([]);
  const [remoteCreators, setRemoteCreators] = useState<Reciter[]>([]);
  const [followedUserIds, setFollowedUserIds] = useState<Set<string>>(new Set());
  const [profileModalOpen, setProfileModalOpen] = useState(false);
  const [formHandle, setFormHandle] = useState('');
  const [formDisplayName, setFormDisplayName] = useState('');
  const [formBio, setFormBio] = useState('');
  const [formPublic, setFormPublic] = useState(true);
  const [formSaving, setFormSaving] = useState(false);
  const [formError, setFormError] = useState('');

  // Save for Later
  const [savedItems, setSavedItems] = useState<SavedForLaterItem[]>([]);
  const [savedTypeFilter, setSavedTypeFilter] = useState<
    'all' | 'track' | 'release' | 'book' | 'clip'
  >('all');

  const loadSectionData = useCallback(async () => {
    setIsLoading(true);
    try {
      if (section === 'mixes') {
        const res = await fetchCollectionMixes();
        setSavedMixes(res.mixes);
        setSavedRadios(res.radios);
        setFeaturedRadios(
          res.featuredRadios.length > 0 ? res.featuredRadios : catalog?.liveStreams || []
        );
      } else if (section === 'playlists') {
        const res = await fetchCollectionPlaylists(playlistSort);
        setRemotePlaylists(res);
      } else if (section === 'albums') {
        const res = await fetchCollectionAlbums();
        setSavedAlbums(res);
      } else if (section === 'tracks') {
        const res = await fetchCollectionTracks();
        setRemoteTracks(res);
      } else if (section === 'books') {
        const res = await fetchCollectionBooks();
        setRemoteBooks(res);
      } else if (section === 'profiles') {
        const [me, profs] = await Promise.all([
          fetchMyProfile(),
          fetchCollectionProfiles(profileTab),
        ]);
        if (me) setMyProfile(me);
        if (profileTab === 'users') {
          setFollowedUsers(profs.profiles);
          setDiscoverUsers(profs.discoverProfiles);
          setFollowedUserIds(new Set(profs.followedIds));
        } else {
          setRemoteCreators(profs.creators);
        }
      } else if (section === 'saved') {
        const res = await fetchCollectionSaved();
        setSavedItems(res);
      }
    } finally {
      setIsLoading(false);
    }
  }, [section, playlistSort, profileTab, catalog?.liveStreams]);

  useEffect(() => {
    loadSectionData();
  }, [loadSectionData, savedCollectionKeys.size]);

  const tracksById = useMemo(() => {
    const map = new Map<string, Track>();
    (catalog?.tracks || []).forEach((t) => map.set(t.id, t));
    downloads.forEach((d) => map.set(d.trackId, d.track));
    remoteTracks.forEach((t) => map.set(t.id, t));
    return map;
  }, [catalog?.tracks, downloads, remoteTracks]);

  const releasesById = useMemo(() => {
    const map = new Map<string, Release>();
    savedAlbums.forEach((r) => map.set(r.id, r));
    return map;
  }, [savedAlbums]);

  const booksById = useMemo(() => {
    const map = new Map<string, Book>();
    (catalog?.books || []).forEach((b) => map.set(b.id, b));
    offlineBooks.forEach((ob) => map.set(ob.bookId, ob.book));
    remoteBooks.forEach((b) => map.set(b.id, b));
    return map;
  }, [catalog?.books, offlineBooks, remoteBooks]);

  const mergedPlaylists = useMemo(() => {
    const map = new Map<
      string,
      CustomPlaylist & { track_count?: number; cover_url?: string | null }
    >();
    remotePlaylists.forEach((p) => map.set(p.id, p));
    playlists.forEach((p) => {
      const existing = map.get(p.id);
      map.set(p.id, {
        ...existing,
        ...p,
        track_count: p.trackIds?.length || existing?.track_count || 0,
      });
    });
    const list = Array.from(map.values());
    if (playlistSort === 'az') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    return list;
  }, [remotePlaylists, playlists, playlistSort]);

  const mergedTracks = useMemo(() => {
    if (tracksFilter === 'downloaded') {
      return downloads.map((d) => d.track);
    }
    const map = new Map<string, Track>();
    remoteTracks.forEach((t) => map.set(t.id, t));
    likedTrackIds.forEach((id) => {
      const found = tracksById.get(id);
      if (found) map.set(found.id, found);
    });
    return Array.from(map.values());
  }, [tracksFilter, downloads, remoteTracks, likedTrackIds, tracksById]);

  const mergedBooks = useMemo(() => {
    if (booksFilter === 'downloaded') {
      return offlineBooks.map((ob) => ob.book);
    }
    const map = new Map<string, Book>();
    remoteBooks.forEach((b) => map.set(b.id, b));
    (catalog?.books || []).forEach((b) => {
      if (isCollectionItemSaved('saved_book', 'book', b.id)) {
        map.set(b.id, b);
      }
    });
    return Array.from(map.values());
  }, [booksFilter, offlineBooks, remoteBooks, catalog?.books, isCollectionItemSaved]);

  const mergedCreators = useMemo(() => {
    const map = new Map<string, Reciter>();
    remoteCreators.forEach((c) => map.set(c.id, c));
    const followedSet = new Set(followedScholarIds);
    (catalog?.reciters || []).forEach((r) => {
      if (followedSet.has(r.id)) map.set(r.id, r);
    });
    return Array.from(map.values());
  }, [remoteCreators, catalog?.reciters, followedScholarIds]);

  const filteredSavedItems = useMemo(() => {
    if (savedTypeFilter === 'all') return savedItems;
    return savedItems.filter((item) => item.entity_type === savedTypeFilter);
  }, [savedItems, savedTypeFilter]);

  const openProfileForm = () => {
    setFormHandle(myProfile?.handle || '');
    setFormDisplayName(myProfile?.display_name || '');
    setFormBio(myProfile?.bio || '');
    setFormPublic(myProfile?.is_public !== false);
    setFormError('');
    setProfileModalOpen(true);
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanHandle = formHandle.trim().replace(/^@+/, '').toLowerCase();
    if (!/^[a-z0-9_]{3,24}$/.test(cleanHandle)) {
      setFormError('Handle must be 3-24 lowercase letters, numbers, or underscores.');
      return;
    }
    if (!formDisplayName.trim()) {
      setFormError('Display name is required.');
      return;
    }
    setFormSaving(true);
    setFormError('');
    const res = await upsertMyProfile({
      handle: cleanHandle,
      display_name: formDisplayName.trim(),
      bio: formBio.trim(),
      is_public: formPublic,
    });
    setFormSaving(false);
    if (!res.ok || !res.profile) {
      setFormError(res.error || 'Could not save profile.');
      return;
    }
    setMyProfile(res.profile);
    setProfileModalOpen(false);
    showToast(`Profile @${res.profile.handle} saved`);
    loadSectionData();
  };

  const handleToggleUserFollow = async (profile: ListenerProfile) => {
    const res = await toggleProfileFollow('user_profile', profile.actor_id);
    setFollowedUserIds((prev) => {
      const next = new Set(prev);
      if (res.following) next.add(profile.actor_id);
      else next.delete(profile.actor_id);
      return next;
    });
    showToast(res.following ? `Following @${profile.handle}` : `Unfollowed @${profile.handle}`);
  };

  const handleInlineCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newPlaylistName.trim();
    if (!title) return;
    const created = await createPlaylist(title);
    setNewPlaylistName('');
    setNewPlaylistOpen(false);
    onNavigate(`/playlist/${encodeURIComponent(created.id)}`);
  };

  if (Platform.OS !== 'web') {
    return (
      <ScrollView
        style={{ flex: 1, backgroundColor: LAWAIH_TOKENS.bgCanvas }}
        contentContainerStyle={{ padding: 16, gap: 16 }}
      >
        <Text style={{ color: LAWAIH_TOKENS.textHeading, fontSize: 24, fontWeight: '700' }}>
          {SECTION_META[section].title}
        </Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SECTION_TABS.map((tab) => {
            const active = tab.key === section;
            return (
              <TouchableOpacity
                key={tab.key}
                onPress={() => onNavigate(tab.path)}
                style={{
                  paddingHorizontal: 14,
                  paddingVertical: 8,
                  borderRadius: 9999,
                  backgroundColor: active ? LAWAIH_TOKENS.textHeading : LAWAIH_TOKENS.bgSurface,
                }}
              >
                <Text
                  style={{
                    color: active ? LAWAIH_TOKENS.bgCanvas : LAWAIH_TOKENS.textPrimary,
                    fontSize: 13,
                    fontWeight: '600',
                  }}
                >
                  {tab.label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>
      </ScrollView>
    );
  }

  const meta = SECTION_META[section];

  return (
    <div
      style={{
        minHeight: '100%',
        backgroundColor: LAWAIH_TOKENS.bgCanvas,
        padding: isDesktop ? '24px 28px 64px' : '16px 16px 48px',
        display: 'flex',
        flexDirection: 'column',
        gap: 24,
        boxSizing: 'border-box',
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-end',
            justifyContent: 'space-between',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div>
            <div
              style={{
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 11.5,
                fontWeight: 700,
                textTransform: 'uppercase',
                letterSpacing: '0.08em',
                marginBottom: 4,
              }}
            >
              Collection
            </div>
            <h1
              style={{
                margin: 0,
                color: LAWAIH_TOKENS.textHeading,
                fontSize: isDesktop ? 30 : 24,
                fontWeight: 800,
                letterSpacing: -0.6,
              }}
            >
              {meta.title}
            </h1>
            <p
              style={{
                margin: '4px 0 0',
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 13.5,
              }}
            >
              {meta.subtitle}
            </p>
          </div>
        </div>

        {/* Collection section pills */}
        <div
          role="tablist"
          aria-label="Collection sections"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            overflowX: 'auto',
            scrollbarWidth: 'none',
            paddingBottom: 2,
          }}
        >
          {SECTION_TABS.map((tab) => {
            const active = tab.key === section;
            return (
              <button
                key={tab.key}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onNavigate(tab.path)}
                style={{
                  height: 32,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: active ? 'none' : `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  backgroundColor: active
                    ? LAWAIH_TOKENS.textHeading
                    : LAWAIH_TOKENS.bgSurface,
                  color: active ? LAWAIH_TOKENS.bgCanvas : LAWAIH_TOKENS.textPrimary,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  whiteSpace: 'nowrap',
                  flexShrink: 0,
                }}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Section: Mixes & Radio */}
      {section === 'mixes' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 32 }}>
          {(savedMixes.length > 0 || savedRadios.length > 0) ? (
            <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <h2
                style={{
                  margin: 0,
                  color: LAWAIH_TOKENS.textHeading,
                  fontSize: 20,
                  fontWeight: 700,
                }}
              >
                Saved Mixes & Radio
              </h2>
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isDesktop
                    ? 'repeat(auto-fill, minmax(176px, 1fr))'
                    : 'repeat(2, minmax(0, 1fr))',
                  gap: 20,
                }}
              >
                {savedRadios.map((radio) => (
                  <div
                    key={`saved-radio-${radio.id}`}
                    className="lawaih-borderless-card"
                    style={{ display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer' }}
                    onClick={() => playLiveStream(radio)}
                  >
                    <div style={{ position: 'relative', aspectRatio: '1 / 1' }}>
                      <SmartArtwork
                        uri={radio.cover_url}
                        title={radio.title}
                        subtitle={radio.subtitle ?? undefined}
                        seedId={radio.id}
                        size={cardArtSize}
                        borderRadius={8}
                      />
                      <button
                        type="button"
                        aria-label={`Remove ${radio.title} from saved mixes`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleSaveCollectionItem('saved_mix', 'radio', radio.id, {
                            title: radio.title,
                            subtitle: radio.subtitle,
                            stream_url: radio.stream_url,
                            cover_url: radio.cover_url,
                          });
                        }}
                        style={{
                          position: 'absolute',
                          top: 8,
                          right: 8,
                          width: 30,
                          height: 30,
                          borderRadius: '50%',
                          border: 'none',
                          backgroundColor: 'rgba(10, 11, 12, 0.78)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                        }}
                      >
                        <Ionicons name="bookmark" size={15} color={LAWAIH_TOKENS.accentPrimaryHover} />
                      </button>
                    </div>
                    <div
                      dir="auto"
                      style={{
                        color: LAWAIH_TOKENS.textHeading,
                        fontSize: 14,
                        fontWeight: 600,
                        unicodeBidi: 'plaintext',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {radio.title}
                    </div>
                    <div
                      style={{
                        color: LAWAIH_TOKENS.textSubdued,
                        fontSize: 12.5,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <span
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 9999,
                          backgroundColor: LAWAIH_TOKENS.accentLive,
                        }}
                      />
                      <span>{radio.subtitle || '24/7 Live Radio'}</span>
                    </div>
                  </div>
                ))}

                {savedMixes.map((mix) => (
                  <div
                    key={`saved-mix-${mix.id}`}
                    className="lawaih-borderless-card"
                    style={{ display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer' }}
                    onClick={() => onNavigate('/')}
                  >
                    <SmartArtwork
                      uri={mix.cover_url}
                      title={mix.title}
                      subtitle={mix.subtitle}
                      seedId={mix.id}
                      size={cardArtSize}
                      borderRadius={8}
                    />
                    <div
                      dir="auto"
                      style={{
                        color: LAWAIH_TOKENS.textHeading,
                        fontSize: 14,
                        fontWeight: 600,
                        unicodeBidi: 'plaintext',
                      }}
                    >
                      {mix.title}
                    </div>
                    <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 12.5 }}>
                      {mix.subtitle}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <h2
              style={{
                margin: 0,
                color: LAWAIH_TOKENS.textHeading,
                fontSize: 20,
                fontWeight: 700,
              }}
            >
              Live Masjid Radio & Featured Stations
            </h2>
            {featuredRadios.length === 0 ? (
              <div
                style={{
                  padding: 24,
                  borderRadius: 10,
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                  color: LAWAIH_TOKENS.textSubdued,
                  fontSize: 13.5,
                }}
              >
                {isLoading ? 'Loading live radio stations...' : 'No live stations available right now.'}
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isDesktop
                    ? 'repeat(auto-fill, minmax(176px, 1fr))'
                    : 'repeat(2, minmax(0, 1fr))',
                  gap: 20,
                }}
              >
                {featuredRadios.map((radio) => {
                  const isSaved = isCollectionItemSaved('saved_mix', 'radio', radio.id);
                  const isPlayingThis =
                    playback.isPlaying && playback.currentTrack?.id === `live_${radio.id}`;
                  return (
                    <div
                      key={radio.id}
                      className="lawaih-borderless-card"
                      style={{ display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer' }}
                      onClick={() => playLiveStream(radio)}
                    >
                      <div style={{ position: 'relative', aspectRatio: '1 / 1' }}>
                        <SmartArtwork
                          uri={radio.cover_url}
                          title={radio.title}
                          subtitle={radio.subtitle ?? undefined}
                          seedId={radio.id}
                          size={cardArtSize}
                          borderRadius={8}
                        />
                        <button
                          type="button"
                          aria-label={isSaved ? 'Remove from Saved Mixes' : 'Save Radio Station'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSaveCollectionItem('saved_mix', 'radio', radio.id, {
                              title: radio.title,
                              subtitle: radio.subtitle,
                              stream_url: radio.stream_url,
                              cover_url: radio.cover_url,
                            });
                          }}
                          style={{
                            position: 'absolute',
                            top: 8,
                            right: 8,
                            width: 30,
                            height: 30,
                            borderRadius: '50%',
                            border: 'none',
                            backgroundColor: 'rgba(10, 11, 12, 0.78)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <Ionicons
                            name={isSaved ? 'bookmark' : 'bookmark-outline'}
                            size={15}
                            color={
                              isSaved
                                ? LAWAIH_TOKENS.accentPrimaryHover
                                : LAWAIH_TOKENS.textPrimary
                            }
                          />
                        </button>
                      </div>
                      <div
                        dir="auto"
                        style={{
                          color: isPlayingThis
                            ? LAWAIH_TOKENS.accentPrimaryHover
                            : LAWAIH_TOKENS.textHeading,
                          fontSize: 14,
                          fontWeight: 600,
                          unicodeBidi: 'plaintext',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {radio.title}
                      </div>
                      <div
                        style={{
                          color: LAWAIH_TOKENS.textSubdued,
                          fontSize: 12.5,
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                        }}
                      >
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: 9999,
                            backgroundColor: LAWAIH_TOKENS.accentLive,
                          }}
                        />
                        <span
                          style={{
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {radio.subtitle || '24/7 Live Stream'}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      ) : null}

      {/* Section: Playlists */}
      {section === 'playlists' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <button
                type="button"
                onClick={() => setNewPlaylistOpen((v) => !v)}
                style={{
                  height: 36,
                  padding: '0 16px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: LAWAIH_TOKENS.accentPrimary,
                  color: '#FFFFFF',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Ionicons name="add" size={16} color="#FFFFFF" />
                <span>New Playlist</span>
              </button>
              <button
                type="button"
                onClick={() => setPlaylistSort((s) => (s === 'recents' ? 'az' : 'recents'))}
                style={{
                  height: 36,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Ionicons name="swap-vertical-outline" size={14} color={LAWAIH_TOKENS.textSubdued} />
                <span>{playlistSort === 'recents' ? 'Recents' : 'A–Z'}</span>
              </button>
            </div>
            <span
              style={{
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 12.5,
                fontVariantNumeric: 'tabular-nums',
              }}
            >
              {mergedPlaylists.length} {mergedPlaylists.length === 1 ? 'playlist' : 'playlists'}
            </span>
          </div>

          {newPlaylistOpen ? (
            <form
              onSubmit={handleInlineCreatePlaylist}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                padding: 14,
                borderRadius: 10,
                backgroundColor: LAWAIH_TOKENS.bgSurface,
                border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                maxWidth: 480,
              }}
            >
              <input
                type="text"
                autoFocus
                placeholder="Playlist name..."
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                style={{
                  flex: 1,
                  height: 36,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  backgroundColor: LAWAIH_TOKENS.bgCanvas,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 14,
                  outline: 'none',
                }}
              />
              <button
                type="submit"
                style={{
                  height: 36,
                  padding: '0 16px',
                  borderRadius: 8,
                  border: 'none',
                  backgroundColor: LAWAIH_TOKENS.accentPrimary,
                  color: '#FFFFFF',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Create
              </button>
            </form>
          ) : null}

          {mergedPlaylists.length === 0 ? (
            <div
              style={{
                padding: 32,
                borderRadius: 12,
                backgroundColor: LAWAIH_TOKENS.bgSurface,
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 14,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-start',
                gap: 10,
              }}
            >
              <span>No playlists yet. Create one to organize your favorite recitations and talks.</span>
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(auto-fill, minmax(176px, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 20,
              }}
            >
              {mergedPlaylists.map((pl) => (
                <div
                  key={pl.id}
                  className="lawaih-borderless-card"
                  style={{ display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer' }}
                  onClick={() => onNavigate(`/playlist/${encodeURIComponent(pl.id)}`)}
                >
                  <SmartArtwork
                    uri={pl.cover_url}
                    title={pl.name}
                    subtitle={pl.description || 'Playlist'}
                    seedId={pl.id}
                    size={cardArtSize}
                    borderRadius={8}
                  />
                  <div
                    dir="auto"
                    style={{
                      color: LAWAIH_TOKENS.textHeading,
                      fontSize: 14,
                      fontWeight: 600,
                      unicodeBidi: 'plaintext',
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {pl.name}
                  </div>
                  <div
                    style={{
                      color: LAWAIH_TOKENS.textSubdued,
                      fontSize: 12.5,
                      fontVariantNumeric: 'tabular-nums',
                    }}
                  >
                    {pl.track_count || pl.trackIds?.length || 0} tracks ·{' '}
                    {pl.visibility || 'private'}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Section: Albums */}
      {section === 'albums' ? (
        savedAlbums.length === 0 ? (
          <div
            style={{
              padding: 32,
              borderRadius: 12,
              backgroundColor: LAWAIH_TOKENS.bgSurface,
              color: LAWAIH_TOKENS.textSubdued,
              fontSize: 14,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 14,
            }}
          >
            <span>
              {isLoading
                ? 'Loading saved albums...'
                : 'No saved albums yet. Save any Mushaf, lecture series, or album to find it here.'}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('/explore')}
              style={{
                height: 36,
                padding: '0 16px',
                borderRadius: 9999,
                border: 'none',
                backgroundColor: LAWAIH_TOKENS.accentPrimary,
                color: '#FFFFFF',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Browse Releases
            </button>
          </div>
        ) : (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: isDesktop
                ? 'repeat(auto-fill, minmax(176px, 1fr))'
                : 'repeat(2, minmax(0, 1fr))',
              gap: 20,
            }}
          >
            {savedAlbums.map((rel) => (
              <div
                key={rel.id}
                className="lawaih-borderless-card"
                style={{ display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer' }}
                onClick={() => onNavigate(`/release/${encodeURIComponent(rel.slug || rel.id)}`)}
              >
                <div style={{ position: 'relative', aspectRatio: '1 / 1' }}>
                  <SmartArtwork
                    uri={rel.cover_url}
                    title={rel.title}
                    subtitle={rel.creator?.name || rel.release_type}
                    seedId={rel.id}
                    size={cardArtSize}
                    borderRadius={8}
                  />
                  <button
                    type="button"
                    aria-label={`Remove ${rel.title} from saved albums`}
                    onClick={(e) => {
                      e.stopPropagation();
                      toggleSaveCollectionItem('saved_album', 'release', rel.id, {
                        title: rel.title,
                        slug: rel.slug,
                        cover_url: rel.cover_url,
                        creator_name: rel.creator?.name,
                      });
                    }}
                    style={{
                      position: 'absolute',
                      top: 8,
                      right: 8,
                      width: 30,
                      height: 30,
                      borderRadius: '50%',
                      border: 'none',
                      backgroundColor: 'rgba(10, 11, 12, 0.78)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons name="bookmark" size={15} color={LAWAIH_TOKENS.accentPrimaryHover} />
                  </button>
                </div>
                <div
                  dir="auto"
                  style={{
                    color: LAWAIH_TOKENS.textHeading,
                    fontSize: 14,
                    fontWeight: 600,
                    unicodeBidi: 'plaintext',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {rel.title}
                </div>
                <div
                  dir="auto"
                  style={{
                    color: LAWAIH_TOKENS.textSubdued,
                    fontSize: 12.5,
                    unicodeBidi: 'plaintext',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {rel.creator?.name || 'Release'}
                </div>
              </div>
            ))}
          </div>
        )
      ) : null}

      {/* Section: Tracks */}
      {section === 'tracks' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {(['all', 'downloaded'] as const).map((tab) => {
                const active = tracksFilter === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setTracksFilter(tab)}
                    style={{
                      height: 32,
                      padding: '0 14px',
                      borderRadius: 9999,
                      border: active ? 'none' : `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                      backgroundColor: active
                        ? LAWAIH_TOKENS.accentPrimary
                        : LAWAIH_TOKENS.bgSurface,
                      color: active ? '#FFFFFF' : LAWAIH_TOKENS.textPrimary,
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {tab === 'all' ? 'All' : `Downloaded (${downloads.length})`}
                  </button>
                );
              })}
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              {mergedTracks.length > 0 ? (
                <button
                  type="button"
                  onClick={() => playTrack(mergedTracks[0], mergedTracks)}
                  style={{
                    height: 34,
                    padding: '0 16px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: LAWAIH_TOKENS.textHeading,
                    color: LAWAIH_TOKENS.bgCanvas,
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Ionicons name="play" size={13} color={LAWAIH_TOKENS.bgCanvas} />
                  <span>Play all</span>
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onNavigate('/offline')}
                style={{
                  height: 34,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  backgroundColor: 'transparent',
                  color: LAWAIH_TOKENS.textSubdued,
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Offline Storage
              </button>
            </div>
          </div>

          {mergedTracks.length === 0 ? (
            <div
              style={{
                padding: 28,
                borderRadius: 12,
                backgroundColor: LAWAIH_TOKENS.bgSurface,
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 14,
              }}
            >
              {tracksFilter === 'downloaded'
                ? 'No downloaded tracks yet. Download any track for offline listening.'
                : 'No liked tracks yet. Tap the heart on any recitation, bayan, or naat to save it here.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {mergedTracks.map((track, idx) => (
                <EncoreTrackRow
                  key={track.id}
                  track={track}
                  index={idx}
                  queue={mergedTracks}
                  showCategory={isDesktop}
                  compact={!isDesktop}
                  onScholarPress={(s) => onNavigate(`/scholar/${encodeURIComponent(s)}`)}
                  onTrackLinkPress={(t) => onNavigate(`/track/${encodeURIComponent(t.id)}`)}
                  onOpenMenu={onOpenMenu}
                />
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* Section: Books */}
      {section === 'books' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {(['all', 'downloaded'] as const).map((tab) => {
                const active = booksFilter === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setBooksFilter(tab)}
                    style={{
                      height: 32,
                      padding: '0 14px',
                      borderRadius: 9999,
                      border: active ? 'none' : `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                      backgroundColor: active
                        ? LAWAIH_TOKENS.accentPrimary
                        : LAWAIH_TOKENS.bgSurface,
                      color: active ? '#FFFFFF' : LAWAIH_TOKENS.textPrimary,
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    {tab === 'all' ? 'All' : `Downloaded (${offlineBooks.length})`}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => onNavigate('/books')}
              style={{
                height: 34,
                padding: '0 14px',
                borderRadius: 9999,
                border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                backgroundColor: 'transparent',
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Browse All Books
            </button>
          </div>

          {mergedBooks.length === 0 ? (
            <div
              style={{
                padding: 28,
                borderRadius: 12,
                backgroundColor: LAWAIH_TOKENS.bgSurface,
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 14,
              }}
            >
              {booksFilter === 'downloaded'
                ? 'No offline books yet. Open any book and tap Download for offline reading.'
                : 'No saved books yet. Open any manuscript and tap Save Book to keep it here.'}
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop
                  ? 'repeat(auto-fill, minmax(164px, 1fr))'
                  : 'repeat(2, minmax(0, 1fr))',
                gap: 20,
              }}
            >
              {mergedBooks.map((book) => {
                const isSaved = isCollectionItemSaved('saved_book', 'book', book.id);
                return (
                  <div
                    key={book.id}
                    className="lawaih-borderless-card"
                    style={{ display: 'flex', flexDirection: 'column', gap: 8, cursor: 'pointer' }}
                    onClick={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
                  >
                    <div style={{ position: 'relative', aspectRatio: '3 / 4' }}>
                      <SmartArtwork
                        uri={book.cover_url}
                        title={normalizeBookTitle(book.title)}
                        subtitle={normalizeAuthorName(book.author?.name, 'Classical Text')}
                        subject={book.category}
                        seedId={book.id}
                        variant="book"
                        size={bookArtSize}
                        height={bookArtHeight}
                        borderRadius={8}
                      />
                      {booksFilter === 'all' ? (
                        <button
                          type="button"
                          aria-label={isSaved ? 'Remove book from saved' : 'Save book'}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggleSaveCollectionItem('saved_book', 'book', book.id, {
                              title: book.title,
                              cover_url: book.cover_url,
                              author_name: book.author?.name,
                            });
                          }}
                          style={{
                            position: 'absolute',
                            top: 8,
                            right: 8,
                            width: 30,
                            height: 30,
                            borderRadius: '50%',
                            border: 'none',
                            backgroundColor: 'rgba(10, 11, 12, 0.78)',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <Ionicons
                            name={isSaved ? 'bookmark' : 'bookmark-outline'}
                            size={15}
                            color={
                              isSaved
                                ? LAWAIH_TOKENS.accentPrimaryHover
                                : LAWAIH_TOKENS.textPrimary
                            }
                          />
                        </button>
                      ) : null}
                    </div>
                    <div
                      dir="auto"
                      style={{
                        color: LAWAIH_TOKENS.textHeading,
                        fontSize: 14,
                        fontWeight: 600,
                        unicodeBidi: 'plaintext',
                        display: '-webkit-box',
                        WebkitLineClamp: 2,
                        WebkitBoxOrient: 'vertical',
                        overflow: 'hidden',
                      }}
                    >
                      {normalizeBookTitle(book.title)}
                    </div>
                    <div
                      dir="auto"
                      style={{
                        color: LAWAIH_TOKENS.textSubdued,
                        fontSize: 12.5,
                        unicodeBidi: 'plaintext',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {normalizeAuthorName(book.author?.name, book.category || 'Book')}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* Section: Profiles (Users | Followed Creators) */}
      {section === 'profiles' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <button
              type="button"
              onClick={() => setProfileTab('users')}
              style={{
                height: 32,
                padding: '0 16px',
                borderRadius: 9999,
                border: profileTab === 'users' ? 'none' : `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                backgroundColor:
                  profileTab === 'users' ? LAWAIH_TOKENS.accentPrimary : LAWAIH_TOKENS.bgSurface,
                color: profileTab === 'users' ? '#FFFFFF' : LAWAIH_TOKENS.textPrimary,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Users
            </button>
            <button
              type="button"
              onClick={() => setProfileTab('creators')}
              style={{
                height: 32,
                padding: '0 16px',
                borderRadius: 9999,
                border:
                  profileTab === 'creators' ? 'none' : `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                backgroundColor:
                  profileTab === 'creators'
                    ? LAWAIH_TOKENS.accentPrimary
                    : LAWAIH_TOKENS.bgSurface,
                color: profileTab === 'creators' ? '#FFFFFF' : LAWAIH_TOKENS.textPrimary,
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Followed Creators ({mergedCreators.length})
            </button>
          </div>

          {profileTab === 'users' ? (
            <>
              {/* Own Listener Profile Card */}
              <div
                style={{
                  padding: 20,
                  borderRadius: 12,
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 16,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
                  <div
                    style={{
                      width: 52,
                      height: 52,
                      borderRadius: '50%',
                      backgroundColor: LAWAIH_TOKENS.bgSurfaceHover,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: LAWAIH_TOKENS.accentPrimaryHover,
                      fontSize: 20,
                      fontWeight: 800,
                      flexShrink: 0,
                    }}
                  >
                    {myProfile?.display_name?.[0]?.toUpperCase() || (
                      <Ionicons name="person-outline" size={22} color={LAWAIH_TOKENS.textSubdued} />
                    )}
                  </div>
                  <div style={{ minWidth: 0 }}>
                    <div
                      dir="auto"
                      style={{
                        color: LAWAIH_TOKENS.textHeading,
                        fontSize: 16,
                        fontWeight: 700,
                        unicodeBidi: 'plaintext',
                      }}
                    >
                      {myProfile ? myProfile.display_name : 'Create your listener profile'}
                    </div>
                    <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 13, marginTop: 2 }}>
                      {myProfile
                        ? `@${myProfile.handle} · ${myProfile.is_public ? 'Public profile' : 'Private profile'}`
                        : 'Claim your @handle so friends can follow your playlists and saves'}
                    </div>
                  </div>
                </div>

                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  {myProfile ? (
                    <button
                      type="button"
                      onClick={() => onNavigate(`/profile/${encodeURIComponent(myProfile.handle)}`)}
                      style={{
                        height: 36,
                        padding: '0 14px',
                        borderRadius: 9999,
                        border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                        backgroundColor: 'transparent',
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      View Public Page
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={openProfileForm}
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: LAWAIH_TOKENS.accentPrimary,
                      color: '#FFFFFF',
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {myProfile ? 'Edit Your Profile' : 'Create Your Profile'}
                  </button>
                </div>
              </div>

              {/* Followed Users */}
              {followedUsers.length > 0 ? (
                <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <h2
                    style={{
                      margin: 0,
                      color: LAWAIH_TOKENS.textHeading,
                      fontSize: 18,
                      fontWeight: 700,
                    }}
                  >
                    Following
                  </h2>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isDesktop
                        ? 'repeat(auto-fill, minmax(240px, 1fr))'
                        : '1fr',
                      gap: 14,
                    }}
                  >
                    {followedUsers.map((p) => {
                      const isFollowing = followedUserIds.has(p.actor_id);
                      return (
                        <div
                          key={p.actor_id}
                          style={{
                            padding: 16,
                            borderRadius: 10,
                            backgroundColor: LAWAIH_TOKENS.bgSurface,
                            border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 12,
                            cursor: 'pointer',
                          }}
                          onClick={() => onNavigate(`/profile/${encodeURIComponent(p.handle)}`)}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div
                              dir="auto"
                              style={{
                                color: LAWAIH_TOKENS.textHeading,
                                fontSize: 14.5,
                                fontWeight: 700,
                                unicodeBidi: 'plaintext',
                              }}
                            >
                              {p.display_name}
                            </div>
                            <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 12.5 }}>
                              @{p.handle}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleToggleUserFollow(p);
                            }}
                            style={{
                              height: 30,
                              padding: '0 12px',
                              borderRadius: 9999,
                              border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                              backgroundColor: isFollowing
                                ? 'transparent'
                                : LAWAIH_TOKENS.accentPrimary,
                              color: isFollowing ? LAWAIH_TOKENS.textPrimary : '#FFFFFF',
                              fontSize: 12,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {isFollowing ? 'Following' : 'Follow'}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </section>
              ) : null}

              {/* Discover Users */}
              {discoverUsers.length > 0 ? (
                <section style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <h2
                    style={{
                      margin: 0,
                      color: LAWAIH_TOKENS.textHeading,
                      fontSize: 18,
                      fontWeight: 700,
                    }}
                  >
                    Community Listeners
                  </h2>
                  <div
                    style={{
                      display: 'grid',
                      gridTemplateColumns: isDesktop
                        ? 'repeat(auto-fill, minmax(240px, 1fr))'
                        : '1fr',
                      gap: 14,
                    }}
                  >
                    {discoverUsers
                      .filter((p) => p.actor_id !== myProfile?.actor_id)
                      .map((p) => {
                        const isFollowing = followedUserIds.has(p.actor_id);
                        return (
                          <div
                            key={p.actor_id}
                            style={{
                              padding: 16,
                              borderRadius: 10,
                              backgroundColor: LAWAIH_TOKENS.bgSurface,
                              border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'space-between',
                              gap: 12,
                              cursor: 'pointer',
                            }}
                            onClick={() => onNavigate(`/profile/${encodeURIComponent(p.handle)}`)}
                          >
                            <div style={{ minWidth: 0 }}>
                              <div
                                dir="auto"
                                style={{
                                  color: LAWAIH_TOKENS.textHeading,
                                  fontSize: 14.5,
                                  fontWeight: 700,
                                  unicodeBidi: 'plaintext',
                                  overflow: 'hidden',
                                  textOverflow: 'ellipsis',
                                  whiteSpace: 'nowrap',
                                }}
                              >
                                {p.display_name}
                              </div>
                              <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 12.5 }}>
                                @{p.handle}
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleUserFollow(p);
                              }}
                              style={{
                                height: 30,
                                padding: '0 12px',
                                borderRadius: 9999,
                                border: isFollowing
                                  ? `1px solid ${LAWAIH_TOKENS.borderSubtle}`
                                  : 'none',
                                backgroundColor: isFollowing
                                  ? 'transparent'
                                  : LAWAIH_TOKENS.accentPrimary,
                                color: isFollowing ? LAWAIH_TOKENS.textPrimary : '#FFFFFF',
                                fontSize: 12,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              {isFollowing ? 'Following' : 'Follow'}
                            </button>
                          </div>
                        );
                      })}
                  </div>
                </section>
              ) : null}
            </>
          ) : (
            /* Followed Creators Sub-Tab */
            mergedCreators.length === 0 ? (
              <div
                style={{
                  padding: 28,
                  borderRadius: 12,
                  backgroundColor: LAWAIH_TOKENS.bgSurface,
                  color: LAWAIH_TOKENS.textSubdued,
                  fontSize: 14,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 12,
                }}
              >
                <span>You haven&apos;t followed any Qaris or Scholars yet.</span>
                <button
                  type="button"
                  onClick={() => onNavigate('/scholars')}
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: LAWAIH_TOKENS.accentPrimary,
                    color: '#FFFFFF',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Browse Scholars & Qaris
                </button>
              </div>
            ) : (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: isDesktop
                    ? 'repeat(auto-fill, minmax(168px, 1fr))'
                    : 'repeat(2, minmax(0, 1fr))',
                  gap: 20,
                }}
              >
                {mergedCreators.map((rec) => {
                  const isFollowed = followedScholarIds.includes(rec.id);
                  return (
                    <div
                      key={rec.id}
                      className="lawaih-borderless-card"
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        alignItems: 'center',
                        textAlign: 'center',
                        gap: 10,
                        cursor: 'pointer',
                      }}
                      onClick={() => onNavigate(`/scholar/${encodeURIComponent(rec.slug)}`)}
                    >
                      <SmartArtwork
                        uri={getCanonicalScholarAvatar(rec)}
                        title={rec.name}
                        seedId={rec.id}
                        size={140}
                        borderRadius={9999}
                      />
                      <div
                        dir="auto"
                        style={{
                          color: LAWAIH_TOKENS.textHeading,
                          fontSize: 14,
                          fontWeight: 600,
                          unicodeBidi: 'plaintext',
                        }}
                      >
                        {rec.name}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleFollowScholar(rec.id);
                        }}
                        style={{
                          height: 28,
                          padding: '0 12px',
                          borderRadius: 9999,
                          border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                          backgroundColor: isFollowed ? 'transparent' : LAWAIH_TOKENS.accentPrimary,
                          color: isFollowed ? LAWAIH_TOKENS.textPrimary : '#FFFFFF',
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: 'pointer',
                        }}
                      >
                        {isFollowed ? 'Following' : 'Follow'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )
          )}
        </div>
      ) : null}

      {/* Section: Save for Later */}
      {section === 'saved' ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            {(
              [
                { key: 'all', label: 'All' },
                { key: 'track', label: 'Tracks' },
                { key: 'release', label: 'Albums' },
                { key: 'book', label: 'Books' },
                { key: 'clip', label: 'Clips' },
              ] as const
            ).map((f) => {
              const active = savedTypeFilter === f.key;
              return (
                <button
                  key={f.key}
                  type="button"
                  onClick={() => setSavedTypeFilter(f.key)}
                  style={{
                    height: 30,
                    padding: '0 12px',
                    borderRadius: 9999,
                    border: active ? 'none' : `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                    backgroundColor: active
                      ? LAWAIH_TOKENS.accentPrimary
                      : LAWAIH_TOKENS.bgSurface,
                    color: active ? '#FFFFFF' : LAWAIH_TOKENS.textPrimary,
                    fontSize: 12.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {f.label}
                </button>
              );
            })}
          </div>

          {filteredSavedItems.length === 0 ? (
            <div
              style={{
                padding: 28,
                borderRadius: 12,
                backgroundColor: LAWAIH_TOKENS.bgSurface,
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 14,
              }}
            >
              Nothing saved for later yet. Use &quot;Save for Later&quot; on any track, clip, album, or book.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {filteredSavedItems.map((item) => {
                const trackEntity =
                  item.entity_type === 'track'
                    ? (item.entity as Track | null) || tracksById.get(item.entity_id) || null
                    : null;
                const releaseEntity =
                  item.entity_type === 'release'
                    ? (item.entity as Release | null) || releasesById.get(item.entity_id) || null
                    : null;
                const bookEntity =
                  item.entity_type === 'book'
                    ? (item.entity as Book | null) || booksById.get(item.entity_id) || null
                    : null;

                const title =
                  trackEntity?.title ||
                  releaseEntity?.title ||
                  (bookEntity ? normalizeBookTitle(bookEntity.title) : '') ||
                  item.metadata?.title ||
                  'Saved Item';
                const subtitle =
                  trackEntity?.reciter?.name ||
                  releaseEntity?.creator?.name ||
                  bookEntity?.author?.name ||
                  item.metadata?.subtitle ||
                  item.entity_type;
                const cover =
                  trackEntity?.cover_url ||
                  releaseEntity?.cover_url ||
                  bookEntity?.cover_url ||
                  item.metadata?.cover_url ||
                  null;

                const handleOpen = () => {
                  if (item.entity_type === 'track' && trackEntity) {
                    playTrack(trackEntity, [trackEntity]);
                  } else if (item.entity_type === 'release') {
                    onNavigate(
                      `/release/${encodeURIComponent(releaseEntity?.slug || item.entity_id)}`
                    );
                  } else if (item.entity_type === 'book') {
                    onNavigate(`/book/${encodeURIComponent(item.entity_id)}`);
                  } else if (item.entity_type === 'clip') {
                    onNavigate(`/clips?clip=${encodeURIComponent(item.entity_id)}`);
                  } else {
                    onNavigate(`/track/${encodeURIComponent(item.entity_id)}`);
                  }
                };

                return (
                  <div
                    key={`${item.entity_type}:${item.entity_id}`}
                    className="encore-track-row"
                    onClick={handleOpen}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '8px 12px',
                      borderRadius: 8,
                      cursor: 'pointer',
                    }}
                  >
                    <SmartArtwork
                      uri={cover}
                      title={title}
                      subtitle={subtitle}
                      seedId={item.entity_id}
                      variant={item.entity_type === 'book' ? 'book' : undefined}
                      size={44}
                      height={item.entity_type === 'book' ? 56 : 44}
                      borderRadius={6}
                    />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div
                        dir="auto"
                        style={{
                          color: LAWAIH_TOKENS.textHeading,
                          fontSize: 14,
                          fontWeight: 600,
                          unicodeBidi: 'plaintext',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {title}
                      </div>
                      <div
                        style={{
                          color: LAWAIH_TOKENS.textSubdued,
                          fontSize: 12.5,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        }}
                      >
                        {item.entity_type.toUpperCase()} · {subtitle}
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${title} from Save for Later`}
                      onClick={(e) => {
                        e.stopPropagation();
                        toggleSaveCollectionItem(
                          'save_for_later',
                          item.entity_type,
                          item.entity_id,
                          item.metadata
                        );
                      }}
                      style={{
                        background: 'transparent',
                        border: 'none',
                        padding: 8,
                        cursor: 'pointer',
                      }}
                    >
                      <Ionicons name="trash-outline" size={17} color={LAWAIH_TOKENS.textSubdued} />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      ) : null}

      {/* Create / Edit Profile Modal */}
      {profileModalOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Edit listener profile"
          onClick={() => setProfileModalOpen(false)}
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.72)',
            zIndex: Z_INDEX.MODAL_BACKDROP,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 16,
          }}
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveProfile}
            style={{
              width: '100%',
              maxWidth: 440,
              backgroundColor: LAWAIH_TOKENS.bgFlyout,
              border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
              borderRadius: 14,
              padding: 24,
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
              zIndex: Z_INDEX.MODAL_CONTENT,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <h2 style={{ margin: 0, color: LAWAIH_TOKENS.textHeading, fontSize: 18, fontWeight: 700 }}>
                {myProfile ? 'Edit Listener Profile' : 'Create Listener Profile'}
              </h2>
              <button
                type="button"
                aria-label="Close modal"
                onClick={() => setProfileModalOpen(false)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: LAWAIH_TOKENS.textSubdued,
                  cursor: 'pointer',
                  padding: 4,
                }}
              >
                <Ionicons name="close" size={20} color={LAWAIH_TOKENS.textSubdued} />
              </button>
            </div>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ color: LAWAIH_TOKENS.textSecondary, fontSize: 12.5, fontWeight: 600 }}>
                Handle
              </span>
              <input
                type="text"
                placeholder="zain_reader"
                value={formHandle}
                onChange={(e) => setFormHandle(e.target.value)}
                style={{
                  height: 38,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  backgroundColor: LAWAIH_TOKENS.bgCanvas,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 14,
                }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ color: LAWAIH_TOKENS.textSecondary, fontSize: 12.5, fontWeight: 600 }}>
                Display Name
              </span>
              <input
                type="text"
                placeholder="Your Name"
                value={formDisplayName}
                onChange={(e) => setFormDisplayName(e.target.value)}
                style={{
                  height: 38,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  backgroundColor: LAWAIH_TOKENS.bgCanvas,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 14,
                }}
              />
            </label>

            <label style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              <span style={{ color: LAWAIH_TOKENS.textSecondary, fontSize: 12.5, fontWeight: 600 }}>
                Bio
              </span>
              <textarea
                rows={3}
                placeholder="A short note about what you listen to and read..."
                value={formBio}
                onChange={(e) => setFormBio(e.target.value)}
                style={{
                  padding: 12,
                  borderRadius: 8,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  backgroundColor: LAWAIH_TOKENS.bgCanvas,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 14,
                  resize: 'vertical',
                }}
              />
            </label>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 10,
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 13.5,
                cursor: 'pointer',
              }}
            >
              <input
                type="checkbox"
                checked={formPublic}
                onChange={(e) => setFormPublic(e.target.checked)}
              />
              <span>Public profile visible in Collection & /profile/@handle</span>
            </label>

            {formError ? (
              <div style={{ color: '#F87171', fontSize: 13 }}>{formError}</div>
            ) : null}

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
              <button
                type="button"
                onClick={() => setProfileModalOpen(false)}
                style={{
                  height: 36,
                  padding: '0 16px',
                  borderRadius: 9999,
                  border: `1px solid ${LAWAIH_TOKENS.borderSubtle}`,
                  backgroundColor: 'transparent',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={formSaving}
                style={{
                  height: 36,
                  padding: '0 18px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: LAWAIH_TOKENS.accentPrimary,
                  color: '#FFFFFF',
                  fontSize: 13,
                  fontWeight: 700,
                  cursor: formSaving ? 'wait' : 'pointer',
                }}
              >
                {formSaving ? 'Saving...' : 'Save Profile'}
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </div>
  );
};
