import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { automaticVersionLimits } from '../../server/versions.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const hour = 60 * 60 * 1000;
const ninetyDays = 90 * 24 * hour;
const initialTime = Date.UTC(2032, 2, 18, 10, 5);

async function versionFixture(t, { persistent, limits } = {}) {
  const database = persistent ? await temporaryDatabase() : null;
  const sockets = [];
  const fixtureConnections = [];
  let time = initialTime;
  let scheduledTick;
  const versionOptions = {
    now: () => time,
    limits,
    schedule(tick) {
      scheduledTick = tick;
      return () => { scheduledTick = undefined; };
    },
  };
  const start = () => startServer(database?.path ?? ':memory:', { versionOptions });
  let app = await start();
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    for (const connection of fixtureConnections) connection.close();
    await database?.close();
  });
  const [owner, editor, viewer] = await Promise.all(['Nora', 'Yannis', 'Louise'].map(name => account(app.url, name)));
  const send = (path, method = 'GET', body, user = owner) => request(app.url, path, { cookie: user.cookie, method, body });
  const path = (id) => `/api/boards/${id}`;
  const versionPath = (board, id = '') => `${path(board.id)}/versions${id && `/${id}`}`;

  async function create(name) {
    const response = await send('/api/boards', 'POST', { name });
    assert.equal(response.status, 201);
    return response.data.board;
  }

  async function grant(board, user, role) {
    const response = await send(`${path(board.id)}/share`, 'POST', { email: user.email, role });
    assert.equal(response.status, 200);
  }

  async function open(board, user = owner) {
    const socket = connectBoard(app.url, board.id, user.cookie);
    sockets.push(socket);
    await socket.open;
    await socket.next(message => message.type === 'snapshot');
    return socket;
  }

  async function list(board) {
    const response = await send(versionPath(board));
    assert.equal(response.status, 200);
    return response.data.versions;
  }

  return {
    database, owner, editor, viewer, send, create, grant, open, list, versionPath,
    fixtureDatabase() {
      const connection = new DatabaseSync(database.path);
      fixtureConnections.push(connection);
      return connection;
    },
    advance(ms) { time += ms; },
    tick() { return scheduledTick(); },
    async restart() {
      await Promise.all(sockets.map(socket => socket.close()));
      await app.close();
      app = await start();
    },
  };
}

async function commit(socket, value) {
  const op = { id: randomUUID(), ...value };
  socket.send({ type: 'op', op });
  const result = await socket.next(message => message.type === 'op' && message.op.id === op.id);
  return { op, revision: result.revision };
}

function newNote(text) {
  return { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 100, h: 60, text };
}

async function observePeer(observer, user, x) {
  return observer.next(message => message.type === 'presence' && message.peers.some(peer => peer.userId === user.id && peer.x === x));
}

async function closeAndObserve(observer, writer, user, x) {
  writer.send({ type: 'presence', x, y: 100 });
  await observePeer(observer, user, x);
  await writer.close();
  observer.send({ type: 'presence', x: -x, y: -100 });
  await observer.next(message => message.type === 'presence' && message.peers.some(peer => peer.x === -x && peer.y === -100)
    && !message.peers.some(peer => peer.userId === user.id));
}

test('automatic versions capture only new durable revisions hourly and retain owner-only history', { timeout: 15_000 }, async (t) => {
  const { owner, editor, viewer, create, grant, open, list, send, versionPath, advance, tick } = await versionFixture(t);
  const board = await create('Atelier modifié');
  const untouched = await create('Atelier inchangé');
  await grant(board, editor, 'editor');
  await grant(board, viewer, 'viewer');
  await grant(untouched, viewer, 'viewer');
  const [host, writer, observer] = await Promise.all([open(board), open(board, editor), open(board, viewer)]);
  const object = newNote('Historique automatique');
  const result = await commit(writer, { kind: 'create', object });
  writer.send({ type: 'op', op: result.op });
  assert.equal((await writer.next(message => message.type === 'ack' && message.opId === result.op.id)).revision, 1);
  assert.equal(result.revision, 1);

  advance(hour - 1);
  await tick();
  assert.deepEqual(await list(board), []);
  advance(1);
  await tick();
  await host.next(message => message.type === 'versions-changed');
  await assert.rejects(observer.next(message => message.type === 'versions-changed', 150), /timed out/);
  const [saved] = await list(board);
  assert.equal(saved.kind, 'automatic');
  assert.match(saved.id, /^auto-[\da-f-]{36}$/u);
  assert.equal(saved.name, 'Version automatique · 2032-03-18 11:05 UTC');
  assert.equal(saved.createdAt, new Date(initialTime + hour).toISOString());
  assert.equal(saved.revision, 1);
  assert.equal(saved.objectCount, 1);
  assert.deepEqual((await send(versionPath(board, saved.id))).data, { version: saved, objects: [object] });
  assert.equal((await send(versionPath(board, saved.id), 'GET', undefined, editor)).status, 403);
  assert.equal((await send(versionPath(board, saved.id), 'POST', {}, viewer)).status, 403);
  assert.equal((await send(versionPath(untouched, saved.id))).status, 404);
  assert.equal((await send(versionPath(board), 'GET', undefined, owner)).status, 200);

  advance(hour);
  await tick();
  assert.deepEqual(await list(board), [saved]);
  assert.deepEqual(await list(untouched), []);
  await commit(writer, { kind: 'update', objectId: object.id, patch: { x: 155 } });
  const named = await send(versionPath(board), 'POST', { name: 'Repère manuel' });
  assert.equal(named.status, 201);
  assert.equal(named.data.version.revision, 2);
  assert.equal(Object.hasOwn(named.data.version, 'kind'), false);
  advance(hour);
  await tick();
  assert.deepEqual(await list(board), [named.data.version, saved]);
});

test('only an actual last editor departure is expedited and another editor can reconnect during the grace period', { timeout: 15_000 }, async (t) => {
  const { fixtureDatabase, owner, editor, viewer, create, grant, open, list, send, advance, tick } = await versionFixture(t, { persistent: true });
  const board = await create('Préparation en direct');
  await grant(board, editor, 'editor');
  await grant(board, viewer, 'viewer');
  const [host, writer, observer] = await Promise.all([open(board), open(board, editor), open(board, viewer)]);
  const object = newNote('À présenter');
  await commit(writer, { kind: 'create', object });
  await closeAndObserve(observer, host, owner, 120);
  advance(3000);
  await tick();
  assert.deepEqual(await list(board), []);

  await grant(board, editor, 'viewer');
  await writer.next(message => message.type === 'snapshot' && message.board.role === 'viewer');
  advance(3000);
  await tick();
  assert.deepEqual(await list(board), []);
  await grant(board, editor, 'editor');
  await closeAndObserve(observer, writer, editor, 121);
  advance(2999);
  await tick();
  assert.deepEqual(await list(board), []);
  const reconnected = await open(board, editor);
  advance(1);
  await tick();
  assert.deepEqual(await list(board), []);
  await commit(reconnected, { kind: 'update', objectId: object.id, patch: { x: 200 } });
  await closeAndObserve(observer, reconnected, editor, 122);
  advance(3000);
  await tick();
  const [saved] = await list(board);
  assert.equal(saved.revision, 2);
  assert.equal(saved.kind, 'automatic');

  const revoked = await open(board, editor);
  await commit(revoked, { kind: 'update', objectId: object.id, patch: { x: 300 } });
  const ended = once(revoked.socket, 'close');
  assert.equal((await send(`/api/boards/${board.id}/share?email=${encodeURIComponent(editor.email)}`, 'DELETE')).status, 200);
  assert.equal((await ended)[0], 1008);
  advance(3000);
  await tick();
  assert.deepEqual(await list(board), [saved]);
  const sql = fixtureDatabase();
  assert.ok(sql.prepare('SELECT 1 FROM board_version_jobs WHERE board_id = ?').get(board.id));
  assert.equal((await send(`/api/boards/${board.id}`, 'DELETE')).status, 200);
  assert.equal(sql.prepare('SELECT 1 FROM board_version_jobs WHERE board_id = ?').get(board.id), undefined);
  advance(hour);
  await tick();
  assert.equal((await send(`/api/boards/${board.id}/versions`)).status, 404);
});

test('a failed automatic snapshot retries durably and does not block another board or leave partial restore provenance', { timeout: 15_000 }, async (t) => {
  const { fixtureDatabase, viewer, create, grant, open, list, send, versionPath, advance, tick, restart } = await versionFixture(t, { persistent: true });
  const board = await create('Atelier à restaurer');
  const other = await create('Atelier indépendant');
  await grant(board, viewer, 'viewer');
  const writer = await open(board);
  const object = newNote('Point de reprise automatique');
  await commit(writer, { kind: 'create', object });
  advance(1);
  await commit(await open(other), { kind: 'create', object: newNote('Autre version') });

  const sql = fixtureDatabase();
  sql.exec(`CREATE TRIGGER fail_auto_fixture BEFORE INSERT ON board_auto_versions WHEN NEW.board_id = '${board.id}'
    BEGIN SELECT RAISE(ABORT, 'Synthetic automatic version failure'); END;`);
  advance(hour);
  await tick();
  assert.deepEqual(await list(board), []);
  assert.ok(sql.prepare('SELECT retry_at FROM board_version_jobs WHERE board_id = ?').get(board.id).retry_at > initialTime + hour);
  assert.equal((await send(`/api/boards/${board.id}`)).data.revision, 1);
  await tick();
  assert.equal((await list(other)).length, 1);

  sql.exec('DROP TRIGGER fail_auto_fixture;');
  await restart();
  advance(29_999);
  await tick();
  assert.deepEqual(await list(board), []);
  advance(1);
  await tick();
  const [saved] = await list(board);
  assert.equal(saved.revision, 1);
  assert.equal(sql.prepare('SELECT 1 FROM board_version_jobs WHERE board_id = ?').get(board.id), undefined);
  assert.equal((await list(other)).length, 1);

  sql.exec(`CREATE TRIGGER fail_auto_lineage_fixture BEFORE INSERT ON board_auto_version_restores
    BEGIN SELECT RAISE(ABORT, 'Synthetic automatic restore provenance failure'); END;`);
  assert.equal((await send(versionPath(board, saved.id), 'POST', { name: 'Copie qui échoue' })).status, 500);
  assert.equal((await send('/api/boards')).data.boards.length, 2);
  sql.exec('DROP TRIGGER fail_auto_lineage_fixture;');
  const restored = await send(versionPath(board, saved.id), 'POST', { name: 'Copie privée' });
  assert.equal(restored.status, 201);
  const copyPath = `/api/boards/${restored.data.board.id}`;
  assert.deepEqual((await send(copyPath)).data.objects, [object]);
  assert.equal((await send(copyPath, 'GET', undefined, viewer)).status, 404);

  advance(ninetyDays);
  assert.deepEqual(await list(board), []);
  assert.equal((await send(versionPath(board, saved.id))).status, 404);
  assert.equal((await send(versionPath(board, saved.id), 'POST', {})).status, 404);
  await tick();
  await tick();
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM board_auto_versions').get().count, 0);
  const recorded = sql.prepare('SELECT * FROM board_auto_version_restores WHERE board_id = ?').get(restored.data.board.id);
  assert.deepEqual({ ...recorded }, {
    board_id: restored.data.board.id, source_board_id: board.id, source_version_id: saved.id,
    source_revision: saved.revision, source_created_at: saved.createdAt,
  });
  assert.deepEqual((await send(copyPath)).data.objects, [object]);
});

test('rolling automatic quotas evict oldest auto versions only and skip an oversized board', { timeout: 15_000 }, async (t) => {
  const limits = { perBoardCount: 2, perBoardBytes: 1000, totalCount: 3, totalBytes: 470 };
  const { database, create, open, list, send, versionPath, advance, tick } = await versionFixture(t, { persistent: true, limits });
  const board = await create('Tableau principal');
  const other = await create('Tableau secondaire');
  const oversized = await create('Tableau trop volumineux');
  const [writer, second, third] = await Promise.all([open(board), open(other), open(oversized)]);
  const object = newNote('Révision du tableau');
  const otherObject = newNote('Deuxième tableau');
  const named = await send(versionPath(board), 'POST', { name: 'Version manuelle protégée' });
  assert.equal(named.status, 201);
  await commit(writer, { kind: 'create', object });
  advance(hour);
  await tick();
  const first = (await list(board))[0];
  for (const x of [10, 20]) {
    await commit(writer, { kind: 'update', objectId: object.id, patch: { x } });
    advance(hour);
    await tick();
  }
  assert.deepEqual((await list(board)).map(version => version.revision), [3, 2, 0]);
  assert.equal((await send(versionPath(board, first.id))).status, 404);

  await commit(second, { kind: 'create', object: otherObject });
  advance(hour);
  await tick();
  const elsewhere = (await list(other))[0];
  assert.equal(elsewhere.revision, 1);
  await commit(second, { kind: 'update', objectId: otherObject.id, patch: { text: 'g'.repeat(300) } });
  advance(hour);
  await tick();
  assert.deepEqual((await list(other)).map(version => version.revision), [2]);
  assert.equal((await send(versionPath(other, elsewhere.id))).status, 404);
  assert.ok((await list(board)).some(version => version.id === named.data.version.id));

  await commit(third, { kind: 'create', object: newNote('X'.repeat(1000)) });
  advance(hour);
  await tick();
  assert.deepEqual(await list(oversized), []);
  const sql = new DatabaseSync(database.path, { readOnly: true });
  try {
    const storage = sql.prepare('SELECT COUNT(*) AS count, SUM(byte_count) AS bytes FROM board_auto_versions').get();
    assert.ok(storage.count <= limits.totalCount);
    assert.ok(storage.bytes <= limits.totalBytes);
    assert.equal(sql.prepare('SELECT 1 FROM board_version_jobs WHERE board_id = ?').get(oversized.id), undefined);
    assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM board_versions').get().count, 1);
  } finally { sql.close(); }
});

test('per-board bytes and installation count have independent bounds and failed creation keeps previous automatic versions', { timeout: 15_000 }, async (t) => {
  const limits = { perBoardCount: 10, perBoardBytes: 210, totalCount: 2, totalBytes: 2000 };
  const { fixtureDatabase, create, open, list, advance, tick } = await versionFixture(t, { persistent: true, limits });
  const board = await create('Historique du premier');
  const other = await create('Historique du second');
  const third = await create('Historique du troisième');
  const writer = await open(board);
  const object = newNote('Traçabilité');
  await commit(writer, { kind: 'create', object });
  advance(hour);
  await tick();
  const [oldVersion] = await list(board);
  assert.equal(oldVersion.revision, 1);

  const sql = fixtureDatabase();
  sql.exec(`CREATE TRIGGER fail_quota_trim_fixture BEFORE INSERT ON board_auto_versions
    BEGIN SELECT RAISE(ABORT, 'Synthetic insertion after trimming'); END;`);
  await commit(writer, { kind: 'update', objectId: object.id, patch: { x: 50 } });
  advance(hour);
  await tick();
  assert.deepEqual(await list(board), [oldVersion]);
  sql.exec('DROP TRIGGER fail_quota_trim_fixture;');
  advance(30_000);
  await tick();
  assert.deepEqual((await list(board)).map(version => version.revision), [2]);

  for (const next of [other, third]) {
    await commit(await open(next), { kind: 'create', object: newNote('Étape') });
    advance(hour);
    await tick();
  }
  assert.deepEqual(await list(board), []);
  assert.equal((await list(other)).length, 1);
  assert.equal((await list(third)).length, 1);
  assert.equal(sql.prepare('SELECT COUNT(*) AS count FROM board_auto_versions').get().count, limits.totalCount);
});

test('une équipe très active ne prive pas un autre tableau de sa dernière version', { timeout: 15_000 }, async (t) => {
  const limits = { perBoardCount: 10, perBoardBytes: 10_000, totalCount: 3, totalBytes: 10_000 };
  const { create, open, list, advance, tick } = await versionFixture(t, { persistent: true, limits });
  const calm = await create('Tableau calme');
  await commit(await open(calm), { kind: 'create', object: newNote('Seule trace') });
  advance(hour);
  await tick();
  const kept = await list(calm);
  assert.equal(kept.length, 1);
  const busy = await create('Tableau très actif');
  const writer = await open(busy);
  const object = newNote('Travail');
  await commit(writer, { kind: 'create', object });
  for (let x = 10; x <= 50; x += 10) {
    advance(hour);
    await tick();
    await commit(writer, { kind: 'update', objectId: object.id, patch: { x } });
  }
  assert.deepEqual(await list(calm), kept);
  assert.equal((await list(busy)).length, 2, 'le tableau actif remplace ses propres versions');
});

test('la place des versions se règle, et un réglage faux se dit', () => {
  assert.equal(automaticVersionLimits({}).totalBytes, 2048 * 1024 * 1024);
  assert.equal(automaticVersionLimits({ CANEVIF_VERSIONS_MAX_MIB: '512' }).totalBytes, 512 * 1024 * 1024);
  for (const wrong of ['12', '1e9', '-600', 'beaucoup']) assert.throws(() => automaticVersionLimits({ CANEVIF_VERSIONS_MAX_MIB: wrong }), /CANEVIF_VERSIONS_MAX_MIB/u);
});
