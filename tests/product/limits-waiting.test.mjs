/** Une limite partagée se demande à la base : ce qui a changé pendant cette attente compte. */
import { sealedName } from '../../server/former-name.mjs';
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer, request as send } from 'node:http';
import { test } from 'node:test';
import { finishAttachmentTransfer } from '../../server/board-attachments-http.mjs';
import { SharedState } from '../../server/postgres/shared.mjs';
import { startServer, temporaryDatabase } from './support.mjs';

const origin = 'https://boards.example.test:8443';
const settings = { CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1', CANEVIF_VERSION_EMBEDS: '1' };

function call(app, path, { cookie, account, method = 'GET', body } = {}) {
  const json = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const request = send(app.url + path, { method, headers: { Host: new URL(origin).host, Origin: origin, ...(cookie && { Cookie: cookie }), ...(account && { 'X-Canevif-Account': account }),
      ...(json && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) }) } }, response => {
      let raw = '';
      response.setEncoding('utf8').on('data', chunk => { raw += chunk; }).on('end', () => {
        const type = response.headers['content-type'] ?? '';
        resolve({ status: response.statusCode, data: raw && type.startsWith('application/json') ? JSON.parse(raw) : raw, cookie: response.headers['set-cookie']?.[0].split(';')[0] });
      });
    });
    request.on('error', reject);
    request.end(json);
  });
}

async function fixture(t) {
  const database = await temporaryDatabase();
  const before = { ...process.env };
  Object.assign(process.env, settings);
  let app;
  try { app = await startServer(database.path, { secureCookies: true }); } finally { for (const name of Object.keys(settings)) if (before[name] === undefined) delete process.env[name]; else process.env[name] = before[name]; }
  t.after(async () => { await app.close(); await database.close(); });
  const password = randomUUID();
  const email = `${randomUUID()}@example.test`;
  const registered = await call(app, '/api/auth/register', { method: 'POST', body: { name: 'Nour', email, password } });
  assert.equal(registered.status, 201);
  const account = registered.data.user.id;
  const signIn = async () => (await call(app, '/api/auth/login', { method: 'POST', body: { email, password } })).cookie;
  return { app, account, signIn };
}

/** Retient la prochaine demande de part, joue `meanwhile`, puis la laisse passer. */
async function whileWaiting(t, start, meanwhile) {
  const { take } = SharedState.prototype;
  const arrived = Promise.withResolvers();
  const gate = Promise.withResolvers();
  t.mock.method(SharedState.prototype, 'take', async function held(...args) { arrived.resolve(); await gate.promise; return take.apply(this, args); });
  const answer = start();
  await arrived.promise;
  try { await meanwhile(); } finally { gate.resolve(); t.mock.restoreAll(); }
  return answer;
}

test('une session fermée pendant l’attente d’une limite n’écrit et ne lit plus rien', async t => {
  const { app, account, signIn } = await fixture(t);
  const cookie = await signIn();
  const mine = { cookie, account };
  const board = (await call(app, '/api/boards', { ...mine, method: 'POST', body: { name: 'Atelier' } })).data.board;
  const root = `/api/boards/${board.id}`;
  const version = await call(app, `${root}/versions`, { ...mine, method: 'POST', body: { name: 'Première' } });
  assert.equal(version.status, 201, JSON.stringify(version.data));
  const digest = createHash('sha256').update(`${sealedName}-version-embed\0`).update(randomBytes(32).toString('base64url')).digest('hex');
  const publication = { id: randomUUID(), versionId: version.data.version.id, parentOrigin: 'https://documents.example.test', days: 1, digest };
  const attempts = {
    lien: who => call(app, `${root}/visitor-link`, { ...who, method: 'POST', body: { durationHours: 1 } }),
    publication: who => call(app, `${root}/version-embed`, { ...who, method: 'POST', body: publication }),
    personnes: who => call(app, `${root}/people`, who),
  };
  for (const [name, attempt] of Object.entries(attempts)) {
    const stolen = { cookie: await signIn(), account };
    const answer = await whileWaiting(t, () => attempt(stolen), () => call(app, '/api/auth/logout', { ...stolen, method: 'POST', body: {} }));
    assert.equal(answer.status, 401, `${name} : ${JSON.stringify(answer.data)}`);
  }
  assert.equal((await call(app, `${root}/visitor-link`, mine)).data.link, null);
  assert.equal((await call(app, `${root}/version-embed`, mine)).data.embed, null);
  // La même attente, session gardée, aboutit.
  const kept = await whileWaiting(t, () => attempts.lien(mine), async () => {});
  assert.equal(kept.status, 201, JSON.stringify(kept.data));

  const { id } = kept.data.link;
  const stolen = { cookie: await signIn(), account };
  const changed = await whileWaiting(t, () => call(app, `${root}/visitor-link/${id}`, { ...stolen, method: 'PATCH', body: { role: 'contribute' } }), () => call(app, '/api/auth/logout', { ...stolen, method: 'POST', body: {} }));
  assert.equal(changed.status, 401);
  assert.notEqual((await call(app, `${root}/visitor-link`, mine)).data.link.role, 'contribute');
});

test('des lecteurs partis pendant l’attente ne gardent aucune place sur la publication intégrée', async t => {
  const { app, account, signIn } = await fixture(t);
  const mine = { cookie: await signIn(), account };
  const root = `/api/boards/${(await call(app, '/api/boards', { ...mine, method: 'POST', body: { name: 'Atelier' } })).data.board.id}`;
  const version = await call(app, `${root}/versions`, { ...mine, method: 'POST', body: { name: 'Première' } });
  const token = randomBytes(32).toString('base64url');
  const digest = createHash('sha256').update(`${sealedName}-version-embed\0`).update(token).digest('hex');
  const id = randomUUID();
  assert.equal((await call(app, `${root}/version-embed`, { ...mine, method: 'POST', body: { id, versionId: version.data.version.id, parentOrigin: 'https://documents.example.test', days: 1, digest } })).status, 201);
  const read = () => send(`${app.url}/api/embeds/${id}`, { agent: false, headers: { Host: new URL(origin).host, Authorization: `Bearer ${token}` } });
  const left = [];
  const arrivals = Promise.withResolvers();
  let seen = 0;
  const count = () => { if (++seen === 5) arrivals.resolve(); };
  app.server.on('request', count);
  await whileWaiting(t, () => { for (let index = 0; index < 5; index++) { const request = read(); request.on('error', () => {}); request.end(); left.push(request); } }, async () => {
    await arrivals.promise;
    const gone = left.map(request => new Promise(resolve => { request.once('close', resolve); }));
    for (const request of left) request.destroy();
    await Promise.all(gone);
    await new Promise(resolve => { setTimeout(resolve, 100); }); // Le serveur apprend ces départs par le réseau.
  });
  app.server.off('request', count);
  const answer = await new Promise((resolve, reject) => { read().on('response', response => { response.resume(); resolve(response.statusCode); }).on('error', reject).end(); });
  assert.equal(answer, 200);
});

test('un client parti pendant l’attente rend aussitôt sa place de transfert', async t => {
  const released = Promise.withResolvers();
  const server = createServer(async (request, response) => {
    if (!response.destroyed) await once(response, 'close');
    let count = 0;
    const finish = finishAttachmentTransfer(response, () => { count++; });
    const after = count;
    finish();
    released.resolve([after, count]);
  }).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const request = send({ port: server.address().port, host: '127.0.0.1' });
  request.on('error', () => {});
  request.end();
  await once(server, 'request');
  request.destroy();
  const [after] = await released.promise;
  assert.equal(after, 1);
});
