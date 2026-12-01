import assert from 'node:assert/strict';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('workshop timer snapshots and committed changes reach only the live board members', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: false });
  const connections = [];
  t.after(async () => {
    try {
      await Promise.all(connections.map(connection => connection.close()));
      await app.close();
    } finally {
      await database.close();
    }
  });
  const [owner, reader] = await Promise.all([account(app.url, 'Lucie'), account(app.url, 'Amin')]);
  const api = (member, path, body) => request(app.url, path, { cookie: member.cookie, method: body ? 'POST' : 'GET', body });
  async function createBoard(name) {
    const created = await api(owner, '/api/boards', { name });
    assert.equal(created.status, 201);
    return created.data.board.id;
  }
  const boardId = await createBoard('Atelier');
  const otherBoardId = await createBoard('Autre atelier');
  const path = `/api/boards/${boardId}`;
  const workshop = (member, body) => api(member, `${path}/workshop`, body);
  assert.equal((await api(owner, `${path}/share`, { email: reader.email, role: 'viewer' })).status, 200);

  async function open(member, id = boardId) {
    const connection = connectBoard(app.url, id, member.cookie);
    connections.push(connection);
    const transitions = [];
    connection.socket.on('message', raw => {
      const message = JSON.parse(raw.toString());
      if (message.type === 'workshop-timer') transitions.push(message.timer);
    });
    await connection.open;
    const snapshot = await connection.next(message => message.type === 'snapshot');
    return { ...connection, snapshot, transitions };
  }
  const [host, audience, elsewhere] = await Promise.all([open(owner), open(reader), open(owner, otherBoardId)]);
  assert.equal(host.snapshot.board.role, 'owner');
  assert.equal(audience.snapshot.board.role, 'viewer');
  assert.equal(elsewhere.snapshot.board.id, otherBoardId);
  const assertTimer = (projection, timer) => {
    assert.ok(Number.isSafeInteger(projection?.serverNow) && projection.serverNow > 0);
    assert.deepEqual(projection, { ...timer, serverNow: projection.serverNow });
    if (timer.endsAt !== null) {
      assert.ok(timer.endsAt > projection.serverNow);
      assert.ok(timer.endsAt - projection.serverNow <= timer.durationSeconds * 1_000);
    }
  };
  for (const side of [host, audience, elsewhere]) {
    assertTimer(side.snapshot.workshopTimer, { endsAt: null, durationSeconds: 0 });
  }

  const start = durationSeconds => ({ action: 'timer-start', durationSeconds });
  const stop = { action: 'timer-stop' };
  const firstChange = side => side.next(message => message.type === 'workshop-timer');
  assert.equal((await workshop(reader, start(30))).status, 403);
  const first = await workshop(owner, start(90));
  assert.equal(first.status, 200);
  assert.deepEqual(Object.keys(first.data.timer).sort(), ['durationSeconds', 'endsAt']);
  const [initialHost, initialAudience] = await Promise.all([firstChange(host), firstChange(audience)]);
  assert.deepEqual(initialAudience, initialHost);
  assertTimer(initialAudience.timer, first.data.timer);
  assert.equal(first.data.timer.durationSeconds, 90);

  const late = await open(reader);
  assertTimer(late.snapshot.workshopTimer, first.data.timer);
  assert.equal(late.snapshot.revision, audience.snapshot.revision);
  const reading = await workshop(reader);
  assert.equal(reading.status, 200);
  assert.deepEqual(reading.data, { timer: first.data.timer, vote: null });
  for (const resource of [path, `${path}?metadata=1`]) {
    const http = await api(reader, resource);
    assert.equal(http.status, 200);
    assert.equal(Object.hasOwn(http.data, 'workshopTimer'), false);
    assert.equal(http.data.revision, audience.snapshot.revision);
  }

  const sql = new DatabaseSync(database.path);
  try {
    sql.exec(`CREATE TRIGGER fail_timer_stop BEFORE UPDATE OF ends_at ON workshop_timers
      WHEN NEW.ends_at IS NULL BEGIN SELECT RAISE(ABORT, 'synthetic timer failure'); END;`);
    assert.equal((await workshop(owner, stop)).status, 500);
    assert.deepEqual((await workshop(reader)).data.timer, first.data.timer);

    const second = await workshop(owner, start(120));
    assert.equal(second.status, 200);
    assert.equal(second.data.timer.durationSeconds, 120);
    const recipients = [host, audience, late];
    await Promise.all(recipients.map(side => side.next(message =>
      message.type === 'workshop-timer' && message.timer.durationSeconds === 120)));
    for (const side of recipients) {
      // The successful start is a delivery barrier on every socket in this board.
      assert.deepEqual(side.transitions.map(({ durationSeconds }) => durationSeconds), side === late ? [120] : [90, 120]);
      assertTimer(side.transitions.at(-1), second.data.timer);
    }
    sql.exec('DROP TRIGGER fail_timer_stop');

    assert.equal((await workshop(reader, stop)).status, 403);
    const stopped = await workshop(owner, stop);
    assert.equal(stopped.status, 200);
    assert.deepEqual(stopped.data.timer, { endsAt: null, durationSeconds: 120 });
    const cuts = await Promise.all(recipients.map(side => side.next(message =>
      message.type === 'workshop-timer' && message.timer.endsAt === null)));
    for (const message of cuts) assertTimer(message.timer, stopped.data.timer);
    assert.deepEqual(audience.transitions.map(({ endsAt }) => endsAt), [first.data.timer.endsAt, second.data.timer.endsAt, null]);

    const reopened = await open(reader);
    assertTimer(reopened.snapshot.workshopTimer, stopped.data.timer);
    assert.equal(reopened.snapshot.revision, host.snapshot.revision);
    assert.deepEqual(reopened.snapshot.objects, host.snapshot.objects);
    const pong = once(elsewhere.socket, 'pong');
    elsewhere.socket.ping();
    await pong;
    assert.deepEqual(elsewhere.transitions, []);
  } finally {
    sql.close();
  }
});
