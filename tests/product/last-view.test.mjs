import assert from 'node:assert/strict';
import test from 'node:test';
import { addLastView, lastViewLimit, parseLastViews } from '../../src/last-view.ts';

test('damaged or impossible views are ignored', () => {
  assert.deepEqual(parseLastViews(null), {});
  for (const raw of ['', '[]', 'null', '3']) assert.deepEqual(parseLastViews(raw), {});
  assert.deepEqual(parseLastViews(JSON.stringify({
    good: [1, 2, .66, 10], short: [1, 2, 1], text: ['1', 2, 1, 1], empty: [null, 0, 1, 1], still: [0, 0, 0, 1], close: [0, 0, 5, 1], far: [1e10, 0, 1, 1],
  })), { good: [1, 2, .66, 10] });
});

test('the oldest boards are forgotten beyond the limit', () => {
  let views = {};
  for (let index = 0; index <= lastViewLimit; index++) views = addLastView(views, `board-${index}`, { x: index, y: 0, zoom: 1 }, index);
  assert.equal(Object.keys(views).length, lastViewLimit);
  assert.equal(views['board-0'], undefined);
  views = addLastView(views, 'board-1', { x: 5, y: 6, zoom: .5 }, 1000);
  views = addLastView(views, 'new', { x: 0, y: 0, zoom: 1 }, 1001);
  assert.deepEqual(views['board-1'], [5, 6, .5, 1000]);
  assert.equal(views['board-2'], undefined);
  assert.equal(addLastView(views, 'bad', { x: NaN, y: 0, zoom: 1 }, 1), views);
});
