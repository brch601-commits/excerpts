// Excerpts Cloud — payment-webhook
//
// Receives the provider's "payment succeeded" event, verifies the signature,
// and extends the user's plan by PLAN_MONTHS (idempotent per reference).
//
// Paystack: Dashboard → Settings → API Keys & Webhooks → Webhook URL:
//   https://<project>.supabase.co/functions/v1/payment-webhook
// Stripe:   Developers → Webhooks → endpoint (same URL), events:
//   checkout.session.completed, invoice.paid
//
// Secrets: SERVICE_ROLE_KEY (Project settings → API → service_role),
//          PAYSTACK_SECRET_KEY and/or STRIPE_WEBHOOK_SECRET, PLAN_MONTHS.
//
// Deploy with JWT verification OFF (providers do not send a Supabase JWT):
//   supabase functions deploy payment-webhook --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js@2';

function hex(buf: ArrayBuffer): string {
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function hmac(algo: 'SHA-512' | 'SHA-256', secret: string, payload: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: algo }, false, ['sign']);
  return hex(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(payload)));
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  const raw = await req.text();
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SERVICE_ROLE_KEY') ?? Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const defaultMonths = Number(Deno.env.get('PLAN_MONTHS') ?? '1');

  async function grant(userId: string, provider: string, reference: string, amount: number | null, currency: string | null, months: number, rawEvent: unknown): Promise<Response> {
    // Idempotent: a reference is only ever granted once.
    const { data: existing } = await admin.from('payments').select('id').eq('reference', reference).maybeSingle();
    if (existing) return new Response('already processed', { status: 200 });
    const { error: insertError } = await admin.from('payments').insert({ user_id: userId, provider, reference, amount, currency, months, status: 'paid', raw: rawEvent });
    if (insertError) return new Response(`payments insert failed: ${insertError.message}`, { status: 500 });
    const { error } = await admin.rpc('grant_premium', { uid: userId, add_months: months, source: provider });
    if (error) return new Response(`grant failed: ${error.message}`, { status: 500 });
    return new Response('ok', { status: 200 });
  }

  // ---------------------------------------------------------------- Paystack
  const paystackSig = req.headers.get('x-paystack-signature');
  if (paystackSig) {
    const secret = Deno.env.get('PAYSTACK_SECRET_KEY');
    if (!secret) return new Response('paystack not configured', { status: 500 });
    const expected = await hmac('SHA-512', secret, raw);
    if (!timingSafeEqual(expected, paystackSig)) return new Response('bad signature', { status: 401 });
    const event = JSON.parse(raw);
    if (event.event === 'charge.success' && event.data?.status === 'success') {
      const meta = event.data.metadata ?? {};
      const userId = meta.user_id as string | undefined;
      if (!userId) return new Response('no user_id in metadata', { status: 200 });
      const months = Number(meta.months ?? defaultMonths) || defaultMonths;
      return grant(userId, 'paystack', String(event.data.reference), Number(event.data.amount) / 100, event.data.currency ?? null, months, event);
    }
    return new Response('ignored', { status: 200 });
  }

  // ------------------------------------------------------------------ Stripe
  const stripeSig = req.headers.get('stripe-signature');
  if (stripeSig) {
    const secret = Deno.env.get('STRIPE_WEBHOOK_SECRET');
    if (!secret) return new Response('stripe not configured', { status: 500 });
    const parts = Object.fromEntries(stripeSig.split(',').map((p) => p.split('=') as [string, string]));
    const expected = await hmac('SHA-256', secret, `${parts.t}.${raw}`);
    if (!parts.v1 || !timingSafeEqual(expected, parts.v1)) return new Response('bad signature', { status: 401 });
    if (Math.abs(Date.now() / 1000 - Number(parts.t)) > 600) return new Response('stale signature', { status: 401 });
    const event = JSON.parse(raw);
    const obj = event.data?.object ?? {};
    if (event.type === 'checkout.session.completed' && obj.mode === 'payment' && obj.payment_status === 'paid') {
      const userId = obj.metadata?.user_id ?? obj.client_reference_id;
      if (!userId) return new Response('no user id', { status: 200 });
      const months = Number(obj.metadata?.months ?? defaultMonths) || defaultMonths;
      return grant(userId, 'stripe', String(obj.id), Number(obj.amount_total ?? 0) / 100, obj.currency ?? null, months, event);
    }
    if (event.type === 'invoice.paid') {
      // Subscription renewals (and the first invoice) carry the user id in the subscription metadata.
      const userId = obj.subscription_details?.metadata?.user_id ?? obj.lines?.data?.[0]?.metadata?.user_id ?? obj.metadata?.user_id;
      if (!userId) return new Response('no user id on invoice', { status: 200 });
      const months = Number(obj.subscription_details?.metadata?.months ?? defaultMonths) || defaultMonths;
      return grant(userId, 'stripe', String(obj.id), Number(obj.amount_paid ?? 0) / 100, obj.currency ?? null, months, event);
    }
    return new Response('ignored', { status: 200 });
  }

  return new Response('unknown provider', { status: 400 });
});
