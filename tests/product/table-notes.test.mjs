import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTableText, tableCellLimit, tableFromCsv, tableFromNotes, tableRowLimit } from '../../src/table.ts';

test('notes become literal ordered rows and keep their tags in a second column', () => {
  const notes = Object.freeze([
    Object.freeze({ text: '  Ligne 1\n"Ligne 2", | & <texte> 🚀  ', tags: Object.freeze(['Risque', 'Équipe']) }),
    Object.freeze({ text: '=2+2' }),
    Object.freeze({ tags: Object.freeze(['Sans texte']) }),
  ]);
  const grid = tableFromNotes(notes, { x: 470, y: 120 });
  assert.equal(grid.type, 'table');
  assert.equal(grid.x + grid.w / 2, 470);
  assert.equal(grid.y + grid.h / 2, 120);
  assert.deepEqual(parseTableText(grid.text), [
    ['Post-it', 'Étiquettes'],
    [notes[0].text, 'Risque · Équipe'],
    ['=2+2', ''],
    ['', 'Sans texte'],
  ]);
  assert.deepEqual(parseTableText(tableFromNotes([{ text: 'Une note' }], { x: 0, y: 0 }).text), [['Post-it'], ['Une note']]);
});

test('the grid conversion uses the existing per-cell, row and total limits', () => {
  const center = { x: 0, y: 0 };
  const full = Array.from({ length: tableRowLimit - 1 }, (_, index) => ({ text: String(index) }));
  assert.equal(parseTableText(tableFromNotes(full, center).text).length, tableRowLimit);
  assert.throws(() => tableFromNotes([...full, { text: 'Autre' }], center), /99 post-it/u);
  assert.throws(() => tableFromNotes([], center), /99 post-it/u);
  assert.throws(() => tableFromNotes([{ text: 'x'.repeat(tableCellLimit + 1) }], center), /1024 caractères/u);
  assert.throws(() => tableFromNotes(Array.from({ length: 70 }, () => ({ text: 'x'.repeat(1024) })), center), /texte total/u);
});

test('the shared table placement keeps existing CSV geometry and literal cells', async () => {
  const table = await tableFromCsv(new File(['Nom;Équipe\n"Note, une";Valider'], 'grid.csv', { type: 'text/csv' }), { x: 200, y: 100 });
  assert.deepEqual(parseTableText(table.text), [['Nom', 'Équipe'], ['Note, une', 'Valider']]);
  assert.deepEqual([table.x, table.y, table.w, table.h], [60, 7.5, 280, 185]);
});
