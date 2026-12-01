import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { captureTableView, projectTableView, validSavedTableView } from '../../src/table-saved-view.ts';

const settings = {
  query: 'équipe azur', filterColumn: 5, sortColumn: 8, sortDirection: 'desc', groupColumn: 5,
  filterMode: 'any', rules: [{ column: 8, kind: 'decimal', operator: 'greater', value: '10,5' }],
  order: [8, 5, 12], hidden: [12],
};
const fields = ['text', 'decimal', 'date'].map(kind => ({ id: randomUUID(), kind }));

test('a saved view follows typed column identities across movement, renaming and appending', async () => {
  const grid = { columnIds: [5, 8, 12], headers: ['Équipe', 'Montant', 'Date'], fields, source: 'première révision' };
  const saved = await captureTableView('  Mes priorités ', grid, settings);
  assert.equal(saved.name, 'Mes priorités');
  assert.ok(validSavedTableView(saved));
  assert.deepEqual(saved.settings.order, [fields[1].id, fields[0].id, fields[2].id]);
  assert.equal(saved.settings.rules[0].column, fields[1].id);
  const amended = { columnIds: [3, 9, 15, 20], headers: ['Échéance', 'Valeur', 'Groupe', 'Responsable'],
    fields: [fields[2], fields[1], fields[0], { id: randomUUID(), kind: 'text' }], source: 'nouvelle révision' };
  assert.deepEqual(await projectTableView(saved, amended), {
    ...settings, filterColumn: 15, sortColumn: 9, groupColumn: 15,
    rules: [{ ...settings.rules[0], column: 9 }], order: [9, 15, 3], hidden: [3],
  });
  assert.equal(await projectTableView(saved, { ...grid, fields: [fields[0], { ...fields[1], kind: 'text' }, fields[2]] }), null);
  assert.equal(await projectTableView(saved, { ...grid, fields: [fields[0], { ...fields[1], id: randomUUID() }, fields[2]] }), null);
  assert.equal(validSavedTableView({ ...saved, settings: { ...saved.settings, hidden: saved.settings.order } }), false);
});

test('legacy views distinguish a header change from a cell edit and reject ambiguous structure changes', async () => {
  const grid = { columnIds: [5, 8, 12], headers: ['Équipe', 'Montant', 'Date'], fields: null, source: 'première révision' };
  const view = { ...settings, rules: [{ column: 8, kind: 'text', operator: 'contains', value: 'azur' }] };
  const saved = await captureTableView('Mes lignes', grid, view);
  assert.ok(validSavedTableView(saved));
  assert.deepEqual(saved.settings.order, [1, 0, 2]);
  assert.deepEqual(await projectTableView(saved, { ...grid, source: 'cellules modifiées' }), view);
  assert.equal(await projectTableView(saved, { ...grid, headers: ['Montant', 'Équipe', 'Date'] }), null);
  assert.equal(await projectTableView(saved, { ...grid, fields }), null);
  const ambiguous = { ...grid, headers: ['Équipe', 'équipe', 'Date'] };
  const exact = await captureTableView('Vue historique', ambiguous, view);
  assert.ok(validSavedTableView(exact));
  assert.deepEqual(await projectTableView(exact, ambiguous), view);
  assert.equal(await projectTableView(exact, { ...ambiguous, source: 'structure et cellules changées' }), null);
});

test('dependencies inherit positional views only while the recorded original column identities and basis agree', async () => {
  const grid = { columnIds: [5, 8, 12], headers: ['Équipe', 'Montant', 'Date'], fields: null, source: 'origine' };
  const expected = { ...settings, rules: [{ column: 8, kind: 'text', operator: 'contains', value: 'azur' }] };
  const positional = await captureTableView('Vue avant les dépendances', grid, expected);
  const fields = grid.columnIds.map(() => ({ id: randomUUID(), kind: 'text' }));
  const withRelations = { ...grid, fields, legacyColumnIds: fields.map(field => field.id) };
  assert.deepEqual(await projectTableView(positional, withRelations), expected);
  assert.deepEqual(await projectTableView(positional, { ...withRelations, source: 'lignes éditées' }), expected);
  assert.equal(await projectTableView(positional, { ...withRelations, legacyColumnIds: undefined }), null);
  assert.equal(await projectTableView(positional, { ...withRelations, fields: [fields[1], fields[0], fields[2]] }), null);
  assert.equal(await projectTableView(positional, { ...withRelations, fields: [{ ...fields[0], id: randomUUID() }, ...fields.slice(1)] }), null);
  assert.equal(await projectTableView(positional, { ...withRelations, fields: [{ ...fields[0], kind: 'decimal' }, ...fields.slice(1)] }), null);
  assert.equal(await projectTableView(positional, { ...withRelations, headers: ['Renommée', ...grid.headers.slice(1)] }), null);

  const repeated = { ...grid, headers: ['Montant', 'Montant', 'Date'] };
  const exact = await captureTableView('Vue avec deux montants', repeated, expected);
  assert.deepEqual(await projectTableView(exact, { ...withRelations, headers: repeated.headers }), expected);
  assert.equal(await projectTableView(exact, { ...withRelations, headers: repeated.headers, source: 'données modifiées' }), null);
});

test('saved Kanban and timeline remap their column identities and preserve an explicit single date', async () => {
  const identities = [...fields, { id: randomUUID(), kind: 'date' }];
  const first = { columnIds: [5, 8, 12, 31], headers: ['Équipe', 'Montant', 'Date', 'Livraison'], fields: identities, source: null };
  const last = { columnIds: [112, 115, 131, 118], headers: ['Date', 'Groupe', 'Échéance', 'Montant'],
    fields: [identities[2], identities[0], identities[3], identities[1]], source: null };
  const kanban = { mode: 'kanban', group: 5, title: 8 };
  const timeline = { mode: 'timeline', title: 5, start: 31, end: null, scale: 'week', anchor: '2032-04-04' };

  const lanes = await captureTableView('Colonnes personnelles', first, { ...settings, presentation: kanban });
  assert.deepEqual(lanes.settings.presentation, { ...kanban, group: identities[0].id, title: identities[1].id });
  assert.deepEqual((await projectTableView(lanes, last)).presentation, { ...kanban, group: 115, title: 118 });
  const calendar = await captureTableView('Dates personnelles', first, { ...settings, presentation: timeline });
  assert.equal(calendar.version, 1);
  assert.ok(validSavedTableView(calendar));
  assert.deepEqual(calendar.settings.presentation, { ...timeline, title: identities[0].id, start: identities[3].id });
  assert.deepEqual((await projectTableView(calendar, last)).presentation, { ...timeline, title: 115, start: 131 });
  const explicitEnd = await captureTableView('Dates complètes', first, {
    ...settings, presentation: { ...timeline, end: 12, scale: 'quarter' },
  });
  assert.deepEqual((await projectTableView(explicitEnd, last)).presentation, {
    ...timeline, title: 115, start: 131, end: 112, scale: 'quarter',
  });

  // This destination identity is absent only from the presentation, not the legacy settings.
  const removed = { ...first, columnIds: first.columnIds.slice(0, -1), fields, headers: first.headers.slice(0, -1) };
  assert.equal(await projectTableView(calendar, removed), null);
  const formerDate = { ...first, fields: identities.map((item, index) => index === 3 ? { ...item, kind: 'text' } : item) };
  assert.equal(await projectTableView(calendar, formerDate), null);
  assert.equal(await captureTableView('Date invalide', formerDate, { ...settings, presentation: timeline }), null);
  const formerGroup = { ...first, fields: identities.map((item, index) => index === 0 ? { ...item, kind: 'decimal' } : item) };
  assert.equal(await projectTableView(lanes, formerGroup), null);

  const plain = await captureTableView('Grille historique', first, settings);
  assert.equal(Object.hasOwn(plain.settings, 'presentation'), false);
  assert.deepEqual(await projectTableView(plain, first), settings);
});

test('the v1 payload rejects unreadable presentation shapes and invalid date anchors', async () => {
  const grid = { columnIds: [5, 8, 12], headers: ['Équipe', 'Montant', 'Date'], fields, source: null };
  const settingsWithView = { ...settings, presentation: { mode: 'timeline', title: 5, start: 12, end: null, scale: 'month', anchor: '2032-02-29' } };
  const view = await captureTableView('Dates valides', grid, settingsWithView);
  const stored = view.settings.presentation;
  for (const presentation of [null, [], { mode: 'calendar' }, { ...stored, scale: 'day' }, { ...stored, anchor: '2031-02-29' },
    { ...stored, anchor: 999 }, { ...stored, end: stored.start }, { ...stored, title: 'sans-identité' }]) {
    assert.equal(validSavedTableView({ ...view, settings: { ...view.settings, presentation } }), false);
  }
  assert.equal(await captureTableView('Dupliquer la date', grid, {
    ...settingsWithView, presentation: { ...settingsWithView.presentation, end: 12 },
  }), null);
});
