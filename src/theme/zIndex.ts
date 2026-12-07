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
