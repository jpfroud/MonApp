import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createCardDependency, isCardDependency } from '../../src/card-dependencies.ts';
import { copyObjects, detachExternalLinks } from '../../src/clipboard.ts';

const before = { id: 'before', type: 'card', x: 25, y: 60, w: 150, h: 80 };
const after = { id: 'after', type: 'card', x: -50, y: 280, w: 120, h: 90 };
const edge = createCardDependency('edge', before, after);
const original = new Map([before, after, edge].map(object => [object.id, object]));

test('cloning a complete dependency emits the new cards before the directional connector', () => {
  const [first, second, relation] = copyObjects([edge, before, after]);
  assert.equal(first.type, 'card');
  assert.equal(second.type, 'card');
  assert.equal(isCardDependency(relation), true);
  assert.notEqual(first.id, before.id);
  assert.notEqual(second.id, after.id);
  assert.equal(relation.fromId, first.id);
  assert.equal(relation.toId, second.id);
});

test('copying part of a dependency retains a normal connector with local endpoint geometry', () => {
  const [detached] = detachExternalLinks([edge, before], id => original.get(id));
  assert.equal(detached.cardDependency, undefined);
  assert.equal(detached.fromId, before.id);
  assert.equal(detached.toId, undefined);
  assert.deepEqual(detached.points, edge.points);
  const [copied] = copyObjects([edge]);
  assert.equal(copied.type, 'connector');
  assert.equal(copied.cardDependency, undefined);
  assert.equal(copied.fromId, undefined);
  assert.equal(copied.toId, undefined);
});
