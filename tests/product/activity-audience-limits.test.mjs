import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audienceCodeInput, createAudienceRateLimits } from '../../server/activity-audience-http.mjs';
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

const write = async work => work();
const wrong = (limit, key, through = write) => limit.guess(key, through, () => audienceCodeInput({ code: 'faux' }));
const right = (limit, key, through = write) => limit.guess(key, through, () => 'entrée');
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
  const slow = async work => { await new Promise(setImmediate); return work(); };
  const codes = await Promise.all(Array.from({ length: 200 }, (_, index) => wrong(pods[index % 2], 'salle', slow).catch(error => error.status)));
  assert.equal(codes.filter(code => code === 404).length, 30);
  assert.equal(codes.filter(code => code === 429).length, 170);
  for (const pod of pods) await assert.rejects(right(pod, 'salle'), denied);
  await limit('join', 'salle');
  time = 59_999;
  await assert.rejects(right(limit, 'salle'), denied);
  time++;
  await right(limit, 'salle');
});

test('the admission budget retains both the address cap and the installation cap', async () => {
  let time = 0;
  const limit = audience(() => time);
  for (let i = 0; i < 2_400; i++) await limit('join', 'first-address');
  await assert.rejects(limit('join', 'first-address'), denied);
  for (let address = 0; address < 4; address++) {
    for (let i = 0; i < 2_400; i++) await limit('join', `other-${address}`);
  }
  await assert.rejects(limit('join', 'fresh-address'), denied);
  await assert.rejects(limit('join', 'fresh-address'), denied);
  await right(limit, 'fresh-address');
  await limit('answer', 'fresh-address');
  time += 60_000;
  await limit('join', 'fresh-address');
});
