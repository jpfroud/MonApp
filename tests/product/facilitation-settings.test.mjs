import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { lockTargets, protectionChunks } = await import('../../src/facilitation/lock-plan.ts');
const { clockLabel, stepDuration } = await import('../../src/facilitation/clock.ts');
hook.deregister();

test('un verrou réservé se pose par lots de 32 au plus, sans jamais isoler le dernier objet', () => {
  for (const count of [0, 1, 2, 31, 32, 33, 34, 64, 65, 97]) {
    const items = Array.from({ length: count }, (_, index) => index);
    const chunks = protectionChunks(items);
    assert.deepEqual(chunks.flat(), items);
    assert.ok(chunks.every(chunk => chunk.length <= 32));
    if (count > 1) assert.ok(chunks.every(chunk => chunk.length > 1), `${count} objets`);
  }
});

test('seuls les objets qui changent d’état sont visés, tous ou par famille', () => {
  const objects = [
    { id: 'a', type: 'sticky' }, { id: 'b', type: 'sticky', locked: true }, { id: 'c', type: 'frame' }, { id: 'd', type: 'ellipse', locked: false },
  ];
  const ids = (...input) => lockTargets(objects, ...input).map(({ id }) => id);
  assert.deepEqual(ids('all', true), ['a', 'c', 'd']);
  assert.deepEqual(ids('all', false), ['b']);
  assert.deepEqual(ids(new Set(['sticky', 'shape']), true), ['a', 'd']);
  assert.deepEqual(ids(new Set(), true), []);
});

test('les pas du minuteur suivent les minutes entières et restent entre une minute et deux heures', () => {
  assert.equal(stepDuration(150, 1), 180);
  assert.equal(stepDuration(150, -1), 120);
  assert.equal(stepDuration(60, -1), 60);
  assert.equal(stepDuration(0, 1), 60);
  assert.equal(stepDuration(7200, 1), 7200);
  assert.equal(clockLabel(65), '01:05');
  assert.equal(clockLabel(7200), '2:00:00');
});
