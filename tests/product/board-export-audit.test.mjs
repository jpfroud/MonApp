import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { account, request, startServer, temporaryDatabase } from './support.mjs';

test('un fichier téléchargé laisse une ligne par personne, tableau et jour, seul ou dans un lot', { timeout: 20_000 }, async t => {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null });
  t.after(async () => { try { await app.close(); } finally { await database.close(); } });
  const [owner, member, outsider] = await Promise.all(['Lou Journal', 'Iris Journal', 'Noa Journal'].map(name => account(app.url, name)));
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
  const organization = (await call(owner, '/api/organizations', 'POST', { name: 'Espace du journal' })).data.organization;
  const org = `/api/organizations/${organization.id}`;
  const invitation = await call(owner, `${org}/invites`, 'POST');
  assert.equal((await call(member, '/api/organization-invites/redeem', 'POST', { token: invitation.data.token })).status, 200);
  const board = async name => (await call(owner, '/api/boards', 'POST', { name, organizationId: organization.id })).data.board;
  const [first, second] = [await board('Premier'), await board('Second')];
  const personal = (await call(owner, '/api/boards', 'POST', { name: 'Sans espace' })).data.board;
  assert.equal((await call(owner, `/api/boards/${first.id}/share`, 'POST', { email: member.email, role: 'editor' })).status, 200);
  const exported = async () => (await call(owner, `${org}/audit?type=board.exported`)).data.events.map(event => [event.actorId, event.boardId]);
  const one = (actor, { id }) => call(actor, `/api/boards/${id}/native-archive`);
  const batch = (actor, boards) => fetch(`${app.url}/api/boards/native-archive-batch`, { method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: actor.cookie, 'X-Canevif-Account': actor.id },
    body: JSON.stringify({ boardIds: boards.map(({ id }) => id) }) }).then(async response => { await response.arrayBuffer(); return response.status; });

  // Un refus n’est pas un téléchargement.
  assert.equal((await one(outsider, first)).status, 404);
  assert.notEqual(await batch(member, [first, second]), 200);
  assert.deepEqual(await exported(), []);

  assert.equal((await one(owner, first)).status, 200);
  assert.equal((await one(owner, first)).status, 200);
  assert.deepEqual(await exported(), [[owner.id, first.id]]);

  assert.equal(await batch(owner, [first, second]), 200);
  assert.equal(await batch(owner, [second, first]), 200);
  assert.deepEqual(await exported(), [[owner.id, second.id], [owner.id, first.id]]);

  assert.equal((await one(member, first)).status, 200);
  assert.deepEqual(await exported(), [[member.id, first.id], [owner.id, second.id], [owner.id, first.id]]);
  // Le PowerPoint modifiable sort aussi le contenu : même ligne, et rien pour un refus.
  const slides = actor => call(actor, `/api/boards/${second.id}/presentation-sequence/editable-export`);
  assert.equal((await slides(member)).status, 404);
  assert.equal((await exported()).length, 3);
  assert.equal((await call(owner, `/api/boards/${second.id}/share`, 'POST', { email: member.email, role: 'viewer' })).status, 200);
  assert.equal((await slides(member)).status, 200);
  assert.deepEqual((await exported())[0], [member.id, second.id]);
  // Un journal impossible à écrire retient le fichier, et la page dit quoi faire.
  const third = await board('Troisième');
  const locked = new DatabaseSync(database.path);
  try {
    locked.exec("CREATE TRIGGER refus BEFORE INSERT ON organization_audit WHEN NEW.type = 'board.exported' BEGIN SELECT RAISE(ABORT, 'refus d’essai'); END");
    const { status, data } = await one(owner, third);
    assert.deepEqual([status, data.code], [503, 'export_unrecorded']);
    assert.match(data.message, /Réessayez/u);
    locked.exec('DROP TRIGGER refus');
  } finally { locked.close(); }
  assert.equal((await one(owner, third)).status, 200);
  // Un tableau sans espace n’a pas de journal : son téléchargement reste possible.
  assert.equal((await one(owner, personal)).status, 200);
  // Le journal reste à ceux qui administrent l’espace.
  assert.equal((await call(member, `${org}/audit?type=board.exported`)).status, 403);
});
