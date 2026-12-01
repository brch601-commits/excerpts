// Excerpts Cloud — create-checkout
//
// Starts a hosted checkout for the signed-in user and returns the page URL.
// Provider is chosen by PAYMENT_PROVIDER ("paystack" or "stripe"); the app
// may also pass { provider } to override when both are configured.
//
// Secrets (Dashboard → Edge Functions → Secrets, or `supabase secrets set`):
//   PAYMENT_PROVIDER=paystack|stripe
//   PLAN_MONTHS=1                   months granted per payment (default 1 — monthly)
//   PLAN_AMOUNT_MINOR=500           price in the smallest unit (500 = $5.00 / ₦5.00)
//   PLAN_CURRENCY=USD               Paystack: NGN or USD (USD only if enabled on your account)
//   PAYSTACK_SECRET_KEY=sk_...
//   PAYSTACK_PLAN_CODE=PLN_...      optional: makes it an auto-renewing quarterly subscription
//   STRIPE_SECRET_KEY=sk_...
//   STRIPE_PRICE_ID=price_...       optional: a recurring price → subscription; otherwise one-time
//
// Deploy:  supabase functions deploy create-checkout --no-verify-jwt=false
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const anonKey = Deno.env.get('SUPABASE_ANON_KEY')!;
    const authHeader = req.headers.get('Authorization') ?? '';
    const supabase = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: userData, error: userError } = await supabase.auth.getUser();
    if (userError || !userData.user) return json({ error: 'Sign in first.' }, 401);
    const user = userData.user;

    const body = (await req.json().catch(() => ({}))) as { provider?: string; return_url?: string };
    const provider = (body.provider ?? Deno.env.get('PAYMENT_PROVIDER') ?? 'paystack').toLowerCase();
    const months = Number(Deno.env.get('PLAN_MONTHS') ?? '1');
    const amountMinor = Number(Deno.env.get('PLAN_AMOUNT_MINOR') ?? '500');
    const currency = (Deno.env.get('PLAN_CURRENCY') ?? 'USD').toUpperCase();
    const returnUrl = body.return_url ?? 'excerpts-cloud://billing/return';
    const reference = `exc_${user.id.slice(0, 8)}_${Date.now().toString(36)}`;

    if (provider === 'paystack') {
      const secret = Deno.env.get('PAYSTACK_SECRET_KEY');
      if (!secret) return json({ error: 'Paystack is not configured on the server yet (PAYSTACK_SECRET_KEY).' }, 500);
      const plan = Deno.env.get('PAYSTACK_PLAN_CODE');
      const res = await fetch('https://api.paystack.co/transaction/initialize', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: user.email,
          amount: amountMinor,
          currency,
          reference,
          callback_url: returnUrl,
          // Cards plus Apple Pay (Paystack has no Google Pay); bank / mobile money for Nigeria.
          channels: ['card', 'apple_pay', 'bank', 'bank_transfer', 'ussd', 'mobile_money'],
          ...(plan ? { plan } : {}),
          metadata: { user_id: user.id, months, product: 'excerpts-plus', cancel_action: returnUrl },
        }),
      });
      const out = await res.json();
      if (!res.ok || !out.status) return json({ error: out.message ?? 'Paystack refused the request.' }, 502);
      return json({ url: out.data.authorization_url, reference: out.data.reference, provider: 'paystack' });
    }

    if (provider === 'stripe') {
      const secret = Deno.env.get('STRIPE_SECRET_KEY');
      if (!secret) return json({ error: 'Stripe is not configured on the server yet (STRIPE_SECRET_KEY).' }, 500);
      const priceId = Deno.env.get('STRIPE_PRICE_ID');
      const form = new URLSearchParams();
      form.set('success_url', `${returnUrl}?status=success&session_id={CHECKOUT_SESSION_ID}`);
      form.set('cancel_url', `${returnUrl}?status=cancel`);
      form.set('client_reference_id', user.id);
      if (user.email) form.set('customer_email', user.email);
      form.set('metadata[user_id]', user.id);
      form.set('metadata[months]', String(months));
      // Stripe Checkout shows Apple Pay / Google Pay automatically on devices
      // and browsers that have a wallet set up (no extra configuration).
      form.set('payment_method_types[0]', 'card');
      if (priceId) {
        form.set('mode', 'subscription');
        form.set('line_items[0][price]', priceId);
        form.set('line_items[0][quantity]', '1');
        form.set('subscription_data[metadata][user_id]', user.id);
        form.set('subscription_data[metadata][months]', String(months));
      } else {
        form.set('mode', 'payment');
        form.set('line_items[0][price_data][currency]', currency.toLowerCase());
        form.set('line_items[0][price_data][unit_amount]', String(amountMinor));
        form.set('line_items[0][price_data][product_data][name]', months === 1 ? 'Excerpts Plus — 1 month' : `Excerpts Plus — ${months} months`);
        form.set('line_items[0][quantity]', '1');
      }
      const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
        method: 'POST',
        headers: { Authorization: `Bearer ${secret}`, 'Content-Type': 'application/x-www-form-urlencoded' },
        body: form,
      });
      const out = await res.json();
      if (!res.ok) return json({ error: out.error?.message ?? 'Stripe refused the request.' }, 502);
      return json({ url: out.url, reference: out.id, provider: 'stripe' });
    }

    return json({ error: `Unknown payment provider "${provider}".` }, 400);
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
