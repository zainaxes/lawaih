import { Platform } from 'react-native';
import { Book, CustomPlaylist, LiveStream, Reciter, Release, Track } from '../types/catalog';
import { getActorId } from './exploreAndPlaylistService';
import { cleanTrackTitle } from './artworkResolver';
import { getApiOrigin } from '../platform/detect';

const API_BASE = getApiOrigin();

export type CollectionBucket =
  | 'liked_track'
  | 'saved_album'
  | 'saved_book'
  | 'saved_mix'
  | 'save_for_later';

export type CollectionEntityType = 'track' | 'release' | 'book' | 'mix' | 'radio' | 'clip';

export interface ListenerProfile {
  actor_id: string;
  user_id?: string | null;
  handle: string;
  display_name: string;
  bio: string;
  avatar_url?: string | null;
  is_public: boolean;
  follower_count?: number;
  is_following?: boolean;
  created_at?: string;
  updated_at?: string;
}

export interface LocalSavedEntry {
  bucket: CollectionBucket;
  entity_type: CollectionEntityType;
  entity_id: string;
  metadata?: Record<string, any>;
  saved_at: string;
}

export interface SavedForLaterItem {
  entity_type: CollectionEntityType;
  entity_id: string;
  metadata: Record<string, any>;
  saved_at: string;
  entity?: Track | Release | Book | null;
}

const LS_COLLECTION_KEY = 'lawaih_collection_items_v1';
const LS_PROFILE_ME_KEY = 'lawaih_profile_me_v1';
const LS_FOLLOWS_KEY = 'lawaih_profile_follows_v1';

export function makeCollectionKey(
  bucket: CollectionBucket,
  entityType: CollectionEntityType,
  entityId: string
): string {
  return `${bucket}:${entityType}:${entityId}`;
}

export function loadLocalCollectionEntries(): LocalSavedEntry[] {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LS_COLLECTION_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveLocalCollectionEntries(entries: LocalSavedEntry[]) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_COLLECTION_KEY, JSON.stringify(entries.slice(0, 500)));
  } catch {
    // ignore quota
  }
}

export function loadLocalCollectionKeys(): Set<string> {
  return new Set(
    loadLocalCollectionEntries().map((e) =>
      makeCollectionKey(e.bucket, e.entity_type, e.entity_id)
    )
  );
}

export function loadLocalProfileMe(): ListenerProfile | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LS_PROFILE_ME_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveLocalProfileMe(profile: ListenerProfile | null) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    if (profile) {
      window.localStorage.setItem(LS_PROFILE_ME_KEY, JSON.stringify(profile));
    } else {
      window.localStorage.removeItem(LS_PROFILE_ME_KEY);
    }
  } catch {
    // ignore
  }
}

function loadLocalFollows(): { users: string[]; creators: string[] } {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return { users: [], creators: [] };
  }
  try {
    const raw = window.localStorage.getItem(LS_FOLLOWS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return {
      users: Array.isArray(parsed?.users) ? parsed.users : [],
      creators: Array.isArray(parsed?.creators) ? parsed.creators : [],
    };
  } catch {
    return { users: [], creators: [] };
  }
}

function saveLocalFollows(data: { users: string[]; creators: string[] }) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LS_FOLLOWS_KEY, JSON.stringify(data));
  } catch {
    // ignore
  }
}

export async function toggleCollectionItem(
  bucket: CollectionBucket,
  entityType: CollectionEntityType,
  entityId: string,
  metadata?: Record<string, any>
): Promise<{ saved: boolean }> {
  const entries = loadLocalCollectionEntries();
  const idx = entries.findIndex(
    (e) => e.bucket === bucket && e.entity_type === entityType && e.entity_id === entityId
  );
  const optimisticSaved = idx < 0;
  if (idx >= 0) {
    entries.splice(idx, 1);
  } else {
    entries.unshift({
      bucket,
      entity_type: entityType,
      entity_id: entityId,
      metadata: metadata || {},
      saved_at: new Date().toISOString(),
    });
  }
  saveLocalCollectionEntries(entries);

  try {
    const actorId = getActorId();
    const res = await fetch(`${API_BASE}/api/collection/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lawaih-Actor': actorId },
      body: JSON.stringify({
        actor_id: actorId,
        bucket,
        entity_type: entityType,
        entity_id: entityId,
        metadata: metadata || {},
      }),
    });
    if (res.ok) {
      const data = await res.json();
      return { saved: Boolean(data?.saved) };
    }
  } catch {
    // offline optimistic local cache preserved
  }

  return { saved: optimisticSaved };
}

export async function fetchCollectionMixes(): Promise<{
  mixes: Array<{ id: string; title: string; subtitle: string; cover_url?: string | null; metadata?: any }>;
  radios: LiveStream[];
  featuredRadios: Array<LiveStream & { saved?: boolean }>;
}> {
  try {
    const actorId = getActorId();
    const res = await fetch(
      `${API_BASE}/api/collection/mixes?actor_id=${encodeURIComponent(actorId)}`,
      { headers: { 'X-Lawaih-Actor': actorId } }
    );
    if (res.ok) {
      const data = await res.json();
      return {
        mixes: Array.isArray(data?.mixes) ? data.mixes : [],
        radios: Array.isArray(data?.radios) ? data.radios : [],
        featuredRadios: Array.isArray(data?.featured_radios) ? data.featured_radios : [],
      };
    }
  } catch {
    // local fallback below
  }

  const local = loadLocalCollectionEntries().filter((e) => e.bucket === 'saved_mix');
  return {
    mixes: local
      .filter((e) => e.entity_type === 'mix')
      .map((e) => ({
        id: e.entity_id,
        title: e.metadata?.title || 'Saved Mix',
        subtitle: e.metadata?.subtitle || 'Taffarus Mix',
        cover_url: e.metadata?.cover_url || null,
        metadata: e.metadata,
      })),
    radios: local
      .filter((e) => e.entity_type === 'radio')
      .map((e) => ({
        id: e.entity_id,
        slug: e.entity_id,
        title: e.metadata?.title || '24/7 Radio',
        subtitle: e.metadata?.subtitle || 'Live Stream',
        stream_url: e.metadata?.stream_url || '',
        cover_url: e.metadata?.cover_url || null,
        category: 'radios',
        is_verified_sunni: true,
        sort_order: 0,
      })),
    featuredRadios: [],
  };
}

export async function fetchCollectionPlaylists(
  sort: 'recents' | 'az' = 'recents'
): Promise<Array<CustomPlaylist & { track_count?: number; cover_url?: string | null }>> {
  try {
    const actorId = getActorId();
    const res = await fetch(
      `${API_BASE}/api/collection/playlists?actor_id=${encodeURIComponent(actorId)}&sort=${sort}`,
      { headers: { 'X-Lawaih-Actor': actorId } }
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.playlists)) {
        return data.playlists.map((p: any) => ({
          id: p.id,
          name: p.title || p.name || 'Playlist',
          description: p.description || '',
          visibility: p.visibility || 'private',
          trackIds: [],
          track_count: Number(p.track_count) || 0,
          cover_url: p.cover_url || null,
          createdAt: p.created_at ? Date.parse(p.created_at) : Date.now(),
        }));
      }
    }
  } catch {
    // caller combines with LawaihContext playlists
  }
  return [];
}

export async function fetchCollectionAlbums(): Promise<Release[]> {
  try {
    const actorId = getActorId();
    const res = await fetch(
      `${API_BASE}/api/collection/albums?actor_id=${encodeURIComponent(actorId)}`,
      { headers: { 'X-Lawaih-Actor': actorId } }
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.albums)) return data.albums;
    }
  } catch {
    // fallback
  }
  return loadLocalCollectionEntries()
    .filter((e) => e.bucket === 'saved_album')
    .map((e) => ({
      id: e.entity_id,
      slug: e.metadata?.slug || e.entity_id,
      creator_id: e.metadata?.creator_id || '',
      release_type: e.metadata?.release_type || 'album',
      title: e.metadata?.title || 'Saved Album',
      cover_url: e.metadata?.cover_url || null,
      creator: e.metadata?.creator_name ? ({ name: e.metadata.creator_name } as any) : null,
    }));
}

export async function fetchCollectionTracks(): Promise<Track[]> {
  try {
    const actorId = getActorId();
    const res = await fetch(
      `${API_BASE}/api/collection/tracks?actor_id=${encodeURIComponent(actorId)}`,
      { headers: { 'X-Lawaih-Actor': actorId } }
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.tracks)) {
        return data.tracks.map((t: Track) => ({
          ...t,
          title: cleanTrackTitle(t.title, 'Untitled Recitation'),
          album_or_collection: t.album_or_collection
            ? cleanTrackTitle(t.album_or_collection, '')
            : t.album_or_collection,
        }));
      }
    }
  } catch {
    // caller hydrates from LawaihContext catalog + likedTrackIds
  }
  return [];
}

export async function fetchCollectionBooks(): Promise<Book[]> {
  try {
    const actorId = getActorId();
    const res = await fetch(
      `${API_BASE}/api/collection/books?actor_id=${encodeURIComponent(actorId)}`,
      { headers: { 'X-Lawaih-Actor': actorId } }
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.books)) return data.books;
    }
  } catch {
    // caller hydrates from catalog
  }
  return [];
}

export async function fetchCollectionProfiles(tab: 'users' | 'creators'): Promise<{
  profiles: ListenerProfile[];
  discoverProfiles: ListenerProfile[];
  creators: Reciter[];
  followedIds: string[];
}> {
  try {
    const actorId = getActorId();
    const res = await fetch(
      `${API_BASE}/api/collection/profiles?actor_id=${encodeURIComponent(actorId)}&tab=${tab}`,
      { headers: { 'X-Lawaih-Actor': actorId } }
    );
    if (res.ok) {
      const data = await res.json();
      return {
        profiles: Array.isArray(data?.profiles) ? data.profiles : [],
        discoverProfiles: Array.isArray(data?.discover_profiles) ? data.discover_profiles : [],
        creators: Array.isArray(data?.creators) ? data.creators : [],
        followedIds: Array.isArray(data?.followed_ids) ? data.followed_ids : [],
      };
    }
  } catch {
    // fallback
  }
  const local = loadLocalFollows();
  return {
    profiles: [],
    discoverProfiles: [],
    creators: [],
    followedIds: tab === 'creators' ? local.creators : local.users,
  };
}

export async function fetchCollectionSaved(): Promise<SavedForLaterItem[]> {
  try {
    const actorId = getActorId();
    const res = await fetch(
      `${API_BASE}/api/collection/saved?actor_id=${encodeURIComponent(actorId)}`,
      { headers: { 'X-Lawaih-Actor': actorId } }
    );
    if (res.ok) {
      const data = await res.json();
      if (Array.isArray(data?.items)) return data.items;
    }
  } catch {
    // fallback
  }
  return loadLocalCollectionEntries()
    .filter((e) => e.bucket === 'save_for_later')
    .map((e) => ({
      entity_type: e.entity_type,
      entity_id: e.entity_id,
      metadata: e.metadata || {},
      saved_at: e.saved_at,
      entity: null,
    }));
}

export async function fetchMyProfile(): Promise<ListenerProfile | null> {
  try {
    const actorId = getActorId();
    const res = await fetch(
      `${API_BASE}/api/profiles/me?actor_id=${encodeURIComponent(actorId)}`,
      { headers: { 'X-Lawaih-Actor': actorId } }
    );
    if (res.ok) {
      const data = await res.json();
      if (data?.profile) {
        saveLocalProfileMe(data.profile);
        return data.profile;
      }
    }
  } catch {
    // fallback
  }
  return loadLocalProfileMe();
}

export async function upsertMyProfile(payload: {
  handle: string;
  display_name: string;
  bio?: string;
  avatar_url?: string | null;
  is_public?: boolean;
}): Promise<{ ok: boolean; profile?: ListenerProfile; error?: string }> {
  const actorId = getActorId();
  const cleanHandle = payload.handle
    .trim()
    .replace(/^@+/, '')
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '')
    .slice(0, 32);

  try {
    const res = await fetch(`${API_BASE}/api/profiles/me`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lawaih-Actor': actorId },
      body: JSON.stringify({
        actor_id: actorId,
        handle: cleanHandle,
        display_name: payload.display_name.trim(),
        bio: (payload.bio || '').trim(),
        avatar_url: payload.avatar_url || null,
        is_public: payload.is_public !== false,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data?.profile) {
      saveLocalProfileMe(data.profile);
      return { ok: true, profile: data.profile };
    }
    return { ok: false, error: data?.error || 'Could not save profile' };
  } catch {
    const offlineProfile: ListenerProfile = {
      actor_id: actorId,
      handle: cleanHandle,
      display_name: payload.display_name.trim(),
      bio: (payload.bio || '').trim(),
      avatar_url: payload.avatar_url || null,
      is_public: payload.is_public !== false,
    };
    saveLocalProfileMe(offlineProfile);
    return { ok: true, profile: offlineProfile };
  }
}

export async function fetchPublicProfileByHandle(handle: string): Promise<{
  profile: ListenerProfile | null;
  playlists: Array<{
    id: string;
    title: string;
    description?: string;
    cover_url?: string | null;
    created_at?: string;
  }>;
}> {
  try {
    const actorId = getActorId();
    const clean = handle.replace(/^@+/, '').toLowerCase();
    const res = await fetch(
      `${API_BASE}/api/profiles/${encodeURIComponent(clean)}?actor_id=${encodeURIComponent(actorId)}`,
      { headers: { 'X-Lawaih-Actor': actorId } }
    );
    if (res.ok) {
      const data = await res.json();
      return {
        profile: data?.profile || null,
        playlists: Array.isArray(data?.playlists) ? data.playlists : [],
      };
    }
  } catch {
    // ignore
  }
  return { profile: null, playlists: [] };
}

export async function toggleProfileFollow(
  targetType: 'user_profile' | 'creator',
  targetId: string
): Promise<{ following: boolean }> {
  const actorId = getActorId();
  const local = loadLocalFollows();
  const list = targetType === 'creator' ? local.creators : local.users;
  const idx = list.indexOf(targetId);
  const optimistic = idx < 0;
  if (idx >= 0) list.splice(idx, 1);
  else list.unshift(targetId);
  saveLocalFollows(local);

  try {
    const res = await fetch(`${API_BASE}/api/profiles/follow`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lawaih-Actor': actorId },
      body: JSON.stringify({
        follower_actor_id: actorId,
        target_type: targetType,
        target_id: targetId,
      }),
    });
    if (res.ok) {
      const data = await res.json();
      return { following: Boolean(data?.following) };
    }
  } catch {
    // offline optimistic kept
  }
  return { following: optimistic };
}
