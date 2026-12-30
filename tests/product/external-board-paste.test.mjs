import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTableText, tableToCsv } from '../../src/table.ts';
import { prepareExternalBoardPaste, placeExternalBoardPaste, readSpreadsheetPaste, spreadsheetHtmlLimit } from '../../src/external-board-paste.ts';

const option = (plan, kind) => plan.modes.find(mode => mode.kind === kind);
const place = (plan, kind, frame) => placeExternalBoardPaste(option(plan, kind), { x: 0, y: 0 }, '#ffdd88', frame);

const sheet = '<table><tr><td>Valeur non retenue</td></tr></table>';
const excel = '<meta name=Generator content="Microsoft Excel 16">' + sheet;

test('a single spreadsheet cell uses only plain text, accepts TSV quoting and preserves meaningful whitespace', () => {
  for (const html of [
    excel,
    '<HTML xmlns:x="urn:schemas-microsoft-com:office:excel"><!--StartFragment-->' + sheet + '<!--EndFragment--></HTML>',
    sheet.replace('<td>', '<td x:num="32">'),
    sheet.replace('<td>', '<td style=\'height:14px;mso-number-format:"0.00";\'>'),
    sheet.replace('<td>', '<td data-sheets-value="{&quot;1&quot;:2}">'),
    sheet.replace('<tr>', '<col style="mso-width-alt:2000"><tr>'),
  ]) {
    assert.deepEqual(readSpreadsheetPaste('\uFEFF  =1+2  \r\n', html), { kind: 'cell', text: '  =1+2  ' });
    assert.deepEqual(readSpreadsheetPaste('Écran 24"', html), { kind: 'cell', text: 'Écran 24"' });
    assert.deepEqual(readSpreadsheetPaste('"Une\t""idée""\r\nSuite"\n', html), { kind: 'cell', text: 'Une\t"idée"\r\nSuite' });
  }
});

test('spreadsheet hints require a table, a real marker and one cell in both representations', () => {
  for (const html of [
    '', sheet, '<meta name=Generator content="Microsoft Excel">', '<!--' + excel + '-->' + sheet,
    '<script>' + excel + '</script>' + sheet, '<style>' + excel + '</style>' + sheet,
    sheet.replace('<td>', '<td title="x:num=1">'), sheet.replace('<td>', '<td data-x:num="1">'),
    sheet.replace('Valeur', 'Microsoft Excel'), excel.padEnd(spreadsheetHtmlLimit + 1),
  ]) assert.equal(readSpreadsheetPaste('Une idée\n', html), undefined);
  for (const html of [
    excel.replace('</td>', '</td><td></td>'), excel.replace('<td>', '<td rowspan="2">'),
    excel.replace('<td>', '<td colspan=3>'), excel.replace('</tr>', '</tr><tr><td></td></tr>'),
  ]) assert.equal(readSpreadsheetPaste('Une idée', html).kind, 'range');
  for (const text of ['A\tB', 'A\nB', 'A\t', 'A\n\n', '"A\tB']) {
    assert.equal(readSpreadsheetPaste(text, excel).kind, 'range');
  }
  assert.equal(readSpreadsheetPaste(' \r\n', excel), undefined);
});

test('one populated row in a spreadsheet range keeps its choices, blank rows and frame', () => {
  for (const [html, raw, rows] of [
    [excel.replace('</tr>', '</tr><tr><td></td></tr>'), 'A\r\n\r\n', [['A'], ['']]],
    [excel.replace('<td>', '<td colspan=2>'), 'A', [['A']]],
  ]) {
    const plan = prepareExternalBoardPaste(raw, readSpreadsheetPaste(raw, html));
    assert.ok(plan);
    assert.deepEqual(parseTableText(place(plan, 'table').objects[0].text), rows);
    const frame = { id: 'groupe', x: 100, y: 200, w: 600, h: 500 };
    assert.equal(place(plan, 'row-notes', frame).objects[0].frameParentId, frame.id);
    assert.equal(prepareExternalBoardPaste(raw), undefined);
  }
});

test('a vertical spreadsheet range decodes an embedded quoted newline without changing ordinary text', () => {
  const raw = 'A\r\n"B\r\nC"\r\n';
  const range = readSpreadsheetPaste(raw, excel.replace('</tr>', '</tr><tr><td>B<br>C</td></tr>'));
  const plan = prepareExternalBoardPaste(raw, range);
  assert.deepEqual(parseTableText(place(plan, 'table').objects[0].text), [['A'], ['B\r\nC']]);
  assert.deepEqual(place(plan, 'row-notes').objects.map(note => note.text), ['A', 'B\r\nC']);
  assert.deepEqual(place(prepareExternalBoardPaste(raw), 'row-notes').objects.map(note => note.text), ['A', '"B', 'C"']);
});

test('one cell fits the editable note limit or fails explicitly without truncation', () => {
  const full = 'é'.repeat(8192);
  assert.equal(readSpreadsheetPaste(full + '\r\n', excel).text, full);
  assert.throws(() => readSpreadsheetPaste(full + 'a', excel), /8 192/u);
  assert.throws(() => readSpreadsheetPaste('a'.repeat(256 * 1024 + 1), excel), /pèse 257 Ko\. Canevif en accepte 256/u);
});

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
  assert.throws(() => prepareExternalBoardPaste('a\n'.repeat(140_000)), /pèse 274 Ko\. Canevif en accepte 256/u);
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
  assert.throws(() => place(plan, 'table', { ...frame, w: 40 }), /zone.*petit/iu);
  assert.throws(() => place(plan, 'cell-notes', { ...frame, w: 40 }), /zone.*petit/iu);
});

const capture = 'Coucou, voici un texte\nQui est sur plusieurs lignes\nEt de 3';

test('three plain lines give two notes above one, all the same size, without a per-cell choice', () => {
  const plan = prepareExternalBoardPaste(capture);
  assert.deepEqual(plan.modes.map(mode => mode.kind), ['table', 'row-notes', 'paragraphs', 'block']);
  assert.deepEqual(plan.refused, []);
  assert.equal(plan.preview, 'Coucou, voici un texte · Qui est sur plusieurs lignes · Et de 3');
  const { objects } = place(plan, 'row-notes');
  assert.deepEqual(objects.map(note => note.text), capture.split('\n'));
  assert.deepEqual(objects.map(({ x, y, w, h }) => [x, y, w, h]),
    [[-172, -172, 160, 160], [12, -172, 160, 160], [-172, 12, 160, 160]]);
  assert.equal(option(prepareExternalBoardPaste(`${capture}\r\n\r\n`), 'block').text, capture);
});

test('ten and fifty lines keep every line in reading order, whatever the blank lines between them', () => {
  for (const [length, columns] of [[10, 4], [50, 8]]) {
    const lines = Array.from({ length }, (_, index) => `Idée ${index + 1}`);
    const plan = prepareExternalBoardPaste(lines.join('\n\n'));
    const { objects } = place(plan, 'row-notes');
    assert.deepEqual(objects.map(note => note.text), lines);
    assert.equal(new Set(objects.map(note => note.x)).size, columns);
    assert.deepEqual(place(plan, 'paragraphs').objects.map(text => text.text), lines);
    // Une ligne vide reste une rangée du tableau : dix idées espacées en font dix-neuf, cinquante quatre-vingt-dix-neuf.
    assert.equal(option(plan, 'table')?.rows, length === 10 ? 19 : 99);
  }
});

test('a table can keep its first pasted row as data, unless the extra header row does not fit', () => {
  const table = option(prepareExternalBoardPaste('Sujet\tOrdre\nIdée\t2'), 'table');
  assert.deepEqual(parseTableText(table.text), [['Sujet', 'Ordre'], ['Idée', '2']]);
  assert.equal(table.unheaded.rows, 3);
  assert.deepEqual(parseTableText(table.unheaded.text), [['Colonne 1', 'Colonne 2'], ['Sujet', 'Ordre'], ['Idée', '2']]);
  const full = option(prepareExternalBoardPaste(Array.from({ length: 100 }, (_, index) => String(index)).join('\n')), 'table');
  assert.equal(full.rows, 100);
  assert.equal(full.unheaded, undefined);
});

test('a format the text exceeds is announced with its reason instead of silently missing', () => {
  const reasons = (text, spreadsheet) => Object.fromEntries(prepareExternalBoardPaste(text, spreadsheet).refused.map(({ kind, reason }) => [kind, reason]));
  const lines = (length, text = 'a') => Array.from({ length }, () => text).join('\n');
  assert.equal(reasons(Array(27).fill('a').join('\t')).table, '100 lignes et 26 colonnes au plus');
  assert.deepEqual(Object.keys(reasons(lines(101))), ['table', 'row-notes', 'paragraphs']);
  assert.deepEqual(reasons(`${'a'.repeat(601)}\nb`), { 'row-notes': '600 caractères au plus par post-it' });
  assert.match(reasons(`${'a'.repeat(1025)}\tb`).table, /trop long/u);
  assert.match(reasons(`${'a'.repeat(601)}\tb`)['cell-notes'], /600 caractères/u);
  assert.match(reasons(lines(51, 'a\tb'))['cell-notes'], /50 lignes et 100 colonnes/u);
  assert.match(reasons(Array.from({ length: 9 }, () => Array(12).fill('a').join('\t')).join('\n'))['cell-notes'], /100 post-it/u);
  assert.match(reasons(lines(3, 'a'.repeat(4000))).block, /8\s192 caractères/u);
  assert.deepEqual(reasons('A\tB\n"Cellule inachevée\tB'), Object.fromEntries(['table', 'cell-notes', 'row-notes', 'paragraphs']
    .map(kind => [kind, 'Guillemets mal placés dans le texte'])));
  // Une seule colonne de tableur n'a rien à répartir par cellule.
  const plan = prepareExternalBoardPaste('A\r\nB\r\n', { kind: 'range' });
  assert.deepEqual([...plan.modes, ...plan.refused].map(({ kind }) => kind), ['table', 'row-notes', 'paragraphs', 'block']);
});

test('un document de plusieurs pages se colle en plusieurs textes, sans rien perdre', () => {
  const words = text => text.split(/\s+/u).filter(Boolean);
  const page = Array.from({ length: 240 }, (_, index) => `Paragraphe ${index} : ${'une phrase entière du compte rendu. '.repeat(1 + index % 5)}`).join('\n\n');
  const single = `Début. ${'Une très longue phrase sans retour à la ligne. '.repeat(400)}Fin.`;
  const heavy = Array.from({ length: 60 }, (_, index) => `${index} ${'mot '.repeat(1040)}`).join('\n');
  for (const text of [page, single, heavy]) {
    const plan = prepareExternalBoardPaste(text);
    const { texts } = option(plan, 'paragraphs');
    assert.ok(texts.length > 1 && texts.length <= 100, String(texts.length));
    assert.ok(texts.every(item => item.length <= 8192));
    assert.deepEqual(words(texts.join('\n')), words(text));
    assert.equal(place(plan, 'paragraphs').objects.length, texts.length);
  }
  const emoji = option(prepareExternalBoardPaste('😀'.repeat(9000)), 'paragraphs');
  assert.ok(emoji.texts.every(item => item.isWellFormed()));
});

test('une ligne trop longue garde sa mise en forme, part après part, et celle des autres', () => {
  const long = 'mot '.repeat(3000).trim(), text = `Titre\n${long}\nFin`;
  const styled = { text, lines: [{ text: 'Titre', runs: [{ start: 0, end: 5, bold: true }] }, { text: long, runs: [{ start: 0, end: long.length, italic: true }] }, { text: 'Fin', runs: [] }] };
  const { styles, texts } = option(prepareExternalBoardPaste(text, undefined, undefined, styled, { lists: true, links: true }), 'paragraphs');
  assert.deepEqual(texts.join(' ').split(/\s+/u), text.split(/\s+/u));
  assert.ok(styles.some(({ format }) => format?.label.runs.some(run => run.bold)));
  assert.ok(texts.length > 1 && styles.filter(({ format }) => format?.label.runs.some(run => run.italic)).length > 1);
});

test('dans une zone étroite, un texte se mesure à sa vraie largeur, ou se refuse', () => {
  const plan = prepareExternalBoardPaste('Un\nDeux');
  const widths = [];
  const fit = ({ w }) => { widths.push(w); return 64000 / w; };
  const frame = { id: 'colonne', x: 0, y: 0, w: 216, h: 900 };
  const { objects } = placeExternalBoardPaste(option(plan, 'paragraphs'), { x: 100, y: 300 }, '#ffffff', frame, fit);
  // À la taille d’un paragraphe, il ne tient pas : ses lettres diminuent, mesurées à la largeur qu’elles prendront.
  assert.deepEqual([widths[0], widths.at(-1), objects[0].w, objects[0].h, objects[0].fontSize], [250, 200, 200, 320, undefined]);
  assert.equal(placeExternalBoardPaste(option(plan, 'paragraphs'), { x: 0, y: 0 }, '#ffffff', undefined, fit).objects[0].fontSize, 46);
  // Sur un petit écran, il ne dépasse pas la place donnée.
  assert.equal(placeExternalBoardPaste(option(plan, 'paragraphs'), { x: 0, y: 0 }, '#ffffff', undefined, fit, 343).objects[0].w, 343);
  // Un titre reste plus grand que le corps, à la taille du panneau comme dans une zone étroite.
  const titled = { kind: 'paragraphs', texts: ['Titre', 'Corps'], styles: [{ text: 'Titre', fontSize: 64 }, { text: 'Corps' }] };
  const sizes = (...place) => placeExternalBoardPaste(titled, { x: 100, y: 300 }, '#ffffff', ...place).objects.map(({ fontSize }) => fontSize);
  assert.deepEqual(sizes(undefined, fit), [64, 46]);
  assert.deepEqual(sizes(frame, fit), [32, undefined]);
  assert.throws(() => placeExternalBoardPaste(option(plan, 'paragraphs'), { x: 100, y: 300 }, '#ffffff', { ...frame, h: 500 }, fit), /zone.*petite/iu);
});
