import assert from 'node:assert/strict';
import test from 'node:test';
import { drawRichCanvasText } from '../../src/board-rich-text-canvas.ts';
import { stickyTextBox } from '../../src/sticky-text-layout.ts';
import { normalizeBoardRichTextLines, projectBoardRichTextList } from '../../src/board-rich-text-layout.ts';

const ordered = (depth, continuation = false) => ({ kind: 'ordered', depth, ...(continuation && { continuation }) });
const bullet = depth => ({ kind: 'bullet', depth });

function formatted(text, items, defaults) {
  const basis = normalizeBoardRichTextLines(text);
  let start = 0;
  const list = basis.split('\n').flatMap((line, index) => {
    const item = items[index];
    const entry = item ? [{ ...item, start }] : [];
    start += line.length + 1;
    return entry;
  });
  return { version: 1, label: { basis, ...(defaults && { defaults }), ...(list.length && { list }) } };
}

test('ordered items resume their parent depth, reset descendants and skip continuations', () => {
  const text = 'A\nB\nC\nSuite de C\nD\nE\nF\nParagraphe\nG\nH\nI';
  const format = formatted(text, [ordered(1), ordered(2), ordered(3), ordered(3, true), ordered(2), ordered(1), ordered(2),
    undefined, ordered(1), bullet(1), ordered(1)]);
  const list = [...projectBoardRichTextList(text, format.label).values()];
  assert.deepEqual(list.map(({ marker }) => marker), ['1.', '1.', '1.', undefined, '2.', '2.', '1.', '1.', '•', '1.']);
  assert.deepEqual(list.map(({ groupStart }) => groupStart), [0, 0, 0, 0, 0, 0, 0, text.indexOf('G'), text.indexOf('G'), text.indexOf('G')]);
  assert.equal(list[3].depth, 3);
  assert.equal(format.label.basis, text);
});

test('the projection uses normalized paragraph offsets and an invalid structure stays inert', () => {
  const text = 'A\r\nB\rC';
  const label = formatted(text, [bullet(1), bullet(2), bullet(3)]).label;
  assert.deepEqual([...projectBoardRichTextList(text, label)].map(([start, { marker }]) => [start, marker]), [[0, '•'], [2, '•'], [4, '•']]);
  for (const changed of [
    { ...label, basis: 'Quelque chose a changé' },
    { ...label, list: [{ start: 0, ...bullet(1) }, { start: 1, ...bullet(2) }] },
    { ...label, list: [{ start: 0, ...bullet(1) }, { start: 2, ...bullet(3) }] },
    { ...label, list: [{ start: 0, ...bullet(1) }, { start: 2, ...bullet(4) }] },
    { ...label, list: [{ start: 0, ...bullet(1) }, { start: 4, ...ordered(1, true) }] },
    { ...label, list: [{ start: 0, ...bullet(1) }, { start: 2, ...ordered(1, true) }] },
  ]) assert.equal(projectBoardRichTextList(text, changed).size, 0);
});

function paint(text, format, { width = 112, height = 220, zoom = 1, ...options } = {}) {
  const draws = [];
  // Comme l’application : le texte d’un post-it se peint à l’intérieur de ses marges.
  const inner = options.type === 'sticky' && stickyTextBox({ type: 'sticky', x: 8, y: 12, w: width, h: height, ...options });
  const box = inner ? { x: 8 + inner.padding, y: 12 + inner.paddingTop, width: inner.width, height: inner.height } : { x: 8, y: 12, width, height };
  const context = {
    save() {}, restore() {}, beginPath() {}, rect() {}, clip() {}, fillRect() {},
    fillText(value, x, y) { draws.push({ value, x, y, font: this.font }); },
  };
  assert.equal(drawRichCanvasText(context, { id: 'list-recipe', type: 'text', x: 8, y: 12, w: width, h: height,
    fontSize: 14, ...options }, text, format, box, '#29263d', zoom), true);
  return draws;
}

test('wraps and continuations share the list indent at every zoom, including centered blocks', () => {
  const text = 'Deux mots et davantage\nSuite détaillée\nAutre';
  const format = formatted(text, [ordered(1), ordered(1, true), ordered(1)]);
  const draws = paint(text, format, { textAlign: 'center' });
  assert.deepEqual(paint(text, format, { textAlign: 'center', zoom: 2 }), draws);
  const markers = draws.filter(({ value }) => /^\d+\.$/u.test(value));
  const content = draws.filter(draw => !markers.includes(draw));
  assert.deepEqual(markers.map(({ value }) => value), ['1.', '2.']);
  assert.ok(content.length > 3, 'includes at least one visual wrap');
  assert.equal(new Set(content.map(({ x }) => x)).size, 1);
  assert.ok(markers.every(({ x }) => x < content[0].x));
  assert.ok(content.some(({ y }) => y > markers[0].y && y < markers[1].y));
  assert.equal(content.map(({ value }) => value).join('').replace(/\s/gu, ''), text.replace(/\s/gu, ''));
});

test('the number gutter does not move when the counter reaches two digits', () => {
  const nine = Array.from({ length: 9 }, () => 'Repère').join('\n');
  const ten = `${nine}\nRepère`;
  const first = paint(nine, formatted(nine, Array(9).fill(ordered(1))), { height: 260 });
  const second = paint(ten, formatted(ten, Array(10).fill(ordered(1))), { height: 260 });
  assert.equal(first.find(({ value }) => value === 'Repère').x, second.find(({ value }) => value === 'Repère').x);
  assert.ok(second.find(({ value }) => value === '10.').x >= 8);
});

test('an automatic sticky size accounts for nested gutters and paints an empty item marker', () => {
  const text = 'Parent\nEnfant\nAucun chevauchement\n';
  const size = ({ font }) => Number(/(\d+(?:\.\d+)?)px/u.exec(font)[1]);
  const plain = paint(text, formatted(text, [], { family: 'sans' }), { width: 130, height: 130, fontSize: undefined, type: 'sticky' });
  const format = formatted(text, [ordered(1), ordered(2), ordered(3), ordered(1)]);
  const nested = paint(text, format, { width: 130, height: 130, fontSize: undefined, type: 'sticky' });
  assert.ok(size(nested[0]) < size(plain[0]));
  assert.deepEqual(nested.filter(({ value }) => /^\d+\.$/u.test(value)).map(({ value }) => value), ['1.', '1.', '1.', '2.']);
  assert.ok(nested.every(({ x, y, value, font }) => x >= 8 && y < 142 && x + [...value].length * size({ font }) * .55 <= 138.00001));
});

test('automatic formatted stickies keep a whole word on one line even across style runs', () => {
  // Un mot presque aussi large que la note : c’est lui, et non le plafond d’une ligne, qui donne la taille.
  const text = 'Responsabilités partagées';
  const format = { version: 1, label: { basis: text, runs: [{ start: 0, end: 3, bold: true }] } };
  const draws = paint(text, format, { width: 159, height: 131, fontSize: undefined, type: 'sticky' });
  const lines = new Map();
  for (const { y, value } of draws) lines.set(y, (lines.get(y) ?? '') + value);
  assert.deepEqual([...lines.values()], ['Responsabilités', 'partagées']);
  assert.ok(draws.some(({ value, font }) => value === 'Res' && font.startsWith('normal 700 ')));
});

test('an automatic sticky keeps a single word together across styles on a standard note', () => {
  const text = 'Responsabilités';
  const format = { version: 1, label: { basis: text, runs: [{ start: 0, end: 3, bold: true }] } };
  const draws = paint(text, format, { width: 129, height: 105, fontSize: undefined, type: 'sticky' });
  assert.deepEqual(draws.map(({ value }) => value), ['Res', 'ponsabilités']);
  assert.equal(draws[0].y, draws[1].y);
  assert.ok(draws.every(({ font }) => font.includes('13.2890625px')));
});

test('automatic formatted stickies keep line breaks between Han characters', () => {
  const text = '你好世界'.repeat(4);
  const draws = paint(text, formatted(text, [], { family: 'sans' }), { width: 82, height: 182, fontSize: undefined, type: 'sticky' });
  assert.deepEqual(draws.map(({ value }) => value), ['你好世界你好世', '界你好世界你好', '世界']);
  assert.ok(draws.every(({ font }) => font.includes('16.528125px')), 'a tall note gives its lines a little more than a fifth of its width');
});
