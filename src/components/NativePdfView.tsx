import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { ENCORE, isRtlText } from '../constants/encoreTheme';
import { LAWAIH_TOKENS } from '../theme/tokens';

interface NativePdfViewProps {
  uri: string;
  page: number;
  theme: 'dark' | 'sepia' | 'light';
  zoom?: number;
  title: string;
  onLoadComplete: (numPages: number) => void;
  onPageChanged: (page: number, numPages: number) => void;
}

interface OutlineNode {
  title: string;
  pageNumber: number | null;
}

function normalizeSearchableText(input: string): string {
  return String(input || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f\u064B-\u065F\u0670\u06D6-\u06ED]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/[يىئ]/g, 'ی')
    .replace(/[ك]/g, 'ک')
    .replace(/[ةهہ]/g, 'ہ')
    .toLowerCase();
}

/**
 * Pixel-aware Dark/Sepia reading theme applied strictly to canvas pixels:
 * preserves warm illumination and avoids destructive full-iframe CSS hacks.
 */
function applyCanvasReadingTheme(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  theme: 'dark' | 'sepia' | 'light'
) {
  if (theme === 'light') return;
  try {
    const imgData = ctx.getImageData(0, 0, width, height);
    const d = imgData.data;
    if (theme === 'sepia') {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        // Blend white paper gently toward warm parchment (#F4ECD8) while keeping ink crisp
        d[i] = Math.min(255, Math.round(r * 0.96 + 8));
        d[i + 1] = Math.min(255, Math.round(g * 0.92 + 4));
        d[i + 2] = Math.min(255, Math.round(b * 0.82));
      }
    } else if (theme === 'dark') {
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i];
        const g = d[i + 1];
        const b = d[i + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const sat = maxC === 0 ? 0 : (maxC - minC) / maxC;
        // Preserve richly colored illumination/calligraphy while inverting grayscale paper & ink cleanly
        if (sat < 0.24) {
          const lum = 0.299 * r + 0.587 * g + 0.114 * b;
          const inv = Math.round(24 + (255 - lum) * 0.84);
          d[i] = inv;
          d[i + 1] = inv;
          d[i + 2] = inv;
        } else {
          // Softly dim saturated artwork so it sits comfortably on #181818 without negative inversion
          d[i] = Math.round(r * 0.88);
          d[i + 1] = Math.round(g * 0.88);
          d[i + 2] = Math.round(b * 0.88);
        }
      }
    }
    ctx.putImageData(imgData, 0, 0);
  } catch {
    // Fallback if canvas tainted (should not happen via same-origin /api/media)
  }
}

export const NativePdfView: React.FC<NativePdfViewProps> = ({
  uri,
  page,
  theme,
  zoom = 1,
  title,
  onLoadComplete,
  onPageChanged,
}) => {
  const isBlobOrLocal = uri.startsWith('blob:') || uri.startsWith('/');
  const isExternalHttp = uri.startsWith('http://') || uri.startsWith('https://');
  const proxiedPdfUrl = isExternalHttp
    ? `/api/media?url=${encodeURIComponent(uri)}`
    : uri;

  const [pdfDoc, setPdfDoc] = useState<any>(null);
  const [numPages, setNumPages] = useState<number>(0);
  const [loadingDoc, setLoadingDoc] = useState<boolean>(true);
  const [loadingStatus, setLoadingStatus] = useState<string>('Opening book via PDF.js reader...');
  const [showSlowFallbackBar, setShowSlowFallbackBar] = useState<boolean>(false);
  const [reloadAttempt, setReloadAttempt] = useState<number>(0);
  const [renderingPage, setRenderingPage] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [fitMode, setFitMode] = useState<'width' | 'page'>('width');
  const [spreadMode, setSpreadMode] = useState<'single' | 'spread'>('single');
  const [rtlOrder, setRtlOrder] = useState<boolean>(() => isRtlText(title));

  // Drawer panels: Outline (TOC), Thumbnails, In-Book Search
  const [drawerMode, setDrawerMode] = useState<'none' | 'outline' | 'thumbs' | 'search'>('none');
  const [outline, setOutline] = useState<OutlineNode[]>([]);
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [searching, setSearching] = useState<boolean>(false);
  const [searchResults, setSearchResults] = useState<Array<{ page: number; snippet: string }>>([]);
  const [scannedBookDetected, setScannedBookDetected] = useState<boolean>(false);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const primaryCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const secondaryCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const renderTaskRef = useRef<any>(null);
  const renderTask2Ref = useRef<any>(null);

  useEffect(() => {
    setRtlOrder(isRtlText(title));
  }, [title]);

  // 1. Load PDF document via PDF.js byte-range streaming (HTTP 206) with 12s stall watchdog
  //    and automatic fallback to full-stream fetch via /api/media?url=...
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    let cancelled = false;
    let loadedDoc: any = null;
    let activeTask: any = null;
    const abortCtrl = new AbortController();

    setLoadingDoc(true);
    setLoadingStatus('Opening book via PDF.js reader...');
    setShowSlowFallbackBar(false);
    setLoadError(null);
    setPdfDoc(null);
    setNumPages(0);
    setOutline([]);
    setSearchResults([]);
    setScannedBookDetected(false);

    const slowHintTimer = setTimeout(() => {
      if (!cancelled) setShowSlowFallbackBar(true);
    }, 5500);

    const loadWithTimeout = <T,>(promise: Promise<T>, timeoutMs: number, label: string): Promise<T> =>
      new Promise<T>((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error(label)), timeoutMs);
        promise.then(
          (val) => {
            clearTimeout(timer);
            resolve(val);
          },
          (err) => {
            clearTimeout(timer);
            reject(err);
          }
        );
      });

    (async () => {
      try {
        const pdfjsLib: any = await import('pdfjs-dist');
        if (pdfjsLib.GlobalWorkerOptions) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/6.5.438/pdf.worker.min.mjs';
        }

        // Attempt 1: HTTP 206 byte-range streaming (256 KB chunks, 45s budget for slow Archive.org mirrors)
        try {
          const rangeTask = pdfjsLib.getDocument({
            url: proxiedPdfUrl,
            cMapUrl: '/pdfjs/6.5.438/cmaps/',
            cMapPacked: true,
            standardFontDataUrl: '/pdfjs/6.5.438/standard_fonts/',
            disableAutoFetch: true,
            disableStream: false,
            disableRange: false,
            rangeChunkSize: 262144,
            withCredentials: false,
          });
          activeTask = rangeTask;
          loadedDoc = await loadWithTimeout(
            rangeTask.promise,
            45000,
            'PDF byte-range stream stalled (>45s)'
          );
        } catch (rangeErr) {
          if (cancelled) return;
          try {
            activeTask?.destroy?.();
          } catch {
            // ignore cleanup
          }
          // Attempt 2: Automatic fallback to direct full-stream fetch via /api/media?url=...
          setLoadingStatus('Byte-range stream stalled — switching to direct full-stream PDF...');
          setShowSlowFallbackBar(true);

          const fetchTimer = setTimeout(() => abortCtrl.abort(), 28000);
          let pdfBytes: Uint8Array;
          try {
            const resp = await fetch(proxiedPdfUrl, {
              signal: abortCtrl.signal,
              credentials: 'omit',
            });
            if (!resp.ok) {
              throw new Error(`Direct PDF stream returned HTTP ${resp.status}`);
            }
            const buf = await resp.arrayBuffer();
            if (!buf || buf.byteLength < 64) {
              throw new Error('Received empty PDF response');
            }
            pdfBytes = new Uint8Array(buf);
          } finally {
            clearTimeout(fetchTimer);
          }

          if (cancelled) return;
          const directTask = pdfjsLib.getDocument({
            data: pdfBytes,
            disableAutoFetch: false,
            disableStream: true,
          });
          activeTask = directTask;
          loadedDoc = await loadWithTimeout(
            directTask.promise,
            15000,
            rangeErr instanceof Error ? rangeErr.message : 'Could not parse PDF stream'
          );
        }

        if (cancelled) {
          loadedDoc?.destroy?.();
          return;
        }

        setPdfDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        onLoadComplete(loadedDoc.numPages);
        setLoadingDoc(false);
        setShowSlowFallbackBar(false);

        // Extract Outline / Table of Contents asynchronously
        try {
          const rawOutline = await loadedDoc.getOutline();
          if (!cancelled && Array.isArray(rawOutline) && rawOutline.length > 0) {
            const parsed: OutlineNode[] = [];
            const walk = async (items: any[], depth = 0) => {
              for (const item of items) {
                if (parsed.length >= 120) break;
                let destPage: number | null = null;
                try {
                  let dest = item.dest;
                  if (typeof dest === 'string') {
                    dest = await loadedDoc.getDestination(dest);
                  }
                  if (Array.isArray(dest) && dest[0]) {
                    const idx = await loadedDoc.getPageIndex(dest[0]);
                    destPage = idx + 1;
                  }
                } catch {
                  destPage = null;
                }
                parsed.push({
                  title: `${'  '.repeat(Math.min(depth, 2))}${String(item.title || '').trim()}`,
                  pageNumber: destPage,
                });
                if (Array.isArray(item.items) && item.items.length > 0) {
                  await walk(item.items, depth + 1);
                }
              }
            };
            await walk(rawOutline);
            if (!cancelled) setOutline(parsed);
          }
        } catch {
          // Outline optional
        }
      } catch (err: any) {
        if (!cancelled) {
          const msg =
            err?.name === 'AbortError'
              ? 'This volume took too long to stream over the current connection. You can retry or open the direct PDF below.'
              : err?.message ||
                'Unable to stream this PDF right now. You can retry or open the direct PDF below.';
          setLoadError(msg);
          setLoadingDoc(false);
        }
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(slowHintTimer);
      try {
        abortCtrl.abort();
        renderTaskRef.current?.cancel?.();
        renderTask2Ref.current?.cancel?.();
        activeTask?.destroy?.();
        loadedDoc?.destroy?.();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [proxiedPdfUrl, reloadAttempt]);

  // 2. Render active page (and companion page in two-page spread mode) onto high-DPI canvas
  const renderPageToCanvas = useCallback(
    async (
      doc: any,
      pageNum: number,
      canvas: HTMLCanvasElement | null,
      taskSlot: React.MutableRefObject<any>,
      isSpread: boolean
    ) => {
      if (!doc || !canvas || pageNum < 1 || pageNum > doc.numPages) return;
      try {
        taskSlot.current?.cancel?.();
      } catch {
        // Ignore
      }
      const pdfPage = await doc.getPage(pageNum);
      const baseViewport = pdfPage.getViewport({ scale: 1 });
      const stageWidth = Math.max(300, (stageRef.current?.clientWidth || 820) - (isSpread ? 48 : 32));
      const stageHeight = Math.max(420, (stageRef.current?.clientHeight || 720) - 32);

      const targetW = isSpread ? Math.floor((stageWidth - 16) / 2) : Math.min(stageWidth, 880);
      const fitScale =
        fitMode === 'page'
          ? Math.min(targetW / baseViewport.width, stageHeight / baseViewport.height)
          : targetW / baseViewport.width;
      const cssScale = Math.max(0.45, fitScale * zoom);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);

      const viewport = pdfPage.getViewport({ scale: cssScale * dpr });
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      canvas.style.width = `${Math.floor(viewport.width / dpr)}px`;
      canvas.style.height = `${Math.floor(viewport.height / dpr)}px`;

      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const task = pdfPage.render({ canvasContext: ctx, viewport });
      taskSlot.current = task;
      await task.promise;
      applyCanvasReadingTheme(ctx, canvas.width, canvas.height, theme);
    },
    [fitMode, zoom, theme]
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || !pdfDoc || numPages <= 0) return;
    let cancelled = false;
    const clampedPage = Math.max(1, Math.min(numPages, page));
    const showSpread = spreadMode === 'spread' && clampedPage + 1 <= numPages;

    setRenderingPage(true);
    (async () => {
      try {
        await renderPageToCanvas(pdfDoc, clampedPage, primaryCanvasRef.current, renderTaskRef, showSpread);
        if (showSpread && secondaryCanvasRef.current) {
          await renderPageToCanvas(
            pdfDoc,
            clampedPage + 1,
            secondaryCanvasRef.current,
            renderTask2Ref,
            true
          );
        }
      } catch (e: any) {
        if (e?.name !== 'RenderingCancelledException') {
          // Non-fatal render interruption
        }
      } finally {
        if (!cancelled) setRenderingPage(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [pdfDoc, numPages, page, spreadMode, renderPageToCanvas]);

  // 3. In-book text search (with Arabic/Urdu normalization & scanned manuscript detection)
  const runInBookSearch = useCallback(async () => {
    if (!pdfDoc || !searchTerm.trim()) {
      setSearchResults([]);
      return;
    }
    setSearching(true);
    setSearchResults([]);
    setScannedBookDetected(false);

    const needle = normalizeSearchableText(searchTerm.trim());
    const hits: Array<{ page: number; snippet: string }> = [];
    const scanLimit = Math.min(pdfDoc.numPages, 120);
    let pagesWithText = 0;

    for (let p = 1; p <= scanLimit; p += 1) {
      try {
        const pg = await pdfDoc.getPage(p);
        const content = await pg.getTextContent();
        const rawText = (content.items || [])
          .map((it: any) => (typeof it.str === 'string' ? it.str : ''))
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim();
        if (rawText.length >= 12) {
          pagesWithText += 1;
          const norm = normalizeSearchableText(rawText);
          const idx = norm.indexOf(needle);
          if (idx >= 0) {
            const start = Math.max(0, idx - 32);
            const snippet = rawText.slice(start, start + 110);
            hits.push({ page: p, snippet });
            if (hits.length >= 40) break;
          }
        }
      } catch {
        // Continue scanning
      }
    }

    if (pagesWithText === 0) {
      setScannedBookDetected(true);
    }
    setSearchResults(hits);
    setSearching(false);
  }, [pdfDoc, searchTerm]);

  if (Platform.OS !== 'web') {
    return <View style={styles.wrap} />;
  }

  const fg = theme === 'dark' ? '#FFFFFF' : LAWAIH_TOKENS.bgBase;
  const muted = theme === 'dark' ? ENCORE.textSecondary : '#555555';
  const panelBg = theme === 'dark' ? LAWAIH_TOKENS.bgEditorial : theme === 'sepia' ? '#EDE2C7' : '#EFEFEF';
  const borderCol = theme === 'dark' ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.12)';
  const showSpread = spreadMode === 'spread' && page + 1 <= numPages;

  return (
    <div
      style={{
        position: 'relative',
        flex: 1,
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
      }}
    >
      {/* Reader Sub-Toolbar: TOC, Thumbnails, In-Book Search, Fit & Spread */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 8,
          padding: '6px 10px',
          marginBottom: 8,
          borderRadius: 6,
          backgroundColor: panelBg,
          border: `1px solid ${borderCol}`,
          flexShrink: 0,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setDrawerMode((m) => (m === 'outline' ? 'none' : 'outline'))}
            aria-expanded={drawerMode === 'outline'}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 6,
              border: `1px solid ${borderCol}`,
              backgroundColor: drawerMode === 'outline' ? ENCORE.accentGreen : 'transparent',
              color: drawerMode === 'outline' ? LAWAIH_TOKENS.bgVoid : fg,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Ionicons
              name="list-outline"
              size={14}
              color={drawerMode === 'outline' ? LAWAIH_TOKENS.bgVoid : fg}
            />
            <span>Contents{outline.length > 0 ? ` (${outline.length})` : ''}</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerMode((m) => (m === 'thumbs' ? 'none' : 'thumbs'))}
            aria-expanded={drawerMode === 'thumbs'}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 6,
              border: `1px solid ${borderCol}`,
              backgroundColor: drawerMode === 'thumbs' ? ENCORE.accentGreen : 'transparent',
              color: drawerMode === 'thumbs' ? LAWAIH_TOKENS.bgVoid : fg,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Ionicons
              name="grid-outline"
              size={14}
              color={drawerMode === 'thumbs' ? LAWAIH_TOKENS.bgVoid : fg}
            />
            <span>Pages</span>
          </button>

          <button
            type="button"
            onClick={() => setDrawerMode((m) => (m === 'search' ? 'none' : 'search'))}
            aria-expanded={drawerMode === 'search'}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 6,
              border: `1px solid ${borderCol}`,
              backgroundColor: drawerMode === 'search' ? ENCORE.accentGreen : 'transparent',
              color: drawerMode === 'search' ? LAWAIH_TOKENS.bgVoid : fg,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Ionicons
              name="search-outline"
              size={14}
              color={drawerMode === 'search' ? LAWAIH_TOKENS.bgVoid : fg}
            />
            <span>Find</span>
          </button>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={() => setFitMode((m) => (m === 'width' ? 'page' : 'width'))}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 6,
              border: `1px solid ${borderCol}`,
              backgroundColor: 'transparent',
              color: fg,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {fitMode === 'width' ? 'Fit Width' : 'Fit Page'}
          </button>

          <button
            type="button"
            onClick={() => setSpreadMode((s) => (s === 'single' ? 'spread' : 'single'))}
            style={{
              height: 30,
              padding: '0 10px',
              borderRadius: 6,
              border: `1px solid ${borderCol}`,
              backgroundColor: spreadMode === 'spread' ? ENCORE.accentGreen : 'transparent',
              color: spreadMode === 'spread' ? LAWAIH_TOKENS.bgVoid : fg,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {spreadMode === 'spread' ? '2-Page Spread' : 'Single Page'}
          </button>

          {spreadMode === 'spread' ? (
            <button
              type="button"
              onClick={() => setRtlOrder((v) => !v)}
              title="Toggle Arabic/Urdu right-to-left spread order"
              style={{
                height: 30,
                padding: '0 10px',
                borderRadius: 6,
                border: `1px solid ${borderCol}`,
                backgroundColor: 'transparent',
                color: fg,
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {rtlOrder ? 'RTL Spread' : 'LTR Spread'}
            </button>
          ) : null}

          {!isBlobOrLocal ? (
            <a
              href={proxiedPdfUrl}
              download={`${title.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'lawaih-book'}.pdf`}
              style={{
                color: ENCORE.accentGreen,
                fontSize: 12,
                fontWeight: 700,
                textDecoration: 'none',
                padding: '0 6px',
              }}
            >
              Download PDF
            </a>
          ) : null}
        </div>
      </div>

      {/* Main Split Area: Optional Drawer + PDF.js Canvas Stage */}
      <div
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          gap: 12,
          overflow: 'hidden',
        }}
      >
        {drawerMode !== 'none' ? (
          <aside
            aria-label="Book navigation panel"
            style={{
              width: drawerMode === 'search' ? 324 : 268,
              maxWidth: '82vw',
              backgroundColor: panelBg,
              border: `1px solid ${borderCol}`,
              borderRadius: 6,
              padding: 12,
              overflowY: 'auto',
              flexShrink: 0,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <span style={{ color: fg, fontSize: 13, fontWeight: 700 }}>
                {drawerMode === 'outline'
                  ? 'Table of Contents'
                  : drawerMode === 'thumbs'
                  ? numPages > 0
                    ? `Pages (${numPages})`
                    : 'Pages'
                  : 'Search in Book'}
              </span>
              <button
                type="button"
                aria-label="Close panel"
                onClick={() => setDrawerMode('none')}
                style={{
                  background: 'transparent',
                  border: 'none',
                  cursor: 'pointer',
                  padding: 4,
                  display: 'flex',
                }}
              >
                <Ionicons name="close" size={16} color={muted} />
              </button>
            </div>

            {drawerMode === 'outline' ? (
              outline.length === 0 ? (
                <div style={{ color: muted, fontSize: 12.5, lineHeight: 1.6 }}>
                  This manuscript does not contain an embedded PDF outline. Use Pages or Page Jump to navigate.
                </div>
              ) : (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {outline.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      disabled={!item.pageNumber}
                      onClick={() => {
                        if (item.pageNumber) {
                          onPageChanged(item.pageNumber, numPages);
                        }
                      }}
                      dir="auto"
                      style={{
                        textAlign: 'left',
                        background: 'transparent',
                        border: 'none',
                        padding: '6px 8px',
                        borderRadius: 4,
                        color: fg,
                        fontSize: 12.5,
                        cursor: item.pageNumber ? 'pointer' : 'default',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: 8,
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {item.title}
                      </span>
                      {item.pageNumber ? (
                        <span style={{ color: muted, fontVariantNumeric: 'tabular-nums', flexShrink: 0 }}>
                          {item.pageNumber}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              )
            ) : null}

            {drawerMode === 'thumbs' ? (
              <div
                style={{
                  display: 'grid',
                  gridTemplateColumns: 'repeat(3, minmax(0, 1fr))',
                  gap: 6,
                }}
              >
                {Array.from({ length: Math.min(numPages, 300) }, (_, idx) => idx + 1).map((p) => {
                  const active = p === page || (showSpread && p === page + 1);
                  return (
                    <button
                      key={p}
                      type="button"
                      onClick={() => onPageChanged(p, numPages)}
                      style={{
                        height: 36,
                        borderRadius: 4,
                        border: `1px solid ${active ? ENCORE.accentGreen : borderCol}`,
                        backgroundColor: active ? ENCORE.accentGreen : 'transparent',
                        color: active ? LAWAIH_TOKENS.bgVoid : fg,
                        fontSize: 12,
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
                        cursor: 'pointer',
                      }}
                    >
                      {p}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {drawerMode === 'search' ? (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runInBookSearch();
                  }}
                  style={{ display: 'flex', gap: 6 }}
                >
                  <input
                    type="text"
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    placeholder="Search Arabic, Urdu, or English"
                    dir="auto"
                    style={{
                      flex: 1,
                      minWidth: 210,
                      height: 34,
                      borderRadius: 6,
                      border: `1px solid ${borderCol}`,
                      backgroundColor: theme === 'dark' ? LAWAIH_TOKENS.bgBase : '#FFFFFF',
                      color: fg,
                      fontSize: 12.5,
                      padding: '0 10px',
                    }}
                  />
                  <button
                    type="submit"
                    disabled={searching || !pdfDoc}
                    style={{
                      height: 34,
                      padding: '0 12px',
                      borderRadius: 6,
                      border: 'none',
                      backgroundColor: ENCORE.accentGreen,
                      color: LAWAIH_TOKENS.bgVoid,
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: searching || !pdfDoc ? 'not-allowed' : 'pointer',
                      opacity: !pdfDoc ? 0.55 : 1,
                      flexShrink: 0,
                    }}
                  >
                    {searching ? '...' : 'Go'}
                  </button>
                </form>

                {scannedBookDetected ? (
                  <div
                    style={{
                      padding: 10,
                      borderRadius: 6,
                      border: `1px solid ${borderCol}`,
                      color: muted,
                      fontSize: 12,
                      lineHeight: 1.55,
                    }}
                  >
                    Scanned manuscript — text search unavailable for image-only pages.
                  </div>
                ) : searchResults.length > 0 ? (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                    {searchResults.map((hit, i) => (
                      <button
                        key={`${hit.page}-${i}`}
                        type="button"
                        onClick={() => onPageChanged(hit.page, numPages)}
                        style={{
                          textAlign: 'left',
                          padding: 8,
                          borderRadius: 6,
                          border: `1px solid ${borderCol}`,
                          backgroundColor: 'transparent',
                          color: fg,
                          cursor: 'pointer',
                        }}
                      >
                        <div style={{ fontSize: 11.5, fontWeight: 700, color: ENCORE.accentGreen }}>
                          Page {hit.page}
                        </div>
                        <div dir="auto" style={{ fontSize: 12, color: muted, marginTop: 3 }}>
                          {hit.snippet}
                        </div>
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>
            ) : null}
          </aside>
        ) : null}

        {/* Centered High-DPI PDF.js Canvas Viewport */}
        <div
          ref={stageRef}
          style={{
            flex: 1,
            minWidth: 0,
            minHeight: 0,
            overflow: 'auto',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            padding: '8px 4px 24px',
            position: 'relative',
          }}
        >
          {loadingDoc ? (
            <div
              style={{
                width: '100%',
                maxWidth: 720,
                padding: 32,
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                gap: 14,
              }}
            >
              <div
                className="encore-skeleton"
                style={{ width: '100%', height: 24, borderRadius: 4 }}
              />
              <div
                className="encore-skeleton"
                style={{ width: '100%', height: 420, borderRadius: 6 }}
              />
              <div style={{ color: muted, fontSize: 13, textAlign: 'center' }}>
                {loadingStatus}
              </div>
              {showSlowFallbackBar ? (
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, justifyContent: 'center', marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={() => setReloadAttempt((n) => n + 1)}
                    style={{
                      height: 34,
                      padding: '0 16px',
                      borderRadius: 9999,
                      border: `1px solid ${borderCol}`,
                      backgroundColor: panelBg,
                      color: fg,
                      fontSize: 12.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    Retry
                  </button>
                  <a
                    href={proxiedPdfUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      height: 34,
                      padding: '0 16px',
                      borderRadius: 9999,
                      backgroundColor: ENCORE.accentGreen,
                      color: LAWAIH_TOKENS.bgVoid,
                      fontSize: 12.5,
                      fontWeight: 700,
                      textDecoration: 'none',
                      display: 'inline-flex',
                      alignItems: 'center',
                    }}
                  >
                    Open Direct PDF
                  </a>
                </div>
              ) : null}
            </div>
          ) : loadError ? (
            <div
              style={{
                maxWidth: 520,
                marginTop: 40,
                padding: 24,
                borderRadius: 8,
                backgroundColor: panelBg,
                border: `1px solid ${borderCol}`,
                display: 'flex',
                flexDirection: 'column',
                gap: 14,
              }}
            >
              <div style={{ color: fg, fontSize: 16, fontWeight: 700 }}>
                Could not load PDF in reader
              </div>
              <div style={{ color: muted, fontSize: 13.5, lineHeight: 1.6 }}>
                {loadError}
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10 }}>
                <button
                  type="button"
                  onClick={() => setReloadAttempt((n) => n + 1)}
                  style={{
                    height: 36,
                    padding: '0 18px',
                    borderRadius: 9999,
                    border: 'none',
                    backgroundColor: ENCORE.accentGreen,
                    color: LAWAIH_TOKENS.bgVoid,
                    fontSize: 13,
                    fontWeight: 700,
                    cursor: 'pointer',
                  }}
                >
                  Retry
                </button>
                <a
                  href={proxiedPdfUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{
                    height: 36,
                    padding: '0 16px',
                    borderRadius: 9999,
                    border: `1px solid ${borderCol}`,
                    backgroundColor: 'transparent',
                    color: fg,
                    fontSize: 13,
                    fontWeight: 700,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  Open Direct PDF
                </a>
                <a
                  href={proxiedPdfUrl}
                  download={`${title.replace(/[^a-z0-9-_ ]/gi, '').trim() || 'lawaih-book'}.pdf`}
                  style={{
                    height: 36,
                    padding: '0 14px',
                    borderRadius: 9999,
                    color: ENCORE.accentGreen,
                    fontSize: 13,
                    fontWeight: 700,
                    textDecoration: 'none',
                    display: 'inline-flex',
                    alignItems: 'center',
                  }}
                >
                  Download
                </a>
              </div>
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: showSpread && rtlOrder ? 'row-reverse' : 'row',
                alignItems: 'flex-start',
                justifyContent: 'center',
                gap: 14,
                opacity: renderingPage ? 0.72 : 1,
                transition: 'opacity 120ms ease',
              }}
            >
              <canvas
                ref={primaryCanvasRef}
                aria-label={`${title}, page ${page} of ${numPages}`}
                style={{
                  display: 'block',
                  borderRadius: 4,
                  boxShadow: '0 8px 28px rgba(0,0,0,0.38)',
                  backgroundColor: theme === 'dark' ? LAWAIH_TOKENS.bgEditorial : '#FFFFFF',
                }}
              />
              {showSpread ? (
                <canvas
                  ref={secondaryCanvasRef}
                  aria-label={`${title}, page ${page + 1} of ${numPages}`}
                  style={{
                    display: 'block',
                    borderRadius: 4,
                    boxShadow: '0 8px 28px rgba(0,0,0,0.38)',
                    backgroundColor: theme === 'dark' ? LAWAIH_TOKENS.bgEditorial : '#FFFFFF',
                  }}
                />
              ) : null}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    width: '100%',
    height: '100%',
  },
});
