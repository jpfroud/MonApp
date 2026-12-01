import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const code = (id, text, fields = {}) => ({ id, type: 'code', x: 10, y: 20, w: 360, h: 180, ...(text !== undefined && { text }), ...fields });
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const compare = (objectId, expectedText, text) => ({ ...update(objectId, { text }), expectedText });

async function fixture(t, objects) {
  const database = await temporaryDatabase();
  let app;
  const sockets = new Set();
  async function stop() {
    await Promise.all(Array.from(sockets, socket => socket.close()));
    sockets.clear();
    await app?.close();
    app = undefined;
  }
  t.after(async () => { await stop(); await database.close(); });
  app = await startServer(database.path);
  const [owner, editor, reader, outsider] = await Promise.all(['Diane', 'Robin', 'Inès', 'Eli'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const created = await call(owner, '/api/boards/import', 'POST', { name: 'Notes de conception', objects });
  assert.equal(created.status, 201);
  const boardId = created.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
  }
  return {
    database, owner, editor, reader, outsider, boardId, path, call,
    snapshot: async (user = reader) => {
      const response = await call(user, path);
      assert.equal(response.status, 200);
      return response.data;
    },
    async open(user) {
      const socket = connectBoard(app.url, boardId, user.cookie);
      sockets.add(socket);
      await socket.open;
      await socket.next(message => message.type === 'snapshot');
      return socket;
    },
    async search(user, query) {
      const response = await call(user, '/api/search', 'POST', { query });
      assert.equal(response.status, 200);
      return response.data.results;
    },
    async restart(whileStopped) {
      await stop();
      await whileStopped?.();
      app = await startServer(database.path);
    },
  };
}

function submit(socket, op, result = 'op') {
  socket.send({ type: 'op', op });
  return socket.next(message => message.type === result && (message.op?.id ?? message.opId) === op.id);
}

test('code uses bounded plain text including indentation, line breaks and XML punctuation', () => {
  const literal = '\n\t  const épingle = "<bloc> & détail";\r\n\n  \t';
  assert.deepEqual(boardObjectInput(code('portable', literal)), code('portable', literal));
  const maximum = 'é'.repeat(8192);
  const largest = compare('portable', maximum, maximum);
  assert.equal(boardObjectInput(code('maximum', maximum)).text, maximum);
  assert.deepEqual(operationInput(largest), largest);
  assert.throws(() => boardObjectInput(code('overflow', `${maximum}x`)), { code: 'invalid_request' });
  assert.throws(() => operationInput(compare('portable', literal, `${maximum}x`)), { code: 'invalid_request' });
  assert.throws(() => boardObjectInput(code('foreign', literal, { language: 'javascript' })), { code: 'invalid_request' });
});

test('code text is compare-and-set for editors, enforces locks, and shares atomic replay behavior', async (t) => {
  const original = '\n\tconst Orpin = 1;\n';
  const replacement = '\n\tconst Véronique = 2;\n\n';
  const other = '  // En attente\n';
  const f = await fixture(t, [code('main', original), code('empty'), code('sealed', 'Verrouillé', { locked: true })]);
  const [writer, reader] = await Promise.all([f.open(f.editor), f.open(f.reader)]);

  assert.equal((await submit(reader, compare('main', original, 'Sans droit'), 'error')).code, 'forbidden');
  assert.equal((await submit(writer, update('main', { text: original }), 'error')).code, 'invalid_request');
  assert.equal((await submit(writer, compare('sealed', 'Verrouillé', 'Refusé'), 'error')).code, 'object_locked');
  assert.equal((await f.snapshot()).revision, 0);

  assert.equal((await submit(writer, update('main', { x: 120 }))).revision, 1);
  const accepted = compare('main', original, replacement);
  const published = await submit(writer, accepted);
  assert.equal(published.revision, 2);
  const { expectedText, ...applied } = accepted;
  assert.deepEqual(published.op, applied);
  assert.deepEqual((await reader.next(message => message.type === 'op' && message.op.id === accepted.id)).op, applied);

  const database = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const { payload } = database.prepare('SELECT payload FROM board_operations WHERE operation_id = ?').get(accepted.id);
    assert.deepEqual(JSON.parse(payload), {
      ...applied, expectedTextHash: createHash('sha256').update(JSON.stringify(expectedText)).digest('hex'),
    });
  } finally { database.close(); }

  const stale = compare('main', original, 'Écrasement refusé');
  assert.equal((await submit(writer, stale, 'error')).code, 'text_changed');
  const rejected = { type: 'op-batch', id: randomUUID(), operations: [compare('empty', null, other), compare('main', original, 'Introuvable')] };
  writer.send(rejected);
  assert.equal((await writer.next(message => message.type === 'batch-error' && message.id === rejected.id)).code, 'text_changed');
  const unchanged = await f.snapshot();
  assert.equal(unchanged.revision, 2);
  assert.deepEqual(unchanged.objects.find(object => object.id === 'empty'), code('empty'));

  const operations = [compare('empty', null, other), compare('main', replacement, original)];
  writer.send({ type: 'op-batch', id: randomUUID(), operations });
  await reader.next(message => message.type === 'op' && message.op.id === operations[1].id);
  const committed = await f.snapshot();
  assert.equal(committed.revision, 4);
  assert.deepEqual(committed.objects.find(object => object.id === 'main'), code('main', original, { x: 120 }));
  assert.deepEqual(committed.objects.find(object => object.id === 'empty'), code('empty', other));

  await f.restart();
  const reopened = await f.open(f.editor);
  assert.equal((await submit(reopened, stale, 'error')).code, 'text_changed');
  assert.equal((await submit(reopened, accepted, 'ack')).revision, 2);
  assert.equal((await f.snapshot()).revision, 4);

  const created = { id: randomUUID(), kind: 'create', object: code('live', '  // Créé en direct\n') };
  assert.deepEqual((await submit(reopened, created)).op, created);
  const updated = await f.snapshot();
  assert.equal(updated.revision, 5);
  assert.deepEqual(updated.objects.find(object => object.id === 'live'), created.object);
});

test('imported code and private copies retain exact text and are reindexed after reopening a v3 catalog', async (t) => {
  const source = '\n\t  const Églantine = "<étiquette> & valeur";\r\n\n   \t';
  const snippet = code('snippet', source);
  const f = await fixture(t, [snippet]);
  assert.deepEqual((await f.snapshot()).objects, [snippet]);
  assert.equal((await f.call(f.outsider, f.path)).status, 404);

  const duplicated = await f.call(f.owner, `${f.path}/duplicate`, 'POST');
  assert.equal(duplicated.status, 201);
  const copiedBoard = duplicated.data.board.id;
  const copy = await f.call(f.owner, `/api/boards/${copiedBoard}`);
  assert.equal(copy.status, 200);
  assert.deepEqual(copy.data.objects, [snippet]);
  assert.equal((await f.call(f.reader, `/api/boards/${copiedBoard}`)).status, 404);

  const checkSearch = async () => {
    const search = user => f.search(user, 'eglantine');
    assert.deepEqual((await search(f.owner)).map(hit => hit.boardId).sort(), [f.boardId, copiedBoard].sort());
    assert.deepEqual((await search(f.reader)).map(hit => [hit.boardId, hit.kind, hit.sourceId]), [[f.boardId, 'object', snippet.id]]);
    assert.deepEqual(await search(f.outsider), []);
  };
  await checkSearch();
  await f.restart(() => {
    const database = new DatabaseSync(f.database.path);
    try {
      const documents = database.prepare("SELECT document_id FROM library_search_documents WHERE kind = 'object' AND source_id = ?").all(snippet.id);
      assert.equal(documents.length, 2);
      const removeText = database.prepare('DELETE FROM library_search_fts WHERE rowid = ?');
      const removeDocument = database.prepare('DELETE FROM library_search_documents WHERE document_id = ?');
      for (const { document_id: id } of documents) {
        removeText.run(id);
        removeDocument.run(id);
      }
      database.prepare('UPDATE library_search_state SET version = 3 WHERE id = 1').run();
    } finally { database.close(); }
  });
  assert.deepEqual((await f.snapshot()).objects, [snippet]);
  await checkSearch();
});
