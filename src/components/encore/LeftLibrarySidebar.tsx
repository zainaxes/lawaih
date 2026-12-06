import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { ENCORE } from '../../constants/encoreTheme';
import { useLawaih } from '../../context/LawaihContext';
import { Track } from '../../types/catalog';
import { SmartArtwork } from '../SmartArtwork';
import { CoverMosaic } from './CoverMosaic';

type SidebarFilter = 'all' | 'playlists' | 'scholars' | 'books' | 'offline';

interface LeftLibrarySidebarProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onOpenLawaihPlus?: () => void;
}

export const LeftLibrarySidebar: React.FC<LeftLibrarySidebarProps> = ({
  currentPath,
  onNavigate,
  onOpenLawaihPlus,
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
  const [sortOrder, setSortOrder] = useState<'recents' | 'alpha'>('recents');
  const chipRailRef = useRef<HTMLDivElement | null>(null);
  const [canScrollChipsRight, setCanScrollChipsRight] = useState(false);
  const [canScrollChipsLeft, setCanScrollChipsLeft] = useState(false);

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
    return () => cancelAnimationFrame(id);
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
          <button
            type="button"
            aria-label="Create playlist"
            onClick={handleCreatePlaylist}
            className="encore-sidebar-row"
            style={{
              width: 32,
              height: 32,
              borderRadius: '50%',
              border: 'none',
              background: 'transparent',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: ENCORE.textSecondary,
              cursor: 'pointer',
            }}
          >
            <Ionicons name="add" size={20} color={ENCORE.textSecondary} />
          </button>
        ) : null}
      </div>

      {/* Filter Chips (all 4 chips fit cleanly without mid-letter clipping) */}
      {!collapsed ? (
        <div
          style={{
            position: 'relative',
            padding: '0 12px 10px',
            flexShrink: 0,
          }}
        >
          <div
            ref={chipRailRef}
            onScroll={updateChipScrollState}
            className="encore-no-scrollbar"
            style={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 5,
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
                    height: 27,
                    padding: '0 9px',
                    borderRadius: ENCORE.radiusPill,
                    border: 'none',
                    backgroundColor: active ? ENCORE.textPrimary : ENCORE.bgChip,
                    color: active ? ENCORE.bgBlack : ENCORE.textPrimary,
                    fontSize: 11.5,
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
          }}
        >
          {miniSearchOpen ? (
            <div
              style={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                backgroundColor: ENCORE.bgElevated,
                borderRadius: 4,
                padding: '4px 8px',
              }}
            >
              <Ionicons name="search" size={14} color={ENCORE.textSecondary} />
              <input
                type="text"
                value={miniQuery}
                onChange={(e) => setMiniQuery(e.target.value)}
                placeholder="Search in Your Library"
                autoFocus
                style={{
                  flex: 1,
                  minWidth: 0,
                  border: 'none',
                  outline: 'none',
                  background: 'transparent',
                  color: ENCORE.textPrimary,
                  fontSize: 12,
                }}
              />
              <button
                type="button"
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
                }}
              >
                <Ionicons name="close" size={14} color={ENCORE.textSecondary} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              aria-label="Search in Your Library"
              onClick={() => setMiniSearchOpen(true)}
              className="encore-icon-hover"
              style={{
                background: 'transparent',
                border: 'none',
                padding: 4,
                cursor: 'pointer',
                display: 'flex',
                color: ENCORE.textSecondary,
              }}
            >
              <Ionicons name="search" size={16} color="currentColor" />
            </button>
          )}

          <button
            type="button"
            onClick={() =>
              setSortOrder((s) => (s === 'recents' ? 'alpha' : 'recents'))
            }
            className="encore-icon-hover"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: 'transparent',
              border: 'none',
              color: ENCORE.textSecondary,
              fontSize: 13,
              cursor: 'pointer',
              padding: 4,
              whiteSpace: 'nowrap',
            }}
          >
            <span>{sortOrder === 'recents' ? 'Recents' : 'A–Z'}</span>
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
        {/* Primary Nav: Lamhat (Vertical 15–45s Reflection Clips) */}
        {matchesQ('Lamhat') ? (
          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/lamhat' || currentPath.startsWith('/lamhat?')}
            title="Lamhat"
            subtitle="15–45s reflection clips"
            onClick={() => onNavigate('/lamhat')}
            thumb={
              <div
                style={{
                  position: 'relative',
                  width: 48,
                  height: 48,
                  borderRadius: 4,
                  background: 'linear-gradient(135deg, #1ED760 0%, #0E4D2A 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons
                  name={
                    currentPath === '/lamhat' || currentPath.startsWith('/lamhat?')
                      ? 'play-circle'
                      : 'play-circle-outline'
                  }
                  size={24}
                  color="#FFFFFF"
                />
                {followedScholarIds.length > 0 && currentPath !== '/lamhat' ? (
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
                  background: 'linear-gradient(135deg, #1E5A3E 0%, #0D291C 100%)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="heart" size={20} color={ENCORE.textPrimary} />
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
            subtitle="Classical PDF Library · 10k+ titles"
            onClick={() => onNavigate('/books')}
            thumb={
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 4,
                  backgroundColor: '#243447',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="book" size={20} color={ENCORE.textPrimary} />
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
            subtitle={`Offline · ${totalOffline} saved`}
            onClick={() => onNavigate('/offline')}
            thumb={
              <div
                style={{
                  width: 48,
                  height: 48,
                  borderRadius: 4,
                  backgroundColor: '#1E3A2F',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="arrow-down-circle" size={22} color={ENCORE.accentGreen} />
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
                  uri={rec.avatar_url}
                  title={rec.name}
                  size={48}
                  borderRadius={24}
                />
              }
            />
          ))}

        {/* Books when filtered to Books */}
        {filter === 'books' &&
          displayBooks.map((book) => (
            <SidebarRow
              key={book.id}
              collapsed={collapsed}
              active={currentPath === `/book/${encodeURIComponent(book.id)}`}
              title={book.title}
              subtitle={`Book · ${book.author?.name || 'Sunni Scholar'}`}
              onClick={() => onNavigate(`/book/${encodeURIComponent(book.id)}`)}
              thumb={
                <SmartArtwork
                  uri={book.cover_url}
                  title={book.title}
                  subtitle={book.author?.name}
                  size={48}
                  borderRadius={4}
                />
              }
            />
          ))}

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
          offlineBooks.map((ob) => (
            <SidebarRow
              key={`offline-book-${ob.bookId}`}
              collapsed={collapsed}
              active={currentPath === `/book/${encodeURIComponent(ob.bookId)}`}
              title={ob.book.title}
              subtitle={`Offline PDF · ${ob.book.author?.name || 'Sunni Scholar'}`}
              onClick={() => onNavigate(`/book/${encodeURIComponent(ob.bookId)}`)}
              thumb={
                <SmartArtwork
                  uri={ob.book.cover_url}
                  title={ob.book.title}
                  subtitle={ob.book.author?.name}
                  size={48}
                  borderRadius={4}
                />
              }
            />
          ))}

        {/* Phase 3: Community, Social & Studio */}
        <div
          style={{
            marginTop: 'auto',
            paddingTop: 12,
            borderTop: `1px solid ${ENCORE.borderSubtle}`,
          }}
        >
          {!collapsed ? (
            <div
              style={{
                padding: '4px 10px 6px',
                color: ENCORE.textSubdued,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: 0.6,
              }}
            >
              Community &amp; Insights
            </div>
          ) : null}

          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/halqah' || currentPath.startsWith('/halqah/')}
            title="Live Halqah"
            subtitle="Synced listening rooms"
            onClick={() => onNavigate('/halqah')}
            compact
            thumb={
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 4,
                  backgroundColor: 'rgba(30,215,96,0.16)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="radio-outline" size={18} color={ENCORE.accentGreen} />
              </div>
            }
          />
          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/blend' || currentPath.startsWith('/blend/')}
            title="Lawaih Blend"
            subtitle="Fuse taste with a friend"
            onClick={() => onNavigate('/blend')}
            compact
            thumb={
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 4,
                  backgroundColor: 'rgba(61,145,244,0.16)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="sparkles-outline" size={18} color="#7CC4FF" />
              </div>
            }
          />
          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/recap' || currentPath.startsWith('/recap/')}
            title="Reflection Recap"
            subtitle="Monthly & Ramadan stats"
            onClick={() => onNavigate('/recap')}
            compact
            thumb={
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 4,
                  backgroundColor: 'rgba(245,158,11,0.16)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="bar-chart-outline" size={18} color="#F59E0B" />
              </div>
            }
          />
          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/studio'}
            title="Creator Studio"
            subtitle="Algo tiers, clips & payouts"
            onClick={() => onNavigate('/studio')}
            compact
            thumb={
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 4,
                  backgroundColor: ENCORE.bgElevated,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="analytics-outline" size={18} color={ENCORE.textPrimary} />
              </div>
            }
          />
          {onOpenLawaihPlus ? (
            <SidebarRow
              collapsed={collapsed}
              active={false}
              title="Lawaih Plus"
              subtitle="Support Sunni scholars"
              onClick={onOpenLawaihPlus}
              compact
              thumb={
                <div
                  style={{
                    width: 36,
                    height: 36,
                    borderRadius: 4,
                    backgroundColor: 'rgba(30,215,96,0.16)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    flexShrink: 0,
                  }}
                >
                  <Ionicons name="heart-circle-outline" size={18} color={ENCORE.accentGreen} />
                </div>
              }
            />
          ) : null}
        </div>

        {/* Clean Bottom Group: Companion Tools */}
        <div
          style={{
            marginTop: 8,
            paddingTop: 12,
            borderTop: `1px solid ${ENCORE.borderSubtle}`,
          }}
        >
          {!collapsed ? (
            <div
              style={{
                padding: '4px 10px 6px',
                color: ENCORE.textSubdued,
                fontSize: 11,
                fontWeight: 700,
                letterSpacing: 0.6,
              }}
            >
              Companion Tools
            </div>
          ) : null}

          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/tools/salah'}
            title="Salah & Qibla"
            subtitle="Daily prayer schedule"
            onClick={() => onNavigate('/tools/salah')}
            compact
            thumb={
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 4,
                  backgroundColor: ENCORE.bgElevated,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="compass-outline" size={18} color={ENCORE.textPrimary} />
              </div>
            }
          />
          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/tools/tasbih'}
            title="Digital Tasbih"
            subtitle="Zikr counter"
            onClick={() => onNavigate('/tools/tasbih')}
            compact
            thumb={
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 4,
                  backgroundColor: ENCORE.bgElevated,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="radio-button-on-outline" size={18} color={ENCORE.textPrimary} />
              </div>
            }
          />
          <SidebarRow
            collapsed={collapsed}
            active={currentPath === '/tools/hijri'}
            title="Hijri Calendar"
            subtitle="Islamic dates & events"
            onClick={() => onNavigate('/tools/hijri')}
            compact
            thumb={
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: 4,
                  backgroundColor: ENCORE.bgElevated,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  flexShrink: 0,
                }}
              >
                <Ionicons name="calendar-outline" size={18} color={ENCORE.textPrimary} />
              </div>
            }
          />
        </div>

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
                  href="https://creators.lawaih.zainaxes.com/"
                  className="encore-link-hover"
                  style={{
                    color: ENCORE.accentGreen,
                    fontSize: 12,
                    fontWeight: 700,
                    textDecoration: 'none',
                  }}
                >
                  Lawaih for Creators
                </a>
              ) : (
                <button
                  type="button"
                  onClick={() => onNavigate('/creators')}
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
