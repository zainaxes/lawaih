import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useLawaih } from '../context/LawaihContext';
import { LAWAIH_TOKENS } from '../theme/tokens';
import { Z_INDEX } from '../theme/zIndex';
import { LawaihMarkSvg } from './encore/GlobalTopBar';

interface SidebarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
}

interface FlyoutItem {
  label: string;
  path: string;
  icon: keyof typeof Ionicons.glyphMap;
}

const COLLECTION_FLYOUT_ITEMS: FlyoutItem[] = [
  { label: 'Mixes & Radio', path: '/collection/mixes', icon: 'radio-outline' },
  { label: 'Playlists', path: '/collection/playlists', icon: 'musical-notes-outline' },
  { label: 'Albums', path: '/collection/albums', icon: 'disc-outline' },
  { label: 'Tracks', path: '/collection/tracks', icon: 'list-outline' },
  { label: 'Books', path: '/collection/books', icon: 'book-outline' },
  { label: 'Profiles', path: '/collection/profiles', icon: 'person-outline' },
  { label: 'Save for Later', path: '/collection/saved', icon: 'bookmark-outline' },
];

export const Sidebar: React.FC<SidebarProps> = ({ currentPath, onNavigate }) => {
  const { playlists, createPlaylist, showToast } = useLawaih();

  const [flyoutOpen, setFlyoutOpen] = useState(false);
  const [flyoutTop, setFlyoutTop] = useState<number>(170);
  const [creatingPlaylist, setCreatingPlaylist] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [sortOrder, setSortOrder] = useState<'recents' | 'az'>('recents');
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return typeof window !== 'undefined' && window.localStorage.getItem('lawaih_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('lawaih_sidebar_collapsed', next ? '1' : '0');
        }
      } catch {
        // ignore storage errors
      }
      return next;
    });
  };

  const collectionRowRef = useRef<HTMLButtonElement | null>(null);
  const closeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const openFlyout = () => {
    if (closeTimerRef.current) {
      clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (collectionRowRef.current) {
      const rect = collectionRowRef.current.getBoundingClientRect();
      setFlyoutTop(Math.max(56, Math.min(window.innerHeight - 340, rect.top - 8)));
    }
    setFlyoutOpen(true);
  };

  const scheduleCloseFlyout = () => {
    if (closeTimerRef.current) clearTimeout(closeTimerRef.current);
    closeTimerRef.current = setTimeout(() => {
      setFlyoutOpen(false);
    }, 160);
  };

  useEffect(() => {
    setFlyoutOpen(false);
  }, [currentPath]);

  useEffect(() => {
    if (!flyoutOpen || Platform.OS !== 'web') return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFlyoutOpen(false);
    };
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as HTMLElement | null;
      if (target?.closest('[data-lawaih-collection-flyout="1"]')) return;
      setFlyoutOpen(false);
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [flyoutOpen]);

  const sortedPlaylists = useMemo(() => {
    const list = [...playlists];
    if (sortOrder === 'az') {
      list.sort((a, b) => a.name.localeCompare(b.name));
    } else {
      list.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
    }
    return list;
  }, [playlists, sortOrder]);

  if (Platform.OS !== 'web') return null;

  const isHomeActive = currentPath === '/' || currentPath === '/listen';
  const isClipsActive = currentPath.startsWith('/clips') || currentPath.startsWith('/lamhat');
  const isExploreActive = currentPath.startsWith('/explore');
  const isCollectionActive =
    currentPath.startsWith('/collection/mixes') ||
    currentPath.startsWith('/collection/playlists') ||
    currentPath.startsWith('/collection/albums') ||
    currentPath.startsWith('/collection/tracks') ||
    currentPath.startsWith('/collection/books') ||
    currentPath.startsWith('/collection/profiles') ||
    currentPath.startsWith('/collection/saved') ||
    currentPath === '/library';
  const isUploadActive = currentPath === '/upload';
  const isLikedActive = currentPath === '/liked';

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = newPlaylistName.trim();
    if (!title) return;
    setNewPlaylistName('');
    setCreatingPlaylist(false);
    const created = await createPlaylist(title);
    showToast(`Created "${created.name}"`);
    onNavigate(`/playlist/${encodeURIComponent(created.id)}`);
  };

  const renderPrimaryItem = (
    label: string,
    path: string,
    icon: keyof typeof Ionicons.glyphMap,
    activeIcon: keyof typeof Ionicons.glyphMap,
    active: boolean
  ) => (
    <button
      key={path}
      type="button"
      onClick={() => onNavigate(path)}
      className="lawaih-sidebar-item"
      aria-current={active ? 'page' : undefined}
      title={label}
      style={{
        width: '100%',
        height: 40,
        padding: collapsed ? 0 : '0 12px',
        borderRadius: 8,
        border: 'none',
        backgroundColor: active ? LAWAIH_TOKENS.bgFlyout : 'transparent',
        color: active ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.textSubdued,
        display: 'flex',
        alignItems: 'center',
        justifyContent: collapsed ? 'center' : 'flex-start',
        gap: collapsed ? 0 : 12,
        fontSize: 13.5,
        fontWeight: active ? 600 : 500,
        cursor: 'pointer',
        textAlign: 'left',
        transition: 'background-color 140ms ease, color 140ms ease',
      }}
    >
      <Ionicons
        name={active ? activeIcon : icon}
        size={18}
        color={active ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSubdued}
      />
      {!collapsed ? (
        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
          {label}
        </span>
      ) : null}
    </button>
  );

  return (
    <aside
      aria-label="Primary Sidebar"
      style={{
        width: collapsed ? 68 : 220,
        flexShrink: 0,
        backgroundColor: LAWAIH_TOKENS.bgSidebar,
        borderRight: '1px solid rgba(229, 229, 231, 0.06)',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        userSelect: 'none',
        position: 'relative',
        transition: 'width 180ms ease',
      }}
    >
      {/* 1. Top Brand Mark + Collapse/Expand Toggle */}
      <div
        style={{
          padding: collapsed ? '16px 8px 12px' : '18px 12px 14px 16px',
          flexShrink: 0,
          display: 'flex',
          flexDirection: collapsed ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: collapsed ? 'center' : 'space-between',
          gap: collapsed ? 10 : 8,
        }}
      >
        <a
          href="/"
          aria-label="Taffarus Home"
          title="Taffarus"
          onClick={(e) => {
            e.preventDefault();
            onNavigate('/');
          }}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 9,
            textDecoration: 'none',
            color: LAWAIH_TOKENS.textPrimary,
            minWidth: 0,
          }}
        >
          <LawaihMarkSvg size={24} />
          {!collapsed ? (
            <span
              style={{
                fontSize: 15,
                fontWeight: 700,
                letterSpacing: '-0.02em',
                color: LAWAIH_TOKENS.textPrimary,
              }}
            >
              Taffarus
            </span>
          ) : null}
        </a>
        <button
          type="button"
          onClick={toggleCollapsed}
          aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          aria-expanded={!collapsed}
          title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="lawaih-sidebar-item"
          style={{
            width: 28,
            height: 28,
            borderRadius: 6,
            border: '1px solid rgba(229, 229, 231, 0.08)',
            backgroundColor: 'transparent',
            color: LAWAIH_TOKENS.textSubdued,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            flexShrink: 0,
            transition: 'background-color 140ms ease, color 140ms ease',
          }}
        >
          <Ionicons
            name={collapsed ? 'chevron-forward' : 'chevron-back'}
            size={15}
            color="currentColor"
          />
        </button>
      </div>

      {/* 2. Primary Navigation Stack */}
      <nav aria-label="Main navigation" style={{ display: 'flex', flexDirection: 'column', gap: 4, padding: '0 10px' }}>
        {renderPrimaryItem('Home', '/', 'home-outline', 'home', isHomeActive)}
        {renderPrimaryItem('Clips', '/clips', 'play-circle-outline', 'play-circle', isClipsActive)}
        {renderPrimaryItem('Explore', '/explore', 'compass-outline', 'compass', isExploreActive)}
        {renderPrimaryItem(
          'Tadabbur',
          '/tadabbur',
          'book-outline',
          'book',
          currentPath === '/tadabbur' || currentPath.startsWith('/tadabbur/') || currentPath.startsWith('/masail')
        )}

        {/* Collection > Trigger + Floating Flyout */}
        <div
          data-lawaih-collection-flyout="1"
          onMouseEnter={openFlyout}
          onMouseLeave={scheduleCloseFlyout}
          style={{ position: 'relative' }}
        >
          <button
            ref={collectionRowRef}
            type="button"
            className="lawaih-sidebar-item"
            aria-haspopup="menu"
            aria-expanded={flyoutOpen}
            title="Collection"
            onClick={() => (flyoutOpen ? setFlyoutOpen(false) : openFlyout())}
            style={{
              width: '100%',
              height: 40,
              padding: collapsed ? 0 : '0 12px',
              borderRadius: 8,
              border: 'none',
              backgroundColor:
                isCollectionActive || flyoutOpen ? LAWAIH_TOKENS.bgFlyout : 'transparent',
              color:
                isCollectionActive || flyoutOpen
                  ? LAWAIH_TOKENS.textPrimary
                  : LAWAIH_TOKENS.textSubdued,
              display: 'flex',
              alignItems: 'center',
              justifyContent: collapsed ? 'center' : 'space-between',
              fontSize: 13.5,
              fontWeight: isCollectionActive || flyoutOpen ? 600 : 500,
              cursor: 'pointer',
              textAlign: 'left',
              transition: 'background-color 140ms ease, color 140ms ease',
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: collapsed ? 0 : 12, minWidth: 0 }}>
              <Ionicons
                name={isCollectionActive ? 'albums' : 'albums-outline'}
                size={18}
                color={
                  isCollectionActive || flyoutOpen
                    ? LAWAIH_TOKENS.accentPrimaryHover
                    : LAWAIH_TOKENS.textSubdued
                }
              />
              {!collapsed ? <span>Collection</span> : null}
            </span>
            {!collapsed ? (
              <Ionicons
                name="chevron-forward"
                size={14}
                color={LAWAIH_TOKENS.textSubdued}
              />
            ) : null}
          </button>

          {flyoutOpen ? (
            <div
              role="menu"
              aria-label="Collection menu"
              data-lawaih-collection-flyout="1"
              onMouseEnter={openFlyout}
              onMouseLeave={scheduleCloseFlyout}
              style={{
                position: 'fixed',
                left: collapsed ? 62 : 214,
                top: flyoutTop,
                paddingLeft: 12,
                zIndex: Z_INDEX.POPOVER_MENU,
              }}
            >
              <div
                style={{
                  width: 216,
                  backgroundColor: LAWAIH_TOKENS.bgFlyout,
                  border: '1px solid rgba(229, 229, 231, 0.08)',
                  borderRadius: 10,
                  boxShadow: '0 16px 40px rgba(0, 0, 0, 0.60)',
                  padding: 6,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 2,
                }}
              >
                {COLLECTION_FLYOUT_ITEMS.map((item) => {
                  const itemActive = currentPath === item.path;
                  return (
                    <button
                      key={item.path}
                      type="button"
                      role="menuitem"
                      className="lawaih-flyout-item"
                      onClick={() => {
                        setFlyoutOpen(false);
                        onNavigate(item.path);
                      }}
                      style={{
                        width: '100%',
                        height: 38,
                        padding: '0 10px',
                        borderRadius: 7,
                        border: 'none',
                        backgroundColor: itemActive ? 'rgba(52, 136, 136, 0.16)' : 'transparent',
                        color: itemActive
                          ? LAWAIH_TOKENS.accentPrimaryHover
                          : LAWAIH_TOKENS.textPrimary,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        fontSize: 13.5,
                        fontWeight: itemActive ? 600 : 500,
                        cursor: 'pointer',
                        textAlign: 'left',
                        transition: 'background-color 120ms ease, color 120ms ease',
                      }}
                    >
                      <Ionicons
                        name={item.icon}
                        size={17}
                        color={
                          itemActive
                            ? LAWAIH_TOKENS.accentPrimaryHover
                            : LAWAIH_TOKENS.textSubdued
                        }
                      />
                      <span>{item.label}</span>
                    </button>
                  );
                })}
                <button
                  type="button"
                  role="menuitem"
                  className="lawaih-flyout-item"
                  onClick={() => {
                    setFlyoutOpen(false);
                    onNavigate('/courses');
                  }}
                  style={{
                    width: '100%',
                    height: 38,
                    padding: '0 10px',
                    borderRadius: 7,
                    border: 'none',
                    backgroundColor:
                      currentPath === '/courses' ? 'rgba(52, 136, 136, 0.16)' : 'transparent',
                    color:
                      currentPath === '/courses'
                        ? LAWAIH_TOKENS.accentPrimaryHover
                        : LAWAIH_TOKENS.textPrimary,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 10,
                    fontSize: 13.5,
                    fontWeight: currentPath === '/courses' ? 600 : 500,
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <Ionicons
                    name="school-outline"
                    size={17}
                    color={
                      currentPath === '/courses'
                        ? LAWAIH_TOKENS.accentPrimaryHover
                        : LAWAIH_TOKENS.textSubdued
                    }
                  />
                  <span style={{ flex: 1 }}>Courses</span>
                  <span
                    style={{
                      padding: '2px 7px',
                      borderRadius: 9999,
                      backgroundColor: 'rgba(52, 136, 136, 0.2)',
                      color: '#6FB3B3',
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  >
                    Soon
                  </span>
                </button>
              </div>
            </div>
          ) : null}
        </div>

        {renderPrimaryItem('Upload', '/upload', 'arrow-up-outline', 'arrow-up', isUploadActive)}
      </nav>

      {/* Subtle 1px Divider */}
      <div
        style={{
          height: 1,
          backgroundColor: 'rgba(229, 229, 231, 0.06)',
          margin: '12px 14px',
          flexShrink: 0,
        }}
      />

      {/* 3. Minimal Single-Row Liked */}
      <div style={{ padding: '0 10px', flexShrink: 0 }}>
        <button
          type="button"
          className="lawaih-sidebar-item"
          onClick={() => onNavigate('/liked')}
          aria-current={isLikedActive ? 'page' : undefined}
          title="Liked"
          style={{
            width: '100%',
            height: 36,
            padding: collapsed ? 0 : '0 10px',
            borderRadius: 8,
            border: 'none',
            backgroundColor: isLikedActive ? LAWAIH_TOKENS.bgFlyout : 'transparent',
            color: isLikedActive ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.textSubdued,
            display: 'flex',
            alignItems: 'center',
            justifyContent: collapsed ? 'center' : 'flex-start',
            gap: collapsed ? 0 : 11,
            fontSize: 13.5,
            fontWeight: isLikedActive ? 600 : 500,
            cursor: 'pointer',
            textAlign: 'left',
            transition: 'background-color 140ms ease, color 140ms ease',
          }}
        >
          <Ionicons
            name={isLikedActive ? 'heart' : 'heart-outline'}
            size={16}
            color={isLikedActive ? LAWAIH_TOKENS.accentPrimaryHover : LAWAIH_TOKENS.textSubdued}
          />
          {!collapsed ? <span>Liked</span> : null}
        </button>
      </div>

      {/* 4. Playlists Header (+ Create & Sort) + Compact Text-Only List */}
      {collapsed ? (
        <div style={{ padding: '12px 10px', display: 'flex', justifyContent: 'center', flexShrink: 0 }}>
          <button
            type="button"
            aria-label="Create playlist"
            title="Create playlist"
            onClick={() => {
              toggleCollapsed();
              setCreatingPlaylist(true);
            }}
            className="lawaih-sidebar-item"
            style={{
              width: 36,
              height: 36,
              borderRadius: 8,
              border: 'none',
              background: 'transparent',
              color: LAWAIH_TOKENS.textSubdued,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
            }}
          >
            <Ionicons name="add" size={18} color="currentColor" />
          </button>
        </div>
      ) : (
        <>
          <div
            style={{
              padding: '14px 16px 6px 20px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexShrink: 0,
            }}
          >
            <span
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: LAWAIH_TOKENS.textSubdued,
              }}
            >
              Playlists
            </span>
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <button
                type="button"
                aria-label="Create playlist"
                title="Create playlist"
                onClick={() => setCreatingPlaylist((v) => !v)}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 6,
                  border: 'none',
                  background: 'transparent',
                  color: LAWAIH_TOKENS.textSubdued,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="add" size={16} color="currentColor" />
              </button>
              <button
                type="button"
                aria-label={`Sort playlists (${sortOrder === 'recents' ? 'Recents' : 'A–Z'})`}
                title={`Sort: ${sortOrder === 'recents' ? 'Recents' : 'A–Z'}`}
                onClick={() => setSortOrder((s) => (s === 'recents' ? 'az' : 'recents'))}
                style={{
                  width: 24,
                  height: 24,
                  borderRadius: 6,
                  border: 'none',
                  background: 'transparent',
                  color: LAWAIH_TOKENS.textSubdued,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                }}
              >
                <Ionicons name="swap-vertical-outline" size={14} color="currentColor" />
              </button>
            </div>
          </div>

          {creatingPlaylist ? (
            <form onSubmit={handleCreateSubmit} style={{ padding: '4px 14px 8px', flexShrink: 0 }}>
              <input
                type="text"
                value={newPlaylistName}
                onChange={(e) => setNewPlaylistName(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    setCreatingPlaylist(false);
                    setNewPlaylistName('');
                  }
                }}
                placeholder="Playlist name..."
                aria-label="New playlist name"
                autoFocus
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  height: 30,
                  padding: '0 10px',
                  borderRadius: 6,
                  border: '1px solid rgba(111, 179, 179, 0.35)',
                  backgroundColor: LAWAIH_TOKENS.bgFlyout,
                  color: LAWAIH_TOKENS.textPrimary,
                  fontSize: 12.5,
                  outline: 'none',
                }}
              />
            </form>
          ) : null}

          <div
            className="encore-no-scrollbar"
            style={{
              flex: 1,
              minHeight: 0,
              overflowY: 'auto',
              padding: '2px 10px 14px',
              display: 'flex',
              flexDirection: 'column',
              gap: 2,
            }}
          >
            {sortedPlaylists.map((pl) => {
              const plPath = `/playlist/${encodeURIComponent(pl.id)}`;
              const active = currentPath === plPath;
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => onNavigate(plPath)}
                  className="lawaih-sidebar-item"
                  title={pl.name}
                  style={{
                    width: '100%',
                    height: 32,
                    padding: '0 10px',
                    borderRadius: 6,
                    border: 'none',
                    backgroundColor: active ? LAWAIH_TOKENS.bgFlyout : 'transparent',
                    color: active ? LAWAIH_TOKENS.textPrimary : LAWAIH_TOKENS.textSubdued,
                    fontSize: 13,
                    fontWeight: active ? 600 : 400,
                    cursor: 'pointer',
                    textAlign: 'left',
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                    flexShrink: 0,
                    transition: 'background-color 140ms ease, color 140ms ease',
                  }}
                >
                  {pl.name}
                </button>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
};
