import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createOrganizationSsoGate } from '../../server/organization-sso-gate.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';

const config = { issuer: 'https://identite.example.test/directory', publicOrigin: 'https://canevif.example.test', clientId: 'test-client' };
const profile = { issuer: config.issuer, fingerprint: organizationSsoProfileFingerprint(config) };
const accountId = 'member';
const sessionHash = 'a'.repeat(64);
const subjectFingerprint = organizationSsoSubjectFingerprint(profile.issuer, 'fixture-subject');
const principal = { kind: 'member', accountId, sessionHash, accountPins: [accountId] };
const baseTime = 1_900_000_000_000;
const fresh = {
  userId: accountId, authMethod: 'oidc', issuer: profile.issuer, profileFingerprint: profile.fingerprint,
  subjectFingerprint, authTime: baseTime / 1000 - 15, verifiedAt: baseTime - 5000, expiresAt: baseTime + 360_000,
};
const enforced = {
  enforced: 1, version: 4, issuer: profile.issuer, profileFingerprint: profile.fingerprint,
  minimumAuthTime: fresh.authTime, maxAuthAgeSeconds: 120,
};
const uncomplicated = { allowed: true, reason: 'not-enforced', validUntil: null };
const denial = reason => ({ allowed: false, reason, validUntil: null });

function fixture(options = {}) {
  const lookups = [];
  let time = baseTime;
  let evidence = { proof: fresh, linkedSubjectFingerprint: subjectFingerprint };
  const gate = createOrganizationSsoGate({
    profile, now: () => time,
    readPolicy(id) {
      lookups.push(['policy', id]);
      return ({ required: enforced, inactive: { enforced: 0 }, incomplete: { enforced: 1 } })[id] ?? null;
    },
    readSessionEvidence(userId, hash, at) {
      lookups.push(['evidence', userId, hash, at]);
      return evidence;
    },
    ...options,
  });
  return { gate, lookups, advance(value) { time = value; }, changeEvidence(value) { evidence = value; } };
}

test('known personal, absent and disabled organization policies stop before any proof lookup', () => {
  const { gate, lookups } = fixture();
  assert.deepEqual(gate.check(null, principal), uncomplicated);
  assert.deepEqual(gate.check('legacy', principal), uncomplicated);
  assert.deepEqual(gate.check('inactive', principal), uncomplicated);
  assert.deepEqual(gate.check(undefined, principal), denial('policy-unavailable'));
  assert.deepEqual(gate.check('incomplete', principal), denial('policy-unavailable'));
  assert.deepEqual(lookups, [['policy', 'legacy'], ['policy', 'inactive'], ['policy', 'incomplete']]);
});

test('delegated, anonymous and unspecified actors cannot satisfy enforcement', () => {
  const { gate, lookups } = fixture();
  for (const actor of [
    undefined, { kind: 'bearer', accountId, sessionHash }, { kind: 'internal' },
    { kind: 'visitor' }, { ...principal, sessionHash: undefined },
  ]) assert.deepEqual(gate.check('required', actor), denial('member-session-required'));
  assert.ok(lookups.every(([type]) => type === 'policy'));
});

test('an admitted session gets its exact deadline and each lookup reevaluates expiry, subject, profile and pin', () => {
  const { gate, lookups, advance, changeEvidence } = fixture();
  const validUntil = (fresh.authTime + enforced.maxAuthAgeSeconds) * 1000;
  assert.deepEqual(gate.check('required', principal), { allowed: true, reason: 'verified', validUntil, policyVersion: 4 });
  assert.deepEqual(lookups.at(-1), ['evidence', accountId, sessionHash, baseTime]);
  assert.deepEqual(gate.check('required', { ...principal, accountPins: [accountId, accountId] }), denial('verification-required'));
  changeEvidence({ proof: fresh, linkedSubjectFingerprint: 'f'.repeat(64) });
  assert.deepEqual(gate.check('required', principal), denial('verification-required'));
  changeEvidence({ proof: { ...fresh, expiresAt: baseTime + 1000 }, linkedSubjectFingerprint: subjectFingerprint });
  assert.equal(gate.check('required', principal).validUntil, baseTime + 1000);
  changeEvidence({ proof: fresh, linkedSubjectFingerprint: subjectFingerprint });
  advance(validUntil);
  assert.deepEqual(gate.check('required', principal), denial('verification-expired'));
  const other = fixture({ profile: { ...profile, fingerprint: 'f'.repeat(64) } });
  assert.deepEqual(other.gate.check('required', principal), denial('profile-mismatch'));
  assert.deepEqual(other.lookups, [['policy', 'required']]);
});
