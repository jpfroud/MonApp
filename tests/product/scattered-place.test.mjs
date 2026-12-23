import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

registerHooks({ resolve(specifier, context, next) {
  try { return next(specifier, context); }
  catch (error) { if (specifier.startsWith('.')) return next(`${specifier}.ts`, context); throw error; }
} });
const { scatteredPlace } = await import('../../src/facilitation/scattered-place.ts');

const zone = { id: 'zone', type: 'frame', x: 0, y: 0, w: 2000, h: 1200 };
const note = { id: 'note', type: 'sticky', x: 100, y: 100, w: 160, h: 160 };

test('a place drawn at random stays near the shared content, off other objects, and inside a bounded canvas', () => {
  const size = { w: 160, h: 160 };
  const places = Array.from({ length: 300 }, () => scatteredPlace(size, [zone, note]));
  for (const { x, y } of places) {
    assert.ok(x >= -560 && x <= 2400 && y >= -560 && y <= 1600, `${x},${y}`);
    assert.ok(x >= 260 || x + 160 <= 100 || y >= 260 || y + 160 <= 100, 'ne couvre pas un post-it');
  }
  assert.ok(new Set(places.map(({ x }) => Math.floor(x / 300))).size > 5, 'réparti dans toute la zone');
  const limits = { x: -50, y: -50, w: 400, h: 400 };
  for (let turn = 0; turn < 100; turn++) {
    const { x, y } = scatteredPlace(size, [zone, note], limits);
    assert.ok(x >= -50 && x + 160 <= 350 && y >= -50 && y + 160 <= 350);
  }
  assert.deepEqual(scatteredPlace(size, [], undefined, () => 0.5), { x: -80, y: -80 }, 'un tableau vide a une place');
});
