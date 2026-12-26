import assert from 'node:assert/strict';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const code = ({ status, data }) => `${status} ${data?.code ?? ''}`.trim();
const masked = ({ email }) => `${email[0]}…${email.slice(email.lastIndexOf('@'))}`;

async function workspace(t) {
  const database = await temporaryDatabase();
  let app;
  t.after(async () => { await app?.close(); await database.close(); });
  app = await startServer(database.path);
  const people = Object.fromEntries(await Promise.all(['owner', 'member', 'lea', 'outsider'].map(async name => [name, await account(app.url, name)])));
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
  const ok = async (...args) => { const answer = await call(...args); assert.ok(answer.status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${code(answer)}`); return answer.data; };
  const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
  for (const name of ['member', 'lea']) {
    const { token } = await ok(people.owner, `/api/organizations/${organization.id}/invites`, 'POST', {});
    await ok(people[name], '/api/organization-invites/redeem', 'POST', { token });
  }
  const board = async (person, more) => `/api/boards/${(await ok(person, '/api/boards', 'POST', { name: 'Le sien', ...more })).board.id}`;
  return { ...people, app, call, ok, organization, board };
}

test('adding a colleague to one’s board never hands over their address, on any route', async t => {
  const f = await workspace(t);
  const at = await f.board(f.member, { organizationId: f.organization.id });
  const added = await f.ok(f.member, `${at}/share/members`, 'POST', { userId: f.lea.id, role: 'viewer' });
  assert.equal(added.members.find(({ userId }) => userId === f.lea.id).email, masked(f.lea));
  assert.equal(added.members.find(({ userId }) => userId === f.member.id).email, f.member.email, 'la sienne reste entière');

  await f.ok(f.lea, `${at}/access-requests`, 'POST', { role: 'editor' });
  const live = connectBoard(f.app.url, at.split('/').at(-1), f.member.cookie);
  t.after(() => live.close());
  await live.open;
  const answers = [await live.next(({ type }) => type === 'snapshot'), await f.ok(f.member, at), await f.ok(f.member, `${at}/people`),
    await f.ok(f.member, `${at}/access-requests`), await f.ok(f.member, '/api/notifications'),
    await f.ok(f.member, `${at}/ownership`, 'POST', { userId: f.member.id }),
    await f.ok(f.member, `${at}/share`, 'PATCH', { userId: f.lea.id, role: 'editor', expectedRole: 'viewer' }),
    await f.ok(f.member, `${at}/facilitators/${f.lea.id}`, 'PUT', { facilitator: true }), await live.next(({ type }) => type === 'members')];
  answers.forEach((answer, index) => {
    const text = JSON.stringify(answer);
    assert.ok(text.includes(f.lea.id) || text.includes(masked(f.lea)), `la réponse ${index} nomme bien cette personne`);
    assert.ok(!text.includes(f.lea.email), `la réponse ${index} donne l’adresse`);
  });

  // Une adresse exacte retrouve aussi une personne déjà présente : l’ajout répond qu’elle l’est, sans préparer de lien.
  const { people } = await f.ok(f.member, `${at}/share/candidates`, 'POST', { query: f.lea.email });
  assert.deepEqual(people.map(({ userId }) => userId), [f.lea.id]);
  assert.equal((await f.ok(f.member, `${at}/share/members`, 'POST', { userId: f.lea.id, role: 'viewer' })).already, true);
  assert.deepEqual((await f.ok(f.member, `${at}/share/candidates`, 'POST', { query: 'lea' })).people, []);

  assert.equal((await f.call(f.member, `${at}/share?email=${encodeURIComponent(masked(f.lea))}`, 'DELETE')).status, 400, 'une page d’avant ne croit pas avoir retiré quelqu’un');
  assert.equal((await f.call(f.member, `${at}/share?email=${f.lea.email}&member=${f.lea.id}`, 'DELETE')).status, 400);
  assert.equal((await f.call(f.lea, `${at}/share?member=${f.member.id}`, 'DELETE')).status, 403);
  const { members } = await f.ok(f.member, `${at}/share?member=${f.lea.id}`, 'DELETE');
  assert.deepEqual(members.map(({ userId }) => userId), [f.member.id]);
  assert.equal((await f.call(f.lea, at)).status, 404);
});

test('who runs the space, and the owner of a personal board, still read addresses', async t => {
  const f = await workspace(t);
  const inSpace = await f.board(f.owner, { organizationId: f.organization.id });
  const { members } = await f.ok(f.owner, `${inSpace}/share/members`, 'POST', { userId: f.lea.id, role: 'viewer' });
  assert.equal(members.find(({ userId }) => userId === f.lea.id).email, f.lea.email);
  const personal = await f.board(f.member);
  const { members: own } = await f.ok(f.member, `${personal}/share`, 'POST', { email: f.outsider.email, role: 'viewer' });
  assert.equal(own.find(({ userId }) => userId === f.outsider.id).email, f.outsider.email);
});
