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

async function fixture(t, options = {}) {
  const database = await temporaryDatabase();
  const sockets = new Set();
  let app = await startServer(database.path, { staticDir: null, ...options });
  async function stop() {
    try { await Promise.all([...sockets].map(socket => socket.close())); }
    finally { sockets.clear(); await app?.close(); app = undefined; }
  }
  t.after(async () => { try { await stop(); } finally { await database.close(); } });
  const [owner, editor, viewer] = await Promise.all(['Lou', 'Jo', 'Ari'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body, headers = {}) => request(app.url, path, { cookie: actor.cookie, method, body,
    headers: { 'X-Canevif-Account': actor.id, ...headers },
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

  async function open(actor, { rich = true, cells = true, lists = false, links = false, pin = true, copies = false, boardId = board.id } = {}) {
    const query = [...(pin ? [['account', actor.id]] : []), ...(rich ? [['richText', '1']] : []),
      ...(cells ? [['richTextCells', '1']] : []), ...(lists ? [['richTextCellLists', '1']] : []), ...(links ? [['richTextCellLinks', '1']] : []),
      ...(copies ? [['tableIndependentCopies', '1']] : [])];
    const live = connectBoard(app.url, boardId, actor.cookie, query);
    sockets.add(live);
    await live.open;
    const snapshot = await live.next(event => event.type === 'snapshot');
    assert.equal(snapshot.richText?.cells, rich && cells && pin ? true : undefined);
    assert.equal(Object.hasOwn(snapshot, 'tableTextFormats'), rich && cells && pin);
    return { live, snapshot, scope: snapshot.draftScope };
  }

  async function readFields(actor = owner, tableBoard = path) {
    const response = await call(actor, `${tableBoard}/table-fields/${table.id}`, 'GET', undefined, { 'X-Canevif-Table-Relations': '1' });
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
    async restart(factory = startServer) { await stop(); app = await factory(database.path, { staticDir: null, ...options }); },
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

function listedCell(value) {
  let start = 0;
  const list = value.split('\n').map(line => {
    const item = { start, kind: 'ordered', depth: 1 };
    start += line.length + 1;
    return item;
  });
  return { version: 1, label: { ...format(value).label, list } };
}

test('ordinary object creation only copies the grid body and ordinary deletion protects rich cells', async t => {
  const f = await fixture(t);
  const current = await f.open(f.owner, { lists: true, links: true });
  const initialized = await f.initialize(current);
  const cell = cellCommand(f.table, initialized, await f.readFields());
  send(current, cell);
  const formatted = await answer(current, cell);
  assert.equal(formatted.type, 'op', formatted.code);
  assert.ok(formatted.tableTextFormat.cells.length > 0);

  const old = await f.open(f.owner, { rich: false });
  const body = old.snapshot.objects.find(object => object.id === f.table.id);
  assert.equal(Object.hasOwn(body, 'tableFields'), false);
  assert.equal(Object.hasOwn(body, 'tableTextFormats'), false);
  const copy = { ...body, id: randomUUID(), x: body.x + 28, y: body.y + 28, locked: false };
  const creation = { id: randomUUID(), kind: 'create', object: copy };
  send(old, creation, 'op');
  const created = await answer(old, creation);
  assert.equal(created.revision, formatted.revision + 1);
  assert.equal(created.op.object.text, body.text);
  const copied = await f.call(f.owner, `${f.path}/table-fields/${copy.id}`, 'GET', undefined, { 'X-Canevif-Table-Relations': '1' });
  assert.equal(copied.status, 200);
  assert.deepEqual(copied.data, { generation: created.revision, fields: null });
  const after = await f.open(f.owner, { lists: true, links: true });
  assert.deepEqual(after.snapshot.tableTextFormats, [{ objectId: body.id, format: formatted.tableTextFormat }]);

  const deletion = { id: randomUUID(), kind: 'delete', objectId: body.id };
  await reject(old, deletion, 'rich_cell_edit_required', 'op');
  assert.equal((await f.readScene()).revision, created.revision);
});

test('independent table copy negotiates writes per connection and projects ordinary operations to legacy peers', async t => {
  const f = await fixture(t);
  const capable = { lists: true, links: true, copies: true };
  const [owner, legacyEditor, partial, plain, viewer, unpinned] = await Promise.all([
    f.open(f.owner, capable), f.open(f.editor, { ...capable, copies: false }), f.open(f.editor, { lists: true, copies: true }),
    f.open(f.viewer, { rich: false }), f.open(f.viewer, capable), f.open(f.editor, { ...capable, pin: false }),
  ]);
  assert.equal(owner.snapshot.tableIndependentCopies, true);
  assert.equal(viewer.snapshot.tableIndependentCopies, true);
  for (const client of [legacyEditor, partial, plain, unpinned]) assert.equal(Object.hasOwn(client.snapshot, 'tableIndependentCopies'), false);

  const revision = await f.initialize(owner);
  const formatted = listedCell('Plan\nSuite');
  formatted.label.runs[0].link = 'https://links.example.test/copie-grille';
  const cell = cellCommand(f.table, revision, await f.readFields(), { text: 'Plan\nSuite', textFormat: formatted });
  send(owner, cell);
  const saved = await answer(owner, cell);
  assert.equal(saved.type, 'op', saved.code);
  const command = { action: 'copy', id: randomUUID(), draftScope: owner.scope, sourceId: f.table.id,
    sourceGeneration: (await f.readFields()).generation, observedRevision: saved.revision, objectId: randomUUID() };
  const copy = (client, input) => client.live.send({ type: 'table-independent-copy', command: input });
  async function refuses(client, code, changes = {}) {
    const request = { ...command, draftScope: client.scope ?? owner.scope, id: randomUUID(), ...changes };
    copy(client, request);
    const failure = await client.live.next(event => event.type === 'error' && event.opId === request.id);
    assert.equal(failure.code, code, failure.message);
  }
  await refuses(legacyEditor, 'invalid_request');
  await refuses(partial, 'invalid_request');
  await refuses(unpinned, 'invalid_request');
  await refuses(viewer, 'forbidden');
  await refuses(owner, 'write_scope_changed', { draftScope: randomUUID() });

  const started = await f.call(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  assert.equal(started.status, 200);
  await refuses(owner, 'table_copy_workshop_unavailable');
  assert.equal((await f.call(f.owner, `${f.path}/private-workshop`, 'POST', { action: 'close', roundId: started.data.round.id })).status, 200);
  assert.equal((await f.readScene()).revision, saved.revision);

  copy(owner, command);
  const committed = await answer(owner, command);
  const copied = committed.op.object;
  assert.equal(copied.id, command.objectId);
  assert.equal(committed.revision, saved.revision + 1);
  assert.deepEqual(committed.tableTextFormat, saved.tableTextFormat);
  assert.deepEqual(committed.tableRowLayout, rowLayout);
  assert.deepEqual((await answer(legacyEditor, command)).tableTextFormat, saved.tableTextFormat);
  assert.deepEqual((await answer(viewer, command)).tableTextFormat, saved.tableTextFormat);
  const projected = await answer(partial, command);
  assert.equal(projected.tableTextFormat.cells[0].format.runs[0].link, undefined);
  assert.deepEqual(projected.tableTextFormat.cells[0].format.list, formatted.label.list);
  const old = await answer(plain, command);
  assert.deepEqual(old.op.object, copied);
  assert.equal(Object.hasOwn(old, 'tableTextFormat'), false);
  assert.equal(Object.hasOwn(old.op, 'tableIndependentCopy'), false);
  const confirmation = await owner.live.next(event => event.type === 'table-independent-copy-ack' && event.receipt.id === command.id);
  assert.deepEqual(confirmation.receipt, { id: command.id, action: 'copy', objectId: copied.id, generation: committed.revision, revision: committed.revision });
  await assert.rejects(legacyEditor.live.next(event => event.type === 'table-independent-copy-ack', 120), /timed out/u);

  const reconnected = await f.open(f.owner, capable);
  copy(reconnected, command);
  assert.deepEqual(await reconnected.live.next(event => event.type === 'table-independent-copy-ack'), confirmation);
  assert.equal((await f.readScene()).revision, committed.revision);

  const transfer = await f.call(f.owner, `${f.path}/ownership`, 'POST', { userId: f.editor.id });
  assert.equal(transfer.status, 200);
  const newOwner = await f.open(f.editor, capable);
  assert.equal(newOwner.snapshot.board.role, 'owner');
  const foreignUndo = { action: 'undo', id: randomUUID(), draftScope: newOwner.scope, previousId: command.id };
  copy(newOwner, foreignUndo);
  const refusal = await newOwner.live.next(event => event.type === 'error' && event.opId === foreignUndo.id);
  assert.equal(refusal.code, 'table_copy_changed');
  assert.equal((await f.readScene()).revision, committed.revision);
});

test('independent table copy delivers its revision before the receipt when the room batches operations', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, { lists: true, links: true, copies: true });
  await Promise.all(Array.from({ length: 23 }, () => f.open(f.viewer, { rich: false })));
  const revision = await f.initialize(owner);
  const objectId = randomUUID();
  const id = randomUUID();
  const order = [];
  owner.live.socket.on('message', raw => {
    const message = JSON.parse(raw.toString());
    if (message.type === 'op') order.push(['operation', message.op.id]);
    if (message.type === 'ops') order.push(...message.operations.map(({ op }) => ['operation', op.id]));
    if (message.type === 'table-independent-copy-ack') order.push(['receipt', message.receipt.id]);
  });
  const scope = owner.scope;
  owner.live.send({ type: 'table-independent-copy', command: { action: 'copy', id, draftScope: scope, sourceId: f.table.id,
    sourceGeneration: (await f.readFields()).generation, observedRevision: revision, objectId } });
  await owner.live.next(event => event.type === 'table-independent-copy-ack' && event.receipt.id === id);
  assert.deepEqual(order.filter(([, operationId]) => operationId === id), [['operation', id], ['receipt', id]]);

  const undoId = randomUUID();
  owner.live.send({ type: 'table-independent-copy', command: { action: 'undo', id: undoId, draftScope: scope, previousId: id } });
  await owner.live.next(event => event.type === 'table-independent-copy-ack' && event.receipt.id === undoId);
  assert.deepEqual(order.filter(([, operationId]) => operationId === undoId), [['operation', undoId], ['receipt', undoId]]);
});

test('cell lists are negotiated on live reads while a historical editor cannot flatten a listed cell', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, { lists: true });
  const old = await f.open(f.editor);
  const viewer = await f.open(f.viewer, { lists: true });
  const withoutCells = await f.open(f.owner, { cells: false, lists: true });
  assert.equal(owner.snapshot.richText.cellLists, true);
  assert.equal(viewer.snapshot.richText.cellLists, true);
  assert.equal(old.snapshot.richText.cellLists, undefined);
  assert.equal(withoutCells.snapshot.richText.cellLists, undefined);
  const revision = await f.initialize(owner);
  const text = 'Plan\nSuite';
  const command = cellCommand(f.table, revision, await f.readFields(), { text, textFormat: listedCell(text) });
  await reject(old, update(command), 'invalid_request');
  await reject(viewer, update(command), 'forbidden');
  send(owner, command);
  const saved = await answer(owner, command);
  assert.equal(saved.type, 'op', saved.code);
  assert.deepEqual((await answer(viewer, command)).tableTextFormat, saved.tableTextFormat);
  const legacy = (await answer(old, command)).tableTextFormat;
  assert.deepEqual(legacy.cells[0].format, format(text).label);
  assert.equal(Object.hasOwn(await answer(withoutCells, command), 'tableTextFormat'), false);

  const overwritten = update(command, { observedRevision: saved.revision, expectedText: text, expectedTextFormat: format(text),
    text: 'Texte aplati', textFormat: null });
  await reject(old, overwritten, 'rich_cell_changed');
  assert.equal((await f.readScene()).revision, saved.revision);
  const neighbour = update(command, { observedRevision: saved.revision, rowId: rowLayout.ids[1],
    expectedText: 'Voisin', expectedTextFormat: null, text: 'Voisin', textFormat: format('Voisin') });
  send(old, neighbour);
  assert.equal((await answer(old, neighbour)).type, 'op');
  assert.deepEqual((await answer(owner, neighbour)).tableTextFormat.cells.find(cell => cell.rowId === command.rowId).format, command.textFormat.label);
  const oldSnapshot = (await f.open(f.owner)).snapshot;
  assert.deepEqual(oldSnapshot.tableTextFormats[0].format.cells.find(cell => cell.rowId === command.rowId).format, format(text).label);
  const native = await f.call(f.owner, f.path + '/native-archive', 'GET', undefined,
    { 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Cell-Formats': '1' });
  assert.equal(native.status, 200);
  assert.deepEqual(native.data.tableTextFormats[0].format.cells.find(cell => cell.rowId === command.rowId).format, command.textFormat.label);
  const { archiveVersion, ...scene } = native.data;
  const imported = await f.call(f.owner, '/api/boards/import', 'POST', {
    format: 'canevif-board', version: archiveVersion, name: 'Liste réimportée', scene, importId: randomUUID(),
  }, { 'X-Canevif-Native-Archive-Cell-Formats': '1' });
  assert.equal(imported.status, 201, imported.data?.message);
  const reopened = (await f.open(f.owner, { boardId: imported.data.board.id, lists: true })).snapshot;
  assert.deepEqual(reopened.tableTextFormats[0].format, scene.tableTextFormats[0].format);
});

test('cell links require explicit projection and preserve the canonical destination across archives and versions', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, { links: true });
  const viewer = await f.open(f.viewer, { links: true });
  const listOnly = await f.open(f.editor, { lists: true });
  assert.equal(owner.snapshot.richText.cellLinks, true);
  assert.equal(owner.snapshot.richText.cellLists, undefined);
  assert.equal(listOnly.snapshot.richText.cellLinks, undefined);
  const revision = await f.initialize(owner);
  const link = 'https://links.example.test/cellule';
  const styled = format('Avant');
  const linked = { ...styled, label: { ...styled.label, runs: [{ ...styled.label.runs[0], link }] } };
  const command = cellCommand(f.table, revision, await f.readFields(), { text: 'Avant', textFormat: linked });
  await reject(listOnly, update(command), 'invalid_request');
  await reject(viewer, update(command), 'forbidden');
  const foreign = { ...linked, label: { ...linked.label, runs: [{ ...linked.label.runs[0], link: 'mailto:example@example.invalid' }] } };
  await reject(owner, update(command, { textFormat: foreign }), 'invalid_request');
  send(owner, command);
  const saved = await answer(owner, command);
  assert.equal(saved.type, 'op', saved.code);
  assert.deepEqual((await answer(viewer, command)).tableTextFormat, saved.tableTextFormat);
  assert.deepEqual((await answer(listOnly, command)).tableTextFormat.cells[0].format, styled.label);
  await reject(listOnly, update(command, { observedRevision: saved.revision, expectedTextFormat: styled, textFormat: null }), 'rich_cell_changed');
  assert.deepEqual((await f.open(f.editor, { lists: true })).snapshot.tableTextFormats[0].format.cells[0].format, styled.label);

  const archiveHeaders = { 'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Cell-Formats': '1' };
  const archive = `${f.path}/native-archive`;
  assert.equal((await f.call(f.owner, archive, 'GET', undefined, archiveHeaders)).data.code, 'native_archive_links_required');
  const exported = await f.call(f.owner, archive, 'GET', undefined, { ...archiveHeaders, 'X-Canevif-Native-Archive-Links': '1' });
  assert.equal(exported.status, 200);
  const { archiveVersion, ...scene } = exported.data;
  const imported = await f.call(f.owner, '/api/boards/import', 'POST', {
    format: 'canevif-board', version: archiveVersion, name: 'Lien réimporté', scene, importId: randomUUID(),
  }, { 'X-Canevif-Native-Archive-Cell-Formats': '1' });
  assert.equal(imported.status, 201, imported.data?.message);
  assert.deepEqual((await f.open(f.owner, { boardId: imported.data.board.id, links: true })).snapshot.tableTextFormats[0].format, saved.tableTextFormat);

  const named = await f.call(f.owner, `${f.path}/versions`, 'POST', { name: 'Cellule et lien confirmés' });
  assert.equal(named.status, 201, named.data?.message);
  const preview = `${f.path}/versions/${named.data.version.id}`;
  const formatHeader = { 'X-Canevif-Version-Text-Formats': '1' };
  const cellsHeader = { ...formatHeader, 'X-Canevif-Version-Table-Text-Formats': '1' };
  const linkHeader = { 'X-Canevif-Version-Table-Text-Links': '1' };
  assert.equal((await f.call(f.owner, preview, 'GET', undefined, { ...formatHeader, ...linkHeader })).status, 400);
  const projected = await f.call(f.owner, preview, 'GET', undefined, cellsHeader);
  assert.equal(projected.status, 200);
  assert.deepEqual(projected.data.tableTextFormats[0].format.cells[0].format, styled.label);
  const full = await f.call(f.owner, preview, 'GET', undefined, { ...cellsHeader, ...linkHeader });
  assert.equal(full.status, 200);
  assert.deepEqual(full.data.tableTextFormats[0].format, saved.tableTextFormat);
  assert.equal((await f.call(f.viewer, preview, 'GET', undefined, { ...cellsHeader, ...linkHeader })).status, 403);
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
    assert.equal(applied.richCellPreviousRevision, client === author ? initialized : undefined);
  }
  assert.deepEqual((await f.readScene()).objects[0], { ...f.table, text: after });
  const archived = await f.call(f.owner, `${f.path}/native-archive`, 'GET', undefined, { 'X-Canevif-Native-Archive-Version': '3' });
  assert.equal(archived.status, 409);
  assert.equal(archived.data.code, 'native_archive_rich_cells_unavailable');
  const legacyArchive = await f.call(f.owner, `${f.path}/native-archive`);
  assert.equal(legacyArchive.status, 200);
  assert.equal(legacyArchive.data.objects[0].text, after);
  assert.equal(Object.hasOwn(legacyArchive.data, 'tableTextFormats'), false);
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
    type: 'ack', opId: operation.id, revision: initialized + 1, richCellTargetCurrent: true, richCellPreviousRevision: initialized,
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
    type: 'ack', opId: operation.id, revision: initialized + 1, richCellTargetCurrent: false, richCellPreviousRevision: initialized,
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
  assert.equal(neighbour.richCellPreviousRevision, initialized);
  send(owner, first);
  const committed = await answer(owner, first);
  assert.equal(committed.type, 'op', committed.code);
  assert.equal(committed.revision, initialized + 3);
  assert.equal(committed.richCellPreviousRevision, initialized);
  assert.equal(committed.tableTextFormat.cells.length, 2);

  const inverse = update(first, { observedRevision: committed.revision, expectedText: 'Après',
    expectedTextFormat: first.textFormat, text: 'Avant', textFormat: null });
  send(owner, inverse);
  const reversed = await answer(owner, inverse);
  assert.equal(reversed.type, 'op', reversed.code);
  assert.equal(reversed.richCellPreviousRevision, committed.revision);
  assert.deepEqual(reversed.tableTextFormat.cells.map(cell => cell.rowId), [second.rowId]);

  await f.restart();
  const fresh = await f.open(f.owner);
  await reject(fresh, update(first), 'rich_cell_changed');
  const before = await f.readScene();
  assert.equal(before.revision, initialized + 4);
  assert.equal(before.objects[0].x, 120);
  assert.deepEqual(parseTableText(before.objects[0].text).slice(1).map(row => row[1]), ['Avant', 'Autre cellule']);
});

test('une écriture enregistrée par un pod de la 1.0.3, puis renvoyée ici, est reconnue', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  await f.initialize(owner);
  const seen = await f.readFields();
  const { fields: columns, rowLayout: rows } = seen;
  const text = serializeTableText(initialRows.map((row, at) => at === 1 ? ['Alpha seul', ...row.slice(1)] : row));
  const op = { id: randomUUID(), kind: 'update', objectId: f.table.id, expectedText: f.table.text, expectedTableFields: seen,
    patch: { text, tableFields: columns, tableRowLayout: rows } };
  // La 1.0.3 ne lit pas `cellFormats` : son reçu n’en garde rien.
  send(owner, op, 'op');
  const first = await answer(owner, op);
  assert.equal(first.type, 'op', first.code);
  const again = { ...op, cellFormats: { expected: null, next: null } };
  send(owner, again, 'op');
  const { code, revision } = await owner.live.next(message => (message.opId === op.id || message.op?.id === op.id) && message !== first);
  assert.deepEqual([code, revision], [undefined, first.revision]);
});

const cellFormatsHeader = { 'X-Canevif-Native-Archive-Cell-Formats': '1' };

async function writeArchiveFixture(f) {
  const owner = await f.open(f.owner);
  const initialized = await f.initialize(owner);
  const state = await f.readFields();
  const initial = cellCommand(f.table, initialized, state);
  send(owner, initial);
  const first = await answer(owner, initial);
  assert.equal(first.type, 'op', first.code);
  const other = update(initial, { observedRevision: first.revision, rowId: rowLayout.ids[1],
    expectedText: 'Voisin', text: 'Voisin', textFormat: format('Voisin', '#764432') });
  send(owner, other);
  const second = await answer(owner, other);
  assert.equal(second.type, 'op', second.code);
  return { owner, revision: second.revision, format: second.tableTextFormat };
}

test('native V2 and V3 and board duplication keep typed cell formats attached to their stable IDs', async t => {
  const f = await fixture(t);
  const archive = (actor = f.owner, version = '2', headers = cellFormatsHeader) => f.call(actor, f.path + '/native-archive', 'GET', undefined,
    { 'X-Canevif-Native-Archive-Version': version, ...headers });
  const before = await archive();
  assert.equal(before.status, 200);
  assert.deepEqual(before.data.tableTextFormats, []);
  assert.equal(Object.hasOwn((await archive(f.owner, '2', {})).data, 'tableTextFormats'), false);
  const { revision, format: confirmed } = await writeArchiveFixture(f);
  const cellFormats = [{ objectId: f.table.id, format: confirmed }];
  const legacy = await archive(f.owner, '2', {});
  assert.equal(legacy.status, 409);
  assert.equal(legacy.data.code, 'native_archive_rich_cells_unavailable');
  assert.deepEqual(Object.keys(legacy.data).sort(), ['code', 'message']);
  assert.equal((await archive(f.owner, '1')).status, 400);
  assert.equal((await archive(f.owner, '2', { 'X-Canevif-Native-Archive-Cell-Formats': '1, 1' })).status, 400);
  assert.equal((await archive(f.owner, '2', { ...cellFormatsHeader, 'X-Canevif-Account': f.viewer.id })).status, 403);
  const allowedReader = await archive(f.viewer);
  assert.equal(allowedReader.status, 200);
  assert.deepEqual(allowedReader.data.tableTextFormats, cellFormats);

  const makeFile = (name, payload) => {
    const { archiveVersion, ...scene } = payload;
    return { format: 'canevif-board', version: archiveVersion, name, scene, importId: randomUUID() };
  };
  const submit = (body, headers = cellFormatsHeader) => f.call(f.owner, '/api/boards/import', 'POST', body, headers);
  const library = async () => (await f.call(f.owner, '/api/boards')).data.boards.length;
  const initialCount = await library();
  const file = makeFile('Copie native V2', allowedReader.data);
  const missing = await submit(file, {});
  assert.equal(missing.status, 400);
  assert.equal((await submit({ ...file, version: 1 })).status, 400);
  const formatGroup = file.scene.tableTextFormats[0];
  const item = formatGroup.format.cells[0];
  for (const tableTextFormats of [
    [formatGroup, formatGroup], [null], [{ ...formatGroup, objectId: randomUUID() }],
    [{ ...formatGroup, format: { ...formatGroup.format, cells: [null] } }],
    [{ ...formatGroup, format: { ...formatGroup.format, cells: [{ ...item, rowId: randomUUID() }] } }],
    [{ ...formatGroup, format: { ...formatGroup.format, cells: [{ ...item, columnId: fields[3].id }] } }],
    [{ ...formatGroup, format: { ...formatGroup.format, cells: [{ ...item, format: { ...item.format, basis: 'Texte ancien' } }] } }],
    [{ ...formatGroup, format: { ...formatGroup.format, cells: [{ ...item, format: { ...item.format,
      runs: [{ ...item.format.runs[0], link: 'mailto:example@example.invalid' }],
    } }] } }],
  ]) {
    assert.equal((await submit({ ...file, scene: { ...file.scene, tableTextFormats } })).status, 400);
  }
  const withoutRows = { ...file.scene };
  delete withoutRows.tableRowLayouts;
  assert.equal((await submit({ ...file, scene: withoutRows })).status, 400);
  assert.equal(await library(), initialCount);

  const imported = await submit(file);
  assert.equal(imported.status, 201, imported.data.message);
  const reversed = { ...formatGroup, format: { ...formatGroup.format, cells: formatGroup.format.cells.toReversed() } };
  const replay = await submit({ ...file, scene: { ...file.scene, tableTextFormats: [reversed] } });
  assert.equal(replay.status, 201, replay.data.message);
  assert.equal(replay.data.board.id, imported.data.board.id);
  assert.equal((await submit({ ...file, scene: { ...file.scene, tableTextFormats: [] } })).data.code, 'board_import_request_changed');
  const v3 = await archive(f.owner, '3');
  const importedV3 = await submit(makeFile('Copie native V3', v3.data));
  assert.equal(importedV3.status, 201, importedV3.data.message);

  assert.equal((await f.call(f.viewer, `${f.path}/duplicate`, 'POST', {})).status, 403);
  const duplicate = await f.call(f.owner, `${f.path}/duplicate`, 'POST', {});
  assert.equal(duplicate.status, 201, duplicate.data.message);
  for (const receipt of [imported, importedV3, duplicate]) {
    const boardId = receipt.data.board.id;
    const revived = await f.open(f.owner, { boardId });
    const newState = await f.readFields(f.owner, boardPath(boardId));
    assert.deepEqual(revived.snapshot.tableTextFormats, cellFormats);
    assert.equal(revived.snapshot.revision, 0);
    assert.deepEqual(newState.rowLayout, rowLayout);
    assert.deepEqual(newState.fields, fields);
    // The same IDs are local to the destination board. Its own revision and generation can be written independently.
    const before = confirmed.cells.find(cell => cell.rowId === rowLayout.ids[0]);
    const op = cellCommand(f.table, revived.snapshot.revision, newState, { expectedText: 'Après',
      expectedTextFormat: { version: 1, label: before.format }, text: 'Copie', textFormat: format('Copie') });
    send(revived, op);
    const committed = await answer(revived, op);
    assert.equal(committed.type, 'op', committed.code);
    assert.equal(committed.revision, 1);
  }
  assert.equal((await f.readScene()).revision, revision);
  assert.deepEqual((await archive()).data.tableTextFormats, cellFormats);
});

async function startPrevious(modulePath) {
  const { createCanevifServer } = await import(pathToFileURL(resolve(modulePath)).href);
  return async (dbPath, options) => {
    const app = createCanevifServer({ dbPath, ...options });
    app.server.listen(0, '127.0.0.1');
    await once(app.server, 'listening');
    return { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  };
}

const archivePredecessor = process.env.CANEVIF_T008_PREVIOUS_ARCHIVE_SERVER;
test('a predecessor archive parser refuses a formatted file before creating a board', {
  skip: archivePredecessor ? false : 'Set CANEVIF_T008_PREVIOUS_ARCHIVE_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t);
  await writeArchiveFixture(f);
  const exported = await f.call(f.owner, f.path + '/native-archive', 'GET', undefined,
    { 'X-Canevif-Native-Archive-Version': '3', ...cellFormatsHeader });
  assert.equal(exported.status, 200);
  const { archiveVersion, ...scene } = exported.data;
  await f.restart(await startPrevious(archivePredecessor));
  const count = async () => (await f.call(f.owner, '/api/boards')).data.boards.length;
  const before = await count();
  const rejected = await f.call(f.owner, '/api/boards/import', 'POST', {
    format: 'canevif-board', version: archiveVersion, name: 'Fichier plus récent', scene,
  }, cellFormatsHeader);
  assert.equal(rejected.status, 400);
  assert.equal(rejected.data.code, 'invalid_request');
  assert.equal(await count(), before);
  const plain = await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Ancien fichier V1', objects: scene.objects });
  assert.equal(plain.status, 201);
  assert.equal(await count(), before + 1);
});

const predecessor = process.env.CANEVIF_T008_PREVIOUS_SERVER;

const listsPredecessor = process.env.CANEVIF_CELL_LISTS_PREVIOUS_SERVER;
const linksPredecessor = process.env.CANEVIF_CELL_LINKS_PREVIOUS_SERVER;

test('a predecessor with styled cells can edit its neighbour during rollback and keeps the listed cell', {
  skip: listsPredecessor ? false : 'Set CANEVIF_CELL_LISTS_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, { lists: true });
  const initialized = await f.initialize(owner);
  const text = 'Plan\nSuite';
  const command = cellCommand(f.table, initialized, await f.readFields(), { text, textFormat: listedCell(text) });
  send(owner, command);
  const saved = await answer(owner, command);
  assert.equal(saved.type, 'op', saved.code);

  await f.restart(await startPrevious(listsPredecessor));
  const old = await f.open(f.owner, { lists: true });
  assert.equal(old.snapshot.richText.cellLists, undefined);
  assert.equal(parseTableText(old.snapshot.objects[0].text)[1][1], text);
  const previousLabel = old.snapshot.tableTextFormats[0].format.cells[0].format;
  await reject(old, update(command, { observedRevision: saved.revision, expectedText: text,
    expectedTextFormat: { version: 1, label: previousLabel }, text: 'Texte aplati', textFormat: null }), 'invalid_request');
  await reject(old, update(command, { observedRevision: saved.revision, expectedText: text, expectedTextFormat: format(text),
    text: 'Texte aplati', textFormat: null }), 'rich_cell_changed');
  const neighbour = update(command, { observedRevision: saved.revision, rowId: rowLayout.ids[1],
    expectedText: 'Voisin', expectedTextFormat: null, text: 'Autre contenu', textFormat: null });
  send(old, neighbour);
  const edited = await answer(old, neighbour);
  assert.equal(edited.type, 'op', edited.code);

  await f.restart();
  const current = (await f.open(f.owner, { lists: true })).snapshot;
  assert.equal(current.richText.cellLists, true);
  assert.equal(current.revision, edited.revision);
  assert.deepEqual(current.tableTextFormats, [{ objectId: f.table.id, format: saved.tableTextFormat }]);
  assert.equal(parseTableText(current.objects[0].text)[2][1], neighbour.text);
});

test('a predecessor with cell lists preserves a linked cell while editing a neighbouring cell', {
  skip: linksPredecessor ? false : 'Set CANEVIF_CELL_LINKS_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, { links: true });
  const initialized = await f.initialize(owner);
  const styled = format('Avant');
  const linked = { ...styled, label: { ...styled.label, runs: [{ ...styled.label.runs[0], link: 'https://links.example.test/cellule' }] } };
  const command = cellCommand(f.table, initialized, await f.readFields(), { text: 'Avant', textFormat: linked });
  send(owner, command);
  const saved = await answer(owner, command);
  assert.equal(saved.type, 'op', saved.code);

  await f.restart(await startPrevious(linksPredecessor));
  const old = await f.open(f.owner, { lists: true, links: true });
  assert.equal(old.snapshot.richText.cellLists, true);
  assert.equal(old.snapshot.richText.cellLinks, undefined);
  const previous = { version: 1, label: old.snapshot.tableTextFormats[0].format.cells[0].format };
  assert.deepEqual(previous, linked);
  const oldExport = await f.call(f.owner, `${f.path}/native-archive`, 'GET', undefined, {
    'X-Canevif-Native-Archive-Version': '3', 'X-Canevif-Native-Archive-Cell-Formats': '1', 'X-Canevif-Native-Archive-Links': '1',
  });
  assert.equal(oldExport.status, 400);
  await reject(old, update(command, { observedRevision: saved.revision, expectedTextFormat: previous, textFormat: null }), 'invalid_request');
  await reject(old, update(command, { observedRevision: saved.revision, expectedTextFormat: styled, textFormat: null }), 'rich_cell_changed');
  const neighbour = update(command, { observedRevision: saved.revision, rowId: rowLayout.ids[1],
    expectedText: 'Voisin', expectedTextFormat: null, text: 'Autre contenu', textFormat: null });
  send(old, neighbour);
  const edited = await answer(old, neighbour);
  assert.equal(edited.type, 'op', edited.code);

  await f.restart();
  const current = (await f.open(f.owner, { lists: true, links: true })).snapshot;
  assert.equal(current.richText.cellLinks, true);
  assert.equal(current.revision, edited.revision);
  assert.deepEqual(current.tableTextFormats, [{ objectId: f.table.id, format: saved.tableTextFormat }]);
  assert.equal(parseTableText(current.objects[0].text)[2][1], neighbour.text);
});

test('named and automatic versions freeze and restore private rich cells with their saved row and column identities', async t => {
  let time = Date.UTC(2032, 6, 14, 8);
  let tick;
  const f = await fixture(t, { versionOptions: { now: () => time, schedule(run) {
    tick = run;
    return () => { tick = undefined; };
  } } });
  const owner = await f.open(f.owner);
  const initialized = await f.initialize(owner);
  const write = cellCommand(f.table, initialized, await f.readFields());
  send(owner, write);
  const saved = await answer(owner, write);
  assert.equal(saved.type, 'op', saved.code);
  const cellFormats = [{ objectId: f.table.id, format: saved.tableTextFormat }];
  const savedText = saved.op.patch.text;

  const versionsPath = f.path + '/versions';
  time += 3600_000;
  await tick();
  const { data: { versions } } = await f.call(f.owner, versionsPath);
  const automatic = versions.find(version => version.kind === 'automatic' && version.revision === saved.revision);
  assert.ok(automatic);
  const named = await f.call(f.owner, versionsPath, 'POST', { name: 'Cellule avant revue' });
  assert.equal(named.status, 201);
  assert.equal(named.data.version.revision, saved.revision);
  const versionPaths = [named.data.version, automatic].map(version => `${versionsPath}/${version.id}`);

  const newer = update(write, { observedRevision: saved.revision, expectedTableFields: await f.readFields(),
    expectedText: 'Après', expectedTextFormat: write.textFormat, text: 'Nouveau', textFormat: format('Nouveau') });
  send(owner, newer);
  const latest = await answer(owner, newer);
  assert.equal(latest.type, 'op', latest.code);
  assert.notDeepEqual(latest.tableTextFormat, saved.tableTextFormat);

  const labelHeaders = { 'X-Canevif-Version-Text-Formats': '1' };
  const headers = { ...labelHeaders, 'X-Canevif-Version-Table-Text-Formats': '1' };
  async function restore(path, cells) {
    const restored = await f.call(f.owner, path, 'POST', { name: 'Copie de version de cellule' });
    assert.equal(restored.status, 201, restored.data?.code);
    const boardId = restored.data.board.id;
    assert.notEqual(boardId, f.path.split('/').at(-1));
    const { snapshot } = await f.open(f.owner, { boardId, cells });
    const layout = await f.readFields(f.owner, boardPath(boardId));
    assert.equal(snapshot.objects[0].id, f.table.id);
    assert.equal(snapshot.objects[0].text, savedText);
    assert.equal(snapshot.revision, 0);
    assert.deepEqual(layout.rowLayout, rowLayout);
    assert.deepEqual(layout.fields, fields);
    if (cells) assert.deepEqual(snapshot.tableTextFormats, cellFormats);
    return boardId;
  }
  for (const path of versionPaths) {
    const old = await f.call(f.owner, path);
    assert.equal(old.status, 200);
    assert.equal(Object.hasOwn(old.data, 'tableTextFormats'), false);
    const current = await f.call(f.owner, path, 'GET', undefined, headers);
    assert.equal(current.status, 200, current.data?.code);
    assert.equal(current.data.objects[0].text, savedText);
    assert.deepEqual(current.data.tableFields[0].rowLayout, rowLayout);
    assert.deepEqual(current.data.tableTextFormats, cellFormats);
    assert.equal((await f.call(f.viewer, path, 'GET', undefined, headers)).status, 403);
    assert.equal((await f.call(f.owner, path, 'GET', undefined, { ...headers, 'X-Canevif-Account': f.editor.id })).status, 403);
    assert.equal((await f.call(f.owner, path, 'GET', undefined, { 'X-Canevif-Version-Table-Text-Formats': '1' })).status, 400);
    await restore(path, true);
  }

  if (predecessor) {
    await f.restart(await startPrevious(predecessor));
    const plainCopies = [];
    for (const path of versionPaths) {
      const old = await f.call(f.owner, path, 'GET', undefined, labelHeaders);
      assert.equal(old.status, 200, old.data?.code);
      assert.equal(old.data.objects[0].text, savedText);
      assert.deepEqual(old.data.tableFields[0].rowLayout, rowLayout);
      assert.equal(Object.hasOwn(old.data, 'tableTextFormats'), false);
      plainCopies.push(await restore(path, false));
    }
    await f.restart();
    for (const boardId of plainCopies) {
      assert.deepEqual((await f.open(f.owner, { boardId })).snapshot.tableTextFormats, []);
    }
    for (const path of versionPaths) {
      assert.deepEqual((await f.call(f.owner, path, 'GET', undefined, headers)).data.tableTextFormats, cellFormats);
      await restore(path, true);
    }
    assert.deepEqual((await f.open(f.owner)).snapshot.tableTextFormats, [{ objectId: f.table.id, format: latest.tableTextFormat }]);
  }
});

test('the previous binary reads and moves the table but cannot discard a rich cell or its stable IDs', {
  skip: predecessor ? false : 'Set CANEVIF_T008_PREVIOUS_SERVER to the exact predecessor server/index.mjs.',
}, async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner);
  const initialized = await f.initialize(owner);
  const state = await f.readFields();
  const operation = cellCommand(f.table, initialized, state);
  send(owner, operation);
  const committed = await answer(owner, operation);
  assert.equal(committed.type, 'op', committed.code);
  await f.restart(await startPrevious(predecessor));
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

test('an ordinary write carries the styled words it saw and the ones that remain, or changes nothing', async t => {
  const f = await fixture(t);
  const owner = await f.open(f.owner, { lists: true, links: true });
  const reader = await f.open(f.viewer, { lists: true, links: true });
  const old = await f.open(f.owner, { rich: false });
  const cell = cellCommand(f.table, await f.initialize(owner), await f.readFields());
  send(owner, cell);
  const { tableTextFormat: expected } = await answer(owner, cell);
  const text = (await f.readScene()).objects[0].text;
  const words = value => ({ version: 1, cells: [{ rowId: cell.rowId, columnId: cell.columnId, format: format(value).label }] });
  const written = parseTableText(text);
  written[1][1] = 'Après demain';
  const operation = { id: randomUUID(), kind: 'update', objectId: f.table.id, expectedText: text, expectedTableFields: await f.readFields(),
    patch: { text: serializeTableText(written), tableFields: fields, tableRowLayout: rowLayout }, cellFormats: { expected, next: words('Après demain') } };
  await reject(owner, update(operation, { cellFormats: undefined }), 'rich_cell_edit_required', 'op');
  await reject(owner, update(operation, { cellFormats: { expected: words('Autre'), next: operation.cellFormats.next } }), 'rich_cell_changed', 'op');
  // Une mise en forme décrit toujours le texte de sa cellule.
  await reject(owner, update(operation, { cellFormats: { expected, next: words('Autre texte') } }), 'invalid_request', 'op');
  await reject(reader, update(operation), 'forbidden', 'op');
  assert.equal((await f.readScene()).objects[0].text, text);

  send(owner, operation, 'op');
  for (const client of [owner, reader, old]) {
    const applied = await answer(client, operation);
    assert.equal(applied.type, 'op', applied.code);
    assert.equal(Object.hasOwn(applied.op, 'cellFormats'), false);
    assert.deepEqual(applied.tableTextFormat, client === old ? undefined : operation.cellFormats.next);
  }
  // La ligne part avec ses mots ; l’inverse les rend.
  const state = await f.readFields();
  const shorter = { ...update(operation), expectedText: operation.patch.text, expectedTableFields: state,
    patch: { text: serializeTableText([written[0], written[2]]), tableFields: fields, tableRowLayout: { ids: [rowLayout.ids[1]], edges: [] } },
    cellFormats: { expected: operation.cellFormats.next, next: null } };
  send(owner, shorter, 'op');
  assert.equal((await answer(reader, shorter)).tableTextFormat, null);
  const back = { ...update(operation), expectedText: shorter.patch.text, expectedTableFields: await f.readFields(), patch: operation.patch,
    cellFormats: { expected: null, next: operation.cellFormats.next } };
  send(owner, back, 'op');
  assert.deepEqual((await answer(reader, back)).tableTextFormat, operation.cellFormats.next);
  // Deux cellules mises en forme : l’ordre où la page les nomme ne change rien.
  const both = [cell.columnId, fields[0].id].map(columnId => ({ rowId: cell.rowId, columnId, format: columnId === cell.columnId ? operation.cellFormats.next.cells[0].format : format('Alpha').label }));
  let known = operation.cellFormats.next;
  for (const cells of [both, both.toReversed(), both, [both[0]]]) {
    const write = { ...update(back), expectedText: operation.patch.text, expectedTableFields: await f.readFields(), cellFormats: { expected: known, next: { version: 1, cells } } };
    send(owner, write, 'op');
    const applied = await answer(owner, write);
    assert.equal(applied.type, 'op', applied.code);
    known = { version: 1, cells };
  }
  await f.restart();
  assert.deepEqual((await f.open(f.owner, { lists: true, links: true })).snapshot.tableTextFormats, [{ objectId: f.table.id, format: operation.cellFormats.next }]);
});
