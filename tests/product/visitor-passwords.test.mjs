import assert from 'node:assert/strict';
import { scrypt } from 'node:crypto';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { createVisitorPasswordVerifier, visitorPassword } from '../../server/visitor-passwords.mjs';

const invalid = { status: 400, code: 'invalid_request' };

test('visitor password validation preserves significant whitespace and counts visible Unicode graphemes', () => {
  const creating = { creating: true };
  const password = `  ${'e\u0301'.repeat(12)}  `;
  assert.equal(visitorPassword(password, creating), password);
  assert.equal(visitorPassword(' ', {}), ' ');
  assert.equal(visitorPassword('à'), 'à');
  assert.equal(visitorPassword('👩‍💻'.repeat(12), creating), '👩‍💻'.repeat(12));
  assert.throws(() => visitorPassword(` ${'👩‍💻'.repeat(11)} `, creating), invalid);
  assert.throws(() => visitorPassword(`abcdefghi ${'\u200b'.repeat(20)}xy`, creating), invalid);
  assert.throws(() => visitorPassword(`e${'\u0301'.repeat(20)}${'a'.repeat(10)}`, creating), invalid);

  const limit = '🧪'.repeat(64);
  assert.equal(Buffer.byteLength(limit), 256);
  assert.equal(visitorPassword(limit, creating), limit);
  assert.equal(visitorPassword(limit), limit);
  assert.throws(() => visitorPassword(`${limit}a`, creating), invalid);
  for (const value of [null, 123456789012, '', 'x\u0000', 'x\t', 'x\n', 'x\u007f', 'x\u0085', 'x\u202e', 'x\ud800', 'x\udfff', `${limit}a`]) {
    assert.throws(() => visitorPassword(value), invalid);
  }
});

test('visitor password derivation salts credentials and shares a two-operation process budget', { timeout: 15_000 }, async () => {
  const primary = createVisitorPasswordVerifier();
  const secondary = createVisitorPasswordVerifier();
  const password = '  Clé de visite 🧪 dédiée  ';
  const one = primary.derive(password);
  const two = secondary.derive(password);
  const waiting = primary.derive(password); // Attend son tour au lieu d’être refusé.
  const [first, second] = await Promise.all([one, two, waiting]);
  assert.match(first.salt, /^[0-9a-f]{32}$/u);
  assert.match(first.digest, /^[0-9a-f]{64}$/u);
  assert.match(second.salt, /^[0-9a-f]{32}$/u);
  assert.match(second.digest, /^[0-9a-f]{64}$/u);
  assert.notEqual(first.salt, second.salt);
  assert.notEqual(first.digest, second.digest);
  const reference = await promisify(scrypt)(password, Buffer.from(first.salt, 'hex'), 32, {
    N: 32_768, r: 8, p: 3, maxmem: 64 * 1024 * 1024,
  });
  assert.equal(first.digest, reference.toString('hex'));
  const matched = secondary.verify(password, first);
  const mismatched = primary.verify(password.trim(), first);
  // Quatre places et soixante attentes par réseau : la suivante est refusée, sans calcul ni décompte.
  let leave;
  const held = new Promise((_, reject) => { leave = () => reject(new Error('parti')); });
  const crowd = Array.from({ length: 64 }, () => secondary.verify(password, second, { address: '192.0.2.77', before: () => held }));
  await assert.rejects(secondary.verify(password, second, { address: '192.0.2.77', before: () => assert.fail('compté sans place') }), { status: 429, code: 'visitor_password_busy' });
  leave();
  assert.ok((await Promise.allSettled(crowd)).every(({ status }) => status === 'rejected'));
  assert.deepEqual(await Promise.all([matched, mismatched]), [true, false]);
  assert.equal(await primary.verify(password, { salt: 'xyz', digest: first.digest }), false);
  assert.equal(await primary.verify(password, { salt: first.salt, digest: 'xyz' }), false);
  assert.equal(await primary.verify(password, null), false);
});
