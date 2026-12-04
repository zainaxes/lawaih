import LZString from 'lz-string';
import { CustomPlaylist } from '../types/catalog';

export interface SharedPlaylistPayload {
  n: string; // name
  t: string[]; // trackIds
}

export function encodeSharedPlaylist(playlist: CustomPlaylist): {
  deepLink: string;
  webUrl: string;
  encoded: string;
} {
  const payload: SharedPlaylistPayload = {
    n: playlist.name.slice(0, 80),
    t: playlist.trackIds.slice(0, 80),
  };
  const compressed = LZString.compressToEncodedURIComponent(
    JSON.stringify(payload)
  );
  return {
    encoded: compressed,
    deepLink: `lawaih://playlist?data=${compressed}`,
    webUrl: `https://lawaih.zainaxes.com/?playlist=${compressed}`,
  };
}

export function decodeSharedPlaylist(
  rawUrlOrData: string
): { name: string; trackIds: string[] } | null {
  try {
    let encoded = rawUrlOrData.trim();
    if (encoded.includes('data=')) {
      const m = encoded.match(/[?&]data=([^&#]+)/);
      if (m) encoded = m[1];
    } else if (encoded.includes('playlist=')) {
      const m = encoded.match(/[?&]playlist=([^&#]+)/);
      if (m) encoded = m[1];
    }
    const json = LZString.decompressFromEncodedURIComponent(encoded);
    if (!json) return null;
    const parsed = JSON.parse(json) as Partial<SharedPlaylistPayload>;
    if (!parsed || !Array.isArray(parsed.t)) return null;
    return {
      name: typeof parsed.n === 'string' && parsed.n.trim() ? parsed.n.trim() : 'Shared Lawaih Playlist',
      trackIds: parsed.t.filter((x): x is string => typeof x === 'string'),
    };
  } catch {
    return null;
  }
}
