/** Les parts que chaque pod prend d’avance (server/shared-limits.mjs), sur des compteurs en mémoire. La base réelle : tests/postgres/service/shared.test.mjs. */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSharedLimits } from '../../server/shared-limits.mjs';
import { RequestError } from '../../server/validation.mjs';
import { createVisitorRateLimits } from '../../server/visitor-links.mjs';
import { memoryLedger, memoryLimits } from '../support/shared-state.mjs';

const refuse = seconds => Object.assign(new RequestError(429, 'rate_limited', 'Trop.'), { retryAfter: seconds });
function pods(count, rule) {
  const clock = { time: 0 };
  const ledger = memoryLedger(() => clock.time);
  return { clock, ledger, budgets: Array.from({ length: count }, () => memoryLimits(() => clock.time, ledger).budget('essai', { window: 60_000, refuse, ...rule })) };
}
const passes = attempts => Promise.all(attempts.map(attempt => attempt.then(() => 1, error => { assert.equal(error.status, 429); return 0; }))).then(all => all.reduce((sum, one) => sum + one, 0));

test('ten pods together never let more through than one alone', async () => {
  for (const most of [12, 60, 500]) {
    const { budgets, ledger } = pods(10, { most });
    const passed = await passes(Array.from({ length: 4 * most }, (_, index) => budgets[index % 10].take('adresse')));
    assert.equal(passed, most);
    const { trips } = ledger;
    for (const budget of budgets) await assert.rejects(budget.take('adresse'), { status: 429 });
    assert.equal(ledger.trips, trips, 'un refus se retient : insister ne fait plus travailler la base');
  }
});

test('a wide limit costs one trip for fifty requests or so, a tight one costs one per attempt', async () => {
  const wide = pods(1, { most: 1200 });
  for (let index = 0; index < 1200; index++) await wide.budgets[0].take('salle');
  assert.equal(wide.ledger.trips, 50);
  const tight = pods(1, { most: 12 });
  for (let index = 0; index < 12; index++) await tight.budgets[0].take('compte');
  assert.equal(tight.ledger.trips, 12);
});

test('a share never outlives its window, and a refusal says when to come back', async () => {
  const { clock, budgets: [first, second] } = pods(2, { most: 100 });
  await first.take('adresse'); // Une part de deux : il en reste une chez lui.
  await second.take('adresse', 98);
  await assert.rejects(second.take('adresse'), { retryAfter: 60 });
  clock.time = 45_000;
  await assert.rejects(second.take('adresse'), { retryAfter: 15 });
  await first.take('adresse');
  await assert.rejects(first.take('adresse'), { retryAfter: 15 });
  clock.time = 60_000;
  assert.equal(first.has('adresse'), false);
  assert.equal(await passes(Array.from({ length: 300 }, (_, index) => [first, second][index % 2].take('adresse'))), 100);
});

test('what was already done counts for every pod, even past the limit', async () => {
  const { budgets: [first, second] } = pods(2, { most: 100 });
  await first.ready('compte');
  first.charge('compte', 250);
  assert.throws(() => first.check('compte'), { status: 429 }, 'su aussitôt chez soi');
  await assert.rejects(first.ready('compte'), { status: 429 });
  await assert.rejects(second.ready('compte'), { status: 429 });
  await assert.rejects(second.take('autre', 101), { status: 429 });
});

test('a lost database refuses the request and does not block the next one', async () => {
  const clock = { time: 0 };
  const ledger = memoryLedger(() => clock.time);
  const { take } = ledger;
  const budget = memoryLimits(() => clock.time, ledger).budget('essai', { most: 12, window: 60_000, refuse });
  ledger.take = async () => { throw Object.assign(new Error('coupée'), { code: 'database_link_lost' }); };
  await Promise.all([0, 0].map(() => assert.rejects(budget.take('compte'), { code: 'database_link_lost' })));
  ledger.take = take;
  await budget.take('compte');
});

test('the shared rows carry a fingerprint, never the address or the account they count', async () => {
  const { budgets: [budget], ledger } = pods(1, { most: 12 });
  await budget.take('nour@example.test');
  const [key] = ledger.keys();
  assert.match(key, /^[0-9a-f]{32}$/u);
  assert.equal(Buffer.from(key, 'hex').includes('nour'), false);
});

test('everyone waiting for one answer shares its failure, so a silent database never makes a queue', async () => {
  const clock = { time: 0 };
  const ledger = memoryLedger(() => clock.time);
  const { take } = ledger;
  let asked = 0;
  ledger.take = async () => { asked++; await new Promise(setImmediate); throw Object.assign(new Error('muette'), { code: 'database_link_lost' }); };
  const budget = memoryLimits(() => clock.time, ledger).budget('essai', { most: 12, window: 60_000, refuse });
  await Promise.all(Array.from({ length: 50 }, () => assert.rejects(budget.take('salle'), { code: 'database_link_lost' })));
  assert.equal(asked, 1);
  ledger.take = take;
  assert.equal(await passes(Array.from({ length: 50 }, () => budget.take('salle'))), 12);
});

test('what could not be counted is counted before anything else is given', async () => {
  const clock = { time: 0 };
  const ledger = memoryLedger(() => clock.time);
  const { charge } = ledger;
  const reported = [];
  const limits = createSharedLimits({ state: ledger, secret: 'essai', now: () => clock.time, report: error => reported.push(error.code) });
  const budget = limits.budget('essai', { most: 100, window: 60_000, refuse });
  await budget.ready('compte');
  ledger.charge = async () => { throw Object.assign(new Error('coupée'), { code: 'database_link_lost' }); };
  budget.charge('compte', 150);
  await new Promise(setImmediate);
  assert.deepEqual(reported, ['database_link_lost']);
  await assert.rejects(budget.ready('compte'), { code: 'database_link_lost' }, 'rien ne se donne tant que la dette n’est pas comptée');
  ledger.charge = charge;
  await assert.rejects(budget.ready('compte'), { status: 429 });
  await assert.rejects(createSharedLimits({ state: ledger, secret: 'essai', now: () => clock.time }).budget('essai', { most: 100, window: 60_000, refuse }).ready('compte'), { status: 429 }, 'un autre pod le sait');
});

test('reaching a limit exactly is allowed, going past it is not', async () => {
  const { budgets: [budget] } = pods(1, { most: 100 });
  await budget.take('visiteur', 100);
  budget.check('visiteur', { beyond: true });
  assert.throws(() => budget.check('visiteur'), { status: 429 });
  budget.charge('visiteur', 1);
  assert.throws(() => budget.check('visiteur', { beyond: true }), { status: 429 });
});

test('invented addresses fill neither the memory nor, once the common limit is reached, the database', async () => {
  const clock = { time: 0 };
  const ledger = memoryLedger(() => clock.time);
  const limits = createSharedLimits({ state: ledger, secret: 'essai', now: () => clock.time, most: 10 });
  const budget = limits.budget('essai', { most: 12, window: 60_000, refuse });
  for (let index = 0; index < 12; index++) await budget.take('cible');
  for (let index = 0; index < 200; index++) await budget.take(`adresse-${index}`);
  await assert.rejects(budget.take('cible'), { status: 429 }, 'oublié ici, encore compté dans la base');

  const visits = createVisitorRateLimits(memoryLimits(() => clock.time, ledger), 'essai');
  for (let index = 0; index < 144; index++) await visits('issue', `compte-${index}`);
  const { trips } = ledger;
  const rows = ledger.keys().length;
  for (let index = 0; index < 1_000; index++) await assert.rejects(visits('issue', `inventé-${index}`), { status: 429 });
  assert.ok(ledger.trips - trips <= 2 && ledger.keys().length - rows <= 1, `${ledger.trips - trips} allers-retours`);
});

/** Retient `ledger[name]` jusqu’à l’appel rendu : la demande, ou seulement sa réponse avec `answered`. */
function hold(ledger, name, { answered = false } = {}) {
  const given = ledger[name];
  const gate = Promise.withResolvers();
  ledger[name] = async (...args) => {
    const early = answered && given(...args);
    await gate.promise;
    return early || given(...args);
  };
  return () => { ledger[name] = given; gate.resolve(); };
}

test('a debt born during an exchange reaches the other pods without a new request', async () => {
  const { budgets: [first, second], ledger } = pods(2, { most: 100 });
  const release = hold(ledger, 'charge');
  first.charge('compte', 50);
  first.charge('compte', 100);
  release();
  for (let turn = 0; turn < 5; turn++) await new Promise(setImmediate);
  await assert.rejects(second.ready('compte'), { status: 429 });
});

test('a share received before a held count dies with its window', async () => {
  const { clock, budgets: [budget], ledger } = pods(1, { most: 100 });
  const [share, count] = [hold(ledger, 'take', { answered: true }), hold(ledger, 'charge')];
  const waiting = budget.take('compte');
  budget.charge('compte', 1);
  clock.time = 59_000;
  share();
  await new Promise(setImmediate);
  clock.time = 60_001;
  count();
  await waiting;
  assert.equal(await passes(Array.from({ length: 200 }, () => budget.take('compte'))), 98, 'avec le premier passage et l’unité comptée : 100');
});

test('a count answered after its window forgets the old refusal', async () => {
  const { clock, budgets: [budget], ledger } = pods(1, { most: 100 });
  await budget.take('compte', 100);
  await assert.rejects(budget.take('compte'), { status: 429 });
  const release = hold(ledger, 'charge');
  clock.time = 59_999;
  budget.charge('compte', 1);
  clock.time = 60_001;
  release();
  assert.equal(await passes(Array.from({ length: 200 }, () => budget.take('compte'))), 99);
});
