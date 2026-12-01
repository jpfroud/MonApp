import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { atomicUpdateMessageLimit, atomicUpdateOperations, operationInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const textConflict = 'Le texte d’un objet a changé. Actualisez la recherche avant de réessayer.';
const object = (id, fields = {}) => ({ id, type: 'sticky', x: 0, y: 40, w: 160, h: 80, ...fields });
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const compare = (objectId, expectedText, text) => ({ ...update(objectId, { text }), expectedText });
const batchOf = operations => ({ type: 'op-batch', id: randomUUID(), operations });

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  const sockets = [];
  let app = await startServer(database.path);
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const [owner, editor, viewer] = await Promise.all(['Aline', 'Sami', 'Lou'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const created = await call(owner, '/api/boards/import', 'POST', { name: 'Travail collectif', objects });
  assert.equal(created.status, 201);
  const id = created.data.board.id;
  const path = `/api/boards/${id}`;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(user = owner) {
    const socket = connectBoard(app.url, id, user.cookie);
    sockets.push(socket);
    await socket.open;
    await socket.next(message => message.type === 'snapshot');
    return socket;
  }
  return {
    database, owner, editor, viewer, open, call,
    snapshot: async () => (await call(viewer, path)).data,
    async restart() {
      await Promise.all(sockets.map(socket => socket.close()));
      await app.close();
      app = await startServer(database.path);
    },
  };
}

const sendOp = (socket, op) => socket.send({ type: 'op', op });
const commit = (socket, op) => socket.next(message => message.type === 'op' && message.op.id === op.id);
const rejectOp = (socket, op) => socket.next(message => message.type === 'error' && message.opId === op.id);
const rejectBatch = (socket, batch) => socket.next(message => message.type === 'batch-error' && message.id === batch.id);

test('text preconditions are optional, typed and restricted to compatible atomic updates', () => {
  const layout = update('a', { x: 20 });
  const absent = compare('a', null, 'Créé');
  const empty = compare('b', '', 'Complété');
  assert.deepEqual(operationInput(layout), layout);
  assert.deepEqual(operationInput(absent), absent);
  assert.deepEqual(operationInput({ ...empty, patch: { x: 40, text: 'Complété' } }), { ...empty, patch: { x: 40, text: 'Complété' } });
  assert.deepEqual(atomicUpdateOperations([layout]), [layout]);
  assert.deepEqual(atomicUpdateOperations([absent, empty]), [absent, empty]);
  for (const input of [
    { ...layout, expectedText: null }, { ...empty, expectedText: 42 }, { ...empty, expectedText: 'x'.repeat(8193) },
    { ...empty, patch: { text: null } }, { id: 'delete', kind: 'delete', objectId: 'a', expectedText: null },
    { id: 'create', kind: 'create', object: object('a'), expectedText: null },
  ]) assert.throws(() => operationInput(input), { code: 'invalid_request' });
  for (const input of [
    [layout, empty], [empty, layout], [absent, compare('a', 'Créé', 'Modifié')], [update('a', { text: 'Sans garde' })],
    [{ ...empty, patch: { x: 40, text: 'Complété' } }], [empty, { ...absent, id: empty.id }], Array(201).fill(layout),
  ]) assert.throws(() => atomicUpdateOperations(input), { code: 'invalid_request' });
});

test('single text comparisons distinguish absence and empty text, preserve locks, and replay conflicts durably', { timeout: 15_000 }, async (t) => {
  const source = 'Texte importé à ne pas conserver dans la condition';
  const { database, owner, editor, viewer, open, snapshot, restart } = await fixture(t, [
    object('absent'), object('empty', { text: '' }), object('imported', { text: source }), object('locked', { text: 'Verrouillé', locked: true }),
  ]);
  const [host, writer, observer] = await Promise.all([open(owner), open(editor), open(viewer)]);
  const old = compare('empty', null, 'À refuser');
  sendOp(writer, old);
  const conflict = await rejectOp(writer, old);
  assert.equal(conflict.code, 'text_changed');
  assert.equal(conflict.message, textConflict);
  const viewerWrite = compare('absent', null, 'Sans droit');
  sendOp(observer, viewerWrite);
  assert.equal((await rejectOp(observer, viewerWrite)).code, 'forbidden');
  const locked = compare('locked', 'Verrouillé', 'À refuser');
  sendOp(host, locked);
  assert.equal((await rejectOp(host, locked)).code, 'object_locked');
  assert.equal((await snapshot()).revision, 0);

  const absent = compare('absent', null, 'Texte ajouté');
  const empty = compare('empty', '', 'Texte complété');
  const mixed = { ...compare('imported', source, 'Nouveau texte'), patch: { text: 'Nouveau texte', x: 70 } };
  for (const op of [absent, empty, mixed]) {
    sendOp(writer, op);
    const event = await commit(observer, op);
    assert.equal(Object.hasOwn(event.op, 'expectedText'), false);
    assert.deepEqual(event.op.patch, op.patch);
  }
  let now = await snapshot();
  assert.equal(now.revision, 3);
  assert.deepEqual(now.objects.find(item => item.id === 'imported'), object('imported', { x: 70, text: 'Nouveau texte' }));
  const sql = new DatabaseSync(database.path, { readOnly: true });
  try {
    const payload = sql.prepare('SELECT payload FROM board_operations WHERE operation_id = ?').get(mixed.id).payload;
    assert.doesNotMatch(payload, /Texte importé à ne pas conserver/);
    assert.match(JSON.parse(payload).expectedTextHash, /^[a-f0-9]{64}$/u);
  } finally { sql.close(); }

  await restart();
  const reopened = await open(editor);
  sendOp(reopened, { ...old, expectedText: 'Texte complété' });
  assert.deepEqual(await rejectOp(reopened, old), conflict);
  sendOp(reopened, mixed);
  assert.equal((await reopened.next(message => message.type === 'ack' && message.opId === mixed.id)).revision, 3);
  sendOp(reopened, { ...mixed, expectedText: 'Nouveau texte' });
  assert.equal((await rejectOp(reopened, mixed)).code, 'operation_id_conflict');
  now = await snapshot();
  assert.equal(now.revision, 3);
  assert.equal(now.objects.find(item => item.id === 'empty').text, 'Texte complété');
});

test('grouped replacement rolls back all object and search changes on conflict and preserves successful replay', { timeout: 15_000 }, async (t) => {
  const { owner, editor, viewer, open, snapshot, restart, call } = await fixture(t, [object('a', { text: 'Quartz' }), object('b', { text: 'Grenat' })]);
  const [host, writer, observer] = await Promise.all([open(owner), open(editor), open(viewer)]);
  const changed = update('b', { text: 'Amarante' });
  sendOp(host, changed);
  assert.equal((await commit(observer, changed)).revision, 1);

  const stale = batchOf([compare('a', 'Quartz', 'AigueMarine'), compare('b', 'Grenat', 'Topaze')]);
  writer.send(stale);
  const failed = await rejectBatch(writer, stale);
  assert.equal(failed.code, 'text_changed');
  assert.equal(failed.message, textConflict);
  assert.equal((await snapshot()).revision, 1);
  assert.deepEqual((await snapshot()).objects.map(item => item.text), ['Quartz', 'Amarante']);
  assert.deepEqual((await call(viewer, '/api/search', 'POST', { query: 'AigueMarine' })).data.results, []);
  assert.equal((await call(viewer, '/api/search', 'POST', { query: 'Quartz' })).data.results[0].sourceId, 'a');

  const huge = batchOf(Array.from({ length: 9 }, (_, index) => compare(`object-${index}`, 'é'.repeat(8192), 'Petit')));
  assert.ok(Buffer.byteLength(JSON.stringify(huge)) > atomicUpdateMessageLimit);
  writer.send(huge);
  assert.equal((await rejectBatch(writer, huge)).code, 'invalid_request');
  observer.send(batchOf([compare('a', 'Quartz', 'Sans droit')]));
  assert.equal((await observer.next(message => message.type === 'batch-error')).code, 'forbidden');

  const reset = update('b', { text: 'Grenat' });
  sendOp(host, reset);
  assert.equal((await commit(observer, reset)).revision, 2);
  await restart();
  const actor = await open(editor);
  const listener = await open(viewer);
  actor.send(stale);
  assert.deepEqual(await rejectBatch(actor, stale), failed);
  for (const op of stale.operations) {
    sendOp(actor, op);
    assert.equal((await rejectOp(actor, op)).code, 'text_changed');
  }
  assert.equal((await snapshot()).revision, 2);

  const fresh = batchOf([compare('a', 'Quartz', 'AigueMarine'), compare('b', 'Grenat', 'Topaze')]);
  const published = [];
  listener.socket.on('message', raw => {
    const frame = JSON.parse(raw.toString());
    if (frame.type === 'ops') published.push(frame);
  });
  actor.send(fresh);
  for (const op of fresh.operations) await commit(listener, op);
  assert.deepEqual(published.map(packet => packet.operations.map(({ revision }) => revision)), [[3, 4]]);
  assert.ok(published[0].operations.every(({ op }) => !Object.hasOwn(op, 'expectedText')));
  assert.deepEqual((await snapshot()).objects.map(item => item.text), ['AigueMarine', 'Topaze']);
  assert.equal((await call(viewer, '/api/search', 'POST', { query: 'Topaze' })).data.results[0].sourceId, 'b');
  actor.send(fresh);
  for (const [index, op] of fresh.operations.entries()) {
    assert.equal((await actor.next(message => message.type === 'ack' && message.opId === op.id)).revision, index + 3);
  }
  assert.equal((await snapshot()).revision, 4);
  assert.equal(published.length, 1);
});
