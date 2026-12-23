import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { pathToFileURL } from 'node:url';
import { test } from 'node:test';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { defaultMindMapBranchStyle, mindMapBranchColors, mindMapBranchStyles } from '../../server/mind-map-branch-style.mjs';
import { deriveMindMapBranches } from '../../src/mind-map.ts';
import { copyObjects } from '../../src/clipboard.ts';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

test('each main branch has its own colour and an arrow, kept when a sibling arrives and shared by its descendants', () => {
  const node = (id, mindMapParentId, more) => ({ id, type: 'rect', mindMapParentId, x: 0, y: 0, w: 176, h: 56, ...more });
  const heads = mindMapBranchColors.map((_, index) => node(`head-${index}`, 'root'));
  const map = [node('root', null), ...heads, node('leaf', 'middle'), node('middle', 'head-3')];
  const styles = mindMapBranchStyles(map);
  assert.deepEqual(new Set(heads.map(({ id }) => styles.get(id).stroke)), new Set(mindMapBranchColors));
  assert.ok([...styles.values()].every(({ lineEndArrow }) => lineEndArrow === 'arrow'));
  assert.equal(styles.get('leaf'), styles.get('head-3'));
  assert.equal(styles.has('root'), false);
  for (let count = 1; count < heads.length; count++) {
    const fewer = mindMapBranchStyles([map[0], ...heads.slice(0, count)]);
    for (const [id, { stroke }] of fewer) assert.equal(stroke, styles.get(id).stroke);
  }
  const chosen = { ...defaultMindMapBranchStyle, stroke: '#123456' };
  assert.equal(mindMapBranchStyles([map[0], node('head-0', 'root', { mindMapBranchStyle: chosen })]).get('head-0'), chosen);
  // Une boucle ou un parent absent ne bloque rien.
  assert.equal(mindMapBranchStyles([node('a', 'b'), node('b', 'a'), node('c', 'gone')]).size, 3);
});

const root = { id: 'root', type: 'rect', mindMapParentId: null, x: -180, y: 0, w: 176, h: 56 };
const child = { ...root, id: 'child', mindMapParentId: root.id, x: 70, fill: '#fff', stroke: '#123456' };
const style = { ...defaultMindMapBranchStyle, stroke: '#334455', strokeWidth: 4, linePattern: 'dashed', lineEndArrow: 'arrow' };
const capability = ['mindMapBranchStyles', '1'];

function command(scene, next, expected = scene.objects.find(object => object.id === child.id).mindMapBranchStyle ?? null) {
  const object = scene.objects.find(object => object.id === child.id);
  return { id: randomUUID(), kind: 'update', objectId: child.id, patch: { mindMapBranchStyle: next },
    expectedFrameLayout: { x: object.x, y: object.y, parentId: object.frameParentId ?? null,
      mindMapBranchStyle: { observedRevision: scene.revision, mindMapParentId: root.id, style: expected } } };
}

test('derived branch style keeps the node appearance and clipboard relations independent', () => {
  const original = deriveMindMapBranches([root, child])[0];
  assert.ok(mindMapBranchColors.includes(original.stroke));
  assert.deepEqual([original.lineEndArrow, original.lineAnchors], ['arrow', 'outline']);
  const styled = boardObjectInput({ ...child, mindMapBranchStyle: style });
  const branch = deriveMindMapBranches([root, styled])[0];
  assert.deepEqual(branch, { ...original, ...style });
  assert.equal(styled.stroke, child.stroke);
  const copies = copyObjects([root, styled]);
  assert.deepEqual(deriveMindMapBranches(copies).map(({ stroke, strokeWidth, linePattern, lineEndArrow }) => ({ stroke, strokeWidth, linePattern, lineEndArrow })), [
    { stroke: style.stroke, strokeWidth: style.strokeWidth, linePattern: style.linePattern, lineEndArrow: style.lineEndArrow },
  ]);
  assert.equal(copyObjects([styled])[0].mindMapBranchStyle, undefined);
  assert.throws(() => boardObjectInput({ ...child, mindMapBranchStyle: { ...style, strokeWidth: 33 } }), { code: 'invalid_request' });
  assert.throws(() => operationInput({ id: 'unguarded', kind: 'update', objectId: child.id, patch: { mindMapBranchStyle: style } }), { code: 'invalid_request' });
});

async function fixture(t, enabled) {
  const app = await startServer(':memory:', { staticDir: null, mindMapBranchStyles: enabled });
  const peers = [];
  t.after(async () => { await Promise.all(peers.map(peer => peer.close())); await app.close(); });
  const owner = await account(app.url, 'Carte propriétaire');
  const reader = await account(app.url, 'Carte lecture');
  const call = (actor, path, method = 'GET', body) => request(app.url, path, { cookie: actor.cookie, method, body, headers: { 'X-MonApp-Account': actor.id } });
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Liaisons', objects: [root, child] });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  assert.equal((await call(owner, `${path}/share`, 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  async function connect(actor, modern = true) {
    const peer = connectBoard(app.url, boardId, actor.cookie, [['account', actor.id], ...(modern ? [capability] : [])]);
    peers.push(peer);
    await peer.open;
    const snapshot = await peer.next(message => message.type === 'snapshot');
    return { peer, snapshot, async send(op) {
      peer.send({ type: 'op', draftScope: snapshot.draftScope, op });
      return peer.next(message => message.op?.id === op.id || message.opId === op.id);
    } };
  }
  return { owner, reader, call, path, connect, scene: async () => (await call(owner, path)).data };
}

test('inactive bridge rejects creation and style writes without changing the historical scene', async t => {
  const f = await fixture(t, false);
  const owner = await f.connect(f.owner);
  assert.equal(owner.snapshot.mindMapBranchStyles, undefined);
  const initial = await f.scene();
  assert.equal((await owner.send(command(initial, style))).code, 'invalid_request');
  const rejected = await f.call(f.owner, '/api/boards/import', 'POST', { name: 'Style inactif', objects: [root, { ...child, mindMapBranchStyle: style }] });
  assert.equal(rejected.status, 400);
  const create = { id: randomUUID(), kind: 'create', object: { ...child, id: 'new-child', mindMapBranchStyle: style } };
  assert.equal((await owner.send(create)).code, 'invalid_request');
  assert.deepEqual((await f.scene()).objects, initial.objects);
});

test('activated bridge guards branch edits, confirms reset and rejects a legacy writer or reader', async t => {
  const f = await fixture(t, true);
  const owner = await f.connect(f.owner);
  const legacy = await f.connect(f.owner, false);
  const reader = await f.connect(f.reader);
  assert.equal(owner.snapshot.mindMapBranchStyles, true);
  assert.equal(legacy.snapshot.mindMapBranchStyles, undefined);
  const initial = await f.scene();
  assert.equal((await legacy.send(command(initial, style))).code, 'invalid_request');
  assert.equal((await reader.send(command(initial, style))).code, 'forbidden');
  const firstStyle = command(initial, style);
  assert.equal((await owner.send(firstStyle)).revision, initial.revision + 1);
  const legacyEvent = await legacy.peer.next(message => message.op?.id === firstStyle.id);
  assert.equal(legacyEvent.revision, initial.revision + 1);
  assert.deepEqual(legacyEvent.op.patch, {});
  const reconnect = await f.connect(f.owner, false);
  assert.equal(reconnect.snapshot.objects.find(object => object.id === child.id).mindMapBranchStyle, undefined);
  let confirmed = await f.scene();
  assert.deepEqual(confirmed.objects.find(object => object.id === child.id), { ...child, mindMapBranchStyle: style });
  assert.equal((await owner.send(command(initial, null))).code, 'frame_layout_changed');
  assert.equal((await owner.send(command(confirmed, null))).revision, initial.revision + 2);
  confirmed = await f.scene();
  assert.deepEqual(confirmed.objects.find(object => object.id === child.id), child);
  assert.equal((await owner.send(command(confirmed, style))).revision, initial.revision + 3);
  const lock = { id: randomUUID(), kind: 'update', objectId: root.id, patch: { locked: true } };
  await owner.send(lock);
  confirmed = await f.scene();
  assert.equal((await owner.send(command(confirmed, null))).code, 'object_locked');
  assert.equal((await f.scene()).revision, confirmed.revision);
});

const previousServer = process.env.MONAPP_MIND_MAP_BRANCH_PREVIOUS_SERVER;
test('the exact previous server can coexist with the inactive bridge on unchanged data', {
  skip: previousServer ? false : 'Set MONAPP_MIND_MAP_BRANCH_PREVIOUS_SERVER to the 8dcc2f9 server/index.mjs.',
}, async t => {
  const { createMonAppServer } = await import(pathToFileURL(previousServer).href);
  const database = await temporaryDatabase();
  const old = createMonAppServer({ dbPath: database.path, staticDir: null, secureCookies: false, authRateLimit: false });
  old.server.listen(0, '127.0.0.1');
  await once(old.server, 'listening');
  const oldUrl = `http://127.0.0.1:${old.server.address().port}`;
  const peers = [];
  let bridge;
  let oldClosed = false;
  t.after(async () => {
    await Promise.all(peers.map(peer => peer.close()));
    await bridge?.close();
    if (!oldClosed) await old.close();
    await database.close();
  });
  const owner = await account(oldUrl, 'Carte roulante');
  const call = (url, path, method = 'GET', body) => request(url, path, { cookie: owner.cookie, method, body, headers: { 'X-MonApp-Account': owner.id } });
  const imported = await call(oldUrl, '/api/boards/import', 'POST', { name: 'Historique', objects: [root, child] });
  assert.equal(imported.status, 201);
  const boardId = imported.data.board.id;
  const path = `/api/boards/${boardId}`;
  const unsupported = await call(oldUrl, '/api/boards/import', 'POST', { name: 'Style trop récent', objects: [root, { ...child, mindMapBranchStyle: style }] });
  assert.equal(unsupported.status, 400);
  bridge = await startServer(database.path, { staticDir: null, secureCookies: false, rollingAsset: async () => undefined });
  async function connect(url) {
    const peer = connectBoard(url, boardId, owner.cookie, [['account', owner.id], capability]);
    peers.push(peer);
    await peer.open;
    return { peer, snapshot: await peer.next(message => message.type === 'snapshot') };
  }
  const before = await connect(oldUrl);
  const inactive = await connect(bridge.url);
  assert.equal(inactive.snapshot.mindMapBranchStyles, undefined);
  const move = { id: randomUUID(), kind: 'update', objectId: child.id, patch: { x: 360 } };
  before.peer.send({ type: 'op', draftScope: before.snapshot.draftScope, op: move });
  assert.equal((await before.peer.next(message => message.op?.id === move.id)).type, 'op');
  const unchanged = (await call(bridge.url, path)).data;
  assert.equal(unchanged.objects.find(object => object.id === child.id).x, 360);
  const forbidden = command(unchanged, style);
  inactive.peer.send({ type: 'op', draftScope: inactive.snapshot.draftScope, op: forbidden });
  assert.equal((await inactive.peer.next(message => message.opId === forbidden.id)).code, 'invalid_request');
  assert.deepEqual((await call(oldUrl, path)).data.objects, unchanged.objects);
  await before.peer.close(); await inactive.peer.close(); peers.length = 0;
  await bridge.close(); bridge = undefined;
  await old.close(); oldClosed = true;
  bridge = await startServer(database.path, { staticDir: null, secureCookies: false, rollingAsset: async () => undefined, mindMapBranchStyles: true });
  const activated = await connect(bridge.url);
  assert.equal(activated.snapshot.mindMapBranchStyles, true);
  const update = command(activated.snapshot, style);
  activated.peer.send({ type: 'op', draftScope: activated.snapshot.draftScope, op: update });
  assert.equal((await activated.peer.next(message => message.op?.id === update.id)).type, 'op');
  const styled = (await call(bridge.url, path)).data.objects;
  await activated.peer.close(); peers.length = 0;
  await bridge.close(); bridge = undefined;
  bridge = await startServer(database.path, { staticDir: null, secureCookies: false, rollingAsset: async () => undefined, mindMapBranchStyles: true });
  assert.deepEqual((await call(bridge.url, path)).data.objects, styled);
});
