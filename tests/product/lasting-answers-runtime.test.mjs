import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { request as httpRequest } from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { WebSocket } from 'ws';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://visites.example.test:8443';
const { host } = new URL(origin);
const environment = { MONAPP_PUBLIC_ORIGIN: origin, MONAPP_VISITOR_LINKS: '1', MONAPP_VISITOR_CONTRIBUTION: '1' };

/** Un service entier. Une demande `x-essai-lent` reçoit sa réponse sans que le réseau la prenne, comme un client qui ne lit plus. */
async function fixture(t) {
  const database = await temporaryDatabase();
  const saved = Object.keys(environment).map(name => [name, process.env[name]]);
  let app;
  try {
    Object.assign(process.env, environment);
    app = await startServer(database.path, { secureCookies: true });
  } finally {
    for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  }
  const slow = new Map();
  app.server.prependListener('request', (request, response) => {
    const name = request.headers['x-essai-lent'];
    if (!name) return;
    Object.assign(request.socket, { _writev: null, _write() {} });
    slow.set(name, response);
  });
  const { url } = app;
  const db = new DatabaseSync(database.path);
  t.after(async () => { db.close(); app.server.closeAllConnections(); await app.close(); await database.close(); });

  function ask(path, { cookie, account, visit, scope, method = 'GET', body, name } = {}) {
    const json = body && JSON.stringify(body);
    return httpRequest(url + path, { method, agent: false, headers: { Host: host, Origin: origin, ...cookie && { Cookie: cookie }, ...account && { 'X-MonApp-Account': account },
      ...visit && { 'X-MonApp-Visit': visit }, ...scope && { 'X-MonApp-Visit-Scope': scope }, ...name && { 'X-Essai-Lent': name },
      ...json && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) } } }).once('error', () => {}).end(json);
  }
  async function call(path, options) {
    const response = await new Promise((resolve, reject) => { ask(path, options).once('response', resolve).once('error', reject); });
    const raw = Buffer.concat(await Array.fromAsync(response)).toString('utf8');
    assert.ok(response.statusCode < 300, `${path} : ${response.statusCode} ${raw}`);
    return { data: raw && JSON.parse(raw), cookie: response.headers['set-cookie']?.[0].split(';')[0] };
  }
  const until = async ready => { for (const end = performance.now() + 5000; !ready();) { assert.ok(performance.now() < end, 'trop long'); await new Promise(resolve => setTimeout(resolve, 20)); } };
  return {
    call, url,
    created: id => db.prepare('SELECT created_revision FROM board_objects WHERE id = ? LIMIT 1').get(id).created_revision,
    joins: (board, person) => db.prepare("INSERT INTO board_members (board_id, user_id, role) VALUES (?, ?, 'viewer')").run(board, person.account),
    async account(name) {
      const { data, cookie } = await call('/api/auth/register', { method: 'POST', body: { name, email: `${randomUUID()}@example.test`, password: `Qa-${randomUUID()}` } });
      return { account: data.user.id, cookie };
    },
    /** Réponses entières, prêtes, mais pas encore parties. */
    async slow(person, paths) {
      const answers = {};
      for (const path of paths) {
        const name = randomUUID();
        ask(path, { ...person, name });
        await until(() => slow.get(name)?.writableEnded);
        const response = answers[path] = slow.get(name);
        assert.ok(response.statusCode < 300, `${path} : ${response.statusCode}`);
        assert.equal(response.writableFinished, false, path);
      }
      return answers;
    },
  };
}

const kept = answers => Object.entries(answers).filter(([, { destroyed }]) => !destroyed).map(([path]) => path);
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const note = (id, text) => ({ id, type: 'sticky', x: 0, y: 0, w: 120, h: 80, text });

test('un lien visiteur retiré arrête toutes ses réponses en route, sans toucher à celles d’une autre visite', async t => {
  const f = await fixture(t);
  const owner = await f.account('Nour');
  async function visit() {
    const { data: { board } } = await f.call('/api/boards/import', { ...owner, method: 'POST', body: { name: 'Atelier', objects: [note('idee', 'Idée')] } });
    const link = `/api/boards/${board.id}/visitor-link`;
    const { data: { link: { id }, token } } = await f.call(link, { ...owner, method: 'POST', body: { durationHours: 1, role: 'contribute', noteComments: true } });
    const { cookie } = await f.call('/api/visitors/redeem', { method: 'POST', body: { token } });
    const scope = await new Promise((resolve, reject) => {
      const socket = new WebSocket(`${f.url.replace('http', 'ws')}/api/visitors/live`, { headers: { Host: host, Origin: origin, Cookie: cookie } });
      socket.once('error', reject);
      socket.once('open', () => socket.send(JSON.stringify({ type: 'join', linkId: id })));
      socket.once('message', raw => { resolve(JSON.parse(raw.toString()).scope); socket.close(); });
    });
    return { person: { cookie, visit: id, scope }, change: body => f.call(`${link}/${id}`, { ...owner, method: 'PATCH', body }), revoke: () => f.call(`${link}/${id}`, { ...owner, method: 'DELETE' }) };
  }
  const [gone, other] = [await visit(), await visit()];
  const paths = ['/api/visitors/board', '/api/visitors/voting', '/api/visitors/voting/history', '/api/visitors/presentation', `/api/visitors/comments?objectId=idee&createdRevision=${f.created('idee')}`];
  const lowered = await visit();
  const [cut, whole, less] = [await f.slow(gone.person, paths), await f.slow(other.person, paths), await f.slow(lowered.person, paths)];
  await pause(1500);
  assert.deepEqual([kept(cut), kept(whole)], [paths, paths]);
  await gone.revoke();
  await pause(1500);
  assert.deepEqual([kept(cut), kept(whole), kept(less)], [[], paths, paths]);
  // Les commentaires fermés, puis la lecture seule : chaque réponse s’arrête avec le droit qui la montrait.
  await lowered.change({ role: 'contribute', noteComments: false });
  await pause(1500);
  assert.deepEqual(kept(less), paths.slice(0, -1));
  await lowered.change({ role: 'read' });
  await pause(1500);
  assert.deepEqual([kept(less), kept(whole)], [paths.slice(0, 1), paths]);
});

test('perdre le tableau d’origine arrête la lecture de ses copies liées ; la réponse à une déconnexion part toujours', async t => {
  const f = await fixture(t);
  const [owner, luc, ana] = [await f.account('Nour'), await f.account('Luc'), await f.account('Ana')];
  const board = async (name, objects) => {
    const { id } = (await f.call('/api/boards/import', { ...owner, method: 'POST', body: { name, objects } })).data.board;
    for (const person of [luc, ana]) f.joins(id, person);
    return id;
  };
  const [source, copy] = [await board('Origine', [note('source', 'Ailleurs')]), await board('Copie', [])];
  const { data: { draftScope } } = await f.call(`/api/boards/${copy}`, owner);
  await f.call(`/api/boards/${copy}/synced-copies`, { ...owner, method: 'POST', body: { id: randomUUID(), sourceBoardId: source, sourceObjectId: 'source', draftScope, x: 0, y: 0 } });
  const paths = [`/api/boards/${copy}`, `/api/boards/${copy}/synced-copies`];
  const [cut, whole] = [await f.slow(luc, paths), await f.slow(ana, paths)];
  await f.call(`/api/boards/${source}/share?member=${luc.account}`, { ...owner, method: 'DELETE' });
  await pause(2000);
  assert.deepEqual([kept(cut), kept(whole)], [paths.slice(0, 1), paths]);

  const list = await f.slow(ana, ['/api/boards']);
  const goodbye = await f.slow({ ...ana, method: 'POST', body: {} }, ['/api/auth/logout']);
  await pause(2000);
  assert.deepEqual([kept(whole), kept(list), kept(goodbye)], [[], [], ['/api/auth/logout']]);
});
