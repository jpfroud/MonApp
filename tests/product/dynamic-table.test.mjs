import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readTableStyle, writeTableStyle, layoutTable } from '../../src/table-style.ts';
import { parseTableText, serializeTableText } from '../../src/table.ts';
import { insertTableLine, removeTableLines } from '../../src/table-structure.ts';
import { addLanes, addTextRows, columnChoices, newDynamicTable, readingOrder, renameTable, setColumnKind, sortDirection, sortRows, startDynamicTable } from '../../src/dynamic-table/dynamic-table.ts';
import { keepDynamicTable } from '../../server/table-view-keep.mjs';

const blank = () => ({ id: 't', type: 'table', x: 0, y: 0, w: 720, h: 336, ...newDynamicTable() });
const apply = (table, change) => {
  assert.equal(typeof change, 'object', change);
  return { ...table, ...(change.rows && { text: serializeTableText(change.rows) }), ...(change.style && { points: writeTableStyle(change.style) }) };
};
const rowsOf = table => parseTableText(table.text);
const dynamicOf = table => readTableStyle(table.points).dynamic;
const start = kind => { const table = blank(); return apply(table, startDynamicTable(table, rowsOf(table), kind)); };
const fill = (table, rows) => ({ ...table, text: serializeTableText([rowsOf(table)[0], ...rows]) });

test('le départ guidé pose les colonnes typées, et « Passer » une colonne et cinq lignes', () => {
  assert.equal(dynamicOf(blank()).asking, true);
  const tasks = start('tasks');
  assert.deepEqual(rowsOf(tasks)[0], ['Tâche', 'État', 'Responsable', 'Échéance']);
  assert.deepEqual(dynamicOf(tasks).columns, [, { kind: 'choice', list: 1 }, { kind: 'person' }, { kind: 'date' }]);
  assert.deepEqual(rowsOf(start('skip')), [['Nom'], [''], [''], [''], [''], ['']]);
  assert.equal(typeof startDynamicTable(tasks, rowsOf(tasks), 'ideas'), 'string', 'une seconde réponse est refusée');
  const written = fill(blank(), [['Déjà écrit']]);
  assert.deepEqual(rowsOf(apply(written, startDynamicTable(written, rowsOf(written), 'tasks'))), [['Nom'], ['Déjà écrit']], 'un contenu arrivé avant la réponse reste');
});

test('le nom accentué et les types se relisent et suivent leurs colonnes', () => {
  let table = start('tasks');
  for (const name of ['Été 🌞 à Orléans', 'é'.repeat(60), '😀'.repeat(60)]) assert.equal(dynamicOf(apply(table, renameTable(table, name))).name, name);
  table = apply(table, addLanes(table, rowsOf(table)));
  table = apply(table, insertTableLine(table, 'column', 0));
  assert.deepEqual([dynamicOf(table).columns[2]?.kind, dynamicOf(table).group, dynamicOf(table).lanes], ['choice', 2, true]);
  table = apply(table, removeTableLines(table, 'column', 2));
  assert.deepEqual([dynamicOf(table).columns[2]?.kind, dynamicOf(table).group], ['person', undefined]);
});

test('une case vide se voit sans entrer dans le contenu', () => {
  let table = start('skip');
  table = apply(table, setColumnKind(table, 0, 'check'));
  const { cells } = layoutTable(table, { x: 0, y: 0, width: 720, height: 336 });
  assert.deepEqual(cells.slice(0, 2).map(({ text, shown }) => [text, shown]), [['Nom', 'Nom'], ['', '☐']]);
});

test('trier garde l’en-tête en tête et les vides en bas, et suit l’ordre des choix', () => {
  let table = fill(start('tasks'), [['b', 'Fait', '', '10'], ['', '', '', ''], ['a', 'À faire', '', '9'], ['c', 'En cours', '', '2,5']]);
  const first = change => rowsOf(apply(table, change)).map(row => row[0]);
  assert.deepEqual(first(sortRows(table, 1, 1)), ['Tâche', 'a', 'c', 'b', '']);
  assert.deepEqual(first(sortRows(table, 1, -1)), ['Tâche', 'b', 'c', 'a', '']);
  assert.deepEqual(first(sortRows(table, 3, 1)), ['Tâche', 'c', 'a', 'b', '']);
  table = apply(table, sortRows(table, 0, 1));
  assert.deepEqual([sortDirection(table, 0), sortDirection(table, 1), sortDirection(table, 2)], [1, undefined, undefined]);
});

test('la vue Colonnes ajoute un état quand aucun choix n’existe', () => {
  const table = fill(start('skip'), [['Un'], ['Deux']]);
  const lanes = apply(table, addLanes(table, rowsOf(table)));
  assert.deepEqual(rowsOf(lanes), [['Nom', 'État'], ['Un', ''], ['Deux', '']]);
  assert.deepEqual(columnChoices(rowsOf(lanes), 1, 1), ['À faire', 'En cours', 'Fait']);
});

test('des textes déposés prennent les lignes vides puis en ajoutent, ou rien', () => {
  const table = fill(start('skip'), [['Un'], ['']]);
  assert.deepEqual(rowsOf(apply(table, addTextRows(table, rowsOf(table), ['A', 'B', 'C']))).flat(), ['Nom', 'Un', 'A', 'B', 'C']);
  assert.match(addTextRows(table, rowsOf(table), Array.from({ length: 23 }, () => 'x')), /plus que 22 lignes/u);
  const note = (id, x, y) => ({ id, x, y, w: 100, h: 100 });
  assert.deepEqual(readingOrder([note('d', 0, 130), note('b', 120, 0), note('a', 0, 20), note('e', 130, 110)]).map(({ id }) => id), ['a', 'b', 'd', 'e']);
});

test('une page ancienne qui change un fond ne défait pas le tableau dynamique', () => {
  const table = start('tasks'), fillPoint = { x: 257, y: 1 };
  const keep = patch => ({ ...table, points: keepDynamicTable({ kind: 'update', objectId: 't', patch }, () => table).patch.points });
  assert.deepEqual(dynamicOf(keep({ points: [fillPoint] })), dynamicOf(table));
  const wider = keep({ points: [], text: serializeTableText(rowsOf(table).map(row => ['', ...row])) });
  assert.deepEqual([dynamicOf(wider).name, dynamicOf(wider).columns], ['Suivi des tâches', []]);
});
