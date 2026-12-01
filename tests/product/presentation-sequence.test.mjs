import assert from 'node:assert/strict';
import { test } from 'node:test';
import { orderedPresentationFrames, projectPresentationFrames } from '../../src/presentation-sequence.ts';

const first = { id: 'first', type: 'frame', x: 340, y: 0, w: 300, h: 200, layer: 10 };
const second = { ...first, id: 'second', x: -140, layer: -10 };
const created = { ...first, id: 'created', x: 50 };
const rectangle = { ...first, id: 'rectangle', type: 'rect' };

test('presentation order defaults to insertion and projects only current frames from the manifest', () => {
  const objects = [first, rectangle, second, created];
  assert.deepEqual(orderedPresentationFrames(objects), [first, second, created]);

  const sequence = { version: 'current', frames: [
    { id: second.id, omitted: false }, { id: 'deleted', omitted: true }, { id: rectangle.id, omitted: false },
    { id: first.id, omitted: true }, { id: second.id, omitted: true },
  ] };
  assert.deepEqual(projectPresentationFrames(objects, sequence), [
    { frame: second, omitted: false }, { frame: first, omitted: true }, { frame: created, omitted: false },
  ]);
  assert.deepEqual(orderedPresentationFrames(objects, sequence), [second, created]);
  assert.deepEqual(objects, [first, rectangle, second, created]);
});
