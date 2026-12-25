import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { scimCreateUser } from '../../server/scim-protocol.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

// Inversions du sens de lecture, isolats, contrôles et sauts de ligne : ce qui ferait lire autre chose que le nom écrit.
const misleading = ['\u202e', '\u202a', '\u2066', '\u2069', '\u0000', '\u001b', '\u0085', '\n', '\u2028'].map(mark => `Plan ${mark}final`);
const ordinary = ['مشروع الربيع', 'תוכנית אביב', 'Équipe d’été 🎨 “A/B”', 'علي\u200fم', '家族 👨‍👩‍👧'];

test('names that could be read as something else are refused wherever a name is written', { timeout: 40_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { secureCookies: true });
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Nour');
  const call = (path, method, body) => request(app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id, Origin: app.url } });
  const { data: { organization } } = await call('/api/organizations', 'POST', { name: 'Studio' });
  const { data: { space } } = await call(`/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Salon' });
  const { data: { board } } = await call('/api/boards', 'POST', { name: 'Tableau' });
  let people = 0;
  const register = name => request(app.url, '/api/auth/register', { method: 'POST', body: { name, email: `personne-${people++}@example.test`, password: 'mot-de-passe-de-test' } });
  const writes = {
    inscription: register,
    profil: name => call('/api/auth/profile', 'PATCH', { name }),
    espace: name => call('/api/organizations', 'POST', { name }),
    salon: name => call(`/api/organizations/${organization.id}/spaces`, 'POST', { name }),
    'salon renommé': name => call(`/api/spaces/${space.id}`, 'PATCH', { name }),
    tableau: name => call('/api/boards', 'POST', { name }),
    'tableau renommé': name => call(`/api/boards/${board.id}`, 'PATCH', { name }),
    'tableau importé': name => call('/api/boards/import', 'POST', { name, objects: [] }),
    copie: name => call(`/api/boards/${board.id}/duplicate`, 'POST', { name }),
    version: name => call(`/api/boards/${board.id}/versions`, 'POST', { name }),
  };
  for (const [place, write] of Object.entries(writes)) {
    // Le débit du profil et de l’inscription est limité : quelques noms y suffisent, la règle est la même partout.
    const limited = place === 'inscription' || place === 'profil';
    for (const name of limited ? misleading.slice(0, 4) : misleading) assert.equal((await write(name)).status, 400, `${place} : ${JSON.stringify(name)}`);
    for (const name of ordinary.slice(0, limited ? 2 : 5)) {
      const response = await write(name);
      assert.ok(response.status < 300, `${place} : ${JSON.stringify(name)} ${JSON.stringify(response.data)}`);
    }
  }
  const forged = await request(app.url, '/api/auth/register', { method: 'POST', body: { name: 'Robin', email: 'ro\u202ebin@example.test', password: 'mot-de-passe-de-test' } });
  assert.equal(forged.status, 400);

  // Un nom enregistré avant cette règle reste lisible, et le tableau utilisable.
  const db = new DatabaseSync(database.path);
  db.prepare('UPDATE boards SET name = ? WHERE id = ?').run(misleading[0], board.id);
  db.close();
  assert.equal((await call(`/api/boards/${board.id}?metadata=1`)).data.board.name, misleading[0]);
  assert.equal((await call(`/api/boards/${board.id}`, 'PATCH', { description: 'Toujours modifiable' })).status, 200);
});

test('the directory refuses the same names', () => {
  const user = displayName => scimCreateUser({ schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'], userName: 'personne@example.test', externalId: 'a', displayName, active: true });
  for (const name of misleading) assert.throws(() => user(name), { status: 400 }, JSON.stringify(name));
  for (const name of ordinary) assert.equal(user(name).displayName, name);
});
