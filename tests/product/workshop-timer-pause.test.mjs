import assert from 'node:assert/strict';
import { once } from 'node:events';
import { dirname, join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { backupMonApp } from '../../scripts/backup.mjs';
import { fileDigest } from '../../scripts/managed-release-preflight.mjs';
import { prepareFacilitatorLockReturn } from '../../scripts/prepare-facilitator-lock-return.mjs';
import { createWorkshop, workshopSchema } from '../../server/workshop.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

// Le second passage prépare aussi une base pour une version antérieure, avec l’outil propre à SQLite.
for (const [title, older] of [
  ['a frozen workshop timer survives restart and can resume only once', false],
  ['a frozen workshop timer survives the return to an older SQLite facilitator lock', true],
]) test(title, { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  let live;
  t.after(async () => {
    try { await live?.close(); await app.close(); }
    finally { await database.close(); }
  });
  const [owner, reader] = await Promise.all([account(app.url, 'Alix'), account(app.url, 'Camille')]);
  const created = await request(app.url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Minuteur avec pause' },
  });
  assert.equal(created.status, 201);
  const { id } = created.data.board;
  const path = `/api/boards/${id}/workshop`;
  const api = (actor, target, body) => request(app.url, target, {
    cookie: actor.cookie, headers: { 'X-MonApp-Account': actor.id }, method: body ? 'POST' : 'GET', body,
  });
  assert.equal((await api(owner, `/api/boards/${id}/share`, { email: reader.email, role: 'viewer' })).status, 200);
  const command = (actor, body) => api(actor, path + '?timerPause=1', body);

  async function connect() {
    live = connectBoard(app.url, id, reader.cookie, [['account', reader.id]]);
    await live.open;
    return live.next(frame => frame.type === 'snapshot');
  }

  const original = await connect();
  const started = (await command(owner, { action: 'timer-start', durationSeconds: 30 })).data;
  assert.equal(started.timerPauseSupported, true);
  assert.match(started.timer.timerToken, /^[a-f0-9]{32}$/u);
  const startedFrame = await live.next(frame => frame.type === 'workshop-timer' && frame.timer.endsAt === started.timer.endsAt);
  assert.equal(startedFrame.timer.timerToken, undefined);
  assert.equal((await command(reader)).data.timer.timerToken, undefined);
  const pause = { action: 'timer-pause', expectedEndsAt: started.timer.endsAt, expectedTimerToken: started.timer.timerToken };
  assert.equal((await command(reader, pause)).status, 403);
  const attempts = await Promise.all([command(owner, pause), command(owner, pause)]);
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 409]);
  assert.equal(attempts.find(result => result.status === 409).data.code, 'workshop_timer_changed');
  const paused = attempts.find(result => result.status === 200).data.timer;
  assert.equal(paused.endsAt, null);
  assert.ok(paused.pausedRemainingMs > 0 && paused.pausedRemainingMs <= 30_000);
  assert.match(paused.pauseToken, /^[a-f0-9-]{36}$/u);
  const frame = await live.next(item => item.type === 'workshop-timer' && item.timer.pausedRemainingMs);
  assert.equal(frame.timer.pausedRemainingMs, paused.pausedRemainingMs);
  assert.equal(frame.timer.pauseToken, undefined);

  const observed = (await command(reader)).data;
  assert.equal(observed.timer.pausedRemainingMs, paused.pausedRemainingMs);
  assert.equal(observed.timer.pauseToken, undefined);
  const legacyView = (await api(owner, path)).data;
  assert.equal(legacyView.timer.endsAt, null);
  assert.equal(legacyView.timer.pauseToken, undefined);
  assert.equal(legacyView.timerPauseSupported, undefined);
  assert.equal((await command(owner, { action: 'timer-extend', expectedEndsAt: pause.expectedEndsAt })).status, 409);

  await live.close();
  await app.close();
  const backupPath = join(dirname(database.path), 'timer-backup.sqlite');
  const rollbackPath = join(dirname(database.path), 'timer-facilitator-rollback.sqlite');
  await backupMonApp(database.path, backupPath);
  if (older) {
    const restored = await prepareFacilitatorLockReturn({
      source: backupPath, output: rollbackPath, stoppedDatabaseSha256: fileDigest(backupPath),
    });
    assert.equal(restored.facilitatorLockSchema, 'sqlite-v1');
  }

  for (const filename of older ? [backupPath, rollbackPath] : [backupPath]) {
    using db = new DatabaseSync(filename);
    assert.deepEqual(db.prepare('PRAGMA foreign_key_check').all(), []);
    const read = db.prepare('SELECT remaining_ms, token FROM workshop_timer_phases WHERE board_id = ?');
    assert.deepEqual({ ...read.get(id) }, { remaining_ms: paused.pausedRemainingMs, token: paused.pauseToken });
    // These are the previous package's statements. An older start/stop supersedes this pause.
    if (filename === backupPath) {
      db.prepare('UPDATE workshop_timers SET ends_at = NULL WHERE board_id = ?').run(id);
    } else {
      db.prepare(`INSERT INTO workshop_timers (board_id, ends_at, duration_seconds) VALUES (?, ?, ?)
        ON CONFLICT(board_id) DO UPDATE SET ends_at = excluded.ends_at, duration_seconds = excluded.duration_seconds`).run(id, Date.now() + 60_000, 60);
    }
    const phase = read.get(id);
    if (filename === backupPath) assert.equal(phase, undefined);
    else {
      assert.equal(phase.remaining_ms, null);
      assert.match(phase.token, /^[a-f0-9]{32}$/u);
      assert.notEqual(phase.token, paused.pauseToken);
    }
  }

  app = await startServer(database.path);
  const recovered = await connect();
  assert.equal(recovered.revision, original.revision);
  assert.equal(recovered.workshopTimer.pausedRemainingMs, paused.pausedRemainingMs);
  assert.equal(recovered.workshopTimer.pauseToken, undefined);
  const resume = { action: 'timer-resume', expectedPauseToken: paused.pauseToken };
  assert.equal((await command(reader, resume)).status, 403);
  assert.equal((await command(owner, { ...resume, expectedPauseToken: 'stale' })).status, 409);
  const resumed = await Promise.all([command(owner, resume), command(owner, resume)]);
  assert.deepEqual(resumed.map(result => result.status).sort(), [200, 409]);
  const timer = resumed.find(result => result.status === 200).data.timer;
  assert.ok(timer.endsAt > timer.serverNow && timer.endsAt - timer.serverNow <= paused.pausedRemainingMs);
  assert.match(timer.timerToken, /^[a-f0-9]{32}$/u);
  assert.notEqual(timer.timerToken, started.timer.timerToken);
  assert.equal(timer.pausedRemainingMs, undefined);
  const broadcast = await live.next(item => item.type === 'workshop-timer' && item.timer.endsAt === timer.endsAt);
  assert.equal(broadcast.timer.pauseToken, undefined);
  assert.equal(broadcast.timer.timerToken, undefined);
  const barrier = once(live.socket, 'pong');
  live.socket.ping();
  await barrier;
  assert.equal((await api(reader, `/api/boards/${id}`)).data.revision, original.revision);
});

test('timer guards distinguish restarted and resumed phases with the same deadline', t => {
  const time = 1_800_000_000_000;
  const clock = t.mock.method(Date, 'now', () => time);
  using db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE boards (id TEXT PRIMARY KEY); CREATE TABLE users (id TEXT PRIMARY KEY);');
  db.exec(workshopSchema);
  db.exec("INSERT INTO boards VALUES ('board');");
  const workshop = createWorkshop(db, () => ({ role: 'owner' }), fn => {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  });
  const change = input => workshop.change('board', 'owner', input, undefined, true).timer;
  const first = change({ action: 'timer-start', durationSeconds: 60 });
  const command = (action, timer) => ({ action, expectedEndsAt: timer.endsAt, expectedTimerToken: timer.timerToken });
  const pauseCommand = timer => command('timer-pause', timer);
  const extend = timer => command('timer-extend', timer);
  clock.mock.mockImplementation(() => time + 30_000);
  const second = change({ action: 'timer-start', durationSeconds: 30 });
  assert.equal(second.endsAt, first.endsAt);
  assert.notEqual(second.timerToken, first.timerToken);
  assert.throws(() => change(pauseCommand(first)), { code: 'workshop_timer_changed' });
  assert.throws(() => change(extend(first)), { code: 'workshop_timer_changed' });
  const paused = change(pauseCommand(second));
  assert.equal(paused.pausedRemainingMs, 30_000);

  clock.mock.mockImplementation(() => time + 90_000);
  assert.equal(workshop.liveTimer('board').pausedRemainingMs, 30_000);
  clock.mock.mockImplementation(() => time + 30_000);
  const resume = { action: 'timer-resume', expectedPauseToken: paused.pauseToken };
  const resumed = change(resume);
  assert.equal(resumed.endsAt, first.endsAt);
  assert.notEqual(resumed.timerToken, second.timerToken);
  assert.throws(() => change(pauseCommand(first)), { code: 'workshop_timer_changed' });
  assert.throws(() => change(pauseCommand(second)), { code: 'workshop_timer_changed' });
  assert.throws(() => change(resume), { code: 'workshop_timer_changed' });
  assert.throws(() => change(extend(second)), { code: 'workshop_timer_changed' });
  const extended = change(extend(resumed));
  assert.equal(extended.endsAt, resumed.endsAt + 60_000);
  assert.notEqual(extended.timerToken, resumed.timerToken);
  clock.mock.mockImplementation(() => extended.endsAt);
  assert.throws(() => change(pauseCommand(extended)), { code: 'workshop_timer_changed' });
});

test('time is added by the wanted amount, paused or not, up to two hours', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, reader] = await Promise.all([account(app.url, 'Alix'), account(app.url, 'Camille')]);
  const { id } = (await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Temps ajouté' } })).data.board;
  assert.equal((await request(app.url, `/api/boards/${id}/share`, { cookie: owner.cookie, method: 'POST', body: { email: reader.email, role: 'editor' } })).status, 200);
  const command = (actor, body) => request(app.url, `/api/boards/${id}/workshop?timerPause=1`, { cookie: actor.cookie, headers: { 'X-MonApp-Account': actor.id }, method: 'POST', body });
  const { data } = await command(owner, { action: 'timer-start', durationSeconds: 60 });
  assert.equal(data.timerExtensionSupported, true);
  const running = { action: 'timer-extend', expectedEndsAt: data.timer.endsAt, expectedTimerToken: data.timer.timerToken };
  for (const seconds of [0, -60, 1.5, '300', 7200]) assert.equal((await command(owner, { ...running, seconds })).status, 400);
  assert.equal((await command(reader, { ...running, seconds: 300 })).status, 403);
  const { timer } = (await command(owner, { ...running, seconds: 300 })).data;
  assert.deepEqual([timer.endsAt - data.timer.endsAt, timer.durationSeconds], [300_000, 360]);

  const { timer: paused } = (await command(owner, { action: 'timer-pause', expectedEndsAt: timer.endsAt, expectedTimerToken: timer.timerToken })).data;
  const longer = { action: 'timer-extend', expectedPauseToken: paused.pauseToken, seconds: 720 };
  assert.equal((await command(reader, longer)).status, 403);
  const attempts = await Promise.all([command(owner, longer), command(owner, longer)]);
  assert.deepEqual(attempts.map(({ status }) => status).sort(), [200, 409], 'a repeated click adds once');
  const { timer: extended } = attempts.find(({ status }) => status === 200).data;
  assert.deepEqual([extended.endsAt, extended.pausedRemainingMs - paused.pausedRemainingMs, extended.durationSeconds], [null, 720_000, 1080]);
  assert.equal((await command(owner, { ...longer, expectedPauseToken: extended.pauseToken, seconds: 7000 })).data.code, 'workshop_timer_limit');
  const { timer: resumed } = (await command(owner, { action: 'timer-resume', expectedPauseToken: extended.pauseToken })).data;
  assert.ok(resumed.endsAt > Date.now() + 1_000_000);
});
