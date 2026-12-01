import assert from 'node:assert/strict';
import { test } from 'node:test';
import { blankBoardChart, boardChartCsv, boardChartLimits, boardChartText, decodeBoardChart, encodeBoardChart, parseChartNumber } from '../../server/board-chart.mjs';
import { parseTableCsv } from '../../src/table.ts';

const prefix = 'monapp-chart/1\n';

test('chart drafts normalize UTF-16 text line breaks and encode ordered keys and finite numbers exactly', () => {
  const draft = { rows: [{ value: -0, label: ' Premier\r\nsemestre 🤝 ' }, { value: -2.125, label: 'Second semestre' }],
    unit: '\tms', series: 'Durée', title: ' Couverture <extrait> & contrôle ', kind: 'line' };
  const chart = { kind: 'line', title: draft.title, series: 'Durée', unit: '\tms', rows: [
    { label: ' Premier\nsemestre 🤝 ', value: 0 }, { label: 'Second semestre', value: -2.125 },
  ] };
  const literal = encodeBoardChart(draft);
  assert.equal(literal, prefix + JSON.stringify(chart));
  assert.deepEqual(decodeBoardChart(literal), chart);
  assert.equal(boardChartText(chart), ' Couverture <extrait> & contrôle \nDurée\n\tms\n Premier\nsemestre 🤝 \nSecond semestre');
  assert.equal(encodeBoardChart(blankBoardChart()), `${prefix}{"kind":"bar","title":"","series":"","unit":"","rows":[]}`);
  assert.notEqual(blankBoardChart().rows, blankBoardChart().rows);
  for (const malformed of [
    null, {}, literal + '\n', prefix + ' ' + JSON.stringify(chart), prefix + JSON.stringify(draft),
    literal.replace('"value":0', '"value":-0'), literal.replace('"value":0', '"value":0.0'),
    literal.replace('"value":0', '"value":1e-6'), literal.replace('"kind":"line"', '"kind":"line","kind":"line"'),
    literal.replace('"line"', '"scatter"'), literal.replace('monapp-chart/1', 'monapp-chart/2'),
    prefix + ' '.repeat(boardChartLimits.encoded),
  ]) assert.equal(decodeBoardChart(malformed), null);
});

test('French number entry accepts zero and six decimal places and rejects incomplete or ambiguous cells', () => {
  for (const [value, expected] of [
    ['0', 0], [' -0,000000 ', 0], ['+4.9', 4.9], ['-1,4', -1.4], ['.5', 0.5], [',25', 0.25],
    ['1,123456', 1.123456], ['-1000000000', -1e9], ['999999999.999999', 999999999.999999], ['0.000001', 0.000001],
  ]) assert.equal(parseChartNumber(value), expected);
  for (const invalid of [undefined, 0, '', ' ', '.', '+', '1.', '1,', '1,2.3', '1 000', '1 000', '1e3', '0x10', 'NaN',
    'Infinity', '0.0000001', '1.1234567', '1000000000.000001', '-1000000001', '12abc']) {
    assert.equal(parseChartNumber(invalid), null);
  }
});

test('chart shape, fields, categories and values honor bounds and pie retains zero distinct from missing', () => {
  assert.deepEqual(boardChartLimits, { title: 160, series: 80, unit: 24, label: 80, rows: 23, encoded: 8192 });
  const blank = blankBoardChart();
  for (const [field, limit] of [['title', 160], ['series', 80], ['unit', 24]]) {
    const data = { ...blank, [field]: '🤝'.repeat(limit / 2) };
    assert.deepEqual(decodeBoardChart(encodeBoardChart(data)), data);
    assert.throws(() => encodeBoardChart({ ...data, [field]: data[field] + 'a' }), RangeError);
  }
  const rows = Array.from({ length: 23 }, (_, i) => ({ label: `Ligne ${i + 1}`, value: i / 10 }));
  assert.deepEqual(decodeBoardChart(encodeBoardChart({ ...blank, rows })).rows, rows);
  assert.throws(() => encodeBoardChart({ ...blank, rows: [...rows, rows[0]] }), RangeError);
  assert.throws(() => encodeBoardChart({ ...blank, rows: [{ label: 'x'.repeat(81), value: 1 }] }), RangeError);
  for (const label of ['', '\t\n ', '\u200b', 'Ne pas\u0000couper', 'Surrogate \ud800']) {
    assert.throws(() => encodeBoardChart({ ...blank, rows: [{ label, value: 1 }] }), TypeError);
  }
  for (const value of ['1', undefined, NaN, -Infinity, 1e9 + 1, 0.0000001, 1.1234567]) {
    assert.throws(() => encodeBoardChart({ ...blank, rows: [{ label: 'Ligne', value }] }), RangeError);
  }
  const pie = { ...blank, kind: 'pie', rows: [{ label: 'Zéro', value: 0 }] };
  assert.deepEqual(decodeBoardChart(encodeBoardChart(pie)), pie);
  assert.throws(() => encodeBoardChart({ ...pie, rows: [{ label: 'Retrait', value: -0.1 }] }), /secteurs/u);
  assert.throws(() => encodeBoardChart({ ...blank, source: 'linked' }), TypeError);
  assert.throws(() => encodeBoardChart({ ...blank, rows: [{ label: 'Ligne', value: 1, color: 'blue' }] }), TypeError);
});

test('chart CSV neutralizes textual formulas and the editable-grid parser reads exact signed numbers', () => {
  const chart = { ...blankBoardChart(), series: '@Calcul', unit: 'ms', rows: [
    { label: ' =1+1', value: -4.125 }, { label: 'Point "quoted"', value: 0.000001 },
    { label: '\tDébut', value: 0 }, { label: '＋Texte', value: 5 },
  ] };
  const csv = boardChartCsv(chart);
  assert.ok(csv.startsWith('\ufeff"Catégorie","\'@Calcul (ms)"\r\n'));
  assert.ok(csv.includes('"\' =1+1",-4.125\r\n'));
  assert.deepEqual(parseTableCsv(csv), [
    ['Catégorie', "'@Calcul (ms)"], ["' =1+1", '-4.125'], ['Point "quoted"', '0.000001'], ["'\tDébut", '0'], ["'＋Texte", '5'],
  ]);
  assert.equal(boardChartCsv(blankBoardChart()), '\ufeff"Catégorie","Valeur"\r\n');
  assert.throws(() => boardChartCsv({ ...chart, rows: [{ label: 'Refusé', value: '=1+1' }] }), RangeError);
});
