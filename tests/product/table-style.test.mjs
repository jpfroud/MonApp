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
const { settleTable, tableSizes, heldBox } = await import('../../src/table-size.ts');
const { duplicateTableLine, insertTableLine, moveTableLine, removeTableLines } = await import('../../src/table-structure.ts');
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

const applied = (object, settled) => ({ ...object, ...settled.box, ...(settled.rows && { text: text(settled.rows) }), ...(settled.style && { points: writeTableStyle(settled.style) }) });
// Dix unités par signe : les tailles attendues se calculent de tête.
const measure = (font, value) => Array.from(value).length * 10;

test('sizes survive storage, follow their line, and an older version ignores them', () => {
  const object = table([['a', 'b', 'c'], ['', '', '']]);
  const wide = applied(object, settleTable(object, { sizes: { columns: [160, 100, 100], rows: [100, 40] } }, measure));
  assert.deepEqual(boardObjectInput(wide).points, wide.points);
  assert.deepEqual([wide.w, wide.h], [360, 140]);
  assert.deepEqual(tableSizes(wide), { columns: [160, 100, 100], rows: [100, 40] });
  assert.deepEqual([readTableStyle(wide.points).fills.size, readTableStyle(wide.points).merges.length], [0, 0]);
  assert.ok(wide.points.every(({ x }) => Math.floor(x / 256 / 100) >= 24), 'une version plus ancienne lit une adresse hors de la grille');
  const moved = applied(wide, settleTable(wide, moveTableLine(wide, 'column', 0, 3), measure));
  assert.deepEqual(tableSizes(moved).columns, [100, 100, 160]);
  const inserted = applied(wide, settleTable(wide, insertTableLine(wide, 'column', 1), measure));
  assert.deepEqual(tableSizes(inserted).columns, [160, 160, 100, 100], 'une colonne neuve prend la taille de sa voisine');
  assert.equal(inserted.w, 520);
  const removed = applied(wide, settleTable(wide, removeTableLines(wide, 'column', 0), measure));
  assert.equal(removed.w, 200);
  assert.deepEqual(removed.points, [{ x: 9100 * 256 + 1, y: 100 }, { x: 9101 * 256 + 1, y: 40 }], 'des colonnes redevenues égales ne retiennent rien');
});

test('a cell grows with its text and shrinks back, unless its size is fixed', () => {
  const object = { ...table([['a', 'b'], ['c', 'd']]), h: 160 };
  const long = [['a', 'b'], ['c', 'un\ndeux\ntrois\nquatre\ncinq']];
  const grown = applied(object, settleTable(object, { rows: long }, measure));
  assert.deepEqual(tableSizes(grown), { columns: [150, 150], rows: [80, 118] });
  assert.equal(applied(grown, settleTable(grown, { rows: [['a', 'b'], ['c', 'd']] }, measure)).h, 160);
  const word = applied(object, settleTable(object, { rows: [['a', 'b'], ['c', 'anticonstitutionnellement']] }, measure));
  assert.deepEqual(tableSizes(word).columns, [150, 267]);
  const fixed = applied(object, settleTable(object, { style: { ...emptyTableStyle, fixed: true } }, measure));
  assert.equal(fixed.h, 160);
  assert.deepEqual(settleTable(fixed, { rows: long }, measure), { rows: long });
  assert.deepEqual(settleTable(object, { rows: [['a', 'x'], ['c', 'd']] }, measure), { rows: [['a', 'x'], ['c', 'd']] }, 'rien à agrandir, rien à écrire');
});

test('resizing keeps the opposite side in place, even on a turned table', () => {
  assert.deepEqual(heldBox(table([['a']]), 400, 200, { right: true }), { x: -100, y: 0, w: 400, h: 200 });
  const turned = { ...table([['a']]), rotation: 90, rotationActive: true };
  const { x, y } = heldBox(turned, 400, 200);
  // Coin haut gauche tourné : (centre + demi-hauteur, centre − demi-largeur).
  assert.deepEqual([Math.round(x + 200 + 100), Math.round(y + 100 - 200)], [150 + 100, 100 - 150]);
});

test('a duplicated line brings its text, its fills and its own merge, without merging with the original', () => {
  const style = mergeCells(fillCells(emptyTableStyle, range(1, 2), '#ff0000'), range(1, 0, 1, 2));
  const object = table([['A', 'B', 'C'], ['x', '', 'z'], ['1', '2', '3']], style);
  const change = duplicateTableLine(object, 'row', 1);
  assert.deepEqual(change.rows.map(row => row.join('|')), ['A|B|C', 'x||z', 'x||z', '1|2|3']);
  assert.equal(change.style.fills.get('2:2'), '#ff0000');
  assert.deepEqual(change.style.merges, [range(1, 0, 1, 2), range(2, 0, 1, 2)]);
  assert.equal(moveTableLine(object, 'row', 1, 2), undefined, 'lâchée à sa place, une ligne ne bouge pas');
});
