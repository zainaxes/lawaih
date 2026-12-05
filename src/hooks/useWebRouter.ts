import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';

export type ParsedRoute =
  | { name: 'home' }
  | { name: 'search'; query: string }
  | { name: 'books'; subject?: string }
  | { name: 'book'; slug: string }
  | { name: 'scholars' }
  | { name: 'scholar'; slug: string }
  | { name: 'collection'; slug: string }
  | { name: 'track'; slug: string; startSec?: number }
  | { name: 'playlist'; id: string }
  | { name: 'library' }
  | { name: 'offline' }
  | { name: 'tool'; tool: 'salah' | 'tasbih' | 'hijri' }
  | { name: 'legal'; page: 'about' | 'privacy' | 'terms' | 'dmca' | 'contact' }
  | { name: 'category'; slug: string };

export function parseAppPath(rawPath: string): ParsedRoute {
  const [pathOnly, queryString = ''] = rawPath.split('?');
  const normalized = pathOnly.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(queryString);

  if (normalized === '/') return { name: 'home' };
  if (normalized === '/search') {
    return { name: 'search', query: params.get('q') || '' };
  }
  if (normalized === '/books') return { name: 'books' };
  if (normalized.startsWith('/books/')) {
    return { name: 'books', subject: decodeURIComponent(normalized.slice(7)) };
  }
  if (normalized.startsWith('/book/')) {
    return { name: 'book', slug: decodeURIComponent(normalized.slice(6)) };
  }
  if (normalized === '/scholars') return { name: 'scholars' };
  if (normalized.startsWith('/scholar/')) {
    return { name: 'scholar', slug: decodeURIComponent(normalized.slice(9)) };
  }
  if (normalized.startsWith('/collection/')) {
    return { name: 'collection', slug: decodeURIComponent(normalized.slice(12)) };
  }
  if (normalized.startsWith('/track/')) {
    const rawT = params.get('t');
    const parsedT = rawT ? Number.parseInt(rawT, 10) : NaN;
    const startSec = Number.isFinite(parsedT) && parsedT > 0 ? parsedT : undefined;
    return { name: 'track', slug: decodeURIComponent(normalized.slice(7)), startSec };
  }
  if (normalized.startsWith('/playlist/')) {
    return { name: 'playlist', id: decodeURIComponent(normalized.slice(10)) };
  }
  if (normalized === '/library') return { name: 'library' };
  if (normalized === '/offline') return { name: 'offline' };
  if (normalized === '/tools/salah') return { name: 'tool', tool: 'salah' };
  if (normalized === '/tools/tasbih') return { name: 'tool', tool: 'tasbih' };
  if (normalized === '/tools/hijri') return { name: 'tool', tool: 'hijri' };
  if (normalized === '/about') return { name: 'legal', page: 'about' };
  if (normalized === '/privacy' || normalized === '/privacy-policy') {
    return { name: 'legal', page: 'privacy' };
  }
  if (normalized === '/terms' || normalized === '/terms-and-conditions') {
    return { name: 'legal', page: 'terms' };
  }
  if (normalized === '/dmca' || normalized === '/copyright' || normalized === '/license') {
    return { name: 'legal', page: 'dmca' };
  }
  if (normalized === '/contact') return { name: 'legal', page: 'contact' };
  if (normalized.startsWith('/category/')) {
    return { name: 'category', slug: decodeURIComponent(normalized.slice(10)) };
  }

  // Clean top-level category routes: /quran, /bayans, /naats, /nasheeds, /radios, /azkar, etc.
  const firstSegment = decodeURIComponent(normalized.slice(1).split('/')[0] || '');
  if (firstSegment) {
    return { name: 'category', slug: firstSegment };
  }

  return { name: 'home' };
}

function getInitialLocation(): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    return `${window.location.pathname}${window.location.search}` || '/';
  }
  return '/';
}

export interface WebRouter {
  path: string;
  route: ParsedRoute;
  canGoBack: boolean;
  canGoForward: boolean;
  navigate: (nextPath: string) => void;
  replace: (nextPath: string) => void;
  goBack: () => void;
  goForward: () => void;
}

export function useWebRouter(): WebRouter {
  const [history, setHistory] = useState<string[]>(() => [getInitialLocation()]);
  const [cursor, setCursor] = useState<number>(0);

  const currentPath = history[cursor] || '/';

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') return;
    const onPopState = () => {
      const next = `${window.location.pathname}${window.location.search}` || '/';
      setHistory((prev) => {
        const idx = prev.lastIndexOf(next);
        if (idx >= 0) {
          setCursor(idx);
          return prev;
        }
        const appended = [...prev, next];
        setCursor(appended.length - 1);
        return appended;
      });
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  const navigate = useCallback(
    (nextPath: string) => {
      const clean = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
      if (clean === currentPath) return;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.history.pushState({ path: clean }, '', clean);
      }
      setHistory((prev) => {
        const sliced = prev.slice(0, cursor + 1);
        sliced.push(clean);
        return sliced;
      });
      setCursor((c) => c + 1);
    },
    [currentPath, cursor]
  );

  const replace = useCallback(
    (nextPath: string) => {
      const clean = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
      if (clean === currentPath) return;
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        window.history.replaceState({ path: clean }, '', clean);
      }
      setHistory((prev) => {
        const copy = [...prev];
        copy[cursor] = clean;
        return copy;
      });
    },
    [currentPath, cursor]
  );

  const goBack = useCallback(() => {
    if (cursor <= 0) return;
    const nextCursor = cursor - 1;
    setCursor(nextCursor);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.back();
    }
  }, [cursor]);

  const goForward = useCallback(() => {
    if (cursor >= history.length - 1) return;
    const nextCursor = cursor + 1;
    setCursor(nextCursor);
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.history.forward();
    }
  }, [cursor, history.length]);

  return {
    path: currentPath,
    route: parseAppPath(currentPath),
    canGoBack: cursor > 0,
    canGoForward: cursor < history.length - 1,
    navigate,
    replace,
    goBack,
    goForward,
  };
}
