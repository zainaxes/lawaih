/**
 * Lawaih Phase 6 — Module 4: Ethical Monetization ("Lawaih Plus"),
 * Verified Billing Webhooks & User-Centric Monthly Scholar Payouts
 *
 * Core Ethics:
 *  - Quran playback is 100% Free with Zero Ads Forever
 *  - User-Centric Payouts: 70% of each Plus/Patron member's monthly fee goes strictly to
 *    the verified scholars THAT SPECIFIC USER organically listened to (>=30s entropy-filtered)
 *  - Optional 1-tap direct Scholar Patronage / Sadaqah
 *
 * Routes:
 *  - GET  /api/v1/billing/status
 *  - POST /api/v1/billing/checkout
 *  - POST /api/v1/billing/patronage
 *  - POST /api/v1/billing/webhook  (HMAC-SHA256 verified)
 *  - GET  /api/v1/creator/payouts
 *  - POST /api/v1/admin/payouts/run
 */

import { UUID_RE, requireAuth, supabaseServiceFetch, v1Json } from './authMiddleware.js';
import { timingSafeEqualStr } from './streamGuard.js';

export const PLANS = {
  plus_monthly: {
    tier: 'plus',
    name: 'Lawaih Plus',
    monthly_amount_cents: 499,
    currency: 'USD',
  },
  patron_monthly: {
    tier: 'patron',
    name: 'Lawaih Patron',
    monthly_amount_cents: 999,
    currency: 'USD',
  },
};

export function getEntitlementsForTier(tier) {
  const t = tier === 'plus' || tier === 'patron' ? tier : 'free';
  return {
    tier: t,
    ad_free_quran: true, // Always free for every Muslim worldwide
    lossless_master_audio: t !== 'free',
    smart_offline_packs: t !== 'free',
    user_centric_scholar_support: t !== 'free',
    patron_badge: t === 'patron',
  };
}

/**
 * Verifies an HMAC-SHA256 hex webhook signature cleanly in constant time.
 */
export async function verifyBillingWebhookSignature(rawBody, signatureHeader, secret) {
  if (!rawBody || !signatureHeader || !secret) return false;
  const sigHex = String(signatureHeader)
    .trim()
    .replace(/^sha256=/i, '')
    .toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(sigHex)) return false;

  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(String(secret)),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody));
  const expectedHex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');

  return timingSafeEqualStr(sigHex, expectedHex);
}

export async function handleBillingV1Route(request, env, pathname, url) {
  // POST /api/v1/billing/webhook — Server-to-server signed webhook (no user JWT)
  if (pathname === '/api/v1/billing/webhook') {
    if (request.method !== 'POST') {
      return v1Json(request, { ok: false, error: 'Method not allowed' }, 405);
    }
    const webhookSecret = String(env?.BILLING_WEBHOOK_SECRET || '').trim();
    if (!webhookSecret) {
      return v1Json(request, { ok: false, error: 'Billing webhook secret is not configured' }, 503);
    }

    const rawBody = await request.text();
    const sigHeader =
      request.headers.get('X-Lawaih-Signature') ||
      request.headers.get('Paddle-Signature') ||
      request.headers.get('Stripe-Signature') ||
      '';

    const isValid = await verifyBillingWebhookSignature(rawBody, sigHeader, webhookSecret);
    if (!isValid) {
      return v1Json(request, { ok: false, error: 'Invalid webhook signature' }, 401);
    }

    let event;
    try {
      event = JSON.parse(rawBody);
    } catch {
      return v1Json(request, { ok: false, error: 'Invalid webhook JSON' }, 400);
    }

    const eventType = String(event?.type || '');

    // Subscription lifecycle updates (Stripe / Paddle / Google Play / Apple IAP normalized)
    if (
      eventType === 'subscription.active' ||
      eventType === 'subscription.updated' ||
      eventType === 'subscription.canceled'
    ) {
      const userId = String(event?.data?.user_id || '').trim();
      const tier = ['free', 'plus', 'patron'].includes(event?.data?.tier)
        ? event.data.tier
        : 'free';
      const status = ['active', 'past_due', 'canceled', 'expired'].includes(event?.data?.status)
        ? event.data.status
        : eventType === 'subscription.canceled'
          ? 'canceled'
          : 'active';
      const provider = ['web_stripe', 'web_paddle', 'google_play', 'apple_iap', 'manual'].includes(
        event?.data?.provider
      )
        ? event.data.provider
        : 'web_stripe';
      const amountCents = Math.max(0, Math.floor(Number(event?.data?.monthly_amount_cents ?? 0)));

      if (!UUID_RE.test(userId)) {
        return v1Json(request, { ok: false, error: 'Invalid user_id in webhook payload' }, 400);
      }

      const res = await supabaseServiceFetch(env, 'user_subscriptions?on_conflict=user_id', {
        method: 'POST',
        headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
        body: JSON.stringify({
          user_id: userId,
          tier: status === 'canceled' || status === 'expired' ? 'free' : tier,
          provider,
          provider_customer_id: event?.data?.provider_customer_id || null,
          provider_subscription_id: event?.data?.provider_subscription_id || null,
          status,
          monthly_amount_cents: amountCents,
          currency: String(event?.data?.currency || 'USD').slice(0, 8),
          current_period_end: event?.data?.current_period_end || null,
          updated_at: new Date().toISOString(),
        }),
      });
      if (!res.ok) {
        return v1Json(request, { ok: false, error: 'Failed to persist subscription state' }, 500);
      }
      return v1Json(request, { ok: true, data: { processed: eventType, user_id: userId }, next_cursor: null, error: null });
    }

    // Direct Scholar Patronage / Sadaqah payment completion
    if (eventType === 'patronage.completed') {
      const scholarId = String(event?.data?.scholar_id || '').trim();
      const donorUserId = event?.data?.donor_user_id ? String(event.data.donor_user_id).trim() : null;
      const amountCents = Math.floor(Number(event?.data?.amount_cents ?? 0));
      const paymentId = String(event?.data?.provider_payment_id || '').trim();

      if (!UUID_RE.test(scholarId) || amountCents < 100 || !paymentId) {
        return v1Json(request, { ok: false, error: 'Invalid patronage webhook fields' }, 400);
      }

      const res = await supabaseServiceFetch(
        env,
        'scholar_patronage_txns?on_conflict=provider_payment_id',
        {
          method: 'POST',
          headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
          body: JSON.stringify({
            donor_user_id: donorUserId && UUID_RE.test(donorUserId) ? donorUserId : null,
            scholar_id: scholarId,
            amount_cents: amountCents,
            currency: String(event?.data?.currency || 'USD').slice(0, 8),
            provider: String(event?.data?.provider || 'web_stripe').slice(0, 32),
            provider_payment_id: paymentId,
            status: 'completed',
          }),
        }
      );
      if (!res.ok) {
        return v1Json(request, { ok: false, error: 'Failed to record patronage transaction' }, 500);
      }
      return v1Json(request, { ok: true, data: { processed: eventType, scholar_id: scholarId }, next_cursor: null, error: null });
    }

    return v1Json(request, { ok: true, data: { ignored: eventType }, next_cursor: null, error: null });
  }

  // GET /api/v1/billing/status
  if (pathname === '/api/v1/billing/status' && request.method === 'GET') {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    let sub = null;
    try {
      const res = await supabaseServiceFetch(
        env,
        `user_subscriptions?user_id=eq.${encodeURIComponent(auth.user.id)}&select=*&limit=1`
      );
      if (res.ok) {
        const rows = await res.json();
        sub = Array.isArray(rows) ? rows[0] || null : null;
      }
    } catch {
      // Fallback to free tier
    }

    const activeTier = sub && sub.status === 'active' ? sub.tier : 'free';
    return v1Json(request, {
      ok: true,
      data: {
        tier: activeTier,
        subscription: sub,
        entitlements: getEntitlementsForTier(activeTier),
        plans: PLANS,
      },
      next_cursor: null,
      error: null,
    });
  }

  // POST /api/v1/billing/checkout (Lawaih Plus / Patron web checkout)
  if (pathname === '/api/v1/billing/checkout' && request.method === 'POST') {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return v1Json(request, { ok: false, error: 'Invalid JSON body' }, 400);
    }

    const planKey = String(body?.plan || 'plus_monthly').trim();
    const plan = PLANS[planKey];
    if (!plan) {
      return v1Json(request, { ok: false, error: 'Unknown plan. Choose plus_monthly or patron_monthly' }, 400);
    }

    const stripeKey = String(env?.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      return v1Json(
        request,
        {
          ok: false,
          error: 'Web payment processor is not yet connected (STRIPE_SECRET_KEY pending)',
        },
        503
      );
    }

    // Create real server-side Stripe Checkout Session
    const form = new URLSearchParams();
    form.set('mode', 'subscription');
    form.set('success_url', 'https://lawaih.zainaxes.com/?plus=success');
    form.set('cancel_url', 'https://lawaih.zainaxes.com/?plus=canceled');
    form.set('client_reference_id', auth.user.id);
    form.set('metadata[user_id]', auth.user.id);
    form.set('metadata[tier]', plan.tier);
    form.set('line_items[0][price_data][currency]', plan.currency.toLowerCase());
    form.set('line_items[0][price_data][product_data][name]', plan.name);
    form.set('line_items[0][price_data][unit_amount]', String(plan.monthly_amount_cents));
    form.set('line_items[0][price_data][recurring][interval]', 'month');
    form.set('line_items[0][quantity]', '1');

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    }).catch(() => null);

    if (!stripeRes || !stripeRes.ok) {
      return v1Json(request, { ok: false, error: 'Unable to initialize checkout session' }, 502);
    }
    const session = await stripeRes.json();
    return v1Json(request, {
      ok: true,
      data: { checkout_url: session.url, session_id: session.id, plan: planKey },
      next_cursor: null,
      error: null,
    });
  }

  // POST /api/v1/billing/patronage (1-tap Direct Scholar Sadaqah / Patronage)
  if (pathname === '/api/v1/billing/patronage' && request.method === 'POST') {
    const auth = await requireAuth(request, env);
    if (!auth.ok) return auth.response;

    let body;
    try {
      body = await request.json();
    } catch {
      return v1Json(request, { ok: false, error: 'Invalid JSON body' }, 400);
    }
    const scholarId = String(body?.scholar_id || '').trim();
    const amountCents = Math.floor(Number(body?.amount_cents ?? 500));
    if (!UUID_RE.test(scholarId)) {
      return v1Json(request, { ok: false, error: 'Valid scholar_id UUID is required' }, 400);
    }
    if (amountCents < 100 || amountCents > 500_000) {
      return v1Json(request, { ok: false, error: 'amount_cents must be between 100 and 500000' }, 400);
    }

    const stripeKey = String(env?.STRIPE_SECRET_KEY || '').trim();
    if (!stripeKey) {
      return v1Json(
        request,
        { ok: false, error: 'Direct scholar patronage checkout is not yet configured' },
        503
      );
    }

    const form = new URLSearchParams();
    form.set('mode', 'payment');
    form.set('success_url', `https://lawaih.zainaxes.com/scholar/${encodeURIComponent(scholarId)}?patronage=thanks`);
    form.set('cancel_url', `https://lawaih.zainaxes.com/scholar/${encodeURIComponent(scholarId)}`);
    form.set('metadata[type]', 'scholar_patronage');
    form.set('metadata[donor_user_id]', auth.user.id);
    form.set('metadata[scholar_id]', scholarId);
    form.set('line_items[0][price_data][currency]', 'usd');
    form.set('line_items[0][price_data][product_data][name]', 'Direct Scholar Support (Lawaih Patronage)');
    form.set('line_items[0][price_data][unit_amount]', String(amountCents));
    form.set('line_items[0][quantity]', '1');

    const stripeRes = await fetch('https://api.stripe.com/v1/checkout/sessions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${stripeKey}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    }).catch(() => null);

    if (!stripeRes || !stripeRes.ok) {
      return v1Json(request, { ok: false, error: 'Unable to start patronage checkout' }, 502);
    }
    const session = await stripeRes.json();
    return v1Json(request, {
      ok: true,
      data: { checkout_url: session.url, session_id: session.id, scholar_id: scholarId, amount_cents: amountCents },
      next_cursor: null,
      error: null,
    });
  }

  // GET /api/v1/creator/payouts — Transparent User-Centric Payout Ledger for Creator Studio
  if (pathname === '/api/v1/creator/payouts' && request.method === 'GET') {
    const auth = await requireAuth(request, env, ['creator', 'admin']);
    if (!auth.ok) return auth.response;

    const requestedScholarId = url.searchParams.get('scholarId')?.trim() || '';
    const scholarId =
      auth.profile.role === 'admin' && UUID_RE.test(requestedScholarId)
        ? requestedScholarId
        : auth.profile.verified_scholar_id;

    if (!scholarId || !UUID_RE.test(scholarId)) {
      return v1Json(request, {
        ok: true,
        data: {
          scholar_id: null,
          model: 'user_centric_70pct_organic_split',
          ledger: [],
          lifetime_payout_cents: 0,
          lifetime_patronage_cents: 0,
        },
        next_cursor: null,
        error: null,
      });
    }

    try {
      const res = await supabaseServiceFetch(
        env,
        `scholar_payout_ledger?scholar_id=eq.${encodeURIComponent(scholarId)}&select=*&order=period_month.desc&limit=24`
      );
      const ledger = res.ok ? await res.json() : [];
      const lifetimePayout = ledger.reduce((sum, r) => sum + Number(r.total_payout_cents || 0), 0);
      const lifetimePatronage = ledger.reduce((sum, r) => sum + Number(r.patronage_cents || 0), 0);

      return v1Json(request, {
        ok: true,
        data: {
          scholar_id: scholarId,
          model: 'user_centric_70pct_organic_split',
          ledger,
          lifetime_payout_cents: lifetimePayout,
          lifetime_patronage_cents: lifetimePatronage,
        },
        next_cursor: null,
        error: null,
      });
    } catch {
      return v1Json(request, { ok: false, error: 'Failed to fetch payout ledger' }, 502);
    }
  }

  // POST /api/v1/admin/payouts/run — Admin trigger for monthly user-centric payout computation
  if (pathname === '/api/v1/admin/payouts/run' && request.method === 'POST') {
    const auth = await requireAuth(request, env, ['admin']);
    if (!auth.ok) return auth.response;

    let body = {};
    try {
      body = await request.json();
    } catch {
      // default current month
    }
    const periodMonth =
      typeof body?.period_month === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.period_month)
        ? body.period_month
        : new Date().toISOString().slice(0, 7) + '-01';

    try {
      const res = await supabaseServiceFetch(env, 'rpc/compute_monthly_scholar_payouts', {
        method: 'POST',
        body: JSON.stringify({ p_period_month: periodMonth }),
      });
      if (!res.ok) {
        return v1Json(request, { ok: false, error: 'Monthly payout computation failed' }, 500);
      }
      const data = await res.json();
      return v1Json(request, { ok: true, data, next_cursor: null, error: null });
    } catch {
      return v1Json(request, { ok: false, error: 'Payout RPC error' }, 502);
    }
  }

  return v1Json(request, { ok: false, error: 'Unknown billing endpoint' }, 404);
}
