import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSameLine, mergeCellText } from '../../src/table-cells/merge-cell.ts';

const columns = [undefined, { kind: 'choice' }, { kind: 'paragraph' }, { kind: 'date' }];
const merge = (column, before, mine, saved, { row = 1, field } = {}) => mergeCellText({ dynamic: { columns } }, field, { row, column }, before, mine, saved);

test('deux ajouts dans une phrase se réunissent', () => {
  assert.equal(merge(0, 'relire', 'relire le plan', 'Bien relire'), 'Bien relire le plan');
  assert.equal(merge(2, 'relire', 'relire le plan', 'Bien relire'), 'Bien relire le plan');
});
test('une valeur ne se mélange jamais : choix, date, nombre, calcul, cellule vide ou valeur remplacée', () => {
  assert.equal(merge(1, 'À faire', 'À faire vite', 'Pas À faire'), null);
  assert.equal(merge(3, '2026-01-01', '2026-01-01 ou', 'le 2026-01-01'), null);
  assert.equal(merge(0, '12', '12 5', '3 12', { field: { kind: 'decimal' } }), null);
  assert.equal(merge(0, '', 'Léa', 'Paul'), null);
  assert.equal(merge(0, 'Léa', 'Paul', 'Zoé'), null);
  assert.equal(merge(0, 'oui', 'oui mais', 'non'), null);
  assert.equal(merge(0, '10', '10 €', '15'), null);
});
test('le nom d’une colonne typée reste une phrase', () => assert.equal(merge(3, 'Fin', 'Fin prévue', 'Date Fin', { row: 0 }), 'Date Fin prévue'));
test('une cellule trop longue une fois réunie ne se tronque pas', () => assert.equal(merge(0, 'a', `a ${'b'.repeat(1000)}`, `${'c'.repeat(1000)} a`), null));

test('une cellule ne se réunit que dans sa propre ligne', () => {
  const base = [['Qui', 'Quoi'], ['Léa', 'relire'], ['Paul', 'relire'], ['Zoé', 'appeler']], paul = { row: 2, column: 1 };
  const same = (rows, row, from = paul, start = base) => isSameLine(start, rows, from, { row, column: from.column });
  assert.equal(same([base[0], base[1], ['Paul', 'relire vite'], base[3]], 2), true);
  assert.equal(same([base[0], ['Paul', 'relire vite'], base[3]], 1), true);
  // Sa ligne supprimée : celle de Léa n’est pas la sienne.
  assert.equal(same([base[0], ['Léa', 'Bien relire'], base[3]], 1), false);
  // Sa ligne doublée, ou remplacée sur place par une autre.
  assert.equal(same([base[0], base[1], ['Paul', 'relire vite'], ['Paul', 'relire vite'], base[3]], 3), false);
  assert.equal(same([base[0], base[1], ['Marc', 'relire vite'], base[3]], 2), false);
  // Une seule colonne, ou des lignes semblables : tout le reste doit être resté en place.
  const list = [['À faire'], ['relire'], ['appeler']], second = { row: 1, column: 0 };
  assert.equal(same([['À faire'], ['relire vite'], ['appeler']], 1, second, list), true);
  assert.equal(same([['À faire'], ['relire vite']], 1, second, list), false);
});
