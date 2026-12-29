import assert from 'node:assert/strict';
import { test } from 'node:test';
import { replayedCells } from '../../src/table-history.ts';
import { brokenFormula } from '../../server/table-formula.mjs';
import { serializeTableText } from '../../server/table-text.mjs';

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
