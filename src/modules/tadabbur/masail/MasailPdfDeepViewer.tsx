/**
 * Taffarus Tadabbur Phase 4 — Range-Streaming PDF.js Deep-Link Viewer
 *
 * Route:
 *   /tadabbur/masail/book/:pdfId
 *     ?page={pdf_page_index}
 *     &endPage={pdf_end_page_index}
 *     &bbox={x0,y0,x1,y1}
 *     &overflowBbox={x0,y0,x1,y1}
 *     &maslaId={id}
 *     &printedPage={p}
 *     &bookTitle={title}
 *     &r2Key={r2_key}
 *     &returnTo={relative_masail_search_url}
 *
 * Streams only the needed byte ranges from Cloudflare R2 (`disableAutoFetch: true`,
 * `rangeChunkSize: 65536`), renders a HiDPI canvas for sharp Urdu Nastaliq, overlays
 * the exact normalized `[0..1]` amber highlight box with a gentle 2.5s pulse, and
 * falls back cleanly to the cached verbatim Masla text whenever the PDF cannot load.
 */

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { TadabburColorScheme } from '../tadabburState';
import { useSavedMasail } from '../vaults/useTadabburVaults';
import { findFallbackMasailById } from './masailFallbackCatalog';
import {
  classifyRulingTone,
  formatMasailCitationLabel,
  formatRulingLabel,
  parseNormalizedBbox,
  resolveSafeR2PdfUrl,
  type NormalizedBBox,
} from './types';

export interface MasailPdfDeepViewerProps {
  theme: TadabburColorScheme;
  pdfId: string;
  targetPage: number;
  endPage?: number;
  bboxRaw?: string;
  overflowBboxRaw?: string;
  maslaId?: string;
  printedPage?: string;
  bookTitle?: string;
  r2Key?: string;
  returnTo?: string;
  onNavigateRelative: (relativePath: string) => void;
}

interface CachedMaslaSnapshot {
  id: string;
  title_en: string;
  title_ur?: string | null;
  short_answer_en: string;
  verbatim_text: string;
  language: 'en' | 'ur';
  ruling_tag?: string | null;
  category_slug: string;
  subcategory_slug: string;
  citationLabel: string;
}

const PDF_LOAD_TIMEOUT_MS = 22000;
const MIN_ZOOM = 0.7;
const MAX_ZOOM = 2.4;

function readCachedMasla(maslaId?: string): CachedMaslaSnapshot | null {
  if (!maslaId) return null;
  try {
    const raw = window.sessionStorage?.getItem(`lawaih_masail_cache_${maslaId}`);
    if (raw) {
      const parsed = JSON.parse(raw) as CachedMaslaSnapshot;
      if (parsed && parsed.id) return parsed;
    }
  } catch {
    // ignore storage errors
  }

  const fallback = findFallbackMasailById(maslaId);
  if (fallback) {
    return {
      id: fallback.id,
      title_en: fallback.title_en,
      title_ur: fallback.title_ur,
      short_answer_en: fallback.short_answer_en,
      verbatim_text: fallback.verbatim_text,
      language: fallback.language,
      ruling_tag: fallback.ruling_tag,
      category_slug: fallback.category_slug,
      subcategory_slug: fallback.subcategory_slug,
      citationLabel: formatMasailCitationLabel(fallback),
    };
  }
  return null;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error(label)), ms);
    promise.then(
      (value) => {
        window.clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export const MasailPdfDeepViewer: React.FC<MasailPdfDeepViewerProps> = ({
  theme,
  pdfId,
  targetPage,
  endPage,
  bboxRaw,
  overflowBboxRaw,
  maslaId,
  printedPage,
  bookTitle,
  r2Key,
  returnTo,
  onNavigateRelative,
}) => {
  const safeTargetPage = Number.isInteger(targetPage) && targetPage >= 1 ? targetPage : 1;
  const primaryBbox = useMemo(() => parseNormalizedBbox(bboxRaw), [bboxRaw]);
  const overflowBbox = useMemo(() => parseNormalizedBbox(overflowBboxRaw), [overflowBboxRaw]);
  const cachedMasla = useMemo(() => readCachedMasla(maslaId), [maslaId]);
  const safePdfUrl = useMemo(() => resolveSafeR2PdfUrl(pdfId, r2Key), [pdfId, r2Key]);

  const savedMasail = useSavedMasail();
  const isSaved = maslaId ? savedMasail.isSaved(maslaId) : false;

  const [currentPage, setCurrentPage] = useState<number>(safeTargetPage);
  const [totalPages, setTotalPages] = useState<number>(0);
  const [zoomMode, setZoomMode] = useState<'fit' | 'manual'>('fit');
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [containerWidth, setContainerWidth] = useState<number>(720);
  const [pageCssSize, setPageCssSize] = useState<{ width: number; height: number } | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [errorMessage, setErrorMessage] = useState<string>('');
  const [reloadNonce, setReloadNonce] = useState<number>(0);
  const [pulseActive, setPulseActive] = useState<boolean>(true);
  const [scrolledAwayFromHighlight, setScrolledAwayFromHighlight] = useState<boolean>(false);

  const pdfDocRef = useRef<any>(null);
  const renderTaskRef = useRef<any>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportScrollRef = useRef<HTMLDivElement | null>(null);
  const highlightBoxRef = useRef<HTMLDivElement | null>(null);
  const hasAutoCenteredRef = useRef<boolean>(false);

  const isLight = theme === 'light';
  const canvasBg = isLight ? '#F3F2EE' : '#0B0C0D';
  const chromeBg = isLight ? '#FAF9F6' : '#121316';
  const surfaceBg = isLight ? '#FFFFFF' : '#18181B';
  const border = isLight ? 'rgba(17,18,18,0.1)' : 'rgba(255,255,255,0.09)';
  const textPrimary = isLight ? '#111212' : '#F4F4F5';
  const textSecondary = isLight ? '#4E5252' : '#A4A8A8';
  const textMuted = isLight ? '#727676' : '#7B8185';
  const accent = '#14B8A6';

  const activeBbox: NormalizedBBox | null = useMemo(() => {
    if (currentPage === safeTargetPage) return primaryBbox;
    if (endPage && currentPage === endPage && overflowBbox) return overflowBbox;
    return null;
  }, [currentPage, safeTargetPage, primaryBbox, endPage, overflowBbox]);

  // Reset current page if route target changes
  useEffect(() => {
    setCurrentPage(safeTargetPage);
    hasAutoCenteredRef.current = false;
    setPulseActive(true);
  }, [safeTargetPage, pdfId]);

  // Turn off pulse after 2.5s entry animation
  useEffect(() => {
    if (!pulseActive) return;
    const timer = window.setTimeout(() => setPulseActive(false), 2600);
    return () => window.clearTimeout(timer);
  }, [pulseActive]);

  // Measure viewport container width for Fit Width scaling
  useEffect(() => {
    const el = viewportScrollRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = Math.max(280, Math.min(920, el.clientWidth - 28));
      setContainerWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver !== 'undefined') {
      const observer = new ResizeObserver(updateWidth);
      observer.observe(el);
      return () => observer.disconnect();
    }
    window.addEventListener('resize', updateWidth);
    return () => window.removeEventListener('resize', updateWidth);
  }, []);

  // Load PDF document via HTTP 206 Byte-Range Streaming
  useEffect(() => {
    let cancelled = false;
    let loadingTask: any = null;

    setStatus('loading');
    setErrorMessage('');
    setTotalPages(0);
    setPageCssSize(null);
    hasAutoCenteredRef.current = false;

    const loadDoc = async () => {
      try {
        const pdfjsLib: any = await import('pdfjs-dist');
        if (pdfjsLib.GlobalWorkerOptions) {
          pdfjsLib.GlobalWorkerOptions.workerSrc = '/pdfjs/6.5.438/pdf.worker.min.mjs';
        }

        loadingTask = pdfjsLib.getDocument({
          url: safePdfUrl,
          cMapUrl: '/pdfjs/6.5.438/cmaps/',
          cMapPacked: true,
          standardFontDataUrl: '/pdfjs/6.5.438/standard_fonts/',
          disableAutoFetch: true,
          disableStream: false,
          disableRange: false,
          rangeChunkSize: 65536,
          withCredentials: false,
        });

        const doc: any = await withTimeout<any>(
          loadingTask.promise,
          PDF_LOAD_TIMEOUT_MS,
          'Book PDF is currently unreachable or not uploaded to R2 yet.'
        );

        if (cancelled) {
          doc?.destroy?.();
          return;
        }

        pdfDocRef.current = doc;
        const numPages = Number(doc.numPages) || 1;
        setTotalPages(numPages);
        setCurrentPage((prev) => Math.max(1, Math.min(numPages, prev)));
        setStatus('ready');
      } catch (err: any) {
        if (cancelled) return;
        setErrorMessage(
          err?.message || 'Unable to stream this book page right now. Showing verified verbatim text.'
        );
        setStatus('error');
      }
    };

    loadDoc();

    return () => {
      cancelled = true;
      try {
        renderTaskRef.current?.cancel?.();
      } catch {
        // ignore
      }
      try {
        loadingTask?.destroy?.();
      } catch {
        // ignore
      }
      try {
        pdfDocRef.current?.destroy?.();
      } catch {
        // ignore
      }
      pdfDocRef.current = null;
    };
  }, [safePdfUrl, reloadNonce]);

  const scrollToHighlightCenter = useCallback(() => {
    const scroller = viewportScrollRef.current;
    const box = highlightBoxRef.current;
    if (!scroller || !box) return;
    const scrollerRect = scroller.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    const relativeTop = boxRect.top - scrollerRect.top + scroller.scrollTop;
    const targetScrollTop = Math.max(
      0,
      relativeTop - scroller.clientHeight / 2 + boxRect.height / 2
    );
    scroller.scrollTo({ top: targetScrollTop, behavior: 'smooth' });
    setScrolledAwayFromHighlight(false);
  }, []);

  // Render active page to HiDPI <canvas>
  useEffect(() => {
    if (status !== 'ready' || !pdfDocRef.current || !canvasRef.current) return;
    let cancelled = false;

    const renderPage = async () => {
      try {
        if (renderTaskRef.current) {
          try {
            renderTaskRef.current.cancel();
          } catch {
            // ignore
          }
          renderTaskRef.current = null;
        }

        const doc = pdfDocRef.current;
        const boundedPage = Math.max(1, Math.min(doc.numPages || 1, currentPage));
        const pdfPage = await doc.getPage(boundedPage);
        if (cancelled) return;

        const baseViewport = pdfPage.getViewport({ scale: 1 });
        const fitScale = containerWidth / Math.max(1, baseViewport.width);
        const cssScale = zoomMode === 'fit' ? fitScale : fitScale * zoomScale;
        const cssViewport = pdfPage.getViewport({ scale: cssScale });

        const dpr = Math.min(2.5, Math.max(1, window.devicePixelRatio || 1));
        const renderViewport = pdfPage.getViewport({ scale: cssScale * dpr });

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        canvas.width = Math.ceil(renderViewport.width);
        canvas.height = Math.ceil(renderViewport.height);
        canvas.style.width = `${Math.round(cssViewport.width)}px`;
        canvas.style.height = `${Math.round(cssViewport.height)}px`;

        setPageCssSize({
          width: Math.round(cssViewport.width),
          height: Math.round(cssViewport.height),
        });

        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        const task = pdfPage.render({
          canvasContext: ctx,
          viewport: renderViewport,
          canvas,
        });
        renderTaskRef.current = task;
        await task.promise;

        if (!cancelled && !hasAutoCenteredRef.current && currentPage === safeTargetPage && primaryBbox) {
          hasAutoCenteredRef.current = true;
          window.requestAnimationFrame(() => {
            scrollToHighlightCenter();
          });
        }
      } catch (err: any) {
        if (cancelled || err?.name === 'RenderingCancelledException') return;
        setErrorMessage(err?.message || 'Failed to render PDF page.');
        setStatus('error');
      }
    };

    renderPage();
    return () => {
      cancelled = true;
    };
  }, [
    status,
    currentPage,
    containerWidth,
    zoomMode,
    zoomScale,
    safeTargetPage,
    primaryBbox,
    scrollToHighlightCenter,
  ]);

  // Track whether user scrolled away from the highlight box
  const handleViewportScroll = useCallback(() => {
    const scroller = viewportScrollRef.current;
    const box = highlightBoxRef.current;
    if (!scroller || !box || currentPage !== safeTargetPage) {
      return;
    }
    const scrollerRect = scroller.getBoundingClientRect();
    const boxRect = box.getBoundingClientRect();
    const outOfView = boxRect.bottom < scrollerRect.top + 24 || boxRect.top > scrollerRect.bottom - 24;
    setScrolledAwayFromHighlight(outOfView);
  }, [currentPage, safeTargetPage]);

  const handleBack = useCallback(() => {
    const safeReturn =
      returnTo && returnTo.startsWith('/masail') ? returnTo : '/masail';
    onNavigateRelative(safeReturn);
  }, [onNavigateRelative, returnTo]);

  const handleToggleSave = useCallback(() => {
    if (!maslaId) return;
    savedMasail.toggleSave({
      id: maslaId,
      title: cachedMasla?.title_en || bookTitle || 'Saved Ruling',
      shortAnswer: cachedMasla?.short_answer_en || '',
      rulingTag: cachedMasla?.ruling_tag || undefined,
      categorySlug: cachedMasla?.category_slug || 'masail',
      categoryLabel: cachedMasla?.category_slug || 'Masail',
      subcategorySlug: cachedMasla?.subcategory_slug || 'general',
      subcategoryLabel: cachedMasla?.subcategory_slug || 'General',
      citationLabel:
        cachedMasla?.citationLabel ||
        `${bookTitle || pdfId}${printedPage ? ` · p. ${printedPage}` : ''}`,
      pdfId,
      pdfPageIndex: safeTargetPage,
    });
  }, [savedMasail, maslaId, cachedMasla, bookTitle, printedPage, pdfId, safeTargetPage]);

  const handleJumpBackToRuling = useCallback(() => {
    setPulseActive(true);
    if (currentPage !== safeTargetPage) {
      hasAutoCenteredRef.current = false;
      setCurrentPage(safeTargetPage);
    } else {
      scrollToHighlightCenter();
    }
  }, [currentPage, safeTargetPage, scrollToHighlightCenter]);

  const showJumpBack =
    status === 'ready' &&
    (currentPage !== safeTargetPage || (Boolean(primaryBbox) && scrolledAwayFromHighlight));

  const displayBookTitle = bookTitle || cachedMasla?.citationLabel.split('·')[0]?.trim() || pdfId;
  const pageIndicator = printedPage
    ? `Printed p. ${printedPage} · PDF ${currentPage}${totalPages ? ` / ${totalPages}` : ''}`
    : `PDF ${currentPage}${totalPages ? ` / ${totalPages}` : ''}`;

  const rulingTone = cachedMasla?.ruling_tag ? classifyRulingTone(cachedMasla.ruling_tag) : null;
  const toneColor =
    rulingTone === 'rose'
      ? isLight
        ? '#BE123C'
        : '#FDA4AF'
      : rulingTone === 'amber'
      ? isLight
        ? '#B45309'
        : '#FCD34D'
      : isLight
      ? '#047857'
      : '#6EE7B7';

  return (
    <div
      data-testid="masail-pdf-viewer"
      style={{
        flex: 1,
        minHeight: 0,
        width: '100%',
        backgroundColor: canvasBg,
        color: textPrimary,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        position: 'relative',
      }}
    >
      {/* Inline keyframe for the gentle 2.5s entry pulse on the highlight box */}
      <style>{`
        @keyframes masailHighlightPulse {
          0% { box-shadow: 0 0 0 0 rgba(217, 169, 78, 0.55); background-color: rgba(217, 169, 78, 0.34); }
          50% { box-shadow: 0 0 0 8px rgba(217, 169, 78, 0.08); background-color: rgba(217, 169, 78, 0.24); }
          100% { box-shadow: 0 0 0 0 rgba(217, 169, 78, 0); background-color: rgba(217, 169, 78, 0.24); }
        }
      `}</style>

      {/* Top Sticky Toolbar */}
      <header
        style={{
          minHeight: 54,
          flexShrink: 0,
          padding: '8px clamp(12px, 3vw, 24px)',
          borderBottom: `1px solid ${border}`,
          backgroundColor: chromeBg,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          boxSizing: 'border-box',
        }}
      >
        <button
          type="button"
          data-testid="masail-pdf-back-btn"
          aria-label="Back to Masail search results"
          onClick={handleBack}
          style={{
            minHeight: 36,
            padding: '0 8px',
            borderRadius: 8,
            border: 'none',
            background: 'transparent',
            color: textSecondary,
            fontSize: 13.5,
            fontWeight: 500,
            cursor: 'pointer',
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            flexShrink: 0,
          }}
        >
          <span aria-hidden="true">←</span>
          <span>Masail</span>
        </button>

        <div
          style={{
            minWidth: 0,
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            textAlign: 'center',
            gap: 2,
          }}
        >
          <div
            data-testid="masail-pdf-book-title"
            style={{
              fontSize: 13.5,
              fontWeight: 600,
              color: textPrimary,
              maxWidth: '100%',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
          >
            {displayBookTitle}
          </div>
          <div
            data-testid="masail-pdf-page-indicator"
            style={{
              fontSize: 11.5,
              color: textMuted,
              fontVariantNumeric: 'tabular-nums',
              whiteSpace: 'nowrap',
            }}
          >
            {pageIndicator}
          </div>
        </div>

        {maslaId ? (
          <button
            type="button"
            data-testid="masail-pdf-save-btn"
            aria-pressed={isSaved}
            onClick={handleToggleSave}
            style={{
              minHeight: 34,
              padding: '0 12px',
              borderRadius: 8,
              border: `1px solid ${isSaved ? accent : border}`,
              backgroundColor: isSaved
                ? isLight
                  ? 'rgba(20, 184, 166, 0.12)'
                  : 'rgba(20, 184, 166, 0.18)'
                : surfaceBg,
              color: isSaved ? (isLight ? '#0F766E' : '#5EEAD4') : textPrimary,
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
              flexShrink: 0,
              whiteSpace: 'nowrap',
            }}
          >
            {isSaved ? 'Saved' : 'Save Masla'}
          </button>
        ) : (
          <div style={{ width: 64, flexShrink: 0 }} />
        )}
      </header>

      {/* Main Scrollable PDF / Fallback Viewport */}
      <div
        ref={viewportScrollRef}
        onScroll={handleViewportScroll}
        style={{
          flex: 1,
          minHeight: 0,
          overflow: 'auto',
          padding: '16px 14px 92px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          boxSizing: 'border-box',
        }}
      >
        {status === 'loading' && (
          <div
            data-testid="masail-pdf-loading"
            style={{
              width: '100%',
              maxWidth: 680,
              padding: '48px 20px',
              borderRadius: 12,
              backgroundColor: surfaceBg,
              border: `1px solid ${border}`,
              textAlign: 'center',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 10,
            }}
          >
            <div style={{ fontSize: 14.5, fontWeight: 600, color: textPrimary }}>
              Streaming exact book page…
            </div>
            <div style={{ fontSize: 12.5, color: textMuted }}>
              Loading only byte-range chunks for {pageIndicator}
            </div>
          </div>
        )}

        {status === 'ready' && (
          <div
            data-testid="masail-pdf-canvas-wrapper"
            style={{
              position: 'relative',
              width: pageCssSize?.width || 'auto',
              height: pageCssSize?.height || 'auto',
              backgroundColor: '#FFFFFF',
              borderRadius: 6,
              boxShadow: '0 10px 30px rgba(0, 0, 0, 0.35)',
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            <canvas
              ref={canvasRef}
              style={{
                display: 'block',
              }}
            />

            {/* Exact Normalized [0..1] Amber Highlight Overlay */}
            {activeBbox && (
              <div
                ref={highlightBoxRef}
                data-testid="masail-pdf-highlight-box"
                aria-label="Highlighted ruling on book page"
                style={{
                  position: 'absolute',
                  left: `${activeBbox[0] * 100}%`,
                  top: `${activeBbox[1] * 100}%`,
                  width: `${(activeBbox[2] - activeBbox[0]) * 100}%`,
                  height: `${(activeBbox[3] - activeBbox[1]) * 100}%`,
                  backgroundColor: 'rgba(217, 169, 78, 0.24)',
                  border: '1.5px solid rgba(217, 169, 78, 0.75)',
                  borderRadius: 4,
                  pointerEvents: 'none',
                  boxSizing: 'border-box',
                  animation: pulseActive ? 'masailHighlightPulse 2.5s ease-out 1' : 'none',
                }}
              />
            )}
          </div>
        )}

        {status === 'error' && (
          <article
            data-testid="masail-pdf-fallback-card"
            style={{
              width: '100%',
              maxWidth: 720,
              borderRadius: 12,
              backgroundColor: surfaceBg,
              border: `1px solid ${border}`,
              padding: '20px clamp(16px, 3vw, 24px)',
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              boxSizing: 'border-box',
            }}
          >
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                flexWrap: 'wrap',
              }}
            >
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: isLight ? '#B45309' : '#FCD34D',
                }}
              >
                PDF stream offline — showing verified verbatim text
              </span>
              <button
                type="button"
                data-testid="masail-pdf-retry-btn"
                onClick={() => setReloadNonce((n) => n + 1)}
                style={{
                  minHeight: 34,
                  padding: '0 12px',
                  borderRadius: 8,
                  border: `1px solid ${accent}`,
                  backgroundColor: isLight
                    ? 'rgba(20, 184, 166, 0.1)'
                    : 'rgba(20, 184, 166, 0.16)',
                  color: isLight ? '#0F766E' : '#5EEAD4',
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                Retry PDF
              </button>
            </div>

            {cachedMasla ? (
              <>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                  {cachedMasla.ruling_tag && (
                    <span
                      style={{
                        alignSelf: 'flex-start',
                        fontSize: 11.5,
                        fontWeight: 600,
                        color: toneColor,
                      }}
                    >
                      {formatRulingLabel(cachedMasla.ruling_tag)}
                    </span>
                  )}
                  <h2
                    style={{
                      margin: 0,
                      fontSize: 17,
                      fontWeight: 650,
                      color: textPrimary,
                      lineHeight: 1.4,
                    }}
                  >
                    {cachedMasla.title_en}
                  </h2>
                  {cachedMasla.title_ur && (
                    <div
                      dir="rtl"
                      lang="ur"
                      style={{
                        fontSize: 17,
                        lineHeight: 1.9,
                        color: textSecondary,
                        unicodeBidi: 'isolate',
                      }}
                    >
                      {cachedMasla.title_ur}
                    </div>
                  )}
                </div>

                {cachedMasla.short_answer_en && (
                  <p
                    style={{
                      margin: 0,
                      fontSize: 14.5,
                      lineHeight: 1.65,
                      color: textPrimary,
                    }}
                  >
                    {cachedMasla.short_answer_en}
                  </p>
                )}

                <div
                  dir={cachedMasla.language === 'ur' ? 'rtl' : 'ltr'}
                  lang={cachedMasla.language}
                  data-testid="masail-pdf-fallback-verbatim"
                  style={{
                    padding: '14px 16px',
                    borderRadius: 10,
                    backgroundColor: isLight ? 'rgba(17,18,18,0.03)' : 'rgba(255,255,255,0.03)',
                    border: `1px solid ${border}`,
                    fontSize: cachedMasla.language === 'ur' ? 16 : 13.5,
                    lineHeight: cachedMasla.language === 'ur' ? 2.0 : 1.75,
                    color: textSecondary,
                    whiteSpace: 'pre-wrap',
                    unicodeBidi: 'isolate',
                  }}
                >
                  {cachedMasla.verbatim_text}
                </div>

                <div style={{ fontSize: 12.5, color: textMuted }}>
                  Source: {cachedMasla.citationLabel} ({pageIndicator})
                </div>
              </>
            ) : (
              <div style={{ fontSize: 13.5, color: textSecondary, lineHeight: 1.6 }}>
                {errorMessage || 'Could not load the book PDF right now.'}
                <div style={{ marginTop: 8, fontSize: 12, color: textMuted }}>
                  Reference: {displayBookTitle} ({pageIndicator})
                </div>
              </div>
            )}
          </article>
        )}
      </div>

      {/* Floating Bottom Controls */}
      <div
        data-testid="masail-pdf-bottom-bar"
        style={{
          position: 'absolute',
          left: '50%',
          bottom: 'max(14px, env(safe-area-inset-bottom, 0px))',
          transform: 'translateX(-50%)',
          zIndex: 30,
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: '6px 8px',
          borderRadius: 12,
          backgroundColor: isLight ? 'rgba(255,255,255,0.96)' : 'rgba(24,24,27,0.95)',
          border: `1px solid ${border}`,
          boxShadow: '0 8px 28px rgba(0,0,0,0.38)',
          maxWidth: 'calc(100% - 20px)',
          overflowX: 'auto',
        }}
      >
        <button
          type="button"
          data-testid="masail-pdf-prev-btn"
          disabled={status !== 'ready' || currentPage <= 1}
          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
          style={{
            minHeight: 34,
            padding: '0 10px',
            borderRadius: 7,
            border: `1px solid ${border}`,
            backgroundColor: 'transparent',
            color: textPrimary,
            fontSize: 12.5,
            fontWeight: 500,
            cursor: status === 'ready' && currentPage > 1 ? 'pointer' : 'default',
            opacity: status === 'ready' && currentPage > 1 ? 1 : 0.4,
            whiteSpace: 'nowrap',
          }}
        >
          Prev
        </button>

        <button
          type="button"
          data-testid="masail-pdf-next-btn"
          disabled={status !== 'ready' || (totalPages > 0 && currentPage >= totalPages)}
          onClick={() =>
            setCurrentPage((p) => (totalPages > 0 ? Math.min(totalPages, p + 1) : p + 1))
          }
          style={{
            minHeight: 34,
            padding: '0 10px',
            borderRadius: 7,
            border: `1px solid ${border}`,
            backgroundColor: 'transparent',
            color: textPrimary,
            fontSize: 12.5,
            fontWeight: 500,
            cursor:
              status === 'ready' && (!totalPages || currentPage < totalPages)
                ? 'pointer'
                : 'default',
            opacity: status === 'ready' && (!totalPages || currentPage < totalPages) ? 1 : 0.4,
            whiteSpace: 'nowrap',
          }}
        >
          Next
        </button>

        <div style={{ width: 1, height: 20, backgroundColor: border, margin: '0 2px' }} />

        <button
          type="button"
          data-testid="masail-pdf-zoom-out"
          aria-label="Zoom out"
          disabled={status !== 'ready'}
          onClick={() => {
            setZoomMode('manual');
            setZoomScale((z) => Math.max(MIN_ZOOM, Number((z - 0.15).toFixed(2))));
          }}
          style={{
            minWidth: 34,
            minHeight: 34,
            borderRadius: 7,
            border: `1px solid ${border}`,
            backgroundColor: 'transparent',
            color: textPrimary,
            fontSize: 15,
            cursor: status === 'ready' ? 'pointer' : 'default',
            opacity: status === 'ready' ? 1 : 0.4,
          }}
        >
          −
        </button>

        <button
          type="button"
          data-testid="masail-pdf-fit-width"
          disabled={status !== 'ready'}
          onClick={() => {
            setZoomMode('fit');
            setZoomScale(1);
          }}
          style={{
            minHeight: 34,
            padding: '0 10px',
            borderRadius: 7,
            border: `1px solid ${zoomMode === 'fit' ? accent : border}`,
            backgroundColor: 'transparent',
            color: zoomMode === 'fit' ? (isLight ? '#0F766E' : '#5EEAD4') : textPrimary,
            fontSize: 12,
            fontWeight: 500,
            cursor: status === 'ready' ? 'pointer' : 'default',
            opacity: status === 'ready' ? 1 : 0.4,
            whiteSpace: 'nowrap',
          }}
        >
          Fit Width
        </button>

        <button
          type="button"
          data-testid="masail-pdf-zoom-in"
          aria-label="Zoom in"
          disabled={status !== 'ready'}
          onClick={() => {
            setZoomMode('manual');
            setZoomScale((z) => Math.min(MAX_ZOOM, Number((z + 0.15).toFixed(2))));
          }}
          style={{
            minWidth: 34,
            minHeight: 34,
            borderRadius: 7,
            border: `1px solid ${border}`,
            backgroundColor: 'transparent',
            color: textPrimary,
            fontSize: 15,
            cursor: status === 'ready' ? 'pointer' : 'default',
            opacity: status === 'ready' ? 1 : 0.4,
          }}
        >
          +
        </button>

        {showJumpBack && (
          <>
            <div style={{ width: 1, height: 20, backgroundColor: border, margin: '0 2px' }} />
            <button
              type="button"
              data-testid="masail-pdf-jump-back-btn"
              onClick={handleJumpBackToRuling}
              style={{
                minHeight: 34,
                padding: '0 12px',
                borderRadius: 7,
                border: '1px solid rgba(217, 169, 78, 0.7)',
                backgroundColor: 'rgba(217, 169, 78, 0.18)',
                color: isLight ? '#92400E' : '#FDE68A',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
                whiteSpace: 'nowrap',
              }}
            >
              Jump Back to Ruling
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default MasailPdfDeepViewer;
