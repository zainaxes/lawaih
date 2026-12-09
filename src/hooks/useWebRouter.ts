import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { isCapacitorNative, isTauriDesktop } from '../platform/detect';

export type ParsedRoute =
  | { name: 'landing'; page: 'home' | 'about' | 'events' | 'legal' }
  | { name: 'home' }
  | {
      name: 'explore';
      mode: 'home' | 'new-releases' | 'charts' | 'moods' | 'mood-detail';
      moodSlug?: string;
    }
  | { name: 'release'; slug: string }
  | { name: 'search'; query: string }
  | { name: 'books'; subject?: string }
  | { name: 'book'; slug: string }
  | { name: 'scholars' }
  | { name: 'scholar'; slug: string }
  | { name: 'collection'; slug: string }
  | { name: 'track'; slug: string; startSec?: number }
  | { name: 'embed_track'; id: string }
  | { name: 'playlist'; id: string }
  | { name: 'library'; tab?: 'all' | 'offline' }
  | { name: 'offline' }
  | {
      name: 'user_collection';
      section: 'mixes' | 'playlists' | 'albums' | 'tracks' | 'books' | 'profiles' | 'saved';
    }
  | { name: 'upload' }
  | { name: 'profile' }
  | { name: 'courses' }
  | { name: 'mobile_auth_return' }
  | { name: 'creator_guidelines' }
  | { name: 'user_profile'; handle: string }
  | { name: 'tool'; tool: 'salah' | 'qibla' | 'tasbih' | 'hijri' }
  | { name: 'legal'; page: 'about' | 'privacy' | 'terms' | 'dmca' | 'contact' }
  | { name: 'category'; slug: string }
  | { name: 'lamhat'; clipId?: string }
  | { name: 'halqah'; code?: string }
  | { name: 'blend'; token?: string }
  | { name: 'recap'; period?: string }
  | { name: 'studio' }
  | { name: 'admin_mlops' }
  | { name: 'download' }
  | { name: 'import' }
  | { name: 'settings' }
  | { name: 'creators'; subPath: string }
  | { name: 'tadabbur'; subPath: string }
  | { name: 'notfound'; path: string };

const KNOWN_CATEGORY_SLUGS = new Set([
  'quran',
  'quran-tilawat',
  'tilawat',
  'bayans',
  'bayan',
  'naats',
  'naat',
  'naat-sharif',
  'nasheeds',
  'nasheed',
  'azkar',
  'dua',
  'radio',
  'radios',
  'live',
  'sunni-kutub',
  'kutub',
  'tafseer',
  'tafsir',
  'hadith',
  'seerah',
  'fiqh',
  'ramadan',
  'dars',
]);

export function parseAppPath(rawPath: string): ParsedRoute {
  const [pathOnly, queryString = ''] = rawPath.split('?');
  const normalized = pathOnly.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(queryString);

  // Dedicated subdomain: https://creator.lawaih.zainaxes.com/* (and legacy creators.*)
  if (
    Platform.OS === 'web' &&
    typeof window !== 'undefined' &&
    (window.location.hostname.toLowerCase().startsWith('creator.') ||
      window.location.hostname.toLowerCase().startsWith('creators.'))
  ) {
    return { name: 'creators', subPath: normalized };
  }

  // Preview / path-mounted portal: /creators and /creators/*
  if (normalized === '/creators' || normalized.startsWith('/creators/')) {
    const sub = normalized.slice('/creators'.length) || '/';
    return { name: 'creators', subPath: sub };
  }

  if (normalized === '/') {
    return { name: 'home' };
  }
  if (normalized === '/listen' || normalized === '/player') {
    return { name: 'home' };
  }
  if (normalized === '/explore') {
    return { name: 'explore', mode: 'home' };
  }
  if (normalized === '/explore/new-releases') {
    return { name: 'explore', mode: 'new-releases' };
  }
  if (normalized === '/explore/charts') {
    return { name: 'explore', mode: 'charts' };
  }
  if (normalized === '/explore/moods') {
    return { name: 'explore', mode: 'moods' };
  }
  if (normalized.startsWith('/explore/moods/')) {
    return {
      name: 'explore',
      mode: 'mood-detail',
      moodSlug: decodeURIComponent(normalized.slice('/explore/moods/'.length)),
    };
  }
  if (normalized.startsWith('/release/')) {
    return { name: 'release', slug: decodeURIComponent(normalized.slice('/release/'.length)) };
  }
  if (normalized === '/about-us') return { name: 'landing', page: 'about' };
  if (normalized === '/events') return { name: 'landing', page: 'events' };
  if (normalized === '/legal-notice') return { name: 'landing', page: 'legal' };
  if (
    normalized === '/lamhat' ||
    normalized === '/clips' ||
    normalized.startsWith('/clips/') ||
    normalized.startsWith('/lamhat/')
  ) {
    const pathClipId = normalized.startsWith('/clips/')
      ? decodeURIComponent(normalized.slice('/clips/'.length)).trim()
      : normalized.startsWith('/lamhat/')
      ? decodeURIComponent(normalized.slice('/lamhat/'.length)).trim()
      : '';
    const clipId = pathClipId || params.get('clip') || undefined;
    return { name: 'lamhat', clipId };
  }
  if (normalized === '/liked') {
    return { name: 'user_collection', section: 'tracks' };
  }
  if (normalized === '/auth/mobile-return') {
    return { name: 'mobile_auth_return' };
  }
  if (normalized === '/profile') {
    return { name: 'profile' };
  }
  if (normalized === '/courses') {
    return { name: 'courses' };
  }
  if (normalized === '/upload') {
    return { name: 'upload' };
  }
  if (normalized === '/creator-guidelines') {
    return { name: 'creator_guidelines' };
  }
  if (normalized.startsWith('/profile/')) {
    const rawHandle = decodeURIComponent(normalized.slice(9)).replace(/^@+/, '');
    if (rawHandle) return { name: 'user_profile', handle: rawHandle };
  }
  if (normalized.startsWith('/collection/')) {
    const sub = decodeURIComponent(normalized.slice(12)).toLowerCase();
    if (
      sub === 'mixes' ||
      sub === 'playlists' ||
      sub === 'albums' ||
      sub === 'tracks' ||
      sub === 'books' ||
      sub === 'profiles' ||
      sub === 'saved'
    ) {
      return { name: 'user_collection', section: sub };
    }
    return { name: 'collection', slug: decodeURIComponent(normalized.slice(12)) };
  }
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
  if (normalized.startsWith('/creator/')) {
    return { name: 'scholar', slug: decodeURIComponent(normalized.slice(9)) };
  }
  if (normalized.startsWith('/collection/')) {
    return { name: 'collection', slug: decodeURIComponent(normalized.slice(12)) };
  }
  if (normalized === '/halqah') return { name: 'halqah' };
  if (normalized.startsWith('/halqah/')) {
    return { name: 'halqah', code: decodeURIComponent(normalized.slice(8)) };
  }
  if (normalized === '/blend') return { name: 'blend' };
  if (normalized.startsWith('/blend/')) {
    return { name: 'blend', token: decodeURIComponent(normalized.slice(7)) };
  }
  if (normalized === '/recap') return { name: 'recap', period: 'monthly' };
  if (normalized.startsWith('/recap/')) {
    return { name: 'recap', period: decodeURIComponent(normalized.slice(7)) };
  }
  if (normalized === '/studio') return { name: 'studio' };
  if (normalized === '/admin/mlops') return { name: 'admin_mlops' };
  if (normalized === '/tadabbur' || normalized.startsWith('/tadabbur/')) {
    const sub = normalized.slice('/tadabbur'.length) || '/';
    return { name: 'tadabbur', subPath: sub };
  }
  if (normalized === '/masail' || normalized.startsWith('/masail/')) {
    return { name: 'tadabbur', subPath: normalized };
  }
  if (normalized === '/download') return { name: 'download' };
  if (normalized === '/import') return { name: 'import' };
  if (normalized.startsWith('/embed/track/')) {
    const id = decodeURIComponent(normalized.slice('/embed/track/'.length)).trim();
    if (id) return { name: 'embed_track', id };
  }
  if (normalized.startsWith('/track/') || normalized.startsWith('/t/')) {
    const prefixLen = normalized.startsWith('/t/') ? 3 : 7;
    const rawT = params.get('t');
    const parsedT = rawT ? Number.parseInt(rawT, 10) : NaN;
    const startSec = Number.isFinite(parsedT) && parsedT > 0 ? parsedT : undefined;
    return { name: 'track', slug: decodeURIComponent(normalized.slice(prefixLen)), startSec };
  }
  if (normalized.startsWith('/playlist/')) {
    return { name: 'playlist', id: decodeURIComponent(normalized.slice(10)) };
  }
  if (normalized === '/library') {
    return { name: 'library', tab: params.get('tab') === 'offline' ? 'offline' : 'all' };
  }
  if (normalized === '/offline') return { name: 'offline' };
  if (normalized === '/settings') return { name: 'settings' };
  if (normalized === '/tools' || normalized === '/tools/salah') {
    return { name: 'tool', tool: 'salah' };
  }
  if (normalized === '/tools/qibla') return { name: 'tool', tool: 'qibla' };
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
    const catSlug = decodeURIComponent(normalized.slice(10)).toLowerCase();
    if (KNOWN_CATEGORY_SLUGS.has(catSlug)) {
      return { name: 'category', slug: catSlug === 'radio' ? 'radios' : catSlug };
    }
    return { name: 'notfound', path: normalized };
  }

  // Clean top-level whitelisted category routes: /quran, /bayans, /naats, /nasheeds, /radios, /radio, /azkar
  const segments = normalized.slice(1).split('/').filter(Boolean);
  if (segments.length === 1) {
    const firstSegment = decodeURIComponent(segments[0]).toLowerCase();
    if (KNOWN_CATEGORY_SLUGS.has(firstSegment)) {
      return { name: 'category', slug: firstSegment === 'radio' ? 'radios' : firstSegment };
    }
  }

  return { name: 'notfound', path: normalized };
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
