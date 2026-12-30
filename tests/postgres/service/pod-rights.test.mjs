/**
 * Un droit retiré sur un pod (server/pod-rights.mjs) : dès que la réponse au retrait est là, la personne ne lit ni n’écrit plus rien, sur aucun pod,
 * même si l’annonce se perd ou si l’autre pod est isolé ou figé. De vrais serveurs, sur la même base.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { request as httpRequest } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as pause } from 'node:timers/promises';
import { describe, test } from 'node:test';
import pg from 'pg';
import { WebSocket } from 'ws';
import { createCanevifServer } from '../../../server/index.mjs';
import { createStore } from '../../../server/store.mjs';
import { manageAdministrators } from '../../../server/manage-accounts.mjs';
import { folder, query, relay, root, serviceBase, until } from './support.mjs';

const options = { timeout: 90_000 };
const origin = 'https://boards.example.test:8443';
const { host } = new URL(origin);
const scimToken = randomBytes(32).toString('base64url');
const digest = value => createHash('sha256').update(value).digest('hex');
const keys = mkdtempSync(join(tmpdir(), 'canevif-cles-'));
writeFileSync(join(keys, 'current'), randomBytes(32).toString('hex'), { mode: 0o600 });
process.once('exit', () => rmSync(keys, { recursive: true, force: true }));
process.env.CANEVIF_KEYS = keys; // Pour le serveur joué dans ce processus.
// Au-dessous des ports de `pod-servers`.
let doors = 3200 + process.pid % 1000;

async function serve(t, address, name, env) {
  const child = spawn(process.execPath, ['server/index.mjs'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, CANEVIF_DB: address, PORT: '0', NODE_NO_WARNINGS: '1', NODE_ENV: 'test', CANEVIF_BOARD_DESKS: '1',
      CANEVIF_POD_PORT: String(++doors), CANEVIF_POD_NAME: name, CANEVIF_POD_IP: '127.0.0.1', CANEVIF_KEYS: keys,
      CANEVIF_PUBLIC_ORIGIN: origin, CANEVIF_SECURE_COOKIES: '1', CANEVIF_VISITOR_LINKS: '1', CANEVIF_VISITOR_CONTRIBUTION: '1', ...env } });
  t.after(() => { child.kill('SIGCONT'); child.kill('SIGKILL'); });
  child.said = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { child.said += text; });
  const url = await until(() => { if (child.exitCode !== null) throw new Error(child.said); return /Canevif · (http\S*:\d+)/u.exec(child.said)?.[1]; }, 30_000);
  return { child, name, url: `http://127.0.0.1:${new URL(url).port}` };
}

function call(server, path, { method = 'GET', person, cookie = person?.cookie, body, headers } = {}) {
  const data = body === undefined ? undefined : JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const sent = httpRequest(server.url + path, { method, headers: { ...!server.plain && { Host: host, Origin: origin }, ...cookie && { Cookie: cookie }, ...person && { 'X-Canevif-Account': person.id },
      ...data !== undefined && { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) }, ...headers } }, async response => {
      try {
        let raw = '';
        for await (const chunk of response) raw += chunk;
        resolve({ status: response.statusCode, data: raw ? JSON.parse(raw) : undefined, cookie: response.headers['set-cookie']?.[0]?.split(';')[0] });
      } catch (error) { reject(error); }
    });
    sent.once('error', reject);
    sent.end(data);
  });
}
const done = async (...args) => { const answer = await call(...args); assert.ok(answer.status < 300, `${args[1]} : ${answer.status} ${JSON.stringify(answer.data)}`); return answer; };
async function account(server, name) {
  const email = `${randomUUID()}@example.test`;
  const { data, cookie } = await done(server, '/api/auth/register', { method: 'POST', body: { name, email, password: `Qa-${randomUUID()}` } });
  return { ...data.user, email, cookie };
}
/** Une page ouverte : ce qu’elle a reçu, et l’instant de sa fermeture. */
function page(t, server, path, cookie) {
  const socket = new WebSocket(server.url.replace('http', 'ws') + path, { headers: { ...server.plain ? { Origin: server.url } : { Host: host, Origin: origin }, Cookie: cookie } });
  t.after(() => socket.terminate());
  const seen = { socket, inbox: [], refused: undefined, closed: false, raw: () => JSON.stringify(seen.inbox) };
  socket.on('message', raw => seen.inbox.push(JSON.parse(raw.toString())));
  socket.on('close', () => { seen.closed = true; });
  socket.on('unexpected-response', (_, response) => { seen.refused = response.statusCode; seen.closed = true; socket.terminate(); });
  socket.on('error', () => {});
  seen.of = type => seen.inbox.filter(message => message.type === type);
  seen.first = type => until(() => { if (seen.refused) throw new Error(`refusée : ${seen.refused}`); return seen.of(type)[0]; });
  seen.send = message => socket.readyState === WebSocket.OPEN && socket.send(JSON.stringify(message));
  return seen;
}
const boardPage = async (t, server, board, person) => {
  const opened = page(t, server, `/api/boards/${board}/live?accountId=${person.id}`, person.cookie);
  opened.scope = (await opened.first('snapshot')).draftScope;
  return opened;
};
const sticky = text => ({ id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text } });

/** Tient une table fermée à toute lecture ; `waiting` dit si quelqu’un l’attend. */
async function lockTable(database, table) {
  const client = new pg.Client({ host: folder, user: 'canevif', database });
  await client.connect();
  await client.query(`BEGIN; LOCK TABLE ${table} IN ACCESS EXCLUSIVE MODE`);
  let open = true;
  return {
    waiting: async () => (await query(database, 'SELECT 1 FROM pg_locks WHERE NOT granted AND relation = $1::regclass', [table])).length > 0,
    async release() { if (open) { open = false; await client.end(); } },
  };
}

/** Vingt mégaoctets sur ce tableau, sauf avis contraire : aucune mémoire du système ne les garde tous pour un lecteur arrêté. */
async function heavy(f, board, host, notes = 4000) {
  const model = sticky('x'.repeat(5000));
  host.send({ type: 'op', draftScope: host.scope, op: model });
  await until(() => f.count(board, 'xxxxx'));
  const columns = (await f.sql("SELECT column_name AS name FROM information_schema.columns WHERE table_name = 'board_objects' AND table_schema = current_schema()")).map(({ name }) => `"${name}"`);
  const copied = columns.map(name => name === '"id"' ? 'n.id' : name === '"payload"' ? "replace(o.payload, o.id, n.id)" : `o.${name}`);
  await f.sql(`INSERT INTO board_objects (${columns}) SELECT ${copied} FROM board_objects o, (SELECT gen_random_uuid()::text AS id FROM generate_series(1, ${notes})) n WHERE o.id = $1`, [model.object.id]);
}
/** Une page qui a cessé de lire au milieu de son arrivée. */
async function stuckPage(t, server, board, person) {
  const stuck = page(t, server, `/api/boards/${board}/live?accountId=${person.id}`, person.cookie);
  await new Promise(resolve => stuck.socket.once('open', () => { stuck.socket.pause(); resolve(); }));
  await pause(300);
  assert.equal(stuck.of('snapshot').length, 0, 'l’essai exige une page encore en attente');
  return stuck;
}

async function scene(t, { through, cut = 'a', contracts = [], more } = {}) {
  const base = await serviceBase(t, { contracts });
  const seed = createStore(base.address());
  const holder = seed.createUser('Espace', `${randomUUID()}@example.test`, 'x');
  const organization = seed.organizations.create(holder.id, 'Recette');
  seed.close();
  const env = { CANEVIF_SCIM_DIRECTORY_ID: randomUUID(), CANEVIF_SCIM_ORGANIZATION_ID: organization.id,
    CANEVIF_SCIM_TOKEN_SHA256: createHash('sha256').update(scimToken).digest('hex'), CANEVIF_SCIM_TOKEN_EXPIRES_AT: new Date(Date.now() + 3_600_000).toISOString(), ...more };
  const link = through && await relay(t);
  const a = await serve(t, base.address(cut === 'a' ? link?.directory : undefined), 'pod-a', env);
  const b = await serve(t, base.address(cut === 'b' ? link?.directory : undefined), 'pod-b', env);
  const sql = (text, values) => query(base.name, text, values);
  const f = { base, link, a, b, sql, directory: env.CANEVIF_SCIM_DIRECTORY_ID };
  f.member = (board, person, role = 'editor') => sql('INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, $3)', [board, person.id, role])
    .then(() => role === 'viewer' ? undefined : sql('INSERT INTO board_draft_scopes (board_id, user_id, draft_scope) VALUES ($1, $2, $3)', [board, person.id, randomUUID()]));
  /** Un tableau, son propriétaire et une autre personne. */
  f.board = async (guest, { from = a } = {}) => {
    const owner = await account(from, 'Nour');
    const { data: { board } } = await done(from, '/api/boards', { method: 'POST', person: owner, body: { name: 'Atelier' } });
    guest ??= await account(from, 'Luc');
    await f.member(board.id, guest);
    return { board: board.id, owner, guest };
  };
  f.count = async (board, text) => Number((await sql('SELECT count(*) AS total FROM board_objects WHERE board_id = $1 AND payload LIKE $2', [board, `%${text}%`]))[0].total);
  return f;
}

/** Une personne tenue par l’annuaire, sa session ouverte, et de quoi parler en son nom. */
async function listed({ b, sql }) {
  const scim = (method, path, body) => call(b, `/scim/v2/Users${path}`, { method, body, headers: { Authorization: `Bearer ${scimToken}`, 'Content-Type': 'application/scim+json' } });
  const email = `${randomUUID()}@example.test`;
  const created = await scim('POST', '', { schemas: ['urn:ietf:params:scim:schemas:core:2.0:User'], userName: email, externalId: randomUUID(), name: { formatted: 'Luc' }, active: true, emails: [{ value: email, type: 'work', primary: true }] });
  assert.equal(created.status, 201, JSON.stringify(created.data));
  const token = randomBytes(32).toString('base64url');
  await sql('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, $3)', [digest(token), created.data.id, Date.now() + 3_600_000]);
  await sql("INSERT INTO session_metadata (token_hash, public_id, created_at, auth_method) VALUES ($1, $2, $3, 'password')", [digest(token), randomBytes(16).toString('hex'), Date.now()]);
  return { scim, person: { id: created.data.id, cookie: `__Host-canevif_session=${token}` } };
}

/** Les deux pages du même tableau sur le premier pod, le retrait par le second, puis tout ce que la personne tente encore. */
async function withdrawal(t, f, { board, owner, guest, act, stays = false }) {
  const [host, target] = [await boardPage(t, f.a, board, owner), await boardPage(t, f.a, board, guest)];
  const before = sticky('avant');
  target.send({ type: 'op', draftScope: target.scope, op: before });
  await until(() => host.raw().includes(before.object.id));
  // Une écriture part au même instant : elle passe avant le retrait ou pas du tout.
  target.send({ type: 'op', draftScope: target.scope, op: sticky('pendant') });
  const since = performance.now();
  const answer = await act();
  const took = performance.now() - since;
  assert.ok(answer.status < 300, JSON.stringify(answer));
  const during = await f.count(board, 'pendant');
  const [late, secret] = [sticky('apres'), sticky('secret')];
  target.send({ type: 'op', draftScope: target.scope, op: late });
  host.send({ type: 'presence', x: 777_123, y: 5, active: true });
  host.send({ type: 'op', draftScope: host.scope, op: secret });
  const comments = await Promise.all([f.a, f.b].map(server => call(server, `/api/boards/${board}/comments`, { method: 'POST', person: guest, body: { text: 'apres', x: 0, y: 0 } })));
  const reads = await Promise.all([f.a, f.b].map(server => call(server, `/api/boards/${board}/history`, { person: guest })));
  await until(async () => host.closed || await f.count(board, 'secret'));
  await pause(300);
  assert.equal(await f.count(board, 'apres'), 0, 'écrit après la réponse');
  assert.equal(await f.count(board, 'pendant'), during, 'écrit après la réponse');
  assert.deepEqual((await f.sql('SELECT body FROM comments WHERE board_id = $1', [board])), []);
  if (!stays) {
    assert.equal(target.closed, true, 'page encore ouverte');
    assert.equal(target.raw().includes('secret') || target.raw().includes('777123'), false, 'lu après la réponse');
    for (const { status, data } of [...comments, ...reads]) assert.ok([401, 403, 404].includes(status), `encore ${status} ${JSON.stringify(data)}`);
    for (const server of [f.a, f.b]) {
      const again = page(t, server, `/api/boards/${board}/live?accountId=${guest.id}`, guest.cookie);
      assert.ok([401, 404].includes(await until(() => again.refused)));
    }
  }
  return { took, host, target };
}

describe('droits entre pods', { concurrency: 2 }, () => {
  test('chaque retrait fait sur un pod ferme ce que l’autre tient, avant sa réponse', { timeout: 240_000 }, async t => {
    const f = await scene(t, { contracts: ['application-administration'] });
    const { a, b, sql } = f;
    const times = [];
    const check = (name, prepare) => t.test(name, async child => {
      const { took } = await withdrawal(child, f, await prepare(child));
      times.push(took);
    });
    await check('retiré du tableau', async () => {
      const s = await f.board();
      return { ...s, act: () => call(b, `/api/boards/${s.board}/share?member=${s.guest.id}`, { method: 'DELETE', person: s.owner }) };
    });
    await check('de quoi écrire à lecture seule', async () => {
      const s = await f.board();
      return { ...s, stays: true, act: () => call(b, `/api/boards/${s.board}/share`, { method: 'PATCH', person: s.owner, body: { userId: s.guest.id, role: 'viewer', expectedRole: 'editor' } }) };
    });
    await check('déconnexion', async () => {
      const s = await f.board();
      return { ...s, act: () => call(b, '/api/auth/logout', { method: 'POST', person: s.guest }) };
    });
    await check('session fermée depuis une autre', async () => {
      const s = await f.board();
      const password = `Qa-${randomUUID()}`;
      const { data, cookie } = await done(b, '/api/auth/register', { method: 'POST', body: { name: 'Luc', email: `${randomUUID()}@example.test`, password } });
      const guest = { ...data.user, cookie };
      await f.member(s.board, guest);
      const other = await done(b, '/api/auth/login', { method: 'POST', body: { email: data.user.email, password } });
      return { ...s, guest, act: () => call(b, '/api/auth/sessions', { method: 'DELETE', person: { ...guest, cookie: other.cookie } }) };
    });
    await check('compte suspendu par l’administration générale', async () => {
      const s = await f.board();
      const admin = await account(b, 'Ana');
      manageAdministrators(f.base.address(), { email: admin.email });
      f.admin = admin;
      return { ...s, act: () => call(b, `/api/application/accounts/${s.guest.id}/suspension`, { method: 'PUT', person: admin, body: { suspended: true } }) };
    });
    await check('compte arrêté par l’annuaire', async () => {
      const { scim, person } = await listed(f);
      const s = await f.board(person);
      return { ...s, act: () => scim('PATCH', `/${s.guest.id}`, { schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations: [{ op: 'replace', path: 'active', value: false }] }) };
    });
    await check('désactivé dans son espace', async () => {
      const s = await f.board();
      const { data: { organization } } = await done(b, '/api/organizations', { method: 'POST', person: s.owner, body: { name: 'Atelier' } });
      await sql("INSERT INTO organization_members (organization_id, user_id, role) VALUES ($1, $2, 'member')", [organization.id, s.guest.id]);
      const { data: { board } } = await done(a, '/api/boards', { method: 'POST', person: s.owner, body: { name: 'Espace', organizationId: organization.id } });
      await f.member(board.id, s.guest);
      return { ...s, board: board.id, act: () => call(b, `/api/organizations/${organization.id}/suspensions`, { method: 'POST', person: s.owner, body: { userIds: [s.guest.id] } }) };
    });
    await check('tableau rangé dans les archives', async () => {
      const s = await f.board();
      return { ...s, act: () => call(b, `/api/boards/${s.board}/archive`, { method: 'POST', person: s.owner }) };
    });

    for (const [name, act] of [
      ['lien visiteur retiré', (s, link) => call(b, `/api/boards/${s.board}/visitor-link/${link}`, { method: 'DELETE', person: s.owner })],
      ['visiteurs fermés par le réglage général', async () => {
        const { data: { installation: { settings: { revision, ...settings } } } } = await done(b, '/api/application/settings', { person: f.admin });
        return call(b, '/api/application/settings', { method: 'PUT', person: f.admin, body: { ...settings, visitorMode: 'closed', expectedRevision: revision } });
      }],
    ]) await t.test(name, async child => {
      const s = await f.board();
      const issued = await done(a, `/api/boards/${s.board}/visitor-link`, { method: 'POST', person: s.owner, body: { durationHours: 1, role: 'contribute' } });
      const entered = await done(a, '/api/visitors/redeem', { method: 'POST', body: { token: issued.data.token } });
      const look = server => call(server, '/api/visitors/board', { cookie: entered.cookie, headers: { 'X-Canevif-Visit': entered.data.linkId } });
      const visitor = page(child, a, '/api/visitors/live', entered.cookie);
      await until(() => visitor.socket.readyState === WebSocket.OPEN);
      visitor.send({ type: 'join', linkId: entered.data.linkId });
      await visitor.first('ready');
      const host = await boardPage(child, a, s.board, s.owner);
      assert.ok((await act(s, entered.data.linkId)).status < 300);
      const seen = visitor.inbox.length;
      host.send({ type: 'op', draftScope: host.scope, op: sticky('secret') });
      for (const server of [a, b]) assert.ok((await look(server)).status >= 400);
      await until(() => visitor.closed);
      assert.deepEqual(visitor.inbox.slice(seen).filter(({ type }) => type !== 'ended'), []);
    });
    t.diagnostic(`réponse à un retrait : ${times.map(Math.round).join(', ')} ms`);
  });

  test('annonce perdue : la réponse attend que l’autre pod l’ait apprise autrement', options, async t => {
    const f = await scene(t);
    await query(f.base.name, `CREATE FUNCTION perdre() RETURNS trigger LANGUAGE plpgsql AS 'BEGIN RETURN NULL; END';
      CREATE TRIGGER perdre BEFORE INSERT ON cv_news FOR EACH ROW WHEN (NEW.kind = 'rights') EXECUTE FUNCTION perdre()`);
    const s = await f.board();
    const { took } = await withdrawal(t, f, { ...s, act: () => call(f.b, `/api/boards/${s.board}/share?member=${s.guest.id}`, { method: 'DELETE', person: s.owner }) });
    assert.ok(took > 2500 && took < 15_000, `${took} ms`);
    // L’annuaire n’entre pas par /api : son retrait attend tout autant.
    const { scim, person } = await listed(f);
    const next = await f.board(person);
    const stopped = await withdrawal(t, f, { ...next, act: () => scim('PATCH', `/${person.id}`, { schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'], Operations: [{ op: 'replace', path: 'active', value: false }] }) });
    assert.ok(stopped.took > 2500 && stopped.took < 15_000, `${stopped.took} ms`);
  });

  test('un tableau préparé par parts paraît sans passer pour un retrait de droit', options, async t => {
    const f = await scene(t, { contracts: ['application-administration'] });
    await query(f.base.name, `CREATE TABLE annonces (kind text, detail text);
      CREATE FUNCTION noter() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS 'BEGIN INSERT INTO annonces VALUES (NEW.kind, NEW.detail); RETURN NULL; END';
      CREATE TRIGGER noter AFTER INSERT ON cv_news FOR EACH ROW EXECUTE FUNCTION noter()`);
    const taken = async () => Number((await f.sql("SELECT count(*) AS total FROM annonces WHERE kind = 'rights' AND detail IS NOT NULL"))[0].total);
    const s = await f.board();
    const { data: { organization } } = await done(f.a, '/api/organizations', { method: 'POST', person: s.owner, body: { name: 'Atelier' } });
    const objects = Array.from({ length: 700 }, (_, n) => ({ ...sticky(`n${n}`).object, x: n * 90 }));
    const before = await taken();
    const { data: { board } } = await done(f.a, '/api/boards/import', { method: 'POST', person: s.owner, body: { name: 'Reprise', objects } });
    await done(f.b, `/api/boards/${board.id}/duplicate`, { method: 'POST', person: s.owner, body: { organizationId: organization.id } });
    // Un reste, que le ménage efface.
    await f.sql(`INSERT INTO boards (id, name, owner_id, created_at, updated_at, thumbnail_color, archived) SELECT $2, '', owner_id, created_at, '1970-01-01T00:00:00.000Z', thumbnail_color, 2 FROM boards WHERE id = $1`, [board.id, randomUUID()]);
    await until(async () => !(await f.sql('SELECT 1 FROM boards WHERE archived = 2')).length, 45_000);
    assert.equal(await taken(), before);
    assert.equal((await call(f.b, `/api/boards/${board.id}`, { person: s.owner })).data.objects.length, 700);
    // Un vrai retrait se voit toujours.
    await done(f.a, `/api/boards/${board.id}/archive`, { method: 'POST', person: s.owner });
    assert.ok(await taken() > before);
  });

  for (const [what, fail, act] of [
    // Porté au pod du tableau (D4), qui ne peut plus répondre : la page redemande, et l’autre pod prend le tableau à la fin du bail.
    ['isolé de la base', async f => { await f.link.cut(); return () => f.link.restore(); }, (f, s) => until(async () => {
      const answer = await call(f.b, `/api/boards/${s.board}/share?member=${s.guest.id}`, { method: 'DELETE', person: s.owner });
      return answer.status !== 503 && answer;
    }, 30_000)],
    ['figé', async f => { f.a.child.kill('SIGSTOP'); return () => f.a.child.kill('SIGCONT'); }, (f, s) => call(f.b, '/api/auth/logout', { method: 'POST', person: s.guest, body: {} })],
  ]) test(`pod ${what} : la réponse attend la fin de son bail, et il ne livre plus rien ensuite`, options, async t => {
    const f = await scene(t, { through: what.startsWith('isolé') });
    const s = await f.board();
    const [host, target] = [await boardPage(t, f.a, s.board, s.owner), await boardPage(t, f.a, s.board, s.guest)];
    const undo = await fail(f);
    const since = performance.now();
    const answer = await act(f, s);
    const took = performance.now() - since;
    assert.equal(answer.status, 200);
    assert.ok(took > 1000 && took < 15_000, `${took} ms`);
    t.diagnostic(`réponse après ${Math.round(took)} ms`);
    target.send({ type: 'op', draftScope: target.scope, op: sticky('apres') });
    for (let step = 0; step < 5; step++) { host.send({ type: 'presence', x: 777_123 + step, y: 5, active: true }); await pause(50); }
    await undo();
    await until(() => target.closed);
    assert.equal(target.raw().includes('77712'), false, 'lu après la réponse');
    await pause(500);
    assert.equal(await f.count(s.board, 'apres'), 0);
    const again = page(t, f.a, `/api/boards/${s.board}/live`, s.guest.cookie);
    assert.ok([401, 404, 500, 503].includes(await until(() => again.refused)));
  });

  test('sans bail, un pod n’envoie plus rien, avant même de savoir qu’il l’a perdu', options, async t => {
    const base = await serviceBase(t);
    const app = createCanevifServer({ dbPath: base.address(), secureCookies: false, authRateLimit: false,
      podEnv: { NODE_ENV: 'test', CANEVIF_POD_PORT: String(++doors), CANEVIF_POD_NAME: 'pod-a', CANEVIF_POD_IP: '127.0.0.1' } });
    t.after(() => app.close());
    await new Promise(resolve => { app.server.listen(0, '127.0.0.1', resolve); });
    await until(() => app.pods.alive());
    const server = { url: `http://127.0.0.1:${app.server.address().port}`, plain: true };
    const [owner, guest] = [await account(server, 'Nour'), await account(server, 'Luc')];
    const { data: { board } } = await done(server, '/api/boards', { method: 'POST', person: owner, body: { name: 'Atelier' } });
    await query(base.name, "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'viewer')", [board.id, guest.id]);
    const [host, target] = [await boardPage(t, server, board.id, owner), await boardPage(t, server, board.id, guest)];
    host.send({ type: 'presence', x: 111_222, y: 5, active: true });
    await until(() => target.raw().includes('111222'));
    app.pods.alive = () => false;
    host.send({ type: 'presence', x: 777_123, y: 5, active: true });
    await until(() => target.closed);
    assert.equal(target.raw().includes('777123'), false);
  });

  test('une ouverture lue avant le retrait et finie après lui se relit : la page n’entre pas', options, async t => {
    const f = await scene(t, { more: { CANEVIF_BOARD_DESKS: '2' } });
    const s = await f.board();
    const host = await boardPage(t, f.a, s.board, s.owner);
    // Le verrou retient l’ouverture au milieu de ses lectures : le droit est déjà lu, les objets pas encore.
    const held = await lockTable(f.base.name, 'board_objects');
    t.after(held.release);
    const late = page(t, f.a, `/api/boards/${s.board}/live?accountId=${s.guest.id}`, s.guest.cookie);
    await until(() => held.waiting());
    await done(f.b, '/api/auth/logout', { method: 'POST', person: s.guest, body: {} }); // Joué sur l’autre pod : rien ne le porte à celui du tableau.
    assert.ok(await held.waiting(), 'l’ouverture devait durer plus que le retrait');
    await held.release();
    await until(() => late.closed);
    assert.deepEqual([late.refused, late.inbox], [401, []]);
    assert.equal(host.closed, false);
    // Un retrait sur un autre tableau ne retarde ni ne refuse une ouverture.
    const other = await f.board();
    const again = await lockTable(f.base.name, 'board_objects');
    t.after(again.release);
    const kept = page(t, f.a, `/api/boards/${other.board}/live?accountId=${other.guest.id}`, other.guest.cookie);
    await until(() => again.waiting());
    await done(f.b, '/api/auth/logout', { method: 'POST', person: s.owner, body: {} });
    await again.release();
    assert.equal((await kept.first('snapshot')).board.role, 'editor');
  });

  test('un téléchargement en route s’arrête au retrait, quelle que soit l’écriture de l’adresse', options, async t => {
    const f = await scene(t);
    const s = await f.board();
    const host = await boardPage(t, f.a, s.board, s.owner);
    await heavy(f, s.board, host);
    const slow = (person, path, server = f.a) => new Promise((resolve, reject) => {
      const sent = httpRequest(server.url, { path, headers: { Host: new URL(origin).host, Origin: origin, Cookie: person.cookie } }, response => resolve({ status: response.statusCode, async rest() {
        let bytes = 0;
        try { for await (const chunk of response) bytes += chunk.length; } catch { return { cut: true, bytes }; }
        return { cut: false, bytes };
      } }));
      sent.once('error', reject);
      sent.end();
    });
    const encoded = `%${s.board.charCodeAt(0).toString(16)}${s.board.slice(1)}`;
    const path = `/api/boards/${s.board}`;
    const downloads = [];
    // Les deux derniers se portent d’un pod à l’autre : le pod d’entrée garde aussi des octets.
    for (const [person, address, server] of [[s.owner, path], [s.guest, path], [s.guest, `/api/boards/${encoded}`], [s.guest, `/.${path}`], [s.guest, `/x/..${path}`], [s.guest, `/%2e${path}`], [s.guest, path, f.b], [s.owner, path, f.b]]) downloads.push(await slow(person, address, server));
    assert.deepEqual(downloads.map(({ status }) => status), Array(8).fill(200));
    await done(f.b, `/api/boards/${s.board}/share?member=${s.guest.id}`, { method: 'DELETE', person: s.owner });
    const [owner, ...others] = await Promise.all(downloads.map(download => download.rest()));
    const carried = others.pop();
    assert.deepEqual([owner.cut, carried.cut, ...others.map(({ cut }) => cut)], [false, false, true, true, true, true, true, true]);
    for (const { bytes } of [owner, carried]) assert.ok(bytes > 20_000_000, `${bytes} octets`);
  });

  test('ce que le pod du tableau a fini de remettre s’arrête chez le pod d’entrée', options, async t => {
    const f = await scene(t);
    const luc = await account(f.a, 'Luc');
    // Selon la taille, tout attend déjà dans le pod d’entrée ou non : l’essai couvre les deux.
    const downloads = await Promise.all([1600, 2000, 2400, 2800].map(async notes => {
      const { board, owner } = await f.board(luc);
      const host = await boardPage(t, f.a, board, owner);
      await heavy(f, board, host, notes);
      host.socket.close();
      return new Promise((resolve, reject) => {
        const sent = httpRequest(f.b.url, { path: `/api/boards/${board}`, headers: { Host: new URL(origin).host, Origin: origin, Cookie: luc.cookie } }, resolve);
        sent.once('error', reject);
        sent.end();
      });
    }));
    await pause(1500);
    await done(f.b, '/api/auth/logout', { method: 'POST', person: luc, body: {} });
    const ends = await Promise.all(downloads.map(async response => {
      try { for await (const chunk of response) void chunk; return 'reçu'; } catch { return 'coupé'; }
    }));
    assert.deepEqual(ends, Array(4).fill('coupé'));
  });

  test('une page qui ne lit plus ne reçoit pas la suite après le retrait, chez le pod du tableau comme chez celui qui la porte', options, async t => {
    const f = await scene(t);
    const s = await f.board();
    const host = await boardPage(t, f.a, s.board, s.owner);
    await heavy(f, s.board, host);
    const stuck = [await stuckPage(t, f.a, s.board, s.guest), await stuckPage(t, f.b, s.board, s.guest)];
    await done(f.b, '/api/auth/logout', { method: 'POST', person: s.guest, body: {} });
    for (const { socket } of stuck) socket.resume();
    await until(() => stuck.every(({ closed }) => closed));
    assert.deepEqual(stuck.map(({ inbox }) => inbox.length), [0, 0]);
    assert.equal(host.closed, false);
  });

  for (const [what, cut] of [['du tableau', 'a'], ['d’entrée', 'b']]) test(`pod ${what} isolé de la base : une page qui ne lit plus ne reçoit pas la suite`, options, async t => {
    const f = await scene(t, { through: true, cut });
    const s = await f.board();
    const host = await boardPage(t, f.a, s.board, s.owner);
    await heavy(f, s.board, host);
    const stuck = await stuckPage(t, f[cut], s.board, s.guest);
    await f.link.cut();
    await done(cut === 'a' ? f.b : f.a, '/api/auth/logout', { method: 'POST', person: s.guest, body: {} });
    stuck.socket.resume();
    await until(() => stuck.closed);
    assert.equal(stuck.inbox.length, 0);
    await f.link.restore();
  });

  test('pod d’entrée figé : à son réveil, il ne livre pas ce qui l’attendait', options, async t => {
    const f = await scene(t);
    const s = await f.board();
    const host = await boardPage(t, f.a, s.board, s.owner);
    const [target, kept] = [await boardPage(t, f.b, s.board, s.guest), await boardPage(t, f.a, s.board, s.owner)];
    host.send({ type: 'presence', x: 111_222, y: 5, active: true });
    await until(() => target.raw().includes('111222'));
    f.b.child.kill('SIGSTOP');
    for (let step = 0; step < 5; step++) { host.send({ type: 'presence', x: 777_123 + step, y: 5, active: true }); await pause(60); }
    host.send({ type: 'op', draftScope: host.scope, op: sticky('pendant le gel') });
    await until(() => kept.raw().includes('pendant le gel'));
    await done(f.a, '/api/auth/logout', { method: 'POST', person: s.guest, body: {} });
    f.b.child.kill('SIGCONT');
    await until(() => target.closed);
    assert.equal(/77712|pendant le gel/u.test(target.raw()), false, 'lu après la réponse');
  });

  test('une page qui demande elle-même la fin ne lit pas sa file après un retrait', options, async t => {
    const f = await scene(t);
    const s = await f.board();
    const host = await boardPage(t, f.a, s.board, s.owner);
    await heavy(f, s.board, host);
    const stuck = await stuckPage(t, f.a, s.board, s.guest);
    let bytes = 0;
    stuck.socket._socket.on('data', chunk => { bytes += chunk.length; });
    stuck.socket.close(1000);
    await pause(300);
    await done(f.b, '/api/auth/logout', { method: 'POST', person: s.guest, body: {} });
    stuck.socket.resume();
    await until(() => stuck.closed);
    assert.ok(bytes < 20_000_000, `${bytes} octets`);
  });

  test('une page fermée par une cession, sa file encore pleine, ne reçoit pas la suite après un retrait', options, async t => {
    const base = await serviceBase(t);
    const app = createCanevifServer({ dbPath: base.address(), secureCookies: false, authRateLimit: false,
      podEnv: { NODE_ENV: 'test', CANEVIF_POD_PORT: String(++doors), CANEVIF_POD_NAME: 'pod-a', CANEVIF_POD_IP: '127.0.0.1' } });
    t.after(() => app.close());
    await new Promise(resolve => { app.server.listen(0, '127.0.0.1', resolve); });
    await until(() => app.pods.alive());
    const server = { url: `http://127.0.0.1:${app.server.address().port}`, plain: true };
    const [owner, guest] = [await account(server, 'Nour'), await account(server, 'Luc')];
    const { data: { board } } = await done(server, '/api/boards', { method: 'POST', person: owner, body: { name: 'Atelier' } });
    await query(base.name, "INSERT INTO board_members (board_id, user_id, role) VALUES ($1, $2, 'viewer')", [board.id, guest.id]);
    const f = { sql: (text, values) => query(base.name, text, values) };
    f.count = async (id, text) => Number((await f.sql('SELECT count(*) AS total FROM board_objects WHERE board_id = $1 AND payload LIKE $2', [id, `%${text}%`]))[0].total);
    await heavy(f, board.id, await boardPage(t, server, board.id, owner));
    const stuck = await stuckPage(t, server, board.id, guest);
    await app.relay.move(board.id);
    await done(server, '/api/auth/logout', { method: 'POST', person: guest, body: {} });
    stuck.socket.resume();
    await until(() => stuck.closed);
    assert.equal(stuck.inbox.length, 0);
  });

  test('une page qui s’ouvre pendant le retrait n’est plus là après la réponse', options, async t => {
    const f = await scene(t);
    for (let round = 0; round < 6; round++) {
      const s = await f.board();
      const pages = [];
      let stop = false;
      const opening = (async () => { while (!stop) { pages.push(page(t, f.a, `/api/boards/${s.board}/live`, s.guest.cookie)); await pause(4); } })();
      await until(() => pages.some(({ inbox }) => inbox.length));
      const { status } = await call(f.b, `/api/boards/${s.board}/share?member=${s.guest.id}`, { method: 'DELETE', person: s.owner });
      assert.equal(status, 200);
      stop = true;
      await opening;
      const host = await boardPage(t, f.a, s.board, s.owner);
      host.send({ type: 'op', draftScope: host.scope, op: sticky('secret') });
      await until(() => pages.every(({ closed }) => closed));
      assert.ok(pages.every(({ inbox }) => !JSON.stringify(inbox).includes('secret')));
    }
  });

  test('un avis arrive une fois, sur le pod de la personne et nulle part ailleurs', options, async t => {
    const f = await scene(t);
    const s = await f.board();
    const own = await f.board(s.guest, { from: f.b }); // Le tableau d’où part l’avis se tient sur le second pod.
    await boardPage(t, f.b, own.board, own.owner);
    const [host, target] = [await boardPage(t, f.a, s.board, s.owner), await boardPage(t, f.a, s.board, s.guest)];
    for (let count = 1; count <= 3; count++) {
      await done(f.b, `/api/boards/${own.board}/comments`, { method: 'POST', person: own.owner, body: { text: 'Regarde', x: 0, y: 0, mentions: [s.guest.id] } });
      await until(() => target.of('notifications-changed').length >= count);
      await pause(2300); // Une relecture des annonces plus tard.
      assert.equal(target.of('notifications-changed').length, count);
    }
    assert.equal(host.of('notifications-changed').length, 0);
    assert.equal((await call(f.a, '/api/notifications', { person: s.guest })).data.notifications.length, 3);
  });
});
