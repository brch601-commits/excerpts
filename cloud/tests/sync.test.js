// Sync engine tests: two "phones" (two in-memory databases) against a fake server
// that behaves like the Supabase RPCs in supabase/migrations/0001_init.sql.
const assert = require('node:assert/strict');
const H = require('./harness');

const { initializeDatabase } = require('@/db/client');
const tasksRepo = require('@/db/repositories/tasks');
const notesRepo = require('@/db/repositories/notes');
const journalRepo = require('@/db/repositories/journal');
const gratitudeRepo = require('@/db/repositories/gratitude');
const moneyRepo = require('@/db/repositories/money');
const settingsRepo = require('@/db/repositories/settings');
const engine = require('@/sync/engine');
const { SYNC_TABLES } = require('@/sync/tables');
const { File, Paths } = require('expo-file-system');

const files = { exists: (rel) => new File(Paths.document, rel).exists };

/** In-memory stand-in for sync_push / sync_pull / the media bucket. */
function fakeServer() {
  const rows = new Map(); // user scope (per account; the fake has one account)
  const joint = new Map(); // joint scope (visible to both partners)
  const store = new Map();
  let tick = 0;
  const stamp = () => new Date(Date.parse('2026-11-27T10:00:00Z') + ++tick * 1000).toISOString();
  const key = (r) => `${r.table_name}:${r.row_uuid}`;
  const bucket = (scope) => (scope === 'joint' ? joint : rows);
  return {
    rows,
    joint,
    store,
    calls: { push: 0, pull: 0 },
    async push(batch, scope = 'user') {
      this.calls.push += 1;
      const map = bucket(scope);
      let accepted = 0;
      const rejected = [];
      for (const r of batch) {
        if (scope === 'joint' && !r.deleted && !r.data?.joint_pair_id) throw new Error('joint row without pair');
        const ex = map.get(key(r));
        if (ex && ex.updated_at > r.updated_at) {
          rejected.push({ ...ex });
          continue;
        }
        map.set(key(r), {
          table_name: r.table_name,
          row_uuid: r.row_uuid,
          data: r.deleted ? null : r.data,
          updated_at: r.updated_at,
          deleted_at: r.deleted ? stamp() : null,
          server_updated_at: stamp(),
        });
        accepted += 1;
      }
      return { accepted, rejected };
    },
    async pull(since, limit, scope = 'user') {
      this.calls.pull += 1;
      return [...bucket(scope).values()]
        .filter((r) => r.server_updated_at > since)
        .sort((a, b) => (a.server_updated_at < b.server_updated_at ? -1 : 1))
        .slice(0, limit)
        .map((r) => ({ ...r }));
    },
    async uploadMedia(remote, local) {
      const f = new File(Paths.document, local);
      if (!f.exists) throw new Error(`missing local file ${local}`);
      store.set(remote, await f.bytes());
    },
    async downloadMedia(remote, local) {
      const b = store.get(remote);
      if (!b) throw new Error(`not in bucket: ${remote}`);
      new File(Paths.document, local).write(b);
    },
  };
}

async function newPhone() {
  const db = H.openDb();
  await initializeDatabase(db);
  return db;
}

const sync = (db, server, extra = {}) => engine.syncOnce({ db, server, files, userId: 'user-1', ...extra });
const pending = (db) => engine.pendingChangeCount(db);
const bumpChangeTime = async (db, iso) => db.runAsync('UPDATE sync_changes SET changed_at = ?', [iso]);

let failures = 0;
async function test(name, fn) {
  try {
    await fn();
    console.log(`  ok   ${name}`);
  } catch (e) {
    failures += 1;
    console.log(`  FAIL ${name}\n${e.stack}`);
  }
}

(async () => {
  await test('migration adds uuid columns, change log and triggers to every synced table', async () => {
    const db = await newPhone();
    const version = await db.getFirstAsync('PRAGMA user_version');
    assert.equal(version.user_version, 6);
    for (const t of SYNC_TABLES) {
      const cols = await db.getAllAsync(`PRAGMA table_info(${t.name})`);
      assert.ok(cols.some((c) => c.name === 'uuid'), `${t.name} has uuid`);
      const trig = await db.getAllAsync("SELECT name FROM sqlite_master WHERE type = 'trigger' AND tbl_name = ?", [t.name]);
      assert.equal(trig.length, t.scopeExpr ? 4 : 3, `${t.name} has its triggers`);
    }
    // Seed rows (profile, synced settings) were identified and queued for the first push.
    const profile = await db.getFirstAsync('SELECT uuid FROM user_profile WHERE id = 1');
    assert.equal(profile.uuid, 'profile');
    const theme = await db.getFirstAsync("SELECT uuid FROM app_settings WHERE key = 'theme'");
    assert.equal(theme.uuid, 'setting:theme');
    const unsynced = await db.getFirstAsync("SELECT uuid FROM app_settings WHERE key = 'eod_prompted_date'");
    assert.equal(unsynced.uuid, null);
    assert.ok((await pending(db)) > 0);
  });

  await test('triggers log inserts, updates and deletes with stable uuids; device-only settings stay out', async () => {
    const db = await newPhone();
    await db.runAsync('DELETE FROM sync_changes');
    const task = await tasksRepo.createTask(db, { date: '2026-11-27', title: 'Write', allocated_seconds: 600 });
    const row = await db.getFirstAsync('SELECT uuid FROM tasks WHERE id = ?', [task.id]);
    assert.match(row.uuid, /^[0-9a-f]{32}$/);
    let log = await db.getAllAsync('SELECT * FROM sync_changes ORDER BY id');
    assert.ok(log.every((l) => l.table_name === 'tasks' && l.row_uuid === row.uuid && l.op === 'upsert'));
    await tasksRepo.updateTask(db, task.id, { title: 'Write more' });
    await tasksRepo.deleteTask(db, task.id);
    log = await db.getAllAsync('SELECT op FROM sync_changes ORDER BY id');
    assert.equal(log[log.length - 1].op, 'delete');
    assert.equal(await pending(db), 1, 'collapses to one row');

    await db.runAsync('DELETE FROM sync_changes');
    await settingsRepo.saveSettings(db, { theme: 'dark', eod_prompted_date: '2026-11-27', morning_notification_id: 'abc' });
    log = await db.getAllAsync('SELECT row_uuid FROM sync_changes');
    assert.deepEqual([...new Set(log.map((l) => l.row_uuid))], ['setting:theme']);

    // Date-keyed tables use the date as identity (no duplicates across devices).
    await db.runAsync('DELETE FROM sync_changes');
    await gratitudeRepo.saveGratitude(db, { date: '2026-11-27', items: ['a', 'b', 'c'], wasSuccessfulDay: true });
    await moneyRepo.setBudget(db, '2026-11-27', 50, 'USD');
    log = await db.getAllAsync('SELECT DISTINCT table_name, row_uuid FROM sync_changes ORDER BY table_name');
    assert.deepEqual(log, [{ table_name: 'daily_budgets', row_uuid: '2026-11-27' }, { table_name: 'daily_gratitude', row_uuid: '2026-11-27' }]);
  });

  await test('first sync pushes everything (with media) and a second phone receives it all', async () => {
    const server = fakeServer();
    const A = await newPhone();
    await A.runAsync("UPDATE user_profile SET display_name = 'Ada', onboarding_completed = 1 WHERE id = 1");
    await settingsRepo.saveSettings(A, { theme: 'dark', currency_code: 'NGN' });
    const folder = await notesRepo.createFolder(A, 'Work', '#5436E8');
    const note = await notesRepo.createNote(A, { folder_id: folder.id, title: 'Launch', kind: 'checklist' });
    new File(Paths.document, 'media/audio/clip1.m4a').write(new Uint8Array([1, 2, 3]));
    await notesRepo.addNoteAttachment(A, { note_id: note.id, type: 'audio', local_uri: 'media/audio/clip1.m4a', duration_seconds: 3 });
    const task = await tasksRepo.createTask(A, { date: '2026-11-27', title: 'Deep work', allocated_seconds: 1500 });
    await tasksRepo.insertTimeLog(A, { task_id: task.id, mode: 'countdown', allocated_seconds: 1500, duration_seconds: 600, overtime_seconds: 0, started_at: '2026-11-27T09:00:00.000Z', ended_at: '2026-11-27T09:10:00.000Z' });
    const entry = await journalRepo.addEntry(A, '2026-11-27', 'Ran before the heat.');
    new File(Paths.document, 'media/images/photo1.jpg').write(new Uint8Array([9, 9]));
    await journalRepo.addJournalMedia(A, { journal_entry_id: entry.id, type: 'image', local_uri: 'media/images/photo1.jpg', duration_seconds: null });
    await gratitudeRepo.saveGratitude(A, { date: '2026-11-27', items: ['Sun', 'Coffee', 'Rain'], wasSuccessfulDay: true });
    await moneyRepo.setBudget(A, '2026-11-27', 100, 'NGN');
    await moneyRepo.addExpense(A, { date: '2026-11-27', amount: 25, description: 'Lunch', category: 'Food' });

    const rA = await sync(A, server);
    assert.equal(rA.errors.length, 0, rA.errors.join('; '));
    assert.ok(rA.pushed >= 12, `pushed ${rA.pushed}`);
    assert.equal(rA.mediaUploaded, 2);
    assert.equal(await pending(A), 0, 'change log drained');
    assert.ok(server.rows.has('tasks:' + (await A.getFirstAsync('SELECT uuid FROM tasks')).uuid));
    const logRow = [...server.rows.values()].find((r) => r.table_name === 'task_time_logs');
    assert.equal(logRow.data.task_uuid, (await A.getFirstAsync('SELECT uuid FROM tasks')).uuid, 'parent id translated to uuid');
    assert.equal([...server.rows.values()].find((r) => r.table_name === 'note_attachments').data.remote_path.startsWith('user-1/note_attachments/'), true);

    // Wipe the "phone" file system so B must download media.
    H.fs.files.clear();

    const B = await newPhone();
    const rB = await sync(B, server);
    assert.equal(rB.errors.length, 0, rB.errors.join('; '));
    assert.ok(rB.applied >= 12, `applied ${rB.applied}`);
    assert.equal(rB.mediaDownloaded, 2);
    assert.equal(await pending(B), 0, 'applying remote rows leaves no echoes');

    const bProfile = await B.getFirstAsync('SELECT display_name FROM user_profile WHERE id = 1');
    assert.equal(bProfile.display_name, 'Ada');
    const bSettings = await settingsRepo.loadSettings(B);
    assert.equal(bSettings.theme, 'dark');
    assert.equal(bSettings.currency_code, 'NGN');
    const bTask = await B.getFirstAsync('SELECT * FROM tasks');
    assert.equal(bTask.title, 'Deep work');
    assert.equal(bTask.notification_id, null, 'device-only column not copied');
    const bLog = await B.getFirstAsync('SELECT task_id FROM task_time_logs');
    assert.equal(bLog.task_id, bTask.id, 'child re-linked to the local parent id');
    const bNote = await B.getFirstAsync('SELECT n.title, n.kind, f.name AS folder FROM notes n JOIN folders f ON f.id = n.folder_id');
    assert.deepEqual(bNote, { title: 'Launch', kind: 'checklist', folder: 'Work' });
    const bAtt = await B.getFirstAsync('SELECT local_uri FROM note_attachments');
    assert.ok(files.exists(bAtt.local_uri), 'audio clip downloaded');
    const bMedia = await B.getFirstAsync('SELECT m.local_uri, e.text_content FROM journal_media m JOIN journal_entries e ON e.id = m.journal_entry_id');
    assert.equal(bMedia.text_content, 'Ran before the heat.');
    assert.ok(files.exists(bMedia.local_uri), 'photo downloaded');
    const bGrat = await B.getFirstAsync("SELECT item_1, was_successful_day, uuid FROM daily_gratitude WHERE date = '2026-11-27'");
    assert.deepEqual(bGrat, { item_1: 'Sun', was_successful_day: 1, uuid: '2026-11-27' });
    assert.equal((await moneyRepo.getBudget(B, '2026-11-27')).budget_amount, 100);
    assert.equal((await moneyRepo.listExpenses(B, '2026-11-27')).length, 1);

    // Nothing new: a further round is a no-op.
    const again = await sync(B, server);
    assert.equal(again.pushed + again.applied, 0);
  });

  await test('last write wins across phones, in both push orders; deletes propagate', async () => {
    const server = fakeServer();
    const A = await newPhone();
    const B = await newPhone();
    const task = await tasksRepo.createTask(A, { date: '2026-11-27', title: 'Original', allocated_seconds: 0 });
    await sync(A, server);
    await sync(B, server);
    const uuid = (await A.getFirstAsync('SELECT uuid FROM tasks')).uuid;
    const onB = await B.getFirstAsync('SELECT id, title FROM tasks WHERE uuid = ?', [uuid]);
    assert.equal(onB.title, 'Original');

    // A edits earlier (t1), B edits later (t2). B pushes first, then A: A's push is rejected and A takes B's.
    await tasksRepo.updateTask(A, task.id, { title: 'From A' });
    await bumpChangeTime(A, '2030-01-01T12:00:00.000Z');
    await tasksRepo.updateTask(B, onB.id, { title: 'From B' });
    await bumpChangeTime(B, '2030-01-01T12:05:00.000Z');
    await sync(B, server);
    const rA = await sync(A, server);
    assert.equal(rA.rejected, 1);
    assert.equal((await A.getFirstAsync('SELECT title FROM tasks WHERE uuid = ?', [uuid])).title, 'From B');
    assert.equal(await pending(A), 0);

    // Reverse order: the older edit lands first, the newer one overwrites, the first phone pulls it.
    await tasksRepo.updateTask(A, task.id, { title: 'A again' });
    await bumpChangeTime(A, '2030-01-01T13:00:00.000Z');
    await tasksRepo.updateTask(B, onB.id, { title: 'B again' });
    await bumpChangeTime(B, '2030-01-01T13:05:00.000Z');
    await sync(A, server);
    await sync(B, server);
    await sync(A, server);
    assert.equal((await A.getFirstAsync('SELECT title FROM tasks WHERE uuid = ?', [uuid])).title, 'B again');
    assert.equal((await B.getFirstAsync('SELECT title FROM tasks WHERE uuid = ?', [uuid])).title, 'B again');

    // Delete on B reaches A (and cascades to the log on A).
    await tasksRepo.insertTimeLog(A, { task_id: task.id, mode: 'stopwatch', allocated_seconds: 0, duration_seconds: 60, overtime_seconds: 0, started_at: '2026-11-27T13:00:00.000Z', ended_at: '2026-11-27T13:01:00.000Z' });
    await sync(A, server);
    await sync(B, server);
    assert.equal((await B.getFirstAsync('SELECT COUNT(*) AS n FROM task_time_logs')).n, 1);
    await tasksRepo.deleteTask(B, onB.id);
    await bumpChangeTime(B, '2030-01-01T14:00:00.000Z');
    await sync(B, server);
    const rA2 = await sync(A, server);
    assert.ok(rA2.deleted >= 1);
    assert.equal((await A.getFirstAsync('SELECT COUNT(*) AS n FROM tasks')).n, 0);
    assert.equal((await A.getFirstAsync('SELECT COUNT(*) AS n FROM task_time_logs')).n, 0, 'cascade followed the parent');
    assert.equal(server.rows.get(`tasks:${uuid}`).deleted_at !== null, true);
  });

  await test('children that arrive before their parent wait and are applied once it exists', async () => {
    const server = fakeServer();
    const B = await newPhone();
    // A time log whose task is not on the server yet.
    await server.push([{ table_name: 'task_time_logs', row_uuid: 'log1', data: { mode: 'stopwatch', allocated_seconds: 0, duration_seconds: 30, overtime_seconds: 0, started_at: 'x', ended_at: 'y', task_uuid: 'task1' }, updated_at: '2026-11-27T10:00:00.000Z', deleted: false }]);
    const r1 = await sync(B, server);
    assert.ok(r1.deferred >= 1);
    assert.equal((await B.getFirstAsync('SELECT COUNT(*) AS n FROM sync_deferred')).n, 1);
    await server.push([{ table_name: 'tasks', row_uuid: 'task1', data: { date: '2026-11-27', title: 'Late parent', notes: null, is_completed: 0, completed_at: null, reminder_at: null, allocated_seconds: 0, time_spent_seconds: 0, overtime_seconds: 0, active_timer_mode: null, active_timer_started_at: null, is_overtime: 0, sort_order: 0, created_at: 'c', updated_at: 'u' }, updated_at: '2026-11-27T10:01:00.000Z', deleted: false }]);
    const r2 = await sync(B, server);
    assert.ok(r2.applied >= 2, `applied ${r2.applied}`);
    const joined = await B.getFirstAsync('SELECT t.title FROM task_time_logs l JOIN tasks t ON t.id = l.task_id');
    assert.equal(joined.title, 'Late parent');
    assert.equal((await B.getFirstAsync('SELECT COUNT(*) AS n FROM sync_deferred')).n, 0);
  });

  await test('joint tasks travel through the pair scope and reach the partner; leaving the scope deletes them there', async () => {
    const server = fakeServer();
    const A = await newPhone();
    const B = await newPhone(); // the partner's phone (the fake shares one account for user rows, but joint rows are what matters)
    await A.runAsync('DELETE FROM sync_changes');
    await B.runAsync('DELETE FROM sync_changes');
    const mine = await tasksRepo.createTask(A, { date: '2026-11-27', title: 'Private', allocated_seconds: 0 });
    const ours = await tasksRepo.createTask(A, { date: '2026-11-27', title: 'Buy the paint', allocated_seconds: 0, joint_pair_id: 'pair-1' });
    const scopes = await A.getAllAsync("SELECT DISTINCT scope, row_uuid FROM sync_changes ORDER BY scope");
    assert.deepEqual(scopes.map((r) => r.scope), ['joint', 'user']);
    await sync(A, server);
    assert.equal(server.joint.size, 1, 'joint row went to the pair bucket');
    assert.equal([...server.joint.values()][0].data.joint_pair_id, 'pair-1');
    assert.equal(server.rows.has('tasks:' + (await A.getFirstAsync('SELECT uuid FROM tasks WHERE id = ?', [ours.id])).uuid), false, 'joint row not in the private bucket');

    // Partner pulls: the joint task appears in their own task list for that date.
    const rB = await sync(B, server);
    const onB = await B.getFirstAsync("SELECT title, joint_pair_id, shared_with_partner FROM tasks WHERE joint_pair_id = 'pair-1'");
    assert.deepEqual(onB, { title: 'Buy the paint', joint_pair_id: 'pair-1', shared_with_partner: 1 });
    assert.ok(rB.applied >= 1);

    // Partner ticks it → A sees it completed, with who did it.
    await B.runAsync("UPDATE tasks SET is_completed = 1, completed_at = '2030-01-01T10:00:00.000Z', completed_by = 'tunde@example.com', updated_at = '2030-01-01T10:00:00.000Z' WHERE joint_pair_id = 'pair-1'");
    await bumpChangeTime(B, '2030-01-01T10:00:00.000Z');
    await sync(B, server);
    await sync(A, server);
    const onA = await A.getFirstAsync('SELECT is_completed, completed_by FROM tasks WHERE id = ?', [ours.id]);
    assert.deepEqual(onA, { is_completed: 1, completed_by: 'tunde@example.com' });

    // A makes it private again: the pair bucket gets a tombstone, the private bucket the row.
    await tasksRepo.updateTask(A, ours.id, { joint_pair_id: null });
    await bumpChangeTime(A, '2030-01-01T11:00:00.000Z');
    const entries = await A.getAllAsync('SELECT scope, op FROM sync_changes ORDER BY id');
    assert.ok(entries.some((e) => e.scope === 'joint' && e.op === 'delete'), 'delete logged for the old scope');
    assert.ok(entries.some((e) => e.scope === 'user' && e.op === 'upsert'));
    await sync(A, server);
    assert.equal([...server.joint.values()][0].deleted_at !== null, true);
    const uuid = (await A.getFirstAsync('SELECT uuid FROM tasks WHERE id = ?', [ours.id])).uuid;
    assert.equal(server.rows.get(`tasks:${uuid}`).data.title, 'Buy the paint');
    await sync(B, server);
    assert.equal((await B.getFirstAsync("SELECT COUNT(*) AS n FROM tasks WHERE joint_pair_id = 'pair-1'")).n, 0, 'gone from the partner');
    void mine;
  });

  await test('offline edits queue up and a failed upload keeps the row in the log', async () => {
    const server = fakeServer();
    const A = await newPhone();
    await A.runAsync('DELETE FROM sync_changes');
    const entry = await journalRepo.addEntry(A, '2026-11-28', 'No network today');
    await journalRepo.addJournalMedia(A, { journal_entry_id: entry.id, type: 'audio', local_uri: 'media/audio/missing-yet.m4a', duration_seconds: 4 });
    assert.equal(await pending(A), 2);
    // Upload is impossible (file missing) → the row is pushed without the file, nothing is lost.
    const r = await sync(A, server);
    assert.equal(r.errors.length, 0, r.errors.join('; '));
    assert.equal(await pending(A), 0);
    assert.equal([...server.rows.values()].find((x) => x.table_name === 'journal_media').data.remote_path, null, 'row pushed without a file');
    // Server down: the change stays queued and the error is recorded.
    await journalRepo.updateEntryText(A, entry.id, 'Edited while down');
    const down = { ...server, push: async () => { throw new Error('network request failed'); } };
    await assert.rejects(() => sync(A, down), /network/);
    assert.equal(await pending(A), 1);
    assert.match(await engine.getSyncState(A, 'last_error'), /network/);
    // Back online.
    const ok = await sync(A, server);
    assert.equal(ok.pushed, 1);
    assert.equal(await pending(A), 0);
  });

  await test('concurrent runSync calls share one round and rerun once', async () => {
    const server = fakeServer();
    const A = await newPhone();
    const deps = { db: A, server, files, userId: 'user-1' };
    const [r1, r2] = await Promise.all([engine.runSync(deps), engine.runSync(deps)]);
    assert.equal(r1, r2, 'second caller joins the first round');
    assert.equal(await pending(A), 0);
  });

  await test('erase wipes the phone and a full push re-queues everything after binding', async () => {
    const server = fakeServer();
    const A = await newPhone();
    await tasksRepo.createTask(A, { date: '2026-11-27', title: 'Gone soon', allocated_seconds: 0 });
    await engine.setSyncState(A, 'user_id', 'user-1');
    await sync(A, server);
    await engine.eraseLocalData(A);
    assert.equal((await A.getFirstAsync('SELECT COUNT(*) AS n FROM tasks')).n, 0);
    assert.equal(await pending(A), 0, 'erasing does not log deletes');
    assert.equal(await engine.getSyncState(A, 'user_id'), '');
    assert.equal((await A.getFirstAsync('SELECT onboarding_completed FROM user_profile')).onboarding_completed, 0);
    assert.equal(server.rows.size > 0, true, 'cloud copy untouched');
    // New phone content + full push queue.
    await tasksRepo.createTask(A, { date: '2026-11-28', title: 'Fresh', allocated_seconds: 0 });
    await A.runAsync('DELETE FROM sync_changes');
    await engine.queueFullPush(A);
    assert.ok((await pending(A)) >= 2);
  });

  console.log(failures === 0 ? '\nsync: all groups passed' : `\nsync: ${failures} group(s) FAILED`);
  process.exit(failures === 0 ? 0 : 1);
})();
