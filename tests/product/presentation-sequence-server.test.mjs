import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { presentationFramesInput } from '../../server/presentation-sequence.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const boardPath = id => `/api/boards/${id}`;
const sequencePath = id => `${boardPath(id)}/presentation-sequence`;
const rank = ({ id }, omitted = false) => ({ id, omitted });
const frame = text => ({ id: randomUUID(), type: 'frame', x: 0, y: 20, w: 450, h: 280, text });

async function fixture(t, names = []) {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, ...members] = await Promise.all(['Alice', ...names].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user?.cookie, method, body });
  const make = (objects, presentationSequence) => call(owner, '/api/boards/import', 'POST', {
    name: 'Notes de travail', objects, presentationSequence,
  });
  const list = async () => (await call(owner, '/api/boards')).data.boards.map(board => board.id);
  const grant = (id, user, role) => call(owner, `${boardPath(id)}/share`, 'POST', { email: user.email, role });
  const open = async (id, user = owner) => {
    const socket = connectBoard(app.url, id, user.cookie);
    await socket.open;
    await socket.next(event => event.type === 'snapshot');
    return socket;
  };
  const snapshot = async (id, user = owner) => (await call(user, boardPath(id))).data;
  const read = (id, user = owner) => call(user, sequencePath(id));
  const patch = (id, current, draftScope, frames, user = owner) => call(user, sequencePath(id), 'PATCH', {
    expectedVersion: current.version, draftScope, frames,
  });
  const facilitate = async (id, user, facilitator) => assert.equal((await request(app.url, `${boardPath(id)}/facilitators/${user.id}`, {
    cookie: owner.cookie, method: 'PUT', body: { facilitator }, headers: { 'X-Canevif-Account': owner.id } })).status, 200);
  return { owner, members, call, make, list, grant, facilitate, open, snapshot, read, patch,
    async restart() { await app.close(); app = await startServer(database.path); },
  };
}

async function emit(socket, input) {
  const op = { id: randomUUID(), ...input };
  socket.send({ type: 'op', op });
  return socket.next(event => event.type === 'op' && event.op.id === op.id);
}

test('presentation frame validation bounds lists, IDs, duplicates and the exact portable shape', () => {
  const frames = Array.from({ length: 10_000 }, (_, index) => ({ id: `frame-${index}`, omitted: index % 3 === 0 }));
  assert.deepEqual(presentationFramesInput(frames), frames);
  for (const invalid of [null, {}, [...frames, { id: 'spare', omitted: false }], [frames[0], frames[0]],
    [{ id: 'valide', omitted: 1 }], [{ id: '/zone', omitted: false }], [{ ...frames[0], generation: 0 }],
  ]) assert.throws(() => presentationFramesInput(invalid), { status: 400 });
});

test('current facilitators commit a complete CAS sequence and only the board receives its metadata hint', async t => {
  const intro = frame('Introduction');
  const summary = frame('Synthèse');
  const sticky = { ...frame('Annotation'), type: 'sticky' };
  const f = await fixture(t, ['Claire', 'Elias', 'Lucie']);
  const [editor, reader, outsider] = f.members;
  const { id } = (await f.make([intro, sticky, summary])).data.board;
  assert.equal((await f.grant(id, editor, 'editor')).status, 200);
  assert.equal((await f.grant(id, reader, 'viewer')).status, 200);
  const before = await f.snapshot(id, editor);
  const initial = (await f.read(id, reader)).data.sequence;
  assert.deepEqual(initial.frames, [rank(intro), rank(summary)]);
  assert.match(initial.version, /^[0-9a-f]{64}$/u);
  assert.equal((await f.read(id, outsider)).status, 404);
  assert.equal((await f.call(null, sequencePath(id))).status, 401);
  assert.equal((await f.patch(id, initial, before.draftScope, initial.frames, reader)).status, 403);
  assert.equal((await f.patch(id, initial, 'wrong-scope', initial.frames, editor)).data.code, 'write_scope_changed');
  // Un éditeur sans le rôle lit l’ordre, et ne peut ni le changer ni écarter une zone de la prochaine présentation.
  const reserved = async () => {
    const { status, data } = await f.patch(id, (await f.read(id)).data.sequence, before.draftScope, [rank(intro, true), rank(summary, true)], editor);
    assert.deepEqual([status, data.code], [403, 'presentation_sequence_facilitator_required']);
  };
  await reserved();
  await f.facilitate(id, editor, true);
  const designated = await f.snapshot(id, editor);

  const author = await f.open(id, editor);
  const observer = await f.open(id, reader);
  const other = await f.open((await f.make([intro, summary])).data.board.id);
  const hints = [];
  const unrelated = [];
  for (const [connection, observed] of [[observer, hints], [other, unrelated]]) {
    connection.socket.on('message', raw => {
      const data = JSON.parse(raw);
      if (data.type === 'presentation-sequence-changed') observed.push(data);
    });
  }
  for (const invalid of [[rank(summary)], [rank(sticky), rank(intro)], [rank(intro), rank(intro, true)]]) {
    assert.equal((await f.patch(id, initial, before.draftScope, invalid, editor)).status, 400);
  }
  assert.deepEqual((await f.read(id, reader)).data.sequence, initial);

  const tasks = [[rank(summary), rank(intro, true)], [rank(intro), rank(summary, true)]];
  const results = await Promise.all(tasks.map(frames => f.patch(id, initial, before.draftScope, frames, editor)));
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const current = results.find(result => result.status === 200).data.sequence;
  assert.notEqual(current.version, initial.version);
  assert.deepEqual(current.frames, tasks[results.findIndex(result => result.status === 200)]);
  assert.equal(results.find(result => result.status === 409).data.code, 'presentation_sequence_changed');
  assert.deepEqual(await observer.next(event => event.type === 'presentation-sequence-changed'), { type: 'presentation-sequence-changed' });
  assert.deepEqual((await f.read(id, reader)).data.sequence, current);
  assert.deepEqual(await f.snapshot(id, editor), designated);
  assert.deepEqual((await f.call(f.owner, `${boardPath(id)}/history`)).data.history, []);

  await emit(author, { kind: 'update', objectId: intro.id, patch: { x: 24, text: 'Introduction déplacée' } });
  await emit(author, { kind: 'update', objectId: sticky.id, patch: { x: 111 } });
  assert.deepEqual((await f.read(id)).data.sequence, current);
  assert.deepEqual((await f.patch(id, current, before.draftScope, current.frames, editor)).data.sequence, current);
  for (const socket of [author, other]) socket.send({ type: 'presence', x: 61, y: 78, active: true });
  await Promise.all([observer, other].map(socket => socket.next(event => event.type === 'presence' && event.peers.some(peer => peer.x === 61))));
  assert.deepEqual(hints, [{ type: 'presentation-sequence-changed' }]);
  assert.deepEqual(unrelated, []);
  await f.facilitate(id, editor, false);
  await reserved();
  assert.deepEqual((await f.read(id)).data.sequence, current);
});

test('new and recovered frame generations append visibly, and persisted ranked frames survive restart', async t => {
  const first = frame('Zone masquée');
  const second = frame('Zone à présenter');
  const newest = frame('Zone ajoutée');
  const f = await fixture(t);
  const { id } = (await f.make([first, second])).data.board;
  const { draftScope } = await f.snapshot(id);
  const initial = (await f.read(id)).data.sequence;
  const customized = (await f.patch(id, initial, draftScope, [rank(second), rank(first, true)])).data.sequence;
  await f.restart();
  assert.deepEqual((await f.read(id)).data.sequence, customized);
  const author = await f.open(id);
  await emit(author, { kind: 'create', object: newest });
  const added = (await f.read(id)).data.sequence;
  assert.deepEqual(added.frames, [rank(second), rank(first, true), rank(newest)]);
  assert.notEqual(added.version, customized.version);
  assert.equal((await f.patch(id, customized, draftScope, customized.frames)).data.code, 'presentation_sequence_changed');

  const removed = await emit(author, { kind: 'delete', objectId: first.id });
  assert.deepEqual((await f.read(id)).data.sequence.frames, [rank(second), rank(newest)]);
  const recovered = await f.call(f.owner, `${boardPath(id)}/history/${removed.revision}`, 'POST', { draftScope, operationId: randomUUID() });
  assert.equal(recovered.status, 200);
  const current = (await f.read(id)).data.sequence;
  assert.deepEqual(current.frames, [rank(second), rank(newest), rank(first)]);
  assert.notEqual(current.version, added.version);
  const omitted = (await f.patch(id, current, draftScope, current.frames.map(entry => ({ ...entry, omitted: true })))).data.sequence;
  assert.ok(omitted.frames.every(entry => entry.omitted));
  const copied = (await f.call(f.owner, `${boardPath(id)}/duplicate`, 'POST')).data.board;
  assert.deepEqual((await f.read(copied.id)).data.sequence.frames, omitted.frames);
});

test('portable JSON, duplication and board archive recovery preserve sequence while historical copies use their frame order', async t => {
  const first = frame('Première zone');
  const second = frame('Seconde zone');
  const f = await fixture(t);
  const objects = [first, second];
  const custom = [rank(second, true), rank(first)];
  const imported = await f.make(objects, custom);
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = boardPath(id);
  const sequence = (await f.read(id)).data.sequence;
  assert.deepEqual(sequence.frames, custom);
  const beforeImport = await f.list();
  for (const frames of [[rank(first)], [rank(first), { id: randomUUID(), omitted: false }]]) {
    assert.equal((await f.make(objects, frames)).status, 400);
  }
  assert.deepEqual(await f.list(), beforeImport);

  const copied = (await f.call(f.owner, `${path}/duplicate`, 'POST')).data.board;
  const copySequence = (await f.read(copied.id)).data.sequence;
  assert.deepEqual(copySequence.frames, custom);
  assert.notEqual(copySequence.version, sequence.version);
  const { version } = (await f.call(f.owner, `${path}/versions`, 'POST', { name: 'État historique' })).data;
  const historical = (await f.call(f.owner, `${path}/versions/${version.id}`, 'POST')).data.board;
  assert.deepEqual((await f.read(historical.id)).data.sequence.frames, [rank(first), rank(second)]);

  const { draftScope } = await f.snapshot(id);
  assert.equal((await f.call(f.owner, path, 'DELETE')).status, 200);
  assert.equal((await f.read(id)).status, 404);
  assert.equal((await f.call(f.owner, `${path}/restore`, 'POST')).status, 200);
  assert.deepEqual((await f.read(id)).data.sequence, sequence);
  assert.equal((await f.patch(id, sequence, draftScope, custom)).data.code, 'write_scope_changed');
});
