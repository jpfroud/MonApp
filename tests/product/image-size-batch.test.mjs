import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const url = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPQWlb/HwAEnAJP5k9yaQAAAABJRU5ErkJggg==';
const anchor = { id: 'repere', type: 'image', url, x: 25, y: 30, w: 120, h: 60 };
const small = { ...anchor, id: 'image-a', x: 195, y: 45, w: 80, h: 40, imageAlt: 'Graphique source' };
const other = { ...anchor, id: 'image-b', x: 320, y: 70, w: 90, h: 45 };
const byId = (snapshot, id) => snapshot.objects.find(object => object.id === id);
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });

function resizeBatch(client, snapshot, targets) {
  const images = [anchor.id, ...targets].map(id => {
    const { x, y, w, h } = byId(snapshot, id);
    return { id, x, y, w, h, nextW: anchor.w, nextH: anchor.h };
  });
  const operations = images.slice(1).map(({ id, nextW, nextH }) => update(id, { w: nextW, h: nextH }));
  operations.at(-1).expectedImageSizing = { observedRevision: snapshot.revision, images };
  return { type: 'op-batch-image-size', id: randomUUID(), draftScope: client.initial.draftScope, operations };
}

const opEvent = (client, id) => client.socket.next(message => message.type === 'op' && message.op.id === id);
const batchError = (client, id) => client.socket.next(message => message.type === 'batch-error' && message.id === id);

test('image size batches preserve image data and reject all writes when the reference image changes', { timeout: 12_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Iris', 'Alix'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, {
    cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id },
  });
  const imported = await call(owner, '/api/boards/import', 'POST', {
    name: 'Dimensions des images', objects: [anchor, small, other],
  });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  const path = '/api/boards/' + id;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: member.email, role })).status, 200);
  }
  async function snapshot() {
    const response = await call(owner, path);
    assert.equal(response.status, 200);
    return response.data;
  }
  async function open(user, query) {
    const socket = connectBoard(app.url, id, user.cookie, query);
    await socket.open;
    return { socket, initial: await socket.next(message => message.type === 'snapshot') };
  }
  const [member, peer, reader] = await Promise.all([
    open(editor, [['account', editor.id], ['imageSizeBatches', '1']]), open(owner), open(viewer),
  ]);
  assert.equal(member.initial.imageSizeBatches, true);
  assert.equal(peer.initial.imageSizeBatches, undefined);
  assert.equal(reader.initial.imageSizeBatches, undefined);

  const before = await snapshot();
  const desired = resizeBatch(member, before, [small.id]);
  const [op] = desired.operations;
  peer.socket.send({ ...desired, draftScope: peer.initial.draftScope });
  assert.equal((await batchError(peer, desired.id)).code, 'invalid_request');
  member.socket.send(desired);
  const delivery = await reader.socket.next(message => message.type === 'op' && message.op.id === op.id
    || message.type === 'batch-error' && message.id === desired.id);
  assert.equal(delivery.type, 'op', delivery.message);
  assert.deepEqual(delivery.op, { id: op.id, kind: 'update', objectId: small.id, patch: op.patch });
  const after = await snapshot();
  assert.equal(after.revision, before.revision + 1);
  assert.deepEqual(after.objects, before.objects.map(object => object.id === small.id ? { ...object, ...op.patch } : object));
  assert.equal(byId(after, small.id).w / byId(after, small.id).h, small.w / small.h);
  member.socket.send(desired);
  const replay = await member.socket.next(message => message.type === 'ack' && message.opId === op.id);
  assert.equal(replay.revision, after.revision);
  assert.deepEqual(await snapshot(), after);

  const reset = update(small.id, { w: small.w, h: small.h });
  peer.socket.send({ type: 'op', draftScope: peer.initial.draftScope, op: reset });
  await opEvent(peer, reset.id);
  const pending = resizeBatch(member, await snapshot(), [small.id, other.id]);
  const changedAnchor = update(anchor.id, { w: 180, h: 90 });
  peer.socket.send({ type: 'op', draftScope: peer.initial.draftScope, op: changedAnchor });
  await opEvent(peer, changedAnchor.id);
  const concurrent = await snapshot();
  member.socket.send(pending);
  assert.equal((await batchError(member, pending.id)).code, 'frame_layout_changed');
  assert.deepEqual(await snapshot(), concurrent);

  const restoreReference = update(anchor.id, { w: anchor.w, h: anchor.h });
  peer.socket.send({ type: 'op', draftScope: peer.initial.draftScope, op: restoreReference });
  await opEvent(peer, restoreReference.id);
  const fixed = await call(owner, path + '/appearance/canvas-bounds', 'PATCH', {
    draftScope: peer.initial.draftScope, expectedVersion: 0, bounds: { width: 850, height: 600 },
  });
  assert.equal(fixed.status, 200);
  const bounded = await snapshot();
  const outside = resizeBatch(member, bounded, [small.id, other.id]);
  member.socket.send(outside);
  assert.equal((await batchError(member, outside.id)).code, 'frame_layout_changed');
  assert.deepEqual(await snapshot(), bounded);

  const beforeReplacement = resizeBatch(member, bounded, [small.id]);
  const replace = update(anchor.id, {
    url: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jvyoAAAAASUVORK5CYII=',
  });
  peer.socket.send({ type: 'op', draftScope: peer.initial.draftScope, op: replace });
  await opEvent(peer, replace.id);
  const replaced = await snapshot();
  member.socket.send(beforeReplacement);
  assert.equal((await batchError(member, beforeReplacement.id)).code, 'object_replaced');
  assert.deepEqual(await snapshot(), replaced);
});
