import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { sealedName } from '../../server/former-name.mjs';
import { organizationInviteId } from '../../server/organization-invites.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('règles des liens d’invitation : qui l’essaie, qui l’utilise', { timeout: 30_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, guest, other] = await Promise.all(['Nour', 'Camille', 'Robin'].map(name => account(app.url, name)));
  const call = (user, path, body, method = 'POST') => request(app.url, `/api${path}`, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, Origin: app.url } });
  const made = async (path, body) => { const { status, data } = await call(owner, path, body); assert.equal(status, 201, JSON.stringify(data)); return data; };
  const { organization } = await made('/organizations', { name: 'Studio' });
  const { board: alone } = await made('/boards', { name: 'Seul' });
  const { board: placed } = await made('/boards', { name: 'Rangé', organizationId: organization.id });
  const space = (await made(`/organizations/${organization.id}/invites`, {})).token;
  const redeem = async (user, kind, token) => { const { status, data } = await call(user, `/${kind}/redeem`, { token }); return [status, data.inviteKept ?? data.code ?? 'entré']; };
  assert.deepEqual(await redeem(owner, 'organization-invites', space), [200, true]);
  assert.deepEqual(await redeem(guest, 'organization-invites', space), [200, 'entré']);
  assert.deepEqual(await redeem(other, 'organization-invites', space), [404, 'organization_invite_unavailable']);
  const used = (await made(`/organizations/${organization.id}/invites`, {})).token;
  assert.deepEqual(await redeem(guest, 'organization-invites', used), [200, 'entré']);
  for (const change of ['UPDATE organization_audit SET actor_id = ? WHERE subject_id = ?', 'DELETE FROM organization_audit WHERE ? <> subject_id AND subject_id = ?']) {
    const foreign = (await made(`/organizations/${organization.id}/invites`, {})).token;
    const db = new DatabaseSync(database.path);
    // L’empreinte que garde la base, comme server/index.mjs.
    const id = organizationInviteId(createHash('sha256').update(`${sealedName}:organization-invite:`).update(foreign).digest('hex'));
    assert.equal(db.prepare(change).run(guest.id, id).changes, 1);
    db.close();
    assert.deepEqual(await redeem(owner, 'organization-invites', foreign), [200, 'entré']);
    assert.deepEqual(await redeem(owner, 'organization-invites', foreign), [404, 'organization_invite_unavailable']);
  }

  for (const board of [alone, placed]) {
    const invite = async role => (await made(`/boards/${board.id}/invite`, { role })).token;
    const token = await invite('commenter');
    assert.deepEqual(await redeem(owner, 'invites', token), [200, true], 'propriétaire');
    assert.deepEqual(await redeem(guest, 'invites', token), [200, 'entré']);
    assert.deepEqual(await redeem(guest, 'invites', token), [404, 'invite_unavailable'], 'elle ne sert qu’une fois');
    const same = await invite('commenter'), greater = await invite('editor');
    assert.deepEqual(await redeem(guest, 'invites', same), [200, 'entré'], 'déjà membre');
    assert.equal((await call(owner, `/boards/${board.id}/share?member=${guest.id}`, undefined, 'DELETE')).status, 200);
    assert.equal((await call(guest, `/boards/${board.id}`, undefined, 'GET')).status, 404, 'retiré');
    assert.deepEqual(await redeem(guest, 'invites', same), [404, 'invite_unavailable']);
    assert.deepEqual(await redeem(guest, 'invites', greater), [200, 'entré']);
    assert.equal((await call(guest, `/boards/${board.id}`, undefined, 'GET')).data.board.role, 'editor');
  }
});
