import assert from 'node:assert/strict';
import { mock, test } from 'node:test';
import { refusalsWhileLeaving } from '../../src/leaving-page.ts';

test('un refus reçu par une page qui s’en va attend, avec la suite ; il est repris si elle est restée', () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  let now = 0;
  const clock = mock.method(performance, 'now', () => now);
  try {
    const departure = refusalsWhileLeaving();
    const done = [];
    const receive = (refusal, name) => { if (!departure.holds(refusal, () => receive(refusal, name))) done.push(name); };
    receive(true, 'avant');
    departure.leaves();
    receive(false, 'a');
    receive(true, 'refus');
    receive(false, 'b');
    assert.deepEqual(done, ['avant', 'a']);
    now = 10_000;
    mock.timers.tick(10_000);
    assert.deepEqual(done, ['avant', 'a', 'refus', 'b']);
    receive(true, 'après');
    assert.equal(done.at(-1), 'après');
  } finally { clock.mock.restore(); mock.timers.reset(); }
});
