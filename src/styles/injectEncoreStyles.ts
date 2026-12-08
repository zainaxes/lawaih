import { Platform } from 'react-native';
import { LAWAIH_CSS_VARS_DECLARATION } from '../theme/tokens';
import { Z_INDEX_CSS_VARS_DECLARATION } from '../theme/zIndex';

let injected = false;

export function injectEncoreStyles(): void {
  if (Platform.OS !== 'web' || typeof document === 'undefined' || injected) {
    return;
  }
  injected = true;

  // 1. Load Google Fonts (Plus Jakarta Sans + Arabic/Quran + Urdu)
  if (!document.getElementById('lawaih-encore-fonts')) {
    const pre1 = document.createElement('link');
    pre1.rel = 'preconnect';
    pre1.href = 'https://fonts.googleapis.com';
    document.head.appendChild(pre1);

    const pre2 = document.createElement('link');
    pre2.rel = 'preconnect';
    pre2.href = 'https://fonts.gstatic.com';
    pre2.crossOrigin = 'anonymous';
    document.head.appendChild(pre2);

    const fontLink = document.createElement('link');
    fontLink.id = 'lawaih-encore-fonts';
    fontLink.rel = 'stylesheet';
    fontLink.href =
      'https://fonts.googleapis.com/css2?family=Amiri+Quran&family=Noto+Naskh+Arabic:wght@400;500;600;700&family=Noto+Nastaliq+Urdu:wght@400;600;700&family=Noto+Sans+Bengali:wght@400;600;700&family=Noto+Sans+Devanagari:wght@400;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&family=Scheherazade+New:wght@400;700&display=swap';
    document.head.appendChild(fontLink);
  }

  // 2. Ensure viewport-fit=cover meta for iOS/Android safe areas
  const viewportMeta = document.querySelector('meta[name="viewport"]');
  if (viewportMeta) {
    const content = viewportMeta.getAttribute('content') || '';
    if (!content.includes('viewport-fit=cover')) {
      viewportMeta.setAttribute(
        'content',
        'width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=5,viewport-fit=cover'
      );
    }
  }

  // 3. Inject Lawaih single-source-of-truth CSS tokens, BiDi helpers, focus ring, reduced motion, and micro-interactions
  if (!document.getElementById('lawaih-encore-css')) {
    const style = document.createElement('style');
    style.id = 'lawaih-encore-css';
    style.textContent = `
:root {${LAWAIH_CSS_VARS_DECLARATION}${Z_INDEX_CSS_VARS_DECLARATION}}

html:not(.is-marketing-route),
html:not(.is-marketing-route) body,
html:not(.is-marketing-route) #root {
  height: 100dvh !important;
  max-height: 100dvh !important;
  overflow: hidden !important;
  background: var(--bg-void) !important;
  color: var(--text-primary) !important;
  font-family: var(--font-sans) !important;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

*, *::before, *::after {
  box-sizing: border-box;
}

button, input, textarea, select {
  font-family: var(--font-sans);
}

/* Global accessible keyboard focus ring */
:focus-visible {
  outline: 2px solid var(--accent-primary-hover);
  outline-offset: 2px;
  border-radius: 4px;
}

/* Global interactive button/pill micro-feedback & disabled state */
button:not(:disabled):active,
[role="button"]:not([aria-disabled="true"]):active {
  transform: scale(0.98);
}
button:disabled {
  opacity: 0.42;
  pointer-events: none;
}
[aria-disabled="true"] {
  opacity: 0.38;
  cursor: not-allowed;
}
[aria-disabled="true"]:not(.lawaih-tooltip) {
  pointer-events: none;
}
[aria-disabled="true"]:active {
  transform: none !important;
}

/* Z_INDEX registry: react-native-web <Modal> hardcodes z-index 9999 on its body portal.
   Pin it to MODAL_CONTENT so toasts (Z_INDEX.TOAST) and Car Mode (FULLSCREEN_OVERLAY) stay on top. */
body > div:not(#root) > div:has(> [aria-modal="true"]) {
  z-index: var(--z-modal-content, 80) !important;
}

/* BiDi isolation for mixed English + Arabic/Urdu titles */
.bidi-text,
[dir="auto"] {
  unicode-bidi: plaintext;
}

/* Tabular numeric precision for timers, scrubbers, prayer times & counters */
.tabular-nums {
  font-variant-numeric: tabular-nums;
}

/* Custom calm dark scrollbars */
::-webkit-scrollbar {
  width: 8px;
  height: 8px;
}
::-webkit-scrollbar-track {
  background: transparent;
}
::-webkit-scrollbar-thumb {
  background: rgba(229, 229, 231, 0.2);
  border-radius: 9999px;
}
::-webkit-scrollbar-thumb:hover {
  background: rgba(111, 179, 179, 0.42);
}
.encore-no-scrollbar {
  scrollbar-width: none;
  -ms-overflow-style: none;
}
.encore-no-scrollbar::-webkit-scrollbar {
  display: none;
}

/* Animated 3-bar Equalizer */
@keyframes encoreEq1 {
  0%, 100% { height: 4px; }
  50% { height: 14px; }
}
@keyframes encoreEq2 {
  0%, 100% { height: 12px; }
  45% { height: 4px; }
  80% { height: 15px; }
}
@keyframes encoreEq3 {
  0%, 100% { height: 7px; }
  35% { height: 15px; }
  75% { height: 5px; }
}
.encore-eq-bar-1 { animation: encoreEq1 0.8s ease-in-out infinite; }
.encore-eq-bar-2 { animation: encoreEq2 0.72s ease-in-out infinite; }
.encore-eq-bar-3 { animation: encoreEq3 0.9s ease-in-out infinite; }

/* Skeleton pulse */
@keyframes encorePulse {
  0%, 100% { opacity: 0.5; }
  50% { opacity: 1; }
}
.encore-skeleton {
  background: var(--bg-surface);
  animation: encorePulse 1.4s ease-in-out infinite;
}

/* Live red dot pulse (real live radio streams only) */
@keyframes encoreLivePulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.35; }
}
.encore-live-dot {
  animation: encoreLivePulse 1.4s ease-in-out infinite;
}

/* Desktop hover-only rules (guarded by hover: hover so mobile taps never stick) */
.encore-card-fab {
  opacity: 0;
  pointer-events: none;
  transform: translateY(8px);
  transition: opacity 150ms ease, transform 150ms ease, background-color 150ms ease;
}
.encore-card-fab.is-playing {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}
.encore-qp-fab,
.encore-quick-fab {
  opacity: 0;
  pointer-events: none;
  transform: translateY(6px);
  transition: opacity 150ms ease, transform 150ms ease, background-color 150ms ease;
}
.encore-qp-fab.is-playing,
.encore-quick-fab.is-playing {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}
.encore-row-play-hover {
  display: none;
}
.encore-row-idx-normal {
  display: flex;
}
.encore-shelf-chevron {
  opacity: 0;
  pointer-events: none;
  transition: opacity 180ms ease, background-color 150ms ease, transform 150ms ease;
}
.encore-shelf-chevron.is-visible:focus-visible {
  opacity: 1;
  pointer-events: auto;
}
.lawaih-tooltip {
  position: relative;
}
.lawaih-tooltip[data-tooltip]::after {
  content: attr(data-tooltip);
  position: absolute;
  top: calc(100% + 8px);
  left: 50%;
  transform: translate(-50%, -4px);
  padding: 5px 9px;
  border-radius: 6px;
  background: var(--bg-charcoal);
  color: var(--text-primary);
  border: 1px solid var(--border-strong);
  font-size: 11.5px;
  font-weight: 600;
  line-height: 1.2;
  white-space: nowrap;
  pointer-events: none;
  opacity: 0;
  z-index: var(--z-popover-menu, 65);
  box-shadow: 0 8px 20px rgba(0, 0, 0, 0.55);
  transition: opacity 140ms ease, transform 140ms ease;
}
.lawaih-tooltip[data-tooltip-align="left"]::after {
  left: 0;
  transform: translate(0, -4px);
}
.lawaih-tooltip[data-tooltip-align="right"]::after {
  left: auto;
  right: 0;
  transform: translate(0, -4px);
}
.lawaih-tooltip[data-tooltip-pos="top"]::after {
  top: auto;
  bottom: calc(100% + 10px);
  transform: translate(-50%, 4px);
}
.lawaih-tooltip[data-tooltip-pos="top"][data-tooltip-align="left"]::after {
  left: 0;
  transform: translate(0, 4px);
}
.lawaih-tooltip[data-tooltip-pos="top"][data-tooltip-align="right"]::after {
  left: auto;
  right: 0;
  transform: translate(0, 4px);
}
.lawaih-tooltip:focus-visible:not(:disabled):not([aria-expanded="true"])::after {
  opacity: 1;
  transform: translate(-50%, 0);
}
.lawaih-tooltip[data-tooltip-align="left"]:focus-visible:not(:disabled):not([aria-expanded="true"])::after,
.lawaih-tooltip[data-tooltip-align="right"]:focus-visible:not(:disabled):not([aria-expanded="true"])::after {
  opacity: 1;
  transform: translate(0, 0);
}
.encore-range-track {
  position: relative;
  height: 4px;
  border-radius: 9999px;
  background: rgba(229, 229, 231, 0.24);
  cursor: pointer;
}
.encore-range-fill {
  height: 100%;
  border-radius: 9999px;
  background: var(--text-primary);
  position: relative;
  transition: background-color 120ms ease;
}
.encore-range-thumb {
  position: absolute;
  right: -6px;
  top: 50%;
  transform: translateY(-50%);
  width: 12px;
  height: 12px;
  border-radius: 50%;
  background: #FFFFFF;
  opacity: 0;
  transition: opacity 120ms ease;
}

.encore-card:focus-within .encore-card-fab {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}
.encore-quick-tile:focus-within .encore-quick-fab,
.encore-qp-tile:focus-within .encore-qp-fab {
  opacity: 1;
  pointer-events: auto;
  transform: translateY(0);
}

@media (hover: hover) {
  .encore-card:hover {
    background-color: transparent !important;
  }
  .encore-card:hover .encore-card-fab,
  .lawaih-borderless-card:hover .encore-card-fab {
    opacity: 1;
    pointer-events: auto;
    transform: translateY(0);
  }
  .lawaih-borderless-card:hover .lawaih-art-scrim,
  .encore-card:hover .lawaih-art-scrim {
    opacity: 1 !important;
  }
  .lawaih-sidebar-item:hover {
    background-color: var(--bg-surface-hover) !important;
    color: var(--text-primary) !important;
  }
  .lawaih-flyout-item:hover {
    background-color: var(--bg-surface-hover) !important;
    color: var(--text-primary) !important;
  }
  .encore-card-fab:hover {
    background-color: var(--accent-primary-hover) !important;
    color: var(--bg-void) !important;
    transform: translateY(0) scale(1.05);
  }
  .lawaih-radio-card:hover {
    background-color: var(--bg-surface-hover) !important;
    border-color: var(--accent-primary) !important;
  }
  .lawaih-radio-card:hover .encore-card-fab {
    opacity: 1;
    pointer-events: auto;
    transform: translateY(0);
  }
  .encore-qp-tile:hover,
  .encore-quick-tile:hover {
    background-color: var(--bg-surface-hover) !important;
    border-color: var(--border-hover) !important;
  }
  .encore-qp-tile:hover .encore-qp-fab,
  .encore-quick-tile:hover .encore-quick-fab {
    opacity: 1;
    pointer-events: auto;
    transform: translateY(0);
  }
  .encore-quick-fab:hover {
    background-color: var(--accent-primary-hover) !important;
    color: var(--bg-void) !important;
    transform: translateY(0) scale(1.05);
  }
  .lawaih-home-pill:not([data-active="true"]):hover {
    background-color: var(--bg-surface-hover) !important;
  }
  .lawaih-play-all-btn:hover {
    background-color: var(--bg-surface) !important;
  }
  .lawaih-trending-row:hover {
    background-color: var(--bg-surface) !important;
  }
  .lawaih-trending-row:hover .lawaih-trending-scrim,
  .lawaih-trending-row:focus-within .lawaih-trending-scrim {
    opacity: 1 !important;
  }
  .lawaih-trending-row:hover .lawaih-trending-more,
  .lawaih-trending-row:focus-within .lawaih-trending-more {
    opacity: 1 !important;
  }
  .encore-track-row:hover {
    background-color: rgba(229, 229, 231, 0.08) !important;
  }
  .encore-track-row:hover .encore-row-idx-normal {
    display: none;
  }
  .encore-track-row:hover .encore-row-play-hover {
    display: flex;
  }
  .encore-shelf-chevron.is-visible {
    opacity: 0.78;
    pointer-events: auto;
  }
  .encore-shelf-wrap:hover .encore-shelf-chevron.is-visible {
    opacity: 1;
  }
  .encore-shelf-chevron.is-visible:hover {
    background-color: var(--bg-charcoal) !important;
    transform: scale(1.05);
  }
  .lawaih-tooltip:hover:not(:disabled):not([aria-expanded="true"])::after {
    opacity: 1;
    transform: translate(-50%, 0);
  }
  .lawaih-tooltip[data-tooltip-align="left"]:hover:not(:disabled):not([aria-expanded="true"])::after,
  .lawaih-tooltip[data-tooltip-align="right"]:hover:not(:disabled):not([aria-expanded="true"])::after {
    opacity: 1;
    transform: translate(0, 0);
  }
  .encore-range-wrap:hover .encore-range-fill {
    background: var(--accent-primary-hover) !important;
  }
  .encore-range-wrap:hover .encore-range-thumb {
    opacity: 1;
  }
  .encore-show-all:hover {
    color: var(--text-primary) !important;
    text-decoration: underline;
  }
  .encore-link-hover:hover {
    color: var(--accent-primary-hover) !important;
    text-decoration: underline;
  }
  .encore-home-btn:hover {
    background-color: var(--bg-elevated) !important;
    transform: scale(1.04);
  }
  .encore-search-pill:hover {
    background-color: var(--bg-elevated) !important;
  }
  .encore-search-pill:focus-within {
    border-color: var(--accent-primary-hover) !important;
    background-color: var(--bg-charcoal) !important;
  }
  .encore-sidebar-row:hover {
    background-color: var(--bg-elevated) !important;
  }
  .encore-icon-hover:not(.is-active):hover {
    color: #FFFFFF !important;
  }
  .encore-play-white:hover {
    transform: scale(1.06);
  }
}

/* ============================================================================
   LAWAIH 4-SCREEN ONBOARDING ANIMATIONS (60FPS GPU COMPOSITOR)
   ============================================================================ */
@keyframes lawaihMarqueeUp {
  0% { transform: translate3d(0, 0%, 0); }
  100% { transform: translate3d(0, -50%, 0); }
}
@keyframes lawaihMarqueeDown {
  0% { transform: translate3d(0, -50%, 0); }
  100% { transform: translate3d(0, 0%, 0); }
}
@keyframes lawaihKenBurns {
  0% { transform: scale(1.0) translate3d(0, 0, 0); }
  100% { transform: scale(1.06) translate3d(-1.5%, -1%, 0); }
}
@keyframes lawaihStepEnterForward {
  0% { transform: translate3d(32px, 0, 0); opacity: 0; }
  100% { transform: translate3d(0, 0, 0); opacity: 1; }
}
@keyframes lawaihStepEnterBack {
  0% { transform: translate3d(-24px, 0, 0); opacity: 0; }
  100% { transform: translate3d(0, 0, 0); opacity: 1; }
}
@keyframes lawaihStepExitForward {
  0% { transform: translate3d(0, 0, 0); opacity: 1; }
  100% { transform: translate3d(-24px, 0, 0); opacity: 0; }
}
@keyframes lawaihGridStaggerIn {
  0% { transform: translate3d(0, 14px, 0) scale(0.96); opacity: 0; }
  100% { transform: translate3d(0, 0, 0) scale(1); opacity: 1; }
}
@keyframes lawaihCheckPop {
  0% { transform: scale(0); opacity: 0; }
  100% { transform: scale(1); opacity: 1; }
}
@keyframes lawaihFanCardIn {
  0% { transform: translate3d(0, 32px, 0) scale(0.86) rotate(0deg); opacity: 0; }
  100% { transform: translate3d(var(--fan-x, 0px), var(--fan-y, 0px), 0) scale(var(--fan-scale, 1)) rotate(var(--fan-rot, 0deg)); opacity: 1; }
}

.lawaih-marquee-col-1 {
  will-change: transform;
  animation: lawaihMarqueeUp 28s linear infinite;
}
.lawaih-marquee-col-2 {
  will-change: transform;
  animation: lawaihMarqueeDown 32s linear infinite;
}
.lawaih-marquee-col-3 {
  will-change: transform;
  animation: lawaihMarqueeUp 26s linear infinite;
}
.lawaih-ken-burns {
  will-change: transform;
  animation: lawaihKenBurns 14s ease-in-out alternate infinite;
}
.lawaih-step-enter-fwd {
  will-change: transform, opacity;
  animation: lawaihStepEnterForward 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.lawaih-step-enter-back {
  will-change: transform, opacity;
  animation: lawaihStepEnterBack 320ms cubic-bezier(0.22, 1, 0.36, 1) both;
}
.lawaih-step-exit-fwd {
  will-change: transform, opacity;
  animation: lawaihStepExitForward 220ms cubic-bezier(0.4, 0, 1, 1) both;
}
.lawaih-cta-btn {
  transition: transform 120ms cubic-bezier(0.4, 0, 0.2, 1), opacity 180ms ease, background-color 150ms ease;
}
.lawaih-cta-btn:active:not(:disabled) {
  transform: scale(0.98);
}
.lawaih-scholar-tile {
  animation: lawaihGridStaggerIn 260ms cubic-bezier(0, 0, 0.2, 1) both;
}
.lawaih-scholar-avatar-btn {
  transition: transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1), box-shadow 180ms ease;
}
.lawaih-scholar-avatar-btn:active {
  transform: scale(0.98);
}
.lawaih-lang-card {
  transition: transform 220ms cubic-bezier(0.34, 1.56, 0.64, 1), border-color 160ms ease, box-shadow 180ms ease;
}
.lawaih-lang-card:active {
  transform: scale(0.98);
}
.lawaih-check-pop {
  animation: lawaihCheckPop 200ms cubic-bezier(0.34, 1.56, 0.64, 1) both;
}
.lawaih-fan-card {
  will-change: transform, opacity;
  animation: lawaihFanCardIn 280ms cubic-bezier(0.34, 1.56, 0.64, 1) both;
}

@keyframes lawaihMarquee {
  0%, 18% {
    transform: translateX(0);
  }
  88%, 100% {
    transform: translateX(var(--marquee-shift, 0px));
  }
}

.lawaih-marquee-wrap {
  position: relative;
  overflow: hidden;
  white-space: nowrap;
  width: 100%;
}

.lawaih-marquee-wrap.is-overflowing {
  -webkit-mask-image: linear-gradient(90deg, transparent 0, #000 12px, #000 calc(100% - 12px), transparent 100%);
  mask-image: linear-gradient(90deg, transparent 0, #000 12px, #000 calc(100% - 12px), transparent 100%);
}

.lawaih-marquee-track {
  display: inline-block;
  white-space: nowrap;
  will-change: transform;
  unicode-bidi: isolate;
}

.lawaih-marquee-wrap.is-overflowing .lawaih-marquee-track {
  padding-inline: 12px;
  animation: lawaihMarquee var(--marquee-duration, 10s) linear infinite alternate;
}

.lawaih-marquee-wrap.is-overflowing:hover .lawaih-marquee-track {
  animation-play-state: paused;
}

@media (prefers-reduced-motion: reduce) {
  .lawaih-marquee-wrap.is-overflowing {
    -webkit-mask-image: none;
    mask-image: none;
  }
  .lawaih-marquee-wrap.is-overflowing .lawaih-marquee-track {
    animation: none !important;
    transform: none !important;
  }
  *,
  *::before,
  *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
    scroll-behavior: auto !important;
  }
  .encore-eq-bar-1,
  .encore-eq-bar-2,
  .encore-eq-bar-3,
  .encore-skeleton,
  .encore-live-dot,
  .lawaih-marquee-col-1,
  .lawaih-marquee-col-2,
  .lawaih-marquee-col-3,
  .lawaih-ken-burns {
    animation: none !important;
  }
  button:active,
  [role="button"]:active,
  .lawaih-cta-btn:active,
  .lawaih-scholar-avatar-btn:active,
  .lawaih-lang-card:active {
    transform: none !important;
  }
}

@media only screen and (min-width: 768px) and (pointer: coarse) {
  .encore-track-row,
  .encore-card {
    min-height: 44px;
    -webkit-tap-highlight-color: transparent;
  }
  header {
    padding-top: max(8px, env(safe-area-inset-top)) !important;
    padding-left: max(16px, env(safe-area-inset-left)) !important;
    padding-right: max(16px, env(safe-area-inset-right)) !important;
  }
}

@media (hover: none) {
  .lawaih-trending-more {
    opacity: 1 !important;
  }
}

@media only screen and (min-width: 1024px) and (max-width: 1400px) {
  .encore-grid-responsive {
    grid-template-columns: repeat(auto-fill, minmax(175px, 1fr)) !important;
  }
}
`;
    document.head.appendChild(style);
  }
}
