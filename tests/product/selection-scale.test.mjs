import assert from 'node:assert/strict';
import test from 'node:test';
import { diagonalEnd, scaledFromMiddle, scaledSelection, selectionBounds, stretchedSelection, stretchesFreely } from '../../src/selection-scale.ts';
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

test('a hand-shaped line stretches each of its distances along its own axis', () => {
  const line = { id: 'line', type: 'connector', x: 0, y: 0, w: 200, h: 100, points: [{ x: 0, y: 0 }, { x: 200, y: 100 }], handRoute: { axis: 'x', turns: [[0, 100], [1, 60]] } };
  assert.deepEqual(stretchedSelection([line, { ...note('b', 0, 100, 200, 100), type: 'rect' }], 'e', { x: 100, y: 0 }).get('line').handRoute.turns, [[0, 50], [1, 60]]);
});

test('cards, tables and mind-map nodes, which have no automatic size, keep their letter in proportion', () => {
  const card = { id: 'card', type: 'card', x: 0, y: 0, w: 240, h: 120, fontSize: 32 }, table = { id: 'table', type: 'table', x: 300, y: 0, w: 300, h: 160, fontSize: 24 };
  const node = { id: 'node', type: 'rect', x: 0, y: 200, w: 160, h: 60, text: 'Une idée', mindMapParentId: null };
  const objects = [card, table, node];
  const half = scaledFromMiddle(objects, 1 / 2);
  assert.deepEqual([half.get('card').fontSize, half.get('table').fontSize, half.get('node').fontSize], [16, 12, 8.5]);
  assert.equal(scaledFromMiddle(objects, 2).get('table').fontSize, 48);
  // La plus petite lettre arrête toute la sélection : ses mots tiennent, et l’aller-retour revient au départ.
  const least = scaledFromMiddle([card, table], 1 / 10);
  assert.deepEqual([least.get('table').fontSize, least.get('table').w], [8, 100]);
  const back = scaledFromMiddle([card, table].map(object => ({ ...object, ...least.get(object.id) })), 3).get('table');
  assert.ok(Math.abs(back.fontSize - 24) < 1e-9 && Math.abs(back.w - 300) < 1e-9);
  assert.equal(scaledFromMiddle([card, table], 100).get('card').fontSize, 256, 'the largest letter allowed');
  // Un post-it « Auto » n’enregistre jamais de taille ; une forme garde la sienne.
  assert.equal(scaledFromMiddle([note('a', 0, 0), card], 2).get('a').fontSize, undefined);
  assert.equal(scaledFromMiddle([{ ...note('r', 0, 0), type: 'rect', fontSize: 20 }, card], 2).get('r').fontSize, undefined);
});

const box = (id, x, y, extra = {}) => ({ id, type: 'rect', x, y, w: 100, h: 100, ...extra });

test('shapes stretch freely by a corner or a side, their gaps with them', () => {
  const shapes = [box('a', 0, 0, { fontSize: 28 }), box('b', 150, 0), box('c', 0, 150), box('d', 150, 150)];
  assert.equal(stretchesFreely(shapes), true);
  const wide = stretchedSelection(shapes, 'se', { x: 750, y: 125 });
  assert.deepEqual([wide.get('a'), wide.get('d')], [{ x: 0, y: 0, w: 300, h: 50 }, { x: 450, y: 75, w: 300, h: 50 }]);
  assert.deepEqual(stretchedSelection(shapes, 'w', { x: -250, y: 900 }).get('d'), { x: 50, y: 150, w: 200, h: 100 }, 'a side leaves the other size alone');
  // Avec Maj, le pointeur ramené sur la diagonale rend la même place que l’échelle.
  const kept = diagonalEnd(selectionBounds(shapes), 'se', { x: 700, y: 300 });
  assert.deepEqual(kept, { x: 500, y: 500 });
  assert.deepEqual(stretchedSelection(shapes, 'se', kept).get('b'), scaledSelection(shapes, 'se', kept).get('b'));
  // Au-delà des limites aussi, Maj garde les proportions.
  const flat = [box('a', 0, 0, { h: 40 }), box('b', 150, 0, { h: 40 })];
  for (const end of [{ x: -900, y: -900 }, { x: 5e7, y: 9e6 }]) {
    const { w, h } = stretchedSelection(flat, 'se', diagonalEnd(selectionBounds(flat), 'se', end)).get('a');
    assert.ok(Math.abs(w / h - 100 / 40) < 1e-6, `${w} × ${h}`);
  }
  // Rien ne disparaît ni ne se retourne quand le pointeur passe de l’autre côté.
  for (const place of stretchedSelection(shapes, 'nw', { x: 9000, y: 9000 }).values()) assert.ok(place.w >= 16 && place.h >= 16);
});

test('one sticky note keeps the whole selection in proportion; an image or a turned object keeps only its own', () => {
  assert.equal(stretchesFreely([box('a', 0, 0), note('n', 200, 0)]), false);
  assert.equal(stretchesFreely([box('a', 0, 0)]), false);
  const image = { ...box('i', 0, 0), type: 'image' }, turned = box('t', 200, 0, { shape: 'rectangle', rotation: 30, rotationActive: true });
  assert.equal(stretchesFreely([image, { ...image, id: 'j', x: 300 }]), false);
  const places = stretchedSelection([image, turned, box('b', 400, 0)], 'e', { x: 1000, y: 0 });
  assert.deepEqual([places.get('i'), places.get('t'), places.get('b')],
    [{ x: 50, y: 0, w: 100, h: 100 }, { x: 450, y: 0, w: 100, h: 100 }, { x: 800, y: 0, w: 200, h: 100 }]);
});

test('texts and lines follow the stretch, each by its own rule', () => {
  const text = { ...box('t', 0, 0), type: 'text', fontSize: 20 };
  const line = { ...box('l', 200, 0), type: 'line', points: [{ x: 0, y: 100 }, { x: 100, y: 0 }] };
  const flat = { ...box('f', 0, 100, { h: 0 }), type: 'pen', points: [{ x: 0, y: 0 }, { x: 100, y: 0 }] };
  const side = stretchedSelection([text, line, flat], 'e', { x: 600, y: 0 });
  assert.equal(side.get('t').fontSize, undefined, 'a side only gives a text longer lines');
  assert.deepEqual(side.get('l').points, [{ x: 0, y: 100 }, { x: 200, y: 0 }]);
  assert.deepEqual([side.get('f').w, side.get('f').h], [200, 0]);
  assert.equal(stretchedSelection([text, line], 'se', { x: 900, y: 200 }).get('t').fontSize, 40);
});
