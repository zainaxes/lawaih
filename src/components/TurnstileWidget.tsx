import React, { useEffect, useRef, useState } from 'react';
import { Platform, StyleSheet, Text, View } from 'react-native';
import { ENCORE } from '../constants/encoreTheme';

const DEFAULT_SITE_KEY =
  (typeof process !== 'undefined' && process.env?.EXPO_PUBLIC_TURNSTILE_SITE_KEY) ||
  '0x4AAAAAAGiWC8y5AJX7PMpx';

interface TurnstileWidgetProps {
  action: 'contact' | 'report';
  onToken: (token: string) => void;
  onError?: (message: string) => void;
  resetSignal?: number;
}

declare global {
  interface Window {
    turnstile?: {
      render: (
        container: HTMLElement,
        opts: {
          sitekey: string;
          action?: string;
          theme?: 'dark' | 'light' | 'auto';
          callback?: (token: string) => void;
          'expired-callback'?: () => void;
          'error-callback'?: () => void;
        }
      ) => string;
      reset?: (widgetId?: string) => void;
      remove?: (widgetId?: string) => void;
    };
  }
}

let turnstileScriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (typeof window === 'undefined') return Promise.resolve();
  if (window.turnstile) return Promise.resolve();
  if (turnstileScriptPromise) return turnstileScriptPromise;

  turnstileScriptPromise = new Promise((resolve, reject) => {
    const existing = document.querySelector('script[data-lawaih-turnstile="1"]');
    if (existing) {
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error('Turnstile failed to load')), {
        once: true,
      });
      return;
    }
    const script = document.createElement('script');
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
    script.async = true;
    script.defer = true;
    script.setAttribute('data-lawaih-turnstile', '1');
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('Turnstile challenge failed to load'));
    document.head.appendChild(script);
  });

  return turnstileScriptPromise;
}

export const TurnstileWidget: React.FC<TurnstileWidgetProps> = ({
  action,
  onToken,
  onError,
  resetSignal = 0,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const widgetIdRef = useRef<string | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    let mounted = true;
    onToken('');

    loadTurnstileScript()
      .then(() => {
        if (!mounted || !containerRef.current || !window.turnstile) return;
        setStatus('ready');
        if (widgetIdRef.current && window.turnstile.remove) {
          try {
            window.turnstile.remove(widgetIdRef.current);
          } catch {}
        }
        widgetIdRef.current = window.turnstile.render(containerRef.current, {
          sitekey: DEFAULT_SITE_KEY,
          action,
          theme: 'dark',
          callback: (token: string) => {
            if (mounted) onToken(token);
          },
          'expired-callback': () => {
            if (mounted) onToken('');
          },
          'error-callback': () => {
            if (mounted) {
              onToken('');
              setStatus('error');
              onError?.('Human verification could not load. Please check network/extensions and retry.');
            }
          },
        });
      })
      .catch(() => {
        if (mounted) {
          setStatus('error');
          onError?.('Unable to load Cloudflare Turnstile verification.');
        }
      });

    return () => {
      mounted = false;
      if (widgetIdRef.current && window.turnstile?.remove) {
        try {
          window.turnstile.remove(widgetIdRef.current);
        } catch {}
        widgetIdRef.current = null;
      }
    };
  }, [action, resetSignal]);

  if (Platform.OS !== 'web') {
    return null;
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Security Check (Cloudflare Turnstile)</Text>
      {status === 'loading' && (
        <Text style={styles.hint}>Loading verification widget…</Text>
      )}
      {status === 'error' && (
        <Text style={styles.errorText}>
          Verification failed to load. Please refresh or disable aggressive script blockers.
        </Text>
      )}
      <div
        ref={containerRef}
        style={{ minHeight: 65, display: 'flex', alignItems: 'center' }}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  wrap: {
    marginVertical: 10,
  },
  label: {
    color: ENCORE.textSecondary,
    fontSize: 12,
    fontWeight: '600',
    marginBottom: 6,
  },
  hint: {
    color: ENCORE.textSecondary,
    fontSize: 12,
    marginBottom: 4,
  },
  errorText: {
    color: '#F87171',
    fontSize: 12,
    marginBottom: 6,
  },
});

export default TurnstileWidget;
