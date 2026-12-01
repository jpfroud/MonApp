import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('each timer deadline is extended at most once by the owner and survives restart', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  let connection;
  t.after(async () => {
    try { await connection?.close(); await app.close(); }
    finally { await database.close(); }
  });
  const [owner, reader] = await Promise.all([account(app.url, 'Alice'), account(app.url, 'Nadir')]);
  const created = await request(app.url, '/api/boards', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Atelier avec prolongation' },
  });
  assert.equal(created.status, 201);
  const { id } = created.data.board;
  const boardPath = `/api/boards/${id}`;
  assert.equal((await request(app.url, `${boardPath}/share`, {
    cookie: owner.cookie, method: 'POST', body: { email: reader.email, role: 'viewer' },
  })).status, 200);
  const workshop = (user, body) => request(app.url, `${boardPath}/workshop`, { cookie: user.cookie, method: body ? 'POST' : 'GET', body });
  const start = durationSeconds => workshop(owner, { action: 'timer-start', durationSeconds });
  const extension = expectedEndsAt => ({ action: 'timer-extend', expectedEndsAt });
  const started = await start(90);
  assert.equal(started.status, 200);
  const { endsAt } = started.data.timer;
  const transitions = [];
  async function attach() {
    connection = connectBoard(app.url, id, reader.cookie);
    connection.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'workshop-timer') transitions.push(message.timer);
    });
    await connection.open;
    return connection.next(message => message.type === 'snapshot');
  }
  const initial = await attach();
  assert.equal(initial.workshopTimer.endsAt, endsAt);
  assert.equal((await workshop(reader, extension(endsAt))).status, 403);
  assert.equal((await workshop(owner, extension(null))).status, 400);
  const attempts = await Promise.all([workshop(owner, extension(endsAt)), workshop(owner, extension(endsAt))]);
  assert.deepEqual(attempts.map(result => result.status).sort(), [200, 409]);
  const accepted = attempts.find(result => result.status === 200);
  assert.equal(attempts.find(result => result.status === 409).data.code, 'workshop_timer_changed');
  assert.deepEqual(accepted.data.timer, { endsAt: endsAt + 60_000, durationSeconds: 150 });
  const pushed = await connection.next(message => message.type === 'workshop-timer');
  assert.deepEqual(pushed.timer, { ...accepted.data.timer, serverNow: pushed.timer.serverNow });
  assert.ok(Number.isSafeInteger(pushed.timer.serverNow) && pushed.timer.serverNow < accepted.data.timer.endsAt);

  const beforeLimit = await start(7140);
  assert.equal(beforeLimit.status, 200);
  const maximum = await workshop(owner, extension(beforeLimit.data.timer.endsAt));
  assert.equal(maximum.status, 200);
  const maximumTimer = { endsAt: beforeLimit.data.timer.endsAt + 60_000, durationSeconds: 7200 };
  assert.deepEqual(maximum.data.timer, maximumTimer);
  const excess = await workshop(owner, extension(maximumTimer.endsAt));
  assert.equal(excess.status, 409);
  assert.equal(excess.data.code, 'workshop_timer_limit');
  const barrier = once(connection.socket, 'pong');
  connection.socket.ping();
  await barrier;
  assert.deepEqual(transitions.map(timer => timer.durationSeconds), [150, 7140, 7200]);

  await connection.close();
  await app.close();
  app = await startServer(database.path);
  const recovered = await attach();
  assert.equal(recovered.revision, initial.revision);
  assert.deepEqual(recovered.objects, initial.objects);
  assert.deepEqual(recovered.workshopTimer, { ...maximumTimer, serverNow: recovered.workshopTimer.serverNow });
  assert.deepEqual((await workshop(reader)).data.timer, maximumTimer);

  const expiredAt = Date.now() - 1;
  const sql = new DatabaseSync(database.path);
  try { sql.prepare('UPDATE workshop_timers SET ends_at = ?, duration_seconds = 90 WHERE board_id = ?').run(expiredAt, id); }
  finally { sql.close(); }
  const expired = await workshop(owner, extension(expiredAt));
  assert.equal(expired.status, 409);
  assert.equal(expired.data.code, 'workshop_timer_changed');
  assert.deepEqual((await workshop(reader)).data.timer, { endsAt: null, durationSeconds: 90 });
  const expiredBarrier = once(connection.socket, 'pong');
  connection.socket.ping();
  await expiredBarrier;
  assert.equal(transitions.length, 3);
});
