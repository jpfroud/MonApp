import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeCellText } from '../../src/table-cells/merge-cell.ts';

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
