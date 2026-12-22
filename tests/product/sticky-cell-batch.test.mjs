import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseStickyBatch, stickyBatchLimits, stickyCellBatchPlacement } from '../../src/sticky-batch.ts';
import { parseStickyCellBatch, stickyCellLimits } from '../../src/sticky-cell-batch.ts';

function spreadsheet(input) {
  const result = parseStickyCellBatch(input);
  assert.equal(result.issue, null);
  return result.layout;
}

test('explicit TSV unquotes Excel cells and preserves multiline content, tabs and spaces', () => {
  const input = '\uFEFF A,1; \t\t"Il dit ""oui""\r\npuis part"\r\n\t"D\tE"\t';
  assert.deepEqual(spreadsheet(input), { rows: 2, columns: 3, cells: [
    { row: 0, column: 0, text: ' A,1; ' },
    { row: 0, column: 2, text: 'Il dit "oui"\r\npuis part' },
    { row: 1, column: 1, text: 'D\tE' },
  ] });
  assert.deepEqual(spreadsheet('unique\r'), { rows: 1, columns: 1, cells: [{ row: 0, column: 0, text: 'unique' }] });
  assert.deepEqual(spreadsheet('"\uFEFFvisible"'), { rows: 1, columns: 1, cells: [{ row: 0, column: 0, text: '\uFEFFvisible' }] });
});

test('sheet formulas stay literal and line-mode stays independent', () => {
  const text = '=1+2\t  @A1  \n"+1"\t-ABC';
  assert.deepEqual(spreadsheet(text).cells.map(cell => cell.text), ['=1+2', '  @A1  ', '+1', '-ABC']);
  assert.deepEqual(parseStickyBatch('  ancienne\tentrée  \nencore'), { notes: ['ancienne\tentrée', 'encore'], issue: null });
  assert.deepEqual(parseStickyCellBatch('valide\tcontenu\n"inachevé'), { layout: null, issue: { kind: 'malformed' } });
  assert.deepEqual(spreadsheet('\ufeff'), { rows: 0, columns: 0, cells: [] });
  assert.deepEqual(spreadsheet('\t  \t\r\n\r\n'), { rows: 2, columns: 3, cells: [] });
});

test('spreadsheet placement keeps holes and all empty borders without creating empty notes', () => {
  const grid = spreadsheet('\t\t\t\r\n\tA\t\t\r\n\r\n\t\tB\t\r\n\t\t\t\r\n');
  assert.deepEqual(grid, { rows: 5, columns: 4, cells: [
    { row: 1, column: 1, text: 'A' }, { row: 3, column: 2, text: 'B' },
  ] });
  const { bounds, objects } = stickyCellBatchPlacement(grid, { x: 250, y: 500 }, '#bde9e1');
  assert.deepEqual({ w: bounds.w, h: bounds.h }, { w: 712, h: 896 });
  assert.deepEqual(objects.map(note => ({ x: note.x - bounds.x, y: note.y - bounds.y, text: note.text })), [
    { x: 184, y: 184, text: 'A' }, { x: 368, y: 552, text: 'B' },
  ]);
  assert.ok(objects.every(note => note.type === 'sticky' && note.w === 160 && note.h === 160));
  assert.notEqual(objects[0].id, objects[1].id);
});

test('spreadsheet limits independently cap rows, columns, filled cells, cell content and input', () => {
  const sparseRows = Array.from({ length: stickyCellLimits.rows }, (_, index) => {
    const row = Array(stickyCellLimits.columns).fill('');
    if (index === stickyCellLimits.rows - 1) row[stickyCellLimits.columns - 1] = 'Dernière';
    return row.join('\t');
  });
  const sparseInput = sparseRows.join('\r\n');
  assert.deepEqual(spreadsheet(sparseInput), { rows: 50, columns: 100, cells: [{ row: 49, column: 99, text: 'Dernière' }] });
  assert.deepEqual(parseStickyCellBatch(`${sparseInput}\nX`), { layout: null, issue: { kind: 'grid-too-large' } });
  assert.deepEqual(parseStickyCellBatch(`${'\t'.repeat(stickyCellLimits.columns)}X`), { layout: null, issue: { kind: 'grid-too-large' } });

  const fullRow = Array(10).fill('x').join('\t');
  const full = Array(10).fill(fullRow).join('\n');
  assert.equal(spreadsheet(full).cells.length, stickyBatchLimits.notes);
  assert.deepEqual(parseStickyCellBatch(`${full}\nX`), { layout: null, issue: { kind: 'too-many-notes' } });
  const cell = '🟠'.repeat(stickyBatchLimits.noteLength / 2);
  assert.equal(spreadsheet(`a\t${cell}`).cells[1].text.length, stickyBatchLimits.noteLength);
  assert.deepEqual(parseStickyCellBatch(`a\t${cell}x`), { layout: null, issue: { kind: 'note-too-long', row: 0, column: 1 } });
  assert.deepEqual(parseStickyCellBatch(' '.repeat(stickyBatchLimits.inputLength + 1)), { layout: null, issue: { kind: 'input-too-long' } });
});

test('the full spreadsheet bounds fit the active workshop frame or reject the lot', () => {
  const grid = spreadsheet('A\t\n\tB');
  const frame = { id: 'cadre-tableur', x: 300, y: -400, w: 400, h: 350 };
  const location = { x: 1e8, y: -1e8 };
  const { bounds, objects } = stickyCellBatchPlacement(grid, location, '#fff1a5', frame);
  assert.ok(bounds.x >= frame.x && bounds.y >= frame.y && bounds.x + bounds.w <= frame.x + frame.w && bounds.y + bounds.h <= frame.y + frame.h);
  assert.ok(objects.every(note => note.frameParentId === frame.id));
  assert.throws(() => stickyCellBatchPlacement(grid, location, '#fff1a5', { ...frame, w: 40 }), /cadre est trop petit/u);
  assert.throws(() => stickyCellBatchPlacement(spreadsheet('\t'), location, '#fff1a5'), /au moins une cellule/u);
});
