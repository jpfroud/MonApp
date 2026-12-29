import assert from 'node:assert/strict';
import test from 'node:test';
import { sharedLimit } from '../../server/adjustable-share.mjs';

test('an adjustable share keeps its default, follows a valid setting and refuses any other', () => {
  const read = value => sharedLimit('PART', 1000, 5000, value === undefined ? {} : { PART: value });
  assert.deepEqual([read(), read(''), read('1'), read('5000')], [1000, 1000, 1, 5000]);
  for (const value of ['0', '5001', '-1', '1.5', '01', 'beaucoup']) assert.throws(() => read(value), /PART doit être/u);
});
