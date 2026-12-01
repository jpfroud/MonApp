import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { normalizeTableFieldLayout, portableTableFields, normalizeTableFieldArchive, validateTableFieldCells } from '../../server/table-field-data.mjs';
import { applyTableFormulas, formatTableFormula, parseTableFormula } from '../../server/table-formula.mjs';
import { serializeTableText } from '../../server/table-text.mjs';

const bases = () => ['decimal', 'decimal', 'decimal', 'text'].map(kind => ({ id: randomUUID(), kind }));

test('row formulas use bounded decimal arithmetic, precedence, stable references and empty results', () => {
  const fields = bases();
  fields[2].formula = parseTableFormula('(A + 2,50) × B − 1 ÷ 3', fields, 2);
  assert.deepEqual(normalizeTableFieldLayout(fields), fields);
  const rows = [
    ['Quantité', 'Prix', 'Total', 'Projet'],
    ['2.5', '3', 'ancienne valeur', 'A'],
    ['', '2', 'ancienne valeur', 'B'],
    ['0', '0', 'ancienne valeur', 'C'],
    ['999999999999', '999999999999', 'ancienne valeur', 'D'],
    ['9007199254740993', '1', 'ancienne valeur', 'E'],
  ];
  const calculated = applyTableFormulas(rows, fields);
  assert.deepEqual(calculated.map(row => row[2]), ['Total', '14.66666667', '', '-0.33333333', '', '']);
  assert.equal(rows[1][2], 'ancienne valeur');
  const order = [2, 1, 0, 3];
  const movedFields = order.map(index => fields[index]);
  const movedRows = rows.map(row => order.map(index => row[index]));
  assert.equal(formatTableFormula(fields[2].formula, movedFields), '( C + 2.5 ) * B - 1 / 3');
  assert.equal(applyTableFormulas(movedRows, movedFields)[1][0], '14.66666667');

  for (const [expression, output] of [['−A', '-2.5'], ['0,1 + 0.2', '0.3'], ['2 + 3 * 4', '14'], ['1 / 0', ''], ['1 * -2', '-2']]) {
    const field = { ...fields[2], formula: parseTableFormula(expression, fields, 2) };
    assert.equal(applyTableFormulas(rows, [fields[0], fields[1], field, fields[3]])[1][2], output);
  }
  assert.doesNotThrow(() => validateTableFieldCells(serializeTableText(calculated), fields));
  assert.throws(() => validateTableFieldCells(serializeTableText(rows), fields), /cellules calculées/u);
});

test('row formulas reject unsupported input, references, archives and tampered results', () => {
  const fields = bases();
  for (const expression of ['JavaScript(1)', '1e100', '(A + B', '1 A', 'A +', 'A + Z', 'A + J', 'A + D', 'A + C', 'A + 0.123456789', '1+'.repeat(18) + '1']) {
    assert.throws(() => parseTableFormula(expression, fields, 2), Error, expression);
  }
  const formula = parseTableFormula('A * B', fields, 2);
  const active = fields.map((field, index) => index === 2 ? { ...field, formula } : field);
  assert.throws(() => normalizeTableFieldLayout(active.map((field, index) => index === 0 ? { ...field, formula: [{ constant: '2' }] } : field)), /colonnes décimales saisies/u);
  assert.throws(() => normalizeTableFieldLayout(active.map((field, index) => index === 2 ? { ...field, formula: [{ fieldId: fields[0].id, constant: '2' }] } : field)), /éléments/u);

  const objects = [{ id: 'grille', type: 'table', text: serializeTableText([['A', 'B', 'C', 'D'], ['1', '2', '2', 'note']]) }];
  const layouts = [{ objectId: 'grille', fields: active }];
  const { tableFields, tableFormulas } = portableTableFields(layouts);
  assert.deepEqual(tableFields, [{ objectId: 'grille', fields }]);
  assert.deepEqual(normalizeTableFieldArchive(tableFields, objects), tableFields);
  assert.deepEqual(normalizeTableFieldArchive(tableFields, objects, tableFormulas), layouts);
  assert.throws(() => normalizeTableFieldArchive(tableFields, objects, [{ ...tableFormulas[0], objectId: 'autre' }]), /grille typée/u);
  assert.throws(() => normalizeTableFieldArchive(layouts, objects, tableFormulas), /deux fois/u);
  assert.throws(() => normalizeTableFieldArchive(tableFields, [{ ...objects[0], text: objects[0].text.replace('"2","2"', '"2","3"') }], tableFormulas), /cellules calculées/u);
});
