import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { normalizeTableFieldArchive, normalizeTableFieldState, portableTableFields } from '../../server/table-field-data.mjs';
import { normalizeTableRowLayout, projectTableRows } from '../../server/table-row-layout.mjs';
import { parseTableFormula } from '../../server/table-formula.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { operationInput } from '../../server/validation.mjs';

const rows = [['Nom', 'Charge', 'Double'], ['Même libellé', '2', '4'], ['Même libellé', '4', '8'], ['Déploiement', '8', '16']];
const text = serializeTableText(rows);
const fields = ['text', 'decimal', 'decimal'].map(kind => ({ id: randomUUID(), kind }));
fields[2].formula = parseTableFormula('B * 2', fields, 2);

test('dependency graphs are canonical DAGs over the data rows of their one grid', () => {
  const ids = Array.from({ length: 3 }, randomUUID);
  const [a, b, c] = ids;
  const twoEdges = [[b, c], [a, b]];
  assert.deepEqual(normalizeTableRowLayout({ ids, edges: twoEdges }, text),
    { ids, edges: twoEdges.toSorted(([left], [right]) => left < right ? -1 : 1) });
  assert.throws(() => normalizeTableRowLayout({ ids: [a, a, b], edges: [] }, text), /UUID distincts/u);
  assert.throws(() => normalizeTableRowLayout({ ids: [a, b], edges: [] }, text), /correspondre/u);
  for (const edges of [[[a, a]], [[a, randomUUID()]], [[a, b], [a, b]]]) {
    assert.throws(() => normalizeTableRowLayout({ ids, edges }, text), /deux lignes/u);
  }
  assert.throws(() => normalizeTableRowLayout({ ids, edges: [[a, b], [b, c], [c, a]] }, text), /boucle/u);
  assert.throws(() => normalizeTableRowLayout({ ids: Array.from({ length: 24 }, randomUUID), edges: [] }), /invalides/u);
  const maximumIds = Array.from({ length: 23 }, randomUUID);
  const maximumEdges = maximumIds.flatMap((id, i) => maximumIds.slice(i + 1).map(target => [id, target]));
  assert.equal(normalizeTableRowLayout({ ids: maximumIds, edges: maximumEdges }).edges.length, 253);
});

test('projected row identities remain stable even when cells have equal values', () => {
  const ids = Array.from({ length: 3 }, randomUUID);
  const twoEdges = [[ids[0], ids[1]], [ids[1], ids[2]]];
  const layout = { ids, edges: twoEdges };
  const changed = projectTableRows(layout, [2, 0, null, 1]);
  assert.deepEqual(changed.ids.slice(0, 2), [ids[2], ids[0]]);
  assert.equal(changed.ids[3], ids[1]);
  assert.ok(!ids.includes(changed.ids[2]));
  assert.deepEqual(changed.edges, twoEdges);
  assert.deepEqual(projectTableRows(changed, [0, 1, 2]), { ids: changed.ids.slice(0, 3), edges: [] });
});

test('legacy field state stays identical and native archives keep formulas and graph independent', () => {
  const ids = Array.from({ length: 3 }, randomUUID);
  const rowLayout = { ids, edges: [[ids[0], ids[1]]] };
  const expected = { generation: -3, fields };
  assert.deepEqual(normalizeTableFieldState(expected), expected);
  assert.throws(() => normalizeTableFieldState({ generation: -3, fields: null, rowLayout }), /colonnes/u);

  const objects = [{ id: 'grid', type: 'table', text }];
  const layouts = [{ objectId: 'grid', fields, rowLayout }];
  const { tableFields, tableFormulas, tableRowLayouts } = portableTableFields(layouts);
  assert.equal(Object.hasOwn(tableFields[0].fields[2], 'formula'), false);
  assert.deepEqual(tableRowLayouts, [{ objectId: 'grid', rowLayout }]);
  assert.deepEqual(normalizeTableFieldArchive(tableFields, objects, tableFormulas), [{ objectId: 'grid', fields }]);
  assert.deepEqual(normalizeTableFieldArchive(tableFields, objects, tableFormulas, tableRowLayouts), layouts);
  assert.throws(() => normalizeTableFieldArchive(tableFields, objects, tableFormulas,
    [{ objectId: 'other-grid', rowLayout }]), /grille typée/u);
  assert.throws(() => normalizeTableFieldArchive(tableFields, objects, tableFormulas,
    [{ objectId: 'grid', rowLayout: { ids, edges: [[ids[0], randomUUID()]] } }]), /deux lignes/u);

  const previous = { ...expected, rowLayout };
  const update = { id: randomUUID(), kind: 'update', objectId: 'grid', expectedText: text,
    expectedTableFields: previous, patch: { text, tableFields: fields } };
  assert.throws(() => operationInput(update), /Indiquez les identifiants/u);
  assert.deepEqual(operationInput({ ...update, patch: { ...update.patch, tableRowLayout: rowLayout } }).expectedTableFields, previous);
  assert.equal(operationInput({ ...update, patch: { ...update.patch, tableRowLayout: null } }).patch.tableRowLayout, null);
});

test('positional column evidence is admitted only at identity-preserving first typing and cannot be rewritten', () => {
  const ids = Array.from({ length: 3 }, randomUUID);
  const typed = rows[0].map(() => ({ id: randomUUID(), kind: 'text' }));
  const rowLayout = { ids, edges: [[ids[0], ids[1]]], legacyColumnIds: typed.map(field => field.id) };
  const activation = { id: randomUUID(), kind: 'update', objectId: 'grid', expectedText: text,
    expectedTableFields: { generation: -3, fields: null }, patch: { text, tableFields: typed, tableRowLayout: rowLayout } };
  assert.deepEqual(operationInput(activation).patch.tableRowLayout, rowLayout);
  assert.throws(() => operationInput({ ...activation, expectedTableFields: { generation: -3, fields: typed } }), /premier typage/u);
  assert.throws(() => operationInput({ ...activation, expectedText: serializeTableText([['Renommée', ...rows[0].slice(1)], ...rows.slice(1)]) }),
    /premier typage/u);
  assert.throws(() => operationInput({ ...activation,
    patch: { ...activation.patch, tableRowLayout: { ...rowLayout, legacyColumnIds: [...rowLayout.legacyColumnIds].reverse() } } }),
    /premier typage/u);
  const edit = { ...activation, expectedTableFields: { generation: -3, fields: typed, rowLayout } };
  assert.deepEqual(operationInput(edit).patch.tableRowLayout, rowLayout);
  const { legacyColumnIds, ...withoutEvidence } = rowLayout;
  assert.throws(() => operationInput({ ...edit, patch: { ...edit.patch, tableRowLayout: withoutEvidence } }), /rester inchangée/u);
  assert.deepEqual(projectTableRows(rowLayout, [2, 1, 0]).legacyColumnIds, legacyColumnIds);
});
