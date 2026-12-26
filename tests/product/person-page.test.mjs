import assert from 'node:assert/strict';
import { test } from 'node:test';
import { personBoardLimit } from '../../server/board-people.mjs';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('a person’s page only names the boards the reader already opens, and says nothing of a stranger', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const [lea, max, stranger] = await Promise.all(['lea', 'max', 'inconnu'].map(name => account(app.url, name)));
  const call = (person, path, method = 'GET', body, pin = person.id) => request(app.url, path, { cookie: person.cookie, method, body, headers: { 'X-Canevif-Account': pin } });
  const create = async (person, name) => (await call(person, '/api/boards', 'POST', { name })).data.board.id;
  const share = async (owner, board, person, role) => {
    const { data: { token } } = await call(owner, `/api/boards/${board}/invite`, 'POST', { role });
    assert.equal((await call(person, '/api/invites/redeem', 'POST', { token })).status, 200);
  };
  const page = (reader, person) => call(reader, `/api/people/${person.id}`);

  const secret = await create(max, 'Projet confidentiel de Max');
  const unknown = await call(lea, '/api/people/personne-du-tout');
  const hidden = await page(lea, max);
  assert.equal(hidden.status, 404);
  assert.deepEqual(hidden.data, unknown.data, 'un compte sans tableau commun ne se distingue pas d’un compte absent');

  const common = await create(max, 'Commun');
  await share(max, common, lea, 'viewer');
  await share(max, secret, stranger, 'editor');
  const { status, data } = await page(lea, max);
  assert.equal(status, 200);
  assert.deepEqual(data, { person: { id: max.id, name: (await call(max, '/api/auth/profile')).data.name }, boardIds: [common], total: 1 }, 'ni adresse, ni tableau privé, ni nombre des autres');
  assert.equal((await page(lea, stranger)).status, 404, 'partager une connaissance ne suffit pas');

  assert.deepEqual((await page(stranger, stranger)).data.boardIds, [secret], 'chacun lit la sienne');
  assert.equal((await call(lea, `/api/people/${max.id}`, 'GET', undefined, max.id)).status, 403, 'le compte affiché doit être le compte actif');
  assert.equal((await call(lea, `/api/people/${max.id}?tout=1`)).status, 404);
  assert.equal((await call(lea, `/api/people/${max.id}`, 'POST', {})).status, 404);
  assert.equal((await request(app.url, `/api/people/${max.id}`)).status, 401);

  let refused = false;
  for (let index = 0; index < 125; index += 1) refused = (await page(max, max)).status === 429 || refused;
  assert.ok(refused);
  assert.equal((await call(max, `/api/boards/${common}/people`)).status, 200, 'la page Personnes a son propre débit');

  assert.equal((await call(lea, `/api/boards/${common}/membership`, 'DELETE')).status, 200);
  assert.equal((await page(lea, max)).status, 404, 'l’accès perdu ferme la page');

  const other = await create(max, 'Bientôt archivé');
  await share(max, other, lea, 'editor');
  assert.deepEqual((await page(lea, max)).data.boardIds, [other]);
  assert.ok((await call(max, `/api/boards/${other}`, 'DELETE')).status < 300);
  assert.equal((await page(lea, max)).status, 404, 'un tableau archivé ne compte plus');
});

test('the latest boards come first and the page stops at its limit', async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const lea = await account(app.url, 'lea');
  const call = (path, method = 'GET', body) => request(app.url, path, { cookie: lea.cookie, method, body, headers: { 'X-Canevif-Account': lea.id } });
  for (let index = 0; index <= personBoardLimit; index += 1) assert.equal((await call('/api/boards', 'POST', { name: `Tableau ${index}` })).status, 201);
  const { data: { boards } } = await call('/api/boards');
  const { data } = await call(`/api/people/${lea.id}`);
  assert.equal(data.total, personBoardLimit + 1);
  assert.deepEqual(data.boardIds, boards.slice(0, personBoardLimit).map(({ id }) => id));
});
