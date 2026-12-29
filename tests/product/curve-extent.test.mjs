import assert from 'node:assert/strict';
import { test } from 'node:test';
import { connectionGeometry } from '../../src/connection-line.ts';

test('le cadre d’une liaison courbe suit le trait, pas les points qui le tirent', () => {
  const a = { id: 'a', type: 'rect', x: -300, y: -250, w: 100, h: 80 }, b = { ...a, id: 'b', x: 200 };
  const line = { id: 'l', type: 'arrow', x: 0, y: 0, w: 0, h: 0, fromId: 'a', toId: 'b', lineRoute: 'curve', lineBend: { x: 0, y: 0.6 }, bend: { x: 0, y: 0.6 } };
  const { path, bounds, strokeWidth, heads } = connectionGeometry(line, new Map([a, b, line].map(object => [object.id, object])));
  assert.equal(path.kind, 'curve');
  const seen = Array.from({ length: 2001 }, (_, i) => {
    const t = i / 2000, u = 1 - t, [p0, p1, p2, p3] = path.points;
    return Object.fromEntries(['x', 'y'].map(axis => [axis, u ** 3 * p0[axis] + 3 * u * u * t * p1[axis] + 3 * u * t * t * p2[axis] + t ** 3 * p3[axis]]));
  }).concat(heads.flat());
  for (const [axis, side] of [['x', 'w'], ['y', 'h']]) {
    const [low, high] = [Math.min(...seen.map(point => point[axis])), Math.max(...seen.map(point => point[axis]))];
    assert.ok(Math.abs(bounds[axis] - (low - strokeWidth / 2)) < 0.01, `${axis} : début`);
    assert.ok(Math.abs(bounds[axis] + bounds[side] - (high + strokeWidth / 2)) < 0.01, `${axis} : fin`);
  }
  assert.ok(Math.max(...path.points.map(({ y }) => y)) > bounds.y + bounds.h + 5, 'la courbe est bien tirée');
});
