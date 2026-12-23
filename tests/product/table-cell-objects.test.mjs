import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) { if (specifier.startsWith('.') && !/\.\w+$/u.test(specifier)) return next(`${specifier}.ts`, context); throw error; }
} });
const { areaScene } = await import('../../src/frame-layout.ts');
const { tableContents, carriedPlaces, layersUnderContents, withTableContents } = await import('../../src/table-contents.ts');
const { cellSeats, followCells, settleAround, removedAxis } = await import('../../src/table-cell-objects.ts');
const { insertTableLine, removeTableLines, moveTableLine } = await import('../../src/table-structure.ts');
const { hideTableLines } = await import('../../src/table-view.ts');
const { previewTable, tableSizes } = await import('../../src/table-size.ts');
const { writeTableStyle } = await import('../../src/table-style.ts');

const measure = (_font, text) => text.length * 8;
const grid = (rows, columns) => `monapp-table/1\n${JSON.stringify(Array.from({ length: rows }, () => Array.from({ length: columns }, () => '')))}`;
/** Trois lignes de 100, trois colonnes de 200. */
const table = (fields = {}) => ({ id: 't', type: 'table', x: 0, y: 0, w: 600, h: 300, text: grid(3, 3), ...fields });
const note = (id, x, y, w = 80, h = 80, fields = {}) => ({ id, type: 'sticky', x, y, w, h, text: id, ...fields });
const unitsOf = objects => tableContents(areaScene(objects)).get('t') ?? [];
function after(source, objects, change, entering = []) {
  const units = unitsOf([source, ...objects]);
  const chosen = new Set(units.filter(unit => entering.includes(unit.objects[0].id)));
  const settled = settleAround(source, change, units, chosen, measure);
  const { places, removed, masked } = followCells(source, settled, units, chosen);
  return { settled, removed: removed.map(unit => unit.objects[0].id), masked, table: previewTable(source, settled, writeTableStyle),
    places: Object.fromEntries([...places].map(([id, { x, y }]) => [id, [Math.round(x), Math.round(y)]])) };
}

test('chaque objet connaît sa cellule par son centre, à cheval compris', () => {
  const units = unitsOf([table(), note('a', 10, 10), note('cheval', 150, 60), note('grand', 210, 90, 300, 200)]);
  assert.deepEqual(cellSeats(table(), units).map(({ unit, row, column }) => [unit.objects[0].id, row, column]), [['a', 0, 0], ['cheval', 1, 0], ['grand', 1, 1]]);
});

test('insérer, déplacer et supprimer une ligne ou une colonne déplace les objets concernés', () => {
  const notes = [note('a', 10, 10), note('b', 210, 110), note('c', 410, 210)];
  assert.deepEqual(after(table(), notes, insertTableLine(table(), 'row', 1)).places, { b: [210, 210], c: [410, 310] });
  assert.deepEqual(after(table(), notes, insertTableLine(table(), 'column', 0)).places, { a: [210, 10], b: [410, 110], c: [610, 210] });
  assert.deepEqual(after(table(), notes, moveTableLine(table(), 'row', 0, 3)).places, { a: [10, 210], b: [210, 10], c: [410, 110] });
  const row = after(table(), notes, removeTableLines(table(), 'row', 1));
  assert.deepEqual(row, { ...row, removed: ['b'], places: { b: [210, 226], c: [410, 110] } });
  assert.deepEqual(removedAxis(row.settled.order, 3), { axis: 'row', count: 1 });
  const column = after(table(), notes, removeTableLines(table(), 'column', 1));
  assert.deepEqual(column, { ...column, removed: ['b'], places: { b: [426, 110], c: [210, 210] } });
});

test('un rang ne se resserre pas sous ses objets, sauf si la taille automatique est arrêtée', () => {
  const sizes = { columns: [60, 200, 200], rows: [30, 100, 100] };
  const kept = after(table(), [note('a', 100, 10)], { sizes });
  assert.deepEqual(tableSizes(kept.table), { columns: [96, 200, 200], rows: [96, 100, 100] });
  assert.deepEqual(kept.places, { a: [8, 8] });
  const fixed = table({ points: writeTableStyle({ fills: new Map(), merges: [], fixed: true }) });
  const free = after(fixed, [note('a', 100, 10)], { sizes });
  assert.deepEqual(tableSizes(free.table), { columns: [60, 200, 200], rows: [30, 100, 100] });
  assert.ok(free.places.a[0] + 40 < 60, 'son centre reste dans la cellule');
});

test('la cellule s’agrandit autour d’un objet qui y arrive et pousse les autres', () => {
  const big = after(table(), [note('a', 5, 5, 300, 90), note('b', 210, 110)], { }, ['a']);
  assert.deepEqual(tableSizes(big.table), { columns: [316, 200, 200], rows: [106, 100, 100] });
  assert.deepEqual(big.places, { a: [8, 8], b: [326, 116] });
  const merged = table({ points: writeTableStyle({ fills: new Map(), merges: [{ row: 0, column: 0, rows: 1, columns: 2 }] }) });
  const wide = after(merged, [note('a', 5, 10, 390, 80)], {}, ['a']);
  assert.deepEqual(tableSizes(wide.table).columns.map(Math.round), [200, 206, 200]);
});

test('un tableau tourné garde ses objets dans leur cellule', () => {
  const turned = table({ rotation: 90, turned: true });
  const units = unitsOf([turned, note('a', 260, 110)]);
  const [{ row, column }] = cellSeats(turned, units);
  const moved = after(turned, [note('a', 260, 110)], insertTableLine(turned, 'row', 0));
  const object = note('a', ...moved.places.a);
  const [seat] = cellSeats(moved.table, tableContents(areaScene([moved.table, object])).get('t'));
  assert.deepEqual([seat.row, seat.column], [row + 1, column]);
});

test('masquer une ligne garnie est signalé', () => {
  assert.equal(after(table(), [note('a', 10, 10)], hideTableLines(table(), 'row', 0)).masked, true);
  assert.equal(after(table(), [note('a', 10, 10)], hideTableLines(table(), 'row', 1)).masked, false);
});

test('une copie prend les objets et les liaisons entre eux ; un tableau rendu repasse sous ses objets', () => {
  const objects = [table({ layer: 2 }), note('a', 10, 10, 80, 80, { layer: 3 }), note('b', 210, 10, 80, 80, { layer: 2 }),
    { id: 'l', type: 'connector', x: 0, y: 0, w: 1, h: 1, fromId: 'a', toId: 'b' }, note('z', 900, 0)];
  const scene = areaScene(objects);
  assert.deepEqual(withTableContents(scene, [objects[0]]).map(({ id }) => id), ['t', 'a', 'b', 'l']);
  const under = (list, ids) => { const { layers, raised } = layersUnderContents(areaScene(list), new Set(ids)); return [[...layers], raised]; };
  assert.deepEqual(under(objects, ['t']), [[['t', 1]], []]);
  assert.deepEqual(under(objects, ['t', 'a', 'b']), [[], []]);
  // Un fond le cacherait à ce niveau : ce sont ses objets qui remontent.
  assert.deepEqual(under([{ ...note('fond', -100, -100, 900, 900), type: 'rect', layer: 2 }, ...objects], ['t']), [[], ['a', 'b']]);
  assert.deepEqual([...carriedPlaces(scene, new Map([['t', { x: 40, y: 0 }], ['a', { x: 5, y: 5 }]]))], [['t', { x: 40, y: 0 }], ['a', { x: 5, y: 5 }], ['b', { x: 250, y: 10 }]]);
});
