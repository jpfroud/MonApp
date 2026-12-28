// Ce qu’une copie de tableau et une version enregistrée gardent des réglages, et une seule copie par demande.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openDatabase } from '../../server/database.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

async function fixture(t, options = {}) {
  const objects = [{ id: randomUUID(), type: 'sticky', x: 0, y: 0, w: 150, h: 150, text: 'Seul' }];
  const database = await temporaryDatabase();
  const app = await startServer(database.path, { staticDir: null, secureCookies: false, authRateLimit: false, ...options });
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Anne Copie');
  const call = async (path, method, body, headers) => {
    const response = await request(app.url, path, { cookie: owner.cookie, headers: { 'X-Canevif-Account': owner.id, ...headers }, method, body });
    assert.ok(response.status < 300, JSON.stringify(response.data));
    return response.data;
  };
  const { board } = await call('/api/boards/import', 'POST', { name: 'Départ', objects });
  const live = connectBoard(app.url, board.id, owner.cookie, [['account', owner.id]]);
  await live.open;
  const { draftScope } = await live.next(({ type }) => type === 'snapshot');
  /** Une version automatique ne se fait que si le contenu a changé. */
  const move = async objectId => {
    const op = { id: randomUUID(), kind: 'update', objectId, patch: { x: 7 } };
    live.send({ type: 'op', op, draftScope });
    await live.next(message => message.type === 'op' && message.op.id === op.id);
  };
  t.after(() => live.close());
  const sql = work => { const db = openDatabase(database.path); try { return work(db); } finally { db.close(); } };
  return { board, call, draftScope, move: () => move(objects[0].id), path: `/api/boards/${board.id}`, sql };
}
const settings = db => id => ({
  view: { ...db.prepare('SELECT x, y, zoom FROM board_start_views WHERE board_id = ?').get(id) },
  cover: db.prepare('SELECT tag FROM board_covers WHERE board_id = ?').get(id)?.tag,
});

test('dupliquer garde la vue de départ, la taille du canevas et la couverture', async t => {
  const { board, call, draftScope, path, sql } = await fixture(t);
  await call(`${path}/start-view`, 'PUT', { x: 10, y: 20, zoom: 1.5 });
  const bounds = { width: 1600, height: 1200, x: 300, y: -40 };
  await call(`${path}/appearance/canvas-bounds`, 'PATCH', { bounds, expectedVersion: 0, draftScope });
  sql(db => db.prepare('INSERT INTO board_covers (board_id, tag, bytes) VALUES (?, ?, ?)').run(board.id, 'a'.repeat(64), Buffer.alloc(8)));
  const copy = (await call(`${path}/duplicate`, 'POST', { name: 'Copie' })).board;
  sql(db => {
    assert.deepEqual(settings(db)(copy.id), settings(db)(board.id));
    assert.deepEqual(settings(db)(copy.id), { view: { x: 10, y: 20, zoom: 1.5 }, cover: 'a'.repeat(64) });
  });
  assert.deepEqual((await call(`/api/boards/${copy.id}/appearance/canvas-bounds`)).canvasBounds.bounds, (await call(`${path}/appearance/canvas-bounds`)).canvasBounds.bounds);
});

test('la même demande de copie ou de version, rejouée après une réponse perdue, n’en fait qu’une', async t => {
  const { call, path } = await fixture(t);
  const wanted = { name: 'Copie', requestId: randomUUID() };
  const [first, again] = [await call(`${path}/duplicate`, 'POST', wanted), await call(`${path}/duplicate`, 'POST', wanted)];
  assert.equal(again.board.id, first.board.id);
  assert.notEqual((await call(`${path}/duplicate`, 'POST', { ...wanted, requestId: randomUUID() })).board.id, first.board.id);
  const version = { name: 'Point', requestId: randomUUID() };
  assert.deepEqual(await call(`${path}/versions`, 'POST', version), await call(`${path}/versions`, 'POST', version));
  assert.equal((await call(`${path}/versions`)).versions.length, 1);
});

test('une version garde le fond du tableau sans zone, et le rend', async t => {
  const { call, draftScope, path } = await fixture(t);
  await call(`${path}/appearance`, 'PATCH', { background: 'night', draftScope });
  const { version } = await call(`${path}/versions`, 'POST', { name: 'Nuit' });
  await call(`${path}/appearance`, 'PATCH', { background: 'sand', draftScope });
  assert.equal((await call(`${path}/versions/${version.id}`, 'GET', undefined, { 'X-Canevif-Version-Text-Backgrounds': '1' })).background, 'night');
  const { board } = await call(`${path}/versions/${version.id}`, 'POST', { name: 'Reprise' });
  assert.equal(board.background, 'night');
});

test('une version automatique garde le fond et les jalons, et sa copie les reprend', async t => {
  let time = Date.UTC(2032, 2, 18, 10, 5), tick;
  const { call, draftScope, move, path } = await fixture(t, { versionOptions: { now: () => time, schedule(run) { tick = run; return () => {}; } } });
  await call(`${path}/appearance`, 'PATCH', { background: 'night', draftScope });
  const milestones = [{ id: randomUUID(), title: 'Livraison', date: '2032-04-01', color: 'violet' }];
  const live = async id => (await call(`/api/boards/${id}/timeline-milestones`)).milestones;
  await call(`${path}/timeline-milestones`, 'PUT', { expectedVersion: 0, draftScope, milestones });
  const kept = await live(path.split('/').at(-1));
  await move();
  time += 60 * 60 * 1000;
  await tick();
  const [version] = (await call(`${path}/versions`)).versions;
  assert.equal(version?.kind, 'automatic');
  const { board } = await call(`${path}/versions/${version.id}`, 'POST', { name: 'Reprise' });
  assert.equal(board.background, 'night');
  assert.deepEqual(await live(board.id), kept);
  assert.equal(kept.length, 1);
});
