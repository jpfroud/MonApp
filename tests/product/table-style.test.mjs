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
const { settleTable, squeezedTable, tableSizes, heldBox } = await import('../../src/table-size.ts');
const { duplicateTableLine, insertTableLine, moveTableLine, removeTableLines } = await import('../../src/table-structure.ts');
const { formatChosenCells, formatWholeTable } = await import('../../src/table-cells/table-text-format.ts');
const { renderBoardSvg } = await import('../../src/board-svg.ts');
const { copyShift, placesTaken } = await import('../../server/copy-place.mjs');
const { rotatedShapeBounds } = await import('../../server/shape-rotation.mjs');
hook.deregister();

const { axisOrder, cellKey, commonFill, emptyTableStyle, fillCells, followCell, insertIndex, keepMergedContent, layoutTable, mergeCells, mergedRows, neighbourCell, nextCell,
  readTableStyle, removeIndex, reorderTableStyle, splitCells, tableRange, writeTableStyle } = style;
const range = (row, column, rows = 1, columns = 1) => ({ row, column, rows, columns });
const text = rows => `canevif/table\n${JSON.stringify(rows)}`;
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

const chosen = (anchor, focus = anchor, extra = []) => ({ anchor, focus, ...(extra.length && { extra }) });
const every = { bold: true, italic: true, underline: true, strikethrough: true, family: 'serif', size: 22.5, color: '#12345680', align: 'right' };

test('the format of chosen cells survives storage, and an older version ignores it', () => {
  const object = table([['A', 'B'], ['x', 'y']], fillCells(emptyTableStyle, range(1, 1), '#ff0000'));
  const { style } = formatChosenCells(object, chosen({ row: 1, column: 1 }), every);
  const formatted = { ...object, points: writeTableStyle(style) };
  assert.deepEqual(boardObjectInput(formatted).points, formatted.points);
  assert.deepEqual([...readTableStyle(formatted.points).formats], [['1:1', every]]);
  assert.equal(readTableStyle(formatted.points).fills.get('1:1'), '#ff0000');
  const added = formatted.points.filter(point => !object.points.some(({ x, y }) => x === point.x && y === point.y));
  assert.ok(added.length && added.every(({ x }) => Math.floor(x / 256 / 100) >= 24), 'une version plus ancienne lit une adresse hors de la grille');
  const looks = layoutTable(formatted, box).cells.map(({ look }) => [look.size, look.italic, look.color, look.align]);
  assert.deepEqual(looks, [[15, false, undefined, 'left'], [15, false, undefined, 'left'], [15, false, undefined, 'left'], [22.5, true, '#12345680', 'right']]);
  const back = formatChosenCells(formatted, chosen({ row: 1, column: 1 }), { bold: false, italic: false, underline: false, strikethrough: false, family: 'sans', size: 15, color: null, align: 'left' });
  assert.deepEqual(writeTableStyle(back.style), object.points, 'revenir aux réglages du tableau ne laisse rien');
});

test('a cell can be lighter than its table, and the heading keeps its own weight', () => {
  const object = { ...table([['A'], ['x']]), fontWeight: 'bold' };
  const { style } = formatChosenCells(object, chosen({ row: 0, column: 0 }, { row: 1, column: 0 }), { bold: false });
  assert.deepEqual(layoutTable({ ...object, points: writeTableStyle(style) }, box).cells.map(({ look }) => look.weight), [500, 500]);
  assert.deepEqual(layoutTable(table([['A'], ['x']]), box).cells.map(({ look }) => look.weight), [675, 500]);
});

test('a setting for the whole table replaces the one cells carried, and leaves the others', () => {
  const object = table([['A', 'B'], ['x', 'y']]);
  const formatted = { ...object, points: writeTableStyle(formatChosenCells(object, chosen({ row: 1, column: 0 }), { size: 30, underline: true }).style) };
  const change = formatWholeTable(formatted, { size: 12 }, { fontSize: 12 });
  assert.deepEqual([...change.style.formats], [['1:0', { underline: true }]]);
  assert.equal(formatWholeTable(formatted, { color: '#ff0000' }, { textColor: '#ff0000' }), undefined, 'rien à effacer');
});

test('cell formats follow inserted, moved, duplicated, removed and merged lines', () => {
  const object = table([['A', 'B', 'C'], ['x', 'y', 'z'], ['1', '2', '3']]);
  const formatted = { ...object, points: writeTableStyle(formatChosenCells(object, chosen({ row: 1, column: 1 }), { italic: true }).style) };
  const after = change => [...readTableStyle(applied(formatted, settleTable(formatted, change, measure)).points).formats?.keys() ?? []];
  assert.deepEqual(after(insertTableLine(formatted, 'row', 1)), ['2:1']);
  assert.deepEqual(after(insertTableLine(formatted, 'column', 0)), ['1:2']);
  assert.deepEqual(after(moveTableLine(formatted, 'row', 1, 3)), ['2:1']);
  assert.deepEqual(after(duplicateTableLine(formatted, 'column', 1)).sort(), ['1:1', '1:2']);
  assert.deepEqual(after(removeTableLines(formatted, 'row', 1)), []);
  assert.deepEqual([...mergeCells(readTableStyle(formatted.points), range(1, 0, 1, 2)).formats?.keys() ?? []], [], 'une fusion garde la mise en forme de sa première cellule');
  assert.deepEqual([...mergeCells(readTableStyle(formatted.points), range(1, 1, 1, 2)).formats.keys()], ['1:1', '1:2'], 'comme les fonds, pour que défusionner ne perde rien');
});

test('a larger cell grows only its own line', () => {
  const object = { ...table([['a', 'b'], ['c', 'd']]), h: 160 };
  const grown = applied(object, settleTable(object, formatChosenCells(object, chosen({ row: 1, column: 1 }), { size: 60 }), measure));
  assert.deepEqual(tableSizes(grown).rows[0], 80);
  assert.ok(tableSizes(grown).rows[1] >= 60 * 1.35);
  const fonts = [];
  settleTable(grown, { rows: [['a', 'b'], ['c', 'dd']] }, (font, value) => { fonts.push(font); return measure(font, value); });
  assert.ok(fonts.some(font => font.includes('60px')), 'la cellule se mesure à sa propre taille');
});

test('a pulled corner stops at the text, keeps the opposite side and leaves a fixed table alone', () => {
  const object = { ...table([['a', 'b'], ['c', 'anticonstitutionnellement']]), w: 600, h: 160 };
  assert.equal(squeezedTable(object, { w: 700, h: 200 }, undefined, measure), undefined, 'tout tient : le cadre demandé convient');
  const change = squeezedTable(object, { w: 200, h: 30 }, { right: true, bottom: true }, measure);
  const stopped = applied(object, settleTable(object, change, measure));
  assert.ok(tableSizes(stopped).columns[1] >= 250 + 16, 'le mot le plus long tient encore');
  assert.ok(tableSizes(stopped).rows.every(size => size >= 36));
  assert.deepEqual([Math.round(stopped.x + stopped.w), Math.round(stopped.y + stopped.h)], [600, 160]);
  const turned = { ...object, rotation: 90, rotationActive: true };
  const held = applied(turned, settleTable(turned, squeezedTable(turned, { w: 200, h: 30 }, undefined, measure), measure));
  assert.deepEqual([held.w, held.h], [stopped.w, stopped.h], 'tourné, il s’arrête aux mêmes tailles');
  const fixed = { ...object, points: writeTableStyle({ ...emptyTableStyle, fixed: true }) };
  assert.equal(squeezedTable(fixed, { w: 200, h: 30 }, undefined, measure), undefined);
});

test('the SVG draws each cell with its own look and each line at its own size', async () => {
  const object = table([['A', 'B'], ['x', 'y']]);
  const sized = applied(object, settleTable(object, { sizes: { columns: [200, 100], rows: [60, 140] } }, measure));
  const formatted = { ...sized, points: writeTableStyle(formatChosenCells(sized, chosen({ row: 1, column: 1 }),
    { color: '#c01048', italic: true, underline: true, size: 24, align: 'right' }).style) };
  for (const shown of [formatted, { ...formatted, rotation: 30, rotationActive: true }]) {
    const svg = await renderBoardSvg([shown]).text();
    assert.equal(svg.match(/#c01048/gu)?.length >= 2, true, 'l’encre du texte et de son trait');
    assert.match(svg, /font-size="24"/u);
    assert.match(svg, /font-style="italic"/u);
    assert.equal(/rotate\(30/u.test(svg), shown.rotation === 30);
  }
});

test('copies repeated in the corner of the board never hide one another', () => {
  let object = { x: 190, y: 90, w: 300, h: 200 };
  const seen = [];
  for (let turn = 0; turn < 8; turn++) {
    seen.push(`${object.x} ${object.y}`);
    const { x, y } = copyShift([object], { bounds: { width: 1000, height: 600 } });
    object = { ...object, x: object.x + x, y: object.y + y };
    assert.ok(object.x >= -500 && object.y >= -300 && object.x + object.w <= 500 && object.y + object.h <= 300);
  }
  assert.equal(new Set(seen).size, seen.length);
  assert.deepEqual(copyShift([{ x: -490, y: -280, w: 980, h: 560 }], { bounds: { width: 1000, height: 600 } }), { x: -10, y: -20 }, 'presque aussi grande que le tableau blanc');
});

test('a copy stays in the area of its originals when there is room, and never on top of them', () => {
  const object = { x: 0, y: 0, w: 100, h: 100 }, zone = { x: -20, y: -20, w: 300, h: 300 };
  assert.deepEqual(copyShift([object], { zone }), { x: 124, y: 0 });
  assert.deepEqual(copyShift([{ ...object, x: 124 }], { zone }), { x: 0, y: 124 }, 'à droite, elle sortirait de la zone');
  assert.deepEqual(copyShift([{ ...object, x: 124, y: 124 }], { zone }), { x: 124, y: 0 }, 'zone pleine : la copie en sort');
  assert.deepEqual(copyShift([{ x: 100, y: 50, w: -100, h: -50 }]), { x: 124, y: 0 }, 'un trait tiré vers la gauche');
});

test('a second copy of the same original goes one step further instead of hiding the first', () => {
  const object = { x: 0, y: 0, w: 100, h: 100 }, at = (x, y) => ({ ...object, x, y });
  const beside = (others, limits) => copyShift([object], { ...limits, taken: placesTaken([object], () => [object, ...others]) });
  assert.deepEqual(beside([at(124, 0)]), { x: 248, y: 0 });
  assert.deepEqual(beside([at(124, 0), at(248, 0)]), { x: 372, y: 0 }, 'au bout d’une rangée régulière');
  assert.deepEqual(beside([at(130, 0), { ...at(124, 0), w: 200 }]), { x: 372, y: 0 }, 'aucun voisin n’est couvert, même en partie');
  assert.deepEqual(beside([at(104, 0), at(222, 0), at(340, 0), at(458, 0)]), { x: 0, y: 124 }, 'une rangée serrée : la copie va dessous, près de l’original');
  assert.deepEqual(beside([{ ...at(130, 0), type: 'connector' }, { ...at(130, 0), type: 'frame' }, { ...at(-50, -50), w: 900, h: 900, type: 'image' }]), { x: 124, y: 0 }, 'ni un trait, ni une zone, ni un fond ne l’écartent');
  assert.deepEqual(beside([{ ...at(100, 0), w: 25 }]), { x: 124, y: 0 }, 'un bord commun ne cache rien');
  assert.deepEqual(beside([at(124, 0)], { zone: { x: -20, y: -20, w: 260, h: 300 } }), { x: 0, y: 124 }, 'la zone est pleine à droite');
  assert.deepEqual(beside([at(124, 0), at(0, 124)], { zone: { x: -20, y: -20, w: 260, h: 260 } }), { x: 248, y: 0 }, 'la zone est pleine');
  assert.deepEqual(beside([at(124, 0)], { bounds: { width: 460, height: 2000 } }), { x: 0, y: 124 });
  // Tournée d’un quart de tour, une forme longue prend sa place à l’écran, pas celle de son cadre.
  const tall = { id: 'debout', type: 'rect', shape: 'rectangle', x: 0, y: 0, w: 400, h: 40, rotation: 90, rotationActive: true };
  const twice = [{ ...tall, id: 'copie', x: 64 }];
  const besideTall = others => Math.round(copyShift([rotatedShapeBounds(tall)], { taken: placesTaken([tall], () => [tall, ...others]) }).x);
  assert.equal(besideTall(twice), 128);
  assert.equal(besideTall([{ ...object, id: 'en face du bout', type: 'sticky', x: 270, y: -170, w: 30 }]), 128, 'un voisin en face du bout compte');
  assert.deepEqual(beside([{ ...at(130, 0), opacity: 0 }]), { x: 124, y: 0 }, 'un objet invisible ne compte pas');
  const row = Array.from({ length: 12 }, (_, index) => at(110 * (index + 1), 0));
  assert.deepEqual(beside(row, { zone: { x: -20, y: -20, w: 3000, h: 600 } }), { x: 0, y: 124 }, 'dans une grande zone aussi, elle reste près de l’original');
  const wall = Array.from({ length: 81 }, (_, index) => at((index % 9 - 4) * 110, (Math.floor(index / 9) - 4) * 110)).filter(({ x, y }) => x || y);
  assert.deepEqual(beside(wall), { x: 124, y: 0 }, 'entourée de partout, elle se pose à droite');
  const large = { x: -490, y: -280, w: 900, h: 500 }, bounds = { width: 1000, height: 600 };
  const first = copyShift([large], { bounds });
  const copy = { ...large, x: large.x + first.x, y: large.y + first.y };
  assert.notDeepEqual(copyShift([large], { bounds, taken: placesTaken([large], () => [large, copy]) }), first, 'dans le coin aussi');
  assert.deepEqual(copyShift([object, at(124, 0)], { taken: placesTaken([object, at(124, 0)], () => [at(248, 0)]) }), { x: 496, y: 0 }, 'une sélection avance d’un bloc');
});

test('a copy sits on the right, below when the board ends, and never leaves it', () => {
  const object = { ...table([['a']]), x: 0, y: 0, w: 300, h: 200 };
  assert.deepEqual(copyShift([object]), { x: 324, y: 0 });
  assert.deepEqual(copyShift([object, { ...object, x: 400 }]), { x: 724, y: 0 });
  assert.deepEqual(copyShift([object], { bounds: { width: 1000, height: 2000 } }), { x: 0, y: 224 });
  assert.deepEqual(copyShift([object], { bounds: { width: 1000, height: 2000, x: 400, y: 0 } }), { x: 324, y: 0 }, 'le tableau blanc n’est pas toujours centré sur l’origine');
  const turned = copyShift([rotatedShapeBounds({ ...object, rotation: 90, rotationActive: true })]);
  assert.deepEqual([Math.round(turned.x), turned.y], [224, 0], 'tourné, il compte pour la place qu’il prend');
});
