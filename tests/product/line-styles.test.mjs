import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { atomicUpdateOperations, boardObjectInput, operationInput } from '../../server/validation.mjs';
import { copyObjects, readSelection, writeSelection } from '../../src/clipboard.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const line = { id: 'trait', type: 'line', x: 20, y: 30, w: 180, h: 100 };
const first = { id: 'depart', type: 'rect', x: 5, y: 7, w: 100, h: 80 };
const second = { id: 'arrivee', type: 'sticky', x: 360, y: 231, w: 100, h: 80 };
const style = { lineRoute: 'curve', linePattern: 'dashed', lineStartArrow: 'arrow', lineEndArrow: 'none' };
const connector = { ...line, id: 'lien', type: 'connector', fromId: first.id, toId: second.id, ...style };
const invalid = { code: 'invalid_request' };
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });

test('line styles use strict optional enums and survive portable clipboard selection and endpoint remapping', () => {
  for (const type of ['line', 'arrow', 'connector']) {
    const legacy = { ...line, type };
    assert.deepEqual(boardObjectInput(legacy), legacy);
    assert.deepEqual(boardObjectInput({ ...legacy, ...style }), { ...legacy, ...style });
  }
  for (const [field, value] of Object.entries(style)) {
    for (const unknown of [null, undefined, '', `${value} `, true]) {
      assert.throws(() => boardObjectInput({ ...line, [field]: unknown }), invalid);
      assert.throws(() => operationInput(update(line.id, { [field]: unknown })), invalid);
    }
    for (const type of ['sticky', 'rect', 'ellipse', 'text', 'pen', 'image', 'card', 'table']) {
      assert.throws(() => boardObjectInput({ ...line, type, [field]: value }), invalid);
    }
    if (field !== 'linePattern') {
      assert.throws(() => boardObjectInput({ ...line, type: 'frame', [field]: value }), invalid);
    }
    assert.throws(() => atomicUpdateOperations([update(line.id, { x: 100, [field]: value })]), invalid);
  }
  const frame = { ...line, type: 'frame', linePattern: 'dashed' };
  assert.deepEqual(boardObjectInput(frame), frame);
  assert.deepEqual(operationInput(update(line.id, { lineRoute: 'elbow', linePattern: 'dotted', lineEndArrow: 'arrow' })).patch,
    { lineRoute: 'elbow', linePattern: 'dotted', lineEndArrow: 'arrow' });

  const selection = [first, second, connector, line];
  const fields = new Map();
  const transfer = { setData: (key, value) => fields.set(key, value), getData: (key) => fields.get(key) ?? '' };
  writeSelection(transfer, selection);
  assert.deepEqual(readSelection(transfer, ''), selection);
  const [start, end, connection, legacy] = copyObjects(selection);
  assert.notEqual(start.id, first.id);
  assert.equal(connection.fromId, start.id);
  assert.equal(connection.toId, end.id);
  for (const [field, value] of Object.entries(style)) {
    assert.equal(connection[field], value);
    assert.ok(!Object.hasOwn(legacy, field));
  }
});

test('line styles respect live roles, object locks and ordinary operation limits, then survive board reuse and restart', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const [owner, editor, viewer, commenter] = await Promise.all(['Aline', 'Iman', 'Maud', 'Léo'].map(name => account(app.url, name)));
  const call = (member, path, method = 'GET', body) => request(app.url, path, { cookie: member.cookie, method, body });
  const importBoard = objects => call(owner, '/api/boards/import', 'POST', { name: 'Parcours tracés', objects });
  assert.equal((await importBoard([line, { ...first, lineRoute: 'curve' }])).status, 400);
  assert.deepEqual((await call(owner, '/api/boards')).data.boards, []);

  const objects = [first, second, line, connector];
  const created = await importBoard(objects);
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer'], [commenter, 'commenter']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(member) {
    const socket = connectBoard(app.url, boardId, member.cookie);
    sockets.push(socket);
    await socket.open;
    assert.deepEqual((await socket.next(message => message.type === 'snapshot')).objects, objects);
    return socket;
  }
  const [host, writer, observer, reviewer] = await Promise.all([open(owner), open(editor), open(viewer), open(commenter)]);
  const emit = (socket, op) => socket.send({ type: 'op', op });
  const accepted = op => observer.next(message => message.type === 'op' && message.op.id === op.id);
  const refused = (socket, op) => socket.next(message => message.type === 'error' && message.opId === op.id);

  for (const reader of [observer, reviewer]) {
    const denied = update(connector.id, { lineRoute: 'elbow' });
    emit(reader, denied);
    assert.equal((await refused(reader, denied)).code, 'forbidden');
  }
  const route = update(connector.id, { lineRoute: 'elbow', lineEndArrow: 'arrow' });
  const pattern = update(connector.id, { linePattern: 'dotted', lineStartArrow: 'none' });
  emit(host, route);
  emit(writer, pattern);
  const confirmed = await Promise.all([accepted(route), accepted(pattern)]);
  assert.deepEqual(confirmed.map(({ revision }) => revision).sort(), [1, 2]);
  assert.deepEqual(confirmed.map(({ op }) => op.patch), [route.patch, pattern.patch]);
  const styled = { ...connector, ...route.patch, ...pattern.patch };

  for (const patch of [{ linePattern: 'solid' }, { lineRoute: null }]) {
    const denied = update(patch.linePattern ? first.id : connector.id, { x: 540, ...patch });
    emit(writer, denied);
    assert.equal((await refused(writer, denied)).code, 'invalid_request');
  }
  writer.send({ type: 'op-batch', id: 'style-lot', operations: [update(first.id, { x: 88 }), update(connector.id, { lineRoute: 'straight' })] });
  assert.equal((await writer.next(message => message.type === 'batch-error' && message.id === 'style-lot')).code, 'invalid_request');
  const beforeLock = (await call(viewer, path)).data;
  assert.equal(beforeLock.revision, 2);
  assert.deepEqual(beforeLock.objects, [first, second, line, styled]);

  const lock = update(connector.id, { locked: true });
  emit(host, lock);
  await accepted(lock);
  for (const actor of [host, writer]) {
    const denied = update(connector.id, { locked: false, lineRoute: 'straight' });
    emit(actor, denied);
    assert.equal((await refused(actor, denied)).code, 'object_locked');
  }
  const unlock = update(connector.id, { locked: false });
  emit(host, unlock);
  await accepted(unlock);
  const defaults = update(line.id, { lineRoute: 'straight', linePattern: 'solid', lineStartArrow: 'none', lineEndArrow: 'none' });
  emit(writer, defaults);
  await accepted(defaults);

  const expectedObjects = [first, second, { ...line, ...defaults.patch }, { ...styled, locked: false }];
  const portable = (await call(viewer, path)).data;
  assert.equal(portable.revision, 5);
  assert.deepEqual(portable.objects, expectedObjects);
  const version = await call(owner, `${path}/versions`, 'POST', { name: 'Styles validés' });
  assert.equal(version.status, 201);
  const restored = await call(owner, `${path}/versions/${version.data.version.id}`, 'POST', { name: 'Copie des styles' });
  const duplicate = await call(owner, `${path}/duplicate`, 'POST', {});
  const importedAgain = await importBoard(JSON.parse(JSON.stringify(portable.objects)));
  for (const copy of [restored, duplicate, importedAgain]) {
    assert.equal(copy.status, 201);
    assert.deepEqual((await call(owner, `/api/boards/${copy.data.board.id}`)).data.objects, expectedObjects);
  }

  await Promise.all(sockets.map(socket => socket.close()));
  await app.close();
  app = await startServer(database.path);
  const afterRestart = (await call(viewer, path)).data;
  assert.equal(afterRestart.revision, 5);
  assert.deepEqual(afterRestart.objects, expectedObjects);
});
