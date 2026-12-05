import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { parseTableText, serializeTableText } from '../../server/table-text.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const initialRows = [
  ['Nom', 'Suivi', 'Échéance', 'Total', 'Calcul'],
  ['Alpha', 'Avant', '2026-03-04', '4', '8'],
  ['Bêta', 'Voisin', '', '5', '10'],
];
const tableText = serializeTableText(initialRows);
const fields = ['text', 'text', 'date', 'decimal', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
fields[4].formula = [{ fieldId: fields[3].id }, '*', { constant: '2' }];
const rowLayout = { ids: [randomUUID(), randomUUID()], edges: [] };
const format = (basis, color = '#321675') => ({ version: 1, label: { basis, runs: [{ start: 0, end: 3, color, underline: true }] } });
const boardPath = id => `/api/boards/${id}`;
const update = (operation, properties) => ({ ...operation, id: randomUUID(), ...properties });

async function fixture(t) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app = await startServer(database.path, { staticDir: null });
  async function stop() {
    try { await Promise.all([...sockets].map(socket => socket.close())); }
    finally { sockets.clear(); await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Jo', 'Ari'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path, { cookie: actor.cookie, method, body,
    headers: { 'X-MonApp-Account': actor.id, ...headers },
  });
  const table = { id: randomUUID(), type: 'table', x: 10, y: 20, w: 400, h: 220, text: tableText };
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Cellules de recette', objects: [table] });
  assert.equal(imported.status, 201);
  const { board } = imported.data;
  const path = boardPath(board.id);
  async function grant(actor, role) {
    assert.equal((await call(owner, path + '/share', 'POST', { email: actor.email, role })).status, 200);
  }
  await grant(editor, 'editor');
  await grant(viewer, 'viewer');

  async function open(actor, { rich = true, cells = true, pin = true } = {}) {
    const query = [...(pin ? [['account', actor.id]] : []), ...(rich ? [['richText', '1']] : []),
      ...(cells ? [['richTextCells', '1']] : [])];
    const live = connectBoard(app.url, board.id, actor.cookie, query);
    sockets.add(live);
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    assert.equal(snapshot.richText?.cells, rich && cells && pin ? true : undefined);
    assert.equal(Object.hasOwn(snapshot, 'tableTextFormats'), rich && cells && pin);
    return { live, snapshot, scope: snapshot.draftScope };
  }

  async function readFields(actor = owner) {
    const response = await call(actor, `${path}/table-fields/${table.id}`, 'GET', undefined, { 'X-MonApp-Table-Relations': '1' });
    assert.equal(response.status, 200, response.data?.code);
    return response.data;
  }

  async function readScene() {
    const response = await call(owner, path);
    assert.equal(response.status, 200, response.data?.code);
    return response.data;
  }

  async function initialize(actor) {
    const operation = { id: randomUUID(), kind: 'update', objectId: table.id, expectedText: table.text,
      expectedTableFields: await readFields(), patch: { text: table.text, tableFields: fields, tableRowLayout: rowLayout } };
    send(actor, operation, 'op');
    const applied = await answer(actor, operation);
    assert.equal(applied.type, 'op', applied.code);
    return applied.revision;
  }

  return { database, owner, editor, viewer, table, path, call, open, grant, initialize, readFields, readScene,
    async restart(factory = startServer) { await stop(); app = await factory(database.path, { staticDir: null }); },
  };
}

function send(client, op, type = 'op-rich-cell', draftScope = client.scope) {
  client.live.send({ type, draftScope, op });
}

function answer(client, op) {
  return client.live.next(event => event.opId === op.id || (event.type === 'op' && event.op.id === op.id));
}

async function reject(client, op, code, type, scope) {
  send(client, op, type, scope);
  const failure = await client.live.next(event => event.type === 'error' && event.opId === op.id);
  assert.equal(failure.code, code, failure.message);
}

const cellCommand = (table, observedRevision, expectedTableFields, changes = {}) => ({
  id: randomUUID(), objectId: table.id, observedRevision, expectedTableFields,
  rowId: rowLayout.ids[0], columnId: fields[1].id, expectedText: 'Avant', expectedTextFormat: null,
  text: 'Après', textFormat: format('Après'), ...changes,
});

test('a guarded rich cell survives neighbour edits and row reorder while old clients see the canonical grid', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const author = await f.open(f.editor);
  const viewer = await f.open(f.viewer);
  const old = await f.open(f.owner, { cells: false });
  const unpinned = await f.open(f.owner, { pin: false });
  assert.deepEqual(owner.snapshot.tableTextFormats, []);
  const initialized = await f.initialize(owner);
  const state = await f.readFields();
  const operation = cellCommand(f.table, initialized, state);
  await reject(viewer, update(operation), 'forbidden');
  await reject(old, update(operation), 'invalid_request');
  await reject(unpinned, update(operation), 'invalid_request');
  await reject(author, update(operation), 'write_scope_changed', 'op-rich-cell', randomUUID());
  for (const columnId of [fields[2].id, fields[3].id, fields[4].id]) {
    await reject(author, update(operation, { columnId }), 'rich_cell_unavailable');
  }

  send(author, operation);
  const expected = { version: 1, cells: [{ rowId: operation.rowId, columnId: operation.columnId, format: operation.textFormat.label }] };
  const after = serializeTableText([initialRows[0], ['Alpha', 'Après', '2026-03-04', '4', '8'], initialRows[2]]);
  for (const client of [author, viewer, old, unpinned]) {
    const applied = await answer(client, operation);
    assert.equal(applied.type, 'op', applied.code);
    assert.equal(applied.revision, initialized + 1);
    assert.deepEqual(applied.op, { id: operation.id, kind: 'update', objectId: f.table.id, patch: { text: after } });
    assert.deepEqual(applied.tableRowLayout, rowLayout);
    if (client === author || client === viewer) assert.deepEqual(applied.tableTextFormat, expected);
    else assert.equal(Object.hasOwn(applied, 'tableTextFormat'), false);
  }
  assert.deepEqual((await f.readScene()).objects[0], { ...f.table, text: after });
  const archived = await f.call(f.owner, `${f.path}/native-archive`, 'GET', undefined, { 'X-MonApp-Native-Archive-Version': '3' });
  assert.equal(archived.status, 409);
  assert.equal(archived.data.code, 'native_archive_rich_cells_unavailable');
  const legacyArchive = await f.call(f.owner, `${f.path}/native-archive`);
  assert.equal(legacyArchive.status, 200);
  assert.equal(legacyArchive.data.objects[0].text, after);
  assert.equal(Object.hasOwn(legacyArchive.data, 'tableTextFormats'), false);
  const copy = await f.call(f.owner, `${f.path}/duplicate`, 'POST', {});
  assert.equal(copy.status, 409);
  assert.equal(copy.data.code, 'rich_cell_copy_unavailable');
  const editedRows = parseTableText(after);
  editedRows[1][0] = 'Alpha modifié';
  const reordered = serializeTableText([editedRows[0], editedRows[2], editedRows[1]]);
  const reorderedLayout = { ...rowLayout, ids: rowLayout.ids.toReversed() };
  const rank = { id: randomUUID(), kind: 'update', objectId: f.table.id, expectedText: after,
    expectedTableFields: state, patch: { text: reordered, tableFields: fields, tableRowLayout: reorderedLayout } };
  send(old, rank, 'op');
  assert.equal((await answer(author, rank)).revision, initialized + 2);
  send(author, operation);
  assert.deepEqual(await author.live.next(event => event.type === 'ack' && event.opId === operation.id), {
    type: 'ack', opId: operation.id, revision: initialized + 1, richCellTargetCurrent: true,
  });
  await reject(author, { ...operation, text: 'Altéré', textFormat: format('Altéré') }, 'operation_id_conflict');
  await reject(author, update(operation), 'rich_cell_changed');
  const freshState = await f.readFields();
  const changedRows = parseTableText(reordered);
  changedRows[2][1] = 'Version aplatie';
  await reject(old, update(rank, { expectedText: reordered, expectedTableFields: freshState,
    patch: { ...rank.patch, text: serializeTableText(changedRows) } }), 'rich_cell_edit_required', 'op');
  await reject(old, update(rank, { expectedText: reordered, expectedTableFields: freshState,
    patch: { ...rank.patch, tableRowLayout: { ...reorderedLayout, ids: [reorderedLayout.ids[0], randomUUID()] } } }), 'rich_cell_edit_required', 'op');
  await reject(old, { id: randomUUID(), kind: 'delete', objectId: f.table.id }, 'rich_cell_edit_required', 'op');
  assert.equal((await f.readScene()).revision, initialized + 2);
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try { assert.equal(db.prepare('SELECT count(*) AS count FROM board_object_preimages').get().count, 0); }
  finally { db.close(); }

  await f.restart();
  const reconnected = await f.open(f.editor);
  const legacy = await f.open(f.owner, { rich: false });
  assert.deepEqual(reconnected.snapshot.tableTextFormats, [{ objectId: f.table.id, format: expected }]);
  const clearing = update(operation, { observedRevision: initialized + 2, expectedTableFields: freshState,
    expectedText: 'Après', expectedTextFormat: operation.textFormat, textFormat: null });
  send(reconnected, clearing);
  const cleared = await answer(reconnected, clearing);
  assert.equal(cleared.type, 'op', cleared.code);
  assert.equal(cleared.revision, initialized + 3);
  assert.deepEqual(cleared.op.patch, {});
  assert.equal(cleared.tableTextFormat, null);
  assert.equal(Object.hasOwn(await answer(legacy, clearing), 'tableTextFormat'), false);
  assert.deepEqual((await f.open(f.viewer)).snapshot.tableTextFormats, []);
  const deletion = { id: randomUUID(), kind: 'delete', objectId: f.table.id };
  send(legacy, deletion, 'op');
  assert.equal((await answer(legacy, deletion)).revision, initialized + 4);
  const creation = { id: randomUUID(), kind: 'create', object: { ...f.table, text: reordered } };
  send(legacy, creation, 'op');
  assert.equal((await answer(legacy, creation)).revision, initialized + 5);
  assert.deepEqual((await f.readFields()).rowLayout, reorderedLayout);
  await reject(reconnected, update(clearing, { observedRevision: initialized + 5, expectedTextFormat: null }), 'object_replaced');
  send(reconnected, operation);
  assert.deepEqual(await reconnected.live.next(event => event.type === 'ack' && event.opId === operation.id), {
    type: 'ack', opId: operation.id, revision: initialized + 1, richCellTargetCurrent: false,
  });
  await f.grant(f.editor, 'viewer');
  const demoted = await f.open(f.editor);
  await reject(demoted, operation, 'forbidden');
  assert.equal((await f.readScene()).revision, initialized + 5);
});

test('a concurrent cell or canvas move can precede a write, but a change and reversion of its target cannot', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const other = await f.open(f.editor);
  const initialized = await f.initialize(owner);
  const state = await f.readFields();
  const first = cellCommand(f.table, initialized, state);
  const second = cellCommand(f.table, initialized, state, { rowId: rowLayout.ids[1], expectedText: 'Voisin',
    text: 'Autre cellule', textFormat: format('Autre cellule') });
  const move = { id: randomUUID(), kind: 'update', objectId: f.table.id, patch: { x: 120 } };
  send(owner, move, 'op');
  assert.equal((await answer(owner, move)).revision, initialized + 1);
  send(other, second);
  const neighbour = await answer(other, second);
  assert.equal(neighbour.type, 'op', neighbour.code);
  assert.equal(neighbour.revision, initialized + 2);
  send(owner, first);
  const committed = await answer(owner, first);
  assert.equal(committed.type, 'op', committed.code);
  assert.equal(committed.revision, initialized + 3);
  assert.equal(committed.tableTextFormat.cells.length, 2);

  const inverse = update(first, { observedRevision: committed.revision, expectedText: 'Après',
    expectedTextFormat: first.textFormat, text: 'Avant', textFormat: null });
  send(owner, inverse);
  const reversed = await answer(owner, inverse);
  assert.equal(reversed.type, 'op', reversed.code);
  assert.deepEqual(reversed.tableTextFormat.cells.map(cell => cell.rowId), [second.rowId]);

  await f.restart();
  const fresh = await f.open(f.owner);
  await reject(fresh, update(first), 'rich_cell_changed');
  const before = await f.readScene();
  assert.equal(before.revision, initialized + 4);
  assert.equal(before.objects[0].x, 120);
  assert.deepEqual(parseTableText(before.objects[0].text).slice(1).map(row => row[1]), ['Avant', 'Autre cellule']);
});

const predecessor = process.env.MONAPP_T008_PREVIOUS_SERVER;
test('the previous binary reads and moves the table but cannot discard a rich cell or its stable IDs', {
  skip: predecessor ? false : 'Set MONAPP_T008_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const initialized = await f.initialize(owner);
  const state = await f.readFields();
  const operation = cellCommand(f.table, initialized, state);
  send(owner, operation);
  const committed = await answer(owner, operation);
  assert.equal(committed.type, 'op', committed.code);
  const { createMonAppServer } = await import(pathToFileURL(resolve(predecessor)).href);
  await f.restart(async (dbPath, options) => {
    const app = createMonAppServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  });
  const old = await f.open(f.owner, { cells: false });
  assert.equal(old.snapshot.objects[0].text, committed.op.patch.text);
  const before = await f.readScene();
  const dropRows = { id: randomUUID(), kind: 'update', objectId: f.table.id, expectedText: committed.op.patch.text,
    expectedTableFields: state, patch: { text: committed.op.patch.text, tableFields: fields, tableRowLayout: null } };
  send(old, dropRows, 'op');
  assert.equal((await answer(old, dropRows)).type, 'error');
  const overwritten = parseTableText(committed.op.patch.text);
  overwritten[1][1] = 'Texte aplati';
  const erase = update(dropRows, { patch: { text: serializeTableText(overwritten), tableFields: fields, tableRowLayout: rowLayout } });
  send(old, erase, 'op');
  assert.equal((await answer(old, erase)).type, 'error');
  assert.equal((await f.readScene()).revision, before.revision);
  assert.deepEqual(await f.readFields(), state);
  const move = { id: randomUUID(), kind: 'update', objectId: f.table.id, patch: { x: 44 } };
  send(old, move, 'op');
  assert.equal((await answer(old, move)).revision, before.revision + 1);
  await f.restart();
  const modern = await f.open(f.owner);
  assert.deepEqual(modern.snapshot.tableTextFormats, [{ objectId: f.table.id, format: committed.tableTextFormat }]);
  assert.equal(modern.snapshot.objects[0].x, 44);
  const db = new DatabaseSync(f.database.path, { readOnly: true });
  try { assert.equal(db.prepare('SELECT count(*) AS count FROM board_rich_text_permits').get().count, 0); }
  finally { db.close(); }
});
