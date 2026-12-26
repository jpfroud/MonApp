import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { rotateShapePoint } from '../../server/shape-rotation.mjs';
import { resizeText } from '../../src/text-resize.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const paragraph = { id: 'paragraph', type: 'text', x: -180, y: -70, w: 360, h: 140, text: 'Atelier A' };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} vs ${b}`);

function point(object, handle, opposite = false) {
  const { x, y, w, h } = object;
  return rotateShapePoint(object, {
    x: x + (handle.includes('w') === opposite ? w : 0),
    y: y + (handle.length === 1 ? h / 2 : handle.includes('n') === opposite ? h : 0),
  });
}

function drag(object, handle, scale) {
  const grip = point(object, handle);
  const fixed = point(object, handle, true);
  const patch = resizeText(object, handle, grip, {
    x: fixed.x + (grip.x - fixed.x) * scale, y: fixed.y + (grip.y - fixed.y) * scale,
  });
  const result = point({ ...object, ...patch }, handle, true);
  near(fixed.x, result.x);
  near(fixed.y, result.y);
  return patch;
}

test('text handles keep the opposite grip fixed while resizing along the local axes', () => {
  for (const rotation of [0, 37, 90, -123, 180]) {
    const source = { ...paragraph, rotation, rotationActive: true };
    for (const scale of [0.5, 1.7]) {
      for (const handle of ['w', 'e', 'nw', 'ne', 'sw', 'se']) {
        const patch = drag(source, handle, scale);
        near(patch.w, source.w * scale);
        near(patch.h, source.h * (handle.length === 1 ? 1 : scale));
        if (handle.length === 1) assert.equal(Object.hasOwn(patch, 'fontSize'), false);
        else near(patch.fontSize, 23 * scale);
      }
    }
  }
});

test('font, size and position bounds do not flip the text or slide its anchor', () => {
  const title = { ...paragraph, fontSize: 30, fontWeight: 'bold' };
  near(drag(title, 'ne', 50).fontSize, 256);
  near(drag(title, 'sw', -1).fontSize, 8);
  near(drag(title, 'w', -1).w, 16);
  near(drag(title, 'e', 1e6).w, 1e6);
  near(drag({ ...title, x: -1e8 + 4 }, 'nw', 3).x, -1e8);
  near(drag({ ...title, y: 1e8 - 1, rotation: 90, rotationActive: true }, 'e', 3).y, 1e8);
  near(drag({ ...title, fontSize: 210 }, 'se', 0.9).fontSize, 189);
  const tiny = { ...paragraph, w: 10, h: 6 };
  near(drag(tiny, 'nw', 0.7).w, tiny.w);
});

function command(object, patch, observedRevision = 0) {
  return { id: randomUUID(), kind: 'update', objectId: object.id, patch,
    expectedFrameLayout: { x: object.x, y: object.y, parentId: null, textResize: {
      observedRevision, w: object.w, h: object.h, fontSize: object.fontSize ?? null,
      rotation: object.rotation ?? 0, active: object.rotationActive === true,
    } } };
}

test('member text resizes reject stale writes and restore the implicit font without changing text', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Jo', 'Ari'].map(name => account(app.url, name)));
  const call = (path, method = 'GET', body) => request(app.url, path, {
    cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id },
  });
  const locked = { ...paragraph, id: 'locked', locked: true };
  const rect = { ...paragraph, id: 'rect', type: 'rect' };
  const imported = await call('/api/boards/import', 'POST', { name: 'Poignées', objects: [paragraph, locked, rect] });
  assert.equal(imported.status, 201);
  const { board } = imported.data;
  const path = `/api/boards/${board.id}`;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(`${path}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor, legacy = false) {
    const socket = connectBoard(app.url, board.id, actor.cookie, [['account', actor.id], ...legacy ? [] : [['textResize', '1']]]);
    sockets.push(socket);
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    assert.equal(snapshot.textResize, legacy ? undefined : true);
    return { socket, scope: snapshot.draftScope };
  }
  const [author, peer, reader, older] = await Promise.all([open(owner), open(editor), open(viewer), open(editor, true)]);
  async function send(client, op, draftScope = client.scope) {
    client.socket.send({ type: 'op', op, draftScope });
    return client.socket.next(message => message.opId === op.id || message.op?.id === op.id);
  }
  const patch = drag(paragraph, 'se', 2);
  assert.equal((await send(reader, command(paragraph, patch), author.scope)).code, 'write_scope_changed');
  assert.equal((await send(older, command(paragraph, patch))).code, 'invalid_request');
  assert.equal((await send(author, command(locked, patch))).code, 'object_locked');
  assert.equal((await send(author, command(rect, patch))).code, 'invalid_request');
  assert.equal((await send(author, command(paragraph, { ...patch, text: 'Autre texte' }))).code, 'invalid_request');
  assert.equal((await send(author, command(paragraph, { ...patch, fontSize: null }))).code, 'invalid_request');
  assert.equal((await send(author, command(paragraph, { ...patch, fontSize: 64 }))).code, 'invalid_request');
  const op = command(paragraph, patch);
  const applied = await send(peer, op);
  assert.equal(applied.type, 'op', applied.code);
  assert.equal(applied.op.expectedFrameLayout, undefined);
  assert.deepEqual(applied.op.patch, patch);
  peer.socket.send({ type: 'op', op, draftScope: peer.scope });
  assert.equal((await peer.socket.next(message => message.type === 'ack' && message.opId === op.id)).revision, applied.revision);
  assert.equal((await send(author, command(paragraph, drag(paragraph, 'e', 2)))).code, 'frame_layout_changed');

  const larger = { ...paragraph, ...patch };
  const restore = { ...drag(larger, 'se', 0.5), fontSize: null };
  const update = patch => ({ id: randomUUID(), kind: 'update', objectId: paragraph.id, patch });
  assert.equal((await send(author, update(restore))).code, 'invalid_request');
  assert.equal((await send(author, update({ fontSize: 41 }))).type, 'op');
  assert.equal((await send(peer, command(larger, restore))).code, 'frame_layout_changed');
  assert.equal((await send(author, update({ fontSize: larger.fontSize }))).type, 'op');
  const undone = await send(peer, command(larger, restore));
  assert.equal(undone.type, 'op', undone.code);
  const refreshed = await older.socket.next(message => message.type === 'snapshot' && message.revision === undone.revision);
  assert.deepEqual(refreshed.objects.find(object => object.id === paragraph.id), paragraph);
  const snapshot = await call(path);
  assert.deepEqual(snapshot.data.objects.find(object => object.id === paragraph.id), paragraph);

  assert.equal((await send(author, command(paragraph, { fontSize: null }))).code, 'invalid_request');
  assert.equal((await send(author, command(paragraph, { fontSize: 257 }))).code, 'invalid_request');
  assert.equal((await send(author, command(paragraph, { fontSize: 30 }))).type, 'op');
  const manual = { ...paragraph, fontSize: 30 };
  assert.equal((await send(peer, update({ fontSize: 23 }))).type, 'op');
  assert.equal((await send(author, command(manual, { fontSize: null }))).code, 'frame_layout_changed');
  assert.equal((await send(author, command(paragraph, drag(paragraph, 'e', 2)))).code, 'frame_layout_changed');
  assert.equal((await call(path)).data.objects.find(object => object.id === paragraph.id).fontSize, 23);
});
