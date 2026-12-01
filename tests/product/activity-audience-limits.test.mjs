import assert from 'node:assert/strict';
import { test } from 'node:test';
import { audienceCodeInput, createAudienceRateLimits } from '../../server/activity-audience-http.mjs';

const denied = { status: 429, code: 'rate_limited' };
const preview = { checkOnly: true };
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

test('two thousand distinct addresses share admission, status and answer windows without exhausting other actions', () => {
  const limit = createAudienceRateLimits(() => 0);
  for (let i = 0; i < 2_000; i++) {
    const address = `guest-address-${i}`;
    limit('join', address);
    limit('invalid', address, preview);
    limit('read', address);
    limit('answer', address);
  }
  limit('issue', 'owner');
});

test('invalid joins are limited to thirty per address without a global failure cutoff', () => {
  let time = 10;
  const limit = createAudienceRateLimits(() => time);
  for (let address = 0; address < 41; address++) {
    const key = `address-${address}`;
    for (let attempt = 0; attempt < 30; attempt++) limit('invalid', key);
    assert.throws(() => limit('invalid', key, preview), denied);
    assert.throws(() => limit('invalid', key), denied);
  }
  limit('join', 'fresh-address');
  limit('invalid', 'fresh-address', preview);
  limit('invalid', 'fresh-address');
  limit('join', 'address-0');
  time += 60_000;
  limit('invalid', 'address-0', preview);
  limit('invalid', 'address-0');
});

test('check-only calls do not allocate or debit, and a full action window expires independently', () => {
  let time = 0;
  const limit = createAudienceRateLimits(() => time);
  for (let i = 0; i < 5_000; i++) limit('invalid', `preview-${i}`, preview);
  for (let i = 0; i < 4_096; i++) limit('invalid', `used-${i}`);
  assert.throws(() => limit('invalid', 'untracked', preview), denied);
  assert.throws(() => limit('invalid', 'untracked'), denied);
  for (let i = 0; i < 100; i++) limit('invalid', 'used-0', preview);
  for (let i = 0; i < 29; i++) limit('invalid', 'used-0');
  assert.throws(() => limit('invalid', 'used-0', preview), denied);
  limit('join', 'untracked');
  limit('read', 'untracked');
  time = 59_999;
  assert.throws(() => limit('invalid', 'untracked', preview), denied);
  time++;
  limit('invalid', 'untracked', preview);
  limit('invalid', 'untracked');
});

test('the admission budget retains both the address cap and the installation cap', () => {
  let time = 0;
  const limit = createAudienceRateLimits(() => time);
  for (let i = 0; i < 2_400; i++) limit('join', 'first-address');
  assert.throws(() => limit('join', 'first-address'), denied);
  for (let address = 0; address < 4; address++) {
    for (let i = 0; i < 2_400; i++) limit('join', `other-${address}`);
  }
  assert.throws(() => limit('join', 'fresh-address', preview), denied);
  assert.throws(() => limit('join', 'fresh-address'), denied);
  limit('invalid', 'fresh-address');
  limit('answer', 'fresh-address');
  time += 60_000;
  limit('join', 'fresh-address');
});
