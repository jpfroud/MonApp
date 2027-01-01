/** Le service sur PostgreSQL, sans pont : un seul processus sert, et une liaison coupée ne perd ni ne double rien. */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { get as httpGet } from 'node:http';
import { test } from 'node:test';
import { createStore } from '../../../server/store.mjs';
import { account, connectBoard, request, startServer } from '../../product/support.mjs';
import { query, relay, root, serviceBase, until } from './support.mjs';

const serve = (address, port = 0) => {
  const child = spawn(process.execPath, ['server/index.mjs'], { cwd: root, env: { ...process.env, CANEVIF_DB: address, PORT: String(port), NODE_NO_WARNINGS: '1' }, stdio: ['ignore', 'pipe', 'pipe'] });
  child.said = '';
  for (const stream of [child.stdout, child.stderr]) stream.setEncoding('utf8').on('data', text => { child.said += text; });
  return child;
};
const board = store => {
  const user = store.createUser('Mae', `${randomUUID()}@example.test`, 'x');
  const { id } = store.createBoard(user.id, 'Atelier');
  const { draftScope } = store.snapshot(id, user.id, { metadataOnly: true });
  return { user, id, apply: operation => store.applyOperation(id, user.id, operation, draftScope) };
};
const sticky = () => ({ id: randomUUID(), kind: 'create', object: { id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 80, h: 60, text: 'Idée' } });

test('un second processus refuse de servir et le dit, puis sert quand le premier s’est arrêté', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const store = createStore(base.address());
  const { id, apply } = board(store);
  apply(sticky());
  const second = serve(base.address());
  t.after(() => second.kill('SIGKILL'));
  const [status] = await once(second, 'exit');
  assert.notEqual(status, 0);
  assert.match(second.said, /Another Canevif already uses this database/u);
  await assert.rejects(base.manage('repair'), /Canevif is using this database/u, 'une maintenance attend aussi l’arrêt du service');
  await assert.rejects(base.manage('migrate', '--contract', 'visitor-options'), /can only be installed while the service is stopped/u);
  apply(sticky());
  store.close();
  const third = createStore(base.address());
  assert.equal(third.isDatabaseReady(), true);
  third.close();
  assert.deepEqual(await query(base.name, 'SELECT count(*)::integer AS total FROM board_objects WHERE board_id = $1', [id]), [{ total: 2 }]);
});

test('réponse au COMMIT perdue : l’écriture est signalée incertaine, jamais rejouée, et la même demande ne double rien', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const link = await relay(t);
  const store = createStore(base.address(link.directory));
  t.after(() => store.close());
  const told = [];
  store.onDatabaseLost(error => told.push(error.code));
  const { id, apply } = board(store);
  const count = async () => (await query(base.name, 'SELECT count(*)::integer AS total FROM board_operations WHERE board_id = $1', [id]))[0].total;

  // Une écriture confirmée d’abord : plus rien n’est en route quand la coupure se prépare.
  apply(sticky());
  const kept = sticky();
  await link.loseReply('COMMIT');
  assert.throws(() => apply(kept), { code: 'database_link_lost' });
  assert.equal(await link.cuts(), 1);
  assert.equal(await count(), 2, 'la base avait enregistré');
  await until(() => store.isDatabaseReady());
  assert.equal(apply(kept).duplicate, true);
  assert.equal(await count(), 2);

  apply(sticky());
  const lost = sticky();
  await link.loseRequest('COMMIT');
  assert.throws(() => apply(lost), { code: 'database_link_lost' });
  assert.equal(await count(), 3, 'rien n’est arrivé, et rien n’a été renvoyé tout seul');
  await until(() => store.isDatabaseReady());
  assert.equal(apply(lost).duplicate, false);
  assert.equal(await count(), 4);
  assert.deepEqual(told, ['database_link_lost', 'database_link_lost'], 'le serveur est prévenu une fois par coupure');
});

test('une coupure pendant une fin de transaction envoyée sans attendre ne bloque pas la demande suivante', { timeout: 30_000 }, async t => {
  const base = await serviceBase(t);
  const link = await relay(t);
  const store = createStore(base.address(link.directory));
  t.after(() => store.close());
  const { user, id } = board(store);
  await link.loseReply('COMMIT');
  const started = performance.now();
  assert.throws(() => { for (let turn = 0; turn < 3; turn++) store.snapshot(id, user.id, { metadataOnly: true }); }, { code: 'database_link_lost' });
  assert.ok(performance.now() - started < 5000, 'le processus ne dort pas jusqu’au bout du délai');
});

test('un refus certain ne se confond pas avec une coupure : la transaction s’annule et le service continue', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const store = createStore(base.address());
  t.after(() => store.close());
  const { id, apply } = board(store);
  await query(base.name, `CREATE FUNCTION refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'refus' USING ERRCODE = '40001'; END $$;
    CREATE CONSTRAINT TRIGGER refuse AFTER INSERT ON board_operations DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION refuse()`);
  const operation = sticky();
  assert.throws(() => apply(operation), error => error.code !== 'database_link_lost' && error.postgres === '40001');
  await query(base.name, 'DROP TRIGGER refuse ON board_operations');
  assert.equal(apply(operation).duplicate, false);
  assert.deepEqual(await query(base.name, 'SELECT count(*)::integer AS total FROM board_operations WHERE board_id = $1', [id]), [{ total: 1 }]);
});

test('pendant une coupure les pages reçoivent 503, puis tout reprend sans redémarrer', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const link = await relay(t);
  const app = await startServer(base.address(link.directory));
  t.after(() => app.close());
  const owner = await account(app.url, 'Mae');
  const { data } = await request(app.url, '/api/boards', { cookie: owner.cookie, method: 'POST', body: { name: 'Atelier' } });
  const live = connectBoard(app.url, data.board.id, owner.cookie);
  t.after(() => live.close());
  await live.open;
  await live.next(({ type }) => type === 'snapshot');
  const closed = once(live.socket, 'close');

  await link.cut();
  const refused = await until(async () => { const answer = await fetch(`${app.url}/api/boards`, { headers: { Cookie: owner.cookie } }); return answer.status === 503 && answer; });
  assert.equal(refused.headers.get('retry-after'), '1');
  assert.doesNotMatch(JSON.stringify(await refused.json()), /postgres|connexion|socket/iu, 'la panne ne décrit pas la base');
  assert.equal((await fetch(`${app.url}/api/ready`)).status, 503);
  const opening = await new Promise(resolve => {
    const socket = httpGet(`${app.url}/api/boards/${data.board.id}/live`, { headers: { Cookie: owner.cookie, Origin: app.url, Connection: 'Upgrade', Upgrade: 'websocket',
      'Sec-WebSocket-Version': '13', 'Sec-WebSocket-Key': Buffer.alloc(16).toString('base64') } }, answer => { answer.resume(); resolve(answer.statusCode); });
    socket.on('upgrade', (_answer, link) => { link.destroy(); resolve(101); }).on('error', resolve);
  });
  assert.equal(opening, 503, 'le direct le dit comme les autres demandes');
  await closed; // Ce que la page croit savoir peut être faux : elle repart de la base.

  await link.restore();
  await until(async () => (await fetch(`${app.url}/api/ready`)).status === 200);
  const again = connectBoard(app.url, data.board.id, owner.cookie);
  t.after(() => again.close());
  await again.open;
  assert.equal((await again.next(({ type }) => type === 'snapshot')).type, 'snapshot');
});

test('un processus coupé pendant qu’un autre a servi s’arrête au lieu de reprendre', { timeout: 90_000 }, async t => {
  const base = await serviceBase(t);
  const link = await relay(t);
  const first = serve(base.address(link.directory));
  t.after(() => first.kill('SIGKILL'));
  const stopped = once(first, 'exit');
  await until(() => /http/u.test(first.said));
  await link.cut();
  const second = createStore(base.address());
  const { apply } = board(second);
  apply(sticky());
  second.close();
  await link.restore();
  const [status] = await stopped;
  assert.equal(status, 1);
  assert.match(first.said, /Another Canevif used this database during the interruption/u);
});

test('coupé d’un seul côté, le service attend que sa propre session rende le verrou, au lieu d’accuser un autre Canevif', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const link = await relay(t);
  const store = createStore(base.address(link.directory));
  t.after(() => store.close());
  const told = [];
  store.onDatabaseLost(error => told.push(error.code));
  const { apply } = board(store);
  apply(sticky());
  await link.cutClient(); // PostgreSQL garde la session, donc le verrou.
  assert.throws(() => { for (let turn = 0; turn < 5; turn++) apply(sticky()); }, { code: 'database_link_lost' });
  await new Promise(resolve => setTimeout(resolve, 1500));
  assert.equal(store.isDatabaseReady(), false);
  await query(base.name, "SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND pid IN (SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND objid = 2)");
  await until(() => store.isDatabaseReady());
  assert.equal(apply(sticky()).duplicate, false);
  assert.deepEqual(told, ['database_link_lost']);
});

test('PostgreSQL arrêté en pleine écriture : une liaison perdue, dite une fois, et non une erreur quelconque', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  const store = createStore(base.address());
  t.after(() => store.close());
  const told = [];
  store.onDatabaseLost(error => told.push(error.code));
  const { apply } = board(store);
  apply(sticky());
  await query(base.name, `CREATE FUNCTION arret() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER AS $$ BEGIN PERFORM pg_terminate_backend(pg_backend_pid()); PERFORM pg_sleep(5); RETURN NULL; END $$;
    CREATE TRIGGER arret AFTER INSERT ON board_operations FOR EACH ROW EXECUTE FUNCTION arret()`);
  const operation = sticky();
  assert.throws(() => apply(operation), { code: 'database_link_lost' });
  await query(base.name, 'DROP TRIGGER arret ON board_operations');
  await until(() => store.isDatabaseReady());
  assert.equal(apply(operation).duplicate, false);
  assert.deepEqual(told, ['database_link_lost']);
});

test('une protection du schéma coupée ou effacée : ni service, ni migration réussie', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t);
  for (const [damage, repair, message] of [
    ['ALTER TABLE boards DISABLE TRIGGER board_version_mark_dirty', 'ALTER TABLE boards ENABLE TRIGGER board_version_mark_dirty', /trigger board_version_mark_dirty ON boards/u],
    ['ALTER TABLE board_objects DISABLE TRIGGER ALL', 'ALTER TABLE board_objects ENABLE TRIGGER ALL', /board_objects/u],
    ['ALTER FUNCTION board_version_mark_dirty_fn() RENAME TO ailleurs', 'ALTER FUNCTION ailleurs() RENAME TO board_version_mark_dirty_fn', /function board_version_mark_dirty_fn|trigger board_version_mark_dirty/u],
    ['ALTER TABLE users ALTER COLUMN name DROP NOT NULL', 'ALTER TABLE users ALTER COLUMN name SET NOT NULL', /required column users\.name/u],
    ['ALTER TABLE users DROP CONSTRAINT users_email_key', 'ALTER TABLE users ADD UNIQUE (email)', /unique constraint of users/u],
    ['ALTER TABLE board_members DROP CONSTRAINT board_members_role_check', "ALTER TABLE board_members ADD CHECK (role IN ('owner', 'editor', 'commenter', 'viewer'))", /check of board_members/u],
  ]) {
    await query(base.name, damage);
    assert.throws(() => createStore(base.address()), error => error.code === 'postgres_schema_incomplete' && message.test(error.message), damage);
    await assert.rejects(base.manage('migrate'), /has lost protections/u);
    await query(base.name, repair);
  }
  createStore(base.address()).close();
  await query(base.name, 'DROP TRIGGER board_version_mark_dirty ON boards');
  assert.throws(() => createStore(base.address()), { code: 'postgres_schema_incomplete' });
});

test('un contrat installé mais plus étiqueté : le service refuse, ses règles passeraient pour absentes', { timeout: 60_000 }, async t => {
  const base = await serviceBase(t, { contracts: ['organization-sso'] });
  await query(base.name, "DELETE FROM cv_schema WHERE name = 'organization-sso'");
  assert.throws(() => createStore(base.address()), error => error.code === 'postgres_schema_incomplete' && /label of organization-sso/u.test(error.message));
});

test('le schéma change pendant une coupure : le service s’arrête au lieu de garder l’ancien en tête', { timeout: 90_000 }, async t => {
  const base = await serviceBase(t);
  const link = await relay(t);
  const first = serve(base.address(link.directory));
  t.after(() => first.kill('SIGKILL'));
  const stopped = once(first, 'exit');
  await until(() => /http/u.test(first.said));
  await link.cut();
  await base.manage('migrate', '--contract', 'visitor-options');
  await link.restore();
  assert.equal((await stopped)[0], 1);
});
