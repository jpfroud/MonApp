import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { blankBoardChart, encodeBoardChart } from '../../server/board-chart.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const chartObject = (id, text, fields = {}) => ({ id, type: 'chart', x: 10, y: 20, w: 410, h: 240, ...(text !== undefined && { text }), ...fields });
const encode = (kind, title, rows) => encodeBoardChart({ ...blankBoardChart(), kind, title, rows });
const update = (id, text, expectedText) => ({ id: randomUUID(), kind: 'update', objectId: id, patch: { text }, ...(expectedText !== undefined && { expectedText }) });
const invalidPie = 'monapp-chart/1\n' + JSON.stringify({ ...blankBoardChart(), kind: 'pie', rows: [{ label: 'Valeur refusée', value: -1 }] });
const noncanonical = 'monapp-chart/1\n{"title":"Refusé","kind":"line","series":"","unit":"","rows":[]}';

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app;
  async function stop() {
    await Promise.all([...sockets].map(socket => socket.close()));
    sockets.clear();
    await app?.close();
  }
  t.after(async () => { await stop(); await database.close(); });
  app = await startServer(database.path);
  const [owner, editor, reader, outsider] = await Promise.all(['Maëlle', 'Lou', 'Iman', 'Sasha'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const importBoard = objects => call(owner, '/api/boards/import', 'POST', { name: 'Indicateurs du mois', objects });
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
        async snapshot() {
          const response = await call(reader, path);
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
      app = undefined;
      await whileStopped?.();
      app = await startServer(database.path);
    },
  };
}

function submit(socket, op, result = 'op') {
  socket.send({ type: 'op', op });
  return socket.next(message => message.type === result && (message.op?.id ?? message.opId) === op.id);
}

test('chart import, WebSocket edits and replay keep the canonical numeric payload and rights', async (t) => {
  const f = await fixture(t);
  for (const text of [undefined, '', noncanonical, invalidPie]) {
    const rejected = await f.importBoard([chartObject('invalid', text)]);
    assert.equal(rejected.status, 400);
    assert.equal(rejected.data.code, 'invalid_request');
  }

  const original = chartObject('curve', encode('line', 'Charge', [{ label: 'Avant', value: -10.5 }, { label: 'Après', value: 0 }]));
  const locked = chartObject('locked', original.text, { locked: true });
  const board = await f.board([original, locked]);
  const [writer, reader] = await Promise.all([board.open(f.editor), board.open(f.reader)]);
  const deniedCreate = { id: randomUUID(), kind: 'create', object: chartObject('extra', invalidPie) };
  assert.equal((await submit(writer, deniedCreate, 'error')).code, 'invalid_request');

  const next = encode('bar', 'Équilibre', [{ label: '<Valeur> & unité', value: 1000.000001 }]);
  assert.equal((await submit(reader, update(original.id, next, original.text), 'error')).code, 'forbidden');
  assert.equal((await submit(writer, update(locked.id, next, locked.text), 'error')).code, 'object_locked');
  assert.equal((await submit(writer, update(original.id, next), 'error')).code, 'invalid_request');
  assert.equal((await submit(writer, update(original.id, noncanonical, original.text), 'error')).code, 'invalid_request');
  assert.equal((await submit(writer, update(original.id, invalidPie, original.text), 'error')).code, 'invalid_request');
  assert.equal((await board.snapshot()).revision, 0);

  const accepted = update(original.id, next, original.text);
  const { expectedText, ...applied } = accepted;
  assert.equal(expectedText, original.text);
  assert.equal((await submit(writer, accepted)).revision, 1);
  assert.deepEqual((await reader.next(frame => frame.type === 'op' && frame.op.id === accepted.id)).op, applied);
  const stale = update(original.id, original.text, original.text);
  assert.equal((await submit(writer, stale, 'error')).code, 'text_changed');

  await f.restart();
  const resumed = await board.open(f.editor);
  assert.equal((await submit(resumed, accepted, 'ack')).revision, 1);
  assert.equal((await submit(resumed, { ...stale, expectedText: next }, 'error')).code, 'text_changed');
  const create = { id: randomUUID(), kind: 'create', object: chartObject('blank', encodeBoardChart(blankBoardChart())) };
  assert.deepEqual((await submit(resumed, create)).op, create);
  const saved = await board.snapshot();
  assert.equal(saved.revision, 2);
  assert.deepEqual(saved.objects.find(object => object.id === original.id), { ...original, text: applied.patch.text });
  assert.deepEqual(saved.objects.find(object => object.id === create.object.id), create.object);
});

test('FTS v6 reindexes only chart text under current board rights and copies preserve data privately', async (t) => {
  const f = await fixture(t);
  const source = chartObject('report', encodeBoardChart({ ...blankBoardChart(), kind: 'pie', title: 'Éphémère', series: 'Incidents', unit: 'secondes',
    rows: [{ label: 'Mésange', value: 987654321 }, { label: 'Héron', value: 0 }] }));
  const board = await f.board([source]);
  const copied = await f.call(f.owner, `${board.path}/duplicate`, 'POST');
  assert.equal(copied.status, 201);
  const copyId = copied.data.board.id;
  assert.equal((await f.call(f.reader, `/api/boards/${copyId}`)).status, 404);
  assert.deepEqual((await f.call(f.owner, `/api/boards/${copyId}`)).data.objects, [source]);

  async function checkSearch() {
    for (const term of ['ephemere', 'incidents', 'secondes', 'mesange']) {
      assert.deepEqual((await f.search(f.owner, term)).map(hit => hit.boardId).sort(), [board.id, copyId].sort());
      const allowed = await f.search(f.reader, term);
      assert.deepEqual(allowed.map(hit => [hit.boardId, hit.kind, hit.sourceId]), [[board.id, 'object', source.id]]);
      assert.doesNotMatch(allowed[0].excerpt, /monapp-chart|987654321/u);
    }
    for (const term of ['monapp', 'rows', 'kind', '987654321', 'pie']) assert.deepEqual(await f.search(f.owner, term), []);
    assert.deepEqual(await f.search(f.outsider, 'mesange'), []);
  }
  await checkSearch();
  await f.restart(() => {
    const db = new DatabaseSync(f.database.path);
    try {
      db.exec("DELETE FROM library_search_fts WHERE rowid IN (SELECT document_id FROM library_search_documents WHERE kind = 'object'); DELETE FROM library_search_documents WHERE kind = 'object'; UPDATE library_search_state SET version = 5 WHERE id = 1;");
    } finally { db.close(); }
  });
  await checkSearch();
  const editor = await board.open(f.editor);
  const next = encode('bar', 'Pluviométrie', [{ label: 'Orage', value: -1.5 }]);
  assert.equal((await submit(editor, update(source.id, next, source.text))).revision, 1);
  assert.deepEqual(await f.search(f.reader, 'mesange'), []);
  assert.deepEqual((await f.search(f.reader, 'orage')).map(hit => hit.sourceId), [source.id]);
});
