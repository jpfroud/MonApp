import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createTextMeasure, usesBeforeRenewal } from '../../src/text-measure.ts';

test('a measuring surface never serves a whole session, and nothing is measured without a page', t => {
  assert.equal(createTextMeasure()(), null);
  let made = 0;
  globalThis.document = { createElement: () => ({ getContext: () => ({ number: ++made }) }) };
  t.after(() => { delete globalThis.document; });
  const measure = createTextMeasure();
  const first = measure();
  for (let use = 1; use < usesBeforeRenewal; use++) assert.equal(measure(), first);
  assert.notEqual(measure(), first);
  for (let use = 0; use < usesBeforeRenewal * 4; use++) measure();
  assert.equal(made, 6);
  // Deux modules ne se prennent pas leur police.
  assert.notEqual(createTextMeasure()(), measure());
});
