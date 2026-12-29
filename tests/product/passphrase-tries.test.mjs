import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPassphraseTries } from '../../server/passphrase-tries.mjs';
import { memoryLedger, memoryLimits } from '../support/shared-state.mjs';

const refused = { status: 429, code: 'rate_limited' };
const fail = async (tries, address, link = 'lien') => { const trial = await tries.admit(address, link); trial.wrong(); trial.done(); };
const enter = async (tries, address, link = 'lien') => { const trial = await tries.admit(address, link); trial.done(); };

test('une phrase juste ne compte pas, vingt fausses ferment ce réseau et lui seul', async () => {
  const tries = createPassphraseTries(memoryLimits(Date.now));
  for (let person = 0; person < 200; person++) await enter(tries, '192.0.2.1', 'lien');
  for (let index = 0; index < 20; index++) await fail(tries, '192.0.2.1');
  await assert.rejects(tries.admit('192.0.2.1', 'lien'), refused);
  await enter(tries, '192.0.2.2', 'lien');
});

test('un lien assailli garde une part aux réseaux qui ne se sont pas trompés', async () => {
  let time = 0;
  const now = () => time;
  const tries = createPassphraseTries(memoryLimits(now), { perLink: 60, perNewNetworks: 10 });
  for (let address = 0; address < 6; address++) for (let index = 0; index < 10; index++) await fail(tries, `198.51.100.${address}`);
  // Ceux qui se sont trompés attendent, alors que leur propre part n’est pas épuisée.
  await assert.rejects(tries.admit('198.51.100.1', 'lien'), refused);
  // Une vraie personne venue d’ailleurs entre, et a droit à une erreur.
  for (let person = 0; person < 50; person++) await enter(tries, '203.0.113.1', 'lien');
  await fail(tries, '203.0.113.1');
  await assert.rejects(tries.admit('203.0.113.1', 'lien'), refused);
  // Un même abonné ne se fait pas neuf en changeant de /64.
  await fail(tries, '2001:db8:0:1::1');
  await assert.rejects(tries.admit('2001:db8:0:2::1', 'lien'), refused);
  // La part des nouveaux est bornée, et un autre lien n’en souffre pas.
  for (let address = 0; address < 8; address++) await fail(tries, `203.0.113.${address + 10}`);
  await assert.rejects(tries.admit('203.0.113.99', 'lien'), refused);
  await enter(tries, '203.0.113.99', 'autre');
  time = 61_000;
  await enter(tries, '198.51.100.1', 'lien');
});

test('des essais envoyés ensemble ne passent pas avant le compte du premier', async () => {
  const together = async (tries, addresses) => {
    const trials = (await Promise.allSettled(addresses.map(address => tries.admit(address, 'lien')))).flatMap(({ value, reason }) => value ?? (assert.equal(reason.status, 429), []));
    for (const trial of trials) { trial.wrong(); trial.done(); }
    return trials.length;
  };
  const near = Array.from({ length: 1000 }, (_, index) => `2001:db8:0:${index.toString(16)}::1`);
  assert.ok(await together(createPassphraseTries(memoryLimits(Date.now)), near) <= 240);
  // De partout à la fois : la part du lien, puis celle des nouveaux venus.
  const far = Array.from({ length: 2000 }, (_, index) => `10.0.${index >> 8}.${index & 255}`);
  assert.ok(await together(createPassphraseTries(memoryLimits(Date.now)), far) <= 900);
  // Les places se rendent : des phrases justes, puis des refus, n’en gardent aucune.
  const tries = createPassphraseTries(memoryLimits(Date.now), { perLink: 5 });
  for (let round = 0; round < 20; round++) for (const trial of await Promise.all([1, 2, 3].map(n => tries.admit(`192.0.2.${n}`, 'lien')))) trial.done();
});

test('deux pods comptent ensemble les phrases fausses', async () => {
  const ledger = memoryLedger(Date.now);
  const [here, there] = [0, 1].map(() => createPassphraseTries(memoryLimits(Date.now, ledger)));
  let wrong = 0;
  for (let index = 0; index < 40; index++) {
    try { await fail(index % 2 ? here : there, '192.0.2.1'); wrong++; } catch (error) { assert.equal(error.status, 429); }
  }
  assert.ok(wrong >= 18 && wrong <= 21, `${wrong} phrases fausses jugées`);
});

test('la part réservée sert à tout un réseau, quel que soit le pod', async () => {
  const ledger = memoryLedger(Date.now);
  const [here, there] = [0, 1].map(() => createPassphraseTries(memoryLimits(Date.now, ledger), { perLink: 20 }));
  for (let address = 0; address < 4; address++) for (let index = 0; index < 5; index++) await fail(here, `198.51.100.${address}`);
  for (const tries of [here, there, here, there]) await enter(tries, '203.0.113.1', 'lien');
  await fail(here, '203.0.113.1');
  await new Promise(setImmediate);
  await assert.rejects(there.admit('203.0.113.1', 'lien'), refused);
});
