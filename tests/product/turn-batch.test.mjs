import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const stroke = (id, count = 2, fields = {}) => ({ id, type: 'pen', x: 0, y: 0, w: 100, h: 0, strokeWidth: 4, groupId: 'croquis',
  points: Array.from({ length: count }, (_, index) => ({ x: 100 * index / (count - 1), y: 0 })), ...fields });
const turned = ({ id, points }, fields) => ({ id: randomUUID(), kind: 'update', objectId: id,
  patch: { x: 50, y: -50, w: 0, h: 100, points: points.map(({ x }) => ({ x: 0, y: x + 0.123456 })) }, ...fields });

async function board(t, objects) {
  const database = await temporaryDatabase();
  const app = await startServer(database.path);
  t.after(async () => { await app.close(); await database.close(); });
  const owner = await account(app.url, 'Inès');
  const call = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body, headers: { 'X-Canevif-Account': owner.id } });
  const imported = await call('/api/boards/import', 'POST', { name: 'Rotation', objects });
  assert.equal(imported.status, 201, JSON.stringify(imported.data));
  const { id } = imported.data.board;
  const live = connectBoard(app.url, id, owner.cookie);
  await live.open;
  const snapshot = await live.next(message => message.type === 'snapshot');
  assert.equal(snapshot.turnBatches, true);
  const read = async () => new Map((await call(`/api/boards/${id}`)).data.objects.map(object => [object.id, object]));
  async function send(operations) {
    const batch = randomUUID();
    live.send({ type: 'op-batch', id: batch, draftScope: snapshot.draftScope, operations });
    return live.next(message => message.id === batch || message.type === 'op' && message.op.id === operations.at(-1).id);
  }
  return { read, send };
}

test('un seul trait verrouillé, et aucun ne tourne', { timeout: 20_000 }, async t => {
  const strokes = [stroke('a'), stroke('b'), stroke('tenu', 2, { locked: true })];
  const { read, send } = await board(t, strokes);
  const before = await read();
  const reply = await send(strokes.map(object => turned(object)));
  assert.equal(reply.type, 'batch-error');
  assert.deepEqual(await read(), before);
  assert.equal((await send(strokes.slice(0, 2).map(object => turned(object)))).type, 'op');
  assert.deepEqual([...(await read()).values()].map(({ h }) => h), [100, 100, 0]);
});

test('un croquis de plus de 128 Kio tourne d’un bloc ; un déplacement garde son plafond', { timeout: 20_000 }, async t => {
  const strokes = Array.from({ length: 6 }, (_, index) => stroke(`trait-${index}`, 1200));
  const { read, send } = await board(t, strokes);
  const operations = strokes.map(object => turned(object));
  assert.ok(Buffer.byteLength(JSON.stringify(operations)) > 128 * 1024);
  assert.equal((await send(operations)).type, 'op');
  assert.ok([...(await read()).values()].every(({ h }) => h === 100));
  const reply = await send([{ id: randomUUID(), kind: 'update', objectId: 'trait-0', patch: { x: 1 }, reste: 'x'.repeat(130 * 1024) }]);
  assert.match(reply.message, /trop volumineuse/u);
});

test('un croquis tourné hors de sa zone la quitte dans le même lot', { timeout: 20_000 }, async t => {
  const zone = { id: 'zone', type: 'frame', x: -20, y: -20, w: 400, h: 200, text: 'Zone' };
  const strokes = [stroke('a', 2, { frameParentId: 'zone' }), stroke('b', 2, { frameParentId: 'zone' })];
  const { read, send } = await board(t, [zone, ...strokes]);
  const leaving = strokes.map(object => { const operation = turned(object);
    return { ...operation, patch: { ...operation.patch, frameParentId: null }, expectedFrameLayout: { x: 0, y: 0, parentId: 'zone' } }; });
  const stale = structuredClone(leaving);
  stale[1].expectedFrameLayout.x = 7;
  assert.equal((await send(stale)).type, 'batch-error');
  assert.equal((await read()).get('a').h, 0);
  assert.equal((await send(leaving.map(operation => ({ ...operation, id: randomUUID() })))).type, 'op');
  assert.deepEqual([...(await read()).values()].filter(({ type }) => type === 'pen').map(({ frameParentId, h }) => [frameParentId ?? null, h]), [[null, 100], [null, 100]]);
});

test('un texte agrandi avec sa zone garde sa lettre à l’échelle dans le même lot', { timeout: 20_000 }, async t => {
  const zone = { id: 'zone', type: 'frame', x: 0, y: 0, w: 400, h: 200, text: 'Zone' };
  const text = { id: 'texte', type: 'text', text: 'Titre', x: 20, y: 20, w: 100, h: 30, fontSize: 20, frameParentId: 'zone' };
  const { read, send } = await board(t, [zone, text]);
  const patches = { zone: { x: 0, y: 0, w: 800, h: 400 }, texte: { x: 40, y: 40, w: 200, h: 60, fontSize: 40 } };
  const operations = Object.entries(patches).map(([objectId, patch]) => ({ id: randomUUID(), kind: 'update', objectId, patch }));
  assert.equal((await send(operations)).type, 'op');
  const { w, fontSize, frameParentId } = (await read()).get('texte');
  assert.deepEqual([w, fontSize, frameParentId], [200, 40, 'zone']);
  // Seule, une taille de lettre reste une mise en forme : elle ne se mêle pas à un déplacement.
  const reply = await send([{ id: randomUUID(), kind: 'update', objectId: 'zone', patch: { x: 5 } }, { id: randomUUID(), kind: 'update', objectId: 'texte', patch: { x: 5, fontSize: 12 } }]);
  assert.equal(reply.type, 'batch-error');
});
