import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { contentLibraryBodyLimit, contentLibraryLimits } from '../../server/content-library.mjs';
import { organizationSsoPolicySchema } from '../../server/organization-sso-policy.mjs';
import { organizationSsoProfileFingerprint, organizationSsoSubjectFingerprint } from '../../server/organization-sso-proof.mjs';
import { scenePlacementInput } from '../../server/scene-placement.mjs';
import { createStore } from '../../server/store.mjs';
import { isTableExtra, writeTableExtras } from '../../server/table-extras.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { copyBase } from '../support/copies.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const path = '/api/content-library';
const note = (text = 'Idée', more = {}) => ({ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 160, text, fill: '#fff2a8', ...more });

async function launch(t, options) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path, options);
  t.after(async () => { await app.close(); await database.close(); });
  return { url: app.url, database };
}
const call = (app, user, method = 'GET', id, body, headers = { 'X-Canevif-Account': user?.id }) =>
  request(app.url, id ? `${path}/${id}` : path, { cookie: user?.cookie, method, body, headers });
async function board(app, user, body = {}) {
  const { status, data } = await request(app.url, '/api/boards', { cookie: user.cookie, method: 'POST', body: { name: 'Atelier', ...body } });
  assert.equal(status, 201);
  return data.board.id;
}
const share = async (app, owner, boardId, user, role) => assert.equal((await request(app.url, `/api/boards/${boardId}/share`, {
  cookie: owner.cookie, method: 'POST', body: { email: user.email, role } })).status, 200);
async function save(app, user, boardId, objects, { id = randomUUID(), name = 'Mon contenu', ...scene } = {}) {
  return { ...await call(app, user, 'PUT', id, { name, boardId, scene: { objects, ...scene } }), id };
}
function sql(app, work) {
  const db = new DatabaseSync(app.database.path);
  try { return work(db); }
  finally { db.close(); }
}
/** Toutes les lignes de la base, table par table : ce qui reste ou change après un geste. */
const everyRow = app => sql(app, db => Object.fromEntries(
  db.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
    .map(({ name }) => [name, db.prepare(`SELECT * FROM "${name}"`).all().map(row => JSON.stringify(row)).sort()])));
function denied(response, status, code) {
  assert.equal(response.status, status, JSON.stringify(response.data));
  if (code) assert.equal(response.data.code, code);
  assert.equal(response.data.item, undefined);
  assert.equal(response.data.scene, undefined);
}

test('un contenu enregistré se lit, se renomme et se retire, du plus récent au plus ancien', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const source = await board(app, owner);
  assert.deepEqual((await call(app, owner)).data, { items: [] });

  const saved = await save(app, owner, source, [note('Persona')], { name: '  Fiche \n persona ' });
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  assert.equal(saved.data.item.name, 'Fiche persona');
  sql(app, db => db.prepare("UPDATE boards SET created_at = '2026-01-01T00:00:00.000Z' WHERE id LIKE 'content:%'").run());
  const second = await save(app, owner, source, [note('A'), note('B', { x: 200 })], { name: 'Deux notes' });
  const { items } = (await call(app, owner)).data;
  assert.deepEqual(items.map(({ id, name, objects }) => [id, name, objects]), [[second.id, 'Deux notes', 2], [saved.id, 'Fiche persona', 1]]);
  assert.ok(items.every(({ bytes, createdAt }) => bytes > 50 && !Number.isNaN(Date.parse(createdAt))));

  const read = await call(app, owner, 'GET', saved.id);
  assert.equal(read.status, 200);
  assert.deepEqual(read.data.item, items[1]);
  assert.equal(read.data.scene.version, 1);
  assert.equal(read.data.scene.objects[0].text, 'Persona');

  const renamed = await call(app, owner, 'PATCH', saved.id, { name: 'Persona client' });
  assert.equal(renamed.data.item.name, 'Persona client');
  assert.deepEqual((await call(app, owner)).data.items.map(({ name }) => name), ['Deux notes', 'Persona client']);

  assert.deepEqual((await call(app, owner, 'DELETE', saved.id)).data, { removed: true });
  denied(await call(app, owner, 'DELETE', saved.id), 404, 'library_item_not_found');
  denied(await call(app, owner, 'GET', saved.id), 404, 'library_item_not_found');
  denied(await call(app, owner, 'PATCH', saved.id, { name: 'Revenu' }), 404, 'library_item_not_found');
  assert.deepEqual((await call(app, owner)).data.items.map(({ id }) => id), [second.id]);
});

test('la liste donne la place que prendra chaque contenu, formes tournées comprises', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const source = await board(app, owner);
  const objects = [note('Debout', { w: 200, h: 100, rotation: 90, rotationActive: true }), note('À côté', { x: 300, w: 100, h: 50 })];
  const { data: { item }, id } = await save(app, owner, source, objects);
  assert.deepEqual([item.w, item.h].map(Math.round), [350, 200]);
  assert.deepEqual((await call(app, owner)).data.items, [item]);
  assert.deepEqual((await call(app, owner, 'GET', id)).data.item, item);
  // Enregistré avant que cette place soit gardée, un contenu se pose quand même.
  sql(app, db => db.prepare("UPDATE board_objects SET payload = json_remove(payload, '$.w', '$.h') WHERE id = 'about'").run());
  assert.deepEqual((await call(app, owner)).data.items, [{ ...item, w: 240, h: 240 }]);
});

test('retirer un contenu ne laisse aucune ligne dans la base', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const source = await board(app, owner);
  const kept = await save(app, owner, source, [note('Gardé')]);
  const before = everyRow(app);
  const saved = await save(app, owner, source, [note('Retiré', { x: 12 }), note('Aussi')]);
  assert.equal(saved.status, 201);
  const during = everyRow(app);
  // Enregistrer n’écrit que le contenu : ni recherche, ni historique, ni activité.
  assert.deepEqual(Object.keys(during).filter(name => during[name].length !== before[name].length), ['board_objects', 'boards']);
  assert.equal((await call(app, owner, 'PATCH', saved.id, { name: 'Renommé' })).status, 200);
  assert.equal((await call(app, owner, 'DELETE', saved.id)).status, 200);
  assert.deepEqual(everyRow(app), before);
  assert.deepEqual((await call(app, owner)).data.items.map(({ id }) => id), [kept.id]);
});

test('le contenu d’un autre compte ne se lit, ne se renomme, ne se retire ni ne s’ouvre', async t => {
  const app = await launch(t);
  const [owner, other] = await Promise.all([account(app.url, 'Camille'), account(app.url, 'Robin')]);
  const source = await board(app, owner);
  await share(app, owner, source, other, 'editor');
  const saved = await save(app, owner, source, [note('Confidentiel')], { name: 'Confidentiel' });
  const before = everyRow(app);
  assert.deepEqual((await call(app, other)).data, { items: [] });
  for (const id of [saved.id, `${owner.id}:${saved.id}`, `content:${owner.id}:${saved.id}`]) {
    const target = encodeURIComponent(id);
    for (const [method, body] of [['GET'], ['PATCH', { name: 'Pris' }], ['DELETE']]) {
      const response = await call(app, other, method, target, body);
      assert.ok([400, 404].includes(response.status), `${method} ${id}`);
      assert.doesNotMatch(JSON.stringify(response.data), /Confidentiel/u);
    }
  }
  assert.deepEqual(everyRow(app), before);
  // Le même identifiant chez un autre compte désigne un autre contenu, sans toucher ni révéler le premier.
  const homonym = await save(app, other, source, [note('À Robin')], { id: saved.id, name: 'À Robin' });
  assert.equal(homonym.status, 201);
  assert.equal((await call(app, owner, 'GET', saved.id)).data.item.name, 'Confidentiel');
  assert.equal((await call(app, other, 'DELETE', saved.id)).status, 200);
  assert.equal((await call(app, owner, 'GET', saved.id)).data.scene.objects[0].text, 'Confidentiel');
});

test('un contenu n’est jamais un tableau, et un tableau n’est jamais un contenu', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const source = await board(app, owner);
  const boardsBefore = (await request(app.url, '/api/boards', { cookie: owner.cookie })).data;
  const saved = await save(app, owner, source, [note('Introuvable par la recherche')], { name: 'Introuvable par la recherche' });
  assert.deepEqual((await request(app.url, '/api/boards', { cookie: owner.cookie })).data, boardsBefore);
  const archived = await request(app.url, '/api/boards/archived', { cookie: owner.cookie });
  assert.deepEqual([archived.status, archived.data.boards], [200, []]);
  const search = await request(app.url, '/api/search', { cookie: owner.cookie, method: 'POST', body: { query: 'Introuvable' } });
  assert.deepEqual([search.status, search.data.results], [200, []]);
  const before = everyRow(app);
  const open = (id, method, suffix, body) => request(app.url, `/api/boards/${encodeURIComponent(id)}${suffix}`, {
    cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id } });
  for (const id of [saved.id, `content:${owner.id}:${saved.id}`]) {
    for (const [method, suffix, body] of [['GET', ''], ['PATCH', '', { name: 'Ouvert' }], ['DELETE', ''], ['POST', '/archive', {}], ['POST', '/restore', {}],
      ['POST', '/duplicate', {}], ['GET', '/native-archive'], ['POST', '/share', { email: owner.email, role: 'viewer' }], ['GET', '/versions'], ['GET', '/history'], ['GET', '/preview']]) {
      const response = await open(id, method, suffix, body);
      assert.ok([400, 404].includes(response.status), `${method} ${suffix}: ${response.status}`);
      assert.doesNotMatch(JSON.stringify(response.data ?? null), /Introuvable/u);
    }
    const live = connectBoard(app.url, encodeURIComponent(id), owner.cookie);
    await assert.rejects(live.open);
  }
  for (const suffix of ['', '/native-archive', '/versions', '/history', '/preview']) assert.equal((await open(source, 'GET', suffix)).status, 200, suffix);
  // L’identifiant d’un vrai tableau ne désigne rien dans la bibliothèque, et le tableau reste entier.
  for (const [method, body] of [['GET'], ['PATCH', { name: 'Détourné' }], ['DELETE']]) denied(await call(app, owner, method, source, body), 404, 'library_item_not_found');
  assert.deepEqual(everyRow(app), before);
  const homonym = await save(app, owner, source, [note('Même identifiant')], { id: source });
  assert.equal(homonym.status, 201);
  assert.equal((await request(app.url, `/api/boards/${source}`, { cookie: owner.cookie })).data.board.name, 'Atelier');
  assert.equal((await call(app, owner, 'DELETE', source)).status, 200);
  assert.equal((await request(app.url, `/api/boards/${source}`, { cookie: owner.cookie })).status, 200);
});

test('sans compte, avec un autre compte annoncé, déconnecté ou suspendu, la bibliothèque reste fermée', async t => {
  const app = await launch(t);
  const [owner, other] = await Promise.all([account(app.url, 'Camille'), account(app.url, 'Robin')]);
  const source = await board(app, owner);
  const saved = await save(app, owner, source, [note()]);
  const attempts = [['GET'], ['GET', saved.id], ['PUT', randomUUID(), { name: 'Refusé', boardId: source, scene: { objects: [note()] } }],
    ['PATCH', saved.id, { name: 'Refusé' }], ['DELETE', saved.id]];
  const before = everyRow(app);
  for (const [method, id, body] of attempts) {
    denied(await call(app, undefined, method, id, body), 401);
    denied(await call(app, { id: owner.id, cookie: '__Host-canevif_visitor=c1.invite' }, method, id, body), 401);
    for (const headers of [{}, { 'X-Canevif-Account': other.id }, { 'X-Canevif-Account': `${owner.id}, ${owner.id}` }]) {
      denied(await call(app, owner, method, id, body, headers), 403, 'library_account_changed');
    }
    denied(await call(app, owner, method, id, body, { 'X-Canevif-Account': owner.id, Origin: 'https://ailleurs.example.test' }), 403);
  }
  assert.equal((await request(app.url, `${path}?compte=${other.id}`, { cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id } })).status, 404);
  assert.equal((await call(app, owner, 'POST', undefined, {})).status, 404);
  assert.deepEqual(everyRow(app), before);
  const headers = (await fetch(`${app.url}${path}/${saved.id}`, { headers: { Cookie: owner.cookie, 'X-Canevif-Account': owner.id } })).headers;
  assert.equal(headers.get('cache-control'), 'no-store');

  // Un compte suspendu par l’annuaire garde une session en base : elle n’ouvre plus rien.
  const { organization } = (await request(app.url, '/api/organizations', { cookie: other.cookie, method: 'POST', body: { name: 'Organisation' } })).data;
  sql(app, db => {
    db.prepare('INSERT INTO scim_directories (id, organization_id) VALUES (?, ?)').run('annuaire', organization.id);
    db.prepare("INSERT INTO scim_directory_users VALUES (?, 'annuaire', NULL, 0, '2026-01-01', '2026-01-01')").run(owner.id);
  });
  for (const [method, id, body] of attempts) denied(await call(app, owner, method, id, body), 401);
  sql(app, db => db.prepare('DELETE FROM scim_directory_users').run());
  assert.equal((await call(app, owner, 'GET', saved.id)).status, 200);
  assert.equal((await request(app.url, '/api/auth/logout', { cookie: owner.cookie, method: 'POST' })).status, 200);
  for (const [method, id, body] of attempts) denied(await call(app, owner, method, id, body), 401);
});

test('enregistrer demande l’accès au tableau d’origine, et la copie reste après le retrait de cet accès', async t => {
  const app = await launch(t);
  const [owner, member, stranger] = await Promise.all(['Camille', 'Robin', 'Dominique'].map(name => account(app.url, name)));
  const source = await board(app, owner);
  denied(await save(app, stranger, source, [note()]), 404);
  denied(await save(app, stranger, randomUUID(), [note()]), 404);
  await share(app, owner, source, member, 'viewer');
  const saved = await save(app, member, source, [note('Vu en lecture')]);
  assert.equal(saved.status, 201);
  assert.equal((await request(app.url, `/api/boards/${source}/share?email=${encodeURIComponent(member.email)}`, { cookie: owner.cookie, method: 'DELETE' })).status, 200);
  denied(await save(app, member, source, [note()]), 404);
  assert.equal((await call(app, member, 'GET', saved.id)).data.scene.objects[0].text, 'Vu en lecture');
  assert.equal((await request(app.url, `/api/boards/${source}/archive`, { cookie: owner.cookie, method: 'POST', body: {} })).status, 200);
  denied(await save(app, owner, source, [note()]), 404);
});

test('la classification qui réserve la copie au propriétaire réserve aussi l’enregistrement', async t => {
  const app = await launch(t);
  const [owner, member] = await Promise.all([account(app.url, 'Camille'), account(app.url, 'Robin')]);
  const ask = async (actor, route, method, body, status = 200) => {
    const response = await request(app.url, route, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
    assert.equal(response.status, status, JSON.stringify(response.data));
    return response.data;
  };
  const { organization } = await ask(owner, '/api/organizations', 'POST', { name: 'Organisation de recette' }, 201);
  const root = `/api/organizations/${organization.id}`;
  const { space } = await ask(owner, `${root}/spaces`, 'POST', { name: 'Espace de recette' }, 201);
  const { token } = await ask(owner, `${root}/invites`, 'POST', undefined, 201);
  await ask(member, '/api/organization-invites/redeem', 'POST', { token });
  await ask(owner, `/api/spaces/${space.id}/members/${member.id}`, 'PUT', { role: 'editor' });
  const label = { id: 'team', name: 'Interne', description: '', color: 'teal', guidelineUrl: null };
  async function publish(catalogLabel, expectedVersion) {
    const { state } = await ask(owner, `${root}/classification`, 'PUT', { expectedVersion, catalog: { labels: [catalogLabel], defaultId: 'team' } });
    return (await ask(owner, `${root}/classification/publish`, 'POST', { expectedVersion: state.version })).state.version;
  }
  const version = await publish(label, 0);
  const source = await board(app, owner, { spaceId: space.id });
  const before = note('Avant la règle');
  const kept = await save(app, member, source, [before]);
  assert.equal(kept.status, 201);
  await publish({ ...label, restrictReplication: true }, version);
  denied(await save(app, member, source, [note('Après la règle')]), 403, 'board_replication_restricted');
  assert.equal((await save(app, owner, source, [note('Le propriétaire copie')])).status, 201);
  // Une réponse perdue avant la règle se confirme sans rien enregistrer de plus.
  const repeated = await call(app, member, 'PUT', kept.id, { name: 'Mon contenu', boardId: source, scene: { objects: [before] } });
  assert.deepEqual([repeated.status, repeated.data], [200, kept.data]);
  assert.equal((await call(app, member)).data.items.length, 1);
});

test('les compteurs et les listes d’une organisation ignorent les contenus gardés', async t => {
  const app = await launch(t);
  const [owner, member] = await Promise.all(['Camille', 'Robin'].map(name => account(app.url, name)));
  const ask = async (actor, route, method = 'GET', body) => {
    const { status, data } = await request(app.url, route, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
    assert.ok(status < 300, `${method} ${route}: ${status} ${JSON.stringify(data)}`);
    return data;
  };
  const { organization } = await ask(owner, '/api/organizations', 'POST', { name: 'Recette' });
  const base = `/api/organizations/${organization.id}`;
  const { space } = await ask(owner, `${base}/spaces`, 'POST', { name: 'Espace de recette' });
  const { token } = await ask(owner, `${base}/invites`, 'POST');
  await ask(member, '/api/organization-invites/redeem', 'POST', { token });
  await ask(owner, `/api/spaces/${space.id}/members/${member.id}`, 'PUT', { role: 'editor' });
  const source = await board(app, owner, { spaceId: space.id });
  const counted = async () => {
    const { overview } = await ask(owner, `${base}/overview`);
    const { generatedAt, ...figures } = overview;
    return { figures, organizations: await ask(owner, '/api/organizations'), boards: await ask(owner, '/api/boards'), members: await ask(owner, `${base}/members?details=1`) };
  };
  const before = await counted();
  for (const actor of [owner, member]) assert.equal((await save(app, actor, source, [note('Copie de recette')])).status, 201);
  assert.deepEqual(await counted(), before);
});

test('le journal de l’organisation dit qui a gardé un contenu et depuis quel tableau, sans le nommer', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const ask = async (route, method = 'GET', body) => (await request(app.url, route, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id } })).data;
  const { organization } = await ask('/api/organizations', 'POST', { name: 'Recette' });
  const { space } = await ask(`/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Espace de recette' });
  const source = await board(app, owner, { spaceId: space.id });
  const kept = note('Confidentiel');
  const { id } = await save(app, owner, source, [kept], { name: 'Nom confidentiel' });
  assert.equal((await call(app, owner, 'PUT', id, { name: 'Nom confidentiel', boardId: source, scene: { objects: [kept] } })).status, 200);
  await save(app, owner, await board(app, owner), [note('Personnel')]);
  const journal = await ask(`/api/organizations/${organization.id}/audit?type=board.content_saved`);
  const events = Object.values(journal).find(Array.isArray);
  assert.deepEqual(events.map(({ type, actorId, boardId }) => ({ type, actorId, boardId })), [{ type: 'board.content_saved', actorId: owner.id, boardId: source }]);
  assert.doesNotMatch(JSON.stringify(journal), /onfidentiel/u);
});

test('des enregistrements répétés par un lecteur ne chassent pas les autres événements du journal', async t => {
  const app = await launch(t);
  const [owner, member] = await Promise.all(['Camille', 'Robin'].map(name => account(app.url, name)));
  const ask = async (actor, route, method = 'GET', body) => {
    const { status, data } = await request(app.url, route, { cookie: actor.cookie, method, body, headers: { 'X-Canevif-Account': actor.id } });
    assert.ok(status < 300, `${method} ${route}: ${status} ${JSON.stringify(data)}`);
    return data;
  };
  const { organization } = await ask(owner, '/api/organizations', 'POST', { name: 'Recette' });
  const base = `/api/organizations/${organization.id}`;
  const { space } = await ask(owner, `${base}/spaces`, 'POST', { name: 'Espace de recette' });
  const { token } = await ask(owner, `${base}/invites`, 'POST');
  await ask(member, '/api/organization-invites/redeem', 'POST', { token });
  await ask(owner, `/api/spaces/${space.id}/members/${member.id}`, 'PUT', { role: 'viewer' });
  const [first, second] = [await board(app, owner, { spaceId: space.id }), await board(app, owner, { spaceId: space.id })];
  const copies = async () => Object.values(await ask(owner, `${base}/audit?type=board.content_saved`)).find(Array.isArray).map(({ actorId, boardId }) => [actorId, boardId]);
  const keep = async (actor, source) => assert.equal((await save(app, actor, source, [note()])).status, 201);
  for (let turn = 0; turn < 3; turn++) {
    const { status, id } = await save(app, member, first, [note()]);
    assert.equal(status, 201);
    assert.equal((await call(app, member, 'DELETE', id)).status, 200);
  }
  assert.deepEqual(await copies(), [[member.id, first]]);
  // Une autre personne et un autre tableau ont chacun leur ligne, puis le lendemain une nouvelle.
  await keep(owner, first);
  await keep(member, second);
  assert.deepEqual(await copies(), [[member.id, second], [owner.id, first], [member.id, first]]);
  sql(app, db => db.prepare("UPDATE organization_audit SET created_at = ? WHERE type = 'board.content_saved'").run(new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString()));
  await keep(member, first);
  assert.equal((await copies()).length, 4);
});

test('une carte enregistrée ne garde pas la personne qui en était chargée', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const source = await board(app, owner);
  const card = { id: randomUUID(), type: 'card', x: 0, y: 0, w: 240, h: 120, text: 'Livrer', cardStatus: 'doing', cardAssigneeId: owner.id };
  const saved = await save(app, owner, source, [card]);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const { scene } = (await call(app, owner, 'GET', saved.id)).data;
  assert.equal(scene.objects[0].cardStatus, 'doing');
  assert.equal(JSON.stringify(scene).includes(owner.id), false);
});

test('un contenu venu d’une organisation demande toujours sa preuve d’identité', async t => {
  const database = await temporaryDatabase();
  t.after(database.close);
  const created = Date.UTC(2026, 11, 22, 9), expires = created + 86_400_000;
  const issuer = 'https://identity.example.test/oidc', subject = 'fixture-owner';
  const profile = { issuer, fingerprint: organizationSsoProfileFingerprint({ issuer, publicOrigin: 'https://boards.example.test', clientId: 'fixture-board' }) };
  const bootstrap = createStore(database.path);
  const owner = bootstrap.createUser('Propriétaire de recette', 'gestionnaire@example.test', 'fixture-unused');
  const organization = bootstrap.organizations.create(owner.id, 'Organisation de recette');
  const space = bootstrap.organizations.createSpace(organization.id, owner.id, 'Espace de recette');
  const shared = bootstrap.importBoard(owner.id, 'Protégé', [note()], {
    placement: { organizationId: organization.id, spaceId: space.id }, auditType: 'board.created' });
  const personal = bootstrap.importBoard(owner.id, 'Personnel', [note()]);
  const bootstrapScope = bootstrap.snapshot(shared.id, owner.id);
  bootstrap.replaceSession(null, 'password-session', owner.id, created, expires, 'password');
  bootstrap.close();
  const db = new DatabaseSync(database.path);
  db.exec(organizationSsoPolicySchema);
  db.prepare(`INSERT INTO organization_sso_policies
    (organization_id,enforced,issuer,profile_fingerprint,minimum_auth_time,max_auth_age_seconds) VALUES (?,1,?,?,?,120)`)
    .run(organization.id, issuer, profile.fingerprint, created / 1000);
  db.prepare('INSERT INTO oidc_identities (issuer, subject, user_id, linked_at) VALUES (?, ?, ?, ?)')
    .run(issuer, subject, owner.id, new Date(created).toISOString());
  db.close();
  let now = created;
  t.mock.method(Date, 'now', () => now);
  const store = createStore(database.path, undefined, undefined, undefined, {
    organizationSsoProfile: profile, organizationSsoRuntime: true, organizationSsoNow: () => now });
  t.after(() => store.close());
  const hash = '2'.repeat(64);
  assert.ok(store.replaceVerifiedOidcSession('password-session', hash, owner.id, created, expires, {
    issuer, authTime: created / 1000, verifiedAt: created, profileFingerprint: profile.fingerprint,
    subjectFingerprint: organizationSsoSubjectFingerprint(issuer, subject) }));
  const principal = { kind: 'member', accountId: owner.id, sessionHash: hash, accountPins: [owner.id] };
  const library = store.contentLibrary;
  const input = (boardId, name) => ({ name, boardId, scene: { objects: [note(name)] } });
  const [protectedId, personalId] = [randomUUID(), randomUUID()];
  library.save(owner.id, hash, protectedId, input(shared.id, 'Protégé'), principal);
  library.save(owner.id, hash, personalId, input(personal.id, 'Personnel'), principal);
  assert.deepEqual(library.list(owner.id, hash, principal).items.map(({ name }) => name).toSorted(), ['Personnel', 'Protégé']);
  now += 121_000;
  const refusal = { code: 'organization_sso_required' };
  const { items, restricted } = library.list(owner.id, hash, principal);
  assert.deepEqual([items.map(({ name }) => name), restricted], [['Personnel'], 1]);
  assert.throws(() => library.read(owner.id, hash, protectedId, principal), refusal);
  assert.throws(() => library.rename(owner.id, hash, protectedId, { name: 'Vu' }, principal), refusal);
  assert.throws(() => library.save(owner.id, hash, randomUUID(), input(shared.id, 'Nouveau'), principal), refusal);
  assert.match(library.read(owner.id, hash, personalId, principal).scene, /Personnel/u);
  const { draftScope } = bootstrapScope;
  const place = { action: 'place', id: randomUUID(), draftScope, scene: { objects: [note('Posé')] } };
  assert.throws(() => store.scenePlacements.change(shared.id, owner.id, scenePlacementInput(place), principal), refusal);
  assert.throws(() => store.scenePlacements.authorize(shared.id, owner.id, principal), refusal);
  // Retirer une copie ne montre rien : aucune preuve n’est demandée.
  assert.deepEqual(library.remove(owner.id, hash, protectedId), { removed: true });
});

test('les limites annoncées sont celles du serveur', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const source = await board(app, owner);
  const before = everyRow(app);
  const many = Array.from({ length: contentLibraryLimits.objects + 1 }, () => note());
  denied(await save(app, owner, source, many), 413, 'library_item_too_large');
  const picture = { id: randomUUID(), type: 'image', x: 0, y: 0, w: 100, h: 100, url: `data:image/png;base64,${'A'.repeat(740_000)}` };
  const pictures = (count, last) => [...Array.from({ length: count }, () => ({ ...picture, id: randomUUID() })),
    ...(last ? [{ ...picture, id: randomUUID(), url: `data:image/png;base64,${'A'.repeat(last)}` }] : [])];
  denied(await save(app, owner, source, pictures(9)), 413, 'body_too_large');
  // Entre les deux limites, la demande se lit en entier : c’est le contenu lui-même qui est refusé.
  const between = pictures(8, 372_000);
  const weight = JSON.stringify({ name: 'Fiche', boardId: source, scene: { objects: between } }).length;
  assert.ok(weight > contentLibraryLimits.itemBytes && weight < contentLibraryBodyLimit, `${weight}`);
  denied(await save(app, owner, source, between), 413, 'library_item_too_large');
  for (const name of ['', '   ', 'x'.repeat(contentLibraryLimits.name + 1), 'Cloche \u0007', 12, null]) denied(await save(app, owner, source, [note()], { name }), 400);
  assert.deepEqual(everyRow(app), before);
  assert.equal((await save(app, owner, source, many.slice(1), { name: 'x'.repeat(contentLibraryLimits.name) })).status, 201);
  // Huit images de 740 000 caractères tiennent sous 6 Mo.
  const heavy = await save(app, owner, source, pictures(8));
  assert.equal(heavy.status, 201);
  assert.ok(heavy.data.item.bytes > 5_920_000);
  assert.equal((await call(app, owner, 'GET', heavy.id)).data.scene.objects[7].url, picture.url);

  sql(app, db => db.prepare("UPDATE board_objects SET payload = json_set(payload, '$.bytes', ?) WHERE id = 'about' AND board_id LIKE ?")
    .run(contentLibraryLimits.bytes - 200, `%${heavy.id}`));
  denied(await save(app, owner, source, [note()]), 409, 'library_full');
  assert.equal((await call(app, owner, 'DELETE', heavy.id)).status, 200);
  const ids = [];
  for (let kept = 1; kept < contentLibraryLimits.items; kept++) {
    const saved = await save(app, owner, source, [note()]);
    assert.equal(saved.status, 201);
    ids.push(saved.id);
  }
  denied(await save(app, owner, source, [note()]), 409, 'library_full');
  // Une bibliothèque pleine et un tableau inaccessible se disent avant l’examen du contenu.
  denied(await call(app, owner, 'PUT', randomUUID(), 'illisible'), 409, 'library_full');
  assert.equal((await call(app, owner, 'DELETE', ids[0])).status, 200);
  denied(await call(app, owner, 'PUT', randomUUID(), { name: 'Ailleurs', boardId: randomUUID(), scene: 'illisible' }), 404, 'board_not_found');
  assert.equal((await save(app, owner, source, [note()])).status, 201);
});

test('un envoi répété n’enregistre qu’une fois, même en parallèle', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const source = await board(app, owner);
  const id = randomUUID();
  const objects = [note('Une seule fois')];
  const responses = await Promise.all(Array.from({ length: 4 }, () => save(app, owner, source, objects, { id })));
  assert.deepEqual(responses.map(({ status }) => status).toSorted(), [200, 200, 200, 201]);
  assert.equal((await call(app, owner)).data.items.length, 1);
  denied(await save(app, owner, source, [note('Autre contenu')], { id }), 409, 'library_request_changed');
  denied(await save(app, owner, source, objects, { id, name: 'Autre nom' }), 409, 'library_request_changed');
});

test('une scène invalide ou liée à son tableau est refusée entière', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const source = await board(app, owner);
  const before = everyRow(app);
  const first = note();
  const frame = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 300, text: 'Zone' };
  const refused = [
    [[]], [[{ ...first, auteur: 'Camille' }]], [[first, first]], [[{ ...first, type: 'inconnu' }]],
    [[{ id: randomUUID(), type: 'video', x: 0, y: 0, w: 320, h: 180, attachmentId: null }]],
    [[{ ...frame, gridArea: { version: 1, noteIds: [] } }]],
    [[{ ...first, frameParentId: randomUUID() }]], [[{ ...first, url: 'https://ailleurs.example.test/image.png' }]],
    [[first], { textFormats: [{ objectId: randomUUID(), format: { version: 1, label: { runs: [] } } }] }],
    [[first], { gridAreas: [{ objectId: first.id, noteIds: [] }] }],
    [[first], { tableFields: [{ objectId: first.id, fields: [] }] }],
    [[first], { comments: [{ text: 'Privé' }] }],
    [[{ ...first, type: 'text' }], { textBackgrounds: [{ objectId: first.id, color: ['#ffe08a'] }] }],
  ];
  for (const [objects, extra] of refused) {
    const response = await save(app, owner, source, objects, extra);
    denied(response, 400);
  }
  for (const body of [{}, { name: 'Sans scène', boardId: source }, { name: 'En trop', boardId: source, scene: { objects: [first] }, partage: true },
    { name: 'Sans tableau', scene: { objects: [first] } }]) denied(await call(app, owner, 'PUT', randomUUID(), body), 400);
  denied(await call(app, owner, 'PATCH', randomUUID(), { name: 'Nom', scene: {} }), 400);
  assert.deepEqual(everyRow(app), before);
});

test('zone en grille, texte mis en forme et tableau typé reviennent à l’identique après une sauvegarde', async t => {
  const app = await launch(t);
  const owner = await account(app.url, 'Camille');
  const source = await board(app, owner);
  const table = { id: randomUUID(), type: 'table', x: 0, y: 400, w: 420, h: 180, text: serializeTableText([['Tâche', 'Jours'], ['Cadrer', '3'], ['Livrer', '5']]) };
  const title = { id: randomUUID(), type: 'text', x: 0, y: -80, w: 240, h: 40, text: 'Plan daté' };
  const columns = [{ id: randomUUID(), kind: 'text' }, { id: randomUUID(), kind: 'decimal' }];
  const rowIds = [randomUUID(), randomUUID()];
  const scene = {
    textFormats: [{ objectId: title.id, format: { version: 1, label: { basis: title.text, runs: [{ start: 0, end: 4, bold: true }] } } }],
    tableFields: [{ objectId: table.id, fields: columns }],
    tableRowLayouts: [{ objectId: table.id, rowLayout: { ids: rowIds, edges: [] } }],
    tableTextFormats: [{ objectId: table.id, format: { version: 1, cells: [{ rowId: rowIds[0], columnId: columns[0].id, format: { basis: 'Cadrer', runs: [{ start: 0, end: 6, bold: true }] } }] } }],
  };
  const saved = await save(app, owner, source, [title, table], scene);
  assert.equal(saved.status, 201, JSON.stringify(saved.data));
  const read = (await call(app, owner, 'GET', saved.id)).data;
  assert.deepEqual(read.scene.objects.map(({ id }) => id), [title.id, table.id]);
  for (const field of Object.keys(scene)) assert.ok(read.scene[field], field);

  const copy = await temporaryDatabase();
  t.after(copy.close);
  await copyBase(app.database.path, copy.path);
  const restored = await startServer(copy.path);
  t.after(restored.close);
  assert.deepEqual((await call(restored, owner, 'GET', saved.id)).data, read);
  // Le contenu relu forme une archive que le serveur accepte encore telle quelle.
  const { version, ...again } = read.scene;
  assert.equal(version, 1);
  const { objects, ...extra } = again;
  const second = await save(app, owner, source, objects, extra);
  assert.deepEqual((await call(app, owner, 'GET', second.id)).data.scene, read.scene);
});

test('un tableau dynamique gardé dans la bibliothèque rend ses types, ses choix et ses vues', async t => {
  const app = await launch(t), owner = await account(app.url, 'Camille'), source = await board(app, owner);
  const extra = writeTableExtras({ c: [null, { o: [['Fait', '#cdebc9']] }, { k: 'number' }], v: [{ i: 'v1', t: 't', n: 'Chers', h: [1] }] });
  const table = { id: randomUUID(), type: 'table', x: 0, y: 0, w: 480, h: 160, text: serializeTableText([['Tâche', 'État', 'Prix'], ['Salle', 'Fait', '3']]),
    points: [{ x: 9500 * 256 + 1, y: 1 }, { x: 9511 * 256 + 1, y: 1 }, ...extra] };
  const { id, status, data } = await save(app, owner, source, [table]);
  assert.equal(status, 201, JSON.stringify(data));
  const kept = (await call(app, owner, 'GET', id)).data.scene.objects[0];
  assert.deepEqual(kept.points.filter(isTableExtra), extra);
});
