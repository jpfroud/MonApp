import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addTextStep, followCellWords } from '../../src/table-cells/cell-word-formats.ts';

const columns = [{ id: 'nom', kind: 'text' }, { id: 'suivi', kind: 'text' }];
const bold = (basis, start, end) => ({ basis, runs: [{ start, end, bold: true }] });
const formats = (...cells) => ({ version: 1, cells: cells.map(([rowId, columnId, format]) => ({ rowId, columnId, format })) });
const grid = (rows, lines = ['r1', 'r2'], fields = columns) => ({ rows, lines, columns: fields });
const before = grid([['Nom', 'Suivi'], ['Alpha', 'mot mot fin'], ['Bêta', 'autre']]);
const saved = formats(['r1', 'suivi', bold('mot mot fin', 4, 7)]);

test('words keep their style when their cell, its line or a neighbour changes', () => {
  const written = followCellWords(saved, before, grid([['Nom', 'Suivi'], ['Alpha', 'mot mot fin !'], ['Bêta', 'autre']]));
  assert.deepEqual(written, formats(['r1', 'suivi', bold('mot mot fin !', 4, 7)]));
  assert.deepEqual(followCellWords(saved, before, grid([['Nom', 'Suivi'], ['Bêta', 'neuf'], ['Alpha', 'mot mot fin']], ['r2', 'r1'])), saved);
  assert.equal(followCellWords(saved, before, grid([['Nom', 'Suivi'], ['Bêta', 'autre']], ['r2'])), null);
  assert.equal(followCellWords(saved, before, grid([['Nom', 'Suivi'], ['Alpha', ''], ['Bêta', 'autre']])), null);
});

test('a copied line or column takes the styled words of its model', () => {
  const line = followCellWords(saved, before, grid([['Nom', 'Suivi'], ['Alpha', 'mot mot fin'], ['Alpha', 'mot mot fin'], ['Bêta', 'autre']], ['r1', 'copie', 'r2']),
    { copied: { axis: 'row', source: 1, index: 2 } });
  assert.deepEqual(line, formats(['r1', 'suivi', bold('mot mot fin', 4, 7)], ['copie', 'suivi', bold('mot mot fin', 4, 7)]));
  const rank = followCellWords(saved, before, grid(before.rows.map(row => [...row, row[1]]), ['r1', 'r2'], [...columns, { id: 'suivi 2', kind: 'text' }]),
    { copied: { axis: 'column', source: 1, index: 2 } });
  assert.deepEqual(rank.cells.map(cell => cell.columnId), ['suivi', 'suivi 2']);
});

test('the caret tells which of two identical words was removed, and distant corrections leave the middle alone', () => {
  const after = grid([['Nom', 'Suivi'], ['Alpha', 'mot fin'], ['Bêta', 'autre']]);
  const steps = addTextStep([], 'mot mot fin', 'mot fin', { start: 0, end: 4 }, 0);
  assert.deepEqual(followCellWords(saved, before, after, { steps: () => steps }), formats(['r1', 'suivi', bold('mot fin', 0, 3)]));

  let made = [], text = 'mot mot fin';
  const type = (at, letters) => { for (const letter of letters) {
    const next = text.slice(0, at) + letter + text.slice(at);
    made = addTextStep(made, 'mot mot fin', next, { start: at, end: at }, at + 1);
    text = next; at += 1;
  } };
  type(0, 'un ');
  type(text.length, ' ici');
  assert.equal(made.length, 2);
  assert.deepEqual(followCellWords(saved, before, grid([['Nom', 'Suivi'], ['Alpha', text], ['Bêta', 'autre']]), { steps: () => made }),
    formats(['r1', 'suivi', bold('un mot mot fin ici', 7, 10)]));
});

test('past what a table can hold, the copies give up their style first', () => {
  const lines = Array.from({ length: 64 }, (_, index) => `r${index}`), fields = [{ id: 'a', kind: 'text' }, { id: 'b', kind: 'text' }];
  const rows = [['A', 'B'], ...lines.map(() => ['mot', 'mot'])];
  const full = formats(...lines.flatMap(line => [[line, 'a', bold('mot', 0, 3)], [line, 'b', bold('mot', 0, 3)]]));
  const copied = followCellWords(full, { rows, lines, columns: fields }, { rows: [...rows, rows[1]], lines: [...lines, 'copie'], columns: fields },
    { copied: { axis: 'row', source: 1, index: 65 } });
  assert.deepEqual(copied, full);
});
