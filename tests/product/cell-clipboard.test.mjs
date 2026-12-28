import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiedCells, copiedCellsHtml, fillCells, pastedRows, pasteInCell } from '../../src/table-cells/cell-clipboard.ts';
import { serializeTableText } from '../../server/table-text.mjs';
import { hideTableLines } from '../../src/table-view.ts';
import { mergeCells, readTableStyle, writeTableStyle } from '../../src/table-style.ts';

const table = rows => ({ id: 'table', type: 'table', x: 0, y: 0, w: 600, h: 300, text: serializeTableText(rows) });
const cell = (row, column) => ({ row, column });

test('copied cells come back through a paste, with their tabs, quotes and line breaks', () => {
  const source = table([['a\tb', 'dit "oui"', 'seul'], ['deux\nlignes', '', 'fin'], ['x', 'y', 'z']]);
  const text = copiedCells(source, { anchor: cell(0, 0), focus: cell(1, 1) });
  assert.deepEqual(pastedRows(text, ''), { rows: [['a\tb', 'dit "oui"'], ['deux\nlignes', '']] });
  // Une cellule seule garde son texte tel quel, pour se coller n’importe où.
  assert.equal(copiedCells(source, { anchor: cell(1, 0), focus: cell(1, 0) }), 'deux\nlignes');
  const pasted = pasteInCell(table([['', ''], ['', '']]), cell(0, 1), text, '');
  assert.deepEqual(pasted.rows.map(row => row.slice(0, 3)), [['', 'a\tb', 'dit "oui"'], ['', 'deux\nlignes', '']]);
});

test('a plain text replaces one cell, a computed column and an oversized text are refused', () => {
  const target = table([['Nom', 'Total'], ['ancien', '3']]);
  assert.deepEqual(pasteInCell(target, cell(1, 0), 'un\r\ndeux', '').rows, [['Nom', 'Total'], ['un\ndeux', '3']]);
  assert.match(pasteInCell(target, cell(1, 1), '4', '', [{}, { formula: {} }]), /colonne calculée/u);
  assert.equal(typeof pasteInCell(target, cell(1, 0), 'a'.repeat(100_000), ''), 'string');
  assert.equal(typeof pasteInCell(target, cell(1, 0), 'a\tb\nc', ''), 'string');
});

test('hidden columns do not leave with a copied range', () => {
  const source = table([['a', 'secret', 'c'], ['d', 'caché', 'f']]);
  const { style } = hideTableLines(source, 'column', 1, 1);
  assert.equal(copiedCells({ ...source, points: writeTableStyle(style) }, { anchor: cell(0, 0), focus: cell(1, 2) }), 'a\tc\nd\tf');
  // Une seule colonne visible : son texte part, jamais celui de la colonne masquée.
  const first = hideTableLines(source, 'column', 0, 2).style;
  assert.equal(copiedCells({ ...source, points: writeTableStyle(first) }, { anchor: cell(1, 0), focus: cell(1, 2) }), 'f');
});

test('a merged cell takes a plain text, and still refuses a range', () => {
  const plain = table([['a', 'b', 'c'], ['d', '', 'f']]);
  const merged = { ...plain, points: writeTableStyle(mergeCells(readTableStyle(plain.points), { row: 1, column: 0, rows: 1, columns: 2 })) };
  assert.deepEqual(pasteInCell(merged, cell(1, 0), 'mot', '').rows, [['a', 'b', 'c'], ['mot', '', 'f']]);
  assert.equal(typeof pasteInCell(merged, cell(1, 0), 'x\ty', ''), 'string');
});

test('a spreadsheet cell keeps a quote it contains, and a lone cell loses the line break and quotes added around it', () => {
  assert.deepEqual(pastedRows('Écran 24"\tUn\r\nClavier\t"deux\nlignes"\r\n', ''), { rows: [['Écran 24"', 'Un'], ['Clavier', 'deux\nlignes']] });
  assert.deepEqual(pastedRows('"Grand" format\tx', ''), { rows: [['"Grand" format', 'x']] });
  const html = '<table><tr><td>x</td></tr></table>';
  assert.deepEqual(pastedRows('Accueil\r\n', html), { cell: 'Accueil' });
  assert.deepEqual(pastedRows('"un ""mot""\ndeux"\r\n', html), { cell: 'un "mot"\ndeux' });
  assert.equal(pastedRows('un\ndeux', ''), undefined);
});

test('one copied column comes back as a column, and a plain text fills every chosen cell', () => {
  const source = table([['a', 'b'], ['c <1>', 'd'], ['e', 'f']]), column = { anchor: cell(0, 0), focus: cell(2, 0) };
  assert.deepEqual(pastedRows(copiedCells(source, column), copiedCellsHtml(source, column)), { rows: [['a'], ['c <1>'], ['e']] });
  assert.match(copiedCellsHtml(source, column), /c &#60;1&#62;/u);
  assert.equal(copiedCellsHtml(source, { anchor: cell(0, 0), focus: cell(0, 0) }), undefined);
  assert.deepEqual(fillCells(source, { anchor: cell(1, 0), focus: cell(1, 1), more: [cell(2, 1)] }, 'vu').rows, [['a', 'b'], ['vu', 'vu'], ['e', 'vu']]);
  assert.deepEqual(fillCells(source, { anchor: cell(1, 0), focus: cell(1, 1) }, 'vu', [{}, { formula: [] }]).rows[1], ['vu', 'd']);
});
