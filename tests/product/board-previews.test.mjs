import assert from 'node:assert/strict';
import { setImmediate as settled } from 'node:timers/promises';
import { test } from 'node:test';
import { readBoardPreview } from '../../src/home/board-previews.ts';

test('tiles that leave the screen while waiting never let a third drawing start', async t => {
  const asked = [];
  let busiest = 0;
  let open = 0;
  t.mock.method(globalThis, 'fetch', url => new Promise(resolve => {
    busiest = Math.max(busiest, ++open);
    asked.push({ url, answer: () => { open--; resolve(new Response('{"objects":[]}', { status: 503 })); } });
  }));
  const read = name => {
    const controller = new AbortController();
    return { controller, state: readBoardPreview('compte', { id: name, updatedAt: '1' }, controller.signal) };
  };
  const [first, second, left, alsoLeft, fifth, sixth] = ['a', 'b', 'c', 'd', 'e', 'f'].map(read);
  await settled();
  assert.deepEqual(asked.map(({ url }) => url), ['/api/boards/a/preview', '/api/boards/b/preview']);

  left.controller.abort();
  alsoLeft.controller.abort();
  await Promise.all([left.state, alsoLeft.state]);
  await settled();
  assert.equal(asked.length, 2, 'une tuile partie ne donne pas sa place : elle n’en avait pas');

  for (const [index, next] of [[0, 3], [1, 4]]) {
    asked[index].answer();
    await settled();
    assert.equal(asked.length, next);
  }
  assert.deepEqual(asked.slice(2).map(({ url }) => url), ['/api/boards/e/preview', '/api/boards/f/preview']);
  for (const { answer } of asked.slice(2)) answer();
  assert.deepEqual(await Promise.all([first, second, fifth, sixth].map(({ state }) => state)), Array(4).fill({ failed: true }));
  assert.equal(busiest, 2);
});
