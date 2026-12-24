import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { readTableStyle, writeTableStyle, layoutTable } from '../../src/table-style.ts';
import { parseTableText, serializeTableText } from '../../src/table.ts';
import { insertTableLine, removeTableLines } from '../../src/table-structure.ts';
import { addLanes, addTextRows, chooseValue, columnChoices, newDynamicTable, readingOrder, renameTable, setColumnKind, sortDirection, sortRows, startDynamicTable } from '../../src/dynamic-table/dynamic-table.ts';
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
  // Un titre « Status » écrit en français garde les choix français ; un tableau déjà rempli en anglais garde les siens.
  assert.deepEqual(columnChoices([['Tâche', 'Status'], ['Affiche', '']], 1, 1), ['À faire', 'En cours', 'Fait']);
  assert.deepEqual(columnChoices([['Task', 'Status'], ['Poster', 'Done']], 1, 1), ['To do', 'In progress', 'Done']);
});

test('des textes déposés prennent les lignes vides puis en ajoutent, ou rien', () => {
  const table = fill(start('skip'), [['Un'], ['']]);
  assert.deepEqual(rowsOf(apply(table, addTextRows(table, rowsOf(table), ['A', 'B', 'C']))).flat(), ['Nom', 'Un', 'A', 'B', 'C']);
  assert.match(addTextRows(table, rowsOf(table), Array.from({ length: 99 }, () => 'x')), /plus que 98 lignes/u);
  const note = (id, x, y) => ({ id, x, y, w: 100, h: 100 });
  assert.deepEqual(readingOrder([note('d', 0, 130), note('b', 120, 0), note('a', 0, 20), note('e', 130, 110)]).map(({ id }) => id), ['a', 'b', 'd', 'e']);
});

test('un texte déposé évite les lignes et la première colonne masquées', () => {
  const table = fill(start('blank'), [['', '', ''], ['', '', '']]);
  const masked = { ...table, points: writeTableStyle({ ...readTableStyle(table.points), hidden: { rows: [1], columns: [0] } }) };
  assert.deepEqual(readTableStyle(masked.points).hidden, { rows: [1], columns: [0] });
  assert.deepEqual(rowsOf(apply(masked, addTextRows(masked, rowsOf(masked), ['A']))).slice(1), [['', '', ''], ['', 'A', '']]);
});

test('une valeur choisie suit sa ligne, ou se refuse si elle n’est plus reconnue', () => {
  const seen = [['Tâche', 'État'], ['Affiche', ''], ['Salle', ''], ['Repas', '']], base = serializeTableText(seen);
  const choose = now => chooseValue(now, base, { row: 1, column: 1 }, 'Fait');
  assert.deepEqual(choose([seen[0], seen[3], seen[2], seen[1]]).rows[3], ['Affiche', 'Fait']);
  assert.deepEqual(choose([seen[0], ['Neuve', ''], ...seen.slice(1)]).rows[2], ['Affiche', 'Fait']);
  assert.equal(typeof choose([seen[0], ['Affiches', ''], seen[2], seen[3], ['Neuve', '']]), 'string');
  const again = chooseValue([seen[0], ['Affiche', 'Fait'], seen[2], seen[3]], base, { row: 1, column: 1 }, '', 'Fait');
  assert.deepEqual(again.rows[1], ['Affiche', ''], 'un second appui part du premier, pas encore affiché');
  assert.equal(typeof choose([seen[0], ['Affiche', 'En cours'], seen[2], seen[3]]), 'string');
});

test('une page ancienne qui change un fond ne défait pas le tableau dynamique', () => {
  const table = start('tasks'), fillPoint = { x: 257, y: 1 };
  const keep = patch => ({ ...table, points: keepDynamicTable({ kind: 'update', objectId: 't', patch }, () => table).patch.points });
  assert.deepEqual(dynamicOf(keep({ points: [fillPoint] })), dynamicOf(table));
  const wider = keep({ points: [], text: serializeTableText(rowsOf(table).map(row => ['', ...row])) });
  assert.deepEqual([dynamicOf(wider).name, dynamicOf(wider).columns], ['Suivi des tâches', []]);
});

test('l’export SVG montre les cases vides et cochées', async () => {
  // Node lit les sources sans l’extension que Vite ajoute.
  const hook = registerHooks({ resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (error) {
      if (!specifier.startsWith('.')) throw error;
      return next(`${specifier}.ts`, context);
    }
  } });
  const { renderBoardSvg } = await import('../../src/board-svg.ts');
  hook.deregister();
  let table = fill(start('ideas'), [['Fanfare', '', '', '☑'], ['Tombola', '', '', '']]);
  table = { ...table, id: '6f1c1f0e-0000-4000-8000-000000000001' };
  const svg = await renderBoardSvg([table]).text();
  assert.match(svg, /☑/u);
  assert.match(svg, /☐/u);
});

test('le plan et le journal nomment le tableau, et gardent le contenu d’un tableau sans nom', async () => {
  const hook = registerHooks({ resolve(specifier, context, next) {
    try { return next(specifier, context); } catch (error) {
      if (!specifier.startsWith('.')) throw error;
      return next(`${specifier}.ts`, context);
    }
  } });
  const { readableText } = await import('../../src/object-text.ts');
  const { stepLabel } = await import('../../src/outline/step-label.ts');
  hook.deregister();
  const table = apply(start('decisions'), renameTable(start('decisions'), 'Choix du  comité'));
  assert.equal(readableText(table), 'Choix du comité');
  assert.equal(readableText({ ...table, points: undefined }), 'Décision · État · Décidée par · Le');
  assert.equal(readableText(start('blank')), 'Nom · Détail · Note', 'le nom de départ ne distingue pas un tableau d’un autre');
  assert.equal(stepLabel({ note: table }, false), 'Choix du comité');
  assert.equal(stepLabel({ note: table }, true), 'Étape masquée', 'le nom se cache comme le contenu');
});

test('un export garde le nom lisible sur une zone sombre et réduit une vue Colonnes trop large', async () => {
  const { exportedTable } = await import('../../src/dynamic-table/exported-table.ts');
  const lines = Array.from({ length: 6 }, (_, index) => [`Tâche ${index}`, `Étape ${index}`, 'Un détail assez long pour passer à la ligne dans sa carte', '']);
  const base = fill(start('tasks'), lines);
  const table = { ...base, id: '6f1c1f0e-0000-4000-8000-000000000002', points: apply(base, addLanes(base, rowsOf(base))).points };
  const lanes = exportedTable(table, new Set([table.id]));
  assert.equal(lanes.lanes, true);
  // Neuf colonnes de 200 ne tiennent pas dans la largeur : aucune ne déborde.
  for (const mark of lanes.marks) if (mark.kind === 'rect') assert.ok(mark.x >= table.x && mark.x + mark.w <= table.x + table.w + 0.001);
  for (const [title] of lines) assert.ok(lanes.marks.some(mark => mark.text === title));
  assert.equal(exportedTable(table).lanes, false);
  assert.equal(exportedTable(table).marks.filter(({ kind }) => kind === 'icon').length, 4);
  assert.equal(exportedTable({ ...table, points: undefined }), undefined);
  const { renderBoardSvg } = await import('../../src/board-svg.ts');
  const zone = { id: '6f1c1f0e-0000-4000-8000-000000000003', type: 'frame', fill: '#1b1c2b', x: table.x - 60, y: table.y - 80, w: table.w + 120, h: table.h + 160 };
  const nameInk = async objects => /fill="(#[\da-f]+)">Suivi des tâches</u.exec(await renderBoardSvg(objects).text())[1];
  assert.notEqual(await nameInk([zone, table]), await nameInk([table]));
});
