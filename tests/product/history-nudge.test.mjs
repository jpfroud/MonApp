import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withNudge } from '../../src/history-nudge.ts';
import { strokeRuns } from '../../src/drawing/stroke-runs.ts';

const step = (order, press, from, to, fields = {}) => ({ order, press, atomic: false,
  undo: [{ kind: 'update', objectId: 'a', patch: { x: from } }], redo: [{ kind: 'update', objectId: 'a', patch: { x: to } }], ...fields });

test('a held arrow makes one step, a new press another', () => {
  let history = [step(1, undefined, 0, 5)];
  for (let index = 0; index < 60; index += 1) history = withNudge(history, step(index + 2, 1, 5 + index, 6 + index));
  assert.equal(history.length, 2);
  assert.deepEqual(history[1], step(61, 1, 5, 65));
  assert.equal(withNudge(history, step(62, 2, 65, 66)).length, 3);
});

test('separate objects of one press keep a step each, and a guarded write starts another', () => {
  const other = (order, from, to) => { const { undo, redo, ...rest } = step(order, 1, from, to); return { ...rest, undo: [{ ...undo[0], objectId: 'b' }], redo: [{ ...redo[0], objectId: 'b' }] }; };
  let history = [step(1, 1, 0, 1), other(2, 10, 11)];
  history = withNudge(history, step(3, 1, 1, 2));
  assert.deepEqual(history.map(({ order, undo }) => [order, undo[0].patch.x]), [[2, 10], [3, 0]]);
  const guarded = step(4, 1, 2, 3);
  guarded.undo[0].expectedFrameLayout = { x: 3, y: 0, parentId: 'zone' };
  history = withNudge(history, guarded);
  assert.equal(history.length, 3);
  assert.equal(withNudge(history, step(5, 1, 3, 4)).length, 4);
});

test('a long stroke is cut into runs that touch', () => {
  const path = Array.from({ length: 4001 }, (_, index) => index);
  const runs = strokeRuns(path, 1800);
  assert.deepEqual(runs.map(run => [run[0], run.at(-1), run.length]), [[0, 1799, 1800], [1799, 3598, 1800], [3598, 4000, 403]]);
  assert.deepEqual(strokeRuns(path.slice(0, 1800), 1800).length, 1);
});
