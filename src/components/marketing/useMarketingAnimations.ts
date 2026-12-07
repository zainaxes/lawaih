import { RefObject, useEffect } from 'react';

function loadScriptOnce(id: string, src: string): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof document === 'undefined') return resolve();
    const existing = document.getElementById(id) as HTMLScriptElement | null;
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }
    const script = document.createElement('script');
    script.id = id;
    script.src = src;
    script.async = false;
    script.onload = () => {
      script.dataset.loaded = '1';
      resolve();
    };
    script.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.body.appendChild(script);
  });
}

export function useMarketingAnimations(
  containerRef: RefObject<HTMLDivElement | null>,
  routeKey: string
) {
  useEffect(() => {
    let cancelled = false;

    async function initOriginalEngine() {
      try {
        await loadScriptOnce('lawaih-npm-gsap', '/marketing/npm-gsap.js');
        await loadScriptOnce('lawaih-npm-luge', '/marketing/npm-luge.js');
        await loadScriptOnce('lawaih-main-js', '/marketing/main.js');
        if (cancelled) return;

        // Re-initialize Luge / ScrollTrigger on React route transitions
        const win = window as unknown as {
          luge?: { lifecycle?: { refresh?: () => void }; scroll?: { update?: () => void } };
          ScrollTrigger?: { refresh?: () => void };
        };
        if (win.luge?.lifecycle?.refresh) {
          win.luge.lifecycle.refresh();
        }
        if (win.ScrollTrigger?.refresh) {
          win.ScrollTrigger.refresh();
        }
      } catch (err) {
        console.warn('[LawaihMarketing] Original animation script load warning:', err);
      }
    }

    initOriginalEngine();

    return () => {
      cancelled = true;
    };
  }, [containerRef, routeKey]);
}
