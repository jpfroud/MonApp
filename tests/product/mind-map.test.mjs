import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { boardObjectInput, operationInput } from '../../server/validation.mjs';
import { copyObjects, detachExternalLinks } from '../../src/clipboard.ts';
import { createMindMapBranch } from '../../src/mind-map-tools/branch-layout.ts';
import { connectionEndpoints } from '../../src/connection-line.ts';
import { mindMapColumnGap } from '../../src/mind-map-tools/tree-layout.ts';
import { createMindMapRoot, deriveMindMapBranches, isMindMapNode, mindMapAncestors, mindMapDescendantCount, projectMindMapView } from '../../src/mind-map.ts';
import { account, connectBoard, request, startServer } from './support.mjs';

const rootNode = (id, point = { x: 200, y: 120 }) => createMindMapRoot(id, point);
const childNode = (id, parentId) => ({ ...rootNode(id), mindMapParentId: parentId });
const creation = (object) => ({ id: randomUUID(), kind: 'create', object });
const ordinary = (id) => ({ id, type: 'rect', x: 0, y: 0, w: 100, h: 40 });

test('mind map layout reuses rectangles and regenerates render-only edges after moving nodes', () => {
  const root = rootNode('root');
  const child = createMindMapBranch('child', [root], root.id, 'child');
  const sibling = createMindMapBranch('sibling', [root, child], child.id, 'sibling');
  const leaf = createMindMapBranch('leaf', [root, child, sibling], child.id, 'child');
  assert.equal(root.mindMapParentId, null);
  assert.equal(child.mindMapParentId, root.id);
  assert.equal(sibling.mindMapParentId, root.id);
  assert.equal(leaf.mindMapParentId, child.id);
  assert.ok(child.x > root.x + root.w);
  assert.ok(sibling.y > child.y + child.h);
  assert.equal(createMindMapBranch('none', [root], root.id, 'sibling'), null);
  assert.equal(createMindMapBranch('none', [child], child.id, 'sibling'), null);
  assert.equal(isMindMapNode(ordinary('plain')), false);

  const map = [root, child, sibling, leaf];
  const links = deriveMindMapBranches(map);
  assert.deepEqual(links.map(({ type, fromId, toId }) => [type, fromId, toId]), [
    ['line', 'root', 'child'], ['line', 'root', 'sibling'], ['line', 'child', 'leaf'],
  ]);
  assert.deepEqual(deriveMindMapBranches([root, { ...child, x: -700 }, sibling, leaf]), links);
  assert.deepEqual(deriveMindMapBranches([child, sibling, leaf]).map(({ fromId, toId }) => [fromId, toId]), [['child', 'leaf']]);
  const edgeRoot = { ...root, x: 1e8, y: 1e8 };
  const edgeChild = createMindMapBranch('edge-child', [edgeRoot], root.id, 'child');
  assert.ok(edgeChild.x + edgeChild.w < edgeRoot.x);
  assert.doesNotThrow(() => boardObjectInput(edgeChild));
  assert.equal(createMindMapBranch('overflow', [edgeRoot, edgeChild], root.id, 'child'), null);
});

test('mind map validation preserves ordinary objects and clipboard copies sort only node slots', () => {
  const plain = ordinary('plain');
  const root = rootNode('root');
  const child = childNode('child', root.id);
  assert.equal(Object.hasOwn(boardObjectInput(plain), 'mindMapParentId'), false);
  assert.throws(() => boardObjectInput({ ...child, type: 'sticky' }), { code: 'invalid_request' });
  assert.throws(() => boardObjectInput({ ...child, mindMapParentId: child.id }), { code: 'invalid_request' });
  assert.throws(() => operationInput({ id: 'op', kind: 'update', objectId: child.id, patch: { mindMapParentId: null } }), { code: 'invalid_request' });
  assert.throws(() => copyObjects([childNode('first', 'second'), childNode('second', 'first')]), { code: 'invalid_request' });
  assert.deepEqual(detachExternalLinks([child], () => root), [{ ...child, mindMapParentId: null }]);

  const [copiedRoot, copiedOrdinary, copiedChild] = copyObjects([child, plain, root]);
  assert.equal(copiedRoot.mindMapParentId, null);
  assert.equal(Object.hasOwn(copiedOrdinary, 'mindMapParentId'), false);
  assert.notEqual(copiedChild.id, child.id);
  assert.equal(copiedChild.mindMapParentId, copiedRoot.id);
  assert.equal(copyObjects([child])[0].mindMapParentId, null);
});

test('mind map relations converge, reject cross-board and cyclic writes, and reattach on undo', { timeout: 15_000 }, async (t) => {
  const app = await startServer(':memory:');
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.map(peer => peer.close()));
    await app.close();
  });
  const [owner, editor, viewer] = await Promise.all([
    account(app.url, 'Maë'), account(app.url, 'Noor'), account(app.url, 'Alix'),
  ]);
  const send = (path, method = 'GET', body, actor = owner) => request(app.url, path, { cookie: actor.cookie, method, body });
  const board = await send('/api/boards', 'POST', { name: 'Carte de travail' });
  assert.equal(board.status, 201);
  const boardId = board.data.board.id;
  const path = `/api/boards/${boardId}`;
  for (const [actor, role] of [[editor, 'editor'], [viewer, 'viewer']]) {
    assert.equal((await send(`${path}/share`, 'POST', { email: actor.email, role })).status, 200);
  }
  const outside = rootNode('outside');
  assert.equal((await send('/api/boards/import', 'POST', { name: 'Autre carte', objects: [outside] })).status, 201);

  async function open(actor) {
    const peer = connectBoard(app.url, boardId, actor.cookie);
    sockets.push(peer);
    await peer.open;
    await peer.next(message => message.type === 'snapshot');
    return peer;
  }
  const [host, guest, reader] = await Promise.all([open(owner), open(editor), open(viewer)]);
  async function change(peer, op) {
    peer.send({ type: 'op', op });
    return peer.next(message => message.op?.id === op.id || message.opId === op.id);
  }
  const parent = rootNode('parent');
  const branch = childNode('branch', parent.id);
  assert.equal((await change(reader, creation(parent))).code, 'forbidden');
  assert.equal((await change(guest, creation(childNode('foreign', outside.id)))).code, 'object_not_found');
  const create = creation(parent);
  assert.equal((await change(host, create)).revision, 1);
  const attach = creation(branch);
  assert.equal((await change(guest, attach)).revision, 2);
  assert.equal((await host.next(message => message.op?.id === attach.id)).op.object.mindMapParentId, parent.id);
  const move = { id: randomUUID(), kind: 'update', objectId: branch.id, patch: { x: 800 } };
  assert.equal((await change(guest, move)).revision, 3);
  const remove = { id: randomUUID(), kind: 'delete', objectId: parent.id };
  assert.equal((await change(host, remove)).revision, 4);
  const detached = (await send(path)).data.objects;
  assert.deepEqual(deriveMindMapBranches(detached), []);
  assert.deepEqual(detached, [{ ...branch, x: 800 }]);

  const cyclic = creation(childNode(parent.id, branch.id));
  assert.equal((await change(host, cyclic)).code, 'invalid_request');
  const stale = creation(childNode('stale', parent.id));
  assert.equal((await change(guest, stale)).code, 'object_not_found');
  assert.equal((await send(path)).data.revision, 4);
  const undo = creation(parent);
  assert.equal((await change(host, undo)).revision, 5);
  const revived = (await send(path)).data.objects;
  assert.deepEqual(deriveMindMapBranches(revived).map(({ fromId, toId }) => [fromId, toId]), [[parent.id, branch.id]]);
  assert.ok(revived.some(({ id, x }) => id === branch.id && x === 800));
  assert.equal((await reader.next(message => message.op?.id === undo.id)).revision, 5);

  const freshGuest = await open(editor);
  assert.equal((await change(freshGuest, stale)).code, 'object_not_found');
  assert.equal((await change(freshGuest, attach)).type, 'ack');
  assert.equal((await send(path)).data.revision, 5);
});

test('mind map import rejects a cycle and keeps board and version size behavior', { timeout: 18_000 }, async (t) => {
  const app = await startServer(':memory:');
  let live;
  t.after(async () => { await live?.close(); await app.close(); });
  const owner = await account(app.url, 'Iris');
  const send = (path, method = 'GET', body) => request(app.url, path, { cookie: owner.cookie, method, body });
  const archive = (name, objects) => send('/api/boards/import', 'POST', { name, objects });
  const cyclic = await archive('Cycle', [childNode('a', 'b'), childNode('b', 'c'), childNode('c', 'a')]);
  assert.equal(cyclic.status, 400);
  assert.equal(cyclic.data.code, 'invalid_request');
  assert.equal((await archive('Mauvais parent', [ordinary('plain'), childNode('child', 'plain')])).status, 400);
  assert.equal((await send('/api/boards')).data.boards.length, 0);

  const orphan = await archive('Branche isolée', [childNode('orphan', 'foreign')]);
  assert.equal(orphan.status, 201);
  const orphanSnapshot = await send(`/api/boards/${orphan.data.board.id}`);
  assert.equal(orphanSnapshot.data.objects[0].mindMapParentId, null);

  const ids = Array.from({ length: 10_000 }, (_, index) => `node-${index}`);
  const deep = ids.map((id, index) => index ? childNode(id, ids[index - 1]) : rootNode(id));
  const board = await archive('Carte profonde', [...deep].reverse());
  assert.equal(board.status, 201);
  const boardId = board.data.board.id;
  const path = `/api/boards/${boardId}`;
  const version = await send(`${path}/versions`, 'POST', { name: 'À la limite' });
  assert.equal(version.status, 201);
  assert.equal(version.data.version.objectCount, 10_000);

  live = connectBoard(app.url, boardId, owner.cookie);
  await live.open;
  await live.next(message => message.type === 'snapshot');
  const extra = creation(childNode('extra', ids[0]));
  live.send({ type: 'op', op: extra });
  await live.next(message => message.op?.id === extra.id);
  const overflow = await send(`${path}/versions`, 'POST', { name: 'Hors limite' });
  assert.equal(overflow.status, 409);
  assert.equal(overflow.data.code, 'version_too_large');
  assert.equal((await send(`${path}/versions`)).data.versions.length, 1);

  const duplicate = await send(`${path}/duplicate`, 'POST');
  assert.equal(duplicate.status, 201);
  const duplicateObjects = (await send(`/api/boards/${duplicate.data.board.id}`)).data.objects;
  assert.equal(duplicateObjects.length, 10_001);
  assert.equal(duplicateObjects.find(({ id }) => id === extra.object.id).mindMapParentId, ids[0]);

  const restored = await send(`${path}/versions/${version.data.version.id}`, 'POST');
  assert.equal(restored.status, 201);
  const restoredObjects = (await send(`/api/boards/${restored.data.board.id}`)).data.objects;
  assert.equal(restoredObjects.length, 10_000);
  assert.deepEqual(restoredObjects[0], deep.at(-1));
  assert.deepEqual(restoredObjects.at(-1), deep[0]);
  assert.equal((await send(path)).data.objects.length, 10_001);
});

test('mind map folding keeps sibling branches and hides incident lines without changing the scene', () => {
  const root = rootNode('root');
  const branch = childNode('branch', root.id);
  const child = childNode('child', branch.id);
  const leaf = childNode('leaf', child.id);
  const sibling = childNode('sibling', root.id);
  const otherLeaf = childNode('other-leaf', sibling.id);
  const shape = ordinary('shape');
  const line = (id, fromId, toId) => ({ ...ordinary(id), type: 'connector', fromId, toId });
  const incident = line('incident', shape.id, leaf.id);
  const visibleLine = line('visible', shape.id, sibling.id);
  const objects = [root, branch, child, leaf, sibling, otherLeaf, shape, incident, visibleLine];
  const canonical = structuredClone(objects);

  assert.equal(mindMapDescendantCount(objects, branch.id), 2);
  assert.equal(mindMapDescendantCount(objects, leaf.id), 0);
  assert.equal(projectMindMapView(objects, new Set()).objects, objects);
  const collapsed = new Set([branch.id, child.id, otherLeaf.id, 'retired']);
  const view = projectMindMapView(objects, collapsed);
  assert.deepEqual(view.objects.map(({ id }) => id), ['root', 'branch', 'sibling', 'other-leaf', 'shape', 'visible']);
  assert.deepEqual(view.hidden, new Set(['child', 'leaf', 'incident']));
  assert.deepEqual(view.collapsed, new Set(['branch', 'child']));
  assert.deepEqual(deriveMindMapBranches(view.objects).map(({ fromId, toId }) => [fromId, toId]),
    [['root', 'branch'], ['root', 'sibling'], ['sibling', 'other-leaf']]);
  assert.deepEqual(objects, canonical);
  assert.deepEqual(collapsed, new Set(['branch', 'child', 'other-leaf', 'retired']));

  const reopened = projectMindMapView(objects, new Set([child.id]));
  assert.ok(reopened.objects.includes(child));
  assert.ok(!reopened.objects.includes(leaf));
  const remoteLeaf = { ...leaf, x: 760 };
  const remote = objects.map(object => object === leaf ? remoteLeaf : object);
  assert.ok(!projectMindMapView(remote, new Set([branch.id])).objects.includes(remoteLeaf));
  assert.ok(projectMindMapView(remote, new Set()).objects.includes(remoteLeaf));
});

test('direct navigation opens only ancestors of the target or of its line endpoints', () => {
  const root = rootNode('root');
  const branch = childNode('branch', root.id);
  const sibling = childNode('sibling', root.id);
  const child = childNode('child', branch.id);
  const leaf = childNode('leaf', child.id);
  const objects = new Map([root, branch, sibling, child, leaf].map(object => [object.id, object]));
  const find = id => objects.get(id);
  const line = { ...ordinary('edge'), type: 'connector', fromId: leaf.id, toId: sibling.id };
  assert.deepEqual(mindMapAncestors(child, find), new Set(['branch', 'root']));
  assert.deepEqual(mindMapAncestors(line, find), new Set(['child', 'branch', 'root']));
  assert.deepEqual(mindMapAncestors(root, find), new Set());
  assert.deepEqual(mindMapAncestors(childNode('detached', 'removed'), find), new Set());
});

test('chaque branche d’une colonne quitte le parent par le côté des enfants, sans passer sous un voisin', () => {
  const root = { ...createMindMapRoot('root', { x: 0, y: 0 }), x: 0, y: 0 };
  const below = [0, 80, 160, 240, 320].map((y, index) => ({ ...root, id: `child-${index}`, mindMapParentId: 'root', x: root.w + mindMapColumnGap, y }));
  const ends = nodes => deriveMindMapBranches([root, ...nodes])
    .map(branch => connectionEndpoints(branch, new Map([root, ...nodes].map(node => [node.id, node]))).slice(0, 2));
  assert.deepEqual(ends(below), below.map(({ x, y }) => [{ x: root.w, y: root.h / 2 }, { x, y: y + root.h / 2 }]));
  const row = below.map((node, index) => ({ ...node, x: index * 200, y: root.h + mindMapColumnGap }));
  assert.deepEqual(ends(row), row.map(({ x, y }) => [{ x: root.w / 2, y: root.h }, { x: x + root.w / 2, y }]));
});
