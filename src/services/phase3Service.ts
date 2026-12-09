/**
 * Lawaih Phase 3 — Social Lock-In, Viral Sharing & Creator Studio Client Service
 *
 * Wraps Cloudflare Worker endpoints:
 *  - Halqah Live Synced Rooms (`/api/halqah/*` + Durable Object WebSocket)
 *  - Lawaih Blend (`/api/blend/*`)
 *  - Reflection Recap (`/api/recap/:period`)
 *  - Scholar & Creator Studio Diagnostics & Lamhat Publisher (`/api/studio/*`)
 */

import { Platform } from 'react-native';
import { Track } from '../types/catalog';
import { telemetryService } from './telemetryService';
import { getApiOrigin } from '../platform/detect';

const API_BASE = getApiOrigin();

export type HalqahTemplateType =
  | 'custom'
  | 'friday_kahf'
  | 'tahajjud_mulk'
  | 'seerah_circle'
  | 'naat_mehfil';

export interface HalqahTrackSummary {
  id: string;
  title: string;
  reciter_name?: string;
  category_slug?: string;
  cover_url?: string | null;
  audio_url?: string | null;
  duration_sec?: number;
  surah_number?: number | null;
  quran_com_reciter_id?: number | null;
}

export interface HalqahRoomState {
  room_code: string;
  title: string;
  template_type: HalqahTemplateType;
  host_id: string;
  host_name: string;
  queue_mode: 'host_only' | 'collaborative';
  track_id: string | null;
  track_meta: HalqahTrackSummary | null;
  playback_state: 'playing' | 'paused';
  position_ms: number;
  server_timestamp_ms: number;
  queue: HalqahTrackSummary[];
  listener_count: number;
}

export interface BlendTrackEntry {
  track_id: string;
  title: string;
  reciter_id?: string | null;
  reciter_name: string;
  category_slug: string;
  cover_url?: string | null;
  audio_url?: string | null;
  duration_sec?: number;
  surah_number?: number | null;
  quran_com_reciter_id?: number | null;
  contributor: 'A' | 'B';
}

export interface BlendPlaylistData {
  id?: string;
  invite_token: string;
  user_a: string;
  user_b: string;
  user_a_name: string;
  user_b_name: string;
  harmony_pct: number;
  shared_top_reciter_name?: string | null;
  tracks: BlendTrackEntry[];
}

export interface RecapSnapshotData {
  user_id: string;
  period_key: string;
  total_minutes: number;
  format_minutes: {
    quran: number;
    lecture: number;
    naat: number;
    book: number;
  };
  top_reciter_id?: string | null;
  top_reciter_name?: string | null;
  top_reciter_avatar?: string | null;
  top_surah_number?: number | null;
  top_surah_title?: string | null;
  top_track_id?: string | null;
  top_track_title?: string | null;
  top_track_audio_url?: string | null;
  top_track_hook_sec?: number | null;
  top_track_cover_url?: string | null;
  temporal_badge: string;
  temporal_badge_subtitle: string;
  longest_streak_days: number;
}

export interface StudioTrackDiagnostic {
  track_id: string;
  title: string;
  category_slug: string;
  duration_sec: number;
  cover_url?: string | null;
  total_plays: number;
  save_rate: number;
  completion_rate: number;
  early_skip_rate: number;
  lamhat_conversion_rate: number;
  top_hook_sec: number;
  top_hook_rewinds: number;
  rewind_buckets: Array<{ bucket_sec: number; rewind_count: number }>;
}

export interface StudioDiagnosticsResponse {
  ok: boolean;
  scholar?: {
    id: string;
    name: string;
    slug: string;
    avatar_url?: string | null;
    verified_badge?: boolean;
  };
  algorithmic_tier?: number;
  algorithmic_tier_label?: string;
  summary?: {
    total_plays: number;
    avg_save_rate: number;
    avg_completion_rate: number;
    avg_early_skip_rate: number;
    avg_lamhat_conversion_rate: number;
  };
  tracks?: StudioTrackDiagnostic[];
  error?: string;
}

export function getPhase3UserId(): string {
  return telemetryService.getUserId();
}

export function trackToHalqahSummary(track: Track): HalqahTrackSummary {
  return {
    id: track.id,
    title: track.title,
    reciter_name: track.reciter?.name || 'Verified Scholar',
    category_slug: track.category?.slug || 'quran',
    cover_url: track.cover_url || track.reciter?.avatar_url || null,
    audio_url: track.audio_320k_url || track.audio_64k_url || null,
    duration_sec: track.duration_sec || 300,
    surah_number: track.surah_number ?? null,
    quran_com_reciter_id: track.quran_com_reciter_id ?? null,
  };
}

export function buildHalqahWsUrl(roomCode: string, userId: string, displayName: string): string {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/api/halqah/${encodeURIComponent(
      roomCode
    )}/ws?userId=${encodeURIComponent(userId)}&name=${encodeURIComponent(displayName)}`;
  }
  return `wss://lawaih.zainaxes.com/api/halqah/${encodeURIComponent(
    roomCode
  )}/ws?userId=${encodeURIComponent(userId)}&name=${encodeURIComponent(displayName)}`;
}

// ---------------------------------------------------------------------------
// 1. HALQAH API
// ---------------------------------------------------------------------------
export async function createHalqahRoom(params: {
  title?: string;
  hostName?: string;
  templateType?: HalqahTemplateType;
  queueMode?: 'host_only' | 'collaborative';
  track?: Track | null;
}): Promise<{ ok: boolean; room_code?: string; share_url?: string; state?: HalqahRoomState; error?: string }> {
  const userId = getPhase3UserId();
  try {
    const res = await fetch(`${API_BASE}/api/halqah/rooms`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Lawaih-User': userId,
      },
      body: JSON.stringify({
        userId,
        hostName: params.hostName || 'Host',
        title: params.title,
        template_type: params.templateType || 'custom',
        queue_mode: params.queueMode || 'host_only',
        track: params.track ? trackToHalqahSummary(params.track) : null,
      }),
    });
    return await res.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function fetchHalqahRoom(
  roomCode: string
): Promise<{ ok: boolean; room?: Record<string, unknown>; live_state?: HalqahRoomState | null; error?: string }> {
  try {
    const res = await fetch(`${API_BASE}/api/halqah/${encodeURIComponent(roomCode)}`);
    return await res.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function reportHalqahCoListen(roomCode: string, trackIds: string[]): Promise<void> {
  if (trackIds.length < 2) return;
  try {
    await fetch(`${API_BASE}/api/halqah/${encodeURIComponent(roomCode)}/colisten`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ track_ids: trackIds.slice(0, 12) }),
    });
  } catch {
    // Non-critical telemetry edge
  }
}

// ---------------------------------------------------------------------------
// 2. BLEND API
// ---------------------------------------------------------------------------
export async function createBlendInvite(creatorName: string): Promise<{
  ok: boolean;
  invite_token?: string;
  share_url?: string;
  creator_name?: string;
  error?: string;
}> {
  const userId = getPhase3UserId();
  try {
    const res = await fetch(`${API_BASE}/api/blend/invite`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lawaih-User': userId },
      body: JSON.stringify({ userId, creatorName }),
    });
    return await res.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function fetchBlendByToken(token: string): Promise<{
  ok: boolean;
  status?: 'pending' | 'accepted' | 'expired';
  invite?: { invite_token: string; creator_name: string; created_at?: string };
  blend?: BlendPlaylistData;
  error?: string;
}> {
  try {
    const res = await fetch(`${API_BASE}/api/blend/${encodeURIComponent(token)}`);
    return await res.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function acceptBlendInvite(
  inviteToken: string,
  userName: string
): Promise<{ ok: boolean; blend?: BlendPlaylistData; error?: string }> {
  const userId = getPhase3UserId();
  try {
    const res = await fetch(`${API_BASE}/api/blend/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Lawaih-User': userId },
      body: JSON.stringify({ invite_token: inviteToken, userId, userName }),
    });
    return await res.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

// ---------------------------------------------------------------------------
// 3. REFLECTION RECAP API
// ---------------------------------------------------------------------------
export async function fetchUserRecap(
  periodKey: string
): Promise<{ ok: boolean; recap?: RecapSnapshotData; error?: string }> {
  const userId = getPhase3UserId();
  try {
    const res = await fetch(
      `${API_BASE}/api/recap/${encodeURIComponent(periodKey)}?userId=${encodeURIComponent(userId)}`,
      { headers: { 'X-Lawaih-User': userId } }
    );
    return await res.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

// ---------------------------------------------------------------------------
// 4. CREATOR STUDIO API
// ---------------------------------------------------------------------------
export async function fetchStudioDiagnostics(scholarId: string): Promise<StudioDiagnosticsResponse> {
  try {
    const res = await fetch(
      `${API_BASE}/api/studio/diagnostics?scholarId=${encodeURIComponent(scholarId)}`
    );
    return await res.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function publishOfficialLamhatClip(params: {
  trackId: string;
  clipStartSec: number;
  clipEndSec: number;
  captionPreview?: string;
  accessToken: string;
}): Promise<{ ok: boolean; error?: string }> {
  try {
    const res = await fetch(`${API_BASE}/api/studio/lamhat-clip`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${params.accessToken}`,
      },
      body: JSON.stringify({
        track_id: params.trackId,
        clip_start_sec: params.clipStartSec,
        clip_end_sec: params.clipEndSec,
        caption_preview: params.captionPreview || '',
      }),
    });
    return await res.json();
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}
