import assert from 'node:assert/strict';
import { test } from 'node:test';
import { tableViewRowIndices } from '../../src/table.ts';

const view = { query: '', filterColumn: null, sortColumn: null, sortDirection: 'asc' };
const rule = (column, kind, operator, value = '') => ({ column, kind, operator, value });

test('advanced rules support all and any while quick search narrows either result', () => {
  const rows = [
    ['Produit', 'Montant', 'Équipe'],
    ['  ÉTÉ  ', '7,5', 'Équipe Nord'],
    ['ete indien', '10', 'Équipe Sud'],
    ['Printemps', '5', 'Équipe Nord'],
    ['été', '-2', 'Équipe Sud'],
    ['Automne', '4', 'Équipe Nord'],
  ];
  const rules = [rule(0, 'text', 'equals', ' eTe '), rule(1, 'decimal', 'greater', '4')];
  const indices = (mode, options = {}) => tableViewRowIndices(rows, { ...view, ...options, filters: { mode, rules } });
  assert.deepEqual(indices('all'), [0, 1]);
  assert.deepEqual(indices('any'), [0, 1, 2, 3, 4]);
  assert.deepEqual(indices('any', { query: 'NÖRD', filterColumn: 2, sortColumn: 1 }), [0, 3, 1]);
  assert.deepEqual(indices('any', { query: 'été', filterColumn: 2 }), [0]);
  assert.deepEqual(indices('all', { query: 'nord' }), [0, 1]);
  assert.deepEqual(tableViewRowIndices(rows, {
    ...view, filters: { mode: 'all', rules: [rule(0, 'text', 'contains', ' TÉ Ï ')] },
  }), [0, 2]);
});

test('decimal filters compare exact literals without rounding numbers or accepting formatted text', () => {
  const rows = [
    ['Montant'],
    ['9007199254740992'],
    ['9007199254740993'],
    ['9007199254740994,0000'],
    ['0,100000000000000000001'],
    ['.10'],
    ['0,1'],
    [' +000,100 '],
    ['-0'],
    ['-,20'],
    ['1e3'],
    ['1 234,50'],
    ['5 €'],
    ['  '],
  ];
  const filter = (operator, value, options = {}) => tableViewRowIndices(rows, {
    ...view, ...options, filters: { mode: 'all', rules: [rule(0, 'decimal', operator, value)] },
  });
  assert.deepEqual(filter('equals', '9007199254740993'), [0, 2]);
  assert.deepEqual(filter('greater', '9007199254740992', { sortColumn: 0, sortDirection: 'desc' }), [0, 3, 2]);
  assert.deepEqual(filter('equals', '0.1000'), [0, 5, 6, 7]);
  assert.deepEqual(filter('greater', '0,10'), [0, 1, 2, 3, 4]);
  assert.deepEqual(filter('equals', '+0,00'), [0, 8]);
  assert.deepEqual(filter('less', '-0.1'), [0, 9]);
});

test('date filters order real ISO dates and distinguish leap days from invalid dates', () => {
  const rows = [
    ['Échéance'],
    ['2024-02-28'],
    ['2024-02-29'],
    ['2024-03-01'],
    ['2023-02-29'],
    ['29/02/2024'],
    ['2024-2-29'],
    ['  '],
    ['2020-02-29'],
    ['2100-02-29'],
    ['2000-02-29'],
  ];
  const filter = operator => tableViewRowIndices(rows, {
    ...view, filters: { mode: 'all', rules: [rule(0, 'date', operator, ' 2024-02-29 ')] },
  });
  assert.deepEqual(filter('equals'), [0, 2]);
  assert.deepEqual(filter('less'), [0, 1, 8, 10]);
  assert.deepEqual(filter('greater'), [0, 3]);
});

test('empty rules trim whitespace and malformed or out-of-range rules do not filter rows', () => {
  const rows = [['Nom', 'Montant'], ['Été', '0'], ['Hiver', ' \t '], ['Automne', 'inconnu'], ['', '']];
  const invalid = [
    rule(-1, 'text', 'empty'), rule(2, 'text', 'empty'), rule(0.5, 'text', 'empty'),
    rule(0, 'text', 'equals', '  '), rule(0, 'text', 'greater', 'Été'),
    rule(1, 'decimal', 'equals', '1e2'), rule(1, 'decimal', 'contains', '0'),
    rule(0, 'date', 'equals', '2023-02-29'),
  ];
  const filter = (mode, rules) => tableViewRowIndices(rows, { ...view, filters: { mode, rules } });
  for (const mode of ['all', 'any']) {
    assert.deepEqual(filter(mode, invalid), [0, 1, 2, 3, 4]);
    assert.deepEqual(filter(mode, [...invalid, rule(0, 'text', 'equals', 'ete')]), [0, 1]);
  }
  assert.deepEqual(filter('all', [rule(1, 'decimal', 'empty', 'valeur ignorée')]), [0, 2, 4]);
  assert.deepEqual(filter('all', [rule(1, 'decimal', 'not-empty')]), [0, 1, 3]);
  assert.deepEqual(filter('all', [rule(0, 'text', 'empty'), rule(1, 'decimal', 'empty')]), [0, 4]);
});

test('draft filtering and sorting use confirmed rows and keep newly appended rows editable', () => {
  const reference = [
    ['Produit', 'Montant', 'Équipe'],
    ['Été', '30', 'Nord'],
    ['Hiver', '50', 'Nord'],
    ['été', '10', 'Nord'],
    ['été', '20', 'Sud'],
    ['été', '20', 'Nord'],
    ['été', '20', 'Nord'],
  ];
  const draft = [
    reference[0], ['Hiver', '0', 'Sud'], ['Été', '-80', 'Nord'], ['été', '60', 'Nord'],
    reference[4], reference[5], reference[6], ['Printemps', '97', 'Sud'],
  ];
  const settings = {
    ...view, query: 'Nord', filterColumn: 2, sortColumn: 1,
    filters: { mode: 'all', rules: [rule(0, 'text', 'equals', 'ete')] },
  };
  assert.deepEqual(tableViewRowIndices(draft, settings, reference), [0, 3, 5, 6, 1, 7]);
  assert.deepEqual(tableViewRowIndices(draft, settings), [0, 2, 5, 6, 3]);
});
