import React, { useEffect, useState } from 'react';
import { Platform, useWindowDimensions } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Z_INDEX } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { PlaylistVisibility } from '../types/catalog';
import { SmartArtwork } from './SmartArtwork';
import { LAWAIH_TOKENS } from '../theme/tokens';

export const SaveToPlaylistModal: React.FC = () => {
  const {
    saveToPlaylistTrack,
    closeSaveToPlaylist,
    playlists,
    addTrackToPlaylist,
    removeTrackFromPlaylist,
    createPlaylist,
  } = useLawaih();

  const { width } = useWindowDimensions();
  const isDesktop = width >= 768;

  const [creatingNew, setCreatingNew] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [visibility, setVisibility] = useState<PlaylistVisibility>('private');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!saveToPlaylistTrack) {
      setCreatingNew(false);
      setNewTitle('');
      setVisibility('private');
      setSubmitting(false);
      return;
    }
    if (Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeSaveToPlaylist();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [saveToPlaylistTrack, closeSaveToPlaylist]);

  if (!saveToPlaylistTrack || Platform.OS !== 'web') return null;

  const handleTogglePlaylist = async (playlistId: string, alreadyIn: boolean) => {
    if (alreadyIn) {
      await removeTrackFromPlaylist(playlistId, saveToPlaylistTrack.id);
    } else {
      await addTrackToPlaylist(playlistId, saveToPlaylistTrack.id);
    }
  };

  const handleCreateAndSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed || submitting) return;
    setSubmitting(true);
    try {
      await createPlaylist(trimmed, saveToPlaylistTrack.id, undefined, visibility);
      setNewTitle('');
      setCreatingNew(false);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Save to playlist"
      onClick={closeSaveToPlaylist}
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.72)',
        backdropFilter: 'blur(4px)',
        WebkitBackdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: isDesktop ? 'center' : 'flex-end',
        justifyContent: 'center',
        padding: isDesktop ? 24 : 0,
        zIndex: Z_INDEX.MODAL_CONTENT,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: isDesktop ? 420 : '100%',
          maxHeight: isDesktop ? '78vh' : '82vh',
          backgroundColor: '#1C1D20',
          border: '1px solid rgba(229, 229, 231, 0.08)',
          borderRadius: isDesktop ? 12 : '16px 16px 0 0',
          boxShadow: '0 24px 56px rgba(0, 0, 0, 0.7)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '16px 18px 12px',
            borderBottom: '1px solid rgba(229, 229, 231, 0.08)',
          }}
        >
          <span
            style={{
              color: LAWAIH_TOKENS.textPrimary,
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: -0.2,
            }}
          >
            Save to playlist
          </span>
          <button
            type="button"
            onClick={closeSaveToPlaylist}
            aria-label="Close"
            style={{
              width: 30,
              height: 30,
              borderRadius: '50%',
              border: 'none',
              background: 'transparent',
              color: LAWAIH_TOKENS.textSubdued,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Ionicons name="close" size={20} color="currentColor" />
          </button>
        </div>

        {/* Track Preview Strip */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '10px 18px',
            backgroundColor: '#141416',
            borderBottom: '1px solid rgba(229, 229, 231, 0.06)',
          }}
        >
          <div style={{ width: 38, height: 38, borderRadius: 4, overflow: 'hidden', flexShrink: 0 }}>
            <SmartArtwork
              uri={saveToPlaylistTrack.cover_url || saveToPlaylistTrack.reciter?.avatar_url}
              title={saveToPlaylistTrack.title}
              subtitle={saveToPlaylistTrack.reciter?.name}
              categoryHint={saveToPlaylistTrack.category?.slug || saveToPlaylistTrack.category_slug}
              size={38}
              borderRadius={4}
            />
          </div>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div
              dir="auto"
              style={{
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 13.5,
                fontWeight: 600,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {saveToPlaylistTrack.title}
            </div>
            <div
              style={{
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 12,
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {saveToPlaylistTrack.reciter?.name || 'Taffarus'}
            </div>
          </div>
        </div>

        {/* Playlist Checkboxes */}
        <div
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '8px 10px',
          }}
        >
          {playlists.length === 0 ? (
            <div
              style={{
                padding: '28px 16px',
                textAlign: 'center',
                color: LAWAIH_TOKENS.textSubdued,
                fontSize: 13,
              }}
            >
              No playlists yet. Create your first playlist below.
            </div>
          ) : (
            playlists.map((pl) => {
              const isIncluded = pl.trackIds.includes(saveToPlaylistTrack.id);
              const visLabel = pl.visibility === 'public' ? 'Public' : pl.visibility === 'unlisted' ? 'Unlisted' : 'Private';
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => handleTogglePlaylist(pl.id, isIncluded)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 12,
                    padding: '10px 10px',
                    borderRadius: 8,
                    border: 'none',
                    background: 'transparent',
                    color: LAWAIH_TOKENS.textPrimary,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                  onMouseEnter={(e) => {
                    e.currentTarget.style.backgroundColor = LAWAIH_TOKENS.bgCharcoal;
                  }}
                  onMouseLeave={(e) => {
                    e.currentTarget.style.backgroundColor = 'transparent';
                  }}
                >
                  <div
                    style={{
                      width: 20,
                      height: 20,
                      borderRadius: 4,
                      border: `1.5px solid ${isIncluded ? LAWAIH_TOKENS.accentPrimary : LAWAIH_TOKENS.textSubdued}`,
                      backgroundColor: isIncluded ? LAWAIH_TOKENS.accentPrimary : 'transparent',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    {isIncluded ? <Ionicons name="checkmark" size={14} color="#FFFFFF" /> : null}
                  </div>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div
                      dir="auto"
                      style={{
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 14,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {pl.name}
                    </div>
                    <div style={{ color: LAWAIH_TOKENS.textSubdued, fontSize: 12, marginTop: 1 }}>
                      {pl.trackIds.length} {pl.trackIds.length === 1 ? 'track' : 'tracks'} · {visLabel}
                    </div>
                  </div>
                  <Ionicons
                    name={pl.visibility === 'public' ? 'globe-outline' : 'lock-closed-outline'}
                    size={15}
                    color={LAWAIH_TOKENS.textSubdued}
                  />
                </button>
              );
            })
          )}
        </div>

        {/* Footer: + New Playlist */}
        <div
          style={{
            padding: '12px 16px 16px',
            borderTop: '1px solid rgba(229, 229, 231, 0.08)',
            backgroundColor: '#141416',
          }}
        >
          {!creatingNew ? (
            <button
              type="button"
              onClick={() => setCreatingNew(true)}
              style={{
                width: '100%',
                height: 40,
                borderRadius: 9999,
                border: '1px solid rgba(229, 229, 231, 0.14)',
                backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                color: LAWAIH_TOKENS.textPrimary,
                fontSize: 13.5,
                fontWeight: 700,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 8,
                cursor: 'pointer',
              }}
            >
              <Ionicons name="add" size={18} color={LAWAIH_TOKENS.accentPrimaryHover} />
              <span>New playlist</span>
            </button>
          ) : (
            <form onSubmit={handleCreateAndSave} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <input
                type="text"
                autoFocus
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder="Playlist title (e.g. Tahajjud Tilawat)"
                maxLength={100}
                style={{
                  width: '100%',
                  height: 38,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: '1px solid rgba(111, 179, 179, 0.35)',
                  backgroundColor: '#1C1D20',
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 13.5,
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
              />
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                <div style={{ display: 'flex', gap: 6 }}>
                  {(['private', 'public'] as PlaylistVisibility[]).map((vis) => (
                    <button
                      key={vis}
                      type="button"
                      onClick={() => setVisibility(vis)}
                      style={{
                        padding: '5px 11px',
                        borderRadius: 9999,
                        border: `1px solid ${visibility === vis ? LAWAIH_TOKENS.accentPrimary : 'rgba(229, 229, 231, 0.1)'}`,
                        backgroundColor: visibility === vis ? 'rgba(52, 136, 136, 0.2)' : '#1C1D20',
                        color: visibility === vis ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.textSubdued,
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                        textTransform: 'capitalize',
                      }}
                    >
                      {vis}
                    </button>
                  ))}
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    type="button"
                    onClick={() => setCreatingNew(false)}
                    style={{
                      padding: '6px 12px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: 'transparent',
                      color: LAWAIH_TOKENS.textSubdued,
                      fontSize: 12.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={!newTitle.trim() || submitting}
                    style={{
                      padding: '6px 16px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: newTitle.trim() ? LAWAIH_TOKENS.accentPrimary : LAWAIH_TOKENS.bgCharcoal,
                      color: newTitle.trim() ? '#FFFFFF' : LAWAIH_TOKENS.textSubdued,
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: newTitle.trim() ? 'pointer' : 'not-allowed',
                    }}
                  >
                    {submitting ? 'Saving...' : 'Create & Save'}
                  </button>
                </div>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};
