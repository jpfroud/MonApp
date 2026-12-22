import assert from 'node:assert/strict';
import { test } from 'node:test';
import { wheelGesture } from '../../src/wheel-device.ts';

const step = (deltaY, fields = {}) => ({ deltaMode: 0, deltaX: 0, deltaY, timeStamp: 1000, ...fields });
const device = (...args) => wheelGesture(...args).device;

test('notched wheels are recognised on every browser family', () => {
  assert.equal(device(step(100, { wheelDeltaY: -120 })), 'mouse', 'Chromium sous Windows');
  assert.equal(device(step(66.666, { wheelDeltaY: -120 }), undefined, 1.5), 'mouse', 'page agrandie');
  assert.equal(device(step(120, { wheelDeltaY: -120 })), 'mouse', 'Chromium sous Linux');
  assert.equal(device(step(3, { deltaMode: 1 })), 'mouse', 'Firefox compte en lignes');
  assert.equal(device(step(4.000244140625, { wheelDeltaY: -12 }), undefined, 2), 'mouse', 'molette accélérée de macOS');
  assert.equal(device(step(12.5, { wheelDeltaY: -15 })), 'mouse', 'molette à haute résolution');
});

test('trackpads move by small continuous steps or along two axes', () => {
  assert.equal(device(step(1, { wheelDeltaY: -3 }), undefined, 2), 'trackpad', 'Chrome et Safari sous macOS');
  assert.equal(device(step(2 / 2.2, { wheelDeltaY: -3 }), undefined, 2.2), 'trackpad', 'page agrandie sous macOS');
  assert.equal(device(step(7, { wheelDeltaY: -7 })), 'trackpad', 'pavé de précision sous Windows');
  assert.equal(device(step(5)), 'trackpad', 'Firefox compte en pixels');
  assert.equal(device(step(116, { deltaX: 82, wheelDeltaX: -120, wheelDeltaY: -120 })), 'trackpad', 'deux axes à la fois');
});

test('one gesture keeps its device while a new gesture is judged again', () => {
  const start = wheelGesture(step(2, { wheelDeltaY: -6 }));
  const flick = wheelGesture(step(140, { wheelDeltaY: -420, timeStamp: 1100 }), start);
  assert.deepEqual(flick, { device: 'trackpad', at: 1100 });
  assert.equal(device(step(140, { wheelDeltaY: -120, timeStamp: 2000 }), flick), 'mouse');
});
