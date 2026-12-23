import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { test } from 'node:test';
import { serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const rows = [
  ['Projet', 'Montant', 'Échéance', 'Suivi'],
  ['Équipe Alpha', '1,25', '2024-02-29', 'Attente'],
  ['Équipe Bêta', '0', '2026-11-30', 'Confirmé'],
];
const originalText = serializeTableText(rows);
const withCell = (row, column, value) => serializeTableText(rows.map((cells, i) =>
  i === row ? cells.map((cell, j) => j === column ? value : cell) : cells));
const rectangularText = (order) => serializeTableText(rows.map(row => order.map(index => row[index])));
const table = (id, x = 10) => ({ id, type: 'table', x, y: 20, w: 450, h: 220, text: originalText });
const makeFields = () => ['text', 'decimal', 'date', 'text'].map(kind => ({ id: randomUUID(), kind }));
const fieldKind = (fields, column, kind) => fields.map((field, index) => index === column ? { ...field, kind } : field);
const update = (objectId, patch) => ({ id: randomUUID(), kind: 'update', objectId, patch });
const guarded = (objectId, previous, fields, text = originalText, expectedText = originalText) =>
  ({ ...update(objectId, { text, tableFields: fields }), expectedText, expectedTableFields: previous });

function result(response, status, code) {
  assert.equal(response.status, status, response.data?.code);
  if (code) assert.equal(response.data.code, code);
  return response.data;
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const connections = new Set();
  const start = () => startServer(database.path, { staticDir: null, secureCookies: false });
  let app;
  async function stop() {
    try { await Promise.all([...connections].map(socket => socket.close())); }
    finally { connections.clear(); await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  app = await start();
  const [owner, editor, reader, outsider] = await Promise.all([
    account(app.url, 'Lou Propriétaire des champs'), account(app.url, 'Ari Édition'),
    account(app.url, 'Noa Lecture'), account(app.url, 'Sam Autre tableau'),
  ]);
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body,
    headers: { Origin: app.url, 'X-MonApp-Account': actor.id },
  });
  const primary = table('grille-typee');
  const other = { id: 'note-temoin', type: 'sticky', x: 510, y: 20, w: 150, h: 98, text: 'Note indépendante' };
  const { board } = result(await call(owner, '/api/boards/import', 'POST', { name: 'Grille de recette T172', objects: [primary, other] }), 201);
  const path = `/api/boards/${board.id}`;
  for (const [actor, role] of [[editor, 'editor'], [reader, 'viewer']]) {
    result(await call(owner, path + '/share', 'POST', { email: actor.email, role }), 200);
  }
  return { owner, editor, reader, outsider, primary, other,
    async open(actor) {
      const live = connectBoard(app.url, board.id, actor.cookie);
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
    async fields(actor, id = primary.id, status = 200) {
      return result(await call(actor, path + '/table-fields/' + encodeURIComponent(id)), status);
    },
    async scene() {
      const { revision, objects } = result(await call(reader, path), 200);
      return { revision, objects };
    },
    async changeRole(actor, role) {
      return result(await call(owner, path + '/share', 'POST', { email: actor.email, role }), 200);
    },
    async restart() { await stop(); app = await start(); },
  };
}

async function submit(client, op, type = 'op') {
  client.live.send({ type: 'op', op, draftScope: client.scope });
  return client.live.next(event => event.type === type && (event.op?.id ?? event.opId) === op.id);
}

async function reject(client, op, code) {
  assert.equal((await submit(client, op, 'error')).code, code);
}

function assertTypedCommit(event, { op, revision, userId, fields }) {
  const published = { id: op.id, kind: 'update', objectId: op.objectId, patch: { text: op.patch.text } };
  assert.deepEqual(event, { type: 'op', op: published, revision, userId, tableFields: fields });
}

test('typed table metadata is guarded independently of the text and survives column moves and restart', { timeout: 22_000 }, async t => {
  const f = await fixture(t);
  const id = f.primary.id;
  const [owner, editor, reader] = await Promise.all([f.open(f.owner), f.open(f.editor), f.open(f.reader)]);
  const before = await f.scene();
  const initial = await f.fields(f.owner);
  assert.ok(Number.isSafeInteger(initial.generation) && initial.generation < 0);
  assert.deepEqual(initial, { generation: initial.generation, fields: null });
  assert.deepEqual(await f.fields(f.reader), initial);
  await f.fields(f.outsider, id, 404);
  await f.fields(f.owner, f.other.id, 404);

  const fields = makeFields();
  await reject(reader, guarded(id, initial, fields), 'forbidden');
  assert.deepEqual(await f.scene(), before);
  assert.deepEqual(await reader.drain(), []);
  const activate = guarded(id, initial, fields);
  const first = await submit(owner, activate);
  const publishedFields = { generation: initial.generation, fields };
  assertTypedCommit(first, { op: activate, revision: 1, userId: f.owner.id, fields: publishedFields });
  assert.deepEqual(await reader.drain(), [first]);
  assert.deepEqual(await f.fields(f.reader), publishedFields);
  assert.deepEqual(await f.scene(), { revision: 1, objects: before.objects });

  const plain = { ...update(id, { text: withCell(1, 3, 'Modification ancienne') }), expectedText: originalText };
  const wrongKind = fieldKind(fields, 1, 'boolean');
  const duplicateId = fields.map((field, index) => index === 2 ? { ...field, id: fields[1].id } : field);
  const invalidId = fields.map((field, index) => index === 2 ? { ...field, id: 'pas-un-uuid' } : field);
  for (const rejected of [
    plain,
    guarded(id, publishedFields, wrongKind),
    guarded(id, publishedFields, duplicateId),
    guarded(id, publishedFields, invalidId),
    guarded(id, publishedFields, fields.slice(0, -1)),
    guarded(id, publishedFields, fields, 'monapp-table/1\n{"lignes":"forme invalide"}'),
    guarded(id, publishedFields, fields, 'Ancienne représentation sans grille tabulaire'),
    guarded(id, publishedFields, fields, withCell(1, 1, 'deux')),
    guarded(id, publishedFields, fields, withCell(1, 2, '2023-02-29')),
  ]) {
    await reject(editor, rejected, 'invalid_request');
  }
  await reject(editor, guarded(id, publishedFields, fields, originalText, withCell(1, 3, 'Version périmée')), 'text_changed');
  assert.deepEqual(await f.fields(f.reader), publishedFields);
  assert.deepEqual(await f.scene(), { revision: 1, objects: before.objects });
  assert.deepEqual(await reader.drain(), []);

  assert.deepEqual(await submit(owner, activate, 'ack'), { type: 'ack', opId: activate.id, revision: 1 });
  await reject(owner, { ...activate, patch: { ...activate.patch, tableFields: fieldKind(fields, 1, 'text') } }, 'operation_id_conflict');
  assert.deepEqual(await reader.drain(), []);

  const [competingLeft, competingRight] = await Promise.all([f.fields(f.owner), f.fields(f.editor)]);
  assert.deepEqual(competingLeft, competingRight);
  const editorFields = fieldKind(fields, 1, 'text');
  const winningUpdate = guarded(id, competingRight, editorFields);
  const losingUpdate = guarded(id, competingLeft, fieldKind(fields, 2, 'text'));
  const winner = await submit(editor, winningUpdate);
  const afterWinner = { generation: initial.generation, fields: editorFields };
  assertTypedCommit(winner, { op: winningUpdate, revision: 2, userId: f.editor.id, fields: afterWinner });
  await reject(owner, losingUpdate, 'table_fields_changed');
  assert.deepEqual(await reader.drain(), [winner]);
  assert.deepEqual(await f.fields(f.reader), afterWinner);
  assert.deepEqual(await f.scene(), { revision: 2, objects: before.objects });

  const order = [2, 0, 1, 3];
  const movedText = rectangularText(order);
  const movedFields = order.map(index => editorFields[index]);
  const move = guarded(id, afterWinner, movedFields, movedText);
  const moved = await submit(owner, move);
  const finalState = { generation: initial.generation, fields: movedFields };
  assertTypedCommit(moved, { op: move, revision: 3, userId: f.owner.id, fields: finalState });
  assert.deepEqual(await reader.drain(), [moved]);
  assert.deepEqual(await f.fields(f.reader), finalState);
  const finalScene = { revision: 3, objects: [{ ...f.primary, text: movedText }, f.other] };
  assert.deepEqual(await f.scene(), finalScene);

  await f.restart();
  assert.deepEqual(await f.fields(f.reader), finalState);
  assert.deepEqual(await f.scene(), finalScene);
  const [reopenedOwner, reopenedReader] = await Promise.all([f.open(f.owner), f.open(f.reader)]);
  assert.equal(reopenedOwner.scope, owner.scope);
  assert.deepEqual(await submit(reopenedOwner, move, 'ack'), { type: 'ack', opId: move.id, revision: 3 });
  await reject(reopenedOwner, losingUpdate, 'table_fields_changed');
  assert.deepEqual(await reopenedReader.drain(), []);
  assert.deepEqual(await f.scene(), finalScene);
});

test('table field guards honor the lock and object generation even after the same identifier and text return', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const id = f.primary.id;
  const [owner, editor] = await Promise.all([f.open(f.owner), f.open(f.editor)]);
  const initial = await f.fields(f.editor);
  const fields = makeFields();
  const staleGeneration = guarded(id, initial, fields);
  assert.equal((await submit(owner, update(id, { locked: true }))).revision, 1);
  await reject(editor, guarded(id, initial, fields), 'object_locked');
  assert.deepEqual(await f.fields(f.reader), initial);
  assert.equal((await f.scene()).revision, 1);

  assert.equal((await submit(owner, update(id, { locked: false }))).revision, 2);
  assert.equal((await submit(owner, { id: randomUUID(), kind: 'delete', objectId: id })).revision, 3);
  await f.fields(f.reader, id, 404);
  const replacement = table(id, 85);
  assert.equal((await submit(owner, { id: randomUUID(), kind: 'create', object: replacement })).revision, 4);
  const current = await f.fields(f.reader);
  assert.deepEqual(current, { generation: 4, fields: null });
  await reject(editor, staleGeneration, 'table_fields_changed');
  assert.deepEqual(await f.fields(f.reader), current);
  assert.equal((await f.scene()).revision, 4);

  const propose = guarded(id, current, fields);
  const committed = await submit(editor, propose);
  const typed = { generation: 4, fields };
  assertTypedCommit(committed, { op: propose, revision: 5, userId: f.editor.id, fields: typed });
  assert.deepEqual(await f.fields(f.reader), typed);
  const clear = guarded(id, typed, null);
  assertTypedCommit(await submit(editor, clear), { op: clear, revision: 6, userId: f.editor.id, fields: current });
  assert.deepEqual(await f.fields(f.reader), current);
  const legacy = { ...update(id, { text: withCell(1, 3, 'Modification après retrait des types') }), expectedText: originalText };
  assert.equal((await submit(owner, legacy)).revision, 7);
  const final = await f.scene();
  assert.equal(final.revision, 7);
  assert.deepEqual(final.objects.find(object => object.id === id), { ...replacement, text: legacy.patch.text });
  const delayed = guarded(id, current, fields, legacy.patch.text, legacy.patch.text);
  await f.changeRole(f.editor, 'viewer');
  await editor.live.next(event => event.type === 'members' && event.members.some(member => member.userId === f.editor.id && member.role === 'viewer'));
  await reject(editor, delayed, 'write_scope_changed');
  await reject({ live: editor.live }, { ...delayed, id: randomUUID() }, 'forbidden');
  assert.deepEqual(await f.fields(f.editor), current);
  assert.deepEqual(await f.scene(), final);
});

test('content and look of a typed grid are stored, published and undone as one operation', { timeout: 16_000 }, async t => {
  const f = await fixture(t);
  const id = f.primary.id;
  const [owner, reader] = await Promise.all([f.open(f.owner), f.open(f.reader)]);
  const initial = await f.fields(f.owner);
  const fields = makeFields();
  await submit(owner, guarded(id, initial, fields));
  await reader.drain();
  const typed = { generation: initial.generation, fields };
  const text = serializeTableText([...rows, ['', '', '', '']]);
  const look = { points: [{ x: 200 * 256 + 255, y: 0xff0000 }], y: 5, h: 293, fontSize: 18 };
  const together = guarded(id, typed, fields, text);
  Object.assign(together.patch, look);

  for (const patch of [{ stroke: '#ff0000' }, { locked: true }, { opacity: 0.5 }]) {
    await reject(owner, { ...together, id: randomUUID(), patch: { ...together.patch, ...patch } }, 'invalid_request');
  }
  await reject(reader, { ...together, id: randomUUID() }, 'forbidden');
  await reject(owner, { ...together, id: randomUUID(), expectedText: withCell(1, 3, 'Périmé') }, 'text_changed');
  assert.deepEqual(await reader.drain(), []);

  const commit = await submit(owner, together);
  assert.deepEqual(commit.op.patch, { text, ...look }, 'les colonnes ne partent pas avec l’aspect');
  assert.deepEqual(await reader.drain(), [commit]);
  assert.deepEqual((await f.scene()).objects[0], { ...f.primary, text, ...look });
  assert.deepEqual(await f.fields(f.reader), typed);

  const back = guarded(id, typed, fields, originalText, text);
  Object.assign(back.patch, { points: [], y: f.primary.y, h: f.primary.h, fontSize: 15 });
  await submit(owner, back);
  await f.restart();
  const { text: restored, y, h, points = [] } = (await f.scene()).objects[0];
  assert.deepEqual({ text: restored, y, h, points }, { text: originalText, y: f.primary.y, h: f.primary.h, points: [] });
});
