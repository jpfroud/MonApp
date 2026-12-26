import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { identityVerificationLifetime } from '../../src/identity-verification-intent.ts';
import { readInvitationSignIn } from '../../src/sharing/invitation-sign-in.ts';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('an invitation is described to its bearer without being accepted, and only for the displayed account', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, guest, other] = await Promise.all(['Nour', 'Camille', 'Robin'].map(name => account(app.url, name)));
  const call = (user, path, body, pin = user?.id, method = 'POST') => request(app.url, `/api${path}`, { cookie: user?.cookie, method, body, headers: { ...(pin && { 'X-Canevif-Account': pin }), Origin: app.url } });
  const created = async (path, body) => { const { status, data } = await call(owner, path, body); assert.equal(status, 201, JSON.stringify(data)); return data; };
  const { organization } = await created('/organizations', { name: 'Studio Horizon' });
  const { board } = await created('/boards', { name: 'Atelier' });
  const { board: reserved } = await created('/boards', { name: 'Budget', organizationId: organization.id });
  const { token } = await created(`/boards/${board.id}/invite`, { role: 'commenter' });
  const { token: reservedToken } = await created(`/boards/${reserved.id}/invite`, { role: 'editor' });
  const { token: spaceToken } = await created(`/organizations/${organization.id}/invites`, {});
  const read = (user, path, value, pin) => call(user, `/${path}/preview`, { token: value }, pin);
  const answer = ({ status, data }) => [status, data.code ?? data.invitation];

  for (let time = 0; time < 2; time++) {
    assert.deepEqual(answer(await read(guest, 'invites', token)), [200, { name: 'Atelier', role: 'commenter', member: false }]);
    assert.deepEqual(answer(await read(guest, 'organization-invites', spaceToken)), [200, { name: 'Studio Horizon', role: 'member', member: false }]);
  }
  assert.deepEqual(answer(await read(owner, 'invites', token)), [200, { name: 'Atelier', role: 'owner', member: true }]);
  assert.deepEqual(answer(await read(owner, 'organization-invites', spaceToken)), [200, { name: 'Studio Horizon', role: 'owner', member: true }]);
  assert.equal((await call(guest, `/boards/${board.id}`, undefined, guest.id, 'GET')).status, 404, 'lire l’invitation ne donne aucun accès');

  const refused = await read(guest, 'invites', reservedToken);
  assert.deepEqual(answer(refused), [403, 'invite_account_mismatch']);
  assert.ok(!JSON.stringify(refused.data).includes('Budget'));
  assert.equal((await call(guest, '/invites/redeem', { token: reservedToken })).data.code, 'invite_unavailable');

  assert.equal((await read(null, 'invites', token)).status, 401);
  for (const [path, value] of [['invites', token], ['organization-invites', spaceToken]]) {
    assert.equal((await read(guest, path, 'f'.repeat(64))).status, 404);
    assert.equal((await read(guest, path, 'court')).status, 400);
    assert.deepEqual(answer(await read(guest, path, value, null)), [403, 'invitation_account_changed'], 'le compte affiché est exigé');
    assert.deepEqual(answer(await read(guest, path, value, other.id)), [403, 'invitation_account_changed']);
    assert.equal((await call(guest, `/${path}/redeem`, { token: value }, other.id)).data.code, 'invitation_account_changed');
  }

  assert.equal((await call(guest, '/invites/redeem', { token })).status, 200);
  assert.deepEqual(answer(await read(other, 'invites', token)), [404, 'invite_unavailable'], 'une seule utilisation');
  const db = new DatabaseSync(database.path);
  db.prepare('UPDATE organization_invites SET expires_at = ?').run(Date.now() - 1);
  db.close();
  assert.deepEqual(answer(await read(guest, 'organization-invites', spaceToken)), [404, 'organization_invite_unavailable']);
});

test('only an exact and fresh invitation resumes after signing in', () => {
  const now = 4_000_000;
  const invitation = { kind: 'board', token: 'a'.repeat(64) };
  const expiresAt = now + identityVerificationLifetime;
  const parse = value => readInvitationSignIn(JSON.stringify(value), now);
  assert.deepEqual(parse({ invitation: { ...invitation, extra: 1 }, expiresAt }), invitation);
  for (const value of [
    { invitation, expiresAt: now }, { invitation, expiresAt: expiresAt + 1 }, { invitation }, { expiresAt },
    { invitation: { kind: 'visitor', token: invitation.token }, expiresAt }, { invitation: { kind: 'board', token: `${invitation.token}#` }, expiresAt }, null,
  ]) assert.equal(parse(value), undefined);
  assert.equal(readInvitationSignIn('{', now), undefined);
});
