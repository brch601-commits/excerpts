# Excerpts Cloud — setting up the cloud side

The app in `cloud/` is the same Excerpts, plus sign-in and background sync.
It talks to **your own** Supabase project (free tier is enough to start) and,
for payments, to Paystack or Stripe. Nothing is shared with anyone else.

You do this once. Budget 30–45 minutes.

---

## 1. Create the Supabase project (5 min)

1. Go to https://supabase.com → **Start your project** → sign in with GitHub or email.
2. **New project** → name it `excerpts`, choose a strong database password (save it), pick the region closest to your users (e.g. *West EU* for Nigeria) → **Create**.
3. When it finishes, open **Project Settings → API** and copy two values; you will need them in step 5:
   - **Project URL** (looks like `https://abcdefgh.supabase.co`)
   - **anon public** key (a long string starting with `eyJ…`)

## 2. Create the database tables (2 min)

1. In the left menu open **SQL Editor → New query**.
2. Paste the whole contents of `cloud/supabase/migrations/0001_init.sql` and press **Run**.
   You should see "Success. No rows returned".
3. New query again → paste `cloud/supabase/migrations/0002_partners.sql` → **Run**.
   (Accountability partners, joint lists, and the bigger upload limit for journal videos.)

That creates: `profiles` (who you are, plan status), `sync_rows` (the synced data, one
row per entry, protected so each user only sees their own), `payments`, the `media`
storage bucket for photos and voice clips, and the server functions the app calls.

## 3. Turn on the sign-in methods (10 min)

Open **Authentication → URL Configuration**:
- **Site URL**: `excerpts-cloud://auth/callback`
- **Redirect URLs** → add: `excerpts-cloud://auth/callback` and `excerpts-cloud://billing/return`

Then **Authentication → Providers**:

**Email** — already on. Recommended: open **Email** and switch **Confirm email** *off*,
so people can sign up and start immediately (with it on, they must tap the link in the
confirmation email first — that works too, the link opens the app).

**Google**
1. Go to https://console.cloud.google.com → create a project (any name) → **APIs & Services → OAuth consent screen** → External → fill the app name and your email → Save.
2. **Credentials → Create credentials → OAuth client ID → Web application**.
   - Authorized redirect URI: `https://<your-project>.supabase.co/auth/v1/callback`
   (copy it from the Supabase Google provider page — it shows the exact value).
3. Copy the **Client ID** and **Client secret** into Supabase → Providers → **Google** → enable → Save.

**Apple** (optional — needs a paid Apple Developer account)
1. In https://developer.apple.com create an **App ID** and a **Services ID**; enable *Sign in with Apple*
   on the Services ID with the return URL `https://<your-project>.supabase.co/auth/v1/callback`.
2. Create a **Key** with Sign in with Apple enabled and download it.
3. In Supabase → Providers → **Apple**: enter the Services ID as *Client ID*, and generate the
   *Secret Key* from the downloaded key as the Supabase page explains → Save.
If you skip Apple, the "Continue with Apple" button shows an error saying it is not enabled.

## 4. Payments (10 min)

Pick one provider. The plan is **$5 every 3 months** by default (change `PLAN_AMOUNT_MINOR`,
`PLAN_CURRENCY`, `PLAN_MONTHS` below to change it).

### Paystack (Nigeria, Ghana, Kenya, South Africa)
1. Create a business at https://paystack.com, finish the activation if you want live payments
   (test mode works straight away).
2. **Settings → API Keys & Webhooks**: copy the **Secret key** (`sk_test_…` now, `sk_live_…` later).
3. Set the **Webhook URL** to `https://<your-project>.supabase.co/functions/v1/payment-webhook`.
4. Optional, for auto-renewal: **Products → Plans → Create plan**, interval *Quarterly*, amount 5 USD
   (or the NGN equivalent). Copy the **plan code** (`PLN_…`). Without a plan, each payment buys 3 months.
   Paystack charges in NGN unless USD is enabled on your account — set `PLAN_CURRENCY` accordingly.

### Stripe
1. https://dashboard.stripe.com → **Developers → API keys** → copy the **Secret key**.
2. **Developers → Webhooks → Add endpoint** → URL `https://<your-project>.supabase.co/functions/v1/payment-webhook`,
   events `checkout.session.completed` and `invoice.paid` → copy the **Signing secret** (`whsec_…`).
3. Optional, for auto-renewal: create a Product with a recurring price *every 3 months* → copy the **price id**.

### Deploy the two server functions
Install the Supabase CLI once (`npm install -g supabase`), then in the `cloud/` folder:

```bash
supabase login
supabase link --project-ref <your-project-ref>      # the part before .supabase.co
supabase functions deploy create-checkout
supabase functions deploy payment-webhook --no-verify-jwt

# the secrets the functions read (use the ones for your provider)
supabase secrets set PAYMENT_PROVIDER=paystack PLAN_MONTHS=3 PLAN_AMOUNT_MINOR=500 PLAN_CURRENCY=USD
supabase secrets set PAYSTACK_SECRET_KEY=sk_test_xxx            # PAYSTACK_PLAN_CODE=PLN_xxx (optional)
# or: supabase secrets set PAYMENT_PROVIDER=stripe STRIPE_SECRET_KEY=sk_test_xxx STRIPE_WEBHOOK_SECRET=whsec_xxx   # STRIPE_PRICE_ID=price_xxx (optional)
supabase secrets set SERVICE_ROLE_KEY=<Project Settings → API → service_role key>
```

(No CLI? In the dashboard, **Edge Functions → Deploy a new function → Via editor** lets you paste
each `index.ts`; secrets live under **Edge Functions → Secrets**. For `payment-webhook`, switch
"Verify JWT" off in its settings.)

### Activation codes (optional, keeps working like the offline edition)
Run in the SQL editor, with your own secret (the same one as `src/config/premium.json` if you
already sell codes):

```sql
insert into public.app_config (key, value) values ('activation_secret', 'your-long-secret')
on conflict (key) do update set value = excluded.value;
```

Then `node tools/make-activation-code.js` in `cloud/` makes codes that the server accepts.

## 5. Build the app with your project's keys (3 min)

The APK is built by GitHub Actions. Add two repository secrets
(**GitHub → your repo → Settings → Secrets and variables → Actions → New repository secret**):

| Name | Value |
| --- | --- |
| `EXPO_PUBLIC_SUPABASE_URL` | the Project URL from step 1 |
| `EXPO_PUBLIC_SUPABASE_ANON_KEY` | the anon public key from step 1 |

Then open **Actions → "Android APK (Cloud)" → Run workflow**. The APK appears under
**Releases → cloud-latest** as `excerpts-cloud-release.apk`.

Without these secrets the build still succeeds, but the app runs in offline-only mode and the
sign-in screen says the cloud is not configured.

## 6. Try it

1. Install the APK, sign in (Google, Apple or an email + password).
2. Use the app with Wi-Fi off — everything saves instantly.
3. Settings → Account → **See plans** → Get Plus → pay (test cards: Paystack `4084 0840 8408 4081`,
   Stripe `4242 4242 4242 4242`). Within seconds the Account page shows *Plus plan* and the
   first sync runs (the cloud pill on Home turns green).
4. Install on a second phone, sign in with the same account: everything appears, including
   photos and voice clips.

## Accountability partners (Plus)

Both people need Plus. One creates an invite (Partners → Add a partner): by email — the other
person sees it in their own Partners screen — or as a code / QR to scan. Each side chooses
separately what the other may see: **1** progress percentage only, **2** the shared task list,
**3** the list with tick-off, **4** all that plus a **joint list** whose tasks appear in both
to-do lists. Only tasks ticked "Share with partner" are ever visible. Everything goes through
the `partner_*` and `joint_*` functions in `0002_partners.sql`; Row Level Security keeps a
pair's rows to its two members.

## Journal videos

A video is saved to the entry immediately, held on the phone, and uploaded by the background
sync (Plus). Once it is in the cloud the local copy is removed (Settings → *Keep journal videos
on this phone* keeps it) and the tile streams it from the private bucket. The bucket limit is
raised to 250 MB per file by `0002_partners.sql`; clips recorded in the app are capped at 3 minutes.

## What the server stores

- `profiles`: email, name, `premium_until`, where the plan came from.
- `sync_rows`: every synced entry as JSON (tasks, time logs, notes, journal entries, gratitude,
  budgets, expenses, folders, the daily quote, and the user's preferences). Each row has the
  client's `updated_at` (the newest wins) and a server timestamp used as the sync cursor.
- `media` bucket: photos and voice clips under `<user id>/…`, readable only by that user.
- `payments`: one row per confirmed payment (used to make webhooks idempotent).
- `partner_pairs`, `partner_links`, `partner_invites`: who is partnered with whom and at what level.
- `joint_rows`: the joint-list tasks of each pair.

Row Level Security means the anon key in the APK can only ever reach the signed-in user's own
rows. The service role key never leaves the server functions.

## Changing the price

`PLAN_AMOUNT_MINOR` is in the smallest unit (500 = $5.00; for NGN use kobo, e.g. 800000 = ₦8,000).
Also update `priceLabel` in `cloud/src/config/premium.json` so the app shows the same price.
