import React, { useEffect, useState } from 'react';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE } from '../../constants/encoreTheme';
import { LawaihMarkSvg } from '../../components/encore/GlobalTopBar';
import {
  CREATOR_TYPES,
  CreatorProfile,
  CreatorType,
  checkSlugAvailability,
  sanitizeSlugInput,
  signOutCreator,
  updateCreatorProfile,
  uploadCreatorImageAsset,
} from '../../services/creatorService';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface CreatorOnboardingScreenProps {
  profile: CreatorProfile;
  onCompleted: (updated: CreatorProfile) => void;
  onSignedOut: () => void;
}

export const CreatorOnboardingScreen: React.FC<CreatorOnboardingScreenProps> = ({
  profile,
  onCompleted,
  onSignedOut,
}) => {
  const [displayName, setDisplayName] = useState(profile.display_name || '');
  const [slug, setSlug] = useState(profile.slug || sanitizeSlugInput(profile.display_name || ''));
  const [slugManuallyEdited, setSlugManuallyEdited] = useState(Boolean(profile.slug));
  const [creatorType, setCreatorType] = useState<CreatorType>(
    profile.creator_type || 'Qari / Reciter'
  );
  const [bio, setBio] = useState(profile.bio || '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(profile.avatar_url || null);
  const [bannerUrl, setBannerUrl] = useState<string | null>(profile.banner_url || null);

  const [slugStatus, setSlugStatus] = useState<{
    checking: boolean;
    available: boolean | null;
    reason?: string;
  }>({ checking: false, available: null });

  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!slugManuallyEdited && displayName.trim()) {
      setSlug(sanitizeSlugInput(displayName));
    }
  }, [displayName, slugManuallyEdited]);

  useEffect(() => {
    const clean = sanitizeSlugInput(slug);
    if (!clean) {
      setSlugStatus({ checking: false, available: null });
      return;
    }
    let cancelled = false;
    setSlugStatus({ checking: true, available: null });
    const timer = window.setTimeout(async () => {
      const res = await checkSlugAvailability(clean, profile.id);
      if (!cancelled) {
        setSlugStatus({ checking: false, available: res.available, reason: res.reason });
      }
    }, 320);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [slug, profile.id]);

  const handleAvatarFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingAvatar(true);
    const res = await uploadCreatorImageAsset(profile.id, 'creator-avatars', file);
    setUploadingAvatar(false);
    if (res.error || !res.publicUrl) {
      setError(res.error || 'Could not process avatar image.');
      return;
    }
    setAvatarUrl(res.publicUrl);
  };

  const handleBannerFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setUploadingBanner(true);
    const res = await uploadCreatorImageAsset(profile.id, 'creator-banners', file);
    setUploadingBanner(false);
    if (res.error || !res.publicUrl) {
      setError(res.error || 'Could not process banner image.');
      return;
    }
    setBannerUrl(res.publicUrl);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanName = displayName.trim();
    const cleanSlug = sanitizeSlugInput(slug);
    if (cleanName.length < 2 || cleanName.length > 80) {
      setError('Display name must be between 2 and 80 characters.');
      return;
    }
    if (cleanSlug.length < 3) {
      setError('Profile URL slug must be at least 3 characters.');
      return;
    }
    if (slugStatus.available === false) {
      setError(slugStatus.reason || 'Choose an available profile URL slug.');
      return;
    }

    setSaving(true);
    const finalCheck = await checkSlugAvailability(cleanSlug, profile.id);
    if (!finalCheck.available) {
      setSaving(false);
      setSlugStatus({ checking: false, available: false, reason: finalCheck.reason });
      setError(finalCheck.reason || 'This profile URL is unavailable.');
      return;
    }

    const res = await updateCreatorProfile(profile.id, {
      display_name: cleanName,
      slug: cleanSlug,
      creator_type: creatorType,
      bio: bio.trim().slice(0, 500),
      avatar_url: avatarUrl,
      banner_url: bannerUrl,
      onboarding_completed: true,
    });
    setSaving(false);

    if (res.error || !res.profile) {
      setError(res.error || 'Could not save your Creator profile. Please try again.');
      return;
    }
    onCompleted(res.profile);
  };

  const handleSignOut = async () => {
    await signOutCreator();
    onSignedOut();
  };

  const cleanSlugPreview = sanitizeSlugInput(slug) || 'your-name';

  return (
    <div
      style={{
        minHeight: '100dvh',
        backgroundColor: LAWAIH_TOKENS.bgBase,
        color: LAWAIH_TOKENS.textPrimary,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <header
        style={{
          height: 68,
          padding: '0 24px',
          backgroundColor: LAWAIH_TOKENS.bgVoid,
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <LawaihMarkSvg size={26} />
          <span style={{ fontSize: 16, fontWeight: 800, letterSpacing: '-0.03em' }}>
            Lawaih for Creators
          </span>
        </div>
        <button
          type="button"
          onClick={handleSignOut}
          style={{
            background: 'transparent',
            border: 'none',
            color: ENCORE.textSecondary,
            fontSize: 13.5,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          Sign out ({profile.email})
        </button>
      </header>

      <main style={{ flex: 1, padding: '44px 20px 80px' }}>
        <div style={{ maxWidth: 660, margin: '0 auto' }}>
          <div
            style={{
              color: ENCORE.accentGreen,
              fontSize: 12,
              fontWeight: 800,
              letterSpacing: '0.1em',
              textTransform: 'uppercase',
              marginBottom: 10,
            }}
          >
            Step 1 of 1 · Public Creator Identity
          </div>
          <h1
            style={{
              margin: '0 0 10px',
              fontSize: 34,
              lineHeight: 1.12,
              fontWeight: 800,
              letterSpacing: '-0.035em',
            }}
          >
            Claim your scholar & creator profile
          </h1>
          <p
            style={{
              margin: '0 0 32px',
              color: ENCORE.textSecondary,
              fontSize: 15,
              lineHeight: 1.6,
            }}
          >
            This profile appears live on <strong style={{ color: LAWAIH_TOKENS.textPrimary }}>lawaih.zainaxes.com</strong> using Lawaih&apos;s exact public scholar layout. You can edit it anytime from Studio.
          </p>

          {error ? (
            <div
              role="alert"
              style={{
                marginBottom: 22,
                padding: '12px 14px',
                borderRadius: 8,
                backgroundColor: 'rgba(233, 20, 41, 0.14)',
                border: '1px solid rgba(233, 20, 41, 0.5)',
                color: '#FFD2D6',
                fontSize: 13.5,
              }}
            >
              {error}
            </div>
          ) : null}

          <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
            {/* Avatar & Banner Upload Card */}
            <div
              style={{
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                borderRadius: 12,
                border: '1px solid rgba(255,255,255,0.08)',
                padding: 20,
                display: 'flex',
                flexDirection: 'column',
                gap: 18,
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 18 }}>
                <div
                  style={{
                    width: 96,
                    height: 96,
                    borderRadius: 9999,
                    backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                    overflow: 'hidden',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    border: '1px solid rgba(255,255,255,0.12)',
                    flexShrink: 0,
                  }}
                >
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt="Creator portrait preview"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  ) : (
                    <Ionicons name="person-outline" size={38} color={ENCORE.textSubdued} />
                  )}
                </div>

                <div style={{ flex: 1, minWidth: 220 }}>
                  <div style={{ fontSize: 15, fontWeight: 700, marginBottom: 4 }}>
                    Profile portrait (1:1)
                  </div>
                  <div style={{ fontSize: 13, color: ENCORE.textSecondary, marginBottom: 12 }}>
                    Auto-resized to 512×512 WebP (≤ 200 KB) in your browser.
                  </div>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      height: 36,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: uploadingAvatar ? 'wait' : 'pointer',
                    }}
                  >
                    <Ionicons name="cloud-upload-outline" size={16} color="#FFFFFF" />
                    <span>{uploadingAvatar ? 'Compressing WebP...' : avatarUrl ? 'Replace portrait' : 'Upload portrait'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleAvatarFile}
                      style={{ display: 'none' }}
                    />
                  </label>
                </div>
              </div>

              {/* Optional Header Banner */}
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.08)', paddingTop: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
                  <div>
                    <div style={{ fontSize: 14, fontWeight: 700 }}>Header banner (optional)</div>
                    <div style={{ fontSize: 12.5, color: ENCORE.textSecondary }}>
                      1600×400 WebP (≤ 350 KB) displayed subtly behind your scholar header.
                    </div>
                  </div>
                  <label
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 6,
                      height: 34,
                      padding: '0 14px',
                      borderRadius: 9999,
                      border: `1px solid ${ENCORE.borderStrong}`,
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: uploadingBanner ? 'wait' : 'pointer',
                      flexShrink: 0,
                    }}
                  >
                    <span>{uploadingBanner ? 'Uploading...' : bannerUrl ? 'Change' : 'Add banner'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={handleBannerFile}
                      style={{ display: 'none' }}
                    />
                  </label>
                </div>
                {bannerUrl ? (
                  <div style={{ borderRadius: 8, overflow: 'hidden', height: 92, backgroundColor: LAWAIH_TOKENS.bgBase }}>
                    <img
                      src={bannerUrl}
                      alt="Profile banner preview"
                      style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                    />
                  </div>
                ) : null}
              </div>
            </div>

            {/* Display Name & Public URL */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <div>
                <label
                  htmlFor="onboarding-display-name"
                  style={{ display: 'block', marginBottom: 8, fontSize: 14, fontWeight: 700 }}
                >
                  Public display name
                </label>
                <input
                  id="onboarding-display-name"
                  type="text"
                  required
                  minLength={2}
                  maxLength={80}
                  dir="auto"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="e.g. Qari Muhammad Bilal Qadri"
                  style={{
                    width: '100%',
                    height: 48,
                    padding: '0 14px',
                    borderRadius: 6,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    backgroundColor: LAWAIH_TOKENS.bgEditorial,
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 15,
                    boxSizing: 'border-box',
                  }}
                />
              </div>

              <div>
                <label
                  htmlFor="onboarding-slug"
                  style={{ display: 'block', marginBottom: 8, fontSize: 14, fontWeight: 700 }}
                >
                  Permanent Lawaih URL
                </label>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    height: 48,
                    borderRadius: 6,
                    border:
                      slugStatus.available === false
                        ? `1px solid ${ENCORE.accentLive}`
                        : slugStatus.available === true
                        ? `1px solid ${ENCORE.accentGreen}`
                        : `1px solid ${ENCORE.borderStrong}`,
                    backgroundColor: LAWAIH_TOKENS.bgEditorial,
                    overflow: 'hidden',
                  }}
                >
                  <span
                    style={{
                      padding: '0 12px',
                      color: ENCORE.textSubdued,
                      fontSize: 13.5,
                      borderRight: '1px solid rgba(255,255,255,0.08)',
                      height: '100%',
                      display: 'inline-flex',
                      alignItems: 'center',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    lawaih.zainaxes.com/scholar/
                  </span>
                  <input
                    id="onboarding-slug"
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => {
                      setSlugManuallyEdited(true);
                      setSlug(sanitizeSlugInput(e.target.value));
                    }}
                    placeholder="your-name"
                    style={{
                      flex: 1,
                      minWidth: 100,
                      height: '100%',
                      padding: '0 12px',
                      border: 'none',
                      outline: 'none',
                      backgroundColor: 'transparent',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 14.5,
                      fontWeight: 600,
                    }}
                  />
                </div>
                <div style={{ marginTop: 6, fontSize: 12.5, minHeight: 18 }}>
                  {slugStatus.checking ? (
                    <span style={{ color: ENCORE.textSecondary }}>Checking availability...</span>
                  ) : slugStatus.available === true ? (
                    <span style={{ color: ENCORE.accentGreen, fontWeight: 600 }}>
                      Available · https://lawaih.zainaxes.com/scholar/{cleanSlugPreview}
                    </span>
                  ) : slugStatus.available === false ? (
                    <span style={{ color: '#FF7C88', fontWeight: 600 }}>
                      {slugStatus.reason || 'Unavailable slug.'}
                    </span>
                  ) : (
                    <span style={{ color: ENCORE.textSubdued }}>
                      Impersonation protection blocks existing verified scholar names and reserved paths.
                    </span>
                  )}
                </div>
              </div>

              {/* Creator Type */}
              <div>
                <div style={{ marginBottom: 10, fontSize: 14, fontWeight: 700 }}>
                  Creator role
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                  {CREATOR_TYPES.map((roleOpt) => {
                    const active = creatorType === roleOpt;
                    return (
                      <button
                        key={roleOpt}
                        type="button"
                        onClick={() => setCreatorType(roleOpt)}
                        style={{
                          height: 40,
                          padding: '0 16px',
                          borderRadius: 9999,
                          border: active ? `1.5px solid ${ENCORE.accentGreen}` : `1px solid ${ENCORE.borderStrong}`,
                          backgroundColor: active ? 'rgba(52, 136, 136,0.14)' : LAWAIH_TOKENS.bgEditorial,
                          color: active ? '#FFFFFF' : ENCORE.textSecondary,
                          fontSize: 13.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {roleOpt}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Bio */}
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 8 }}>
                  <label htmlFor="onboarding-bio" style={{ fontSize: 14, fontWeight: 700 }}>
                    Short biography (English, Arabic, or Urdu)
                  </label>
                  <span style={{ fontSize: 12, color: ENCORE.textSubdued }}>{bio.length}/500</span>
                </div>
                <textarea
                  id="onboarding-bio"
                  rows={4}
                  maxLength={500}
                  dir="auto"
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  placeholder="Share your background, tradition, institution, or publishing focus..."
                  style={{
                    width: '100%',
                    padding: 14,
                    borderRadius: 6,
                    border: `1px solid ${ENCORE.borderStrong}`,
                    backgroundColor: LAWAIH_TOKENS.bgEditorial,
                    color: LAWAIH_TOKENS.textPrimary,
                    fontSize: 14.5,
                    lineHeight: 1.65,
                    boxSizing: 'border-box',
                    resize: 'vertical',
                  }}
                />
              </div>
            </div>

            <div style={{ paddingTop: 8, display: 'flex', alignItems: 'center', gap: 14 }}>
              <button
                type="submit"
                disabled={saving || slugStatus.checking || slugStatus.available === false}
                style={{
                  height: 50,
                  padding: '0 32px',
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: ENCORE.accentGreen,
                  color: LAWAIH_TOKENS.bgVoid,
                  fontSize: 15,
                  fontWeight: 800,
                  cursor: saving ? 'wait' : 'pointer',
                  opacity: saving || slugStatus.available === false ? 0.6 : 1,
                }}
              >
                {saving ? 'Creating profile...' : 'Save profile & open Studio'}
              </button>
            </div>
          </form>
        </div>
      </main>
    </div>
  );
};
