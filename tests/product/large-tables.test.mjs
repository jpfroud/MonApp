import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { boardPreviewObjects } from '../../server/board-preview.mjs';
import { isLargeTableText, ordinaryTable, parseTableText, serializeTableText, tableColumnLimit, tableRowLimit } from '../../server/table-text.mjs';
import { validateTableFieldCells } from '../../server/table-field-data.mjs';
import { setTableCapacity } from '../../src/table-capacity.ts';
import { insertTableLine, tableAxisFull } from '../../src/table-structure.ts';
import { cellKey, emptyTableStyle, readTableStyle, writeTableStyle } from '../../src/table-style.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const grid = (rows, columns, text = '') => Array.from({ length: rows }, (_, row) => Array.from({ length: columns }, (_, column) => text || `${row}.${column}`));
const table = (rows, more) => ({ id: randomUUID(), type: 'table', x: 0, y: 0, w: 900, h: 900, text: serializeTableText(rows), ...more });

test('cent lignes et vingt-six colonnes se relisent, et tout grand tableau dépasse ce qu’une version plus ancienne accepte d’écrire', () => {
  const full = grid(tableRowLimit, tableColumnLimit);
  assert.deepEqual(parseTableText(serializeTableText(full)), full);
  for (const [rows, columns] of [[25, 1], [2, 11], [100, 26]]) {
    const text = serializeTableText(grid(rows, columns, ' '));
    assert.ok(isLargeTableText(text) && text.length > ordinaryTable.text, `${rows} × ${columns}`);
    assert.equal(serializeTableText(parseTableText(text)), text);
  }
  const ordinary = serializeTableText(grid(24, 10));
  assert.equal(ordinary, `monapp-table/1\n${JSON.stringify(grid(24, 10))}`);
  assert.equal(isLargeTableText(ordinary), false);
  assert.throws(() => serializeTableText(grid(101, 1)), /1 à 100 lignes/u);
  assert.throws(() => serializeTableText(grid(1, 27)), /1 à 26 colonnes/u);
  assert.throws(() => serializeTableText(grid(64, 1, 'x'.repeat(1024))), /texte total/u);
});

test('l’aspect de chaque cellule du bas ne se confond avec aucune taille ni aucun réglage', () => {
  const fills = new Map(), formats = new Map();
  for (let row = 0; row < tableRowLimit; row += 1) for (let column = 0; column < tableColumnLimit; column += 1) {
    fills.set(cellKey(row, column), row % 2 ? '#12345601' : '#abcdef');
    formats.set(cellKey(row, column), { color: '#445566', bold: true, family: 'mono', size: 21 });
  }
  const style = { ...emptyTableStyle, fills, formats, merges: [{ row: 90, column: 0, rows: 10, columns: 2 }],
    sizes: { columns: Array.from({ length: tableColumnLimit }, (_, index) => 100 + index), rows: Array.from({ length: tableRowLimit }, (_, index) => 40 + index) },
    fixed: true, frozen: { rows: 1, columns: 1 }, hidden: { rows: [95], columns: [25] },
    dynamic: { name: 'Équipe', lanes: true, group: 25, columns: Array.from({ length: tableColumnLimit }, (_, index) => index === 25 ? { kind: 'choice', list: 1 } : undefined) } };
  const points = writeTableStyle(style);
  assert.ok(points.length <= 8192, `${points.length} points`);
  const back = readTableStyle(points);
  assert.deepEqual([back.fills, back.formats, back.merges, back.sizes, back.fixed, back.frozen, back.hidden], [fills, formats, style.merges, style.sizes, true, style.frozen, style.hidden]);
  assert.deepEqual([back.dynamic.name, back.dynamic.group, back.dynamic.columns[25]], ['Équipe', 25, { kind: 'choice', list: 1 }]);
});

test('avec un serveur plus ancien, un tableau s’arrête aux tableaux ordinaires', () => {
  const full = table(grid(24, 10));
  assert.deepEqual([tableAxisFull(full, 'row'), tableAxisFull(full, 'column')], [false, false]);
  assert.equal(insertTableLine(full, 'row', 24).rows.length, 25);
  setTableCapacity(false);
  try { assert.deepEqual([tableAxisFull(full, 'row'), tableAxisFull(full, 'column')], [true, true]); } finally { setTableCapacity(true); }
});

test('un grand tableau n’a pas de colonnes typées, et sa miniature garde ses cases', () => {
  const large = table(grid(30, 2));
  assert.throws(() => validateTableFieldCells(large.text, [{ id: randomUUID(), kind: 'text' }, { id: randomUUID(), kind: 'text' }]), /s’arrêtent à 24 lignes/u);
  const [drawn] = boardPreviewObjects([large]);
  assert.equal(parseTableText(drawn.text).length, 30);
  assert.ok(drawn.text.length < ordinaryTable.text);
});

async function session(t) {
  const database = await temporaryDatabase();
  const state = { app: await startServer(database.path), database };
  t.after(async () => { await state.app?.close(); await database.close(); });
  const owner = await account(state.app.url, 'Inès');
  const call = (path, method = 'GET', body) => request(state.app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-MonApp-Account': owner.id } });
  const live = async (boardId, query = [['tableViews', '1'], ['dynamicTables', '1'], ['largeTables', '1']]) => {
    const connection = connectBoard(state.app.url, boardId, owner.cookie, [['account', owner.id], ...query]);
    await connection.open;
    const snapshot = await connection.next(message => message.type === 'snapshot');
    return { snapshot, close: () => connection.socket.close(), async operate(fields) {
      const op = { id: randomUUID(), ...fields };
      connection.send({ type: 'op', draftScope: snapshot.draftScope, op });
      return connection.next(message => message.op?.id === op.id || message.opId === op.id || message.operations?.some(entry => entry.op.id === op.id));
    } };
  };
  const board = async objects => {
    const { status, data } = await call('/api/boards/import', 'POST', { name: 'Grand', objects });
    assert.equal(status, 201, JSON.stringify(data));
    return data.board.id;
  };
  return { state, call, live, board, objects: async id => (await call(`/api/boards/${id}`)).data.objects };
}

test('le serveur écrit un grand tableau, refuse un grand texte ailleurs et une page qui le lirait de travers', async t => {
  const { live, board, objects } = await session(t);
  const start = table(grid(24, 10)), note = { id: randomUUID(), type: 'sticky', x: 2000, y: 0, w: 160, h: 160, text: 'Note' };
  const id = await board([start, note]);
  const page = await live(id);
  assert.equal(page.snapshot.largeTables, true);
  const next = grid(100, 26), text = serializeTableText(next);
  const update = (patch, more) => ({ kind: 'update', objectId: start.id, patch, ...more });
  assert.equal((await page.operate(update({ text }, { expectedText: start.text }))).code, undefined);
  assert.deepEqual(parseTableText((await objects(id)).find(object => object.id === start.id).text), next);
  const changed = serializeTableText(next.map((row, index) => index === 99 ? ['Fin', ...row.slice(1)] : row));
  assert.equal((await page.operate(update({ text: changed }, { expectedText: text }))).code, undefined, 'le texte attendu dépasse aussi 8 192 caractères');
  assert.ok((await page.operate({ kind: 'update', objectId: note.id, patch: { text }, expectedText: 'Note' })).code);
  assert.ok((await page.operate({ kind: 'create', object: { ...note, id: randomUUID(), text } })).code);
  assert.ok((await page.operate({ kind: 'create', object: { ...table(grid(2, 2)), text: `monapp-table/1\n${'x'.repeat(9000)}` } })).code);
  assert.ok((await page.operate(update({ text: `monapp-table/1\n${JSON.stringify(grid(30, 1, 'a'))}` }, { expectedText: changed }))).code, 'sans ses espaces, une version plus ancienne pourrait l’écraser');
  const earlier = await live(id, [['tableViews', '1'], ['dynamicTables', '1']]);
  for (const patch of [{ points: [] }, { points: [], x: 5 }]) assert.equal((await earlier.operate(update(patch))).code, 'page_outdated');
  assert.equal((await earlier.operate(update({ x: 40 }))).code, undefined);
  const back = (await objects(id)).find(object => object.id === start.id);
  assert.deepEqual([back.text, back.x], [changed, 40]);
  page.close(); earlier.close();
});

// Code d’une version précédente : MONAPP_LARGE_TABLE_PREVIOUS désigne le dossier de son dépôt extrait.
const previous = process.env.MONAPP_LARGE_TABLE_PREVIOUS;

test('un grand tableau traverse un retour à la version précédente sans être abîmé', { skip: !previous && 'MONAPP_LARGE_TABLE_PREVIOUS absent', timeout: 60_000 }, async t => {
  const { state, call, live, board, objects } = await session(t);
  const points = writeTableStyle({ ...emptyTableStyle, fills: new Map([[cellKey(99, 25), '#ff0000']]), sizes: { columns: [], rows: Array.from({ length: 100 }, () => 30) },
    dynamic: { name: 'Grand', columns: [] } });
  const tables = [table(grid(100, 26), { points }), table(grid(25, 1, 'a')), table(grid(2, 11, 'b')), table(grid(20, 5, 'z'.repeat(100)))];
  const id = await board(tables);
  assert.equal((await call(`/api/boards/${id}/versions`, 'POST', { name: 'Avant' })).status, 201);
  await state.app.close();

  const { createMonAppServer } = await import(pathToFileURL(join(previous, 'server/index.mjs')));
  const app = createMonAppServer({ dbPath: state.database.path, authRateLimit: false });
  await new Promise(resolve => app.server.listen(0, '127.0.0.1', resolve));
  state.app = { url: `http://127.0.0.1:${app.server.address().port}`, close: app.close };
  const same = async () => {
    const kept = new Map((await objects(id)).map(object => [object.id, object]));
    for (const { id, text, points } of tables) assert.deepEqual([kept.get(id)?.text, kept.get(id)?.points], [text, points]);
  };
  await same();
  const page = await live(id);
  assert.equal(page.snapshot.objects.length, 4);
  for (const { id: objectId, text } of tables) {
    const update = (patch, more) => page.operate({ kind: 'update', objectId, patch, ...more });
    // Ce que cette version enverrait en écrivant dans le tableau, ou en changeant l’aspect d’une cellule.
    assert.ok((await update({ text: serializeTableText([['Écrasé']]) }, { expectedText: text })).code);
    assert.ok((await update({ text, points: [] }, { expectedText: text })).code);
    assert.equal((await update({ y: 70 })).code, undefined);
  }
  await same();
  const copy = await call(`/api/boards/${id}/duplicate`, 'POST', {});
  assert.ok(copy.status < 300, JSON.stringify(copy.data));
  assert.equal((await call(`/api/boards/${id}/preview`)).status, 200);
  const { data: { versions } } = await call(`/api/boards/${id}/versions`);
  const removed = await page.operate({ kind: 'delete', objectId: tables[0].id });
  assert.equal(removed.code, undefined, removed.message);
  // Supprimé là-bas, un grand tableau n’y revient que par une version du tableau ; la corbeille attend la version récente.
  assert.ok((await page.operate({ kind: 'create', object: tables[0] })).code);
  const { data: { revision } } = await call(`/api/boards/${id}`);
  const recover = draftScope => call(`/api/boards/${id}/history/${revision}`, 'POST', { operationId: randomUUID(), draftScope });
  assert.equal((await recover(page.snapshot.draftScope)).status, 400);
  const version = versions.find(({ name }) => name === 'Avant');
  const older = await call(`/api/boards/${id}/versions/${version.id}`, 'POST', {});
  assert.equal(older.status, 201, JSON.stringify(older.data));
  page.close();
  await state.app.close();

  state.app = await startServer(state.database.path);
  const again = await live(id);
  const recovered = await recover(again.snapshot.draftScope);
  assert.equal(recovered.status, 200, JSON.stringify(recovered.data));
  again.close();
  const back = new Map((await objects(id)).map(object => [object.id, object]));
  for (const { id, text, points } of tables) assert.deepEqual([back.get(id)?.text, back.get(id)?.points, back.get(id)?.y], [text, points, 70]);
  for (const other of [copy, older]) assert.equal((await objects(other.data.board.id)).filter(object => isLargeTableText(object.text)).length, 4);
});
