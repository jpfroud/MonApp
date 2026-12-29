import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { eventTypes } from '../../server/organization-audit.mjs';
import { auditLabels } from '../../src/admin/audit-labels.ts';
import { account, request, startServer, temporaryDatabase, outsideRoom } from './support.mjs';

async function fixture(t) {
  const database = await temporaryDatabase();
  const options = { secureCookies: true };
  let app = await startServer(database.path, options);
  t.after(async () => { await app.close(); await database.close(); });
  const [admin, editor, reader, outsider] = await Promise.all([
    account(app.url, 'Nour'), account(app.url, 'Camille'), account(app.url, 'Luc'), account(app.url, 'Robin'),
  ]);
  const call = (user, path, method = 'GET', body, headers) => request(app.url, path, { cookie: user?.cookie, method, body, headers });
  const org = (await call(admin, '/api/organizations', 'POST', { name: 'Organisation privée' })).data.organization;
  const path = `/api/organizations/${org.id}`;
  const space = outsideRoom(database.path)((await call(admin, `${path}/spaces`, 'POST', { name: 'Espace privé' })).data.space);
  const roster = `/api/spaces/${space.id}/members`;
  const tokens = [];
  for (const user of [editor, reader]) {
    const { token } = (await call(admin, `${path}/invites`, 'POST')).data;
    tokens.push(token);
    await call(user, '/api/organization-invites/redeem', 'POST', { token });
  }
  await call(admin, `${roster}/${editor.id}`, 'PUT', { role: 'editor' });
  await call(admin, `${roster}/${reader.id}`, 'PUT', { role: 'viewer' });
  return {
    database, admin, editor, reader, outsider, org, path, space, roster, tokens, call,
    audit: (user, query = '') => call(user, `${path}/audit${query}`),
    async restart() { await app.close(); app = await startServer(database.path, options); },
  };
}

test('organization audit is owner-only, metadata-only and paginates a stable keyset', { timeout: 15_000 }, async (t) => {
  const { admin, editor, reader, outsider, path, space, roster, tokens, call, audit, restart } = await fixture(t);
  assert.equal((await audit(null)).status, 401);
  assert.equal((await audit(outsider)).status, 404);
  assert.equal((await audit(reader)).status, 403);
  assert.equal((await audit(editor)).status, 403);
  assert.equal((await audit(admin, '?limit=101')).status, 400);
  const secretName = 'Titre de tableau strictement confidentiel';
  const secretText = 'Texte privé dans la discussion';
  const { board } = (await call(editor, '/api/boards', 'POST', { name: secretName, spaceId: space.id })).data;
  const boardPath = `/api/boards/${board.id}`;
  assert.equal((await call(admin, boardPath)).status, 404);
  await call(editor, `${boardPath}/comments`, 'POST', { text: secretText });
  await call(editor, boardPath, 'PATCH', { name: 'Nouveau nom confidentiel' });
  await call(editor, boardPath, 'PATCH', { name: 'Nouveau nom confidentiel' });
  const { token } = (await call(editor, `${boardPath}/invite`, 'POST', { role: 'viewer' })).data;
  assert.equal((await call(reader, '/api/invites/redeem', 'POST', { token })).status, 200);
  assert.equal((await call(reader, '/api/invites/redeem', 'POST', { token })).status, 404);
  assert.equal((await call(editor, `${boardPath}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE')).status, 200);
  assert.equal((await call(editor, `${boardPath}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE')).status, 200);
  await call(reader, `${boardPath}/access-requests`, 'POST', { role: 'editor' });
  const [request] = (await call(editor, `${boardPath}/access-requests`)).data.requests;
  await call(editor, `${boardPath}/access-requests/${request.id}`, 'PATCH', { action: 'approve', role: 'commenter' });
  const duplicate = (await call(editor, `${boardPath}/duplicate`, 'POST', { name: 'Copie privée' })).data.board;
  const version = (await call(editor, `${boardPath}/versions`, 'POST', { name: 'Version privée' })).data.version;
  const restored = (await call(editor, `${boardPath}/versions/${version.id}`, 'POST', { name: 'Restauration privée' })).data.board;
  assert.equal((await call(editor, `${boardPath}/ownership`, 'POST', { userId: reader.id })).status, 200);
  await call(admin, `${roster}/${reader.id}`, 'PUT', { role: 'editor' });

  const full = (await audit(admin, '?limit=100')).data.events;
  const encoded = JSON.stringify(full);
  for (const protectedValue of [
    ...tokens, token, secretName, secretText, reader.email, editor.name, 'Nouveau nom confidentiel', 'Version privée', 'Copie privée',
  ]) {
    assert.equal(encoded.includes(protectedValue), false);
  }
  assert.ok(full.length > 10);
  for (const event of full) {
    const { boardWithheld, ...shown } = event;
    assert.equal(boardWithheld, event.type.startsWith('board.') ? true : undefined, 'the administrator opens none of these boards');
    assert.equal(event.boardId, null);
    assert.deepEqual(Object.keys(shown), ['id', 'type', 'actorId', 'subjectId', 'boardId', 'spaceId', 'previousRole', 'role', 'createdAt']);
  }
  assert.equal(full.filter(({ type }) => type === 'board.renamed').length, 1);
  assert.equal(full.find(({ type }) => type === 'board.created').spaceId, space.id);
  assert.ok(full.some(({ type }) => type === 'board.duplicated') && full.some(({ type }) => type === 'board.version_restored'));
  for (const { id } of [board, duplicate, restored]) assert.equal(encoded.includes(id), false, 'which board stays unsaid');
  const ownership = full.find(({ type }) => type === 'board.ownership.transferred');
  assert.equal(ownership.actorId, editor.id);
  assert.equal(ownership.subjectId, reader.id);
  assert.equal(ownership.previousRole, 'commenter');
  assert.equal(ownership.role, 'owner');
  assert.deepEqual(full.filter(({ type }) => type === 'board.member.role_changed').map(({ previousRole, role }) => [previousRole, role]), [
    [null, 'commenter'], ['viewer', null], [null, 'viewer'],
  ]);

  const first = (await audit(admin, '?limit=3')).data;
  assert.deepEqual(first.events, full.slice(0, 3));
  const otherOrg = (await call(admin, '/api/organizations', 'POST', { name: 'Autre organisation' })).data.organization;
  const other = await call(admin, `/api/organizations/${otherOrg.id}/audit?cursor=${first.nextCursor}`);
  assert.equal(other.data.code, 'audit_cursor_changed');
  assert.equal((await call(reader, boardPath, 'DELETE')).status, 200);
  const subsequent = (await audit(admin, `?limit=100&cursor=${first.nextCursor}`)).data;
  assert.deepEqual(subsequent.events, full.slice(3));
  assert.equal(subsequent.nextCursor, null);
  assert.equal((await audit(admin, '?limit=1')).data.events[0].type, 'board.archived');

  await call(editor, `/api/boards/${duplicate.id}`, 'DELETE');
  await call(editor, `/api/boards/${restored.id}`, 'DELETE');
  const pin = { 'X-Canevif-Account': admin.id };
  const { token: handover } = (await call(admin, `${path}/members/${editor.id}?heir=${admin.id}`, 'GET', undefined, pin)).data;
  assert.equal((await call(admin, `${path}/members/${editor.id}`, 'DELETE', { heirId: admin.id, token: handover }, pin)).status, 200);
  await restart();
  const removed = (await audit(admin, '?limit=1')).data.events[0];
  assert.equal(removed.type, 'organization.member.removed');
  assert.equal(removed.subjectId, editor.id);
  assert.equal(removed.previousRole, 'member');
  assert.equal((await audit(editor)).status, 404);
});

test('audit failures roll back governance mutations and retention invalidates only old cursors', { timeout: 15_000 }, async (t) => {
  const { database, admin, editor, reader, org, space, roster, call, audit } = await fixture(t);
  const { board } = (await call(admin, '/api/boards', 'POST', { name: 'Plan de contrôle', spaceId: space.id })).data;
  const boardPath = `/api/boards/${board.id}`;
  const original = (await audit(admin)).data.events;
  const db = new DatabaseSync(database.path);
  try {
    db.exec(`CREATE TRIGGER test_org_audit_failure BEFORE INSERT ON organization_audit
      WHEN NEW.type IN ('space.member.role_changed', 'board.ownership.transferred')
      BEGIN SELECT RAISE(ABORT, 'synthetic audit failure'); END;`);
    assert.equal((await call(admin, `${roster}/${editor.id}`, 'DELETE')).status, 500);
    assert.equal((await call(editor, boardPath)).data.board.role, 'editor');
    assert.equal((await call(admin, `${boardPath}/ownership`, 'POST', { userId: reader.id })).status, 500);
    assert.equal((await call(admin, boardPath)).data.board.role, 'owner');
    assert.equal((await call(reader, boardPath)).data.board.role, 'viewer');
    assert.equal(db.prepare('SELECT count(*) AS count FROM board_ownership_transfers').get().count, 0);
    assert.deepEqual((await audit(admin)).data.events, original);
    db.exec('DROP TRIGGER test_org_audit_failure;');

    const fill = db.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < 10000)
      INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at)
      SELECT printf('00000000-0000-4000-8000-%012d', n), ?, 'organization.created', ?, '2026-01-01T00:00:00.000Z' FROM rows`);
    fill.run(org.id, admin.id);
    assert.equal((await call(admin, boardPath, 'PATCH', { name: 'Plan actualisé' })).status, 200);
    const count = db.prepare("SELECT count(*) AS count FROM organization_audit WHERE organization_id = ? AND type LIKE 'organization.%'").get(org.id);
    assert.ok(count.count >= 10_000 && count.count <= 10_100);
    assert.equal((await audit(admin, `?cursor=${original.at(-1).id}`)).data.code, 'audit_cursor_changed');
    const first = (await audit(admin, '?limit=1')).data;
    assert.equal(first.events[0].type, 'board.renamed');
    assert.equal((await audit(admin, `?limit=1&cursor=${first.nextCursor}`)).data.events[0].type, 'organization.created');
  } finally {
    db.close();
  }
});

test('who gave which access stays readable, whatever setting is repeated, and giving it in a loop stops', { timeout: 20_000 }, async t => {
  const { database, org, admin, editor, reader, call, path, roster, audit } = await fixture(t);
  const db = new DatabaseSync(database.path);
  t.after(() => db.close());
  const readable = async type => (await audit(admin, `?limit=100&type=${type}`)).data.events.length;
  const invited = await readable('organization.invite.redeemed');
  assert.ok(invited > 0);
  const fill = (type, count, time) => db.prepare(`WITH RECURSIVE rows(n) AS (SELECT 1 UNION ALL SELECT n + 1 FROM rows WHERE n < ?)
    INSERT INTO organization_audit (id, organization_id, type, actor_id, subject_id, created_at)
    SELECT printf('%08d-0000-4000-8000-%012d', ?, n), ?, ?, ?, ?, ? FROM rows`).run(count, count, org.id, type, admin.id, editor.id, time);
  fill('organization.discovery.schedule_enabled', 10_050, '2026-01-01T00:00:00.000Z');
  // Une transmission plus ancienne que tous les partages répétés.
  fill('board.ownership.transferred', 1, '2026-01-01T00:00:00.000Z');
  fill('board.general_access.changed', 10_060, '2026-01-01T00:00:00.000Z');
  assert.equal((await call(admin, `${path}/invites`, 'POST')).status, 201);
  assert.equal(await readable('organization.invite.redeemed'), invited);

  assert.equal(await readable('board.ownership.transferred'), 1);
  fill('space.member.role_changed', 1_010, new Date().toISOString());
  assert.equal((await call(admin, `${path}/invites`, 'POST')).status, 201, 'des retraits ne comptent pas comme des accès donnés');
  const became = db.prepare("UPDATE organization_audit SET previous_role = ?, role = ? WHERE type = 'space.member.role_changed' AND created_at > '2026-06'");
  became.run('editor', 'viewer');
  assert.equal((await call(admin, `${path}/invites`, 'POST')).status, 201, 'des baisses non plus');
  became.run('viewer', 'editor');
  const refused = await call(admin, `${path}/invites`, 'POST');
  assert.deepEqual([refused.status, refused.data.code], [429, 'administration_rate_limited']);
  assert.equal((await call(admin, `${roster}/${reader.id}`, 'PUT', { role: 'commenter' })).status, 429);
  assert.equal((await call(admin, `${roster}/${editor.id}`, 'PUT', { role: 'viewer' })).status, 200, 'réduire non plus');
  assert.equal((await call(admin, `${roster}/${editor.id}`, 'DELETE')).status, 200, 'retirer un accès ne se refuse jamais');
  assert.equal(await readable('organization.invite.redeemed'), invited);
});

test('every action the server records has a label in the administration', () => {
  assert.deepEqual(Object.keys(auditLabels).sort(), [...eventTypes].sort());
});
