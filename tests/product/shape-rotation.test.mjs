import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { rotateShapePoint, rotatedShapeBounds, shapeRotationDegrees } from '../../server/shape-rotation.mjs';
import { connectionEndpoints } from '../../src/connection-line.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const rect = { id: 'rect', type: 'rect', x: 120, y: 130, w: 240, h: 80, text: 'Rectangle', rotation: 12 };
const ellipse = { id: 'ellipse', type: 'ellipse', x: 550, y: 140, w: 130, h: 90 };
const frame = { id: 'frame', type: 'frame', x: 70, y: 60, w: 400, h: 270 };
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-8, `${a} vs ${b}`);

test('only an explicitly adopted angle changes shape bounds and connection anchors', () => {
  const active = { ...rect, rotation: 45, rotationActive: true };
  assert.equal(shapeRotationDegrees(rect), 0);
  assert.deepEqual(rotatedShapeBounds(rect), { x: 120, y: 130, w: 240, h: 80 });
  const corner = rotateShapePoint(active, rect);
  const inverse = rotateShapePoint(active, corner, true);
  near(inverse.x, rect.x);
  near(inverse.y, rect.y);
  near(rotatedShapeBounds(active).w, 320 / Math.SQRT2);

  const orientedEllipse = { ...ellipse, rotation: 45, rotationActive: true };
  near(rotatedShapeBounds(orientedEllipse).h, Math.hypot(130, 90) / Math.SQRT2);
  const oblongNote = { ...orientedEllipse, type: 'sticky', shape: 'ellipse' };
  assert.deepEqual(rotatedShapeBounds(oblongNote), rotatedShapeBounds(orientedEllipse));
  const connector = { id: 'connection', type: 'connector', x: 0, y: 0, w: 1, h: 1,
    fromId: rect.id, toId: ellipse.id, lineAnchors: 'outline' };
  const [a, b] = connectionEndpoints(connector, new Map([[rect.id, active], [ellipse.id, orientedEllipse]]));
  const localA = rotateShapePoint(active, a, true);
  near(Math.max(Math.abs(localA.x - 240) / 120, Math.abs(localA.y - 170) / 40), 1);
  const localB = rotateShapePoint(orientedEllipse, b, true);
  near(Math.hypot((localB.x - 615) / 65, (localB.y - 185) / 45), 1);
});

function command(object, rotation, observedRevision = 0, active = rotation !== 0) {
  return { id: randomUUID(), kind: 'update', objectId: object.id, patch: { rotation, rotationActive: active },
    expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null, shapeRotation: {
      observedRevision, w: object.w, h: object.h, type: object.type, shape: object.shape ?? null,
      rotation: object.rotation ?? 0, active: object.rotationActive === true,
    } } };
}

test('shape rotation is read-only for viewers and rejects stale geometry or unsupported placements', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  const sockets = [];
  t.after(async () => {
    try { await Promise.all(sockets.map(socket => socket.close())); }
    finally { try { await app.close(); } finally { await database.close(); } }
  });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Jo', 'Ari'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, extra) => request(app.url, path, {
    cookie: actor.cookie, method, body, headers: { 'X-MonApp-Account': actor.id, ...extra },
  });
  const child = { ...ellipse, id: 'child', frameParentId: frame.id };
  const locked = { ...ellipse, id: 'locked', locked: true };
  const grouped = { ...ellipse, id: 'grouped', groupId: 'group' };
  const linkSource = { ...rect, id: 'linked-source' };
  const note = { id: 'note', type: 'sticky', x: -250, y: 120, w: 200, h: 130,
    text: 'Note', stickySketch: [[[200, 320], [800, 620]]] };
  const paragraph = { id: 'paragraph', type: 'text', x: -300, y: -160, w: 250, h: 110, text: 'Paragraphe' };
  const imported = await call(owner, '/api/boards/import', 'POST',
    { name: 'Rotation de recette', objects: [rect, ellipse, frame, child, locked, grouped, linkSource, note, paragraph] });
  assert.equal(imported.status, 201);
  const { board } = imported.data;
  const path = `/api/boards/${board.id}`;
  for (const [member, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: member.email, role })).status, 200);
  }
  async function open(actor, targetId = board.id) {
    const socket = connectBoard(app.url, targetId, actor.cookie, [['account', actor.id]]);
    sockets.push(socket);
    await socket.open;
    const snapshot = await socket.next(message => message.type === 'snapshot');
    assert.equal(snapshot.shapeRotation, true);
    assert.equal(snapshot.labelRotation, true);
    return { socket, scope: snapshot.draftScope };
  }
  const [author, peer, reader] = await Promise.all([open(owner), open(editor), open(viewer)]);
  async function send(client, op, draftScope = client.scope) {
    client.socket.send({ type: 'op', op, draftScope });
    return client.socket.next(message => message.opId === op.id || message.op?.id === op.id);
  }
  const rotate = command(rect, 50);
  assert.equal((await send(reader, rotate, author.scope)).code, 'write_scope_changed');
  for (const source of [child, grouped]) assert.equal((await send(author, command(source, 50))).code, 'invalid_request');
  assert.equal((await send(author, command(locked, 50))).code, 'object_locked');
  const applied = await send(author, rotate);
  assert.equal(applied.type, 'op', applied.code);
  assert.equal(applied.revision, 1);
  assert.equal(applied.op.expectedFrameLayout, undefined);
  assert.deepEqual(applied.op.patch, { rotation: 50, rotationActive: true });
  const broadcast = await reader.socket.next(message => message.op?.id === rotate.id);
  assert.equal(broadcast.revision, applied.revision);
  author.socket.send({ type: 'op', op: rotate, draftScope: author.scope });
  assert.equal((await author.socket.next(message => message.type === 'ack' && message.opId === rotate.id)).revision, 1);
  assert.equal((await send(peer, command(rect, 70))).code, 'frame_layout_changed');
  const styled = { ...rect, rotation: 50, rotationActive: true };
  const generic = patch => ({ id: randomUUID(), kind: 'update', objectId: rect.id, patch });
  assert.equal((await send(peer, generic({ rotation: 20 }))).code, 'invalid_request');
  assert.equal((await send(peer, generic({ groupId: 'attempted-group' }))).code, 'invalid_request');
  assert.equal((await send(peer, { ...generic({ frameParentId: frame.id }),
    expectedFrameLayout: { x: rect.x, y: rect.y, parentId: null } })).code, 'invalid_request');
  const archive = await call(owner, `${path}/native-archive`, 'GET', undefined, { 'X-MonApp-Native-Archive-Version': '2' });
  assert.equal(archive.status, 200);
  assert.deepEqual(archive.data.objects.find(object => object.id === rect.id), styled);
  const copy = await call(owner, '/api/boards/import', 'POST', { name: 'Copie avec rotation', objects: archive.data.objects });
  assert.equal(copy.status, 201);
  assert.deepEqual((await call(owner, `/api/boards/${copy.data.board.id}`)).data.objects.find(object => object.id === rect.id), styled);
  const target = await open(owner, copy.data.board.id);
  const markLink = sourceObjectId => call(owner, `/api/boards/${copy.data.board.id}/synced-copies`, 'POST',
    { id: randomUUID(), draftScope: target.scope, sourceBoardId: board.id, sourceObjectId, x: 300, y: 190 });
  const refusedLink = await markLink(rect.id);
  assert.equal(refusedLink.status, 409);
  assert.equal(refusedLink.data.code, 'synced_copy_source_unavailable');
  assert.equal((await markLink(linkSource.id)).status, 201);
  assert.equal((await send(author, command(linkSource, 52, 1))).code, 'invalid_request');
  const saved = await call(owner, `${path}/versions`, 'POST', { name: 'Version orientée' });
  assert.equal(saved.status, 201);
  const versionPath = `${path}/versions/${saved.data.version.id}`;
  const version = await call(owner, versionPath);
  assert.equal(version.status, 200);
  assert.deepEqual(version.data.objects.find(object => object.id === rect.id), styled);
  const undo = await send(author, command(styled, rect.rotation, 1, false));
  assert.equal(undo.revision, 2);
  assert.deepEqual((await call(viewer, path)).data.objects.find(object => object.id === rect.id), rect);
  const rotatedEllipse = await send(peer, command(ellipse, -55, 2));
  assert.equal(rotatedEllipse.revision, 3);
  assert.equal((await call(viewer, path)).data.objects.find(object => object.id === ellipse.id).rotation, -55);
  assert.equal((await send(author, command(note, 65, 3))).revision, 4);
  assert.equal((await send(peer, command(note, -61, 3))).code, 'frame_layout_changed');
  assert.equal((await send(peer, command(paragraph, -61, 3))).revision, 5);
  const appearance = { id: randomUUID(), kind: 'update', objectId: note.id, patch: { shape: 'ellipse', w: 165, h: 165 },
    expectedFrameLayout: { x: note.x, y: note.y, parentId: null,
      stickyAppearance: { observedRevision: 5, w: note.w, h: note.h, shape: 'rounded-rectangle', strokeWidth: 1 } } };
  assert.equal((await send(author, appearance)).revision, 6);
  const liveArchive = await call(owner, `${path}/native-archive`, 'GET', undefined, { 'X-MonApp-Native-Archive-Version': '2' });
  assert.deepEqual(liveArchive.data.objects.find(object => object.id === note.id), {
    ...note, ...appearance.patch, rotationActive: true, rotation: 65,
  });
  assert.deepEqual(liveArchive.data.objects.find(object => object.id === paragraph.id), {
    ...paragraph, rotationActive: true, rotation: -61,
  });
  const fixed = await call(owner, `${path}/appearance/canvas-bounds`, 'PATCH',
    { bounds: { width: 1000, height: 1000 }, expectedVersion: 0, draftScope: author.scope });
  assert.equal(fixed.status, 200);
  assert.equal((await send(author, command(rect, 40, 3))).code, 'invalid_request');
  const fixedEllipse = { ...ellipse, rotation: -55, rotationActive: true };
  assert.equal((await send(author, command(fixedEllipse, 40, 3))).code, 'invalid_request');
  assert.equal((await send(author, command(fixedEllipse, 0, 3))).revision, 7);
  const restored = await call(owner, versionPath, 'POST');
  assert.equal(restored.status, 201);
  assert.deepEqual((await call(owner, `/api/boards/${restored.data.board.id}`)).data.objects.find(object => object.id === rect.id), styled);
});

const previousLabels = process.env.MONAPP_LABEL_ROTATION_PREVIOUS;

test('a shapes-only binary preserves rotated sticky notes while refusing unsupported angle changes', {
  skip: previousLabels ? false : 'Set MONAPP_LABEL_ROTATION_PREVIOUS to server/index.mjs of the shapes-only release.',
}, async t => {
  const database = await temporaryDatabase();
  const note = { id: 'note', type: 'sticky', x: 10, y: 10, w: 160, h: 160,
    rotation: 40, rotationActive: true, text: 'Orientation' };
  let app = await startServer(database.path, { staticDir: null });
  let socket;
  t.after(async () => {
    try { await socket?.close(); }
    finally { try { await app?.close(); } finally { await database.close(); } }
  });
  const owner = await account(app.url, 'Réouverture');
  const call = (path, method = 'GET', body) => request(app.url, path, {
    cookie: owner.cookie, headers: { 'X-MonApp-Account': owner.id }, method, body,
  });
  const stored = await call('/api/boards/import', 'POST', { name: 'Post-it orienté', objects: [note] });
  assert.equal(stored.status, 201);
  const boardId = stored.data.board.id;
  await app.close();
  app = undefined;
  const { createMonAppServer } = await import(pathToFileURL(previousLabels).href);
  const old = createMonAppServer({ dbPath: database.path, staticDir: null, authRateLimit: false });
  old.server.listen(0, '127.0.0.1');
  await once(old.server, 'listening');
  app = { url: `http://127.0.0.1:${old.server.address().port}`, close: old.close };
  socket = connectBoard(app.url, boardId, owner.cookie, [['account', owner.id]]);
  await socket.open;
  const snapshot = await socket.next(message => message.type === 'snapshot');
  assert.equal(snapshot.shapeRotation, true);
  assert.equal(snapshot.labelRotation, undefined);
  assert.deepEqual(snapshot.objects, [note]);
  const op = command(note, 58, snapshot.revision);
  socket.send({ type: 'op', op, draftScope: snapshot.draftScope });
  assert.equal((await socket.next(message => message.opId === op.id || message.op?.id === op.id)).code, 'invalid_request');
  assert.deepEqual((await call(`/api/boards/${boardId}`)).data.objects, [note]);
  await socket.close();
  socket = undefined;
  await app.close();
  app = await startServer(database.path, { staticDir: null });
  assert.deepEqual((await call(`/api/boards/${boardId}`)).data.objects, [note]);
});

const previous = process.env.MONAPP_SHAPE_ROTATION_PREVIOUS;

test('the previous binary keeps the markers intact while refusing changes to adopted geometry', {
  skip: previous ? false : 'Set MONAPP_SHAPE_ROTATION_PREVIOUS to server/index.mjs of the previous release.',
}, async t => {
  const database = await temporaryDatabase();
  const styled = { ...rect, rotation: 30, rotationActive: true };
  let app = await startServer(database.path, { staticDir: null });
  let socket;
  t.after(async () => {
    try { await socket?.close(); }
    finally { try { await app?.close(); } finally { await database.close(); } }
  });
  const owner = await account(app.url, 'Anne');
  const call = (path, method = 'GET', body) => request(app.url, path, {
    cookie: owner.cookie, headers: { 'X-MonApp-Account': owner.id }, method, body,
  });
  const result = await call('/api/boards/import', 'POST', { name: 'Retour de version', objects: [styled] });
  assert.equal(result.status, 201);
  const boardId = result.data.board.id;
  const path = `/api/boards/${boardId}`;
  await app.close();
  app = undefined;

  const { createMonAppServer } = await import(pathToFileURL(previous).href);
  const old = createMonAppServer({ dbPath: database.path, staticDir: null, authRateLimit: false });
  old.server.listen(0, '127.0.0.1');
  await once(old.server, 'listening');
  app = { url: `http://127.0.0.1:${old.server.address().port}`, close: old.close };
  socket = connectBoard(app.url, boardId, owner.cookie, [['account', owner.id]]);
  await socket.open;
  const snapshot = await socket.next(message => message.type === 'snapshot');
  assert.equal(snapshot.shapeRotation, undefined);
  assert.deepEqual(snapshot.objects, [styled]);
  const op = { id: randomUUID(), kind: 'update', objectId: styled.id, patch: { rotation: 65 } };
  socket.send({ type: 'op', op, draftScope: snapshot.draftScope });
  const rejection = await socket.next(message => message.opId === op.id || message.op?.id === op.id);
  assert.equal(rejection.code, 'internal_error');
  assert.deepEqual((await call(path)).data.objects, [styled]);
  const safe = { id: randomUUID(), kind: 'update', objectId: styled.id, patch: { fill: '#abcdef' } };
  socket.send({ type: 'op', op: safe, draftScope: snapshot.draftScope });
  assert.equal((await socket.next(message => message.op?.id === safe.id)).revision, 1);
  assert.deepEqual((await call(path)).data.objects, [{ ...styled, fill: '#abcdef' }]);
});
