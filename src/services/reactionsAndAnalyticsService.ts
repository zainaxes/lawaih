import { supabase } from './supabaseClient';

export async function toggleTrackReaction(
  trackId: string,
  userId: string,
  reaction: 1 | -1 | 0
): Promise<void> {
  if (reaction === 0) {
    await supabase
      .from('track_reactions')
      .delete()
      .eq('track_id', trackId)
      .eq('user_id', userId);
    return;
  }
  await supabase.from('track_reactions').upsert(
    {
      track_id: trackId,
      user_id: userId,
      reaction,
    },
    { onConflict: 'user_id,track_id' }
  );
}

export async function fetchPublicLikeCount(trackId: string): Promise<number> {
  const { count } = await supabase
    .from('track_reactions')
    .select('*', { count: 'exact', head: true })
    .eq('track_id', trackId)
    .eq('reaction', 1);
  return count || 0;
}

export function reportPlayEvent(payload: {
  track_id: string;
  creator_id: string;
  user_id?: string | null;
  session_id: string;
  listen_seconds: number;
  completed?: boolean;
  is_lamhat?: boolean;
}): void {
  const minSec = payload.is_lamhat ? 3 : 20;
  if (payload.listen_seconds < minSec && !payload.completed) return;

  const body = JSON.stringify({
    track_id: payload.track_id,
    creator_id: payload.creator_id,
    user_id: payload.user_id || null,
    session_id: payload.session_id,
    listen_seconds: Math.round(payload.listen_seconds),
    completed: Boolean(payload.completed),
  });

  if (typeof navigator !== 'undefined' && navigator.sendBeacon) {
    const blob = new Blob([body], { type: 'application/json' });
    navigator.sendBeacon('/api/analytics/play', blob);
    return;
  }

  fetch('/api/analytics/play', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
    keepalive: true,
  }).catch(() => {});
}

export interface CreatorInsightsData {
  kpis: {
    total_plays: number;
    unique_listeners: number;
    total_listen_hours: number;
  };
  reactions: {
    total_likes: number;
    private_dislikes: number;
  };
  daily: Array<{ day: string; plays: number }>;
  geo: Array<{ country: string; city: string; plays: number }>;
}

export async function fetchCreatorInsights(
  creatorId: string,
  range: '7d' | '28d' | '90d' | 'all' = '28d'
): Promise<CreatorInsightsData | null> {
  const { data, error } = await supabase.rpc('get_creator_insights', {
    p_creator_id: creatorId,
    p_range: range,
  });
  if (error || !data) return null;
  return data as CreatorInsightsData;
}
