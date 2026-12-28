import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isTableExtra, keepTableExtras } from '../../server/table-extras.mjs';
import { tableCellLinks } from '../../src/table-cells/table-cell-links.ts';
import { duplicateTableLine, insertTableLine, moveTableLine } from '../../src/table-structure.ts';
import { settleTable, tableWithWords } from '../../src/table-size.ts';
import { layoutTable, writeTableStyle } from '../../src/table-style.ts';

const text = rows => `canevif/table\n${JSON.stringify(rows)}`;
const lines = [['Tâche', 'Note'], ['Voir le guide', 'x'], ['Affiche', 'y']];
const table = (rows = lines) => ({ id: 't', type: 'table', x: 0, y: 0, w: 480, h: 168, text: text(rows), points: [] });
const measure = (font, value) => value.length * (/\b700\b/u.test(font) ? 14 : 8);
const after = (object, asked) => {
  assert.notEqual(typeof asked, 'string', String(asked));
  const change = settleTable(object, asked, measure);
  return { ...object, ...(change.rows && { text: text(change.rows) }), ...(change.style && { points: writeTableStyle(change.style) }), ...change.box };
};
const format = (basis, ...runs) => ({ version: 1, label: { basis, runs } });
const bold = (object, row, column, start, end) => after(object, tableWithWords(object, { row, column, change: (_, value) => format(value, { start, end, bold: true }) }));
const words = object => Object.fromEntries(layoutTable(object, { x: 0, y: 0, width: object.w, height: object.h }).cells.flatMap(({ row, column, text: shown, words: found }) =>
  found ? [[`${row}:${column}`, found.label.runs.map(({ start, end }) => shown.slice(start, end)).join('|')]] : []));

test('les mots suivent leur ligne et leur colonne, et une copie les garde', () => {
  const object = bold(table(), 1, 0, 8, 13);
  assert.deepEqual(words(object), { '1:0': 'guide' });
  assert.deepEqual(words(after(object, insertTableLine(object, 'row', 1))), { '2:0': 'guide' });
  assert.deepEqual(words(after(object, moveTableLine(object, 'column', 0, 2))), { '1:1': 'guide' });
  assert.deepEqual(words(after(object, duplicateTableLine(object, 'row', 1))), { '1:0': 'guide', '2:0': 'guide' });
});

test('écrire autour d’un mot le garde, le réécrire l’ôte', () => {
  const object = bold(table(), 1, 0, 8, 13), rewrite = value => after(object, { rows: lines.map((row, index) => index === 1 ? [value, 'x'] : row) });
  assert.deepEqual(words(rewrite('Bien Voir le guide')), { '1:0': 'guide' });
  assert.deepEqual(words(rewrite('Rien')), {});
  assert.equal(rewrite('Rien').points.filter(isTableExtra).length, 0, 'aucun reste');
});

test('une page 1.0.5 qui ajoute une ligne ou change le texte ne peint rien de travers', () => {
  const object = bold(table(), 1, 0, 8, 13);
  const older = rows => ({ ...object, ...keepTableExtras({ kind: 'update', objectId: 't', patch: { text: text(rows), points: [] } }, () => object).patch });
  assert.deepEqual(words(older([lines[0], ['Neuve', ''], ...lines.slice(1)])), { '2:0': 'guide' });
  assert.deepEqual(words(older([lines[0], ['Voir la page', 'x'], lines[2]])), {});
});

test('un mot plus large agrandit sa ligne au lieu de cacher du texte', () => {
  const long = [['A', 'B'], ['un deux trois quatre cinq six sept', ''], ['', '']], object = { ...after(table(long), { rows: long, fit: true }) };
  const wide = bold(object, 1, 0, 0, 30);
  assert.ok(wide.h > object.h || wide.w > object.w);
});

test('un lien douteux ne passe pas, une adresse écrite reste à côté d’un mot en gras', () => {
  const rows = [['Lien', ''], ['Voir https://exemple.fr vite', '']], object = bold(table(rows), 1, 0, 24, 28);
  assert.deepEqual(tableCellLinks(object).map(({ href }) => href), ['https://exemple.fr/']);
  const bad = after(object, tableWithWords(object, { row: 1, column: 0, change: (_, value) => format(value, { start: 0, end: 4, link: 'javascript:alert(1)' }) }));
  assert.ok(tableCellLinks(bad).every(({ href }) => href.startsWith('https://')));
});

test('une saisie passe même quand les réglages remplissent leur place', () => {
  const rows = [['A', 'B', 'C'], ...Array.from({ length: 3 }, (_, row) => [`mot ${row}`, '', ''])];
  let object = table(rows);
  const link = letter => `https://exemple.fr/${letter.repeat(1900)}`;
  for (const [row, letter] of [[1, 'a'], [2, 'b'], [3, 'c']]) object = after(object, tableWithWords(object, { row, column: 0, change: (_, value) => format(value, { start: 0, end: 3, link: link(letter) }) }));
  assert.match(tableWithWords(object, { row: 1, column: 0, change: (_, value) => format(value, ...[...value].map((_, at) => ({ start: at, end: at + 1, color: `#00000${at}`, link: link('d') }))) }), /trop de mots/u);
  const typed = after(object, { rows: rows.map((cells, row) => row === 1 ? [`${'x'.repeat(200)} mot 0`, '', ''] : cells) });
  assert.match(typed.text, /x{200} mot 0/u);
  assert.equal(Object.keys(words(typed)).length, 3);
});

test('une page 1.0.5 qui trie laisse les mots à leur ligne, même entre deux textes identiques', () => {
  const rows = [['A', 'B'], ['OK', 'un'], ['OK', 'deux']], object = bold(table(rows), 1, 0, 0, 2);
  const older = next => ({ ...object, ...keepTableExtras({ kind: 'update', objectId: 't', patch: { text: text(next), points: [] } }, () => object).patch });
  assert.deepEqual(words(older([rows[0], rows[2], rows[1]])), { '2:0': 'OK' });
  assert.deepEqual(words(older([rows[0], ['OK', ''], rows[1], rows[2]])), { '2:0': 'OK' });
});
