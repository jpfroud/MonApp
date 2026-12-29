import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replayedCells } from '../../src/table-history.ts';
import { brokenFormula } from '../../server/table-formula.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { tableExtrasMark, writeTableExtras } from '../../server/table-extras.mjs';
import { textHash, writeStyledWords } from '../../src/table-cells/table-words.ts';
import { readTableStyle } from '../../src/table-style.ts';

const text = rows => serializeTableText(rows);
const table = (rows, fields = {}) => ({ id: 'table', type: 'table', x: 0, y: 0, w: 600, h: 300, text: text(rows), ...fields });
const step = (before, after) => [[{ kind: 'update', objectId: 'table', patch: { text: text(before) }, expectedText: text(after) }],
  [{ kind: 'update', objectId: 'table', patch: { text: text(after) }, expectedText: text(before) }]];
const before = [['Nom', 'Statut'], ['Accueil', ''], ['Paiement', '']], after = [['Nom', 'Statut'], ['Accueil 2', ''], ['Paiement', '']];

test('an undone cell leaves the ones others wrote since, even with a row above it', () => {
  const [undo, redo] = step(before, after);
  const now = table([['Nom', 'Statut'], ['Neuf', 'x'], ['Accueil 2', ''], ['Paiement', '']]);
  const body = replayedCells(undo, redo, () => now);
  assert.equal(body.patch.text, text([['Nom', 'Statut'], ['Neuf', 'x'], ['Accueil', ''], ['Paiement', '']]));
  assert.equal(body.expectedText, now.text);
  const beside = table([['Nom', 'Statut'], ['Accueil 2', ''], ['Paiement', 'réglé']]);
  assert.equal(replayedCells(undo, redo, () => beside).patch.text, text([['Nom', 'Statut'], ['Accueil', ''], ['Paiement', 'réglé']]));
});

test('a cell someone rewrote is lost, an untouched table and a structural step keep their usual path', () => {
  const [undo, redo] = step(before, after);
  assert.equal(replayedCells(undo, redo, () => table([['Nom', 'Statut'], ['Lou', ''], ['Paiement', '']])), 'lost');
  assert.equal(replayedCells(undo, redo, () => table(after)), undefined);
  const grown = step(before, [...before, ['', '']]);
  assert.equal(replayedCells(...grown, () => table([...before, ['x', '']])), undefined);
  const colored = [{ ...undo[0], patch: { ...undo[0].patch, points: [] } }], after2 = [{ ...redo[0], patch: { ...redo[0].patch, points: [{ x: 200 * 256 + 255, y: 1 }] } }];
  assert.equal(replayedCells(colored, after2, () => table([['Nom', 'Statut'], ['Accueil 2', ''], ['Paiement', 'réglé']])), undefined);
});

test('a formula left without one of its columns is named', () => {
  const fields = [{ id: 'total', kind: 'decimal', formula: [{ fieldId: 'prix' }, '*', { constant: '2' }] }, { id: 'prix', kind: 'decimal' }];
  assert.equal(brokenFormula(fields), undefined);
  assert.equal(brokenFormula(fields.slice(0, 1)), 0);
});

test('annuler une correction autour d’un mot en gras garde ce que quelqu’un a écrit et mis en gras ailleurs', () => {
  const words = entries => writeTableExtras({ w: writeStyledWords(new Map(entries.map(([place, value, start, end]) => [place, { hash: textHash(value), runs: [{ start, end, bold: true }] }]))) });
  const first = [['A', 'B'], ['Voir le guide', '']], second = [['A', 'B'], ['Voir vite le guide', '']];
  const undo = [{ kind: 'update', objectId: 'table', patch: { text: text(first), points: words([['1:0', 'Voir le guide', 8, 13]]) }, expectedText: text(second), expectedTableExtras: 'ancienne' }];
  const redo = [{ kind: 'update', objectId: 'table', patch: { text: text(second), points: words([['1:0', 'Voir vite le guide', 13, 18]]) }, expectedText: text(first) }];
  const now = table([['A', 'B'], ['Voir vite le guide', 'neuf ici']], { points: words([['1:0', 'Voir vite le guide', 13, 18], ['1:1', 'neuf ici', 0, 4]]) });
  const body = replayedCells(undo, redo, () => now);
  assert.equal(body.patch.text, text([['A', 'B'], ['Voir le guide', 'neuf ici']]));
  assert.equal(body.expectedTableExtras, tableExtrasMark(now.points));
  assert.deepEqual([...readTableStyle(body.patch.points).words].map(([place, { runs }]) => [place, runs[0].start, runs[0].end]).sort(), [['1:0', 8, 13], ['1:1', 0, 4]]);
});

test('annuler sa saisie garde le lien que quelqu’un a posé depuis dans la même cellule', () => {
  const points = (value, runs) => writeTableExtras({ w: writeStyledWords(new Map([['1:0', { hash: textHash(value), runs }]])) });
  const first = 'Voir le guide', second = 'Voir vite le guide', grid = value => text([['A'], [value]]);
  const undo = [{ kind: 'update', objectId: 'table', patch: { text: grid(first), points: points(first, [{ start: 8, end: 13, bold: true }]) }, expectedText: grid(second) }];
  const redo = [{ kind: 'update', objectId: 'table', patch: { text: grid(second), points: points(second, [{ start: 13, end: 18, bold: true }]) }, expectedText: grid(first) }];
  const now = table([['A'], [second]], { points: points(second, [{ start: 0, end: 4, link: 'https://exemple.fr/' }, { start: 13, end: 18, bold: true }]) });
  const body = replayedCells(undo, redo, () => now);
  assert.equal(body.patch.text, grid(first));
  assert.deepEqual(readTableStyle(body.patch.points).words.get('1:0').runs, [{ start: 0, end: 4, link: 'https://exemple.fr/' }, { start: 8, end: 13, bold: true }]);
});
