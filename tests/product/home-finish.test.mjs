import assert from 'node:assert/strict';
import { test } from 'node:test';
import { archiveQuery } from '../../server/board-archive.mjs';
import { boardOwners, organizeLibraryBoards } from '../../src/board-library-results.ts';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t, options) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true, ...options });
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, member, outsider] = await Promise.all(['Nour', 'Camille', 'Robin'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body, headers: { 'X-Canevif-Account': user.id, Origin: app.url } });
  async function ok(user, path, method, body, status = 200) {
    const response = await call(user, path, method, body);
    assert.equal(response.status, status, `${method} ${path}: ${JSON.stringify(response.data)}`);
    return response.data;
  }
  const { organization } = await ok(owner, '/api/organizations', 'POST', { name: 'Studio' }, 201);
  const path = `/api/organizations/${organization.id}`;
  const room = async name => {
    const { space } = await ok(owner, `${path}/spaces`, 'POST', { name }, 201);
    for (const user of [owner, member]) await ok(owner, `/api/spaces/${space.id}/members/${user.id}`, 'PUT', { role: 'editor' });
    return space;
  };
  const { token } = await ok(owner, `${path}/invites`, 'POST', undefined, 201);
  await ok(member, '/api/organization-invites/redeem', 'POST', { token });
  const board = async (user, name, place = {}) => (await ok(user, '/api/boards', 'POST', { name, ...place }, 201)).board;
  return { owner, member, outsider, organization, path, call, ok, room, board };
}

test('only the administration of a space renames it, and every member reads the new name', { timeout: 20_000 }, async t => {
  const { owner, member, outsider, organization, path, call, ok } = await fixture(t);
  for (const [user, status] of [[member, 403], [outsider, 404]]) assert.equal((await call(user, `${path}/name`, 'PUT', { name: 'Pris' })).status, status);
  for (const name of ['', '   ', 'n'.repeat(121), 7, undefined]) assert.equal((await call(owner, `${path}/name`, 'PUT', { name })).status, 400);
  assert.deepEqual(await ok(owner, `${path}/name`, 'PUT', { name: ' Studio du Nord ' }), { organization: { id: organization.id, name: 'Studio du Nord', role: 'owner' } });
  await ok(owner, `${path}/name`, 'PUT', { name: 'Studio du Nord' });
  assert.equal((await ok(member, '/api/organizations')).organizations[0].name, 'Studio du Nord');
  const { events } = await ok(owner, `${path}/audit`);
  assert.equal(events.filter(({ type }) => type === 'organization.renamed').length, 1);
});

test('a room lists the archives of the account that asks, and nobody else’s', { timeout: 20_000 }, async t => {
  const { owner, member, ok, call, room, board } = await fixture(t);
  const [first, second] = [await room('Design'), await room('Produit')];
  const mine = [];
  for (const name of ['Un', 'Deux', 'Trois']) mine.push(await board(owner, name, { spaceId: first.id }));
  const others = [await board(owner, 'Ailleurs', { spaceId: second.id }), await board(owner, 'Personnel')];
  const theirs = await board(member, 'À Camille', { spaceId: first.id });
  for (const { id } of [...mine, ...others]) await ok(owner, `/api/boards/${id}/archive`, 'POST', {});
  await ok(member, `/api/boards/${theirs.id}/archive`, 'POST', {});
  const list = async (user, query) => (await ok(user, `/api/boards/archived?${query}`));
  const names = page => page.boards.map(({ name }) => name).sort();
  assert.deepEqual(names(await list(owner, `room=${first.id}`)), ['Deux', 'Trois', 'Un']);
  assert.deepEqual(names(await list(member, `room=${first.id}`)), ['À Camille']);
  assert.equal((await list(owner, 'limit=50')).boards.length, 5);
  const page = await list(owner, `room=${first.id}&limit=2`);
  const next = await list(owner, `room=${first.id}&limit=2&cursor=${page.nextCursor}`);
  assert.deepEqual([...names(page), ...names(next)].sort(), ['Deux', 'Trois', 'Un']);
  assert.equal(next.nextCursor, null);
  assert.equal((await call(owner, '/api/boards/archived?room=')).status, 400);
  assert.deepEqual(archiveQuery(new URLSearchParams()), { limit: 20, cursor: null });
});

test('content search narrows to a space or an owner without opening anything more', { timeout: 20_000 }, async t => {
  const { owner, member, outsider, organization, ok, call, room, board } = await fixture(t);
  const design = await room('Design');
  await board(owner, 'Budget équipe', { spaceId: design.id });
  await board(member, 'Budget de Camille', { spaceId: design.id });
  await board(owner, 'Budget personnel');
  await board(outsider, 'Budget de Robin');
  const search = async (user, filter) => (await ok(user, '/api/search', 'POST', { query: 'budget', ...filter })).results.map(({ boardName }) => boardName).sort();
  assert.deepEqual(await search(owner), ['Budget de Camille', 'Budget personnel', 'Budget équipe']);
  assert.deepEqual(await search(owner, { space: organization.id }), ['Budget de Camille', 'Budget équipe']);
  assert.deepEqual(await search(owner, { space: '' }), ['Budget personnel']);
  assert.deepEqual(await search(owner, { space: organization.id, owner: member.id }), ['Budget de Camille']);
  assert.deepEqual(await search(owner, { except: owner.id }), ['Budget de Camille']);
  assert.deepEqual(await search(owner, { owner: outsider.id }), []);
  assert.deepEqual(await search(outsider, { space: organization.id }), []);
  for (const filter of [{ space: 7 }, { owner: '' }, { except: ['x'] }]) assert.equal((await call(owner, '/api/search', 'POST', { query: 'budget', ...filter })).status, 400);
  const { boards } = await ok(owner, '/api/boards');
  assert.deepEqual(boardOwners(boards, owner.id), [{ id: member.id, name: 'Camille' }]);
  assert.deepEqual(organizeLibraryBoards(boards, { accountId: owner.id, ownership: `person:${member.id}`, sort: 'name' }).map(({ name }) => name), ['Budget de Camille']);
});

test('asking whether general access covers an account answers as joining would, and joins nothing', { timeout: 20_000 }, async t => {
  const { owner, outsider, call, ok, board } = await fixture(t, { generalAccessAccounts: true });
  const { id } = await board(owner, 'Ouvert');
  const ask = async (user, target) => { const { status, data } = await call(user, `/api/boards/${target}/general-access?covered=1`); return [status, data]; };
  const missing = await ask(outsider, '00000000-0000-4000-8000-000000000000');
  assert.equal(missing[0], 404);
  assert.deepEqual(await ask(outsider, id), missing);
  await ok(owner, `/api/boards/${id}/general-access`, 'PUT', { audience: 'accounts', role: 'viewer' });
  assert.deepEqual(await ask(outsider, id), [200, { covered: true }]);
  assert.equal((await call(outsider, `/api/boards/${id}`)).status, 404);
  assert.equal((await ok(owner, `/api/boards/${id}`)).members.length, 1);
});
