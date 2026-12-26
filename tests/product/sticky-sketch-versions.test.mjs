import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('named and automatic versions freeze a sticky sketch and restore independent editable copies', async t => {
  const database = await temporaryDatabase();
  let time = Date.UTC(2032, 2, 18, 10, 5);
  let tick;
  const app = await startServer(database.path, { staticDir: null, versionOptions: {
    now: () => time,
    schedule(run) { tick = run; return () => { tick = undefined; }; },
  } });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, reader] = await Promise.all(['Lou', 'Jo'].map(name => account(app.url, name)));
  const path = id => `/api/boards/${id}`;
  const call = (path, method = 'GET', body, actor = owner) => request(app.url, path, {
    cookie: actor.cookie, headers: { 'X-Canevif-Account': actor.id }, method, body,
  });
  const note = { id: randomUUID(), type: 'sticky', text: 'Croquis du bilan', shape: 'ellipse', color: '#bde9e1',
    x: 20, y: 30, w: 190, h: 140 };
  const imported = await call('/api/boards/import', 'POST', { name: 'Historique du croquis', objects: [note] });
  assert.equal(imported.status, 201);
  const source = imported.data.board;
  const versions = path(source.id) + '/versions';
  assert.equal((await call(path(source.id) + '/share', 'POST', { email: reader.email, role: 'viewer' })).status, 200);

  async function named(name) {
    const response = await call(versions, 'POST', { name });
    assert.equal(response.status, 201, response.data?.code);
    return response.data.version;
  }

  async function sketch(boardId, strokes, expected) {
    const socket = connectBoard(app.url, boardId, owner.cookie, [['account', owner.id]]);
    await socket.open;
    try {
      const { revision, draftScope, objects } = await socket.next(message => message.type === 'snapshot');
      const { x, y, frameParentId } = objects.find(object => object.id === note.id);
      const op = { id: randomUUID(), kind: 'update', objectId: note.id, patch: { stickySketch: strokes }, expectedFrameLayout: {
        x, y, parentId: frameParentId ?? null, stickySketch: { observedRevision: revision, strokes: expected },
      } };
      socket.send({ type: 'op', draftScope, op });
      const reply = await socket.next(message => message.op?.id === op.id || message.opId === op.id);
      assert.equal(reply.type, 'op', reply.code);
      return reply.revision;
    } finally { await socket.close(); }
  }

  const historical = await named('Avant le croquis');
  const strokes = [[[200, 300], [720, 340]], [[640, 800]]];
  const capturedRevision = await sketch(source.id, strokes, null);
  time += 60 * 60 * 1000;
  await tick();
  const { data: { versions: history } } = await call(versions);
  const automatic = history.find(version => version.kind === 'automatic' && version.revision === capturedRevision);
  assert.ok(automatic, 'La capture automatique doit contenir la révision du croquis.');
  const manual = await named('Croquis manuel');

  const currentStrokes = [[[310, 450], [550, 630]]];
  await sketch(source.id, currentStrokes, strokes);
  const currentSource = (await call(path(source.id))).data.objects;
  assert.deepEqual(currentSource, [{ ...note, stickySketch: currentStrokes }]);

  const copies = [];
  for (const version of [manual, automatic]) {
    const versionPath = `${versions}/${version.id}`;
    const preview = await call(versionPath);
    assert.equal(preview.status, 200);
    assert.equal(preview.data.version.revision, capturedRevision);
    assert.deepEqual(preview.data.objects, [{ ...note, stickySketch: strokes }]);
    assert.equal((await call(versionPath, 'GET', undefined, reader)).status, 403);
    assert.equal((await call(versionPath, 'POST', {}, reader)).status, 403);
    const restore = await call(versionPath, 'POST', { name: `Copie ${version.kind}` });
    assert.equal(restore.status, 201, restore.data?.code);
    const { id } = restore.data.board;
    assert.notEqual(id, source.id);
    const restored = await call(path(id));
    assert.equal(restored.data.revision, 0);
    assert.deepEqual(restored.data.objects, preview.data.objects);
    copies.push(id);
  }
  assert.notEqual(copies[0], copies[1]);
  await sketch(copies[0], null, strokes);
  assert.deepEqual((await call(path(copies[0]))).data.objects, [note]);
  assert.deepEqual((await call(path(copies[1]))).data.objects, [{ ...note, stickySketch: strokes }]);
  assert.deepEqual((await call(path(source.id))).data.objects, currentSource);

  const oldPath = `${versions}/${historical.id}`;
  assert.deepEqual((await call(oldPath)).data.objects, [note]);
  const legacy = await call(oldPath, 'POST', { name: 'Copie sans croquis' });
  assert.equal(legacy.status, 201);
  assert.deepEqual((await call(path(legacy.data.board.id))).data.objects, [note]);
});
