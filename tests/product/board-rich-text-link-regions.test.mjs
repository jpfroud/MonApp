import assert from 'node:assert/strict';
import { test } from 'node:test';
import * as canvasText from '../../src/board-rich-text-canvas.ts';

const firstHref = 'https://links.example.test/first';
const secondHref = 'https://links.example.test/second';
const box = { x: 120, y: 80, width: 100, height: 80 };
const object = (id, fields = {}) => ({ id, type: 'text', x: box.x, y: box.y, w: box.width, h: box.height,
  fontSize: 10, textAlign: 'left', ...fields });
const format = (basis, runs, list) => ({ version: 1, label: { basis, runs, ...(list && { list }) } });

function regions(note, text, label, content = box, zoom = 1) {
  return canvasText.readRichCanvasTextLinkRegions(note, text, label, content, '#29263d', zoom);
}

test('link targets share wrap and alignment with the painted rich runs', () => {
  const text = 'Alpha Bravo';
  const label = format(text, [{ start: 0, end: text.length, link: firstHref }]);
  const content = { ...box, width: 35, height: 40 };
  const note = object('wrap', { textAlign: 'center' });
  const result = regions(note, text, label, content);
  assert.deepEqual(result.map(({ href, label, start, end, fragmentStart, fragmentEnd }) =>
    [href, label, start, end, fragmentStart, fragmentEnd]), [
    [firstHref, text, 0, 11, 0, 5], [firstHref, text, 0, 11, 6, 11],
  ]);
  assert.deepEqual(result.map(({ box }) => [box.x, box.y, box.width]), [[123.75, 81.75, 27.5], [123.75, 95.25, 27.5]]);

  const actual = [];
  canvasText.visitRichCanvasText(canvasText.readRichCanvasTextLayout(note, text, label, content, '#29263d'), content, {
    text(value, x, baseline) { actual.push({ value, x, baseline }); },
    rule() {},
  });
  assert.deepEqual(actual.map(({ value, x }) => [value, x]), [['Alpha', result[0].box.x], ['Bravo', result[1].box.x]]);
});

test('adjacent destinations stay distinct at the painted boundary and obsolete formats have no hit area', () => {
  const text = 'PlanSuite';
  const label = format(text, [
    { start: 0, end: 2, link: firstHref, bold: true }, { start: 2, end: 4, link: firstHref },
    { start: 4, end: 9, link: secondHref },
  ]);
  const note = object('adjacent', { textAlign: 'right' });
  const result = regions(note, text, label);
  assert.deepEqual(result.map(({ href, label, start, end, fragmentStart, fragmentEnd }) =>
    [href, label, start, end, fragmentStart, fragmentEnd]), [
    [firstHref, 'Plan', 0, 4, 0, 2], [firstHref, 'Plan', 0, 4, 2, 4],
    [secondHref, 'Suite', 4, 9, 4, 9],
  ]);
  const [first, continued, second] = result;
  assert.equal(first.box.x + first.box.width, continued.box.x);
  assert.equal(continued.box.x + continued.box.width, second.box.x);
  assert.equal(second.box.x + second.box.width, box.x + box.width);
  assert.equal(first.box.y, second.box.y);
  assert.deepEqual(regions(note, text + ' corrigé', label), []);
  assert.deepEqual(regions(note, text, format(text, [{ start: 0, end: 4, underline: true }])), []);
});

test('no hit area survives clipping or the draw-time text size cutoff', () => {
  const text = 'Long';
  const label = format(text, [{ start: 0, end: text.length, link: firstHref }]);
  const note = object('clip', { textAlign: 'center' });
  const content = { ...box, width: 3, height: 11 };
  const [visible] = regions(note, text, label, content);
  assert.deepEqual(visible.box, { x: box.x, y: box.y + 1.75, width: 3, height: 9.25 });
  assert.deepEqual([visible.fragmentStart, visible.fragmentEnd], [0, 1]);
  assert.deepEqual(regions(note, text, label, { ...content, height: 1 }), []);
  assert.deepEqual(regions(note, text, label, content, .69), []);
  assert.equal(regions(note, text, label, content, .7).length, 1);

  const sticky = object('note-zoom', { type: 'sticky' });
  assert.deepEqual(regions(sticky, text, label, box, .39), []);
  assert.equal(regions(sticky, text, label, box, .4).length, 1);
});

test('list markers have no hit area and a continued item keeps its nested text indent', () => {
  const text = 'Plan\nGuide\nSuite';
  const label = format(text, [{ start: 5, end: text.length, link: firstHref }], [
    { start: 0, kind: 'bullet', depth: 1 },
    { start: 5, kind: 'bullet', depth: 2 },
    { start: 11, kind: 'bullet', depth: 2, continuation: true },
  ]);
  const note = object('list');
  const result = regions(note, text, label);
  assert.deepEqual(result.map(({ fragmentStart, fragmentEnd }) => [fragmentStart, fragmentEnd]), [[5, 10], [11, 16]]);
  assert.ok(result[0].box.x > box.x);
  assert.equal(result[1].box.x, result[0].box.x);
  const markerX = [];
  canvasText.visitRichCanvasText(canvasText.readRichCanvasTextLayout(note, text, label, box, '#29263d'), box, {
    text(value, x) { if (value === '•') markerX.push(x); },
    rule() {},
  });
  assert.equal(markerX.length, 2);
  assert.ok(markerX.at(-1) < result[0].box.x);
});
