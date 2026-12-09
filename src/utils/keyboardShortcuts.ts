export type PlaybackShortcutAction =
  | { type: 'escape' }
  | { type: 'open_settings' }
  | { type: 'focus_search' }
  | { type: 'toggle_shortcuts_help' }
  | { type: 'toggle_play_pause' }
  | { type: 'play_next' }
  | { type: 'play_previous' }
  | { type: 'seek_relative'; deltaMillis: number }
  | { type: 'volume_relative'; deltaVolume: number }
  | { type: 'toggle_mute' }
  | { type: 'toggle_like' };

export interface ShortcutKeyLike {
  key: string;
  code?: string;
  shiftKey?: boolean;
  metaKey?: boolean;
  ctrlKey?: boolean;
  altKey?: boolean;
}

export interface ShortcutTargetLike {
  tagName?: string | null;
  isContentEditable?: boolean | null;
}

export interface ShortcutContext {
  hasCurrentTrack: boolean;
  isLiveStream: boolean;
  isBookRoute: boolean;
}

export function isEditableTarget(el?: ShortcutTargetLike | null): boolean {
  if (!el) return false;
  const tag = String(el.tagName || '').toUpperCase();
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    Boolean(el.isContentEditable)
  );
}

/**
 * Pure global playback shortcut resolver.
 * Keeps keyboard bindings decoupled from React/DOM so every binding and
 * editable-element guard can be unit tested deterministically.
 */
export function resolvePlaybackShortcut(
  event: ShortcutKeyLike,
  activeTarget: ShortcutTargetLike | null | undefined,
  ctx: ShortcutContext
): PlaybackShortcutAction | null {
  const key = event.key || '';
  const code = event.code || '';
  const hasPrimaryModifier = Boolean(event.metaKey || event.ctrlKey);
  const hasAnyModifier = Boolean(hasPrimaryModifier || event.altKey);

  if (key === 'Escape') {
    return { type: 'escape' };
  }

  if (hasPrimaryModifier && key === ',') {
    return { type: 'open_settings' };
  }

  if (isEditableTarget(activeTarget)) {
    return null;
  }

  if (hasAnyModifier) {
    return null;
  }

  if (key === '/') {
    return { type: 'focus_search' };
  }

  if (key === '?') {
    return { type: 'toggle_shortcuts_help' };
  }

  if ((code === 'Space' || key === ' ') && ctx.hasCurrentTrack) {
    return { type: 'toggle_play_pause' };
  }

  if (event.shiftKey && key === 'ArrowRight' && ctx.hasCurrentTrack) {
    return { type: 'play_next' };
  }

  if (event.shiftKey && key === 'ArrowLeft' && ctx.hasCurrentTrack) {
    return { type: 'play_previous' };
  }

  if (!event.shiftKey && !ctx.isBookRoute && key === 'ArrowRight' && ctx.hasCurrentTrack && !ctx.isLiveStream) {
    return { type: 'seek_relative', deltaMillis: 10000 };
  }

  if (!event.shiftKey && !ctx.isBookRoute && key === 'ArrowLeft' && ctx.hasCurrentTrack && !ctx.isLiveStream) {
    return { type: 'seek_relative', deltaMillis: -10000 };
  }

  if (!event.shiftKey && !ctx.isBookRoute && key === 'ArrowUp' && ctx.hasCurrentTrack) {
    return { type: 'volume_relative', deltaVolume: 0.05 };
  }

  if (!event.shiftKey && !ctx.isBookRoute && key === 'ArrowDown' && ctx.hasCurrentTrack) {
    return { type: 'volume_relative', deltaVolume: -0.05 };
  }

  const lower = key.toLowerCase();
  if (lower === 'm') {
    return { type: 'toggle_mute' };
  }

  if (lower === 'l' && ctx.hasCurrentTrack) {
    return { type: 'toggle_like' };
  }

  return null;
}
