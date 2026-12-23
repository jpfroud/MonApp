import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { buildOrganizationFixture, fixtureId } from '../../scripts/organization-fixture.mjs';
import { createClient, measureReads, openSessions, startOrganizationServer } from '../../scripts/load-organization.mjs';
import { temporaryDatabase } from './support.mjs';

const size = { accounts: 260, boards: 400, groups: 12, objects: 3 };

test('la base d’essai d’une organisation se rejoue à l’identique et le serveur la lit', async t => {
  const [first, second] = await Promise.all([temporaryDatabase(), temporaryDatabase()]);
  t.after(() => Promise.all([first.close(), second.close()]));
  const now = Date.parse('2026-12-01T08:00:00Z');
  const report = buildOrganizationFixture(first.path, size, { now });
  buildOrganizationFixture(second.path, size, { now });
  assert.throws(() => buildOrganizationFixture(first.path, size), /existe déjà/u);

  const rows = path => {
    const db = new DatabaseSync(path, { readOnly: true });
    try {
      return ['users', 'organization_members', 'private_space_members', 'boards', 'board_members', 'board_objects', 'scim_group_members', 'library_search_documents']
        .map(table => db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all());
    } finally { db.close(); }
  };
  const [left, right] = [rows(first.path), rows(second.path)];
  assert.deepEqual(left, right);
  assert.equal(left[0].length, size.accounts);
  assert.equal(left[4].length, report.boardMembers);

  const [actor] = openSessions(first.path, [1]);
  const server = await startOrganizationServer(first.path);
  const client = createClient(server.url);
  try {
    const { boards } = (await client.call('/api/boards', { actor })).data;
    const expected = left[4].filter(({ user_id }) => user_id === fixtureId('compte', 1)).map(({ board_id }) => board_id);
    assert.deepEqual(boards.map(({ id }) => id).sort(), expected.sort());
    const opened = await client.call(`/api/boards/${boards[0].id}`, { actor });
    assert.equal(opened.data.objects.length, size.objects);
    const found = await client.call('/api/search', { actor, method: 'POST', body: { query: boards[0].name.split(' ').at(-1) } });
    assert.ok(found.data.results.some(({ boardId }) => boardId === boards[0].id));
  } finally {
    client.close();
    await server.close();
  }
  const measured = await measureReads(second.path, { repeats: 1 });
  assert.ok(measured.lectures.length > 20 && measured.lectures.every(({ medianeMs }) => medianeMs > 0));
});
