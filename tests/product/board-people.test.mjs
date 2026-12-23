import assert from 'node:assert/strict';
import { test } from 'node:test';
import { peopleCsv } from '../../src/people/people-csv.ts';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('only the owner of a board reads who has access, with addresses and the day of a last change', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, outsider] = await Promise.all(['owner', 'editor', 'outsider'].map(name => account(app.url, name)));
  const call = (person, path, method = 'GET', body, pin = person.id) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-MonApp-Account': pin } });
  const { data: { board } } = await call(owner, '/api/boards', 'POST', { name: 'Équipe' });
  const { data: { token } } = await call(owner, `/api/boards/${board.id}/invite`, 'POST', { role: 'editor' });
  assert.equal((await call(editor, '/api/invites/redeem', 'POST', { token })).status, 200);
  const path = `/api/boards/${board.id}/people`;
  const { status, data } = await call(owner, path);
  assert.equal(status, 200);
  assert.deepEqual(data.people.map(({ userId, role, type, active, lastEdit }) => [userId, role, type, active, lastEdit]),
    [[owner.id, 'owner', 'member', true, null], [editor.id, 'editor', 'member', true, null]]);
  assert.ok(data.people.every(({ email }) => email.includes('@')));
  assert.equal((await call(editor, path)).status, 403, 'un éditeur ne lit pas les adresses');
  assert.equal((await call(outsider, path)).status, 404);
  assert.equal((await call(owner, path, 'GET', undefined, editor.id)).status, 403, 'le compte affiché doit être le compte actif');
  assert.equal((await call(owner, `${path}?tout=1`)).status, 404);
  assert.equal((await request(app.url, path)).status, 401);
});

test('a name never becomes a formula in the exported list', () => {
  const csv = peopleCsv([{ userId: 'a', name: '=HYPERLINK("x")', email: '+a@example.test', role: 'viewer', type: 'guest', active: true, lastEdit: '2026-12-23' }]);
  assert.match(csv, /"'=HYPERLINK\(""x""\)";"'\+a@example\.test";"Invité";"Actif";"2026-12-23";"Peut voir"/u);
});
