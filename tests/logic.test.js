const assert = require('assert');
const H = require('./harness');
const dec = new TextDecoder();

const { initializeDatabase } = require('@/db/client');
const { CURRENT_SCHEMA_VERSION } = require('@/db/schema');
const profile = require('@/db/repositories/profile');
const settingsRepo = require('@/db/repositories/settings');
const tasksRepo = require('@/db/repositories/tasks');
const notesRepo = require('@/db/repositories/notes');
const journalRepo = require('@/db/repositories/journal');
const moneyRepo = require('@/db/repositories/money');
const gratitudeRepo = require('@/db/repositories/gratitude');
const quotes = require('@/services/quoteRotation');
const { DISCIPLINE_QUOTES, QUOTE_COUNT } = require('@/data/disciplineQuotes');
const timers = require('@/services/timers');
const analytics = require('@/services/analytics');
const { evaluateDay } = require('@/services/dayEvaluation');
const media = require('@/services/media');
const dates = require('@/utils/dates');
const fmt = require('@/utils/format');
const auth = require('@/services/auth');
const notifications = require('@/services/notifications');
const fortress = require('@/services/fortress');

let passed = 0;
async function test(name, fn) {
  try { await fn(); passed += 1; console.log('  ok  ', name); } catch (e) { console.log('  FAIL', name); console.log(e.stack || e); process.exitCode = 1; }
}

(async () => {
  const db = H.openDb();

  await test('migrations apply and set user_version', async () => {
    await initializeDatabase(db);
    const v = await db.getFirstAsync('PRAGMA user_version');
    assert.strictEqual(v.user_version, CURRENT_SCHEMA_VERSION);
    const tables = (await db.getAllAsync("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")).map((r) => r.name);
    for (const t of ['user_profile','daily_quote_history','tasks','task_time_logs','folders','notes','note_attachments','journal_entries','journal_media','daily_budgets','expenses','daily_gratitude','app_settings']) assert.ok(tables.includes(t), `missing ${t}`);
    await initializeDatabase(db); // idempotent
    const cols = (await db.getAllAsync('PRAGMA table_info(notes)')).map((c) => c.name);
    assert.ok(cols.includes('kind'), 'migration v2 adds notes.kind');
    assert.strictEqual((await db.getFirstAsync("SELECT value FROM app_settings WHERE key = 'block_screenshots'")).value, '1');
  });

  await test('migrations upgrade a v1 database in place', async () => {
    const old = H.openDb();
    const { MIGRATIONS } = require('@/db/schema');
    await old.execAsync('PRAGMA foreign_keys = ON;');
    for (const st of MIGRATIONS[0].statements) await old.execAsync(st);
    await old.execAsync('PRAGMA user_version = 1');
    await old.runAsync("INSERT INTO notes (title, content_json, plain_text_preview, created_at, updated_at) VALUES ('legacy', '[]', '', 'x', 'x')");
    await initializeDatabase(old);
    assert.strictEqual((await old.getFirstAsync('PRAGMA user_version')).user_version, CURRENT_SCHEMA_VERSION);
    const row = await old.getFirstAsync("SELECT kind FROM notes WHERE title = 'legacy'");
    assert.strictEqual(row.kind, 'note', 'existing notes default to kind=note');
  });

  await test('profile + settings round trip', async () => {
    const p = await profile.getProfile(db);
    assert.strictEqual(p.onboarding_completed, 0);
    await profile.completeOnboarding(db, '  Ada ');
    const p2 = await profile.getProfile(db);
    assert.strictEqual(p2.display_name, 'Ada');
    assert.strictEqual(p2.fingerprint_enabled, 1);
    const s = await settingsRepo.loadSettings(db);
    assert.strictEqual(s.success_threshold, 70);
    assert.strictEqual(s.success_requires_budget, true);
    assert.strictEqual(s.end_of_day_time, '21:00');
    await settingsRepo.saveSettings(db, { success_threshold: 80, success_requires_budget: false, theme: 'dark', default_daily_budget: 50 });
    const s2 = await settingsRepo.loadSettings(db);
    assert.strictEqual(s2.success_threshold, 80);
    assert.strictEqual(s2.success_requires_budget, false);
    assert.strictEqual(s2.theme, 'dark');
    assert.strictEqual(s2.default_daily_budget, 50);
  });

  await test('quote library: 370 unique ids and texts', async () => {
    assert.strictEqual(QUOTE_COUNT, 370);
    assert.strictEqual(new Set(DISCIPLINE_QUOTES.map((q) => q.id)).size, 370);
    assert.strictEqual(new Set(DISCIPLINE_QUOTES.map((q) => q.text.toLowerCase())).size, 370);
    DISCIPLINE_QUOTES.forEach((q, i) => { assert.strictEqual(q.id, i + 1); assert.ok(q.text.length > 8 && q.author.length > 1); });
  });

  await test('quote rotation: stable per day, no repeats across 370 days, reshuffles after', async () => {
    const seen = new Map();
    let day = '2026-01-01';
    for (let i = 0; i < 370; i += 1) {
      const q1 = await quotes.getTodaysQuote(db, day);
      const q2 = await quotes.getTodaysQuote(db, day);
      assert.strictEqual(q1.id, q2.id, 'same day must return same quote');
      assert.ok(!seen.has(q1.id), `quote ${q1.id} repeated on ${day}`);
      seen.set(q1.id, day);
      day = dates.addDays(day, 1);
    }
    assert.strictEqual(seen.size, 370);
    const remaining = await quotes.remainingInCycle(db);
    assert.strictEqual(remaining, 0);
    const lastId = (await db.getFirstAsync('SELECT quote_id FROM daily_quote_history WHERE date = ?', [dates.addDays(day, -1)])).quote_id;
    const next = await quotes.getTodaysQuote(db, day); // day 371 → new cycle
    assert.notStrictEqual(next.id, lastId, 'new cycle must not open with yesterday\'s quote');
    assert.strictEqual(await quotes.remainingInCycle(db), 369);
    // corrupted queue heals itself
    await settingsRepo.saveSettings(db, { quote_shuffle_queue_json: '[1,2,3]', quote_queue_index: 0 });
    const healed = await quotes.getTodaysQuote(db, dates.addDays(day, 1));
    assert.ok(healed.id >= 1 && healed.id <= 370);
    const queue = JSON.parse((await settingsRepo.loadSettings(db)).quote_shuffle_queue_json);
    assert.strictEqual(queue.length, 370);
  });

  await test('date utils', async () => {
    assert.strictEqual(dates.startOfWeek('2026-11-27'), '2026-11-23'); // Friday → Monday
    assert.strictEqual(dates.endOfWeek('2026-11-27'), '2026-11-29');
    assert.strictEqual(dates.endOfMonth('2026-02-10'), '2026-02-28');
    assert.strictEqual(dates.addDays('2026-12-31', 1), '2027-01-01');
    assert.strictEqual(dates.addMonths('2026-01-31', 1), '2026-02-01');
    assert.strictEqual(dates.diffDays('2026-11-01', '2026-11-27'), 26);
    const grid = dates.buildMonthGrid('2026-11-15');
    assert.strictEqual(grid.length, 6); assert.strictEqual(grid[0].length, 7);
    assert.strictEqual(grid[0][0], '2026-10-26'); // Nov 1 2026 is a Sunday → grid starts Mon Oct 26
    assert.strictEqual(dates.formatDayLabel('2026-11-27'), 'Fri, 27 Nov');
    assert.strictEqual(dates.format12h('21:05'), '9:05 PM');
    assert.strictEqual(dates.format12h('00:30'), '12:30 AM');
    assert.strictEqual(dates.relativeDayLabel('2026-11-26', '2026-11-27'), 'Yesterday');
    assert.strictEqual(dates.eachDay('2026-11-25', '2026-11-27').length, 3);
    assert.ok(dates.isValidDateKey('2026-11-27') && !dates.isValidDateKey('nope'));
  });

  await test('format utils', async () => {
    assert.strictEqual(fmt.formatDuration(59), '00:59');
    assert.strictEqual(fmt.formatDuration(3661), '1:01:01');
    assert.strictEqual(fmt.formatOvertime(258), '+04:18');
    assert.strictEqual(fmt.formatAllocation(4500), '01:15');
    assert.strictEqual(fmt.allocationToSeconds(1, 75), 3600 + 59 * 60);
    assert.strictEqual(fmt.safePercent(0, 0), null);
    assert.strictEqual(fmt.safePercent(3, 4), 75);
    assert.strictEqual(fmt.formatDurationHuman(5400), '1h 30m');
    assert.strictEqual(fmt.parseAmount('1,250.5'), 1250.5);
    assert.strictEqual(fmt.initials('Ada Lovelace'), 'AL');
    assert.ok(fmt.formatMoney(12.5, 'NGN').length > 0);
  });

  // ---------------- timers ----------------
  const today = '2026-11-27';
  await test('timer engine: countdown, overtime, auto-pause, logs, complete, reset', async () => {
    H.clock.set(Date.parse('2026-11-27T09:00:00Z'));
    const a = await tasksRepo.createTask(db, { date: today, title: 'Deep work', allocated_seconds: 1800 });
    const b = await tasksRepo.createTask(db, { date: today, title: 'Emails', allocated_seconds: 600 });
    const c = await tasksRepo.createTask(db, { date: today, title: 'Open stopwatch', allocated_seconds: 0 });
    assert.deepStrictEqual((await tasksRepo.listTasksForDate(db, today)).map((t) => t.sort_order), [0, 1, 2]);

    let snap = timers.computeTimerSnapshot(a);
    assert.strictEqual(snap.display, '30:00'); assert.strictEqual(snap.started, false);

    let ra = await timers.startTaskTimer(db, a.id);
    assert.ok(ra.active_timer_started_at);
    assert.strictEqual(ra.timer_notification_id, 'n-1');
    const sched = H.scheduled.find((s) => s.id === 'n-1');
    assert.strictEqual(sched.trigger.date.getTime(), H.clock.now() + 1800 * 1000, 'expiry scheduled at exact second');

    H.clock.advance(10 * 60 * 1000); // 10 min
    snap = timers.computeTimerSnapshot(ra, H.clock.now());
    assert.strictEqual(snap.display, '20:00'); assert.strictEqual(snap.running, true); assert.strictEqual(snap.isOvertime, false);

    // Starting B auto-pauses A and logs its segment
    const rb = await timers.startTaskTimer(db, b.id);
    assert.ok(rb.active_timer_started_at);
    ra = await tasksRepo.getTask(db, a.id);
    assert.strictEqual(ra.active_timer_started_at, null);
    assert.strictEqual(ra.time_spent_seconds, 600);
    assert.ok(H.cancelled.includes('n-1'), 'pausing cancels the expiry alert');
    const logsA = await tasksRepo.listTimeLogs(db, a.id);
    assert.strictEqual(logsA.length, 1); assert.strictEqual(logsA[0].duration_seconds, 600);
    assert.strictEqual((await tasksRepo.getRunningTasks(db)).length, 1);

    // B runs past its allocation → overtime
    H.clock.advance(15 * 60 * 1000); // 15 min on a 10 min task
    snap = timers.computeTimerSnapshot(await tasksRepo.getTask(db, b.id), H.clock.now());
    assert.strictEqual(snap.isOvertime, true); assert.strictEqual(snap.display, '+05:00'); assert.strictEqual(snap.overtime, 300);
    const pb = await timers.pauseTaskTimer(db, b.id);
    assert.strictEqual(pb.time_spent_seconds, 900); assert.strictEqual(pb.overtime_seconds, 300); assert.strictEqual(pb.is_overtime, 1);
    snap = timers.computeTimerSnapshot(pb, H.clock.now());
    assert.strictEqual(snap.display, '+05:00'); assert.strictEqual(snap.running, false);

    // Resume B: no expiry notification is scheduled (already over), overtime keeps counting
    const rb2 = await timers.startTaskTimer(db, b.id);
    assert.strictEqual(rb2.timer_notification_id, null);
    H.clock.advance(60 * 1000);
    snap = timers.computeTimerSnapshot(rb2, H.clock.now());
    assert.strictEqual(snap.display, '+06:00');
    const pb2 = await timers.pauseTaskTimer(db, b.id);
    assert.strictEqual(pb2.overtime_seconds, 360);
    const logsB = await tasksRepo.listTimeLogs(db, b.id);
    assert.strictEqual(logsB.length, 2);
    assert.strictEqual(logsB[0].overtime_seconds + logsB[1].overtime_seconds, 360);

    // Resume A: remaining 20 min → notification at now + 20 min
    const ra2 = await timers.startTaskTimer(db, a.id);
    const schedA = H.scheduled.find((s) => s.id === ra2.timer_notification_id);
    assert.strictEqual(schedA.trigger.date.getTime(), H.clock.now() + 1200 * 1000);

    // Complete A while running → timer closes, is_completed set
    H.clock.advance(5 * 60 * 1000);
    const done = await timers.setTaskCompletion(db, a.id, true);
    assert.strictEqual(done.is_completed, 1); assert.strictEqual(done.active_timer_started_at, null); assert.strictEqual(done.time_spent_seconds, 900);
    assert.strictEqual((await tasksRepo.getRunningTasks(db)).length, 0);
    assert.strictEqual(timers.computeTimerSnapshot(done, H.clock.now()).elapsed, 900);

    // Stopwatch task
    const rc = await timers.startTaskTimer(db, c.id);
    H.clock.advance(125 * 1000);
    snap = timers.computeTimerSnapshot(rc, H.clock.now());
    assert.strictEqual(snap.mode, 'stopwatch'); assert.strictEqual(snap.display, '02:05'); assert.strictEqual(snap.isOvertime, false);
    await timers.pauseTaskTimer(db, c.id);

    // Switch B to stopwatch: overtime cleared, and back
    const sw = await timers.switchTimerMode(db, b.id, 'stopwatch');
    assert.strictEqual(sw.overtime_seconds, 0); assert.strictEqual(sw.active_timer_mode, 'stopwatch');
    assert.strictEqual(timers.computeTimerSnapshot(sw).display, '16:00');
    const back = await timers.switchTimerMode(db, b.id, 'countdown');
    assert.strictEqual(back.overtime_seconds, 360);

    // Reset wipes totals and logs
    const reset = await timers.resetTaskTimer(db, b.id);
    assert.strictEqual(reset.time_spent_seconds, 0); assert.strictEqual(reset.overtime_seconds, 0);
    assert.strictEqual((await tasksRepo.listTimeLogs(db, b.id)).length, 0);
    assert.strictEqual(timers.computeTimerSnapshot(reset).display, '10:00');

    // Reorder
    await tasksRepo.reorderTasks(db, [c.id, a.id, b.id]);
    assert.deepStrictEqual((await tasksRepo.listTasksForDate(db, today)).map((t) => t.id), [c.id, a.id, b.id]);
  });

  await test('reminders are scheduled, re-synced and cancelled with the task', async () => {
    const t = await tasksRepo.createTask(db, { date: today, title: 'Call bank', reminder_at: new Date(H.clock.now() + 3600 * 1000).toISOString() });
    const id = await timers.syncTaskReminder(db, t.id);
    assert.ok(id);
    const t2 = await tasksRepo.getTask(db, t.id);
    assert.strictEqual(t2.notification_id, id);
    await timers.setTaskCompletion(db, t.id, true);
    assert.ok(H.cancelled.includes(id));
    assert.strictEqual((await tasksRepo.getTask(db, t.id)).notification_id, null);
    const again = await timers.setTaskCompletion(db, t.id, false);
    assert.ok(again.notification_id, 'un-completing reschedules a future reminder');
    await timers.cancelTaskNotifications(again);
    await tasksRepo.deleteTask(db, t.id);
    assert.strictEqual(await tasksRepo.getTask(db, t.id), null);
  });

  // ---------------- money / gratitude / analytics ----------------
  await test('budgets, expenses, analytics and day evaluation', async () => {
    await moneyRepo.setBudget(db, today, 50, 'USD');
    await moneyRepo.addExpense(db, { date: today, amount: 12.5, description: 'Lunch', category: 'Food' });
    await moneyRepo.addExpense(db, { date: today, amount: 20, description: 'Taxi', category: 'Transport' });
    assert.strictEqual(await moneyRepo.totalSpent(db, today), 32.5);
    const settings = await settingsRepo.loadSettings(db);
    const stats = await analytics.dayStats(db, today, settings);
    assert.strictEqual(stats.total_tasks, 3); assert.strictEqual(stats.completed_tasks, 1);
    assert.strictEqual(Math.round(stats.completion_pct), 33);
    assert.strictEqual(stats.budget_amount, 50); assert.strictEqual(stats.spent_amount, 32.5); assert.strictEqual(stats.expense_count, 2);
    assert.strictEqual(stats.overtime_seconds, 0); // B was reset
    assert.strictEqual(stats.time_spent_seconds, 900 + 125);

    const low = evaluateDay(stats, { success_threshold: 70, success_requires_budget: true }, 'Ada');
    assert.strictEqual(low.success, false); assert.ok(low.headline.includes('Ada'));
    const empty = evaluateDay({ ...stats, total_tasks: 0, completed_tasks: 0, completion_pct: null, budget_amount: null, spent_amount: 0 }, { success_threshold: 70, success_requires_budget: true }, 'Ada');
    assert.strictEqual(empty.success, false); assert.ok(empty.headline.startsWith('Quiet day'));
    const good = evaluateDay({ ...stats, completed_tasks: 3, completion_pct: 100 }, { success_threshold: 70, success_requires_budget: true }, 'Ada');
    assert.strictEqual(good.success, true); assert.ok(good.headline.startsWith('Congratulations, Ada!'));
    const over = evaluateDay({ ...stats, completed_tasks: 3, completion_pct: 100, spent_amount: 80 }, { success_threshold: 70, success_requires_budget: true }, 'Ada');
    assert.strictEqual(over.success, false);
    const overIgnored = evaluateDay({ ...stats, completed_tasks: 3, completion_pct: 100, spent_amount: 80 }, { success_threshold: 70, success_requires_budget: false }, 'Ada');
    assert.strictEqual(overIgnored.success, true);

    const g = await gratitudeRepo.saveGratitude(db, { date: today, items: ['a', 'b', 'c'], wasSuccessfulDay: true });
    assert.strictEqual(g.was_successful_day, 1);
    const g2 = await gratitudeRepo.saveGratitude(db, { date: today, items: ['x', 'b', 'c'], wasSuccessfulDay: false });
    assert.strictEqual(g2.item_1, 'x'); assert.strictEqual(g2.was_successful_day, 0);

    // default budget applies to days without a row
    await settingsRepo.saveSettings(db, { default_daily_budget: 40 });
    const tomorrowStats = await analytics.dayStats(db, dates.addDays(today, 1), await settingsRepo.loadSettings(db));
    assert.strictEqual(tomorrowStats.budget_amount, 40);
    assert.strictEqual(tomorrowStats.completion_pct, null);

    const range = await analytics.resolveRange(db, 'this_week', today);
    assert.deepStrictEqual(range, { from: '2026-11-23', to: '2026-11-29' });
    const summary = await analytics.summarizeRange(db, range, await settingsRepo.loadSettings(db));
    assert.strictEqual(summary.days.length, 7);
    assert.strictEqual(summary.totalTasks, 3);
    assert.strictEqual(summary.spent, 32.5);
    assert.strictEqual(summary.categories[0].category, 'Transport');
    assert.strictEqual(summary.reflectedDays, 1);
    const all = await analytics.resolveRange(db, 'all_time', today);
    assert.ok(all.from <= today);
    const spendRows = await moneyRepo.spendByDateRange(db, today, today);
    assert.strictEqual(spendRows[0].count, 2);
  });

  // ---------------- notes / journal / media ----------------
  await test('notes, folders, attachments, cascade deletes and orphan cleanup', async () => {
    const folder = await notesRepo.createFolder(db, 'Ideas', '#5436E8');
    const note = await notesRepo.createNote(db, { folder_id: folder.id, title: 'Plan', blocks: [{ id: 'b1', type: 'h1', text: 'Big plan' }, { id: 'b2', type: 'check', text: 'step 1', checked: false }] });
    assert.strictEqual(note.plain_text_preview, 'Big plan step 1');
    assert.strictEqual(notesRepo.parseBlocks(note.content_json).length, 2);
    assert.deepStrictEqual(notesRepo.parseBlocks('garbage'), []);
    assert.strictEqual((await notesRepo.listNotes(db, { kind: 'folder', id: folder.id })).length, 1);
    assert.strictEqual((await notesRepo.listNotes(db, { kind: 'all' }, 'big')).length, 1);
    assert.strictEqual((await notesRepo.listNotes(db, { kind: 'uncategorized' })).length, 0);

    // media files
    H.fs.files.set('cache:/rec1.m4a', 'audio');
    const rel = await media.importRecording('cache:/rec1.m4a');
    assert.ok(rel.startsWith('media/audio/') && rel.endsWith('.m4a'));
    assert.ok(media.mediaFileExists(rel));
    assert.strictEqual(media.resolveMediaUri(rel), `doc:/${rel}`);
    const att = await notesRepo.addNoteAttachment(db, { note_id: note.id, type: 'audio', local_uri: rel, duration_seconds: 12 });
    assert.strictEqual((await notesRepo.listNoteAttachments(db, note.id)).length, 1);
    const counts = await notesRepo.countAttachmentsPerNote(db);
    assert.strictEqual(counts.get(note.id).audio, 1);

    // orphan: a file no row references
    H.fs.files.set('doc:/media/images/orphan.jpg', 'x');
    const removed = await media.cleanupOrphanedMedia(db);
    assert.strictEqual(removed, 1);
    assert.ok(media.mediaFileExists(rel), 'referenced file survives cleanup');

    // deleting the folder keeps the note (SET NULL)
    await notesRepo.deleteFolder(db, folder.id);
    assert.strictEqual((await notesRepo.getNote(db, note.id)).folder_id, null);
    // deleting the note cascades attachments
    await notesRepo.deleteNote(db, note.id);
    assert.strictEqual((await db.getFirstAsync('SELECT COUNT(*) AS n FROM note_attachments')).n, 0);
    assert.strictEqual(att.id > 0, true);

    // journal: several timestamped entries per day
    H.clock.set(Date.parse('2026-11-27T08:00:00Z'));
    const e1 = await journalRepo.addEntry(db, today, 'Morning pages');
    H.clock.advance(3 * 3600 * 1000);
    const e2 = await journalRepo.addEntry(db, today, 'Lunch thought');
    assert.notStrictEqual(e1.created_at, e2.created_at);
    const list = await journalRepo.listEntriesForDate(db, today);
    assert.deepStrictEqual(list.map((e) => e.text_content), ['Morning pages', 'Lunch thought']);
    await journalRepo.updateEntryText(db, e2.id, 'Lunch thought (edited)');
    assert.strictEqual((await journalRepo.getEntry(db, e2.id)).text_content, 'Lunch thought (edited)');
    H.fs.files.set('cache:/pic.jpg', 'img');
    const img = await media.importImage('cache:/pic.jpg');
    await journalRepo.addJournalMedia(db, { journal_entry_id: e1.id, type: 'image', local_uri: img, duration_seconds: null });
    const byEntry = await journalRepo.listJournalMediaForDate(db, today);
    assert.strictEqual(byEntry.get(e1.id).length, 1); assert.strictEqual(byEntry.get(e2.id), undefined);
    const timeline = await journalRepo.listJournalTimeline(db);
    assert.strictEqual(timeline.length, 1);
    assert.strictEqual(timeline[0].entry_count, 2); assert.strictEqual(timeline[0].image_count, 1);
    assert.strictEqual(timeline[0].first_text, 'Morning pages'); assert.strictEqual(timeline[0].has_gratitude, 1);
    assert.strictEqual((await notesRepo.allReferencedMediaPaths(db)).has(img), true);
    await journalRepo.deleteEntry(db, e1.id);
    assert.strictEqual((await db.getFirstAsync('SELECT COUNT(*) AS n FROM journal_media')).n, 0, 'media cascades with its entry');
    assert.strictEqual((await journalRepo.listEntriesForDate(db, today)).length, 1);
  });

  await test('migration v3 keeps journal media when rebuilding the journal table', async () => {
    const old = H.openDb();
    const { MIGRATIONS } = require('@/db/schema');
    for (const m of MIGRATIONS.slice(0, 2)) for (const st of m.statements) await old.execAsync(st);
    await old.execAsync('PRAGMA user_version = 2');
    await old.execAsync('PRAGMA foreign_keys = ON');
    await old.runAsync("INSERT INTO journal_entries (date, text_content, created_at, updated_at) VALUES ('2026-01-01', 'old', 'a', 'a')");
    await old.runAsync("INSERT INTO journal_media (journal_entry_id, type, local_uri, created_at) VALUES (1, 'image', 'media/images/x.jpg', 'a')");
    await initializeDatabase(old);
    assert.strictEqual((await old.getFirstAsync('SELECT COUNT(*) AS n FROM journal_media')).n, 1, 'DROP TABLE must not cascade');
    await old.runAsync("INSERT INTO journal_entries (date, text_content, created_at, updated_at) VALUES ('2026-01-01', 'second same day', 'b', 'b')");
    assert.strictEqual((await old.getFirstAsync("SELECT COUNT(*) AS n FROM journal_entries WHERE date = '2026-01-01'")).n, 2);
    assert.strictEqual((await old.getFirstAsync('PRAGMA foreign_keys')).foreign_keys, 1, 'FK enforcement restored after migrating');
  });

  await test('activation codes: generator script and in-app validator agree', async () => {
    const premium = require('@/services/premium');
    const { execFileSync } = require('child_process');
    const out = execFileSync('node', [require('path').join(__dirname, '..', 'tools', 'make-activation-code.js'), '2027-02-28']).toString();
    const code = out.split('\n')[0].trim();
    assert.ok(/^EXC-20270228-[A-Z0-9]{4}-[A-F0-9]{8}$/.test(code), code);
    const ok = await premium.checkActivationCode(code.toLowerCase(), '2026-11-28');
    assert.deepStrictEqual(ok, { ok: true, expires: '2027-02-28' });
    assert.deepStrictEqual(await premium.checkActivationCode(code, '2027-03-01'), { ok: false, reason: 'expired' });
    assert.deepStrictEqual(await premium.checkActivationCode(code.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A')), '2026-11-28'), { ok: false, reason: 'signature' });
    assert.deepStrictEqual(await premium.checkActivationCode('hello', '2026-11-28'), { ok: false, reason: 'format' });
    assert.strictEqual(premium.isPremiumActive({ premium_until: '2027-02-28' }, '2026-11-28'), true);
    assert.strictEqual(premium.isPremiumActive({ premium_until: '' }, '2026-11-28'), false);
    assert.strictEqual(premium.formatCodeForDisplay(code.toLowerCase()), code);
  });

  await test('backup: zip export → restore round trip', async () => {
    const backup = require('@/services/backup');
    // one real media file so the zip carries bytes, not just rows
    H.fs.files.set('cache:/voice.m4a', 'audio-bytes');
    const rec = await media.importRecording('cache:/voice.m4a');
    const holder = await notesRepo.createNote(db, { folder_id: null, title: 'with clip' });
    await notesRepo.addNoteAttachment(db, { note_id: holder.id, type: 'audio', local_uri: rec, duration_seconds: 3 });
    const before = {
      tasks: (await db.getAllAsync('SELECT * FROM tasks ORDER BY id')),
      notes: (await db.getAllAsync('SELECT * FROM notes ORDER BY id')),
      expenses: (await db.getAllAsync('SELECT * FROM expenses ORDER BY id')),
      gratitude: (await db.getAllAsync('SELECT * FROM daily_gratitude ORDER BY id')),
      journal: (await db.getAllAsync('SELECT * FROM journal_entries ORDER BY id')),
      settings: (await settingsRepo.loadSettings(db)),
    };
    const file = await backup.buildBackupZip(db, '1.2.0', true);
    assert.ok(file.uri.endsWith('.zip') && file.bytes > 0);
    const payload = await backup.readBackup(file.uri);
    assert.strictEqual(payload.manifest.format, 'excerpts-backup');
    assert.strictEqual(payload.manifest.tables.tasks.length, before.tasks.length);

    // wipe + restore into a fresh database
    const fresh = H.openDb();
    await initializeDatabase(fresh);
    const summary = await backup.restoreBackup(fresh, payload);
    assert.strictEqual(summary.tasks, before.tasks.length);
    assert.strictEqual(summary.journalEntries, before.journal.length);
    const after = {
      tasks: (await fresh.getAllAsync('SELECT * FROM tasks ORDER BY id')),
      notes: (await fresh.getAllAsync('SELECT * FROM notes ORDER BY id')),
      expenses: (await fresh.getAllAsync('SELECT * FROM expenses ORDER BY id')),
      gratitude: (await fresh.getAllAsync('SELECT * FROM daily_gratitude ORDER BY id')),
      journal: (await fresh.getAllAsync('SELECT * FROM journal_entries ORDER BY id')),
      settings: (await settingsRepo.loadSettings(fresh)),
    };
    const strip = (rows) => rows.map((r) => { const c = { ...r }; delete c.notification_id; delete c.timer_notification_id; delete c.active_timer_started_at; delete c.updated_at; return c; });
    assert.deepStrictEqual(strip(after.tasks), strip(before.tasks));
    assert.deepStrictEqual(after.notes, before.notes);
    assert.deepStrictEqual(after.expenses, before.expenses);
    assert.deepStrictEqual(after.gratitude, before.gratitude);
    assert.deepStrictEqual(after.journal, before.journal);
    assert.strictEqual(after.settings.success_threshold, before.settings.success_threshold);
    assert.strictEqual(after.settings.currency_code, before.settings.currency_code);
    assert.strictEqual((await profile.getProfile(fresh)).display_name, 'Ada');
    assert.ok(summary.mediaFiles >= 1, 'media files travel with the backup');
    assert.strictEqual(H.fs.files.get(`doc:/${rec}`) instanceof Uint8Array ? dec.decode(H.fs.files.get(`doc:/${rec}`)) : H.fs.files.get(`doc:/${rec}`), 'audio-bytes');
    assert.deepStrictEqual(await notesRepo.listNoteAttachments(fresh, holder.id).then((a) => a.map((x) => x.local_uri)), [rec]);
  });

  await test('checklists: kind column, progress helper, separate listing', async () => {
    const list = await notesRepo.createNote(db, { folder_id: null, kind: 'checklist', title: 'Groceries', blocks: [
      { id: 'c1', type: 'check', text: 'Milk', checked: true },
      { id: 'c2', type: 'check', text: 'Eggs', checked: false },
      { id: 'c3', type: 'body', text: 'from the market' },
    ] });
    assert.strictEqual(list.kind, 'checklist');
    const plain = await notesRepo.createNote(db, { folder_id: null, title: 'Just a note' });
    assert.strictEqual(plain.kind, 'note');
    const checklists = await notesRepo.listNotes(db, { kind: 'all' }, '', 'checklist');
    assert.deepStrictEqual(checklists.map((n) => n.id), [list.id]);
    const notesOnly = await notesRepo.listNotes(db, { kind: 'all' }, '', 'note');
    assert.ok(notesOnly.every((n) => n.kind === 'note') && notesOnly.some((n) => n.id === plain.id));
    const progress = notesRepo.checklistProgress(notesRepo.parseBlocks(list.content_json));
    assert.deepStrictEqual({ total: progress.total, done: progress.done, open: progress.open.map((b) => b.text) }, { total: 2, done: 1, open: ['Eggs'] });
    const counts = await notesRepo.countNotesPerFolder(db);
    const expectedUncategorized = (await db.getFirstAsync("SELECT COUNT(*) AS n FROM notes WHERE kind = 'note' AND folder_id IS NULL")).n;
    assert.strictEqual(counts.get(null), expectedUncategorized, 'folder counts cover notes, not checklists');
    assert.ok(expectedUncategorized >= 1);
    assert.strictEqual((await notesRepo.listNotes(db, { kind: 'all' }, 'grocer', 'checklist')).length, 1);
    await settingsRepo.saveSettings(db, { block_screenshots: false });
    assert.strictEqual((await settingsRepo.loadSettings(db)).block_screenshots, false);
  });

  await test('migration v4 seeds morning + fortress settings; defaults agree', async () => {
    const st = await settingsRepo.loadSettings(db);
    assert.strictEqual(st.morning_enabled, true);
    assert.strictEqual(st.morning_time, '07:30');
    assert.strictEqual(st.fortress_enabled, true);
    assert.strictEqual(st.fortress_notification_month, '');
    const row = await db.getFirstAsync("SELECT value FROM app_settings WHERE key = 'morning_time'");
    assert.strictEqual(row.value, '07:30');
    for (const key of Object.keys(settingsRepo.DEFAULT_SETTINGS)) {
      assert.ok(key in st, `loadSettings exposes ${key}`);
    }
  });

  await test('running timer shows in the notification bar and is dismissed on pause/complete', async () => {
    const before = H.scheduled.length;
    const flush = () => new Promise((r) => setTimeout(r, 10));
    const t = await tasksRepo.createTask(db, { date: '2026-11-27', title: 'Bar test', allocated_seconds: 600 });
    await timers.startTaskTimer(db, t.id);
    await flush(); // the bar entry is posted fire-and-forget after the timer state is written
    const bar = H.scheduled.slice(before).find((n) => n.identifier === 'excerpts-running-timer');
    assert.ok(bar, 'fallback sticky notification posted while running');
    assert.strictEqual(bar.content.sticky, true);
    assert.strictEqual(bar.content.data.kind, 'running-timer');
    assert.ok(/Ends at/.test(bar.content.body), bar.content.body);
    const expiry = H.scheduled.slice(before).find((n) => n.content.data && n.content.data.kind === 'timer-expiry');
    assert.ok(expiry, 'expiry alert scheduled with the beep');
    assert.strictEqual(expiry.content.sound, 'timer_done.wav');
    const dismissedBefore = H.dismissed.length;
    await timers.pauseTaskTimer(db, t.id);
    await flush();
    assert.ok(H.dismissed.length > dismissedBefore, 'bar entry dismissed on pause');
    assert.ok(H.dismissed.includes('excerpts-running-timer'));
    // Overtime wording once the allocation is used up.
    await timers.startTaskTimer(db, t.id);
    H.clock.advance(700 * 1000);
    const snap = timers.computeTimerSnapshot(await tasksRepo.getTask(db, t.id));
    assert.strictEqual(snap.isOvertime, true);
    const timerNotif = require('@/services/timerNotification');
    const before2 = H.scheduled.length;
    await timerNotif.showRunningTimerNotification(await tasksRepo.getTask(db, t.id), snap);
    const over = H.scheduled.slice(before2).find((n) => n.identifier === 'excerpts-running-timer');
    assert.ok(/Over the allocated time/.test(over.content.body));
    await timers.setTaskCompletion(db, t.id, true);
    await flush();
    assert.ok(H.dismissed.length >= dismissedBefore + 2, 'dismissed again on completion');
  });

  await test('morning prompt and month-end fortress alert', async () => {
    const id = await notifications.scheduleMorningPrompt('06:45', null);
    const n = H.scheduled.find((x) => x.id === id);
    assert.strictEqual(n.trigger.type, 'daily');
    assert.strictEqual(n.trigger.hour, 6);
    assert.strictEqual(n.trigger.minute, 45);
    assert.strictEqual(n.content.data.kind, 'morning');
    const id2 = await notifications.scheduleMorningPrompt('07:00', id);
    assert.ok(H.cancelled.includes(id), 'previous morning prompt cancelled when rescheduled');
    assert.notStrictEqual(id2, id);

    const fire = notifications.fortressFireDate('2026-11');
    assert.strictEqual(fire.getDate(), 30);
    assert.strictEqual(fire.getMonth(), 10);
    assert.strictEqual(fire.getHours(), 20);
    assert.strictEqual(notifications.fortressFireDate('2026-02').getDate(), 28);
    assert.strictEqual(notifications.fortressFireDate('2028-02').getDate(), 29);
    // Fake clock is 2026-11-27: this month's alert is still ahead.
    const fid = await notifications.scheduleFortressPrompt('2026-11', null);
    const fn = H.scheduled.find((x) => x.id === fid);
    assert.strictEqual(fn.trigger.type, 'date');
    assert.strictEqual(fn.content.data.kind, 'fortress');
    assert.strictEqual(fn.content.data.month, '2026-11');
    // A month already over cannot be scheduled.
    assert.strictEqual(await notifications.scheduleFortressPrompt('2026-10', fid), null);
    assert.ok(H.cancelled.includes(fid));
    const parsed = notifications.readNotificationKind({ notification: { request: { content: { data: { kind: 'fortress', month: '2026-11' } } } } });
    assert.deepStrictEqual(parsed, { kind: 'fortress', taskId: undefined, month: '2026-11' });
  });

  await test('gratitude fortress: month keys, due window and compilation', async () => {
    assert.strictEqual(fortress.previousMonthKey('2026-01'), '2025-12');
    assert.strictEqual(fortress.nextMonthKey('2026-12'), '2027-01');
    assert.strictEqual(fortress.isValidMonthKey('2026-13'), false);
    assert.strictEqual(fortress.isValidMonthKey('2026-07'), true);
    assert.deepStrictEqual(fortress.monthRange('2026-02'), { from: '2026-02-01', to: '2026-02-28' });
    assert.strictEqual(fortress.fortressDueMonth('2026-11-29'), '2026-11');
    assert.strictEqual(fortress.fortressDueMonth('2026-11-28'), '2026-11');
    assert.strictEqual(fortress.fortressDueMonth('2026-12-03'), '2026-11');
    assert.strictEqual(fortress.fortressDueMonth('2026-12-15'), null);
    assert.strictEqual(fortress.monthTitle('2026-11'), 'November 2026');

    // Build a small month in the past so nothing else in the suite interferes.
    const m = '2025-03';
    await gratitudeRepo.saveGratitude(db, { date: '2025-03-01', items: ['Sun', 'Coffee', ''], wasSuccessfulDay: true });
    await gratitudeRepo.saveGratitude(db, { date: '2025-03-02', items: ['Sleep', '', ''], wasSuccessfulDay: true });
    await gratitudeRepo.saveGratitude(db, { date: '2025-03-04', items: ['Rain', 'Books', 'Calls'], wasSuccessfulDay: false });
    const a = await tasksRepo.createTask(db, { date: '2025-03-01', title: 'Ship it', allocated_seconds: 600 });
    const b = await tasksRepo.createTask(db, { date: '2025-03-01', title: 'Late one', allocated_seconds: 60 });
    await tasksRepo.createTask(db, { date: '2025-03-02', title: 'Skipped', allocated_seconds: 0 });
    await tasksRepo.writeTimerState(db, a.id, { active_timer_mode: 'countdown', active_timer_started_at: null, timer_notification_id: null, time_spent_seconds: 500, overtime_seconds: 0 });
    await tasksRepo.writeTimerState(db, b.id, { active_timer_mode: 'countdown', active_timer_started_at: null, timer_notification_id: null, time_spent_seconds: 90, overtime_seconds: 30, is_overtime: 1 });
    await timers.setTaskCompletion(db, a.id, true);
    await timers.setTaskCompletion(db, b.id, true);
    await journalRepo.addEntry(db, '2025-03-01', 'First entry of March');
    await journalRepo.addEntry(db, '2025-03-01', 'Second one');
    await journalRepo.addEntry(db, '2025-03-05', 'Later');
    await moneyRepo.setBudget(db, '2025-03-01', 50, 'USD');
    await moneyRepo.setBudget(db, '2025-03-02', 20, 'USD');
    await moneyRepo.addExpense(db, { date: '2025-03-01', amount: 12.5, description: 'Lunch', category: 'Food' });
    await moneyRepo.addExpense(db, { date: '2025-03-02', amount: 25, description: 'Taxi', category: 'Transport' });

    const rows = await fortress.listFortressMonths(db);
    const row = rows.find((r) => r.month === m);
    assert.ok(row, 'month listed');
    assert.strictEqual(row.gratitude_days, 3);
    assert.strictEqual(row.successful_days, 2);
    assert.strictEqual(row.bricks, 6);
    assert.strictEqual(row.tasks_total, 3);
    assert.strictEqual(row.tasks_completed, 2);
    assert.strictEqual(row.journal_entries, 3);
    assert.strictEqual(row.spent, 37.5);
    assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].month > r.month), 'newest first');

    const f = await fortress.buildFortress(db, m, '2026-11-27');
    assert.strictEqual(f.title, 'March 2025');
    assert.strictEqual(f.inProgress, false);
    assert.strictEqual(f.daysInMonth, 31);
    assert.strictEqual(f.daysElapsed, 31);
    assert.strictEqual(f.bricks.length, 6);
    assert.deepStrictEqual(f.bricks[0], { date: '2025-03-01', index: 1, text: 'Sun', successful: true });
    assert.deepStrictEqual(f.successfulDays, ['2025-03-01', '2025-03-02']);
    assert.strictEqual(f.longestSuccessStreak, 2);
    assert.strictEqual(f.reflectedDays, 3);
    assert.strictEqual(f.tasksTotal, 3);
    assert.strictEqual(f.tasksCompleted, 2);
    assert.deepStrictEqual(f.completedTasks.map((t) => t.title), ['Ship it', 'Late one']);
    assert.strictEqual(f.timeSpentSeconds, 590);
    assert.strictEqual(f.overtimeSeconds, 30);
    assert.strictEqual(f.onTimeTasks, 1);
    assert.deepStrictEqual(f.bestDay, { date: '2025-03-01', completed: 2 });
    assert.strictEqual(f.journalEntries.length, 3);
    assert.strictEqual(f.journalDays, 2);
    assert.strictEqual(f.journalEntries[0].preview, 'First entry of March');
    assert.strictEqual(f.spent, 37.5);
    assert.strictEqual(f.budgeted, 70);
    assert.strictEqual(f.budgetedDays, 2);
    assert.strictEqual(f.daysWithinBudget, 1);
    assert.strictEqual(f.categories[0].category, 'Transport');

    const current = await fortress.buildFortress(db, '2026-11', '2026-11-27');
    assert.strictEqual(current.inProgress, true);
    assert.strictEqual(current.daysElapsed, 27);
    const empty = await fortress.buildFortress(db, '2024-01', '2026-11-27');
    assert.strictEqual(empty.bricks.length, 0);
    assert.strictEqual(empty.bestDay, null);
  });

  await test('auth helpers', async () => {
    const avail = await auth.checkBiometrics();
    assert.strictEqual(avail.supportsFingerprint, true);
    const out = await auth.authenticateWithBiometrics();
    assert.strictEqual(out.ok, true);
    await auth.armLock();
    assert.strictEqual(await auth.isLockArmed(), true);
  });

  console.log(`\n${passed} test groups passed${process.exitCode ? ' (with failures)' : ''}`);
})().catch((e) => { console.error(e); process.exit(1); });
