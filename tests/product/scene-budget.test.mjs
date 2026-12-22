import assert from 'node:assert/strict';
import { test } from 'node:test';
import { announcedBytes, createSceneBudget } from '../../server/scene-budget.mjs';

const busy = { status: 429, code: 'rate_limited' };

test('un compte envoie ses contenus l’un après l’autre, sans faire attendre les autres comptes', async () => {
  const inTurn = createSceneBudget({ waiting: 3 });
  const steps = [];
  const gates = [Promise.withResolvers(), Promise.withResolvers()];
  const work = (name, gate) => async () => { steps.push(`${name} commence`); await gate?.promise; steps.push(`${name} finit`); return name; };
  const first = inTurn('anne', 10, work('premier', gates[0]));
  const second = inTurn('anne', 10, work('deuxième', gates[1]));
  const third = inTurn('anne', 10, async () => { throw new Error('refusé'); });
  await assert.rejects(inTurn('anne', 10, work('quatrième')), busy);
  assert.equal(await inTurn('bob', 10, work('ailleurs')), 'ailleurs');
  assert.deepEqual(steps, ['premier commence', 'ailleurs commence', 'ailleurs finit']);
  gates[0].resolve();
  assert.equal(await first, 'premier');
  gates[1].resolve();
  assert.equal(await second, 'deuxième');
  await assert.rejects(third, /refusé/u);
  // Un envoi en échec rend sa place au suivant.
  assert.equal(await inTurn('anne', 10, work('suivant')), 'suivant');
});

test('le volume envoyé par un compte est borné par minute', async () => {
  let time = 0;
  const inTurn = createSceneBudget({ now: () => time, bytes: 100, window: 60_000 });
  const nothing = async () => {};
  await inTurn('anne', 60, nothing);
  await assert.rejects(inTurn('anne', 60, nothing), busy);
  await inTurn('anne', 40, nothing);
  await inTurn('bob', 100, nothing);
  time = 59_999;
  await assert.rejects(inTurn('anne', 1, nothing), busy);
  time = 60_000;
  await inTurn('anne', 100, nothing);
});

test('une demande sans taille annoncée compte pour le maximum', () => {
  assert.equal(announcedBytes({ headers: { 'content-length': '1200' } }, 5000), 1200);
  assert.equal(announcedBytes({ headers: { 'content-length': '9000' } }, 5000), 5000);
  assert.equal(announcedBytes({ headers: {} }, 5000), 5000);
});
