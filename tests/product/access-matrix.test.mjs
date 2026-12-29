/** Chaque route du serveur, jouée par chaque sorte de personne : `tests/support/access-table.mjs` dit qui passe. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { test } from 'node:test';
import { accountRoutes, applicationRoutes, boardRoutes, bodies, openRoutes, spaceRoutes } from '../support/access-table.mjs';
import { create, sticky, visitorServer } from '../support/visitor-guests.mjs';
import { createAccessWorld } from '../support/access-world.mjs';

// Tout ce qui s’active par réglage : une route éteinte ne prouverait rien.
for (const name of ['ACTIVITY_AUDIENCE', 'AUDIENCE_QUIZ_RANKING', 'BOARD_NOTE_API', 'VERSION_EMBEDS', 'LIVE_BOARD_EMBEDS']) process.env[`CANEVIF_${name}`] = '1';
// Un modèle réglé, à une adresse muette : seul le droit s’essaie ici.
Object.assign(process.env, { CANEVIF_AI_BASE_URL: 'http://127.0.0.1:9/v1', CANEVIF_AI_MODEL: 'muet' });

const withoutSession = ['nobody', 'closed', 'suspended', 'visitor', 'connector'];
const ladders = {
  board: ['stranger', 'application', 'member', 'viewer', 'commenter', 'editor', 'facilitator', 'owner', 'steward'],
  space: ['stranger', 'application', 'member', 'administrator', 'holder'],
  account: ['stranger'],
  application: ['stranger', 'holder', 'application'],
};
const lines = [['board', boardRoutes], ['space', spaceRoutes], ['account', accountRoutes, 'account'], ['application', applicationRoutes, 'application']]
  .flatMap(([kind, text, only]) => text.trim().split('\n').map(line => { const [method, path, least = only] = line.split(' '); return { kind, method, path, least }; }));
/** Ce que répond le serveur à qui n’a pas le droit, par opposition au refus d’un contenu périmé ou absent. */
const barred = new Set(['unauthorized', 'forbidden', 'board_not_found', 'organization_not_found', 'space_not_found', 'guest_forbidden']);

/** Admis, et pourtant ce code : l’état demandé n’existe pas dans le décor. */
const absent = new Set(['POST /api/boards/{board}/general-access', 'POST /api/boards/{board}/restore',
  'PUT /api/organizations/{org}/retention/{board}', 'GET /api/boards/archived/{missing}']);

/** Éteintes dans ce décor, pour tout le monde : leurs droits s’essaient ailleurs. */
const off = new Map([
  ['POST /api/boards/{board}/share', 'invite_required'], // Remplacée par les invitations, en HTTPS : collaboration.
  ['POST /api/boards/{board}/attachments/{file}', 'not_found'], // Transcription : attachment-transcription.
  ...['GET /api/boards/{board}/object-lock?v3-release=1', 'GET /api/boards/{board}/object-lock/{note}?v3=1', 'PUT /api/boards/{board}/object-lock/{note}?v3=1', 'PUT /api/boards/{board}/object-lock?facilitator=3']
    .map(route => [route, /release/u.test(route) ? 'facilitator_lock_v3_unavailable' : 'facilitator_lock_v3_placement_unavailable']), // facilitator-lock-v3-*.
]);
/** Un refus nomme le droit qui manque, ou cache le tableau, l’espace ou l’administration : « objet introuvable » ne prouverait rien. */
const refuses = ({ kind, method, path }, status, code) => [403, 404].includes(status)
  && (method === 'HEAD' || barred.has(code) || /_facilitator_required$|_owner_only$/u.test(code) || kind === 'application' && code === 'not_found' || off.get(`${method} ${path}`) === code);

test('aucune route ne sert qui n’y a pas droit, et chacune sert le moindre rôle admis', { timeout: 300_000 }, async t => {
  const world = await createAccessWorld(t);
  const faults = [];
  const play = async (who, { method, path }, ids) => world.play(who === 'steward' ? 'administrator' : who, method, path, bodies[`${method} ${path}`] ?? {}, ids);
  const reaching = ({ kind, least }) => { const ladder = ladders[kind].filter(name => name !== 'steward' || least === 'steward'); return least === 'account' ? ladder : ladder.slice(ladder.indexOf(least)); };
  // Les refus d’abord, sur le même décor : aucun ne doit rien y changer.
  const before = await world.state();
  for (const line of lines) {
    for (const who of withoutSession) {
      const { status } = await play(who, line);
      if (status !== 401) faults.push(`${who} · ${line.method} ${line.path} : ${status}`);
    }
    const admitted = reaching(line);
    for (const who of ladders[line.kind].filter(name => name !== 'steward' && !admitted.includes(name))) {
      const { status, data } = await play(who, line);
      if (!refuses(line, status, data?.code)) faults.push(`${who} · ${line.method} ${line.path} : ${status} ${data?.code ?? ''}`);
    }
  }
  assert.deepEqual(faults, []);
  assert.deepEqual(await world.state(), before, 'un refus a écrit');
  // Puis le moindre rôle admis et le plus haut, chacun sur un tableau neuf quand il écrit.
  for (const line of lines) {
    const admitted = reaching(line), writes = line.kind === 'board' && !['GET', 'HEAD'].includes(line.method);
    for (const who of new Set([admitted[0], admitted.at(-1)])) {
      const ids = writes ? await world.renew() : undefined;
      if (!ids) await world.readScopes();
      const { status, data } = await play(who, line, ids);
      if (status >= 500 && data?.code !== 'ai_unavailable' || status === 401 || data?.code === 'write_scope_changed' || line.method !== 'HEAD' && refuses(line, status, data?.code) && !absent.has(`${line.method} ${line.path}`) && !off.has(`${line.method} ${line.path}`)) faults.push(`${who} · ${line.method} ${line.path} : ${status} ${data?.code ?? ''}`);
    }
  }
  assert.deepEqual(faults, []);
});

test('chaque route écrite dans le serveur est rangée dans la table', () => {
  const folder = new URL('../../server/', import.meta.url);
  const sources = ['index.mjs', ...readdirSync(folder).filter(name => name.endsWith('-http.mjs'))].map(name => readFileSync(new URL(name, folder), 'utf8'));
  const routes = new Set([...lines.map(({ path }) => path.replace(/[?#].*/u, '')), ...openRoutes.trim().split('\n')]);
  const known = (start, section) => [...routes].some(route => route === `${start}/${section}` || route.startsWith(`${start}/${section}/`));
  // Les adresses entières.
  const written = new Set(sources.flatMap(text => [...text.matchAll(/'(\/api\/[a-z0-9/-]*[a-z])'/gu)].map(([, path]) => path)));
  assert.ok(written.size > 40, String(written.size));
  assert.deepEqual([...written].filter(path => !routes.has(path)), []);
  // Les rubriques d’une expression : `/^\/api\/boards\/([^/]+)(?:\/(share|invite|…))`.
  const sections = {};
  for (const [, start, list] of sources[0].matchAll(/\/\^\\\/api\\\/(boards|organizations|spaces)\\\/\(\[\^\/\]\+\)\(?(?:\?:)?\\\/\(([a-z|-]+)\)/gu)) {
    sections[start] ??= new Set();
    for (const name of list.split('|')) sections[start].add(name);
  }
  assert.ok(sections.boards.size > 60 && sections.organizations.size > 20 && sections.spaces.size > 4, JSON.stringify(Object.entries(sections).map(([name, { size }]) => [name, size])));
  const starts = { boards: '/api/boards/{board}', organizations: '/api/organizations/{org}', spaces: '/api/spaces/{room}' };
  for (const [name, found] of Object.entries(sections)) assert.deepEqual([...found].filter(section => !known(starts[name], section)), [], name);
  // Les rubriques du tableau servies une à une, et leurs méthodes.
  const cases = sources[0].slice(sources[0].indexOf('switch (section)'), sources[0].indexOf('let leaving = false')).split(/\n(?=      case )/u).slice(1);
  let names = [];
  for (const part of cases) {
    const name = /^      case (?:'([a-z-]+)'|undefined)/u.exec(part);
    names.push(name[1]);
    if (/^[^\n]*$/u.test(part.trimEnd())) continue;
    for (const section of names) {
      const at = section ? `/api/boards/{board}/${section}` : '/api/boards/{board}';
      const mine = lines.filter(({ path }) => { const bare = path.replace(/[?#].*/u, ''); return bare === at || section && bare.startsWith(`${at}/`); }).map(({ method }) => method);
      const used = new Set([...part.matchAll(/method [!=]== '([A-Z]+)'/gu), ...part.matchAll(/'(GET|HEAD|POST|PUT|PATCH|DELETE)'(?=[,\]])/gu)].map(([, method]) => method));
      assert.deepEqual([...used].filter(method => !mine.includes(method)), [], at);
    }
    names = [];
  }
  // Un nom de rubrique d’administration générale.
  const application = readFileSync(new URL('application-administration-http.mjs', folder), 'utf8');
  for (const [, section] of application.matchAll(/section === '([a-z-]+)'/gu)) assert.ok(known('/api/application', section), section);
});

test('un lien de visite et un jeton de connecteur n’ouvrent que leurs routes, et plus rien une fois finis', { timeout: 60_000 }, async t => {
  const server = await visitorServer(t);
  const owner = await server.account('Nour'), secret = 'Contenu du tableau';
  const db = server.database();
  t.after(() => db.close());
  // Un seul lien à la fois par tableau : chacun a le sien.
  const visit = async (role = 'contribute') => {
    const boardId = await server.board(owner, 'Tableau visité', [sticky(0, 0, { text: secret })]);
    const link = await server.link(owner, boardId, role);
    return { boardId, link, ...await server.guest(link, { contributes: role === 'contribute' }) };
  };
  const [reader, contributor, left, expired, withdrawn] = [await visit('read'), await visit(), await visit(), await visit(), await visit()];
  assert.equal((await server.call('/api/visitors/session', { method: 'DELETE', ...left })).status, 200);
  db.prepare('UPDATE board_visitor_links SET expires_at = ? WHERE id = ?').run(Date.now() - 1, expired.link.id);
  db.prepare('UPDATE board_visitor_sessions SET expires_at = ? WHERE link_id = ?').run(Date.now() - 1, expired.link.id);
  assert.equal((await server.call(`/api/boards/${withdrawn.boardId}/visitor-link/${withdrawn.link.id}`, { ...owner, method: 'DELETE' })).status, 200);
  const note = { id: randomUUID(), kind: 'edit', operations: [create(sticky(300, 0))] };
  const asked = { board: ['GET', '/board'], notes: ['POST', '/notes', () => ({ ...note, id: randomUUID(), operations: [create(sticky(300, 0))] })], voting: ['GET', '/voting'], history: ['GET', '/voting/history'],
    presentation: ['GET', '/presentation'], comments: ['GET', '/comments?objectId=x&createdRevision=0'], comment: ['POST', '/comments', () => ({ id: randomUUID(), objectId: 'x', createdRevision: 0, text: 'Un avis' })] };
  const statuses = async (who, headers = who.headers) => Object.fromEntries(await Promise.all(Object.entries(asked).map(async ([name, [method, path, body]]) => {
    const { status, data } = await server.call(`/api/visitors${path}`, { cookie: who.cookie, headers, method, body: body?.() });
    if (![reader, contributor].some(({ cookie }) => cookie === who.cookie)) assert.ok(!JSON.stringify(data).includes(secret), name);
    return [name, status];
  })));
  assert.deepEqual(await statuses(contributor), { board: 200, notes: 200, voting: 200, history: 200, presentation: 200, comments: 403, comment: 403 });
  assert.deepEqual(await statuses(reader, { ...reader.headers, 'X-Canevif-Visit-Scope': contributor.headers['X-Canevif-Visit-Scope'] }),
    { board: 200, notes: 403, voting: 401, history: 401, presentation: 401, comments: 401, comment: 401 });
  const nothing = Object.fromEntries(Object.keys(asked).map(name => [name, 401]));
  for (const [name, who] of Object.entries({ left, expired, withdrawn, nobody: { headers: contributor.headers }, member: { cookie: owner.cookie, headers: contributor.headers } })) {
    assert.deepEqual(await statuses(who), nothing, name);
  }

  const { boardId } = reader, grants = `/api/boards/${boardId}`, foreign = contributor.boardId;
  const issue = async kind => { const { status, data } = await server.call(`${grants}/${kind}-grants`, { ...owner, method: 'POST', body: { label: kind, lifetime: '1h' } }); assert.equal(status, 201, data.code); return data; };
  const [read, notes, revoked] = [await issue('read'), await issue('note'), await issue('read')];
  assert.equal((await server.call(`${grants}/read-grants/${revoked.grant.id}`, { ...owner, method: 'DELETE' })).status, 200);
  const connector = async (token, board = boardId, headers = token && { Authorization: `Bearer ${token}` }) => {
    const id = randomUUID();
    const said = await Promise.all([['GET', ''], ['GET', `/${board}`], ['GET', `/${board}/items`], ['GET', `/${board}/changes`], ['POST', `/${board}/sticky-notes`, { text: 'Par connecteur', x: 0, y: 500 }]]
      .map(([method, path, body]) => server.call(`/api/v1/boards${path}`, { method, body, headers: { ...headers, ...(body && { 'Idempotency-Key': id }) } })));
    if (token !== read.token || board !== boardId) assert.ok(!JSON.stringify(said.map(({ data }) => data)).includes(secret));
    return said.map(({ status }) => status);
  };
  const refused = [401, 401, 401, 401, 401];
  assert.deepEqual(await connector(read.token), [200, 200, 200, 200, 401]);
  assert.deepEqual(await connector(notes.token), [401, 401, 401, 401, 201]);
  assert.deepEqual(await connector(read.token, foreign), [200, 404, 404, 404, 401], 'un autre tableau du même propriétaire');
  assert.deepEqual(await connector(notes.token, foreign), [401, 401, 401, 401, 404]);
  assert.deepEqual(await connector(revoked.token), refused);
  assert.deepEqual(await connector(), refused);
  assert.deepEqual(await connector('x'.repeat(43)), refused);
  assert.deepEqual(await connector(undefined, boardId, { Cookie: owner.cookie }), refused, 'une session de membre');
});
