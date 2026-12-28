import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audienceCodeInput, createAudienceRateLimits } from '../../server/activity-audience-http.mjs';
import { RequestError } from '../../server/validation.mjs';
import { memoryLedger, memoryLimits } from '../support/shared-state.mjs';

const denied = { status: 429, code: 'rate_limited' };
const invalidCode = { status: 404, code: 'activity_audience_unavailable' };

test('the audience HTTP parser accepts only the canonical ASCII alphabet and optional middle hyphen', () => {
  for (const code of ['ABCD1EFGH2', 'ABCD1-EFGH2', '  abcd1-efgh2\t', '\u00a0abcd1efgh2\u00a0']) {
    assert.equal(audienceCodeInput({ code }), 'ABCD1EFGH2');
  }
  for (const code of ['ABCD1 EFGH2', 'ABCD1–EFGH2', 'ABCD1--EFGH2', 'ABCD-1EFGH2', 'ABCD1EFGHſ',
    'ABCD1EFGHK', 'ABCD1EFGHU', 'ABCD1EFGHO', 'ABCD1EFGH', 'ABCD1EFGH23', `${' '.repeat(55)}ABCD1EFGH2`, null]) {
    assert.throws(() => audienceCodeInput({ code }), invalidCode);
  }
  assert.throws(() => audienceCodeInput({ code: 'ABCD1EFGH2', extra: true }), invalidCode);
});

const enter = async () => { await new Promise(setImmediate); return 'entrée'; };
const wrong = (limit, key) => limit.guess(key, () => audienceCodeInput({ code: 'faux' }), () => assert.fail('un code faux n’entre jamais'));
const right = (limit, key) => limit.guess(key, () => {}, enter);
const audience = (now, ledger) => createAudienceRateLimits(memoryLimits(now, ledger));

test('two thousand distinct addresses share admission, status and answer windows without exhausting other actions', async () => {
  const limit = audience(() => 0);
  for (let i = 0; i < 2_000; i++) {
    const address = `guest-address-${i}`;
    await limit('join', address);
    assert.equal(await right(limit, address), 'entrée');
    await limit('read', address);
    await limit('answer', address);
  }
  await limit('issue', 'owner');
});

test('invalid joins are limited to thirty per address without a global failure cutoff', async () => {
  let time = 10;
  const limit = audience(() => time);
  for (let address = 0; address < 41; address++) {
    const key = `address-${address}`;
    for (let attempt = 0; attempt < 30; attempt++) await assert.rejects(wrong(limit, key), invalidCode);
    await assert.rejects(right(limit, key), denied);
    await assert.rejects(wrong(limit, key), denied);
  }
  await limit('join', 'fresh-address');
  await right(limit, 'fresh-address');
  await assert.rejects(wrong(limit, 'fresh-address'), invalidCode);
  await limit('join', 'address-0');
  time += 60_000;
  await right(limit, 'address-0');
  await assert.rejects(wrong(limit, 'address-0'), invalidCode);
});

test('a right code never debits, and thirty wrong ones sent together on two pods never pass thirty', async () => {
  let time = 0;
  const ledger = memoryLedger(() => time);
  const pods = [audience(() => time, ledger), audience(() => time, ledger)];
  const [limit] = pods;
  assert.deepEqual(new Set(await Promise.all(Array.from({ length: 500 }, () => right(limit, 'salle')))), new Set(['entrée']));
  for (let i = 0; i < 100; i++) await right(limit, 'salle');
  const codes = await Promise.all(Array.from({ length: 200 }, (_, index) => wrong(pods[index % 2], 'salle').catch(error => error.status)));
  assert.equal(codes.filter(code => code === 404).length, 30);
  assert.equal(codes.filter(code => code === 429).length, 170);
  for (const pod of pods) await assert.rejects(right(pod, 'salle'), denied);
  await limit('join', 'salle');
  time = 59_999;
  await assert.rejects(right(limit, 'salle'), denied);
  time++;
  await right(limit, 'salle');
});

test('a known code refused at the door counts as well, and any other refusal does not', async () => {
  const limit = audience(() => 0);
  const refused = error => limit.guess('porte', () => {}, async () => { throw error; });
  for (let attempt = 0; attempt < 40; attempt++) await assert.rejects(refused(new RequestError(429, 'activity_audience_full', 'Complet.')), { status: 429, code: 'activity_audience_full' });
  for (let attempt = 0; attempt < 30; attempt++) await assert.rejects(refused(new RequestError(404, 'activity_audience_unavailable', 'Fermé.')), invalidCode);
  await assert.rejects(right(limit, 'porte'), denied);
});

test('admissions are capped per network, and no network takes the share of another', async () => {
  let time = 0;
  const limit = audience(() => time);
  for (let i = 0; i < 2_400; i++) await limit('join', 'first-address');
  await assert.rejects(limit('join', 'first-address'), denied);
  // Un abonné IPv6 dispose d’un /64 entier : ses adresses comptent ensemble.
  for (let i = 0; i < 2_400; i++) await limit('join', `2001:db8:0:1::${(i % 9000).toString(16)}`);
  await assert.rejects(limit('join', '2001:db8:0:1:ffff::1'), denied);
  for (let i = 0; i < 9_600; i++) await limit('join', `2001:db8:0:${(2 + i % 4).toString(16)}::1`);
  await assert.rejects(limit('join', '2001:db8:0:9::1'), denied);
  await limit('join', 'fresh-address');
  await limit('join', '2001:db8:1::1');
  await right(limit, 'fresh-address');
  await limit('answer', 'fresh-address');
  for (let i = 0; i < 30; i++) await assert.rejects(wrong(limit, `2001:db8:5::${i}`), invalidCode);
  await assert.rejects(wrong(limit, '2001:db8:5::ffff'), denied);
  time += 60_000;
  await limit('join', 'first-address');
});
