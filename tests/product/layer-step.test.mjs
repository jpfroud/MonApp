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
  const options = [-1e8, -0.5, -Number.MIN_VALUE, 0, Number.MIN_VALUE, 0.1, 1, 1 + Number.EPSILON, 1 + 2 * Number.EPSILON, 1e8];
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

test('adjacent numeric ranks can share an endpoint only when the creation order fits the entire run', () => {
  const high = 1 + Number.EPSILON;
  const [a, b, c, d] = [object('A', 1), object('B', 1, { locked: true }), object('C', 1), object('D', high, { locked: true })];
  const board = [a, b, c, d];
  const forward = layerSteps(board, a, 1).forward;
  assert.ok(forward);
  assert.deepEqual(forward.changes, [{ objectId: 'A', patch: { layer: high } }, { objectId: 'C', patch: { layer: high } }]);
  assert.deepEqual(order(board, forward.changes), ['B', 'A', 'C', 'D']);
  const reversed = board.map(item => ({ ...item, layer: -item.layer })).reverse();
  const backward = layerSteps(reversed, reversed.at(-1), 1).backward;
  assert.deepEqual(order(reversed, backward.changes), ['D', 'C', 'A', 'B']);
  assert.equal(layerSteps([d, a, b, c], a, 1).forward, undefined);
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
  for (const extra of [{ locked: true }, { groupId: 'group' }, { opacity: 0 }]) {
    const blocked = { ...target, ...extra };
    assert.deepEqual(layerSteps([blocked, earlier], blocked, 1), {});
  }
  assert.equal(layerSteps(board, target, 1, item => item.id === 'C').forward, undefined);
  const inside = { ...target, frameParentId: 'F' };
  assert.deepEqual(layerSteps([earlier, inside, locked, frame], inside, 1).forward.changes, [{ objectId: 'B', patch: { layer: 6 } }]);
});

test('equal ranks never force rewriting protected neighbors or going past the batch limit', () => {
  const shared = Array.from('ABCD', id => object(id));
  const target = shared[1];
  for (const extra of [{ locked: true }, { groupId: 'group' }]) {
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

test('a neighbor held by a group or a mind map is crossed as one block, and the way back is the same block', () => {
  const held = { B: { groupId: 'group' }, C: { groupId: 'group' }, D: { mindMapParentId: 'root' }, Y: { groupId: 'other' }, Z: { groupId: 'other' } };
  const kept = id => id in held;
  // Des objets tenus attendent aussi derrière : l’annulation ne doit pas les passer.
  for (const letters of ['TBCDE', 'YZTBCDE', 'YTBE']) for (const spread of [0, 1]) {
    const board = Array.from(letters, (id, i) => object(id, i * spread, held[id]));
    const crossed = [...letters].filter(id => 'BCD'.includes(id));
    const target = board.find(({ id }) => id === 'T');
    const { forward: { guard, changes } } = layerSteps(board, target, 1);
    assert.equal(guard.neighborId, crossed[0]);
    assert.equal(guard.lastId, crossed.length > 1 ? crossed.at(-1) : undefined);
    assert.deepEqual(order(board, changes).join(''), letters.replace('T' + crossed.join(''), crossed.join('') + 'T'));
    assert.ok(changes.every(({ objectId }) => !kept(objectId)));
    const rows = objects => objects.map(({ id, layer }) => ({ id, layer }));
    checkLayerStepOrder(rows(board), { guard, operations: changes }, kept);
    if (guard.lastId) assert.throws(() => checkLayerStepOrder(rows(board), { guard, operations: changes }), { code: 'layer_step_changed' }, 'le serveur sait seul ce qu’un groupe tient');
    const after = board.map(item => ({ ...item, layer: changes.find(({ objectId }) => objectId === item.id)?.patch.layer ?? item.layer }));
    // La vraie annulation : les rangs d’avant, et le bloc pris par son autre bout.
    const undo = { guard: { ...guard, direction: -1, ...(guard.lastId && { neighborId: guard.lastId, lastId: guard.neighborId }) },
      operations: changes.map(({ objectId }) => ({ objectId, patch: { layer: board.find(({ id }) => id === objectId).layer } })) };
    checkLayerStepOrder(rows(after), undo, kept);
    assert.throws(() => checkLayerStepOrder(rows(after), { ...undo, guard: { ...undo.guard, lastId: 'absent' } }, kept), { code: 'layer_step_changed' });
  }
});
