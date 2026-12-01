import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

function update(objectId, patch, id = randomUUID()) {
  return { id, kind: 'update', objectId, patch };
}

function arrangement(operations) {
  return { type: 'op-batch', id: randomUUID(), operations };
}

function rejectBatch(socket, input) {
  socket.send(input);
  return socket.next(message => message.type === 'batch-error' && message.id === input.id);
}

async function acceptedOperations(socket, operations, type = 'op') {
  return Promise.all(operations.map(operation => socket.next(message => message.type === type &&
    (type === 'ack' ? message.opId : message.op.id) === operation.id)));
}

test('group arrangement is atomic, ordered and idempotent for each editor after restart', { timeout: 15_000 }, async (t) => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const [owner, editor, viewer] = await Promise.all([
    account(app.url, 'Mia'), account(app.url, 'Jules'), account(app.url, 'Ariane'),
  ]);
  const first = { id: randomUUID(), type: 'rect', x: 10, y: 12, w: 80, h: 60 };
  const second = { id: randomUUID(), type: 'sticky', x: 200, y: 13, w: 80, h: 60 };
  const send = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body });
  const board = await send('/api/boards/import', 'POST', { name: 'Atelier', objects: [first, second] });
  assert.equal(board.status, 201);
  const boardId = board.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await send(`${path}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(user) {
    const socket = connectBoard(app.url, boardId, user.cookie);
    sockets.push(socket);
    await socket.open;
    await socket.next(message => message.type === 'snapshot');
    return socket;
  }

  const [host, collaborator, reader] = await Promise.all([open(owner), open(editor), open(viewer)]);
  const rawBatches = [];
  host.socket.on('message', (raw) => {
    const payload = JSON.parse(raw.toString());
    if (payload.type === 'ops') rawBatches.push(payload.operations);
  });
  const groupId = randomUUID();
  const group = arrangement([update(first.id, { groupId, y: 20 }), update(second.id, { groupId, y: 20 })]);
  assert.equal((await rejectBatch(reader, group)).code, 'forbidden');
  assert.equal((await rejectBatch(collaborator, arrangement([group.operations[0], group.operations[0]]))).code, 'invalid_request');

  collaborator.send(group);
  const commits = await acceptedOperations(host, group.operations);
  assert.deepEqual(commits.map(commit => [commit.revision, commit.userId]), [[1, editor.id], [2, editor.id]]);
  assert.deepEqual(rawBatches, [group.operations.map((op, index) => ({ op, revision: index + 1, userId: editor.id }))]);
  assert.deepEqual((await send(path)).data.objects, [{ ...first, groupId, y: 20 }, { ...second, groupId, y: 20 }]);

  const mixed = arrangement([group.operations[0], update(second.id, { layer: 9 })]);
  assert.equal((await rejectBatch(collaborator, mixed)).code, 'operation_id_conflict');
  assert.equal((await send(path)).data.revision, 2);

  const order = arrangement([update(first.id, { layer: 1 }, group.operations[0].id), update(second.id, { layer: 2 }, group.operations[1].id)]);
  host.send(order);
  await host.next(message => message.type === 'op' && message.revision === 4);
  const lock = update(second.id, { locked: true });
  host.send({ type: 'op', op: lock });
  await host.next(message => message.type === 'op' && message.op.id === lock.id);

  // A retry acknowledges its original revisions even after a target has been locked.
  collaborator.send(group);
  assert.deepEqual((await acceptedOperations(collaborator, group.operations, 'ack')).map(ack => ack.revision), [1, 2]);
  const beforeFailure = (await send(path)).data;
  for (const [target, code] of [[second.id, 'object_locked'], [randomUUID(), 'object_not_found']]) {
    const batch = arrangement([update(first.id, { x: 310 }), update(target, { x: 320 })]);
    assert.equal((await rejectBatch(collaborator, batch)).code, code);
    assert.deepEqual((await send(path)).data, beforeFailure);
  }

  await Promise.all(sockets.splice(0).map(socket => socket.close()));
  await app.close();
  app = await startServer(database.path);
  assert.deepEqual((await send(path)).data, beforeFailure);
  const reconnected = await open(editor);
  reconnected.send(group);
  assert.deepEqual((await acceptedOperations(reconnected, group.operations, 'ack')).map(ack => ack.revision), [1, 2]);
  assert.equal((await send(path)).data.revision, 5);
});

test('a full 200-object arrangement and ungroup fit the limit', { timeout: 15_000 }, async (t) => {
  const app = await startServer(':memory:');
  let live;
  t.after(async () => { await live?.close(); await app.close(); });
  const owner = await account(app.url, 'Salomé');
  const objects = Array.from({ length: 200 }, (_, index) => ({ id: randomUUID(), type: 'rect', x: index, y: 0, w: 20, h: 20 }));
  const board = await request(app.url, '/api/boards/import', {
    cookie: owner.cookie, method: 'POST', body: { name: 'Grand diagramme', objects },
  });
  assert.equal(board.status, 201);
  const boardId = board.data.board.id;
  live = connectBoard(app.url, boardId, owner.cookie);
  await live.open;
  await live.next(message => message.type === 'snapshot');
  const groupId = randomUUID();
  const group = arrangement(objects.map(object => update(object.id, { groupId })));
  const tooBig = arrangement([...group.operations, update(randomUUID(), { groupId })]);
  assert.equal((await rejectBatch(live, tooBig)).code, 'invalid_request');
  assert.equal((await rejectBatch(live, arrangement([update(objects[0].id, { groupId: false })]))).code, 'invalid_request');
  assert.equal((await rejectBatch(live, arrangement([update(objects[0].id, { text: 'Hors périmètre' })]))).code, 'invalid_request');

  live.send(group);
  await live.next(message => message.type === 'op' && message.revision === 200);
  const ungroup = arrangement(objects.map(object => update(object.id, { groupId: null })));
  live.send(ungroup);
  await live.next(message => message.type === 'op' && message.revision === 400);
  const snapshot = await request(app.url, `/api/boards/${boardId}`, { cookie: owner.cookie });
  assert.equal(snapshot.data.revision, 400);
  assert.deepEqual(snapshot.data.objects, objects.map(object => ({ ...object, groupId: null })));
});
