import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { createStore } from '../../server/store.mjs';
import { visitorSessionHash } from '../../server/visitor-links.mjs';

test('visitor issuance and redemption recheck mutable access after the password lookup', t => {
  const store = createStore(':memory:');
  t.after(() => store.close());
  const owner = store.createUser('Propriétaire de recette', `${randomUUID()}@example.test`, 'fixture-unused');
  const successor = store.createUser('Éditeur de recette', `${randomUUID()}@example.test`, 'fixture-unused');
  const secret = { salt: randomBytes(16).toString('hex'), digest: randomBytes(32).toString('hex') };
  const durationMs = 60 * 60 * 1_000;
  const first = store.createBoard(owner.id, 'Première visite');
  const original = store.visitorLinks.create(first.id, owner.id, durationMs);
  const existing = store.visitorLinks.redeem(original.token, null);
  const existingHash = visitorSessionHash({ headers: { cookie: `__Host-canevif_visitor=${existing.token}` } });
  const second = store.createBoard(owner.id, 'Visite protégée');
  const protectedLink = store.visitorLinks.create(second.id, owner.id, durationMs, secret);
  const challenge = store.visitorLinks.passwordChallenge(protectedLink.token, existingHash);
  assert.equal(challenge.linkId, protectedLink.link.id);

  store.visitorLinks.revoke(second.id, owner.id, protectedLink.link.id);
  const replacement = store.visitorLinks.create(second.id, owner.id, durationMs, secret);
  assert.throws(() => store.visitorLinks.redeem(protectedLink.token, existingHash, challenge), { code: 'visitor_link_unavailable' });
  assert.throws(() => store.visitorLinks.redeem(replacement.token, existingHash, challenge), { code: 'visitor_passphrase_required' });
  assert.equal(store.visitorLinks.snapshot(existingHash, null).linkId, original.link.id);
  const verified = store.visitorLinks.passwordChallenge(replacement.token, existingHash);
  const next = store.visitorLinks.redeem(replacement.token, existingHash, verified);
  assert.match(next.token, /^p1\.[A-Za-z0-9_-]{43}$/u);
  // La visite par un autre lien continue.
  assert.equal(store.visitorLinks.snapshot(existingHash, null).linkId, original.link.id);

  const transferred = store.createBoard(owner.id, 'Transfert en cours');
  store.grant(transferred.id, owner.id, successor.email, 'editor');
  store.visitorLinks.prepareIssue(transferred.id, owner.id);
  store.transferOwnership(transferred.id, owner.id, successor.id);
  assert.throws(() => store.visitorLinks.create(transferred.id, owner.id, durationMs, secret), { code: 'forbidden' });
  assert.equal(store.visitorLinks.current(transferred.id, successor.id), null);
});
