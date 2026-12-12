/**
 * Lawaih Global 13-Language Offline Quran Pack Manager Modal
 * (`src/modules/quran/OfflinePacksModal.tsx`)
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TadabburThemeTokens } from '../tadabbur/tadabburState';
import {
  globalQuranLoader,
  type EditionDownloadProgress,
  type StorageEstimateSummary,
} from './globalLoader';
import {
  GLOBAL_QURAN_LANGUAGE_BY_CODE,
  type GlobalManifestEditionEntry,
  type GlobalQuranManifest,
  type GlobalQuranPackKind,
} from './verifiedRegistryShared';

export interface OfflinePacksModalProps {
  open: boolean;
  palette: TadabburThemeTokens;
  manifest: GlobalQuranManifest | null;
  onOfflineStatusChanged?: (offlineReadyIds: Set<string>) => void;
  onClose: () => void;
}

const SANS_FONT = "'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, sans-serif";

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

interface PackRowItem {
  readonly kind: GlobalQuranPackKind;
  readonly edition: GlobalManifestEditionEntry;
}

export const OfflinePacksModal: React.FC<OfflinePacksModalProps> = ({
  open,
  palette,
  manifest,
  onOfflineStatusChanged,
  onClose,
}) => {
  const [category, setCategory] = useState<GlobalQuranPackKind>('translations');
  const [progressMap, setProgressMap] = useState<Record<string, EditionDownloadProgress>>({});
  const [storageInfo, setStorageInfo] = useState<StorageEstimateSummary | null>(null);
  const controllersRef = useRef<Record<string, AbortController>>({});

  const rowsByCategory = useMemo<Record<GlobalQuranPackKind, PackRowItem[]>>(() => {
    if (!manifest) {
      return { translations: [], tafsir: [], asbab: [] };
    }
    return {
      translations: manifest.translations.map((edition) => ({ kind: 'translations', edition })),
      tafsir: manifest.tafsirs.map((edition) => ({ kind: 'tafsir', edition })),
      asbab: manifest.asbab.map((edition) => ({ kind: 'asbab', edition })),
    };
  }, [manifest]);

  const allRows = useMemo(
    () => [
      ...rowsByCategory.translations,
      ...rowsByCategory.tafsir,
      ...rowsByCategory.asbab,
    ],
    [rowsByCategory]
  );

  const refreshStatuses = useCallback(async () => {
    if (!manifest) return;
    const entries = await Promise.all(
      allRows.map(async (row) => {
        const status = await globalQuranLoader.getOfflinePackStatus(
          row.kind,
          row.edition.id,
          manifest
        );
        return [row.edition.id, status] as const;
      })
    );
    const nextMap: Record<string, EditionDownloadProgress> = {};
    const ready = new Set<string>();
    for (const [id, st] of entries) {
      nextMap[id] = st;
      if (st.status === 'offline_ready') ready.add(id);
    }
    setProgressMap(nextMap);
    onOfflineStatusChanged?.(ready);
    const est = await globalQuranLoader.getStorageEstimate();
    setStorageInfo(est);
  }, [manifest, allRows, onOfflineStatusChanged]);

  useEffect(() => {
    if (open && manifest) {
      void refreshStatuses();
    }
  }, [open, manifest, refreshStatuses]);

  const handleDownload = async (row: PackRowItem) => {
    const id = row.edition.id;
    controllersRef.current[id]?.abort();
    const controller = new AbortController();
    controllersRef.current[id] = controller;

    const finalProgress = await globalQuranLoader.downloadEditionOffline(row.kind, id, {
      concurrency: 4,
      signal: controller.signal,
      onProgress: (p) => {
        setProgressMap((prev) => ({ ...prev, [id]: p }));
      },
    });

    delete controllersRef.current[id];
    setProgressMap((prev) => {
      const next = { ...prev, [id]: finalProgress };
      const ready = new Set<string>();
      for (const [key, val] of Object.entries(next)) {
        if (val.status === 'offline_ready') ready.add(key);
      }
      onOfflineStatusChanged?.(ready);
      return next;
    });
    const est = await globalQuranLoader.getStorageEstimate();
    setStorageInfo(est);
  };

  const handleCancel = (editionId: string) => {
    controllersRef.current[editionId]?.abort();
    delete controllersRef.current[editionId];
  };

  const handleDelete = async (row: PackRowItem) => {
    const id = row.edition.id;
    handleCancel(id);
    await globalQuranLoader.deleteEditionOffline(row.kind, id);
    await refreshStatuses();
  };

  if (!open) return null;

  const activeRows = rowsByCategory[category];

  return (
    <div
      data-testid="offline-packs-modal"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 92,
        backgroundColor: palette.modalBackdrop,
        backdropFilter: 'blur(18px)',
        WebkitBackdropFilter: 'blur(18px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        fontFamily: SANS_FONT,
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Offline Quran Language Pack Manager"
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(660px, 100%)',
          maxHeight: '84vh',
          backgroundColor: palette.surface,
          border: `1px solid ${palette.borderStrong}`,
          borderRadius: 12,
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 64px rgba(0, 0, 0, 0.45)',
        }}
      >
        <div
          style={{
            padding: '14px 18px',
            borderBottom: `1px solid ${palette.border}`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <span style={{ fontSize: 15, fontWeight: 600, color: palette.text }}>
              Offline Quran Language Packs
            </span>
            <span style={{ fontSize: 12, color: palette.textMuted }}>
              Download complete 114-Surah packs to IndexedDB for Airplane-Mode reading
            </span>
          </div>
          <button
            type="button"
            data-testid="offline-packs-close"
            aria-label="Close offline pack manager"
            onClick={onClose}
            style={{
              background: 'transparent',
              border: 'none',
              color: palette.textSecondary,
              fontSize: 20,
              lineHeight: 1,
              padding: '4px 6px',
              cursor: 'pointer',
            }}
          >
            ×
          </button>
        </div>

        <div
          style={{
            padding: '10px 18px',
            borderBottom: `1px solid ${palette.border}`,
            display: 'flex',
            flexWrap: 'wrap',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            backgroundColor: palette.surfaceSubtle,
          }}
        >
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            {(
              [
                ['translations', `Translations (${rowsByCategory.translations.length})`],
                ['tafsir', `Tafseer (${rowsByCategory.tafsir.length})`],
                ['asbab', `Shan-e-Nuzul (${rowsByCategory.asbab.length})`],
              ] as const
            ).map(([cat, label]) => {
              const active = category === cat;
              return (
                <button
                  key={cat}
                  type="button"
                  data-testid={`offline-tab-${cat}`}
                  onClick={() => setCategory(cat)}
                  style={{
                    height: 28,
                    padding: '0 10px',
                    borderRadius: 6,
                    border: `1px solid ${active ? palette.accent : palette.border}`,
                    backgroundColor: active ? palette.accentSoft : palette.surface,
                    color: active ? palette.accentText : palette.textSecondary,
                    fontSize: 12,
                    fontWeight: active ? 600 : 500,
                    cursor: 'pointer',
                  }}
                >
                  {label}
                </button>
              );
            })}
          </div>

          <span
            data-testid="offline-storage-estimate"
            className="tabular-nums"
            style={{ fontSize: 11.5, color: palette.textMuted }}
          >
            {storageInfo?.supported
              ? `Storage: ${formatBytes(storageInfo.usageBytes)} used / ${formatBytes(storageInfo.quotaBytes)} available`
              : 'IndexedDB Offline Cache Active'}
          </span>
        </div>

        <div
          style={{
            padding: '14px 18px 20px',
            overflowY: 'auto',
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          {!manifest ? (
            <div style={{ padding: '24px 0', textAlign: 'center', color: palette.textMuted, fontSize: 13 }}>
              Loading R2 manifest...
            </div>
          ) : (
            activeRows.map((row) => {
              const st = progressMap[row.edition.id];
              const downloaded = st?.downloadedSurahs ?? 0;
              const total = st?.totalSurahs ?? Math.max(1, row.edition.surahsAvailable || 114);
              const pct = Math.min(100, Math.round((downloaded / Math.max(1, total)) * 100));
              const isDownloading = st?.status === 'downloading';
              const isReady = st?.status === 'offline_ready';
              const isPartial = !isReady && !isDownloading && downloaded > 0;
              const langName = GLOBAL_QURAN_LANGUAGE_BY_CODE[row.edition.lang]?.name ?? row.edition.lang.toUpperCase();

              return (
                <div
                  key={row.edition.id}
                  data-testid={`offline-pack-row-${row.edition.id}`}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 9,
                    border: `1px solid ${isReady ? palette.accent : palette.border}`,
                    backgroundColor: palette.surfaceSubtle,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 12,
                      flexWrap: 'wrap',
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span style={{ fontSize: 13.5, fontWeight: 600, color: palette.text }}>
                        {langName} · {row.edition.title}
                      </span>
                      <span style={{ fontSize: 11.5, color: palette.textMuted }}>
                        {row.edition.scholar} · {row.edition.school} · {formatBytes(row.edition.totalBytesGz)} ({row.edition.surahsAvailable} Surahs)
                      </span>
                    </div>

                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      {isReady ? (
                        <>
                          <span
                            data-testid={`offline-status-${row.edition.id}`}
                            style={{ fontSize: 11.5, fontWeight: 600, color: palette.accentText }}
                          >
                            Offline Ready
                          </span>
                          <button
                            type="button"
                            data-testid={`offline-delete-${row.edition.id}`}
                            onClick={() => void handleDelete(row)}
                            style={{
                              height: 28,
                              padding: '0 10px',
                              borderRadius: 6,
                              border: `1px solid ${palette.border}`,
                              backgroundColor: palette.surface,
                              color: palette.textSecondary,
                              fontSize: 11.5,
                              fontWeight: 500,
                              cursor: 'pointer',
                            }}
                          >
                            Remove
                          </button>
                        </>
                      ) : isDownloading ? (
                        <>
                          <span
                            data-testid={`offline-status-${row.edition.id}`}
                            className="tabular-nums"
                            style={{ fontSize: 11.5, fontWeight: 600, color: palette.accentText }}
                          >
                            {downloaded}/{total}
                          </span>
                          <button
                            type="button"
                            data-testid={`offline-cancel-${row.edition.id}`}
                            onClick={() => handleCancel(row.edition.id)}
                            style={{
                              height: 28,
                              padding: '0 10px',
                              borderRadius: 6,
                              border: `1px solid ${palette.border}`,
                              backgroundColor: palette.surface,
                              color: palette.textSecondary,
                              fontSize: 11.5,
                              fontWeight: 500,
                              cursor: 'pointer',
                            }}
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <>
                          <span
                            data-testid={`offline-status-${row.edition.id}`}
                            className="tabular-nums"
                            style={{ fontSize: 11.5, color: palette.textMuted }}
                          >
                            {isPartial ? `Paused ${downloaded}/${total}` : 'Not Downloaded'}
                          </span>
                          <button
                            type="button"
                            data-testid={`offline-download-${row.edition.id}`}
                            onClick={() => void handleDownload(row)}
                            style={{
                              height: 28,
                              padding: '0 11px',
                              borderRadius: 6,
                              border: `1px solid ${palette.accent}`,
                              backgroundColor: palette.accentSoft,
                              color: palette.accentText,
                              fontSize: 11.5,
                              fontWeight: 600,
                              cursor: 'pointer',
                            }}
                          >
                            {isPartial ? 'Resume' : `Download All ${total} Surahs`}
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isDownloading || isPartial ? (
                    <div
                      style={{
                        width: '100%',
                        height: 4,
                        borderRadius: 99,
                        backgroundColor: palette.border,
                        overflow: 'hidden',
                      }}
                    >
                      <div
                        style={{
                          width: `${pct}%`,
                          height: '100%',
                          backgroundColor: palette.accent,
                          transition: 'width 140ms ease',
                        }}
                      />
                    </div>
                  ) : null}

                  {st?.status === 'error' && st.errorMessage ? (
                    <span style={{ fontSize: 11.5, color: '#ef4444' }}>
                      {st.errorMessage}
                    </span>
                  ) : null}
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
