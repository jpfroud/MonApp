import assert from 'node:assert/strict';
import { test } from 'node:test';
import { stickyThemes, themedFills } from '../../src/sticky-themes.ts';

const theme = { label: 'Essai', colors: ['#111111', '#222222', '#333333'] };

test('notes that shared a color still share one, whatever its writing or opacity', () => {
  assert.deepEqual(themedFills(['#fff', '#bde9e1', '#ffffff', '#BDE9E180'], theme), ['#111111', '#222222', '#111111', '#222222']);
  assert.deepEqual(themedFills(['#000001', '#000002', '#000003', '#000004'], theme), ['#111111', '#222222', '#333333', '#111111']);
});

test('notes of a single color take the tints one after the other', () => {
  assert.deepEqual(themedFills(['#fff1a5', '#fff1a5', '#fff1a5', '#fff1a5'], theme), ['#111111', '#222222', '#333333', '#111111']);
});

test('each theme has five distinct tints', () => {
  for (const { label, colors } of stickyThemes) assert.equal(new Set(colors).size, 5, label);
});
