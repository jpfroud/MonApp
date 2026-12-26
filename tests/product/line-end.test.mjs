import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { test } from 'node:test';
import { operationInput } from '../../server/validation.mjs';
import { account, connectBoard, request, startServer, temporaryDatabase } from './support.mjs';

const sourceDirectory = new URL('../../src/', import.meta.url).href;
const hook = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier.startsWith('.') && context.parentURL?.startsWith(sourceDirectory) && !/\.[cm]?[jt]sx?$/u.test(specifier)) {
      const typescript = new URL(`${specifier}.ts`, context.parentURL);
      if (existsSync(typescript)) return nextResolve(typescript.href, context);
    }
    return nextResolve(specifier, context);
  },
});
const { lineEndPatch } = await import('../../src/line-end.ts');
const { connectorSidePoints, connectorSides } = await import('../../src/connector-route.ts');
const { applyBoardObjectPatch } = await import('../../src/model.ts');
hook.deregister();

const start = { id: 'depart', type: 'rect', x: 0, y: 0, w: 100, h: 80 };
const finish = { id: 'arrivee', type: 'sticky', x: 300, y: 200, w: 160, h: 160 };
const other = { id: 'autre', type: 'ellipse', x: 600, y: 20, w: 90, h: 90 };
const connector = { id: 'lien', type: 'connector', x: 50, y: 40, w: 330, h: 240, fromId: start.id, toId: finish.id, lineAnchors: 'outline',
  points: [{ x: 0, y: 0 }, { x: 330, y: 240 }, ...connectorSidePoints('e', 'w')] };
const free = { id: 'trait', type: 'arrow', x: 20, y: 500, w: 200, h: 0, points: [{ x: 0, y: 0 }, { x: 200, y: 0 }] };
const ends = object => object.points.slice(0, 2).map(point => ({ x: object.x + point.x, y: object.y + point.y }));

test('moving one end of a line keeps the other end, its side and its attachment', () => {
  const moved = applyBoardObjectPatch(connector, lineEndPatch(connector,
    { edge: 'to', end: { x: 645, y: 65 }, fixed: { x: 100, y: 40 }, targetId: other.id, targetSide: 's' }));
  assert.equal(moved.fromId, start.id);
  assert.equal(moved.toId, other.id);
  assert.deepEqual(connectorSides(moved), ['e', 's']);
  assert.deepEqual(ends(moved), [{ x: 100, y: 40 }, { x: 645, y: 65 }]);
  assert.deepEqual([moved.x, moved.y, moved.w, moved.h], [100, 40, 545, 25]);

  const released = lineEndPatch(connector, { edge: 'from', end: { x: 10, y: 400 }, fixed: { x: 300, y: 280 } });
  assert.equal(released.fromId, null);
  assert.ok(!Object.hasOwn(released, 'toId'));
  const detached = applyBoardObjectPatch(connector, released);
  assert.ok(!Object.hasOwn(detached, 'fromId'));
  assert.equal(detached.toId, finish.id);
  assert.deepEqual(connectorSides(detached), [undefined, 'w']);
  assert.deepEqual(ends(detached), [{ x: 10, y: 400 }, { x: 300, y: 280 }]);
});

test('a free line takes an attachment on the chosen side and stays an ordinary valid update', () => {
  const patch = lineEndPatch(free, { edge: 'to', end: { x: 380, y: 360 }, fixed: { x: 20, y: 500 }, targetId: finish.id, targetSide: 's' });
  assert.equal(patch.toId, finish.id);
  assert.equal(patch.lineAnchors, 'outline');
  assert.ok(!Object.hasOwn(patch, 'fromId'));
  assert.deepEqual(operationInput({ id: randomUUID(), kind: 'update', objectId: free.id, patch }).patch, patch);

  // Une ligne parfaitement horizontale garde une hauteur nulle.
  const flat = lineEndPatch(free, { edge: 'to', end: { x: 90, y: 500 }, fixed: { x: 20, y: 500 } });
  assert.deepEqual([flat.x, flat.y, flat.w, flat.h], [20, 500, 70, 0]);
  assert.ok(!Object.hasOwn(flat, 'toId'));
  assert.deepEqual(operationInput({ id: randomUUID(), kind: 'update', objectId: free.id, patch: flat }).patch, flat);
});

test('an ordinary update detaches a line for every member and only a line can lose its ends', { timeout: 15_000 }, async t => {
  const database = await temporaryDatabase();
  let app = await startServer(database.path, { secureCookies: false });
  const sockets = [];
  t.after(async () => {
    await Promise.all(sockets.splice(0).map(socket => socket.close()));
    await app.close();
    await database.close();
  });
  const [owner, reader] = await Promise.all(['Aline', 'Maud'].map(name => account(app.url, name)));
  const call = (user, path, method = 'GET', body) => request(app.url, path, { cookie: user.cookie, method, body });
  const dependency = { ...connector, id: 'dependance', cardDependency: true, fromId: 'carte-a', toId: 'carte-b' };
  delete dependency.lineAnchors;
  dependency.points = dependency.points.slice(0, 2);
  const cards = ['carte-a', 'carte-b'].map((id, index) => ({ id, type: 'card', x: index * 300, y: 800, w: 200, h: 120, text: id }));
  const imported = await call(owner, '/api/boards/import', 'POST', { name: 'Extrémités', objects: [start, finish, other, connector, free, ...cards, dependency] });
  assert.equal(imported.status, 201);
  const path = `/api/boards/${imported.data.board.id}`;
  assert.equal((await call(owner, `${path}/share`, 'POST', { email: reader.email, role: 'viewer' })).status, 200);
  const open = async user => {
    const live = connectBoard(app.url, imported.data.board.id, user.cookie);
    sockets.push(live);
    await live.open;
    const snapshot = await live.next(message => message.type === 'snapshot');
    assert.equal(snapshot.lineEndRelease, true);
    return { live, scope: snapshot.draftScope };
  };
  const [writer, witness] = await Promise.all([open(owner), open(reader)]);
  const send = async (objectId, patch) => {
    const op = { id: randomUUID(), kind: 'update', objectId, patch };
    writer.live.send({ type: 'op', op, draftScope: writer.scope });
    return writer.live.next(event => event.type === 'op' && event.op.id === op.id || event.type === 'error' && event.opId === op.id);
  };
  const stored = async id => (await call(reader, path)).data.objects.find(object => object.id === id);

  const release = lineEndPatch(connector, { edge: 'from', end: { x: 10, y: 400 }, fixed: { x: 300, y: 280 } });
  const accepted = await send(connector.id, release);
  assert.equal(accepted.type, 'op');
  const seen = await witness.live.next(event => event.type === 'op' && event.op.id === accepted.op.id);
  assert.equal(seen.op.patch.fromId, null);
  const expected = applyBoardObjectPatch(connector, release);
  assert.deepEqual(await stored(connector.id), expected);

  const restored = await send(connector.id, { fromId: start.id, points: connector.points, x: connector.x, y: connector.y, w: connector.w, h: connector.h });
  assert.equal(restored.type, 'op');
  assert.deepEqual(await stored(connector.id), connector);

  assert.equal((await send(start.id, { fromId: null })).type, 'error');
  assert.equal((await send(finish.id, { toId: null })).type, 'error');
  assert.equal((await send(dependency.id, { fromId: null })).type, 'error');
  assert.equal((await stored(dependency.id)).fromId, 'carte-a');
  assert.throws(() => operationInput({ id: randomUUID(), kind: 'create', object: { ...connector, fromId: null } }), { code: 'invalid_request' });

  assert.equal((await send(connector.id, release)).type, 'op');
  await Promise.all(sockets.splice(0).map(socket => socket.close()));
  await app.close();
  app = await startServer(database.path, { secureCookies: false });
  assert.deepEqual(await stored(connector.id), expected);
});
