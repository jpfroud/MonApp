import assert from 'node:assert/strict';
import { test } from 'node:test';
import { losesStyle, placeExternalBoardPaste, prepareExternalBoardPaste } from '../../src/external-board-paste.ts';
import { readStyledMarkdown, styledPiece } from '../../src/styled-paste.ts';

const origin = 'https://canevif.example.test';
const support = { lists: true, links: true };
const read = text => readStyledMarkdown(text, origin);
const plan = text => prepareExternalBoardPaste(text, undefined, origin, read(text), support);
const mode = (prepared, kind) => prepared.modes.find(entry => entry.kind === kind);

const report = '# Bilan\n\nUn point **important** et [le guide](https://guide.example.test/).\n\n> À retenir\n\n- premier\n- second\n  - détail';

test('Markdown keeps its headings, quotes, emphasis, lists and links in one text', () => {
  const { text, format } = styledPiece(read(report).lines, support);
  assert.equal(text, 'Bilan\n\nUn point important et le guide.\n\nÀ retenir\n\npremier\nsecond\ndétail');
  const at = word => ({ start: text.indexOf(word), end: text.indexOf(word) + word.length });
  assert.deepEqual(format.label.runs, [{ ...at('Bilan'), bold: true }, { ...at('important'), bold: true },
    { ...at('le guide'), link: 'https://guide.example.test/' }, { ...at('À retenir'), italic: true }]);
  assert.deepEqual(format.label.list, [{ start: text.indexOf('premier'), kind: 'bullet', depth: 1 },
    { start: text.indexOf('second'), kind: 'bullet', depth: 1 }, { start: text.indexOf('détail'), kind: 'bullet', depth: 2 }]);
});

test('ordinary text, tables and lone dashes are not taken for Markdown', () => {
  for (const text of ['Bonjour\nà tous', 'a_b_c et 2 * 3 * 4', '- Oui, dit-elle.', '#idée\n#atelier', 'Nom\tVille\n**A**\tB', 'voir https://site.example.test/']) assert.equal(read(text), undefined, text);
});

test('each form carries the style it can hold: heading size, bullet, written number, plain notes', () => {
  const prepared = plan('# Suite\n1. un\n2. **deux**\n- trois');
  const laid = placeExternalBoardPaste(mode(prepared, 'paragraphs'), { x: 0, y: 0 }, '#fd8');
  assert.deepEqual(laid.objects.map(({ text, fontSize }) => [text, fontSize]), [['Suite', 40], ['1. un', undefined], ['2. deux', undefined], ['trois', undefined]]);
  assert.deepEqual(laid.formats.map(({ format: { label } }) => [label.basis, label.runs, label.list]), [
    ['Suite', [{ start: 0, end: 5, bold: true }], undefined], ['2. deux', [{ start: 3, end: 7, bold: true }], undefined],
    ['trois', undefined, [{ start: 0, kind: 'bullet', depth: 1 }]]]);
  const notes = placeExternalBoardPaste(mode(prepared, 'row-notes'), { x: 0, y: 0 }, '#fd8');
  assert.deepEqual(notes.objects.map(({ text }) => text), ['Suite', 'un', 'deux', 'trois']);
  assert.equal(notes.formats.length, 2);
  assert.equal(mode(prepared, 'table').text, prepareExternalBoardPaste('Suite\nun\ndeux\ntrois', undefined, origin).modes.find(({ kind }) => kind === 'table').text);
});

test('a numbered list that does not restart from 1 keeps the numbers of its author', () => {
  assert.equal(styledPiece(read('3. trois\n4. quatre').lines, support).text, '3. trois\n4. quatre');
  assert.equal(styledPiece(read('1. un\n1. deux').lines, support).format.label.list.length, 2);
  assert.deepEqual(styledPiece(read('- un\n- **deux**').lines), { text: '• un\n• deux', lost: true });
});

test('an invitation never leaves its token, in the words or behind them', () => {
  const secret = `${origin}/?invite=jeton-secret`;
  const { text, format } = styledPiece(read(`**À lire** : [entrez](${secret}) ou ${secret}\n- a\n- b`).lines, support);
  assert.doesNotMatch(text + JSON.stringify(format), /jeton-secret/u);
});

test('a style too rich for one text leaves the words, and says so', () => {
  const long = Array.from({ length: 200 }, (_, index) => `mot **gras${index}** fin`).join(' ') + '\nautre ligne';
  const prepared = plan(long);
  const laid = placeExternalBoardPaste(mode(prepared, 'block'), { x: 0, y: 0 }, '#fd8');
  assert.equal(laid.formats, undefined);
  assert.equal(losesStyle(mode(prepared, 'block'), laid), true);
  assert.match(laid.objects[0].text, /mot gras0 fin/u);
});

test('a paste is warned about from 100 Ko and refused, with its size, beyond 256 Ko', () => {
  const lines = size => Array.from({ length: Math.ceil(size / 5000) }, () => 'é'.repeat(2400)).join('\n');
  assert.equal(prepareExternalBoardPaste(lines(60_000), undefined, origin).notice, undefined);
  assert.match(prepareExternalBoardPaste(lines(150_000), undefined, origin).notice, /volumineux \(14\d Ko\)/u);
  assert.throws(() => prepareExternalBoardPaste(lines(290_000), undefined, origin), /pèse 2\d\d Ko\. Canevif en accepte 256/u);
});
