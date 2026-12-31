import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { templateLimits } from '../../server/template-categories.mjs';
import { templateScene } from '../../server/template-scene.mjs';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';
import { installAdministration } from '../support/contracts.mjs';
import { fullContent } from './portable-content.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const note = (text = 'Idée', more = {}) => ({ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 160, h: 160, text, fill: '#fff2a8', ...more });
const outlineHeaders = Object.fromEntries(['Paragraphs', 'Frames', 'Nesting', 'Objects'].map(name => [`X-Canevif-Outline-${name}`, '1']));

/** Un espace avec tous les rôles, et les raccourcis pour publier. */
async function workspace(t) {
  const database = await temporaryDatabase();
  let app;
  const sockets = [];
  t.after(async () => { await Promise.all(sockets.map(socket => socket.close())); await app?.close(); await database.close(); });
  createStore(database.path).close();
  installAdministration(database.path);
  app = await startServer(database.path);
  const people = {};
  for (const name of ['owner', 'admin', 'member', 'other', 'guest', 'outsider']) people[name] = await account(app.url, `Prénom-${name}`);
  const call = (person, path, method = 'GET', body, headers) => request(app.url, path,
    { cookie: person?.cookie, method, body, headers: { ...(person && { 'X-Canevif-Account': person.id }), ...headers } });
  const ok = async (...args) => {
    const answer = await call(...args);
    assert.ok(answer.status < 300, `${args[2] ?? 'GET'} ${args[1]} : ${answer.status} ${JSON.stringify(answer.data)}`);
    return answer.data;
  };
  const { organization } = await ok(people.owner, '/api/organizations', 'POST', { name: 'Atelier' });
  const path = `/api/organizations/${organization.id}`;
  for (const name of ['admin', 'member', 'other', 'guest']) {
    const { token } = await ok(people.owner, `${path}/invites`, 'POST', name === 'guest' ? { role: 'guest' } : {});
    await ok(people[name], '/api/organization-invites/redeem', 'POST', { token });
  }
  await ok(people.owner, `${path}/administrators/${people.admin.id}`, 'PUT', { role: 'administrator', expectedRole: 'member' });
  const { space } = await ok(people.owner, `${path}/spaces`, 'POST', { name: 'Recherche' });
  for (const name of ['member', 'other', 'guest']) await ok(people.owner, `/api/spaces/${space.id}/members/${people[name].id}`, 'PUT', { role: 'editor', expectedRole: null });
  const personal = async (person, objects, more) => (await ok(person, '/api/boards/import', 'POST', more
    ? { format: 'canevif-board', version: 3, name: 'Tableau source', scene: { objects, textFormats: [], gridAreas: [], ...more } } : { name: 'Tableau source', objects }, more && { 'X-Canevif-Native-Archive-Cell-Formats': '1', 'X-Canevif-Native-Archive-Shape-Labels': '1', 'X-Canevif-Text-Highlights': '1' })).board.id;
  const open = async (person, id) => {
    const live = connectBoard(app.url, id, person.cookie, [['account', person.id], ['presentationOutline', '1'], ['outlineCovers', '1']]);
    sockets.push(live);
    await live.open;
    return { live, snapshot: await live.next(({ type }) => type === 'snapshot') };
  };
  const shared = async (person, objects = [note()]) => {
    const { board: { id } } = await ok(person, '/api/boards', 'POST', { name: 'Tableau partagé', spaceId: space.id });
    const { live } = await open(person, id);
    for (const object of objects) {
      const op = { id: randomUUID(), kind: 'create', object };
      const done = live.next(message => message.type === 'op' && message.op?.id === op.id);
      live.send({ type: 'op', op });
      await done;
    }
    await live.close();
    return id;
  };
  const publish = (person, boardId, more = {}) => call(person, '/api/templates', 'POST',
    { requestId: randomUUID(), boardId, organizationId: null, name: 'Mon modèle', description: 'Pour essayer', category: 'planning', ...more });
  const list = person => ok(person, '/api/templates');
  const own = async person => (await list(person)).templates.filter(({ scope }) => scope !== 'canevif');
  const sql = work => { const db = new DatabaseSync(database.path); try { return work(db); } finally { db.close(); } };
  return { ...people, database, app, call, ok, organization, path, space, personal, shared, open, publish, list, own, sql };
}

function refused(answer, status, code) {
  assert.deepEqual([answer.status, answer.data?.code], [status, code], JSON.stringify(answer.data));
  assert.equal(answer.data.scene, undefined);
  assert.equal(answer.data.template, undefined);
}
const templateRows = f => f.sql(db => [db.prepare("SELECT count(*) n FROM boards WHERE archived = 4 AND id NOT LIKE 'template:favorites:%'").get().n,
  db.prepare("SELECT count(*) n FROM board_objects WHERE board_id LIKE 'template:%' AND id = 'scene'").get().n]);

test('publier pour soi : trouver, modifier, ouvrir en tableau, retirer', async t => {
  const f = await workspace(t);
  const source = await f.personal(f.owner, [note('Persona')]);
  const boards = (await f.ok(f.owner, '/api/boards')).boards.length;
  const requestId = randomUUID();
  const first = await f.publish(f.owner, source, { requestId, name: '  Fiche \n persona ' });
  assert.equal(first.status, 201, JSON.stringify(first.data));
  assert.equal(first.data.template.name, 'Fiche persona');
  assert.equal(first.data.omitted, 0);
  // La même demande renvoyée ne publie qu’une fois ; une autre sous le même identifiant est refusée.
  const again = await f.publish(f.owner, source, { requestId, name: '  Fiche \n persona ' });
  assert.deepEqual([again.status, again.data.template.id], [200, first.data.template.id]);
  refused(await f.publish(f.owner, source, { requestId, name: 'Autre' }), 409, 'template_request_changed');
  assert.deepEqual(templateRows(f), [1, 1]);

  const { id } = first.data.template;
  assert.deepEqual((await f.own(f.owner)).map(entry => [entry.id, entry.scope, entry.manage, entry.category]), [[id, 'mine', true, 'planning']]);
  assert.deepEqual(await f.own(f.outsider), []);
  assert.equal((await f.ok(f.owner, `/api/templates/${id}`)).scene.objects[0].text, 'Persona');
  await f.ok(f.owner, `/api/templates/${id}`, 'PATCH', { name: 'Persona client', description: '', category: 'research' });
  assert.deepEqual((await f.own(f.owner)).map(({ name, description, category }) => [name, description, category]), [['Persona client', '', 'research']]);

  // Un modèle n’est pas un tableau : ni dans les listes, ni dans la recherche, ni ouvrable.
  assert.equal((await f.ok(f.owner, '/api/boards')).boards.length, boards);
  for (const hidden of f.sql(db => db.prepare('SELECT id FROM boards WHERE archived = 4').all())) {
    assert.equal((await f.call(f.owner, `/api/boards/${encodeURIComponent(hidden.id)}`)).status, 404);
    assert.equal((await f.call(f.owner, `/api/boards/${encodeURIComponent(hidden.id)}/copy`, 'POST', {})).status, 404);
    assert.equal((await f.call(f.owner, `/api/boards/${encodeURIComponent(hidden.id)}`, 'DELETE')).status, 404);
  }
  const { board } = await f.ok(f.owner, `/api/templates/${id}/boards`, 'POST', { name: 'Personas du mois' });
  const created = await f.ok(f.owner, `/api/boards/${board.id}`);
  assert.deepEqual([created.board.name, created.board.role, created.objects.map(({ text }) => text)], ['Personas du mois', 'owner', ['Persona']]);

  await f.ok(f.owner, `/api/templates/${id}`, 'DELETE');
  assert.deepEqual(templateRows(f), [0, 0]);
  refused(await f.call(f.owner, `/api/templates/${id}`), 404, 'template_not_found');
  // Le tableau créé ne dépend plus du modèle.
  assert.equal((await f.ok(f.owner, `/api/boards/${board.id}`)).objects.length, 1);
});

test('chaque modèle livré s’ouvre en tableau et ne se modifie pas', async t => {
  const f = await workspace(t);
  const { templates } = await f.list(f.outsider);
  assert.ok(templates.length >= 3 && templates.every(({ scope, manage }) => scope === 'canevif' && !manage));
  let person = f.outsider;
  for (const [index, { id, name, objects }] of templates.entries()) {
    // Une personne n’ouvre pas toute la bibliothèque en une minute : ses envois sont comptés.
    if (index && index % 20 === 0) person = await account(f.app.url, `Prénom-${index}`);
    const { board } = await f.ok(person, `/api/templates/${id}/boards`, 'POST', { name });
    assert.equal((await f.ok(person, `/api/boards/${board.id}`)).objects.length, objects);
    refused(await f.call(person, `/api/templates/${id}`, 'PATCH', { name: 'Autre', category: 'ideas' }), 403, 'template_forbidden');
    refused(await f.call(person, `/api/templates/${id}`, 'DELETE'), 403, 'template_forbidden');
  }
});

test('un modèle d’espace se lit par ses membres et se retire par son auteur ou un administrateur', async t => {
  const f = await workspace(t);
  const source = await f.shared(f.member);
  const to = { organizationId: f.organization.id };
  const first = await f.publish(f.member, source, to);
  assert.equal(first.status, 201, JSON.stringify(first.data));
  const { id } = first.data.template;
  for (const [person, manage] of [[f.member, true], [f.other, undefined], [f.admin, true], [f.owner, true]]) {
    const [entry] = await f.own(person);
    assert.deepEqual([entry.id, entry.scope, entry.organizationId, entry.manage], [id, 'space', f.organization.id, manage]);
    assert.doesNotMatch(JSON.stringify(entry), /Prénom-/u);
    assert.equal((await f.call(person, `/api/templates/${id}`)).status, 200);
  }
  // Ni invité, ni compte étranger : le refus ne dit pas que le modèle existe.
  for (const person of [f.guest, f.outsider]) {
    assert.deepEqual(await f.own(person), []);
    for (const [path, method, body] of [['', 'GET'], ['', 'PATCH', { name: 'Vu', category: 'ideas' }], ['', 'DELETE'], ['/favorite', 'PUT'], ['/boards', 'POST', { name: 'Vu' }]]) {
      refused(await f.call(person, `/api/templates/${id}${path}`, method, body), 404, 'template_not_found');
    }
  }
  refused(await f.call(f.other, `/api/templates/${id}`, 'PATCH', { name: 'Vu', category: 'ideas' }), 403, 'template_forbidden');
  refused(await f.call(f.other, `/api/templates/${id}`, 'DELETE'), 403, 'template_forbidden');
  await f.ok(f.admin, `/api/templates/${id}`, 'DELETE');
  assert.deepEqual(await f.own(f.member), []);
  const events = f.sql(db => db.prepare("SELECT type, actor_id FROM organization_audit WHERE type LIKE 'board.template_%' ORDER BY ordinal").all());
  assert.deepEqual(events.map(({ type, actor_id }) => [type, actor_id]), [['board.template_published', f.member.id], ['board.template_removed', f.admin.id]]);

  // Qui quitte l’espace n’en lit plus les modèles.
  const second = (await f.publish(f.member, source, to)).data.template.id;
  assert.equal((await f.call(f.other, `/api/templates/${second}`)).status, 200);
  await f.ok(f.owner, `${f.path}/members/${f.other.id}`, 'DELETE');
  refused(await f.call(f.other, `/api/templates/${second}`), 404, 'template_not_found');
});

test('le serveur refuse chaque publication interdite sans rien écrire', async t => {
  const f = await workspace(t);
  const to = { organizationId: f.organization.id };
  const mine = await f.personal(f.owner, [note()]);
  const shared = await f.shared(f.member);
  await f.ok(f.owner, `/api/boards/${mine}/share`, 'POST', { email: f.outsider.email, role: 'viewer' });
  const visitor = { requestId: randomUUID(), boardId: mine, organizationId: null, name: 'Vu', description: '', category: 'ideas' };
  assert.equal((await f.call(undefined, '/api/templates', 'POST', visitor)).status, 401);
  assert.equal((await f.call(undefined, '/api/templates')).status, 401);
  // Tableau hors de portée, invité, autre espace, simple lecture, compte étranger à l’espace.
  assert.equal((await f.publish(f.other, mine)).status, 404);
  refused(await f.publish(f.guest, shared), 403, 'template_guest');
  refused(await f.publish(f.guest, shared, to), 403, 'template_guest');
  refused(await f.publish(f.outsider, mine, to), 403, 'template_space_forbidden');
  const guestOwn = await f.personal(f.guest, [note()]);
  refused(await f.publish(f.guest, guestOwn, to), 403, 'template_space_forbidden');
  const { organization } = await f.ok(f.member, '/api/organizations', 'POST', { name: 'Second espace' });
  refused(await f.publish(f.member, shared, { organizationId: organization.id }), 403, 'template_space_forbidden');
  await f.ok(f.owner, `/api/boards/${mine}/share`, 'POST', { email: f.member.email, role: 'editor' });
  refused(await f.publish(f.member, mine, to), 403, 'template_space_forbidden');
  const readable = await f.shared(f.owner);
  await f.ok(f.owner, `/api/spaces/${f.space.id}/members/${f.other.id}`, 'PUT', { role: 'viewer', expectedRole: 'editor' });
  refused(await f.publish(f.other, readable, to), 403, 'template_space_forbidden');
  // Compte changé dans un autre onglet.
  refused(await f.call(f.owner, '/api/templates', 'POST', visitor, { 'X-Canevif-Account': f.member.id }), 403, 'template_account_changed');
  // Demandes mal formées, tableau vide.
  for (const bad of [{ category: 'inconnue' }, { name: ' ' }, { description: 'x'.repeat(templateLimits.description + 1) }, { requestId: 'a:b' }, { requestId: 'a'.repeat(100) }, { requestId: 'a'.repeat(100), ...to }, { scene: { objects: [] } }]) {
    assert.equal((await f.publish(f.owner, mine, bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await f.publish(f.owner, await f.personal(f.owner, []))).status, 400);
  // Pendant un tour privé, rien ne sort du tableau.
  await f.ok(f.owner, `/api/boards/${mine}/private-workshop`, 'POST', { action: 'start', anonymous: true, allowOthersToClose: false });
  refused(await f.publish(f.owner, mine), 409, 'template_private_round');
  assert.deepEqual(templateRows(f), [0, 0]);
});

test('une classification qui réserve la copie interdit de publier pour l’espace', async t => {
  const f = await workspace(t);
  const restricted = { id: 'prive', name: 'Privé', description: 'Réservé', color: 'red', guidelineUrl: null, restrictReplication: true };
  const { state } = await f.ok(f.owner, `${f.path}/classification`, 'PUT', { expectedVersion: 0, catalog: { labels: [restricted], defaultId: 'prive' } });
  await f.ok(f.owner, `${f.path}/classification/publish`, 'POST', { expectedVersion: state.version });
  const boardId = await f.shared(f.owner);
  refused(await f.publish(f.owner, boardId, { organizationId: f.organization.id }), 403, 'board_replication_restricted');
  // Même pour soi : un tableau personnel tiré du modèle échapperait ensuite à la règle.
  refused(await f.publish(f.owner, boardId), 403, 'board_replication_restricted');
  assert.deepEqual(templateRows(f), [0, 0]);
});

test('un modèle dont le tableau devient réservé est suspendu pour tous, et revient avec la copie', async t => {
  const f = await workspace(t);
  const label = (id, restrictReplication) => ({ id, name: id, description: '', color: 'red', guidelineUrl: null, restrictReplication });
  const { state } = await f.ok(f.owner, `${f.path}/classification`, 'PUT', { expectedVersion: 0, catalog: { labels: [label('libre', false), label('prive', true)], defaultId: 'libre' } });
  const { state: { publishedVersion } } = await f.ok(f.owner, `${f.path}/classification/publish`, 'POST', { expectedVersion: state.version });
  const boardId = await f.shared(f.member);
  const { template } = (await f.publish(f.member, boardId, { organizationId: f.organization.id })).data;
  const { template: own } = (await f.publish(f.member, boardId)).data;
  const list = async person => (await f.ok(person, '/api/templates')).templates.filter(({ scope }) => scope !== 'canevif');
  const at = id => `/api/templates/${encodeURIComponent(id)}`;
  const use = (person, id) => f.call(person, `${at(id)}/boards`, 'POST', { name: 'Tiré du modèle' });
  assert.equal((await use(f.other, template.id)).status, 201);
  const assign = async (labelId, reason = null) => {
    const { draftScope } = await f.ok(f.member, `/api/boards/${boardId}`);
    const { classification: { version } } = await f.ok(f.member, `/api/boards/${boardId}/classification`);
    await f.ok(f.member, `/api/boards/${boardId}/classification`, 'PUT', { expectedVersion: version, catalogVersion: publishedVersion, labelId, reason, draftScope });
  };
  await assign('prive');
  assert.deepEqual(await list(f.other), []);
  refused(await f.call(f.other, at(template.id), 'DELETE'), 404, 'template_not_found');
  for (const person of [f.other, f.admin, f.owner]) for (const answer of [await f.call(person, at(template.id)), await use(person, template.id),
    await f.call(person, at(template.id), 'PATCH', { name: 'Autre', description: '', category: 'other' })]) refused(answer, 404, 'template_not_found');
  // L’administration voit une place prise, sans nom, sans auteur et sans tableau.
  for (const person of [f.admin, f.owner]) {
    assert.deepEqual(await list(person), [{ id: template.id, scope: 'space', organizationId: f.organization.id, unavailable: true, withheld: true, manage: true,
      name: 'Modèle indisponible', description: '', category: 'other', objects: 0, bytes: 0, w: 0, h: 0 }]);
  }
  assert.deepEqual((await list(f.member)).map(({ suspended }) => suspended), [true, true]);
  for (const id of [template.id, own.id]) for (const answer of [await f.call(f.member, at(id)), await use(f.member, id)]) refused(answer, 409, 'template_suspended');
  await assign('libre', 'Contenu relu');
  assert.deepEqual((await list(f.member)).map(({ suspended }) => suspended), [undefined, undefined]);
  assert.equal((await use(f.other, template.id)).status, 201);
  await assign('prive');
  // Son auteur n’ouvre plus le tableau : l’état reste, sa cause se tait.
  f.sql(db => db.prepare('DELETE FROM board_members WHERE board_id = ? AND user_id = ?').run(boardId, f.member.id));
  assert.deepEqual((await list(f.member)).map(({ suspended, unavailable }) => [suspended, unavailable]), [[undefined, true], [undefined, true]]);
  refused(await use(f.member, own.id), 409, 'template_unavailable');
  assert.equal((await f.call(f.member, at(own.id), 'DELETE')).status, 200, 'its author still removes it');
  // L’administration libère la place sans le lire ; le journal ne nomme pas le tableau.
  assert.equal((await f.call(f.admin, at(template.id), 'DELETE')).status, 200);
  assert.deepEqual(await list(f.member), []);
  const line = f.sql(db => db.prepare("SELECT board_id, subject_id FROM organization_audit WHERE type = 'board.template_removed'").get());
  assert.deepEqual({ ...line }, { board_id: null, subject_id: f.member.id });
});

test('un modèle suit le tableau d’où il vient, où qu’il soit rangé', async t => {
  const f = await workspace(t);
  const label = (id, restrictReplication) => ({ id, name: id, description: '', color: 'red', guidelineUrl: null, restrictReplication });
  const { state } = await f.ok(f.owner, `${f.path}/classification`, 'PUT', { expectedVersion: 0, catalog: { labels: [label('libre', false), label('prive', true)], defaultId: 'libre' } });
  const { state: { publishedVersion } } = await f.ok(f.owner, `${f.path}/classification/publish`, 'POST', { expectedVersion: state.version });
  const boardId = await f.personal(f.member, [note()]);
  const own = (await f.publish(f.member, boardId)).data.template;
  const common = (await f.publish(f.member, boardId, { organizationId: f.organization.id })).data.template;
  const use = (person, id) => f.call(person, `/api/templates/${encodeURIComponent(id)}/boards`, 'POST', { name: 'Tiré du modèle' });
  assert.deepEqual([(await use(f.member, own.id)).status, (await use(f.other, common.id)).status], [201, 201]);
  const draftScope = async () => (await f.ok(f.member, `/api/boards/${boardId}`)).draftScope;
  const { preview } = await f.ok(f.member, `/api/boards/${boardId}/space-move/preview`, 'POST', { destinationSpaceId: f.space.id, draftScope: await draftScope() });
  await f.ok(f.member, `/api/boards/${boardId}/space-move`, 'POST', { destinationSpaceId: f.space.id, draftScope: await draftScope(), previewToken: preview.token });
  assert.equal((await use(f.member, own.id)).status, 201, 'the space allows copies');
  const assign = async (labelId, reason = null, catalogVersion = publishedVersion) => {
    const { classification: { version } } = await f.ok(f.member, `/api/boards/${boardId}/classification`);
    await f.ok(f.member, `/api/boards/${boardId}/classification`, 'PUT', { expectedVersion: version, catalogVersion, labelId, reason, draftScope: await draftScope() });
  };
  await assign('prive');
  refused(await use(f.member, own.id), 409, 'template_suspended');
  refused(await use(f.other, common.id), 404, 'template_not_found');
  await assign('libre', 'Contenu relu');
  assert.deepEqual([(await use(f.member, own.id)).status, (await use(f.other, common.id)).status], [201, 201]);

  // Tiré de l’espace, un modèle suit encore son tableau, passé dans un autre.
  const third = (await f.publish(f.member, boardId, { organizationId: f.organization.id })).data.template;
  const { organization: elsewhere } = await f.ok(f.member, '/api/organizations', 'POST', { name: 'Ailleurs' });
  const { space: room } = await f.ok(f.member, `/api/organizations/${elsewhere.id}/spaces`, 'POST', { name: 'Salle' });
  const next = await f.ok(f.member, `/api/boards/${boardId}/space-move/preview`, 'POST', { destinationSpaceId: room.id, draftScope: await draftScope() });
  await f.ok(f.member, `/api/boards/${boardId}/space-move`, 'POST', { destinationSpaceId: room.id, draftScope: await draftScope(), previewToken: next.preview.token });
  assert.equal((await use(f.other, third.id)).status, 201);
  const there = `/api/organizations/${elsewhere.id}/classification`;
  const { state: draft } = await f.ok(f.member, there, 'PUT', { expectedVersion: 0, catalog: { labels: [label('prive', true)], defaultId: 'prive' } });
  const { state: published } = await f.ok(f.member, `${there}/publish`, 'POST', { expectedVersion: draft.version });
  await assign('prive', 'Autre espace', published.publishedVersion);
  refused(await use(f.other, third.id), 404, 'template_not_found');
  refused(await use(f.member, third.id), 409, 'template_suspended');
});

test('ni comment, ni vote, ni personne, ni étape masquée n’entre dans un modèle', async t => {
  const f = await workspace(t);
  const secret = note('Secret masqué', { x: 400 });
  const visible = note('Visible');
  const other = note('Suite', { x: 200 });
  const toSecret = { id: randomUUID(), type: 'connector', x: 160, y: 80, w: 240, h: 0, fromId: visible.id, toId: secret.id, text: 'mène au secret' };
  const people = { id: randomUUID(), type: 'table', x: 0, y: 400, w: 400, h: 120, text: serializeTableText([['Tâche', 'Qui'], ['Relire', 'Camille Durand']]),
    points: [{ x: 9511 * 256 + 1, y: 4 }] };
  const video = { id: randomUUID(), type: 'video', x: 0, y: 700, w: 320, h: 180 };
  const card = { id: randomUUID(), type: 'card', x: 600, y: 0, w: 240, h: 120, text: 'Livrer', cardStatus: 'doing' };
  const boardId = await f.personal(f.owner, [visible, other, secret, toSecret, people, card]);
  const path = `/api/boards/${boardId}`;
  await f.ok(f.owner, `${path}/share`, 'POST', { email: f.member.email, role: 'editor' });
  await f.ok(f.member, `${path}/comments`, 'POST', { text: 'Commentaire confidentiel' });
  const vote = { action: 'start', id: randomUUID(), name: 'Vote confidentiel', votes: 1, closers: 'owner', kinds: ['sticky'], objectIds: null };
  await f.ok(f.owner, `${path}/voting`, 'POST', vote);
  await f.ok(f.member, `${path}/voting`, 'POST', { action: 'vote', id: vote.id, expectedVersion: 0, votes: [visible.id] });
  await f.ok(f.owner, `${path}/voting`, 'POST', { action: 'close', id: vote.id });
  const { snapshot, live } = await f.open(f.owner, boardId);
  const reactions = `${path}/sticky-reactions/${visible.id}`;
  const { createdRevision } = await f.ok(f.member, `${reactions}?revision=${snapshot.revision}`);
  await f.ok(f.member, reactions, 'PUT', { kind: 'approve', createdRevision, present: true });
  const { outline } = await f.ok(f.owner, `${path}/presentation-outline`, 'GET', undefined, outlineHeaders);
  const { revision, draftScope } = await f.ok(f.owner, path);
  await f.ok(f.owner, `${path}/presentation-outline`, 'PATCH', { action: 'add', objectId: secret.id, observedRevision: revision, expectedVersion: outline.version, draftScope, kind: 'sticky' }, outlineHeaders);
  const { steps } = (await f.ok(f.owner, `${path}/presentation-outline`, 'GET', undefined, outlineHeaders)).outline;
  await f.ok(f.owner, `${path}/presentation-outline/covers`, 'PATCH', { action: 'hide', objectId: secret.id, generation: steps.find(({ id }) => id === secret.id).generation, draftScope });
  const elsewhere = await f.personal(f.owner, [note('Copie liée')]);
  const linkedSource = (await f.ok(f.owner, `/api/boards/${elsewhere}`)).objects[0].id;
  await f.ok(f.owner, `${path}/synced-copies`, 'POST', { id: randomUUID(), sourceBoardId: elsewhere, sourceObjectId: linkedSource, draftScope, x: 900, y: 900 });
  await live.close();
  f.sql(db => {
    db.prepare('INSERT INTO board_card_assignees (board_id, object_id, assignee_id) VALUES (?, ?, ?)').run(boardId, card.id, f.member.id);
    db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) VALUES (?, ?, ?, 1)').run(boardId, video.id, JSON.stringify(video));
  });

  for (const person of [f.owner, f.member]) {
    const answer = await f.publish(person, boardId);
    assert.equal(answer.status, 201, JSON.stringify(answer.data));
    // L’étape masquée, la liaison qui y mène, la copie liée et la vidéo.
    assert.equal(answer.data.omitted, 4);
    const { scene } = await f.ok(person, `/api/templates/${answer.data.template.id}`);
    assert.deepEqual(scene.objects.map(({ text }) => text).sort(), ['Visible', 'Suite', 'Livrer', serializeTableText([['Tâche', 'Qui'], ['Relire', '']])].sort());
  }
  const stored = f.sql(db => JSON.stringify(db.prepare("SELECT payload FROM board_objects WHERE board_id LIKE 'template:%'").all()));
  for (const text of ['Secret', 'secret', 'confidentiel', 'Camille Durand', 'Copie liée', 'Prénom-', f.member.id, f.owner.id, f.member.email, 'approve', '"video"', 'cardAssigneeId']) {
    assert.equal(stored.includes(text), false, text);
  }
  // Rien ne s’attache non plus au tableau créé.
  const [{ id }] = await f.own(f.owner);
  const { board } = await f.ok(f.owner, `/api/templates/${id}/boards`, 'POST', { name: 'Neuf' });
  assert.deepEqual(f.sql(db => db.prepare('SELECT count(*) n FROM comments WHERE board_id = ?').get(board.id).n), 0);
  const { objects } = (await f.open(f.owner, board.id)).snapshot;
  assert.equal(objects.length, 4);
  assert.equal(objects.some(object => object.cardAssigneeId || object.locked), false);
});

test('mise en forme, grilles, tableaux et liens reviennent dans le tableau créé', async t => {
  const f = await workspace(t);
  const { textBackgrounds, ...content } = fullContent();
  content.textFormats[0].format.label.runs.push({ start: 5, end: 7, highlight: '#fff59d' });
  const boardId = await f.personal(f.owner, content.objects, Object.fromEntries(Object.entries(content).filter(([key]) => key !== 'objects')));
  const { template: { id }, omitted } = (await f.publish(f.owner, boardId)).data;
  assert.equal(omitted, 0);
  const { board } = await f.ok(f.owner, `/api/templates/${id}/boards`, 'POST', { name: 'Neuf', spaceId: f.space.id });
  assert.equal(board.spaceId, f.space.id);
  const roomless = (await f.ok(f.member, '/api/templates/canevif.bilan-equipe/boards', 'POST', { name: 'Neuf', organizationId: f.organization.id })).board;
  assert.deepEqual([roomless.organizationId, roomless.spaceId ?? null], [f.organization.id, null]);
  for (const place of [{ organizationId: f.organization.id }, { organizationId: f.organization.id, spaceId: f.space.id }]) {
    assert.ok([400, 403, 404].includes((await f.call(f.outsider, '/api/templates/canevif.bilan-equipe/boards', 'POST', { name: 'Vu', ...place })).status));
  }
  // Publier de nouveau le tableau créé donne le même contenu, aux identifiants d’objets près.
  const second = (await f.publish(f.owner, board.id)).data.template.id;
  const shape = async template => {
    const { scene } = await f.ok(f.owner, `/api/templates/${template}`);
    const order = new Map(scene.objects.map((object, index) => [object.id, `objet-${index}`]));
    return JSON.parse(JSON.stringify(scene).replace(/[0-9a-f]{8}-[0-9a-f-]{27}/gu, value => order.get(value) ?? value));
  };
  assert.deepEqual(await shape(second), await shape(id));
  const { scene } = await f.ok(f.owner, `/api/templates/${id}`);
  assert.equal(scene.objects.length, content.objects.length);
  assert.match(JSON.stringify(scene.textFormats), /#fff59d/u);
  for (const part of ['textFormats', 'gridAreas', 'tableFields', 'tableTextFormats', 'stickyTags']) assert.equal(scene[part].length, content[part].length, part);
  // Le droit de créer dans l’espace reste vérifié.
  assert.equal((await f.call(f.outsider, '/api/templates/canevif.bilan-equipe/boards', 'POST', { name: 'Vu', spaceId: f.space.id })).status, 404);
});

test('un modèle livré arrive dans la langue de qui le pose, et le tableau créé la garde', async t => {
  const f = await workspace(t);
  const english = { 'X-Canevif-Language': 'en' };
  const path = '/api/templates/canevif.bilan-equipe';
  const named = async headers => (await f.ok(f.owner, '/api/templates', 'GET', undefined, headers)).templates.find(({ id }) => id === 'canevif.bilan-equipe');
  assert.equal((await named()).name, 'Bilan d’équipe');
  assert.equal((await named(english)).name, 'Team retrospective');
  assert.equal('translations' in await named(english), false);
  // Une langue inconnue, ou un nom hérité, donne le français.
  const texts = ({ objects }) => objects.map(({ text }) => text).filter(Boolean);
  for (const language of ['', 'xx', 'EN', 'constructor', '__proto__', '../en']) {
    const unknown = { 'X-Canevif-Language': language };
    assert.equal((await named(unknown)).name, 'Bilan d’équipe', language);
    assert.ok(texts((await f.ok(f.owner, path, 'GET', undefined, unknown)).scene).includes('Ce que nous avons appris'), language);
  }
  const { board: plain } = await f.ok(f.owner, `${path}/boards`, 'POST', { name: 'Bilan' }, { 'X-Canevif-Language': '__proto__' });
  const french = await f.open(f.owner, plain.id);
  await french.live.close();
  assert.ok(JSON.stringify(french.snapshot).includes('Ce que nous avons appris'));
  assert.ok(texts((await f.ok(f.owner, path, 'GET', undefined, english)).scene).includes('What we learned'));
  assert.ok(texts((await f.ok(f.owner, path)).scene).includes('Ce que nous avons appris'));
  const { board } = await f.ok(f.owner, `${path}/boards`, 'POST', { name: 'Retro' }, english);
  const { live, snapshot } = await f.open(f.owner, board.id);
  await live.close();
  assert.ok(JSON.stringify(snapshot).includes('What we learned') && !JSON.stringify(snapshot).includes('Ce que nous avons appris'));
});

test('fond de texte, liens internes et travail en groupes', async t => {
  const f = await workspace(t);
  const title = { id: randomUUID(), type: 'text', x: 0, y: -80, w: 300, h: 40, text: 'Titre', fontSize: 28 };
  const zone = { id: randomUUID(), type: 'frame', x: 0, y: 0, w: 400, h: 300, text: 'Groupe 1' };
  const second = { ...zone, id: randomUUID(), x: 500, text: 'Groupe 2' };
  const boardId = await f.personal(f.owner, [title, zone, second]);
  const link = target => `${f.app.url}/?board=${target}`;
  f.sql(db => {
    const row = db.prepare('SELECT payload, created_revision FROM board_objects WHERE board_id = ? AND id = ?').get(boardId, title.id);
    db.prepare('UPDATE board_objects SET payload = ? WHERE board_id = ? AND id = ?').run(JSON.stringify({ ...JSON.parse(row.payload), linkUrl: link(boardId) }), boardId, title.id);
    db.prepare('INSERT INTO board_text_backgrounds (board_id, object_id, generation, applied_revision, color) VALUES (?, ?, ?, 0, ?)').run(boardId, title.id, row.created_revision, '#ffe08a');
  });
  const { live, snapshot } = await f.open(f.owner, boardId);
  const rooms = [zone, second].map(({ id, text }) => ({ frameId: id, name: text }));
  const { session } = await live.answer({ type: 'breakout-start', draftScope: snapshot.draftScope, rooms, assignments: [] },
    event => event.type === 'breakout-state' && event.session !== null);
  refused(await f.publish(f.owner, boardId), 409, 'template_private_round');
  await live.answer({ type: 'breakout-stop', draftScope: snapshot.draftScope, id: session.id }, event => event.type === 'breakout-state' && event.session === null);

  const { id } = (await f.publish(f.owner, boardId)).data.template;
  const { board } = await f.ok(f.owner, `/api/templates/${id}/boards`, 'POST', { name: 'Neuf' }, { Origin: f.app.url });
  const copy = (await f.ok(f.owner, `/api/boards/${board.id}`)).objects.find(({ type }) => type === 'text');
  assert.equal(copy.linkUrl, link(board.id));
  assert.deepEqual(f.sql(db => db.prepare('SELECT object_id, color FROM board_text_backgrounds WHERE board_id = ?').all(board.id)).map(({ object_id, color }) => [object_id, color]), [[copy.id, '#ffe08a']]);
});

test('le journal garde chaque geste d’un administrateur sur le modèle d’un autre, et ce qui sort de l’espace', async t => {
  const f = await workspace(t);
  const to = { organizationId: f.organization.id };
  const source = await f.personal(f.member, [note()]);
  const ids = [];
  for (let index = 0; index < 2; index += 1) ids.push((await f.publish(f.member, source, to)).data.template.id);
  await f.ok(f.other, `/api/templates/${ids[0]}/boards`, 'POST', { name: 'Chez moi' });
  await f.ok(f.other, `/api/templates/${ids[0]}/boards`, 'POST', { name: 'Dans l’espace', spaceId: f.space.id });
  await f.ok(f.admin, `/api/templates/${ids[0]}`, 'PATCH', { name: 'Renommé', category: 'ideas' });
  for (const id of ids) await f.ok(f.admin, `/api/templates/${id}`, 'DELETE');
  const lines = f.sql(db => db.prepare("SELECT type, actor_id, subject_id FROM organization_audit WHERE type LIKE 'board.template_%' OR type = 'board.content_saved' ORDER BY ordinal").all());
  assert.deepEqual(lines.map(({ type, actor_id, subject_id }) => [type.slice(6), actor_id, subject_id]), [
    ['template_published', f.member.id, null], ['content_saved', f.other.id, null], ['template_updated', f.admin.id, f.member.id],
    ['template_removed', f.admin.id, f.member.id], ['template_removed', f.admin.id, f.member.id]]);
});

test('une longue chaîne de liaisons part d’un seul passage, et un tableau trop grand est refusé avant sa lecture', async t => {
  const video = { id: 'video', type: 'video', x: 0, y: 0, w: 10, h: 10 };
  const chain = Array.from({ length: 10_000 }, (_, index) => ({ id: `lien-${index}`, type: 'connector', x: 0, y: 0, w: 10, h: 0, fromId: index === 9_999 ? 'video' : `lien-${index + 1}` }));
  const objects = [...chain, note('Seul', { groupId: 'groupe' }), { ...video, groupId: 'groupe' }];
  const started = performance.now();
  const { scene, omitted } = templateScene({ objects, textFormats: [], layouts: [], tableTextFormats: [], stickyTags: [], textBackgrounds: [] }, ({ type }) => type === 'video');
  assert.ok(performance.now() - started < 1_000);
  assert.equal(omitted, 10_001);
  assert.deepEqual(scene.objects.map(({ text, groupId }) => [text, groupId]), [['Seul', undefined]]);
  const f = await workspace(t);
  // Refusé après lecture, le message donnerait le nombre d’objets.
  const large = await f.publish(f.owner, await f.personal(f.owner, Array.from({ length: 2_001 }, () => note())));
  refused(large, 413, 'template_too_large');
  assert.match(large.data.message, /réunit trop d’objets/u);
});

test('favoris : gardés par compte, oubliés avec le modèle', async t => {
  const f = await workspace(t);
  const { id } = (await f.publish(f.owner, await f.personal(f.owner, [note()]))).data.template;
  const put = (person, key, method = 'PUT') => f.ok(person, `/api/templates/${key}/favorite`, method);
  await put(f.owner, 'canevif.bilan-equipe');
  await put(f.owner, id);
  await put(f.owner, id);
  assert.deepEqual((await f.list(f.owner)).favorites, [id, 'canevif.bilan-equipe']);
  assert.deepEqual((await f.list(f.member)).favorites, []);
  await f.ok(f.owner, `/api/templates/${id}`, 'DELETE');
  assert.deepEqual((await f.list(f.owner)).favorites, ['canevif.bilan-equipe']);
  await put(f.owner, 'canevif.bilan-equipe', 'DELETE');
  assert.deepEqual((await f.list(f.owner)).favorites, []);
});

test('les plafonds annoncés tiennent', async t => {
  const f = await workspace(t);
  const boardId = await f.personal(f.owner, [note()]);
  refused(await f.publish(f.owner, await f.personal(f.owner, Array.from({ length: 201 }, () => note()))), 413, 'template_too_large');
  const { id } = (await f.publish(f.owner, boardId)).data.template;
  const fill = (prefix, count) => f.sql(db => {
    const source = `template:user:${f.owner.id}:${id.slice(5)}`;
    for (let index = 0; index < count; index += 1) {
      const target = `${prefix}:${randomUUID()}`;
      db.prepare('INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived) SELECT ?, name, owner_id, created_at, updated_at, thumbnail_color, archived FROM boards WHERE id = ?').run(target, source);
      db.prepare('INSERT INTO board_objects (board_id, id, payload, created_revision) SELECT ?, id, payload, 0 FROM board_objects WHERE board_id = ?').run(target, source);
    }
  });
  fill(`template:user:${f.owner.id}`, templateLimits.personal - 1);
  refused(await f.publish(f.owner, boardId), 409, 'templates_full');
  fill(`template:space:${f.organization.id}`, templateLimits.spaceEach);
  refused(await f.publish(f.owner, boardId, { organizationId: f.organization.id }), 409, 'templates_full');
  assert.equal((await f.publish(f.member, await f.shared(f.member), { organizationId: f.organization.id })).status, 201);
});

test('un tableau d’images trop lourd est refusé sur son poids, sans être relevé', async t => {
  const f = await workspace(t);
  const boardId = await f.personal(f.owner, [note()]);
  f.sql(db => {
    const { payload } = db.prepare('SELECT payload FROM board_objects WHERE board_id = ?').get(boardId);
    const columns = db.prepare("SELECT name FROM pragma_table_info('board_objects')").all().map(({ name }) => name);
    const copy = db.prepare(`INSERT INTO board_objects (${columns.join(', ')}) SELECT ${columns.map(name => name === 'id' || name === 'payload' ? '?' : name).join(', ')} FROM board_objects WHERE board_id = ? LIMIT 1`);
    for (let index = 0; index < 36; index += 1) {
      const id = randomUUID();
      copy.run(...columns.filter(name => name === 'id' || name === 'payload').map(name => name === 'id' ? id : JSON.stringify({ ...JSON.parse(payload), id, text: 'x'.repeat(700_000) })), boardId);
    }
  });
  const { status, data } = await f.publish(f.owner, boardId);
  assert.deepEqual([status, data.message], [413, 'Le contenu de ce tableau est trop lourd. Un modèle ne peut pas dépasser 6 Mo.']);
});

test('modifier un modèle en boucle ne chasse pas du journal un modèle retiré', async t => {
  const f = await workspace(t);
  const to = { organizationId: f.organization.id };
  const { id } = (await f.publish(f.member, await f.personal(f.member, [note()]), to)).data.template;
  await f.ok(f.admin, `/api/templates/${id}`, 'DELETE');
  f.sql(db => db.prepare(`WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n WHERE i < 10050)
    INSERT INTO organization_audit (id, organization_id, type, actor_id, created_at) SELECT 'boucle-' || i, ?, 'board.template_updated', ?, ? FROM n`)
    .run(f.organization.id, f.admin.id, new Date().toISOString()));
  const other = (await f.publish(f.member, await f.personal(f.member, [note()]), to)).data.template.id;
  await f.ok(f.admin, `/api/templates/${other}`, 'PATCH', { name: 'Renommé', category: 'ideas' });
  const { events } = await f.ok(f.owner, `/api/organizations/${f.organization.id}/audit?type=board.template_removed`);
  assert.deepEqual(events.map(({ actorId }) => actorId), [f.admin.id]);
});
