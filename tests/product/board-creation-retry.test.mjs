/** Une réponse perdue ne double ni un tableau, ni ce qu’un compteur de débit retient. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openScratchDatabase, runTransaction } from '../../server/database.mjs';
import { createMutationRate } from '../../server/mutation-rate.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('la même demande de création rend le tableau déjà créé, à la même personne seulement', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [owner, other] = await Promise.all(['Nour', 'Luc'].map(name => account(app.url, name)));
  const create = (person, body) => request(app.url, '/api/boards', { cookie: person.cookie, method: 'POST', body });
  const list = async person => (await request(app.url, '/api/boards', { cookie: person.cookie })).data.boards;
  const requestId = randomUUID();
  const [first, again] = await Promise.all([create(owner, { name: 'Atelier', requestId }), create(owner, { name: 'Atelier', requestId })]);
  assert.deepEqual([first.status, again.status, again.data.board.id], [201, 201, first.data.board.id]);
  assert.equal((await list(owner)).length, 1);
  assert.equal((await create(owner, { name: 'Autre nom', requestId })).status, 409, 'un identifiant ne désigne qu’une demande');
  const theirs = await create(other, { name: 'Atelier', requestId });
  assert.equal(theirs.status, 201);
  assert.notEqual(theirs.data.board.id, first.data.board.id, 'l’identifiant d’une autre personne n’ouvre rien');
  assert.equal((await create(owner, { name: 'Atelier' })).status, 201, 'une page d’avant, sans identifiant, crée toujours');
  assert.equal((await create(owner, { name: 'Atelier', requestId: 'pas un identifiant valide !' })).status, 400);
  assert.equal((await list(owner)).length, 2);
});

test('un travail rejoué par la base ne débite qu’une fois, un travail refusé reste compté', () => {
  const db = openScratchDatabase();
  const rate = createMutationRate({ db, limit: 3, window: 60_000, maxUsers: 10, message: 'Trop.' });
  // Une base distante rejoue le travail entier quand une instruction groupée est refusée.
  const replaying = { transact: (work, mode, plain) => { try { work(); } catch { /* rejoué */ } return plain(); }, exec() {}, get isTransaction() { return true; } };
  const remote = createMutationRate({ db: replaying, limit: 3, window: 60_000, maxUsers: 10, message: 'Trop.' });
  for (let turn = 0; turn < 3; turn++) runTransaction(replaying, () => remote('a'));
  assert.throws(() => runTransaction(replaying, () => remote('a')), { code: 'rate_limited' });
  for (let turn = 0; turn < 3; turn++) assert.throws(() => runTransaction(db, () => { rate('b'); throw new Error('refus'); }), /refus/u);
  assert.throws(() => runTransaction(db, () => rate('b')), { code: 'rate_limited' });
  db.close();
});
