import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createReadTurns } from '../../server/read-turns.mjs';

function fixture() {
  let time = 1_000;
  const pauses = [];
  const events = [];
  const inTurn = createReadTurns({ clock: () => time, async pause(ms) { pauses.push(ms); events.push('pause'); await undefined; time += ms; } });
  return { inTurn, pauses, events, wait(ms) { time += ms; }, read: (name, ms) => () => { events.push(name); time += ms; return name; } };
}

test('heavy readings asked together leave a pause between them, and one alone never waits', async () => {
  const f = fixture();
  assert.equal(await f.inTurn(f.read('seule', 90)), 'seule');
  f.wait(1_000);
  assert.deepEqual(await Promise.all([f.inTurn(f.read('un', 90)), f.inTurn(f.read('deux', 10)), f.inTurn(f.read('trois', 90))]), ['un', 'deux', 'trois']);
  assert.deepEqual(f.events, ['seule', 'un', 'pause', 'deux', 'pause', 'trois']);
  assert.deepEqual(f.pauses, [40, 10]);
});

test('a refused reading and a page that left let the next one through', async () => {
  const f = fixture();
  const refused = f.inTurn(() => { throw new Error('refusée'); });
  const left = f.inTurn(f.read('partie', 90), () => true);
  const next = f.inTurn(f.read('suivante', 5));
  await assert.rejects(refused, /refusée/u);
  assert.equal(await left, undefined);
  assert.equal(await next, 'suivante');
  assert.deepEqual(f.events, ['suivante']);
});

test('a crowd is served with the shortest pause', async () => {
  const f = fixture();
  await Promise.all(Array.from({ length: 40 }, (_, index) => f.inTurn(f.read(index, 60))));
  assert.deepEqual(f.events.filter(event => event !== 'pause'), Array.from({ length: 40 }, (_, index) => index));
  assert.equal(f.pauses.length, 39);
  assert.ok(f.pauses.slice(0, 7).every(ms => ms === 1));
  assert.ok(f.pauses.slice(8).every(ms => ms === 40));
});
