/**
 * Taffarus Prompt 2 — Optional Solo-Founder Telegram Alert & 1-Tap Moderation Webhook
 *
 * Activated only when `TELEGRAM_BOT_TOKEN` and `TELEGRAM_ADMIN_CHAT_ID` are set on the Worker.
 */

import { UUID_RE, supabaseServiceFetch } from '../authMiddleware.js';

export async function sendTelegramModerationAlert(env, track, latestReason) {
  const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
  const chatId = String(env?.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  if (!botToken || !chatId || !track?.id) return;

  const text = [
    'Taffarus Auto-Hide Alert (3+ Reports)',
    `Title: ${String(track.title || 'Untitled').slice(0, 140)}`,
    `Category: ${track.category_slug || 'unknown'}`,
    `Latest Reason: ${latestReason || 'community_report'}`,
    `Track ID: ${track.id}`,
  ].join('\n');

  await fetch(`https://api.telegram.org/bot${botToken}/sendMessage`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text,
      reply_markup: {
        inline_keyboard: [
          [
            { text: 'Restore Live', callback_data: `restore:${track.id}` },
            { text: 'Delete & Blacklist', callback_data: `blacklist:${track.id}` },
          ],
          [{ text: 'Suspend Uploader', callback_data: `ban:${track.id}` }],
        ],
      },
    }),
  });
}

/**
 * POST /api/webhooks/telegram — Secret-verified Telegram inline button callback handler.
 */
export async function handleTelegramWebhook(request, env) {
  const botToken = String(env?.TELEGRAM_BOT_TOKEN || '').trim();
  const adminChatId = String(env?.TELEGRAM_ADMIN_CHAT_ID || '').trim();
  const expectedSecret = String(env?.TELEGRAM_WEBHOOK_SECRET || '').trim();

  if (!botToken || !adminChatId) {
    return new Response(JSON.stringify({ ok: false, error: 'Telegram bot not configured' }), {
      status: 503,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  if (expectedSecret) {
    const provided = request.headers.get('X-Telegram-Bot-Api-Secret-Token') || '';
    if (provided !== expectedSecret) {
      return new Response(JSON.stringify({ ok: false, error: 'Forbidden' }), {
        status: 403,
        headers: { 'Content-Type': 'application/json' },
      });
    }
  }

  let update;
  try {
    update = await request.json();
  } catch {
    return new Response(JSON.stringify({ ok: false }), { status: 400 });
  }

  const cb = update?.callback_query;
  if (!cb) {
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }

  const msgChatId = String(cb.message?.chat?.id || '');
  if (msgChatId !== adminChatId) {
    return new Response(JSON.stringify({ ok: false, error: 'Unauthorized chat' }), { status: 403 });
  }

  const [action, trackId] = String(cb.data || '').split(':');
  if (!UUID_RE.test(trackId || '')) {
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  }

  const trackRes = await supabaseServiceFetch(
    env,
    `tracks?id=eq.${encodeURIComponent(trackId)}&select=id,uploaded_by,media_sha256,audio_fingerprint,r2_hot_key&limit=1`
  );
  const rows = trackRes.ok ? await trackRes.json() : [];
  const track = Array.isArray(rows) ? rows[0] : null;
  let answerText = 'Done';

  if (track) {
    if (action === 'restore') {
      await supabaseServiceFetch(env, `tracks?id=eq.${encodeURIComponent(trackId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          moderation_status: 'published',
          moderation_reason: null,
          is_verified_sunni: true,
        }),
      });
      answerText = 'Restored live';
    } else if (action === 'blacklist') {
      if (track.media_sha256) {
        await supabaseServiceFetch(env, 'blocked_media_hashes', {
          method: 'POST',
          headers: { Prefer: 'resolution=ignore-duplicates' },
          body: JSON.stringify({
            sha256: track.media_sha256,
            audio_fingerprint: track.audio_fingerprint || null,
            reason: 'Blacklisted via Telegram admin action',
          }),
        });
      }
      if (track.r2_hot_key && env.LAWAIH_R2) {
        await env.LAWAIH_R2.delete(track.r2_hot_key).catch(() => {});
      }
      await supabaseServiceFetch(env, `tracks?id=eq.${encodeURIComponent(trackId)}`, {
        method: 'DELETE',
      });
      answerText = 'Deleted & blacklisted';
    } else if (action === 'ban' && track.uploaded_by) {
      await supabaseServiceFetch(env, `creator_profiles?id=eq.${encodeURIComponent(track.uploaded_by)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          is_banned: true,
          ban_reason: 'Suspended by Taffarus admin moderation',
          banned_at: new Date().toISOString(),
        }),
      });
      await supabaseServiceFetch(env, `tracks?id=eq.${encodeURIComponent(trackId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          moderation_status: 'rejected',
          moderation_reason: 'Removed due to uploader suspension',
        }),
      });
      answerText = 'Uploader suspended';
    }
  }

  await fetch(`https://api.telegram.org/bot${botToken}/answerCallbackQuery`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      callback_query_id: cb.id,
      text: answerText,
    }),
  }).catch(() => {});

  return new Response(JSON.stringify({ ok: true, action, trackId }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  });
}
