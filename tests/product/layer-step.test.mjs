import assert from 'node:assert/strict';
import { test } from 'node:test';
import { layerSteps } from '../../src/layer-step.ts';
import { checkLayerStepOrder } from '../../server/layer-step.mjs';

const object = (id, layer = 0, extra = {}) => ({ id, layer, type: 'rect', ...extra });
const order = (objects, changes = []) => {
  const ranks = new Map(changes.map(({ objectId, patch }) => [objectId, patch.layer]));
  const rank = item => ranks.get(item.id) ?? item.layer;
  return [...objects].sort((a, b) => rank(a) - rank(b)).map(item => item.id);
};

test('a step swaps exactly one adjacent pair including tied ranks and coordinate limits', () => {
  const options = [-1e8, -0.5, 0, 0.1, 1e8];
  for (let sequence = 0; sequence < options.length ** 4; sequence++) {
    const objects = Array.from('DCBA', (id, i) => object(id, options[Math.floor(sequence / options.length ** i) % options.length]));
    const before = order(objects);
    for (const target of objects) {
      const { forward, backward } = layerSteps(objects, target, 8);
      for (const [plan, delta] of [[forward, 1], [backward, -1]]) {
        const i = before.indexOf(target.id);
        const j = i + delta;
        if (!before[j]) { assert.equal(plan, undefined); continue; }
        assert.ok(plan, JSON.stringify({ objects, target, delta }));
        assert.equal(plan.guard.neighborId, before[j]);
        assert.equal(plan.guard.direction, delta);
        assert.ok(plan.changes.every(change => Math.abs(change.patch.layer) <= 1e8));
        const expected = [...before];
        [expected[i], expected[j]] = [expected[j], expected[i]];
        assert.deepEqual(order(objects, plan.changes), expected);
        checkLayerStepOrder([...objects], { guard: plan.guard, operations: plan.changes });
        const after = objects.map(object => ({ ...object, ...plan.changes.find(change => change.objectId === object.id)?.patch }));
        const inverse = plan.changes.map(({ objectId }) => ({ objectId, patch: { layer: objects.find(item => item.id === objectId).layer } }));
        checkLayerStepOrder(after, { guard: { ...plan.guard, direction: -delta }, operations: inverse });
      }
    }
  }
});

test('one target moves across a locked neighbor without changing it or crossing frame boundaries', () => {
  const target = object('B');
  const earlier = object('A', -5);
  const locked = object('C', 5, { locked: true });
  const frame = object('F', 2, { type: 'frame' });
  const otherFrame = object('G', 10, { type: 'frame' });
  const board = [earlier, target, locked, frame, otherFrame];
  assert.deepEqual(layerSteps(board, target, 1).forward.changes, [{ objectId: 'B', patch: { layer: 6 } }]);
  assert.equal(layerSteps(board, frame, 1).forward.guard.neighborId, 'G');
  assert.equal(layerSteps(board, otherFrame, 1).forward, undefined);
  for (const extra of [{ locked: true }, { groupId: 'group' }, { frameParentId: 'frame' }, { opacity: 0 }]) {
    const blocked = { ...target, ...extra };
    assert.deepEqual(layerSteps([blocked, earlier], blocked, 1), {});
  }
  assert.equal(layerSteps(board, target, 1, item => item.id === 'C').forward, undefined);
});

test('equal ranks never force rewriting protected neighbors or going past the batch limit', () => {
  const shared = Array.from('ABCD', id => object(id));
  const target = shared[1];
  for (const extra of [{ locked: true }, { groupId: 'group' }, { frameParentId: 'frame' }]) {
    const fixed = shared.map((item, i) => i === 0 || i === 3 ? { ...item, ...extra } : item);
    assert.equal(layerSteps(fixed, target, 1).forward, undefined);
    const oneSide = [shared[0], ...fixed.slice(1)];
    const { changes } = layerSteps(oneSide, target, 1).forward;
    assert.deepEqual(order(oneSide, changes), ['A', 'C', 'B', 'D']);
    assert.ok(!changes.some(change => change.objectId === 'D'));
  }
  const large = Array.from({ length: 402 }, (_, i) => object(String(i)));
  assert.equal(layerSteps(large, large[200], 1).forward, undefined);
  assert.equal(layerSteps(large, large[199], 1).forward.changes.length, 200);
});
