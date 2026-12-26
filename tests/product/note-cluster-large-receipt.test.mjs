import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('manual clustering retains oversized source receipts through apply, undo, redo and restart', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const start = () => startServer(database.path, { secureCookies: false });
  let app;
  t.after(async () => {
    try { await app?.close(); } finally { await database.close(); }
  });
  app = await start();

  const owner = await account(app.url, 'Propriétaire de notes importées');
  const objects = Array.from({ length: 199 }, (_, index) => ({ id: `note-${index}`.padEnd(128, 'a'), type: 'sticky',
    x: 100 + index * 10 + 0.1234567890123, y: 100 + index * 4 + 0.8765432109876,
    w: 111.12345678901235, h: 82.98765432109876, fill: '#bde9e1' }));
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST',
    body: { name: 'Notes à identifiants longs', objects } });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const boardPath = `/api/boards/${boardId}`;
  async function snapshot() {
    const response = await request(app.url, boardPath, { cookie: owner.cookie });
    assert.equal(response.status, 200);
    return response.data;
  }
  const first = await snapshot();
  const draftScope = first.draftScope;
  assert.equal(first.objects.length, 199);
  const post = (body, action = '') => request(app.url, `${boardPath}/note-clusters${action}`, {
    cookie: owner.cookie, method: 'POST', headers: { 'X-Canevif-Account': owner.id }, body,
  });
  const inspectReceipt = requestId => {
    const db = new DatabaseSync(database.path, { readOnly: true });
    try {
      const row = db.prepare(`SELECT state, octet_length(state) AS bytes FROM board_note_cluster_receipts
        WHERE board_id = ? AND actor_id = ? AND request_id = ?`).get(boardId, owner.id, requestId);
      assert.ok(row);
      assert.ok(row.bytes <= 65_536);
      return JSON.parse(row.state);
    } finally { db.close(); }
  };
  function assertCompact(receipt, noteIds) {
    const state = inspectReceipt(receipt.requestId);
    assert.deepEqual(state.receipt, receipt);
    assert.deepEqual(state.notes, [{ id: noteIds[0] }]);
    assert.deepEqual(state.noteIds, noteIds);
    assert.match(state.layoutDigest, /^[0-9a-f]{64}$/u);
  }
  function checkScene(scene, revision, assignedFrame) {
    assert.equal(scene.revision, revision);
    assert.equal(scene.objects.length, objects.length + Number(Boolean(assignedFrame)));
    const indexed = new Map(scene.objects.map(object => [object.id, object]));
    for (const original of objects) {
      const { frameParentId = null, ...object } = indexed.get(original.id);
      assert.deepEqual(object, original);
      assert.equal(frameParentId, assignedFrame);
    }
    if (assignedFrame) assert.equal(indexed.get(assignedFrame).type, 'frame');
  }
  async function restart() {
    await app.close();
    app = await start();
    assert.equal((await snapshot()).draftScope, draftScope);
  }

  const noteIds = objects.map(object => object.id);
  const intent = { draftScope, requestId: randomUUID(), title: 'Notes importées et groupées', noteIds };
  const prepared = await post(intent, '/preview');
  assert.equal(prepared.status, 200);
  const confirmation = { ...intent, previewToken: prepared.data.preview.token };
  const applied = await post(confirmation);
  assert.equal(applied.status, 201, JSON.stringify(applied.data));
  const primary = applied.data.receipt;
  assert.equal(primary.lastRevision, first.revision + 200);
  assertCompact(primary, noteIds);
  checkScene(await snapshot(), primary.lastRevision, primary.frameId);

  await restart();
  const replay = await post(confirmation);
  assert.equal(replay.status, 200);
  assert.deepEqual(replay.data.receipt, primary);
  const history = (previousRequestId, direction) => ({ draftScope, requestId: randomUUID(), previousRequestId, direction });
  const writer = connectBoard(app.url, boardId, owner.cookie);
  try {
    await writer.open;
    await writer.next(message => message.type === 'snapshot');
    async function move(x) {
      const op = { kind: 'update', id: randomUUID(), objectId: noteIds[0], patch: { x } };
      writer.send({ type: 'op', draftScope, op });
      const response = await writer.next(message => message.op?.id === op.id || message.opId === op.id);
      assert.equal(response.type, 'op');
    }
    await move(objects[0].x + 7);
    const conflict = await post(history(primary.requestId, 'undo'), '/history');
    assert.equal(conflict.status, 409);
    assert.equal(conflict.data.code, 'note_cluster_changed');
    assert.equal((await snapshot()).revision, primary.lastRevision + 1);
    await move(objects[0].x);
  } finally { await writer.close(); }

  const undo = history(primary.requestId, 'undo');
  const undone = await post(undo, '/history');
  assert.equal(undone.status, 200, JSON.stringify(undone.data));
  const inverse = undone.data.receipt;
  assert.equal(inverse.lastRevision, primary.lastRevision + 202);
  checkScene(await snapshot(), inverse.lastRevision, null);
  const legacy = inspectReceipt(inverse.requestId);
  assert.equal(legacy.notes.length, 199);
  assert.equal(legacy.layoutDigest, undefined);

  await restart();
  assert.deepEqual((await post(undo, '/history')).data.receipt, inverse);
  const redo = history(inverse.requestId, 'redo');
  const redone = await post(redo, '/history');
  assert.equal(redone.status, 200, JSON.stringify(redone.data));
  const replacement = redone.data.receipt;
  assert.equal(replacement.lastRevision, inverse.lastRevision + 200);
  assert.notEqual(replacement.frameId, primary.frameId);
  assertCompact(replacement, noteIds);
  checkScene(await snapshot(), replacement.lastRevision, replacement.frameId);

  await restart();
  assert.deepEqual((await post(redo, '/history')).data.receipt, replacement);
  checkScene(await snapshot(), replacement.lastRevision, replacement.frameId);
});
