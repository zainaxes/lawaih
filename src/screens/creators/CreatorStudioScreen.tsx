import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Session } from '@supabase/supabase-js';
import { ENCORE, Z_INDEX } from '../../constants/encoreTheme';
import { LawaihMarkSvg } from '../../components/encore/GlobalTopBar';
import { useLawaih } from '../../context/LawaihContext';
import {
  CREATOR_TYPES,
  CreatorProfile,
  CreatorType,
  CreatorUploadedBook,
  CreatorUploadedTrack,
  UserModerationNotification,
  buildMainSiteHref,
  creatorSupabase,
  deleteMediaViaEdgeFunction,
  extractAudioDurationSec,
  extractVideoMetadata,
  fetchCreatorUploads,
  fetchUserModerationAlerts,
  markModerationAlertsRead,
  signOutCreator,
  updateCreatorProfile,
  updateUploadedItemMetadata,
  uploadCreatorImageAsset,
  uploadMediaViaEdgeFunction,
} from '../../services/creatorService';
import { ImageCropModal } from '../../components/ImageCropModal';
import { LAWAIH_TOKENS } from '../../theme/tokens';

export type StudioSection = 'dashboard' | 'upload' | 'content' | 'profile';

interface CreatorStudioScreenProps {
  section: StudioSection;
  session: Session;
  profile: CreatorProfile;
  onProfileUpdated: (updated: CreatorProfile) => void;
  onNavigateCreator: (subPath: string) => void;
  onSignedOut: () => void;
}

const AUDIO_CATEGORIES = [
  { slug: 'quran', label: 'Quran Tilawat' },
  { slug: 'naats', label: 'Naat Sharif' },
  { slug: 'bayans', label: 'Bayans & Lectures' },
  { slug: 'azkar', label: 'Dua & Azkar' },
  { slug: 'nasheeds', label: 'Nasheeds & Qasidah' },
  { slug: 'tafsir-dars', label: 'Tafsir & Dars' },
];

const LANGUAGES = ['Arabic', 'Urdu', 'English', 'Punjabi', 'Farsi', 'Turkish'];

const BOOK_SUBJECTS = [
  'Fiqh & Fatawa',
  'Tafsir & Quranic Sciences',
  'Hadith & Sharh',
  'Aqeedah & Kalam',
  'Seerah & Manaqib',
  'Classical Tasawwuf',
  'Naat Diwan & Poetry',
  'Islamic History',
];

const SURAH_NAMES: string[] = [
  'Al-Fatihah', 'Al-Baqarah', 'Ali Imran', 'An-Nisa', 'Al-Maidah', 'Al-Anam', 'Al-Araf', 'Al-Anfal',
  'At-Tawbah', 'Yunus', 'Hud', 'Yusuf', 'Ar-Rad', 'Ibrahim', 'Al-Hijr', 'An-Nahl', 'Al-Isra', 'Al-Kahf',
  'Maryam', 'Ta-Ha', 'Al-Anbiya', 'Al-Hajj', 'Al-Muminun', 'An-Nur', 'Al-Furqan', 'Ash-Shuara', 'An-Naml',
  'Al-Qasas', 'Al-Ankabut', 'Ar-Rum', 'Luqman', 'As-Sajdah', 'Al-Ahzab', 'Saba', 'Fatir', 'Ya-Sin',
  'As-Saffat', 'Sad', 'Az-Zumar', 'Ghafir', 'Fussilat', 'Ash-Shura', 'Az-Zukhruf', 'Ad-Dukhan', 'Al-Jathiyah',
  'Al-Ahqaf', 'Muhammad', 'Al-Fath', 'Al-Hujurat', 'Qaf', 'Adh-Dhariyat', 'At-Tur', 'An-Najm', 'Al-Qamar',
  'Ar-Rahman', 'Al-Waqiah', 'Al-Hadid', 'Al-Mujadila', 'Al-Hashr', 'Al-Mumtahanah', 'As-Saff', 'Al-Jumuah',
  'Al-Munafiqun', 'At-Taghabun', 'At-Talaq', 'At-Tahrim', 'Al-Mulk', 'Al-Qalam', 'Al-Haqqah', 'Al-Maarij',
  'Nuh', 'Al-Jinn', 'Al-Muzzammil', 'Al-Muddaththir', 'Al-Qiyamah', 'Al-Insan', 'Al-Mursalat', 'An-Naba',
  'An-Naziat', 'Abasa', 'At-Takwir', 'Al-Infitar', 'Al-Mutaffifin', 'Al-Inshiqaq', 'Al-Buruj', 'At-Tariq',
  'Al-Ala', 'Al-Ghashiyah', 'Al-Fajr', 'Al-Balad', 'Ash-Shams', 'Al-Layl', 'Ad-Duha', 'Ash-Sharh',
  'At-Tin', 'Al-Alaq', 'Al-Qadr', 'Al-Bayyinah', 'Az-Zalzalah', 'Al-Adiyat', 'Al-Qariah', 'At-Takathur',
  'Al-Asr', 'Al-Humazah', 'Al-Fil', 'Quraysh', 'Al-Maun', 'Al-Kawthar', 'Al-Kafirun', 'An-Nasr',
  'Al-Masad', 'Al-Ikhlas', 'Al-Falaq', 'An-Nas',
];

const VerifiedTick: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <Ionicons name="checkmark-circle" size={size} color={ENCORE.accentVerified} />
);

export const CreatorStudioScreen: React.FC<CreatorStudioScreenProps> = ({
  section,
  session,
  profile,
  onProfileUpdated,
  onNavigateCreator,
  onSignedOut,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;
  const { catalog } = useLawaih();

  const [tracks, setTracks] = useState<CreatorUploadedTrack[]>([]);
  const [books, setBooks] = useState<CreatorUploadedBook[]>([]);
  const [loadingUploads, setLoadingUploads] = useState(true);
  const [moderationAlerts, setModerationAlerts] = useState<UserModerationNotification[]>([]);
  const [cropState, setCropState] = useState<{
    bucket: 'creator-avatars' | 'creator-banners';
    file: File;
  } | null>(null);

  const loadUploads = useCallback(async () => {
    setLoadingUploads(true);
    const data = await fetchCreatorUploads(profile.id);
    setTracks(data.tracks);
    setBooks(data.books);
    setLoadingUploads(false);
  }, [profile.id]);

  useEffect(() => {
    loadUploads();
  }, [loadUploads]);

  useEffect(() => {
    let active = true;
    fetchUserModerationAlerts(profile.id).then((list) => {
      if (active) setModerationAlerts(list.filter((a) => !a.is_read));
    });

    const channel = creatorSupabase
      .channel(`studio-moderation-${profile.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'user_notifications', filter: `user_id=eq.${profile.id}` },
        (payload) => {
          const item = payload.new as UserModerationNotification;
          if (item && !item.is_read) {
            setModerationAlerts((prev) => [item, ...prev.filter((p) => p.id !== item.id)]);
            if (item.kind === 'content_removed') {
              loadUploads();
            }
          }
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'creator_profiles', filter: `id=eq.${profile.id}` },
        (payload) => {
          const updated = payload.new as CreatorProfile;
          if (updated && updated.id === profile.id) {
            onProfileUpdated({ ...profile, ...updated });
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      creatorSupabase.removeChannel(channel);
    };
  }, [profile.id, loadUploads, onProfileUpdated, profile]);

  const handleDismissAlert = async (alertId: string) => {
    setModerationAlerts((prev) => prev.filter((a) => a.id !== alertId));
    await markModerationAlertsRead(profile.id, [alertId]);
  };

  const todayUploadsCount = useMemo(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const cutoff = startOfToday.getTime();
    const tCount = tracks.filter((t) => new Date(t.created_at).getTime() >= cutoff).length;
    const bCount = books.filter((b) => new Date(b.created_at).getTime() >= cutoff).length;
    return tCount + bCount;
  }, [tracks, books]);

  const publicProfileHref = profile.slug
    ? buildMainSiteHref(`/scholar/${profile.slug}`)
    : buildMainSiteHref('/scholars');

  // ==================== UPLOAD FORM STATE ====================
  const [uploadTab, setUploadTab] = useState<'audio' | 'book'>('audio');
  const [file, setFile] = useState<File | null>(null);
  const [isVideoFile, setIsVideoFile] = useState(false);
  const [uploadAsClip, setUploadAsClip] = useState(false);
  const [durationSec, setDurationSec] = useState<number>(0);
  const [title, setTitle] = useState('');
  const [nativeTitle, setNativeTitle] = useState('');
  const [categorySlug, setCategorySlug] = useState('naats');
  const [bookSubject, setBookSubject] = useState('Fiqh & Fatawa');
  const [language, setLanguage] = useState('Urdu');
  const [attributionMode, setAttributionMode] = useState<'self' | 'scholar'>('self');
  const [selectedReciterId, setSelectedReciterId] = useState('');
  const [selectedAuthorId, setSelectedAuthorId] = useState('');
  const [scholarSearch, setScholarSearch] = useState('');
  const [collection, setCollection] = useState('');
  const [publisher, setPublisher] = useState('');
  const [pageCount, setPageCount] = useState('');
  const [surahNumber, setSurahNumber] = useState<string>('');
  const [poetName, setPoetName] = useState('');
  const [kalamLang, setKalamLang] = useState<'ur' | 'ar' | 'en'>('ur');
  const [kalamText, setKalamText] = useState('');
  const [description, setDescription] = useState('');
  const [coverUrl, setCoverUrl] = useState('');
  const [uploadingCover, setUploadingCover] = useState(false);
  const [rightsConfirmed, setRightsConfirmed] = useState(false);

  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadSuccess, setUploadSuccess] = useState<{
    title: string;
    publicUrl?: string;
    notice?: string;
  } | null>(null);

  const filteredReciters = useMemo(() => {
    const q = scholarSearch.trim().toLowerCase();
    const list = catalog?.reciters || [];
    if (!q) return list.slice(0, 40);
    return list.filter((r) => r.name.toLowerCase().includes(q)).slice(0, 40);
  }, [catalog?.reciters, scholarSearch]);

  const filteredAuthors = useMemo(() => {
    const q = scholarSearch.trim().toLowerCase();
    const list = catalog?.authors || [];
    if (!q) return list.slice(0, 40);
    return list.filter((a) => a.name.toLowerCase().includes(q)).slice(0, 40);
  }, [catalog?.authors, scholarSearch]);

  const handleMediaFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0] || null;
    setUploadError(null);
    setUploadSuccess(null);
    if (!picked) {
      setFile(null);
      setIsVideoFile(false);
      setUploadAsClip(false);
      setDurationSec(0);
      return;
    }
    if (picked.size > 50 * 1024 * 1024) {
      setUploadError('File exceeds the 50 MB maximum limit.');
      setFile(null);
      setIsVideoFile(false);
      setUploadAsClip(false);
      return;
    }
    const lower = picked.name.toLowerCase();
    const mime = (picked.type || '').toLowerCase();
    const pickedIsVideo =
      mime === 'video/mp4' ||
      mime === 'video/webm' ||
      mime === 'video/quicktime' ||
      lower.endsWith('.mp4') ||
      lower.endsWith('.webm') ||
      lower.endsWith('.mov');
    const pickedIsAudio =
      mime === 'audio/mpeg' ||
      mime === 'audio/mp4' ||
      lower.endsWith('.mp3') ||
      lower.endsWith('.m4a');

    if (uploadTab === 'audio' && !pickedIsAudio && !pickedIsVideo) {
      setUploadError('Media uploads must be MP3, M4A, MP4, WebM, or MOV.');
      setFile(null);
      setIsVideoFile(false);
      setUploadAsClip(false);
      return;
    }
    if (uploadTab === 'book' && !lower.endsWith('.pdf')) {
      setUploadError('Book uploads must be PDF files.');
      setFile(null);
      setIsVideoFile(false);
      setUploadAsClip(false);
      return;
    }
    setFile(picked);
    setIsVideoFile(uploadTab === 'audio' && pickedIsVideo);
    if (!title.trim()) {
      setTitle(picked.name.replace(/\.[^/.]+$/, '').replace(/[_-]+/g, ' ').trim());
    }
    if (uploadTab === 'audio') {
      if (pickedIsVideo) {
        const meta = await extractVideoMetadata(picked);
        setDurationSec(meta.durationSec);
        setUploadAsClip(meta.durationSec > 0 && meta.durationSec <= 45);
      } else {
        const dur = await extractAudioDurationSec(picked);
        setDurationSec(dur);
        setUploadAsClip(false);
      }
    }
  };

  const handleCoverUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    if (!picked) return;
    setUploadingCover(true);
    setUploadError(null);
    const res = await uploadCreatorImageAsset(profile.id, 'creator-covers', picked);
    setUploadingCover(false);
    if (res.error || !res.publicUrl) {
      setUploadError(res.error || 'Cover artwork upload failed.');
      return;
    }
    setCoverUrl(res.publicUrl);
  };

  const handleUploadSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setUploadError(null);
    setUploadSuccess(null);

    if (!file) {
      setUploadError(`Select a ${uploadTab === 'audio' ? 'MP3/M4A audio' : 'PDF book'} file first.`);
      return;
    }
    if (!title.trim()) {
      setUploadError('Enter a clear title.');
      return;
    }
    if (!rightsConfirmed) {
      setUploadError('Confirm rights and Ahl-us-Sunnah wal-Jama’ah guidelines before publishing.');
      return;
    }
    if (attributionMode === 'scholar') {
      if (uploadTab === 'audio' && !selectedReciterId) {
        setUploadError('Select the scholar/reciter you are publishing on behalf of.');
        return;
      }
      if (uploadTab === 'book' && !selectedAuthorId) {
        setUploadError('Select the author you are publishing on behalf of.');
        return;
      }
    }

    if (uploadTab === 'audio' && categorySlug === 'quran' && !surahNumber) {
      setUploadError('Quran Tilawat uploads must select a Surah number (1–114).');
      return;
    }

    setUploading(true);
    setUploadProgress(4);

    const willPublishToClips = uploadTab === 'audio' && isVideoFile && ((durationSec > 0 && durationSec <= 45) || uploadAsClip);
    const res = await uploadMediaViaEdgeFunction(
      session.access_token,
      {
        kind: uploadTab === 'book' ? 'book' : isVideoFile ? 'video' : 'audio',
        file,
        title: title.trim(),
        nativeTitle: nativeTitle.trim() || undefined,
        categorySlug: uploadTab === 'audio' ? categorySlug : undefined,
        subject: uploadTab === 'book' ? bookSubject : undefined,
        language,
        attributionMode,
        reciterId: uploadTab === 'audio' && attributionMode === 'scholar' ? selectedReciterId : undefined,
        authorId: uploadTab === 'book' && attributionMode === 'scholar' ? selectedAuthorId : undefined,
        rightsConfirmed: true,
        coverUrl: coverUrl || undefined,
        videoPosterUrl: isVideoFile && coverUrl ? coverUrl : undefined,
        collection: collection.trim() || undefined,
        publisher: publisher.trim() || undefined,
        pageCount: pageCount ? parseInt(pageCount, 10) || undefined : undefined,
        description: description.trim() || undefined,
        durationSec: uploadTab === 'audio' ? durationSec || undefined : undefined,
        uploadAsClip: willPublishToClips || undefined,
        surahNumber:
          uploadTab === 'audio' && categorySlug === 'quran' && surahNumber
            ? parseInt(surahNumber, 10)
            : undefined,
        poetName:
          uploadTab === 'audio' && (categorySlug === 'naats' || categorySlug === 'nasheeds')
            ? poetName.trim() || undefined
            : undefined,
        kalamText:
          uploadTab === 'audio' && (categorySlug === 'naats' || categorySlug === 'nasheeds')
            ? kalamText.trim() || undefined
            : undefined,
        kalamLang,
      },
      setUploadProgress
    );

    setUploading(false);
    if (!res.ok) {
      setUploadError(res.error || 'Upload failed.');
      return;
    }

    setUploadSuccess({
      title: title.trim(),
      publicUrl: res.publicUrl,
      notice:
        res.propagationNotice ||
        'Finalizing archive (~20–30 seconds). Your file is live in Taffarus and Internet Archive edge nodes are completing propagation.',
    });
    setFile(null);
    setIsVideoFile(false);
    setUploadAsClip(false);
    setDurationSec(0);
    setTitle('');
    setNativeTitle('');
    setCollection('');
    setDescription('');
    setPoetName('');
    setKalamText('');
    setSurahNumber('');
    setCoverUrl('');
    setRightsConfirmed(false);
    loadUploads();
  };

  // ==================== CONTENT MANAGEMENT STATE ====================
  const [contentFilter, setContentFilter] = useState<'all' | 'audio' | 'book' | 'pending'>('all');
  const [contentQuery, setContentQuery] = useState('');
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [confirmDeleteKey, setConfirmDeleteKey] = useState<string | null>(null);
  const [contentNotice, setContentNotice] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<{
    kind: 'audio' | 'book';
    id: string;
    title: string;
    native_title: string;
    language: string;
    extra: string;
  } | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const combinedItems = useMemo(() => {
    const q = contentQuery.trim().toLowerCase();
    const list: Array<{
      kind: 'audio' | 'book';
      id: string;
      title: string;
      nativeTitle?: string | null;
      status: string;
      language?: string | null;
      createdAt: string;
      extra?: string | null;
      href: string;
    }> = [
      ...tracks.map((t) => ({
        kind: 'audio' as const,
        id: t.id,
        title: t.title,
        nativeTitle: t.native_title,
        status: t.status || 'live',
        language: t.language,
        createdAt: t.created_at,
        extra: t.album_or_collection || t.poet_name || '',
        href: publicProfileHref,
      })),
      ...books.map((b) => ({
        kind: 'book' as const,
        id: b.id,
        title: b.title,
        nativeTitle: b.native_title,
        status: b.status || 'live',
        language: b.language,
        createdAt: b.created_at,
        extra: b.publisher || b.category || '',
        href: buildMainSiteHref(`/book/${b.id}`),
      })),
    ];

    return list
      .filter((item) => {
        if (contentFilter === 'audio' && item.kind !== 'audio') return false;
        if (contentFilter === 'book' && item.kind !== 'book') return false;
        if (contentFilter === 'pending' && item.status !== 'pending_ia_delete') return false;
        if (q && !item.title.toLowerCase().includes(q) && !(item.nativeTitle || '').toLowerCase().includes(q)) {
          return false;
        }
        return true;
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [tracks, books, contentFilter, contentQuery, publicProfileHref]);

  const handleDeleteItem = async (kind: 'audio' | 'book', id: string) => {
    const key = `${kind}:${id}`;
    setDeletingKey(key);
    setContentNotice(null);
    const res = await deleteMediaViaEdgeFunction(session.access_token, kind, id);
    setDeletingKey(null);
    setConfirmDeleteKey(null);
    if (!res.ok) {
      setContentNotice(res.error || 'Could not remove this release.');
      return;
    }
    setContentNotice(
      res.status === 'pending_ia_delete'
        ? 'Hidden immediately from Taffarus. Internet Archive cleanup queued for retry.'
        : 'Release permanently removed from Taffarus and Internet Archive.'
    );
    loadUploads();
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingItem) return;
    setSavingEdit(true);
    const patch =
      editingItem.kind === 'audio'
        ? {
            title: editingItem.title.trim(),
            native_title: editingItem.native_title.trim() || null,
            language: editingItem.language,
            album_or_collection: editingItem.extra.trim() || null,
          }
        : {
            title: editingItem.title.trim(),
            native_title: editingItem.native_title.trim() || null,
            language: editingItem.language,
            publisher: editingItem.extra.trim() || null,
          };
    const res = await updateUploadedItemMetadata(editingItem.kind, editingItem.id, patch);
    setSavingEdit(false);
    if (res.error) {
      setContentNotice(res.error);
      return;
    }
    setEditingItem(null);
    setContentNotice('Metadata updated.');
    loadUploads();
  };

  // ==================== PROFILE SETTINGS STATE ====================
  const [editName, setEditName] = useState(profile.display_name);
  const [editRole, setEditRole] = useState<CreatorType>(profile.creator_type);
  const [editBio, setEditBio] = useState(profile.bio || '');
  const [editAvatar, setEditAvatar] = useState(profile.avatar_url || '');
  const [editBanner, setEditBanner] = useState(profile.banner_url || '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMessage, setProfileMessage] = useState<string | null>(null);
  const [copiedUrl, setCopiedUrl] = useState(false);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setProfileMessage(null);
    const res = await updateCreatorProfile(profile.id, {
      display_name: editName.trim(),
      creator_type: editRole,
      bio: editBio.trim().slice(0, 500),
      avatar_url: editAvatar || null,
      banner_url: editBanner || null,
    });
    setSavingProfile(false);
    if (res.error || !res.profile) {
      setProfileMessage(res.error || 'Could not update profile.');
      return;
    }
    onProfileUpdated(res.profile);
    setProfileMessage('Profile saved and synced to your public scholar page.');
  };

  const handleProfileImage = (
    bucket: 'creator-avatars' | 'creator-banners',
    e: React.ChangeEvent<HTMLInputElement>
  ) => {
    const picked = e.target.files?.[0];
    e.target.value = '';
    if (!picked) return;
    setCropState({ bucket, file: picked });
  };

  const handleCropConfirmed = async (croppedFile: File) => {
    const activeCrop = cropState;
    setCropState(null);
    if (!activeCrop) return;
    setProfileMessage('Uploading image...');
    const res = await uploadCreatorImageAsset(profile.id, activeCrop.bucket, croppedFile);
    if (res.error || !res.publicUrl) {
      setProfileMessage(res.error || 'Image upload failed.');
      return;
    }
    if (activeCrop.bucket === 'creator-avatars') setEditAvatar(res.publicUrl);
    else setEditBanner(res.publicUrl);
    setProfileMessage('Image ready — save profile changes to publish.');
  };

  const handleSignOut = async () => {
    await signOutCreator();
    onSignedOut();
  };

  const navItems: Array<{ id: StudioSection; label: string; icon: any; path: string }> = [
    { id: 'dashboard', label: 'Overview', icon: 'grid-outline', path: '/dashboard' },
    { id: 'upload', label: 'Upload', icon: 'cloud-upload-outline', path: '/upload' },
    { id: 'content', label: 'My Content', icon: 'albums-outline', path: '/content' },
    { id: 'profile', label: 'Profile', icon: 'person-circle-outline', path: '/profile' },
  ];

  return (
    <div
      style={{
        minHeight: '100dvh',
        backgroundColor: LAWAIH_TOKENS.bgBase,
        color: LAWAIH_TOKENS.textPrimary,
        display: 'flex',
        flexDirection: isDesktop ? 'row' : 'column',
      }}
    >
      {/* Desktop Left Sidebar */}
      {isDesktop ? (
        <aside
          style={{
            width: 248,
            flexShrink: 0,
            backgroundColor: LAWAIH_TOKENS.bgVoid,
            borderRight: '1px solid rgba(255,255,255,0.08)',
            display: 'flex',
            flexDirection: 'column',
            padding: '20px 14px',
            position: 'sticky',
            top: 0,
            height: '100dvh',
            boxSizing: 'border-box',
          }}
        >
          <button
            type="button"
            onClick={() => onNavigateCreator('/')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              padding: '4px 10px 22px',
              background: 'transparent',
              border: 'none',
              color: LAWAIH_TOKENS.textPrimary,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            <LawaihMarkSvg size={26} />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, letterSpacing: '-0.03em' }}>
                Taffarus Studio
              </div>
              <div style={{ fontSize: 11, color: ENCORE.textSubdued, fontWeight: 600 }}>
                For Creators
              </div>
            </div>
          </button>

          <nav style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1 }}>
            {navItems.map((item) => {
              const active = section === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigateCreator(item.path)}
                  style={{
                    height: 44,
                    padding: '0 14px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: active ? LAWAIH_TOKENS.bgElevated : 'transparent',
                    color: active ? '#FFFFFF' : ENCORE.textSecondary,
                    fontSize: 14,
                    fontWeight: active ? 700 : 600,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Ionicons
                    name={item.icon}
                    size={19}
                    color={active ? ENCORE.accentGreen : ENCORE.textSecondary}
                  />
                  <span>{item.label}</span>
                </button>
              );
            })}

            {profile.role === 'admin' ? (
              <div style={{ marginTop: 18, paddingTop: 16, borderTop: '1px solid rgba(255,255,255,0.08)' }}>
                <div
                  style={{
                    padding: '0 14px 8px',
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: ENCORE.textSubdued,
                  }}
                >
                  Moderation
                </div>
                <button
                  type="button"
                  onClick={() => onNavigateCreator('/admin')}
                  style={{
                    width: '100%',
                    height: 44,
                    padding: '0 14px',
                    borderRadius: 8,
                    border: 'none',
                    backgroundColor: 'rgba(61,145,244,0.14)',
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 14,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Ionicons name="shield-checkmark" size={18} color={ENCORE.accentVerified} />
                  <span>Admin Console</span>
                </button>
              </div>
            ) : null}
          </nav>

          {/* Sidebar Account Card */}
          <div
            style={{
              padding: 12,
              borderRadius: 10,
              backgroundColor: LAWAIH_TOKENS.bgBase,
              border: '1px solid rgba(255,255,255,0.08)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 9999,
                  backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                  overflow: 'hidden',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                {profile.avatar_url ? (
                  <img src={profile.avatar_url} alt={profile.display_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                ) : (
                  <Ionicons name="person" size={18} color={ENCORE.textSecondary} />
                )}
              </div>
              <div style={{ minWidth: 0, flex: 1 }}>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 5,
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: LAWAIH_TOKENS.textPrimary,
                  }}
                >
                  <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {profile.display_name}
                  </span>
                  {profile.is_verified ? <VerifiedTick size={15} /> : null}
                </div>
                <div style={{ fontSize: 11.5, color: ENCORE.textSubdued }}>
                  {profile.creator_type}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <a
                href={publicProfileHref}
                style={{
                  flex: 1,
                  height: 32,
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.16)',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 12,
                  fontWeight: 700,
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                Public page
              </a>
              <button
                type="button"
                onClick={handleSignOut}
                style={{
                  height: 32,
                  padding: '0 12px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                  color: ENCORE.textSecondary,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Sign out
              </button>
            </div>
          </div>
        </aside>
      ) : (
        /* Mobile Top Header */
        <header
          style={{
            height: 60,
            padding: '0 16px',
            backgroundColor: ENCORE.bgVoid,
            borderBottom: `1px solid ${ENCORE.borderSubtle}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            position: 'sticky',
            top: 0,
            zIndex: Z_INDEX.STICKY_HEADER,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <LawaihMarkSvg size={24} />
            <span style={{ fontSize: 15, fontWeight: 800 }}>Taffarus Studio</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {profile.role === 'admin' ? (
              <button
                type="button"
                onClick={() => onNavigateCreator('/admin')}
                style={{
                  height: 32,
                  padding: '0 12px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: 'rgba(61,145,244,0.2)',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Admin
              </button>
            ) : null}
            <button
              type="button"
              onClick={handleSignOut}
              style={{
                background: 'transparent',
                border: 'none',
                color: ENCORE.textSecondary,
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Sign out
            </button>
          </div>
        </header>
      )}

      {/* Main Content Stage */}
      <main
        style={{
          flex: 1,
          padding: isDesktop ? '36px 40px 72px' : '24px 16px 96px',
          maxWidth: 1120,
          width: '100%',
          margin: '0 auto',
          boxSizing: 'border-box',
        }}
      >
        {moderationAlerts.length > 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, marginBottom: 22 }}>
            {moderationAlerts.map((alert) => (
              <div
                key={alert.id}
                role="alert"
                style={{
                  backgroundColor:
                    alert.kind === 'profile_unbanned'
                      ? 'rgba(52, 136, 136,0.12)'
                      : 'rgba(233,20,41,0.14)',
                  border: `1px solid ${
                    alert.kind === 'profile_unbanned'
                      ? 'rgba(52, 136, 136,0.4)'
                      : 'rgba(233,20,41,0.45)'
                  }`,
                  borderRadius: 10,
                  padding: '12px 16px',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 12,
                }}
              >
                <div>
                  <div
                    style={{
                      fontSize: 13.5,
                      fontWeight: 800,
                      color: alert.kind === 'profile_unbanned' ? ENCORE.accentGreen : '#FF6B74',
                    }}
                  >
                    {alert.title}
                  </div>
                  <div style={{ fontSize: 13, color: LAWAIH_TOKENS.textPrimary, marginTop: 2 }}>{alert.message}</div>
                </div>
                <button
                  type="button"
                  onClick={() => handleDismissAlert(alert.id)}
                  style={{
                    height: 30,
                    padding: '0 12px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: 'rgba(255,255,255,0.12)',
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    flexShrink: 0,
                  }}
                >
                  Dismiss
                </button>
              </div>
            ))}
          </div>
        ) : null}

        {/* ==================== DASHBOARD ==================== */}
        {section === 'dashboard' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 28 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', justifyContent: 'space-between', gap: 16 }}>
              <div>
                <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  {profile.is_verified ? (
                    <span
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 6,
                        fontSize: 13,
                        fontWeight: 700,
                        color: ENCORE.accentVerified,
                      }}
                    >
                      <VerifiedTick size={16} />
                      <span>Verified Ahl-us-Sunnah Creator</span>
                    </span>
                  ) : (
                    <span style={{ fontSize: 13, fontWeight: 600, color: ENCORE.textSecondary }}>
                      Creator Profile · Pending admin Blue Tick verification
                    </span>
                  )}
                </div>
                <h1 style={{ margin: 0, fontSize: isDesktop ? 36 : 28, fontWeight: 800, letterSpacing: '-0.035em' }}>
                  Assalamu Alaikum, {profile.display_name}
                </h1>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => {
                    setUploadTab('audio');
                    onNavigateCreator('/upload');
                  }}
                  style={{
                    height: 44,
                    padding: '0 22px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: ENCORE.accentGreen,
                    color: LAWAIH_TOKENS.bgVoid,
                    fontSize: 14,
                    fontWeight: 800,
                    cursor: 'pointer',
                  }}
                >
                  + Upload release
                </button>
                <a
                  href={publicProfileHref}
                  style={{
                    height: 44,
                    padding: '0 20px',
                    borderRadius: 9999,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 14,
                    fontWeight: 700,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <span>View public profile</span>
                  <Ionicons name="open-outline" size={15} color="#FFFFFF" />
                </a>
              </div>
            </div>

            {/* KPI Strip */}
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: isDesktop ? 'repeat(4, 1fr)' : 'repeat(2, 1fr)',
                gap: 14,
              }}
            >
              {[
                { label: 'Published Audio', value: String(tracks.filter((t) => t.status === 'live').length), sub: 'Quran, Naat & Bayans' },
                { label: 'Published Kutub', value: String(books.filter((b) => b.status === 'live').length), sub: 'Sunni PDF Books' },
                { label: 'Daily Quota Used', value: `${todayUploadsCount} / ${profile.daily_upload_limit}`, sub: 'Resets every 24h UTC' },
                {
                  label: 'Verification Status',
                  value: profile.is_verified ? 'Verified' : 'Standard',
                  sub: profile.is_verified ? 'Blue Tick active' : 'Reviewed by Taffarus',
                },
              ].map((stat) => (
                <div
                  key={stat.label}
                  style={{
                    backgroundColor: LAWAIH_TOKENS.bgEditorial,
                    borderRadius: 10,
                    border: '1px solid rgba(255,255,255,0.08)',
                    padding: 18,
                  }}
                >
                  <div style={{ fontSize: 12.5, fontWeight: 600, color: ENCORE.textSecondary }}>
                    {stat.label}
                  </div>
                  <div style={{ fontSize: 28, fontWeight: 800, letterSpacing: '-0.03em', marginTop: 8 }}>
                    {stat.value}
                  </div>
                  <div style={{ fontSize: 12, color: ENCORE.textSubdued, marginTop: 4 }}>
                    {stat.sub}
                  </div>
                </div>
              ))}
            </div>

            {/* Recent Releases */}
            <div
              style={{
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                borderRadius: 12,
                border: '1px solid rgba(255,255,255,0.08)',
                padding: 20,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>Recent uploads</h2>
                <button
                  type="button"
                  onClick={() => onNavigateCreator('/content')}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: ENCORE.textSecondary,
                    fontSize: 13.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Manage all ({tracks.length + books.length})
                </button>
              </div>

              {loadingUploads ? (
                <div style={{ color: ENCORE.textSecondary, fontSize: 14, padding: '16px 0' }}>
                  Loading your catalog...
                </div>
              ) : combinedItems.length === 0 ? (
                <div style={{ padding: '28px 12px', textAlign: 'center' }}>
                  <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>
                    No releases published yet
                  </div>
                  <div style={{ fontSize: 14, color: ENCORE.textSecondary, marginBottom: 18 }}>
                    Upload your first Quran Tilawat, Naat Sharif, Bayan, or classical Sunni PDF book.
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigateCreator('/upload')}
                    style={{
                      height: 42,
                      padding: '0 22px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: '#FFFFFF',
                      color: LAWAIH_TOKENS.bgVoid,
                      fontSize: 14,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Upload your first item
                  </button>
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  {combinedItems.slice(0, 6).map((item) => (
                    <div
                      key={`${item.kind}:${item.id}`}
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 14,
                        padding: '12px 14px',
                        borderRadius: 8,
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        border: '1px solid rgba(255,255,255,0.06)',
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
                        <Ionicons
                          name={item.kind === 'audio' ? 'musical-notes-outline' : 'book-outline'}
                          size={20}
                          color={ENCORE.accentGreen}
                        />
                        <div style={{ minWidth: 0 }}>
                          <div style={{ fontSize: 14.5, fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                            {item.title}
                          </div>
                          <div style={{ fontSize: 12, color: ENCORE.textSubdued }}>
                            {item.kind === 'audio' ? 'Audio' : 'PDF Book'} · {item.language || 'Arabic/Urdu'} ·{' '}
                            {new Date(item.createdAt).toLocaleDateString()}
                          </div>
                        </div>
                      </div>
                      <span
                        style={{
                          fontSize: 11.5,
                          fontWeight: 700,
                          color: item.status === 'live' ? ENCORE.accentPrimaryHover : ENCORE.accentWarm,
                          textTransform: 'uppercase',
                          flexShrink: 0,
                        }}
                      >
                        {item.status}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : null}

        {/* ==================== UPLOAD ==================== */}
        {section === 'upload' ? (
          <div style={{ maxWidth: 760 }}>
            <h1 style={{ margin: '0 0 8px', fontSize: 32, fontWeight: 800, letterSpacing: '-0.035em' }}>
              Publish to Taffarus
            </h1>
            <p style={{ margin: '0 0 20px', color: ENCORE.textSecondary, fontSize: 13.5 }}>
              Daily quota remaining: <strong style={{ color: LAWAIH_TOKENS.textPrimary }}>{Math.max(0, profile.daily_upload_limit - todayUploadsCount)}</strong> of {profile.daily_upload_limit}
            </p>

            {/* Tab Switcher */}
            <div style={{ display: 'flex', gap: 10, marginBottom: 24 }}>
              {(['audio', 'book'] as const).map((tab) => {
                const active = uploadTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => {
                      setUploadTab(tab);
                      setFile(null);
                      setIsVideoFile(false);
                      setUploadAsClip(false);
                      setDurationSec(0);
                      setUploadError(null);
                      setUploadSuccess(null);
                    }}
                    style={{
                      height: 44,
                      padding: '0 22px',
                      borderRadius: 9999,
                      border: active ? 'none' : `1px solid ${ENCORE.borderStrong}`,
                      backgroundColor: active ? '#FFFFFF' : 'transparent',
                      color: active ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                      fontSize: 14,
                      fontWeight: 800,
                      cursor: 'pointer',
                    }}
                  >
                    {tab === 'audio' ? 'Upload Audio / Clip (MP3 · M4A · MP4)' : 'Upload Sunni Book (PDF)'}
                  </button>
                );
              })}
            </div>

            {uploadError ? (
              <div
                role="alert"
                style={{
                  marginBottom: 18,
                  padding: '12px 14px',
                  borderRadius: 8,
                  backgroundColor: 'rgba(233,20,41,0.14)',
                  border: '1px solid rgba(233,20,41,0.5)',
                  color: '#FFD2D6',
                  fontSize: 13.5,
                }}
              >
                {uploadError}
              </div>
            ) : null}

            {uploadSuccess ? (
              <div
                style={{
                  marginBottom: 22,
                  padding: 18,
                  borderRadius: 10,
                  backgroundColor: 'rgba(52, 136, 136,0.12)',
                  border: '1px solid rgba(52, 136, 136,0.45)',
                }}
              >
                <div style={{ fontSize: 15.5, fontWeight: 800, color: ENCORE.accentGreen, marginBottom: 6 }}>
                  Published: {uploadSuccess.title}
                </div>
                <div style={{ fontSize: 13.5, color: '#E8F7EE', lineHeight: 1.55, marginBottom: 12 }}>
                  {uploadSuccess.notice}
                </div>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  <a
                    href={uploadSuccess.publicUrl || publicProfileHref}
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 9999,
                      backgroundColor: ENCORE.accentGreen,
                      color: LAWAIH_TOKENS.bgVoid,
                      fontSize: 13,
                      fontWeight: 800,
                      textDecoration: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                    }}
                  >
                    Open on Taffarus
                  </a>
                  <button
                    type="button"
                    onClick={() => onNavigateCreator('/content')}
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: '1px solid rgba(255,255,255,0.28)',
                      background: 'transparent',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    View in My Content
                  </button>
                </div>
              </div>
            ) : null}

            <form
              onSubmit={handleUploadSubmit}
              style={{
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                borderRadius: 12,
                border: '1px solid rgba(255,255,255,0.08)',
                padding: 24,
                display: 'flex',
                flexDirection: 'column',
                gap: 20,
              }}
            >
              {/* File Dropzone */}
              <div>
                <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 8 }}>
                  {uploadTab === 'audio'
                    ? 'Audio or Short Video file (MP3, M4A, MP4, WebM, MOV, max 50 MB)'
                    : 'PDF manuscript (max 50 MB)'}
                </div>
                <label
                  style={{
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 8,
                    padding: '28px 16px',
                    borderRadius: 10,
                    border: file ? `1.5px solid ${ENCORE.accentGreen}` : `1.5px dashed ${ENCORE.borderStrong}`,
                    backgroundColor: LAWAIH_TOKENS.bgBase,
                    cursor: 'pointer',
                    textAlign: 'center',
                  }}
                >
                  <Ionicons
                    name={
                      uploadTab === 'book'
                        ? 'document-text-outline'
                        : isVideoFile
                        ? 'videocam-outline'
                        : 'musical-note-outline'
                    }
                    size={28}
                    color={file ? ENCORE.accentGreen : ENCORE.textSecondary}
                  />
                  <div style={{ fontSize: 14.5, fontWeight: 700 }}>
                    {file
                      ? file.name
                      : `Choose ${uploadTab === 'audio' ? 'MP3 / M4A or Short Video (MP4 / WebM / MOV)' : 'PDF'} file`}
                  </div>
                  <div style={{ fontSize: 12.5, color: ENCORE.textSubdued }}>
                    {file
                      ? `${(file.size / (1024 * 1024)).toFixed(2)} MB${durationSec > 0 ? ` · ${Math.floor(durationSec / 60)}m ${durationSec % 60}s` : ''}`
                      : uploadTab === 'audio'
                      ? 'MP3, M4A, MP4, WebM, MOV · Max 50 MB'
                      : 'PDF · Max 50 MB'}
                  </div>
                  <input
                    type="file"
                    accept={
                      uploadTab === 'audio'
                        ? '.mp3,.m4a,.mp4,.webm,.mov,audio/mpeg,audio/mp4,video/mp4,video/webm,video/quicktime'
                        : '.pdf,application/pdf'
                    }
                    onChange={handleMediaFileChange}
                    style={{ display: 'none' }}
                  />
                </label>

                {uploadTab === 'audio' && isVideoFile ? (
                  <div
                    style={{
                      marginTop: 12,
                      padding: '12px 14px',
                      borderRadius: 10,
                      backgroundColor: 'rgba(52, 136, 136, 0.14)',
                      border: '1px solid rgba(52, 136, 136, 0.42)',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    {(durationSec > 0 && durationSec <= 45) || uploadAsClip ? (
                      <div
                        data-short-video-badge="1"
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 8,
                          color: '#6FB3B3',
                          fontSize: 13,
                          fontWeight: 700,
                        }}
                      >
                        <Ionicons name="film-outline" size={16} color="#6FB3B3" />
                        <span>Short video (&le;45s) · Publishes to Clips</span>
                      </div>
                    ) : null}

                    <label
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 13,
                        fontWeight: 600,
                        color: LAWAIH_TOKENS.textPrimary,
                        cursor: 'pointer',
                      }}
                    >
                      <input
                        type="checkbox"
                        checked={uploadAsClip}
                        onChange={(ev) => setUploadAsClip(ev.target.checked)}
                      />
                      <span>Upload as Clip (publish straight to /clips feed)</span>
                    </label>
                  </div>
                ) : null}
              </div>

              {/* Title + Native RTL Title */}
              <div style={{ display: 'grid', gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr', gap: 16 }}>
                <div>
                  <label htmlFor="upload-title" style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                    Title (English / Romanized) *
                  </label>
                  <input
                    id="upload-title"
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder={uploadTab === 'audio' ? 'e.g. Mustafa Jaan-e-Rehmat' : 'e.g. Bahar-e-Shariat Vol. 1'}
                    style={{
                      width: '100%',
                      height: 44,
                      padding: '0 12px',
                      borderRadius: 6,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 14,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
                <div>
                  <label htmlFor="upload-native-title" style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                    Arabic / Urdu Title (optional)
                  </label>
                  <input
                    id="upload-native-title"
                    type="text"
                    dir="auto"
                    value={nativeTitle}
                    onChange={(e) => setNativeTitle(e.target.value)}
                    placeholder="مصطفیٰ جانِ رحمت / بہارِ شریعت"
                    style={{
                      width: '100%',
                      height: 44,
                      padding: '0 12px',
                      borderRadius: 6,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 14,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              </div>

              {/* Category/Subject + Language */}
              <div style={{ display: 'grid', gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr', gap: 16 }}>
                <div>
                  <label htmlFor="upload-cat" style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                    {uploadTab === 'audio' ? 'Canonical Category *' : 'Subject / Section *'}
                  </label>
                  {uploadTab === 'audio' ? (
                    <select
                      id="upload-cat"
                      value={categorySlug}
                      onChange={(e) => setCategorySlug(e.target.value)}
                      style={{
                        width: '100%',
                        height: 44,
                        padding: '0 12px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 14,
                      }}
                    >
                      {AUDIO_CATEGORIES.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      id="upload-cat"
                      value={bookSubject}
                      onChange={(e) => setBookSubject(e.target.value)}
                      style={{
                        width: '100%',
                        height: 44,
                        padding: '0 12px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 14,
                      }}
                    >
                      {BOOK_SUBJECTS.map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  )}
                </div>

                <div>
                  <label htmlFor="upload-lang" style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                    Language *
                  </label>
                  <select
                    id="upload-lang"
                    value={language}
                    onChange={(e) => setLanguage(e.target.value)}
                    style={{
                      width: '100%',
                      height: 44,
                      padding: '0 12px',
                      borderRadius: 6,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 14,
                    }}
                  >
                    {LANGUAGES.map((l) => (
                      <option key={l} value={l}>
                        {l}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Attribution Mode */}
              <div
                style={{
                  padding: 16,
                  borderRadius: 10,
                  backgroundColor: LAWAIH_TOKENS.bgBase,
                  border: '1px solid rgba(255,255,255,0.08)',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                }}
              >
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>Attribution</div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <button
                    type="button"
                    onClick={() => setAttributionMode('self')}
                    style={{
                      height: 38,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: attributionMode === 'self' ? `1.5px solid ${ENCORE.accentGreen}` : `1px solid ${ENCORE.borderStrong}`,
                      backgroundColor: attributionMode === 'self' ? 'rgba(52, 136, 136,0.14)' : 'transparent',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Publish under my profile ({profile.display_name})
                  </button>
                  <button
                    type="button"
                    onClick={() => setAttributionMode('scholar')}
                    style={{
                      height: 38,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: attributionMode === 'scholar' ? `1.5px solid ${ENCORE.accentGreen}` : `1px solid ${ENCORE.borderStrong}`,
                      backgroundColor: attributionMode === 'scholar' ? 'rgba(52, 136, 136,0.14)' : 'transparent',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Publish on behalf of an existing {uploadTab === 'audio' ? 'scholar' : 'author'}
                  </button>
                </div>

                {attributionMode === 'scholar' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <input
                      type="text"
                      value={scholarSearch}
                      onChange={(e) => setScholarSearch(e.target.value)}
                      placeholder={`Filter existing ${uploadTab === 'audio' ? 'scholars' : 'authors'}...`}
                      style={{
                        height: 40,
                        padding: '0 12px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13.5,
                      }}
                    />
                    <select
                      value={uploadTab === 'audio' ? selectedReciterId : selectedAuthorId}
                      onChange={(e) =>
                        uploadTab === 'audio'
                          ? setSelectedReciterId(e.target.value)
                          : setSelectedAuthorId(e.target.value)
                      }
                      style={{
                        height: 42,
                        padding: '0 12px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13.5,
                      }}
                    >
                      <option value="">
                        — Select canonical {uploadTab === 'audio' ? 'scholar / Qari' : 'book author'} —
                      </option>
                      {uploadTab === 'audio'
                        ? filteredReciters.map((r) => (
                            <option key={r.id} value={r.id}>
                              {r.name}
                            </option>
                          ))
                        : filteredAuthors.map((a) => (
                            <option key={a.id} value={a.id}>
                              {a.name}
                            </option>
                          ))}
                    </select>
                  </div>
                ) : null}
              </div>

              {/* Conditional Quran Surah Selector (Required for Quran Tilawat) */}
              {uploadTab === 'audio' && categorySlug === 'quran' ? (
                <div>
                  <label htmlFor="upload-surah" style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                    Surah Number * (loads authentic Mushaf & Kanz-ul-Iman follow-along)
                  </label>
                  <select
                    id="upload-surah"
                    required
                    value={surahNumber}
                    onChange={(e) => setSurahNumber(e.target.value)}
                    style={{
                      width: '100%',
                      height: 44,
                      padding: '0 12px',
                      borderRadius: 6,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      backgroundColor: LAWAIH_TOKENS.bgBase,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 14,
                    }}
                  >
                    <option value="">— Select Surah (1–114) —</option>
                    {SURAH_NAMES.map((sName, idx) => (
                      <option key={idx + 1} value={String(idx + 1)}>
                        {idx + 1}. Surah {sName}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}

              {/* Conditional Naat Kalam & Poet (Non-Quran only — reviewed before public display) */}
              {uploadTab === 'audio' && (categorySlug === 'naats' || categorySlug === 'nasheeds') ? (
                <div
                  style={{
                    padding: 16,
                    borderRadius: 10,
                    backgroundColor: LAWAIH_TOKENS.bgBase,
                    border: '1px solid rgba(255,255,255,0.08)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <div style={{ fontSize: 14, fontWeight: 700 }}>
                    Attach Kalam / Lyrics (optional)
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: isDesktop ? '1fr 160px' : '1fr', gap: 12 }}>
                    <input
                      type="text"
                      dir="auto"
                      value={poetName}
                      onChange={(e) => setPoetName(e.target.value)}
                      placeholder="Poet name (e.g. Imam Ahmad Raza Khan)"
                      style={{
                        height: 42,
                        padding: '0 12px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13.5,
                      }}
                    />
                    <select
                      value={kalamLang}
                      onChange={(e) => setKalamLang(e.target.value as 'ur' | 'ar' | 'en')}
                      style={{
                        height: 42,
                        padding: '0 12px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13.5,
                      }}
                    >
                      <option value="ur">Urdu (Nastaliq)</option>
                      <option value="ar">Arabic</option>
                      <option value="en">English / Roman</option>
                    </select>
                  </div>
                  <textarea
                    rows={5}
                    dir="auto"
                    value={kalamText}
                    onChange={(e) => setKalamText(e.target.value)}
                    placeholder="Paste Urdu or Arabic stanzas (optional [mm:ss] LRC timestamps supported)..."
                    style={{
                      width: '100%',
                      padding: 12,
                      borderRadius: 6,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      backgroundColor: LAWAIH_TOKENS.bgEditorial,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 15,
                      lineHeight: kalamLang === 'ur' ? 2.2 : 1.7,
                      fontFamily:
                        kalamLang === 'ur'
                          ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                          : undefined,
                      boxSizing: 'border-box',
                    }}
                  />
                </div>
              ) : null}

              {/* Extra Metadata + Cover Artwork */}
              <div style={{ display: 'grid', gridTemplateColumns: isDesktop ? '1fr 1fr' : '1fr', gap: 16 }}>
                {uploadTab === 'audio' ? (
                  <div>
                    <label htmlFor="upload-collection" style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                      Series / Album / Collection (optional)
                    </label>
                    <input
                      id="upload-collection"
                      type="text"
                      value={collection}
                      onChange={(e) => setCollection(e.target.value)}
                      placeholder="e.g. Ramadan 1447 Majalis"
                      style={{
                        width: '100%',
                        height: 44,
                        padding: '0 12px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 14,
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                ) : (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 110px', gap: 10 }}>
                    <div>
                      <label htmlFor="upload-publisher" style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                        Publisher (optional)
                      </label>
                      <input
                        id="upload-publisher"
                        type="text"
                        value={publisher}
                        onChange={(e) => setPublisher(e.target.value)}
                        placeholder="e.g. Maktaba-tul-Madina"
                        style={{
                          width: '100%',
                          height: 44,
                          padding: '0 12px',
                          borderRadius: 6,
                          border: `1px solid ${ENCORE.borderStrong}`,
                          backgroundColor: LAWAIH_TOKENS.bgBase,
                          color: LAWAIH_TOKENS.textPrimary,
                          fontSize: 14,
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                    <div>
                      <label htmlFor="upload-pages" style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                        Pages
                      </label>
                      <input
                        id="upload-pages"
                        type="number"
                        min={1}
                        value={pageCount}
                        onChange={(e) => setPageCount(e.target.value)}
                        placeholder="480"
                        style={{
                          width: '100%',
                          height: 44,
                          padding: '0 10px',
                          borderRadius: 6,
                          border: `1px solid ${ENCORE.borderStrong}`,
                          backgroundColor: LAWAIH_TOKENS.bgBase,
                          color: LAWAIH_TOKENS.textPrimary,
                          fontSize: 14,
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                  </div>
                )}

                <div>
                  <div style={{ marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                    Cover artwork (optional WebP ≤ 250 KB)
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    <label
                      style={{
                        height: 44,
                        padding: '0 16px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13.5,
                        fontWeight: 700,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 8,
                        cursor: uploadingCover ? 'wait' : 'pointer',
                      }}
                    >
                      <Ionicons name="image-outline" size={17} color="#FFFFFF" />
                      <span>{uploadingCover ? 'Compressing...' : coverUrl ? 'Cover ready (change)' : 'Upload cover'}</span>
                      <input
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        onChange={handleCoverUpload}
                        style={{ display: 'none' }}
                      />
                    </label>
                    {coverUrl ? (
                      <img
                        src={coverUrl}
                        alt="Cover preview"
                        style={{ width: 44, height: 44, borderRadius: 6, objectFit: 'cover' }}
                      />
                    ) : null}
                  </div>
                </div>
              </div>

              {/* Description */}
              <div>
                <label htmlFor="upload-desc" style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                  Notes / Description (optional)
                </label>
                <textarea
                  id="upload-desc"
                  rows={3}
                  dir="auto"
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Context, edition details, or lecture date..."
                  style={{
                    width: '100%',
                    padding: 12,
                    borderRadius: 6,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    backgroundColor: LAWAIH_TOKENS.bgBase,
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 14,
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              {/* Mandatory Rights & Doctrinal Checkbox */}
              <label
                style={{
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 10,
                  padding: 14,
                  borderRadius: 8,
                  backgroundColor: LAWAIH_TOKENS.bgBase,
                  border: '1px solid rgba(255,255,255,0.1)',
                  cursor: 'pointer',
                  fontSize: 13.5,
                  lineHeight: 1.55,
                  color: ENCORE.textSecondary,
                }}
              >
                <input
                  type="checkbox"
                  checked={rightsConfirmed}
                  onChange={(e) => setRightsConfirmed(e.target.checked)}
                  style={{ marginTop: 3, width: 16, height: 16, accentColor: ENCORE.accentGreen }}
                />
                <span>
                  I hold rights to publish this work, and it contains <strong style={{ color: LAWAIH_TOKENS.textPrimary }}>no musical instruments</strong>.
                </span>
              </label>

              {/* Progress Bar */}
              {uploading ? (
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12.5, marginBottom: 6 }}>
                    <span>Uploading...</span>
                    <span style={{ fontWeight: 700 }}>{uploadProgress}%</span>
                  </div>
                  <div style={{ height: 6, borderRadius: 9999, backgroundColor: LAWAIH_TOKENS.bgCharcoal, overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${uploadProgress}%`,
                        height: '100%',
                        backgroundColor: ENCORE.accentGreen,
                        transition: 'width 180ms ease',
                      }}
                    />
                  </div>
                </div>
              ) : null}

              <div>
                <button
                  type="submit"
                  disabled={uploading || !file || !rightsConfirmed}
                  style={{
                    height: 50,
                    padding: '0 32px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: ENCORE.accentGreen,
                    color: LAWAIH_TOKENS.bgVoid,
                    fontSize: 15,
                    fontWeight: 800,
                    cursor: uploading ? 'wait' : 'pointer',
                    opacity: uploading || !file || !rightsConfirmed ? 0.55 : 1,
                  }}
                >
                  {uploading ? `Uploading (${uploadProgress}%)...` : 'Publish release'}
                </button>
              </div>
            </form>
          </div>
        ) : null}

        {/* ==================== MY CONTENT ==================== */}
        {section === 'content' ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 14 }}>
              <div>
                <h1 style={{ margin: '0 0 6px', fontSize: 32, fontWeight: 800, letterSpacing: '-0.035em' }}>
                  My Content
                </h1>
                <div style={{ fontSize: 13.5, color: ENCORE.textSecondary }}>
                  Manage your published audio and books.
                </div>
              </div>
              <button
                type="button"
                onClick={() => onNavigateCreator('/upload')}
                style={{
                  height: 42,
                  padding: '0 20px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: ENCORE.accentGreen,
                  color: LAWAIH_TOKENS.bgVoid,
                  fontSize: 13.5,
                  fontWeight: 800,
                  cursor: 'pointer',
                }}
              >
                + New upload
              </button>
            </div>

            {contentNotice ? (
              <div
                style={{
                  padding: '12px 14px',
                  borderRadius: 8,
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                  border: '1px solid rgba(255,255,255,0.14)',
                  fontSize: 13.5,
                  color: LAWAIH_TOKENS.textPrimary,
                }}
              >
                {contentNotice}
              </div>
            ) : null}

            {/* Filters + Search */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'all', label: `All (${tracks.length + books.length})` },
                    { id: 'audio', label: `Audio (${tracks.length})` },
                    { id: 'book', label: `Books (${books.length})` },
                    { id: 'pending', label: 'Pending IA Delete' },
                  ] as const
                ).map((f) => {
                  const active = contentFilter === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => setContentFilter(f.id)}
                      style={{
                        height: 36,
                        padding: '0 14px',
                        borderRadius: 9999,
                        border: 'none',
                        backgroundColor: active ? '#FFFFFF' : LAWAIH_TOKENS.bgCharcoal,
                        color: active ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                        fontSize: 13,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>

              <input
                type="search"
                value={contentQuery}
                onChange={(e) => setContentQuery(e.target.value)}
                placeholder="Filter by title..."
                style={{
                  height: 38,
                  width: isDesktop ? 260 : '100%',
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.16)',
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13.5,
                }}
              />
            </div>

            {loadingUploads ? (
              <div style={{ color: ENCORE.textSecondary, padding: '24px 0' }}>Loading releases...</div>
            ) : combinedItems.length === 0 ? (
              <div
                style={{
                  padding: '44px 20px',
                  borderRadius: 12,
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                  textAlign: 'center',
                  color: ENCORE.textSecondary,
                }}
              >
                No matching uploads found.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {combinedItems.map((item) => {
                  const key = `${item.kind}:${item.id}`;
                  const isDeleting = deletingKey === key;
                  const isConfirming = confirmDeleteKey === key;
                  return (
                    <div
                      key={key}
                      style={{
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.08)',
                        padding: 16,
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 14,
                      }}
                    >
                      <div style={{ minWidth: 220, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 800,
                              textTransform: 'uppercase',
                              color: item.kind === 'audio' ? ENCORE.accentGreen : '#93C5FD',
                            }}
                          >
                            {item.kind === 'audio' ? 'Audio' : 'Book'}
                          </span>
                          <span style={{ color: ENCORE.textSubdued }}>·</span>
                          <span
                            style={{
                              fontSize: 11,
                              fontWeight: 700,
                              color: item.status === 'live' ? ENCORE.textSecondary : ENCORE.accentWarm,
                            }}
                          >
                            {item.status}
                          </span>
                        </div>
                        <div style={{ fontSize: 15.5, fontWeight: 700, marginTop: 4 }}>{item.title}</div>
                        {item.nativeTitle ? (
                          <div dir="auto" style={{ fontSize: 14, color: ENCORE.textSecondary, marginTop: 2 }}>
                            {item.nativeTitle}
                          </div>
                        ) : null}
                        <div style={{ fontSize: 12, color: ENCORE.textSubdued, marginTop: 4 }}>
                          {item.language || 'Arabic/Urdu'} · Published {new Date(item.createdAt).toLocaleDateString()}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <a
                          href={item.href}
                          style={{
                            height: 34,
                            padding: '0 14px',
                            borderRadius: 9999,
                            border: '1px solid rgba(255,255,255,0.18)',
                            color: LAWAIH_TOKENS.textPrimary,
                            fontSize: 12.5,
                            fontWeight: 700,
                            textDecoration: 'none',
                            display: 'inline-flex',
                            alignItems: 'center',
                          }}
                        >
                          Open
                        </a>
                        <button
                          type="button"
                          onClick={() =>
                            setEditingItem({
                              kind: item.kind,
                              id: item.id,
                              title: item.title,
                              native_title: item.nativeTitle || '',
                              language: item.language || 'Urdu',
                              extra: item.extra || '',
                            })
                          }
                          style={{
                            height: 34,
                            padding: '0 14px',
                            borderRadius: 9999,
                            border: '1px solid rgba(255,255,255,0.18)',
                            background: 'transparent',
                            color: LAWAIH_TOKENS.textPrimary,
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Edit
                        </button>
                        {isConfirming ? (
                          <>
                            <button
                              type="button"
                              disabled={isDeleting}
                              onClick={() => handleDeleteItem(item.kind, item.id)}
                              style={{
                                height: 34,
                                padding: '0 14px',
                                borderRadius: 9999,
                                border: 'none',
                                backgroundColor: ENCORE.accentLive,
                                color: '#FFFFFF',
                                fontSize: 12.5,
                                fontWeight: 800,
                                cursor: isDeleting ? 'wait' : 'pointer',
                              }}
                            >
                              {isDeleting ? 'Removing...' : 'Confirm delete'}
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteKey(null)}
                              style={{
                                height: 34,
                                padding: '0 12px',
                                borderRadius: 9999,
                                border: 'none',
                                backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                                color: LAWAIH_TOKENS.textPrimary,
                                fontSize: 12.5,
                                fontWeight: 600,
                                cursor: 'pointer',
                              }}
                            >
                              Cancel
                            </button>
                          </>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteKey(key)}
                            style={{
                              height: 34,
                              padding: '0 14px',
                              borderRadius: 9999,
                              border: '1px solid rgba(233,20,41,0.5)',
                              background: 'transparent',
                              color: '#FF8A95',
                              fontSize: 12.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            Delete
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {/* Edit Metadata Modal */}
            {editingItem ? (
              <div
                role="dialog"
                aria-modal="true"
                style={{
                  position: 'fixed',
                  inset: 0,
                  zIndex: Z_INDEX.MODAL_CONTENT,
                  backgroundColor: 'rgba(15, 17, 18, 0.75)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: 16,
                }}
              >
                <form
                  onSubmit={handleSaveEdit}
                  style={{
                    width: '100%',
                    maxWidth: 480,
                    backgroundColor: ENCORE.bgCharcoal,
                    borderRadius: ENCORE.radiusPanel,
                    border: `1px solid ${ENCORE.borderSubtle}`,
                    padding: 24,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                  }}
                >
                  <div style={{ fontSize: 18, fontWeight: 800 }}>Edit release metadata</div>
                  <div>
                    <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Title</label>
                    <input
                      type="text"
                      required
                      value={editingItem.title}
                      onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                      style={{
                        width: '100%',
                        height: 42,
                        padding: '0 12px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        color: LAWAIH_TOKENS.textPrimary,
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                      Native Arabic / Urdu Title
                    </label>
                    <input
                      type="text"
                      dir="auto"
                      value={editingItem.native_title}
                      onChange={(e) => setEditingItem({ ...editingItem, native_title: e.target.value })}
                      style={{
                        width: '100%',
                        height: 42,
                        padding: '0 12px',
                        borderRadius: 6,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        backgroundColor: LAWAIH_TOKENS.bgBase,
                        color: LAWAIH_TOKENS.textPrimary,
                        boxSizing: 'border-box',
                      }}
                    />
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Language</label>
                      <select
                        value={editingItem.language}
                        onChange={(e) => setEditingItem({ ...editingItem, language: e.target.value })}
                        style={{
                          width: '100%',
                          height: 42,
                          padding: '0 10px',
                          borderRadius: 6,
                          border: `1px solid ${ENCORE.borderStrong}`,
                          backgroundColor: LAWAIH_TOKENS.bgBase,
                          color: LAWAIH_TOKENS.textPrimary,
                        }}
                      >
                        {LANGUAGES.map((l) => (
                          <option key={l} value={l}>
                            {l}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 13, fontWeight: 700, marginBottom: 6 }}>
                        {editingItem.kind === 'audio' ? 'Collection / Series' : 'Publisher'}
                      </label>
                      <input
                        type="text"
                        value={editingItem.extra}
                        onChange={(e) => setEditingItem({ ...editingItem, extra: e.target.value })}
                        style={{
                          width: '100%',
                          height: 42,
                          padding: '0 12px',
                          borderRadius: 6,
                          border: `1px solid ${ENCORE.borderStrong}`,
                          backgroundColor: LAWAIH_TOKENS.bgBase,
                          color: LAWAIH_TOKENS.textPrimary,
                          boxSizing: 'border-box',
                        }}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, paddingTop: 8 }}>
                    <button
                      type="button"
                      onClick={() => setEditingItem(null)}
                      style={{
                        height: 40,
                        padding: '0 18px',
                        borderRadius: 9999,
                        border: `1px solid ${ENCORE.borderStrong}`,
                        background: 'transparent',
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      disabled={savingEdit}
                      style={{
                        height: 40,
                        padding: '0 22px',
                        borderRadius: 9999,
                        border: 'none',
                        backgroundColor: ENCORE.accentGreen,
                        color: LAWAIH_TOKENS.bgVoid,
                        fontSize: 13.5,
                        fontWeight: 800,
                        cursor: savingEdit ? 'wait' : 'pointer',
                      }}
                    >
                      {savingEdit ? 'Saving...' : 'Save changes'}
                    </button>
                  </div>
                </form>
              </div>
            ) : null}
          </div>
        ) : null}

        {/* ==================== PROFILE SETTINGS ==================== */}
        {section === 'profile' ? (
          <div style={{ maxWidth: 680 }}>
            <h1 style={{ margin: '0 0 20px', fontSize: 32, fontWeight: 800, letterSpacing: '-0.035em' }}>
              Public Profile
            </h1>

            {/* Shareable Permanent URL */}
            <div
              style={{
                marginBottom: 22,
                padding: 16,
                borderRadius: 10,
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                border: '1px solid rgba(255,255,255,0.08)',
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 12,
              }}
            >
              <div>
                <div style={{ fontSize: 12, color: ENCORE.textSubdued, fontWeight: 700, textTransform: 'uppercase' }}>
                  Permanent Scholar URL
                </div>
                <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 4 }}>
                  https://taffarus.com/scholar/{profile.slug || 'unclaimed'}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard?.writeText(`https://taffarus.com/scholar/${profile.slug || ''}`);
                    setCopiedUrl(true);
                    window.setTimeout(() => setCopiedUrl(false), 1800);
                  }}
                  style={{
                    height: 36,
                    padding: '0 14px',
                    borderRadius: 9999,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    background: 'transparent',
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  {copiedUrl ? 'Copied' : 'Copy URL'}
                </button>
                <a
                  href={publicProfileHref}
                  style={{
                    height: 36,
                    padding: '0 14px',
                    borderRadius: 9999,
                    backgroundColor: '#FFFFFF',
                    color: LAWAIH_TOKENS.bgVoid,
                    fontSize: 13,
                    fontWeight: 700,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  Open
                </a>
              </div>
            </div>

            {profileMessage ? (
              <div
                style={{
                  marginBottom: 16,
                  padding: '12px 14px',
                  borderRadius: 8,
                  backgroundColor: 'rgba(52, 136, 136,0.12)',
                  border: '1px solid rgba(52, 136, 136,0.4)',
                  fontSize: 13.5,
                  color: '#E8F7EE',
                }}
              >
                {profileMessage}
              </div>
            ) : null}

            <form
              onSubmit={handleProfileSave}
              style={{
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                borderRadius: 12,
                border: '1px solid rgba(255,255,255,0.08)',
                padding: 24,
                display: 'flex',
                flexDirection: 'column',
                gap: 18,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
                <div
                  style={{
                    width: 80,
                    height: 80,
                    borderRadius: 9999,
                    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {editAvatar ? (
                    <img src={editAvatar} alt="Avatar" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                  ) : (
                    <Ionicons name="person" size={30} color={ENCORE.textSubdued} />
                  )}
                </div>
                <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                  <label
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <span>Update portrait</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleProfileImage('creator-avatars', e)}
                      style={{ display: 'none' }}
                    />
                  </label>
                  <label
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      fontWeight: 700,
                      display: 'inline-flex',
                      alignItems: 'center',
                      cursor: 'pointer',
                    }}
                  >
                    <span>Update banner</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleProfileImage('creator-banners', e)}
                      style={{ display: 'none' }}
                    />
                  </label>
                </div>
              </div>

              {editBanner ? (
                <div style={{ height: 90, borderRadius: 8, overflow: 'hidden', backgroundColor: LAWAIH_TOKENS.bgBase }}>
                  <img src={editBanner} alt="Banner" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                </div>
              ) : null}

              <div>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                  Display name
                </label>
                <input
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  dir="auto"
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  style={{
                    width: '100%',
                    height: 44,
                    padding: '0 12px',
                    borderRadius: 6,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    backgroundColor: LAWAIH_TOKENS.bgBase,
                    color: LAWAIH_TOKENS.textPrimary,
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                  Creator role
                </label>
                <select
                  value={editRole}
                  onChange={(e) => setEditRole(e.target.value as CreatorType)}
                  style={{
                    width: '100%',
                    height: 44,
                    padding: '0 12px',
                    borderRadius: 6,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    backgroundColor: LAWAIH_TOKENS.bgBase,
                    color: LAWAIH_TOKENS.textPrimary,
                  }}
                >
                  {CREATOR_TYPES.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label style={{ display: 'block', marginBottom: 6, fontSize: 13.5, fontWeight: 700 }}>
                  Biography ({editBio.length}/500)
                </label>
                <textarea
                  rows={4}
                  maxLength={500}
                  dir="auto"
                  value={editBio}
                  onChange={(e) => setEditBio(e.target.value)}
                  style={{
                    width: '100%',
                    padding: 12,
                    borderRadius: 6,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    backgroundColor: LAWAIH_TOKENS.bgBase,
                    color: LAWAIH_TOKENS.textPrimary,
                    lineHeight: 1.65,
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <button
                  type="submit"
                  disabled={savingProfile}
                  style={{
                    height: 46,
                    padding: '0 28px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: ENCORE.accentGreen,
                    color: LAWAIH_TOKENS.bgVoid,
                    fontSize: 14.5,
                    fontWeight: 800,
                    cursor: savingProfile ? 'wait' : 'pointer',
                  }}
                >
                  {savingProfile ? 'Saving...' : 'Save profile changes'}
                </button>
              </div>
            </form>
          </div>
        ) : null}
      </main>

      {/* Mobile Bottom Nav */}
      {!isDesktop ? (
        <nav
          aria-label="Studio navigation"
          style={{
            position: 'fixed',
            bottom: 0,
            left: 0,
            right: 0,
            height: 62,
            backgroundColor: ENCORE.bgVoid,
            borderTop: `1px solid ${ENCORE.borderSubtle}`,
            display: 'grid',
            gridTemplateColumns: 'repeat(4, 1fr)',
            zIndex: Z_INDEX.PLAYER_BAR,
          }}
        >
          {navItems.map((item) => {
            const active = section === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigateCreator(item.path)}
                style={{
                  background: 'transparent',
                  border: 'none',
                  color: active ? ENCORE.accentGreen : ENCORE.textSecondary,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 3,
                  fontSize: 11,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                <Ionicons name={item.icon} size={20} color="currentColor" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      ) : null}
      <ImageCropModal
        visible={Boolean(cropState)}
        file={cropState?.file ?? null}
        aspect={cropState?.bucket === 'creator-banners' ? 4 : 1}
        shape={cropState?.bucket === 'creator-banners' ? 'rect' : 'circle'}
        outputWidth={cropState?.bucket === 'creator-banners' ? 1600 : 512}
        outputHeight={cropState?.bucket === 'creator-banners' ? 400 : 512}
        title={cropState?.bucket === 'creator-banners' ? 'Adjust Cover Banner' : 'Adjust Profile Photo'}
        onCancel={() => setCropState(null)}
        onConfirm={handleCropConfirmed}
      />
    </div>
  );
};
