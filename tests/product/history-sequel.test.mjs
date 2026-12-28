import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filedSequel } from '../../src/history-sequel.ts';

const update = (objectId, ...fields) => ({ kind: 'update', objectId, patch: Object.fromEntries(fields.map(field => [field, 1])) });
const step = (order, undo, follows) => ({ order, undo, ...(follows !== undefined && { follows }) });

test('une suite reste derrière son geste quand les gestes suivants touchent autre chose', () => {
  const drop = step(6, [update('note', 'x', 'y')]);
  const sequel = step(9, [update('table', 'w', 'h'), update('note', 'x', 'y')], 6);
  assert.equal(filedSequel([drop], sequel), sequel);
  assert.equal(filedSequel([drop, step(7, [update('ailleurs', 'x')]), step(8, [update('note', 'color')])], sequel), sequel);
  const plain = step(3, []);
  assert.equal(filedSequel([drop], plain), plain);
});

test('une suite que le geste suivant a déjà recouverte garde sa date', () => {
  const sequel = step(9, [update('table', 'w', 'h'), update('note', 'x', 'y')], 6);
  for (const between of [step(7, [update('note', 'x', 'y')]), step(7, [{ kind: 'delete', objectId: 'table' }]), step(8, [update('table', 'h')], 7)]) {
    const filed = filedSequel([step(6, [update('note', 'x', 'y')]), between], sequel);
    assert.equal(filed.follows, undefined);
    assert.equal(filed.sequel, true);
    assert.equal(filed.order, 9);
    assert.equal(filed.undo, sequel.undo);
  }
});
