import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { peopleCsv } from '../../src/people/people-csv.ts';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('only the owner of a board reads who has access, with addresses and the day of a last change', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor, outsider] = await Promise.all(['owner', 'editor', 'outsider'].map(name => account(app.url, name)));
  const call = (person, path, method = 'GET', body, pin = person.id) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': pin } });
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

test('a note published without its author never dates that person, one published with its author does', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, author] = await Promise.all(['owner', 'author'].map(name => account(app.url, name)));
  const call = (person, path, method = 'GET', body) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': person.id } });
  const { data: { board } } = await call(owner, '/api/boards', 'POST', { name: 'Rétrospective' });
  const { data: { token } } = await call(owner, `/api/boards/${board.id}/invite`, 'POST', { role: 'editor' });
  assert.equal((await call(author, '/api/invites/redeem', 'POST', { token })).status, 200);
  const publish = async anonymous => {
    const workshop = (person, body) => call(person, `/api/boards/${board.id}/private-workshop`, 'POST', body);
    const { data: { round } } = await workshop(owner, { action: 'start', anonymous, allowOthersToClose: false });
    assert.equal((await workshop(author, { action: 'save-note', roundId: round.id, noteId: randomUUID(), text: 'Une idée', x: 0, y: 0 })).status, 200);
    assert.equal((await workshop(owner, { action: 'close', roundId: round.id })).status, 200);
    return (await call(owner, `/api/boards/${board.id}/people`)).data.people.find(({ userId }) => userId === author.id).lastEdit;
  };
  assert.equal(await publish(true), null, 'la seule personne datée serait celle qui a écrit');
  assert.match(await publish(false), /^\d{4}-\d{2}-\d{2}$/u);
  const kept = await publish(true);
  assert.match(kept, /^\d{4}-\d{2}-\d{2}$/u, 'une publication sans auteur n’efface pas la date connue');
});

test('a page opened under another account removes nobody', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, editor] = await Promise.all(['owner', 'editor'].map(name => account(app.url, name)));
  const { data: { board } } = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Équipe' } });
  const share = `/api/boards/${board.id}/share`;
  assert.equal((await request(app.url, share, { cookie: owner.cookie, method: 'POST', body: { email: editor.email, role: 'editor' } })).status, 200);
  const remove = headers => request(app.url, `${share}?email=${encodeURIComponent(editor.email)}`, { cookie: owner.cookie, method: 'DELETE', headers });
  assert.equal((await remove({ 'X-Canevif-Account': editor.id })).status, 403);
  assert.equal((await request(app.url, `/api/boards/${board.id}`, { cookie: editor.cookie })).status, 200);
  assert.equal((await remove({ 'X-Canevif-Account': owner.id })).status, 200);
  assert.equal((await request(app.url, `/api/boards/${board.id}`, { cookie: editor.cookie })).status, 404);
});

test('a name never becomes a formula in the exported list', () => {
  const csv = peopleCsv([{ userId: 'a', name: '=HYPERLINK("x")', email: '+a@example.test', role: 'viewer', type: 'guest', active: true, lastEdit: '2026-12-23' }]);
  assert.match(csv, /"'=HYPERLINK\(""x""\)";"'\+a@example\.test";"Invité";"Actif";"2026-12-23";"Peut voir"/u);
  for (const sign of '＝＋－＠') assert.ok(peopleCsv([{ userId: 'a', name: `${sign}1`, email: 'a@example.test', role: 'viewer', type: 'guest', active: true, lastEdit: null }])
    .includes(`"'${sign}1"`), 'un signe pleine chasse compte aussi');
});
