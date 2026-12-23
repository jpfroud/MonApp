import assert from 'node:assert/strict';
import test from 'node:test';
import { edgeScrollSpeed, leaveEdges } from '../../src/edge-scroll.ts';

const size = { width: 1000, height: 800 };
const middle = leaveEdges(undefined, { x: 500, y: 400 }, size);

test('the view follows a gesture near an edge, faster as it gets closer', () => {
  assert.deepEqual(edgeScrollSpeed({ x: 500, y: 400 }, size, middle), { x: 0, y: 0 });
  const near = edgeScrollSpeed({ x: 970, y: 400 }, size, middle);
  const closer = edgeScrollSpeed({ x: 995, y: 400 }, size, middle);
  assert.ok(near.x < 0 && closer.x < near.x && near.y === 0);
  assert.deepEqual(edgeScrollSpeed({ x: 1200, y: 400 }, size, middle), edgeScrollSpeed({ x: 1000, y: 400 }, size, middle));
  assert.ok(edgeScrollSpeed({ x: 5, y: 5 }, size, middle).x > 0 && edgeScrollSpeed({ x: 5, y: 5 }, size, middle).y > 0);
});

test('a gesture that starts near an edge follows it only after moving away', () => {
  const start = { x: 990, y: 400 };
  const held = leaveEdges(undefined, start, size);
  assert.equal(edgeScrollSpeed(start, size, held).x, 0);
  assert.ok(edgeScrollSpeed(start, size, leaveEdges(held, { x: 900, y: 400 }, size)).x < 0);
});
