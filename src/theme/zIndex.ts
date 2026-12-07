/**
 * Lawaih Global Z-Index Registry
 * Single strictly ordered stacking architecture preventing modal, drawer,
 * popover, and toast collisions across the entire application.
 */
export enum Z_INDEX {
  BASE = 0,
  STICKY_HEADER = 20,
  SIDEBAR = 30,
  PLAYER_BAR = 40,
  DRAWER_BACKDROP = 50,
  DRAWER_PANEL = 55,
  POPOVER_MENU = 65,
  MODAL_BACKDROP = 75,
  MODAL_CONTENT = 80,
  TOAST = 90,
  FULLSCREEN_OVERLAY = 100,
}

/**
 * Local (in-component) stacking sub-scale.
 * Only valid INSIDE an element that already owns a stacking context
 * (e.g. a Z_INDEX.DRAWER_PANEL / MODAL_CONTENT / FULLSCREEN_OVERLAY surface).
 * Never use these for app-level layering — use Z_INDEX for that.
 */
export const Z_LOCAL = {
  BELOW: -1,
  BASE: 0,
  RAISED: 1,
  LIFTED: 2,
  FLOAT: 3,
  CONTENT: 10,
  CONTENT_RAISED: 12,
  CONTROLS: 15,
  CHROME: 20,
  CHROME_TOP: 25,
} as const;

/** CSS custom properties mirroring Z_INDEX for plain-CSS consumers. */
export const Z_INDEX_CSS_VARS_DECLARATION = `
  --z-base: ${Z_INDEX.BASE};
  --z-sticky-header: ${Z_INDEX.STICKY_HEADER};
  --z-sidebar: ${Z_INDEX.SIDEBAR};
  --z-player-bar: ${Z_INDEX.PLAYER_BAR};
  --z-drawer-backdrop: ${Z_INDEX.DRAWER_BACKDROP};
  --z-drawer-panel: ${Z_INDEX.DRAWER_PANEL};
  --z-popover-menu: ${Z_INDEX.POPOVER_MENU};
  --z-modal-backdrop: ${Z_INDEX.MODAL_BACKDROP};
  --z-modal-content: ${Z_INDEX.MODAL_CONTENT};
  --z-toast: ${Z_INDEX.TOAST};
  --z-fullscreen-overlay: ${Z_INDEX.FULLSCREEN_OVERLAY};
`;
