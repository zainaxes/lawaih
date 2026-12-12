import React, { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import Ionicons from '@expo/vector-icons/Ionicons';
import { creatorSupabase, uploadCreatorImageAsset } from '../services/creatorService';
import {
  cancelPendingNativeOAuth,
  signInWithGooglePlatform,
} from '../platform/authAdapter';
import { getApiOrigin } from '../platform/detect';
import { ImageCropModal } from '../components/ImageCropModal';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface ProfilePageProps {
  onNavigate: (path: string) => void;
}

interface MyUploadItem {
  id: string;
  title: string;
  category_slug: string;
  cover_url: string | null;
  duration_sec: number;
  media_type: 'audio' | 'video';
  clip_source: 'virtual_extract' | 'native_clip';
  moderation_status: 'scanning' | 'published' | 'rejected' | 'under_review';
  moderation_reason: string | null;
  hot_play_count: number;
  created_at: string;
}

const CATEGORIES = [
  { slug: 'quran', label: 'Quran Tilawat' },
  { slug: 'naat', label: 'Naat Sharif' },
  { slug: 'bayans', label: 'Bayans & Lectures' },
  { slug: 'dua', label: 'Dua & Azkar' },
  { slug: 'nasheeds', label: 'Nasheeds' },
];

async function compressAvatarImage(file: File): Promise<Blob> {
  if (typeof document === 'undefined') return file;
  const imgUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = imgUrl;
    });
    const maxDim = 512;
    const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
    const w = Math.max(1, Math.round((img.width || maxDim) * scale));
    const h = Math.max(1, Math.round((img.height || maxDim) * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/webp', 0.86)
    );
    if (blob && blob.size <= 2 * 1024 * 1024) return blob;
    const jpgBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/jpeg', 0.82)
    );
    return jpgBlob || file;
  } finally {
    URL.revokeObjectURL(imgUrl);
  }
}

export const ProfilePage: React.FC<ProfilePageProps> = ({ onNavigate }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [waitingGoogle, setWaitingGoogle] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [emailInput, setEmailInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');

  const [activeTab, setActiveTab] = useState<'uploads' | 'profile'>('uploads');
  const [displayName, setDisplayName] = useState('');
  const [slug, setSlug] = useState('');
  const [bio, setBio] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(null);
  const [slugAvailable, setSlugAvailable] = useState<boolean | null>(null);
  const [savingProfile, setSavingProfile] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [cropState, setCropState] = useState<{
    target: 'avatar' | 'banner';
    file: File;
  } | null>(null);

  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [uploads, setUploads] = useState<MyUploadItem[]>([]);
  const [loadingUploads, setLoadingUploads] = useState(false);
  const [editingItem, setEditingItem] = useState<MyUploadItem | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState('naat');
  const [deleteTarget, setDeleteTarget] = useState<MyUploadItem | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    window.setTimeout(() => setToastMsg((cur) => (cur === msg ? null : cur)), 3200);
  }, []);

  const loadProfileAndUploads = useCallback(async (sess: Session) => {
    const uid = sess.user.id;
    const { data: prof } = await creatorSupabase
      .from('creator_profiles')
      .select('display_name,slug,bio,avatar_url,banner_url')
      .eq('id', uid)
      .maybeSingle();

    if (prof) {
      setDisplayName(prof.display_name || '');
      setSlug(prof.slug || '');
      setBio(prof.bio || '');
      setAvatarUrl(prof.avatar_url || null);
      setBannerUrl(prof.banner_url || null);
    } else {
      const metaName =
        sess.user.user_metadata?.full_name ||
        sess.user.user_metadata?.name ||
        sess.user.email?.split('@')[0] ||
        '';
      setDisplayName(metaName);
      setAvatarUrl(sess.user.user_metadata?.avatar_url || null);
      setBannerUrl(null);
    }

    setLoadingUploads(true);
    try {
      const res = await fetch(`${getApiOrigin()}/api/uploads/mine`, {
        headers: { Authorization: `Bearer ${sess.access_token}` },
      });
      const json = await res.json();
      if (json?.ok && Array.isArray(json.data?.items)) {
        setUploads(json.data.items);
      }
    } catch {
      // ignore network error
    } finally {
      setLoadingUploads(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;
    creatorSupabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setLoadingAuth(false);
      if (data.session) loadProfileAndUploads(data.session);
    });
    const { data: sub } = creatorSupabase.auth.onAuthStateChange((_ev, nextSession) => {
      if (!mounted) return;
      setSession(nextSession);
      setWaitingGoogle(false);
      if (nextSession) loadProfileAndUploads(nextSession);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfileAndUploads]);

  // Live Realtime + polling updates for scanning items
  useEffect(() => {
    if (!session) return;
    const channel = creatorSupabase
      .channel(`profile-uploads-${session.user.id}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'tracks',
          filter: `uploaded_by=eq.${session.user.id}`,
        },
        () => {
          loadProfileAndUploads(session);
        }
      )
      .subscribe();

    const hasScanning = uploads.some((u) => u.moderation_status === 'scanning');
    const poll = hasScanning
      ? window.setInterval(() => loadProfileAndUploads(session), 6000)
      : null;

    return () => {
      creatorSupabase.removeChannel(channel);
      if (poll) window.clearInterval(poll);
    };
  }, [session, uploads, loadProfileAndUploads]);

  // Live slug availability check
  useEffect(() => {
    if (!session || !slug.trim() || slug.trim().length < 3) {
      setSlugAvailable(null);
      return;
    }
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(
          `${getApiOrigin()}/api/profile/handle-check?slug=${encodeURIComponent(slug.trim())}`,
          { headers: { Authorization: `Bearer ${session.access_token}` } }
        );
        const json = await res.json();
        if (json?.ok) setSlugAvailable(Boolean(json.data?.available));
      } catch {
        setSlugAvailable(null);
      }
    }, 350);
    return () => window.clearTimeout(timer);
  }, [slug, session]);

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    const res = await signInWithGooglePlatform(
      creatorSupabase,
      `${window.location.origin}/profile`,
      { onWaitingChange: setWaitingGoogle }
    );
    if (res.error) setAuthError(res.error);
  };

  const handlePasswordSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    const { error } = await creatorSupabase.auth.signInWithPassword({
      email: emailInput.trim(),
      password: passwordInput,
    });
    if (error) setAuthError(error.message);
  };

  const handleAvatarChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !session) return;
    setCropState({ target: 'avatar', file });
  };

  const handleBannerChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !session) return;
    setCropState({ target: 'banner', file });
  };

  const handleCropConfirmed = async (croppedFile: File) => {
    const activeCrop = cropState;
    setCropState(null);
    if (!activeCrop || !session) return;

    if (activeCrop.target === 'avatar') {
      setUploadingAvatar(true);
      try {
        const compressed = await compressAvatarImage(croppedFile);
        const form = new FormData();
        form.append('file', compressed, 'avatar.webp');
        const res = await fetch(`${getApiOrigin()}/api/profile/avatar`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${session.access_token}` },
          body: form,
        });
        const json = await res.json().catch(() => null);
        if (res.ok && json?.ok && json.data?.avatar_url) {
          setAvatarUrl(json.data.avatar_url);
          showToast('Profile photo updated');
        } else {
          // Fallback to direct Supabase storage bucket upload
          const fallback = await uploadCreatorImageAsset(
            session.user.id,
            'creator-avatars',
            croppedFile
          );
          if (fallback.publicUrl) {
            await creatorSupabase
              .from('creator_profiles')
              .update({ avatar_url: fallback.publicUrl, updated_at: new Date().toISOString() })
              .eq('id', session.user.id);
            setAvatarUrl(fallback.publicUrl);
            showToast('Profile photo updated');
          } else {
            showToast(json?.error || fallback.error || 'Avatar upload failed');
          }
        }
      } catch {
        showToast('Avatar upload failed');
      } finally {
        setUploadingAvatar(false);
      }
      return;
    }

    setUploadingBanner(true);
    try {
      const uploaded = await uploadCreatorImageAsset(
        session.user.id,
        'creator-banners',
        croppedFile
      );
      if (uploaded.error || !uploaded.publicUrl) {
        showToast(uploaded.error || 'Banner upload failed');
        return;
      }
      const { error } = await creatorSupabase
        .from('creator_profiles')
        .update({ banner_url: uploaded.publicUrl, updated_at: new Date().toISOString() })
        .eq('id', session.user.id);
      if (error) {
        showToast(error.message);
      } else {
        setBannerUrl(uploaded.publicUrl);
        showToast('Cover banner updated');
      }
    } catch {
      showToast('Banner upload failed');
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!session) return;
    setSavingProfile(true);
    try {
      const cleanSlug = slug
        .toLowerCase()
        .replace(/[^a-z0-9-_]+/g, '-')
        .replace(/^-+|-+$/g, '');
      const { error } = await creatorSupabase
        .from('creator_profiles')
        .update({
          display_name: displayName.trim(),
          slug: cleanSlug || undefined,
          bio: bio.trim(),
          updated_at: new Date().toISOString(),
        })
        .eq('id', session.user.id);
      if (error) showToast(error.message);
      else showToast('Profile saved');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleSetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPassword || newPassword.length < 8) {
      showToast('Password must be at least 8 characters');
      return;
    }
    setSavingPassword(true);
    try {
      const { error } = await creatorSupabase.auth.updateUser({ password: newPassword });
      if (error) showToast(error.message);
      else {
        setNewPassword('');
        showToast('Password updated for email sign-in');
      }
    } finally {
      setSavingPassword(false);
    }
  };

  const handleSaveEditUpload = async () => {
    if (!session || !editingItem) return;
    const res = await fetch(`${getApiOrigin()}/api/uploads/${encodeURIComponent(editingItem.id)}`, {
      method: 'PATCH',
      headers: {
        Authorization: `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ title: editTitle.trim(), category_slug: editCategory }),
    });
    const json = await res.json();
    if (json?.ok) {
      setEditingItem(null);
      showToast('Upload updated');
      loadProfileAndUploads(session);
    } else {
      showToast(json?.error || 'Could not update upload');
    }
  };

  const handleConfirmDelete = async () => {
    if (!session || !deleteTarget) return;
    const res = await fetch(`${getApiOrigin()}/api/uploads/${encodeURIComponent(deleteTarget.id)}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${session.access_token}` },
    });
    const json = await res.json();
    if (json?.ok) {
      setDeleteTarget(null);
      setUploads((prev) => prev.filter((x) => x.id !== deleteTarget.id));
      showToast('Upload deleted');
    } else {
      showToast(json?.error || 'Delete failed');
    }
  };

  const renderStatusPill = (status: MyUploadItem['moderation_status']) => {
    if (status === 'published') {
      return (
        <span
          style={{
            padding: '3px 10px',
            borderRadius: 9999,
            fontSize: 11,
            fontWeight: 700,
            backgroundColor: 'rgba(52, 136, 136, 0.2)',
            color: '#6FB3B3',
            border: '1px solid rgba(52, 136, 136, 0.45)',
          }}
        >
          Live
        </span>
      );
    }
    if (status === 'rejected') {
      return (
        <span
          style={{
            padding: '3px 10px',
            borderRadius: 9999,
            fontSize: 11,
            fontWeight: 700,
            backgroundColor: 'rgba(220, 38, 38, 0.16)',
            color: '#FCA5A5',
            border: '1px solid rgba(220, 38, 38, 0.4)',
          }}
        >
          Rejected
        </span>
      );
    }
    if (status === 'under_review') {
      return (
        <span
          style={{
            padding: '3px 10px',
            borderRadius: 9999,
            fontSize: 11,
            fontWeight: 700,
            backgroundColor: 'rgba(142, 150, 150, 0.16)',
            color: '#8E9696',
            border: '1px solid rgba(142, 150, 150, 0.35)',
          }}
        >
          Under Review
        </span>
      );
    }
    return (
      <span
        style={{
          padding: '3px 10px',
          borderRadius: 9999,
          fontSize: 11,
          fontWeight: 700,
          backgroundColor: 'rgba(245, 158, 11, 0.16)',
          color: '#FCD34D',
          border: '1px solid rgba(245, 158, 11, 0.35)',
        }}
      >
        Checking
      </span>
    );
  };

  if (loadingAuth) {
    return (
      <div style={{ minHeight: '100%', backgroundColor: '#0A0B0C', color: '#8E9696', padding: 32 }}>
        Loading profile...
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: '100%',
        backgroundColor: LAWAIH_TOKENS.bgVoid,
        color: '#E5E5E7',
        padding: '28px 18px 120px',
      }}
    >
      <div style={{ maxWidth: 820, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
        {!session ? (
          <div
            style={{
              backgroundColor: '#141416',
              border: '1px solid rgba(255,255,255,0.08)',
              borderRadius: 16,
              padding: '28px 24px',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
              maxWidth: 460,
              margin: '24px auto',
              width: '100%',
            }}
          >
            <h1 style={{ margin: 0, fontSize: 24, fontWeight: 800, color: '#FFFFFF' }}>
              Studio & Profile
            </h1>
            <p style={{ margin: 0, fontSize: 14, color: '#8E9696', lineHeight: 1.55 }}>
              Sign in to manage your profile and uploads.
            </p>

            {authError ? (
              <div
                style={{
                  backgroundColor: 'rgba(220,38,38,0.14)',
                  border: '1px solid rgba(220,38,38,0.4)',
                  color: '#FCA5A5',
                  padding: '10px 12px',
                  borderRadius: 10,
                  fontSize: 13,
                }}
              >
                {authError}
              </div>
            ) : null}

            <button
              type="button"
              onClick={handleGoogleSignIn}
              style={{
                height: 46,
                borderRadius: 9999,
                border: 'none',
                backgroundColor: '#348888',
                color: '#FFFFFF',
                fontSize: 14,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 10,
              }}
            >
              <Ionicons name="logo-google" size={18} color="#FFFFFF" />
              <span>Continue with Google</span>
            </button>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#8E9696', fontSize: 12 }}>
              <div style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.08)' }} />
              <span>or email & password</span>
              <div style={{ flex: 1, height: 1, backgroundColor: 'rgba(255,255,255,0.08)' }} />
            </div>

            <form onSubmit={handlePasswordSignIn} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                type="email"
                placeholder="Email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                required
                style={{
                  height: 42,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.12)',
                  backgroundColor: '#1C1D20',
                  color: '#FFFFFF',
                  padding: '0 12px',
                  fontSize: 14,
                }}
              />
              <input
                type="password"
                placeholder="Password"
                value={passwordInput}
                onChange={(e) => setPasswordInput(e.target.value)}
                required
                style={{
                  height: 42,
                  borderRadius: 10,
                  border: '1px solid rgba(255,255,255,0.12)',
                  backgroundColor: '#1C1D20',
                  color: '#FFFFFF',
                  padding: '0 12px',
                  fontSize: 14,
                }}
              />
              <button
                type="submit"
                style={{
                  height: 42,
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.16)',
                  backgroundColor: '#1C1D20',
                  color: '#E5E5E7',
                  fontSize: 13.5,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Sign In with Password
              </button>
            </form>
          </div>
        ) : (
          <>
            <header
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 14,
                backgroundColor: '#141416',
                border: '1px solid rgba(255,255,255,0.08)',
                borderRadius: 16,
                padding: '18px 20px',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                <img
                  src={avatarUrl || '/logo-mark.png'}
                  alt={displayName || 'Profile'}
                  style={{
                    width: 56,
                    height: 56,
                    borderRadius: '50%',
                    objectFit: 'cover',
                    border: '2px solid rgba(52,136,136,0.5)',
                  }}
                />
                <div>
                  <h1 style={{ margin: 0, fontSize: 20, fontWeight: 800, color: '#FFFFFF' }}>
                    {displayName || 'Taffarus Creator'}
                  </h1>
                  <div style={{ fontSize: 13, color: '#8E9696' }}>
                    {slug ? `@${slug}` : session.user.email}
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  onClick={() => onNavigate('/upload')}
                  style={{
                    height: 38,
                    padding: '0 16px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: '#348888',
                    color: '#FFFFFF',
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Ionicons name="cloud-upload-outline" size={16} color="#FFFFFF" />
                  <span>Upload Audio / Clip</span>
                </button>
                <button
                  type="button"
                  onClick={() => creatorSupabase.auth.signOut()}
                  style={{
                    height: 38,
                    padding: '0 14px',
                    borderRadius: 9999,
                    border: '1px solid rgba(255,255,255,0.14)',
                    backgroundColor: '#1C1D20',
                    color: '#E5E5E7',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Sign Out
                </button>
              </div>
            </header>

            <div style={{ display: 'flex', gap: 8 }}>
              {(['uploads', 'profile'] as const).map((tab) => {
                const selected = activeTab === tab;
                return (
                  <button
                    key={tab}
                    type="button"
                    onClick={() => setActiveTab(tab)}
                    style={{
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: selected
                        ? '1px solid rgba(52,136,136,0.85)'
                        : '1px solid rgba(255,255,255,0.1)',
                      backgroundColor: selected ? 'rgba(52,136,136,0.22)' : '#141416',
                      color: selected ? '#FFFFFF' : '#8E9696',
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {tab === 'uploads' ? `My Uploads (${uploads.length})` : 'Profile & Password'}
                  </button>
                );
              })}
            </div>

            {activeTab === 'uploads' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                {loadingUploads ? (
                  <div style={{ color: '#8E9696', padding: 20 }}>Loading your uploads...</div>
                ) : uploads.length === 0 ? (
                  <div
                    style={{
                      backgroundColor: '#141416',
                      border: '1px solid rgba(255,255,255,0.08)',
                      borderRadius: 14,
                      padding: 28,
                      textAlign: 'center',
                      color: '#8E9696',
                    }}
                  >
                    No uploads yet. Share a clean Quran recitation, Naat, Bayan, or short Clip.
                  </div>
                ) : (
                  uploads.map((item) => (
                    <div
                      key={item.id}
                      style={{
                        backgroundColor: '#141416',
                        border: '1px solid rgba(255,255,255,0.08)',
                        borderRadius: 14,
                        padding: '14px 16px',
                        display: 'flex',
                        flexWrap: 'wrap',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                    >
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, flex: 1, minWidth: 220 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 15, fontWeight: 700, color: '#FFFFFF' }}>
                            {item.title}
                          </span>
                          {renderStatusPill(item.moderation_status)}
                          <span style={{ fontSize: 11, color: '#8E9696' }}>
                            {item.clip_source === 'native_clip' ? 'Short Clip' : 'Audio'} ·{' '}
                            {item.hot_play_count || 0} plays
                          </span>
                        </div>
                        {item.moderation_status === 'rejected' && item.moderation_reason ? (
                          <div style={{ fontSize: 12, color: '#FCA5A5' }}>
                            Reason: {item.moderation_reason}
                          </div>
                        ) : null}
                      </div>

                      <div style={{ display: 'flex', gap: 8 }}>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingItem(item);
                            setEditTitle(item.title);
                            setEditCategory(item.category_slug || 'naat');
                          }}
                          style={{
                            height: 32,
                            padding: '0 12px',
                            borderRadius: 8,
                            border: '1px solid rgba(255,255,255,0.12)',
                            backgroundColor: '#1C1D20',
                            color: '#E5E5E7',
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(item)}
                          style={{
                            height: 32,
                            padding: '0 12px',
                            borderRadius: 8,
                            border: '1px solid rgba(220,38,38,0.35)',
                            backgroundColor: 'rgba(220,38,38,0.12)',
                            color: '#FCA5A5',
                            fontSize: 12,
                            fontWeight: 600,
                            cursor: 'pointer',
                          }}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
                <form
                  onSubmit={handleSaveProfile}
                  style={{
                    backgroundColor: '#141416',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 16,
                    padding: 20,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                  }}
                >
                  <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#FFFFFF' }}>
                    Public Profile
                  </h2>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
                    <img
                      src={avatarUrl || '/logo-mark.png'}
                      alt={displayName || 'Profile'}
                      style={{
                        width: 64,
                        height: 64,
                        borderRadius: '50%',
                        objectFit: 'cover',
                        border: '1px solid rgba(255,255,255,0.14)',
                        backgroundColor: '#1C1D20',
                      }}
                    />
                    <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                      <label
                        style={{
                          height: 36,
                          padding: '0 14px',
                          borderRadius: 9999,
                          border: '1px solid rgba(255,255,255,0.18)',
                          color: '#FFFFFF',
                          fontSize: 12.5,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          cursor: uploadingAvatar ? 'wait' : 'pointer',
                          opacity: uploadingAvatar ? 0.65 : 1,
                        }}
                      >
                        <span>{uploadingAvatar ? 'Uploading...' : 'Profile Photo'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={uploadingAvatar}
                          onChange={handleAvatarChange}
                          style={{ display: 'none' }}
                        />
                      </label>
                      <label
                        style={{
                          height: 36,
                          padding: '0 14px',
                          borderRadius: 9999,
                          border: '1px solid rgba(255,255,255,0.18)',
                          color: '#FFFFFF',
                          fontSize: 12.5,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          cursor: uploadingBanner ? 'wait' : 'pointer',
                          opacity: uploadingBanner ? 0.65 : 1,
                        }}
                      >
                        <span>{uploadingBanner ? 'Uploading...' : 'Cover Banner'}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp"
                          disabled={uploadingBanner}
                          onChange={handleBannerChange}
                          style={{ display: 'none' }}
                        />
                      </label>
                    </div>
                  </div>
                  <div style={{ fontSize: 12, color: '#8E9696' }}>
                    JPG, PNG, or WebP · Max 2 MB
                  </div>
                  {bannerUrl ? (
                    <div
                      style={{
                        width: '100%',
                        aspectRatio: '4 / 1',
                        borderRadius: 10,
                        overflow: 'hidden',
                        backgroundColor: '#1C1D20',
                        border: '1px solid rgba(255,255,255,0.08)',
                      }}
                    >
                      <img
                        src={bannerUrl}
                        alt="Cover banner"
                        style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                      />
                    </div>
                  ) : null}

                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: '#8E9696' }}>
                    <span>Display Name</span>
                    <input
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      required
                      style={{
                        height: 40,
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: '#1C1D20',
                        color: '#FFFFFF',
                        padding: '0 12px',
                      }}
                    />
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: '#8E9696' }}>
                    <span>
                      Handle / Slug{' '}
                      {slugAvailable === true ? (
                        <strong style={{ color: '#6FB3B3' }}>· Available</strong>
                      ) : slugAvailable === false ? (
                        <strong style={{ color: '#FCA5A5' }}>· Already taken</strong>
                      ) : null}
                    </span>
                    <input
                      type="text"
                      value={slug}
                      onChange={(e) => setSlug(e.target.value)}
                      style={{
                        height: 40,
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: '#1C1D20',
                        color: '#FFFFFF',
                        padding: '0 12px',
                      }}
                    />
                  </label>

                  <label style={{ display: 'flex', flexDirection: 'column', gap: 6, fontSize: 12.5, color: '#8E9696' }}>
                    <span>Bio</span>
                    <textarea
                      rows={3}
                      value={bio}
                      onChange={(e) => setBio(e.target.value)}
                      style={{
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: '#1C1D20',
                        color: '#FFFFFF',
                        padding: 12,
                        resize: 'vertical',
                      }}
                    />
                  </label>

                  <button
                    type="submit"
                    disabled={savingProfile || slugAvailable === false}
                    style={{
                      alignSelf: 'flex-start',
                      height: 40,
                      padding: '0 20px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: '#348888',
                      color: '#FFFFFF',
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    {savingProfile ? 'Saving...' : 'Save Profile'}
                  </button>
                </form>

                <form
                  onSubmit={handleSetPassword}
                  style={{
                    backgroundColor: '#141416',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 16,
                    padding: 20,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                  }}
                >
                  <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#FFFFFF' }}>
                    Email Password
                  </h2>
                  <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                    <input
                      type="password"
                      placeholder="New password (min 8 chars)"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                      style={{
                        flex: 1,
                        minWidth: 220,
                        height: 40,
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.12)',
                        backgroundColor: '#1C1D20',
                        color: '#FFFFFF',
                        padding: '0 12px',
                      }}
                    />
                    <button
                      type="submit"
                      disabled={savingPassword}
                      style={{
                        height: 40,
                        padding: '0 18px',
                        borderRadius: 9999,
                        border: '1px solid rgba(255,255,255,0.16)',
                        backgroundColor: '#1C1D20',
                        color: '#FFFFFF',
                        fontSize: 13,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      {savingPassword ? 'Updating...' : 'Set Password'}
                    </button>
                  </div>
                </form>
              </div>
            )}
          </>
        )}
      </div>

      <ImageCropModal
        visible={Boolean(cropState)}
        file={cropState?.file ?? null}
        aspect={cropState?.target === 'banner' ? 4 : 1}
        shape={cropState?.target === 'banner' ? 'rect' : 'circle'}
        outputWidth={cropState?.target === 'banner' ? 1600 : 512}
        outputHeight={cropState?.target === 'banner' ? 400 : 512}
        title={cropState?.target === 'banner' ? 'Adjust Cover Banner' : 'Adjust Profile Photo'}
        onCancel={() => setCropState(null)}
        onConfirm={handleCropConfirmed}
      />

      {/* Waiting for Google Sign-In Modal */}
      {waitingGoogle ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(10,11,12,0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 9999,
          }}
        >
          <div
            style={{
              backgroundColor: '#141416',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: 16,
              padding: 24,
              maxWidth: 360,
              width: '100%',
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#FFFFFF' }}>
              Waiting for Google Sign-In…
            </h3>
            <p style={{ margin: 0, fontSize: 13, color: '#8E9696' }}>
              Complete sign-in in the browser tab to return automatically.
            </p>
            <button
              type="button"
              onClick={() => cancelPendingNativeOAuth({ onWaitingChange: setWaitingGoogle })}
              style={{
                height: 40,
                borderRadius: 9999,
                border: '1px solid rgba(255,255,255,0.16)',
                backgroundColor: '#1C1D20',
                color: '#E5E5E7',
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {/* Edit Modal */}
      {editingItem ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(10,11,12,0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 9999,
          }}
        >
          <div
            style={{
              backgroundColor: '#141416',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: 16,
              padding: 22,
              maxWidth: 420,
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#FFFFFF' }}>Edit Upload</h3>
            <input
              type="text"
              value={editTitle}
              onChange={(e) => setEditTitle(e.target.value)}
              style={{
                height: 40,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.12)',
                backgroundColor: '#1C1D20',
                color: '#FFFFFF',
                padding: '0 12px',
              }}
            />
            <select
              value={editCategory}
              onChange={(e) => setEditCategory(e.target.value)}
              style={{
                height: 40,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.12)',
                backgroundColor: '#1C1D20',
                color: '#FFFFFF',
                padding: '0 10px',
              }}
            >
              {CATEGORIES.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.label}
                </option>
              ))}
            </select>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                style={{
                  height: 36,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.14)',
                  backgroundColor: '#1C1D20',
                  color: '#E5E5E7',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleSaveEditUpload}
                style={{
                  height: 36,
                  padding: '0 16px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: '#348888',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Dull-black Delete Confirmation Dialog */}
      {deleteTarget ? (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            backgroundColor: 'rgba(10,11,12,0.82)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: 20,
            zIndex: 9999,
          }}
        >
          <div
            style={{
              backgroundColor: '#141416',
              border: '1px solid rgba(255,255,255,0.12)',
              borderRadius: 16,
              padding: 22,
              maxWidth: 400,
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#FFFFFF' }}>
              Delete Upload?
            </h3>
            <p style={{ margin: 0, fontSize: 13.5, color: '#8E9696' }}>
              Permanently remove "{deleteTarget.title}" from Taffarus and storage?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                style={{
                  height: 36,
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.14)',
                  backgroundColor: '#1C1D20',
                  color: '#E5E5E7',
                  cursor: 'pointer',
                }}
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                style={{
                  height: 36,
                  padding: '0 16px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: '#DC2626',
                  color: '#FFFFFF',
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {toastMsg ? (
        <div
          style={{
            position: 'fixed',
            bottom: 92,
            left: '50%',
            transform: 'translateX(-50%)',
            backgroundColor: '#1C1D20',
            border: '1px solid rgba(52,136,136,0.55)',
            color: '#FFFFFF',
            padding: '10px 18px',
            borderRadius: 9999,
            fontSize: 13,
            fontWeight: 600,
            zIndex: 10000,
          }}
        >
          {toastMsg}
        </div>
      ) : null}
    </div>
  );
};
