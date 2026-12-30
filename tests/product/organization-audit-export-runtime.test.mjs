import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('the organization audit download pins the account and exports only filtered audit metadata', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, member, outsider] = await Promise.all([
    account(app.url, 'Propriétaire audit'), account(app.url, 'Membre audit'), account(app.url, 'Extérieur audit'),
  ]);
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body });
  const organization = (await call(owner, '/api/organizations', 'POST', { name: 'Organisation CSV' })).data.organization;
  const org = `/api/organizations/${organization.id}`;
  const invitation = await call(owner, `${org}/invites`, 'POST');
  assert.equal((await call(member, '/api/organization-invites/redeem', 'POST', { token: invitation.data.token })).status, 200);
  const space = (await call(owner, `${org}/spaces`, 'POST', { name: 'Espace de recette' })).data.space;
  const privateTitle = 'Titre privé à exclure';
  const board = (await call(owner, '/api/boards', 'POST', { name: privateTitle, spaceId: space.id })).data.board;
  const created = await call(owner, `${org}/audit?type=board.created`);
  assert.equal(created.status, 200);
  assert.equal(created.data.events.length, 1);
  const [event] = created.data.events;
  const day = event.createdAt.slice(0, 10);
  const filters = new URLSearchParams({ from: day, to: day, actor: owner.id, type: 'board.created', affected: board.id });
  const path = `${org}/audit/export?${filters}`;
  const get = (actor, pinned, address = path) => fetch(`${app.url}${address}`, { headers: {
    ...(actor && { Cookie: actor.cookie }), ...(pinned && { 'X-Canevif-Account': pinned }),
  } });

  assert.equal((await get(null, null)).status, 401);
  for (const pin of [undefined, member.id, `${owner.id}, ${owner.id}`]) {
    const refused = await get(owner, pin);
    assert.equal(refused.status, 403);
    assert.equal((await refused.json()).code, 'audit_account_changed');
  }
  assert.equal((await get(member, member.id)).status, 403);
  assert.equal((await get(outsider, outsider.id)).status, 404);
  assert.equal((await get(owner, owner.id, `${path}&limit=1`)).status, 400);

  async function download() {
    const response = await get(owner, owner.id);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.equal(response.headers.get('content-disposition'), 'attachment; filename="journal-audit.csv"');
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(Number(response.headers.get('content-length')), bytes.length);
    assert.deepEqual([...bytes.subarray(0, 3)], [239, 187, 191]);
    return bytes;
  }

  const bytes = await download();
  const [header, row, end] = bytes.toString('utf8').slice(1).split('\r\n');
  assert.equal(header, 'id,type,actor_id,subject_id,board_id,space_id,previous_role,role,created_at_utc,board_withheld');
  assert.equal(row, [event.id, 'board.created', owner.id, '', board.id, space.id, '', 'owner', event.createdAt, ''].map(value => `"${value}"`).join(','));
  assert.equal(end, '');
  for (const privateValue of [privateTitle, owner.name, owner.email, invitation.data.token]) assert.ok(!bytes.includes(privateValue));

  await app.close();
  app = await startServer(database.path);
  assert.deepEqual(await download(), bytes);
});
