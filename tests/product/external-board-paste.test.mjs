import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTableText, tableToCsv } from '../../src/table.ts';
import { prepareExternalBoardPaste, placeExternalBoardPaste } from '../../src/external-board-paste.ts';

const option = (plan, kind) => plan.modes.find(mode => mode.kind === kind);
const place = (plan, kind, frame) => placeExternalBoardPaste(option(plan, kind), { x: 0, y: 0 }, '#ffdd88', frame);

test('external tabular paste offers native modes and keeps cells, quotes, and formula text literal', () => {
  const input = '\uFEFFTitre\tValeur\tAutre\r\n"Idée\r\nSuite"\t\t=SUM(1,2)\r\n\t"Haut\tBas"\t"Un ""mot"""';
  const rows = [['Titre', 'Valeur', 'Autre'], ['Idée\r\nSuite', '', '=SUM(1,2)'], ['', 'Haut\tBas', 'Un "mot"']];
  const plan = prepareExternalBoardPaste(input);
  assert.deepEqual(plan.modes.map(({ kind }) => kind), ['table', 'cell-notes', 'row-notes', 'paragraphs', 'block']);
  const [table] = place(plan, 'table').objects;
  assert.equal(table.type, 'table');
  assert.deepEqual(parseTableText(table.text), rows);
  assert.ok(tableToCsv(rows).includes(`"'=SUM(1,2)"`));
  const cells = option(plan, 'cell-notes').layout.cells;
  assert.equal(cells.length, 7);
  assert.deepEqual(cells.slice(3, 5), [{ text: 'Idée\r\nSuite', row: 1, column: 0 }, { text: '=SUM(1,2)', row: 1, column: 2 }]);
  assert.deepEqual(place(plan, 'row-notes').objects.map(note => note.text), rows.map(row => row.join('\t')));
  assert.equal(place(plan, 'block').objects[0].text, input.slice(1));
});

test('plain text stays text and unsupported representations keep only safe bounded choices', () => {
  assert.equal(prepareExternalBoardPaste('Un texte seul\n'), undefined);
  const lines = prepareExternalBoardPaste('Une idée, intacte\n\n        Puis une autre');
  assert.deepEqual(place(lines, 'paragraphs').objects.map(({ type, text }) => [type, text]),
    [['text', 'Une idée, intacte'], ['text', 'Puis une autre']]);
  assert.deepEqual(parseTableText(place(lines, 'table').objects[0].text), [['Une idée, intacte'], [''], ['        Puis une autre']]);
  const malformed = prepareExternalBoardPaste('A\tB\n"Cellule inachevée\tB');
  assert.deepEqual(malformed.modes.map(mode => mode.kind), ['block']);
  assert.equal(place(malformed, 'block').objects[0].text, 'A\tB\n"Cellule inachevée\tB');
  const large = prepareExternalBoardPaste(Array.from({ length: 101 }, (_, index) => String(index)).join('\n'));
  assert.deepEqual(large.modes.map(mode => mode.kind), ['block']);
  assert.ok(!option(prepareExternalBoardPaste('A\t' + 'x'.repeat(1_100)), 'table'));
  assert.throws(() => prepareExternalBoardPaste('a\n'.repeat(40_000)), /65[ \s]?536/u);
  assert.throws(() => prepareExternalBoardPaste('"' + 'a'.repeat(9000) + '\t'), /aucun format/u);
});

test('placements fit an authorized frame and fail without a partial lot if it is too small', () => {
  const plan = prepareExternalBoardPaste('Idée\tPriorité\nA\tB');
  const frame = { id: 'atelier', x: 100, y: 250, w: 500, h: 400 };
  for (const { kind } of plan.modes) {
    const { bounds, objects } = place(plan, kind, frame);
    assert.ok(bounds.x >= frame.x && bounds.y >= frame.y);
    assert.ok(bounds.x + bounds.w <= frame.x + frame.w && bounds.y + bounds.h <= frame.y + frame.h);
    assert.ok(objects.every(object => object.frameParentId === frame.id));
  }
  assert.throws(() => place(plan, 'table', { ...frame, w: 40 }), /cadre.*petit/iu);
  assert.throws(() => place(plan, 'cell-notes', { ...frame, w: 40 }), /cadre.*petit/iu);
});
