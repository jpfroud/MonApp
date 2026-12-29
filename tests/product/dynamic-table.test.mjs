import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { readTableStyle, writeTableStyle, layoutTable } from '../../src/table-style.ts';
import { parseTableText, serializeTableText } from '../../src/table.ts';
import { insertTableLine, removeTableLines } from '../../src/table-structure.ts';
import { addLanes, addTextRows, chooseValue, columnChoices, newDynamicTable, readingOrder, renameTable, setColumnKind, sortDirection, sortRows, startDynamicTable } from '../../src/dynamic-table/dynamic-table.ts';
import { tableLanes } from '../../src/dynamic-table/table-lanes.ts';
import { numberDisplay, shownNumber } from '../../src/excel-number-format.ts';
import { wholeDay } from '../../src/typed-day.ts';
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
  assert.deepEqual(columnChoices(rowsOf(lanes), 1, { kind: 'choice', list: 1 }), ['À faire', 'En cours', 'Fait']);
  // Un titre « Status » écrit en français garde les choix français ; un tableau déjà rempli en anglais garde les siens.
  assert.deepEqual(columnChoices([['Tâche', 'Status'], ['Affiche', '']], 1, { kind: 'choice', list: 1 }), ['À faire', 'En cours', 'Fait']);
  assert.deepEqual(columnChoices([['Task', 'Status'], ['Poster', 'Done']], 1, { kind: 'choice', list: 1 }), ['To do', 'In progress', 'Done']);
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
  const lanes = exportedTable(table, new Map([[table.id, 'lanes']]));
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

const sorted = (values, direction = 1) => {
  const table = { ...start('skip'), text: serializeTableText([['Valeur'], ...values.map(value => [value])]) };
  return rowsOf(apply(table, sortRows(table, 0, direction))).slice(1).map(([value]) => value);
};

test('les dates se rangent dans le temps, pas par jour du mois', () => {
  assert.deepEqual(sorted(['15/01/2027', '02/03/2027', '28/12/2026']), ['28/12/2026', '15/01/2027', '02/03/2027']);
  assert.deepEqual(sorted(['1er mars 2027', '15 janv. 2027', 'mardi 2 février 2027', '2026-12-31', '3/2/27']), ['2026-12-31', '15 janv. 2027', 'mardi 2 février 2027', '3/2/27', '1er mars 2027']);
  assert.deepEqual(sorted(['Mars 2027', 'Avril 2027', 'Décembre 2026']), ['Décembre 2026', 'Mars 2027', 'Avril 2027']);
  assert.deepEqual(sorted(['02/03/2027 14:30', '02/03/2027 9h', '02/03/2027 09:15']), ['02/03/2027 9h', '02/03/2027 09:15', '02/03/2027 14:30']);
  // Une date qui ne se lit que mois en tête range toute la colonne ainsi.
  assert.deepEqual(sorted(['2/10/2027', '1/25/2027', '12/3/2026']), ['12/3/2026', '1/25/2027', '2/10/2027']);
  assert.deepEqual(sorted(['02/03/2024 10:00', '02/25/2024 10:00', '2/10/2024']), ['02/03/2024 10:00', '2/10/2024', '02/25/2024 10:00']);
  assert.deepEqual(sorted(['2024-05-01 10:00', '01/06/2024', '2024-05-01T09:00:30', '2024-05-01']), ['2024-05-01', '2024-05-01T09:00:30', '2024-05-01 10:00', '01/06/2024']);
  // Ni une version, ni un nom, ni une date impossible n’est une date.
  assert.deepEqual(sorted(['1.10.2', '1.2.10', '31/02/2027', 'Marseille 2']), ['1.2.10', '1.10.2', '31/02/2027', 'Marseille 2']);
});

test('les nombres se rangent par grandeur, avec leur signe, leur unité et leurs milliers', () => {
  assert.deepEqual(sorted(['-5 %', '3 %', '-12 %', '−20 %']), ['−20 %', '-12 %', '-5 %', '3 %']);
  assert.deepEqual(sorted(['1 200', '950', '12\u202f000,50', '1 000 €']), ['950', '1 000 €', '1 200', '12\u202f000,50']);
  assert.deepEqual(sorted(['b', '10', 'a', '9'], -1), ['b', 'a', '10', '9']);
});

test('un choix en accent décomposé rejoint sa colonne', () => {
  const table = fill(start('tasks'), [['a', 'À faire'.normalize('NFD'), '', ''], ['b', 'À faire', '', ''], ['c', 'Bloqué'.normalize('NFD'), '', '']]);
  assert.deepEqual(columnChoices(rowsOf(table), 1, { kind: 'choice', list: 1 }).filter(value => /faire|Bloqu/u.test(value)), ['À faire', 'Bloqué']);
  const lanes = tableLanes(rowsOf(table), readTableStyle(table.points), 1);
  assert.deepEqual(lanes.filter(({ cards }) => cards.length).map(({ value, cards }) => [value, cards.map(({ title }) => title)]), [['À faire', ['a', 'b']], ['Bloqué', ['c']]]);
});

test('une année tapée sur deux chiffres est de ce siècle ; une année inachevée n’en est pas une', () => {
  assert.deepEqual(['0027-05-12', '2027-05-12', '1999-01-01', '0202-05-12', '0002-05-12', '0000-01-01'].map(wholeDay), ['2027-05-12', '2027-05-12', '1999-01-01', undefined, undefined, undefined]);
});

test('Excel : les zéros d’un code et le pourcentage s’affichent comme dans le classeur, le reste garde sa valeur', () => {
  const shown = (text, code, id = 164) => { const display = numberDisplay(id, code); return display ? shownNumber(text, display) : text; };
  assert.equal(shown('1000', '00000'), '01000');
  assert.equal(shown('612345678', '0#" "##" "##" "##" "##'), '06 12 34 56 78');
  assert.equal(shown('612345678', '0#\\ ##\\ ##\\ ##\\ ##;@'), '06 12 34 56 78');
  assert.equal(shown('123', '[Red]"N°"000000'), 'N°000123');
  assert.equal(shown('1234567', '00000'), '1234567');
  assert.equal(shown('0.075', '0.0%'), '7,5 %');
  assert.equal(shown('0.28999999999999998', undefined, 9), '29 %');
  assert.equal(shown('-0.125', undefined, 10), '-12,5 %');
  for (const code of ['General', '0', '0.00', '#,##0', '#,##0.00\\ "€"', '0"%"', '# ?/?', '0.00E+00', '@', '#\\ ##0']) assert.equal(shown('1200', code), '1200', code);
  for (const text of ['-12', '1.5']) assert.equal(shown(text, '00000'), text);
});

test('une date enregistrée se lit dans la langue de la personne, sans changer ce que la cellule contient', async () => {
  const { shownDate } = await import('../../src/dynamic-table/shown-date.ts');
  const { installTexts } = await import('../../src/i18n/text.ts');
  assert.equal(shownDate('2027-03-02'), '2 mars 2027');
  for (const kept of ['', 'mardi', '2027-02-30', '2027-03', '3/2/27']) assert.equal(shownDate(kept), kept);
  try {
    installTexts({ language: 'en', locale: 'en-US', catalogues: [] });
    assert.equal(shownDate('2027-03-02'), 'Mar 2, 2027');
    installTexts({ language: 'en', locale: 'en-GB', catalogues: [] });
    assert.equal(shownDate('2027-03-02'), '2 Mar 2027');
  } finally { installTexts({ language: 'fr', locale: 'fr-FR', catalogues: [] }); }
});
