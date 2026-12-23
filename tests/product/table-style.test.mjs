import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const style = await import('../../src/table-style.ts');
hook.deregister();

const { axisOrder, cellKey, commonFill, emptyTableStyle, fillCells, followCell, insertIndex, keepMergedContent, layoutTable, mergeCells, mergedRows, neighbourCell, nextCell,
  readTableStyle, removeIndex, reorderTableStyle, splitCells, tableRange, writeTableStyle } = style;
const range = (row, column, rows = 1, columns = 1) => ({ row, column, rows, columns });
const text = rows => `monapp-table/1\n${JSON.stringify(rows)}`;
const table = (rows, tableStyle) => ({ id: '9a3b9e0c-37a5-4c4b-a4a2-3e8a1a6c7b10', type: 'table', x: 0, y: 0, w: 300, h: 200, text: text(rows),
  ...(tableStyle && { points: writeTableStyle(tableStyle) }) });
const box = { x: 0, y: 0, width: 300, height: 200 };

test('cell fills and merges survive their storage in an ordinary table object', () => {
  let current = fillCells(emptyTableStyle, range(0, 0, 1, 3), '#ffd966');
  current = fillCells(current, range(23, 9), '#11223380');
  current = mergeCells(current, range(1, 1, 2, 2));
  const points = writeTableStyle(current);
  assert.deepEqual(boardObjectInput(table([['a']], current)).points, points, 'une image plus ancienne accepte ces points');
  const read = readTableStyle(points);
  assert.equal(read.fills.get('0:2'), '#ffd966');
  assert.equal(read.fills.get('23:9'), '#11223380');
  assert.deepEqual(read.merges, [range(1, 1, 2, 2)]);
  assert.equal(commonFill(read, range(0, 0, 1, 3)), '#ffd966');
  assert.equal(commonFill(read, range(0, 0, 2, 1)), null);
  assert.equal(commonFill(read, range(5, 0)), '');
});

test('malformed or foreign points never break a table', () => {
  assert.deepEqual(readTableStyle([{ x: 0.5, y: 3 }, { x: -4, y: 2 }, { x: 1e8, y: 1e8 }, { x: 0, y: -101 }, { x: 0, y: -5 }]),
    { fills: new Map(), merges: [] });
  const layout = layoutTable({ ...table([['a', 'b']]), points: writeTableStyle({ fills: new Map(), merges: [range(0, 0, 3, 3)] }) }, box);
  assert.equal(layout.cells.length, 2, 'une fusion plus grande que la grille est ignorée');
});

test('a merged cell covers its neighbours, keeps every text and opens the lines inside it', () => {
  const rows = [['A', 'B', 'C'], ['', 'D', 'E']];
  const merge = range(0, 0, 2, 2);
  assert.deepEqual(mergedRows(rows, merge), [['A\nB\nD', '', 'C'], ['', '', 'E']]);
  const merged = mergeCells(emptyTableStyle, merge);
  const { cells, lines } = layoutTable(table(rows, merged), box);
  assert.deepEqual(cells.map(({ row, column, width, height }) => [row, column, width, height]), [[0, 0, 200, 200], [0, 2, 100, 100], [1, 2, 100, 100]]);
  assert.equal(lines.some(([start, end]) => start.x === 100 && end.x === 100), false);
  assert.deepEqual(tableRange(merged, { row: 1, column: 1 }, { row: 1, column: 2 }), range(0, 0, 2, 3), 'le choix s’élargit à la fusion');
  assert.deepEqual(splitCells(merged, range(1, 1)).merges, []);
  assert.deepEqual(nextCell(cells, { row: 0, column: 0 }, 1), { row: 0, column: 2 });
  assert.equal(nextCell(cells, { row: 1, column: 2 }, 1), undefined);
  assert.deepEqual(neighbourCell(cells, cells[2], -1, 0), { row: 0, column: 0 });
  assert.deepEqual(neighbourCell(cells, cells[0], 1, 0), { row: 0, column: 2 });
  assert.equal(neighbourCell(cells, cells[0], 0, 1), undefined);
});

test('fills and merges follow inserted, removed and moved rows and columns', () => {
  const current = mergeCells(fillCells(emptyTableStyle, range(2, 0), '#ff0000'), range(0, 1, 1, 2));
  const inserted = reorderTableStyle(current, { rows: insertIndex(3, 1), columns: insertIndex(3, 2) });
  assert.equal(inserted.fills.get('3:0'), '#ff0000');
  assert.deepEqual(inserted.merges, [range(0, 1, 1, 3)], 'une colonne insérée au milieu entre dans la fusion');
  const removed = reorderTableStyle(current, { rows: removeIndex(3, 1), columns: removeIndex(3, 2) });
  assert.equal(removed.fills.get(cellKey(1, 0)), '#ff0000');
  assert.deepEqual(removed.merges, []);
  assert.deepEqual(axisOrder(['a', 'b', 'c'], ['a', 'c']), [0, 2]);
  assert.deepEqual(axisOrder(['a', 'c'], ['a', 'b', 'c']), [0, null, 1]);
  assert.deepEqual(axisOrder(['a', 'b', 'c'], ['b', 'a', 'c']), [1, 0, 2]);
  assert.deepEqual(axisOrder(['a', 'b'], ['a', 'x']), [0, 1], 'un texte modifié ne déplace rien');
  assert.deepEqual(axisOrder(['1', '2'], ['2', '9'], true), [1, null]);
});

test('removing the first line of a merge keeps its text and colour', () => {
  const rows = [['Titre', 'x'], ['', 'y'], ['', 'z']];
  const current = mergeCells(fillCells(emptyTableStyle, range(0, 0), '#ff0000'), range(0, 0, 2, 1));
  const order = { rows: removeIndex(3, 0), columns: [0, 1] };
  const kept = keepMergedContent(rows, current, order);
  assert.equal(kept.rows[1][0], 'Titre');
  assert.equal(reorderTableStyle(kept.style, order).fills.get('0:0'), '#ff0000');
  assert.equal(rows[1][0], '', 'le tableau d’origine reste intact');
});

test('a cell being written is followed when someone inserts a line, and lost when it is removed', () => {
  const before = [['a', 'b'], ['c', '']];
  assert.deepEqual(followCell(before, [['a', 'b'], ['', ''], ['c', '']], { row: 1, column: 1 }), { row: 2, column: 1 });
  assert.deepEqual(followCell(before, [['a', 'n', 'b'], ['c', '', '']], { row: 1, column: 1 }), { row: 1, column: 2 });
  assert.equal(followCell(before, [['a', 'b']], { row: 1, column: 1 }), undefined);
  assert.equal(followCell(before, [['a']], { row: 1, column: 1 }), undefined);
});

test('a cell being written is followed when someone moves its line, and lost when another line takes its place', () => {
  const before = [['Titre', ''], ['a', ''], ['b', ''], ['', ''], ['', '']];
  const second = { row: 2, column: 1 };
  assert.deepEqual(followCell(before, [['Titre', ''], ['b', ''], ['a', ''], ['', ''], ['', '']], second), { row: 1, column: 1 }, 'deux lignes échangées');
  assert.deepEqual(followCell(before, [['Titre', ''], ['b', ''], ['', ''], ['', ''], ['', '']], second), { row: 1, column: 1 }, 'une ligne retirée et une autre ajoutée');
  assert.equal(followCell(before, [['Titre', ''], ['b', ''], ['', ''], ['', ''], ['', '']], { row: 1, column: 1 }), undefined, 'la ligne retirée');
  assert.deepEqual(followCell(before, [['Titre', ''], ['a', ''], ['autre', ''], ['', ''], ['', '']], second), second, 'une cellule voisine réécrite');
  assert.deepEqual(followCell(before, [['Titre', ''], ['a', ''], ['a', ''], ['', ''], ['', '']], second), second, 'une ligne en double ne prouve rien');
  assert.deepEqual(followCell(before, [['Titre', ''], ['a', ''], ['b', ''], ['', 'x'], ['', '']], { row: 4, column: 0 }), { row: 4, column: 0 }, 'des lignes vides se ressemblent');
  assert.deepEqual(followCell([['a', 'b'], ['', '']], [['b', 'a'], ['', '']], { row: 1, column: 1 }), { row: 1, column: 0 }, 'deux colonnes échangées');
});

test('the server stores cell style beside the text and hands it back after a restart', async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { secureCookies: false });
  let live;
  t.after(async () => { live?.close(); await app.close(); await database.close(); });
  const owner = await account(app.url, 'Camille');
  const object = table([['Nom', 'Statut'], ['Accueil', '']]);
  const imported = await request(app.url, '/api/boards/import', { cookie: owner.cookie, method: 'POST', body: { name: 'Tableaux', objects: [object] } });
  assert.equal(imported.status, 201);
  const { id } = imported.data.board;
  live = connectBoard(app.url, id, owner.cookie);
  await live.open;
  const { draftScope } = await live.next(message => message.type === 'snapshot');
  const points = writeTableStyle(mergeCells(fillCells(emptyTableStyle, range(0, 0, 1, 2), '#ffd966'), range(1, 0, 1, 2)));
  const next = text([['Nom', 'Statut'], ['Vu', '']]);
  live.send({ type: 'op', draftScope, op: { id: 'style', kind: 'update', objectId: object.id, patch: { text: next, points }, expectedText: object.text } });
  await live.next(message => (message.type === 'op' || message.type === 'ops') && JSON.stringify(message).includes('"style"'));
  live.close();
  await app.close();
  app = await startServer(database.path, { secureCookies: false });
  const { data } = await request(app.url, `/api/boards/${id}`, { cookie: owner.cookie });
  const stored = data.objects.find(entry => entry.id === object.id);
  assert.deepEqual(stored.points, points);
  assert.equal(stored.text, next);
});
