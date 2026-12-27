/** Décor des essais de droits : une organisation, un tableau rangé dedans et une personne de chaque sorte, sur un vrai serveur jetable. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { installAdministration } from './contracts.mjs';
import { pixel, sticky, visitorServer } from './visitor-guests.mjs';
import { openShared } from '../../server/database.mjs';
import { manageAdministrators } from '../../server/manage-accounts.mjs';
import { encodeBoardDocument } from '../../server/board-document.mjs';
import { createStore } from '../../server/store.mjs';
import { serializeTableText } from '../../server/table-text.mjs';

export async function createAccessWorld(t) {
  // Le décor fait en une minute ce qu’une personne ferait en une heure : l’horloge des limites avance pour lui, elles ne sont pas le sujet ici.
  const { now } = performance;
  let ahead = 0;
  t.mock.method(performance, 'now', () => now.call(performance) + ahead);
  const counters = openShared('').constructor.prototype;
  for (const name of ['take', 'charge']) {
    const { [name]: original } = counters;
    t.mock.method(counters, name, function counted(key, options) { return original.call(this, Buffer.concat([key, Buffer.from(String(ahead))]), options); });
  }
  const server = await visitorServer(t, { prepare: path => { createStore(path).close(); installAdministration(path, { application: true }); } });
  const db = server.database();
  t.after(() => db.close());
  const names = ['holder', 'administrator', 'owner', 'facilitator', 'editor', 'commenter', 'viewer', 'member', 'stranger', 'application', 'suspended', 'closed'];
  const people = Object.fromEntries(await Promise.all(names.map(async name => [name, await server.account(name)])));
  const ok = async (who, path, method = 'GET', body, headers) => {
    const answer = await server.call(path, { ...people[who], method, body, headers });
    assert.ok(answer.status < 300, `${who} ${method} ${path} : ${answer.status} ${JSON.stringify(answer.data)}`);
    return answer.data;
  };
  const { organization } = await ok('holder', '/api/organizations', 'POST', { name: 'Espace de recette' });
  for (const name of names.filter(name => !['holder', 'stranger', 'application', 'closed'].includes(name))) {
    db.prepare('INSERT INTO organization_members (organization_id, user_id, role) VALUES (?, ?, ?)').run(organization.id, people[name].account, 'member');
  }
  const draft = async boardId => (await ok('owner', `/api/boards/${boardId}`)).draftScope;
  await ok('holder', `/api/organizations/${organization.id}/visitor-link-policy`, 'PUT', { mode: 'contribute', expectedVersion: 0, allowedLabelIds: [], unclassified: true });
  const { space } = await ok('holder', `/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Salon de recette' });
  await ok('holder', `/api/organizations/${organization.id}/administrators/${people.administrator.account}`, 'PUT', { role: 'administrator', expectedRole: 'member' });
  // Un second salon pour les routes de salon : la personne `member` y entre, sans atteindre pour autant le tableau.
  const { space: room } = await ok('holder', `/api/organizations/${organization.id}/spaces`, 'POST', { name: 'Salon ouvert à une membre' });
  await ok('holder', `/api/spaces/${room.id}/members/${people.member.account}`, 'PUT', { role: 'viewer', expectedRole: null });
  await ok('holder', `/api/spaces/${space.id}/members/${people.owner.account}`, 'PUT', { role: 'editor', expectedRole: null });
  const email = who => db.prepare('SELECT email FROM users WHERE id = ?').get(people[who].account).email;
  manageAdministrators(server.path, { email: email('application') });

  const ids = { org: organization.id, room: room.id, place: space.id, group: randomUUID(), missing: randomUUID(), witness: encodeURIComponent(`"linked-${'0'.repeat(64)}"`), link: randomUUID(), request: randomUUID(), comment: randomUUID(),
    version: randomUUID(), replay: randomUUID(), file: randomUUID(), member: people.member.account, editor: people.editor.account, administrator: people.administrator.account, address: encodeURIComponent(email('viewer')) };
  /** Un tableau neuf rangé dans l’espace, avec une personne de chaque rôle et un objet de chaque sorte utile. */
  async function board() {
    ahead += 61_000;
    const at = (x, extra) => ({ id: randomUUID(), x, y: 0, w: 300, h: 200, ...extra });
    const objects = { note: sticky(0, 0, { text: 'note à lire' }), second: sticky(200, 0, { text: 'seconde note' }), frame: at(400, { type: 'frame', text: 'Zone' }),
      table: at(800, { type: 'table', text: serializeTableText([['A', 'B'], ['1', '2']]) }), document: at(1200, { type: 'document', text: encodeBoardDocument({ title: 'Titre', blocks: [{ id: randomUUID(), kind: 'paragraph', text: 'Texte à lire' }] }) }), image: at(1600, { type: 'image', url: pixel }) };
    const id = await server.board(people.owner, 'Tableau de recette', Object.values(objects));
    let draftScope = await draft(id);
    const destination = { destinationSpaceId: space.id, draftScope };
    const { preview } = await ok('owner', `/api/boards/${id}/space-move/preview`, 'POST', destination);
    await ok('owner', `/api/boards/${id}/space-move`, 'POST', { ...destination, previewToken: preview.previewToken ?? preview.token });
    for (const [who, role] of [['facilitator', 'editor'], ['editor', 'editor'], ['commenter', 'commenter'], ['viewer', 'viewer'], ['administrator', 'editor'], ['suspended', 'editor']]) {
      if (who === 'suspended' && retired) continue;
      await ok('owner', `/api/boards/${id}/share/members`, 'POST', { userId: people[who].account, role });
    }
    await ok('owner', `/api/boards/${id}/facilitators/${people.facilitator.account}`, 'PUT', { facilitator: true });
    return { board: id, objects, ...Object.fromEntries(Object.entries(objects).map(([name, object]) => [name, object.id])) };
  }
  let retired = false;
  Object.assign(ids, await board());
  retired = true;
  await ok('application', `/api/application/accounts/${people.suspended.account}/suspension`, 'PUT', { suspended: true });
  await ok('closed', '/api/auth/logout', 'POST', {});

  const fill = (value, known = ids, who = 'nobody') => value.replaceAll(/\{(\w+)\}/gu, (_, name) => { if (name === 'account') return people[who]?.account ?? ids.missing;
    assert.ok(known[name], `identifiant inconnu : ${name}`); return known[name]; });
  /** Joue une route pour une personne ; `nobody` n’envoie aucun témoin. */
  const play = (who, method, path, body, known) => server.call(fill(path, known, who), { ...people[who], ...strangers[who], method, headers: strangers[who]?.headers ?? (people[who] && { 'X-Canevif-Draft-Scope': scopes[who] ?? ids.missing, ...(path.includes('/attachment') && { 'If-Match': '"1"' }) }),
    body: ['GET', 'HEAD'].includes(method) ? undefined : typeof body === 'function' ? body({ scope: scopes[who] ?? randomUUID(), ids: known ?? ids, object: (known ?? ids).objects.note }) : body });
  /** Un visiteur et un connecteur valables, sur un tableau personnel : ailleurs que sur leurs propres routes, ils ne sont personne. */
  const personal = await server.board(people.stranger, 'Tableau personnel', []);
  const visit = await server.guest(await server.link(people.stranger, personal));
  const grant = await ok('stranger', `/api/boards/${personal}/read-grants`, 'POST', { label: 'Lecture', lifetime: '1h' });
  const strangers = { visitor: { cookie: visit.cookie }, connector: { headers: { Authorization: `Bearer ${grant.token}` } } };
  const scopes = {};
  const readScopes = async (known = ids) => { for (const who of names) scopes[who] = db.prepare('SELECT draft_scope FROM board_draft_scopes WHERE board_id = ? AND user_id = ?').get(known.board, people[who].account)?.draft_scope; };
  await readScopes();
  let renewed;
  /** Un tableau neuf ; le précédent s’archive, un salon n’en garde qu’un nombre limité. */
  const renew = async () => {
    if (renewed) await server.call(`/api/boards/${renewed.board}`, { ...people.owner, method: 'DELETE' });
    renewed = { ...ids, ...await board() };
    await readScopes(renewed);
    return renewed;
  };
  /** Ce qu’un refus ne doit pas changer. */
  const state = async () => ({ counts: Object.fromEntries(['boards', 'board_members', 'board_invites', 'board_objects', 'comments', 'board_versions', 'organization_members', 'private_spaces', 'private_space_members', 'sessions', 'board_visitor_links', 'organization_invites']
    .map(name => [name, db.prepare(`SELECT count(*) AS total FROM ${name}`).get().total])), board: (await server.call(`/api/boards/${ids.board}`, people.owner)).data, spaces: await ok('holder', `/api/organizations/${organization.id}/spaces`) });
  const skip = () => { ahead += 61_000; };
  return { skip, server, db, people, ids, scopes, ok, readScopes, renew, state, play, email };
}
