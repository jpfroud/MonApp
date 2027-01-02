import assert from 'node:assert/strict';
import { test } from 'node:test';
import { calculateTableColumn, tableCellLimit, tableViewRowIndices } from '../../src/table.ts';

const result = (text, approximate = false) => ({ text, approximate });
const calculation = (kind, values) => calculateTableColumn([['99'], ...values.map(value => [value])],
  Array.from({ length: values.length + 1 }, (_, index) => index), 0, kind);

test('counts all nonblank visible data cells and excludes the heading', () => {
  const rows = [['En-tête'], ['0'], ['Texte'], ['  \t  '], [''], ['Non affiché']];
  assert.deepEqual(calculateTableColumn(rows, [0, 3, 1, 2, 4, 2, -1, 80], 0, 'count'), result('2'));
  assert.deepEqual(calculateTableColumn(rows, [0, 3, 4], 0, 'count'), result('0'));
  assert.equal(calculateTableColumn(rows, [1], 8, 'sum'), null);
  for (const kind of ['sum', 'average', 'min', 'max']) {
    assert.equal(calculateTableColumn(rows, [0, 3, 2], 0, kind), null);
    assert.deepEqual(calculateTableColumn(rows, [0, 1, 3, 2], 0, kind), result('0'));
  }
});

test('aggregates the original visible indices after filter and sort', () => {
  const rows = [['Montant', 'Équipe'], ['2,5', 'Été'], ['1000', 'Printemps'], ['-0.9', 'ete'], ['Absent', 'ÉTÉ']];
  const visible = tableViewRowIndices(rows, { query: 'ete', filterColumn: 1, sortColumn: 0, sortDirection: 'desc' });
  assert.deepEqual(visible, [0, 4, 1, 3]);
  assert.deepEqual(calculateTableColumn(rows, visible, 0, 'sum'), result('1,6'));
  assert.deepEqual(calculateTableColumn(rows, visible, 0, 'average'), result('0,8'));
  assert.deepEqual(calculateTableColumn(rows, visible, 0, 'min'), result('-0,9'));
  assert.deepEqual(calculateTableColumn(rows, visible, 0, 'max'), result('2,5'));
  assert.deepEqual(calculateTableColumn(rows, visible, 0, 'count'), result('3'));
  assert.equal(rows[1][0], '2,5');
});

test('takes exact sums and extrema outside the range of JavaScript Number', () => {
  const values = ['9007199254740993', '-9007199254740992', ',1', '.20', '1e3', '1 200,30', '5 €'];
  assert.deepEqual(calculation('sum', values), result('1201,6'));
  assert.deepEqual(calculation('min', values), result('-9007199254740992'));
  assert.deepEqual(calculation('max', values), result('9007199254740993'));
  assert.deepEqual(calculation('sum', ['1 200', '1\u00a0200,5', '1\u202f000\u202f000', '12 34', '1 2345']), result('1002400,5'));
  assert.deepEqual(calculation('sum', ['-0', '+0,000']), result('0'));
  assert.deepEqual(calculation('min', ['0,100000000000000000001', '.1']), result('0,1'));
  assert.deepEqual(calculation('max', ['0,100000000000000000001', '.1']), result('0,100000000000000000001'));
});

test('percentages add up together, and count as hundredths beside other numbers', () => {
  assert.deepEqual(calculation('sum', ['7,5 %', '2.5%', 'à voir']), result('10 %'));
  assert.deepEqual(calculation('average', ['10 %', '-20 %']), result('-5 %'));
  assert.deepEqual(calculation('max', ['9 %', '12,5 %']), result('12,5 %'));
  assert.deepEqual(calculation('sum', ['1', '5 %', '250 %', '0 %']), result('3,55'));
});

test('keeps finite averages exact and signals positive or negative repeating averages', () => {
  assert.deepEqual(calculation('average', ['12,34', '1.66']), result('7'));
  assert.deepEqual(calculation('average', ['1', ...Array(15).fill('0')]), result('0,0625'));
  assert.deepEqual(calculation('average', ['0,1', '0', '0']), result('0,0333333333333', true));
  assert.deepEqual(calculation('average', ['-2', '0', '0']), result('-0,666666666667', true));
  assert.deepEqual(calculation('average', ['.0000000000000001', '0', '0']), result('0,0000000000000000333333333333', true));
});

test('bounds a result to 1024 characters without losing an exact exponent when it fits', () => {
  const magnitude = `5${'0'.repeat(tableCellLimit - 1)}`;
  const sum = calculation('sum', [magnitude, magnitude]);
  assert.deepEqual(sum, result('1e+1024'));
  const tiny = `.${'0'.repeat(tableCellLimit - 2)}1`;
  assert.equal(tiny.length, tableCellLimit);
  assert.deepEqual(calculation('min', [tiny]), result('1e-1023'));
  const many = '9'.repeat(tableCellLimit);
  const rounded = calculation('sum', [many, many]);
  assert.deepEqual(rounded, result('2e+1024', true));
  const mixed = calculation('sum', [`1${'2'.repeat(1022)}`, '.123456789']);
  assert.equal(mixed.text.length, tableCellLimit);
  assert.equal(mixed.approximate, true);
  assert.match(mixed.text, /^1,2+e\+1022$/u);
});

test('thousands are read as each country writes them, and a result as the person does', async () => {
  const { installTexts } = await import('../../src/i18n/text.ts');
  const { numberOf } = await import('../../src/dynamic-table/dynamic-table.ts');
  const { cellOrder } = await import('../../src/cell-order.ts');
  // Sans ambiguïté, quelle que soit la langue.
  assert.deepEqual(calculation('sum', ['1,234,567.5', '1.234.567,5', '12,34,567', '１２']), result('3703714'));
  assert.deepEqual(['$1,200.50', '-$45', '¥1,200.0', '1.200,50 €'].map(numberOf), [1200.5, -45, 1200, 1200.5]);
  assert.equal(calculation('sum', ['192.168.100.200']), null);
  assert.deepEqual(calculation('sum', ['1,200', '0,125']), result('1,325'), 'in French, a comma is a decimal');
  installTexts({ language: 'en', locale: 'en-US', catalogues: [] });
  try {
    assert.deepEqual(calculation('sum', ['1,200', '950', '0.5']), result('2150.5'));
    assert.equal(numberOf('1,200'), 1200);
    assert.deepEqual(calculation('sum', ['12,5', '0,125']), result('12.625'), 'a French table stays readable');
    const prices = ['$1,200', '$950', '$45.50'];
    assert.deepEqual([0, 1, 2].sort(cellOrder(prices)).map(index => prices[index]), ['$45.50', '$950', '$1,200']);
  } finally { installTexts({ language: 'fr', locale: 'fr-FR', catalogues: [] }); }
});
