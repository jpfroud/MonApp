import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { boardObjectInput } from '../../server/validation.mjs';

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
const { emptyTableStyle, layoutTable, mergeCells, neighbourCell, nextCell, readTableStyle, writeTableStyle } = await import('../../src/table-style.ts');
const { previewTable, settleTable, tableSizes } = await import('../../src/table-size.ts');
const { duplicateTableLine, insertTableLine, moveTableLine, pasteTableRange, removeTableLines } = await import('../../src/table-structure.ts');
const { freezeTable, hiddenRuns, hideTableLines, showTableLines, stuckTable, underStuck } = await import('../../src/table-view.ts');
const { cellLinks, linkedLines, tableCellLinks } = await import('../../src/table-cells/table-cell-links.ts');
const { renderBoardSvg } = await import('../../src/board-svg.ts');
hook.deregister();

const rows = [['Tâche', 'Qui', 'État'], ['Affiche', 'Ana', 'Prêt'], ['Salle', 'Luc', 'À voir'], ['Repas', 'Zoé', 'Prêt']];
const table = (style = emptyTableStyle, cells = rows) => ({ id: '9a3b9e0c-37a5-4c4b-a4a2-3e8a1a6c7b10', type: 'table', x: 0, y: 0, w: 450, h: 320,
  text: `monapp-table/1\n${JSON.stringify(cells)}`, points: writeTableStyle(style) });
const measure = (_, text) => text.length * 8;
const after = (object, change) => previewTable(object, settleTable(object, change, measure), writeTableStyle);
const layout = object => layoutTable(object, { x: object.x, y: object.y, width: object.w, height: object.h });
const shown = object => layout(object).cells.map(cell => cell.text);

test('frozen and hidden lines are stored in points an older version accepts and ignores', () => {
  const style = { ...emptyTableStyle, frozen: { rows: 1, columns: 2 }, hidden: { rows: [2, 23], columns: [0, 9] } };
  const points = writeTableStyle(style);
  assert.deepEqual(boardObjectInput(table(style)).points, points);
  const read = readTableStyle(points);
  assert.deepEqual([read.frozen, read.hidden], [style.frozen, style.hidden]);
  assert.equal(read.fills.size + read.merges.length, 0);
  assert.equal(read.sizes ?? read.fixed ?? read.formats, undefined);
});

test('hiding a row shrinks the table by that row, and showing it gives everything back', () => {
  for (const before of [table(), { ...table({ ...emptyTableStyle, sizes: { columns: [100, 200, 150], rows: [60, 80, 100, 80] } }) }]) {
    const sizes = tableSizes(before);
    const hidden = after(before, hideTableLines(before, 'row', 2));
    assert.ok(Math.abs(hidden.h - (before.h - sizes.rows[2])) < 1);
    assert.equal(hidden.w, before.w);
    assert.equal(hidden.text, before.text);
    assert.deepEqual(shown(hidden), ['Tâche', 'Qui', 'État', 'Affiche', 'Ana', 'Prêt', 'Repas', 'Zoé', 'Prêt']);
    const back = after(hidden, showTableLines(hidden, 'row'));
    assert.ok(Math.abs(back.h - before.h) < 1);
    assert.deepEqual(tableSizes(back).rows.map(Math.round), sizes.rows.map(Math.round));
    assert.equal(readTableStyle(back.points).hidden, undefined);
  }
});

test('a hidden column keeps its proportion when the table is stretched meanwhile', () => {
  const before = table({ ...emptyTableStyle, sizes: { columns: [100, 200, 150], rows: [] } });
  const hidden = after(before, hideTableLines(before, 'column', 1));
  assert.equal(hidden.w, 250);
  const back = after({ ...hidden, w: 500 }, showTableLines({ ...hidden, w: 500 }, 'column', [1]));
  assert.deepEqual([back.w, ...tableSizes(back).columns.map(Math.round)], [900, 200, 400, 300]);
});

test('hidden and frozen lines follow insertions, moves, copies and removals', () => {
  const start = table({ ...emptyTableStyle, frozen: { rows: 2, columns: 1 }, hidden: { rows: [2], columns: [] } });
  const view = change => { const { frozen, hidden } = change.style; return [frozen?.rows ?? 0, frozen?.columns ?? 0, hidden?.rows ?? []]; };
  assert.deepEqual(view(insertTableLine(start, 'row', 0)), [3, 1, [3]]);
  assert.deepEqual(view(insertTableLine(start, 'row', 2)), [2, 1, [3]], 'une ligne sous les lignes figées ne l’est pas');
  assert.deepEqual(view(removeTableLines(start, 'row', 0)), [1, 1, [1]]);
  assert.deepEqual(view(removeTableLines(start, 'row', 2)), [2, 1, []]);
  assert.deepEqual(view(moveTableLine(start, 'row', 3, 0)), [2, 1, [3]]);
  assert.deepEqual(view(duplicateTableLine(start, 'row', 0)), [3, 1, [3]]);
  assert.deepEqual(view(removeTableLines(start, 'column', 0)), [2, 0, [2]]);
});

test('a table never hides everything, even when its last visible row goes', () => {
  const start = table({ ...emptyTableStyle, hidden: { rows: [1, 2, 3], columns: [] } });
  assert.deepEqual(shown(start), ['Tâche', 'Qui', 'État']);
  const left = after(start, removeTableLines(start, 'row', 0));
  assert.equal(shown(left).length, 9);
  assert.ok(left.h > 100);
});

test('merged cells stay readable across a hidden or frozen line', () => {
  const merged = table(mergeCells(emptyTableStyle, { row: 0, column: 0, rows: 2, columns: 1 }));
  const hidden = after(merged, hideTableLines(merged, 'row', 0));
  const cell = layout(hidden).cells[0];
  assert.deepEqual([cell.text, cell.row, cell.rows, Math.round(cell.height)], ['Tâche', 0, 2, 80]);
  assert.equal(layout(after(merged, freezeTable(merged, { rows: 1 }))).frozen.rows, 2, 'la fusion entière est figée');
});

test('keyboard moves step over hidden cells', () => {
  const { cells } = layout(table({ ...emptyTableStyle, hidden: { rows: [1, 2], columns: [1] } }));
  const at = (row, column) => ({ row, column, rows: 1, columns: 1 });
  assert.deepEqual(neighbourCell(cells, at(0, 0), 0, 1), { row: 3, column: 0 });
  assert.deepEqual(neighbourCell(cells, at(3, 2), -1, 0), { row: 3, column: 0 });
  assert.equal(neighbourCell(cells, at(3, 0), 0, 1), undefined);
  assert.deepEqual(nextCell(cells, at(0, 2), 1), { row: 3, column: 0 });
});

test('frozen lines hold to the view edge and slide out with the end of the table', () => {
  const object = table({ ...emptyTableStyle, frozen: { rows: 1, columns: 1 } });
  const box = { x: 0, y: 0, width: 450, height: 320 }, at = (x, y, width = 1000, height = 800) => stuckTable(box, { x, y, width, height }, layout(object));
  assert.equal(at(-50, -50), undefined);
  assert.deepEqual(at(-50, 100), { dx: 0, dy: 100, width: 150, height: 80 });
  assert.deepEqual(at(60, 300), { dx: 60, dy: 240, width: 150, height: 80 });
  assert.equal(at(-50, 100, 1000, 150), undefined, 'un en-tête plus haut que la moitié de la vue ne se fige pas');
  const stuck = at(60, 100);
  assert.deepEqual(underStuck(box, stuck, { x: 100, y: 110 }), { x: 40, y: 10 });
  assert.deepEqual(underStuck(box, stuck, { x: 300, y: 110 }), { x: 300, y: 10 });
  assert.deepEqual(underStuck(box, stuck, { x: 100, y: 300 }), { x: 40, y: 300 });
  assert.deepEqual(underStuck(box, stuck, { x: 300, y: 300 }), { x: 300, y: 300 });
  assert.deepEqual(hiddenRuns(new Set([4, 1, 2])), [[1, 2], [4]]);
});

test('exports leave hidden cells out', async () => {
  const drawn = await renderBoardSvg([table({ ...emptyTableStyle, frozen: { rows: 1, columns: 0 }, hidden: { rows: [2], columns: [] } })]).text();
  assert.match(drawn, /Affiche/u);
  assert.doesNotMatch(drawn, /Salle/u);
});

test('web addresses of a cell are found where its lines paint them', () => {
  const text = 'Voir https://exemple.test/a/b, puis\nhttps://exemple.test/a/b et http://autre.test.';
  const links = cellLinks(text);
  assert.deepEqual(links.map(({ start, end, href }) => [text.slice(start, end), href]), [['https://exemple.test/a/b', 'https://exemple.test/a/b'],
    ['https://exemple.test/a/b', 'https://exemple.test/a/b'], ['http://autre.test', 'http://autre.test/']]);
  const lines = ['Voir', 'https://exemple.te', 'st/a/b, puis', 'https://exemple.te', 'st/a/b et', 'http://autre.test.'];
  assert.deepEqual(linkedLines(text, lines, links).map(parts => parts.map(part => part.link ? `[${part.text}]` : part.text).join('')),
    ['Voir', '[https://exemple.te]', '[st/a/b], puis', '[https://exemple.te]', '[st/a/b] et', '[http://autre.test].']);
  assert.deepEqual(cellLinks('javascript://alert(1) file:///etc'), []);
  const object = table({ ...emptyTableStyle, hidden: { rows: [1], columns: [] } }, [['Lien', 'https://exemple.test/x'], ['https://masque.test', '']]);
  assert.deepEqual(tableCellLinks(object).map(({ href, context }) => [href, context]), [['https://exemple.test/x', 'Ligne 1, colonne 2']]);
});

test('a pasted range steps over hidden lines instead of overwriting them', () => {
  const start = table({ ...emptyTableStyle, hidden: { rows: [1], columns: [1] } });
  const { rows: next } = pasteTableRange(start, 0, 0, [['a', 'b'], ['c', 'd'], ['e', 'f'], ['g', 'h']]);
  assert.deepEqual(next, [['a', 'Qui', 'b'], ['Affiche', 'Ana', 'Prêt'], ['c', 'Luc', 'd'], ['e', 'Zoé', 'f'], ['g', '', 'h']]);
});
