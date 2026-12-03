import assert from 'node:assert/strict';
import test from 'node:test';
import { createCallCameraDelivery } from '../../src/callCameraDelivery.ts';

function publication(source = 'camera', kind = 'video') {
  return {
    source, kind, isDesired: true, isSubscribed: true, isEnabled: true, changes: [],
    setEnabled(enabled) {
      this.isEnabled = enabled;
      this.changes.push(enabled);
    },
  };
}

test('camera delivery waits for a subscribed track and restores it when the same tile returns', () => {
  const delivery = createCallCameraDelivery();
  const camera = publication();
  camera.isDesired = false;
  camera.isSubscribed = false;
  assert.equal(delivery.set('peer-a', false), true);
  assert.equal(delivery.set('peer-a', false), false);
  delivery.apply('peer-a', camera);
  camera.isDesired = true;
  delivery.apply('peer-a', camera);
  assert.deepEqual(camera.changes, []);
  camera.isSubscribed = true;
  delivery.apply('peer-a', camera);
  delivery.apply('peer-a', camera);
  assert.deepEqual(camera.changes, [false]);

  delivery.set('peer-a', true);
  delivery.apply('peer-a', camera);
  assert.deepEqual(camera.changes, [false, true]);
  assert.equal(camera.isDesired, true);
  assert.equal(camera.isSubscribed, true);
});

test('hidden state survives camera republication and never changes audio or screen settings', () => {
  const delivery = createCallCameraDelivery();
  delivery.set('peer-a', false);
  for (const media of [publication('microphone', 'audio'), publication('screen_share'), publication('camera', 'audio')]) {
    delivery.apply('peer-a', media);
    assert.deepEqual(media.changes, []);
  }
  const replaced = publication();
  delivery.apply('peer-a', replaced);
  assert.deepEqual(replaced.changes, [false]);
  delivery.set('peer-a', true);
  delivery.apply('peer-a', replaced);
  assert.deepEqual(replaced.changes, [false, true]);
});

test('visibility defaults to no change and does not cross peer or admission boundaries', () => {
  const delivery = createCallCameraDelivery();
  const absentCamera = publication();
  const stillPresentCamera = publication();
  delivery.set('left-peer', false);
  delivery.set('active-peer', false);
  delivery.retain(new Set(['active-peer']));
  delivery.apply('left-peer', absentCamera);
  delivery.apply('active-peer', stillPresentCamera);
  assert.deepEqual(absentCamera.changes, []);
  assert.deepEqual(stillPresentCamera.changes, [false]);

  const newAdmission = createCallCameraDelivery();
  const camera = publication();
  newAdmission.apply('active-peer', camera);
  assert.deepEqual(camera.changes, []);
});
