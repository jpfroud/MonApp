import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createPasswordWork } from '../../server/password-work.mjs';
import { createPassphraseTries } from '../../server/passphrase-tries.mjs';
import { memoryLedger, memoryLimits } from '../support/shared-state.mjs';

const refused = { status: 429, code: 'rate_limited' };
const fail = async (tries, address, link = 'lien') => (await tries.admit(address, link))();

test('une phrase juste ne compte pas, vingt fausses ferment ce réseau et lui seul', async () => {
  const tries = createPassphraseTries(memoryLimits(Date.now));
  for (let person = 0; person < 200; person++) await tries.admit('192.0.2.1', 'lien');
  for (let index = 0; index < 20; index++) await fail(tries, '192.0.2.1');
  await assert.rejects(tries.admit('192.0.2.1', 'lien'), refused);
  await tries.admit('192.0.2.2', 'lien');
});

test('un lien assailli garde une part aux réseaux qui ne se sont pas trompés', async () => {
  let time = 0;
  const now = () => time;
  const tries = createPassphraseTries(memoryLimits(now), { perLink: 60, perNewNetworks: 10 });
  for (let address = 0; address < 6; address++) for (let index = 0; index < 10; index++) await fail(tries, `198.51.100.${address}`);
  // Ceux qui se sont trompés attendent, alors que leur propre part n’est pas épuisée.
  await assert.rejects(tries.admit('198.51.100.1', 'lien'), refused);
  // Une vraie personne venue d’ailleurs entre, et a droit à une erreur.
  for (let person = 0; person < 50; person++) await tries.admit('203.0.113.1', 'lien');
  await fail(tries, '203.0.113.1');
  await assert.rejects(tries.admit('203.0.113.1', 'lien'), refused);
  // Un même abonné ne se fait pas neuf en changeant de /64.
  await fail(tries, '2001:db8:0:1::1');
  await assert.rejects(tries.admit('2001:db8:0:2::1', 'lien'), refused);
  // La part des nouveaux est bornée, et un autre lien n’en souffre pas.
  for (let address = 0; address < 8; address++) await fail(tries, `203.0.113.${address + 10}`);
  await assert.rejects(tries.admit('203.0.113.99', 'lien'), refused);
  await tries.admit('203.0.113.99', 'autre');
  time = 61_000;
  await tries.admit('198.51.100.1', 'lien');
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
  for (const tries of [here, there, here, there]) await tries.admit('203.0.113.1', 'lien');
  await fail(here, '203.0.113.1');
  await new Promise(setImmediate);
  await assert.rejects(there.admit('203.0.113.1', 'lien'), refused);
});

test('des essais envoyés ensemble se comptent, et n’empêchent pas une autre personne d’entrer', async () => {
  // Comme la route : la part se voit avant d’attendre son tour, puis juste avant le calcul.
  const door = () => {
    const [work, tries] = [createPasswordWork(), createPassphraseTries(memoryLimits(Date.now))];
    let judged = 0;
    const knock = async (address, right = false) => {
      let wrong;
      const admit = async () => { wrong = await tries.admit(address, 'lien'); };
      await work.run({ address, kind: 'visitor', most: 4, refuse: () => new Error('occupé'), before: admit, due: admit }, async () => { judged++; await new Promise(setImmediate); });
      if (!right) wrong();
    };
    return { knock, judged: () => judged };
  };
  const near = door();
  const from = Array.from({ length: 1000 }, (_, index) => `2001:db8:0:${index.toString(16)}::1`);
  await Promise.allSettled(from.map(address => near.knock(address)));
  assert.ok(near.judged() >= 230 && near.judged() <= 245, `${near.judged()} phrases jugées pour un même /48`);
  // La foule attend encore son tour quand une personne arrive d’ailleurs avec la bonne phrase.
  const wide = door();
  let ended = false;
  const crowd = Promise.allSettled([1, 2, 3, 4].flatMap(site => from.slice(0, 230).map(address => wide.knock(address.replace('db8:0', `db8:${site}`))))).then(() => { ended = true; });
  await new Promise(setImmediate);
  await wide.knock('192.0.2.1', true);
  assert.equal(ended, false);
  await crowd;
  await wide.knock('192.0.2.2', true);
});
