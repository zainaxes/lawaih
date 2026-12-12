import { App as CapApp } from '@capacitor/app';
import { Browser as CapBrowser } from '@capacitor/browser';
import type { SupabaseClient } from '@supabase/supabase-js';
import { onOpenUrl } from '@tauri-apps/plugin-deep-link';
import { openUrl } from '@tauri-apps/plugin-opener';
import { getCurrentWindow } from '@tauri-apps/api/window';
import { isCapacitorNative, isTauriDesktop } from './detect';

export const MOBILE_OAUTH_REDIRECT = 'com.zainaxes.lawaih://auth/callback';
export const DESKTOP_OAUTH_REDIRECT = 'taffarus://auth/callback';

export interface OAuthUiCallbacks {
  onWaitingChange?: (waiting: boolean) => void;
}

async function handleAuthCallbackUrl(supabase: SupabaseClient, rawUrl: string): Promise<boolean> {
  if (!rawUrl.includes('auth/callback')) return false;
  try {
    const parsed = new URL(
      rawUrl
        .replace(/^com\.zainaxes\.lawaih:\/\//, 'https://app/')
        .replace(/^(?:taffarus|lawaih):\/\//, 'https://app/')
    );
    const code = parsed.searchParams.get('code');
    if (code) {
      await supabase.auth.exchangeCodeForSession(code);
      return true;
    }

    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const accessToken = hashParams.get('access_token');
    const refreshToken = hashParams.get('refresh_token');
    if (accessToken && refreshToken) {
      await supabase.auth.setSession({ access_token: accessToken, refresh_token: refreshToken });
      return true;
    }
  } catch {
    // Malformed callback URL
  }
  return false;
}

export function bindNativeOAuthListeners(
  supabase: SupabaseClient,
  onAuthenticated?: () => void,
  uiCallbacks?: OAuthUiCallbacks
): () => void {
  if (isCapacitorNative()) {
    const urlHandle = CapApp.addListener('appUrlOpen', async (event) => {
      const ok = await handleAuthCallbackUrl(supabase, event.url);
      if (ok) {
        uiCallbacks?.onWaitingChange?.(false);
        await CapBrowser.close().catch(() => {});
        onAuthenticated?.();
      }
    });
    const browserFinishedHandle = CapBrowser.addListener('browserFinished', () => {
      uiCallbacks?.onWaitingChange?.(false);
    });
    return () => {
      urlHandle.then((h) => h.remove()).catch(() => {});
      browserFinishedHandle.then((h) => h.remove()).catch(() => {});
    };
  }

  if (isTauriDesktop()) {
    let unlisten: (() => void) | null = null;
    onOpenUrl(async (urls) => {
      for (const u of urls) {
        const ok = await handleAuthCallbackUrl(supabase, u);
        if (ok) {
          uiCallbacks?.onWaitingChange?.(false);
          try {
            const win = getCurrentWindow();
            await win.unminimize().catch(() => {});
            await win.show().catch(() => {});
            await win.setFocus().catch(() => {});
          } catch {
            // ignore window focus errors
          }
          onAuthenticated?.();
          break;
        }
      }
    })
      .then((fn) => {
        unlisten = fn;
      })
      .catch(() => {});

    return () => {
      unlisten?.();
    };
  }

  return () => {};
}

export async function cancelPendingNativeOAuth(uiCallbacks?: OAuthUiCallbacks): Promise<void> {
  uiCallbacks?.onWaitingChange?.(false);
  if (isCapacitorNative()) {
    await CapBrowser.close().catch(() => {});
  }
}

export async function signInWithGooglePlatform(
  supabase: SupabaseClient,
  webRedirectTo: string,
  uiCallbacks?: OAuthUiCallbacks
): Promise<{ error?: string }> {
  if (isCapacitorNative()) {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        skipBrowserRedirect: true,
        redirectTo: MOBILE_OAUTH_REDIRECT,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error || !data?.url) return { error: error?.message || 'Could not start Google sign-in.' };
    uiCallbacks?.onWaitingChange?.(true);
    await CapBrowser.open({ url: data.url, presentationStyle: 'popover' });
    return {};
  }

  if (isTauriDesktop()) {
    const { data, error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        skipBrowserRedirect: true,
        redirectTo: DESKTOP_OAUTH_REDIRECT,
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error || !data?.url) return { error: error?.message || 'Could not start Google sign-in.' };
    uiCallbacks?.onWaitingChange?.(true);
    await openUrl(data.url);
    return {};
  }

  const { error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: webRedirectTo,
      queryParams: { prompt: 'select_account' },
    },
  });
  return error ? { error: error.message } : {};
}
