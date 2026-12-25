import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { blankBoardDocument, encodeBoardDocument } from '../../server/board-document.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const documentObject = (id, text, fields = {}) => ({ id, type: 'document', x: 20, y: 40, w: 380, h: 230, ...(text !== undefined && { text }), ...fields });
const documentText = (title, text = '') => encodeBoardDocument({ title, blocks: [{ id: 'interneSaphir', kind: 'paragraph', text }] });
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const compare = (objectId, expectedText, text) => ({ ...update(objectId, { text }), expectedText });
const noncanonical = 'canevif/document\n{"blocks":[],"title":"Ordre refusé"}';

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app;
  async function stop() {
    await Promise.all([...sockets].map(socket => socket.close()));
    sockets.clear();
    await app?.close();
    app = undefined;
  }
  t.after(async () => { await stop(); await database.close(); });
  app = await startServer(database.path);
  const [owner, editor, reader, outsider] = await Promise.all(['Eva', 'Noé', 'Lila', 'Ali'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const importBoard = (objects, name = 'Pistes du prochain jalon') => call(owner, '/api/boards/import', 'POST', { name, objects });
  return {
    database, owner, editor, reader, outsider, call, importBoard,
    async board(objects) {
      const result = await importBoard(objects);
      assert.equal(result.status, 201);
      const id = result.data.board.id;
      const path = `/api/boards/${id}`;
      for (const [user, role] of [[editor, 'editor'], [reader, 'viewer']]) {
        assert.equal((await call(owner, `${path}/share`, 'POST', { email: user.email, role })).status, 200);
      }
      return {
        id, path,
        async snapshot(user = reader) {
          const response = await call(user, path);
          assert.equal(response.status, 200);
          return response.data;
        },
        async open(user) {
          const socket = connectBoard(app.url, id, user.cookie);
          sockets.add(socket);
          await socket.open;
          await socket.next(message => message.type === 'snapshot');
          return socket;
        },
      };
    },
    async search(user, query) {
      const result = await call(user, '/api/search', 'POST', { query });
      assert.equal(result.status, 200);
      return result.data.results;
    },
    async restart(whileStopped) {
      await stop();
      await whileStopped?.();
      app = await startServer(database.path);
    },
  };
}

function submit(socket, op, responseType = 'op') {
  socket.send({ type: 'op', op });
  return socket.next(message => message.type === responseType && (message.op?.id ?? message.opId) === op.id);
}

test('import and live creation require a bounded canonical document and preserve the exact accepted encoding', async (t) => {
  const f = await fixture(t);
  for (const text of [undefined, '', noncanonical, `${noncanonical}\n`, 'x'.repeat(8193)]) {
    const rejected = await f.importBoard([documentObject('import', text)]);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.data.code, 'invalid_request');
  }
  assert.deepEqual((await f.call(f.owner, '/api/boards')).data.boards, []);

  const source = encodeBoardDocument({ title: '  Synthèse  ', blocks: [
    { id: 'point', kind: 'heading', text: 'Décision & portée' },
    { id: 'suite', kind: 'checklist', text: '\tRelire <extrait>\n ', checked: true },
  ] });
  const original = documentObject('original', source);
  const board = await f.board([original]);
  const writer = await board.open(f.editor);
  const invalid = { id: randomUUID(), kind: 'create', object: documentObject('refuse', noncanonical) };
  assert.equal((await submit(writer, invalid, 'error')).code, 'invalid_request');
  const added = { id: randomUUID(), kind: 'create', object: documentObject('brouillon', encodeBoardDocument(blankBoardDocument())) };
  assert.deepEqual((await submit(writer, added)).op, added);
  const saved = await board.snapshot();
  assert.equal(saved.revision, 1);
  assert.deepEqual(saved.objects, [original, added.object]);

  const reopened = await f.importBoard(JSON.parse(JSON.stringify(saved.objects)), 'Échange entre tableaux');
  assert.equal(reopened.status, 201);
  const imported = await f.call(f.owner, `/api/boards/${reopened.data.board.id}`);
  assert.equal(imported.status, 200);
  assert.deepEqual(imported.data.objects, saved.objects);
});

test('document updates require a comparison, enforce roles and locks, and broadcast the persisted payload unchanged', async (t) => {
  const f = await fixture(t);
  const initial = documentText('Itinéraire', 'Point de départ');
  const source = documentObject('primary', initial);
  const other = documentObject('secondary', documentText('Remarques'));
  const locked = documentObject('locked', initial, { locked: true });
  const board = await f.board([source, other, locked]);
  const [host, writer, reader] = await Promise.all([board.open(f.owner), board.open(f.editor), board.open(f.reader)]);
  const replacement = documentText('Itinéraire', '  Vallon <au nord>\n\tvirage');
  const concurrentlyEdited = documentText('Itinéraire modifié', 'Le dernier changement reste local.');

  assert.equal((await submit(reader, compare(source.id, initial, replacement), 'error')).code, 'forbidden');
  assert.equal((await submit(writer, compare(locked.id, initial, replacement), 'error')).code, 'object_locked');
  assert.equal((await submit(writer, update(source.id, { text: initial }), 'error')).code, 'invalid_request');
  assert.equal((await submit(writer, compare(source.id, initial, noncanonical), 'error')).code, 'invalid_request');
  assert.equal((await board.snapshot()).revision, 0);

  const accepted = compare(source.id, initial, replacement);
  const { expectedText, ...wire } = accepted;
  assert.equal((await submit(host, accepted)).revision, 1);
  const published = await reader.next(event => event.type === 'op' && event.op.id === accepted.id);
  assert.deepEqual(published.op, wire);
  assert.equal((await board.snapshot()).objects.find(object => object.id === source.id).text, wire.patch.text);

  const stale = compare(source.id, initial, concurrentlyEdited);
  assert.equal((await submit(writer, stale, 'error')).code, 'text_changed');
  const rejected = { type: 'op-batch', id: randomUUID(), operations: [compare(other.id, other.text, replacement), compare(source.id, replacement, noncanonical)] };
  writer.send(rejected);
  assert.equal((await writer.next(event => event.type === 'batch-error' && event.id === rejected.id)).code, 'invalid_request');
  const after = await board.snapshot();
  assert.equal(after.revision, 1);
  assert.deepEqual(after.objects.find(object => object.id === other.id), other);

  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try {
    const { payload } = db.prepare('SELECT payload FROM board_operations WHERE operation_id = ?').get(accepted.id);
    assert.deepEqual(JSON.parse(payload), { ...wire, expectedTextHash: createHash('sha256').update(JSON.stringify(expectedText)).digest('hex') });
  } finally { db.close(); }

  await f.restart();
  const [reopened, reopenedWriter] = await Promise.all([board.open(f.owner), board.open(f.editor)]);
  assert.equal((await submit(reopenedWriter, { ...stale, expectedText: replacement }, 'error')).code, 'text_changed');
  assert.equal((await submit(reopened, accepted, 'ack')).revision, 1);
  const inverse = compare(source.id, replacement, initial);
  assert.equal((await submit(reopened, inverse)).revision, 2);
  assert.deepEqual((await board.snapshot()).objects.find(object => object.id === source.id), source);
});

test('FTS indexes author-visible document strings across ACL, private copy and v4 catalog rebuild', async (t) => {
  const f = await fixture(t);
  const source = documentObject('partage', encodeBoardDocument({ title: 'Éphémère', blocks: [
    { id: 'interneSaphir', kind: 'paragraph', text: 'Mésange dans la cour' },
    { id: 'autreInterne', kind: 'checklist', text: 'Grenouille', checked: true },
  ] }));
  const board = await f.board([source]);
  assert.equal((await f.call(f.outsider, board.path)).status, 404);
  const duplicated = await f.call(f.owner, `${board.path}/duplicate`, 'POST');
  assert.equal(duplicated.status, 201);
  const copyId = duplicated.data.board.id;
  assert.equal((await f.call(f.reader, `/api/boards/${copyId}`)).status, 404);
  assert.deepEqual((await f.call(f.owner, `/api/boards/${copyId}`)).data.objects, [source]);

  async function checkSearch() {
    for (const term of ['ephemere', 'mesange', 'grenouille']) {
      const ownerHits = await f.search(f.owner, term);
      assert.deepEqual(ownerHits.map(hit => hit.boardId).sort(), [board.id, copyId].sort());
      const readerHits = await f.search(f.reader, term);
      assert.deepEqual(readerHits.map(hit => [hit.boardId, hit.kind, hit.sourceId]), [[board.id, 'object', source.id]]);
      assert.doesNotMatch(readerHits[0].excerpt, /canevif-document|interneSaphir|checked/u);
    }
    assert.deepEqual(await f.search(f.outsider, 'mesange'), []);
    for (const term of ['canevif', 'interneSaphir', 'paragraph', 'checklist', 'title', 'checked', 'true']) {
      assert.deepEqual(await f.search(f.owner, term), []);
    }
  }
  await checkSearch();
  await f.restart(() => {
    const db = new DatabaseSync(f.database.path);
    try {
      db.exec("DELETE FROM library_search_fts WHERE rowid IN (SELECT document_id FROM library_search_documents WHERE kind = 'object'); DELETE FROM library_search_documents WHERE kind = 'object'; UPDATE library_search_state SET version = 4 WHERE id = 1;");
    } finally { db.close(); }
  });
  await checkSearch();
  const writer = await board.open(f.editor);
  const edited = documentText('Herse', 'Forge de secours');
  assert.equal((await submit(writer, compare(source.id, source.text, edited))).revision, 1);
  assert.deepEqual(await f.search(f.reader, 'mesange'), []);
  assert.deepEqual((await f.search(f.reader, 'forge')).map(hit => hit.sourceId), [source.id]);
});
