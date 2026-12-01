# Excerpts Cloud

The cloud edition of Excerpts: the same offline-first day planner (quotes, timed
tasks, notes, journal, budgets, gratitude, My Gratitude Fortress), plus:

- **Sign in** with Google, Apple, or any email + password.
- **Local-first** — every entry is saved on the phone the instant you write it. No
  spinners, no waiting for the network, works with no connection at all.
- **Background cloud sync** on the **Plus plan ($5 / month)**: whenever the phone is
  online — on open, a few seconds after a change, every 10 minutes while open, and
  periodically in the background — changes are pushed to your own Supabase project and
  other devices' changes are pulled. Photos and voice clips go to private cloud storage.
- **Restore on a new phone** by signing in. **Use on several devices** at once.
- **Pricing & checkout** through Paystack or Stripe (hosted page; the app never sees the
  card), with activation codes as a fallback.
- **Account page** with plan status, sync status, "Sync now", export/restore of a backup
  file, sign out (keep or erase local entries) and delete account.
- The **fingerprint lock is optional** (on by default; Settings → Security).
- **Accountability partners** (Plus): add by email or QR/code; grant each partner a level —
  1 progress % only · 2 see the shared list · 3 see and tick off · 4 plus a **joint list**
  whose tasks appear in both to-do lists. A "Share with partner" tick on each task.
- **Video in the journal** (Plus): recorded or picked, saved to the entry at once, uploaded in
  the background, then streamed from the cloud instead of taking space on the phone.

It installs side by side with the offline edition (`com.excerpts.cloud` vs `com.excerpts.app`).

- **Lock**: fingerprint, face unlock / Face ID / Touch ID, an Excerpts password, or both
  (password as fallback). Settings → Security.
- **Plans**: a Free / Plus sheet right after setup; Plus is **$5 / month**, paid on the hosted
  checkout with Google Pay, Apple Pay or a card.
- **Planned vs actual**: each task can carry a planned start time; the day summary and the
  wrap-up show the planned slot next to when you actually started and finished.

## Builds

| What | Workflow | Where |
| --- | --- | --- |
| Android APK + source zips | *Android APK (Cloud)* | Releases → `cloud-latest` |
| iOS (simulator app, unsigned .ipa, Xcode project) | *iOS app (Cloud)* | Releases → `cloud-ios-latest` |

The iOS build needs no Apple account. Installing it on an iPhone does: sign the `.ipa` with
your Apple ID through AltStore / Sideloadly (free, 7-day refresh) or, with an Apple Developer
account ($99 / year), open `excerpts-cloud-ios-project.zip` in Xcode, set your team, and
Archive → TestFlight / App Store. Note that Apple requires in-app purchase (StoreKit) for
subscriptions sold through the App Store; the hosted checkout is fine for sideloaded and
Android builds.

## Setting it up

Everything server-side is yours: a free Supabase project and a Paystack/Stripe account.
Follow **[supabase/SETUP.md](supabase/SETUP.md)** (about 30–45 minutes, once). The APK is
built by the GitHub workflow *Android APK (Cloud)* and published at
`releases/download/cloud-latest/excerpts-cloud-release.apk`.

## How sync works (for the curious)

```
phone A  ──push──▶  Supabase  ◀──push──  phone B
  SQLite   ◀──pull──  sync_rows  ──pull──▶  SQLite
```

- Every synced table has a `uuid` column (identity across devices) — integer ids and
  foreign keys stay local. SQLite **triggers** append every insert/update/delete to
  `sync_changes`, whichever code path made it (`src/sync/tables.ts`).
- `src/sync/engine.ts` pushes the collapsed change log (parents before children, foreign
  keys translated to the parent's uuid, media uploaded first), then pulls everything the
  server changed since the device's cursor and applies it with plain SQL. Echoes of its
  own applies are removed from the log; children that arrive before their parent wait in
  `sync_deferred`.
- The server keeps one JSON row per entry in `sync_rows` with the client's `updated_at`
  — **last write wins** — and a server timestamp used as the pull cursor. Deletes are
  tombstones. Row Level Security limits every call to the signed-in user's own rows, and
  the `sync_push`/`sync_pull` functions refuse accounts without an active plan.
- Device-only columns (notification ids) never sync; each device schedules its own
  alarms for tasks that arrive from elsewhere.
- Tasks with a `joint_pair_id` are logged in the **joint scope** and go to `joint_rows`
  (visible to both members of the pair) instead of the user's own rows; a task made private
  again leaves a tombstone in the pair's rows so it disappears from the partner's phone.
- `src/sync/scheduler.ts` decides *when* (foreground, network back, after changes,
  periodic, manual) and `src/sync/background.ts` registers a 15-minute background task.

## Development

```bash
npm install
npm run test:logic      # 20 logic groups + 8 sync-engine groups (node:sqlite, fake server)
npm run typecheck
```

Builds need `EXPO_PUBLIC_SUPABASE_URL` and `EXPO_PUBLIC_SUPABASE_ANON_KEY` in the
environment (or as GitHub secrets). Without them the app runs offline-only and says so on
the sign-in screen.

Code shrinking (R8) is deliberately **off** for this edition: it stripped the Room database
class that WorkManager creates by reflection and 1.1.0 crashed before its first screen. Keep
rules are recorded in `app.config.ts` should it ever be turned back on.

## If the app will not open

- **"… stopped unexpectedly" screen** — the native crash catcher (`modules/timer-notification/
  android/…/CrashGuard.kt`) caught an uncaught exception. Tap *Copy details* and send the text.
- **"… couldn't start" / "taking longer than usual"** — the start-up gate
  (`src/components/StartupGate.tsx`) shows which step (database, settings, account) failed or is
  stuck, with the error. *Try again* re-runs start-up; *Reset app data* is a last resort.
- Settings → About → *Last error* keeps both logs.
- The **"Smoke test APK on emulator"** workflow installs the published APK on an Android 14
  emulator, opens it, and prints the crash log and on-screen text — run it after any build.
