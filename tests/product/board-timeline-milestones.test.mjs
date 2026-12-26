import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { request as streamRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createCanevifServer } from '../../server/index.mjs';
import { account, connectBoard, request, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const milestonePath = id => `${boardPath(id)}/timeline-milestones`;
const empty = { version: 0, milestones: [] };
const milestone = (fields = {}) => ({ id: randomUUID(), date: '2024-02-29', title: 'Jalon', color: 'teal', ...fields });

function result(reply, status, code) {
  assert.equal(reply.status, status, reply.data?.code);
  if (code) assert.equal(reply.data.code, code);
  return reply.data;
}

function headers(actor, pin = actor?.id, hasBody = false) {
  return { ...(actor && { Cookie: actor.cookie }), ...(pin && { 'X-Canevif-Account': pin }),
    ...(hasBody && { 'Content-Type': 'application/json' }) };
}

async function fixture(t, names = []) {
  const database = await temporaryDatabase();
  let app;
  const sockets = new Set();
  async function start() {
    const created = createCanevifServer({ dbPath: database.path, authRateLimit: false, secureCookies: false });
    created.server.listen(0, '127.0.0.1');
    await once(created.server, 'listening');
    app = { ...created, url: `http://127.0.0.1:${created.server.address().port}` };
  }
  async function stop() {
    for (const socket of sockets) await socket.close();
    sockets.clear();
    await app?.close();
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  await start();
  const [owner, ...actors] = await Promise.all(['Kai Propriétaire', ...names].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor?.cookie, method, body });
  const create = async (name, objects = []) => result(await call(owner, '/api/boards/import', 'POST', { name, objects }), 201).board.id;
  const snapshot = async (id, actor = owner) => result(await call(actor, boardPath(id)), 200);
  const grant = (id, actor, role) => call(owner, `${boardPath(id)}/share`, 'POST', { email: actor.email, role });
  const revoke = (id, actor) => call(owner, `${boardPath(id)}/share?email=${encodeURIComponent(actor.email)}`, 'DELETE');

  async function api(id, actor, method, body, pin) {
    const response = await fetch(app.url + milestonePath(id), { method, headers: headers(actor, pin, body !== undefined),
      body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    return { status: response.status, data: await response.json() };
  }
  const read = (id, actor = owner, pin) => api(id, actor, 'GET', undefined, pin);
  const put = (id, actor, draftScope, expectedVersion, milestones, pin) => api(id, actor, 'PUT', { expectedVersion, draftScope, milestones }, pin);

  async function watch(id, actor = owner) {
    const live = connectBoard(app.url, id, actor.cookie);
    sockets.add(live);
    const hints = [];
    live.socket.on('message', raw => {
      const payload = JSON.parse(raw.toString());
      if (payload.type === 'timeline-milestones-changed') hints.push(payload);
    });
    await live.open;
    await live.next(event => event.type === 'snapshot');
    return { hints, async sync() {
      const marker = Buffer.from(randomUUID());
      const received = once(live.socket, 'pong', { signal: AbortSignal.timeout(4000) });
      live.socket.ping(marker);
      assert.deepEqual((await received)[0], marker);
    } };
  }

  return { owner, actors, call, create, snapshot, grant, revoke, read, put, watch, databasePath: database.path, runtime: () => app,
    async restart() { await stop(); await start(); } };
}

test('milestone writes are account-pinned, bounded, canonical and change only their board metadata version', { timeout: 20_000 }, async t => {
  const f = await fixture(t, ['Lou Édition', 'Noa Lecture', 'Éli Sans accès']);
  const [editor, reader, outsider] = f.actors;
  const id = await f.create('Jalons partagés');
  const unrelatedId = await f.create('Tableau témoin');
  result(await f.grant(id, editor, 'editor'), 200);
  result(await f.grant(id, reader, 'viewer'), 200);
  const { draftScope } = await f.snapshot(id, editor);
  const otherScope = (await f.snapshot(id)).draftScope;
  const [watcher, unrelated] = await Promise.all([f.watch(id, reader), f.watch(unrelatedId)]);

  assert.deepEqual(result(await f.read(id, reader), 200), empty);
  result(await f.read(id, null), 401, 'unauthorized');
  result(await f.read(id, outsider), 404, 'board_not_found');
  result(await f.read(id, editor, null), 403, 'timeline_milestones_account_changed');
  result(await f.read(id, editor, reader.id), 403, 'timeline_milestones_account_changed');
  result(await f.put(id, editor, draftScope, 0, [], null), 403, 'timeline_milestones_account_changed');
  result(await f.put(id, editor, draftScope, 0, [], reader.id), 403, 'timeline_milestones_account_changed');
  result(await f.put(id, outsider, draftScope, 0, []), 404, 'board_not_found');
  result(await f.put(id, reader, draftScope, 0, []), 403, 'forbidden');
  result(await f.put(id, editor, otherScope, 0, []), 403, 'write_scope_changed');
  assert.deepEqual(result(await f.put(id, editor, draftScope, 0, []), 200), empty);

  const [firstId, secondId] = [randomUUID(), randomUUID()].sort();
  const earliest = milestone({ date: '0001-01-01' });
  const latest = milestone({ date: '9999-12-31', title: '🌿'.repeat(60) });
  const first = milestone({ id: firstId, title: '  Cafe\u0301  ' });
  const second = milestone({ id: secondId, title: 'Bilan', color: 'neutral' });
  const fillers = Array.from({ length: 46 }, () => milestone({ date: '2024-03-31', color: 'violet' }));
  const full = [latest, second, ...fillers, first, earliest];
  for (const invalid of [
    [...full, milestone()], [first, { ...second, id: first.id }], [milestone({ id: 'invalid' })], [milestone({ date: '2025-02-29' })],
    [milestone({ date: '0000-01-01' })], [milestone({ date: '2024-02-29T00:00:00Z' })], [milestone({ title: ' \u200b ' })],
    [milestone({ title: 'Deux\u2028lignes' })], [milestone({ title: '🌿'.repeat(61) })], [milestone({ color: '#349988' })],
    [milestone({ title: 'Jalon', extra: true })],
  ]) result(await f.put(id, editor, draftScope, 0, invalid), 400, 'invalid_request');

  const alternative = full.map(item => item.id === firstId ? { ...item, color: 'amber' } : item);
  const replies = await Promise.all([f.put(id, editor, draftScope, 0, full), f.put(id, f.owner, otherScope, 0, alternative)]);
  assert.deepEqual(replies.map(reply => reply.status).sort(), [200, 409]);
  result(replies.find(reply => reply.status === 409), 409, 'timeline_milestones_changed');
  const actual = result(replies.find(reply => reply.status === 200), 200);
  assert.equal(actual.version, 1);
  assert.equal(actual.milestones.length, 50);
  assert.deepEqual(actual.milestones[0], earliest);
  assert.deepEqual(actual.milestones.at(-1), latest);
  const accent = { ...first, title: 'Café', color: replies[0].status === 200 ? 'teal' : 'amber' };
  assert.deepEqual(actual.milestones.filter(item => item.date === first.date), [accent, second]);
  assert.deepEqual(actual.milestones.map(item => `${item.date}/${item.id}`), actual.milestones.map(item => `${item.date}/${item.id}`).sort());
  assert.deepEqual(result(await f.read(id, reader), 200), actual);
  const replay = (replies[0].status === 200 ? full : alternative).toReversed();
  assert.deepEqual(result(await f.put(id, editor, draftScope, 0, replay), 200), actual);

  const cleared = { version: 2, milestones: [] };
  assert.deepEqual(result(await f.put(id, editor, draftScope, 1, []), 200), cleared);
  assert.deepEqual(result(await f.put(id, editor, draftScope, 1, []), 200), cleared);
  result(await f.put(id, editor, draftScope, 0, [first]), 409, 'timeline_milestones_changed');
  assert.deepEqual(result(await f.read(id, reader), 200), cleared);
  await Promise.all([watcher.sync(), unrelated.sync()]);
  assert.deepEqual(watcher.hints, [1, 2].map(version => ({ type: 'timeline-milestones-changed', version })));
  assert.deepEqual(unrelated.hints, []);
  const snapshot = await f.snapshot(id);
  assert.equal(snapshot.revision, 0);
  assert.deepEqual(snapshot.objects, []);
  assert.deepEqual(result(await f.call(f.owner, `${boardPath(id)}/history`), 200).history, []);
});

test('milestones persist across restart, current duplication and same-board archive restoration', { timeout: 20_000 }, async t => {
  const f = await fixture(t, ['Léa Lecture']);
  const [reader] = f.actors;
  const { owner } = f;
  const sticky = { id: randomUUID(), type: 'sticky', x: 5, y: 8, w: 110, h: 80, text: 'Contenu historique' };
  const id = await f.create('Versions et jalons', [sticky]);
  const path = boardPath(id);
  result(await f.grant(id, reader, 'viewer'), 200);
  const { draftScope } = await f.snapshot(id);
  const first = milestone({ title: 'Planifier' });
  result(await f.put(id, owner, draftScope, 0, [first]), 200);
  const legacyVersionId = randomUUID();
  const legacyObjects = JSON.stringify([sticky]);
  const database = new DatabaseSync(f.databasePath);
  try {
    const legacy = database.prepare(`INSERT INTO board_versions
      (id, board_id, created_by, name, revision, created_at, thumbnail_color, object_count, byte_count, snapshot)
      SELECT ?, id, owner_id, 'Avant la capture des jalons', revision, ?, thumbnail_color, 1, ?, ? FROM boards WHERE id = ?`)
      .run(legacyVersionId, new Date().toISOString(), Buffer.byteLength(legacyObjects), legacyObjects, id);
    assert.equal(legacy.changes, 1);
  } finally { database.close(); }
  const last = { ...first, title: 'Publier', color: 'blue' };
  const state = { version: 2, milestones: [last] };
  assert.deepEqual(result(await f.put(id, owner, draftScope, 1, [last]), 200), state);
  await f.restart();
  assert.deepEqual(result(await f.read(id, reader), 200), state);

  const { board: copy } = result(await f.call(owner, `${path}/duplicate`, 'POST'), 201);
  assert.deepEqual(result(await f.read(copy.id), 200), { version: 1, milestones: [last] });
  result(await f.read(copy.id, reader), 404, 'board_not_found');
  const copyScope = (await f.snapshot(copy.id)).draftScope;
  assert.deepEqual(result(await f.put(copy.id, owner, copyScope, 1, []), 200), { version: 2, milestones: [] });
  assert.deepEqual(result(await f.read(id), 200), state);

  // Historical versions still capture the canvas, while a current duplicate includes its milestone manifest.
  const preview = result(await f.call(owner, `${path}/versions/${legacyVersionId}`), 200);
  assert.deepEqual(preview.objects, [sticky]);
  assert.equal(Object.hasOwn(preview, 'timelineMilestones'), false);
  const { board: historical } = result(await f.call(owner, `${path}/versions/${legacyVersionId}`, 'POST'), 201);
  assert.deepEqual(result(await f.read(historical.id), 200), empty);

  result(await f.call(owner, `${path}/archive`, 'POST'), 200);
  result(await f.read(id), 404, 'board_not_found');
  assert.equal(result(await f.call(owner, `${path}/restore`, 'POST'), 200).board.id, id);
  assert.deepEqual(result(await f.read(id), 200), state);
  result(await f.read(id, reader), 404, 'board_not_found');
  result(await f.put(id, owner, draftScope, 2, [last]), 403, 'write_scope_changed');
});

async function interruptedWrite(f, id, actor, scope, afterRead) {
  const { server, url } = f.runtime();
  const path = milestonePath(id);
  const body = Buffer.from(JSON.stringify({ expectedVersion: 0, draftScope: scope, milestones: [milestone()] }));
  const readStarted = Promise.withResolvers();
  const finished = Promise.withResolvers();
  function observe(incoming) {
    if (incoming.method !== 'PUT' || incoming.url !== path) return;
    server.off('request', observe);
    const iterator = incoming.iterator.bind(incoming);
    incoming.iterator = async function* (options) {
      for await (const part of iterator(options)) {
        readStarted.resolve();
        yield part;
      }
    };
  }
  server.prependListener('request', observe);
  const pending = streamRequest(url + path, { method: 'PUT', agent: false, signal: AbortSignal.timeout(6000),
    headers: { ...headers(actor, actor.id, true), 'Content-Length': String(body.length) } }, response => {
    const chunks = [];
    response.on('data', chunk => chunks.push(chunk));
    response.on('error', finished.reject);
    response.on('end', () => {
      try { finished.resolve({ status: response.statusCode, data: JSON.parse(Buffer.concat(chunks).toString('utf8')) }); }
      catch (error) { finished.reject(error); }
    });
  });
  pending.on('error', finished.reject);
  try {
    pending.write(body.subarray(0, 16));
    await Promise.race([readStarted.promise, finished.promise.then(reply => {
      assert.fail(`Modification terminée avant la lecture complète (${reply.status}).`);
    })]);
    await afterRead();
    pending.end(body.subarray(16));
    return await finished.promise;
  } finally {
    server.off('request', observe);
    pending.destroy();
  }
}

test('revoking the editing scope or session during a milestone PUT prevents its commit', { timeout: 20_000 }, async t => {
  const f = await fixture(t, ['Ari Édition']);
  const [editor] = f.actors;
  const id = await f.create('Édition révoquée');
  result(await f.grant(id, editor, 'editor'), 200);
  const originalScope = (await f.snapshot(id, editor)).draftScope;
  const watcher = await f.watch(id);
  const renewed = await interruptedWrite(f, id, editor, originalScope, async () => {
    result(await f.revoke(id, editor), 200);
    result(await f.grant(id, editor, 'editor'), 200);
    assert.notEqual((await f.snapshot(id, editor)).draftScope, originalScope);
  });
  result(renewed, 403, 'write_scope_changed');
  const currentScope = (await f.snapshot(id, editor)).draftScope;
  const revoked = await interruptedWrite(f, id, editor, currentScope, async () => {
    result(await f.call(editor, '/api/auth/logout', 'POST'), 200);
  });
  result(revoked, 401, 'unauthorized');
  assert.deepEqual(result(await f.read(id), 200), empty);
  await watcher.sync();
  assert.deepEqual(watcher.hints, []);
});
