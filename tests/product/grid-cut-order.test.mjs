import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderGridCutObjects } from '../../server/board-grid-cut-order.mjs';

test('a restorable cut orders frames, prototype conditions and card endpoints before their dependents', () => {
  const root = { id: 'grid' };
  const note = { id: 'note', frameParentId: 'grid' };
  const button = { id: 'button', frameParentId: 'screen-a', prototypeBranch: {
    checkboxId: 'choice', andCheckboxId: 'outside', checkedTargetId: 'screen-b', uncheckedTargetId: 'screen-a',
  } };
  const screenA = { id: 'screen-a' };
  const screenB = { id: 'screen-b' };
  const choice = { id: 'choice', frameParentId: 'screen-b' };
  const dependency = { id: 'dependency', cardDependency: true, fromId: 'card-a', toId: 'card-b' };
  const cardA = { id: 'card-a' };
  const cardB = { id: 'card-b' };
  const input = [note, root, button, choice, screenA, screenB, dependency, cardB, cardA];
  const result = orderGridCutObjects(input);
  assert.deepEqual(result, [root, note, screenA, screenB, choice, button, cardA, cardB, dependency]);
  assert.deepEqual(orderGridCutObjects(result), result);
  assert.equal(input[0], note);
});

test('a cut refuses ambiguous objects, excluded parent frames and circular restoration', () => {
  assert.throws(() => orderGridCutObjects([{ id: 'a', frameParentId: 'cadre' }]), { code: 'invalid_request' });
  assert.throws(() => orderGridCutObjects([{ id: 'a' }, { id: 'a' }]), { code: 'invalid_request' });
  assert.throws(() => orderGridCutObjects([
    { id: 'a', prototypeTargetId: 'b' }, { id: 'b', prototypeTargetId: 'a' },
  ]), { code: 'invalid_request' });
});
