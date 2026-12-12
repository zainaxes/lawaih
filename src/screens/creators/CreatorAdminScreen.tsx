import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import type { Session } from '@supabase/supabase-js';
import { ENCORE, Z_INDEX } from '../../constants/encoreTheme';
import { LawaihMarkSvg } from '../../components/encore/GlobalTopBar';
import {
  CreatorProfile,
  CreatorUploadedBook,
  CreatorUploadedTrack,
  PendingTrackLyrics,
  adminApproveLyrics,
  adminFetchAllCreators,
  adminFetchCommunityUploads,
  adminFetchPendingLyrics,
  adminRejectLyrics,
  adminUpdateCreatorFlags,
  buildMainSiteHref,
  deleteMediaViaEdgeFunction,
} from '../../services/creatorService';
import { LAWAIH_TOKENS } from '../../theme/tokens';

interface CreatorAdminScreenProps {
  tab: 'accounts' | 'uploads';
  session: Session;
  adminProfile: CreatorProfile;
  onNavigateCreator: (subPath: string) => void;
  isVault?: boolean;
  onSignedOut?: () => void;
}

export const CreatorAdminScreen: React.FC<CreatorAdminScreenProps> = ({
  tab,
  session,
  adminProfile,
  onNavigateCreator,
  isVault = false,
  onSignedOut,
}) => {
  const { width } = useWindowDimensions();
  const isDesktop = width >= 900;

  const [creators, setCreators] = useState<CreatorProfile[]>([]);
  const [tracks, setTracks] = useState<CreatorUploadedTrack[]>([]);
  const [books, setBooks] = useState<CreatorUploadedBook[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  // Account filters & inline daily limit drafts
  const [accountSearch, setAccountSearch] = useState('');
  const [accountFilter, setAccountFilter] = useState<'all' | 'verified' | 'unverified' | 'banned'>('all');
  const [limitDrafts, setLimitDrafts] = useState<Record<string, string>>({});
  const [busyUserId, setBusyUserId] = useState<string | null>(null);

  // Per-account uploads slide-over drawer
  const [drawerUser, setDrawerUser] = useState<CreatorProfile | null>(null);
  const [removingAllForUser, setRemovingAllForUser] = useState(false);

  // Uploads tab filters
  const [uploadTypeFilter, setUploadTypeFilter] = useState<'all' | 'audio' | 'book'>('all');
  const [uploadStatusFilter, setUploadStatusFilter] = useState<'all' | 'live' | 'pending_ia_delete'>('all');
  const [uploadAccountFilter, setUploadAccountFilter] = useState<string>('all');
  const [deletingKey, setDeletingKey] = useState<string | null>(null);
  const [pendingLyrics, setPendingLyrics] = useState<PendingTrackLyrics[]>([]);
  const [busyLyricsId, setBusyLyricsId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    const [cList, uploads, lyricsDrafts] = await Promise.all([
      adminFetchAllCreators(),
      adminFetchCommunityUploads(),
      adminFetchPendingLyrics(),
    ]);
    setCreators(cList);
    setTracks(uploads.tracks);
    setBooks(uploads.books);
    setPendingLyrics(lyricsDrafts);
    setLoading(false);
  }, []);

  const handleApproveLyrics = async (id: string) => {
    setBusyLyricsId(id);
    const res = await adminApproveLyrics(id, adminProfile.id);
    setBusyLyricsId(null);
    if (res.error) {
      setNotice(`Could not approve lyrics: ${res.error}`);
      return;
    }
    setPendingLyrics((prev) => prev.filter((l) => l.id !== id));
    setNotice('Lyrics verified and published to listeners.');
  };

  const handleRejectLyrics = async (id: string) => {
    setBusyLyricsId(id);
    const res = await adminRejectLyrics(id);
    setBusyLyricsId(null);
    if (res.error) {
      setNotice(`Could not reject lyrics: ${res.error}`);
      return;
    }
    setPendingLyrics((prev) => prev.filter((l) => l.id !== id));
    setNotice('Unverified lyrics draft rejected and removed.');
  };

  useEffect(() => {
    if (adminProfile.role === 'admin') {
      loadAll();
    }
  }, [adminProfile.role, loadAll]);

  const creatorById = useMemo(() => {
    const map = new Map<string, CreatorProfile>();
    creators.forEach((c) => map.set(c.id, c));
    return map;
  }, [creators]);

  const uploadCountByUser = useMemo(() => {
    const counts = new Map<string, number>();
    tracks.forEach((t) => counts.set(t.uploaded_by, (counts.get(t.uploaded_by) || 0) + 1));
    books.forEach((b) => counts.set(b.uploaded_by, (counts.get(b.uploaded_by) || 0) + 1));
    return counts;
  }, [tracks, books]);

  const filteredCreators = useMemo(() => {
    const q = accountSearch.trim().toLowerCase();
    return creators.filter((c) => {
      if (accountFilter === 'verified' && !c.is_verified) return false;
      if (accountFilter === 'unverified' && c.is_verified) return false;
      if (accountFilter === 'banned' && !c.is_banned) return false;
      if (
        q &&
        !c.display_name.toLowerCase().includes(q) &&
        !c.email.toLowerCase().includes(q) &&
        !(c.slug || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [creators, accountSearch, accountFilter]);

  const allUploads = useMemo(() => {
    const merged: Array<{
      kind: 'audio' | 'book';
      id: string;
      title: string;
      status: string;
      uploadedBy: string;
      createdAt: string;
      previewAudioUrl?: string | null;
      pdfUrl?: string;
      iaIdentifier?: string | null;
    }> = [
      ...tracks.map((t) => ({
        kind: 'audio' as const,
        id: t.id,
        title: t.title,
        status: t.status || 'live',
        uploadedBy: t.uploaded_by,
        createdAt: t.created_at,
        previewAudioUrl: t.audio_320k_url || t.audio_64k_url || null,
        iaIdentifier: t.ia_identifier,
      })),
      ...books.map((b) => ({
        kind: 'book' as const,
        id: b.id,
        title: b.title,
        status: b.status || 'live',
        uploadedBy: b.uploaded_by,
        createdAt: b.created_at,
        pdfUrl: b.pdf_url,
        iaIdentifier: b.ia_identifier,
      })),
    ];

    return merged.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }, [tracks, books]);

  const filteredUploads = useMemo(() => {
    return allUploads.filter((u) => {
      if (uploadTypeFilter !== 'all' && u.kind !== uploadTypeFilter) return false;
      if (uploadStatusFilter !== 'all' && u.status !== uploadStatusFilter) return false;
      if (uploadAccountFilter !== 'all' && u.uploadedBy !== uploadAccountFilter) return false;
      return true;
    });
  }, [allUploads, uploadTypeFilter, uploadStatusFilter, uploadAccountFilter]);

  const drawerUploads = useMemo(() => {
    if (!drawerUser) return [];
    return allUploads.filter((u) => u.uploadedBy === drawerUser.id);
  }, [allUploads, drawerUser]);

  const handleToggleVerified = async (target: CreatorProfile) => {
    setBusyUserId(target.id);
    setNotice(null);
    const nextVal = !target.is_verified;
    const res = await adminUpdateCreatorFlags(target.id, { is_verified: nextVal });
    setBusyUserId(null);
    if (res.error) {
      setNotice(`Error: ${res.error}`);
      return;
    }
    setCreators((prev) => prev.map((c) => (c.id === target.id ? { ...c, is_verified: nextVal } : c)));
    if (drawerUser?.id === target.id) setDrawerUser({ ...drawerUser, is_verified: nextVal });
    setNotice(
      nextVal
        ? `Verified Blue Tick granted to ${target.display_name}.`
        : `Verified Blue Tick removed from ${target.display_name}.`
    );
  };

  const handleToggleBanned = async (target: CreatorProfile) => {
    if (target.id === adminProfile.id) {
      setNotice('You cannot ban your own administrator account.');
      return;
    }
    const nextVal = !target.is_banned;
    let banReason: string | null = null;
    if (nextVal) {
      const entered =
        typeof window !== 'undefined'
          ? window.prompt(
              `Enter policy violation reason for banning ${target.display_name}:`,
              target.ban_reason || 'Violation of platform guidelines'
            )
          : 'Violation of platform guidelines';
      if (entered === null) return;
      banReason = entered.trim() || 'Violation of platform guidelines';
    }
    setBusyUserId(target.id);
    setNotice(null);
    const res = await adminUpdateCreatorFlags(target.id, {
      is_banned: nextVal,
      ban_reason: nextVal ? banReason : null,
    });
    setBusyUserId(null);
    if (res.error) {
      setNotice(`Error: ${res.error}`);
      return;
    }
    setCreators((prev) =>
      prev.map((c) =>
        c.id === target.id ? { ...c, is_banned: nextVal, ban_reason: nextVal ? banReason : null } : c
      )
    );
    if (drawerUser?.id === target.id) {
      setDrawerUser({ ...drawerUser, is_banned: nextVal, ban_reason: nextVal ? banReason : null });
    }
    setNotice(
      nextVal
        ? `Banned ${target.display_name} and dispatched account alert.`
        : `Reinstated ${target.display_name}.`
    );
  };

  const handleSaveLimit = async (target: CreatorProfile) => {
    const raw = limitDrafts[target.id];
    const parsed = parseInt(raw, 10);
    if (!Number.isFinite(parsed) || parsed < 0 || parsed > 500) {
      setNotice('Daily upload limit must be between 0 and 500.');
      return;
    }
    setBusyUserId(target.id);
    const res = await adminUpdateCreatorFlags(target.id, { daily_upload_limit: parsed });
    setBusyUserId(null);
    if (res.error) {
      setNotice(`Error: ${res.error}`);
      return;
    }
    setCreators((prev) => prev.map((c) => (c.id === target.id ? { ...c, daily_upload_limit: parsed } : c)));
    setNotice(`Daily upload limit for ${target.display_name} set to ${parsed}.`);
  };

  const handleDeleteUpload = async (kind: 'audio' | 'book', id: string) => {
    const removalReason =
      typeof window !== 'undefined'
        ? window.prompt('Optional removal reason (alerts the uploader):', 'Policy violation')
        : 'Policy violation';
    if (removalReason === null) return;
    const key = `${kind}:${id}`;
    setDeletingKey(key);
    setNotice(null);
    const res = await deleteMediaViaEdgeFunction(
      session.access_token,
      kind,
      id,
      removalReason.trim() || undefined
    );
    setDeletingKey(null);
    if (!res.ok) {
      setNotice(`Delete error: ${res.error}`);
      return;
    }
    setNotice(
      res.status === 'pending_ia_delete'
        ? 'Removed from public catalog and uploader alerted; archive deletion queued.'
        : 'Removed permanently and uploader notified.'
    );
    loadAll();
  };

  const handleRemoveAllForDrawerUser = async () => {
    if (!drawerUser || drawerUploads.length === 0) return;
    setRemovingAllForUser(true);
    setNotice(null);
    let removed = 0;
    let queued = 0;
    for (const item of drawerUploads) {
      const res = await deleteMediaViaEdgeFunction(session.access_token, item.kind, item.id);
      if (res.ok) {
        if (res.status === 'pending_ia_delete') queued++;
        else removed++;
      }
    }
    setRemovingAllForUser(false);
    setNotice(
      `Removed ${removed} release(s) for ${drawerUser.display_name}${queued > 0 ? ` (${queued} queued for IA retry)` : ''}.`
    );
    loadAll();
  };

  if (adminProfile.role !== 'admin') {
    return (
      <div style={{ minHeight: '100dvh', backgroundColor: LAWAIH_TOKENS.bgBase, color: LAWAIH_TOKENS.textPrimary, padding: 40 }}>
        <h1>Access denied</h1>
        <p style={{ color: ENCORE.textSecondary }}>Administrator privileges are required.</p>
      </div>
    );
  }

  const pendingIaCount = allUploads.filter((u) => u.status === 'pending_ia_delete').length;

  return (
    <div style={{ minHeight: '100dvh', backgroundColor: LAWAIH_TOKENS.bgBase, color: LAWAIH_TOKENS.textPrimary }}>
      {/* Admin Top Header */}
      <header
        style={{
          height: 68,
          padding: isDesktop ? '0 32px' : '0 16px',
          backgroundColor: ENCORE.bgVoid,
          borderBottom: `1px solid ${ENCORE.borderSubtle}`,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
          position: 'sticky',
          top: 0,
          zIndex: Z_INDEX.STICKY_HEADER,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <LawaihMarkSvg size={26} />
          <div>
            <div style={{ fontSize: 16, fontWeight: 800, letterSpacing: '-0.03em' }}>
              Taffarus Admin Console
            </div>
            <div style={{ fontSize: 11.5, color: ENCORE.accentVerified, fontWeight: 700 }}>
              Verification · Moderation · Archive Cleanup
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <button
            type="button"
            onClick={() => onNavigateCreator('/dashboard')}
            style={{
              height: 36,
              padding: '0 16px',
              borderRadius: 9999,
              border: `1px solid ${ENCORE.borderStrong}`,
              background: 'transparent',
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            Back to Studio
          </button>
        </div>
      </header>

      <main style={{ maxWidth: 1240, margin: '0 auto', padding: isDesktop ? '32px 32px 72px' : '20px 16px 72px' }}>
        {/* KPI Row */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: isDesktop ? 'repeat(4, 1fr)' : 'repeat(2, 1fr)',
            gap: 14,
            marginBottom: 24,
          }}
        >
          {[
            { label: 'Creator Accounts', value: String(creators.length) },
            { label: 'Verified Blue Tick', value: String(creators.filter((c) => c.is_verified).length), accent: ENCORE.accentVerified },
            { label: 'Community Uploads', value: String(allUploads.length) },
            { label: 'Pending IA Delete', value: String(pendingIaCount), accent: pendingIaCount > 0 ? ENCORE.accentWarm : ENCORE.accentPrimaryHover },
          ].map((k) => (
            <div
              key={k.label}
              style={{
                backgroundColor: LAWAIH_TOKENS.bgEditorial,
                borderRadius: 10,
                border: '1px solid rgba(255,255,255,0.08)',
                padding: 16,
              }}
            >
              <div style={{ fontSize: 12.5, color: ENCORE.textSecondary, fontWeight: 600 }}>{k.label}</div>
              <div style={{ fontSize: 28, fontWeight: 800, marginTop: 6, color: k.accent || '#FFFFFF' }}>
                {k.value}
              </div>
            </div>
          ))}
        </div>

        {/* Sub-nav Tabs */}
        <div style={{ display: 'flex', gap: 10, marginBottom: 22, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => onNavigateCreator('/admin/accounts')}
            style={{
              height: 40,
              padding: '0 20px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: tab === 'accounts' ? '#FFFFFF' : LAWAIH_TOKENS.bgCharcoal,
              color: tab === 'accounts' ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
              fontSize: 14,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Creator Accounts ({creators.length})
          </button>
          <button
            type="button"
            onClick={() => onNavigateCreator('/admin/uploads')}
            style={{
              height: 40,
              padding: '0 20px',
              borderRadius: 9999,
              border: 'none',
              backgroundColor: tab === 'uploads' ? '#FFFFFF' : LAWAIH_TOKENS.bgCharcoal,
              color: tab === 'uploads' ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
              fontSize: 14,
              fontWeight: 800,
              cursor: 'pointer',
            }}
          >
            Community Uploads ({allUploads.length})
          </button>
        </div>

        {notice ? (
          <div
            style={{
              marginBottom: 18,
              padding: '12px 14px',
              borderRadius: 8,
              backgroundColor: LAWAIH_TOKENS.bgEditorial,
              border: '1px solid rgba(255,255,255,0.16)',
              fontSize: 13.5,
            }}
          >
            {notice}
          </div>
        ) : null}

        {loading ? (
          <div style={{ padding: '40px 0', color: ENCORE.textSecondary }}>Loading moderation console...</div>
        ) : tab === 'accounts' ? (
          /* ==================== ACCOUNTS TAB ==================== */
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(['all', 'verified', 'unverified', 'banned'] as const).map((f) => (
                  <button
                    key={f}
                    type="button"
                    onClick={() => setAccountFilter(f)}
                    style={{
                      height: 34,
                      padding: '0 14px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: accountFilter === f ? ENCORE.accentGreen : LAWAIH_TOKENS.bgCharcoal,
                      color: accountFilter === f ? LAWAIH_TOKENS.bgVoid : '#FFFFFF',
                      fontSize: 12.5,
                      fontWeight: 700,
                      textTransform: 'capitalize',
                      cursor: 'pointer',
                    }}
                  >
                    {f}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={accountSearch}
                onChange={(e) => setAccountSearch(e.target.value)}
                placeholder="Search name, email, or slug..."
                style={{
                  height: 38,
                  width: isDesktop ? 280 : '100%',
                  padding: '0 14px',
                  borderRadius: 9999,
                  border: '1px solid rgba(255,255,255,0.18)',
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13.5,
                }}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filteredCreators.map((c) => {
                const count = uploadCountByUser.get(c.id) || 0;
                const isBusy = busyUserId === c.id;
                const draftLimit = limitDrafts[c.id] ?? String(c.daily_upload_limit);
                return (
                  <div
                    key={c.id}
                    style={{
                      backgroundColor: LAWAIH_TOKENS.bgEditorial,
                      borderRadius: 10,
                      border: c.is_banned
                        ? '1px solid rgba(233,20,41,0.45)'
                        : '1px solid rgba(255,255,255,0.08)',
                      padding: 16,
                      display: 'flex',
                      flexWrap: 'wrap',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 14,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 240, flex: 1 }}>
                      <div
                        style={{
                          width: 44,
                          height: 44,
                          borderRadius: 9999,
                          backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                          overflow: 'hidden',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {c.avatar_url ? (
                          <img src={c.avatar_url} alt={c.display_name} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                        ) : (
                          <Ionicons name="person" size={20} color={ENCORE.textSubdued} />
                        )}
                      </div>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 15, fontWeight: 700 }}>{c.display_name || '(Onboarding)'}</span>
                          {c.is_verified ? (
                            <Ionicons name="checkmark-circle" size={16} color={ENCORE.accentVerified} />
                          ) : null}
                          {c.role === 'admin' ? (
                            <span style={{ fontSize: 11, fontWeight: 800, color: ENCORE.accentGreen }}>ADMIN</span>
                          ) : null}
                          {c.is_banned ? (
                            <span style={{ fontSize: 11, fontWeight: 800, color: ENCORE.accentLive }}>BANNED</span>
                          ) : null}
                        </div>
                        <div style={{ fontSize: 12.5, color: ENCORE.textSecondary }}>
                          {c.email} · {c.creator_type} · {count} upload{count === 1 ? '' : 's'}
                        </div>
                        {c.slug ? (
                          <a
                            href={buildMainSiteHref(`/scholar/${c.slug}`)}
                            style={{ fontSize: 12, color: ENCORE.textSubdued, textDecoration: 'none' }}
                          >
                            /scholar/{c.slug}
                          </a>
                        ) : null}
                      </div>
                    </div>

                    {/* Inline Controls */}
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      {/* Daily Upload Limit */}
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <span style={{ fontSize: 11.5, color: ENCORE.textSubdued }}>Limit/day:</span>
                        <input
                          type="number"
                          min={0}
                          max={500}
                          value={draftLimit}
                          onChange={(e) =>
                            setLimitDrafts((prev) => ({ ...prev, [c.id]: e.target.value }))
                          }
                          style={{
                            width: 54,
                            height: 32,
                            padding: '0 6px',
                            borderRadius: 6,
                            border: `1px solid ${ENCORE.borderStrong}`,
                            backgroundColor: LAWAIH_TOKENS.bgBase,
                            color: LAWAIH_TOKENS.textPrimary,
                            fontSize: 12.5,
                            textAlign: 'center',
                          }}
                        />
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleSaveLimit(c)}
                          style={{
                            height: 32,
                            padding: '0 10px',
                            borderRadius: 6,
                            border: 'none',
                            backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                            color: LAWAIH_TOKENS.textPrimary,
                            fontSize: 12,
                            fontWeight: 700,
                            cursor: 'pointer',
                          }}
                        >
                          Set
                        </button>
                      </div>

                      {/* 1-Click Blue Tick Toggle */}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => handleToggleVerified(c)}
                        style={{
                          height: 34,
                          padding: '0 14px',
                          borderRadius: 9999,
                          border: c.is_verified ? 'none' : '1px solid rgba(61,145,244,0.6)',
                          backgroundColor: c.is_verified ? ENCORE.accentVerified : 'transparent',
                          color: LAWAIH_TOKENS.textPrimary,
                          fontSize: 12.5,
                          fontWeight: 700,
                          cursor: isBusy ? 'wait' : 'pointer',
                        }}
                      >
                        {c.is_verified ? 'Verified ✓' : 'Grant Blue Tick'}
                      </button>

                      {/* Inspect Uploads Drawer */}
                      <button
                        type="button"
                        onClick={() => setDrawerUser(c)}
                        style={{
                          height: 34,
                          padding: '0 14px',
                          borderRadius: 9999,
                          border: '1px solid rgba(255,255,255,0.2)',
                          background: 'transparent',
                          color: LAWAIH_TOKENS.textPrimary,
                          fontSize: 12.5,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        Uploads ({count})
                      </button>

                      {/* Ban / Unban */}
                      {c.id !== adminProfile.id ? (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleToggleBanned(c)}
                          style={{
                            height: 34,
                            padding: '0 14px',
                            borderRadius: 9999,
                            border: c.is_banned ? 'none' : '1px solid rgba(233,20,41,0.55)',
                            backgroundColor: c.is_banned ? ENCORE.accentLive : 'transparent',
                            color: c.is_banned ? '#FFFFFF' : '#FF8A95',
                            fontSize: 12.5,
                            fontWeight: 700,
                            cursor: isBusy ? 'wait' : 'pointer',
                          }}
                        >
                          {c.is_banned ? 'Unban' : 'Ban'}
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        ) : (
          /* ==================== UPLOADS TAB ==================== */
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <select
                value={uploadTypeFilter}
                onChange={(e) => setUploadTypeFilter(e.target.value as any)}
                style={{
                  height: 38,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${ENCORE.borderStrong}`,
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13,
                }}
              >
                <option value="all">All Types</option>
                <option value="audio">Audio Only</option>
                <option value="book">Books Only</option>
              </select>

              <select
                value={uploadStatusFilter}
                onChange={(e) => setUploadStatusFilter(e.target.value as any)}
                style={{
                  height: 38,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${ENCORE.borderStrong}`,
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13,
                }}
              >
                <option value="all">All Statuses</option>
                <option value="live">Live</option>
                <option value="pending_ia_delete">Pending IA Delete ({pendingIaCount})</option>
              </select>

              <select
                value={uploadAccountFilter}
                onChange={(e) => setUploadAccountFilter(e.target.value)}
                style={{
                  height: 38,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${ENCORE.borderStrong}`,
                  backgroundColor: LAWAIH_TOKENS.bgEditorial,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13,
                }}
              >
                <option value="all">All Creator Accounts</option>
                {creators.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.display_name || c.email}
                  </option>
                ))}
              </select>
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {filteredUploads.map((item) => {
                const owner = creatorById.get(item.uploadedBy);
                const key = `${item.kind}:${item.id}`;
                const isDeleting = deletingKey === key;
                return (
                  <div
                    key={key}
                    style={{
                      backgroundColor: LAWAIH_TOKENS.bgEditorial,
                      borderRadius: 10,
                      border: '1px solid rgba(255,255,255,0.08)',
                      padding: 16,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 10,
                    }}
                  >
                    <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
                      <div>
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: item.status === 'pending_ia_delete' ? ENCORE.accentWarm : ENCORE.accentPrimaryHover }}>
                          {item.kind.toUpperCase()} · {item.status} · Uploaded by {owner?.display_name || owner?.email || item.uploadedBy}
                        </div>
                        <div style={{ fontSize: 15.5, fontWeight: 700, marginTop: 3 }}>{item.title}</div>
                        <div style={{ fontSize: 12, color: ENCORE.textSubdued }}>
                          {new Date(item.createdAt).toLocaleString()} {item.iaIdentifier ? `· IA: ${item.iaIdentifier}` : ''}
                        </div>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {item.kind === 'book' && item.pdfUrl ? (
                          <a
                            href={item.pdfUrl}
                            target="_blank"
                            rel="noreferrer"
                            style={{
                              height: 34,
                              padding: '0 14px',
                              borderRadius: 9999,
                              border: '1px solid rgba(255,255,255,0.2)',
                              color: LAWAIH_TOKENS.textPrimary,
                              fontSize: 12.5,
                              fontWeight: 700,
                              textDecoration: 'none',
                              display: 'inline-flex',
                              alignItems: 'center',
                            }}
                          >
                            Inspect PDF
                          </a>
                        ) : null}
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => handleDeleteUpload(item.kind, item.id)}
                          style={{
                            height: 34,
                            padding: '0 14px',
                            borderRadius: 9999,
                            border: 'none',
                            backgroundColor:
                              item.status === 'pending_ia_delete' ? '#D97706' : ENCORE.accentLive,
                            color: LAWAIH_TOKENS.textPrimary,
                            fontSize: 12.5,
                            fontWeight: 800,
                            cursor: isDeleting ? 'wait' : 'pointer',
                          }}
                        >
                          {isDeleting
                            ? 'Working...'
                            : item.status === 'pending_ia_delete'
                            ? 'Retry IA Delete'
                            : 'Remove'}
                        </button>
                      </div>
                    </div>

                    {item.kind === 'audio' && item.previewAudioUrl ? (
                      <audio controls preload="none" src={item.previewAudioUrl} style={{ width: '100%', height: 36 }} />
                    ) : null}
                  </div>
                );
              })}
            </div>

            {/* Pending Non-Quran Lyrics Verification Queue */}
            <div style={{ marginTop: 28 }}>
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800, letterSpacing: '-0.02em' }}>
                  Pending Lyrics Verification ({pendingLyrics.length})
                </h2>
                <span style={{ fontSize: 12.5, color: ENCORE.textSecondary }}>
                  Non-Quran only · Hidden from listeners until approved
                </span>
              </div>

              {pendingLyrics.length === 0 ? (
                <div
                  style={{
                    padding: 20,
                    borderRadius: 10,
                    backgroundColor: LAWAIH_TOKENS.bgEditorial,
                    border: '1px solid rgba(255,255,255,0.08)',
                    color: ENCORE.textSecondary,
                    fontSize: 13.5,
                  }}
                >
                  No unverified lyrics drafts awaiting review.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                  {pendingLyrics.map((draft) => {
                    const isBusy = busyLyricsId === draft.id;
                    const previewLines = Array.isArray(draft.lines_json) && draft.lines_json.length > 0
                      ? draft.lines_json.slice(0, 4).map((l: any) => l.text).join('\n')
                      : String(draft.plain_text || '').split('\n').slice(0, 4).join('\n');
                    const isUrdu = draft.primary_lang === 'ur';
                    return (
                      <div
                        key={draft.id}
                        style={{
                          backgroundColor: LAWAIH_TOKENS.bgEditorial,
                          borderRadius: 10,
                          border: '1px solid rgba(255,255,255,0.08)',
                          padding: 16,
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 10,
                        }}
                      >
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, flexWrap: 'wrap' }}>
                          <div>
                            <div style={{ fontSize: 15, fontWeight: 700 }}>
                              {draft.track_title || draft.track_id}
                            </div>
                            <div style={{ fontSize: 12, color: ENCORE.textSecondary, marginTop: 2 }}>
                              Lang: {(draft.primary_lang || 'ur').toUpperCase()} · Sync: {draft.sync_type}
                              {draft.poet_name ? ` · Poet: ${draft.poet_name}` : ''}
                            </div>
                          </div>
                          <div style={{ display: 'flex', gap: 8 }}>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleApproveLyrics(draft.id)}
                              style={{
                                height: 34,
                                padding: '0 16px',
                                borderRadius: 9999,
                                border: 'none',
                                backgroundColor: ENCORE.accentGreen,
                                color: LAWAIH_TOKENS.bgVoid,
                                fontSize: 12.5,
                                fontWeight: 800,
                                cursor: isBusy ? 'wait' : 'pointer',
                              }}
                            >
                              {isBusy ? 'Saving...' : 'Approve & Publish'}
                            </button>
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={() => handleRejectLyrics(draft.id)}
                              style={{
                                height: 34,
                                padding: '0 14px',
                                borderRadius: 9999,
                                border: 'none',
                                backgroundColor: ENCORE.accentLive,
                                color: '#FFFFFF',
                                fontSize: 12.5,
                                fontWeight: 800,
                                cursor: isBusy ? 'wait' : 'pointer',
                              }}
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                        <pre
                          dir={isUrdu || draft.primary_lang === 'ar' ? 'rtl' : 'ltr'}
                          lang={draft.primary_lang}
                          style={{
                            margin: 0,
                            padding: 12,
                            borderRadius: 8,
                            backgroundColor: LAWAIH_TOKENS.bgBase,
                            color: LAWAIH_TOKENS.textPrimary,
                            whiteSpace: 'pre-wrap',
                            fontFamily: isUrdu
                              ? "'Noto Nastaliq Urdu', 'Noto Naskh Arabic', serif"
                              : ENCORE.fontSans,
                            fontSize: isUrdu ? 16 : 13.5,
                            fontWeight: 400,
                            lineHeight: isUrdu ? 2.3 : 1.6,
                          }}
                        >
                          {previewLines || '(No preview text)'}
                        </pre>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Per-Account Uploads Slide-Over Drawer */}
      {drawerUser ? (
        <div
          role="dialog"
          aria-modal="true"
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: Z_INDEX.DRAWER_PANEL,
            backgroundColor: 'rgba(15, 17, 18, 0.72)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
          onClick={() => setDrawerUser(null)}
        >
          <div
            style={{
              width: '100%',
              maxWidth: 520,
              height: '100%',
              backgroundColor: LAWAIH_TOKENS.bgBase,
              borderLeft: '1px solid rgba(255,255,255,0.1)',
              padding: 24,
              overflowY: 'auto',
              boxSizing: 'border-box',
              display: 'flex',
              flexDirection: 'column',
              gap: 18,
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
              <div>
                <div style={{ fontSize: 18, fontWeight: 800, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>{drawerUser.display_name || drawerUser.email}</span>
                  {drawerUser.is_verified ? (
                    <Ionicons name="checkmark-circle" size={17} color={ENCORE.accentVerified} />
                  ) : null}
                </div>
                <div style={{ fontSize: 12.5, color: ENCORE.textSecondary }}>
                  {drawerUser.email} · {drawerUploads.length} upload(s)
                </div>
              </div>
              <button
                type="button"
                aria-label="Close uploads drawer"
                onClick={() => setDrawerUser(null)}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                  color: LAWAIH_TOKENS.textPrimary,
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Ionicons name="close" size={20} color="#FFFFFF" />
              </button>
            </div>

            {drawerUploads.length > 0 ? (
              <button
                type="button"
                disabled={removingAllForUser}
                onClick={handleRemoveAllForDrawerUser}
                style={{
                  height: 40,
                  borderRadius: 9999,
                  border: 'none',
                  backgroundColor: ENCORE.accentLive,
                  color: '#FFFFFF',
                  fontSize: 13.5,
                  fontWeight: 800,
                  cursor: removingAllForUser ? 'wait' : 'pointer',
                }}
              >
                {removingAllForUser
                  ? 'Removing all uploads...'
                  : `Remove all ${drawerUploads.length} uploads by user`}
              </button>
            ) : null}

            {drawerUploads.length === 0 ? (
              <div style={{ color: ENCORE.textSecondary, fontSize: 14, padding: '24px 0' }}>
                This creator has not uploaded any audio or books yet.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {drawerUploads.map((item) => {
                  const key = `${item.kind}:${item.id}`;
                  const isDeleting = deletingKey === key;
                  return (
                    <div
                      key={key}
                      style={{
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.08)',
                        padding: 14,
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 10,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                        <div>
                          <div style={{ fontSize: 11, fontWeight: 800, color: ENCORE.accentGreen }}>
                            {item.kind.toUpperCase()} · {item.status}
                          </div>
                          <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 2 }}>{item.title}</div>
                        </div>
                        <button
                          type="button"
                          disabled={isDeleting}
                          onClick={() => handleDeleteUpload(item.kind, item.id)}
                          style={{
                            height: 30,
                            padding: '0 12px',
                            borderRadius: 9999,
                            border: 'none',
                            backgroundColor: ENCORE.accentLive,
                            color: '#FFFFFF',
                            fontSize: 12,
                            fontWeight: 800,
                            cursor: isDeleting ? 'wait' : 'pointer',
                            flexShrink: 0,
                          }}
                        >
                          {isDeleting ? '...' : item.status === 'pending_ia_delete' ? 'Retry IA' : 'Remove'}
                        </button>
                      </div>
                      {item.kind === 'audio' && item.previewAudioUrl ? (
                        <audio controls preload="none" src={item.previewAudioUrl} style={{ width: '100%', height: 34 }} />
                      ) : item.pdfUrl ? (
                        <a
                          href={item.pdfUrl}
                          target="_blank"
                          rel="noreferrer"
                          style={{ fontSize: 12.5, color: ENCORE.accentVerified, fontWeight: 700 }}
                        >
                          Open PDF manuscript →
                        </a>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
};
