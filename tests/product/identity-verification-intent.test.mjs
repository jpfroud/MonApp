import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  identityInvitationForReturn, identityVerificationLifetime, invitationDestination, isOrganizationSsoClosure, isOrganizationSsoDenial,
  readIdentityInvitationIntent, readIdentityVerificationIntent, verifiedBoardDestination,
} from '../../src/identity-verification-intent.ts';

const verificationTime = 4_000_000;
const accountId = 'current-account';
const boardId = '6dfd286c-c504-4feb-8aa2-1fa1bc5a94db';
const origin = 'https://canevif.example.test';
const expiresAt = verificationTime + identityVerificationLifetime;
const parse = value => readIdentityVerificationIntent(JSON.stringify(value), verificationTime);

test('verification keeps old library intents and accepts only an unexpired native board identifier', () => {
  assert.deepEqual(parse({ accountId, expiresAt }), { accountId });
  assert.deepEqual(parse({ accountId, boardId, expiresAt }), { accountId, boardId });
  for (const value of [
    { accountId, expiresAt: verificationTime },
    { accountId, expiresAt: expiresAt + 1 },
    { accountId, boardId: '../boards/' + boardId, expiresAt },
    { accountId, boardId: '//external.example.test', expiresAt },
    { accountId, boardId: boardId + '#title', expiresAt },
    { accountId, boardId: null, expiresAt },
    { accountId: 43, expiresAt },
    null,
  ]) assert.equal(parse(value), null);
  assert.equal(readIdentityVerificationIntent('{', verificationTime), null);
});

test('a board resumes only after proof of the same account and uses a same-origin board query', () => {
  const intent = { accountId, boardId };
  assert.equal(verifiedBoardDestination(intent, accountId, true, origin)?.href, origin + '/?board=' + boardId);
  assert.equal(verifiedBoardDestination(intent, 'other-account', true, origin), undefined);
  assert.equal(verifiedBoardDestination(intent, accountId, false, origin), undefined);
  assert.equal(verifiedBoardDestination({ accountId }, accountId, true, origin), undefined);
  assert.equal(verifiedBoardDestination({ accountId, boardId: '//external.example.test' }, accountId, true, origin), undefined);
});

test('SSO policy denials remain distinct from ordinary access failures', () => {
  const denial = { code: 'organization_sso_required' };
  assert.equal(isOrganizationSsoDenial(403, denial), true);
  assert.equal(isOrganizationSsoDenial(404, denial), false);
  assert.equal(isOrganizationSsoDenial(403, { code: 'forbidden' }), false);
  assert.equal(isOrganizationSsoDenial(403, null), false);
  assert.equal(isOrganizationSsoClosure(1008, 'Organization verification required'), true);
  assert.equal(isOrganizationSsoClosure(1008, 'Session ended'), false);
  assert.equal(isOrganizationSsoClosure(1006, 'Organization verification required'), false);
});

test('invitation continuations accept only matching account, provider step and fresh native token', () => {
  const parseInvitation = input => readIdentityInvitationIntent(JSON.stringify(input), verificationTime);
  const invitation = { kind: 'organization', token: 'a'.repeat(64) };
  const expected = { accountId, invitation, action: 'link' };
  const intent = parseInvitation({ ...expected, expiresAt });
  assert.deepEqual(intent, expected);
  assert.deepEqual(identityInvitationForReturn(intent, accountId, 'linked'), invitation);
  assert.deepEqual(identityInvitationForReturn(intent, accountId, 'error'), invitation);
  assert.equal(identityInvitationForReturn(intent, 'different-account', 'linked'), undefined);
  assert.equal(identityInvitationForReturn(intent, accountId, 'verify'), undefined);
  const pendingVerification = parseInvitation({ ...expected, action: 'verify', expiresAt });
  assert.deepEqual(identityInvitationForReturn(pendingVerification, accountId, 'verify'), invitation);
  assert.equal(identityInvitationForReturn(pendingVerification, accountId, 'linked'), undefined);
  for (const input of [{ ...expected, expiresAt: verificationTime }, { ...expected, expiresAt: expiresAt + 1 },
    { ...expected, accountId: '', expiresAt }, { ...expected, action: 'start', expiresAt },
    { ...expected, invitation: { kind: 'organization', token: '//external.example.test' }, expiresAt },
    { ...expected, invitation: { kind: 'other', token: invitation.token }, expiresAt },
  ]) assert.equal(parseInvitation(input), null);
});

test('both invitation destinations place the token only in the same-origin application fragment', () => {
  const token = 'b'.repeat(64);
  for (const [kind, field] of [['organization', 'organization-invite'], ['board', 'invite']]) {
    const destination = invitationDestination({ kind, token }, origin);
    assert.equal(destination.origin, origin);
    assert.equal(destination.pathname, '/');
    assert.equal(destination.search, '');
    assert.equal(new URLSearchParams(destination.hash.slice(1)).get(field), token);
  }
});
