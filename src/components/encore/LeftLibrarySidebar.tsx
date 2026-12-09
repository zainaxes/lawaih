import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, Z_INDEX } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { Track } from '../../types/catalog';
import { SmartArtwork } from '../SmartArtwork';
import { CoverMosaic } from './CoverMosaic';
import {
  normalizeAuthorName,
  normalizeBookTitle,
  resolveScholarAvatar,
} from '../../utils/catalogHygiene';
import { LAWAIH_TOKENS } from '../../theme/tokens';

type SidebarFilter = 'all' | 'playlists' | 'scholars' | 'books' | 'offline';

interface LeftLibrarySidebarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onOpenLawaihPlus?: () => void;
  createMenuOpen?: boolean;
  onToggleCreateMenu?: () => void;
  onClosePopover?: () => void;
}

export const LeftLibrarySidebar: React.FC<LeftLibrarySidebarProps> = ({
  currentPath,
  onNavigate,
  onOpenLawaihPlus,
  createMenuOpen,
  onToggleCreateMenu,
  onClosePopover,
}) => {
  const {
    catalog,
    likedTrackIds,
    playlists,
    createPlaylist,
    followedScholarIds,
    downloads,
    offlineBooks,
  } = useLawaih();

  const [collapsed, setCollapsed] = useState(false);
  const [filter, setFilter] = useState<SidebarFilter>('all');
  const [miniSearchOpen, setMiniSearchOpen] = useState(false);
  const [miniQuery, setMiniQuery] = useState('');
  const [localCreateMenuOpen, setLocalCreateMenuOpen] = useState(false);
  const [sortOrder, setSortOrder] = useState<'recents' | 'alpha'>('recents');
  const chipRailRef = useRef<HTMLDivElement | null>(null);
  const [canScrollChipsRight, setCanScrollChipsRight] = useState(false);
  const [canScrollChipsLeft, setCanScrollChipsLeft] = useState(false);

  const isCreateMenuOpen = createMenuOpen ?? localCreateMenuOpen;
  const toggleCreateMenu = () => {
    if (onToggleCreateMenu) {
      onToggleCreateMenu();
    } else {
      setLocalCreateMenuOpen((v) => !v);
    }
  };
  const closeCreateMenu = () => {
    if (onClosePopover) {
      onClosePopover();
    } else {
      setLocalCreateMenuOpen(false);
    }
  };

  const totalOffline = downloads.length + offlineBooks.length;

  const updateChipScrollState = () => {
    const el = chipRailRef.current;
    if (!el) return;
    setCanScrollChipsLeft(el.scrollLeft > 4);
    setCanScrollChipsRight(el.scrollLeft + el.clientWidth < el.scrollWidth - 4);
  };

  useEffect(() => {
    if (Platform.OS !== 'web' || collapsed) return;
    const id = requestAnimationFrame(updateChipScrollState);
    window.addEventListener('resize', updateChipScrollState);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('resize', updateChipScrollState);
    };
  }, [collapsed, totalOffline]);

  const tracksById = useMemo(() => {
    const map = new Map<string, Track>();
    (catalog?.tracks || []).forEach((t) => map.set(t.id, t));
    downloads.forEach((d) => map.set(d.trackId, d.track));
    return map;
  }, [catalog, downloads]);

  const followedScholars = useMemo(() => {
    if (!catalog) return [];
    const followedSet = new Set(followedScholarIds);
    const list = catalog.reciters.filter((r) => followedSet.has(r.id));
    if (list.length > 0) return list;
    return catalog.reciters.slice(0, 6);
  }, [catalog, followedScholarIds]);

  const savedBooks = useMemo(() => {
    if (offlineBooks.length > 0) return offlineBooks.map((b) => b.book);
    return (catalog?.books || []).slice(0, 6);
  }, [catalog, offlineBooks]);

  const handleCreatePlaylist = async () => {
    const pl = await createPlaylist(`My Playlist #${playlists.length + 1}`);
    onNavigate(`/playlist/${encodeURIComponent(pl.id)}`);
  };

  if (Platform.OS !== 'web') return null;

  const q = miniQuery.trim().toLowerCase();
  const matchesQ = (label: string) => !q || label.toLowerCase().includes(q);

  const displayPlaylists = [...playlists]
    .filter((p) => matchesQ(p.name))
    .sort((a, b) =>
      sortOrder === 'alpha' ? a.name.localeCompare(b.name) : b.createdAt - a.createdAt
    );

  const displayScholars = followedScholars.filter((s) => matchesQ(s.name));
  const displayBooks = savedBooks.filter((b) => matchesQ(b.title));

  return (
    <aside
      aria-label="Your Library"
      style={{
        width: collapsed ? 72 : 280,
        backgroundColor: ENCORE.bgBase,
        borderRadius: ENCORE.radiusPanel,
        display: 'flex',
        flexDirection: 'column',
        flexShrink: 0,
        overflow: 'hidden',
        transition: 'width 180ms ease',
      }}
    >
      {/* Header (56px) */}
      <div
        style={{
          height: 56,
          padding: collapsed ? '12px 0' : '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'space-between',
          flexShrink: 0,
        }}
      >
        <button
          type="button"
          onClick={() => setCollapsed((c) => !c)}
          className="encore-icon-hover"
          title={collapsed ? 'Expand Your Library' : 'Collapse Your Library'}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            background: 'transparent',
            border: 'none',
            color: ENCORE.textSecondary,
            fontSize: 15,
            fontWeight: 700,
            cursor: 'pointer',
            padding: 4,
            whiteSpace: 'nowrap',
          }}
        >
          <Ionicons name="library-outline" size={22} color="currentColor" />
          {!collapsed ? <span>Your Library</span> : null}
        </button>

        {!collapsed ? (
          <div data-lawaih-popover-root="library-create" style={{ position: 'relative' }}>
            <button
              type="button"
              aria-label="Create in Your Library"
              title="Create playlist, Blend, or import"
              aria-haspopup="menu"
              aria-expanded={isCreateMenuOpen}
              onClick={toggleCreateMenu}
              className="encore-sidebar-row"
              style={{
                width: 32,
                height: 32,
                borderRadius: '50%',
                border: 'none',
                background: isCreateMenuOpen ? ENCORE.bgElevated : 'transparent',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: isCreateMenuOpen ? ENCORE.textPrimary : ENCORE.textSecondary,
                cursor: 'pointer',
              }}
            >
              <Ionicons name="add" size={20} color="currentColor" />
            </button>

            {isCreateMenuOpen ? (
              <div
                role="menu"
                aria-label="Create in Your Library"
                style={{
                  position: 'absolute',
                  top: 38,
                  right: 0,
                  width: 232,
                  backgroundColor: ENCORE.bgCharcoal,
                  borderRadius: ENCORE.radiusCard,
                  padding: 4,
                  boxShadow: '0 16px 32px rgba(0,0,0,0.55)',
                  border: `1px solid ${ENCORE.borderSubtle}`,
                  zIndex: Z_INDEX.POPOVER_MENU,
                }}
              >
                {[
                  {
                    icon: 'musical-notes-outline' as const,
                    label: 'Create Playlist',
                    action: () => {
                      closeCreateMenu();
                      handleCreatePlaylist();
                    },
                  },
                  {
                    icon: 'sparkles-outline' as const,
                    label: 'Create a Lawaih Blend',
                    action: () => {
                      closeCreateMenu();
                      onNavigate('/blend');
                    },
                  },
                  {
                    icon: 'download-outline' as const,
                    label: 'Import from Spotify / YouTube',
                    action: () => {
                      closeCreateMenu();
                      onNavigate('/import');
                    },
                  },
                ].map((opt) => (
                  <button
                    key={opt.label}
                    type="button"
                    role="menuitem"
                    onClick={opt.action}
                    className="encore-sidebar-row"
                    style={{
                      width: '100%',
                      padding: '10px 12px',
                      borderRadius: 4,
                      border: 'none',
                      background: 'transparent',
                      color: ENCORE.textPrimary,
                      fontSize: 13,
                      fontWeight: 600,
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      textAlign: 'left',
                      cursor: 'pointer',
                    }}
                  >
                    <Ionicons name={opt.icon} size={17} color="#B3B3B3" />
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Filter Chips — single-row horizontal scroll with subtle edge fade masks */}
      {!collapsed ? (
        <div
          style={{
            position: 'relative',
            padding: '0 12px 10px',
            flexShrink: 0,
          }}
        >
          {canScrollChipsLeft ? (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                left: 12,
                top: 0,
                bottom: 10,
                width: 24,
                pointerEvents: 'none',
                zIndex: 2,
                background: `linear-gradient(90deg, ${ENCORE.bgBase} 20%, rgba(18,18,18,0) 100%)`,
              }}
            />
          ) : null}
          <div
            ref={chipRailRef}
            onScroll={updateChipScrollState}
            className="encore-no-scrollbar"
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'nowrap',
              overflowX: 'auto',
              gap: 6,
              paddingRight: 20,
            }}
          >
            {(
              [
                { key: 'playlists', label: 'Playlists' },
                { key: 'scholars', label: 'Scholars' },
                { key: 'books', label: 'Books' },
                {
                  key: 'offline',
                  label: totalOffline > 0 ? `Offline (${totalOffline})` : 'Offline',
                },
              ] as Array<{ key: SidebarFilter; label: string }>
            ).map((chip) => {
              const active = filter === chip.key;
              return (
                <button
                  key={chip.key}
                  type="button"
                  onClick={() => setFilter(active ? 'all' : chip.key)}
                  style={{
                    height: 28,
                    padding: '0 10px',
                    borderRadius: ENCORE.radiusPill,
                    border: 'none',
                    backgroundColor: active ? ENCORE.textPrimary : ENCORE.bgChip,
                    color: active ? ENCORE.bgBlack : ENCORE.textPrimary,
                    fontSize: 12,
                    fontWeight: 500,
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    cursor: 'pointer',
                  }}
                >
                  {chip.label}
                </button>
              );
            })}
          </div>
          {canScrollChipsRight ? (
            <div
              aria-hidden="true"
              style={{
                position: 'absolute',
                right: 12,
                top: 0,
                bottom: 10,
                width: 28,
                pointerEvents: 'none',
                zIndex: 2,
                background: `linear-gradient(270deg, ${ENCORE.bgBase} 22%, rgba(18,18,18,0) 100%)`,
              }}
            />
          ) : null}
        </div>
      ) : null}

      {/* Mini Search + Sort Row */}
      {!collapsed ? (
        <div
          style={{
            padding: '2px 16px 8px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            flexShrink: 0,
            minWidth: 0,
          }}
        >
          {miniSearchOpen ? (
            <div
              style={{
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                backgroundColor: ENCORE.bgElevated,
                borderRadius: 4,
                padding: '5px 8px',
              }}
            >
              <Ionicons
                name="search"
                size={14}
                color={ENCORE.textSecondary}
                style={{ flexShrink: 0 }}
              />
              <input
                type="text"
                value={miniQuery}
                onChange={(e) => setMiniQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setMiniQuery('');
                    setMiniSearchOpen(false);
                  }
                }}
                placeholder="Search in Your Library"
                aria-label="Search in Your Library"
                autoFocus
                style={{
                  flex: 1,
                  minWidth: 0,
                  width: '100%',
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: ENCORE.textPrimary,
                  fontSize: 12,
                }}
              />
              <button
                type="button"
                aria-label="Close library search"
                onClick={() => {
                  setMiniQuery('');
                  setMiniSearchOpen(false);
                }}
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  cursor: 'pointer',
                  display: 'flex',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="close" size={14} color={ENCORE.textSecondary} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label="Search in Your Library"
              title="Search in Your Library"
              onClick={() => setMiniSearchOpen(true)}
              className="encore-icon-hover"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                cursor: 'pointer',
                display: 'flex',
                color: ENCORE.textSecondary,
                flexShrink: 0,
              }}
            >
              <Ionicons name="search" size={16} color="currentColor" />
            </button>
          )}

          <button
            type="button"
            aria-label={`Sort: ${sortOrder === 'recents' ? 'Recents' : 'A–Z'}`}
            title={`Sort: ${sortOrder === 'recents' ? 'Recents' : 'A–Z'}`}
            onClick={() =>
              setSortOrder((s) => (s === 'recents' ? 'alpha' : 'recents'))
            }
            className="encore-icon-hover"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 5,
              background: 'transparent',
              border: 'none',
              color: ENCORE.textSecondary,
              fontSize: 13,
              cursor: 'pointer',
              padding: miniSearchOpen ? 5 : 4,
              whiteSpace: 'nowrap',
              flexShrink: 0,
            }}
          >
            {!miniSearchOpen ? (
              <span>{sortOrder === 'recents' ? 'Recents' : 'A–Z'}</span>
            ) : null}
            <Ionicons name="reorder-three-outline" size={16} color="currentColor" />
          </button>
        </div>
      ) : null}

      {/* Scrollable Library List */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          padding: collapsed ? '4px 8px 8px' : '0 8px 8px',
          display: 'flex',
          flexDirection: 'column',
          gap: 2,
        }}
      >
        {/* Primary Nav: Clips (Vertical Short-Form Audio Highlights) */}
        {matchesQ('Clips') || matchesQ('Lamhat') ? (
          <SidebarRow
            collapsed={collapsed}
            active={
              currentPath === '/clips' ||
              currentPath.startsWith('/clips?') ||
              currentPath === '/lamhat' ||
              currentPath.startsWith('/lamhat?')
            }
            title="Clips"
            subtitle="Short-form audio highlights"
            onClick={() => onNavigate('/clips')}
            thumb={
              <div
                style={{
                  position: 'relative',
                  width: 48,
                  height: 48,
                  borderRadius: 4,
                  background: 'linear-gradient(135deg, #348888 0%, #0E4D2A 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons
                  name={
                    currentPath === '/clips' ||
                    currentPath.startsWith('/clips?') ||
                    currentPath === '/lamhat' ||
                    currentPath.startsWith('/lamhat?')
                      ? 'play-circle'
                      : 'play-circle-outline'
                  }
                  size={24}
                  color="#FFFFFF"
                />
                {followedScholarIds.length > 0 && currentPath !== '/clips' && currentPath !== '/lamhat' ? (
                  <span
                    aria-label="New clips from followed scholars"
                    style={{
                      position: 'absolute',
                      top: 5,
                      right: 5,
                      width: 7,
                      height: 7,
                      borderRadius: '50%',
                      backgroundColor: ENCORE.accentGreen,
                      boxShadow: '0 0 0 2px #121212',
                    }}
                  />
                ) : null}
              </div>
            }
          />
        ) : null}

        {/* Pinned: Liked Reflections */}
        {(filter === 'all' || filter === 'playlists') && matchesQ('Liked Reflections') ? (
          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/library'}
            title="Liked Reflections"
            subtitle={`Playlist · ${likedTrackIds.length} ${likedTrackIds.length === 1 ? 'track' : 'tracks'}`}
            onClick={() => onNavigate('/library')}
            thumb={
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 4,
                  background: 'linear-gradient(135deg, #348888 0%, #162424 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="heart" size={20} color={LAWAIH_TOKENS.textPrimary} />
              </div>
            }
          />
        ) : null}

        {/* Pinned: Sunni Kutub */}
        {(filter === 'all' || filter === 'books') && matchesQ('Sunni Kutub') ? (
          <SidebarRow
            collapsed={collapsed}
            active={currentPath.startsWith('/books') || currentPath.startsWith('/book/')}
            title="Sunni Kutub"
            subtitle="Books"
            onClick={() => onNavigate('/books')}
            thumb={
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 4,
                  backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="book" size={20} color="#B3B3B3" />
              </div>
            }
          />
        ) : null}

        {/* Pinned: Offline Downloads */}
        {(filter === 'all' || filter === 'offline') && matchesQ('Offline Downloads') ? (
          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/offline'}
            title="Offline Downloads"
            subtitle={`${totalOffline} saved`}
            onClick={() => onNavigate('/offline')}
            thumb={
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 4,
                  backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="arrow-down-circle" size={22} color="#B3B3B3" />
              </div>
            }
          />
        ) : null}

        {/* User Playlists with 2x2 Cover Mosaic */}
        {(filter === 'all' || filter === 'playlists') &&
          displayPlaylists.map((pl) => {
            const plTracks = pl.trackIds
              .map((id) => tracksById.get(id))
              .filter((t): t is Track => Boolean(t));
            return (
              <SidebarRow
                key={pl.id}
                collapsed={collapsed}
                active={currentPath === `/playlist/${encodeURIComponent(pl.id)}`}
                title={pl.name}
                subtitle={`Playlist · ${pl.trackIds.length} ${pl.trackIds.length === 1 ? 'track' : 'tracks'}`}
                onClick={() => onNavigate(`/playlist/${encodeURIComponent(pl.id)}`)}
                thumb={
                  <CoverMosaic
                    tracks={plTracks}
                    title={pl.name}
                    size={48}
                    borderRadius={4}
                  />
                }
              />
            );
          })}

        {/* Scholars */}
        {(filter === 'all' || filter === 'scholars') &&
          displayScholars.map((rec) => (
            <SidebarRow
              key={rec.id}
              collapsed={collapsed}
              active={currentPath === `/scholar/${encodeURIComponent(rec.slug)}`}
              title={rec.name}
              subtitle="Scholar"
              onClick={() => onNavigate(`/scholar/${encodeURIComponent(rec.slug)}`)}
              thumb={
                <SmartArtwork
                  uri={resolveScholarAvatar(rec)}
                  seedId={rec.id}
                  categoryHint={rec.slug}
                  variant="scholar"
                  title={rec.name}
                  size={48}
                  borderRadius={24}
                  isPortrait
                />
              }
            />
          ))}

        {/* Books when filtered to Books */}
        {filter === 'books' &&
          displayBooks.map((book) => {
            const cleanTitle = normalizeBookTitle(book.title);
            const cleanAuthor = normalizeAuthorName(book.author?.name, 'Sunni Scholar');
            return (
              <SidebarRow
                key={book.id}
                collapsed={collapsed}
                active={currentPath === `/book/${encodeURIComponent(book.id)}`}
                title={cleanTitle}
                subtitle={`Book · ${cleanAuthor}`}
                onClick={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
                thumb={
                  <SmartArtwork
                    uri={book.cover_url}
                    seedId={book.id}
                    variant="book"
                    title={cleanTitle}
                    subtitle={cleanAuthor}
                    size={48}
                    borderRadius={4}
                  />
                }
              />
            );
          })}

        {/* Offline items when filtered to Offline */}
        {filter === 'offline' &&
          downloads.map((dl) => (
            <SidebarRow
              key={dl.trackId}
              collapsed={collapsed}
              active={false}
              title={dl.track.title}
              subtitle={`Offline · ${dl.track.reciter?.name || 'Audio'}`}
              onClick={() => onNavigate('/offline')}
              thumb={
                <SmartArtwork
                  uri={dl.track.cover_url}
                  title={dl.track.title}
                  subtitle={dl.track.reciter?.name}
                  size={48}
                  borderRadius={4}
                />
              }
            />
          ))}

        {filter === 'offline' &&
          offlineBooks.map((ob) => {
            const cleanTitle = normalizeBookTitle(ob.book.title);
            return (
              <SidebarRow
                key={`offline-book-${ob.bookId}`}
                collapsed={collapsed}
                active={currentPath === `/book/${encodeURIComponent(ob.bookId)}`}
                title={cleanTitle}
                subtitle={`Offline PDF · ${ob.book.author?.name || 'Sunni Scholar'}`}
                onClick={() => onNavigate(`/book/${encodeURIComponent(ob.bookId)}`)}
                thumb={
                  <SmartArtwork
                    uri={ob.book.cover_url}
                    seedId={ob.bookId}
                    variant="book"
                    title={cleanTitle}
                    subtitle={ob.book.author?.name}
                    size={48}
                    borderRadius={4}
                  />
                }
              />
            );
          })}

        {/* Compact Legal, Creators & About Footer */}
        {!collapsed ? (
          <div
            style={{
              marginTop: 14,
              padding: '12px 12px 10px',
              borderTop: `1px solid ${ENCORE.borderSubtle}`,
              display: 'flex',
              flexWrap: 'wrap',
              gap: '6px 12px',
            }}
          >
            <div style={{ width: '100%', marginBottom: 4 }}>
              <div
                style={{
                  color: ENCORE.textSubdued,
                  fontSize: 10.5,
                  fontWeight: 700,
                  letterSpacing: '0.06em',
                  textTransform: 'uppercase',
                  marginBottom: 4,
                }}
              >
                Communities &amp; Creators
              </div>
              {typeof window !== 'undefined' &&
              window.location.hostname.toLowerCase() === 'lawaih.zainaxes.com' ? (
                <a
                  href="https://creator.lawaih.zainaxes.com/dashboard"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="encore-link-hover"
                  style={{
                    color: ENCORE.accentGreen,
                    fontSize: 12,
                    fontWeight: 700,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <span>Lawaih for Creators</span>
                  <Ionicons name="open-outline" size={12} color="currentColor" />
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('/creators/dashboard')}
                  className="encore-link-hover"
                  style={{
                    background: 'transparent',
                    border: 'none',
                    padding: 0,
                    color: ENCORE.accentGreen,
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Lawaih for Creators
                </button>
              )}
            </div>
            {[
              { label: 'About', path: '/about' },
              { label: 'Privacy', path: '/privacy' },
              { label: 'Terms', path: '/terms' },
              { label: 'Copyright', path: '/dmca' },
              { label: 'Contact', path: '/contact' },
            ].map((item) => (
              <button
                key={item.path}
                type="button"
                onClick={() => onNavigate(item.path)}
                className="encore-link-hover"
                style={{
                  background: 'transparent',
                  border: 'none',
                  padding: 0,
                  color:
                    currentPath === item.path
                      ? ENCORE.textPrimary
                      : ENCORE.textSecondary,
                  fontSize: 11.5,
                  fontWeight: currentPath === item.path ? 700 : 500,
                  cursor: 'pointer',
                }}
              >
                {item.label}
              </button>
            ))}
            <div
              style={{
                width: '100%',
                marginTop: 4,
                color: ENCORE.textSecondary,
                fontSize: 11,
              }}
            >
              ZainAxes · Zain Ul Abidin
            </div>
          </div>
        ) : null}
      </div>
    </aside>
  );
};

const SidebarRow: React.FC<{
  collapsed: boolean;
  active: boolean;
  title: string;
  subtitle: string;
  thumb: React.ReactNode;
  compact?: boolean;
  onClick: () => void;
}> = ({ collapsed, active, title, subtitle, thumb, compact = false, onClick }) => (
  <button
    type="button"
    onClick={onClick}
    title={collapsed ? title : undefined}
    className="encore-sidebar-row"
    style={{
      height: compact ? 50 : 64,
      padding: 8,
      borderRadius: ENCORE.radiusCard,
      border: 'none',
      width: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: collapsed ? 'center' : 'flex-start',
      gap: 12,
      backgroundColor: active ? ENCORE.bgChip : 'transparent',
      cursor: 'pointer',
      textAlign: 'left',
      transition: 'background-color 140ms ease',
    }}
  >
    {thumb}
    {!collapsed ? (
      <div style={{ minWidth: 0, flex: 1 }}>
        <div
          dir="auto"
          style={{
            color: active ? ENCORE.accentGreen : ENCORE.textPrimary,
            fontSize: compact ? 14 : 15,
            fontWeight: 500,
            unicodeBidi: 'plaintext',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {title}
        </div>
        <div
          style={{
            color: ENCORE.textSecondary,
            fontSize: 13,
            marginTop: 2,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {subtitle}
        </div>
      </div>
    ) : null}
  </button>
);
