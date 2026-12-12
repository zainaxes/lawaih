import React, { useMemo, useState } from 'react';
import {
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, Z_INDEX } from '../constants/encoreTheme';
import { useLawaih } from '../context/LawaihContext';
import { SmartArtwork } from './SmartArtwork';
import {
  ImportCommitResponse,
  MatchedImportItem,
  commitImportPlaylist,
  matchImportItems,
  parseImportInput,
} from '../services/phase2Service';
import { Track } from '../types/catalog';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface MigrationImporterProps {
  visible: boolean;
  onClose: () => void;
  onComplete?: (summary: {
    playlistId: string;
    playlistTitle: string;
    matchedTracks: Track[];
  }) => void;
}

type InputTab = 'url' | 'picker' | 'text';
type Stage = 'input' | 'matching' | 'review' | 'done';

const CURATED_QUICK_PICKS = [
  'Qari Abdul Basit — Surah Ar-Rahman',
  'Sheikh Mishary Alafasy — Surah Al-Kahf',
  'Sheikh Sudais — Surah Yasin',
  'Qari Siddiq Al-Minshawi — Surah Al-Mulk',
  'Owais Raza Qadri — Naat Sharif',
  'Allama Saqib Raza Mustafai — Bayan',
  'Mufti Akmal — Fiqh & Tafsir',
  'Morning & Evening Azkar',
];

export const MigrationImporter: React.FC<MigrationImporterProps> = ({
  visible,
  onClose,
  onComplete,
}) => {
  const {
    catalog,
    createPlaylist,
    addTrackToPlaylist,
    playTrack,
    refreshHomeRecFeed,
    showToast,
  } = useLawaih();

  const [tab, setTab] = useState<InputTab>('url');
  const [stage, setStage] = useState<Stage>('input');
  const [urlInput, setUrlInput] = useState('');
  const [textInput, setTextInput] = useState('');
  const [selectedCreators, setSelectedCreators] = useState<string[]>([]);
  const [playlistTitle, setPlaylistTitle] = useState('Imported Spiritual Mix');
  const [sourcePlatform, setSourcePlatform] = useState<string>('spotify');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [rawCount, setRawCount] = useState<number>(0);
  const [matches, setMatches] = useState<MatchedImportItem[]>([]);
  const [selectedIdxSet, setSelectedIdxSet] = useState<Set<number>>(new Set());
  const [commitResult, setCommitResult] = useState<ImportCommitResponse | null>(null);
  const [createdLocalPlaylistId, setCreatedLocalPlaylistId] = useState<string | null>(null);
  const [matchedCatalogTracks, setMatchedCatalogTracks] = useState<Track[]>([]);

  const quickScholarOptions = useMemo(() => {
    const fromCatalog = (catalog?.reciters || [])
      .slice(0, 12)
      .map((r) => r.name)
      .filter(Boolean);
    return Array.from(new Set([...fromCatalog, ...CURATED_QUICK_PICKS])).slice(0, 16);
  }, [catalog?.reciters]);

  const tracksById = useMemo(() => {
    const map = new Map<string, Track>();
    (catalog?.tracks || []).forEach((t) => map.set(t.id, t));
    return map;
  }, [catalog?.tracks]);

  const resetAll = () => {
    setStage('input');
    setErrorMsg(null);
    setMatches([]);
    setCommitResult(null);
    setCreatedLocalPlaylistId(null);
    setMatchedCatalogTracks([]);
  };

  const handleClose = () => {
    resetAll();
    onClose();
  };

  const toggleCreator = (name: string) => {
    setSelectedCreators((prev) =>
      prev.includes(name) ? prev.filter((x) => x !== name) : [...prev, name]
    );
  };

  const handleRunParseAndMatch = async () => {
    setErrorMsg(null);
    if (tab === 'url' && !urlInput.trim()) {
      setErrorMsg('Paste a public Spotify, YouTube, or YouTube Music playlist URL.');
      return;
    }
    if (tab === 'picker' && selectedCreators.length === 0) {
      setErrorMsg('Tap at least one Qari, Scholar, or topic.');
      return;
    }
    if (tab === 'text' && !textInput.trim()) {
      setErrorMsg('Paste one or more track, Surah, or scholar names (one per line).');
      return;
    }

    setStage('matching');
    const parsed = await parseImportInput(
      tab === 'url'
        ? { url: urlInput.trim() }
        : tab === 'picker'
        ? { creators: selectedCreators }
        : { rawText: textInput.trim() }
    );

    if (!parsed.ok || !parsed.items || parsed.items.length === 0) {
      setStage('input');
      setErrorMsg(parsed.error || 'Could not extract items from that input.');
      if (parsed.requiresTextFallback) {
        setTab('text');
      }
      return;
    }

    setSourcePlatform(parsed.source_platform || 'text');
    setPlaylistTitle(parsed.playlistTitle || 'Imported on Taffarus');
    setRawCount(parsed.rawCount || parsed.items.length);

    const matched = await matchImportItems(parsed.items, catalog?.tracks || []);
    setMatches(matched.matches || []);
    const initialSelected = new Set<number>();
    (matched.matches || []).forEach((m) => {
      if (m.matched_track_id) initialSelected.add(m.item_idx);
    });
    setSelectedIdxSet(initialSelected);
    setStage('review');
  };

  const handleCommit = async () => {
    const chosenMatches = matches.filter(
      (m) => m.matched_track_id && selectedIdxSet.has(m.item_idx)
    );
    if (chosenMatches.length === 0) {
      setErrorMsg('Select at least one matched track to create your playlist.');
      return;
    }

    setStage('matching');
    const committed = await commitImportPlaylist({
      sourcePlatform,
      playlistTitle: playlistTitle.trim() || 'Imported on Taffarus',
      matches: chosenMatches,
      rawCount: rawCount || matches.length,
    });

    // Save immediately into local Taffarus library playlist so it appears in Sidebar & Library
    const localPl = await createPlaylist(committed.playlistTitle);
    const resolvedTracks: Track[] = [];
    const seenTrackIds = new Set<string>();

    for (const m of chosenMatches) {
      if (!m.matched_track_id || seenTrackIds.has(m.matched_track_id)) continue;
      seenTrackIds.add(m.matched_track_id);
      await addTrackToPlaylist(localPl.id, m.matched_track_id);
      const fromCatalog = tracksById.get(m.matched_track_id);
      if (fromCatalog) {
        resolvedTracks.push(fromCatalog);
      } else if (m.matched_audio_url) {
        resolvedTracks.push({
          id: m.matched_track_id,
          title: m.matched_title || m.raw_title,
          reciter_id: m.matched_reciter_id || 'reciter',
          category_id: m.matched_category_slug || 'quran',
          category_slug: m.matched_category_slug || 'quran',
          genre_tags: [m.matched_category_slug || 'quran'],
          album_or_collection: committed.playlistTitle,
          cover_url: m.matched_artwork_url || null,
          audio_64k_url: m.matched_audio_url,
          audio_320k_url: m.matched_audio_url,
          duration_sec: m.matched_duration_sec || 180,
          is_featured: false,
          is_verified_sunni: true,
          reciter: {
            id: m.matched_reciter_id || 'reciter',
            name: m.matched_reciter_name || 'Verified Sunni Scholar',
            slug: 'scholar',
            verified_badge: true,
            monthly_listeners_display: 'Verified Sunni',
          },
        });
      }
    }

    setCreatedLocalPlaylistId(localPl.id);
    setMatchedCatalogTracks(resolvedTracks);
    setCommitResult(committed);
    refreshHomeRecFeed().catch(() => {});
    setStage('done');
  };

  const handlePlayNow = async () => {
    if (matchedCatalogTracks.length > 0) {
      await playTrack(matchedCatalogTracks[0], matchedCatalogTracks, 0);
      showToast(`Playing "${playlistTitle}" — Autoplay tuned!`);
    }
    if (onComplete && createdLocalPlaylistId) {
      onComplete({
        playlistId: createdLocalPlaylistId,
        playlistTitle,
        matchedTracks: matchedCatalogTracks,
      });
    }
    handleClose();
  };

  if (!visible) return null;

  const exactCount = matches.filter((m) => m.match_tier === 'exact' || m.match_tier === 'fuzzy').length;
  const semanticCount = matches.filter((m) => m.match_tier === 'semantic').length;

  if (Platform.OS === 'web') {
    return (
      <div
        onClick={handleClose}
        style={{
          position: 'fixed',
          inset: 0,
          zIndex: Z_INDEX.MODAL_CONTENT,
          backgroundColor: 'rgba(15, 17, 18, 0.78)',
          backdropFilter: 'blur(8px)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 16,
        }}
      >
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            width: '100%',
            maxWidth: 640,
            maxHeight: '90vh',
            borderRadius: 16,
            backgroundColor: LAWAIH_TOKENS.bgBase,
            border: '1px solid rgba(255,255,255,0.1)',
            boxShadow: '0 28px 80px rgba(0,0,0,0.7)',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          {/* Header */}
          <div
            style={{
              padding: '20px 22px 14px',
              borderBottom: '1px solid rgba(255,255,255,0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Ionicons name="swap-horizontal" size={20} color={ENCORE.accentGreen} />
                <h2 style={{ margin: 0, color: LAWAIH_TOKENS.textPrimary, fontSize: 19, fontWeight: 800 }}>
                  Import from Spotify or YouTube
                </h2>
              </div>
              <p style={{ margin: '4px 0 0', color: ENCORE.textSecondary, fontSize: 13 }}>
                No login needed — migrate playlists or favorite reciters in 15 seconds.
              </p>
            </div>
            <button
              type="button"
              aria-label="Close importer"
              onClick={handleClose}
              style={{
                width: 34,
                height: 34,
                borderRadius: '50%',
                border: 'none',
                backgroundColor: LAWAIH_TOKENS.bgCharcoal,
                color: LAWAIH_TOKENS.textPrimary,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Ionicons name="close" size={18} color="#FFFFFF" />
            </button>
          </div>

          {/* Body */}
          <div
            style={{
              padding: '18px 22px 22px',
              overflowY: 'auto',
              display: 'flex',
              flexDirection: 'column',
              gap: 16,
            }}
          >
            {stage === 'input' ? (
              <>
                {/* 3 Input Mode Tabs */}
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                  {(
                    [
                      { id: 'url', label: 'Paste Playlist URL', icon: 'link-outline' },
                      { id: 'picker', label: 'Quick Qari / Scholar Picker', icon: 'people-outline' },
                      { id: 'text', label: 'Paste Tracklist', icon: 'document-text-outline' },
                    ] as Array<{ id: InputTab; label: string; icon: keyof typeof Ionicons.glyphMap }>
                  ).map((item) => {
                    const active = tab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          setTab(item.id);
                          setErrorMsg(null);
                        }}
                        style={{
                          height: 36,
                          padding: '0 14px',
                          borderRadius: 9999,
                          border: active ? '1px solid rgba(52, 136, 136,0.65)' : '1px solid rgba(255,255,255,0.12)',
                          backgroundColor: active ? 'rgba(52, 136, 136,0.16)' : LAWAIH_TOKENS.bgEditorial,
                          color: active ? ENCORE.accentGreen : '#FFFFFF',
                          fontSize: 13,
                          fontWeight: 700,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          cursor: 'pointer',
                        }}
                      >
                        <Ionicons name={item.icon} size={15} color={active ? ENCORE.accentGreen : ENCORE.textSecondary} />
                        <span>{item.label}</span>
                      </button>
                    );
                  })}
                </div>

                {tab === 'url' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label style={{ color: ENCORE.textSecondary, fontSize: 13, fontWeight: 600 }}>
                      Public Spotify, YouTube, or YouTube Music playlist link
                    </label>
                    <input
                      type="url"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="https://open.spotify.com/playlist/... or https://music.youtube.com/playlist?list=..."
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        height: 46,
                        padding: '0 14px',
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.16)',
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 14,
                        outline: 'none',
                      }}
                    />
                    <span style={{ color: ENCORE.textSubdued, fontSize: 12 }}>
                      Private playlist? Switch to &quot;Paste Tracklist&quot; or &quot;Quick Picker&quot; anytime.
                    </span>
                  </div>
                ) : null}

                {tab === 'picker' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <span style={{ color: ENCORE.textSecondary, fontSize: 13, fontWeight: 600 }}>
                      Tap reciters, scholars, or topics you listen to on Spotify / YouTube:
                    </span>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
                      {quickScholarOptions.map((name) => {
                        const selected = selectedCreators.includes(name);
                        return (
                          <button
                            key={name}
                            type="button"
                            onClick={() => toggleCreator(name)}
                            style={{
                              padding: '8px 13px',
                              borderRadius: 9999,
                              border: selected
                                ? '1px solid rgba(52, 136, 136,0.75)'
                                : '1px solid rgba(255,255,255,0.12)',
                              backgroundColor: selected ? 'rgba(52, 136, 136,0.2)' : LAWAIH_TOKENS.bgEditorial,
                              color: selected ? ENCORE.accentGreen : '#FFFFFF',
                              fontSize: 12.5,
                              fontWeight: 700,
                              cursor: 'pointer',
                            }}
                          >
                            {selected ? '✓ ' : '+ '}
                            {name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                {tab === 'text' ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <label style={{ color: ENCORE.textSecondary, fontSize: 13, fontWeight: 600 }}>
                      Paste track titles, Surahs, or scholar names (one per line)
                    </label>
                    <textarea
                      rows={6}
                      value={textInput}
                      onChange={(e) => setTextInput(e.target.value)}
                      placeholder={
                        'Surah Ar-Rahman - Qari Abdul Basit\nSurah Al-Mulk - Sheikh Sudais\nEmotional Quran Recitation for Anxiety\nOwais Raza Qadri - Ya Nabi Salam Alayka'
                      }
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        padding: 12,
                        borderRadius: 10,
                        border: '1px solid rgba(255,255,255,0.16)',
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 13.5,
                        lineHeight: 1.5,
                        resize: 'vertical',
                        outline: 'none',
                      }}
                    />
                  </div>
                ) : null}

                {errorMsg ? (
                  <div
                    style={{
                      padding: '10px 12px',
                      borderRadius: 8,
                      backgroundColor: 'rgba(233,20,41,0.14)',
                      border: '1px solid rgba(233,20,41,0.4)',
                      color: '#FCA5A5',
                      fontSize: 13,
                      fontWeight: 600,
                    }}
                  >
                    {errorMsg}
                  </div>
                ) : null}

                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={handleClose}
                    style={{
                      height: 42,
                      padding: '0 18px',
                      borderRadius: 9999,
                      border: '1px solid rgba(255,255,255,0.14)',
                      backgroundColor: 'transparent',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleRunParseAndMatch}
                    style={{
                      height: 42,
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
                    Match to Taffarus Catalog
                  </button>
                </div>
              </>
            ) : null}

            {stage === 'matching' ? (
              <div
                style={{
                  padding: '44px 16px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  gap: 12,
                  textAlign: 'center',
                }}
              >
                <Ionicons name="sparkles" size={34} color={ENCORE.accentGreen} />
                <span style={{ color: LAWAIH_TOKENS.textPrimary, fontSize: 17, fontWeight: 800 }}>
                  Matching to verified Ahl-us-Sunnah catalog…
                </span>
                <span style={{ color: ENCORE.textSecondary, fontSize: 13 }}>
                  Normalizing Arabic/Urdu spelling variants & computing your taste vector
                </span>
              </div>
            ) : null}

            {stage === 'review' ? (
              <>
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 12,
                    flexWrap: 'wrap',
                  }}
                >
                  <div style={{ flex: 1, minWidth: 200 }}>
                    <label style={{ display: 'block', color: ENCORE.textSubdued, fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                      NEW TAFFARUS PLAYLIST NAME
                    </label>
                    <input
                      type="text"
                      value={playlistTitle}
                      onChange={(e) => setPlaylistTitle(e.target.value)}
                      style={{
                        width: '100%',
                        boxSizing: 'border-box',
                        height: 38,
                        padding: '0 12px',
                        borderRadius: 8,
                        border: '1px solid rgba(255,255,255,0.14)',
                        backgroundColor: LAWAIH_TOKENS.bgEditorial,
                        color: LAWAIH_TOKENS.textPrimary,
                        fontSize: 14,
                        fontWeight: 700,
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <span
                      style={{
                        padding: '6px 10px',
                        borderRadius: 8,
                        backgroundColor: 'rgba(52, 136, 136,0.14)',
                        color: ENCORE.accentGreen,
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      {exactCount} Direct
                    </span>
                    <span
                      style={{
                        padding: '6px 10px',
                        borderRadius: 8,
                        backgroundColor: 'rgba(61,145,244,0.16)',
                        color: '#93C5FD',
                        fontSize: 12,
                        fontWeight: 800,
                      }}
                    >
                      {semanticCount} Spiritual Match
                    </span>
                  </div>
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 320, overflowY: 'auto' }}>
                  {matches.map((m) => {
                    const checked = selectedIdxSet.has(m.item_idx);
                    const hasMatch = Boolean(m.matched_track_id);
                    return (
                      <div
                        key={m.item_idx}
                        onClick={() => {
                          if (!hasMatch) return;
                          setSelectedIdxSet((prev) => {
                            const next = new Set(prev);
                            if (next.has(m.item_idx)) next.delete(m.item_idx);
                            else next.add(m.item_idx);
                            return next;
                          });
                        }}
                        style={{
                          padding: 10,
                          borderRadius: 10,
                          backgroundColor: hasMatch ? '#1A1A1A' : 'rgba(255,255,255,0.03)',
                          border: checked
                            ? '1px solid rgba(52, 136, 136,0.4)'
                            : '1px solid rgba(255,255,255,0.07)',
                          display: 'flex',
                          alignItems: 'center',
                          gap: 12,
                          cursor: hasMatch ? 'pointer' : 'default',
                          opacity: hasMatch ? 1 : 0.55,
                        }}
                      >
                        <Ionicons
                          name={checked ? 'checkbox' : 'square-outline'}
                          size={20}
                          color={checked ? ENCORE.accentGreen : ENCORE.textSubdued}
                        />
                        {hasMatch ? (
                          <SmartArtwork
                            uri={m.matched_artwork_url}
                            title={m.matched_title || m.raw_title}
                            categoryHint={m.matched_category_slug || 'quran'}
                            size={42}
                            borderRadius={6}
                          />
                        ) : null}
                        <div style={{ flex: 1, minWidth: 0 }}>
                          <div
                            style={{
                              color: LAWAIH_TOKENS.textPrimary,
                              fontSize: 13.5,
                              fontWeight: 700,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {m.matched_title || m.raw_title}
                          </div>
                          <div
                            style={{
                              color: ENCORE.textSecondary,
                              fontSize: 12,
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {hasMatch
                              ? `${m.matched_reciter_name || 'Verified Scholar'} • From: ${m.raw_title}`
                              : `Unmatched: ${m.raw_title}`}
                          </div>
                        </div>
                        <span
                          style={{
                            padding: '4px 8px',
                            borderRadius: 6,
                            fontSize: 11,
                            fontWeight: 700,
                            whiteSpace: 'nowrap',
                            backgroundColor:
                              m.match_tier === 'semantic'
                                ? 'rgba(61,145,244,0.18)'
                                : hasMatch
                                ? 'rgba(52, 136, 136,0.16)'
                                : 'rgba(255,255,255,0.08)',
                            color:
                              m.match_tier === 'semantic'
                                ? '#93C5FD'
                                : hasMatch
                                ? ENCORE.accentGreen
                                : ENCORE.textSubdued,
                          }}
                        >
                          {m.match_label}
                        </span>
                      </div>
                    );
                  })}
                </div>

                {errorMsg ? (
                  <div style={{ color: '#FCA5A5', fontSize: 13, fontWeight: 600 }}>{errorMsg}</div>
                ) : null}

                <div style={{ display: 'flex', justifyContent: 'space-between', gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => setStage('input')}
                    style={{
                      height: 42,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: '1px solid rgba(255,255,255,0.16)',
                      backgroundColor: 'transparent',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 13,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Back
                  </button>
                  <button
                    type="button"
                    onClick={handleCommit}
                    style={{
                      height: 42,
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
                    Create Playlist & Tune My Feed ({selectedIdxSet.size})
                  </button>
                </div>
              </>
            ) : null}

            {stage === 'done' && commitResult ? (
              <div
                style={{
                  padding: '28px 16px 12px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: 14,
                }}
              >
                <div
                  style={{
                    width: 64,
                    height: 64,
                    borderRadius: '50%',
                    backgroundColor: 'rgba(52, 136, 136,0.18)',
                    border: '1px solid rgba(52, 136, 136,0.5)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  <Ionicons name="checkmark-done" size={34} color={ENCORE.accentGreen} />
                </div>
                <h3 style={{ margin: 0, color: LAWAIH_TOKENS.textPrimary, fontSize: 21, fontWeight: 800 }}>
                  Welcome Home to Taffarus
                </h3>
                <p style={{ margin: 0, color: ENCORE.textSecondary, fontSize: 14, maxWidth: 440, lineHeight: 1.5 }}>
                  {commitResult.summaryText}
                </p>
                <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
                  <button
                    type="button"
                    onClick={handlePlayNow}
                    style={{
                      height: 46,
                      padding: '0 26px',
                      borderRadius: 9999,
                      border: 'none',
                      backgroundColor: ENCORE.accentGreen,
                      color: LAWAIH_TOKENS.bgVoid,
                      fontSize: 15,
                      fontWeight: 800,
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 8,
                      cursor: 'pointer',
                      boxShadow: '0 0 24px rgba(52, 136, 136,0.4)',
                    }}
                  >
                    <Ionicons name="play" size={18} color={LAWAIH_TOKENS.bgVoid} />
                    <span>Play Now</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleClose}
                    style={{
                      height: 46,
                      padding: '0 20px',
                      borderRadius: 9999,
                      border: '1px solid rgba(255,255,255,0.18)',
                      backgroundColor: 'transparent',
                      color: LAWAIH_TOKENS.textPrimary,
                      fontSize: 14,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Done
                  </button>
                </div>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    );
  }

  // Native Modal fallback
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <View style={nativeStyles.backdrop}>
        <View style={nativeStyles.sheet}>
          <View style={nativeStyles.header}>
            <Text style={nativeStyles.heading}>Import from Spotify / YouTube</Text>
            <TouchableOpacity onPress={handleClose}>
              <Ionicons name="close" size={22} color="#FFFFFF" />
            </TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={{ gap: 12 }}>
            <TextInput
              value={tab === 'url' ? urlInput : textInput}
              onChangeText={tab === 'url' ? setUrlInput : setTextInput}
              placeholder="Paste public Spotify/YouTube playlist URL or track names"
              placeholderTextColor="#888"
              style={nativeStyles.input}
            />
            {errorMsg ? <Text style={nativeStyles.error}>{errorMsg}</Text> : null}
            <TouchableOpacity style={nativeStyles.primaryBtn} onPress={handleRunParseAndMatch}>
              <Text style={nativeStyles.primaryBtnText}>Match to Taffarus</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const nativeStyles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.8)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: LAWAIH_TOKENS.bgBase,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    maxHeight: '85%',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  heading: {
    color: LAWAIH_TOKENS.textPrimary,
    fontSize: 18,
    fontWeight: '800',
  },
  input: {
    backgroundColor: LAWAIH_TOKENS.bgElevated,
    color: LAWAIH_TOKENS.textPrimary,
    borderRadius: 10,
    padding: 12,
    fontSize: 14,
  },
  error: {
    color: '#FCA5A5',
    fontSize: 13,
  },
  primaryBtn: {
    height: 46,
    borderRadius: 999,
    backgroundColor: ENCORE.accentGreen,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryBtnText: {
    color: LAWAIH_TOKENS.bgVoid,
    fontSize: 15,
    fontWeight: '800',
  },
});
