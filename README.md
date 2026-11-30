# Excerpts

A 100% offline, fingerprint-locked personal productivity app for Android and
iOS. Daily discipline quotes, calendar-driven tasks with one-tap countdowns and
red overtime tracking, rich-text notes with voice clips, a multimedia journal,
daily budgets and expenses, progress analytics, and an end-of-day gratitude
reflection — all stored in a local SQLite database and app-private media
folder on the phone.

**→ To get an installable `.apk`, follow [BUILD-APK.md](./BUILD-APK.md).**

## Two editions

| | Offline edition (this folder) | Cloud edition ([`cloud/`](./cloud/)) |
| --- | --- | --- |
| Package | `com.excerpts.app` | `com.excerpts.cloud` (installs alongside) |
| Network | **No INTERNET permission** — physically cannot go online | Online when available; everything still works offline |
| Account | None | Google / Apple / email sign-in |
| Where data lives | This phone only | This phone, mirrored to your own cloud project in the background (Plus plan, $5 / 3 months) |
| Backup | Zip by email, activation codes | Cloud sync + restore on a new phone, plus the zip |
| Lock | Fingerprint, always on | Fingerprint, optional |
| APK | `releases/download/latest/excerpts-release.apk` | `releases/download/cloud-latest/excerpts-cloud-release.apk` |

The cloud edition needs a one-time server setup: see [`cloud/supabase/SETUP.md`](./cloud/supabase/SETUP.md).

---

## 1. Design tokens extracted from the reference dashboard

| Token | Value | Where it came from |
| --- | --- | --- |
| Page background | `#F3F2F7` | soft lavender-grey behind all cards |
| Card surface | `#FFFFFF` | the three white metric cards |
| Tinted card | `#D8D0F9` | the highlighted "Total forms" card |
| Brand accent | `#5436E8` | logo purple and ring stroke |
| Soft chip | `#CFC5F6` | active "Create" quick-action tile, active nav bubble |
| Text primary / secondary / tertiary | `#17151F` / `#6F6C80` / `#9896A6` | metric values, labels, "/month" suffixes |
| Ring track | `#E7E3F3` | unfilled part of the progress rings |
| Bottom nav pill | `#1C1B23` | floating near-black pill with four icons |
| Danger (overtime) | `#E5484D` | added for the red overtime state |

Typography (system font): display 28/700 · title 20/600 · heading 16/600 ·
body 15/400 · label 13/500 · caption 12/400 · micro 11/600 · metric 26/600 with
a 13/400 unit suffix.

Geometry: 24 px card radius, 44 px circular icon tile with a 1 px border,
44 px progress ring with a 3 px stroke and an 11 px percentage inside, 18 px chip
radius, 20 px page gutter, 18 px card padding, 12 px grid gap, 64 px floating
nav pill with a 52 px active bubble.

Navigation structure mirrored from the reference: round "grid" button top-left,
bell + avatar top-right; title with subtitle and a pill button on the right;
2 × 2 metric grid; "Quick Actions" row of four tiles (first one tinted);
"Recent" list with "View All"; floating bottom pill.

All of this lives in `src/theme/tokens.ts` (light + dark variants).

### How the reference widgets map to Excerpts' live data

| Reference widget | Excerpts | Source |
| --- | --- | --- |
| "Create Easy Surveys" title | "Hello, {name}" + date | `user_profile.display_name` |
| "Monthly" pill | "Wrap up" / "Reflected" | `daily_gratitude` for today |
| Responses card | Tasks today `completed / total`, ring = completion % | `tasks` |
| Total forms (tinted) | Focus time / **live countdown or red overtime** of the running task | `tasks.active_timer_started_at` |
| Completion Rate | Spent today vs budget, ring = % of budget (red when over) | `expenses`, `daily_budgets` |
| Average Rating | Successful days this week `n/7` | `daily_gratitude.was_successful_day` |
| Quick Actions | Task · Note · Journal · Expense | — |
| Recent Forms | Today's tasks with inline timer badges | `tasks` |
| Bottom pill | Home · Calendar · Notes/Journal · Expenses · Insights | — |

The quote card sits between the title and the metric grid, in the tinted card
style, with Copy / To note / To journal actions.

---

## 2. Project structure

```
excerpts/
├── app.config.ts                 Expo config: INTERNET + external storage blocked in production
├── eas.json                      apk / development / store build profiles
├── package.json · tsconfig.json · babel.config.js · .npmrc
├── BUILD-APK.md                  how to get the .apk (GitHub Actions, EAS, or local Gradle)
├── .github/workflows/android-apk.yml   one-click cloud build → downloadable APK
├── .github/workflows/android-smoke.yml installs the published APK on an emulator and records crashes
├── assets/
│   ├── images/   icon, adaptive icon (+mono), splash, notification icon, welcome hero
│   └── sounds/   timer_done.wav (countdown-reached chime, also the notification sound)
├── app/                          expo-router routes
│   ├── _layout.tsx               SQLiteProvider → AppProvider → ThemeProvider → LockProvider → Stack
│   ├── index.tsx                 redirect: onboarding or tabs
│   ├── onboarding/welcome.tsx    page 1 – hero, value copy, "Get Started"
│   ├── onboarding/setup.tsx      page 2 – name + "Activate Fingerprint Scanner"
│   ├── (tabs)/_layout.tsx        floating pill tab bar
│   ├── (tabs)/index.tsx          Home / Dashboard (reference-matched)
│   ├── (tabs)/calendar.tsx       month + week calendar with per-day success rings, task list, timers
│   ├── (tabs)/notes.tsx          Notes · Checklists · Journal
│   ├── (tabs)/money.tsx          daily budget meter + expenses
│   ├── (tabs)/insights.tsx       This Week / Last 7 Days / Monthly / All-Time analytics + charts
│   ├── note/[id].tsx             block editor: H1/H2/H3/Body, bold, italic, bullets, checklist, undo/redo, mic, photo
│   ├── journal/[date].tsx        text + voice recordings + photos + that day's gratitude
│   ├── day/[date].tsx            daily summary (tasks, time vs allocation, overtime, money, gratitude)
│   ├── wrap-up.tsx               end-of-day modal: 3 gratitudes → success evaluation → celebration
│   ├── fortress/index.tsx        My Gratitude Fortress: one card per month
│   ├── fortress/[month].tsx      a month compiled: gratitude bricks, tasks, journal, money
│   └── settings.tsx              name, threshold, morning plan, end-of-day time, fortress, currency, theme, permissions
├── modules/timer-notification/   local Expo module (Kotlin): live countdown in the notification bar
└── src/
    ├── data/disciplineQuotes.ts  370 bundled quotes (id, text, author)
    ├── db/schema.ts · client.ts  13 tables + indexes, PRAGMA user_version migrations
    ├── db/repositories/          typed SQL access: profile, settings, quotes, tasks, notes, journal, money, gratitude
    ├── services/
    │   ├── quoteRotation.ts      Fisher–Yates queue, one quote locked per date, reshuffle after 370
    │   ├── timers.ts             timestamp-based countdown / stopwatch / overtime engine
    │   ├── notifications.ts      local-only channels, reminders, timer expiry, morning + evening prompts, month-end fortress
    │   ├── timerNotification.ts  ongoing "timer running" entry (native chronometer, sticky fallback)
    │   ├── microphone.ts         mic permission + audio mode before the recorder opens
    │   ├── fortress.ts           month compilation (bricks, towers, tasks, journal, money)
    │   ├── auth.ts               biometric gate (expo-local-authentication + expo-secure-store)
    │   ├── media.ts · photos.ts  app-private files, relative paths, orphan cleanup
    │   ├── analytics.ts          per-day stats, range summaries
    │   └── dayEvaluation.ts      success verdict + congratulation / encouragement copy
    ├── state/AppProvider.tsx     profile, settings, today (midnight rollover), data invalidation
    ├── state/LockProvider.tsx    cold-start + resume lock, privacy curtain, FLAG_SECURE
    ├── theme/                    tokens + ThemeProvider (system / light / dark)
    ├── hooks/                    useAsyncData, useTicker, useTaskActions, useGlobalTimerAlerts, useNotificationRouting
    ├── components/               ui primitives, charts (SVG), dashboard cards, tasks, calendar, editor, media, money
    └── utils/                    dates, formatting, ids
```

---

## 3. SQLite schema

Created by `src/db/schema.ts` (migration v1) inside one transaction; later app
versions append migrations and bump `PRAGMA user_version`.

| Table | Key columns |
| --- | --- |
| `user_profile` | `id=1`, `display_name`, `fingerprint_enabled`, `onboarding_completed`, `created_at` |
| `daily_quote_history` | `date` PK, `quote_id`, `displayed_at` |
| `tasks` | `date` (indexed), `title`, `notes`, `is_completed`, `completed_at`, `reminder_at`, `notification_id`, `allocated_seconds`, `time_spent_seconds`, `overtime_seconds`, `active_timer_mode`, `active_timer_started_at`, `timer_notification_id`, `is_overtime`, `sort_order`, timestamps |
| `task_time_logs` | `task_id` FK (cascade), `mode`, `allocated_seconds`, `duration_seconds`, `overtime_seconds`, `started_at`, `ended_at` |
| `folders` | `name`, `color` |
| `notes` | `folder_id` FK (set null), `kind` (`note` \| `checklist`), `title`, `content_json` (block array), `plain_text_preview`, timestamps |
| `note_attachments` | `note_id` FK (cascade), `type` audio/image, `local_uri` (relative), `duration_seconds` |
| `journal_entries` | `date` (indexed, many per day), `text_content`, `created_at` (entry timestamp), `updated_at` |
| `journal_media` | `journal_entry_id` FK (cascade), `type`, `local_uri`, `duration_seconds` |
| `daily_budgets` | `date` PK, `budget_amount`, `currency_code` |
| `expenses` | `date` (indexed), `amount`, `description`, `category`, `created_at` |
| `daily_gratitude` | `date` unique, `item_1..3`, `was_successful_day` |
| `app_settings` | `key` PK, `value` — currency, default budget, success threshold, budget rule, end-of-day time + notification id, theme, `quote_shuffle_queue_json`, `quote_queue_index`, last prompt date, haptics, timer sound, `block_screenshots` |

Two columns were added beyond the brief: `tasks.timer_notification_id` (so the
countdown-expiry alert can be cancelled when you pause) and `tasks.sort_order`
(manual reordering). `active_timer_mode` is kept after a pause as the task's
last-used mode; `active_timer_started_at IS NOT NULL` means "running".

---

## 4. How the hard parts work

**Fingerprint-only gate.** `LockProvider` starts locked whenever onboarding is
complete (the armed flag is also mirrored in the hardware-backed keystore).
`AppState` → `background` re-locks; `active` auto-prompts;
`inactive` only draws the privacy curtain (the biometric sheet itself makes the
app inactive, so locking on that state would loop). `authenticateAsync` runs
with `disableDeviceFallback: true`, `biometricsSecurityLevel: 'strong'` and an
empty fallback label — there is no PIN path. `expo-screen-capture` sets
`FLAG_SECURE` so the recents preview and screenshots are blank. If no
fingerprint is enrolled the lock screen explains it and opens the OS security
settings.

**Timers that survive backgrounding.** A running task stores only
`active_timer_started_at` (epoch ms) plus the seconds accumulated before this
run. Every render computes `elapsed = time_spent + (now − started_at)` from the
wall clock, so screen locks or a killed JS thread cannot drift the result. When
the countdown is started a local notification is scheduled for the exact second
the allocation runs out (channel `timers`, sound `timer_done.wav`, so the phone
beeps even with the app closed); the foreground path (`useGlobalTimerAlerts`,
mounted once at the root) plays the chime and a warning haptic the moment the
badge crosses zero and turns red (`+mm:ss`). Pausing writes a `task_time_logs`
row and the running totals; starting a different task auto-pauses the previous
one.

**Timer in the notification bar.** `modules/timer-notification` is a tiny local
Expo module (Kotlin, framework classes only). While a task runs it posts an
*ongoing* notification whose clock is Android's own chronometer
(`setUsesChronometer` + `setChronometerCountDown`), so the remaining time keeps
ticking in the shade with the app in the background or killed, flips to
counting up once the allocation is spent, and disappears on pause, reset or
completion. Tapping it opens the app. If the native module is unavailable
(iOS, Expo Go) `src/services/timerNotification.ts` falls back to a sticky
expo-notifications entry showing the end time.

**Voice recording.** The microphone permission and the recording audio mode are
requested *before* the recorder sheet opens (`src/services/microphone.ts`), so
the OS dialog never competes with a modal for focus. The sheet then starts
recording on its own, keeps its own wall-clock counter (independent of the
native status poll), supports pause/resume, and reports any failure inline
instead of staying blank.

**Morning plan.** A `DAILY` local notification (channel `planning`, default
07:30, time and on/off in Settings → Morning plan) says "Plan your day";
tapping it opens the Calendar on today with the task form already up.

**Daily quote.** First launch (or after 370 shown) builds a Fisher–Yates
shuffled queue of all ids in `app_settings`. Each day the next id is popped and
locked to that date in `daily_quote_history`; reopening the app the same day
reads the same row. `AppProvider` rolls `today` over at midnight (timer +
AppState) so the dashboard swaps quotes without a restart.

**End of day.** A `DAILY` local notification fires at the configured time. On
unlock, if it is past that time and today has no gratitude row, the wrap-up
modal opens once (`eod_prompted_date`). Submitting evaluates the day:
completion % ≥ threshold (default 70) and, if enabled, spending within budget.
Success shows the animated "Congratulations, {name}!" screen with the day's
wins; otherwise a grounded encouragement.

**Media.** Recordings (`.m4a` via expo-audio) and photos are moved into
`<documents>/media/{audio,images}` and referenced by *relative* path (the
absolute container path changes between iOS installs). Deleting a note, entry
or attachment deletes the files; `cleanupOrphanedMedia` runs after unlock to
reclaim anything a crash left behind.

**Checklists.** A checklist is a note with `kind = 'checklist'` (migration v2):
the editor starts in check-item mode, Return adds the next item, the header
shows `done / total`, and the Notes tab has a Checklists segment listing them
with a progress ring. "Clear completed" and "Uncheck everything" live in the
note menu.

**Crash safety.** `installCrashLogger()` replaces React Native's fatal
handler in release builds: the error is written to `<documents>/last-error.txt`
(shown under Settings → About → Last error, with Copy), an alert is shown, and
the app keeps running. Render errors are caught by the root `ErrorBoundary`
with a "Try again" button.

**Journal entries.** Any number of entries per day (migration v3 rebuilds
`journal_entries` without the UNIQUE(date) constraint). Each entry keeps its
own `created_at` timestamp, is saved with an explicit Save button, can be
edited, and owns its recordings and photos.

**Task completion.** While a timer runs, a banner on Home and Calendar shows
the live countdown with Pause and **Task completed** (finish before the time
is up). Completing a task — from the banner or the checkbox — opens the
"Well done, {name}!" pop-up with confetti and the time-vs-allocation result.

**Cloud backup (paid plan).** `app/upgrade.tsx`. The plan is unlocked with an
activation code (`npm run make-code`, see BUILD-APK.md) and is priced in
`src/config/premium.json` ($5 per 3 months by default). "Back up now" zips the
whole database plus every recording and photo (`src/services/backup.ts`,
`fflate`) and hands the file to the phone's mail app addressed to the user's
Gmail — Excerpts still never opens a network connection. "Restore from a
backup file" imports such a zip on any phone.

**My Gratitude Fortress.** `src/services/fortress.ts` compiles a month from
everything already in SQLite — each non-empty gratitude item is a *brick*,
each successful day a *tower* — together with the tasks completed (time put
in, overtime, best day, on-time count), every journal entry (with its
media counts) and the money (spent vs budgeted, days within budget, by
category). `app/fortress/index.tsx` lists the months (newest first, the
current one marked "being built") and `app/fortress/[month].tsx` shows one
month as a single list, filterable by section, with every row linking to the
day it came from. A one-shot `DATE` notification fires at 20:00 on the last
day of each month (re-armed automatically when the month changes) and deep-
links straight into that month; around the turn of the month Home also shows
a nudge card until the fortress is opened. Entry points: the grid button on
Home, the Insights tab, the wrap-up result screen and Settings.

**Empty states / division by zero.** `safePercent()` returns `null` when the
denominator is zero; rings render an empty track and labels show "—".

---

## 5. Privacy posture

* No network code anywhere. The production Android manifest has **no
  `INTERNET` permission** (blocked in `app.config.ts`), so the OS refuses
  sockets outright.
* No external storage permissions; all files live in the app sandbox.
* `allowBackup: false` — Android never uploads the database to Google Drive.
* `expo-updates` is not installed and update checks are disabled; the bundle
  inside the APK is the whole app.
* Local notifications only (`enableRemoteNotifications: false`): no push token,
  no Firebase.
* On iOS, exclude the app from iCloud backup in Settings → iCloud if you also
  want to keep Apple's device backups out of the picture.

---

## 6. Development

```bash
npm install
npx expo install --fix
APP_VARIANT=development npx expo run:android   # dev build on a connected phone
npm run typecheck
```

See [BUILD-APK.md](./BUILD-APK.md) for release builds.
