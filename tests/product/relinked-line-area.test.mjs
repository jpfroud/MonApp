import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
    const typescript = new URL(`${specifier}.ts`, context.parentURL);
    if (existsSync(typescript)) return nextResolve(typescript.href, context);
  }
  return nextResolve(specifier, context);
} });
const { relinkedLineArea } = await import('../../src/line-area.ts');
const { closedAreas } = await import('../../src/drawing/cut-guards.ts');
hook.deregister();

const area = { id: 'zone', type: 'frame', x: 0, y: 0, w: 400, h: 300, text: 'Zone' };
const line = { id: 'trait', type: 'connector', x: 20, y: 20, w: 100, h: 50, points: [{ x: 0, y: 0 }, { x: 100, y: 50 }], frameParentId: 'zone' };

test('a line attached elsewhere leaves its area, and one put back inside returns to it', () => {
  assert.equal(relinkedLineArea([area, line], line), undefined);
  assert.equal(relinkedLineArea([area, line], { ...line, x: 380 }), null);
  assert.equal(relinkedLineArea([area, line], { ...line, fromId: 'a', toId: 'b' }), null);
  assert.equal(relinkedLineArea([area, line], { ...line, frameParentId: undefined }), 'zone');
  assert.equal(relinkedLineArea([area, line], { ...line, x: 380, groupId: 'dessin' }), undefined);
});

test('a locked area refuses a cut stroke but lets go of a whole one', () => {
  const closed = closedAreas([{ ...area, locked: true }, line]);
  assert.equal(closed('zone', 1), true);
  assert.equal(closed('zone', -1), false);
});
