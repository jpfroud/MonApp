import assert from 'node:assert/strict';
import { test } from 'node:test';
import { copiedCells, pastedRows, pasteInCell } from '../../src/table-cells/cell-clipboard.ts';
import { serializeTableText } from '../../server/table-text.mjs';
import { hideTableLines } from '../../src/table-view.ts';
import { writeTableStyle } from '../../src/table-style.ts';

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
});
