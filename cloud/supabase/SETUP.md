# Excerpts Cloud — going live

The app in `cloud/` runs against **your own** Supabase project (free) and takes payments
through Paystack or Stripe. Nothing is shared with anyone else. The server side is set up
by a GitHub workflow — you create two accounts, paste a few secrets, press Run.

## The short path (about 20 minutes)

### 1. Supabase project (free)

1. https://supabase.com → sign in → **New project**. Name `excerpts`, pick any strong
   database password, choose the region nearest your users (e.g. *West EU (Ireland)* for
   Nigeria) → **Create**. Wait a minute for it to come up.
2. Note the **project ref**: it is the part of the dashboard URL after `/project/`
   (looks like `abcdefghijklmnopqrst`).
3. Make an **access token**: click your avatar (bottom-left) → **Account preferences →
   Access Tokens → Generate new token**, name `github`, copy it (shown once).

### 2. Paystack (payments — works in Nigeria)

1. https://paystack.com → create a business (test mode works immediately; activate later
   for real money).
2. **Settings → API Keys & Webhooks** → copy the **Secret key** (`sk_test_…` now, `sk_live_…` later).
3. In the same page set the **Webhook URL** to
   `https://<project ref>.supabase.co/functions/v1/payment-webhook`
4. Optional, for auto-renewal: **Products → Plans → Create plan**, interval *Monthly*,
   amount of your choice → copy the **plan code** (`PLN_…`). Without a plan each payment
   simply buys one month.
5. Wallets: Paystack offers **Apple Pay** on its checkout page (enable it under *Settings →
   Preferences*); it has no Google Pay. For both **Google Pay and Apple Pay** use Stripe —
   its checkout shows them automatically wherever a wallet is set up.

(Stripe instead: secret key + a webhook endpoint at the same URL with events
`checkout.session.completed` and `invoice.paid` → its signing secret `whsec_…`.)

### 3. Google sign-in (optional but recommended)

1. https://console.cloud.google.com → New project → **APIs & Services → OAuth consent
   screen** → External → app name + your email → Save.
2. **Credentials → Create credentials → OAuth client ID → Web application**, with
   *Authorized redirect URI* `https://<project ref>.supabase.co/auth/v1/callback`.
3. Copy the **Client ID** and **Client secret**.

Apple sign-in needs a paid Apple Developer account (Services ID + key); skip it for now
if you don't have one — the Apple button just says it is not enabled.

### 4. Paste the secrets into GitHub

GitHub → your repo → **Settings → Secrets and variables → Actions → New repository secret**:

| Secret | Value | Needed |
| --- | --- | --- |
| `SUPABASE_ACCESS_TOKEN` | the access token from step 1 | yes |
| `SUPABASE_PROJECT_REF` | the project ref from step 1 | yes |
| `PAYSTACK_SECRET_KEY` | `sk_test_…` / `sk_live_…` | for payments |
| `PAYSTACK_PLAN_CODE` | `PLN_…` | optional (auto-renew) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | from step 3 | for Google sign-in |
| `APPLE_CLIENT_ID`, `APPLE_CLIENT_SECRET` | Services ID + generated secret | for Apple sign-in |
| `ACTIVATION_SECRET` | any long random phrase | optional: enables activation codes |
| `PLAN_AMOUNT_MINOR`, `PLAN_CURRENCY`, `PLAN_MONTHS` | e.g. `500`, `USD`, `1` | optional (defaults: $5 / month) |
| `EMAIL_CONFIRMATIONS` | `on` | optional: require the email link before first sign-in |

### 5. Press Run — twice

1. **Actions → "Set up cloud (Supabase)" → Run workflow.** It creates the tables, turns on
   the sign-in methods, deploys the two payment functions and stores their secrets. Its
   summary page prints the webhook URL and the Google redirect URI for you to check.
2. **Actions → "Android APK (Cloud)" → Run workflow.** The APK now carries your project's
   URL and anon key. Download it from **Releases → cloud-latest**.

Run either again any time you change a secret.

### 6. Try it

1. Install the APK, sign in (Google, or email + password).
2. Use the app with Wi-Fi off — everything saves instantly.
3. Settings → Account → **See plans** → Get Plus → pay with Paystack's test card
   `4084 0840 8408 4081` (any future expiry, CVV `408`, OTP `123456`). Within seconds the
   Account page shows *Plus plan* and the first sync runs (the cloud pill on Home turns green).
4. Install on a second phone, sign in with the same account: everything appears.
5. Partners: Home → people icon → *Add a partner*. Both sides need Plus.

---

## The manual path (dashboard only, no workflow)

1. **SQL Editor → New query**: paste `cloud/supabase/migrations/20261130000001_init.sql`
   → Run; then `…000002_partners.sql` → Run.
2. **Authentication → URL Configuration**: Site URL `excerpts-cloud://auth/callback`;
   Redirect URLs: `excerpts-cloud://auth/callback`, `excerpts-cloud://billing/return`,
   `excerpts-cloud://partner/join`. **Providers**: Email (optionally switch *Confirm email*
   off), Google (client id + secret), Apple.
3. **Edge Functions → Deploy a new function → Via editor**: paste
   `supabase/functions/create-checkout/index.ts` and `payment-webhook/index.ts`; for the
   webhook switch *Verify JWT* off. **Edge Functions → Secrets**: `PAYMENT_PROVIDER`,
   `PAYSTACK_SECRET_KEY` (or the Stripe pair), `SERVICE_ROLE_KEY` (Project Settings → API),
   `PLAN_MONTHS`, `PLAN_AMOUNT_MINOR`, `PLAN_CURRENCY`.
4. Activation codes: SQL Editor →
   `insert into public.app_config (key, value) values ('activation_secret', 'your-secret');`
   then `node tools/make-activation-code.js` in `cloud/` makes codes the server accepts.
5. GitHub secrets `EXPO_PUBLIC_SUPABASE_URL` (Project Settings → API → URL) and
   `EXPO_PUBLIC_SUPABASE_ANON_KEY` (anon key) → run **Android APK (Cloud)**.

---

## Accountability partners (Plus)

Both people need Plus. One creates an invite (Partners → Add a partner): by email — the other
person sees it in their own Partners screen — or as a code / QR to scan. Each side chooses
separately what the other may see: **1** progress percentage only, **2** the shared task list,
**3** the list with tick-off, **4** all that plus a **joint list** whose tasks appear in both
to-do lists. Only tasks ticked "Share with partner" are ever visible. Everything goes through
the `partner_*` and `joint_*` functions in the second migration; Row Level Security keeps a
pair's rows to its two members.

## Journal videos

A video is saved to the entry immediately, held on the phone, and uploaded by the background
sync (Plus). Once it is in the cloud the local copy is removed (Settings → *Keep journal videos
on this phone* keeps it) and the tile streams it from the private bucket. The bucket limit is
250 MB per file; clips recorded in the app are capped at 3 minutes.

## What the server stores

- `profiles`: email, name, `premium_until`, where the plan came from.
- `sync_rows`: every synced entry as JSON (tasks, time logs, notes, journal entries, gratitude,
  budgets, expenses, folders, the daily quote, and the user's preferences). Each row has the
  client's `updated_at` (the newest wins) and a server timestamp used as the sync cursor.
- `media` bucket: photos, voice clips and videos under `<user id>/…`, readable only by that user.
- `payments`: one row per confirmed payment (used to make webhooks idempotent).
- `partner_pairs`, `partner_links`, `partner_invites`: who is partnered with whom and at what level.
- `joint_rows`: the joint-list tasks of each pair.

Row Level Security means the anon key in the APK can only ever reach the signed-in user's own
rows. The service role key never leaves the server functions.

## Changing the price

`PLAN_AMOUNT_MINOR` is in the smallest unit (500 = $5.00; for NGN use kobo, e.g. 800000 = ₦8,000;
Paystack charges in NGN unless USD is enabled on your account — set `PLAN_CURRENCY` to match).
Also update `priceLabel` in `cloud/src/config/premium.json` so the app shows the same price.
