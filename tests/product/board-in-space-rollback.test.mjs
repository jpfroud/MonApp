import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { looseBoardLimit } from '../../server/organizations.mjs';
import { missingRelease, publishedReleases, startRelease } from './previous-release.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

const schemaOf = path => {
  const db = new DatabaseSync(path, { readOnly: true });
  try { return db.prepare('SELECT type, name, sql FROM sqlite_schema ORDER BY type, name').all(); } finally { db.close(); }
};

for (const commit of publishedReleases) test(`boards born in a workspace and their people survive a return to ${commit}, then the way back`, { skip: missingRelease(commit), timeout: 60_000 }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path);
  t.after(async () => { await app?.close(); await database.close(); });
  const [owner, member, reader] = await Promise.all(['owner', 'member', 'reader'].map(name => account(app.url, name)));
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-MonApp-Account': person.id } });
  const ok = async (status, ...args) => { const reply = await call(...args); assert.equal(reply.status, status, `${args[2] ?? 'GET'} ${args[1]} ${JSON.stringify(reply.data)}`); return reply.data; };
  const { organization } = await ok(201, owner, '/api/organizations', 'POST', { name: 'Atelier' });
  for (const person of [member, reader]) {
    const { token } = await ok(201, owner, `/api/organizations/${organization.id}/invites`, 'POST', {});
    await ok(200, person, '/api/organization-invites/redeem', 'POST', { token });
  }
  const { space } = await ok(201, owner, `/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Projets' });
  const make = async index => (await ok(201, member, '/api/boards', 'POST', { name: `Note ${index}`, organizationId: organization.id })).board;
  const boards = [];
  for (let index = 0; index < looseBoardLimit; index += 1) boards.push(await make(index));
  const [first, second, third] = boards;
  await ok(200, member, `/api/boards/${first.id}/share`, 'POST', { email: reader.email, role: 'viewer' });
  const listed = async person => (await ok(200, person, '/api/boards')).boards.map(({ id, organizationId, spaceId, role }) => [id, organizationId, spaceId, role]).sort();
  const before = [await listed(owner), await listed(member), await listed(reader)];
  assert.equal(before[1].length, looseBoardLimit);
  const schema = schemaOf(database.path);
  await app.close();

  // La version précédente les ouvre avec les mêmes droits, les partage, les range et les copie.
  app = await startRelease(commit, database.path);
  assert.deepEqual([await listed(owner), await listed(member), await listed(reader)], before);
  await ok(404, owner, `/api/boards/${first.id}`);
  await ok(200, reader, `/api/boards/${first.id}`);
  await ok(404, member, `/api/boards/${first.id}/people`);
  assert.equal((await ok(200, member, '/api/organizations')).boardsInSpace, undefined, 'la page range alors un tableau comme avant');
  const { board: copy } = await ok(201, member, `/api/boards/${second.id}/duplicate`, 'POST', {});
  await ok(200, member, `/api/boards/${second.id}/share`, 'POST', { email: reader.email, role: 'editor' });
  await ok(200, member, `/api/boards/${first.id}/share?email=${encodeURIComponent(reader.email)}`, 'DELETE');
  await ok(200, member, `/api/boards/${third.id}/archive`, 'POST');
  await ok(200, member, `/api/boards/${third.id}/restore`, 'POST', {});
  assert.deepEqual(schemaOf(database.path), schema);
  await app.close();

  // De retour, rien n’est perdu ; un nombre dépassé sous l’ancienne version se garde et ne grandit plus.
  app = await startServer(database.path);
  assert.deepEqual(schemaOf(database.path), schema);
  const after = await listed(member);
  assert.equal(after.length, looseBoardLimit + 1);
  assert.deepEqual(after.find(([id]) => id === copy.id)?.slice(1), [organization.id, undefined, 'owner']);
  assert.equal((await call(member, '/api/boards', 'POST', { name: 'De trop', organizationId: organization.id })).data.code, 'organization_limit');
  await ok(404, reader, `/api/boards/${first.id}`);
  assert.deepEqual((await ok(200, member, `/api/boards/${second.id}/people`)).people.map(({ userId, role }) => [userId, role]), [[member.id, 'owner'], [reader.id, 'editor']]);
  await ok(201, owner, '/api/boards', 'POST', { name: 'Dans le salon', spaceId: space.id });
});
