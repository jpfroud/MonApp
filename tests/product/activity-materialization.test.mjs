import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createActivityExportBudget, materializeActivity as materializeActivitySpoken } from '../../server/activity-materialization.mjs';
import { parseTableText, tableCellLimit, ordinaryTable } from '../../server/table-text.mjs';
import { operationInput } from '../../server/validation.mjs';
import { withPageLanguage } from '../../server/board-words.mjs';

// Comme une page en français.
const materializeActivity = (...given) => withPageLanguage('fr', () => materializeActivitySpoken(...given));

const requestId = '6ad83d14-4cf3-4794-91bd-2cc933df8720';
const id = '77b52139-81a1-42fa-af1b-221dfe36dddb';
const prompt = 'Comment avancer ?';
const at = (format, x = -120, y = 300) => ({ format, x, y, requestId });
const activity = (kind, settings, result) => ({ id, kind, prompt, settings, active: false, results: result });
const grids = operations => operations.map(operation => parseTableText(operation.object.text));

test('fresh activity publications respect the account and installation write budgets', () => {
  let time = 100;
  const budget = createActivityExportBudget(() => time);
  const limited = { status: 429, code: 'activity_export_rate_limited' };
  budget('board-a', 'editor-a', 300);
  assert.throws(() => budget('board-a', 'editor-a', 101), limited);
  budget('board-a', 'editor-a', 100);
  for (let index = 0; index < 5; index++) budget('board-b', `editor-${index}`, 400);
  assert.throws(() => budget('board-c', 'editor-c', 1), limited);
  time += 1_000;
  assert.doesNotThrow(() => budget('board-a', 'editor-a', 101));
});

function assertCanonical(operations, type) {
  for (const [index, operation] of operations.entries()) {
    assert.equal(operation.kind, 'create');
    assert.equal(operation.id, `activity-op-${requestId}-${index}`);
    assert.equal(operation.object.id, `activity-item-${requestId}-${index}`);
    assert.equal(operation.object.type, type);
    assert.deepEqual(operationInput(operation), operation);
  }
}

test('one hundred large escaped UTF-8 entries fit split canonical grids and a bounded grid of notes with exact labels', () => {
  const entries = Array.from({ length: 100 }, (_, index) => ({
    label: `${String(index).padStart(3, '0')}\n${'界'.repeat(248)}${'"\\'.repeat(124)}`, count: 1,
  }));
  assert.ok(entries.every(({ label }) => label.length === 500));
  const source = activity('text', {}, { responseCount: 174, entries, omittedEntryCount: 74 });
  const snapshot = structuredClone(source);
  const table = materializeActivity(source, at('table'));
  assert.ok(table.length > Math.ceil(entries.length / (ordinaryTable.rows - 4)), 'Le budget texte doit aussi répartir les lignes.');
  assertCanonical(table, 'table');
  assert.deepEqual(materializeActivity(source, at('table')), table);
  assert.deepEqual(source, snapshot);
  assert.ok(Buffer.byteLength(JSON.stringify(table)) <= 256 * 1024);
  for (const operation of table) assert.ok(operation.object.text.length <= ordinaryTable.text);
  const pages = grids(table);
  const prefix = [['Question', prompt], ['Réponses', '174'], ['Historique', '74 libellés supplémentaires omis de la projection.'], ['Réponse', 'Occurrences']];
  for (const page of pages) {
    assert.deepEqual(page.slice(0, prefix.length), prefix);
    assert.ok(page.length <= ordinaryTable.rows && page[0].length <= ordinaryTable.columns);
    assert.ok(page.every(row => row.length === page[0].length && row.every(cell => cell.length <= tableCellLimit)));
  }
  assert.deepEqual(pages.flatMap(page => page.slice(prefix.length)), entries.map(item => [item.label, String(item.count)]));

  const notes = materializeActivity(source, at('notes', 1e8, 1e8));
  assert.equal(notes.length, 101);
  assertCanonical(notes, 'sticky');
  assert.ok(Buffer.byteLength(JSON.stringify(notes)) <= 256 * 1024);
  assert.equal(notes[0].object.text, `${prompt}\nRéponses · 174\nHistorique · 74 libellés supplémentaires omis de la projection.`);
  assert.deepEqual(notes.slice(1).map(operation => operation.object.text), entries.map(item => `${item.label}\nOccurrences · 1`));
  for (const [index, { object }] of notes.entries()) {
    assert.ok(object.x >= -1e8 && object.y >= -1e8 && object.x + object.w <= 1e8 && object.y + object.h <= 1e8);
    for (const { object: previous } of notes.slice(0, index)) {
      assert.ok(previous.x + previous.w <= object.x || object.x + object.w <= previous.x
        || previous.y + previous.h <= object.y || object.y + object.h <= previous.y);
    }
  }
});

test('the historical 100-entry ceiling is signaled without an invented count, and short rows use the entire grid', () => {
  const entries = Array.from({ length: 100 }, (_, index) => ({ label: `Idée ${index + 1}`, count: 1 }));
  const oldResults = activity('words', {}, { responseCount: 100, entries });
  const [first] = grids(materializeActivity(oldResults, at('table')));
  assert.equal(first.length, ordinaryTable.rows);
  assert.deepEqual(first[2], ['Historique', 'La projection historique est limitée à 100 libellés.']);
  const [newSummary] = materializeActivity(activity('words', {}, { responseCount: 101, entries, omittedEntryCount: 1 }), at('notes'));
  assert.match(newSummary.object.text, /1 libellé supplémentaire omis de la projection\./u);
  const [small] = grids(materializeActivity(activity('words', {}, { responseCount: 1, entries: entries.slice(0, 1) }), at('table')));
  assert.deepEqual(small, [['Question', prompt], ['Réponses', '1'], ['Mot', 'Occurrences'], ['Idée 1', '1']]);
});

test('matrix materialization preserves the axis order and all zero counts', () => {
  const source = activity('matrix', { rows: ['Équipe, A', 'Équipe B'], columns: ['Priorité', '« En cours »', 'Terminé'] }, {
    responseCount: 5, entries: [], matrix: [[0, 2, 0], [0, 0, 3]],
  });
  const table = materializeActivity(source, at('table'));
  assertCanonical(table, 'table');
  assert.deepEqual(grids(table), [[['Question', prompt, '', ''], ['Réponses', '5', '', ''],
    ['Ligne / colonne', 'Priorité', '« En cours »', 'Terminé'], ['Équipe, A', '0', '2', '0'], ['Équipe B', '0', '0', '3']]]);
  const notes = materializeActivity(source, at('notes'));
  assertCanonical(notes, 'sticky');
  assert.deepEqual(notes.map(operation => operation.object.text), [
    `${prompt}\nRéponses · 5`,
    'Ligne · Équipe, A\nColonne · Priorité\nRéponses · 0', 'Ligne · Équipe, A\nColonne · « En cours »\nRéponses · 2',
    'Ligne · Équipe, A\nColonne · Terminé\nRéponses · 0', 'Ligne · Équipe B\nColonne · Priorité\nRéponses · 0',
    'Ligne · Équipe B\nColonne · « En cours »\nRéponses · 0', 'Ligne · Équipe B\nColonne · Terminé\nRéponses · 3',
  ]);
});

test('only closed quiz results determine the published answer, including when it received no votes', () => {
  const settings = { options: ['Rivière', 'Montagne', 'Prairie'], correctOption: 1 };
  const source = activity('quiz', settings, { responseCount: 2, correctOption: 2, correctCount: 0,
    entries: [{ label: 'Rivière', count: 0 }, { label: 'Montagne', count: 0 }, { label: 'Prairie', count: 2 }] });
  for (const format of ['table', 'notes']) {
    assert.throws(() => materializeActivity({ ...source, active: true, results: null }, at(format)), { status: 409, code: 'activity_open' });
  }
  assert.deepEqual(grids(materializeActivity(source, at('table'))), [[['Question', prompt, ''], ['Réponses', '2', ''], ['Bonnes réponses', '0', ''],
    ['Choix', 'Réponses', 'Solution'], ['Rivière', '0', ''], ['Montagne', '0', 'Bonne réponse'], ['Prairie', '2', '']]]);
  assert.deepEqual(materializeActivity(source, at('notes')).map(operation => operation.object.text), [
    `${prompt}\nRéponses · 2\nBonnes réponses · 0`, 'Rivière\nRéponses · 0', 'Montagne\nRéponses · 0\nBonne réponse', 'Prairie\nRéponses · 2',
  ]);
});

test('poll materialization distinguishes respondents and selections and preserves all options', () => {
  const options = Array.from({ length: 20 }, (_, index) => `Choix ${index + 1}`);
  const entries = options.map((label, index) => ({ label, count: index < 3 ? 1 : 0 }));
  const source = activity('poll', { options, maxSelections: 2 }, { responseCount: 2, selectionCount: 3, entries });
  const [grid] = grids(materializeActivity(source, at('table')));
  assert.deepEqual(grid, [['Question', prompt], ['Réponses', '2'], ['Total des sélections', '3'], ['Choix', 'Sélections'],
    ...entries.map(({ label, count }) => [label, String(count)])]);
  const notes = materializeActivity(source, at('notes'));
  assertCanonical(notes, 'sticky');
  assert.equal(notes.length, 21);
  assert.equal(notes[0].object.text, `${prompt}\nRéponses · 2\nTotal des sélections · 3`);
  assert.equal(notes.at(-1).object.text, 'Choix 20\nSélections · 0');
});

test('scale averages, ranked points and empty results retain their semantics', () => {
  const scale = activity('scale', { minLabel: 'Très faible', maxLabel: 'Très élevé', steps: 5 }, { responseCount: 2, average: 3.5,
    entries: [0, 0, 1, 1, 0].map((count, index) => ({ label: String(index + 1), count })) });
  const [scaleGrid] = grids(materializeActivity(scale, at('table')));
  assert.deepEqual(scaleGrid.slice(2, 6), [['Moyenne', '3,5 / 5'], ['Minimum', 'Très faible'], ['Maximum', 'Très élevé'], ['Note', 'Réponses']]);
  const [emptyScaleSummary] = materializeActivity({ ...scale, results: { responseCount: 0, average: null, entries: [] } }, at('notes'));
  assert.match(emptyScaleSummary.object.text, /Moyenne · —/u);

  const ranking = activity('rank', { options: ['A', 'B'] }, { responseCount: 2, entries: [{ label: 'B', count: 2 }, { label: 'A', count: 0 }] });
  const [rankGrid] = grids(materializeActivity(ranking, at('table')));
  assert.deepEqual(rankGrid.slice(2), [['Choix', 'Points'], ['B', '2'], ['A', '0']]);
  assert.equal(materializeActivity(ranking, at('notes'))[1].object.text, 'B\nPoints · 2');

  const empty = activity('text', {}, { responseCount: 0, entries: [] });
  assert.deepEqual(grids(materializeActivity(empty, at('table'))), [[['Question', prompt], ['Réponses', '0'], ['Réponse', 'Occurrences']]]);
  const [operation] = materializeActivity(empty, at('notes', -1e8, -1e8));
  assert.equal(operation.object.x, -1e8);
  assert.equal(operation.object.y, -1e8);
  assert.equal(operation.object.text, `${prompt}\nRéponses · 0`);
  assert.throws(() => materializeActivity(empty, at('notes', 1e8 + 1, 0)), { status: 400, code: 'invalid_request' });
  assert.throws(() => materializeActivity(empty, { ...at('notes'), requestId: 'not-an-identifier' }), { status: 400, code: 'invalid_request' });
  assert.throws(() => materializeActivity(empty, at('csv')), { status: 400, code: 'invalid_request' });
});
