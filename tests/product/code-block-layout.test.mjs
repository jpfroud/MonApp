import assert from 'node:assert/strict';
import test from 'node:test';
import { codeBlockMetrics, layoutCodeBlock } from '../../src/code-block.ts';

const box = { x: -20, y: 30, w: 245, h: 145 };

test('code rows preserve blank lines and leading spaces with shared export coordinates', () => {
  const source = '  alpha\r\n\r\n\tb\r  \tfin\n';
  const layout = layoutCodeBlock(source, box);
  assert.deepEqual(layout, {
    header: { x: -20, y: 30, w: 245, h: 29 },
    body: { x: -20, y: 59, w: 245, h: 116 },
    textClip: { x: 22, y: 67, w: 191, h: 100 },
    label: { x: -8, baseline: 49 },
    lineNumberX: 13,
    lines: [
      { number: 1, text: '  alpha', baseline: 80 },
      { number: 2, text: '', baseline: 98 },
      { number: 3, text: '    b', baseline: 116 },
      { number: 4, text: '    fin', baseline: 134 },
      { number: 5, text: '', baseline: 152 },
    ],
  });
  assert.equal(source, '  alpha\r\n\r\n\tb\r  \tfin\n');
  assert.deepEqual(layoutCodeBlock(undefined, box).lines, [{ number: 1, text: '', baseline: 80 }]);
});

test('tabs follow four-column stops and count graphemes without splitting Unicode', () => {
  const source = '\tlet v\t= 1  \n  \t\tfin\ne\u0301\t💡\t👩‍💻\tu';
  assert.deepEqual(layoutCodeBlock(source, box).lines.map(line => line.text), [
    '    let v   = 1  ', '        fin', 'e\u0301   💡   👩‍💻   u',
  ]);
});

test('display text replaces unsafe XML and directional controls while keeping valid code points', () => {
  const source = '\0bad\ud801text\ufffe\u202e\nligne\u2028\u2029fin 👩‍💻';
  const displayed = layoutCodeBlock(source, box).lines.map(line => line.text);
  assert.deepEqual(displayed, ['�bad�text��', 'ligne', '', 'fin 👩‍💻']);
  assert.ok(displayed.every(text => text.isWellFormed()));
  assert.ok(source.includes('\ud801'));
  assert.ok(source.includes('\u202e'));
});

test('layout clips vertically and returns the entire logical line for horizontal clipping', () => {
  const longLine = 'let veryLongVariable = 42;'.repeat(20);
  const small = (w, h) => layoutCodeBlock(`${longLine}\nsecond`, { ...box, w, h });
  assert.equal(small(70, 63).textClip.w, 16);
  assert.deepEqual(small(70, 63).lines, [{ number: 1, text: longLine, baseline: 80 }]);
  assert.deepEqual(small(70, 62).lines, []);
  assert.deepEqual(small(54, 145).lines, []);
  const short = small(30, 12);
  assert.equal(short.header.h, 12);
  assert.equal(short.body.h, 0);
  assert.ok(short.label.baseline <= box.y + 12);
});

test('work bounds preserve complete surrogate pairs and cap visible lines', () => {
  const { sourceLimit, visibleLineLimit, lineHeight } = codeBlockMetrics;
  const prefix = 'x'.repeat(sourceLimit - 1);
  const boundary = layoutCodeBlock(`${prefix}💡suffix`, box);
  assert.equal(boundary.lines[0].text, prefix);
  assert.equal(layoutCodeBlock(`${prefix.slice(1)}💡`, box).lines[0].text, `${prefix.slice(1)}💡`);
  assert.equal(layoutCodeBlock('\t'.repeat(sourceLimit + 1), box).lines[0].text.length, sourceLimit * 4);

  const tall = layoutCodeBlock('x\n'.repeat(visibleLineLimit + 5), { ...box, h: 10_000 });
  assert.equal(tall.lines.length, visibleLineLimit);
  assert.deepEqual(tall.lines.at(-1), { number: visibleLineLimit, text: 'x', baseline: 80 + (visibleLineLimit - 1) * lineHeight });
});

test('invalid geometry is rejected without doing text layout', () => {
  for (const invalid of [{ w: 0 }, { h: -1 }, { x: NaN }, { y: Infinity }, { y: Number.MAX_VALUE, h: Number.MAX_VALUE }]) {
    assert.equal(layoutCodeBlock('line', { ...box, ...invalid }), null);
  }
});
