import assert from 'node:assert/strict';
import test from 'node:test';
import { scaledFromMiddle, scaledSelection, selectionBounds } from '../../src/selection-scale.ts';
import { writeTableStyle } from '../../src/table-style.ts';

const note = (id, x, y, w = 160, h = 160) => ({ id, type: 'sticky', x, y, w, h });
const grid = [note('a', 100, 100), note('b', 284, 100), note('c', 100, 284)];
const boundsOf = boxes => selectionBounds([...boxes.values()]);

test('a pulled corner scales notes and gaps together while the opposite corner stays in place', () => {
  const whole = selectionBounds(grid);
  assert.deepEqual(whole, { x: 100, y: 100, w: 344, h: 344 });
  for (const [handle, end, fixed] of [
    ['se', { x: 616, y: 616 }, ['x', 'y']], ['nw', { x: -72, y: -72 }, ['right', 'bottom']],
    ['ne', { x: 616, y: -72 }, ['x', 'bottom']], ['sw', { x: -72, y: 616 }, ['right', 'y']],
  ]) {
    const boxes = scaledSelection(grid, handle, end);
    const after = boundsOf(boxes);
    const sides = box => ({ x: box.x, y: box.y, right: box.x + box.w, bottom: box.y + box.h });
    for (const side of fixed) assert.equal(sides(after)[side], sides(whole)[side], `${handle} ${side}`);
    assert.deepEqual([after.w, after.h], [516, 516], handle);
    for (const box of boxes.values()) assert.deepEqual([box.w, box.h], [240, 240]);
    assert.equal(boxes.get('b').x - boxes.get('a').x - 240, 36, 'the gap grows in the same proportion');
  }
});

test('a pointer away from the diagonal still commands one scale', () => {
  const flat = [note('a', 0, 0), note('b', 184, 0)];
  const boxes = scaledSelection(flat, 'se', { x: 344 * 1.5, y: 160 * 1.5 });
  assert.deepEqual(boxes.get('b'), { x: 276, y: 0, w: 240, h: 240 });
  const aside = scaledSelection(flat, 'se', { x: 344, y: 260 });
  assert.equal(aside.get('a').w, aside.get('a').h);
  assert.ok(aside.get('a').w > 160 && aside.get('a').w < 260);
});

test('the scale stops at the smallest note, the largest note and the edge of the board', () => {
  const mixed = [note('small', 0, 0, 32, 32), note('large', 100, 0, 320, 160)];
  for (const boxes of [scaledSelection(mixed, 'se', { x: -5_000, y: -5_000 }), scaledFromMiddle(mixed, 0.001)]) {
    assert.deepEqual([boxes.get('small').w, boxes.get('large').w, boxes.get('large').h], [16, 160, 80]);
  }
  const huge = scaledSelection(mixed, 'se', { x: 1e9, y: 1e9 });
  assert.ok(Math.abs(huge.get('large').w - 1e6) < 1e-3);
  const edge = [note('a', 1e8 - 400, 0), note('b', 1e8 - 200, 0)];
  for (const boxes of [scaledSelection(edge, 'se', { x: 2e8, y: 1e8 }), scaledFromMiddle(edge, 50)]) {
    for (const { x, w } of boxes.values()) assert.ok(x + w <= 1e8 + 1e-3, `${x + w}`);
  }
  const west = scaledSelection([note('a', -1e8 + 100, 0), note('b', -1e8 + 300, 0)], 'nw', { x: -2e8, y: -1e8 });
  for (const { x } of west.values()) assert.ok(x >= -1e8 - 1e-3, `${x}`);
});

test('a note already at its smallest size does not grow by itself', () => {
  const tiny = [note('a', 0, 0, 12, 12), note('b', 40, 0, 40, 40)];
  assert.deepEqual(scaledSelection(tiny, 'se', { x: -100, y: -100 }).get('a'), { x: 0, y: 0, w: 12, h: 12 });
});

test('the keyboard scales around the middle of the selection', () => {
  const boxes = scaledFromMiddle(grid, 1.5);
  assert.deepEqual(boundsOf(boxes), { x: 14, y: 14, w: 516, h: 516 });
});

test('the letters of a text follow the scale and stop the selection at their limits', () => {
  const title = { ...note('title', 0, 0, 200, 30), type: 'text', fontSize: 20 };
  const plain = { ...note('plain', 0, 200, 200, 30), type: 'text' };
  const objects = [title, plain, note('beside', 300, 0)];
  const sizes = places => [places.get('title').fontSize, places.get('plain').fontSize, places.get('beside').w];
  const whole = selectionBounds(objects);
  const end = scale => ({ x: whole.w * scale, y: whole.h * scale });
  assert.deepEqual(sizes(scaledSelection(objects, 'se', end(2))), [40, 46, 320]);
  // La plus petite lettre s’arrête à 8, la plus grande à 256 : tout le reste s’arrête avec elle.
  assert.deepEqual(sizes(scaledSelection(objects, 'se', end(0.1))).map(size => Number(size.toFixed(6))), [8, 9.2, 64]);
  assert.equal(scaledSelection(objects, 'se', end(50)).get('plain').fontSize, 256);
});

test('a drawing and a line keep their course, their attachment sides and no smallest size', () => {
  const stroke = { ...note('stroke', 10, 10, 40, 0), type: 'pen', points: [{ x: 0, y: 0 }, { x: 20, y: 0 }, { x: 40, y: 0 }] };
  const sides = [{ x: 0, y: 0 }, { x: -1, y: 0 }];
  const line = { ...note('line', 60, 10, 30, 20), type: 'connector', toId: 'elsewhere', points: [{ x: 0, y: 20 }, { x: 30, y: 0 }, ...sides] };
  const places = scaledSelection([stroke, line], 'se', { x: 10 + 80 / 2, y: 10 + 20 / 2 });
  assert.deepEqual(places.get('stroke'), { x: 10, y: 10, w: 20, h: 0, points: [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 20, y: 0 }] });
  assert.deepEqual(places.get('line'), { x: 35, y: 10, w: 15, h: 10, points: [{ x: 0, y: 10 }, { x: 15, y: 0 }, ...sides] });
  const tiny = [...scaledSelection([stroke, line], 'se', { x: -500, y: -500 }).values()];
  assert.ok(Math.abs(selectionBounds(tiny).w - 16) < 1e-9, 'the whole drawing stays visible');
});

test('cell fills and merges, kept in the points of a table, are not a course', () => {
  const points = writeTableStyle({ fills: new Map([['1:2', '#fde68a']]), merges: [{ row: 0, column: 0, rows: 1, columns: 2 }] });
  const table = { ...note('table', 0, 0, 360, 120), type: 'table', text: 'A\tB\tC\n1\t2\t3', points };
  for (const scale of [1.3, 2]) {
    const place = scaledFromMiddle([table, note('beside', 400, 0)], scale).get('table');
    assert.deepEqual([place.w, place.h], [360 * scale, 120 * scale]);
    assert.equal(Object.hasOwn(place, 'points'), false);
  }
});

test('the keyboard stops the selection at the edge of a bounded canvas, and still shrinks it', () => {
  const limit = { x: 0, y: 0, w: 640, h: 640 };
  const scaled = (objects, scale) => boundsOf(scaledFromMiddle(objects, scale, selectionBounds(objects), limit));
  assert.deepEqual(scaled(grid, 1.1), selectionBounds([...scaledFromMiddle(grid, 1.1).values()]), 'far from the edge, nothing changes');
  assert.deepEqual(scaled(grid, 5), { x: 0, y: 0, w: 544, h: 544 }, 'the nearest edge stops the whole selection');
  const outside = [note('a', -80, 100), note('b', 200, 100)];
  assert.deepEqual(scaled(outside, 2), selectionBounds(outside), 'a selection already across the edge does not grow');
  assert.equal(scaled(outside, 0.5).w, selectionBounds(outside).w / 2);
});

test('the frame shown on screen commands the scale, even larger than the objects', () => {
  const places = scaledSelection([note('a', 20, 20)], 'se', { x: 400, y: 400 }, { x: 0, y: 0, w: 200, h: 200 });
  assert.deepEqual(places.get('a'), { x: 40, y: 40, w: 320, h: 320 });
});

test('a hand-shaped connector keeps its drawing: shares stay, distances follow the scale', () => {
  const [from, to] = [note('a', 0, 0), note('b', 400, 300)];
  const line = { id: 'line', type: 'connector', x: 160, y: 80, w: 240, h: 300, fromId: 'a', toId: 'b', lineRoute: 'elbow',
    points: [{ x: 0, y: 0 }, { x: 240, y: 300 }], handRoute: { axis: 'x', turns: [[.3, 0], [0, -40], [1, 60]], quarters: [0, 0] } };
  const scaled = objects => scaledFromMiddle(objects, 2).get('line').handRoute;
  assert.deepEqual(scaled([from, to, line]), { axis: 'x', turns: [[.3, 0], [0, -80], [1, 120]], quarters: [0, 0] });
  // Un bout tenu par un objet resté en place : le chemin n’a pas changé d’échelle.
  assert.equal(scaled([from, line]), undefined);
  assert.deepEqual(scaled([from, { ...line, fromId: undefined, toId: undefined }]).turns[2], [1, 120]);
  assert.equal(scaled([from, to, { ...line, handRoute: { from: .2 } }]), undefined);
});

test('cards and tables, which have no automatic size, keep their letter in proportion', () => {
  const card = { id: 'card', type: 'card', x: 0, y: 0, w: 240, h: 120 }, table = { id: 'table', type: 'table', x: 300, y: 0, w: 300, h: 160, fontSize: 24 };
  const third = scaledFromMiddle([card, table], 1 / 3), first = scaledFromMiddle([card, table], 1);
  assert.equal(third.get('card').fontSize, first.get('card').fontSize / 3 > 8 ? first.get('card').fontSize / 3 : 8);
  assert.equal(third.get('table').fontSize, 8);
  assert.equal(scaledFromMiddle([card, table], 2).get('table').fontSize, 48);
  assert.equal(scaledFromMiddle([card, table], 100).get('table').fontSize, 256, 'the largest letter allowed');
  // Un post-it « Auto » n’enregistre jamais de taille ; une forme garde la sienne.
  assert.equal(scaledFromMiddle([note('a', 0, 0), card], 2).get('a').fontSize, undefined);
  assert.equal(scaledFromMiddle([{ ...note('r', 0, 0), type: 'rect', fontSize: 20 }, card], 2).get('r').fontSize, undefined);
});
