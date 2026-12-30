import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resolveSyncedCellLink } from '../../server/board-synced-copies.mjs';
import { followWords, isTableExtra, keepTableExtras, textHash, writeTableExtras } from '../../server/table-extras.mjs';
import { tableCellLinks } from '../../src/table-cells/table-cell-links.ts';
import { duplicateTableLine, insertTableLine, moveTableLine, removeTableLines } from '../../src/table-structure.ts';
import { losesLater, settleTable, tableWithWords } from '../../src/table-size.ts';
import { shownColumns, viewGroups } from '../../src/dynamic-table/table-views.ts';
import { followCellWords } from '../../src/table-cells/cell-word-formats.ts';
import { copiedCells, copiedCellsHtml, pasteInCell } from '../../src/table-cells/cell-clipboard.ts';
import { shownWords, writeStyledWords } from '../../src/table-cells/table-words.ts';
import { layoutTable, mergedTable, readTableStyle, writeTableStyle } from '../../src/table-style.ts';

const text = rows => `canevif/table\n${JSON.stringify(rows)}`;
const lines = [['Tâche', 'Note'], ['Voir le guide', 'x'], ['Affiche', 'y']];
const table = (rows = lines) => ({ id: 't', type: 'table', x: 0, y: 0, w: 480, h: 168, text: text(rows), points: [] });
const measure = (font, value) => value.length * (/\b700\b/u.test(font) ? 14 : 8);
const after = (object, asked) => {
  assert.notEqual(typeof asked, 'string', String(asked));
  const change = settleTable(object, asked, measure);
  return { ...object, ...(change.rows && { text: text(change.rows) }), ...(change.style && { points: writeTableStyle(change.style) }), ...change.box };
};
const format = (basis, ...runs) => ({ version: 1, label: { basis, runs } });
const bold = (object, row, column, start, end) => after(object, tableWithWords(object, { row, column, change: (_, value) => format(value, { start, end, bold: true }) }));
const words = object => Object.fromEntries(layoutTable(object, { x: 0, y: 0, width: object.w, height: object.h }).cells.flatMap(({ row, column, text: shown, words: found }) =>
  found ? [[`${row}:${column}`, found.label.runs.map(({ start, end }) => shown.slice(start, end)).join('|')]] : []));

test('les mots suivent leur ligne et leur colonne, et une copie les garde', () => {
  const object = bold(table(), 1, 0, 8, 13);
  assert.deepEqual(words(object), { '1:0': 'guide' });
  assert.deepEqual(words(after(object, insertTableLine(object, 'row', 1))), { '2:0': 'guide' });
  assert.deepEqual(words(after(object, moveTableLine(object, 'column', 0, 2))), { '1:1': 'guide' });
  assert.deepEqual(words(after(object, duplicateTableLine(object, 'row', 1))), { '1:0': 'guide', '2:0': 'guide' });
});

test('écrire autour d’un mot le garde, le réécrire l’ôte', () => {
  const object = bold(table(), 1, 0, 8, 13), rewrite = value => after(object, { rows: lines.map((row, index) => index === 1 ? [value, 'x'] : row) });
  assert.deepEqual(words(rewrite('Bien Voir le guide')), { '1:0': 'guide' });
  assert.deepEqual(words(rewrite('Rien')), {});
  assert.equal(rewrite('Rien').points.filter(isTableExtra).length, 0, 'aucun reste');
});

test('une page 1.0.5 qui ajoute une ligne ou change le texte ne peint rien de travers', () => {
  const object = bold(table(), 1, 0, 8, 13);
  const older = rows => ({ ...object, ...keepTableExtras({ kind: 'update', objectId: 't', patch: { text: text(rows), points: [] } }, () => object).patch });
  assert.deepEqual(words(older([lines[0], ['Neuve', ''], ...lines.slice(1)])), { '2:0': 'guide' });
  assert.deepEqual(words(older([lines[0], ['Voir la page', 'x'], lines[2]])), {});
  assert.deepEqual(words(older([lines[0], ['Voir vite le guide', 'x'], lines[2]])), { '1:0': 'guide' }, 'une correction à côté du mot le garde');
});

test('un mot plus large agrandit sa ligne au lieu de cacher du texte', () => {
  const long = [['A', 'B'], ['un deux trois quatre cinq six sept', ''], ['', '']], object = { ...after(table(long), { rows: long, fit: true }) };
  const wide = bold(object, 1, 0, 0, 30);
  assert.ok(wide.h > object.h || wide.w > object.w);
});

test('un lien douteux ne passe pas, une adresse écrite reste à côté d’un mot en gras', () => {
  const rows = [['Lien', ''], ['Voir https://exemple.fr vite', '']], object = bold(table(rows), 1, 0, 24, 28);
  assert.deepEqual(tableCellLinks(object).map(({ href }) => href), ['https://exemple.fr/']);
  const bad = after(object, tableWithWords(object, { row: 1, column: 0, change: (_, value) => format(value, { start: 0, end: 4, link: 'javascript:alert(1)' }) }));
  assert.ok(tableCellLinks(bad).every(({ href }) => href.startsWith('https://')));
});

test('la place épuisée, une nouvelle mise en forme se refuse et le dit ; rien de ce qui existe ne se perd', () => {
  const rows = [['A', 'B', 'C'], ...Array.from({ length: 90 }, (_, row) => [`mot ${row}`, `mot ${row}`, `mot ${row}`])];
  let object = table(rows), refused, count = 0;
  for (let row = 1; row <= 90 && !refused; row++) for (let column = 0; column < 3 && !refused; column++) {
    const asked = tableWithWords(object, { row, column, change: (_, value) => format(value, { start: 0, end: 3, color: '#b3261e' }) });
    if (typeof asked === 'string') refused = asked;
    else { object = after(object, asked); count += 1; }
  }
  assert.match(refused, /plus de place/u);
  assert.ok(count > 100, `${count} cellules avant le refus`);
  assert.match(duplicateTableLine(object, 'row', 1), /plus de place/u);
  // Le pire cas : chaque texte s’allonge jusqu’à sa limite devant le mot, et le tableau prend une ligne en tête.
  const longer = after(object, { rows: rows.map((cells, row) => cells.map(cell => row ? `${'x'.repeat(200)} ${cell}` : cell)) });
  assert.equal(Object.values(words(longer)).filter(word => word === 'mot').length, count);
  assert.equal(Object.keys(words(after(longer, insertTableLine(longer, 'row', 1)))).length, count);
  // Retirer un mot reste possible.
  const removed = tableWithWords(object, { row: 1, column: 0, change: () => null });
  assert.equal(Object.keys(words(after(object, removed))).length, count - 1);
});

test('une fusion dont on retire la première ligne garde le mot de son texte', () => {
  const rows = [['A', 'B'], ['Voir le guide', ''], ['', ''], ['Fin', '']], start = bold(table(rows), 1, 0, 8, 13);
  const { style } = layoutTable(start, { x: 0, y: 0, width: 480, height: 168 });
  const merged = { ...start, points: writeTableStyle({ ...style, merges: [{ row: 1, column: 0, rows: 2, columns: 1 }] }) };
  assert.deepEqual(words(after(merged, removeTableLines(merged, 'row', 1))), { '1:0': 'guide' });
});

test('une page 1.0.5 qui trie laisse les mots à leur ligne, même entre deux textes identiques', () => {
  const rows = [['A', 'B'], ['OK', 'un'], ['OK', 'deux']], object = bold(table(rows), 1, 0, 0, 2);
  const older = next => ({ ...object, ...keepTableExtras({ kind: 'update', objectId: 't', patch: { text: text(next), points: [] } }, () => object).patch });
  assert.deepEqual(words(older([rows[0], rows[2], rows[1]])), { '2:0': 'OK' });
  assert.deepEqual(words(older([rows[0], ['OK', ''], rows[1], rows[2]])), { '2:0': 'OK' });
});

test('le serveur fait suivre les mots comme la page', () => {
  const runs = [[8, 13, 3]], follow = after => followWords([[1, 0, textHash('Voir le guide'), runs]], [['A'], ['Voir le guide']], [['A'], [after]])[0]?.[3].map(([from, to]) => after.slice(from, to));
  assert.deepEqual(follow('Voir vite le guide'), ['guide']);
  assert.deepEqual(follow('Voir le guide ici'), ['guide']);
  assert.deepEqual(follow('Voir le guides'), ['guide']);
  assert.deepEqual(follow('Voir le guXide'), ['guXide']);
  assert.deepEqual(follow('Voir le de'), ['de']);
  assert.deepEqual(follow('Voir guide'), ['guide']);
  assert.equal(follow('Voir la page'), undefined);
  assert.equal(follow(''), undefined);
});

test('fusionner des cellules garde les mots de chacune, même après une cellule vide', () => {
  const rows = [['A', 'B', 'C'], ['', 'Voir le guide', 'Projet neuf']];
  const object = bold(bold(table(rows), 1, 1, 8, 13), 1, 2, 7, 11), { style } = layoutTable(object, { x: 0, y: 0, width: 480, height: 168 });
  const merged = after(object, mergedTable(style, rows, { row: 1, column: 0, rows: 1, columns: 3 }));
  assert.deepEqual(words(merged), { '1:0': 'guide|neuf' });
});

test('deux lignes de même texte gardent chacune leur lien, pour la page comme pour une copie liée', () => {
  const rows = [['A'], ['Ouvrir'], ['Ouvrir']], linked = (object, row, href) => after(object, tableWithWords(object, { row, column: 0, change: (_, value) => format(value, { start: 0, end: 6, link: href }) }));
  const object = linked(linked(table(rows), 1, 'https://un.fr/'), 2, 'https://deux.fr/');
  const materials = { m: { content: { ...object } } }, projection = { etag: 'e', copies: [{ id: 'c', material: 'm' }], materials };
  const open = row => resolveSyncedCellLink(projection, 'c', { witness: 'e', row, column: 0, start: 0, end: 6 });
  assert.deepEqual([1, 2].map(open), ['https://un.fr/', 'https://deux.fr/']);
  assert.deepEqual(tableCellLinks(object).map(({ href }) => href), ['https://un.fr/', 'https://deux.fr/']);
});

test('un tableau réglé par une version plus récente refuse qu’on change ses colonnes de rang', () => {
  const object = { ...table(), points: [{ x: 40_000 * 256 + 1, y: 2 + 16 * 2 }, { x: 40_001 * 256 + 1, y: 0x7b7d00 }] };
  assert.equal(losesLater(object, moveTableLine(object, 'column', 0, 2)), true);
  assert.equal(losesLater(object, insertTableLine(object, 'row', 1)), false);
});

test('coller une autre valeur retire le lien de l’ancienne ; couper et coller une plage garde le sien', () => {
  globalThis.window ??= { location: { origin: 'https://canevif.test' } };
  const rows = [['A', 'B', 'C'], ['Devis 101', '', ''], ['Voir le guide', 'x', '']];
  let object = after(table(rows), tableWithWords(table(rows), { row: 1, column: 0, change: (_, value) => format(value, { start: 0, end: 9, link: 'https://exemple.fr/101' }) }));
  object = after(object, tableWithWords(object, { row: 2, column: 0, change: (_, value) => format(value, { start: 8, end: 13, link: 'https://exemple.fr/guide' }) }));
  assert.deepEqual(tableCellLinks(after(object, pasteInCell(object, { row: 1, column: 0 }, 'Devis 102', ''))).map(({ href }) => href), ['https://exemple.fr/guide']);
  const chosen = { anchor: { row: 1, column: 0 }, focus: { row: 2, column: 1 } }, html = copiedCellsHtml(object, chosen), copied = copiedCells(object, chosen);
  const moved = after(object, pasteInCell(object, { row: 1, column: 1 }, copied, html));
  assert.deepEqual(words(moved), { '1:0': 'Devis 101', '1:1': 'Devis 101', '2:0': 'guide', '2:1': 'guide' });
  const secret = html.replace(encodeURIComponent('https://exemple.fr/guide'), encodeURIComponent('javascript:alert(1)'));
  assert.equal(tableCellLinks(after(object, pasteInCell(object, { row: 1, column: 1 }, copied, secret))).some(({ href }) => href.startsWith('javascript')), false);
});

test('cent adresses à côté d’un mot en gras se posent en une passe', () => {
  const value = `gras ${Array.from({ length: 60 }, (_, index) => `https://a.fr/${index}`).join(' ')}`, rows = [['A'], ...Array.from({ length: 60 }, () => [value])];
  const entries = new Map(rows.slice(1).map((_, row) => [`${row + 1}:0`, { hash: textHash(value), runs: [{ start: 0, end: 4, bold: true }] }]));
  const object = { ...table(rows), points: writeTableExtras({ w: writeStyledWords(entries) }) }, start = performance.now();
  assert.equal(tableCellLinks(object).length, 60 * 32);
  assert.ok(performance.now() - start < 2000, `${Math.round(performance.now() - start)} ms`);
});

test('un choix multiple né d’une colonne de phrases garde des groupes et une vue lisibles', () => {
  const rows = [['A', 'B'], ...Array.from({ length: 99 }, (_, row) => [Array.from({ length: 8 }, (_, index) => `v${row}-${index}`).join(', '), ''])];
  const style = { ...readTableStyle([]), dynamic: { name: '', columns: [{ kind: 'multi' }] } }, view = { id: 'v', type: 'table', name: '', filters: [], hidden: [0, 1] };
  const groups = viewGroups(rows, style, view, 0);
  assert.equal(groups.length, 61);
  assert.ok(groups.reduce((sum, group) => sum + group.rows.length, 0) < 200);
  assert.equal(new Set(groups.flatMap(group => group.rows)).size, 99, 'aucune ligne ne manque');
  assert.deepEqual(shownColumns(view, 2), [0, 1], 'une vue ne reste pas vide');
});

test('aux colonnes typées, coller une autre valeur retire aussi l’ancien lien', () => {
  const ids = { row: 'ligne', column: 'colonne' }, columns = [{ id: ids.column, kind: 'text' }];
  const kept = { version: 1, cells: [{ rowId: ids.row, columnId: ids.column, format: { basis: 'Contrat A', runs: [{ start: 0, end: 9, link: 'https://exemple.fr/a' }] } }] };
  const grid = value => ({ rows: [['A'], [value]], columns, lines: [ids.row] }), cell = [{ row: 1, column: 0 }];
  assert.equal(followCellWords(kept, grid('Contrat A'), grid('Contrat B'), { replaced: cell }), null);
  assert.deepEqual(followCellWords(kept, grid('Contrat A'), grid('Contrat A'), { replaced: cell }), kept);
  assert.ok(followCellWords(kept, grid('Contrat A'), grid('Contrat A signé'), {}));
  assert.deepEqual(pasteInCell(table([['A'], ['Contrat A']]), { row: 1, column: 0 }, 'Contrat B', '').replaced, cell);
});

test('« Sans valeur » écrit par quelqu’un et les cellules vides font deux groupes distincts', () => {
  const rows = [['A'], ['Sans valeur'], ['']], style = { ...readTableStyle([]), dynamic: { name: '', columns: [{ kind: 'choice' }] } };
  assert.deepEqual(viewGroups(rows, style, { id: 'v', type: 'table', name: '', filters: [], hidden: [] }, 0).map(({ value, rows: lines, rest }) => [value, lines, rest]), [['Sans valeur', [1], undefined], ['', [2], undefined]]);
});

test('une date dont un mot est mis en forme se montre comme les autres dates', () => {
  const words = { version: 1, label: { basis: '2026-12-29', runs: [{ start: 0, end: 4, bold: true }] } };
  assert.equal(shownWords(undefined, { row: 1, column: 0, text: '2026-12-29', shown: '29 déc. 2026', words }), undefined);
  assert.equal(shownWords(undefined, { row: 1, column: 0, text: '2026-12-29', words }), words);
});
