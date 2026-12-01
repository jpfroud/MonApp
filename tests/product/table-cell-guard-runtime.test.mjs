import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const table = (id, text, x = 10) => ({ id, type: 'table', x, y: 20, w: 420, h: 190, ...(text !== undefined && { text }) });
const grid = serializeTableText([['Dossier', 'Avis'], ['Zèbre', 'Ordinaire'], ['Éclat', 'À relire']]);
const reviewed = serializeTableText([['Dossier', 'Avis'], ['Zèbre', 'Relu'], ['Éclat', 'À relire']]);
const draft = serializeTableText([['Dossier', 'Avis'], ['Zèbre', 'Ordinaire'], ['Éclat', 'Proposition conservée']]);
const oldGrid = 'Ancienne grille lisible';
const malformedGrid = 'monapp-table/1\n[["cassé"],[]]';
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const guarded = (objectId, expectedText, text) => ({ ...update(objectId, { text }), expectedText });

async function fixture(t, extra = []) {
  const database = await temporaryDatabase();
  const connections = new Set();
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  let app = await start();
  async function stop() {
    try { await Promise.all([...connections].map(socket => socket.close())); }
    finally { connections.clear(); await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, reader] = await Promise.all(['Lou Propriétaire', 'Ari Édition', 'Noa Lecture'].map(name => account(app.url, name)));
  const call = (actor, path, method, body) => request(app.url, path, { cookie: actor.cookie, method, body });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Grilles à relire', objects: [table('main', grid), table('legacy', oldGrid, 480), table('empty', undefined, 960), ...extra] });
  assert.equal(imported.status, 201, imported.data.code);
  const id = imported.data.board.id;
  const path = `/api/boards/${id}`;
  for (const [actor, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    const grant = await call(owner, `${path}/share`, 'POST', { email: actor.email, role });
    assert.equal(grant.status, 200, grant.data.code);
  }
  return { owner, editor, reader,
    boardRequest(actor, suffix, method, body) { return call(actor, path + suffix, method, body); },
    readBoard(actor, boardId) { return call(actor, '/api/boards/' + boardId); },
    async open(actor) {
      const live = connectBoard(app.url, id, actor.cookie);
      connections.add(live);
      const commits = [];
      live.socket.on('message', raw => {
        const event = JSON.parse(raw.toString());
        if (event.type === 'op' || event.type === 'ops') commits.push(event);
      });
      await live.open;
      const { draftScope: scope } = await live.next(event => event.type === 'snapshot');
      return { live, scope, async drain() {
        const marker = Buffer.from(randomUUID());
        const pong = once(live.socket, 'pong', { signal: AbortSignal.timeout(4_000) });
        live.socket.ping(marker);
        assert.deepEqual((await pong)[0], marker);
        return commits.splice(0);
      } };
    },
    async snapshot() {
      const response = await call(reader, path);
      assert.equal(response.status, 200);
      const { objects, revision } = response.data;
      return { objects, revision };
    },
    journal(id) {
      const db = new DatabaseSync(database.path, { readOnly: true });
      try {
        const row = db.prepare('SELECT payload FROM board_operations WHERE operation_id = ?').get(id);
        return row && JSON.parse(row.payload);
      }
      finally { db.close(); }
    },
    async restart() { await stop(); app = await start(); },
  };
}

async function submit(client, op, type = 'op') {
  client.live.send({ type: 'op', op, draftScope: client.scope });
  return client.live.next(event => event.type === type && (event.op?.id ?? event.opId) === op.id);
}

test('table text requires a current comparison and preserves the first editor’s committed cells', { timeout: 19_000 }, async t => {
  const f = await fixture(t);
  const [first, second, reader] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.reader)]);
  const initial = await f.snapshot();
  assert.deepEqual(initial, { revision: 0, objects: [table('main', grid), table('legacy', oldGrid, 480), table('empty', undefined, 960)] });
  assert.equal((await submit(reader, guarded('main', grid, draft), 'error')).code, 'forbidden');
  assert.equal((await submit(first, update('main', { text: draft }), 'error')).code, 'invalid_request');
  const malformed = guarded('main', grid, malformedGrid);
  assert.equal((await submit(first, malformed, 'error')).code, 'invalid_request');
  assert.equal(f.journal(malformed.id), undefined);
  assert.deepEqual(await f.snapshot(), initial);
  assert.deepEqual(await reader.drain(), []);

  const winning = guarded('main', grid, reviewed);
  const losing = guarded('main', grid, draft);
  const committed = await submit(second, winning);
  const { expectedText, ...publicOperation } = winning;
  assert.deepEqual(committed, { type: 'op', revision: 1, userId: f.editor.id, op: publicOperation });
  assert.deepEqual(await reader.drain(), [committed]);
  assert.deepEqual(f.journal(winning.id), {
    ...publicOperation, expectedTextHash: createHash('sha256').update(JSON.stringify(expectedText)).digest('hex'),
  });
  assert.equal((await submit(first, losing, 'error')).code, 'text_changed');
  assert.deepEqual(await reader.drain(), []);
  const saved = { revision: 1, objects: [table('main', reviewed), ...initial.objects.slice(1)] };
  assert.deepEqual(await f.snapshot(), saved);

  await f.restart();
  const [reopenedFirst, reopenedSecond, reopenedReader] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.reader)]);
  assert.equal(reopenedSecond.scope, second.scope);
  assert.deepEqual(await submit(reopenedSecond, winning, 'ack'), { type: 'ack', opId: winning.id, revision: 1 });
  assert.deepEqual(await f.snapshot(), saved);
  assert.deepEqual(await reopenedReader.drain(), []);

  await submit(reopenedSecond, guarded('main', reviewed, grid));
  assert.equal((await submit(reopenedFirst, losing, 'error')).code, 'text_changed');
  assert.equal((await f.snapshot()).revision, 2);
  assert.equal((await submit(reopenedFirst, guarded('main', grid, draft))).revision, 3);
  assert.equal((await submit(reopenedSecond, update('main', { x: 120 }))).revision, 4);
  const final = await f.snapshot();
  assert.equal(final.revision, 4);
  assert.deepEqual(final.objects, [table('main', draft, 120), ...initial.objects.slice(1)]);
});

test('legacy and absent table text can be replaced using their exact original value', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const [writer, reader] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  const before = await f.snapshot();
  assert.equal((await submit(writer, guarded('legacy', null, grid), 'error')).code, 'text_changed');
  assert.equal((await submit(writer, guarded('empty', '', grid), 'error')).code, 'text_changed');
  assert.deepEqual(await f.snapshot(), before);
  assert.deepEqual(await reader.drain(), []);
  assert.equal((await submit(writer, guarded('legacy', oldGrid, grid))).revision, 1);
  assert.equal((await submit(writer, guarded('empty', null, reviewed))).revision, 2);
  const after = await f.snapshot();
  assert.deepEqual(after, { revision: 2, objects: [table('main', grid), table('legacy', grid, 480), table('empty', reviewed, 960)] });
});

test('a malformed table write rolls back the preceding valid write in an atomic batch', { timeout: 14_000 }, async t => {
  const f = await fixture(t);
  const [writer, reader] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  const before = await f.snapshot();
  const id = randomUUID();
  const first = guarded('legacy', oldGrid, grid);
  const malformed = guarded('main', grid, malformedGrid);
  const send = (batchId, operations) => writer.live.send({ type: 'op-batch', id: batchId, operations, draftScope: writer.scope });
  send(id, [first, malformed]);
  const failure = await writer.live.next(event => event.type === 'batch-error' && event.id === id);
  assert.equal(failure.code, 'invalid_request');
  assert.deepEqual(await f.snapshot(), before);
  assert.equal(f.journal(first.id), undefined);
  assert.equal(f.journal(malformed.id), undefined);
  assert.deepEqual(await reader.drain(), []);

  const corrected = guarded('main', grid, reviewed);
  send(randomUUID(), [guarded('legacy', oldGrid, grid), corrected]);
  const committed = await reader.live.next(event => event.type === 'op' && event.op.id === corrected.id);
  assert.equal(committed.revision, 2);
  assert.deepEqual(await f.snapshot(), {
    revision: 2, objects: [table('main', reviewed), table('legacy', grid, 480), before.objects[2]],
  });
});

test('an old malformed table stays readable, movable and recoverable and can be repaired', { timeout: 19_000 }, async t => {
  const historical = table('historique', malformedGrid, 1440);
  const f = await fixture(t, [historical]);
  const [writer, reader] = await Promise.all([f.open(f.editor), f.open(f.reader)]);
  const readHistorical = async () => (await f.snapshot()).objects.find(object => object.id === historical.id);
  assert.deepEqual(await readHistorical(), historical);

  const moved = { ...historical, x: 1500, fill: '#abcdef' };
  assert.equal((await submit(writer, update(historical.id, { x: moved.x, fill: moved.fill }))).revision, 1);
  assert.deepEqual(await readHistorical(), moved);
  assert.equal((await reader.drain()).length, 1);

  const duplicate = await f.boardRequest(f.owner, '/duplicate', 'POST', { name: 'Copie du tableau historique' });
  assert.equal(duplicate.status, 201, duplicate.data.code);
  const copiedBoard = await f.readBoard(f.owner, duplicate.data.board.id);
  assert.equal(copiedBoard.status, 200);
  assert.deepEqual(copiedBoard.data.objects.find(object => object.id === historical.id), moved);

  const archived = await f.boardRequest(f.owner, '/versions', 'POST', { name: 'Avant la réparation' });
  assert.equal(archived.status, 201, archived.data.code);
  assert.equal(archived.data.version.revision, 1);
  assert.equal((await submit(writer, guarded(historical.id, null, grid), 'error')).code, 'text_changed');
  assert.deepEqual(await readHistorical(), moved);
  assert.deepEqual(await reader.drain(), []);

  const validText = 'monapp-table/1\n [ ["Dossier", "Avis"], ["Zèbre", "Relu"] ] ';
  assert.equal((await submit(writer, guarded(historical.id, malformedGrid, validText))).revision, 2);
  assert.deepEqual(await readHistorical(), { ...moved, text: validText });
  const restored = await f.boardRequest(f.owner, '/versions/' + archived.data.version.id, 'POST', { name: 'Restauration du tableau historique' });
  assert.equal(restored.status, 201, restored.data.code);
  const restoredBoard = await f.readBoard(f.owner, restored.data.board.id);
  assert.equal(restoredBoard.status, 200);
  assert.deepEqual(restoredBoard.data.objects.find(object => object.id === historical.id), moved);
  assert.deepEqual(await readHistorical(), { ...moved, text: validText });
});
