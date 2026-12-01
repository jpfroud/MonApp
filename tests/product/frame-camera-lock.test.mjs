import assert from 'node:assert/strict';
import test from 'node:test';
import { constrainFrameCamera, frameLockMinimumZoom } from '../../src/frame-camera-lock.ts';

test('workshop lock fits and centers a frame starting far from the board origin', () => {
  const frame = { x: -1400, y: 500, w: 1200, h: 700 };
  const viewport = { width: 1000, height: 700 };
  const zoom = frameLockMinimumZoom(frame, viewport);
  assert.equal(zoom, (1000 - 2 * 82) / 1200);
  const camera = constrainFrameCamera({ x: 45, y: -312, zoom: 0.1 }, frame, viewport);
  assert.equal(camera.zoom, zoom);
  assert.ok(Math.abs((viewport.width / 2 - camera.x) / zoom - (-800)) < 1e-9);
  assert.ok(Math.abs((viewport.height / 2 - camera.y) / zoom - 850) < 1e-9);
  assert.equal(constrainFrameCamera(camera, frame, viewport), camera);
});

test('workshop lock clamps panning per axis and centers an axis wider than the projected frame', () => {
  const frame = { x: 100, y: -80, w: 1000, h: 100 };
  const viewport = { width: 800, height: 500 };
  assert.deepEqual(constrainFrameCamera({ x: 2000, y: -1900, zoom: 1 }, frame, viewport), { x: -100, y: 280, zoom: 1 });
  assert.deepEqual(constrainFrameCamera({ x: -2000, y: 1900, zoom: 1 }, frame, viewport), { x: -300, y: 280, zoom: 1 });
  const interior = { x: -230, y: 280, zoom: 1 };
  assert.equal(constrainFrameCamera(interior, frame, viewport), interior);
  const exact = constrainFrameCamera({ x: 500, y: -500, zoom: 0.8 }, frame, viewport);
  assert.deepEqual(exact, { x: -80, y: 274, zoom: 0.8 });
});

test('workshop lock preserves requested world center when clamping zoom until it reaches an edge', () => {
  const frame = { x: 30, y: -50, w: 1000, h: 600 };
  const viewport = { width: 400, height: 300 };
  const requestedCenter = { x: 435, y: 285 };
  const tooClose = { x: 200 - requestedCenter.x * 9, y: 150 - requestedCenter.y * 9, zoom: 9 };
  assert.deepEqual(constrainFrameCamera(tooClose, frame, viewport), { x: -1540, y: -990, zoom: 4 });
  assert.deepEqual(constrainFrameCamera({ x: 200, y: 150, zoom: 9 }, frame, viewport), { x: -120, y: 150, zoom: 4 });
});

test('workshop lock uses measured CSS viewport and handles a very large or degenerate frame', () => {
  const frame = { x: 14_000_000, y: -19_000_000, w: 1_000_000, h: 1_000_000 };
  const phone = { width: 360, height: 620 };
  const camera = { x: 20, y: 35, zoom: 1 };
  assert.equal(frameLockMinimumZoom(frame, phone), (360 - 2 * 43.2) / 1_000_000);
  assert.equal(frameLockMinimumZoom(frame, { width: 20, height: 20 }), 0.0001);
  const unmeasured = { width: 0, height: 620 };
  assert.equal(frameLockMinimumZoom(frame, unmeasured), undefined);
  assert.equal(constrainFrameCamera(camera, frame, unmeasured), camera);
  for (const invalid of [{ ...frame, w: 0 }, { ...frame, h: -100 }, { ...frame, x: Infinity }, { ...frame, y: NaN }]) {
    assert.equal(frameLockMinimumZoom(invalid, phone), undefined);
    assert.equal(constrainFrameCamera(camera, invalid, phone), camera);
  }
  const next = constrainFrameCamera({ x: Infinity, y: NaN, zoom: 0 }, frame, phone);
  assert.equal(next.zoom, frameLockMinimumZoom(frame, phone));
  assert.ok(Number.isFinite(next.x) && Number.isFinite(next.y));
});
